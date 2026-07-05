import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";

const capacityRows = [
  { metric: "Events ingested / sec", calculation: "", value: "50M" },
  { metric: "Avg event size", calculation: "", value: "500 bytes" },
  { metric: "Ingestion throughput", calculation: "50M × 500B", value: "25 GB/sec" },
  { metric: "Stateful jobs", calculation: "", value: "500" },
  { metric: "Avg keyed state per job", calculation: "", value: "100 GB" },
  { metric: "Total state", calculation: "500 × 100 GB", value: "50 TB" },
  { metric: "Checkpoints (every 1 min)", calculation: "50 TB incremental", value: "~500 GB incremental per checkpoint cycle" },
  { metric: "Checkpoint storage", calculation: "S3", value: "~10 TB (retained checkpoints)" },
  { metric: "TaskManagers", calculation: "", value: "2,000 (8 cores, 32 GB each)" },
  { metric: "JobManagers", calculation: "", value: "3 (HA quorum)" },
  { metric: "Network (inter-operator shuffle)", calculation: "", value: "~10 GB/sec cluster-wide" },
];

const jmDesc = `The JobManager is the control plane for a Flink cluster.

Key sub-components:
  1. Dispatcher: Accepts job submissions (JAR + job graph), starts JobMasters
  2. JobMaster (one per job): Manages the lifecycle of a single job
     - Compiles logical DAG → physical execution graph
     - Determines parallelism per operator
     - Requests task slots from ResourceManager
     - Deploys tasks to TaskManagers
     - Coordinates checkpointing
  3. ResourceManager: Manages TaskManager slots
     - In YARN mode: requests new containers from YARN
     - In K8s mode: creates new TaskManager pods
     - In standalone mode: uses pre-started TaskManagers
  4. Checkpoint Coordinator: Triggers periodic checkpoints, collects acknowledgments

HA mode:
  Multiple JobManagers deployed; ZooKeeper or K8s leader election
  Active JM dies → standby JM takes over → recovers from latest checkpoint
  Job metadata persisted in ZK/ConfigMap → not lost on JM crash`;

const tmDesc = `Each TaskManager is a JVM process with:
  - N task slots (typically = number of CPU cores)
  - Each slot runs a pipeline of operators (subtask chain)
  - Managed memory: off-heap memory pool for sorting, hashing, caching
  - Network buffers: credit-based flow control between operators
  - State backend: RocksDB (local SSD) for large state; HashMap for small state

Task slot isolation:
  - Slots share JVM but have isolated memory regions
  - One slot = one thread of parallelism
  - Multiple operators from SAME job can share a slot (operator chaining)
  - Operators from DIFFERENT jobs → different slots (resource isolation)`;

const operatorChaining = `Without chaining:
  Source → [network] → Map → [network] → Filter → [network] → Sink
  Every arrow = network serialization/deserialization = expensive

With chaining:
  [Source → Map → Filter] → [network] → [Sink]
  Chained operators run in SAME thread, pass objects by reference
  → 10× throughput improvement for narrow operators

Chaining broken at:
  - keyBy() — requires network shuffle (hash partition by key)
  - rebalance() — round-robin redistribution
  - Different parallelism settings`;

const windowing = `TUMBLING WINDOW (fixed-size, non-overlapping):
  [0-5min] [5-10min] [10-15min] ...
  Each event belongs to exactly ONE window
  Use case: "Total orders per 5-minute interval"

  events.keyBy(e -> e.userId)
        .window(TumblingEventTimeWindows.of(Time.minutes(5)))
        .sum("amount");

SLIDING WINDOW (fixed-size, overlapping):
  [0-10min] [5-15min] [10-20min] ...  (size=10min, slide=5min)
  Each event belongs to MULTIPLE windows (size/slide = 2 windows)
  Use case: "Moving average of CPU usage over last 10 minutes, updated every 5 minutes"

SESSION WINDOW (gap-based, dynamic):
  Events clustered by activity; window closes after inactivity gap
  User A: [click, click, click] <5min gap> [click, click] <5min gap> [click]
  → 3 session windows
  Use case: "Session duration per user" (web analytics)

  events.keyBy(e -> e.userId)
        .window(EventTimeSessionWindows.withGap(Time.minutes(5)))
        .aggregate(new SessionDurationAggregator());

GLOBAL WINDOW (no time boundary):
  All events for a key in one window; fires on custom trigger
  Use case: "Emit result after every 100 events" (count-based trigger)`;

const eventTimeVsProcessing = `PROCESSING TIME: wall clock of the machine processing the event
  ✅ Simple, no watermarks needed
  ❌ Non-deterministic: reprocessing gives different results
  ❌ Out-of-order events → wrong window assignment

EVENT TIME: timestamp embedded in the event by the producer
  ✅ Deterministic: reprocessing gives SAME results
  ✅ Handles out-of-order events correctly
  ❌ Requires watermarks (complexity)
  ❌ Needs to handle late data

INGESTION TIME: timestamp assigned when event enters Flink
  Middle ground: deterministic within Flink, but not across replays

RECOMMENDATION: Always use EVENT TIME for production systems
  Processing time only for debugging or when event timestamps are unavailable`;

const watermarks = `Problem:
  Events arrive out of order due to network delays, buffering, etc.
  Event with timestamp 10:05 might arrive AFTER event with timestamp 10:08
  How does Flink know when it's "safe" to close the 10:00-10:05 window?

Watermark = "assertion that no more events with timestamp ≤ W will arrive"
  Watermark W=10:05 → all events with t ≤ 10:05 have been seen
  → 10:00-10:05 window can fire

Watermark generation:
  Periodic: emit watermark = max_event_time - max_out_of_orderness
    WatermarkStrategy.forBoundedOutOfOrderness(Duration.ofSeconds(5))
    → If latest event is t=10:10, watermark = 10:05
    → 5-second tolerance for out-of-order events

  Punctuated: emit watermark based on special events (e.g., heartbeat)

Late data (event arrives AFTER watermark has passed its timestamp):
  Option 1: DROP (default) — late events are lost
  Option 2: ALLOWED LATENESS — keep window open for additional time
    .window(TumblingWindows.of(5min))
    .allowedLateness(Time.minutes(1))
    → Window fires at watermark, but accepts late events for 1 more minute
    → Each late event triggers an UPDATED result
    
  Option 3: SIDE OUTPUT — route late events to a separate stream
    .sideOutputLateData(lateOutputTag)
    → Process late events differently (e.g., write to error topic)

The trade-off:
  Small max_out_of_orderness → low latency but drops more late events
  Large max_out_of_orderness → higher latency but fewer drops
  Typically 5-30 seconds for real-time; minutes for batch-like jobs`;

