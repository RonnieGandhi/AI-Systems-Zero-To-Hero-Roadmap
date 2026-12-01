import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Hosts reporting", calculation: "Given workload assumption", value: "500K" },
  { metric: "Metrics per host", calculation: "Given workload assumption", value: "200" },
  { metric: "Total active time series", calculation: "500K hosts x 200 metrics/host, assuming each host metric forms one distinct series", value: "100M" },
  { metric: "Data points / sec", calculation: "100M active series ÷ 10-second reporting interval", value: "10M" },
  { metric: "Data point size", calculation: "8-byte timestamp + 8-byte value, excluding labels and encoding overhead", value: "16 bytes logical scalar sample" },
  { metric: "Ingestion throughput", calculation: "10M x 16 bytes = 160 MB/s", value: "160 MB/s" },
  { metric: "Logical raw payload / day", calculation: "160 MB/s x 86400 ≈ 13.8 TB", value: "13.8 TB before labels, encoding, and storage overhead" },
  { metric: "With downsampling", calculation: "≈81 TB compressed scalar payload + replication, indexes, metadata, block overhead, and headroom", value: "~500 TB production capacity budget" },
];

const ftRows = [
  {
    concern: "Ingestion spike",
    solution: "A regional Kafka cluster buffers sudden metric bursts while autoscaling groups provision additional ingestion workers.",
  },
  {
    concern: "TSDB node failure",
    solution: "In a quorum based ingester deployment, active state is replicated across 3 instances, while finalized historical blocks persist in durable object storage. Kafka based ingest-storage architectures can instead make Kafka the durable write path and let ingesters catch up asynchronously.",
  },
  {
    concern: "Data loss",
    solution: "Samples admitted to the ingester path are appended sequentially to an on-disk write ahead log before the configured durability acknowledgment. Process restarts can then reconstruct in memory state, while replica or quorum protection covers host and local disk failure.",
  },
  {
    concern: "High cardinality",
    solution: "Strict admission controllers enforce label quotas and reject any metric stream exceeding 100,000 unique active series per metric name.",
  },
  {
    concern: "Query overload",
    solution: "Query gateways enforce concurrency limits, apply a strict 30-second query timeout, and cache repeated dashboard queries.",
  },
  {
    concern: "Clock skew",
    solution: "The ingestion gateway accepts sample timestamps within a 5-minute window of server time, discards future-dated or severely lagged samples, and deduplicates retries using the tenant scoped series identity and sample timestamp.",
  },
];

