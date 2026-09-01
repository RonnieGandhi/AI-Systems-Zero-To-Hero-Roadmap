export const architectureAscii = `
┌──────────────┐
│    Client    │
│ (Web/Mobile) │
└──────┬───────┘
       │
┌──────▼───────┐
│ API Gateway  │  ← Auth (JWT), rate limit, routing
└──────┬───────┘
       │
       ├─────────────────────────────────────────────────────┐
       │ WRITE PATH (post tweet)              READ PATH      │
       │                                      (get timeline) │
┌──────▼──────┐                         ┌────────────────────▼──┐
│ Tweet       │                         │  Timeline Service     │
│ Service     │                         │                       │
│             │                         │  1. Fetch pre-computed│
│ • Validate  │                         │     feed from Redis   │
│   (280 char,│                         │     (fan-out-on-write)│
│   content   │                         │  2. Fetch celebrity   │
│   mod)      │                         │     tweets on-the-fly │
│ • Store in  │                         │     (fan-out-on-read) │
│   Cassandra │                         │  3. Deduplicate +     │
│ • CDC →     │                         │     ML rank candidates│
│   Kafka     │                         │  4. Hydrate top-20 IDs│
│   (async)   │                         │     with full objects │
│ • Media → S3│                         │                       │
└──────┬──────┘                         └──────┬────────┬───────┘
       │                                       │        │
┌──────▼──────┐                          ┌─────▼───┐    │
│    Kafka    │                          │  Redis  │    │
│(tweet-events│                          │(Timeline│    │
│ topic)      │                          │ Cache   │    │
└──────┬──────┘                          │ ZSET per│    │
       │                                 │ user)   │    │
       │ (Shared Event Backbone)         └─────────┘    │
       ├─────────────────────────────────────────┐      │
       │ (Consumer Group 1: Fan-Out)             │      │
┌──────▼───────┐            ┌─────────────┐      │┌─────▼──────┐
│ Fan-Out      │            │Social Graph │      ││ ML Ranking │
│ Service      │            │Service      │      ││ Service    │
│              │            │             │      ││            │
│ For each     │◄──────────►│ Redis:      │      ││ Score =    │
│ tweet:       │ get        │ followers:  │      ││ recency +  │
│              │ followers  │ {uid} → SET │      ││ engagement+│
│ If < 10K:    │            │             │      ││ affinity + │
│  → ZADD to   │            │ MySQL:      │      ││ content    │
│    each      │            │ durable     │      ││ relevance  │
│    follower's│            │ follow      │      │└────────────┘
│    Redis feed│            │ graph       │      │
│              │            └─────────────┘      │
│ If ≥ 10K:    │                                 │
│  → skip      │                                 │
│  (celebrity, │                                 │
│   pull on    │                                 │
│   read)      │                                 │
└──────┬───────┘                                 │
       │                                         │
       │ (writes ZSETs to Redis)                 │
       │                                         │
       │     ┌───────────────────────────────────▼─────────────┐
       │     │     INDEPENDENT ASYNC CONSUMERS (Kafka)         │
       │     │                                                 │
       │     │  ┌──────────────┐  ┌──────────────┐             │
       │     │  │ Search       │  │ Trending     │             │
       │     │  │ Indexer      │  │ Service      │             │
       │     │  │              │  │              │             │
       │     │  │ → Elastic    │  │ Flink:       │             │
       │     │  │   Search     │  │ • Extract    │             │
       │     │  │ (full-text,  │  │   hashtags   │             │
       │     │  │  hashtags,   │  │ • 5-min      │             │
       │     │  │  mentions)   │  │   sliding    │             │
       │     │  │              │  │   window     │             │
       │     │  │              │  │ • Velocity   │             │
       │     │  │              │  │   scoring    │             │
       │     │  │              │  │ • Top-K →    │             │
       │     │  │              │  │   Redis      │             │
       │     │  └──────────────┘  └──────────────┘             │
       │     │                                                 │
       │     │  ┌────────────────┐  ┌──────────────┐           │
       │     │  │ Notification   │  │ Analytics    │           │
       │     │  │ Service        │  │ Pipeline     │           │
       │     │  │                │  │              │           │
       │     │  │ • "@mention"   │  │ Flink →      │           │
       │     │  │   push notif   │  │ ClickHouse   │           │
       │     │  │ • "X liked"    │  │              │           │
       │     │  │ • "X retweeted"│  │ Engagement   │           │
       │     │  │ • APNs/FCM     │  │ metrics,     │           │
       │     │  │                │  │ creator dash │           │
       │     │  └────────────────┘  └──────────────┘           │
       │     └─────────────────────┬───────────────────────────┘
       │                           │
┌──────▼───────────────────────────▼──────────────────────────────┐
│                       DATA LAYER                                │
│                                                                 │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────┐   │
│  │ MySQL DB     │  │    Redis     │  │   Cassandra          │   │
│  │              │  │              │  │   (Durable Store)    │   │
│  │ • Users      │  │ • Home & List│  │                      │   │
│  │ • Follows    │  │   timelines  │  │ PK: user_id          │   │
│  │ • Lists      │  │   (ZSET)     │  │ CK: tweet_id (desc)  │   │
│  │              │  │ • Follower   │  │                      │   │
│  │ Relational   │  │   SETs       │  │ Durable store &      │   │
│  │ metadata     │  │ • Celebrity  │  │ User profile timeline│   │
│  │ storage      │  │   tweet cache│  │                      │   │
│  │              │  │ • Trends ZSET│  │ CommitLog CDC → Kafka│   │
│  └──────────────┘  └──────────────┘  └──────────────────────┘   │
│  ┌──────────────┐  ┌──────────────┐                             │
│  │ S3 + CDN     │  │ Elasticsearch│                             │
│  │ (tweet media)│  │ (tweet search│                             │
│  │              │  │  index)      │                             │
│  │              │  │              │                             │
│  └──────────────┘  └──────────────┘                             │
└─────────────────────────────────────────────────────────────────┘
`;
