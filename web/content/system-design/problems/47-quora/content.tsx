import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList, Formula, FormulaList } from "@/content/components";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "DAU", calculation: "Given", value: "100M" },
  { metric: "Questions asked / day", calculation: "Given", value: "500K" },
  { metric: "Answers posted / day", calculation: "Given", value: "2M" },
  { metric: "Votes / day", calculation: "Given", value: "50M" },
  { metric: "Feed views / sec", calculation: "About 10 feed views per DAU per day = 1B ÷ 86,400 = ~11.6K average, then a ~2.6x peak factor (planning assumption)", value: "~30K" },
  { metric: "Search queries / sec", calculation: "About 3 searches per DAU per day = 300M ÷ 86,400 = ~3.5K average, then a ~3x peak factor (planning assumption)", value: "~10K" },
  { metric: "Avg question / answer size", calculation: "Given", value: "2 KB each" },
  { metric: "Total content storage", calculation: "Given current corpus: 500M questions x 2 KB and about 2B answers x 2 KB, before indexes and replicas", value: "1 TB questions + 4 TB answers" },
];

const quoraApiInterface = `export type QuestionId = string;
export type AnswerId = string;
export type ContentId = QuestionId | AnswerId;
export type UserId = string;
export type TopicId = string;
export type Cursor = string;
export type PageSize = number;
export type RevisionId = string;
export type IdempotencyKey = string;
export type SearchQuery = string;
export type URL = string;

export type VoteTargetType = "question" | "answer";
export type VoteDirection = "up" | "down";
export type QuestionStatus = "open" | "closed" | "merged";
export type ModerationStatus = "visible" | "quarantined" | "removed";

export interface QuestionSummary {
  questionId: QuestionId;
  canonicalQuestionId?: QuestionId;
  currentRevisionId: RevisionId;
  authorId: UserId;
  title: string;
  details?: string;
  topics: TopicId[];
  url: URL;
  viewCount: number;
  answerCount: number;
  followCount: number;
  upvotes: number;
  downvotes: number;
  status: QuestionStatus;
  moderationStatus: ModerationStatus;
  createdAt: string;
}

export interface AnswerSummary {
  answerId: AnswerId;
  questionId: QuestionId;
  authorId: UserId;
  body: string;
  upvotes: number;
  downvotes: number;
  wilsonScore: number;
  currentRevisionId: RevisionId;
  isAccepted: boolean;
  moderationStatus: ModerationStatus;
  createdAt: string;
}

export interface VoteResult {
  targetType: VoteTargetType;
  targetId: ContentId;
  upvotes: number;
  downvotes: number;
  userVote: VoteDirection | null;
}

export type FeedItem =
  | { itemType: "question"; question: QuestionSummary }
  | { itemType: "answer"; answer: AnswerSummary };

export interface FeedResponse {
  items: FeedItem[];
  nextCursor: Cursor | null;
  hasMore: boolean;
}

export interface AnswerPage {
  items: AnswerSummary[];
  nextCursor: Cursor | null;
  hasMore: boolean;
}

export interface SearchHit {
  question: QuestionSummary;
  bestAnswerSnippet?: string;
}

export interface SearchResponse {
  items: SearchHit[];
  nextCursor: Cursor | null;
  hasMore: boolean;
}

export interface QuoraServiceClient {
  // Submit a new question. Retries with the same idempotency key must not create duplicates.
  askQuestion(
    title: string,
    details: string | undefined,
    topics: TopicId[] | undefined,
    idempotencyKey: IdempotencyKey
  ): Promise<QuestionSummary>;

  // Fetch one question, resolving merged questions through canonicalQuestionId when present.
  getQuestion(questionId: QuestionId): Promise<QuestionSummary>;

  // Fetch a cursor paginated answer list ordered by current answer ranking.
  getAnswers(questionId: QuestionId, pageSize: PageSize, cursor?: Cursor): Promise<AnswerPage>;

  // Post an answer to an existing question. Retries with the same idempotency key must not create duplicates.
  postAnswer(
    questionId: QuestionId,
    body: string,
    idempotencyKey: IdempotencyKey
  ): Promise<AnswerSummary>;

  // Request an answer from a specific author. Repeating the same request is idempotent.
  requestAnswer(questionId: QuestionId, authorId: UserId, idempotencyKey: IdempotencyKey): Promise<void>;

  // Edit an existing question using optimistic concurrency and preserve its revision history.
  editQuestion(
    questionId: QuestionId,
    title: string,
    details: string | undefined,
    baseRevisionId: RevisionId,
    idempotencyKey: IdempotencyKey
  ): Promise<QuestionSummary>;

  // Restore a previous question revision as a new current revision.
  restoreQuestionRevision(
    questionId: QuestionId,
    revisionId: RevisionId,
    idempotencyKey: IdempotencyKey
  ): Promise<QuestionSummary>;

  // Edit an existing answer using optimistic concurrency and preserve its revision history.
  editAnswer(
    answerId: AnswerId,
    body: string,
    baseRevisionId: RevisionId,
    idempotencyKey: IdempotencyKey
  ): Promise<AnswerSummary>;

  // Restore a previous answer revision as a new current revision.
  restoreAnswerRevision(
    answerId: AnswerId,
    revisionId: RevisionId,
    idempotencyKey: IdempotencyKey
  ): Promise<AnswerSummary>;

  // Create or change the user's vote atomically. Repeating the same request is idempotent.
  vote(
    targetType: VoteTargetType,
    targetId: ContentId,
    vote: VoteDirection,
    idempotencyKey: IdempotencyKey
  ): Promise<VoteResult>;

  // Follow a topic, question, or user. Repeating the same request is idempotent.
  followTopic(topicId: TopicId, idempotencyKey: IdempotencyKey): Promise<void>;
  followQuestion(questionId: QuestionId, idempotencyKey: IdempotencyKey): Promise<void>;
  followUser(userId: UserId, idempotencyKey: IdempotencyKey): Promise<void>;

  // Fetch a paginated home feed combining followed topics, questions, and authors.
  getHomeFeed(pageSize: PageSize, cursor?: Cursor): Promise<FeedResponse>;

  // Search public questions using lexical retrieval and ranking.
  searchQuestions(
    query: SearchQuery,
    pageSize: PageSize,
    cursor?: Cursor
  ): Promise<SearchResponse>;
}`;


const askQuestionHttpExample = `POST /api/v1/questions HTTP/1.1
Host: api.quora.com
Authorization: Bearer <user_token>
Idempotency-Key: <idempotency_key>
Content-Type: application/json

{
  "title": "What is the best database for analytics?",
  "details": "I am comparing ClickHouse, BigQuery, and Redshift for high throughput OLAP...",
  "topics": ["databases", "analytics", "data-engineering"]
}

HTTP/1.1 201 Created
Content-Type: application/json

{
  "question_id": "q-984210",
  "url": "/q/what-is-the-best-database-for-analytics"
}`;

