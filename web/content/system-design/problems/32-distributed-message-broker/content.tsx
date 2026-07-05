import { AsciiDiagram } from "@/components/ascii-diagram";
import {
  architectureAscii,
  producerWritePathAscii,
  consumerReadPathAscii,
  recordBatchFormatAscii
} from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";

const capacityRows = [
  { "Metric": "Messages / sec (system-wide)", "Calculation": "", "Value": "10 Million" },
  { "Metric": "Avg message size", "Calculation": "", "Value": "1 KB" },
  { "Metric": "Throughput (write)", "Calculation": "10M × 1 KB", "Value": "10 GB/sec" },
  { "Metric": "Throughput (read)", "Calculation": "3 consumer groups × 10 GB/s", "Value": "30 GB/sec" },
  { "Metric": "Retention Period", "Calculation": "", "Value": "7 Days" },
  { "Metric": "Storage per day (raw)", "Calculation": "10 GB/s × 86400", "Value": "~864 TB" },
  { "Metric": "Storage for 7 days", "Calculation": "864 TB × 7", "Value": "~6 PB" },
  { "Metric": "Replication factor 3", "Calculation": "6 PB × 3", "Value": "~18 PB total storage" },
  { "Metric": "Brokers (12 TB usable each)", "Calculation": "18 PB / 12 TB", "Value": "~1500 brokers" },
  { "Metric": "Topics count", "Calculation": "", "Value": "10,000" },
  { "Metric": "Partitions (total)", "Calculation": "", "Value": "500,000" },
  { "Metric": "Network per broker", "Calculation": "(write + replicate + read) ÷ 1500", "Value": "~40 MB/s" }
];

const capacityNotes = `Producer network: 10 GB/s ingress across cluster
Replication network: 10 GB/s × 2 (RF=3 means 2 copies) = 20 GB/s intra-cluster
Consumer network: 30 GB/s egress (multiple consumer groups)
Total cluster I/O: ~60 GB/s → requires 25GbE or 100GbE NICs

Per broker (1500 brokers):
  Write: ~7 MB/s per broker (easily handled)
  Replicate: ~14 MB/s
  Serve reads: ~20 MB/s
  Disk: sequential writes at ~200 MB/s per SSD → comfortable headroom`;

const lookupWalkthrough = `Consumer requests offset 1,500,042:
1. Binary search segment files by name → find segment starting at 1,000,000
2. Open 00000000000001000000.index → binary search for ≤ 1,500,042
   → Index entry: offset 1,500,000 → file position 483,200
3. Seek to position 483,200 in .log file
4. Scan forward 42 messages → found offset 1,500,042
Total: ~2 disk seeks + short scan → < 1ms from page cache`;

const metadataQuorum = `ZooKeeper (legacy, being removed):
- Stores: broker registry, topic configs, partition-to-leader mapping, ACLs
- Handles leader election for partitions
- Bottleneck for large clusters (100K+ partitions) and separate operational burden

KRaft (Kafka Raft — production-ready since Kafka 3.3):
- Kafka's own Raft-based consensus layer for metadata
- Metadata stored in internal topic: __cluster_metadata
- Controller quorum: 3 or 5 brokers elected as controllers
  Active controller = Raft leader → handles all metadata changes
  Standby controllers = Raft followers → take over on failure
  
Benefits over ZooKeeper:
  1. No external dependency → simpler operations
  2. Metadata changes are faster (single round-trip vs ZK multi-step)
  3. Scales to millions of partitions (ZK struggled at ~200K)
  4. Metadata is a Kafka log → can snapshot + replay (familiar model)`;

const isrOffsetExample = `Partition 0 (Topic: order-events):
  Leader:    Broker 1 (Rack A)  offset: 5,000,150   ← Serves all clients
  Follower:  Broker 4 (Rack B)  offset: 5,000,148   ← In ISR (2 behind, within threshold)
  Follower:  Broker 7 (Rack C)  offset: 5,000,150   ← In ISR (fully caught up)

  ISR = {Broker 1, Broker 4, Broker 7}

  High Watermark (HW) = min(ISR offsets) = 5,000,148
  → Consumers can only read up to HW (5,000,148)
  → Messages 5,000,149 and 5,000,150 are "uncommitted" (not yet replicated everywhere)`;

const rackPlacement = `broker.rack=us-east-1a  (Broker 1, 4)
broker.rack=us-east-1b  (Broker 2, 5)
broker.rack=us-east-1c  (Broker 3, 6)

Partition 0 replicas placed on: Broker 1 (1a), Broker 2 (1b), Broker 3 (1c)
→ Survives any single AZ failure

Without rack-awareness: replicas might all land on Broker 1, 4 (same rack)
→ Rack failure = ALL replicas lost → unrecoverable data loss`;

const producerWriteLoop = `Producer.send(topic="orders", key="user_123", value=orderJson):

  ┌─ PRODUCER (Client-side) ──────────────────────────────────────┐
  │                                                                │
  │  1. Serialize: key → bytes, value → bytes (Avro/JSON/Proto)  │
  │  2. Partition: hash(key) % numPartitions → partition 7        │
  │  3. Batch: add to in-memory batch buffer for partition 7      │
  │     (accumulate until batch.size=16KB or linger.ms=5ms)       │
  │  4. Compress: compress batch with lz4 (3-5× reduction)       │
  │  5. Send: TCP request to leader of partition 7 (Broker 2)    │
  │                                                                │
  └────────────────────────────┬───────────────────────────────────┘
                               │
  ┌────────────────────────────▼───────────────────────────────────┐
  │  BROKER (Leader of partition 7)                                │
  │                                                                │
  │  6. Validate: CRC check, authorize producer, check quota      │
  │  7. Assign offsets: next sequential offsets for each message  │
  │  8. Append to active segment's .log file (sequential write)  │
  │  9. Update .index and .timeindex entries                      │
  │  10. Wait for followers to replicate (if acks=all):           │
  │      Follower on Broker 5 fetches → appends → ACKs           │
  │      Follower on Broker 3 fetches → appends → ACKs           │
  │  11. Advance High Watermark                                   │
  │  12. Send ProduceResponse to producer (success + offset)      │
  │                                                                │
  └────────────────────────────────────────────────────────────────┘`;

const partitionerStrategies = `1. Key-based (default): hash(key) % numPartitions
   ✅ Same key → same partition → ordering guaranteed
   ❌ Hot key → hot partition (e.g. viral user's writes saturate one partition)

2. Round-robin (no key): distribute events evenly across partitions
   ✅ Even load distribution
   ❌ No ordering guarantees for any entity

3. Sticky partitioner (Kafka 2.4+): batch to a random partition, stick until batch is full
   ✅ Maximizes batch size → better compression, fewer network requests
   ❌ No ordering guarantees

4. Custom partitioner: application-specific routing logic
   - Example: route by tenant_id to dedicated isolated partitions to enforce SLA bounds.`;

