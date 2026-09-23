export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────────────┐
│                           DATA SOURCES                                         │
│                                                                                │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐        │
│  │  Kafka       │  │  Kinesis     │  │  Files (S3)  │  │  CDC         │        │
│  │  Topics      │  │  Streams     │  │  (bounded)   │  │  (Debezium)  │        │
│  │ (payment-    │  │              │  │              │  │              │        │
│  │  events,     │  │              │  │              │  │              │        │
│  │  clickstream)│  │              │  │              │  │              │        │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘        │
│         └─────────────────┴─────────────────┴─────────────────┘                │
│                                       │ (50M events/sec scenario ingest)       │
└───────────────────────────────────────│────────────────────────────────────────┘
                                        │
┌───────────────────────────────────────│────────────────────────────────────────┐
│      FLINK CLUSTER (Distributed Stream Processing Architecture)                │
│                                       │                                        │
│  ┌────────────────────────────────────▼──────────────────────────────────────┐ │
│  │        JOBMANAGER (Control Plane — Master Coordination & Scheduling)      │ │
│  │                                                                           │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐      │ │
│  │  │  Active JobManager (Leader — elected via ZooKeeper / K8s HA)    │      │ │
│  │  │                                                                 │      │ │
│  │  │  Conceptual Coordinator Components:                             │      │ │
│  │  │  ┌──────────────────┐  ┌───────────────────┐  ┌──────────────┐  │      │ │
│  │  │  │ JobMaster /      │  │ Checkpoint        │  │ Resource     │  │      │ │
│  │  │  │ Execution        │  │ Coordinator       │  │ Manager      │  │      │ │
│  │  │  │                  │  │                   │  │              │  │      │ │
│  │  │  │ - Build physical │  │ - Trigger sources │  │ - Request    │  │      │ │
│  │  │  │   execution plan │  │   to emit barriers│  │   slots from │  │      │ │
│  │  │  │ - Assign operator│  │ - Collect acks    │  │   TaskMgrs   │  │      │ │
│  │  │  │   parallelism    │  │ - Commit          │  │ - Track slot │  │      │ │
│  │  │  │ - Schedule tasks │  │   checkpoint      │  │   alloc/avail│  │      │ │
│  │  │  │   to task slots  │  │   metadata        │  │ - Manage     │  │      │ │
│  │  │  │ - Manage job     │  │ - Coordinate      │  │   containers │  │      │ │
│  │  │  │   lifecycle      │  │   failure recovery│  │   (K8s/YARN) │  │      │ │
│  │  │  └──────────────────┘  └───────────────────┘  └──────────────┘  │      │ │
│  │  │                                                                 │      │ │
│  │  │  ┌──────────────────┐  ┌───────────────────┐                    │      │ │
│  │  │  │ Dispatcher       │  │ REST API          │                    │      │ │
│  │  │  │ - Accept job     │  │ - Submit/cancel   │                    │      │ │
│  │  │  │   submissions    │  │   jobs            │                    │      │ │
│  │  │  │ - Maintain job   │  │ - View metrics    │                    │      │ │
│  │  │  │   history        │  │ - Trigger         │                    │      │ │
│  │  │  │                  │  │   savepoints      │                    │      │ │
│  │  │  └──────────────────┘  └───────────────────┘                    │      │ │
│  │  └─────────────────────────────────────────────────────────────────┘      │ │
│  │                                                                           │ │
│  │  Standby JobManagers: JM-2, JM-3 (ZooKeeper quorum leader election for HA)│ │
│  └───────────────────────────────────────────────────────────────────────────┘ │
│                                       │                                        │
│  ┌────────────────────────────────────▼─────────────────────────────────────┐  │
│  │          TASKMANAGERS (Data Plane — Stream Execution & Keyed State)      │  │
│  │                                                                          │  │
│  │  ┌────────────────────────────────────────────────────────────────────┐  │  │
│  │  │ TaskManager 1 (illustrative: 4 task slots, 8 CPU cores, 32 GB RAM) │  │  │
│  │  │                                                                    │  │  │
│  │  │  [Slot 1: Ingest Pipeline]             [Slot 2: Ingest Pipeline]   │  │  │
│  │  │  ┌──────────────────────────────┐      ┌────────────────────────┐  │  │  │
│  │  │  │ Source (Kafka Partition 0)   │      │ Source (Kafka Part 1)  │  │  │  │
│  │  │  │   ↓ (operator chaining)      │      │   ↓ (operator chaining)│  │  │  │
│  │  │  │ Map / Filter (parse & clean) │      │ Map / Filter (parse)   │  │  │  │
│  │  │  └──────────────┬───────────────┘      └───────────┬────────────┘  │  │  │
│  │  │                 └───────────────────┬──────────────┘               │  │  │
│  │  │                                     │                              │  │  │
│  │  │         ════════════════════════════▼════════════════════          │  │  │
│  │  │         NETWORK SHUFFLE (keyBy hash repartition)                   │  │  │
│  │  │         (credit-based flow control / backpressure buffers)         │  │  │
│  │  │         ════════════════════════════┬════════════════════          │  │  │
│  │  │                                     │                              │  │  │
│  │  │                 ┌───────────────────┴──────────────┐               │  │  │
│  │  │                 ▼                                  ▼               │  │  │
│  │  │  [Slot 3: Keyed Window Operator]       [Slot 4: Keyed Operator]    │  │  │
│  │  │  ┌──────────────────────────────┐      ┌────────────────────────┐  │  │  │
│  │  │  │ KeyBy (Key Groups 0..31)     │      │ KeyBy (Key Groups 32..)│  │  │  │
│  │  │  │   ↓                          │      │   ↓                    │  │  │  │
│  │  │  │ Event-Time Window            │      │ Event-Time Window      │  │  │  │
│  │  │  │   + Watermarks               │      │   + Watermarks         │  │  │  │
│  │  │  │   + Allowed Lateness         │      │   + Allowed Lateness   │  │  │  │
│  │  │  │   ↓                          │      │   ↓                    │  │  │  │
│  │  │  │ Aggregation (Reduce/Process) │      │ Aggregation            │  │  │  │
│  │  │  └──────────────┬───────────────┘      └───────────┬────────────┘  │  │  │
│  │  │                 │ (updates state)                  │               │  │  │
│  │  │                 └───────────────────┬──────────────┘               │  │  │
│  │  │                                     ▼                              │  │  │
│  │  │  ┌──────────────────────────────────────────────────────────────┐  │  │  │
│  │  │  │ State Backend: EmbeddedRocksDB (on local NVMe SSD)           │  │  │  │
│  │  │  │ - Keyed state per operator (ValueState, MapState, Window)    │  │  │  │
│  │  │  │ - Managed memory: off-heap block cache & write buffers       │  │  │  │
│  │  │  │ - Incremental checkpoints: flush new SST files to S3         │  │  │  │
│  │  │  └──────────────────────────────────┬───────────────────────────┘  │  │  │
│  │  │                                     │                              │  │  │
│  │  │                 ┌───────────────────┴──────────────┐               │  │  │
│  │  │                 ▼                                  ▼               │  │  │
│  │  │  ┌──────────────────────────────┐      ┌────────────────────────┐  │  │  │
│  │  │  │ Sink: Kafka (2PC / Txn)      │      │ Sink: ES / Postgres    │  │  │  │
│  │  │  │ (end-to-end exactly-once)    │      │ (idempotent upsert)    │  │  │  │
│  │  │  └──────────────────────────────┘      └────────────────────────┘  │  │  │
│  │  └────────────────────────────────────────────────────────────────────┘  │  │
│  │                                                                          │  │
│  │  ... TaskManager 2 ... TaskManager N (2,000 total nodes — scenario       │  │
│  │      capacity assumption; actual sizing depends on state/CPU/memory) ... │  │
│  └────────────────────────────────────┬─────────────────────────────────────┘  │
│                                       │ (snapshot artifacts & metadata)        │
│  ┌────────────────────────────────────▼─────────────────────────────────────┐  │
│  │   DURABLE RECOVERY PLANE — CHECKPOINT & SAVEPOINT STORAGE (S3 / HDFS)    │  │
│  │                                                                          │  │
│  │  CHECKPOINTS (Automatic Fault Tolerance):                                │  │
│  │  - Purpose: Automatic crash recovery & replay state                      │  │
│  │  - Cadence: Periodic (every 60s), incremental RocksDB SST file uploads   │  │
│  │  - Layout:  /checkpoints/job-abc123/                                     │  │
│  │               chk-42/ _metadata, taskmanager-1/ (SST handles)            │  │
│  │               chk-43/ _metadata, taskmanager-1/ (only NEW SSTs ~500 GB)  │  │
│  │  - Retention: Retained checkpoints: last 3 (configurable)                │  │
│  │                                                                          │  │
│  │  SAVEPOINTS (Lifecycle & Operational Control):                           │  │
│  │  - Purpose: Planned code upgrades, schema migrations, cluster rescaling  │  │
│  │  - Cadence: Manually/declaratively triggered via REST API                │  │
│  │  - Layout:  /savepoints/job-abc123/sp-2026-03-14/                         │  │
│  │             (state snapshot for upgrade/migration/rescale)                │  │
│  └──────────────────────────────────────────────────────────────────────────┘  │
│                                                                                │
└───────────────────────────────────────│────────────────────────────────────────┘
                                        │
