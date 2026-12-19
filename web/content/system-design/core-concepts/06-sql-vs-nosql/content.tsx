import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "SQL vs NoSQL Databases";
export const summary = "Pick SQL when transactions and relationships matter. Pick NoSQL when you need horizontal write scale or flexible schemas. Most real systems use both, which is polyglot persistence.";

const tableDatabaseStyles = [
  {
    "style": "Relational (SQL)",
    "schema": "Strictly typed tabular schemas",
    "tx": "Full ACID transaction support",
    "scaling": "Vertical scaling first, read replicas for reads, application-level or distributed-SQL sharding for writes"
  },
  {
    "style": "Key-Value NoSQL",
    "schema": "Schemaless key-value mappings",
    "tx": "Atomic single-key updates",
    "scaling": "Horizontal scaling (hash partitioned arrays)"
  },
  {
    "style": "Wide-Column NoSQL",
    "schema": "Column family groupings",
    "tx": "Row and single-partition atomicity (lightweight transactions for conditional writes)",
    "scaling": "Horizontal masterless ring arrays"
  },
  {
    "style": "Document NoSQL",
    "schema": "Flexible JSON/BSON documents",
    "tx": "Single-document atomicity (MongoDB also offers multi-document transactions at extra cost)",
    "scaling": "Horizontal sharding by document key (MongoDB)"
  },
  {
    "style": "Graph NoSQL",
    "schema": "Nodes and edges with traversals",
    "tx": "Per-edge or per-subgraph updates",
    "scaling": "Mostly vertical plus read replicas (Neo4j, Neptune), because partitioning a connected graph is hard"
  }
];

const tableUsage = [
  {
    "system": "Banking Ledger",
    "db": "PostgreSQL (SQL)",
    "rationale": "Financial updates demand strict ACID guarantees (atomic money moves, isolated concurrent transfers, and durable commits through the write-ahead log)."
  },
  {
    "system": "Uber Driver Tracker",
    "db": "Cassandra / Redis (NoSQL), as an illustrative choice",
    "rationale": "High-velocity coordinate telemetry needs high write throughput, and a slightly stale location is acceptable, so eventual consistency is fine."
  },
  {
    "system": "Amazon Shopping Cart",
    "db": "Dynamo-style store such as DynamoDB (NoSQL)",
    "rationale": "The original Dynamo paper was built for the cart: an always-writable store with predictable latency, where availability matters more than strict cross-item consistency."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Strict ACID Guarantees** (relational consistency checks ensure zero double-spending or orphan references)",
    "cost": "**Horizontal Scaling Walls** (splitting tables across multiple nodes requires distributed joins and 2PC coordination)"
  },
  {
    "benefit": "**Scalable Write Concurrency** (wide-column systems use append-only LSM-tree writes and partitioned data, so write throughput scales roughly with node count)",
    "cost": "**Limited Query Flexibility** (unable to join tables on-the-fly, so you must pre-denormalize data schemas per read pattern)"
  }
];

