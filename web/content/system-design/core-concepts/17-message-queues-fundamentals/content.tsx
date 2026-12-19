import type { ConceptContent } from "@/content/content-types";
import { ContentTable, FlowList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "Message Queues Fundamentals";
export const summary = "Message queues decouple producers from consumers, buffer traffic spikes, and let slow work run asynchronously, with delivery guarantees you must design for explicitly.";

const tableMessagingModels = [
  {
    "model": "Point-to-Point (Queue)",
    "mechanic": "Each message consumed by exactly one worker, then deleted or ACKed after processing.",
    "use": "Task distribution such as checkout jobs, email send, and video transcode"
  },
  {
    "model": "Pub/Sub (Topic)",
    "mechanic": "Publisher fans out to multiple independent subscriber groups, and each group gets a copy.",
    "use": "Event notification, where an order-placed event lets inventory, analytics, and email services all react"
  }
];

const tableDataDelivery = [
  {
    "guarantee": "At-Least-Once",
    "mechanic": "Broker redelivers messages until consumer sends positive ACK acknowledgment.",
    "overhead": "Requires tracking message states and consumer ACKs, and forces consumer idempotency."
  },
  {
    "guarantee": "At-Most-Once",
    "mechanic": "Broker deletes message immediately upon sending to consumer, ignoring failures.",
    "overhead": "Zero state-tracking overhead, but messages can be lost forever on network glitches."
  },
  {
    "guarantee": "Exactly-Once",
    "mechanic": "Combines idempotent producers, transactional commits, and deduplication tables.",
    "overhead": "Real performance cost from coordination, and the guarantee holds only inside a system that supports it (for example Kafka transactions between Kafka topics). Across external systems it is usually at-least-once plus idempotent consumers."
  }
];

const tableUsage = [
  {
    "system": "E-commerce Order Processing",
    "queue": "RabbitMQ / SQS (Message Queue)",
    "rationale": "Checkout triggers background invoicing, email alerts, and packing tasks asynchronously, keeping checkout latencies low."
  },
  {
    "system": "Video Transcoding Pipeline",
    "queue": "SQS / BullMQ (Task Queue)",
    "rationale": "Raw video uploads are broken into chunks and queued for asynchronous worker transcoding pools, balancing worker loads."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Asynchronous Decoupling** (app servers write requests to queues instantly, shielding databases from peak user traffic spikes)",
    "cost": "**Eventual System Consistency** (readers query stale data models before worker pools complete asynchronous writes)"
  },
  {
    "benefit": "**Small Blast Radius** (if payment worker pool goes down, requests accumulate safely in the queue instead of crashing the system)",
    "cost": "**Queue Overhead & Latency** (adding queues requires managing brokers, tracking queue lengths, and observing delayed tasks)"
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
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p className="mb-3">When synchronous request-response can&apos;t absorb a traffic spike or decouple failure domains, we drop a message queue between producer and consumer. The queue buffers, throttles, and isolates.</p>
          <div className="-col gap-3">
            <div>
              <p className="font-bold concept-subsection">What:</p>
              <p className="concept-subsection">Intermediary message broker buffers (RabbitMQ, AWS SQS) that store asynchronous data packets passing between producers and consumer worker pools.</p>
            </div>
            <div>
              <p className="font-bold concept-subsection">Purpose:</p>
              <p className="concept-subsection">Decouple transaction boundaries, buffer traffic spikes (throttling load), and isolate microservice failures.</p>
            </div>
            <div>
              <p className="font-bold concept-subsection">Common uses:</p>
              <p className="concept-subsection">Background email dispatchers, asynchronous media transcoding networks, and transactional event streams.</p>
            </div>
          </div>
        </div>
      )
    },
    {
      type: "section-2",
      title: "2. Core Mental Model",
      icon: "🧠",
      content: (
        <div className="stack-md">
          <p className="mb-2">Producers enqueue work while consumers pull at their own pace, so the queue absorbs spikes and isolates failures:</p>
          <div >
            <div >
              <p className="font-bold concept-subsection">📭 Decoupled Buffers</p>
              <p className="concept-subsection">Producers publish messages without knowing who consumes them. Consumers pull tasks at their own processing pace, protecting database writes.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">⏱️ Visibility Timeout</p>
              <p className="concept-subsection">In SQS, when a consumer pulls a message the broker hides it from other consumers for a set period, and if no delete or ACK arrives before the timeout the message becomes visible again. RabbitMQ gets a similar effect by requeuing unacknowledged messages when the consumer&apos;s channel closes.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">💀 Dead-Letter Queue (DLQ)</p>
              <p className="concept-subsection">If a message fails consumer processing N times, move it to a DLQ to prevent &ldquo;poison pills&rdquo; from blocking the active queue.</p>
            </div>
          </div>
          <div className="concept-subsection">
            <p className="font-bold">Practical guidance</p>
            <p className="concept-subsection">At-least-once delivery is the default, so say how you handle duplicates with idempotency keys. Mention visibility timeout and DLQ for poison messages. Don&apos;t confuse a task queue (delete after ACK) with Kafka (retained log).</p>
          </div>
        </div>
      )
    },
    {
      type: "section-3",
      title: "3. Why It Matters in HLD",
      icon: "🎯",
      content: (
        <div className="stack-md">
          <p className="mb-2">Queues decouple producers from consumers, and the right pattern depends on delivery guarantees and consumer speed. Consider three factors:</p>
          <div >
            <div >
              <p className="font-bold concept-subsection">Use when:</p>
              <p className="concept-subsection">You must perform slow, heavy tasks (e.g. video processing, bulk notifications) asynchronously without blocking HTTP client loops.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">Avoids:</p>
              <p className="concept-subsection">HTTP client timeouts when work is done synchronously, database lock contention, and cascading failures across tightly coupled services.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">Optimizes for:</p>
              <p className="concept-subsection">System latency distributions, horizontal worker scaling elastics, fault-tolerant blast radiuses, and spike load buffering.</p>
            </div>
          </div>
        </div>
      )
    },
    {
      type: "section-4",
      title: "4. Architecture & Data Flow",
      icon: "🗺️",
      content: (
        <div className="stack-md">
          <p>The async path separates request acceptance from durable processing.</p>
          <FlowList
            items={[
              { title: "Produce", children: "The API validates the request, publishes a message to the queue, and returns a 202 and job id immediately." },
              { title: "Persist", children: "The broker writes the message to durable storage." },
              { title: "Consume", children: "A worker pulls the message, processes it, and acks on success." },
              { title: "Retry", children: "On failure, requeue with backoff or move to the DLQ." },
              { title: "Scale", children: "Add workers horizontally, and state whether ordering is required per partition." },
            ]}
          />
          <AsciiDiagram diagram={diagram1} />
        
          <div className="concept-subsection">
            <p className="font-bold">Practical guidance</p>
            <p className="concept-subsection">Contrast with Kafka explicitly, for example &ldquo;SQS for task queues with delete-on-ack, Kafka when multiple consumers need replay.&rdquo; That one comparison shows protocol maturity.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <p className="mb-2">Point-to-point vs pub/sub, and at-least-once vs exactly-once, are the delivery semantics we compare:</p>
          <ul className="list-disc pl-4 space-y-1">
            <li><strong>Point-to-point vs pub/sub</strong>, where queues distribute work while topics broadcast events:</li>
          </ul>
          <ContentTable headers={["Model", "Delivery Pattern", "Typical Use"]} rows={tableMessagingModels} />
          <ul className="list-disc pl-4 space-y-1 concept-subsection">
            <li><strong>Delivery guarantees</strong>, which you should state as a contract explicitly:</li>
          </ul>
          <ContentTable headers={["Delivery Guarantee", "Operational Mechanic", "Performance / Deduplication Overhead"]} rows={tableDataDelivery} />
          <p className="concept-subsection"><strong>Priority queues</strong> route urgent messages like fraud alerts and payment retries ahead of bulk work. Implement them with separate queues and dedicated worker pools, or with broker-native priority levels, and avoid starving low-priority queues entirely.</p>
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="mb-2">Async decoupling trades immediate consistency for resilience, so we articulate both sides:</p>
          <ContentTable headers={["Benefit", "Cost"]} rows={tableTradeoffs} />
        </div>
      )
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <p className="mb-2">Poison messages, queue backlog, and duplicate delivery are queue interview staples, so we name mitigations:</p>
          <div >
            <span className="font-bold text-accent">☠️ The Poison Pill Blockade</span>
            <p className="concept-subsection mb-2"><strong>Problem:</strong> A corrupted message payload (e.g. invalid JSON) triggers parser exceptions inside consumer workers. The worker crashes without sending an ACK. The broker redelivers the message to worker B, which also crashes. In a strictly ordered queue, or while the message keeps being redelivered, it stalls the consumers working on it and wastes retries.</p>
            <p ><strong>Mitigation:</strong> Enforce strict <strong>Dead-Letter Queue (DLQ)</strong> retry counts (e.g., a maximum of 3 delivery attempts). After the third failed attempt, move the payload to a DLQ for offline analysis.</p>
          </div>

          <div >
            <span className="font-bold text-accent">🐢 Consumer Lag</span>
            <p className="concept-subsection mb-2"><strong>Problem:</strong> Producers enqueue faster than consumers drain the queue, so lag grows and end-to-end latency rises.</p>
            <p ><strong>Mitigation:</strong> Monitor lag and scale consumer workers horizontally when it crosses a threshold.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-8",
      title: "8. Common HLD Usage",
      icon: "💼",
      content: (
        <div className="stack-md">
          <p className="mb-2">Email, transcoding, and order fulfillment map cleanly to queue patterns:</p>
          <ContentTable headers={["Production System", "Queue Selection", "Architectural Rationale"]} rows={tableUsage} />
        </div>
      )
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="mb-2">Use a queue when work is too slow for the request path (roughly 200 ms or more) or producers must not block on slow consumers:</p>
          <div >
            <span className="font-bold text-accent-2 block mb-2">🎯 Think Message Queues When:</span>
            <ul className="list-disc pl-4 space-y-1">
              <li>You need to offload processing tasks that take roughly 200 milliseconds or more from the synchronous API request path.</li>
              <li>You must shield downstream transactional databases from high-concurrency peak traffic spikes.</li>
              <li>You want to decouple microservice boundaries, enabling services to emit events without waiting for downstreams.</li>
            </ul>
          </div>
        </div>
      )
    },
    {
      type: "section-10",
      title: "10. Related Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p >Queues connect to replayable logs, cross-service transactions, and resilience patterns. When you need durable, partitioned, append-only logs that many consumer groups can replay, you reach for <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link>. The event-driven sagas that orchestrate multi-service transactions over those queues are detailed in <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link>. And the way workers survive downstream timeouts and failovers draws on <Link prefetch={false} href="/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads" className="content-internal-link">Circuit Breaker, Retries, and Bulkheads</Link>.</p>
        </div>
      )
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>Strict FIFO Ordering inside Distributed Queues</h3>
          <p >Enforcing strict First-In-First-Out (FIFO) message ordering across distributed queue fleets (like AWS SQS FIFO) introduces significant scaling constraints:</p>
          <ol className="list-decimal pl-4 space-y-1">
            <li>To guarantee ordering, the queue cannot distribute tasks randomly across workers.</li>
            <li>Producers tag each message with a <strong>Message Group ID</strong> (e.g. a <code>user_id</code>), and ordering is guaranteed only within a group.</li>
            <li>While a message from a group is in flight, SQS does not hand out later messages from the same group, so each group is processed in order. Different groups can be processed in parallel.</li>
          </ol>
          <p ><strong>Design warning:</strong> Ordered processing serializes work inside each group, so parallelism comes from having many groups. Standard SQS FIFO queues are limited to 300 API calls per second per action (up to 3,000 messages per second with batching of 10), and a high-throughput FIFO mode raises that, so check current AWS quotas. Use strict ordering only when out-of-order processing is unacceptable.</p>

          <h3>Task Queue vs Event Log</h3>
          <p >Message queues like RabbitMQ and SQS are optimized for task distribution, where a message is usually consumed once and deleted. Event logs like Kafka retain messages for replay and multiple consumer groups, which is better when several services need the same stream or you need an audit trail. For interview checkout flows and background jobs, a task queue is the default, and you should mention Kafka when you need durable ordered streams at high volume (see <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link>).</p>
        </div>
      )
    }
  ]
};
