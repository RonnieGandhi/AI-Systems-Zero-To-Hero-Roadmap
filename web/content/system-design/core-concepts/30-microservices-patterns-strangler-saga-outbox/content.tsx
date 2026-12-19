import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1, diagram2 } from "./ascii";

export const title = "Microservices Patterns: Strangler, Saga, & Outbox";
export const summary = "Three patterns for splitting monoliths safely. Strangler Fig routes traffic incrementally, Saga coordinates multi-service workflows with compensations, and Outbox publishes events atomically with local DB writes.";

const tablePatterns = [
  {
    "pattern": "Strangler Fig Migration",
    "mechanic": "API gateways steer requests incrementally from old monolith code to new microservices.",
    "role": "Enables low-downtime, reversible migrations and isolates rewrite risks."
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
          <p className="text-sm mb-3">Microservices aren't a day-one choice, since they are how we decompose a monolith once team boundaries and scale demand it. Strangler fig, saga, and outbox are the patterns interviewers expect you to name.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">Core architectural patterns designed to decouple monolithic databases and applications into independent, resilient microservices.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Enabling incremental code migrations, coordinating multi-service transactions without distributed locks (sagas give eventual consistency, not atomicity), and guaranteeing reliable system integration streams.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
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
          <p className="text-sm text-muted mb-2">Each pattern answers one question. Strangler answers how to migrate, saga answers how to keep a multi-service workflow consistent without distributed locks, and outbox answers how to update a database and publish an event without losing either one.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🌿 The Strangler Fig</p>
              <p className="text-xs mt-1">Never execute a 'big bang' rewrite. Wrap the old monolith in an API gateway proxy, gradually strangling old features as new microservices replace them.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">⚖️ Sagas & Compensations</p>
              <p className="text-xs mt-1">Avoid locking distributed transactions. Each service commits its own local transaction. On failure, fire compensating actions (semantic undos such as a refund) in reverse order. Intermediate states are visible to others, since sagas lack isolation.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📬 Atomic Outbox Delivery</p>
              <p className="text-xs mt-1">Avoid dual-write failures. Write database state updates and outbox events in a single SQL transaction, using CDC relays to publish events to Kafka.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Don't microservice everything because it sounds modern. Strangler fig for migration, saga for cross-service transactions, outbox for reliable events. Warn about distributed tracing and deployment complexity as costs.</p>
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
          <p className="text-sm mb-2">Microservices patterns manage migration, consistency, and delivery across service boundaries. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Migrating legacy monolithic codebases to microservices, or building reliable transactional e-commerce checkout systems.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Dual-write data inconsistencies, high-risk migrations outages, tight code dependencies coupling, and lost transactional events.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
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
          <p className="text-sm">Walk three patterns as parallel paths. <strong>Strangler:</strong> the proxy routes traffic so new features go to the new service while the old monolith shrinks. <strong>Saga:</strong> choreographed or orchestrated steps with compensations on failure. <strong>Outbox:</strong> an atomic local write plus an outbox row, where a relay publishes to the bus for reliable at-least-once delivery.</p>
          <h3 className="text-sm font-semibold mt-3">Diagram A: Strangler Fig, Saga, and Transactional Outbox</h3>
          <AsciiDiagram diagram={diagram1} />
          <h3 className="text-sm font-semibold mt-3">Diagram B: Service mesh sidecar (optional, for mTLS only)</h3>
          <p className="text-sm text-muted mb-2">Diagram A holds the three patterns, with the outbox as the critical path for reliable events. Service mesh sidecars (Envoy) are optional infrastructure for mTLS and observability, so mention them briefly and do not over-index unless the interviewer asks about zero-trust networking.</p>
          <AsciiDiagram diagram={diagram2} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Warn against the distributed monolith, where separate repos that must deploy together are microservices theater. Strangler lets you prove value incrementally.</p>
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
          <p className="text-sm mb-2">Strangler against a big-bang rewrite, and saga choreography against orchestration, are the comparisons we draw across migration, distributed workflow, and reliable events:</p>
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
          <p className="text-sm mb-2">Independent deployability trades against distributed complexity, so we articulate both:</p>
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
          <p className="text-sm mb-2">The distributed monolith, saga compensation gaps, and outbox relay lag are the usual pitfalls, so we volunteer them:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🌩️ The Database Outbox Table Bloat</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> In high-throughput databases (thousands of writes/sec), if the background outbox event relay crashes, the local `outbox` table continues accumulating events rapidly, eventually bloating database disks and degrading queries.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Implement automated, high-speed purging or partition truncation of processed records (`WHERE published = true`) in the outbox table. Because a relay can crash after publishing but before marking a row, delivery is at-least-once, so consumers must be idempotent (dedupe on the event id).</p>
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
          <p className="text-sm mb-2">Legacy modernization, e-commerce checkout, and event-driven architectures use these patterns:</p>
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
          <p className="text-sm mb-2">Reach for strangler when migrating live traffic, and for saga or outbox when cross-service writes must be reliable:</p>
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
          <p className="text-sm">Microservices patterns connect to distributed transactions, event streaming, and observability. Full saga orchestration against choreography is covered in <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link>, so this page does not re-explain it. The outbox and CDC projection path, where CQRS without event sourcing is the common case, is detailed in <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing and CQRS</Link>. The outbox relay publishes to the topics described in <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link>, and cross-service request correlation comes from <Link prefetch={false} href="/system-design/core-concepts/29-observability-and-distributed-tracing" className="content-internal-link">Observability and Distributed Tracing</Link>. For full builds, the <Link prefetch={false} href="/system-design/problems/22-ecommerce-platform" className="content-internal-link">E-Commerce Platform</Link> problem is a checkout saga with compensations, and the <Link prefetch={false} href="/system-design/problems/102-cdc-pipeline" className="content-internal-link">CDC Pipeline</Link> problem is a Debezium outbox relay in production.</p>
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
          <p className="text-sm font-semibold mb-2">Solution: Anti-Corruption Layer (ACL)</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>Place a dedicated <strong>Anti-Corruption Layer</strong> adapter between the legacy system and the new microservice.</li>
            <li>When the new microservice requests a profile:
              <CodeBlock language="http" code="GET /users/123   # New service request, returns clean JSON" />
            </li>
            <li>The ACL catches the query, maps it to complex legacy calls, translates messy relational table layouts into a clean JSON structure, and returns it.</li>
          </ol>
          <p className="text-sm">This prevents legacy domain models from leaking into and corrupting the new microservice codebase, protecting domain boundaries during modernizations.</p>
        </div>
      )
    }
  ]
};
