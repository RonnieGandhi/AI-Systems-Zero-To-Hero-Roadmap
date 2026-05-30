import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2, diagram3 } from "./ascii";

export const title = "Time Series & Metrics Storage";
export const summary =
  "Operational metrics are append-only time-stamped samples keyed by metric name and labels—ingested at high volume, downsampled for retention, and queried for dashboards, SLOs, and alerts.";

const tableModel = [
  {
    concept: "Metric name",
    mechanic: "Logical measure (http_requests_total, cache_hit_ratio).",
    role: "Groups all series for one measure; must stay low-cardinality.",
  },
  {
    concept: "Labels (dimensions)",
    mechanic: "Key-value tags (service, region, status_code).",
    role: "Slice and filter; each unique combination is a new series—cardinality driver.",
  },
  {
    concept: "Sample",
    mechanic: "Numeric value + Unix timestamp (sometimes histogram buckets).",
    role: "Point-in-time observation; stored in compressed columnar blocks.",
  },
];

const tableStorageTiers = [
  {
    tier: "Hot (raw)",
    retention: "Hours to ~15 days",
    resolution: "10s–1m",
    use: "Real-time alerts, incident triage, autoscaling signals",
  },
  {
    tier: "Warm (rollups)",
    retention: "30–90 days",
    resolution: "5m–1h aggregates",
    use: "Weekly SLO reviews, capacity planning",
  },
  {
    tier: "Cold (object store)",
    retention: "Years",
    resolution: "Daily or pre-aggregated",
    use: "Compliance, long-term trend analysis, ML feature backfill",
  },
];

const tableUsage = [
  {
    system: "API gateway SLOs",
    stack: "Prometheus scrape + Alertmanager",
    rationale: "Track p99 latency and 5xx rate per route; burn-rate alerts on multi-window SLOs.",
  },
  {
    system: "Kubernetes cluster health",
    stack: "DaemonSet agent → remote write → TSDB",
    rationale: "Pod CPU/memory saturation metrics drive HPA and node pool scaling.",
  },
  {
    system: "Business KPI dashboards",
    stack: "Event stream → rollup job → OLAP / TSDB",
    rationale: "Orders-per-minute by region needs downsampled series, not raw clickstream logs.",
  },
];

const tableTradeoffs = [
  {
    benefit:
      "**Fast incident detection** (sub-minute alerts on golden signals: latency, traffic, errors, saturation)",
    cost: "**Cardinality explosions** (unbounded label values like user_id destroy TSDB performance)",
  },
  {
    benefit:
      "**Cheap long retention via rollups** (keep years of trends at 1h resolution)",
    cost: "**Loss of drill-down precision** (raw points discarded—cannot recompute rare spikes)",
  },
  {
    benefit:
      "**Uniform query language** (PromQL-style rates, histogram quantiles across services)",
    cost: "**Ingestion pipeline ops** (agents, remote write backpressure, compaction jobs)",
  },
];

const promqlExamples = `# Request rate (5m window)
sum(rate(http_requests_total{service="checkout"}[5m])) by (status_code)

# p99 latency from histogram
histogram_quantile(0.99,
  sum(rate(http_request_duration_seconds_bucket[5m])) by (le)
)

# SLO burn: elevated 5xx share
sum(rate(http_requests_total{status_code=~"5.."}[1h]))
/
sum(rate(http_requests_total[1h])) > 0.01`;

