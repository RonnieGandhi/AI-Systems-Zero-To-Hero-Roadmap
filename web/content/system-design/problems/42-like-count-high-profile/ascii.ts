export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                                              CLIENT                                                              │
│ Like / unlike • Check liked • Batch counts • Recent likers                                                                       │
│ Every state-changing request carries operation_id and Idempotency-Key                                                            │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
                                                                 │
                                                                 ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                                           API GATEWAY                                                            │
│ Authentication • rate limiting • abuse and retry protection • request routing                                                    │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
                                                                 │
                                                                 ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                         LIKE SERVICE  |  STATELESS • HORIZONTALLY SCALED                                         │
│ 1. Validate user, post, and request fingerprint                                                                                  │
│ 2. Atomically transition exact user state on the user-scoped Redis shard                                                         │
│ 3. Assign operation_seq for state changes and create the retry gate                                                              │
│ 4. Durably enqueue the same event to Kafka before reporting success                                                              │
│ 5. Return the latest available aggregate count and mark it eventually consistent                                                 │
│ Normal post: one count projection     Hot post: 8-way sharded count projection                                                   │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
                                │                                                                   │
                                ▼                                                                   ▼
┌─────────────────────────────────────────────────────────────┐      ┌─────────────────────────────────────────────────────────────┐
│                        REDIS CLUSTER                        │      │                    KAFKA  |  like-events                    │
│ Exact user state: like_state:{user_id}:<post_id>            │      │ 128 partitions • RF=3 • min ISR=2 • acks=all                │
│ Fields: liked • operation_seq • operation_id                │      │ Key = post_id + user_bucket                                 │
│ Retry gate: like_op + pending_like • 24h horizon            │      │ user_bucket = hash(user_id) % 1024                          │
│ Normal count: like_count:<post_id>                          │      │ Idempotent producer                                         │
│ Hot count: like_count:<post_id>:<0..7>                      │      │ Event: event_id • operation_id • user_id • post_id          │
│ Shard = hash(user_id) % 8                                   │      │ action • operation_seq • effective_delta • timestamp        │
│ No shared {post_id} hash tag on hot counters                │      │ Durable replay source before API success                    │
│ Velocity: like_velocity:{post_id}:{minute}                  │      │ Independent consumer groups                                 │
│ Hot state: normal → warming → hot → cooldown → normal       │      └─────────────────────────────────────────────────────────────┘
│ Bloom Filter: optional negative prefilter only              │                                     │                                
│ Positive result ⇒ exact user-state confirmation             │                                     │                                
│ Negative result safe only after backfill completes          │                                     │                                
│ Recent liker index: 8 user-based shards • timestamp ordered │                                     │                                
└─────────────────────────────────────────────────────────────┘                                     │                                
                                                                                                    │
                                                                                                    ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                                   INDEPENDENT KAFKA CONSUMERS                                                    │
│ Cassandra Writer: current state + durable operation ledger + recent like history                                                 │
│ Count Projector: ordered effective deltas + sequence-gap holding + operation_id deduplication + Redis count projection           │
│ Count Reconciler: verify Redis projections against authoritative Cassandra state or verified snapshots and repair drift          │
│ Notification Worker: batched creator notifications                                                                               │
│ Analytics: stream engagement events to ClickHouse                                                                                │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
                                                                 │
                                                                 ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                              CASSANDRA  |  DURABLE SOURCE OF TRUTH                                               │
│ like_state_by_post_bucket: PK ((post_id, user_bucket), user_id) • user_bucket = hash(user_id) % 1024                             │
│ like_operation_by_day: PK ((operation_day, operation_bucket), operation_id)                                                      │
│ operation_bucket = hash(operation_id) % 4096 • request_fingerprint • operation_seq • desired_state • effective_delta • status    │
│ recent_like_events_by_post: PK ((post_id, hour_bucket, event_shard), liked_at, user_id, operation_id)                            │
│ event_shard = hash(user_id) % 64 • TTL = 7 days                                                                                  │
│ like_events_by_user_bucket: bounded monthly per-user event history                                                               │
│ like_count_snapshots: verified aggregate count + Kafka partition offset map                                                      │
│ Snapshot + offset map form one replay barrier for promotion, demotion, and recovery                                              │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘

READ PATHS
───────────
Check liked:   Client → API Gateway → Like Service → user-scoped Redis exact state → Cassandra point lookup on cache miss
Batch count:   Client → API Gateway → Like Service → normal counter OR 8 hot shards in parallel → short aggregate cache
Recent likers: Client → API Gateway → Like Service → recent candidate index → exact Cassandra current-state checks

HOT POST PROMOTION / DEMOTION
──────────────────────────────
normal → warming → capture verified count + Kafka offsets → seed 8 shards → replay after barrier → hot
hot → cooldown → drain to offset barrier → materialize single counter → switch after the same barrier → normal

CRITICAL CONSISTENCY RULES
───────────────────────────
• Redis exact user state provides immediate read-your-writes for the acting user.
• Kafka must be durably acknowledged before the API reports success for a state-changing request.
• Cassandra current state is authoritative for exact recovery and reconciliation.
• Redis aggregate counters are repairable projections, not the source of truth.
• Bloom Filter positives are never sufficient to reject a legitimate like.
• Count snapshots are valid only with their matching Kafka offset map.
`;
