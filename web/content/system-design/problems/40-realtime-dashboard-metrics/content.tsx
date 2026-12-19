import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList } from "@/content/components";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Active dashboards", calculation: "Given", value: "50K" },
  { metric: "Panels per dashboard (avg)", calculation: "Given", value: "10" },
  { metric: "Dashboard views / day", calculation: "Given", value: "2M" },
  { metric: "Panel queries / sec (peak)", calculation: "50K active dashboards x 10 panels ÷ 10 sec refresh = 50K QPS planning ceiling", value: "50K" },
  { metric: "Panel query p99 target", calculation: "Given", value: "500 ms" },
  { metric: "Dashboard definitions storage", calculation: "Given", value: "< 1 GB (JSON configs)" },
];

const dashboardApiSignatures = `// Real-time Dashboard Service Control Plane and Ingress Interfaces

export type DashboardId = string;
export type OrganizationId = string;
export type IsoTimestamp = string;

export type PanelType = "timeseries" | "stat" | "gauge" | "table" | "heatmap" | "alert_list";
export type DataSourceType = "prometheus" | "clickhouse" | "elasticsearch" | "postgresql" | "custom_api";

export interface PanelPosition {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PanelDefinition {
  panelId: number;
  title: string;
  type: PanelType;
  datasource: DataSourceType;
  query: string;
  interval: string;
  position: PanelPosition;
  thresholds?: Array<{ value: number; color: string }>;
}

export interface QueryVariable {
  name: string;
  type: "query";
  query: string;
  currentValue?: string;
}

export interface CustomVariable {
  name: string;
  type: "custom";
  options: string[];
  currentValue?: string;
}

export interface ConstantVariable {
  name: string;
  type: "constant";
  value: string;
  currentValue?: string;
}

export type DashboardVariable = QueryVariable | CustomVariable | ConstantVariable;

export interface DashboardConfig {
  dashboardId: string;
  orgId: string;
  title: string;
  version: number;
  variables: DashboardVariable[];
  panels: PanelDefinition[];
  refreshIntervalSec: number;
}

export interface MetricDataPoint {
  timestamp: number; // Unix epoch seconds
  value: number;
}

export interface TimeSeriesResult {
  metricName: string;
  labels: Record<string, string>;
  points: MetricDataPoint[];
}

export interface QueryRequest {
  datasource: DataSourceType;
  query: string; // Read-only query expression validated by the datasource adapter
  from: IsoTimestamp;
  to: IsoTimestamp;
  interval: string;
  maxDataPoints?: number;
}

export interface QueryResponse {
  status: "success" | "error";
  series: TimeSeriesResult[];
  cached: boolean;
  executionTimeMs: number;
  error?: { code: string; message: string };
}

export interface PanelDataDelta {
  dashboardId: DashboardId;
  panelId: number;
  sequence: number;
  generatedAt: IsoTimestamp;
  mode: "append" | "replace";
  series: TimeSeriesResult[];
}

export type DashboardCreateInput = Omit<DashboardConfig, "dashboardId" | "version" | "orgId">;
export type DashboardUpdateInput = Partial<Omit<DashboardConfig, "dashboardId" | "orgId" | "version">>;

export interface DashboardService {
  // Create a new dashboard configuration record
  createDashboard(orgId: OrganizationId, config: DashboardCreateInput): Promise<DashboardConfig>;

  // Retrieve an existing dashboard configuration by unique identifier
  getDashboard(dashboardId: DashboardId): Promise<DashboardConfig>;

  // Update a dashboard definition using optimistic concurrency locking
  updateDashboard(dashboardId: DashboardId, expectedVersion: number, config: DashboardUpdateInput): Promise<DashboardConfig>;

  // Deregister a dashboard and its version history
  deleteDashboard(dashboardId: DashboardId): Promise<void>;

  // Execute a panel time series query through the caching and deduplication proxy
  queryPanel(request: QueryRequest): Promise<QueryResponse>;

  // Subscribe to live panel updates pushed over persistent WebSocket connections
  subscribeLiveUpdates(dashboardId: DashboardId, onDelta: (delta: PanelDataDelta) => void): () => void;
}`;

const dashboardCrud = `POST /api/v1/dashboards HTTP/1.1
Host: monitoring.internal.net
Authorization: Bearer <jwt>
Content-Type: application/json

{
  "title": "Production Overview",
  "refresh_interval_sec": 30,
  "variables": [
    {
      "name": "service",
      "type": "query",
      "query": "label_values(http_requests_total, service)"
    }
  ],
  "panels": [
    {
      "panel_id": 1,
      "title": "HTTP Request Rate",
      "type": "timeseries",
      "datasource": "prometheus",
      "query": "rate(http_requests_total[5m])",
      "interval": "1m",
      "position": { "x": 0, "y": 0, "w": 12, "h": 8 }
    }
  ]
}

HTTP/1.1 201 Created
Location: /api/v1/dashboards/dash_7a3e8f1b

---

GET /api/v1/dashboards/dash_7a3e8f1b HTTP/1.1
Host: monitoring.internal.net
Authorization: Bearer <jwt>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "dashboard_id": "dash_7a3e8f1b",
  "org_id": "org_8f9c1b2d",
  "title": "Production Overview",
  "version": 1,
  "variables": [
    {
      "name": "service",
      "type": "query",
      "query": "label_values(http_requests_total, service)"
    }
  ],
  "panels": [
    {
      "panel_id": 1,
      "title": "HTTP Request Rate",
      "type": "timeseries",
      "datasource": "prometheus",
      "query": "rate(http_requests_total[5m])",
      "interval": "1m",
      "position": { "x": 0, "y": 0, "w": 12, "h": 8 }
    }
  ],
  "refresh_interval_sec": 30
}

---

PUT /api/v1/dashboards/dash_7a3e8f1b HTTP/1.1
Host: monitoring.internal.net
Authorization: Bearer <jwt>
If-Match: "1"
Content-Type: application/json

{
  "title": "Production Overview (Updated)",
  "refresh_interval_sec": 15
}

HTTP/1.1 200 OK
Content-Type: application/json

{
  "dashboard_id": "dash_7a3e8f1b",
  "org_id": "org_8f9c1b2d",
  "title": "Production Overview (Updated)",
  "version": 2,
  "variables": [
    {
      "name": "service",
      "type": "query",
      "query": "label_values(http_requests_total, service)"
    }
  ],
  "panels": [
    {
      "panel_id": 1,
      "title": "HTTP Request Rate",
      "type": "timeseries",
      "datasource": "prometheus",
      "query": "rate(http_requests_total[5m])",
      "interval": "1m",
      "position": { "x": 0, "y": 0, "w": 12, "h": 8 }
    }
  ],
  "refresh_interval_sec": 15
}

---

DELETE /api/v1/dashboards/dash_7a3e8f1b HTTP/1.1
Host: monitoring.internal.net
Authorization: Bearer <jwt>

HTTP/1.1 204 No Content`;

