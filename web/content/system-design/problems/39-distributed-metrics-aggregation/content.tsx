import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FormulaList } from "@/content/components";

const capacityRows = [
  { metric: "Hosts reporting", calculation: "Given workload assumption", value: "500K" },
  { metric: "Series per host", calculation: "Given. These are stored series after agent pre-aggregation, so a gauge's min, max, average and count, or one histogram bucket, each count as one series", value: "200" },
  { metric: "Total active time series", calculation: "500K hosts x 200 series per host", value: "100M" },
  { metric: "Raw samples / sec at the agents", calculation: "100M series x 1 sample per second of local collection", value: "100M" },
  { metric: "Data points / sec after pre-aggregation", calculation: "100M active series ÷ 10-second reporting interval (10 raw samples fold into one point)", value: "10M" },
  { metric: "Logical data point size", calculation: "8-byte timestamp + 8-byte value, excluding labels and encoding overhead", value: "16 bytes" },
  { metric: "Logical ingestion throughput", calculation: "10M x 16 bytes", value: "160 MB/s" },
  { metric: "Logical raw payload / day", calculation: "160 MB/s x 86,400 ≈ 13.8 TB", value: "13.8 TB" },
  { metric: "Compressed ingest rate", calculation: "10M points/sec x ~1.5 bytes per compressed sample (Gorilla-style encoding)", value: "~15 MB/s, about 900 MB per minute" },
  { metric: "Compressed payload across retention tiers", calculation: "39 TB raw + 39 TB at 1 minute + 2.6 TB at 1 hour + 0.27 TB at 1 day, one value per point", value: "~81 TB" },
  { metric: "Stored payload with multi-aggregate rollups", calculation: "Rollup points keep 4 values (average, min, max, count): 39 TB raw + 4 x (39 + 2.6 + 0.27) TB ≈ 206 TB", value: "~206 TB" },
  { metric: "Object store budget", calculation: "206 TB + ~25% for label indexes and block metadata ≈ 257 TB, then 2x headroom for compaction and growth. Blocks are stored once because S3 already replicates them", value: "~500 TB" },
  { metric: "In-memory series and ingesters", calculation: "100M series x replication factor 3 = 300M in-memory series, at about 1.5M series per ingester", value: "~200 ingesters" },
];

const ftRows = [
  {
    concern: "Ingestion spike",
    solution: "When ingesters or storage cannot keep up, distributors divert writes to a regional Kafka buffer sized to hold the full 10M points per second for up to 6 hours, while autoscaling adds ingesters. Consumers drain the backlog newest first so dashboards recover before history does.",
  },
  {
    concern: "TSDB node failure",
    solution: "Each series is written to 3 ingesters and a write succeeds once 2 of them accept it, so one ingester can fail without losing samples or blocking writes. Finalized 2-hour blocks persist in object storage. Mimir's newer ingest-storage mode instead makes Kafka the durable write path and lets ingesters catch up asynchronously, which is the same trade this design makes only during bursts.",
  },
  {
    concern: "Data loss",
    solution: "Samples admitted to the ingester path are appended sequentially to an on-disk write ahead log before the configured durability acknowledgment. Process restarts can then reconstruct in memory state, while replica or quorum protection covers host and local disk failure.",
  },
  {
    concern: "High cardinality",
    solution: "Admission control enforces three limits. A tenant may hold 1M active series in this design (Mimir's own default is lower at 150,000 and operators raise it per tenant, and 1M series is also 100K samples per second at a 10-second interval), one metric name may have at most 100,000 series, and a series may carry at most 30 labels. New series beyond a limit are dropped and counted, while existing series keep flowing.",
  },
  {
    concern: "Query overload",
    solution: "The query frontend splits long range queries by day, caches results per split, limits concurrency per tenant, and applies a 30-second timeout. It also picks the coarsest rollup tier that satisfies the query step, so a 90-day panel never touches raw data.",
  },
  {
    concern: "Clock skew",
    solution: "The distributor rejects samples too far ahead of server time (a configurable grace period, 10 minutes by default in Mimir) and samples older than the series head unless an out-of-order window is enabled. A retried batch carries the same series and timestamp, so the ingester accepts it as an identical duplicate instead of storing it twice.",
  },
];

const tsdbComparisonRows = [
  { feature: "Scalability", prom: "Single node", vm: "Single node or clustered", influx: "Clustered or managed, edition dependent", mimir: "Horizontally scalable" },
  { feature: "Ingestion", prom: "Pull, plus a remote write receiver", vm: "Push and pull", influx: "Push", mimir: "Push (remote write)" },
  { feature: "Built-in downsampling", prom: "No", vm: "Enterprise edition only", influx: "Through tasks you write", mimir: "No, so this design adds a rollup builder" },
  { feature: "Storage", prom: "Local disk", vm: "Local and S3", influx: "Local or object storage, edition dependent", mimir: "Object store (S3)" },
  { feature: "Query language", prom: "PromQL", vm: "MetricsQL", influx: "InfluxQL / Flux", mimir: "PromQL" },
];

const pushPullComparisonRows = [
  {
    model: "Pull (Prometheus)",
    how: "Central server scrapes discovered targets on a configured interval",
    pros: "Server controls collection pace and discovers targets through service discovery",
    cons: "May require sharding, federation, or multiple Prometheus servers to scale across very large fleets",
  },
  {
    model: "Push (StatsD / OpenTelemetry) ⭐",
    how: "Agents push batched metrics to an ingestion gateway",
    pros: "Scales across millions of ephemeral containers without service discovery overhead",
    cons: "Requires gateway load balancing to absorb traffic spikes, and agents must maintain gateway routing",
  },
];

const domainTypesCode = `// Core multidimensional time series domain interfaces
export interface MetricLabel {
  name: string;
  value: string;
}

export interface MetricSample {
  timestamp: number; // Unix epoch timestamp in milliseconds for remote write payloads
  value: number;     // Floating-point telemetry measurement
}

export interface HistogramBucket {
  upperBound: number;
  count: number;
}

export interface HistogramSample {
  timestamp: number;
  count: number;
  sum: number;
  buckets: HistogramBucket[];
}

export interface TimeSeries {
  labels: MetricLabel[];
  samples?: MetricSample[];
  histograms?: HistogramSample[];
}

export interface WriteMetricsRequest {
  series: TimeSeries[];
}

export interface AuthenticatedRequestContext {
  tenantId: string;
}

export interface InstantQueryRequest {
  query: string; // e.g., avg(cpu_usage{region="us-east"})
  time?: number; // Unix evaluation timestamp in seconds
}

export interface RangeQueryRequest {
  query: string; // e.g., rate(http_requests_total[5m])
  start: number; // Range start timestamp in seconds
  end: number;   // Range end timestamp in seconds
  step: number;  // Query resolution interval in seconds
}`;

const writeApi = `POST /api/v1/write HTTP/1.1
Host: metrics-gateway.internal:9090
Authorization: Bearer <tenant_api_token>
Content-Type: application/x-protobuf
Content-Encoding: snappy
X-Prometheus-Remote-Write-Version: 0.1.0
User-Agent: metrics-gateway/1.0

// Logical representation. The real request body is Snappy-compressed Protobuf.
TimeSeries {
  labels: [
    { name: "__name__", value: "cpu_usage" },
    { name: "host", value: "h1" },
    { name: "region", value: "us-east" },
    { name: "env", value: "prod" }
  ],
  samples: [
    { timestamp: 1710320000000, value: 85.2 }
  ]
}`;

