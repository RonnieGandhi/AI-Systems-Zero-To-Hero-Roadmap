import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Concurrent online users", calculation: "Given", value: "200M" },
  { metric: "Heartbeat interval", calculation: "Given", value: "30 seconds" },
  { metric: "Heartbeats / sec", calculation: "200M ÷ 30s heartbeat interval", value: "~6.7M" },
  { metric: "Status changes / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "~2M" },
  { metric: "Avg friends per user", calculation: "Given", value: "500" },
  { metric: "Fan-out (optimized)", calculation: "Given", value: "~15 per change" },
];

const batchQueryExample = `POST /api/v1/presence/batch
{ "user_ids": ["u1", "u2", "u3"] }
→ { "u1": {"status": "online"}, "u2": {"status": "offline", "last_seen": "..."} }`;

const heartbeatExample = `// WebSocket
{"type": "heartbeat", "device": "mobile"}
→ {"type": "heartbeat_ack"}`;

const subscribeExample = `// WebSocket
{"type": "subscribe_presence", "user_ids": ["u1", "u2"]}
// Server pushes:
{"type": "presence_update", "user_id": "u1", "status": "offline"}`;

const lastSeenSchema = `CREATE TABLE last_seen (
    user_id UUID PRIMARY KEY,
    last_active TIMESTAMP,
    device TEXT
);`;



