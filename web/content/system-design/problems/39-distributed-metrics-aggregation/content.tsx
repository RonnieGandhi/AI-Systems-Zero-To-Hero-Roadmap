import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";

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



const kafkaEventDesign = `Topic: distributed_metrics_aggregation-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "distributed_metrics_aggregation-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: distributed_metrics_aggregation-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Distributed Metrics Aggregation System: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrorsForProblem("39-distributed-metrics-aggregation");
export const content: ProblemContent = {
  slug: "39-distributed-metrics-aggregation",
  title: "Design a Distributed Metrics Aggregation System",
  order: 39,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Ingest metrics</strong>: Receive time-series metrics from thousands of hosts</li>
          <li><strong>Aggregate</strong>: Sum, avg, p50/p95/p99, min, max across dimensions</li>
          <li><strong>Downsample</strong>: Auto-downsample old data (1s → 1m → 1h → 1d)</li>
          <li><strong>Query</strong>: "Average CPU across region=us-east for last 6 hours at 1-minute granularity"</li>
          <li><strong>Alerting integration</strong>: Feed metrics to alerting rules</li>
          <li><strong>Dashboarding</strong>: Low-latency queries for Grafana-style dashboards</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>High Throughput</strong>: 10M+ data points/sec ingested</li>
          <li><strong>Low Latency Queries</strong>: Dashboard queries in &lt; 500 ms</li>
          <li><strong>Long Retention</strong>: Raw data 30 days, downsampled data 2 years</li>
          <li><strong>Scalability</strong>: Thousands of metrics × thousands of hosts = billions of time series</li>
          <li><strong>High Availability</strong>: 99.99%: metrics drive alerting</li>
          <li><strong>Cardinality Handling</strong>: Support high-cardinality labels without explosion</li>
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
            <h3>Event Bus Design (Kafka)</h3>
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
            <h3>Interview Walkthrough</h3>
            <ul>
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
