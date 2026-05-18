import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2 } from "./ascii";

export const title = "Scaling 0 to 1M Users";
export const summary = "Scaling is the systematic process of evolving application tiers, decoupling databases, caching bottlenecks, and sharding persistent layers to matches mounting traffic pressures.";

const tableDataTiers = [
  {
    "stage": "Level 1: Single Node Monolith",
    "users": "0 to 1,000 Users",
    "focus": "Simplicity, rapid feature validation, low cost.",
    "infra": "App and Database share a single server container (e.g. AWS EC2 instance)."
  },
  {
    "stage": "Level 2: Multi-Tier Cache",
    "users": "1,000 to 100,000 Users",
    "focus": "Offload read query pressures from primary database.",
    "infra": "Dedicated application server + standalone DB instance + Redis cache + DB secondary replicas."
  },
  {
    "stage": "Level 3: Horizontal LB Scale",
    "users": "100,000 to 500,000 Users",
    "focus": "Eliminate server bottlenecks, support failover survivability.",
    "infra": "Stateless app server pool behind Load Balancer (L7) + Anycast DNS + CDN edge caching."
  },
  {
    "stage": "Level 4: Database Sharding",
    "users": "500,000 to 1M+ Users",
    "focus": "Scale database storage capacity and write throughput.",
    "infra": "Microservices division + Kafka queue decoupling + horizontally sharded database clusters."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Stateless Server Scaling** (stateless instances let you scale application servers horizontally in seconds behind LBs)",
    "cost": "**Database Bottleneck Pressures** (databases are stateful; scaling write capacities requires complex partition sharding)"
  },
  {
    "benefit": "**Microservices Decoupling** (independent teams deploy isolated boundaries dynamically, boosting velocity)",
    "cost": "**Distributed Operational Complexity** (managing distributed transactions, tracing, network latency, and RPC errors)"
  }
];

export const content: ConceptContent = {
  slug: "04-scaling-0-to-1m-users",
  title,
  summary,
  order: 4,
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
              <p className="text-sm mt-1">The progressive architectural roadmap to expand a software system from a single server container to a distributed microservice network.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Primary purpose:</span>
              <p className="text-sm mt-1">Preventing resource exhaustion, server downtime, and write/read chokepoints under scaling workloads.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Usually used for:</span>
              <p className="text-sm mt-1">Scaffolding high-level design structures, justifying scalability, and proving architecture maturity.</p>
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
              <span className="text-xs font-bold text-accent-2 font-mono">📦 Separate App & DB</span>
              <p className="text-xs mt-1">First step of scaling: move the database off the application server to its own dedicated node with optimized disk I/O.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🧱 Go Stateless First</span>
              <p className="text-xs mt-1">Store user sessions inside Redis rather than server memory. This lets you boot up/kill application nodes dynamically behind a load balancer.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🔪 Shard the Writes</span>
              <p className="text-xs mt-1">Caches and read replicas scale reads indefinitely, but scaling high-volume writes eventually requires sharding primary tables across nodes.</p>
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
              <p className="text-xs mt-1">Evaluators evaluate your capability to design evolutionary systems, rather than jumping straight to complex, over-engineered architectures.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <span className="text-xs font-bold text-accent font-mono">Avoids:</span>
              <p className="text-xs mt-1">Premature optimization, wasting operational budgets on unused clusters, and system collapses due to unshielded database hotspots.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <span className="text-xs font-bold text-blue-400 font-mono">Optimizes For:</span>
              <p className="text-xs mt-1">Operational budget economy, infrastructure simplicity, developer velocity, and system resilience.</p>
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
          <p className="text-sm">In a horizontally scaled system, stateless web servers leverage distributed caching and replicas to keep database utilization low:</p>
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
            <li><strong>Progressive Scaling Matrix</strong>: Match the system design stage to users metrics:</li>
          </ul>
          <ContentTable headers={["Stage", "User Scale", "Core Focus", "Architecture Details"]} rows={tableDataTiers} />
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
            <span className="text-sm font-bold text-accent">🐌 The Statefulness Scaling Wall</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Storing user session data (or local caching files) directly inside application server disk/memory forces sticky routing rules. If a server dies, active users lose their state immediately.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Enforce total app statelessness by extracting session storage to an external memory tier (Redis) or utilizing JWT tokens.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 Primary Database Write Exhaustion</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Read replicas scale read queries infinitely, but write queries must still route to the single primary database instance, eventually exhausting disk I/O.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Introduce write-decoupling buffers (e.g. Kafka or SQS queues) or partition primary databases horizontally via sharding keys.</p>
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
          <p className="text-sm">At enterprise scale, monolithic components split into isolated service meshes to segment operational blast radiuses:</p>
          <AsciiDiagram diagram={diagram2} />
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
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Progressive Scaling When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>The evaluator requests a comprehensive roadmap showing how your whiteboard design handles future user metrics leaps.</li>
              <li>You are designing web-based transactional systems with rapid business growth expectations.</li>
              <li>You must prove why horizontal scaling is mathematically superior to expensive high-tier hardware nodes (vertical scaling).</li>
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
            <li><strong>Caching Patterns & Invalidation</strong>: Offloading active read queries.</li>
            <li><strong>Database Indexing & Query Optimization</strong>: Maximizing database instance throughput boundaries.</li>
            <li><strong>Sharding & Database Partitioning</strong>: Dynamic horizontal database expansion.</li>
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
          <h3>The Shared-Nothing Architecture</h3>
          <p className="text-sm">To scale horizontally to 1M+ active users, production systems embrace the **Shared-Nothing (SN) Architecture**. In this model:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>Stateless app servers operate fully independently, maintaining zero shared execution locks or file handles.</li>
            <li>Request context is passed inside cookies or transient header tokens (JWT).</li>
            <li>Any active node can process any user request. If node A crashes, the load balancer steers packets to node B without session losses.</li>
          </ol>
          <p className="text-sm">This decouples the system's execution bounds completely, turning server capacity into an elastic utility.</p>
        </div>
      )
    }
  ]
};