export const content: ConceptContent = {
  slug: "06-sql-vs-nosql",
  title,
  summary,
  order: 6,
  sections: [
    {
      type: "section-1",
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-3">The SQL vs NoSQL question comes up in almost every interview where you pick a database. We start from access patterns and consistency needs, because one engine rarely fits every workload, and polyglot persistence is normal at scale.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">Relational engines like PostgreSQL and MySQL enforce schemas and ACID transactions, while NoSQL families like Cassandra, DynamoDB, MongoDB, and Redis trade flexible or denormalized models for horizontal write scale. Most production systems use both.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Help you select the right persistence paradigm based on transaction safety, scalability limits, and query dynamics.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Transactional records, distributed session storage, real-time message streams, and heavy full-text search indexes.</p>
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
          <p className="text-sm text-muted mb-2">We start from access patterns and consistency needs, since one database rarely fits every workload:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">💍 Relational Normalization</p>
              <p className="text-xs mt-1">Eliminate duplication. Normalize records into distinct primary tables and join them on-the-fly using foreign key references.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🌾 Denormalized Wide-Column</p>
              <p className="text-xs mt-1">Duplicate data aggressively. In NoSQL (Cassandra), write your schemas exactly to match your read query patterns (one table per query).</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🏗️ Polyglot Persistence</p>
              <p className="text-xs mt-1">Never select 'one DB for everything'. Deploy PostgreSQL for financials, Redis for sessions, and Cassandra for telemetry history.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Saying "we'll use MongoDB because it scales" without naming the access pattern is a red flag. Lead with the query, for example "most reads are get-user-by-id and writes are append-only events", and then pick the store. Mentioning PostgreSQL plus Redis plus something else shows maturity.</p>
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
          <p className="text-sm mb-2">Database selection is an access-pattern decision, not a popularity contest. We frame it around three lenses before naming an engine:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Designing system backends, justifying storage structures, or sizing database write/read throughputs.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Table locks under peak load, JOIN-heavy queries that degrade at scale, painful schema migrations, and corruption from the wrong consistency model.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Data integrity, transactional consistency, write latency scaling, and flexible query structures.</p>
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
          <p className="text-sm">Walk polyglot persistence as interview steps. <strong>Step 1 (list hot queries):</strong> write out each read and write path before drawing schemas. <strong>Step 2 (match workloads):</strong> route ACID transactions to PostgreSQL, sessions to Redis, write-heavy logs to Cassandra, and search to Elasticsearch. <strong>Step 3 (draw CDC fan-out):</strong> show how change streams keep search indexes eventually consistent without synchronous joins. <strong>Step 4 (state consistency):</strong> name which stores are strong and which are eventual for each entity.</p>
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
          <p className="text-sm mb-2">We compare engine families by schema model, transaction bounds, and scaling paradigm, with one row per talking point:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Storage engine families</strong> span relational, key-value, wide-column, document, and graph, so pick by access pattern rather than by label:</li>
          </ul>
          <ContentTable headers={["Storage Style", "Schema Model", "Transaction Bound", "Scaling Paradigm"]} rows={tableDatabaseStyles} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Lead with "most reads are get-by-id and writes are append-only events", and then pick the store. Saying MongoDB because it scales, without naming the access pattern, is an immediate credibility hit.</p>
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
          <p className="text-sm mb-2">ACID and horizontal write scale pull in opposite directions. We articulate both sides:</p>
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
          <p className="text-sm mb-2">These failure modes appear when we pick the wrong engine for the access pattern, so we name them early:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐌 The Relational Join Collapse</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Queries that chain many <code>JOIN</code> clauses get expensive as tables grow. Without good indexes the planner falls back to large scans and sorts, which burn I/O and CPU and can starve other queries.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Implement strict indexing, pre-denormalize hot read columns, or offload heavy join lookups to a caching layer.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🛑 NoSQL Eventual Consistency Drift</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Distributed NoSQL stores (like Cassandra) rely on asynchronous replication across nodes. Readers querying different nodes immediately after a write can read stale data.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Enforce QUORUM read/write consistency settings (W + R &gt; N) inside Cassandra when you need reads to see the latest acknowledged write. This is not full linearizability, which needs lightweight transactions.</p>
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
          <p className="text-sm mb-2">Real systems mix engines deliberately. These examples show the rationale interviewers want to hear:</p>
          <ContentTable headers={["Production System", "Selected Engine", "Architectural Rationale"]} rows={tableUsage} />
        </div>
      )
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Start from query shape and consistency needs, then pick SQL, NoSQL, or both:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Database Selection When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are designing payment ledgers, inventory trackers, or booking systems where transactions MUST be ACID compliant.</li>
              <li>You must scale to handle write volumes beyond what one tuned primary sustains (often tens of thousands of writes per second depending on hardware and row size), where wide-column LSM databases or sharding become candidates.</li>
              <li>You need to store unstructured logs, chat histories, dynamic product properties, or document indexes.</li>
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
          <p className="text-sm">Database choice connects to indexing, sharding, and hash-ring routing, so these are the threads to follow when the interviewer pushes deeper. Once you commit to SQL, <Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">Indexing and Query Optimization</Link> is what keeps point lookups fast as tables grow. When a single primary can no longer hold the write volume, <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding and Partitioning</Link> spreads the data horizontally. And the hash rings that let a Cassandra wide-column cluster place keys across masterless nodes are the subject of <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent Hashing</Link>.</p>
        </div>
      )
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>ACID vs BASE Paradigms</h3>
          <p className="text-sm">Databases lean toward two design philosophies, which loosely line up with the consistency versus availability trade-off in the CAP theorem:</p>
          
          <h4>1. ACID (SQL Baseline)</h4>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>Atomicity</strong>: Entire transaction succeeds or rolls back.</li>
            <li><strong>Consistency</strong>: Database transition matches all schema constraints.</li>
            <li><strong>Isolation</strong>: Concurrent transactions do not bleed into each other.</li>
            <li><strong>Durability</strong>: Committed transactions survive power crashes (via WAL log flush).</li>
          </ul>

          <h4>2. BASE (NoSQL Baseline)</h4>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>Basically Available</strong>: The database prioritizes accepting write commands over immediate synchronization.</li>
            <li><strong>Soft State</strong>: Node replica values can drift over time without active lock enforcement.</li>
            <li><strong>Eventual Consistency</strong>: Replicas eventually sync to store identical states after update streams stop.</li>
          </ul>
          <p className="text-sm">Select ACID when consistency is absolute, and choose BASE when write availability is the scaling priority.</p>

          <h3>Access-Pattern-First Data Modeling</h3>
          <p className="text-sm">In SQL interviews, candidates often start with entity diagrams (User, Post, Comment) and hope JOINs will work at scale. In NoSQL and high-scale SQL designs, flip the process: <strong>list every read and write query first</strong>, then design tables around those access paths.</p>

          <h4>1. Start from Queries, Not Entities</h4>
          <p className="text-sm">Write down the hot paths before drawing schemas: &quot;fetch user timeline by user_id sorted by created_at DESC&quot;, &quot;lookup order by order_id&quot;, &quot;list products in category X under $50&quot;. Each distinct query pattern may need its own physical storage layout, because one normalized table cannot serve all of them efficiently at billion-row scale.</p>

          <h4>2. Denormalize for Read Paths</h4>
          <p className="text-sm">If a feed query joins Users, Posts, and LikeCounts on every page load, precompute and embed like_count and author_name directly into the Post row or a feed-specific table. You pay extra write amplification on each like, but you eliminate a three-table JOIN on every read, which is the classic read-heavy trade-off.</p>

          <h4>3. Composite Keys for Wide-Column Stores</h4>
          <p className="text-sm">In Cassandra or DynamoDB, the partition key determines which node holds the data, and the sort key orders rows within that partition. Design the composite key to match your query: <strong>(user_id, created_at)</strong> for a per-user timeline, <strong>(category_id, price)</strong> for category-sorted product browse. A query that does not include the partition key needs a full scan or a secondary index (DynamoDB Query requires the partition key, and Cassandra rejects such queries unless you add ALLOW FILTERING), which is a design failure rather than a tuning problem.</p>
          <CodeBlock language="sql" code={"-- Timeline table: one query, one table\nPRIMARY KEY ((user_id), created_at, post_id)\n-- resolves to:\nSELECT * FROM timeline WHERE user_id = ? ORDER BY created_at DESC LIMIT 20;\n\n-- Separate table for the inverse query (posts by hashtag)\nPRIMARY KEY ((hashtag), created_at, post_id)"} />

          <h4>4. When to Duplicate Data Across Tables</h4>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>Different partition keys for the same entity</strong>: Store a user&apos;s posts under <strong>user_id</strong> for their profile and under <strong>hashtag</strong> for search, which means two write paths and zero JOINs at read time.</li>
            <li><strong>Read replicas of hot fields</strong>: Copy display_name into every comment row so rendering a thread never hits the Users table.</li>
            <li><strong>Materialized counters</strong>: Maintain a denormalized follower_count column updated asynchronously rather than COUNT(*) on every profile view.</li>
          </ul>
          <p className="text-sm">Rule of thumb: duplicate when the read QPS on a JOIN path exceeds what a single node can serve, and the duplicated fields change infrequently or can tolerate brief staleness.</p>
        </div>
      )
    }
  ]
};
