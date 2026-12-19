import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "Time-Series & Metrics Storage";
export const summary = "Purpose-built storage for timestamped measurements such as counters, gauges, and histograms, with append-only ingestion, label cardinality discipline, rollup tiers, and retention policies tuned for observability and IoT workloads.";

const tableMetricTypes = [
  {
    type: "Counter",
    behavior: "Monotonically increases (requests_total)",
    query: "rate() over a window gives requests per second",
  },
  {
    type: "Gauge",
    behavior: "Up or down (queue_depth, CPU %)",
    query: "Instant value or avg over window",
  },
  {
    type: "Histogram",
    behavior: "Distribution of values (latency buckets)",
    query: "p50 and p99 from cumulative bucket counts",
  },
];

const tableTradeoffs = [
  {
    benefit: "**Write-optimized ingestion** (millions of samples per second via append-only paths and batch compression)",
    cost: "**Poor fit for OLTP** (no arbitrary UPDATE or DELETE, and point lookups by primary key are awkward)",
  },
  {
    benefit: "**Cheap long retention** (rollups and columnar cold storage keep years of trends affordable)",
    cost: "**Query flexibility limits** (ad-hoc joins across high-cardinality labels explode memory)",
  },
];

const tableUsage = [
  {
    problem: "Service monitoring dashboard",
    usage: "Prometheus scrape with Grafana, 15-day hot retention, and remote write to a long-term store",
  },
  {
    problem: "IoT sensor fleet",
    usage: "Per-device timestamped readings, downsampling raw 1s data to 1min aggregates after 48 hours",
  },
  {
    problem: "Ad impression analytics",
    usage: "A counter plus label dimensions (campaign, region), with cardinality caps on user_id labels",
  },
  {
    problem: "SLO error budget tracking",
    usage: "A histogram of request latency, with burn-rate alerts on 5m and 1h windows",
  },
];

