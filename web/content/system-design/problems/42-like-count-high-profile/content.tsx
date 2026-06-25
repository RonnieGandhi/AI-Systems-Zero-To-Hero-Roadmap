import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Total likes / day", calculation: "Given", value: "5B" },
  { metric: "Likes / sec (avg)", calculation: "5B ÷ 86400", value: "~58K" },
  { metric: "Peak likes / sec (viral post)", calculation: "From Peak likes / day ÷ 86400 (+ peak factor in value)", value: "1M+" },
  { metric: "Avg post likes", calculation: "Given (typical workload assumption)", value: "50" },
  { metric: "Celebrity post likes", calculation: "Given (assumption documented in value)", value: "10M - 100M" },
  { metric: "Like record size", calculation: "Given (assumption documented in value)", value: "32 bytes (user_id + post_id + timestamp)" },
  { metric: "Storage / day", calculation: "5B × 32B", value: "160 GB" },
];

const likeApi = `POST /api/v1/likes
{ "post_id": "post-uuid", "action": "like" }
→ 200 OK { "liked": true, "like_count": 1523401 }

POST /api/v1/likes
{ "post_id": "post-uuid", "action": "unlike" }
→ 200 OK { "liked": false, "like_count": 1523400 }`;

const checkLiked = `GET /api/v1/likes/check?post_id=post-uuid
→ 200 OK { "liked": true }`;

const batchCount = `POST /api/v1/likes/counts
{ "post_ids": ["post-1", "post-2", "post-3"] }
→ 200 OK { "counts": {"post-1": 1523401, "post-2": 42, "post-3": 89234} }`;

const recentLikers = `GET /api/v1/likes/recent?post_id=post-uuid&limit=5
→ 200 OK { "users": [{"id": "...", "name": "Alice"}, ...], "total_count": 1523401 }`;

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



const kafkaEventDesign = `Topic: like_count_high_profile-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "like_count_high_profile-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: like_count_high_profile-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design Like Count for High Profile Users: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "42-like-count-high-profile",
  category: "data-analytics",
  difficulty: "hard",
  companies: ["Twitter","Meta","ByteDance","LinkedIn"],
  relatedConcepts: ["09-sharding-and-partitioning","13-redis-patterns-for-interview-systems","31-system-design-interview-patterns","12-caching-patterns-and-invalidation"],
  seniorDepth: {
  "slug": "42-like-count-high-profile",
  "targetLevel": "senior",
  "preamble": {
    "prompt": "Design Design Like Count for High Profile Users.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Eventual consistency for counters, Sharded counters, Read-your-writes for liker?",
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
      "Eventual consistency for counters",
      "Sharded counters",
      "Read-your-writes for liker",
      "Cache warming",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Detailed frontend/UI pixel implementation",
      "Org structure, staffing, and hiring plan"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for like count high profile in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design Eventual consistency for counters?",
      "answer": "Eventual consistency for counters: When designing eventual consistency for counters in like count high profile, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare eventual consistency for counters to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design sharded counters?",
      "answer": "sharded counters: shard by tenant_id or hash(key); virtual nodes for even spread. RF=3, W=2 R=2 for strong quorum reads. Active-passive multi-region first; active-active needs conflict strategy. Automate failover with health checks + DNS/connection drain. State RPO/RTO explicitly in the design review.",
      "level": "senior"
    },
    {
      "question": "How would you design read-your-writes for liker?",
      "answer": "read-your-writes for liker: When designing read-your-writes for liker in like count high profile, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare read-your-writes for liker to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design cache warming?",
      "answer": "cache warming: When designing cache warming in like count high profile, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare cache warming to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    },
    {
      "question": "How do you roll out a schema or API change without downtime?",
      "answer": "Expand → dual-write/dual-read → backfill → contract. For like count high profile: version APIs (v1/v2 parallel), feature-flag new paths, maintain backward compatibility for in-flight clients. Database: add nullable column first, backfill async, then enforce NOT NULL in phase 2. Rollback plan: flip flag off within 5 minutes.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core like count high profile flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design Like Count for High Profile Users",
  order: 42,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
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
      icon: "◈",
      content: (
        <ul>
          <li><strong>Ultra-High Throughput</strong>: 1M+ likes/sec on a viral celebrity post</li>
          <li><strong>Low Latency</strong>: Like action completes in &lt; 100 ms</li>
          <li><strong>Eventual Consistency</strong>: Count can lag by a few seconds; approximate OK for display</li>
          <li><strong>Availability</strong>: 99.99%: likes are a core engagement feature</li>
          <li><strong>Idempotent</strong>: Rapid double-tap doesn't create duplicate likes</li>
          <li><strong>Scalability</strong>: Support 1B+ users, posts with 100M+ likes</li>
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
            <h3>The Hot Counter Problem: Why Normal DBs Fail</h3>
            <CodeBlock language="text" code={`Celebrity posts "Ronaldo scores goal" → 1M likes in 60 seconds

