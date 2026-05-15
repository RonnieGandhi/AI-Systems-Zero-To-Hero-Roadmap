import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Concurrent online users", value: "200M" },
  { metric: "Heartbeat interval", value: "30 seconds" },
  { metric: "Heartbeats / sec", value: "~6.7M" },
  { metric: "Status changes / sec", value: "~2M" },
  { metric: "Avg friends per user", value: "500" },
  { metric: "Fan-out (optimized)", value: "~15 per change" },
];

const batchQueryExample = `POST /api/v1/presence/batch
{ "user_ids": ["u1", "u2", "u3"] }
â†’ { "u1": {"status": "online"}, "u2": {"status": "offline", "last_seen": "..."} }`;

const heartbeatExample = `// WebSocket
{"type": "heartbeat", "device": "mobile"}
â†’ {"type": "heartbeat_ack"}`;

const subscribeExample = `// WebSocket
{"type": "subscribe_presence", "user_ids": ["u1", "u2"]}
// Server pushes:
{"type": "presence_update", "user_id": "u1", "status": "offline"}`;

const lastSeenSchema = `CREATE TABLE last_seen (
    user_id UUID PRIMARY KEY,
    last_active TIMESTAMP,
    device TEXT
);`;

export const content: ProblemContent = {
  slug: "50-user-presence-system",
  title: "Design a User Presence System",
  order: 50,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "\u2726",
      content: (
        <ul>
          <li><strong>Show online status</strong>: Green dot for active users</li>
          <li><strong>Show last seen</strong>: "Last seen 5 minutes ago"</li>
          <li><strong>Real-time updates</strong>: Status propagates to friends within 5 seconds</li>
          <li><strong>Typing indicator</strong>: "Alice is typing..." in chat</li>
          <li><strong>Privacy controls</strong>: Hide status from specific users</li>
          <li><strong>Multi-device</strong>: Online on any device â†’ online</li>
          <li><strong>Idle detection</strong>: Mark "Away" after 5 min inactivity</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "\u25C8",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Status propagated in &lt; 5 seconds</li>
          <li><strong>Scale</strong>: 500M+ concurrent users; ~500 friends each</li>
          <li><strong>Bandwidth Efficient</strong>: Don't flood network</li>
          <li><strong>Eventual Consistency</strong>: 5-second lag acceptable</li>
          <li><strong>Availability</strong>: 99.99%</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "\u229E",
      content: (
        <ContentTable headers={["Metric", "Value"]} rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "\u2A21",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "\u21CC",
      content: (
        <div className="stack-md">
          <section>
            <h3>Heartbeat + TTL</h3>
            <p>Client sends heartbeat every 30s. Server sets <code>SETEX presence:{'\u007b'}uid{'\u007d'} "online" 60</code>. No heartbeat for 60s â†’ key expires â†’ user appears offline. Tolerates brief disconnects. Multi-device: presence key per device, online if ANY device key exists.</p>
          </section>
          <section>
            <h3>Fan-Out Optimization</h3>
            <p>Naive: 2M changes/sec Ã— 500 friends = 1B pushes/sec. Optimized: only notify ONLINE friends (~100), only friends with chat OPEN (~15), batch every 5s, pull on open + push while open. This is WhatsApp/Instagram's actual approach.</p>
          </section>
          <section>
            <h3>Last Seen Persistence</h3>
            <p>On going offline â†’ persist to Cassandra: <code>last_seen (user_id, last_active, device)</code>. <strong>Read Path</strong>: Query Redis. If present {'\u2192'} "Online". If absent {'\u2192'} Cassandra lookup {'\u2192'} "Last seen at {'{time}'}".</p>
          </section>
          <section>
            <h3>WebSocket Connection Routing</h3>
            <p>Connection registry in Redis: <code>ws_location:{'\u007b'}uid{'\u007d'} â†’ {'{'}server, device{'}'}</code>. To push to user: look up server, route via Redis Pub/Sub. Multi-device: push to all registered servers.</p>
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
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "\u25EB",
      content: (
        <div className="stack-md">
          <section>
            <h3>Redis</h3>
            <CodeBlock language="text" code={`presence:{uid}:{device}  â†’ "online"|"away" (TTL: 60s, mobile:120s)
presence:{uid}           â†’ Hash {status, last_active} (TTL: 60s)
presence_subs:{uid}      â†’ SET of subscriber user_ids`} />
          </section>
          <section>
            <h3>Cassandra â€” Last Seen</h3>
            <CodeBlock language="sql" code={lastSeenSchema} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "\u26E8",
      content: (
        <div className="stack-md">
          <p><strong>WS crash</strong>: Client reconnects + heartbeat â†’ status recovers in &lt; 60s.</p>
          <p><strong>Redis down</strong>: Users show "unknown" status; degrade gracefully.</p>
          <p><strong>Force-kill app</strong>: No OFFLINE sent â†’ TTL expires in 60s â†’ correct.</p>
          <p><strong>Multi-device offline detection</strong>: Lua script checks ALL device keys atomically before declaring offline.</p>
          <p><strong>Heartbeat delayed after TTL expiry</strong>: Set TTL = 2.5Ã— heartbeat interval. Grace period: wait 10s before broadcasting offline.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "\u25CE",
      content: (
        <div className="stack-md">
          <section>
            <h3>Typing Indicator</h3>
            <p>On each keystroke (throttled to 1/3s): WebSocket â†’ Redis SETEX 5s â†’ route to conversation partner. Direct WS-to-WS routing via Redis Pub/Sub. No persistence needed. For group chats, only send to members with chat window OPEN.</p>
          </section>
          <section>
            <h3>Privacy Model</h3>
            <p>Settings stored in Redis: <code>privacy:{'\u007b'}uid{'\u007d'} â†’ {'{'}presence, last_seen, typing{'}'}</code>. Values: everyone, friends, nobody, custom. Blocklist: <code>SADD presence_hidden:{'\u007b'}uid{'\u007d'} {'{'}blocked{'}'}</code>. Check at both query time AND push time.</p>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "\u21C6",
      content: (
        <div className="stack-md">
          <section>
            <h3>Redis + TTL vs Custom Gossip vs XMPP vs Firebase</h3>
            <p><strong>Redis + TTL â­</strong>: &lt;1ms latency, 200M+ with cluster, low complexity. Best for most apps. Custom gossip protocol needed only at WhatsApp (2B users) scale. XMPP for small-medium IM. Firebase Presence for prototypes.</p>
          </section>
          <section>
            <h3>Client-Side Status Formatting</h3>
            <p>Server returns raw timestamp â†’ client formats based on locale/timezone. Rules: &lt; 1 min â†’ "just now", &lt; 60 min â†’ "N minutes ago", today â†’ "today at 2:30 PM", yesterday â†’ "yesterday at 10:15 PM", &lt; 7 days â†’ "Monday at 3:00 PM", &gt; 7 days â†’ "Mar 7".</p>
          </section>
        </div>
      ),
    },
  ],
};