const consumerReadLoop = `Consumer.poll(timeout=100ms):

  ┌─ CONSUMER (Client-side) ──────────────────────────────────────┐
  │                                                                │
  │  1. For each assigned partition, send FetchRequest to leader: │
  │     {partition: 7, offset: 5000100, max_bytes: 1MB}           │
  │  2. Leader reads from log:                                     │
  │     - Recent data → page cache HIT (zero disk I/O)            │
  │     - Old data → disk read (sequential, still fast)            │
  │  3. Leader sends response via zero-copy (sendfile)            │
  │  4. Consumer deserializes messages                             │
  │  5. Consumer processes messages (application logic)            │
  │  6. Consumer commits offset:                                   │
  │     Option A: auto-commit (every 5s) — at-least-once          │
  │     Option B: manual commit after processing — at-least-once  │
  │     Option C: commit BEFORE processing — at-most-once         │
  │                                                                │
  └────────────────────────────────────────────────────────────────┘`;

const producerCode = `// Synchronous send (wait for ack)
ProducerRecord<String, String> record = 
    new ProducerRecord<>("order-events", orderId, orderJson);
RecordMetadata meta = producer.send(record).get();  // blocks until ack
log.info("Sent to partition {} at offset {}", meta.partition(), meta.offset());

// Asynchronous send (non-blocking, callback on completion)
producer.send(record, (metadata, exception) -> {
    if (exception != null) {
        log.error("Send failed: {}", exception.getMessage());
        // Retry logic or dead-letter handling
    }
});

// Transactional send (exactly-once across topics)
producer.beginTransaction();
producer.send(new ProducerRecord<>("orders", key, value));
producer.send(new ProducerRecord<>("inventory", key, inventoryUpdate));
producer.sendOffsetsToTransaction(offsets, consumerGroupId);  // atomic with consume
producer.commitTransaction();`;

const consumerCode = `consumer.subscribe(List.of("order-events"));  // subscribe by topic name
// OR: consumer.assign(List.of(new TopicPartition("orders", 0)));  // manual partition

while (true) {
    ConsumerRecords<String, String> records = consumer.poll(Duration.ofMillis(100));
    for (ConsumerRecord<String, String> record : records) {
        processOrder(record.key(), record.value(), record.offset());
    }
    consumer.commitSync();  // commit after successful processing
}

// Seek to specific offset (replay from a point)
consumer.seek(new TopicPartition("orders", 0), 5000000L);

// Seek to timestamp
consumer.offsetsForTimes(Map.of(tp, targetTimestamp));`;

const adminCode = `// Create topic with rack-aware placement
admin.createTopics(List.of(
    new NewTopic("order-events", 12, (short) 3)  // 12 partitions, RF=3
        .configs(Map.of(
            "retention.ms", "604800000",      // 7 days
            "min.insync.replicas", "2",
            "compression.type", "lz4"
        ))
));

// Reassign partitions (for broker decommission / rebalancing)
admin.alterPartitionReassignments(reassignments);

// Describe cluster
admin.describeCluster();  // brokers, controller, cluster ID`;

const schemaRegistryComparison = `Avro vs Protobuf vs JSON Schema:
- Avro: Compact binary, schema evolution built-in, Kafka's native industry choice.
- Protobuf: Compact binary, strong typing, popular in gRPC microservices ecosystems.
- JSON Schema: Human-readable, larger payload footprint, easiest for visual debugging.

Recommendation:
Use Avro for general Kafka environments due to Confluent's extensive native tooling, or Protobuf if already using a gRPC microservices ecosystem.`;

const wireFormat = `
┌──────────┬──────────┬─────────────────────┐
│ Magic (1)│Schema ID │ Avro-encoded data   │
│  0x00    │ (4 bytes)│ (no schema overhead)│
└──────────┴──────────┴─────────────────────┘

- Schema is stored ONCE in registry, referenced by ID in every message
- Massive space savings vs embedding schema in every message (JSON overhead)`;

const connectCluster = `
┌──────────────────────────────────────────────────────┐
│  Kafka Connect Cluster (3+ worker nodes)             │
│                                                      │
│  Worker 1: [Debezium-MySQL task 0] [S3-Sink task 0]  │
│  Worker 2: [Debezium-MySQL task 1] [ES-Sink task 0]  │
│  Worker 3: [Debezium-MySQL task 2] [ES-Sink task 1]  │
│                                                      │
│  Connector config stored in: connect-configs topic   │
│  Connector offsets stored in: connect-offsets topic  │
│  Connector status stored in: connect-status topic    │
└──────────────────────────────────────────────────────┘
`;
const connectClusterContent = ` 
Supported Connectors catalog out-of-the-box:
- Source Connectors:
  * Debezium (MySQL/PostgreSQL CDC log tailing to Kafka) ⭐
  * JDBC Source (poll-based databases query streaming)
  * S3 Source, Kinesis Source, ActiveMQ/RabbitMQ Source
- Sink Connectors:
  * Elasticsearch/OpenSearch Sink (instant search indexing)
  * S3 / GCS / Azure Blob Sinks (long-term data lake archival)
  * Snowflake, BigQuery, and Redshift Data Warehouse Sinks
  * JDBC Relational DB Sinks

Why not just write a custom consumer?
- Connect handles: offset management, task parallelism, worker load balancing, fault tolerance, monitoring,
  schema registry auto-integration, and transactional exactly-once flows.
- Debezium (CDC) connector takes 10 minutes to configure; writing a bulletproof CDC from scratch takes months.`;

const streamsCode = `StreamsBuilder builder = new StreamsBuilder();
builder.stream("orders")
       .filter((k, v) -> v.amount > 100)
       .groupByKey()
       .windowedBy(TimeWindows.of(Duration.ofMinutes(5)))
       .count()
       .toStream()
       .to("high-value-order-counts");

// Key Benefits:
// - No separate cluster needed — just a Java library in your app
// - Exactly-once semantics (built on Kafka transactions)
// - RocksDB-backed state stores with changelog topic recovery
// - Simple deployment (just deploy your application jar)`;

const tuningCheatSheet = `Producer tuning:
  batch.size=65536 (64 KB)     → larger batches = higher throughput
  linger.ms=10                  → wait 10ms to fill batch
  compression.type=lz4          → best throughput/compression trade-off
  buffer.memory=67108864 (64MB) → buffer for async sends
  acks=all                      → durability (always for important data)

Consumer tuning:
  fetch.min.bytes=1048576 (1 MB)     → wait for 1 MB before returning
  fetch.max.wait.ms=500              → max wait for min.bytes
  max.poll.records=500               → messages per poll() call
  max.poll.interval.ms=300000 (5min) → max time between polls before considered dead

Broker tuning:
  num.io.threads=16                  → disk I/O threads (match # of disks)
  num.network.threads=8              → network threads (match # of NICs)
  socket.send.buffer.bytes=1048576   → 1 MB socket buffer
  log.segment.bytes=1073741824 (1GB) → segment size
  log.retention.hours=168 (7 days)   → retention period
  num.partitions=12                  → default partitions per topic

Golden rules:
- Partitions per broker < 4000 (beyond = high metadata overhead)
- Partition count = max(producer_throughput / single_partition_throughput, consumer_count)`;

