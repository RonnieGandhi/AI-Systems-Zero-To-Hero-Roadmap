import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Hosts reporting", calculation: "Given (assumption documented in value)", value: "500K" },
  { metric: "Metrics per host", calculation: "Given (assumption documented in value)", value: "200" },
  { metric: "Total unique time series", calculation: "500K hosts × 200 metrics/host", value: "100M" },
  { metric: "Data points / sec", calculation: "Given (10M points/s)", value: "10M" },
  { metric: "Data point size", calculation: "Given (assumption documented in value)", value: "16 bytes (timestamp + value)" },
  { metric: "Ingestion throughput", calculation: "10M × 16 bytes = 160 MB/s", value: "160 MB/s" },
  { metric: "Raw storage / day", calculation: "160 MB/s × 86400 ≈ 13.8 TB", value: "13.8 TB" },
  { metric: "With downsampling", calculation: "Given", value: "~500 TB" },
];

const writeApi = `POST /api/v1/write
Content-Type: application/x-protobuf
Body: TimeSeries { labels: [{name:"__name__", value:"cpu_usage"}, {name:"host", value:"h1"}], samples: [{timestamp: 1710320000, value: 85.2}] }`;

const queryApi = `GET /api/v1/query?query=avg(cpu_usage{region="us-east"})&time=1710320000
GET /api/v1/query_range?query=rate(http_requests_total[5m])&start=1710316400&end=1710320000&step=60`;



const kafkaEventDesign = `Topic: metrics-samples (regional buffer — Phase 2 scale-out)
  Partitions: 256
  Partition key: hash(metric_name + sorted labels) → routes to same ingester shard
  Retention: 6 hours (spike buffer only; durable store is S3 blocks)
  Replication factor: 3, min.insync.replicas: 2

Producer: Regional aggregator after cardinality validation
  Sample: { metric_name, labels, value, timestamp, type: counter|gauge|histogram }

Consumer groups:
  1. ingester-writers — consume and forward to Cortex/Mimir ingesters (RF=3)
  2. cardinality-monitor — detect label explosion, emit alerts
  3. rollup-preagg — 10s pre-aggregation before ingester (reduces write volume)

Primary path (diagram): Agent → Distributor → Ingester → S3 (no Kafka at steady state)
Kafka role: absorbs 10× ingest spikes when TSDB write path is saturated
DLQ: metrics-samples-dlq; alert when consumer lag > 30s`;

