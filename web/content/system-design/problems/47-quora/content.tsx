import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "DAU", calculation: "Given", value: "100M" },
  { metric: "Questions asked / day", calculation: "Given", value: "500K" },
  { metric: "Answers posted / day", calculation: "Given", value: "2M" },
  { metric: "Votes / day", calculation: "Given", value: "50M" },
  { metric: "Feed views / sec", calculation: "Peak planning target", value: "~30K" },
  { metric: "Search queries / sec", calculation: "Peak planning target", value: "~10K" },
  { metric: "Avg answer size", calculation: "Given", value: "2 KB" },
  { metric: "Total content storage", calculation: "Given current corpus", value: "1 TB questions + 4 TB answers" },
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
    body                     TEXT,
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
    FULLTEXT INDEX idx_search (title, body),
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
    wilson_score             DOUBLE DEFAULT 0,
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
    created_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (question_id, target_type, target_id, user_id),
    INDEX idx_user_votes (user_id, created_at)
);

-- For target_type='question', target_id equals question_id.
-- For target_type='answer', question_id identifies the parent question.
-- This keeps vote records related to a question within the same question based shard.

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

# Wilson score sorted set for rank ordering within a question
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

const wilsonScoreExplainer = `Simple upvote - downvote subtraction:
  Answer A: 100 up, 2 down -> score = 98
  Answer B: 5 up, 0 down -> score = 5
  Result: A ranks higher, which appears reasonable.

Failure modes of naive subtraction:
  Answer C: 1 up, 0 down -> score = 1
  Answer D: 500 up, 400 down -> score = 100
  Result: D ranks higher, but it is heavily controversial (44% downvote rate).
  Answer C shows 100% approval but has only 1 vote, yielding low statistical confidence.

Wilson Score Interval (statistical lower bound):
  Considers both the ratio of positive votes and the total sample size.
  Low confidence (few votes): lower bound of the score remains low, preventing premature promotion.
  High confidence (many votes, high positive ratio): lower bound ranks near the observed mean.
  
  Formula (lower bound of 95% confidence interval):
  score = (p + z^2 / (2n) - z * sqrt((p * (1 - p) + z^2 / (4n)) / n)) / (1 + z^2 / n)
  where:
    p = upvotes / total_votes
    n = total_votes (upvotes + downvotes)
    z = 1.96 (for a 95% two-sided confidence interval)`;

const feedGenerationDesign = `Feed generation candidate sources:
  1. New answers posted to followed questions
  2. Newly asked questions tagged with followed topics
  3. Activity updates and answers authored by followed users
  4. Trending and system-recommended questions across related spaces

Hybrid feed model:
  1. Read recent candidate IDs from derived topic and author activity indexes rather than scattering across every question shard
  2. For creators and topics whose follower fan out fits the write budget, push content IDs into follower feed caches through bounded Kafka consumer batches. Partition very large follower sets into bounded buckets so one hot key does not overwhelm a single worker.
  3. For high follower creators or topics, suppress synchronous fan out and merge recent activity during feed reads
  4. Merge candidates, apply ranking and visibility filters, deduplicate content, and return the top 50 items
  5. Store precomputed content IDs and rank scores in Redis feed:{user_id} with a 5-minute TTL

Push mitigation for prolific authors:
  Define a high follower creator as an account whose follower count makes synchronous fan out exceed the configured write budget.
  When such a creator writes an answer, append the answer reference to the author activity index and relevant topic indexes. Followers merge that activity dynamically during read time feed aggregation.`

const questionDedupPipeline = `Sample input:
  User types: "What is the best programming language for beginners?"
  Existing candidate matches:
    "What programming language should beginners learn?"
    "Best first programming language to learn?"

Real time deduplication pipeline:
  1. On question submission: generate dense vector embedding using BERT or sentence-transformers
  2. Perform Approximate Nearest Neighbor (ANN) search against indexed question embeddings in Faiss or Milvus
  3. If cosine similarity exceeds the tuned 0.85 threshold: prompt the user with "Similar question already exists"
  4. User selection: merge into the existing question or confirm their submission is distinct
  
Consolidation benefit:
  Redirecting duplicate questions into an authoritative thread concentrates answers and discussions,
  avoiding knowledge fragmentation across 50 near identical threads.

Vector index sizing:
  Storage: question_embeddings collection in Milvus (768-dimensional vectors across 500M entries)
  Raw vector payload: 500M x 768 x 4 bytes ≈ 1.536 TB before ANN index structures, metadata, and replicas
  Latency: ~10ms retrieval for top-5 candidate matches as an illustrative benchmark target`;