const queryData = `POST /api/v1/query HTTP/1.1
Host: monitoring.internal.net
Authorization: Bearer <jwt>
Content-Type: application/json

{
  "datasource": "prometheus",
  "query": "rate(http_requests_total{service=\"user-service\"}[5m])",
  "from": "2026-03-14T04:00:00Z",
  "to": "2026-03-14T10:00:00Z",
  "interval": "1m"
}

HTTP/1.1 200 OK
Content-Type: application/json

{
  "status": "success",
  "cached": true,
  "execution_time_ms": 12,
  "series": [
    {
      "metric_name": "http_requests_total",
      "labels": { "service": "user-service" },
      "points": [
        { "timestamp": 1773460800, "value": 342.5 },
        { "timestamp": 1773460860, "value": 358.2 },
        { "timestamp": 1773460920, "value": 349.8 }
      ]
    }
  ]
}`;

const pgSchema = `CREATE TABLE dashboards (
    dashboard_id    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id          UUID NOT NULL,
    title           VARCHAR(256) NOT NULL,
    config          JSONB NOT NULL,
    version         INT NOT NULL DEFAULT 1,
    created_by      UUID NOT NULL,
    updated_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_dashboards_org ON dashboards (org_id);

CREATE TABLE dashboard_versions (
    dashboard_id    UUID NOT NULL REFERENCES dashboards(dashboard_id) ON DELETE CASCADE,
    version         INT NOT NULL,
    config          JSONB NOT NULL,
    updated_by      UUID NOT NULL,
    updated_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (dashboard_id, version)
);

CREATE TABLE alert_rules (
    alert_rule_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id                 UUID NOT NULL,
    dashboard_id           UUID REFERENCES dashboards(dashboard_id) ON DELETE CASCADE,
    panel_id               INT,
    expression             TEXT NOT NULL,
    trigger_threshold      DOUBLE PRECISION NOT NULL,
    recovery_threshold     DOUBLE PRECISION NOT NULL,
    for_seconds            INT NOT NULL DEFAULT 300,
    eval_interval_seconds  INT NOT NULL DEFAULT 30,
    notification_targets   JSONB NOT NULL DEFAULT '[]',
    enabled                BOOLEAN NOT NULL DEFAULT TRUE,
    version                INT NOT NULL DEFAULT 1,
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_alert_rules_org ON alert_rules (org_id, enabled);

CREATE TABLE alert_evaluation_state (
    alert_rule_id      UUID PRIMARY KEY REFERENCES alert_rules(alert_rule_id) ON DELETE CASCADE,
    state              VARCHAR(16) NOT NULL,
    state_started_at   TIMESTAMPTZ NOT NULL,
    last_evaluated_at  TIMESTAMPTZ NOT NULL,
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);`;

const queryCacheYaml = `# Redis key-value layout for time series query result caching
query_cache:
  key: "query_cache:{org_id}:{authz_scope_hash}:{sha256(datasource + normalized_query + aligned_time_range + step + max_data_points)}"
  value: "compressed_json_data_points"
  ttl_seconds: "refresh_interval_sec"
  purpose: "Tenant and authorization scoped cache. TTL follows the effective panel refresh interval"

# Cross-instance request coalescing for cold-cache misses
query_inflight_lock:
  key: "query_inflight:{org_id}:{authz_scope_hash}:{cache_hash}"
  type: "string"
  ttl_seconds: 35
  value: "{owner_token}"
  purpose: "Lock lifetime slightly exceeds the 30-second hard query deadline, releasing only when the owner token matches"

# Active WebSocket dashboard viewer registration for push distribution
dashboard_subscribers:
  key: "dashboard_viewers:{dashboard_id}:{view_scope_hash}"
  type: "set"
  members: ["conn_uuid_01", "conn_uuid_02"]
  ttl_seconds: 60
  purpose: "Refresh membership on heartbeat. view_scope_hash groups viewers with the same authorized variable and query context"`;

const dashboardDefinitionJson = `{
  "dashboard_id": "dash_7a3e8f1b",
  "title": "Production Overview",
  "refresh_interval_sec": 30,
  "variables": [
    {
      "name": "service",
      "type": "query",
      "query": "label_values(http_requests_total, service)"
    }
  ],
  "panels": [
    {
      "panel_id": 1,
      "title": "HTTP Request Rate",
      "type": "timeseries",
      "datasource": "prometheus",
      "query": "rate(http_requests_total{service=\\"$service\\"}[5m])",
      "interval": "1m",
      "position": {
        "x": 0,
        "y": 0,
        "w": 12,
        "h": 8
      }
    }
  ]
}`;

