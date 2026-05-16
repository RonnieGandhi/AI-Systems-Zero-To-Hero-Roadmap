export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────┐
│                          Client (Mobile App)                       │
│                                                                    │
│  ┌────────────┐  ┌────────────┐  ┌────────────┐  ┌──────────────┐  │
│  │ Swipe Deck │  │ Match      │  │ Chat       │  │ Profile      │  │
│  │ (cards UI) │  │ Animation  │  │ (WebSocket)│  │ Editor       │  │
│  │            │  │ "It's a    │  │            │  │              │  │
│  │ Pre-fetch  │  │  Match!"   │  │            │  │              │  │
│  │ next 20    │  │            │  │            │  │              │  │
│  └─────┬──────┘  └────────────┘  └─────┬──────┘  └──────┬───────┘  │
└────────┼───────────────────────────────┼────────────────┼──────────┘
         │                               │                │
         ▼                               ▼                ▼
┌──────────────────────────────────────────────────────────────────────┐
│                         API Gateway                                  │
└──────┬────────────────┬───────────────┬──────────────────────────────┘
       │                │               │
┌──────▼──────┐  ┌──────▼──────┐  ┌─────▼──────┐
│ Discovery   │  │ Match       │  │ Chat       │
│ Service     │  │ Service     │  │ Service    │
└──────┬──────┘  └──────┬──────┘  └────────────┘
       │                │
       │         ┌──────▼──────────────────────────────────────┐
       │         │        Match Detection Engine               │
       │         │                                             │
       │         │  On swipe-right from User A on User B:      │
       │         │                                             │
       │         │  1. Record: SADD swiped_right:{A} {B}       │
       │         │  2. Check: SISMEMBER swiped_right:{B} {A}   │
       │         │     → If B already swiped right on A:       │
       │         │       → MATCH ♥ ! Insert into matches table |
       │         │       → Notify both A and B                 │
       │         │       → Enable chat between A and B         │
       │         │     → If not: no match (yet)                │
       │         │                                             │
       │         │  Race condition protection:                 │
       │         │  Use Redis transaction (MULTI/EXEC)         │
       │         │  or Lua script for atomic check+set         │
       │         └─────────────────────────────────────────────┘
       │
┌──────▼──────────────────────────────────────────────────────────────┐
│                    Discovery Service (The Core)                     │
│                                                                     │
│  Input: User A requests next 20 profiles                            │
│                                                                     │
│  Pipeline:                                                          │
│  1. GEO QUERY: Find users within A's distance preference            │
│     → Geohash/H3 index on user locations                            │
│     → Redis GeoSet: GEORADIUS users:{geohash_prefix} lat lng 50 km  │
│     → Returns ~10K candidate user_ids                               │
│                                                                     │
│  2. FILTER: Remove incompatible profiles                            │
│     → Age range mismatch                                            │
│     → Gender preference mismatch                                    │
│     → Already swiped (Redis SET: swiped:{A})                        │
│     → Blocked users                                                 │
│     → Inactive users (last active > 7 days)                         │
│     → ~2K candidates remain                                         │
│                                                                     │
│  3. RANK: Score remaining candidates                                │
│     → Elo/Desirability score (based on swipe-right rate received)   │
│     → Profile completeness (more photos = higher rank)              │
│     → Activity recency (recently active = higher rank)              │
│     → Mutual interest signals (shared interests/music)              │
│     → Boost status (paid boost = temporary rank increase)           │
│     → ML model: P(A swipes right on B)                              │
│                                                                     │
│  4. SELECT: Take top 200, shuffle slightly for variety              │
│     → Cache in Redis: deck:{A} = [user_ids]                         │
│     → Return first 20 to client                                     │
│                                                                     │
│  5. SUBSEQUENT REQUESTS: Pop next 20 from cached deck               │
│     → When deck empty → regenerate (step 1-4)                       │
└─────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────┐
│                      Storage Architecture                           │
│                                                                     │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐               │
│  │   MySQL      │  │   Redis      │  │   S3 + CDN   │               │
│  │  (Vitess)    │  │   Cluster    │  │              │               │
│  │              │  │              │  │  Profile     │               │
│  │  users       │  │  Location    │  │  photos      │               │
│  │  matches     │  │  GeoSet      │  │              │               │
│  │  preferences │  │  swiped:{uid}│  │              │               │
│  │  reports     │  │  deck:{uid}  │  │              │               │
│  │              │  │  swiped_right│  │              │               │
│  │  Sharded by  │  │  :{uid} SET  │  │              │               │
│  │  user_id     │  │              │  │              │               │
│  └──────────────┘  └──────────────┘  └──────────────┘               │
└─────────────────────────────────────────────────────────────────────┘
`;
