import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Indexing and Query Optimization";
export const summary = "Most production outages are not compute failures — they're slow queries. A candidate who designs the data model but doesn't discuss indexes hasn't actually d...";

const tableData_0 = [
  {
    "index_type": "**B-Tree / B+Tree**",
    "lookup": "O(log n)",
    "range": "Excellent",
    "use_case": "General purpose — most SQL default indexes"
  },
  {
    "index_type": "**Hash**",
    "lookup": "O(1)",
    "range": "None",
    "use_case": "Point lookups by exact key (Redis, some SQL)"
  },
  {
    "index_type": "**Composite**",
    "lookup": "O(log n) per prefix",
    "range": "Per prefix columns",
    "use_case": "Multi-column queries: \\`WHERE a=X AND b=Y ORDER BY c\\`"
  },
  {
    "index_type": "**Covering**",
    "lookup": "Same as underlying",
    "range": "Same",
    "use_case": "Index contains all needed columns → no table lookup"
  },
  {
    "index_type": "**Full-Text**",
    "lookup": "Token-based",
    "range": "N/A",
    "use_case": "Text search (Elasticsearch, PostgreSQL GIN/GiST)"
  },
  {
    "index_type": "**Geospatial**",
    "lookup": "R-tree, Geohash",
    "range": "Proximity",
    "use_case": "Location queries (PostGIS, MongoDB 2dsphere)"
  },
  {
    "index_type": "**Bitmap**",
    "lookup": "Bitwise operations",
    "range": "Limited",
    "use_case": "Low-cardinality columns (status, category, flag)"
  },
  {
    "index_type": "**Inverted**",
    "lookup": "Term → Document mapping",
    "range": "N/A",
    "use_case": "Search engines (Elasticsearch, Lucene)"
  }
];

const tableData_1 = [
  {
    "action": "Add index",
    "impact": "+Read speed, -Write speed (every INSERT/UPDATE/DELETE must update index), +Storage"
  },
  {
    "action": "Remove index",
    "impact": "-Read speed, +Write speed, -Storage"
  },
  {
    "action": "Wider index (more columns)",
    "impact": "More queries covered, larger index size, slower writes"
  },
  {
    "action": "Narrower index",
    "impact": "Faster writes, less coverage, more table lookups"
  },
  {
    "action": "Covering index",
    "impact": "Reads never touch main table (fastest), but widest index (largest storage)"
  }
];

