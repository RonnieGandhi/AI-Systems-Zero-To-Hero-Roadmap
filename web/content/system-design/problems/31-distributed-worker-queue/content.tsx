import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, messageStatesAscii, messageSchemaAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, FlowList } from "@/content/components";
import Link from "@/components/link";

export const content: ProblemContent = {
  slug: "31-distributed-worker-queue",
  quickCard: {
    kind: "hld",
    archetype: "A task queue where the broker tracks per-message delivery state. Leases give at-least-once delivery, idempotent consumers absorb duplicates, a DLQ isolates poison.",
    decisions: [
      { choice: "At-least-once delivery with idempotent consumers", why: "Ack or delete only after success, so a crash redelivers. A unique message id insert absorbs the duplicates." },
      { choice: "Visibility timeout at two to three times task duration", why: "Too short causes duplicate runs, too long delays crash recovery. A heartbeat extends the lease mid-task." },
      { choice: "RabbitMQ quorum queues with publisher confirms", why: "Each queue is a Raft group and the confirm arrives after quorum replication. Classic mirroring is gone in 4.x." },
      { choice: "Fine-grained `MessageGroupId` on FIFO queues", why: "A broad id like `all-orders` serializes everything through one consumer. Per-customer ids keep order and run concurrently." },
      { choice: "Layered backpressure from prefetch to alarms", why: "Prefetch caps in-flight work, then socket throttling, a memory alarm near 40% of RAM, and a 50 MB disk floor block publishers." },
    ],
    numbers: [
      { label: "peak messages per second (stress case)", value: "200,000 / sec" },
      { label: "messages per day (stress case)", value: "5 Billion" },
      { label: "in-flight messages at a 30s lease", value: "~1.74 Million" },
      { label: "produce to consume latency", value: "< 5s p99" },
    ],
    failures: [
      { what: "A task outlives its visibility lease", fix: "A second worker runs it too. Renew the lease every 20 seconds and guard side effects with a `processed_tasks` insert." },
      { what: "A poison message blocks the queue", fix: "Retry with backoff for three to five attempts, then route to the DLQ with failure metadata and replay after the fix." },
      { what: "A slow consumer hoards a large prefetch", fix: "Fast consumers starve while it holds 195 unprocessed tasks. Cap `prefetch_count` at a small value such as 10." },
    ],
    followUps: [
      "How do you stop long video jobs from starving latency-sensitive tasks?",
      "When would you move from SQS or RabbitMQ to a Kafka-style log?",
      "How would you add delayed and priority tasks?",
    ],
  },
  category: "infrastructure",
  difficulty: "medium",
  companies: ["Amazon", "Microsoft", "Uber", "Stripe"],
  relatedConcepts: ["17-message-queues-fundamentals", "31-system-design-interview-patterns", "25-circuit-breaker-retries-and-bulkheads", "04-scaling-0-to-1m-users", "37-backpressure-and-load-shedding"],
  seniorDepth: {
    "slug": "31-distributed-worker-queue",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "This Kafka adjacent worker queue problem tests delivery semantics across at most once, at least once, and exactly once models, alongside consumer groups, offset management, replica durability, dead letter queues, and backpressure mechanisms. Treat RabbitMQ and SQS as the primary task queue models, with Kafka concepts used for comparison where they differ. Be prepared to diagram the end to end produce, route, and consume lifecycle.",
      "arch50": "Detail partition rebalancing protocols, consumer lag telemetry, idempotent producer configurations, and transactional consume, process, and produce pipelines.",
      "arch75": "Staff level: contrast queue centric brokers such as SQS and RabbitMQ against distributed append only logs, evaluate minimum in sync replica durability trade offs, and detail rebalance storm mitigations during rolling deployments."
    },
    "preamble": {
      "prompt": "Design a distributed worker queue system where producers enqueue tasks and worker pools consume and process them. Support competing worker pools, consumer groups where partitioned brokers are used, configurable delivery guarantees, dead letter queues for poison messages, and backpressure when consumers fall behind.",
      "clarifyingQuestions": [
        {
          "question": "Which delivery guarantee does the workload require: at most once, at least once, or transactional exactly once delivery?",
          "why": "The choice determines offset commit timing, consumer idempotency requirements, and coordination complexity."
        },
        {
          "question": "What level of message ordering is required: global total ordering, per partition key ordering, or unordered processing?",
          "why": "Strict ordering limits each partition or message group to one active consumer at a time, while relaxing ordering permits greater worker concurrency."
        },
        {
          "question": "What are the anticipated message payload sizes and target throughput levels?",
          "why": "Processing 1 KB payloads at 1M messages per second requires fundamentally different partition counts, network allocation, and storage engines than handling 1 MB payloads at 1K messages per second. For SQS, messages above 1 MiB require payload offloading or another storage strategy."
        },
        {
          "question": "What is the expected execution duration per task, ranging from milliseconds to several hours?",
          "why": "SQS long running tasks require dynamic visibility timeout renewals. Kafka consumers may pause partitions when needed, while RabbitMQ consumers keep deliveries unacknowledged until they ACK, reject, or requeue them."
        }
      ],
      "inScope": [
        "Competing consumers for RabbitMQ and SQS, plus consumer groups and partition assignment for the Kafka comparison",
        "Configurable delivery semantics with at least once default guarantees",
        "Offset tracking and atomic batch commit strategies for Kafka style log consumers",
        "Replica and quorum durability using Kafka ISR or RabbitMQ quorum queues",
        "Dead Letter Queues (DLQ) for poison pill isolation and replay",
        "Backpressure flow control when consumer lag accumulates"
      ],
      "outOfScope": [
        "Full Kafka broker storage internals such as index segment binary formats and controller leader elections",
        "Downstream stream processing engines such as Apache Flink",
        "Building a novel consensus algorithm from scratch"
      ],
      "assumptions": [
        "Baseline workload: 10M messages daily with 50K messages per second at peak. The capacity section separately models a stress scenario of 5B messages per day and 200K messages per second.",
        "At least once delivery guarantee paired with idempotent consumer processing",
        "Strict per partition or message group ordering required where the selected broker supports those semantics",
        "Maximum message size of 1 MiB for the conceptual queue interface, with a typical average payload of 2 KB. SQS messages above 1 MiB require payload offloading to object storage or another storage strategy."
      ]
    },
    "probes": [
      {
        "question": "Explain the three delivery semantics and how to implement each.",
        "answer": "At most once delivery means the broker progress marker or task acknowledgment is recorded before processing starts. In Kafka, the consumer commits its offset before processing, so a crash can lose the message. In RabbitMQ or SQS, the equivalent failure mode occurs when a worker acknowledges or deletes the message before processing finishes. This approach fits high volume telemetry, metrics, and noncritical logging where occasional data loss is preferable to duplicate side effects. At least once delivery processes the message first and records the acknowledgment or offset only after successful execution. If a consumer crashes midway, the message is redelivered, which requires the consumer to be idempotent. Exactly once processing requires the message progress marker and the required downstream side effects to participate in one atomic transactional boundary, such as a Kafka transactional consume process produce loop. An idempotency store paired with at least once delivery can provide effectively once side effects for a bounded business operation, but it is not the same as broker level exactly once processing. Because transactional coordination incurs substantial throughput overhead, use at least once transport with idempotent consumer execution as an illustrative default for roughly 95% of common task workloads, reserving distributed transactions for workflows that truly require them.",
        "level": "staff"
      },
      {
        "question": "How do consumer groups coordinate message consumption and rebalancing?",
        "answer": "A Kafka consumer group is a logical pool of consumers that collectively reads one or more partitioned topics. The group coordinator assigns each partition to at most one consumer within that group at a time, preserving partition order within that group. Consumers beyond the total partition count remain idle for that topic. When consumers join, crash, or disconnect, the group coordinator triggers a rebalance. Kafka supports the cooperative sticky assignor, which can migrate only affected partitions instead of revoking the entire assignment at once. The group coordinator also tracks consumer liveness through heartbeats. If a worker exceeds the configured poll interval, Kafka can treat it as failed and reassign its partitions. Static membership through group.instance.id can further reduce churn during planned restarts. Consumer groups are a Kafka concept. RabbitMQ and SQS instead use competing consumers with broker specific delivery and acknowledgment semantics.",
        "level": "senior"
      },
      {
        "question": "What is the In Sync Replicas (ISR) model in Kafka, and how does it compare with RabbitMQ quorum durability?",
        "answer": "In Sync Replicas are the Kafka replicas currently considered sufficiently caught up and healthy to participate in leadership and acknowledgment decisions. ISR membership is based on replica liveness and replication lag criteria rather than the high watermark itself. With acks set to all, the leader waits for the current ISR to acknowledge the record. Configuring min.insync.replicas to 2 ensures that if fewer than two replicas remain in sync, the leader rejects new writes with a NotEnoughReplicasException, choosing temporary write unavailability over silently weakening durability. In contrast, acks set to 1 acknowledges after the leader accepts the write, which lowers latency but increases loss exposure if the leader fails before replication completes. Setting unclean.leader.election.enable to false prevents an out of sync follower from becoming leader and potentially causing log truncation or data loss. For critical Kafka workloads, use a replication factor of 3 with acks=all and min.insync.replicas=2 so a majority must persist the write before the producer considers it successful, while reserving lower acknowledgment levels for noncritical telemetry streams.",
        "level": "senior"
      },
      {
        "question": "How do offset tracking mechanisms operate and when should offsets be committed?",
        "answer": "An offset serves as a sequential pointer denoting the last confirmed message processed within a given partition. For Kafka style consumers, offsets are tracked durably in the internal __consumer_offsets topic or in an external distributed store when the application deliberately chooses that design. Automatic committing periodically persists offsets at fixed intervals, which simplifies client code but increases duplicate processing risk if a worker crashes after processing but before the next commit. Manual commits allow applications to commit offsets synchronously or asynchronously immediately following successful task execution, establishing strict at least once delivery. Synchronous commits block the processing loop until the broker acknowledges the write. Asynchronous commits can improve throughput but require callback error handling so offset updates do not complete out of order. In high throughput architectures, process a batch of records and commit the highest processed offset for each partition as one commit operation for the batch. This does not make external side effects atomic unless those side effects participate in the same transaction or are protected by idempotency. Applications should avoid resetting offsets to earliest or latest in production environments without creating a fresh consumer group identifier to prevent unintended batch replays.",
        "level": "senior"
      },
      {
        "question": "When and how should a Dead Letter Queue (DLQ) be integrated into a distributed queue architecture?",
        "answer": "A Dead Letter Queue isolates poison pill messages that consistently fail processing due to malformed payloads, unhandled edge cases, or schema mismatches. When a worker encounters an unrecoverable exception, it retries execution with exponential backoff and jitter up to a predefined limit, typically three to five attempts. Once the retry budget is exhausted, the worker routes the message to the DLQ alongside diagnostic metadata. For Kafka this includes the original topic, partition, and offset. For RabbitMQ or SQS, preserve the queue and delivery identifiers, exception details, retry count, and failure timestamp. Diverting failed tasks to a DLQ unblocks the affected queue or partition and eliminates infinite retry loops that consume worker resources. Operations teams monitor DLQ depth metrics and trigger high priority alerts whenever message accumulation occurs. Once developers deploy a bug fix or resolve downstream dependency issues, an operational tool reads records from the DLQ and republishes them to the primary queue for reprocessing. In AWS SQS, this workflow is managed through redrive policies and maxReceiveCount thresholds, whereas Kafka implements it through dedicated retry and DLQ topics.",
        "level": "senior"
      },
      {
        "question": "How should the system detect accumulating consumer lag and apply backpressure?",
        "answer": "Backpressure throttles upstream producers or sheds noncritical load when downstream workers cannot keep pace with incoming work. The system monitors consumer lag for Kafka, ready and unacknowledged depth for RabbitMQ, and visible plus in flight message counts for SQS, together with task processing duration. When metrics exceed operational thresholds such as 100K messages or an accumulation rate greater than 10K messages per minute, several controls can engage. Kafka consumers can pause fetching from congested partitions while remaining group members. RabbitMQ consumers can reduce prefetch and rely on broker flow control, while SQS workers can reduce polling concurrency and batch size. The producer or publishing service can also apply rate limiting or temporary throttling. Autoscalers add workers within the parallelism available from the broker. If lag threatens service objectives, isolate low priority workloads into separate queues or topics rather than silently dropping business critical tasks. If Kafka lag is caused by insufficient partition parallelism, increase the partition count and scale the worker pool together. Adding partitions does not rebalance historical records automatically, so partition increases should be paired with an explicit migration plan when key distribution or ordering is affected.",
        "level": "staff"
      },
      {
        "question": "How do you prevent rebalance storms during rolling deployments?",
        "answer": "During rolling Kafka consumer deployments, terminating and restarting worker pods can trigger repeated rebalances, causing processing pauses and lag spikes. Systems mitigate this with the cooperative sticky assignor, which preserves unaffected assignments and moves only the partitions that need to change. Static membership through group.instance.id can also reduce reassignment during planned restarts when a member returns within the configured session window. Consumers should handle shutdown signals, stop fetching new work, finish or safely abandon in flight batches, and leave the group cleanly. For mission critical Kafka workloads, a blue green deployment should avoid having two active consumer groups apply the same side effects concurrently. A safer pattern is to run the new group in a shadow or validation mode, or use strict consumer idempotency and a coordinated cutover before allowing both versions to process business mutations. These rebalance techniques apply to Kafka consumer groups, not to RabbitMQ or SQS competing consumers.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Simple Task Queue with Visibility Leases",
        "description": "Single queue topology using SQS or RabbitMQ where multiple worker processes consume tasks concurrently. SQS uses visibility leases, while RabbitMQ uses explicit acknowledgments. Both can route poison messages to a dead letter queue after a configured retry threshold such as three to five failed deliveries without requiring strict partition ordering.",
        "components": [
          "SQS or RabbitMQ broker",
          "Worker process pool",
          "Visibility timeout lease tracker",
          "Dead letter queue (DLQ)",
          "CloudWatch queue depth metrics"
        ],
        "trigger": "Need per key message ordering and throughput beyond the non high throughput SQS FIFO baseline of 3,000 messages per second per partition when batching, or beyond the capacity of a single RabbitMQ queue or broker tier. High throughput FIFO mode can raise SQS limits further based on region and configuration."
      },
      {
        "phase": "Phase 2: Partitioned Append Only Log Architecture",
        "description": "Topics partitioned across broker clusters to support horizontal write parallelism. Consumer groups utilize cooperative rebalancing and manual batch offset commits, backed by in sync replicas with acks set to all and idempotent producer publishing.",
        "components": [
          "Kafka partitioned topic storage",
          "Consumer groups",
          "Manual offset commit coordinators",
          "In Sync Replicas (ISR)",
          "Idempotent producer channels",
          "Dedicated DLQ topics"
        ],
        "trigger": "Consumer lag spikes during peak traffic hours, requiring proactive backpressure and automated horizontal scaling"
      },
      {
        "phase": "Phase 3: Managed Streaming with Dynamic Autoscaling",
        "description": "Dynamic lag based autoscaling of consumer worker pools paired with transactional consume process produce semantics for exactly once processing in the Kafka comparison path. Schema registries enforce backward compatible payload evolution, and cross region replication supports disaster recovery.",
        "components": [
          "Lag based worker autoscaling",
          "Kafka transactional coordinator",
          "Confluent Schema Registry",
          "MirrorMaker disaster recovery",
          "Backpressure throttling API"
        ],
        "trigger": "Exactly once guarantees required for financial billing workflows alongside multi region disaster recovery requirements"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Message delivery latency (produce to consume)",
          "target": "< 5s p99",
          "rationale": "The queue decouples producers and consumers while keeping enqueue and delivery overhead within the latency target"
        },
        {
          "metric": "Consumer lag",
          "target": "< 10K messages sustained",
          "rationale": "Growing lag indicates worker capacity is falling behind producer throughput"
        },
        {
          "metric": "DLQ routing rate",
          "target": "< 0.01% of total messages",
          "rationale": "Elevated DLQ routing indicates poison pills or systemic processing bugs"
        },
        {
          "metric": "Data loss rate",
          "target": "0%",
          "rationale": "The target is zero business message loss under the modeled failure scenarios. Kafka uses durable replication such as acks=all with min.insync.replicas=2, while RabbitMQ quorum queues rely on replicated quorum writes and publisher confirms."
        }
      ],
      "incidents": [
        {
          "scenario": "Poison pill message halts single partition processing",
          "detection": "Consumer lag grows on a single partition while worker logs report repeated unhandled exceptions on the identical offset.",
          "mitigation": "Manually advance the partition offset to skip the blocking message, route the failed payload to the DLQ, deploy a consumer bug fix, and replay the message from the DLQ once remediated."
        },
        {
          "scenario": "Consumer group rebalance storm during rolling deployment",
          "detection": "Rebalance event rates exceed 20 events per minute, leading to widespread processing freezes and surging consumer lag.",
          "mitigation": "Switch the consumer group to the cooperative sticky assignor, enable static group membership, lengthen session timeout thresholds, and pause the deployment pipeline to investigate unstable nodes."
        },
        {
          "scenario": "Broker failure under acks=1 configuration causes uncommitted message loss",
          "detection": "Producers confirm successful message dispatch, but records are missing from topic storage following a leader broker crash before replication completed.",
          "mitigation": "Upgrade producer configurations to acks=all, set min.insync.replicas to 2, verify that unclean leader election is disabled, and replay missing records from upstream producer logs where available."
        }
      ],
      "costDrivers": [
        "Kafka comparison storage case: Total retained storage equals retention duration multiplied by average message size and throughput. A 7-day retention window at 50K messages per second requires approximately 60 TB of raw disk capacity before replication.",
        "Consumer compute scaling: Worker compute instances scale dynamically with consumer lag, representing the dominant operational expense during backlog recovery.",
        "Cross availability zone replication bandwidth: Synchronous replication traffic between availability zones to maintain in sync replicas drives significant inter-zone network transfer costs."
      ],
      "multiRegion": "Deploy single region consumer groups initially to maintain simple partition coordination. For disaster recovery, cross region replication tools such as MirrorMaker continuously replicate topics to a standby region, where consumers can process from replicas with acceptable replication lag and coordinated offset translation where supported. Active-active multi region queue deployments require coordinated deduplication and offset tracking to avoid dual processing. During a regional failover, producers redirect traffic to the disaster recovery cluster, where standby consumer groups resume from the last safely synchronized offsets."
    }
  },
  title: "Design a Distributed Worker Queue (RabbitMQ / SQS)",
  order: 31,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Start by clarifying task queue semantics with your interviewer. RabbitMQ uses explicit acknowledgments and exchanges, while SQS uses receive, visibility, and delete operations. Both provide at least once processing patterns, dead letter handling, and buffering. Confirm whether priority, delay, ordering, and rich routing rules are in scope.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In an interview, clarify whether the interviewer expects RabbitMQ or SQS task queue semantics vs Kafka append only log semantics, as this choice shapes the underlying storage engine.</p>
          </div>
          <ul>
            <li><strong>Enqueue messages</strong>: RabbitMQ producers publish through exchanges and routers, while SQS producers send directly to named queues.</li>
            <li><strong>Dequeue and process</strong>: Workers receive messages, process them, and acknowledge completion. RabbitMQ removes the delivery from its active queue state after ACK, while SQS removes the message after DeleteMessage. Physical storage reclamation is implementation dependent.</li>
            <li><strong>At least once delivery</strong>: Unacknowledged RabbitMQ deliveries and SQS messages whose visibility leases expire can be redelivered, preventing silent loss at the broker layer.</li>
            <li><strong>Visibility timeout</strong>: SQS hides a received message for a configurable window and makes it visible again if it is not deleted. RabbitMQ instead keeps the delivery unacknowledged until the consumer ACKs, rejects, or requeues it.</li>
            <li><strong>Dead Letter Queue (DLQ)</strong>: Messages that fail processing after a threshold number of retries are moved to a DLQ for offline inspection and replay.</li>
            <li><strong>Delay queues</strong>: SQS supports queue delays up to 15 minutes and per message timers on standard queues. FIFO queues use queue level delay rather than per message timers. RabbitMQ can implement delayed delivery through TTL based or delayed message patterns.</li>
            <li><strong>Priority queues</strong>: RabbitMQ classic queues support priority values from 0 to 255, while RabbitMQ quorum queues support strict priority levels from 0 to 31 starting with RabbitMQ 4.3. SQS has no native priority scheduling, so applications normally use separate queues or an application level scheduler.</li>
            <li><strong>Message TTL</strong>: RabbitMQ supports per message and per queue TTL based expiry. SQS uses queue retention and visibility controls rather than an arbitrary per message TTL field.</li>
            <li><strong>Fan-out pub-sub</strong>: RabbitMQ fanout exchanges replicate a published message to multiple bound queues, while SQS commonly uses an SNS to SQS fan out pattern.</li>
            <li><strong>Flexible Routing</strong>: RabbitMQ supports direct routing keys, wildcard topic bindings, header based routing, and broadcast fan out. SQS relies mainly on queue selection, message attributes, and surrounding routing services.</li>
            <li><strong>Request Reply RPC</strong>: RabbitMQ can support request reply using correlation identifiers and reply queues. SQS can implement the same pattern with request and response queues, but queue cleanup and correlation management remain application responsibilities.</li>
            <li><strong>Strict FIFO ordering</strong>: SQS FIFO queues enforce ordering within a <code>MessageGroupId</code> and provide broker level deduplication options. RabbitMQ ordering is queue and consumer dependent and does not use SQS style message groups.</li>
            <li><strong>Ordering modes</strong>: SQS Standard queues provide at least once delivery without a strict ordering guarantee, while SQS FIFO queues preserve order within each <code>MessageGroupId</code>. In RabbitMQ, observed ordering depends on the queue, consumer concurrency, acknowledgments, and redelivery behavior.</li>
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
          <p>
            Interviewers probe durability and failure modes when workers crash during processing. Address high availability early because a blocked queue halts downstream processing pipelines.
          </p>
          <ul>
            <li><strong>Durability</strong>: Durable queues must survive broker crashes. RabbitMQ quorum queues replicate through Raft, while Kafka can require acks=all with min.insync.replicas for replicated topic writes.</li>
            <li><strong>High Availability</strong>: Target 99.99% availability because queue outages disrupt dependent application pipelines.</li>
            <li><strong>Throughput</strong>: Size RabbitMQ throughput from node count, queue type, persistence, replication, and message size. SQS scales automatically within service quotas, while FIFO throughput is constrained by API, partition, and message group utilization.</li>
            <li><strong>Low Latency</strong>: Maintain sub-5 ms p99 latency for in memory broker operations, and sub-20 ms for managed REST based queue endpoints.</li>
            <li><strong>Horizontal Scalability</strong>: Dynamically add nodes to increase storage capacity, message routing, and concurrent worker processing limits.</li>
            <li><strong>Message Deduplication</strong>: Provide near exactly once business side effects within a defined idempotency window by combining at least once transport with idempotency keys and conditional writes at the consumer.</li>
            <li><strong>Backpressure Flow Control</strong>: Enforce broker specific flow control such as RabbitMQ prefetch and resource alarms, SQS polling concurrency limits, and Kafka pause or producer throttling controls.</li>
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
          <p>
            Worker queue storage is transient, so capacity planning focuses on pending backlog, in flight work, network bandwidth, and replication rather than years of retained logs. Peak messages per second and average message size determine broker capacity.
          </p>
          <ContentTable
            headers={["Metric", "Value"]}
            rows={[
              { "Metric": "Messages / day (stress)", "Value": "5 Billion" },
              { "Metric": "Messages / sec (avg)", "Value": "~58,000 / sec" },
              { "Metric": "Messages / sec (peak stress)", "Value": "200,000 / sec" },
              { "Metric": "Average message size", "Value": "2 KB" },
              { "Metric": "Network throughput (avg)", "Value": "116 MB/s" },
              { "Metric": "Network throughput (peak)", "Value": "400 MB/s" },
              { "Metric": "Average time in queue", "Value": "50 ms (real time) to 5 min (batch queues)" },
              { "Metric": "Active distinct queues", "Value": "50,000" },
              { "Metric": "Workers / consumers", "Value": "200,000" },
              { "Metric": "In flight messages (unACKed)", "Value": "58K x 30s = ~1.74 Million" },
              { "Metric": "Storage (1-day backlog worst-case stress)", "Value": "5B x 2 KB = 10 TB (Transient Storage)" },
            ]}
          />
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              The 1.74 million in flight calculation is an aggregate stress case. A single SQS queue would exceed its default approximate 120,000 in flight message quota, so this workload requires queue sharding and capacity planning against service quotas. The 116 MB/s and 400 MB/s figures represent payload throughput before protocol overhead and broker replication traffic. RabbitMQ sizing depends on queue type, replication, message size, and broker resources.
            </p>
          </div>
          <p><strong>Key design distinction from Kafka:</strong> Storage in worker queues is transient. Messages are removed from the active work set immediately after successful ACK, while physical storage reclamation is implementation dependent. Steady-state storage requirements are therefore extremely small, covering only pending and in flight messages, and never scale to petabytes of historical logs.</p>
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
            Walk through the diagram as a task processing pipeline rather than an event log. This design focuses on RabbitMQ and SQS, where each message has an active delivery lifecycle and successful acknowledgment or deletion removes it from the available work set. In contrast, the <Link prefetch={false} href="/system-design/problems/32-distributed-message-broker" className="content-internal-link">Distributed Message Broker (Kafka)</Link> represents the durable log model characterized by message replay, partition ordered streams, and consumer offsets. Choose the worker queue pattern for asynchronous background jobs, and choose the streaming broker pattern for event sourcing and real time stream processing.
          </p>
          <p>
            For RabbitMQ, producer traffic reaches an exchange and then a named queue. For SQS, producers address a queue directly. Workers receive the task, process it, and acknowledge or delete it after successful completion. Unlike an append only log, the queue service actively tracks delivery state across producers, routing, durable queue storage, and worker pools.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In an interview, treat combining at least once transport with consumer idempotency keys as a practical heuristic for roughly 95% of common task workloads, reserving heavy distributed transactions for workflows that truly require them.</p>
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
            <h3>1. Exchange and Router: Message Routing (RabbitMQ Model)</h3>
            <p>The following deep dives examine the core subsystems of a distributed worker queue, covering exchange routing mechanics, in flight state tracking, storage engines for random deletions, visibility timeout leases, and replication guarantees.</p>
            <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
              <p className="text-sm text-muted">In an interview, poison messages halting queue partitions are a classic operational challenge. Present dead letter queues paired with offset advancement as the standard remediation playbook.</p>
            </div>
            <p>
              In the RabbitMQ routing model, producers never publish directly to queues. Instead, they publish messages to an exchange, which evaluates bindings and routing keys to distribute messages across target queues.
            </p>
            <ContentTable
              headers={["Exchange Type", "Routing Mechanics", "Common Use Case"]}
              rows={[
                {
                  "Exchange Type": "Direct",
                  "Routing Mechanics": "Routes messages to queues whose binding key exactly matches the message routing key.",
                  "Common Use Case": "routing_key='order.created' routes to queue 'order-processing'"
                },
                {
                  "Exchange Type": "Fanout",
                  "Routing Mechanics": "Routes messages to all bound queues unconditionally, ignoring routing keys to support broadcast pub-sub.",
                  "Common Use Case": "order.created broadcasts to 'email', 'sms-notification', and 'analytics-pipeline' queues"
                },
                {
                  "Exchange Type": "Topic",
                  "Routing Mechanics": "Matches routing keys using wildcards, where an asterisk matches exactly one word and a hash matches zero or more words.",
                  "Common Use Case": "binding 'order.*.shipped' matches 'order.us.shipped', while 'order.#' matches 'order.eu.west.processed'"
                },
                {
                  "Exchange Type": "Headers",
                  "Routing Mechanics": "Routes messages based on message header key value attributes rather than routing keys, evaluating all or any header matches.",
                  "Common Use Case": "Routes document processing jobs based on header attribute 'x-type=pdf' directly to specialized parser workers"
                }
              ]}
            />
          </section>

          <section>
            <h3>2. Queue Lifecycle and Internals</h3>
            <p>
              Unlike append only event logs that primarily track sequential records and offsets, a distributed worker queue manages delivery state, retry metadata, and visibility or acknowledgment information for individual messages.
            </p>
            <p>
              The broker maintains several core memory structures per queue to track message status:
            </p>
            <ul>
              <li><strong>Ready List</strong>: A FIFO queue or priority binary heap containing messages awaiting dispatch to available workers.</li>
              <li><strong>Unacked Map</strong>: A conceptual structure tracking in flight deliveries, consumer identity, delivery identifiers, and acknowledgment state. SQS additionally tracks visibility expiration for each received message, while RabbitMQ manual acknowledgments remain unacknowledged until the consumer ACKs, rejects, or requeues the delivery.</li>
              <li><strong>Delayed Set</strong>: A sorted set ordered by visible-after timestamps, managed efficiently via a hierarchical timer wheel or min-heap.</li>
              <li><strong>Dead Letter Queue (DLQ)</strong>: A secondary queue dedicated to holding messages that have exceeded maximum retry delivery thresholds.</li>
            </ul>
            <AsciiDiagram diagram={messageStatesAscii} />
          </section>

          <section>
            <h3>3. Storage Engine: Handling Random Deletes</h3>
            <p>
              Because worker queues remove messages from the active delivery state immediately after acknowledgment, the underlying storage engine must handle logical completion and later storage reclamation efficiently without allowing file fragmentation or disk write degradation.
            </p>
            <ul>
              <li>
                <strong>RabbitMQ Classic Queues</strong>: Modern classic queues keep a small working set in memory while message data is persisted on disk. Acknowledged messages become eligible for storage reclamation as queue storage is compacted. Classic queue mirroring is no longer available in RabbitMQ 4.x, so replicated workloads should use quorum queues.
              </li>
              <li>
                <strong>RabbitMQ Quorum Queues</strong>: Rely on Raft consensus and replicated logs. Published messages and acknowledgment operations are recorded in the queue log, and obsolete log entries can later be compacted and reclaimed after the messages they represent no longer need to be retained.
              </li>
              <li>
                <strong>SQS Distributed Storage</strong>: AWS does not expose the underlying storage implementation. At the queue semantics level, messages have visibility state and are removed after successful deletion, so the design should reason about those external semantics rather than assume a specific internal data structure.
              </li>
            </ul>
            <ContentTable
              headers={["Message ID", "Queue ID", "Payload Body", "Visible After (Unix TS)", "Receive Count"]}
              rows={[
                { "Message ID": "uuid-1", "Queue ID": "orders", "Payload Body": "{'{}'...'}'}", "Visible After (Unix TS)": "1710000000 (Ready)", "Receive Count": "0" },
                { "Message ID": "uuid-2", "Queue ID": "orders", "Payload Body": "{'{}'...'}'}", "Visible After (Unix TS)": "1710000030 (In-Flight)", "Receive Count": "1" },
                { "Message ID": "uuid-3", "Queue ID": "orders", "Payload Body": "{'{}'...'}'}", "Visible After (Unix TS)": "1710000000 (Ready - Poison)", "Receive Count": "3" }
              ]}
            />
          </section>

          <section>
            <h3>4. Visibility Timeout and Acknowledgment Lease (SQS Model)</h3>
            <p>
              SQS visibility timeouts provide the foundational lease protocol for at least once delivery without requiring distributed two phase transactions. RabbitMQ uses manual acknowledgments and requeues unacknowledged deliveries instead of using the same visibility timeout primitive.
            </p>
            <ol>
              <li>A worker requests work by invoking <code>ReceiveMessage</code>, prompting the broker to retrieve a ready message from the queue.</li>
              <li>In the SQS model, the broker updates the message lease timestamp so that <code>visible_after = now() + visibility_timeout</code> (typically 30 seconds). In RabbitMQ, the delivery enters an unacknowledged state instead of using this exact visibility timestamp primitive.</li>
              <li>The message remains hidden from all other concurrent workers throughout the duration of this lease window.</li>
              <li>If the worker finishes processing successfully, it invokes <code>DeleteMessage</code>, prompting the broker to delete the message permanently from storage and memory.</li>
              <li>If the worker crashes or network connectivity fails, the lease expires once <code>now() &gt; visible_after</code>, and the broker automatically returns the message to the Ready List for redelivery.</li>
            </ol>
            <div className="p-3 rounded-lg border border-line bg-panel my-3">
              <p className="text-sm font-semibold text-[var(--accent)] mb-1">Visibility Timeout Tuning Best Practice</p>
              <p className="text-sm text-muted mb-0">Set the visibility timeout to two to three times the expected task processing duration. Setting it too short (such as 5 seconds for a 10-second task) triggers premature redelivery and duplicate executions, while setting it too long (such as 10 minutes for a 1-second task) causes extended delays before recovering from worker crashes.</p>
            </div>
          </section>

          <section>
            <h3>5. Message Lifecycle Walkthrough</h3>
            <ol>
              <li>In RabbitMQ, a producer publishes to an exchange with a routing key. In SQS, the producer sends directly to the target queue.</li>
              <li>RabbitMQ evaluates exchange bindings and routes the message to one or more queues.</li>
              <li>For a durable RabbitMQ quorum queue, the leader persists the message and replicates it through the Raft quorum. For SQS, durability is managed by the service rather than an application visible quorum log.</li>
              <li>RabbitMQ returns a publisher confirm after the configured durability condition is satisfied. SQS returns a successful SendMessage response when the service accepts the request.</li>
              <li>RabbitMQ can push the message to an idle consumer, while SQS delivers it in response to ReceiveMessage or long polling.</li>
              <li>The message becomes in flight under RabbitMQ consumer delivery semantics or the SQS visibility lease, preventing concurrent delivery according to each broker&apos;s rules.</li>
              <li>The assigned worker executes the task.</li>
              <li>
                When processing succeeds, the worker sends a RabbitMQ ACK or an SQS DeleteMessage request. If processing encounters a recoverable RabbitMQ error, the worker can NACK and requeue the delivery. If an SQS visibility lease expires, the message becomes eligible for redelivery.
              </li>
              <li>If the configured broker redrive policy or application retry budget is exhausted, the message is diverted to the Dead Letter Queue.</li>
            </ol>
          </section>

          <section>
            <h3>6. Replication Mechanics</h3>
            <ul>
              <li>
                <strong>Classic Mirrored Queues (Historical)</strong>: This legacy replication model is retained only as historical context because classic queue mirroring was removed in RabbitMQ 4.0. Modern replicated workloads should use quorum queues based on Raft.
              </li>
              <li>
                <strong>Quorum Queues (Raft Consensus)</strong>: Organize each queue as an independent Raft consensus group with majority based replication. Producers write to the leader, which replicates the queue log through the quorum before publisher confirmation. Raft provides a single leader per queue and well defined failure handling for replicated queue state.
              </li>
            </ul>
          </section>

          <section>
            <h3>7. Push vs Pull Delivery Models</h3>
            <ul>
              <li>
                <strong>RabbitMQ (Push First Architecture)</strong>: Consumers establish persistent connections and register subscription channels. The broker pushes messages to consumers up to a configured <code>prefetch_count</code> window, enabling low dispatch latency while requiring explicit backpressure management.
              </li>
              <li>
                <strong>SQS (Pull and Long Polling Architecture)</strong>: Consumers poll the queue with a configurable wait window of up to 20 seconds. If no messages are immediately available, the broker holds the connection open until messages arrive, eliminating empty responses and providing elasticity for serverless worker pools.
              </li>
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
          <section>
            <h3>Producer API (SQS style HTTP REST)</h3>
            <p>Producer and consumer API contracts establish explicit lease agreements, visibility management, and acknowledgment semantics across pull and push messaging topologies. The example uses a FIFO queue because it exercises message group ordering and deduplication fields. It is a conceptual REST representation of the SQS request rather than a literal SDK call.</p>
            <p>The <code>x-priority</code> attribute below is application metadata only. SQS does not provide native priority scheduling. FIFO deduplication uses the message deduplication identifier within a 5 minute deduplication interval.</p>
            <p>For FIFO queues, moving a failed message to a dead letter queue can unblock later messages in the same group, so the resulting stream may no longer preserve the original uninterrupted business sequence. Use this trade off only when the workload can tolerate that behavior.</p>
            <CodeBlock language="http" code={`// Publish message to a FIFO queue
POST /queue/orders.fifo?Action=SendMessage HTTP/1.1
Host: sqs.us-east-1.amazonaws.com
Content-Type: application/json

{
  "MessageBody": "{\\"order_id\\": 99, \\"user_id\\": 123}",
  "MessageAttributes": {
    "x-priority": { "DataType": "Number", "StringValue": "9" }
  },
  "MessageDeduplicationId": "dedup-order-99",
  "MessageGroupId": "user-123"
}

// Response: HTTP 200 OK
{
  "MessageId": "uuid-123-abc",
  "MD5OfMessageBody": "..."
}`} />
          </section>

          <section>
            <h3>Producer API (RabbitMQ style AMQP)</h3>
            <CodeBlock language="typescript" code={`const channel = await connection.createConfirmChannel();
channel.publish(
  "order-exchange",      // Exchange
  "order.created",       // Routing Key
  Buffer.from(payload),   // Message Body
  {
    persistent: true,
    priority: 9,          // Classic 0-255, quorum 0-31 in RabbitMQ 4.3+
    expiration: "60000", // Message TTL in milliseconds
    correlationId: "rpc-req-456",
    replyTo: "rpc-reply-queue"
  }
);
await channel.waitForConfirms();`} />
          </section>

          <section>
            <h3>Consumer API (SQS style Pull)</h3>
            <p>For FIFO queues, messages sharing a <code>MessageGroupId</code> are delivered in order and are not processed concurrently within that group.</p>
            <CodeBlock language="http" code={`// 1. Long poll for messages
POST /queue/orders.fifo?Action=ReceiveMessage&MaxNumberOfMessages=10&WaitTimeSeconds=20 HTTP/1.1
Host: sqs.us-east-1.amazonaws.com
// Response: messages[] with receiptHandle

// 2. Delete after successful processing
POST /queue/orders.fifo?Action=DeleteMessage HTTP/1.1
Host: sqs.us-east-1.amazonaws.com
Content-Type: application/json

{
  "ReceiptHandle": "opaque-lease-token-xyz-123"
}

// 3. Extend processing lease
POST /queue/orders.fifo?Action=ChangeMessageVisibility HTTP/1.1
Host: sqs.us-east-1.amazonaws.com
Content-Type: application/json

{
  "ReceiptHandle": "opaque-lease-token-xyz-123",
  "VisibilityTimeout": 60 // extend for another 60s
}`} />
          </section>

          <section>
            <h3>Consumer API (RabbitMQ style Push)</h3>
            <CodeBlock language="typescript" code={`channel.prefetch(10); // Prefetch limit to prevent starvation
channel.consume("order-processing-queue", (msg) => {
  if (msg !== null) {
    try {
      processOrder(msg.content.toString());
      channel.ack(msg); // Send ACK to delete message
    } catch (err) {
      if (shouldRetry(msg)) {
        channel.nack(msg, false, true); // Requeue message
      } else {
        channel.reject(msg, false); // Reject without requeue. A configured DLX can route it to the DLQ.
      }
    }
  }
});`} />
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
            <h3>Message Storage and Lease Metadata</h3>
            <p>Unlike event logs that only store sequential record arrays and offsets, the worker queue storage engine must maintain comprehensive lease metadata, attempt counters, and priority metrics for every individual message.</p>
            <AsciiDiagram diagram={messageSchemaAscii} />
          </section>
          <section>
            <h3>Queue Configuration Metadata</h3>
            <p>Queue configuration such as retention, visibility, retry, and routing policy is broker managed. The example below is a conceptual configuration API rather than a statement about a single vendor implementation. The 1,048,576 byte limit matches the current SQS maximum message size, while exchange bindings apply to the RabbitMQ model.</p>
            <CodeBlock language="json" code={`{
  "queue_name": "orders.fifo",
  "created_timestamp": 1710000000,
  "config": {
    "visibility_timeout_sec": 30,
    "max_receive_count": 5,
    "dead_letter_queue_target": "orders-dlq",
    "retention_period_sec": 345600,
    "delay_seconds": 0,
    "max_message_bytes": 1048576,
    "fifo_queue": true,
    "content_based_deduplication": true
  },
  "bindings": [
    { "exchange": "order-events", "routing_key": "order.created" },
    { "exchange": "order-events", "routing_key": "order.cancelled" }
  ]
}`} />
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
            headers={["Potential Failure", "System Solution Design"]}
            rows={[
              { "Potential Failure": "Broker Node Crash", "System Solution Design": "Quorum queues use Raft consensus to automatically elect a new leader from followers. Replicated WAL logs prevent committed message loss." },
              { "Potential Failure": "Message Loss in Transit", "System Solution Design": "RabbitMQ publisher confirms acknowledge according to the selected queue and durability configuration, with quorum queues providing replicated durability. SQS SendMessage success confirms service acceptance. UnACKed or failed sends are retried by the producer." },
              { "Potential Failure": "Worker Node Crashes", "System Solution Design": "The visibility timeout lease expires, causing the message to become visible in the Ready List again. Another worker automatically fetches it." },
              { "Potential Failure": "Poison Message (Infinite Loop)", "System Solution Design": "SQS tracks receive attempts through its redrive policy, while RabbitMQ applications commonly track retry count through redelivery metadata or message headers. When the configured retry budget is exhausted, the message is routed to the DLQ, unblocking the affected queue." },
              { "Potential Failure": "Network Partitions", "System Solution Design": "Raft quorum prevents split-brain. The minority partition pauses writes, while the majority partition continues processing." },
              { "Potential Failure": "Worker Queue Overflow", "System Solution Design": "RabbitMQ can page queue data to disk and apply broker resource alarms, while SQS manages storage internally. Dynamic horizontal scale out increases consumer processing capacity, subject to broker and service quotas." }
            ]}
          />

          <section>
            <h3>1. Publisher Confirms and Durable Publish Acknowledgment ⭐</h3>
            <p>
              Producers should not assume that a transmitted message is safely persisted until the broker sends the appropriate confirmation. RabbitMQ publishers can use publisher confirms, while SQS reports success from SendMessage when the service accepts the request. These confirmations indicate broker or service acceptance, not that a downstream business side effect has completed.
            </p>
            <ol>
              <li>The RabbitMQ producer configures the AMQP channel into confirm mode before publishing.</li>
              <li>The producer publishes a batch of messages with unique sequence tags.</li>
              <li>For a RabbitMQ quorum queue, the leader writes the payload to its replicated log, reaches quorum, and then the publisher receives the confirm.</li>
              <li>If the active leader crashes before quorum replication completes, no acknowledgment is returned. The producer timeout fires and resends the batch to the newly elected leader.</li>
            </ol>
          </section>

          <section>
            <h3>2. Race Condition: Double Processing (Visibility Timeout Race) ⭐</h3>
            <p>
              When a worker takes longer than the allocated visibility timeout to process a task, the lease expires prematurely. The broker returns the message to the active ready pool, allowing a second worker to acquire the same task and causing duplicate side effects.
            </p>
            <ContentTable
              headers={["Time", "Event"]}
              rows={[
                { time: "T=0s", event: "Worker A retrieves message M1. visible_after = T + 30s, so M1 becomes invisible." },
                { time: "T=25s", event: "Worker A is still processing M1 due to a slow database call or garbage collection pause." },
                { time: "T=30s", event: "The visibility timeout for M1 expires. The broker marks M1 as READY and visible again." },
                { time: "T=31s", event: "Worker B polls the queue, retrieves M1, and begins processing." },
                { time: "T=35s", event: "Worker A finishes processing and issues DeleteMessage(receipt_handle_A)." },
                { time: "T=36s", event: "Worker B finishes processing and issues DeleteMessage(receipt_handle_B)." },
              ]}
            />
            <p>Task M1 executes twice across two separate workers.</p>
            <p>Mitigation strategies prevent duplicate execution:</p>
            <ul>
              <li>
                <strong>Visibility Heartbeats ⭐</strong>: The worker runs a background timer that periodically issues a renew request every 20 seconds, extending the visibility lease by another 30 seconds until task execution finishes.
              </li>
              <li>
                <strong>Consumer Idempotency Keys ⭐</strong>: Consumers treat the message identifier as an idempotency key and execute database operations within conditional transactions, such as <code>INSERT INTO processed_tasks (msg_id) VALUES (M1) ON CONFLICT DO NOTHING</code>.
              </li>
              <li>
                <strong>Receipt Handle Freshness</strong>: SQS returns a new receipt handle each time a message is received. The consumer should use the most recently received handle for deletion or visibility changes. Using an older handle can succeed at the API level without deleting the message, so application idempotency remains essential.
              </li>
            </ul>
          </section>

          <section>
            <h3>3. Consumer Prefetch Starvation</h3>
            <p>
              Under push based delivery, allocating excessive prefetch buffers to slow consumers allows unassigned work to sit idle in worker memory while faster consumers exhaust their queues and starve.
            </p>
            <p>Consider a queue holding 1,000 tasks with <code>prefetch_count</code> configured to 200. Consumer A is a slow node, while Consumer B is a fast node.</p>
            <FlowList items={[
              { title: "Fill Consumer A", children: "The broker pushes 200 tasks to Consumer A, which requires 200 seconds to finish." },
              { title: "Drain Consumer B", children: "The broker pushes 200 tasks to Consumer B, which finishes in 5 seconds and becomes idle." },
              { title: "Starve Consumer B", children: "Consumer B starves while Consumer A holds 195 unprocessed tasks in its local memory buffer." },
            ]} />
            <p>Restrict <code>prefetch_count</code> to small values, such as 10, to maintain balanced load distribution.</p>
          </section>

          <section>
            <h3>4. FIFO Queue Head of Line Blocking</h3>
            <p>
              Strict sequential ordering requires messages within the same message group to execute one after another. If a single message fails or experiences latency, all subsequent tasks within that partition stall.
            </p>
            <ul>
              <li><strong>Root Cause</strong>: Monolithic group identifiers. Assigning a broad group identifier such as <code>group_id=&quot;all-orders&quot;</code> serializes the entire queue through a single consumer thread.</li>
              <li><strong>Resolution Strategy</strong>: Apply fine grained grouping keys, such as <code>group_id=&quot;customer-987&quot;</code> or <code>group_id=&quot;order-xyz&quot;</code>. This strategy allows distinct business entities to execute concurrently across worker nodes while maintaining strict sequential ordering for any single entity.</li>
            </ul>
          </section>

          <section>
            <h3>5. Redelivery Storm After Broker Restart</h3>
            <p>
              When SQS visibility leases expire or a broker recovers many unacknowledged deliveries after a restart, releasing the entire backlog at once can create an immediate redelivery surge that overwhelms worker clusters and risks memory exhaustion.
            </p>
            <ul>
              <li><strong>Staggered Lease Expiration ⭐</strong>: A custom broker implementation can avoid resetting all expired in flight messages at once by metering visibility transitions in controlled batches, such as releasing 100 messages per second.</li>
              <li><strong>Token Bucket Rate Limiting</strong>: Consumers enforce client side token bucket rate limiters to decouple processing ingestion rates from broker queue spikes.</li>
            </ul>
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
            <h3>1. Delay Queue Implementations</h3>
            <ul>
              <li>
                <strong>Approach 1: Visibility Expiry</strong>: Write the message with <code>visible_after = now() + delay_seconds</code>. A background scheduler continuously polls the indexed min-heap to push active messages into the ready queue as timestamps elapse.
              </li>
              <li>
                <strong>Approach 2: Hierarchical Timer Wheels ⭐</strong>: A constant-time scheduling structure where the broker maintains tiered circular arrays representing seconds, minutes, and hours. Successive clock ticks advance the wheel, dispatching scheduled messages with zero query overhead.
              </li>
              <li>
                <strong>Approach 3: Redis Sorted Sets</strong>: Push delayed items into a sorted set using the target execution timestamp as the score with <code>ZADD delayed_queue &lt;timestamp&gt; &lt;msg_body&gt;</code>. Workers poll using <code>ZRANGEBYSCORE delayed_queue -inf &lt;now&gt;</code> to drain matured messages.
              </li>
            </ul>
          </section>

          <section>
            <h3>2. Priority Queue Implementation</h3>
            <p>
              A priority queue ensures high priority tasks, such as transactional payment settlements, preempt lower priority background jobs, including promotional email digests.
            </p>
            <ul>
              <li>
                <strong>Internal Ready Sub Queues</strong>: The broker maintains distinct physical sub-queues for each priority level (such as levels 0 through 9). The consumer dequeue selector always drains the highest non-empty queue first.
              </li>
              <li>
                <strong>Starvation Mitigation via Dynamic Aging</strong>: If high priority tasks arrive continuously, low priority tasks risk starvation. To mitigate this imbalance, a background process increases the priority score of messages that remain queued beyond predefined aging thresholds.
              </li>
            </ul>
          </section>

          <section>
            <h3>3. Request-Reply Pattern (RPC over Queue)</h3>
            <p>
              Asynchronous worker queues can support synchronous remote procedure calls through dedicated reply queues and correlation tracking.
            </p>
            <ol>
              <li>In RabbitMQ, the RPC client can create a temporary, exclusive reply queue, such as <code>reply-queue-xyz</code>. With SQS, use a normal response queue and manage correlation and cleanup at the application layer.</li>
              <li>The client publishes a request message to the primary <code>rpc-queue</code>, attaching a unique <code>correlation_id</code> and setting <code>reply_to=&quot;reply-queue-xyz&quot;</code>.</li>
              <li>The client pauses and listens on its dedicated reply queue.</li>
              <li>The RPC worker executes the task and publishes the response back to <code>reply-queue-xyz</code>, preserving the original <code>correlation_id</code>.</li>
              <li>The client consumes the response, matches the correlation ID to the pending request promise, and returns the result to the caller.</li>
            </ol>
          </section>

          <section>
            <h3>Related Problems and Architecture Concepts</h3>
            <p>Explore related architectures and distributed messaging fundamentals that connect directly to this design:</p>
            <ul>
              <li>
                <Link prefetch={false} href="/system-design/problems/32-distributed-message-broker" className="content-internal-link">
                  Distributed Message Broker (Kafka)
                </Link>: High throughput partitioned commit logs designed for stream retention and multi subscriber fan-out rather than ephemeral worker leases.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/28-distributed-job-scheduler" className="content-internal-link">
                  Distributed Job Scheduler
                </Link>: Scheduled workflow orchestration, cron triggering, and dependency graph execution using distributed worker clusters.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">
                  Message Queues Fundamentals
                </Link>: Queue topologies, dead letter routing, backpressure mechanisms, and consumer group mechanics.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">
                  System Design Interview Patterns
                </Link>: Core architectural patterns for decoupling asynchronous workloads, managing backpressure, and handling transient downstream failures.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads" className="content-internal-link">
                  Circuit Breaker, Retries, and Bulkheads
                </Link>: Defensive patterns to protect worker nodes and downstream databases during service degradation.
              </li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25 minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Clarify task queue vs log broker, then diagram the flow from producer through exchange and queue to worker acknowledgment (5 min)</li>
                  <li>Explain at least once delivery via visibility timeout leases and identify why workers require idempotent handling (6 min)</li>
                  <li>Cover dead letter queue routing for poison messages and priority sub-queues for segregating slow batch jobs from interactive tasks (5 min)</li>
                  <li>Sketch backpressure handling with consumer lag metrics, autoscaling worker pools, and broker credit flow control (5 min)</li>
                  <li>Staff depth: Quorum replication consensus, failover lease invalidation, and cooperative consumer rebalancing (4 min)</li>
                </ul>
              </li>
              <li>Frame the system as a decoupling architecture where producers enqueue work and workers consume at their own sustainable pace, allowing the queue buffer to absorb severe traffic spikes.</li>
              <li>Explain at least once delivery semantics where a message remains invisible during active processing under a visibility lease, returning to the ready queue if an acknowledgment is not received in time.</li>
              <li>Walk through the acknowledgment lifecycle where the worker processes the payload, submits an acknowledgment to trigger message deletion, or allows the lease to lapse upon unhandled failure so another worker can retry.</li>
              <li>Introduce dead letter queue routing for messages exceeding maximum retry thresholds, ensuring that unprocessable poison messages never block the primary processing stream.</li>
              <li>Isolate workloads by creating dedicated queues for disparate task profiles, preventing compute intensive long jobs such as video transcoding from starving short, latency sensitive tasks like transactional notification delivery.</li>
              <li>Demonstrate horizontal scaling properties where worker instances scale dynamically based on queue depth metrics without requiring sticky session routing.</li>
              <li>Highlight the critical idempotency pitfall where network drops during acknowledgment submission cause duplicate task deliveries, explaining how unique task keys and conditional database writes prevent duplicate operations like double payments or redundant emails. Consult <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">System Design Interview Patterns</Link> for standardized strategies.</li>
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
          <section>
            <h3>1. RabbitMQ vs SQS vs Kafka ⭐</h3>
            <p>
              Selecting an appropriate messaging broker depends on whether the underlying workload is task driven with individual message lifecycles or data driven with continuous event streams. An explicit comparison clarifies why traditional worker queues differ fundamentally from append only commit logs.
            </p>
            <ContentTable
              headers={["Feature Metric", "RabbitMQ", "AWS SQS", "Apache Kafka"]}
              rows={[
                { "Feature Metric": "Architecture Model", "RabbitMQ": "Smart Broker (push)", "AWS SQS": "Managed Distributed Queue (poll)", "Apache Kafka": "Durable Distributed Log (pull)" },
                { "Feature Metric": "Message Lifecycle", "RabbitMQ": "Removed from active delivery after ACK", "AWS SQS": "Removed after DeleteMessage", "Apache Kafka": "Retained on disk for retention window" },
                { "Feature Metric": "Max Throughput", "RabbitMQ": "Illustrative target, benchmark by workload", "AWS SQS": "Horizontally scalable within AWS service quotas", "Apache Kafka": "1M+ msg/sec is an illustrative scale target" },
                { "Feature Metric": "Routing Capabilities", "RabbitMQ": "Rich exchange routing", "AWS SQS": "Queue and message attributes", "Apache Kafka": "Partition key based routing" },
                { "Feature Metric": "Priority Support", "RabbitMQ": "Classic 0-255, quorum 0-31 in 4.3+", "AWS SQS": "No native scheduling", "Apache Kafka": "No" },
                { "Feature Metric": "Message Replay", "RabbitMQ": "No", "AWS SQS": "No", "Apache Kafka": "Yes (seek consumer offset) ⭐" },
                { "Feature Metric": "Consumer Parallelism", "RabbitMQ": "Many concurrent consumers, bounded by broker and queue capacity", "AWS SQS": "Large concurrency within service quotas", "Apache Kafka": "Bounded by partition count per group" }
              ]}
            />
          </section>

          <section>
            <h3>2. Worker Queue vs. Event Log (Kafka)</h3>
            <p>
              Contrasting the architectural invariants between task oriented queues and immutable event logs highlights trade-offs in consumer tracking, scaling, and retention.
            </p>
            <ContentTable
              headers={["Architectural Dimension", "Worker Queue (RabbitMQ / SQS)", "Event Log (Kafka)"]}
              rows={[
                { "Architectural Dimension": "Mental Model", "Worker Queue (RabbitMQ / SQS)": "Shared Task List / Inbox", "Event Log (Kafka)": "Immutable Event Ledger" },
                { "Architectural Dimension": "Consumer Progress", "Worker Queue (RabbitMQ / SQS)": "Broker tracks individual message state", "Event Log (Kafka)": "Consumer maintains its own offset pointer" },
                { "Architectural Dimension": "Scale-out Parallelism", "Worker Queue (RabbitMQ / SQS)": "Scale consumers within broker or service quotas", "Event Log (Kafka)": "Consumers beyond the partition count remain idle" },
                { "Architectural Dimension": "Storage Characteristics", "Worker Queue (RabbitMQ / SQS)": "Transient. Bounded by active backlog.", "Event Log (Kafka)": "Durable. Grows with retention limits." }
              ]}
            />
          </section>

          <section>
            <h3>3. Credit Based Flow Control (Backpressure)</h3>
            <p>
              To protect the broker and workers from memory exhaustion under heavy traffic spikes, modern messaging systems enforce a multi-layered backpressure hierarchy:
            </p>
            <ol>
              <li><strong>Level 1: Consumer Prefetch Limits</strong>: The broker restricts in flight unacknowledged deliveries to a configured quota per worker before requiring explicit acknowledgments.</li>
              <li><strong>Level 2: Connection Throttling</strong>: If an individual worker stops acknowledging deliveries or lags significantly, the broker temporarily pauses reading bytes from that worker TCP socket.</li>
              <li><strong>Level 3: Broker Memory Threshold Alarms</strong>: In this RabbitMQ oriented example, an illustrative policy can suspend new publishing when broker memory exceeds a configured threshold such as 40% of physical RAM while consumers continue draining work.</li>
              <li><strong>Level 4: Broker Disk Low-Watermark Alarms</strong>: In this RabbitMQ oriented example, an illustrative policy can block new publishes when free disk space falls below a configured floor such as 50 MB to preserve capacity for pending queue data and broker logs.</li>
            </ol>
          </section>
        </div>
      ),
    },
  ],
};
