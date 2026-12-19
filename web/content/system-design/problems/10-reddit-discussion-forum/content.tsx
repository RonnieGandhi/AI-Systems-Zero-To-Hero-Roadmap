import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FormulaList } from "@/content/components";
import Link from "@/components/link";

const capacityRows = [
  { metric: "DAU", calculation: "Given (product assumption)", value: "50M" },
  { metric: "Posts / day", calculation: "50M DAU x 0.1", value: "5M" },
  { metric: "Comments / day", calculation: "50M DAU x 1", value: "50M" },
  { metric: "Votes / day", calculation: "50M DAU x 10", value: "500M" },
  { metric: "Total write volume", calculation: "5M posts + 50M comments + 500M votes", value: "555M/day (~6,424/sec avg, 32K peak)" },
  { metric: "Read-to-write ratio", calculation: "Given (read-heavy browsing workload)", value: "100:1" },
  { metric: "Total read volume", calculation: "555M writes/day x 100", value: "55.5B/day (~642,360 QPS avg, ~1.5M peak)" },
  { metric: "Read QPS breakdown", calculation: "Feed reads ~40% (~257K QPS), threads ~50% (~321K QPS), other ~10% (~64K QPS)", value: "~642K avg QPS" },
  { metric: "Avg post size", calculation: "Given (typical workload assumption)", value: "2 KB" },
  { metric: "Avg comment size", calculation: "Given (typical workload assumption)", value: "500 bytes" },
  { metric: "Content storage / day", calculation: "(5M x 2KB) + (50M x 500B)", value: "35 GB" },
  { metric: "Vote rows / day", calculation: "About 90% of 500M votes are first votes, at about 50 bytes per user_votes row (flips and cancels update in place)", value: "~22 GB/day" },
  { metric: "Total durable growth", calculation: "35 GB content + ~22 GB votes, before indexes and replicas", value: "~57 GB/day (~21 TB/year)" },
  { metric: "Hot post cache", calculation: "100K posts x 10 KB", value: "1 GB" },
  { metric: "Active home-feed merges", calculation: "Bounded to the active window: ~2.5M users active in the last 15 minutes ÷ 300s TTL (lazy rebuild for inactive)", value: "~8,300 merges/sec" },
  { metric: "Redis reads for those merges", calculation: "8,300 merges/sec x 50 subreddit sorted sets per merge", value: "~417K reads/sec" },
  { metric: "Vote-state keys in Redis", calculation: "30 days x ~450M first votes/day = ~13.5B keys at about 100 bytes each", value: "~1.3 TB" },
  { metric: "Counter dedupe keys in Redis", calculation: "7 days x 500M events/day = 3.5B keys at about 100 bytes each", value: "~350 GB" },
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

const risingScoreFn = `def rising_score(delta_ups_1h, delta_comments_1h, age_in_hours):
    # Evaluates short-term engagement velocity for posts created in the last 6 to 12 hours
    if age_in_hours > 12:
        return 0.0
    velocity = (delta_ups_1h * 2.0) + (delta_comments_1h * 3.0)
    time_decay = (age_in_hours + 0.5) ** 1.5
    return velocity / time_decay`;

const forumApiSignatures = `// Submit a new post to a subreddit community
createPost(
  subreddit: string,
  request: {
    title: string;
    content?: string;
    postType: "text" | "link" | "image" | "video";
    url?: string;
    flair?: string;
    crosspostParentId?: string;
  }
): Promise<{ postId: string; createdAt: string }>;

// Retrieve a post along with ranked, nested comment trees
getPostWithComments(
  postId: string,
  sort: "best" | "top" | "new" | "controversial",
  depth?: number,
  limit?: number,
  cursor?: string
): Promise<{ post: PostDetail; comments: CommentNode[]; hasMoreComments: boolean }>;

// Cast or adjust an upvote or downvote on a post or comment (asynchronous ingestion)
castVote(
  entityType: "post" | "comment",
  entityId: string,
  direction: 1 | -1 | 0
): Promise<{
  accepted: boolean;
  voteState: 1 | -1 | 0;
  eventId: string;
  approximateScore?: number;
}>;

// Fetch ranked posts within a specific subreddit
getSubredditFeed(
  subreddit: string,
  sort: "hot" | "new" | "top" | "rising",
  limit?: number,
  cursor?: string
): Promise<{ posts: PostSummary[]; nextCursor: string | null }>;

// Add a root comment or reply to an existing comment tree
addComment(
  postId: string,
  content: string,
  parentCommentId?: string
): Promise<{ commentId: string; path: string; depth: number; createdAt: string }>;

// Search across posts, comments, and subreddits
searchContent(
  query: string,
  entityType?: "all" | "post" | "comment" | "subreddit",
  subreddit?: string,
  sort?: "relevance" | "new" | "top",
  limit?: number,
  cursor?: string
): Promise<{ results: SearchResultItem[]; nextCursor: string | null }>;

// Give an award or gilding to a post or comment
giveAward(
  entityType: "post" | "comment",
  entityId: string,
  awardType: "silver" | "gold" | "platinum" | "helpful",
  message?: string,
  anonymous?: boolean
): Promise<{ awardId: string; entityId: string; awardCount: number; coinBalance: number }>;`;

const createPostExample = `POST /api/v1/subreddits/systemdesign/posts
Content-Type: application/json
Authorization: Bearer <user_token>

{
  "title": "System Design Tips",
  "content": "Here are my top tips for large scale discussions...",
  "post_type": "text",
  "flair": "Discussion"
}

HTTP/1.1 201 Created
Content-Type: application/json

{
  "post_id": "post-928374",
  "created_at": "2026-03-15T18:42:00Z"
}`;

const getPostExample = `GET /api/v1/posts/post-928374?sort=best&depth=5&limit=200
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "post": {
    "post_id": "post-928374",
    "subreddit": "systemdesign",
    "title": "System Design Tips",
    "score": 420
  },
  "comments": [
    {
      "comment_id": "comm-8472",
      "content": "Great post!",
      "score": 150,
      "wilson_score": 0.942,
      "depth": 0,
      "replies": [
        {
          "comment_id": "comm-8473",
          "content": "Agreed!",
          "score": 42,
          "wilson_score": 0.881,
          "depth": 1,
          "replies": []
        }
      ]
    }
  ],
  "has_more_comments": true
}`;

const voteExample = `POST /api/v1/vote
Content-Type: application/json
Authorization: Bearer <user_token>

{
  "entity_type": "post",
  "entity_id": "post-928374",
  "direction": 1
}

HTTP/1.1 200 OK
Content-Type: application/json

{
  "accepted": true,
  "vote_state": 1,
  "event_id": "evt-7f9b2c3d-e45a",
  "approximate_score": 421
}`;

const getSubFeedExample = `GET /api/v1/subreddits/systemdesign/posts?sort=hot&cursor=cur_h93f82&limit=25
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "posts": [
    { "post_id": "post-928374", "title": "System Design Tips", "score": 420, "comment_count": 89 }
  ],
  "next_cursor": "cur_h93f99"
}`;

const addCommentExample = `POST /api/v1/posts/post-928374/comments
Content-Type: application/json
Authorization: Bearer <user_token>

{
  "parent_comment_id": "comm-8472",
  "content": "This is a great point!"
}

HTTP/1.1 201 Created
Content-Type: application/json

{
  "comment_id": "comm-8474",
  "path": "000001.000002",
  "depth": 1,
  "created_at": "2026-03-15T18:46:12Z"
}`;

const giveAwardExample = `POST /api/v1/posts/post-928374/awards
Content-Type: application/json
Authorization: Bearer <user_token>

{
  "award_type": "gold",
  "message": "Outstanding technical depth!",
  "is_anonymous": false
}

HTTP/1.1 200 OK
Content-Type: application/json

{
  "award_id": "awd-901842",
  "entity_id": "post-928374",
  "award_type": "gold",
  "total_awards": 17,
  "coin_balance": 1850
}`;

const searchContentExample = `GET /api/v1/search?query=distributed+caching&type=all&sort=relevance&limit=25
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "results": [
    {
      "entity_type": "post",
      "entity_id": "post-928374",
      "subreddit": "systemdesign",
      "title": "System Design Tips: Distributed Caching",
      "score": 420
    },
    {
      "entity_type": "comment",
      "entity_id": "comm-8472",
      "post_id": "post-928374",
      "body": "Redis cluster with consistent hashing resolves hot spot keys.",
      "score": 150
    }
  ],
  "next_cursor": "eyJvZmZzZXQiOjI1fQ=="
}`;

const postsSchema = `CREATE TABLE posts (
    post_id             BIGINT PRIMARY KEY,
    subreddit_id        INT NOT NULL,
    user_id             BIGINT NOT NULL,
    title               VARCHAR(300) NOT NULL,
    content             TEXT,
    url                 TEXT,
    media_url           TEXT,
    post_type           VARCHAR(20) DEFAULT 'text', -- 'text', 'link', 'image', 'video'
    crosspost_parent_id BIGINT,                    -- references source post if crosspost
    score               INT DEFAULT 0,
    upvotes             INT DEFAULT 0,
    downvotes           INT DEFAULT 0,
    comment_count       INT DEFAULT 0,
    award_count         INT DEFAULT 0,
    hot_score           DOUBLE PRECISION DEFAULT 0,   -- needs double precision, values near 15,000 with 7 decimals (about 21 years of seconds divided by 45,000)
    is_locked           BOOLEAN DEFAULT FALSE,
    is_removed          BOOLEAN DEFAULT FALSE,
    created_at          TIMESTAMP NOT NULL
);

CREATE INDEX idx_subreddit_hot ON posts (subreddit_id, hot_score DESC);
CREATE INDEX idx_subreddit_new ON posts (subreddit_id, created_at DESC);
CREATE INDEX idx_subreddit_top ON posts (subreddit_id, score DESC);`;

const commentsSchema = `CREATE TABLE comments (
    comment_id          BIGINT PRIMARY KEY,
    post_id             BIGINT NOT NULL,
    user_id             BIGINT NOT NULL,
    parent_id           BIGINT,                        -- null for top-level
    path                VARCHAR(1024) NOT NULL,        -- e.g. "000001.000003.000007.00000F" (6-char base-36 segments, about 2.18B siblings/parent)
    depth               SMALLINT NOT NULL,
    child_seq           INT DEFAULT 0,                 -- monotonic counter for concurrent sibling allocation
    content             TEXT NOT NULL,
    score               INT DEFAULT 0,
    upvotes             INT DEFAULT 0,
    downvotes           INT DEFAULT 0,
    award_count         INT DEFAULT 0,
    wilson_score        DOUBLE PRECISION DEFAULT 0,
    controversial_score DOUBLE PRECISION DEFAULT 0,
    is_removed          BOOLEAN DEFAULT FALSE,
    created_at          TIMESTAMP NOT NULL
);

-- Unique path catches a lost or reseeded sequence. The pattern ops class (or COLLATE "C")
-- is what lets PostgreSQL use this B-tree for LIKE 'prefix%' under a non-C locale.
CREATE UNIQUE INDEX idx_post_path ON comments (post_id, path varchar_pattern_ops);
CREATE INDEX idx_post_wilson ON comments (post_id, depth, wilson_score DESC);
CREATE INDEX idx_post_controversial ON comments (post_id, depth, controversial_score DESC);
CREATE INDEX idx_post_score ON comments (post_id, depth, score DESC);`;

const userVotesSchema = `CREATE TABLE user_votes (
    user_id         BIGINT NOT NULL,
    entity_type     VARCHAR(10) NOT NULL,      -- 'post' or 'comment'
    entity_id       BIGINT NOT NULL,
    direction       SMALLINT NOT NULL,         -- 1 = upvote, -1 = downvote
    updated_at      TIMESTAMP NOT NULL,
    PRIMARY KEY (user_id, entity_type, entity_id)
);

CREATE INDEX idx_entity_votes ON user_votes (entity_type, entity_id);`;

const awardsSchema = `CREATE TABLE awards (
    award_id        BIGINT PRIMARY KEY,
    entity_type     VARCHAR(10) NOT NULL,      -- 'post' or 'comment'
    entity_id       BIGINT NOT NULL,
    giver_user_id   BIGINT NOT NULL,
    award_type      VARCHAR(32) NOT NULL,      -- 'silver', 'gold', 'platinum', 'helpful'
    coin_cost       INT NOT NULL DEFAULT 0,
    message         TEXT,
    is_anonymous    BOOLEAN DEFAULT FALSE,
    created_at      TIMESTAMP NOT NULL
);

CREATE INDEX idx_entity_awards ON awards (entity_type, entity_id, created_at);
CREATE INDEX idx_giver_awards ON awards (giver_user_id, created_at);`;

const processedEventsSchema = `CREATE TABLE processed_events (
    consumer_group  VARCHAR(64) NOT NULL,
    event_id        UUID NOT NULL,
    processed_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (consumer_group, event_id)
);
-- Rows older than 7 days (the Kafka retention) are pruned. At 500M events/day this table is large,
-- so use one table per day dropped whole (or partitions keyed so the primary key includes the time column), not mass DELETEs.`;

const elasticsearchIndexSchema = `indices:
  posts_index:
    routing: "subreddit_id (co-locates posts from same community on identical shard)"
    mappings:
      properties:
        entity_id:        { type: "keyword" }
        entity_type:      { type: "keyword" } # "post"
        subreddit_id:     { type: "keyword" }
        subreddit_name:   { type: "text", fields: { keyword: { type: "keyword" } } }
        author_id:        { type: "keyword" }
        author_username:  { type: "keyword" }
        title:            { type: "text", analyzer: "standard" }
        body:             { type: "text", analyzer: "standard" }
        post_type:        { type: "keyword" }
        score:            { type: "integer" }
        comment_count:    { type: "integer" }
        award_count:      { type: "integer" }
        created_at:       { type: "date" }

  comments_index:
    routing: "post_id (co-locates thread comments on identical shard)"
    mappings:
      properties:
        entity_id:        { type: "keyword" }
        entity_type:      { type: "keyword" } # "comment"
        post_id:          { type: "keyword" }
        subreddit_id:     { type: "keyword" }
        author_id:        { type: "keyword" }
        author_username:  { type: "keyword" }
        body:             { type: "text", analyzer: "standard" }
        path:             { type: "keyword" }
        score:            { type: "integer" }
        award_count:      { type: "integer" }
        created_at:       { type: "date" }

  subreddits_index:
    routing: "subreddit_id"
    mappings:
      properties:
        entity_id:        { type: "keyword" }
        entity_type:      { type: "keyword" } # "subreddit"
        name:             { type: "text", analyzer: "autocomplete", fields: { keyword: { type: "keyword" } } }
        title:            { type: "text" }
        description:      { type: "text" }
        subscriber_count: { type: "integer" }
        is_private:       { type: "boolean" }
        created_at:       { type: "date" }`;

const commentQueryExample = `-- Retrieve all top-level comments ordered by Wilson score ("best" sort)
SELECT * FROM comments
WHERE post_id = ? AND depth = 0
ORDER BY wilson_score DESC
LIMIT 200;

-- Retrieve top-level comments ordered by controversial score
SELECT * FROM comments
WHERE post_id = ? AND depth = 0
ORDER BY controversial_score DESC
LIMIT 200;

-- Retrieve nested replies under a specific comment branch using base-36 path prefix match
SELECT * FROM comments
WHERE post_id = ? AND path LIKE '000001.000003.%'
ORDER BY path
LIMIT 50;`;

const kafkaEventDesign = `topics:
  post-events:
    description: "New post publications, content edits, soft deletions, and removals"
  comment-events:
    description: "New comment submissions, nested replies, edits, and deletions"
  vote-events:
    partitions: 128
    partition_key: "user_id (keeps one user's votes in order, so a flip always follows the original vote, and spreads a viral post's votes over all partitions instead of pinning them to one)"
    retention: "7 days"
    replication_factor: 3
    min_insync_replicas: 2
  award-events:
    partitions: 32
    partition_key: "entity_id (post_id or comment_id)"
    description: "Community awards and gilding carrying award_id, entity_type, entity_id, giver_user_id, award_type, and coin_cost"

producer_configuration:
  acks: "all"
  idempotence: true
  payload_schema:
    event_id: "uuid"
    user_id: "int64"
    entity_type: "post | comment"
    entity_id: "int64"
    old_direction: "1 | -1 | 0"
    new_direction: "1 | -1 | 0"
    delta: "int16"
    timestamp: "int64"

consumer_groups:
  vote-db-writer:
    purpose: "Persist durable vote records to PostgreSQL source of truth. Each batch is coalesced per entity, then one transaction checks processed_events, upserts user_votes and applies the net score delta, computed from the stored previous direction"
  vote-counter:
    purpose: "Apply atomic counter updates to Redis score hashes (score:post:{id}, score:comment:{id}) deduplicating event_id via Redis SET processed_events:counter:{event_id} 1 EX 604800 NX (7 days matching Kafka retention) with PostgreSQL processed_events ledger fallback"
  ranking-worker:
    purpose: "Recompute hot, top, rising, and controversial scores for Redis feed sorted sets (new sort uses created_at directly)"
  search-indexer:
    purpose: "Consume post-events, comment-events, and community metadata to update Elasticsearch indices near real time"
  award-processor:
    purpose: "Persist award records to PostgreSQL awards table, increment entity award_count, update Redis awards hash, and attribute karma"
  moderation:
    purpose: "Feed automated spam ML models, toxicity classifiers, and moderator report queues"

execution_paths:
  synchronous_path: "Atomic Redis Lua CAS state transition, publish vote-events to Kafka with acks=all, return 200 within 50ms"
  asynchronous_path: "Perform database batch writes, counter refreshes, search indexing, and feed recalculation off the critical path"
  failure_semantics: "Kafka producer timeouts are treated as ambiguous outcomes, where event_id-based consumer idempotency makes replay or duplicate publication safe. The service reconciles Redis serving state with the durable event stream rather than assuming a timeout means the event was never committed. On definite pre-publish errors, Redis state is rolled back immediately."
  dead_letter_queue: "vote-events-dlq routed after 3 retries, raising an alert if consumer lag exceeds 60 seconds"`;

export const content: ProblemContent = {
  slug: "10-reddit-discussion-forum",
  quickCard: {
    kind: "hld",
    archetype: "A 100:1 read-heavy forum with two hard parts: deep comment trees via materialized paths and 500M daily votes absorbed by Redis CAS plus Kafka.",
    decisions: [
      { choice: "Materialized path for comment trees", why: "Fixed-width base-36 segments let a `LIKE` prefix on `(post_id, path)` fetch a subtree in one query, with no recursive CTE." },
      { choice: "Vote path is Redis Lua CAS then Kafka, never a row UPDATE", why: "The CAS blocks double votes, `acks=all` publishes the event and 200 returns fast while Postgres persists asynchronously." },
      { choice: "Consumers dedupe by `event_id`", why: "Score deltas are not idempotent, so a `processed_events` ledger and a Redis `SET NX` with a 7-day TTL guard replays." },
      { choice: "One precomputed Redis sorted set per sort mode", why: "Hot is log10 votes plus age over 45000, best is the Wilson lower bound, and new is plain `created_at`." },
    ],
    numbers: [
      { label: "daily active users", value: "50M" },
      { label: "votes per day", value: "500M" },
      { label: "average read throughput", value: "~642K avg QPS" },
      { label: "vote accept latency p99", value: "< 50ms" },
    ],
    failures: [
      { what: "Viral post saturates one Redis hot key and vote lag grows", fix: "Promote the key to a replicated hot-key tier, coalesce votes on gateway nodes and shed recalculation outside the top 100K cache." },
      { what: "Kafka publish times out after the Redis CAS already applied", fix: "Treat it as ambiguous. `event_id` dedupe makes replay safe, and only definite pre-publish errors roll Redis back and return 503." },
      { what: "Comment tree times out on a post with 10K+ comments", fix: "Load only the top 200 depth-0 comments by Wilson score, expand branches lazily by path prefix and read from replicas." },
    ],
    followUps: [
      "A user's Redis vote key expired after 30 days. How do you still stop a second vote on the same post?",
      "Why does `ORDER BY path` not give a Wilson-sorted tree, and how do you serve one anyway?",
      "Why bound home feed merges to active users, and how do inactive users get a feed?",
    ],
  },
  stars: 4,
  category: "social",
  difficulty: "medium",
  companies: ["Reddit", "Meta", "Google", "Pinterest"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["06-sql-vs-nosql", "12-caching-patterns-and-invalidation", "09-sharding-and-partitioning", "31-system-design-interview-patterns"],
  seniorDepth: {
    slug: "10-reddit-discussion-forum",
    targetLevel: "senior",
    sheetGuidance: {
      arch25:
        "Anchor on materialized-path comment trees and an asynchronous vote pipeline (a Redis Lua check, then Kafka with acks=all). State 50M DAU, 555M writes per day (about 6.4K per second on average, 32K at peak), 55.5B reads per day (about 642K QPS), and why a vote never updates a post row on the request path.",
      arch50:
        "Add the ranking math (hot depends on creation time so it only changes with votes, Wilson for comments), serving a sorted tree from a path-ordered table, lazy loading of 10K-comment threads, and the bounded home feed merge of about 8,300 merges per second. Tie the Ranking Worker in the diagram to the per-subreddit Redis sorted sets.",
      arch75:
        "Staff: vote dedupe across Redis loss and key expiry, ambiguous Kafka timeouts, the Redis memory bill (about 1.3 TB of vote state and 350 GB of dedupe keys), hot-partition avoidance with user_id keys, vote manipulation defenses, and a 50K-comment thread in one hour.",
    },
    preamble: {
      prompt:
        "Design a threaded discussion forum like Reddit for 50M daily active users, with subreddits, deeply nested comment trees, upvotes and downvotes, and ranked feeds (hot, new, top, rising, controversial) that stay fast when one post goes viral.",
      clarifyingQuestions: [
        {
          question: "How deep and how large can a comment thread get, and must a client ever load the whole tree?",
          why: "Threads of 10K+ comments nested 20 levels deep cannot return from one query, so the answer is a materialized path with lazy loading. The first request returns the top 200 root comments and each branch expands on demand by path prefix.",
        },
        {
          question: "How fresh must vote counts and ranking be, and what must never be wrong?",
          why: "Displayed scores may lag by a few seconds, which lets 500M votes per day flow through Kafka. One vote per user per entity must never break, so the check is atomic in Redis and backed by a primary key in PostgreSQL.",
        },
        {
          question: "Which sort modes are required, and is the home feed precomputed for everyone?",
          why: "Hot, new, top, rising and controversial each need their own precomputed Redis sorted set. A home feed rebuilt for all 50M users every 5 minutes would be 166,667 merges per second, so only recently active users are refreshed and the rest are built on demand.",
        },
        {
          question: "Do votes on very old posts and threads still count?",
          why: "Most votes land in the first days of a post. If old entities are rare, the Redis vote-state key can expire after 30 days and only those rare votes check PostgreSQL, which keeps the memory bill and the database load bounded.",
        },
      ],
      inScope: [
        "Subreddits, posts, flair and cross-posting",
        "Nested comments as a materialized path with lazy branch loading",
        "Asynchronous vote pipeline with Redis Lua checks, Kafka and idempotent consumers",
        "Hot, best, controversial, rising, top and new ranking with Redis sorted sets",
        "Bounded home feed merge and subreddit-scoped sharding",
        "Search, moderation hooks and vote manipulation defenses",
      ],
      outOfScope: [
        "Training the spam and toxicity models",
        "Direct messaging and chat (see Real-Time Chat)",
        "Ads and monetization",
        "Coin purchases and payments behind awards",
      ],
      assumptions: [
        "50M DAU posting 5M posts, 50M comments and 500M votes per day, which is 555M writes per day or about 6.4K per second, with a peak of about 5x (32K writes, 30K votes per second)",
        "A 100:1 read-to-write ratio, so 55.5B reads per day or about 642K QPS on average (about 1.5M at peak), with over 95% served by Redis and the CDN",
        "About 2 KB per post and 500 bytes per comment, so 35 GB per day of content plus about 22 GB per day of first-vote rows",
        "Displayed vote totals may lag by up to 5 seconds at p99, and the primary region accepts all vote writes",
      ],
    },
    probes: [
      {
        question: "How do you store nested comments so a 10,000-comment thread loads in under 500 ms?",
        answer:
          "Use a materialized path. Each comment stores its lineage as fixed-width base-36 segments such as 000001.000003.000007, where 6 characters give 36 to the 6th power (about 2.18B) siblings per parent, depth is the segment count, and a varchar(1024) column fits about 146 levels. A unique index on (post_id, path) serves a subtree with WHERE path LIKE '000001.000003.%'. In PostgreSQL that index needs varchar_pattern_ops (or the C collation) to be used for a prefix match under a normal locale. Concurrent replies take their next segment from an atomic per-parent counter, and the unique index catches any collision after a counter loss. An adjacency list needs a recursive CTE that degrades on deep threads, a closure table inserts one row per ancestor for every reply (about 200M rows per day if comments average depth 4), and nested sets rewrite boundaries on every insert. The cost of the path is that moving a branch rewrites descendant paths, which forums almost never do.",
        level: "senior",
      },
      {
        question: "ORDER BY path does not give a best-sorted tree. How do you serve one?",
        answer:
          "Path order is creation order inside each parent, so sorting by it keeps children grouped but ignores score. The server therefore does two steps. It reads the top 200 root comments from the (post_id, depth, wilson_score DESC) index, then expands a branch by prefix with a limit of 50 and a path cursor. It then sorts the siblings under each parent in memory by the requested sort (Wilson for best, controversial_score or score otherwise) and assembles the tree. A branch with more replies than the limit returns a reply count and a load-more cursor. A front-page thread is read by many users, so the assembled first page is cached in Redis per (post_id, sort) for a short TTL of about 30 seconds. The cost is that every vote on a comment rewrites its row and its sort indexes, so the vote writer batches updates per comment.",
        level: "senior",
      },
      {
        question: "Why not run UPDATE posts SET score = score + 1 on every vote, and what does the real write path look like?",
        answer:
          "A viral post can take 30K votes per second, and a row update that holds its lock for about a millisecond caps one row at roughly 1,000 per second, so the post row would be the bottleneck. The request instead runs a Lua script in Redis against user_votes:{user_id}:{type}:{id}, which compares the old and new direction and computes the delta (0 to +1 is +1, +1 to -1 is -2, +1 to 0 is -1). It then publishes {event_id, user_id, entity, old, new, delta} to vote-events with acks=all and returns 200 in under 50 ms. The topic has 128 partitions keyed by user_id, which keeps one user's flips in order and spreads a viral post's votes over every partition, where keying by entity_id would pin all 30K per second to one. The database writer coalesces each batch per entity, so 1,000 votes become one row update, and the counter consumer applies HINCRBY to the Redis score hash.",
        level: "staff",
      },
      {
        question: "The Redis vote key expired or was lost in a failover. How do you still stop a second vote?",
        answer:
          "Keys live 30 days and every vote rewrites them, so for an entity younger than 30 days a missing key normally means no prior vote. For an older entity the service reads user_votes in PostgreSQL before running the check, which only a small share of votes need. A key lost in a failover within the few seconds before the database writer catches up is the remaining gap, and it is closed by the writer, which computes the delta from the stored previous direction inside one transaction. A repeated vote then produces a delta of zero and cannot inflate the score. The composite primary key (user_id, entity_type, entity_id) is the final backstop. The trade-off is memory, since 13.5B vote keys at about 100 bytes is roughly 1.3 TB, so the 30-day window is a cost lever.",
        level: "staff",
      },
      {
        question: "Redis accepted the vote, but the Kafka publish timed out. Do you roll back?",
        answer:
          "Not blindly. A timeout is ambiguous because the broker may have committed the record before the response was lost. If the service rolled Redis back and the event later arrives, the database would count a vote the user sees as removed. A definite pre-publish failure, such as a validation error or a connection that never opened, rolls Redis back and returns 503. For a timeout the service keeps the Redis state, retries the publish with the same event_id, and a reconciler compares Redis state against the durable user_votes rows. Consumers dedupe by event_id with a PostgreSQL ledger and a Redis SET NX key that has a 7-day TTL, matching Kafka retention, so a duplicate or replayed event adds nothing. The price is the dedupe ledger itself, since 3.5B Redis keys is about 350 GB and the ledger table must be pruned by dropping whole days.",
        level: "staff",
      },
      {
        question: "Explain hot, best and controversial ranking, and when each score is recomputed.",
        answer:
          "Hot is sign x log10(max(|ups - downs|, 1)) + seconds_since_2005-12-08 / 45000, where sign is the sign of ups minus downs and only multiplies the vote term, so each 10x in net votes is worth 12.5 hours of age (45,000 seconds). The age term is fixed at creation, which means a post's hot score changes only when its votes change, so there is no time-based decay job and the worker recomputes on vote batches with a 5-minute sweep as a safety net. Best uses the lower bound of the Wilson 95% confidence interval, so a comment with 100 upvotes and 20 downvotes (about 0.76) beats one with 5 upvotes and no downvotes (about 0.57), and both are stored as columns so the sort is an index scan. Controversial multiplies total votes by the minority-to-majority ratio, a simplified variant of Reddit's published form. Rising uses a short-window velocity ((delta_ups_1h x 2 + delta_comments_1h x 3) / (age_hours + 0.5)^1.5) for posts under 12 hours. New is created_at and needs no worker.",
        level: "senior",
      },
      {
        question: "How do you build the home feed for 50M users without 166,667 merges per second?",
        answer:
          "Rebuilding every user's feed every 300 seconds would be 50M / 300 = 166,667 merges per second. Only users active in the last 15 minutes (about 2.5M) are refreshed proactively, which is about 8,300 merges per second, and everyone else is built lazily the first time they open the app. A merge reads the top 25 posts from each of the user's top 50 subreddits (1,250 candidates, 50 Redis reads, so about 417K reads per second at the proactive rate), dedupes cross-posts by crosspost_parent_id, interleaves them by normalized hot score and caches the result in feed:home:{user_id} for 300 seconds. An expired feed is served stale while a background task rebuilds it. Joining or leaving a subreddit marks the cache dirty.",
        level: "senior",
      },
      {
        question: "A thread gets 50,000 comments in an hour. What breaks?",
        answer:
          "Writes are not the problem because 50,000 per hour is about 14 per second, and root comments take their segment from an atomic counter. The reads are. Everyone loads the same thread, so the first page for (post_id, sort) is cached in Redis for about 30 seconds and the rest is served from replicas, which keeps the load off the primary at hundreds of thousands of thread reads per second. The second problem is the comment sort indexes. Each vote on a comment updates wilson_score and its index entries, so the writer batches per comment instead of per vote. The third is a hot parent comment with thousands of replies, where per-parent counter allocation serializes, so the Redis counter is preferred over locking the parent row. The post is capped by the 200 root-comment limit and lazy branches, so the response size stays bounded.",
        level: "senior",
      },
      {
        question: "What breaks first at 10x traffic?",
        answer:
          "Vote ingestion and hot Redis keys, before PostgreSQL. At about 300K votes per second the Lua check on a single user key is still fine, but the score hash of a viral post saturates one Redis shard, so hot keys are replicated or a post's counter is split into sub-keys that are summed on read. Kafka with 128 partitions keyed by user_id carries 300K per second at about 2.3K per partition, so lag comes from consumers, which scale with partitions. PostgreSQL then needs sharding, posts by subreddit_id so a feed query hits one shard (a huge subreddit becomes a skewed shard that needs its own) and comments by post_id so a thread stays on one shard. Cross-subreddit work such as global search and the home feed merge reads from Elasticsearch and Redis, never from a scatter-gather over shards.",
        level: "senior",
      },
      {
        question: "How do you defend the vote counts against bots and vote rings?",
        answer:
          "The first layer is structural, since the primary key (user_id, entity_type, entity_id) means one account has one vote per entity, and a limit of 100 votes per minute per account blocks scripted bursts. The second layer is detection on the vote-events stream. A job looks for accounts that vote in lockstep, shared IP subnets with identical voting patterns, and new accounts that vote far above their age and karma. Flagged accounts are shadow banned, so their requests succeed but their votes are excluded from score aggregation and the attacker learns nothing. Public scores are slightly fuzzed so bot authors cannot verify whether a vote counted. Because the aggregation is a replayable stream, scores can be recomputed after a ring is found by replaying from Kafka within the 7-day window, and from user_votes beyond it.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: MVP Architecture (0 to 1M DAU)",
        description:
          "Monolithic deployment with PostgreSQL storing posts, comments via materialized paths, and user votes. Employs synchronous vote counter updates on post rows with subreddit feeds generated on read by sorting on creation timestamp. Sufficient to validate core discussion mechanics and basic hot sorting.",
        components: [
          "Monolith (Post, Comment, Vote, Subreddit modules)",
          "PostgreSQL (posts, comments, votes, subreddits)",
          "Synchronous vote counter updates",
          "Basic subreddit listing sorted by created_at",
        ],
        trigger:
          "Vote write contention locks rows on popular posts and feed p99 latency exceeds 500ms at approximately 100K DAU",
      },
      {
        phase: "Phase 2: Growth and Decoupled Services (1M to 10M DAU)",
        description:
          "Split the monolithic application into dedicated Vote, Comment, Feed, and Ranking services. Kafka buffers vote-events while Redis stores real-time vote counts and per-subreddit sorted feeds. An asynchronous Ranking Worker computes hot scores in the background, Elasticsearch indexes posts, comments, and subreddits for full-text search, and lazy comment pagination handles deep conversation trees.",
        components: [
          "Kafka (post-events, comment-events, vote-events, award-events topics)",
          "Redis (vote counts, user vote state, feed sorted sets)",
          "Ranking Worker for hot, best, and controversial recomputation",
          "Elasticsearch (full-text search indexing across posts, comments, and subreddits)",
          "Read replicas for post and comment read offloading",
        ],
        trigger:
          "Peak traffic reaching 30,000 votes per second overwhelms synchronous database writes, and front-page posts with 5,000 comments breach the 500ms load SLO",
      },
      {
        phase: "Phase 3: Reddit Scale and Regional Edge (10M to 50M DAU)",
        description:
          "Shard PostgreSQL horizontally by subreddit_id for community metadata and posts, and by post_id for comments. CDN edge nodes cache popular subreddit feeds with a 30-second TTL. The home feed merge job scales horizontally across user shards, proactively refreshing only active users while lazily rebuilding inactive feeds on read. An automated moderation pipeline processes Kafka events for spam and toxicity. Multi-region read replicas accelerate regional read traffic while all vote mutations and writes route to the primary region to strictly uphold the one-vote-per-user invariant without distributed transaction overhead.",
        components: [
          "Subreddit-id sharded PostgreSQL database tier (posts by subreddit_id, comments by post_id)",
          "CDN edge cache for hot subreddit feeds",
          "Moderation pipeline (spam ML and AutoModerator rules)",
          "Vote fraud detection (rate limits, shadow banning)",
          "Cross-AZ Redis cluster with hot-key replication",
        ],
        trigger:
          "Durable growth of about 57 GB per day (about 21 TB per year before indexes and replicas) necessitates archiving of old posts and votes, single-region feed generation fails to sustain 50M DAU load, and cross-border regulatory policies require regional data residency",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Subreddit feed load p99",
          target: "< 200ms",
          rationale:
            "Ensures the front page loads in under 200ms by serving requests from Redis ZREVRANGE on feed:sub:{id}:hot with CDN edge caching for anonymous users",
        },
        {
          metric: "Comment thread load p99 (200 top-level + depth=5)",
          target: "< 500ms",
          rationale:
            "Achieved by querying the materialized path index on (post_id, path) paired with Redis score caches for instant vote counter display",
        },
        {
          metric: "Vote accept latency p99",
          target: "< 50ms",
          rationale:
            "The synchronous path performs an atomic Redis Lua CAS state transition and publishes to Kafka with acks=all, returning within 50ms while PostgreSQL durable batch persistence runs asynchronously off the critical path",
        },
        {
          metric: "Vote count staleness",
          target: "< 5 seconds p99",
          rationale:
            "Users tolerate minor propagation delays on vote scores, but latency exceeding 5 seconds impairs real-time conversation feedback",
        },
        {
          metric: "Availability (read path)",
          target: "99.99%",
          rationale:
            "Provides resilient platform availability by serving slightly stale Redis rankings as a graceful degradation fallback during ranking worker restarts",
        },
      ],
      incidents: [
        {
          scenario: "Viral post drives 10x vote spike on one entity",
          detection:
            "Per-key Redis QPS alert triggered on score:post:{id} accompanied by growing Kafka partition lag on vote-events",
          mitigation:
            "Promote the viral post key to a replicated hot-key tier, enable in-process vote coalescing on gateway nodes, and shed recalculation tasks for posts outside the top 100K cache",
        },
        {
          scenario: "Ranking worker stalled",
          detection:
            "Consumer metric ranking_worker_lag_seconds exceeds 60 seconds and hot feeds appear noticeably stale compared to the new sort order",
          mitigation:
            "Scale up consumer group worker instances, serve cached Redis sorted sets, and temporarily pause expensive controversial recomputation until lag clears",
        },
        {
          scenario: "Comment tree load timeout on 10K+ comment post",
          detection:
            "Comment Service p99 latency exceeds 500ms with slow query alerts logged on idx_post_path",
          mitigation:
            "Enforce lazy loading capped at 200 top-level comments, route comment read traffic to database replicas, and cache frequently expanded comment branches in Redis with a short TTL",
        },
        {
          scenario: "Vote double-count bot attack",
          detection:
            "Abnormal vote frequency per user identifier and repetitive access signatures observed on user_votes:{user_id}:* keys",
          mitigation:
            "Enforce a strict limit of 100 votes per minute per account, atomic Lua CAS deduplication, shadow-ban confirmed bot accounts, and reconcile Redis counter values against durable PostgreSQL user_votes state",
        },
      ],
      costDrivers: [
        "PostgreSQL storage: 35 GB/day of new content (5M posts x 2 KB + 50M comments x 500 B) plus about 22 GB/day of first-vote rows, before indexes and replicas",
        "Redis memory: about 1.3 TB of 30-day vote-state keys (13.5B x ~100 B), about 350 GB of 7-day counter dedupe keys (3.5B x ~100 B), the 1 GB hot post cache and feed sorted sets capped at 1,000 posts per subreddit and sort",
        "Kafka throughput: vote-events dominates at 500M messages/day (555M total write events/day)",
        "Elasticsearch indexing: multi-index ingestion across posts, comments, and subreddits (~55M daily submissions)",
      ],
      multiRegion:
        "Deploy within a primary write region using cross-availability-zone PostgreSQL and Redis clusters. Introduce a global CDN for read-heavy public subreddit feeds before introducing multi-region write infrastructure. When daily active users exceed 50M, shard the database by subreddit_id for posts and post_id for comments, while home feed aggregation reads from regional Redis replicas. All vote mutation traffic routes to the primary region to strictly guarantee one vote per user without distributed lock overhead or multi-master conflict resolution. Regional read replicas provide low-latency reads for public feeds and comment trees.",
    },
  },
  title: "Design a Threaded Discussion Forum (Reddit)",
  order: 10,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Core discussion capabilities include community creation, rich content publishing, deeply nested comment conversations, voting, and personalized feed generation:
          </p>
          <ul>
            <li><strong>Subreddits</strong>: Create, discover, and join topic-based interest communities.</li>
            <li><strong>Posts</strong>: Submit text posts, links, images, and videos with community-specific flair tags.</li>
            <li><strong>Comments</strong>: Engage in deeply nested, threaded discussions represented as a conversation tree.</li>
            <li><strong>Voting</strong>: Cast upvotes and downvotes on posts and comments to signal relevance and quality.</li>
            <li><strong>Ranking</strong>: View community feeds sorted by Hot, New, Top, Rising, and Controversial.</li>
            <li><strong>User Karma</strong>: Accumulate an aggregate reputation score derived from upvotes and downvotes received.</li>
            <li><strong>Home Feed</strong>: Consume an aggregated, personalized feed assembling top posts from subscribed subreddits.</li>
            <li><strong>Search</strong>: Discover relevant posts, comments, and subreddits through full-text search.</li>
            <li><strong>Moderation</strong>: Subreddit moderators manage content by removing policy-violating items and banning repeat offenders.</li>
            <li><strong>Awards and Gilding</strong>: Reward standout posts and comments with premium community awards.</li>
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
          <p>
            Comment tree reads and high-volume vote aggregation present significantly tougher scalability challenges than post creation. Your interviewer will ask which ranking mode (hot, new, or top) you optimize for first, because each implies different precomputation intervals and cache key structures.
          </p>
          <ul>
            <li><strong>High Availability</strong>: Maintain 99.99% uptime for core browsing and voting interactions.</li>
            <li><strong>Low Latency</strong>: Front page loads in under 200 ms p99, while comment threads load in under 500 ms p99.</li>
            <li><strong>Scalability</strong>: Support 50M+ daily active users and millions of new posts and comments daily.</li>
            <li><strong>Read-Heavy Workload</strong>: Accommodate a 100:1 read-to-write traffic ratio across feeds and discussion threads (555M writes/day, 55.5B reads/day, ~642,360 avg read QPS, ~1.5M peak QPS).</li>
            <li><strong>Eventual Consistency</strong>: Allow displayed vote totals and karma scores to remain slightly stale while strictly preventing duplicate voting via atomic Redis CAS transitions and authoritative database unique keys.</li>
            <li><strong>Deep Comment Trees</strong>: Gracefully navigate viral threads containing over 10,000 comments nested more than 20 levels deep.</li>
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
          <p>
            Evaluating write volume, read-to-write distribution, and vote velocity indicates whether ranking scores should be computed synchronously on read or precalculated in background queues:
          </p>
          <CapacityTable rows={capacityRows} />
          <p className="text-sm text-muted mt-2">
            <strong>Read Workload &amp; Feed Merge Sizing</strong>: At 50M DAU, total write volume across posts (5M), comments (50M), and votes (500M) reaches 555M writes/day (~6,424 writes/sec average, 35,000 peak). With a 100:1 read-to-write browsing ratio, total read traffic reaches 55.5 Billion reads/day (~642,360 average read QPS, peaking at ~1.5M QPS). Feed reads account for ~40% (~257K QPS), comment thread loads account for ~50% (~321K QPS), and search/user reputation lookups represent ~10% (~64K QPS). Over 95% of feed and score reads hit Redis and CDN edge tiers directly. Rebuilding home feeds for all 50M users every 5 minutes would require an impossible 166,667 merges/sec. Instead, proactive merges are strictly bounded to the active user window (~2.5M users active in the last 15 minutes), requiring only ~8,300 merges/sec across horizontally sharded feed workers, while inactive users are rebuilt lazily on demand. Each merge reads 50 subreddit sorted sets, so that is about 417K Redis reads/sec on top of direct reads. Durable storage grows by about 57 GB/day (35 GB of content plus about 22 GB of first-vote rows), and the Redis vote-state keys (about 1.3 TB) and counter dedupe keys (about 350 GB) are the largest memory costs.
          </p>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              In an interview, clarify hot, new, and top ranking upfront because each sort mode requires its own precomputed Redis sorted set. New ranking is strictly chronological by creation timestamp and does not require worker recomputation.
            </p>
          </div>
          <p>
            The architecture navigates three critical paths: post creation (validating metadata, storing media in S3, persisting to PostgreSQL sharded by <code>subreddit_id</code>, and emitting <code>post-events</code> to Kafka), vote ingestion (atomic Redis Lua CAS state transition, publishing to Kafka with <code>acks=all</code>, and asynchronous batch persistence to PostgreSQL <code>user_votes</code>), and feed serving (reading precomputed hot scores from Redis sorted sets per subreddit, bounded active home-feed merges, and lazy-loading nested comment trees on demand).
          </p>
          <p>
            Comments form a hierarchical tree modeled with materialized paths sharded by <code>post_id</code>, avoiding the trap of loading deep 10,000-comment threads in a single query. Hot ranking evaluates time-decayed logarithmic scores updated on vote events rather than on every user read. Meanwhile, the home feed aggregates content from subscribed subreddits by fetching the top 25 hot posts from each community and executing a bounded k-way merge ordered by normalized score.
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
            Threaded comments and voting represent the core architectural challenges of the system. We explore ranking algorithms and cache key designs first, followed by comment tree storage and asynchronous vote aggregation.
          </p>
          <section>
            <h3>Post Service</h3>
            <p>Handles post authoring, validation, media ingestion, and event broadcasting:</p>
            <ul>
              <li><strong>Create post</strong>: Validates content length and mandatory subreddit flair, uploads media attachments to S3, persists the record to PostgreSQL (sharded by <code>subreddit_id</code>), and publishes a <code>post-events</code> message to Kafka.</li>
              <li><strong>Post types</strong>: Text, link, image, and video submissions, each stored with type-specific metadata schemas.</li>
              <li><strong>Flair</strong>: Enforces per-subreddit tag taxonomies such as Discussion, Question, or News.</li>
              <li><strong>Cross-posting</strong>: Creates an independent post record in the target subreddit referencing the original through <code>crosspost_parent_id</code>. Vote scores, comments, and community moderation remain fully isolated.</li>
              <li><strong>Awards &amp; gilding</strong>: Handles community awards via <code>giveAward</code>, validating user coin balance, recording the transaction in the <code>awards</code> table, incrementing <code>posts.award_count</code>, updating Redis awards hash caches, and publishing an <code>award-events</code> message to Kafka.</li>
              <li><strong>Soft delete &amp; removal</strong>: Preserves tombstone records to maintain comment tree referential integrity, replacing the author name and content body with &quot;[deleted]&quot;. Emits a <code>post-events</code> removal message that triggers eviction from Redis sorted sets (<code>ZREM</code>), invalidation of cached home feeds, purging of CDN edge cache tags, and de-indexing from Elasticsearch.</li>
            </ul>
          </section>

          <section>
            <h3>Subreddit Service</h3>
            <p>Manages community lifecycles, subscriber memberships, access policies, and moderation tooling:</p>
            <ul>
              <li><strong>Community lifecycle</strong>: Oversees subreddit creation, customizable community rules, moderator assignments, and user ban enforcement.</li>
              <li><strong>Membership tracking</strong>: Maintains the <code>user_subreddits</code> relationship table, which the Feed Service queries to assemble personalized home feeds.</li>
              <li><strong>Access control</strong>: Supports public browsing, restricted posting where only approved contributors publish, and private invite-only subreddits.</li>
              <li><strong>Moderator actions</strong>: Provides interfaces to remove policy-violating posts and comments, ban bad actors, pin announcements, and configure AutoModerator regex filters.</li>
            </ul>
          </section>

          <section>
            <h3>Comment Service</h3>
            <p>Orchestrates comment lifecycle operations, tree indexing, and branch retrieval:</p>
            <ul>
              <li><strong>Materialized path storage</strong>: Encodes lineage hierarchy using dotted string paths formatted with fixed-width 6-character zero-padded base-36 segments such as <code>000001.000003.000007</code> where depth is directly derived from string segment count.</li>
              <li><strong>Concurrent sibling allocation</strong>: Allocates the next monotonic sibling segment under the parent using an atomic per-parent sequence (such as Redis counter <code>seq:comment:{'{'}parent_id{'}'}</code> or PostgreSQL atomic counter <code>UPDATE comments SET child_seq = child_seq + 1 WHERE comment_id = ? RETURNING child_seq</code>). For root comments, it allocates from <code>seq:post:{'{'}post_id{'}'}</code>. Sibling segments are formatted as fixed-width 6-character zero-padded base-36 identifiers (such as <code>000001</code>, <code>000002</code>, <code>00000Z</code>), which support about 2.18B (36 to the 6th power) siblings per parent while preserving strict ASCII lexicographical sort order. Appending this segment to the parent&apos;s path (<code>parent.path + &apos;.&apos; + allocated_segment</code>) ensures concurrent replies to the same parent receive distinct non-colliding paths without race conditions. The Redis counter is only an allocator, so a unique index on <code>(post_id, path)</code> is the real guard, and after a counter loss the allocator is reseeded from the highest existing child segment before accepting replies. The PostgreSQL variant locks the parent row for each reply, so a very hot parent comment serializes its replies on that row, which is another reason to prefer the Redis counter.</li>
              <li><strong>Sorting modes &amp; ranking consistency</strong>: Supports best sorting using materialized <code>wilson_score</code>, top sorting by net score, new sorting by timestamp, and controversial sorting using materialized <code>controversial_score</code>. Top-level comments (<code>depth = 0</code>) are queried using <code>idx_post_wilson</code> (<code>ORDER BY wilson_score DESC</code>) or <code>idx_post_controversial</code> (<code>ORDER BY controversial_score DESC</code>), while child branches are fetched by path prefix (<code>WHERE post_id = ? AND path LIKE &apos;000001.000003.%&apos;</code>). Within a branch, <code>path</code> order is creation order and doubles as a stable pagination cursor. A single SQL query with <code>ORDER BY path, score</code> does not produce a Wilson-sorted tree because children must stay grouped under their parents. So Comment Service fetches the rows for the requested depth and window, then sorts the siblings under each parent in memory by the requested sort (Wilson for best) before building the response tree.</li>
              <li><strong>Lazy loading</strong>: Returns top-level comments first and fetches nested reply subtrees on demand using cursor pagination on the path prefix.</li>
              <li><strong>Awards &amp; gilding</strong>: Bestows awards on comment nodes via <code>giveAward</code>, persisting to the <code>awards</code> table, incrementing <code>comments.award_count</code>, and dispatching an <code>award-events</code> message to Kafka.</li>
              <li><strong>Soft delete</strong>: When a comment is removed, if it has child replies, its content is masked to &quot;[deleted]&quot; and <code>is_removed = true</code> to preserve path continuity for descendant replies, whereas a leaf node with no replies can simply be pruned.</li>
            </ul>
          </section>

          <section>
            <h3>Comment Tree Storage: Architectural Approaches</h3>
            <p>Modeling deeply nested comment trees requires balancing write latency against complex hierarchical reads:</p>

            <h4>Approach 1: Adjacency List (Simple Writes, Slow Deep Traversal)</h4>
            <CodeBlock language="sql" code={`-- Schema: comments (comment_id, post_id, parent_comment_id, ...)
-- Retrieving the full tree requires recursive CTEs or iterative round trips`} />

            <h4>Approach 2: Materialized Path (Recommended)</h4>
            <CodeBlock language="sql" code={`-- Schema: comments (comment_id, post_id, path, child_seq, wilson_score, controversial_score, ...)
-- path = "000001.000003.000007.00000F" (ordered lineage from root in 6-character base-36 segments)
-- Retrieve subtree: WHERE post_id = ? AND path LIKE '000001.000003.%'
-- Sorting by path yields pre-order traversal for natural UI rendering`} />

            <h4>Approach 3: Nested Set Model (Fast Reads, Heavy Write Amplification)</h4>
            <CodeBlock language="sql" code={`-- Schema: comments (comment_id, post_id, lft, rgt, ...)
-- Retrieve all descendants: WHERE lft > parent.lft AND rgt < parent.rgt
-- Inserting a comment requires locking and updating lft and rgt boundaries across the table`} />

            <h4>Approach 4: Closure Table (Flexible Queries, O(Depth) Insert Cost)</h4>
            <CodeBlock language="sql" code={`-- Schema: comment_tree (ancestor_id, descendant_id, depth)
-- Stores one row for every ancestor-descendant pairing
-- Enables fast traversal but incurs O(depth) record inserts for every reply`} />

            <p><strong>Recommendation</strong>: Adopt the <strong>Materialized Path</strong> pattern for a Reddit-scale system. It delivers efficient single-query subtree reads, simple append writes, and natural hierarchical sorting without recursive query overhead.</p>
          </section>

          <section>
            <h3>Vote Service</h3>
            <p>Processes high-throughput vote traffic while preventing write contention on relational rows:</p>
            <ul>
              <li><strong>Throughput challenge</strong>: Ingesting 500M votes per day generates intense write contention (about 5,800 votes/sec average, 30,000 peak) when thousands of users interact with the same viral post simultaneously.</li>
              <li><strong>Atomic Lua CAS transition</strong>: Concurrent requests from the same user cannot both pass the Redis check. The Vote Service executes an atomic Lua script against <code>user_votes:{'{'}user_id{'}'}:{'{'}entity_type{'}'}:{'{'}entity_id{'}'}</code>:
                <ul>
                  <li><strong>Same direction</strong>: Returns an idempotent no-op without mutating state or re-emitting events.</li>
                  <li><strong>New vote (was 0 or nil)</strong>: Atomically sets the new direction (<code>1</code> or <code>-1</code>) with a 30-day sliding TTL and generates net delta <code>+1</code> or <code>-1</code>.</li>
                  <li><strong>Changed vote (direction flip)</strong>: Atomically replaces the old direction with the new direction and calculates net delta (<code>+1</code> to <code>-1</code> is <code>-2</code>, while <code>-1</code> to <code>+1</code> is <code>+2</code>).</li>
                  <li><strong>Removed vote (direction 0)</strong>: Atomically deletes the key and calculates net delta (<code>+1</code> to <code>0</code> is <code>-1</code>, while <code>-1</code> to <code>0</code> is <code>+1</code>).</li>
                </ul>
              </li>
              <li><strong>Durable source of truth &amp; TTL fallback</strong>: Redis user-vote state acts as a fast serving and deduplication cache. PostgreSQL <code>user_votes</code> is the durable source of truth. Keys live 30 days and are rewritten on every vote, so for an entity younger than 30 days a missing key means no prior vote. Only votes on entities older than 30 days (a small share of traffic, since most votes land in the first days of a post) check PostgreSQL first, which keeps the database off the hot path. The composite primary key <code>(user_id, entity_type, entity_id)</code> in PostgreSQL serves as the immutable authoritative backstop.</li>
              <li><strong>Redis + Kafka failure semantics</strong>:
                <ol>
                  <li>The service applies the atomic CAS state change tentatively in Redis.</li>
                  <li>It publishes an event payload to Kafka <code>vote-events</code> with <code>acks=all</code>: <code>{'{'} event_id, user_id, entity_type, entity_id, old_direction, new_direction, delta, timestamp {'}'}</code>.</li>
                  <li>Kafka producer timeouts are treated as ambiguous outcomes, where <code>event_id</code>-based consumer idempotency makes replay or duplicate publication safe. The service reconciles Redis serving state with the durable event stream rather than assuming a timeout means the event was never committed. On definite pre-publish errors (such as local payload validation failure or client-side connection drops before dispatch), tentative Redis state is rolled back immediately and an HTTP 503 error is returned.</li>
                  <li>On publication acknowledgement, the service immediately returns HTTP 200 with <code>{'{'} accepted: true, voteState: new_direction, eventId, approximateScore {'}'}</code>. Authoritative score updates remain strictly asynchronous.</li>
                </ol>
              </li>
              <li><strong>Downstream consumer processing &amp; delta idempotency</strong>:
                <ul>
                  <li><code>vote-db-writer</code>: Transactionally deduplicates incoming events by <code>event_id</code> against the durable PostgreSQL <code>processed_events</code> table (enforced by <code>PRIMARY KEY (consumer_group, event_id)</code>) prior to upserting <code>user_votes</code> and executing <code>UPDATE posts/comments SET score = score + delta</code>. It first coalesces each batch per entity, so 1,000 votes on a viral post become one row update, and it derives the delta from the stored previous direction inside the same transaction, so even a lost dedupe row or a Redis key lost in a failover cannot double count. This ensures Kafka replays or consumer retries across the full 7-day retention window never apply duplicate score deltas.</li>
                  <li><code>vote-counter</code>: Enforces fast-path event idempotency in Redis using an atomic check-and-set with a 7-day TTL matching Kafka topic retention (<code>SET processed_events:counter:{'{'}event_id{'}'} 1 EX 604800 NX</code>), backed by the durable PostgreSQL <code>processed_events</code> ledger on cache miss. If the event has already been recorded, counter application is skipped. Otherwise, it applies net delta increments to Redis score hashes at <code>score:{'{'}entity_type{'}'}:{'{'}entity_id{'}'}</code> via <code>HINCRBY</code>. The Redis counter cache is explicitly non-authoritative and continuously reconciled against PostgreSQL durable scores.</li>
                </ul>
              </li>
              <li><strong>Cache reconstruction</strong>: If Redis is lost, vote counts and user vote states are reconstructed from PostgreSQL <code>user_votes</code> or replayed from the Kafka <code>vote-events</code> log for events still inside its 7-day retention (the topic is not compacted).</li>
            </ul>
          </section>

          <section>
            <h3>Ranking Algorithms: Deep Dive</h3>
            <p>Reddit relies on distinct scoring algorithms tailored to content types and freshness requirements:</p>

            <h4>Hot Ranking (Time-Decayed Post Scoring)</h4>
            <CodeBlock language="python" code={hotScoreFn} />
            <ul>
              <li><strong>Time dominance</strong>: Time is the primary ranking factor. A post published 12.5 hours earlier requires 10 times more net upvotes to maintain parity with a brand-new post.</li>
              <li><strong>Logarithmic scale</strong>: Moving from 10 to 100 net votes contributes the exact same score increment as moving from 100 to 1,000 net votes, preventing popular threads from permanently dominating the front page.</li>
            </ul>

            <h4>Wilson Score (&quot;Best&quot; Comment Ranking)</h4>
            <CodeBlock language="python" code={wilsonScoreFn} />
            <ul>
              <li><strong>Confidence interval lower bound</strong>: Solves the imbalance where a comment with a single upvote (100% positive) would otherwise rank above a proven comment with 100 upvotes and 1 downvote (99% positive).</li>
              <li><strong>Sample size weighting</strong>: Calculates the lower bound of the 95% confidence interval for a Bernoulli parameter, stored in the materialized <code>wilson_score</code> column so that comments with larger sample sizes rank higher when their positive ratio is solid.</li>
            </ul>

            <h4>Controversial Ranking</h4>
            <CodeBlock language="python" code={controversialScoreFn} />
            <p className="text-sm text-muted mt-2">
              Evaluates total vote volume balanced against the ratio of minority to majority votes (<code>(ups + downs) * (min(ups, downs) / max(ups, downs))</code>, a simplified variant of the published formula, which raises the magnitude to the power of the balance), surfacing discussions with intense engagement and an even upvote/downvote split. For comments, this metric is materialized in the <code>comments.controversial_score</code> column and indexed with <code>idx_post_controversial</code> for efficient depth-0 subtree queries.
            </p>

            <h4>Rising Ranking (Velocity of Fresh Posts)</h4>
            <CodeBlock language="python" code={risingScoreFn} />
            <p className="text-sm text-muted mt-2">
              Measures short-term engagement acceleration for posts submitted within the last 6 to 12 hours. Unlike Hot ranking (which applies logarithmic scaling across cumulative votes, where each 12.5 hours of age costs about 10x in net votes) or Top ranking (which tallies raw vote totals over fixed windows), Rising surfaces breakout discussions before they accumulate large aggregate totals. The Ranking Worker computes rising scores every 60 to 120 seconds and maintains the <code>feed:sub:{'{'}subreddit_id{'}'}:rising</code> sorted set in Redis.
            </p>

            <h4>New Ranking (Strict Chronological Ordering)</h4>
            <p className="text-sm text-muted mt-2">
              New ranking is strictly timestamp-based (using <code>created_at</code> epoch milliseconds or Snowflake ID timestamps). It is written once during post creation into <code>feed:sub:{'{'}subreddit_id{'}'}:new</code> and does not require continuous score recalculation by background ranking workers.
            </p>
          </section>

          <section>
            <h3>Ranking Worker</h3>
            <p>Asynchronously consumes event streams and recalculates ranking metrics without blocking the vote ingestion pipeline:</p>
            <ul>
              <li><strong>Event stream consumption</strong>: Subscribes to Kafka <code>vote-events</code> and <code>post-events</code> topics across dedicated consumer groups.</li>
              <li><strong>Score recalculation</strong>: Periodically recomputes logarithmic hot scores, short-term rising velocity, comment Wilson scores, and controversial scores. New sorting is strictly timestamp-based and bypassed by the scoring worker.</li>
              <li><strong>Sorted set publication</strong>: Each sorted set is capped at 1,000 posts, and deeper pages fall back to the PostgreSQL indexes. Top uses one key per time window (hour, day, week, month, year, all) rebuilt on a schedule. It updates Redis sorted sets including <code>feed:sub:{'{'}subreddit_id{'}'}:hot</code>, <code>feed:sub:{'{'}subreddit_id{'}'}:rising</code>, <code>feed:sub:{'{'}subreddit_id{'}'}:top</code>, and <code>feed:sub:{'{'}subreddit_id{'}'}:controversial</code>.</li>
              <li><strong>Asynchronous justification</strong>: A viral post receiving 30,000 votes per second cannot execute database row updates synchronously, meaning that offloading recalculation to background workers guarantees consistent API latencies.</li>
            </ul>
          </section>

          <section>
            <h3>Feed Service</h3>
            <p>
              Assembles personalized feeds by aggregating content across communities a user follows while strictly bounding compute overhead at 50M DAU:
            </p>
            <ul>
              <li><strong>Active user bounding</strong>: Rather than refreshing all 50M users every 5 minutes (which would require 166,667 merges/sec), background merges are bounded strictly to the active user window (~2.5M users active within a 15-minute sliding window), requiring only ~8,300 merges/sec across horizontally sharded feed workers.</li>
              <li><strong>Lazy recomputation for inactive users</strong>: Inactive users are not refreshed proactively, so their feeds are recomputed lazily on demand when they open the application.</li>
              <li><strong>Bounded candidate pool</strong>: The merge job evaluates the user&apos;s top 50 subscribed subreddits, fetching the top 25 hot posts from each community&apos;s Redis sorted set (capping candidate IDs at 1,250). It interleaves posts by normalized hot score rather than naive alternation.</li>
              <li><strong>Deduplication &amp; caching</strong>: Deduplicates cross-posts using <code>crosspost_parent_id</code> and caches the assembled feed at <code>feed:home:{'{'}user_id{'}'}</code> with a 300-second TTL.</li>
              <li><strong>Stale-while-revalidate</strong>: If a cached feed expires during a user request, the stale feed is served immediately while an asynchronous task regenerates the fresh feed in the background.</li>
              <li><strong>Membership changes</strong>: Joining or leaving a subreddit invalidates or marks the user&apos;s home feed cache dirty, prompting a refreshed merge on the next view.</li>
            </ul>
          </section>

          <section>
            <h3>Search Service (Elasticsearch)</h3>
            <p>Powers full-text exploration across forum posts, comments, and community directories:</p>
            <ul>
              <li><strong>Multi-index architecture &amp; shard routing</strong>: Community-scoped queries hit one shard through routing, while global search fans out to every shard of the posts index. It segregates documents across <code>posts_index</code>, <code>comments_index</code>, and <code>subreddits_index</code>. Posts are routed by <code>subreddit_id</code> to isolate community-scoped queries to a single shard, comments are routed by <code>post_id</code> to co-locate discussion trees, and subreddits use edge-ngram analyzers for instant prefix autocomplete.</li>
              <li><strong>Query capabilities &amp; ranking</strong>: Executes BM25 full-text scoring with title boosts, faceted filtering by community, author, post type, and creation time ranges, supporting sorting by relevance, recency (<code>new</code>), or net engagement (<code>top</code>).</li>
              <li><strong>Asynchronous pipeline (<code>search-indexer</code>)</strong>: A dedicated Kafka consumer group consumes <code>post-events</code>, <code>comment-events</code>, and subreddit metadata to update Elasticsearch indices in near real time. Content removals and soft deletions immediately mark documents unavailable or purge them from search results.</li>
            </ul>
          </section>

          <section>
            <h3>Moderation Pipeline</h3>
            <p>Processes content events asynchronously through automated inspection models and community review workflows:</p>
            <ul>
              <li><strong>Spam detection model</strong>: Evaluates incoming posts for link farming, automated bot phrase repetition, and abnormal new-account posting velocity.</li>
              <li><strong>Toxicity classification</strong>: Flags abusive or harassing content for immediate human review or automated quarantine.</li>
              <li><strong>AutoModerator engine</strong>: Evaluates custom per-subreddit regular expressions and karma thresholds, automating actions such as filtering forbidden keywords or enforcing minimum account age.</li>
              <li><strong>Moderation queue</strong>: Aggregates user-submitted flags into a prioritized triage queue for community volunteer moderators.</li>
              <li><strong>Automated enforcement &amp; propagation</strong>: When content is removed by moderators or automated classifiers, a removal event is published. Downstream consumers immediately remove the item from Redis ranked sorted sets (<code>ZREM</code>), invalidate active home feeds, purge CDN cache tags, and de-index the item in Elasticsearch.</li>
            </ul>
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>The event bus decouples write-path producers from background consumers, absorbing traffic spikes seamlessly:</p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
          <p>
            RESTful API contracts and TypeScript domain signatures for post publication, comment tree retrieval, voting, and community feed queries:
          </p>

          <section>
            <h3>Client API Signatures</h3>
            <p>TypeScript interfaces defining operational signatures and parameters across services:</p>
            <CodeBlock language="typescript" code={forumApiSignatures} />
          </section>

          <section>
            <h3>Create Post</h3>
            <p>Publishes a new discussion thread or media reference within a specific subreddit:</p>
            <CodeBlock language="http" code={createPostExample} />
          </section>

          <section>
            <h3>Get Post with Comments</h3>
            <p>Retrieves a post and its associated comment tree with cursor pagination:</p>
            <CodeBlock language="http" code={getPostExample} />
          </section>

          <section>
            <h3>Vote on Entity</h3>
            <p>Submits or clears a vote on a target post or comment:</p>
            <CodeBlock language="http" code={voteExample} />
          </section>

          <section>
            <h3>Get Subreddit Feed</h3>
            <p>Fetches a paginated, ranked feed of posts within a community:</p>
            <CodeBlock language="http" code={getSubFeedExample} />
          </section>

          <section>
            <h3>Add Comment</h3>
            <p>Appends a root comment or a reply to an existing comment tree:</p>
            <CodeBlock language="http" code={addCommentExample} />
          </section>

          <section>
            <h3>Give Award</h3>
            <p>Bestows a community award or gilding on a post or comment:</p>
            <CodeBlock language="http" code={giveAwardExample} />
          </section>

          <section>
            <h3>Search Content</h3>
            <p>Executes multi-entity full-text queries across posts, comments, and subreddits:</p>
            <CodeBlock language="http" code={searchContentExample} />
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
          <p>
            Relational storage with materialized path indexes models comment hierarchies, while Redis sorted sets and hash structures power high-speed voting counters and feed ranking.
          </p>
          <section>
            <h3>PostgreSQL: Posts (Sharded by subreddit_id)</h3>
            <p>Relational table storing post metadata, community ownership, and precomputed ranking scores:</p>
            <CodeBlock language="sql" code={postsSchema} />
          </section>

          <section>
            <h3>PostgreSQL: Comments (Materialized Path, Sharded by post_id)</h3>
            <p>Encodes hierarchical tree relationships in a dotted string path for single-query subtree retrieval:</p>
            <CodeBlock language="sql" code={commentsSchema} />
          </section>

          <section>
            <h3>PostgreSQL: User Votes (Authoritative Source of Truth)</h3>
            <p>Durable relational table enforcing the one-vote-per-user-per-entity invariant via a composite primary key:</p>
            <CodeBlock language="sql" code={userVotesSchema} />
          </section>

          <section>
            <h3>PostgreSQL: Awards (Gilding and Community Appreciation)</h3>
            <p>Durable relational ledger storing awards and coins bestowed on posts and comments:</p>
            <CodeBlock language="sql" code={awardsSchema} />
          </section>

          <section>
            <h3>PostgreSQL: Consumer Deduplication Ledger</h3>
            <p>Durable idempotency table preventing duplicate processing across Kafka consumer replays:</p>
            <CodeBlock language="sql" code={processedEventsSchema} />
          </section>

          <section>
            <h3>Elasticsearch: Search Indices and Routing</h3>
            <p>Multi-index mappings and shard routing configurations across posts, comments, and subreddits:</p>
            <CodeBlock language="yaml" code={elasticsearchIndexSchema} />
          </section>

          <section>
            <h3>Querying Comment Tree</h3>
            <p>Executes root comment selection and prefix-based subtree expansion:</p>
            <CodeBlock language="sql" code={commentQueryExample} />
          </section>

          <section>
            <h3>Redis: Vote Counts, Awards &amp; User Votes</h3>
            <p>In-memory hashes and strings managing real-time counter updates, awards tallies, fast deduplication, and idempotency:</p>
            <CodeBlock
              language="yaml"
              code={`# Score and Counter Cache (per post)
Key:     score:post:{post_id}
Type:    Hash
Fields:
  upvotes: 150
  downvotes: 3
  score: 147
  hot_score: 14721.3046

# Score and Counter Cache (per comment)
Key:     score:comment:{comment_id}
Type:    Hash
Fields:
  upvotes: 42
  downvotes: 2
  score: 40
  wilson_score: 0.881

# Awards Cache (per post or comment)
Key:     awards:{entity_type}:{entity_id}
Type:    Hash
Fields:
  silver: 12
  gold: 4
  platinum: 1
  helpful: 8
  total: 25

# User Vote State (fast serving deduplication cache)
Key:     user_votes:{user_id}:{entity_type}:{entity_id}
Type:    String
Value:   "1" (upvote) | "-1" (downvote)
TTL:     30 days (2,592,000 seconds, with cache misses falling back to PostgreSQL user_votes)

# Counter Consumer Dedup Key (fast-path idempotency matching 7-day Kafka retention)
Key:     processed_events:counter:{event_id}
Type:    String
Value:   "1"
TTL:     7 days (604,800 seconds, falling back to the PostgreSQL processed_events ledger)`}
            />
          </section>

          <section>
            <h3>Redis: Ranked Feeds</h3>
            <p>Sorted sets maintaining precomputed post rankings per subreddit and personalized home feeds:</p>
            <CodeBlock
              language="yaml"
              code={`# Subreddit Hot Feed (Precomputed Sorted Set)
Key:     feed:sub:{subreddit_id}:hot
Type:    Sorted Set
Members: post_id
Scores:  hot_score (recomputed asynchronously by Ranking Worker)

# Subreddit Rising Feed (Short-Term Velocity Sorted Set)
Key:     feed:sub:{subreddit_id}:rising
Type:    Sorted Set
Members: post_id
Scores:  rising_score (recomputed every 60-120 seconds for posts < 12 hours old)

# Subreddit New Feed (Chronological Sorted Set)
Key:     feed:sub:{subreddit_id}:new
Type:    Sorted Set
Members: post_id
Scores:  created_at (written once on post creation with no worker recomputation needed)

# Personalized Home Feed per Active User
Key:     feed:home:{user_id}
Type:    Sorted Set
Members: post_id
Scores:  normalized_hot_score
TTL:     300 seconds (5 minutes, rebuilt proactively for active users and lazily on read)`}
            />
          </section>

          <section>
            <h3>Kafka Topics</h3>
            <p>Event topics decoupling content mutations from downstream cache and search consumers:</p>
            <CodeBlock
              language="yaml"
              code={`kafka_topics:
  post-events:
    description: "Post creation, text and media updates, and soft deletions"
  comment-events:
    description: "Comment creation, nested replies, edits, and deletions"
  vote-events:
    description: "Upvotes, downvotes, and vote cancellations carrying old and new state"
  award-events:
    description: "Community awards and gilding carrying entity references, award types, and coin transactions"`}
            />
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
          <p>
            Mitigation strategies for vote manipulation, thread retrieval timeouts, and ranking staleness under high concurrency:
          </p>
          <section>
            <h3>General Resilience Matrix</h3>
            <ContentTable
              headers={["Concern", "Solution"]}
              rows={[
                {
                  concern: "Vote count accuracy",
                  solution:
                    "Replicated Kafka provides durable, replayable event storage under configured acknowledgement and replication guarantees (replication factor 3, min.insync.replicas 2, acks=all), while Redis counters are periodically reconciled against durable PostgreSQL totals",
                },
                {
                  concern: "Comment tree corruption",
                  solution:
                    "Materialized path storage with atomic per-parent sequence allocation prevents path collision and broken ancestor links",
                },
                {
                  concern: "Hot score staleness",
                  solution:
                    "Consumers recompute a post's hot score whenever its votes change, because the age term is fixed at creation, and a 5-minute sweep repairs anything missed",
                },
                {
                  concern: "Database hot spots on popular posts",
                  solution:
                    "Read replicas handle post text retrieval, while Redis absorbs high-throughput vote counter reads",
                },
                {
                  concern: "Ranking computation worker failure",
                  solution:
                    "Slightly stale rankings are served directly from Redis sorted sets to preserve platform availability during worker recovery",
                },
                {
                  concern: "Redis cache failure / cold start",
                  solution:
                    "Redis operates as an ephemeral serving layer, so if feed or counter caches are lost, subreddit feeds are rebuilt from PostgreSQL post indexes, vote counters from durable vote records, and home feeds lazily on the next user view",
                },
              ]}
            />
          </section>

          <section>
            <h3>Specific: Handling Vote Manipulation</h3>
            <p>Defenses designed to neutralize bot rings and automated upvoting campaigns:</p>
            <ul>
              <li><strong>Unique vote constraints</strong>: Strictly enforces one vote per user per entity using unique composite database primary keys on <code>(user_id, entity_type, entity_id)</code> and Redis user vote keys.</li>
              <li><strong>Rate limiting</strong>: Restricts user accounts to a maximum of 100 vote actions per minute to mitigate automated bot scripts.</li>
              <li><strong>Vote fuzzing</strong>: Introduces minor random score fluctuations on public displays to prevent bot creators from verifying whether their automated votes succeeded.</li>
              <li><strong>Shadow banning</strong>: Silently ignores votes from flagged abusive accounts so that bad actors receive successful HTTP responses while their input is excluded from score aggregation.</li>
              <li><strong>IP clustering detection</strong>: Identifies coordinated voting rings by flagging abnormal spikes in identical voting patterns emerging from shared IP subnets.</li>
            </ul>
          </section>

          <section>
            <h3>Specific: Redis &amp; Kafka Failure Recovery</h3>
            <p>Guarantees safe state recovery without data corruption or phantom mutations across serving and durable tiers:</p>
            <ul>
              <li><strong>Ambiguous timeout reconciliation</strong>: Definite pre-publish errors trigger immediate Redis rollback and an HTTP 503 error. For publish timeouts where broker commit status is ambiguous, the Vote Service avoids destructive rollback because downstream consumers use <code>event_id</code> deduplication to safely absorb retries or late deliveries, while background reconcilers ensure Redis serving keys match PostgreSQL durable state.</li>
              <li><strong>Event-level delta deduplication</strong>: While user-vote state upserts are naturally idempotent on <code>(user_id, entity_type, entity_id)</code>, relative score deltas are not. Both <code>vote-db-writer</code> (via transactional <code>processed_events</code> in PostgreSQL) and <code>vote-counter</code> (via Redis <code>SET processed_events:counter:{'{'}event_id{'}'} 1 EX 604800 NX</code>, matching Kafka&apos;s 7-day retention window with PostgreSQL ledger fallback on cache miss) deduplicate by <code>event_id</code> prior to applying score deltas, eliminating duplicate counter increments during Kafka partition rebalances or consumer replays. Redis counters remain non-authoritative and are periodically re-synchronized against PostgreSQL durable scores.</li>
              <li><strong>Authoritative database backstop</strong>: When Redis user vote keys expire after 30 days or evict under memory pressure, subsequent vote requests consult PostgreSQL <code>user_votes</code> on cache miss to rehydrate the state before applying any new transition.</li>
              <li><strong>Counter reconciliation</strong>: Background reconciliation jobs periodically compare Redis hash counters against the count of active rows in PostgreSQL <code>user_votes</code>, fixing any transient drift caused by ungraceful Redis failovers.</li>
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
          <p>
            Production patterns covering lazy comment loading, subreddit moderation tooling, cross-posting mechanics, hierarchical caching, and interview delivery strategies.
          </p>

          <section>
            <h3>Lazy Comment Loading and Deep Thread Pagination</h3>
            <p>Loading massive comment trees requires bounded queries and incremental UI hydration:</p>
            <ul>
              <li><strong>Top-level truncation</strong>: For posts with over 10,000 comments, the client initially fetches only the top 200 comments ranked by Wilson score at depth 0.</li>
              <li><strong>Subtree expansion</strong>: Expanding a discussion branch triggers a query filtering on the path prefix such as <code>WHERE post_id = ? AND path LIKE &apos;000001.000003.%&apos; LIMIT 50</code>, avoiding recursive CTE overhead entirely.</li>
              <li><strong>Reply indicators</strong>: Each comment record stores a precalculated reply count, prompting clients to display an interactive expansion link.</li>
              <li><strong>Cursor pagination</strong>: Deep threads use lexicographical cursor pagination over the path column to ensure stable pagination even as new replies arrive.</li>
            </ul>
          </section>

          <section>
            <h3>Subreddit Moderation Architecture</h3>
            <p>Empowers community moderators while automating high-volume policy enforcement:</p>
            <ul>
              <li><strong>Moderator capabilities</strong>: Tools to remove offending content, ban repeat offenders, establish community-specific submission guidelines, and configure automated filters.</li>
              <li><strong>AutoModerator rules engine</strong>: A deterministic rule evaluator matching regular expressions, account age thresholds, and minimum user karma requirements.</li>
              <li><strong>Prioritized triage queue</strong>: Aggregates community member reports into an actionable review queue prioritized by report severity and frequency.</li>
            </ul>
          </section>

          <section>
            <h3>Cross-Posting Architecture</h3>
            <p>Supports sharing discussions across multiple communities while keeping engagement isolated:</p>
            <ul>
              <li><strong>Independent records</strong>: A cross-post creates a new row in the posts table referencing the source content through <code>crosspost_parent_id</code>.</li>
              <li><strong>Engagement isolation</strong>: Vote scores, comment trees, and moderation actions remain fully independent within each subreddit.</li>
            </ul>
          </section>

          <section>
            <h3>Multi-Tier Caching Architecture</h3>
            <p>Tiered caching layers minimize origin database load across dynamic voting and feed retrieval paths:</p>
            <CodeBlock
              language="yaml"
              code={`# Multi-Tier Caching Hierarchy
l1_client_cache:
  target: "Mobile applications and web browsers"
  ttl: "60 seconds"
  purpose: "Local cache of rendered posts and optimistic user vote state"

l2_edge_cdn:
  target: "CDN edge servers"
  ttl: "30 seconds"
  purpose: "Public subreddit front-page feeds for unauthenticated visitors"

l3_redis_cluster:
  target: "Distributed in-memory Redis cluster"
  ttl: "300 seconds"
  purpose: "Ranked feed sorted sets, hot post score hashes, and user vote records"

l4_database:
  target: "PostgreSQL primary and read replica pool"
  ttl: "Durable storage"
  purpose: "Authoritative relational source of truth"`}
            />
          </section>

          <section>
            <h3>Related Problems and Concepts</h3>
            <p>
              Threaded discussion and feed ranking patterns connect directly to feed generation in{" "}
              <Link prefetch={false} href="/system-design/problems/06-news-feed-system" className="content-internal-link">
                Design a News Feed System
              </Link>{" "}
              and social timeline fan-out in{" "}
              <Link prefetch={false} href="/system-design/problems/08-twitter-timeline" className="content-internal-link">
                Design Twitter Timeline and Search
              </Link>
              . Direct messaging and chat infrastructure excluded from this scope is explored in{" "}
              <Link prefetch={false} href="/system-design/problems/07-real-time-chat" className="content-internal-link">
                Design a Real-Time Chat System
              </Link>
              , while high-volume vote counter scaling mirrors distributed counter designs in{" "}
              <Link prefetch={false} href="/system-design/problems/42-like-count-high-profile" className="content-internal-link">
                Like Count (High-Profile)
              </Link>
              . Review foundational concepts in{" "}
              <Link prefetch={false} href="/system-design/core-concepts/06-sql-vs-nosql" className="content-internal-link">
                SQL vs NoSQL
              </Link>
              ,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">
                Caching Patterns and Invalidation
              </Link>
              ,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">
                Sharding and Partitioning
              </Link>
              ,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">
                Redis Patterns for Interview Systems
              </Link>
              ,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">
                Back-of-the-Envelope Estimation
              </Link>
              , and{" "}
              <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">
                System Design Interview Patterns
              </Link>
              .
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-Minute Interview Strategy</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">
                  Prioritize core data structures and asynchronous decoupling before exploring staff-level moderation and anti-abuse mechanics.
                </p>
                <ul className="minute-cut-list">
                  <li>Requirements and Scope Definition (5 min)</li>
                  <li>Comment Tree Modeling: Materialized Path vs Adjacency List (6 min)</li>
                  <li>Asynchronous Vote Pipeline and Redis Counter Ingestion (5 min)</li>
                  <li>Ranking Algorithms and Redis Sorted Set Feed Generation (5 min)</li>
                  <li>Multi-Tier Caching, Edge CDN, and Fault Tolerance (4 min)</li>
                </ul>
              </li>
              <li>
                Clarify ranking models early by contrasting time-decayed logarithmic hot scores against Wilson confidence scoring for comments, establishing why each sort mode demands separate precomputation keys.
              </li>
              <li>
                Model comment trees with materialized paths in PostgreSQL, demonstrating how dot-separated lineage paths enable single-query subtree fetches while keeping inserts efficient.
              </li>
              <li>
                Structure the vote ingestion pipeline around Kafka and Redis atomic counters to avoid catastrophic row-level locking on popular threads in the relational database.
              </li>
              <li>
                Leverage Redis sorted sets per community and sort mode to achieve sub-millisecond in-memory lookups, ensuring platform-level p99 feed delivery under 200 ms while background workers handle asynchronous recomputations.
              </li>
              <li>
                Apply{" "}
                <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">
                  Back-of-the-Envelope Estimation
                </Link>{" "}
                to quantify write and read throughput: 50M daily active users submitting 5M posts, 50M comments, and 500M votes generate 555M write operations/day (~6,424/sec avg, 32K peak). At a 100:1 read-to-write ratio, total read traffic reaches 55.5B reads/day (~642K avg QPS), justifying asynchronous batching before hitting PostgreSQL and caching over 95% of reads in Redis and edge CDNs.
              </li>
              <li>
                Establish multi-layer caching across client, CDN, Redis, and database tiers, tailoring time-to-live expirations to the staleness tolerance of each sorting mode.
              </li>
              <li>
                Avoid the classic pitfall of calculating hot scores synchronously during feed read requests, which inevitably triggers p99 latency spikes on viral discussions.
              </li>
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
          <p>
            Key architectural decisions contrasting real-time vote ingestion pipelines, hierarchical tree storage engines, and algorithmic scoring mechanisms:
          </p>
          <section>
            <h3>Vote Counting: Redis INCR vs Database Counters vs Log-Based Aggregation</h3>
            <p>Managing over 500M daily votes across viral content requires balancing write concurrency, persistence durability, and query latency:</p>
            <p>Scale context: 500M votes/day, ~6,000/sec average and 30,000/sec peak. There are 555M total writes/day and 55.5B reads/day at a 100:1 read/write ratio.</p>
            <h4>Option 1: Direct Synchronous Database Updates</h4>
            <CodeBlock language="sql" code={`UPDATE posts SET score = score + 1 WHERE post_id = ?;`} />
            <p>Viral posts receiving thousands of concurrent votes lock rows. Severe database row-level locking degrades p99 latency, making this unviable for high-concurrency viral threads.</p>
            <h4>Option 2: Atomic Redis Lua CAS with Asynchronous Kafka Pipeline (Recommended)</h4>
            <p>The counter command is <code>HINCRBY score:post:{"{post_id}"} score {"{delta}"}</code>. User state uses an atomic Lua CAS on <code>user_votes:{"{user_id}"}:post:{"{post_id}"}</code> with a 30-day sliding TTL.</p>
            <ContentTable
              headers={["Vote transition", "Net delta"]}
              rows={[
                { transition: "0 to +1 (new upvote)", delta: "+1" },
                { transition: "0 to -1 (new downvote)", delta: "-1" },
                { transition: "+1 to -1 (flip to downvote)", delta: "-2" },
                { transition: "-1 to +1 (flip to upvote)", delta: "+2" },
                { transition: "+1 to 0 (cancel upvote)", delta: "-1" },
                { transition: "-1 to 0 (cancel downvote)", delta: "+1" },
              ]}
            />
            <p>The atomic Lua script prevents race conditions between concurrent requests from the same user. O(1) in-memory operations handle tens of thousands of updates per second with zero row locks, and an immediate 200/202 response returns accepted state while PostgreSQL persistence runs asynchronously.</p>
            <p>Definite pre-publish failures trigger Redis rollback, whereas publish timeouts are treated as ambiguous and resolved via <code>event_id</code> consumer deduplication and stream reconciliation rather than blind rollback.</p>
            <p>Downstream consumers deduplicate <code>event_id</code> before applying score deltas. <code>vote-db-writer</code> writes to the PostgreSQL <code>processed_events</code> table, and <code>vote-counter</code> checks Redis with a 7-day TTL, 604,800s matching Kafka retention, backed by the database ledger. This eliminates duplicate counter increments during Kafka partition rebalances or 7-day replays.</p>
            <p>The Redis counter cache is explicitly non-authoritative. Periodic reconciliation jobs synchronize Redis score hashes against PostgreSQL <code>posts.score</code> and <code>comments.score</code> durable truth. The PostgreSQL <code>user_votes</code> unique constraint on <code>(user_id, entity_type, entity_id)</code> is the durable source of truth, and cache misses or expired keys fall back to PostgreSQL before accepting new state. The trade-off is that in-memory counters are volatile until Kafka consumers persist them.</p>
            <h4>Option 3: Kafka Event Log with Streaming Aggregation (Apache Flink)</h4>
            <p>The pipeline sends each vote event to a Kafka topic, then a Flink tumbling window, and finally Redis and DB updates. It provides strict durability with full replayability from the Kafka event log and enables accurate historical score recalculation. The trade-off is 5 to 30 seconds of processing latency and operational complexity.</p>
            <p><strong>Production Decision</strong>: Atomic Redis Lua CAS paired with Kafka event publishing (<code>acks=all</code>) and asynchronous PostgreSQL batch writes. PostgreSQL <code>user_votes</code> is the authoritative backstop, and Redis counters are reconciled against durable state.</p>
          </section>

          <section>
            <h3>Comment Tree Storage: Materialized Path vs Adjacency List vs Nested Sets</h3>
            <p>Discussion threads frequently exceed 10,000 comments spanning more than 20 nesting levels:</p>
            <ContentTable
              headers={["Model", "Schema and query", "Trade-offs"]}
              rows={[
                { model: "Option 1: Adjacency List (parent_id references)", query: "comments(comment_id, post_id, parent_id, content, score). Full thread query uses a recursive common table expression (WITH RECURSIVE).", tradeoffs: "Simple relational schema and fast O(1) comment inserts. Recursive CTE queries become computationally prohibitive on deep 10,000-comment trees, and application-level iterative hydration causes severe N+1 query storms." },
                { model: "Option 2: Materialized Path (Recommended)", query: "comments(comment_id, post_id, path, depth, child_seq, wilson_score, controversial_score, content, score). Subtree query: WHERE post_id = ? AND path LIKE '000001.000003.%'", tradeoffs: "Single query retrieves entire subtrees without recursive joins. Lexicographical sorting on path yields natural pre-order display traversal for UI rendering. Encodes depth directly, simplifying UI indentation. Composite B-tree indexing on (post_id, path) isolates subtree queries to efficient single-index scans. Atomic per-parent sequence allocation (child_seq) prevents path collision during concurrent replies. Top-level comments use idx_post_wilson (depth=0, wilson_score DESC), while child branches expand by path prefix. Moving comment branches requires updating descendant paths, which is exceptionally rare in discussion forums." },
                { model: "Option 3: Nested Sets (Left and Right Boundary Values)", query: "comments(comment_id, post_id, lft, rgt, content). Fast read queries use boundary checks: WHERE lft > parent.lft AND rgt < parent.rgt", tradeoffs: "Inserting a reply requires renumbering boundary values across the entire table. Catastrophic write amplification renders this model unusable for active discussions." },
              ]}
            />
            <p>The materialized path example is <code>000001.000003.000007.00000F</code>, representing ancestor lineage from root with 6-character base-36 segments, about 2.18B siblings/parent.</p>
            <p><strong>Production Decision</strong>: Materialized Path architecture. Initial requests load the top 200 comments ranked by <code>wilson_score</code>, while user expansion triggers lazy subtree fetches using path prefix queries.</p>
          </section>

          <section>
            <h3>Ranking Algorithms: Wilson Score vs Hacker News vs Reddit Logarithmic Decay</h3>
            <p>Comparing content ranking algorithms across engagement velocity and fairness:</p>
            <FormulaList items={[
              { label: "Option 1: Net Vote Difference", formula: String.raw`\mathrm{net\_score} = \mathrm{upvotes} - \mathrm{downvotes}`, note: "Heavily favors older content because accumulation increases over time. A post from 5 years ago with 100,000 upvotes permanently crowds out fresh discussions." },
              { label: "Option 2: Hacker News Time-Decay Gravity Model", formula: String.raw`\mathrm{score} = (\mathrm{points} - 1) / (\mathrm{age\_in\_hours} + 2)^{1.8}`, note: "Simple and effective for post submission ranking, but lacks downvote weighting and cannot assess confidence across small sample sizes." },
              { label: "Option 3: Wilson Score Confidence Interval (Recommended for Comments)", formula: String.raw`\mathrm{score} = \mathrm{lower\ bound\ of\ 95\%\ confidence\ interval\ for\ a\ Bernoulli\ parameter}`, note: "Accurately balances positive vote ratio against total volume confidence. Prevents a comment with 1 upvote (100% positive) from outranking a comment with 100 upvotes and 2 downvotes (98% positive). Naturally deprioritizes heavily controversial 50/50 vote distributions due to wider uncertainty intervals. Stored in the materialized wilson_score column and indexed for instant top-level retrieval." },
              { label: "Option 4: Reddit Hot Ranking Model (Recommended for Posts)", formula: String.raw`\mathrm{score} = \operatorname{sign}(\mathrm{ups} - \mathrm{downs}) \times \log_{10}(\max(|\mathrm{ups} - \mathrm{downs}|, 1)) + (\mathrm{seconds\_since\_2005\text{-}12\text{-}08} / 45000)`, note: "Each 10x increase in net upvotes yields 1 additional score unit, preventing hyper-viral posts from dominating forever. Temporal decay adds 1 score unit every 12.5 hours (45,000 seconds), ensuring fresh high-velocity posts naturally overtake older discussions." },
              { label: "Option 5: Chronological New Sorting", formula: String.raw`\mathrm{score} = \mathrm{created\_at\ timestamp}`, note: "Unix milliseconds or Snowflake ID timestamp. Evaluated once upon post or comment submission into feed:sub:{id}:new. Zero background worker recomputation required, strictly distinguishing New from engagement-based Hot/Top/Controversial rankings." },
              { label: "Option 6: Rising Ranking (Short-Term Engagement Velocity)", formula: String.raw`\mathrm{score} = (\Delta\mathrm{ups}_{1h} \times 2 + \Delta\mathrm{comments}_{1h} \times 3) / (\mathrm{age\_in\_hours} + 0.5)^{1.5}`, note: "Targets posts created within the last 6 to 12 hours. Measures short-term engagement burst rather than cumulative vote mass, enabling breakout discussions to surface quickly before accumulating enough votes to reach the Hot feed. Maintained in Redis feed:sub:{id}:rising sorted sets by high-frequency Ranking Worker evaluation." },
            ]} />
          </section>
        </div>
      ),
    },
  ],
};
