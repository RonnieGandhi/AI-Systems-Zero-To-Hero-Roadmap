import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "DAU", calculation: "Given (product assumption)", value: "50M" },
  { metric: "Posts / day", calculation: "50M DAU × 0.1", value: "5M" },
  { metric: "Comments / day", calculation: "50M DAU × 1", value: "50M" },
  { metric: "Votes / day", calculation: "50M DAU × 10", value: "500M" },
  { metric: "Votes / sec", calculation: "500M ÷ 86400", value: "~6,000 (peak 30K)" },
  { metric: "Avg post size", calculation: "Given (typical workload assumption)", value: "2 KB" },
  { metric: "Avg comment size", calculation: "Given (typical workload assumption)", value: "500 bytes" },
  { metric: "Storage / day", calculation: "(5M × 2KB) + (50M × 500B)", value: "35 GB" },
  { metric: "Hot post cache", calculation: "100K posts × 10 KB", value: "1 GB" },
];

const hotScoreFn = `import math
from datetime import datetime

def hot_score(ups, downs, created_at):
    score = ups - downs
    order = math.log10(max(abs(score), 1))
    sign = 1 if score > 0 else -1 if score < 0 else 0

    # Epoch: Dec 8, 2005 (Reddit's birthday)
    epoch = datetime(2005, 12, 8, 7, 46, 43)
    seconds = (created_at - epoch).total_seconds()

    return round(sign * order + seconds / 45000, 7)`;

const wilsonScoreFn = `import math

def wilson_score(ups, downs, confidence=0.95):
    n = ups + downs
    if n == 0:
        return 0
    z = 1.96  # 95% confidence
    p = ups / n

    return (p + z*z/(2*n) - z * math.sqrt((p*(1-p) + z*z/(4*n)) / n)) / (1 + z*z/n)`;

const controversialScoreFn = `def controversial_score(ups, downs):
    if ups <= 0 or downs <= 0:
        return 0
    magnitude = ups + downs
    balance = min(ups, downs) / max(ups, downs)
    return magnitude * balance`;

const createPostExample = `POST /api/v1/subreddits/{subreddit_name}/posts
{
  "title": "System Design Tips",
  "content": "Here are my top tips...",
  "type": "text",
  "flair": "Discussion"
}`;

const getPostExample = `GET /api/v1/posts/{post_id}?sort=best&depth=5&limit=200
Response:
{
  "post": { ... },
  "comments": [
    {
      "comment_id": "...",
      "content": "Great post!",
      "score": 150,
      "depth": 0,
      "replies": [
        {
          "comment_id": "...",
          "content": "Agreed!",
          "score": 42,
          "depth": 1,
          "replies": [...]
        }
      ]
    }
  ],
  "has_more_comments": true
}`;

const voteExample = `POST /api/v1/vote
{
  "entity_type": "post",
  "entity_id": "post-uuid",
  "direction": 1    // 1 = upvote, -1 = downvote, 0 = remove vote
}`;

const getSubFeedExample = `GET /api/v1/subreddits/{name}/posts?sort=hot&cursor=...&limit=25`;

const addCommentExample = `POST /api/v1/posts/{post_id}/comments
{
  "parent_comment_id": "comment-uuid",  // null for top-level
  "content": "This is a great point!"
}`;

const postsSchema = `CREATE TABLE posts (
    post_id         BIGINT PRIMARY KEY,
    subreddit_id    INT NOT NULL,
    user_id         BIGINT NOT NULL,
    title           VARCHAR(300),
    content         TEXT,
    url             TEXT,
    media_url       TEXT,
    post_type       ENUM('text', 'link', 'image', 'video'),
    score           INT DEFAULT 0,
    upvotes         INT DEFAULT 0,
    downvotes       INT DEFAULT 0,
    comment_count   INT DEFAULT 0,
    hot_score       FLOAT,
    is_locked       BOOLEAN DEFAULT FALSE,
    is_removed      BOOLEAN DEFAULT FALSE,
    created_at      TIMESTAMP,
    INDEX idx_subreddit_hot (subreddit_id, hot_score DESC),
    INDEX idx_subreddit_new (subreddit_id, created_at DESC),
    INDEX idx_subreddit_top (subreddit_id, score DESC)
);`;

const commentsSchema = `CREATE TABLE comments (
    comment_id      BIGINT PRIMARY KEY,
    post_id         BIGINT NOT NULL,
    user_id         BIGINT NOT NULL,
    parent_id       BIGINT,                    -- null for top-level
    path            VARCHAR(1024),             -- "001.003.007.015"
    depth           SMALLINT,
    content         TEXT,
    score           INT DEFAULT 0,
    upvotes         INT DEFAULT 0,
    downvotes       INT DEFAULT 0,
    is_removed      BOOLEAN DEFAULT FALSE,
    created_at      TIMESTAMP,
    INDEX idx_post_path (post_id, path),
    INDEX idx_post_score (post_id, depth, score DESC)
);`;

const commentQueryExample = `-- Get all top-level comments sorted by "best"
SELECT * FROM comments
WHERE post_id = ? AND depth = 0
ORDER BY wilson_score DESC LIMIT 25;

-- Get all replies to a comment
SELECT * FROM comments
WHERE post_id = ? AND path LIKE '001.003.%'
ORDER BY path;`;



