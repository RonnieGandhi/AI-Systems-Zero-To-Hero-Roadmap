import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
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
    "pros": "Loose coupling, with no single coordinator bottleneck.",
    "cons": "Highly complex dependency chains that are difficult to debug or trace."
  },
  {
    "style": "Orchestration",
    "mechanic": "Centralized: A stateful orchestrator orders service actions and schedules compensations.",
    "pros": "Explicit workflows, with centralized error, retry, and timeout controls.",
    "cons": "Orchestrator is a central dependency, so it must persist its state and fail over (durable workflow engines do this)."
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
    "use_2pc": "Few participants, close together (for example one datacenter or region)",
    "use_saga": "Many services, or participants spread across regions"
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
            <p className="text-sm mt-1">2PC sounds safe but blocks under partition and doesn't scale, so most interview answers should default to Saga for microservices. Be ready to name compensating actions: "If payment succeeds but inventory fails, we refund." Mention the outbox pattern for reliable event delivery.</p>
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
          <p className="text-sm mb-2">Cross-service writes need an explicit consistency story, whether 2PC, saga, or outbox. We frame the choice around three lenses:</p>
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
          <p className="text-sm">Walk both patterns as parallel interview paths. <strong>2PC path:</strong> the coordinator prepares all participants, waits for votes, then commits or aborts, which gives strong consistency but blocks under partition. <strong>Saga path:</strong> each service commits locally and publishes events, and compensating transactions undo on failure, which gives eventual consistency with no global lock. <strong>Outbox path:</strong> write the business row and the outbox row in one local transaction, then a relay publishes to the bus, which gives at-least-once delivery with idempotent consumers.</p>
          <AsciiDiagram diagram={diagram1} />
          
          <h3>Saga Compensation Model</h3>
          <p className="text-sm">Sagas execute local database commits instantly, executing rollback compensations backward on error:</p>
          <AsciiDiagram diagram={diagram2} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Default to saga for long-running flows, because 2PC over HTTP microservices is a red flag. Mention idempotency keys and compensating actions, which are the words interviewers listen for.</p>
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
          <p className="text-sm mb-2">Strong cross-service atomicity and availability pull apart, so we state both sides:</p>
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
          <p className="text-sm mb-2">Coordinator failure, poison messages, and duplicate delivery are saga interview staples, so we name mitigations:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🛑 Coordinator Lock Stall (2PC)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Workers hold row locks in the prepare phase. If the coordinator crashes after participants have voted YES, they are in doubt and must keep holding locks until the coordinator recovers or an operator resolves the transaction, because a prepared participant cannot safely decide alone.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Persist the coordinator's decision log and run it with failover, or prefer Saga orchestration on durable workflow engines (e.g. Temporal) for long-running flows.</p>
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
          <p className="text-sm">The transactional outbox bridges a local DB commit and an outbound event. The business row and the outbox entry commit atomically, then a relay publishes to the message bus:</p>
          <AsciiDiagram diagram={diagram3} />
          <p className="text-sm text-muted">For Strangler migration and outbox at the microservices layer, see <Link prefetch={false} href="/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox" className="content-internal-link">Microservices Patterns: Strangler, Saga, and Outbox</Link>.</p>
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
              <li>You need a cross-region workflow that stays available during failures and reaches a consistent end state through retries and compensations (Sagas), accepting that intermediate states are visible.</li>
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
          <p className="text-sm">Sagas connect to message queues, event logs, and consistency trade-offs. The production wiring for outbox and CDC, along with Strangler migration context, lives in <Link prefetch={false} href="/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox" className="content-internal-link">Microservices Patterns: Strangler, Saga, and Outbox</Link>. The transport that relays saga events safely between services inside a choreography is covered in <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues Fundamentals</Link>. Reconstructing state history from an append-only log, which pairs well with sagas, is the subject of <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing and CQRS</Link>. And the underlying reason you often cannot have strict atomicity across services is the availability-versus-consistency tension described in <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP Theorem and Consistency Models</Link>.</p>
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
          <p className="text-sm">Unlike 2PC which holds absolute transaction row locks, Sagas commit local database operations instantly. This means Sagas give up the <strong>Isolation (I)</strong> property of ACID, keeping atomicity (through compensation), consistency and durability at the service level. Two distinct anomalies can occur in production:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li><strong>Dirty Reads (Intermediate State)</strong>: A customer queries their bank balance while a Saga money transfer is executing step 1 (Debit account) but before step 2 (Credit beneficiary). The reader sees a decreased balance that might rollback later if step 2 crashes.</li>
            <li><strong>Lost Updates (Overwriting writes)</strong>: Step 1 debits balance. A separate concurrent operation updates the account balance without reading the Saga locks. When the Saga rolls back, its compensation overwrites the concurrent update.</li>
          </ol>
          <p className="text-sm"><strong>Production Countermeasures</strong>: Implement application-level safeguards like <strong>Pending Flags</strong> (e.g. mark order status as <code>PENDING_PAYMENT</code> to prevent shipping actions) or use <strong>Semantic Locks</strong> (e.g. decrement a user's *available* balance, but preserve their *actual* balance until the Saga fully completes).</p>

          <h3>When 2PC Is Not Enough: TCC &amp; 3PC (Brief)</h3>
          <p className="text-sm"><strong>TCC (Try-Confirm-Cancel)</strong> splits each service call into a reserve phase (Try), a commit (Confirm), and an undo (Cancel), which suits payment holds and seat reservations where holding 2PC row locks across services is too heavy. <strong>3PC</strong> adds a pre-commit phase so participants can make progress after a coordinator failure, but it assumes bounded network delays and can still go wrong under partitions, so it is rarely used in production, and interviewers mention it mainly to check that you know the 2PC coordinator stall problem. The default recommendation remains to use 2PC (or a database's native distributed transactions) only when participants are few, close together and under one team's control, and Saga plus outbox for cross-service flows.</p>
        </div>
      )
    }
  ]
};
