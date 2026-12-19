import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList, Formula, FormulaList } from "@/content/components";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Total likes / day", calculation: "Given", value: "5B" },
  { metric: "Likes / sec (avg)", calculation: "5B ÷ 86400", value: "~58K" },
  { metric: "Peak likes / sec (viral post)", calculation: "Given viral post peak design target", value: "1M+" },
  { metric: "Avg post likes", calculation: "Given (typical workload assumption)", value: "50" },
  { metric: "Celebrity post likes", calculation: "Given (assumption documented in value)", value: "10M - 100M" },
  { metric: "Like record size", calculation: "Given (assumption documented in value)", value: "32 bytes (user_id + post_id + timestamp)" },
  { metric: "Storage / day", calculation: "5B x 32B logical event payload", value: "160 GB raw logical payload/day before Cassandra overhead, indexes, compaction, and replication" },
];

const likeServiceApi = `type PostId = string;
type UserId = string;
type OperationId = string;
type OperationSequence = number;
type LikeCount = number;
type EpochMs = number;
type CursorToken = string;
type PageLimit = number;

export interface LikeRequest {
  postId: PostId;
  action: "like" | "unlike";
  operationId: OperationId;
}

export interface LikeResponse {
  liked: boolean;
  likeCount: LikeCount;
  operationId: OperationId;
  operationSequence: OperationSequence;
  countIsEventuallyConsistent: boolean;
  countReadTimestampMs: EpochMs;
}

export interface CheckLikedResponse {
  liked: boolean;
}

export interface BatchCountRequest {
  postIds: PostId[];
}

export interface BatchCountResponse {
  counts: Record<PostId, LikeCount>;
  countIsEventuallyConsistent: boolean;
  countReadTimestampMs: EpochMs;
}

export interface LikedUserSummary {
  id: UserId;
  name: string;
}

export interface RecentLikersResponse {
  users: LikedUserSummary[];
  totalCount: LikeCount;
  nextCursor?: CursorToken;
  countIsEventuallyConsistent: boolean;
  countReadTimestampMs: EpochMs;
}

export interface LikeCountService {
  toggleLike(userId: UserId, request: LikeRequest): Promise<LikeResponse>;
  checkLiked(userId: UserId, postId: PostId): Promise<CheckLikedResponse>;
  getBatchCounts(request: BatchCountRequest): Promise<BatchCountResponse>;
  getRecentLikers(postId: PostId, limit?: PageLimit, cursor?: CursorToken): Promise<RecentLikersResponse>;
}`;

const likeApi = `POST /api/v1/likes HTTP/1.1
Host: api.example.com
Content-Type: application/json
Idempotency-Key: op-9d0b6a7c

{
  "post_id": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "action": "like",
  "operation_id": "op-9d0b6a7c"
}

HTTP/1.1 200 OK
Content-Type: application/json

{
  "liked": true,
  "like_count": 1523401,
  "operation_id": "op-9d0b6a7c",
  "count_is_eventually_consistent": true,
  "count_read_timestamp_ms": 1778179200000
}

POST /api/v1/likes HTTP/1.1
Host: api.example.com
Content-Type: application/json
Idempotency-Key: op-9d0b6a8e

{
  "post_id": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "action": "unlike",
  "operation_id": "op-9d0b6a8e"
}

HTTP/1.1 200 OK
Content-Type: application/json

{
  "liked": false,
  "like_count": 1523400,
  "operation_id": "op-9d0b6a8e",
  "count_is_eventually_consistent": true,
  "count_read_timestamp_ms": 1778179200000
}`;

const checkLiked = `GET /api/v1/likes/check?post_id=9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d HTTP/1.1
Host: api.example.com

HTTP/1.1 200 OK
Content-Type: application/json

{
  "liked": true
}`;

const batchCount = `POST /api/v1/likes/counts HTTP/1.1
Host: api.example.com
Content-Type: application/json

{
  "post_ids": [
    "post-101",
    "post-102",
    "post-103"
  ]
}

HTTP/1.1 200 OK
Content-Type: application/json

{
  "counts": {
    "post-101": 1523401,
    "post-102": 42,
    "post-103": 89234
  },
  "count_is_eventually_consistent": true,
  "count_read_timestamp_ms": 1778179200000
}`;

const recentLikers = `GET /api/v1/likes/recent?post_id=9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d&limit=5 HTTP/1.1
Host: api.example.com

HTTP/1.1 200 OK
Content-Type: application/json

{
  "users": [
    { "id": "u-101", "name": "Alice" },
    { "id": "u-102", "name": "Bob" }
  ],
  "total_count": 1523401,
  "next_cursor": "eyJzY2FuX3NldCI6MX0=",
  "count_is_eventually_consistent": true,
  "count_read_timestamp_ms": 1778179200000
}`;

const cassandraLikes = `-- Authoritative current like state, bucketed to bound celebrity partitions
-- user_bucket = hash(user_id) % 1024
CREATE TABLE like_state_by_post_bucket (
    post_id        UUID,
    user_bucket    SMALLINT,
    user_id        UUID,
    liked          BOOLEAN,
    operation_seq  BIGINT,
    operation_id   TEXT,
    updated_at     TIMESTAMP,
    PRIMARY KEY ((post_id, user_bucket), user_id)
);

-- Durable idempotency ledger for retry-safe operation replay.
-- operation_day = UTC day of creation, and operation_bucket = hash(operation_id) % 4096.
-- The bucket count is an illustrative bound for the stated 5B/day workload and should be tuned to the target partition size.
-- request_fingerprint prevents reuse of one operation_id for a different request.
-- status records pending vs committed. expires_at defines the 24-hour guaranteed idempotency horizon.
-- The application checks the current and previous operation-day buckets on retry, then purges expired buckets asynchronously.
CREATE TABLE like_operation_by_day (
    operation_day        DATE,
    operation_bucket     SMALLINT,
    operation_id         TEXT,
    user_id              UUID,
    post_id              UUID,
    action               TEXT,
    request_fingerprint  TEXT,
    operation_seq        BIGINT,
    desired_state        BOOLEAN,
    effective_delta      SMALLINT,
    status               TEXT,
    created_at           TIMESTAMP,
    updated_at           TIMESTAMP,
    expires_at           TIMESTAMP,
    PRIMARY KEY ((operation_day, operation_bucket), operation_id)
);

-- Recent like events used to serve recent liker lists.
-- event_shard = hash(user_id) % 64 keeps hourly partitions bounded for the stated viral burst.
-- Tune the shard count from peak event rate, burst duration, and the target partition size.
CREATE TABLE recent_like_events_by_post (
    post_id        UUID,
    hour_bucket    TIMESTAMP,
    event_shard    SMALLINT,
    liked_at       TIMESTAMP,
    user_id        UUID,
    operation_id   TEXT,
    action         TEXT,
    operation_seq  BIGINT,
    PRIMARY KEY ((post_id, hour_bucket, event_shard), liked_at, user_id, operation_id)
) WITH CLUSTERING ORDER BY (liked_at DESC)
  AND default_time_to_live = 604800;

-- Per-user like event history for account-level queries.
CREATE TABLE like_events_by_user_bucket (
    user_id        UUID,
    month_bucket   DATE,
    event_at       TIMESTAMP,
    post_id        UUID,
    operation_id   TEXT,
    action         TEXT,
    operation_seq  BIGINT,
    PRIMARY KEY ((user_id, month_bucket), event_at, post_id, operation_id)
) WITH CLUSTERING ORDER BY (event_at DESC);

-- Verified aggregate snapshots. These are derived projections and can be rebuilt.
-- A snapshot is valid only with the matching Kafka partition offsets through which its count is complete.
-- The snapshot and offset map form one logical replay barrier for promotion, demotion, and recovery.
CREATE TABLE like_count_snapshots (
    post_id                         UUID PRIMARY KEY,
    like_count                      BIGINT,
    applied_partition_offsets_json  TEXT,
    updated_at                      TIMESTAMP
);`

