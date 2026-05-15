import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "Total likes / day", value: "5B" },
  { metric: "Likes / sec (avg)", value: "~58K" },
  { metric: "Peak likes / sec (viral post)", value: "1M+" },
  { metric: "Avg post likes", value: "50" },
  { metric: "Celebrity post likes", value: "10M - 100M" },
  { metric: "Like record size", value: "32 bytes (user_id + post_id + timestamp)" },
  { metric: "Storage / day", value: "5B Ã— 32B = 160 GB" },
];

const likeApi = `POST /api/v1/likes
{ "post_id": "post-uuid", "action": "like" }
â†’ 200 OK { "liked": true, "like_count": 1523401 }

POST /api/v1/likes
{ "post_id": "post-uuid", "action": "unlike" }
â†’ 200 OK { "liked": false, "like_count": 1523400 }`;

const checkLiked = `GET /api/v1/likes/check?post_id=post-uuid
â†’ 200 OK { "liked": true }`;

const batchCount = `POST /api/v1/likes/counts
{ "post_ids": ["post-1", "post-2", "post-3"] }
â†’ 200 OK { "counts": {"post-1": 1523401, "post-2": 42, "post-3": 89234} }`;

const recentLikers = `GET /api/v1/likes/recent?post_id=post-uuid&limit=5
â†’ 200 OK { "users": [{"id": "...", "name": "Alice"}, ...], "total_count": 1523401 }`;

const cassandraLikes = `-- Who liked a specific post?
CREATE TABLE likes_by_post (
    post_id     UUID,
    liked_at    TIMESTAMP,
    user_id     UUID,
    PRIMARY KEY (post_id, liked_at, user_id)
) WITH CLUSTERING ORDER BY (liked_at DESC);

-- What posts did a user like?
CREATE TABLE likes_by_user (
    user_id     UUID,
    liked_at    TIMESTAMP,
    post_id     UUID,
    PRIMARY KEY (user_id, liked_at)
) WITH CLUSTERING ORDER BY (liked_at DESC);

-- Materialized like count
CREATE TABLE like_counts (
    post_id     UUID PRIMARY KEY,
    count       COUNTER
);`;