Naive approach:
  UPDATE posts SET like_count = like_count + 1 WHERE post_id = ?;
  
  At 1M/sec → 1M write transactions on a SINGLE ROW
  → Row-level lock contention → DB thread pool exhausted
  → All other queries on the DB slow down → cascading failure`} />
          </section>
          <section>
            <h3>Solution: Tiered Architecture for Normal vs Hot Posts</h3>
            <CodeBlock language="text" code={`Tier 1 — Normal Posts (< 10K likes):
  Like → Redis SADD + INCR → synchronous Cassandra write

Tier 2 — Hot Posts (10K+ likes, detected via velocity):
  Like → Redis SADD + INCR only → Kafka event
  Cassandra batch write every 5 seconds

Hot post detection:
  Track like velocity per post in Redis:
    INCR like_velocity:{post_id}:{minute}
    If velocity > 1000/min → add to hot_posts SET → switch to Tier 2
  When velocity drops below 100/min → remove from hot_posts`} />
          </section>
          <section>
            <h3>Liked By Deduplication</h3>
            <CodeBlock language="text" code={`Redis SET approach:
  SADD liked:{post_id} {user_id}
  Returns 1 → new like → INCR count
  Returns 0 → already liked → no-op

Bloom Filter approach ⭐ (for mega-posts):
  Space: 100M entries × 10 bits = 125 MB (vs 1.6 GB)
  False positive rate: ~1%

Hybrid ⭐⭐:
  Posts with < 100K likes → Redis SET (exact)
  Posts with 100K+ likes → Bloom Filter (approximate)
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

  Each shard handles 1/8 of write traffic → 8× more throughput`} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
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
            <h3>Redis: Real-Time (Primary Read Path)</h3>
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
            <h3>Cassandra: Source of Truth</h3>
            <CodeBlock language="sql" code={cassandraLikes} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <ContentTable
          headers={["Concern", "Solution"]}
          rows={[
            { concern: "Redis crash", solution: "Redis Cluster with replicas; rebuild counts from Cassandra" },
            { concern: "Double-like", solution: "Redis SET/Bloom dedup + Cassandra PRIMARY KEY dedup" },
            { concern: "Count drift", solution: "Reconciliation job every hour: read Cassandra count → fix Redis" },
            { concern: "Hot post overloads Redis", solution: "Sharded counters or in-memory batching at service layer" },
            { concern: "Kafka consumer lag", solution: "Cassandra writes may lag; Redis is always current for display" },
          ]}
        />
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Count Display Formatting</h3>
            <CodeBlock language="text" code={`< 1,000:     exact ("842")
1K - 999K:   "15.2K"
1M - 999M:   "1.5M"
1B+:         "1.2B"
At this level of rounding, ±100 count error is completely invisible.`} />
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

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Explain why a single-row <code>UPDATE like_count = like_count + 1</code> fails at celebrity scale — row-level lock contention at 1M/sec.</li>
              <li>Propose tiered architecture: Tier 1 (normal posts) sync Redis + Cassandra; Tier 2 (hot posts) Redis-only with async Kafka batch writes.</li>
              <li>Detect hot posts dynamically via like velocity in Redis — switch tiers when velocity exceeds 1000 likes/minute.</li>
              <li>Shard counters into N sub-keys (<code>like_count:{'{post_id}'}:0..7</code>) and sum on read to distribute write load across Redis nodes.</li>
              <li>Deduplicate with Redis SADD for posts under 100K likes; switch to Bloom filters for mega-posts to save ~88% memory.</li>
              <li>Batch celebrity push notifications (hourly digest at 1000+ likes) — never send 1M individual notifications per minute.</li>
              <li>Display formatted counts (15.2K, 1.5M) so ±100 count drift from eventual consistency is invisible to users.</li>
              <li>Common pitfall: using a relational DB counter column for a viral post — one hot row locks the entire table and cascades failure.</li>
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
            <h3>Redis SET vs Bloom Filter vs Cassandra-Only Dedup</h3>
            <ContentTable
              headers={["Approach", "Memory per 1M likes", "Accuracy", "Latency", "Best For"]}
              rows={[
                { approach: "Redis SET", memory: "16 MB", accuracy: "100% exact", latency: "< 1 ms", best: "Posts with < 100K likes" },
                { approach: "Bloom Filter", memory: "1.2 MB", accuracy: "~99%", latency: "< 1 ms", best: "Mega-posts (100K+)" },
                { approach: "Cassandra-only", memory: "0 (disk)", accuracy: "100% exact", latency: "~5 ms", best: "When memory is constrained" },
                { approach: "Hybrid ⭐", memory: "SET for small + BF for large", accuracy: "99-100%", latency: "< 1 ms", best: "Production systems at scale" },
              ]}
            />
          </section>
          <section>
            <h3>Why Not PostgreSQL for Likes?</h3>
            <CodeBlock language="text" code={`PostgreSQL:
  At 1M likes/sec: row-level lock on unique index → lock contention → ~10K/sec max
  COUNT(*) on 100M rows → sequential scan → 30+ seconds

Cassandra:
  Writes are O(1) (append-only LSM tree)
  Partition by post_id → each post's writes go to one node
  COUNTER type for O(1) count reads

Best: Redis for real-time count + Cassandra for persistence`} />
          </section>
        </div>
      ),
    },
  ],
};
