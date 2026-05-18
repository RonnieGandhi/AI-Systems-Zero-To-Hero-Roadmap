import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2, diagram3 } from "./ascii";

export const title = "Distributed Transactions: 2PC vs Saga";
export const summary = "Multi-service workflows break database ACID boundaries, demanding a selection between atomic blocking transactions (2PC) or asynchronous compensated workflows (Sagas).";

const table2pcMetrics = [
  {
    "property": "Atomicity",
    "behavior": "Strict: All-or-nothing commit guarantees across nodes."
  },
  {
    "property": "Latency Profile",
    "behavior": "High: Requires 2 round-trip network hops and synchronous disk fsyncs per node."
  },
  {
    "property": "Locks & Blocks",
    "behavior": "Severe: Holds local database row locks during prepare phases, blocking other queries."
  }
];

const tableSagaStyles = [
  {
    "style": "Choreography",
    "mechanic": "Decentralized: Services listen to events and trigger subsequent actions autonomously.",
    "pros": "Loose coupling; no single coordinator bottleneck.",
    "cons": "Highly complex dependency chains; difficult to debug or trace workflows."
  },
  {
    "style": "Orchestration",
    "mechanic": "Centralized: A stateful orchestrator orders service actions and schedules compensations.",
    "pros": "Explicit workflows; centralized error, retry, and timeout controls.",
    "cons": "Orchestrator represents a single point of failure (requires active cluster failover)."
  }
];

const tableDecision = [
  {
    "criterion": "Consistency Target",
    "use_2pc": "Strict ACID (Money balances, ledger double-entry)",
    "use_saga": "Eventual (E-commerce checkouts, ticket bookings)"
  },
  {
    "criterion": "Node Scale Span",
    "use_2pc": "Few nodes (2-3 services max inside single region)",
    "use_saga": "Many nodes (3+ services, cross-region arrays)"
  },
  {
    "criterion": "Lock Tolerance",
    "use_2pc": "Can tolerate blocking latency to guarantee safety",
    "use_saga": "Highly-available, lock-free high throughput requirement"
  }
];

export const content: ConceptContent = {
  slug: "11-distributed-transactions-2pc-vs-saga",
  title,
  summary,
  order: 11,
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
              <p className="text-sm mt-1">Distributed transaction protocols to manage atomic states spanning multiple database partitions or independent microservices.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Primary purpose:</span>
              <p className="text-sm mt-1">Avoiding data inconsistency split states when operations succeed in one service but crash in another.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Usually used for:</span>
              <p className="text-sm mt-1">Multi-step payments, distributed ledger transfers, and order fulfillment pipelines.</p>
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
              <span className="text-xs font-bold text-accent-2 font-mono">🔒 Two-Phase Commit (2PC)</span>
              <p className="text-xs mt-1">Strict locking. Coordinator prepares all workers first. If all say YES, they commit together. If any say NO, they all roll back.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🔄 Compensating Sagas</span>
              <p className="text-xs mt-1">Asynchronous chain. Services commit local transactions instantly. On mid-pipeline crash, fire reverse undo actions (refunds, cancellations).</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">📬 Reliable Outbox Sync</span>
              <p className="text-xs mt-1">Write transaction data and event lines inside the SAME database. A background relay tails updates to guarantee event deliveries.</p>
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
              <p className="text-xs mt-1">Operations cross service boundaries (e.g. charge credit card AND reserve warehouse items in separate DBs).</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <span className="text-xs font-bold text-accent font-mono">Avoids:</span>
              <p className="text-xs mt-1">Dangling partial states (e.g. charging credit card without issuing tickets), database locks, and lost event lines.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <span className="text-xs font-bold text-blue-400 font-mono">Optimizes For:</span>
              <p className="text-xs mt-1">Data consistency guarantees, transaction availability throughput, lock footprint minimizations, and failure recoveries.</p>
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
          <p className="text-sm">Two-Phase Commit coordinates prepare and commit signals, holding locks until all nodes resolve:</p>
          <AsciiDiagram diagram={diagram1} />
          
          <h3>Saga Compensation Model</h3>
          <p className="text-sm">Sagas execute local database commits instantly, executing rollback compensations backward on error:</p>
          <AsciiDiagram diagram={diagram2} />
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
            <li><strong>Two-Phase Commit (2PC) Properties</strong>: Lock-heavy, strongly consistent profile:</li>
          </ul>
          <ContentTable headers={["Property Factor", "Operational Behavior"]} rows={table2pcMetrics} />
          
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>Saga Coordination Strategies</strong>: Mapping flow control styles:</li>
          </ul>
          <ContentTable headers={["Style", "Execution Mechanic", "Core Advantage", "Severe Drawback"]} rows={tableSagaStyles} />
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Criterion Factor", "Use 2PC Option", "Use Saga Option"]} rows={tableDecision} />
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
            <span className="text-sm font-bold text-accent">🛑 The Coordinator Lock Death (2PC Single Point Failure)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> In 2PC, during the prepare phase, workers acquire exclusive row locks. If the coordinator crashes before sending the commit/abort signal, workers hold locks indefinitely, freezing the database pool.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Deploy active-passive high-availability coordinators, or pivot to decentralized **Saga Orchestrators** running on durable workflow engines (e.g. Temporal).</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐍 Compensation Failure Nightmare</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> If step 3 of a Saga fails, and the compensating action (e.g., refund money) also fails due to a downstream network timeout, the system drifts into permanent corruption.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Ensure all compensation actions are **strictly idempotent**, retry with exponential backoffs, and configure a Dead-Letter Queue (DLQ) for human operator intervention on persistent fails.</p>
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
          <p className="text-sm">To safely bridge the database write and outbound event publishing boundary, systems deploy the **Transactional Outbox Pattern**:</p>
          <AsciiDiagram diagram={diagram3} />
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
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Distributed Transactions When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are designing heavy checkout gateways, travel/flight bookings, or order fulfillment networks spanning independent microservices databases.</li>
              <li>You must guarantee transaction safety across geographically isolated datacenter regions (AP Sagas).</li>
              <li>You are required to orchestrate a long-running, multi-step business workflow involving manual human reviews (Saga Orchestration).</li>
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
            <li><strong>Message Queues Fundamentals</strong>: Relaying messages safely inside choreographies.</li>
            <li><strong>Event Sourcing & CQRS</strong>: Reconstructing state histories from event logs.</li>
            <li><strong>CAP Theorem & Consistency Models</strong>: Balancing read-write availability during network splits.</li>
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
          <h3>The Saga Lack of Isolation Problem</h3>
          <p className="text-sm">Unlike 2PC which holds absolute transaction row locks, Sagas commit local database operations instantly. This means Sagas completely violate the **Isolation (I)** property of ACID. Two distinct anomalies can occur in production:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li><strong>Dirty Reads (Intermediate State)</strong>: A customer queries their bank balance while a Saga money transfer is executing step 1 (Debit account) but before step 2 (Credit beneficiary). The reader sees a decreased balance that might rollback later if step 2 crashes.</li>
            <li><strong>Lost Updates (Overwriting writes)</strong>: Step 1 debits balance. A separate concurrent operation updates the account balance without reading the Saga locks. When the Saga rolls back, its compensation overwrites the concurrent update.</li>
          </ol>
          <p className="text-sm">**Production Countermeasures**: Implement application-level safeguards like **Pending Flags** (e.g. mark order status as `PENDING_PAYMENT` to prevent shipping actions) or use **Semantic Locks** (e.g. decrement a user's *available* balance, but preserve their *actual* balance until the Saga fully completes).</p>
        </div>
      )
    }
  ]
};
