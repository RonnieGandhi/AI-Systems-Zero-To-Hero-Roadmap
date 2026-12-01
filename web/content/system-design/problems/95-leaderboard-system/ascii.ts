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
│  │  - Publish event  │  │  - Around user   │  │    top 10K      │  │
│  │    to Kafka       │  │  - Friends LB    │  │  - Store to PG  │  │
│  └────────┬──────────┘  └───────┬──────────┘  └─────────┬───────┘  │
│           │                     │                       │          │
└───────────│─────────────────────│───────────────────────│──────────┘
            │                     │                       │
   ┌────────▼─────────────────────▼────────┐    ┌─────────▼───────────┐
   │  Redis Cluster                        │    │  PostgreSQL         │
   │  (Primary Data Store)                 │    │  (Historical)       │
   │                                       │    │                     │
   │  Sorted Set per board and period:     │    │  - Top 10K snapshot │
   │  {key} = lb:weekly:game1:2026-W12     │    │    at each rotation │
   │  Bucket from current_lb_week pointer  │    │  - Season archives  │
   │                                       │    │  - Player history   │
   │  ZADD {key} {score} {uid}             │    │                     │
   │  ZREVRANK {key} {uid}                 │    └─────────────────────┘
   │  ZREVRANGE {key} 0 99                 │
   │  ZINCRBY {key} {delta} {uid}          │    ┌─────────────────────┐
   │                                       │    │  Kafka              │
   │  score = raw x 10^10 + tiebreak       │    │  - score-events     │
   │  All ops: O(log N), N = 10M           │    │  - 64 partitions    │
   │  Memory: ~1.5 GB per 10M-entry LB     │    │  - 7 day retention  │
   │  Total: ~1,000 LBs x 1.5 GB = ~1.5 TB │    │  - Analytics, audit │
   │  16 masters x ~94 GB, each with a     │    │  - Rebuild source   │
   │  replica (Redis Cluster)              │    └─────────────────────┘
   │                                       │
   └───────────────────────────────────────┘
`;