const kafkaEventDesign = `topic: like-events
partitions: 128
partition_key: post_id + user_bucket # user_bucket = hash(user_id) % 1024. Preserves per-user/post ordering while distributing one viral post across many partition keys
retention_days: 7
replication_factor: 3
min_insync_replicas: 2

producer:
  idempotence: true # enable.idempotence=true prevents duplicate publications from producer retries
  acks: all # successful API response requires the event to be acknowledged by the required in-sync replicas
  event_schema:
    event_id: "uuid"
    operation_id: "string"
    user_id: "uuid"
    post_id: "uuid"
    action: "like | unlike"
    operation_seq: "monotonic per user/post, contiguous for state-changing events"
    effective_delta: "+1 | -1"
    timestamp: "server_assigned_epoch_ms"

consumer_groups:
  db_writer: "Persist authoritative current like state, time-bucketed operation ledger, and recent-like events to Cassandra in batches"
  count_projector: "Apply effective deltas in operation_seq order, hold sequence gaps, and deduplicate retries by operation_id. Redis is a repairable derived projection"
  count_reconciler: "Periodically compare derived counts against authoritative like state and repair drift"
  notification: "Batched push notifications dispatched to post creators"
  analytics: "Sink event stream to ClickHouse for analytics and reporting"

execution_paths:
  sync_path: "Validate request, atomically transition user like state on its home Redis shard, validate operation_id reuse, assign operation_seq for state changes, durably enqueue the event, and return the latest available cached count"
  async_path: "Persist state and event history to Cassandra, update aggregate counter shards, generate notifications, and reconcile drift without blocking the user response"
  fault_handling: "Retry failed consumers with idempotent operation_id handling, route poison events to like-events-dlq after 3 retries, hold sequence gaps for ordered replay, and alert when consumer lag exceeds 30 seconds"

durability_note:
  "The API must not acknowledge a state-changing operation merely because Redis changed. Kafka durability or an equivalent durable outbox must be confirmed before a successful response. Redis provides the low latency read model."`;

const likeStateLua = `-- Illustrative atomic state transition on the user's Redis shard
-- KEYS[1] = like_state:{user_id}:<post_id>
-- KEYS[2] = like_seq:{user_id}:<post_id>
-- KEYS[3] = like_op:{user_id}:<operation_id>
-- KEYS[4] = pending_like:{user_id}:<post_id>, all sharing the user hash tag
-- ARGV[1] = action (like|unlike)
-- ARGV[2] = operation_id
-- ARGV[3] = request_fingerprint
-- Operation records define a 24-hour retry horizon. A recovery worker must resolve pending operations before expiry so their reserved sequence is not lost.
-- Values are encoded as: status|operation_seq|desired_state|effective_delta|request_fingerprint
local prior = redis.call("GET", KEYS[3])
if prior then
  local parts = {}
  for value in string.gmatch(prior, "[^|]+") do
    parts[#parts + 1] = value
  end
  if parts[5] ~= ARGV[3] then
    return {"idempotency_conflict"}
  end
  return {parts[1], tonumber(parts[2]), tonumber(parts[3]), tonumber(parts[4])}
end

local pending = redis.call("GET", KEYS[4])
if pending then
  local parts = {}
  for value in string.gmatch(pending, "[^|]+") do
    parts[#parts + 1] = value
  end
  return {"blocked_pending", tonumber(parts[2]), parts[1]}
end

local current = redis.call("HGET", KEYS[1], "liked") or "false"
local desired = ARGV[1] == "like"
local operationId = ARGV[2]
local fingerprint = ARGV[3]
local currentBool = current == "true"
local TTL = 86400

if currentBool == desired then
  local existingSeq = tonumber(redis.call("HGET", KEYS[1], "operation_seq") or "0")
  redis.call("SETEX", KEYS[3], TTL,
    "committed|" .. existingSeq .. "|" .. (currentBool and "1" or "0") .. "|0|" .. fingerprint)
  return {"committed", existingSeq, currentBool and 1 or 0, 0}
end

local seq = redis.call("INCR", KEYS[2])
local delta = desired and 1 or -1
redis.call("HSET", KEYS[1],
  "liked", desired and "true" or "false",
  "operation_id", operationId,
  "operation_seq", seq)
redis.call("SETEX", KEYS[3], TTL,
  "pending|" .. seq .. "|" .. (desired and "1" or "0") .. "|" .. delta .. "|" .. fingerprint)
redis.call("SETEX", KEYS[4], TTL, operationId .. "|" .. seq .. "|" .. fingerprint)
return {"pending", seq, desired and 1 or 0, delta}`

const shardSeedFormula = String.raw`\mathrm{base} = \left\lfloor \mathrm{count} / 8 \right\rfloor;\quad \mathrm{remainder} = \mathrm{count} \bmod 8`;

const cassandraRecentLikerQuery = `like_state_by_post_bucket WHERE post_id = ? AND user_bucket = hash(user_id) % 1024 AND user_id = ?`;

const redisDataModel = `# Acting user's exact like state, routed by user_id
like_state:{user_id}:<post_id>:
  type: hash
  fields: [liked, operation_seq, operation_id]
  routing: user_id hash tag keeps read your writes on one Redis shard

# Per-user/post sequence state. Retain it for at least the Kafka replay and recovery horizon.
like_seq:{user_id}:<post_id>:
  type: string (monotonic integer)
  retention: "At least the Kafka retention and recovery horizon so replayed events cannot reuse an old sequence"

# Durable retry gate on the same user hash slot
like_op:{user_id}:<operation_id>:
  type: string
  ttl: 86400s
  value: status|operation_seq|desired_state|effective_delta|request_fingerprint

pending_like:{user_id}:<post_id>:
  type: string
  ttl: 86400s
  value: operation_id|operation_seq|request_fingerprint
  purpose: "Blocks a later state change until the earlier event is durably enqueued"

# Like counter for normal posts (< 10K likes)
like_count:<post_id>:
  type: string (integer counter)
  operations: [INCRBY, GET]

# Like counter for hot posts (8 sub-keys)
like_count:<post_id>:<0..7>:
  type: string (integer counter)
  operations: [INCRBY, GET x 8 in parallel]
  shard_selector: "hash(user_id) % 8"
  aggregation: "Summed across all 8 sub-keys on read"
  cluster_note: "Do not use a shared {post_id} hash tag or all 8 counters map to one Redis Cluster slot"

# Optional negative-membership prefilter for mega-posts, sharded by user
bf:liked:<post_id>:<0..7>:
  type: bloom_filter (RedisBloom)
  operations: [BF.ADD, BF.EXISTS]
  shard_selector: "hash(user_id) % 8"
  error_rate: 0.01
  readiness: "Backfill must complete before a negative result can safely skip the exact state check"
  rule: "A positive result never proves a duplicate, so exact state must confirm"

# Recent liker candidate index for hot posts
recent_likers:<post_id>:<0..7>:
  type: sorted_set
  score: liked_at_epoch_ms
  member: user_id
  shard_selector: "hash(user_id) % 8"
  operations: [ZADD, ZREM, ZREVRANGE]
  retention: "Keep a bounded recent window and expire or trim inactive keys"
  purpose: "Candidate index only, where exact current state confirms the liker"

# Hot post velocity tracking
like_velocity:{post_id}:{minute}:
  type: string (integer counter)
  ttl: 120s
  operations: [INCR]

# Hot post state machine
hot_posts:
  type: set
  values: post_id currently in warming, hot, or cooldown state

hot_state:<post_id>:
  type: string
  values: normal | warming | hot | cooldown
  transitions: normal -> warming -> hot -> cooldown -> normal`

