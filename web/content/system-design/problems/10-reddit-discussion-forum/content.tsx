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



const kafkaEventDesign = `Topic: reddit_discussion_forum-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "reddit_discussion_forum-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: reddit_discussion_forum-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Threaded Discussion Forum (Reddit): async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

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
    "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  "preamble": {
    "prompt": "Design Threaded Discussion Forum (Reddit).",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Nested comment trees (materialized path vs adjacency list vs closure table), Hot/best/controversial ranking, Subreddit isolation?",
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
      "Nested comment trees (materialized path vs adjacency list vs closure table)",
      "Hot/best/controversial ranking",
      "Subreddit isolation",
      "Vote aggregation",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Full ML ranking model training pipeline",
      "Direct messaging / chat (#07)",
      "Ad insertion and monetization"
    ],
    "assumptions": [
      "Millions of DAU with heavy fan-out — clarify celebrity/hot-key cases early",
      "Eventual consistency acceptable for non-critical side effects (counts, notifications)",
      "WebSocket or push infrastructure available at the edge"
    ]
  },
  "probes": [
    {
      "question": "How would you handle Nested comment trees (materialized path vs adjacency list vs closure table)?",
      "answer": "Nested comment trees (materialized path vs adjacency list vs closure table): When designing nested comment trees (materialized path vs adjacency list vs closure table) in reddit discussion forum, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare nested comment trees (materialized path vs adjacency list vs closure table) to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design hot/best/controversial ranking?",
      "answer": "hot/best/controversial ranking: When designing hot/best/controversial ranking in reddit discussion forum, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare hot/best/controversial ranking to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design subreddit isolation?",
      "answer": "subreddit isolation: When designing subreddit isolation in reddit discussion forum, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare subreddit isolation to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design vote aggregation?",
      "answer": "vote aggregation: When designing vote aggregation in reddit discussion forum, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare vote aggregation to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "Fan-out write amplification for celebrities — one post becomes millions of timeline writes. Fix: hybrid fan-out (write for normal, read merge for celebrities), async workers with backpressure, and rate limits on publish.",
      "level": "senior"
    },
    {
      "question": "How do you roll out a schema or API change without downtime?",
      "answer": "Expand → dual-write/dual-read → backfill → contract. For reddit discussion forum: version APIs (v1/v2 parallel), feature-flag new paths, maintain backward compatibility for in-flight clients. Database: add nullable column first, backfill async, then enforce NOT NULL in phase 2. Rollback plan: flip flag off within 5 minutes.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core reddit discussion forum flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design a Threaded Discussion Forum (Reddit)",
  order: 10,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>High Availability</strong>: 99.99%</li>
          <li><strong>Low Latency</strong>: Front page loads in &lt; 200 ms; comment thread loads in &lt; 500 ms</li>
          <li><strong>Scalability</strong>: 50M+ DAU, millions of posts/day</li>
          <li><strong>Read-Heavy</strong>: 100:1 read to write ratio</li>
          <li><strong>Eventual Consistency</strong>: Votes and karma can be slightly stale</li>
          <li><strong>Deep Comment Threads</strong>: Support threads with 10,000+ comments, nested 20+ levels deep</li>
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
            <h3>Post Service</h3>
            <ul>
              <li><strong>Create post</strong>: Validate content (size limits, flair required for some subs), upload media to S3 if present, write to PostgreSQL, publish <code>post-created</code> event to Kafka</li>
              <li><strong>Post types</strong>: Text, link, image, video, poll: each stored with type-specific metadata</li>
              <li><strong>Flair</strong>: Per-subreddit flair system (tags like "Discussion", "Meme", "Question"): enforced by Post Service</li>
              <li><strong>Soft delete</strong>: Deleted posts keep the entry (for comment tree integrity) but content is replaced with "[deleted]"</li>
            </ul>
          </section>

          <section>
            <h3>Subreddit Service</h3>
            <ul>
              <li><strong>Manages</strong>: Subreddit creation, membership (join/leave), rules, moderator assignments, banned users</li>
              <li><strong>Membership</strong>: <code>user_subreddits</code> table (user_id, subreddit_id): used by Feed Service to build home feed</li>
              <li><strong>Access control</strong>: Public, restricted (anyone can view, only approved can post), private (invite-only)</li>
              <li><strong>Moderator actions</strong>: Remove posts/comments, ban users, pin posts, configure automod rules</li>
            </ul>
          </section>

          <section>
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
            <h3>Feed Service</h3>
            <ul>
              <li>Home feed = aggregation from subscribed subreddits</li>
              <li><strong>Pre-computation</strong>: Background job periodically computes top posts per subreddit → stores in Redis</li>
              <li><strong>On request</strong>: Merge top posts from subscribed subreddits, interleave by score</li>
              <li><strong>Popular/All</strong>: Global feed → single pre-computed ranked list in Redis</li>
            </ul>
          </section>

          <section>
            <h3>Search Service (Elasticsearch)</h3>
            <ul>
              <li><strong>Indexed</strong>: Post title, body text, subreddit name, author username</li>
              <li><strong>Features</strong>: Full-text search with BM25 ranking, filter by subreddit/time range/post type, sort by relevance or recency</li>
              <li><strong>Sync</strong>: Post creates/updates → Kafka → Elasticsearch consumer indexes in near real-time</li>
            </ul>
          </section>

          <section>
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
          <section>
            <h3>"More Comments" / Lazy Loading</h3>
            <ul>
              <li>For posts with 10K+ comments, don't load all at once</li>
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
