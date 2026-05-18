import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2, diagram3, diagram4, diagram5, diagram6 } from "./ascii";

export const title = "Message Queues Fundamentals";
export const summary = "'How does this system handle spikes?' The answer is almost always: a queue. designing at scale requires analyzing whether you understand (1) when to decouple...";

const tableData_0 = [
  {
    "signal": "**Workload spikes**",
    "queue_based_architecture": "Producer generates faster than consumer processes → queue buffers the difference"
  },
  {
    "signal": "**Decoupling**",
    "queue_based_architecture": "Producer doesn't need to know which consumer(s) will process, or when"
  },
  {
    "signal": "**Async processing**",
    "queue_based_architecture": "Processing takes > 100ms → don't block the user request thread"
  },
  {
    "signal": "**Retry capability**",
    "queue_based_architecture": "Processing might fail transiently → queue enables retry with backoff"
  },
  {
    "signal": "**Load leveling**",
    "queue_based_architecture": "Front-end accepts requests fast; back-end processes at steady pace"
  },
  {
    "signal": "**Batching**",
    "queue_based_architecture": "Collect N messages, process together for efficiency"
  }
];

const tableData_1 = [
  {
    "signal": "**Request-response needed immediately** (API call expects response in < 100ms)",
    "alternative": "Synchronous HTTP/gRPC call"
  },
  {
    "signal": "**Ordering must be global** (not just within a partition)",
    "alternative": "Single-partition queue or event sourcing"
  },
  {
    "signal": "**Exactly-once without idempotency design**",
    "alternative": "Queues can't guarantee exactly-once delivery (see semantics below)"
  },
  {
    "signal": "**Very small scale** (100 messages/day)",
    "alternative": "Simple database table with status column"
  }
];

const tableData_2 = [
  {
    "guarantee": "**FIFO queue**",
    "meaning": "First in, first out. Strict ordering.",
    "system": "SQS FIFO, RabbitMQ (single consumer)"
  },
  {
    "guarantee": "**Standard queue**",
    "meaning": "Best-effort ordering. May deliver out of order.",
    "system": "SQS Standard, most message brokers"
  },
  {
    "guarantee": "**Partition-level ordering**",
    "meaning": "Ordered within a partition; no cross-partition ordering.",
    "system": "Kafka"
  },
  {
    "guarantee": "**Priority queue**",
    "meaning": "High-priority messages processed before low-priority.",
    "system": "RabbitMQ (priority queues), custom"
  }
];

const tableData_3 = [
  {
    "property": "**Model**",
    "message_queue__rabbitmq__sqs": "Message is a task — deliver, process, delete",
    "event_stream__kafka": "Message is a fact — append to log, keep"
  },
  {
    "property": "**Persistence**",
    "message_queue__rabbitmq__sqs": "Deleted after acknowledgment",
    "event_stream__kafka": "Retained for configurable time (hours to forever)"
  },
  {
    "property": "**Consumers**",
    "message_queue__rabbitmq__sqs": "Competing consumers (one processes each message)",
    "event_stream__kafka": "Consumer groups (each group replays independently)"
  },
  {
    "property": "**Replay**",
    "message_queue__rabbitmq__sqs": "No (message gone after ack)",
    "event_stream__kafka": "Yes (consumers can seek to any offset)"
  },
  {
    "property": "**Ordering**",
    "message_queue__rabbitmq__sqs": "Best-effort or FIFO (limited throughput)",
    "event_stream__kafka": "Strict ordering within a partition"
  },
  {
    "property": "**Throughput**",
    "message_queue__rabbitmq__sqs": "Moderate (thousands/sec)",
    "event_stream__kafka": "Very high (millions/sec)"
  },
  {
    "property": "**Backpressure**",
    "message_queue__rabbitmq__sqs": "Queue depth grows; broker throttles",
    "event_stream__kafka": "Consumer lag; broker doesn't throttle producers"
  },
  {
    "property": "**Use when**",
    "message_queue__rabbitmq__sqs": "Task distribution, job processing, transient workloads",
    "event_stream__kafka": "Event-driven architecture, analytics pipeline, CDC"
  }
];

