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



const kafkaEventDesign = `Topic: like-events
  Partitions: 128 (scale consumers horizontally)
  Partition key: post_id (keeps all likes for one post ordered on one partition)
  Retention: 7 days
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer (enable.idempotence=true)
  Event: { event_id, user_id, post_id, action: "like"|"unlike", timestamp }

Consumer groups (each reads the same topic independently):
  1. db-writer — batch INSERT into Cassandra every 5s for hot posts
  2. count-syncer — hourly reconcile Redis aggregate vs Cassandra COUNTER
  3. notification — batch push notifications for post owners
  4. analytics — sink to ClickHouse for reporting

Sync path (user taps like): validate → Redis dedup + INCR → publish event → return count
Async path: consumers persist, notify, and reconcile without blocking the tap response
DLQ: like-events-dlq after 3 retries; alert when consumer lag > 30s`;

const readYourWritesCode = `After a user taps like, they must see the heart filled in on refresh.

Write path:
  1. SADD liked:{post_id} {user_id} on the user's home Redis shard
  2. Return { liked: true, like_count: N } in the API response

Read path (check if liked):
  1. Route by user_id to the same Redis shard that handled the write
  2. SISMEMBER liked:{post_id} {user_id}

Why this works: both write and read for a given user hit the same shard,
so the SET membership is visible immediately without waiting for Cassandra.

Fallback: if Redis miss (cold post, shard failover), read likes_by_post from
Cassandra with PRIMARY KEY (post_id, user_id) — adds ~5ms but rare.`;

