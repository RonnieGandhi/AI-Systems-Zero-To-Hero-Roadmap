import type { ConceptContent } from "@/content/content-types";
import { ContentTable, FlowList, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "Time-Series & Metrics Storage";
export const summary = "Design telemetry around series identity, event time, aggregation semantics, and retention. The hard limits are usually active-label combinations and query fan-out, not raw samples per second alone.";

const metricRows = [
  { type: "Counter", meaning: "A cumulative, normally increasing total such as requests_total", operation: "Use rate/increase over a window. Handle process resets and choose windows with enough samples", rollup: "Sum compatible counters across instances, then calculate rate. Do not sum rates blindly" },
  { type: "Gauge", meaning: "A sampled value that moves both ways, such as queue depth or temperature", operation: "Read latest, min, max, or average over a window. Define treatment of missing samples", rollup: "Retain min/max/avg as separate aggregates. Latest alone loses the interval's behavior" },
  { type: "Histogram / summary", meaning: "A distribution represented by bucket counts or quantile sketches", operation: "Estimate quantiles or latency SLO ratios from the distribution", rollup: "Add histogram bucket counts or merge compatible sketches. Never average percentiles" },
];

const storeRows = [
  { need: "Operational metrics and alerting", fit: "A TSDB with a series index, recent compressed blocks, recording rules, and rollup tiers", notFit: "Arbitrary entity updates or rich relational joins" },
  { need: "Exploratory business analytics", fit: "Partitioned columnar event storage with scans and grouping across many dimensions", notFit: "Assuming every metric query needs a separate metrics-specific engine" },
  { need: "Find individual requests, users, or error text", fit: "Logs or traces in a search/trace store, with metric exemplars linking back", notFit: "A request_id or user_id label on every metric series" },
  { need: "Exact accounting or audit", fit: "Durable facts and exact aggregation with replay and reconciliation", notFit: "Downsampled monitoring data as the financial source of truth" },
];

export const content: ConceptContent = {
  slug: "33-time-series-and-metrics-storage",
  title,
  summary,
  order: 33,
  sections: [
    {
      type: "section-1",
      title: "1. A series is metric name plus label set",
      icon: "🏷️",
      content: (
        <div className="stack-md">
          <p>A sample is a timestamp and value attached to a series such as <code>http_requests_total{"{service=\"checkout\",region=\"us-east\",status=\"500\"}"}</code>. Queries normally select a time range and label set, then aggregate. This favors sequential compressed blocks and a label index rather than a row for every mutable business entity.</p>
          <p>Storage cost follows <strong>active series</strong>, sample interval, and retention. If 100 services each emit the same metric for 5 regions and 20 status/route combinations, that one metric can produce 10,000 series per scrape interval. Adding <code>user_id</code> can multiply that by the active user population and churn old series out while continually creating new ones.</p>
          <p>Cardinality limits belong in instrumentation and ingestion: allow bounded dimensions, cap label length and new series per tenant, and reject or aggregate accidental IDs. Hashing a user ID reduces label length but does not reduce cardinality. Keep investigation identifiers in logs or traces and link representative examples instead.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Preserve the meaning of each measurement",
      icon: "📈",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Type", "Meaning", "Query rule", "Aggregation rule"]} rows={metricRows} />
          <p>A counter scraped every 15 seconds has samples at discrete times. A one-hour <code>rate()</code> does not contain 60 seconds of independent data. It estimates change over the selected window. After a process restart resets the counter, a reset-aware rate function treats the drop as a reset rather than negative traffic. Replication or retries can also duplicate samples, so ingestion needs a deduplication identity where exactness matters.</p>
          <p>Histogram percentiles are estimates constrained by bucket layout. Place boundaries around meaningful latency budgets, such as 100 ms, 300 ms, and 1 s. Remember that all observations above the highest finite bucket fall into <code>+Inf</code>. Increasing bucket count improves resolution but multiplies series by <code>le</code> labels. Native histograms or mergeable sketches change that trade-off, but the aggregation rule remains distribution-based.</p>
          <p>Rollups must retain what later queries need. An hourly average cannot reconstruct an hourly maximum or p99. Store sum and count for a later weighted average, min/max separately, and full bucket counts for histograms.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Build an ingestion path that can admit overload",
      icon: "📥",
      content: (
        <div className="stack-md">
          <FlowList items={[
            { title: "Collect consistently.", children: "Long-running services can expose /metrics for Prometheus scrapes. Remote agents and IoT fleets commonly push batches. Include timestamps, units, tenant identity, and bounded labels." },
            { title: "Buffer and authenticate.", children: "Batch samples, compress transport, apply tenant quotas, and acknowledge only according to the durability contract. A memory-only gateway buffer loses data on restart." },
            { title: "Index series separately from points.", children: "The label index finds series IDs. Compressed time blocks hold their samples. Avoid scanning every series for each dashboard." },
            { title: "Compact and expire.", children: "Merge recent blocks in the background, write rollups, enforce per-tier retention, and replicate according to the required availability." },
            { title: "Bound reads.", children: "Enforce time range, series count, sample count, and concurrency limits. Cache identical dashboard queries and precompute expensive recording rules." },
          ]} />
          <p>Prometheus pull gives scrape scheduling, target discovery, and target-health visibility. Push fits fleets behind gateways and jobs that cannot be scraped reliably. A Pushgateway is useful for specific batch-job cases, not a universal durable queue between every application and Prometheus.</p>
          <p>During overload, dropping low-priority metrics or increasing their interval can preserve critical alerts. Unbounded ingestion queues merely move memory pressure upstream. Monitor rejected series, dropped samples, queue age, compaction lag, and per-tenant consumption.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Decide what timestamps and late points mean",
      icon: "⏰",
      content: (
        <div className="stack-md">
          <p>Server-side metrics usually use the collector&apos;s disciplined clock. Device telemetry has event time from the device and receive time at ingestion. Keeping both exposes clock errors and delay. NTP helps but does not prove a remote timestamp is valid. Reject impossible future samples and apply a documented acceptance window for very old data.</p>
          <p>Late points create a policy decision. An append-only store may accept them into an older writable block. An already-produced dashboard rollup may need recomputation. For streaming aggregation, use a watermark plus allowed lateness and a correction path, rather than silently dropping every late event or leaving windows open forever.</p>
          <p>Duplicate delivery is common after collector or worker retries. Where exact sensor totals matter, deduplicate by a stable device/event identity or write an idempotent keyed measurement. Ordinary monitoring often tolerates approximate loss and duplication, but alert thresholds should reflect that choice.</p>
          <p><Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Stream Processing</Link> and <Link prefetch={false} href="/system-design/playbooks/event-time-and-aggregation" className="content-internal-link">Event-Time Aggregation</Link> cover watermarks and correction. <Link prefetch={false} href="/system-design/technologies/flink-for-event-time-state" className="content-internal-link">Flink</Link> is one implementation when stateful event-time processing belongs before storage.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Compression helps only after cardinality is controlled",
      icon: "🗜️",
      content: (
        <div className="stack-md">
          <p>Fixed scrape intervals make timestamp delta-of-delta encoding effective: a constant 15-second spacing has zero second difference. Similar consecutive floating-point values compress with Gorilla-style XOR encoding because leading and trailing zero runs can be omitted. Noisy values compress worse, and indexes, label dictionaries, WAL, metadata, and replication sit outside the per-sample figure.</p>
          <p>Consider 10,000 pods × 500 series per pod ÷ 15 seconds:</p>
          <FormulaList items={[
            { label: "Ingestion", formula: String.raw`\frac{10{,}000 \times 500}{15} \approx 333{,}333\ \text{samples/s}` },
            { label: "Compressed sample stream", formula: String.raw`333{,}333 \times 2\ \text{B} \approx 0.67\ \text{MB/s} \approx 57.6\ \text{GB/day}` },
            { label: "Seven-day sample payload", formula: String.raw`57.6 \times 7 \approx 403\ \text{GB}`, note: "Before indexes, metadata, WAL, rollups, replication, and headroom." },
          ]} />
          <p>Two bytes per sample is an optimistic planning assumption, not a universal guarantee. Also budget <strong>five million active series</strong> in this example. A compressed sample stream can look affordable while the series index and query working set exhaust RAM.</p>
          <p>Hot shards follow series distribution and query patterns as well as ingestion. Hashing series IDs spreads ordinary load, but one popular tenant dashboard can still fan out to many shards. Co-locating one time partition simplifies local range scans while making the newest partition write-hot. Production layouts balance both.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Retention is a query-resolution contract",
      icon: "🗄️",
      content: (
        <div className="stack-md">
          <p>Keep fine resolution only while users need fine-grained troubleshooting. One workable ladder is raw 1–15 second samples for 7 days, one-minute rollups for 90 days, and hourly aggregates for two years on cheaper columnar/object storage. These are product choices, not defaults. Alert rules and compliance may force different tiers.</p>
          <ContentTable headers={["Query", "Preferred source", "Reason"]} rows={[
            { query: "Current service health, last hour", source: "Recent raw blocks on SSD", reason: "Fine detection and low-latency range scans" },
            { query: "Capacity trend, last six months", source: "Hourly sum/count, min/max, and histogram rollups", reason: "Avoid scanning billions of raw samples per refresh" },
            { query: "One customer's exact request history", source: "Trace/log store keyed by request or tenant", reason: "Avoid high-cardinality metric labels and preserve individual evidence" },
          ]} />
          <p>Route a query to the coarsest tier that still satisfies its requested step and resolution. Align rollup boundaries with query windows, and record the source resolution so a chart does not imply precision that no longer exists. Downsampling deletes detail permanently. Object storage changes cost and latency, not that information loss.</p>
          <p><Link prefetch={false} href="/system-design/technologies/partitioned-and-analytical-stores" className="content-internal-link">Partitioned and Analytical Stores</Link> covers long-term event scans. <Link prefetch={false} href="/system-design/technologies/object-storage-and-edge" className="content-internal-link">Object Storage</Link> can hold immutable compacted blocks, but metadata listing, cache locality, and small-object overhead still need design.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Choose the store from the query, not the timestamp",
      icon: "🧭",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Need", "Good fit", "Do not assume"]} rows={storeRows} />
          <p>A timestamp alone does not justify a TSDB. PostgreSQL can handle modest telemetry with an appropriate time partition/index, and a columnar store may be simpler when the main workload is exploratory grouping over wide events. Specialized ingestion pays off when series lookups, high sustained writes, metric operators, and retention dominate.</p>
          <p>Top-K across millions of changing entities is a ranking problem, not a per-series range scan. Pre-aggregate counters or use an analytical/ranking system suited to that access path. Likewise, ad-hoc text filtering belongs in log search, not in an increasingly large metric label set.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/86-time-series-database" className="content-internal-link">Time-Series Database</Link> design goes into blocks and retention, <Link prefetch={false} href="/system-design/problems/39-distributed-metrics-aggregation" className="content-internal-link">Distributed Metrics Aggregation</Link> into multi-tenant ingestion, and <Link prefetch={false} href="/system-design/problems/40-realtime-dashboard-metrics" className="content-internal-link">Real-Time Dashboard Metrics</Link> into query delivery. <Link prefetch={false} href="/system-design/core-concepts/29-observability-and-distributed-tracing" className="content-internal-link">Observability</Link> explains why metrics, logs, and traces remain complementary.</p>
        </div>
      ),
    },
  ],
};
