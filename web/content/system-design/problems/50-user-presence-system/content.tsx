import Link from "@/components/link";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Concurrent online users", calculation: "Given", value: "200M" },
  { metric: "Heartbeat interval", calculation: "Given", value: "30 seconds" },
  { metric: "Heartbeats / sec", calculation: "200M ÷ 30s heartbeat interval", value: "~6.7M" },
  { metric: "Baseline Redis key refresh writes / sec", calculation: "6.7M heartbeats x 2 keys (device presence + WebSocket registry)", value: "~13.4M" },
  { metric: "Status changes / sec", calculation: "Given scenario assumption", value: "~2M" },
  { metric: "Filtered push attempts / sec before coalescing", calculation: "2M status changes x ~15 active chat recipients", value: "~30M" },
  { metric: "Avg friends per user", calculation: "Given", value: "500" },
  { metric: "Fan out (optimized)", calculation: "Given", value: "~15 per change" },
];

const presenceServiceInterfaces = `export type UserId = string;
export type DeviceId = string;
export type ServerId = string;
export type EpochMs = number;
export type PresenceRevision = number;
export type PresenceStatus = "online" | "away" | "offline";
export type ActivityState = "active" | "idle";
export type DeviceType = "mobile" | "desktop" | "web";

export interface ActiveDevice {
  deviceId: DeviceId;
  type: DeviceType;
}

export interface UserPresence {
  userId: UserId;
  status: PresenceStatus;
  lastActiveTimestamp?: EpochMs;
  activeDevices?: ActiveDevice[];
  revision: PresenceRevision;
}

export interface BatchPresenceRequest {
  userIds: UserId[];
}

export interface BatchPresenceResponse {
  presences: Record<UserId, {
    status: PresenceStatus;
    lastSeen?: string;
    revision: PresenceRevision;
  }>;
}

export interface ClientHeartbeatFrame {
  type: "heartbeat";
  deviceId: DeviceId;
  deviceType: DeviceType;
  connectionId: string;
  activityState: ActivityState;
  clientTimestamp: EpochMs;
}

export interface ServerHeartbeatAckFrame {
  type: "heartbeat_ack";
  serverTimestamp: EpochMs;
}

export interface SubscribePresenceFrame {
  type: "subscribe_presence";
  userIds: UserId[];
}

export interface PresenceUpdatePushFrame {
  type: "presence_update";
  userId: UserId;
  status: PresenceStatus;
  timestamp: EpochMs;
  revision: PresenceRevision;
}`

const batchQueryExample = `POST /api/v1/presence/batch HTTP/1.1
Host: api.presence.domain.com
Content-Type: application/json
Authorization: Bearer <session_token>

{
  "userIds": ["u1", "u2", "u3"]
}

HTTP/1.1 200 OK
Content-Type: application/json

{
  "presences": {
    "u1": {
      "status": "online",
      "revision": 42
    },
    "u2": {
      "status": "offline",
      "lastSeen": "2026-03-24T12:00:00Z",
      "revision": 18
    },
    "u3": {
      "status": "online",
      "revision": 77
    }
  }
}`;

const heartbeatExample = `{
  "type": "heartbeat",
  "deviceId": "d1",
  "deviceType": "mobile",
  "connectionId": "conn-9f2a",
  "activityState": "active",
  "clientTimestamp": 1710320000000
}`;

const heartbeatAckExample = `{
  "type": "heartbeat_ack",
  "serverTimestamp": 1710320000020
}`;

const subscribeExample = `{
  "type": "subscribe_presence",
  "userIds": ["u1", "u2"]
}`;

const presenceUpdateExample = `{
  "type": "presence_update",
  "userId": "u1",
  "status": "offline",
  "timestamp": 1710320035000,
  "revision": 43
}`;

const redisDataModelYaml = `presence_device:
  key: "presence:{uid}:{device_id}"
  type: string
  value: "online" # "online" or "away"
  ttl: 60s # Optional hardened mobile profile can use 75 to 90s

user_devices:
  key: "user_devices:{uid}"
  type: set
  members: ["d1", "d2"]
  repair: "Remove device IDs whose presence keys no longer exist"
  note: "The {uid} hash tag keeps related keys on the same Redis Cluster slot"

presence_account:
  key: "presence:{uid}"
  type: hash
  fields:
    status: "online"
    last_active: "1710320000000"
    revision: "42"
  update: "Atomically update when the account level status changes"

presence_subscribers:
  key: "presence_subs:{uid}"
  type: sorted_set
  members:
    u2: 1710320000000
    u5: 1710320005000
    u9: 1710320010000
  score: "Last subscription refresh time in epoch milliseconds"
  cleanup: "Remove stale subscribers by score to avoid unbounded membership"

websocket_location:
  key: "ws_location:{uid}:{device_id}"
  type: hash
  fields:
    server_id: "gateway-pod-14"
    device_type: "mobile"
    connection_id: "conn-9f2a"
  ttl: 60s

expiry_detection:
  mechanism: "Redis expiry notifications plus periodic repair sweep"
  guarantee: "Notifications are best effort, while the repair sweep reconciles missed expirations"`;

const lastSeenSchema = `CREATE TABLE last_seen (
    user_id UUID PRIMARY KEY,
    last_active TIMESTAMP,
    last_active_device TEXT,
    transition_revision BIGINT
);`;

