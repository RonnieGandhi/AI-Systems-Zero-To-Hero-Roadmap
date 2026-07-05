import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "DAU", calculation: "Given", value: "50M" },
  { metric: "Concurrent connections (peak)", calculation: "Given", value: "~10M" },
  { metric: "Messages / day", calculation: "50M DAU × 10 msgs", value: "500M" },
  { metric: "Messages / sec (avg)", calculation: "500M ÷ 86400", value: "~5.8K" },
  { metric: "Messages / sec (peak 10×)", calculation: "Given", value: "~58K" },
  { metric: "Avg text message size", calculation: "Given", value: "~200 bytes" },
  { metric: "Text storage / day", calculation: "500M × 200B", value: "~100 GB" },
  { metric: "Media messages (10%)", calculation: "50M/day × 500KB avg", value: "~25 TB/day (S3)" },
];

const sendMsgExample = `WebSocket Frame:
{
  "type": "send_message",
  "message_id": "client-generated-uuid",
  "conversation_id": "conv-uuid",
  "content": "Hey, how are you?",
  "content_type": "text",
  "timestamp": 1710320000000
}

Server Acknowledgment:
{
  "type": "ack",
  "message_id": "client-generated-uuid",
  "server_message_id": "snowflake-id",
  "status": "sent",
  "timestamp": 1710320000050
}`;

const recvMsgExample = `WebSocket Frame (pushed to recipient):
{
  "type": "new_message",
  "message_id": "snowflake-id",
  "conversation_id": "conv-uuid",
  "sender_id": "user-123",
  "content": "Hey, how are you?",
  "content_type": "text",
  "timestamp": 1710320000050
}`;

const statusExample = `WebSocket Frame:
{
  "type": "message_status",
  "message_id": "snowflake-id",
  "status": "delivered" | "read",
  "timestamp": 1710320001000
}`;

const restExample = `GET /api/v1/conversations/{conv_id}/messages?before={message_id}&limit=50
GET /api/v1/conversations
POST /api/v1/groups
POST /api/v1/groups/{group_id}/members`;

const messagesSchema = `CREATE TABLE messages (
    conversation_id   UUID,
    message_id        BIGINT,       -- Snowflake ID (time-ordered)
    sender_id         UUID,
    content           TEXT,         -- encrypted ciphertext
    content_type      VARCHAR,      -- text, image, video, voice
    media_url         TEXT,
    created_at        TIMESTAMP,
    PRIMARY KEY (conversation_id, message_id)
) WITH CLUSTERING ORDER BY (message_id DESC);`;

const userConvSchema = `CREATE TABLE user_conversations (
    user_id             UUID,
    last_message_at     TIMESTAMP,
    conversation_id     UUID,
    conversation_type   VARCHAR,     -- '1:1' or 'group'
    last_message_preview TEXT,
    unread_count        INT,
    PRIMARY KEY (user_id, last_message_at)
) WITH CLUSTERING ORDER BY (last_message_at DESC);`;

const usersSchema = `CREATE TABLE users (
    user_id     UUID PRIMARY KEY,
    phone       VARCHAR(20) UNIQUE,
    name        VARCHAR(128),
    avatar_url  TEXT,
    public_key  BLOB,           -- for E2EE
    created_at  TIMESTAMP
);`;

const groupsSchema = `CREATE TABLE groups (
    group_id    UUID PRIMARY KEY,
    name        VARCHAR(256),
    avatar_url  TEXT,
    created_by  UUID,
    max_members INT DEFAULT 256,
    created_at  TIMESTAMP
);

CREATE TABLE group_members (
    group_id    UUID,
    user_id     UUID,
    role        ENUM('admin', 'member'),
    joined_at   TIMESTAMP,
    PRIMARY KEY (group_id, user_id)
);`;

const kafkaEventDesign = `Topic: chat-server-{server_id}
  Partitions: 1 per chat-server instance (or partition by server_id hash)
  Partition key: recipient_user_id
  Retention: 24 hours (online delivery buffer)
  Replication factor: 3, min.insync.replicas: 2

Producer: Chat Server (cross-server routing when recipient on different pod)
  Event: { message_id, conversation_id, sender_id, recipient_id, payload, timestamp }

Topic: group-fanout-{group_id}
  Partitions: 16 per large group
  Partition key: member_user_id
  Retention: 24 hours
  Producer: Group Service for groups > 50 members

Topic: push-notifications
  Partitions: 64
  Partition key: user_id
  Retention: 7 days
  Producer: Chat Server when recipient offline
  Event: { user_id, conversation_id, sender_name, unread_count, collapse_key }

Consumer groups:
  1. chat-server consumers — each pod consumes its server_id topic for delivery
  2. group-fanout-workers — route to member chat servers via Session Service lookup
  3. push-workers — APNs/FCM with collapse ("Alice sent 5 messages")
  DLQ: push-notifications-dlq after 3 retries

Sync path: persist to Cassandra → ACK sender → route via Session Service (local WS or Kafka)
Async path: offline push via push-notifications; group fan-out via group topics`;

