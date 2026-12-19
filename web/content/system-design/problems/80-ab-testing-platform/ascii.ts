export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│  ASSIGNMENT PATH (< 5 ms, no Kafka)                                    │
│                                                                        │
│  Server app + SDK (in-process)            Thin client (web, mobile)    │
│        │                                        │                      │
│ ┌──────▼────────────┐                  ┌────────▼─────────────┐        │
│ │ Assignment Engine │                  │ Assignment Service   │        │
│ │ (layer hash +     │                  │ (stateless, bulk     │        │
│ │  variant hash,    │                  │  assignments per     │        │
│ │  cached snapshot) │                  │  user, same hash)    │        │
│ └──────▲────────────┘                  └────────▲─────────────┘        │
│        │  refresh every 60 s (poll or SSE)      │                      │
│        └──────────────────┬─────────────────────┘                      │
│                    ┌──────┴───────┐                                    │
│                    │ Regional     │                                    │
│                    │ Config Relay │                                    │
│                    └──────▲───────┘                                    │
│                           │ versioned snapshot                         │
│                    ┌──────┴───────┐      ┌─────────────────────┐       │
│                    │ Redis        │◄─────│ PostgreSQL          │       │
│                    │ (snapshot)   │      │ (experiments,       │       │
│                    └──────────────┘      │  layers, ranges)    │       │
│                                          └─────────────────────┘       │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│  EVENT PIPELINE                                                        │
│                                                                        │
│  SDK batches { event_id, user_id, experiment_id, variant, event_type } │
│        │                                                               │
│ ┌──────▼───────────┐                                                   │
│ │ Event Collector  │ (stateless HTTP, idempotent producer)             │
│ └──────┬───────────┘                                                   │
│ ┌──────▼───────────────────────────────────────────────┐               │
│ │ Kafka experiment-events (64 partitions, key user_id) │               │
│ └──────┬───────────────────────────────────────────────┘               │
│ ┌──────▼──────────────────────────────────────────────────────────┐    │
│ │ Flink                                                           │    │
│ │ 1. Dedupe on event_id, keep first exposure per user+experiment  │    │
│ │ 2. Per-user daily totals, upserted every minute                 │    │
│ │ 3. Guardrails: crash_rate, p99_latency, error_rate per variant  │    │
│ │    sustained one-sided z > 3 for 15 min -> auto-pause           │    │
│ │ 4. SRM check: chi-squared on assignment counts, alert p < 0.001 │    │
│ └──────┬──────────────────────────────────────────────────────────┘    │
│        │                                                               │
│ ┌──────▼───────┐   ┌────────────────┐   ┌────────────────────┐         │
│ │ ClickHouse   │──>│ Statistics     │──>│ Experiment         │         │
│ │ (per-user    │   │ Engine (hourly)│   │ Dashboard          │         │
│ │  rollups,    │   │ - z-test, CI   │   │ - lift, p-value    │         │
│ │  ~30 GB/day) │   │ - mSPRT early  │   │ - guardrails, SRM  │         │
│ └──────────────┘   │ - correction   │   └────────────────────┘         │
│                    └────────────────┘   Flink also archives raw events │
│                                         to object storage (5 TB/day)   │
└────────────────────────────────────────────────────────────────────────┘
`;