const stateManagement = `KEYED STATE (per-key, per-operator):
  ValueState<T>:     single value per key  (e.g., last seen location)
  ListState<T>:      list of values per key (e.g., recent events)
  MapState<K,V>:     map per key (e.g., feature vector)
  ReducingState<T>:  pre-aggregated value (e.g., running sum)
  AggregatingState:  custom accumulator

Example: Count events per user in last 1 hour
  ValueState<Long> count;
  
  processElement(Event e) {
      count.update(count.value() + 1);
  }

STATE BACKENDS:

  HashMapStateBackend (in-memory):
    ✅ Fastest (HashMap in JVM heap)
    ❌ Limited by heap size (typically ≤ 10 GB)
    ❌ Full checkpoint (serialize entire HashMap to S3)
    Use for: small state, low-latency requirements

  EmbeddedRocksDBStateBackend (on-disk):
    ✅ Supports TB-scale state (spills to local SSD)
    ✅ Incremental checkpoints (only changed SST files to S3)
    ❌ ~10× slower per-access than HashMap (disk I/O + serialization)
    Use for: large state (counters for millions of keys, ML features)

  Production recommendation: ALWAYS use RocksDB
    - State will grow over time; you don't want to hit OOM in production
    - Incremental checkpoints: 100 GB state → ~5 GB per checkpoint (not 100 GB)
    - Tune: state.backend.rocksdb.block.cache-size = 256MB (per slot)`;

const checkpointing = `Flink's core innovation: Chandy-Lamport distributed snapshot algorithm (adapted)

How it works:
  1. Checkpoint Coordinator (in JobManager) triggers checkpoint N
  2. Sends BARRIER-N to all source operators
  3. Sources inject barrier into their output streams:
     
     [event] [event] [BARRIER-N] [event] [event] [BARRIER-N+1] ...
     
  4. When operator receives barrier from ALL input channels:
     a. Snapshot its state to S3 (async)
     b. Forward barrier downstream
     c. Continue processing (no pause!)
  
  5. When ALL operators have acknowledged → checkpoint N is COMPLETE
  6. Checkpoint N is the latest "consistent global snapshot"

Barrier alignment (exactly-once):
  Operator with 2 inputs:
    Input A: [event] [BARRIER-N] [event] ...
    Input B: [event] [event] [event] [BARRIER-N] ...
    
    Barrier arrives on A first → PAUSE reading from A, buffer events
    Continue reading from B until BARRIER-N arrives on B
    Both barriers received → snapshot state → forward barrier → resume A
    
    This ensures state snapshot is EXACTLY at the barrier boundary
    No event is counted in both checkpoint N-1 and checkpoint N

Unaligned checkpoints (Flink 1.11+):
  DON'T pause/buffer when barriers are skewed
  Instead: include in-flight data (buffered events) in the snapshot
  ✅ No processing pause → better latency under backpressure
  ❌ Larger checkpoint size (includes buffered data)

Checkpoint vs Savepoint:
  Checkpoint: automatic, periodic, for failure recovery, may not be portable
  Savepoint: manual, for job upgrades/migration, always portable
  
  Use savepoint when: changing job code, rescaling parallelism, migrating clusters
  Use checkpoint when: automatic failure recovery`;

const ftTableRows = [
  { concern: "TaskManager crash", solution: "JobManager detects (heartbeat), restores job from latest checkpoint, redeploys tasks to surviving/new TMs" },
  { concern: "JobManager crash", solution: "Standby JM elected via ZK/K8s; recovers job graph + latest checkpoint from persistent storage" },
  { concern: "State loss", solution: "State is checkpointed to S3; on recovery, RocksDB state restored from checkpoint files" },
  { concern: "Slow operator (backpressure)", solution: "Credit-based flow control: upstream pauses sending when downstream buffers full → no data loss" },
  { concern: "Out-of-order events", solution: "Watermarks + allowed lateness → window fires correctly despite late arrivals" },
  { concern: "Kafka offset drift", solution: "Offsets stored IN checkpoint (not Kafka) → exactly-once from source to sink" },
  { concern: "Checkpoint failure", solution: "Retry; if checkpoint keeps failing (e.g., S3 down) → job continues but cannot recover from NEW failures" },
  { concern: "Skewed keys", solution: "Hot key → one subtask overloaded; mitigate with .rebalance() before keyBy or salted keys" },
];

const recoveryFlow = `1. TaskManager-3 crashes (OOM, hardware failure, etc.)
2. JobManager detects missing heartbeat (~30 seconds by default, configurable)
3. JobManager cancels ALL running tasks for the affected job
4. JobManager requests new task slots from ResourceManager
   (K8s: spin up new TM pod; YARN: request new container)
5. JobManager reads latest completed checkpoint metadata from S3
6. JobManager deploys ALL operators to task slots (potentially different TMs)
7. Each operator restores its state:
   - Source: seek Kafka to checkpointed offsets
   - Stateful operators: download RocksDB SST files from S3, rebuild state
   - Sink: (depends on sink — see "exactly-once sinks" below)
8. Processing resumes from checkpoint position

Recovery time:
  State download: 100 GB state ÷ 1 GB/s network = ~100 seconds
  Typical: 30-120 seconds total (dominated by state restore + container startup)
  
  Optimization: Local recovery (Flink 1.13+)
    TaskManager stores state locally on SSD (in addition to S3 checkpoint)
    If SAME TaskManager slot is re-used → skip S3 download → recover in seconds`;

const exactlyOnceSinks = `Problem: Flink processes event exactly once internally, but what about the SINK?
  If sink writes to Kafka/PG and then crashes before checkpoint → duplicate write on recovery

Solution depends on sink type:

  Kafka Sink: Two-Phase Commit
    1. On checkpoint, Flink pre-commits Kafka transaction (writes visible only to read_committed consumers)
    2. On checkpoint complete → Flink commits Kafka transaction → writes visible
    3. On failure → Flink aborts Kafka transaction → writes rolled back
    → True end-to-end exactly-once

  JDBC/PG Sink: Idempotent writes
    Use upsert (INSERT ON CONFLICT UPDATE) with deterministic primary key
    On recovery, re-processing produces same writes → idempotent → no duplicates

  S3/File Sink: Two-phase commit via rename
    1. Write to temp file: s3://output/.tmp/part-0
    2. On checkpoint complete → rename to final: s3://output/part-0
    3. On failure → temp files cleaned up → no duplicates
    
  Redis Sink: Idempotent SET operations (natural exactly-once)
  
  Elasticsearch Sink: Use document ID = deterministic hash of key + window`;

