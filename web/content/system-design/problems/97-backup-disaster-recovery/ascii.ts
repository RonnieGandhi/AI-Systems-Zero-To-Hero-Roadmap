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
│  │  Deduplication: block-level dedup (same block, store once)  │    │
│  │  Encryption: AES-256-GCM with per-backup key from KMS      │    │
│  └──────────────────────┬─────────────────────────────────────┘    │
│                         │                                          │
│  ┌──────────────────────▼────────────────────────────────────┐     │
│  │  Backup Storage (Primary Region), Object Lock             │     │
│  │  Hot (S3 Standard): 0-30 days, 1.1 PB                     │     │
│  │  Weekly full 200 TB + hourly incrementals + WAL           │     │
│  │  Lifecycle rules age older generations out                │     │
│  └──────────────────────┬────────────────────────────────────┘     │
│                         │ Cross-region replication                 │
└─────────────────────────│──────────────────────────────────────────┘
                          │
┌─────────────────────────▼───────────────────────────────────────────┐
│                   DR REGION (us-west-2)                             │
│                                                                     │
│  ┌────────────────────────────────────────────────────────────┐     │
│  │  Backup Storage (DR Region)                                │     │
│  │  Mirror of primary region backups (~39 TB/day transfer)    │     │
│  │  Warm (S3 IA): 30 days-1 year, 2.2 PB, monthly fulls       │     │
│  │  Cold (Glacier): 1-7 years, 1.2 PB, yearly fulls           │     │
│  └────────────────────────────────────────────────────────────┘     │
│                                                                     │
│  ┌────────────────────────────────────────────────────────────┐     │
│  │  DR Standby (Warm Standby or Pilot Light)                  │     │
│  │                                                            │     │
│  │  Tier 1: hot standby, sync replica (RPO ~0, RTO 5 min)     │     │
│  │  Tier 2: warm standby, async replica (RTO 15 min)          │     │
│  │  Tier 3: restore from backup (RPO 1 h, RTO 4 h)            │     │
│  │                                                            │     │
│  │  On failover (about 3 minutes):                            │     │
│  │  1. Probes fail 3x, declare region down                    │     │
│  │  2. Fence old primary, then promote DB replica             │     │
│  │  3. Scale up DR compute (auto-scaling)                     │     │
│  │  4. DNS failover (Route 53), smoke tests                   │     │
│  │  5. Declare DR active                                      │     │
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
│  │ - Weekly full   │  │   trend (detect  │  │ - Run sanity checks │  │
│  │ - Monthly/yearly│  │   corruption)    │  │   (row counts,      │  │
│  │ - Retention     │  │ - RPO compliance │  │   checksums)        │  │
│  │   enforcement   │  │   (was backup    │  │ - Measure actual    │  │
│  │                 │  │   taken on time?)│  │   RTO (time to      │  │
│  │                 │  │ - Storage costs  │  │   restore)          │  │
│  └─────────────────┘  └──────────────────┘  └─────────────────────┘  │
│                                                                      │
└──────────────────────────────────────────────────────────────────────┘
`;
