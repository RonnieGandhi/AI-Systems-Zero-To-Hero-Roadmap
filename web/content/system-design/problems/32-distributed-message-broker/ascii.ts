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
│         └─────────────────┼─────────────────┼─────────────────┘               │
│                           │                                                   │
│  Metadata: producer asks a bootstrap broker for current partition metadata    │
│  Data path: produce request goes directly to the current partition leader     │
│                           │                                                   │
└───────────────────────────│───────────────────────────────────────────────────┘
                            │
                            │
┌───────────────────────────▼──────────────────────────────────────────────────────┐
│                              KAFKA CLUSTER                                       │
│                                                                                  │
│  ┌────────────────────────────────────────────────────────────────────────────┐  │
│  │                    CONTROLLER PLANE (KRaft)                                │  │
│  │                                                                            │  │
│  │  Active Controller = leader of the KRaft metadata quorum                   │  │
│  │                                                                            │  │
│  │  Metadata:                                                                 │  │
│  │  • Topic and partition metadata                                            │  │
│  │  • Partition leaders, replicas, ISR, and epochs                            │  │
│  │  • Broker identity, rack, status, and capacity                             │  │
│  │                                                                            │  │
│  │  Responsibilities:                                                         │  │
│  │  • Broker failure leader election                                          │  │
│  │  • Partition reassignment and replica movement                             │  │
│  │  • ISR changes and topic lifecycle                                         │  │
│  │                                                                            │  │
│  │  Controllers: C1, C2, C3 (dedicated KRaft nodes for critical prod.)        │  │
│  │  Kafka brokers serve client metadata using this controller state.          │  │
│  └────────────────────────────────────────────────────────────────────────────┘  │
│                                                                                  │
│  Client produce and fetch traffic terminates on partition leaders                │
│  Illustrative replica placement below shows P0-P2 with RF=3 across AZs.          │
│                                                                                  │
│  ┌───── RACK A (AZ-1) ─────┐  ┌───── RACK B (AZ-2) ─────┐  ┌── RACK C (AZ-3) ──┐ │
│  │  ┌───────────────────┐  │  │  ┌───────────────────┐  │  │  ┌─────────────┐  │ │
│  │  │    Broker 1       │  │  │  │    Broker 2       │  │  │  │  Broker 3   │  │ │
│  │  │                   │  │  │  │                   │  │  │  │             │  │ │
│  │  │  Partition 0 (L)  │  │  │  │  Partition 0 (F)  │  │  │  │  Part 0 (F) │  │ │
│  │  │  Partition 1 (F)  │  │  │  │  Partition 1 (L)  │  │  │  │  Part 1 (F) │  │ │
│  │  │  Partition 2 (F)  │  │  │  │  Partition 2 (F)  │  │  │  │  Part 2 (L) │  │ │
│  │  │                   │  │  │  │                   │  │  │  │             │  │ │
│  │  │  Segment files    │  │  │  │  Segment files    │  │  │  │  Segments   │  │ │
│  │  │  .log .index      │  │  │  │  .log .index      │  │  │  │  .log .index│  │ │
│  │  │  .timeindex       │  │  │  │  .timeindex       │  │  │  │  .timeindex │  │ │
│  │  │  Page cache       │  │  │  │  Page cache       │  │  │  │  Page cache │  │ │
│  │  │                   │  │  │  │                   │  │  │  │             │  │ │
│  │  │  Network: 25 GbE  │  │  │  │  Network: 25 GbE  │  │  │  │  25 GbE     │  │ │
│  │  │  Disk: 12 TB NVMe │  │  │  │  Disk: 12 TB NVMe │  │  │  │  12 TB NVMe │  │ │
│  │  │  RAM: 256 GB      │  │  │  │  RAM: 256 GB      │  │  │  │  256 GB     │  │ │
│  │  └───────────────────┘  │  │  └───────────────────┘  │  │  └─────────────┘  │ │
│  │  Broker 4 ...           │  │  Broker 5 ...           │  │  Broker 6 ...     │ │
│  └─────────────────────────┘  └─────────────────────────┘  └───────────────────┘ │
│                                                                                  │
│  Production planning: ~375 brokers keeps average replica assignments near ~4,000 │
│  per broker, while ~303 is the storage-only minimum for the baseline model.      │
│                                                                                  │
│  ┌──────────────────────────────────────────────────────────────────────────┐    │
│  │  Internal Kafka State                                                    │    │
│  │                                                                          │    │
│  │  __consumer_offsets (50 partitions) → committed recovery offsets         │    │
│  │  __transaction_state (50 partitions) → transaction coordinator state     │    │
│  │  __cluster_metadata (1 partition) → KRaft metadata log                   │    │
│  └──────────────────────────────────────────────────────────────────────────┘    │
│                                                                                  │
└──────────────────────────────────────────────────────────────────────────────────┘
                            │
                            │