const flinkSparkKstreams = `Aspect                  Flink                   Spark Structured Streaming    Kafka Streams
────────────────────────────────────────────────────────────────────────────────────────────────
Processing model        True streaming          Micro-batch (100ms+)          True streaming
                        (event-at-a-time)                                    (event-at-a-time)
Latency                 < 100ms                 > 100ms (batch interval)     < 10ms
State management        RocksDB (TB-scale,      State store (limited)        RocksDB (embedded)
                        incremental checkpoints)
Exactly-once            Barrier-based (CL)      Micro-batch atomicity        Kafka transactions
Windowing               Rich (tumbling,         Tumbling, sliding (limited)  Tumbling, sliding,
                        sliding, session,       session)                     session
                        custom)
Event time              First-class (watermarks, Supported (watermarks)       Supported
                        late data)
Deployment              Standalone, YARN, K8s   Spark cluster (YARN, K8s)    Embedded in app
                                                                              (no cluster)
SQL support             Flink SQL (full SQL)    Spark SQL (mature)           KSQL / ksqlDB
Best for                Complex event           Batch + stream unification   Simple stream
                        processing, large state                              processing inside
                                                                              services
Cluster overhead        Full cluster            Full Spark cluster           None (library)
                        (JMs + TMs)

When to choose Flink:
  - Sub-second latency required
  - Large state (GB-TB per operator)
  - Complex event processing (CEP)
  - Session windows needed
  - Late data handling is critical

When to choose Spark Streaming:
  - Already have Spark ecosystem
  - Batch + stream unification needed
  - Latency > 1 second is acceptable

When to choose Kafka Streams:
  - Simple transformations (filter, map, aggregate)
  - Want embedded processing (no separate cluster)
  - State fits in single machine
  - Operational simplicity is priority`;

const backpressure = `Problem: Operator B is slower than Operator A → what happens?

Push-based systems (Spark micro-batch): buffer grows → OOM
TCP-based: backpressure propagates via TCP but slow and imprecise

Flink's credit-based system:
  Each downstream operator advertises CREDITS (available buffer space) to upstream
  Upstream sends data ONLY if it has credits
  No credits → upstream stops sending → backpressure propagates instantly
  
  Visualization in Flink Web UI:
    Source: 100% busy (back-pressured — waiting for credits)
    Map: 50% busy (OK)
    Window Agg: 100% busy (← THE BOTTLENECK)
    Sink: 20% busy
    
  Fix the bottleneck: increase parallelism of Window Agg, optimize aggregation logic,
  or increase resources (memory/CPU) for that operator`;

const rescaling = `Scenario: Job running with parallelism=8, need to scale to parallelism=16

1. Trigger savepoint: POST /jobs/{id}/savepoints
2. Cancel job
3. Modify job: set parallelism=16
4. Submit job from savepoint: POST /jars/{id}/run?savepointPath=s3://...

How state is redistributed:
  Flink uses KEY GROUPS (128 by default)
  
  Parallelism=8: each subtask owns 16 key groups
    Subtask 0: key groups 0-15
    Subtask 1: key groups 16-31
    ...
  
  Parallelism=16: each subtask owns 8 key groups
    Subtask 0: key groups 0-7   (subset of old subtask 0's state)
    Subtask 1: key groups 8-15  (other subset of old subtask 0's state)
    ...

  Key groups are the unit of state redistribution
  max_parallelism (key groups) is set at job creation and CANNOT change
  → Always set max_parallelism high enough (e.g., 128 or 256)`;

const antiPatterns = `1. Using processing time when event time is available
   → Non-deterministic results, wrong window assignment for late events

2. Not setting max_parallelism
   → Defaults to 128; if you later need parallelism=200, you can't rescale

3. Storing large objects in ValueState (instead of MapState)
   → Every access deserializes the ENTIRE object (use MapState for maps)

4. Not enabling incremental checkpoints with RocksDB
   → 100 GB state → 100 GB checkpoint every minute → S3 bill explodes
   → Incremental: only 1-5 GB of changed SST files per checkpoint

5. KeyBy on high-cardinality field without understanding skew
   → One key has 90% of events → one subtask does 90% of work → bottleneck
   → Fix: pre-aggregate before keyBy, or salt the key

6. Ignoring backpressure
   → "Job is running fine" but sink is 100% busy → latency is minutes, not seconds
   → Always check Flink Web UI backpressure tab`;



const windowTypes = `Window type determines how events are grouped for aggregation:

Tumbling Window (non-overlapping, fixed size):
  |──── 1min ────|──── 1min ────|──── 1min ────|
  Events in window [0-60s] → aggregated and emitted at T=60s
  
  Use case: "Revenue per minute", "Error count per 5 minutes"
  Properties:
    - Each event belongs to exactly ONE window
    - Simplest, lowest memory overhead
    - No double-counting

Sliding Window (overlapping):
  |──── 5min ────|
       |──── 5min ────|
            |──── 5min ────|
  Window size=5min, slide=1min → every minute emits last 5 minutes
  
  Use case: "Moving average CPU over last 5 minutes"
  Properties:
    - Each event belongs to (window_size / slide) windows
    - Higher memory: 5x vs tumbling for above example
    - Smoother results (less "edge effects")

Session Window (activity-based, variable size):
  User activity: [click]--5s--[click]--2s--[click]  (20s gap)  [click]--1s--[click]
  Session 1: 3 events (gap < 10s threshold)
  Session 2: 2 events (new session after 20s inactivity)
  
  Use case: "User session duration", "Burst detection"
  Properties:
    - Window closes after N seconds of inactivity (gap threshold)
    - Variable size: short sessions = small windows, long activity = big windows
    - Cannot pre-allocate memory (unbounded session length)

Late data handling across window types:
  Watermark: "all events with timestamp < watermark are guaranteed to have arrived"
  Allowed lateness: keep window state for extra N minutes after watermark passes
  Side output: truly late events (beyond allowed lateness) → separate stream for audit
  
  Reality: set watermark = current_time - 5min for 99th percentile on-time delivery
  Cost: results delayed by 5 minutes; trade off latency vs completeness`;

