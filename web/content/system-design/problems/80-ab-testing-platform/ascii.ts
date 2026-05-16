export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                    ASSIGNMENT PATH (< 5 ms)                            │
│                                                                        │
│  Client / Server ──> Experiment SDK (embedded library)                 │
│                          │                                             │
│                   ┌──────▼──────┐                                      │
│                   │ Assignment  │                                      │
│                   │ Engine      │                                      │
│                   │ (in-process │                                      │
│                   │  hash-based │                                      │
│                   │  assignment)│                                      │
│                   └──────┬──────┘                                      │
│                          │                                             │
│               ┌──────────┴──────────┐                                  │
│               │                     │                                  │
│        ┌──────▼──────┐       ┌──────▼───────┐                          │
│        │ Local Cache │       │ Redis        │                          │
│        │ (experiment │       │ (experiment  │                          │
│        │  configs,   │       │  configs,    │                          │
│        │  refreshed  │       │  layer       │                          │
│        │  every 60s) │       │  assignments)│                          │
│        └─────────────┘       └──────┬───────┘                          │
│                                     │                                  │
│                              ┌──────▼──────┐                           │
│                              │ PostgreSQL  │                           │
│                              │ (experiment │                           │
│                              │  definitions│                           │
│                              │  variants,  │                           │
│                              │  layers,    │                           │
│                              │  lifecycle) │                           │
│                              └─────────────┘                           │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│                    EVENT PIPELINE                                      │
│                                                                        │
│  SDK (client/server) ──> event { experiment_id, variant, user_id,      │
│                                  event_type, value, timestamp }        │
│          │                                                             │
│   ┌──────▼───────┐                                                     │
│   │    Kafka     │  (experiment-events topic,                          │
│   │              │   partitioned by experiment_id)                     │
│   └──────┬───────┘                                                     │
│          │                                                             │
│   ┌──────▼─────────────────────────────────────────────────────┐       │
│   │                 Flink Pipeline                             │       │
│   │                                                            │       │
│   │  1. Real-time metric aggregation per (experiment, variant) │       │
│   │     - impressions, conversions, revenue (tumbling 1-min)   │       │
│   │  2. Guardrail metric monitoring                            │       │
│   │     - crash_rate, p99_latency, error_rate per variant      │       │
│   │     - If degradation > 2 stddev -> auto-pause experiment   │       │
│   │  3. Sample Ratio Mismatch (SRM) detection                  │       │
│   │     - Expected: 50/50 split. Actual: 48/52 -> alert        │       │
│   │     - Chi-squared test on assignment counts                │       │
│   └──────┬─────────────────────────────────────────────────────┘       │
│          │                                                             │
│   ┌──────▼───────┐     ┌───────────────────┐     ┌─────────────────┐   │
│   │ ClickHouse   │     │ Statistics Engine │     │ Experiment      │   │
│   │ (raw events, │────>│ (batch, hourly)   │────>│ Dashboard       │   │
│   │  aggregated  │     │                   │     │ (React UI)      │   │
│   │  metrics per │     │ - p-value         │     │                 │   │
│   │  experiment/ │     │ - confidence      │     │ - lift per      │   │
│   │  variant/    │     │   interval        │     │   variant       │   │
│   │  day)        │     │ - power analysis  │     │ - significance  │   │
│   │              │     │ - Bayesian        │     │ - guardrails    │   │
│   │              │     │   posterior       │     │ - SRM warnings  │   │
│   └──────────────┘     │ - sequential      │     │ - recommended   │   │
│                        │   testing bounds  │     │   action        │   │
│                        └───────────────────┘     └─────────────────┘   │
└────────────────────────────────────────────────────────────────────────┘
`;
