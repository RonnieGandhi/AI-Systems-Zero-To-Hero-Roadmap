import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, messageStatesAscii, messageSchemaAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";

export const content: ProblemContent = {
  slug: "31-distributed-worker-queue",
    category: "infrastructure",
  difficulty: "medium",
  companies: ["Amazon","Microsoft","Uber","Stripe"],
  relatedConcepts: ["17-message-queues-fundamentals","31-system-design-interview-patterns","25-circuit-breaker-retries-and-bulkheads","04-scaling-0-to-1m-users"],
  seniorDepth: {
  "slug": "31-distributed-worker-queue",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch25": "Kafka-adjacent problem — interviewers expect delivery semantics (at-most/at-least/exactly-once), consumer groups, offset management, ISR, DLQ, and backpressure. Draw the produce→consume flow.",
    "arch50": "Add partition rebalancing, consumer lag monitoring, idempotent producers, and transactional consume-process-produce.",
    "arch75": "Staff: compare with SQS/RabbitMQ, discuss min.insync.replicas trade-offs, and rebalance storm during deploy."
  },
  "preamble": {
    "prompt": "Design a distributed worker queue system where producers enqueue tasks and worker pools consume and process them. Support consumer groups for parallel processing, configurable delivery guarantees, dead letter queues for poison messages, and backpressure when consumers fall behind.",
    "clarifyingQuestions": [
      {
        "question": "At-most-once, at-least-once, or exactly-once delivery?",
        "why": "Determines offset commit timing, idempotency requirements, and complexity."
      },
      {
        "question": "Message ordering — global, per-partition, or none?",
        "why": "Ordering requires single consumer per partition; relax ordering for higher parallelism."
      },
      {
        "question": "What's the message size and throughput?",
        "why": "1 KB × 1M/sec vs 1 MB × 1K/sec drives partition count and storage design."
      },
      {
        "question": "Processing time per message — ms or hours?",
        "why": "Long processing needs visibility timeout (SQS) or pause/resume (Kafka consumer pause)."
      }
    ],
    "inScope": [
      "Consumer groups and partition assignment",
      "Delivery semantics (at-least-once default)",
      "Offset tracking and commit strategies",
      "In-Sync Replicas (ISR) for durability",
      "Dead Letter Queue (DLQ) for failed messages",
      "Backpressure when consumer lag grows"
    ],
    "outOfScope": [
      "Full Kafka broker internals (log segments, controller election)",
      "Stream processing (Flink) — mention as downstream",
      "Building a new consensus protocol"
    ],
    "assumptions": [
      "10M messages/day, 50K messages/sec peak",
      "At-least-once delivery with idempotent consumers",
      "Per-partition ordering required",
      "Max message size: 1 MB; typical: 2 KB"
    ]
  },
  "probes": [
    {
      "question": "Explain the three delivery semantics and how to implement each.",
      "answer": "At-most-once: commit offset BEFORE processing. Message may be lost on consumer crash after commit but before process. Use for metrics/logs where loss is OK. At-least-once: process THEN commit offset. Message may be reprocessed on crash after process but before commit. Default for most systems — requires idempotent consumer. Exactly-once: transactional — offset commit and side effect in same transaction (Kafka transactions: consume → process → produce → commit offsets atomically). Or: idempotent consumer + dedup store. Exactly-once is expensive — use at-least-once + idempotency key for 95% of cases.",
      "level": "staff"
    },
    {
      "question": "How do consumer groups work?",
      "answer": "Consumer group = logical pool of workers sharing load. Each partition assigned to exactly one consumer in group (1:1 mapping). Scale consumers up to partition count — beyond that, excess consumers idle. Rebalance: when consumer joins/leaves, partitions reassigned (Range or Cooperative-Sticky assignor). Cooperative rebalance (Kafka 2.4+): only moves affected partitions — avoids stop-the-world. Consumer group coordinator (broker) tracks membership via heartbeats. Max.poll.interval.ms: if processing takes too long between polls, consumer kicked → rebalance. Rule: partitions ≥ consumer count for full utilization; typical: 2-3× more partitions than consumers for rebalance headroom.",
      "level": "senior"
    },
    {
      "question": "What is ISR and why does it matter for durability?",
      "answer": "In-Sync Replicas: followers that have caught up to leader's high watermark. Producer acks=all waits for all ISR members to persist before acknowledging. min.insync.replicas=2: if ISR drops below 2, producer gets NotEnoughReplicasException — prefer unavailability over data loss. Trade-off: acks=1 (leader only) = faster but lose data if leader dies before replication. acks=all + min.insync.replicas=2 = no data loss on single broker failure. unclean.leader.election.enable=false: never promote out-of-sync follower to leader (prevents data loss, may cause unavailability). For worker queue: acks=all for task messages; acks=1 acceptable for telemetry.",
      "level": "senior"
    },
    {
      "question": "How do offsets work and when should you commit?",
      "answer": "Offset = pointer to last consumed message per partition. Stored in __consumer_offsets topic (Kafka) or external store (DynamoDB for Kinesis). Auto-commit (enable.auto.commit=true): commit every 5s — simple but may double-process on crash. Manual commit: commit after successful processing — at-least-once guarantee. Commit sync vs async: sync blocks until broker acks; async faster but may commit out of order. Best practice: process batch → commit offset for entire batch atomically. Never commit before processing unless at-most-once is intentional. Reset offset: for replay, set to earliest/latest/specific — dangerous in production without consumer group rename.",
      "level": "senior"
    },
    {
      "question": "When and how do you use a Dead Letter Queue?",
      "answer": "DLQ: separate topic/queue for messages that fail processing after N retries (typically 3-5). Flow: consumer catches exception → retry with exponential backoff → after max retries, publish to DLQ with original headers + error metadata. DLQ consumer: manual review, fix, and replay (or discard). Prevents poison message from blocking partition (infinite retry loop). Monitor DLQ depth — alert if > 0 sustained. Include: original topic, partition, offset, error message, retry count, timestamp. Replay: read DLQ → fix root cause → republish to original topic. SQS: maxReceiveCount + redrive policy. Kafka: custom retry topic + DLQ topic pattern.",
      "level": "senior"
    },
    {
      "question": "Consumer lag is growing — how do you apply backpressure?",
      "answer": "Backpressure: slow down producer when consumer can't keep up. Mechanisms: (1) Consumer-side: pause partition consumption (Kafka consumer.pause()) — stops fetching but keeps assignment. (2) Producer-side: rate limit based on consumer lag metric (lag > 1M → reject/throttle new messages). (3) Queue depth alert → scale consumers horizontally (add instances up to partition count). (4) Drop low-priority messages (shed load) if lag exceeds SLA. (5) Increase partitions + consumers (requires repartitioning — one-time operation). Monitor: consumer_lag per partition, consumer_lag_max, records-lag-max. Alert: lag > 100K or growing > 10K/min. Root cause: slow processing (optimize), under-provisioned consumers (scale), or producer spike (throttle).",
      "level": "staff"
    },
    {
      "question": "Rebalance storm during deploy — how do you prevent it?",
      "answer": "Problem: rolling deploy kills consumers one-by-one → 50 rebalances in 10 min → stop-the-world processing gaps. Mitigations: (1) Cooperative-sticky assignor: only reassigns affected partitions. (2) Static membership (group.instance.id): consumer rejoins same identity → no rebalance on restart. (3) Increase session.timeout.ms + graceful shutdown (consumer.wakeup() → finish current batch → leave group). (4) Deploy during low traffic. (5) Blue-green consumer groups: new group processes new topic version, cutover when caught up. Worst case: Range assignor + rolling deploy = every partition moves on every restart — never use Range in production.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Simple queue (SQS/RabbitMQ)",
      "description": "Single queue, multiple workers pull messages. Visibility timeout for at-least-once. DLQ after 3 retries. No ordering guarantee.",
      "components": [
        "SQS/RabbitMQ",
        "Worker pool",
        "Visibility timeout",
        "DLQ",
        "CloudWatch lag metrics"
      ],
      "trigger": "Need per-key ordering and higher throughput than SQS (3K msg/sec limit)"
    },
    {
      "phase": "Phase 2 — Partitioned log (Kafka-style)",
      "description": "Topics with partitions for parallelism. Consumer groups with cooperative rebalance. Manual offset commit. ISR with acks=all. Idempotent producers.",
      "components": [
        "Kafka",
        "Consumer groups",
        "Manual offset commit",
        "ISR",
        "Idempotent producer",
        "DLQ topic"
      ],
      "trigger": "Consumer lag during peak; need backpressure and autoscaling"
    },
    {
      "phase": "Phase 3 — Managed streaming with autoscaling",
      "description": "Autoscaling consumer groups based on lag. Transactional consume-process-produce for exactly-once. Schema registry for message evolution. Cross-region replication for DR.",
      "components": [
        "Lag-based autoscaling",
        "Kafka transactions",
        "Schema registry",
        "MirrorMaker DR",
        "Backpressure API"
      ],
      "trigger": "Exactly-once required for billing events; cross-region disaster recovery"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Message delivery latency (produce to consume)",
        "target": "< 5s p99",
        "rationale": "Queue exists to decouple — not add minutes of delay"
      },
      {
        "metric": "Consumer lag",
        "target": "< 10K messages sustained",
        "rationale": "Growing lag = processing falling behind"
      },
      {
        "metric": "DLQ rate",
        "target": "< 0.01% of messages",
        "rationale": "Higher = poison messages or systemic processing bug"
      },
      {
        "metric": "Data loss rate",
        "target": "0%",
        "rationale": "acks=all + min.insync.replicas=2 — non-negotiable for tasks"
      }
    ],
    "incidents": [
      {
        "scenario": "Poison message blocks partition processing",
        "detection": "Single partition lag growing; consumer logs show repeated exception on same offset",
        "mitigation": "Skip to next offset (manual intervention); route to DLQ; fix consumer bug; replay from DLQ after fix"
      },
      {
        "scenario": "Consumer group rebalance storm during deploy",
        "detection": "Rebalance events > 20/min; processing pauses; lag spike",
        "mitigation": "Switch to cooperative-sticky assignor; enable static membership; increase session timeout; pause deploy, investigate"
      },
      {
        "scenario": "Broker failure with acks=1 — message loss detected",
        "detection": "Producer acks received but message missing from topic; broker died before replication",
        "mitigation": "Upgrade to acks=all; set min.insync.replicas=2; audit unclean leader election settings; replay from producer logs if available"
      }
    ],
    "costDrivers": [
      "Storage: retention × message size × throughput (7-day retention at 50K msg/sec ≈ 60 TB)",
      "Consumer compute: scales with lag — dominant during catch-up",
      "Cross-AZ replication bandwidth for ISR"
    ],
    "multiRegion": "Single-region consumer groups initially. Cross-region: MirrorMaker replicates topics; consumers in DR region process from replica (lag acceptable for DR). Active-active requires careful offset management — avoid dual-processing. Failover: redirect producers to DR cluster; consumers start from committed offsets on DR."
  }
} as any,
  title: "Design a Distributed Worker Queue (RabbitMQ / SQS)",
  order: 31,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by clarifying task-queue semantics with your interviewer: messages are deleted after ACK, not retained like a log. You&apos;ll want enqueue/dequeue with at-least-once delivery, visibility timeout, and a DLQ for poison messages — then confirm whether priority, delay, and rich routing are in scope.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: ask whether they mean RabbitMQ/SQS-style task queues or Kafka-style logs — that choice changes half your design.</p>
          </div>
        <ul>
          <li><strong>Enqueue messages</strong>: Producers publish messages to named queues via exchanges/routers.</li>
          <li><strong>Dequeue & process</strong>: Workers receive messages, process them, and send an ACK; the message is <strong>deleted permanently</strong> after ACK.</li>
          <li><strong>At-least-once delivery</strong>: Unacknowledged messages are automatically redelivered to prevent data loss.</li>
          <li><strong>Visibility timeout</strong>: When a worker retrieves a message, it becomes hidden from other workers for a configurable window; if no ACK is received before timeout, it becomes visible again.</li>
          <li><strong>Dead Letter Queue (DLQ)</strong>: Messages that fail processing N times are moved to a DLQ for offline analysis and debugging.</li>
          <li><strong>Delay queues</strong>: Messages can be scheduled to become visible to consumers only after a configurable delay (up to 15 mins).</li>
          <li><strong>Priority queues</strong>: Higher-priority messages (0-9 range) are processed before lower-priority ones.</li>
          <li><strong>Message TTL</strong>: Messages automatically expire and are discarded if not consumed within a specified Time-To-Live window.</li>
          <li><strong>Fan-out (pub/sub)</strong>: One published message can be replicated to multiple bound queues via exchange routing.</li>
          <li><strong>Flexible Routing</strong>: Support content-based routing (direct routing keys, wildcard topics, headers, or fan-out broadcasts).</li>
          <li><strong>Request-Reply (RPC)</strong>: Support synchronous-over-async communication using correlation IDs and temporary reply queues.</li>
          <li><strong>Strict FIFO ordering</strong>: Optional strict ordering within a message group (using group IDs) with automatic deduplication.</li>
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
          <p>Your interviewer will probe durability and what happens when workers crash mid-processing. Call out HA early — if the queue blocks, every downstream pipeline stops.</p>
        <ul>
          <li><strong>Durability</strong>: Messages must survive broker node crashes (persisted to disk WAL and replicated across a quorum).</li>
          <li><strong>High Availability</strong>: 99.99% availability: queue blocks or downtime disrupts entire application processing pipelines.</li>
          <li><strong>Throughput</strong>: 50K–100K msg/sec per node for active-memory queues (RabbitMQ) and virtually infinite with auto-sharding (SQS).</li>
          <li><strong>Low Latency</strong>: Sub-5 ms p99 latency for in-memory broker operations; sub-20 ms for managed REST-based queues.</li>
          <li><strong>Horizontal Scalability</strong>: Dynamically add nodes to increase storage capacity, message routing, and concurrent worker processing limits.</li>
          <li><strong>Message Deduplication</strong>: Near-exactly-once within a deduplication window (at-least-once transport + dedup IDs on consumers).</li>
          <li><strong>Backpressure Flow Control</strong>: Credit-based flow control to prevent workers from being overwhelmed (push model) and broker protection limits.</li>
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
          <p>Task-queue storage is transient — size in-flight backlog and network bandwidth, not years of retained logs. Peak msg/sec and average message size tell you how many broker nodes you need.</p>
          <ContentTable
            headers={["Metric", "Value"]}
            rows={[
              { "Metric": "Messages / day", "Value": "5 Billion" },
              { "Metric": "Messages / sec (avg)", "Value": "~58,000 / sec" },
              { "Metric": "Messages / sec (peak)", "Value": "200,000 / sec" },
              { "Metric": "Average message size", "Value": "2 KB" },
              { "Metric": "Network throughput (avg)", "Value": "116 MB/s" },
              { "Metric": "Network throughput (peak)", "Value": "400 MB/s" },
              { "Metric": "Average time-in-queue", "Value": "50 ms (real-time) to 5 min (batch queues)" },
              { "Metric": "Active distinct queues", "Value": "50,000" },
              { "Metric": "Workers / consumers", "Value": "200,000" },
              { "Metric": "In-flight messages (unACKed)", "Value": "58K × 30s = ~1.74 Million" },
              { "Metric": "Storage (1-day backlog worst-case)", "Value": "5B × 2 KB = 10 TB (Transient Storage)" },
            ]}
          />
          <CodeBlock language="text" code={`Key Design Distinction from Kafka:
Storage in worker queues is TRANSIENT. Messages are deleted immediately upon successful ACK. 
Thus, steady-state storage requirements are extremely small (just pending + in-flight messages),
never scaling to petabytes of historical logs.`} />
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
            Walk the diagram as a task pipeline, not an event log. This article covers <strong>task queues</strong> (RabbitMQ/SQS): messages are deleted after ACK and routing is rich (exchanges, priorities). <strong>#32 Kafka Broker</strong> is the durable log model — replay, partition-ordered streams, and consumer offsets. Pick this article for job workers; pick Kafka for event sourcing and stream processing.
          </p>
          <p>
            We route producer traffic through exchanges into named queues; workers pull or receive pushed messages, process them, and ACK to delete. Unlike a log, the broker tracks per-message lease state across four layers: producers, exchange/router, queue store, and worker pool.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: when they ask about exactly-once, say at-least-once + idempotency keys covers 95% of cases — reserve transactions for billing.</p>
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
          <p>Next we unpack each layer. Start with routing, then queue internals and visibility timeout — that&apos;s where most interview depth lands.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: a poison message blocking one partition is a classic incident — mention DLQ + skip offset as the ops playbook.</p>
          </div>
          <section>
            <p>I&apos;d open here: producers never send directly to a queue in the RabbitMQ model.</p>
            <h3>1. Exchange / Router: Message Routing (RabbitMQ model) ⭐</h3>
            <p>
              Producers never send messages directly to a queue. Instead, they publish messages to an <strong>Exchange</strong>, which 
              routes the messages to one or more queues based on <strong>Bindings</strong> and a <strong>Routing Key</strong>.
            </p>
            <ContentTable
              headers={["Exchange Type", "Routing Mechanics", "Common Use Case"]}
              rows={[
                {
                  "Exchange Type": "Direct",
                  "Routing Mechanics": "Routes to queues whose binding key exactly matches the message routing key (1-to-1).",
                  "Common Use Case": "routing_key='order.created' → queue 'order-processing'"
                },
                {
                  "Exchange Type": "Fanout",
                  "Routing Mechanics": "Routes to ALL bound queues, ignoring the routing key (broadcast / pub-sub).",
                  "Common Use Case": "order.created → queues 'email', 'sms-notification', and 'analytics-pipeline'"
                },
                {
                  "Exchange Type": "Topic",
                  "Routing Mechanics": "Matches routing keys using wildcards: * (matches exactly one word) and # (matches zero or more words).",
                  "Common Use Case": "binding 'order.*.shipped' matches 'order.us.shipped'; 'order.#' matches 'order.eu.west.processed'"
                },
                {
                  "Exchange Type": "Headers",
                  "Routing Mechanics": "Routes based on message header attributes rather than routing keys. Support 'x-match=all' or 'any'.",
                  "Common Use Case": "Route pdf parsing tasks based on header key 'x-type=pdf' directly to specialized workers."
                }
              ]}
            />
          </section>

          <section>
            <p>Once routing is clear, walk through what the broker tracks for every in-flight message.</p>
            <h3>2. Queue Lifecycle & Internals ⭐</h3>
            <p>
              Unlike Kafka's append-only model, a worker queue manages individual state for each message. The broker maintains 
              several internal structures per queue:
            </p>
            <ul>
              <li><strong>Ready List</strong>: A FIFO list (or priority binary heap) of messages that are waiting to be dispatched to workers.</li>
              <li><strong>Unacked Map</strong>: A hash map tracking active worker leases: <code>Map&lt;delivery_tag → {'{'}message, consumer, expiry_time{'}'}&gt;</code>.</li>
              <li><strong>Delayed Set</strong>: A sorted set ordered by <code>visible_after</code> timestamp, managed via a timer wheel or min-heap.</li>
              <li><strong>DLQ</strong>: A separate fallback queue for messages that have failed processing more than the threshold limit.</li>
            </ul>
            <AsciiDiagram diagram={messageStatesAscii} />
          </section>

          <section>
            <h3>3. Storage Engine: Handling Random Deletes</h3>
            <p>
              Because messages are deleted instantly upon ACK, storage engines must handle <strong>random deletes</strong> efficiently. 
              This prevents append-only performance degradation and database fragmentation.
            </p>
            <ul>
              <li>
                <strong>RabbitMQ (Classic Queues)</strong>: Keep messages in memory. If memory usage gets too high, the broker pages messages to disk. 
                ACKs trigger lazy deletes on disk, causing file fragmentation that requires garbage collection.
              </li>
              <li>
                <strong>RabbitMQ (Quorum Queues) ⭐</strong>: Raft consensus-based replicated WAL. Messages are appended to the WAL. ACKs are also appended 
                as tombstone records. Segments are compacted and deleted once all messages inside a segment are ACKed.
              </li>
              <li>
                <strong>SQS-style (Distributed Hash + Storage)</strong>: Standard distributed database layout where messages are entries.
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
            <p>This is the mechanism interviewers probe hardest — explain the lease step by step.</p>
            <h3>4. Visibility Timeout: The Core Mechanism ⭐</h3>
            <p>
              This mechanism is the core protocol that achieves at-least-once delivery without heavy distributed transactions.
            </p>
            <ol>
              <li>A consumer calls <code>ReceiveMessage</code>. The broker scans and retrieves a message (e.g., <code>M1</code>).</li>
              <li>The broker updates <code>M1.visible_after = now() + visibility_timeout</code> (e.g., 30 seconds) and moves it to the Unacked Map.</li>
              <li>The message is hidden from all other concurrent consumers during this 30-second lease.</li>
              <li>If the worker processes successfully, it calls <code>DeleteMessage(M1)</code>. The broker deletes the message from storage and memory.</li>
              <li>If the worker crashes, the lease expires (<code>now() &gt; visible_after</code>). The message is automatically moved back to the Ready List.</li>
            </ol>
            <CodeBlock language="text" code={`Best Practice Tuning:
Always set the visibility timeout to 2-3x the expected message processing time.
- Too short (e.g. 5s for a 10s task): Leads to duplicate processing.
- Too long (e.g. 10m for a 1s task): Node crashes lead to a 10-minute wait before retry.`} />
          </section>

          <section>
            <h3>5. Message Lifecycle Walkthrough</h3>
            <ol>
              <li>A producer publishes a message to an exchange with a routing key.</li>
              <li>The exchange validates bindings and routes the message to appropriate queues.</li>
              <li>The broker persists the message (Quorum WAL write + replication).</li>
              <li>The broker sends a "publisher confirm" ACK back to the producer.</li>
              <li>The broker pushes the message to an idle worker (RabbitMQ) or awaits a long poll (SQS).</li>
              <li>The message status changes to IN-FLIGHT, making it invisible to other workers.</li>
              <li>The worker processes the task.</li>
              <li>
                The worker sends an ACK → Broker deletes the message permanently. 
                If the worker fails, it sends a NACK → message is requeued immediately. 
                If it crashes → visibility timeout expires and the message is requeued.
              </li>
              <li>If the delivery attempt count exceeds N, the broker moves the message to the DLQ.</li>
            </ol>
          </section>

          <section>
            <h3>6. Replication Mechanics</h3>
            <ul>
              <li>
                <strong>Classic Mirrored Queues (Legacy)</strong>: Replicates everything to all mirrors. 
                It suffers from write amplification and is vulnerable to network partition split-brain issues.
              </li>
              <li>
                <strong>Quorum Queues (Raft) ⭐</strong>: Each queue is a Raft consensus group (majority-based replication). 
                Producers write to the leader node, which replicates to a majority of followers before acknowledging the write. 
                Raft guarantees a single leader, eliminating split-brains and providing bulletproof durability.
              </li>
            </ul>
          </section>

          <section>
            <h3>7. Push vs Pull Delivery Models</h3>
            <ul>
              <li>
                <strong>RabbitMQ (Push-First)</strong>: Consumers connect and register. The broker pushes messages to consumers up to a configured 
                <code>prefetch_count</code> limit. This guarantees ultra-low sub-millisecond latencies, but requires active backpressure.
              </li>
              <li>
                <strong>SQS (Pull / Long-Polling)</strong>: Consumers poll the queue with a wait time (up to 20 seconds). 
                If no messages are available, the broker holds the connection open, reducing empty responses. Highly scalable for serverless architectures.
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
          <p>Sketch producer and consumer APIs to show you understand the ACK/lease contract. Below are both SQS-style pull and RabbitMQ-style push patterns.</p>
          <section>
            <h3>Producer API (SQS-style / HTTP REST)</h3>
            <CodeBlock language="javascript" code={`// Publish message
POST /queue/orders?Action=SendMessage
{
  "MessageBody": "{'order_id': 99, 'user_id': 123}",
  "DelaySeconds": 0,
  "MessageAttributes": {
    "x-priority": { "DataType": "Number", "StringValue": "9" }
  },
  "MessageDeduplicationId": "dedup-order-99",
  "MessageGroupId": "user-123"
}
// Response: { "MessageId": "uuid-123-abc", "MD5OfMessageBody": "..." }`} />
          </section>

          <section>
            <h3>Producer API (RabbitMQ-style / AMQP)</h3>
            <CodeBlock language="typescript" code={`channel.confirmSelect(); // Enable publisher confirms
channel.basicPublish(
  "order-exchange",      // Exchange
  "order.created",       // Routing Key
  Buffer.from(payload),  // Message Body
  {
    deliveryMode: 2,     // 2 = Persistent (durable)
    priority: 9,         // Priority 0-9
    expiration: "60000", // Message TTL in milliseconds
    correlationId: "rpc-req-456",
    replyTo: "rpc-reply-queue"
  }
);`} />
          </section>

          <section>
            <h3>Consumer API (SQS-style / Pull)</h3>
            <CodeBlock language="javascript" code={`// 1. Long poll for messages
POST /queue/orders?Action=ReceiveMessage&MaxNumberOfMessages=10&WaitTimeSeconds=20
// Response: messages[] with receiptHandle

// 2. Acknowledge (ACK) and delete message
POST /queue/orders?Action=DeleteMessage
{
  "ReceiptHandle": "opaque-lease-token-xyz-123"
}

// 3. Extend processing lease
POST /queue/orders?Action=ChangeMessageVisibility
{
  "ReceiptHandle": "opaque-lease-token-xyz-123",
  "VisibilityTimeout": 60 // extend for another 60s
}`} />
          </section>

          <section>
            <h3>Consumer API (RabbitMQ-style / Push)</h3>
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
        channel.reject(msg, false); // Send to DLQ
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
          <p>
            Unlike event logs, which only store record arrays and offsets, the broker's storage must maintain comprehensive 
            lease metadata, attempt counters, and priority metrics for every message.
          </p>
          <AsciiDiagram diagram={messageSchemaAscii} />
          
          <section>
            <h3>Control Plane Metadata (ZooKeeper/KRaft Configs)</h3>
            <CodeBlock language="json" code={`// GET /queues/orders/config
{
  "queue_name": "orders",
  "created_timestamp": 1710000000,
  "config": {
    "visibility_timeout_sec": 30,
    "max_receive_count": 5,
    "dead_letter_queue_target": "orders-dlq",
    "retention_period_sec": 345600, // 4 days
    "delay_seconds": 0,
    "max_message_bytes": 262144, // 256 KB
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
              { "Potential Failure": "Message Loss in Transit", "System Solution Design": "Publisher confirms require the broker to safely persist and replicate a message before sending an ACK to the producer. UnACKed writes are retried." },
              { "Potential Failure": "Worker Node Crashes", "System Solution Design": "The visibility timeout lease expires, causing the message to become visible in the Ready List again. Another worker automatically fetches it." },
              { "Potential Failure": "Poison Message (Infinite Loop)", "System Solution Design": "The broker increments 'receive_count'. Once 'receive_count > max_receive_count', the message is immediately routed to the DLQ, unblocking the queue." },
              { "Potential Failure": "Network Partitions", "System Solution Design": "Raft quorum prevents split-brain. The minority partition pauses writes, while the majority partition continues processing." },
              { "Potential Failure": "Worker Queue Overflow", "System Solution Design": "Lazy queues page messages to disk aggressively to preserve RAM. Dynamic horizontal scale-out increases consumer processing capacity." }
            ]}
          />

          <section>
            <h3>1. Publisher Confirms: Absolute Zero Data Loss ⭐</h3>
            <p>
              Producers should never assume a sent message is safe. By default, standard publishers are asynchronous and fire-and-forget.
              <strong>Publisher Confirms</strong> guarantee message delivery.
            </p>
            <ol>
              <li>The producer puts the channel into confirm mode.</li>
              <li>The producer publishes a batch of messages.</li>
              <li>The broker receives, writes to WAL, replicates to a majority of quorum nodes, and only then returns a confirm ACK.</li>
              <li>If the broker fails before replicating, no ACK is sent. The producer's timeout fires, triggering a resend to the newly elected leader.</li>
            </ol>
          </section>

          <section>
            <h3>2. Race Condition: Double Processing (Visibility Timeout Race) ⭐</h3>
            <p>
              If a worker takes longer than the visibility timeout to process a message, a race condition occurs, 
              leading to duplicate processing and data inconsistency.
            </p>
            <CodeBlock language="text" code={`Visibility Timeout Race Timeline:
  T=0s:  Worker A retrieves message M1. visible_after = T + 30s. M1 is now invisible.
  T=25s: Worker A is still processing M1 due to a slow database call or GC pause.
  T=30s: M1's visibility timeout expires. M1 is marked as READY and visible again.
  T=31s: Worker B polls the queue, retrieves M1, and begins processing.
  T=35s: Worker A finishes processing and calls DeleteMessage(receipt_handle_A).
  T=36s: Worker B finishes processing and calls DeleteMessage(receipt_handle_B).

Result: The message M1 is processed TWICE!`} />
            <p><strong>Solutions:</strong></p>
            <ul>
              <li>
                <strong>ChangeMessageVisibility (Heartbeat) ⭐</strong>: The worker starts a background heartbeat thread. 
                Every 20 seconds during processing, it sends a heartbeat to extend the visibility timeout for another 30 seconds.
              </li>
              <li>
                <strong>Idempotency Layer ⭐</strong>: The consumer must use the message ID as an idempotency key. 
                It wraps database side effects in a conditional write or unique constraint check:
                <code>INSERT INTO processed_tasks (msg_id) VALUES (M1) ON CONFLICT DO NOTHING</code>.
              </li>
              <li>
                <strong>Receipt Handle Invalidation</strong>: SQS invalidates receipt handles when a message is redelivered. 
                When Worker B retrieves M1, Worker A's old receipt handle becomes invalid. Worker A's delete request will fail, 
                alerting the worker to abort or rollback.
              </li>
            </ul>
          </section>

          <section>
            <h3>3. Consumer Prefetch Starvation</h3>
            <p>
              Under a push model, if the broker pushes too many messages to a slow consumer, other idle consumers will starve, 
              severely degrading system throughput.
            </p>
            <CodeBlock language="text" code={`Scenario: Queue has 1000 tasks. Prefetch count is set to 200.
Consumer A is a slow node. Consumer B is a fast node.
- Broker pushes 200 tasks to Consumer A. Consumer A is now busy for 200 seconds.
- Broker pushes 200 tasks to Consumer B. Consumer B finishes in 5 seconds and is now idle.
- Consumer B is starving, while Consumer A has 195 tasks sitting in its memory buffer!

Fix: Keep the prefetch_count small (e.g. 10). This ensures fair work distribution.`} />
          </section>

          <section>
            <h3>4. FIFO Queue Head-of-Line (HoL) Blocking</h3>
            <p>
              Strict ordering requires messages within a group to be processed sequentially. If one message fails or processes slowly, 
              it blocks all subsequent messages in that group.
            </p>
            <ul>
              <li><strong>Cause</strong>: Group ID clustering. If all messages use <code>group_id="all-orders"</code>, the queue acts as a single thread.</li>
              <li><strong>Fix</strong>: Use highly fine-grained message group IDs (e.g. <code>group_id="order-id-xyz"</code>). This allows messages 
              across different groups to scale out in parallel, while enforcing sequential processing only for related actions.</li>
            </ul>
          </section>

          <section>
            <h3>5. Redelivery Storm After Broker Restart</h3>
            <p>
              When a broker crashes and restarts, all in-flight messages (e.g. 20,000 tasks) instantly expire and become visible at the same time. 
              This causes a huge redelivery storm, flooding workers and potentially causing cascading out-of-memory crashes.
            </p>
            <ul>
              <li><strong>Broker Staggering ⭐</strong>: On startup, the broker does not make all expired messages visible instantly. 
              Instead, it staggers them (e.g., releasing 100 messages per second).</li>
              <li><strong>Token Bucket Rate-Limiting</strong>: Consumers limit their own message ingestion rates, decoupling fetch rates from queue depth.</li>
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
                <strong>Approach 1: Visibility Expiry</strong>: Write the message with <code>visible_after = now() + delay_seconds</code>. 
                A cron scanner or background thread continuously polls the min-heap to push active messages to the ready queue. Highly accurate but scales poorly with high queue depths.
              </li>
              <li>
                <strong>Approach 2: Hierarchical Timer Wheels ⭐</strong>: An O(1) scheduling structure. The broker maintains tiered circular arrays 
                representing seconds, minutes, and hours. Ticks advance the wheel, dispatching scheduled messages instantly with zero query overhead.
              </li>
              <li>
                <strong>Approach 3: Redis Sorted Sets</strong>: Push delayed items to a sorted set using the target timestamp as the score: 
                <code>ZADD delayed_queue &lt;timestamp&gt; &lt;msg_body&gt;</code>. Workers poll using 
                <code>ZRANGEBYSCORE delayed_queue -inf &lt;now&gt;</code> to fetch matured messages.
              </li>
            </ul>
          </section>

          <section>
            <h3>2. Priority Queue Implementation</h3>
            <p>
              A priority queue ensures high-priority tasks (e.g. transactional payments) bypass lower-priority ones (e.g. promo emails).
            </p>
            <ul>
              <li>
                <strong>Internal Ready Sub-Queues</strong>: The broker maintains distinct physical sub-queues for each priority level (e.g. Priority 1-10). 
                The consumer dequeue selector always drains the highest non-empty queue first.
              </li>
              <li>
                <strong>Starvation Mitigation (Aging)</strong>: If high-priority tasks keep arriving, low-priority tasks will starve. 
                To mitigate this, a background worker increases the priority of messages that have been in the queue for too long.
              </li>
            </ul>
          </section>

          <section>
            <h3>3. Request-Reply Pattern (RPC over Queue)</h3>
            <p>
              Enables synchronous remote procedure calls over asynchronous worker queues.
            </p>
            <ol>
              <li>The RPC client creates a temporary, exclusive reply queue: <code>reply-queue-xyz</code>.</li>
              <li>The client publishes a request message to the <code>rpc-queue</code>, attaching a unique <code>correlation_id</code> and <code>reply_to="reply-queue-xyz"</code>.</li>
              <li>The client blocks and listens on the reply queue.</li>
              <li>The RPC server processes the message and publishes the response back to <code>reply-queue-xyz</code>, preserving the original <code>correlation_id</code>.</li>
              <li>The client receives the response, matches the correlation ID, and returns the result.</li>
            </ol>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Clarify task queue vs log broker, then draw produce → exchange → queue → worker ACK (5 min)</li>
                <li>Explain at-least-once delivery via visibility timeout and when workers must be idempotent (6 min)</li>
                <li>Cover DLQ routing for poison messages and priority queues for slow vs fast jobs (5 min)</li>
                <li>Sketch backpressure: consumer lag metrics, scale workers, and broker flow control (5 min)</li>
                <li>Staff only: ISR, offset commit timing, and cooperative rebalance during deploys (4 min)</li>
              </ul>
            </li>
              <li>Frame as a decoupling problem: producers enqueue work, workers pull at their own pace — the queue absorbs traffic spikes.</li>
              <li>Explain at-least-once delivery: message stays invisible during processing (visibility timeout), returns to queue if not acked in time.</li>
              <li>Design the ack flow: worker processes {'\u2192'} deletes or acks message {'\u2192'} on failure, message reappears after visibility timeout expires.</li>
              <li>Introduce dead-letter queue (DLQ) for messages that exceed max retry count — prevents poison pills from blocking the main queue.</li>
              <li>Discuss priority queues and separate queues per task type to isolate slow jobs (video transcode) from fast ones (email send).</li>
              <li>Cover horizontal scaling: add workers freely because the queue is the shared buffer — no sticky routing required.</li>
              <li>Common pitfall: processing without idempotency when at-least-once delivery can duplicate messages — double charges or duplicate emails.</li>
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
          <p>Close with an explicit broker comparison. Your interviewer may ask why you didn&apos;t pick Kafka — have this table ready.</p>
          <section>
            <h3>1. RabbitMQ vs SQS vs Kafka ⭐</h3>
            <p>
              Selecting the right broker technology depends heavily on whether your workload is task-driven (worker queues) 
              or data-driven (event streaming logs).
            </p>
            <ContentTable
              headers={["Feature Metric", "RabbitMQ", "AWS SQS", "Apache Kafka"]}
              rows={[
                { "Feature Metric": "Architecture Model", "RabbitMQ": "Smart Broker (push)", "AWS SQS": "Managed Distributed Queue (poll)", "Apache Kafka": "Durable Distributed Log (pull)" },
                { "Feature Metric": "Message Lifecycle", "RabbitMQ": "Deleted instantly after ACK", "AWS SQS": "Deleted instantly after ACK", "Apache Kafka": "Retained on disk for retention window" },
                { "Feature Metric": "Max Throughput", "RabbitMQ": "~50K msg/sec per node", "AWS SQS": "Virtually infinite (sharded)", "Apache Kafka": "1M+ msg/sec (sequential disk writes)" },
                { "Feature Metric": "Routing Capabilities", "RabbitMQ": "Extremely rich (Exchanges, Topics)", "AWS SQS": "None (queue-level only)", "Apache Kafka": "Partition key-based hashing only" },
                { "Feature Metric": "Priority Support", "RabbitMQ": "Supported natively (0-255)", "AWS SQS": "No (requires multiple queues)", "Apache Kafka": "No" },
                { "Feature Metric": "Message Replay", "RabbitMQ": "No", "AWS SQS": "No", "Apache Kafka": "Yes (seek consumer offset) ⭐" },
                { "Feature Metric": "Consumer Parallelism", "RabbitMQ": "Unlimited concurrent workers", "AWS SQS": "Unlimited concurrent workers", "Apache Kafka": "Bounded by partition count" }
              ]}
            />
          </section>

          <section>
            <h3>2. Worker Queue vs. Event Log (Kafka)</h3>
            <ContentTable
              headers={["Architectural Dimension", "Worker Queue (RabbitMQ / SQS)", "Event Log (Kafka)"]}
              rows={[
                { "Architectural Dimension": "Mental Model", "Worker Queue (RabbitMQ / SQS)": "Shared Task List / Inbox", "Event Log (Kafka)": "Immutable Event Ledger" },
                { "Architectural Dimension": "Consumer Progress", "Worker Queue (RabbitMQ / SQS)": "Broker tracks individual message state", "Event Log (Kafka)": "Consumer maintains its own offset pointer" },
                { "Architectural Dimension": "Scale-out Parallelism", "Worker Queue (RabbitMQ / SQS)": "Add consumers freely to distribute the load", "Event Log (Kafka)": "Adding consumers beyond partition count does nothing" },
                { "Architectural Dimension": "Storage Characteristics", "Worker Queue (RabbitMQ / SQS)": "Transient. Bounded by active backlog.", "Event Log (Kafka)": "Durable. Grows with retention limits." }
              ]}
            />
          </section>

          <section>
            <h3>3. Credit-Based Flow Control (Backpressure)</h3>
            <p>
              To protect the broker and workers from memory overload, systems implement a multi-layered backpressure architecture:
            </p>
            <ol>
              <li><strong>Level 1: Consumer Prefetch Limit</strong>: The broker only pushes up to N messages to a consumer before requiring ACKs.</li>
              <li><strong>Level 2: Connection Blocking</strong>: If a worker stops ACKing, the broker pauses TCP reads from that worker's connection socket.</li>
              <li><strong>Level 3: Broker Memory Alarm</strong>: If memory usage exceeds 40% of host RAM, the broker blocks all incoming publisher connections, preventing writes.</li>
              <li><strong>Level 4: Broker Disk Alarm</strong>: If free disk space drops below 50 MB, the broker blocks all publishers, preserving remaining disk space for ACKs.</li>
            </ol>
          </section>
        </div>
      ),
    },
  ],
};