const exactlyOnceCost = `Exactly-Once guarantees come with real performance costs:

At-Least-Once (default, simpler):
  - Checkpoint only input offsets
  - On failure: replay from checkpoint → some events re-processed
  - Sink may receive duplicate writes → must be idempotent
  - Throughput: baseline (0% overhead)

Exactly-Once (Flink + idempotent sinks):
  - 2-phase commit protocol between Flink and sink
  - Flink checkpoints: pause processing, flush in-flight to stable storage
  - On recovery: replay only uncommitted checkpoint window
  - Overhead: 5-15% throughput reduction (checkpoint frequency dependent)
  - Checkpoint interval trade-off:
      Short (1s): low duplicate exposure on failure, high overhead
      Long (10s): low overhead, up to 10s of events re-processed on failure

End-to-end exactly-once requirements:
  Source must be replayable (Kafka: yes; HTTP webhook: no)
  Processing must be deterministic (no random(), no current_time() in logic)
  Sink must support transactions OR be naturally idempotent:
    Idempotent: Elasticsearch (doc ID), Redis (SET key), S3 (object key overwrite)
    Transactional: PostgreSQL (2PC with Flink JDBC connector), Kafka (txn producer)
    NOT idempotent: sending emails, triggering webhooks, incrementing counters

When to NOT pay for exactly-once:
  - Metrics/dashboards: ±0.1% error is acceptable
  - Log analytics: duplicate log line = minor annoyance
  - ML feature computation: small drift in training data is okay

When exactly-once is mandatory:
  - Financial event aggregation (sum of transactions)
  - Inventory decrement events
  - Billing / metering pipelines`;

const dataStreamApi = `// Fraud detection: flag users with >5 failed payments in 10 minutes
StreamExecutionEnvironment env = StreamExecutionEnvironment.getExecutionEnvironment();

env.setStateBackend(new EmbeddedRocksDBStateBackend());
env.enableCheckpointing(60_000, CheckpointingMode.EXACTLY_ONCE);
env.getCheckpointConfig().setMinPauseBetweenCheckpoints(30_000);

DataStream<PaymentEvent> events = env
    .addSource(new FlinkKafkaConsumer<>("payment-events", schema, kafkaProps))
    .assignTimestampsAndWatermarks(
        WatermarkStrategy.<PaymentEvent>forBoundedOutOfOrderness(Duration.ofSeconds(5))
            .withTimestampAssigner((event, ts) -> event.getTimestamp())
    );

DataStream<FraudAlert> alerts = events
    .filter(e -> e.getStatus().equals("FAILED"))
    .keyBy(PaymentEvent::getUserId)
    .window(SlidingEventTimeWindows.of(Time.minutes(10), Time.minutes(1)))
    .aggregate(new CountAggregator())
    .filter(count -> count.getValue() > 5)
    .map(count -> new FraudAlert(count.getUserId(), count.getValue()));

alerts.addSink(new FlinkKafkaProducer<>("fraud-alerts", alertSchema, kafkaProps,
    FlinkKafkaProducer.Semantic.EXACTLY_ONCE));

env.execute("Fraud Detection Job");`;

const flinkSql = `-- Same fraud detection in SQL
CREATE TABLE payment_events (
    user_id STRING,
    amount DECIMAL(10,2),
    status STRING,
    event_time TIMESTAMP(3),
    WATERMARK FOR event_time AS event_time - INTERVAL '5' SECOND
) WITH ('connector' = 'kafka', 'topic' = 'payment-events', ...);

SELECT user_id, COUNT(*) AS fail_count
FROM payment_events
WHERE status = 'FAILED'
GROUP BY user_id, HOP(event_time, INTERVAL '1' MINUTE, INTERVAL '10' MINUTE)
HAVING COUNT(*) > 5;`;

const restManagementApi = `POST /jars/upload                       → Upload job JAR
POST /jars/{jar-id}/run                 → Submit job
GET  /jobs                              → List all jobs
GET  /jobs/{job-id}                     → Job status + metrics
POST /jobs/{job-id}/savepoints          → Trigger savepoint
PATCH /jobs/{job-id}                    → Cancel job
GET  /jobs/{job-id}/checkpoints         → Checkpoint history
GET  /taskmanagers                      → List TaskManagers + resources`;

const rocksdbStructure = `Per TaskManager, per keyed operator:

/tmp/flink-state/job-abc123/op-window-agg/
  ├── 000042.sst    (Sorted String Table — immutable, sorted key-value pairs)
  ├── 000043.sst
  ├── 000044.sst
  ├── MANIFEST      (tracks which SST files are current)
  ├── WAL           (write-ahead log for crash recovery)
  └── OPTIONS       (RocksDB configuration)

Key format:   [key_group (2 bytes)] [key_namespace] [user_key]
Value format: [serialized state value]

Key groups: Flink pre-assigns key ranges to task slots
  Slot 0: key_groups 0-31
  Slot 1: key_groups 32-63
  → Enables rescaling: redistribute key groups across slots`;

const checkpointMetadata = `{
  "checkpoint_id": 42,
  "job_id": "abc123",
  "timestamp": "2026-03-14T10:01:00Z",
  "duration_ms": 3500,
  "state_size_bytes": 5368709120,
  "is_incremental": true,
  "operator_states": [
    {
      "operator_id": "source-kafka",
      "subtask_states": [
        {"subtask": 0, "offset": {"partition-0": 5000150, "partition-1": 4200300}},
        {"subtask": 1, "offset": {"partition-2": 3100200, "partition-3": 2800100}}
      ]
    },
    {
      "operator_id": "window-aggregate",
      "subtask_states": [
        {"subtask": 0, "state_handle": "s3://checkpoints/job-abc/chk-42/tm-1/sst-files/"},
        {"subtask": 1, "state_handle": "s3://checkpoints/job-abc/chk-42/tm-2/sst-files/"}
      ]
    }
  ]
}`;

const exampleConnectorTopics = `Example fraud-detection job (matches diagram sinks):

Source topic: payment-events
  Partitions: 128 (partition by user_id — per-user ordering for session windows)
  Event fields: { event_id, user_id, amount, merchant_id, timestamp }

Sink topics:
  fraud-alerts     → Kafka (partition by user_id) — real-time alert consumers
  fraud-scores     → Elasticsearch — analyst search dashboard
  daily-aggregates → ClickHouse — OLAP rollups
  flagged-users    → PostgreSQL — serving DB for blocklist API
  raw-archive      → S3 / Parquet — data lake (bounded batch sink)

Partition alignment: source partition count should match keyed operator parallelism
  (128 partitions → parallelism 128 on KeyBy(user_id) → no cross-partition shuffle)`;

