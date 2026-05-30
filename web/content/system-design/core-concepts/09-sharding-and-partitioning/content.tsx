import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Database Sharding and Partitioning";
export const summary = "Sharding breaks massive single-node persistent volumes into a cluster of independent nodes, scaling write throughput horizontally at the cost of distributed query complexity.";

const tablePartitionStrategies = [
  {
    "strategy": "Range-Based",
    "how": "Map key intervals (e.g. A-E, F-L) to specific shard nodes.",
    "pros": "Trivial to implement; ideal for clustered range queries.",
    "cons": "Creates severe hotspots (e.g. all updates on active suffix keys)."
  },
  {
    "strategy": "Hash-Based",
    "how": "Apply hash function to partition key modulo node count: `hash(key) % N`.",
    "pros": "Ensures uniform data distribution across nodes.",
    "cons": "Adding/removing nodes remaps almost 100% of keys (requires Consistent Hashing)."
  },
  {
    "strategy": "Geo-Located",
    "how": "Route user tables to nodes inside their geographic region.",
    "pros": "Sub-millisecond latency; solves local compliance laws.",
    "cons": "Complex cross-region backups and failovers."
  }
];

const tableUsage = [
  {
    "system": "Twitter Timeline Shards",
    "key": "user_id (Hash-sharded)",
    "rationale": "Queries pull timeline segments per user; sharding by `user_id` keeps reads bound to a single shard."
  },
  {
    "system": "E-Commerce Ledger",
    "key": "tenant_id (Lookup-sharded)",
    "rationale": "Multi-tenant B2B platforms isolate customers completely, routing all tenant requests to dedicated databases."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Horizontal Scalability** (bypasses the physical scale limit of a single server, scaling database QPS linearly)",
    "cost": "**No Distributed Joins** (joining tables across distinct shards is extremely slow; forces application-layer joints)"
  },
  {
    "benefit": "**Small Blast Radius** (if shard node A crashes, only 10% of users are degraded, keeping the remaining pool alive)",
    "cost": "**Loss of ACID Atomicity** (transactions span multiple shards, requiring complex 2-Phase Commit protocols)"
  }
];

