export const architectureAscii = `
┌──────────────┐     ┌──────────────┐
│  Purchase    │     │  Download    │
│  Service     │     │  Service     │
└──────┬───────┘     └───────┬──────┘
       │                     │
       └─────────┬───────────┘
                 │
          ┌──────▼───────┐
          │    Kafka     │  ← ranking-events topic
          │              │
          └──────┬───────┘
                 │
       ┌─────────┤
       │         │
┌──────▼──────┐  │
│ Apache Flink│  │  ← Real-time aggregation
│ (Stream     │  │
│ Processing) │  │
└──────┬──────┘  │
       │         │
┌──────▼──────┐  │
│   Redis     │  │  ← Sorted Sets for top K
│  (Ranking   │  │
│   Cache)    │  │
└──────┬──────┘  │
       │         │
┌──────▼──────┐  │  ┌──────────────┐
│  Ranking    │  │  │  Batch       │
│  Service    │  │  │  Pipeline    │  ← Hourly Spark job for recalibration
│  (API)      │  │  │  (Spark)     │
└─────────────┘  │  └──────┬───────┘
                 │         │
                 │  ┌──────▼────────┐
                 └─►│  Cassandra    │  ← Historical rankings + raw events
                    │  / ClickHouse │
                    └───────────────┘
`;
