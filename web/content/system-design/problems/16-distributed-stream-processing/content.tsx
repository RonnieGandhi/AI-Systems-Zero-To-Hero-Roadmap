import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, Formula, FormulaList, FlowList, ProseBlock } from "@/content/components";

const capacityRows = [
  { metric: "Events ingested / sec", calculation: "Given. About 500 jobs share them, and each event is read by about 2.5 jobs on average, so a job averages 50M x 2.5 / 500", value: "50M (250K per job read rate)" },
  { metric: "Avg event size", calculation: "Given", value: "500 bytes" },
  { metric: "Ingestion throughput", calculation: "50M x 500 B", value: "25 GB/sec" },
  { metric: "CPU cores needed", calculation: "50M/s x 2.5 jobs reading each event / 10K events/s per core = 12,500, plus 25% headroom", value: "~15,600 cores" },
  { metric: "TaskManagers", calculation: "16,000 cores / 8 cores each", value: "2,000 (8 cores, 32 GB, 4 slots each)" },
  { metric: "Task slots", calculation: "2,000 x 4", value: "8,000 (about 16 per job)" },
  { metric: "Flink clusters and JobManagers", calculation: "2,000 TaskManagers / 100 per cluster, 3 JobManagers each", value: "20 clusters, 60 JobManagers" },
  { metric: "Stateful jobs", calculation: "20 clusters x 25 jobs", value: "500" },
  { metric: "Avg keyed state per job", calculation: "Given", value: "100 GB" },
  { metric: "Total state", calculation: "500 x 100 GB", value: "50 TB" },
  { metric: "State per TaskManager", calculation: "50 TB / 2,000", value: "25 GB on local NVMe (about 6 GB per slot)" },
  { metric: "Incremental checkpoint (every 1 min)", calculation: "~1% churn: 1 GB per job x 500 jobs", value: "~1 GB per job, ~500 GB per cycle" },
  { metric: "Checkpoint write bandwidth", calculation: "500 GB / 60 s, spread over 2,000 TaskManagers", value: "~8 GB/s total, ~4 MB/s per TaskManager" },
  { metric: "Checkpoint storage (S3)", calculation: "~50 TB of live SST files + 3 retained increments of ~500 GB", value: "~52 TB" },
  { metric: "Network (keyBy shuffle)", calculation: "Jobs read 25 GB/s x 2.5 = 62.5 GB/s. Chained filters and local pre-aggregation keep about 40% of that for the keyBy shuffle", value: "~25 GB/sec cluster-wide (~12.5 MB/s per TaskManager)" },
];

const operatorChainingDiagram = `Without chaining:
Source -> [network serialization] -> Map -> [network serialization] -> Filter -> [network serialization] -> Sink

With chaining:
[Source -> Map -> Filter] -> [network serialization] -> [Sink]`;

const tumblingWindow = `events.keyBy(e -> e.userId)
    .window(TumblingEventTimeWindows.of(Time.minutes(5)))
    .sum("amount");`;

const sessionWindow = `events.keyBy(e -> e.userId)
    .window(EventTimeSessionWindows.withGap(Time.minutes(5)))
    .aggregate(new SessionDurationAggregator());`;

const lateDataWindows = `.window(TumblingEventTimeWindows.of(Time.minutes(5)))
.allowedLateness(Time.minutes(1))`;

const stateCounter = `// Count events per user over the last 1 hour
ValueState<Long> count;

processElement(Event e) {
    count.update(count.value() + 1);
}`;

const checkpointBarrierDiagram = `[event] [event] [BARRIER-N] [event] [event] [BARRIER-N+1] ...

Channel A: [event] [BARRIER-N] [event] ...
Channel B: [event] [event] [event] [BARRIER-N] ...`;

const ftTableRows = [
  {
    concern: "TaskManager crash",
    solution: "The JobManager detects missing heartbeats, restores the job from the latest completed checkpoint, and redeploys subtasks to surviving or newly provisioned TaskManagers. Detection plus restore is budgeted at under 5 minutes.",
  },
  {
    concern: "JobManager crash",
    solution: "A standby JobManager is elected via ZooKeeper or Kubernetes leader election, recovering job metadata and the latest checkpoint state directly from durable storage.",
  },
  {
    concern: "State loss",
    solution: "State is persisted to S3 every minute through incremental checkpoints, so RocksDB state is rebuilt from SST files during recovery. Local recovery keeps a copy on the node's NVMe for the common case where the slot returns to the same machine.",
  },
  {
    concern: "Slow operator (backpressure)",
    solution: "Credit-based flow control makes upstream operators stop sending when downstream buffers fill, so nothing is dropped and memory stays bounded. The pressure climbs to the Kafka sources, where it shows up as consumer lag instead of data loss.",
  },
  {
    concern: "Out-of-order events",
    solution: "Event-time watermarks with a 5 second tolerance, then 2 minutes of allowed lateness and a side output, so windows fire promptly and still absorb delayed records. withIdleness stops a silent partition from freezing the watermark.",
  },
  {
    concern: "Kafka offset drift",
    solution: "Consumer partition offsets are persisted inside Flink checkpoint state rather than Kafka commit logs, guaranteeing exactly-once alignment between consumer offsets and operator state during recovery, while external side-effect guarantees depend on the downstream sink implementation.",
  },
  {
    concern: "Checkpoint failure",
    solution: "By default the job fails after a single failed checkpoint (the tolerable failed checkpoints setting is 0). Raising it keeps the job running through a brief S3 hiccup, but a crash then restores from an older checkpoint and replays more Kafka data. Alert on consecutive failures.",
  },
  {
    concern: "Skewed keys",
    solution: "Invoking rebalance() redistributes unkeyed stream records evenly but does not solve a hot logical key because keyBy() immediately repartitions records by key hash back to the same subtask. Genuine hot keys are mitigated by two-stage aggregation (local pre-aggregation or key salting with sub-key shards followed by a second-stage merge), or by redesigning the partitioning key when business semantics permit.",
  },
];

const rescaleStopRequest = `POST /jobs/{id}/stop
Content-Type: application/json

{"targetDirectory": "s3://checkpoints/savepoints", "drain": false}`;

const rescaleRunRequest = `POST /jars/{id}/run
Content-Type: application/json

{"savepointPath": "s3://checkpoints/savepoints/savepoint-01", "parallelism": 16}`;

const streamPipelineTypes = `// Illustrative platform-level streaming contract (for conceptual architecture modeling, distinct from Flink's Java DataStream SDK)
// Stream execution topology configuration
export interface StreamExecutionConfig {
  jobName: string;
  parallelism: number;
  checkpointIntervalMs: number;
  checkpointMode: "EXACTLY_ONCE" | "AT_LEAST_ONCE";
  minPauseBetweenCheckpointsMs: number;
  stateBackend: "EmbeddedRocksDB" | "HashMap";
}

// Event-time watermark extraction strategy
export interface WatermarkStrategy<T> {
  maxOutOfOrdernessMs: number; // 5000 in this design
  extractTimestamp: (event: T) => number;
  idleTimeoutMs?: number;
}

// Windowing definition across streaming events
export interface WindowDefinition {
  type: "tumbling" | "sliding" | "session" | "global";
  sizeMs: number;
  slideMs?: number;
  sessionGapMs?: number;
  allowedLatenessMs?: number;
}

// Streaming pipeline operator contract
export interface DataStream<T> {
  filter(predicate: (event: T) => boolean): DataStream<T>;
  map<TNext>(mapper: (event: T) => TNext): DataStream<TNext>;
  keyBy<TKey>(keySelector: (event: T) => TKey): KeyedStream<TKey, T>;
  sinkTo(destination: string, semantic: "EXACTLY_ONCE" | "AT_LEAST_ONCE"): void;
}

export interface KeyedStream<TKey, T> {
  window(definition: WindowDefinition): WindowedStream<TKey, T>;
}

export interface WindowedStream<TKey, T> {
  aggregate<TAcc, TResult>(aggregator: Aggregator<T, TAcc, TResult>): DataStream<TResult>;
  sideOutputLateData(tag: string): WindowedStream<TKey, T>;
}

export interface Aggregator<T, TAcc, TResult> {
  createAccumulator(): TAcc;
  add(event: T, accumulator: TAcc): TAcc;
  merge(a: TAcc, b: TAcc): TAcc; // needed for session windows and two-stage aggregation
  getResult(accumulator: TAcc): TResult;
}`;

const dataStreamApi = `// Java DataStream API. Fraud detection: flag users with >5 failed payments in 10 minutes
StreamExecutionEnvironment env = StreamExecutionEnvironment.getExecutionEnvironment();

env.setStateBackend(new EmbeddedRocksDBStateBackend());
env.enableCheckpointing(60_000, CheckpointingMode.EXACTLY_ONCE);
env.getCheckpointConfig().setMinPauseBetweenCheckpoints(30_000);

KafkaSource<PaymentEvent> source = KafkaSource.<PaymentEvent>builder()
    .setBootstrapServers("kafka-broker:9092")
    .setTopics("payment-events")
    .setGroupId("fraud-detection-group")
    .setStartingOffsets(OffsetsInitializer.earliest())
    .setValueOnlyDeserializer(new PaymentEventDeserializationSchema())
    .build();

WatermarkStrategy<PaymentEvent> watermarkStrategy = WatermarkStrategy
    .<PaymentEvent>forBoundedOutOfOrderness(Duration.ofSeconds(5))
    .withTimestampAssigner((event, ts) -> event.getTimestamp());

DataStream<PaymentEvent> events = env.fromSource(
    source,
    watermarkStrategy,
    "KafkaSource"
);

DataStream<FraudAlert> alerts = events
    .filter(e -> e.getStatus().equals("FAILED"))
    .keyBy(PaymentEvent::getUserId)
    .window(SlidingEventTimeWindows.of(Time.minutes(10), Time.minutes(1)))
    .aggregate(new CountAggregator())
    .filter(count -> count.getValue() > 5)
    .map(count -> new FraudAlert(count.getUserId(), count.getValue()));

KafkaSink<FraudAlert> sink = KafkaSink.<FraudAlert>builder()
    .setBootstrapServers("kafka-broker:9092")
    .setRecordSerializer(
        KafkaRecordSerializationSchema.builder()
            .setTopic("fraud-alerts")
            .setValueSerializationSchema(new AlertSerializationSchema())
            .build()
    )
    .setDeliveryGuarantee(DeliveryGuarantee.EXACTLY_ONCE)
    .setTransactionalIdPrefix("fraud-alerts-sink")
    .build();

alerts.sinkTo(sink);

env.execute("Fraud Detection Job");`;

