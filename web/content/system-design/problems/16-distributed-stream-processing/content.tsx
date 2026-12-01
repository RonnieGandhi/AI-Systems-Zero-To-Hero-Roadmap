import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";

const capacityRows = [
  { metric: "Events ingested / sec", calculation: "", value: "50M" },
  { metric: "Avg event size", calculation: "", value: "500 bytes" },
  { metric: "Ingestion throughput", calculation: "50M x 500B", value: "25 GB/sec" },
  { metric: "Stateful jobs", calculation: "", value: "500" },
  { metric: "Avg keyed state per job", calculation: "", value: "100 GB" },
  { metric: "Total state", calculation: "500 x 100 GB", value: "50 TB" },
  { metric: "Checkpoints (every 1 min)", calculation: "~1% state churn on 50 TB", value: "~500 GB incremental per checkpoint cycle" },
  { metric: "Checkpoint storage", calculation: "S3", value: "~10 TB (retained checkpoints)" },
  { metric: "TaskManagers", calculation: "", value: "2,000 (8 cores, 32 GB each)" },
  { metric: "JobManagers", calculation: "", value: "3 (HA quorum)" },
  { metric: "Network (inter-operator shuffle)", calculation: "", value: "~10 GB/sec cluster-wide" },
];

const jmDesc = `The JobManager serves as the control plane for the Flink cluster, comprising conceptual internal coordinator components:

Core sub-components:
  1. Dispatcher: Accepts job submissions containing compiled job graphs and JARs, initiating JobMaster instances.
  2. JobMaster (one instance per active job): Manages the execution lifecycle of a single job.
     - Compiles the logical stream graph into a physical execution DAG.
     - Assigns operator parallelism across task slots.
     - Requests and releases slot allocations from the ResourceManager.
     - Deploys task execution pipelines to TaskManagers.
     - Coordinates distributed checkpointing.
  3. ResourceManager: Manages cluster-wide task slot availability.
     - Kubernetes mode: dynamically provisions new TaskManager worker pods.
     - YARN mode: requests new container allocations from the YARN NodeManager.
     - Standalone mode: coordinates across pre-provisioned static TaskManager instances.
  4. Checkpoint Coordinator (internal coordinator component): Periodically injects checkpoint barriers and collects distributed acknowledgments.

High Availability (HA) deployment:
  Multiple JobManagers are deployed in an active-standby quorum using ZooKeeper or Kubernetes leader election.
  If the active JobManager fails, a standby instance is elected and reconstructs the job graph from persistent metadata in ZooKeeper or ConfigMaps, resuming execution from the latest completed checkpoint.`;

const tmDesc = `Each TaskManager runs as a dedicated JVM worker process configured with:
  - Task slots: resource-allocation and scheduling units, typically sized relative to physical CPU core count.
  - Subtask execution: operators and subtasks execute within JVM threads, sharing slots through operator chaining or slot-sharing groups.
  - Managed memory: off-heap memory region dedicated to RocksDB block caches, hash tables, and sorting.
  - Network buffers: credit-based flow control buffers for inter-worker data exchange.
  - State backend: EmbeddedRocksDB utilizing local NVMe SSDs for terabyte-scale state, or heap HashMap for small state.

Task slot resource isolation:
  - Task slots share the same JVM heap but maintain isolated managed memory boundaries.
  - Task slots provide resource-allocation units for operator subtasks. Chained operators can execute together within a task thread, while multiple subtasks/operators from the same job may share a slot depending on scheduling and chaining configuration.
  - Operators from DIFFERENT jobs are deployed to separate slots to guarantee resource isolation.`;

const operatorChaining = `Without operator chaining:
  Source -> [network serialization] -> Map -> [network serialization] -> Filter -> [network serialization] -> Sink
  Every inter-operator boundary incurs thread context switching, buffer copy, and network serialization costs.

With operator chaining:
  [Source -> Map -> Filter] -> [network serialization] -> [Sink]
  Chained operators execute within the SAME thread and pass Java object references directly in memory.
  Operator chaining can materially improve throughput for narrow transformation pipelines by avoiding serialization and network boundaries.

Operator chaining boundaries:
  - keyBy(): requires hash-based network shuffling across partitions
  - rebalance(): requires round-robin redistribution across downstream tasks
  - Disparate parallelism: chaining breaks whenever adjacent operators have different parallelism configurations`;

const windowing = `TUMBLING WINDOW (fixed-size, non-overlapping):
  [0-5min] [5-10min] [10-15min] ...
  Each event belongs to exactly one discrete window.
  Use case: Total completed purchase orders per 5-minute interval.

  events.keyBy(e -> e.userId)
        .window(TumblingEventTimeWindows.of(Time.minutes(5)))
        .sum("amount");

SLIDING WINDOW (fixed-size, overlapping):
  [0-10min] [5-15min] [10-20min] ...  (size = 10min, slide = 5min)
  Each event belongs to multiple concurrent windows (size / slide = 2 windows).
  Use case: Moving average of CPU utilization over the last 10 minutes, refreshed every 5 minutes.

SESSION WINDOW (gap-based, dynamic boundaries):
  Events are clustered by continuous activity, and the window closes after an inactivity gap.
  User A: [click, click, click] <5min gap> [click, click] <5min gap> [click]
  Produces 3 distinct session windows.
  Use case: User session duration and journey analysis for web applications.

  events.keyBy(e -> e.userId)
        .window(EventTimeSessionWindows.withGap(Time.minutes(5)))
        .aggregate(new SessionDurationAggregator());

GLOBAL WINDOW (unbounded time):
  Retains all events for a key in a single window, firing upon custom triggers.
  Use case: Emitting an alert after every 100 consecutive error events per service.`;

const eventTimeVsProcessing = `PROCESSING TIME:
  Evaluated using the local wall clock of the machine processing the record.
  Advantages: Simple implementation that requires no watermarks or timestamp extractors.
  Trade-offs: Non-deterministic execution where replaying historical streams produces divergent results. Out-of-order records cause events to land in incorrect time windows.

EVENT TIME:
  Evaluated using the original timestamp embedded in the event by the producing client or sensor.
  Advantages: Fully deterministic execution where replaying historical streams yields identical aggregations. Accurately handles out-of-order arrivals and network delays.
  Trade-offs: Requires watermark coordination and explicit policies for late data.

INGESTION TIME:
  Evaluated using the timestamp assigned when the record first enters the streaming system (such as the ingestion broker or stream source operator).
  Advantages: Avoids requiring producer-side event timestamps and can be useful when event-time timestamps are completely unavailable or unreliable.
  Trade-offs: Does not represent the original event occurrence time and does not provide globally monotonic timestamps across distributed partitions, nor can it account for producer-side network delays or mobile offline buffering.

RECOMMENDATION:
  Always standardize on EVENT TIME for production architectures.
  Reserve Processing Time strictly for local testing or for pipelines where event timestamps are completely unavailable.`;