const voteConcurrencyExplainer = `Concurrent vote collision trace:
  T=0: upvotes=100, downvotes=4
  Thread A: reads (100, 4) -> votes up -> writes upvotes=101
  Thread B: reads (100, 4) -> votes up -> writes upvotes=101 (Lost update anomaly)

Mitigation strategy: Atomic transaction
  INSERT or update the user's vote row and adjust the target counters in one transaction.
  For a new upvote:
    UPDATE answers SET upvotes = upvotes + 1 WHERE answer_id = ?;
  If an existing downvote changes to an upvote:
    UPDATE answers SET downvotes = downvotes - 1, upvotes = upvotes + 1 WHERE answer_id = ?;

Score reconciliation pipeline:
  1. Relational database records the user's vote and updates the target counters atomically without a read modify write race.
  2. The same transaction handles vote direction changes by decrementing the old counter and incrementing the new counter.
  3. An asynchronous worker recomputes wilson_score from the updated (upvotes, downvotes) totals.
  4. Redis vote counters and answer_order sorted sets are refreshed from authoritative database state.
  5. Score recomputations execute in 30-second batches rather than firing per individual vote event.`;

const ssrTradeoffs = `Client Side Rendering (Single Page Application):
  Execution flow: Web crawler requests HTML, receives an empty shell div, and must execute JavaScript to render content.
  Disadvantages: Crawlers may defer or inconsistently execute JavaScript, which can delay indexing and make public content less reliably discoverable.

Server-Side Rendering with Edge Caching (Production standard):
  Execution flow: Node.js or Next.js servers render full semantic HTML with complete question and answer text before transmitting the payload.
  Advantages: Crawlers instantly index complete semantic text without rendering delays or JavaScript execution risks.
  Edge caching: Full HTML documents are cached across CloudFront edge locations with a 5-minute TTL.
  Dynamic personalization: Client side hydration overlays live vote counters, bookmark states, and personalized recommendations after initial paint.
  Impact: Assuming search engines generate a major share of platform traffic, server side rendering is the preferred production approach for public Q&A pages.`;

const databaseTradeoffs = `Relational Model (MySQL via Vitess):
  Advantages:
    - Structured relationships across questions, answers, and votes map cleanly to relational foreign keys.
    - Transactional row updates provide strong consistency for atomic vote tallies.
    - MySQL FULLTEXT can provide an early fallback search path. Production retrieval uses Elasticsearch with BM25 and additional ranking signals.
    - Vitess enables transparent horizontal sharding based on question_id keys.
  Trade-offs:
    - Schema evolution across billions of records requires managed online schema migration tooling.

Document Model (MongoDB or DocumentDB):
  Advantages:
    - Flexible document schema accommodates varying answer metadata and rich media attachments.
    - Embedding answers inside question documents allows single read document retrieval.
  Trade-offs:
    - Unbounded document growth risks violating the 16 MB BSON document size ceiling on popular questions.
    - Lack of relational joins pushes vote tally aggregation and cross entity consistency into application level code.`;

const searchRankingPipeline = `Search execution flow for query: "best database for analytics"

Pipeline stages:
  1. Lexical retrieval: Query the Elasticsearch cluster across denormalized question title, question body, answer text, and topic tag fields using BM25 relevance scoring. Return question documents and deduplicate answer or topic matches by question_id.
  2. Eligibility filtering: Exclude closed, merged, removed, or spam flagged content from the candidate set.
  3. Engagement reranking: Score the remaining bounded candidate set using a weighted feature combination:
     search_score = w1 * text_relevance (BM25)
                  + w2 * answer_quality (precomputed quality aggregate from top ranked eligible answers)
                  + w3 * view_count (historical question engagement)
                  + w4 * recency (temporal decay factor favoring fresh updates)
                  + w5 * follow_count (community subscriber volume)
  4. Presentation: Return the top 20 ranked questions enriched with the highest-scoring eligible answer snippet.`;

