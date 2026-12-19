import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "Indexing and Query Optimization";
export const summary = "Indexes turn full table scans into tree lookups. Match index columns to your query patterns before reaching for sharding or more hardware.";

const tableIndexTypes = [
  {
    "type": "**B+Tree** (General purpose)",
    "lookup": "O(log N)",
    "range": "Excellent (linked leaves)",
    "use_case": "Standard SQL/NoSQL primary/secondary indexes"
  },
  {
    "type": "**Hash** (Point lookup)",
    "lookup": "O(1) average",
    "range": "None (unordered keys)",
    "use_case": "Equality-only lookups, such as in-memory hash tables and PostgreSQL or MySQL MEMORY hash indexes"
  },
  {
    "type": "**Covering** (Index-only)",
    "lookup": "O(log N)",
    "range": "Excellent",
    "use_case": "Queries reading ONLY the indexed columns (zero disk row seek)"
  },
  {
    "type": "**Inverted** (Full-text)",
    "lookup": "Token-based",
    "range": "N/A",
    "use_case": "Search engines like Elasticsearch (Lucene) and PostgreSQL GIN"
  },
  {
    "type": "**Geospatial** (R-Tree, GiST, or S2/Geohash cells)",
    "lookup": "Roughly O(log N)",
    "range": "Proximity",
    "use_case": "Location queries near coords (PostGIS, Uber, MongoDB)"
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Drastically Faster Reads** (swaps slow full table scans for O(log N) lookups)",
    "cost": "**Slower Writes** (every INSERT/UPDATE/DELETE must update all secondary indexes)"
  },
  {
    "benefit": "**Efficient Range Queries & ORDER BY** (linked leaf nodes keep data physically sorted)",
    "cost": "**Memory & Disk Overhead** (large indexes consume RAM buffer space and storage)"
  },
  {
    "benefit": "**Covering Index Optimization** (serves select queries entirely from index metadata)",
    "cost": "**Maintenance Overhead** (indexes require periodic defragmentation/rebuilding)"
  }
];

const tableUsage = [
  {
    "problem": "WhatsApp Message Timeline",
    "usage": "Composite index on `(chat_thread_id, timestamp)` for rapid chat histories"
  },
  {
    "problem": "Uber Driver Dispatch Proximity",
    "usage": "Geospatial index (S2 / Geohash cells) to find nearby drivers in milliseconds"
  },
  {
    "problem": "E-commerce Faceted Search",
    "usage": "Inverted index (Elasticsearch) to filter product catalogs by color, size, price"
  },
  {
    "problem": "Instagram Feed Timeline Generation",
    "usage": "Index on `(user_id, created_at DESC)` for cursor-based user home timelines"
  },
  {
    "problem": "API Idempotency Key Validation",
    "usage": "Unique B+Tree or Hash index on `(idempotency_key)` to intercept duplicate requests"
  }
];

