import type { ConceptContent } from "@/content/content-types";
import { ContentTable } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "Database Sharding and Partitioning";
export const summary = "Sharding splits data across nodes to scale writes and storage, but your shard key determines which queries stay fast and which become expensive scatter-gather scans.";

const tablePartitionStrategies = [
  {
    "strategy": "Range-Based",
    "how": "Map key intervals (e.g. A-E, F-L) to specific shard nodes.",
    "pros": "Trivial to implement and ideal for clustered range queries.",
    "cons": "Creates severe hotspots (e.g. all updates on active suffix keys)."
  },
  {
    "strategy": "Hash-Based",
    "how": "Apply hash function to partition key modulo node count: `hash(key) % N`.",
    "pros": "Ensures uniform data distribution across nodes.",
    "cons": "Changing N remaps most keys (going from N to N+1 moves roughly N/(N+1) of them) (requires Consistent Hashing)."
  },
  {
    "strategy": "Directory (Lookup)",
    "how": "Maintain a routing table mapping keys or ranges to shard IDs.",
    "pros": "Flexible rebalancing and hot-key relocation without changing hash function.",
    "cons": "Directory service becomes a coordination bottleneck and must stay highly available."
  },
  {
    "strategy": "Geo-Located",
    "how": "Route user tables to nodes inside their geographic region.",
    "pros": "Lower latency for nearby users, and helps with data residency rules.",
    "cons": "Complex cross-region backups and failovers."
  }
];

