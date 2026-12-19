import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Peak Reactions / sec (viral live event)", calculation: "Given (viral live event peak assumption)", value: "1,000,000" },
  { metric: "Avg Reactions / sec (active traffic)", calculation: "Given average active traffic rate during live streams. Daily volume is a separate planning assumption", value: "50,000" },
  { metric: "Base Reaction Payload Size", calculation: "Derived calculation basis", value: "50 bytes (user_id + content_id + type)" },
  { metric: "Write Throughput (Peak)", calculation: "Given (peak load assumption)", value: "50 MB/s" },
  { metric: "Active Live Events", calculation: "Derived", value: "10,000" },
  { metric: "Reactions per Event (Avg)", calculation: "Given (typical workload assumption)", value: "100,000" },
];

const dbComparisonHeaders = ["Approach", "Latency", "Accuracy", "Durability", "Best For"];
const dbComparisonRows = [
  { "Approach": "Redis HINCRBY ⭐", "Latency": "< 1 ms", "Accuracy": "Exact in Redis memory", "Durability": "Volatile (syncs periodically)", "Best For": "Real time viewer display updates" },
  { "Approach": "Cassandra aggregate snapshot", "Latency": "~5 ms", "Accuracy": "Exact after reconciliation", "Durability": "Highly durable", "Best For": "Persistent aggregate serving snapshot" },
  { "Approach": "Flink window aggregation", "Latency": "1 to 5 sec window", "Accuracy": "Exact within window when inputs are deduplicated", "Durability": "Highly durable output", "Best For": "Complex analytics by region and time" },
  { "Approach": "HyperLogLog (HLL)", "Latency": "< 1 ms", "Accuracy": "~0.81% error rate", "Durability": "Volatile", "Best For": "Unique reactor count (approximate)" }
];

const hotCounterRedisCode = `# Redis serving counters materialized by the Reaction Aggregator
Write on each Redis shard:
  HINCRBY reaction_count:{content_id:<shard>} heart 1
  HINCRBY reaction_count:{content_id:<shard>} laugh 1

Read:
  HGETALL reaction_count:{content_id:<shard>}
  # Returns the shard local counts for each reaction type

Important:
  - The aggregator applies add, remove, and type change mutations with one Lua transition.
    Reaction state and counter deltas change atomically on the same Redis shard.
  - For sharded counters, read and sum all N content shards for the displayed total.
  - Redis is the low latency serving layer. Kafka remains the durable accepted event stream.
  - A promoted stream keeps its shard count stable for the event lifetime, or uses a versioned
    mapping during migration so a user mutation cannot move to a different state shard.`;

const cassandraPersistenceCode = `-- Layer 2: Cassandra persistent state
Write:
  -- Kafka db-writer flushes accepted state every 5 seconds using bounded micro-batches.
  -- shard_id = hash(user_id) % N for a hot stream. Use N=1 for a normal stream and N=128
  -- for a mega-stream with tens of millions of reactors to keep durable partitions bounded.
  INSERT INTO user_reactions (content_id, shard_id, user_id, type, action_id, action_seq, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?);

  -- The Kafka key preserves ordering for one user within a content shard. The stream processor
  -- tracks the latest action_seq for that user and discards stale or duplicate actions before
  -- issuing the Cassandra upsert. This avoids an LWT on every hot-stream write.
  UPDATE user_reactions
  SET type = ?, action_id = ?, action_seq = ?, updated_at = ?
  WHERE content_id = ? AND shard_id = ? AND user_id = ?;

  -- Derive aggregate deltas only from accepted current-state transitions rather than trusting
  -- an event's previousType field. reaction_counts is a rebuildable materialized snapshot.
  -- Store absolute snapshot values rather than non-idempotent counter increments. Guard each
  -- snapshot write with a monotonically increasing snapshot_seq so an older batch cannot overwrite
  -- a newer snapshot when multiple persistence workers handle the same content_id.
  -- If a worker crashes during a batch, replay retained Kafka events or rebuild counts from
  -- user_reactions and resume from the last committed consumer offset.
  -- user_reactions remains the durable current-state source of truth.`;

const fastDedupCode = `# Atomic reaction state transition in Redis
State key:
  reaction_state:{content_id:<shard>}
Field:
  user_id
Value:
  { type, action_seq, action_id }

For each accepted Kafka event, one Lua script on that shard:
  1. Reads the current reaction type, action_seq, and action_id.
  2. If action_id was already applied, returns the prior result without changing counters.
  3. Ignores the mutation when action_seq is not newer than the stored value.
  4. For a first reaction, increments the new type and total.
  5. For a type change, decrements the old type and increments the new type.
  6. For removal, decrements the current type and total, then clears the reaction type.
  7. Stores action_id, type, and action_seq atomically with the counter delta.

# Durable current state in Cassandra
Schema:
  PRIMARY KEY: ((content_id, shard_id), user_id)
  Columns: type, action_id, action_seq, updated_at
  Behavior: Persist the latest accepted reaction state. The stream processor rejects stale
  action_seq values before the Cassandra upsert.`;

const realTimeBroadcastCode = `# Aggregated Delta Broadcasting for Live Streams
WindowDuration: 500ms
AggregatedPayload:
  content_id: "live-456"
  window_seq: 1842
  deltas:
    heart: 342
    laugh: 89
    wow: 23
  total: 1523400

BroadcastMechanism:
  - Aggregator consumes accepted Kafka events, applies Redis state, and emits one frame per content_id per window.
  - WebSocket gateways push the frame to their local viewers for that stream.
  - Clients use total for the displayed count and delta values for animation.
  - Clients discard duplicate window_seq values, detect gaps, and refresh a full count snapshot when needed.
  - Client renders a random sample of 5 floating emojis rather than all 342 items.`;

