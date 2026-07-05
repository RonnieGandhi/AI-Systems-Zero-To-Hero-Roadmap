import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2, diagram3 } from "./ascii";

export const title = "Distributed Transactions: 2PC vs Saga";
export const summary = "Cross-service workflows need 2PC when you must block for atomic commits, or Sagas when you can accept eventual consistency and compensating rollbacks.";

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
          <p className="text-sm mb-3">The moment your flow touches two databases or microservices, you need a plan for partial failure. We choose between blocking 2PC coordination and async sagas with compensating actions.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">Protocols to manage atomic states spanning multiple database partitions or independent microservices.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Avoid data inconsistency when operations succeed in one service but crash in another.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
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
          <p className="text-sm text-muted mb-2">When work spans multiple databases, we choose blocking coordination (2PC) or async steps with compensations (Saga):</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔒 Two-Phase Commit (2PC)</p>
              <p className="text-xs mt-1">Strict locking. Coordinator prepares all workers first. If all say YES, they commit together. If any say NO, they all roll back.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔄 Compensating Sagas</p>
              <p className="text-xs mt-1">Asynchronous chain. Services commit local transactions instantly. On mid-pipeline crash, fire reverse undo actions (refunds, cancellations).</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📬 Reliable Outbox Sync</p>
              <p className="text-xs mt-1">Write transaction data and event lines inside the SAME database. A background relay tails updates to guarantee event deliveries.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">2PC sounds safe but blocks under partition and doesn't scale — most interview answers should default to Saga for microservices. Be ready to name compensating actions: "If payment succeeds but inventory fails, we refund." Mention the outbox pattern for reliable event delivery.</p>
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
          <p className="text-sm mb-2">Cross-service writes need an explicit consistency story — 2PC, saga, or outbox. We frame the choice around three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Operations cross service boundaries (e.g. charge credit card AND reserve warehouse items in separate DBs).</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Dangling partial states (e.g. charging credit card without issuing tickets), database locks, and lost event lines.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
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
          <p className="text-sm">Walk both patterns as parallel interview paths. <strong>2PC path:</strong> coordinator prepares all participants, waits for votes, then commits or aborts — strong consistency, blocking under partition. <strong>Saga path:</strong> each service commits locally and publishes events; compensating transactions undo on failure — eventual consistency, no global lock. <strong>Outbox path:</strong> write business row and outbox row in one local transaction; relay publishes to the bus — at-least-once with idempotent consumers.</p>
          <AsciiDiagram diagram={diagram1} />
          
          <h3>Saga Compensation Model</h3>
          <p className="text-sm">Sagas execute local database commits instantly, executing rollback compensations backward on error:</p>
          <AsciiDiagram diagram={diagram2} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Default to saga for long-running flows — 2PC over HTTP microservices is a red flag. Mention idempotency keys and compensating actions; interviewers listen for those words.</p>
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
          <p className="text-sm mb-2">We compare 2PC and saga on latency, failure behavior, and operational complexity:</p>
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
          <p className="text-sm mb-2">Strong cross-service atomicity and availability pull apart — we state both sides:</p>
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
          <p className="text-sm mb-2">Coordinator failure, poison messages, and duplicate delivery are saga interview staples — we name mitigations:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🛑 Coordinator Lock Stall (2PC)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Workers hold row locks in the prepare phase. If the coordinator crashes before commit/abort, locks may never release.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Run coordinators in HA pairs, or prefer Saga orchestration on durable workflow engines (e.g. Temporal) for long-running flows.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐍 Failed Compensation</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> If a forward step fails and the compensating action (refund, cancel) also fails, the workflow stalls in a partial state.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Make compensations idempotent, retry with backoff, and route persistent failures to a DLQ for manual repair.</p>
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
          <p className="text-sm mb-2">Checkout, booking, and payment flows are where these patterns appear on the whiteboard:</p>
          <p className="text-sm">The transactional outbox bridges a local DB commit and an outbound event — the row and the outbox entry commit atomically, then a relay publishes to the message bus:</p>
          <AsciiDiagram diagram={diagram3} />
          <p className="text-sm text-muted">For Strangler migration and outbox at the microservices layer, see <strong>Microservices Patterns: Strangler, Saga, &amp; Outbox</strong> (#30).</p>
        </div>
      )
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Think distributed transactions when a user action spans multiple services that must agree or compensate:</p>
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
          <p className="text-sm mb-2">Sagas connect to message queues, idempotency, and microservices outbox patterns:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Microservices Patterns: Strangler, Saga, &amp; Outbox</strong> (#30) — production outbox/CDC wiring and Strangler migration context.</li>
            <li><strong>Message Queues Fundamentals</strong> — relaying messages safely inside choreographies.</li>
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

          <h3>When 2PC Is Not Enough: TCC &amp; 3PC (Brief)</h3>
          <p className="text-sm"><strong>TCC (Try-Confirm-Cancel)</strong> splits each service call into a reserve phase (Try), a commit (Confirm), and an undo (Cancel) — common in payment holds where 2PC row locks are too heavy. <strong>3PC</strong> adds a pre-commit phase to reduce coordinator-failure blocking but is rarely implemented in production; interviewers mention it to show you know 2PC&apos;s coordinator stall problem. Default recommendation remains: 2PC inside one region with few participants, Saga + outbox for cross-service flows.</p>
        </div>
      )
    }
  ]
};