const tableUsage = [
  {
    "system": "Twitter Timeline Shards",
    "key": "user_id (Hash-sharded)",
    "rationale": "Queries pull timeline segments per user, so sharding by `user_id` keeps reads bound to a single shard."
  },
  {
    "system": "E-Commerce Ledger",
    "key": "tenant_id (Lookup-sharded)",
    "rationale": "Multi-tenant B2B platforms isolate customers completely, routing all tenant requests to dedicated databases."
  },
  {
    "system": "URL Shortener",
    "key": "short_code (Directory lookup)",
    "rationale": "A directory table maps vanity codes to shard IDs so hot codes can be relocated without re-hashing the key space."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Horizontal Scalability** (bypasses the physical scale limit of a single server, scaling database QPS linearly)",
    "cost": "**No Distributed Joins** (joining tables across distinct shards is expensive and often forces application-layer joins)"
  },
  {
    "benefit": "**Small Blast Radius** (with 10 evenly loaded shards, if shard A crashes only about 10% of users are degraded, keeping the remaining pool alive)",
    "cost": "**Loss of ACID Atomicity** (transactions span multiple shards, requiring two-phase commit or sagas)"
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
          <p className="mb-3">You reach for sharding when a single primary can&apos;t keep up with write QPS or disk growth, but it&apos;s expensive to undo, so we only shard after caches and read replicas are exhausted.</p>
          <div className="-col gap-3">
            <div>
              <p className="font-bold concept-subsection">What:</p>
              <p className="concept-subsection">Horizontal partitioning (sharding) splits single tables horizontally into separate database servers, while vertical partitioning splits table columns into separate tables.</p>
            </div>
            <div>
              <p className="font-bold concept-subsection">Purpose:</p>
              <p className="concept-subsection">Scale write throughput and storage capacity beyond the physical hardware limits of a single master server.</p>
            </div>
            <div>
              <p className="font-bold concept-subsection">Common uses:</p>
              <p className="concept-subsection">High-volume transactional databases, heavy social timeline layers, and multi-tenant SaaS backends.</p>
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
          <p className="mb-2">The shard key is the most important decision you&apos;ll make, because it determines which queries hit one node and which fan out to every shard:</p>
          <div >
            <div >
              <p className="font-bold concept-subsection">🔑 The Sharding Key Rule</p>
              <p className="concept-subsection">Select a key (e.g. <code>user_id</code> or <code>tenant_id</code>) that routes the large majority of your common queries to a single shard, entirely avoiding cross-shard lookups.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">⚖️ Even Distribution</p>
              <p className="concept-subsection">Choose keys with high cardinality to distribute storage and write QPS uniformly across your database node pool.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">🧬 Application Routing</p>
              <p className="concept-subsection">Move routing logic either into an application middleware library or a proxy tier (Vitess runs a vtgate proxy in front of MySQL shards), or push sharding into the database itself (Citus is a PostgreSQL extension that shards tables across worker nodes).</p>
            </div>
          </div>
          <div className="concept-subsection">
            <p className="font-bold">Practical guidance</p>
            <p className="concept-subsection">Choose the shard key from the queries the product must serve. A user_id shard key supports user-local queries, but a global leaderboard needs a secondary index, a denormalized table, or a separate aggregation path.</p>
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
          <p className="mb-2">Sharding is the last resort after vertical scaling, caching, and read replicas, but when we need it, the shard key is everything. Consider three factors:</p>
          <div >
            <div >
              <p className="font-bold concept-subsection">Use when:</p>
              <p className="concept-subsection">Database write volume outgrows physical disk write I/O speeds, or total storage requirements exceed single SSD arrays.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">Avoids:</p>
              <p className="concept-subsection">Primary database CPU locks during writes, slow sequential table scans, index cache churns, and massive hardware migration costs.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">Optimizes for:</p>
              <p className="concept-subsection">Write concurrency scaling, distributed storage limits, data locality latencies, and transaction boundary isolations.</p>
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
          <p>Compare the partition strategies against the queries the design must serve. <strong>Range partitioning</strong> assigns contiguous key ranges per shard, which is great for time-series but risky for hot ranges. <strong>Hash partitioning</strong> uses <code>hash(key) mod N</code> or a consistent hash ring to give an even spread, but cross-range queries get expensive. A <strong>directory</strong> lookup service maps keys to shards, allowing flexible moves at the cost of an extra hop. <strong>Geo partitioning</strong> pins data to regions for GDPR or latency. Name the hot query, then pick the strategy that keeps most hot queries single-shard.</p>
          <AsciiDiagram diagram={diagram1} />
        
          <div className="concept-subsection">
            <p className="font-bold">Practical guidance</p>
            <p className="concept-subsection">Name your shard key in the first five minutes. If it is user_id but the product needs a global leaderboard, say how you would denormalize or scatter-gather, rather than waiting for the interviewer to catch the mismatch.</p>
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
          <p className="mb-2">Each strategy determines whether queries hit one shard or fan out to all of them, so we compare before committing:</p>
          <ul className="list-disc pl-4 space-y-1">
            <li>Partition strategy determines whether queries hit one shard or fan out to all of them:</li>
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
          <p className="mb-2">Horizontal partitioning buys write scale at the cost of cross-shard complexity, so each choice has a cost:</p>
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
          <p className="mb-2">Hot shards and scatter-gather are the classic sharding interview traps, so we volunteer fixes:</p>
          <div >
            <span className="font-bold text-accent">🔥 Celebrity Hot Shard</span>
            <p className="concept-subsection mb-2"><strong>Problem:</strong> Sharding by <code>user_id</code> works uniformly until a celebrity account (e.g. 100M followers) executes massive read/write activities. The destination shard node hosting that celebrity collapses under the QPS load, while other shards remain idle.</p>
            <p ><strong>Mitigation:</strong> Implement a hybrid key model: append random salt suffixes to hot user keys (e.g. <code>celebrity_123:salt_0</code> to <code>celebrity_123:salt_9</code>) to spread their writes across multiple shards. The cost is that reading that user&apos;s data now fans out to every salted key, so use this for write-heavy hot keys.</p>
          </div>

          <div >
            <span className="font-bold text-accent">🐢 The Scatter-Gather Query Penalty</span>
            <p className="concept-subsection mb-2"><strong>Problem:</strong> Executing queries without specifying the partition sharding key forces the database coordinator proxy to query all shards concurrently and merge the results. This destroys throughput and maximizes tail latency.</p>
            <p ><strong>Mitigation:</strong> Ensure all high-volume transactional queries include the sharding key, or maintain secondary indexes mapped in a dedicated lookup directory table.</p>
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
          <p className="mb-2">These production shard keys show how real teams co-locate data with access patterns:</p>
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
          <p className="mb-2">Shard only when measured write QPS or disk size exceeds single-node limits, not because DAU sounds big:</p>
          <div >
            <span className="font-bold text-accent-2 block mb-2">🎯 Think Sharding When:</span>
            <ul className="list-disc pl-4 space-y-1">
              <li>Measured write QPS or storage size has outgrown the largest single node you can run, even after tuning, caching and read replicas (the exact numbers depend on hardware and workload).</li>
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
          <p >Sharding connects to hash-ring routing, data modeling, and local index tuning. The virtual-node hash ring that lets a cluster add and remove nodes without remapping every key is the subject of <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent Hashing</Link>. Whether you shard a relational engine yourself or lean on a masterless wide-column store that shards for you is part of the <Link prefetch={false} href="/system-design/core-concepts/06-sql-vs-nosql" className="content-internal-link">SQL vs NoSQL Databases</Link> decision. And once a query lands on a single shard, how fast it runs still comes down to <Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">Indexing and Query Optimization</Link>.</p>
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
          <p >It is critical to distinguish between these two sizing dimensions:</p>
          
          <h4>1. Horizontal Sharding</h4>
          <p className="mb-2">Splits table <strong>rows</strong> across multiple database servers. The schema remains identical across all shards, but each shard stores a unique subset of rows. Ideal for scaling QPS and disk capacities.</p>
          
          <h4>2. Vertical Partitioning</h4>
          <p className="mb-2">Splits table <strong>columns</strong> into separate tables stored on different disks or servers. For example, moving a large text column (<code>user_bio</code>) or blob column (<code>profile_photo_blob</code>) out of the core <code>users</code> table into a secondary <code>user_profiles</code> table.</p>
          <p ><strong>Benefit</strong>: Keeps rows in the primary table narrow, so more rows fit per page and scans of common narrow queries get cheaper for common narrow queries (e.g. <code>SELECT username FROM users</code>).</p>

          <h3>When Sharding Is Premature</h3>
          <p >Sharding is an operational tax, because cross-shard JOINs disappear, distributed transactions get harder, and rebalancing shards is a multi-week project. Before partitioning horizontally, exhaust vertical scaling and simpler wins such as read replicas, connection pooling, query and index tuning, caching hot keys, and archiving cold data. A single well-tuned PostgreSQL instance often carries millions of DAU, and interviewers reward candidates who shard <strong>only when measured QPS or disk size forces it</strong>, not because the problem mentions &quot;scale.&quot;</p>

          <h3>Cross-Shard Operations</h3>
          <p >Once sharded, queries that span keys on different partitions become expensive:</p>
          <ul className="list-disc pl-4 space-y-1">
            <li><strong>Scatter-gather</strong>: Fan out to all shards and merge results in the app layer, which is acceptable for rare admin reports but deadly for user-facing search at high QPS.</li>
            <li><strong>Global secondary indexes</strong>: Maintain a separate index shard keyed differently, for example an email to user_id lookup, with async replication, which adds write amplification.</li>
            <li><strong>Co-locate related data</strong>: Choose the shard key so hot queries hit one partition, where sharding by user_id keeps a user&apos;s posts, orders, and settings together.</li>
          </ul>
          <p >Design the shard key around your <strong>hottest access path</strong>, rather than around entity nouns in isolation.</p>
        </div>
      )
    }
  ]
};
