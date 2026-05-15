import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Total users", value: "1B" },
  { metric: "Avg followers per user", value: "200" },
  { metric: "Total follow edges", value: "200B" },
  { metric: "Follow events / day", value: "200M" },
  { metric: "Follow events / sec", value: "~2.3K (peak 50K)" },
  { metric: "Follow check queries / sec", value: "500K" },
  { metric: "Edge record size", value: "24 bytes" },
  { metric: "Edge storage", value: "~4.8 TB" },
];

const followExample = `POST /api/v1/users/{uid}/follow  ? 200 OK { "following": true }
DELETE /api/v1/users/{uid}/follow ? 200 OK { "following": false }
GET /api/v1/users/{uid}/followers?cursor={last_id}&limit=50
  ? { "followers": [{id, name, avatar}, ...], "total": 15234 }
GET /api/v1/users/{uid}/is-following/{target_uid}
  ? { "following": true }`;

const followingSchema = `CREATE TABLE following (
    user_id    UUID,
    follows    UUID,
    created_at TIMESTAMP,
    PRIMARY KEY (user_id, created_at, follows)
) WITH CLUSTERING ORDER BY (created_at DESC);

CREATE TABLE followers (
    user_id    UUID,
    bucket     INT,
    follower   UUID,
    created_at TIMESTAMP,
    PRIMARY KEY ((user_id, bucket), created_at, follower)
) WITH CLUSTERING ORDER BY (created_at DESC);

CREATE TABLE is_following (
    follower_id UUID,
    followee_id UUID,
    PRIMARY KEY (follower_id, followee_id)
);`;

export const content: ProblemContent = {
  slug: "52-follower-following-system",
  title: "Design a Follower/Following System",
  order: 52,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "\u2726",
      content: (
        <ul>
          <li><strong>Follow/Unfollow</strong>: Directed edge between users</li>
          <li><strong>Follower list</strong>: Paginated, sorted by recency</li>
          <li><strong>Following list</strong>: Paginated list</li>
          <li><strong>Follower/following count</strong>: Display on profile</li>
          <li><strong>Follow suggestions</strong>: "People you may know"</li>
          <li><strong>Follow status check</strong>: Fast "does A follow B?" lookup</li>
          <li><strong>Fan-out on write</strong>: Deliver posts to followers' feeds</li>
          <li><strong>Notifications</strong>: "Alice started following you"</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "\u25C8",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Follow/unfollow &lt; 100 ms</li>
          <li><strong>Scale</strong>: Handle 100M+ followers (celebrities)</li>
          <li><strong>Consistency</strong>: Follow action immediately visible to actor</li>
          <li><strong>Eventual Consistency</strong>: Count can lag by seconds</li>
          <li><strong>Availability</strong>: 99.99%</li>
          <li><strong>Hot spot handling</strong>: 100K follows/sec on one user</li>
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
            <h3>Write Path — Follow Action</h3>
            <p>Alice follows Bob: validate (not blocked, not already following) ? Cassandra BATCH INSERT into following + followers tables ? Redis ZADD + INCR counts ? Kafka event for downstream. All within 100ms.</p>
          </section>
          <section>
            <h3>Celebrity Hot Partition — 100M Followers</h3>
            <p>Bucketed partitioning: <code>PRIMARY KEY ((user_id, bucket), follower_id)</code> with bucket = follower_id % 100. 100 sub-partitions × 1M rows each = manageable. Count stored separately via Redis INCR/DECR (never COUNT). Don't cache celebrity follower lists in Redis.</p>
          </section>
          <section>
            <h3>Follow Suggestions</h3>
            <p>Mutual friends / friends-of-friends algorithm. For each following: get their following lists ? aggregate ? rank by frequency ? filter already-followed. Offline Spark computation daily ? store in Redis. <code>suggestions:{'\u007b'}uid{'\u007d'} = [user_ids]</code>.</p>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <CodeBlock language="http" code={followExample} />
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "\u25EB",
      content: (
        <div className="stack-md">
          <section>
            <h3>Cassandra — Source of Truth</h3>
            <CodeBlock language="sql" code={followingSchema} />
            <p><strong>Why Cassandra?</strong> Write-heavy workload (200M writes/day), bucketed partitioning for celebrities, Last-Writer-Wins conflict resolution, tunable consistency.</p>
          </section>
          <section>
            <h3>Redis — Cache Layer</h3>
            <CodeBlock language="text" code={`following:{uid}       ? Sorted Set (score=timestamp)
followers:{uid}       ? Sorted Set (non-celebrity, < 100K)
is_following:{a}:{b}  ? "1" (TTL: 24h)
follower_count:{uid}  ? Integer
following_count:{uid} ? Integer
suggestions:{uid}     ? List (pre-computed, TTL: 24h)`} />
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
            { concern: "Dual table write", solution: "Cassandra BATCH ensures atomicity" },
            { concern: "Count drift", solution: "Hourly reconciliation: count edges ? fix Redis" },
            { concern: "Celebrity hot partition", solution: "Bucketed partitioning (100 buckets)" },
            { concern: "Follow spam", solution: "Rate limit: max 100 follows/hour per user" },
            { concern: "Redis failure", solution: "Fallback to Cassandra; rebuild from DB" },
          ]}
        />
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "\u25CE",
      content: (
        <div className="stack-md">
          <section>
            <h3>Mutual Friends Computation</h3>
            <p>For normal users: Redis ZINTERSTORE on follower sets (&lt; 10K). For celebrities: intersect the viewer's following list (small, ~500) — check <code>is_following:{'\u007b'}friend{'\u007d'}:taylor</code> with pipelined lookups.</p>
          </section>
          <section>
            <h3>Feed Fan-Out Integration</h3>
            <p>Normal users (&lt; 10K followers): fan-out on write (LPUSH to each follower's feed). Celebrities (&gt; 100K): fan-out on read (pull latest posts at read time). Hybrid model used by Twitter/Instagram.</p>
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
            <h3>Graph DB (Neo4j) vs Cassandra + Redis (TAO Pattern)</h3>
            <p>1-hop queries: Redis fastest (&lt; 1ms). Multi-hop (friend-of-friend): Graph DB native but limited to ~10B edges. Write throughput: Cassandra excels. Scale: Cassandra + Redis scales to 500B+ edges. Recommendation: TAO pattern (Cassandra + Redis) for social networks at scale.</p>
          </section>
          <section>
            <h3>Feed Fan-Out: Write vs Read</h3>
            <p>Write fan-out: immediate delivery, cost O(followers) per post. Read fan-out: pull at read time, cost O(celebrities followed) per read. Hybrid with threshold-based split is the proven approach at Twitter/Instagram scale.</p>
          </section>
        </div>
      ),
    },
  ],
};