const flinkSql = `-- Fraud detection using sliding HOP window in SQL
CREATE TABLE payment_events (
    user_id STRING,
    amount DECIMAL(10,2),
    status STRING,
    event_time TIMESTAMP(3),
    WATERMARK FOR event_time AS event_time - INTERVAL '5' SECOND
) WITH (
    'connector' = 'kafka',
    'topic' = 'payment-events',
    'properties.bootstrap.servers' = 'kafka:9092',
    'format' = 'json'
);

SELECT user_id, COUNT(*) AS fail_count
FROM payment_events
WHERE status = 'FAILED'
GROUP BY user_id, HOP(event_time, INTERVAL '1' MINUTE, INTERVAL '10' MINUTE)
HAVING COUNT(*) > 5;`;

const restManagementApi = `POST /jars/upload HTTP/1.1
# Upload the compiled job JAR to the cluster dispatcher

POST /jars/{jar_id}/run HTTP/1.1
Content-Type: application/json

{ "savepointPath": "s3://checkpoints/savepoints/savepoint-01", "parallelism": 16 }
# Submit the job, optionally restoring from a savepoint

GET /jobs HTTP/1.1
# List jobs with their status

GET /jobs/{job_id} HTTP/1.1
# Retrieve the execution graph and per-vertex status

GET /jobs/{job_id}/vertices/{vertex_id}/backpressure HTTP/1.1
# Per-subtask backpressure ratios for one operator

POST /jobs/{job_id}/savepoints HTTP/1.1
Content-Type: application/json

{ "target-directory": "s3://checkpoints/savepoints", "cancel-job": false }
# Trigger an asynchronous savepoint and poll for completion

POST /jobs/{job_id}/stop HTTP/1.1
Content-Type: application/json

{ "targetDirectory": "s3://checkpoints/savepoints", "drain": false }
# Stop with a savepoint, used for upgrades and rescaling

PATCH /jobs/{job_id}?mode=cancel HTTP/1.1
# Cancel a running job without a savepoint

GET /jobs/{job_id}/checkpoints HTTP/1.1
# Checkpoint history, durations and sizes

GET /taskmanagers HTTP/1.1
# List registered TaskManagers and free slots`;

const rocksdbStructure = `Per TaskManager, per keyed operator directory layout:

/tmp/flink-state/job-abc123/op-window-agg/
  ├── 000042.sst    (Sorted String Table: immutable, sorted key-value pairs)
  ├── 000043.sst
  ├── 000044.sst
  ├── MANIFEST      (tracks which SST files are current)
  └── OPTIONS       (RocksDB configuration)`;

const checkpointMetadata = `{
  "checkpoint_id": 42,
  "job_id": "abc123",
  "timestamp": "2026-03-14T10:01:00Z",
  "duration_ms": 3500,
  "state_size_bytes": 1073741824,
  "is_incremental": true,
  "operator_states": [
    {
      "operator_id": "source-kafka",
      "subtask_states": [
        { "subtask": 0, "offset": { "partition-0": 5000150, "partition-1": 4200300 } },
        { "subtask": 1, "offset": { "partition-2": 3100200, "partition-3": 2800100 } }
      ]
    },
    {
      "operator_id": "window-aggregate",
      "subtask_states": [
        { "subtask": 0, "state_handle": "s3://checkpoints/job-abc/chk-42/tm-1/sst-files/" },
        { "subtask": 1, "state_handle": "s3://checkpoints/job-abc/chk-42/tm-2/sst-files/" }
      ]
    }
  ]
}`;

const exampleConnectorTopics = `# Source topic configuration
source_topic:
  name: payment-events
  partitions: 128 # Keyed by user_id for per-user ordering (this large job runs at parallelism 128, vs the 16-slot average)
  event_fields:
    - event_id
    - user_id
    - amount
    - merchant_id
    - timestamp

# Sink destinations matching architecture diagram
sink_destinations:
  fraud-alerts:
    target: Kafka (partitioned by user_id for real-time alert consumers)
  fraud-scores:
    target: Elasticsearch (analyst search dashboard)
  daily-aggregates:
    target: ClickHouse (OLAP rollups)
  flagged-users:
    target: PostgreSQL (serving database for blocklist API)
  raw-archive:
    target: S3 / Parquet (data lake bounded batch sink)

# Source partition count and operator parallelism alignment:
# Kafka partitioning by user_id preserves per-user ordering at the Kafka-source level.
# Matching 128 Kafka partitions with source parallelism 128 gives each source subtask exactly one partition.
# However, Flink keyBy(user_id) independently maps keys to Flink key groups and downstream subtasks.
# Therefore, a keyed network repartition/shuffle can still occur even when Kafka partitions and Flink parallelism match numerically.`;

const monitoringMetrics = `critical_metrics:
  lastCheckpointDuration:
    description: Alert if trending upward, indicating excessive state size or S3 throttling
  lastCheckpointSize:
    description: Alert if growing unbounded, signaling state retention leaks
  numRecordsInPerSecond:
    description: Monitors raw ingress event velocity
  numRecordsOutPerSecond:
    description: Monitors sink egress throughput
  currentInputWatermark:
    description: Stalled values indicate upstream source delays or paused partitions
  busyTimeMsPerSecond:
    description: Values exceeding 900ms per second indicate subtask CPU saturation
  backPressuredTimeMsPerSecond:
    description: Sustained high values (hundreds of ms per second) mean a downstream operator is the bottleneck

warning_metrics:
  numLateRecordsDropped:
    description: Tracks events discarded after exceeding allowed lateness
  numberOfFailedCheckpoints:
    description: Tracks consecutive snapshot failures against durable storage
  numRestarts:
    description: Monitors worker crash and recovery frequency
  managedMemoryUsage:
    description: Tracks RocksDB off-heap cache and buffer pool consumption

alert_rules:
  checkpoint_duration_p99:
    condition: "> 1 * checkpoint_interval warns, > 2 * checkpoint_interval is critical"
    severity: critical
  consecutive_failed_checkpoints:
    condition: ">= 2"
    severity: high
  consumer_lag:
    condition: "increasing monotonically over 5 minutes"
    severity: high
  watermark_lag:
    condition: "> 5 minutes"
    severity: high`;