const cardinalityRules = `SAFE labels (low cardinality):
  service, region, env, http_route_template, status_class

DANGEROUS labels (avoid on high-QPS metrics):
  user_id, request_id, email, unbounded URL paths

Rule of thumb:
  series_count ≈ metrics × product(label cardinalities)
  50 metrics × 2k pods × 10 routes = 1M active series (plan shards)`;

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
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">
                A time-series database (TSDB) stores numeric measurements indexed by time and dimensional labels,
                optimized for append-heavy writes and range queries—not OLTP transactions.
              </p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">
                Power observability: live dashboards, alerting, capacity planning, and SLO/error-budget tracking.
              </p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">
                Infrastructure monitoring (Prometheus ecosystem), APM metrics, IoT telemetry, and business KPI
                time series.
              </p>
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
          <p className="text-sm text-muted mb-2">How should I think about metrics in architecture diagrams?</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📊 Metrics ≠ logs</p>
              <p className="text-xs mt-1">
                Metrics are pre-aggregated numbers over time; logs are discrete events. Use metrics for “is it
                bad?” and logs/traces for “why?”
              </p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🏷️ Labels are schema</p>
              <p className="text-xs mt-1">
                Every new label value creates storage and query cost. Treat label design as schema design with
                cardinality budgets.
              </p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📉 Rollups are mandatory</p>
              <p className="text-xs mt-1">
                Raw retention is expensive; production systems tier data into coarser resolutions automatically.
              </p>
            </div>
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
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">
                You promise availability/latency SLOs, run autoscaling, or operate multi-tenant platforms where
                blind spots cause outages.
              </p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">
                Guessing capacity, alert fatigue from log greps, and TSDB meltdown from high-cardinality labels.
              </p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">
                Fast range queries, efficient compression, and deterministic alert rules on golden signals.
              </p>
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
          <p className="text-sm">End-to-end metrics path:</p>
          <AsciiDiagram diagram={diagram1} />
          <p className="text-sm text-muted">Why cardinality matters:</p>
          <AsciiDiagram diagram={diagram2} />
          <p className="text-sm text-muted">Retention ladder:</p>
          <AsciiDiagram diagram={diagram3} />
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Concept", "Mechanic", "Role"]} rows={tableModel} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-4">
            <li><strong>Storage tiers</strong>:</li>
          </ul>
          <ContentTable
            headers={["Tier", "Typical retention", "Resolution", "Primary use"]}
            rows={tableStorageTiers}
          />
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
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
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">💥 Cardinality Storm</span>
            <p className="text-xs text-muted mt-1 mb-2">
              <strong>Problem:</strong> Engineer adds <code>user_id</code> label to a high-QPS counter—series
              count explodes, ingestion lag grows, queries timeout.
            </p>
            <p className="text-xs">
              <strong>Mitigation:</strong> Label allow-lists in CI, recording rules that aggregate away unsafe
              dimensions, and per-tenant series quotas.
            </p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">📥 Ingestion Backpressure</span>
            <p className="text-xs text-muted mt-1 mb-2">
              <strong>Problem:</strong> Traffic spike doubles sample rate; remote-write queue drops samples—alerts
              show false negatives during the incident you needed them most.
            </p>
            <p className="text-xs">
              <strong>Mitigation:</strong> Horizontal ingesters, headroom on write path, and critical alerts on
              scrape failures / lag metrics.
            </p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">⏱️ Misleading Aggregates</span>
            <p className="text-xs text-muted mt-1 mb-2">
              <strong>Problem:</strong> Alert on <code>avg</code> latency hides tail spikes; SLO appears green while
              users suffer p99 regressions.
            </p>
            <p className="text-xs">
              <strong>Mitigation:</strong> Use histograms + quantiles; alert on burn rates and tail latencies, not
              means alone.
            </p>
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
          <ContentTable headers={["System", "Typical stack", "Rationale"]} rows={tableUsage} />
        </div>
      ),
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Add TSDB to your HLD when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You define SLOs (availability, latency) that must be measured continuously.</li>
              <li>Autoscaling or paging depends on real-time saturation signals.</li>
              <li>Operators need sub-minute detection—not post-hoc log analysis.</li>
            </ul>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent block mb-2">⏭️ Defer dedicated TSDB when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>Early prototype with negligible traffic—cloud provider basic metrics may suffice briefly.</li>
              <li>Workload is batch-only with no online serving path to protect.</li>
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
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Observability & Distributed Tracing</strong>: Metrics are one pillar; traces/logs complete the story.</li>
            <li><strong>Back-of-the-Envelope Estimation</strong>: Size ingestion QPS and retention storage before picking TSDB scale.</li>
            <li><strong>Kafka Architecture and Guarantees</strong>: Metrics pipelines often land on buses before TSDB write.</li>
            <li><strong>Circuit Breaker, Retries, and Bulkheads</strong>: Alerting should fire when failure isolation degrades.</li>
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
          <h3>PromQL-Style Query Patterns</h3>
          <p className="text-sm">
            In interviews, naming <code>rate()</code>, <code>histogram_quantile</code>, and label aggregation shows
            you have operated real monitoring—not just drawn a Grafana box.
          </p>
          <CodeBlock language="text" code={promqlExamples} />
          <h3>Cardinality Budget Checklist</h3>
          <CodeBlock language="text" code={cardinalityRules} />
        </div>
      ),
    },
  ],
};
