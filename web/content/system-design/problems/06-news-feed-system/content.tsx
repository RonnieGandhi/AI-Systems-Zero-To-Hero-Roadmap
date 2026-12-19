import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Daily active users (DAU)", calculation: "Given product assumption", value: "500M" },
  { metric: "New posts created daily", calculation: "500M DAU x 0.2 posts per user", value: "100M (~1,157 posts / sec avg)" },
  { metric: "Daily feed views", calculation: "500M DAU x 10 views per user", value: "5B (~57,870 reads / sec avg, peak 3x: ~175K / sec)" },
  { metric: "Average followers per user", calculation: "Product distribution assumption", value: "200 followers" },
  { metric: "Average post metadata size", calculation: "Text, media links, and author pointers", value: "1 KB" },
  { metric: "Timeline cache size per user", calculation: "500 post pointers x 16 bytes", value: "8 KB per active user" },
  { metric: "Daily fan-out writes (pure push model)", calculation: "100M posts x 200 followers", value: "20B writes per day" },
  { metric: "Average fan-out write throughput", calculation: "20B writes ÷ 86,400 seconds", value: "~231,481 writes / sec" },
];

const createPostHttpExample = `POST /api/v1/posts
Authorization: Bearer <user_token>
Content-Type: application/json

{
  "content": "Exploring distributed feed architectures with hybrid fan-out strategies.",
  "media_ids": ["img_9f8b4c2e-6d1a-4f5e"],
  "privacy": "public"
}

HTTP/1.1 201 Created
Content-Type: application/json

{
  "post_id": "1541815603606036480",
  "author_id": "usr_82910482",
  "created_at": "2026-03-13T10:00:00.000Z",
  "status": "published"
}`;

const getFeedHttpExample = `GET /api/v1/feed?page_size=20&cursor=eyJ2IjoxLCJzbmFwc2hvdF9pZCI6IjY5YWYwMSIsInBvc2l0aW9uIjoyMH0
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "posts": [
    {
      "post_id": "1541815603606036480",
      "author": {
        "user_id": "usr_82910482",
        "name": "Sarah Connor",
        "avatar_url": "https://cdn.example.com/avatars/usr_82910482.jpg"
      },
      "content": "Exploring distributed feed architectures with hybrid fan-out strategies.",
      "media": [
        {
          "url": "https://cdn.example.com/media/img_9f8b4c2e.jpg",
          "type": "image"
        }
      ],
      "reactions_count": 142,
      "comments_count": 18,
      "created_at": "2026-03-13T10:00:00.000Z"
    }
  ],
  "next_cursor": "eyJ2IjoxLCJzbmFwc2hvdF9pZCI6IjY5YWYwMSIsInBvc2l0aW9uIjo0MH0",
  "has_more": true
}`;

const clientApiInterface = `export type PrivacyLevel = "public" | "friends" | "private";
export type MediaType = "image" | "video" | "link";

export interface CreatePostRequest {
  content: string;
  mediaIds?: string[];
  privacy: PrivacyLevel;
}

export interface PostAuthor {
  userId: string;
  name: string;
  avatarUrl: string;
}

export interface PostMediaItem {
  url: string;
  type: MediaType;
  thumbnailUrl?: string;
}

export interface FeedPost {
  postId: string;
  author: PostAuthor;
  content: string;
  media: PostMediaItem[];
  reactionsCount: number;
  commentsCount: number;
  createdAt: string;
}

export interface GetFeedResponse {
  posts: FeedPost[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface FeedServiceClient {
  createPost(request: CreatePostRequest): Promise<{ postId: string; createdAt: string }>;
  getHomeFeed(pageSize: number, cursor?: string): Promise<GetFeedResponse>;
  followUser(targetUserId: string): Promise<{ success: boolean }>;
  unfollowUser(targetUserId: string): Promise<{ success: boolean }>;
}`;

const postsSchema = `CREATE TABLE posts (
    post_id     BIGINT PRIMARY KEY, -- 64-bit Snowflake identifier
    user_id     BIGINT NOT NULL,
    content     TEXT,
    media_urls  JSON,
    privacy     VARCHAR(16) DEFAULT 'public', -- 'public', 'friends', 'private'
    is_deleted  BOOLEAN DEFAULT FALSE,
    created_at  TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_user_created (user_id, created_at DESC)
);

CREATE TABLE post_outbox_events (
    event_id    BIGINT PRIMARY KEY AUTO_INCREMENT,
    post_id     BIGINT NOT NULL,
    payload     JSON NOT NULL,
    status      VARCHAR(16) DEFAULT 'PENDING', -- 'PENDING', 'PUBLISHED', 'FAILED'
    created_at  TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_status_created (status, created_at)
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
    followed_at  TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, follower_id)
);`;

const kafkaPostEventSchema = `{
  "event_id": "evt_9831048201",
  "post_id": "1541815603606036480",
  "author_user_id": "usr_82910482",
  "content_preview": "Exploring distributed feed architectures...",
  "created_at": "2026-03-13T10:00:00.000Z",
  "is_celebrity": false,
  "follower_count": 200
}`;

const kafkaEventDesign = `Topic: new-posts
  Partitions: 128
  Partition key: author_user_id (preserves chronological order per author)
  Retention: 7 days
  Replication factor: 3, min.insync.replicas: 2

Producer: Transactional Outbox Relay / CDC Worker
  Guarantees: At-least-once delivery from MySQL post_outbox_events table
  Event Schema: { event_id, post_id, author_user_id, created_at, is_celebrity, follower_count, content_preview }

Consumer Groups:
  1. fan-out-workers: Writes post_id pointers into follower Redis sorted set timelines (bypassed for high-follower celebrity accounts)
  2. notification-workers: Emits push notifications to close friends and high-affinity contacts
  3. search-indexer: Streams post content into Elasticsearch for full-text discovery
  Dead Letter Queue: new-posts-dlq after 3 retries, with lag alerts configured for delays above 30 seconds

Synchronous Ingress Path:
  Validate payload -> Persist post record and outbox event in MySQL in a single atomic transaction -> Return 201 Created

Asynchronous Outbox and Fan-Out Path:
  Outbox Publisher polls or tails transaction log -> Publishes event to Kafka -> Fan-out workers query follower graph -> Pipeline idempotent ZADD operations into follower Redis timelines -> Commit Kafka consumer offsets`;

