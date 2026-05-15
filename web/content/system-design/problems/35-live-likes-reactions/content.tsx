import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Peak reactions / sec (viral)", value: "1M" },
  { metric: "Avg reactions / sec", value: "50K" },
  { metric: "Reaction record size", value: "50 bytes" },
  { metric: "Write throughput peak", value: "50 MB/s" },
  { metric: "Active live events", value: "10K" },
  { metric: "Reactions per event (avg)", value: "100K" },
];

const reactExample = `POST /api/v1/reactions
{ "content_id": "post-123", "type": "heart" }
? 200 OK { "current_counts": {"heart": 15235, "laugh": 3421} }`;

const getCountsExample = `GET /api/v1/reactions/counts?content_id=post-123
? { "heart": 15234, "laugh": 3421, "wow": 892, "total": 19547 }`;

const wsExample = `// Server pushes every 500ms:
{ "type": "reaction_update", "content_id": "live-456",
  "deltas": {"heart": 342, "laugh": 89}, "total": 1523400 }`;

const userReactionsSchema = `CREATE TABLE user_reactions (
    content_id  UUID,
    user_id     UUID,
    type        TEXT,
    created_at  TIMESTAMP,
    PRIMARY KEY (content_id, user_id)
);

CREATE TABLE reaction_counts (
    content_id  UUID PRIMARY KEY,
    heart       COUNTER,
    laugh       COUNTER,
    wow         COUNTER,
    sad         COUNTER,
    angry       COUNTER,
    total       COUNTER
);`;

export const content: ProblemContent = {
  slug: "35-live-likes-reactions",
  title: "Design Live Likes & Reactions",
  order: 35,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "\u2726",
      content: (
        <ul>
          <li><strong>React to content</strong>: Like/react (?? ?? ?? ?? ??) in real-time</li>
          <li><strong>Real-time count</strong>: Display live count updating for all viewers</li>
          <li><strong>Reaction animation</strong>: Floating emojis on live streams</li>
          <li><strong>Toggle reaction</strong>: Change or remove reaction</li>
          <li><strong>Aggregate counts</strong>: Show totals per reaction type</li>
          <li><strong>Deduplicate</strong>: One reaction per user per content item</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "\u25C8",
      content: (
        <ul>
          <li><strong>Ultra-Low Latency</strong>: Visible to all viewers within 1 second</li>
          <li><strong>High Throughput</strong>: Handle 1M+ reactions/sec during viral events</li>
          <li><strong>Eventual Consistency</strong>: Approximate count is fine for display</li>
          <li><strong>Availability</strong>: 99.99%</li>
          <li><strong>Idempotent</strong>: Duplicate clicks don't double-count</li>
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
            <h3>The Hot Counter Problem</h3>
            <p>Naive: <code>UPDATE reactions SET count = count + 1 WHERE content_id = ?</code> ? DB melts at 1M/sec. Solution: <strong>Redis HINCRBY</strong> for real-time approximate counts (handles 1M+ INCR/sec). Kafka buffers writes ? Cassandra batch flush every 5 seconds for persistence.</p>
          </section>
          <section>
            <h3>Deduplication</h3>
            <p>Redis: <code>SADD reacted:{'\u007b'}content_id{'\u007d'} {'{'}user_id{'}'}</code>. If returns 0 ? already reacted ? toggle instead of increment. Cassandra: PRIMARY KEY (content_id, user_id) ? natural dedup on upsert.</p>
          </section>
          <section>
            <h3>Real-Time Broadcast</h3>
            <p>Don't broadcast every individual reaction. Every 500ms, aggregate deltas ? broadcast ONE message to all WebSocket clients. Client-side: smoothly animate counter by delta, show random sample of 5 floating emoji animations.</p>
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
            <h3>React to Content</h3>
            <CodeBlock language="http" code={reactExample} />
          </section>
          <section>
            <h3>Get Reaction Counts</h3>
            <CodeBlock language="http" code={getCountsExample} />
          </section>
          <section>
            <h3>WebSocket (Live Streams)</h3>
            <CodeBlock language="json" code={wsExample} />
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
            <h3>Redis — Real-Time Counts</h3>
            <CodeBlock language="text" code={`reaction_count:{content_id}  ? Hash { heart: 15234, laugh: 3421 }
reacted:{content_id}        ? Set of user_ids (for dedup)
TTL: 24h for live events`} />
          </section>
          <section>
            <h3>Cassandra — Persistent Reactions</h3>
            <CodeBlock language="sql" code={userReactionsSchema} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "\u26E8",
      content: (
        <ContentTable
          headers={["Concern", "Solution"]}
          rows={[
            { concern: "Redis crash", solution: "Cluster with replicas; rebuild from Cassandra" },
            { concern: "Double-counting", solution: "Redis SET dedup + Cassandra primary key dedup" },
            { concern: "Kafka consumer lag", solution: "Cassandra lags; Redis is always current for display" },
            { concern: "Hot content (1M/sec on one key)", solution: "In-memory aggregation at service layer; sharded counters" },
            { concern: "Dedup set memory", solution: "Bloom filter (~93 MB vs 800 MB for 50M users)" },
          ]}
        />
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "\u25CE",
      content: (
        <ul>
          <li><strong>Count formatting</strong>: &lt; 1K exact ("842"), 1K-999K rounded ("15.2K"), 1M+ rounded ("1.5M")</li>
          <li><strong>Toggle race conditions</strong>: Redis SET handles idempotency naturally. Cassandra and Redis may temporarily disagree but self-heal when Kafka consumer catches up.</li>
          <li><strong>Hot key sharding</strong>: Split counter into N sub-counters if single Redis key is saturated. Trade-off: reads are N× slower but writes scale N×.</li>
        </ul>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "\u21C6",
      content: (
        <div className="stack-md">
          <section>
            <h3>Why Not Write Every Reaction to the Database?</h3>
            <p>1M reactions/sec × DB write = DB dies. Tiered write path: Tier 1 Redis (instant, all reads), Tier 2 Kafka (durable buffer), Tier 3 Cassandra (batch every 5s). Best of both worlds: speed + durability.</p>
          </section>
          <section>
            <h3>Redis HINCRBY vs Cassandra Counter vs Flink Aggregation</h3>
            <p><strong>Redis HINCRBY ?</strong>: &lt; 1ms, exact in Redis, volatile. Best for real-time display. <strong>Cassandra COUNTER</strong>: ~5ms, exact, durable. <strong>Flink window aggregation</strong>: 1-5s window, exact within window, durable output. Best for complex aggregations (by region, time).</p>
          </section>
        </div>
      ),
    },
  ],
};