const commonApiErrors = buildApiErrors(["search"], []);
export const content: ProblemContent = {
  slug: "39-distributed-metrics-aggregation",
  category: "observability-devops",
  difficulty: "medium",
  companies: ["Datadog","Uber","Netflix","Google"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["20-stream-processing-basics","33-time-series-and-metrics-storage","29-observability-and-distributed-tracing","01-back-of-the-envelope-estimation"],
  seniorDepth: {
  "slug": "39-distributed-metrics-aggregation",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Agents push metrics → Kafka → time-series DB. Cover StatsD protocol, pre-aggregation at edge, rollup tiers (1s→1m→1h→1d), and cardinality limits.",
    "arch50": "Add histogram/summary for percentiles, downsampling jobs, and query path for Grafana-style dashboards.",
    "arch75": "Staff: T-Digest vs HdrHistogram for p99 at 10M points/sec, series explosion enforcement, and HA ingestion during outage."
  },
  "preamble": {
    "prompt": "Design a distributed metrics aggregation system like Datadog or Prometheus at scale. Host agents collect CPU, latency, and custom counters, pre-aggregate locally, and push to a central store supporting rollups and percentile queries.",
    "clarifyingQuestions": [
      {
        "question": "Ingestion rate — metrics/sec and unique series count?",
        "why": "10M points/sec with billions of series drives cardinality enforcement and TSDB choice."
      },
      {
        "question": "Push (StatsD) or pull (Prometheus scrape)?",
        "why": "Push scales to ephemeral containers; pull simplifies agent logic but needs service discovery."
      },
      {
        "question": "Retention tiers and downsampling policy?",
        "why": "Raw 30 days → 1m rollup 1 year → 1h rollup 5 years — storage math."
      },
      {
        "question": "Percentile accuracy requirements?",
        "why": "True percentiles need histograms; averages of percentiles are wrong."
      }
    ],
    "inScope": [
      "StatsD-style push model",
      "Pre-aggregation at agents",
      "Rollup storage",
      "Percentile computation",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Application instrumentation SDK design",
      "Full distributed tracing system (#33)",
      "On-call paging and escalation policy (#37)"
    ],
    "assumptions": [
      "10M data points/sec ingestion, 500K hosts",
      "StatsD push from agents every 10 sec (batched)",
      "30-day raw retention, 2-year downsampled",
      "Cardinality cap 100K series per metric name"
    ]
  },
  "probes": [
    {
      "question": "How does the StatsD-style push model work?",
      "answer": "Agent on each host collects metrics (cpu.usage, http.latency). Every 10s, batch and UDP/TCP push to local collector or regional aggregator: cpu.usage:75|g|#host=server-1,region=us-east. Types: counter (c), gauge (g), timer/histogram (ms). Collector validates labels, enforces cardinality cap, publishes to Kafka. Why push: ephemeral K8s pods don't have stable scrape targets. Buffer locally if collector unreachable — accept small loss over backpressure collapse (HI: lose data vs run behind).",
      "level": "senior"
    },
    {
      "question": "Why pre-aggregate at agents?",
      "answer": "Without edge aggregation: 500K hosts × 100 metrics × every 1s = 50M points/sec to central — expensive. Agent aggregates: compute min/max/avg/count over 10s window locally, send one summary per metric per window → 5M points/sec (10× reduction). Histogram buckets computed at agent for latency percentiles. Trade-off: lose sub-10s resolution but preserve dashboard-grade accuracy. Aligns with HI Datadog agent pattern.",
      "level": "senior"
    },
    {
      "question": "How does rollup storage work?",
      "answer": "Time-series DB stores raw at 10s resolution (30 days). Background downsampler: 10s → 1m (avg, min, max, sum) → 1h → 1d. Each tier separate table or retention policy (Prometheus recording rules, ClickHouse TTL). Query router picks tier by time range: last 6h = raw; last 30d = 1m; last year = 1h. Storage: raw 50 TB/month → downsampled 500 GB/month. Never query raw for 90-day range — scans billions of points.",
      "level": "senior"
    },
    {
      "question": "How do you compute percentiles across distributed agents?",
      "answer": "Wrong: average of per-host p99 ≠ global p99. Right: agents emit histogram buckets (le=0.1, le=0.5, le=1.0 ...) or HdrHistogram. Central store merges buckets (Prometheus histogram_quantile, or T-Digest merge). For 10M points/sec: T-Digest at aggregator per (metric, labels, window) — ~1% error, fixed memory. Query p99: merge digests across hosts for time range. Recording rule pre-computes p99 every 1m for hot metrics.",
      "level": "staff"
    },
    {
      "question": "How do you prevent cardinality explosion?",
      "answer": "HI sneakiest problem: http_requests{host, region, endpoint, status, user_id} → millions of series. Ingestion service: label allowlist per metric, Redis counter of unique series hashes, drop new series over cap. Alert when dropped_metrics counter rises. Never index unbounded labels (user_id, request_id). Reject high-cardinality at agent config validation.",
      "level": "staff"
    },
    {
      "question": "What breaks first at 10× metric volume?",
      "answer": "Kafka consumer lag to TSDB and series cardinality memory spike. Hot metric with new label value every request. Fix: stricter cardinality enforcement; increase Kafka partitions; scale TSDB shards; drop low-priority metrics during overload (HI: better to lose some data than run persistently behind).",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — StatsD + single TSDB",
      "description": "Host agents → StatsD collector → Prometheus/VictoriaMetrics. No pre-aggregation. Works to 100K points/sec.",
      "components": [
        "StatsD agents",
        "Prometheus",
        "Basic dashboards"
      ],
      "trigger": "500K hosts exceed scrape/push capacity; cardinality incident"
    },
    {
      "phase": "Phase 2 — Kafka buffer + pre-aggregation",
      "description": "Regional aggregators with 10s pre-agg. Kafka buffers spikes. ClickHouse or Cortex for storage. Rollup jobs. Cardinality enforcement at ingest.",
      "components": [
        "Regional aggregators",
        "Kafka",
        "ClickHouse/Cortex",
        "Rollup jobs",
        "Cardinality caps"
      ],
      "trigger": "10M points/sec; need percentiles and 2-year retention"
    },
    {
      "phase": "Phase 3 — Hyperscale observability backend",
      "description": "T-Digest percentiles. Tiered storage hot/warm/cold. Multi-region ingestion. Self-monitoring with external heartbeat. Recording rules for alert queries.",
      "components": [
        "T-Digest merge",
        "Tiered storage",
        "Multi-region ingest",
        "Recording rules",
        "External monitoring"
      ],
      "trigger": "Storage cost linear with series count unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Ingestion availability",
        "target": "99.99%",
        "rationale": "Metrics drive alerting — gaps create blind spots"
      },
      {
        "metric": "Ingestion lag",
        "target": "< 15 sec p99",
        "rationale": "Agent batch interval + Kafka + TSDB write"
      },
      {
        "metric": "Dashboard query p99",
        "target": "< 500ms",
        "rationale": "Uses rollups for long ranges"
      },
      {
        "metric": "Cardinality drop rate",
        "target": "< 0.1% of points",
        "rationale": "Sustained drops mean misconfigured labels"
      }
    ],
    "incidents": [
      {
        "scenario": "Cardinality explosion from new deploy",
        "detection": "series_count metric 10× baseline; ingestion latency spike",
        "mitigation": "Enforce cap; identify offending label; rollback deploy; drop user_id label"
      },
      {
        "scenario": "Kafka backlog during TSDB outage",
        "detection": "Consumer lag hours; disk filling",
        "mitigation": "Scale consumers; shed low-priority metrics; HI trade-off: drop old backlog vs never catch up"
      },
      {
        "scenario": "Rollup job stuck — queries scan raw",
        "detection": "30-day query latency 30× normal",
        "mitigation": "Emergency rollup; route long-range queries to downsampled tier only"
      }
    ],
    "costDrivers": [
      "TSDB storage: raw + rollup tiers",
      "Series index memory: O(unique series)",
      "Kafka: 10M points/sec × 100 bytes"
    ],
    "multiRegion": "Regional aggregators write to regional Kafka/TSDB. Global queries federate across regions. Cardinality policies synced from central config store."
  }
} as any,
  title: "Design a Distributed Metrics Aggregation System",
  order: 39,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Frame metrics as time-series: services emit counters/gauges/histograms, you aggregate by label sets, and users query ranges. Confirm cardinality limits and alerting scope.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: high-cardinality labels (user_id on every request) will melt your TSDB — say that proactively.</p>
          </div>
          <ul>
          <li><strong>Ingest metrics</strong>: Receive time-series metrics from thousands of hosts</li>
          <li><strong>Aggregate</strong>: Sum, avg, p50/p95/p99, min, max across dimensions</li>
          <li><strong>Downsample</strong>: Auto-downsample old data (1s → 1m → 1h → 1d)</li>
          <li><strong>Query</strong>: "Average CPU across region=us-east for last 6 hours at 1-minute granularity"</li>
          <li><strong>Alerting integration</strong>: Feed metrics to alerting rules</li>
          <li><strong>Dashboarding</strong>: Low-latency queries for Grafana-style dashboards</li>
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
          <p>Sub-second scrape intervals at millions of series — cardinality explosion is the enemy. Your interviewer will probe label discipline and downsampling. State a hard label budget (e.g., max 30 labels per series, no unbounded user_id) before sizing storage.</p>
          <ul>
          <li><strong>High Throughput</strong>: 10M+ data points/sec ingested</li>
          <li><strong>Low Latency Queries</strong>: Dashboard queries in &lt; 500 ms</li>
          <li><strong>Long Retention</strong>: Raw data 30 days, downsampled data 2 years</li>
          <li><strong>Scalability</strong>: Thousands of metrics × thousands of hosts = billions of time series</li>
          <li><strong>High Availability</strong>: 99.99%: metrics drive alerting</li>
          <li><strong>Cardinality Handling</strong>: Support high-cardinality labels without explosion</li>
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
          <p>Active time series count drives memory — run cardinality math before picking Prometheus vs centralized TSDB.</p>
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
            Metrics flow from agents (pull scrape or push remote write) through Kafka ingesters into a time-series database with rollup tiers (1s → 1m → 1h → 1d). Cardinality limits at the edge are non-negotiable — high-cardinality labels like user_id on every request will melt the TSDB before raw ingest volume does.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: distinguish this from #40 (dashboard product) — here you&apos;re building the metrics platform underneath.</p>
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
          <p>Start with the data model (metric name + labels + timestamp + value), then ingestion and compaction.</p>
          <section>
            <h3>Push vs Pull Ingestion</h3>
            <ContentTable
              headers={["Model", "How", "Pros", "Cons"]}
              rows={[
                { model: "Pull (Prometheus)", how: "Central server scrapes targets every 15s", pros: "Server controls pace; discovers targets via service discovery", cons: "Doesn't scale to millions of targets; need federation" },
                { model: "Push (StatsD/OTEL) ⭐", how: "Agents push metrics to gateway", pros: "Scales to millions of agents; works for ephemeral workloads", cons: "Must handle ingestion spikes; agents need gateway address" },
              ]}
            />
          </section>
          <section>
            <h3>Time-Series Database: Why Specialized?</h3>
            <CodeBlock language="text" code={`Regular DB (PostgreSQL):
  At 10M inserts/sec → PostgreSQL dies
  Query "avg cpu for last 6 hours across 1000 hosts" → full table scan → minutes

Time-Series DB (VictoriaMetrics / InfluxDB / Mimir):
  1. High write throughput (append-only, LSM-tree / columnar)
  2. Time-range queries (data organized by time)
  3. Compression (delta-of-delta + XOR → 10× compression)
  4. Downsampling (automatic resolution reduction for old data)`} />
          </section>
          <section>
            <h3>Downsampling Strategy</h3>
            <CodeBlock language="text" code={`Resolution tiers:
  Raw (10s):   retained for 30 days
  1-min avg:   retained for 6 months  → 6× reduction
  1-hour avg:  retained for 2 years   → 360× reduction
  1-day avg:   retained for 5 years   → 8,640× reduction

Total: ~485 TB (vs 10 PB without downsampling)`} />
          </section>
          <section>
            <h3>Cardinality Explosion: The #1 Operational Problem</h3>
            <CodeBlock language="text" code={`Each unique request_id creates a NEW time series.
10K requests/sec × 86400 sec/day = 864M unique time series per day

Impact: Ingester OOM, index grows unbounded, query timeout

Solutions:
  1. Label cardinality limits: Reject if > 10K unique values per label
  2. Relabeling at ingestion: Drop or hash high-cardinality labels
  3. Active series limit: Max 1M active series per tenant
  4. Monitoring: Dashboard showing top 10 metrics by cardinality`} />
          </section>
          <section>
            <h3>Kafka Buffer (Phase 2 — Spike Absorption)</h3>
            <p>
              The primary ingest path is push-based: agents → distributor → ingesters → S3 blocks.
              Kafka <code>metrics-samples</code> is an optional regional buffer when TSDB write path is saturated.
            </p>
            <CodeBlock language="text" code={kafkaEventDesign} />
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
          <p>Show remote write and query endpoints — concrete label examples help.</p>
          <section>
            <h3>Write Metrics (Prometheus Remote Write)</h3>
            <CodeBlock language="http" code={writeApi} />
          </section>
          <section>
            <h3>Query (PromQL)</h3>
            <CodeBlock language="http" code={queryApi} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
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
            <h3>Time-Series Storage Format</h3>
            <CodeBlock language="text" code={`Series: cpu_usage{host="h1", region="us-east", env="prod"}
  
Stored as:
  Series ID: hash(sorted_labels) = 0xABCD1234
  Chunk (2-hour block):
    Timestamps: delta-of-delta encoded
    Values: XOR float encoding
  Compression ratio: ~1.5 bytes per data point`} />
          </section>
          <section>
            <h3>Label Index (Inverted Index)</h3>
            <CodeBlock language="text" code={`Label "region=us-east" → Series IDs: [0xABCD1234, 0xDEF56789, ...]
Label "host=h1" → Series IDs: [0xABCD1234, ...]

Query: cpu_usage{region="us-east", host="h1"}
  → Intersect postings lists → Series ID 0xABCD1234
  → Fetch chunks for that series in the queried time range`} />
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
            { concern: "Ingestion spike", solution: "Kafka buffers; auto-scale ingestion workers" },
            { concern: "TSDB node failure", solution: "Replicated storage (Mimir uses object store + replicated ingesters)" },
            { concern: "Data loss", solution: "Write-ahead log on ingesters; replay on restart" },
            { concern: "High cardinality", solution: "Limit labels (reject metrics with >100K unique series per metric name)" },
            { concern: "Query overload", solution: "Query concurrency limits; query timeout (30s max); caching layer" },
            { concern: "Clock skew", solution: "Accept data within ±5 minute window; reject future timestamps" },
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
            <h3>Percentile Calculation at Scale</h3>
            <CodeBlock language="text" code={`You CANNOT compute global p99 by averaging p99 of each server!

Solutions:
  1. Histogram buckets ⭐: Pre-define buckets, count per bucket, merge across servers
  2. T-Digest: Streaming algorithm, mergeable, ~1% error
  3. DDSketch: Deterministic error bound, constant memory`} />
          </section>
          <section>
            <h3>Write-Ahead Log (WAL): Ingester Crash Recovery</h3>
            <CodeBlock language="text" code={`Every sample → appended to WAL (sequential write, negligible latency)
On crash: new ingester replays WAL → resumes operation
Recovery time: ~30 seconds for 2-hour WAL
Data loss: 0`} />
          </section>
          <section>
            <h3>Multi-Tenancy</h3>
            <CodeBlock language="text" code={`Per-tenant rate limits:
  Max samples/sec: 100K, Max active series: 1M
  Max labels per series: 30, Max label value length: 2048 chars

Tenant-aware sharding + query isolation + usage tracking + cost estimation`} />
          </section>

          <section>
            <h3>Histogram vs Summary Semantics</h3>
            <p>
              <strong>Histograms</strong> expose bucket counts (<code>le=0.1</code>) that merge correctly across hosts —
              use for SLO percentiles. <strong>Summaries</strong> pre-compute quantiles per client; averaging them is
              wrong. Emit exemplars (trace_id on histogram samples) so <strong>#40 Real-Time Dashboard</strong> can
              jump from a latency spike to the slow trace.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Start with the data model: time-series = metric name +… (5 min)</li>
                <li>pull-based scraping (Prometheus) vs push-based agents… (6 min)</li>
                <li>Route samples through ingesters with a Write-Ahead Log… (5 min)</li>
                <li>Enforce per-tenant label limits (max 30 labels,… (5 min)</li>
                <li>For percentiles, use pre-defined histogram buckets or… (4 min)</li>
              </ul>
            </li>
              <li>Start with the data model: time-series = metric name + label set + (timestamp, value) — label cardinality is the primary scaling enemy.</li>
              <li>Describe pull-based scraping (Prometheus) vs push-based agents (StatsD/Telegraf) and when each fits operational constraints.</li>
              <li>Route samples through ingesters with a Write-Ahead Log so crash recovery replays uncommitted batches without data loss.</li>
              <li>Enforce per-tenant label limits (max 30 labels, 2048-char values) to prevent cardinality explosions from dynamic user IDs.</li>
              <li>For percentiles, use pre-defined histogram buckets or T-Digest — these structures merge correctly across server boundaries.</li>
              <li>Shard by tenant or hash(metric_name) with dedicated query nodes so one noisy tenant cannot starve others.</li>
              <li>Quantify ingest: 1M samples/sec × 16 bytes ≈ 16 MB/s — compression and downsampling reduce long-term storage by 10×.</li>
              <li>Common pitfall: computing global p99 by averaging per-server p99 values — mathematically wrong and produces misleading SLO dashboards.</li>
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
          <p>Pull vs push, histogram vs summary, and federation vs single global TSDB.</p>
          <section>
            <h3>VictoriaMetrics vs Prometheus vs InfluxDB vs Mimir</h3>
            <ContentTable
              headers={["Feature", "Prometheus", "VictoriaMetrics ⭐", "InfluxDB", "Mimir"]}
              rows={[
                { feature: "Scalability", prom: "Single node", vm: "Clustered", influx: "Clustered (paid)", mimir: "Horizontally scalable" },
                { feature: "Ingestion", prom: "Pull only", vm: "Push + Pull", influx: "Push", mimir: "Push (remote write)" },
                { feature: "Storage", prom: "Local disk", vm: "Local + S3", influx: "Local", mimir: "Object store (S3)" },
                { feature: "Query language", prom: "PromQL", vm: "MetricsQL", influx: "InfluxQL / Flux", mimir: "PromQL" },
              ]}
            />
          </section>
        </div>
      ),
    },
  ],
};
