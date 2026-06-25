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
    "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  "preamble": {
    "prompt": "Design User Presence System.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Heartbeat mechanism, WebSocket state, Presence fan-out to friends?",
        "why": "Forces scope negotiation — senior candidates trim before drawing boxes."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
      }
    ],
    "inScope": [
      "Heartbeat mechanism",
      "WebSocket state",
      "Presence fan-out to friends",
      "Coalescing updates",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Voice/video calling (WebRTC)",
      "Full Signal E2E protocol implementation",
      "Content moderation ML pipeline"
    ],
    "assumptions": [
      "Millions of DAU with heavy fan-out — clarify celebrity/hot-key cases early",
      "Eventual consistency acceptable for non-critical side effects (counts, notifications)",
      "WebSocket or push infrastructure available at the edge"
    ]
  },
  "probes": [
    {
      "question": "How would you design Heartbeat mechanism?",
      "answer": "Heartbeat mechanism: bid fan-out <100ms; second-price auction. Pre-filter inventory; cache bidder rules. Log every bid for billing audit.",
      "level": "senior"
    },
    {
      "question": "How would you design WebSocket state?",
      "answer": "WebSocket state: shard gateways by user_id hash; sticky sessions or shared pub/sub for cross-node delivery. Heartbeat 30s, offline TTL 2.5× interval. Per-conversation sequence numbers for ordering + gap fetch. Offline: persist to inbox queue, push on reconnect. Group fan-out: write once to Kafka, N delivery workers.",
      "level": "senior"
    },
    {
      "question": "How would you design presence fan-out to friends?",
      "answer": "presence fan-out to friends: heartbeat 30s; offline after 2.5× TTL. Redis HSET + pub/sub for friend updates. Respect last-seen privacy setting.",
      "level": "senior"
    },
    {
      "question": "How would you design coalescing updates?",
      "answer": "coalescing updates: When designing coalescing updates in user presence system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare coalescing updates to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    },
    {
      "question": "How do you roll out a schema or API change without downtime?",
      "answer": "Expand → dual-write/dual-read → backfill → contract. For user presence system: version APIs (v1/v2 parallel), feature-flag new paths, maintain backward compatibility for in-flight clients. Database: add nullable column first, backfill async, then enforce NOT NULL in phase 2. Rollback plan: flip flag off within 5 minutes.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core user presence system flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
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
        <ul>
          <li><strong>Show online status</strong>: Green dot for active users</li>
          <li><strong>Show last seen</strong>: "Last seen 5 minutes ago"</li>
          <li><strong>Real-time updates</strong>: Status propagates to friends within 5 seconds</li>
          <li><strong>Typing indicator</strong>: "Alice is typing..." in chat</li>
          <li><strong>Privacy controls</strong>: Hide status from specific users</li>
          <li><strong>Multi-device</strong>: Online on any device → online</li>
          <li><strong>Idle detection</strong>: Mark "Away" after 5 min inactivity</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Status propagated in &lt; 5 seconds</li>
          <li><strong>Scale</strong>: 200M+ concurrent users; ~500 friends each</li>
          <li><strong>Bandwidth Efficient</strong>: Don't flood network</li>
          <li><strong>Eventual Consistency</strong>: 5-second lag acceptable</li>
          <li><strong>Availability</strong>: 99.99%</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <CapacityTable rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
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
            <h3>Interview Walkthrough</h3>
            <ul>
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
