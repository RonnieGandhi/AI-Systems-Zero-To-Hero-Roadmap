export const architectureAscii = `
┌───────────────────────────────────────────────────────────────────┐
│                         CLIENTS                                   │
│  Game Client / Web Dashboard / Mobile App                         │
└───────────────────────────┬───────────────────────────────────────┘
                            │
┌───────────────────────────▼───────────────────────────────────────┐
│                    API GATEWAY                                    │
│  Rate limiting, auth, request routing                             │
└───────────────────────────┬───────────────────────────────────────┘
                            │
┌───────────────────────────▼────────────────────────────────────────┐
│                 LEADERBOARD SERVICE                                │
│  ┌───────────────────┐  ┌──────────────────┐  ┌─────────────────┐  │
│  │  Score Writer     │  │  Rank Reader     │  │  History        │  │
│  │  - Validate score │  │  - Top K         │  │  Service        │  │
│  │  - Update Redis   │  │  - User rank     │  │  - Snapshot     │  │
│  │  - Publish event  │  │  - Around user   │  │    daily top-K  │  │
│  │    to Kafka       │  │  - Friends LB    │  │  - Store to PG  │  │
│  └────────┬──────────┘  └───────┬──────────┘  └─────────┬───────┘  │
│           │                     │                       │          │
└───────────│─────────────────────│───────────────────────│──────────┘
            │                     │                       │
   ┌────────▼─────────────────────▼────────┐    ┌─────────▼───────────┐
   │  Redis Cluster                        │    │  PostgreSQL         │
   │  (Primary Data Store)                 │    │  (Historical)       │
   │                                       │    │                     │
   │  Sorted Set per leaderboard:          │    │  - Daily snapshots  │
   │  ZADD lb:weekly:game1 {score} {uid}   │    │    of top 10K       │
   │  ZREVRANK lb:weekly:game1 {uid}       │    │  - Season archives  │
   │  ZREVRANGE lb:weekly:game1 0 99       │    │  - Player history   │
   │  ZINCRBY lb:weekly:game1 {delta} {uid}│    │                     │
   │                                       │    └─────────────────────┘
   │  All ops: O(log N), N = 10M           │
   │  Memory: ~1.5 GB per 10M-entry LB     │    ┌─────────────────────┐
   │  Total: 1000 LBs × 1.5 GB = 1.5 TB    │    │  Kafka              │
   │  (Redis Cluster across nodes)         │    │  - Score events     │
   │                                       │    │  - For analytics    │
   └───────────────────────────────────────┘    │  - Rebuild trigger  │
                                                └─────────────────────┘
`;
