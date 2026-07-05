import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Time-Series & Metrics Storage";
export const summary = "Purpose-built storage for timestamped measurements — counters, gauges, and histograms — with append-only ingestion, label cardinality discipline, rollup tiers, and retention policies tuned for observability and IoT workloads.";

const tableMetricTypes = [
  {
    type: "Counter",
    behavior: "Monotonically increases (requests_total)",
    query: "rate() over window → requests per second",
  },
  {
    type: "Gauge",
    behavior: "Up or down (queue_depth, CPU %)",
    query: "Instant value or avg over window",
  },
  {
    type: "Histogram",
    behavior: "Distribution of values (latency buckets)",
    query: "p50/p99 from cumulative bucket counts",
  },
];

const tableTradeoffs = [
  {
    benefit: "**Write-optimized ingestion** — millions of samples/sec via append-only paths and batch compression",
    cost: "**Poor fit for OLTP** — no arbitrary UPDATE/DELETE; point lookups by primary key are awkward",
  },
  {
    benefit: "**Cheap long retention** — rollups and columnar cold storage keep years of trends affordable",
    cost: "**Query flexibility limits** — ad-hoc joins across high-cardinality labels explode memory",
  },
];

const tableUsage = [
  {
    problem: "Service monitoring dashboard",
    usage: "Prometheus scrape + Grafana; 15-day hot retention, remote write to long-term store",
  },
  {
    problem: "IoT sensor fleet",
    usage: "Per-device timestamped readings; downsample raw 1s → 1min aggregates after 48 hours",
  },
  {
    problem: "Ad impression analytics",
    usage: "Counter + label dimensions (campaign, region); cardinality caps on user_id labels",
  },
  {
    problem: "SLO error budget tracking",
    usage: "Histogram of request latency; burn-rate alerts on 5m and 1h windows",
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
          <p className="text-sm mb-3">Metrics and IoT data are write-heavy, time-ordered, and rarely updated — a different shape than relational rows. We use time-series databases or columnar stores tuned for append and range queries.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">A storage and query engine optimized for time-ordered numeric samples — each point is a metric name, value, timestamp, and optional label set (tags).</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Ingest high-volume measurements cheaply, aggregate them over time windows, and alert when trends cross thresholds — without treating metrics like relational rows.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Infrastructure monitoring, application APM, IoT telemetry, business KPI dashboards, and capacity planning — not general user profile storage.</p>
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
              <p className="text-xs mt-1">Every sample is anchored to a timestamp; queries are range scans, not primary-key lookups.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🏷 Labels</p>
              <p className="text-xs mt-1">Dimensions like <code>service=api</code>, <code>region=us-east</code> — cardinality of label combinations drives memory cost.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📈 Aggregation</p>
              <p className="text-xs mt-1">Raw points are rarely queried forever; rollups (sum, avg, max) at 1m/5m/1h tiers shrink storage and query cost.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Don&apos;t put metrics in PostgreSQL at scale. Mention downsampling (raw → 1min → 1hr aggregates), retention tiers, and cardinality explosion from high-cardinality labels (user_id as a tag kills Prometheus).</p>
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
          <p className="text-sm mb-2">Time-series data has write-heavy append patterns and time-range queries — specialized stores beat general SQL. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Problems mention dashboards, SLIs/SLOs, metrics pipelines, IoT sensors, or &quot;billions of events per day&quot; with time-range queries.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Storing every CPU sample in PostgreSQL rows — INSERT storms and index bloat kill the database.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Write throughput and time-range aggregation — not ACID transactions or complex JOINs.</p>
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
          <p className="text-sm">Walk ingestion and query as interview steps. <strong>Step 1 — Ingest:</strong> agents push metrics with timestamp + tags. <strong>Step 2 — Buffer:</strong> batch writes to LSM or columnar chunks. <strong>Step 3 — Index tags:</strong> inverted index on labels for filter. <strong>Step 4 — Query:</strong> time-range scan + aggregation (sum, rate, histogram). <strong>Step 5 — Retention:</strong> downsample old data; state roll-up policy.</p>
          <AsciiDiagram diagram={diagram1} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Warn about label cardinality — high-cardinality tags (user_id on every metric) explode storage. Use bounded tags and aggregate at ingest.</p>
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
          <p className="text-sm mb-2">Tag cardinality, compression, and downsampling — characteristics we compare across TSDBs:</p>
          <ContentTable headers={["Metric Type", "Behavior", "Typical Query"]} rows={tableMetricTypes} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>Append-only writes</strong> — samples are inserted, rarely updated in place.</li>
            <li><strong>Compression</strong> — delta encoding and Gorilla-style algorithms exploit sequential timestamps.</li>
            <li><strong>Retention policies</strong> — raw 7–15 days, aggregated months/years at coarser resolution.</li>
            <li><strong>Pull vs push</strong> — Prometheus pulls from /metrics endpoints; InfluxDB and M3 use push ingest (Telegraf, remote write). M3 (Uber) shards time series across nodes with embedded etcd — mention when interviewer asks about Prometheus at multi-million-series scale.</li>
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
          <p className="text-sm mb-2">Optimized time-range queries trade general-purpose SQL flexibility — we state both:</p>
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
          <p className="text-sm mb-2">Cardinality explosion, hot shards on single metric, and query timeout — we name mitigations:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🏷 Label Cardinality Explosion</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A developer adds <code>user_id</code> as a metric label on HTTP requests. One million users → one million active time series; TSDB memory exhausts.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Cap label dimensions in code review; use logs or traces for high-cardinality IDs; aggregate before export; drop or hash labels at collection agent.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">📊 Querying Raw at Scale</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Dashboard queries 90 days of 1-second CPU samples per pod — billions of points scanned per refresh.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Pre-aggregate to 1m/5m rollups; query hot tier for recent detail, warm tier for historical trends; cache dashboard query results.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">⏰ Clock Skew &amp; Late Data</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> IoT devices with wrong clocks write samples into the future or distant past, corrupting rollups.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Reject samples outside acceptable window; use ingestion-time bucketing; reconcile with NTP on edge gateways.</p>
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
            <p className="text-xs text-muted mb-2">Top-K over millions of label combinations (e.g., &quot;hottest articles today&quot;) needs global sort/aggregate across series — most TSDBs are optimized for per-series range scans, not leaderboard queries. Use a columnar warehouse, Redis sorted sets, or a pre-aggregated counter store instead.</p>
            <span className="text-sm font-bold text-accent block mt-3 mb-2">🚫 Prefer OLTP or columnar analytics when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You need UPDATE/DELETE on individual business records.</li>
              <li>Queries join many entity types with arbitrary filters unrelated to time.</li>
              <li>Exact row-level audit trails matter — use event logs or OLTP, not downsampled metrics.</li>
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
          <p className="text-sm mb-2">Time-series connects to stream processing, observability metrics, and analytics write scaling:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>#20 Stream Processing Basics</strong> — real-time aggregation before samples land in TSDB.</li>
            <li><strong>#26 Probabilistic Data Structures</strong> — HyperLogLog for approximate unique counts.</li>
            <li><strong>#29 Observability &amp; Distributed Tracing</strong> — metrics complement traces and logs.</li>
            <li><strong>#86 Time-Series Database</strong> (problem) — full TSDB HLD with retention and query paths.</li>
            <li><strong>#39 Distributed Metrics Aggregation</strong> (problem) — multi-tenant metrics pipeline.</li>
            <li><strong>#40 Real-Time Dashboard</strong> (problem) — Grafana-style visualization layer.</li>
          </ul>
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
          <p className="text-sm">Adjacent samples in a time series are often similar. Delta encoding stores the difference from the previous value instead of the full float. Timestamps with fixed scrape intervals compress further with delta-of-delta (if every point is +15s apart, you store one constant). Facebook&apos;s Gorilla paper applies XOR compression to floats — similar values share leading zero bits — achieving roughly 1–2 bytes per sample in practice.</p>

          <h3>Rollup Tier Design</h3>
          <p className="text-sm">Production systems rarely keep raw 1-second resolution forever. A typical tier ladder:</p>
          <CodeBlock language="text" code={`Raw (1s resolution)     → retain 7 days   → SSD hot tier
Rollup 1 (1min avg/max) → retain 90 days  → SSD warm tier
Rollup 2 (1h avg/max)   → retain 2 years  → object storage / columnar
Rollup 3 (1d avg/max)   → retain 5+ years → cold archive (Parquet)`} />
          <p className="text-sm">Background compaction jobs merge raw blocks into coarser buckets. Queries auto-select the finest tier that satisfies the requested time range — dashboards for &quot;last 6 months&quot; hit hourly rollups, not raw samples.</p>

          <h3>Prometheus Pull Model vs Push Gateway</h3>
          <p className="text-sm">Prometheus scrapes HTTP <code>/metrics</code> endpoints on a fixed interval (typically 15s). This gives uniform sampling and service discovery integration. Short-lived batch jobs cannot be scraped — they push to a <strong>Pushgateway</strong>, which Prometheus then scrapes. Interview pitfall: pushing every sample from every pod creates a single point of failure; pull is preferred for long-running services.</p>

          <h3>Histograms and Percentile Estimation</h3>
          <p className="text-sm">Storing every request latency as a raw sample is expensive at billions of QPS. Histograms bucket values (<code>le=0.1</code>, <code>le=0.5</code>, <code>le=1.0</code> seconds) and increment counters per bucket. Percentiles are estimated from cumulative bucket counts — not exact, but stable under load. Choose bucket boundaries to match SLO thresholds (e.g., 100ms, 300ms, 1s for API latency).</p>

          <h3>TSDB vs Columnar Warehouse vs Search Index</h3>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>TSDB (Prometheus, InfluxDB, M3)</strong>: low-latency range queries on metrics; weak at ad-hoc SQL joins.</li>
            <li><strong>ClickHouse / BigQuery</strong>: excellent for analytics over event tables with time partition; higher query latency, cheaper at petabyte scale.</li>
            <li><strong>Elasticsearch</strong>: full-text log search with time filters; not a replacement for numeric metric rollups at Prometheus scale.</li>
          </ul>
          <p className="text-sm">In interviews, metrics dashboards → TSDB; business analytics over click events → Kafka + columnar warehouse; grep-able logs → search index. Many production stacks use all three with clear boundaries.</p>

          <h3>Capacity Sketch</h3>
          <p className="text-sm">10k pods × 500 metrics × 1 sample/15s ≈ 333k samples/sec. At ~2 bytes compressed per sample (optimistic), that is ~600 MB/min raw — retention and cardinality multiply this quickly. Always estimate <strong>active series count</strong> (unique metric+label combinations), not just sample rate.</p>
        </div>
      ),
    },
  ],
};
