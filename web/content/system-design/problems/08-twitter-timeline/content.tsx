import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, Formula, FlowList } from "@/content/components";

const capacityRows = [
  { metric: "Daily active users (DAU)", calculation: "Given product scale assumption", value: "400M" },
  { metric: "Tweets created daily", calculation: "Estimated ~1.25 tweets per user daily", value: "500M" },
  { metric: "Average tweet write throughput", calculation: "500M tweets ÷ 86,400 seconds", value: "~5,787 writes / sec (rounded to 6K for planning, peak ~30K)" },
  { metric: "Home timeline reads daily", calculation: "400M DAU x 25 views per user", value: "10B timeline reads / day" },
  { metric: "Average timeline read throughput", calculation: "10B reads ÷ 86,400 seconds", value: "~115,740 reads / sec (peak ~500K)" },
  { metric: "Read-to-write traffic ratio", calculation: "10B reads ÷ 500M writes", value: "20:1" },
  { metric: "Average tweet metadata payload", calculation: "Text, author metadata, and media references", value: "1 KB" },
  { metric: "Daily tweet text storage", calculation: "500M x 1 KB", value: "500 GB / day (182.5 TB / year)" },
  { metric: "Daily media storage volume", calculation: "50M media tweets (~10% of 500M daily tweets) x 2 MB average", value: "100 TB / day (Amazon S3)" },
  { metric: "Fan-out write volume (avg 200 followers)", calculation: "500M x 200 followers", value: "100B fan-out writes / day (~1.2M writes/sec)" },
];

const hybridStrategyRows = [
  { userType: "Normal creators (99.9%)", followers: "< 10K", strategy: "Fan-out on Write (Push)", reason: "Pre-computes home timeline at write time so reads are fast bounded cache lookups" },
  { userType: "Celebrity creators (0.1%)", followers: "≥ 10K", strategy: "Fan-out on Read (Pull)", reason: "Pulls recent tweets at query time to avoid enqueuing millions of writes per post" },
];

const postTweetExample = `POST /api/v1/tweets
Authorization: Bearer <user_token>
Content-Type: application/json

{
  "content": "Hello Twitter! #systemdesign",
  "media_ids": ["img-uuid-001"],
  "reply_to": null
}

HTTP/1.1 201 Created
Content-Type: application/json

{
  "tweet_id": "1541815603606036480",
  "created_at": "2026-03-13T10:00:00Z"
}`;

const timelineChronologicalExample = `GET /api/v1/timeline/home?type=latest&cursor=1541815603606036480&limit=20
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "tweets": [
    {
      "tweet_id": "1541815603606036480",
      "author_id": "usr_99201481",
      "content": "Hello Twitter! #systemdesign",
      "like_count": 124,
      "retweet_count": 18,
      "is_retweet": false,
      "created_at": "2026-03-13T10:00:00Z"
    }
  ],
  "next_cursor": "1541815603606036400",
  "has_more": true
}`;

const timelineRankedExample = `GET /api/v1/timeline/home?type=ranked&cursor=eyJzY29yZSI6MTQ4LjIsImdlbl90cyI6MTcxMDMyMDAwMH0&limit=20
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "tweets": [
    {
      "tweet_id": "1541815603606036480",
      "author_id": "usr_99201481",
      "content": "Hello Twitter! #systemdesign",
      "like_count": 124,
      "retweet_count": 18,
      "is_retweet": true,
      "retweeted_by": "usr_10293847",
      "created_at": "2026-03-13T10:00:00Z"
    }
  ],
  "next_cursor": "eyJzY29yZSI6MTI0LjYsImdlbl90cyI6MTcxMDMyMDAwMH0",
  "has_more": true
}`;

const listTimelineExample = `GET /api/v1/lists/lst_88391028/timeline?cursor=1541815603606036480&limit=20
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "tweets": [
    {
      "tweet_id": "1541815603606036480",
      "author_id": "usr_99201481",
      "content": "Distributed systems update #systemdesign",
      "created_at": "2026-03-13T10:00:00Z"
    }
  ],
  "next_cursor": "1541815603606036400",
  "has_more": true
}`;

const userTimelineExample = `GET /api/v1/users/usr_99201481/tweets?cursor=1541815603606036480&limit=20
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "tweets": [
    {
      "tweet_id": "1541815603606036480",
      "content": "Hello Twitter! #systemdesign",
      "created_at": "2026-03-13T10:00:00Z"
    }
  ],
  "next_cursor": "1541815603606036400"
}`;

const searchExample = `GET /api/v1/search?q=%23systemdesign&type=recent&limit=20
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "results": [
    {
      "tweet_id": "1541815603606036480",
      "content": "Hello Twitter! #systemdesign",
      "author_id": "usr_99201481",
      "score": 150.4
    }
  ],
  "next_cursor": "cur_993820"
}`;

const trendingExample = `GET /api/v1/trends?location=US
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "trends": [
    {
      "hashtag": "#SystemDesign",
      "tweet_count": 125000,
      "rank": 1
    }
  ]
}`;

const tweetsSchema = `-- Authoritative Durable Tweet Store (Cassandra)
-- Partitioned by user_id to cluster an author's tweets chronologically for profile timeline lookups
CREATE TABLE tweets (
    user_id          UUID,
    tweet_id         BIGINT,          -- 64-bit Snowflake ID (monotonically time-ordered)
    conversation_id  BIGINT,          -- Root tweet ID referencing the top of the reply thread
    content          VARCHAR(280),
    media_urls       TEXT,            -- JSON array of CDN media blob URLs
    reply_to         BIGINT,          -- Direct parent tweet_id reference (NULL if top-level tweet)
    retweet_of       BIGINT,          -- Original tweet_id if native retweet (NULL otherwise)
    quoted_tweet_id  BIGINT,          -- Quoted tweet_id if quote tweet with commentary (NULL otherwise)
    is_deleted       BOOLEAN,         -- Authoritative soft-delete watermark
    created_at       TIMESTAMP,
    PRIMARY KEY (user_id, tweet_id)
) WITH CLUSTERING ORDER BY (tweet_id DESC);

-- Derived Global Lookup Index (Cassandra / KV Store)
-- Maps tweet_id to author user_id for point lookup by tweet ID (e.g. GET /api/v1/tweets/{tweet_id})
-- Asynchronously populated via the CDC mutation stream. Lookups for newly created tweets with a known author bypass this index, while arbitrary lookups during CDC propagation use a short read-after-write retry path
CREATE TABLE tweet_lookup (
    tweet_id         BIGINT PRIMARY KEY,
    user_id          UUID
);

-- Dedicated Conversation / Thread Query Table (Cassandra)
-- Partitioned by conversation_id to enable single-partition seeks across multi-author reply trees
CREATE TABLE conversation_tweets (
    conversation_id  BIGINT,
    tweet_id         BIGINT,
    author_id        UUID,
    reply_to         BIGINT,
    created_at       TIMESTAMP,
    PRIMARY KEY (conversation_id, tweet_id)
) WITH CLUSTERING ORDER BY (tweet_id ASC);`;

const followsSchema = `-- Social Graph Storage (MySQL / Relational DB)
CREATE TABLE follows (
    follower_id  BIGINT NOT NULL,
    followee_id  BIGINT NOT NULL,
    created_at   TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (follower_id, followee_id),
    INDEX idx_followee (followee_id, follower_id)
);`;

const listsSchema = `-- List Metadata, Membership, and Subscriptions (MySQL)
CREATE TABLE lists (
    list_id           BIGINT PRIMARY KEY,
    owner_id          BIGINT NOT NULL,
    name              VARCHAR(128) NOT NULL,
    description       VARCHAR(255),
    is_private        BOOLEAN DEFAULT FALSE,
    member_count      INT DEFAULT 0,
    subscriber_count  INT DEFAULT 0,
    created_at        TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_owner (owner_id)
);

-- Members: Creators included in the list
CREATE TABLE list_members (
    list_id           BIGINT NOT NULL,
    member_id         BIGINT NOT NULL,  -- Creator included in the list
    added_at          TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (list_id, member_id),
    INDEX idx_member (member_id, list_id) -- Reverse index: creator -> lists containing creator
);

-- Subscribers: Users who follow/view the list feed
CREATE TABLE list_subscribers (
    list_id           BIGINT NOT NULL,
    user_id           BIGINT NOT NULL,  -- Subscriber user ID
    subscribed_at     TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (list_id, user_id),
    INDEX idx_user_subs (user_id, list_id)
);`;

