export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────────────┐
│                                  API Layer                                   │
│  POST /follow    DELETE /follow    GET /followers    GET /following          │
│  GET /mutual-friends    GET /friend-suggestions                              │
└───────────────────────────────────────┬──────────────────────────────────────┘
                                        │
                                ┌───────▼───────┐
                                │ Social Graph  │
                                │ Service       │
                                └───────┬───────┘
                                        │
              ┌─────────────────────────┼─────────────────────────┐
              │                         │                         │
  ┌───────────▼──────────┐  ┌───────────▼──────────┐  ┌───────────▼──────────┐
  │ Cache Layer          │  │ Primary Store        │  │ Event Bus            │
  │ Redis, TAO-style     │  │ Cassandra, source    │  │ Kafka graph-events   │
  │ read-through         │  │ of truth for edges   │  │ 64 partitions        │
  │                      │  │                      │  │ key = source_id      │
  │ followers:{uid}      │  │ following            │  │ RF 3, min ISR 2      │
  │   = sorted set       │  │   PK follower_id,    │  │ retention 7 days     │
  │ following:{uid}      │  │      followee_id     │  │                      │
  │   = sorted set       │  │ followers            │  │ Consumers:           │
  │ follow_count:{uid}   │  │   PK ((followee_id,  │  │   notification       │
  │   = hash             │  │      bucket),        │  │   count-reconciler   │
  │                      │  │      follower_id)    │  │   suggestion-batch   │
  │ hit target > 99.8%   │  │ bucket = hash(       │  │   analytics          │
  │ reads ~1 ms or less  │  │   follower_id) % 100 │  │                      │
  └──────────────────────┘  └───────────┬──────────┘  └───────────┬──────────┘
                                        │                         │
┌───────────────────────────────────────▼─────────────────────────▼────────────┐
│ Offline Batch (Apache Spark, nightly run on a Cassandra graph snapshot)      │
│ Two-hop friend-of-friend traversals write the 2nd_degree:{uid} index         │
│ Celebrity mutual-friend counts are precomputed here, not computed live       │
│ suggestion-batch keeps the index fresh between runs, hot results are cached  │
└──────────────────────────────────────────────────────────────────────────────┘

  Write path: 1. Cassandra BATCH to following + followers   2. invalidate the cache for both user IDs
              3. publish to graph-events                    4. return 200 OK
  Read path:  cache first, Cassandra on a miss, then repopulate the cache (read-through)
`;