const multiDeviceLua = `-- Atomic account presence recomputation after a device expiry or disconnect
-- KEYS[1] is presence:{uid}, KEYS[2] is user_devices:{uid}, and KEYS[3..N] are device presence keys.
-- All keys use the same {uid} hash tag and are supplied explicitly by the caller for Redis Cluster safety.
local presence_key = KEYS[1]
local current_devices_key = KEYS[2]
local has_online = false
local has_away = false

-- KEYS[2] is authoritative for registered devices. The caller expands the current device IDs
-- into KEYS[3..N] so all script-accessed keys are declared to Redis Cluster.
local registered_devices = redis.call('SMEMBERS', current_devices_key)
if #registered_devices == 0 then
    has_online = false
    has_away = false
end

for i = 3, #KEYS do
    local state = redis.call('GET', KEYS[i])
    if state == 'online' then
        has_online = true
    elseif state == 'away' then
        has_away = true
    end
end

local next_status = 'offline'
if has_online then
    next_status = 'online'
elseif has_away then
    next_status = 'away'
end

local current_status = redis.call('HGET', presence_key, 'status')
local revision = redis.call('HGET', presence_key, 'revision') or '0'

if current_status ~= next_status then
    revision = redis.call('HINCRBY', presence_key, 'revision', 1)
    local now = redis.call('TIME')
    local now_ms = now[1] * 1000 + math.floor(now[2] / 1000)
    redis.call('HSET', presence_key, 'status', next_status, 'last_active', now_ms)
end

return {next_status, tostring(revision)}`;

