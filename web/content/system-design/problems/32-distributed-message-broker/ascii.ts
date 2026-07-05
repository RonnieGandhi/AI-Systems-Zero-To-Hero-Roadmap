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
│  │  │  │              │  │  │  │  │  │              │  │  │  │  │ │         │ │  │ │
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

export const producerWritePathAscii = `
Producer.send(topic="orders", key="user_123", value=orderJson):

  ┌─ PRODUCER (Client-side) ──────────────────────────────────────┐
  │                                                               │
  │  1. Serialize: key → bytes, value → bytes (Avro/JSON/Proto)   │
  │  2. Partition: hash(key) % numPartitions → partition 7        │
  │  3. Batch: add to in-memory batch buffer for partition 7      │
  │     (accumulate until batch.size=16KB or linger.ms=5ms)       │
  │  4. Compress: compress batch with lz4 (3-5× reduction)        │
  │  5. Send: TCP request to leader of partition 7 (Broker 2)     │
  │                                                               │
  └────────────────────────────┬──────────────────────────────────┘
                               │
  ┌────────────────────────────▼──────────────────────────────────┐
  │  BROKER (Leader of partition 7)                               │
  │                                                               │
  │  6. Validate: CRC check, authorize producer, check quota      │
  │  7. Assign offsets: next sequential offsets for each message  │
  │  8. Append to active segment's .log file (sequential write)   │
  │  9. Update .index and .timeindex entries                      │
  │  10. Wait for followers to replicate (if acks=all):           │
  │      Follower on Broker 5 fetches → appends → ACKs            │
  │      Follower on Broker 3 fetches → appends → ACKs            │
  │  11. Advance High Watermark                                   │
  │  12. Send ProduceResponse to producer (success + offset)      │
  │                                                               │
  └───────────────────────────────────────────────────────────────┘
`;

export const recordBatchFormatAscii = `
┌──────────────────────────────────────────────────────────────────┐
│  Record Batch Header (61 bytes fixed)                            │
│  ┌────────────────────────────────────────────────────────────┐  │
│  │ Base Offset (8 bytes) — first offset in this batch         │  │
│  │ Batch Length (4 bytes)                                     │  │
│  │ Partition Leader Epoch (4 bytes)                           │  │
│  │ Magic (1 byte) — record format version (currently 2)       │  │
│  │ CRC32 (4 bytes) — checksum of remaining bytes              │  │
│  │ Attributes (2 bytes) — compression, timestamp type,        │  │
│  │                        transactional, control batch        │  │
│  │ Last Offset Delta (4 bytes)                                │  │
│  │ Base Timestamp (8 bytes)                                   │  │
│  │ Max Timestamp (8 bytes)                                    │  │
│  │ Producer ID (8 bytes) — for idempotent/transactional       │  │
│  │ Producer Epoch (2 bytes)                                   │  │
│  │ Base Sequence (4 bytes) — for dedup                        │  │
│  │ Records Count (4 bytes)                                    │  │
│  └────────────────────────────────────────────────────────────┘  │
│                                                                  │
│  Records (variable, compressed as a batch)                       │
│  ┌────────────────────────────────────────────────────────────┐  │
│  │ Record 0:                                                  │  │
│  │   Length (varint), Attributes (1), Timestamp Delta (varint)│  │
│  │   Offset Delta (varint), Key Length (varint), Key (bytes)  │  │
│  │   Value Length (varint), Value (bytes)                     │  │
│  │   Headers Count (varint), Headers[] (key-value pairs)      │  │
│  ├────────────────────────────────────────────────────────────┤  │
│  │ Record 1: ...                                              │  │
│  │ Record 2: ...                                              │  │
│  └────────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────┘
`;

export const consumerReadPathAscii = `
Consumer.poll(timeout=100ms):

  ┌─ CONSUMER (Client-side) ──────────────────────────────────────┐
  │                                                               │
  │  1. For each assigned partition, send FetchRequest to leader: │
  │     {partition: 7, offset: 5000100, max_bytes: 1MB}           │
  │  2. Leader reads from log:                                    │
  │     - Recent data → page cache HIT (zero disk I/O)            │
  │     - Old data → disk read (sequential, still fast)           │
  │  3. Leader sends response via zero-copy (sendfile)            │
  │  4. Consumer deserializes messages                            │
  │  5. Consumer processes messages (application logic)           │
  │  6. Consumer commits offset:                                  │
  │     Option A: auto-commit (every 5s) — at-least-once          │
  │     Option B: manual commit after processing — at-least-once  │
  │     Option C: commit BEFORE processing — at-most-once         │
  │                                                               │
  └───────────────────────────────────────────────────────────────┘
`;