export const content: ProblemContent = {
  slug: "42-like-count-high-profile",
  variantOf: { slug: "35-live-likes-reactions", baseTitle: "Design Live Likes & Reactions", relation: "variant", same: "Both split a hot counter across 8 Redis sub-keys by `hash(user_id) % 8`, keep per user state idempotent, and acknowledge only after Kafka accepts the event.", changes: ["There is no live broadcast, so no 500ms windows, WebSocket deltas or animation, and displayed counts may simply lag a few seconds.", "Counter shards turn on at 1,000 likes per minute and turn off below 100, vs 100,000 reactions per second in the base design.", "The liker reads their own like through a `user_id` hash tag shard, and a reconciler repairs Redis counts that drift more than 0.1% from Cassandra.", "It adds a recent likers list and batched creator notifications, with digests once a post passes 1,000 likes."] },
  quickCard: {
    kind: "hld",
    archetype: "A write-hot counter where a viral post sends 1M+ likes per second at one key, so exact per-user state is split from a sharded, repairable count.",
    decisions: [
      { choice: "Exact like state on a user-scoped Redis shard", why: "A `user_id` hash tag puts the write and the next read on one shard, so the liker sees their heart at once while the count lags." },
      { choice: "Velocity-based promotion at 1,000 likes per minute", why: "Hot posts move to 8 counter shards and demote only after velocity stays below 100 per minute, which avoids flapping." },
      { choice: "8 counter sub-keys picked by `hash(user_id) % 8`", why: "Writes spread across keys. Reads sum all 8 in parallel and cache the total for 1 to 2 seconds." },
      { choice: "Durable Kafka enqueue before acknowledging the like", why: "A Redis change alone is not durable. Consumers dedupe by `operation_id` and apply deltas in `operation_seq` order." },
    ],
    numbers: [
      { label: "peak likes per second on a viral post", value: "1M+" },
      { label: "average likes per second", value: "~58K" },
      { label: "total likes per day", value: "5B" },
      { label: "like action p99 latency", value: "< 100ms" },
    ],
    failures: [
      { what: "Naive row counter takes 1M writes per second", fix: "Row locks serialize updates and exhaust the thread pool, so count in 8 Redis shards and batch Cassandra writes every 5 seconds." },
      { what: "Redis accepts the state change but the Kafka enqueue fails", fix: "Do not return success. Keep the op pending with its sequence, retry the same event, and clear the gate only after durable enqueue." },
      { what: "Redis shard dies during a viral event", fix: "Fail over, rebuild user state and counts from Cassandra plus retained Kafka events, and dedupe the replay by `operation_id`." },
    ],
    followUps: [
      "How do you promote a post to 8 shards without losing or double counting likes mid-flight?",
      "How would you detect and repair drift between the Redis count and Cassandra state?",
      "How do you stop a celebrity post from sending a push notification for every like?",
    ],
  },
  category: "data-analytics",
  difficulty: "hard",
  companies: ["Twitter", "Meta", "ByteDance", "LinkedIn"],
  relatedConcepts: ["09-sharding-and-partitioning", "13-redis-patterns-for-interview-systems", "31-system-design-interview-patterns", "12-caching-patterns-and-invalidation"],
  seniorDepth: {
    "slug": "42-like-count-high-profile",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Start with why a single row counter breaks at 1M writes/sec. Cover tiered hot/normal paths, Redis sharded counters, and formatted display counts that hide drift.",
      "arch50": "Add Bloom Filter prefiltering for mega-posts, Kafka consumer fan out, and notification batching for celebrities.",
      "arch75": "Staff: read your writes routing, cache warming before viral spikes, periodic Cassandra reconciliation, and cost of 160 GB/day like storage."
    },
    "preamble": {
      "prompt": "Design a like system that handles both normal posts and celebrity posts with 100M+ likes. Users can like/unlike, see counts, check if they liked something, and view recent likers.",
      "clarifyingQuestions": [
        {
          "question": "Do displayed counts need to be exact, or is approximate OK?",
          "why": "Allows the system to use eventual consistency and formatted numbers like 1.5M instead of locking for exact counts."
        },
        {
          "question": "What's the peak like rate on a viral celebrity post?",
          "why": "A post hitting 1M likes/sec requires a tiered architecture, whereas normal posts can use a simpler synchronous path."
        },
        {
          "question": "Does the liker need to see their own like immediately on refresh?",
          "why": "Read-your-writes for deduplication state requires a dedicated routing path separate from the aggregate counter."
        },
        {
          "question": "Do we need to notify the post owner of every like?",
          "why": "Celebrity posts require batched notifications handled by an asynchronous Kafka consumer rather than the tap path."
        }
      ],
      "inScope": [
        "Like/unlike with idempotent dedup",
        "Display counts at celebrity scale (100M+)",
        "Tiered architecture for normal vs hot posts",
        "Sharded Redis counters",
        "Read-your-writes for liker state",
        "Cache warming for anticipated viral posts"
      ],
      "outOfScope": [
        "Live-stream reaction broadcast (covered in Live Likes & Reactions)",
        "Comment system or share counts",
        "ML-based like prediction or ranking",
        "Full notification delivery infrastructure (batching strategy only)"
      ],
      "assumptions": [
        "5B likes/day globally, ~58K/sec average, 1M+/sec peak on viral posts",
        "Displayed counts can lag by a few seconds and are formatted as 15.2K or 1.5M",
        "99.99% availability for the like action itself"
      ]
    },
    "probes": [
      {
        "question": "Why can't you just UPDATE like_count = like_count + 1 on a single row?",
        "answer": "At 1M likes/sec on one post, every write targets the same row. Row-level locks serialize updates and the DB thread pool exhausts in seconds. Other queries on that table slow down too. The fix is to stop treating the counter as one row: shard it across 8 Redis keys, buffer hot posts in memory, and batch Cassandra writes every 5 seconds. The durable event path must remain recoverable so an API success cannot depend on an ephemeral Redis update alone.",
        "level": "senior"
      },
      {
        "question": "How do sharded counters work and what do reads cost?",
        "answer": "Split one counter into N keys: like_count:<post_id>:0 through :7. Each state-changing like event maps deterministically with shard = hash(user_id) % 8, spreading 1M writes/sec across the counter shards when traffic is balanced. Read does SUM across all 8 shards. At 8 shards that requires reading all 8 keys in parallel, so cache the sum locally for 1-2 seconds on hot posts. The trade-off is slightly stale reads for much higher write parallelism.",
        "level": "senior"
      },
      {
        "question": "How do you guarantee read your writes for the liker?",
        "answer": "Route both the write and the read for like_state:{user_id}:<post_id> to the same Redis shard using a user_id hash tag. The state transition is atomic on that shard and is immediately visible after a successful request. The aggregate count is a separate derived projection and can lag. If Redis is unavailable, fall back to the bucketed Cassandra point lookup on (post_id, user_bucket, user_id) at an illustrative ~5ms.",
        "level": "senior"
      },
      {
        "question": "When do you add a Bloom Filter for mega-post membership checks?",
        "answer": "A raw Redis SET at ~16 bytes per user_id would need about 1.6 GB for 100M membership entries before Redis overhead. A Bloom Filter needs about 100M x 10 bits = 125 MB at the stated configuration, but it cannot be the authority because a false positive could otherwise reject a legitimate first like. Use the Bloom Filter only as a prefilter, then confirm positive results against exact user state in Redis or Cassandra. Cassandra remains the durable source of exact state.",
        "level": "staff"
      },
      {
        "question": "What breaks first when a celebrity post goes viral?",
        "answer": "The single Redis key for like_count:<post_id> becomes a hot key. One Redis shard receives all increments and can saturate first. Mitigations are: (1) promote to 8 counter shards, (2) process state changes through Kafka and batch Cassandra persistence, and (3) optionally buffer effective deltas for 100ms in the Like Service before projecting them to counters. Monitor per-key QPS and promote when velocity exceeds 1,000 likes/min, with hysteresis on demotion.",
        "level": "senior"
      },
      {
        "question": "What happens if Redis accepts the state change but Kafka enqueue fails?",
        "answer": "Do not return success. Keep the operation in pending state with its operation_id and operation_seq, retry the same event, and clear the pending gate only after Kafka confirms durable enqueue. A background recovery worker scans pending operations so a client that disappears does not leave the state blocked indefinitely. If Redis fails after Kafka has confirmed durability, Kafka replay reconstructs the state and projection, and consumer deduplication by operation_id prevents double application.",
        "level": "staff"
      },
      {
        "question": "How do you keep Redis and Cassandra counts from drifting apart?",
        "answer": "Redis serves as the display source while Cassandra stores authoritative current like state and durable count snapshots. A reconciler periodically recomputes or samples counts from Cassandra state, compares the result with the Redis SUM, and repairs Redis when drift exceeds 0.1%. For display this is usually invisible because 1.5M ± 100 rounds to the same string. Alert if drift exceeds 1% on posts under 10K likes where the UI shows exact integers.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: MVP (single region, normal posts only)",
        "description": "PostgreSQL with a like_count column and a unique index on (user_id, post_id). Redis cache aside for counts. Works until one post goes viral.",
        "components": [
          "Monolith Like Service",
          "PostgreSQL",
          "Redis cache aside"
        ],
        "trigger": "Row lock contention on a trending post when p99 like latency exceeds 100ms"
      },
      {
        "phase": "Phase 2: Hot post handling (1K to 100K likes/sec)",
        "description": "Move to Cassandra for like state and recent events. Redis becomes the primary low latency read model for counts and acting-user state. Velocity-based tiering uses the same durable event path for normal posts and sharded count projections for hot posts. Kafka fans out to Cassandra persistence, count projection, notifications, and analytics.",
        "components": [
          "Cassandra (like_state_by_post_bucket, recent_like_events_by_post, like_events_by_user_bucket, like_count_snapshots)",
          "Redis Cluster (user like state + count projections)",
          "Kafka (like-events topic)",
          "Velocity-based hot post detection"
        ],
        "trigger": "Celebrity post hits 1M likes/sec where a single Redis key saturates one node"
      },
      {
        "phase": "Phase 3: Celebrity scale (1M+ likes/sec)",
        "description": "Sharded counters, Bloom Filter prefiltering for mega-posts with 100M+ likes, cache warming on feed fan out, and periodic reconciliation. Notification batching with an hourly digest above 1000 likes.",
        "components": [
          "8-shard Redis counters",
          "Bloom Filter prefiltering (100M+ likes)",
          "Cache warming pipeline",
          "ClickHouse analytics",
          "Batched celebrity notifications"
        ],
        "trigger": "Multiple concurrent viral posts exceed the Redis memory budget for exact user state and membership prefiltering"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Like action p99 latency",
          "target": "< 100ms",
          "rationale": "Users expect immediate visual feedback when tapping the heart icon. Redis state transitions and cached count reads can be low latency, but the 100ms p99 target depends on the full request path and deployment topology"
        },
        {
          "metric": "Like service availability",
          "target": "99.99%",
          "rationale": "Likes represent core engagement where degraded write availability directly impacts user experience"
        },
        {
          "metric": "Count display freshness",
          "target": "< 5s lag on hot posts",
          "rationale": "Formatted counts such as 1.5M obscure minor numerical drift, meaning users do not notice a 5-second propagation delay"
        },
        {
          "metric": "Cassandra write lag (hot posts)",
          "target": "< 30s consumer lag",
          "rationale": "Asynchronous path ensures Redis remains immediate for display while Cassandra catches up in batches"
        }
      ],
      "incidents": [
        {
          "scenario": "Celebrity goal post hits 1M likes/sec",
          "detection": "Per-key Redis QPS alert on like_count:<post_id> when p99 like latency spikes above 100ms",
          "mitigation": "Auto-promote to sharded counters, switch to Tier 2 asynchronous writes, and enable in-process batching at Like Service"
        },
        {
          "scenario": "Redis cluster node failure during viral event",
          "detection": "Cache hit ratio drops alongside elevated 5xx error rates on the like endpoint",
          "mitigation": "Fail over the affected Redis Cluster shard, rebuild user state and hot count projections from Cassandra state plus retained Kafka events, and use the local cache only as a temporary read smoothing layer while recovery completes. Do not treat Redis replicas as the only durable source."
        },
        {
          "scenario": "Count drift visible on small post (< 1K likes)",
          "detection": "Reconciliation job reports > 1% drift on posts under 10K",
          "mitigation": "Recompute the Redis projection from authoritative Cassandra like state or a verified snapshot, investigate consumer lag, and keep the post on the same durable event path"
        }
      ],
      "costDrivers": [
        "Like storage: 5B likes/day x 32B = 160 GB/day raw in Cassandra",
        "Redis memory: exact user state and hot count projections form the working set. A raw SET reference costs ~16 MB per 1M memberships before Redis overhead, while the 100M-entry Bloom Filter reference is 125 MB at 10 bits per entry",
        "Kafka throughput: 58K events/sec average, 1M/sec peak during viral events"
      ],
      "multiRegion": "Start single-region with cross AZ Redis Cluster and Cassandra RF=3. Replicate Kafka and Cassandra recovery data to a secondary region for disaster recovery. Deploy active-active only when the latency SLO requires it, using a deterministic regional ownership rule for a user or post to avoid conflicting concurrent transitions. Reconcile cross region count projections from the durable like state rather than merging independent counters blindly."
    }
  },
  title: "Design Like Count for High Profile Users",
  order: 42,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Scope static post like counts at celebrity scale rather than live stream reactions, which are covered in the <Link prefetch={false} href="/system-design/problems/35-live-likes-reactions" className="content-internal-link">Live Likes &amp; Reactions</Link> problem. Clarify whether exact counts or ±1% approximations are acceptable for display.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In an interview, Justin Bieber posting is the canonical hot key example, so bring it up if the interviewer remains vague.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel mb-4">
            <p className="text-sm">
              This problem represents an architectural variant of the <Link prefetch={false} href="/system-design/problems/35-live-likes-reactions" className="content-internal-link">Live Likes &amp; Reactions</Link> system. While live events require transient reaction streaming, static post counters require durable persistence, tiered ingestion for high profile accounts, and dedicated read your writes guarantees.
            </p>
          </div>
          <ul>
            <li><strong>Like and Unlike:</strong> Users can like or unlike posts, photos, and videos.</li>
            <li><strong>Display Count:</strong> Show total like counts on each piece of content.</li>
            <li><strong>Check Liked Status:</strong> Indicate whether the current user has already liked a given post.</li>
            <li><strong>Celebrity Scale:</strong> Handle viral posts with 100M+ total likes from high profile accounts.</li>
            <li><strong>Recent Likers:</strong> Display a sample of recent likers along with aggregate counts, such as &quot;Liked by Alice, Bob, and 2.3M others&quot;.</li>
            <li><strong>Like Notifications:</strong> Notify content owners of new likes, batching and grouping updates for high profile creators.</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>The system is read heavy with massive write spikes whenever a celebrity posts. Focus on exact per-user state transitions, hot key mitigation for aggregate counters, cache coherency, and durable event processing for billions of daily interactions.</p>
          <ul>
            <li><strong>Ultra-High Throughput:</strong> Sustain 1M+ likes per second on a viral celebrity post.</li>
            <li><strong>Low Latency:</strong> Like actions complete in under 100 ms at p99.</li>
            <li><strong>Eventual Consistency:</strong> Displayed counts can lag by several seconds because approximate numbers suffice for feed rendering.</li>
            <li><strong>High Availability:</strong> Maintain 99.99% availability because likes represent a critical engagement driver.</li>
            <li><strong>Idempotent Processing:</strong> Rapid double-taps or client retries must not generate duplicate likes.</li>
            <li><strong>Abuse and Retry Protection:</strong> Rate limit by user, device, and IP so automated storms are rejected before expensive state transitions and durable event enqueue.</li>
            <li><strong>Massive Scalability:</strong> Support 1B+ active users and posts accumulating over 100M likes.</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>A single celebrity post can trigger millions of concurrent writes, which requires sizing sharded counters and asynchronous aggregation queues before designing the system topology. The 160 GB/day storage figure is logical payload only and excludes Cassandra replication, indexes, metadata, and compaction overhead.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            The architecture separates exact user like state from derived aggregate counts. User scoped Redis state provides immediate read your writes, Kafka provides the durable event path, Cassandra stores durable authoritative state and recent event history, and 8 way counter sharding prevents a single viral post from becoming one Redis hot key. Redis aggregate counts remain repairable projections rather than the source of truth.
          </p>
          <p>
            This system design focuses on static post likes, featuring tiered write paths for normal and viral posts, sharded counter keys, and dedicated read your writes consistency for the acting user. For live-stream reaction fan out with 500ms WebSocket deltas and animation sampling, refer to the <Link prefetch={false} href="/system-design/problems/35-live-likes-reactions" className="content-internal-link">Live Likes &amp; Reactions</Link> design.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In an interview setting, mention that sharding hot post counters into N sub-keys prevents single Redis nodes from saturating when high profile creators post.</p>
          </div>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>The Hot Counter Problem</h3>
            <p>
              Tracking likes requires tracing the complete path from API ingress to displayed client counts. Hot key counter contention and write behind aggregation represent the core architectural pivots. When a high profile user publishes a viral update, 1M likes can arrive within 60 seconds. If every tap executes <code>UPDATE posts SET like_count = like_count + 1</code>, all write transactions target a single row. Row-level locks serialize these updates, exhausting the database connection and worker thread pools while causing cascading timeouts across unrelated services.
            </p>
            <p>A celebrity publishing the post &quot;Ronaldo scores goal&quot; generates 1M likes/sec for 60 seconds. The naive relational approach is:</p>
            <CodeBlock language="sql" code={`UPDATE posts SET like_count = like_count + 1 WHERE post_id = ?;`} />
            <p>The cascading failure sequence under viral write load is:</p>
            <FlowList items={[
              { title: "Target one row.", children: <>1M writes/sec target a single database row.</> },
              { title: "Serialize updates.", children: <>Row-level lock contention forces database threads to serialize updates.</> },
              { title: "Exhaust pools.", children: <>Database thread and connection pools become completely exhausted.</> },
              { title: "Cascade timeouts.", children: <>All other queries on the database slow down, triggering cascading timeouts.</> },
            ]} />
          </section>
          <section>
            <h3>Tiered Architecture: Normal vs Hot Posts</h3>
            <p>
              The system addresses hot key contention by segregating posts into distinct ingestion tiers based on write velocity. Normal posts use an exact user scoped Redis state transition and a low latency count path, while the durable event is persisted asynchronously through Kafka and Cassandra. Hot posts switch to sharded Redis count projections, with Kafka consumers batching Cassandra persistence every 5 seconds. Real-time velocity tracking promotes active posts to the hot tier, and a cooldown window prevents rapid tier oscillation.
            </p>
            <ContentTable
              headers={["Tier", "Post population", "Write and count path"]}
              rows={[
                { tier: "Tier 1", population: "Normal Posts (< 10K likes)", path: "Like request atomically updates user scoped Redis like state, durably enqueues the event, and serves the count from the normal post counter projection. Cassandra persistence is asynchronous." },
                { tier: "Tier 2", population: "Hot Posts (10K+ likes, detected via velocity)", path: "Like request atomically updates user scoped Redis state, durably enqueues the same event, and serves the aggregate count from 8 Redis counter shards. Cassandra consumers batch persistence every 5 seconds." },
              ]}
            />
            <p>Hot post velocity is tracked per post in Redis with <code>INCR like_velocity:{"{post_id}"}:{"{minute}"}</code>.</p>
            <p>For promotion, if velocity exceeds 1,000 likes per minute, mark <code>post_id</code> as warming. Capture the current aggregate and Kafka offsets, seed the 8 counter shards, replay events after those offsets, then switch reads and new projections to hot mode at the catch-up barrier.</p>
            <p>For demotion, when velocity stays below 100 likes per minute for a cooldown window, keep sharded writes active, materialize one counter from the shard sum, and switch back only after an offset barrier. Hysteresis prevents rapid promotion and demotion when traffic fluctuates.</p>
          </section>
          <section>
            <h3>Liked-By Deduplication</h3>
            <p>
              Rapid client double-taps and network retry attempts must not inflate aggregate counts. The authoritative decision is an atomic user scoped state transition keyed by user_id, which supports exact like and unlike semantics. For mega-posts, a Bloom Filter can reduce negative membership work, but positive results still require an exact state check because Bloom Filters have false positives. Cassandra stores durable current state in bounded post and user buckets so exact recovery and reconciliation remain possible at celebrity scale.
            </p>
            <p>Redis stores the acting user&apos;s current like state on a user scoped shard. The atomic state transition returns +1 when the first like changes false to true, 0 when the requested state already matches current state, and -1 when unlike changes true to false.</p>
            <p>A Bloom Filter prefilter for mega-posts uses:</p>
            <Formula>{String.raw`100\mathrm{M\ entries} \times 10\mathrm{\ bits} = 125\mathrm{\ MB}`}</Formula>
            <p>The configured false positive rate is ~1%. The Bloom Filter is a prefilter, not the authority:</p>
            <ul>
              <li><code>EXISTS = false</code> means definitely not present in the filter, so the exact state check can often be skipped only after backfill is complete and every new like updates the filter before this fast path is used.</li>
              <li><code>EXISTS = true</code> means possibly present, so consult exact user state before treating the request as a duplicate.</li>
            </ul>
            <p>False positives increase exact-check traffic but cannot silently drop a legitimate first like. Smaller workloads can use exact user state without a Bloom Filter. Mega-posts can add a sharded Bloom Filter for cold membership paths while Cassandra remains the durable source of exact state. Because exact user state is user scoped, Bloom Filter membership is never the correctness mechanism.</p>
          </section>
          <section>
            <h3>Sharded Counters</h3>
            <p>
              Even with tiered ingestion, a single Redis counter key such as <code>like_count:{'{post_id}'}</code> creates a hot key bottleneck at 1M writes per second. Counter sharding partitions the counter across 8 sub-keys. Each state-changing event deterministically maps to a shard using the user ID, which keeps retries and repeated actions for the same user and post consistent. Reads aggregate all 8 sub-keys in parallel and cache the sum briefly to trade a small amount of freshness for much higher write parallelism.
            </p>
            <CodeBlock language="redis" code={`like_count:<post_id>:0 = 15234
like_count:<post_id>:1 = 15189
# ...
like_count:<post_id>:7 = 15122`} />
            <p>Redis Cluster note: do not use a hash tag such as <code>{"{post_id}"}</code> on these counter keys, or all 8 keys would map to the same cluster slot.</p>
            <FormulaList items={[
              { label: "Write shard", formula: String.raw`\mathrm{shard} = \mathrm{hash}(\mathrm{user\_id}) \bmod 8` },
              { label: "Read operation", formula: String.raw`\mathrm{SUM}(\mathrm{like\_count}{:}\langle\mathrm{post\_id}\rangle{:}0\ \mathrm{through}\ {:}7) = 121{,}234` },
            ]} />
            <p>Writes run <code>INCRBY like_count:&lt;post_id&gt;:&lt;shard&gt; effective_delta</code>. A deterministic shard keeps repeated operations for the same user/post on one counter shard. With balanced traffic and suitable Redis Cluster placement, sharding can provide roughly 8x aggregate write capacity at the counter layer, though actual gains depend on node placement and workload.</p>
            <p>The application aggregates all 8 sub-keys in parallel and caches the sum locally for 1 to 2 seconds.</p>
          </section>
          <section>
            <h3>Read Your Writes for the Liker</h3>
            <p>
              While global aggregate counts can safely lag by several seconds, the user who tapped the like button must immediately see their filled heart icon on page reload. The system provides read your writes consistency by routing both the exact user-state transition and the subsequent read to the same Redis shard determined by a user ID hash tag. The acting user&apos;s state is therefore visible immediately after a successful request even while the aggregate count remains eventually consistent.
            </p>
            <FlowList items={[
              { title: "Route the write.", children: <>Route the request to the user&apos;s home Redis shard using a <code>user_id</code> hash tag.</> },
              { title: "Validate the operation.", children: <>Compute a <code>request_fingerprint</code> from <code>post_id + action</code> and atomically validate <code>operation_id</code> reuse.</> },
              { title: "Respect pending work.", children: <>If a prior operation for the same user/post is still pending durable enqueue, return <code>blocked_pending</code>. Do not assign a later sequence while an earlier sequence is pending.</> },
              { title: "Record a no-op.", children: <>If the requested state already matches current state, record the operation as a committed no-op. Do not emit a count-changing event.</> },
              { title: "Assign state-change sequencing.", children: <>For a state change, assign <code>operation_seq</code> and record <code>like_state:{"{user_id}"}:&lt;post_id&gt; -&gt; {"{ liked, operation_seq, operation_id }"}</code>, <code>like_op:{"{user_id}"}:&lt;operation_id&gt; -&gt; pending|operation_seq|desired_state|effective_delta|request_fingerprint</code>, and <code>pending_like:{"{user_id}"}:&lt;post_id&gt; -&gt; operation_id|operation_seq|request_fingerprint</code>.</> },
              { title: "Publish durably.", children: <>Publish the event with the same <code>operation_id</code> and <code>operation_seq</code> to Kafka or a durable outbox. The producer uses idempotence and an explicit acknowledgment policy before the API reports success.</> },
              { title: "Commit and recover.", children: <>After durable enqueue succeeds, mark the operation committed and clear <code>pending_like</code>. If the client retries while it is pending, reuse the same <code>operation_id</code> and sequence and re-enqueue the same event. A different request with the same <code>operation_id</code> is an idempotency conflict. A recovery worker must never silently let a reserved <code>operation_seq</code> expire: it either re-enqueues the original event or emits a durable no-op tombstone carrying that sequence before allowing later sequences to advance. The 24-hour operation record is the guaranteed retry horizon.</> },
            ]} />
            <p>For the read path when checking if liked, route by the same <code>user_id</code> hash tag to the user&apos;s home Redis shard, then execute the equivalent GET/HMGET for <code>like_state:{"{user_id}"}:&lt;post_id&gt;</code>.</p>
            <p>Because the write and immediate read use the same user scoped Redis shard, the acting user&apos;s state is visible immediately after the successful request. The aggregate count is a separate derived value and may lag.</p>
            <CodeBlock language="lua" code={likeStateLua} />
            <p>If the user-state cache misses or the shard is unavailable, first check the durable <code>like_operation_by_day</code> ledger for a retried <code>operation_id</code> in the current and previous UTC day buckets. If present and unexpired, reuse its exact sequence and payload. Otherwise route a point lookup to Cassandra:</p>
            <CodeBlock language="sql" code={cassandraRecentLikerQuery} />
            <p>If Redis failed after a successful durable enqueue, replay retained Kafka events for the affected user and post before clearing recovered pending state. If a pending operation cannot be recovered from its durable ledger or Kafka record, resolve it explicitly with a durable no-op tombstone or compensating rollback before clearing the pending gate. Never abandon a sequence gap silently.</p>
            <p>After Redis shard recovery, initialize the local sequence counter from the recovered highest <code>operation_seq</code> before accepting new state changes. The ~5ms value is an illustrative latency assumption, not a guarantee.</p>
          </section>
          <section>
            <h3>Cache Warming</h3>
            <p>
              Celebrity posts appear in millions of follower feeds before the like spike arrives. Without proactive warming, initial read requests create a cache stampede against persistent storage. The system pre-populates Redis counter keys when a post enters high-velocity tracking or fans out across follower feeds.
            </p>
            <FlowList items={[
              { title: "Proactive warming on feed fan out.", children: <>When a celebrity publishes a post and it enters follower feeds, publish <code>post_id</code> to a warm-cache Kafka topic. Workers populate the Redis aggregate count before the first read spike.</> },
              { title: "Reactive warming on hot-post promotion.", children: <>When <code>like_velocity:{"{post_id}"}</code> crosses 1,000 likes per minute, move <code>post_id</code> to a warming state. Capture a verified count snapshot at a projector checkpoint boundary together with the Kafka partition offset map through which that count is complete. Treat the snapshot and offsets as one logical replay barrier. Replay events strictly after the captured offsets. Mark the post hot only after the replay reaches the promotion barrier.</> },
              { title: "Demotion after a cooldown window.", children: <>Keep the post sharded until velocity stays below 100 likes per minute for the configured cooldown. Drain the projector through a known offset barrier, materialize the single counter from the 8 shard sum, record the matching offset map, and switch the read and write mode only after the new projection has caught up through that same barrier. This prevents lost or double-applied deltas during migration.</> },
              { title: "Eviction and TTL policy.", children: <>Retain hot post keys without TTL while active. Evict normal posts after 24 hours of inactivity to reclaim memory.</> },
            ]} />
            <p>Seed the 8 count shards with:</p>
            <Formula>{shardSeedFormula}</Formula>
            <p>Then add one to the first remainder shards.</p>
          </section>
          <section>
            <h3>Event Bus (Kafka)</h3>
            <p>
              The user facing API can respond after the user&apos;s state transition and durable event enqueue succeed. Secondary operations including Cassandra persistence, aggregate count projection, recent liker indexing, creator notification delivery, and analytics ingestion execute asynchronously through independent Kafka consumer groups. This keeps downstream processing off the request path while preserving a durable replay source.
            </p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Service Interfaces and Domain Types</h3>
            <p>
              The application layer exposes typed RPC interfaces for setting like state, querying user like status, fetching batch count totals, and retrieving recent liker profiles. Each state changing request carries an operation ID, and the operation ID in the request body must agree with the Idempotency-Key header. Retries can then return the original result instead of creating a second state transition. The 24-hour ledger TTL defines the guaranteed idempotency horizon.
            </p>
            <CodeBlock language="typescript" code={likeServiceApi} />
          </section>
          <section>
            <h3>Like and Unlike Endpoints</h3>
            <p>
              The like endpoint mutates user engagement state idempotently and returns the latest available aggregate like count for client side rendering. The response explicitly marks the count as eventually consistent.
            </p>
            <CodeBlock language="http" code={likeApi} />
          </section>
          <section>
            <h3>Check If Liked</h3>
            <p>
              Verifies whether the authenticated user has previously liked a given post, routing by user ID to guarantee immediate read your writes accuracy.
            </p>
            <CodeBlock language="http" code={checkLiked} />
          </section>
          <section>
            <h3>Get Like Count (Batch)</h3>
            <p>
              Enables feed generation services to fetch the latest available like totals for up to several hundred posts in a single round trip. These aggregate values are eventually consistent.
            </p>
            <CodeBlock language="http" code={batchCount} />
          </section>
          <section>
            <h3>Get Recent Likers</h3>
            <p>
              Retrieves the most recent users who currently like a post using a paginated recent event index and exact state checks, along with the latest available aggregate count to support social proof displays.
            </p>
            <FlowList items={[
              { title: "Read candidates.", children: <>Read the newest entries from <code>recent_likers:&lt;post_id&gt;:&lt;event_shard&gt;</code> across all 8 Redis candidate shards in parallel.</> },
              { title: "Merge and paginate.", children: <>Merge candidates by <code>liked_at</code> and keep an opaque cursor containing the last timestamp plus per-shard positions.</> },
              { title: "Deduplicate.", children: <>Deduplicate candidate <code>user_id</code> values in memory.</> },
              { title: "Check authoritative state.", children: <>Point-check current state using <code>like_state_by_post_bucket</code> and <code>user_bucket = hash(user_id) % 1024</code>.</> },
              { title: "Keep current likers.", children: <>Keep only users whose current state is liked. Unlike events remain in history but never appear as current recent likers.</> },
              { title: "Fill the page.", children: <>If fewer than the requested page size remain, continue into older hour buckets across the 64 Cassandra event shards until enough users are collected or the seven-day retention horizon is reached.</> },
              { title: "Return the result.", children: <>Return the latest available aggregate count plus the next cursor.</> },
            ]} />
            <p>The recent event index is a read optimization. Exact current user state remains authoritative, so stale or duplicate history cannot make an unliked user appear as currently liking the post.</p>
            <CodeBlock language="http" code={recentLikers} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>Redis: Real Time In Memory Storage</h3>
            <p>
              Normal posts use a single integer counter key, whereas viral posts partition counts across 8 sub-keys (<code>:0</code> through <code>:7</code>) once write velocity exceeds 1,000 likes per minute. Exact user state and retry records are kept on user scoped Redis shards, while a Bloom Filter can act only as a memory efficient prefilter for mega-post membership checks after backfill is complete.
            </p>
            <CodeBlock language="redis" code={redisDataModel} />
          </section>
          <section>
            <h3>Cassandra: Durable Source of Truth</h3>
            <p>
              Cassandra stores durable current like state, the durable operation ledger, and append only like event history using bounded partitions. Current state is bucketed by post_id and a deterministic user bucket for point lookups. Recent events are bucketed by hour and event shard for ordered recent reads, and recent liker pagination scans the newest required buckets with exact current state checks. Aggregate counts are stored as reconciled snapshots rather than Cassandra counters so they can be rebuilt from durable state and a matching Kafka partition offset map.
            </p>
            <CodeBlock language="sql" code={cassandraLikes} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <ContentTable
          headers={["Concern", "Solution"]}
          rows={[
            { concern: "Redis node crash", solution: "Use Redis Cluster across AZs. Rebuild user like-state cache and hot count projections from Cassandra state plus replay from the durable Kafka offset map after failover. Do not treat Redis replicas as the only durable source." },
            { concern: "Duplicate like submissions", solution: "Use operation_id plus an atomic user scoped state transition in Redis, reject idempotency key reuse with a different request fingerprint, and deduplicate durable events by operation_id and ordered operation_seq. Bloom Filter results are never authoritative." },
            { concern: "Count drift between layers", solution: "Run periodic reconciliation from authoritative Cassandra like state or a verified snapshot plus its Kafka offset map, compare with Redis shard SUMs, and repair drift above 0.1%." },
            { concern: "Hot post overloads single node", solution: "Promote viral posts to 8 counter shards, use deterministic user based shard placement, and optionally batch effective deltas at the service layer." },
            { concern: "Kafka consumer lag", solution: "Serve low latency state and count reads from Redis while consumers catch up. Alert at >30s lag and retain Kafka long enough to replay safely from durable offsets." },
          ]}
        />
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Count Display Formatting</h3>
            <p>
              Client applications format large numbers into abbreviated strings, which naturally masks minor eventual consistency drift between Redis cache shards and persistent storage.
            </p>
            <ContentTable
              headers={["Threshold range", "Display format", "Example display"]}
              rows={[
                { range: "< 1,000", format: "Exact integer", example: "\"842\"" },
                { range: "1,000 - 999,999", format: "Thousands (K)", example: "\"15.2K\"" },
                { range: "1,000,000 - 999M", format: "Millions (M)", example: "\"1.5M\"" },
                { range: "1,000,000,000+", format: "Billions (B)", example: "\"1.2B\"" },
              ]}
            />
            <p>Because UI formatting rounds counts to three significant digits, a drift of ±100 likes is imperceptible to end users.</p>
          </section>
          <section>
            <h3>Celebrity Notification Batching</h3>
            <p>
              When a celebrity post attracts 1M likes per minute, individual push alerts would overwhelm client devices and mobile push gateways. The system groups notifications into dynamic time window digests based on engagement velocity.
            </p>
            <ContentTable
              headers={["Cumulative likes", "Notification delivery policy"]}
              rows={[
                { likes: "1 - 10 likes", policy: "Send real time individual push alerts (\"Alice liked your post\")" },
                { likes: "11 - 100 likes", policy: "Batch every 5 minutes (\"42 people liked your post\")" },
                { likes: "101 - 1,000 likes", policy: "Batch every 15 minutes (\"850 people liked your post\")" },
                { likes: "1,000+ likes", policy: "Hourly digest notification (\"1.2M people liked your post\")" },
              ]}
            />
          </section>
          <section>
            <h3>Related Problems</h3>
            <p>
              The <Link prefetch={false} href="/system-design/problems/35-live-likes-reactions" className="content-internal-link">Live Likes &amp; Reactions</Link> system focuses on live-streaming broadcasts that require 500ms batched deltas over WebSockets, client animation sampling, and high throughput reaction ingestion. In contrast, this design targets static post feeds through tiered ingestion paths, distributed counter sharding, and durable Cassandra persistence. While both architectures rely on Redis atomic increments, they diverge significantly in real time broadcast fan out and memory trade-offs for user deduplication.
            </p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <p>
              Structure the discussion by starting with single row database bottlenecks before introducing tiered write paths and counter sharding.
            </p>
            <ul>
              <li>
                <strong>25-Minute Interview Strategy</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Prioritize tiered write paths and counter sharding before exploring staff-level multi region or Bloom Filter trade-offs.</p>
                <ul className="minute-cut-list">
                  <li>Core Requirements and Bottlenecks of Relational Counters (5 min)</li>
                  <li>Tiered Ingestion Architecture: Normal vs Hot Posts (6 min)</li>
                  <li>Counter Sharding Across Redis Keys (5 min)</li>
                  <li>Deduplication: Exact Redis state vs Bloom Filter vs Cassandra (5 min)</li>
                  <li>Read Your Writes Guarantees and Cache Warming (4 min)</li>
                </ul>
              </li>
              <li>Start with the naive <code>UPDATE like_count = like_count + 1</code> pattern and explain why single row lock contention exhausts the database connection pool at 1M writes per second.</li>
              <li>Introduce tiered ingestion paths that use the same durable Kafka event path for normal and hot posts, with one counter projection for normal posts and 8 sharded counter projections for hot posts detected by like velocity.</li>
              <li>Shard hot counters into 8 Redis keys when single key write throughput saturates an individual Redis node.</li>
              <li>Reference <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">Redis Patterns for Interview Systems</Link> to explain atomic increments and distributed caching mechanics.</li>
              <li>Explain deduplication trade-offs using exact user scoped Redis state for smaller workloads, Bloom Filter prefiltering for mega-posts with 100M+ likes, and Cassandra as the durable source of truth. A Bloom Filter positive is never sufficient to reject a like.</li>
              <li>Separate read your writes guarantees, which ensure the acting user immediately sees their filled heart icon, from eventual aggregate count display.</li>
              <li>Describe proactive cache warming when celebrity posts enter follower feeds to prevent thundering herd cache misses.</li>
              <li>Batch celebrity push notifications into aggregated digests once cumulative likes exceed 1,000 to avoid overwhelming creator devices.</li>
              <li>Emphasize the common pitfall of relying on transactional relational counters or synchronous fan out for viral social media content.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Redis SET vs Bloom Filter vs Cassandra-Only Dedup</h3>
            <p>
              Selecting the appropriate deduplication strategy requires balancing memory consumption against accuracy and latency requirements.
            </p>
            <ContentTable
              headers={["Approach", "Memory assumption", "Accuracy", "Latency assumption", "Best For"]}
              rows={[
                { approach: "Redis SET reference", memory: "16 MB", accuracy: "100% exact", latency: "< 1 ms", best: "Legacy or small-post membership sets" },
                { approach: "Bloom Filter prefilter", memory: "125 MB per 100M entries", accuracy: "~99% membership estimate and not authoritative", latency: "< 1 ms", best: "Mega-posts as a negative-membership prefilter" },
                { approach: "Cassandra exact state", memory: "Disk", accuracy: "100% exact", latency: "~5 ms (illustrative)", best: "Durable fallback and reconciliation" },
                { approach: "Hybrid ⭐", memory: "Redis state + BF prefilter for large posts", accuracy: "Exact state with approximate prefilter", latency: "< 1 ms cache path", best: "Production systems at scale" },
              ]}
            />
            <p>Latency and memory values are illustrative planning assumptions. Actual Redis and Cassandra performance depends on hardware, topology, request shape, replication, and workload.</p>
          </section>
          <section>
            <h3>Why Not PostgreSQL for Likes?</h3>
            <p>
              Relational databases fail under viral engagement workloads because row locking on shared counter records creates severe transaction bottlenecks.
            </p>
            <ContentTable
              headers={["Store", "Behavior at celebrity scale"]}
              rows={[
                { store: "Relational Database (PostgreSQL)", behavior: "At 1M likes/sec, row-level locking on one shared counter row creates severe contention. The exact sustainable limit is workload-dependent, so ~10K writes/sec is an illustrative capacity point rather than a universal PostgreSQL limit. Running COUNT(*) across 100M like records requires scanning or maintaining expensive indexes unless a materialized counter is maintained separately." },
                { store: "Distributed NoSQL (Cassandra)", behavior: "Partitioned writes avoid a single shared relational row lock, but the workload must still be modeled around bounded partitions and predictable access paths. Current like state is bucketed by post_id and a user bucket, so a celebrity post does not create one unbounded Cassandra partition. Point lookups use post_id + user_bucket + user_id. Aggregate counts come from Redis projections and durable count snapshots rather than a COUNT(*) scan." },
              ]}
            />
            <p>The recommended hybrid architecture uses user-scoped Redis state for immediate read your writes, Kafka for the durable event path, Cassandra for authoritative current state and recent event history, and Redis for low latency aggregate count projections.</p>
          </section>
        </div>
      ),
    },
  ],
};
