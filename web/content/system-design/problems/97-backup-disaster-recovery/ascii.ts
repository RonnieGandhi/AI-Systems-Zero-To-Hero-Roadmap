export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────┐
│                   PRIMARY REGION (us-east-1)                       │
│                                                                    │
│  Production Systems:                                               │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐               │
│  │PostgreSQL│ │Cassandra │ │Redis     │ │S3 (Blobs)│               │
│  │Cluster   │ │Cluster   │ │Cluster   │ │          │               │ 
│  └────┬─────┘ └────┬─────┘ └────┬─────┘ └────┬─────┘               │
│       │            │            │            │                     │
│  ┌────▼────────────▼────────────▼────────────▼────────────────┐    │
│  │  Backup Agent (per data source)                            │    │
│  │                                                            │    │
│  │  PostgreSQL: pg_basebackup (full) + WAL archiving (PITR)   │    │
│  │  Cassandra: sstable snapshot + incremental                 │    │
│  │  Redis: RDB snapshot + AOF streaming                       │    │
│  │  S3: Cross-region replication (built-in)                   │    │
│  │                                                            │    │
│  │  Compression: LZ4 (fast) for hot, ZSTD (high ratio) cold   │    │
│  │  Deduplication: block-level dedup (same block → store once)│    │
│  │  Encryption: AES-256-GCM with per-backup key from KMS      │    │
│  └──────────────────────┬─────────────────────────────────────┘    │
│                         │                                          │
│  ┌──────────────────────▼────────────────────────────────────┐     │
│  │  Backup Storage (Primary Region)                          │     │
│  │  Hot tier (S3 Standard): last 7 days                      │     │
│  │  Warm tier (S3 IA): 7-30 days                             │     │
│  │  Lifecycle rule auto-transitions                          │     │
│  └──────────────────────┬────────────────────────────────────┘     │
│                         │ Cross-region replication                 │
└─────────────────────────│──────────────────────────────────────────┘
                          │
┌─────────────────────────▼───────────────────────────────────────────┐
│                   DR REGION (us-west-2)                             │
│                                                                     │
│  ┌────────────────────────────────────────────────────────────┐     │
│  │  Backup Storage (DR Region)                                │     │
│  │  Mirror of primary region backups                          │     │
│  │  Cold tier (S3 Glacier): 30 days - 7 years                 │     │
│  └────────────────────────────────────────────────────────────┘     │
│                                                                     │
│  ┌────────────────────────────────────────────────────────────┐     │
│  │  DR Standby (Warm Standby or Pilot Light)                  │     │
│  │                                                            │     │
│  │  Pilot Light: minimal infra (DB replicas, no app servers)  │     │
│  │  Warm Standby: reduced-capacity app + DB (handles 10%)     │     │
│  │  Hot Standby: full capacity, active-active                 │     │
│  │                                                            │     │
│  │  On failover:                                              │     │
│  │  1. DNS failover (Route 53 health check triggers)          │     │
│  │  2. Scale up DR compute (auto-scaling)                     │     │
│  │  3. Promote DB replica to primary                          │     │
│  │  4. Verify data consistency                                │     │
│  │  5. Route traffic to DR region                             │     │
│  └────────────────────────────────────────────────────────────┘     │
│                                                                     │
└─────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────┐
│  BACKUP CONTROL PLANE                                                │
│                                                                      │
│  ┌─────────────────┐  ┌──────────────────┐  ┌─────────────────────┐  │
│  │ Scheduler       │  │ Monitoring       │  │ Restore Testing     │  │
│  │                 │  │                  │  │                     │  │
│  │ - Cron-based    │  │ - Backup success │  │ - Weekly: restore   │  │
│  │   backup jobs   │  │   /failure alerts│  │   random backup to  │  │
│  │ - Hourly incr   │  │ - Backup size    │  │   isolated env      │  │
│  │ - Daily full    │  │   trend (detect  │  │ - Run sanity checks │  │
│  │ - Weekly archive│  │   corruption)    │  │   (row counts,      │  │
│  │ - Retention     │  │ - RPO compliance │  │   checksums)        │  │
│  │   enforcement   │  │   (was backup    │  │ - Measure actual    │  │
│  │                 │  │   taken on time?)│  │   RTO (time to      │  │
│  │                 │  │ - Storage costs  │  │   restore)          │  │
│  └─────────────────┘  └──────────────────┘  └─────────────────────┘  │
│                                                                      │
└──────────────────────────────────────────────────────────────────────┘
`;