const tableData_4 = [
  {
    "scenario": "**Broker crash**",
    "impact": "Messages in memory lost; queued producers blocked",
    "mitigation": "Disk-persisted messages; clustered broker; publisher confirms"
  },
  {
    "scenario": "**Consumer crash**",
    "impact": "Unacknowledged messages redelivered to another consumer",
    "mitigation": "Redelivery + idempotent processing"
  },
  {
    "scenario": "**Consumer slow**",
    "impact": "Queue depth grows → eventually drops messages or rejects",
    "mitigation": "Auto-scale consumers; set max queue depth; alert on depth"
  },
  {
    "scenario": "**Poison message**",
    "impact": "Consumer keeps retrying + crashing → blocks queue",
    "mitigation": "DLQ after N retries"
  },
  {
    "scenario": "**Network partition**",
    "impact": "Producers/consumers can't reach broker",
    "mitigation": "Client-side buffering; circuit breaker; async fallback"
  }
];

const tableData_5 = [
  {
    "metric": "RabbitMQ throughput",
    "typical_value": "5K–20K msg/sec (single node)"
  },
  {
    "metric": "SQS Standard throughput",
    "typical_value": "Unlimited (theoretically)"
  },
  {
    "metric": "SQS FIFO throughput",
    "typical_value": "300 msg/sec (without batching); 3,000 msg/sec (with batching)"
  },
  {
    "metric": "Kafka throughput",
    "typical_value": "1M+ msg/sec (single broker, optimized)"
  },
  {
    "metric": "Message latency (no persistence)",
    "typical_value": "< 1 ms"
  },
  {
    "metric": "Message latency (with disk sync)",
    "typical_value": "1–10 ms"
  },
  {
    "metric": "SQS visibility timeout range",
    "typical_value": "0 seconds – 12 hours"
  }
];

const tableData_6 = [
  {
    "trap": "Assuming exactly-once from broker",
    "why_it_kills_you": "No broker provides true exactly-once; always at-least-once",
    "how_to_avoid": "\"At-least-once delivery + idempotent consumer = effectively exactly-once\""
  },
  {
    "trap": "No idempotency design",
    "why_it_kills_you": "Duplicate message = duplicate charge/order/notification",
    "how_to_avoid": "Implement message ID deduplication"
  },
  {
    "trap": "Ignoring message ordering",
    "why_it_kills_you": "Some use cases require FIFO (sequenced ledger entries)",
    "how_to_avoid": "Use FIFO queue or partition key for ordering; acknowledge the throughput trade-off"
  },
  {
    "trap": "No DLQ strategy",
    "why_it_kills_you": "Poison messages silently block queue → no progress",
    "how_to_avoid": "DLQ + alert + manual/automated replay"
  },
  {
    "trap": "Queue depth unbounded",
    "why_it_kills_you": "No backpressure → OOM → broker crash",
    "how_to_avoid": "Max queue length; alert on depth; auto-scale consumers"
  },
  {
    "trap": "Visibility timeout too short",
    "why_it_kills_you": "Long-processing messages constantly redelivered",
    "how_to_avoid": "Match visibility timeout to max processing time; extend for long tasks"
  },
  {
    "trap": "No retry strategy",
    "why_it_kills_you": "Exponential backoff without jitter → thundering herd of retries",
    "how_to_avoid": "Exponential backoff + jitter + max retries → DLQ"
  }
];