┌───────────────────────────────────────│────────────────────────────────────────┐
│                           DATA SINKS  │ (stream egress)                        │
│                                       │                                        │
│  End-to-end exactly-once depends on sink semantics:                            │
│  - Kafka: Transactional producer / Two-Phase Commit (2PC with checkpoint)      │
│  - PostgreSQL / Elasticsearch: Idempotent writes where applicable (upserts)    │
│  - Other sinks (S3/Redis/ClickHouse): Connector-specific delivery semantics    │
│                                                                                │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐        │
│  │  Kafka       │  │ Elasticsearch│  │  PostgreSQL  │  │  ClickHouse  │        │
│  │  (fraud-     │  │  (search     │  │  (serving DB │  │  (real-time  │        │
│  │   alerts,    │  │   indexes)   │  │   upserts)   │  │   analytics) │        │
│  │   aggregates)│  │              │  │              │  │              │        │
│  └──────────────┘  └──────────────┘  └──────────────┘  └──────────────┘        │
│                                                                                │
│  ┌──────────────┐  ┌──────────────┐                                            │
│  │  S3 / Parquet│  │  Redis       │                                            │
│  │  (FileSink   │  │  (cache      │                                            │
│  │   data lake) │  │   lookups)   │                                            │
│  └──────────────┘  └──────────────┘                                            │
│                                                                                │
└────────────────────────────────────────────────────────────────────────────────┘
`;
