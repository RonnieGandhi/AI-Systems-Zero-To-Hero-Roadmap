export const architectureAscii = `
┌───────────────────────────────────────────────────────────────────────────────────────────┐
│                                  CLIENT (Mobile App)                                      │
│                                                                                           │
│  ┌──────────────┐   ┌──────────────┐   ┌──────────────┐   ┌────────────────┐              │
│  │ Swipe Deck   │   │ Match UI     │   │ Chat         │   │ Profile Editor │              │
│  │ Prefetch     │   │ Match        │   │ WebSocket    │   │ Photos / bio   │              │
│  │ next 20      │   │ animation    │   │              │   │ preferences    │              │
│  └──────┬───────┘   └──────┬───────┘   └──────┬───────┘   └───────┬────────┘              │
└─────────┼──────────────────┼──────────────────┼───────────────────┼───────────────────────┘
          │                  │                  │                   │
          └──────────────────┴──────────────────┴───────────────────┘
                                      │
                                      ▼
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│                 API GATEWAY (Auth / Rate Limits / Routing)                               │
│                    Scale: 25M DAU / 2B swipes per day / 100K peak                        │
└───────────────────────────────┬──────────────────────────┬───────────────────────────────┘
                                │                          │
                  ┌─────────────┴─────────────┐     ┌──────┴────────────────┐
                  │                           │     │                       │
          ┌───────▼────────┐          ┌───────▼────────┐           ┌────────▼────────┐
          │ Discovery      │          │ Swipe + Match  │           │ Dedicated Chat  │
          │ Service        │          │ Service        │           │ Service         │
          │ Candidate      │          │ Swipe mutation │           │ out of scope    │
          │ generation     │          │ + match commit │           │ subsystem       │
          └────────┬───────┘          └────────┬───────┘           └─────────────────┘
                   │                           │
                   │                           ▼
                   │          ┌────────────────────────────────────────────────────────────┐
                   │          │                 MUTUAL MATCH PIPELINE                      │
                   │          │                                                            │
                   │          │  1. Revalidate both users: active, discoverable, eligible  │
                   │          │     and not blocked                                        │
                   │          │  2. Persist swipe idempotently in MySQL using              │
                   │          │     request_id + request_hash                              │
                   │          │  3. Use match_pair:{min_user_id:max_user_id}               │
                   │          │     in one Redis Cluster hash slot                         │
                   │          │  4. Redis Lua atomically records current right swipe       │
                   │          │     and checks reciprocal right swipe                      │
                   │          │  5. On mutual like, commit canonical match + UNIQUE        │
                   │          │     pair constraint + match_outbox in one transaction      │
                   │          │  6. Notification worker consumes the durable outbox        │
                   │          │     and deduplicates by event_id before APNs / FCM         │
                   │          │                                                            │
                   │          │  Recovery: rehydrate pair state from durable right-        │
                   │          │  swipe history after Redis loss. Reconciliation worker     │
                   │          │  repairs missed matches after Redis or process failure.    │
                   │          └───────────────────────────────┬────────────────────────────┘
                   │                                          │
                   │                                          ▼
                   │          ┌────────────────────────────────────────────────────────────┐
                   │          │                     DISCOVERY CORE                         │
                   │          │                                                            │
                   │          │  1. GEO: query the user's regional geohash cell plus       │
                   │          │     enough neighboring cells to cover the radius           │
                   │          │  2. MERGE: bounded GEOSEARCH results from all cells        │
                   │          │  3. FILTER: Bloom exclusion hint + bounded exact swipe     │
                   │          │     buckets, blocks, deletes, inactivity, preferences      │
                   │          │  4. EXACT GEO: Haversine distance on stored coords         │
                   │          │  5. RANK: illustrative Elo x activity recency, or ML       │
                   │          │     P(user swipes right | candidate) + other signals       │
                   │          │  6. PRIORITY: Super Likes first, while active Boosts use   │
                   │          │     bounded priority slots                                 │
                   │          │  7. DECK: select top 200, add controlled variety,          │
                   │          │     push IDs to Redis LIST deck:{user_id}                  │
                   │          │  8. SERVE: return next 20, where subsequent LPOP is O(1)   │
                   │          │  9. REFRESH: regenerate below 20 cards using a             │
                   │          │     per-user SET NX EX generation lease                    │
                   │          │                                                            │
                   │          │  Location change: remove old regional entry, add new       │
                   │          │  coordinates, invalidate the deck, update active           │
                   │          │  Boost indexing, and regenerate from the new region.       │
                   │          └───────────────────────────────┬────────────────────────────┘
                   │                                          │
                   └──────────────────────────┬───────────────┘
                                              │
                                              ▼
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│                                      DATA PLANE                                          │
│                                                                                          │
│  ┌───────────────────────────────────┐      ┌──────────────────────────────────────────┐ │
│  │ REDIS CLUSTER                     │      │ MYSQL / VITESS                           │ │
│  │                                   │      │                                          │ │
│  │ Regional geo indexes:             │      │ • users / preferences                    │ │
│  │  users:geo:{geohash_prefix}       │      │ • swipe_history                          │ │
│  │                                   │      │   durable idempotency + undo truth       │ │
│  │ Swipe exclusion:                  │      │ • matches                                │ │
│  │  swiped_bf:{uid}:{bucket}         │      │   normalized pair + UNIQUE constraint    │ │
│  │  swiped:{uid}:{bucket}            │      │ • per-user match lookup indexes          │ │
│  │  swiped_right:{uid}:{bucket}      │      │ • match_outbox                           │ │
│  │                                   │      │ • reports / account metadata             │ │
│  │ Match fast path:                  │      │                                          │ │
│  │  match_pair:{min:max}             │      │ User-owned data is partitioned by        │ │
│  │  HASH in one Cluster slot         │      │ user_id. Durable match state is the      │ │
│  │                                   │      │ canonical source of truth.               │ │
│  │ Discovery state:                  │      └──────────────────────┬───────────────────┘ │
│  │  deck:{uid} LIST                  │                             │                     │
│  │  super_likes:{target} ZSET        │                             │ match_outbox        │
│  │  boosted_users:{geo} ZSET         │                             ▼                     │
│  │  deck_gen:{uid} SET NX EX         │      ┌──────────────────────────────────────────┐ │
│  └───────────────────────────────────┘      │ ASYNC / RECOVERY SERVICES                │ │
│                                             │                                          │ │
│  ┌────────────────────────────────────┐     │ • Notification worker → APNs / FCM       │ │
│  │ S3 + CDN                           │     │ • Reconciliation worker → replay         │ │
│  │                                    │     │   durable right swipes after cache loss  │ │
│  │ • Profile photos                   │     │ • Account deletion → invalidate decks,   │ │
│  │ • Object storage                   │     │   revoke transient state, purge media    │ │
│  │ • CDN edge delivery                │     └──────────────────────────────────────────┘ │
│  │ • Large photo bytes bypass app     │                                                  │
│  └────────────────────────────────────┘                                                  │
└──────────────────────────────────────────────────────────────────────────────────────────┘
`;