export const content: ConceptContent = {
  slug: "33-time-series-and-metrics-storage",
  title,
  summary,
  order: 33,
  sections: [
    {
      type: "section-1",
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-3">Metrics and IoT data are write-heavy, time-ordered, and rarely updated, which is a different shape than relational rows. We use time-series databases or columnar stores tuned for append and range queries.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">A storage and query engine optimized for time-ordered numeric samples, where each point is a metric name, value, timestamp, and optional label set (tags).</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Ingest high-volume measurements cheaply, aggregate them over time windows, and alert when trends cross thresholds, all without treating metrics like relational rows.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Infrastructure monitoring, application APM, IoT telemetry, business KPI dashboards, and capacity planning, but not general user profile storage.</p>
            </div>
          </div>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Mental Model",
      icon: "🧠",
      content: (
        <div className="stack-md">
          <p className="text-sm text-muted mb-2">We think in three dimensions when sizing a metrics pipeline:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">⏱ Time</p>
              <p className="text-xs mt-1">Every sample is anchored to a timestamp, so queries are range scans rather than primary-key lookups.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🏷 Labels</p>
              <p className="text-xs mt-1">Dimensions like <code>service=api</code> and <code>region=us-east</code>, where the cardinality of label combinations drives memory cost.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📈 Aggregation</p>
              <p className="text-xs mt-1">Raw points are rarely queried forever, so rollups (sum, avg, max) at 1m, 5m, and 1h tiers shrink storage and query cost.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Don&apos;t put metrics in PostgreSQL at scale. Mention downsampling (raw data to 1min then 1hr aggregates), retention tiers, and cardinality explosion from high-cardinality labels, since using user_id as a tag kills Prometheus.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Why It Matters in HLD",
      icon: "🎯",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Time-series data has write-heavy append patterns and time-range queries, so specialized stores beat general SQL. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Problems mention dashboards, SLIs/SLOs, metrics pipelines, IoT sensors, or &quot;billions of events per day&quot; with time-range queries.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Storing every CPU sample in PostgreSQL rows, where INSERT storms and index bloat kill the database.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Write throughput and time-range aggregation, not ACID transactions or complex JOINs.</p>
            </div>
          </div>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Architecture & Data Flow",
      icon: "🗺️",
      content: (
        <div className="stack-md">
          <p className="text-sm">Walk ingestion and query as interview steps. <strong>Step 1 (ingest):</strong> agents push metrics with a timestamp and tags. <strong>Step 2 (buffer):</strong> batch writes to LSM or columnar chunks. <strong>Step 3 (index tags):</strong> an inverted index on labels enables filtering. <strong>Step 4 (query):</strong> a time-range scan with aggregation (sum, rate, histogram). <strong>Step 5 (retention):</strong> downsample old data, and state the roll-up policy.</p>
          <AsciiDiagram diagram={diagram1} />

          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Warn about label cardinality, because high-cardinality tags like user_id on every metric explode storage. Use bounded tags and aggregate at ingest.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Tag cardinality, compression, and downsampling are the characteristics we compare across TSDBs, starting with the metric types themselves:</p>
          <ContentTable headers={["Metric Type", "Behavior", "Typical Query"]} rows={tableMetricTypes} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>Append-only writes</strong>: Samples are inserted and rarely updated in place.</li>
            <li><strong>Compression</strong>: Delta encoding and Gorilla-style algorithms exploit sequential timestamps.</li>
            <li><strong>Retention policies</strong>: Raw data for 7 to 15 days, and aggregated data for months or years at coarser resolution.</li>
            <li><strong>Pull against push</strong>: Prometheus pulls from /metrics endpoints, while InfluxDB and M3 use push ingest (Telegraf, remote write). M3 (Uber) shards time series across nodes and uses etcd for cluster topology, which is worth a mention when the interviewer asks about Prometheus at multi-million-series scale.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Optimized time-range queries trade away general-purpose SQL flexibility, so we state both:</p>
          <ContentTable headers={["Benefit", "Cost"]} rows={tableTradeoffs} />
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Cardinality explosion, hot shards on a single metric, and query timeouts are the usual pitfalls, so we name mitigations:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🏷 Label Cardinality Explosion</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A developer adds <code>user_id</code> as a metric label on HTTP requests. One million users become one million active time series, and TSDB memory exhausts.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Cap label dimensions in code review, use logs or traces for high-cardinality IDs, aggregate before export, and drop or hash labels at the collection agent.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">📊 Querying Raw at Scale</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A dashboard queries 90 days of 1-second CPU samples per pod, scanning billions of points per refresh.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Pre-aggregate to 1m and 5m rollups, query the hot tier for recent detail and the warm tier for historical trends, and cache dashboard query results.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">⏰ Clock Skew &amp; Late Data</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> IoT devices with wrong clocks write samples into the future or distant past, corrupting rollups.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Reject samples outside the acceptable window, use ingestion-time bucketing, and reconcile with NTP on edge gateways.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-8",
      title: "8. Common HLD Usage",
      icon: "💼",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Monitoring dashboards, IoT telemetry, and financial ticks use time-series stores:</p>
          <ContentTable headers={["Problem", "Usage"]} rows={tableUsage} />
        </div>
      ),
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Reach for TSDB when writes are append-only time-stamped events and queries are range aggregates:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Reach for time-series storage when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>Queries always include a <strong>time range</strong> (last 1h, last 30d).</li>
              <li>Data is <strong>immutable measurements</strong>, not mutable entity state.</li>
              <li>Aggregations (sum, rate, percentile) matter more than fetching one row by ID.</li>
              <li>Write volume exceeds what a relational DB index can sustain on timestamp columns.</li>
            </ul>
            <span className="text-sm font-bold text-accent block mt-3 mb-2">Avoid TSDB when the problem is cross-series ranking:</span>
            <p className="text-xs text-muted mb-2">Top-K over millions of label combinations, such as &quot;hottest articles today,&quot; needs a global sort and aggregate across series, and most TSDBs are optimized for per-series range scans rather than leaderboard queries. Use a columnar warehouse, Redis sorted sets, or a pre-aggregated counter store instead.</p>
            <span className="text-sm font-bold text-accent block mt-3 mb-2">🚫 Prefer OLTP or columnar analytics when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You need UPDATE/DELETE on individual business records.</li>
              <li>Queries join many entity types with arbitrary filters unrelated to time.</li>
              <li>Exact row-level audit trails matter, so use event logs or OLTP rather than downsampled metrics.</li>
            </ul>
          </div>
        </div>
      ),
    },
    {
      type: "section-10",
      title: "10. Related Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p className="text-sm">Time-series connects to stream processing, probabilistic counting, and observability. Real-time aggregation before samples land in the TSDB is covered in <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Stream Processing Basics</Link>, and HyperLogLog for approximate unique counts comes from <Link prefetch={false} href="/system-design/core-concepts/26-bloom-filter" className="content-internal-link">Probabilistic Data Structures</Link>. Metrics complement the traces and logs in <Link prefetch={false} href="/system-design/core-concepts/29-observability-and-distributed-tracing" className="content-internal-link">Observability and Distributed Tracing</Link>. For full builds, the <Link prefetch={false} href="/system-design/problems/86-time-series-database" className="content-internal-link">Time-Series Database</Link> problem is the full TSDB HLD with retention and query paths, the <Link prefetch={false} href="/system-design/problems/39-distributed-metrics-aggregation" className="content-internal-link">Distributed Metrics Aggregation</Link> problem is a multi-tenant metrics pipeline, and the <Link prefetch={false} href="/system-design/problems/40-realtime-dashboard-metrics" className="content-internal-link">Real-Time Dashboard</Link> problem is the Grafana-style visualization layer.</p>
        </div>
      ),
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>Compression: delta and Gorilla encoding</h3>
          <p className="text-sm">Adjacent samples in a time series are often similar. Delta encoding stores the difference from the previous value instead of the full float. Timestamps with fixed scrape intervals compress further with delta-of-delta, so if every point is exactly 15s apart the delta-of-delta is zero and costs a single bit. Facebook&apos;s Gorilla paper applies XOR compression to floats, where similar consecutive values produce XOR results with long runs of leading and trailing zero bits that need not be stored. The paper reports an average of about 1.37 bytes per sample on Facebook&apos;s production data, so 1 to 2 bytes is a reasonable planning figure and real data with noisy values compresses worse.</p>

          <h3>Rollup Tier Design</h3>
          <p className="text-sm">Production systems rarely keep raw 1-second resolution forever. A typical tier ladder:</p>
          <CodeBlock language="text" code={`Raw (1s resolution)       retain 7 days      SSD hot tier
Rollup 1 (1min avg/max)   retain 90 days     SSD warm tier
Rollup 2 (1h avg/max)     retain 2 years     object storage / columnar
Rollup 3 (1d avg/max)     retain 5+ years    cold archive (Parquet)`} />
          <p className="text-sm">Background compaction jobs merge raw blocks into coarser buckets. Queries auto-select the finest tier that satisfies the requested time range, so dashboards for &quot;last 6 months&quot; hit hourly rollups rather than raw samples.</p>

          <h3>Prometheus Pull Model vs Push Gateway</h3>
          <p className="text-sm">Prometheus scrapes HTTP <code>/metrics</code> endpoints on a fixed interval (typically 15s). This gives uniform sampling and service discovery integration. Short-lived batch jobs cannot be scraped, so they push to a <strong>Pushgateway</strong>, which Prometheus then scrapes. The interview pitfall is that pushing every sample from every pod creates a single point of failure, so pull is preferred for long-running services.</p>

          <h3>Histograms and Percentile Estimation</h3>
          <p className="text-sm">Storing every request latency as a raw sample is expensive at high request rates. Histograms bucket values (<code>le=0.1</code>, <code>le=0.5</code>, <code>le=1.0</code> seconds) and increment counters per bucket. Percentiles are estimated from cumulative bucket counts, which is not exact but is stable under load. Choose bucket boundaries to match SLO thresholds (for example, 100ms, 300ms, and 1s for API latency).</p>

          <h3>TSDB vs Columnar Warehouse vs Search Index</h3>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>TSDB (Prometheus, InfluxDB, M3)</strong>: Low-latency range queries on metrics, but weak at ad-hoc SQL joins.</li>
            <li><strong>ClickHouse and BigQuery</strong>: Excellent for analytics over event tables with a time partition, at higher query latency but cheaper at petabyte scale.</li>
            <li><strong>Elasticsearch</strong>: Full-text log search with time filters, but not a replacement for numeric metric rollups at Prometheus scale.</li>
          </ul>
          <p className="text-sm">In interviews, route metrics dashboards to a TSDB, business analytics over click events to Kafka and a columnar warehouse, and grep-able logs to a search index. Many production stacks use all three with clear boundaries.</p>

          <h3>Capacity Sketch</h3>
          <p className="text-sm">10k pods x 500 metrics x 1 sample per 15s is roughly 333k samples per second. At ~2 bytes compressed per sample (optimistic), that is about 40 MB per minute raw (333k x 2 B x 60 s), and retention and cardinality multiply this quickly. Always estimate the <strong>active series count</strong> (unique metric and label combinations), not just the sample rate.</p>
        </div>
      ),
    },
  ],
};
