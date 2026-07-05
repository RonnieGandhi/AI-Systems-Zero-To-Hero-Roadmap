import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "DAU", calculation: "Given (500M DAU)", value: "500M" },
  { metric: "Posts / day", calculation: "500M × 0.2 posts/user/day", value: "100M (avg 0.2 posts per user/day)" },
  { metric: "Feed reads / day", calculation: "500M × 10 views/user/day", value: "5B (avg 10 feed views per user/day)" },
  { metric: "Avg followers per user", calculation: "Given (200 followers avg)", value: "200" },
  { metric: "Avg post size (metadata)", calculation: "Given (1 KB per post record)", value: "1 KB" },
  { metric: "Feed size per user", calculation: "500 posts × 1 KB", value: "500 KB" },
  { metric: "Fan-out writes/day (push model, avg)", calculation: "100M × 200", value: "20B writes" },
  { metric: "Fan-out writes/sec", calculation: "Given", value: "~230K" },
];

const createPostExample = `POST /api/v1/posts
Authorization: Bearer <token>
{
  "content": "Hello world!",
  "media_ids": ["img-uuid-1"],
  "privacy": "public"
}
Response: 201 Created
{ "post_id": "post-uuid", "created_at": "..." }`;

const getFeedExample = `GET /api/v1/feed?page_size=20&cursor=<last_post_timestamp>
Authorization: Bearer <token>

Response: 200 OK
{
  "posts": [
    {
      "post_id": "...",
      "author": {"user_id": "...", "name": "...", "avatar_url": "..."},
      "content": "Hello world!",
      "media": [{"url": "...", "type": "image"}],
      "reactions_count": 42,
      "comments_count": 7,
      "created_at": "2026-03-13T10:00:00Z"
    }
  ],
  "next_cursor": "1710320400000"
}`;

const postsSchema = `CREATE TABLE posts (
    post_id     BIGINT PRIMARY KEY,  -- Snowflake ID
    user_id     BIGINT NOT NULL,
    content     TEXT,
    media_urls  JSON,
    privacy     ENUM('public', 'friends', 'private'),
    created_at  TIMESTAMP,
    INDEX idx_user_created (user_id, created_at DESC)
);`;

const userTimelineSchema = `CREATE TABLE user_timeline (
    user_id     UUID,
    post_id     BIGINT,
    created_at  TIMESTAMP,
    PRIMARY KEY (user_id, created_at)
) WITH CLUSTERING ORDER BY (created_at DESC);`;

const followersSchema = `CREATE TABLE followers (
    user_id      UUID,
    follower_id  UUID,
    followed_at  TIMESTAMP,
    PRIMARY KEY (user_id, follower_id)
);`;

const kafkaSchema = `{
  "post_id": "post-snowflake-id",
  "user_id": "author-uuid",
  "content_preview": "Hello world!",
  "created_at": "2026-03-13T10:00:00Z",
  "is_celebrity": false,
  "follower_count": 200
}`;



const kafkaEventDesign = `Topic: new-posts
  Partitions: 128
  Partition key: author_user_id (orders posts from same author)
  Retention: 7 days
  Replication factor: 3, min.insync.replicas: 2

Producer: Post Service (after persist to Post DB + media upload)
  Event: { post_id, user_id, created_at, is_celebrity, follower_count, content_preview }

Consumer groups:
  1. fan-out-workers — ZADD post_id to follower Redis timelines (skip if celebrity)
  2. notification-workers — push "friend posted" to close contacts
  3. search-indexer — index post text in Elasticsearch
  DLQ: new-posts-dlq after 3 retries; lag alert > 30s (feed freshness SLO)

Sync path: validate → store post → publish event → return 201
Async path: fan-out workers materialize timelines; Feed Service reads pre-computed Redis ZSETs`;