const ftRows = [
  {
    concern: "Vote manipulation",
    solution: "Enforce rate limits per IP and account while counting ranking weight only from accounts older than 7 days",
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



const commonApiErrors = buildApiErrors(["search"], []);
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
        "Design Quora, a large scale Q&A platform where users ask questions, write answers, upvote quality responses, and follow topics. Support 100M DAU with a read heavy workload of 30K feed views per second and 10K search queries per second, establishing quality answer ranking as the core differentiator.",
      clarifyingQuestions: [
        {
          question: "Should we deduplicate semantically similar questions at submission time?",
          why: "Ingesting 500K questions daily with semantic overlap fragments knowledge. Deduplication uses embedding similarity comparisons while balancing submission latency.",
        },
        {
          question: "How should answers be ranked: using raw upvotes, a Wilson score confidence interval, or author domain expertise?",
          why: "Raw upvotes favor controversial answers with high downvote ratios. Wilson score intervals handle low sample sizes gracefully, and expertise weighting elevates domain authorities.",
        },
        {
          question: "Is search engine optimization and web crawlability a first class requirement?",
          why: "Quora derives significant organic reach from indexed Q&A pages. CDN edge caching TTLs and server side rendering directly determine search engine indexing success.",
        },
        {
          question: "How should timeline feeds be delivered: via pull on load or push fan-out for followed topics?",
          why: "Baseline browsing traffic is read dominant (1M non feed and non search reads per minute vs 10K answer writes per minute). Dedicated feed and search capacity is modeled separately, and hybrid fan out isolates prolific authors from high volume updates.",
        },
      ],
      inScope: [
        "Question deduplication",
        "Answer ranking",
        "Topic graph",
        "Expertise scoring",
        "Knowledge base search",
        "Capacity estimation with shown math",
      ],
      outOfScope: [
        "Full ads auction and monetization stack",
        "Building the full moderation infrastructure at scale beyond the basic moderation integration described here",
        "Direct messaging and private chat",
      ],
      assumptions: [
        "100M DAU, 500K questions asked per day, 2M answers posted per day, and 50M votes recorded per day",
        "Feed and search p99 latency must stay below 500ms, and Elasticsearch CDC index freshness lag must remain under 30 seconds",
        "Read heavy traffic profile with 30K feed views per second compared to approximately 100 peak content writes per second",
      ],
    },
    probes: [
      {
        question: "How do you catch duplicate questions before fragmenting the knowledge base?",
        answer:
          "On question submission, the service embeds the title and body using a sentence transformer model, then executes an approximate nearest neighbor search against Milvus or Faiss. If cosine similarity exceeds 0.85, the UI suggests existing questions before writing a new record. Asynchronous deduplication pipelines handle post-creation merges. The trade-off balances roughly 200ms of embedding latency during submission against fragmented knowledge graphs across 500K daily questions.",
        level: "senior",
      },
      {
        question: "Why Wilson score instead of raw upvotes for answer ranking?",
        answer:
          "Wilson score confidence intervals model feedback statistically, preventing single-vote answers from ranking above established responses. Redis sorted sets under answer_order:{question_id} order answers by wilson_score. Incoming votes increment Redis counters atomically, followed by asynchronous flushes to MySQL. Ranking blends the Wilson score with author topic expertise and temporal recency decay, penalizing controversial answers with high downvote ratios.",
        level: "senior",
      },
      {
        question: "How does the topic graph power feeds and expertise?",
        answer:
          "The relationship graph connects users, topics, and questions stored within relational topic_follows and question_topics tables. Feed generation executes a union across recent questions in followed topics and answers by followed contributors. Topic expertise tallies accepted answers and positive votes per topic, using recursive CTEs or offline Spark jobs to maintain precomputed expertise scores.",
        level: "senior",
      },
      {
        question: "How do you score author expertise without gaming?",
        answer:
          "Per-user per topic scores derive from verified credentials, accepted answers, and upvote ratios in specific tags. Scores reside in Redis under expertise:{user_id}:{topic} as tunable multipliers, with 1.0 to 3.0 used as an illustrative range. Inactive contributors experience exponential score decay over time, preventing drive by viral answers from outranking verified authorities. Scores are computed offline through daily Spark pipelines and cached for online inference.",
        level: "staff",
      },
      {
        question: "MySQL FULLTEXT vs Elasticsearch for Quora-scale search?",
        answer:
          "Database full text indexing can be sufficient for early workloads with simple relevance needs, but a dedicated Elasticsearch cluster is preferable once multi signal ranking, language analysis, and horizontal search scaling are required. Elasticsearch clusters provide multi language analyzers, custom function scoring, and horizontal replica scaling supporting 10K queries per second. Debezium CDC tails the database binlog to keep index freshness lag under 30 seconds.",
        level: "staff",
      },
      {
        question: "What is the first thing that breaks as traffic grows 10x?",
        answer:
          "Elasticsearch clusters are the first scaling concern in this scenario when search throughput approaches the illustrative 100K queries per second target over 5 TB of index data. Mitigations include topic based index sharding, dedicated query replicas, and caching top 1,000 frequent queries in Redis. The secondary bottleneck is timeline generation for users following hundreds of topics, which is handled through derived indexes, bounded Kafka fan out, and read time merging for high follower sources.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: MVP with Relational Storage and Basic Search",
        description:
          "Questions and answers persist in MySQL with native full text indexes. Feed retrieval executes on demand queries against followed topics upon page load, while answers rank by raw upvote counts for workloads below 1M DAU.",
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
          rationale: "Precomputed feed:{user_id} in Redis. Fall back to pulling from followed topics when the cache is unavailable.",
        },
        {
          metric: "Search query p99 latency",
          target: "< 300ms",
          rationale: "Elasticsearch with three illustrative query capable replicas sized for the 10K queries per second target",
        },
        {
          metric: "Search index freshness",
          target: "< 30 seconds",
          rationale: "Debezium CDC from the MySQL or Vitess source to Elasticsearch",
        },
        {
          metric: "Answer post p99 latency",
          target: "< 1 second",
          rationale: "Write to MySQL + async ES index + Redis score init",
        },
      ],
      incidents: [
        {
          scenario: "Elasticsearch cluster yellow or red status",
          detection: "Search p99 latency exceeds 500ms, and the cluster health endpoint returns yellow status",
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
            <li><strong>Read Heavy Optimization</strong>: Accommodate an asymmetric traffic profile where baseline non feed and non search reads reach 1,000,000 reads per minute while answer writes reach 10,000 per minute. The dedicated feed and search capacity targets are tracked separately at roughly 30,000 feed views per second and 10,000 search queries per second.</li>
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
            Capacity calculations model an asymmetric social knowledge platform where read traffic and search volume outpace author contributions by orders of magnitude.
          </p>
          <CapacityTable rows={capacityRows} />
          <section>
            <h3>Throughput and Storage Sizing Details</h3>
            <p>These calculations derive read amplification, write rates, and multi year storage requirements.</p>
            <ul>
              <li><strong>Write Throughput</strong>: 500,000 questions per day generate approximately 5.8 questions per second, while 2,000,000 answers per day contribute roughly 23.1 answers per second. Peak write traffic reaches roughly 100 writes per second.</li>
              <li><strong>Voting Ingestion Throughput</strong>: 50,000,000 votes per day correspond to an average write rate of roughly 579 votes per second, peaking at approximately 1,500 votes per second during peak global hours.</li>
              <li><strong>Read Throughput</strong>: 100 million daily active users viewing feeds result in roughly 30,000 feed queries per second at peak, while search traffic accounts for approximately 10,000 search queries per second.</li>
              <li><strong>Annual Storage Growth</strong>: 500,000 questions per day at an average size of 2 KB produce roughly 1 GB of question text daily, totaling approximately 365 GB annually. With 2,000,000 answers per day at 2 KB each, answer text adds 4 GB daily or roughly 1.46 TB annually. Over five years, raw text storage requires roughly 9.1 TB before indexing and replication.</li>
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
            <CodeBlock language="text" code={wilsonScoreExplainer} />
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
            <CodeBlock language="text" code={feedGenerationDesign} />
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
            <CodeBlock language="text" code={questionDedupPipeline} />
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
            <CodeBlock language="text" code={voteConcurrencyExplainer} />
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
            <CodeBlock language="text" code={ssrTradeoffs} />
          </section>

          <section>
            <h3>Relational MySQL via Vitess vs Document Store</h3>
            <p>
              This comparison evaluates ACID transaction guarantees, join relationships, and unbounded document scaling.
            </p>
            <CodeBlock language="text" code={databaseTradeoffs} />
          </section>

          <section>
            <h3>Multi Signal Search Ranking Pipeline</h3>
            <p>
              This pipeline executes full text lexical matching followed by engagement weighted reranking.
            </p>
            <CodeBlock language="text" code={searchRankingPipeline} />
          </section>
        </div>
      ),
    },
  ],
};
