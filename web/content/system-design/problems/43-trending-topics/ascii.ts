export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│                                      EVENT SOURCES                                           │
│                                                                                              │
│  Tweets / Searches / Posts / News Articles                                                   │
│  text + hashtags / query events / social events / RSS or webhooks                            │
└───────────────────────────────────────────────┬──────────────────────────────────────────────┘
                                                │
                                                ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│                                  KAFKA: raw-events                                           │
│                                                                                              │
│  500K events/sec • 64 partitions • RF=3 • min.insync.replicas=2 • acks=all • 24h retention   │
│  Stable eventId is reused across producer retries • raw ingress distributed broadly          │
│  rather than partitioned by region alone                                                     │
└───────────────────────────────────────────────┬──────────────────────────────────────────────┘
                                                │
                                                ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│                              FLINK STREAM PROCESSING PIPELINE                                │
│                                                                                              │
│  ┌────────────────────────────┐                                                              │
│  │ TOPIC EXTRACTOR            │                                                              │
│  │ • Hashtags                 │                                                              │
│  │ • NER / entities           │                                                              │
│  │ • Keywords                 │                                                              │
│  │ • Canonical topic_id       │                                                              │
│  │ • Normalize text           │                                                              │
│  └──────────────┬─────────────┘                                                              │
│                 │ normalized-events                                                          │
│                 ▼                                                                            │
│  ┌────────────────────────────┐                                                              │
│  │ SPAM / BOT FILTER          │                                                              │
│  │ • Account age              │                                                              │
│  │ • HLL account diversity    │                                                              │
│  │ • Bounded SimHash          │                                                              │
│  │ • Growth anomaly           │                                                              │
│  │ • Geographic anomaly       │                                                              │
│  │ • Suppress / penalize      │                                                              │
│  │   suspicious candidates    │                                                              │
│  └──────────────┬─────────────┘                                                              │
│                 │ filtered-events                                                            │
│                 ▼                                                                            │
│  ┌───────────────────────────────────────────────────────────────────────────────────────┐   │
│  │ TREND DETECTOR / RANKER                                                               │   │
│  │                                                                                       │   │
│  │ Key: (region, topic_id)                                                               │   │
│  │ Hot topic key: (region, topic_id, event_hash % 100)                                   │   │
│  │ Secondary merge restores canonical (region, topic_id) aggregation                     │   │
│  │                                                                                       │   │
│  │ 1. 5-minute EVENT-TIME sliding window, 1-minute slide                                 │   │
│  │    Watermarks + bounded allowed lateness                                              │   │
│  │                                                                                       │   │
│  │ 2. Seasonal baseline: 4-week average for the same local hour and day-of-week          │   │
│  │    Read from Redis regional baseline cache                                            │   │
│  │                                                                                       │   │
│  │ 3. velocity = (V_current - V_baseline) / max(V_baseline, 10)                          │   │
│  │    + minimum-support gate                                                             │   │
│  │                                                                                       │   │
│  │ 4. Count-Min Sketch + heavy-hitter promotion                                          │   │
│  │    Approximate all topics with exact counters for bounded candidates                  │   │
│  │                                                                                       │   │
│  │ 5. Lifecycle: Emerging → Peak → Decaying → Normalized                                 │   │
│  │                                                                                       │   │
│  │ 6. Rank by velocity, apply penalties / suppression                                    │   │
│  │    → Top 50 per region every 60s                                                      │   │
│  └───────────────────────────────────────────────────────────────────────────────────────┘   │
│                                                                                              │
│  Checkpointed keyed state: Embedded RocksDB • EXACTLY-ONCE state consistency                 │
└───────────────────────────────────────────────┬──────────────────────────────────────────────┘
                                                │
                  ┌─────────────────────────────┼─────────────────────────────┐
                  │                             │                             │
                  ▼                             ▼                             ▼
┌──────────────────────────────┐   ┌─────────────────────────────┐   ┌──────────────────────────┐
│ REDIS SERVING STORE          │   │ KAFKA DOWNSTREAM (OPTIONAL) │   │ CLICKHOUSE HISTORY       │
│                              │   │                             │   │                          │
│ trending:{region}            │   │ • Transactional downstream  │   │ topic_hourly_counts      │
│ ZSET scored by velocity      │   │   consumers as needed       │   │ trend_snapshots          │
│                              │   │ • Analytics / replay path   │   │ 35-day hourly data       │
│ topic_ctx:{region}:{topic_id}│   └─────────────────────────────┘   │ 10 GB/day target         │
│ HSET metadata                │                                     │                          │
│                              │                                     │ Feeds weekly baseline job│
│ Hot-read mode:               │                                     └──────────────┬───────────┘
│ trending:{region}:{shard}    │                                                    │
│ Query shards in parallel     │                                                    ▼
│ and merge local Top-K        │                                      ┌───────────────────────────┐
└──────────────┬───────────────┘                                      │ SPARK WEEKLY BASELINE JOB │
               │                                                      │ 4-week avg by local       │
               │                                                      │ day/hour                  │
               │                                                      └──────────────┬────────────┘
               │                                                                     │
               │                                                                     ▼
               │                                                     ┌────────────────────────────┐
               │                                                     │ REDIS BASELINE CACHE       │
               │                                                     │                            │
               │                                                     │ baseline:{region}:         │
               │                                                     │ {topic_id}:{day}:{hour}    │
               │                                                     │ stale >14d → fallback      │
               │                                                     └──────────────┬─────────────┘
               │                                                                    │
               │                                             baseline lookup◄───────┘
               │                                                                    │
               ▼                                                                    ▼
┌────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                      TREND API                                                 │
│                                                                                                │
│  GET /api/v1/trends?region=US&count=20&personalized=false                                      │
│  • Read regional Top-K from Redis                                                              │
│  • Hot-read mode merges shard-local Top-K                                                      │
│  • Return topic metadata, velocity, volume, and context                                        │
│  • Shared caching only for non-personalized responses                                          │
│  • Personalized responses remain user scoped and private                                       │
│                                                                                                │
│  Optional personalization: post-score re-rank top 50 regional candidates                       │
│  using user interest embeddings without changing aggregation                                   │
│                                                                                                │
│  GET /api/v1/trends/velocity?topic_id=...&region=US&windowMinutes=5                            │
│  • Return current count, baseline count, velocity, and trend status                            │
└────────────────────────────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│                                  RECOVERY / OPERATIONS                                       │
│                                                                                              │
│  Flink checkpoints every 60s → S3 durable recovery storage                                   │
│  Restore source offsets + operator state from the latest valid checkpoint                    │
│  Redis is a materialized serving view, not the recovery source                               │ 
│                                                                                              │
│  Kafka transactional outputs can preserve exactly-once semantics downstream, while Redis     │
│  materialization remains idempotent rather than transactional with the Flink checkpoint.     │
│                                                                                              │
│  Monitor: Kafka lag • checkpoint completion lag • watermark lag • late events                │
│  • baseline freshness • false positives • Redis hot keys • DLQ volume                        │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
`;
