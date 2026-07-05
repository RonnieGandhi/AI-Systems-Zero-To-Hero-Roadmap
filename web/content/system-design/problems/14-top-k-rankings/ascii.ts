export const architectureAscii = `
┌──────────────┐     ┌──────────────┐
│  Purchase    │     │  Download    │
│  Service     │     │  Service     │
│ (event API)  │     │ (event API)  │
└──────┬───────┘     └───────┬──────┘
       │                     │
       └─────────┬───────────┘
                 │
          ┌──────▼───────┐
          │    Kafka     │  ← ranking-events topic
          │ (partitioned │
          │  by item_id) │
          └──────┬───────┘
                 │
       ┌─────────┼─────────┐
       │         │         │
┌──────▼──────┐  │  ┌──────▼──────┐
│ Apache Flink│  │  │ Event       │
│ (min-heap + │  │  │ Archiver    │──► Cassandra (raw events)
│  CMS top-K) │  │  └─────────────┘
└──────┬──────┘  │
       │         │
┌──────▼──────┐  │
│   Redis     │  │  ← Sorted Sets: ranking:{category}:{period}
│  (Ranking   │  │
│   Cache)    │  │
└──────┬──────┘  │
       │         │
┌──────▼──────┐  │  ┌──────────────┐
│  Ranking    │  │  │  Batch       │
│  Service    │  │  │  Pipeline    │  ← Hourly Spark job for recalibration
│  (Read API) │  │  │  (Spark)     │
└─────────────┘  │  └──────┬───────┘
                 │         │
                 │  ┌──────▼────────┐
                 └─►│  Cassandra    │  ← Historical rankings + raw events
                    │  / ClickHouse │
                    └───────────────┘
`;
