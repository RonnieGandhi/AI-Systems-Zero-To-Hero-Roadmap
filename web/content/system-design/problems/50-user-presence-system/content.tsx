import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";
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



const commonApiErrors = buildApiErrorsForProblem("50-user-presence-system");
export const content: ProblemContent = {
  slug: "50-user-presence-system",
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