const postAnswerHttpExample = `POST /api/v1/questions/q-984210/answers HTTP/1.1
Host: api.quora.com
Authorization: Bearer <user_token>
Idempotency-Key: <idempotency_key>
Content-Type: application/json

{
  "body": "ClickHouse excels for self hosted columnar analytics, while BigQuery offers serverless convenience..."
}

HTTP/1.1 201 Created
Content-Type: application/json

{
  "answer_id": "a-552190"
}`;

const voteHttpExample = `POST /api/v1/votes HTTP/1.1
Host: api.quora.com
Authorization: Bearer <user_token>
Idempotency-Key: <idempotency_key>
Content-Type: application/json

{
  "target_type": "answer",
  "target_id": "a-552190",
  "vote": "up"
}

HTTP/1.1 200 OK
Content-Type: application/json

{
  "target_type": "answer",
  "target_id": "a-552190",
  "upvotes": 153,
  "downvotes": 4,
  "user_vote": "up"
}`;

const searchQuestionsHttpExample = `GET /api/v1/search/questions?q=best%20database%20for%20analytics&page_size=20 HTTP/1.1
Host: api.quora.com
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "items": [
    {
      "question": {
        "question_id": "q-984210",
        "current_revision_id": "17",
        "author_id": "u-1928",
        "title": "What is the best database for analytics?",
        "url": "/q/what-is-the-best-database-for-analytics",
        "view_count": 15342,
        "answer_count": 87,
        "follow_count": 921,
        "upvotes": 128,
        "downvotes": 6,
        "status": "open",
        "moderation_status": "visible",
        "created_at": "2026-09-07T04:20:00Z"
      },
      "best_answer_snippet": "ClickHouse excels for self hosted columnar analytics..."
    }
  ],
  "next_cursor": "eyJzY29yZSI6MC44OTJ9",
  "has_more": true
}`;

const mysqlQuora = `-- Questions, answers, votes, question_topics, question_follows, answer_requests,
-- and content_revisions are sharded by question_id to co-locate Q&A activity.
-- topic_follows and user_follows are sharded by user_id for subscription reads.
-- IDs are application generated or allocated through Vitess sequences.

CREATE TABLE questions (
    question_id              BIGINT NOT NULL PRIMARY KEY,
    author_id                BIGINT NOT NULL,
    title                    VARCHAR(500) NOT NULL,
    details                  TEXT,
    current_revision_id      BIGINT NOT NULL DEFAULT 1,
    slug                     VARCHAR(500) NOT NULL,
    view_count               BIGINT DEFAULT 0,
    answer_count             BIGINT DEFAULT 0,
    follow_count             BIGINT DEFAULT 0,
    upvotes                  BIGINT DEFAULT 0,
    downvotes                BIGINT DEFAULT 0,
    status                   ENUM('open','closed','merged') DEFAULT 'open',
    moderation_status        ENUM('visible','quarantined','removed') DEFAULT 'visible',
    canonical_question_id    BIGINT NULL,
    created_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FULLTEXT INDEX idx_search (title, details),
    INDEX idx_author (author_id),
    INDEX idx_canonical (canonical_question_id)
);

-- Route slug lookups by a hash vindex on slug so each lookup targets one shard.
-- Preserve logical slug uniqueness through the Vitess vindex or an application-level uniqueness workflow.
CREATE TABLE question_slug_lookup (
    slug                     VARCHAR(500) NOT NULL PRIMARY KEY,
    question_id              BIGINT NOT NULL
);

CREATE TABLE answers (
    answer_id                BIGINT NOT NULL PRIMARY KEY,
    question_id              BIGINT NOT NULL,
    author_id                BIGINT NOT NULL,
    body                     TEXT NOT NULL,
    upvotes                  BIGINT DEFAULT 0,
    downvotes                BIGINT DEFAULT 0,
    rank_upvotes             BIGINT DEFAULT 0,  -- votes from accounts older than 7 days, the Wilson input
    rank_downvotes           BIGINT DEFAULT 0,
    wilson_score             DOUBLE DEFAULT 0,
    current_revision_id      BIGINT NOT NULL DEFAULT 1,
    is_accepted              BOOLEAN DEFAULT FALSE,
    moderation_status        ENUM('visible','quarantined','removed') DEFAULT 'visible',
    created_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_question_score (question_id, wilson_score DESC, answer_id),
    INDEX idx_author (author_id)
);

CREATE TABLE votes (
    question_id              BIGINT NOT NULL,
    user_id                  BIGINT NOT NULL,
    target_type              ENUM('question','answer') NOT NULL,
    target_id                BIGINT NOT NULL,
    vote_type                ENUM('up','down') NOT NULL,
    counts_for_rank          BOOLEAN NOT NULL,  -- set at write time from account age (7 days)
    created_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (question_id, target_type, target_id, user_id),
    INDEX idx_user_votes (user_id, created_at)
);

-- For target_type='question', target_id equals question_id.
-- For target_type='answer', question_id identifies the parent question.
-- This keeps vote records related to a question within the same question based shard.
-- A request that names only an answer_id resolves its question_id through a Vitess lookup vindex.

CREATE TABLE answer_requests (
    question_id              BIGINT NOT NULL,
    requester_id             BIGINT NOT NULL,
    requested_user_id        BIGINT NOT NULL,
    status                   ENUM('pending','accepted','declined','expired') DEFAULT 'pending',
    created_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (question_id, requester_id, requested_user_id),
    INDEX idx_requested_user (requested_user_id, created_at)
);

CREATE TABLE content_revisions (
    question_id              BIGINT NOT NULL,
    content_type             ENUM('question','answer') NOT NULL,
    content_id               BIGINT NOT NULL,
    revision_id              BIGINT NOT NULL,
    editor_id                BIGINT NOT NULL,
    content_snapshot         JSON NOT NULL,
    created_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (question_id, content_type, content_id, revision_id),
    INDEX idx_content_revision (question_id, content_type, content_id, created_at)
);

-- Topics are low-volume metadata and can live in an unsharded/global keyspace.
CREATE TABLE topics (
    topic_id                BIGINT NOT NULL PRIMARY KEY,
    name                    VARCHAR(255) NOT NULL,
    created_at              TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_topic_name (name)
);

CREATE TABLE question_topics (
    question_id              BIGINT NOT NULL,
    topic_id                 BIGINT NOT NULL,
    created_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (question_id, topic_id),
    INDEX idx_topic_recent (topic_id, created_at DESC, question_id)
);

CREATE TABLE topic_follows (
    user_id                  BIGINT NOT NULL,
    topic_id                 BIGINT NOT NULL,
    created_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, topic_id),
    INDEX idx_topic_user (topic_id, user_id)
);

CREATE TABLE question_follows (
    user_id                  BIGINT NOT NULL,
    question_id              BIGINT NOT NULL,
    created_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, question_id),
    INDEX idx_question_user (question_id, user_id)
);

CREATE TABLE user_follows (
    follower_id              BIGINT NOT NULL,
    followed_user_id         BIGINT NOT NULL,
    created_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (follower_id, followed_user_id),
    INDEX idx_followed_follower (followed_user_id, follower_id)
);

-- Durable idempotency records are sharded by user_id and committed with the business mutation.
-- Redis remains the fast path, while MySQL protects correctness if the cache is lost.
CREATE TABLE idempotency_records (
    user_id                  BIGINT NOT NULL,
    idempotency_key          VARCHAR(255) NOT NULL,
    request_hash             BINARY(32) NOT NULL,
    response_payload         JSON NOT NULL,
    created_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    expires_at               TIMESTAMP NOT NULL,
    PRIMARY KEY (user_id, idempotency_key)
);`;