const liveReactionsApiInterface = `export type UUID = string;
export type ContentId = UUID;
export type UserId = UUID;
export type ActionId = UUID;
export type ActionSequence = number;
// Monotonic per user and content item.

export type ReactionType = "heart" | "laugh" | "wow" | "sad" | "angry";

export interface ReactionMutationRequest {
  contentId: ContentId;
  type: ReactionType | null;
  actionId: ActionId;
  actionSeq: ActionSequence;
}

export interface ReactionRequest {
  contentId: ContentId;
  type: ReactionType;
  actionId: ActionId;
  actionSeq: ActionSequence;
}

export interface ReactionCounts {
  heart: number;
  laugh: number;
  wow: number;
  sad: number;
  angry: number;
  total: number;
}

export interface ReactionResponse {
  accepted: boolean;
  contentId: ContentId;
  currentCounts: Partial<Record<ReactionType, number>>;
  currentType: ReactionType | null;
  acceptedActionSeq: ActionSequence;
  countsIncludeAcceptedAction: boolean;
}

export interface WebSocketDeltaFrame {
  type: "reaction_update";
  contentId: ContentId;
  windowSeq: number;
  deltas: Partial<Record<ReactionType, number>>;
  total: number;
  timestamp: number;
}

export interface LiveReactionsService {
  emitReaction(userId: UserId, request: ReactionRequest): Promise<ReactionResponse>;
  removeReaction(userId: UserId, request: Omit<ReactionMutationRequest, "type">): Promise<ReactionResponse>;
  getReactionCounts(contentId: ContentId): Promise<ReactionCounts>;
  broadcastDeltas(contentId: ContentId, frame: WebSocketDeltaFrame): Promise<void>;
}`;

const reactApiCode = `POST /api/v1/reactions
Content-Type: application/json
Idempotency-Key: action-uuid-123

{
  "content_id": "post-123",
  "type": "heart",
  "action_id": "action-uuid-123",
  "action_seq": 42
}

HTTP/1.1 202 Accepted
Content-Type: application/json

{
  "accepted": true,
  "current_counts": { "heart": 15235, "laugh": 3421 },
  "current_type": "heart",
  "accepted_action_seq": 42,
  "counts_include_accepted_action": false
}

# current_counts is the latest materialized serving snapshot and may exclude this accepted action.`;

const removeApiCode = `DELETE /api/v1/reactions?content_id=post-123&action_id=action-uuid-124&action_seq=43
Idempotency-Key: action-uuid-124

HTTP/1.1 202 Accepted
Content-Type: application/json

{
  "accepted": true,
  "current_counts": { "heart": 15234, "laugh": 3421 },
  "current_type": null,
  "accepted_action_seq": 43,
  "counts_include_accepted_action": false
}`;

const getCountsApiCode = `GET /api/v1/reactions/counts?content_id=post-123

HTTP/1.1 200 OK
Content-Type: application/json

{
  "heart": 15234,
  "laugh": 3421,
  "wow": 892,
  "total": 19547
}`;

const wsPushCode = `// Server pushes an aggregated frame over WebSocket every 500ms:
{
  "type": "reaction_update",
  "content_id": "live-456",
  "window_seq": 1842,
  "deltas": { "heart": 342, "laugh": 89 },
  "total": 1523400,
  "timestamp": 1760000000123
}`;

const cassandraReactionsSchema = `-- Durable current reaction state
CREATE TABLE user_reactions (
    content_id  UUID,
    shard_id    SMALLINT,
    user_id     UUID,
    type        TEXT,       -- heart, laugh, wow, sad, angry, or NULL when removed
    action_id   UUID,
    action_seq  BIGINT,
    updated_at  TIMESTAMP,
    PRIMARY KEY ((content_id, shard_id), user_id)
);

-- Persisted aggregate reaction counts. This table is rebuildable from user_reactions.
CREATE TABLE reaction_counts (
    content_id UUID PRIMARY KEY,
    heart       BIGINT NOT NULL,
    laugh       BIGINT NOT NULL,
    wow         BIGINT NOT NULL,
    sad         BIGINT NOT NULL,
    angry       BIGINT NOT NULL,
    total        BIGINT NOT NULL,
    snapshot_seq BIGINT NOT NULL
    -- Monotonic snapshot version. Older snapshots must not overwrite newer ones.
);`;

const kafkaEventDesign = `Topic: reactions
Partitions: 128
PartitionKey: normal streams use content_id, while hot streams use content_id + hash(user_id) % N
  Normal streams keep all events for a content item ordered on one partition.
  Hot streams spread one content item across N partitions while preserving per user ordering.
  Hot stream shard count N is fixed for the stream generation. If N changes, use a versioned routing
  mapping and controlled migration so a user's mutations do not move between ordering domains.
Retention: 24 hours (high volume streaming telemetry)
ReplicationFactor: 3
MinInSyncReplicas: 2

Producer:
  Config: enable.idempotence=true, acks=all
  Payload:
    eventId: string
    actionId: string
    actionSeq: int64
    userId: string
    contentId: string
    previousType: "heart" | "laugh" | "wow" | "sad" | "angry" | null
    type: "heart" | "laugh" | "wow" | "sad" | "angry" | null
    action: "add" | "remove" | "change"
    timestamp: int64

ConsumerGroups:
  1. shard-aggregator:
     Window: 500ms tumbling window
     Action: Apply atomic Redis state transitions and form partial deltas per content_id and Kafka shard
     Note: For hot streams, user hash sharding keeps one user's mutations ordered while spreading event load.
  2. content-window-merger:
     Window: 500ms tumbling window
     Action: Merge shard partials by content_id and publish one windowed frame to Redis Pub/Sub
     Note: The merge stage handles a small number of partials rather than the full 1M events/sec input
     Ordering: Emits monotonically increasing window_seq values per content_id so clients can detect gaps.
  3. db-writer:
     Window: 5 second tumbling flush using bounded micro-batches
     Action: Apply only newer action_seq state transitions to Cassandra and refresh the rebuildable aggregate snapshot
     Ordering: Serialize snapshot publication per content_id or guard low-frequency snapshot writes with snapshot_seq
  4. analytics:
     Action: Sink the event stream to ClickHouse for historical analytics

Paths:
  Sync: Validate request, publish the accepted event to Kafka, return ACK after Kafka acceptance (< 50ms target)
  Async: Shard aggregators apply Redis state and form 500ms partial deltas. A merge stage combines partials into one content_id window before WebSocket push, while db-writer persists current state to Cassandra.
  Reliability: Replayed events are ignored by action_id or stale action_seq checks. Kafka producer idempotence prevents duplicate producer records, while consumer state checks handle at least once delivery.
  DLQ: Route to reactions-dlq after 3 failures, alert operators, and replay after the underlying issue is fixed`;

