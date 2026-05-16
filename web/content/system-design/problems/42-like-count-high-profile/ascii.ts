export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────┐
│                          Client Layer                              │
│  User taps ♥ → optimistic UI update (instant) → send to server     │
└───────────────────────────────┬────────────────────────────────────┘
                                │
                         ┌──────▼──────┐
                         │ API Gateway │
                         │ Rate limit: │
                         │ 10 likes/sec│
                         │ per user    │
                         └──────┬──────┘
                                │
┌───────────────────────────────▼──────────────────────────────────────┐
│                         Like Service                                 │
│  (Stateless, horizontally scaled)                                    │
│                                                                      │
│  POST /like:                                                         │
│  1. Validate: user exists, post exists                               │
│  2. Dedup check (Redis): SISMEMBER liked:{post_id} {user_id}         │
│     → If already liked → return current count (idempotent)           │
│  3. For NORMAL posts (< 10K likes):                                  │
│     → Direct DB write + Redis INCR                                   │
│  4. For HOT posts (celebrity, trending):                             │
│     → Buffer in Redis only → async batch write to DB                 │
│  5. Publish event to Kafka: {user_id, post_id, action: "like"}       │
│  6. Return updated count                                             │
└──────┬────────────────────────┬──────────────────────────────────────┘
       │                        │
  ┌────▼──────────┐      ┌──────▼──────┐
  │    Redis      │      │   Kafka     │
  │   Cluster     │      │ (like-events│
  │               │      │  topic)     │
  │ Data:         │      └──────┬──────┘
  │ ┌───────────┐ │             │
  │ │like_count:│ │      ┌──────▼────────────────────────┐
  │ │{post_id}  │ │      │  Like Event Consumers         │
  │ │= integer  │ │      │                               │
  │ ├───────────┤ │      │  Consumer 1: DB Writer        │
  │ │liked:     │ │      │  → Batch INSERT into          │
  │ │{post_id}  │ │      │    Cassandra every 5 seconds  │
  │ │= SET of   │ │      │                               │
  │ │ user_ids  │ │      │  Consumer 2: Count Syncer     │
  │ │(or Bloom) │ │      │  → Periodic reconcile Redis   │
  │ ├───────────┤ │      │    count with Cassandra count │
  │ │hot_posts  │ │      │                               │
  │ │= SET of   │ │      │  Consumer 3: Notification     │
  │ │ post_ids  │ │      │  → Batch: "Alice and 1,523    │
  │ │ currently │ │      │    others liked your post"    │
  │ │ viral     │ │      │                               │
  │ └───────────┘ │      │  Consumer 4: Analytics        │
  └───────────────┘      │  → ClickHouse for reporting   │
       │                 └───────────────────────────────┘
       │
  ┌────▼──────────┐
  │  Cassandra    │  ← Source of truth for individual likes
  │               │
  │  likes_by_post│  ← "Who liked post X?"
  │  likes_by_user│  ← "What did user Y like?"
  │  like_counts  │  ← Materialized count per post
  └───────────────┘
`;
