export const architectureAscii = `
┌───────────────────────────────────────────────────────────────────────────────┐
│                              PRODUCER LAYER                                   │
│                                                                               │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐       │
│  │  Producer A  │  │  Producer B  │  │  Producer C  │  │  Producer N  │       │
│  │              │  │              │  │              │  │              │       │
│  │  Partitioner │  │  Partitioner │  │  Partitioner │  │  Partitioner │       │
│  │  Serializer  │  │  Serializer  │  │  Serializer  │  │  Serializer  │       │
│  │  Batch buffer│  │  Batch buffer│  │  Batch buffer│  │  Batch buffer│       │
│  │  Compressor  │  │  Compressor  │  │  Compressor  │  │  Compressor  │       │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘       │
│         │                 │                 │                 │               │
│         └──────────┬──────┘                 └────────┬────────┘               │
│                    │    Direct to partition leader   │                        │
│                    │    (no proxy / gateway)         │                        │
└────────────────────│─────────────────────────────────│────────────────────────┘
                     │                                 │
                     │                                 │
                     │                                 │
┌────────────────────│─────────────────────────────────│─────────────────────────────┐
│                    │     KAFKA CLUSTER               │                             │
│                    │                                 │                             │
│  ┌─────────────────▼─────────────────────────────────▼──────────────────────┐      │
│  │                     CONTROLLER (KRaft Quorum)                            │      │
│  │                                                                          │      │
│  │  Active Controller (Leader of __cluster_metadata partition)              │      │
│  │  ┌────────────────────────────────────────────────────────────────┐      │      │
│  │  │  Metadata:                                                     │      │      │
│  │  │  - Topic → partition list                                      │      │      │
│  │  │  - Partition → {leader_broker, ISR[], replicas[], epoch}       │      │      │
│  │  │  - Broker → {host, port, rack, status, capacity}               │      │      │
│  │  │  - Consumer group → {members, partition assignments}           │      │      │
│  │  │                                                                │      │      │
│  │  │  Responsibilities:                                             │      │      │
│  │  │  - Leader election when broker fails                           │      │      │
│  │  │  - Partition reassignment (on broker add/remove)               │      │      │
│  │  │  - ISR updates (add/remove followers from ISR)                 │      │      │
│  │  │  - Topic creation/deletion                                     │      │      │
│  │  │  - Quota enforcement decisions                                 │      │      │
│  │  └────────────────────────────────────────────────────────────────┘      │      │
│  │                                                                          │      │
│  │  Standby Controllers: Broker-2, Broker-5 (Raft followers, hot standby)   │      │
│  └──────────────────────────────────────────────────────────────────────────┘      │
│                                                                                    │
│  ┌───── RACK A (AZ-1) ──────┐  ┌───── RACK B (AZ-2) ──────┐  ┌── RACK C (AZ-3) ──┐ │
│  │                          │  │                          │  │                   │ │
│  │  ┌────────────────────┐  │  │  ┌────────────────────┐  │  │  ┌─────────────┐  │ │
│  │  │    Broker 1        │  │  │  │    Broker 2        │  │  │  │  Broker 3   │  │ │
│  │  │                    │  │  │  │                    │  │  │  │             │  │ │
│  │  │  Partition 0 (L)   │  │  │  │  Partition 0 (F)   │  │  │  │  Part 0 (F) │  │ │
│  │  │  Partition 3 (F)   │  │  │  │  Partition 1 (L)   │  │  │  │  Part 1 (F) │  │ │
│  │  │  Partition 5 (L)   │  │  │  │  Partition 4 (L)   │  │  │  │  Part 2 (L) │  │ │
│  │  │  Partition 7 (F)   │  │  │  │  Partition 6 (F)   │  │  │  │  Part 3 (L) │  │ │
│  │  │                    │  │  │  │                    │  │  │  │  Part 5 (F) │  │ │
│  │  │  ┌──────────────┐  │  │  │  │  ┌──────────────┐  │  │  │  │  Part 7 (L) │  │ │
│  │  │  │ Segment Files│  │  │  │  │  │ Segment Files│  │  │  │  │             │  │ │
│  │  │  │ .log .idx    │  │  │  │  │  │ .log .idx    │  │  │  │  │ ┌─────────┐ │  │ │
│  │  │  │ .timeindex   │  │  │  │  │  │ .timeindex   │  │  │  │  │ │Segments │ │  │ │
│  │  │  │              │  │  │  │  │  │              │  │  │  │  │ │.log .idx│ │  │ │
|  |  |  |              |  |  |  |  |  |              |  |  |  |  | |         | |  | |
│  │  │  │ Page Cache   │  │  │  │  │  │ Page Cache   │  │  │  │  │ │ P.C.    │ │  │ │
│  │  │  └──────────────┘  │  │  │  │  └──────────────┘  │  │  │  │ └─────────┘ │  │ │
│  │  │                    │  │  │  │                    │  │  │  │             │  │ │
│  │  │  Network: 25 GbE   │  │  │  │  Network: 25 GbE   │  │  │  │  25 GbE     │  │ │
│  │  │  Disk: 12x NVMe    │  │  │  │  Disk: 12x NVMe    │  │  │  │  12x NVMe   │  │ │
│  │  │  RAM: 256 GB       │  │  │  │  RAM: 256 GB       │  │  │  │  256 GB     │  │ │
│  │  │  (mostly pagecache)│  │  │  │  (mostly pagecache)│  │  │  │             │  │ │
│  │  └────────────────────┘  │  │  └────────────────────┘  │  │  └─────────────┘  │ │
│  │                          │  │                          │  │                   │ │
│  │  ┌────────────────────┐  │  │  ┌────────────────────┐  │  │  ┌─────────────┐  │ │
│  │  │    Broker 4        │  │  │  │    Broker 5        │  │  │  │  Broker 6   │  │ │
│  │  │    ...             │  │  │  │    ...             │  │  │  │  ...        │  │ │
│  │  └────────────────────┘  │  │  └────────────────────┘  │  │  └─────────────┘  │ │
│  └──────────────────────────┘  └──────────────────────────┘  └───────────────────┘ │ 
│                                                                                    │
│  ┌──────────────────────────────────────────────────────────────────────────┐      │
│  │  Internal Topics (managed by Kafka)                                      │      │
│  │                                                                          │      │
│  │  __consumer_offsets (50 partitions) — Consumer group offset tracking     │      │
│  │  __transaction_state (50 partitions) — Transaction coordinator state     │      │
│  │  __cluster_metadata (1 partition) — KRaft metadata log                   │      │
│  └──────────────────────────────────────────────────────────────────────────┘      │
│                                                                                    │
└────────────────────────────────────────────────────────────────────────────────────┘
                     │
                     │
┌────────────────────│───────────────────────────────────────────────────────────┐
│                    │     CONSUMER LAYER                                        │
│                    │                                                           │
│  ┌─────────────────▼──────────────────────────────────────────────────────┐    │
│  │  Consumer Group A (3 consumers, processing order-events, 6 partitions) │    │
│  │                                                                        │    │
│  │  Consumer-A1: P0, P1  ←── Each consumer owns specific partitions       │    │
│  │  Consumer-A2: P2, P3  ←── Partition ownership is exclusive             │    │
│  │  Consumer-A3: P4, P5  ←── Rebalanced if consumer joins/leaves          │    │
│  │                                                                        │    │
│  │  Offset tracking: each consumer commits (partition, offset) to         │    │
│  │  __consumer_offsets topic periodically or after processing batch       │    │
│  └────────────────────────────────────────────────────────────────────────┘    │
│                                                                                │
│  ┌────────────────────────────────────────────────────────────────────────┐    │
│  │  Consumer Group B (independent — reads SAME topic from offset 0)       │    │
│  │  Consumer Group C (Kafka Streams app — read + transform + write)       │    │
│  │  Consumer Group D (Flink job — real-time aggregation)                  │    │
│  └────────────────────────────────────────────────────────────────────────┘    │
│                                                                                │
└────────────────────────────────────────────────────────────────────────────────┘

                          OPTIONAL ECOSYSTEM
┌───────────────────────────────────────────────────────────────────────────────┐
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐       │
│  │ Schema       │  │ Kafka        │  │ MirrorMaker2 │  │ Kafka        │       │
│  │ Registry     │  │ Connect      │  │ (Cross-DC    │  │ REST Proxy   │       │
│  │              │  │              │  │  replication)│  │              │       │
│  │ - Avro/Proto │  │ - Source:    │  │              │  │ - HTTP →     │       │
│  │   schemas    │  │   MySQL CDC  │  │ - Active-    │  │   Kafka for  │       │
│  │ - Compat     │  │   S3, etc    │  │   passive    │  │   non-JVM    │       │
│  │   checks     │  │ - Sink:      │  │ - Active-    │  │   clients    │       │
│  │ - Versioning │  │   ES, HDFS   │  │   active     │  │              │       │
│  └──────────────┘  └──────────────┘  └──────────────┘  └──────────────┘       │
└───────────────────────────────────────────────────────────────────────────────┘
`;