export const content: ConceptContent = {
  slug: "10-indexing-and-query-optimization",
  title,
  summary,
  order: 10,
  sections: [
    {
      type: "section-1",
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-3">Before you add Redis or shard the database, ask whether the right index would fix the slow query. Indexing is how you turn full table scans into millisecond lookups, and also how you accidentally slow down every write.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">An index is a secondary database access path built on top of primary tables.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Accelerating read query speeds by replacing slow full table disk scans with tree traversals. A B+Tree is wide, with hundreds of keys per node, so it is usually only a few levels deep even for hundreds of millions of rows.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Filtering rows (WHERE), sorting datasets (ORDER BY), joining tables, and resolving point lookups.</p>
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
          <p className="text-sm text-muted mb-2">An index is a sorted lookup structure, so design columns to match the WHERE and ORDER BY clauses you actually run:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔍 Secondary Access Path</p>
              <p className="text-xs mt-1">Instead of reading millions of database rows sequentially from disk, follow a tree branch directly to the row pointer in O(log N) steps.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">⚖️ Write & Memory Tax</p>
              <p className="text-xs mt-1">Indexes are not free. Every added index slows database mutations because the engine must update both the raw table and the index tree.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">⛓️ Left-to-Right Sort Order</p>
              <p className="text-xs mt-1">Composite (multi-column) indexes are sorted hierarchically. They only support queries matching from left to right (leftmost prefix rule).</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Candidates propose caching before checking indexes. Walk through the query plan: "This lookup is O(n) without an index on user_id, and a B-tree index makes it O(log n)." Mention composite index column order if the query filters on multiple fields.</p>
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
          <p className="text-sm mb-2">Indexes are how we turn full table scans into point lookups, but every index taxes writes. We frame the discussion around three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Query latencies spike, reads heavily outnumber writes, or database queries scan more than a small fraction of rows.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Full table scans, database disk I/O exhaustion, high query response variance, and CPU starvation.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Time to First Byte (TTFB), index-only reads (covering index), and stable response times under heavy concurrent loads.</p>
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
          <p className="text-sm">Walk the query path as interview steps. <strong>Step 1 (parse):</strong> SQL arrives at the optimizer. <strong>Step 2 (plan):</strong> the optimizer chooses an index seek or a sequential scan based on selectivity and stats. <strong>Step 3 (index seek):</strong> a B-tree traversal to matching rows runs in O(log n) instead of O(n). <strong>Step 4 (covering index):</strong> if all SELECT columns live in the index, skip the heap fetch. <strong>Step 5 (write path):</strong> every INSERT and UPDATE maintains index pages, so name the write amplification.</p>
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
          <p className="text-sm mb-2">These index types and optimizer behaviors are what we cite when sizing read vs write cost:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Clustered Index</strong>: Stores the table rows inside the primary key B+Tree itself, so rows are kept in key order (maximum one per table, as in InnoDB or SQL Server). PostgreSQL has no clustered index, since its tables are heaps.</li>
            <li><strong>Non-Clustered Index</strong>: A separate tree storing secondary keys pointing to primary key addresses.</li>
            <li><strong>Partial Index</strong>: Indexes only rows matching a predicate (e.g. <code>WHERE status = 'ACTIVE'</code>), which stays smaller and faster for filtered hot paths.</li>
            <li><strong>Covering Index</strong>: Includes all columns in the <code>SELECT</code> clause so the engine never touches the heap, which enables index-only scans.</li>
            <li><strong>Leftmost Prefix Rule</strong>: A composite index on <code>(A, B, C)</code> helps queries that filter on <code>A</code>, or on <code>A, B</code>, and so on. A query on <code>B</code> alone usually cannot use it efficiently (a few engines have skip-scan, but do not count on it).</li>
            <li><strong>Index type matrix</strong>, matching structure to query pattern:</li>
          </ul>
          <ContentTable headers={["Type", "Lookup", "Range", "Use Case"]} rows={tableIndexTypes} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">When you propose an index, say what query it serves and what write cost you accept. "Add an index on user_id" without naming the SELECT is half an answer.</p>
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
          <p className="text-sm mb-2">Indexes accelerate reads but slow writes, so we articulate the trade-off:</p>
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
          <p className="text-sm mb-2">Missing indexes and over-indexing both kill production systems, so we name the failure modes:</p>
          <div className="stack-md">
            <div className="p-4 rounded-xl border border-line bg-panel">
              <span className="text-sm font-bold text-accent">🚫 Leftmost Prefix Rule Violation</span>
              <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A developer builds a composite index on <code>(first_name, last_name)</code> but queries with <code>WHERE last_name = 'Smith'</code>. The optimizer usually cannot seek on that index and falls back to a full scan.</p>
              <p className="text-xs"><strong>Mitigation:</strong> Ensure query patterns align from left to right with indexed columns, or add separate indexes tailored to individual filters.</p>
            </div>

            <div className="p-4 rounded-xl border border-line bg-panel">
              <span className="text-sm font-bold text-accent">🐢 OFFSET Pagination Bottleneck</span>
              <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Standard pagination query <code>LIMIT 20 OFFSET 50000</code> gets progressively slower. The database must traverse and discard 50,000 index entries to read the target 20.</p>
              <p className="text-xs"><strong>Mitigation:</strong> Switch to cursor-based pagination (keyset pagination): <code>WHERE id &gt; :last_seen_id ORDER BY id LIMIT 20</code> to seek straight to the starting key (sort on a unique column, or add one as a tie-breaker).</p>
            </div>

            <div className="p-4 rounded-xl border border-line bg-panel">
              <span className="text-sm font-bold text-accent">❌ Wrapping Columns in Functions</span>
              <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Querying <code>WHERE LOWER(email) = 'user@example.com'</code> on an indexed <code>email</code> column usually cannot use a plain index on <code>email</code>, because the index stores the raw values rather than the function output.</p>
              <p className="text-xs"><strong>Mitigation:</strong> Query with exact casing matching the index, or construct a specialized functional index: <code>CREATE INDEX ... ON users (LOWER(email))</code>.</p>
            </div>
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
          <p className="text-sm mb-2">These patterns show where indexing changes the architecture conversation:</p>
          <ContentTable headers={["Problem", "Usage"]} rows={tableUsage} />
        </div>
      )
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Reach for index discussion when point lookups or sort-heavy queries dominate the hot path:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Database Indexing When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>Slow queries show high <code>rows_examined</code> in comparison to <code>rows_sent</code>.</li>
              <li>Your database reads far outnumber mutations (e.g. system read-heavy metadata lookup).</li>
              <li>A high volume of queries perform filters, aggregations, or strict sorting.</li>
              <li>You face relational joins (foreign key columns usually need an index to avoid slow join scans, and PostgreSQL does not create one automatically).</li>
              <li>You must guarantee domain integrity (e.g. enforcing email uniqueness).</li>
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
          <p className="text-sm">Indexing pairs naturally with partitioning and with database modeling. Once a table grows past a single node, each partition keeps its own local indexes, which is why the routing rules in <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding and Partitioning</Link> shape how useful an index actually is. The deeper choice of whether to lean on a read-optimized B+Tree engine or an append-heavy LSM-tree store, and which access patterns each serves best, is part of the <Link prefetch={false} href="/system-design/core-concepts/06-sql-vs-nosql" className="content-internal-link">SQL vs NoSQL Databases</Link> decision. Beyond those two, the same ideas extend into query execution plans, full-text inverted indexing for search, and geospatial hierarchies like S2 and H3 for proximity queries.</p>
        </div>
      )
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <p className="text-sm">In interviews, propose indexes on columns that appear in frequent WHERE, JOIN, and ORDER BY clauses, such as email for login, <code>user_id</code> on child tables, and composite keys for timeline queries. For search beyond SQL, mention Elasticsearch or PostGIS synced via CDC with acceptable lag.</p>

          <h3>Clustered vs Non-Clustered Storage Mechanics</h3>
          <p className="text-sm">In clustered indexes (e.g., MySQL's InnoDB primary key), leaf nodes store the actual physical data row on disk. In secondary non-clustered indexes, the leaf nodes store the secondary search key and the primary key as a row pointer. To retrieve non-indexed columns, the database must traverse the secondary index tree, find the primary key, and then traverse the primary clustered index tree (double lookup or <strong>key lookup</strong>).</p>

          <h3>Composite Index Rule Mathematics</h3>
          <p className="text-sm">When planning multi-column composite indexes, use the <strong>equality columns first, then the sort or range column</strong> rule of thumb (MongoDB documents a similar Equality, Sort, Range guideline):</p>
          <CodeBlock language="sql" code={`-- For Query: 
WHERE status = 'ACTIVE' AND user_id = 100 AND created_at > '2024-01-01' 
ORDER BY created_at DESC;

-- Best Composite Index columns:
(user_id, status, created_at)`} />
          <ul className="list-disc pl-4 space-y-1 text-xs">
            <li>Columns filtered with exact match (<code>=</code>) must come first.</li>
            <li>Equality columns can usually be ordered by selectivity or by which other queries share the prefix. The column used for <code>ORDER BY</code> comes next, so rows come out already sorted.</li>
            <li>Columns queried with range comparisons (<code>&gt;, &lt;, BETWEEN</code>) must come after the equality columns, because columns after a range column cannot narrow the seek. In the example above, <code>created_at</code> serves both the range and the sort, which is why it sits last.</li>
          </ul>

          <h3>Covering Indexes & Index-Only Scans</h3>
          <p className="text-sm">A covering index contains all columns requested in the query. For example, if you index <code>(user_id, status)</code> and query: <code>SELECT status FROM users WHERE user_id = 10</code>, the database reads the index leaf node directly and returns the response. It skips the heap fetch for each row, which removes most of the random I/O (PostgreSQL may still check the visibility map).</p>

          <h3>Query Execution Analysis (EXPLAIN)</h3>
          <p className="text-sm">To verify database optimizer decisions, prefix queries with <code>EXPLAIN</code> or <code>EXPLAIN ANALYZE</code>. High-performing queries will list: </p>
          <ul className="list-disc pl-4 space-y-1 text-xs">
            <li><code>type: ref</code> or <code>eq_ref</code> (using index lookup).</li>
            <li><code>Extra: Using index</code> (confirming covering index).</li>
            <li>Low <code>rows</code> scanned ratio (ideally close to returned count).</li>
            <li>Avoid <code>Extra: Using filesort</code> or <code>Extra: Using temporary</code> (an explicit sort step that may spill to disk when the sort is large). These field names are MySQL's. PostgreSQL shows <code>Index Scan</code>, <code>Index Only Scan</code> and <code>Seq Scan</code> nodes instead.</li>
          </ul>

          <h3>LSM-Tree Write Path (Cassandra, RocksDB, LevelDB)</h3>
          <p className="text-sm">B+Tree indexes optimize for read latency, but every INSERT updates random pages on disk, which hurts write-heavy workloads. <strong>Log-Structured Merge (LSM) trees</strong> flip the model: writes append sequentially to an in-memory memtable and a write-ahead log, and when the memtable fills, it flushes to immutable SST files on disk. Reads check the memtable first, then a bloom filter, then the SST layers from newest to oldest.</p>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>Write amplification</strong>: Background compaction merges SST files, so disk I/O continues after writes &quot;complete.&quot;</li>
            <li><strong>Read amplification</strong>: A key may exist in multiple SST layers until compaction runs, though bloom filters skip absent keys cheaply.</li>
            <li><strong>Interview fit</strong>: Choose LSM-backed stores for append-heavy telemetry, messaging metadata, and write-heavy KV, and choose a B+Tree OLTP engine when complex indexed reads dominate.</li>
          </ul>
        </div>
      )
    }
  ]
};