export const content: ProblemContent = {
  slug: "35-live-likes-reactions",
  quickCard: {
    kind: "hld",
    archetype: "A burst of 1M reactions per second where viewers only need 500ms count deltas, so Kafka and an atomic Redis aggregator absorb writes and WebSocket carries batched frames.",
    decisions: [
      { choice: "Acknowledge after Kafka accepts the event", why: "The sync path only validates and publishes, targeting under 50ms. Cassandra and broadcast run async and Kafka keeps events for replay." },
      { choice: "500ms tumbling windows pushed via Redis Pub/Sub", why: "One delta frame per `content_id` replaces 1M individual pushes. Each gateway pushes to its local viewers only." },
      { choice: "Lua transition keyed by `action_id` and `action_seq`", why: "Add, remove and type change update state and counters atomically. Retries and stale actions become no ops." },
      { choice: "Sharded sub-counters plus 100ms batching", why: "Batching alone still targets one Redis shard. Pick the shard by `hash(user_id) % 8` and sum on read." },
      { choice: "Cassandra current state flushed every 5 seconds", why: "`user_reactions` is the durable truth. `reaction_counts` is a rebuildable snapshot guarded by `snapshot_seq`." },
    ],
    numbers: [
      { label: "peak reactions per second", value: "1,000,000" },
      { label: "peak ingestion bandwidth", value: "50 MB/s" },
      { label: "reaction ACK p99 target", value: "< 50ms" },
      { label: "broadcast freshness target", value: "< 1 second end to end" },
    ],
    failures: [
      { what: "A viral stream overloads one Redis shard", fix: "Enable in process batching, split the counter into sub-counters, and scale the WebSocket gateway pool." },
      { what: "The Reaction Aggregator crashes mid-stream", fix: "Restart from the Flink checkpoint and replay Kafka. State checks stop double counts and `window_seq` lets clients drop duplicate frames." },
      { what: "Redis dedup memory runs out on a 50M reactor stream", fix: "Use an advisory Bloom filter, verify its hits against exact state, and expire dedup keys 24 hours after the event." },
    ],
    followUps: [
      "A client misses a WebSocket frame. How does it recover the right count?",
      "Redis loses a node mid-stream. How do you rebuild counters and per user state?",
      "How do you keep floating emoji animations smooth when 342 reactions land in one window?",
    ],
  },
  category: "realtime-systems",
  difficulty: "medium",
  companies: ["Meta", "ByteDance", "Twitter", "LinkedIn"],
  relatedConcepts: ["31-system-design-interview-patterns", "13-redis-patterns-for-interview-systems", "03-network-protocols-http-grpc-websocket-dns", "09-sharding-and-partitioning", "39-real-time-delivery-websocket-sse-and-polling"],
  seniorDepth: {
    "slug": "35-live-likes-reactions",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Cover the write/broadcast mismatch: 1M reactions/sec in, but viewers only need 500ms batched deltas. Kafka accepted events + Redis aggregation is the core loop.",
      "arch50": "Add WebSocket gateway scaling, hot key sharding, and Bloom filter dedup for mega streams.",
      "arch75": "Staff: animation sampling, toggle race handling, and cost of 50 GB/day reaction storage."
    },
    "preamble": {
      "prompt": "Design a live reaction system for streaming events. Viewers tap emoji reactions during a live stream, see counts update in real time, and watch floating reaction animations on screen.",
      "clarifyingQuestions": [
        {
          "question": "Is this for live streams only, or also static posts?",
          "why": "Live streams have a WebSocket broadcast path and much higher peak throughput than static posts."
        },
        {
          "question": "Do we broadcast every individual reaction, or just count updates?",
          "why": "1M individual emoji events/sec will melt the WebSocket layer. Batched deltas every 500ms is the realistic path."
        },
        {
          "question": "Can a user change their reaction type (heart to laugh)?",
          "why": "Reaction changes need an atomic state transition that can decrement the previous type, increment the new type, reject stale action sequences, and remain safe across retries."
        },
        {
          "question": "How many concurrent viewers on a peak stream?",
          "why": "10M viewers x 1 reaction each in 10 seconds = 1M reactions/sec. That drives the entire aggregation design."
        }
      ],
      "inScope": [
        "High throughput reaction ingestion (1M+/sec)",
        "Buffered counter aggregation (500ms windows)",
        "WebSocket broadcast of batched deltas",
        "Floating emoji animation sync",
        "Per user dedup (one reaction per content item)"
      ],
      "outOfScope": [
        "Static post likes at celebrity scale (covered in Like Count for High-Profile Posts)",
        "Full ML ranking model training pipeline",
        "Direct messaging / chat",
        "Ad insertion and monetization"
      ],
      "assumptions": [
        "Peak 1M reactions/sec during viral streams (Super Bowl scale)",
        "Persisted counts can lag 1 to 5 seconds, while the live Redis serving count updates on the 500ms aggregation cadence",
        "Each accepted mutation carries a unique action_id and a monotonic action_seq for the user and content item",
        "99.99% availability, where brief broadcast lag during an aggregator restart remains acceptable while acknowledged Kafka events remain available for replay and durable persistence"
      ]
    },
    "probes": [
      {
        "question": "Why not write every reaction directly to the database?",
        "answer": "At 1M reactions/sec, individual database writes are too expensive for the live path. The synchronous request publishes an accepted event to Kafka and acknowledges the client without waiting for Cassandra. The aggregator consumes Kafka, applies atomic Redis state transitions, batches events into 500ms windows, and publishes one delta frame per content_id to WebSocket clients. The db-writer flushes durable current reaction state to Cassandra every 5 seconds. You trade synchronous database persistence for a fast viewer experience while Kafka preserves acknowledged events for replay.",
        "level": "senior"
      },
      {
        "question": "How does the 500ms aggregation window work?",
        "answer": "The Reaction Aggregator (Flink or custom worker) consumes Kafka, applies the atomic Redis state transition for each accepted action, groups accepted deltas by content_id in a 500ms tumbling window, and sums them: {heart: +342, laugh: +89}. It publishes one windowed frame to the Redis Pub/Sub channel reactions:{content_id}. WebSocket gateways subscribed to that channel push the frame to their local viewers. Viewers animate 5 sample emojis from the delta rather than all 342.",
        "level": "senior"
      },
      {
        "question": "How do you scale WebSocket gateways for 10M viewers?",
        "answer": "Each gateway holds ~100K connections, so 10M viewers require ~100 gateway instances under the diagram assumption. Viewers for one stream are distributed across a deterministic gateway shard set using a key such as hash(content_id, viewer_id), rather than routing every viewer of the stream to one gateway. Every gateway serving that stream subscribes to the content_id Pub/Sub channel and pushes each 500ms frame only to its local viewers. A viewer reconnects with the latest window_seq and fetches a fresh count snapshot if a frame gap is detected.",
        "level": "senior"
      },
      {
        "question": "What happens when a user rapidly toggles between liking, unliking, and liking again?",
        "answer": "Set membership alone cannot preserve user intent when mutations arrive out of order. Each mutation carries a unique action_id and a monotonic action_seq. One Redis Lua transition reads the current state, ignores retries or stale action_seq values, and atomically applies the new reaction type and counter delta. A Like, Unlike, Like sequence with action_seq values 1, 2, and 3 therefore ends with a heart reaction even if packet 3 arrives first. Cassandra stores the latest accepted type and action_seq for durable state and ignores stale updates. Multiple devices are serialized at the user/content boundary so one accepted ordering is authoritative.",
        "level": "staff"
      },
      {
        "question": "How do you handle dedup memory on a stream with 50M unique reactors?",
        "answer": "Storing 16 bytes of UUID payload alone for 50M users requires ~800 MB, and actual Redis set memory is higher because of object overhead. The architecture can reduce the auxiliary membership structure to approximately 93 MB with a Bloom filter at 15 bits per element. The Bloom filter is only an advisory front gate, not the source of truth. A Bloom hit is verified against exact current reaction state before a first reaction is rejected, and exact Redis state remains available for active users whose type changes or removals need atomic transitions. Cold exact state can be verified from Cassandra. If exact state is unavailable or still catching up, the mutation is deferred or retried rather than decided from the Bloom result alone. The live stream deduplication state expires after 24 hours, while durable current reaction state remains in Cassandra.",
        "level": "staff"
      },
      {
        "question": "What breaks first at 10x reaction traffic?",
        "answer": "The single Redis counter for reaction_count:{content_id} becomes a hot key when one shard receives every HINCRBY for a viral stream. In process batching reduces command volume first, but batching alone still targets the same Redis shard. The production mitigation is to combine 100ms batching with sharded counters chosen by hash(user_id), then sum the shard values on reads. Operators monitor per content_id QPS and promote streams to sharded Redis counters and a multi partition Kafka key when traffic exceeds 100,000 reactions per second on one Redis shard or partition.",
        "level": "senior"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: MVP for low traffic streams",
        "description": "A single Reaction Service writes reaction state to Redis and PostgreSQL synchronously, while the WebSocket gateway pushes individual reaction events. This design supports live streams with fewer than 10,000 viewers.",
        "components": [
          "Monolith Reaction Service",
          "PostgreSQL",
          "Redis",
          "WebSocket gateway (single instance)"
        ],
        "trigger": "A stream reached 50,000 viewers, causing individual WebSocket broadcasts to saturate gateway CPU capacity."
      },
      {
        "phase": "Phase 2: Aggregation layer for 100K to 1M viewers",
        "description": "Introduces Kafka and a dedicated Reaction Aggregator with 500ms tumbling windows. Cassandra replaces PostgreSQL for persistent reaction storage, while Redis Pub/Sub feeds batched deltas to WebSocket gateways. Accepted reaction events are retained in Kafka so the asynchronous persistence path can replay after worker failure.",
        "components": [
          "Kafka (reactions topic)",
          "Reaction Aggregator (500ms windows)",
          "Cassandra (user_reactions, reaction_counts snapshot)",
          "Redis Pub/Sub + WebSocket gateway pool"
        ],
        "trigger": "A viral stream reached 1,000,000 reactions per second, saturating the single Redis node hosting the counter hash key."
      },
      {
        "phase": "Phase 3: Mega stream scale for 10M or more viewers",
        "description": "Employs hot key counter sharding, stable hot stream routing, Bloom filter deduplication, in process write batching at the Reaction Service, and client side animation sampling.",
        "components": [
          "Sharded Redis counters",
          "Bloom filter dedup",
          "100+ WebSocket gateway instances",
          "ClickHouse analytics"
        ],
        "trigger": "Multiple concurrent mega streams exceeded Redis memory capacity for deduplication sets."
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Reaction ACK p99 latency",
          "target": "< 50ms",
          "rationale": "Users expect immediate feedback when tapping an emoji, so the API waits only for validation and Kafka acceptance rather than Cassandra persistence or WebSocket broadcast."
        },
        {
          "metric": "Broadcast freshness",
          "target": "< 1 second end to end",
          "rationale": "Encompasses the 500ms aggregation window, Redis Pub/Sub distribution, WebSocket client push, and client frame handling."
        },
        {
          "metric": "Reaction service availability",
          "target": "99.99%",
          "rationale": "Maintains critical user engagement during live streaming events."
        },
        {
          "metric": "Cassandra write lag",
          "target": "< 10s consumer lag",
          "rationale": "Redis maintains real time serving state while Cassandra persists the accepted current state asynchronously."
        }
      ],
      "incidents": [
        {
          "scenario": "Halftime reaction spike during major sporting event",
          "detection": "Per-key Redis QPS on reaction_count:{content_id} exceeds 100,000 requests per second while gateway connection counts approach capacity limits.",
          "mitigation": "Enable in process batching, shard the counter hash into sub-counters, and scale the WebSocket gateway pool horizontally."
        },
        {
          "scenario": "Reaction Aggregator crash mid-stream",
          "detection": "WebSocket clients stop receiving deltas while Kafka consumer lag grows continuously.",
          "mitigation": "Restart the aggregator from the latest Flink checkpoint and replay Kafka events. Redis action_id and action_seq checks make the state transition idempotent, so replay cannot double increment serving counters. Clients use window_seq to discard duplicate frames and refresh the full count if a frame gap is detected."
        },
        {
          "scenario": "Redis deduplication set memory exhaustion",
          "detection": "Redis memory alert triggers on reacted:{content_id} keys exceeding 500 MB.",
          "mitigation": "Switch the stream to advisory Bloom filter deduplication, verify Bloom hits against exact state, and apply a 24 hour TTL to active stream deduplication keys after the event concludes."
        }
      ],
      "costDrivers": [
        "Reaction storage: 1B reactions per day at a 50 byte logical payload is ~50 GB per day before Cassandra storage overhead and replication.",
        "WebSocket gateway infrastructure: approximately 100 instances required to host 10M concurrent viewer connections.",
        "Kafka ingestion capacity: 1M events per second peak with 50 MB/s network ingestion bandwidth."
      ],
      "multiRegion": "Live streams are deployed in the region closest to the event CDN edge to minimize latency. Cross-region replication is reserved strictly for analytical aggregation into ClickHouse."
    }
  },
  title: "Design Live Likes & Reactions",
  order: 35,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Scope live reactions with your interviewer by discussing real time broadcasting, per user deduplication, and whether floating emoji animations are required for this round.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In an interview setting, distinguish this real time streaming problem from <Link prefetch={false} href="/system-design/problems/42-like-count-high-profile" className="content-internal-link">Like Count for High-Profile Posts</Link>, because live viewer broadcast latency takes precedence over audit grade transactional accuracy.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel mb-4">
            <p className="text-sm">
              For live streaming environments, the primary architectural focus is real time reaction broadcast with under one second count delivery across millions of concurrent viewers. For static posts and celebrity-scale like counters where audit durability and write behind reconciliation dominate, refer to <Link prefetch={false} href="/system-design/problems/42-like-count-high-profile" className="content-internal-link">Like Count for High-Profile Posts</Link>.
            </p>
          </div>
          <ul>
            <li><strong>React to content</strong>: Allow users to emit live reactions (❤️ 😂 😮 😢 😡) to posts, videos, or active live streams.</li>
            <li><strong>Real time count</strong>: Display reaction counts that update through 500ms aggregated broadcast windows for all active viewers.</li>
            <li><strong>Reaction animations</strong>: Render floating reaction emojis on live streaming screens in real time.</li>
            <li><strong>Toggle reactions</strong>: Allow users to change or withdraw their reaction immediately.</li>
            <li><strong>Aggregate totals</strong>: Show the cumulative total counts grouped per reaction type (e.g., 1.2K ❤️, 300 😂).</li>
            <li><strong>Deduplication</strong>: Restrict every user to exactly one reaction per content item.</li>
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
          <p>Under one second broadcast latency and over one million reactions per second at peak represent the primary non functional requirements. The Redis serving count updates on the 500ms aggregation cadence, while Cassandra durable state can lag by a few seconds because persistence is asynchronous.</p>
          <ul>
            <li><strong>Ultra low latency</strong>: Broadcast reaction updates to all viewers within 1 second.</li>
            <li><strong>High throughput</strong>: Support over 1M reactions per second during peak viral streams.</li>
            <li><strong>Eventual consistency</strong>: Cassandra persistence can lag a few seconds, while the live Redis serving count remains responsive during the event.</li>
            <li><strong>High availability</strong>: 99.99% availability because reactions drive live engagement during events.</li>
            <li><strong>Idempotency</strong>: Repeated taps and retries must not duplicate counts.</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <div className="stack-md">
          <p>Viral live streams cause massive spikes in reaction volume, making it essential to size WebSocket fan out and counter aggregation before constructing the high level architecture diagram.</p>
          <CapacityTable rows={capacityRows} />
          <CodeBlock language="yaml" code={`I/O and Bandwidth Calculations:
  IngestionBandwidthPeak: "1,000,000 reactions/sec x 50 bytes = 50 MB/s incoming bandwidth"
  DailyAggregateCounts:
    ActiveEvents: 10,000
    ReactionsPerEvent: 100,000
    TotalReactionsPerDay: "1 Billion reactions per day"
    StoragePerDay: "1 Billion x 50 bytes = 50 GB storage space needed per day (raw persistence)"`} />
        </div>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            Clients submit reaction mutations over HTTP POST, while WebSocket carries the live count deltas back to viewers. The Reaction Service validates each mutation, publishes the accepted event to Kafka, and returns the acknowledgement without waiting for Cassandra or WebSocket broadcast. The hot path therefore avoids relational database latency and avoids a Redis plus Kafka dual write. Shard aggregators consume Kafka, apply atomic Redis state transitions, and form partial deltas in 500ms windows. A merge stage combines those partials into one logical content window and pushes frames to WebSocket gateways through Redis Pub/Sub. Cassandra persists the accepted current reaction state and rebuildable aggregate counters asynchronously every 5 seconds.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In an interview setting, emphasize that viewers need 500ms batched deltas rather than individual reaction pushes, stating this throughput mismatch before drawing component boxes.</p>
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
            <h3>Hot Counter Aggregation</h3>
            <p>
              Walk the reaction path from client tap to broadcast. Dedup and idempotency belong on the write path before counters increment. A viral stream can generate 1M reactions per second. Writing each one to the database with
              <code> UPDATE counters SET count = count + 1</code> locks rows and crashes the database within seconds.
              Redis HINCRBY or its sharded equivalent handles the serving count in memory, while Cassandra gets batched durable writes every 5 seconds.
            </p>
            <CodeBlock language="redis" code={hotCounterRedisCode} />
            <CodeBlock language="sql" code={cassandraPersistenceCode} />
          </section>

          <section>
            <h3>Deduplication</h3>
            <p>
              Each user has one current reaction per content item. The Redis state transition stores the current type and action_seq, so a type change decrements the old type and increments the new type atomically. Retries and stale actions become no ops. Cassandra stores the same current state under PRIMARY KEY ((content_id, shard_id), user_id), and a stale action_seq cannot overwrite a newer state. The aggregate snapshot is updated with absolute values and snapshot_seq so parallel persistence workers cannot publish an older snapshot over a newer one.
            </p>
            <CodeBlock language="redis" code={fastDedupCode} />
          </section>

          <section>
            <h3>Real Time Broadcast</h3>
            <p>
              Pushing 1M individual reaction events to 10M WebSocket clients is not feasible. The aggregator collects 500ms of events, sums them into one delta frame per content_id, and publishes it through Redis Pub/Sub. Clients use the frame total for the displayed count and the delta for animation. Pub/Sub is a best effort transport, so a missed frame is recovered by fetching a fresh count snapshot.
            </p>
            <CodeBlock language="yaml" code={realTimeBroadcastCode} />
          </section>

          <section>
            <h3>Animation Sync</h3>
            <p>
              Floating emoji animations are a visual effect, not a data contract. The client applies the full total for the displayed count but renders only 5 random emojis from the delta pool. This keeps the browser responsive even when reaction rates spike, and window_seq prevents stale frames from being applied twice.
            </p>
            <p>One million concurrent viewers reacting simultaneously creates 1M potential emoji animations/sec.</p>
            <h4>Client Side Sampling</h4>
            <ul>
              <li>Server sends a batched delta: <code>{`{ heart: +342, laugh: +89 }`}</code> together with <code>window_seq</code> and <code>total</code>.</li>
              <li>Client uses <code>total</code> as the displayed count and delta only for animation.</li>
              <li>Client randomly samples 5 floating emojis from the delta pool to animate smoothly.</li>
            </ul>
            <h4>Server Side Sampling</h4>
            <ul>
              <li>Aggregator includes a sample array of 10 user avatars for bubble bursts when required by the product.</li>
              <li>Remaining count is rendered as <code>+332 others</code>.</li>
            </ul>
            <h4>Timing</h4>
            <ul>
              <li>Aggregator dispatches batched deltas every 500ms.</li>
              <li>Client animation loop interpolates visual effects over the 500ms window.</li>
              <li>Messages carry server timestamps and <code>window_seq</code> values so clients can detect stale or missing frames.</li>
            </ul>
          </section>

          <section>
            <h3>Event Bus (Kafka)</h3>
            <p>
              Kafka decouples the fast acknowledgement path from persistence and broadcast. Normal streams can partition by content_id, while hot streams shard a content item across partitions using a user based shard key. The aggregator groups those events back by content_id and window, so a viral stream can use multiple Kafka partitions without requiring a total order across different users.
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
            <p>The API handles reaction submission, withdrawal, aggregate count lookups, and WebSocket delta distribution. Mutation endpoints acknowledge accepted Kafka events. Any returned counts are the latest materialized serving snapshot and may not yet include the accepted mutation.</p>
            <CodeBlock language="typescript" code={liveReactionsApiInterface} />
          </section>

          <section>
            <h3>1. React to Content</h3>
            <CodeBlock language="http" code={reactApiCode} />
          </section>

          <section>
            <h3>2. Remove Reaction</h3>
            <CodeBlock language="http" code={removeApiCode} />
          </section>

          <section>
            <h3>3. Retrieve Reaction Counts</h3>
            <CodeBlock language="http" code={getCountsApiCode} />
          </section>

          <section>
            <h3>4. WebSocket Live Updates</h3>
            <CodeBlock language="json" code={wsPushCode} />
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
            <h3>Redis Structure</h3>
            <CodeBlock language="redis" code={`# Sharded serving counters
Key:    reaction_count:{content_id:<shard>}
Type:   Hash
Fields: { "heart": 15234, "laugh": 3421, "angry": 88 }

# Current per user reaction state
Key:    reaction_state:{content_id:<shard>}
Type:   Hash
Field:  user_id
Value:  { type, action_seq, action_id }

# Optional advisory membership gate
Key:    reacted:{content_id:<shard>}
Type:   Set or Bloom Filter
TTL:    24 hours for live streams`} />
          </section>

          <section>
            <h3>Cassandra Schema Design</h3>
            <CodeBlock language="sql" code={cassandraReactionsSchema} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Concern Scenario", "Mitigation Strategy"]}
            rows={[
              { "Concern Scenario": "Redis Cluster Node Outage", "Mitigation Strategy": "Redis failover restores serving state when replicas are healthy. If serving memory is lost, rebuild counters and current reaction state from Cassandra and replay retained Kafka events for the missing interval." },
              { "Concern Scenario": "Double Counting / Retries", "Mitigation Strategy": "Atomic Redis Lua transitions use action_id and action_seq, while Cassandra ignores stale action_seq values. Aggregate counters remain rebuildable from the durable current state." },
              { "Concern Scenario": "Kafka Consumer Backlog", "Mitigation Strategy": "The live Redis serving path continues while persistence catches up. Operators alert on lag and scale the db-writer consumer group without blocking reaction acknowledgements. Acknowledged events remain retained in Kafka for replay." },
              { "Concern Scenario": "Redis Pub/Sub or WebSocket Gap", "Mitigation Strategy": "Clients track window_seq, ignore duplicate frames, detect gaps, and fetch a fresh count snapshot. Pub/Sub is treated as a transport for live deltas rather than durable state." }
            ]}
          />

          <section>
            <h3>1. Toggle Reaction Race Conditions ⭐</h3>
            <p>
              If a user rapidly taps Like, Unlike, and Like again, out of order packet delivery could corrupt the count.
              We use action_id and a monotonic action_seq to preserve user intent instead of relying on packet arrival order. The service treats the accepted sequence at the user and content serialization boundary as authoritative, including across multiple devices. The same sequence also makes retries safe:
            </p>
            <h4>Accepted chronological intent</h4>
            <FlowList items={[
              { title: "T=0ms", children: "LIKE has action_seq=1 and becomes the current reaction." },
              { title: "T=30ms", children: "UNLIKE has action_seq=2 and removes the current reaction." },
              { title: "T=60ms", children: "LIKE has action_seq=3 and becomes the current reaction again." },
            ]} />
            <p>Result: Net heart count is +1.</p>
            <h4>Network out of order delivery</h4>
            <ul>
              <li>Each mutation carries a unique <code>action_id</code> and a monotonic <code>action_seq</code>.</li>
              <li>If <code>action_seq=3</code> arrives before <code>action_seq=1</code> or <code>action_seq=2</code>, Redis applies 3 and ignores the older actions.</li>
              <li>A retry with the same <code>action_id</code> or a stale <code>action_seq</code> becomes a no-op.</li>
              <li>Redis set membership is not sufficient for ordering user intent. The action sequence is the authoritative ordering signal.</li>
            </ul>
            <h4>Multiple devices</h4>
            <ul>
              <li>The service serializes mutations at the user/content boundary and uses the latest accepted <code>action_seq</code>.</li>
              <li>Ties are resolved at the server serialization point, and the accepted sequence is persisted with the current reaction state.</li>
            </ul>
          </section>

          <section>
            <h3>2. Viral Hot Keys (1M+ events on a single stream) ⭐</h3>
            <p>
              When 1M users react to a single stream, a single content counter becomes a Redis hot shard. We reduce command volume with batching and distribute the remaining work across sharded sub-counters:
            </p>
            <h4>1. In-Process Aggregation (Reaction Service)</h4>
            <ul>
              <li>Buffer reactions in service memory for 100ms.</li>
              <li>Send one batched counter delta with cumulative counts, for example, +342.</li>
              <li>Reduce 1M individual Redis commands to ~200 batched Redis operations/sec across 20 service nodes.</li>
              <li>Batching alone still targets the same Redis shard, so combine it with counter sharding when one <code>content_id</code> is hot.</li>
              <li>The same hot content can also be promoted to a multi partition Kafka key so event ingestion does not serialize on one partition.</li>
            </ul>
            <h4>2. Sharded Sub-Counters</h4>
            <p>Split the single content counter into N shard keys:</p>
            <CodeBlock language="redis" code={`reaction_count:{cid:0}, reaction_count:{cid:1}, ..., reaction_count:{cid:7}`} />
            <ul>
              <li>Choose the shard with <code>hash(user_id) % 8</code>.</li>
              <li>Keep matching reaction state and counter keys for a shard on the same Redis Cluster slot.</li>
              <li>Query: SUM across all 8 sub-counters.</li>
            </ul>
            <h4>3. Local Redis Sidecars with Write Behind</h4>
            <ul>
              <li>Accept writes into local host Redis instances.</li>
              <li>Background tasks sync accumulated deltas to the central cluster.</li>
              <li>Treat this as an optional optimization because a host failure can lose unflushed state unless another durable path has already acknowledged the mutation.</li>
            </ul>
          </section>

          <section>
            <h3>3. Redis Deduplication Set Memory Exhaustion ⭐</h3>
            <p>
              Storing 50M user IDs creates large memory pressure, and Redis set overhead makes the raw 800MB UUID payload estimate optimistic. We solve the memory bottleneck with an advisory Bloom filter and exact verification. Durable Cassandra state uses bounded content shards so a mega stream does not create one oversized partition:
            </p>
            <p>For a mega stream, the durable current-state table uses a larger shard count such as N=128, while Redis serving counters may use a smaller operational shard count such as 8. The two shard counts serve different bottlenecks.</p>
            <ul>
              <li>Storing 50M UUID payloads alone at 16 bytes each requires ~800 MB per stream.</li>
              <li>Actual Redis set memory is higher because of object and hash-table overhead.</li>
              <li>Bloom filtering reduces the auxiliary membership footprint, but it does not replace the exact current reaction state needed to process type changes and removals. That exact state is a separate memory consideration for mega streams.</li>
            </ul>
            <h4>1. Bloom Filters</h4>
            <ul>
              <li>Allocate approximately 15 bits per element, ~93 MB total.</li>
              <li>This is more conservative than a 1% false positive target when configured with an appropriate number of hash functions.</li>
              <li>Treat the Bloom filter as an advisory front gate. A negative result can skip an exact lookup, while a positive result triggers an exact current-state check before rejecting a mutation.</li>
              <li>For mega streams, keep exact Redis reaction state for the active-user working set and use Cassandra for cold-user verification when that state is evicted. If the durable state is still catching up, defer or retry rather than deciding from the Bloom result alone.</li>
              <li>Never use a Bloom positive as proof that a user has already reacted because false positives are possible.</li>
            </ul>
            <h4>2. TTL Cleanup</h4>
            <p>Apply 24 hour expiration to live stream deduplication keys after the event ends.</p>
            <h4>3. Split-Tier Verification</h4>
            <ul>
              <li>Maintain exact in-memory reaction state only for active live users when memory permits.</li>
              <li>Query Cassandra for durable current reaction state when Redis state is unavailable.</li>
              <li>Keep the serving state and Bloom membership key separately so reducing Bloom memory does not accidentally remove the exact state required for an active user&apos;s type change.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Count Display Formatting & User Perception</h3>
            <p>
              Since numbers above 1K are shortened, such as 15.2K or 1.5M, small differences between the Redis serving count and the Cassandra durable count are usually invisible to users. This lets the system prioritize fast in memory aggregation and asynchronous persistence over a heavy synchronous transaction on every reaction.
            </p>
          </section>

          <section>
            <h3>Abuse Protection and Rate Limiting</h3>
            <p>Each authenticated user, device, and IP should have a token bucket or equivalent rate limit for reaction mutations so one actor cannot dominate a stream. The gateway rejects excessive requests before they enter Kafka, while the Reaction Service still enforces per user and content state transitions. Rate limits should be higher for ordinary human interaction than for automated traffic, and suspicious bursts can trigger CAPTCHA or temporary backoff without affecting other viewers.</p>
          </section>

          <section>
            <h3>Related Problems</h3>
            <p>
              The <Link prefetch={false} href="/system-design/problems/42-like-count-high-profile" className="content-internal-link">Like Count for High-Profile Posts</Link> architecture focuses on static posts and celebrity-scale counters, emphasizing tiered synchronous and asynchronous write paths, sharded counter keys, and read your own writes consistency. In contrast, this design centers on the live streaming path with WebSocket batched deltas and 500 millisecond tumbling window aggregations. The two designs address fundamentally different concurrency and delivery constraints and should remain distinct during an interview.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25 minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50 and arch75 depth unless interviewing for a staff-level role.</p>
                <ul className="minute-cut-list">
                  <li>Frame the throughput mismatch with 1M reactions per second (5 min)</li>
                  <li>Propose tiered counters with Redis for real time display and Cassandra for persistence (6 min)</li>
                  <li>Enforce single reaction deduplication via Redis sets and Bloom filters (5 min)</li>
                  <li>Design 500ms batched delta broadcasting over WebSockets (5 min)</li>
                  <li>Shard hot counter keys and handle toggle race conditions (4 min)</li>
                </ul>
              </li>
              <li>State the throughput mismatch: 1M reactions per second arrive during a viral stream, but viewers only need batched counter updates every 500ms.</li>
              <li>Propose tiered counters using patterns from <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">Redis Patterns for System Design</Link> for real time display, paired with a Kafka to Cassandra pipeline for durable persistence with 5 second batching.</li>
              <li>Enforce one current reaction per user using atomic Redis state transitions, switching to an advisory Bloom filter with exact verification when deduplication sets exceed memory on mega streams.</li>
              <li>Make the write path safe across crashes by assigning each mutation an action_id and action_seq, publishing the accepted event to Kafka before acknowledgement, and using an atomic Redis transition that is safe to replay after consumer restarts.</li>
              <li>Broadcast delta frames (<code>{"{heart: +342, laugh: +89}"}</code>) over WebSocket connections using protocols detailed in <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">Network Protocols: HTTP, gRPC, WebSocket & DNS</Link>, rather than emitting individual reaction events to every viewer.</li>
              <li>Apply partitioning techniques from <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding & Partitioning</Link> to split hot counter keys across N sub-counters when one Redis shard becomes the bottleneck for a viral content ID.</li>
              <li>Accept eventual consistency, because formatted counts such as 15.2K naturally absorb small discrepancies between the Redis serving count and Cassandra persistent state while Kafka retains the accepted event stream for replay.</li>
              <li>Handle toggle race conditions with unique action IDs and monotonic action sequences. The atomic state transition applies only the newest action, so out of order Like and Unlike packets cannot revert a newer user intent.</li>
              <li>Highlight the common anti-pattern of attempting to fan out every individual reaction emoji to millions of WebSocket clients, which causes the broadcast gateway layer to collapse.</li>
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
            <h3>1. Write Path Tiering (Speed vs Durability)</h3>
            <p>
              Exact vs approximate counts, push vs poll architectures, and regional fan out strategies represent the key trade offs in high concurrency reaction systems. Writing every reaction synchronously to durable storage at 1M/sec would add unnecessary persistence pressure to the live path. We trade synchronous database durability for highly responsive in memory writes. If a collector or persistence worker crashes, broadcast freshness may lag and Cassandra may trail by up to the planned 5 second batch window, but acknowledged Kafka events remain available for replay so durable counts can catch up.
            </p>
          </section>

          <section>
            <h3>2. Counter Implementation Architectures</h3>
            <ContentTable
              headers={dbComparisonHeaders}
              rows={dbComparisonRows}
            />
          </section>
        </div>
      ),
    },
  ],
};
