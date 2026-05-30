export const diagram1 = `
        Metrics Ingestion & Query Path
  App / Sidecar ──► scrape or push ──► Collector / Agent
                                            │
                    ┌───────────────────────┼───────────────────────┐
                    ▼                       ▼                       ▼
              Hot TSDB (15d)          Rollup tier (90d)        Cold object store (years)
              raw resolution          5m / 1h aggregates       compliance / ML features
                    │                       │
                    └───────────┬───────────┘
                                ▼
                         Grafana / Alertmanager
                         (rate(), histogram_quantile)`;

export const diagram2 = `
        Time-Series Identity (Labels = Cardinality Risk)
  metric_name{service="checkout", region="us-east", pod="checkout-7f2a"}
       │
       └── each unique label-set = one series
           10k pods × 50 metrics × 3 regions → millions of active series`;

export const diagram3 = `
        Downsampling Ladder (Storage vs Query Cost)
  Raw (10s) ──► 1m rollups ──► 5m ──► 1h ──► 1d
     │              │            │       │      └── long-term SLO dashboards
     │              │            │       └── incident triage (last 30d)
     │              │            └── weekly capacity planning
     └── real-time alerting (last hours)`;

export const diagram4 = ``;
export const diagram5 = ``;
export const diagram6 = ``;
