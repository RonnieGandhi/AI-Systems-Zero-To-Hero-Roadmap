import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import {
  architectureAscii,
  producerWritePathAscii,
  consumerReadPathAscii,
  recordBatchFormatAscii
} from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, Formula, FormulaList, FlowList } from "@/content/components";

const capacityRows = [
  { "Metric": "Messages / sec (system-wide peak)", "Calculation": "Given", "Value": "1 Million" },
  { "Metric": "Avg message size", "Calculation": "Given", "Value": "2 KB" },
  { "Metric": "Throughput (write)", "Calculation": "1M x 2 KB", "Value": "2 GB/sec" },
  { "Metric": "Throughput (read)", "Calculation": "3 consumer groups x 2 GB/s", "Value": "6 GB/sec" },
  { "Metric": "Retention Period", "Calculation": "Given", "Value": "7 Days" },
  { "Metric": "Storage per day (raw)", "Calculation": "2 GB/s x 86400", "Value": "~172.8 TB" },
  { "Metric": "Storage for 7 days", "Calculation": "172.8 TB x 7", "Value": "~1.21 PB" },
  { "Metric": "Replication factor 3", "Calculation": "1.21 PB x 3", "Value": "~3.63 PB total storage" },
  { "Metric": "Brokers (12 TB usable each, storage minimum)", "Calculation": "3.63 PB / 12 TB", "Value": "~303 brokers" },
  { "Metric": "Topics count", "Calculation": "Given", "Value": "10,000" },
  { "Metric": "Partitions (total)", "Calculation": "Given", "Value": "500,000" },
  { "Metric": "Replica assignments (RF=3)", "Calculation": "500,000 x 3", "Value": "1.5 Million" },
  { "Metric": "Planning brokers for ~4K replica assignments each", "Calculation": "1.5M / 4,000", "Value": "~375 brokers" },
  { "Metric": "Average network per broker at storage minimum", "Calculation": "(2 GB/s + 4 GB/s + 6 GB/s) ÷ 303", "Value": "~39.6 MB/s" },
  { "Metric": "Average replica assignments / storage-minimum broker", "Calculation": "1.5M ÷ 303", "Value": "~4,950" },
  { "Metric": "Average replica assignments / planning broker", "Calculation": "1.5M ÷ 375", "Value": "~4,000" },
  { "Metric": "10x stress throughput", "Calculation": "10M x 2 KB", "Value": "20 GB/sec" }
];

const producerCode = `interface ProducerRecord<K = string, V = string> {
  topic: string;
  key: K;
  value: V;
  partition?: number;
  timestamp?: number;
  headers?: Record<string, string>;
}

interface RecordMetadata {
  topic: string;
  partition: number;
  offset: bigint;
  timestamp: number;
}

interface TopicPartition {
  topic: string;
  partition: number;
}

interface OffsetAndMetadata {
  offset: bigint;
  metadata?: string;
}

interface Producer {
  // Synchronous send that blocks until broker acknowledgment is confirmed
  sendSync(record: ProducerRecord): Promise<RecordMetadata>;

  // Asynchronous non-blocking send with result callback
  send(
    record: ProducerRecord,
    callback: (meta: RecordMetadata | null, err: Error | null) => void
  ): void;

  // Transactional publish supporting atomic cross-topic writes and offset commits
  beginTransaction(): Promise<void>;
  sendOffsetsToTransaction(
    offsets: Map<TopicPartition, OffsetAndMetadata>,
    consumerGroupId: string
  ): Promise<void>;
  commitTransaction(): Promise<void>;
  abortTransaction(): Promise<void>;
}`;

const consumerCode = `interface TopicPartition {
  topic: string;
  partition: number;
}

interface ConsumerRecord<K = string, V = string> {
  topic: string;
  partition: number;
  offset: bigint;
  key: K;
  value: V;
  timestamp: number;
}

interface OffsetAndTimestamp {
  offset: bigint;
  timestamp: number;
}

interface OffsetAndMetadata {
  offset: bigint;
  metadata?: string;
}

interface Consumer {
  // Subscribe to topics dynamically with automatic group partition assignment
  subscribe(topics: string[]): void;

  // Manually assign specific static partitions to bypass rebalancing
  assign(partitions: TopicPartition[]): void;

  // Fetch batches of records with a bounded wait timeout
  poll(timeoutMs: number): Promise<ConsumerRecord[]>;

  // Commit offsets synchronously after message processing succeeds
  commitSync(offsets?: Map<TopicPartition, OffsetAndMetadata>): Promise<void>;

  // Seek to an absolute offset for historical replay or error recovery
  seek(partition: TopicPartition, offset: bigint): void;

  // Look up partition offsets corresponding to a specific target timestamp
  offsetsForTimes(
    timestamps: Map<TopicPartition, number>
  ): Promise<Map<TopicPartition, OffsetAndTimestamp | null>>;
}`;

const adminCode = `interface NewTopicConfig {
  name: string;
  numPartitions: number;
  replicationFactor: number;
  configs?: {
    "retention.ms"?: string; // e.g. "604800000" for 7 days
    "min.insync.replicas"?: string; // e.g. "2"
    "compression.type"?: string; // e.g. "lz4"
  };
}

interface PartitionReassignment {
  topic: string;
  partition: number;
  replicas: number[]; // Broker IDs for target replica placement
}

interface ClusterDescription {
  clusterId: string;
  controllerId: number;
  nodes: Array<{ id: number; host: string; port: number; rack?: string }>;
}

interface AdminClient {
  // Create topics with explicit rack-aware replica configurations
  createTopics(topics: NewTopicConfig[]): Promise<void>;

  // Reassign partitions during broker decommissioning or cluster rebalancing
  alterPartitionReassignments(reassignments: PartitionReassignment[]): Promise<void>;

  // Describe broker nodes, active KRaft controller, and cluster state
  describeCluster(): Promise<ClusterDescription>;
}`;

const wireFormat = `
Confluent Avro wire format:

┌──────────┬──────────────┬─────────────────────┐
│ Magic (1)│ Schema ID    │ Avro-encoded data   │
│  0x00    │ 4 bytes      │ payload             │
└──────────┴──────────────┴─────────────────────┘

- The full schema is stored in Schema Registry
- Each record carries the schema identifier instead of the full schema
- This avoids repeating the complete schema in every message`;

const connectCluster = `
┌──────────────────────────────────────────────────────┐
│  Kafka Connect Cluster (3+ worker nodes, illustrative)│
│                                                      │
│  Worker 1: [Debezium-MySQL task 0] [S3-Sink task 0]│
│  Worker 2: [ES-Sink task 0]                         │
│  Worker 3: [ES-Sink task 1]                         │
│                                                      │
│  Connector config stored in: connect-configs topic   │
│  Connector offsets stored in: connect-offsets topic  │
│  Connector status stored in: connect-status topic    │
└──────────────────────────────────────────────────────┘
`;
const streamsCode = `interface KStream<K, V> {
  filter(predicate: (key: K, value: V) => boolean): KStream<K, V>;
  groupByKey(): KGroupedStream<K, V>;
  to(topic: string): void;
}

interface KGroupedStream<K, V> {
  windowedBy(windowSizeMs: number): TimeWindowedKStream<K, V>;
}

interface Windowed<K> {
  key: K;
  startMs: number;
  endMs: number;
}

interface TimeWindowedKStream<K, V> {
  count(): KTable<Windowed<K>, number>;
}

interface KTable<K, V> {
  toStream(): KStream<K, V>;
}

interface StreamBuilder {
  stream<K, V>(topic: string): KStream<K, V>;
}

// Processing pipeline: 5-minute windowed aggregation of high-value orders
const builder: StreamBuilder = getStreamBuilder();
builder
  .stream<string, { amount: number }>("orders")
  .filter((key, order) => order.amount > 100)
  .groupByKey()
  .windowedBy(5 * 60 * 1000)
  .count()
  .toStream()
  .to("high-value-order-counts");

// Key Benefits:
// - Embeds as a lightweight application library without requiring a separate cluster
// - Supports exactly once processing when configured with an EOS processing guarantee such as exactly_once_v2
// - Uses local RocksDB state stores backed by internal changelog topics for fault recovery`;