const rebalanceTimeline = `EAGER REBALANCING (legacy — "Stop the World"):
  T=0:    Consumer B crashes
  T=0.1s: Coordinator detects missed heartbeat (session.timeout.ms=10s default)
  T=10s:  Coordinator marks B as dead → triggers rebalance
  T=10s:  ALL consumers (A and C too!) STOP processing + revoke ALL partitions
  T=10.5s: A and C re-join group, coordinator reassigns
  T=11s:  A → {P0,P1,P2}, C → {P3,P4,P5}
  T=11s:  Consumers resume
  ⚠️ TOTAL PAUSE: ~11 seconds. ALL partitions stopped. 5M messages delayed during rebalance!

COOPERATIVE INCREMENTAL REBALANCING (modern — preferred):
  T=0:    Consumer B crashes
  T=10s:  Coordinator detects B is dead
  T=10s:  Coordinator sends: "revoke ONLY B's partitions (P2, P3)"
  T=10s:  Consumer A keeps processing P0, P1 (NEVER STOPPED!)
  T=10s:  Consumer C keeps processing P4, P5 (NEVER STOPPED!)
  T=10.5s: B's partitions reassigned: A → {P0,P1,P2}, C → {P3,P4,P5}
  ⚠️ Only B's 2 partitions paused for ~0.5 seconds. A and C NEVER stopped.
  Config: partition.assignment.strategy=CooperativeStickyAssignor

STATIC GROUP MEMBERSHIP (group.instance.id) ⭐:
  Consumer B restarts (rolling deploy) with same instance ID
  → Coordinator recognizes it → assigns SAME partitions → NO rebalance at all
  → Perfect for Kubernetes rolling deployments`;

const followerFetch = `while (true) {
  FetchRequest to leader: {partition: 0, fetch_offset: 5000148, max_bytes: 1MB}
  Leader responds: {messages from offset 5000148..5000200, leader_epoch: 5, HW: 5000145}
  Follower appends messages to local log
  Follower advances local High Watermark to min(leader_HW, local_log_end)
  Repeat immediately (no delay for real-time replication)
}

Why Pull over Push?
1. Follower controls pace → natural backpressure
2. Simpler: leader doesn't track each follower's state
3. Follower crash → just stops fetching → leader doesn't care
4. Follower recovery → starts fetching from last offset → catches up automatically

Specs: typical same-DC replication lag is 1-5ms (sub-millisecond when colocated).`;

const partitionFormula = `partitions = max(
  target_throughput / throughput_per_partition,
  max_consumer_count_per_group
)

Example:
  Target: 100 MB/s for topic. Single partition: ~10 MB/s throughput.
  → 10 partitions minimum for throughput.
  But we want 20 consumers for processing → need 20 partitions.
  → Choose 20 partitions.`;