const watermarks = `The out-of-order problem:
  Events arrive out of order due to network jitter, mobile client buffering, and distributed partitions.
  An event timestamped at 10:05 might arrive after an event timestamped at 10:08.
  A stream processor must determine when it is safe to close and materialize the 10:00-10:05 window.

Watermark concept:
  A watermark is a monotonically advancing event-time progress signal indicating that the system considers timestamps up to W sufficiently complete according to configured watermark-generation and arrival assumptions.
  When a watermark of W=10:05 arrives, downstream operators treat records with event timestamp t <= 10:05 as complete enough to trigger window evaluation.
  The 10:00-10:05 event-time window can now execute its aggregation and emit results.
  Because watermarks are heuristic progress signals rather than absolute physical guarantees of total stream completeness, late events exceeding the configured tolerance can still arrive and require explicit handling policies (drop, allowed lateness, side output).

Watermark generation strategies:
  Bounded out-of-orderness (periodic):
    Emits watermark = max_observed_timestamp - max_out_of_orderness.
    Example: WatermarkStrategy.forBoundedOutOfOrderness(Duration.ofSeconds(5))
    If the latest observed event has timestamp 10:10, the watermark is set to 10:05.
    This provides a 5-second arrival tolerance for delayed records.

  Punctuated:
    Emits watermarks conditioned on specific control events embedded in the stream, such as periodic heartbeats.

Handling late-arriving data (events with timestamp < current watermark):
  Option 1: DROP (default behavior): Late records are permanently ignored and dropped from calculations.
  Option 2: ALLOWED LATENESS: Keeps window state active for an additional grace period after the watermark passes.
    Example:
      .window(TumblingEventTimeWindows.of(Time.minutes(5)))
      .allowedLateness(Time.minutes(1))
    The window fires its initial result when the watermark passes, but accepts late records for 1 more minute, emitting an updated aggregation on each late arrival.
  Option 3: SIDE OUTPUT: Routes late events to an isolated side-output stream.
    Example: .sideOutputLateData(lateOutputTag)
    Allows downstream jobs to log delayed data or route records to dead-letter queues for auditing.

The operational trade-off:
  Small out-of-orderness tolerance: Delivers low processing latency, but increases the probability of dropping late records.
  Large out-of-orderness tolerance: Accommodates high network delay and jitter, but delays window emissions cluster-wide.
  Standard configurations range between 5 and 30 seconds for real-time dashboards, and multiple minutes for financial settlement jobs.`;

const stateManagement = `Keyed state (partitioned per key, per operator):
  ValueState<T>:     stores a single value per key (such as last known location)
  ListState<T>:      stores a list of elements per key (such as recent user events)
  MapState<K,V>:     stores key-value mappings per key (such as user feature vectors)
  ReducingState<T>:  stores pre-aggregated values combined via a reduce function
  AggregatingState:  stores custom intermediate accumulator values

Example: Count events per user over the last 1 hour:
  ValueState<Long> count;
  
  processElement(Event e) {
      count.update(count.value() + 1);
  }

State backends:

  HashMapStateBackend (in-memory):
    Advantages: Ultra-fast read and write access via Java objects on JVM heap.
    Limitations: Bounded by available JVM heap and constrained by GC pauses, serialization overhead, and process memory limits, requiring full serialization on checkpoints.
    Best for: Small keyed state, low-latency stateless routing, and minimal aggregation windows.

  EmbeddedRocksDBStateBackend (out-of-core on local NVMe SSD):
    Advantages: Supports multi-terabyte state by spilling to local SSD, performs incremental checkpoints by writing only newly flushed SST files to S3.
    Limitations: Lookups can be substantially slower than heap access for some workloads because of serialization, block cache misses, and disk I/O, so performance should be benchmarked for the target workload.
    Best for: Large-scale stateful pipelines, high-cardinality keys, and long retention windows.

  Production recommendation for this workload: use EmbeddedRocksDBStateBackend:
    - Driven by this scenario's 50 TB aggregate keyed state, high-cardinality keys, and local NVMe SSD disk capacity requirements.
    - While lightweight pipelines with small in-memory state benefit from HashMapStateBackend's lower lookup latency, large/long-lived keyed state makes heap backends prone to sudden out-of-memory crashes.
    - Incremental checkpoints reduce network and S3 I/O by uploading only newly generated SST files, writing approximately 5 GB rather than full 100 GB snapshots.
    - Recommended tuning: set state.backend.rocksdb.block.cache-size to 256MB per task slot.`;

const checkpointing = `Flink's core snapshot mechanism: adapted Chandy-Lamport distributed snapshot algorithm.

Execution flow:
  1. Checkpoint Coordinator in the JobManager triggers checkpoint N.
  2. Coordinator injects BARRIER-N markers into all source operator input channels.
  3. Sources emit the barrier inline with event streams:
     
     [event] [event] [BARRIER-N] [event] [event] [BARRIER-N+1] ...
     
  4. When an operator receives BARRIER-N from all input channels:
     a. It initiates an asynchronous local state snapshot write to S3 (state snapshots are non-blocking and asynchronous).
     b. It forwards the barrier downstream to next-hop operators.
     c. It continues processing incoming events without pausing the execution pipeline.
  
  5. Checkpoint completion occurs only after all required subtask state acknowledgments succeed and metadata is committed by the coordinator.
  6. Checkpoint N becomes the latest globally consistent recovery snapshot.

Barrier alignment for exactly-once processing (Aligned Checkpoints):
  Consider an operator with two input streams (Channel A and Channel B):
    Channel A: [event] [BARRIER-N] [event] ...
    Channel B: [event] [event] [event] [BARRIER-N] ...
    
    BARRIER-N arrives on Channel A first: the operator temporarily blocks or pauses consumption from Channel A and buffers incoming events to prevent state divergence.
    The operator continues reading from Channel B until BARRIER-N arrives on B.
    Once both barriers are received, the operator takes an asynchronous state snapshot, emits BARRIER-N downstream, and resumes processing buffered records from A.
    
    This barrier alignment ensures that state snapshots correspond exactly to the barrier boundary, preventing events from being double-counted across checkpoints.

Unaligned checkpoints (Flink 1.11+):
  Operators do not block consumption or wait for barrier alignment during backpressure.
  Instead, in-flight channel buffers are captured directly within the checkpoint snapshot alongside operator state, greatly reducing alignment delays.
  Advantages: Eliminates processing pauses and keeps latency predictable during backpressure.
  Trade-offs: Increases checkpoint artifact size because in-flight network buffers are written to S3.

Checkpoint vs Savepoint:
  Checkpoint: Automatically triggered, periodic, designed for failure recovery, and optimized for minimal overhead.
  Savepoint: Manually triggered, designed for version upgrades, cluster migrations, and state schema evolution.
  
  Stateful upgrade semantics:
    Savepoints preserve application state for controlled migration and upgrades with minimal planned downtime.
    A conventional cancel-and-restore workflow introduces a brief maintenance gap while the existing job cancels and the new job reloads state.
    Achieving true zero-downtime upgrades requires an additional operational strategy, such as running parallel blue-green jobs with coordinated downstream cutover or dual-sink writes with deduplication.
  
  Use savepoints when upgrading application code, rescaling parallelism, or migrating clusters.
  Use checkpoints for automated crash recovery during runtime worker failures.`;

