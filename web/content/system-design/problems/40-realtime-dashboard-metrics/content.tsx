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
  "preamble": {
    "prompt": "Design Real-time Dashboard and Metrics System.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: WebSocket push, Materialized view refresh, Time-range queries?",
        "why": "Forces scope negotiation — senior candidates trim before drawing boxes."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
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
      "Clarify scale (DAU, QPS, data volume) for realtime dashboard metrics in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design WebSocket push?",
      "answer": "WebSocket push: shard gateways by user_id hash; sticky sessions or shared pub/sub for cross-node delivery. Heartbeat 30s, offline TTL 2.5× interval. Per-conversation sequence numbers for ordering + gap fetch. Offline: persist to inbox queue, push on reconnect. Group fan-out: write once to Kafka, N delivery workers.",
      "level": "senior"
    },
    {
      "question": "How would you design materialized view refresh?",
      "answer": "materialized view refresh: event log = source of truth; projections rebuild read models async. CQRS separates write model from query-optimized views. Snapshots every N events for fast rebuild. Sagas for multi-step workflows with compensation steps. Version events for temporal \"as-of\" queries.",
      "level": "senior"
    },
    {
      "question": "How would you design time-range queries?",
      "answer": "time-range queries: When designing time-range queries in realtime dashboard metrics, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare time-range queries to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design downsampling for display?",
      "answer": "downsampling for display: inject trace_id/span_id at gateway (W3C Trace Context). Head sampling for volume control; tail sampling keeps errors and high-latency traces. Collector assembles spans by trace_id — buffer until root completes or 30s timeout. Store in columnar DB; index by service + duration. Never log PII in span tags.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "Consumer lag and state backend size — partition skew leaves hot keys processing 10× events while others idle. Checkpoint duration exceeds interval, so recovery never catches up. Fix: rebalance partitions, increase parallelism on hot operators, tune RocksDB compaction, and alert on lag p99 before SLO breach.",
      "level": "senior"
    },
    {
      "question": "How do you roll out a schema or API change without downtime?",
      "answer": "Expand → dual-write/dual-read → backfill → contract. For realtime dashboard metrics: version APIs (v1/v2 parallel), feature-flag new paths, maintain backward compatibility for in-flight clients. Database: add nullable column first, backfill async, then enforce NOT NULL in phase 2. Rollback plan: flip flag off within 5 minutes.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core realtime dashboard metrics flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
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