const elasticSchema = `{
  "tweet_id": "1541815603606036480",
  "user_id": "usr_99201481",
  "username": "johndoe",
  "content": "Hello Twitter! #systemdesign",
  "hashtags": ["systemdesign"],
  "mentions": [],
  "created_at": "2026-03-13T10:00:00Z",
  "engagement_score": 150,
  "language": "en"
}`;

const kafkaEventDesign = `topics:
  tweet-events:
    description: "New tweet creations, deletions, native retweets, and quote tweets"
    producer: "Cassandra CDC connector tailing committed on-disk CommitLog mutations"
    partitions: 128
    partition_key: author_id # ensures ordered event processing per author across partition workers
    retention: 7 days
    replication_factor: 3
    min_insync_replicas: 2
  like-events:
    description: "Like and unlike actions on tweets"
    producer: "Owning Interaction Service using reliable transactional outbox/CDC publication mechanisms"
  follow-events:
    description: "Follow and unfollow graph mutations"
    producer: "Owning Social Graph Service using reliable transactional outbox/CDC publication mechanisms"
  mention-events:
    description: "User mention notifications and alerts"
    producer: "Owning service using reliable transactional outbox/CDC publication mechanisms"

consumer_groups:
  fan-out-worker: "Pushes tweet_id via ZADD to follower Redis home timelines (< 10K followers)"
  list-fanout: "Pushes tweet_id to list timeline caches for lists containing the creator"
  search-indexer: "Indexes tweet documents into Elasticsearch cluster"
  notification: "Dispatches push notifications for mentions, replies, and retweets via APNs and FCM"
  analytics: "Streams engagement events through Flink to ClickHouse"

execution_paths:
  synchronous: "Validate payload -> Append tweet record to authoritative Cassandra store -> Return HTTP 201 Created"
  asynchronous: "Cassandra CDC connector reads committed CommitLog mutations from disk -> Publishes event to tweet-events in Kafka -> Downstream consumer groups execute fan-out, search indexing, and push alerts without blocking the tweet creation path"
  dlq: "tweet-events-dlq triggered after 3 retries, with alerts when consumer lag exceeds 60 seconds"`;