export const content: ConceptContent = {
  slug: "09-sharding-and-partitioning",
  title,
  summary,
  order: 9,
  sections: [
    {
      type: "section-1",
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">Horizontal partitioning (sharding) splits single tables horizontally into separate database servers; vertical partitioning splits table columns into separate tables.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Scaling write throughput and storage capacity beyond the physical hardware limits of a single master server.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">High-volume transactional databases, heavy social timeline layers, and multi-tenant SaaS backends.</p>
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
              <p className="text-xs font-bold mt-1">🔑 The Sharding Key Rule</p>
              <p className="text-xs mt-1">Select a key (e.g. `user_id` or `tenant_id`) that routes over 90% of your common queries to a single shard, entirely avoiding cross-shard lookups.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">⚖️ Even Distribution</p>
              <p className="text-xs mt-1">Choose keys with high cardinality to distribute storage and write QPS uniformly across your database node pool.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🧬 Application Routing</p>
              <p className="text-xs mt-1">Move routing logic either into an application middleware library (e.g., Vitess) or deploy a dedicated proxy tier (e.g., Citus).</p>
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
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Database write volume outgrows physical disk write I/O speeds, or total storage requirements exceed single SSD arrays.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Primary database CPU locks during writes, slow sequential table scans, index cache churns, and massive hardware migration costs.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Write concurrency scaling, distributed storage limits, data locality latencies, and transaction boundary isolations.</p>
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
          <p className="text-sm">Evaluating the four core horizontal sharding strategies inside distributed databases:</p>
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
            <li><strong>Sharding Strategies Matrix</strong>: Categorizing partitioning models:</li>
          </ul>
          <ContentTable headers={["Strategy", "Routing Model", "Primary Benefit", "Severe Cost"]} rows={tablePartitionStrategies} />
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
            <span className="text-sm font-bold text-accent">🔥 The Celebrity Hot Shard Collapse</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Sharding by `user_id` works uniformly until a celebrity account (e.g. 100M followers) executes massive read/write activities. The destination shard node hosting that celebrity collapses under the QPS load, while other shards remain idle.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Implement a hybrid key model: append random salt suffixes to hot user keys (e.g. `celebrity_123:salt_0` to `celebrity_123:salt_9`) to spread their data across multiple shards.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 The Scatter-Gather Query Penalty</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Executing queries without specifying the partition sharding key forces the database coordinator proxy to query all shards concurrently and merge the results. This destroys throughput and maximizes tail latency.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Ensure all high-volume transactional queries include the sharding key, or maintain secondary indexes mapped in a dedicated lookup directory table.</p>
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
          <ContentTable headers={["Production System", "Sharding Key Selection", "Architectural Rationale"]} rows={tableUsage} />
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
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Sharding When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>Your database storage volume exceeds 2 Terabytes, or write requirements exceed 10,000 write QPS.</li>
              <li>You can easily isolate users/tenants data into disjoint sets with zero overlap requirements.</li>
              <li>You need to geographical locate data in specific datacenters to comply with data privacy policies (GDPR).</li>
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
            <li><strong>Consistent Hashing</strong>: Virtual node hash ring routing inside sharded databases.</li>
            <li><strong>SQL vs NoSQL Databases</strong>: Sharding comparison inside SQL vs masterless wide-column engines.</li>
            <li><strong>Database Indexing & Query Optimization</strong>: Optimizing local shards indexing pools.</li>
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
          <h3>Vertical Partitioning vs Horizontal Sharding</h3>
          <p className="text-sm">It is critical to distinguish between these two sizing dimensions:</p>
          
          <h4>1. Horizontal Sharding</h4>
          <p className="text-xs text-muted mb-2">Splits table **rows** across multiple database servers. The schema remains identical across all shards, but each shard stores a unique subset of rows. Ideal for scaling QPS and disk capacities.</p>
          
          <h4>2. Vertical Partitioning</h4>
          <p className="text-xs text-muted mb-2">Splits table **columns** into separate tables stored on different disks or servers. For example, moving a large text column (`user_bio`) or blob column (`profile_photo_blob`) out of the core `users` table into a secondary `user_profiles` table.</p>
          <p className="text-xs">**Benefit**: Reduces the size of the primary table's memory-mapped pages, significantly boosting scan speeds for common narrow queries (e.g. `SELECT username FROM users`).</p>

          <h3>When Sharding Is Premature</h3>
          <p className="text-sm">Sharding is an operational tax — cross-shard JOINs disappear, distributed transactions get harder, and rebalancing shards is a multi-week project. Before partitioning horizontally, exhaust vertical scaling and simpler wins: read replicas, connection pooling, query/index tuning, caching hot keys, and archiving cold data. A single well-tuned PostgreSQL instance often carries millions of DAU; interviewers reward candidates who shard <strong>only when measured QPS or disk size forces it</strong>, not because the problem mentions &quot;scale.&quot;</p>

          <h3>Cross-Shard Operations</h3>
          <p className="text-sm">Once sharded, queries that span keys on different partitions become expensive:</p>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>Scatter-gather</strong>: Fan out to all shards, merge results in the app layer — acceptable for rare admin reports, deadly for user-facing search at high QPS.</li>
            <li><strong>Global secondary indexes</strong>: Maintain a separate index shard keyed differently (e.g., email → user_id lookup) with async replication — adds write amplification.</li>
            <li><strong>Co-locate related data</strong>: Choose shard key so hot queries hit one partition — user_id shards user posts, orders, and settings together.</li>
          </ul>
          <p className="text-sm">Design the shard key around your <strong>hottest access path</strong>, not around entity nouns in isolation.</p>
        </div>
      )
    }
  ]
};
