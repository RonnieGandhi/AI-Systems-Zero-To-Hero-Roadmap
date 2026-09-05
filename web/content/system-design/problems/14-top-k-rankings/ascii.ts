export const architectureAscii = `
┌─────────────┐       ┌─────────────┐
│  Purchase   │       │  Download   │
│  Service    │       │  Service    │
│ (event API) │       │ (event API) │
└──────┬──────┘       └──────┬──────┘
       │                     │
       └──────────┬──────────┘
                  │ publish events (idempotent producer, RF=3)
           ┌──────▼──────┐
           │    Kafka    │  ← ranking-events topic (64 partitions by item_id)
           │ (event log) │  ← Replicated commit log (preserves acknowledged events)
           └──────┬──────┘
                  │
       ┌──────────┴──────────┐
       │ (Real-Time Path)    │ (Batch Path)
┌──────▼──────┐       ┌──────▼──────┐
│Apache Flink │       │    Event    │  ← Consumer group: batch event archiver
│ (min-heap + │       │  Archiver   │  ← Batches events into Cassandra hourly buckets
│ CMS top-K)  │       └──────┬──────┘
└──────┬──────┘              │ batch inserts (date, hour, bucket)
       │                     ▼
       │              ┌─────────────┐
       │              │  Cassandra  │  ← ranking_events (raw event log)
       │ flushes      │(raw events) │  ← 64 deterministic buckets/hr (under 100 MB)
       │ top-K (60s)  └──────┬──────┘
       │                     │ parallel bucket reads (hourly)
       │                     ▼
┌──────▼──────┐       ┌─────────────┐
│    Redis    │       │    Batch    │  ← Hourly Spark job (exact batch reconciliation)
│  (Ranking   │◄──────│  Pipeline   │  ← Overwrites Redis with exact counts (corrects CMS drift)
│   Cache)    │       │   (Spark)   │  ← Sorted Sets: ranking:{category}:{geography}:{period}:{metric}
└──────┬──────┘       └──────┬──────┘
       │ serves active       │ writes historical snapshots
       │ top-K (<5ms)        │ (daily/weekly/monthly)
       ▼                     ▼
┌─────────────┐       ┌─────────────┐
│   Ranking   │       │  Cassandra  │  ← historical_rankings snapshots
│   Service   │──────►│ (historical │  ← Queries point-in-time rankings by date
│  (Read API) │       │  rankings)  │  ← Partitioned by (category, geography, period, metric)
└─────────────┘       └─────────────┘
`;
