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
       │ flushes      │(raw events) │  ← 256 buckets/hr (16 MB avg, 84 MB peak hr)
       │ top-K (60s)  └──────┬──────┘
       │                     │ parallel bucket reads (hourly)
       │                     ▼
┌──────▼──────┐       ┌─────────────┐
│    Redis    │       │    Batch    │  ← Hourly Spark job reads the closed hour (~4 GB)
│  (Ranking   │       │  Pipeline   │  ← Exact hourly totals, merged with the live hour by Flink
│   Cache)    │       │   (Spark)   │  ← Never writes Redis, so Flink is the only board writer
└──────┬──────┘       └──────┬──────┘
       │ serves active       │ writes hourly totals and snapshots
       │ top-K (<5ms)        │ (daily/weekly/monthly)
       ▼                     ▼
┌─────────────┐       ┌─────────────┐
│   Ranking   │       │  Cassandra  │  ← historical_rankings snapshots
│   Service   │──────►│ (historical │  ← Queries point-in-time rankings by date
│  (Read API) │       │  rankings)  │  ← Partitioned by (category, geography, period, metric)
└─────────────┘       └─────────────┘
`;
