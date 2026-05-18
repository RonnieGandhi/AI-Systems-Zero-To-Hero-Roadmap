import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Message Queues Fundamentals";
export const summary = "Message queues decouple distributed applications, enabling asynchronous task executions, absorbing traffic spikes, and isolating process blast radiuses.";

const tableDataDelivery = [
  {
    "guarantee": "At-Least-Once",
    "mechanic": "Broker redelivers messages until consumer sends positive ACK acknowledgment.",
    "overhead": "Requires tracking message states and consumer ACKs; forces consumer idempotency."
  },
  {
    "guarantee": "At-Most-Once",
    "mechanic": "Broker deletes message immediately upon sending to consumer, ignoring failures.",
    "overhead": "Zero state-tracking overhead; messages can be lost forever on network glitches."
  },
  {
    "guarantee": "Exactly-Once",
    "mechanic": "Combines idempotent producers, transactional commits, and deduplication tables.",
    "overhead": "Extremely high performance penalty; requires strict distributed coordinator blocks."
  }
];

const tableUsage = [
  {
    "system": "Amazon Order Processing",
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
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">What:</span>
              <p className="text-sm mt-1">Intermediary message broker buffers (RabbitMQ, AWS SQS) that store asynchronous data packets passing between producers and consumer worker pools.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Primary purpose:</span>
              <p className="text-sm mt-1">Decoupling transaction boundaries, buffering traffic spikes (throttling load), and isolating microservice failures.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Usually used for:</span>
              <p className="text-sm mt-1">Background email dispatchers, asynchronous media transcoding networks, and transactional event streams.</p>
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
          <p className="text-sm text-muted mb-2">How should I think about this inside system architectures?</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">📭 Decoupled Buffers</span>
              <p className="text-xs mt-1">Producers publish messages without knowing who consumes them. Consumers pull tasks at their own processing pace, protecting database writes.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">⏱️ Visibility Timeout</span>
              <p className="text-xs mt-1">When a consumer pulls a message, the broker hides it from other consumers for a set period. If no ACK is received before timeout, the broker restores visibility.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">💀 Dead-Letter Queue (DLQ)</span>
              <p className="text-xs mt-1">If a message fails consumer processing N times, move it to a DLQ to prevent 'poison pills' from blocking the active queue.</p>
            </div>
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
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <span className="text-xs font-bold text-accent-2 font-mono">Needed When:</span>
              <p className="text-xs mt-1">You must perform slow, heavy tasks (e.g. video processing, bulk notifications) asynchronously without blocking HTTP client loops.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <span className="text-xs font-bold text-accent font-mono">Avoids:</span>
              <p className="text-xs mt-1">Client HTTP timeout melts under high server loads, database lock contentions, and catastrophic service cascades crashes.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <span className="text-xs font-bold text-blue-400 font-mono">Optimizes For:</span>
              <p className="text-xs mt-1">System latency distributions, horizontal worker scaling elastics, fault-tolerant blast radiuses, and spike load buffering.</p>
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
          <p className="text-sm">In message queue architectures, client requests write instantly to the queue buffer, which coordinates delivery retries and dead-letter isolates:</p>
          <AsciiDiagram diagram={diagram1} />
        </div>
      )
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Delivery Guarantees Matrix</strong>: Navigating transaction levels:</li>
          </ul>
          <ContentTable headers={["Delivery Guarantee", "Operational Mechanic", "Performance / Deduplication Overhead"]} rows={tableDataDelivery} />
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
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
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">☠️ The Poison Pill Blockade</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A corrupted message payload (e.g. invalid JSON) triggers parser exceptions inside consumer workers. The worker crashes without sending an ACK. The broker redelivers the message to worker B, which also crashes. The queue blocks indefinitely.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Enforce strict **Dead-Letter Queue (DLQ)** retry counts (e.g., max 3 delivery attempts). On fourth fail, move the payload to a DLQ for offline analysis.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 Consumer Lag & Database Meltdowns</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> If producers write messages faster than consumers can process them, queue length grows, delaying processing times (high consumer lag).</p>
            <p className="text-xs"><strong>Mitigation:</strong> Monitor consumer lag metrics dynamically. Automatically scale the consumer worker pool size up (horizontal auto-scaling) based on lag thresholds.</p>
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
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Message Queues When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You need to offload processing tasks that take longer than 50 milliseconds from the synchronous API request path.</li>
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
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Kafka Architecture & Guarantees</strong>: Durable partitioned append-only event logs.</li>
            <li><strong>Distributed Transactions: 2PC vs Saga</strong>: Event-driven sagas orchestrating transactions via queues.</li>
            <li><strong>Circuit Breaker & Retries</strong>: Handling worker timeouts and queue failovers.</li>
          </ul>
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
          <p className="text-sm">Enforcing strict First-In-First-Out (FIFO) message ordering across distributed queue fleets (like AWS SQS FIFO) introduces significant scaling constraints:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>To guarantee ordering, the queue cannot distribute tasks randomly across workers.</li>
            <li>Messages are grouped into **Message Groups** via a hashing key (e.g. `user_id`).</li>
            <li>The broker routes all messages inside a specific group to a *single* worker thread sequentially, blocking subsequent tasks until the active message is ACKed.</li>
          </ol>
          <p className="text-sm">**Design Warning**: While SQS FIFO guarantees strict ordering, it limits concurrent processing throughput to the maximum execution speed of a single worker thread per group (~300 QPS without batching). Only enforce strict FIFO when out-of-order logs are catastrophic.</p>
        </div>
      )
    }
  ]
};