const commonApiErrors = buildApiErrors(["realtime"], []);
export const content: ProblemContent = {
  slug: "50-user-presence-system",
  quickCard: {
    kind: "hld",
    archetype: "Heartbeat leases in Redis TTL for 200M online users, where the real work is shrinking 1B naive friend pushes a second to about 15 per change.",
    decisions: [
      { choice: "Per-device Redis key with 60s TTL on a 30s heartbeat", why: "A killed app sends no logout frame, so the missing refresh expires the key and the hot path never touches a database." },
      { choice: "Account status aggregated by an atomic Lua script", why: "One idle or closed device must not mark the account offline, and the revision only increments when the aggregate changes." },
      { choice: "Push only to online friends with an open chat", why: "That cuts 500 recipients to about 15, and other contacts pull presence when they open a conversation." },
      { choice: "Per-user 5 second debounce coalescing", why: "A flapping connection emits only the final converged state, which stops UI flicker and fan-out spikes." },
      { choice: "`ws_location` registry plus Redis Pub/Sub per gateway", why: "Pub/Sub is only a fast path, so clients drop stale revisions and re-read Redis on reconnect." },
    ],
    numbers: [
      { label: "concurrent online users", value: "200M" },
      { label: "heartbeats per second", value: "~6.7M" },
      { label: "optimized fan-out per status change", value: "~15 per change" },
      { label: "presence propagation target", value: "< 5 seconds" },
    ],
    failures: [
      { what: "A Redis failover marks millions of users offline", fix: "Wait for two missed heartbeats after failover, return unknown while a shard is down, and let clients auto-reconnect." },
      { what: "A celebrity coming online triggers a push storm", fix: "Rate limit accounts over 100K followers, push only to mutual contacts and active chats, and let followers pull on profile view." },
      { what: "A missed expiry notification leaves a user online", fix: "Treat notifications as best effort and run a periodic repair sweep that reconciles device keys and `user_devices`." },
    ],
    followUps: [
      "Abrupt disconnects take about 60 seconds to detect. How does that fit a 5 second propagation SLO?",
      "How do you stop blocked or hidden contacts from seeing presence through pushes?",
      "How would you serve presence for contacts that live in another region?",
    ],
  },
  category: "messaging",
  difficulty: "medium",
  companies: ["Slack", "WhatsApp", "Microsoft", "Discord"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: [
    "31-system-design-interview-patterns",
    "03-network-protocols-http-grpc-websocket-dns",
    "13-redis-patterns-for-interview-systems",
    "28-gossip-protocol",
    "39-real-time-delivery-websocket-sse-and-polling",
  ],
  seniorDepth: {
    slug: "50-user-presence-system",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Draw heartbeat to Redis TTL to friend fan out as the core flow. Quantify 6.7M heartbeats/sec and naive 1B pushes/sec fan out. Show coalescing that cuts to ~15 pushes per change.",
      arch50: "Add WebSocket connection registry, multi device presence, last seen Cassandra persistence, and privacy controls.",
      arch75: "Staff depth: celebrity with 10M followers going online, cross region WebSocket routing, and gossip vs centralized presence trade-offs.",
    },
    preamble: {
      prompt: "Design a user presence system like WhatsApp or Slack. Show online and offline status, last seen timestamps, typing indicators, and propagate detected status changes to friends within 5 seconds. Treat abrupt disconnect detection as a separate latency budget.",
      clarifyingQuestions: [
        {
          question: "How many concurrent online users and friends per user must the system support?",
          why: "If all 200M online users each changed status once, a naive fan out to 500 friends would generate 100B pushes, making update coalescing mandatory.",
        },
        {
          question: "What are the heartbeat interval and offline detection latency requirements?",
          why: "A 30 second heartbeat with a 60 second TTL expires roughly 60 seconds after the last successful heartbeat. An abrupt disconnect can therefore remain undetected for nearly 60 seconds, plus expiry processing and network or scheduling delay. An optional 75 to 90 second mobile TTL profile or an explicit grace period increases that bound further. The detection interval and the 5 second propagation SLO should therefore be treated as separate budgets.",
        },
        {
          question: "Multi device handling: should a user appear online if any registered device is active?",
          why: "Multi device presence requires per device keys and an aggregation rule that evaluates a user as online when any device key exists in Redis.",
        },
        {
          question: "Privacy controls: can users hide their last seen timestamp or online status from specific contacts?",
          why: "The fan out pipeline must filter against block lists and privacy preferences before dispatching updates.",
        },
      ],
      inScope: [
        "Heartbeat mechanism with Redis TTL",
        "WebSocket connection registry",
        "Presence fan out to friends with optimization",
        "Coalescing and batching updates",
        "Last seen persistence in Cassandra",
        "Multi device presence aggregation",
        "TTL expiry detection and repair",
      ],
      outOfScope: [
        "Voice and video calling via WebRTC",
        "Full Signal end to end encryption protocol implementation",
        "Content moderation machine learning pipeline",
      ],
      assumptions: [
        "200M concurrent online users, 500 friends on average, and a 30 second heartbeat interval",
        "6.7M heartbeats per second and approximately 2M status changes per second",
        "Detected status changes should propagate within 5 seconds. With the base 30 second heartbeat and 60 second TTL, abrupt disconnect detection is bounded by roughly 60 seconds after the last successful heartbeat, plus expiry processing delay. Optional longer mobile TTLs can extend that bound to roughly 75 to 90 seconds.",
      ],
    },
    probes: [
      {
        question: "How does the heartbeat mechanism work?",
        answer: "The client sends a heartbeat every 30 seconds over an established WebSocket connection and includes an activity state of active or idle. Server receipt time is authoritative for lease refresh and timeout decisions, so client clock skew does not affect expiry. On connection, the presence server registers the device in user_devices:{uid}. On each heartbeat, it refreshes presence:{uid}:{device_id} with SETEX for 60 seconds, storing online for active clients and away for idle clients. If the device activity state changes between active and idle, the server atomically recomputes the account state and updates its revision. An abrupt device disconnect is detected after the key expires, roughly 60 seconds after the last successful heartbeat and potentially close to 90 seconds from the actual disconnect if the failure occurs just after a heartbeat. The expiry detector runs the same account aggregation logic before publishing an account level status change. In multi device setups, separate keys such as presence:{uid}:mobile and presence:{uid}:desktop are maintained. The account is online when any device is online, away when at least one device remains connected but all connected devices are away, and offline when no device key remains. Processing 200M concurrent users every 30 seconds requires 6.7M Redis writes per second, partitioned across a Redis cluster.",
        level: "senior",
      },
      {
        question: "Naive fan out reaches 1B pushes/sec, so how do you optimize delivery?",
        answer: "Naive fan out generates 2M status changes per second multiplied by 500 friends, totaling 1B pushes per second. The optimized delivery pipeline slashes this volume through four filters: first, only notify friends who are currently online (roughly 100 out of 500 contacts). Second, only push real time updates to friends who currently have an open chat window with the user (around 15 contacts). Third, batch and coalesce updates every 5 seconds instead of pushing per change. Fourth, employ pull on open when a conversation opens and push updates while it remains active. This approach yields approximately 15 pushes per change instead of 500, a 33-fold reduction.",
        level: "senior",
      },
      {
        question: "How do you route WebSocket pushes across server nodes?",
        answer: "The architecture maintains a connection registry in Redis using one ws_location:{uid}:{device_id} entry per active device. To deliver an update to user B, the dispatcher looks up all active device locations and publishes to the relevant Redis Pub/Sub gateway channels. Each recipient gateway forwards the update to its local WebSocket connection. Every presence update carries a monotonic revision that represents the current account state version. A client ignores a revision that is less than or equal to the last revision it has applied and applies a greater revision as the newest account state. Revisions represent state versions, not a contiguous delivery sequence, because intermediate transitions may be intentionally coalesced. On reconnect, or when a refresh detects that the client may have missed an update, the client reads the current state from Redis to recover from lost Pub/Sub delivery. Reconnections may land on any healthy gateway, which registers a fresh connection. The 60 second registry TTL removes stale locations after crashed gateways or failed heartbeats. Redis Pub/Sub is a low latency delivery optimization rather than the source of truth. A missed push therefore requires a state refresh rather than replay from Pub/Sub.",
        level: "senior",
      },
      {
        question: "What is coalescing and why does it matter?",
        answer: "When a user experiences network flapping, rapid reconnections trigger excessive status changes. Coalescing buffers status transitions over a 5 second debounce window and emits only the final converged state. For example, if a user transitions from online to offline and back to online within 5 seconds, friends receive only a single online update. This strategy prevents client interface flickering and dramatically curtails fan out volume. It is implemented as a per-user debounce timer inside the presence service. The 5 second window is a maximum buffering budget rather than a guarantee that the end to end propagation SLO will still fit inside 5 seconds. A strict 5 second SLO requires earlier flushing or a smaller configured debounce window so network and processing time remain within the remaining budget.",
        level: "staff",
      },
      {
        question: "How is last seen persisted and served?",
        answer: "Upon a device disconnecting explicitly or its Redis presence key expiring, an expiry detector evaluates all registered device keys before declaring the account offline. Only the account level online to offline transition writes the latest last seen record asynchronously to Apache Cassandra under last_seen(user_id, last_active, last_active_device). Redis remains the fast source for current presence. If no active presence key exists, the service queries Cassandra for the recorded last seen timestamp. When privacy settings hide last seen data, the service omits the timestamp. The write path uses the transition revision to prevent a delayed worker from overwriting a newer offline transition. This can be enforced with a Cassandra lightweight transaction when the write rate is acceptable, or by serializing offline transitions by user ID through a durable queue at higher volumes. Database writes execute asynchronously off the heartbeat ingestion path to avoid degrading heartbeat latency. Redis expiry notifications are best effort, so a periodic repair sweep reconciles missed expiration events. For stronger durability, the offline transition can also be emitted to a durable queue before the Cassandra write.",
        level: "senior",
      },
      {
        question: "What breaks when a celebrity with 10M followers goes online?",
        answer: "Even with active chat filtering, a high profile user going online could trigger tens of thousands of pushes simultaneously. To mitigate fan out storms, the system enforces three safeguards. First, celebrity accounts do not broadcast presence across general follower lists and restrict real time push events to mutual contacts and active chat threads. Second, presence state transitions for accounts with over 100K followers are rate limited. Third, followers retrieve celebrity presence on demand through pull on view when opening profiles. Operational monitors track fan out queue depth per account and raise alerts whenever pending pushes exceed 10K messages.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Single Redis and WebSocket Monolith",
        description: "A centralized Redis instance manages presence keys alongside a single WebSocket gateway fleet and naive broadcast fan out to all contacts. This model can serve smaller workloads, with 1M concurrent users as an illustrative scale point rather than a protocol limit.",
        components: [
          "Redis SETEX heartbeats",
          "WebSocket gateway",
          "Naive friend fan out",
        ],
        trigger: "Fan out queue backlog or gateway CPU exceeds the configured 80% scenario threshold as concurrency approaches 10M users",
      },
      {
        phase: "Phase 2: Optimized Fan Out and Connection Registry",
        description: "Introduction of 5 second debounce coalescing, online only and open chat filtering, Redis Pub/Sub for cross node gateway routing, Apache Cassandra for durable last seen history, and per device presence keys.",
        components: [
          "Coalescing debounce",
          "Connection registry",
          "Redis Pub/Sub routing",
          "Cassandra last_seen",
        ],
        trigger: "At the 200M concurrent user scenario, 6.7M heartbeats/sec approaches the tested capacity of the current Redis cluster",
      },
      {
        phase: "Phase 3: Sharded Presence at Global Scale",
        description: "Redis Cluster horizontally partitioned by user ID, regional WebSocket gateways, celebrity pull only modes, optional gossip mechanisms for cross region synchronization, and privacy validation pipelines.",
        components: [
          "Redis Cluster (20+ shards)",
          "Regional gateways",
          "Celebrity pull only mode",
          "Privacy filter pipeline",
        ],
        trigger: "Cross region propagation exceeds the 5 second regional target, or product and regulatory requirements require stronger regional data isolation",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Presence propagation latency",
          target: "< 5 seconds",
          rationale: "Users expect contact status indicators to reflect state changes within a few seconds of going online or offline.",
        },
        {
          metric: "Heartbeat processing p99",
          target: "< 10ms",
          rationale: "Ingestion volume reaches 6.7M heartbeats/sec, so Redis heartbeat writes should remain low latency enough for end to end heartbeat processing to stay below the 10ms p99 target.",
        },
        {
          metric: "Batch presence query p99",
          target: "< 50ms for 50 users",
          rationale: "Chat conversation lists retrieve presence state for multiple contacts upon opening.",
        },
        {
          metric: "Platform availability",
          target: "99.99%",
          rationale: "Presence is an ambient service where any outage becomes immediately noticeable across all chat surfaces.",
        },
      ],
      incidents: [
        {
          scenario: "Redis cluster failover causes mass offline flapping",
          detection: "Millions of users show offline simultaneously while a correlated Redis failover event is logged",
          mitigation: "Apply a grace period that avoids marking users offline until two consecutive heartbeats are missed after failover, enable clients to reconnect automatically over WebSocket, and maintain warm standby Redis replicas.",
        },
        {
          scenario: "Fan out storm from celebrity going online",
          detection: "Push queue depth exceeds 100K for a single user_id and gateway publish rate spikes abruptly",
          mitigation: "Rate limit fan out for accounts with over 100K followers, switch follower delivery to pull only mode, and drain queues using backpressure.",
        },
        {
          scenario: "WebSocket gateway pod crash drops 50K connections",
          detection: "Connection count drops on a specific pod while a client reconnection surge hits remaining gateway pods",
          mitigation: "Clients reconnect with randomized exponential backoff, registry TTL expires stale entries in 60 seconds, and horizontal pod autoscalers spin up replacement gateway capacity.",
        },
      ],
      costDrivers: [
        "Redis writes: 6.7M heartbeat messages/sec require roughly 13.4M baseline key refresh writes/sec when both device presence and WebSocket registry keys are refreshed on each heartbeat. The 20+ shard figure is an illustrative capacity assumption",
        "WebSocket gateway compute: maintaining 200M persistent socket connections requires substantial horizontal container fleets",
        "Cassandra last_seen: writes on account offline transitions are bounded by status transitions and remain below heartbeat volume",
        "Pub/Sub bandwidth: network egress scales with active fan out pushes rather than total registered user counts",
      ],
      multiRegion: "Presence is primarily regional because users predominantly communicate with contacts within similar timezones. Deploying per region Redis clusters and gateway fleets maintains low latency and keeps the regional propagation target below 5 seconds. Cross region contacts may accept 5 to 10 seconds of additional propagation delay or retrieve status through pull on chat open. Connection registries remain strictly local to each region, eliminating the operational complexity of maintaining a global connection registry.",
    },
  },
  title: "Design a User Presence System",
  order: 50,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Clarify online, offline, and away semantics alongside contact visibility rules. The system requires heartbeat status updates, active friend presence subscriptions, multi device aggregation, and granular privacy controls.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              In an interview, note that users frequently close mobile applications without logging out explicitly. Key expiry in Redis via TTL serves as the primary mechanism to detect offline transitions.
            </p>
          </div>
          <ul>
            <li><strong>Show online status</strong>: Display an active indicator, such as a green dot, for currently connected users.</li>
            <li><strong>Show last seen</strong>: Provide contextual timestamps such as &quot;Last seen 5 minutes ago&quot; when a user is offline.</li>
            <li><strong>Real time updates</strong>: Propagate detected status transitions to subscribed friends within 5 seconds.</li>
            <li><strong>Typing indicator</strong>: Deliver ephemeral indicators such as &quot;Alice is typing...&quot; within active chats.</li>
            <li><strong>Privacy controls</strong>: Allow users to hide online presence and last seen timestamps from specific contacts or global lists.</li>
            <li><strong>Multi device presence</strong>: Mark an account online whenever any registered device maintains an active connection.</li>
            <li><strong>Idle detection</strong>: Transition user status to away after 5 minutes of client inactivity.</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>
            Detected presence updates must become visible within 5 seconds, while client heartbeats must maintain minimal overhead across hundreds of millions of concurrent connections. Abrupt disconnect detection has a separate bound determined by the heartbeat interval and TTL.
          </p>
          <ul>
            <li><strong>Low Latency</strong>: Propagate detected status changes across the friend network in less than 5 seconds.</li>
            <li><strong>Scale</strong>: Support 200M+ concurrent users with an average of 500 friends per user.</li>
            <li><strong>Bandwidth Efficiency</strong>: Minimize payload sizes and avoid network flooding with targeted pushes and update coalescing.</li>
            <li><strong>Eventual Consistency</strong>: Accept a bounded propagation lag of up to 5 seconds after a status transition is detected.</li>
            <li><strong>High Availability</strong>: Achieve 99.99% uptime because presence indicators are an ambient feature expected across all chat surfaces.</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>
            Concurrent user volume and friend list fan out directly determine the memory footprint in Redis and the required capacity for WebSocket gateway connections.
          </p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <>
          <p>
            Presence operates as a heartbeat driven architecture. Clients send periodic pings every 30 seconds, Redis records active user status keys with an explicit time to live expiration, and verified status changes fan out to subscribed friends over persistent WebSocket connections. Without coalescing and active window filtering, high volume account status changes could trigger massive push storms, making debounce buffering and fan out caps essential.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              In an interview, distinguish between online, away, and offline states. Redis key expiration naturally resolves instances where mobile operating systems terminate background applications without a graceful disconnection handshake.
            </p>
          </div>
          <AsciiDiagram diagram={architectureAscii} />
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>1. Heartbeat Management and Time to Live Expiration</h3>
            <p>
              The core presence loop processes client heartbeats, updates in memory key state, and infers disconnection through time to live expiration rather than relying on explicit disconnect frames.
            </p>
            <p>
              Active clients transmit lightweight heartbeat pings over persistent WebSocket connections every 30 seconds. The server registers the device in <code>user_devices:{'\u007b'}uid{'\u007d'}</code> and refreshes <code>presence:{'\u007b'}uid{'\u007d'}:{'\u007b'}device_id{'\u007d'}</code> with <code>SETEX</code> for 60 seconds, storing online for active clients and away for idle clients. If a client does not refresh the key for 60 seconds after the last successful heartbeat, the device key expires automatically. A 60 second TTL provides a bounded detection interval, but it does not inherently tolerate a missed heartbeat if the next refresh arrives after the TTL, so the hardened mobile configuration can use a longer TTL and explicit grace handling.
            </p>
            <p>
              For multi device accounts, the server maintains separate per device keys such as <code>presence:{'\u007b'}uid{'\u007d'}:{'\u007b'}device_id{'\u007d'}</code>. A heartbeat refreshes the device TTL on every interval. When the device activity state changes between active and idle, or when a device expires or disconnects, the server atomically recomputes the account state and increments its revision only if the aggregate state changes. An account is considered online when any device is online. If at least one device remains connected but all connected devices are away, the account is away. It is offline only when no active device keys remain. At a scale of 200M concurrent users sending heartbeats every 30 seconds, the ingestion layer processes approximately 6.7M heartbeat messages per second. Refreshing both the device presence key and WebSocket registry produces a baseline of approximately 13.4M Redis key refresh writes per second, sharded horizontally across a Redis Cluster.
            </p>
          </section>

          <section>
            <h3>2. Expiration Detection and Repair</h3>
            <p>
              Redis key expiration removes stale device state, but expiration itself does not invoke application logic. The presence service therefore uses an expiry notification path or a periodic repair sweep to detect expired device keys. Notifications are treated as best effort because they are not a durable event log. The detector evaluates all device keys atomically before declaring the account offline, writes the latest last seen record asynchronously only on the account level transition, and publishes the resulting presence update. The repair sweep reconciles missed expirations after Redis failover or notification delivery loss.
            </p>
          </section>

          <section>
            <h3>3. Fan Out Optimization and Coalesced Delivery</h3>
            <p>
              Broadcasting raw presence transitions across social graphs produces immense write amplification that overwhelms network interfaces without aggressive filtering and coalescing.
            </p>
            <p>
              In a naive implementation, 2M status changes per second multiplied by an average of 500 friends per user results in a crippling volume of 1B pushes per second. The production pipeline applies a multi stage reduction strategy:
            </p>
            <ul>
              <li><strong>Online Only Filtering</strong>: Updates are pushed exclusively to friends who are currently online, reducing the target audience from 500 contacts to roughly 100.</li>
              <li><strong>Active Chat Window Filtering</strong>: Among online friends, real time push events are restricted to contacts who currently have an active chat conversation window open with the user, cutting target recipients to approximately 15.</li>
              <li><strong>Debounce Coalescing</strong>: The presence service batches and coalesces state transitions over a 5 second debounce window instead of emitting updates per change. If a user rapidly toggles between online, offline, and online within 5 seconds, friends receive only the final converged state.</li>
              <li><strong>Pull on Chat Open</strong>: Contacts who open a chat conversation pull fresh presence status on demand upon opening the view, transitioning to real time pushes only while that window remains active. Together, these optimizations slash fan out volume from 500 pushes down to approximately 15 pushes per change, achieving a 33-fold reduction.</li>
            </ul>
          </section>

          <section>
            <h3>4. Last Seen Persistence and Read Paths</h3>
            <p>
              Last seen persistence provides historical availability data without incurring database write amplification on the hot heartbeat path.
            </p>
            <p>
              When a device disconnects explicitly or its Redis presence key expires due to TTL exhaustion, an expiry detector evaluates all registered device keys before declaring the account offline. Only the account level online to offline transition writes the latest last seen record asynchronously to Apache Cassandra under <code>last_seen (user_id UUID PRIMARY KEY, last_active TIMESTAMP, last_active_device TEXT, transition_revision BIGINT)</code>. Keeping this write asynchronous prevents high volume heartbeat ingestion from contending with storage I/O.
            </p>
            <p>
              The read path evaluates status through a two tiered hierarchy. The gateway first queries the derived account presence state in Redis. If active device keys exist, the service returns online or away according to the aggregate state. If no active device key exists, the service queries Cassandra to retrieve the recorded last active timestamp and returns a formatted last seen message. If the user has enabled privacy settings to hide last seen data, the service strips the timestamp and returns only an offline indicator.
            </p>
          </section>

          <section>
            <h3>5. WebSocket Connection Routing and Gateway Registry</h3>
            <p>
              Distributing bidirectional WebSocket connections across thousands of gateway nodes requires an accurate, low latency connection registry.
            </p>
            <p>
              The presence service maintains a routing registry in Redis keyed by <code>ws_location:{'\u007b'}uid{'\u007d'}:{'\u007b'}device_id{'\u007d'}</code>, mapping each user ID and device identifier to their connected gateway server instance. When a status update must be delivered to a recipient, the dispatch worker looks up the recipient&apos;s assigned server identifier and publishes the payload to a Redis Pub/Sub channel dedicated to that gateway node.
            </p>
            <p>
              The recipient&apos;s gateway node consumes the message from its dedicated channel and immediately forwards the frame across the user&apos;s open WebSocket connection. When a user maintains connections across multiple devices, the dispatcher pushes messages to all registered gateway servers in parallel. On an explicit disconnect, the gateway conditionally deletes the registry entry only when the stored connection ID still matches the closing connection. The registry key carries a 60 second TTL that refreshes with each heartbeat, ensuring that crashed gateway nodes or stale connection records automatically expire without requiring manual reconciliation.
            </p>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Service Interfaces and Domain Types</h3>
            <p>
              The presence service defines explicit contracts for heartbeat frames, status updates, batch queries, and real time subscription events.
            </p>
            <CodeBlock language="typescript" code={presenceServiceInterfaces} />
          </section>

          <section>
            <h3>Batch Presence Query</h3>
            <p>
              Clients execute batch queries to fetch initial presence and last seen data when rendering chat lists or contact screens.
            </p>
            <CodeBlock language="http" code={batchQueryExample} />
          </section>

          <section>
            <h3>Client Heartbeat and Server Acknowledgment</h3>
            <p>
              Connected clients transmit periodic heartbeat frames to maintain active socket leases and refresh Redis presence keys.
            </p>
            <CodeBlock language="json" code={heartbeatExample} />
          </section>

          <section>
            <h3>Presence Subscription and Push Updates</h3>
            <p>
              Clients subscribe to presence updates for visible contacts and receive push events when friends transition state. Each push carries a monotonic revision so clients can discard stale updates and detect gaps that require a fresh read. The server derives the requesting user from the authenticated WebSocket session and validates requested contact IDs against relationship and privacy rules instead of trusting client supplied visibility claims.
            </p>
            <CodeBlock language="json" code={subscribeExample} />
          </section>

          <section>
            <h3>Common Error Responses</h3>
            <p>
              Standardized error responses returned across HTTP endpoints and WebSocket connection handshakes.
            </p>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>In Memory Key Schemas (Redis)</h3>
            <p>
              Redis stores ephemeral presence keys, per device connections, and active subscriber sets with strict TTL constraints.
            </p>
            <CodeBlock language="yaml" code={redisDataModelYaml} />
          </section>

          <section>
            <h3>Durable History Schema (Cassandra)</h3>
            <p>
              Apache Cassandra provides a partitioned, write optimized store for persisting historical last seen timestamps upon account level offline transitions.
            </p>
            <CodeBlock language="sql" code={lastSeenSchema} />
          </section>

          <section>
            <h3>Atomic Multi Device Evaluation Script (Lua)</h3>
            <p>
              An atomic Redis Lua script evaluates all registered device keys for a user, derives online, away, or offline state, and increments the account revision only when the aggregate status changes. This prevents an account from being prematurely marked offline while another device remains active.
            </p>
            <CodeBlock language="lua" code={multiDeviceLua} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <section>
            <h3>WebSocket Gateway Failure and Client Reconnection</h3>
            <p>
              When a WebSocket gateway node terminates unexpectedly, connected clients detect socket closure and initiate reconnection with randomized exponential backoff. Upon establishing a connection with a new gateway instance, the client issues a fresh heartbeat frame that updates the Redis connection registry. Presence delivery is restored as soon as the client reconnects and registers the new connection. The 60 second presence lease controls stale state cleanup rather than the reconnection latency itself.
            </p>
          </section>

          <section>
            <h3>Application Force Kill and Clean Disconnect Handling</h3>
            <p>
              When a mobile operating system force kills an application or network connectivity drops abruptly, the client cannot emit an explicit offline frame. The architecture handles this through the 60 second Redis device key expiration. Expiry detection runs asynchronously and a periodic repair sweep reconciles missed expiry notifications, so no synchronous cleanup is required on the heartbeat path.
            </p>
          </section>

          <section>
            <h3>Redis Cluster Outage and Graceful Degradation</h3>
            <p>
              If a Redis shard becomes temporarily unavailable during failover, the presence service degrades gracefully by returning an unknown status indicator rather than showing misleading offline markers. Heartbeat refreshes retry with bounded backoff while replica promotion completes. The service avoids unbounded buffering of heartbeat writes so a prolonged outage does not create a memory growth cascade.
            </p>
          </section>

          <section>
            <h3>Multi Device Offline Synchronization</h3>
            <p>
              Users frequently maintain active sessions across multiple devices simultaneously. Disconnecting from a single client must not mark the overall user account as offline. The system executes an atomic Lua script that evaluates all registered device keys. It keeps the account online when any device is online, changes it to away when connected devices exist but all are away, and declares it offline only when no active device key remains. The repair process removes device IDs from <code>user_devices:{'\u007b'}uid{'\u007d'}</code> when their presence keys no longer exist.
            </p>
          </section>

          <section>
            <h3>Network Flapping and Heartbeat Jitter Mitigation</h3>
            <p>
              Mobile networks frequently introduce packet delay and transient connection drops. As an optional hardened profile, the system can set key TTLs to 2.5 times the 30 second heartbeat interval, typically 75 to 90 seconds. This increases the failure detection bound compared with the base 60 second TTL. The dispatch worker can also apply a 10 second grace period before broadcasting an offline transition to subscribed friends, but that grace period must remain inside the separate propagation budget if the 5 second propagation SLO is strict.
            </p>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Typing Indicator Pipeline</h3>
            <p>
              When a user types, the client emits a typing signal throttled to at most once every 3 seconds over the active WebSocket connection. The presence gateway records an ephemeral key in Redis with a 5 second expiration using <code>SETEX typing:{'\u007b'}conversation_id{'\u007d'}:{'\u007b'}user_id{'\u007d'} 5 1</code> and routes the notification directly to conversation participants through Redis Pub/Sub. Because typing indicators represent transient UI feedback, no durable database persistence is required. In group conversations, updates are delivered exclusively to participants who currently have the chat window actively open.
            </p>
          </section>

          <section>
            <h3>Privacy Model and Access Enforcement</h3>
            <p>
              User privacy configurations have a durable authoritative source and are cached in Redis under <code>privacy:{'\u007b'}uid{'\u007d'}</code> containing rules for presence visibility, last seen timestamps, and typing indicators. Visibility levels include everyone, friends, nobody, and custom exclusion lists. Blocked relationships are maintained using Redis sets via <code>SADD presence_hidden:{'\u007b'}uid{'\u007d'} {'{'}blocked_uid{'}'}</code>. Cache invalidation or version checks propagate privacy changes promptly. The gateway strictly validates these permissions at two distinct stages. It checks them during initial batch query evaluation when rendering contact lists and again during real time push distribution before dispatching updates over WebSocket connections. If privacy state cannot be resolved reliably, the system suppresses the update rather than risk disclosure.
            </p>
          </section>

          <section>
            <h3>Multi Region Presence and Cross Region Fan Out</h3>
            <p>
              Presence states are typically homed within the user&apos;s primary region to maintain sub 5 second fan out latencies. Cross region gossip protocols that synchronize active states globally introduce significant network overhead, which remains unnecessary unless product requirements mandate near real time global visibility. For cross region contacts, a pull on chat open model provides a clean operational alternative to active global replication.
            </p>
          </section>

          <section>
            <h3>Related Systems and Core Concepts</h3>
            <p>
              User presence forms the backbone of real time collaboration and chat platforms. For deeper exploration of real time transport layers and complementary architectures, explore the related systems and foundational concepts below:
            </p>
            <ul>
              <li>
                <strong>Real Time Messaging</strong>: Explore connection management, message ordering, and delivery receipts in{" "}
                <Link prefetch={false} href="/system-design/problems/07-real-time-chat" className="content-internal-link">
                  Design Real Time Chat
                </Link>
                .
              </li>
              <li>
                <strong>Low Latency State and Caching</strong>: Learn key expiration, distributed locks, and pub-sub primitives in{" "}
                <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">
                  Redis Patterns for System Design
                </Link>
                .
              </li>
              <li>
                <strong>Decentralized State Dissemination</strong>: Examine peer to peer membership and failure detection algorithms in{" "}
                <Link prefetch={false} href="/system-design/core-concepts/28-gossip-protocol" className="content-internal-link">
                  Gossip Protocol
                </Link>
                .
              </li>
              <li>
                <strong>Transport Protocols</strong>: Contrast HTTP long polling, Server-Sent Events, and bidirectional sockets in{" "}
                <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">
                  Network Protocols: HTTP, gRPC, WebSocket, and DNS
                </Link>
                .
              </li>
              <li>
                <strong>Standard Architecture Frameworks</strong>: Review horizontal partitioning and fan out strategies in{" "}
                <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">
                  System Design Interview Patterns
                </Link>
                .
              </li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough and Time Management</h3>
            <ul>
              <li>
                <strong>25 minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on the core presence loop and fan out reduction unless staff depth is requested.</p>
                <ul className="minute-cut-list">
                  <li>Illustrate the core presence loop spanning client heartbeats, Redis key expiration via TTL, and friend fan out delivery (5 min)</li>
                  <li>Quantify 6.7M heartbeats/sec and why naive fan out produces 1B pushes per second (6 min)</li>
                  <li>Show coalescing: batch friend updates and cap fan out to ~15 pushes per presence change (5 min)</li>
                  <li>Separate online, away, and offline states and explain TTL based expiry when apps close without logout (5 min)</li>
                  <li>Staff only: privacy controls, presence subscriptions, and cross region consistency (4 min)</li>
                </ul>
              </li>
              <li>Model presence using periodic heartbeats combined with time to live expirations. The client emits a ping every 30 seconds with its active connection ID and activity state, while Redis executes SETEX for the device state with a 60 second expiration, eliminating direct database writes on the hot path.</li>
              <li>Route status changes through WebSocket gateways subscribed to Redis Pub/Sub channels keyed by user ID or conversation.</li>
              <li>On disconnection, allow Redis device keys to expire naturally. Detect expiry asynchronously through expiry notifications plus a repair sweep rather than running synchronous cleanup on the heartbeat path.</li>
              <li>Enforce privacy at both query time when the API filters blocked contacts and push time when the gateway checks permissions before forwarding status updates.</li>
              <li>Return raw UTC last seen timestamps from the server and let the client format relative phrases such as &quot;2 minutes ago&quot; based on local device timezones.</li>
              <li>Handle typing indicators as ephemeral Redis SETEX keys with a 5 second TTL and a 3-second client throttle, ensuring no database persistence overhead.</li>
              <li>Scale to 200M concurrent users using Redis Cluster sharded by user identifier, distributing active keys evenly across the cluster nodes.</li>
              <li>Avoid the common pitfall of polling a relational database every 5 seconds for every friend&apos;s online status, which causes query load to scale at O(friends x users) rather than O(users).</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Presence Architecture Paradigms: Centralized In Memory vs Decentralized Gossip</h3>
            <p>
              Selecting the underlying presence synchronization architecture balances query latency, operational complexity, and infrastructure cost across different user scales.
            </p>
            <ContentTable
              headers={["Architecture Paradigm", "Latency and Scalability Profile", "Operational Trade-offs and Best Use Case"]}
              rows={[
                {
                  factor: "Redis + TTL (Centralized Cluster) ⭐",
                  lsm: "Can provide sub millisecond read and write latency within a healthy regional cluster. The 200M user and 20+ shard figures are scenario assumptions. Actual capacity depends on shard hardware, key distribution, payload size, and observed workload.",
                  btree: "Recommended for modern messaging platforms. Simpler operational overhead and predictable partitioning by user ID, though cluster failovers require reconnection grace periods.",
                },
                {
                  factor: "Custom Gossip Protocol (Decentralized P2P)",
                  lsm: "Balanced gossip topologies can converge in roughly O(log N) dissemination rounds, but actual convergence depends on fan out, churn, and failure detection.",
                  btree: "Eliminates centralized storage bottlenecks entirely, but increases network background traffic and introduces complex convergence failure modes during network partitions.",
                },
                {
                  factor: "XMPP Presence Stanzas (Federated Standard)",
                  lsm: "Variable latency with XML parsing overhead. A 10M concurrent user point is an illustrative scale threshold, not a protocol limit.",
                  btree: "Standardized across federated enterprise chat systems, but XML serialization and naive quadratic room fan out can impose high memory and CPU overhead at consumer scale.",
                },
                {
                  factor: "Managed Presence (Firebase or Supabase)",
                  lsm: "Low latency socket hooks managed by cloud infrastructure. Fits low to medium concurrency, with scale and cost depending on the provider and usage pattern.",
                  btree: "Enables rapid prototyping with provider managed disconnect handling, while scale, cost, and control over fan out coalescing depend on the provider and usage pattern.",
                },
              ]}
            />
          </section>

          <section>
            <h3>Timestamp Formatting: Server Side vs Client Side Localization</h3>
            <p>
              Formatting presence and last seen timestamps requires deciding where relative string representations are constructed.
            </p>
            <p>
              The server transmits raw ISO-8601 or UNIX epoch timestamps, delegating string formatting to client applications. Client side localization respects device timezones, internationalization rules, and dynamic relative time counters without invalidating server side response caches. The client formats relative strings according to explicit evaluation windows:
            </p>
            <ContentTable
              headers={["Elapsed Duration", "Client Display Format", "Localization Rationale"]}
              rows={[
                {
                  factor: "Elapsed < 1 minute",
                  lsm: '"just now"',
                  btree: "Avoids confusing 0-minute countdowns while providing instantaneous feedback.",
                },
                {
                  factor: "1 to 59 minutes",
                  lsm: '"N minutes ago"',
                  btree: "Maintains high granularity context for recent activity without displaying noisy seconds.",
                },
                {
                  factor: "Earlier today",
                  lsm: '"today at 2:30 PM"',
                  btree: "Anchors the event to the user's current calendar day using local 12-hour or 24-hour formats.",
                },
                {
                  factor: "Yesterday",
                  lsm: '"yesterday at 10:15 PM"',
                  btree: "Distinguishes previous day interactions clearly without requiring full calendar dates.",
                },
                {
                  factor: "2 to 7 days",
                  lsm: '"Monday at 3:00 PM"',
                  btree: "Emphasizes the day of the week for recent context within the current week.",
                },
                {
                  factor: "Older than 7 days",
                  lsm: '"Mar 7"',
                  btree: "Condenses older timestamps to compact calendar month and day representations.",
                },
              ]}
            />
          </section>
        </div>
      ),
    },
  ],
};