const cacheWarmingCode = `Problem: celebrity posts get millions of feed impressions before likes spike.
Cold Redis keys cause cache misses on every count read.

Warm on hot-post promotion:
  When like_velocity:{post_id} crosses 1000/min → add to hot_posts SET
  Trigger async job: read Cassandra like_counts → SET like_count:{post_id} in Redis
  For mega-posts, pre-shard: SET like_count:{post_id}:0..7 from Cassandra / 8

Warm on feed fan-out:
  When a post enters a celebrity's followers' feeds, push post_id to a
  "warm-cache" Kafka topic. Workers batch-fetch counts and populate Redis
  before the first like arrives.

TTL: keep hot post keys with no TTL; evict normal posts after 24h of inactivity.`;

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
  "sheetGuidance": {
    "arch25": "Start with why a single-row counter breaks at 1M writes/sec. Cover tiered hot/normal paths, Redis sharded counters, and formatted display counts that hide drift.",
    "arch50": "Add Bloom filter dedup for mega-posts, Kafka consumer fan-out, and notification batching for celebrities.",
    "arch75": "Staff: read-your-writes routing, cache warming before viral spikes, hourly Cassandra reconciliation, and cost of 160 GB/day like storage."
  },
  "preamble": {
    "prompt": "Design a like system that handles both normal posts and celebrity posts with 100M+ likes. Users can like/unlike, see counts, check if they liked something, and view recent likers.",
    "clarifyingQuestions": [
      {
        "question": "Do displayed counts need to be exact, or is approximate OK?",
        "why": "Lets you use eventual consistency and formatted numbers (1.5M) instead of locking for exact counts."
      },
      {
        "question": "What's the peak like rate on a viral celebrity post?",
        "why": "A post hitting 1M likes/sec changes everything. Normal posts can use a simple sync path."
      },
      {
        "question": "Does the liker need to see their own like immediately on refresh?",
        "why": "Read-your-writes for dedup state is a separate path from the aggregate counter."
      },
      {
        "question": "Do we need to notify the post owner of every like?",
        "why": "Celebrity posts need batched notifications. This becomes a Kafka consumer, not part of the tap path."
      }
    ],
    "inScope": [
      "Like/unlike with idempotent dedup",
      "Display counts at celebrity scale (100M+)",
      "Tiered architecture for normal vs hot posts",
      "Sharded Redis counters",
      "Read-your-writes for liker state",
      "Cache warming for anticipated viral posts"
    ],
    "outOfScope": [
      "Live-stream reaction broadcast (#35 Live Likes)",
      "Comment system or share counts",
      "ML-based like prediction or ranking",
      "Full notification delivery infrastructure (batching strategy only)"
    ],
    "assumptions": [
      "5B likes/day globally, ~58K/sec average, 1M+/sec peak on viral posts",
      "Displayed counts can lag by a few seconds; formatted as 15.2K / 1.5M",
      "99.99% availability for the like action itself"
    ]
  },
  "probes": [
    {
      "question": "Why can't you just UPDATE like_count = like_count + 1 on a single row?",
      "answer": "At 1M likes/sec on one post, every write targets the same row. Row-level locks serialize updates and the DB thread pool exhausts in seconds. Other queries on that table slow down too. The fix is to stop treating the counter as one row: shard it across 8 Redis keys, buffer hot posts in memory, and batch Cassandra writes every 5 seconds.",
      "level": "senior"
    },
    {
      "question": "How do sharded counters work and what do reads cost?",
      "answer": "Split one counter into N keys: like_count:{post_id}:0 through :7. Each like does INCR on a random shard, spreading 1M writes/sec across 8 Redis nodes (~125K each). Read does SUM across all 8 shards. At 8 shards that's 8 Redis round-trips, so cache the sum locally for 1-2 seconds on hot posts. Trade-off: slightly stale reads vs 8x write throughput.",
      "level": "senior"
    },
    {
      "question": "How do you guarantee read-your-writes for the liker?",
      "answer": "Route both the write (SADD liked:{post_id} user_id) and the read (SISMEMBER) to the same Redis shard keyed by user_id. The SET membership is visible immediately on that shard. The aggregate count can lag since it's a separate INCR path. If Redis is unavailable, fall back to Cassandra PRIMARY KEY lookup on (post_id, user_id) at ~5ms.",
      "level": "senior"
    },
    {
      "question": "When do you switch from Redis SET to Bloom filter for dedup?",
      "answer": "Redis SET costs ~16 bytes per user_id. At 100M likes that's 1.6 GB per post, which doesn't fit in memory for many concurrent viral posts. Bloom filter uses ~1.2 MB for 100M entries at 1% false positive rate. False positives mean a tiny fraction of duplicate likes get dropped, which is fine when the count shows 1.5M anyway. Cassandra remains the source of truth for exact dedup on async writes.",
      "level": "staff"
    },
    {
      "question": "What breaks first when a celebrity post goes viral?",
      "answer": "The single Redis key for like_count:{post_id} becomes a hot key. One node handles all INCRs and melts. Mitigations in order: (1) promote to sharded counters (:0..7), (2) switch to Tier 2 async Cassandra writes, (3) in-process batching at the Like Service (buffer 100ms, send one cumulative INCR). Monitor per-key QPS and auto-promote when velocity exceeds 1000 likes/min.",
      "level": "senior"
    },
    {
      "question": "How do you keep Redis and Cassandra counts from drifting apart?",
      "answer": "Redis is the display source; Cassandra is durable truth. A count-syncer consumer runs hourly: read Cassandra COUNTER for each hot post, compare to Redis SUM, fix Redis if drift exceeds 0.1%. For display this is invisible because 1.5M ± 100 rounds to the same string. Alert if drift exceeds 1% on posts under 10K likes where users see exact numbers.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — MVP (single region, normal posts only)",
      "description": "PostgreSQL with a like_count column and a unique index on (user_id, post_id). Redis cache-aside for counts. Works until one post goes viral.",
      "components": [
        "Monolith Like Service",
        "PostgreSQL",
        "Redis cache-aside"
      ],
      "trigger": "Row lock contention on a trending post; p99 like latency exceeds 100ms"
    },
    {
      "phase": "Phase 2 — Hot post handling (1K–100K likes/sec)",
      "description": "Move to Cassandra for like rows. Redis becomes the primary counter. Velocity-based tiering: sync writes for normal posts, async batch for hot posts. Kafka fans out to DB writer, notifications, analytics.",
      "components": [
        "Cassandra (likes_by_post, like_counts)",
        "Redis Cluster (counters + dedup SETs)",
        "Kafka (like-events topic)",
        "Velocity-based hot post detection"
      ],
      "trigger": "Celebrity post hits 1M likes/sec; single Redis key saturates one node"
    },
    {
      "phase": "Phase 3 — Celebrity scale (1M+ likes/sec)",
      "description": "Sharded counters, Bloom filter dedup for mega-posts, cache warming on feed fan-out, hourly reconciliation. Notification batching (hourly digest above 1000 likes).",
      "components": [
        "8-shard Redis counters",
        "Bloom filter dedup (100M+ posts)",
        "Cache warming pipeline",
        "ClickHouse analytics",
        "Batched celebrity notifications"
      ],
      "trigger": "Multiple concurrent viral posts exceed Redis memory budget for dedup SETs"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Like action p99 latency",
        "target": "< 100ms",
        "rationale": "User taps heart and expects instant feedback; Redis INCR + SADD fits in single-digit ms"
      },
      {
        "metric": "Like service availability",
        "target": "99.99%",
        "rationale": "Likes are core engagement; redirects to feed still work but UX degrades"
      },
      {
        "metric": "Count display freshness",
        "target": "< 5s lag on hot posts",
        "rationale": "Formatted counts (1.5M) hide small drift; users don't notice 5s delay"
      },
      {
        "metric": "Cassandra write lag (hot posts)",
        "target": "< 30s consumer lag",
        "rationale": "Async path; Redis is current for display, Cassandra catches up"
      }
    ],
    "incidents": [
      {
        "scenario": "Celebrity goal post hits 1M likes/sec",
        "detection": "Per-key Redis QPS alert on like_count:{post_id}; p99 like latency spikes above 100ms",
        "mitigation": "Auto-promote to sharded counters; switch to Tier 2 async writes; enable in-process batching at Like Service"
      },
      {
        "scenario": "Redis cluster node failure during viral event",
        "detection": "Cache hit ratio drops; elevated 5xx on like endpoint",
        "mitigation": "Failover to replica; rebuild hot counts from Cassandra COUNTER; L1 local cache absorbs for 60s"
      },
      {
        "scenario": "Count drift visible on small post (< 1K likes)",
        "detection": "Reconciliation job reports > 1% drift on posts under 10K",
        "mitigation": "Force sync write path for that post; fix Redis from Cassandra; investigate consumer lag"
      }
    ],
    "costDrivers": [
      "Like storage: 5B likes/day × 32B = 160 GB/day raw in Cassandra",
      "Redis memory: dedup SETs dominate at 16 MB per 1M likes per active post",
      "Kafka throughput: 58K events/sec average, 1M/sec peak during viral events"
    ],
    "multiRegion": "Start single-region with cross-AZ Redis Cluster and Cassandra RF=3. Add read replicas in a secondary region for DR. Active-active only if latency SLO requires it; accept that dedup SETs are region-local and Cassandra reconciles cross-region duplicates."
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
        <>
          <p>Scope static post like counts at celebrity scale — not live stream reactions (#35). Ask whether exact counts or ±1% approximate is acceptable.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: Justin Bieber posting is the canonical hot-key example — name it if they go vague.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel mb-4">
            <p className="text-sm">
              <strong>Variant of #35 Live Likes</strong> — static posts with 100M+ aggregate counts, tiered hot-post
              architecture, and read-your-writes dedup. Read <strong>#35</strong> first for live-stream reaction fan-out.
            </p>
          </div>
        <ul>
          <li><strong>Like/Unlike</strong>: Users can like/unlike posts, photos, videos</li>
          <li><strong>Display count</strong>: Show total like count on each piece of content</li>
          <li><strong>Check if liked</strong>: Show whether the current user has already liked a post</li>
          <li><strong>Celebrity scale</strong>: Handle posts with 100M+ likes (Ronaldo, Taylor Swift, MrBeast)</li>
          <li><strong>Recent likers</strong>: "Liked by Alice, Bob, and 2.3M others"</li>
          <li><strong>Like notifications</strong>: Notify content owner of new likes (batched/grouped for celebrities)</li>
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
          <p>Read-heavy with write spikes when a celebrity posts. Your interviewer cares about fan-out on write and cache coherency for billions of reads.</p>
          <ul>
          <li><strong>Ultra-High Throughput</strong>: 1M+ likes/sec on a viral celebrity post</li>
          <li><strong>Low Latency</strong>: Like action completes in &lt; 100 ms</li>
          <li><strong>Eventual Consistency</strong>: Count can lag by a few seconds; approximate OK for display</li>
          <li><strong>Availability</strong>: 99.99%: likes are a core engagement feature</li>
          <li><strong>Idempotent</strong>: Rapid double-tap doesn't create duplicate likes</li>
          <li><strong>Scalability</strong>: Support 1B+ users, posts with 100M+ likes</li>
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
          <p>A single celebrity post can trigger millions of writes — size sharding and async aggregation before the diagram.</p>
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
          <p>
            We decouple the write path (async counter increment) from the read path (cached counts). Sharding by post_id spreads hot keys.</p>
          <p>
            This article covers <strong>static post likes</strong> — tiered hot/normal paths, sharded counters, and
            read-your-writes for the liker. Live-stream reactions (500ms WebSocket deltas, floating emoji animations)
            are a separate broadcast problem; see <strong>#35 Live Likes &amp; Reactions</strong>.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: shard hot post counters into N sub-keys when a single Redis HINCRBY saturates — Bieber posting is the canonical example.</p>
          </div>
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
          <p>Walk the like action from API to displayed count. Hot-key sharding and write-behind aggregation are the interview pivots.</p>
          <section>
            <h3>The Hot Counter Problem</h3>
            <p>
              A celebrity goal announcement can pull 1M likes in 60 seconds. If every like runs
              <code> UPDATE posts SET like_count = like_count + 1</code>, all those writes hit one row.
              Row locks serialize the updates, the DB thread pool fills up, and unrelated queries on the same table start timing out.
            </p>
            <CodeBlock language="text" code={`Celebrity posts "Ronaldo scores goal" → 1M likes in 60 seconds

Naive approach:
  UPDATE posts SET like_count = like_count + 1 WHERE post_id = ?;
  
  At 1M/sec → 1M write transactions on a SINGLE ROW
  → Row-level lock contention → DB thread pool exhausted
  → All other queries on the DB slow down → cascading failure`} />
          </section>
          <section>
            <h3>Tiered Architecture: Normal vs Hot Posts</h3>
            <p>
              The fix is to treat normal and hot posts differently. Normal posts (under 10K likes) can afford a sync
              Cassandra write on every tap. Hot posts switch to Redis-only writes with a Kafka consumer batching
              inserts every 5 seconds. Velocity detection in Redis promotes a post to the hot tier automatically.
            </p>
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
            <h3>Liked-By Deduplication</h3>
            <p>
              Double-taps and retry requests must not inflate the count. Redis SET gives exact dedup for smaller posts.
              Once a post crosses 100K likes, the SET gets too large in memory and we switch to a Bloom filter.
              Cassandra always holds the durable record with PRIMARY KEY (post_id, user_id) for exact dedup on async writes.
            </p>
            <CodeBlock language="text" code={`Redis SET approach:
  SADD liked:{post_id} {user_id}
  Returns 1 → new like → INCR count
  Returns 0 → already liked → no-op

Bloom Filter approach (for mega-posts):
  Space: 100M entries × 10 bits = 125 MB (vs 1.6 GB for SET)
  False positive rate: ~1%

Hybrid:
  Posts with < 100K likes → Redis SET (exact)
  Posts with 100K+ likes → Bloom Filter (approximate)
  Cassandra is always the source of truth for exact dedup`} />
          </section>
          <section>
            <h3>Sharded Counters</h3>
            <p>
              Even with tiering, a single Redis key like <code>like_count:{'{post_id}'}</code> becomes a hot key at 1M writes/sec.
              Sharding splits the counter into 8 sub-keys. Each like picks a random shard, so write load spreads across nodes.
              Reads sum all shards, which costs 8 round-trips but only matters on the display path, not the tap path.
            </p>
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
            <h3>Read-Your-Writes for the Liker</h3>
            <p>
              The aggregate count can lag by a few seconds, but the user who just tapped like must see their heart filled in
              immediately. Route both the SADD write and the SISMEMBER read to the same Redis shard keyed by user_id.
            </p>
            <CodeBlock language="text" code={readYourWritesCode} />
          </section>
          <section>
            <h3>Cache Warming</h3>
            <p>
              Celebrity posts show up in millions of feeds before the like spike hits. Without warming, every count read
              is a cache miss. Pre-populate Redis when a post enters hot-post tracking or gets fan-out to follower feeds.
            </p>
            <CodeBlock language="text" code={cacheWarmingCode} />
          </section>
          <section>
            <h3>Event Bus (Kafka)</h3>
            <p>
              The tap response returns immediately. Everything else (Cassandra persistence, owner notifications, analytics)
              runs through Kafka consumers so a slow DB write never blocks the user.
            </p>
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
          <p>Show like/unlike and get-count endpoints with cache headers.</p>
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
            <p>
              Normal posts use a single integer key. Hot posts use sharded keys (<code>:0</code> through <code>:7</code>)
              once velocity crosses 1000 likes/min. Dedup uses SET for posts under 100K likes, Bloom filter above that.
            </p>
            <CodeBlock language="text" code={`# Like count (normal post)
Key:    like_count:{post_id}
Type:   Integer

# Like count (hot post, sharded)
Key:    like_count:{post_id}:0 .. :7
Type:   Integer (SUM on read)

# Dedup set (normal posts, < 100K likes)
Key:    liked:{post_id}
Type:   SET

# Bloom filter (mega-posts, 100K+ likes)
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
            <h3>Related problems</h3>
            <p>
              <strong>#35 Live Likes &amp; Reactions</strong> handles live events: 500ms batched deltas over WebSocket,
              animation sampling, and 1M reactions/sec ingest. This article is the static-post path with tiered
              hot/normal writes and celebrity counter sharding — the problems share Redis INCR patterns but differ
              on broadcast and dedup memory trade-offs.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Start with the naive UPDATE like_count = like_count +… (5 min)</li>
                <li>Introduce tiered paths: sync Redis + Cassandra for… (6 min)</li>
                <li>Shard counters into 8 sub-keys when a single Redis… (5 min)</li>
                <li>dedup: Redis SET under 100K likes, Bloom filter above… (5 min)</li>
                <li>Separate read-your-writes (liker sees their heart)… (4 min)</li>
              </ul>
            </li>
              <li>Start with the naive <code>UPDATE like_count = like_count + 1</code> and explain why one hot row kills the DB at 1M/sec.</li>
              <li>Introduce tiered paths: sync Redis + Cassandra for normal posts, Redis-only + async Kafka for hot posts detected by velocity.</li>
              <li>Shard counters into 8 sub-keys when a single Redis node becomes the bottleneck.</li>
              <li>Cover dedup: Redis SET under 100K likes, Bloom filter above that, Cassandra as durable truth.</li>
              <li>Separate read-your-writes (liker sees their heart) from eventual count display (formatted as 1.5M).</li>
              <li>Warm Redis before viral spikes when posts enter follower feeds.</li>
              <li>Batch celebrity notifications (hourly digest above 1000 likes).</li>
              <li>Common pitfall: using a relational DB counter column for a viral post.</li>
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
          <p>Exact vs approximate counts, push vs pull invalidation, and DB vs Redis as source of truth.</p>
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
