export const architectureAscii = `
┌───────────────────────────────────────────────────────────────────────────────────────────┐
│                               CLIENT INSTRUMENTATION                                      │
│                                                                                           │
│  ┌────────────────────────┐    ┌────────────────────────┐    ┌────────────────────────┐   │
│  │ Web SDK (JS)           │    │ Mobile SDK             │    │ Reliability            │   │
│  │ • Auto capture views,  │    │ • Lifecycle + screen   │    │ • Batch every 5s or    │   │
│  │   clicks, scroll       │    │   events               │    │   20 events            │   │
│  │ • sendBeacon() on      │    │ • Offline SQLite queue │    │ • localStorage fallback│   │
│  │   visibilitychange /   │    │ • Flush on background  │    │ • pagehide fallback    │   │
│  │   pagehide             │    │                        │    │ • Retry after network  │   │
│  └────────────┬───────────┘    └────────────┬───────────┘    └────────────────────────┘   │
│               └──────────────── HTTPS POST /collect ────────────────────┐                 │
└─────────────────────────────────────────────────────────────────────────┼─────────────────┘
                                                                          ▼
┌────────────────────────────────────────────────────────────────────────────────────────────┐
│                         EDGE COLLECTOR CLUSTER (MULTI REGION)                              │
│                                                                                            │
│  us-east Collector       eu-west Collector       ap-south Collector                        │
│  • Validate schema       • Same flow              • Same flow                              │
│  • Consent decision      • Consent decision       • Consent decision                       │
│  • GeoIP + UA parsing    • GeoIP + UA parsing     • GeoIP + UA parsing                     │
│  • Bot / abuse filter    • Bot / abuse filter     • Bot / abuse filter                     │
│  • PII scrubbing         • PII scrubbing          • PII scrubbing                          │
│  • Publish to local      • Publish to local       • Publish to local                       │
│    regional Kafka          regional Kafka           regional Kafka                         │
└───────────────┬──────────────────────┬──────────────────────┬──────────────────────────────┘
                │                      │                      │
                └──────────────────────┼──────────────────────┘
                                       ▼
┌────────────────────────────────────────────────────────────────────────────────────────────┐
│                          KAFKA EVENT BACKBONE (REGIONAL)                                   │
│                                                                                            │
│  enriched_events   site_id key, 128 partitions, 3 day retention. Hot tenants salted.       │
│                    hot  = partition above 10 MB/s, salted into 8 sub-keys                  │
│  session_events    optional Flink sessionized output                                       │
│  deletion_requests tenant scoped erasure requests                                          │
│                                                                                            │
│  RF=3 • min ISR=2 • acks=all • idempotent producer • Schema Registry • events-dlq          │
│  (site_id, event_id) deduplication within the replay horizon                               │
└──────────────────────────────────────────────┬─────────────────────────────────────────────┘
                                               │
              ┌────────────────────────────────┼──────────────────────────────────┐
              │                                │                                  │
              │                                │                                  │
              ▼                                ▼                                  ▼
┌────────────────────────────┐     ┌───────────────────────────┐     ┌──────────────────────┐
│ S3 LAKE WRITER             │     │ REAL TIME FLINK           │     │ ALERT PIPELINE       │
│ • Kafka → Parquet          │     │ • Active users: 1m HLL    │     │ • Error rate >5%     │
│ • Time + site bucket       │     │ • Events/sec: 10s / 1s    │     │ • Zero events >10m   │
│ • Roll files every 5 min   │     │   sliding window          │     │ • Anomaly detection  │
│ • Durable enriched         │     │ • Top pages: 1m window    │     │ → PagerDuty / Slack  │
│   event archive            │     │   (processing time)       │     │                      │
└──────────────┬─────────────┘     └─────────────┬─────────────┘     └──────────────────────┘
               │                                 │
               ▼                                 ▼
┌────────────────────────────┐     ┌────────────────────────────┐
│ S3 PARQUET DATA LAKE       │     │ REDIS LIVE VIEWS           │
│ • Raw + enriched events    │     │ • active_users HLL estimate│
│ • Time + site bucket       │     │ • events_per_sec           │
│ • 90 day raw retention     │     │ • latest top 100 pages     │
│ • 2 year rollup retention  │     │ • bounded TTL state        │
│ • Late event source for    │     └─────────────┬──────────────┘
│   historical restitching   │                   │
└──────────────┬─────────────┘                   │
               │                                 │
               ▼                                 │
┌────────────────────────────┐                   │
│ SPARK BATCH ETL (HOURLY)   │                   │
│ • Read S3, hours H-2 to H  │                   │
│ • Sessionize by site_id +  │                   │
│   client_id, 30m inactivity│                   │
│ • Funnels + cohort retain. │                   │
│ • Daily OLAP rollups       │                   │
│ • Dedupe, load ClickHouse  │                   │
└──────────────┬─────────────┘                   │
               │                                 │
               ▼                                 ▼
┌───────────────────────────────────────────────────────────────────────────────────────────┐
│                             CLICKHOUSE HISTORICAL OLAP                                    │
│                                                                                           │
│  • MergeTree, month partitioned • site_id early in ORDER BY                               │
│  • Replicated across multiple availability zones                                          │
│  • Daily rollups + historical reports                                                     │
│  • Erasure tombstones exclude deleted identifiers                                         │
└───────────────────────────────┬───────────────────────────────────────────────────────────┘
                                │
                                ▼
                       ┌────────────────────────────┐
                       │      QUERY SERVICE         │
                       │                            │
                       │ • Realtime metrics → Redis │
                       │ • Historical reports → CH  │
                       │ • Tenant scoped filters    │
                       │   and dimensions           │
                       │ • Product objective <2s p99│
                       │ • Operational SLO <3s p99  │
                       └──────────────┬─────────────┘
                                      │
                                      ▼
                       ┌────────────────────────────┐
                       │      DASHBOARD / API       │
                       │                            │
                       │ • React SPA                │
                       │ • Live refresh target: 5s  │
                       │ • Live freshness SLO: <60s │
                       │ • Historical reports       │
                       └──────┬─────────────────────┘
                              │
                              │
                              │
                              ▼
                 ┌──────────────────────────────┐
                 │      ERASURE PIPELINE        │
                 │                              │
                 │ Kafka deletion_requests      │
                 │        │                     │
                 │        ├→ CH tombstones      │
                 │        └→ S3 Parquet rewrites│
                 │ • Keep tombstone until S3    │
                 │   rewrite completes          │
                 └──────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────────────────────────┐
│                             EVENT TIME + RECOVERY                                          │
│  • timestamp_ms is client event time                                                       │
│  • Sessions: event time, 5 min out-of-order tolerance + allowed lateness                   │
│  • event_id deduplication uses (site_id, event_id) within the replay horizon               │
│  • Flink state checkpoints to S3 every 60s                                                 │
│  • Late events are restitched by hourly Spark (starts at H+5 min)                          │
└────────────────────────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────────────────────────┐
│                              PRIVACY / GOVERNANCE                                          │
│  • Consent before enrichment • PII scrubbing at edge • minimize raw IP retention           │
│  • deletion_requests → ClickHouse tombstones + S3 rewrite for affected identifiers         │
│  • Regional raw event data and restricted identifiers remain within required boundaries    │
└────────────────────────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────────────────────────┐
│                                  SCALE CONTEXT                                             │
│  100B events/day • ~1.2M events/sec design rate • 600 MB/s ingress • 3x peak               │
│  50 TB/day planning figure • ~4.5 PB uncompressed / 90 days (~0.9 PB Parquet)              │
└────────────────────────────────────────────────────────────────────────────────────────────┘
`;
