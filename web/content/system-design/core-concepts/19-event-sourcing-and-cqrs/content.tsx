import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1, diagram2 } from "./ascii";

export const title = "Event Sourcing & CQRS";
export const summary = "Event sourcing stores state changes as an immutable append-only log, while CQRS separates write models (commands) from read models (queries) so each side can scale independently.";

const tableProjections = [
  {
    "projection": "Order Database Projection",
    "target": "PostgreSQL Read Replica",
    "rationale": "Optimized to handle basic user order detail point lookups (`GET /orders/{id}`)."
  },
  {
    "projection": "Search Catalog Projection",
    "target": "Elasticsearch Fleet",
    "rationale": "Enables complex text search and faceted product filtering queries."
  },
  {
    "projection": "Analytics Warehouse",
    "target": "ClickHouse / Snowflake",
    "rationale": "Aggregates massive volumes of historical order logs for financial reporting."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Complete audit trail** (every state change is a persisted event you can replay or inspect)",
    "cost": "**Eventual read staleness** (projections update asynchronously, so reads may lag writes briefly)"
  },
  {
    "benefit": "**Independent read/write scaling** (scale projection tiers without touching the write store)",
    "cost": "**Operational overhead** (event brokers, schema versioning, and projection workers to maintain)"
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
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-3">When audit history and temporal queries matter more than current state, we store events instead of overwriting rows. CQRS often pairs with event sourcing to separate write and read models.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">Event Sourcing records all state updates as a sequence of immutable events, while CQRS separates the logic for updating data (Commands) from querying data (Queries).</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Scaling high-concurrency systems, providing perfect audit histories, and optimizing read/write database workloads separately.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Financial ledgers, collaborative editing history, e-commerce order lifecycles, and high-volume analytics systems.</p>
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
          <p className="text-sm text-muted mb-2">Event sourcing and CQRS are <strong>independent choices</strong>. You can split read and write models without an event log, or keep an event log without CQRS. Many production systems use CQRS alone, so study the split below before committing to full event sourcing.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🎬 Immutable Event Stream</p>
              <p className="text-xs mt-1">Never execute database `UPDATE` or `DELETE` statements. State updates are strictly modeled as append-only events (`OrderCreated`, `OrderCancelled`).</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔪 Strict Command/Query Split</p>
              <p className="text-xs mt-1">Commands (writes) return little or no data, typically just an acknowledgment or the new ID. Queries (reads) bypass the write datastore, pulling directly from optimized read replicas.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📸 Snapshots &amp; Command Handling</p>
              <p className="text-xs mt-1">Replay from event 0 is O(N). Snapshots store aggregate state at offset K, and a rebuild loads the snapshot plus events since K. The command handler validates each command against current aggregate state before appending, so the log holds the audit trail and the aggregate is rebuilt from it.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Event sourcing is powerful but operationally heavy, so don't propose it for a simple CRUD app. Justify it with requirements: audit trail, replay, temporal queries. Mention snapshotting so replays don't scan millions of events.</p>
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
          <p className="text-sm mb-2">Event sourcing stores state as an append-only log of facts, while CQRS separates read and write models. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">A perfect historical audit trail is critical, or read query volumes are massive and require entirely different data models than writes.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Heavy aggregate queries locking the write database, lost history when rows are overwritten in place, and race conditions on shared mutable state.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Write throughput speeds, query latencies, audit trace accuracies, and independent service tier scaling capabilities.</p>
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
          <p className="text-sm">Walk the CQRS path as interview steps. <strong>Step 1 (command):</strong> the write side validates and appends an event to the store. <strong>Step 2 (event log):</strong> the immutable sequence is persisted in Kafka or an event store. <strong>Step 3 (projection):</strong> an async consumer builds read-optimized views in SQL, Redis, or Elasticsearch. <strong>Step 4 (query):</strong> reads hit the projection and never replay the full log. <strong>Step 5 (rebuild):</strong> a new projection replays events from offset zero.</p>
          <AsciiDiagram diagram={diagram1} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Do not enable log compaction on a true event-sourcing topic, because compaction drops intermediate events and destroys the audit trail. That detail separates textbook from production knowledge.</p>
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
          <p className="text-sm mb-2">The event store versus traditional CRUD, and synchronous versus asynchronous projections, are the characteristics we compare:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>CQRS without event sourcing</strong>: write to a normalized OLTP schema and fan out changes to Elasticsearch or Redis via CDC or outbox. There is no replayable history, but far less operational overhead. This fits most e-commerce catalog and profile search splits.</li>
            <li><strong>Event sourcing without CQRS</strong>: an append-only audit log with a single read model rebuilt from replay. This is rare alone, and is usually paired with CQRS when audit is mandatory.</li>
            <li><strong>Snapshot cadence</strong>: snapshot every N events or T minutes, storing <code>(aggregate_id, version, state_blob)</code>. On cold start, load the latest snapshot and replay events with version &gt; snapshot.version. Tune N so replay stays under your recovery time target.</li>
            <li><strong>Read projection targets</strong>: one event stream drives multiple query shapes:</li>
          </ul>
          <ContentTable headers={["Projection Model", "Target Datastore", "Architectural Rationale"]} rows={tableProjections} />
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Auditability and temporal queries trade against storage growth and complexity, so we state both:</p>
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
          <p className="text-sm mb-2">Projection lag, schema evolution, and snapshot storage are the main concerns, so we volunteer failure modes:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐌 The Event Schema Evolution Dilemma</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Business requirements change over time, forcing schema updates on historical events. Since the event store is strictly append-only, modifying historical serialized JSON shapes directly is impossible.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Use <strong>upcasting</strong> in event processors, which transforms old event payloads to the current schema on replay, or run version-specific handlers side by side during migration.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 Projection Lag & Read Staleness Spikes</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Projection engines lagging behind the event stream cause clients to receive stale states (e.g. user updates profile but does not see changes on immediate screen reload).</p>
            <p className="text-xs"><strong>Mitigation:</strong> Partition the event stream by entity key so projections process in order, and return optimistic UI state to the client while the read model catches up.</p>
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
          <p className="text-sm mb-2">Audit trails, collaborative editing, and financial ledgers use event sourcing patterns:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Bank Ledger Transfer (Event Sourcing)</strong>: Balance is never stored directly. Instead, the balance is dynamically computed by summing the stream of credit/debit transaction event logs over time, ensuring auditability.</li>
            <li><strong>E-Commerce Catalog Search (CQRS)</strong>: Product additions write to a transactional database, while search listings route to Elasticsearch projections, keeping search load off the transactional database.</li>
          </ul>
        </div>
      )
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Reach for event sourcing when complete history and replay matter, and for CQRS when read and write shapes diverge:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Event Sourcing & CQRS When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are building financial ledgers, transactional ledger sheets, or medical record tracking systems where every state change must remain auditable.</li>
              <li>Your read query volume is massively disproportionate to writes (e.g. 1000:1 read-to-write ratio) and queries require completely different database structures.</li>
              <li>You must reconstruct historic system states at specific point-in-time intervals for compliance or debugging.</li>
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
          <p className="text-sm">Event sourcing connects to durable logs, cross-service coordination, and database internals. The durable, partitioned event store that usually backs the log and its projections is <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link>. The sagas that coordinate multi-service workflows, and the outbox pattern that overlaps with CDC here, come from <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link>, with outbox-without-full-event-sourcing covered in <Link prefetch={false} href="/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox" className="content-internal-link">Microservices Patterns: Strangler, Saga, and Outbox</Link>. The CDC that feeds projection streams tails the database <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">Write-Ahead Log</Link>. And the full end-to-end build with snapshots and temporal queries is the <Link prefetch={false} href="/system-design/problems/34-event-sourcing-system" className="content-internal-link">Event Sourcing System</Link> problem.</p>
        </div>
      )
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>Snapshot Internals &amp; Command Handling</h3>
          <p className="text-sm">Snapshots are not a cache, they are a <strong>checkpoint</strong> that bounds replay time. A bank account with 10M transactions stores a snapshot at version 9,500,000 containing <code>{`{"balance": 4200.50, "version": 9500000}`}</code>. Recovery replays only events 9,500,001 to 10,000,000 to reach current state. Snapshots can live in the same event store or a separate key-value store keyed by <code>aggregate_id</code>.</p>
          <p className="text-sm">In a typical event-sourced write path, the command handler loads current aggregate state from the snapshot plus tail replay, validates the incoming command (<code>Withdraw($500)</code> fails if balance &lt; 500), then appends the resulting event. The command itself is not stored (storing commands instead is a different pattern called command sourcing), only the validated event, which keeps the log a pure state-transition history.</p>

          <h3>Dual-Write Consistency Protection: CDC (Change Data Capture)</h3>
          <p className="text-sm">In CQRS architectures, updating the read projection database directly from the command handler is a dangerous pattern. If the write to the command DB succeeds, but the write to the read DB fails (or vice versa), the system drifts into permanent split-brain state.</p>
          <p className="text-sm font-semibold mb-2">Solution: Change Data Capture (CDC) via transactional outbox</p>
          <AsciiDiagram diagram={diagram2} />
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>The Command Handler writes business state and an outbox row in a <strong>single local transaction</strong>, with no direct dual-write to the read model.</li>
            <li>A CDC engine (e.g., Debezium) tails the database&apos;s binary transaction logs (WAL) asynchronously.</li>
            <li>Debezium converts WAL/outbox rows into an event stream and publishes them to a Kafka topic.</li>
            <li>Projection processors consume events from Kafka, updating Elasticsearch or read replicas safely.</li>
          </ol>
          <p className="text-sm">This completely decouples the write and read tiers, giving eventual consistency without dual-write failure points. Delivery is at-least-once, so projection consumers must be idempotent.</p>
        </div>
      )
    }
  ]
};
