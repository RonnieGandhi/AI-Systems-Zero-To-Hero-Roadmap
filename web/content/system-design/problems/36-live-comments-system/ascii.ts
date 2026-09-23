export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                         CLIENTS · 10M CONCURRENT VIEWERS / ONE HOT STREAM                                  │
│                                                                                                            │
│  ┌──────────────────────────────────────────────────────────────────────────────────────────────────────┐  │
│  │ WebSocket clients                                                                                    │  │
│  │ • Persistent WS for comment submit + sampled live delivery                                           │  │
│  │ • last_seen_comment_id for reconnect and gap replay                                                  │  │
│  │ • REST history with opaque cursor when the Redis serving buffer is insufficient                      │  │
│  │   → Historical REST / Gap API → Cassandra                                                            │  │
│  └───────────────────────────────────────────────┬──────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────┼─────────────────────────────────────────────────────────┘
                                                   │ WebSocket
                                                   ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                              REGIONAL WEBSOCKET GATEWAY FLEET                                            │
│                                                                                                          │
│  100 node connection baseline for one 10M-viewer stream, with regional pools sized by local viewer count │
│                                                                                                          │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐                         ┌────────────────────────┐ │
│  │ Gateway 1    │  │ Gateway 2    │  │ Gateway 3    │   ...                   │ Gateway N              │ │
│  │ ~100K conns  │  │ ~100K conns  │  │ ~100K conns  │                         │ ~100K conns/node       │ │
│  │ local socket │  │ local socket │  │ local socket │                         │ • Auth + stream ACL    │ │
│  │ fan-out      │  │ fan-out      │  │ fan-out      │                         │ • reconnect / replay   │ │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘                         │ • ~5M socket writes/s  │ │
│         └─────────────────┴─────────────────┴─────────────────────────────────┤ • ~1 GB/s (~8 Gbps)    │ │
│                                                                               └────────────┬───────────┘ │
└────────────────────────────────────────────────────────────────────────────────────────────┼─────────────┘
                                                                                             │ comment submit
                                                                                             ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                      COMMENT SERVICE                                                     │
│                                                                                                          │
│  • WebSocket/session auth + stream authorization                                                         │
│  • Validate UTF-8 body ≤ 200 bytes                                                                       │
│  • client_message_id idempotency + durable retry identity                                                │
│  • 64-bit Snowflake comment_id for approximate creation-time ordering                                    │
│  • O(1) hard-ban / shadow-ban checks + atomic per-user rate limiting                                     │
│  • Fast dictionary / regex profanity filter < 1ms                                                        │
│  • Clean comments enter sampler and Kafka paths independently                                            │
│  • comment_ack returned after Kafka confirms event admission → client                                    │
└───────────────────────────────┬───────────────────────────────────────┬──────────────────────────────────┘
                                │ clean comments                        │ accepted comments after fast filter
                                ▼                                       │ up to 100K/sec hot stream
                      ┌──────────────────────────┐                      ▼
                      │    COMMENT SAMPLER       │           ┌─────────────────────────────────┐
                      │ • 500ms micro-window     │           │              KAFKA              │
                      │ • Uniform sample         │           │ live-comments topic             │
                      │   ≈ 50 comments/sec      │           │ • 128 partitions                │
                      │ • Priority bypass        │           │ • key: stream_id                │
                      │   host / co-host         │           │   or + shard_id for hot stream  │
                      │   moderators             │           │ • RF=3, min ISR=2               │
                      │   pinned / verified      │           │ • idempotent producer           │
                      └────────────┬─────────────┘           │ • 90d retention                 │
                                   │ sampled + priority      └─────────────────┬───────────────┘
                                   │ 50 to 100 msgs/sec                        │
                                   ▼                                           │
                      ┌──────────────────────────┐                             │
                      │ REGIONAL REDIS HUB(S)    │                             │
                      │ • Pub/Sub channel        │                             │
                      │   stream:{stream_id}:    │                             │
                      │   comments               │                             │
                      │ • sampled + priority     │                             │
                      │ • recent_comments LIST   │                             │
                      │   cap 100, 24h TTL       │                             │
                      │ • comment_dedupe         │                             │
                      │ • banned / shadow-ban    │                             │
                      │ • moderation tombstones  │                             │
                      │ • serving state only     │                             │
                      └────────────┬─────────────┘                             │
                                   │                                           │
                                   │ subscribe / live delivery                 │
                                   └──────────────────────────────► Gateway fleet
                                                                               │
                                                                               │ local socket fan-out
                                                                               ▼
                                                                            10M viewers

┌────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                   KAFKA CONSUMER GROUPS                                                │
│                                                                                                        │
│  ┌───────────────────────┐   ┌───────────────────────┐   ┌──────────────────────┐   ┌────────────────┐ │
│  │ Cassandra Writer      │   │ Moderation ML         │   │ Analytics Pipeline   │   │ DLQ / Alert    │ │
│  │ • at-least-once       │   │ • toxicity / spam     │   │ • engagement         │   │ • processing   │ │
│  │ • idempotent writes   │   │ • reputation          │   │ • viewer sentiment   │   │   failures     │ │
│  │ • all comments        │   │ • delete_comment      │   │ → ClickHouse         │   │ → live-        │ │
│  │                       │   │ • shadow-ban state    │   │                      │   │   comments-dlq │ │
│  └───────────┬───────────┘   └────────────┬──────────┘   └──────────────────────┘   │ • lag > 30s    │ │
│              │                            │                                         │   alerts       │ │
│              │                            │                                         └────────────────┘ │
└──────────────┼────────────────────────────┼────────────────────────────────────────────────────────────┘
               │                            ├──────────────► Regional Redis Hub(s)   
               │                            │ delete control + moderation state                          
               ▼                            └──────────────► durable Cassandra update                    
  ┌────────────────────────────────────────┐
  │              CASSANDRA                 │ 
  │ • comments PK: ((stream_id,            │
  │   bucket_start, bucket_shard),         │
  │   comment_id DESC)                     │
  │ • 5 minute buckets x 16 shards         │
  │ • moderation_state + client_message_id │
  │ • TTL 90d                              │
  │ • comment_idempotency: durable 24h     │
  │   retry backstop                       │
  └──────────────────────────┬─────────────┘
                             │
                             │ history / replay fallback
                             ▼
  ┌───────────────────────────────────────────────────────────────────────────────────────────────────┐ 
  │ Historical REST / Gap API                                                                         │  
  │ • Read relevant Cassandra buckets + shards in parallel                                            │  
  │ • Merge by Snowflake comment_id                                                                   │  
  │ • Apply opaque cursor + moderation tombstone filtering                                            │  
  └───────────────────────────────────────────────────────────────────────────────────────────────────┘  

HOT-STREAM FAN-OUT MATH:
Comment Sampler → replicated sampled stream → regional Redis Hub(s) → gateway subscribers → local sockets
10M viewers x 50 displayed comments/sec = 500M outbound WebSocket messages/sec
≈ 100 GB/s raw payload egress globally before JSON, framing, TLS, and protocol overhead

RECOVERY PATH:
Gateway crash → client exponential backoff + jitter → subscribe first → buffer live frames → Redis backfill → drain
Redis gap older than 100 retained comments → Historical REST / Gap API → Cassandra

DURABLE PATH:
Comment Service → Kafka → Cassandra Writer / Moderation ML / Analytics consumers
Kafka admission ACK → Comment Service → comment_ack → client
All accepted comments persist to Cassandra, while moderation updates durable state and Redis tombstones before live deletion
`;
