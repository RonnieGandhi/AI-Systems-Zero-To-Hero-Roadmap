import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, btreeAscii, mvccAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";

const executionPlanExample = `EXPLAIN ANALYZE SELECT * FROM users WHERE age > 30 ORDER BY name LIMIT 10;

Limit  (cost=0.42..1.53 rows=10 width=45) (actual time=0.045..0.055 rows=10 loops=1)
  ->  Index Scan using users_name_idx on users  (cost=0.42..111.45 rows=1000 width=45)
        Filter: (age > 30)
        Rows Removed by Filter: 15
Planning Time: 0.150 ms
Execution Time: 0.080 ms`;

const walExample = `LSN 0/1A2B3C: 
  Transaction ID: 5092
  Resource Manager: Heap
  Action: INSERT
  Relation: users (filenode: 16384)
  Block: 42
  Offset: 12
  Tuple Data: (id=5, name='Bob', age=35)`;

const commonApiErrors = buildApiErrorsForProblem("105-postgresql");

export const content: ProblemContent = {
  slug: "105-relational-database-postgresql",
  category: "infrastructure",
  difficulty: "hard",
  stars: 5,
  title: "Design a Relational Database (PostgreSQL)",
  order: 105,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Relational Model</strong>: Store data in tables with rows and typed columns.</li>
          <li><strong>SQL Support</strong>: Support standard SQL queries (SELECT, INSERT, UPDATE, DELETE, JOINs, aggregations).</li>
          <li><strong>ACID Transactions</strong>: Atomicity, Consistency, Isolation, and Durability must be guaranteed.</li>
          <li><strong>Indexing</strong>: Support B-Tree indexes to speed up point queries and range scans.</li>
          <li><strong>Concurrency Control</strong>: Allow multiple clients to read and write simultaneously without locking the entire database (MVCC).</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Durability (Zero Data Loss)</strong>: Committed transactions must survive power failures and crashes.</li>
          <li><strong>High Performance</strong>: Must leverage in-memory caching (Buffer Pool) and sequential disk I/O to maximize throughput.</li>
          <li><strong>Scalability</strong>: Vertical scaling is the primary model, though read-replicas should be supported for scaling read traffic.</li>
          <li><strong>Crash Recovery</strong>: The system must recover to a consistent state rapidly after an unexpected shutdown.</li>
        </ul>
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Architecture",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            A relational database consists of a query processing layer on top of a transactional storage engine.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>1. Query Execution Pipeline</h3>
            <p>When a SQL query arrives, it goes through several stages:</p>
            <ul>
              <li><strong>Parser</strong>: Verifies syntax and generates a Parse Tree.</li>
              <li><strong>Analyzer</strong>: Checks semantics (do tables/columns exist? permissions?).</li>
              <li><strong>Optimizer (Cost-Based)</strong>: Generates multiple execution plans (e.g., Index Scan vs. Sequential Scan, Hash Join vs. Nested Loop Join) and estimates the I/O and CPU cost of each using statistics. It picks the cheapest plan.</li>
              <li><strong>Executor</strong>: Processes the plan node-by-node, pulling tuples from the storage engine.</li>
            </ul>
            <CodeBlock language="sql" code={executionPlanExample} />
          </section>

          <section>
            <h3>2. Buffer Pool (Shared Memory)</h3>
            <p>
              Disk I/O is slow. PostgreSQL allocates a large chunk of RAM called the <code>shared_buffers</code>. 
              The database reads data from disk in fixed-size blocks (usually 8 KB) called <strong>Pages</strong>.
            </p>
            <ul>
              <li>When a query requests a row, the storage engine checks if the page containing that row is in the Buffer Pool.</li>
              <li>If it is (Cache Hit), it's returned immediately.</li>
              <li>If not (Cache Miss), the page is loaded from disk into the Buffer Pool, evicting an older page if necessary (using an eviction policy like Clock-Sweep or LRU).</li>
              <li>Modifications are made in-memory first. The page becomes <strong>"dirty"</strong>.</li>
            </ul>
          </section>

          <section>
            <h3>3. Write-Ahead Log (WAL) & Durability ⭐</h3>
            <p>
              If the database crashes before dirty pages are flushed to disk, data is lost. 
              Flushing 8 KB pages randomly to disk for every transaction is terribly slow. The solution is the <strong>WAL</strong>.
            </p>
            <ul>
              <li>Before modifying a page in the Buffer Pool, a small log entry describing the change is appended to the WAL in memory.</li>
              <li>On <code>COMMIT</code>, the WAL is flushed to disk <strong>sequentially</strong> (which is extremely fast, even on HDDs).</li>
              <li>The actual dirty data pages in the Buffer Pool are flushed lazily in the background by the <code>bgwriter</code> process.</li>
              <li><strong>Rule</strong>: The WAL record must be on disk before the corresponding dirty data page is written to disk.</li>
            </ul>
            <CodeBlock language="text" code={walExample} />
          </section>

          <section>
            <h3>4. Multi-Version Concurrency Control (MVCC) ⭐</h3>
            <p>
              "Readers must not block writers, and writers must not block readers." 
              Instead of placing a lock on a row when updating it, PostgreSQL creates a completely new version of the row.
            </p>
            <AsciiDiagram diagram={mvccAscii} />
            <ul>
              <li>Every row has two hidden columns: <code>xmin</code> (transaction ID that created it) and <code>xmax</code> (transaction ID that deleted/updated it).</li>
              <li>A transaction only sees rows where <code>xmin &lt;= current_tx_id</code> and <code>xmax</code> is either 0 or <code>&gt; current_tx_id</code>.</li>
              <li>This provides <strong>Snapshot Isolation</strong>.</li>
            </ul>
          </section>

          <section>
            <h3>5. Indexes (B-Trees)</h3>
            <p>
              Indexes speed up lookups from O(N) sequential scans to O(log N). B-Trees (specifically B+Trees) are the default.
            </p>
            <AsciiDiagram diagram={btreeAscii} />
            <p>
              Leaf nodes contain pointers (Tuple IDs) to the actual row locations in the heap files. 
              Because the tree is balanced and highly branched, even tables with billions of rows only require a tree depth of 3 or 4, meaning only 3-4 disk reads are needed to find any row.
            </p>
          </section>

          <section>
            <h3>6. Vacuuming</h3>
            <p>
              Because MVCC leaves old row versions ("dead tuples") behind after updates/deletes, the database files will bloat over time.
              PostgreSQL runs an <code>autovacuum</code> daemon in the background to scan for dead tuples that are no longer visible to any running transaction, marking their space as available for future inserts.
            </p>
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance & Crash Recovery",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>If the server crashes (e.g. power failure), memory is wiped, meaning all dirty pages in the Buffer Pool are lost.</p>
          <h4>Recovery Process (ARIES algorithm principles)</h4>
          <ol>
            <li>Upon startup, PostgreSQL locates the last valid <strong>Checkpoint</strong>. (A checkpoint is a moment where all dirty pages were safely flushed to disk, and the WAL can be safely truncated).</li>
            <li>It begins reading the WAL sequentially from that checkpoint forward.</li>
            <li><strong>REDO Phase</strong>: It reapplies every change recorded in the WAL to the data pages, bringing the database exactly back to the state it was in at the moment of the crash.</li>
            <li>Transactions that were in-progress (no COMMIT record in the WAL) are rolled back.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>PostgreSQL MVCC vs. MySQL (InnoDB) MVCC</h3>
            <p>
              PostgreSQL stores all row versions directly in the main table (Heap). This causes table bloat and requires aggressive VACUUMing. However, it makes rollbacks instantaneous (just abort the transaction ID).<br/>
              MySQL stores old row versions in a separate Undo Log. The main table is kept clean, but long-running transactions can cause the Undo Log to grow massively, and rolling back requires physically applying undo operations.
            </p>
          </section>
          <section>
            <h3>B-Tree vs. LSM Tree (LevelDB/RocksDB)</h3>
            <p>
              B-Trees are optimized for read-heavy workloads but suffer from write-amplification and random I/O during random inserts. 
              LSM Trees (used in Cassandra, RocksDB) are optimized for write-heavy workloads by writing sequentially to memory and flushing to immutable files, but they suffer from read-amplification due to compaction and searching multiple levels.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