const ftTableRows = [
  {
    concern: "TaskManager crash",
    solution: "The JobManager detects missing heartbeats, restores the job graph from the latest completed checkpoint, and redeploys subtasks to surviving or newly provisioned TaskManagers.",
  },
  {
    concern: "JobManager crash",
    solution: "A standby JobManager is elected via ZooKeeper or Kubernetes leader election, recovering job metadata and the latest checkpoint state directly from durable storage.",
  },
  {
    concern: "State loss",
    solution: "State is continuously persisted to S3 through incremental checkpoints, enabling RocksDB state to be reconstructed from SST files during recovery.",
  },
  {
    concern: "Slow operator (backpressure)",
    solution: "Credit-based flow control ensures upstream operators suspend message transmission when downstream buffers fill, preventing dropped packets and memory exhaustion.",
  },
  {
    concern: "Out-of-order events",
    solution: "Event-time watermarks combined with allowed lateness ensure that windows fire accurately while accommodating delayed records.",
  },
  {
    concern: "Kafka offset drift",
    solution: "Consumer partition offsets are persisted inside Flink checkpoint state rather than Kafka commit logs, guaranteeing exactly-once alignment between consumer offsets and operator state during recovery, while external side-effect guarantees depend on the downstream sink implementation.",
  },
  {
    concern: "Checkpoint failure",
    solution: "The coordinator retries failed snapshot attempts. If storage remains unavailable, the job continues processing but cannot recover safely from subsequent worker crashes until a snapshot succeeds.",
  },
  {
    concern: "Skewed keys",
    solution: "Invoking rebalance() redistributes unkeyed stream records evenly but does not solve a hot logical key because keyBy() immediately repartitions records by key hash back to the same subtask. Genuine hot keys are mitigated by two-stage aggregation (local pre-aggregation or key salting with sub-key shards followed by a second-stage merge), or by redesigning the partitioning key when business semantics permit.",
  },
];

const recoveryFlow = `1. TaskManager-3 crashes due to an out-of-memory error or hardware failure.
2. JobManager detects the failed worker after heartbeat/health-check timeout (configuration dependent).
3. JobManager cancels all running subtasks for the affected job graph.
4. JobManager requests new task slots from the ResourceManager (Kubernetes provisions a new pod or YARN allocates a container).
5. JobManager reads the latest completed checkpoint metadata from S3.
6. JobManager deploys all operators to available task slots across surviving and new TaskManagers.
7. Each operator subtask restores its state:
   - Sources seek Kafka consumer partitions to checkpointed offsets.
   - Stateful operators download RocksDB SST files from S3 and rebuild local indexes.
   - Sinks abort uncommitted transactions and prepare for replayed records.
8. Event processing resumes from the exact checkpoint boundary.

Recovery time (Target RTO < 5 minutes):
  State download: 100 GB state ÷ 1 GB/s network bandwidth = ~100 seconds.
  Typical illustrative recovery: approximately 30-120 seconds, explicitly dependent on TaskManager provisioning, state restoration, checkpoint size, local recovery availability, event replay from Kafka, and network/infrastructure performance.
  Note that 30-120 seconds is an illustrative operational estimate rather than a universal Flink guarantee.
  
  Optimization with local recovery:
    TaskManagers store secondary state snapshots on local NVMe SSDs alongside durable S3 checkpoints.
    When the same TaskManager slot is reassigned, the worker avoids full remote S3 downloads, reducing the state restoration phase significantly.`;

const exactlyOnceSinks = `The sink delivery challenge:
  Flink processes events exactly once internally, but downstream sinks can receive duplicate writes if a worker crashes after writing but before the checkpoint completes.

Sink implementations by storage type:

  Apache Kafka Sink (Two-Phase Commit Protocol):
    1. During checkpointing, Flink pre-commits a Kafka transaction so writes are visible only to read_committed consumers.
    2. Once the JobManager confirms all operators acknowledged the checkpoint, Flink commits the Kafka transaction, making records visible.
    3. If a failure occurs before completion, Flink aborts the transaction on restart, cleanly rolling back uncommitted records.
    4. This guarantees true end-to-end exactly-once delivery from source to sink.

  Relational JDBC and PostgreSQL Sinks (Idempotent Upserts):
    - Implements upsert operations (INSERT ... ON CONFLICT DO UPDATE) driven by deterministic primary keys.
    - Upon recovery, replayed records execute identical updates without producing duplicate rows.

  Amazon S3 and Object Storage Sinks (Checkpoint-Coordinated Commit Protocols):
    1. In-flight records are written as in-progress or pending part objects (such as multipart upload parts or temporary staging paths).
    2. When the checkpoint barrier arrives, the sink closes in-progress parts into pending committables.
    3. Upon successful checkpoint notification from the JobManager, a committer operator finalizes object visibility (such as completing S3 multipart uploads or publishing manifest-committed files), without relying on POSIX-style atomic renames which S3 does not natively support.
    4. On uncommitted worker failure, pending parts are discarded or aborted during recovery, ensuring downstream readers only observe fully committed checkpoint epochs. Exact commit semantics depend on whether the FileSink, Iceberg, or Delta connector is utilized.

  Redis and Key-Value Sinks:
    - Employs idempotent SET and HSET operations with deterministic key structures.

  Elasticsearch Sink:
    - Derives document IDs as a deterministic hash of the user key and window timestamp boundary.`;

const backpressure = `The backpressure challenge:
  When a downstream operator processes records slower than upstream operators produce them, intermediate buffers fill rapidly.

Comparison of backpressure mechanisms:
  - Push-based systems without flow control: buffers accumulate indefinitely until the JVM encounters an OutOfMemoryError.
  - TCP-based flow control: relies on TCP window zero-advertisement, which is coarse-grained and blocks entire worker connections.
  - Flink credit-based flow control:
      Each downstream operator advertises available buffer credits to its upstream producers.
      Upstream operators transmit records only when positive credits exist.
      When credits reach zero, upstream transmission halts immediately, propagating backpressure upstream without dropped packets.

Diagnosing bottlenecks in the Flink Web UI:
  Source: 100% busy (backpressured while waiting for downstream credits).
  Map: 50% busy (healthy throughput).
  Window Aggregation: 100% busy (the primary processing bottleneck).
  Sink: 20% busy (waiting on aggregation output).

Remediation strategies:
  Increase the parallelism of the bottlenecked operator, optimize window aggregation state size, or allocate additional CPU and memory resources to the affected TaskManagers.`;

