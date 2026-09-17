export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────────────────────────┐
│                                      SOURCE DATABASES                                      │
│                                                                                            │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  │
│  │ PostgreSQL   │  │ MySQL        │  │ MongoDB      │  │ SQL Server   │  │ Oracle       │  │
│  │              │  │              │  │              │  │              │  │              │  │
│  │ WAL + logical│  │ Row based    │  │ Oplog /      │  │ Transaction  │  │ Redo based   │  │
│  │ decoding     │  │ binlog + GTID│  │ change stream│  │ log CDC      │  │ capture      │  │
│  │ Replication  │  │              │  │ Resume token │  │              │  │              │  │
│  │ slot + LSN   │  │ Binlog pos.  │  │              │  │ Log position │  │ Redo position│  │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘  │
│         │                 │                 │                 │                 │          │
└─────────┼─────────────────┼─────────────────┼─────────────────┼─────────────────┼──────────┘
          │                 │                 │                 │                 │
          └─────────────────┴─────────────────┼─────────────────┴─────────────────┘
                                              │
                                              ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│                         CAPTURE + KAFKA CONNECT LAYER                                        │
│                                                                                              │
│  ┌────────────────────────────────────────────────────────────────────────────────────────┐  │
│  │ Distributed Kafka Connect Cluster                                                      │  │
│  │                                                                                        │  │
│  │ Worker 1          Worker 2          Worker 3                         ...               │  │
│  │   │                 │                 │                                                │  │
│  │   ├─ Debezium PG    ├─ Debezium MySQL ├─ Debezium MongoDB                              │  │
│  │   ├─ SQL Server     ├─ Oracle         ├─ Additional source connectors                  │  │
│  │   └─ source task(s) └─ source task(s) └─ source task(s)                                │  │
│  │                                                                                        │  │
│  │ Ongoing capture reads transaction logs. Snapshot and incremental snapshot operations   │  │
│  │ read source tables, so their concurrency must be controlled to limit source load.      │  │
│  │                                                                                        │  │
│  │ Transformations: filter / mask PII → route topic → schema validation                   │  │
│  │ Topic governance: cdc.<db>.<schema>.<table>                                            │  │
│  │                                                                                        │  │
│  │ Initial bootstrap: consistent snapshot → READ events → resume log streaming            │  │
│  │ Incremental snapshot: chunked reads interleaved with live changes + deduplication      │  │
│  │                                                                                        │  │
│  │ Connector state: connect-configs | connect-offsets | connect-status                    │  │
│  │ Recovery: saved source offsets / LSNs → resume when required source log is available   │  │
│  └────────────────────────────────────────────────────────────────────────────────────────┘  │
│                                                                                              │
│  Optional Transactional Outbox: business write + outbox row in one DB transaction            │
│  → Debezium captures outbox → rich domain event topic                                        │
└───────────────────────────────────────────────┬──────────────────────────────────────────────┘
                                                │
                                                │ CDC records / domain events
                                                ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│                             SCHEMA + STREAMING BACKBONE                                      │
│                                                                                              │
│  ┌───────────────────────────┐       ┌────────────────────────────────────────────────────┐  │
│  │ Schema Registry           │       │ Kafka Cluster                                      │  │
│  │                           │◄─────►│                                                    │  │
│  │ • Avro / Protobuf         │       │ • ~5,000 topics, one per captured table            │  │
│  │ • Versioned schemas       │       │ • Partition by primary key                         │  │
│  │ • Compatibility policy    │       │ • RF=3, min.insync.replicas=2                      │  │
│  │ • Serialize / validate    │       │ • 500K changes/sec baseline                        │  │
│  │   before distribution     │       │ • ~250 MB/sec payload throughput                   │  │
│  └───────────────────────────┘       │ • 7 day logical retention ≈ 150 TB                 │  │
│                                      │ • RF=3 raw replica storage ≈ 450 TB                │  │
│                                      │ • Replay from historical offsets                   │  │
│                                      │ • Independent consumer groups                      │  │
│                                      │                                                    │  │
│                                      │ Record metadata can carry:                         │  │
│                                      │ source LSN / log position, transaction metadata,   │  │
│                                      │ schema version, primary key, operation type        │  │
│                                      │                                                    │  │
│                                      │ Governance: topic ACLs, retention tiers,           │  │
│                                      │ schema ownership, under replicated partition alerts│  │
│                                      └──────────────────────────┬─────────────────────────┘  │
└─────────────────────────────────────────────────────────────────┼────────────────────────────┘
                                                                  │
                                                                  │ independent consumer groups
                                                                  ▼
