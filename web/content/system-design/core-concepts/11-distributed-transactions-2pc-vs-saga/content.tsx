import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2, diagram3 } from "./ascii";

export const title = "Distributed Transactions: 2PC vs Saga";
export const summary = "When an operation spans multiple services (deduct payment → reserve inventory → create shipment), you can't have a single ACID transaction. designing at scal...";

const tableData_0 = [
  {
    "property": "**Atomicity**",
    "behavior": "Yes — all-or-nothing across participants"
  },
  {
    "property": "**Consistency**",
    "behavior": "Yes — all participants end in same state"
  },
  {
    "property": "**Availability**",
    "behavior": "Poor — coordinator failure blocks all participants until recovery"
  },
  {
    "property": "**Latency**",
    "behavior": "2 network round trips + disk fsync per participant"
  },
  {
    "property": "**Blocking**",
    "behavior": "During prepare phase, participants hold locks; if coordinator dies, locks held indefinitely"
  },
  {
    "property": "**Scalability**",
    "behavior": "Limited — more participants = higher latency and failure probability"
  }
];

const tableData_1 = [
  {
    "style": "**Choreography**",
    "how": "Each service listens to events and reacts; no central coordinator",
    "pros": "Loose coupling, no single point of failure",
    "cons": "Hard to understand the full workflow; implicit dependencies"
  },
  {
    "style": "**Orchestration**",
    "how": "Central saga orchestrator tells each service what to do next; handles compensation on failure",
    "pros": "Explicit workflow, easy to reason about, centralized retry/error handling",
    "cons": "Orchestrator is a single point of control (but can be made highly available)"
  }
];

const tableData_2 = [
  {
    "property": "**Atomicity**",
    "behavior": "Eventual — compensating transactions may briefly leave system in intermediate state"
  },
  {
    "property": "**Consistency**",
    "behavior": "Eventual — read models may see intermediate state"
  },
  {
    "property": "**Availability**",
    "behavior": "High — each service operates independently"
  },
  {
    "property": "**Latency**",
    "behavior": "Variable — each step is asynchronous"
  },
  {
    "property": "**Blocking**",
    "behavior": "None — no distributed locks held"
  },
  {
    "property": "**Scalability**",
    "behavior": "Good — each step is an independent local transaction"
  }
];

const tableData_3 = [
  {
    "criterion": "**Consistency requirement**",
    "use_2pc_when": "Absolute (ledger, balance)",
    "use_saga_when": "Acceptably eventual (order flow)"
  },
  {
    "criterion": "**Transaction duration**",
    "use_2pc_when": "Seconds",
    "use_saga_when": "Minutes to hours"
  },
  {
    "criterion": "**Participants**",
    "use_2pc_when": "2–3 services",
    "use_saga_when": "Many services (3+)"
  },
  {
    "criterion": "**Geography**",
    "use_2pc_when": "Single datacenter",
    "use_saga_when": "Cross-region"
  },
  {
    "criterion": "**Throughput**",
    "use_2pc_when": "Moderate",
    "use_saga_when": "High"
  },
  {
    "criterion": "**Availability target**",
    "use_2pc_when": "Can tolerate brief blocking",
    "use_saga_when": "Must be highly available"
  },
  {
    "criterion": "**Business impact of inconsistency**",
    "use_2pc_when": "Money lost",
    "use_saga_when": "Slight delay; self-correcting"
  },
  {
    "criterion": "**Operational complexity**",
    "use_2pc_when": "Coordinator management",
    "use_saga_when": "Compensation logic and testing"
  }
];

