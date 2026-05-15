import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";

export const content: ProblemContent = {
  slug: "31-distributed-worker-queue",
  category: "infrastructure",
  title: "Design a Distributed Worker Queue (RabbitMQ / SQS)",
  order: 31,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ§",
      content: (
        <ul>
          <li><strong>Enqueue messages</strong>: Producers send messages to named queues</li>
          <li><strong>Dequeue & process</strong>: Workers receive messages, process them, and ACK â€” message is <strong>deleted</strong> after ACK</li>
          <li><strong>At-least-once delivery</strong>: Unacknowledged messages are redelivered (visibility timeout)</li>
          <li><strong>Visibility timeout</strong>: After delivery, message is hidden for a configurable window; if no ACK â†’ becomes visible again</li>
          <li><strong>Dead Letter Queue (DLQ)</strong>: Messages that fail N times are moved to a DLQ</li>
          <li><strong>Delay & Priority queues</strong>: Messages become visible only after a delay, and higher-priority messages dequeued first</li>
          <li><strong>Message routing</strong>: Flexible message routing (direct, topic, fanout, headers-based)</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "â¬–",
      content: (
        <ul>
          <li><strong>Durability</strong>: Messages must survive broker failures (persisted to disk, replicated)</li>
          <li><strong>High Availability</strong>: 99.99% â€” queue unavailability blocks entire pipelines</li>
          <li><strong>Throughput</strong>: ~50Kâ€“100K msg/sec per node</li>
          <li><strong>Low Latency</strong>: &lt; 5 ms p99 for in-memory queues</li>
          <li><strong>Scalability</strong>: Add nodes to increase queue capacity and consumer parallelism</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "âŠž",
      content: (
        <ContentTable
          headers={["Metric", "Value"]}
          rows={[
            { metric: "Messages / day", value: "5B" },
            { metric: "Messages / sec", value: "~58K (peak 200K)" },
            { metric: "Avg message size", value: "2 KB" },
            { metric: "Throughput", value: "116 MB/s avg, 400 MB/s peak" },
            { metric: "Avg time-in-queue", value: "50 ms to 5 min" },
            { metric: "Storage (transient)", value: "10 TB worst case (most deleted within seconds)" },
          ]}
        />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "â¬¡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "â‡‹",
      content: (
        <div className="stack-md">
          <section>
            <h3>Exchange / Router â€” Message Routing (RabbitMQ model) â­</h3>
            <ContentTable
              headers={["Exchange Type", "Routing Behavior", "Example Use Case"]}
              rows={[
                { exchange: "Direct", routing: "Exact match on routing key", example: "routing_key='order.created' â†’ queue 'order-process'" },
                { exchange: "Fanout", routing: "Route to all bound queues (broadcast)", example: "Notification to all subscribers" },
                { exchange: "Topic", routing: "Wildcard pattern match", example: "'order.*' matches 'order.created' and 'order.cancelled'" },
                { exchange: "Headers", routing: "Match arbitrary message headers", example: "Route by 'content-type: json'" },
              ]}
            />
          </section>

          <section>
            <h3>Queue â€” The Core Data Structure â­</h3>
            <p>Unlike Kafka (append-only log), a worker queue manages per-message state.</p>
            <ul>
              <li><strong>READY</strong>: Available for delivery to workers</li>
              <li><strong>IN-FLIGHT</strong>: Delivered to a worker, waiting for ACK (invisible to others)</li>
              <li><strong>DELAYED</strong>: Not yet visible due to initial delay or visibility timeout</li>
              <li><strong>DLQ</strong>: Moved after N failed attempts</li>
            </ul>
          </section>

          <section>
            <h3>Storage Engine â€” NOT an Append-Only Log â­</h3>
            <p>Worker queues need RANDOM DELETES (after ACK), not just appends.</p>
            <ul>
              <li><strong>RabbitMQ (Quorum Queues)</strong>: Raft-based replicated log (WAL) per queue. ACKs recorded in WAL â†’ compaction removes ACKed messages.</li>
              <li><strong>SQS-style</strong>: Distributed Hash + Storage. Each message has visible_after timestamp. <code>ReceiveMessage</code> fetches where <code>visible_after &lt; now</code>.</li>
            </ul>
          </section>

          <section>
            <h3>Visibility Timeout â€” The Core Worker Queue Mechanism â­</h3>
            <CodeBlock language="text" code={`1. Worker calls ReceiveMessage â†’ broker picks message M1
2. M1's visibility_deadline = now + visibility_timeout (e.g., 30s)
3. M1 is INVISIBLE to other workers for 30 seconds
4. Worker processes M1 successfully â†’ calls ACK â†’ M1 deleted forever

If worker crashes:
5. 30 seconds pass, no ACK received
6. M1's visibility_deadline expires â†’ M1 becomes VISIBLE again
7. Another worker picks up M1 â†’ processes it â†’ ACK â†’ deleted`} />
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Worker Queue vs Event Log: Fundamental Design Choice",
      icon: "â‡„",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Dimension", "Worker Queue (RabbitMQ/SQS)", "Event Log (Kafka)"]}
            rows={[
              { dimension: "Mental model", queue: "Task list / inbox", log: "Immutable event ledger" },
              { dimension: "Message after ACK", queue: "DELETED â­", log: "RETAINED â­" },
              { dimension: "Consumer state", queue: "Broker tracks", log: "Consumer tracks own offset" },
              { dimension: "Delivery model", queue: "Push (broker â†’ worker) or long-poll", log: "Pull (consumer polls log)" },
              { dimension: "Replay", queue: "Not possible", log: "Seek to any offset" },
              { dimension: "Ordering", queue: "Per-queue FIFO", log: "Per-partition FIFO" },
              { dimension: "Consumer parallelism", queue: "Add workers freely â­", log: "Limited by partitions" },
            ]}
          />
        </div>
      ),
    },
  ],
};

