import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, btreeAscii, mvccAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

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

const postgresProtocolExample = `// Frontend (Client) -> Backend (PostgreSQL)
// Query Message ('Q')
Q: "SELECT id, name FROM users WHERE age > 30;"

// Backend -> Frontend
// Row Description ('T')
T: [Field1: "id" (Int4), Field2: "name" (VarChar)]
// Data Row ('D')
D: [5, "Bob"]
// Data Row ('D')
D: [12, "Alice"]
// Command Complete ('C')
C: "SELECT 2"
// Ready For Query ('Z')
Z: (Transaction Status: Idle)`;

const diskPageSchema = `// Standard 8KB Page Layout in PostgreSQL

struct PageHeaderData {
    uint64 pd_lsn;          // Log Sequence Number (ties page to WAL)
    uint16 pd_checksum;     // Detects data corruption / bit rot
    uint16 pd_flags;        // Flag bits
    uint16 pd_lower;        // Offset to start of free space
    uint16 pd_upper;        // Offset to end of free space
    uint16 pd_special;      // Offset to special space (used by B-trees)
    uint16 pd_pagesize_version;
};

struct ItemIdData {         // Line Pointer Array (grows forwards)
    unsigned lp_off:15;     // Offset to the actual tuple data
    unsigned lp_flags:2;    // State of tuple (Normal, Redirect, Dead)
    unsigned lp_len:15;     // Length of tuple
};

// Actual Tuple Data (HeapTupleHeader) grows backwards from the end of the 8KB page.
// MVCC metadata is stored directly on the Tuple Header:
struct HeapTupleHeaderData {
    TransactionId t_xmin;   // Tx ID that inserted this tuple
    TransactionId t_xmax;   // Tx ID that deleted/updated this tuple
    CommandId t_cmin_cmax;
    ItemPointerData t_ctid; // Pointer to the newer version of this row (for updates)
};`;

const capacityRows = [
  { metric: "Database size", calculation: "Given (production instance)", value: "1 TB" },
  { metric: "8 KB pages", calculation: "1 TB ÷ 8 KB", value: "~125M pages" },
  { metric: "OLTP read/write mix", calculation: "Given", value: "70% read / 30% write" },
  { metric: "Peak transactions/sec", calculation: "Given", value: "50K TPS" },
  { metric: "Buffer pool (shared_buffers)", calculation: "Given", value: "256 GB (~25% of data hot)" },
  { metric: "WAL write rate (peak)", calculation: "50K TPS × ~500 B/record", value: "~25 MB/s" },
  { metric: "Client connections (via PgBouncer)", calculation: "10K microservices × 50 pool", value: "500 pooled backends" },
];

const commonApiErrors = buildApiErrors([], []);

