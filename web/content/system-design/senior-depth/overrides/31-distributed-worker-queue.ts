import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "31-distributed-worker-queue",
  targetLevel: "staff",
  sheetGuidance: {
    arch25:
      "Kafka-adjacent problem — interviewers expect delivery semantics (at-most/at-least/exactly-once), consumer groups, offset management, ISR, DLQ, and backpressure. Draw the produce→consume flow.",
    arch50: "Add partition rebalancing, consumer lag monitoring, idempotent producers, and transactional consume-process-produce.",
    arch75: "Staff: compare with SQS/RabbitMQ, discuss min.insync.replicas trade-offs, and rebalance storm during deploy.",
  },
  preamble: {
    prompt:
      "Design a distributed worker queue system where producers enqueue tasks and worker pools consume and process them. Support consumer groups for parallel processing, configurable delivery guarantees, dead letter queues for poison messages, and backpressure when consumers fall behind.",
    clarifyingQuestions: [
      {
        question: "At-most-once, at-least-once, or exactly-once delivery?",
        why: "Determines offset commit timing, idempotency requirements, and complexity.",
      },
      {
        question: "Message ordering — global, per-partition, or none?",
        why: "Ordering requires single consumer per partition; relax ordering for higher parallelism.",
      },
      {
        question: "What's the message size and throughput?",
        why: "1 KB × 1M/sec vs 1 MB × 1K/sec drives partition count and storage design.",
      },
      {
        question: "Processing time per message — ms or hours?",
        why: "Long processing needs visibility timeout (SQS) or pause/resume (Kafka consumer pause).",
      },
    ],
    inScope: [
      "Consumer groups and partition assignment",
      "Delivery semantics (at-least-once default)",
      "Offset tracking and commit strategies",
      "In-Sync Replicas (ISR) for durability",
      "Dead Letter Queue (DLQ) for failed messages",
      "Backpressure when consumer lag grows",
    ],
    outOfScope: [
      "Full Kafka broker internals (log segments, controller election)",
      "Stream processing (Flink) — mention as downstream",
      "Building a new consensus protocol",
    ],
    assumptions: [
      "10M messages/day, 50K messages/sec peak",
      "At-least-once delivery with idempotent consumers",
      "Per-partition ordering required",
      "Max message size: 1 MB; typical: 2 KB",
    ],
  },
  probes: [
    {
      question: "Explain the three delivery semantics and how to implement each.",
      answer:
        "At-most-once: commit offset BEFORE processing. Message may be lost on consumer crash after commit but before process. Use for metrics/logs where loss is OK. At-least-once: process THEN commit offset. Message may be reprocessed on crash after process but before commit. Default for most systems — requires idempotent consumer. Exactly-once: transactional — offset commit and side effect in same transaction (Kafka transactions: consume → process → produce → commit offsets atomically). Or: idempotent consumer + dedup store. Exactly-once is expensive — use at-least-once + idempotency key for 95% of cases.",
      level: "staff",
    },
    {
      question: "How do consumer groups work?",
      answer:
        "Consumer group = logical pool of workers sharing load. Each partition assigned to exactly one consumer in group (1:1 mapping). Scale consumers up to partition count — beyond that, excess consumers idle. Rebalance: when consumer joins/leaves, partitions reassigned (Range or Cooperative-Sticky assignor). Cooperative rebalance (Kafka 2.4+): only moves affected partitions — avoids stop-the-world. Consumer group coordinator (broker) tracks membership via heartbeats. Max.poll.interval.ms: if processing takes too long between polls, consumer kicked → rebalance. Rule: partitions ≥ consumer count for full utilization; typical: 2-3× more partitions than consumers for rebalance headroom.",
      level: "senior",
    },
    {
      question: "What is ISR and why does it matter for durability?",
      answer:
        "In-Sync Replicas: followers that have caught up to leader's high watermark. Producer acks=all waits for all ISR members to persist before acknowledging. min.insync.replicas=2: if ISR drops below 2, producer gets NotEnoughReplicasException — prefer unavailability over data loss. Trade-off: acks=1 (leader only) = faster but lose data if leader dies before replication. acks=all + min.insync.replicas=2 = no data loss on single broker failure. unclean.leader.election.enable=false: never promote out-of-sync follower to leader (prevents data loss, may cause unavailability). For worker queue: acks=all for task messages; acks=1 acceptable for telemetry.",
      level: "senior",
    },
    {
      question: "How do offsets work and when should you commit?",
      answer:
        "Offset = pointer to last consumed message per partition. Stored in __consumer_offsets topic (Kafka) or external store (DynamoDB for Kinesis). Auto-commit (enable.auto.commit=true): commit every 5s — simple but may double-process on crash. Manual commit: commit after successful processing — at-least-once guarantee. Commit sync vs async: sync blocks until broker acks; async faster but may commit out of order. Best practice: process batch → commit offset for entire batch atomically. Never commit before processing unless at-most-once is intentional. Reset offset: for replay, set to earliest/latest/specific — dangerous in production without consumer group rename.",
      level: "senior",
    },
    {
      question: "When and how do you use a Dead Letter Queue?",
      answer:
        "DLQ: separate topic/queue for messages that fail processing after N retries (typically 3-5). Flow: consumer catches exception → retry with exponential backoff → after max retries, publish to DLQ with original headers + error metadata. DLQ consumer: manual review, fix, and replay (or discard). Prevents poison message from blocking partition (infinite retry loop). Monitor DLQ depth — alert if > 0 sustained. Include: original topic, partition, offset, error message, retry count, timestamp. Replay: read DLQ → fix root cause → republish to original topic. SQS: maxReceiveCount + redrive policy. Kafka: custom retry topic + DLQ topic pattern.",
      level: "senior",
    },
    {
      question: "Consumer lag is growing — how do you apply backpressure?",
      answer:
        "Backpressure: slow down producer when consumer can't keep up. Mechanisms: (1) Consumer-side: pause partition consumption (Kafka consumer.pause()) — stops fetching but keeps assignment. (2) Producer-side: rate limit based on consumer lag metric (lag > 1M → reject/throttle new messages). (3) Queue depth alert → scale consumers horizontally (add instances up to partition count). (4) Drop low-priority messages (shed load) if lag exceeds SLA. (5) Increase partitions + consumers (requires repartitioning — one-time operation). Monitor: consumer_lag per partition, consumer_lag_max, records-lag-max. Alert: lag > 100K or growing > 10K/min. Root cause: slow processing (optimize), under-provisioned consumers (scale), or producer spike (throttle).",
      level: "staff",
    },
    {
      question: "Rebalance storm during deploy — how do you prevent it?",
      answer:
        "Problem: rolling deploy kills consumers one-by-one → 50 rebalances in 10 min → stop-the-world processing gaps. Mitigations: (1) Cooperative-sticky assignor: only reassigns affected partitions. (2) Static membership (group.instance.id): consumer rejoins same identity → no rebalance on restart. (3) Increase session.timeout.ms + graceful shutdown (consumer.wakeup() → finish current batch → leave group). (4) Deploy during low traffic. (5) Blue-green consumer groups: new group processes new topic version, cutover when caught up. Worst case: Range assignor + rolling deploy = every partition moves on every restart — never use Range in production.",
      level: "staff",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — Simple queue (SQS/RabbitMQ)",
      description:
        "Single queue, multiple workers pull messages. Visibility timeout for at-least-once. DLQ after 3 retries. No ordering guarantee.",
      components: ["SQS/RabbitMQ", "Worker pool", "Visibility timeout", "DLQ", "CloudWatch lag metrics"],
      trigger: "Need per-key ordering and higher throughput than SQS (3K msg/sec limit)",
    },
    {
      phase: "Phase 2 — Partitioned log (Kafka-style)",
      description:
        "Topics with partitions for parallelism. Consumer groups with cooperative rebalance. Manual offset commit. ISR with acks=all. Idempotent producers.",
      components: ["Kafka", "Consumer groups", "Manual offset commit", "ISR", "Idempotent producer", "DLQ topic"],
      trigger: "Consumer lag during peak; need backpressure and autoscaling",
    },
    {
      phase: "Phase 3 — Managed streaming with autoscaling",
      description:
        "Autoscaling consumer groups based on lag. Transactional consume-process-produce for exactly-once. Schema registry for message evolution. Cross-region replication for DR.",
      components: ["Lag-based autoscaling", "Kafka transactions", "Schema registry", "MirrorMaker DR", "Backpressure API"],
      trigger: "Exactly-once required for billing events; cross-region disaster recovery",
    },
  ],
  operational: {
    slos: [
      { metric: "Message delivery latency (produce to consume)", target: "< 5s p99", rationale: "Queue exists to decouple — not add minutes of delay" },
      { metric: "Consumer lag", target: "< 10K messages sustained", rationale: "Growing lag = processing falling behind" },
      { metric: "DLQ rate", target: "< 0.01% of messages", rationale: "Higher = poison messages or systemic processing bug" },
      { metric: "Data loss rate", target: "0%", rationale: "acks=all + min.insync.replicas=2 — non-negotiable for tasks" },
    ],
    incidents: [
      {
        scenario: "Poison message blocks partition processing",
        detection: "Single partition lag growing; consumer logs show repeated exception on same offset",
        mitigation: "Skip to next offset (manual intervention); route to DLQ; fix consumer bug; replay from DLQ after fix",
      },
      {
        scenario: "Consumer group rebalance storm during deploy",
        detection: "Rebalance events > 20/min; processing pauses; lag spike",
        mitigation: "Switch to cooperative-sticky assignor; enable static membership; increase session timeout; pause deploy, investigate",
      },
      {
        scenario: "Broker failure with acks=1 — message loss detected",
        detection: "Producer acks received but message missing from topic; broker died before replication",
        mitigation: "Upgrade to acks=all; set min.insync.replicas=2; audit unclean leader election settings; replay from producer logs if available",
      },
    ],
    costDrivers: [
      "Storage: retention × message size × throughput (7-day retention at 50K msg/sec ≈ 60 TB)",
      "Consumer compute: scales with lag — dominant during catch-up",
      "Cross-AZ replication bandwidth for ISR",
    ],
    multiRegion:
      "Single-region consumer groups initially. Cross-region: MirrorMaker replicates topics; consumers in DR region process from replica (lag acceptable for DR). Active-active requires careful offset management — avoid dual-processing. Failover: redirect producers to DR cluster; consumers start from committed offsets on DR.",
  },
};