┌───────────────────────────▼──────────────────────────────────────────────────────┐
│                              CONSUMER LAYER                                      │
│                                                                                  │
│  ┌────────────────────────────────────────────────────────────────────────────┐  │
│  │ Consumer Group A (3 consumers, order-events, 6 illustrative partitions)    │  │
│  │                                                                            │  │
│  │ Consumer-A1: P0, P1  ←── exclusive partition ownership                     │  │
│  │ Consumer-A2: P2, P3  ←── one active consumer per partition in this group   │  │
│  │ Consumer-A3: P4, P5  ←── rebalanced if group membership changes            │  │
│  │                                                                            │  │
│  │ Group Coordinator (broker): manages membership, assignments, and commits   │  │
│  │ Offset tracking: commits recovery offsets to __consumer_offsets            │  │
│  │ according to the configured commit policy                                  │  │
│  └────────────────────────────────────────────────────────────────────────────┘  │
│                                                                                  │
│  ┌────────────────────────────────────────────────────────────────────────────┐  │
│  │ Consumer Group B: independent offsets on the same topic                    │  │
│  │ Consumer Group C: Kafka Streams application for read, transform, write     │  │
│  │ Consumer Group D: Flink application for streaming aggregation              │  │
│  └────────────────────────────────────────────────────────────────────────────┘  │
│                                                                                  │
└──────────────────────────────────────────────────────────────────────────────────┘

                    OPTIONAL ECOSYSTEM
┌─────────────────────────────────────────────────────────┐
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐   │
│  │ Schema       │  │ Kafka        │  │ MirrorMaker2 │   │
│  │ Registry     │  │ Connect      │  │ Cross-region │   │
│  │              │  │              │  │ replication  │   │
│  │ • Avro/Proto │  │ • Debezium   │  │              │   │
│  │   schemas    │  │   CDC source │  │ • Primary →  │   │
│  │ • Compat     │  │ • ES/Open-   │  │   DR region  │   │
│  │   checks     │  │   Search sink│  │ • Async      │   │
│  │ • Versioning │  │ • S3/GCS     │  │   replication│   │
│  │              │  │   archival   │  │              │   │
│  └──────────────┘  └──────────────┘  └──────────────┘   │
└─────────────────────────────────────────────────────────┘
`;

export const producerWritePathAscii = `
Producer.send(topic="orders", key="user_123", value=orderJson):

  ┌─ PRODUCER (Client-side) ──────────────────────────────────────┐
  │                                                               │
  │  0. Fetch topic metadata if needed from a bootstrap broker    │
  │     (metadata is backed by the KRaft controller quorum)       │
  │  1. Serialize: key → bytes, value → bytes (Avro/JSON/Proto)   │
  │  2. Partition: route the record by its key → partition 7      │
  │  3. Batch: add to in-memory batch buffer for partition 7      │
  │     (illustrative tuning: batch.size=64KB or linger.ms=10ms)  │
  │  4. Compress: compress batch with lz4                         │
  │     (compression ratio depends on payload)                    │
  │  5. Send: TCP request to leader of partition 7 (Broker 3)     │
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
  │  10. If acks=all, wait for every current ISR replica to       │
  │      append the record before acknowledging the produce call  │
  │  11. Advance High Watermark when the replication condition    │
  │      is satisfied                                             │
  │  12. Send ProduceResponse to producer (success + offset)      │
  │                                                               │
  └───────────────────────────────────────────────────────────────┘
`;

export const recordBatchFormatAscii = `
┌──────────────────────────────────────────────────────────────────┐
│  Record Batch Header (61 bytes fixed)                            │
│  ┌────────────────────────────────────────────────────────────┐  │
│  │ Base Offset (8 bytes): first offset in this batch          │  │
│  │ Batch Length (4 bytes)                                     │  │
│  │ Partition Leader Epoch (4 bytes)                           │  │
│  │ Magic (1 byte): record format version (currently 2)        │  │
│  │ CRC32 (4 bytes): checksum of remaining bytes               │  │
│  │ Attributes (2 bytes): compression, timestamp type,         │  │
│  │                        transactional, control batch        │  │
│  │ Last Offset Delta (4 bytes)                                │  │
│  │ Base Timestamp (8 bytes)                                   │  │
│  │ Max Timestamp (8 bytes)                                    │  │
│  │ Producer ID (8 bytes): for idempotent/transactional        │  │
│  │ Producer Epoch (2 bytes)                                   │  │
│  │ Base Sequence (4 bytes): for dedup                         │  │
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
  │  1. For each assigned partition, send FetchRequest to its     │
  │     current partition leader:                                 │
  │     {partition: 5, fetch_offset: 5000100, max_bytes: 1MB}     │
  │  2. Leader reads from log:                                    │
  │     - Recent data → page cache hit when available             │
  │     - Older data → sequential disk read when not cached       │
  │  3. Leader sends fetch response through the broker network    │
  │  4. Consumer deserializes messages                            │
  │  5. Consumer processes messages (application logic)           │
  │  6. Consumer commits the NEXT offset to process:              │
  │     Option A: auto-commit periodically → semantics depend on  │
  │                commit timing and processing. Early commit can │
  │                lose records. Late commit can cause duplicates.│
  │     Option B: manual commit AFTER processing → at-least-once  │
  │     Option C: commit BEFORE processing → at-most-once         │
  │  7. Consumer may reset offsets by timestamp or explicit       │
  │     offset for replay and recovery                            │
  │                                                               │
  └───────────────────────────────────────────────────────────────┘
`;