export const content: ProblemContent = {
  slug: "32-distributed-message-broker",
  variantOf: { slug: "31-distributed-worker-queue", baseTitle: "Design a Distributed Worker Queue (RabbitMQ / SQS)", relation: "variant", same: "Both are durable brokers that decouple producers from consumers and replicate before acknowledging, and consumers must handle redelivery idempotently.", changes: ["Messages stay in an append-only log for a retention window and are replayed by seeking offsets, not removed once acknowledged.", "Consumers pull and commit a per-group offset instead of acking each message under a lease or visibility timeout.", "Order holds only within a partition and each partition has one consumer per group, so partition count caps parallelism.", "Durability comes from ISR replication with acks=all and min.insync.replicas=2, sized for 1M messages per second and 7 days of retention."] },
  quickCard: {
    kind: "hld",
    archetype: "A Kafka-style partitioned append-only log where consumers pull at their own offsets, and ISR replication with `acks=all` sets the durability trade.",
    decisions: [
      { choice: "Append-only log instead of delete-on-ack", why: "Sequential writes and page cache reads are fast, and per-group offsets allow independent consumption and replay." },
      { choice: "Key-hashed partitions, one consumer per partition per group", why: "Order holds only within a partition, so partitions cap parallelism. Adding partitions can remap keys." },
      { choice: "`acks=all`, `min.insync.replicas=2`, replication factor 3", why: "A write needs every ISR replica and two copies minimum, trading write availability for durability." },
      { choice: "Pull-based fetch with long polling", why: "Consumers set their own pace for natural backpressure and large batches, at the cost of `fetch.max.wait.ms`." },
      { choice: "Cooperative incremental rebalancing with static membership", why: "Only affected partitions pause, unlike an eager stop of about 11 seconds. `group.instance.id` survives restarts." },
    ],
    numbers: [
      { label: "peak messages per second", value: "1 Million" },
      { label: "write throughput at 2 KB messages", value: "2 GB/sec" },
      { label: "raw storage for 7 days", value: "~1.21 PB" },
      { label: "brokers at the storage minimum", value: "~303 brokers" },
    ],
    failures: [
      { what: "ISR shrinks while `min.insync.replicas=1`", fix: "`acks=all` behaves like `acks=1` and a leader crash loses data. Use `min.insync.replicas=2` with factor 3." },
      { what: "A stale leader keeps accepting writes after a partition", fix: "Leader epochs fence it. On rejoin it learns the new epoch, truncates its uncommitted tail, and follows." },
      { what: "A consumer crashes between processing and commit", fix: "The record is reprocessed. Use idempotent sinks, or a Kafka transaction that commits offsets with the output." },
    ],
    followUps: [
      "How do you get global ordering, and what does it cost?",
      "When would you use log compaction instead of time retention?",
      "How do you cut storage cost when retaining 7 days at petabyte scale?",
    ],
  },
  category: "infrastructure",
  difficulty: "medium",
  companies: ["LinkedIn", "Confluent", "Uber", "Netflix"],
  relatedConcepts: ["17-message-queues-fundamentals", "18-kafka-architecture-and-guarantees", "07-cap-theorem-and-consistency-models", "08-replication-failover-and-leader-election", "37-backpressure-and-load-shedding"],
  seniorDepth: {
    "slug": "32-distributed-message-broker",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Kafka core concepts including append only log, partitions, offsets, consumer groups, pull vs push, replay, and log compaction. This constitutes the distributed log interview.",
      "arch50": "Add replication, leader election, producer batching, and retention vs compaction policy selection.",
      "arch75": "Staff: discuss controller failover, unclean leader election trade-offs, and when compaction beats retention."
    },
    "preamble": {
      "prompt": "Design a distributed message broker (like Apache Kafka) that stores messages in an append only log, supports multiple consumer groups reading independently, allows replay from any offset, and provides both time-based retention and log compaction for keyed topics.",
      "clarifyingQuestions": [
        {
          "question": "Pull or push consumption model?",
          "why": "Pull architecture in Kafka gives consumer-controlled pace, whereas push delivery in RabbitMQ enforces broker-controlled delivery rates."
        },
        {
          "question": "Retention policy: time-based, size-based, or compaction?",
          "why": "An event log with 7-day retention requires different storage engine semantics than a compacted changelog that only preserves the latest value per key."
        },
        {
          "question": "Ordering guarantees needed?",
          "why": "Per-partition ordering is native to the log design, whereas global ordering requires a single partition bottleneck."
        },
        {
          "question": "Expected throughput and retention period?",
          "why": "1M msg/sec x 7 days drives disk sizing and partition count."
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
        "Deep Kafka Streams / ksqlDB application design",
        "Deep ZooKeeper/KRaft controller implementation internals",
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
        "question": "Why append only log instead of queue with message deletion?",
        "answer": "In an append only architecture, messages are written sequentially to disk in immutable log segment files. Consumers track their own offsets to record their position in the log. Because messages are not deleted when consumed, multiple consumer groups can read independently at their own pace. This has several core advantages. Amortized constant time appends avoid random I/O. Consumers can replay history by resetting their offset. Multiple consumer groups can process the same log without duplicating message storage. Sequential writes can also saturate storage device bandwidth. The trade off is that retention policies are required to bound disk usage, whereas traditional queues delete items after acknowledgment. Kafka segments are commonly sized around 1 GB, and reads benefit heavily from the operating system page cache.",
        "level": "senior"
      },
      {
        "question": "How do offsets work and how does replay happen?",
        "answer": "An offset is a sequential 64-bit position assigned within a partition by the broker. Normal records advance offsets monotonically, while uncommitted log tails can be truncated during leader changes and overwritten by later records. The consumer tracks its committed offset as the next offset it should process. After successfully processing record N, a commit normally stores N + 1 as the recovery point. During fetch operations, the consumer requests messages starting at a specific offset, and the broker streams data sequentially forward. Replay occurs when a consumer group rewinds its committed offset to an earlier position, such as the earliest available record, a target timestamp, or a specific offset number. Common use cases include reprocessing data after bug fixes, bootstrapping new consumer groups with historical logs, and auditing. Downstream processing must remain idempotent during replay because reprocessing records can generate duplicate external side effects. The internal __consumer_offsets topic records group to offset mappings durably using log compaction.",
        "level": "senior"
      },
      {
        "question": "Explain consumer groups and why they enable independent consumption.",
        "answer": "A consumer group is a named pool of consumers cooperating to ingest a topic in parallel. Each partition is assigned to exactly one consumer within the group at any given time. Multiple consumer groups reading the same topic maintain completely independent offsets, allowing Group A to be at offset 5000 while Group B processes at offset 3200. This enables a single event stream to feed analytics, search indexing, and audit pipelines simultaneously with independent processing state. Scaling is achieved by adding consumers up to the partition count, with group rebalances triggered automatically when members join or leave. The consumer group identifier serves as the isolation boundary for offset tracking and processing state.",
        "level": "senior"
      },
      {
        "question": "Pull vs push: why does Kafka use a pull model?",
        "answer": "In a pull model, consumers initiate fetch requests and control their own ingestion rate. When a consumer slows down, it simply polls less frequently, creating natural backpressure without requiring complex flow control coordination on the broker. Pulling also maximizes batching efficiency because consumers request up to fetch.min.bytes in a single network round trip. The trade off is that fetch.max.wait.ms adds an intentional wait when the broker does not yet have enough data to satisfy fetch.min.bytes. Its default value is 500 milliseconds, although latency sensitive consumers can configure a lower value. Conversely, push architectures can reduce idle polling but require the broker to track consumer capacity and apply flow control during load spikes. Kafka uses long polling to balance these concerns.",
        "level": "senior"
      },
      {
        "question": "What is log compaction and when do you use it?",
        "answer": "Log compaction eventually retains the most recent value for each key within a partition, using tombstone records with null values to signal deletions. A background log-cleaner thread periodically scans dirty log segments and rewrites them into clean segments, preserving only the latest state per key. Compaction is ideal for configuration changelogs, change data capture streams, and user profile state caches where historic point-in-time intermediate states are obsolete. Conversely, it must not be used for append only event streams like clickstreams or financial ledgers where every historical event is significant. Operators configure cleanup.policy=compact, optionally combined as compact,delete to enforce both key deduplication and maximum time-based retention via retention.ms, while min.compaction.lag.ms delays compaction of recently appended records.",
        "level": "staff"
      },
      {
        "question": "How does replication work in the broker?",
        "answer": "Every partition maintains one leader replica and N minus one followers, with a replication factor of 3 being common for production. Producers direct writes to the partition leader, while followers pull log entries asynchronously over internal replication connections. The In-Sync Replicas set contains replicas that remain sufficiently caught up according to the broker's replication policy. With acks=all, the leader acknowledges a record only after every current ISR replica has appended it. If the leader fails, the controller elects a replacement from ISR, or from Eligible Leader Replicas when ELR is enabled and applicable. Setting unclean.leader.election.enable=false prevents a replica outside the safe leader eligibility set from being elected merely because all ISR replicas are unavailable. With min.insync.replicas=2 and RF=3, the cluster can continue to accept writes after one replica falls out of ISR, but it rejects new acks=all writes once the ISR falls below the configured minimum.",
        "level": "staff"
      },
      {
        "question": "How do you choose partition count?",
        "answer": "Higher partition counts unlock greater parallel throughput across producers and consumers, but they also increase metadata overhead, leader movement, file descriptor usage, and rebalance work. A common planning heuristic is to provision enough partitions to cover both throughput and the maximum consumer count in each group, while keeping partitions per broker within a tested operating range. Key based routing normally keeps a key on one partition as long as the partition mapping remains stable. However, skewed keys can create hot partitions, and increasing the partition count with hash based routing can remap future records for existing keys. Partition counts can be increased but cannot be decreased in place, so systems should provision reasonable headroom or use a stable custom partitioning strategy when long lived key ordering matters.",
        "level": "senior"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Single broker, basic log",
        "description": "Single Kafka broker, topics with 3 partitions. Time-based retention (7 days). Single consumer group. No replication (dev/staging only).",
        "components": [
          "Single broker",
          "Append-only log segments",
          "Offset tracking",
          "Time retention",
          "Consumer groups"
        ],
        "trigger": "Production requires durability because broker failure causes unrecoverable data loss."
      },
      {
        "phase": "Phase 2: Cluster with replication",
        "description": "3+ broker cluster, RF=3, min.insync.replicas=2. Multiple consumer groups. Compacted topics for config/CDC. Schema registry for Avro/Protobuf evolution.",
        "components": [
          "3-broker cluster",
          "RF=3 replication",
          "ISR",
          "Log compaction",
          "Schema registry"
        ],
        "trigger": "Throughput exceeding 1M messages per second saturates a single broker, requiring partition scale-out and cross-zone replication."
      },
      {
        "phase": "Phase 3: Hyperscale multi region",
        "description": "100+ broker cluster, 10K+ partitions. Tiered storage (hot SSD + cold S3). MirrorMaker 2 for cross-region replication. KRaft mode (no ZooKeeper). Proactive rebalancing (Cruise Control).",
        "components": [
          "100+ brokers",
          "Tiered storage",
          "MirrorMaker 2",
          "KRaft",
          "Cruise Control"
        ],
        "trigger": "Storage costs dominate when retaining 7 days of logs at 1M messages per second, requiring tiered storage offload."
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
          "metric": "Broker fetch service latency",
          "target": "< 50ms p99 excluding intentional long poll wait",
          "rationale": "Measures broker processing, network transfer, and log read time without treating intentional fetch waiting as a broker fault"
        }
      ],
      "incidents": [
        {
          "scenario": "Broker disk full halts write acceptance",
          "detection": "Log directory disk usage exceeds 95 percent, and produce requests fail with KafkaStorageException.",
          "mitigation": "Temporarily reduce retention.ms, attach additional storage volumes, enable tiered storage offloading, delete unused topics, and configure alerting at an 80 percent disk threshold."
        },
        {
          "scenario": "Hot partition where a single partition absorbs disproportionate traffic",
          "detection": "Per-partition byte rate metrics spike, and the partition leader CPU utilization reaches 100 percent.",
          "mitigation": "Correct an accidentally skewed partition key or shard an intentionally hot key across multiple routing keys when strict single key ordering is not required. Add partitions for broader workload capacity, but do not assume partition expansion alone will split one hot key because hash based routing still maps a given key to one partition. Move the hot leader when appropriate."
        },
        {
          "scenario": "Consumer group stalls with non-advancing offsets",
          "detection": "Consumer lag metrics remain flat at elevated values, and no rebalance events occur.",
          "mitigation": "Verify processing duration against max.poll.interval.ms, restart the stalled consumer instance, route poison-pill records to a dead-letter queue, and verify broker responsiveness for commit requests."
        }
      ],
      "costDrivers": [
        "Disk storage: throughput multiplied by message size and retention window is the dominant factor, requiring approximately 1.2 PB for 1M messages per second with 2 KB payloads over 7 days.",
        "Cross-AZ replication bandwidth: twice the write ingress traffic travels from the leader to follower replicas.",
        "Broker compute: modest compared to storage costs because broker operations are network and disk I/O bound."
      ],
      "multiRegion": "MirrorMaker 2 facilitates active-passive cross-region replication. The primary region serves all producer and consumer workloads, while the disaster recovery region maintains asynchronous replica topics. During failover, producers and consumers are redirected to the recovery cluster. Active-active topologies are possible but require application-level conflict resolution for compacted topics. Offset mapping is not natively synchronized across regions, so consumers must translate checkpointed offsets or rely on timestamp-based seeking upon failover."
    }
  },
  title: "Design a Distributed Message Broker (Kafka-style)",
  order: 32,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Start by framing this as a durable append only log, not a task queue such as the{" "}
            <Link prefetch={false} href="/system-design/problems/31-distributed-worker-queue" className="content-internal-link">
              Distributed Worker Queue
            </Link>
            . Confirm publish and subscribe capabilities with partitions, consumer groups, offset tracking, replay, delivery semantics, and the retention window with your interviewer.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: delivery semantics (at-most, at-least, or exactly once) and when you commit offsets are the first deep probes.</p>
          </div>
          <ul>
            <li><strong>Publish</strong>: Producers publish messages to named topics.</li>
            <li><strong>Subscribe</strong>: Consumers subscribe to topics and receive messages in strict partition-level order.</li>
            <li><strong>Persistence</strong>: Messages durably stored on disk for a configurable retention period (time or size-based).</li>
            <li><strong>Consumer Groups</strong>: Multiple consumers in a group share processing load, with each partition assigned to exactly one group member.</li>
            <li><strong>Ordering</strong>: Messages within a partition are strictly ordered (FIFO) via monotonically increasing offsets.</li>
            <li><strong>Delivery Semantics</strong>: Support at most once and at least once delivery, plus exactly once processing for supported Kafka transactional pipelines.</li>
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
          <p>Your interviewer will push on throughput, durability with acks=all and ISR replication, and failover behavior during broker failure. Sampling and backpressure matter less here than on distributed tracing, so focus on the trade-offs between zero message loss and availability.</p>
          <ul>
            <li><strong>High Throughput</strong>: 1M messages/sec system-wide peak across the broker cluster, with multiple GB/sec of aggregate throughput.</li>
            <li><strong>Low Latency</strong>: Target producer acknowledgement latency below 10 ms p99 and low broker fetch latency. End-to-end latency also depends on consumer processing and the configured fetch wait.</li>
            <li><strong>Durability</strong>: Protect acknowledged messages against the stated single broker failure model using <code>acks=all</code>, <code>min.insync.replicas=2</code>, and <code>replication.factor=3</code>. Catastrophic loss of all replicas is outside this assumption.</li>
            <li><strong>Horizontal Scalability</strong>: Add brokers and rebalance partitions to increase storage and throughput when partition distribution is sufficiently even. Capacity grows with additional balanced partitions, but not every workload scales linearly because hot keys, uneven leadership, network limits, and reassignment overhead can become limiting factors.</li>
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
          <p>Partition count and retention drive storage, so calculate these numbers before committing to broker sizing. Peak write bandwidth and days of retention determine how many brokers and how much disk are required.</p>
          <CapacityTable rows={capacityRows} />
          <section>
            <h3>Cluster Network and Storage Notes</h3>
            <FlowList ordered={false} items={[
              { title: "Producer network", children: "2 GB/s ingress across cluster." },
              { title: "Replication network", children: "2 GB/s x 2 (RF=3 means 2 follower copies) = 4 GB/s intra-cluster." },
              { title: "Consumer network", children: "6 GB/s egress for 3 full-stream consumer groups." },
              { title: "Total cluster I/O", children: "~12 GB/s (~96 Gb/s aggregate). Size broker links and network fabric for peak traffic, using 25GbE or 100GbE NICs as standard starting points." }
            ]} />

            <h4>Per broker at storage-minimum sizing (~303 brokers)</h4>
            <ContentTable
              headers={["Load", "Per Broker"]}
              rows={[
                { Load: "Write", "Per Broker": "~6.6 MB/s per broker" },
                { Load: "Replicate", "Per Broker": "~13.2 MB/s" },
                { Load: "Serve reads", "Per Broker": "~19.8 MB/s" },
                { Load: "Disk", "Per Broker": "Sequential writes at ~200 MB/s per SSD, providing comfortable headroom" }
              ]}
            />
            <p>Capacity uses uncompressed payload size. Actual network and disk usage can be lower after compression, while production disk planning should also reserve space for indexes, metadata, recovery headroom, and operational slack.</p>

            <h4>Planning note</h4>
            <p>~375 brokers brings average replica assignments to ~4,000 per broker and leaves storage headroom above the theoretical ~303-broker minimum.</p>

            <h4>10x stress case</h4>
            <ContentTable
              headers={["Load", "Stress Value"]}
              rows={[
                { Load: "Write ingress", "Stress Value": "20 GB/s" },
                { Load: "Replication traffic", "Stress Value": "40 GB/s" },
                { Load: "Consumer egress", "Stress Value": "60 GB/s" },
                { Load: "Total cluster I/O", "Stress Value": "~120 GB/s" }
              ]}
            />
            <p>If sustained for the full 7-day retention window, this requires ~12.1 PB raw storage and ~36.3 PB at RF=3. The baseline ~303-broker cluster would therefore need roughly 10x storage capacity.</p>
            <p>Sustaining the full stress case at the same per-broker load would require roughly 3030 brokers.</p>
          </section>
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
            Walk the diagram as a log pipeline where producers append to partition leaders, followers replicate via ISR, and consumers pull at their own offset. We omit an edge gateway layer because producers talk directly to brokers once they receive metadata from KRaft.
          </p>
          <p>
            Unlike a{" "}
            <Link prefetch={false} href="/system-design/problems/31-distributed-worker-queue" className="content-internal-link">
              Distributed Worker Queue
            </Link>
            , messages are retained durably for days and can be replayed by resetting consumer offsets. Partition count sets the maximum parallelism per consumer group. The combination of acks=all and min.insync.replicas trades write availability for durability when brokers fail.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: when asked about exactly once processing, describe the combination of an idempotent producer and transactional consume-process-produce loops, and distinguish Kafka to Kafka processing from external side effects.</p>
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
          <section>
            <h3>1. Topics and Partitions ⭐</h3>
            <p>
              Next we examine the architecture partition by partition. Start with how topics split for parallelism, then cover the append only storage engine, which forms Kafka&apos;s core interview story. Partitions serve as the fundamental unit of ordering, parallelism, and horizontal scale-out. Explain partition keys before diving into low-level storage mechanics. Topics are divided into partitions so that different partitions are spread across different brokers.
            </p>
            <p>Topic: <code>user-events</code> (3 partitions)</p>
            <ContentTable
              headers={["Partition", "Messages", "Offsets"]}
              rows={[
                { Partition: "Partition 0", Messages: "[msg0, msg1, msg2, msg3, ...]", Offsets: "0, 1, 2, 3" },
                { Partition: "Partition 1", Messages: "[msg0, msg1, msg2, ...]", Offsets: "0, 1, 2" },
                { Partition: "Partition 2", Messages: "[msg0, msg1, ...]", Offsets: "0, 1" }
              ]}
            />
            <p><strong>Key insight:</strong> ordering is ONLY within a partition, NOT across partitions.</p>
            <ul>
              <li>All events for <code>user_id=123</code> go to the same partition, so they are ordered.</li>
              <li>Events across <code>user_id=123</code> and <code>user_id=456</code> have NO ordering guarantee.</li>
            </ul>
          </section>

          <section>
            <h3>2. Broker Storage Engine: Why Append-Only is Fast ⭐</h3>
            <p>
              The storage engine explains how Kafka reaches high throughput through sequential writes, batching, page cache reads, and zero copy transfer. Kafka stores each partition as an append only sequence of segment files. The following JVM and disk values are illustrative sizing assumptions, not universal broker defaults.
            </p>
            <ul>
              <li><strong>Sequential I/O</strong>: Sequential writes (600 MB/s on SSD) are 10-100x faster than random I/O.</li>
              <li><strong>OS Page Cache</strong>: The JVM heap is kept small (~6 GB). The rest of RAM acts as the OS Page Cache. Read paths hit memory instead of disk.</li>
              <li><strong>Zero Copy</strong>: Transfers file data through the kernel to the network path with fewer user space copies, reducing CPU overhead for reads.</li>
              <li><strong>Batched I/O</strong>: Groups multiple messages to amortize per request and storage scheduling overhead. Kafka does not require an fsync for every batch.</li>
            </ul>
            <CodeBlock language="text" code={`/data/user-events-0/
  00000000000000000000.log      (segment 1: offsets 0 – 999,999)
  00000000000000000000.index    (sparse index: maps offset → byte position)
  00000000000000000000.timeindex
  00000000000001000000.log      (segment 2: offsets 1,000,000 – 1,999,999)
  00000000000001000000.index
  leader-epoch-checkpoint        (tracks leader changes for truncation)`} />

            <h4>Message Lookup by Offset Walkthrough</h4>
            <p>Consumer requests offset 1,500,042:</p>
            <FlowList items={[
              { title: "Find the segment", children: "Binary search segment files by base offset to find the segment starting at 1,000,000." },
              { title: "Search the index", children: "Open 00000000000001000000.index and binary search for ≤ 1,500,042. The index entry for offset 1,500,000 gives file position 483,200." },
              { title: "Position the read", children: "Seek to position 483,200 in .log file." },
              { title: "Scan to the record", children: "Scan forward 42 messages to find offset 1,500,042." }
            ]} />
            <p>The index lookup, positioned log read, and short scan typically take &lt; 1ms in total from page cache.</p>
          </section>

          <section>
            <h3>3. ZooKeeper vs KRaft (Metadata Management) ⭐</h3>
            <p>
              Kafka 4.0 and later use KRaft rather than ZooKeeper. The older ZooKeeper model remains relevant when explaining migrations from pre 4.0 clusters.
            </p>
            <h4>ZooKeeper (legacy for pre Kafka 4.0 deployments)</h4>
            <ul>
              <li><strong>Stores</strong>: broker registry, topic configs, partition to leader mapping, ACLs.</li>
              <li>Provides the older metadata coordination and controller model.</li>
              <li>Adds a separate operational dependency for the Kafka cluster.</li>
            </ul>

            <h4>KRaft (Kafka Raft, required in Kafka 4.0+)</h4>
            <ul>
              <li>Kafka&apos;s own Raft based consensus layer for cluster metadata.</li>
              <li>Metadata is maintained in the internal <code>__cluster_metadata</code> log.</li>
              <li><strong>Controller quorum</strong>: typically 3 or 5 controller nodes. Use dedicated controller roles in critical production deployments, reserving combined broker and controller mode for development or small noncritical environments.
                <ul>
                  <li>The active controller is the Raft leader and handles metadata changes.</li>
                  <li>Standby controllers are Raft followers and take over on failure.</li>
                </ul>
              </li>
            </ul>

            <h4>Benefits over ZooKeeper</h4>
            <ol>
              <li>No external dependency means simpler operations.</li>
              <li>Metadata is replicated through Kafka&apos;s own quorum mechanism.</li>
              <li>Designed for large partition counts without a separate ZooKeeper ensemble.</li>
              <li>Log-based metadata supports snapshots and replay.</li>
            </ol>
          </section>

          <section>
            <h3>4. Replication Consensus (In-Sync Replicas) ⭐</h3>
            <p>
              Replication provides high availability and protects acknowledged records under the configured replication and failure assumptions.
            </p>
            <ul>
              <li><strong>Leader</strong>: Serves all producer writes and consumer reads.</li>
              <li><strong>Followers</strong>: Continuously pull (fetch) from the leader to replicate logs.</li>
              <li><strong>ISR (In-Sync Replicas)</strong>: Followers that remain sufficiently caught up within <code>replica.lag.time.max.ms</code> (default 30s).</li>
              <li><strong>High Watermark (HW)</strong>: The replication watermark up to which data is committed for normal consumption. With <code>read_committed</code>, the Last Stable Offset can be lower when open transactions exist.</li>
              <li><strong>Eligible Leader Replicas (Kafka 4.0+)</strong>: When ELR is enabled, Kafka can track replicas outside ISR that are still safe to become leader without data loss. When applicable, these replicas can participate in safe leader failover alongside ISR members.</li>
            </ul>

            <h4>ISR Commit Offset Example</h4>
            <p>Partition 0 (Topic: <code>order-events</code>)</p>
            <ContentTable
              headers={["Replica", "Broker and Rack", "LEO", "Role"]}
              rows={[
                { Replica: "Leader", "Broker and Rack": "Broker 1 (Rack A)", LEO: "5,000,151", Role: "Serves all clients" },
                { Replica: "Follower", "Broker and Rack": "Broker 4 (Rack B)", LEO: "5,000,149", Role: "In ISR" },
                { Replica: "Follower", "Broker and Rack": "Broker 7 (Rack C)", LEO: "5,000,151", Role: "In ISR" }
              ]}
            />
            <FormulaList items={[
              { label: "In-sync set", formula: String.raw`\mathrm{ISR} = \{\mathrm{Broker\ 1}, \mathrm{Broker\ 4}, \mathrm{Broker\ 7}\}` },
              { label: "Committed watermark", formula: String.raw`\mathrm{HW} = \min(\mathrm{ISR\ LEOs}) = 5{,}000{,}149` }
            ]} />
            <ul>
              <li>Record offsets below 5,000,149 are committed and visible through offset 5,000,148.</li>
              <li>Offset 5,000,149 and later are not yet committed by the replication watermark.</li>
            </ul>
            <p><strong>Note:</strong> With <code>read_committed</code> consumers, the Last Stable Offset (LSO) can be lower than HW when open transactions exist.</p>
          </section>

          <section>
            <h3>5. Rack-Aware Replication ⭐</h3>
            <p>
              Rack-aware replica allocation protects against datacenter and rack-level network or power failures.
            </p>
            <ContentTable
              headers={["Rack Configuration", "Brokers"]}
              rows={[
                { "Rack Configuration": "broker.rack=us-east-1a", Brokers: "Broker 1, 4" },
                { "Rack Configuration": "broker.rack=us-east-1b", Brokers: "Broker 2, 5" },
                { "Rack Configuration": "broker.rack=us-east-1c", Brokers: "Broker 3, 6" }
              ]}
            />
            <p>Partition 0 replicas placed on Broker 1 (1a), Broker 2 (1b), and Broker 3 (1c) survive any single AZ failure.</p>
            <p>Without rack-awareness, replicas might all land on the same rack. A rack failure can then make all replicas unavailable and may cause data loss if no other recovery copy exists.</p>
          </section>

          <section>
            <h3>6. Producer Write Path ⭐</h3>
            <AsciiDiagram diagram={producerWritePathAscii} />
            <ul>
              <li><strong>acks=0</strong>: Fire-and-forget (fastest, high data-loss risk).</li>
              <li><strong>acks=1</strong>: Await leader confirmation (vulnerable if leader dies before replicating).</li>
              <li><strong>acks=all</strong>: Await acknowledgements from every replica currently in ISR. With <code>min.insync.replicas=2</code> and RF=3, this protects acknowledged records against the stated single broker failure model.</li>
            </ul>

            <h4>Producer Partitioner Strategies</h4>
            <FlowList ordered={false} items={[
              {
                title: "Key-based routing when a key is present",
                children: <>Conceptually, <code>hash(key)</code> selects a partition. ✅ While the partition mapping is stable, the same key goes to the same partition, preserving per-key ordering. ❌ A hot key creates a hot partition (e.g. viral user&apos;s writes saturate one partition). ⚠️ Increasing partition count can remap future records for an existing key.</>
              },
              {
                title: "Round-robin",
                children: "Distribute events evenly across partitions when entity ordering is unnecessary. ✅ Even load distribution. ❌ No ordering guarantees for any entity."
              },
              {
                title: "Sticky partitioning for records without keys",
                children: "Batch to one partition until the batch is ready to send. ✅ Maximizing batch size gives better compression and fewer network requests. ❌ No entity-based ordering guarantee when records have no key."
              },
              {
                title: "Custom partitioner",
                children: "Application-specific routing logic. Example: route by tenant_id to dedicated isolated partitions to enforce SLA bounds."
              }
            ]} />
          </section>

          <section>
            <h3>7. Consumer Read Path ⭐</h3>
            <AsciiDiagram diagram={consumerReadPathAscii} />
            <p>
              Consumers poll brokers for data and maintain committed offsets in the internal <code>__consumer_offsets</code> topic. The committed offset records the recovery point, not proof that an external side effect was performed exactly once.
            </p>
          </section>

          <section>
            <h3>8. Consumer Group Rebalancing ⭐</h3>
            <ul>
              <li><strong>Eager Rebalance (Legacy)</strong>: Pauses the group, revokes all partitions, and assigns them from scratch.</li>
              <li><strong>Cooperative Incremental (Classic Protocol)</strong>: Revokes and reassigns affected partitions in stages so unaffected consumers can continue processing.</li>
              <li><strong>Kafka 4.x Consumer Protocol</strong>: When <code>group.protocol=consumer</code> is enabled, assignment is coordinated by the broker and the rebalance protocol is incrementally designed without a global synchronization barrier. The consumer must opt in, while the server supports the protocol.</li>
              <li><strong>Static Membership (group.instance.id)</strong>: Identifies a stable consumer instance so a brief restart within the configured session timeout can avoid unnecessary reassignment when using the classic protocol.</li>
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
          <p>Sketch producer and consumer API contracts to show you understand offsets and commit timing, which makes delivery semantics concrete.</p>
          <section>
            <h3>Producer API Interface</h3>
            <CodeBlock language="typescript" code={producerCode} />
          </section>

          <section>
            <h3>Consumer API Interface</h3>
            <CodeBlock language="typescript" code={consumerCode} />
          </section>

          <section>
            <h3>Admin API Interface</h3>
            <CodeBlock language="typescript" code={adminCode} />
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
            <ContentTable
              headers={["Offset", "Position (file byte offset)", "Index Note"]}
              rows={[
                { Offset: "0", "Position (file byte offset)": "0", "Index Note": "" },
                { Offset: "4096", "Position (file byte offset)": "32768", "Index Note": "Entry every ~4 KB of log data" },
                { Offset: "8192", "Position (file byte offset)": "65536", "Index Note": "" },
                { Offset: "12288", "Position (file byte offset)": "98304", "Index Note": "" }
              ]}
            />
            <p><strong>Lookup offset 10000:</strong></p>
            <FlowList items={[
              { title: "Search the index", children: "Binary search the index to find the nearest ≤ entry, which is 8192 at position 65536." },
              { title: "Read the log", children: "Seek to 65536 in log, scan forward to offset 10000." }
            ]} />
          </section>

          <section>
            <h3>Consumer Offset Storage</h3>
            <CodeBlock language="yaml" code={`Topic: __consumer_offsets (50 partitions, compacted)
Partition key: hash(group_id) % 50

Key:   {group_id: "order-processor", topic: "orders", partition: 7}
Value: {offset: 5000150, metadata: "", commit_timestamp: 1710403200000}

Compacted: compaction eventually retains the latest offset record for each (group, topic, partition) key in the log.`} />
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
              { "Failure Case": "Broker Leader Crash", "System Solution Design": "KRaft selects a safe replacement leader from eligible replicas, normally the ISR and, when ELR is enabled in Kafka 4.0+ where applicable, Eligible Leader Replicas. Clients refresh metadata automatically." },
              { "Failure Case": "Message Loss", "System Solution Design": "Enforce acks=all + min.insync.replicas=2 + replication.factor=3 for durability." },
              { "Failure Case": "Consumer Failure", "System Solution Design": "Group Coordinator triggers partition rebalancing to re-assign tasks to active consumers." },
              { "Failure Case": "AZ or Rack Failure", "System Solution Design": "Rack-aware partition replica allocation (broker.rack) distributes data copies across physical racks/AZs." },
              { "Failure Case": "Split-Brain Controllers", "System Solution Design": "KRaft consensus maintains a single active metadata leader, and epochs fence stale controller or broker generations." },
              { "Failure Case": "Duplicate Retries", "System Solution Design": "Idempotent producer validates Producer ID (PID) + Sequence Number to filter duplicates." },
              { "Failure Case": "Disk Failure", "System Solution Design": "With RF=3 and rack aware placement, data has two other replicas on distinct racks or AZs. Operators replace the failed disk, and the broker rebuilds missing segments from surviving replicas." },
              { "Failure Case": "Network Partition", "System Solution Design": "Replicas that fall behind leave the ISR, while leader epochs fence stale leaders. With min.insync.replicas enforced, the cluster stops acknowledging new writes when the ISR falls below the safety threshold, while committed records remain readable when a healthy leader is available." },
              { "Failure Case": "Unclean Leader Election", "System Solution Design": "Set unclean.leader.election.enable=false to prevent out-of-sync replicas from becoming leader." },
              { "Failure Case": "Slow Consumer", "System Solution Design": "Event lag grows without directly blocking producers, but sustained lag can increase retention pressure and disk usage if consumers remain behind." }
            ]}
          />

          <section>
            <h3>1. Exactly-Once Semantics (EOS) Framework ⭐</h3>
            <p>
              Kafka separates producer durability from consumer processing semantics. At most once and at least once describe common consume and commit patterns, while exactly once applies to supported Kafka processing topologies that use transactions and read committed consumption.
            </p>
            <ul>
              <li><strong>At Most Once</strong>: Commit the consumer offset BEFORE processing. A crash after the commit can lose the record because it will not be replayed. Producer publish durability is a separate concern.</li>
              <li><strong>At Least Once</strong>: Process the record BEFORE committing its offset. A crash after processing but before the commit can cause the record to be processed again, so downstream effects must be idempotent. Producer acknowledgement settings are a separate publishing durability concern, and producers should normally use <code>acks=all</code> for important data.</li>
              <li><strong>Exactly-Once</strong>: For Kafka to Kafka processing, combine an idempotent producer with a transaction that atomically publishes output records and commits consumed offsets. Consumers that should ignore aborted transactional records use <code>isolation.level=read_committed</code>. External side effects still require an idempotent or transactionally integrated destination.</li>
            </ul>
          </section>

          <section>
            <h3>2. Race Condition: Stale Leader split-brain (Fencing via Epochs) ⭐</h3>
            <p>
              If an isolated leader continues accepting writes after being replaced, divergence occurs.
              Kafka prevents this using <strong>Leader Epochs</strong>.
            </p>
            <FlowList items={[
              { title: "T=0: Original leader", children: "B1 is leader, leader_epoch=5." },
              { title: "T=10s: Failover", children: "Network isolates B1. Controller elects B2 as leader, leader_epoch=6." },
              { title: "T=11s: Recovery and fencing", children: <>B1&apos;s network recovers. Client metadata may still refer to the old leader epoch. Requests sent using stale leader metadata are rejected or fenced as applicable, and clients refresh metadata. B1 learns epoch=6, truncates any uncommitted tail that is no longer valid, and remains a follower.</> }
            ]} />
          </section>

          <section>
            <h3>3. Race Condition: Consumer Offset Commit Gap ⭐</h3>
            <p>
              If a consumer crashes after processing but before committing its offset, it can process the same record again after restart. Offset commits alone therefore do not provide exactly once side effects. An idempotent sink or Kafka transaction is required when the application needs stronger guarantees.
            </p>
            <p><strong>Solutions:</strong></p>
            <ul>
              <li><strong>Idempotent Consumer</strong>: Make downstream actions idempotent, such as using an UPSERT with a unique key constraint (e.g. <code>INSERT INTO results (id, data) VALUES (&apos;orders-7-50&apos;, ...) ON CONFLICT DO NOTHING</code>).</li>
              <li><strong>Kafka Transactions (consume-transform-produce)</strong>: Commit offsets and write output atomically in a single transaction.</li>
            </ul>
          </section>

          <section>
            <h3>4. ISR Shrinkage & The Data Loss Window ⭐</h3>
            <p>
              ISR (In-Sync Replicas) are followers caught up with the leader within <code>replica.lag.time.max.ms</code> (default 30s).
            </p>
            <p><strong>Config:</strong> <code>acks=all</code>, <code>min.insync.replicas=2</code>, <code>replication.factor=3</code></p>
            <FlowList items={[
              { title: "T=0: All healthy", children: "ISR = {B1, B2, B3}. acks=all means all 3 ACK." },
              { title: "T=10s: Follower falls behind", children: "Broker3 hits GC pause, falls behind > 30 seconds." },
              { title: "T=10s: ISR shrinks", children: "Controller removes B3 from ISR. ISR = {B1, B2}." },
              { title: "T=10s: Acknowledgement set shrinks", children: "acks=all now means acks={B1, B2} only (reduced redundancy, still safe)." },
              { title: "T=15s: Leader fails over", children: "Broker1 (leader) crashes. B2 has all committed data, so it becomes leader." },
              { title: "T=15s: Follower recovers", children: "After B3 recovers, it truncates uncommitted data to the High Watermark and re-fetches." }
            ]} />
            <p><strong>BUT if <code>min.insync.replicas=1</code> (DANGEROUS CONFIG):</strong></p>
            <ul>
              <li>ISR shrinks to {"{B1}"} (just the leader).</li>
              <li><code>acks=all</code> effectively behaves as <code>acks=1</code>.</li>
              <li>If B1 crashes, un-replicated messages are lost forever.</li>
            </ul>
            <p><strong>Durability Recommendation:</strong> Set <code>acks=all</code> + <code>min.insync.replicas=2</code> + <code>replication.factor=3</code>.</p>
          </section>

          <section>
            <h3>5. Follower Fetch Protocol ⭐</h3>
            <p>
              Followers pull data from the partition leader using a continuous loop:
            </p>
            <CodeBlock language="java" code={`while (true) {
  FetchRequest to leader: {partition: 0, fetch_offset: 5000148, max_bytes: 1MB}
  Leader responds: {messages from offset 5000148..5000200, leader_epoch: 5, HW: 5000145}
  Follower appends messages to local log
  Follower advances its local High Watermark toward the leader watermark after replication
  Repeat continuously to minimize replication lag
}`} />
            <h4>Why Pull over Push?</h4>
            <ol>
              <li>The follower controls its pace, providing natural backpressure.</li>
              <li>Simpler: leader does not track per-follower push state.</li>
              <li>If a follower crashes, it stops fetching while the leader continues serving.</li>
              <li>When a follower recovers, it resumes from its last offset and catches up.</li>
            </ol>
            <p><strong>Specs:</strong> same data-center replication is commonly low latency, but actual lag depends on hardware, load, network, and broker configuration.</p>
          </section>

          <section>
            <h3>6. Controlled Shutdown vs Uncontrolled Shutdown</h3>
            <ul>
              <li><strong>Controlled</strong>: Admin requests shutdown. Leadership is moved off the broker before it stops, which can avoid client visible interruption when healthy replicas are available.</li>
              <li><strong>Uncontrolled</strong>: Broker crashes. The cluster detects the failure and elects a new leader, which can cause temporary partition unavailability during detection and election.</li>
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
              <li>Once caught up, the new node enters the ISR set, and the decommissioned broker&apos;s replicas are removed.</li>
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
                  "Evolution Rule": "New schema can read data written by old schemas. Add optional fields with defaults or remove fields that the new reader no longer needs.",
                  "Deployment Order": "Upgrade Consumers first, then upgrade Producers."
                },
                {
                  "Compatibility Mode": "FORWARD",
                  "Evolution Rule": "Old schema can read data written by new schemas. Add fields only when older readers can safely ignore them, and remove fields only when compatibility permits it.",
                  "Deployment Order": "Upgrade Producers first, then upgrade Consumers."
                },
                {
                  "Compatibility Mode": "FULL",
                  "Evolution Rule": "Schemas remain compatible in both directions. Changes should use optional fields with defaults or other evolution patterns supported by the registry.",
                  "Deployment Order": "Deploy independently after compatibility validation."
                }
              ]}
            />

            <h4>Serialization Format Comparison</h4>
            <p>Avro vs Protobuf vs JSON Schema:</p>
            <ContentTable
              headers={["Format", "Characteristics"]}
              rows={[
                { Format: "Avro", Characteristics: "Compact binary, schema evolution support, and widely used in Kafka ecosystems." },
                { Format: "Protobuf", Characteristics: "Compact binary, strong typing, and common in gRPC microservices ecosystems." },
                { Format: "JSON Schema", Characteristics: "Human-readable, larger payload footprint, and easy to inspect during debugging." }
              ]}
            />
            <p><strong>Recommendation:</strong> Use Avro for general Kafka environments due to Confluent&apos;s extensive native tooling, or Protobuf if already using a gRPC microservices ecosystem.</p>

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
              <li><strong>Cold Tier (S3 / Object Store)</strong>: Moves closed segment data to a configured remote storage implementation such as S3 or GCS for long-term retention. Kafka provides the tiered storage framework, while the remote storage implementation must be configured separately. This can reduce local storage costs substantially. Current Kafka tiered storage does not support compacted topics, so use it with eligible retained event topics rather than compacted changelog topics.</li>
            </ul>
          </section>

          <section>
            <h3>3. Kafka Connect: CDC and Database Integrations</h3>
            <p>
              Instead of writing custom services to move data in/out of Kafka, Kafka Connect provides a robust, distributed connector runtime.
            </p>
            <AsciiDiagram diagram={connectCluster} />
            <h4>Common Kafka Connect connector plugins</h4>
            <ul>
              <li><strong>Source connectors</strong>:
                <ul>
                  <li>Debezium for MySQL/PostgreSQL CDC log tailing to Kafka ⭐</li>
                  <li>JDBC Source for polling relational databases</li>
                  <li>Other vendor and community plugins for S3, Kinesis, ActiveMQ, and RabbitMQ</li>
                </ul>
              </li>
              <li><strong>Sink connectors</strong>:
                <ul>
                  <li>Elasticsearch/OpenSearch for search indexing</li>
                  <li>S3 / GCS / Azure Blob for long-term data lake archival</li>
                  <li>Snowflake, BigQuery, and Redshift for data warehouse sinks</li>
                  <li>JDBC for relational database sinks</li>
                </ul>
              </li>
            </ul>
            <h4>Why use Kafka Connect instead of a custom connector runtime?</h4>
            <ul>
              <li>Connect handles offset management, task parallelism, worker load balancing, fault tolerance, monitoring, and schema registry integration.</li>
              <li>Kafka Connect can provide exactly once semantics for connector and framework paths that explicitly support them and are configured for them.</li>
              <li>Debezium avoids the operational complexity of building and maintaining a full CDC pipeline from scratch.</li>
            </ul>
          </section>

          <section>
            <h3>4. Kafka Streams vs. Apache Flink</h3>
            <p>
              For real-time transformations, aggregations, and streaming joins, choose the right processor engine.
            </p>
            <CodeBlock language="typescript" code={streamsCode} />
            <ul>
              <li><strong>Kafka Streams</strong>: Run as a lightweight Java library in your app. Excellent for pure Kafka-to-Kafka streaming and simple microservice transforms.</li>
              <li><strong>Apache Flink</strong>: Separate dedicated compute cluster. Well suited for multi-source joins, out-of-order events with watermarks, and complex event processing at scale.</li>
            </ul>
          </section>

          <section>
            <h3>5. Security and Multi-Tenancy</h3>
            <p>
              A production broker must isolate tenants and protect client connections and topic data.
            </p>
            <ul>
              <li><strong>Encryption in Transit</strong>: Require TLS for producer, consumer, and inter broker connections.</li>
              <li><strong>Authentication</strong>: Use SASL mechanisms such as SCRAM or OAuth based on the identity platform.</li>
              <li><strong>Authorization</strong>: Enforce topic and consumer group ACLs so clients can access only permitted resources.</li>
              <li><strong>Quotas</strong>: Apply client and user quotas for request rate and bandwidth to prevent noisy neighbors from exhausting broker capacity.</li>
              <li><strong>Encryption at Rest</strong>: Use encrypted broker volumes and protect credentials through the platform secret store.</li>
            </ul>
          </section>

          <section>
            <h3>6. Monitoring & Alerting</h3>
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
            <h3>7. Performance Tuning Cheat Sheet (Staff Level)</h3>
            <h4>Producer tuning</h4>
            <ContentTable
              headers={["Setting", "Purpose"]}
              rows={[
                { Setting: "batch.size=65536 (64 KB)", Purpose: "Larger batches = higher throughput" },
                { Setting: "linger.ms=10", Purpose: "Wait up to 10ms to fill a batch" },
                { Setting: "compression.type=lz4", Purpose: "Strong throughput/compression trade-off" },
                { Setting: "buffer.memory=67108864 (64MB)", Purpose: "Buffer for async sends" },
                { Setting: "acks=all", Purpose: "Durability for important data" }
              ]}
            />
            <h4>Consumer tuning for the classic protocol</h4>
            <ContentTable
              headers={["Setting", "Purpose"]}
              rows={[
                { Setting: "fetch.min.bytes=1048576 (1 MB)", Purpose: "Batch more data per fetch when available" },
                { Setting: "fetch.max.wait.ms=50", Purpose: "Bound intentional long-poll wait for latency sensitive workloads" },
                { Setting: "max.poll.records=500", Purpose: "Messages per poll() call" },
                { Setting: "max.poll.interval.ms=300000 (5min)", Purpose: "Max processing interval between poll() calls before membership can be revoked" },
                { Setting: "Kafka 4.x: group.protocol=consumer", Purpose: "Opt in to the broker-coordinated Consumer rebalance protocol, where classic heartbeat and session settings become broker-managed" }
              ]}
            />
            <h4>Broker tuning</h4>
            <ContentTable
              headers={["Setting", "Purpose"]}
              rows={[
                { Setting: "num.io.threads=16", Purpose: "Disk I/O threads" },
                { Setting: "num.network.threads=8", Purpose: "Network threads" },
                { Setting: "socket.send.buffer.bytes=1048576", Purpose: "1 MB socket buffer" },
                { Setting: "log.segment.bytes=1073741824 (1GB)", Purpose: "Segment size" },
                { Setting: "log.retention.hours=168 (7 days)", Purpose: "Retention period" },
                { Setting: "num.partitions=12", Purpose: "Illustrative topic setting, not Kafka's broker default" }
              ]}
            />
            <h4>Planning heuristics</h4>
            <ul>
              <li>Keep replica assignments per broker within a tested operating range, with ~4000 as a planning heuristic unless the cluster is explicitly sized for higher metadata overhead.</li>
              <li>Size partition count for both throughput and consumer parallelism:</li>
            </ul>
            <Formula>{String.raw`\mathrm{partitions} = \max\left(\frac{\mathrm{producer\_throughput}}{\mathrm{single\_partition\_throughput}},\ \mathrm{maximum\_consumer\_count\_per\_group}\right)`}</Formula>
            <p>Adding partitions can change which partition <code>hash(key)</code> selects, so continuous per-key ordering across the resize is not automatic.</p>
          </section>

          <section>
            <h3>Interview Time Budgets (25 / 50 / 75 min)</h3>
            <p>
              <strong>25 min</strong>: log, partitions, consumer groups, and at least once vs exactly once semantics.
              <strong>50 min</strong>: add ISR, min.insync.replicas, rebalancing, compaction, and tiered storage.
              <strong>75 min</strong>: EOS transactions, controller failover, rebalance storms, and multi region mirroring.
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
                  <li>at least once vs exactly once (7 min)</li>
                  <li>ISR + min.insync.replicas (5 min)</li>
                  <li>retention/replay use case (3 min)</li>
                </ul>
              </li>
              <li>Start with the log abstraction by presenting an append only, partitioned commit log where producers append records and consumers track independent offsets.</li>
              <li>Explain partitions by highlighting that key based routing guarantees ordering per key, and that adding partitions increases parallelism at the expense of higher consumer group coordination.</li>
              <li>Cover consumer groups by explaining that each partition maps to exactly one consumer within a group. Explain classic eager and cooperative rebalancing, then mention the Kafka 4.x consumer protocol when the interview reaches current large cluster behavior.</li>
              <li>Compare delivery semantics by detailing at most once commits before processing, at least once commits after processing with possible duplicates, and exactly once Kafka processing using idempotent producers plus transactions and read committed consumers. Clarify that external side effects still require destination level idempotency or transactional integration.</li>
              <li>Discuss retention and replay capabilities where brokers store messages for days, allowing consumers to rewind committed offsets to reprocess historical event streams.</li>
              <li>Address partition replication with leader and follower roles, the In-Sync Replicas set, and min.insync.replicas thresholds balancing durability against availability.</li>
              <li>Highlight the common pitfall of assuming global ordering across a topic, emphasizing that ordering is strictly guaranteed per partition. Global ordering requires a single partition or an application level sequencing and resequencing mechanism.</li>
            </ul>
          </section>

          <section>
            <h3>Architectural Context and Related Systems</h3>
            <p>
              A distributed message broker functions as the central asynchronous backbone within event driven architectures. Understanding where it fits alongside adjacent distributed systems strengthens design interview discussions:
            </p>
            <ul>
              <li>
                <strong>Complementary Problems</strong>:
                <ul>
                  <li>
                    <Link prefetch={false} href="/system-design/problems/31-distributed-worker-queue" className="content-internal-link">
                      Distributed Worker Queue
                    </Link>
                    : Contrasts transient task dispatch and destructive message acknowledgments against Kafka&apos;s immutable, multi consumer append only log.
                  </li>
                  <li>
                    <Link prefetch={false} href="/system-design/problems/16-distributed-stream-processing" className="content-internal-link">
                      Distributed Stream Processing
                    </Link>
                    : Consumes partition streams to execute stateful sliding-window aggregations, joins, and real-time analytics.
                  </li>
                  <li>
                    <Link prefetch={false} href="/system-design/problems/102-cdc-pipeline" className="content-internal-link">
                      Change Data Capture Pipeline
                    </Link>
                    : Pairs Kafka Connect and Debezium with Kafka topics, often using compaction when the stream represents reconstructable state, to move database transaction changes into search indexes and analytical warehouses.
                  </li>
                  <li>
                    <Link prefetch={false} href="/system-design/problems/05-notification-system" className="content-internal-link">
                      Distributed Notification System
                    </Link>
                    : Employs message broker topic partitioning for high throughput buffering before delivering fan-out alerts to external push gateways.
                  </li>
                </ul>
              </li>
              <li>
                <strong>Core Concept References</strong>:
                <ul>
                  <li>
                    <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">
                      Message Queues Fundamentals
                    </Link>
                    : Fundamental architectural differences between point to point queues and distributed append only publish-subscribe logs.
                  </li>
                  <li>
                    <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">
                      Kafka Architecture and Guarantees
                    </Link>
                    : Deep dive into partition topologies, log segments, efficient kernel assisted transfers, and consumer group mechanics.
                  </li>
                  <li>
                    <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">
                      Replication, Failover, and Leader Election
                    </Link>
                    : Consensus algorithms, controller quorum elections, and In-Sync Replica failover protocols.
                  </li>
                  <li>
                    <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">
                      Write-Ahead Log and Data Durability
                    </Link>
                    : Sequential storage mechanics, page cache persistence, and disk flushing trade-offs.
                  </li>
                  <li>
                    <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">
                      Idempotency and Exactly-Once Effects
                    </Link>
                    : Achieving exactly once delivery guarantees through deduplication keys, transactional coordinators, and idempotent sinks.
                  </li>
                  <li>
                    <Link prefetch={false} href="/system-design/core-concepts/36-data-serialization-and-schema-evolution" className="content-internal-link">
                      Data Serialization and Schema Evolution
                    </Link>
                    : Avro, Protobuf, and JSON Schema serialization rules with backward, forward, and full compatibility modes.
                  </li>
                  <li>
                    <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">
                      Back-of-the-Envelope Estimation
                    </Link>
                    : Sizing storage volumes, cluster network ingress and egress, and broker counts under massive scale.
                  </li>
                  <li>
                    <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">
                      System Design Interview Patterns
                    </Link>
                    : Structuring pacing, time budgets, and defensible architectural trade-offs during senior and staff interviews.
                  </li>
                </ul>
              </li>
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
              Choose the broker model that best matches the processing pipeline and its durability, replay, and latency requirements:
            </p>
            <ContentTable
              headers={["Dimension", "Kafka", "RabbitMQ", "Apache Pulsar"]}
              rows={[
                { "Dimension": "Storage Model", "Kafka": "Immutable append only log", "RabbitMQ": "Durable transient queue (delete on ACK)", "Apache Pulsar": "Segment storage with object-store offload" },
                { "Dimension": "Consumer Model", "Kafka": "Pull (consumer tracks offsets)", "RabbitMQ": "Push (broker tracks delivery state)", "Apache Pulsar": "Hybrid push/pull (cursor-per-consumer)" },
                { "Dimension": "Message Replay", "Kafka": "✅ Yes (offset seek)", "RabbitMQ": "❌ No (deleted on ACK)", "Apache Pulsar": "✅ Yes (cursor reset)" },
                { "Dimension": "Multi-tenancy", "Kafka": "Weak (quotas per client)", "RabbitMQ": "Fair (virtual hosts)", "Apache Pulsar": "Strong (native namespaces + quotas)" },
                { "Dimension": "Geo-replication", "Kafka": "MirrorMaker2 (external tool)", "RabbitMQ": "Shovel/Federation plugins", "Apache Pulsar": "Built-in (native out of the box)" },
                { "Dimension": "Latency", "Kafka": "Low, workload and batching dependent", "RabbitMQ": "Very low for queue workloads", "Apache Pulsar": "Low, workload and batching dependent" }
              ]}
            />
          </section>

          <section>
            <h3>2. Consumer Group Rebalancing: The Throughput Killer</h3>
            <p>
              Rebalancing can pause consumer processing and create latency spikes, especially under classic eager assignment. Kafka 4.x also provides the newer consumer rebalance protocol for incrementally coordinated groups.
            </p>
            <h4>Classic protocol: eager rebalancing (legacy stop-the-world pattern)</h4>
            <FlowList items={[
              { title: "T=0", children: "Consumer B crashes." },
              { title: "T=10s", children: "Illustrative session timeout expires and coordinator marks B dead." },
              { title: "T=10s", children: "ALL consumers in the group revoke their assignments." },
              { title: "T=10.5s", children: "Consumers rejoin and coordinator assigns partitions." },
              { title: "T=11s", children: "Consumers resume." }
            ]} />
            <p>⚠️ <strong>TOTAL PAUSE:</strong> roughly 11 seconds in this illustrative configuration.</p>

            <h4>Cooperative incremental rebalancing (modern and preferred approach)</h4>
            <FlowList items={[
              { title: "T=0", children: "Consumer B crashes." },
              { title: "T=10s", children: "Illustrative session timeout expires." },
              { title: "T=10s", children: "Only B's affected partitions are revoked." },
              { title: "T=10s", children: "Consumers A and C continue processing their unaffected partitions." },
              { title: "T=10.5s", children: "B's partitions are reassigned to active consumers." }
            ]} />
            <p>⚠️ Only affected partitions pause during reassignment.</p>
            <p><strong>Config:</strong> <code>partition.assignment.strategy=CooperativeStickyAssignor</code></p>

            <h4>Static group membership under the classic protocol (<code>group.instance.id</code>) ⭐</h4>
            <p>When Consumer B restarts within the configured session timeout, the Coordinator can preserve its assignment instead of triggering a full rebalance. This is useful for Kubernetes rolling deployments.</p>
          </section>

          <section>
            <h3>3. Choosing the Right Partition Count ⭐</h3>
            <p>
              Partition count is an <strong>expansion sensitive decision</strong>. You can increase partitions, but Kafka cannot decrease them in place, and hash based partitioning can remap future records for existing keys after an expansion.
            </p>
            <Formula>{String.raw`\mathrm{partitions} = \max\left(\frac{\mathrm{target\_throughput}}{\mathrm{throughput\_per\_partition}},\ \mathrm{maximum\_consumer\_count\_per\_group}\right)`}</Formula>
            <p><strong>Example:</strong> Target: 100 MB/s for topic. Single partition: ~10 MB/s throughput.</p>
            <ul>
              <li>Throughput requires at least 10 partitions.</li>
              <li>But we want 20 consumers for processing, so we need 20 partitions.</li>
              <li>Choose 20 partitions.</li>
            </ul>
            <p><strong>Important:</strong> Partitions can be increased, but Kafka cannot decrease them in place.</p>
            <p>If routing uses <code>hash(key) % partition_count</code>, increasing the partition count can move future records for a key to a different partition, so continuous per-key ordering across the resize is not automatic.</p>
            <ul>
              <li><strong>Too Few</strong>: Limits consumer scaling and throughput while creating single-broker hotspots.</li>
              <li><strong>Too Many</strong>: Exhausts file descriptors (each segment has .log, .index, .timeindex files), delays controller elections on crash, and slows down consumer rebalances.</li>
            </ul>
          </section>

          <section>
            <h3>4. Message Ordering Guarantees: Per-Partition vs Global</h3>
            <p>
              Kafka guarantees ordering strictly within a partition. The broker&apos;s log order is authoritative for record order within that partition and does not imply wall clock ordering across producers.
            </p>
            <ul>
              <li><strong>Global Ordering</strong>: Configure a topic with exactly 1 partition. This provides total order but limits each consumer group to one active consumer for that topic and to the throughput of that single partition.</li>
              <li><strong>Per-Key Ordering (Default)</strong>: Partition by entity ID (e.g., <code>user_id</code>). All events for a specific user land in the same partition and are processed in order.</li>
              <li><strong>Common Pitfalls</strong>:
                <ul>
                  <li><strong>1. Producer Retries without Idempotency</strong>:
                    <p>If a producer sends a message but the network acknowledgment is lost, a retry can create a duplicate record and, with multiple in flight requests, can also change append order. For example, if message 1 times out and message 2 is committed before the retry for message 1, message 1 may be appended after message 2. To resolve this, use <code>enable.idempotence=true</code> so producer IDs and sequence numbers let the broker detect retried duplicates.</p>
                  </li>
                  <li><strong>2. Multiple Producers writing to the same partition</strong>:
                    <p>Independent producers can arrive at a partition in an order that differs from their event timestamps. Kafka preserves append order in the partition, not wall clock order across producers. If business logic requires event time ordering, include application sequence information or use a bounded consumer-side reordering strategy.</p>
                  </li>
                  <li><strong>3. Concurrent Consumer processing (multi-threading)</strong>:
                    <p>When a consumer delegates records from one partition to an asynchronous thread pool, later records can finish before earlier records. Idempotency prevents duplicate side effects but does not restore ordering. If processing order matters, enforce serial execution per partition or per key.</p>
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
