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
│  raw_events        site_id key. Hot tenants selectively salt with stable client hash.      │
│  enriched_events   validated and enriched event payloads                                   │
│  session_events    optional Flink sessionized output                                       │
│  deletion_requests tenant scoped erasure requests                                          │
│                                                                                            │
│  RF=3 • min ISR=2 • acks=all • idempotent producer • Schema Registry checks • DLQ          │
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
│ • 128 to 256 MB targets    │     │   sliding window          │     │ • Anomaly detection  │
│ • Durable raw/enriched     │     │ • Top pages: 1m event     │     │ → PagerDuty / Slack  │
│   event archive            │     │   time window             │     │                      │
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
│ • Read S3 Parquet          │                   │
│ • Sessionize by site_id +  │                   │
│   client_id, 30m inactivity│                   │
│ • Funnels + cohort retain. │                   │
│ • Daily OLAP rollups       │                   │
│ • Compact 128 to 256 MB    │                   │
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
│  • 5 min bounded out of order tolerance + configured allowed lateness                      │
│  • event_id deduplication uses (site_id, event_id) within the replay horizon               │
│  • Flink state checkpoints to S3 every 60s                                                 │
│  • Late events are restitched by hourly Spark jobs                                         │
└────────────────────────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────────────────────────┐
│                              PRIVACY / GOVERNANCE                                          │
│  • Consent before enrichment • PII scrubbing at edge • minimize raw IP retention           │
│  • deletion_requests → ClickHouse tombstones + S3 rewrite for affected identifiers         │
│  • Regional raw event data and restricted identifiers remain within required boundaries    │
└────────────────────────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────────────────────────┐
│                                  SCALE CONTEXT                                             │
│  100B events/day • ~1.2M events/sec design rate • 600 MB/s ingress                         │
│  50 TB/day planning figure • ~4.5 PB raw retention / 90 days • batch reports <4h           │
└────────────────────────────────────────────────────────────────────────────────────────────┘
`;