const tsdbComparisonRows = [
  { feature: "Scalability", prom: "Single node", vm: "Clustered", influx: "Clustered or managed, edition dependent", mimir: "Horizontally scalable" },
  { feature: "Ingestion", prom: "Pull only", vm: "Push and pull", influx: "Push", mimir: "Push (remote write)" },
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
X-Tenant-ID: tenant_123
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
X-Tenant-ID: tenant_123

GET /api/v1/query_range?query=rate(http_requests_total[5m])&start=1710316400&end=1710320000&step=60 HTTP/1.1
Host: query-gateway.internal:9090
X-Tenant-ID: tenant_123`;

const kafkaEventDesign = `topic: metrics-samples
purpose: Regional buffer for ingestion spike absorption
partitions: 256
partition_key: hash(tenant_id + metric_name + sorted_labels)
routing_behavior: Maps each tenant-scoped time series consistently to the same ingester shard
retention_hours: 6
retention_policy: Transient spike buffer only (durable blocks persist in S3)
replication:
  factor: 3
  min_insync_replicas: 2
  acks: all

producer:
  source: Regional aggregator after validating tenant and label cardinality
  schema:
    tenant_id: string
    metric_name: string
    labels: map[string]string
    value: float64
    timestamp: int64
    type: counter | gauge | histogram

consumer_groups:
  - name: ingester-writers
    responsibility: Consume and forward burst-buffered samples to Cortex or Mimir ingesters
  - name: cardinality-monitor
    responsibility: Detect sudden label explosion from ingestion admission telemetry and trigger automated operator alerts

background_jobs:
  - name: rollup-builder
    responsibility: Build 1-minute and coarser rollups from finalized ingester blocks for long-term retention

pipeline_topology:
  steady_state: Agent or Scraper to Distributor to Ingester to durable object storage, bypassing Kafka when storage is healthy
  burst_path: Distributor to Kafka when storage write queues saturate, then Kafka consumers forward samples to ingesters
  burst_ack: A burst-path write is acknowledged after Kafka confirms the configured replication level, while ingester persistence follows asynchronously
  burst_absorption: Kafka buffers up to 10x the normal ingestion volume for the configured burst window
  dead_letter_queue: metrics-samples-dlq (poison messages and non-retriable failures)
  lag_alert: alert when consumer lag exceeds 30 seconds`;

const commonApiErrors = buildApiErrors(["search"], []);
export const content: ProblemContent = {
  slug: "39-distributed-metrics-aggregation",
  quickCard: {
    kind: "hld",
    archetype: "A cardinality-bound time series ingest where edge pre-aggregation, series quotas and mergeable histograms matter more than raw write speed.",
    decisions: [
      { choice: "Push from host agents every 10 seconds", why: "Ephemeral pods lack stable addresses for scrape discovery. Agents buffer in memory and accept minor drops over stalling the app." },
      { choice: "Type-aware pre-aggregation at the agent", why: "It cuts points about 10x. Counters emit rate or increase, gauges emit min, max, average and count, histograms keep bucket counts." },
      { choice: "Kafka only as a burst buffer", why: "Steady state goes distributor to ingester to object storage. Kafka absorbs spikes when storage write queues saturate." },
      { choice: "Ingester WAL on local NVMe with 2-hour blocks flushed to S3", why: "A replacement replays the WAL in about 30 seconds, and replicas cover host or disk loss." },
      { choice: "Mergeable histogram buckets for percentiles", why: "Averaging per-host p99 values is invalid, while bucket counts sum across hosts. T-Digest handles flexible quantiles." },
    ],
    numbers: [
      { label: "total active time series", value: "100M" },
      { label: "data points per second", value: "10M" },
      { label: "logical ingestion throughput", value: "160 MB/s" },
      { label: "dashboard query latency target", value: "< 500 ms p99" },
    ],
    failures: [
      { what: "A release attaches `user_id` as a label", fix: "Gateway caps of 100,000 active series per metric name and a label allowlist drop new series. Roll back and remove the unbounded label." },
      { what: "Downsampling compaction stalls", fix: "30-day queries fall back to raw tables at 30x latency. Run an emergency compaction backfill and route to the newest rollup tier." },
      { what: "Kafka consumer lag grows during storage degradation", fix: "Scale consumer workers, shed low priority debug metrics, and process fresh data ahead of the stale backlog." },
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
  apiErrorDomains: ["search"],
  relatedConcepts: ["20-stream-processing-basics", "33-time-series-and-metrics-storage", "29-observability-and-distributed-tracing", "01-back-of-the-envelope-estimation"],
  seniorDepth: {
    "slug": "39-distributed-metrics-aggregation",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Agents push metrics through ingestion gateways into a time series database, with Kafka introduced as a burst buffer. Cover the StatsD protocol, pre aggregation at the edge, rollup tiers from 10 seconds to 1 minute, 1 hour, and 1 day, and cardinality limits.",
      "arch50": "Add histogram and summary semantics for percentiles, background downsampling jobs, and an optimized query path for Grafana style dashboards.",
      "arch75": "Staff: Compare T-Digest against HdrHistogram for p99 percentiles at 10M points/sec, enforce series explosion boundaries, and preserve high availability ingestion during outages."
    },
    "preamble": {
      "prompt": "Design a distributed metrics aggregation system like Datadog or Prometheus at scale. Host agents collect CPU, latency, and custom counters, pre-aggregate locally, and push to a central store supporting rollups and percentile queries.",
      "clarifyingQuestions": [
        {
          "question": "What is the ingestion rate in metrics per second and the unique series count?",
          "why": "Handling 10M points per second with millions of active series directly determines cardinality enforcement rules and storage engine selection."
        },
        {
          "question": "Should the ingestion model use push (StatsD or OpenTelemetry) or pull (Prometheus scraping)?",
          "why": "Push models naturally accommodate short lived, auto-scaled containers, whereas pull models simplify agent complexity but require centralized service discovery."
        },
        {
          "question": "What are the required retention tiers and downsampling policies?",
          "why": "Retaining raw 10-second data for 30 days, 1-minute rollups for 6 months, 1-hour rollups for 2 years, and optional 1-day rollups for 5 years drives storage capacity and compaction job scheduling."
        },
        {
          "question": "What are the accuracy requirements for percentile calculations?",
          "why": "Calculating true global percentiles across distributed fleets requires mergeable histogram buckets or sketches, because averaging per-host percentiles is mathematically invalid."
        }
      ],
      "inScope": [
        "StatsD-style push model",
        "Pre-aggregation at host agents",
        "Rollup storage tiers",
        "Percentile computation",
        "Capacity estimation with shown math"
      ],
      "outOfScope": [
        "Application instrumentation SDK design",
        "Full distributed tracing system (covered in Distributed Tracing)",
        "On-call paging and escalation policy (covered in On-Call Escalation System)"
      ],
      "assumptions": [
        "10M post aggregation data points per second across 500K hosts",
        "StatsD push model from agents every 10 seconds in batches",
        "30-day raw data retention, 6-month 1-minute rollups, 2-year 1-hour rollups, and optional 5-year daily rollups",
        "Cardinality limit of 100K unique series per metric name"
      ]
    },
    "probes": [
      {
        "question": "How does the StatsD-style push model work?",
        "answer": "An agent running on each host continuously collects system and application metrics such as cpu.usage and http.latency. Every 10 seconds, the agent batches measurements and sends them over UDP or TCP to a local collector or regional aggregator using the format cpu.usage:75|g|#host=server-1,region=us-east. The protocol supports counters, gauges, and timers or histograms. The collector validates incoming labels, enforces cardinality caps, and publishes samples to the ingestion pipeline. Push works particularly well for ephemeral container workloads because dynamic Kubernetes pods may not maintain stable network addresses long enough for reliable scrape discovery. Agents buffer samples in local memory if the upstream collector becomes temporarily unreachable, intentionally accepting minor sample drops over backpressure collapse because dropping occasional telemetry is vastly preferable to stalling running applications.",
        "level": "senior"
      },
      {
        "question": "Why should metrics be pre aggregated at host agents?",
        "answer": "Without edge aggregation, 500,000 hosts reporting 100 metrics every second would generate 50M data points per second in this smaller illustrative example. Pre-aggregating those measurements locally into 10-second metric type aware summaries reduces that example to 5M summary points per second, a 10x reduction. The broader capacity model uses 200 metrics per host and a 10-second reporting interval, which produces the stated 10M post aggregation points per second. Gauges can emit minimum, maximum, average, and sample count. Counters should emit rate or increase summaries instead of averaging cumulative counter values. Histograms should preserve mergeable bucket counts, sum, and count. Agents also maintain local histogram buckets for latency percentiles. The trade-off is that sub 10 second detail is sacrificed while operational dashboards retain accurate aggregate behavior.",
        "level": "senior"
      },
      {
        "question": "How does rollup storage work in a multi-tier time series database?",
        "answer": "The time series database stores raw metrics at 10-second resolution for 30 days. Background compaction and downsampling aggregate older data into 1-minute, 1-hour, and 1-day tiers using metric type aware functions. Gauges retain average, minimum, maximum, and sample count, while counters use rate or increase semantics rather than treating cumulative counter values as ordinary gauges. Histogram data keeps mergeable bucket counts, sums, and counts for percentile queries. The query gateway routes the last 6 hours to raw data, the remainder of the first 30 days to 1-minute rollups, windows from 30 days to 2 years to 1-hour rollups, and older history to optional daily rollups. The raw tier remains available for detailed drill-down while the default dashboard path favors cheaper rollups for older windows. The detailed storage model targets approximately 485 TB, which is rounded to ~500 TB in the capacity estimate. Queries beyond 30 days never scan raw 10-second tables because that tier is retained for only 30 days.",
        "level": "senior"
      },
      {
        "question": "How do you compute accurate percentiles across distributed agents?",
        "answer": "A common operational flaw is attempting to calculate global p99 latency by averaging per-host p99 values, which is mathematically invalid for fleet-wide aggregation. Instead, host agents assign measurements to fixed histogram boundaries such as le=0.1, le=0.5, and le=1.0, or construct a mergeable histogram such as HdrHistogram. The central query engine merges histogram buckets or compatible sketches across nodes. For 10M points per second, a streaming T-Digest for each selected aggregation group and time window can provide approximately 1% error with bounded memory for an appropriately configured aggregation group, with actual error depending on compression settings and workload. It should not be instantiated independently for every active series unless that cardinality is explicitly budgeted. HdrHistogram is useful when a fixed latency range and high resolution histogram are appropriate, while T-Digest is convenient for mergeable quantiles across flexible distributions. Automated recording rules pre-compute p99 values every minute for critical service dashboards.",
        "level": "staff"
      },
      {
        "question": "How do you prevent cardinality explosion across dynamic metrics?",
        "answer": "Cardinality explosion is the most severe operational threat in metrics architectures, occurring when developers attach high cardinality values such as user_id or request_id to an http_requests metric and spawn millions of ephemeral series. The ingestion service protects cluster stability by enforcing an allowlist of approved label names per metric and tracking unique series with rotating Bloom or Cuckoo filters for recent admissions plus bounded active-series counters per tenant and metric. When a metric exceeds its active series quota, newly observed label combinations are dropped immediately. Operations teams establish alerts on the dropped_metrics counter to swiftly identify misconfigured deployments. Unbounded identifiers must never be indexed as time series labels, and configuration linters should reject high cardinality patterns during CI and CD checks.",
        "level": "staff"
      },
      {
        "question": "What architectural component breaks first during a 10x metric volume surge?",
        "answer": "During a 10x volume spike, Kafka consumer lag increases dramatically as downstream time series storage nodes struggle to flush data to disk, and the in memory series index experiences severe memory pressure from new label combinations. Resolving this requires enforcing strict series quotas at the ingestion gate, expanding Kafka partition counts to parallelize consumer processing, scaling storage shard capacity, and shedding low priority diagnostic metrics. Dropping non-essential telemetry during abnormal surges is vastly preferable to allowing the entire ingestion pipeline to fall permanently behind real time.",
        "level": "senior"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: StatsD Collector with Single-Node TSDB",
        "description": "Host agents forward metrics to a StatsD collector that writes directly to a single Prometheus or VictoriaMetrics instance without pre aggregation, supporting an illustrative load of up to 100,000 points per second.",
        "components": [
          "StatsD host agents",
          "Single-node time series database",
          "Basic operational dashboards"
        ],
        "trigger": "Fleet scaling past 500,000 hosts saturates single node storage and causes cardinality-induced crashes"
      },
      {
        "phase": "Phase 2: Distributed Ingestion with Kafka Buffer and Rollup Jobs",
        "description": "Regional aggregators perform 10-second edge pre aggregation, a regional Kafka cluster buffers sudden ingestion spikes, and clustered engines such as Cortex or Mimir manage storage with automated rollups and admission cardinality caps, using the write path appropriate to the selected architecture mode.",
        "components": [
          "Regional metric aggregators",
          "Kafka spike buffer",
          "Clustered time series storage (Cortex or Mimir)",
          "Background rollup compactor",
          "Cardinality admission enforcement"
        ],
        "trigger": "Reaching 10M points per second with requirements for multi tenant isolation and 2-year retention"
      },
      {
        "phase": "Phase 3: Hyperscale Multi-Region Observability Platform",
        "description": "Aggregators compute mergeable T-Digest percentiles, tiered storage organizes historical blocks from local NVMe cache down to cloud object stores, and multi region query gateways evaluate global federated queries with scheduled recording rules.",
        "components": [
          "T-Digest distributed merge engine",
          "Tiered local and object storage",
          "Multi-region query federation",
          "Automated recording rules",
          "External black-box health monitoring"
        ],
        "trigger": "Linear storage costs and global dashboard latencies become unsustainable without hierarchical downsampling and tiering"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Ingestion availability",
          "target": "99.99%",
          "rationale": "Telemetry drives automated alerting, meaning ingestion outages blind engineering teams to active incidents"
        },
        {
          "metric": "Ingestion lag",
          "target": "< 15 sec p99",
          "rationale": "Encompasses the 10-second agent collection window, queue transit time, and storage write latency"
        },
        {
          "metric": "Dashboard query latency",
          "target": "< 500 ms p99",
          "rationale": "Supported by routing long-range dashboard queries directly to pre aggregated rollup tables"
        },
        {
          "metric": "Cardinality drop rate",
          "target": "< 0.1% of points",
          "rationale": "Sustained metric drops indicate misconfigured applications or unapproved high cardinality deployments"
        }
      ],
      "incidents": [
        {
          "scenario": "Cardinality explosion from a new production release",
          "detection": "The active series count metric surges to 10x its baseline and ingestion write latency spikes",
          "mitigation": "Enforce active series caps at the gateway, isolate the runaway label, roll back the recent service deployment, and drop unbounded identifiers like user_id"
        },
        {
          "scenario": "Kafka consumer backlog during storage degradation",
          "detection": "Consumer lag grows over several hours while local broker disk utilization approaches capacity",
          "mitigation": "Scale out ingestion consumer workers, temporarily shed low priority debug metrics, and prioritize processing fresh real time data over stale historical backlogs"
        },
        {
          "scenario": "Downsampling compaction job stalls, forcing queries onto raw tables",
          "detection": "Queries covering 30-day time ranges exhibit 30x higher latency because they fall back to uncompressed raw tables",
          "mitigation": "Trigger an emergency compaction backfill and route affected windows to the newest available rollup tier rather than scanning raw 10-second data beyond the 30-day raw retention boundary"
        }
      ],
      "costDrivers": [
        "Storage capacity across raw retention and long term rollup tiers",
        "In-memory index sizing proportional to the count of unique active time series",
        "Network transfer costs for cross-region replication or federated processing of the 10M points per second workload"
      ],
      "multiRegion": "Regional aggregators collect telemetry locally and write to regional Kafka clusters and storage ingesters. Global query gateways federate queries across regional backends, while cardinality limits and label policies synchronize from a centralized configuration store."
    }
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
            At millions of active series and sub second collection intervals, cardinality explosion represents the primary threat to cluster stability. Clearly define a strict label budget, such as a maximum of 30 labels per series and a complete ban on unbounded identifiers like user_id, before sizing storage.
          </p>
          <ul>
            <li>
              <strong>High Throughput</strong>: Ingest and process over 10M data points per second at peak load.
            </li>
            <li>
              <strong>Low Query Latency</strong>: Deliver 99th percentile query latencies under 500 ms for standard operational dashboards.
            </li>
            <li>
              <strong>Tiered Long Term Retention</strong>: Preserve raw 10-second data for 30 days, 1-minute rollups for 6 months, 1-hour rollups for 2 years, and optional 1-day rollups for 5 years.
            </li>
            <li>
              <strong>System Scalability</strong>: Support 500,000 reporting hosts generating about 100M active time series.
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
            The active time series count dictates in memory index sizing, making it essential to calculate cardinality boundaries before selecting between federated Prometheus instances and a centralized time series storage cluster.
          </p>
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
            Metrics flow from host agents or scrapers into ingestion distributors through the selected push or pull ingestion protocol. In the steady state, distributors route samples directly to clustered time series ingesters, whose active blocks are written to durable object storage. A regional Kafka buffer activates during storage backpressure or ingestion bursts. Edge pre aggregation and strict cardinality enforcement protect downstream storage engines from unconstrained index growth.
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
            <CodeBlock language="text" code={`Relational Database Limitations (such as PostgreSQL):
  At 10M inserts per second, write-ahead logs and B-tree indexes saturate disk I/O bandwidth.
  Evaluating "avg cpu for last 6 hours across 1,000 hosts" triggers full table scans lasting minutes.

Specialized Time Series Engine (VictoriaMetrics, InfluxDB, Cortex, or Mimir):
  1. High write throughput through append-oriented write paths and compressed time-series block layouts.
  2. Prometheus-style object-store TSDBs organize data into time-bounded blocks, with exact block and chunk behavior varying by engine.
  3. High-density compression can use delta-of-delta timestamps and XOR float encoding, with ~1.5 bytes per sample treated as an illustrative target rather than a universal guarantee.
  4. Background compaction and automatic downsampling organize historical retention tiers.`} />
          </section>
          <section>
            <h3>Tiered Downsampling Strategy</h3>
            <p>
              Recent telemetry demands fine grained resolution for active troubleshooting, whereas long term trend analysis requires only coarse aggregate statistics. Scheduled compaction jobs downsample historical data into progressive rollup tiers:
            </p>
            <CodeBlock language="text" code={`Resolution Tiers:
  Raw (10-second intervals):  Retained for 30 days  (Full operational detail for active debugging)
  1-minute rollups:           Retained for 6 months (6x reduction in data volume)
  1-hour rollups:             Retained for 2 years  (360x reduction in data volume)
  1-day rollups:              Retained for 5 years  (8,640x reduction in data volume)

Illustrative compressed scalar payload budget: ~81 TB across the stated raw and rollup retention tiers
  Raw 30d: 10M points/sec x 1.5 bytes x 30 days ≈ 39 TB
  1-minute 6mo: (100M series / 60s) x 1.5 bytes x 180 days ≈ 39 TB
  1-hour 2y: (100M series / 3600s) x 1.5 bytes x 730 days ≈ 2.4 TB
  1-day 5y: (100M series / 86400s) x 1.5 bytes x 1,825 days ≈ 0.25 TB
  Production capacity budget: ~500 TB, using roughly 3x replication plus label indexes, metadata, block overhead, and reserved headroom on top of the ~81 TB compressed scalar payload budget
Approximate comparison: retaining the same 10M points/sec at raw resolution for 5 years would exceed 25 PB before labels and storage overhead`} />
          </section>
          <section>
            <h3>Mitigating Cardinality Explosion</h3>
            <p>
              Cardinality explosion occurs when dynamic metadata values, such as customer identifiers or request IDs, are assigned to metric labels. Because every unique label combination generates an independent time series, runaway cardinality rapidly exhausts index memory and crashes ingestion workers:
            </p>
            <CodeBlock language="text" code={`Problem Mechanics:
  Each unique request_id creates an entirely new time series.
  10,000 requests/sec * 86,400 sec/day = 864M potential unique time series per day in the worst case when every request_id is new.

System Impact:
  Ingester out-of-memory crashes, unbounded index expansion, and query timeouts.

Mitigation Strategies:
  1. Label cardinality limits: Reject metrics exceeding 10,000 unique values per label key.
  2. Ingestion relabeling: Drop or hash high-cardinality metadata fields before indexing.
  3. Active series caps: Enforce a strict quota of 1M active series per tenant.
  4. Proactive monitoring: Track top metrics by series creation velocity and alert operators.`} />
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
          <section>
            <h3>Common Error Responses</h3>
            <p>
              The ingestion gateway and query engine return standardized error payloads when rate limits are exceeded, label limits fail validation, or queries time out:
            </p>
            <CodeBlock language="text" code={commonApiErrors} />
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
            <CodeBlock language="text" code={`Series Definition:
  cpu_usage{host="h1", region="us-east", env="prod"}

Storage Representation:
  Series ID: hash(tenant_id + canonical_sorted_labels) = 0xABCD1234
  Logical Block: 2-hour immutable block containing up to 720 samples at 10-second resolution
    Physical chunks inside the block may be smaller depending on the storage engine
    Timestamps: Delta-of-delta integer compression (Gorilla-style encoding)
    Values: XOR double-precision floating point compression
  Compression Efficiency: Approximately 1.37 to 1.5 bytes per recorded sample as an illustrative target for well-compressing numeric series`} />
          </section>
          <section>
            <h3>Inverted Postings Index for Label Filtering</h3>
            <p>
              An inverted postings index maps each label key-value pair to a sorted list of matching series IDs, allowing multidimensional queries to execute as efficient postings list intersections:
            </p>
            <CodeBlock language="text" code={`Inverted Postings Lists:
  Label "region=us-east": Series IDs [0xABCD1234, 0xDEF56789, 0x9876FEDC]
  Label "host=h1":        Series IDs [0xABCD1234, 0x11223344]

Query Execution for cpu_usage{region="us-east", host="h1"}:
  Step 1: Intersect postings lists for "region=us-east" and "host=h1"
  Step 2: Identify matching Series ID (0xABCD1234)
  Step 3: Retrieve index chunks matching the requested time window
  Step 4: Decompress sample blocks and execute mathematical aggregations`} />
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
            <CodeBlock language="text" code={`Mathematical Constraint:
  Averaging per-node p99 values produces false percentiles and masks latency spikes.

Mergeable Aggregation Solutions:
  1. Histogram Buckets (Recommended): Pre-define static latency boundaries (such as le=0.1, le=0.5, le=1.0) and sum counts across reporting nodes.
  2. T-Digest: Streaming quantile algorithm that clusters sample distributions with bounded memory and approximately 1% error.
  3. DDSketch: Fully mergeable sketch offering relative error guarantees across arbitrary percentile evaluations with bounded memory for a configured accuracy and value range.`} />
          </section>
          <section>
            <h3>Write Ahead Log (WAL) for Ingester Crash Recovery</h3>
            <p>
              To provide crash recovery without turning every query into a disk operation, ingesters record admitted samples to an append-only write ahead log on local NVMe before the configured durability acknowledgment:
            </p>
            <CodeBlock language="text" code={`Durability Lifecycle:
  1. Sample arrives at the ingester and appends sequentially to the local disk WAL before the configured durability acknowledgment.
  2. Sample updates active in-memory chunk block for real-time querying.
  3. Every 2 hours, completed chunks seal, compress, and flush to persistent S3 object storage blocks.
  4. On sudden process crash, a replacement ingester replays the 2-hour WAL in approximately 30 seconds. Process crash recovery can avoid sample loss for samples durably acknowledged to the WAL, while replica or quorum protection covers local disk or host failure. The stated replay time is an illustrative capacity target rather than a universal guarantee.`} />
          </section>
          <section>
            <h3>Multi Tenant Isolation and Rate Limiting</h3>
            <p>
              Multi-tenant observability clusters enforce strict ingestion quotas and query boundaries to prevent noisy tenants from degrading system health:
            </p>
            <CodeBlock language="text" code={`Per-Tenant Enforced Quotas:
  Maximum ingestion throughput: 100,000 samples per second
  Maximum active series count: 1,000,000 unique series
  Maximum label keys per series: 30 labels
  Maximum label value length: 2,048 characters

Isolation Mechanisms:
  Tenant-aware consistent hash sharding, dedicated query worker pools, and billing usage telemetry.`} />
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
              <li>Highlight the common operational pitfall of applying identical time-to-live values to metrics, and demonstrate how jittered downsampling prevents database overload.</li>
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
              headers={["Feature", "Prometheus", "VictoriaMetrics ⭐", "InfluxDB", "Mimir"]}
              rows={tsdbComparisonRows}
            />
          </section>

          <section>
            <h3>Ingestion Paradigm: Pull Based Polling vs Push Based Streaming</h3>
            <p>
              The choice between pull based and push based ingestion fundamentally shapes network topology, agent resource footprints, and service discovery mechanisms:
            </p>
            <CodeBlock language="text" code={`Pull-Based Ingestion (Prometheus Scrape Loops):
  Mechanics: Central scraper periodically polls HTTP /metrics endpoints across registered targets.
  Advantages:
    - Server dictates collection pacing, which bounds the rate at which targets are scraped.
    - Scrape failures provide a direct signal that a target is unreachable or unhealthy.
    - Central scheduling makes unexpected client-side sending bursts less likely to overload the collector.
  Disadvantages:
    - Requires centralized service discovery such as the Kubernetes API or Consul to track dynamic endpoints.
    - Poor fit for short-lived batch jobs and serverless functions that terminate between scrape intervals.
    - Scaling requires complex hierarchical federation trees.

Push-Based Ingestion (StatsD and OpenTelemetry Gateways):
  Mechanics: Lightweight client agents batch measurements and push asynchronously to ingestion gateways.
  Advantages:
    - Seamlessly supports ephemeral containers, mobile clients, and short-lived lambda workers.
    - Agents pre-aggregate high-frequency telemetry at the edge, reducing network bandwidth by 10x.
    - Simplifies network routing when clients reside behind private corporate firewalls.
  Disadvantages:
    - Ingestion gateways require dedicated buffering tiers (such as Kafka) to absorb traffic surges.
    - Detecting node failure requires heartbeat leases rather than simple scrape timeouts.`} />
          </section>

          <section>
            <h3>Percentile Evaluation: Histograms vs Summaries vs Streaming Sketches</h3>
            <p>
              Evaluating percentiles across distributed fleets involves significant trade-offs between mathematical precision, memory consumption, and query computational overhead:
            </p>
            <CodeBlock language="text" code={`Fixed Histogram Buckets (Prometheus):
  Mechanics: Increments cumulative counter buckets partitioned by pre-defined boundaries.
  Trade-offs:
    ✓ Buckets sum cleanly across thousands of nodes to calculate fleet-wide quantiles.
    ✓ Constant memory overhead per time series regardless of sample volume.
    ✗ Requires estimating latency distributions upfront, because bucket boundaries cannot be adjusted retroactively without data migration.

Client-Side Summaries:
  Mechanics: Computes quantile estimates on the client instance over a sliding window.
  Trade-offs:
    ✓ Highly accurate on a single host without pre-configured bucket boundaries.
    ✗ Summaries cannot be merged across hosts, which means averaging per-node p99 values produces mathematically invalid fleet percentiles.

Streaming Sketches (T-Digest and DDSketch):
  Mechanics: Compress sample distributions into compact structures that can be merged across reporting nodes.
  Trade-offs:
    ✓ Support arbitrary quantiles (p50, p90, p99, p99.9) with mergeable properties.
    ✓ Bounded memory, with observed error depending on the selected sketch and configuration.
    ✗ Higher CPU overhead during query evaluation compared to simple bucket additions.

HdrHistogram:
  ✓ Useful when a fixed latency range and high-resolution histogram are appropriate.
  ✗ Less flexible than T-Digest when distributions or percentile ranges vary widely.`} />
          </section>

          <section>
            <h3>Storage Topology: Hierarchical Federation vs Object-Store TSDB</h3>
            <p>
              Scaling time series storage beyond a single machine requires selecting between hierarchical federated instances and centralized object-storage architectures:
            </p>
            <CodeBlock language="text" code={`Hierarchical Federation (Prometheus Scrape Trees):
  Mechanics: Regional Prometheus instances scrape local clusters, while a global master scrapes rollups.
  Trade-offs:
    ✓ Complete operational autonomy per region with zero shared storage dependencies.
    ✗ Cross-region queries must evaluate multiple hierarchical tiers, and pre-aggregated rollups discard fine-grained raw sample details.
    ✗ High administrative overhead maintaining hundreds of individual server configurations.

Object-Store Metrics Architecture (Cortex, Mimir, Thanos):
  Mechanics: Cortex and Mimir provide distributed ingestion and query paths backed by object storage, while Thanos extends Prometheus with object-store retention and federated querying. Exact replication, Kafka usage, indexing, and read-path behavior depend on the selected engine and architecture mode.
  Trade-offs:
    ✓ Separation of compute and storage allows horizontal scaling of query and ingest workers independently.
    ✓ Object storage (S3) provides nearly infinite, highly cost-effective long-term retention.
    ✗ Operational complexity requires managing multiple microservices (distributor, ingester, querier, compactor).
    ✗ Querying cold historical blocks introduces higher initial latency until indices are cached.`} />
          </section>
        </div>
      ),
    },
  ],
};
