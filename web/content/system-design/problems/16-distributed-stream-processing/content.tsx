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
    "arch50": "Show domain depth beyond the baseline: async pipelines, consistency semantics, and operational SLOs.",
    "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  "preamble": {
    "prompt": "Design Distributed Stream Processing System (Apache Flink).",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Windowing (tumbling, sliding, session), Watermarks & late data, Exactly-once in Flink/Spark?",
        "why": "Forces scope negotiation — senior candidates trim before drawing boxes."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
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
      "Clarify scale (DAU, QPS, data volume) for distributed stream processing in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design Windowing (tumbling, sliding, session)?",
      "answer": "Windowing (tumbling, sliding, session): use event-time windows keyed by user/session ID. Tumbling = fixed non-overlapping buckets (e.g. 1 min); sliding = overlapping with slide interval for moving averages; session = gap-based (e.g. 30s inactivity closes window). Store aggregates in RocksDB keyed state; emit on watermark crossing window end. Allow 1–5 min lateness via allowedLateness + side output for corrections.",
      "level": "senior"
    },
    {
      "question": "How would you design watermarks & late data?",
      "answer": "watermarks & late data: watermarks bound event-time progress — per partition monotonic, merged upstream as the minimum. When watermark ≥ windowEnd, fire the window result. Late events: drop (strict SLA), route to side output, or update if within allowedLateness (trades accuracy for state retention cost). Idle sources need periodic watermark advancement to unblock downstream windows.",
      "level": "senior"
    },
    {
      "question": "How would you design exactly-once in Flink/Spark?",
      "answer": "exactly-once in Flink/Spark: true exactly-once end-to-end needs idempotent sinks + transactional offset commit (Kafka two-phase commit sink) or dedup table. At-least-once + idempotent writes is the pragmatic default. Define which side effects must be exactly-once (billing) vs can lag (analytics). Flink checkpoint + two-phase commit; Spark structured streaming uses WAL + idempotent foreachBatch.",
      "level": "senior"
    },
    {
      "question": "How would you design stateful operators?",
      "answer": "stateful operators: partition state by key so each subtask owns disjoint keys (Kafka partition affinity). Use embedded RocksDB for large state; heap for small counters. On rescale, state redistributes via savepoint restore. Watch state size growth — TTL on windows, incremental cleanup on timer. Avoid unbounded ListState without compaction.",
      "level": "staff"
    },
    {
      "question": "How would you design checkpointing?",
      "answer": "checkpointing: inject aligned barriers through the DAG; when all operators ack, snapshot keyed state + input offsets atomically. On failure, restart from last completed checkpoint — replay from Kafka offset with idempotent sinks. Savepoints enable code upgrades with state schema migration. Size checkpoints to remote storage (S3); tune interval vs recovery time (30s–5min typical).",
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
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core distributed stream processing flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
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
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <CapacityTable rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>JobManager: The Brain</h3>
            <CodeBlock language="text" code={jmDesc} />
          </section>

          <section>
            <h3>TaskManager: The Muscle</h3>
            <CodeBlock language="text" code={tmDesc} />
          </section>

          <section>
            <h3>Operator Chaining (Key Optimization)</h3>
            <CodeBlock language="text" code={operatorChaining} />
          </section>

          <section>
            <h3>Windowing (The Heart of Stream Processing)</h3>
            <CodeBlock language="text" code={windowing} />
          </section>

          <section>
            <h3>Event Time vs Processing Time vs Ingestion Time</h3>
            <CodeBlock language="text" code={eventTimeVsProcessing} />
          </section>

          <section>
            <h3>Watermarks & Late Data (The Hardest Concept)</h3>
            <CodeBlock language="text" code={watermarks} />
          </section>

          <section>
            <h3>State Management (What Makes Flink Special)</h3>
            <CodeBlock language="text" code={stateManagement} />
          </section>

          <section>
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
          <section>
            <h3>State Backend: RocksDB Internal Structure</h3>
            <CodeBlock language="text" code={rocksdbStructure} />
          </section>
          <section>
            <h3>Checkpoint Metadata</h3>
            <CodeBlock language="json" code={checkpointMetadata} />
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
            <h3>Interview Walkthrough</h3>
            <ul>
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
