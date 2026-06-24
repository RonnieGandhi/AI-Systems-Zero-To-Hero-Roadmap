import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "SQL vs NoSQL Databases";
export const summary = "Databases dictate system limits: pick Relational (SQL) when you need strict transactional ACID guarantees; select Non-Relational (NoSQL) when you need flexible models or horizontal scale.";

const tableDatabaseStyles = [
  {
    "style": "Relational (SQL)",
    "schema": "Strictly typed tabular schemas",
    "tx": "Full ACID transaction support",
    "scaling": "Vertical scaling (rely on read replicas for reads)"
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
    "tx": "Row-level atomicity",
    "scaling": "Horizontal masterless ring arrays"
  }
];

const tableUsage = [
  {
    "system": "Banking Ledger",
    "db": "PostgreSQL (SQL)",
    "rationale": "Financial updates demand strict ACID guarantees (Atomic money moves, Isolated records, and durable WAL locks)."
  },
  {
    "system": "Uber Driver Tracker",
    "db": "Cassandra / Redis (NoSQL)",
    "rationale": "High-velocity coordinate telemetry updates require high-write scaling, eventually matching eventual consistency."
  },
  {
    "system": "Amazon Shopping Cart",
    "db": "DynamoDB (NoSQL)",
    "rationale": "Predictable latency, decentralized write availability, and absolute resilience override transaction relationships."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Strict ACID Guarantees** (relational consistency checks ensure zero double-spending or orphan references)",
    "cost": "**Horizontal Scaling Walls** (splitting tables across multiple nodes requires distributed joints and 2PC coordination)"
  },
  {
    "benefit": "**Scalable Write Concurrency** (wide-column systems bypass locking completely using append-only LSM-trees, scaling linearly)",
    "cost": "**Limited Query Flexibility** (unable to join tables on-the-fly; must pre-denormalize data schemas per read pattern)"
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
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">Structured Relational databases (PostgreSQL, MySQL) mapping strict tables vs unstructured/semi-structured Non-Relational stores (Cassandra, DynamoDB, MongoDB).</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Selecting the optimal data persistence paradigm based on transaction safety requirements, scalability limits, and query dynamics.</p>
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
          <p className="text-sm text-muted mb-2">How should I think about this inside system architectures?</p>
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
              <p className="text-xs mt-1">Designing system backends, justifying storage structures, or sizing database write/read throughputs.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Database locks during peak traffic, relational JOIN melts under high scales, schema migrations downtime, and data corruption.</p>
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
          <p className="text-sm">Modern distributed platforms deploy a **Polyglot Persistence** pattern, routing different business models to the optimal database engines:</p>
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
            <li><strong>Storage Paradigm Classifications</strong>: Structuring persistence bounds:</li>
          </ul>
          <ContentTable headers={["Storage Style", "Schema Model", "Transaction Bound", "Scaling Paradigm"]} rows={tableDatabaseStyles} />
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
            <span className="text-sm font-bold text-accent">🐌 The Relational Join Collapse</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Executing queries with multiple nested tables `JOIN` statements scales quadratically. As tables hit millions of rows, joins trigger disk table scans, locking the database engine.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Implement strict indexing, pre-denormalize hot read columns, or offload heavy joint lookups to a caching layer.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🛑 NoSQL Eventual Consistency Drift</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Distributed NoSQL stores (like Cassandra) rely on asynchronous replication across nodes. Readers querying different nodes immediately after a write can read stale data.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Enforce QUORUM read/write consistency settings (W + R &gt; N) inside Cassandra when strong consistency is required.</p>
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
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Database Selection When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are designing payment ledgers, inventory trackers, or booking systems where transactions MUST be ACID compliant.</li>
              <li>You must scale to handle write volumes exceeding 50,000 QPS (wide-column LSM append-only databases).</li>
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
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Database Indexing & Query Optimization</strong>: Optimizing point lookup speeds in SQL.</li>
            <li><strong>Sharding & Database Partitioning</strong>: Spreading SQL databases horizontally.</li>
            <li><strong>Consistent Hashing</strong>: Hash rings in Cassandra Wide-Column clusters.</li>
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
          <h3>ACID vs BASE Paradigms</h3>
          <p className="text-sm">Databases represent two opposing design philosophies on the CAP theorem spectrum:</p>
          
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
          <p className="text-sm">Select ACID when consistency is absolute; choose BASE when write availability is the scaling priority.</p>

          <h3>Access-Pattern-First Data Modeling</h3>
          <p className="text-sm">In SQL interviews, candidates often start with entity diagrams (User, Post, Comment) and hope JOINs will work at scale. In NoSQL and high-scale SQL designs, flip the process: **list every read and write query first**, then design tables around those access paths.</p>

          <h4>1. Start from Queries, Not Entities</h4>
          <p className="text-sm">Write down the hot paths before drawing schemas: &quot;fetch user timeline by user_id sorted by created_at DESC&quot;, &quot;lookup order by order_id&quot;, &quot;list products in category X under $50&quot;. Each distinct query pattern may need its own physical storage layout — one normalized table cannot serve all of them efficiently at billion-row scale.</p>

          <h4>2. Denormalize for Read Paths</h4>
          <p className="text-sm">If a feed query joins Users + Posts + LikeCounts on every page load, precompute and embed like_count and author_name directly into the Post row (or a feed-specific table). You pay extra write amplification on each like, but eliminate a three-table JOIN on every read — the classic read-heavy trade-off.</p>

          <h4>3. Composite Keys for Wide-Column Stores</h4>
          <p className="text-sm">In Cassandra or DynamoDB, the partition key determines which node holds the data; the sort key orders rows within that partition. Design the composite key to match your query: <strong>(user_id, created_at)</strong> for a per-user timeline, <strong>(category_id, price)</strong> for category-sorted product browse. A query that does not include the partition key triggers a full cluster scan — a design failure, not a tuning problem.</p>
          <CodeBlock language="text" code={"# Timeline table — one query, one table\nPRIMARY KEY ((user_id), created_at, post_id)\n→ SELECT * FROM timeline WHERE user_id = ? ORDER BY created_at DESC LIMIT 20\n\n# Separate table for the inverse query (posts by hashtag)\nPRIMARY KEY ((hashtag), created_at, post_id)"} />

          <h4>4. When to Duplicate Data Across Tables</h4>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>Different partition keys for the same entity</strong>: Store a user&apos;s posts under <strong>user_id</strong> for their profile and under <strong>hashtag</strong> for search — two write paths, zero JOINs at read time.</li>
            <li><strong>Read replicas of hot fields</strong>: Copy display_name into every comment row so rendering a thread never hits the Users table.</li>
            <li><strong>Materialized counters</strong>: Maintain a denormalized follower_count column updated asynchronously rather than COUNT(*) on every profile view.</li>
          </ul>
          <p className="text-sm">Rule of thumb: duplicate when the read QPS on a JOIN path exceeds what a single node can serve, and the duplicated fields change infrequently or can tolerate brief staleness.</p>
        </div>
      )
    }
  ]
};