export const content: ProblemContent = {
  slug: "32-distributed-message-broker",
    category: "infrastructure",
  difficulty: "medium",
  companies: ["LinkedIn","Confluent","Uber","Netflix"],
  relatedConcepts: ["17-message-queues-fundamentals","18-kafka-architecture-and-guarantees","07-cap-theorem-and-consistency-models","08-replication-failover-and-leader-election"],
  seniorDepth: {
  "slug": "32-distributed-message-broker",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch25": "Kafka core concepts — append-only log, partitions, offsets, consumer groups, pull vs push, replay, and log compaction. This IS the distributed log interview.",
    "arch50": "Add replication, leader election, producer batching, and retention vs compaction policy selection.",
    "arch75": "Staff: discuss controller failover, unclean leader election trade-offs, and when compaction beats retention."
  },
  "preamble": {
    "prompt": "Design a distributed message broker (like Apache Kafka) that stores messages in an append-only log, supports multiple consumer groups reading independently, allows replay from any offset, and provides both time-based retention and log compaction for keyed topics.",
    "clarifyingQuestions": [
      {
        "question": "Pull or push consumption model?",
        "why": "Pull (Kafka) gives consumer-controlled pace; push (RabbitMQ) gives broker-controlled delivery."
      },
      {
        "question": "Retention policy — time-based, size-based, or compaction?",
        "why": "Event log (7-day retention) vs changelog (compacted, keep latest per key) — different storage engines."
      },
      {
        "question": "Ordering guarantees needed?",
        "why": "Per-partition ordering is free; global ordering requires single partition (bottleneck)."
      },
      {
        "question": "Expected throughput and retention period?",
        "why": "1M msg/sec × 7 days drives disk sizing and partition count."
      }
    ],
    "inScope": [
      "Append-only commit log architecture",
      "Partitions and offsets",
      "Consumer groups with independent offset tracking",
      "Pull-based consumption",
      "Message replay from arbitrary offset",
      "Log compaction for keyed topics"
    ],
    "outOfScope": [
      "Kafka Streams / ksqlDB processing",
      "Full ZooKeeper/KRaft controller implementation details",
      "Exactly-once distributed transactions across systems"
    ],
    "assumptions": [
      "1M messages/sec peak, 7-day retention default",
      "Per-partition ordering required",
      "Average message size: 2 KB",
      "Mixed event streams (retention) and config changelogs (compaction)"
    ]
  },
  "probes": [
    {
      "question": "Why append-only log instead of queue with message deletion?",
      "answer": "Append-only: messages written sequentially to disk (log segment files). Consumers track offset (position in log). Messages never deleted on consume — multiple consumer groups read independently at their own pace. Benefits: (1) O(1) append — no random I/O; (2) replay — reset offset to reprocess history; (3) fan-out — N consumer groups without copying messages N times; (4) disk sequential writes saturate HDD/SSD bandwidth. Trade-off: retention required to bound disk (vs queue deletes on ack). Kafka segment files: 1 GB each, sequential write, mmap for reads.",
      "level": "senior"
    },
    {
      "question": "How do offsets work and how does replay happen?",
      "answer": "Offset = monotonically increasing integer per partition (0, 1, 2, ...). Producer assigns via broker; broker never reuses offset. Consumer tracks committed offset (last successfully processed). Fetch: consumer sends (topic, partition, offset) → broker returns messages from that offset forward. Replay: reset consumer offset to earlier value (earliest, specific timestamp, or exact offset). Use cases: reprocess after bug fix, new consumer group bootstrapping, audit. Danger: replaying while another group processes live → duplicate side effects unless idempotent. __consumer_offsets topic stores group→offset mapping durably.",
      "level": "senior"
    },
    {
      "question": "Explain consumer groups and why they enable independent consumption.",
      "answer": "Consumer group = named set of consumers cooperating on one topic. Each partition assigned to exactly one consumer in group. Multiple groups on same topic: each maintains independent offset — Group A at offset 5000, Group B at offset 3200. Enables: same event stream feeding analytics (Group A), search index (Group B), and audit log (Group C) without interference. Scale: add consumers up to partition count. Rebalance on member join/leave. Consumer group ID is the isolation boundary — different ID = independent offset tracking.",
      "level": "senior"
    },
    {
      "question": "Pull vs push — why does Kafka use pull?",
      "answer": "Pull (consumer fetches): consumer controls rate — slow consumer simply polls less frequently. Natural backpressure — no need for broker-side flow control. Batch fetch: consumer gets up to fetch.min.bytes in one request — efficient. Downside: latency floor = poll interval (fetch.max.wait.ms, default 500ms). Push (broker delivers): lower latency for real-time; broker must track consumer capacity — slow consumer gets overwhelmed or broker drops messages. Kafka chose pull for throughput and backpressure. For low-latency: reduce fetch.max.wait.ms to 1ms (increases request count). Long polling bridges the gap.",
      "level": "senior"
    },
    {
      "question": "What is log compaction and when do you use it?",
      "answer": "Compaction: for keyed topics, retain only the latest value per key (tombstone deletes key). Background cleaner thread rewrites segments keeping last occurrence of each key. Use for: config changelogs (key=service_id, value=config), DB CDC (key=row_id, value=row_state), user profile updates. NOT for: event streams where every event matters (click stream, order events). Config: cleanup.policy=compact (vs delete for time retention). Compacted topics still respect min.compaction.lag.ms — don't compact messages younger than this. Combined: compact,delete — compact keyed data AND delete segments older than retention.ms.",
      "level": "staff"
    },
    {
      "question": "How does replication work in the broker?",
      "answer": "Each partition has 1 leader + N-1 followers (replication factor=3 typical). Producer writes to leader; followers pull from leader (not push). ISR (In-Sync Replicas): followers within replica.lag.time.ms of leader. acks=all: wait for all ISR before producer ack. Leader election: controller (KRaft/ZooKeeper) picks new leader from ISR on failure. unclean.leader.election=false: never pick non-ISR follower (data loss prevention). min.insync.replicas=2: reject writes if ISR < 2. Trade-off: RF=3, min.insync=2 tolerates 1 broker loss with zero data loss.",
      "level": "staff"
    },
    {
      "question": "How do you choose partition count?",
      "answer": "More partitions = more parallelism (more consumers, more producer batching). But: more partition metadata overhead, longer leader election, more file handles. Rule of thumb: start with 3× expected consumer count; max ~4000 partitions per broker (soft limit). Partition key determines assignment: hash(key) % num_partitions — same key always same partition (ordering guarantee). Hot partition problem: skewed key distribution (null key → round-robin, but bad key choice can hotspot). Increase partitions later (add_partitions) but can't decrease. Over-partition for future scale; under-partition limits throughput ceiling.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Single broker, basic log",
      "description": "Single Kafka broker, topics with 3 partitions. Time-based retention (7 days). Single consumer group. No replication (dev/staging only).",
      "components": [
        "Single broker",
        "Append-only log segments",
        "Offset tracking",
        "Time retention",
        "Consumer groups"
      ],
      "trigger": "Production requires durability — broker failure loses data"
    },
    {
      "phase": "Phase 2 — Cluster with replication",
      "description": "3+ broker cluster, RF=3, min.insync.replicas=2. Multiple consumer groups. Compacted topics for config/CDC. Schema registry for Avro/Protobuf evolution.",
      "components": [
        "3-broker cluster",
        "RF=3 replication",
        "ISR",
        "Log compaction",
        "Schema registry"
      ],
      "trigger": "1M msg/sec exceeds single broker; need partition scaling and cross-region"
    },
    {
      "phase": "Phase 3 — Hyperscale multi-region",
      "description": "100+ broker cluster, 10K+ partitions. Tiered storage (hot SSD + cold S3). MirrorMaker 2 for cross-region replication. KRaft mode (no ZooKeeper). Proactive rebalancing (Cruise Control).",
      "components": [
        "100+ brokers",
        "Tiered storage",
        "MirrorMaker 2",
        "KRaft",
        "Cruise Control"
      ],
      "trigger": "Storage cost dominates — 7-day retention at 1M msg/sec = petabytes"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Producer ack latency (acks=all)",
        "target": "< 10ms p99",
        "rationale": "Downstream services block on produce"
      },
      {
        "metric": "Broker availability",
        "target": "99.95%",
        "rationale": "Cluster survives single broker loss with RF=3"
      },
      {
        "metric": "Under-replicated partitions",
        "target": "0 sustained",
        "rationale": "Under-replicated = data loss risk on next failure"
      },
      {
        "metric": "Consumer fetch latency",
        "target": "< 50ms p99",
        "rationale": "Includes poll interval + network + disk read"
      }
    ],
    "incidents": [
      {
        "scenario": "Broker disk full — stops accepting writes",
        "detection": "Log dir disk usage > 95%; produce requests fail with KafkaStorageException",
        "mitigation": "Reduce retention.ms temporarily; add disks; enable tiered storage offload; delete unused topics; alert at 80% threshold"
      },
      {
        "scenario": "Hot partition — single partition at 10× traffic of others",
        "detection": "Per-partition byte rate metric; one partition leader CPU 100%",
        "mitigation": "Fix producer key distribution (avoid constant key); increase partitions and migrate (complex); add leader for hot partition on dedicated broker"
      },
      {
        "scenario": "Consumer group stuck — offset not advancing",
        "detection": "Consumer lag metric flat at high value; no rebalance events",
        "mitigation": "Check max.poll.interval.ms vs processing time; restart stuck consumer; skip poison offset to DLQ; verify broker availability for offset commit"
      }
    ],
    "costDrivers": [
      "Disk storage: throughput × message_size × retention = dominant (1M msg/sec × 2KB × 7 days ≈ 1.2 PB)",
      "Cross-AZ replication bandwidth: 2× write traffic (leader → followers)",
      "Broker compute: modest compared to storage — network and disk I/O bound"
    ],
    "multiRegion": "MirrorMaker 2 for active-passive replication. Primary region serves producers and consumers; DR region has replica topics. Failover: redirect producers to DR (manual or automated). Active-active possible but requires conflict resolution for compacted topics. Offset mapping not automatic across regions — consumer must track separately."
  }
} as any,
  title: "Design a Distributed Message Broker (Kafka-style)",
  order: 32,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by framing this as a durable append-only log, not a task queue (#31). You&apos;ll want publish/subscribe with partitions, consumer groups, offset tracking, and replay — confirm delivery semantics and retention window with your interviewer.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: delivery semantics (at-most / at-least / exactly-once) and when you commit offsets are the first deep probes.</p>
          </div>
          <ul>
          <li><strong>Publish</strong>: Producers publish messages to named topics.</li>
          <li><strong>Subscribe</strong>: Consumers subscribe to topics and receive messages in strict partition-level order.</li>
          <li><strong>Persistence</strong>: Messages durably stored on disk for a configurable retention period (time or size-based).</li>
          <li><strong>Consumer Groups</strong>: Multiple consumers in a group share processing load; each message goes to exactly one group member.</li>
          <li><strong>Ordering</strong>: Messages within a partition are strictly ordered (FIFO) via monotonically increasing offsets.</li>
          <li><strong>Delivery Semantics</strong>: Support at-least-once, at-most-once, and exactly-once delivery guarantees.</li>
          <li><strong>Replay</strong>: Consumers can re-read historic messages by seeking to any offset or timestamp.</li>
          <li><strong>Partitioning</strong>: Topics split into partitions for parallelism, load distribution, and horizontal scaling.</li>
          <li><strong>Log Compaction</strong>: Retain only the latest value per key, essential for changelogs and CDC use cases.</li>
          <li><strong>Schema Evolution</strong>: Support schema validation and evolutionary compatibility checks via an external Schema Registry.</li>
        </ul>
      </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will push on throughput, durability (acks=all, ISR), and what happens during broker failure. Sampling and backpressure matter less here than on tracing — focus on zero message loss vs availability trade-offs.</p>
          <ul>
          <li><strong>High Throughput</strong>: 1M+ messages/sec per broker (multiple GBs per second across the cluster).</li>
          <li><strong>Low Latency</strong>: End-to-end latency &lt; 10 ms (producer to consumer write-to-read path).</li>
          <li><strong>Durability</strong>: Zero message loss during leader or node broker failures (using <code>acks=all</code> and ISR consensus).</li>
          <li><strong>Horizontal Scalability</strong>: Dynamically add brokers to scale partitions, storage, and throughput linearly.</li>
          <li><strong>Fault Tolerance</strong>: Survive broker, rack, and even Availability Zone (AZ) failures with rack-aware replication.</li>
          <li><strong>Backpressure</strong>: Bounded pull model naturally protects slow consumers from getting overwhelmed.</li>
          <li><strong>Multi-Tenancy</strong>: Quotas (bandwidth, rate limits) per client-id to prevent noisy-neighbor congestion.</li>
        </ul>
      </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <div className="stack-md">
          <p>Partition count and retention drive storage — run this math before you commit to broker sizing. Peak write bandwidth and days of retention tell you how many brokers and how much disk.</p>
          <CapacityTable rows={capacityRows} />
          <CodeBlock language="text" code={capacityNotes} />
        </div>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            Walk the diagram as a log pipeline: producers append to partition leaders, followers replicate via ISR, and consumers pull at their own offset. We skip a gateway layer — producers talk directly to brokers once they have metadata from KRaft.
          </p>
          <p>
            Unlike task queues (#31), messages are retained for days and replayed by resetting consumer offsets — partition count sets the max parallelism per consumer group, and acks=all + min.insync.replicas trade availability for durability on broker failure.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: when they ask exactly-once, describe idempotent producer + transactional consume-process-produce — not a magic broker flag alone.</p>
          </div>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>Next we go partition by partition. Start with how topics split for parallelism, then the append-only storage engine — that&apos;s Kafka&apos;s core interview story.</p>
          <section>
            <p>Partitions are the unit of ordering and scale-out. You&apos;ll want to explain partition keys before anything else.</p>
            <h3>1. Topics and Partitions ⭐</h3>
            <p>
              Topics are divided into partitions for parallelism. Partitions enable horizontal scale-out as different
              partitions are spread across different brokers.
            </p>
            <CodeBlock language="text" code={`Topic: user-events (3 partitions)

Partition 0: [msg0, msg1, msg2, msg3, ...]  → Offset 0, 1, 2, 3
Partition 1: [msg0, msg1, msg2, ...]         → Offset 0, 1, 2
Partition 2: [msg0, msg1, ...]               → Offset 0, 1

Key insight: ordering is ONLY within a partition, NOT across partitions.
- All events for user_id=123 go to same partition → ordered.
- Events across user_id=123 and user_id=456 have NO ordering guarantee.`} />
          </section>

          <section>
            <p>The storage engine is why Kafka hits 1M+ msg/sec — sequential writes and zero-copy reads.</p>
            <h3>2. Broker Storage Engine: Why Append-Only is Fast ⭐</h3>
            <p>
              Kafka's core innovation is treating log data as an append-only ring buffer of segment files.
            </p>
            <ul>
              <li><strong>Sequential I/O</strong>: Sequential writes (600 MB/s on SSD) are 10-100x faster than random I/O.</li>
              <li><strong>OS Page Cache</strong>: The JVM heap is kept small (~6 GB). The rest of RAM acts as the OS Page Cache. Read paths hit memory instead of disk.</li>
              <li><strong>Zero-Copy (sendfile)</strong>: Transfers data directly from kernel space to network cards, bypassing user-space copies (saves 2 copies and CPU cycles).</li>
              <li><strong>Batched I/O</strong>: Groups multiple messages before flushing to amortize fsync overhead.</li>
            </ul>
            <CodeBlock language="text" code={`/data/user-events-0/
  00000000000000000000.log      (segment 1: offsets 0 – 999,999)
  00000000000000000000.index    (sparse index: maps offset → byte position)
  00000000000000000000.timeindex
  00000000000001000000.log      (segment 2: offsets 1,000,000 – 1,999,999)
  00000000000001000000.index
  leader-epoch-checkpoint        (tracks leader changes for truncation)`} />

            <h4>Message Lookup by Offset Walkthrough</h4>
            <CodeBlock language="text" code={lookupWalkthrough} />
          </section>

          <section>
            <h3>3. ZooKeeper vs KRaft (Metadata Management) ⭐</h3>
            <p>
              Metadata coordination has migrated from separate ZooKeeper ensembles to integrated Kafka Raft (KRaft) control nodes.
            </p>
            <CodeBlock language="text" code={metadataQuorum} />
          </section>

          <section>
            <h3>4. Replication Consensus (In-Sync Replicas) ⭐</h3>
            <p>
              Replication ensures high availability and zero data loss.
            </p>
            <ul>
              <li><strong>Leader</strong>: Serves all producer writes and consumer reads.</li>
              <li><strong>Followers</strong>: Continuously pull (fetch) from leader to replicate logs.</li>
              <li><strong>ISR (In-Sync Replicas)</strong>: Followers caught up within <code>replica.lag.time.max.ms</code> (default 30s).</li>
              <li><strong>High Watermark (HW)</strong>: The offset up to which all ISR replicas have matched. Consumers only see committed data (up to HW).</li>
            </ul>

            <h4>ISR Commit Offset Example</h4>
            <CodeBlock language="text" code={isrOffsetExample} />
          </section>

          <section>
            <h3>5. Rack-Aware Replication ⭐</h3>
            <p>
              Rack-aware replica allocation protects against datacenter and rack-level network or power failures.
            </p>
            <CodeBlock language="text" code={rackPlacement} />
          </section>

          <section>
            <h3>6. Producer Write Path ⭐</h3>
            <AsciiDiagram diagram={producerWritePathAscii} />
            <ul>
              <li><strong>acks=0</strong>: Fire-and-forget (fastest, high data-loss risk).</li>
              <li><strong>acks=1</strong>: Await leader confirmation (vulnerable if leader dies before replicating).</li>
              <li><strong>acks=all</strong>: Await all ISR confirmations (safest, zero data loss with <code>min.insync.replicas=2</code>).</li>
            </ul>

            <h4>Producer Partitioner Strategies</h4>
            <CodeBlock language="text" code={partitionerStrategies} />
          </section>

          <section>
            <h3>7. Consumer Read Path ⭐</h3>
            <AsciiDiagram diagram={consumerReadPathAscii} />
            <p>
              Consumers poll brokers for data and maintain offsets in the internal <code>__consumer_offsets</code> topic.
            </p>
          </section>

          <section>
            <h3>8. Consumer Group Rebalancing ⭐</h3>
            <ul>
              <li><strong>Eager Rebalance (Legacy)</strong>: Pauses all consumers in the group, revokes all partitions, and assigns them from scratch ("Stop the World" pause).</li>
              <li><strong>Cooperative Incremental (Modern)</strong>: Only revokes/assigns affected partitions. Unaffected consumers process uninterrupted.</li>
              <li><strong>Static Membership (group.instance.id)</strong>: Tells coordinator pod is in Kubernetes; brief pod restarts do not trigger rebalance.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <p>Sketch producer and consumer APIs to show you understand offsets and commit timing — that&apos;s how delivery semantics become concrete.</p>
          <section>
            <h3>Producer API Example (Java)</h3>
            <CodeBlock language="java" code={producerCode} />
          </section>

          <section>
            <h3>Consumer API Example (Java)</h3>
            <CodeBlock language="java" code={consumerCode} />
          </section>

          <section>
            <h3>Admin API Example</h3>
            <CodeBlock language="java" code={adminCode} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>Record Batch Format (On-Disk Segment Layout)</h3>
            <p>
              Producers serialize and pack records into a compact batch layout to maximize disk and network compression.
            </p>
            <AsciiDiagram diagram={recordBatchFormatAscii} />
          </section>

          <section>
            <h3>Sparse Segment Index Layout</h3>
            <CodeBlock language="text" code={`Offset      Position (file byte offset)
0           0
4096        32768        ← Entry every ~4 KB of log data
8192        65536
12288       98304

Lookup offset 10000:
1. Binary search index → nearest ≤ entry = 8192 at position 65536
2. Seek to 65536 in log, scan forward to offset 10000.`} />
          </section>

          <section>
            <h3>Consumer Offset Storage</h3>
            <CodeBlock language="text" code={`Topic: __consumer_offsets (50 partitions, compacted)
Partition key: hash(group_id) % 50

Key:   {group_id: "order-processor", topic: "orders", partition: 7}
Value: {offset: 5000150, metadata: "", commit_timestamp: 1710403200000}

Compacted: only latest offset per (group, topic, partition) is retained in database segments.`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Failure Case", "System Solution Design"]}
            rows={[
              { "Failure Case": "Broker Leader Crash", "System Solution Design": "KRaft elects a new leader from the partition's ISR list; client metadata is refreshed." },
              { "Failure Case": "Message Loss", "System Solution Design": "Enforce acks=all + min.insync.replicas=2 + replication.factor=3 for durability." },
              { "Failure Case": "Consumer Failure", "System Solution Design": "Group Coordinator triggers partition rebalancing to re-assign tasks to active consumers." },
              { "Failure Case": "AZ or Rack Failure", "System Solution Design": "Rack-aware partition replica allocation (broker.rack) distributes data copies across physical racks/AZs." },
              { "Failure Case": "Split-Brain Controllers", "System Solution Design": "KRaft consensus maintains single leader metadata log with strict epoch fencing." },
              { "Failure Case": "Duplicate Retries", "System Solution Design": "Idempotent producer validates Producer ID (PID) + Sequence Number to filter duplicates." },
              { "Failure Case": "Disk Failure", "System Solution Design": "Data replicated on 2 other brokers in different racks; replace disk and re-replicate from surviving replicas." },
              { "Failure Case": "Network Partition", "System Solution Design": "ISR set automatically shrinks: followers removed if they can't catch up within time threshold. Prevents stale writes/reads." },
              { "Failure Case": "Unclean Leader Election", "System Solution Design": "Set unclean.leader.election.enable=false to prevent out-of-sync replicas from becoming leader." },
              { "Failure Case": "Slow Consumer", "System Solution Design": "Event lag grows but does not impact producers or brokers since consumer pulls at its own pace." }
            ]}
          />

          <section>
            <h3>1. Exactly-Once Semantics (EOS) Framework ⭐</h3>
            <p>
              Kafka supports three primary delivery guarantees: At-Most-Once, At-Least-Once, and Exactly-Once (EOS).
            </p>
            <ul>
              <li><strong>At-Most-Once</strong>: <code>acks=0</code>, no producer retries, or consumer committing offset BEFORE processing. Crash results in lost messages.</li>
              <li><strong>At-Least-Once</strong>: <code>acks=all</code>, infinite producer retries, and consumer committing offset AFTER processing. Crash results in potential duplicates.</li>
              <li><strong>Exactly-Once</strong>: Combines an Idempotent Producer (sequence numbers and PID checks) with Transactional consume-transform-produce loops. Downstream consumers must configure <code>isolation.level=read_committed</code>.</li>
            </ul>
          </section>

          <section>
            <h3>2. Race Condition: Stale Leader split-brain (Fencing via Epochs) ⭐</h3>
            <p>
              If an isolated leader continues accepting writes after being replaced, divergence occurs.
              Kafka prevents this using <strong>Leader Epochs</strong>.
            </p>
            <CodeBlock language="text" code={`T=0:   B1 is leader, epoch=5. All writes include epoch=5.
T=10s: Network isolates B1. Controller elects B2 as leader, epoch=6.
T=11s: B1's network recovers. 
       - Producer attempts to send message to B1 with epoch=5.
       - B1 checks request: my epoch < current → REJECT.
       - B1 learns new epoch=6, truncates uncommitted log entries, and steps down to follower.`} />
          </section>

          <section>
            <h3>3. Race Condition: Consumer Offset Commit Gap ⭐</h3>
            <p>
              If a consumer crashes after processing but before committing offsets, it will reprocess on restart,
              violating exactly-once guarantees.
            </p>
            <p><strong>Solutions:</strong></p>
            <ul>
              <li><strong>Idempotent Consumer</strong>: Make downstream actions idempotent (e.g. UPSERT with unique constraint: <code>INSERT INTO results (id, data) VALUES ('orders-7-50', ...) ON CONFLICT DO NOTHING</code>).</li>
              <li><strong>Kafka Transactions (consume-transform-produce)</strong>: Commit offsets and write output atomically in a single transaction.</li>
            </ul>
          </section>

          <section>
            <h3>4. ISR Shrinkage & The Data Loss Window ⭐</h3>
            <p>
              ISR (In-Sync Replicas) are followers caught up with the leader within <code>replica.lag.time.max.ms</code> (default 30s).
            </p>
            <CodeBlock language="text" code={`Config: acks=all, min.insync.replicas=2, replication.factor=3

T=0:   All healthy. ISR = {B1, B2, B3}. acks=all means all 3 ACK.
T=10s: Broker3 hits GC pause, falls behind > 30 seconds.
T=10s: Controller removes B3 from ISR. ISR = {B1, B2}.
T=10s: acks=all now means acks={B1, B2} only (reduced redundancy, still safe).
T=15s: Broker1 (leader) crashes. B2 has all committed data → becomes leader.
T=15s: B3 recovers → truncates uncommitted data to High Watermark and re-fetches.

BUT if min.insync.replicas=1 (DANGEROUS CONFIG):
- ISR shrinks to {B1} (just the leader).
- acks=all effectively behaves as acks=1.
- If B1 crashes, un-replicated messages are lost forever.

Durability Recommendation:
Set: acks=all + min.insync.replicas=2 + replication.factor=3`} />
          </section>

          <section>
            <h3>5. Follower Fetch Protocol ⭐</h3>
            <p>
              Followers pull data from the partition leader using a continuous loop:
            </p>
            <CodeBlock language="text" code={followerFetch} />
          </section>

          <section>
            <h3>6. Controlled Shutdown vs Uncontrolled Shutdown</h3>
            <ul>
              <li><strong>Controlled</strong>: Admin requests shutdown. Leader moves active partition leadership off the broker BEFORE stopping. <strong>Zero downtime</strong>.</li>
              <li><strong>Uncontrolled</strong>: Broker crashes. Controller takes up to 10s to detect heartbeat timeout, causing temporary partition unavailability.</li>
            </ul>
          </section>

          <section>
            <h3>7. Broker Decommission and Partition Reassignment</h3>
            <p>
              To safely remove a broker (e.g., hardware refresh):
            </p>
            <ol>
              <li>Generate a partition replica reassignment plan via the Admin tool.</li>
              <li>Execute reassignment: New replicas fetch full logs from partition leaders in the background.</li>
              <li>Apply bandwidth throttling (<code>limit.bytes.per.second</code>) to prevent cluster network starvation during transfer.</li>
              <li>Once caught up, the new node enters the ISR set, and the decommissioned broker's replicas are removed.</li>
              <li>Safely shut down the old broker (now containing 0 active replicas).</li>
            </ol>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>1. Schema Registry & Compatibility Modes ⭐</h3>
            <p>
              Decoupling producer and consumer deployments requires strict schema validation to prevent structural breaking changes.
            </p>
            <ContentTable
              headers={["Compatibility Mode", "Evolution Rule", "Deployment Order"]}
              rows={[
                {
                  "Compatibility Mode": "BACKWARD (Default)",
                  "Evolution Rule": "New schema can read data written by old schemas. Can add optional fields, delete fields.",
                  "Deployment Order": "Upgrade Consumers first, then upgrade Producers."
                },
                {
                  "Compatibility Mode": "FORWARD",
                  "Evolution Rule": "Old schema can read data written by new schemas. Can add fields, delete optional fields.",
                  "Deployment Order": "Upgrade Producers first, then upgrade Consumers."
                },
                {
                  "Compatibility Mode": "FULL",
                  "Evolution Rule": "Schemas are fully bi-directional compatible. Can only add/delete optional fields with defaults.",
                  "Deployment Order": "Deploy independently in any order."
                }
              ]}
            />

            <h4>Serialization Format Comparison</h4>
            <CodeBlock language="text" code={schemaRegistryComparison} />

            <h4>Wire Message Binary Layout</h4>
            <AsciiDiagram diagram={wireFormat} />
          </section>

          <section>
            <h3>2. Tiered Storage (Solving Cost at Petabyte Scale)</h3>
            <p>
              Holding petabytes of historical logs on fast local NVMe SSDs is cost-prohibitive. Tiered storage separates computing and storage.
            </p>
            <ul>
              <li><strong>Hot Tier (Local Disk)</strong>: Holds last 4-24 hours for real-time consumers (reads hit page cache / SSDs).</li>
              <li><strong>Cold Tier (S3 / Object Store)</strong>: Automatically uploads closed segment files to cheap cloud storage (S3/GCS) for long-term retention. Saves ~75% storage costs.</li>
            </ul>
          </section>

          <section>
            <h3>3. Kafka Connect: CDC and Database Integrations</h3>
            <p>
              Instead of writing custom services to move data in/out of Kafka, Kafka Connect provides a robust, distributed connector runtime.
            </p>
            <AsciiDiagram diagram={connectCluster} />
            <CodeBlock language="text" code={connectClusterContent} />
          </section>

          <section>
            <h3>4. Kafka Streams vs. Apache Flink</h3>
            <p>
              For real-time transformations, aggregations, and streaming joins, choose the right processor engine.
            </p>
            <CodeBlock language="java" code={streamsCode} />
            <ul>
              <li><strong>Kafka Streams</strong>: Run as a lightweight Java library in your app. Excellent for pure Kafka-to-Kafka streaming and simple microservice transforms.</li>
              <li><strong>Apache Flink</strong>: Separate dedicated compute cluster. Required for multi-source joins, out-of-order events (watermarks), and complex event processing at scale.</li>
            </ul>
          </section>

          <section>
            <h3>5. Monitoring & Alerting</h3>
            <p>
              Keep a close eye on the health of your message broker using these alerts:
            </p>
            <ul>
              <li><strong>Critical Alerts</strong>:
                <ul>
                  <li>Under-replicated partitions &gt; 0 (Data redundancy at risk)</li>
                  <li>Offline partitions &gt; 0 (Topic partition unavailable)</li>
                  <li>ISR shrink rate &gt; threshold (Replicas falling out of sync)</li>
                  <li>Consumer lag &gt; threshold (Consumers falling behind)</li>
                </ul>
              </li>
              <li><strong>Warning Alerts</strong>:
                <ul>
                  <li>Disk usage &gt; 80% on any broker node</li>
                  <li>p99 request latency &gt; 100ms</li>
                  <li>Request handler idle ratio &lt; 30% (Broker CPU overloaded)</li>
                  <li>Unclean leader election count &gt; 0</li>
                </ul>
              </li>
            </ul>
          </section>

          <section>
            <h3>6. Performance Tuning Cheat Sheet (Staff Level)</h3>
            <CodeBlock language="text" code={tuningCheatSheet} />
          </section>

          <section>
            <h3>Interview Time Budgets (25 / 50 / 75 min)</h3>
            <p>
              <strong>25 min</strong>: log + partitions + consumer groups + at-least-once vs exactly-once.
              <strong>50 min</strong>: add ISR, min.insync.replicas, rebalance, compaction, tiered storage.
              <strong>75 min</strong>: EOS transactions, controller failover, rebalance storms, multi-region mirroring.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip KRaft/ZooKeeper migration unless staff.</p>
              <ul className="minute-cut-list">
                <li>Log + partitions + key routing (5 min)</li>
                <li>consumer groups + rebalance (5 min)</li>
                <li>at-least-once vs exactly-once (7 min)</li>
                <li>ISR + min.insync.replicas (5 min)</li>
                <li>retention/replay use case (3 min)</li>
              </ul>
            </li>
              <li>Start with the log abstraction: an append-only, partitioned commit log — producers append, consumers read at their own offset.</li>
              <li>Explain partitions: key-based routing preserves ordering per key; more partitions = higher parallelism but more consumer coordination.</li>
              <li>Cover consumer groups: each partition assigned to exactly one consumer in the group — rebalance on consumer join/leave.</li>
              <li>Compare delivery semantics: at-most-once (commit offset before process), at-least-once (default), exactly-once (idempotent producer + transactional consumer).</li>
              <li>Discuss retention and replay: brokers retain messages for days — consumers can rewind offsets to reprocess historical events.</li>
              <li>Address replication: leader-follower per partition, ISR (in-sync replicas), min.insync.replicas for durability vs availability trade-off.</li>
              <li>Common pitfall: assuming global ordering across all messages — only per-partition ordering is guaranteed; cross-partition order requires a single partition or application-level sequencing.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <p>Close with broker comparisons and partition-count trade-offs. Your interviewer may ask why not RabbitMQ for this workload.</p>
          <section>
            <h3>1. Broker Technology: Kafka vs RabbitMQ vs Pulsar</h3>
            <p>
              Choose the broker model that matches your processing pipeline:
            </p>
            <ContentTable
              headers={["Dimension", "Kafka", "RabbitMQ", "Apache Pulsar"]}
              rows={[
                { "Dimension": "Storage Model", "Kafka": "Immutable append-only log", "RabbitMQ": "Durable transient queue (delete on ACK)", "Apache Pulsar": "Tiered architecture (BookKeeper + S3)" },
                { "Dimension": "Consumer Model", "Kafka": "Pull (consumer tracks offsets)", "RabbitMQ": "Push (broker tracks delivery state)", "Apache Pulsar": "Hybrid push/pull (cursor-per-consumer)" },
                { "Dimension": "Message Replay", "Kafka": "✅ Yes (offset seek)", "RabbitMQ": "❌ No (deleted on ACK)", "Apache Pulsar": "✅ Yes (cursor reset)" },
                { "Dimension": "Multi-tenancy", "Kafka": "Weak (quotas per client)", "RabbitMQ": "Fair (virtual hosts)", "Apache Pulsar": "Strong (native namespaces + quotas)" },
                { "Dimension": "Geo-replication", "Kafka": "MirrorMaker2 (external tool)", "RabbitMQ": "Shovel/Federation plugins", "Apache Pulsar": "Built-in (native out of the box)" },
                { "Dimension": "Latency p99", "Kafka": "Low (5-15ms)", "RabbitMQ": "Very low (1-3ms)", "Apache Pulsar": "Low (5-15ms)" }
              ]}
            />
          </section>

          <section>
            <h3>2. Consumer Group Rebalancing: The Throughput Killer</h3>
            <p>
              Rebalancing triggers Stop-The-World pauses for consumer groups, creating major latency spikes.
            </p>
            <CodeBlock language="text" code={rebalanceTimeline} />
          </section>

          <section>
            <h3>3. Choosing the Right Partition Count ⭐</h3>
            <p>
              Partition count is an <strong>irreversible decision</strong> (you can increase, but never decrease partitions without breaking partition-key hash ordering).
            </p>
            <CodeBlock language="text" code={partitionFormula} />
            <ul>
              <li><strong>Too Few</strong>: Limits consumer scaling and throughput; creates single broker hotspots.</li>
              <li><strong>Too Many</strong>: Exhausts file descriptors (each segment has .log, .index, .timeindex files), delays controller elections on crash, and slows down consumer rebalances.</li>
            </ul>
          </section>

          <section>
            <h3>4. Message Ordering Guarantees: Per-Partition vs Global</h3>
            <p>
              Kafka guarantees ordering strictly within a partition.
            </p>
            <ul>
              <li><strong>Global Ordering</strong>: Configure a topic with exactly 1 partition. Ensures total order but limits consumer scale and throughput to a single worker's capacity (~100 MB/s).</li>
              <li><strong>Per-Key Ordering (Default)</strong>: Partition by entity ID (e.g., <code>user_id</code>). All events for a specific user land in the same partition and are processed in order.</li>
              <li><strong>Common Pitfalls</strong>:
                <ul>
                  <li><strong>1. Producer Retries without Idempotency</strong>:
                    <p>If the producer sends a message but the network ACK is lost, retrying will write a duplicate record. E.g., message 1 fails network ACK → producer retries → message 2 already written. Result: [msg2, msg1] written out of order. Solution: Enforce <code>enable.idempotence=true</code> where the broker uses Producer ID (PID) + sequence numbers to automatically deduplicate.</p>
                  </li>
                  <li><strong>2. Multiple Producers writing to the same partition</strong>:
                    <p>If Producer A writes an event at T=1, and Producer B writes an event at T=0 but it arrives late (at T=2) due to transit congestion, the log stores them out of chronological order. Solution: Designate a single-writer manager per partition key or implement event-timestamp recovery sorting at the consumer aggregation level.</p>
                  </li>
                  <li><strong>3. Concurrent Consumer processing (multi-threading)</strong>:
                    <p>If a single consumer thread pulls messages 1, 2, and 3, but delegates processing to a thread pool, thread 3 may finish before thread 1. This violates sequential ordering guarantees. Solution: Enforce strict single-threaded processing per partition within the consumer execution loop, or wrap downstream actions in highly idempotent databases.</p>
                  </li>
                </ul>
              </li>
            </ul>
          </section>
        </div>
      ),
    },
  ],
};