const commonApiErrors = buildApiErrors(["queue"], []);

export const content: ProblemContent = {
  slug: "06-news-feed-system",
  quickCard: {
    kind: "hld",
    archetype: "A read-heavy feed with Redis timelines precomputed for normal authors and celebrities pulled at read time, so no single post causes a write storm.",
    decisions: [
      { choice: "Hybrid fan-out with an adaptive celebrity threshold", why: "Push for normal authors keeps reads fast, while pull for celebrities avoids 50 million writes from a single post." },
      { choice: "Transactional outbox from MySQL to Kafka", why: "The post row and outbox event commit in one transaction, so a crash before publishing cannot lose the event." },
      { choice: "Redis sorted set `feed:{user_id}` capped at 500 entries", why: "Unique members make retried `ZADD` idempotent, and `ZREMRANGEBYRANK` trims each timeline to about 8 KB." },
      { choice: "Lazy invalidation during feed hydration", why: "Timeline membership is not authorization to show a post, so deletes and blocks avoid millions of `ZREM` calls." },
      { choice: "Two-stage ranking with a 50 ms timeout", why: "About 500 candidates are ML scored, and a timeout falls back to reverse-chronological Redis order." },
    ],
    numbers: [
      { label: "peak feed reads per second", value: "175,000" },
      { label: "timeline writes per day under pure push", value: "20 billion" },
      { label: "home feed read p99 latency", value: "< 200 ms" },
      { label: "timeline cache per active user", value: "8 KB" },
    ],
    failures: [
      { what: "A viral event backs up fan-out consumers", fix: "Scale fan-out workers, lower the celebrity threshold to divert more creators to pull mode, and prioritize active user feeds." },
      { what: "The Redis timeline cluster runs out of memory", fix: "Trim timelines from 1,000 to 500 entries, move inactive users to the on-read pull model, and rebalance across more nodes." },
      { what: "The ranking service times out or goes down", fix: "A circuit breaker bypasses ML scoring and the Feed Service serves reverse-chronological feeds from the sorted sets." },
    ],
    followUps: [
      "How do you paginate a ranked feed without duplicate or skipped posts between pages?",
      "A user returns after months and their timeline was evicted. How do you rebuild it?",
      "How do you classify an account as a celebrity, and what happens when that threshold moves?",
    ],
  },
  stars: 4,
  category: "social",
  difficulty: "medium",
  companies: ["Meta", "Twitter", "LinkedIn", "ByteDance"],
  apiErrorDomains: ["queue"],
  relatedConcepts: [
    "12-caching-patterns-and-invalidation",
    "09-sharding-and-partitioning",
    "04-scaling-0-to-1m-users",
    "31-system-design-interview-patterns",
  ],
  seniorDepth: {
    slug: "06-news-feed-system",
    targetLevel: "senior",
    sheetGuidance: {
      arch25:
        "Fan-out on write vs fan-out on read vs hybrid architectures with adaptive celebrity thresholds. Structure Redis sorted set timelines, design feed ranking as an isolated read pipeline, and apply pull-based models for low-activity accounts.",
      arch50:
        "Transactional outbox reliable event publication, lazy invalidation across moderation and privacy changes, ranking feature store freshness, cold-start timeline reconstruction, and cursor pagination across both reverse-chronological and ranked feeds.",
      arch75:
        "Staff-level depth: eventual consistency reconciliation of fan-out pipelines, dynamic ad injection without disrupting cursor navigation, and real-time operational thresholds for automated celebrity classification.",
    },
    preamble: {
      prompt:
        "Design a scalable news feed system similar to Facebook or Instagram. Users follow other accounts, create multimedia posts, and view a personalized home feed populated with recent and relevant content from followed creators. The system must support high read-to-write ratios, infinite scroll pagination, ranking layers, and high-follower celebrity accounts.",
      clarifyingQuestions: [
        {
          question: "Should the feed be strictly reverse-chronological or ranked by engagement relevance?",
          why: "Reverse-chronological feeds execute fast sorted set merges, whereas ranked feeds require a two-stage candidate retrieval and scoring pipeline.",
        },
        {
          question: "What does the follower distribution look like across the user base?",
          why: "High-follower celebrity accounts with millions of followers create massive write amplification under naive push models, necessitating a hybrid fan-out architecture.",
        },
        {
          question: "What is the expected read-to-write ratio and acceptable feed staleness window?",
          why: "A typical 100:1 read-to-write ratio with a 5-second staleness tolerance allows asynchronous queue decoupling and precomputed timeline caching.",
        },
        {
          question: "What content types are supported: plain text only or rich media attachments?",
          why: "Media attachments require separate object storage uploads and CDN edge caching, storing only lightweight pointer references in feed caches.",
        },
      ],
      inScope: [
        "Post creation and reliable asynchronous fan-out to follower timelines using a transactional outbox",
        "Home timeline feed retrieval API with opaque cursor pagination supporting both chronological and ranked modes",
        "Celebrity high-fanout isolation using adaptive hybrid push and pull strategies",
        "Two-phase ranking layer integration with bounded candidate generation and ML scoring",
        "Social graph relationship storage with low-latency caching and authoritative persistence",
      ],
      outOfScope: [
        "Offline ML ranking model training pipelines",
        "Ephemeral stories and short-form video streaming infrastructure",
        "Nested comment thread tree generation",
      ],
      assumptions: [
        "500 million daily active users generating 100 million new posts daily",
        "Average of 200 followers per user, with roughly 0.1% of accounts classified as high-follower creators",
        "Feed reads exceed post creations by roughly 50 to 1, with a target p99 read latency under 200 ms",
      ],
    },
    probes: [
      {
        question: "How do fan-out on write, fan-out on read, and hybrid architectures compare mathematically?",
        answer:
          "Fan-out on write pushes post pointer IDs into follower Redis sorted set timelines immediately upon creation. This avoids aggregating across hundreds of normal followee timelines at query time, but creates severe write amplification for accounts with millions of followers. Fan-out on read stores the post in the author's timeline only and merges posts across all followees at query time, keeping writes cheap at the expense of high read latency. The hybrid approach uses fan-out on write for standard creators and switches to fan-out on read for high-follower accounts based on an adaptive threshold (such as 10,000 followers or high posting velocity). For an average workload of 100 million posts daily with 200 followers per user, fan-out workers process roughly 20 billion timeline writes per day asynchronously through Kafka.",
        level: "senior",
      },
      {
        question: "How does the system resolve the celebrity problem when an account with 50 million followers posts?",
        answer:
          "When an account exceeding the adaptive celebrity threshold publishes a post, the fan-out worker skips write-time fan-out entirely. The post record is stored in the author's durable timeline and cached at the edge. When a follower requests their home feed, the Feed Service retrieves the precomputed timeline for normal followees and concurrently queries a bounded set of recent posts from followed celebrities. The service merges these candidates, evaluates visibility and relationship state, scores them with the ranking engine, and hydrates the top items.",
        level: "staff",
      },
      {
        question: "How are Redis timelines structured and paginated without duplicates or drift?",
        answer:
          "Each user timeline is stored in a Redis sorted set under the key feed:{user_id}, using the Snowflake post ID or creation timestamp in milliseconds as the score and the post ID string as the member. Redis sorted set members are unique, so worker retries update existing scores rather than creating duplicate entries. Timelines are capped at 500 to 1,000 entries by trimming older members with ZREMRANGEBYRANK. For reverse-chronological feeds, clients paginate using score boundaries. For dynamically ranked feeds, an opaque snapshot cursor preserves session context and window boundaries to prevent duplicate items or jumping feeds across page loads.",
        level: "senior",
      },
      {
        question: "Where does machine learning ranking fit into the feed retrieval pipeline?",
        answer:
          "Feed generation runs in two distinct stages. In the candidate generation phase, the Feed Service retrieves approximately 500 recent post IDs from the precomputed timeline and merges a bounded window of recent posts from followed celebrities. In the scoring phase, a dedicated Ranking Service evaluates candidate features, including user affinity, content modality preferences, and engagement velocity from a feature store, to compute relevance scores. Because ranking adds inference latency, client applications trigger asynchronous prefetching on launch. If the ranking service experiences timeouts or crashes, the feed pipeline automatically degrades to reverse-chronological ordering.",
        level: "staff",
      },
      {
        question: "How can the system optimize resource utilization for inactive or low-engagement users?",
        answer:
          "Accounts with no recent login activity or minimal out-degree receive deferred or skipped write-time fan-out to conserve Redis memory and queue bandwidth. This load shedding does not permanently lose content: when an inactive user opens the app, the Feed Service detects a cold timeline and dynamically reconstructs candidate posts by querying followed accounts from the database, hydrating the feed, and backfilling the Redis sorted set.",
        level: "senior",
      },
      {
        question: "When an author deletes a post or alters privacy settings, how do follower feeds maintain consistency?",
        answer:
          "Synchronously purging post IDs from millions of follower Redis timelines during every deletion, privacy update, or block event would cause severe write storms. Instead, the architecture enforces lazy invalidation: a post ID being present in a materialized timeline is not final authorization to display the post. When the Feed Service hydrates post metadata, it verifies that the post is active, visible under current privacy rules, not moderated, and not authored by a blocked or muted account. Background consumers asynchronously clean up stale pointers from sorted set caches over time.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Relational Fan-Out on Read with Normalized SQL Joins",
        description:
          "Queries join follow tables and post tables dynamically at request time using SQL ordering. While simple for early prototypes, database CPU and disk I/O saturate rapidly as users follow hundreds of active accounts.",
        components: ["PostgreSQL Primary", "Normalized Follows Table", "Monolithic Web API"],
        trigger: "p99 feed read latency exceeds 500 ms when average followings exceed 300 accounts.",
      },
      {
        phase: "Phase 2: Asynchronous Fan-Out on Write with In-Memory Redis Timelines",
        description:
          "A transactional outbox publishes post events to Kafka while background worker pools push post IDs into Redis sorted set timelines. An adaptive threshold routes celebrity accounts to read-time merging.",
        components: ["Transactional Outbox Table", "Kafka Event Bus", "Fan-Out Worker Fleet", "Redis Sorted Sets", "Sharded MySQL Post Store"],
        trigger: "High-volume celebrity posting causes massive write storms and Redis connection exhaustion.",
      },
      {
        phase: "Phase 3: Multi-Stage Ranked Delivery with Feature Store and Regional Replication",
        description:
          "Integrate a two-stage candidate retrieval and ML scoring service backed by low-latency feature stores, with localized timeline replication across geographic regions.",
        components: ["Two-Stage Ranking Service", "In-Memory Feature Store", "Edge Celebrity Cache", "Geo-Replicated Redis Timelines"],
        trigger: "Engagement optimization mandates personalized ML scoring while global users require sub-200 ms feed latency.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Home feed read p99 latency",
          target: "< 200 ms",
          rationale: "Accommodates Redis timeline retrieval, bounded celebrity candidate merging, and ML scoring",
        },
        {
          metric: "Feed freshness delivery window",
          target: "p95 < 5 seconds",
          rationale: "Ensures newly published posts appear in follower feeds rapidly without requiring synchronous cross-service writes",
        },
        {
          metric: "Fan-out background job completion rate",
          target: "99.9% within 30 seconds",
          rationale: "Monitors Kafka consumer lag to detect write amplification bottlenecks early",
        },
        {
          metric: "Feed availability SLA",
          target: "99.95%",
          rationale: "Gracefully falls back to bounded pull queries or stale snapshots if Redis clusters or ranking engines degrade",
        },
      ],
      incidents: [
        {
          scenario: "Viral event causes massive fan-out consumer backlog",
          detection: "Kafka consumer lag alarms trigger as queue delay exceeds 5 minutes",
          mitigation:
            "Dynamically scale fan-out worker instances, temporarily lower the hybrid celebrity threshold to divert more creators to pull mode, and prioritize active user feeds in the queue while deferring fan-out for inactive accounts.",
        },
        {
          scenario: "Redis timeline cluster encounters memory saturation",
          detection: "Evicted keys metric rises alongside elevated cache miss rates",
          mitigation:
            "Trim sorted set timelines from 1,000 entries down to 500, migrate inactive users to the on-read pull model, and rebalance partitions across expanded Redis nodes.",
        },
        {
          scenario: "Ranking service experiences high latency or total outage",
          detection: "Feed generation error rates spike and upstream circuit breakers trip",
          mitigation:
            "Engage automated circuit breakers to bypass ML scoring entirely, serving reverse-chronological feeds directly from Redis sorted sets.",
        },
      ],
      costDrivers: [
        "Redis cluster memory: maintaining 500 post pointers across hundreds of millions of active users requires substantial RAM, mitigated by adaptive hybrid thresholds",
        "Kafka write amplification: distributing high-fanout posts across worker pools constitutes the primary network and storage bandwidth expense",
        "Ranking model inference: real-time scoring of 500 candidate posts per read request requires dedicated GPU/CPU inference clusters",
      ],
      multiRegion:
        "User timelines reside in the user's primary registration home region, while celebrity post caches replicate asynchronously across global edge regions. When a user follows international creators, the local Feed Service fetches the regional timeline and merges remote celebrity posts via edge caches, balancing cross-region latency against replication bandwidth.",
    },
  },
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
              Core architecture patterns for social timeline generation. For tweet-length variations with retweet mechanics and list feeds, review <Link prefetch={false} href="/system-design/problems/08-twitter-timeline" className="content-internal-link">Design Twitter Timeline and Search</Link>.
            </p>
          </div>
          <ul>
            <li>Users can create multimedia posts containing text, images, videos, and external hyperlinks.</li>
            <li>Users can follow or unfollow other accounts to curate their personal social graph.</li>
            <li>The system generates a personalized home feed showing recent, relevant posts from followed accounts.</li>
            <li>Feeds support infinite scroll navigation powered by cursor-based pagination across chronological and ranked views.</li>
            <li>Newly published posts appear in follower feeds in near real time (within 5 seconds).</li>
            <li>Users can interact with posts through likes, comments, and re-sharing workflows.</li>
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
            Feed systems are overwhelmingly read-heavy, demanding sub-200 ms latency and high availability even during viral surges.
          </p>
          <ul>
            <li><strong>Low Latency</strong>: Serve home feed read requests in under 200 ms at p99, and under 100 ms for reverse-chronological feeds.</li>
            <li><strong>High Availability</strong>: Maintain 99.99% service availability with graceful degradation during downstream component failures.</li>
            <li><strong>Massive Scalability</strong>: Support 500 million daily active users generating over 5 billion daily feed requests.</li>
            <li><strong>Eventual Consistency</strong>: Tolerate slight propagation delays (up to a few seconds) for new posts to materialize across follower feeds.</li>
            <li><strong>Read-Heavy Optimization</strong>: Optimize for a 100:1 read-to-write ratio where timeline reads dominate system resource utilization.</li>
            <li><strong>Relevance Ranking</strong>: Support personalized relevance scoring to maximize user engagement over purely chronological ordering.</li>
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
            Evaluating write amplification across follower graphs determines whether push, pull, or hybrid fan-out architectures are required.
          </p>
          <CapacityTable rows={capacityRows} />
          <h4>Throughput and Storage Sizing Details</h4>
          <ul>
            <li><strong>Post Creation Throughput</strong>: 100 million daily posts average roughly 1,157 posts per second, peaking at approximately 3,500 posts per second during major events.</li>
            <li><strong>Feed Read Throughput</strong>: 5 billion daily feed requests average roughly 57,870 reads per second, with peak traffic exceeding 175,000 requests per second.</li>
            <li><strong>Fan-Out Write Amplification</strong>: Under a naive push model, 100 million posts with 200 followers produce 20 billion timeline writes daily (~231,481 writes/sec). A single celebrity with 50 million followers would trigger 50 million writes for a single post, demonstrating why an adaptive hybrid approach is mandatory.</li>
            <li><strong>Feed Cache Storage</strong>: Caching 500 post pointers (8 bytes each) plus metadata (8 bytes) consumes roughly 8 KB per user. For 300 million active users, timeline caches require approximately 2.4 TB of RAM in Redis.</li>
          </ul>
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
              Interview strategy: Frame the fan-out trade-off before drawing service boxes. Explain how an adaptive hybrid model isolates high-follower accounts from standard creator pipelines to eliminate write amplification storms while maintaining fast feed generation.
            </p>
          </div>
          <p>
            The architecture separates the synchronous write ingestion path from the asynchronous fan-out engine and read aggregation pipeline. When a user creates a post, the Post Service persists the post record and an outbox event atomically in MySQL in a single database transaction.
          </p>
          <p>
            An asynchronous Outbox Publisher relays events to Kafka with at-least-once delivery guarantees. Fan-out workers evaluate the creator&apos;s follower count against an adaptive threshold. For standard creators (typically under 10,000 followers), workers push post ID pointers into follower Redis sorted sets. For high-follower celebrity accounts, fan-out on write is bypassed, and the Feed Service instead pulls a bounded candidate window of celebrity posts dynamically at read time to merge with the precomputed feed before ranking.
          </p>
          <AsciiDiagram diagram={architectureAscii} />

          <h3>Core Fan-Out Architectural Strategies</h3>

          <h4>1. Fan-Out on Write (Push Model)</h4>
          <ul>
            <li><strong>Mechanism</strong>: When a post is published, workers immediately insert the post ID into every follower&apos;s Redis feed cache.</li>
            <li><strong>Advantages</strong>: Precomputes feed candidates so the Feed Service avoids querying and merging hundreds of normal creator timelines at request time.</li>
            <li><strong>Disadvantages</strong>: Massive write amplification for celebrity accounts and wasted storage for inactive followers who never open the app.</li>
            <li><strong>Target Use Case</strong>: Standard accounts with typical follower counts.</li>
          </ul>

          <h4>2. Fan-Out on Read (Pull Model)</h4>
          <ul>
            <li><strong>Mechanism</strong>: Posts are stored only in the author&apos;s timeline. When a user requests their feed, the system queries all followed accounts and merges their recent posts at runtime.</li>
            <li><strong>Advantages</strong>: Zero write amplification and zero wasted storage for inactive users.</li>
            <li><strong>Disadvantages</strong>: Higher read latency and database CPU overhead caused by querying many timelines simultaneously.</li>
            <li><strong>Target Use Case</strong>: Celebrity accounts with millions of followers and users who follow very few accounts.</li>
          </ul>

          <h4>3. Hybrid Fan-Out Architecture ⭐ (Industry Standard)</h4>
          <ul>
            <li><strong>Standard Accounts</strong>: Use fan-out on write to precompute follower timelines.</li>
            <li><strong>Celebrity Accounts</strong>: Use fan-out on read, fetching a bounded set of recent celebrity posts on demand at feed read time.</li>
            <li><strong>Adaptive Classification Engine</strong>: Evaluates follower count, posting frequency, audience activity, and worker queue lag to dynamically classify creators.</li>
          </ul>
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
            Detailed analysis of post ingestion with transactional outbox reliability, asynchronous fan-out processing, social graph adjacency lookups, timeline caching, and machine learning ranking pipelines.
          </p>

          <section>
            <h3>Post Ingestion Service and Transactional Outbox</h3>
            <p>
              The Post Service handles post creation, schema validation, media asset references, and privacy configurations before persisting records to the database.
            </p>
            <ul>
              <li><strong>Atomic Ingestion</strong>: Persists the post record into MySQL sharded by <code>user_id</code> and simultaneously inserts an event record into a local <code>post_outbox_events</code> table within the same database transaction. This prevents the failure window where a database write succeeds but the service crashes before publishing to Kafka.</li>
              <li><strong>Reliable Dispatch</strong>: An asynchronous Outbox Publisher or change data capture (CDC) process reads pending outbox events, dispatches them to Kafka with at-least-once delivery guarantees, and marks them as published upon broker acknowledgment.</li>
              <li><strong>Media Processing</strong>: Validates image and video upload receipts stored in Amazon S3, attaching CDN delivery URLs to the post metadata.</li>
            </ul>
          </section>

          <section>
            <h3>Fan-Out Service and Worker Fleet</h3>
            <p>
              The Fan-Out Service consumes events from Kafka and coordinates the distribution of post pointers into follower timeline caches.
            </p>
            <ul>
              <li><strong>Follower List Resolution</strong>: Queries the Social Graph Service to retrieve follower lists in paginated chunks, avoiding loading millions of graph edges into worker memory simultaneously.</li>
              <li><strong>Adaptive Routing</strong>: For creators below the adaptive celebrity threshold (such as 10,000 followers), workers pipeline Redis <code>ZADD</code> commands to follower sorted sets. For high-follower creators, the write-time push step is bypassed.</li>
              <li><strong>Idempotent Processing</strong>: Because Kafka can deliver events more than once, workers rely on the unique member property of Redis sorted sets (<code>post_id</code>) to ensure re-delivered events update scores rather than creating duplicates. Offsets are committed only after successful Redis pipeline execution.</li>
              <li><strong>Inactive User Optimization</strong>: When fan-out queue lag rises, workers can defer or shed write-time materialization for accounts that have been inactive for over 30 days. When an inactive user returns, their timeline is dynamically backfilled at read time.</li>
            </ul>
          </section>

          <section>
            <h3>Social Graph Service</h3>
            <p>
              The Social Graph Service manages bidirectional follow relationships and provides low-latency adjacency list queries.
            </p>
            <ul>
              <li><strong>In-Memory Caching</strong>: Redis sets store <code>following:{'{'}user_id{'}'}</code> and <code>followers:{'{'}user_id{'}'}</code> for microsecond lookups of active social graphs.</li>
              <li><strong>Durable Source of Truth</strong>: Cassandra and relational tables persist follow relationships partitioned by <code>user_id</code>, guaranteeing durable relationship storage and supporting paginated retrieval for large follower graphs.</li>
            </ul>
          </section>

          <section>
            <h3>Feed Assembly and Candidate Generation Service</h3>
            <p>
              The Feed Service coordinates feed retrieval requests, combining precomputed timelines with dynamic celebrity candidate pools.
            </p>
            <ul>
              <li><strong>Precomputed Timeline Fetch</strong>: Retrieves top candidate post IDs from the user&apos;s Redis sorted set.</li>
              <li><strong>Bounded Celebrity Pull</strong>: Queries the Social Graph Service for followed high-follower accounts and retrieves a strictly bounded set of recent posts (for example, the top 10 recent posts per celebrity within a 24-hour window) from edge caches or author timelines.</li>
              <li><strong>Merge and Deduplication</strong>: Merges precomputed and pulled post IDs, deduplicating any overlapping entries.</li>
              <li><strong>Visibility and Validity Filtering</strong>: Enforces the core rule that timeline membership is not final authorization to view a post. It filters out deleted posts, moderated content, private posts no longer accessible, and posts from blocked or muted accounts before ranking.</li>
              <li><strong>Hydration and Response</strong>: Passes filtered candidates to the Ranking Service, hydrates full post metadata from cache or database for the top selected items, and returns the response with a pagination cursor.</li>
            </ul>
          </section>

          <section>
            <h3>Machine Learning Ranking Service</h3>
            <p>
              The Ranking Service scores candidate posts to personalize feed ordering based on predicted engagement probability.
            </p>
            <ul>
              <li><strong>Candidate Pool</strong>: Accepts a bounded candidate pool of approximately 500 post IDs from the Feed Service.</li>
              <li><strong>Feature Extraction</strong>: Retrieves user affinity scores, post age decay, content modality preferences, and engagement velocity from an in-memory feature store.</li>
              <li><strong>Inference Engine</strong>: Executes lightweight scoring models (such as logistic regression or gradient boosted decision trees) to rank candidates.</li>
              <li><strong>Resilience Fallback</strong>: If the ranking model exceeds a 50 ms timeout or fails, the pipeline automatically falls back to reverse-chronological sorting.</li>
            </ul>
          </section>

          <section>
            <h3>Redis Feed Cache Architecture</h3>
            <p>
              Redis sorted sets maintain lightweight chronological timelines for active users.
            </p>
            <ul>
              <li><strong>Data Structure</strong>: Stored under <code>feed:{'{'}user_id{'}'}</code> where score represents the post timestamp or Snowflake ID and member represents the <code>post_id</code> string.</li>
              <li><strong>Capacity Cap</strong>: Capped at 500 entries per user using <code>ZREMRANGEBYRANK</code> to keep the memory footprint around 8 KB per user.</li>
              <li><strong>Idempotency and Trimming</strong>: Writing an existing post ID updates its score rather than creating a duplicate member, ensuring safe worker retries.</li>
            </ul>
          </section>

          <section>
            <h3>Kafka Event Bus Configuration</h3>
            <p>
              The event streaming topology structures message distribution, partition keys, and dead letter handling:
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
          <p>
            RESTful API contracts for post creation, home feed retrieval with opaque cursors, and social graph relationship management.
          </p>

          <section>
            <h3>Client API Type Definitions</h3>
            <p>TypeScript domain interfaces defining post creation models, feed items, and pagination structures:</p>
            <CodeBlock language="typescript" code={clientApiInterface} />
          </section>

          <section>
            <h3>Create Post Endpoint</h3>
            <p>Dispatches post content, media attachment references, and privacy settings:</p>
            <CodeBlock language="http" code={createPostHttpExample} />
          </section>

          <section>
            <h3>Get Home News Feed Endpoint</h3>
            <p>Retrieves a paginated list of enriched post objects using an opaque cursor:</p>
            <CodeBlock language="http" code={getFeedHttpExample} />
          </section>

          <section>
            <h3>Follow and Unfollow Endpoints</h3>
            <p>Manages social graph follow relationships:</p>
            <CodeBlock language="http" code={`POST /api/v1/users/usr_82910482/follow
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{ "success": true, "followed_at": "2026-03-13T10:02:00Z" }

DELETE /api/v1/users/usr_82910482/follow
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{ "success": true, "unfollowed_at": "2026-03-13T10:05:00Z" }`} />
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
          <p>
            Polyglot storage architecture combines relational consistency and transactional outbox reliability with write-optimized NoSQL stores for timelines and in-memory caches for social graphs.
          </p>

          <section>
            <h3>MySQL (Sharded by user_id): Posts and Outbox Tables</h3>
            <p>
              Stores authoritative post content and local outbox events committed in the same database transaction:
            </p>
            <CodeBlock language="sql" code={postsSchema} />
          </section>

          <section>
            <h3>Cassandra: User Timelines</h3>
            <p>
              Maintains chronological history of posts published by a specific author:
            </p>
            <CodeBlock language="sql" code={userTimelineSchema} />
          </section>

          <section>
            <h3>Redis Sorted Sets: Precomputed Home Feed</h3>
            <p>
              Maintains precomputed post pointer IDs ordered by creation timestamp score:
            </p>
            <CodeBlock language="text" code={`Key:     feed:{user_id}
Type:    Sorted Set (ZSET)
Members: post_id (64-bit integer string, e.g., "1541815603606036480")
Scores:  timestamp_ms (epoch milliseconds, e.g., 1710320400000)
Max Cap: 500 entries per user (trimmed via ZREMRANGEBYRANK)`} />
          </section>

          <section>
            <h3>Social Graph Data Storage</h3>
            <p>
              Dual-layer storage with Redis sets for fast fan-out queries and Cassandra for durable persistence:
            </p>
            <CodeBlock language="text" code={`Redis Cache Layer:
  Key: following:{user_id} -> SET of followed user_id strings
  Key: followers:{user_id} -> SET of follower user_id strings`} />
            <CodeBlock language="sql" code={followersSchema} />
          </section>

          <section>
            <h3>Kafka Event Message Schema</h3>
            <p>
              Schema for the <code>new-posts</code> topic consumed by fan-out and indexing workers:
            </p>
            <CodeBlock language="json" code={kafkaPostEventSchema} />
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
            Resilience patterns for transactional publication, viral traffic spikes, cache evictions, moderation changes, and downstream service failures.
          </p>

          <h3>Fault Tolerance Strategies</h3>
          <ContentTable
            headers={["Failure Domain", "Resilience Mechanism"]}
            rows={[
              {
                technique: "Transactional Outbox Publication",
                application: "Atomic database transactions guarantee post creation and event generation succeed or fail together, eliminating event loss on service crashes.",
              },
              {
                technique: "Kafka Broker Durability",
                application: "Replication factor of 3 with min.insync.replicas=2 ensures published events survive broker outages without loss.",
              },
              {
                technique: "Redis Persistence and Clustering",
                application: "RDB snapshots and AOF persistence combined with Redis Cluster replication provide high availability for feed caches.",
              },
              {
                technique: "Database Read Replicas",
                application: "Sharded MySQL replicas distribute read queries for post hydration during peak traffic.",
              },
              {
                technique: "Bounded Degradation on Redis Failure",
                application: "If Redis clusters degrade, the system serves stale cached snapshots or queries a strictly bounded pool of top followed accounts, avoiding catastrophic database read storms.",
              },
            ]}
          />

          <h3>Problem-Specific Failure Handling</h3>

          <section>
            <h4>1. Celebrity Fan-Out Storms</h4>
            <ul>
              <li>High-follower accounts automatically bypass fan-out on write, preventing millions of concurrent Redis write operations.</li>
              <li>Celebrity posts are stored in dedicated author timelines and merged dynamically in bounded candidate windows at read time.</li>
            </ul>
          </section>

          <section>
            <h4>2. Feed Cache Misses and Inactive User Cold Starts</h4>
            <ul>
              <li>Users who have been inactive for extended periods have their Redis timelines evicted or skipped during fan-out writes.</li>
              <li>When the user logs in, the Feed Service falls back to bounded fan-out on read: it queries recent posts from followed creators, merges active items, applies ranking, and repopulates the Redis sorted set.</li>
            </ul>
          </section>

          <section>
            <h4>3. Comprehensive Lazy Invalidation (Deletions, Moderation, and Privacy)</h4>
            <ul>
              <li>Synchronously purging millions of follower caches on every post deletion, content moderation action, account block, or privacy update creates unmanageable write amplification.</li>
              <li>The architecture establishes the fundamental invariant that timeline membership is not final authorization to display content.</li>
              <li>During feed read hydration, the system checks whether each candidate post is active, approved by moderation classifiers, and permitted under current relationship and privacy rules. Stale references are filtered immediately and purged asynchronously.</li>
            </ul>
          </section>

          <section>
            <h4>4. Ranking Service Outages</h4>
            <ul>
              <li>If the Machine Learning Ranking Service encounters timeouts or crashes, automated circuit breakers trip within 50 ms.</li>
              <li>The Feed Service gracefully degrades by serving reverse-chronological feeds directly from Redis sorted sets without blocking user requests.</li>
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
            Advanced topics covering pagination mechanics across chronological and ranked feeds, content moderation pipelines, push notification triggers, and real-time freshness.
          </p>

          <section>
            <h3>Pagination Mechanics for Chronological vs Ranked Feeds</h3>
            <p>
              Pagination requirements differ fundamentally depending on whether the feed is ordered deterministically by timestamp or dynamically by a machine learning model.
            </p>
            <ul>
              <li><strong>Reverse-Chronological Feeds</strong>: Use composite cursors formatted as <code>timestamp_postId</code>. The query <code>ZREVRANGEBYSCORE feed:{'{'}user_id{'}'} (cursor_score -inf LIMIT 0 20</code> retrieves the next slice in O(log N + M) time with deterministic deduplication on identical timestamps.</li>
              <li><strong>Dynamically Ranked Feeds</strong>: Because ranking scores fluctuate dynamically between page requests, simple timestamp cursors cause duplicated or skipped posts. Ranked feeds use opaque snapshot cursors containing a feed generation ID, candidate window position, and ranking model version to preserve session consistency across infinite scroll requests.</li>
            </ul>
          </section>

          <section>
            <h3>Asynchronous Content Moderation</h3>
            <p>
              Posts are persisted to the database and published to author timelines while an asynchronous Kafka consumer routes text and images to machine learning moderation classifiers. If a post violates safety policies, the system marks <code>is_deleted = true</code> in MySQL and emits a cache invalidation event, ensuring read hydration filters it out immediately.
            </p>
          </section>

          <section>
            <h3>Push Notification Heuristics</h3>
            <p>
              To avoid notification fatigue, the system calculates an affinity score between author and follower before dispatching push notifications, alerting only close friends and high-interaction contacts.
            </p>
          </section>

          <section>
            <h3>Feed Freshness Indicators</h3>
            <p>
              When followed creators publish new content, a lightweight WebSocket or Server-Sent Events (SSE) signal notifies active client apps to display a &quot;New Posts Available&quot; banner, allowing users to pull refreshed content on demand without polling.
            </p>
          </section>

          <section>
            <h3>Related Problems and Concepts</h3>
            <p>
              Feed generation patterns overlap with <Link prefetch={false} href="/system-design/problems/08-twitter-timeline" className="content-internal-link">Design Twitter Timeline and Search</Link> for tweet-length variations, retweet deduplication, and list feeds. Deepen your understanding of underlying caching and data distribution mechanisms in <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link>, <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding and Partitioning</Link>, <Link prefetch={false} href="/system-design/core-concepts/04-scaling-0-to-1m-users" className="content-internal-link">Scaling 0 to 1M Users</Link>, and <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">System Design Interview Patterns</Link>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-Minute Interview Strategy</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on the fan-out trade-offs and adaptive hybrid threshold before detailing transactional outbox reliability, Redis timeline data models, and the two-stage ranking pipeline.</p>
                <ul className="minute-cut-list">
                  <li>Requirements and Read/Write Scope Definition (5 min)</li>
                  <li>Fan-Out Strategy: Push vs Pull vs Adaptive Hybrid (6 min)</li>
                  <li>High-Level Architecture and Transactional Outbox Flow (5 min)</li>
                  <li>Redis Sorted Set Timeline Model and Opaque Cursor Pagination (5 min)</li>
                  <li>Ranking Pipeline, Cold Start, and Fault Tolerance (4 min)</li>
                </ul>
              </li>
              <li>Lead with the fan-out decision (push on write vs pull on read) as it forms the foundational architectural fork for all downstream components.</li>
              <li>Introduce the hybrid architecture early, explaining how an adaptive threshold prevents celebrity posting storms from overwhelming worker queues while keeping normal user feed retrieval fast.</li>
              <li>Highlight the transactional outbox pattern to prove that post persistence and event publication cannot experience silent event loss during service crashes.</li>
              <li>Detail how Redis sorted sets store lightweight 64-bit post pointers scored by timestamp, explaining member uniqueness for idempotent fan-out retries.</li>
              <li>Distinguish deterministic timestamp cursors for chronological feeds from opaque snapshot cursors for dynamically ranked feeds.</li>
              <li>Walk through the two-stage ranking flow (bounded candidate generation followed by ML feature scoring) and describe the graceful degradation fallback to chronological sorting.</li>
              <li>Explain lazy invalidation across deletions, moderation, privacy changes, and blocks, demonstrating that timeline membership is not final authorization to view content.</li>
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
            Architectural trade-offs across fan-out paradigms, in-memory data structures, database tiering, ranking pipelines, and deletion propagation models.
          </p>

          <section>
            <h3>The Fan-Out Architectural Decision</h3>
            <p>
              Comparing write-time fan-out, read-time aggregation, and hybrid distribution models across latency and resource dimensions.
            </p>
            <ContentTable
              headers={["Fan-Out Strategy", "Operational Mechanism", "Advantages", "Disadvantages"]}
              rows={[
                {
                  approach: "Fan-Out on Write (Push)",
                  how: "Post creation event immediately writes post IDs into every follower's Redis feed cache",
                  pros: "Avoids read-time aggregation across followed normal accounts by precomputing candidate timelines",
                  cons: "Severe write amplification for high-follower accounts and wasted storage for inactive users",
                },
                {
                  approach: "Fan-Out on Read (Pull)",
                  how: "Posts are stored only in author timelines, so feeds query all followed creators and merge posts at read time",
                  pros: "Zero write amplification and zero wasted storage for inactive users",
                  cons: "Higher read latency caused by querying hundreds of creator timelines simultaneously",
                },
                {
                  approach: "Adaptive Hybrid Model ⭐",
                  how: "Push model for standard creators and bounded pull model for high-follower celebrity accounts",
                  pros: "Combines precomputed speed for normal feeds with protection against celebrity write storms",
                  cons: "Requires read-time merging logic and dynamic follower threshold tracking",
                },
              ]}
            />
          </section>

          <section>
            <h3>Redis Sorted Sets vs Redis Lists for Feed Caches</h3>
            <p>
              Evaluating in-memory data structures for timeline storage, duplicate prevention, and pagination efficiency.
            </p>
            <ContentTable
              headers={["Data Structure", "Operational Characteristics", "Trade-off Assessment"]}
              rows={[
                {
                  factor: "Redis List (LPUSH / LRANGE)",
                  lsm: "Simple sequential list appending post IDs to head",
                  btree: "Lacks native deduplication during worker retries, cannot efficiently remove specific deleted posts, and cannot support ranked scoring.",
                },
                {
                  factor: "Redis Sorted Set (ZSET) ⭐",
                  lsm: "Skip list and hash table ordering members by timestamp or score",
                  btree: "Enforces unique post_id members for idempotent retries, enables efficient trimming via ZREMRANGEBYRANK, and supports O(log N + M) range queries.",
                },
              ]}
            />
          </section>

          <section>
            <h3>Polyglot Persistence Layering</h3>
            <p>
              Aligning distinct data access patterns with purpose-built database technologies across the feed lifecycle.
            </p>
            <ContentTable
              headers={["Data Domain", "Access Pattern", "Storage Engine", "Architectural Rationale"]}
              rows={[
                {
                  data: "Post Content and Outbox Events",
                  pattern: "Atomic write for post + outbox event, read by ID",
                  db: "MySQL (sharded by user_id)",
                  why: "Relational integrity, ACID transaction boundaries for reliable outbox publishing, and predictable sharded indexing.",
                },
                {
                  data: "Author Timeline",
                  pattern: "Append-only, queried by user_id ordered by time",
                  db: "Cassandra",
                  why: "High write throughput, native clustering order by timestamp, and scalable time-series partitioning.",
                },
                {
                  data: "Precomputed Home Feed",
                  pattern: "High-frequency writes (fan-out) and low-latency reads",
                  db: "Redis Sorted Sets",
                  why: "Sub-millisecond in-memory read latency, score-based range queries, and automatic eviction support.",
                },
                {
                  data: "Social Follow Graph",
                  pattern: "Read-heavy set operations and follower lookups",
                  db: "Redis + Cassandra",
                  why: "Redis sets provide microsecond fan-out lookups, while Cassandra guarantees durable relationship storage.",
                },
              ]}
            />
          </section>

          <section>
            <h3>Feed Ordering: Reverse-Chronological vs Machine Learning Ranked</h3>
            <p>
              Balancing computational complexity and user experience between deterministic ordering and engagement-driven ranking.
            </p>
            <ContentTable
              headers={["Ordering Model", "Inference Mechanism", "Trade-off Profile"]}
              rows={[
                {
                  factor: "Reverse-Chronological",
                  lsm: "Feeds sorted purely by post creation timestamp",
                  btree: "Deterministic and computationally lightweight, but high-volume posters dominate feeds and bury relevant content from close contacts.",
                },
                {
                  factor: "ML-Ranked Scoring ⭐",
                  lsm: "Two-phase candidate generation followed by ML scoring",
                  btree: "Maximizes user engagement by prioritizing high-affinity content, but introduces 50 to 100 ms of inference latency and requires feature stores.",
                },
              ]}
            />
          </section>

          <section>
            <h3>Post Invalidation and Deletion: Eager Purge vs Lazy Filtering</h3>
            <p>
              Managing cache consistency when posts are deleted, moderated, or have privacy rules changed across millions of follower timelines.
            </p>
            <ContentTable
              headers={["Invalidation Strategy", "Execution Flow", "Trade-off Assessment"]}
              rows={[
                {
                  factor: "Eager Deletion",
                  lsm: "Synchronously removes post ID from all follower Redis sorted sets",
                  btree: "Requires up to millions of Redis ZREM operations per action, causing worker backlog and cluster saturation during viral post deletions.",
                },
                {
                  factor: "Lazy Filtering with Async Cleanup ⭐",
                  lsm: "Marks post state in MySQL and filters invalid IDs during feed hydration",
                  btree: "O(1) instant write-time update with minimal read hydration overhead, while background workers asynchronously purge stale pointers.",
                },
              ]}
            />
          </section>
        </div>
      ),
    },
  ],
};
