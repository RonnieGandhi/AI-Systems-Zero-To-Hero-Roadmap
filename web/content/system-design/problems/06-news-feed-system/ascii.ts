export const architectureAscii = `
┌──────────────┐
│    Client    │
│ (App/Web)    │
└──────┬───────┘
       │
┌──────▼───────┐
│ API Gateway  │  ← Auth, rate limit, routing
└──────┬───────┘
       │
       ├──────────────────────────────────────────────────────┐
       │ WRITE PATH (create post)               READ PATH     │
       │                                        (get feed)    │
┌──────▼───────┐                          ┌───────────────────▼──┐
│  Post Service│                          │   Feed Service       │
│              │                          │                      │
│ • Validate   │                          │  1. Fetch from Redis │
│ • Store post │                          │     (pre-computed)   │
│ • Upload     │                          │  2. Fetch celebrity  │
│   media → S3 │                          │     posts (on-read)  │ 
│ • Publish    │                          │  3. Merge + Rank     │
│   event      │                          │  4. Hydrate post     │
│              │                          │     objects          │
└──────┬───────┘                          └──────┬──────┬────────┘
       │                                         │      │
┌──────▼───────┐                          ┌──────▼──┐   │
│  Post DB     │                          │  Feed   │   │
│  (MySQL      │                          │  Cache  │   │
│   sharded    │                          │ (Redis) │   │
│   by user_id)│                          │ Sorted  │   │
└──────┬───────┘                          │ Sets per│   │
       │                                  │ user    │   │
┌──────▼───────┐                          └─────────┘   │
│    Kafka     │                                        │
│ (new-posts)  │                          ┌─────────────▼──────┐
└──────┬───────┘                          │ Ranking Service    │
       │                                  │ (ML model)         │
┌──────▼───────────────────┐              │                    │
│  Fan-Out Service         │              │ Score = α x recency│
│                          │              │  + β x engagement  │
│  For each post:          │              │  + γ x affinity    │
│  1. Query Social Graph   │              │  + δ x content     │
│     for follower list    │              │                    │
│  2. If followers < 10K:  │              │ Re-rank top 500    │
│     → ZADD to each       │              │ → return top 20    │
│       follower's Redis   │              └────────────────────┘
│       feed (fan-out on   │
│       write)             │
│  3. If followers ≥ 10K:  │
│     → Skip (celebrity).  │
│       Feed Service does  │
│       fan-out on read    │
│       at query time      │
└──────┬───────────────────┘
       │
┌──────▼───────┐
│ Social Graph │  ← followers:{user_id} → SET of follower_ids
│ Service      │  ← MySQL (durable) + Redis (fast lookups)
└──────────────┘
`;
