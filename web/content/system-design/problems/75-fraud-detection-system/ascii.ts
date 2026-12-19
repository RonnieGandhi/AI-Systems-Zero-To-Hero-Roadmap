export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                    REAL-TIME SCORING PATH (< 100 ms)                   │
│                                                                        │
│  Transaction ──> API Gateway ──> Fraud Scoring Service                 │
│                                       │                                │
│           ┌───────────────────────────┼───────────────────────────┐    │
│           │                           │                           │    │
│    ┌──────▼──────┐            ┌───────▼───────┐           ┌───────▼──┐ │
│    │ Feature     │            │ Rule Engine   │           │ ML Model │ │
│    │ Service     │            │ (in-memory,   │           │ Service  │ │
│    │ (compute    │            │  configurable │           │ (in-proc │ │
│    │  200 feat-  │            │  JSON rules)  │           │  XGBoost │ │
│    │  ures in    │            │               │           │  + Auto- │ │
│    │  < 30 ms)   │            │ - impossible  │           │  encoder)│ │
│    └──────┬──────┘            │   travel      │           └───────┬──┘ │
│           │                   │ - velocity    │                   │    │
│    ┌──────▼──────┐            │   breach      │                   │    │
│    │ Redis       │            │ - amount      │                   │    │
│    │ (features:  │            │   threshold   │                   │    │
│    │  velocity   │            └───────┬───────┘                   │    │
│    │   (inline   │                    │                           │    │
│    │   ZADD),    │            ┌───────▼───────────────────────────▼──┐ │
│    │  device     │            │ Decision Aggregator                  │ │
│    │  history,   │            │ final = 0.5*xgb + 0.3*ae + 0.2*graph │ │
│    │             │            │                                      │ │
│    │  geo, graph │            │ < 0.3: ALLOW   0.3-0.7: REVIEW       │ │
│    │  risk, 30d  │            │ > 0.7: BLOCK (rules only tighten)    │ │
│    │   aggregates│            └──────┬──────┬──────┬─────────────────┘ │
│    │   (nightly  │                   │      │      │                   │
│    │  Spark load)│                   │      │      │                   │
│    └─────────────┘                   ▼      ▼      ▼                   │
│                                    ALLOW  REVIEW  BLOCK                │
└──────────────────────────────────────│──────│──────│───────────────────┘
                                       │      │      │
┌──────────────────────────────────────│──────│──────│──────────────────┐
│                               ASYNC LAYER   │      │                  │
│                                      │      │      │                  │
│                              ┌───────▼──────▼──────▼────┐             │
│                              │         Kafka            │             │
│                              │ (fraud-scoring-events)   │             │
│                              └──────┬──────┬──────┬─────┘             │
│                                     │      │      │                   │
│                 ┌───────────────────┘      │      └────────┐          │
│                 │                          │               │          │
│          ┌──────▼──────┐           ┌───────▼─────┐  ┌──────▼──────┐   │
│          │ Case Mgmt   │           │ Feature     │  │ Analytics   │   │
│          │ Service     │           │ Updater     │  │ (ClickHouse │   │
│          │ (analyst    │           │ (Flink:     │  │  model perf,│   │
│          │  dashboard, │           │  update     │  │  precision/ │   │
│          │  review     │           │  device,    │  │  recall per │   │
│          │  queue,     │           │  merchant,  │  │  category)  │   │
│          │  decisions) │           │  location)  │  └─────────────┘   │
│          └──────┬──────┘           └─────────────┘                    │
│                 │                                                     │
│          ┌──────▼──────┐           ┌────────────────────┐             │
│          │ Feedback    │           │ Model Training     │             │
│          │ Pipeline    │──────────>│ Pipeline (weekly)  │             │
│          │ (analyst    │           │ - Spark feature    │             │
│          │  decisions  │           │   engineering      │             │
│          │  -> labeled │           │ - XGBoost retrain  │             │
│          │  training   │           │ - Shadow 3 days,   │             │
│          │  data)      │           │   1% canary, ramp  │             │
│          └─────────────┘           │ - Auto-rollback if │             │
│                                    │   block rate > 2x  │             │
│                                    └────────────────────┘             │
│  NIGHTLY BATCH LANE (Spark, about 4 h, off the payment path):         │
│  graph build -> Louvain rings -> flagged members -> Redis graph:risk  │
│  30-day aggregates -> Redis user_hist                                 │
│                                                                       │
│  DATA STORES:                                                         │
│  ┌──────────┐ ┌────────┐ ┌───────┐ ┌───────────┐ ┌────────┐           │
│  │PostgreSQL│ │ Redis  │ │ Kafka │ │ ClickHouse│ │ S3     │           │
│  │(rules,   │ │(real-  │ │(all   │ │(decisions │ │(model  │           │
│  │ cases,   │ │ time   │ │events)│ │ and model │ │ artif- │           │
│  │ decisions│ │ feat-  │ │       │ │ history)  │ │ acts)  │           │
│  │ feedback)│ │ ures)  │ │       │ │           │ │        │           │
│  └──────────┘ └────────┘ └───────┘ └───────────┘ └────────┘           │
└───────────────────────────────────────────────────────────────────────┘
`;
