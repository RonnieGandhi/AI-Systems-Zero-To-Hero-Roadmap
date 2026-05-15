export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────┐
│                     Client Instrumentation Layer                      │
│                                                                       │
│  ┌───────────────────┐   ┌───────────────────┐                       │
│  │   Web SDK (JS)    │   │  Mobile SDK       │                       │
│  │                   │   │  (iOS/Android)     │                       │
│  │ • Auto-capture:   │   │                    │                       │
│  │   page views,     │   │ • Lifecycle events │                       │
│  │   clicks, scroll  │   │ • Screen views     │                       │
│  │ • Batching:       │   │ • Offline queue    │                       │
│  │   buffer 5s or    │   │   (SQLite)         │                       │
│  │   20 events       │   │ • Flush on app     │                       │
│  │ • sendBeacon()    │   │   backgrounding    │                       │
│  │   on page unload  │   │                    │                       │
│  │ • localStorage    │   │                    │                       │
│  │   fallback queue  │   │                    │                       │
│  └────────┬──────────┘   └────────┬───────────┘                       │
└───────────┼────────────────────────┼──────────────────────────────────┘
            │   HTTPS POST /collect  │
            ▼                        ▼
┌──────────────────────────────────────────────────────────────────────┐
│              Edge Collector Cluster (Multi-Region)                    │
│                                                                       │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐                  │
│  │ Collector   │  │ Collector   │  │ Collector   │                  │
│  │ us-east     │  │ eu-west     │  │ ap-south    │                  │
│  │             │  │             │  │             │                  │
│  │ Processing: │  │             │  │             │                  │
│  │ 1. Validate │  │ Same flow   │  │ Same flow   │                  │
│  │    schema   │  │             │  │             │                  │
│  │ 2. GeoIP    │  │             │  │             │                  │
│  │    lookup   │  │             │  │             │                  │
│  │    (MaxMind │  │             │  │             │                  │
│  │    in-mem)  │  │             │  │             │                  │
│  │ 3. UA parse │  │             │  │             │                  │
│  │ 4. Bot      │  │             │  │             │                  │
│  │    filter   │  │             │  │             │                  │
│  │ 5. PII      │  │             │  │             │                  │
│  │    scrub    │  │             │  │             │                  │
│  │ 6. Publish  │  │             │  │             │                  │
│  │    to Kafka │  │             │  │             │                  │
│  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘                  │
└─────────┼────────────────┼────────────────┼──────────────────────────┘
          │                │                │
          ▼                ▼                ▼
┌──────────────────────────────────────────────────────────────────────┐
│                    Kafka Cluster (Central)                            │
│                                                                       │
│  Topics:                                                              │
│  ┌─────────────────────────────────────────────────────────────────┐ │
│  │ raw-events          (partitioned by site_id, RF=3)             │ │
│  │ enriched-events     (after processing, ready for storage)       │ │
│  │ session-events      (session-stitched events)                   │ │
│  └─────────────────────────────────────────────────────────────────┘ │
└───────────────────────────┬──────────────────────────────────────────┘
                            │
         ┌──────────────────┼──────────────────┐
         │                  │                  │
┌────────▼────────┐ ┌───────▼───────┐ ┌───────▼───────┐
│  Real-Time      │ │  Batch ETL    │ │  Alert        │
│  Pipeline       │ │  Pipeline     │ │  Pipeline     │
│  (Flink)        │ │  (Spark)      │ │  (Flink)      │
│                 │ │               │ │               │
│  Aggregations:  │ │  Hourly jobs: │ │  Rules:       │
│  • Active users │ │  • Session    │ │  • Error rate │
│    (1-min win.) │ │    reconstr.  │ │    > 5%       │
│  • Events/sec   │ │  • Funnel     │ │  • Zero       │
│    (10s slide)  │ │    analysis   │ │    events for │
│  • Top pages    │ │  • Cohort     │ │    > 10 min   │
│    (1-min win.) │ │    retention  │ │  • Anomaly    │
│  • Referrer     │ │  • Pre-agg    │ │    detection  │
│    tracking     │ │    for OLAP   │ │               │
│                 │ │  • S3 Parquet │ │  → PagerDuty  │
│                 │ │    archival   │ │  → Slack      │
└────────┬────────┘ └───────┬───────┘ └───────────────┘
         │                  │
┌────────▼────────┐ ┌───────▼───────┐
│     Redis       │ │  ClickHouse   │
│  (Real-Time)    │ │  (Historical  │
│                 │ │   OLAP)       │
│  • active_users │ │               │
│  • top_pages    │ │  Materialized │
│  • events/sec   │ │  views for    │
│  • HyperLogLog  │ │  common       │
│    for uniques  │ │  dashboard    │
│                 │ │  queries      │
└────────┬────────┘ └───────┬───────┘
         │                  │
         └────────┬─────────┘
           ┌──────▼──────┐
           │  Query      │ ← Federates real-time (Redis) + historical (ClickHouse)
           │  Service    │
           └──────┬──────┘
           ┌──────▼──────┐
           │  Dashboard  │ ← React SPA
           │  UI         │    Auto-refresh: 5s for real-time, 1min for historical
           └─────────────┘
`;
