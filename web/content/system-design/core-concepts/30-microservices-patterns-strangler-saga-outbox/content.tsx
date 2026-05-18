import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Microservices Patterns: Strangler, Saga, & Outbox";
export const summary = "Deconstructing monoliths demands specialized microservices patterns: deploy the Strangler Fig for zero-downtime migrations; orchestrate Sagas for multi-service transactions; use the Outbox for atomic event streams.";

const tablePatterns = [
  {
    "pattern": "Strangler Fig Migration",
    "mechanic": "API gateways steer requests incrementally from old monolith code to new microservices.",
    "role": "Ensures zero-downtime migrations; isolates rewrite risks."
  },
  {
    "pattern": "Saga Orchestration",
    "mechanic": "Coordinates multi-step distributed transactions using compensating rollbacks.",
    "role": "Maintains eventual consistency across microservice databases."
  },
  {
    "pattern": "Transactional Outbox",
    "mechanic": "Saves updates and outbox events atomically inside the same local database transaction.",
    "role": "Guarantees reliable, at-least-once outbound event delivery."
  }
];

const tableUsage = [
  {
    "system": "Legacy Monolith Modernization",
    "pattern": "Strangler Fig Migration",
    "rationale": "An API gateway intercepts `/orders` endpoints, routing them to a new isolated microservice fleet, keeping `/users` pointing to the legacy app."
  },
  {
    "system": "Reliable E-Commerce Invoicing",
    "pattern": "Transactional Outbox + Debezium CDC",
    "rationale": "Order updates write to database orders and outbox event tables inside a single SQL transaction. CDC relay tails WAL logs to stream events to Kafka."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Decoupled Scaling** (allows development teams to deploy and scale independent microservices services autonomously)",
    "cost": "**Operational Complexity** (managing distributed transactions, network latency hops, and cluster tracing requires significant tooling)"
  },
  {
    "benefit": "**Incremental Rewrite Safeties** (Strangler Fig mitigates big-bang migration rewrite failures by testing routes incrementally)",
    "cost": "**Data Synchronization Lags** (maintaining dual-write database syncs during modernizations adds data overhead)"
  }
];

export const content: ConceptContent = {
  slug: "30-microservices-patterns-strangler-saga-outbox",
  title,
  summary,
  order: 30,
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
              <p className="text-sm mt-1">Core architectural patterns designed to decouple monolithic databases and applications into independent, resilient microservices.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Primary purpose:</span>
              <p className="text-sm mt-1">Enabling incremental code migrations, maintaining atomic multi-service transactions, and guaranteeing reliable system integration streams.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Usually used for:</span>
              <p className="text-sm mt-1">Monolith-to-microservices migrations, distributed e-commerce transactions, and outbox event streams.</p>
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
              <span className="text-xs font-bold text-accent-2 font-mono">🌿 The Strangler Fig</span>
              <p className="text-xs mt-1">Never execute a 'big bang' rewrite. Wrap the old monolith in an API gateway proxy, gradually strangling old features as new microservices replace them.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">⚖️ Sagas & Compensations</span>
              <p className="text-xs mt-1">Avoid locking distributed transactions. Run local updates instantly. On failure, fire undo actions in reverse chronological order.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">📬 Atomic Outbox Delivery</span>
              <p className="text-xs mt-1">Avoid dual-write failures. Write database state updates and outbox events in a single SQL transaction, using CDC relays to publish events to Kafka.</p>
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
              <p className="text-xs mt-1">Migrating legacy monolithic codebases to microservices, or building reliable transactional e-commerce checkout systems.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <span className="text-xs font-bold text-accent font-mono">Avoids:</span>
              <p className="text-xs mt-1">Dual-write data inconsistencies, high-risk migrations outages, tight code dependencies coupling, and lost transactional events.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <span className="text-xs font-bold text-blue-400 font-mono">Optimizes For:</span>
              <p className="text-xs mt-1">Software release frequencies, deployment independence, transaction consistency boundaries, and migration safeties.</p>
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
          <p className="text-sm">API gateways route paths incrementally to new microservices during migrations, while Sidecar Proxies route internal service mesh traffic securely:</p>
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
            <li><strong>Core Microservices Patterns Matrix</strong>: Designing distributed system boundaries:</li>
          </ul>
          <ContentTable headers={["Design Pattern", "Core Execution Mechanic", "Primary Architectural Role"]} rows={tablePatterns} />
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
            <span className="text-sm font-bold text-accent">🌩️ The Database Outbox Table Bloat</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> In high-throughput databases (thousands of writes/sec), if the background outbox event relay crashes, the local `outbox` table continues accumulating events rapidly, eventually bloating database disks and degrading queries.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Implement automated, high-speed purging or partition truncation of processed records (`WHERE published = true`) in the outbox table.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 The API Gateway Routing Latency Hop</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Introducing centralized API gateways or sidecar proxies (Envoy) adds extra network serialization and deserialization hops to every request, raising baseline tail latencies (P99).</p>
            <p className="text-xs"><strong>Mitigation:</strong> Deploy lightweight, high-performance C++ sidecars, terminating SSL at edge layers and utilizing high-concurrency gRPC protocols for internal communication.</p>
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
          <ContentTable headers={["Modernization Scenario", "Pattern Selection", "Architectural Rationale"]} rows={tableUsage} />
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
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Microservices Patterns When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are designing legacy codebase modernizations where rewriting the entire monolith at once is too risky.</li>
              <li>You must coordinate multi-step workflows spanning different service databases while maintaining consistency.</li>
              <li>You need to publish transactional events to message brokers without introducing dual-write failure points.</li>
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
            <li><strong>Distributed Transactions: 2PC vs Saga</strong>: Choosing between blocking 2PC or compensation Sagas.</li>
            <li><strong>Message Queues Fundamentals</strong>: Utilizing message queues inside outbox relay systems.</li>
            <li><strong>Observability & Distributed Tracing</strong>: Tracking request paths across microservices boundaries.</li>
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
          <h3>The Anti-Corruption Layer (Domain Boundary Protection)</h3>
          <p className="text-sm">When strangling a legacy monolith, the new microservice must often query legacy tables to fetch user attributes. However, legacy datastores frequently feature convoluted schemas that violate the clean, modern domain model of the new microservice.</p>
          <p className="text-sm font-semibold mb-2">**Solution: Anti-Corruption Layer (ACL)**</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>Place a dedicated **Anti-Corruption Layer** adapter service or translation middleware between the legacy system and the new microservice.</li>
            <li>When the new microservice requests a profile:
              <CodeBlock language="text" code="New Service Request: GET /users/123 -> returns clean JSON" />
            </li>
            <li>The ACL catches the query, maps it to complex legacy calls, translates messy relational table layouts into a clean JSON structure, and returns it.</li>
          </ol>
          <p className="text-sm">This prevents legacy domain models from leaking into and corrupting the new microservice codebase, protecting domain boundaries during modernizations.</p>
        </div>
      )
    }
  ]
};