const queryApi = `GET /api/v1/query?query=avg(cpu_usage{region="us-east"})&time=1710320000 HTTP/1.1
Host: query-gateway.internal:9090
Authorization: Bearer <tenant_api_token>

GET /api/v1/query_range?query=rate(http_requests_total[5m])&start=1710316400&end=1710320000&step=60 HTTP/1.1
Host: query-gateway.internal:9090
Authorization: Bearer <tenant_api_token>`;

const kafkaEventDesign = `topic: metrics-samples
purpose: Regional buffer used only when ingesters or storage cannot keep up
sizing: ~40 bytes per sample on the wire after batching and Snappy (an assumption, labels dominate), so 10M samples/sec is ~400 MB/s, ~1.6 MB/s per partition over 256 partitions, ~8.6 TB for 6 hours, ~26 TB with replication factor 3
partitions: 256
partition_key: hash(tenant_id + metric_name + sorted_labels)
routing_behavior: Maps each tenant-scoped time series consistently to the same ingester shard
retention_hours: 6 # holds the full steady-state rate for 6 hours
retention_policy: Transient spike buffer only (durable blocks persist in S3)
replication:
  factor: 3
  min_insync_replicas: 2
  acks: all

producer:
  source: Distributor, after it has authenticated the tenant and applied rate and cardinality limits
  schema:
    tenant_id: string
    metric_name: string
    labels: map[string]string
    value: float64
    timestamp: int64
    type: counter | gauge | histogram

consumer_groups:
  - name: ingester-writers
    responsibility: Consume buffered samples, newest first, and forward them to the ingesters
  - name: cardinality-monitor
    responsibility: Detect sudden label explosion from ingestion admission telemetry and trigger automated operator alerts

background_jobs:
  - name: rollup-builder
    responsibility: Build 1-minute, 1-hour and 1-day rollup blocks from finalized 2-hour blocks in object storage (Mimir does not downsample, so this is our own job)

pipeline_topology:
  steady_state: Agent to Distributor to Ingester to object storage blocks, bypassing Kafka when ingesters are healthy
  burst_path: Distributor to Kafka when ingester write queues saturate, then Kafka consumers forward samples to ingesters
  burst_ack: A burst-path write is acknowledged after Kafka confirms the configured replication level, while ingester persistence follows asynchronously
  burst_absorption: Kafka holds 6 hours at the normal rate, or a short spike above it for as long as the partitions have disk and consumers can drain it
  dead_letter_queue: metrics-samples-dlq (poison messages and non-retriable failures)
  lag_alert: alert when consumer lag exceeds 30 seconds, which breaches the 15 second ingestion lag target`;