export const content: ProblemContent = {
  slug: "42-like-count-high-profile",
  title: "Design Like Count for High Profile Users",
  order: 42,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
      content: (
        <ul>
          <li><strong>Like/Unlike</strong>: Users can like/unlike posts, photos, videos</li>
          <li><strong>Display count</strong>: Show total like count on each piece of content</li>
          <li><strong>Check if liked</strong>: Show whether the current user has already liked a post</li>
          <li><strong>Celebrity scale</strong>: Handle posts with 100M+ likes (Ronaldo, Taylor Swift, MrBeast)</li>
          <li><strong>Recent likers</strong>: "Liked by Alice, Bob, and 2.3M others"</li>
          <li><strong>Like notifications</strong>: Notify content owner of new likes (batched/grouped for celebrities)</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>Ultra-High Throughput</strong>: 1M+ likes/sec on a viral celebrity post</li>
          <li><strong>Low Latency</strong>: Like action completes in &lt; 100 ms</li>
          <li><strong>Eventual Consistency</strong>: Count can lag by a few seconds; approximate OK for display</li>
          <li><strong>Availability</strong>: 99.99% â€” likes are a core engagement feature</li>
          <li><strong>Idempotent</strong>: Rapid double-tap doesn't create duplicate likes</li>
          <li><strong>Scalability</strong>: Support 1B+ users, posts with 100M+ likes</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "âŠž",
      content: (
        <ContentTable
          headers={["Metric", "Value"]}
          rows={capacityRows}
        />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "â¬¡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "â‡Œ",
      content: (
        <div className="stack-md">
          <section>
            <h3>The Hot Counter Problem â€” Why Normal DBs Fail</h3>
            <CodeBlock language="text" code={`Celebrity posts "Ronaldo scores goal" â†’ 1M likes in 60 seconds

Naive approach:
  UPDATE posts SET like_count = like_count + 1 WHERE post_id = ?;
  
  At 1M/sec â†’ 1M write transactions on a SINGLE ROW
  â†’ Row-level lock contention â†’ DB thread pool exhausted
  â†’ All other queries on the DB slow down â†’ cascading failure`} />
          </section>
          <section>
            <h3>Solution: Tiered Architecture for Normal vs Hot Posts</h3>
            <CodeBlock language="text" code={`Tier 1 â€” Normal Posts (< 10K likes):
  Like â†’ Redis SADD + INCR â†’ synchronous Cassandra write

Tier 2 â€” Hot Posts (10K+ likes, detected via velocity):
  Like â†’ Redis SADD + INCR only â†’ Kafka event
  Cassandra batch write every 5 seconds

Hot post detection:
  Track like velocity per post in Redis:
    INCR like_velocity:{post_id}:{minute}
    If velocity > 1000/min â†’ add to hot_posts SET â†’ switch to Tier 2
  When velocity drops below 100/min â†’ remove from hot_posts`} />
          </section>
          <section>
            <h3>Liked By Deduplication</h3>
            <CodeBlock language="text" code={`Redis SET approach:
  SADD liked:{post_id} {user_id}
  Returns 1 â†’ new like â†’ INCR count
  Returns 0 â†’ already liked â†’ no-op

Bloom Filter approach â­ (for mega-posts):
  Space: 100M entries Ã— 10 bits = 125 MB (vs 1.6 GB)
  False positive rate: ~1%

Hybrid â­â­:
  Posts with < 100K likes â†’ Redis SET (exact)
  Posts with 100K+ likes â†’ Bloom Filter (approximate)
  Cassandra is always the source of truth for exact dedup`} />
          </section>
          <section>
            <h3>Sharded Counters</h3>
            <CodeBlock language="text" code={`Instead of one counter, split into N sub-counters:
  like_count:{post_id}:0 = 15234
  like_count:{post_id}:1 = 15189
  ...
  like_count:{post_id}:7 = 15122

  Write: INCR like_count:{post_id}:{random(0..7)}
  Read: SUM(like_count:{post_id}:0 through :7) = 121,234

  Each shard handles 1/8 of write traffic â†’ 8Ã— more throughput`} />
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "APIs",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Like / Unlike</h3>
            <CodeBlock language="http" code={likeApi} />
          </section>
          <section>
            <h3>Check If Liked</h3>
            <CodeBlock language="http" code={checkLiked} />
          </section>
          <section>
            <h3>Get Like Count (Batch)</h3>
            <CodeBlock language="http" code={batchCount} />
          </section>
          <section>
            <h3>Get Recent Likers</h3>
            <CodeBlock language="http" code={recentLikers} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "â—«",
      content: (
        <div className="stack-md">
          <section>
            <h3>Redis â€” Real-Time (Primary Read Path)</h3>
            <CodeBlock language="text" code={`# Like count
Key:    like_count:{post_id}
Type:   Integer

# Dedup set (normal posts)
Key:    liked:{post_id}
Type:   SET

# Bloom filter (mega-posts)
Key:    bf:liked:{post_id}
Type:   Bloom Filter (RedisBloom)

# Hot post detection
Key:    like_velocity:{post_id}:{minute}
Type:   Integer (TTL=120s)`} />
          </section>
          <section>
            <h3>Cassandra â€” Source of Truth</h3>
            <CodeBlock language="sql" code={cassandraLikes} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "â›¨",
      content: (
        <ContentTable
          headers={["Concern", "Solution"]}
          rows={[
            { concern: "Redis crash", solution: "Redis Cluster with replicas; rebuild counts from Cassandra" },
            { concern: "Double-like", solution: "Redis SET/Bloom dedup + Cassandra PRIMARY KEY dedup" },
            { concern: "Count drift", solution: "Reconciliation job every hour: read Cassandra count â†’ fix Redis" },
            { concern: "Hot post overloads Redis", solution: "Sharded counters or in-memory batching at service layer" },
            { concern: "Kafka consumer lag", solution: "Cassandra writes may lag; Redis is always current for display" },
          ]}
        />
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "â—Ž",
      content: (
        <div className="stack-md">
          <section>
            <h3>Count Display Formatting</h3>
            <CodeBlock language="text" code={`< 1,000:     exact ("842")
1K - 999K:   "15.2K"
1M - 999M:   "1.5M"
1B+:         "1.2B"
At this level of rounding, Â±100 count error is completely invisible.`} />
          </section>
          <section>
            <h3>Celebrity Notification Batching</h3>
            <CodeBlock language="text" code={`Ronaldo gets 1M likes/min. Don't send 1M push notifications.

Batching strategy:
  First 10 likes: individual notifications
  10-100: batch every 5 min ("42 people liked your post")
  100-1000: batch every 15 min
  1000+: batch every hour ("1.2M people liked your post")`} />
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "â‡†",
      content: (
        <div className="stack-md">
          <section>
            <h3>Redis SET vs Bloom Filter vs Cassandra-Only Dedup</h3>
            <ContentTable
              headers={["Approach", "Memory per 1M likes", "Accuracy", "Latency", "Best For"]}
              rows={[
                { approach: "Redis SET", memory: "16 MB", accuracy: "100% exact", latency: "< 1 ms", best: "Posts with < 100K likes" },
                { approach: "Bloom Filter", memory: "1.2 MB", accuracy: "~99%", latency: "< 1 ms", best: "Mega-posts (100K+)" },
                { approach: "Cassandra-only", memory: "0 (disk)", accuracy: "100% exact", latency: "~5 ms", best: "When memory is constrained" },
                { approach: "Hybrid â­", memory: "SET for small + BF for large", accuracy: "99-100%", latency: "< 1 ms", best: "Production systems at scale" },
              ]}
            />
          </section>
          <section>
            <h3>Why Not PostgreSQL for Likes?</h3>
            <CodeBlock language="text" code={`PostgreSQL:
  At 1M likes/sec: row-level lock on unique index â†’ lock contention â†’ ~10K/sec max
  COUNT(*) on 100M rows â†’ sequential scan â†’ 30+ seconds

Cassandra:
  Writes are O(1) (append-only LSM tree)
  Partition by post_id â†’ each post's writes go to one node
  COUNTER type for O(1) count reads

Best: Redis for real-time count + Cassandra for persistence`} />
          </section>
        </div>
      ),
    },
  ],
};