┌────────────────────────────────────────────────────────────────────────────────────────────┐
│                              CONSUME + PROCESS LAYER                                       │
│                                                                                            │
│  ┌────────────────────┐  ┌────────────────────┐  ┌────────────────────┐                    │
│  │ Stream Processing  │  │ Search Sink        │  │ Data Lake Sink     │                    │
│  │                    │  │                    │  │                    │                    │
│  │ Kafka Streams or   │  │ Kafka Connect      │  │ Kafka Connect      │                    │
│  │ Apache Flink       │  │ Elasticsearch      │  │ S3 / Parquet       │                    │
│  │                    │  │                    │  │                    │                    │
│  │ • aggregate        │  │ • stable doc key   │  │ • date partitions  │                    │
│  │ • enrich           │  │ • upsert / version │  │ • deterministic    │                    │
│  │ • join             │  │   guard            │  │   file strategy    │                    │
│  │ • alert            │  │ • replay safe      │  │ • replay aware     │                    │
│  └──────────┬─────────┘  └──────────┬─────────┘  └──────────┬─────────┘                    │
│             │                       │                       │                              │
│             ▼                       ▼                       ▼                              │
│  ┌────────────────────┐  ┌────────────────────┐  ┌────────────────────┐                    │
│  │ Analytics Sink     │  │ Cache Sink         │  │ Domain Consumers   │                    │
│  │                    │  │                    │  │                    │                    │
│  │ ClickHouse         │  │ Redis              │  │ Microservices      │                    │
│  │ • analytics        │  │ • SET / versioned  │  │ • consume events   │                    │
│  │ • replay safe      │  │   writes           │  │ • react async      │                    │
│  │   ingestion        │  │ • counters need    │  │ • domain effects   │                    │
│  │                    │  │   dedup / CAS      │  │   use idempotency  │                    │
│  └────────────────────┘  └────────────────────┘  └────────────────────┘                    │
│                                                                                            │
│  ┌──────────────────────────────────┐   ┌───────────────────────────────────────────────┐  │
│  │ Quarantine / DLQ                 │   │ Backfill / Replay Consumers                   │  │
│  │                                  │   │                                               │  │
│  │ • non retriable schema errors    │   │ • isolated consumer group                     │  │
│  │ • preserve topic / partition     │   │ • historical Kafka offsets or fresh snapshot  │  │
│  │   / offset / PK / LSN / reason   │   │ • rebuild sink                                │  │
│  │ • replay after repair            │   │ • reconcile counts / checksums                │  │
│  └──────────────────────────────────┘   │ • cut over after validation                   │  │
│                                         └───────────────────────────────────────────────┘  │
│                                                                                            │
│  Processing policy: bounded retry → quarantine non retriable records → repair → replay     │
└───────────────────────────────────────────┬────────────────────────────────────────────────┘
                                            │
                                            │ health / recovery signals
                                            ▼
┌────────────────────────────────────────────────────────────────────────────────────────────┐
│                               OPERATIONS + RECOVERY                                        │
│                                                                                            │
│  • Monitor source log / replication slot lag, connector health, Kafka lag, broker disk     │
│  • Monitor snapshot progress, connector task failures, schema validation failures          │
│  • Alert before source log headroom or Kafka retention budget is exhausted                 │
│  • Keep source recovery window separate from Kafka retention window                        │
│  • PostgreSQL failover: preserve synchronized slot continuity when configured              │
│  • If required source log is unavailable, recover with a consistent snapshot + reconcile   │
│  • At least once capture is the baseline                                                   │
│  • Effectively once behavior is enforced per sink with stable identity, version checks,    │
│    idempotent writes, or transactional processing where supported                          │
│  • TLS, least privilege source users, PII masking / filtering, topic ACLs, secret manager  │
│                                                                                            │
│  Multi region: Source DB → Debezium → Kafka → MirrorMaker 2 → DR Kafka                     │
│  Failover only after source log continuity and consumer checkpoint recovery are verified   │
└────────────────────────────────────────────────────────────────────────────────────────────┘

BASELINE CAPACITY
  100 source databases | 5,000 tables | 500K changes/sec | 500 bytes/event
  250 MB/sec payload throughput | 7 days logical retention ≈ 150 TB | RF=3 ≈ 450 TB raw replicas
`;