const redisQuora = `# Derived vote counters for fast reads. MySQL vote rows and counters are authoritative.
HSET vote_count:{type}:{id} up 153 down 4

# Rank order within a question: rank_score = wilson_score x expertise multiplier (1.0 to 1.5).
# MySQL falls back to ordering by wilson_score alone when this key is missing.
ZADD answer_order:{question_id} 0.892 a-552190
ZADD answer_order:{question_id} 0.741 a-552191

# Precomputed home feed pointers. The score stores the final feed rank.
ZADD feed:{user_id} 0.992 a-552190
ZADD feed:{user_id} 0.947 q-984210
EXPIRE feed:{user_id} 300

# Derived indexes keep feed candidate generation out of scatter reads across question shards.
ZADD topic_recent_questions:{topic_id} <created_at_score> <question_id>
ZREMRANGEBYSCORE topic_recent_questions:{topic_id} -inf <retention_cutoff_score>
ZADD author_activity:{author_id} <timestamp_score> <content_type>:<content_id>
ZREMRANGEBYSCORE author_activity:{author_id} -inf <retention_cutoff_score>
SADD followers:{author_id} <user_id>
SADD question_followers:{question_id} <user_id>
SADD topic_followers:{topic_id} <user_id>

# Redis idempotency cache for safe retries. Durable MySQL idempotency records remain authoritative.
SET idem:{user_id}:{idempotency_key} <request_hash_and_result> NX EX 86400

# High volume view counts are aggregated outside the primary write path and flushed asynchronously.
HINCRBY view_count:{type}:{id} views 1

# Materialized question counters such as answer_count and follow_count should use batched or sharded
# counter paths for very hot questions instead of an independent primary-row write for every event.`;

const ftRows = [
  {
    concern: "Vote manipulation",
    solution: "Enforce rate limits per IP and account, count only votes from accounts older than 7 days toward ranking (counts_for_rank), and quarantine an answer that gains over 1,000 upvotes in 10 minutes from younger accounts",
  },
  {
    concern: "Duplicate votes",
    solution: "Composite PRIMARY KEY including question_id, target_type, target_id, and user_id prevents duplicate vote entries within the logical parent question",
  },
  {
    concern: "Search index lag",
    solution: "Elasticsearch updated through Debezium CDC from the MySQL or Vitess source with replication lag bounded under 30 seconds",
  },
  {
    concern: "SEO staleness",
    solution: "CDN edge cache configured with 5-minute TTL combined with asynchronous event driven invalidation triggered immediately after a committed content change",
  },
  {
    concern: "Answer quality",
    solution: "Multi-stage moderation combining automated ML spam classification, community report signals, and human moderation review queues",
  },
];