const tableData_2 = [
  {
    "trap": "No indexes mentioned",
    "why_it_kills_you": "Data model without access optimization is incomplete",
    "how_to_avoid": "For each entity, describe at least one index: \"We'd index user_id for timeline queries\""
  },
  {
    "trap": "Wrong composite column order",
    "why_it_kills_you": "Index exists but the optimizer can't use it",
    "how_to_avoid": "Follow: equality first → range → sort"
  },
  {
    "trap": "OFFSET pagination",
    "why_it_kills_you": "Doesn't scale past page ~10",
    "how_to_avoid": "Use cursor-based pagination (WHERE id > last_seen_id)"
  },
  {
    "trap": "Ignoring write penalty",
    "why_it_kills_you": "Every index slows writes; too many = write bottleneck",
    "how_to_avoid": "\"We'd index user_id, created_at; no more until we measure\""
  },
  {
    "trap": "No query analysis",
    "why_it_kills_you": "Guessing which queries are slow instead of measuring",
    "how_to_avoid": "Mention query profiling (EXPLAIN, slow query log)"
  },
  {
    "trap": "Function on indexed column",
    "why_it_kills_you": "\\`WHERE LOWER(email) = 'x'\\` defeats index",
    "how_to_avoid": "Index computed column or use functional index"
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
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>Most production outages are not compute failures — they're slow queries. A candidate who designs the data model but doesn't discuss indexes hasn't actually designed a working system. systems require: (1) Can you identify which queries need indexes? (2) Do you understand composite index ordering? (3) Are you aware of the trade-off between read speed and write speed?</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <h3>What an Index Does</h3>
          <p>An index is a secondary data structure that provides an alternative access path to data. Without an index, the DB scans every row (full table scan). With an index, it traverses a B-tree (O(log n)) or hash table (O(1)) to find matching rows.</p>
          <h3>Index Types</h3>
          <ContentTable headers={["Index Type","Lookup","Range","Use Case"]} rows={tableData_0} />
          <h3>The B+Tree Index (Most Common)</h3>
          <AsciiDiagram diagram={diagram1} />
          <ul>
  <li>Internal nodes: keys for navigation</li>
  <li>Leaf nodes: actual row pointers (or data in clustered indexes)</li>
  <li>Linked leaf nodes enable efficient ORDER BY and range scans</li>
</ul>
          <h3>Composite Indexes — The Most production-Relevant</h3>
          <p>A composite index on \<code>(A, B, C)\</code> supports these queries efficiently:</p>
          <ul>
  <li>\<code>WHERE A = ?\</code> — uses A</li>
  <li>\<code>WHERE A = ? AND B = ?\</code> — uses A + B</li>
  <li>\<code>WHERE A = ? AND B = ? AND C = ?\</code> — uses all three</li>
  <li>\<code>WHERE A = ? ORDER BY B\</code> — uses A for filter, B for sort</li>
  <li>\<code>WHERE A = ? AND C = ?\</code> — uses A only; C is skipped (B is missing)</li>
</ul>
          <p>It does NOT efficiently support:</p>
          <ul>
  <li>\<code>WHERE B = ?\</code> — index on (A, B) is useless without A (leftmost prefix rule)</li>
  <li>\<code>WHERE C = ?\</code> — useless</li>
  <li>\<code>WHERE B = ? AND C = ?\</code> — useless</li>
</ul>
          <h3>Index Column Ordering Rule</h3>
          <ol>
  <li><strong>Equality columns first</strong> (WHERE col = ?)</li>
  <li><strong>Range/Order columns next</strong> (WHERE col &gt; ? or ORDER BY col)</li>
  <li><strong>Selective columns before less-selective</strong> (unique values before binary flags)</li>
</ol>
          <p>Example: Query: \<code>WHERE status = 'ACTIVE' AND user_id = 123 AND created_at &gt; '2024-01-01' ORDER BY created_at DESC\</code></p>
          <p>Best index: \<code>(user_id, status, created_at)\</code></p>
          <ul>
  <li>\<code>user_id\</code> is most selective (many unique values)</li>
  <li>\<code>status\</code> is an equality filter (low cardinality but useful after user_id)</li>
  <li>\<code>created_at\</code> supports both the range filter and the ORDER BY</li>
</ul>
          <h3>Index Trade-offs</h3>
          <ContentTable headers={["Action","Impact"]} rows={tableData_1} />
          <p><strong>Rule of thumb</strong>: Index only what queries need. Monitor slow query logs. Add incrementally.</p>
          <h3>Database-Specific Indexing Notes</h3>
          <h3>MySQL/PostgreSQL</h3>
          <ul>
  <li>Primary key is always a clustered index (data physically ordered by PK)</li>
  <li>Secondary indexes store PK as row pointer</li>
  <li>EXPLAIN ANALYZE to verify index usage</li>
  <li>Partial indexes: \<code>CREATE INDEX ... WHERE status = 'ACTIVE'\</code> (index only active rows)</li>
</ul>
          <h3>MongoDB</h3>
          <ul>
  <li>Default _id index is B-tree on \<code>_id\</code></li>
  <li>Compound indexes follow same leftmost-prefix rule</li>
  <li>Multikey indexes for array fields</li>
  <li>Text indexes for full-text search</li>
  <li>TTL indexes auto-delete documents after expiry</li>
</ul>
          <h3>Elasticsearch</h3>
          <ul>
  <li>Inverted index: term {"\u2192"} list of document IDs + positions</li>
  <li>Analyzers tokenize text before indexing</li>
  <li>Doc values: columnar storage for sorting/aggregations (separate from inverted index)</li>
  <li>Segment merging: immutable mini-indexes merged in background</li>
</ul>
          <h3>Cassandra</h3>
          <ul>
  <li>Primary key = (partition_key, clustering_columns)</li>
  <li>Partition key determines which node stores the data</li>
  <li>Clustering columns determine on-disk sort order within a partition</li>
  <li>No secondary indexes by default (they require scatter-gather); use materialized views or manually maintained lookup tables</li>
</ul>
          <h3>Query Optimization Patterns</h3>
          <h3>1. Pagination at Scale</h3>
          <p><strong>Bad</strong> (OFFSET-based):</p>
          <CodeBlock language="sql" code={"SELECT * FROM posts ORDER BY created_at DESC LIMIT 20 OFFSET 100000;"} />
          <p>{"\u2192"} Must scan and discard 100,020 rows. Gets slower as offset grows.</p>
          <p><strong>Good</strong> (Keyset/Cursor-based):</p>
          <CodeBlock language="sql" code={"SELECT * FROM posts WHERE created_at < '2024-01-15' ORDER BY created_at DESC LIMIT 20;"} />
          <p>{"\u2192"} Uses index on created_at; always fetches exactly 20 rows.</p>
          <h3>2. N+1 Query Problem</h3>
          <CodeBlock language="python" code={"# Bad: 1 + 1000 queries\nusers = db.query(\"SELECT * FROM users\")\nfor user in users:\n    user.posts = db.query(\"SELECT * FROM posts WHERE user_id = ?\", user.id)\n\n# Good: 2 queries\nuser_ids = [u.id for u in users]\nposts = db.query(\"SELECT * FROM posts WHERE user_id IN (?)\", user_ids)"} />
          <h3>3. Avoiding Full Table Scans</h3>
          <ul>
  <li>Use \<code>WHERE\</code> on indexed columns</li>
  <li>Don't wrap indexed columns in functions: \<code>WHERE YEAR(created_at) = 2024\</code> {"\u2192"} cannot use index</li>
  <li>Use \<code>WHERE created_at &gt;= '2024-01-01' AND created_at &lt; '2025-01-01'\</code> {"\u2192"} uses index</li>
  <li>Avoid \<code>SELECT *\</code> when you only need a few columns (enable covering indexes)</li>
</ul>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_2} />
        </div>
      ),
    },
    {
      type: "section-4",
      title: "3. Practical Real-World Implementations",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <ul>
  <li><strong>Search Engine</strong> (Problem 11): Inverted index construction and querying — the entire problem</li>
  <li><strong>Typeahead</strong> (Problem 12): Trie-based prefix index; precomputed top-K</li>
  <li><strong>Chat</strong> (Problem 7): Index on (chat_thread_id, timestamp) for message history</li>
  <li><strong>Ecommerce</strong> (Problem 23): Composite indexes for faceted product search</li>
  <li><strong>Payment</strong> (Problem 16): Index on (user_id, timestamp) for transaction history; idempotency_key index</li>
  <li><strong>News Feed</strong> (Problem 6): Index on (user_id, timestamp) for timeline reconstruction</li>
  <li><strong>Uber</strong> (Problem 14): Geospatial index (S2 cells) for driver proximity</li>
  <li><strong>Ticketing</strong> (Problem 24): Index on (event_id, seat_id) for seat selection</li>
  <li><strong>Analytics</strong> (Problem 9 Batch 2): Columnar indexes for aggregation queries</li>
</ul>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Takeaways & Core Concepts Summary",
      icon: "⏱️",
      content: (
        <div className="stack-md">
          <ul>
  <li>Index types: B-Tree (general, range), Hash (point lookup), Composite (multi-column), Covering (no table lookup), Inverted (text search)</li>
  <li>Composite column order: equality first {"\u2192"} range {"\u2192"} sort; most selective first</li>
  <li>Leftmost prefix rule: index on (A, B, C) only works if query filters on A (or A+B, or A+B+C)</li>
  <li>OFFSET pagination doesn't scale {"\u2192"} use cursor-based (WHERE id &gt; last_seen_id)</li>
  <li>N+1 queries {"\u2192"} batch with IN clause</li>
  <li>Function on column defeats index {"\u2192"} rewrite query to avoid function wrapping</li>
  <li>Write penalty: every index slows INSERT/UPDATE/DELETE</li>
</ul>
        </div>
      ),
    },
  ],
};