export const content: ProblemContent = {
  slug: "08-twitter-timeline",
  quickCard: {
    kind: "hld",
    archetype: "A 20:1 read-heavy home feed where push fan-out is cheap until celebrities show up, so one follower threshold decides push vs pull.",
    decisions: [
      { choice: "Hybrid fan-out at a 10,000 follower threshold", why: "Below it, `ZADD` the tweet ID into follower Redis timelines. Above it, pull at read time so one post never costs 100M writes." },
      { choice: "Cassandra CommitLog CDC into Kafka", why: "The tweet commits to Cassandra first and a CDC connector publishes `tweet-events`, which removes the dual-write ghost tweet." },
      { choice: "Seven-stage read pipeline over about 300 candidates", why: "Filter, merge celebrities, dedupe retweets and rank first, then hydrate only the top 20 tweets." },
      { choice: "Redis sorted sets capped at 800 IDs with a 48-hour TTL", why: "Scoring by timestamp makes `ZADD` idempotent, so Kafka at-least-once replays are harmless." },
      { choice: "List timelines keyed by list ID with a creator-to-list index", why: "Fan-out runs once per list, so millions of subscribers add no write amplification." },
    ],
    numbers: [
      { label: "tweets created per day", value: "500M" },
      { label: "read-to-write ratio", value: "20:1" },
      { label: "fan-out Redis writes at 200 avg followers", value: "~1.2M writes/sec" },
      { label: "home timeline read latency target", value: "p99 < 200 ms" },
    ],
    failures: [
      { what: "Misclassified celebrity enqueues millions of push writes", fix: "Trip the kill switch for that author ID, drain the backlog, refresh the follower count cache and route later tweets through the pull path." },
      { what: "Redis timeline cluster hits memory pressure and evictions", fix: "Cut cached length from 800 to 400 entries, compress, add shards and move inactive users to pull-on-read." },
      { what: "Fan-out backlog leaves feeds stale during breaking news", fix: "The Timeline Service sees the lag and falls back to fan-out on read across followees and celebrity caches until queues clear." },
    ],
    followUps: [
      "An account with 100 million followers tweets. Walk through the write path and what it costs on read.",
      "How do you handle unfollow, refollow and blocks without rewriting every cached timeline?",
      "How do native retweets and quote tweets differ in storage, fan-out and deduplication?",
    ],
  },
  stars: 3,
  category: "social",
  difficulty: "easy",
  companies: ["Twitter", "Meta", "LinkedIn", "Uber"],
  relatedConcepts: [
    "09-sharding-and-partitioning",
    "12-caching-patterns-and-invalidation",
    "04-scaling-0-to-1m-users",
    "31-system-design-interview-patterns",
  ],
  seniorDepth: {
    slug: "08-twitter-timeline",
    targetLevel: "senior",
    sheetGuidance: {
      arch25:
        "Structure the fan-out decision tree comparing fan-out on write against fan-out on read with an adaptive follower threshold (such as 10K followers). Explain Cassandra CommitLog CDC event streaming, candidate generation, and ranking basics.",
      arch50:
        "Incorporate list feeds with creator-to-list reverse indexing, native retweets vs quote tweets, conversation_tweets indexing, retweet deduplication during merge, tombstone handling for deleted tweets, chronological vs opaque ranked pagination cursors, and follow/refollow backfill.",
      arch75:
        "Staff-level depth: 100M-follower celebrity tweet invariant, Cassandra CommitLog CDC event streaming bridge, dynamic threshold tuning under peak load, cache rebuild from follow graph plus recent author streams, and hot-key protection for viral tweets.",
    },
    preamble: {
      prompt:
        "Design Twitter's home timeline. Users follow other users and receive a personalized, ranked reverse-chronological feed of tweets. Support retweets, list-based feeds, and handle accounts with tens of millions of followers without latency degradation.",
      clarifyingQuestions: [
        {
          question: "Are we designing the home timeline feed only, or also the user profile timeline and search indexing?",
          why: "The home timeline requires fan-out aggregation across hundreds of followed accounts, whereas a user profile timeline is a direct query against a single author partition in Cassandra.",
        },
        {
          question: "Is the feed strictly reverse-chronological or ranked algorithmically?",
          why: "Algorithmic scoring introduces a machine-learning ranking stage, transforming the read path from a simple sorted merge into a multi-stage scoring, deduplication, and filtering pipeline.",
        },
        {
          question: "What follower threshold differentiates normal accounts from high-follower celebrity accounts?",
          why: "This boundary dictates whether an incoming tweet is pushed into follower timeline caches in Redis or pulled on demand at query time.",
        },
        {
          question: "How do native retweets and quote tweets differ in storage, fan-out, and deduplication?",
          why: "Native retweets reference an existing tweet entity via retweet_of and require deduplication during timeline merge, whereas quote tweets create a new independent tweet with custom commentary referencing quoted_tweet_id.",
        },
        {
          question: "How do custom list feeds differ from the main home timeline?",
          why: "List feeds require distinct timeline caches in Redis keyed by list ID, where fan-out targets subscribed list timelines based on a reverse creator-to-list membership index rather than user follower lists.",
        },
      ],
      inScope: [
        "Home timeline generation via hybrid push and pull fan-out architecture with Redis serving cache",
        "Cassandra CommitLog CDC event streaming bridge to Kafka to mitigate dual-write loss",
        "Retweet, quote tweet, conversation thread table indexing, and list-based feed mechanics",
        "7-stage timeline read pipeline: Candidate Generation, Visibility Filtering, Celebrity Merge, Retweet Deduplication, Ranking, Hydration, and Response",
        "Follow, refollow, and unfollow lifecycle handling",
      ],
      outOfScope: [
        "Full-text search engine inverted index infrastructure (handled by dedicated search clusters)",
        "Ad auction placement and monetization pipelines",
        "Direct messaging infrastructure",
        "Complex trending topic velocity calculation (delegated to stream-processing systems)",
      ],
      assumptions: [
        "400 million daily active users creating 500 million tweets daily (~5,787 avg writes/sec, rounded to 6K for planning, 30K peak)",
        "Average user follows 500 accounts and has 200 followers",
        "Hybrid fan-out threshold configured at approximately 10,000 followers",
        "Timeline cache retention of up to 800 tweet IDs per active user in Redis, with per-request candidate generation evaluating ~300 items",
      ],
    },
    probes: [
      {
        question: "How do you decide between fan-out on write and fan-out on read?",
        answer:
          "The system uses a hybrid model with an adaptive threshold at approximately 10,000 followers. For normal creators (99.9% of users with fewer than 10,000 followers), the system uses fan-out on write. When a tweet is created, the Fan-Out Service inserts the tweet ID into each follower's Redis timeline sorted set. For an average user with 200 followers at 6,000 tweets per second (rounded planning figure from ~5,787 writes/sec baseline), this generates roughly 1.2 million Redis writes per second, which is easily handled by a sharded Redis cluster. For celebrity accounts with over 10,000 followers, push fan-out is skipped because a creator with 100 million followers would generate 100 million immediate writes, creating severe linear follower-proportional write amplification. Instead, celebrity tweets are persisted to Cassandra, cached in the celebrity's recent tweet serving cache in Redis (retaining up to the latest 100 tweets subject to the configured freshness window policy), and pulled on demand when followers request their home feed.",
        level: "senior",
      },
      {
        question: "Walk through the timeline merge process for a user following 500 accounts including 3 celebrities.",
        answer:
          "On the read path, the Timeline Service executes a structured 7-stage pipeline:\n\n" +
          "1. **Candidate Generation**: Fetches a bounded window of ~200 precomputed tweet IDs from the user's Redis home timeline sorted set (`timeline:home:{user_id}`) and queries the latest ~100 tweets from followed celebrities (`timeline:user:{celeb_id}`) in parallel (~300 working candidates total).\n" +
          "2. **Visibility Filtering**: Checks cached follow graph sets, mute lists, and block lists in Redis to filter out inaccessible authors.\n" +
          "3. **Celebrity Merge**: Merges normal and celebrity streams using an in-memory multi-way merge with O(C log S) complexity (C ≈ 300 candidates, S ≈ 4 sorted streams).\n" +
          "4. **Retweet Deduplication**: Collapses duplicate original and retweet entries into a single item with a retweet badge.\n" +
          "5. **Ranking**: Scores candidates via the ML Ranking Service by engagement velocity and author affinity (or sorts strictly by timestamp for chronological view).\n" +
          "6. **Hydration**: Extracts only the top 20 candidate tweet IDs and hydrates full tweet metadata, media URLs, real-time like/retweet counts, and author profiles from the Redis Tweet Cache (falling back to authoritative Cassandra records on cache miss).\n" +
          "7. **Response Assembly**: Attaches pagination cursors and returns the final payload.\n\n" +
          "Under normal healthy warm-cache conditions with local network hops, this in-process pipeline executes within an illustrative ~12 to 15 ms internal serving budget, comfortably meeting our formal production SLO of p99 under 200 ms.",
        level: "senior",
      },
      {
        question: "How do list feeds differ from the main home timeline in storage and fan-out?",
        answer:
          "A list represents a curated group of creators, maintained in a MySQL list_members table. The system precomputes a single timeline sorted set in Redis keyed by list ID (timeline:list:{list_id}). When a creator tweets, the Fan-Out Service checks a reverse membership index that maps each creator ID to the list IDs containing that creator, and pushes the tweet ID into those specific list timeline caches. Because the list timeline is precomputed once per list, having millions of subscribers in list_subscribers generates zero subscriber-proportional write amplification on tweet creation. Fan-out occurs once per list containing the creator rather than once per subscriber. If an extreme creator is included in an extraordinarily large number of lists, the system uses the creator-to-list reverse index to pull that creator's tweets dynamically on read into list views, preventing write amplification surges across thousands of list caches.",
        level: "senior",
      },
      {
        question: "How are retweets stored, fanned out, and deduplicated in user feeds?",
        answer:
          "A native retweet creates a new tweet record in Cassandra referencing the original tweet ID via retweet_of and recording the retweeter's user ID. The Fan-Out Service fans out the retweet's ID (not the original tweet ID) to the retweeter's followers. If a follower already received the original tweet because they follow both the author and the retweeter, the timeline merge step collapses the duplicate entries into a single item displaying a retweet badge. If the original tweet is deleted, retweets resolve to an unavailable tombstone state during hydration. When a high-follower celebrity retweets, the retweet itself respects the hybrid threshold and uses pull fan-out. Quote tweets create independent tweet entities containing commentary alongside the quoted_tweet_id metadata.",
        level: "staff",
      },
      {
        question: "What happens step-by-step when an account with 100 million followers tweets?",
        answer:
          "First, the Tweet Service commits the tweet record to the authoritative Cassandra store in under 50 ms and returns HTTP 201 Created. Second, a Cassandra CDC connector tails committed mutations from the on-disk CommitLog and streams the event to Kafka with connector-level at-least-once delivery guarantees. Third, the Fan-Out Service checks the author's follower count (100M >= 10K threshold) and skips follower timeline push fan-out. Fourth, it writes the tweet ID to the celebrity's recent tweet cache in Redis (timeline:user:{celeb_id}, retaining up to the latest 100 tweets subject to the freshness window). Fifth, followers pull this tweet on-the-fly during their home timeline read merge. Sixth, mobile push notifications are handled separately and batched asynchronously over Kafka. The core architectural invariant: tweet creation cost remains approximately O(1) with respect to follower count, while timeline read cost scales with the number of followed celebrity accounts.",
        level: "staff",
      },
      {
        question: "How do you handle follow, unfollow, and refollow operations?",
        answer:
          "On follow, the system backfills a bounded window of recent tweets (for example, the last 20 to 50 tweets) into the follower's Redis timeline sorted set, or lazily merges them on initial reads. On refollow, the same bounded backfill executes rather than resurrecting arbitrarily stale cached entries. On unfollow, the system uses lazy deletion: the user's follow graph is cached in Redis, and stale tweets from unfollowed accounts are filtered out at read time during candidate evaluation, while a nightly compaction job cleans up aged entries. For user blocks, an immediate filter is applied on read and an asynchronous task purges the blocked user's tweets from the cache.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Minimum Viable Product (Fan-Out on Read Only)",
        description:
          "Simple pull architecture where every timeline read fetches recent tweets from all followed users in relational storage and merges them dynamically. Works effectively for early prototypes up to 1 million active users.",
        components: ["Monolithic API Server", "PostgreSQL Database", "In-Memory Pull Timeline Merge"],
        trigger: "Read latency exceeds 2 seconds at 500 follows per user, and database read IOPS saturate.",
      },
      {
        phase: "Phase 2: Hybrid Fan-Out with Cassandra CDC and Redis Caches",
        description:
          "Dedicated Redis cluster storing precomputed timeline sorted sets for normal users, combined with Cassandra CommitLog CDC streaming to Kafka, asynchronous fan-out workers, and live pull merges for celebrity creators.",
        components: ["Cassandra CommitLog CDC", "Redis Timeline Cache", "Cassandra Tweet Store", "Kafka Fan-Out Cluster", "Social Graph Service"],
        trigger: "High-follower accounts cause write latency spikes and multi-region user growth requires sub-200 ms reads.",
      },
      {
        phase: "Phase 3: Machine Learning Ranking, Opaque Cursors, and Global Replication",
        description:
          "Multi-stage machine learning ranking pipeline scoring candidate tweets by engagement velocity and affinity, paired with opaque pagination cursors reducing duplicate and skipped content, multi-datacenter replication, and global celebrity cache mirroring.",
        components: ["ML Scoring Service", "Real-Time Feature Store", "Multi-DC Redis Cluster", "Opaque Cursor Engine"],
        trigger: "Regulatory requirements for chronological timelines and demand for personalized relevance scoring.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Home timeline read latency",
          target: "p99 < 200 ms",
          rationale: "Timeline rendering is the primary user interaction loop where latency directly impacts user retention",
        },
        {
          metric: "Tweet creation API latency",
          target: "p99 < 100 ms",
          rationale: "Write ingestion must remain O(1) independent of author follower volume",
        },
        {
          metric: "Fan-out propagation latency (normal users)",
          target: "p99 < 5 seconds",
          rationale: "Ensures followers see new tweets almost immediately after publication",
        },
        {
          metric: "Timeline cache freshness",
          target: "Staleness ≤ 10 seconds",
          rationale: "Short merge cache TTL bounds staleness while preventing cache stampedes on active feeds",
        },
      ],
      incidents: [
        {
          scenario: "Misclassified celebrity account enqueues millions of push writes into fan-out workers",
          detection: "Fan-out queue consumer lag exceeds 60 seconds and Redis write latency spikes",
          mitigation:
            "Activate the emergency kill switch for the affected author ID, drain the backlog, update the follower count cache, and route subsequent tweets through the pull path.",
        },
        {
          scenario: "Redis timeline cluster encounters memory pressure and key eviction surges",
          detection: "Eviction rates rise, timeline cache hit ratio drops below 70%, and read latency triples",
          mitigation:
            "Reduce the maximum cached timeline length from 800 to 400 entries, enable entry compression, scale out Redis shards, and temporarily shift inactive users to pull-on-read.",
        },
        {
          scenario: "Fan-out worker backlog causes timeline staleness during breaking news events",
          detection: "Consumer queue lag exceeds freshness SLOs across normal creator partitions",
          mitigation:
            "Timeline Service detects queue lag and dynamically falls back to fan-out on read across followees and celebrity caches to preserve freshness as much as possible until queues clear.",
        },
        {
          scenario: "Retweet deduplication failure shows repeated duplicate items in user feeds",
          detection: "User reports increase and monitoring detects dedup filter returning identity sets on merge",
          mitigation:
            "Temporarily bypass the deduplication filter, apply a hotfix to the merge logic, and rebuild the retweet index from the tweet graph.",
        },
      ],
      costDrivers: [
        "Redis cluster memory: caching up to 800 tweet IDs for active users consumes approximately 2.5 TB across the fleet",
        "Fan-out write throughput: ~5,787 writes/sec baseline (6,000 rounded) across 200 average followers generates roughly 1.2 million Redis writes per second",
        "Cassandra storage capacity: 500 million daily tweets generate roughly 182.5 TB of raw storage per year before replication",
        "Kafka streaming cluster: multi-broker replication and event retention across all tweet mutation topics",
      ],
      multiRegion:
        "User timeline caches reside in the user's home region determined by user ID hashing. Because celebrity follows span continents, celebrity tweet caches are replicated globally across all data centers via Kafka mirroring, allowing timeline reads to execute entirely within local regional boundaries.",
    },
  },
  title: "Design a Timeline and Tweet Service (Twitter)",
  order: 8,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <div className="p-4 rounded-xl border border-line bg-panel mb-4">
            <p className="text-sm">
              <strong>Architectural Context</strong>: Focus here on Twitter-specific constraints including 280-character tweets, hybrid push-pull fan-out thresholds, retweet and quote deduplication, list-based feeds, conversation threads, and Cassandra CommitLog CDC event streaming. Review the <Link prefetch={false} href="/system-design/problems/06-news-feed-system" className="content-internal-link">News Feed System</Link> for the foundational fan-out pattern.
            </p>
          </div>
          <ul>
            <li><strong>User Timeline</strong>: View a user&apos;s own tweets and retweets in reverse-chronological order on their profile page.</li>
            <li><strong>Home Timeline (Feed)</strong>: Aggregate, filter, rank, and render tweets from all followed accounts with sub-second retrieval.</li>
            <li><strong>Follow and Unfollow Graph</strong>: Follow or unfollow creators with bounded backfill on follow and lazy deletion on unfollow.</li>
            <li><strong>Interactions</strong>: Like, native retweet, reply, and quote-tweet with real-time engagement counts, deduplication, and cascade deletion tombstones.</li>
            <li><strong>Conversation Threads</strong>: Cluster hierarchical replies under a dedicated conversation query table for single-partition thread metadata retrieval followed by tweet hydration.</li>
            <li><strong>List Feeds</strong>: Create and view custom list feeds with dedicated timeline caching and creator-to-list membership routing.</li>
            <li><strong>Tweet Search</strong>: Ingest and index new tweets in real time for hashtag and keyword discovery.</li>
            <li><strong>Trending Topics</strong>: Publish tweet stream events to downstream streaming systems (detailed in <Link prefetch={false} href="/system-design/problems/43-trending-topics" className="content-internal-link">Trending Topics</Link>).</li>
            <li><strong>Notifications</strong>: Asynchronously alert users for mentions, likes, retweets, and new followers without blocking the tweet creation flow.</li>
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
            Twitter systems prioritize read latency, horizontal scalability, event publication durability, and continuous availability across global audience surges.
          </p>
          <ul>
            <li><strong>Low Read Latency</strong>: Serve home timeline requests in under 200 ms at p99.</li>
            <li><strong>High Availability</strong>: Maintain 99.99% availability with graceful fallback to reverse-chronological feeds during ranking service degradations.</li>
            <li><strong>Massive Scalability</strong>: Support 400 million daily active users and 500 million tweets per day.</li>
            <li><strong>Eventual Consistency</strong>: Accept brief propagation delays of up to 5 seconds for fan-out timeline updates.</li>
            <li><strong>Read-Heavy Architecture</strong>: Optimize for a 20:1 read-to-write traffic ratio (10 billion timeline views vs 500 million tweets published daily).</li>
            <li><strong>Dual-Write Mitigation</strong>: Remove application-level database-to-Kafka dual-write windows by bridging committed Cassandra mutations to Kafka via CommitLog CDC.</li>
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
            Evaluating daily tweet write volume against follower fan-out amplification dictates the memory footprint of Redis timeline caches and database storage growth.
          </p>
          <CapacityTable rows={capacityRows} />
          <h4>Throughput and Capacity Analysis</h4>
          <ul>
            <li><strong>Write Throughput</strong>: 500 million tweets daily generates an average of ~5,787 writes per second (often rounded to 6,000 writes/sec for capacity planning), with peak surges reaching 30,000 writes per second during major global events.</li>
            <li><strong>Read Throughput</strong>: 10 billion timeline views daily translates to approximately 115,740 reads per second on average and up to 500,000 reads per second at peak.</li>
            <li><strong>Fan-Out Write Amplification</strong>: Fanning out 500 million tweets across an average of 200 followers produces roughly 100 billion cache write operations daily (~1.2 million Redis writes/sec).</li>
            <li><strong>Storage Growth</strong>: 500 GB of text metadata daily totals 182.5 TB per year, while media uploads (~10% of tweets containing media averaging 2 MB) generate 100 TB daily managed in Amazon S3.</li>
          </ul>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              Interview strategy: Establish the celebrity fan-out threshold before designing data pipelines. A single misclassified high-follower account can generate tens of millions of redundant writes per tweet. Emphasize Cassandra CommitLog Change Data Capture (CDC) to bridge durable database commits to Kafka, removing the application-level dual-write failure window.
            </p>
          </div>
          <p>
            The system implements a hybrid fan-out architecture: normal users push tweets into follower caches in Redis at write time, while high-follower celebrity accounts are pulled on demand at read time.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <h3>Hybrid Fan-Out Strategy</h3>
          <p>
            The core fan-out trade-off matches principles from the <Link prefetch={false} href="/system-design/problems/06-news-feed-system" className="content-internal-link">News Feed System</Link>. Twitter introduces an adaptive celebrity threshold to prevent linear follower-proportional write amplification while maintaining instant timeline reads.
          </p>
          <ContentTable
            headers={["User Type", "Followers", "Strategy", "Reason"]}
            rows={hybridStrategyRows}
          />
          <h4>Step-by-Step Delivery Lifecycle</h4>
          <ol>
            <li>A creator publishes a tweet, and the Tweet Service validates the content, writes the tweet record to the authoritative Cassandra store, and returns HTTP 201 Created to the client.</li>
            <li>A Cassandra CDC connector tails committed mutation logs on disk and publishes a message to the <code>tweet-events</code> Kafka topic with connector-level at-least-once delivery guarantees.</li>
            <li>The Fan-Out Service consumes the event and queries the Social Graph Service for the creator&apos;s follower count.</li>
            <li>If the creator has fewer than 10,000 followers, the service retrieves the follower list and executes pipelined <code>ZADD</code> writes of the <code>tweet_id</code> into each follower&apos;s Redis timeline sorted set.</li>
            <li>If the creator has 10,000 or more followers, the service skips push fan-out and records the tweet in the author&apos;s recent tweet serving cache in Redis only.</li>
            <li>When a follower requests their home timeline, the Timeline Service executes the 7-stage read pipeline: fetches a bounded window of ~200 precomputed candidates from Redis, pulls recent tweets from followed celebrities, filters deleted or blocked content, deduplicates retweets, scores candidates via the ML Ranking Service, hydrates the top 20 items, and returns the response.</li>
          </ol>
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
            Comprehensive breakdown of tweet ingestion, Cassandra CDC event streaming, 7-stage timeline assembly, interaction and counter pipelines, list feeds, social graph indexing, machine-learning ranking, and asynchronous stream processing.
          </p>

          <section>
            <h3>Tweet Service &amp; Cassandra CommitLog CDC Pattern</h3>
            <p>
              The Tweet Service handles tweet validation and durable persistence, ensuring write API responses complete in under 100 ms while eliminating application-level dual-write failure windows.
            </p>
            <p>
              When a user posts a tweet, writing directly to both the database and Kafka creates a dual-write failure risk where the database write succeeds but Kafka publication fails, resulting in ghost tweets that never fan out. To maintain consistency without requiring cross-partition distributed transactions, the Tweet Service commits the tweet record directly to the authoritative Cassandra <code>tweets</code> table.
            </p>
            <p>
              Cassandra writes mutations sequentially to its on-disk CommitLog before acknowledging the write. A dedicated Cassandra Change Data Capture (CDC) connector acts as a durable, replayable bridge tailing the commit log on disk and publishing events to the <code>tweet-events</code> Kafka topic with connector-level at-least-once delivery, subject to connector uptime, offset tracking, and commit-log retention. The Tweet API responds with HTTP 201 Created as soon as Cassandra commits, leaving fan-out, search indexing, and push notifications to asynchronous downstream workers.
            </p>
          </section>

          <section>
            <h3>Interaction Service &amp; Real-Time Counter Pipeline</h3>
            <p>
              User interactions including likes and retweets require low-latency serving counters alongside durable event logging.
            </p>
            <p>
              When a user interacts with a tweet (<code>POST /api/v1/tweets/{'{'}tweet_id{'}'}/like</code>), the Interaction Service records the state durably in relational storage, publishes a <code>like-events</code> message to Kafka, and atomically updates real-time counters in Redis (<code>HINCRBY tweet:counters:{'{'}tweet_id{'}'} like_count 1</code>). During Step 6 (Hydration) of the timeline read pipeline, these counters are merged into the tweet object payload, while the ML Ranking Service consumes real-time interaction velocities to score and surface trending candidate tweets.
            </p>
          </section>

          <section>
            <h3>Timeline Service &amp; 7-Stage Read Pipeline</h3>
            <p>
              The Timeline Service orchestrates timeline assembly across precomputed Redis caches and live candidate streams.
            </p>
            <p>
              While Redis retains up to 800 tweet IDs per active user (subject to a sliding 48-hour TTL) to support continuous scrolling, each home timeline request evaluates a bounded working set through a structured 7-stage pipeline:
            </p>
            <ol>
              <li><strong>Candidate Generation</strong>: Fetches a bounded window of ~200 precomputed tweet IDs from the user&apos;s Redis timeline sorted set (<code>timeline:home:{'{'}user_id{'}'}</code>) for normal followees, and queries the latest ~100 recent tweet IDs from followed celebrity caches (<code>timeline:user:{'{'}celeb_id{'}'}</code>) in parallel, assembling roughly 300 candidate tweet IDs.</li>
              <li><strong>Visibility Filtering</strong>: Checks cached follow graph sets, mute lists, and block lists in Redis to filter out content from users no longer accessible.</li>
              <li><strong>Celebrity Merge</strong>: Merges the precomputed candidate list with the celebrity tweet streams using an in-memory multi-way merge in <Formula inline>{String.raw`O(C \log S)`}</Formula> time, where <Formula inline>C</Formula> is the total candidate items consumed, roughly 300 items, and <Formula inline>S</Formula> is the number of sorted candidate streams.</li>
              <li><strong>Retweet Deduplication</strong>: Identifies duplicate entries where a user received both the original tweet and a retweet of that same tweet, collapsing them into a single entry displaying a retweet attribution badge.</li>
              <li><strong>Ranking</strong>: Passes the consolidated candidate pool through the ML Ranking Service to score tweets by engagement velocity and author affinity (or sorts strictly by timestamp if the user selected the chronological &quot;Latest Tweets&quot; view).</li>
              <li><strong>Hydration</strong>: Extracts only the top 20 candidate tweet IDs for the requested page and hydrates full tweet metadata, media URLs, real-time like/retweet counts, and author profiles from the Redis Tweet Cache (falling back to authoritative Cassandra records on cache miss).</li>
              <li><strong>Response Assembly</strong>: Attaches pagination cursors and returns the final payload to the client. Under normal healthy warm-cache conditions with local network hops, this in-process pipeline executes within an illustrative ~12 to 15 ms internal serving budget, comfortably meeting our formal production SLO of p99 &lt; 200 ms.</li>
            </ol>
          </section>

          <section>
            <h3>Fan-Out Service</h3>
            <p>
              The Fan-Out Service operates as a scalable Kafka consumer group dedicated to timeline distribution.
            </p>
            <p>
              For each incoming tweet, the worker checks the author&apos;s follower count against the 10,000 threshold. Below the threshold, it fetches the follower list from the Social Graph Service and performs pipelined <code>ZADD</code> operations into each follower&apos;s Redis timeline sorted set. For accounts at or above the threshold, push fan-out is skipped, and the tweet ID is recorded in the author&apos;s recent tweet cache in Redis.
            </p>
            <p>
              Because Kafka provides at-least-once delivery, fan-out workers must be idempotent. Redis <code>ZADD</code> is naturally idempotent when scoring by tweet ID timestamp, ensuring network retries do not produce duplicate entries. The same worker fleet handles deletions (executing <code>ZREM</code> across follower timelines) and retweet distributions.
            </p>
          </section>

          <section>
            <h3>List Feed Architecture</h3>
            <p>
              List feeds represent curated subsets of creators and follow a distinct fan-out model separate from follower feeds.
            </p>
            <p>
              The architecture explicitly separates list members (creators in the list) from list subscribers (users following the list). The system maintains a single precomputed timeline sorted set in Redis keyed by list ID (<code>timeline:list:{'{'}list_id{'}'}</code>). When a creator tweets, the Fan-Out Service queries a reverse membership index (mapping creator ID to list IDs containing that creator) and pushes the tweet ID into those list timeline caches.
            </p>
            <p>
              Because the list timeline is precomputed once per list, having millions of list subscribers generates zero subscriber-proportional write amplification on tweet creation. Fan-out occurs once per list containing the creator rather than once per subscriber, and subscribers simply read that single precomputed list cache. If an individual creator is an extreme outlier included in tens of thousands of lists, the system uses the creator-to-list reverse membership index to pull that creator&apos;s tweets on read into list views rather than pushing to every list cache.
            </p>
          </section>

          <section>
            <h3>Social Graph Service &amp; Follow Lifecycle</h3>
            <p>
              The Social Graph Service manages relationships and handles follow, unfollow, and refollow transitions.
            </p>
            <ul>
              <li><strong>Follow Event</strong>: When User A follows User B, the service executes a bounded backfill, inserting the latest 20 to 50 tweets from User B into User A&apos;s home timeline cache in Redis.</li>
              <li><strong>Refollow Event</strong>: If User A unfollowed and later refollows User B, the same bounded backfill executes rather than resurrecting arbitrarily stale historical entries.</li>
              <li><strong>Unfollow Event</strong>: Handled via lazy deletion. The user&apos;s follow set is cached in Redis with a short TTL. When the timeline is assembled at read time, tweets from unfollowed accounts are filtered out during candidate evaluation, while a background compaction job cleans up aged entries.</li>
              <li><strong>Block Event</strong>: Triggers an immediate read-time filter and enqueues an asynchronous task to purge the blocked user&apos;s tweets from the cache.</li>
            </ul>
          </section>

          <section>
            <h3>Search Service and Elasticsearch</h3>
            <p>
              Near-real-time search indexing keeps recent tweets discoverable within seconds of publication.
            </p>
            <p>
              The Search Indexer consumes <code>tweet-events</code> asynchronously and indexes documents into an Elasticsearch cluster. Each indexed document includes the tweet ID, author ID, content, hashtags, mentions, creation timestamp, and initial engagement signals. At query time, BM25 text relevance is combined with recency decay and engagement boosts to rank search results. Full inverted index architectures are explored in <Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">Search Engine</Link>.
            </p>
          </section>

          <section>
            <h3>Trending Topics</h3>
            <p>
              Velocity-based hashtag tracking is decoupled into a dedicated stream-processing pipeline.
            </p>
            <p>
              The core timeline architecture publishes raw tweet events to Kafka, allowing a downstream streaming cluster (such as Apache Flink using sliding windows and Count-Min Sketch) to compute trending hashtags per geographical region. The complete streaming architecture is covered in <Link prefetch={false} href="/system-design/problems/43-trending-topics" className="content-internal-link">Trending Topics</Link>.
            </p>
          </section>

          <section>
            <h3>Notification Service</h3>
            <p>
              Notifications are fully asynchronous and never sit on the critical path of tweet creation.
            </p>
            <p>
              A dedicated consumer group listens to <code>tweet-events</code>, <code>like-events</code>, and <code>follow-events</code> to dispatch mobile push alerts via Apple APNs and Google FCM. Similar events are aggregated into digest notifications (such as &quot;Alice and 15 others liked your tweet&quot;) to prevent notification storms during viral surges.
            </p>
          </section>

          <section>
            <h3>ML Ranking Service</h3>
            <p>
              The home timeline applies machine-learning models to rank candidate tweets for user engagement.
            </p>
            <p>
              After candidate generation produces roughly 300 candidate tweet IDs, a lightweight gradient-boosted decision tree scores each tweet by recency decay, author affinity, engagement velocity (likes, retweets, replies), content media type, and verification status. The scoring stage executes in under 10 ms for a candidate batch. If the ranking service experiences degradation, the Timeline Service falls back to chronological sorting.
            </p>
          </section>

          <section>
            <h3>Analytics Pipeline</h3>
            <p>
              Analytics pipelines operate on independent SLAs separate from timeline serving.
            </p>
            <p>
              Apache Flink processes <code>tweet-events</code>, <code>like-events</code>, and <code>follow-events</code>, streaming aggregated engagement metrics into ClickHouse for creator analytics dashboards and offline model feature stores.
            </p>
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              The event bus decouples write ingestion from fan-out workers and background indexers.
            </p>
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
            RESTful API contracts for tweet composition, chronological and ranked timeline pagination, list feeds, search, and interactions.
          </p>

          <section>
            <h3>Post Tweet</h3>
            <p>Creates a new tweet, reply, or quote tweet with optional media attachment identifiers:</p>
            <CodeBlock language="http" code={postTweetExample} />
          </section>

          <section>
            <h3>Get Home Timeline (Chronological View)</h3>
            <p>Fetches a reverse-chronological feed using 64-bit Snowflake tweet IDs as pagination cursors:</p>
            <CodeBlock language="http" code={timelineChronologicalExample} />
          </section>

          <section>
            <h3>Get Home Timeline (Algorithmically Ranked View)</h3>
            <p>
              Fetches an algorithmically ranked feed using an opaque cursor encoding the score watermark, generation timestamp, and seen offsets to reduce duplicate or skipped items across pagination requests:
            </p>
            <CodeBlock language="http" code={timelineRankedExample} />
          </section>

          <section>
            <h3>Get List Timeline</h3>
            <p>Retrieves tweets published by members of a specific curated list:</p>
            <CodeBlock language="http" code={listTimelineExample} />
          </section>

          <section>
            <h3>Get User Profile Timeline</h3>
            <p>Retrieves tweets published directly by a specific user profile from Cassandra:</p>
            <CodeBlock language="http" code={userTimelineExample} />
          </section>

          <section>
            <h3>Search Tweets</h3>
            <p>Queries the Elasticsearch index by keyword or hashtag:</p>
            <CodeBlock language="http" code={searchExample} />
          </section>

          <section>
            <h3>Like and Retweet Endpoints</h3>
            <CodeBlock language="http" code={`POST /api/v1/tweets/{tweet_id}/like
Authorization: Bearer <user_token>

POST /api/v1/tweets/{tweet_id}/retweet
Authorization: Bearer <user_token>`} />
          </section>

          <section>
            <h3>Get Trending Topics</h3>
            <p className="text-sm">
              Trending computation is handled by a downstream streaming system (detailed in <Link prefetch={false} href="/system-design/problems/43-trending-topics" className="content-internal-link">Trending Topics</Link>). The endpoint below illustrates the client-facing response shape:
            </p>
            <CodeBlock language="http" code={trendingExample} />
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
            Polyglot storage architecture with clearly delineated responsibilities: Cassandra serves as the authoritative time-series tweet store and author timeline repository, MySQL manages relational social graph and list metadata, Redis caches hot home timelines and tweet objects, and Elasticsearch indexes full-text search projections.
          </p>

          <section>
            <h3>Cassandra: Authoritative Tweet Store, Lookup Index &amp; Conversation Tables</h3>
            <p>
              The primary <code>tweets</code> table is the authoritative source of truth for tweet records, clustered chronologically per author to optimize profile timeline queries, quote tweets, and native retweets. The <code>tweet_lookup</code> table is a derived secondary index populated asynchronously via the CDC stream to route arbitrary <code>GET /tweets/{'{'}tweet_id{'}'}</code> lookups to the author&apos;s Cassandra partition. Newly created tweets requested in creator context bypass this index because <code>user_id</code> is already known. If an arbitrary point-lookup arrives before CDC propagation completes, the system uses a bounded read-after-write retry path rather than attempting an expensive cluster-wide Cassandra scan. The <code>conversation_tweets</code> table clusters reply trees by <code>conversation_id</code> to allow single-partition thread metadata retrieval across multiple authors:
            </p>
            <CodeBlock language="sql" code={tweetsSchema} />
          </section>

          <section>
            <h3>MySQL: Social Graph Follows Table</h3>
            <p>Relational storage for creator relationships with bi-directional indexing:</p>
            <CodeBlock language="sql" code={followsSchema} />
          </section>

          <section>
            <h3>MySQL: Lists, Members, and Subscriptions Tables</h3>
            <p>Relational schema for curated list definitions, included creator rosters, and subscriber lists:</p>
            <CodeBlock language="sql" code={listsSchema} />
          </section>

          <section>
            <h3>Redis: Home &amp; List Timeline Sorted Set Schemas</h3>
            <p>In-memory serving cache holding up to 800 tweet IDs per active user or list:</p>
            <CodeBlock language="yaml" code={`# User Home Timeline Sorted Set (Retains up to 800 entries, subject to a sliding 48-hour TTL)
Key:     timeline:home:{user_id}
Type:    Sorted Set
Members: tweet_id
Scores:  timestamp (epoch milliseconds)
Max:     800 entries (capacity cap evicts oldest entries before sliding 48-hour TTL expires on active feeds)
TTL:     Sliding 48 hours (reset on each read)

# List Timeline Sorted Set
Key:     timeline:list:{list_id}
Type:    Sorted Set
Members: tweet_id
Scores:  timestamp (epoch milliseconds)
Max:     800 entries
TTL:     48 hours

# Celebrity Recent Tweets Serving Cache (Index for pull-on-read)
Key:     timeline:user:{celeb_id}
Type:    List / Sorted Set
Members: tweet_id (up to the latest 100 tweets subject to freshness window)
TTL:     7 days`} />
          </section>

          <section>
            <h3>Redis: Real-Time Interaction Counters &amp; Trending Topics Cache</h3>
            <p className="text-sm">
              Atomic interaction counters merged on hydration, paired with trending topics populated by downstream stream analytics (see <Link prefetch={false} href="/system-design/problems/43-trending-topics" className="content-internal-link">Trending Topics</Link>):
            </p>
            <CodeBlock language="yaml" code={`# Real-Time Interaction Counters
Key:     tweet:counters:{tweet_id}
Type:    Hash
Fields:  like_count, retweet_count, reply_count
TTL:     30 days (refreshed on interaction)

# Trending Topics Cache
Key:     trending:{country_code}
Type:    Sorted Set
Members: hashtag
Scores:  trend_velocity_score`} />
          </section>

          <section>
            <h3>Elasticsearch: Tweet Search Index Document</h3>
            <CodeBlock language="json" code={elasticSchema} />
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
            Resilience strategies for fan-out worker backlogs, cache evictions, authoritative deletion synchronization, cache reconstruction, and hot-key protection.
          </p>

          <h3>Fault Tolerance Strategies</h3>
          <ContentTable
            headers={["Failure Domain", "Resilience Mechanism"]}
            rows={[
              {
                concern: "Tweet Durability and Dual-Write Loss",
                solution: "Tweets are committed to authoritative Cassandra storage before returning HTTP 201 Created. An asynchronous Cassandra CDC connector tails committed on-disk mutations to provide a durable, replayable at-least-once bridge to Kafka.",
              },
              {
                concern: "Fan-Out Worker Backpressure",
                solution: "Kafka buffers incoming tweet events across 128 partitions, allowing consumer workers to catch up gracefully after traffic surges without dropping messages.",
              },
              {
                concern: "Redis Cache Eviction & Reconstruction",
                solution: "Timeline sorted sets and real-time interaction counters are rebuildable on demand from the follow graph, author streams, and durable interaction logs without full table scans.",
              },
              {
                concern: "Celebrity Fan-Out Storms",
                solution: "The hybrid architecture automatically skips push fan-out for creators exceeding 10,000 followers, eliminating linear follower-proportional write amplification.",
              },
              {
                concern: "Viral Tweet Hotspots",
                solution: "Full tweet objects are cached in Redis with distributed read replicas and local memory caching to absorb millions of concurrent requests for viral posts.",
              },
              {
                concern: "Fan-Out Queue Lag Fallback",
                solution: "When consumer queue lag spikes, the Timeline Service detects timeline staleness and temporarily falls back to fan-out on read across followees and celebrity caches to preserve freshness as much as possible until worker queues clear.",
              },
            ]}
          />

          <h3>Authoritative Deletion Lifecycle</h3>
          <p>
            <strong>Core Invariant</strong>: The canonical tweet store in Cassandra is the sole source of truth for deletion state. Timeline caches are never trusted as the authoritative source of visibility.
          </p>
          <ol>
            <li>The Tweet Service updates the database record setting <code>is_deleted = true</code> as an authoritative soft delete in Cassandra.</li>
            <li>The Cassandra CDC connector captures the committed update from the on-disk CommitLog and publishes a <code>tweet-deleted</code> event to the Kafka event bus.</li>
            <li>The Fan-Out Service asynchronously removes the <code>tweet_id</code> from follower Redis home timelines using <code>ZREM</code>.</li>
            <li>The Search Indexer removes the corresponding document from Elasticsearch.</li>
            <li>During timeline assembly, Step 6 (Hydration) checks the <code>is_deleted</code> tombstone in the Redis Tweet Cache on cache hits. On cache misses or uncertainty, it falls back to the authoritative Cassandra row, ensuring deleted tweets are never rendered.</li>
            <li>For retweets of deleted tweets, hydration resolves the original tweet reference to an unavailable tombstone state.</li>
          </ol>

          <h3>Cache Reconstruction Strategy</h3>
          <p>
            If a user&apos;s Redis home timeline cache or tweet object cache is evicted or lost, the Timeline Service reconstructs it without scanning the entire historical tweet database:
          </p>
          <ul>
            <li>Query the Social Graph Service for the user&apos;s current follow list.</li>
            <li>Fetch recent tweet streams from those authors within a recent bounded time window (such as the last 7 days) from Cassandra.</li>
            <li>Merge the tweet IDs in memory, apply initial filtering, and write up to 800 entries into <code>timeline:home:{'{'}user_id{'}'}</code> in Redis.</li>
            <li>If Redis interaction counters (<code>tweet:counters:{'{'}tweet_id{'}'}</code>) are lost or evicted, counters are rebuilt on demand from durable interaction state or replayed interaction events, ensuring Redis functions as a low-latency serving accelerator rather than the authoritative source of truth.</li>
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
          <p>
            Advanced topics covering real-time feed updates, tweet conversation trees, content moderation pipelines, and interview walkthrough strategies.
          </p>

          <section>
            <h3>Related Problems and Concepts</h3>
            <p>
              The hybrid fan-out pattern is covered generically in <Link prefetch={false} href="/system-design/problems/06-news-feed-system" className="content-internal-link">News Feed System</Link>. Full-text search and inverted index distribution are detailed in <Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">Search Engine</Link>, while velocity-based ranking is explored in <Link prefetch={false} href="/system-design/problems/43-trending-topics" className="content-internal-link">Trending Topics</Link>. Foundational scalability and cache strategies are covered in <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding and Partitioning</Link>, <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link>, <Link prefetch={false} href="/system-design/core-concepts/04-scaling-0-to-1m-users" className="content-internal-link">Scaling 0 to 1M Users</Link>, and <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">System Design Interview Patterns</Link>.
            </p>
          </section>

          <section>
            <h3>Real-Time Feed Updates</h3>
            <p>
              Rather than streaming every newly published tweet over active WebSockets and saturating client bandwidth, the client maintains a Server-Sent Events (SSE) connection. The server pushes lightweight notification badges (such as &quot;12 new tweets&quot;), prompting the user to pull and refresh their feed on demand.
            </p>
          </section>

          <section>
            <h3>Tweet Thread and Conversation View</h3>
            <p>
              Replies form a recursive tree structure linked via <code>reply_to</code> tweet-ID references rather than relational foreign keys. Because the primary <code>tweets</code> table is partitioned by <code>(user_id, tweet_id)</code>, querying a conversation across multiple authors requires a dedicated query model. The system maintains a <code>conversation_tweets</code> table in Cassandra partitioned by <code>conversation_id</code> (the root tweet ID) with <code>tweet_id</code> as clustering key. Thread retrieval fetches candidate reply IDs and metadata from this table, followed by hydration against the authoritative Cassandra <code>tweets</code> table (or warm Tweet Cache). Validating the authoritative <code>is_deleted</code> flag during hydration ensures deleted replies are rendered as tombstones or omitted from the tree, preventing phantom entries from lingering conversation index rows.
            </p>
          </section>

          <section>
            <h3>Content Moderation</h3>
            <p>
              Pre-publish classifiers evaluate text and media attachments for spam and policy violations. Post-publish signals, including user reports and engagement velocity spikes, route flagged content into automated shadow-banning filters or human moderation review queues.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-Minute Interview Strategy</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Prioritize the hybrid fan-out decision, Cassandra CDC streaming, and 7-stage timeline merge pipeline before discussing search indexing and analytics.</p>
                <ul className="minute-cut-list">
                  <li>Fan-out decision: push vs pull vs hybrid trade-offs (5 min)</li>
                  <li>Cassandra CommitLog CDC write path and Kafka streaming (5 min)</li>
                  <li>Celebrity threshold, list feeds, and Redis cache design (5 min)</li>
                  <li>7-stage timeline merge, ranking, and deduplication (6 min)</li>
                  <li>Capacity math and write amplification calculations (4 min)</li>
                </ul>
              </li>
              <li>Open with the fan-out on write vs fan-out on read dilemma, explaining how this single choice dictates storage, latency, and celebrity handling across the architecture.</li>
              <li>Propose the hybrid model early: precompute timelines for normal creators (&lt;10K followers) while pulling celebrity tweets at read time.</li>
              <li>Detail the Cassandra CommitLog CDC pattern to demonstrate senior awareness of dual-write failure modes between the database and message broker.</li>
              <li>Walk through the 7-stage timeline merge step-by-step: Candidate Generation (~300 candidates), Visibility Filtering, Celebrity Merge, Retweet Deduplication, Ranking, Hydration (top 20), and Response.</li>
              <li>Explain native retweet storage (referencing original tweet ID) and deduplication during feed assembly.</li>
              <li>Highlight write amplification math (500M tweets x 200 avg followers = 100B fan-out writes daily) to justify the adaptive 10,000 follower threshold.</li>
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
            Key architectural trade-offs across timeline assembly, celebrity threshold calibration, event publication consistency, and pagination mechanics.
          </p>

          <section>
            <h3>Home Timeline Assembly: The 7-Stage Read Walkthrough</h3>
            <p>Scenario: User B opens the home feed. User B follows 300 normal creators and 5 celebrities.</p>
            <FlowList items={[
              { title: "Candidate Generation (Illustrative ~1 to 2 ms budget).", children: <>Precomputed normal tweets use <code>ZREVRANGEBYSCORE timeline:home:{"{B}"} +inf -inf LIMIT 0 200</code>, returning ~200 recent tweet IDs from the Redis home timeline cache, which stores up to 800 entries subject to a sliding 48-hour TTL. The celebrity pull runs 5 parallel Redis queries, <code>ZREVRANGEBYSCORE timeline:user:{"{celeb_id}"} {"{now}"} {"{now - 24h}"} LIMIT 0 20</code>, returning ~100 recent tweet IDs from the 5 followed celebrities via fan-out-on-read, up to latest 100 tweets per celebrity within the freshness window. The total working candidate pool is ~300 candidate tweet IDs.</> },
              { title: "Visibility Filtering (Illustrative < 1 ms budget).", children: <>Check User B&apos;s cached follow graph, block set, and mute lists in Redis. Drop candidates from unfollowed, blocked, or muted accounts.</> },
              { title: "Celebrity Merge (Illustrative ~2 ms budget).", children: <>Merge 200 precomputed candidates + 100 celebrity candidates, 300 total, using an in-memory multi-way merge with O(C log S) complexity where C is candidates consumed and S is sorted streams.</> },
              { title: "Retweet Deduplication (Illustrative < 1 ms budget).", children: <>Collapse duplicate original/retweet candidate pairs into a single entry with a retweet attribution badge.</> },
              { title: "Ranking & Scoring (Illustrative ~5 ms budget).", children: <>For algorithmic feeds, a gradient-boosted decision tree scores each of the remaining ~280 candidates, then sorts them and selects the top 20 items. For chronological feeds, skip ML scoring and sort directly by timestamp for &quot;Latest Tweets&quot;.</> },
              { title: "Hydration (Illustrative ~3 ms budget).", children: <>Fetch full tweet objects for ONLY the top 20 candidates from Tweet Object Cache with Redis Hash <code>HGETALL tweet:{"{tweet_id}"}</code> and real-time counts from Redis Hash <code>tweet:counters:{"{tweet_id}"}</code>. Validate <code>is_deleted = false</code> from the cache tombstone, falling back to the authoritative Cassandra row on cache miss or invalidation. If deleted, drop the item and take the next candidate.</> },
              { title: "Response Assembly (Illustrative < 1 ms budget).", children: <>Encode the pagination cursor, either an opaque ranking watermark or chronological tweet_id, and return the top 20 hydrated tweets. The total illustrative internal serving budget is ~12 to 15 ms under healthy warm-cache conditions with local network hops, distinct from the formal production SLO of p99 &lt; 200 ms, which accommodates cold caches, cross-region replication, and peak load.</> },
            ]} />
            <Formula>{String.raw`\mathrm{score} = (\alpha \times \mathrm{recency}) + (\beta \times \mathrm{engagement}) + (\gamma \times \mathrm{affinity}) + (\delta \times \mathrm{content\_type})`}</Formula>
          </section>

          <section>
            <h3>The Celebrity Threshold: Dynamic Workload Calibration</h3>
            <Formula>{String.raw`\mathrm{Write\ operations\ per\ tweet} = 1\mathrm{\ tweet} \times N\mathrm{\ followers\ (Redis\ ZADD\ operations)}`}</Formula>
            <ContentTable
              headers={["Followers", "Fan-out cost", "Illustrative effect with pipelining"]}
              rows={[
                { followers: "100", cost: "100 ZADDs", effect: "< 1 ms (illustrative sizing assumption)" },
                { followers: "10,000", cost: "10,000 ZADDs", effect: "~10 ms (illustrative sizing assumption with pipelining)" },
                { followers: "100,000", cost: "100,000 ZADDs", effect: "~100 ms (begins creating consumer queue lag)" },
                { followers: "50,000,000", cost: "50,000,000 ZADDs", effect: "~50 seconds (unacceptable linear write amplification)" },
              ]}
            />
            <p>Below 10K followers, which accounts for 99.9% of users, fan-out completes within acceptable worker queue latency. Above 10K followers accounts for ~0.1% of users but generates over 80% of potential write amplification.</p>
            <p>The threshold adapts to workload. During off-peak traffic, such as overnight, it can be raised to 50K followers to maximize precomputation. During peak live events, such as the Super Bowl or breaking news, it dynamically lowers to 5K followers to protect fan-out worker queues.</p>
            <p>If fan-out consumer lag grows during unexpected traffic surges, the Timeline Service detects timeline staleness and automatically falls back to fan-out on read across followees and celebrity caches to preserve freshness as much as possible until queues clear.</p>
          </section>

          <section>
            <h3>Dual-Write Mitigation: Cassandra CommitLog CDC vs Direct Dual-Write</h3>
            <p>The dual-write problem occurs when Tweet Service writes to the database and the write succeeds, then publishes to Kafka and a network timeout or broker failure occurs. The tweet exists in the database but is never fanned out to follower timelines, creating a Ghost Tweet.</p>
            <FlowList items={[
              { title: "Write the tweet.", children: <>Tweet Service writes the tweet record directly to the authoritative Cassandra table.</> },
              { title: "Commit durably.", children: <>Cassandra appends the mutation to its sequential on-disk CommitLog and returns write success.</> },
              { title: "Respond.", children: <>Tweet Service returns HTTP 201 Created immediately to the user.</> },
              { title: "Publish through CDC.", children: <>The Cassandra CDC connector tails the commit log on disk and publishes events to Kafka with connector-level at-least-once delivery, subject to connector health and commit-log retention.</> },
              { title: "Consume idempotently.", children: <>Downstream workers process events idempotently using natural ZADD idempotency and tweet_id deduplication.</> },
            ]} />
          </section>

          <section>
            <h3>Feed Pagination: Chronological Snowflake vs Opaque Ranking Cursors</h3>
            <h4>Chronological Feed Pagination (Latest Tweets)</h4>
            <p>This uses the 64-bit Snowflake tweet_id of the last item on the page as the cursor:</p>
            <CodeBlock language="http" code={`GET /api/v1/timeline/home?type=latest&cursor=1541815603606036400&limit=20`} />
            <p>For the home timeline, the next page resumes the Redis home-timeline sorted set below the cursor&apos;s timestamp/Snowflake boundary with <code>ZREVRANGEBYSCORE timeline:home:{"{user_id}"} (cursor_score -inf LIMIT 0 20</code>, merging with celebrity cache streams. For direct user profile timelines, the next page queries Cassandra partition rows where <code>tweet_id &lt; cursor</code>. Pagination is deterministic, stateless, and naturally immune to drift.</p>
            <h4>Algorithmically Ranked Feed Pagination (Home Feed)</h4>
            <p>Because ML ranking scores change dynamically as engagement accrues, simple offset or tweet ID pagination causes duplicate tweets or skipped content across pages. The solution is an opaque cursor encoding a ranking score watermark, generation timestamp, and seen item offsets:</p>
            <CodeBlock language="http" code={`GET /api/v1/timeline/home?type=ranked&cursor=eyJzY29yZSI6MTQ4LjIsImdlbl90cyI6MTcxMDMyMDAwMH0&limit=20`} />
            <p>The cursor carries ranking watermark and state to reduce duplicate or skipped items across pages without requiring heavy server-side session state. It is best-effort consistent under dynamic feature changes, while chronological pagination is naturally deterministic.</p>
          </section>
        </div>
      ),
    },
  ],
};
