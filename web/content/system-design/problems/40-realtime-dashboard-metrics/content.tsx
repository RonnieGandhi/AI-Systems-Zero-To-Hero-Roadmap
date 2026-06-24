import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";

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



const commonApiErrors = buildApiErrorsForProblem("40-realtime-dashboard-metrics");
export const content: ProblemContent = {
  slug: "40-realtime-dashboard-metrics",
  title: "Design a Real-time Dashboard and Metrics System",
  order: 40,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Dashboard renders all panels in &lt; 3 seconds</li>
          <li><strong>High Availability</strong>: 99.99%: dashboards used for incident response</li>
          <li><strong>Concurrent Users</strong>: Support 10K users viewing dashboards simultaneously</li>
          <li><strong>Scalability</strong>: Thousands of dashboards, each querying billions of data points</li>
          <li><strong>Responsive</strong>: Work on desktop and mobile</li>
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
            <h3>Interview Walkthrough</h3>
            <ul>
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
