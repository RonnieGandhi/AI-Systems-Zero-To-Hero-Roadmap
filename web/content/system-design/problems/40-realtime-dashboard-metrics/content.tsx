import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Active dashboards", calculation: "Given", value: "50K" },
  { metric: "Panels per dashboard (avg)", calculation: "Given", value: "10" },
  { metric: "Dashboard views / day", calculation: "Given", value: "2M" },
  { metric: "Queries / sec (peak)", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "50K" },
  { metric: "Avg query response time", calculation: "Given", value: "500 ms" },
  { metric: "Dashboard definitions storage", calculation: "Given", value: "< 1 GB (JSON configs)" },
];

const dashboardCrud = `POST /api/v1/dashboards      ← Create dashboard
GET /api/v1/dashboards/{id}   ← Get dashboard config
PUT /api/v1/dashboards/{id}   ← Update dashboard
DELETE /api/v1/dashboards/{id}`;

const queryData = `POST /api/v1/query
{
  "datasource": "prometheus",
  "query": "rate(http_requests_total{service='user-service'}[5m])",
  "from": "2026-03-14T04:00:00Z",
  "to": "2026-03-14T10:00:00Z",
  "interval": "1m"
}
→ { "data": [{"timestamp": 1710320000, "value": 342.5}, ...] }`;

const pgSchema = `CREATE TABLE dashboards (
    dashboard_id    UUID PRIMARY KEY,
    org_id          UUID NOT NULL,
    title           VARCHAR(256),
    config          JSONB NOT NULL,
    version         INT DEFAULT 1,
    created_by      UUID,
    updated_at      TIMESTAMP,
    INDEX idx_org (org_id)
);

CREATE TABLE dashboard_versions (
    dashboard_id    UUID,
    version         INT,
    config          JSONB,
    updated_by      UUID,
    updated_at      TIMESTAMP,
    PRIMARY KEY (dashboard_id, version)
);`;