const ftTableRows = [
  {
    concern: "Data source failure or unreachable backend",
    solution: "Serve stale cached data from Redis accompanied by an explicit warning banner while routing queries to backup read replicas.",
  },
  {
    concern: "Runaway panel query timeout",
    solution: "Enforce an isolated 30-second hard execution deadline per panel. The normal p99 target remains under 500 milliseconds, while the hard cap protects resources from pathological queries.",
  },
  {
    concern: "PostgreSQL dashboard metadata store outage",
    solution: "Failover read traffic to PostgreSQL read replicas while serving cached dashboard configurations from Redis memory.",
  },
  {
    concern: "Concurrent dashboard configuration mutations",
    solution: "Enforce optimistic concurrency control using an incremental version number field on the dashboard record.",
  },
  {
    concern: "Excessive query load or abusive user queries",
    solution: "Apply token-bucket rate limiting per user and organization, rejecting queries that exceed complexity and time range thresholds.",
  },
];

export const content: ProblemContent = {
  slug: "40-realtime-dashboard-metrics",
  variantOf: { slug: "39-distributed-metrics-aggregation", baseTitle: "Design a Distributed Metrics Aggregation System", relation: "variant", same: "Both center on the same time series data kept at several resolutions, and this design reads that data instead of rebuilding the ingestion path.", changes: ["Load flips from 10M data points written per second to about 50K panel queries per second, so a caching Query Proxy becomes the hot path.", "Protection moves from cardinality caps to a Redis query cache with singleflight, which coalesces repeated panel queries into one backend fetch.", "Viewers get WebSocket delta pushes with a full snapshot on reconnect, and each panel is downsampled to about 1,000 points.", "Dashboards are versioned PostgreSQL documents, and every panel has its own timeout so one slow data source cannot block the others."] },
  quickCard: {
    kind: "hld",
    archetype: "A read-heavy fan-in where hundreds of viewers repeat the same panel queries, so a caching Query Proxy and push refresh shield the time series backends.",
    decisions: [
      { choice: "Stateless Query Proxy in front of Prometheus and ClickHouse", why: "It validates, caches and coalesces queries so 100 engineers opening one dashboard do not become 100 backend queries." },
      { choice: "Redis cache keyed by tenant, auth scope and aligned time range", why: "The TTL equals the panel refresh interval, and the auth scope in the key stops one tenant reading another's cached series." },
      { choice: "In-process singleflight plus a Redis inflight lock", why: "Singleflight covers one proxy instance. The lock with a 35 second TTL coalesces cold misses across instances." },
      { choice: "WebSocket delta push with a full snapshot on reconnect", why: "One backend fetch serves every viewer sharing the same authorized context, and heartbeats prune stale connections." },
      { choice: "LTTB downsampling to about 1,000 points per panel", why: "Sending 86,400 raw points for a 24-hour window wastes bandwidth and stalls browser charting." },
    ],
    numbers: [
      { label: "peak panel queries per second", value: "50K" },
      { label: "single panel query p99", value: "< 500ms" },
      { label: "full dashboard render p99", value: "< 3 sec" },
      { label: "cache hit ratio during incidents", value: "> 80% during incidents" },
    ],
    failures: [
      { what: "Cache stampede on a newly published incident dashboard", fix: "Turn on singleflight deduplication, warm the cache at publication, and temporarily lengthen the TTL." },
      { what: "Primary time series database unreachable mid-incident", fix: "Serve stale cached data under a timestamp banner, fail reads over to replicas, and render surviving panels independently." },
      { what: "Runaway panel query scans 90 days of raw metrics", fix: "Hard 30-second per-panel timeout, an injected coarse step for wide ranges, and a cap on query complexity." },
    ],
    followUps: [
      "How do you stop one slow data source from blocking the rest of the dashboard render?",
      "What happens when 10,000 engineers reconnect their WebSockets after a gateway failure?",
      "How would alert evaluation share this query path without flapping on noisy metrics?",
    ],
  },
  category: "observability-devops",
  difficulty: "medium",
  companies: ["Datadog", "Uber", "Grafana", "AWS"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["20-stream-processing-basics", "33-time-series-and-metrics-storage", "03-network-protocols-http-grpc-websocket-dns", "12-caching-patterns-and-invalidation", "39-real-time-delivery-websocket-sse-and-polling"],
  seniorDepth: {
    slug: "40-realtime-dashboard-metrics",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Store dashboard configurations in PostgreSQL and place a stateless Query Proxy with a Redis cache in front of time series backends like Prometheus and ClickHouse. Address query deduplication when 100 engineers open the same dashboard simultaneously.",
      arch50: "Incorporate persistent WebSocket push for auto-refresh, dynamic downsampling based on queried time range, and strict per panel timeout isolation.",
      arch75: "Staff level: evaluate 50K queries per second peak loads, precomputed materialized views for hot operational dashboards, and a unified query engine shared with background alert evaluators."
    },
    preamble: {
      prompt: "Design a real time metrics dashboard system like Grafana or Datadog dashboards. Users create dashboards with multiple panels, query time series data sources produced by upstream telemetry infrastructure, auto-refresh, and get under one second panel updates during incidents.",
      clarifyingQuestions: [
        {
          question: "How many concurrent dashboard viewers and peak queries per second must the system support?",
          why: "Handling 50K queries per second at peak across 50K active dashboards requires an aggressive Query Proxy cache hit ratio above 80% to protect underlying time series storage."
        },
        {
          question: "Should panel auto-refresh rely on client side polling or server side WebSocket push?",
          why: "Client polling multiplies backend queries per viewer, whereas a server side WebSocket push distributes one backend query to all active viewers of that dashboard."
        },
        {
          question: "Are data sources confined to a single time series database or federated across multiple engines?",
          why: "The Query Proxy must route queries to Prometheus, ClickHouse, or Elasticsearch depending on metric cardinality and historical retention ranges."
        },
        {
          question: "Do alert rules evaluate over the same metric query path as dashboards?",
          why: "Alert evaluations are essentially scheduled time series queries, allowing the alerting engine to share the Query Proxy cache and execution pipelines."
        }
      ],
      inScope: [
        "WebSocket push for live dashboard auto-refresh",
        "Query Proxy caching and singleflight deduplication",
        "Time-range dynamic resolution and downsampling",
        "Materialized views for high traffic incident dashboards",
        "Capacity estimations with end-to-end mathematical derivations"
      ],
      outOfScope: [
        "Application client instrumentation SDKs",
        "The underlying raw metrics ingestion and storage pipeline, which is provided by upstream telemetry infrastructure and addressed in Distributed Metrics Aggregation System",
        "Full distributed tracing ingestion pipelines, which are addressed in Distributed Tracing System",
        "On call paging and phone escalation policies, which are addressed in On Call Escalation System"
      ],
      assumptions: [
        "50K active dashboards with an average of 10 panels each, generating 2M dashboard views per day",
        "50K panel queries per second peak during major operational incidents, using a planning ceiling of 50K active dashboards refreshing 10 panels every 10 seconds",
        "Full dashboard render latency under 3 seconds and individual panel query p99 under 500 milliseconds",
        "Configurable panel auto-refresh intervals ranging from 10 seconds to 5 minutes"
      ]
    },
    probes: [
      {
        question: "How does WebSocket push work for dashboard auto-refresh?",
        answer: "Clients establish a persistent WebSocket connection to the Dashboard Service when a dashboard opens. The server schedules refresh work at the configured dashboard interval, such as every 30 seconds. On each tick, the Query Proxy dispatches panel queries in parallel, caches the results in Redis, and pushes compact JSON deltas to subscribers sharing the same authorized dashboard and variable context. A single backend fetch can therefore serve many viewers without repeating the query per connection. On reconnect, the server sends a full snapshot before resuming deltas, while 30-second heartbeats refresh subscription state and allow stale connections to be removed. For slow clients, superseded deltas can be coalesced or dropped so unbounded outbound queues do not accumulate. Server-Sent Events (SSE) offer a lightweight alternative when bidirectional client messages are unnecessary.",
        level: "senior"
      },
      {
        question: "How does query caching prevent a thundering herd on data sources?",
        answer: "The Query Proxy derives a deterministic cache key using the tenant, effective authorization scope, datasource, normalized query, aligned time range, step, and result-size limit, then sets the TTL to the effective panel refresh interval. The shared cache stores the validated upstream result before panel-specific visual transformations, allowing equivalent authorized queries with different presentation settings to reuse the same backend fetch. When 100 engineers open the same incident overview dashboard simultaneously, an identical cold-cache request group is normally served by one upstream Prometheus query while the remaining requests resolve from the shared Redis result. In-process singleflight handles requests that land on the same proxy instance, and a short-lived Redis inflight lock coalesces the same key across proxy instances. This protection is essential during major outages when traffic to critical dashboards spikes.",
        level: "senior"
      },
      {
        question: "How do time range queries choose appropriate data resolutions?",
        answer: "The Query Proxy dynamically calculates query resolution based on the requested time range. For the last 1 hour, it requests raw 10-second steps. For the last 24 hours, it steps by 1 minute. For 30-day views, it queries preaggregated 1-hour rollup tiers. The proxy rewrites the PromQL or SQL query with the computed step parameter before dispatching it upstream. This prevents scanning millions of raw samples for wide time windows, matching the rollup tiering discussed in Distributed Metrics Aggregation System. The system targets a maximum of 1,000 data points per panel to optimize browser rendering performance.",
        level: "senior"
      },
      {
        question: "How do materialized views optimize high traffic incident dashboards?",
        answer: "Materialized views precompute queries for top-tier dashboards on a continuous 30-second schedule through background recording rules or scheduled workers. The aggregated results are stored directly in Redis or a specialized table. Executive overview dashboards and critical incident boards prefer these precomputed results, targeting sub-100-millisecond response times under healthy cache conditions. The operational trade-off is data staleness bounded by the 30-second refresh interval, which is acceptable for high level health monitors. The system invalidates affected cached entries immediately when engineers update panel configurations and regenerates the materialized result on the next scheduled run.",
        level: "staff"
      },
      {
        question: "How does server side downsampling preserve chart readability?",
        answer: "The server caps the dataset returned to the browser at approximately 1,000 points per panel regardless of the queried time range. Implementing Largest-Triangle-Three-Buckets (LTTB) algorithms or min-max-average bucketing on the Query Proxy preserves visual spikes and trends without transferring raw data points. Transmitting 86,400 raw data points for a 24-hour window at 1-second resolution wastes network bandwidth and degrades browser charting libraries. For anomaly detection, the proxy includes the maximum peak within each bucket to ensure critical spikes remain visible.",
        level: "staff"
      },
      {
        question: "What breaks first when hundreds of engineers open dashboards during a major outage?",
        answer: "Uncached query volume quickly overwhelms Prometheus or ClickHouse connection pools. If 10,000 engineers open a 10-panel dashboard with immediate refresh, up to 100,000 queries hit the database simultaneously. To prevent collapse, the system relies on an aggressive Query Proxy cache with the configured TTL, singleflight coalescing, per-user query rate limits, and fallback stale data delivery accompanied by a warning banner. Additionally, the read path scales independently from the metric ingestion path, isolating monitoring queries from live metric collection.",
        level: "senior"
      }
    ],
    evolution: [
      {
        phase: "Phase 1: Client Polling with Direct TSDB Access",
        description: "Store dashboard JSON definitions in PostgreSQL. Client browsers poll each panel every 30 seconds directly against Prometheus. This approach functions effectively for small engineering teams.",
        components: [
          "PostgreSQL configs",
          "Client polling",
          "Prometheus direct"
        ],
        trigger: "Major outage causes 500 engineers to poll the same dashboard simultaneously, leading to backend memory exhaustion."
      },
      {
        phase: "Phase 2: Central Query Proxy with Redis Caching and WebSockets",
        description: "Introduce a stateless Query Proxy layer with a shared Redis cache and singleflight request coalescing. Replace client polling with server side WebSocket push and enforce per panel timeout isolation.",
        components: [
          "Query Proxy",
          "Redis query cache",
          "WebSocket refresh",
          "Datasource router"
        ],
        trigger: "Traffic grows to 50K queries per second and wide 30 day time ranges require sub-500-millisecond response latency."
      },
      {
        phase: "Phase 3: Enterprise Materialization and Federated Queries",
        description: "Implement background materialized views for high priority dashboards, server side LTTB downsampling, and federated queries spanning multiple regional time series clusters with optimistic version locking.",
        components: [
          "Materialized panels",
          "LTTB downsampling",
          "Shared alert queries",
          "Version control"
        ],
        trigger: "Global engineering teams distributed across multiple regions require a unified real time incident view."
      }
    ],
    operational: {
      slos: [
        {
          metric: "Full dashboard render p99",
          target: "< 3 sec",
          rationale: "Panels execute in parallel, meaning the slowest data source determines total render time."
        },
        {
          metric: "Single panel query p99",
          target: "< 500ms",
          rationale: "Encompasses both cache hits and cache misses executing against time series backends."
        },
        {
          metric: "Query cache hit ratio",
          target: "> 80% during incidents",
          rationale: "Falling below 80% indicates impending connection saturation on underlying TSDB instances."
        },
        {
          metric: "Dashboard service availability",
          target: "99.99%",
          rationale: "Dashboards serve as the primary operational tool during incident triage and resolution."
        }
      ],
      incidents: [
        {
          scenario: "Primary time series database becomes unreachable during an active outage",
          detection: "Query Proxy logs 5xx gateway errors and dashboard panels display connection failure badges.",
          mitigation: "Serve stale cached data with an explicit timestamp warning banner, failover read traffic to read only replica nodes, and render surviving panels independently."
        },
        {
          scenario: "Cache stampede on newly published incident dashboards",
          detection: "Cache hit ratio plunges toward 0% while identical queries flood backend time series instances.",
          mitigation: "Activate singleflight deduplication, warm the cache immediately upon dashboard publication, and temporarily lengthen cache TTL."
        },
        {
          scenario: "Runaway analytical query scanning 90 days of raw metrics in a single panel",
          detection: "Single query execution exceeds 30 seconds, blocking thread pools and consuming excessive memory.",
          mitigation: "Enforce a strict 30-second per panel query timeout, automatically inject coarse step intervals for wide time windows, and restrict maximum query complexity."
        }
      ],
      costDrivers: [
        "Redis cache memory: Sized by the volume of distinct popular queries multiplied by compressed JSON result sets",
        "Time-series database read IOPS: Driven by cache miss percentages multiplied by 50K peak query volume",
        "WebSocket connection state: Maintained across 10K concurrent engineers viewing live incident boards"
      ],
      multiRegion: "Dashboard configurations are written through the primary PostgreSQL region and replicated asynchronously to regional read replicas. The Query Proxy routes queries to the nearest regional time series database. High-priority dashboards maintain regional materialized views, and global SLO dashboards issue federated queries across regions that merge results on timestamp boundaries."
    }
  },
  title: "Design a Real-Time Dashboard and Metrics System",
  order: 40,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Clarify whether the real time target requires under one second streaming or sub-minute periodic refreshes. The platform combines live metric ingestion, rolling pre-aggregations, and WebSocket push updates to dashboard clients.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              In an interview setting, distinguish this product-focused visualization system from the underlying{" "}
              <Link prefetch={false} href="/system-design/problems/39-distributed-metrics-aggregation" className="content-internal-link">
                Distributed Metrics Aggregation System
              </Link>
              . This design focuses on interactive querying, dashboard layout orchestration, cache coalescing, and client push delivery.
            </p>
          </div>
          <ul>
            <li><strong>Create and organize dashboards:</strong> Allow users to construct, edit, and organize customizable dashboards composed of multiple visualization panels.</li>
            <li><strong>Support diverse widget types:</strong> Render line charts, bar charts, heatmaps, tabular grids, single-stat counters, and alert status panels.</li>
            <li><strong>Federate data sources:</strong> Query federated telemetry backends including Prometheus, ClickHouse, Elasticsearch, PostgreSQL, and custom API endpoints.</li>
            <li><strong>Configurable auto-refresh:</strong> Support configurable client refresh intervals and live delta streaming for continuous operational visibility.</li>
            <li><strong>Dynamic templating variables:</strong> Provide dynamic dashboard variables such as service name, cluster ID, and region to filter panel queries at runtime.</li>
            <li><strong>Integrated alerting rules:</strong> Define rule thresholds directly on metric expressions and dispatch notifications when states transition to firing.</li>
            <li><strong>Sharing and embedding:</strong> Share parameterized dashboard snapshots via scoped URLs and embed interactive widgets into external incident management tools. Shared views still enforce dashboard permissions and never expose unrestricted datasource credentials.</li>
            <li><strong>Event annotations:</strong> Overlay operational deployment markers, configuration updates, and incident alerts directly across time series charts.</li>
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
          <p>
            The system operates under a read heavy profile with sharp query bursts during active production incidents. Panel updates must render within seconds while maintaining graceful degradation when downstream data stores experience degradation.
          </p>
          <ul>
            <li><strong>Low latency rendering:</strong> Initial dashboard page loads and panel query refreshes complete in under 3 seconds at the 99th percentile across complex dashboards containing 20 panels.</li>
            <li><strong>High availability:</strong> Deliver 99.99% query proxy availability because engineers rely on these dashboards for mission critical incident diagnosis and operational mitigation.</li>
            <li><strong>Concurrent viewer capacity:</strong> Support at least 10,000 engineers viewing dashboards concurrently during severe widespread outages without degrading backend storage systems.</li>
            <li><strong>Scalability and query volume:</strong> Manage hundreds of thousands of registered dashboard configurations while handling millions of metric time series points per second across federated telemetry clusters.</li>
            <li><strong>Fault isolation:</strong> Individual panel query failures or slow telemetry backends must isolate cleanly without blocking sibling panels or hanging browser client threads.</li>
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
          <p>
            Concurrent dashboard viewers, active panel count, and metric cardinality dictate the sizing of the query proxy cache, WebSocket connection gateway, and backend singleflight concurrency limits.
          </p>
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
            The dashboard platform consumes telemetry produced by an upstream metrics ingestion and aggregation layer. That upstream layer provides rolling 1-minute and 5-minute rollups, while this system focuses on interactive querying, caching, panel isolation, and WebSocket delivery of live deltas. Isolating the Query Proxy from the underlying time series databases ensures that when hundreds of engineers view the same high severity incident dashboard, cache hits and request coalescing prevent load multiplication against upstream Prometheus and ClickHouse clusters.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              In an interview, explicitly clarify the required delivery cadence. Sub-second streaming requires stateful stream processors such as Apache Flink or Kafka Streams alongside active WebSocket distribution gateways, whereas 30-second cadence allows stateless HTTP polling against cached query proxies.
            </p>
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
          <section>
            <h3>Query Proxy: The Performance and Protection Layer</h3>
            <p>
              The Query Proxy mediates dashboard client requests before they reach backend telemetry stores. It validates tenant and authorization context, validates template variables against an allowlist, sanitizes query syntax, checks the distributed Redis cache, coalesces duplicate requests with in-process singleflight plus a short-lived distributed miss lock, enforces query cost limits, and formats downsampled payloads for frontend consumption. Custom API connectors are allowlisted by destination and protected by restricted outbound egress so user supplied queries cannot turn the proxy into an arbitrary network access path.
            </p>
            <FlowList items={[
              { title: "Authenticate Request.", children: <>Validate client identity, organization context, and access permissions.</> },
              { title: "Template Variable Substitution.", children: <>Replace dashboard template variables such as <code>$service</code> with <code>user-service</code> after validating variable values against an allowlist and query safety policy.</> },
              { title: "Query Policy Guard.", children: <>Enforce read only datasource operations, maximum time ranges, query complexity, cardinality limits, and result-size limits before cache access or execution.</> },
              { title: "Cache Key Derivation.", children: <>Generate a SHA-256 hash from <code>(org_id, authz_scope_hash, datasource, normalized_query, aligned_time_range, step, max_data_points)</code>.</> },
              { title: "Cache Inspection.", children: <>Check Redis for an existing validated upstream result, returning immediately on a cache hit.</> },
              { title: "Request Coalescing.", children: <>Use in-process singleflight first, then a short-lived Redis inflight lock to coalesce identical cold-cache misses across proxy instances.</> },
              { title: "Execute Upstream Query.", children: <>Dispatch to Prometheus, ClickHouse, Elasticsearch, PostgreSQL, or an approved custom API with dynamic step resolution.</> },
              { title: "Store Normalized Result.", children: <>Save the compressed validated upstream series to Redis with TTL equal to the effective panel refresh interval. Panel-specific transformations remain outside the shared cache so equivalent queries with different visual transformations can still share the upstream result.</> },
              { title: "Post-Processing Transformations.", children: <>Apply mathematical formulas, unit conversions, renaming, and LTTB downsampling to the cached or freshly fetched normalized result.</> },
              { title: "Deliver Response.", children: <>Transmit the JSON payload to the client or broadcast an update delta only to subscribers sharing the same authorized query context.</> },
            ]} />
            <p>Without caching, 100 engineers opening the same incident dashboard can trigger 100 duplicate database queries. With cache hits and cross-instance coalescing, normally 1 upstream query serves the identical cold-cache request group, while concurrent requests share that in-flight result and later requests resolve from the shared Redis result.</p>
          </section>
          <section>
            <h3>Dashboard Layout and Variable Definition Schema</h3>
            <p>
              Dashboard definitions are stored as versioned JSON documents. The schema encapsulates visual grid positions, multi tenant permission bindings, dynamic variable dropdowns, and panel specific data source expressions. Creation and updates write the current dashboard version and its version history in the same PostgreSQL transaction so readers never observe a version number without the corresponding history record. Alert rule definitions persist their evaluation interval and notification targets alongside the trigger, recovery, and sustained duration settings.
            </p>
            <CodeBlock language="json" code={dashboardDefinitionJson} />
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
            <h3>Core Domain Service Interface</h3>
            <p>
              The programmatic service contract defines strongly typed RPC interfaces for dashboard management, templated variable resolution, and high performance panel query execution.
            </p>
            <CodeBlock language="typescript" code={dashboardApiSignatures} />
          </section>
          <section>
            <h3>Dashboard Lifecycle REST Endpoints</h3>
            <p>
              Create, read, update, and delete dashboard configurations with optimistic concurrency control using version identifiers. Updates use the HTTP <code>If-Match</code> version as the concurrency token and return <code>409 Conflict</code> when the supplied version is stale.
            </p>
            <CodeBlock language="http" code={dashboardCrud} />
          </section>
          <section>
            <h3>Panel Query Execution Endpoint</h3>
            <p>
              Execute parallel panel queries against federated data sources with validated variable interpolation, dynamic resolution, query cost controls, and downsampling. Read only PostgreSQL access and approved custom API connectors are supported alongside Prometheus, ClickHouse, and Elasticsearch.
            </p>
            <CodeBlock language="http" code={queryData} />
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
            <h3>PostgreSQL: Relational Dashboard Configuration Schema</h3>
            <p>
              PostgreSQL stores user accounts, dashboard definitions, and dynamic variable definitions. An integer version field enforces optimistic concurrency during simultaneous edits.
            </p>
            <CodeBlock language="sql" code={pgSchema} />
          </section>
          <section>
            <h3>Redis: Distributed Query Cache Key and Value Schema</h3>
            <p>
              Redis caches executed query results using tenant identity, effective authorization scope, normalized data source and query state, aligned time window boundaries, step, and output point limits. Cached time series payloads are compressed to conserve memory, and the cache is never shared across incompatible authorization scopes. WebSocket subscription membership is refreshed by heartbeats, and expired connections are pruned so a stale connection does not remain a broadcast target indefinitely.
            </p>
            <CodeBlock language="yaml" code={queryCacheYaml} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>
            The dashboard platform must remain responsive during downstream database degradation, network partitions, and mass concurrent query bursts:
          </p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftTableRows}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Dashboard Stampede: Incident Causes Mass Concurrent Query Load</h3>
            <p>
              When a critical outage occurs, hundreds of engineers open identical dashboards within seconds. Without coordinated defenses, this sudden wave of concurrent panel executions can overwhelm upstream metric databases.
            </p>
            <p>During a major operational outage, 500 engineers open the identical production dashboard simultaneously, triggering up to 5,000 panel queries at the exact same moment.</p>
            <FlowList ordered={false} items={[
              { title: "Query Result Caching.", children: <>The first request triggers an upstream database query, while subsequent requests within the effective cache TTL resolve directly from Redis.</> },
              { title: "Singleflight Request Coalescing.", children: <>Concurrent cache misses for the same query key share a single in-flight backend execution, preventing duplicate queries.</> },
              { title: "Auto-Refresh Jitter.", children: <>The client adds a plus-or-minus 10% randomized timing offset to auto-refresh timers, smoothing request spikes across time.</> },
              { title: "Pre-Computed Materialized Views.", children: <>Critical P0 dashboards are precalculated by background workers every 30 seconds so queries read static tables instead of scanning raw time series.</> },
            ]} />
          </section>
          <section>
            <h3>Data Source Timeout: Independent Asynchronous Panel Loading</h3>
            <p>
              A single slow telemetry backend must never prevent responsive panels from rendering. Querying data sources independently in parallel guarantees localized failure isolation.
            </p>
            <p>The flawed synchronous approach makes the user interface wait for the slowest panel before rendering the dashboard, delaying page visibility by up to 30 seconds.</p>
            <FlowList items={[
              { title: "Independent Panel Queries.", children: <>Every panel initiates an asynchronous query request in parallel without blocking sibling widgets.</> },
              { title: "Progressive Rendering.", children: <>Panels querying fast caches or local metric stores render immediately in under 100 milliseconds.</> },
              { title: "Isolated Timeout Handling.", children: <>Slow or unresponsive panels display localized loading indicators and fail gracefully after a 30-second timeout while the remainder of the dashboard functions normally. The proxy cancels the upstream query when the backend supports cancellation so timed-out work does not continue consuming resources.</> },
            ]} />
          </section>
          <section>
            <h3>Alert Evaluation: State Transitions and Flapping Prevention</h3>
            <p>
              Alert rules evaluate time series conditions across sliding evaluation windows using the same validated query execution path as dashboards. Persisted rule definitions provide the trigger threshold, recovery threshold, evaluation interval, notification targets, and sustained duration, while the evaluator maintains the OK, PENDING, FIRING, and RESOLVED states independently from dashboard rendering. Notification events use stable deduplication identities so evaluator retries remain idempotent. Incorporating pending states and hysteresis thresholds prevents rapid alert flapping caused by transient metric spikes.
            </p>
            <p>The evaluation rule triggers an alert if service error rate exceeds 5% continuously for 5 minutes. The evaluator reads the persisted alert rule definition, including evaluation interval and notification targets, executes its normalized read only query through the shared query path, and maintains evaluation state independently from dashboard rendering. Alert evaluation can use cached results only when they satisfy the rule&apos;s freshness requirement, while the sustained PENDING interval is tracked durably enough to survive evaluator restarts without losing the rule&apos;s evaluation window. Notification delivery uses a stable alert event identity so evaluator retries do not create duplicate notifications.</p>
            <FlowList items={[
              { title: "OK.", children: <>The metric remains below the configured threshold.</> },
              { title: "PENDING.", children: <>The metric breaches the 5% threshold and a timer initializes for the 5-minute sustained duration window.</> },
              { title: "FIRING.", children: <>The metric has remained continuously breached for 5 minutes, prompting webhook notifications to PagerDuty or Slack.</> },
              { title: "RESOLVED.", children: <>The metric recovers below the recovery threshold, returning state to OK.</> },
            ]} />
            <p>For hysteresis, the trigger threshold fires when error rate exceeds 5.0%, while the recovery threshold resolves only when error rate drops below 3.0%. A 2.0% hysteresis margin eliminates alert flapping on noisy boundary metrics.</p>
          </section>
          <section>
            <h3>Multi-Region Federated Queries</h3>
            <p>
              Production dashboards often aggregate metrics across regional time series database clusters. The Query Proxy fans out sub-queries in parallel to each regional cluster, aligns and merges returned time series along unified timestamp boundaries, and caches the merged result in Redis. Operators accept 30 to 60 seconds of cache staleness on global rollups during incidents to protect cross-region network links. Enforcing strict panel level deadlines ensures that an outage in one region never blanks the entire operational dashboard.
            </p>
          </section>
          <section>
            <h3>Related Problems and Core Concepts</h3>
            <p>
              Explore complementary architectural designs spanning telemetry ingestion, time series storage, stream processing, and on call alerting workflows:
            </p>
            <ul>
              <li>
                <Link prefetch={false} href="/system-design/problems/39-distributed-metrics-aggregation" className="content-internal-link">
                  Distributed Metrics Aggregation System
                </Link>: Scalable telemetry ingestion pipeline that collects raw samples, computes rolling window aggregations, and compresses long term time series.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/33-distributed-tracing" className="content-internal-link">
                  Distributed Tracing System
                </Link>: Trace collection and span graph indexing engine enabling drill-downs from anomalous dashboard latency spikes directly into distributed request paths.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/37-oncall-escalation-system" className="content-internal-link">
                  On-Call Escalation System
                </Link>: Incident paging and escalation platform that routes alert firing events evaluated by dashboard rules to responsible engineering rotations.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/16-distributed-stream-processing" className="content-internal-link">
                  Distributed Stream Processing
                </Link>: Stateful stream computing architecture handling high throughput tumbling and sliding window rollups for under one second telemetry dashboards.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/27-distributed-cache" className="content-internal-link">
                  Distributed Cache
                </Link>: Memory caching architecture providing singleflight coalescing and low latency response delivery for high-concurrency query patterns.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/33-time-series-and-metrics-storage" className="content-internal-link">
                  Time-Series and Metrics Storage
                </Link>: In-depth analysis of Gorilla delta-of-delta compression, inverted label index structures, and tiered storage lifecycles.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">
                  Stream Processing Basics
                </Link>: Foundations of event-time processing, watermark semantics, and sliding window aggregations powering live dashboards.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">
                  Network Protocols: HTTP, gRPC, WebSocket, DNS
                </Link>: Protocol trade-offs governing persistent WebSocket push channels vs stateless HTTP polling for real time visualization.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">
                  Caching Patterns and Invalidation
                </Link>: Cache-aside, read-through, and singleflight coalescing strategies designed to prevent stampedes during incident traffic surges.
              </li>
            </ul>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <p>
              When presenting this real time dashboard design in a system design interview, maintain focus on query proxy caching, asynchronous panel isolation, and pre-aggregation mechanics:
            </p>
            <ul>
              <li>
                <strong>25-minute interview pacing guide</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Balance dashboard visualization concerns against backend query performance and stampede mitigation.</p>
                <ul className="minute-cut-list">
                  <li>Separate dashboard rendering from metric storage and clarify real time latency targets (5 min)</li>
                  <li>Design preaggregated rollups at ingest and define the versioned dashboard schema (6 min)</li>
                  <li>Architect the Query Proxy with Redis caching and singleflight request coalescing (5 min)</li>
                  <li>Implement independent panel queries with localized timeout and degradation boundaries (5 min)</li>
                  <li>Formulate the alert evaluation state machine with hysteresis to eliminate alert flapping (4 min)</li>
                </ul>
              </li>
              <li>Separate dashboard rendering from underlying time series storage so the visualization platform and telemetry storage tiers scale independently.</li>
              <li>Pre-aggregate common queries at ingest into 1-minute and 5-minute rollups so dashboard widgets query precomputed buckets rather than scanning raw metric samples.</li>
              <li>Push live updates via WebSocket subscriptions keyed by dashboard identifier so connected clients receive delta refreshes instead of issuing full re-queries.</li>
              <li>Cache query results with time-to-live settings aligned with dashboard refresh intervals and apply singleflight coalescing so hundreds of engineers opening an incident dashboard share a single backend query.</li>
              <li>Load each panel independently with per panel timeouts so fast data sources render immediately while slow or degraded backends display localized loading states.</li>
              <li>Implement alert evaluation as a deterministic state machine moving from OK to PENDING to FIRING, incorporating hysteresis to prevent flapping on noisy telemetry thresholds.</li>
              <li>Add random jitter to auto-refresh intervals so thousands of active client browser tabs do not synchronize their requests on the same second.</li>
              <li>Highlight the common operational trap of permitting every browser refresh to trigger raw database queries, which causes catastrophic query stampedes during critical outages.</li>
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
          <p>
            Architectural decisions in real time dashboards balance client rendering interactivity against server computational load, and persistent WebSocket streams against cacheable HTTP polling.
          </p>
          <section>
            <h3>Server-Side vs Client-Side Dashboard Rendering</h3>
            <p>
              Evaluating client side canvas and SVG graph rendering against server-rendered static image panels shapes browser memory consumption and interactive drill-down capabilities.
            </p>
            <ContentTable
              headers={["Approach", "Interactivity", "Server Resource Load", "Large Dataset Handling"]}
              rows={[
                {
                  approach: "Client-side rendering (e.g., Grafana, WebGL canvas)",
                  interactivity: "High interactivity with client side zoom, pan, hover tooltips, and time range adjustments.",
                  serverResourceLoad: "Low server load because servers only transmit downsampled JSON vector points.",
                  largeDatasetHandling: "High browser memory usage if series downsampling is omitted, risking client frame drops.",
                },
                {
                  approach: "Server-side rendering (e.g., headless browser or PNG generation)",
                  interactivity: "Static image representation with zero client interactivity, where tooltips and zoom require fresh requests.",
                  serverResourceLoad: "Substantial server CPU and memory overhead required to execute image rendering libraries.",
                  largeDatasetHandling: "Predictable browser performance because clients load static images regardless of data point volume.",
                },
              ]}
            />
          </section>
          <section>
            <h3>WebSocket Push Streaming vs Periodic HTTP Polling</h3>
            <p>
              Choosing between persistent bidirectional WebSocket connections and decoupled periodic HTTP polling impacts gateway connection scale, cache hit rates, and incident survivability.
            </p>
            <ContentTable
              headers={["Dimension", "WebSocket Push Streaming", "Periodic HTTP Polling"]}
              rows={[
                {
                  dimension: "Connection Lifecycle",
                  websocketPushStreaming: "Long-lived persistent TCP and TLS state maintained per active browser tab.",
                  periodicHttpPolling: "Short-lived stateless HTTP requests opened and closed per refresh cycle.",
                },
                {
                  dimension: "Update Latency",
                  websocketPushStreaming: "Sub-second delivery of new metric data points as soon as aggregation completes.",
                  periodicHttpPolling: "Update latency bounded by the client polling interval, typically 10 to 60 seconds.",
                },
                {
                  dimension: "Edge Cacheability",
                  websocketPushStreaming: "Bypasses standard HTTP caching layers and requires application-level distribution brokers.",
                  periodicHttpPolling: "Highly cacheable via CDN edges, API gateways, and Redis reverse proxy caches.",
                },
                {
                  dimension: "Incident Survivability",
                  websocketPushStreaming: "Mass disconnects cause reconnection storms that can exhaust gateway file descriptors.",
                  periodicHttpPolling: "Standard HTTP retry backoff and client jitter naturally distribute network demand.",
                },
              ]}
            />
          </section>
        </div>
      ),
    },
  ],
};
