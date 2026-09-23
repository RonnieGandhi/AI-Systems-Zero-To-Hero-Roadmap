export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────────────────┐
│                         DASHBOARD FRONTEND (SPA)                                   │
│                                                                                    │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐                │
│  │ Panel 1     │  │ Panel 2     │  │ Panel 3     │  │ Panel N     │                │
│  │ Time-series │  │ Stat/Gauge  │  │ Table       │  │ Heatmap     │                │
│  │             │  │             │  │             │  │             │                │
│  │ Independent │  │ Independent │  │ Independent │  │ Independent │                │
│  │ async query │  │ async query │  │ async query │  │ async query │                │
│  │ Auto-refresh│  │ Auto-refresh│  │ Auto-refresh│  │ Auto-refresh│                │
│  │ 10s to 5m   │  │ 10s to 5m   │  │ 10s to 5m   │  │ 10s to 5m   │                │
│  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘                │
│         └────────────────┴────────────────┴────────────────┘                       │
│                    HTTPS queries / WebSocket deltas                                │
└──────────────────────────────────────┬─────────────────────────────────────────────┘
                                       │
┌──────────────────────────────────────▼──────────────────────────────────────────────┐
│                    DASHBOARD API / WEBSOCKET GATEWAY (STATELESS)                    │
│                                                                                     │
│  ┌───────────────────────────────────────────────────────────────────────────────┐  │
│  │ QUERY PROXY                                                                   │  │
│  │                                                                               │  │
│  │  1. Auth: user → org → permissions                                            │  │
│  │  2. Validate template variables and query safety                              │  │
│  │  3. Enforce read-only, time-range, complexity, cardinality, result-size       │  │
│  │     limits before cache access or execution                                   │  │
│  │  4. Cache key = SHA256(org + authz_scope + datasource + normalized query +    │  │
│  │     aligned range + step + max_data_points)                                   │  │
│  │  5. Redis hit → return validated normalized upstream result                   │  │
│  │  6. Miss → in-process singleflight + short-lived Redis inflight lock          │  │
│  │  7. Execute against routed upstream data source                               │  │
│  │  8. Cache normalized result before panel-specific transformations             │  │
│  │  9. LTTB / math / unit conversion / rename → JSON response or WebSocket delta │  │
│  └──────────────────────────────────────────┬────────────────────────────────────┘  │
│                                             │                                       │
│       ┌─────────────────┐      ┌────────────┴──────────┐      ┌─────────────────┐   │
│       │ Dashboard CRUD  │      │ Data Source Router    │      │ Alert Evaluator │   │
│       │                 │      │                       │      │                 │   │
│       │ • Create / Read │      │ • Prometheus / PromQL │      │ • Scheduled     │   │
│       │ • Update / Del. │      │ • ClickHouse / SQL    │      │   evaluation    │   │
│       │ • Versioned     │      │ • Elasticsearch       │      │ • Shared query  │   │
│       │   config        │      │ • PostgreSQL read-only│      │   path + cache  │   │
│       │ • Optimistic    │      │ • Approved custom API │      │ • PENDING →     │   │
│       │   concurrency   │      │ • Regional routing    │      │   FIRING        │   │
│       └────────┬────────┘      └───────────┬───────────┘      │ • Hysteresis    │   │
│                │                           │                  │ • Stable event  │   │
│                │                           │                  │   ID for retry  │   │
│                │                           │                  └────────┬────────┘   │
└────────────────┼───────────────────────────┼───────────────────────────┼────────────┘
                 │                           │                           │
        ┌────────▼────────┐       ┌──────────▼──────────┐      ┌─────────▼────────┐
        │   PostgreSQL    │       │ Regional Telemetry  │      │ PagerDuty /      │
        │                 │       │ + Rollup Backends   │      │ Slack            │
        │ • dashboards    │       │                     │      │ Webhook targets  │
        │ • dashboard_    │       │ • Prometheus        │      └──────────────────┘
        │   versions      │       │ • ClickHouse        │
        │ • alert_rules   │       │ • Elasticsearch     │
        │ • alert_        │       │ • PostgreSQL        │
        │   evaluation_   │       │ • Approved custom   │
        │   state         │       │   API sources       │
        │ • users / orgs  │       │ • 1m / 5m rollups   │
        │ • permissions   │       │ • Materialized      │
        │ • annotations   │       │   views             │
        │                 │       └─────────────────────┘
        │ Primary write   │
        │ region with     │
        │ async replicas  │
        └────────┬────────┘
                 │
                 │ Dashboard configuration read locality
                 ▼
        ┌─────────────────────┐
        │ PostgreSQL Read     │
        │ Replicas            │
        │ • dashboard config  │
        │ • version history   │
        └─────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────────────┐
│                               REDIS CLUSTER                                         │
│                                                                                     │
│  ┌─────────────────────┐  ┌─────────────────────┐  ┌─────────────────────────────┐  │
│  │ Query Result Cache  │  │ Inflight Coalescing │  │ Dashboard Config Cache      │  │
│  │                     │  │                     │  │                             │  │
│  │ org + authz scoped  │  │ query_inflight:{...}│  │ dashboard_config:{id}       │  │
│  │ normalized result   │  │ short-lived lock    │  │ versioned configuration     │  │
│  │ TTL = effective     │  │ across proxy nodes  │  │ TTL ≈ 5 min                 │  │
│  │ panel refresh       │  │                     │  │ invalidated on mutation     │  │
│  └─────────────────────┘  └─────────────────────┘  └─────────────────────────────┘  │
│                                                                                     │
│  dashboard_viewers:{dashboard_id}:{view_scope_hash}                                 │
│  • connection membership  • 30s heartbeat  • 60s TTL  • stale entry pruning         │
└─────────────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────────────┐
│                     UPSTREAM METRICS PLATFORM (SEPARATE SYSTEM)                     │
│                                                                                     │
│  Telemetry Ingestion → Stream Processing → 1m / 5m Rollups → Regional TSDBs         │
│                                                                                     │
│  The dashboard system consumes these stores. It does not own application            │
│  instrumentation or the primary telemetry ingestion pipeline.                       │
└─────────────────────────────────────────────────────────────────────────────────────┘
`;