const rescaling = `Scenario: Job running with parallelism=8, scaling up to parallelism=16:

1. Trigger savepoint: POST /jobs/{id}/savepoints
2. Cancel job gracefully
3. Modify job submission configuration: set parallelism=16
4. Submit job from savepoint: POST /jars/{id}/run?savepointPath=s3://checkpoints/savepoint-01

How state is redistributed:
  Flink uses KEY GROUPS (configured to 128 by default).
  
  Parallelism=8: each subtask owns 16 key groups
    Subtask 0: key groups 0-15
    Subtask 1: key groups 16-31
    ...
  
  Parallelism=16: each subtask owns 8 key groups
    Subtask 0: key groups 0-7   (subset of previous subtask 0 state)
    Subtask 1: key groups 8-15  (remaining subset of previous subtask 0 state)
    ...

  Key groups serve as the atomic unit of state redistribution across workers.
  max_parallelism determines the total number of key groups and cannot be modified after job creation.
  Always configure max_parallelism sufficiently high at startup (such as 128 or 256) to ensure future scale-out capability.

  Operational note on downtime:
    A conventional cancel-and-restore workflow from a savepoint incurs minimal planned downtime while task slots re-provision and state re-hydrates.
    Achieving true zero-downtime scaling or upgrades requires running parallel blue-green jobs and cutting over downstream consumer traffic once state catch-up completes.`;

const antiPatterns = `1. Using processing time when event time is available
   Causes non-deterministic results and incorrect window assignments when events arrive out of order.

2. Not setting max_parallelism at job creation
   Defaults to 128 key groups. If the workload later requires a parallelism of 200, rescaling becomes impossible without reprocessing history.

3. Storing large composite objects in ValueState instead of MapState
   Every read or write deserializes the entire object. Use MapState to mutate individual nested keys efficiently.

4. Not enabling incremental checkpoints with RocksDB
   A 100 GB state uploads 100 GB to S3 every minute, causing storage costs and network bandwidth to surge. Incremental snapshots upload only 1-5 GB of newly created SST files.

5. Applying keyBy on a high-cardinality field without accounting for key skew
   If a single hot key receives 90% of events, a single subtask performs 90% of the work and starves the cluster. Invoking rebalance() before keyBy() does not resolve this because keyBy() immediately re-hashes records back to the same subtask. Mitigate genuine hot keys using local pre-aggregation, sub-key sharding, or key salting (appending random prefixes or shard identifiers), explicitly running a second aggregation stage to combine the salted partial results into the final logical key.

6. Ignoring backpressure signals in operational dashboards
   The job appears healthy because throughput matches ingress, but the sink is 100% saturated and buffering data, driving processing latency from milliseconds to minutes. Always monitor the Flink Web UI backpressure indicators.`;

const windowTypes = `Window type determines how events are grouped for aggregation:

Tumbling Window (non-overlapping, fixed size):
  |──── 1min ────|──── 1min ────|──── 1min ────|
  Events in window [0-60s] are aggregated and emitted at T=60s.
  
  Use case: Revenue per minute, error counts per 5-minute interval.
  Properties:
    - Each event belongs to exactly one window interval.
    - Generally requires less concurrent window state than overlapping sliding windows because state is cleared upon window evaluation (plus allowed lateness).
    - Window assignment semantics avoid double-counting across window intervals when configured correctly without unhandled late-data retractions.

Sliding Window (overlapping, fixed size):
  |──── 5min ────|
       |──── 5min ────|
            |──── 5min ────|
  Window size = 5 minutes, slide = 1 minute: emits the last 5 minutes of data every minute.
  
  Use case: Moving average of CPU load over the last 5 minutes.
  Properties:
    - Each event belongs to (window_size / slide) windows (5 concurrent windows in this example).
    - Concurrent window state can scale roughly with (window_size / slide) (5x in straightforward implementations), though actual memory depends on pre-aggregation, state representation, triggers, and cleanup policies.
    - Yields smoother rolling trends with minimal boundary edge effects.

Session Window (activity-based, dynamic size):
  User activity: [click]--5s--[click]--2s--[click]  (20s gap)  [click]--1s--[click]
  Session 1: 3 events (gap between events is less than the 10s threshold).
  Session 2: 2 events (new session opens after 20s of inactivity).
  
  Use case: User session duration, burst activity detection.
  Properties:
    - Closes after N seconds of observed inactivity (gap threshold).
    - Dynamic size: brief interactions produce short windows, while continuous activity expands window duration.
    - Cannot pre-allocate fixed memory due to unbounded session durations.

Late data handling across window types:
  Watermark: a monotonically advancing event-time progress signal indicating that the pipeline considers events up to the watermark threshold complete enough to trigger window evaluation.
  Allowed lateness: retains window state for an additional grace period after the watermark passes.
  Side output: routes late events arriving after allowed lateness into a separate stream for auditing and batch reconciliation.
  
  Production setting: choose a bounded-out-of-orderness tolerance such as 5 minutes based on the observed event-delay distribution, where the watermark advances approximately as max observed event time minus that tolerance (exact tolerance is workload-dependent and derived from observed lateness percentiles vs latency SLO requirements).
  Trade-off: results are delayed by the chosen tolerance to prioritize higher data completeness over immediacy, though records exceeding that bound still require late-data handling.`;

const exactlyOnceCost = `Exactly-once guarantees introduce measurable operational trade-offs:

At-Least-Once (default, lower overhead):
  - Checkpoints persist source partition offsets and whatever operator state is required for failure recovery, but omit barrier alignment coordination. Operators process records immediately without waiting for alignment across input channels.
  - On failure, replay from checkpoint and unaligned channel state can cause in-flight records or downstream side effects to be processed more than once.
  - Sinks receive duplicate writes and must implement idempotent deduplication.
  - Throughput runs at baseline performance with near-zero barrier alignment wait time.

Exactly-Once (Flink barrier snapshot + transactional sinks):
  - Two-phase commit protocol coordinates Flink checkpoints with transactional sinks.
  - Flink checkpoints align barriers and flush in-flight buffers to persistent storage.
  - On recovery, the pipeline replays only uncommitted records within the failed checkpoint epoch.
  - Introduces measurable overhead that depends on checkpoint frequency, state size, transaction and sink behavior, and workload characteristics.
  - Checkpoint interval trade-off:
      Short (1 second): minimal reprocessing on failure, but higher CPU and storage coordination overhead.
      Long (10 seconds): lower background overhead, but up to 10 seconds of records must replay during recovery.

End-to-end exactly-once prerequisites:
  1. Source must be replayable (such as Apache Kafka or AWS Kinesis, whereas raw HTTP webhooks are non-replayable).
  2. Stream transformations must be deterministic (avoid random generators or wall-clock timestamps in business logic).
  3. Sink must support two-phase transactions or native idempotency:
     - Idempotent sinks: Elasticsearch (deterministic document ID), Redis (SET key), PostgreSQL (idempotent upserts via INSERT ... ON CONFLICT DO UPDATE).
     - Transactional sinks: Kafka (transactional producer with two-phase commit), Amazon S3 (checkpoint-coordinated committer/FileSink protocol), PostgreSQL (two-phase commit via XA/JDBC where supported).
     - Non-idempotent sinks: raw SMTP email dispatch, unkeyed HTTP webhooks, blind counter increments.

When to avoid exactly-once overhead:
  - Real-time operational dashboards where a ±0.1% variance is acceptable.
  - High-volume log analytics where occasional duplicate lines cause no operational harm.
  - Machine learning feature extraction where minor data drift does not degrade model inferences.

When exactly-once is mandatory:
  - Financial ledger aggregation and account balance calculations.
  - Inventory reservation and decrement streams.
  - Telecom billing and cloud resource metering pipelines.`;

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
  maxOutOfOrdernessMs: number;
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
export interface StreamOperator<TInput, TOutput> {
  filter(predicate: (event: TInput) => boolean): StreamOperator<TInput, TInput>;
  keyBy<TKey>(keySelector: (event: TInput) => TKey): KeyedStreamOperator<TKey, TInput>;
  map<TNext>(mapper: (event: TInput) => TNext): StreamOperator<TInput, TNext>;
  sink(destination: string, semantic: "EXACTLY_ONCE" | "AT_LEAST_ONCE"): void;
}