const commonApiErrors = buildApiErrors(["realtime"], []);
export const content: ProblemContent = {
  slug: "07-real-time-chat",
      stars: 4,
  category: "messaging",
  difficulty: "medium",
  companies: ["Meta","Slack","Microsoft","Discord"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["03-network-protocols-http-grpc-websocket-dns","31-system-design-interview-patterns","12-caching-patterns-and-invalidation","17-message-queues-fundamentals"],
  seniorDepth: {
  "slug": "07-real-time-chat",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "The connection-state problem. Nail WebSocket scaling (sticky sessions vs pub/sub), message ordering per conversation, group fan-out math, and offline delivery without blocking the hot path.",
    "arch50": "Add read receipts, presence, typing indicators, and media upload flow. Discuss when to use CRDTs vs server-assigned sequence numbers.",
    "arch75": "Staff: E2E encryption key exchange (Signal protocol sketch), multi-device sync, and what breaks at 500M concurrent connections."
  },
  "preamble": {
    "prompt": "Design a real-time chat application like WhatsApp or Slack. Users send 1:1 and group messages with delivery in under 1 second. Support offline message delivery, read receipts, and optional end-to-end encryption.",
    "clarifyingQuestions": [
      {
        "question": "1:1 only or groups — and what's the max group size?",
        "why": "Group fan-out is O(members) per message. 256-member Slack channel vs 50-person WhatsApp group drives completely different push architecture."
      },
      {
        "question": "Do we need message ordering guarantees within a conversation?",
        "why": "Per-conversation total order requires a single sequence authority; cross-device sync adds complexity."
      },
      {
        "question": "Online-only delivery or persistent offline queue?",
        "why": "Offline queue means durable write before ACK — changes write path from fire-and-forget to at-least-once with idempotency."
      },
      {
        "question": "E2E encryption required or server-readable messages?",
        "why": "E2E means server stores ciphertext only — search, moderation, and read receipts become client-side problems."
      }
    ],
    "inScope": [
      "1:1 and group messaging with sub-second delivery",
      "WebSocket connection management at scale",
      "Message persistence and offline delivery",
      "Read receipts and delivery status",
      "High-level E2E encryption architecture"
    ],
    "outOfScope": [
      "Voice/video calling (WebRTC is a separate design)",
      "Full Signal protocol implementation details",
      "Content moderation ML pipeline",
      "Billing and enterprise SSO"
    ],
    "assumptions": [
      "50M DAU, 500M messages/day (~5.8K msg/sec avg, 50K peak)",
      "Average group size 8, max 256 members",
      "Messages retained 1 year; media in object storage",
      "99.9% message delivery within 5 seconds when recipient online"
    ]
  },
  "probes": [
    {
      "question": "How do you scale WebSockets to 50M concurrent connections?",
      "answer": "Connection gateway tier: stateful pods with consistent-hash routing (user_id → pod). Each pod holds ~50K connections (epoll/kqueue, 64KB buffers ≈ 3GB RAM). Horizontal scale to ~1000 pods. Cross-pod delivery via Redis Pub/Sub or dedicated message bus (NATS/Kafka with compacted presence topic). Sticky sessions at L4 LB (IP hash or session cookie). Heartbeat every 30s; dead connections cleaned in 90s. Never store connection state in a central DB — it's ephemeral per pod. Monitor: connections/pod, pub/sub lag, memory per connection.",
      "level": "senior"
    },
    {
      "question": "How do you guarantee message ordering within a conversation?",
      "answer": "Server-assigned monotonic sequence number per conversation_id (Cassandra counter or Redis INCR on conversation partition). Client sends message with client-side UUID for idempotency; server assigns seq and broadcasts {seq, msg}. Clients buffer out-of-order arrivals and display when seq is contiguous. For multi-device: same user_id receives same seq stream — all devices show identical order. Trade-off: single sequence authority per conversation creates a hot partition for celebrity DMs — shard by conversation_id hash, acceptable because one conversation = one ordering domain. CRDTs only if offline-first collaborative editing; overkill for chat.",
      "level": "senior"
    },
    {
      "question": "Group message fan-out — push to 256 members how?",
      "answer": "Write path: (1) persist message once to Cassandra (conversation_id, seq, payload); (2) publish to fan-out service. Small groups (≤50): synchronous push via pub/sub to each member's gateway pod — 50 Redis PUBLISH calls, ~2ms. Large groups (≤256): async fan-out via Kafka topic partitioned by member_id hash; each gateway pod consumes its partition and pushes to local connections. Offline members: write to per-user inbox queue (Cassandra: user_id → message_ids) — pull on reconnect. Math: 50K msg/sec × 8 avg members = 400K pushes/sec peak — pub/sub handles this; 256-member groups are rare, batch them async.",
      "level": "senior"
    },
    {
      "question": "Read receipts — how without N² updates?",
      "answer": "Don't broadcast per-read to all members. Store read_cursor per (user_id, conversation_id) in Redis — highest seq the user has seen. On app foreground or scroll-to-bottom, client sends read_up_to_seq. Server updates cursor; for 1:1, notify sender only if cursor advanced (single push). For groups: aggregate — only notify message author when all members read (or show '12/15 read' computed lazily on open). Typing indicators: ephemeral, no persistence, TTL 5s in Redis, max 1 update/2s per user. Receipt storms during large group reads are the failure mode — debounce cursor updates to 1/sec per user.",
      "level": "staff"
    },
    {
      "question": "Offline user sends a message — what happens?",
      "answer": "Client queues locally with client_uuid. On reconnect: POST /messages with idempotency key. Server: check idempotency table (client_uuid → server_seq); if exists, return cached ACK; else assign seq, persist, fan-out. Recipient offline: message lands in inbox table; push notification via APNs/FCM with truncated preview (no E2E content). On recipient connect: WebSocket session starts → sync API returns messages where seq > last_seen_seq, paginated 100 at a time. At-least-once delivery: client deduplicates by server seq. Write-before-ACK: server persists to Cassandra before returning 200 — prevents message loss on gateway crash.",
      "level": "senior"
    },
    {
      "question": "E2E encryption — what changes in your architecture?",
      "answer": "Server stores ciphertext + metadata (sender, timestamp, seq) only. Key exchange: Signal protocol (X3DH + Double Ratchet) — clients exchange pre-key bundles via server relay, server never sees private keys. Multi-device: each device has own key bundle; sender encrypts per-device or uses sender keys for groups. Implications: (1) no server-side search — client indexes locally; (2) read receipts are encrypted control messages; (3) new device = key re-distribution to contacts; (4) group E2E uses Sender Keys (WhatsApp model) — one symmetric key per sender per group, rotated on member change. Server role: opaque relay + key directory. Legal/compliance: you can't read messages — state this explicitly.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — MVP (monolith, online-only)",
      "description": "Single Node.js/Go service with WebSocket + REST. PostgreSQL for messages. In-memory connection map. No offline delivery, no groups >10.",
      "components": [
        "Monolith WS gateway",
        "PostgreSQL",
        "In-memory connections"
      ],
      "trigger": "Connection count exceeds 10K per instance; need horizontal WS scaling"
    },
    {
      "phase": "Phase 2 — Scale (50M DAU, offline + groups)",
      "description": "Dedicated connection gateway fleet with sticky LB. Cassandra for message store (partition by conversation_id). Redis Pub/Sub for cross-pod delivery. Kafka for async group fan-out. Push notification service for offline.",
      "components": [
        "WS gateway fleet",
        "Cassandra",
        "Redis Pub/Sub",
        "Kafka fan-out",
        "APNs/FCM"
      ],
      "trigger": "Celebrity DM hot partitions; multi-region latency >100ms for international users"
    },
    {
      "phase": "Phase 3 — Global + E2E (multi-DC, encryption)",
      "description": "Multi-region Cassandra (LOCAL_QUORUM writes, LOCAL_ONE reads). CRDT-free ordering via region-local seq with cross-region replication lag accepted (<500ms). Client-side E2E with key server. CDN for media attachments (S3 + CloudFront).",
      "components": [
        "Multi-DC Cassandra",
        "Key directory service",
        "S3 + CDN",
        "Geo-routed gateways"
      ],
      "trigger": "Regulatory requirement for E2E in EU; or 500M+ concurrent connections"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Message delivery (online recipient)",
        "target": "p99 < 1s",
        "rationale": "Core UX — users expect instant chat"
      },
      {
        "metric": "Message delivery (offline → push)",
        "target": "p99 < 30s",
        "rationale": "Push pipeline includes APNs/FCM latency"
      },
      {
        "metric": "WebSocket connection success rate",
        "target": "99.9%",
        "rationale": "Failed handshakes = user can't chat at all"
      },
      {
        "metric": "Message durability",
        "target": "99.999%",
        "rationale": "Write-before-ACK; no accepted message may be lost"
      }
    ],
    "incidents": [
      {
        "scenario": "Redis Pub/Sub cluster partition during peak hours",
        "detection": "Cross-pod message delivery lag >5s; users report messages not appearing despite send ACK",
        "mitigation": "Failover to Kafka-based delivery (pre-provisioned dual path); drain affected gateway pods; clients auto-reconnect with exponential backoff; replay from last_seen_seq on reconnect"
      },
      {
        "scenario": "Cassandra hot partition on viral group chat",
        "detection": "Single conversation_id p99 write latency >200ms; seq assignment timeouts",
        "mitigation": "Temporary rate limit on group message sends; split conversation into threads; pre-warm partition with dedicated coordinator node; alert when any conversation exceeds 100 msg/sec"
      },
      {
        "scenario": "Push notification storm after regional outage recovery",
        "detection": "APNs/FCM rate limit 429s; inbox sync API QPS 10× baseline",
        "mitigation": "Throttle push to 1 per user per 30s with batch summary ('47 unread messages'); prioritize 1:1 over group; scale inbox sync read replicas; stagger reconnect waves via jittered client backoff"
      }
    ],
    "costDrivers": [
      "WebSocket gateway fleet: ~1000 pods × 50K connections — dominated by RAM and cross-AZ traffic",
      "Cassandra storage: 500M msgs/day × 500 bytes × 365 days ≈ 90 TB/year before compaction",
      "Push notifications: $0.001/notification × offline delivery volume — often largest ops cost",
      "Media in S3: eclipses message text storage; lifecycle to Glacier after 90 days"
    ],
    "multiRegion": "User home region owns conversation state (conversation_id hashed to region). Cross-region messages replicate async — accept 200-500ms inter-region delivery. Gateways route to home region via global load balancer + user region registry in Redis. E2E keys replicated separately via key directory with conflict-free merge on device registration."
  }
} as any,
  title: "Design a Real-Time Chat Application (WhatsApp / Slack)",
  order: 7,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Confirm one-to-one vs group chat, message ordering, delivery receipts, and online presence with your interviewer before drawing boxes.</p>
          <ul>
          <li><strong>1:1 messaging</strong>: Send and receive text messages between two users in real-time</li>
          <li><strong>Group messaging</strong>: Support group chats with up to 256 members (WhatsApp) or thousands (Slack channels)</li>
          <li><strong>Online/Offline presence</strong>: Show whether a user is online, offline, or last seen</li>
          <li><strong>Read receipts</strong>: Show sent ✓, delivered ✓✓, and read (blue ✓✓) status</li>
          <li><strong>Media sharing</strong>: Send images, videos, documents, voice messages</li>
          <li><strong>Message history</strong>: Persist messages and allow history retrieval with pagination</li>
          <li><strong>Push notifications</strong>: Notify offline users of new messages</li>
          <li><strong>End-to-end encryption</strong> (for WhatsApp-style): Messages encrypted on device, server cannot read content</li>
        </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Message delivery latency and per-conversation ordering are what matter most. Your interviewer will probe WebSocket scaling and what happens when two users message across different gateway pods. Presence can be eventually consistent.</p>
          <ul>
          <li><strong>Ultra-Low Latency</strong>: Message delivered in &lt; 100 ms between online users</li>
          <li><strong>High Availability</strong>: 99.99% uptime: chat is a core communication tool</li>
          <li><strong>Message Ordering</strong>: Messages within a conversation must appear in correct order</li>
          <li><strong>Durability</strong>: Messages must never be lost (stored reliably)</li>
          <li><strong>Scalability</strong>: Support 1B+ users, 100M+ concurrent connections</li>
          <li><strong>Consistency</strong>: Messages must be delivered at least once (at-least-once, idempotent on client)</li>
          <li><strong>Offline Support</strong>: Messages sent to offline users are delivered when they come back online</li>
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
        <p>Concurrent connections and messages per second drive your WebSocket gateway sizing and shard count.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: ask about cross-server routing before drawing storage — User A on pod 1 messaging User B on pod 2 is the first scaling question.</p>
          </div>
          <p>
            Walk the diagram by connection lifecycle first, then message flow. Each user opens a persistent WebSocket to a
            gateway pod; the session registry records which pod owns which user. Incoming messages persist to Cassandra,
            then fan out to online recipients via Redis Pub/Sub or Kafka depending on durability needs.
          </p>
          <p>
            Online users get sub-100ms delivery over the WebSocket hot path. Offline users never block the sender — the
            message is durably stored, a push notification fires via APNs/FCM, and the client syncs history on reconnect
            using cursor-based pagination on <code>message_id</code>. Group chats add a fan-out step: one write, N session
            lookups, N cross-pod deliveries.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            Work through connection management, message flow, and group chat fan-out in that order. Your interviewer will
            usually spend the most time on cross-pod routing and ordering — save E2E encryption for a staff follow-up unless asked.
          </p>
          <section>
            <h3>WebSocket Connection &amp; Chat Servers</h3>
            <ul>
              <li><strong>Why WebSocket</strong>: HTTP is request-response (half-duplex). WebSocket provides full-duplex, persistent connection: essential for real-time messaging</li>
              <li><strong>How</strong>:
                <ol>
                  <li>Client opens WebSocket connection to a chat server (via load balancer)</li>
                  <li>Connection is kept alive with heartbeats (every 30 seconds)</li>
                  <li>Messages are sent/received over this connection in real-time</li>
                  <li>If connection drops, client reconnects with exponential backoff</li>
                </ol>
              </li>
              <li><strong>Scaling</strong>: Each chat server handles ~100K concurrent WebSocket connections
                <ul>
                  <li>~10M concurrent users / 100K per server = <strong>~100 chat servers</strong></li>
                </ul>
              </li>
              <li><strong>Sticky sessions</strong>: A user's WebSocket must remain on the same server for the duration of the connection. Use consistent hashing on <code>user_id</code> at the L4 load balancer</li>
              <li><strong>Connection state</strong>: Each server maintains an in-memory map: <code>user_id → WebSocket connection</code></li>
            </ul>
          </section>

          <section>
            <p>Cross-pod routing depends on knowing which gateway owns each user — this registry is the lookup every message send hits.</p>
            <h3>Session Service + Redis</h3>
            <ul>
              <li><strong>Purpose</strong>: Track which chat server each user is connected to</li>
              <li><strong>Data</strong>: <code>session:{'\u007b'}user_id{'\u007d'}</code> → <code>{'\u007b'}server_id, connected_at, last_active{'\u007d'}</code></li>
              <li><strong>Why Redis</strong>: In-memory, sub-ms lookups, supports TTL for auto-cleanup</li>
              <li><strong>Flow</strong>: When user connects, chat server registers in Redis. When user disconnects, entry is removed</li>
            </ul>
          </section>

          <section>
            <p>Message ordering and delivery guarantees are defined here.</p>
            <h3>Message Router (Cross-Server Communication)</h3>
            <ul>
              <li><strong>Problem</strong>: User A is on Chat Server 1, User B is on Chat Server 2. How does the message get from Server 1 to Server 2?</li>
              <li><strong>Solution 1: Redis Pub/Sub</strong>:
                <ul>
                  <li>Each chat server subscribes to a Redis channel named after its server_id</li>
                  <li>To route a message: look up recipient's server_id in Session Service → publish to that server's channel</li>
                  <li><strong>Pros</strong>: Simple, low latency</li>
                  <li><strong>Cons</strong>: Redis Pub/Sub is fire-and-forget (no persistence). If the subscriber is slow, messages can be lost</li>
                </ul>
              </li>
              <li><strong>Solution 2: Kafka</strong> (recommended for durability):
                <ul>
                  <li>Topic per chat server or per user-range</li>
                  <li>Each chat server is a consumer for its assigned partitions</li>
                  <li><strong>Pros</strong>: Durable, replayable, handles backpressure</li>
                  <li><strong>Cons</strong>: Slightly higher latency (~5-10ms) vs Redis Pub/Sub (~1ms)</li>
                </ul>
              </li>
              <li><strong>Hybrid</strong>: Use Redis Pub/Sub for online → online delivery (fast path). Use Kafka as durable fallback for offline users and reliability</li>
            </ul>
          </section>

          <section>
            <p>Message ordering and delivery guarantees are defined here.</p>
            <h3>Message Service</h3>
            <ul>
              <li><strong>Purpose</strong>: Persist messages, retrieve chat history</li>
              <li><strong>Write flow</strong>:
                <ol>
                  <li>Receive message from chat server</li>
                  <li>Assign a monotonically increasing <code>message_id</code> per conversation (using Snowflake or per-conversation counter)</li>
                  <li>Write to Cassandra</li>
                  <li>Update conversation's <code>last_message</code> in cache</li>
                </ol>
              </li>
              <li><strong>Read flow</strong>: Paginated retrieval: <code>SELECT * FROM messages WHERE conversation_id = ? AND message_id &lt; ? ORDER BY message_id DESC LIMIT 20</code></li>
            </ul>
          </section>

          <section>
            <p>Partition key design determines lookup performance.</p>
            <h3>Cassandra (Message Store)</h3>
            <ul>
              <li><strong>Why Cassandra</strong>:
                <ul>
                  <li>Write-heavy workload (~58K writes/sec peak for text messages)</li>
                  <li>Natural time-series access pattern (messages by conversation, ordered by time)</li>
                  <li>Horizontal scaling, multi-DC replication</li>
                  <li>No complex joins needed</li>
                </ul>
              </li>
              <li><strong>Partition key</strong>: <code>conversation_id</code> (all messages for a chat are co-located)</li>
              <li><strong>Clustering key</strong>: <code>message_id</code> (ordered retrieval)</li>
            </ul>
          </section>

          <section>
            <p>Online status can be eventually consistent — messages cannot.</p>
            <h3>Presence / Online Status</h3>
            <ul>
              <li><strong>How</strong>:
                <ul>
                  <li>When user connects → set <code>presence:{'\u007b'}user_id{'\u007d'}</code> = "online" in Redis (with TTL 60s)</li>
                  <li>Heartbeat every 30s resets the TTL</li>
                  <li>If no heartbeat → key expires → user is "offline"</li>
                  <li>Last seen = <code>last_active</code> timestamp from session entry</li>
                </ul>
              </li>
              <li><strong>Fan-out</strong>: When user's presence changes, notify their contacts who are online
                <ul>
                  <li>For users with many contacts, this is expensive → batch and throttle presence updates</li>
                  <li>Only show presence for active conversations (Slack approach)</li>
                </ul>
              </li>
            </ul>
          </section>

          <section>
            <p>We&apos;ll walk through Group Service next on the diagram.</p>
            <h3>Group Service</h3>
            <ul>
              <li><strong>Manages</strong>: Group creation, membership, admin roles</li>
              <li><strong>Group message delivery</strong>:
                <ol>
                  <li>Sender sends message to group</li>
                  <li>Group Service fetches member list</li>
                  <li>For each member: look up session → route message to their chat server</li>
                  <li>Store one copy of the message in DB (not N copies)</li>
                </ol>
              </li>
              <li><strong>Optimization</strong>: For large groups (1000+ members), use Kafka topic per group. Members' chat servers subscribe to the group topic</li>
            </ul>
          </section>

          <section>
            <p>We&apos;ll walk through Media Service next on the diagram.</p>
            <h3>Media Service</h3>
            <ul>
              <li><strong>Flow</strong>:
                <ol>
                  <li>Client uploads media to Media Service (HTTP, not WebSocket: WebSocket is for text)</li>
                  <li>Media Service stores in S3, generates a CDN URL</li>
                  <li>Client sends a message with the media URL (not the binary) over WebSocket</li>
                  <li>Recipient fetches media from CDN</li>
                </ol>
              </li>
              <li><strong>Thumbnail generation</strong>: For images/videos, generate a low-res thumbnail (&lt; 10 KB) stored inline in the message: displayed before full media is downloaded</li>
              <li><strong>Size limits</strong>: Max file size ~100 MB. For large files, use multipart upload with resumable support</li>
            </ul>
          </section>

          <section>
            <p>Channel adapters isolate provider-specific retry logic.</p>
            <h3>Push Notification Service</h3>
            <ul>
              <li><strong>When triggered</strong>: Chat Server detects recipient is OFFLINE (no session in Redis) → publishes to Kafka topic <code>push-notifications</code></li>
              <li><strong>Consumer</strong> picks up the event and sends via:
                <ul>
                  <li><strong>APNs</strong> (Apple Push Notification Service) for iOS</li>
                  <li><strong>FCM</strong> (Firebase Cloud Messaging) for Android</li>
                  <li><strong>Web Push</strong> for browser clients</li>
                </ul>
              </li>
              <li><strong>Notification content</strong>: "Alice sent you a message" (NOT the full message content: for E2EE, server can't read it)</li>
              <li><strong>Batching / collapsing</strong>: If multiple messages arrive while user is offline, collapse into "Alice sent you 5 messages" (not 5 separate push notifications)</li>
              <li><strong>Badge count</strong>: Update unread badge count via silent push (iOS) or data message (Android)</li>
              <li><strong>Rate limiting</strong>: Max 1 push per conversation per 30 seconds to avoid spamming</li>
            </ul>
          </section>

          <section>
            <p>We&apos;ll walk through E2EE Key Service next on the diagram.</p>
            <h3>E2EE Key Service</h3>
            <ul>
              <li><strong>Public key directory</strong>: Each user registers their public key (identity key + signed pre-key + one-time pre-keys) with the server</li>
              <li><strong>Key exchange (X3DH)</strong>: When Alice wants to message Bob for the first time:
                <ol>
                  <li>Alice fetches Bob's pre-key bundle from Key Service</li>
                  <li>Alice performs X3DH to derive a shared secret</li>
                  <li>Alice encrypts the first message with this shared secret</li>
                  <li>Bob receives the message + Alice's ephemeral public key → derives the same shared secret</li>
                </ol>
              </li>
              <li><strong>Pre-key rotation</strong>: One-time pre-keys are consumed on use. Client periodically uploads new batches (100 pre-keys at a time). If exhausted → fall back to signed pre-key (less forward secrecy)</li>
              <li><strong>Double Ratchet</strong>: After initial key exchange, each message derives a new key: so compromise of one key doesn't expose other messages</li>
            </ul>
          </section>

          <section>
            <p>The event bus decouples producers from consumers and buffers traffic spikes.</p>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>

          <section>
            <p>We&apos;ll walk through End-to-End Encryption (E2EE) next on the diagram.</p>
            <h3>End-to-End Encryption (E2EE)</h3>
            <ul>
              <li><strong>Signal Protocol</strong> (used by WhatsApp):
                <ul>
                  <li>Each user generates a key pair (public + private)</li>
                  <li>Public key registered with the server</li>
                  <li>Messages encrypted with recipient's public key on sender's device</li>
                  <li>Server stores encrypted ciphertext: cannot read the content</li>
                  <li>Key exchange uses X3DH (Extended Triple Diffie-Hellman)</li>
                  <li>Forward secrecy via Double Ratchet algorithm</li>
                </ul>
              </li>
            </ul>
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
          <p>WebSocket for real-time plus REST for history sync is the pattern most interviewers expect.</p>
          <section>
            <h3>Send Message</h3>
            <CodeBlock language="json" code={sendMsgExample} />
          </section>
          <section>
            <h3>Receive Message</h3>
            <CodeBlock language="json" code={recvMsgExample} />
          </section>
          <section>
            <h3>Message Status Updates</h3>
            <CodeBlock language="json" code={statusExample} />
          </section>
          <section>
            <h3>REST APIs (for non-real-time operations)</h3>
            <CodeBlock language="http" code={restExample} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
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
          <p>Message store partitioned by conversation ID; presence in Redis with TTL.</p>
          <section>
            <h3>Cassandra: Messages</h3>
            <CodeBlock language="sql" code={messagesSchema} />
          </section>
          <section>
            <h3>Cassandra: Conversations per User</h3>
            <CodeBlock language="sql" code={userConvSchema} />
          </section>
          <section>
            <h3>Redis: Session &amp; Presence</h3>
            <CodeBlock language="text" code={`# Session (which server is user connected to)
Key:    session:{user_id}
Value:  Hash { server_id, connected_at, device_type }
TTL:    300 (5 min, refreshed by heartbeat)

# Presence
Key:    presence:{user_id}
Value:  "online"
TTL:    60 (refreshed by heartbeat every 30s)

# Last Seen (persisted separately)
Key:    last_seen:{user_id}
Value:  epoch_timestamp`} />
          </section>
          <section>
            <h3>MySQL: User &amp; Group Metadata</h3>
            <CodeBlock language="sql" code={usersSchema} />
            <CodeBlock language="sql" code={groupsSchema} />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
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
          <p>Gateway failure, message ordering across partitions, and offline sync are the hard parts.</p>
          <h3>General</h3>
          <ContentTable
            headers={["Technique", "Application"]}
            rows={[
              { technique: "Message persistence before ack", application: "Message written to Cassandra before server sends 'sent' ack to sender" },
              { technique: "Client-side retry", application: "Client retries sending if no ack received within timeout" },
              { technique: "Idempotent writes", application: "message_id generated by client → duplicate sends are idempotent" },
              { technique: "Multi-DC replication", application: "Cassandra + Redis replicated across data centers" },
            ]}
          />

          <h3>Problem-Specific</h3>

          <section>
            <h4>1. Chat Server Crashes (User Loses WebSocket)</h4>
            <ul>
              <li>Client detects connection loss, reconnects to another chat server</li>
              <li>New server registers new session in Redis</li>
              <li>Client sends "sync" request: "Give me all messages after message_id X"</li>
              <li>Server fetches from Cassandra and delivers missed messages</li>
              <li><strong>No messages lost</strong>: All messages are persisted in Cassandra before ack</li>
            </ul>
          </section>

          <section>
            <h4>2. Message Ordering</h4>
            <ul>
              <li>Scenario: Two rapid messages arrive at different servers out of order</li>
              <li><strong>Solution</strong>:
                <ul>
                  <li>Messages have Snowflake IDs (time-ordered within sender)</li>
                  <li>Client sorts by message_id before displaying</li>
                  <li>Server stores with clustering by message_id → reads are ordered</li>
                </ul>
              </li>
            </ul>
          </section>

          <section>
            <h4>3. Offline Message Delivery</h4>
            <ul>
              <li>User B is offline when User A sends a message</li>
              <li>Message is persisted in Cassandra</li>
              <li><code>unread_count</code> incremented in <code>user_conversations</code></li>
              <li>Push notification sent via APNs/FCM</li>
              <li>When User B comes online → sync: fetch all messages with <code>message_id &gt; last_seen_message_id</code></li>
            </ul>
          </section>

          <section>
            <h4>4. Group Message Fan-Out</h4>
            <ul>
              <li>256-member group: message must be delivered to 256 users</li>
              <li><strong>Solution</strong>: Don't fan out to all 256 as individual messages. Store once in DB. Each online member's chat server pulls/receives the message. Offline members sync on reconnect</li>
            </ul>
          </section>

          <section>
            <h4>5. Presence Thundering Herd</h4>
            <ul>
              <li>User with 10,000 contacts comes online → must notify all 10K contacts</li>
              <li><strong>Solution</strong>:
                <ul>
                  <li>Only notify contacts who have an active conversation open with this user</li>
                  <li>Batch presence updates (send every 5 seconds, not instantly)</li>
                  <li>For contacts not in the active view, fetch presence lazily when they open the chat</li>
                </ul>
              </li>
            </ul>
          </section>

          <section>
            <h4>6. Split Brain (Network Partition Between DCs)</h4>
            <ul>
              <li>Users in DC-A and DC-B both send messages to the same conversation</li>
              <li><strong>Solution</strong>: Cassandra's eventual consistency + LWW (Last-Write-Wins) with Snowflake timestamps. Both messages are preserved (no conflict for chat: append-only model)</li>
            </ul>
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
          <p>End-to-end encryption, typing indicators, and message search are common extensions.</p>
          <section>
            <h3>Message Sync Protocol</h3>
            <ul>
              <li>Each client tracks <code>last_synced_message_id</code> per conversation</li>
              <li>On reconnect: <code>GET /messages?conversation_id=X&amp;after=last_synced_message_id</code></li>
              <li>For first-time device: full sync of recent N messages per conversation</li>
            </ul>
          </section>

          <section>
            <h3>Typing Indicators</h3>
            <ul>
              <li>User A starts typing → send <code>{'\u007b'}&quot;type&quot;: &quot;typing&quot;, &quot;conversation_id&quot;: &quot;...&quot;, &quot;user_id&quot;: &quot;...&quot;{'\u007d'}</code> over WebSocket</li>
              <li>Ephemeral: not persisted, only forwarded to online participants</li>
              <li>Auto-expires after 5 seconds of inactivity</li>
            </ul>
          </section>

          <section>
            <h3>Message Search</h3>
            <ul>
              <li>Full-text search on messages using <strong>Elasticsearch</strong></li>
              <li>Index: messages by <code>user_id</code> + <code>conversation_id</code> + <code>content</code></li>
              <li>Note: With E2EE, server can't index encrypted content. Search must happen client-side (WhatsApp approach)</li>
            </ul>
          </section>

          <section>
            <h3>Multi-Device Support</h3>
            <ul>
              <li>One user on phone + tablet + web simultaneously</li>
              <li>Session Service stores multiple sessions per user: <code>sessions:{'\u007b'}user_id{'\u007d'}</code> → SET of <code>{'{'}server_id, device_id{'}'}</code></li>
              <li>Messages delivered to ALL active devices</li>
              <li>Read receipts synced across devices</li>
            </ul>
          </section>

          <section>
            <h3>Rate Limiting</h3>
            <ul>
              <li>Max 100 messages per minute per user (prevent spam bots)</li>
              <li>Max 256 members per group (WhatsApp) or configurable (Slack)</li>
              <li>Max file size: 100 MB</li>
            </ul>
          </section>

          <section>
            <h3>Data Retention</h3>
            <ul>
              <li>Store messages for 90 days (WhatsApp doesn't store after delivery for E2EE)</li>
              <li>Or indefinitely (Slack enterprise) with archival to cold storage (S3 Glacier)</li>
            </ul>
          </section>

          <section>
            <h3>Related problems</h3>
            <p>
              WebSocket scaling and cross-pod routing overlap <strong>#50 User Presence</strong>. Offline push delivery
              connects to <strong>#05 Notification System</strong>. Group fan-out math mirrors <strong>#06 News Feed</strong>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Scope chat modes: 1:1 vs group (3 min)</li>
                <li>WebSocket lifecycle + session registry (6 min)</li>
                <li>Cross-pod routing via Redis Pub/Sub or Kafka (6 min)</li>
                <li>Per-conversation ordering with sequence IDs (5 min)</li>
                <li>Offline sync + push on reconnect (5 min)</li>
              </ul>
            </li>
              <li>Scope the chat modes first — 1:1, group, and channels have different fan-out and storage costs; pick one to depth, mention others.</li>
              <li>Draw the connection lifecycle: WebSocket handshake → session registry → heartbeat/reconnect — this is where scaling interviews focus.</li>
              <li>Guarantee per-conversation message ordering with a monotonic sequence ID assigned by the Message Service (single authority per conversation_id — not client timestamps); cross-conversation ordering is not required.</li>
              <li>If E2E is in scope: sketch X3DH key exchange (pre-key bundles in Key Service) and Double Ratchet per message — server relays ciphertext only.</li>
              <li>Frame delivery guarantees using CAP Theorem and Consistency Models — online users get real-time push; offline users sync on reconnect.</li>
              <li>Persist messages through Kafka or a write-ahead log before acknowledging delivery, so crashes do not lose in-flight messages.</li>
              <li>For large groups, avoid naive broadcast — use a fan-out service or channel-based pub/sub rather than N individual WebSocket writes.</li>
              <li>Address multi-device sync: deliver to all active sessions and reconcile read receipts across devices.</li>
              <li>Common pitfall: storing every WebSocket on a single server without a connection registry and sticky routing strategy.</li>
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
          <p>Compare WebSocket gateways vs long polling, and Kafka vs Redis pub/sub for fan-out.</p>
          <section>
            <h3>WebSocket vs Long Polling vs SSE: Why WebSocket?</h3>
            <ContentTable
              headers={["Protocol", "How", "Latency", "Bi-directional", "Connection Cost", "Best For"]}
              rows={[
                { protocol: "WebSocket ⭐", how: "Persistent TCP connection, full-duplex", latency: "< 100ms", bidir: "✓ (both ways)", cost: "1 TCP connection per client", best: "Chat, gaming, collaborative editing" },
                { protocol: "Long Polling", how: "Client sends request, server holds until data available", latency: "100-500ms", bidir: "✗ (simulated)", cost: "New HTTP request per message received", best: "Fallback when WebSocket not available" },
                { protocol: "SSE", how: "Persistent HTTP connection, server to client only", latency: "< 100ms", bidir: "✗ (server to client only)", cost: "1 HTTP connection per client", best: "News feeds, notifications" },
                { protocol: "HTTP Polling", how: "Client polls every N seconds", latency: "N seconds", bidir: "✗", cost: "New HTTP request every N seconds", best: "Not suitable for chat" },
              ]}
            />
            <p><strong>Why WebSocket is ideal for chat</strong>:</p>
            <ol>
              <li>Bi-directional: Client sends messages AND receives messages on the same connection</li>
              <li>Low latency: No HTTP overhead per message (WebSocket frames are tiny: 2-14 bytes header vs 200+ bytes for HTTP headers)</li>
              <li>Efficient: 500M users × 1 WebSocket each = 500M connections. With HTTP polling every 1s, that's 500M HTTP requests/sec (30× the load)</li>
            </ol>
            <p><strong>When Long Polling is acceptable</strong>: As a WebSocket fallback behind corporate proxies that block WebSocket upgrades. Implement auto-detection: try WebSocket → if fails, fall back to Long Polling.</p>
          </section>

          <section>
            <h3>Why Cassandra for Messages (Not MySQL/PostgreSQL/MongoDB)?</h3>
            <CodeBlock language="text" code={`Message access patterns:
  1. Write a message (append-only, VERY frequent)
  2. Read recent messages for a conversation (time-range query, VERY frequent)
  3. Search messages (not on Cassandra — use Elasticsearch)
  4. Never: JOINs, transactions, or complex queries on messages

Cassandra ✓:
  - Partition key = conversation_id → all messages for a conversation on same node
  - Clustering key = message_id (time-sorted) → efficient range reads
  - LSM-tree storage → optimized for high write throughput (50K msgs/sec easily)
  - TTL support → auto-expire messages after retention period
  - Linear horizontal scaling → add nodes as message volume grows
  - Multi-DC replication built-in → low latency reads globally

MySQL/PostgreSQL ✗:
  - Single-writer primary → write bottleneck at scale
  - Sharding required (by conversation_id) — Cassandra gives this natively
  - No built-in TTL → need cron jobs for data cleanup

MongoDB:
  - Could work (document model, sharding, TTL indexes)
  - But: Cassandra's time-series data model (partition + clustering key) is a
    more natural fit for "messages ordered by time within a conversation"
  - MongoDB's WiredTiger engine handles writes well but Cassandra's LSM-tree
    is better for append-heavy workloads`} />
          </section>

          <section>
            <h3>E2EE: Why Signal Protocol (Not PGP/TLS)?</h3>
            <CodeBlock language="text" code={`Option 1: TLS only (transport encryption)
  ✓ Simple — HTTPS encrypts in transit
  ✗ Server sees plaintext → compromised server exposes all messages
  ✗ Government subpoena → server can hand over messages

Option 2: PGP (Pretty Good Privacy)
  ✓ End-to-end encrypted
  ✗ No forward secrecy (one key compromise exposes ALL past messages)
  ✗ Manual key management (user must manage public/private keys)
  ✗ No key ratcheting → same key for all messages in a session

Option 3: Signal Protocol ⭐ (Double Ratchet)
  ✓ End-to-end encrypted
  ✓ Forward secrecy (new ephemeral key per message → past messages safe even if key leaked)
  ✓ Post-compromise security (future messages safe after device recovers from compromise)
  ✓ Transparent key exchange (Diffie-Hellman, no manual key sharing)
  ✗ Complex implementation
  ✗ Server cannot index/search message content (search must be client-side)

Why Signal Protocol wins:
  - Forward secrecy is critical: leaked key only compromises ONE message, not all history
  - Double Ratchet derives a new key per message → each message has a unique encryption key
  - Used by: WhatsApp, Signal, Facebook Messenger (secret conversations), Skype`} />
          </section>

          <section>
            <h3>Message Ordering: The Distributed Systems Challenge</h3>
            <CodeBlock language="text" code={`Problem: User A sends "Hello" then "How are you?" from two different devices.
  Due to network delays, "How are you?" might arrive at the server BEFORE "Hello"

Solutions:
  1. Client-generated timestamp → but clocks are not synchronized across devices

  2. Snowflake ID ⭐ (recommended):
     - Server assigns a monotonically increasing ID on receipt
     - Within a single server: guaranteed ordered
     - Across servers: approximately ordered (Snowflake embeds timestamp)
     - Per-conversation ordering: route all messages for a conversation to
       the same Kafka partition (partition key = conversation_id) → strict FIFO

  3. Lamport Clock / Vector Clock:
     - Tracks causal ordering (A happened before B)
     - Overkill for chat — Snowflake + Kafka partition ordering is sufficient

  4. Client sequence number:
     - Each client maintains a per-conversation sequence counter
     - Server detects gaps: "Got seq 5, missing seq 4" → requests retransmission
     - Useful for offline-first sync`} />
          </section>

          <section>
            <h3>Connection Management: The WebSocket Server Scaling Problem</h3>
            <CodeBlock language="text" code={`Problem: 500M WebSocket connections. Each connection is stateful (tied to one server).
  If a server dies, all its connections are lost.

Solution 1: Sticky Load Balancing
  - L4 LB hashes client IP → always routes to same WS server
  - ✓ Simple
  - ✗ Uneven distribution; server failure drops all its clients

Solution 2: Connection Registry (Redis) ⭐
  - Redis stores: user_id → {ws_server_id, device_id}
  - When message needs to be delivered:
    1. Lookup recipient's WS server from Redis
    2. Send message to that server via internal RPC
    3. Server pushes to client over existing WebSocket
  - ✓ Decoupled: any server can route to any other
  - ✓ Server failure: client reconnects to any server, Redis updated
  - ✗ Extra hop (Redis lookup + internal RPC)

Solution 3: Pub/Sub Fan-Out
  - Each WS server subscribes to user-specific Redis Pub/Sub channels
  - Message for user X → PUBLISH to channel "user:X" → reaches the right server
  - ✓ Simpler than direct RPC routing
  - ✗ Redis Pub/Sub doesn't persist → if server is down, message lost from this channel
  - → Combine with message store (Cassandra) for durability

Production approach:
  Redis for connection registry + internal gRPC for message delivery +
  Cassandra for persistence + Kafka for async processing`} />
          </section>

          <section>
            <h3>Group Chat: Small Groups vs Large Channels</h3>
            <CodeBlock language="text" code={`Small Groups (< 256 members, WhatsApp-style):
  - Store members list in a Redis SET
  - Message delivery: iterate members, send to each connected user
  - Fan-out is small (< 256) → done synchronously
  - Every member gets every message (no threading)

Large Channels (1000+ members, Slack/Discord-style):
  - Message delivery is fan-out-on-read (too expensive to push to 100K members)
  - Channel messages stored in Cassandra
  - Client polls for new messages or subscribes to channel WebSocket room
  - Unread count tracked per user per channel (Redis counter)
  - Threading: messages have parent_id → tree structure (like Reddit comments)

  Why fan-out-on-read for large channels:
    10K members × 100 messages/hour = 1M deliveries/hour per channel
    With 1000 active channels = 1B deliveries/hour → infeasible with fan-out-on-write
    Instead: each member fetches new messages when they open the channel`} />
          </section>
        </div>
      ),
    },
  ],
};