export const content: ProblemContent = {
  slug: "39-distributed-metrics-aggregation",
  quickCard: {
    kind: "hld",
    archetype: "A cardinality-bound time series ingest where edge pre-aggregation, series quotas and mergeable histograms matter more than raw write speed.",
    decisions: [
      { choice: "Push from host agents every 10 seconds", why: "Ephemeral pods lack stable addresses for scrape discovery. Agents buffer in memory and accept minor drops over stalling the app." },
      { choice: "Type-aware pre-aggregation at the agent", why: "Ten 1-second samples fold into one point, so 100M raw samples per second become 10M. Counters emit rate, gauges min, max, average and count." },
      { choice: "Kafka only as a burst buffer", why: "Steady state goes distributor to ingester to object storage. Kafka holds about 6 hours of the normal rate when ingesters fall behind." },
      { choice: "Ingester WAL on local NVMe with 2-hour blocks flushed to S3", why: "Each series lives on 3 ingesters and a write needs 2 acknowledgments, so one lost ingester neither loses samples nor blocks writes." },
      { choice: "Mergeable histogram buckets for percentiles", why: "Averaging per-host p99 values is invalid, while bucket counts sum across hosts. T-Digest or DDSketch handle flexible quantiles." },
    ],
    numbers: [
      { label: "total active time series", value: "100M" },
      { label: "data points per second", value: "10M" },
      { label: "logical ingestion throughput", value: "160 MB/s" },
      { label: "dashboard query latency target", value: "< 500 ms p99" },
    ],
    failures: [
      { what: "A release attaches `user_id` as a label", fix: "Per-metric caps of 100,000 series and a label allowlist drop the new series. Roll back and remove the unbounded label." },
      { what: "Rollup compaction stalls", fix: "A 30-day panel falls back to raw blocks and reads 6x or more points. Backfill the rollups and route to the newest healthy tier." },
      { what: "Kafka consumer lag grows during storage degradation", fix: "Scale consumers, shed low priority debug metrics, and drain fresh data ahead of the stale backlog." },
    ],
    followUps: [
      "Which rollup tier serves a 90-day dashboard, and why never raw?",
      "How do you stop one noisy tenant from starving the others?",
      "Why does a client-side summary fail for fleet-wide p99?",
    ],
  },
  category: "observability-devops",
  difficulty: "medium",
  companies: ["Datadog", "Uber", "Netflix", "Google"],
    relatedConcepts: ["20-stream-processing-basics", "33-time-series-and-metrics-storage", "29-observability-and-distributed-tracing", "01-back-of-the-envelope-estimation"],
  seniorDepth: {
    slug: "39-distributed-metrics-aggregation",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Agents push 10-second pre-aggregated points through distributors into replicated ingesters that write 2-hour blocks to object storage, with Kafka as a burst buffer. Cover why push suits ephemeral pods, the 100M series to 10M points per second math, and the per-tenant series limits that stop cardinality explosions.",
      arch50: "Add the rollup tiers at 1 minute, 1 hour and 1 day with query routing by step, histogram buckets for fleet-wide percentiles, the ingester write quorum with WAL replay, and the query frontend that keeps dashboards under 500 ms p99.",
      arch75: "Go to staff depth with ingester memory sizing (about 200 ingesters for 100M series at replication factor 3), noisy tenant isolation with shuffle sharding, Kafka burst sizing at about 400 MB/s, T-Digest against DDSketch against fixed buckets, and what breaks first at 10x.",
    },
    preamble: {
      prompt: "Design a metrics platform like Datadog or Grafana Mimir. 500K hosts each report about 200 series every 10 seconds, so 100M active series produce 10M points per second. Dashboards must answer in under 500 ms p99, alerts must see data within 15 seconds, and history is kept as rollups for up to 5 years.",
      clarifyingQuestions: [
        {
          question: "Is the series count 100M with 10M points per second after agent pre-aggregation, or before it?",
          why: "Before pre-aggregation the cluster would see 100M raw samples per second. The answer decides whether the agent must fold 10 one-second samples into one 10-second point, and it sizes distributors, ingesters and Kafka by a factor of 10.",
        },
        {
          question: "Do we run the agents ourselves, and can we pull from the hosts?",
          why: "With ephemeral Kubernetes pods that have no stable address, pull needs service discovery for 500K targets, so push from an agent we own is the safer default. If a team only exposes a Prometheus endpoint, we add a scraper in front of the same distributors.",
        },
        {
          question: "Which percentile questions must be answerable, and how exact must they be?",
          why: "Fleet-wide p99 cannot come from averaging per-host p99 values. If the answer must be exact to a bucket boundary we use histogram buckets, and if arbitrary quantiles are needed we need a mergeable sketch such as T-Digest or DDSketch.",
        },
        {
          question: "Who may create series, and what happens to a team that creates too many?",
          why: "One unbounded label such as user_id can create millions of series and exhaust ingester memory for everyone. We need per-tenant and per-metric quotas that drop new series without dropping existing ones.",
        },
        {
          question: "How long must raw data last, and at what resolution can older data be served?",
          why: "Raw 10-second data for 30 days, 1-minute for 6 months, 1-hour for 2 years and 1-day for 5 years drives the 206 TB stored payload and the rollup builder, and it lets queries pick a cheap tier.",
        },
      ],
      inScope: [
        "Agent push with local pre-aggregation by metric type",
        "Distributors, replicated ingesters, WAL and 2-hour blocks in object storage",
        "Per-tenant and per-metric series quotas, plus noisy tenant isolation",
        "Rollup tiers and query routing by step",
        "Fleet-wide percentiles with mergeable histograms and sketches",
        "Kafka as a burst buffer and the alert evaluation path",
      ],
      outOfScope: [
        "Application instrumentation SDK design",
        "Distributed tracing storage, which is covered in Distributed Tracing",
        "On-call paging and escalation policy, which is covered in On-Call Escalation System",
        "Dashboard rendering and the front end of Real-Time Dashboard",
      ],
      assumptions: [
        "500K hosts, 200 stored series per host, and a 10-second reporting interval, which gives 100M series and 10M points per second",
        "About 1.5 bytes per compressed sample, so about 15 MB/s of compressed ingest, and about 40 bytes per sample on the Kafka wire",
        "Raw data for 30 days, 1-minute rollups for 6 months, 1-hour rollups for 2 years and 1-day rollups for 5 years, with 4 stored values per rollup point",
        "Tenant limits set by this design (not Mimir's lower defaults) of 1M active series, 100K samples per second and 100,000 series per metric name, with 100M series spread over roughly 100 tenants",
        "99.99% ingestion availability, ingestion lag under 15 seconds p99, and dashboard queries under 500 ms p99",
      ],
    },
    probes: [
      {
        question: "Why push from agents instead of scraping 500K hosts, and what does the wire format look like?",
        answer: "Kubernetes pods are short lived and have no stable address, so a scraper would need discovery and per-target state for 500K endpoints, and short jobs may finish between two scrapes. An agent on each host collects locally and pushes one batch every 10 seconds over UDP or TCP, for example the DogStatsD line cpu.usage:75|g|#host=h1,region=us-east. The collector validates labels and forwards the batch to a distributor as Prometheus remote write. The cost is that the server no longer controls the pace, so the distributors need per-tenant rate limits and a Kafka buffer, and we detect a dead host by missing heartbeats instead of a failed scrape. If the collector is unreachable the agent keeps a bounded in-memory buffer and drops the oldest points rather than blocking the application.",
        level: "senior",
      },
      {
        question: "Why pre-aggregate at the agent, and what does each metric type emit?",
        answer: "Each host collects 200 series once per second, which would be 100M raw samples per second fleet wide. The agent folds 10 one-second samples into one point per series every 10 seconds, so the cluster sees 10M points per second, a 10x reduction in network, distributor CPU and storage. The fold must follow the type. Counters emit a rate or increase, because averaging a cumulative counter is meaningless. Gauges emit min, max, average and count as separate series, because an average alone hides a 1-second CPU spike. Histograms emit per-bucket counts plus sum and count, which add across hosts. The trade-off is that nothing finer than 10 seconds can ever be queried, which is acceptable for dashboards and alerts that evaluate over minutes.",
        level: "senior",
      },
      {
        question: "How many ingesters and how much storage does this need?",
        answer: "Memory dominates. Each of 100M series lives on 3 ingesters, so 300M series sit in memory, and at the planning figure of about 1.5M series per ingester that is about 200 ingesters. Grafana's guidance of roughly 8 GB of memory per million in-memory series means about 2.5 TB of RAM before headroom, and the documented advice is to keep 50% spare for peaks. Storage is cheap by comparison. 10M points per second at 1.5 bytes is about 15 MB/s, which is about 39 TB for 30 days raw. The 1-minute, 1-hour and 1-day tiers add about 42 TB of points, and keeping 4 values per rollup point makes the stored payload about 206 TB. Label indexes add about 25% and 2x headroom gives the roughly 500 TB budget, with no extra replication because S3 already replicates blocks.",
        level: "senior",
      },
      {
        question: "How do rollups work, and which tier serves a 90-day dashboard?",
        answer: "A rollup builder reads finalized 2-hour blocks from object storage and writes 1-minute, 1-hour and 1-day blocks using type-aware functions. Gauges keep average, min, max and count, counters keep the increase, and histograms keep summed bucket counts. Mimir does not downsample, so this job is ours, in the way Thanos's compactor builds 5-minute and 1-hour blocks. The query frontend picks the coarsest tier whose resolution is not coarser than the query step. A 90-day panel over about 1,000 pixels has a step of about 2 hours, so it reads the 1-hour tier, which is 2,160 points per series, against 777,600 raw points, and raw data is gone after 30 days anyway. If the builder stalls, the newest hours are missing from the coarse tier, so the query falls back to the finer tier for that gap and the alert fires on builder lag.",
        level: "senior",
      },
      {
        question: "A release adds user_id as a label. What happens, and how is the cluster protected?",
        answer: "Every new user creates a new series, and each active series costs about 8 KB of ingester memory, so a million new series add about 8 GB on each of the 3 replicas, or 24 GB in total. The distributor therefore enforces limits before data reaches an ingester. Each tenant may hold 1M active series, each metric name may have 100,000 series, and a series may carry at most 30 labels. When a limit is hit, new label combinations are dropped and counted in a dropped_series metric, while existing series keep ingesting, so the dashboards of well behaved teams keep working. An allowlist of label names per metric and a CI linter reject user_id before it ships. The failure mode is the owning team losing the data for the new series, and that is why the dropped counter pages the owner within minutes.",
        level: "senior",
      },
      {
        question: "An ingester dies. What data is lost and how long until it is healthy?",
        answer: "Nothing acknowledged is lost. Each series is written to 3 ingesters and the write succeeds when 2 acknowledge, so reads and writes continue on the other replicas. Each ingester also appends to a WAL on local NVMe before acknowledging, so a restart on the same disk replays the WAL, and a full head of 2 hours of data can take minutes to replay, so we plan on that and not on seconds. If the disk is gone, the unflushed head still exists on the other two replicas, the replacement joins the ring empty and takes new writes, and queriers merge and deduplicate the replicas. Blocks already uploaded to S3 are untouched. The risk is losing a second replica of the same series before recovery, which is why replicas spread across zones, and why one zone loss still leaves a write quorum of 2.",
        level: "senior",
      },
      {
        question: "How do you compute a correct fleet-wide p99, and when is a sketch better than buckets?",
        answer: "Never average per-host p99 values. Percentiles are not linear, so one slow host out of 500K disappears in the mean. With histogram buckets every host reports counts per boundary such as le=0.1, 0.5 and 1.0, counts add exactly across hosts, and the engine finds the p99 bucket and interpolates inside it. Accuracy is limited by the bucket width, so boundaries must sit around the SLO threshold, and each classic histogram costs about 14 series for 12 buckets plus sum and count, so we reserve it for key latency metrics. When quantiles are arbitrary we merge sketches. T-Digest is most accurate near the tails such as p99 and p99.9 and its error depends on the compression setting, while DDSketch gives a configurable relative error such as 1% and merges losslessly. We do not build one sketch per series, because at 100M series the memory would exceed the budget, so sketches are built per aggregation group and window.",
        level: "staff",
      },
      {
        question: "How do you stop one noisy tenant from degrading the others?",
        answer: "Limits are enforced at three layers. Distributors apply per-tenant samples per second and series limits, which at a 1M series limit is 100K samples per second, and reject the excess with 429. Shuffle sharding gives each tenant a small subset of ingesters and queriers, so a tenant that sends poison or huge data can take down only its own subset and a different tenant is unlikely to share all of it. The query frontend gives each tenant its own queue and a concurrency cap, and it times out queries at 30 seconds, so one expensive regex query cannot occupy every querier. The trade-off is lower utilization, because a tenant cannot borrow the whole cluster, and large tenants need raised limits agreed in advance. We alert on a tenant using more than 80% of any limit so that the limit is raised before it starts dropping data.",
        level: "staff",
      },
      {
        question: "Storage degrades and ingesters fall behind. How does the Kafka buffer behave, and what is its limit?",
        answer: "Distributors notice ingester push errors and queue depth, and divert writes to Kafka, which acknowledges after the in-sync replicas confirm (replication factor 3, min.insync.replicas 2). At about 40 bytes per sample, 10M samples per second is about 400 MB/s, so 6 hours of retention is about 8.6 TB, and about 26 TB with replication, spread over 256 partitions at about 1.6 MB/s each. Consumers drain the newest data first, so dashboards and alerts recover within minutes while the older backlog catches up behind them. If the outage outlasts 6 hours, the oldest samples expire and are lost, which is the stated limit, and below that limit lag grows without loss. The lag alert fires at 30 seconds because that already breaches the 15 second ingestion target, and low priority debug metrics are shed first. We accept a duplicate write risk on retries because the TSDB drops identical samples.",
        level: "staff",
      },
      {
        question: "What breaks first at 10x, with 1B series and 100M points per second?",
        answer: "Ingester memory breaks first, not bytes per second. 1B series at replication factor 3 is 3B in-memory series, which is about 2,000 ingesters at 1.5M each, and the series index and compaction of 2-hour blocks grow with it. Kafka at 10x would need about 4 GB/s, which is more than a single regional cluster is sized for, so a burst buffer no longer holds a full 10x for 6 hours. The fixes are to shard the fleet into independent cells by tenant group so each cell stays near today's size, push more work to the agent (lower resolution for low value metrics, native histograms instead of 14 series per histogram), and tighten per-tenant series quotas. Cross-cell dashboards then use a global query layer over per-cell results, and we accept that fleet-wide queries become scatter-gather.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Agents with a single-node TSDB",
        description: "Host agents forward metrics to one collector that writes to a single Prometheus or VictoriaMetrics instance with no pre-aggregation. This handles on the order of 100K points per second and a few million series, enough for one product.",
        components: ["Host agents", "Single-node time series database", "Basic dashboards and alerts"],
        trigger: "The series index no longer fits in one node's memory, or tenants need isolation from each other.",
      },
      {
        phase: "Phase 2: Distributed ingest, object storage and a Kafka buffer",
        description: "Agents pre-aggregate to 10-second points and push to distributors, which write to replicated Mimir-style ingesters that flush 2-hour blocks to object storage. Kafka buffers writes when ingesters fall behind, a rollup builder creates the 1-minute, 1-hour and 1-day tiers, and the query frontend routes by step. Per-tenant series quotas are enforced at the distributors.",
        components: ["Agents with pre-aggregation", "Distributors", "Replicated ingesters", "Kafka burst buffer", "Rollup builder", "Query frontend", "Tenant quotas"],
        trigger: "Load reaches 10M points per second and 100M series with multiple tenants and 2-year retention.",
      },
      {
        phase: "Phase 3: Cells and global queries",
        description: "Independent cells, each near the Phase 2 size, serve groups of tenants with shuffle sharding inside each cell. A global query layer federates across cells and regions, native histograms or sketches replace most classic buckets, and recording rules pre-compute the expensive fleet-wide percentiles.",
        components: ["Tenant cells", "Global query federation", "Native histograms or sketches", "Recording rules", "External black-box health checks"],
        trigger: "Growth toward about 1B series would need roughly 2,000 ingesters in one cluster, and storage cost and global query latency stop scaling.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Ingestion availability",
          target: "99.99%",
          rationale: "Alerts are evaluated on this data, so an ingestion outage blinds teams during incidents. That budget allows about 4.3 minutes of downtime per month, and the Kafka buffer plus agent retries cover short gaps.",
        },
        {
          metric: "Ingestion lag",
          target: "< 15 sec p99",
          rationale: "It covers the 10-second agent window plus network, distributor and ingester write time. Consumer lag above 30 seconds means the buffer path is behind and pages the platform team.",
        },
        {
          metric: "Dashboard query latency",
          target: "< 500 ms p99",
          rationale: "Reached by splitting queries, caching splits and routing long ranges to rollup tiers that hold hundreds of times fewer points.",
        },
        {
          metric: "Dropped series rate",
          target: "< 0.1% of points",
          rationale: "Sustained drops mean a team is over its quota or has shipped an unbounded label, and the owning tenant is alerted.",
        },
        {
          metric: "Rollup builder lag",
          target: "1-minute tier less than 10 minutes behind the newest block",
          rationale: "If the builder stalls, long-range queries fall back to finer tiers and read many more points.",
        },
      ],
      incidents: [
        {
          scenario: "Cardinality explosion from a new release",
          detection: "Active series for one tenant jumps to several times its baseline, the dropped_series counter rises, and ingester memory climbs.",
          mitigation: "Quotas drop the new series. Roll back the release, remove the unbounded label, and raise the limit only after the label is fixed.",
        },
        {
          scenario: "Kafka consumer backlog during storage degradation",
          detection: "Consumer lag passes 30 seconds and broker disk usage grows toward the 6-hour retention.",
          mitigation: "Scale the consumers, shed low priority debug metrics, and drain fresh data ahead of the stale backlog.",
        },
        {
          scenario: "Rollup compaction stalls",
          detection: "Builder lag alert fires and 30-day queries slow down because they read raw 10-second blocks.",
          mitigation: "Run an emergency backfill from the 2-hour blocks, route affected windows to the newest healthy tier, and never serve beyond the 30-day raw boundary.",
        },
        {
          scenario: "An ingester zone is lost",
          detection: "Ingester push errors rise in one zone and write quorum latency increases.",
          mitigation: "The other two replicas of each series keep a quorum of 2. Autoscale replacements, replay WALs, and watch memory on the survivors, which carry the extra load.",
        },
      ],
      costDrivers: [
        "Ingester memory for 300M in-memory series, about 2.5 TB before the 50% headroom, which scales with active series and not with points per second.",
        "Object storage of about 500 TB, mostly the 4-value rollup tiers and the 30-day raw tier.",
        "Kafka brokers sized for about 26 TB at replication factor 3, which sit mostly idle in steady state.",
        "Cross-region transfer for federated queries and replication of the 10M points per second workload.",
      ],
      multiRegion: "Each region runs its own agents, distributors, ingesters and Kafka, and writes blocks to its own object store, so a regional outage loses only that region's fresh data. A global query layer federates across regions and merges results, while tenant limits and label policies replicate from one configuration store. Alert rules evaluate in the region that owns the data so an inter-region partition cannot blind them.",
    },
  },
  title: "Design a Distributed Metrics Aggregation System",
  order: 39,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Distributed metrics aggregation systems model all incoming operational telemetry as multidimensional time series. Client applications and infrastructure hosts emit counters, gauges, and histograms, which the aggregation platform ingests, groups by arbitrary label sets, downsamples across time windows, and exposes through analytical query interfaces for dashboards and alerting rules.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              In an interview, proactively highlight that unbounded labels such as user_id on every request will destabilize the time series database index before raw volume does.
            </p>
          </div>
          <ul>
            <li>
              <strong>Ingest metrics</strong>: Receive high frequency time series telemetry from hundreds of thousands of distributed hosts.
            </li>
            <li>
              <strong>Multi-dimensional aggregation</strong>: Aggregate metrics across arbitrary label dimensions using sum, average, min, max, and percentiles (p50, p95, and p99).
            </li>
            <li>
              <strong>Automated downsampling</strong>: Progressively compact historical metrics across rollup tiers, reducing raw 10-second data to 1-minute, 1-hour, and 1-day resolutions.
            </li>
            <li>
              <strong>Flexible range queries</strong>: Evaluate expressive analytical queries, such as average CPU utilization across region=us-east over the last 6 hours at 1-minute granularity.
            </li>
            <li>
              <strong>Alerting integration</strong>: Stream continuous metric updates into alerting engines to evaluate thresholds with sub-minute latency.
            </li>
            <li>
              <strong>Low-latency dashboarding</strong>: Deliver high-concurrency, sub second query responses for Grafana style visualization dashboards.
            </li>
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
          <p>
            At 100M active series, cardinality explosion is the primary threat to cluster stability, well ahead of raw write volume. Define a strict label budget before sizing storage, such as at most 30 labels per series, 100,000 series per metric name, 1M active series per tenant, and a ban on unbounded identifiers like user_id.
          </p>
          <ul>
            <li>
              <strong>High Throughput</strong>: Ingest and process 10M data points per second at steady load, and absorb a burst for up to 6 hours through the Kafka buffer.
            </li>
            <li>
              <strong>Low Query Latency</strong>: Deliver 99th percentile query latencies under 500 ms for standard operational dashboards.
            </li>
            <li>
              <strong>Tiered Long Term Retention</strong>: Preserve raw 10-second data for 30 days, 1-minute rollups for 6 months, 1-hour rollups for 2 years, and optional 1-day rollups for 5 years.
            </li>
            <li>
              <strong>System Scalability</strong>: Support 500,000 reporting hosts generating about 100M active time series, each reporting every 10 seconds.
            </li>
            <li>
              <strong>High Availability</strong>: Maintain 99.99% ingestion availability because telemetry outages directly blind alerting systems.
            </li>
            <li>
              <strong>Resilient Cardinality Control</strong>: Isolate and throttle runaway label combinations while preserving accepted operational telemetry.
            </li>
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
          <p>
            The active time series count dictates in-memory index sizing, so we calculate it first. Only then can we choose between federated Prometheus instances and a centralized storage cluster.
          </p>
          <CapacityTable rows={capacityRows} />
          <p>
            Three points in the table are worth saying out loud. First, the 10M points per second is after agent pre-aggregation, because the agents collect each series once per second and send one point per 10 seconds. Second, bytes per second is not what limits this system. The compressed ingest is only about 15 MB/s, while the 100M series, kept on 3 ingesters each, need about 200 ingesters and about 2.5 TB of RAM, so series count drives the cost. Third, each rollup point stores 4 values (average, min, max and count), so the rollup tiers cost more than their point counts suggest, and S3 already replicates blocks, so we do not multiply the object store budget by 3. For comparison with the general sizing method in <Link prefetch={false} href="/system-design/core-concepts/33-time-series-and-metrics-storage" className="content-internal-link">Time Series and Metrics Storage</Link>, 333K samples per second at about 2 bytes is only about 40 MB per minute, and this system has 30 times more samples per second, at about 900 MB per minute compressed.
          </p>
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
            Metrics flow from host agents or scrapers into ingestion distributors through the selected push or pull ingestion protocol. In the steady state, distributors route samples directly to clustered time series ingesters, whose active blocks are written to durable object storage. A regional Kafka buffer activates during storage backpressure or ingestion bursts. Edge pre aggregation and strict cardinality enforcement protect downstream storage engines from unconstrained index growth.
          </p>
          <p>
            Reading the diagram from the top, agents and scrapers send to stateless distributors. Each distributor authenticates the tenant, applies the rate and series limits, and hashes the tenant and sorted labels to pick 3 ingesters. Ingesters hold the active series in memory behind a WAL and seal a 2-hour block, which is uploaded to object storage. The rollup builder and compactor read those blocks and write the 1-minute, 1-hour and 1-day tiers back. The query frontend splits and caches queries, and queriers merge recent data from ingesters with historical data from the store gateway. Kafka sits beside the steady-state path and is used only when the ingesters fall behind.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              In an interview, distinguish this telemetry engine from a dashboard visualization product such as the{" "}
              <Link prefetch={false} href="/system-design/problems/40-realtime-dashboard-metrics" className="content-internal-link">
                Real-Time Dashboard
              </Link>
              , as this architecture focuses specifically on the underlying ingestion, indexing, and aggregation substrate.
            </p>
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
            <h3>Push vs Pull Ingestion</h3>
            <p>
              The aggregation engine coordinates edge collectors, ingestion distributors, time series storage partitions, and automated compaction workers. Each component manages a dedicated stage in the telemetry lifecycle.
            </p>
            <p>
              Telemetry architectures choose between pull based polling and push based publishing based on workload ephemerality, network topology, and discovery requirements:
            </p>
            <ContentTable
              headers={["Model", "How", "Pros", "Cons"]}
              rows={pushPullComparisonRows}
            />
          </section>
          <section>
            <h3>Specialized Time Series Storage Engines</h3>
            <p>
              Standard relational databases struggle under massive append volume and wide time-range aggregations. Specialized time series engines use append oriented write paths and compressed time series blocks. Prometheus style engines commonly use delta-of-delta timestamp encoding and XOR floating point compression, while exact storage internals vary by engine:
            </p>
            <p>At 10M inserts per second, PostgreSQL write-ahead logs and B-tree indexes can saturate disk I/O. A query for average CPU over six hours across 1,000 hosts can also require a large table scan.</p>
            <p>Specialized engines such as VictoriaMetrics, InfluxDB, Cortex, and Mimir address this workload in four ways:</p>
            <ul>
              <li>Append-oriented writes and compressed time-series blocks support high ingestion rates.</li>
              <li>Object-store TSDBs organize samples into time-bounded blocks. Exact block and chunk behavior depends on the engine.</li>
              <li>Delta-of-delta timestamps and XOR floating-point encoding reduce storage. The roughly 1.5 bytes per sample figure is an illustrative target, not a universal guarantee.</li>
              <li>Background compaction and downsampling move older data into cheaper retention tiers.</li>
            </ul>
          </section>
          <section>
            <h3>Tiered Downsampling Strategy</h3>
            <p>
              Recent telemetry demands fine grained resolution for active troubleshooting, whereas long term trend analysis requires only coarse aggregate statistics. Scheduled compaction jobs downsample historical data into progressive rollup tiers:
            </p>
            <ContentTable headers={["Resolution", "Retention", "Purpose"]} rows={[
              { Resolution: "Raw, 10 seconds", Retention: "30 days", Purpose: "Full detail for active debugging" },
              { Resolution: "1-minute rollups", Retention: "6 months", Purpose: "6x fewer points" },
              { Resolution: "1-hour rollups", Retention: "2 years", Purpose: "360x fewer points" },
              { Resolution: "1-day rollups", Retention: "5 years", Purpose: "8,640x fewer points" },
            ]} />
            <p>At 1.5 bytes per value and one value per point, the four tiers require about 81 TB before multi-aggregate rollups:</p>
            <FormulaList items={[
              { label: "Raw, 30 days", formula: String.raw`10\mathrm{M} \times 1.5\ \mathrm{bytes} \times 30\ \mathrm{days} \approx 39\ \mathrm{TB}` },
              { label: "1 minute, 6 months", formula: String.raw`(100\mathrm{M} / 60\mathrm{s}) \times 1.5\ \mathrm{bytes} \times 180\ \mathrm{days} \approx 39\ \mathrm{TB}` },
              { label: "1 hour, 2 years", formula: String.raw`(100\mathrm{M} / 3600\mathrm{s}) \times 1.5\ \mathrm{bytes} \times 730\ \mathrm{days} \approx 2.6\ \mathrm{TB}` },
              { label: "1 day, 5 years", formula: String.raw`(100\mathrm{M} / 86400\mathrm{s}) \times 1.5\ \mathrm{bytes} \times 1825\ \mathrm{days} \approx 0.27\ \mathrm{TB}` },
            ]} />
            <p>Rollup points retain average, minimum, maximum, and count, so the rollup tiers cost four times as much. The resulting budget is about 206 TB. Adding roughly 25% for indexes and metadata gives about 257 TB, and 2x compaction and growth headroom gives a working budget of about 500 TB.</p>
            <p>S3 already replicates blocks, so there is no additional 3x storage multiplier. Only the last two hours live on three ingesters. Retaining the same raw samples for five years would require about 2.4 PB compressed before labels, or about 25 PB at the 16-byte logical size.</p>
          </section>
          <section>
            <h3>Query Routing Across Rollup Tiers</h3>
            <p>
              The query frontend chooses a tier from the query step, not from the age of the data. It reads the coarsest tier whose resolution is no coarser than the step, and it only uses raw data when the window is covered by the 30-day raw retention. This keeps every panel near a thousand points per series regardless of how wide the time range is.
            </p>
            <ContentTable headers={["Resolution", "Retention", "Purpose"]} rows={[
              { Resolution: "Raw, 10 seconds", Retention: "30 days", Purpose: "Full detail for active debugging" },
              { Resolution: "1-minute rollups", Retention: "6 months", Purpose: "6x fewer points" },
              { Resolution: "1-hour rollups", Retention: "2 years", Purpose: "360x fewer points" },
              { Resolution: "1-day rollups", Retention: "5 years", Purpose: "8,640x fewer points" },
            ]} />
            <p>At 1.5 bytes per value and one value per point, the four tiers require about 81 TB before multi-aggregate rollups:</p>
            <FormulaList items={[
              { label: "Raw, 30 days", formula: String.raw`10\mathrm{M} \times 1.5\ \mathrm{bytes} \times 30\ \mathrm{days} \approx 39\ \mathrm{TB}` },
              { label: "1 minute, 6 months", formula: String.raw`(100\mathrm{M} / 60\mathrm{s}) \times 1.5\ \mathrm{bytes} \times 180\ \mathrm{days} \approx 39\ \mathrm{TB}` },
              { label: "1 hour, 2 years", formula: String.raw`(100\mathrm{M} / 3600\mathrm{s}) \times 1.5\ \mathrm{bytes} \times 730\ \mathrm{days} \approx 2.6\ \mathrm{TB}` },
              { label: "1 day, 5 years", formula: String.raw`(100\mathrm{M} / 86400\mathrm{s}) \times 1.5\ \mathrm{bytes} \times 1825\ \mathrm{days} \approx 0.27\ \mathrm{TB}` },
            ]} />
            <p>Rollup points retain average, minimum, maximum, and count, so the rollup tiers cost four times as much. The resulting budget is about 206 TB. Adding roughly 25% for indexes and metadata gives about 257 TB, and 2x compaction and growth headroom gives a working budget of about 500 TB.</p>
            <p>S3 already replicates blocks, so there is no additional 3x storage multiplier. Only the last two hours live on three ingesters. Retaining the same raw samples for five years would require about 2.4 PB compressed before labels, or about 25 PB at the 16-byte logical size.</p>
          </section>
          <section>
            <h3>Mitigating Cardinality Explosion</h3>
            <p>
              Cardinality explosion occurs when dynamic metadata values, such as customer identifiers or request IDs, are assigned to metric labels. Because every unique label combination generates an independent time series, runaway cardinality rapidly exhausts index memory and crashes ingestion workers:
            </p>
            <p>Each unique <code>request_id</code> creates a new time series. If every request ID is new, 10,000 requests per second can create 864M potential series per day. This can exhaust ingester memory, expand the index without bound, and time out queries.</p>
            <p>The platform limits that damage in four ways:</p>
            <ol>
              <li>Reject metrics that exceed 10,000 unique values for one label key.</li>
              <li>Drop or hash high-cardinality metadata before indexing.</li>
              <li>Cap active series at 1M per tenant and 100,000 per metric name so one metric cannot consume the tenant quota.</li>
              <li>Track the fastest-growing metrics and alert operators on unusual series creation.</li>
            </ol>
            <p>Each series costs about 8 KB of memory per replica, so 1M runaway series cost about 24 GB across 3 ingesters.</p>
          </section>
          <section>
            <h3>Kafka Buffer for Spike Absorption</h3>
            <p>
              The primary ingest path routes samples from hosts or scrapers through distributors to in memory ingesters and durable object storage blocks when storage is healthy. During sudden traffic surges or storage backpressure, a regional Kafka buffer absorbs burst volume and decouples ingestion workers from storage pressure:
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
            <h3>Domain Types and API Signatures</h3>
            <p>
              The aggregation platform exposes standardized endpoints for metric ingestion, instant metric evaluation, and historical range queries. The write endpoint carries tenant context in authentication metadata rather than treating a client-supplied tenant field as authoritative.
            </p>
            <p>
              The remote write and query protocols use structured domain types representing tenant scoped labeled series, scalar samples, and histogram samples. The TypeScript model is a clean domain representation rather than a byte-for-byte Protobuf schema. Tenant identity is supplied by authenticated request context rather than trusted from the metric payload:
            </p>
            <CodeBlock language="typescript" code={domainTypesCode} />
          </section>
          <section>
            <h3>Write Metrics (Prometheus Remote Write Compatible)</h3>
            <p>
              Host collectors and regional aggregators push compressed Snappy encoded Protobuf payloads containing tenant scoped time series and timestamped samples. Histogram data can be carried using the compatible histogram representation supported by the selected remote write version. The example below shows the logical request shape. Tenant identity comes from the authenticated request context, and the actual wire body is binary Protobuf:
            </p>
            <CodeBlock language="http" code={writeApi} />
          </section>
          <section>
            <h3>Time Series Query Endpoints</h3>
            <p>
              The query gateway evaluates instant queries against the latest evaluation timestamp and range queries across historical retention windows:
            </p>
            <CodeBlock language="http" code={queryApi} />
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
            <h3>Time Series Storage Layout</h3>
            <p>
              The storage subsystem organizes time series records into fixed duration compressed blocks and maintains an inverted postings index for multidimensional label querying.
            </p>
            <p>
              Each tenant scoped time series is identified by a deterministic hash of the tenant ID and canonically sorted label pairs and stored in a sequence of compressed two-hour logical blocks. Physical chunk sizes vary by storage engine. The hash is a routing identifier rather than a guaranteed unique primary key, so the index retains enough canonical label data to detect and resolve rare hash collisions:
            </p>
            <ContentTable headers={["Resolution", "Points in a 90-day window"]} rows={[
              { Resolution: "Raw, 10 seconds", "Points in a 90-day window": "90 x 8,640 = 777,600 points. Raw is retained for only 30 days." },
              { Resolution: "1 minute", "Points in a 90-day window": "90 x 1,440 = 129,600 points" },
              { Resolution: "1 hour", "Points in a 90-day window": "90 x 24 = 2,160 points" },
            ]} />
            <p>Panel step is approximately window divided by 1,000 pixels. The frontend selects the coarsest tier that is no coarser than that step:</p>
            <ContentTable headers={["Window", "Approximate step", "Selected tier"]} rows={[
              { Window: "1 hour", "Approximate step": "4 seconds", "Selected tier": "Raw, 10 seconds" },
              { Window: "6 hours", "Approximate step": "22 seconds", "Selected tier": "Raw, 10 seconds" },
              { Window: "30 days", "Approximate step": "43 minutes", "Selected tier": "1-minute rollups. One-hour data is coarser than the step." },
              { Window: "90 days", "Approximate step": "2 hours", "Selected tier": "1-hour rollups" },
            ]} />
            <p>If the selected tier is behind because its builder has not caught up, the query falls back to the next finer tier for the missing interval.</p>
          </section>
          <section>
            <h3>Inverted Postings Index for Label Filtering</h3>
            <p>
              An inverted postings index maps each label key-value pair to a sorted list of matching series IDs, allowing multidimensional queries to execute as efficient postings list intersections:
            </p>
            <ul>
              <li><code>region=us-east</code> maps to series IDs <code>0xABCD1234</code>, <code>0xDEF56789</code>, and <code>0x9876FEDC</code>.</li>
              <li><code>host=h1</code> maps to series IDs <code>0xABCD1234</code> and <code>0x11223344</code>.</li>
            </ul>
            <p>For <code>{`cpu_usage{region="us-east", host="h1"}`}</code>, the query intersects both postings lists and finds series ID <code>0xABCD1234</code>. It then retrieves chunks for the requested time range, decompresses the samples, and performs the aggregation.</p>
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
          <p>
            The metrics aggregation platform must maintain ingestion continuity and query accuracy across hardware failures, traffic spikes, and network partitions:
          </p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftRows}
          />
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
            <h3>Alerting and Recording Rules</h3>
            <p>
              Alert evaluation runs as a separate horizontally scalable service that periodically evaluates rules against recent ingester data and historical query results. Recording rules pre-compute expensive expressions such as fleet-wide error rates or p99 latency every minute, reducing repeated dashboard and alert query cost. Rule evaluation is sharded by tenant and rule identity, with leader election or deterministic ownership preventing duplicate evaluations. Alert state is persisted or checkpointed so evaluator restarts do not repeatedly fire the same alert, while an external notification component handles routing, silences, and escalation.
            </p>
          </section>
          <section>
            <h3>Percentile Calculation at Scale</h3>
            <p>
              Production observability architectures require specialized mechanisms for accurate percentile calculation, crash recovery, multi tenant isolation, and trace correlation.
            </p>
            <p>
              Calculating global percentiles across a distributed fleet requires mathematically mergeable data structures, because averaging per-node percentiles introduces severe mathematical error:
            </p>
            <p>Averaging per-node p99 values produces false percentiles and masks latency spikes. Use mergeable aggregation structures instead:</p>
            <ul>
              <li><strong>Histogram buckets</strong> sum counts across nodes using fixed latency boundaries such as <code>le=0.1</code>, <code>le=0.5</code>, and <code>le=1.0</code>.</li>
              <li><strong>T-Digest</strong> compresses a streaming distribution with bounded memory and is most accurate near tails such as p99 and p99.9. Error depends on its compression setting.</li>
              <li><strong>DDSketch</strong> merges across nodes and provides relative error guarantees for arbitrary percentiles within its configured accuracy and value range.</li>
            </ul>
            <p>A classic histogram with 12 buckets plus sum and count creates 14 series per histogram. Reserve it for key latency metrics or use native histograms where supported.</p>
          </section>
          <section>
            <h3>Write Ahead Log (WAL) for Ingester Crash Recovery</h3>
            <p>
              To provide crash recovery without turning every query into a disk operation, ingesters record admitted samples to an append-only write ahead log on local NVMe before the configured durability acknowledgment:
            </p>
            <ol>
              <li>The ingester appends the sample to its local disk WAL before sending the configured durability acknowledgment.</li>
              <li>The sample also updates the active in-memory chunk for real-time queries.</li>
              <li>Every two hours, completed chunks are sealed, compressed, and written to persistent S3 blocks.</li>
              <li>After a crash, the ingester replays its WAL head. A large head can take minutes, so the other two replicas continue serving reads and writes. A write is acknowledged after two of three replicas accept it, so losing one disk or host does not lose the acknowledged sample.</li>
            </ol>
          </section>
          <section>
            <h3>Multi Tenant Isolation and Rate Limiting</h3>
            <p>
              Multi-tenant observability clusters enforce strict ingestion quotas and query boundaries to prevent noisy tenants from degrading system health:
            </p>
            <ContentTable headers={["Limit", "Value"]} rows={[
              { Limit: "Maximum ingestion throughput", Value: "100,000 samples per second" },
              { Limit: "Maximum active series", Value: "1,000,000 unique series" },
              { Limit: "Maximum label keys per series", Value: "30 labels" },
              { Limit: "Maximum label value length", Value: "2,048 characters" },
            ]} />
            <p>Tenant-aware consistent hash sharding, dedicated query worker pools, and billing usage telemetry provide isolation between tenants.</p>
          </section>

          <section>
            <h3>Histogram vs Summary Semantics</h3>
            <p>
              Understanding the distinction between Prometheus style histograms and summaries is vital for designing reliable service level indicators. Histograms expose bucket counters that merge correctly across hosts, making them the standard choice for fleet-wide SLO percentiles. In contrast, client summaries pre-compute quantiles locally on each instance, making fleet aggregation statistically invalid. Modern platforms also attach exemplars containing distributed trace identifiers to histogram samples, allowing operators viewing the{" "}
              <Link prefetch={false} href="/system-design/problems/40-realtime-dashboard-metrics" className="content-internal-link">
                Real-Time Dashboard
              </Link>{" "}
              to jump directly from an anomalous latency bucket to the exact trace in{" "}
              <Link prefetch={false} href="/system-design/problems/33-distributed-tracing" className="content-internal-link">
                Distributed Tracing
              </Link>
              .
            </p>
          </section>

          <section>
            <h3>Related Problems and Core Concepts</h3>
            <p>
              Deepen your understanding of observability, high throughput streaming, and time series storage through these related architectural designs:
            </p>
            <ul>
              <li>
                <Link prefetch={false} href="/system-design/problems/40-realtime-dashboard-metrics" className="content-internal-link">
                  Real-Time Dashboard
                </Link>: High-performance visualization product consuming aggregated metrics for low latency dashboard querying and live alerting.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/33-distributed-tracing" className="content-internal-link">
                  Distributed Tracing
                </Link>: Correlates latency anomalies identified in metrics dashboards with end to end distributed span graphs across microservices.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/37-oncall-escalation-system" className="content-internal-link">
                  On-Call Escalation System
                </Link>: Routes actionable alert notifications triggered by metric threshold evaluations to on call engineering schedules.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/33-time-series-and-metrics-storage" className="content-internal-link">
                  Time Series and Metrics Storage
                </Link>: Deep dive into columnar block layouts, Gorilla delta-of-delta compression, and inverted index postings lists.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">
                  Stream Processing Basics
                </Link>: Windowing models, tumbling aggregations, and edge reduction patterns for massive telemetry pipelines.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/29-observability-and-distributed-tracing" className="content-internal-link">
                  Observability and Distributed Tracing
                </Link>: Comprehensive foundations spanning metric collection, distributed tracing propagation, and structured logging.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">
                  Back-of-the-Envelope Estimation
                </Link>: High-level capacity planning frameworks for quantifying network bandwidth, active series cardinality, and disk retention tiers.
              </li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <p>
              When presenting this design during an interview, structure your pacing across core requirements, storage mechanics, cardinality mitigation, and mergeable percentiles:
            </p>
            <ul>
              <li>
                <strong>25-minute interview pacing guide</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on core data structures and edge pre aggregation before diving into distributed storage details.</p>
                <ul className="minute-cut-list">
                  <li>Define the time series data model and establish strict cardinality limits (5 min)</li>
                  <li>Compare pull based scraping against push based agent ingestion (6 min)</li>
                  <li>Design ingester nodes with write ahead logging and object storage compaction (5 min)</li>
                  <li>Formulate cardinality admission controls and tenant quotas (5 min)</li>
                  <li>Explain mergeable histogram buckets and T-Digest percentile calculations (4 min)</li>
                </ul>
              </li>
              <li>Start with the foundational data model, establishing that every time series consists of a metric name, a label set, and a sequence of timestamped values. Highlight immediately that label cardinality is the primary scaling bottleneck.</li>
              <li>Compare pull based scraping used by Prometheus against push based agents like StatsD or OpenTelemetry, defending push for ephemeral container fleets and pull for centralized target discovery.</li>
              <li>Route admitted samples through ingester nodes equipped with local write ahead logs so process restarts can recover durably acknowledged samples. Replica or quorum protection covers host failure.</li>
              <li>Enforce strict per-tenant label quotas, capping labels at 30 keys per metric and rejecting unbounded identifiers like user IDs to prevent runaway index growth.</li>
              <li>Calculate global percentiles using fixed histogram buckets or streaming T-Digests because averaging per-node percentiles is mathematically invalid.</li>
              <li>Shard cluster state by tenant or metric name hash with isolated query worker pools so one noisy tenant cannot starve platform resources.</li>
              <li>Quantify ingestion math: 10M samples per second at 16 bytes yields 160 MB/s of logical scalar sample payload before labels and encoding overhead. Compression, aggregation, and retention tiering substantially reduce the long term footprint.</li>
              <li>Highlight the common pitfall of sizing for bytes per second, and show that ingester memory for 100M series at replication factor 3 (about 200 ingesters) is what actually drives the cluster.</li>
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
            <h3>Time Series Storage Engine Comparison</h3>
            <p>
              Architecting an enterprise metrics platform involves balancing write throughput against data freshness, local pull scraping against gateway push pipelines, and single node simplicity against horizontally scalable object backed clusters.
            </p>
            <p>
              Selecting a time series storage backend requires evaluating clustering support, ingestion protocols, long term storage mechanisms, and query dialect compatibility:
            </p>
            <ContentTable
              headers={["Feature", "Prometheus", "VictoriaMetrics", "InfluxDB", "Mimir ⭐"]}
              rows={tsdbComparisonRows}
            />
          </section>

          <section>
            <h3>Ingestion Paradigm: Pull Based Polling vs Push Based Streaming</h3>
            <p>
              The choice between pull based and push based ingestion fundamentally shapes network topology, agent resource footprints, and service discovery mechanisms:
            </p>
            <h4>Pull-based ingestion</h4>
            <p>A central Prometheus scraper periodically polls each target's HTTP <code>/metrics</code> endpoint.</p>
            <ul>
              <li>The server controls scrape timing and detects unreachable targets directly.</li>
              <li>Central scheduling makes unexpected client bursts less likely.</li>
              <li>Dynamic endpoints require service discovery such as Kubernetes or Consul.</li>
              <li>Short-lived jobs and serverless functions can terminate between scrapes.</li>
              <li>Large deployments need more complex federation.</li>
            </ul>
            <h4>Push-based ingestion</h4>
            <p>StatsD and OpenTelemetry agents batch measurements and send them asynchronously to an ingestion gateway.</p>
            <ul>
              <li>Ephemeral containers, mobile clients, and short-lived functions can send before they terminate.</li>
              <li>Agents can pre-aggregate frequent measurements at the edge, reducing network traffic.</li>
              <li>Clients behind private firewalls need only an outbound route.</li>
              <li>The gateway needs a buffer such as Kafka for traffic spikes.</li>
              <li>Failure detection requires heartbeat leases instead of scrape timeouts.</li>
            </ul>
          </section>

          <section>
            <h3>Percentile Evaluation: Histograms vs Summaries vs Streaming Sketches</h3>
            <p>
              Evaluating percentiles across distributed fleets involves significant trade-offs between mathematical precision, memory consumption, and query computational overhead:
            </p>
            <ContentTable headers={["Approach", "Strengths", "Limitations"]} rows={[
              { Approach: "Fixed histogram buckets", Strengths: "Counts merge across nodes and memory stays constant per series.", Limitations: "Bucket boundaries must be chosen in advance and cannot be changed retroactively without migration." },
              { Approach: "Client-side summaries", Strengths: "Accurate on a single host without bucket configuration.", Limitations: "Per-host quantiles cannot be merged into a valid fleet percentile." },
              { Approach: "Streaming sketches", Strengths: "T-Digest and DDSketch merge across nodes, support arbitrary percentiles, and use bounded memory.", Limitations: "Queries cost more CPU than adding buckets, and error depends on configuration." },
              { Approach: "HdrHistogram", Strengths: "Provides high resolution within a fixed latency range.", Limitations: "Less flexible than T-Digest when distributions or percentile ranges vary widely." },
            ]} />
          </section>

          <section>
            <h3>Storage Topology: Hierarchical Federation vs Object-Store TSDB</h3>
            <p>
              Scaling time series storage beyond a single machine requires selecting between hierarchical federated instances and centralized object-storage architectures:
            </p>
            <h4>Hierarchical federation</h4>
            <p>Regional Prometheus instances scrape local clusters and a global instance scrapes their rollups. Regions remain operationally independent, but cross-region queries traverse multiple tiers, rollups discard raw detail, and managing many server configurations adds operational work.</p>
            <h4>Object-store metrics architecture</h4>
            <p>Cortex and Mimir provide distributed ingestion and query paths backed by object storage. Thanos extends Prometheus with object-store retention and federated querying. Replication, Kafka usage, indexing, and read behavior depend on the selected engine and mode.</p>
            <ul>
              <li>Compute and storage scale independently for query and ingestion workers.</li>
              <li>S3 provides inexpensive long-term retention.</li>
              <li>Distributor, ingester, querier, and compactor services add operational complexity.</li>
              <li>Cold historical blocks have higher initial query latency until their indexes are cached.</li>
            </ul>
          </section>
        </div>
      ),
    },
  ],
};