const kafkaEventDesign = `Topics (each with dedicated consumer groups):
  post-events       — new post, edit, soft-delete
  comment-events    — new comment, edit, delete
  vote-events       — upvote, downvote, remove vote

vote-events:
  Partitions: 128
  Partition key: entity_id (post_id or comment_id — keeps per-entity vote ordering)
  Retention: 7 days
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer (enable.idempotence=true)
  Event: { event_id, user_id, entity_type, entity_id, direction: 1|-1|0, timestamp }

Consumer groups:
  1. vote-db-writer   — persist vote to PostgreSQL (source of truth)
  2. vote-counter     — INCR/DECR Redis score:post:{id} and uv:{user}:{post}
  3. ranking-worker   — recompute hot/top/controversial → update Redis feed ZSETs
  4. moderation       — spam ML, toxicity classifier, report queue

Sync path (vote API): Redis dedup check → publish vote-events → return 200 (< 50ms)
Async path: DB write, counter update, feed re-ranking — never block the vote tap
DLQ: vote-events-dlq after 3 retries; alert when ranking-worker lag > 60s`;

const commonApiErrors = buildApiErrors(["search"], []);
export const content: ProblemContent = {
  slug: "10-reddit-discussion-forum",
      stars: 4,
  category: "social",
  difficulty: "medium",
  companies: ["Reddit","Meta","Google","Pinterest"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["06-sql-vs-nosql","12-caching-patterns-and-invalidation","09-sharding-and-partitioning","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "10-reddit-discussion-forum",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Anchor on materialized-path comment trees, async vote pipeline (Redis + Kafka), and subreddit-scoped feed caches. State 50M DAU, 500M votes/day (~6K/sec, 30K peak), and why you never UPDATE a post row on every upvote.",
    "arch50": "Add hot/best/controversial ranking math, lazy comment loading for 10K+ threads, and home feed merge from subscribed subreddits. Tie the Ranking Worker in the diagram to Redis sorted sets per subreddit.",
    "arch75": "Staff: vote manipulation defenses, subreddit sharding by subreddit_id, and what happens when an r/AskReddit post hits 50K comments in an hour."
  },
  "preamble": {
    "prompt": "Design a threaded discussion forum like Reddit — subreddits, nested comments, voting, and ranked feeds.",
    "clarifyingQuestions": [
      {
        "question": "How deep can comment threads go, and do we load the full tree or lazy-load branches?",
        "why": "A viral post with 10K+ comments cannot return in one query. Materialized path plus cursor pagination is the default answer; adjacency-list recursive CTEs fall apart here."
      },
      {
        "question": "Which ranking modes matter most — hot, best, controversial, or all three with different formulas?",
        "why": "Hot uses time-decayed log score on posts; best uses Wilson confidence on comments. Each mode needs its own Redis ZSET key and async recomputation path."
      },
      {
        "question": "How stale can vote counts and karma be before users notice?",
        "why": "500M votes/day (~6K/sec, 30K peak) cannot hit PostgreSQL synchronously. Eventual consistency on counts is acceptable; double-voting is not."
      },
      {
        "question": "What scale are we designing for — DAU, posts, comments, and vote volume?",
        "why": "Anchors the math: 50M DAU, 5M posts/day, 50M comments/day, 500M votes/day. Storage grows at 35 GB/day before indexing overhead."
      }
    ],
    "inScope": [
      "Nested comment trees (materialized path)",
      "Hot/best/controversial ranking",
      "Subreddit isolation and ranked feeds",
      "Async vote aggregation (Redis + Kafka)",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Full ML ranking model training pipeline",
      "Direct messaging / chat (#07)",
      "Ad insertion and monetization"
    ],
    "assumptions": [
      "50M DAU, 100:1 read-to-write ratio on feeds and posts",
      "Vote counts and karma may lag by a few seconds; one vote per user per entity is enforced",
      "Subreddit feeds pre-computed in Redis; home feed merges subscribed subs"
    ]
  },
  "probes": [
    {
      "question": "How would you model nested comment trees — materialized path vs adjacency list vs closure table?",
      "answer": "Use materialized path owned by Comment Service. Each row stores path like 001.003.007 where depth is encoded in the string; fetching top-level comments is WHERE post_id = ? AND depth = 0 ORDER BY wilson_score DESC LIMIT 200, and expanding a branch is WHERE path LIKE '001.003.%'. Adjacency list with recursive CTEs works for shallow threads but degrades on 10K-comment posts. Closure table gives flexible ancestor queries but costs O(depth) inserts per reply — painful at 50M comments/day. At 500 bytes per comment, daily comment storage alone is ~25 GB; path prefix indexes on (post_id, path) keep subtree reads to a single query.",
      "level": "senior"
    },
    {
      "question": "How would you implement hot, best, and controversial ranking?",
      "answer": "Ranking Worker consumes vote-events from Kafka and updates Redis sorted sets per subreddit and sort mode. Hot posts: log10(ups - downs) + sign × seconds_since_epoch / 45000 — recomputed every 5 minutes and on vote bursts for posts in the top 100K hot cache (1 GB). Best comments: Wilson lower bound so a 100-upvote/20-downvote comment outranks 5-upvote/0-downvote. Controversial: magnitude × balance when both ups and downs are nonzero. A naive raw-score sort lets a 2010 post with 100K upvotes dominate today's content. First alert: ranking_worker_lag_seconds when Kafka consumer falls behind vote peak of 30K/sec.",
      "level": "senior"
    },
    {
      "question": "How do you isolate subreddits while still building a home feed?",
      "answer": "Partition data by subreddit_id: posts and comments shard on subreddit_id, and each subreddit gets its own Redis keys (feed:sub:{id}:hot, :new, :top). Subreddit Service owns membership in user_subreddits; Feed Service merges the top N posts from each subscribed subreddit into feed:home:{user_id} every 5 minutes (TTL 300s). Cross-posting creates a new post row with crosspost_parent_id — votes stay independent per subreddit. A single global posts table without subreddit partitioning creates hot spots when r/all or a default subreddit absorbs all writes. At 5M posts/day across thousands of subs, per-subreddit indexes keep feed rebuild scoped.",
      "level": "senior"
    },
    {
      "question": "How would you aggregate 500M votes per day without locking post rows?",
      "answer": "Vote Service never UPDATEs PostgreSQL on the request path. Flow: check uv:{user_id}:{entity_id} in Redis, publish vote event to Kafka, return 200 immediately. Consumers batch-update PostgreSQL and INCR score:{entity_type}:{entity_id} in Redis. One vote per user per entity is enforced by Redis SET on first vote plus a DB unique constraint as backstop. Direct row locks on viral posts (thousands of concurrent votes) serialize writes and spike p99. Flink aggregation is more durable but adds 5–30s lag — Reddit's pattern is Redis INCR with periodic DB sync. Peak 30K votes/sec is the number to size Kafka partitions (64+) and consumer groups.",
      "level": "staff"
    },
    {
      "question": "What breaks first when traffic grows 10×?",
      "answer": "Vote ingestion and hot-post read paths, not fan-out timelines (this is subreddit-scoped, not a Twitter follow graph). At 10× votes (~300K/sec peak), Kafka consumer lag grows and Redis hot keys on viral posts saturate a single shard. Comment threads on front-page posts also spike: loading 200 top-level comments plus lazy branches must stay under 500ms p99. Fixes: partition vote-events by entity_id hash, replicate hot score keys across Redis shards, rate-limit votes per user (100/min), and serve stale rankings from Redis while workers catch up. Monitor vote_consumer_lag and per-post Redis QPS before PostgreSQL CPU.",
      "level": "senior"
    },
    {
      "question": "How do you roll out a schema or API change without downtime?",
      "answer": "Expand → dual-write/dual-read → backfill → contract. For comment path format changes: add nullable path_v2 column, dual-write on new comments, backfill old rows async, switch reads behind a flag, drop path v1 after 30 days. API: version /api/v1 and /api/v2 in parallel; sort=new stays compatible while sort=best switches Wilson implementation. Rollback is flip the feature flag within 5 minutes — ranking changes are especially risky because a bad deploy reshuffles every subreddit feed.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — MVP (0 to 1M DAU)",
      "description": "Monolith with PostgreSQL for posts, comments (materialized path), and votes. Synchronous vote UPDATE on post rows. Subreddit feeds built on read with ORDER BY created_at. Good enough to prove threaded comments and basic hot sort.",
      "components": [
        "Monolith (Post, Comment, Vote, Subreddit)",
        "PostgreSQL (posts, comments, votes, subreddits)",
        "Synchronous vote counter updates",
        "Basic subreddit listing by created_at"
      ],
      "trigger": "Vote write contention on popular posts; feed p99 exceeds 500ms at ~100K DAU"
    },
    {
      "phase": "Phase 2 — Growth (1M to 10M DAU)",
      "description": "Split Vote, Comment, Feed, and Ranking services. Kafka buffers vote-events; Redis holds vote counts and per-subreddit sorted feeds. Ranking Worker recomputes hot scores async. Elasticsearch indexes posts for search. Lazy comment loading with cursor pagination for deep threads.",
      "components": [
        "Kafka (post-events, comment-events, vote-events)",
        "Redis (vote counts, user vote state, feed ZSETs)",
        "Ranking Worker → hot/best/controversial recompute",
        "Elasticsearch (post + subreddit search)",
        "Read replicas for post/comment reads"
      ],
      "trigger": "30K vote/sec peak overwhelms sync DB writes; r/popular post with 5K comments exceeds 500ms load SLO"
    },
    {
      "phase": "Phase 3 — Reddit scale (10M to 50M DAU)",
      "description": "Shard PostgreSQL by subreddit_id (or post_id for comments). CDN caches popular subreddit pages (30s TTL). Home feed merge job scales horizontally per user shard. Moderation pipeline consumes Kafka for spam/toxicity. Multi-region read replicas; writes stay single-region unless data residency forces split.",
      "components": [
        "Subreddit-id sharded PostgreSQL",
        "CDN edge cache for hot subreddit feeds",
        "Moderation pipeline (spam ML + AutoMod rules)",
        "Vote fraud detection (rate limits, shadow ban)",
        "Cross-AZ Redis cluster with hot-key replication"
      ],
      "trigger": "35 GB/day storage growth requires tiering; single-region feed merge cannot serve 50M DAU home loads; compliance needs regional data residency"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Subreddit feed load p99",
        "target": "< 200ms",
        "rationale": "NFR states front page under 200ms; served from Redis ZREVRANGE on feed:sub:{id}:hot with CDN L2 for anonymous users"
      },
      {
        "metric": "Comment thread load p99 (200 top-level + depth=5)",
        "target": "< 500ms",
        "rationale": "NFR target; materialized path query on (post_id, path) plus Redis score cache for vote display"
      },
      {
        "metric": "Vote accept latency p99",
        "target": "< 50ms",
        "rationale": "Sync path is Redis dedup check + Kafka publish only; 500M votes/day (~6K/sec avg, 30K peak) never touches PostgreSQL inline"
      },
      {
        "metric": "Vote count staleness",
        "target": "< 5 seconds p99",
        "rationale": "Users tolerate slight lag on scores; beyond 5s feels broken on live threads"
      },
      {
        "metric": "Availability (read path)",
        "target": "99.99%",
        "rationale": "Matches NFR; stale rankings from Redis are acceptable degraded mode during ranking worker outage"
      }
    ],
    "incidents": [
      {
        "scenario": "Viral post drives 10× vote spike on one entity",
        "detection": "Per-key Redis QPS alert on score:post:{id}; Kafka partition lag on vote-events",
        "mitigation": "Promote post to replicated hot-key tier; enable local in-process vote coalescing; shed non-critical recompute for posts outside top 100K hot cache"
      },
      {
        "scenario": "Ranking worker stalled",
        "detection": "ranking_worker_lag_seconds > 60; hot feeds visibly stale vs new sort",
        "mitigation": "Scale consumer group; serve last-known Redis ZSET; pause expensive controversial recompute until caught up"
      },
      {
        "scenario": "Comment tree load timeout on 10K+ comment post",
        "detection": "Comment Service p99 > 500ms; DB slow query log on idx_post_path",
        "mitigation": "Enforce lazy-load only (200 top-level cap); add read replica routing for comment reads; cache expanded branches in Redis with short TTL"
      },
      {
        "scenario": "Vote double-count bot attack",
        "detection": "Abnormal votes/min per user_id; duplicate uv:{user_id}:* pattern",
        "mitigation": "Rate limit 100 votes/min; shadow-ban suspicious accounts; reconcile Redis counts from Kafka log"
      }
    ],
    "costDrivers": [
      "PostgreSQL storage: 35 GB/day new content (5M posts × 2 KB + 50M comments × 500 B)",
      "Redis memory: 1 GB hot post cache (100K posts × 10 KB) plus feed ZSETs per active subreddit",
      "Kafka throughput: vote-events dominates at 500M messages/day",
      "Elasticsearch indexing: post-events sync for 5M new posts/day"
    ],
    "multiRegion": "Start single-region with cross-AZ PostgreSQL and Redis. Add CDN for read-heavy subreddit pages before multi-region writes. Shard by subreddit_id when a single region exceeds 50M DAU; cross-region home feed merge reads regional Redis replicas. Vote writes funnel to primary region to preserve one-vote-per-user invariant."
  }
} as any,
  title: "Design a Threaded Discussion Forum (Reddit)",
  order: 10,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Confirm posts, threaded comments, voting, and subreddit subscriptions. Moderation and search are common below-the-line items.</p>
          <ul>
          <li><strong>Subreddits</strong>: Create and join topic-based communities</li>
          <li><strong>Posts</strong>: Submit text posts, links, images, videos to a subreddit</li>
          <li><strong>Comments</strong>: Threaded/nested comments on posts (tree structure)</li>
          <li><strong>Voting</strong>: Upvote/downvote on posts and comments</li>
          <li><strong>Ranking</strong>: Posts ranked by Hot, New, Top, Rising, Controversial</li>
          <li><strong>User Karma</strong>: Aggregated score from upvotes/downvotes received</li>
          <li><strong>Home feed</strong>: Aggregated posts from subscribed subreddits</li>
          <li><strong>Search</strong>: Search posts, comments, subreddits</li>
          <li><strong>Moderation</strong>: Subreddit moderators can remove posts/comments, ban users</li>
          <li><strong>Awards / Gilding</strong>: Give awards to posts/comments (premium feature)</li>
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
          <p>Comment tree reads and vote aggregation at scale are harder than post creation. Your interviewer will ask which ranking mode (hot, new, top) you optimize for first — each implies different cache keys.</p>
          <ul>
          <li><strong>High Availability</strong>: 99.99%</li>
          <li><strong>Low Latency</strong>: Front page loads in &lt; 200 ms; comment thread loads in &lt; 500 ms</li>
          <li><strong>Scalability</strong>: 50M+ DAU, millions of posts/day</li>
          <li><strong>Read-Heavy</strong>: 100:1 read to write ratio</li>
          <li><strong>Eventual Consistency</strong>: Votes and karma can be slightly stale</li>
          <li><strong>Deep Comment Threads</strong>: Support threads with 10,000+ comments, nested 20+ levels deep</li>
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
        <p>Comments per post and votes per second tell you whether to precompute scores or compute at read time.</p>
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
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: clarify hot vs new vs top ranking upfront — each sort mode needs its own precomputed Redis ZSET.</p>
          </div>
          <p>
            Walk three paths: post creation (validate → S3 for media → PostgreSQL → Kafka event), vote ingestion
            (optimistic counter in Redis → async flush to DB), and feed serve (read precomputed hot scores from Redis
            sorted sets per subreddit, lazy-load comment trees on expand).
          </p>
          <p>
            Comments form a tree stored as materialized paths or adjacency lists — never load 10K-deep threads in one
            query. Hot ranking uses time-decayed Wilson score recomputed on vote events, not on every page load. Home feed
            merges subscribed subreddits by fetching each sub&apos;s top-N hot posts and k-way merging by score.
          </p>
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
          <p>
            Threaded comments and voting are the interesting parts — we&apos;ll walk each separately. Lead with ranking mode
            and cache key design, then comment tree storage and async vote aggregation.
          </p>
          <section>
            <h3>Post Service</h3>
            <ul>
              <li><strong>Create post</strong>: Validate content (size limits, flair required for some subs), upload media to S3 if present, write to PostgreSQL, publish <code>post-created</code> event to Kafka</li>
              <li><strong>Post types</strong>: Text, link, image, video, poll: each stored with type-specific metadata</li>
              <li><strong>Flair</strong>: Per-subreddit flair system (tags like "Discussion", "Meme", "Question"): enforced by Post Service</li>
              <li><strong>Soft delete</strong>: Deleted posts keep the entry (for comment tree integrity) but content is replaced with "[deleted]"</li>
            </ul>
          </section>

          <section>
            <p>We&apos;ll walk through Subreddit Service next on the diagram.</p>
            <h3>Subreddit Service</h3>
            <ul>
              <li><strong>Manages</strong>: Subreddit creation, membership (join/leave), rules, moderator assignments, banned users</li>
              <li><strong>Membership</strong>: <code>user_subreddits</code> table (user_id, subreddit_id): used by Feed Service to build home feed</li>
              <li><strong>Access control</strong>: Public, restricted (anyone can view, only approved can post), private (invite-only)</li>
              <li><strong>Moderator actions</strong>: Remove posts/comments, ban users, pin posts, configure automod rules</li>
            </ul>
          </section>

          <section>
            <p>Threaded comments need a tree-friendly storage model.</p>
            <h3>Comment Service</h3>
            <ul>
              <li>Handles comment CRUD with materialized-path tree storage (<code>path</code> column like <code>001.003.007</code>)</li>
              <li><strong>Create</strong>: assign next sibling segment, compute depth, write to PostgreSQL, publish <code>comment-events</code></li>
              <li><strong>Sort modes</strong>: best (Wilson score), top (net score), new (created_at), controversial (balanced up/down ratio)</li>
              <li><strong>Lazy load</strong>: return top-level comments first; fetch reply subtrees on expand (cursor on <code>path</code> prefix)</li>
            </ul>
          </section>

          <section>
            <p>Threaded comments need a tree-friendly storage model.</p>
            <h3>Comment Tree Service: The Key Challenge</h3>
            <p>Reddit's nested comment tree is the most complex data model:</p>

            <h4>Approach 1: Adjacency List (simple but slow for deep nesting)</h4>
            <CodeBlock language="sql" code={`comments (comment_id, post_id, parent_comment_id, ...)
-- To get full tree: recursive query or multiple DB round trips`} />

            <h4>Approach 2: Materialized Path ? (recommended)</h4>
            <CodeBlock language="sql" code={`comments (comment_id, post_id, path, ...)
-- path = "001/003/007/015" (ancestors from root)
-- To get all descendants: WHERE path LIKE '001/003/%'
-- Sorting by path gives pre-order traversal (natural comment display order)`} />

            <h4>Approach 3: Nested Set Model (fast reads, slow writes)</h4>
            <CodeBlock language="sql" code={`comments (comment_id, post_id, lft, rgt, ...)
-- All descendants: WHERE lft > parent.lft AND rgt < parent.rgt
-- But inserting a comment requires updating lft/rgt of many rows`} />

            <h4>Approach 4: Closure Table (flexible but storage-heavy)</h4>
            <CodeBlock language="sql" code={`comment_tree (ancestor_id, descendant_id, depth)
-- One row per ancestor-descendant pair
-- Fast queries but O(depth) inserts`} />

            <p><strong>Recommendation</strong>: <strong>Materialized Path</strong> for Reddit-like system. Efficient reads, reasonable writes, and supports sorting.</p>
          </section>

          <section>
            <p>Vote aggregation can be async — display can lag slightly.</p>
            <h3>Vote Service</h3>
            <ul>
              <li><strong>Challenge</strong>: 500M votes/day = high write throughput on potentially hot rows</li>
              <li><strong>Architecture</strong>:
                <ol>
                  <li>Vote request → check Redis if user already voted on this post/comment</li>
                  <li>If new vote or changed vote → publish to Kafka <code>vote-events</code></li>
                  <li>Kafka consumer updates PostgreSQL (source of truth) and Redis (cached counts)</li>
                  <li>Redis stores: <code>vote_count:{'\u007b'}entity_type{'\u007d'}:{'{'}entity_id{'}'}</code> as atomic counter</li>
                  <li>Redis stores: <code>user_votes:{'\u007b'}user_id{'\u007d'}:{'{'}post_id{'}'}</code> → direction (up/down/none)</li>
                </ol>
              </li>
              <li><strong>Why not direct DB write</strong>: Hot posts get thousands of concurrent votes → DB contention. Kafka buffers and Redis absorbs reads</li>
            </ul>
          </section>

          <section>
            <p>We&apos;ll walk through Ranking Algorithms: Deep Dive next on the diagram.</p>
            <h3>Ranking Algorithms: Deep Dive</h3>

            <h4>Hot Ranking (Reddit's actual algorithm)</h4>
            <CodeBlock language="python" code={hotScoreFn} />
            <ul>
              <li><strong>Key insight</strong>: Time dominates. A post from 12.5 hours ago needs 10× the votes to rank equally with a new post</li>
              <li>The log scale means going from 10 → 100 votes has same effect as 100 → 1000</li>
            </ul>

            <h4>Wilson Score (for "Best" comment ranking)</h4>
            <CodeBlock language="python" code={wilsonScoreFn} />
            <ul>
              <li>Handles the "1 upvote, 0 downvote" vs "100 upvote, 1 downvote" problem</li>
              <li>Lower bound of confidence interval → more data = more confident</li>
            </ul>

            <h4>Controversial</h4>
            <CodeBlock language="python" code={controversialScoreFn} />
          </section>

          <section>
            <p>Workers pull or receive jobs and report completion.</p>
            <h3>Ranking Worker</h3>
            <ul>
              <li>Kafka consumer on <code>vote-events</code> and <code>post-events</code></li>
              <li>Recomputes <code>hot_score</code> (time-decayed log), Wilson score (best comments), and controversial score</li>
              <li>Updates Redis sorted sets: <code>feed:sub:{'{'}subreddit_id{'}'}:hot</code>, <code>:top</code>, <code>:new</code></li>
              <li><strong>Why async</strong>: a viral post with 30K votes/sec cannot UPDATE the PostgreSQL row on every upvote</li>
            </ul>
          </section>

          <section>
            <p>We&apos;ll walk through Feed Service next on the diagram.</p>
            <h3>Feed Service</h3>
            <p>
              Home feed merge runs every 5 minutes per user: fetch top-25 hot posts from each subscribed subreddit&apos;s
              Redis ZSET, interleave by global score (not round-robin — a viral r/news post should outrank a stale r/cats
              post), deduplicate cross-posts by <code>crosspost_parent_id</code>, and cache the merged list in
              <code>feed:home:{'{'}user_id{'}'}</code> with 300s TTL. On read, serve from cache; on miss, merge synchronously
              from up to 50 subscribed subs (cap to bound p99).
            </p>
          </section>

          <section>
            <p>We&apos;ll walk through Search Service (Elasticsearch) next on the diagram.</p>
            <h3>Search Service (Elasticsearch)</h3>
            <ul>
              <li><strong>Indexed</strong>: Post title, body text, subreddit name, author username</li>
              <li><strong>Features</strong>: Full-text search with BM25 ranking, filter by subreddit/time range/post type, sort by relevance or recency</li>
              <li><strong>Sync</strong>: Post creates/updates → Kafka → Elasticsearch consumer indexes in near real-time</li>
            </ul>
          </section>

          <section>
            <p>We&apos;ll walk through Moderation Pipeline next on the diagram.</p>
            <h3>Moderation Pipeline</h3>
            <ul>
              <li>Consumes post and comment events from Kafka for automated moderation:
                <ul>
                  <li><strong>Spam ML model</strong>: Detect spam posts (link farms, repetitive content, new account patterns)</li>
                  <li><strong>Toxicity classifier</strong>: Flag toxic/hateful content for review or auto-removal</li>
                  <li><strong>AutoMod rules</strong>: Per-subreddit regex rules (e.g., "remove posts with banned keywords", "require minimum karma to post")</li>
                  <li><strong>Report queue</strong>: User reports → prioritized queue for human moderators</li>
                  <li><strong>Auto-removal</strong>: Content matching high-confidence spam/toxicity → removed immediately, mod notified</li>
                </ul>
              </li>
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
          <p>Post, comment, vote, and subreddit feed endpoints cover the core API surface.</p>
          <section>
            <h3>Create Post</h3>
            <CodeBlock language="http" code={createPostExample} />
          </section>
          <section>
            <h3>Get Post with Comments</h3>
            <CodeBlock language="http" code={getPostExample} />
          </section>
          <section>
            <h3>Vote</h3>
            <CodeBlock language="http" code={voteExample} />
          </section>
          <section>
            <h3>Get Subreddit Feed</h3>
            <CodeBlock language="http" code={getSubFeedExample} />
          </section>
          <section>
            <h3>Add Comment</h3>
            <CodeBlock language="http" code={addCommentExample} />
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
          <p>Adjacency list or materialized path for comment trees; vote counters in Redis or Cassandra.</p>
          <section>
            <h3>PostgreSQL: Posts (Sharded by post_id)</h3>
            <CodeBlock language="sql" code={postsSchema} />
          </section>
          <section>
            <h3>PostgreSQL: Comments (Materialized Path)</h3>
            <CodeBlock language="sql" code={commentsSchema} />
          </section>
          <section>
            <h3>Querying comment tree</h3>
            <CodeBlock language="sql" code={commentQueryExample} />
          </section>
          <section>
            <h3>Redis: Vote Counts &amp; User Votes</h3>
            <CodeBlock language="text" code={`# Score cache
Key:    score:post:{post_id}
Value:  Hash { upvotes: 150, downvotes: 3, hot_score: 123456.789 }

# User's vote on a post (to show UI state and prevent double-voting)
Key:    uv:{user_id}:{post_id}
Value:  1 | -1 | (deleted if removed)
TTL:    30 days`} />
          </section>
          <section>
            <h3>Redis: Ranked Feeds</h3>
            <CodeBlock language="text" code={`# Subreddit hot feed (pre-computed)
Key:    feed:sub:{subreddit_id}:hot
Type:   Sorted Set
Members: post_id
Scores:  hot_score

# Home feed for user
Key:    feed:home:{user_id}
Type:   Sorted Set
Members: post_id
Scores:  hot_score
TTL:    300 (5 min, rebuilt by background job)`} />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock language="text" code={`Topic: post-events       (new post, edit, delete)
Topic: comment-events    (new comment, edit, delete)
Topic: vote-events       (upvote, downvote, remove)`} />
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
          <p>Vote brigading, deep comment threads, and hot-post ranking staleness are failure modes to mention.</p>
          <h3>General</h3>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={[
              { concern: "Vote count accuracy", solution: "Kafka ensures no vote is lost; Redis is periodically reconciled with DB" },
              { concern: "Comment tree corruption", solution: "Materialized path is append-only; no destructive updates" },
              { concern: "Hot score staleness", solution: "Background job recomputes hot scores every 5 minutes; Kafka consumers update in near real-time for popular posts" },
              { concern: "DB hot spot (popular post)", solution: "Read replicas for post reads; Redis caches for vote counts" },
              { concern: "Ranking computation failure", solution: "Stale rankings served from Redis (still functional, just not perfectly fresh)" },
            ]}
          />

          <h3>Specific: Handling Vote Manipulation</h3>
          <ul>
            <li><strong>Challenge</strong>: Bots mass-upvoting/downvoting</li>
            <li><strong>Solutions</strong>:
              <ul>
                <li>One vote per user per entity (enforced at DB level with unique constraint)</li>
                <li>Rate limiting votes per user (max 100 votes/minute)</li>
                <li>"Vote fuzzing": Display slightly randomized scores to confuse bots</li>
                <li>Shadow banning: Bot's votes are accepted but not counted</li>
                <li>IP-based detection: Multiple accounts voting from same IP</li>
              </ul>
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>Moderation queues, shadow bans, and anti-brigading rate limits show production awareness.</p>
          <section>
            <h3>"More Comments" / Lazy Loading</h3>
            <ul>
              <li>For posts with 10K+ comments, load only the top 200 by Wilson score at depth 0; expanding a branch fetches children via <code>WHERE path LIKE '001.003.%' LIMIT 50</code> with cursor on path — never recursive CTE on the full tree.</li>
              <li>Load top 200 top-level comments sorted by "best"</li>
              <li>Each comment shows reply count; clicking "load replies" fetches children</li>
              <li>Use cursor-based pagination for deep threads</li>
            </ul>
          </section>

          <section>
            <h3>Subreddit Moderation</h3>
            <ul>
              <li>Moderators can: remove posts/comments, ban users, set rules, configure automod</li>
              <li>AutoModerator: Rule-based system (regex patterns, account age requirements, karma thresholds)</li>
              <li>Moderation queue: Reported content queued for moderator review</li>
            </ul>
          </section>

          <section>
            <h3>Cross-posting</h3>
            <ul>
              <li>A post can appear in multiple subreddits (cross-post)</li>
              <li>Stored as a separate post with <code>crosspost_parent_id</code> reference</li>
              <li>Votes are independent per crosspost</li>
            </ul>
          </section>

          <section>
            <h3>Caching Strategy</h3>
            <CodeBlock language="text" code={`L1: Client-side cache (browser/app)     — 60s TTL
L2: CDN cache (for popular subreddits)  — 30s TTL
L3: Redis (ranked feeds, vote counts)   — 5 min TTL
L4: PostgreSQL (source of truth)`} />
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>ranking model upfront (5 min)</li>
                <li>Model posts as a tree: store adjacency list or… (6 min)</li>
                <li>Redis sorted sets per subreddit+sort for ranked feeds;… (5 min)</li>
                <li>Handle vote writes with optimistic concurrency or a… (5 min)</li>
                <li>Cache aggressively at four layers (client, CDN, Redis,… (4 min)</li>
              </ul>
            </li>
              <li>Clarify ranking model upfront — hot score (time-decayed engagement) vs new vs top — because each implies different precomputation and cache keys.</li>
              <li>Model posts as a tree: store adjacency list or materialized path in PostgreSQL; lazy-load comment branches on expand.</li>
              <li>Use Redis sorted sets per subreddit+sort for ranked feeds; recompute hot scores asynchronously on vote events.</li>
              <li>Handle vote writes with optimistic concurrency or a counter service — avoid locking the post row on every upvote.</li>
              <li>Cache aggressively at four layers (client, CDN, Redis, DB) with TTLs tuned to staleness tolerance per sort mode.</li>
              <li>Apply Back-of-the-Envelope Estimation on vote QPS: 50M DAU × 10 votes/day = 500M writes — batch or aggregate before hitting PostgreSQL.</li>
              <li>Common pitfall: computing hot ranking synchronously on every read instead of precomputing on write/vote, causing p99 latency spikes on popular threads.</li>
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
          <p>Hot ranking algorithm (Reddit's Wilson score vs simple vote count) and comment storage model.</p>
          <section>
            <h3>Vote Counting: Redis INCR vs DB Counters vs Log-Based Aggregation</h3>
            <CodeBlock language="text" code={`Reddit has 2B+ votes/day across billions of posts and comments.

Option 1: Direct DB update (naive)
  UPDATE posts SET score = score + 1 WHERE post_id = ?
  → At 2B votes/day → write bottleneck on hot posts
  ✗ Single-row hot spot for viral posts (millions of concurrent UPDATEs)
  ✗ DB row locking under high concurrency

Option 2: Redis INCR (real-time approximate) ?
  INCR vote_score:{post_id}
  INCR vote_up:{post_id}   or   INCR vote_down:{post_id}

  ✓ O(1) atomic operation, handles millions/sec
  → Single-threaded Redis → no contention
  ✓ Reads are instant (no aggregation needed)
  ✗ Volatile (lost on Redis restart without persistence)
  ✗ Periodically needs to sync to DB

  Sync strategy: every 30 seconds, Kafka consumer writes batch to PostgreSQL
  INSERT INTO post_votes (post_id, score, ups, downs, updated_at)
  VALUES (...) ON CONFLICT DO UPDATE SET score=EXCLUDED.score

Option 3: Kafka event log + Flink aggregation
  Each vote → Kafka event → Flink aggregates → Redis + DB write
  ✓ Durable (Kafka replays if Flink fails)
  ✓ Can recompute historical vote counts from log
  ✗ Higher latency (5-30s until vote reflected)
  ✗ More infrastructure complexity

Reddit's actual approach: Redis INCR for real-time display + async sync to DB
  When post ages out of Redis (TTL: 24h for hot, 7d for new) → score frozen in DB`} />
          </section>

          <section>
            <h3>Comment Tree: Materialized Path vs Adjacency List vs Nested Sets</h3>
            <CodeBlock language="text" code={`Reddit threads can have 10K+ comments, 50+ levels deep.

Option 1: Adjacency List (parent_id)
  Schema: comments(comment_id, post_id, parent_id, body, score)

  "Get entire thread": recursive CTE
  WITH RECURSIVE tree AS (
    SELECT * FROM comments WHERE post_id = ? AND parent_id IS NULL
    UNION ALL
    SELECT c.* FROM comments c JOIN tree t ON c.parent_id = t.comment_id
  )
  ✓ Simple schema, easy inserts
  ✗ Recursive CTE expensive for deep/wide trees
  ✗ N+1 queries in application code without recursive query

Option 2: Materialized Path ⭐ (Reddit-style)
  Schema: comments(comment_id, path TEXT)
  path = "1.4.23.87" (IDs of all ancestors, dot-separated)

  "All descendants of comment 4": WHERE path LIKE '1.4.%'
  "Sort by depth then score": ORDER BY path, score DESC
  "Insert reply to comment 87": path = parent.path + '.' + new_id

  ✓ Single query for entire subtree
  ✓ Natural sort order (hierarchical)
  ✓ Path encodes depth (split('.').length)
  ✓ Prefix index makes queries fast
  ✗ Path must be updated if post hierarchy changes (rare for comments)

Option 3: Nested Sets (left/right values)
  ✓ Super fast subtree queries
  ✗ Inserts require re-numbering all nodes → catastrophically slow for comments
  ✗ Not suitable for write-heavy trees

Reddit uses materialized path. Fetch top 200 comments sorted by path + score.
Client renders tree UI. "Load more replies" fetches children lazily via path prefix.`} />
          </section>

          <section>
            <h3>Hot Score Algorithm: Wilson Score vs Hacker News vs Reddit</h3>
            <CodeBlock language="text" code={`Different ranking algorithms for different goals:

Simple score: upvotes - downvotes
  ✗ Biased toward old posts (more time = more votes)
  ✗ A post from 2010 with 100K upvotes beats today's post with 5K

Hacker News algorithm:
  score = points / (age + 2)^1.8
  Simple, but ignores downvotes

Reddit's Wilson Score (for comments) ⭐:
  Lower bound of Wilson confidence interval for a Bernoulli parameter
  wilson = (p + z²/(2n) - zv((p(1-p) + z²/(4n))/n)) / (1 + z²/n)
  p = upvotes/(upvotes + downvotes), n = total votes, z = 1.96

  ✓ Balances vote ratio with vote count confidence
  ✓ A 100% upvoted comment with 5 votes ranks below an 80% upvoted comment with 100 votes
  ✓ Handles controversial content (50/50 split = low confidence = lower rank)

Reddit's "Hot" algorithm (for posts):
  score = log10(ups - downs) + sign(ups - downs) × seconds_since_epoch(post) / 45000

  Key properties:
    - Logarithmic: 10 votes → same boost as 100 votes? No. log10(10)=1, log10(100)=2
      Each 10× more votes = 1 rank unit. Prevents mega-viral posts dominating forever
    - Recency: +1 rank unit per 12.5 hours → recent posts naturally rise
    - Post from today with 100 upvotes ranks above post from 2 weeks ago with 200 upvotes`} />
          </section>
        </div>
      ),
    },
  ],
};