const commonApiErrors = buildApiErrors(["search"], []);
export const content: ProblemContent = {
  slug: "40-realtime-dashboard-metrics",
  category: "observability-devops",
  difficulty: "medium",
  companies: ["Datadog","Uber","Grafana","AWS"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["20-stream-processing-basics","33-time-series-and-metrics-storage","03-network-protocols-http-grpc-websocket-dns","12-caching-patterns-and-invalidation"],
  seniorDepth: {
  "slug": "40-realtime-dashboard-metrics",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Dashboard config in PostgreSQL, Query Proxy with Redis cache, panel queries to Prometheus/ClickHouse. Nail query dedup when 100 users view same dashboard.",
    "arch50": "Add WebSocket push for auto-refresh, downsampling by time range, and per-panel timeout isolation.",
    "arch75": "Staff: 50K queries/sec peak, materialized views for hot dashboards, and alert evaluation sharing query path."
  },
  "preamble": {
    "prompt": "Design a real-time metrics dashboard system like Grafana or Datadog dashboards. Users create dashboards with multiple panels, query time-series data sources, auto-refresh, and get sub-second panel updates during incidents.",
    "clarifyingQuestions": [
      {
        "question": "How many concurrent dashboard viewers and queries/sec?",
        "why": "50K queries/sec peak with 50K active dashboards drives Query Proxy cache hit ratio."
      },
      {
        "question": "Poll or WebSocket for auto-refresh?",
        "why": "Poll multiplies queries; WebSocket push from server after cache refresh is more efficient."
      },
      {
        "question": "Data sources — single TSDB or federated?",
        "why": "Query Proxy routes to Prometheus, ClickHouse, etc. — each has different optimal time range."
      },
      {
        "question": "Alert rules on same metrics as dashboards?",
        "why": "HI pattern: alerts are scheduled queries — share query engine and cache."
      }
    ],
    "inScope": [
      "WebSocket push",
      "Materialized view refresh",
      "Time-range queries",
      "Downsampling for display",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Application instrumentation SDK design",
      "Full distributed tracing system (#33)",
      "On-call paging and escalation policy (#37)"
    ],
    "assumptions": [
      "50K active dashboards, 10 panels avg, 2M views/day",
      "50K queries/sec peak during incidents",
      "Panel render target < 3 sec total; individual query < 500ms",
      "Auto-refresh intervals: 10s–5min configurable"
    ]
  },
  "probes": [
    {
      "question": "How does WebSocket push work for dashboard auto-refresh?",
      "answer": "Client opens WebSocket to Dashboard Service on load. Server schedules refresh per dashboard interval (e.g., 30s). On tick: Query Proxy fetches all panel queries (parallel), caches results, pushes JSON update over WebSocket. One backend fetch serves all connected viewers of that dashboard — not N polls per viewer. On reconnect: full snapshot then incremental. Heartbeat 30s; stale connection cleanup. Alternative: SSE for one-way push if no bidirectional needed.",
      "level": "senior"
    },
    {
      "question": "How does query caching prevent thundering herd?",
      "answer": "Cache key = hash(datasource + query + time_range + step). TTL = dashboard refresh_interval. 100 engineers viewing 'Production Overview' during incident → 1 query to Prometheus, 99 cache hits. Query Proxy also dedupes in-flight: singleflight pattern — concurrent identical queries share one backend call. Critical during outages when everyone opens the same dashboard.",
      "level": "senior"
    },
    {
      "question": "How do time-range queries pick resolution?",
      "answer": "Last 1h → 10s step (raw). Last 24h → 1m step. Last 30d → 1h step (downsampled tier). Query Proxy rewrites PromQL/data source query with appropriate step before sending. Prevents scanning billions of raw points for 30-day view. Aligns with rollup storage in #39. Max data points per panel ~1000 for render performance.",
      "level": "senior"
    },
    {
      "question": "What are materialized views for hot dashboards?",
      "answer": "Pre-compute popular panel queries every 30s via background job (recording rules or continuous query). Store in Redis/materialized table. 'Executive Overview' dashboard always hits pre-computed results — sub-100ms even under load. Trade-off: staleness up to refresh interval; acceptable for KPI walls. Invalidate on deploy of new panel definition.",
      "level": "staff"
    },
    {
      "question": "How does downsampling work for display?",
      "answer": "Client receives max 1000 points per panel regardless of range. Server-side LTTB (Largest-Triangle-Three-Buckets) or simple min/max/avg bucketing preserves visual shape. Don't send 86K raw points for 24h at 1s resolution — wastes bandwidth and chokes chart.js. For anomaly detection overlays, server can include max spike in each bucket.",
      "level": "staff"
    },
    {
      "question": "What breaks first when everyone opens dashboards during an outage?",
      "answer": "Query Proxy → Prometheus/ClickHouse overload. 10K users × 10 panels × immediate refresh = 100K queries if uncached. Fix: aggressive query cache (30s TTL); singleflight; per-user rate limit; return stale data with warning banner; pre-materialized incident dashboards. HI: read path scales independently from write path.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Poll + Grafana fork",
      "description": "Dashboard JSON in PostgreSQL. Browser polls each panel every 30s. Direct queries to Prometheus. Works for small teams.",
      "components": [
        "PostgreSQL configs",
        "Client polling",
        "Prometheus direct"
      ],
      "trigger": "Incident: 500 users poll same dashboard → Prometheus OOM"
    },
    {
      "phase": "Phase 2 — Query Proxy + cache",
      "description": "Central Query Proxy with Redis cache and singleflight. WebSocket push for refresh. Multi-datasource routing. Panel-level timeout isolation.",
      "components": [
        "Query Proxy",
        "Redis query cache",
        "WebSocket refresh",
        "Datasource router"
      ],
      "trigger": "50K queries/sec; need sub-500ms for 30-day ranges"
    },
    {
      "phase": "Phase 3 — Enterprise dashboards",
      "description": "Materialized views for top dashboards. Downsampling in proxy. Alert evaluator shares query engine. Federated queries across regions. Dashboard versioning with optimistic lock.",
      "components": [
        "Materialized panels",
        "LTTB downsampling",
        "Shared alert queries",
        "Version control"
      ],
      "trigger": "Cross-region teams need unified incident view"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Full dashboard render p99",
        "target": "< 3 sec",
        "rationale": "All panels parallel; slowest panel dominates"
      },
      {
        "metric": "Single panel query p99",
        "target": "< 500ms",
        "rationale": "Includes cache miss path to TSDB"
      },
      {
        "metric": "Query cache hit ratio",
        "target": "> 80% during incidents",
        "rationale": "Below 50% means backend overload imminent"
      },
      {
        "metric": "Dashboard service availability",
        "target": "99.99%",
        "rationale": "Primary incident response tool"
      }
    ],
    "incidents": [
      {
        "scenario": "Prometheus down during outage",
        "detection": "Query Proxy 5xx to datasource; panels show error state",
        "mitigation": "Serve stale cache with timestamp warning; failover to replica TSDB; partial dashboard render"
      },
      {
        "scenario": "Cache stampede on new incident dashboard",
        "detection": "Cache hit ratio drops to 0%; identical queries flood backend",
        "mitigation": "Singleflight; warm cache on dashboard publish; increase TTL temporarily"
      },
      {
        "scenario": "Runaway query — one panel scans 90 days raw",
        "detection": "Single query runs 5 min; blocks thread pool",
        "mitigation": "30s query timeout per panel; auto-increase step for long ranges; complexity limits"
      }
    ],
    "costDrivers": [
      "Redis query cache memory: popular queries × result size",
      "TSDB read load: cache miss rate × 50K QPS",
      "WebSocket connections: 10K concurrent viewers"
    ],
    "multiRegion": "Dashboard configs replicated globally. Query Proxy routes to nearest TSDB replica. Materialized views per region; federated query for global SLO dashboard."
  }
} as any,
  title: "Design a Real-time Dashboard and Metrics System",
  order: 40,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Ask what &apos;real-time&apos; means — sub-second or sub-minute. You&apos;ll want live metric ingestion, rolling aggregations, and WebSocket push to dashboard clients.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: distinguish this from #39 (metrics infra) — here you&apos;re designing the dashboard product on top.</p>
          </div>
          <ul>
          <li><strong>Create dashboards</strong>: Users create dashboards with multiple panels</li>
          <li><strong>Widget types</strong>: Line charts, bar charts, pie charts, heatmaps, tables, single-stat, alerts</li>
          <li><strong>Data sources</strong>: Query from Prometheus, ClickHouse, Elasticsearch, PostgreSQL, custom APIs</li>
          <li><strong>Auto-refresh</strong>: Dashboards auto-refresh at configurable intervals</li>
          <li><strong>Templating</strong>: Dashboard variables (dropdown for service name, region)</li>
          <li><strong>Alerting</strong>: Define alert rules; trigger notifications when thresholds breached</li>
          <li><strong>Sharing</strong>: Share dashboards via link; embed in other tools</li>
          <li><strong>Annotations</strong>: Mark events on time-series charts</li>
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
          <p>Dashboard refresh under a few seconds and graceful degradation when backends lag. Read-heavy with bursty write spikes during incidents.</p>
          <ul>
          <li><strong>Low Latency</strong>: Dashboard renders all panels in &lt; 3 seconds</li>
          <li><strong>High Availability</strong>: 99.99%: dashboards used for incident response</li>
          <li><strong>Concurrent Users</strong>: Support 10K users viewing dashboards simultaneously</li>
          <li><strong>Scalability</strong>: Thousands of dashboards, each querying billions of data points</li>
          <li><strong>Responsive</strong>: Work on desktop and mobile</li>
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
          <p>Concurrent dashboard viewers × metric cardinality sizes your aggregation layer and WebSocket fan-out.</p>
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
            We stream metric updates through a processing layer, pre-aggregate rollups at ingest (1-minute buckets), and push deltas to subscribed dashboard clients over WebSocket. Separate the query proxy (dedup identical panel queries) from the time-series backends — 100 users viewing the same incident dashboard should not multiply Prometheus load.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: define &quot;real-time&quot; — sub-second push vs 30s refresh changes whether you need Flink or polling is enough.</p>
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
          <p>Walk from metric emit to chart update on the browser. Pre-aggregation saves repeated full scans.</p>
          <section>
            <h3>Query Proxy: The Performance Layer</h3>
            <CodeBlock language="text" code={`Query Proxy:
  1. Parse dashboard template variables
  2. Route to correct data source
  3. Check query cache (Redis): same query within last 30s → return cached
  4. If cache miss → execute query against data source
  5. Apply transformations
  6. Cache result with TTL = refresh_interval
  7. Return to frontend

Query caching is critical: 100 users viewing the same dashboard = 100 identical queries
With caching: 1 query to backend, 99 served from cache`} />
          </section>
          <section>
            <h3>Dashboard Definition Model</h3>
            <CodeBlock language="json" code={`{
  "dashboard_id": "dash-uuid",
  "title": "Production Overview",
  "variables": [
    {"name": "service", "type": "query", "query": "label_values(service_name)"}
  ],
  "panels": [
    {
      "panel_id": 1,
      "title": "Request Rate",
      "type": "timeseries",
      "datasource": "prometheus",
      "query": "rate(http_requests_total{service=\"$service\"}[5m])",
      "interval": "1m",
      "position": {"x": 0, "y": 0, "w": 12, "h": 8}
    }
  ]
}`} />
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
          <p>Show subscribe and snapshot APIs — late joiners need an initial state plus live stream.</p>
          <section>
            <h3>Dashboard CRUD</h3>
            <CodeBlock language="http" code={dashboardCrud} />
          </section>
          <section>
            <h3>Query Data for Panel</h3>
            <CodeBlock language="http" code={queryData} />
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
            <h3>PostgreSQL: Dashboard Definitions</h3>
            <CodeBlock language="sql" code={pgSchema} />
          </section>
          <section>
            <h3>Redis: Query Cache</h3>
            <CodeBlock language="text" code={`Key:    query_cache:{hash(datasource + query + time_range)}
Value:  compressed JSON result
TTL:    30 seconds (or dashboard refresh interval)`} />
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
            { concern: "Data source down", solution: "Show stale cached data with 'Data source unavailable' warning" },
            { concern: "Query timeout", solution: "30-second timeout; show partial results or error per panel" },
            { concern: "Dashboard store down", solution: "Read from PostgreSQL replica; dashboard configs are small and cacheable" },
            { concern: "Concurrent dashboard edits", solution: "Optimistic locking (version field)" },
            { concern: "Query abuse", solution: "Per-user query rate limiting; max query complexity limits" },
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
            <h3>Dashboard Stampede: Incident Causes Everyone to Open Dashboards</h3>
            <CodeBlock language="text" code={`500 engineers open the same dashboard → 5000 queries fired simultaneously!

Solutions:
  1. Query result caching ⭐: First request cache miss → 1 backend query; rest cached
  2. Request coalescing (singleflight): In-flight queries wait, don't duplicate
  3. Auto-refresh stagger: Add random jitter to refresh intervals
  4. Pre-computed dashboards for P0 incidents`} />
          </section>
          <section>
            <h3>Data Source Timeout: Panel Shows Error While Others Load</h3>
            <CodeBlock language="text" code={`Bad UX: Entire dashboard waits for the slowest panel → 30s to load

Solution: Independent panel loading ⭐
  Each panel queries independently (parallel)
  Panels with fast sources render immediately
  Slow panels show "Loading..." then result or timeout`} />
          </section>
          <section>
            <h3>Alert Evaluation: Avoiding False Positives</h3>
            <CodeBlock language="text" code={`Rule: "Alert if error rate > 5% for 5 minutes"

State machine: OK → (breached) → PENDING → (for duration) → FIRING → (normal) → OK

Hysteresis: fire at 5%, resolve at 3% → prevents flapping`} />
          </section>

          <section>
            <h3>Multi-Region Federated Queries</h3>
            <p>
              Dashboards often span regional TSDB shards. Query proxy fans out to each region, merges series by
              timestamp, and caches the merged result — accept 30–60s staleness for global views during incidents.
              Keep panel-level timeouts so one slow region does not blank the entire board.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Separate dashboard rendering (WebSocket push to… (5 min)</li>
                <li>Pre-aggregate common queries at ingest (1-minute… (6 min)</li>
                <li>Push live updates via WebSocket subscriptions keyed by… (5 min)</li>
                <li>Cache query results with TTL and singleflight… (5 min)</li>
                <li>Load each panel independently with per-panel timeouts (4 min)</li>
              </ul>
            </li>
              <li>Separate dashboard rendering (WebSocket push to browsers) from metric storage (time-series DB) — they scale independently.</li>
              <li>Pre-aggregate common queries at ingest (1-minute rollups) so dashboard panels query pre-computed buckets, not raw samples.</li>
              <li>Push live updates via WebSocket subscriptions keyed by dashboard ID — clients receive delta refreshes, not full re-queries.</li>
              <li>Cache query results with TTL and singleflight coalescing so 500 engineers opening the same incident dashboard share one backend query.</li>
              <li>Load each panel independently with per-panel timeouts — fast panels render immediately while slow data sources show loading states.</li>
              <li>Implement alert evaluation as a state machine (OK → PENDING → FIRING) with hysteresis to prevent flapping on noisy metrics.</li>
              <li>Add random jitter to auto-refresh intervals so all clients don't hit the backend on the same second.</li>
              <li>Common pitfall: letting every dashboard viewer trigger a fresh backend query on each refresh — the query stampede during incidents takes down the metrics store.</li>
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
          <p>Push vs poll dashboards, pre-aggregation windows, and storage for historical drill-down.</p>
          <section>
            <h3>Server-Side vs Client-Side Rendering</h3>
            <ContentTable
              headers={["Approach", "Interactivity", "Server Load", "Large Dataset Handling"]}
              rows={[
                { approach: "Client-side (Grafana) ⭐", interactivity: "Rich (zoom, hover, pan)", server: "Reduced load", large: "Browser chokes on big data" },
                { approach: "Server-side (image-based)", interactivity: "None (static image)", server: "Higher load", large: "Fast (renders on server)" },
              ]}
            />
          </section>
        </div>
      ),
    },
  ],
};
