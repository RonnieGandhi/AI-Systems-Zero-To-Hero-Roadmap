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
│    │ (real-time  │            │   threshold   │                   │    │
│    │  features:  │            └───────┬───────┘                   │    │
│    │  velocity,  │                    │                           │    │
│    │  device     │            ┌───────▼───────────────────────────▼──┐ │
│    │  history,   │            │ Decision Aggregator                  │ │
│    │  geo)       │            │ final = 0.5*xgb + 0.3*ae + 0.2*rules │ │
│    │             │            │                                      │ │
│    │ ClickHouse  │            │ < 0.3: ALLOW   0.3-0.7: REVIEW       │ │
│    │ (historical │            │ > 0.7: BLOCK                         │ │
│    │  features:  │            └──────┬──────┬──────┬─────────────────┘ │
│    │  30d avg,   │                   │      │      │                   │
│    │  patterns)  │                   │      │      │                   │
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
│          │  review     │           │  real-time  │  │  recall per │   │
│          │  queue,     │           │  features   │  │  category)  │   │
│          │  decisions) │           │  in Redis)  │  └─────────────┘   │
│          └──────┬──────┘           └─────────────┘                    │
│                 │                                                     │
│          ┌──────▼──────┐           ┌────────────────────┐             │
│          │ Feedback    │           │ Model Training     │             │
│          │ Pipeline    │──────────>│ Pipeline (weekly)  │             │
│          │ (analyst    │           │ - Spark feature    │             │
│          │  decisions  │           │   engineering      │             │
│          │  -> labeled │           │ - XGBoost retrain  │             │
│          │  training   │           │ - A/B test new vs  │             │
│          │  data)      │           │   old model        │             │
│          └─────────────┘           │ - Auto-deploy if   │             │
│                                    │   metrics improve  │             │
│                                    └────────────────────┘             │
│                                                                       │
│  DATA STORES:                                                         │
│  ┌──────────┐ ┌────────┐ ┌───────┐ ┌───────────┐ ┌────────┐           │
│  │PostgreSQL│ │ Redis  │ │ Kafka │ │ ClickHouse│ │ S3     │           │
│  │(rules,   │ │(real-  │ │(all   │ │(historical│ │(model  │           │
│  │ cases,   │ │ time   │ │events)│ │ events,   │ │ artif- │           │
│  │ decisions│ │ feat-  │ │       │ │ features) │ │ acts)  │           │
│  │ feedback)│ │ ures)  │ │       │ │           │ │        │           │
│  └──────────┘ └────────┘ └───────┘ └───────────┘ └────────┘           │
└───────────────────────────────────────────────────────────────────────┘
`;
