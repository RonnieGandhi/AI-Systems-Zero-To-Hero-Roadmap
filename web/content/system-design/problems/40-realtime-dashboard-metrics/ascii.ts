export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────┐
│                      Dashboard Frontend (SPA)                      │
│                                                                    │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  ┌────────────┐ │
│  │ Panel 1     │  │ Panel 2     │  │ Panel 3     │  │ Panel N    │ │
│  │ Time-series │  │ Stat/Gauge  │  │ Table       │  │ Heatmap    │ │
│  │ Chart       │  │             │  │             │  │            │ │
│  │             │  │             │  │             │  │            │ │
│  │ Auto-refresh│  │ Auto-refresh│  │ Auto-refresh│  │ Auto-ref.  │ │
│  │ every 15s   │  │ every 15s   │  │ every 60s   │  │ every 15s  │ │
│  └──────┬──────┘  └───────┬─────┘  └─────┬───────┘  └──────┬─────┘ │
│         │ independent     │              │                 │       │
│         │ queries         │              │                 │       │
└─────────┼─────────────────┼──────────────┼─────────────────┼───────┘
          │                 │              │                 │
          ▼                 ▼              ▼                 ▼
┌──────────────────────────────────────────────────────────────────────┐
│                   Dashboard API Server (Stateless)                   │
│                                                                      │
│  ┌─────────────────────────────────────────────────────────────────┐ │
│  │                      Query Proxy                                │ │
│  │                                                                 │ │
│  │  Request: {datasource: "prometheus",                            │ │
│  │           query: "rate(http_requests_total{svc='api'}[5m])",    │ │
│  │           from: "now-6h", to: "now", step: "1m"}                │ │
│  │                                                                 │ │
│  │  Pipeline:                                                      │ │
│  │  1. Auth check (JWT → user → org → permissions)                 │ │
│  │  2. Template variable substitution ($service → "api-gateway")   │ │
│  │  3. Query hash = SHA256(datasource + query + time_range)        │ │
│  │  4. Cache check (Redis) → if HIT → return cached result         │ │
│  │  5. Singleflight: if same query in-flight → wait for result     │ │
│  │  6. Execute against data source                                 │ │
│  │  7. Transform: math expressions, unit conversion, renaming      │ │
│  │  8. Cache result (TTL = panel refresh interval)                 │ │
│  │  9. Return JSON response                                        │ │
│  └───────────────────────────┬─────────────────────────────────────┘ │
│                              │                                       │
│  ┌────────────┐  ┌───────────┼────────────┐  ┌─────────────────────┐ │
│  │ Dashboard  │  │  Data Source Routing   │  │  Alert Evaluation   │ │
│  │ CRUD       │  │                        │  │  Engine             │ │
│  │            │  │  ┌──────────────────┐  │  │                     │ │
│  │ Create,    │  │  │ Prometheus       │  │  │  Every eval_interval│ │
│  │ Read,      │  │  │ (PromQL)         │  │  │  (10s-60s):         │ │
│  │ Update,    │  │  ├──────────────────┤  │  │  • Execute query    │ │
│  │ Delete,    │  │  │ ClickHouse       │  │  │  • Compare vs       │ │
│  │ Version    │  │  │ (SQL)            │  │  │    threshold        │ │
│  │            │  │  ├──────────────────┤  │  │  • If breached N    │ │
│  │            │  │  │ Elasticsearch    │  │  │    consecutive      │ │
│  │            │  │  │ (Lucene query)   │  │  │    evals → FIRE     │ │
│  │            │  │  ├──────────────────┤  │  │  • Notify via       │ │
│  │            │  │  │ PostgreSQL       │  │  │    PagerDuty/Slack  │ │
│  │            │  │  │ (SQL)            │  │  │                     │ │
│  │            │  │  └──────────────────┘  │  │                     │ │
│  └─────┬──────┘  └────────────────────────┘  └─────────────────────┘ │
└────────┼─────────────────────────────────────────────────────────────┘
         │
┌────────▼────────────────────────────────────────┐
│          PostgreSQL (Dashboard Store)           │
│                                                 │
│  • dashboards (config JSONB, version, org_id)   │
│  • dashboard_versions (audit trail)             │
│  • users, orgs, permissions                     │
│  • alert_rules, alert_state                     │
│  • annotations (deployment markers on charts)   │
└────────┬────────────────────────────────────────┘
         │
┌────────▼──────┐
│  Redis Cache  │  Query result cache (TTL = refresh interval)
│               │  Dashboard config cache (TTL = 5 min)
│               │  Active alert state cache
└───────────────┘
`;