export const content: ProblemContent = {
  slug: "16-distributed-stream-processing",
  quickCard: {
    kind: "hld",
    archetype: "A Flink dataflow where barrier checkpoints to S3 give exactly-once internal state. Event-time watermarks and sink protocols finish the guarantee.",
    decisions: [
      { choice: "Event time with bounded out-of-orderness watermarks", why: "Replays stay deterministic and late arrivals land in the right window. The price is waiting out the tolerance and a policy for later data." },
      { choice: "EmbeddedRocksDB backend with incremental checkpoints", why: "50 TB of keyed state cannot live on heap. Uploading only new SST files writes about 1 GB per job instead of a full 100 GB snapshot." },
      { choice: "Aligned barrier checkpoints every minute to S3", why: "Offsets and operator state snapshot in one epoch, so recovery resumes at the barrier. Unaligned mode avoids stalls but writes larger snapshots." },
      { choice: "Two-phase commit to Kafka, idempotent upserts to databases", why: "Checkpoints cover only internal state. Sinks commit on checkpoint completion or write by deterministic key so replays add no duplicates." },
      { choice: "Fix max_parallelism at job creation, rescale via savepoints", why: "Key groups are the unit of state redistribution and their count cannot change later. The default floor is 128." },
    ],
    numbers: [
      { label: "events ingested per second", value: "50M" },
      { label: "ingestion throughput", value: "25 GB/sec" },
      { label: "total keyed state", value: "50 TB" },
      { label: "recovery RTO target", value: "< 5 minutes" },
    ],
    failures: [
      { what: "Checkpoint duration exceeds the interval", fix: "Enable incremental checkpoints, add RocksDB compaction threads, shorten window state lifetimes, and stretch the interval to 120 seconds." },
      { what: "One hot key sends 10x events to a single subtask", fix: "rebalance() before keyBy() cannot help. Use two-stage aggregation with salted keys or local pre-aggregation, then merge." },
      { what: "Watermark stalls on an idle source partition", fix: "Set withIdleness on the watermark strategy, inject heartbeats, and alert when watermark lag passes 5 minutes." },
    ],
    followUps: [
      "A TaskManager dies. Walk through recovery from detection to resumed processing.",
      "How do you upgrade or rescale a stateful job with minimal downtime?",
      "Events arrive after allowed lateness. Where do they go and how are they reconciled?",
    ],
  },
  stars: 4,
  category: "data-analytics",
  difficulty: "medium",
  companies: ["Netflix", "Uber", "LinkedIn", "Stripe"],
  relatedConcepts: ["18-kafka-architecture-and-guarantees", "20-stream-processing-basics", "17-message-queues-fundamentals", "07-cap-theorem-and-consistency-models", "37-backpressure-and-load-shedding", "36-data-serialization-and-schema-evolution"],
  seniorDepth: {
    "slug": "16-distributed-stream-processing",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Draw Kafka into a Flink cluster (JobManagers, TaskManagers with RocksDB state) and out to sinks. State 50M events/sec, 25 GB/s ingest and 50 TB of keyed state, and say that barrier checkpoints to S3 every 60 seconds are the fault-tolerance backbone.",
      "arch50": "Add event-time watermarks with 5 seconds of tolerance and 2 minutes of allowed lateness, tumbling, sliding and session windows, and the sink story: two-phase commit for Kafka and idempotent upserts for databases. Tie incremental checkpoints (about 1 GB per job per minute) to RocksDB compaction.",
      "arch75": "Staff: hot keys solved by two-stage aggregation, savepoint upgrades with explicit operator uids and max_parallelism 1,024, restore math for 25 GB per TaskManager, the cell layout of 20 clusters, and what breaks first at 10x."
    },
    "preamble": {
      "prompt": "Design a distributed stream processing platform on Apache Flink that ingests 50M events/sec (25 GB/s), runs 500 stateful windowed jobs holding 50 TB of keyed state, and delivers results to Kafka, Elasticsearch, PostgreSQL and ClickHouse with sub-second per-operator latency and a recovery time under 5 minutes.",
      "clarifyingQuestions": [
        {
          "question": "Which pipelines need true exactly-once output and which can use idempotent sinks?",
          "why": "Exactly-once into Kafka uses a transaction that commits only after a checkpoint completes, so output lags by the 60 second checkpoint interval. Dashboards that upsert by key and window keep the under 5 second target, so the answer decides which jobs pay that latency."
        },
        {
          "question": "How late can events arrive, and what should happen to the ones that miss the window?",
          "why": "Mobile buffering makes lateness real. A 5 second watermark tolerance plus 2 minutes of allowed lateness keeps windows open and in RocksDB longer, and anything later goes to a side output for batch reconciliation."
        },
        {
          "question": "What recovery time and replay budget do we accept?",
          "why": "The 5 minute RTO and the 60 second checkpoint interval set the design. A shorter interval shrinks replay but raises S3 writes above the 500 GB per cycle (about 8 GB/s) we already assume."
        },
        {
          "question": "Do jobs share one cluster, and how large is the biggest key?",
          "why": "One JobManager cannot manage 500 jobs and 2,000 TaskManagers, so the design uses 20 clusters of about 25 jobs. A key holding most of a job's traffic forces salting and a second aggregation stage."
        }
      ],
      "inScope": [
        "Event-time windows, watermarks and the late data policy",
        "Keyed state on RocksDB with incremental checkpoints to S3",
        "Aligned and unaligned checkpoints, savepoints and recovery math",
        "Exactly-once sinks: Kafka two-phase commit, idempotent upserts, S3 committers",
        "Backpressure, hot keys and rescaling through key groups",
        "Cluster layout and capacity for 50M events/sec"
      ],
      "outOfScope": [
        "Batch ETL and warehouse design on Spark",
        "Kafka broker internals and replication",
        "Model serving and ML feature stores",
        "Flink CEP pattern library internals"
      ],
      "assumptions": [
        "50M events/sec at 500 bytes (25 GB/s), 500 stateful jobs, 100 GB of keyed state per job, 50 TB in total",
        "2,000 TaskManagers (8 cores, 32 GB, 4 slots each) in 20 clusters, each cluster with 3 JobManagers",
        "Checkpoint every 60 seconds to S3 with about 1% churn, so about 1 GB per job and 500 GB per cycle",
        "5 second watermark tolerance, 2 minutes of allowed lateness, recovery time target under 5 minutes"
      ]
    },
    "probes": [
      {
        "question": "Mobile clients send events up to two minutes late. How do you choose the watermark, and when does the 10:00 to 10:05 window fire?",
        "answer": "I use event time with a bounded-out-of-orderness watermark of 5 seconds, so the watermark trails the largest timestamp seen by 5 seconds. The window fires when the watermark passes 10:05, then stays open for 2 minutes of allowed lateness and re-fires an updated result for each late record, so the sink must upsert by key and window start. Anything later goes to a side output and a batch job reconciles it. Every second of tolerance delays every window by a second, so I size the tolerance from the p99 lateness and let allowed lateness absorb the tail. The watermark is the minimum across input partitions, so one idle Kafka partition freezes all windows unless withIdleness is set, and I alert when watermark lag passes 5 minutes.",
        "level": "senior"
      },
      {
        "question": "How do you get exactly-once results into a Kafka topic that billing reads?",
        "answer": "Checkpoints give exactly-once for Flink's own state because source offsets and operator state are snapshotted at the same barrier. For the output I use the Kafka sink in EXACTLY_ONCE mode. Records go into a transaction, which is pre-committed at the barrier and committed only after the checkpoint completes, and billing reads with read_committed. The cost is latency, since output appears only when a checkpoint finishes, about 60 seconds here instead of under 5. The sharp edge is the transaction timeout. It must exceed the checkpoint interval plus restart time and stay under the broker maximum, 15 minutes by default, otherwise an expired transaction is aborted and its records are lost. Dashboards skip transactions and upsert by user and window start.",
        "level": "senior"
      },
      {
        "question": "How does a checkpoint work at 50 TB of state, and what happens when the job is under backpressure?",
        "answer": "The coordinator injects a barrier into every source each 60 seconds. Each operator snapshots when barriers from all its inputs arrive and uploads only the new SST files, about 1 GB per 100 GB job at 1% churn. Across 500 jobs that is about 500 GB per cycle, or 8 GB/s into S3 and 4 MB/s per TaskManager. Compaction rewrites files, so real uploads run higher than the churn estimate. Under backpressure the barrier crawls behind queued records, aligned checkpoints time out, and by default one failed checkpoint fails the job. Unaligned checkpoints let the barrier overtake buffered records at the price of larger snapshots, and buffer debloating shrinks the queues. I alert when duration passes the interval and when two checkpoints fail in a row.",
        "level": "senior"
      },
      {
        "question": "A TaskManager dies. Walk me through detection to resumed processing and say how long it takes.",
        "answer": "The JobManager notices missing heartbeats (the default timeout is 50 seconds, often sooner when the connection drops), cancels the job's tasks, gets replacement slots from the ResourceManager and reads the latest completed checkpoint. A keyed job restarts as a whole, so its 16 slots restore in parallel and each TaskManager pulls about 25 GB at about 1 GB/s, roughly 25 seconds, or less with local recovery when a slot returns to the same machine. With pod scheduling the total is about 30 to 120 seconds, inside the 5 minute target. Then Kafka replay begins from the checkpoint, so a 2 minute gap on an average job reading about 250K events/s is about 30M events. With 25% spare capacity that drains in about 8 minutes, so lag stays above its 30 second target for a while even though recovery itself was fast.",
        "level": "senior"
      },
      {
        "question": "A sink database slows down. What does the job do, and what do you watch?",
        "answer": "Credit-based flow control makes each operator stop sending when its downstream has no free buffers, so the slowdown climbs from the sink to the sources without dropping records. The sources read Kafka more slowly and consumer lag grows, which is safe while lag stays inside retention. In the UI the bottleneck is the first operator that is 100% busy while the ones upstream show high backpressured time. I fix it by raising that operator's parallelism, batching sink writes or shrinking state, and I avoid dropping data inside the job. Barriers slow down too, so I enable unaligned checkpoints if checkpoints start to fail. The general rule from Backpressure and Load Shedding is to push back inside a system you control and shed only at the public edge.",
        "level": "senior"
      },
      {
        "question": "One key carries 90% of a 100K events/sec job's traffic. Why does rebalance not help, and what does?",
        "answer": "keyBy hashes the key to a key group, so every record for that key lands on one subtask no matter what ran before it, and rebalance is undone by the next keyBy. At 90K events/sec that subtask exceeds the roughly 20K events/sec a two-core slot handles, backpressures the whole job and stretches checkpoints. The fix is two-stage aggregation. Stage one pre-aggregates locally per source subtask, then keys by the key plus a salt from 0 to 15, which cuts the hot load to about 5.6K events/sec per subtask. Stage two keys by the original key and merges the 16 partial results per window. This works only for mergeable aggregates such as sums, counts and sketches, adds one shuffle and one window of latency, and non-mergeable logic needs a different partitioning key.",
        "level": "staff"
      },
      {
        "question": "How do you upgrade job code or double the parallelism without losing state?",
        "answer": "I stop the job with a savepoint, which is a full snapshot by default, so a 100 GB job writes 100 GB in about 100 seconds at 1 GB/s. Then I deploy the new code or parallelism and restore, for a gap of a few minutes during which Kafka retains the events and lag drains afterwards. Two things must be right in advance. Every stateful operator needs an explicit uid, or state cannot be matched after the topology changes, and max_parallelism must have been set high at creation, here 1,024, because the key-group count cannot change. A key group is then about 100 MB and moves as a unit. For zero downtime I start the new job from the savepoint in parallel, compare its output, then cut consumers over, relying on idempotent sinks to absorb the overlap at the cost of double compute.",
        "level": "staff"
      },
      {
        "question": "Why RocksDB, and what limits it at 50 TB?",
        "answer": "Each TaskManager holds about 25 GB across 4 slots, roughly 6 GB per slot against about 3 GB of managed memory, so the heap backend would need the whole state resident as Java objects and would suffer long GC pauses. RocksDB keeps state serialized on local NVMe and caches about half of a slot's working set. Every access pays serialization and sometimes a disk read, so hot keys must fit the cache. The first limit I expect is compaction and write stalls on the SSD rather than CPU, so I benchmark with production key distributions, watch managed memory and compaction pending bytes, and let TTL cleanup expire dedupe-style state. Incremental checkpoints chain through shared SST files, which is why S3 holds about 52 TB for 50 TB of state.",
        "level": "staff"
      },
      {
        "question": "What breaks first at 10x, or 500M events/sec?",
        "answer": "I would not grow the clusters, I would add cells, because each of the 20 clusters is independent and 200 of them keep the same per-cluster numbers. What breaks first is shared infrastructure. Checkpoint traffic rises to about 5 TB per cycle, or 80 GB/s, so every job needs its own S3 prefix to avoid request throttling. 600 JobManagers load ZooKeeper or the Kubernetes API, and Kafka needs far more partitions, which breaks per-key ordering when keys are rehashed. Hot keys scale with traffic, so a key that needed 16 salts now needs about 160. Cost grows linearly, so at that point I would first ask which jobs can move from exactly-once to idempotent sinks and from 60 to 120 second checkpoints.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Single Kafka consumer (under 10K events/sec)",
        "description": "A simple consumer group with in-memory counters handles basic map, filter, and aggregation operations without Flink overhead, allowing the team to ship fast and validate business logic.",
        "components": [
          "Kafka consumer group",
          "In-memory keyed counters",
          "Periodic flush to PostgreSQL",
          "Grafana dashboards"
        ],
        "trigger": "Stateful windows require event-time ordering and consumer lag exceeds 60 seconds at 50K events/sec"
      },
      {
        "phase": "Phase 2: Flink cluster (10K to 5M events/sec)",
        "description": "Deploy Flink with the RocksDB state backend, aligned checkpoints, and watermarks. Split into a JobManager HA group and a TaskManager fleet, connecting Kafka sources and sinks with idempotent or at-least-once output.",
        "components": [
          "Flink JobManager (HA with ZooKeeper)",
          "TaskManagers with RocksDB state",
          "S3 checkpoint storage",
          "Kafka source/sink connectors",
          "Flink SQL for analyst queries"
        ],
        "trigger": "Keyed state exceeds JVM heap limits, checkpoint duration exceeds interval budgets, and billing sinks require end-to-end exactly-once guarantees"
      },
      {
        "phase": "Phase 3: Platform scale (5M to 50M events/sec)",
        "description": "Scale to 2,000 TaskManagers in 20 clusters processing 50M events/sec with 50 TB of keyed state. Use savepoints for controlled stateful upgrades (or blue-green dual-job cutover for zero downtime), two-stage aggregation for hot keys, and Spark batch jobs to reconcile late events beyond allowed lateness.",
        "components": [
          "Auto-scaling TaskManager pool",
          "Two-phase commit Kafka sink (exactly-once)",
          "Two-stage aggregation for hot keys",
          "Spark offline reconciliation",
          "Multi-AZ checkpoint replication"
        ],
        "trigger": "Hot keys run at 10x event rates, and 50 TB of state makes checkpoints exceed 60 seconds without incremental snapshots"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "End-to-end latency, event time to an idempotent sink, for windowed aggregations",
          "target": "< 5 seconds p99",
          "rationale": "The 5 second watermark tolerance and window close dominate. Exactly-once Kafka output adds up to the 60 second checkpoint interval because transactions commit only after a checkpoint completes."
        },
        {
          "metric": "Checkpoint duration",
          "target": "< 60 seconds (the checkpoint interval)",
          "rationale": "About 500 GB is written per cycle. If a checkpoint outlasts the interval the restore point goes stale and Kafka replay after a crash keeps growing."
        },
        {
          "metric": "Kafka consumer lag",
          "target": "< 30 seconds p99",
          "rationale": "Growing lag means a job cannot keep pace with its share of the 50M events/sec. After a failure, lag stays above target for several minutes while the 25% spare capacity drains the replay."
        },
        {
          "metric": "Unplanned job downtime",
          "target": "99.9% per month (about 43 minutes)",
          "rationale": "With a 5 minute recovery target, that budget allows about 8 full restarts a month. Planned upgrades use savepoints and do not count."
        }
      ],
      "incidents": [
        {
          "scenario": "Checkpoint duration exceeds the interval (50 TB state backlog)",
          "detection": "Alert fires when checkpoint duration p99 passes 2x the interval, with failed or expired checkpoints accumulating",
          "mitigation": "Confirm incremental checkpoints are on, add RocksDB compaction threads, shorten window state lifetimes, and temporarily raise the interval to 120 seconds while looking for the slow operator"
        },
        {
          "scenario": "One key receives 10x the events of its peers",
          "detection": "Per-subtask busy time diverges, one TaskManager sits at 100% CPU while others idle, and per-partition lag grows",
          "mitigation": "Rebalance before keyBy cannot fix a hot key. Add two-stage aggregation with salted keys and a merge stage, or redesign the partitioning key, then raise parallelism and tune compaction"
        },
        {
          "scenario": "Watermark stall from an idle source partition",
          "detection": "Windows stop firing and watermark lag exceeds 5 minutes on one partition",
          "mitigation": "Set withIdleness on the watermark strategy, send periodic heartbeat events on quiet partitions, and route stragglers to a side output for review"
        },
        {
          "scenario": "Kafka transaction expires during a long restart",
          "detection": "Sink commit errors after recovery and a gap between source offsets and committed output",
          "mitigation": "Keep the producer transaction timeout above checkpoint interval plus worst-case restart time and below the broker maximum, then replay the affected window from the checkpoint offsets"
        }
      ],
      "costDrivers": [
        "TaskManager compute: 2,000 nodes x 8 cores x 32 GB, the dominant cost at 50M events/sec",
        "S3 checkpoint storage: about 52 TB of live and retained SST files with a 7-day lifecycle on older checkpoints, plus about 8 GB/s of upload traffic",
        "Inter-operator network shuffle: about 25 GB/sec cluster-wide during peak windows, from the 62.5 GB/s the jobs read",
        "RocksDB compaction IOPS on local NVMe disks, about 25 GB of state per TaskManager"
      ],
      "multiRegion": "Run Flink jobs in a single primary region close to Kafka brokers to avoid cross-region shuffle latency. Asynchronously replicate durable checkpoint artifacts and metadata to a secondary region for disaster recovery. Failover restores from the latest replicated checkpoint and replays from the corresponding Kafka source offsets, accepting a reprocessing gap of several minutes as an operational trade-off. Savepoints stay reserved for planned upgrades and migrations."
    }
  },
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
            <li>Process unbounded (infinite) event streams in real-time with sub-second per-operator processing latency</li>
            <li>Support <strong>windowed aggregations</strong>: tumbling, sliding, session, and global windows</li>
            <li>Handle <strong>event-time semantics</strong> with watermarks for out-of-order data</li>
            <li>Support <strong>flexible delivery semantics</strong>: offer at-least-once as the high-throughput baseline for telemetry and analytics, while supporting end-to-end exactly-once (via two-phase commit or idempotent sinks) for billing, inventory, and ledger workloads where duplicate side effects are unacceptable</li>
            <li>Support <strong>stateful operators</strong>: keyed state (per-key counters, aggregates, ML features) persisted durably</li>
            <li>Stream-to-stream <strong>joins</strong>: join two event streams on a key within a time window</li>
            <li>Stream-to-table <strong>enrichment joins</strong>: enrich streaming events with slowly-changing dimension data</li>
            <li>SQL interface for analysts (Flink SQL) alongside programmatic DataStream API for engineers</li>
            <li>Connectors to sources (Kafka, Kinesis, files) and sinks (Kafka, Elasticsearch, PostgreSQL, S3, ClickHouse)</li>
            <li>Savepoints: manually triggered consistent snapshots for version upgrades and job migration</li>
            <li>Backpressure handling: slow operators should slow their producers instead of losing data, as described in <Link prefetch={false} href="/system-design/core-concepts/37-backpressure-and-load-shedding" className="content-internal-link">Backpressure and Load Shedding</Link></li>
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
          <p>Your interviewer will focus heavily on exactly-once semantics and checkpoint recovery for this problem. Watermarks and event-time processing represent critical areas where senior candidates demonstrate architectural depth, so be sure to highlight them early in the discussion.</p>
          <ul>
            <li><strong>Low Latency</strong>: Sub-100ms (p99) operator and non-windowed processing latency for streaming filters and stateless transformations. Windowed event-time results to idempotent sinks add watermark and window wait (&lt; 5s p99 SLO), and exactly-once Kafka output adds up to the 60 second checkpoint interval</li>
            <li><strong>High Throughput</strong>: 50M events/sec sustained across the platform (jobs read each event about 2.5 times on average, so about 250K events/sec per average job and 1M+ for the largest), with 2x burst headroom</li>
            <li><strong>Delivery Semantics</strong>: Configurable per pipeline, with idempotent or at-least-once sinks for high-volume analytics, and end-to-end exactly-once (transactional sinks or idempotent upserts) for financial and audit ledgers. Transactional output is visible only after each 60 second checkpoint</li>
            <li><strong>Scalability</strong>: Horizontal scaling by adding TaskManagers to increase parallelism</li>
            <li><strong>Fault Tolerance &amp; RTO</strong>: Automatic recovery from TaskManager failures with a target RTO &lt; 5 minutes, and typical illustrative recovery taking approximately 30 to 120 seconds depending on state size, container startup, and replay</li>
            <li><strong>Stateful at Scale</strong>: Terabyte-scale keyed state per job backed by RocksDB</li>
            <li><strong>Elastic Scaling</strong>: Scale up and down without losing state by restoring at a new parallelism from a savepoint (or reactive mode in application deployments)</li>
            <li><strong>Backpressure Handling</strong>: Credit-based flow control preventing buffer overflow and dropped data under slow consumers, with the pressure ending at Kafka as consumer lag</li>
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
          <p>Run this math before you set parallelism. Events per second and keyed state size tell you how many TaskManagers you need and whether RocksDB is mandatory. Two numbers here are assumptions to benchmark: 10K events/s per core for RocksDB-backed windows with JSON parsing, and an average of 2.5 jobs reading each event because topics overlap.</p>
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
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the interview: clarify delivery guarantees upfront because at-least-once delivery is simpler, whereas end-to-end exactly-once fundamentally alters your checkpointing and sink design.</p>
          </div>
          <p>
            Walk your interviewer through the diagram by data flow. Events enter from Kafka, get partitioned by key, and flow through a DAG of stateful operators.
            We checkpoint operator state to durable storage so TaskManager crashes recover without data loss. Windowed aggregations fire on event time using watermarks for out-of-order events.
            Results sink to databases or downstream topics with idempotent or two-phase-commit writes for end-to-end exactly-once. The diagram shows one of 20 clusters, each with its own JobManagers, so a bad job cannot stall jobs in the other 19 clusters.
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
            Start with cluster coordination, then processing semantics, then fault tolerance.
          </p>
          <section>
            <h3>JobManager: The Brain</h3>
            <p>The JobManager coordinates the entire cluster as a centralized coordinator for state and execution without bottlenecking the data path. Its conceptual internal coordinator components have distinct responsibilities:</p>
            <ContentTable
              headers={["Component", "Responsibility"]}
              rows={[
                { Component: "Dispatcher", Responsibility: "Accepts job submissions containing compiled job graphs and JARs, then initiates JobMaster instances." },
                { Component: "JobMaster (one per active job)", Responsibility: "Compiles the logical stream graph into a physical execution DAG, assigns operator parallelism across task slots, requests and releases ResourceManager slot allocations, deploys task pipelines to TaskManagers, and coordinates distributed checkpointing." },
                { Component: "ResourceManager", Responsibility: "Manages cluster-wide task slots. Kubernetes mode dynamically provisions TaskManager worker pods. YARN mode requests containers from the YARN ResourceManager. Standalone mode coordinates pre-provisioned static TaskManagers." },
                { Component: "Checkpoint Coordinator", Responsibility: "An internal coordinator component that periodically injects checkpoint barriers and collects distributed acknowledgments." },
              ]}
            />
            <h4>High availability</h4>
            <p>Each cluster runs 3 JobManagers (1 active, 2 standby), coordinated through ZooKeeper or Kubernetes leader election. If the active JobManager fails, a standby is elected and reconstructs the job graph from persistent metadata in ZooKeeper or ConfigMaps, resuming execution from the latest completed checkpoint.</p>
            <p>Running tasks keep processing while a new leader is elected because the data path does not go through the JobManager.</p>
            <h4>Why 20 clusters instead of one?</h4>
            <p>A single JobManager tracking 500 jobs and 2,000 TaskManagers would be a scheduling and heartbeat bottleneck and one shared failure domain. Each of the 20 clusters hosts about 25 jobs on 100 TaskManagers (400 slots, 16 per job), so a bad deployment or runaway job only hurts its neighbours in one cluster.</p>
          </section>

          <section>
            <h3>TaskManager: The Muscle</h3>
            <p>TaskManagers execute the data pipeline directly. Each dedicated JVM worker process hosts operator subtasks alongside local RocksDB state and is configured with these resources:</p>
            <ContentTable
              headers={["Resource", "Role in this design"]}
              rows={[
                { Resource: "Task slots", "Role in this design": "Resource-allocation and scheduling units. Four slots on 8 cores give each slot about 2 cores and an equal share of managed memory." },
                { Resource: "Subtask execution", "Role in this design": "Operators and subtasks execute within JVM threads, sharing slots through operator chaining or slot-sharing groups." },
                { Resource: "Managed memory", "Role in this design": "An off-heap region, by default 40% of Flink memory and split evenly across slots, used by RocksDB block caches and write buffers." },
                { Resource: "Network buffers", "Role in this design": "Credit-based flow-control buffers for inter-worker data exchange." },
                { Resource: "State backend", "Role in this design": "EmbeddedRocksDB uses local NVMe SSDs for terabyte-scale state, while a heap HashMap serves small state." },
              ]}
            />
            <h4>Task slot resource isolation</h4>
            <ul>
              <li>Task slots share the same JVM heap but maintain isolated managed-memory boundaries.</li>
              <li>A slot can hold one parallel pipeline of a job through slot sharing. A job at parallelism 16 therefore needs 16 slots even if it has 6 operators, and chained operators run together in one thread.</li>
              <li>Operators from different jobs are deployed to separate slots to guarantee resource isolation.</li>
            </ul>
          </section>

          <section>
            <h3>Operator Chaining (Key Optimization)</h3>
            <p>Operator chaining eliminates network serialization between lightweight transformations, significantly reducing end-to-end processing latency.</p>
            <CodeBlock language="text" code={operatorChainingDiagram} />
            <p>Without chaining, every inter-operator boundary incurs thread context switching, buffer copying, and network serialization. Chained operators execute within the same thread and pass Java object references directly in memory.</p>
            <p>Chaining can materially improve throughput for narrow transformation pipelines because it avoids serialization and network boundaries. This is also why the keyBy shuffle carries only about 25 GB/s of the 62.5 GB/s the jobs read: filters and parsing run chained in the source slot first.</p>
            <p>Chaining breaks at these boundaries:</p>
            <ul>
              <li><code>keyBy()</code> requires hash-based network shuffling across partitions.</li>
              <li><code>rebalance()</code> requires round-robin redistribution across downstream tasks.</li>
              <li>Adjacent operators with different parallelism cannot be chained.</li>
            </ul>
          </section>

          <section>
            <h3>Windowing (The Heart of Stream Processing)</h3>
            <p>Windowing defines how continuous event streams group into discrete buckets, balancing exactness against memory consumption.</p>
            <ContentTable
              headers={["Window", "Assignment and boundaries", "Use case"]}
              rows={[
                { Window: "Tumbling: fixed-size, non-overlapping", "Assignment and boundaries": "Windows [0-5min], [5-10min], [10-15min], and so on. Each event belongs to exactly one discrete window.", "Use case": "Total completed purchase orders per 5-minute interval." },
                { Window: "Sliding: fixed-size, overlapping", "Assignment and boundaries": "Windows [0-10min], [5-15min], [10-20min], and so on, with size = 10 minutes and slide = 5 minutes. Each event belongs to size / slide = 2 concurrent windows.", "Use case": "Moving average of CPU utilization over the last 10 minutes, refreshed every 5 minutes." },
                { Window: "Session: gap-based, dynamic", "Assignment and boundaries": "Events cluster by continuous activity and the window closes after an inactivity gap. User A: [click, click, click] <5min gap> [click, click] <5min gap> [click] produces 3 distinct session windows.", "Use case": "User session duration and journey analysis for web applications." },
                { Window: "Global: unbounded time", "Assignment and boundaries": "Retains all events for a key in a single window and fires on custom triggers.", "Use case": "Emit an alert after every 100 consecutive error events per service." },
              ]}
            />
            <p>The tumbling purchase-order aggregation is:</p>
            <CodeBlock language="java" code={tumblingWindow} />
            <p>The session-duration aggregation is:</p>
            <CodeBlock language="java" code={sessionWindow} />
          </section>

          <section>
            <h3>Event Time vs Processing Time vs Ingestion Time</h3>
            <p>Choosing between event time, ingestion time, and processing time determines determinism during replays and shapes the required watermark strategy.</p>
            <ContentTable
              headers={["Time semantics", "Timestamp source", "Advantages", "Trade-offs"]}
              rows={[
                { "Time semantics": "Processing time", "Timestamp source": "The local wall clock of the machine processing the record.", Advantages: "Simple implementation with no watermarks or timestamp extractors.", "Trade-offs": "Non-deterministic execution: replaying historical streams produces divergent results, and out-of-order records land in incorrect time windows." },
                { "Time semantics": "Event time", "Timestamp source": "The original timestamp embedded in the event by the producing client or sensor.", Advantages: "Fully deterministic replay yields identical aggregations and accurately handles out-of-order arrivals and network delays.", "Trade-offs": "Requires watermark coordination and explicit late-data policies." },
                { "Time semantics": "Ingestion time", "Timestamp source": "Assigned when the record first enters the streaming system, such as at the ingestion broker or stream source operator.", Advantages: "Avoids producer-side event timestamps and is useful when event-time timestamps are completely unavailable or unreliable.", "Trade-offs": "Does not represent original occurrence time, provide globally monotonic timestamps across distributed partitions, or account for producer-side network delays and mobile offline buffering." },
              ]}
            />
            <p><strong>Recommendation:</strong> always standardize on event time for production architectures. Reserve processing time strictly for local testing or pipelines where event timestamps are completely unavailable.</p>
          </section>

          <section>
            <h3>Watermarks &amp; Late Data (The Hardest Concept)</h3>
            <p>Watermarks track progress in event time, allowing streaming operators to close windows deterministically despite network delays and out-of-order arrivals.</p>
            <h4>The out-of-order problem</h4>
            <p>Events arrive out of order because of network jitter, mobile client buffering, and distributed partitions. An event timestamped at 10:05 might arrive after one timestamped at 10:08, so the processor must determine when it is safe to close and materialize the 10:00-10:05 window.</p>
            <ProseBlock>
              <p>A watermark is a monotonically advancing event-time progress signal indicating that the system considers timestamps up to W sufficiently complete according to configured watermark-generation and arrival assumptions.</p>
              <p>When a watermark of W=10:05 arrives, downstream operators treat records with event timestamp t &lt;= 10:05 as complete enough to trigger window evaluation. The 10:00-10:05 event-time window can now execute its aggregation and emit results.</p>
              <p>Watermarks are heuristic progress signals, not absolute physical guarantees of total stream completeness. Late events exceeding the configured tolerance can still arrive and require explicit policies: drop, allowed lateness, or side output.</p>
            </ProseBlock>
            <h4>Watermark generation strategies</h4>
            <p><strong>Bounded out-of-orderness (periodic)</strong> emits:</p>
            <Formula>{String.raw`W = \mathrm{max\_observed\_timestamp} - \mathrm{max\_out\_of\_orderness} - 1\ \mathrm{ms}`}</Formula>
            <p><code>WatermarkStrategy.forBoundedOutOfOrderness(Duration.ofSeconds(5))</code> provides a 5-second arrival tolerance. If the latest observed event has timestamp 10:10:00, the watermark is 10:09:55, less 1 ms.</p>
            <ul>
              <li><strong>Punctuated:</strong> emit a watermark when a special marker event appears in the stream instead of on a timer.</li>
              <li><strong>Idle partitions:</strong> the downstream watermark is the minimum over all input partitions, so one silent Kafka partition freezes every window. <code>WatermarkStrategy.withIdleness(Duration.ofMinutes(1))</code> excludes a partition that has sent nothing for a minute until it resumes.</li>
            </ul>
            <h4>Handling events with timestamp &lt; current watermark</h4>
            <ContentTable
              headers={["Option", "Behavior"]}
              rows={[
                { Option: "1. Drop (default)", Behavior: "Late records are permanently ignored and dropped from calculations." },
                { Option: "2. Allowed lateness", Behavior: "Keeps window state active for an additional grace period after the watermark passes. The window fires its initial result when the watermark passes, accepts late records for 1 more minute in this example, and emits an updated aggregation on each late arrival." },
                { Option: "3. Side output", Behavior: "Routes late events to an isolated side-output stream, allowing downstream jobs to log delayed data or route records to dead-letter queues for auditing." },
              ]}
            />
            <CodeBlock language="java" code={lateDataWindows} />
            <p>A side output uses <code>.sideOutputLateData(lateOutputTag)</code>.</p>
            <h4>The operational trade-off</h4>
            <p>A small out-of-orderness tolerance delivers low processing latency but increases the probability of dropping late records. A large tolerance accommodates high network delay and jitter but delays window emissions cluster-wide.</p>
            <p>This design uses 5 seconds for the fraud and dashboard jobs, with 2 minutes of allowed lateness on top. Mobile-heavy streams often need tens of seconds to minutes, so derive the number from observed lateness percentiles.</p>
          </section>

          <section>
            <h3>State Management (What Makes Flink Special)</h3>
            <p>State management allows operators to accumulate context across events, backing high-scale aggregations with RocksDB and off-heap memory. Keyed state is partitioned per key and per operator:</p>
            <ContentTable
              headers={["State type", "Stored value"]}
              rows={[
                { "State type": "ValueState<T>", "Stored value": "A single value per key, such as last known location." },
                { "State type": "ListState<T>", "Stored value": "A list of elements per key, such as recent user events." },
                { "State type": "MapState<K,V>", "Stored value": "Key-value mappings per key, such as user feature vectors." },
                { "State type": "ReducingState<T>", "Stored value": "Pre-aggregated values combined via a reduce function." },
                { "State type": "AggregatingState", "Stored value": "Custom intermediate accumulator values." },
              ]}
            />
            <CodeBlock language="java" code={stateCounter} />
            <h4>State backends</h4>
            <ContentTable
              headers={["Backend", "Advantages", "Limitations", "Best for"]}
              rows={[
                { Backend: "HashMapStateBackend (in-memory)", Advantages: "Ultra-fast reads and writes via Java objects on the JVM heap.", Limitations: "Bounded by JVM heap and constrained by GC pauses and process memory limits. Checkpoints must serialize the full state.", "Best for": "Small keyed state, low-latency stateless routing, and minimal aggregation windows." },
                { Backend: "EmbeddedRocksDBStateBackend (out-of-core on local NVMe SSD)", Advantages: "Supports multi-terabyte state by spilling to local SSD and performs incremental checkpoints by writing only newly flushed SST files to S3.", Limitations: "Lookups can be substantially slower than heap access for some workloads because of serialization, block-cache misses, and disk I/O. Benchmark the target workload.", "Best for": "Large-scale stateful pipelines, high-cardinality keys, and long retention windows." },
              ]}
            />
            <h4>Production recommendation: EmbeddedRocksDBStateBackend</h4>
            <p>This scenario has 50 TB of aggregate keyed state, high-cardinality keys, and local NVMe SSD capacity requirements. Lightweight pipelines with small in-memory state benefit from HashMapStateBackend&apos;s lower lookup latency, but large, long-lived keyed state makes heap backends prone to sudden out-of-memory crashes.</p>
            <p>Incremental checkpoints reduce network and S3 I/O by uploading only newly generated SST files:</p>
            <FormulaList items={[
              { label: "Full checkpoint", formula: String.raw`100\ \mathrm{GB\ per\ job}` },
              { label: "Incremental at 1% churn per minute", formula: String.raw`100\ \mathrm{GB} \times 1\% \approx 1\ \mathrm{GB\ per\ job}` },
            ]} />
            <p><strong>Memory tuning:</strong> keep RocksDB memory managed (the default), so its block cache and write buffers share the slot&apos;s managed memory of roughly 3 GB (40% of about 30 GB of Flink memory, split over 4 slots). Against about 6 GB of state per slot, about half of the working set fits in cache, so hot keys hit memory and cold keys hit NVMe.</p>
          </section>

          <section>
            <h3>Checkpointing: Exactly-Once State Consistency (Deep Dive)</h3>
            <p>Flink&apos;s core snapshot mechanism adapts the Chandy-Lamport distributed snapshot algorithm through stream barrier alignment to guarantee consistent internal state recovery without stopping processing.</p>
            <FlowList items={[
              { title: "Trigger checkpoint N.", children: "The Checkpoint Coordinator in the JobManager starts the checkpoint." },
              { title: "Inject BARRIER-N.", children: "The coordinator injects the markers into all source operator input channels." },
              { title: "Emit barriers inline.", children: "Sources place each barrier in the event stream, as shown below." },
              { title: "Snapshot at every operator.", children: "After BARRIER-N arrives from all input channels, the operator asynchronously snapshots state and uploads it to S3 (only new SST files with RocksDB), forwards the barrier downstream, and continues processing events without pausing the pipeline." },
              { title: "Commit the metadata.", children: "The checkpoint completes only after all subtask acknowledgments arrive and the coordinator commits the checkpoint metadata." },
              { title: "Establish the recovery snapshot.", children: "Checkpoint N becomes the latest globally consistent recovery snapshot. Only now do transactional sinks commit the output they pre-committed for N." },
            ]} />
            <CodeBlock language="text" code={checkpointBarrierDiagram} />
            <h4>Aligned checkpoints</h4>
            <p>Consider the two input channels above. BARRIER-N arrives on Channel A first, so the operator temporarily blocks or pauses consumption from A and buffers incoming events to prevent state divergence. It continues reading Channel B until BARRIER-N arrives there.</p>
            <p>Once both barriers are received, the operator takes an asynchronous state snapshot, emits BARRIER-N downstream, and resumes processing buffered records from A. Alignment makes state snapshots correspond exactly to the barrier boundary, preventing events from being double-counted across checkpoints.</p>
            <h4>Unaligned checkpoints (Flink 1.11+)</h4>
            <p>The barrier overtakes buffered records, so the operator does not wait for alignment under backpressure. The overtaken in-flight channel buffers are written into the checkpoint alongside operator state, removing the alignment delay.</p>
            <p>This eliminates processing pauses and keeps latency predictable during backpressure. The trade-off is increased checkpoint size and I/O because in-flight buffers are written to S3. Aligned mode can also fall back to unaligned after an alignment timeout.</p>
            <h4>Checkpoint vs savepoint</h4>
            <ContentTable
              headers={["Snapshot", "Purpose"]}
              rows={[
                { Snapshot: "Checkpoint", Purpose: "Automatically triggered and periodic, designed for failure recovery and optimized for minimal overhead. Use checkpoints for automated crash recovery during runtime worker failures." },
                { Snapshot: "Savepoint", Purpose: "Manually triggered for version upgrades, cluster migrations, and state schema evolution. Use savepoints when upgrading application code, rescaling parallelism, or migrating clusters." },
              ]}
            />
            <p>Savepoints preserve application state for controlled migration and upgrades with a short planned gap. They are full snapshots by default, so a 100 GB job writes 100 GB, unlike an incremental checkpoint.</p>
            <p>A conventional cancel-and-restore workflow introduces a brief maintenance gap while the existing job cancels and the new job reloads state. True zero-downtime upgrades require an additional strategy, such as parallel blue-green jobs with coordinated downstream cutover or dual-sink writes with deduplication.</p>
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
          <p>These operator-facing interfaces include pipeline definitions, declarative queries, and administrative REST endpoints that showcase how production teams manage running streaming jobs.</p>
          <section>
            <h3>Stream Processing Pipeline Contract (TypeScript)</h3>
            <p>Illustrative platform-level contract modeling pipeline topologies, watermark policies, and windowed stream transformations (conceptual contract for architectural discussion, distinct from Flink&apos;s Java DataStream SDK):</p>
            <CodeBlock language="typescript" code={streamPipelineTypes} />
          </section>
          <section>
            <h3>DataStream API (Java)</h3>
            <p>Fraud detection pipeline aggregating payment failures across sliding event-time windows:</p>
            <CodeBlock language="java" code={dataStreamApi} />
          </section>
          <section>
            <h3>Flink SQL</h3>
            <p>Declarative streaming aggregation using sliding HOP windows and event-time watermarks:</p>
            <CodeBlock language="sql" code={flinkSql} />
          </section>
          <section>
            <h3>Job Management REST API</h3>
            <p>HTTP endpoints exposed by the JobManager dispatcher for lifecycle and state control:</p>
            <CodeBlock language="http" code={restManagementApi} />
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
          <p>Stream processing architectures do not rely on traditional relational tables. Instead, explain how Kafka offsets, RocksDB key-group storage, and checkpoint metadata coordinate to guarantee persistence.</p>
          <section>
            <h3>State Backend: RocksDB Internal Structure</h3>
            <p>The local directory hierarchy used by RocksDB to store keyed state on NVMe storage is a technical layout:</p>
            <CodeBlock language="text" code={rocksdbStructure} />
            <p>Flink turns off the RocksDB write-ahead log because recovery restores local files from the last checkpoint instead.</p>
            <p>The conceptual binary layouts are <code>[key_group (1 or 2 bytes, 2 when max_parallelism &gt; 128)] [user_key] [namespace]</code> for keys and <code>[serialized state value]</code> for values. Exact internal byte prefixing, namespace delimiters, and serializers depend on the Flink runtime version and TypeInformation configuration.</p>
            <p>Keys map deterministically to key groups, conceptually modeled as <code>hash(key) % max_parallelism</code> and implemented via Flink&apos;s Murmur3/key-group assignment logic. Each parallel subtask owns a contiguous range. For example, with max_parallelism 128 and parallelism 4, Subtask 0 owns key groups 0-31 and Subtask 1 owns key groups 32-63. Rescaling moves whole key groups between subtasks without re-hashing individual keys.</p>
          </section>
          <section>
            <h3>Checkpoint Metadata</h3>
            <p>Illustrative manifest schema serialized to durable S3 storage upon successful checkpoint completion (conceptual representation):</p>
            <CodeBlock language="json" code={checkpointMetadata} />
          </section>
          <section>
            <h3>Example Job: Source & Sink Topics</h3>
            <p>Topic topology and partition alignments connecting streaming ingestion to downstream datastores:</p>
            <CodeBlock language="yaml" code={exampleConnectorTopics} />
          </section>
          <section>
            <h3>Kafka Source Offset Tracking</h3>
            <p>Atomic coordination mechanism between Kafka consumer offsets and checkpointed state:</p>
            <ProseBlock>
              <p>Flink does not rely on Kafka&apos;s <code>__consumer_offsets</code> topic for exactly-once processing. It commits offsets there after each checkpoint completes, but only so lag dashboards work. Recovery ignores them.</p>
            </ProseBlock>
            <FlowList items={[
              { title: "Store offsets in checkpoint state.", children: "Kafka partition offsets are stored directly in Flink checkpoint state." },
              { title: "Snapshot mappings with state.", children: "During checkpointing, the operator snapshots partition-to-offset mappings alongside keyed state." },
              { title: "Seek on recovery.", children: "Flink seeks Kafka consumers directly to the checkpointed offsets." },
              { title: "Commit one snapshot epoch.", children: "Offsets and operator state remain atomically consistent because both commit within the same snapshot." },
              { title: "Preserve internal exactly-once.", children: "This atomic snapshot guarantees exactly-once stateful processing and recovery within Flink." },
              { title: "Complete external guarantees at the sink.", children: "It does not automatically guarantee external exactly-once side effects. End-to-end guarantees require downstream transactional sinks, such as Kafka two-phase commit, or idempotent writes, such as PostgreSQL upserts, so external consumers observe exactly-once or effectively-once results." },
            ]} />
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
          <section>
            <h3>Fault-Tolerance Failure Matrix</h3>
            <p>Recovery strategies and operational safeguards across infrastructure failures and data anomalies:</p>
            <ContentTable
              headers={["Concern", "Solution"]}
              rows={ftTableRows}
            />
          </section>
          <section>
            <h3>Recovery Flow (Detailed)</h3>
            <p>Step-by-step sequence executed by the JobManager when a TaskManager node fails:</p>
            <FlowList items={[
              { title: "TaskManager-3 crashes.", children: "The failure is caused by an out-of-memory error or hardware failure." },
              { title: "Detect the worker.", children: "The JobManager detects it after a heartbeat/health-check timeout. Timing is configuration dependent." },
              { title: "Cancel the job's subtasks.", children: "The JobManager cancels all running subtasks for the affected job graph." },
              { title: "Request replacement slots.", children: "The JobManager asks the ResourceManager for new task slots. Kubernetes provisions a new pod or YARN allocates a container." },
              { title: "Read the recovery point.", children: "The JobManager reads the latest completed checkpoint metadata from S3." },
              { title: "Redeploy operators.", children: "All operators deploy to available task slots across surviving and new TaskManagers." },
              { title: "Restore each subtask.", children: "Sources seek Kafka consumer partitions to checkpointed offsets. Stateful operators download RocksDB SST files from S3 and rebuild local indexes. Transactional sinks re-commit transactions belonging to the restored checkpoint, abort later ones, and accept replayed records." },
              { title: "Resume processing.", children: "Event processing resumes from the exact checkpoint boundary." },
            ]} />
            <h4>Recovery time: target RTO &lt; 5 minutes</h4>
            <p>A keyed job restarts as a whole, so all 16 slots restore in parallel. Each TaskManager holds about 25 GB, and at about 1 GB/s that is ~25 seconds of state download. Add pod scheduling (10 to 60 seconds if a replacement pod is needed) and rebuilding RocksDB indexes. The typical total is about 30 to 120 seconds, an illustrative estimate rather than a Flink guarantee.</p>
            <p>The job then replays Kafka from the checkpoint: up to 60 seconds of data plus the outage. Catch-up, not restore, dominates the delay users see:</p>
            <FormulaList items={[
              { label: "Replay for a 2 minute gap", formula: String.raw`250{,}000\ \mathrm{events/s} \times 120\ \mathrm{s} \approx 30\mathrm{M\ events}` },
              { label: "Spare processing capacity", formula: String.raw`250{,}000\ \mathrm{events/s} \times 25\% \approx 62{,}000\ \mathrm{events/s}` },
              { label: "Backlog drain", formula: String.raw`30\mathrm{M\ events} / 62{,}000\ \mathrm{events/s} \approx 8\ \mathrm{minutes}` },
            ]} />
            <h4>Optimization with local recovery</h4>
            <p>TaskManagers store secondary state snapshots on local NVMe SSDs alongside durable S3 checkpoints. When a slot is reassigned to the same TaskManager, it reads its local copy instead of S3. A replacement machine has no local copy and still downloads from S3.</p>
          </section>
          <section>
            <h3>Exactly-Once Sinks (The Last Mile)</h3>
            <p>Flink processes events exactly once internally, but downstream sinks can receive duplicate writes if a worker crashes after writing and before the checkpoint completes. Each storage type needs a delivery protocol:</p>
            <h4>Apache Kafka: two-phase commit</h4>
            <FlowList items={[
              { title: "Open a transaction.", children: "Write records inside an open Kafka transaction. At the checkpoint barrier, Flink flushes and pre-commits it." },
              { title: "Commit after acknowledgment.", children: "Once the JobManager confirms all operators acknowledged the checkpoint, Flink commits the transaction, making records visible to read_committed consumers." },
              { title: "Recover the transaction.", children: "If failure occurs before completion, Flink aborts the open transaction on restart and re-commits the pre-committed one." },
              { title: "Accept commit latency.", children: "This gives end-to-end exactly-once delivery from source to sink, but output becomes visible only after a checkpoint completes. End-to-end latency is at least the checkpoint interval, 60 seconds here." },
              { title: "Size the transaction timeout.", children: <>The producer transaction timeout must exceed checkpoint interval plus worst-case restart time and stay under the broker <code>transaction.max.timeout.ms</code> (15 minutes by default). If a transaction expires before restart commits it, those records are lost.</> },
            ]} />
            <h4>Relational JDBC and PostgreSQL: idempotent upserts</h4>
            <p>Use <code>INSERT ... ON CONFLICT DO UPDATE</code> driven by deterministic primary keys. Upon recovery, replayed records execute identical updates without producing duplicate rows.</p>
            <h4>Amazon S3 and object storage: checkpoint-coordinated commits</h4>
            <FlowList items={[
              { title: "Stage records.", children: "Write in-flight records as in-progress or pending part objects, such as multipart upload parts or temporary staging paths." },
              { title: "Prepare committables.", children: "When the checkpoint barrier arrives, the sink closes in-progress parts into pending committables." },
              { title: "Publish after checkpoint.", children: "Upon successful checkpoint notification from the JobManager, a committer operator finalizes object visibility, such as completing S3 multipart uploads or publishing manifest-committed files. It does not rely on POSIX-style atomic renames, which S3 does not natively support." },
              { title: "Discard failed epochs.", children: "On uncommitted worker failure, pending parts are discarded or aborted during recovery, so downstream readers observe only fully committed checkpoint epochs. Exact commit semantics depend on whether the FileSink, Iceberg, or Delta connector is used." },
            ]} />
            <p><strong>Redis and key-value sinks</strong> use idempotent <code>SET</code> and <code>HSET</code> operations with deterministic key structures. <strong>Elasticsearch</strong> derives document IDs as a deterministic hash of the user key and window timestamp boundary.</p>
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
          <p>Backpressure, rescaling, monitoring and anti-patterns are the usual senior follow-ups. The engine comparison lives under Engineering Trade-offs.</p>
          <section>
            <h3>Backpressure: Credit-Based Flow Control</h3>
            <p>Credit-based buffer allocation prevents memory exhaustion during throughput spikes. The general idea of pushing back on a producer or shedding at the edge is covered in <Link prefetch={false} href="/system-design/core-concepts/37-backpressure-and-load-shedding" className="content-internal-link">Backpressure and Load Shedding</Link>.</p>
            <p>When a downstream operator processes records more slowly than upstream operators produce them, intermediate buffers fill rapidly.</p>
            <ContentTable
              headers={["Mechanism", "Behavior under overload"]}
              rows={[
                { Mechanism: "Push-based without flow control", "Behavior under overload": "Buffers accumulate indefinitely until the JVM encounters an OutOfMemoryError." },
                { Mechanism: "TCP-based flow control", "Behavior under overload": "TCP window zero-advertisement is coarse-grained and blocks entire worker connections." },
                { Mechanism: "Flink credit-based flow control", "Behavior under overload": "Each downstream operator advertises available buffer credits upstream. Producers transmit only with positive credits. At zero credits, transmission halts immediately and backpressure propagates without dropped packets." },
              ]}
            />
            <h4>Diagnosing bottlenecks in the Flink Web UI</h4>
            <ContentTable
              headers={["Operator", "Backpressured", "Busy", "Interpretation"]}
              rows={[
                { Operator: "Source", Backpressured: "90%", Busy: "10%", Interpretation: "Waiting for downstream credits." },
                { Operator: "Map", Backpressured: "60%", Busy: "40%", Interpretation: "Also waiting downstream." },
                { Operator: "Window Aggregation", Backpressured: "0%", Busy: "100%", Interpretation: "The bottleneck, because nothing downstream is holding it back." },
                { Operator: "Sink", Backpressured: "—", Busy: "20%", Interpretation: "Idle and starved by the aggregation." },
              ]}
            />
            <p>The bottleneck is the first busy operator whose own output is not backpressured.</p>
            <h4>Where the pressure ends</h4>
            <p>Backpressure climbs until it reaches the Kafka sources. Kafka is a durable log, so the source simply reads more slowly, nothing is lost, and the cost is consumer lag until retention expires.</p>
            <p>Backpressure also slows checkpoint barriers because they travel inside the data. Under sustained pressure, use unaligned checkpoints or buffer debloating so checkpoints still finish.</p>
            <h4>Remediation</h4>
            <p>Increase the bottlenecked operator&apos;s parallelism, shrink its state or window size, or give the affected TaskManagers more CPU and memory.</p>
            <p>Do not drop records inside the job to relieve pressure. Shedding belongs at the front door, where the sender is not under your control.</p>
          </section>

          <section>
            <h3>Rescaling (Changing Parallelism Without Data Loss)</h3>
            <p>Consider a job running with parallelism=8 and scaling up to parallelism=16. Redistributing key groups across the expanded TaskManager fleet starts with a savepoint:</p>
            <FlowList items={[
              { title: "Stop with a savepoint.", children: <>Issue the request below with <code>drain: false</code>.</> },
              { title: "Wait for the snapshot.", children: "The full 100 GB snapshot takes about 100 seconds at 1 GB/s." },
              { title: "Set the new parallelism.", children: "Set parallelism=16 in the job submission." },
              { title: "Submit from the savepoint.", children: "Run the job with the savepoint path and parallelism shown below." },
            ]} />
            <CodeBlock language="http" code={rescaleStopRequest} />
            <CodeBlock language="http" code={rescaleRunRequest} />
            <h4>How state is redistributed</h4>
            <p>Flink uses <strong>key groups</strong>, whose count equals max_parallelism. The default is derived from the initial parallelism (rounded up from 1.5x, with a floor of 128), so a job started at parallelism 8 gets 128. The examples below use 128 for readability.</p>
            <ContentTable
              headers={["Parallelism", "Key groups per subtask", "Example assignments"]}
              rows={[
                { Parallelism: "8", "Key groups per subtask": "16", "Example assignments": "Subtask 0 owns key groups 0-15, Subtask 1 owns key groups 16-31, and so on." },
                { Parallelism: "16", "Key groups per subtask": "8", "Example assignments": "Subtask 0 owns key groups 0-7, a subset of previous Subtask 0 state. Subtask 1 owns key groups 8-15, the remaining subset, and so on." },
              ]}
            />
            <p>Key groups are the atomic unit of state redistribution across workers. max_parallelism determines their total count and cannot be changed without discarding state.</p>
            <p>Set it explicitly at creation. This design uses 1,024 for the 100 GB jobs, so a key group is about 100 MB and a job can grow from 16 slots to hundreds. Too high a value costs extra metadata per key group, while too low a value caps scale-out forever.</p>
            <h4>Operational note on downtime</h4>
            <p>A conventional stop-and-restore workflow has a short planned gap while the savepoint is written, slots re-provision, and state re-hydrates: a few minutes for a 100 GB job.</p>
            <p>True zero-downtime scaling or upgrades require parallel blue-green jobs and a downstream consumer cutover once state catch-up completes.</p>
          </section>

          <section>
            <h3>Production Monitoring</h3>
            <p>Critical operational indicators and alert thresholds for cluster health:</p>
            <CodeBlock language="yaml" code={monitoringMetrics} />
          </section>

          <section>
            <h3>Common Anti-Patterns</h3>
            <p>Frequent architectural mistakes encountered in production stream processing deployments:</p>
            <ContentTable
              headers={["Anti-pattern", "Why it hurts and what to do"]}
              rows={[
                { "Anti-pattern": "Using processing time when event time is available", "Why it hurts and what to do": "Causes non-deterministic results and incorrect window assignments when events arrive out of order." },
                { "Anti-pattern": "Not setting max_parallelism at job creation", "Why it hurts and what to do": "The default derives from initial parallelism with a floor of 128. A job started at parallelism 8 is stuck at 128 key groups, so growing past parallelism 128 later is impossible without reprocessing history." },
                { "Anti-pattern": "Storing large composite objects in ValueState instead of MapState", "Why it hurts and what to do": "Every read or write deserializes the entire object. Use MapState to mutate individual nested keys efficiently." },
                { "Anti-pattern": "Not enabling incremental checkpoints with RocksDB", "Why it hurts and what to do": "A 100 GB state uploads 100 GB to S3 every minute, surging storage costs and network bandwidth. Incremental snapshots upload only newly created SST files, about 1 GB at 1% churn." },
                { "Anti-pattern": "Applying keyBy on a high-cardinality field without accounting for skew", "Why it hurts and what to do": "If one hot key receives 90% of events, one subtask performs 90% of the work while the rest idles. rebalance() before keyBy() does not help because keyBy() re-hashes records back to the same subtask. Use local pre-aggregation, sub-key sharding, or key salting with random prefixes or shard identifiers, then explicitly run a second aggregation stage to combine salted partial results into the final logical key." },
                { "Anti-pattern": "Ignoring backpressure signals in dashboards", "Why it hurts and what to do": "The job appears healthy because throughput matches ingress, but the bottleneck operator is 100% busy and sources are mostly backpressured. Kafka lag grows and latency drifts from milliseconds to minutes. Always monitor backpressure and busy-time indicators." },
                { "Anti-pattern": "Treating a failed checkpoint as harmless, or the reverse", "Why it hurts and what to do": "With the default tolerance of 0, one failed checkpoint restarts the job. With a large tolerance, the job runs for hours without a recent restore point. Pick a small number and alert on consecutive failures." },
              ]}
            />
          </section>

          <section>
            <h3>Related Problems</h3>
            <p>
              Stream processing patterns explored here apply directly to event analytics pipelines in{" "}
              <Link prefetch={false} href="/system-design/problems/38-user-analytics-pipeline" className="content-internal-link">
                User Analytics Pipeline
              </Link>{" "}
              and sliding-window fraud evaluation in{" "}
              <Link prefetch={false} href="/system-design/problems/75-fraud-detection-system" className="content-internal-link">
                Fraud Detection System
              </Link>
              . Foundational messaging, state distribution, and storage primitives connect to{" "}
              <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">
                Kafka Architecture and Guarantees
              </Link>
              ,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">
                Stream Processing Basics
              </Link>
              ,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">
                Message Queues Fundamentals
              </Link>
              , and{" "}
              <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">
                CAP Theorem and Consistency Models
              </Link>
              .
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
              <li>Open with the distinction between event time and processing time, because explaining watermarks and late-arriving data provides the primary signal of senior-level depth.</li>
              <li>Diagram the end-to-end data flow from source to Kafka, through the stream processor, and into downstream sinks, clearly labeling where at-least-once vs exactly-once semantics are required.</li>
              <li>Explain checkpointing and idempotent sinks as the practical path to exactly-once without two-phase commit everywhere.</li>
              <li>Compare tumbling, sliding, and session windows with a concrete use case for each (billing, metrics, user sessions).</li>
              <li>Mention backpressure and credit-based flow control when downstream sinks (DB, API) cannot keep pace with ingress.</li>
              <li>Cover state sizing with RocksDB (25 GB per TaskManager here) and incremental checkpoints to S3 for fault-tolerant keyed state.</li>
              <li>Avoid the common pitfall of treating stream processing as micro-batching with smaller files, and explicitly address how to handle unbounded state accumulation and out-of-order event streams.</li>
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
            <p>Evaluating stream processing engines based on deployment topologies, state backing models, and latency guarantees:</p>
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
                  "Spark Structured Streaming": "State store held in executor memory by default, with an optional RocksDB provider in newer versions"
                },
                {
                  Dimension: "Event-time processing",
                  "Apache Flink": "First-class (watermarks, out-of-order handling)",
                  "Kafka Streams": "Timestamp and stream-time based, supporting event-time windows without using Flink-style watermarks",
                  "Spark Structured Streaming": "Event-time via watermarks (added in Spark 2.1)"
                },
                {
                  Dimension: "Exactly-once",
                  "Apache Flink": "State consistency via checkpoints, where end-to-end guarantees depend on sink semantics",
                  "Kafka Streams": "Via Kafka transactions when EOS is configured",
                  "Spark Structured Streaming": "Depends on source, checkpointing, query, and sink semantics"
                },
                {
                  Dimension: "Latency",
                  "Apache Flink": "True streaming execution suitable for millisecond-scale workloads (chaining and commit dependent)",
                  "Kafka Streams": "Embedded event-at-a-time processing capable of low-latency delivery (poll and batch dependent)",
                  "Spark Structured Streaming": "Micro-batch latency dependent on trigger and batch intervals ranging from sub-second to seconds, whereas continuous processing has distinct operational constraints"
                },
                {
                  Dimension: "Windowing",
                  "Apache Flink": "Tumbling, sliding, session, global and custom triggers",
                  "Kafka Streams": "Tumbling, hopping, sliding and session",
                  "Spark Structured Streaming": "Tumbling and sliding, with session windows in newer versions"
                },
                {
                  Dimension: "SQL",
                  "Apache Flink": "Flink SQL with event-time windows and joins",
                  "Kafka Streams": "ksqlDB, a separate server",
                  "Spark Structured Streaming": "Spark SQL, mature"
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
              <h4>Best For:</h4>
              <ul>
                <li><strong>Apache Flink</strong>: Best suited for complex event processing, large stateful stream joins, and millisecond latency SLAs.</li>
                <li><strong>Kafka Streams</strong>: Ideal for lightweight per-event enrichment, filtering, and microservices embedded directly within the Kafka ecosystem.</li>
                <li><strong>Spark Structured Streaming</strong>: Optimal for engineering teams already maintaining Spark clusters who require unified batch and streaming pipelines.</li>
              </ul>

              <h4>Decision Framework:</h4>
              <ul>
                <li>Consider <strong>Spark Structured Streaming</strong> when batch and stream processing unification and existing Spark operational expertise outweigh ultra-low-latency streaming requirements.</li>
                <li>Prefer <strong>Apache Flink</strong> when complex stateful processing, rich event-time watermark semantics, large-scale state management, or sub-second streaming latency requirements make its model advantageous.</li>
                <li>Prefer <strong>Kafka Streams</strong> when lightweight stream transformations embedded directly within Kafka-centric microservices and operational simplicity without a dedicated cluster are the priorities.</li>
              </ul>
            </div>
          </section>

          <section>
            <h3>Tumbling vs Sliding vs Session Windows</h3>
            <p>Window type determines how events are grouped for aggregation, how much concurrent state is retained, and when results are emitted.</p>
            <ContentTable
              headers={["Window", "Grouping and emission", "Use cases", "Properties"]}
              rows={[
                { Window: "Tumbling (non-overlapping, fixed size)", "Grouping and emission": "Consecutive 1-minute windows. Events in [0-60s] are aggregated and emitted at T=60s.", "Use cases": "Revenue per minute and error counts per 5-minute interval.", Properties: "Each event belongs to exactly one interval. Generally requires less concurrent state than overlapping sliding windows because state clears upon evaluation, plus allowed lateness. Correct assignment avoids double-counting across intervals when there are no unhandled late-data retractions." },
                { Window: "Sliding (overlapping, fixed size)", "Grouping and emission": "A 5-minute window sliding every 1 minute emits the last 5 minutes of data every minute.", "Use cases": "Moving average of CPU load over the last 5 minutes.", Properties: "Each event belongs to window_size / slide windows: 5 concurrent windows in this example. Concurrent state can scale roughly by that ratio, or 5x here, although actual memory depends on pre-aggregation, representation, and cleanup. The fraud job's 10-minute window sliding every minute keeps 10 accumulators per user. Rolling trends are smoother with minimal boundary edge effects." },
                { Window: "Session (activity-based, dynamic size)", "Grouping and emission": "User activity: [click]--5s--[click]--2s--[click] (20s gap) [click]--1s--[click]. Session 1 has 3 events because gaps are below the 10s threshold. Session 2 has 2 events after 20s of inactivity.", "Use cases": "User session duration and burst activity detection.", Properties: "Closes after N seconds of observed inactivity. Brief interactions produce short windows while continuous activity expands duration, so fixed memory cannot be pre-allocated for unbounded sessions." },
              ]}
            />
            <h4>Late data handling across window types</h4>
            <ul>
              <li><strong>Watermark:</strong> a monotonically advancing event-time progress signal indicating that the pipeline considers events up to its threshold complete enough to trigger window evaluation.</li>
              <li><strong>Allowed lateness:</strong> retains window state for an additional grace period after the watermark passes.</li>
              <li><strong>Side output:</strong> routes events arriving after allowed lateness into a separate stream for auditing and batch reconciliation.</li>
            </ul>
            <p><strong>Production setting:</strong> this design uses a 5-second bounded-out-of-orderness tolerance, so the watermark trails maximum observed event time by 5 seconds. Derive the number from observed lateness percentiles against the latency SLO.</p>
            <p>Every window result is delayed by the tolerance, and records later than the tolerance plus the 2-minute allowed lateness still need the side output.</p>
          </section>

          <section>
            <h3>Exactly-Once in Stream Processing: Cost vs. Necessity</h3>
            <p>Exactly-once guarantees introduce measurable operational trade-offs. At-least-once is an opt-in, lower-overhead mode, whereas Flink&apos;s default mode is exactly-once.</p>
            <ContentTable
              headers={["Processing semantics", "State and recovery", "Cost and sink behavior"]}
              rows={[
                { "Processing semantics": "At-least-once", "State and recovery": "Checkpoints still persist source offsets and operator state, but operators do not wait for barriers to align across input channels. Replay after failure can apply records to state and sinks more than once.", "Cost and sink behavior": "Sinks receive duplicate writes and must implement idempotent deduplication. Throughput runs at baseline performance with near-zero barrier-alignment wait time." },
                { "Processing semantics": "Exactly-once: Flink barrier snapshot + transactional sinks", "State and recovery": "Two-phase commit coordinates checkpoints with transactional sinks. Operators align barriers across input channels, or use unaligned checkpoints, so state matches the barrier boundary exactly. Recovery replays from the last completed checkpoint and transactional sinks discard output from the failed epoch.", "Cost and sink behavior": "Overhead depends on checkpoint frequency, state size, transaction and sink behavior, and workload characteristics. Transactional output becomes visible only when a checkpoint completes, so latency is at least the checkpoint interval." },
              ]}
            />
            <h4>Checkpoint interval trade-off</h4>
            <ContentTable
              headers={["Interval", "Benefit", "Cost"]}
              rows={[
                { Interval: "Short: 1 second", Benefit: "Minimal reprocessing and low output delay.", Cost: "Heavy checkpoint overhead at 100 GB of state per job." },
                { Interval: "Long: 60 seconds, used here", Benefit: "Lower checkpoint overhead.", Cost: "Up to 60 seconds of records replay on recovery, and exactly-once output lags by about a minute." },
              ]}
            />
            <h4>End-to-end exactly-once prerequisites</h4>
            <FlowList items={[
              { title: "Use a replayable source.", children: "Apache Kafka and AWS Kinesis can replay, but raw HTTP webhooks are non-replayable." },
              { title: "Keep transformations deterministic.", children: "Avoid random generators and wall-clock timestamps in business logic." },
              { title: "Use a transactional or idempotent sink.", children: "The sink must support two-phase transactions or native idempotency, as categorized below." },
            ]} />
            <ContentTable
              headers={["Sink category", "Examples"]}
              rows={[
                { "Sink category": "Idempotent", Examples: "Elasticsearch with deterministic document ID. Redis SET key. PostgreSQL idempotent upserts via INSERT ... ON CONFLICT DO UPDATE." },
                { "Sink category": "Transactional", Examples: "Kafka transactional producer with two-phase commit. Amazon S3 checkpoint-coordinated committer/FileSink protocol. PostgreSQL two-phase commit via XA/JDBC where supported." },
                { "Sink category": "Non-idempotent", Examples: "Raw SMTP email dispatch, unkeyed HTTP webhooks, and blind counter increments." },
              ]}
            />
            <h4>When to avoid exactly-once overhead</h4>
            <ul>
              <li>Real-time operational dashboards where a ±0.1% variance is acceptable.</li>
              <li>High-volume log analytics where occasional duplicate lines cause no operational harm.</li>
              <li>Machine-learning feature extraction where minor data drift does not degrade model inferences.</li>
            </ul>
            <h4>When exactly-once is mandatory</h4>
            <ul>
              <li>Financial ledger aggregation and account-balance calculations.</li>
              <li>Inventory reservation and decrement streams.</li>
              <li>Telecom billing and cloud-resource metering pipelines.</li>
            </ul>
          </section>
        </div>
      ),
    },
  ],
};