export interface KeyedStreamOperator<TKey, TValue> {
  window(definition: WindowDefinition): WindowedStreamOperator<TKey, TValue>;
}

export interface WindowedStreamOperator<TKey, TValue> {
  aggregate<TResult>(aggregator: (accumulator: TResult, event: TValue) => TResult): StreamOperator<TValue, TResult>;
  sideOutputLateData(tag: string): WindowedStreamOperator<TKey, TValue>;
}`;

const dataStreamApi = `// Fraud detection: flag users with >5 failed payments in 10 minutes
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
# Upload compiled job JAR to the cluster dispatcher

POST /jars/{jar_id}/run?savepointPath=s3://checkpoints/savepoint-01&parallelism=16 HTTP/1.1
# Submit and execute job graph with optional savepoint restore

GET /jobs HTTP/1.1
# List all active, completed, and failed jobs

GET /jobs/{job_id} HTTP/1.1
# Retrieve runtime execution graph status, vertex metrics, and backpressure

POST /jobs/{job_id}/savepoints HTTP/1.1
# Trigger an asynchronous savepoint to durable object storage

PATCH /jobs/{job_id} HTTP/1.1
# Gracefully cancel or drain a running stream processing job

GET /jobs/{job_id}/checkpoints HTTP/1.1
# Retrieve checkpoint history, alignment durations, and snapshot sizes

GET /taskmanagers HTTP/1.1
# List registered TaskManager worker instances and available task slots`;

const rocksdbStructure = `Per TaskManager, per keyed operator directory layout:

/tmp/flink-state/job-abc123/op-window-agg/
  ├── 000042.sst    (Sorted String Table: immutable, sorted key-value pairs)
  ├── 000043.sst
  ├── 000044.sst
  ├── MANIFEST      (tracks which SST files are current)
  ├── WAL           (write-ahead log for crash recovery)
  └── OPTIONS       (RocksDB configuration)

Conceptual binary key layout:   [key_group (2 bytes)] [key_namespace] [user_key]
Conceptual binary value layout: [serialized state value]
(Note: Illustrated as a conceptual layout, where exact internal byte prefixing, namespace delimiters, and serializers depend on Flink runtime version and TypeInformation configuration.)

Key groups: Keys are deterministically mapped to key groups (conceptually modeled as hash(key) % max_parallelism, implemented via Flink's Murmur3/key-group assignment logic).
  Each parallel subtask owns a set/range of key groups:
    Subtask 0: key_groups 0-31
    Subtask 1: key_groups 32-63
  Rescaling: redistributes key groups among subtasks without re-hashing records`;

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
  partitions: 128 # Partitioned by user_id for per-user ordering in session windows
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
# Matching 128 Kafka partitions with parallelism 128 simplifies capacity planning and prevents source-side worker imbalance.
# However, Flink keyBy(user_id) independently maps keys to Flink key groups and downstream subtasks.
# Therefore, a keyed network repartition/shuffle can still occur even when Kafka partitions and Flink parallelism match numerically.`;

const offsetTracking = `Flink does not use Kafka internal __consumer_offsets topic for exactly-once processing.

Instead:
  1. Kafka partition offsets are stored directly in Flink checkpoint state.
  2. During checkpointing, the operator snapshots partition-to-offset mappings alongside keyed state.
  3. During recovery, Flink seeks Kafka consumers directly to the checkpointed offsets.
  4. Offsets and operator state remain atomically consistent because both commit within the same snapshot epoch.
  5. This atomic snapshot mechanism guarantees exactly-once stateful processing and recovery within Flink.
  6. It does not automatically guarantee external exactly-once side effects, as true end-to-end guarantees require downstream transactional sinks (such as Kafka two-phase commit) or idempotent write patterns (such as PostgreSQL upserts) to ensure external consumers observe exactly-once or effectively-once results.`;

