import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "32-distributed-message-broker",
  targetLevel: "staff",
  sheetGuidance: {
    arch25:
      "Kafka core concepts — append-only log, partitions, offsets, consumer groups, pull vs push, replay, and log compaction. This IS the distributed log interview.",
    arch50: "Add replication, leader election, producer batching, and retention vs compaction policy selection.",
    arch75: "Staff: discuss controller failover, unclean leader election trade-offs, and when compaction beats retention.",
  },
  preamble: {
    prompt:
      "Design a distributed message broker (like Apache Kafka) that stores messages in an append-only log, supports multiple consumer groups reading independently, allows replay from any offset, and provides both time-based retention and log compaction for keyed topics.",
    clarifyingQuestions: [
      {
        question: "Pull or push consumption model?",
        why: "Pull (Kafka) gives consumer-controlled pace; push (RabbitMQ) gives broker-controlled delivery.",
      },
      {
        question: "Retention policy — time-based, size-based, or compaction?",
        why: "Event log (7-day retention) vs changelog (compacted, keep latest per key) — different storage engines.",
      },
      {
        question: "Ordering guarantees needed?",
        why: "Per-partition ordering is free; global ordering requires single partition (bottleneck).",
      },
      {
        question: "Expected throughput and retention period?",
        why: "1M msg/sec × 7 days drives disk sizing and partition count.",
      },
    ],
    inScope: [
      "Append-only commit log architecture",
      "Partitions and offsets",
      "Consumer groups with independent offset tracking",
      "Pull-based consumption",
      "Message replay from arbitrary offset",
      "Log compaction for keyed topics",
    ],
    outOfScope: [
      "Kafka Streams / ksqlDB processing",
      "Full ZooKeeper/KRaft controller implementation details",
      "Exactly-once distributed transactions across systems",
    ],
    assumptions: [
      "1M messages/sec peak, 7-day retention default",
      "Per-partition ordering required",
      "Average message size: 2 KB",
      "Mixed event streams (retention) and config changelogs (compaction)",
    ],
  },
  probes: [
    {
      question: "Why append-only log instead of queue with message deletion?",
      answer:
        "Append-only: messages written sequentially to disk (log segment files). Consumers track offset (position in log). Messages never deleted on consume — multiple consumer groups read independently at their own pace. Benefits: (1) O(1) append — no random I/O; (2) replay — reset offset to reprocess history; (3) fan-out — N consumer groups without copying messages N times; (4) disk sequential writes saturate HDD/SSD bandwidth. Trade-off: retention required to bound disk (vs queue deletes on ack). Kafka segment files: 1 GB each, sequential write, mmap for reads.",
      level: "senior",
    },
    {
      question: "How do offsets work and how does replay happen?",
      answer:
        "Offset = monotonically increasing integer per partition (0, 1, 2, ...). Producer assigns via broker; broker never reuses offset. Consumer tracks committed offset (last successfully processed). Fetch: consumer sends (topic, partition, offset) → broker returns messages from that offset forward. Replay: reset consumer offset to earlier value (earliest, specific timestamp, or exact offset). Use cases: reprocess after bug fix, new consumer group bootstrapping, audit. Danger: replaying while another group processes live → duplicate side effects unless idempotent. __consumer_offsets topic stores group→offset mapping durably.",
      level: "senior",
    },
    {
      question: "Explain consumer groups and why they enable independent consumption.",
      answer:
        "Consumer group = named set of consumers cooperating on one topic. Each partition assigned to exactly one consumer in group. Multiple groups on same topic: each maintains independent offset — Group A at offset 5000, Group B at offset 3200. Enables: same event stream feeding analytics (Group A), search index (Group B), and audit log (Group C) without interference. Scale: add consumers up to partition count. Rebalance on member join/leave. Consumer group ID is the isolation boundary — different ID = independent offset tracking.",
      level: "senior",
    },
    {
      question: "Pull vs push — why does Kafka use pull?",
      answer:
        "Pull (consumer fetches): consumer controls rate — slow consumer simply polls less frequently. Natural backpressure — no need for broker-side flow control. Batch fetch: consumer gets up to fetch.min.bytes in one request — efficient. Downside: latency floor = poll interval (fetch.max.wait.ms, default 500ms). Push (broker delivers): lower latency for real-time; broker must track consumer capacity — slow consumer gets overwhelmed or broker drops messages. Kafka chose pull for throughput and backpressure. For low-latency: reduce fetch.max.wait.ms to 1ms (increases request count). Long polling bridges the gap.",
      level: "senior",
    },
    {
      question: "What is log compaction and when do you use it?",
      answer:
        "Compaction: for keyed topics, retain only the latest value per key (tombstone deletes key). Background cleaner thread rewrites segments keeping last occurrence of each key. Use for: config changelogs (key=service_id, value=config), DB CDC (key=row_id, value=row_state), user profile updates. NOT for: event streams where every event matters (click stream, order events). Config: cleanup.policy=compact (vs delete for time retention). Compacted topics still respect min.compaction.lag.ms — don't compact messages younger than this. Combined: compact,delete — compact keyed data AND delete segments older than retention.ms.",
      level: "staff",
    },
    {
      question: "How does replication work in the broker?",
      answer:
        "Each partition has 1 leader + N-1 followers (replication factor=3 typical). Producer writes to leader; followers pull from leader (not push). ISR (In-Sync Replicas): followers within replica.lag.time.ms of leader. acks=all: wait for all ISR before producer ack. Leader election: controller (KRaft/ZooKeeper) picks new leader from ISR on failure. unclean.leader.election=false: never pick non-ISR follower (data loss prevention). min.insync.replicas=2: reject writes if ISR < 2. Trade-off: RF=3, min.insync=2 tolerates 1 broker loss with zero data loss.",
      level: "staff",
    },
    {
      question: "How do you choose partition count?",
      answer:
        "More partitions = more parallelism (more consumers, more producer batching). But: more partition metadata overhead, longer leader election, more file handles. Rule of thumb: start with 3× expected consumer count; max ~4000 partitions per broker (soft limit). Partition key determines assignment: hash(key) % num_partitions — same key always same partition (ordering guarantee). Hot partition problem: skewed key distribution (null key → round-robin, but bad key choice can hotspot). Increase partitions later (add_partitions) but can't decrease. Over-partition for future scale; under-partition limits throughput ceiling.",
      level: "senior",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — Single broker, basic log",
      description:
        "Single Kafka broker, topics with 3 partitions. Time-based retention (7 days). Single consumer group. No replication (dev/staging only).",
      components: ["Single broker", "Append-only log segments", "Offset tracking", "Time retention", "Consumer groups"],
      trigger: "Production requires durability — broker failure loses data",
    },
    {
      phase: "Phase 2 — Cluster with replication",
      description:
        "3+ broker cluster, RF=3, min.insync.replicas=2. Multiple consumer groups. Compacted topics for config/CDC. Schema registry for Avro/Protobuf evolution.",
      components: ["3-broker cluster", "RF=3 replication", "ISR", "Log compaction", "Schema registry"],
      trigger: "1M msg/sec exceeds single broker; need partition scaling and cross-region",
    },
    {
      phase: "Phase 3 — Hyperscale multi-region",
      description:
        "100+ broker cluster, 10K+ partitions. Tiered storage (hot SSD + cold S3). MirrorMaker 2 for cross-region replication. KRaft mode (no ZooKeeper). Proactive rebalancing (Cruise Control).",
      components: ["100+ brokers", "Tiered storage", "MirrorMaker 2", "KRaft", "Cruise Control"],
      trigger: "Storage cost dominates — 7-day retention at 1M msg/sec = petabytes",
    },
  ],
  operational: {
    slos: [
      { metric: "Producer ack latency (acks=all)", target: "< 10ms p99", rationale: "Downstream services block on produce" },
      { metric: "Broker availability", target: "99.95%", rationale: "Cluster survives single broker loss with RF=3" },
      { metric: "Under-replicated partitions", target: "0 sustained", rationale: "Under-replicated = data loss risk on next failure" },
      { metric: "Consumer fetch latency", target: "< 50ms p99", rationale: "Includes poll interval + network + disk read" },
    ],
    incidents: [
      {
        scenario: "Broker disk full — stops accepting writes",
        detection: "Log dir disk usage > 95%; produce requests fail with KafkaStorageException",
        mitigation: "Reduce retention.ms temporarily; add disks; enable tiered storage offload; delete unused topics; alert at 80% threshold",
      },
      {
        scenario: "Hot partition — single partition at 10× traffic of others",
        detection: "Per-partition byte rate metric; one partition leader CPU 100%",
        mitigation: "Fix producer key distribution (avoid constant key); increase partitions and migrate (complex); add leader for hot partition on dedicated broker",
      },
      {
        scenario: "Consumer group stuck — offset not advancing",
        detection: "Consumer lag metric flat at high value; no rebalance events",
        mitigation: "Check max.poll.interval.ms vs processing time; restart stuck consumer; skip poison offset to DLQ; verify broker availability for offset commit",
      },
    ],
    costDrivers: [
      "Disk storage: throughput × message_size × retention = dominant (1M msg/sec × 2KB × 7 days ≈ 1.2 PB)",
      "Cross-AZ replication bandwidth: 2× write traffic (leader → followers)",
      "Broker compute: modest compared to storage — network and disk I/O bound",
    ],
    multiRegion:
      "MirrorMaker 2 for active-passive replication. Primary region serves producers and consumers; DR region has replica topics. Failover: redirect producers to DR (manual or automated). Active-active possible but requires conflict resolution for compacted topics. Offset mapping not automatic across regions — consumer must track separately.",
  },
};
