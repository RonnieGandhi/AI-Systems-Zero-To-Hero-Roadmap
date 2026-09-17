export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                           CLIENT LAYER                                           │
│                                                                                                  │
│  ┌────────────────────┐  ┌────────────────────┐  ┌────────────────────┐  ┌────────────────────┐  │
│  │ Viewer 1           │  │ Viewer 2           │  │ Viewer N           │  │ Viewer N+1         │  │
│  │                    │  │                    │  │                    │  │                    │  │
│  │ HTTP POST react    │  │ HTTP POST react    │  │ HTTP POST react    │  │ HTTP POST react    │  │
│  │ WS receive frames  │  │ WS receive frames  │  │ WS receive frames  │  │ WS receive frames  │  │
│  └─────────┬──────────┘  └─────────┬──────────┘  └─────────┬──────────┘  └─────────┬──────────┘  │
│            └───────────────────────┴───────────┬───────────┴───────────────────────┘             │
│                                                │                                                 │
│  Clients use the frame total for the displayed count, sample ~5 emojis from the                  │
│  delta, discard duplicate window_seq, and refetch a snapshot after a gap.                        │
└────────────────────────────────────────────────┼─────────────────────────────────────────────────┘
                                                 ▼
    ┌──────────────────────────────────────────────────────────────────────────────────────────┐
    │                              API GATEWAY / L7 LOAD BALANCER                              │
    │                                                                                          │
    │ • JWT authentication                                                                     │
    │ • Per user / device / IP token-bucket rate limits, bot and abuse checks                  │
    │ • HTTP mutations and GET /counts → Reaction Service                                      │
    │ • WebSocket connects → deterministic gateway shard set (pool shown at the bottom)        │
    └────────────────────────────────────────────┬─────────────────────────────────────────────┘
                                                 │ HTTP mutation / GET counts
                                                 ▼
    ┌──────────────────────────────────────────────────────────────────────────────────────────┐
    │                            REACTION SERVICE  (stateless pool)                            │
    │                                                                                          │
    │ 1. Validate mutation fields, action_id format, and monotonic action_seq                  │
    │ 2. Optional in-process batching (~100 ms) to cut downstream command volume               │
    │ 3. GET /counts reads the Redis serving shards and sums the N shards                      │
    │ 4. Publish the accepted mutation to Kafka                                                │
    │ 5. ACK once Kafka accepts   (p99 < 50 ms)                                                │
    │                                                                                          │
    │ No Redis + Kafka dual write on the synchronous mutation path. Returned counts are        │
    │ the latest serving snapshot and may not yet include this accepted action.                │
    └────────────────────────────────────────────┬─────────────────────────────────────────────┘
                                                 ▼
    ┌──────────────────────────────────────────────────────────────────────────────────────────┐
    │                                          KAFKA                                           │
    │                                                                                          │
    │ topic: reactions  •  128 partitions  •  RF=3, min.insync.replicas=2  •  24h retention    │
    │ producer: enable.idempotence=true, acks=all        peak: 1M events/s, ~50 MB/s           │
    │                                                                                          │
    │ Normal streams:  partition key = content_id                                              │
    │ Hot streams:     content_id + hash(user_id) % N — spreads one content item across        │
    │                  partitions while preserving per-user ordering                           │
    │ N is fixed for the stream generation, so migration uses a versioned routing mapping.     │
    │ DLQ: reactions-dlq after 3 failures, then alert and replay.                              │
    └──────────────────────┬───────────────────────────────────┬────────────────────────┬──────┘
                           │                                   │                        │
                           ▼                                   ▼                        ▼
    ┌────────────────────────────────────────────┐  ┌──────────────────────┐  ┌────────────────────┐
    │             SHARD AGGREGATORS              │  │      DB WRITER       │  │     ANALYTICS      │
    │                                            │  │                      │  │                    │
    │ • Consume Kafka shards for one content id  │  │ • 5 s flush cadence  │  │ • Sink to          │
    │ • Replay-safe: skip applied action_id,     │  │ • Bounded batches    │  │   ClickHouse       │
    │   ignore stale action_seq                  │  │ • Apply only a newer │  │ • Historical       │
    │ • One Redis Lua per event: state and       │  │   action_seq         │  │   reporting        │
    │   counter delta change atomically          │  │ • Absolute snapshot  │  └────────────────────┘
    │ • Form 500 ms partial deltas per shard     │  │   + snapshot_seq     │                        
    │                                            │  │ • Lag SLO < 10 s     │                        
    │ Outputs:  A. Redis state + counters        │  └──────────┬───────────┘                        
    │           B. partial deltas → merger       │             │
    └───────┬─────────────────────┬──────────────┘             │
            │                     │ Redis state + counters     │
 ┌──────────┘                     │                            │
 │                                ▼                            ▼
 │  ┌────────────────────────────────────────────┐  ┌────────────────────────────────────────────┐
 │  │   REDIS CLUSTER  (serving, not durable)    │  │     CASSANDRA  (durable current state)     │
 │  │                                            │  │                                            │
 │  │ reaction_state:{cid:shard}                 │  │ user_reactions                             │
 │  │   user_id → {type, action_seq, action_id}  │  │   PK ((content_id, shard_id), user_id)     │
 │  │ reaction_count:{cid:shard}                 │  │   type, action_id, action_seq, updated_at  │
 │  │   per-type counters + total                │  │   shard_id = hash(user_id) % N             │
 │  │ reacted:{cid:shard} — optional Bloom,      │  │   N=1 normal, N=128 mega stream            │
 │  │   ~15 bits/elem (~93 MB / 50M), TTL 24h    │  │                                            │
 │  │                                            │  │ reaction_counts                            │
 │  │ • Bloom is advisory: a hit must be checked │  │   absolute snapshot + snapshot_seq guard   │
 │  │   against exact Redis or Cassandra         │  │   rebuildable from user_reactions          │
 │  │ • Hot streams use N serving shards, so     │  │                                            │
 │  │   reads sum the relevant shards            │  │ Stale action_seq cannot overwrite newer.   │
 │  │ • Rebuildable from Cassandra + Kafka       │  │                                            │
 │  │ • Serves GET /counts + gap recovery        │  └────────────────────────────────────────────┘
 │  └────────────────────────────────────────────┘
 │ partial deltas
 └───────────────────────────────────────────────┐
                                                 ▼
    ┌──────────────────────────────────────────────────────────────────────────────────────────┐
    │                                  CONTENT WINDOW MERGER                                   │
    │                                                                                          │
    │ • Receives shard partial deltas directly from the aggregators                            │
    │ • Merges partials by content_id — a handful per window, not 1M events/s                  │
    │ • 500 ms logical tumbling window                                                         │
    │ • Emits one delta frame per content_id with a monotonically increasing window_seq        │
    └────────────────────────────────────────────┬─────────────────────────────────────────────┘
                                                 ▼
    ┌──────────────────────────────────────────────────────────────────────────────────────────┐
    │                                      REDIS PUB/SUB                                       │
    │                                                                                          │
    │ Channel: reactions:{content_id}                                                          │
    │ • Best-effort live transport only: not authoritative and not durable                     │
    │ • Carries the 500 ms frame {window_seq, deltas:{heart:+342, laugh:+89}, total}           │
    └────────────────────────────────────────────┬─────────────────────────────────────────────┘
                                                 ▼
    ┌──────────────────────────────────────────────────────────────────────────────────────────┐
    │                                  WEBSOCKET GATEWAY POOL                                  │
    │                                                                                          │
    │ • ~100K connections per gateway, with ~100 instances for 10M concurrent viewers          │
    │ • Viewers of one stream spread across a deterministic shard set:                         │
    │   hash(content_id, viewer_id) — never all viewers on one gateway                         │
    │ • Every gateway serving the stream subscribes to reactions:{content_id}                  │
    │ • Pushes each 500 ms frame to its local viewers only                                     │
    │ • Tracks window_seq, fetching a fresh Redis count snapshot on a detected gap             │
    └────────────────────────────────────────────┬─────────────────────────────────────────────┘
                                                 │ broadcast freshness < 1 s end to end
                                                 ▼
                  ┌────────────────────────────────────────────────────────────┐
                  │                          VIEWERS                           │
                  │ Back to the client layer on existing connections           │
                  └────────────────────────────────────────────────────────────┘