const offsetTracking = `Flink does NOT use Kafka's __consumer_offsets topic for exactly-once.

Instead:
  Kafka offsets stored IN Flink's checkpoint state
  On checkpoint: record {partition → offset} as part of operator state
  On recovery: seek Kafka consumer to checkpointed offsets
  → Offsets and operator state are atomically consistent
  → This is HOW exactly-once works end-to-end`;

const monitoringMetrics = `CRITICAL metrics:
  - checkpointDuration: if growing → state too large or S3 slow
  - lastCheckpointSize: trending up → state leak?
  - numRecordsInPerSecond / numRecordsOutPerSecond: throughput health
  - currentInputWatermark: if stuck → source is not producing events
  - busyTimeMsPerSecond per operator: >900 = saturated
  - backPressuredTimeMsPerSecond: >0 = bottleneck detected

WARNING metrics:
  - numLateRecordsDropped: late data being discarded
  - numberOfFailedCheckpoints: checkpoint health
  - fullRestarts: job crash + recovery count
  - managed memory usage: approaching limit?

Alert rules:
  checkpoint_duration_p99 > 2 × checkpoint_interval → danger
  consumer_lag (Kafka source) growing → processing can't keep up
  watermark_lag > 5 minutes → source delay or stalled partition`;

export const content: ProblemContent = {
  slug: "16-distributed-stream-processing",
      stars: 4,
  category: "data-analytics",
  difficulty: "medium",
  companies: ["Netflix","Uber","LinkedIn","Stripe"],
  relatedConcepts: ["18-kafka-architecture-and-guarantees","20-stream-processing-basics","17-message-queues-fundamentals","07-cap-theorem-and-consistency-models"],
  seniorDepth: {
  "slug": "16-distributed-stream-processing",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Draw the Flink cluster (JobManager, TaskManagers, RocksDB state) between Kafka sources and sinks. State 50M events/sec ingest and why checkpointing is the fault-tolerance backbone.",
    "arch50": "Add event-time watermarks, tumbling/sliding/session windows, and exactly-once via two-phase Kafka commit. Tie 50 TB keyed state to RocksDB compaction and checkpoint interval trade-offs.",
    "arch75": "Staff: partition skew at 10× traffic, savepoint upgrades without downtime, CEP for fraud patterns, and offline batch reconciliation for events beyond allowed lateness."
  },
  "preamble": {
    "prompt": "Design a distributed stream processing platform (Apache Flink) that ingests 50M events/sec, runs stateful windowed aggregations, and delivers results to Kafka, Elasticsearch, and ClickHouse with sub-second latency.",
    "clarifyingQuestions": [
      {
        "question": "Do we need true exactly-once end-to-end, or is at-least-once with idempotent sinks acceptable?",
        "why": "Exactly-once requires transactional Kafka sinks and idempotent writes — adds latency. Analytics dashboards often tolerate at-least-once; billing counters cannot."
      },
      {
        "question": "How do we handle late-arriving events — drop, side-output, or update within allowed lateness?",
        "why": "At 50M events/sec, retaining unbounded late data balloons RocksDB state. Allowed lateness of 1–5 minutes is a concrete cost trade-off."
      },
      {
        "question": "What is the checkpoint interval vs recovery time budget?",
        "why": "50 TB of keyed state means each checkpoint cycle writes ~500 GB incremental to S3. Interval too short and checkpoints never complete; too long and recovery replays hours of Kafka."
      },
      {
        "question": "How many stateful jobs and what keyed state per job?",
        "why": "500 jobs × 100 GB = 50 TB total state. This drives TaskManager sizing (2,000 nodes × 32 GB) and network shuffle bandwidth (~10 GB/sec)."
      }
    ],
    "inScope": [
      "Windowing (tumbling, sliding, session)",
      "Watermarks & late data",
      "Exactly-once in Flink/Spark",
      "Stateful operators",
      "Checkpointing",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Batch ETL warehouse design (Spark offline)",
      "Exactly-once Kafka broker internals",
      "ML feature store (#99) unless ranking is in scope"
    ],
    "assumptions": [
      "50M events/sec ingest (500-byte avg), 500 stateful jobs, 50 TB total keyed state in RocksDB",
      "Checkpoint every 60 seconds to S3; recovery RTO under 5 minutes",
      "Event-time processing with 2-minute allowed lateness for late events",
      "2,000 TaskManagers (8 cores, 32 GB each) plus 3 JobManagers in HA quorum"
    ]
  },
  "probes": [
    {
      "question": "Walk me through tumbling, sliding, and session windows.",
      "answer": "Event-time windows group records by timestamp, not processing time. Tumbling windows are fixed, non-overlapping buckets (e.g., count clicks per 1-minute interval). Sliding windows overlap: a 5-minute window sliding every 1 minute gives a moving average. Session windows close after a gap of inactivity (e.g., 30 seconds between events ends the session). All three store aggregates in RocksDB keyed state and emit when the watermark crosses the window end. At 50M events/sec, tumbling is cheapest (one emit per key per window); session windows retain state longest and need TTL cleanup.",
      "level": "senior"
    },
    {
      "question": "How do watermarks handle out-of-order and late events?",
      "answer": "Watermarks bound how far event time can lag behind processing time. Each source partition emits watermarks monotonically; upstream operators merge them by taking the minimum. When watermark ≥ windowEnd, the window result fires. Late events within allowedLateness (e.g., 2 minutes) update the window; events beyond that route to a side output for offline reconciliation. Idle sources must call markIdle() or downstream windows stall forever. Alert on watermark lag exceeding 5 minutes — that signals a stalled partition or source delay.",
      "level": "senior"
    },
    {
      "question": "How do you achieve exactly-once processing end to end?",
      "answer": "Flink checkpoints snapshot keyed state and Kafka offsets atomically. On failure, the job restarts from the last completed checkpoint and replays from the saved offset. For end-to-end exactly-once, the Kafka sink uses two-phase commit: pre-commit on checkpoint, commit on checkpoint complete. Sinks must be idempotent (upsert by event_id) as a safety net. At 50M events/sec, exactly-once adds ~10% overhead versus at-least-once — reserve it for billing counters, use at-least-once + idempotent writes for analytics dashboards.",
      "level": "senior"
    },
    {
      "question": "How do stateful operators scale with 50 TB of keyed state?",
      "answer": "Partition state by key so each TaskManager subtask owns a disjoint key range (aligned with Kafka partition affinity). RocksDB stores large keyed state on local NVMe; heap holds small counters. On rescale (add/remove TaskManagers), savepoint restore redistributes state. TTL on window state prevents unbounded growth — a 1-hour tumbling window with 2-minute allowed lateness retains at most 62 minutes of state per key. At 500 jobs × 100 GB = 50 TB, compaction IOPS on local disks becomes the bottleneck before CPU.",
      "level": "staff"
    },
    {
      "question": "How does checkpointing work and what happens on failure?",
      "answer": "The JobManager injects aligned barriers through the operator DAG. When all operators acknowledge a barrier, keyed state and input offsets snapshot to S3 atomically. On TaskManager failure, the job restarts from the last completed checkpoint — typically 30–60 seconds of reprocessing. Savepoints (manual checkpoints) enable code upgrades with state schema migration. At 50 TB state, incremental checkpoints write ~500 GB per cycle; if checkpoint duration exceeds the interval, recovery never catches up. Tune RocksDB incremental checkpointing and alert on checkpoint_duration_p99 > 2× interval.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "Consumer lag and state backend size — partition skew leaves hot keys processing 10× events while others idle. Checkpoint duration exceeds interval, so recovery never catches up. Fix: rebalance partitions, increase parallelism on hot operators, tune RocksDB compaction, and alert on lag p99 before SLO breach.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Single Kafka consumer (under 10K events/sec)",
      "description": "A simple consumer group with in-memory counters handles basic map/filter/aggregate. No Flink overhead — ship fast and prove the business logic.",
      "components": [
        "Kafka consumer group",
        "In-memory keyed counters",
        "Periodic flush to PostgreSQL",
        "Grafana dashboards"
      ],
      "trigger": "Stateful windows need event-time ordering; consumer lag exceeds 60s at 50K events/sec"
    },
    {
      "phase": "Phase 2 — Flink cluster (10K to 5M events/sec)",
      "description": "Deploy Flink with RocksDB state backend, aligned checkpoints, and watermarks. Split into JobManager HA + TaskManager fleet. Connect Kafka sources and sinks with at-least-once delivery.",
      "components": [
        "Flink JobManager (HA with ZooKeeper)",
        "TaskManagers with RocksDB state",
        "S3 checkpoint storage",
        "Kafka source/sink connectors",
        "Flink SQL for analyst queries"
      ],
      "trigger": "Keyed state exceeds JVM heap; checkpoint duration exceeds interval; need exactly-once to billing sinks"
    },
    {
      "phase": "Phase 3 — Platform scale (5M to 50M events/sec)",
      "description": "2,000 TaskManagers processing 50M events/sec with 50 TB keyed state. Savepoints for zero-downtime upgrades, CEP for fraud detection, and Spark batch jobs reconcile late events beyond allowed lateness.",
      "components": [
        "Auto-scaling TaskManager pool",
        "Two-phase commit Kafka sink (exactly-once)",
        "CEP pattern library (fraud, anomaly)",
        "Spark offline reconciliation",
        "Multi-AZ checkpoint replication"
      ],
      "trigger": "Partition skew leaves hot keys at 10× event rate; 50 TB state makes checkpoint cycle exceed 60s without incremental snapshots"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "End-to-end processing latency (event-time to sink)",
        "target": "< 5 seconds p99",
        "rationale": "At 50M events/sec, sub-second per-operator latency with watermark wait for window close"
      },
      {
        "metric": "Checkpoint completion within interval",
        "target": "< 60 seconds (matching checkpoint interval)",
        "rationale": "50 TB state writes ~500 GB incremental per cycle; exceeding interval means recovery never catches up"
      },
      {
        "metric": "Kafka consumer lag",
        "target": "< 30 seconds p99",
        "rationale": "Growing lag signals processing cannot keep pace with 50M events/sec ingest"
      },
      {
        "metric": "Job availability (no unplanned downtime)",
        "target": "99.9%",
        "rationale": "Checkpoint-based recovery restarts from last completed snapshot; budget for savepoint upgrades"
      }
    ],
    "incidents": [
      {
        "scenario": "Checkpoint duration exceeds interval (50 TB state backlog)",
        "detection": "checkpoint_duration_p99 > 2 × checkpoint_interval alert; incomplete checkpoints piling in S3",
        "mitigation": "Enable incremental checkpoints; increase RocksDB compaction threads; reduce state TTL on windows; temporarily increase interval to 120s"
      },
      {
        "scenario": "Partition skew — one Kafka partition receives 10× events",
        "detection": "Per-partition consumer lag divergence; single TaskManager CPU at 100% while others idle",
        "mitigation": "Rebalance Kafka partitions by key; increase parallelism on hot operator; custom partitioner to spread hot keys"
      },
      {
        "scenario": "Watermark stall from idle source partition",
        "detection": "Downstream windows never fire; watermark lag > 5 minutes on one partition",
        "mitigation": "Enable idle source watermark advancement (markIdle); inject heartbeat events; side-output stalled events for manual review"
      }
    ],
    "costDrivers": [
      "TaskManager compute: 2,000 nodes × 8 cores × 32 GB — dominant at 50M events/sec",
      "S3 checkpoint storage: ~10 TB retained snapshots with 7-day lifecycle",
      "Inter-operator network shuffle: ~10 GB/sec cluster-wide during peak windows",
      "RocksDB compaction IOPS on NVMe local disks per TaskManager"
    ],
    "multiRegion": "Run Flink jobs in a single primary region close to Kafka brokers to avoid cross-region shuffle latency. Replicate checkpoint artifacts to a secondary region for DR. Failover means restoring from savepoint in the DR region — accept minutes of reprocessing from last checkpoint offset."
  }
} as any,
  title: "Design a Distributed Stream Processing System (Apache Flink)",
  order: 16,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer about event sources, windowed aggregations, and delivery guarantees (at-least-once vs exactly-once). Whether you expose Flink SQL or only the DataStream API is a common scope pivot.</p>
          <ul>
          <li>Process unbounded (infinite) event streams in real-time with sub-second latency</li>
          <li>Support <strong>windowed aggregations</strong>: tumbling, sliding, session, and global windows</li>
          <li>Handle <strong>event-time semantics</strong> with watermarks for out-of-order data</li>
          <li>Provide <strong>exactly-once processing</strong> guarantees even across failures</li>
          <li>Support <strong>stateful operators</strong>: keyed state (per-key counters, aggregates, ML features) persisted durably</li>
          <li>Stream-to-stream <strong>joins</strong>: join two event streams on a key within a time window</li>
          <li>Stream-to-table <strong>enrichment joins</strong>: enrich streaming events with slowly-changing dimension data</li>
          <li>SQL interface for analysts (Flink SQL) alongside programmatic DataStream API for engineers</li>
          <li>Connectors to sources (Kafka, Kinesis, files) and sinks (Kafka, Elasticsearch, PostgreSQL, S3, ClickHouse)</li>
          <li>Savepoints: manually triggered consistent snapshots for version upgrades and job migration</li>
          <li>Backpressure handling: slow operators should not cause data loss</li>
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
          <p>Your interviewer will care most about exactly-once semantics and checkpoint recovery on this problem. Watermarks and event-time processing are where senior candidates separate themselves — flag that early.</p>
          <ul>
          <li><strong>Low Latency</strong>: Event-to-output in &lt; 100ms (p99) for real-time use cases</li>
          <li><strong>High Throughput</strong>: 10M+ events/sec per job; cluster handles 100M+ events/sec</li>
          <li><strong>Exactly-Once</strong>: No duplicates, no data loss: even during TaskManager crashes</li>
          <li><strong>Scalability</strong>: Horizontal scaling: add TaskManagers to increase parallelism</li>
          <li><strong>Fault Tolerance</strong>: Automatic recovery from TaskManager failures within seconds</li>
          <li><strong>Stateful at Scale</strong>: Support TB-scale keyed state per job (via RocksDB)</li>
          <li><strong>Elastic Scaling</strong>: Scale up/down without losing state (reactive mode)</li>
          <li><strong>Backpressure Handling</strong>: Credit-based flow control: no data loss under slow consumers</li>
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
        <p>Run this math before you set parallelism. Events per second and keyed state size tell you how many TaskManagers you need and whether RocksDB is mandatory.</p>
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
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: ask about delivery guarantees upfront — at-least-once is simpler; exactly-once changes your checkpoint and sink design.</p>
          </div>
          <p>
            Walk your interviewer through the diagram by data flow. Events enter from Kafka, get partitioned by key, and flow through a DAG of stateful operators.
            We checkpoint operator state to durable storage so TaskManager crashes recover without data loss. Windowed aggregations fire on event time using watermarks for out-of-order events.
            Results sink to databases or downstream topics with idempotent or two-phase-commit writes for end-to-end exactly-once.
          </p>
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
          <p>
            Next we walk through each box on the diagram. Start with cluster coordination, then processing semantics, then fault tolerance.
          </p>
          <section>
            <p>The JobManager coordinates the entire cluster — single point of coordination, not of data processing.</p>
            <h3>JobManager: The Brain</h3>
            <CodeBlock language="text" code={jmDesc} />
          </section>

          <section>
            <p>TaskManagers do the actual work — each hosts operator subtasks and local RocksDB state.</p>
            <h3>TaskManager: The Muscle</h3>
            <CodeBlock language="text" code={tmDesc} />
          </section>

          <section>
            <p>Operator chaining cuts network hops between lightweight transforms — mention it when discussing latency.</p>
            <h3>Operator Chaining (Key Optimization)</h3>
            <CodeBlock language="text" code={operatorChaining} />
          </section>

          <section>
            <p>This is where aggregation happens — exact vs approximate is the key decision.</p>
            <h3>Windowing (The Heart of Stream Processing)</h3>
            <CodeBlock language="text" code={windowing} />
          </section>

          <section>
            <p>Event time vs processing time is the conceptual fork — your watermark strategy follows from this choice.</p>
            <h3>Event Time vs Processing Time vs Ingestion Time</h3>
            <CodeBlock language="text" code={eventTimeVsProcessing} />
          </section>

          <section>
            <p>Watermarks are the hardest concept — spend time here if your interviewer signals senior depth.</p>
            <h3>Watermarks & Late Data (The Hardest Concept)</h3>
            <CodeBlock language="text" code={watermarks} />
          </section>

          <section>
            <p>Stream processing aggregates events into queryable state.</p>
            <h3>State Management (What Makes Flink Special)</h3>
            <CodeBlock language="text" code={stateManagement} />
          </section>

          <section>
            <p>Checkpointing is how Flink delivers exactly-once — walk through barrier alignment and state snapshots.</p>
            <h3>Checkpointing: Exactly-Once Guarantee (Deep Dive)</h3>
            <CodeBlock language="text" code={checkpointing} />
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
          <p>These are operator-facing APIs — sketch job submission and savepoint endpoints so the interviewer sees how teams manage running jobs.</p>
          <section>
            <h3>DataStream API (Java)</h3>
            <CodeBlock language="java" code={dataStreamApi} />
          </section>
          <section>
            <h3>Flink SQL</h3>
            <CodeBlock language="sql" code={flinkSql} />
          </section>
          <section>
            <h3>Job Management REST API</h3>
            <CodeBlock language="text" code={restManagementApi} />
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
          <p>There is no traditional schema here — explain how Kafka offsets, RocksDB state, and checkpoint metadata fit together.</p>
          <section>
            <h3>State Backend: RocksDB Internal Structure</h3>
            <CodeBlock language="text" code={rocksdbStructure} />
          </section>
          <section>
            <h3>Checkpoint Metadata</h3>
            <CodeBlock language="json" code={checkpointMetadata} />
          </section>
          <section>
            <h3>Example Job: Source & Sink Topics</h3>
            <CodeBlock language="text" code={exampleConnectorTopics} />
          </section>
          <section>
            <h3>Kafka Source Offset Tracking</h3>
            <CodeBlock language="text" code={offsetTracking} />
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
          <p>Checkpoint failures, backpressure, and state recovery after worker crash are core topics.</p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftTableRows}
          />
          <section>
            <h3>Recovery Flow (Detailed)</h3>
            <CodeBlock language="text" code={recoveryFlow} />
          </section>
          <section>
            <h3>Exactly-Once Sinks (The Last Mile)</h3>
            <CodeBlock language="text" code={exactlyOnceSinks} />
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
          <p>CEP patterns, side outputs, and dynamic scaling are senior follow-ups.</p>
          <section>
            <h3>Flink vs Spark Structured Streaming vs Kafka Streams</h3>
            <ContentTable
              headers={["Aspect", "Flink", "Spark Structured Streaming", "Kafka Streams"]}
              rows={[
                { aspect: "Processing model", flink: "True streaming (event-at-a-time)", spark: "Micro-batch (100ms+ intervals)", kafka: "True streaming (event-at-a-time)" },
                { aspect: "Latency", flink: "< 100ms", spark: "> 100ms (batch interval)", kafka: "< 10ms" },
                { aspect: "State management", flink: "RocksDB (TB-scale, incremental checkpoints)", spark: "State store (limited)", kafka: "RocksDB (embedded)" },
                { aspect: "Exactly-once", flink: "Barrier-based (Chandy-Lamport)", spark: "Micro-batch atomicity", kafka: "Kafka transactions" },
                { aspect: "Windowing", flink: "Rich (tumbling, sliding, session, custom)", spark: "Tumbling, sliding (limited session)", kafka: "Tumbling, sliding, session" },
                { aspect: "Event time", flink: "First-class (watermarks, late data)", spark: "Supported (watermarks)", kafka: "Supported" },
                { aspect: "Deployment", flink: "Standalone, YARN, K8s", spark: "Spark cluster (YARN, K8s)", kafka: "Embedded in app (no cluster)" },
                { aspect: "SQL support", flink: "Flink SQL (full SQL)", spark: "Spark SQL (mature)", kafka: "KSQL / ksqlDB" },
                { aspect: "Best for", flink: "Complex event processing, large state", spark: "Batch + stream unification", kafka: "Simple stream processing inside services" },
                { aspect: "Cluster overhead", flink: "Full cluster (JMs + TMs)", spark: "Full Spark cluster", kafka: "None (library)" },
              ]}
            />
          </section>

          <section>
            <h3>Backpressure: Credit-Based Flow Control</h3>
            <CodeBlock language="text" code={backpressure} />
          </section>

          <section>
            <h3>Rescaling (Changing Parallelism Without Data Loss)</h3>
            <CodeBlock language="text" code={rescaling} />
          </section>

          <section>
            <h3>Production Monitoring</h3>
            <CodeBlock language="text" code={monitoringMetrics} />
          </section>

          <section>
            <h3>Common Anti-Patterns</h3>
            <CodeBlock language="text" code={antiPatterns} />
          </section>

          <section>
            <h3>Related problems</h3>
            <p>
              Flink patterns here apply to analytics in <strong>#38 User Analytics Pipeline</strong> and fraud windows in
              <strong> #75 Fraud Detection</strong>. Kafka fundamentals are in concept <strong>#18 Kafka Architecture</strong>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip RocksDB internals unless staff.</p>
              <ul className="minute-cut-list">
                <li>Event-time vs processing-time + watermarks (5 min)</li>
                <li>at-least-once vs exactly-once + idempotent sinks (7 min)</li>
                <li>tumbling/sliding/session windows with one example each (8 min)</li>
                <li>checkpointing sketch (5 min)</li>
              </ul>
            </li>
              <li>Open with event-time vs processing-time — watermarks and late-arriving data are the first depth signal interviewers expect.</li>
              <li>Draw source → Kafka → stream processor → sink and label which stages need at-least-once vs exactly-once semantics.</li>
              <li>Explain checkpointing and idempotent sinks as the practical path to exactly-once without two-phase commit everywhere.</li>
              <li>Compare tumbling, sliding, and session windows with a concrete use case for each (billing, metrics, user sessions).</li>
              <li>Mention backpressure and credit-based flow control when downstream sinks (DB, API) cannot keep pace with ingress.</li>
              <li>Cover state store sizing with RocksDB and changelog topics for fault-tolerant keyed state.</li>
              <li>Common pitfall: treating stream processing as batch-with-smaller-files — unbounded state and out-of-order events need explicit handling.</li>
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
          <p>Your interviewer will push on framework choice and delivery semantics. Walk through Flink vs Spark Streaming and state what you&apos;d pick for sub-100ms event processing.</p>
          <section>
            <h3>Flink vs Kafka Streams vs Spark Structured Streaming</h3>
            <ContentTable
              headers={["Dimension", "Apache Flink", "Kafka Streams", "Spark Structured Streaming"]}
              rows={[
                {
                  Dimension: "Deployment",
                  "Apache Flink": "Separate cluster (JobManager/TaskManager)",
                  "Kafka Streams": "Embedded in app (library, no cluster)",
                  "Spark Structured Streaming": "Separate cluster (Driver + Executors)"
                },
                {
                  Dimension: "State management",
                  "Apache Flink": "Native RocksDB state backend, large state (TB scale)",
                  "Kafka Streams": "RocksDB state stores per partition",
                  "Spark Structured Streaming": "In-memory + checkpoints (less suited for huge state)"
                },
                {
                  Dimension: "Event-time processing",
                  "Apache Flink": "First-class (watermarks, out-of-order handling)",
                  "Kafka Streams": "Limited (wall clock timestamps mainly)",
                  "Spark Structured Streaming": "Event-time via watermarks (added in Spark 2.1)"
                },
                {
                  Dimension: "Exactly-once",
                  "Apache Flink": "✅ Native (Chandy-Lamport checkpoints)",
                  "Kafka Streams": "✅ Via Kafka txns",
                  "Spark Structured Streaming": "✅ Via write-ahead log"
                },
                {
                  Dimension: "Latency",
                  "Apache Flink": "Milliseconds (true streaming)",
                  "Kafka Streams": "Milliseconds (true streaming)",
                  "Spark Structured Streaming": "Seconds (micro-batch) (default 1s trigger)"
                },
                {
                  Dimension: "Operational complexity",
                  "Apache Flink": "High (separate cluster to manage)",
                  "Kafka Streams": "Low (just a library, no infra)",
                  "Spark Structured Streaming": "Medium (Spark cluster) but familiar to batch teams"
                }
              ]}
            />

            <div className="stack-sm" style={{ marginTop: "1.5rem" }}>
              <h4>Best for:</h4>
              <ul>
                <li><strong>Apache Flink</strong>: Complex CEP, large stateful joins, millisecond latency SLAs</li>
                <li><strong>Kafka Streams</strong>: Simple per-event enrichment, filter, transform within Kafka ecosystem</li>
                <li><strong>Spark Structured Streaming</strong>: Teams already using Spark; mix of batch + streaming (Lambda architecture)</li>
              </ul>

              <h4>Decision Framework:</h4>
              <ul>
                <li>If latency <strong>&gt; 1 second</strong> is acceptable and team knows Spark → use <strong>Spark Structured</strong>.</li>
                <li>If latency must be <strong>&lt; 100ms</strong> and complex stateful logic is needed → use <strong>Flink</strong>.</li>
                <li>If processing is simple and you want <strong>no new cluster</strong> to manage → use <strong>Kafka Streams</strong>.</li>
              </ul>
            </div>
          </section>

          <section>
            <h3>Tumbling vs Sliding vs Session Windows</h3>
            <CodeBlock language="text" code={windowTypes} />
          </section>

          <section>
            <h3>Exactly-Once in Stream Processing: Cost vs. Necessity</h3>
            <CodeBlock language="text" code={exactlyOnceCost} />
          </section>
        </div>
      ),
    },
  ],
};