const tableData_4 = [
  {
    "trap": "Proposing 2PC for a high-scale system",
    "why_it_kills_you": "Coordinator bottleneck + blocking = unusable at scale",
    "how_to_avoid": "Discuss availability trade-off; suggest Saga instead"
  },
  {
    "trap": "Ignoring compensation failure",
    "why_it_kills_you": "\"We'll just rollback\" — but compensations can also fail",
    "how_to_avoid": "Mention retry, dead-letter queue, manual intervention"
  },
  {
    "trap": "No idempotency",
    "why_it_kills_you": "Retried steps cause duplicate charges",
    "how_to_avoid": "Explicit idempotency keys on every saga step"
  },
  {
    "trap": "Saga vs eventual consistency confusion",
    "why_it_kills_you": "Saga IS eventual consistency; don't claim strong guarantees",
    "how_to_avoid": "Acknowledge intermediate states; state your staleness bound"
  },
  {
    "trap": "Missing the outbox pattern",
    "why_it_kills_you": "How do you reliably publish events after DB writes?",
    "how_to_avoid": "Describe outbox table + relay for guaranteed at-least-once delivery"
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
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>When an operation spans multiple services (deduct payment {"\u2192"} reserve inventory {"\u2192"} create shipment), you can't have a single ACID transaction. designing at scale requires analyzing: can you choose between atomic coordination (2PC) and eventual consistency with compensation (Saga)? The wrong choice for a payment system loses money. The wrong choice for a social media post might be overly complex. The skill is matching the transaction model to the business tolerance for inconsistency.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>A single DB transaction gives you ACID:</p>
          <CodeBlock language="sql" code={"BEGIN;\n  UPDATE accounts SET balance = balance - 100 WHERE id = 1;\n  UPDATE accounts SET balance = balance + 100 WHERE id = 2;\nCOMMIT;"} />
          <p>Both succeed, or both roll back. Guaranteed.</p>
          <p>A distributed transaction spans multiple databases/services:</p>
          <CodeBlock language="text" code={"Service A: Debit user wallet\nService B: Credit merchant wallet\nService C: Record in ledger"} />
          <p>No single database can enforce atomicity. You need a protocol.</p>
          <h3>Approach 1: Two-Phase Commit (2PC)</h3>
          <h3>How It Works</h3>
          <AsciiDiagram diagram={diagram1} />
          <h3>2PC Characteristics</h3>
          <ContentTable headers={["Property","Behavior"]} rows={tableData_0} />
          <h3>When to Use 2PC</h3>
          <ul>
  <li>Within a single datacenter (low latency, reliable network)</li>
  <li>Few participants (2–3 services)</li>
  <li>Short transactions (less lock holding)</li>
  <li>When strict atomicity is mandatory (financial settlement, inventory in high-contention flash sales)</li>
  <li>When recovery time is acceptable (coordinator recovery might take minutes)</li>
</ul>
          <h3>When NOT to Use 2PC</h3>
          <ul>
  <li>Across regions (high latency, network partitions common)</li>
  <li>Many participants (failure probability kills you)</li>
  <li>Long-running transactions (locks held too long)</li>
  <li>High-throughput systems (blocking nature limits concurrency)</li>
  <li>When availability matters more than absolute consistency</li>
</ul>
          <h3>Approach 2: Saga Pattern</h3>
          <h3>How It Works</h3>
          <p>A Saga is a sequence of local transactions. Each step updates its local database and publishes an event. If a step fails, compensating transactions undo the previous steps.</p>
          <AsciiDiagram diagram={diagram2} />
          <h3>Saga Coordination Styles</h3>
          <ContentTable headers={["Style","How","Pros","Cons"]} rows={tableData_1} />
          <h3>Saga Characteristics</h3>
          <ContentTable headers={["Property","Behavior"]} rows={tableData_2} />
          <h3>Compensation Design Principles</h3>
          <ol>
  <li><strong>Idempotency</strong>: Every step and compensation must be safely retried</li>
  <li><strong>Semantic undo</strong>: "Cancel order" is not a database rollback; it's a business operation (refund payment, release inventory, send cancellation email)</li>
  <li><strong>Compensation ordering</strong>: Usually reverse of forward order</li>
  <li><strong>Compensation failure</strong>: What if the compensation fails? {"\u2192"} retry or escalate to manual intervention</li>
</ol>
          <h3>PC vs Saga — Decision Matrix</h3>
          <ContentTable headers={["Criterion","Use 2PC When","Use Saga When"]} rows={tableData_3} />
          <h3>Beyond 2PC and Saga</h3>
          <h3>Outbox Pattern (Reliable Event Publishing)</h3>
          <p>Problem: You write to your local DB AND publish an event. If either fails, you have inconsistency (DB updated but no event published, or event published but DB not updated).</p>
          <p>Solution: Write the event to an outbox table in the SAME local transaction as the data change. A separate relay process reads the outbox table and publishes events to the message broker.</p>
          <AsciiDiagram diagram={diagram3} />
          <p>This guarantees at-least-once event delivery (idempotent consumers handle duplicates).</p>
          <h3>Workflow Engines (Temporal/Cadence)</h3>
          <p>For complex long-running workflows (multi-day: approve expense {"\u2192"} manager review {"\u2192"} payment):</p>
          <ul>
  <li>Temporal provides durable execution: the workflow state is event-sourced; if the server crashes, it replays from events</li>
  <li>Activities (steps) have built-in retry, timeout, and idempotency</li>
  <li>Compensation patterns are first-class</li>
</ul>
          <h3>How to Answer in production environments</h3>
          <ol>
  <li><strong>Acknowledge the distributed transaction problem</strong>: "Since this operation spans multiple services, we can't use a single DB transaction."</li>
  <li><strong>Pick the model with reasoning</strong>: "For payment processing, I'd use Saga with orchestration because: (a) we need high availability, (b) the workflow is well-defined, (c) compensating actions exist (refund, release inventory)."</li>
  <li><strong>Detail the flow</strong>: "Step 1: Order service creates order and publishes OrderCreated. Step 2: Payment service processes. If payment fails, Step 1 compensates via OrderCancelled."</li>
  <li><strong>Address failure</strong>: "Each step is idempotent. The orchestrator retries failed steps with exponential backoff. If a compensation fails, we notify ops for manual reconciliation."</li>
  <li><strong>Discuss observability</strong>: "Each step logs a correlation ID to distributed tracing. We monitor saga completion rate and compensation rate."</li>
</ol>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_4} />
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
  <li><strong>Payment Gateway</strong> (Problem 16): Saga for authorize {"\u2192"} capture {"\u2192"} settle flow</li>
  <li><strong>Ticketing</strong> (Problem 24): Saga for seat-lock {"\u2192"} payment {"\u2192"} confirmation; compensation = release seat + refund</li>
  <li><strong>Ecommerce</strong> (Problem 23): Saga for order {"\u2192"} payment {"\u2192"} inventory {"\u2192"} shipment</li>
  <li><strong>Digital Wallet</strong> (Problem 31 Batch 3): 2PC for balance transfers (strict ACID)</li>
  <li><strong>Banking Ledger</strong> (Problem 24 Batch 2): 2PC for cross-account transfers; Saga for external integrations</li>
  <li><strong>CDC Pipeline</strong> (Problem 31 Batch 2): Outbox pattern for reliable event delivery</li>
  <li><strong>Workflow Orchestration</strong> (Problem 32 Batch 2): Saga + Temporal for long-running workflows</li>
  <li><strong>Order Management</strong> (Problem 26 Batch 3): Saga for order state machine across fulfillment, payment, shipment</li>
  <li><strong>Stock Exchange</strong> (Problem 28): Event-sourced journal (not Saga) for immutable audit trail</li>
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
  <li>2PC: atomicity via prepare + commit; blocking; coordinator SPOF; good for low-latency, few-participant, strict ACID</li>
  <li>Saga: sequence of local transactions + compensating actions; eventual consistency; high availability</li>
  <li>Choreography: services react to events (decoupled, harder to understand)</li>
  <li>Orchestration: central coordinator directs steps (explicit, centralized control)</li>
  <li>Outbox: write event + data in same local transaction; relay publishes asynchronously</li>
  <li>Every saga step MUST be idempotent (idempotency key + deduplication)</li>
  <li>Compensation design: business-level undo, retryable, potentially needs manual intervention</li>
</ul>
        </div>
      ),
    },
  ],
};