PATHS
────────────────────────────────────────────────────────────────────────────────────────────────────
Mutation:  HTTP → API gateway → Reaction Service → Kafka → shard aggregator → Redis atomic
           state + partial delta → window merger → Pub/Sub → gateway → viewers
Read:      GET /counts → API gateway → Reaction Service → Redis serving shards → SUM N shards
Durable:   Kafka → DB writer → Cassandra current state + rebuildable snapshot
Analytics: Kafka → ClickHouse

HOT STREAM PROMOTION
────────────────────────────────────────────────────────────────────────────────────────────────────
Above ~100K reactions/s on one Redis shard or Kafka partition, promote the stream to sharded
Redis counters and a multi-partition Kafka key. Batching alone still targets one shard.

RECOVERY
────────────────────────────────────────────────────────────────────────────────────────────────────
Kafka replay plus action_id / action_seq checks make the Redis transitions safe under
at-least-once delivery. Redis loss is rebuilt from Cassandra and retained Kafka events.
Clients recover a missed frame from a count snapshot, never from Pub/Sub replay.

CAPACITY ANCHORS
────────────────────────────────────────────────────────────────────────────────────────────────────
1M reactions/s peak, ~50K/s average  •  50 B payload → ~50 MB/s ingest
10K active events x ~100K reactions  →  ~1B reactions/day ≈ 50 GB/day before replication
`;