const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "06-news-feed-system",
      stars: 4,
  category: "social",
  difficulty: "medium",
  companies: ["Meta","Twitter","LinkedIn","ByteDance"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["12-caching-patterns-and-invalidation","09-sharding-and-partitioning","04-scaling-0-to-1m-users","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "06-news-feed-system",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Fan-out on write vs read vs hybrid with celebrity threshold math. Redis sorted-set timelines, feed ranking as separate read path, and pull model for low-activity users.",
    "arch50": "Cache invalidation on delete, ranking feature store lag, cold-start feed, and pagination cursors without deep offsets.",
    "arch75": "Staff: eventual consistency of fan-out (repair jobs), ads injection without breaking cursor, and operating hybrid mode with automatic celebrity promotion/demotion."
  },
  "preamble": {
    "prompt": "Design a news feed system like Facebook or Twitter home timeline. Users follow others; when someone posts, followers see it in their feed. Support pagination, rough chronological order with optional ranking, and scale to millions of followers for celebrities.",
    "clarifyingQuestions": [
      {
        "question": "Chronological feed or ranked (ML) feed?",
        "why": "Chronological = merge sorted timelines; ranked = fetch candidate pool then score — different latency budget."
      },
      {
        "question": "What's the follower/following distribution — many celebrities?",
        "why": "Celebrity with 30M followers breaks fan-out on write — drives hybrid threshold."
      },
      {
        "question": "Read:write ratio and acceptable feed staleness?",
        "why": "100:1 reads typical; 30s staleness allows async fan-out and cache."
      },
      {
        "question": "Post types — text only or media-heavy?",
        "why": "Media changes CDN, fan-out payload size, and pre-compute vs pointer in timeline."
      }
    ],
    "inScope": [
      "Post creation and fan-out to followers",
      "Home timeline read API with pagination",
      "Celebrity / high-fanout handling",
      "Basic ranking layer hook",
      "Follow graph integration"
    ],
    "outOfScope": [
      "Full ML ranking model training",
      "Stories/ephemeral content",
      "Comment thread ranking"
    ],
    "assumptions": [
      "500M DAU, 100M posts/day, avg 200 followers, 0.1% users have >1M followers",
      "Feed read 100× post write QPS",
      "Timeline page size 20 posts, cursor pagination"
    ]
  },
  "probes": [
    {
      "question": "Fan-out on write vs read vs hybrid — explain with numbers.",
      "answer": "Fan-out on write: on post, push post_id into each follower's Redis ZSET timeline — read is O(1) fetch. Cost: celebrity with 30M followers = 30M writes per post (minutes, hot keys). Fan-out on read: store post only; on read merge posts from followees (300 queries for 300 followings) — write cheap, read expensive. Hybrid: fan-out write if followers < 10K; else store in celebrity post list, merge at read for followers of celebrities. Twitter ~2009 threshold ~1M. Math: 500M posts/day × 200 avg fan-out = 100B timeline writes/day — need async Kafka fan-out workers.",
      "level": "senior"
    },
    {
      "question": "Celebrity problem — Bieber posts, what happens?",
      "answer": "Skip fan-out on write for user_id with follower_count > T (e.g., 10K). Post goes to celebrity_posts:user_id ZSET. Followers' home feeds merge: (1) precomputed timeline from Redis for normal followees + (2) at read time fetch recent from celebrity list for followees over threshold. Cache celebrity recent posts in CDN-like edge cache. Fan-out workers shard by follower_id ranges to parallelize normal users.",
      "level": "staff"
    },
    {
      "question": "Redis timeline structure and pagination?",
      "answer": "Per user timeline: ZSET key feed:{user_id}, score = post_timestamp_ms (or Snowflake id), member = post_id. ZREVRANGE feed:123 0 19 for page 1. Cursor: last_score:last_post_id composite to avoid duplicates on tie. Cap timeline length (e.g., 1000 entries) — trim oldest. Post metadata in separate post:{id} hash or Cassandra — timeline stores pointers only.",
      "level": "senior"
    },
    {
      "question": "Where does feed ranking fit?",
      "answer": "Two-phase: (1) candidate generation — fetch 500 recent from timeline + celebrity merge; (2) ranking service scores by engagement model features (precomputed in feature store, refreshed hourly). Ranked feed adds 50–100ms — run async prefetch on app open. Chronological mode skips ranker. Staff: separate training pipeline; serving path must degrade to chronological if ranker timeout.",
      "level": "staff"
    },
    {
      "question": "User with 5 followers and follows 2 people — optimize?",
      "answer": "Pull model (fan-out on read): only 2 followees to fetch — cheaper than maintaining empty timeline ZSET. Detect low-out-degree users at follow time, flag account as pull-only. Saves Redis memory and fan-out write load for inactive graphs.",
      "level": "senior"
    },
    {
      "question": "Post deleted — how do timelines stay consistent?",
      "answer": "Delete post record → publish delete event → fan-out workers remove post_id from timelines (expensive for viral post already in millions of feeds). Optimization: tombstone in post hash, read path filters deleted; async scrub from ZSETs. Celebrity delete still needs cache bust on celebrity list.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Fan-out on read (SQL)",
      "description": "SELECT posts FROM follows JOIN posts ORDER BY time. Works for prototype; read DB melts at scale.",
      "components": [
        "PostgreSQL",
        "Normalized schema"
      ],
      "trigger": "p99 read > 500ms with 300+ followings average"
    },
    {
      "phase": "Phase 2 — Fan-out on write + Redis",
      "description": "Kafka post.created → fan-out workers → ZADD to follower feeds. Cassandra for posts. Hybrid threshold for celebrities.",
      "components": [
        "Kafka",
        "Fan-out workers",
        "Redis ZSET",
        "Cassandra",
        "Hybrid threshold"
      ],
      "trigger": "Ranking and ads need richer candidate pool than chronological ZSET"
    },
    {
      "phase": "Phase 3 — Ranked + multi-region",
      "description": "Ranking service, feature store (Redis/Velox), geo-replicated timelines with user home region. Automatic celebrity flag from follower count stream.",
      "components": [
        "Ranker",
        "Feature store",
        "Regional Redis",
        "Celebrity cache"
      ],
      "trigger": "Cross-region followers require timeline replication or read-time merge latency"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Feed read p99 latency",
        "target": "< 200ms",
        "rationale": "Includes merge + optional rank; chronological < 100ms"
      },
      {
        "metric": "Feed freshness",
        "target": "p95 < 5s",
        "rationale": "Async fan-out lag acceptable for social, not for breaking news tier"
      },
      {
        "metric": "Fan-out job success",
        "target": "99.9% within 30s",
        "rationale": "Backlog indicates Kafka/worker issues"
      },
      {
        "metric": "Timeline availability",
        "target": "99.95%",
        "rationale": "Degrade to following list + pull on Redis failure"
      }
    ],
    "incidents": [
      {
        "scenario": "Fan-out Kafka lag 2 hours after viral post storm",
        "detection": "Consumer lag metric, users report stale feeds",
        "mitigation": "Scale fan-out consumers; temporarily extend hybrid threshold (more pull); prioritize active users in queue; shed inactive user fan-out"
      },
      {
        "scenario": "Redis memory exhaustion on timeline cluster",
        "detection": "evicted_keys > 0, OOM, elevated feed miss rate",
        "mitigation": "Aggressive ZSET trim (500 entries); move cold users to pull model; shard timelines by user_id hash; add nodes"
      },
      {
        "scenario": "Ranking service returns empty — blank feed",
        "detection": "Error rate spike, fallback not triggered",
        "mitigation": "Circuit breaker to chronological ZSET only; feature flag disable ranker; postmortem on candidate size zero bug"
      }
    ],
    "costDrivers": [
      "Redis RAM: 1000 post_ids × 8 bytes × 300M active users with materialized feeds (hybrid reduces this)",
      "Fan-out Kafka write amplification: posts × average fan-out — largest cost center",
      "Ranking inference CPU if real-time features — often bigger than storage"
    ],
    "multiRegion": "User timeline homed in signup region; celebrity posts replicated globally (small set). Cross-region follower: merge local timeline + fetch celebrity cache from global layer. Accept 1–2s extra latency for cross-region celebrity merge vs full timeline replication everywhere."
  }
} as any,
  title: "Design a News Feed System (Facebook / Instagram)",
  order: 6,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <div className="p-4 rounded-xl border border-line bg-panel mb-4">
            <p className="text-sm">
              <strong>Essential article</strong> for fan-out / feed design. Twitter-specific variant:{" "}
              <strong>#08 Twitter Timeline</strong> (280-char tweets, retweet mechanics, list feeds).
            </p>
          </div>
        <ul>
          <li>User can create a post (text, image, video, link)</li>
          <li>User can follow/unfollow other users (or friend them)</li>
          <li>News feed displays posts from followed users/friends, ranked by relevance</li>
          <li>Feed supports infinite scroll / pagination</li>
          <li>Real-time or near-real-time feed updates when a followed user posts</li>
          <li>Support reactions (like, love, etc.) and comments on posts</li>
          <li>Support re-sharing / reposting</li>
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
          <p>Ask whether you're building a pull feed, push feed, or hybrid. Confirm posting, timeline read, follow graph, and ranking as the top features.</p>
          <ul>
          <li><strong>Low Latency</strong>: Feed loads in &lt; 200 ms (p99)</li>
          <li><strong>High Availability</strong>: 99.99% uptime</li>
          <li><strong>Scalability</strong>: 500M+ DAU, each with a personalized feed</li>
          <li><strong>Eventual Consistency</strong>: It's OK if a new post appears in followers' feeds within a few seconds</li>
          <li><strong>Read-Heavy</strong>: Read:Write ratio ~1000:1 (users read feed far more than they post)</li>
          <li><strong>Ranking</strong>: Feed should be ranked (not purely chronological) for engagement</li>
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
        <p>Fan-out math is the key insight here — it tells you whether push, pull, or hybrid fan-out fits your scale.</p>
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
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: ask push vs pull fan-out before drawing boxes — celebrity followers change everything.</p>
          </div>
          <p>
            We&apos;ll start at post creation, fan out to follower feeds (or defer to read time), and serve the home timeline from a precomputed or merged view.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <h3>The Two Approaches: Fan-Out on Write vs. Fan-Out on Read</h3>
          <h4>Fan-Out on Write (Push Model)</h4>
          <ul>
            <li><strong>How</strong>: When a user creates a post, immediately write the post ID to every follower's feed cache</li>
            <li><strong>Pros</strong>: Feed reads are fast (pre-computed), O(1) read</li>
            <li><strong>Cons</strong>: Expensive for users with millions of followers (celebrity problem). Wastes writes for inactive users</li>
            <li><strong>Best for</strong>: Normal users with &lt; 10K followers</li>
          </ul>
          <h4>Fan-Out on Read (Pull Model)</h4>
          <ul>
            <li><strong>How</strong>: When a user requests their feed, fetch latest posts from all followed users at query time</li>
            <li><strong>Pros</strong>: No wasted writes, handles celebrities naturally</li>
            <li><strong>Cons</strong>: Slow feed reads (must query many users' post timelines and merge)</li>
            <li><strong>Best for</strong>: Celebrity accounts</li>
          </ul>
          <h4>Hybrid Approach ⭐ (Recommended)</h4>
          <ul>
            <li><strong>Normal users (&lt; 10K followers)</strong>: Fan-out on write → push post ID to followers' feed caches</li>
            <li><strong>Celebrities (&gt; 10K followers)</strong>: Fan-out on read → when a user opens their feed, fetch celebrity posts on-the-fly and merge with pre-computed feed</li>
            <li><strong>Classification</strong>: A background job periodically classifies users as "normal" or "celebrity" based on follower count</li>
          </ul>
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            Fan-out strategy is the heart of this design. We&apos;ll cover the write path, feed storage, and ranking separately.
          </p>
          <p>
            The feed pipeline spans post creation, fan-out to follower caches, and feed assembly on read.
            Celebrity accounts with millions of followers break naive fan-out on write, so the hybrid model
            below is where most of the engineering depth lives.
          </p>
          <section>
            <p>We&apos;ll walk through Post Service next on the diagram.</p>
            <h3>Post Service</h3>
            <ul>
              <li>Handles post creation (text, media references, privacy settings)</li>
              <li>Stores posts in Posts DB (MySQL sharded by user_id)</li>
              <li>Uploads media to Object Store (S3) via CDN</li>
              <li>Publishes <code>new-posts</code> event to Kafka</li>
            </ul>
          </section>

          <section>
            <p>We&apos;ll walk through Fan-Out Service next on the diagram.</p>
            <h3>Fan-Out Service</h3>
            <ul>
              <li>Consumes <code>new-posts</code> events from Kafka</li>
              <li>For each new post:
                <ol>
                  <li>Fetch the poster's follower list from Social Graph Service</li>
                  <li>If poster is "normal" user → push post_id to each follower's feed in Redis</li>
                  <li>If poster is "celebrity" → skip fan-out (will be fetched on read)</li>
                </ol>
              </li>
              <li><strong>Scaling</strong>: Kafka consumer group with many workers; each worker handles fan-out for assigned partitions</li>
              <li><strong>Backpressure</strong>: At ~230K fan-out writes/sec average (100M posts/day × 200 followers), workers must shed load before Redis saturates — monitor consumer lag; when lag &gt; 5 min, pause low-priority accounts, batch ZADD in pipelines of 100, and shed inactive followers (no login in 30 days). A viral celebrity post skipped at write time avoids a 30M-write storm entirely.</li>
              <li><strong>Rate</strong>: For a post by a user with 200 followers, fan-out is 200 Redis writes: trivial. For 10K followers, still manageable at async pace (~10K writes over 2–5 seconds per worker shard)</li>
            </ul>
          </section>

          <section>
            <p>The follow graph drives fan-out scope.</p>
            <h3>Social Graph Service</h3>
            <ul>
              <li>Stores follower/following relationships</li>
              <li><strong>Storage</strong>: Adjacency list in Redis (for fast lookups) backed by MySQL/Cassandra
                <ul>
                  <li><code>following:{'\u007b'}user_id{'\u007d'}</code> → SET of user_ids</li>
                  <li><code>followers:{'\u007b'}user_id{'\u007d'}</code> → SET of user_ids</li>
                </ul>
              </li>
              <li>For large followers lists (celebrity): paginated retrieval from Cassandra</li>
            </ul>
          </section>

          <section>
            <p>We&apos;ll walk through Feed Service next on the diagram.</p>
            <h3>Feed Service</h3>
            <ul>
              <li>Handles feed read requests</li>
              <li><strong>Flow</strong>:
                <ol>
                  <li>Fetch pre-computed feed from Redis (list of post_ids)</li>
                  <li>Fetch celebrity posts separately (pull model) and merge</li>
                  <li>Pass merged list to Ranking Service</li>
                  <li>Fetch full post objects for top N ranked posts from Post DB/Cache</li>
                  <li>Return enriched feed to client</li>
                </ol>
              </li>
            </ul>
          </section>

          <section>
            <p>The read API serves pre-computed boards — no computation on the hot path.</p>
            <h3>Ranking Service</h3>
            <ul>
              <li><strong>Input</strong>: List of candidate post_ids with features</li>
              <li><strong>ML Model Features</strong>: Affinity with poster, post age, post type (photo vs. text), engagement signals (likes, comments), user's past interactions</li>
              <li><strong>Output</strong>: Ranked list of post_ids</li>
              <li><strong>Implementation</strong>: Lightweight inference service (TensorFlow Serving / ONNX Runtime)</li>
              <li><strong>Fallback</strong>: If ranking service is down, return reverse-chronological feed</li>
            </ul>
          </section>

          <section>
            <p>Pre-computed rankings live here so reads never sort at query time.</p>
            <h3>Feed Cache (Redis)</h3>
            <ul>
              <li><strong>Data Structure</strong>: Sorted Set per user → <code>feed:{'\u007b'}user_id{'\u007d'}</code> with score = timestamp</li>
              <li><strong>Max size</strong>: Keep latest 500 post_ids per user (~500 × 16 bytes = 8 KB per user)</li>
              <li><strong>Eviction</strong>: When list exceeds 500, remove oldest entries</li>
              <li><strong>Read</strong>: <code>ZREVRANGEBYSCORE feed:{'\u007b'}user_id{'\u007d'} +inf -inf LIMIT 0 20</code> → latest 20 posts</li>
            </ul>
          </section>
          <section>
            <p>The event bus decouples producers from consumers and buffers traffic spikes.</p>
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
          <p>Timeline and post APIs are what you&apos;ll sketch on the board. Keep pagination cursor-based.</p>
          <section>
            <h3>Create Post</h3>
            <CodeBlock language="http" code={createPostExample} />
          </section>
          <section>
            <h3>Get News Feed</h3>
            <CodeBlock language="http" code={getFeedExample} />
          </section>
          <section>
            <h3>Follow/Unfollow</h3>
            <CodeBlock language="http" code={`POST /api/v1/users/{user_id}/follow
DELETE /api/v1/users/{user_id}/follow`} />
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
          <p>Feed tables vs post tables vs follow graph — three access patterns, three storage choices.</p>
          <section>
            <h3>MySQL (Sharded by user_id): Posts</h3>
            <CodeBlock language="sql" code={postsSchema} />
          </section>
          <section>
            <h3>Cassandra: User Timeline (author's own posts)</h3>
            <CodeBlock language="sql" code={userTimelineSchema} />
          </section>
          <section>
            <h3>Redis: Pre-computed Feed</h3>
            <CodeBlock language="text" code={`Key:    feed:{user_id}
Type:   Sorted Set
Members: post_id (as string)
Scores:  timestamp (epoch ms)
Max:     500 entries (ZREMRANGEBYRANK to trim)`} />
          </section>
          <section>
            <h3>Redis / Cassandra: Social Graph</h3>
            <CodeBlock language="text" code={`Redis:
  Key: following:{user_id}  → SET of followed user_ids
  Key: followers:{user_id}  → SET of follower user_ids

Cassandra (backup/overflow):`} />
            <CodeBlock language="sql" code={followersSchema} />
          </section>
          <section>
            <h3>Kafka Topic: <code>new-posts</code></h3>
            <CodeBlock language="json" code={kafkaSchema} />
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
          <p>Hot users, stale feeds, and partial fan-out failures are the scenarios to address.</p>
          <h3>General</h3>
          <ContentTable
            headers={["Technique", "Application"]}
            rows={[
              { technique: "Kafka durability", application: "Post events never lost (RF=3)" },
              { technique: "Redis persistence", application: "RDB snapshots + AOF; Redis Cluster for HA" },
              { technique: "DB replication", application: "MySQL read replicas, Cassandra RF=3" },
              { technique: "Cache-aside fallback", application: "If Redis feed is empty, reconstruct from Cassandra" },
            ]}
          />

          <h3>Problem-Specific</h3>

          <section>
            <h4>1. Celebrity Fan-Out Storm</h4>
            <ul>
              <li>A celebrity with 50M followers posts → 50M writes would take minutes</li>
              <li><strong>Solution</strong>: Hybrid model: celebrities use fan-out on read, not write. No storm</li>
            </ul>
          </section>

          <section>
            <h4>2. Feed Cache Miss (New User or Cold Start)</h4>
            <ul>
              <li>A user who hasn't opened the app in months has an empty feed cache</li>
              <li><strong>Solution</strong>: Fall back to fan-out on read: fetch last 500 posts from all followed users' timelines, merge, rank, cache the result</li>
            </ul>
          </section>

          <section>
            <h4>3. Stale Feed after Unfollow</h4>
            <ul>
              <li>User unfollows someone but their posts are still in the feed cache</li>
              <li><strong>Solution</strong>: Lazy deletion: when feed is fetched, filter out posts from unfollowed users. Periodically rebuild feed cache in background</li>
            </ul>
          </section>

          <section>
            <h4>4. Post Deletion</h4>
            <ul>
              <li>Author deletes a post, but it's in millions of feed caches</li>
              <li><strong>Solution</strong>: Don't remove from feed caches (too expensive). When feed is served, check post validity. If deleted, skip it. Eventually, old posts age out of the feed cache</li>
            </ul>
          </section>

          <section>
            <h4>5. Ranking Service Failure</h4>
            <ul>
              <li><strong>Solution</strong>: Graceful degradation: serve reverse-chronological feed (no ranking). User still gets a feed, just less personalized</li>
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
          <p>Ranking signals, read receipts, and feed deduplication are good stretch topics.</p>
          <section>
            <h3>Cursor-Based Pagination</h3>
            <ul>
              <li>Don't use <code>OFFSET</code> (performance degrades with depth)</li>
              <li>Use cursor = last post's timestamp: <code>WHERE created_at &lt; cursor ORDER BY created_at DESC LIMIT 20</code></li>
              <li>For ranked feeds: cursor = <code>{'\u007b'}score{'\u007d'}_{'{'}post_id{'}'}</code> to handle ties</li>
            </ul>
          </section>

          <section>
            <h3>Content Moderation</h3>
            <ul>
              <li>Before publishing a post, run through a content moderation pipeline (text: ML classifier, images: NSFW detection)</li>
              <li>Async: post is published immediately, moderation runs in background. If flagged → hide post</li>
            </ul>
          </section>

          <section>
            <h3>Push Notifications for Feed</h3>
            <ul>
              <li>When a close friend posts, send a push notification</li>
              <li>Don't notify for every post: use a "close friends" heuristic based on interaction frequency</li>
            </ul>
          </section>

          <section>
            <h3>Feed Freshness</h3>
            <ul>
              <li>Use a WebSocket or SSE (Server-Sent Events) to push "new posts available" indicator to the client</li>
              <li>Client can then pull the latest feed</li>
            </ul>
          </section>

          <section>
            <h3>Related problems</h3>
            <p>
              This article covers the generic fan-out-on-write/read hybrid. <strong>#08 Twitter Timeline</strong> applies
              the same pattern with retweet dedup, list feeds, ranked merge, and quote-tweet mechanics — read both to
              see how a product-specific variant extends the base design.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>the fan-out decision (5 min)</li>
                <li>Introduce the hybrid model for celebrity accounts:… (6 min)</li>
                <li>Apply Caching Patterns to store precomputed feed… (5 min)</li>
                <li>Insist on cursor-based pagination over OFFSET (5 min)</li>
                <li>ranking requirements upfront: pure chronological vs… (4 min)</li>
              </ul>
            </li>
              <li>Lead with the fan-out decision — push (write on post) vs pull (read on request) — because it drives every downstream choice in this problem.</li>
              <li>Introduce the hybrid model for celebrity accounts: fan-out on write for normal users, fan-out on read for users with millions of followers.</li>
              <li>Apply Caching Patterns to store precomputed feed timelines in Redis sorted sets keyed by <code>user_id</code>.</li>
              <li>Insist on cursor-based pagination over <code>OFFSET</code> — interviewers expect you to know why deep pagination degrades.</li>
              <li>Clarify ranking requirements upfront: pure chronological vs engagement-weighted; ranking adds a scoring pipeline on top of fan-out.</li>
              <li>Partition feeds and social graph edges using Sharding and Partitioning by <code>user_id</code> to keep hot users isolated.</li>
              <li>Use Back-of-the-Envelope Estimation on write amplification: a celebrity post × 50M followers = 50M cache writes — quantify before committing to push-only.</li>
              <li>Common pitfall: fan-out on write for every user without a celebrity threshold, causing write storms that stall the posting path.</li>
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
          <p>Push vs pull fan-out is the main trade-off. State your hybrid approach and when you'd switch strategies.</p>
          <section>
            <h3>The Fan-Out Decision: The Most Important Architectural Choice</h3>
            <CodeBlock language="text" code={`Fan-Out on Write (Push):
  Post Event → for each follower → write post_id to their feed cache

  Cost per post = O(followers_count) WRITES
  Cost per feed read = O(1) READ (pre-computed)

  ✓ Read is instant (pre-computed feed)
  ✓ Simple read path
  ✗ Write amplification (celebrity with 50M followers → 50M writes)
  ✗ Wasteful for inactive users (compute feeds they never read)
  ✗ Latency for the post to appear in ALL followers' feeds

Fan-Out on Read (Pull):
  Feed Request → fetch latest posts from each followed user → merge & rank

  Cost per post = O(1) WRITE (just store the post)
  Cost per feed read = O(following_count) READS + MERGE

  ✓ No write amplification
  ✓ No wasted work for inactive users
  ✗ Slow reads (must query N users' timelines and merge)
  ✗ Latency spikes if user follows many accounts

Hybrid (Facebook/Twitter actual approach) →:
  - For 99.9% of users (< 10K followers): Fan-out on Write
  - For 0.1% celebrities (> 10K followers): Fan-out on Read

  Why 10K threshold?
    10K × 500M posts/day × 0.2 posts/user = 1B fan-out writes/day (manageable)
    50M × 500M posts/day × 0.001 posts/celebrity = impossible fan-out

  On feed read:
    1. Read pre-computed feed from Redis (fan-out-on-write part)
    2. Fetch latest posts from followed celebrities (fan-out-on-read part)
    3. Merge + rank → return`} />
          </section>

          <section>
            <h3>Why Redis Sorted Set for Feed Cache (Not a List)?</h3>
            <CodeBlock language="text" code={`Option 1: Redis LIST (LPUSH + LRANGE)
  ✓ Simple append
  ✗ No dedup — if fan-out retries, duplicates appear
  ✗ Cannot efficiently remove a specific post (deletion/moderation)
  ✓ No scoring for ranked feeds

Option 2: Redis SORTED SET (ZADD + ZREVRANGE):
  ✓ Natural ordering by score (timestamp or ranking score)
  ✓ Dedup built-in (same post_id is a single member)
  ✓ Efficient removal: ZREM post_id
  ✓ Efficient trimming: ZREMRANGEBYRANK to keep top 500
  ✓ Range queries: ZREVRANGEBYSCORE for cursor-based pagination
  ✗ Slightly more memory than LIST (~2× per entry due to skip list structure)

Decision: SORTED SET. The memory overhead is negligible compared to the operational
benefits (dedup, deletion, ranking). At 500 entries × 8 bytes per member ≈ 4 KB per
user feed — trivial.`} />
          </section>

          <section>
            <h3>Why MySQL for Posts, Cassandra for Timeline, Redis for Feed?</h3>
            <ContentTable
              headers={["Data", "Access Pattern", "Best DB", "Why"]}
              rows={[
                { data: "Posts (content)", pattern: "Write once, read by ID, update", db: "MySQL (sharded)", why: "Relational (post → user, post → media), ACID for edits/deletes, familiar query patterns" },
                { data: "User Timeline (author's posts)", pattern: "Append, read by user_id sorted by time", db: "Cassandra", why: "Time-series write pattern, partition by user_id, high write throughput, no joins needed" },
                { data: "Home Feed (pre-computed)", pattern: "Write many (fan-out), read by user_id", db: "Redis", why: "In-memory for instant reads, sorted set for ranking, TTL for auto-cleanup" },
                { data: "Social Graph", pattern: "Read heavy, set operations", db: "Redis + Cassandra", why: "Redis for fast lookups during fan-out, Cassandra for durability" },
              ]}
            />
            <p><strong>Why not just use one DB for everything?</strong></p>
            <ul>
              <li>MySQL can't handle 100B fan-out writes/day (write bottleneck)</li>
              <li>Cassandra can't serve ranked feeds in &lt; 200ms (no in-memory sorted access)</li>
              <li>Redis can't store 10B posts durably (volatile, expensive at that scale)</li>
              <li><strong>Polyglot persistence</strong>: each DB for what it does best</li>
            </ul>
          </section>

          <section>
            <h3>Ranking Model: Chronological vs ML-Ranked</h3>
            <CodeBlock language="text" code={`Chronological (Twitter's original approach):
  ✓ Simple, deterministic, transparent to users
  ✓ No cold-start problem
  ✗ Noisy — high-volume posters dominate
  ✗ Important posts from close friends get buried
  ✗ Lower engagement (users miss relevant content)

ML-Ranked (Facebook/Instagram approach) ⭐:
  ✓ Higher engagement (shows content you care about)
  ✓ Handles information overload
  ✗ "Filter bubble" — may limit exposure to diverse content
  ✗ Complex to build and maintain
  ✗ Users sometimes complain about non-chronological order

Ranking Features:
  - Affinity: How often you interact with this user (likes, comments, messages)
  - Post age: Newer posts scored higher (time decay)
  - Content type: Does this user prefer photos over text?
  - Engagement velocity: How fast is this post getting likes/comments?
  - Author engagement: Does the author post high-quality content?
  - User feedback signals: Did user hide similar posts before?

Model Architecture:
  - Candidate generation: ~1000 posts from followed users
  - Scoring: Lightweight model (logistic regression or small neural net) scores each
  - Re-ranking: Apply diversity rules (don't show 5 posts from same user in a row)
  - Returns top ~50 scored posts for initial feed load`} />
          </section>

          <section>
            <h3>The Delete Propagation Problem (Why "Lazy Delete" is Necessary)</h3>
            <CodeBlock language="text" code={`Scenario: User deletes a post. That post_id exists in 200K followers' feed caches.

Option 1: Eager Delete (remove from all caches immediately)
  → 200K Redis ZREM operations
  → Takes minutes to propagate
  → If Kafka is backed up, caches are inconsistent for hours
  → Cost: O(followers) per delete

Option 2: Lazy Delete (check validity at read time) ⭐
  → Post marked as deleted in Posts DB (instant, O(1))
  → When feed is served, batch-lookup all post_ids → filter out deleted ones
  → Deleted post_id eventually ages out of feed caches (ZREMRANGEBYRANK keeps only 500)
  → Cost: O(1) per delete + small overhead per feed read
  → Trade-off: Deleted post might appear briefly for some users (< 1 second if using cache-aside)

Production approach: Lazy delete + async background cleanup
  → Publish "post-deleted" event to Kafka
  → Background consumer eventually removes from affected feeds (best-effort)
  → Feed serving always double-checks post validity as safety net`} />
          </section>
        </div>
      ),
    },
  ],
};
