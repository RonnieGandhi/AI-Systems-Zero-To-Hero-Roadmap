import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1, diagram2 } from "./ascii";

export const title = "Scaling 0 to 1M Users";
export const summary = "Scaling is a staged roadmap: separate app from database, add caching and replicas, go stateless behind a load balancer, then shard only when measured write or storage limits force it.";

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
    "users": "500,000 to 1M+ Users (only if measured limits demand it)",
    "focus": "Scale database storage capacity and write throughput once one primary is provably the limit.",
    "infra": "Microservices division + Kafka queue decoupling + horizontally sharded database clusters."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Stateless Server Scaling** (stateless instances let you scale application servers horizontally in minutes or less behind LBs)",
    "cost": "**Database Bottleneck Pressures** (databases are stateful, so scaling write capacity requires complex partition sharding)"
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
          <p className="text-sm mb-3">When an interviewer asks &quot;how would this scale to a million users?&quot; they want a staged roadmap, not a Kubernetes cluster on slide one. We add complexity only when a measured bottleneck forces our hand.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">The path from a single server to a distributed setup: separate tiers, cache reads, scale stateless app servers, then partition writes when one node is not enough.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Add capacity only when a measured bottleneck appears, not because the problem mentions millions of users.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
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
          <p className="text-sm text-muted mb-2">We scale in stages, solving one bottleneck before adding the next layer of complexity:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📦 Separate App & DB</p>
              <p className="text-xs mt-1">First step of scaling: move the database off the application server to its own dedicated node with optimized disk I/O.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🧱 Go Stateless First</p>
              <p className="text-xs mt-1">Store user sessions inside Redis rather than server memory. This lets you boot up/kill application nodes dynamically behind a load balancer.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔪 Shard the Writes</p>
              <p className="text-xs mt-1">Caches and read replicas scale reads a long way, but scaling high-volume writes eventually requires sharding primary tables across nodes.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">The biggest trap is jumping straight to microservices and sharding because the prompt says &quot;1M users.&quot; Walk through levels 1 to 4, tie each step to a bottleneck such as read load, session stickiness, or write QPS, and mention that you would validate with back-of-the-envelope math before splitting databases.</p>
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
          <p className="text-sm mb-2">Scaling interviews test whether we add complexity on purpose or by reflex. We justify each layer with a measured bottleneck, using three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Interviewers want a staged roadmap, not a jump to microservices and sharding on day one.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Premature optimization, wasting operational budgets on unused clusters, and system collapses due to unshielded database hotspots.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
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
          <p className="text-sm">Walk Levels 3 and 4 as staged interview steps, not a final-state diagram. <strong>Step 1 (separate tiers):</strong> pull the database off the app server so CPU and disk I/O do not fight. <strong>Step 2 (cache hot reads):</strong> Redis shields the primary from repeat queries. <strong>Step 3 (go stateless):</strong> sessions live in Redis or a JWT so any app node can serve any user. <strong>Step 4 (horizontal app pool):</strong> an L7 load balancer distributes across identical stateless instances. <strong>Step 5 (CDN edge):</strong> static and cacheable API responses terminate close to users. <strong>Step 6 (shard writes):</strong> reach for this only when back-of-the-envelope math proves single-primary limits are exceeded.</p>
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
          <p className="text-sm mb-2">We tie each growth stage to a user band and a bottleneck, and the table is our interview roadmap rather than a day-one blueprint:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li>Each scaling stage adds one layer of complexity, so match infrastructure to measured bottlenecks rather than user-count labels alone. The user bands below are rough teaching guides, not thresholds. A well-indexed single primary with replicas and a cache often serves millions of users when the workload is read-heavy, so the real trigger for each stage is a measured limit in CPU, disk I/O, connections, or write QPS:</li>
          </ul>
          <ContentTable headers={["Stage", "User Scale", "Core Focus", "Architecture Details"]} rows={tableDataTiers} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Say out loud: "I would validate with back-of-envelope math before sharding." That one line separates candidates who scale on user-count labels from those who scale on measured QPS.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Horizontal scaling is not free. We name what we buy and what we pay:</p>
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
          <p className="text-sm mb-2">These are the walls candidates hit when they skip stages, so we call them out before the interviewer does:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐌 The Statefulness Scaling Wall</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Storing user session data (or local caching files) directly inside application server disk/memory forces sticky routing rules. If a server dies, active users lose their state immediately.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Enforce total app statelessness by extracting session storage to an external memory tier (Redis) or utilizing JWT tokens.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 Primary Database Write Exhaustion</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Read replicas scale read queries well (with some replication lag), but every write must still go to the single primary database instance and be replayed on each replica, eventually exhausting disk I/O.</p>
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
          <p className="text-sm mb-2">The diagram below is an illustrative Level 4 decomposition, not a prescription to microservice everything on day one. We use it to show we know what microservices look like. The user bands in the scaling matrix are order-of-magnitude guides, so always reconcile them against your back-of-the-envelope QPS math before splitting services:</p>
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
          <p className="text-sm mb-2">Reach for progressive scaling when the interviewer wants a roadmap, not a single snapshot:</p>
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
          <p className="text-sm">Each scaling stage leans on caching, indexing, and partitioning, so these concepts are the natural next deep dives. Before you ever shard, <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link> is what offloads the hot reads that would otherwise overwhelm the primary. <Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">Indexing and Query Optimization</Link> raises the throughput ceiling of a single node so you delay partitioning as long as possible. And once writes or disk genuinely exceed one primary, <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding and Partitioning</Link> is how you split the data horizontally.</p>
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
          <p className="text-sm">To scale horizontally to 1M+ active users, production systems embrace the <strong>Shared-Nothing (SN) Architecture</strong>. In this model:</p>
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
