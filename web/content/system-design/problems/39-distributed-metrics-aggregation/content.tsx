import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "Hosts reporting", value: "500K" },
  { metric: "Metrics per host", value: "200" },
  { metric: "Total unique time series", value: "100M" },
  { metric: "Data points / sec", value: "10M" },
  { metric: "Data point size", value: "16 bytes (timestamp + value)" },
  { metric: "Ingestion throughput", value: "160 MB/s" },
  { metric: "Raw storage / day", value: "13.8 TB" },
  { metric: "With downsampling", value: "~500 TB" },
];

const writeApi = `POST /api/v1/write
Content-Type: application/x-protobuf
Body: TimeSeries { labels: [{name:"__name__", value:"cpu_usage"}, {name:"host", value:"h1"}], samples: [{timestamp: 1710320000, value: 85.2}] }`;

const queryApi = `GET /api/v1/query?query=avg(cpu_usage{region="us-east"})&time=1710320000
GET /api/v1/query_range?query=rate(http_requests_total[5m])&start=1710316400&end=1710320000&step=60`;

export const content: ProblemContent = {
  slug: "39-distributed-metrics-aggregation",
  title: "Design a Distributed Metrics Aggregation System",
  order: 39,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
      content: (
        <ul>
          <li><strong>Ingest metrics</strong>: Receive time-series metrics from thousands of hosts</li>
          <li><strong>Aggregate</strong>: Sum, avg, p50/p95/p99, min, max across dimensions</li>
          <li><strong>Downsample</strong>: Auto-downsample old data (1s â†’ 1m â†’ 1h â†’ 1d)</li>
          <li><strong>Query</strong>: "Average CPU across region=us-east for last 6 hours at 1-minute granularity"</li>
          <li><strong>Alerting integration</strong>: Feed metrics to alerting rules</li>
          <li><strong>Dashboarding</strong>: Low-latency queries for Grafana-style dashboards</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>High Throughput</strong>: 10M+ data points/sec ingested</li>
          <li><strong>Low Latency Queries</strong>: Dashboard queries in &lt; 500 ms</li>
          <li><strong>Long Retention</strong>: Raw data 30 days, downsampled data 2 years</li>
          <li><strong>Scalability</strong>: Thousands of metrics Ã— thousands of hosts = billions of time series</li>
          <li><strong>High Availability</strong>: 99.99% â€” metrics drive alerting</li>
          <li><strong>Cardinality Handling</strong>: Support high-cardinality labels without explosion</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "âŠž",
      content: (
        <ContentTable
          headers={["Metric", "Value"]}
          rows={capacityRows}
        />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "â¬¡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "â‡Œ",
      content: (
        <div className="stack-md">
          <section>
            <h3>Push vs Pull Ingestion</h3>
            <ContentTable
              headers={["Model", "How", "Pros", "Cons"]}
              rows={[
                { model: "Pull (Prometheus)", how: "Central server scrapes targets every 15s", pros: "Server controls pace; discovers targets via service discovery", cons: "Doesn't scale to millions of targets; need federation" },
                { model: "Push (StatsD/OTEL) â­", how: "Agents push metrics to gateway", pros: "Scales to millions of agents; works for ephemeral workloads", cons: "Must handle ingestion spikes; agents need gateway address" },
              ]}
            />
          </section>
          <section>
            <h3>Time-Series Database â€” Why Specialized?</h3>
            <CodeBlock language="text" code={`Regular DB (PostgreSQL):
  At 10M inserts/sec â†’ PostgreSQL dies
  Query "avg cpu for last 6 hours across 1000 hosts" â†’ full table scan â†’ minutes

Time-Series DB (VictoriaMetrics / InfluxDB / Mimir):
  1. High write throughput (append-only, LSM-tree / columnar)
  2. Time-range queries (data organized by time)
  3. Compression (delta-of-delta + XOR â†’ 10Ã— compression)
  4. Downsampling (automatic resolution reduction for old data)`} />
          </section>
          <section>
            <h3>Downsampling Strategy</h3>
            <CodeBlock language="text" code={`Resolution tiers:
  Raw (10s):   retained for 30 days
  1-min avg:   retained for 6 months  â†’ 6Ã— reduction
  1-hour avg:  retained for 2 years   â†’ 360Ã— reduction
  1-day avg:   retained for 5 years   â†’ 8,640Ã— reduction

Total: ~485 TB (vs 10 PB without downsampling)`} />
          </section>
          <section>
            <h3>Cardinality Explosion â€” The #1 Operational Problem</h3>
            <CodeBlock language="text" code={`Each unique request_id creates a NEW time series.
10K requests/sec Ã— 86400 sec/day = 864M unique time series per day

Impact: Ingester OOM, index grows unbounded, query timeout

Solutions:
  1. Label cardinality limits: Reject if > 10K unique values per label
  2. Relabeling at ingestion: Drop or hash high-cardinality labels
  3. Active series limit: Max 1M active series per tenant
  4. Monitoring: Dashboard showing top 10 metrics by cardinality`} />
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "APIs",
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
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "â—«",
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
            <CodeBlock language="text" code={`Label "region=us-east" â†’ Series IDs: [0xABCD1234, 0xDEF56789, ...]
Label "host=h1" â†’ Series IDs: [0xABCD1234, ...]

Query: cpu_usage{region="us-east", host="h1"}
  â†’ Intersect postings lists â†’ Series ID 0xABCD1234
  â†’ Fetch chunks for that series in the queried time range`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "â›¨",
      content: (
        <ContentTable
          headers={["Concern", "Solution"]}
          rows={[
            { concern: "Ingestion spike", solution: "Kafka buffers; auto-scale ingestion workers" },
            { concern: "TSDB node failure", solution: "Replicated storage (Mimir uses object store + replicated ingesters)" },
            { concern: "Data loss", solution: "Write-ahead log on ingesters; replay on restart" },
            { concern: "High cardinality", solution: "Limit labels (reject metrics with >100K unique series per metric name)" },
            { concern: "Query overload", solution: "Query concurrency limits; query timeout (30s max); caching layer" },
            { concern: "Clock skew", solution: "Accept data within Â±5 minute window; reject future timestamps" },
          ]}
        />
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "â—Ž",
      content: (
        <div className="stack-md">
          <section>
            <h3>Percentile Calculation at Scale</h3>
            <CodeBlock language="text" code={`You CANNOT compute global p99 by averaging p99 of each server!

Solutions:
  1. Histogram buckets â­: Pre-define buckets, count per bucket, merge across servers
  2. T-Digest: Streaming algorithm, mergeable, ~1% error
  3. DDSketch: Deterministic error bound, constant memory`} />
          </section>
          <section>
            <h3>Write-Ahead Log (WAL) â€” Ingester Crash Recovery</h3>
            <CodeBlock language="text" code={`Every sample â†’ appended to WAL (sequential write, negligible latency)
On crash: new ingester replays WAL â†’ resumes operation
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
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "â‡†",
      content: (
        <div className="stack-md">
          <section>
            <h3>VictoriaMetrics vs Prometheus vs InfluxDB vs Mimir</h3>
            <ContentTable
              headers={["Feature", "Prometheus", "VictoriaMetrics â­", "InfluxDB", "Mimir"]}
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