export const content: ProblemContent = {
  slug: "105-relational-database-postgresql",
      stars: 5,
  category: "storage",
  difficulty: "hard",
  companies: ["Google","Amazon","Microsoft","Meta"],
  seniorDepth: {
  "slug": "105-relational-database-postgresql",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch25": "8KB pages + B+Tree indexes + WAL-before-data. MVCC: readers never block writers.",
    "arch50": "Demonstrate understanding of ACID properties, WAL (Write-Ahead Logging), and B-Tree indexing.",
    "arch75": "Staff angles: MVCC (Multi-Version Concurrency Control), transaction isolation levels, and buffer pool management."
  },
  "preamble": {
    "prompt": "Design the storage engine of a single-node relational database (PostgreSQL-style) handling 50K TPS on a 1 TB dataset with 256 GB buffer pool, guaranteeing ACID durability and sub-5ms commit latency on NVMe.",
    "clarifyingQuestions": [
      {
        "question": "Are we designing a single-node engine or a distributed database?",
        "why": "Single-node focuses on disk I/O and locks; distributed focuses on consensus and replication."
      },
      {
        "question": "What is the primary workload?",
        "why": "OLTP requires row-oriented storage and B-Trees; OLAP requires columnar storage."
      },
      {
        "question": "Do we need to support strict serializability?",
        "why": "Dictates the complexity of our concurrency control implementation."
      }
    ],
    "inScope": [
      "Storage engine and page layouts",
      "Write-Ahead Logging (WAL) for durability",
      "Concurrency control (MVCC)",
      "Index structures (B-Tree)"
    ],
    "outOfScope": [
      "SQL parsing and query optimization engine",
      "Network protocol implementation",
      "Distributed consensus (focusing on single-node internals first)"
    ],
    "assumptions": [
      "The database must guarantee ACID properties",
      "The working set size exceeds available RAM",
      "Storage is backed by SSDs/HDDs, not purely in-memory"
    ]
  },
  "probes": [
    {
      "question": "How do you ensure data is not lost if the server crashes in the middle of a transaction?",
      "answer": "Write-Ahead Logging (WAL). Before any modification to a data page is written to disk, the change is first appended to the WAL and fsync'd. On crash recovery, the database replays the WAL to reconstruct the exact state of memory.",
      "level": "senior"
    },
    {
      "question": "How does the database handle multiple transactions reading and writing the same row without blocking each other?",
      "answer": "MVCC (Multi-Version Concurrency Control). Instead of overwriting rows, updates create a new version of the row. Each transaction is assigned an ID. Readers only see row versions created by transactions that committed before their transaction started. This ensures readers don't block writers, and writers don't block readers.",
      "level": "staff"
    },
    {
      "question": "What happens when the disk gets full of old row versions from MVCC?",
      "answer": "A vacuum process must clean them up. In PostgreSQL, 'VACUUM' scans for row versions (tuples) that are no longer visible to any active transaction and marks their space as reusable. If not tuned properly, aggressive updates can lead to table bloat.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as write throughput grows 10×?",
      "answer": "WAL fsync and checkpoint I/O are the first bottlenecks: 500K TPS generates approximately 250 MB/s of WAL, and checkpointing flushes dirty pages causing latency spikes. Fix: spread checkpoints using checkpoint_completion_target, configure group commit, tune wal_buffers, and use dedicated NVMe storage for pg_wal. Alert on checkpoint duration > 30s.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: In-Memory + Append-Only Log",
      "description": "A basic engine that keeps all data in memory and writes an append-only log to disk for durability.",
      "components": [
        "In-memory Hash Map",
        "Append-only File"
      ],
      "trigger": "Data exceeds RAM; need structured disk access."
    },
    {
      "phase": "Phase 2: Paged Storage & Buffer Pool",
      "description": "Data is organized into fixed-size pages on disk. A Buffer Pool caches hot pages in memory.",
      "components": [
        "Page Manager",
        "Buffer Pool (LRU cache)",
        "B-Tree Indexes"
      ],
      "trigger": "Need for concurrent transactions and ACID guarantees."
    },
    {
      "phase": "Phase 3: MVCC & WAL",
      "description": "Full implementation of Multi-Version Concurrency Control and Write-Ahead Logging for crash recovery.",
      "components": [
        "MVCC Tuple visibility",
        "WAL Manager",
        "Vacuum Process"
      ],
      "trigger": "Read locks are blocking write throughput."
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Transaction Commit Latency",
        "target": "99% < 5ms",
        "rationale": "fsync latency on modern NVMe drives is sub-millisecond; software overhead should be minimal."
      },
      {
        "metric": "Data Durability",
        "target": "100%",
        "rationale": "A relational database cannot lose committed transactions."
      },
      {
        "metric": "Buffer Pool Hit Ratio",
        "target": "> 95%",
        "rationale": "Disk I/O is the primary bottleneck; hot data must stay in RAM."
      }
    ],
    "incidents": [
      {
        "scenario": "Transaction ID Wraparound",
        "detection": "System alerts approaching the maximum 32-bit transaction ID.",
        "mitigation": "PostgreSQL stops accepting writes if wraparound is imminent. Must run an aggressive database-wide VACUUM FREEZE to mark old rows as universally visible."
      },
      {
        "scenario": "Severe Table Bloat",
        "detection": "Query latency increases; sequential scan times double.",
        "mitigation": "Identify long-running transactions holding back the MVCC horizon. Kill them. Run pg_repack or VACUUM FULL to rewrite the table."
      },
      {
        "scenario": "Disk I/O Saturation during Checkpointing",
        "detection": "I/O wait metrics spike periodically.",
        "mitigation": "Spread out checkpointing over a longer period (tuning checkpoint_completion_target) to avoid I/O spikes."
      }
    ],
    "costDrivers": [
      "High-IOPS SSDs for WAL and data files",
      "Large RAM allocations for the Buffer Pool",
      "CPU for sorting, hashing, and concurrent connections"
    ],
    "multiRegion": "Single-node databases don't scale natively across regions. Require logical replication or specialized distributed layers (like Citus or CockroachDB architectures) to achieve multi-region consensus."
  }
} as any,
  title: "Design a Relational Database (PostgreSQL)",
  order: 105,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether you are designing a single-node storage engine or a distributed database, as this problem focuses on the former. Confirm OLTP versus OLAP workload and whether strict serializability is required before committing to MVCC snapshot isolation.</p>
          <ul>
          <li><strong>Relational Model</strong>: Store data in tables with rows and typed columns.</li>
          <li><strong>SQL Support</strong>: Support standard SQL queries (SELECT, INSERT, UPDATE, DELETE, JOINs, aggregations).</li>
          <li><strong>ACID Transactions</strong>: Atomicity, Consistency, Isolation, and Durability must be guaranteed.</li>
          <li><strong>Indexing</strong>: Support B-Tree indexes to speed up point queries and range scans.</li>
          <li><strong>Concurrency Control</strong>: Allow multiple clients to read and write simultaneously without locking the entire database (MVCC).</li>
        </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will stress-test durability via WAL-before-data and whether readers block writers. They will also probe what happens when MVCC dead tuples accumulate, where VACUUM and transaction-id wraparound are key staff-level follow-ups.</p>
          <ul>
          <li><strong>Durability (Zero Data Loss)</strong>: Committed transactions must survive power failures and crashes.</li>
          <li><strong>High Performance</strong>: Must leverage in-memory caching (Buffer Pool) and sequential disk I/O to maximize throughput.</li>
          <li><strong>Scalability</strong>: Vertical scaling is the primary model, though read-replicas should be supported for scaling read traffic.</li>
          <li><strong>Crash Recovery</strong>: The system must recover to a consistent state rapidly after an unexpected shutdown.</li>
        </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>Run page-count and buffer-pool math before sizing WAL throughput: at 50K TPS, fsync batching via group commit and checkpoint spread determine whether commit p99 stays under 5 ms.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            With 125M pages and a 256 GB buffer pool, roughly 25% of data fits in RAM at 8 KB/page granularity.
            A point lookup via B+Tree depth of 3 to 4 touches 3 to 4 pages: a cache hit requires roughly 0.1ms, while a miss takes 1 to 5ms on NVMe storage.
            At 50K TPS with group commit, WAL fsync batches ~10 to 50 transactions per fsync, keeping commit p99 under 5ms.
          </p>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            PostgreSQL-style storage is a query processor sitting atop a transactional engine that guarantees
            ACID through WAL-before-data and MVCC concurrency. At 50K TPS on a 1 TB dataset with only 25% fitting
            in the 256 GB buffer pool, the design optimizes for sequential WAL writes and non-blocking readers
            rather than row-level read locks.
          </p>
          <p>
            The diagram below traces a query from the wire protocol through the buffer pool, B+Tree indexes, and
            the durability path that lets the database recover to a consistent state after crash without losing
            committed transactions.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Clarify single-node engine vs distributed DB (Citus/Cockroach) in the first two minutes. Then walk WAL append + fsync on COMMIT before dirty page flush, because that durability story is what separates a real database from a key-value store with SQL on top.</p>
          </div>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            Interview depth on PostgreSQL internals centers on four mechanisms: how queries become execution plans,
            how the buffer pool amortizes disk I/O, how WAL makes commits durable without flushing every dirty
            page synchronously, and how MVCC lets readers and writers coexist without blocking each other.
          </p>
          <section>
            <h3>1. Query Execution Pipeline</h3>
            <p>Every query passes through parse, analyze, optimize, and execute. EXPLAIN ANALYZE is how you prove index utilization when an interviewer asks about a slow SELECT.</p>
            <p>When a SQL query arrives, it goes through several stages:</p>
            <ul>
              <li><strong>Parser</strong>: Verifies syntax and generates a Parse Tree.</li>
              <li><strong>Analyzer</strong>: Checks semantics (verifying whether tables and columns exist and validating permissions).</li>
              <li><strong>Optimizer (Cost-Based)</strong>: Generates multiple execution plans (such as Index Scan vs Sequential Scan, or Hash Join vs Nested Loop Join) and estimates the I/O and CPU cost of each using statistical distributions. It picks the cheapest plan.</li>
              <li><strong>Executor</strong>: Processes the plan node-by-node (Volcano iterator model), pulling tuples from the storage engine.</li>
            </ul>
            <CodeBlock language="sql" code={executionPlanExample} />
          </section>

          <section>
            <h3>2. Buffer Pool (Shared Memory)</h3>
            <p>Disk I/O is the primary bottleneck. The buffer pool amortizes random reads by caching 8 KB pages in shared memory, with a cache hit ratio above 95% serving as the operational target.</p>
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
            <h3>3. Write-Ahead Log (WAL) & Durability</h3>
            <p>WAL is the durability mechanism: append log entries sequentially on COMMIT, and flush dirty data pages lazily in the background. State &quot;WAL before data page&quot; explicitly. For downstream CDC ingestion, see the <Link prefetch={false} href="/system-design/problems/102-cdc-pipeline" className="content-internal-link">Change Data Capture (CDC) Pipeline</Link>.</p>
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
            <h3>4. Multi-Version Concurrency Control (MVCC)</h3>
            <p>MVCC is how PostgreSQL achieves non-blocking reads: an UPDATE creates a new tuple version, allowing readers to use snapshot visibility without acquiring read locks.</p>
            <p>
              "Readers must not block writers, and writers must not block readers." 
              Instead of placing a lock on a row when updating it, PostgreSQL creates a completely new version of the row.
            </p>
            <AsciiDiagram diagram={mvccAscii} />
            <ul>
              <li>Every row has two hidden columns: <code>xmin</code> (transaction ID that created it) and <code>xmax</code> (transaction ID that deleted or updated it).</li>
              <li>A transaction only sees rows where <code>xmin &lt;= current_tx_id</code> and <code>xmax</code> is either 0 or <code>&gt; current_tx_id</code>.</li>
              <li>This provides <strong>Snapshot Isolation</strong> without requiring explicit read locks.</li>
            </ul>
          </section>

          <section>
            <h3>5. Indexes (B-Trees & Hash)</h3>
            <p>B+Tree indexes turn point lookups from O(N) sequential scans to O(log N). A tree depth of 3 to 4 at billions of rows requires only 3 to 4 disk page reads per lookup.</p>
            <p>
              Indexes speed up lookups from O(N) sequential scans to O(log N). B-Trees (specifically B+Trees) are the default.
            </p>
            <AsciiDiagram diagram={btreeAscii} />
            <ul>
              <li>Leaf nodes contain pointers (Tuple IDs) to the actual row locations in the heap files.</li>
              <li>Because the tree is balanced and highly branched, even tables with billions of rows only require a tree depth of 3 or 4 (i.e., only 3-4 disk reads are needed to find any row).</li>
              <li>PostgreSQL also supports Hash indexes, GiST (for geospatial), and GIN (for full-text search and JSONB arrays).</li>
            </ul>
          </section>

          <section>
            <h3>6. Connection Pooling (PgBouncer)</h3>
            <p>Fork-per-connection does not survive 10,000 microservices. PgBouncer multiplexes thousands of client connections onto a small pool of actual backends.</p>
            <p>
              PostgreSQL forks a dedicated OS process for every client connection. This consumes ~10MB of RAM per connection and introduces process-forking overhead.
              At scale (e.g., thousands of microservices connecting), this leads to memory exhaustion. 
              <strong>PgBouncer</strong> is used as a lightweight connection pooler sitting in front of PostgreSQL, multiplexing thousands of client connections onto a small pool of actual database connections.
            </p>
          </section>

          <section>
            <h3>7. High Availability & Replication</h3>
            <p>Single-node PostgreSQL scales vertically; streaming replication and Patroni failover are how you add high availability without sharding away from standard SQL semantics.</p>
            <p>
              To survive a catastrophic node failure, PostgreSQL uses Replication.
            </p>
            <ul>
              <li><strong>Physical Replication (Streaming)</strong>: The primary database streams its WAL records to a standby replica byte-for-byte. The replica applies the WAL, keeping an exact block-level copy of the primary.</li>
              <li><strong>Logical Replication</strong>: Replicates data based on decoding the WAL into SQL-like logical changes (INSERT, UPDATE). Useful for replicating specific tables or upgrading between major versions with zero downtime.</li>
              <li><strong>Automated Failover</strong>: Tools like Patroni (using consensus algorithms via <Link prefetch={false} href="/system-design/problems/106-distributed-coordination-zookeeper" className="content-internal-link">Distributed Coordination (ZooKeeper)</Link> or etcd) monitor the primary. If it dies, Patroni automatically promotes a standby to primary and updates the routing layer.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <p>PostgreSQL doesn't use standard REST APIs; it uses a highly optimized, stateful binary TCP protocol called the <strong>PostgreSQL Wire Protocol</strong>.</p>
          <section>
            <h3>Message Flow (Query)</h3>
            <CodeBlock language="text" code={postgresProtocolExample} />
            <p>
              This stateful connection model is why <strong>PgBouncer</strong> is required at scale. PgBouncer sits in front of the database, speaking this exact Wire Protocol to clients, but multiplexing those "Q" messages onto a very small pool of persistent backend connections.
            </p>
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>Data isn't stored as JSON or CSV. It's stored in highly structured <strong>8KB Blocks (Pages)</strong>. This format aligns with OS filesystem blocks and allows the Buffer Pool to read/write exact 8KB chunks efficiently.</p>
          <CodeBlock language="c" code={diskPageSchema} />
          <ul>
            <li><strong>Line Pointers (ItemIds)</strong>: Grow forward from the header. They point to the exact byte offset where the row data starts.</li>
            <li><strong>Tuple Data</strong>: Grows backward from the end of the page. The gap in the middle is "Free Space".</li>
            <li><strong>MVCC Coherence</strong>: Because <code>t_xmin</code> and <code>t_xmax</code> are stored directly on the Tuple Header on disk, PostgreSQL doesn't need a separate Undo Log. To check if a row is visible to a transaction, it just compares its current Transaction ID with the tuple's <code>t_xmin/t_xmax</code>.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>If the server crashes (e.g. power failure), memory is wiped, meaning all dirty pages in the Buffer Pool are lost.</p>
          <h4>Recovery Process (ARIES algorithm principles)</h4>
          <ol>
            <li>Upon startup, PostgreSQL locates the last valid <strong>Checkpoint</strong>. (A checkpoint is a moment where all dirty pages were safely flushed to disk, and the WAL can be safely truncated).</li>
            <li>It begins reading the WAL sequentially from that checkpoint forward.</li>
            <li><strong>REDO Phase</strong>: It reapplies every change recorded in the WAL to the data pages, bringing the database exactly back to the state it was in at the moment of the crash.</li>
            <li>Transactions that were in-progress (no COMMIT record in the WAL) are rolled back natively due to MVCC (their XIDs are marked as aborted).</li>
          </ol>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip deep architectural variants unless targeting staff level.</p>
              <ul className="minute-cut-list">
                <li>Single-node engine versus distributed database architecture (5 min)</li>
                <li>Slotted page layout and buffer pool hit-or-miss mechanics (6 min)</li>
                <li>Durability lifecycle: WAL append and fsync on commit (5 min)</li>
                <li>MVCC snapshot isolation and VACUUM tuple reclamation (5 min)</li>
                <li>B+Tree indexing with depth 3 to 4 at billion-row scale (4 min)</li>
              </ul>
            </li>
              <li>Clarify single-node engine versus distributed database architectures (such as Citus or CockroachDB), confirming this problem focuses on the single-node engine.</li>
              <li>Walk 8 KB page layout: line pointers forward, tuples backward, free space in the middle.</li>
              <li>Durability story: WAL append and fsync on COMMIT before dirty page flush; on crash, replay WAL records from the last valid checkpoint.</li>
              <li>MVCC: UPDATE creates new tuple version; readers use snapshot; VACUUM reclaims dead tuples.</li>
              <li>Index: B+Tree O(log N) with depth 3 to 4 at billions of rows; EXPLAIN ANALYZE to prove index use.</li>
              <li>Scale client connections with PgBouncer, because the fork-per-connection model does not survive 10,000 microservices.</li>
              <li>Common pitfall: long-running transactions blocking VACUUM, leading to table bloat and a sequential scan performance collapse.</li>
            </ul>
          </section>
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
              PostgreSQL stores all row versions directly in the main table (Heap). This causes table bloat and requires aggressive background VACUUMing. However, it makes rollbacks instantaneous (just abort the transaction ID).<br/>
              MySQL stores old row versions in a separate Undo Log. The main table is kept clean, but long-running transactions can cause the Undo Log to grow massively, and rolling back requires physically applying undo operations.
            </p>
          </section>
          <section>
            <h3>B-Tree vs. LSM Tree (LevelDB/RocksDB)</h3>
            <p>
              B-Trees are optimized for read-heavy workloads but suffer from write-amplification and random I/O during massive random inserts. 
              LSM Trees (used in Cassandra, RocksDB) are optimized for write-heavy workloads by writing sequentially to memory and flushing to immutable files, but they suffer from read-amplification due to compaction and searching multiple levels.
            </p>
          </section>
          <section>
            <h3>Synchronous vs. Asynchronous Replication</h3>
            <p>
              <strong>Async Replication</strong>: Primary commits locally and returns success immediately, then ships WAL to standby in the background. High performance, but risks data loss if the primary crashes before shipping. <br/>
              <strong>Sync Replication</strong>: Primary waits for the standby to acknowledge writing the WAL before returning success to the client. Guarantees zero data loss (RPO=0), but doubles commit latency and halts writes if the standby network partitions.
            </p>
          </section>
          <section>
            <h3>Vertical Scaling vs. Sharding</h3>
            <p>
              Relational databases scale vertically (adding more CPU/RAM) very well. However, past a certain point, a single machine cannot handle the write throughput.
              <strong>Sharding</strong> (horizontal partitioning) splits data across multiple PostgreSQL nodes (e.g., using Citus). Sharding provides infinite scale but severely breaks standard SQL paradigms (cross-shard JOINs become incredibly slow, and distributed transactions require complex coordination; see <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link>).
            </p>
          </section>
        </div>
      ),
    },
  ],
};
