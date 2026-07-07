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
│   MySQL     │                         │  3. Merge + Rank via  │
│ • Media →   │                         │     ML scoring        │
│   S3 + CDN  │                         │  4. Hydrate tweet IDs │
│ • Publish   │                         │     with full objects │
│   event     │                         └──────┬────────┬───────┘
└──────┬──────┘                                │        │
       │                                 ┌─────▼───┐    │
┌──────▼──────┐                          │  Redis  │    │
│    Kafka    │                          │(Timeline│    │
│(tweet-events│                          │ Cache   │    │
│ topic)      │                          │ ZSET per│    │
└──────┬──────┘                          │ user)   │    │
       │                                 └─────────┘    │
       ├───────────────────────────┐                    │
       │                           │              ┌─────▼──────┐
┌──────▼───────┐            ┌──────▼──────┐       │ ML Ranking │
│ Fan-Out      │            │ Social Graph│       │ Service    │
│ Service      │            │ Service     │       │            │
│              │            │             │       │ Score =    │
│ For each     │◄──────────►│ Redis:      │       │ recency +  │
│ tweet:       │ get        │ followers:  │       │ engagement+│
│              │ followers  │ {uid} → SET │       │ affinity + │
│ If < 10K:    │            │             │       │ content    │
│  → ZADD to   │            │ MySQL:      │       │ relevance  │
│    each      │            │ durable     │       └────────────┘
│    follower's│            │ follow      │
│    Redis feed│            │ graph       │
│              │            └─────────────┘
│ If ≥ 10K:    │
│  → skip      │
│  (celebrity, │
│   pull on    │
│   read)      │
└──────┬───────┘
       │
       │     ┌─────────────────────────────────────────────────┐
       │     │           ASYNC CONSUMERS (Kafka)               │
       │     │                                                 │
       ├────►│  ┌──────────────┐  ┌──────────────┐             │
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
       │     └─────────────────────────────────────────────────┘
       │
┌──────▼──────────────────────────────────────────────────────────┐
│                       DATA LAYER                                │
│                                                                 │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────┐   │
│  │ MySQL /      │  │    Redis     │  │   Cassandra          │   │
│  │ PostgreSQL   │  │              │  │   (User Timelines)   │   │
│  │              │  │ • Home       │  │                      │   │
│  │ • Tweets     │  │   timeline   │  │ PK: user_id          │   │
│  │ • Users      │  │   per user   │  │ CK: tweet_id (desc)  │   │
│  │ • Follows    │  │   (ZSET)     │  │                      │   │
│  │              │  │ • Follower   │  │ For user profile     │   │
│  │ Sharded by   │  │   SETs       │  │ "show me my tweets"  │   │
│  │ user_id      │  │ • Trending   │  │                      │   │
│  │              │  │   (ZSET)     │  │                      │   │
│  └──────────────┘  └──────────────┘  └──────────────────────┘   │
│  ┌──────────────┐  ┌──────────────┐                             │
│  │ S3 + CDN     │  │ Elasticsearch│                             │
│  │ (tweet media)│  │ (tweet search│                             │
│  │              │  │  index)      │                             │
│  └──────────────┘  └──────────────┘                             │
└─────────────────────────────────────────────────────────────────┘
`;
