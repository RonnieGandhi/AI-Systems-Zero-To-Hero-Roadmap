import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Event Sourcing & CQRS";
export const summary = "Command Query Responsibility Segregation (CQRS) splits read and write models into isolated layers, while Event Sourcing models states as an immutable log of historical events.";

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
    "benefit": "**Complete System Auditability** (storing every historical state modification event ensures a flawless business audit trail)",
    "cost": "**Eventual Read Staleness** (updating read projections asynchronously triggers lag before reads match the latest writes)"
  },
  {
    "benefit": "**Read-Write Independent Scaling** (scale your high-volume read projection nodes infinitely without affecting write locks)",
    "cost": "**Operational Integration Overhead** (requires orchestrating event brokers, maintaining schema versions, and managing projections)"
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
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">What:</span>
              <p className="text-sm mt-1">Event Sourcing records all state updates as a sequence of immutable events; CQRS separates the logic for updating data (Commands) from querying data (Queries).</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Primary purpose:</span>
              <p className="text-sm mt-1">Scaling high-concurrency systems, providing perfect audit histories, and optimizing read/write database workloads separately.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Usually used for:</span>
              <p className="text-sm mt-1">Financial ledgers, collaborative design tools (Figma), e-commerce checkouts, and high-volume analytics systems.</p>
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
              <span className="text-xs font-bold text-accent-2 font-mono">🎬 Immutable Event Stream</span>
              <p className="text-xs mt-1">Never execute database `UPDATE` or `DELETE` statements. State updates are strictly modeled as append-only events (`OrderCreated`, `OrderCancelled`).</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🔪 Strict Command/Query Split</span>
              <p className="text-xs mt-1">Commands (writes) return zero data (only validation state). Queries (reads) bypass the write datastore, pulling directly from optimized read replicas.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">📸 Periodic Snapshots</span>
              <p className="text-xs mt-1">Avoid replaying millions of events on node reboots. Save state snapshots every N events to enable instant system state recoveries.</p>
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
              <p className="text-xs mt-1">A perfect historical audit trail is critical, or read query volumes are massive and require entirely different data models than writes.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <span className="text-xs font-bold text-accent font-mono">Avoids:</span>
              <p className="text-xs mt-1">Relational database CPU lock melts from complex aggregate queries, race conditions, and lost historical transaction details.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <span className="text-xs font-bold text-blue-400 font-mono">Optimizes For:</span>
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
          <p className="text-sm">In Event-Sourced CQRS systems, command handlers write strictly to append-only event stores, which stream changes asynchronously to update query projection tiers:</p>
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
            <li><strong>Optimized Read Projections Matrix</strong>: Designing projections per query shape:</li>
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
            <span className="text-sm font-bold text-accent">🐌 The Event Schema Evolution Dilemma</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Business requirements change over time, forcing schema updates on historical events. Since the event store is strictly append-only, modifying historical serialized JSON shapes directly is impossible.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Implement strict **Upcasting** inside your event processors (converting old JSON formats to the latest schema version on-the-fly during read replays) or preserve multi-version event handlers concurrently.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 Projection Lag & Read Staleness Spikes</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Projection engines lagging behind the event stream cause clients to receive stale states (e.g. user updates profile but does not see changes on immediate screen reload).</p>
            <p className="text-xs"><strong>Mitigation:</strong> Use **Write-Key Affinity** in your streaming processor partitions to ensure chronological event order, or implement temporary client-side state caching to mask database propagation lags.</p>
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
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Bank Ledger Transfer (Event Sourcing)</strong>: Balance is never stored directly. Instead, the balance is dynamically computed by summing the stream of credit/debit transaction event logs over time, ensuring auditability.</li>
            <li><strong>E-Commerce Catalog Search (CQRS)</strong>: Product additions write to a transactional database, while search listings route to Elasticsearch projections, preventing catalog locks.</li>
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
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Kafka Architecture & Guarantees</strong>: Serving as the high-throughput, partitioned event store.</li>
            <li><strong>Distributed Transactions: 2PC vs Saga</strong>: Sagas reacting to events emitted from the write store.</li>
            <li><strong>Message Queues Fundamentals</strong>: Relaying command events to processing pools.</li>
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
          <h3>Dual-Write Consistency Protection: CDC (Change Data Capture)</h3>
          <p className="text-sm">In CQRS architectures, updating the read projection database directly from the command handler is a dangerous pattern. If the write to the command DB succeeds, but the write to the read DB fails (or vice versa), the system drifts into permanent split-brain state.</p>
          <p className="text-sm font-semibold mb-2">**Solution: Change Data Capture (CDC)**</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>The Command Handler writes *only* to the primary relational SQL write database.</li>
            <li>A CDC engine (e.g., Debezium) tails the database's binary transaction logs (**WAL**) asynchronously.</li>
            <li>Debezium converts WAL log writes into an event stream and publishes them to a Kafka event topic.</li>
            <li>Query projection processors consume events from Kafka, updating Elasticsearch search replicas safely.</li>
          </ol>
          <p className="text-sm">This completely decouples the write and read tiers, guaranteeing eventual consistency without introducing dual-write failure points.</p>
        </div>
      )
    }
  ]
};