const monitoringMetrics = `critical_metrics:
  checkpointDuration:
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
    description: Values greater than zero identify downstream processing bottlenecks

warning_metrics:
  numLateRecordsDropped:
    description: Tracks events discarded after exceeding allowed lateness
  numberOfFailedCheckpoints:
    description: Tracks consecutive snapshot failures against durable storage
  fullRestarts:
    description: Monitors worker crash and recovery frequency
  managedMemoryUsage:
    description: Tracks RocksDB off-heap cache and buffer pool consumption

alert_rules:
  checkpoint_duration_p99:
    condition: "> 2 * checkpoint_interval"
    severity: critical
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
      { choice: "EmbeddedRocksDB backend with incremental checkpoints", why: "50 TB of keyed state cannot live on heap. Uploading only new SST files writes about 5 GB instead of a full 100 GB snapshot." },
      { choice: "Aligned barrier checkpoints every minute to S3", why: "Offsets and operator state snapshot in one epoch, so recovery resumes at the barrier. Unaligned mode avoids stalls but writes larger snapshots." },
      { choice: "Two-phase commit to Kafka, idempotent upserts to databases", why: "Checkpoints cover only internal state. Sinks commit on checkpoint completion or write by deterministic key so replays add no duplicates." },
      { choice: "Fix max_parallelism at job creation, rescale via savepoints", why: "Key groups are the unit of state redistribution and their count cannot change later. The default is 128." },
    ],
    numbers: [
      { label: "events ingested per second", value: "50M" },
      { label: "ingestion throughput", value: "25 GB/sec" },
      { label: "total keyed state", value: "50 TB" },
      { label: "recovery RTO target", value: "< 5 minutes" },
    ],
    failures: [
      { what: "Checkpoint duration exceeds the interval", fix: "Enable incremental checkpoints, add RocksDB compaction threads, shorten window TTL, and stretch the interval to 120 seconds." },
      { what: "One hot key sends 10x events to a single subtask", fix: "rebalance() before keyBy() cannot help. Use two-stage aggregation with salted keys or local pre-aggregation, then merge." },
      { what: "Watermark stalls on an idle source partition", fix: "Call markIdle(), inject heartbeat events, route stalled records to side outputs, and alert when watermark lag passes 5 minutes." },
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
  relatedConcepts: ["18-kafka-architecture-and-guarantees", "20-stream-processing-basics", "17-message-queues-fundamentals", "07-cap-theorem-and-consistency-models", "37-backpressure-and-load-shedding"],
  seniorDepth: {
    "slug": "16-distributed-stream-processing",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Draw the Flink cluster (JobManager, TaskManagers, RocksDB state) between Kafka sources and sinks. State 50M events/sec ingest and why checkpointing is the fault-tolerance backbone.",
      "arch50": "Add event-time watermarks, tumbling, sliding, and session windows, alongside exactly-once delivery via two-phase Kafka commits. Tie 50 TB keyed state to RocksDB compaction and checkpoint interval trade-offs.",
      "arch75": "Staff: address partition skew at 10x traffic, controlled stateful upgrades with minimal planned downtime via savepoints (or blue-green dual-job cutover for zero-downtime), CEP for fraud patterns, and offline batch reconciliation for events beyond allowed lateness."
    },
    "preamble": {
      "prompt": "Design a distributed stream processing platform (Apache Flink) that ingests 50M events/sec, runs stateful windowed aggregations, and delivers results to Kafka, Elasticsearch, and ClickHouse with sub-second latency.",
      "clarifyingQuestions": [
        {
          "question": "Do we need true exactly-once end-to-end, or is at-least-once with idempotent sinks acceptable?",
          "why": "Exactly-once requires transactional Kafka sinks and idempotent writes, which introduces additional latency. While analytics dashboards often tolerate at-least-once delivery, billing counters strictly require exactly-once processing."
        },
        {
          "question": "How do we handle late-arriving events: drop them, route to side-outputs, or update within allowed lateness?",
          "why": "At 50M events/sec, retaining unbounded late data balloons RocksDB state. Allowed lateness of 1 to 5 minutes is a concrete cost trade-off."
        },
        {
          "question": "What is the checkpoint interval vs recovery time budget?",
          "why": "With 50 TB of keyed state, assuming roughly 1% of aggregate state is newly materialized or modified during that interval, each checkpoint cycle writes approximately 500 GB incrementally to S3. Setting the interval too short prevents checkpoints from completing, whereas setting it too long increases the amount of source data that may need to be replayed from the last completed checkpoint."
        },
        {
          "question": "How many stateful jobs and what keyed state per job?",
          "why": "500 jobs x 100 GB = 50 TB total aggregate state. While 2,000 TaskManagers (8 cores, 32 GB each) serves as an illustrative capacity assumption for this scenario, actual sizing depends on CPU, managed memory, local state and disk capacity, network bandwidth, state distribution, checkpoint throughput, and operational headroom."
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
        "ML feature store unless ranking is in scope"
      ],
      "assumptions": [
        "50M events/sec ingest (500-byte avg), 500 stateful jobs, 50 TB total keyed state in RocksDB",
        "Checkpoint every 60 seconds to S3 with a recovery RTO target under 5 minutes",
        "Event-time processing with 2-minute allowed lateness for late events",
        "2,000 TaskManagers (8 cores, 32 GB each) plus 3 JobManagers in HA quorum"
      ]
    },
    "probes": [
      {
        "question": "Walk me through tumbling, sliding, and session windows.",
        "answer": "Event-time windows group records by timestamp rather than processing time. Tumbling windows represent fixed, non-overlapping buckets, such as counting clicks per 1-minute interval. Sliding windows overlap, where a 5-minute window sliding every 1 minute provides a rolling average. Session windows close after an observed gap of inactivity, such as 30 seconds of quiet ending a session. All three store intermediate aggregates in RocksDB keyed state and emit when the watermark crosses the window boundary. At 50M events/sec, tumbling windows are the most economical with one emit per key per window, whereas session windows retain state longest and require aggressive TTL cleanup.",
        "level": "senior"
      },
      {
        "question": "How do watermarks handle out-of-order and late events?",
        "answer": "Watermarks bound how far event time can lag behind processing time. Each source partition emits watermarks monotonically, and upstream operators merge them by taking the minimum value across input channels. When the watermark passes windowEnd, the window result fires. Late events arriving within allowedLateness (such as 2 minutes) update the existing window, whereas records arriving beyond that threshold route to a side output for offline reconciliation. Idle sources must invoke markIdle() or downstream windows will stall indefinitely. Alert rules should trigger whenever watermark lag exceeds 5 minutes because that condition signals a stalled partition or source delay.",
        "level": "senior"
      },
      {
        "question": "How do you achieve exactly-once processing end to end?",
        "answer": "Flink checkpoints coordinate source Kafka offsets and operator state atomically, providing exactly-once consistency for internal stateful processing and recovery. However, internal checkpointing does not automatically guarantee external side effects. True end-to-end exactly-once strictly depends on downstream sink semantics. For Kafka sinks, Flink participates in a two-phase commit (2PC) protocol, pre-committing on checkpoint barrier arrival and finalizing upon coordinator acknowledgment. For storage systems like PostgreSQL, applications implement idempotent write patterns (such as INSERT ... ON CONFLICT DO UPDATE using deterministic business keys) to achieve effectively-once external semantics. Transactional 2PC introduces measurable overhead depending on checkpoint interval, state volume, and sink write coordination, making it reserved for billing ledgers while high-volume analytics dashboards utilize at-least-once with idempotent sinks.",
        "level": "senior"
      },
      {
        "question": "How do stateful operators scale with 50 TB of keyed state?",
        "answer": "Keys are deterministically mapped to key groups, and each parallel subtask owns a range of key groups. While Kafka sources read 1:1 from partitions to preserve per-user ordering, downstream keyBy() distributes records across Flink key groups regardless of Kafka partition counts. RocksDB stores large keyed state on local NVMe SSDs while the JVM heap holds lightweight counters. When rescaling across workers, savepoint restore redistributes key groups among subtasks. Configuring a TTL on window state prevents unbounded growth, ensuring that a 1-hour tumbling window with 2-minute allowed lateness retains at most 62 minutes of state per key. At 500 jobs processing 100 GB each for 50 TB total state, compaction IOPS on local disks becomes the primary bottleneck before CPU exhaustion.",
        "level": "staff"
      },
      {
        "question": "How does checkpointing work and what happens on failure?",
        "answer": "The JobManager injects aligned barriers through the operator DAG. When all operators acknowledge a barrier, keyed state and input offsets snapshot to S3 atomically. On TaskManager failure, the job restarts from the last completed checkpoint, with a target RTO under 5 minutes and typical illustrative recovery taking approximately 30 to 120 seconds depending on TaskManager provisioning, RocksDB SST restoration, and event replay from Kafka (note that 30 to 120 seconds is an illustrative operational estimate rather than a universal guarantee). Savepoints provide manually triggered snapshots that enable controlled stateful upgrades with minimal planned downtime. Assuming roughly 1% state churn across 50 TB of aggregate state, incremental checkpoints write approximately 500 GB per cycle. If checkpoint duration exceeds the interval, recovery never catches up. You should tune RocksDB incremental checkpointing and trigger alerts when checkpoint_duration_p99 exceeds twice the checkpoint interval.",
        "level": "staff"
      },
      {
        "question": "What is the first thing that breaks as traffic grows 10x?",
        "answer": "Consumer lag and state backend size degrade first when partition skew leaves hot keys processing 10x events while other workers remain idle. Checkpoint duration can then exceed the interval, preventing recovery from catching up. Note that rebalance() before keyBy() does not solve a hot logical key because keyBy() immediately re-hashes records back to the same subtask. To mitigate genuine hot keys, implement two-stage aggregation with salted keys or local mini-batch pre-aggregation (reconstructing final logical keys in a second stage), redesign partitioning keys where domain semantics allow, increase parallelism on downstream operators, tune RocksDB compaction threads, and alert on p99 consumer lag before violating SLO targets.",
        "level": "senior"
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
        "description": "Deploy Flink with RocksDB state backend, aligned checkpoints, and watermarks. Split into JobManager HA and TaskManager fleet, connecting Kafka sources and sinks with at-least-once delivery.",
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
        "description": "Scale to 2,000 TaskManagers processing 50M events/sec with 50 TB keyed state. Employ savepoints for controlled stateful upgrades with minimal planned downtime (or blue-green dual-job cutover for zero-downtime requirements), CEP for fraud detection, and Spark batch jobs to reconcile late events beyond allowed lateness.",
        "components": [
          "Auto-scaling TaskManager pool",
          "Two-phase commit Kafka sink (exactly-once)",
          "CEP pattern library (fraud, anomaly)",
          "Spark offline reconciliation",
          "Multi-AZ checkpoint replication"
        ],
        "trigger": "Partition skew leaves hot keys running at 10x event rates, and 50 TB of state causes checkpoint cycles to exceed 60 seconds without incremental snapshots"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "End-to-end processing latency (event-time to sink for windowed aggregations)",
          "target": "< 5 seconds p99",
          "rationale": "Non-windowed/per-operator processing achieves sub-100ms latency, while windowed event-time end-to-end latency additionally depends on watermark progression and window closure waiting time"
        },
        {
          "metric": "Checkpoint completion within interval",
          "target": "< 60 seconds (matching checkpoint interval)",
          "rationale": "Assuming roughly 1% state churn writing ~500 GB incrementally per cycle from 50 TB state, exceeding the checkpoint interval means recovery never catches up"
        },
        {
          "metric": "Kafka consumer lag",
          "target": "< 30 seconds p99",
          "rationale": "Growing lag signals processing cannot keep pace with 50M events/sec ingest"
        },
        {
          "metric": "Job availability (no unplanned downtime)",
          "target": "99.9%",
          "rationale": "Checkpoint-based recovery restarts from the last completed snapshot, while planned maintenance relies on savepoint upgrades"
        }
      ],
      "incidents": [
        {
          "scenario": "Checkpoint duration exceeds interval (50 TB state backlog)",
          "detection": "Alert fires when checkpoint_duration_p99 > 2 x checkpoint_interval, accompanied by incomplete checkpoints accumulating in S3",
          "mitigation": "Enable incremental checkpoints, increase RocksDB compaction threads, reduce state TTL on windows, and temporarily increase the interval to 120 seconds"
        },
        {
          "scenario": "Partition skew where one Kafka partition or logical key receives 10x events",
          "detection": "Per-partition consumer lag diverges and a single TaskManager CPU reaches 100% while others remain idle",
          "mitigation": "At the Kafka layer, redesign message keys or repartition topics. At the Flink layer, note that rebalance() before keyBy() cannot solve a hot logical key, so implement two-stage aggregation with key salting and a second-stage merge, deploy local pre-aggregators, increase downstream operator parallelism, and tune RocksDB compaction threads"
        },
        {
          "scenario": "Watermark stall from idle source partition",
          "detection": "Downstream windows fail to fire while watermark lag exceeds 5 minutes on a specific partition",
          "mitigation": "Enable idle source watermark advancement using markIdle(), inject periodic heartbeat events, and route stalled events to side outputs for operational review"
        }
      ],
      "costDrivers": [
        "TaskManager compute: 2,000 nodes x 8 cores x 32 GB, representing the dominant cost factor at 50M events/sec",
        "S3 checkpoint storage: ~10 TB retained snapshots with 7-day lifecycle",
        "Inter-operator network shuffle: ~10 GB/sec cluster-wide during peak windows",
        "RocksDB compaction IOPS on NVMe local disks per TaskManager"
      ],
      "multiRegion": "Run Flink jobs in a single primary region close to Kafka brokers to avoid cross-region shuffle latency. Asynchronously replicate durable checkpoint state artifacts and metadata (or an explicitly designed recovery snapshot) to a secondary region for disaster recovery. Failover restores from an appropriate replicated recovery checkpoint and replays from corresponding Kafka source offsets (accepting an illustrative reprocessing gap of several minutes as an operational trade-off). Savepoints remain reserved primarily for planned lifecycle operations, schema migrations, and controlled upgrades."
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
          <p>Your interviewer will focus heavily on exactly-once semantics and checkpoint recovery for this problem. Watermarks and event-time processing represent critical areas where senior candidates demonstrate architectural depth, so be sure to highlight them early in the discussion.</p>
          <ul>
            <li><strong>Low Latency</strong>: Sub-100ms (p99) operator and non-windowed processing latency for streaming filters and stateless transformations, while windowed event-time end-to-end delivery additionally depends on watermark progression and allowed lateness (&lt; 5s p99 scenario operational SLO)</li>
            <li><strong>High Throughput</strong>: 10M+ events/sec per job, while the cluster handles 100M+ events/sec</li>
            <li><strong>Delivery Semantics</strong>: Configurable per pipeline, with an at-least-once baseline for high-volume analytics, and end-to-end exactly-once (or effectively-once via idempotent upserts) for financial and audit ledgers to guarantee zero duplicate side effects</li>
            <li><strong>Scalability</strong>: Horizontal scaling by adding TaskManagers to increase parallelism</li>
            <li><strong>Fault Tolerance &amp; RTO</strong>: Automatic recovery from TaskManager failures with a target RTO &lt; 5 minutes, and typical illustrative recovery taking approximately 30–120 seconds depending on state size, container startup, and replay</li>
            <li><strong>Stateful at Scale</strong>: Terabyte-scale keyed state per job backed by RocksDB</li>
            <li><strong>Elastic Scaling</strong>: Dynamic scale up and scale down without losing state via reactive mode</li>
            <li><strong>Backpressure Handling</strong>: Credit-based flow control preventing buffer overflow and dropped data under slow consumers</li>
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
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the interview: clarify delivery guarantees upfront because at-least-once delivery is simpler, whereas end-to-end exactly-once fundamentally alters your checkpointing and sink design.</p>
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
            Start with cluster coordination, then processing semantics, then fault tolerance.
          </p>
          <section>
            <h3>JobManager: The Brain</h3>
            <p>The JobManager coordinates the entire cluster as a centralized coordinator for state and execution without bottlenecking the data path (conceptual internal coordinator architecture):</p>
            <CodeBlock language="text" code={jmDesc} />
          </section>

          <section>
            <h3>TaskManager: The Muscle</h3>
            <p>TaskManagers execute the data pipeline directly where each worker process hosts operator subtasks alongside local RocksDB state.</p>
            <CodeBlock language="text" code={tmDesc} />
          </section>

          <section>
            <h3>Operator Chaining (Key Optimization)</h3>
            <p>Operator chaining eliminates network serialization between lightweight transformations, significantly reducing end-to-end processing latency.</p>
            <CodeBlock language="text" code={operatorChaining} />
          </section>

          <section>
            <h3>Windowing (The Heart of Stream Processing)</h3>
            <p>Windowing defines how continuous event streams group into discrete buckets, balancing exactness against memory consumption.</p>
            <CodeBlock language="text" code={windowing} />
          </section>

          <section>
            <h3>Event Time vs Processing Time vs Ingestion Time</h3>
            <p>Choosing between event time, ingestion time, and processing time determines determinism during replays and shapes the required watermark strategy.</p>
            <CodeBlock language="text" code={eventTimeVsProcessing} />
          </section>

          <section>
            <h3>Watermarks & Late Data (The Hardest Concept)</h3>
            <p>Watermarks track progress in event time, allowing streaming operators to close windows deterministically despite network delays and out-of-order arrivals.</p>
            <CodeBlock language="text" code={watermarks} />
          </section>

          <section>
            <h3>State Management (What Makes Flink Special)</h3>
            <p>State management allows operators to accumulate context across events, backing high-scale aggregations with RocksDB and off-heap memory.</p>
            <CodeBlock language="text" code={stateManagement} />
          </section>

          <section>
            <h3>Checkpointing: Exactly-Once State Consistency (Deep Dive)</h3>
            <p>Checkpointing adapts the Chandy-Lamport distributed snapshot algorithm through stream barrier alignment to guarantee consistent internal state recovery without stopping processing.</p>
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
            <p>Local directory hierarchy and conceptual binary key layout used by RocksDB to store keyed state on NVMe storage (illustrative internal architecture):</p>
            <CodeBlock language="text" code={rocksdbStructure} />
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
            <CodeBlock language="text" code={recoveryFlow} />
          </section>
          <section>
            <h3>Exactly-Once Sinks (The Last Mile)</h3>
            <p>Protocols required across downstream datastores to ensure end-to-end exactly-once semantics:</p>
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
          <p>Complex event processing patterns, side outputs, and dynamic scaling are senior follow-ups.</p>
          <section>
            <h3>Flink vs Spark Structured Streaming vs Kafka Streams</h3>
            <p>Detailed comparison of processing paradigms, state capacity, and runtime cluster overhead across popular engines:</p>
            <ContentTable
              headers={["Aspect", "Flink", "Spark Structured Streaming", "Kafka Streams"]}
              rows={[
                { aspect: "Processing model", flink: "True streaming (event-at-a-time)", spark: "Micro-batch (100ms+ intervals)", kafka: "True streaming (event-at-a-time)" },
                { aspect: "Latency", flink: "True streaming execution suitable for millisecond-scale workloads (chaining and commit dependent)", spark: "Micro-batch latency dependent on trigger/batch interval (sub-second to seconds)", kafka: "Embedded event-at-a-time processing capable of low-latency delivery (poll and batch dependent)" },
                { aspect: "State management", flink: "RocksDB (TB-scale, incremental checkpoints)", spark: "State store (limited)", kafka: "RocksDB (embedded)" },
                { aspect: "Exactly-once", flink: "State consistency via checkpoints, while end-to-end guarantees depend on sink semantics", spark: "Depends on source, checkpointing, query, and sink semantics", kafka: "Via Kafka transactions when EOS is configured" },
                { aspect: "Windowing", flink: "Rich (tumbling, sliding, session, custom)", spark: "Tumbling, sliding (limited session)", kafka: "Tumbling, sliding, session" },
                { aspect: "Event time", flink: "First-class (watermarks, late data)", spark: "Supported (watermarks)", kafka: "Timestamp/stream-time based (no watermarks)" },
                { aspect: "Deployment", flink: "Standalone, YARN, K8s", spark: "Spark cluster (YARN, K8s)", kafka: "Embedded in app (no cluster)" },
                { aspect: "SQL support", flink: "Flink SQL (full SQL)", spark: "Spark SQL (mature)", kafka: "KSQL / ksqlDB" },
                { aspect: "Best for", flink: "Complex event processing, large state", spark: "Batch + stream unification", kafka: "Simple stream processing inside services" },
                { aspect: "Cluster overhead", flink: "Full cluster (JMs + TMs)", spark: "Full Spark cluster", kafka: "None (library)" },
              ]}
            />
          </section>

          <section>
            <h3>Backpressure: Credit-Based Flow Control</h3>
            <p>Credit-based buffer allocation preventing memory exhaustion during throughput spikes:</p>
            <CodeBlock language="text" code={backpressure} />
          </section>

          <section>
            <h3>Rescaling (Changing Parallelism Without Data Loss)</h3>
            <p>Redistributing key groups across an expanded or contracted TaskManager fleet:</p>
            <CodeBlock language="text" code={rescaling} />
          </section>

          <section>
            <h3>Production Monitoring</h3>
            <p>Critical operational indicators and alert thresholds for cluster health:</p>
            <CodeBlock language="yaml" code={monitoringMetrics} />
          </section>

          <section>
            <h3>Common Anti-Patterns</h3>
            <p>Frequent architectural mistakes encountered in production stream processing deployments:</p>
            <CodeBlock language="text" code={antiPatterns} />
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
              <li>Cover state store sizing with RocksDB and changelog topics for fault-tolerant keyed state.</li>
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
                  "Spark Structured Streaming": "In-memory + checkpoints (less suited for huge state)"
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
            <p>Architectural breakdown of time-windowing models, memory footprints, and late-arrival handling rules:</p>
            <CodeBlock language="text" code={windowTypes} />
          </section>

          <section>
            <h3>Exactly-Once in Stream Processing: Cost vs. Necessity</h3>
            <p>Performance overhead, failure recovery guarantees, and business justification across processing semantics:</p>
            <CodeBlock language="text" code={exactlyOnceCost} />
          </section>
        </div>
      ),
    },
  ],
};
