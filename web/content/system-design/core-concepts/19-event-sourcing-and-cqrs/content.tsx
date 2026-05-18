import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2 } from "./ascii";

export const title = "Event Sourcing and CQRS";
export const summary = "Event sourcing and CQRS test whether you can think beyond CRUD. the primary design concern is: (1) Do you understand when audit trail matters more than query...";

const tableData_0 = [
  {
    "benefit": "**Complete audit trail**",
    "example": "Banking regulation: every transaction immutably recorded"
  },
  {
    "benefit": "**Time travel**",
    "example": "Rebuild state at any point in time (debugging, compliance, analytics)"
  },
  {
    "benefit": "**Temporal queries**",
    "example": "\"What was the cart state before the price change?\""
  },
  {
    "benefit": "**Multiple projections**",
    "example": "Same events → different read models (analytics, reporting, search index)"
  },
  {
    "benefit": "**Event replay**",
    "example": "Fix a bug → replay events with corrected logic → rebuild projections"
  },
  {
    "benefit": "**Decoupling**",
    "example": "Downstream services consume the event stream independently"
  }
];

const tableData_1 = [
  {
    "cost": "**Eventual consistency** between event log and projections",
    "mitigation": "Define staleness bounds; use synchronous projections for critical reads"
  },
  {
    "cost": "**Event versioning**: schema changes break replay",
    "mitigation": "Upcasters (transform old event format to new); never delete event types, only add"
  },
  {
    "cost": "**Query complexity**: current state requires replay",
    "mitigation": "Snapshots: periodically save current state so replay starts from snapshot, not event 0"
  },
  {
    "cost": "**Storage growth**: event log grows unbounded",
    "mitigation": "Compaction (keep latest per entity); archival to cold storage"
  },
  {
    "cost": "**Debugging complexity**: state is implicit, not explicit",
    "mitigation": "Monitoring: projection lag, event processing errors, replay duration"
  }
];

const tableData_2 = [
  {
    "problem_without_cqrs": "Complex domain logic mixed with query optimization",
    "cqrs_solution": "Command model focuses on business rules; Query model focuses on read performance"
  },
  {
    "problem_without_cqrs": "Single data model must serve both writes and reads",
    "cqrs_solution": "Write model (normalized, ACID) and Read model (denormalized, read-optimized) differ"
  },
  {
    "problem_without_cqrs": "Different scaling requirements for reads vs writes",
    "cqrs_solution": "Scale command side independently from query side"
  },
  {
    "problem_without_cqrs": "Multiple read use cases (dashboard, search, reporting) sharing one data model",
    "cqrs_solution": "Each query type gets its own optimized projection"
  }
];

const tableData_3 = [
  {
    "signal": "Read and write patterns are fundamentally different",
    "action": "CQRS worth considering"
  },
  {
    "signal": "You need multiple read-optimized views of the same data",
    "action": "CQRS shines"
  },
  {
    "signal": "Audit trail is legally required",
    "action": "Event sourcing + CQRS"
  },
  {
    "signal": "Read/write scaling requirements differ by ≥ 10×",
    "action": "CQRS lets you scale independently"
  },
  {
    "signal": "Domain logic is complex (not just CRUD)",
    "action": "CQRS helps separate concerns"
  }
];

const tableData_4 = [
  {
    "signal": "Simple CRUD application (blog, basic inventory)",
    "action": "CQRS is over-engineering"
  },
  {
    "signal": "Strong consistency between read and write models required",
    "action": "CQRS is eventually consistent"
  },
  {
    "signal": "Small team without ops capacity",
    "action": "CQRS doubles the number of data stores to manage"
  },
  {
    "signal": "Low traffic (doesn't justify the complexity)",
    "action": "Simple monolith with read replicas is sufficient"
  }
];

const tableData_5 = [
  {
    "trap": "Event sourcing for everything",
    "why_it_kills_you": "Unnecessary complexity for CRUD systems",
    "how_to_avoid": "\"Event sourcing adds audit trail and replay; we use it only for the ledger subsystem\""
  },
  {
    "trap": "No snapshot strategy",
    "why_it_kills_you": "Replay 10 years of events to rebuild state",
    "how_to_avoid": "\"Snapshots every 100K events; replay bounded to < 10 seconds\""
  },
  {
    "trap": "Tight coupling between event schema and consumers",
    "why_it_kills_you": "Changing event format breaks all consumers",
    "how_to_avoid": "Upcasting: transform old events to new format; schema registry enforces compatibility"
  },
  {
    "trap": "Ignoring projection lag",
    "why_it_kills_you": "User sees stale data after update",
    "how_to_avoid": "\"Read-your-writes within 200ms via synchronous update for critical entities\""
  },
  {
    "trap": "No idempotency on event handlers",
    "why_it_kills_you": "Replayed events cause duplicate side effects",
    "how_to_avoid": "\"Every event handler checks processed_event_ids before executing\""
  },
  {
    "trap": "Forgetting event ordering",
    "why_it_kills_you": "Events must be processed in order per entity",
    "how_to_avoid": "\"Partition by entity_id in Kafka; single-threaded handler per partition\""
  }
];