export const content: ConceptContent = {
  slug: "17-message-queues-fundamentals",
  title,
  summary,
  order: 17,
  sections: [
    {
      type: "section-1",
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>"How does this system handle spikes?" The answer is almost always: a queue. designing at scale requires analyzing whether you understand (1) when to decouple via queue vs sync call, (2) which delivery semantic fits the use case, (3) how to handle failures and poison messages, and (4) the difference between message queues and event streams (Kafka). A candidate who says "we'll put Kafka everywhere" without understanding delivery semantics has a fragile design.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <h3>The Queue Model</h3>
          <AsciiDiagram diagram={diagram1} />
          <ul>
  <li><strong>Producer</strong>: Publishes messages (fire-and-forget or with acknowledgment)</li>
  <li><strong>Broker</strong>: Stores and routes messages; manages queues, topics, and subscriptions</li>
  <li><strong>Consumer</strong>: Polls or receives messages; processes them; acknowledges completion</li>
  <li><strong>Queue</strong>: Named buffer; messages consumed once (point-to-point)</li>
  <li><strong>Topic</strong>: Named channel; messages consumed by multiple subscribers (pub/sub)</li>
  <li><strong>Dead Letter Queue</strong> (DLQ): Messages that cannot be processed after max retries are routed here</li>
</ul>
          <h3>When to Use a Queue</h3>
          <ContentTable headers={["Signal","Queue-Based Architecture"]} rows={tableData_0} />
          <h3>When NOT to Use a Queue</h3>
          <ContentTable headers={["Signal","Alternative"]} rows={tableData_1} />
          <h3>Delivery Semantics — Critical for high-scale production</h3>
          <h3>At-Most-Once</h3>
          <AsciiDiagram diagram={diagram2} />
          <ul>
  <li>Message may be lost (consumer crashes before processing {"\u2192"} no retry)</li>
  <li><strong>Use when</strong>: Loss is acceptable (metrics, non-critical analytics, heartbeat signals)</li>
  <li><strong>Example</strong>: UDP-based stats collectors, some monitoring systems</li>
</ul>
          <h3>At-Least-Once (Most Common)</h3>
          <AsciiDiagram diagram={diagram3} />
          <ul>
  <li>Message guaranteed to be delivered; may be delivered multiple times</li>
  <li><strong>Use when</strong>: Duplication acceptable with idempotency; or business cost of loss &gt; cost of duplicate</li>
  <li><strong>Example</strong>: Almost all production queue systems (SQS, RabbitMQ, Kafka default)</li>
  <li><strong>Critical caveat</strong>: Consumers MUST be idempotent. Without idempotency, at-least-once becomes at-least-once-too-many-times.</li>
</ul>
          <h3>Exactly-Once (Effectively, with Idempotent Consumer)</h3>
          <AsciiDiagram diagram={diagram4} />
          <ul>
  <li>True exactly-once delivery doesn't exist in distributed messaging (see: Two Generals Problem)</li>
  <li>"Exactly-once" always means: at-least-once delivery + idempotent processing</li>
  <li><strong>Use when</strong>: Payment processing, ledger entries, inventory changes</li>
  <li><strong>Implementation</strong>:</li>
</ul>
          <ol>
  <li>Consumer stores processed message IDs in a deduplication store (Redis/DB)</li>
  <li>Before processing, check if message ID was already processed</li>
  <li>Use idempotency keys: \<code>txn_id\</code> in the message, check before executing</li>
</ol>
          <h3>Queue Semantics Deep Dive</h3>
          <h3>Message Ordering</h3>
          <ContentTable headers={["Guarantee","Meaning","System"]} rows={tableData_2} />
          <h3>Visibility Timeout / Message Lock</h3>
          <AsciiDiagram diagram={diagram5} />
          <p><strong>Common bug</strong>: Consumer processes for 35 seconds but visibility timeout is 30 seconds {"\u2192"} message redelivered {"\u2192"} duplicate processing. Fix: extend visibility timeout for long-processing messages.</p>
          <h3>Dead Letter Queue (DLQ)</h3>
          <AsciiDiagram diagram={diagram6} />
          <p>DLQ is NOT a black hole. It's a first-class part of the system:</p>
          <ol>
  <li><strong>Alert on DLQ growth</strong> (indicates a bug or downstream failure)</li>
  <li><strong>Inspect DLQ messages</strong> for patterns</li>
  <li><strong>Replay</strong> from DLQ after fixing the bug (don't just delete them)</li>
</ol>
          <h3>Comparison: Message Queue vs Event Stream</h3>
          <ContentTable headers={["Property","Message Queue (RabbitMQ, SQS)","Event Stream (Kafka)"]} rows={tableData_3} />
          <h3>Production Hardening</h3>
          <h3>Consumer Design Patterns</h3>
          <ol>
  <li><strong>Idempotent consumer</strong>: Process message_id deduplication before business logic. Store processed IDs with TTL.</li>
  <li><strong>Poison message handling</strong>: Message that crashes consumer every time {"\u2192"} after N retries {"\u2192"} DLQ. Don't let one bad message block the queue.</li>
  <li><strong>Graceful shutdown</strong>: Consumer receives SIGTERM {"\u2192"} stops accepting new messages {"\u2192"} finishes current batch {"\u2192"} acknowledges {"\u2192"} exits.</li>
  <li><strong>Horizontal scaling</strong>: Add more consumers {"\u2192"} messages distributed across them (competing consumers pattern).</li>
  <li><strong>Backpressure control</strong>: Consumer controls prefetch count (RabbitMQ \<code>basic.qos\</code>) {"\u2192"} broker doesn't overwhelm slow consumers.</li>
</ol>
          <h3>Producer Design Patterns</h3>
          <ol>
  <li><strong>Publisher confirms</strong>: Producer waits for broker acknowledgment before considering message "sent." Reduces data loss window.</li>
  <li><strong>Idempotent publishing</strong>: If producer retries due to network error, broker deduplicates based on producer ID + sequence number.</li>
  <li><strong>Batching</strong>: Send multiple messages in one network round-trip for higher throughput (trade-off: higher per-message latency).</li>
  <li><strong>Message persistence</strong>: Broker writes to disk before acknowledging (trade-off: latency vs durability).</li>
</ol>
          <h3>Failure Scenarios</h3>
          <ContentTable headers={["Scenario","Impact","Mitigation"]} rows={tableData_4} />
          <h3>Performance Numbers to Know</h3>
          <ContentTable headers={["Metric","Typical Value"]} rows={tableData_5} />
        </div>
      ),
    },
    {
      type: "section-3",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_6} />
        </div>
      ),
    },
    {
      type: "section-4",
      title: "3. Practical Real-World Implementations",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <ul>
  <li><strong>Distributed Worker Queue</strong> (Problem 4): Core design — competing consumers, DLQ, message durability</li>
  <li><strong>Kafka</strong> (Problem 5): Event stream vs message queue deep comparison</li>
  <li><strong>Notification System</strong> (Problem 8): Multi-channel notification delivery via per-channel queues</li>
  <li><strong>Video Transcoding</strong> (Problem 11 Batch 2): DAG-based job orchestration; queue as job input source</li>
  <li><strong>Payment Gateway</strong> (Problem 16): Queue for async settlement; idempotency-critical messages</li>
  <li><strong>CDC Pipeline</strong> (Problem 31 Batch 2): Queue as event delivery channel; at-least-once + idempotent sinks</li>
  <li><strong>Job Scheduler</strong> (Problem 15): Queue for scheduled task distribution</li>
  <li><strong>Ecommerce</strong> (Problem 23): Order {"\u2192"} payment {"\u2192"} shipment flow via queues</li>
  <li><strong>Chat</strong> (Problem 7): Offline message queue for users not connected</li>
</ul>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Takeaways & Core Concepts Summary",
      icon: "⏱️",
      content: (
        <div className="stack-md">
          <ul>
  <li>Queue model: Producer {"\u2192"} Broker {"\u2192"} Consumer {"\u2192"} ACK. DLQ for poison messages.</li>
  <li>Delivery: at-most-once (loss OK), at-least-once (duplicate OK), exactly-once = at-least-once + idempotent consumer</li>
  <li>Ordering: FIFO (low throughput), best-effort (high throughput), partition-level (Kafka)</li>
  <li>Visibility timeout: message locked for N seconds; extend for long processing; shorter for quick failures</li>
  <li>Producer: publisher confirms, batching, persistence (disk sync)</li>
  <li>Consumer: idempotent, poison message {"\u2192"} DLQ, prefetch control, graceful shutdown</li>
  <li>Queue vs Stream: queue = task (delete after process); stream = fact (retain, replay)</li>
  <li>Golden rule: "at-least-once delivery with idempotent consumer = effectively exactly-once"</li>
</ul>
        </div>
      ),
    },
  ],
};