const commonApiErrors = buildApiErrors(["realtime"], []);
export const content: ProblemContent = {
  slug: "50-user-presence-system",
  category: "messaging",
  difficulty: "medium",
  companies: ["Slack","WhatsApp","Microsoft","Discord"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["31-system-design-interview-patterns","03-network-protocols-http-grpc-websocket-dns","13-redis-patterns-for-interview-systems","28-gossip-protocol"],
  seniorDepth: {
  "slug": "50-user-presence-system",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Draw heartbeat → Redis TTL → friend fan-out. Quantify 6.7M heartbeats/sec and naive 1B pushes/sec fan-out. Show coalescing that cuts to ~15 pushes per change.",
    "arch50": "Add WebSocket connection registry, multi-device presence, last-seen Cassandra persistence, and privacy controls.",
    "arch75": "Staff: celebrity with 10M followers going online, cross-region WebSocket routing, and gossip vs centralized presence trade-off."
  },
  "preamble": {
    "prompt": "Design a user presence system like WhatsApp or Slack. Show online/offline status, last seen, typing indicators, and propagate changes to friends within 5 seconds.",
    "clarifyingQuestions": [
      {
        "question": "How many concurrent online users and friends per user?",
        "why": "200M online × 500 friends = naive fan-out of 100B pushes per status change. Coalescing is mandatory."
      },
      {
        "question": "Heartbeat interval and offline detection latency?",
        "why": "30s heartbeat with 60s TTL means up to 90s before a disconnect shows as offline. Trade-off vs bandwidth."
      },
      {
        "question": "Multi-device — online if any device is active?",
        "why": "Requires per-device keys and an aggregation rule: online if ANY device key exists in Redis."
      },
      {
        "question": "Privacy — can users hide last seen or online status?",
        "why": "Fan-out must respect block lists and privacy settings before pushing updates."
      }
    ],
    "inScope": [
      "Heartbeat mechanism with Redis TTL",
      "WebSocket connection registry",
      "Presence fan-out to friends (optimized)",
      "Coalescing and batching updates",
      "Last-seen persistence",
      "Multi-device presence"
    ],
    "outOfScope": [
      "Voice/video calling (WebRTC)",
      "Full Signal E2E protocol implementation",
      "Content moderation ML pipeline"
    ],
    "assumptions": [
      "200M concurrent online users, 500 friends avg, 30s heartbeat interval",
      "6.7M heartbeats/sec, ~2M status changes/sec",
      "5-second propagation latency acceptable; eventual consistency OK"
    ]
  },
  "probes": [
    {
      "question": "How does the heartbeat mechanism work?",
      "answer": "Client sends heartbeat every 30s over WebSocket. Server runs SETEX presence:{uid} 'online' 60. Key expires after 60s without heartbeat → user appears offline. Tolerates one missed heartbeat (network blip). Multi-device: separate key per device (presence:{uid}:mobile, :desktop). User is online if ANY device key exists. Heartbeat cost: 200M users / 30s = 6.7M Redis writes/sec, sharded across Redis cluster.",
      "level": "senior"
    },
    {
      "question": "Naive fan-out is 1B pushes/sec — how do you optimize?",
      "answer": "Naive: 2M status changes/sec × 500 friends = 1B pushes/sec. Optimized pipeline: (1) only notify friends who are currently online (~100 of 500), (2) only friends with an open chat window get real-time push (~15), (3) batch updates every 5 seconds instead of per-change, (4) pull on chat open + push while open. This is WhatsApp's actual approach. Result: ~15 pushes per change instead of 500, a 33× reduction.",
      "level": "senior"
    },
    {
      "question": "How do you route WebSocket pushes across server nodes?",
      "answer": "Connection registry in Redis: ws_location:{uid} → {server_id, device}. To push to user B: look up B's server, publish to Redis Pub/Sub channel for that server. Gateway node receives and forwards on B's WebSocket. Multi-device: push to all registered servers. Sticky sessions or consistent hashing routes users to the same gateway pod. Registry TTL matches heartbeat (60s) so stale entries expire.",
      "level": "senior"
    },
    {
      "question": "What is coalescing and why does it matter?",
      "answer": "A user toggling online/offline rapidly (flaky network) generates many changes. Coalescing: buffer status changes for 5 seconds, emit only the final state. If user goes online→offline→online within 5s, friends see one 'online' update. Reduces fan-out volume and prevents UI flicker. Implemented as a debounce timer per user in the presence service. Trade-off: adds up to 5s latency, which fits the 5-second propagation SLO.",
      "level": "staff"
    },
    {
      "question": "How is last-seen persisted and served?",
      "answer": "On going offline (TTL expiry or explicit disconnect), persist to Cassandra: last_seen(user_id, last_active, device). Read path: check Redis first → if key exists, return 'online'. If absent, query Cassandra → return 'Last seen at {time}'. Privacy: if user hides last-seen, return only 'offline' without timestamp. Write is async (not on heartbeat path) to keep heartbeat latency low.",
      "level": "senior"
    },
    {
      "question": "What breaks when a celebrity with 10M followers goes online?",
      "answer": "Even optimized fan-out (online friends with open chat only) could mean 100K+ pushes. Mitigations: (1) celebrities don't fan-out presence to all followers — only mutual contacts and open chats, (2) rate-limit presence changes for high-follower accounts, (3) followers pull celebrity status on profile view instead of push. Monitor fan-out queue depth per user; alert if any user exceeds 10K pending pushes.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Single Redis + WebSocket monolith",
      "description": "Single Redis for presence keys, one WebSocket gateway, naive fan-out to all friends. Works for < 1M concurrent users.",
      "components": [
        "Redis SETEX heartbeats",
        "WebSocket gateway",
        "Naive friend fan-out"
      ],
      "trigger": "Fan-out queue backlog; gateway CPU > 80% at 10M concurrent users"
    },
    {
      "phase": "Phase 2 — Optimized fan-out + connection registry",
      "description": "Coalescing (5s debounce), online-only + open-chat filtering, Redis Pub/Sub for cross-node routing. Cassandra for last-seen. Multi-device keys.",
      "components": [
        "Coalescing debounce",
        "Connection registry",
        "Redis Pub/Sub routing",
        "Cassandra last_seen"
      ],
      "trigger": "200M concurrent users; 6.7M heartbeats/sec saturates single Redis cluster"
    },
    {
      "phase": "Phase 3 — Sharded presence at global scale",
      "description": "Redis Cluster sharded by user_id. Regional WebSocket gateways. Celebrity presence pull-only. Gossip protocol option for cross-region (see problem #28). Privacy-aware fan-out with block list checks.",
      "components": [
        "Redis Cluster (20+ shards)",
        "Regional gateways",
        "Celebrity pull-only mode",
        "Privacy filter pipeline"
      ],
      "trigger": "Cross-region latency > 5s for presence propagation; GDPR last-seen privacy requirements"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Presence propagation latency",
        "target": "< 5 seconds",
        "rationale": "Users expect friend's status to update within a few seconds of going online/offline"
      },
      {
        "metric": "Heartbeat processing p99",
        "target": "< 10ms",
        "rationale": "6.7M heartbeats/sec — each must be a fast Redis SETEX"
      },
      {
        "metric": "Batch presence query p99",
        "target": "< 50ms for 50 users",
        "rationale": "Chat list renders presence for many contacts on every open"
      },
      {
        "metric": "Platform availability",
        "target": "99.99%",
        "rationale": "Presence is ambient — outage is noticed immediately across all chat surfaces"
      }
    ],
    "incidents": [
      {
        "scenario": "Redis cluster failover causes mass offline flapping",
        "detection": "Millions of users show offline simultaneously; Redis failover event correlates",
        "mitigation": "Grace period: don't mark offline until 2 consecutive heartbeat misses post-failover; clients auto-reconnect WebSocket; warm standby Redis replica"
      },
      {
        "scenario": "Fan-out storm from celebrity going online",
        "detection": "Push queue depth > 100K for single user_id; gateway publish rate spikes",
        "mitigation": "Rate-limit fan-out for accounts > 100K followers; switch to pull-only mode; drain queue with backpressure"
      },
      {
        "scenario": "WebSocket gateway pod crash drops 50K connections",
        "detection": "Connection count drops on one pod; client reconnect storm on remaining pods",
        "mitigation": "Clients reconnect with exponential backoff; registry TTL expires stale entries in 60s; auto-scale gateway pods"
      }
    ],
    "costDrivers": [
      "Redis writes: 6.7M heartbeats/sec is the dominant cost — shard across 20+ nodes",
      "WebSocket gateway compute: 200M persistent connections need significant pod count",
      "Cassandra last_seen: write-on-disconnect only, modest compared to heartbeat volume",
      "Pub/Sub bandwidth: scales with active fan-out pushes, not total users"
    ],
    "multiRegion": "Presence is regional — users care about friends in their timezone. Per-region Redis + gateways. Cross-region friends accept 5-10s extra latency or use pull-on-open. Connection registry is per-region; no global registry needed."
  }
} as any,
  title: "Design a User Presence System",
  order: 50,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Clarify online/offline/away semantics and who can see presence. You&apos;ll want heartbeat updates, friend presence subscription, and privacy controls.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: users close the app without logging out — TTL expiry is how you detect offline.</p>
          </div>
          <ul>
          <li><strong>Show online status</strong>: Green dot for active users</li>
          <li><strong>Show last seen</strong>: "Last seen 5 minutes ago"</li>
          <li><strong>Real-time updates</strong>: Status propagates to friends within 5 seconds</li>
          <li><strong>Typing indicator</strong>: "Alice is typing..." in chat</li>
          <li><strong>Privacy controls</strong>: Hide status from specific users</li>
          <li><strong>Multi-device</strong>: Online on any device → online</li>
          <li><strong>Idle detection</strong>: Mark "Away" after 5 min inactivity</li>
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
          <p>Presence updates visible within a few seconds; heartbeats must be cheap at millions of concurrent users.</p>
          <ul>
          <li><strong>Low Latency</strong>: Status propagated in &lt; 5 seconds</li>
          <li><strong>Scale</strong>: 200M+ concurrent users; ~500 friends each</li>
          <li><strong>Bandwidth Efficient</strong>: Don't flood network</li>
          <li><strong>Eventual Consistency</strong>: 5-second lag acceptable</li>
          <li><strong>Availability</strong>: 99.99%</li>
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
          <p>Concurrent users and friend-list fan-out size Redis memory and WebSocket connection count.</p>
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
            Presence is heartbeat-driven: clients ping every 30s, Redis stores user:{'{id}'} → status with TTL, and status changes fan out to subscribed friends over WebSocket. Without coalescing, one celebrity going online could trigger a billion pushes — batch and cap fan-out before drawing the diagram.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: distinguish online vs away vs offline — TTL expiry handles apps killed without logout.</p>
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
          <p>Walk heartbeat → state change → friend notification. TTL-based offline detection avoids explicit goodbye messages.</p>
          <p>
            Presence is a write-heavy, fan-out-sensitive system. The sections below cover heartbeat TTL,
            coalesced friend notifications, and how WebSocket routing scales past 200M concurrent users.
          </p>
          <section>
            <h3>Heartbeat + TTL</h3>
            <p>Client sends heartbeat every 30s. Server sets <code>SETEX presence:{'\u007b'}uid{'\u007d'} "online" 60</code>. No heartbeat for 60s → key expires → user appears offline. Tolerates brief disconnects. Multi-device: presence key per device, online if ANY device key exists.</p>
          </section>
          <section>
            <h3>Fan-Out Optimization</h3>
            <p>Naive: 2M changes/sec × 500 friends = 1B pushes/sec. Optimized: only notify ONLINE friends (~100), only friends with chat OPEN (~15), batch every 5s, pull on open + push while open. This is WhatsApp/Instagram's actual approach.</p>
          </section>
          <section>
            <h3>Last Seen Persistence</h3>
            <p>On going offline → persist to Cassandra: <code>last_seen (user_id, last_active, device)</code>. <strong>Read Path</strong>: Query Redis. If present {'\u2192'} "Online". If absent {'\u2192'} Cassandra lookup {'\u2192'} "Last seen at {'{time}'}".</p>
          </section>
          <section>
            <h3>WebSocket Connection Routing</h3>
            <p>Connection registry in Redis: <code>ws_location:{'\u007b'}uid{'\u007d'} → {'{'}server, device{'}'}</code>. To push to user: look up server, route via Redis Pub/Sub. Multi-device: push to all registered servers.</p>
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
          <p>Show heartbeat and subscribe-to-presence endpoints.</p>
          <section>
            <h3>Batch Presence Query</h3>
            <CodeBlock language="http" code={batchQueryExample} />
          </section>
          <section>
            <h3>Heartbeat</h3>
            <CodeBlock language="json" code={heartbeatExample} />
          </section>
          <section>
            <h3>Subscribe to Updates</h3>
            <CodeBlock language="json" code={subscribeExample} />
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
          <section>
            <h3>Redis</h3>
            <CodeBlock language="text" code={`presence:{uid}:{device}  → "online"|"away" (TTL: 60s, mobile:120s)
presence:{uid}           → Hash {status, last_active} (TTL: 60s)
presence_subs:{uid}      → SET of subscriber user_ids`} />
          </section>
          <section>
            <h3>Cassandra: Last Seen</h3>
            <CodeBlock language="sql" code={lastSeenSchema} />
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
          <p><strong>WS crash</strong>: Client reconnects + heartbeat → status recovers in &lt; 60s.</p>
          <p><strong>Redis down</strong>: Users show "unknown" status; degrade gracefully.</p>
          <p><strong>Force-kill app</strong>: No OFFLINE sent → TTL expires in 60s → correct.</p>
          <p><strong>Multi-device offline detection</strong>: Lua script checks ALL device keys atomically before declaring offline.</p>
          <p><strong>Heartbeat delayed after TTL expiry</strong>: Set TTL = 2.5× heartbeat interval. Grace period: wait 10s before broadcasting offline.</p>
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
            <h3>Typing Indicator</h3>
            <p>On each keystroke (throttled to 1/3s): WebSocket → Redis SETEX 5s → route to conversation partner. Direct WS-to-WS routing via Redis Pub/Sub. No persistence needed. For group chats, only send to members with chat window OPEN.</p>
          </section>
          <section>
            <h3>Privacy Model</h3>
            <p>Settings stored in Redis: <code>privacy:{'\u007b'}uid{'\u007d'} → {'{'}presence, last_seen, typing{'}'}</code>. Values: everyone, friends, nobody, custom. Blocklist: <code>SADD presence_hidden:{'\u007b'}uid{'\u007d'} {'{'}blocked{'}'}</code>. Check at both query time AND push time.</p>
          </section>

          <section>
            <h3>Multi-Region Presence Scope</h3>
            <p>
              Presence is usually homed in the user&apos;s region for sub-5s fan-out. Cross-region gossip (syncing
              online state globally) adds complexity and is out of scope unless the product requires worldwide
              real-time status — mention as a staff trade-off only.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Draw heartbeat → Redis TTL → friend fan-out as the core presence loop (5 min)</li>
                <li>Quantify 6.7M heartbeats/sec and why naive fan-out is 1B pushes per status change (6 min)</li>
                <li>Show coalescing: batch friend updates and cap to ~15 pushes per presence change (5 min)</li>
                <li>Separate online/away/offline states and TTL-based expiry when apps close without logout (5 min)</li>
                <li>Staff only: privacy controls, presence subscriptions, and cross-region consistency (4 min)</li>
              </ul>
            </li>
              <li>Model presence as heartbeat + TTL: client sends ping every 30s, Redis SETEX marks user online with 60s expiry — no DB writes needed.</li>
              <li>Route status changes through WebSocket gateways subscribed to Redis Pub/Sub channels keyed by user ID or conversation.</li>
              <li>On disconnect, let TTL expire naturally rather than synchronous cleanup — stale-online for 30s is acceptable UX.</li>
              <li>Enforce privacy at both query time (API filters blocked users) and push time (gateway checks before forwarding status updates).</li>
              <li>Return raw last-seen timestamps from the server; let the client format "2 minutes ago" based on locale and timezone.</li>
              <li>Handle typing indicators as ephemeral Redis SETEX keys (5s TTL) with 3-second client throttle — no persistence required.</li>
              <li>Scale to 200M concurrent users with Redis Cluster sharded by user ID — each node handles ~25K presence keys.</li>
              <li>Common pitfall: polling a database every 5 seconds for every friend's online status — query load scales as O(friends × users), not O(users).</li>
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
          <p>Heartbeat interval vs accuracy, gossip vs centralized store, and privacy (invisible mode).</p>
          <section>
            <h3>Redis + TTL vs Custom Gossip vs XMPP vs Firebase</h3>
            <p><strong>Redis + TTL ⭐</strong>: &lt;1ms latency, 200M+ with cluster, low complexity. Best for most apps. Custom gossip protocol needed only at WhatsApp (2B users) scale. XMPP for small-medium IM. Firebase Presence for prototypes.</p>
          </section>
          <section>
            <h3>Client-Side Status Formatting</h3>
            <p>Server returns raw timestamp → client formats based on locale/timezone. Rules: &lt; 1 min → "just now", &lt; 60 min → "N minutes ago", today → "today at 2:30 PM", yesterday → "yesterday at 10:15 PM", &lt; 7 days → "Monday at 3:00 PM", &gt; 7 days → "Mar 7".</p>
          </section>
        </div>
      ),
    },
  ],
};