export const content: ProblemContent = {
  slug: "47-quora",
  quickCard: {
    kind: "hld",
    archetype: "A read-heavy Q&A site where Wilson score ranking, hybrid fan-out feeds and server-rendered cached pages carry the load.",
    decisions: [
      { choice: "Wilson score lower bound for answer ranking", why: "It weighs sample size, so one lone upvote cannot outrank hundreds and controversial answers sink." },
      { choice: "Hybrid push and pull feed fan-out", why: "Push IDs into `feed:{user_id}` for normal creators and merge high-follower sources at read time to cap write amplification." },
      { choice: "MySQL via Vitess sharded by question_id", why: "Questions, answers and votes co-locate, and the composite vote primary key blocks duplicate votes." },
      { choice: "Elasticsearch fed by Debezium CDC", why: "BM25 plus engagement reranking beats MySQL FULLTEXT, with index lag held under 30 seconds." },
      { choice: "Server-side rendering with a 5 minute CDN TTL", why: "Crawlers need full HTML for SEO, and client hydration overlays live vote counts after first paint." },
      { choice: "Embedding ANN check at submission", why: "Cosine similarity above 0.85 in Milvus or Faiss prompts the asker to merge into an existing question." },
    ],
    numbers: [
      { label: "daily active users", value: "100M" },
      { label: "feed views per second", value: "~30K" },
      { label: "search queries per second", value: "~10K" },
      { label: "feed p99 latency", value: "< 500ms" },
    ],
    failures: [
      { what: "Concurrent votes overwrite each other's count", fix: "Write the vote row and `upvotes = upvotes + 1` in one transaction, then recompute `wilson_score` in 30 second batches." },
      { what: "Elasticsearch cluster turns yellow or red", fix: "Serve cached top queries from Redis, use database full text only for bounded emergency queries, and provision replacement replicas." },
      { what: "The CDN serves stale SEO content after an edit", fix: "Fire asynchronous CDN invalidation once the database write commits and tune edge TTLs for volatile pages." },
    ],
    followUps: [
      "How do you stop a ring of new accounts from pushing a fresh answer to the top?",
      "Two people edit the same answer at once. How do you keep both edits safe?",
      "Search grows 10x over a 5 TB index. What do you add first?",
    ],
  },
  category: "search",
  difficulty: "medium",
  companies: ["Quora", "Pinterest", "Google", "Meta"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["10-indexing-and-query-optimization", "12-caching-patterns-and-invalidation", "09-sharding-and-partitioning", "31-system-design-interview-patterns"],
  seniorDepth: {
    slug: "47-quora",
    targetLevel: "senior",
    preamble: {
      prompt:
        "Design Quora, a Q&A platform with 100M daily active users who ask about 500K questions and post about 2M answers a day, cast 50M votes a day, follow topics, and search. The load is read heavy, about 30K feed views per second and 10K searches per second at peak, and the product depends on ranking good answers first and on public pages that search engines can index.",
      clarifyingQuestions: [
        {
          question: "Should a new question be checked against existing ones before it is stored?",
          why: "At 500K new questions a day, near-duplicates split answers and votes across threads. A submission-time embedding lookup costs a few hundred milliseconds on one request path that runs only about 6 times a second, so it is cheap to add, but it needs a vector index over about 500M questions.",
        },
        {
          question: "How are answers ordered: raw upvotes, a Wilson lower bound, or expertise weighted?",
          why: "Upvotes minus downvotes lets a controversial answer with 500 up and 400 down beat a clean 90 up and 10 down one. A Wilson lower bound rewards both approval ratio and sample size, and an expertise multiplier then adds author credibility.",
        },
        {
          question: "Is search engine traffic a first class requirement?",
          why: "Public question pages are the main acquisition channel. That forces server rendered HTML, canonical URLs, redirects for merged questions, and an edge cache whose invalidation is tied to commits.",
        },
        {
          question: "Is the home feed pushed to followers, pulled on load, or both?",
          why: "Pure push wastes writes on inactive followers and explodes for authors with huge audiences. Pure pull cannot meet a 500 ms p99 at 30K feed views per second. The answer sets the follower threshold for hybrid fan-out.",
        },
        {
          question: "Do votes from brand new accounts count the same as votes from established ones?",
          why: "Vote rings are the main attack on a ranking product. If new accounts count fully, a burst of 1,000 votes in 10 minutes can lift a fresh answer to the top, so the vote path needs an account-age rule from the start.",
        },
      ],
      inScope: [
        "Question submission with embedding based duplicate detection and merging",
        "Answer ranking by Wilson lower bound with an expertise multiplier",
        "Atomic votes with idempotent retries and abuse resistant ranking input",
        "Hybrid push and pull home feed over topics, questions and authors",
        "Elasticsearch search fed by change data capture, with a 30 second freshness target",
        "Server rendered public pages behind a CDN, with commit driven invalidation",
        "Revision history for edits with optimistic concurrency",
      ],
      outOfScope: [
        "Ads auction and monetization",
        "The full moderation stack beyond the quarantine and review hooks described here",
        "Direct messaging and private chat",
        "Spaces and communities beyond topic follows",
      ],
      assumptions: [
        "100M DAU and 300M MAU, 500K questions, 2M answers and 50M votes per day, about 2 KB per question or answer",
        "About 10 feed views and 3 searches per DAU per day, so about 30K feed views and 10K searches per second at peak (planning peak factors of about 2.6x and 3x)",
        "About 100 content writes and 1,500 votes per second at peak",
        "Feed and search p99 under 500 ms, search index freshness under 30 seconds, and 99.99% availability for public reads",
        "About 500M questions already stored, giving 1 TB of questions, 4 TB of answers and a 5 TB search index",
      ],
    },
    probes: [
      {
        question: "How do you catch a duplicate question before it fragments the answers?",
        answer:
          "On submit the service embeds the title and details with a sentence-transformer model, then runs an approximate nearest neighbor search against a vector index of all stored questions in Milvus or Faiss. A cosine similarity above a tuned threshold of 0.85 shows the asker the existing questions and lets them merge or confirm that theirs is distinct. Only about 6 questions per second arrive, so the extra 100 to 200 ms of embedding time is paid on a rare path. The real cost is the index, because 500M vectors of 768 float32 values are about 1.5 TB raw before graph structure and replicas. A false positive blocks a legitimate question, so the prompt is a suggestion and never an automatic merge. A confirmed merge sets status to merged with a canonical_question_id and serves a 301 from the old URL, which keeps the inbound SEO links alive.",
        level: "senior",
      },
      {
        question: "Why a Wilson lower bound instead of upvotes minus downvotes?",
        answer:
          "Subtraction ranks a split answer with 500 up and 400 down (score 100) above a clean 90 up and 10 down answer (score 80). A single upvote on a new answer looks like 100% approval. The Wilson lower bound at 95% confidence (z = 1.96) penalizes small samples and low ratios: 1 up and 0 down scores about 0.21, 90 up and 10 down scores about 0.83, and 500 up and 400 down scores about 0.52. The ranking service recomputes the score for hot questions every 30 seconds instead of on every vote, which trades up to 30 seconds of ranking lag for far fewer writes. The cost is that a brand new strong answer starts low and needs votes to rise, which the expertise multiplier softens for credible authors.",
        level: "senior",
      },
      {
        question: "Two users vote on the same answer at the same moment, and one user flips from down to up. How do you keep the counts right?",
        answer:
          "The vote row and the counter change commit in one MySQL transaction on the shard that owns the question. The composite primary key (question_id, target_type, target_id, user_id) rejects a second vote from the same user, and a flip is one UPDATE that moves one unit from downvotes to upvotes. The counter update is an in-database increment, never a read-modify-write in application code, so two concurrent upvotes both land. Redis vote_count and answer_order are derived and refreshed after commit, and a cache loss only costs a rebuild. At 1,500 votes per second overall a row is rarely hot, but a viral answer taking several hundred votes per second would serialize on one row lock, so such rows move to eight sharded counters that are summed on read.",
        level: "senior",
      },
      {
        question: "How does the home feed work for an author with 5 million followers?",
        answer:
          "Fan-out is hybrid with a threshold of about 5,000 followers. Below it, a Kafka consumer pushes the content ID into each follower's feed:{user_id} sorted set in bounded batches, which at the 100 per second peak write rate and a typical audience of a few hundred stays in the tens of thousands of Redis writes per second. Above it, nothing is pushed and the item is appended to author_activity and topic indexes, which the feed service merges at read time. Pushing one answer to 5M followers would be 5M writes for a single event, mostly to people who never open the app. The trade-off is that a read for a user who follows several large accounts does extra merging, so the merge is capped and the top 50 items are cached for 5 minutes. A cache miss rebuilds from the derived indexes without scattering reads across question shards.",
        level: "senior",
      },
      {
        question: "Why Elasticsearch fed by CDC instead of MySQL FULLTEXT, and what happens when the index lags?",
        answer:
          "FULLTEXT is fine for a prototype, but at 10K searches per second over 5 TB with BM25 relevance, language analyzers and engagement reranking it would load the same primaries that serve writes. Debezium reads the binlog (or the Vitess stream) into Kafka and an indexer writes to Elasticsearch, so search load never touches MySQL and a freshness lag under 30 seconds is the SLO. A 5 TB index at about 50 GB per shard is about 100 primary shards, and routing by topic keeps most queries off the full set. If the indexer falls behind, results are stale but still correct. If the cluster goes red because primary shards are missing, results are partial, so the fallback serves cached top queries from Redis and a bounded database query for emergencies.",
        level: "senior",
      },
      {
        question: "How do you stop a ring of new accounts from pushing a fresh answer to the top?",
        answer:
          "Each vote row records whether its account is older than 7 days at write time, and only those votes feed the rank counters that the Wilson score reads. Younger accounts still see their vote counted in the displayed totals. Velocity detection then watches for an answer that gets over 1,000 upvotes within 10 minutes from accounts under 7 days old and quarantines it from top ranking until review. Per-IP and per-account rate limits slow the burst itself. The trade-off is that genuine new users have less influence, and a patient attacker can age accounts, so the account-age rule is combined with the velocity signal and not used alone.",
        level: "staff",
      },
      {
        question: "How do you compute author expertise without it being gamed or stale?",
        answer:
          "A daily Spark job computes a per-user, per-topic score from accepted answers, upvote ratio on answers in that topic, and verified credentials, with exponential decay for inactivity. The result is a bounded multiplier between 1.0 and 1.5 and is cached in Redis under expertise:{user_id}:{topic}. The ranking service writes rank_score = wilson_score x multiplier into answer_order:{question_id}. Bounding the multiplier means credibility can break ties and nudge but cannot lift a poor answer over a strong one. The price is a score that is up to a day old, which is acceptable for slow-moving credibility.",
        level: "staff",
      },
      {
        question: "Two editors save the same answer at once. How do you keep both safe?",
        answer:
          "Every edit carries baseRevisionId, the revision the editor started from. The write inserts a content_revisions row and advances current_revision_id only if it still equals the base, inside one transaction on the question's shard. The loser gets a conflict and sees the other revision to merge manually, so no silent overwrite occurs. Restoring an old revision is a new revision whose snapshot copies the old one, so history only grows. After commit, the Redis and Elasticsearch copies and the CDN page are invalidated through the change stream.",
        level: "staff",
      },
      {
        question: "What breaks first at 10x traffic, and what do you add?",
        answer:
          "Search breaks first. At 100K searches per second over the same corpus, each query can touch many of the roughly 100 primary shards, so total shard-level work reaches into the millions of operations per second. The first moves are more replicas and topic routing so most queries hit a subset, and a Redis cache for the top 1,000 queries. Second is feed generation for users who follow hundreds of topics, which is where derived indexes and bounded fan-out matter. Third is vote counters on viral answers, handled by sharded counters. MySQL reads are protected by Redis and the CDN, so those scale last.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: MVP with Relational Storage and Basic Search",
        description:
          "Questions and answers persist in MySQL with native full text indexes. Public pages are server rendered from the start for SEO. Feed retrieval runs on demand queries against followed topics on page load, and answers rank by raw upvote counts at the scale of about 1M DAU.",
        components: [
          "MySQL (questions, answers, votes)",
          "MySQL FULLTEXT search",
          "Pull-based feed",
        ],
        trigger: "Feed load exceeds 500ms. Controversial answers dominate ranking.",
      },
      {
        phase: "Phase 2: Dedicated Search Cluster and Wilson Score Ranking",
        description:
          "Deploy Elasticsearch for search discovery and Redis sorted sets for Wilson score answer ranking. Integrate Debezium CDC for sub-30-second index freshness, and implement hybrid feed fan-out for active followers.",
        components: [
          "Elasticsearch (BM25 + hybrid scoring)",
          "Redis (answer_order, feed cache)",
          "Debezium CDC",
          "Wilson score ranking",
        ],
        trigger: "10K search/sec. SEO requires sub second page loads.",
      },
      {
        phase: "Phase 3: Knowledge Graph Scale with Embedding Deduplication",
        description:
          "Introduce vector embedding search for question deduplication, offline Spark pipelines for author expertise scoring, edge CDN caching for crawlable pages, and horizontal Vitess sharding across MySQL clusters.",
        components: [
          "Embedding-based question dedup",
          "Expertise scoring (Spark offline)",
          "CDN for crawlable Q&A pages",
          "Sharded MySQL",
        ],
        trigger: "Duplicate questions fragment search results. Expertise is needed for quality ranking.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Feed load p99 latency",
          target: "< 500ms",
          rationale: "A precomputed feed:{user_id} in Redis serves most reads. On a miss the feed service rebuilds from topic_recent_questions and author_activity, and high-follower sources are merged at read time.",
        },
        {
          metric: "Search query p99 latency",
          target: "< 300ms",
          rationale: "Elasticsearch replicas sized for the 10K queries per second peak, with the exact count set by load testing",
        },
        {
          metric: "Search index freshness",
          target: "< 30 seconds",
          rationale: "Debezium CDC from the MySQL or Vitess source to Elasticsearch",
        },
        {
          metric: "Answer post p99 latency",
          target: "< 1 second",
          rationale: "One MySQL transaction for the answer and its revision, then asynchronous indexing through CDC and score initialization in Redis",
        },
      ],
      incidents: [
        {
          scenario: "Elasticsearch cluster yellow or red status",
          detection: "Cluster health turns yellow (replica shards unassigned, so redundancy and read capacity drop) or red (primary shards missing, so results can be partial), and search p99 exceeds 500ms",
          mitigation:
            "Serve cached top queries from Redis, use database full text search only for bounded or shard targeted emergency queries, and provision replacement search replicas",
        },
        {
          scenario: "Vote manipulation on new answer",
          detection: "An answer receives over 1,000 upvotes within 10 minutes from accounts created fewer than 7 days ago",
          mitigation:
            "Rate limit voting actions, count ranking weight only from established accounts, and temporarily quarantine suspicious answers from the top recommendation rank",
        },
        {
          scenario: "CDN serving stale SEO content",
          detection: "Search engine crawls detect outdated answer revisions when CDN edge cache age exceeds 5 minutes post-edit",
          mitigation:
            "Trigger asynchronous CDN provider invalidation after the database write commits, and tune edge TTL values for high volatility pages",
        },
      ],
      costDrivers: [
        "Elasticsearch cluster compute and 5 TB index storage supporting 10K queries per second",
        "CDN edge delivery costs driven heavily by cache hit ratios for organic search crawler traffic",
        "Embedding compute pipelines generating representations for 500K daily questions",
        "Scheduled Spark clusters computing offline author expertise scores and other offline ranking features",
      ],
      multiRegion:
        "SEO content is served globally through edge CDN locations. Relational write primaries reside in the primary region, while read replicas and Elasticsearch clusters are deployed in secondary regions to minimize query latency. Cross-region replication is asynchronous, so replica lag determines the recovery point objective for recent writes after a regional failover. Because the workload is overwhelmingly read heavy, multi region read scaling is straightforward.",
    },
  },
  title: "Design Quora (Q&A Platform)",
  order: 47,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Establish alignment with the interviewer on the fundamental Q&A interactions, covering question submission, answer publishing, voting mechanisms, and personalized feed delivery. Clarify whether search discovery, automated moderation, and push notifications fall within initial scope, while emphasizing that statistical Wilson score ranking and search engine crawlability represent the defining architectural differentiators over a conventional forum.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              Interview tip: Highlight Wilson score interval estimation for answer ranking early in the discussion because it distinguishes production quality ranking from naive upvote subtraction.
            </p>
          </div>
          <ul>
            <li><strong>Ask questions</strong>: Users submit questions enriched with topic tags and contextual details.</li>
            <li><strong>Answer questions</strong>: Users author rich-text answers, supporting multiple community responses per question.</li>
            <li><strong>Upvote and downvote</strong>: Community members vote on answers and questions to surface high signal responses.</li>
            <li><strong>Follow topics, questions, and authors</strong>: Users subscribe to topics, questions, and contributors to receive relevant timeline updates.</li>
            <li><strong>Personalized feed</strong>: Deliver an aggregated home feed composed of relevant activity across followed topics, questions, and authors.</li>
            <li><strong>Search discovery</strong>: Full-text and semantic keyword search across published questions, answers, and topic tags.</li>
            <li><strong>Spaces and communities</strong> (optional extension): Curated topic centric communities governed by community moderators.</li>
            <li><strong>Answer requests</strong>: Askers invite specific subject matter experts and prolific authors to answer their questions.</li>
            <li><strong>Collaborative editing</strong>: Community wiki editing with transparent revision histories and rollback support.</li>
            <li><strong>Content moderation</strong>: Automated detection and quarantine of spam, hate speech, and low-quality submissions.</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>
            The system operates under an asymmetric read-to-write workload where feed generation, search retrieval, and page rendering dominate operational resource usage. Interviewers routinely scrutinize search engine optimization through server side rendering, as well as statistical quality ranking where Wilson score intervals prevent low sample anomalies from outranking authoritative answers.
          </p>
          <ul>
            <li><strong>Low Latency</strong>: Serve personalized home feeds and search queries in under 500 ms at p99.</li>
            <li><strong>SEO and Crawlability</strong>: Public Q&A pages represent the primary organic acquisition funnel, requiring fast server side HTML rendering and aggressive edge CDN caching.</li>
            <li><strong>High Scalability</strong>: Support over 100 million daily active users, 300 million monthly active users, and more than 500 million cataloged questions.</li>
            <li><strong>Statistical Quality Ranking</strong>: Position the most authoritative and reliable answers at the top using confidence scoring rather than chronological or naive upvote sorting.</li>
            <li><strong>High Availability</strong>: Maintain 99.99% system availability for public reading paths through multi-layer caching and graceful read degradation.</li>
            <li><strong>Read Heavy Optimization</strong>: Accommodate an asymmetric traffic profile where peak reads (about 30,000 feed views per second plus about 10,000 search queries per second, before counting question page views) outnumber peak content writes (about 100 per second) by more than two orders of magnitude.</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <div className="stack-md">
          <p>
            These figures size a platform where reads and searches outnumber author contributions by orders of magnitude. Peak factors are planning assumptions, so state them as such and revisit them with real traffic.
          </p>
          <CapacityTable rows={capacityRows} />
          <section>
            <h3>Throughput and Storage Sizing Details</h3>
            <p>These calculations derive read amplification, write rates, and multi year storage requirements.</p>
            <ul>
              <li><strong>Write Throughput</strong>: 500,000 questions per day generate approximately 5.8 questions per second, while 2,000,000 answers per day contribute roughly 23.1 answers per second. That is about 29 content writes per second on average, and a peak factor of about 3.5x gives roughly 100 writes per second.</li>
              <li><strong>Voting Ingestion Throughput</strong>: 50,000,000 votes per day correspond to an average write rate of roughly 579 votes per second, and a peak factor of about 2.6x gives approximately 1,500 votes per second during peak global hours. Votes are the largest write stream by far, so counter contention matters more than question or answer writes.</li>
              <li><strong>Read Throughput</strong>: 100 million daily active users opening about 10 feed views each produce 1 billion views per day, which is about 11.6K per second on average and roughly 30,000 per second at peak. Searches at about 3 per user per day produce 300 million per day, about 3.5K per second on average and approximately 10,000 per second at peak.</li>
              <li><strong>Annual Storage Growth</strong>: 500,000 questions per day at an average size of 2 KB produce roughly 1 GB of question text daily, totaling approximately 365 GB annually. With 2,000,000 answers per day at 2 KB each, answer text adds 4 GB daily or roughly 1.46 TB annually. Over five years, raw text storage grows by roughly 9.1 TB before indexing and replication, which is separate from the 5 TB current corpus in the table above. The Elasticsearch index is sized at about 5 TB, which is roughly the current corpus, and each replica doubles that.</li>
            </ul>
          </section>
        </div>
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
              Interview tip: Emphasize that search engine optimization requires server rendered HTML for public question pages, so canonical answers must never hide behind client only Single Page Application rendering.
            </p>
          </div>
          <p>
            The system architecture partitions operations into three distinct processing paths: content ingestion for questions and answers, asynchronous quality ranking through Wilson score computations, and low latency delivery across personalized feeds and public pages.
          </p>
          <p>
            Walk the interviewer through the lifecycle from initial question submission through answer authoring, atomic vote updates, and ranked feed aggregation. The read tier pairs an edge Content Delivery Network with Elasticsearch for full text search and Redis for hot timeline caching. Public question pages use server rendered HTML, while search queries use Elasticsearch for global retrieval. The 500 millisecond p99 target depends on cache hit rate, search load, ranking work, and backend capacity.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Answer Ranking with Wilson Score",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Statistical Confidence Ranking</h3>
            <p>
              Naive upvote subtraction creates severe ranking distortions by favoring controversial high traffic answers over high confidence consensus answers. The Wilson score confidence interval solves this problem by modeling ratings as a Bernoulli trial and calculating the statistical lower bound of positive feedback.
            </p>
            <p>The following comparison shows why Wilson score intervals outperform naive upvote subtraction.</p>
            <p>Simple upvote minus downvote subtraction produces these scores:</p>
            <ContentTable
              headers={["Answer", "Votes", "Naive score", "Interpretation"]}
              rows={[
                { answer: "Answer A", votes: "100 up, 2 down", naiveScore: "98", interpretation: "Ranks above Answer B, which appears reasonable" },
                { answer: "Answer B", votes: "5 up, 0 down", naiveScore: "5", interpretation: "Ranks below Answer A" },
                { answer: "Answer C", votes: "1 up, 0 down", naiveScore: "1", interpretation: "100% approval, but only 1 vote yields low statistical confidence" },
                { answer: "Answer D", votes: "500 up, 400 down", naiveScore: "100", interpretation: "Ranks highest, but is heavily controversial with a 44% downvote rate" },
              ]}
            />
            <p>
              The Wilson Score Interval is a statistical lower bound that considers both the ratio of positive votes and the total sample size. With few votes, low confidence keeps the lower bound low and prevents premature promotion. With many votes and a high positive ratio, high confidence puts the lower bound near the observed mean.
            </p>
            <p>The lower bound of the 95% confidence interval is:</p>
            <Formula>{String.raw`\mathrm{score} = \frac{p + \frac{z^2}{2n} - z\sqrt{\frac{p(1-p) + \frac{z^2}{4n}}{n}}}{1 + \frac{z^2}{n}}`}</Formula>
            <FormulaList items={[
              { label: "Positive vote ratio", formula: String.raw`p = \frac{\mathrm{upvotes}}{\mathrm{total\_votes}}` },
              { label: "Total votes", formula: String.raw`n = \mathrm{total\_votes} = \mathrm{upvotes} + \mathrm{downvotes}` },
              { label: "95% two-sided confidence interval", formula: String.raw`z = 1.96` },
            ]} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Feed Generation: Hybrid Push and Pull",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Hybrid Fan-Out Architecture</h3>
            <p>
              The design balances feed freshness and database write amplification across standard users and high follower creators.
            </p>
            <p>Feed generation draws candidates from four sources:</p>
            <ul>
              <li>New answers posted to followed questions.</li>
              <li>Newly asked questions tagged with followed topics.</li>
              <li>Activity updates and answers authored by followed users.</li>
              <li>Trending and system-recommended questions across related spaces.</li>
            </ul>
            <FlowList items={[
              { title: "Read candidate IDs", children: "Read recent candidate IDs from derived topic and author activity indexes rather than scattering across every question shard." },
              { title: "Push within the write budget", children: "For creators and topics under about 5,000 followers, push content IDs into follower feed caches through bounded Kafka consumer batches. Partition very large follower sets into bounded buckets so one hot key does not overwhelm a single worker." },
              { title: "Pull high-follower activity", children: "For high follower creators or topics, suppress synchronous fan out and merge recent activity during feed reads." },
              { title: "Rank the merged feed", children: "Merge candidates, apply ranking and visibility filters, deduplicate content, and return the top 50 items." },
              { title: "Cache the result", children: <>Store precomputed content IDs and rank scores in Redis <code>feed:{'{user_id}'}</code> with a 5-minute TTL.</> },
            ]} />
            <p>
              <strong>Push mitigation for prolific authors:</strong> A high follower creator is an account above the 5,000 follower threshold, where one event would cost more than 5,000 feed writes. When such a creator writes an answer, append the answer reference to the author activity index and relevant topic indexes. Followers merge that activity dynamically during read time feed aggregation.
            </p>
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Question Deduplication via Embeddings",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Semantic Question Deduplication</h3>
            <p>
              The deduplication pipeline detects duplicate and semantically overlapping questions at submission time to concentrate discussion into authoritative knowledge hubs.
            </p>
            <p>
              For example, a user types <q>What is the best programming language for beginners?</q> Existing candidate matches include <q>What programming language should beginners learn?</q> and <q>Best first programming language to learn?</q>
            </p>
            <FlowList items={[
              { title: "Generate an embedding", children: "On question submission, generate a dense vector embedding with a sentence-transformers model in about 100 to 200 ms." },
              { title: "Find nearest questions", children: "Perform Approximate Nearest Neighbor (ANN) search against indexed question embeddings in Faiss or Milvus." },
              { title: "Prompt on a likely duplicate", children: <>If cosine similarity exceeds the tuned 0.85 threshold, prompt the user with <q>Similar question already exists</q>.</> },
              { title: "Let the user decide", children: "The user merges into the existing question or confirms their submission is distinct." },
            ]} />
            <p>
              Redirecting duplicate questions into an authoritative thread concentrates answers and discussions, avoiding knowledge fragmentation across 50 near identical threads.
            </p>
            <ContentTable
              headers={["Vector Index Consideration", "Sizing"]}
              rows={[
                { vectorIndexConsideration: "Storage", sizing: "question_embeddings collection in Milvus with 768-dimensional vectors across 500M entries" },
                { vectorIndexConsideration: "Raw vector payload", sizing: "500M x 768 x 4 bytes ≈ 1.536 TB before ANN index structures, metadata, and replicas" },
                { vectorIndexConsideration: "Latency", sizing: "~10ms retrieval for top-5 candidate matches as an illustrative benchmark target, not measured" },
                { vectorIndexConsideration: "Query volume", sizing: "About 6 questions per second, so the cost driver is index size and replicas, not QPS" },
              ]}
            />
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
            <h3>Service Interface</h3>
            <p>
              TypeScript client interface defining question lifecycle models, answer structures, atomic voting payloads, follow operations, search results, and feed pagination contracts:
            </p>
            <CodeBlock language="typescript" code={quoraApiInterface} />
          </section>

          <section>
            <h3>Ask Question Endpoint</h3>
            <p>
              This HTTP POST endpoint submits new questions with topic tags and contextual details.
            </p>
            <CodeBlock language="http" code={askQuestionHttpExample} />
          </section>

          <section>
            <h3>Post Answer Endpoint</h3>
            <p>
              This HTTP POST endpoint publishes an answer to an existing question.
            </p>
            <CodeBlock language="http" code={postAnswerHttpExample} />
          </section>

          <section>
            <h3>Vote on Content Endpoint</h3>
            <p>
              This HTTP POST endpoint records an atomic upvote or downvote against a question or answer.
            </p>
            <CodeBlock language="http" code={voteHttpExample} />
          </section>

          <section>
            <h3>Search Questions Endpoint</h3>
            <p>
              This HTTP GET endpoint retrieves public questions through Elasticsearch lexical search and multi signal reranking with an opaque pagination cursor:
            </p>
            <CodeBlock language="http" code={searchQuestionsHttpExample} />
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
            <h3>Relational Storage: MySQL via Vitess</h3>
            <p>
              The relational schema defines questions, answers, and a composite primary key voting table that enforces uniqueness and supports sharded lookups.
            </p>
            <CodeBlock language="sql" code={mysqlQuora} />
          </section>

          <section>
            <h3>In-Memory Caching: Redis</h3>
            <p>
              Redis stores atomic vote counters, Wilson score sorted sets, user feed pointers, and derived follow indexes.
            </p>
            <CodeBlock language="redis" code={redisQuora} />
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
          <section>
            <h3>Resilience and Failure Mitigations</h3>
            <p>The following table maps system failure modes to operational concerns and architectural mitigations.</p>
            <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />
          </section>

          <section>
            <h3>Vote Count and Wilson Score Concurrency</h3>
            <p>
              Handling race conditions in concurrent voting using atomic database increments paired with asynchronous Wilson score reconciliation:
            </p>
            <p>
              At T=0, the counters are <code>upvotes=100</code> and <code>downvotes=4</code>. Thread A reads (100, 4), votes up, and writes <code>upvotes=101</code>. Thread B also reads (100, 4), votes up, and writes <code>upvotes=101</code>, causing a lost update anomaly.
            </p>
            <p>
              The mitigation is an atomic transaction that inserts or updates the user&apos;s vote row and adjusts the target counters together:
            </p>
            <CodeBlock language="sql" code={`-- For a new upvote
UPDATE answers SET upvotes = upvotes + 1 WHERE answer_id = ?;

-- If an existing downvote changes to an upvote
UPDATE answers SET downvotes = downvotes - 1, upvotes = upvotes + 1 WHERE answer_id = ?;`} />
            <FlowList items={[
              { title: "Commit the vote and counters", children: "The relational database records the user's vote and updates the target counters atomically without a read modify write race." },
              { title: "Handle direction changes", children: "The same transaction decrements the old counter and increments the new counter." },
              { title: "Filter ranking inputs", children: <>Only votes with <code>counts_for_rank = true</code>, from accounts older than 7 days, change <code>rank_upvotes</code> and <code>rank_downvotes</code>.</> },
              { title: "Recompute the score", children: <>An asynchronous worker recomputes <code>wilson_score</code> from <code>(rank_upvotes, rank_downvotes)</code> in 30-second batches for hot questions, not per vote.</> },
              { title: "Refresh derived state", children: <>Redis vote counters and <code>answer_order</code> sorted sets are refreshed from authoritative database state after commit.</> },
            ]} />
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
          <section>
            <h3>Related Problems and Core Concepts</h3>
            <p>
              Knowledge discovery and community Q&A systems link directly to discussion ranking architectures explored in{" "}
              <Link prefetch={false} href="/system-design/problems/10-reddit-discussion-forum" className="content-internal-link">
                Reddit Discussion Forum
              </Link>{" "}
              and timeline fan-out pipelines in{" "}
              <Link prefetch={false} href="/system-design/problems/06-news-feed-system" className="content-internal-link">
                News Feed System
              </Link>.
              Handling spam detection, abusive behavior, and report triage connects to{" "}
              <Link prefetch={false} href="/system-design/problems/81-content-moderation-system" className="content-internal-link">
                Content Moderation System
              </Link>,
              while direct user-to-user messaging is examined in{" "}
              <Link prefetch={false} href="/system-design/problems/07-real-time-chat" className="content-internal-link">
                Real-Time Chat
              </Link>.
              For approximate nearest-neighbor vector deduplication, review{" "}
              <Link prefetch={false} href="/system-design/problems/113-vector-database-semantic-search" className="content-internal-link">
                Vector Database and Semantic Search
              </Link>.
              To master foundational scaling concepts, explore{" "}
              <Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">
                Indexing and Query Optimization
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">
                Caching Patterns and Invalidation
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">
                Sharding and Partitioning
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">
                CDN and Edge Delivery
              </Link>, and{" "}
              <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">
                System Design Interview Patterns
              </Link>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip the deep dives on author expertise and search scaling unless interviewing for a staff level role.</p>
                <ul className="minute-cut-list">
                  <li>Anchor on core Q&A entities including questions, answers, topics, and votes (5 min)</li>
                  <li>Rank answers using Wilson score confidence intervals rather than raw upvote counts (6 min)</li>
                  <li>Mandate server side rendering with Next.js and CDN caching for organic SEO crawlability (5 min)</li>
                  <li>Shard MySQL horizontally with Vitess by question ID and cache hot pages at the edge (5 min)</li>
                  <li>Generate feeds with hybrid push and pull fan-out across followed topics and authors (4 min)</li>
                </ul>
              </li>
              <li>Anchor discussion on fundamental Q&A domain entities including questions, answers, topics, and votes, clarifying that browsing and search reads outnumber posting and voting writes by two orders of magnitude.</li>
              <li>Establish answer ranking based on Wilson score confidence intervals rather than naive upvote totals, ensuring that a single-vote answer cannot rank above an authoritative response with hundreds of upvotes.</li>
              <li>Mandate server side rendering for public question pages using Next.js, because web crawlers require complete semantic HTML and client only single page applications lose significant organic search traffic.</li>
              <li>Shard MySQL horizontally using Vitess partitioned by question ID, and cache popular question pages at edge CDN locations with a 5-minute time to live.</li>
              <li>Implement personalized feed generation with a hybrid fan-out model that pulls recent updates from followed topics on demand while fanning out posts for creators with manageable follower counts.</li>
              <li>Deploy dedicated Elasticsearch clusters for full text lexical search across questions and answers, applying multi signal reranking based on quality scores and topic filters.</li>
              <li>Handle concurrent voting through atomic database increments like <code>UPDATE answers SET upvotes = upvotes + 1</code>, batching asynchronous Wilson score recalculations every 30 seconds.</li>
              <li>Warn against the common pitfall of ranking answers by simple upvote minus downvote subtraction, because controversial answers with high downvote rates will unfairly dominate high confidence domain responses.</li>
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
            <h3>Server Side Rendering vs Client Side Rendering for SEO</h3>
            <p>
              Crawlability and indexing efficiency directly influence organic discovery for question and answer platforms.
            </p>
            <ContentTable
              headers={["Approach", "Execution Flow", "Trade-offs"]}
              rows={[
                {
                  approach: "Client Side Rendering (Single Page Application)",
                  executionFlow: "A web crawler requests HTML, receives an empty shell div, and must execute JavaScript to render content.",
                  tradeOffs: "Crawlers may defer or inconsistently execute JavaScript, which can delay indexing and make public content less reliably discoverable.",
                },
                {
                  approach: "Server-Side Rendering with Edge Caching (production standard)",
                  executionFlow: "Node.js or Next.js servers render full semantic HTML with complete question and answer text before transmitting the payload.",
                  tradeOffs: "Crawlers instantly index complete semantic text without rendering delays or JavaScript execution risks. CloudFront caches full HTML documents for a 5-minute TTL. Client side hydration overlays live vote counters, bookmark states, and personalized recommendations after initial paint.",
                },
              ]}
            />
            <p>
              Assuming search engines generate a major share of platform traffic, server side rendering is the preferred production approach for public Q&amp;A pages.
            </p>
          </section>

          <section>
            <h3>Relational MySQL via Vitess vs Document Store</h3>
            <p>
              This comparison evaluates ACID transaction guarantees, join relationships, and unbounded document scaling.
            </p>
            <ContentTable
              headers={["Model", "Advantages", "Trade-offs"]}
              rows={[
                {
                  model: "Relational Model (MySQL via Vitess)",
                  advantages: "Structured relationships across questions, answers, and votes map cleanly to relational foreign keys. Transactional row updates provide strong consistency for atomic vote tallies. MySQL FULLTEXT can provide an early fallback search path, while production retrieval uses Elasticsearch with BM25 and additional ranking signals. Vitess enables transparent horizontal sharding based on question_id keys.",
                  tradeOffs: "Schema evolution across billions of records requires managed online schema migration tooling.",
                },
                {
                  model: "Document Model (MongoDB or DocumentDB)",
                  advantages: "Flexible document schema accommodates varying answer metadata and rich media attachments. Embedding answers inside question documents allows single read document retrieval.",
                  tradeOffs: "Unbounded document growth risks violating the 16 MB BSON document size ceiling on popular questions. Lack of relational joins pushes vote tally aggregation and cross entity consistency into application level code.",
                },
              ]}
            />
          </section>

          <section>
            <h3>Multi Signal Search Ranking Pipeline</h3>
            <p>
              This pipeline executes full text lexical matching followed by engagement weighted reranking.
            </p>
            <p>Search execution for the query <q>best database for analytics</q> proceeds through these stages:</p>
            <FlowList items={[
              { title: "Lexical retrieval", children: <>Query the Elasticsearch cluster across denormalized question title, question body, answer text, and topic tag fields using BM25 relevance scoring. Return question documents and deduplicate answer or topic matches by <code>question_id</code>.</> },
              { title: "Eligibility filtering", children: "Exclude closed, merged, removed, or spam flagged content from the candidate set." },
              { title: "Engagement reranking", children: "Score the remaining bounded candidate set using a weighted feature combination." },
              { title: "Presentation", children: "Return the top 20 ranked questions enriched with the highest-scoring eligible answer snippet." },
            ]} />
            <Formula>{String.raw`\begin{aligned}\mathrm{search\_score} = {} & w_1 \times \mathrm{text\_relevance\ (BM25)} \\ &+ w_2 \times \mathrm{answer\_quality} \\ &+ w_3 \times \mathrm{view\_count} \\ &+ w_4 \times \mathrm{recency} \\ &+ w_5 \times \mathrm{follow\_count}\end{aligned}`}</Formula>
            <p>
              <code>answer_quality</code> is the precomputed quality aggregate from top ranked eligible answers, <code>view_count</code> is historical question engagement, <code>recency</code> is the temporal decay factor favoring fresh updates, and <code>follow_count</code> is community subscriber volume.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