export const content: ConceptContent = {
  slug: "19-event-sourcing-and-cqrs",
  title,
  summary,
  order: 19,
  sections: [
    {
      type: "section-1",
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>Event sourcing and CQRS test whether you can think beyond CRUD. the primary design concern is: (1) Do you understand when audit trail matters more than query simplicity? (2) Can you design for independent read/write scaling? (3) Are you aware of the operational cost — eventual consistency, event versioning, projection lag? A candidate who proposes event sourcing for a simple blog underestimates the complexity. A candidate who says "never use it" misses where it's genuinely the right tool.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <h3>The Core Idea</h3>
          <p>Instead of storing the current state, store the sequence of state-changing events:</p>
          <CodeBlock language="text" code={"Traditional (CRUD):\n  Wallet Table: { user_id: 123, balance: 500 }\n\nEvent Sourcing:\n  Wallet Events: \n    [0] WalletCreated(user: 123, initial: 0)\n    [1] Deposit(user: 123, amount: 1000)\n    [2] Withdraw(user: 123, amount: 300)\n    [3] Deposit(user: 123, amount: 200)\n    [4] Withdraw(user: 123, amount: 400)\n    \n  Current balance = sum(events) = 0 + 1000 - 300 + 200 - 400 = 500"} />
          <p>The event log IS the source of truth. Current state is a derived projection.</p>
          <h3>Why Event Sourcing?</h3>
          <ContentTable headers={["Benefit","Example"]} rows={tableData_0} />
          <h3>The Cost of Event Sourcing</h3>
          <ContentTable headers={["Cost","Mitigation"]} rows={tableData_1} />
          <h3>Snapshots</h3>
          <CodeBlock language="text" code={"Event log:\n  [0]... [9999] [10000] ... [20000] ...\n\nSnapshot at offset 10000:\n  { user: 123, balance: 500, last_txn: \"txn_9999\" }\n\nTo rebuild state at offset 15000:\n  Load snapshot(10000) + replay events 10001 to 15000"} />
          <p>Snapshots bound replay time. Without snapshots, replay time grows linearly with events.</p>
          <h3>CQRS (Command Query Responsibility Segregation)</h3>
          <h3>The Core Idea</h3>
          <p>Separate the model that handles writes (commands) from the model that handles reads (queries).</p>
          <AsciiDiagram diagram={diagram1} />
          <h3>Why CQRS?</h3>
          <ContentTable headers={["Problem without CQRS","CQRS Solution"]} rows={tableData_2} />
          <h3>When to Use CQRS</h3>
          <ContentTable headers={["Signal","Action"]} rows={tableData_3} />
          <h3>When NOT to Use CQRS</h3>
          <ContentTable headers={["Signal","Action"]} rows={tableData_4} />
          <h3>Event Sourcing ≠ CQRS</h3>
          <p>You can use:</p>
          <ul>
  <li><strong>Event sourcing without CQRS</strong>: Events as audit log; still query the same model</li>
  <li><strong>CQRS without event sourcing</strong>: Separate read/write tables in same database</li>
  <li><strong>Event sourcing + CQRS</strong>: Event store as write model; projections as read models (most common combination)</li>
</ul>
          <h3>Production Architecture Example</h3>
          <AsciiDiagram diagram={diagram2} />
          <h3>Handling Read-Your-Writes</h3>
          <p>Problem: User places an order {"\u2192"} redirects to order detail {"\u2192"} order not yet in read projection (eventual consistency lag).</p>
          <p>Solutions:</p>
          <ol>
  <li><strong>Client-side</strong>: After POST, client polls GET until order appears (with timeout)</li>
  <li><strong>Server-side</strong>: Route user to same node for N seconds after write (sticky session)</li>
  <li><strong>Synchronous projection update</strong>: For critical entities, update read model synchronously in the response path</li>
  <li><strong>Client-side cache</strong>: Return order data from POST response; client renders from cache</li>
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
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_5} />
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
  <li><strong>Event Sourcing System</strong> (Problem 22): Core design — event log, CQRS, projections, snapshots</li>
  <li><strong>Payment Gateway</strong> (Problem 16): Event-sourced ledger for immutable audit trail</li>
  <li><strong>Banking Ledger</strong> (Problem 24 Batch 2): Double-entry bookkeeping as event stream</li>
  <li><strong>CDC Pipeline</strong> (Problem 31 Batch 2): Database changes as event stream {"\u2192"} CQRS projections</li>
  <li><strong>Order Management</strong> (Problem 26 Batch 3): Order lifecycle as event stream; multiple read models</li>
  <li><strong>Workflow Orchestration</strong> (Problem 32 Batch 2): Temporal uses event sourcing for durable execution</li>
  <li><strong>Stock Exchange</strong> (Problem 28): Event-sourced order book; trading journal as immutable log</li>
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
  <li>Event Sourcing: store events, not current state. State = fold over events.</li>
  <li>Benefits: audit trail, time travel, multiple projections, replay, decoupling</li>
  <li>Costs: eventual consistency, event versioning, query complexity, storage growth</li>
  <li>Snapshots: periodic state save; replay from snapshot, not event 0</li>
  <li>CQRS: separate write model (commands) from read models (queries)</li>
  <li>Use when: read/write patterns differ, multiple read views needed, audit trail required</li>
  <li>Avoid when: simple CRUD, small team, low traffic, strong read-your-writes consistency</li>
  <li>Event handlers MUST be idempotent (dedup by event ID)</li>
  <li>Event ordering: partition by entity ID; process sequentially per entity</li>
</ul>
        </div>
      ),
    },
  ],
};
