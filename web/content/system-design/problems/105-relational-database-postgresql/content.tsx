import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, btreeAscii, mvccAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { CodeBlock, CapacityTable } from "@/content/components";

const executionPlanExample = `EXPLAIN ANALYZE SELECT * FROM users WHERE age > 30 ORDER BY name LIMIT 10;

Limit  (cost=0.42..1.53 rows=10 width=45) (actual time=0.045..0.055 rows=10 loops=1)
  ->  Index Scan using users_name_idx on users  (cost=0.42..111.45 rows=1000 width=45)
        Filter: (age > 30)
        Rows Removed by Filter: 15
Planning Time: 0.150 ms
Execution Time: 0.080 ms`;

const walExample = `lsn: 0/1A2B3C
transaction_id: 5092
resource_manager: Heap
action: INSERT
relation: users (filenode: 16384)
block: 42
offset: 12
tuple_data: "(id=5, name='Bob', age=35)"`;

const postgresProtocolExample = `message_flow:
  - direction: "Frontend (Client) -> Backend (PostgreSQL)"
    message: "Query Message ('Q')"
    value: "SELECT id, name FROM users WHERE age > 30;"
  - direction: "Backend -> Frontend"
    message: "Row Description ('T')"
    value: "[Field1: id (Int4), Field2: name (VarChar)]"
  - message: "Data Row ('D')"
    value: "[5, Bob]"
  - message: "Data Row ('D')"
    value: "[12, Alice]"
  - message: "Command Complete ('C')"
    value: "SELECT 2"
  - message: "Ready For Query ('Z')"
    value: "(Transaction Status: Idle)"`;

const diskPageSchema = `// Simplified 8 KB page layout in PostgreSQL

struct PageHeaderData {
    uint64 pd_lsn;          // LSN associated with the latest WAL change to the page
    uint16 pd_checksum;     // Detects corruption when page checksums are enabled
    uint16 pd_flags;        // Flag bits
    uint16 pd_lower;        // Offset to start of free space
    uint16 pd_upper;        // Offset to end of free space
    uint16 pd_special;      // Offset to special space used by index access methods
    uint16 pd_pagesize_version;
    uint32 pd_prune_xid;    // Hint for the oldest XMAX that may need pruning
};

struct ItemIdData {         // Line pointer metadata
    unsigned lp_off:15;     // Offset to tuple data
    unsigned lp_flags:2;    // State of tuple
    unsigned lp_len:15;     // Tuple length
};

// Heap tuple data grows backward from the free space region.
struct HeapTupleHeaderData {
    TransactionId t_xmin;   // Insert XID
    TransactionId t_xmax;   // Delete or update XID
    union {
        CommandId t_cid;       // Insert / delete command ID
        TransactionId t_xvac;  // XID used when VACUUM moves a row version
    } t_field3;
    ItemPointerData t_ctid; // Current TID of this or a newer tuple version
    uint16 t_infomask2;     // Attribute count and flag bits
    uint16 t_infomask;      // Tuple status and visibility flags
    uint8 t_hoff;           // Offset to user data
    // A null bitmap and user attributes follow the fixed header as needed.
};`;

const capacityRows = [
  { metric: "Database size", calculation: "Given (production instance)", value: "1 TB" },
  { metric: "8 KB pages", calculation: "1 TB ÷ 8 KB", value: "~125M pages" },
  { metric: "OLTP read/write mix", calculation: "Given", value: "70% read / 30% write" },
  { metric: "Peak transactions/sec", calculation: "Given", value: "50K TPS" },
  { metric: "Buffer pool (shared_buffers)", calculation: "Given", value: "256 GB (~25% of data hot)" },
  { metric: "WAL write rate (peak)", calculation: "50K TPS x ~500 B WAL/transaction", value: "~25 MB/s" },
  { metric: "Client connections (via PgBouncer)", calculation: "10K microservices x 50 application connections = 500K client side connections, while PgBouncer caps active PostgreSQL backends at 500", value: "500 pooled backends" },
];

export const content: ProblemContent = {
  slug: "105-relational-database-postgresql",
  relatedConcepts: ["42-transaction-isolation-and-mvcc"],
  quickCard: {
    kind: "hld",
    archetype: "A single node OLTP engine where WAL before data gives durability, MVCC tuple versions give non-blocking reads, and VACUUM pays the bill.",
    decisions: [
      { choice: "Flush WAL at commit and write dirty pages later", why: "Sequential log appends are cheap, while flushing 8 KB pages per transaction means random I/O. WAL must hit disk before its data page." },
      { choice: "Group commit to share one WAL fsync", why: "Batching roughly 10 to 50 transactions per fsync is what keeps commit p99 under 5ms at 50K TPS." },
      { choice: "MVCC that writes a new tuple version on UPDATE", why: "Readers use a snapshot over `xmin` and `xmax`, so they take no conflicting row locks, though writers can still block writers." },
      { choice: "B tree indexes over 8 KB pages and a clock sweep buffer pool", why: "A depth 3 to 4 lookup touches 3 to 4 pages, and a cache hit costs about 0.1ms against 1 to 5ms for an NVMe miss." },
      { choice: "PgBouncer in front of PostgreSQL", why: "Each client connection is a backend process, so 500K client connections multiplex onto 500 pooled backends." },
    ],
    numbers: [
      { label: "peak transactions per second", value: "50K TPS" },
      { label: "buffer pool (shared_buffers)", value: "256 GB" },
      { label: "peak WAL write rate", value: "~25 MB/s" },
      { label: "commit latency target", value: "99% < 5ms" },
    ],
    failures: [
      { what: "Long running transaction holds back the MVCC horizon", fix: "Terminate the offender, tune autovacuum and use `pg_repack` or `VACUUM FULL` for heavy bloat." },
      { what: "Transaction ID wraparound", fix: "Alert as XID age nears the 32-bit boundary, and let autovacuum or a targeted `VACUUM` freeze old tuples." },
      { what: "Checkpoint I/O spikes at 10x write load", fix: "Spread flushes with `checkpoint_completion_target`, size `wal_buffers`, put `pg_wal` on dedicated NVMe and alert past 30s checkpoints." },
    ],
    followUps: [
      "How do Read Committed, Repeatable Read and Serializable differ in PostgreSQL?",
      "A read right after a write hits a lagging replica. How do you keep it fresh?",
      "When would you shard with Citus, and what gets harder?",
    ],
  },
  stars: 5,
  category: "storage",
  difficulty: "hard",
  companies: ["Google", "Amazon", "Microsoft", "Meta"],
  seniorDepth: {
    "slug": "105-relational-database-postgresql",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "8KB pages + B tree indexes + WAL before data. MVCC: ordinary readers do not need row locks that conflict with writers.",
      "arch50": "Demonstrate understanding of ACID properties, WAL (Write Ahead Logging), B tree indexing, and buffer pool behavior.",
      "arch75": "Staff angles: MVCC (Multi-Version Concurrency Control), transaction isolation levels, vacuum and tuple visibility, checkpoints, buffer pool management, FSM, visibility map, HOT updates, and TOAST."
    },
    "preamble": {
      "prompt": "Design the storage engine of a single node relational database (PostgreSQL style) handling 50K TPS on a 1 TB dataset with 256 GB buffer pool, guaranteeing ACID semantics and sub 5ms commit latency on NVMe.",
      "clarifyingQuestions": [
        {
          "question": "Are we designing a single node engine or a distributed database?",
          "why": "A single node keeps the discussion on page management, WAL, MVCC, indexing, and local concurrency. A distributed design adds replication and consensus as separate concerns."
        },
        {
          "question": "What is the primary workload?",
          "why": "OLTP favors row oriented storage and B trees for point and range access. OLAP workloads often favor columnar storage and different execution strategies."
        },
        {
          "question": "Do we need Serializable isolation, or a stronger real time consistency guarantee?",
          "why": "This determines whether Read Committed, Repeatable Read, or Serializable isolation is sufficient. PostgreSQL Serializable uses Serializable Snapshot Isolation, which is not identical to strict serializability."
        }
      ],
      "inScope": [
        "Storage engine and page layouts",
        "Write-Ahead Logging (WAL) for durability",
        "Concurrency control (MVCC)",
        "Index structures (B tree)",
        "Vacuum, tuple visibility, and transaction ID aging",
        "Heap maintenance structures: free space map, visibility map, HOT, and TOAST"
      ],
      "outOfScope": [
        "Detailed SQL grammar and advanced query optimizer implementation",
        "Implementing the PostgreSQL wire protocol itself beyond a representative message flow",
        "Implementing distributed consensus itself, since the primary design is single node"
      ],
      "assumptions": [
        "The database must guarantee ACID properties",
        "The working set size exceeds available RAM",
        "Storage is backed by SSDs/HDDs, not purely in memory"
      ]
    },
    "probes": [
      {
        "question": "What is the difference between Read Committed, Repeatable Read, and Serializable in PostgreSQL?",
        "answer": "Read Committed, the default, gives each statement a fresh snapshot. Repeatable Read gives the transaction a stable snapshot and can raise serialization failures for concurrent conflicts. Serializable adds Serializable Snapshot Isolation, which tracks dangerous read write dependencies and can abort transactions to preserve serializability. None of these should be casually described as strict serializability, which also constrains the relationship between real time and the serialization order.",
        "level": "staff"
      },
      {
        "question": "How do you ensure a committed transaction is not lost if the server crashes?",
        "answer": "Write Ahead Logging (WAL). Before a modified data page can be written to durable data files, the corresponding WAL records must already be flushed to durable storage. On crash recovery, PostgreSQL replays WAL from the required redo point to restore data files to a consistent state. A committed transaction therefore does not require every dirty data page to have reached disk before the crash.",
        "level": "senior"
      },
      {
        "question": "How does the database handle multiple transactions reading and writing the same row without blocking each other?",
        "answer": "MVCC (Multi-Version Concurrency Control). An UPDATE creates a new tuple version instead of overwriting the old version in place. PostgreSQL visibility is snapshot based: under Read Committed, each statement gets its own snapshot, while Repeatable Read keeps a stable transaction snapshot. Readers normally do not conflict with writers at the row data level, although writers can still block other writers on the same row.",
        "level": "staff"
      },
      {
        "question": "What happens when the disk gets full of old row versions from MVCC?",
        "answer": "A vacuum process must clean them up. PostgreSQL VACUUM identifies dead tuple versions that are no longer needed by any transaction and makes their space reusable inside the relation. Routine VACUUM normally does not return that space to the operating system. VACUUM FULL rewrites the table and can return reclaimed space to the operating system, but it is much more disruptive. Poorly tuned vacuuming can cause table bloat and transaction ID aging problems.",
        "level": "staff"
      },
      {
        "question": "What is the first thing that breaks as write throughput grows 10x?",
        "answer": "WAL flush and checkpoint I/O become major bottlenecks first: 500K TPS generates approximately 250 MB/s of WAL under the stated 500 B per transaction assumption, while checkpoints flush many dirty pages and can create latency spikes. Fix this by spreading checkpoint I/O with checkpoint_completion_target, using group commit, sizing wal_buffers appropriately, and placing pg_wal on fast dedicated NVMe storage. Alert when checkpoint duration exceeds 30s.",
        "level": "staff"
      }
      , {
        "question": "What are HOT updates, the visibility map, the free space map, and TOAST, and why do they matter?",
        "answer": "HOT (Heap Only Tuple) updates can avoid creating new index entries when indexed columns do not change and the new tuple version fits on the same heap page. The visibility map records whether heap pages are known to contain only tuples visible to all transactions, which helps VACUUM and enables index only scans to skip heap fetches when the index contains all required columns. The free space map tracks approximate free space per relation page so PostgreSQL can find pages that may accept new tuples without scanning the whole relation. TOAST stores oversized variable length values in an auxiliary relation, typically using chunk rows and compression when appropriate, so large values do not have to fit entirely inside a normal heap tuple.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: In Memory + Append Only Log",
        "description": "A basic engine that keeps all data in memory and writes an append only log to disk for durability.",
        "components": [
          "In memory Hash Map",
          "Append Only File"
        ],
        "trigger": "Data exceeds RAM, so the engine needs structured disk access."
      },
      {
        "phase": "Phase 2: Paged Storage and Buffer Pool",
        "description": "Data is organized into fixed size pages on disk. A Buffer Pool caches hot pages in memory.",
        "components": [
          "Page Manager",
          "Buffer Pool (clock sweep cache)",
          "B tree indexes"
        ],
        "trigger": "Concurrent transactions need durable isolation and efficient random access to disk backed data."
      },
      {
        "phase": "Phase 3: MVCC and WAL",
        "description": "Full implementation of Multi Version Concurrency Control and Write Ahead Logging for crash recovery.",
        "components": [
          "MVCC Tuple visibility",
          "WAL Manager",
          "Vacuum Process"
        ],
        "trigger": "Concurrent updates and the need for durable crash recovery require MVCC and WAL."
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Transaction Commit Latency",
          "target": "99% < 5ms",
          "rationale": "The target assumes sub millisecond fsync latency on modern NVMe storage, leaving most of the 5 ms budget for transaction processing and contention overhead."
        },
        {
          "metric": "Data Durability",
          "target": "100%",
          "rationale": "The target is zero committed transaction loss within the configured crash and storage failure model. Actual durability also depends on correct fsync behavior and hardware reliability."
        },
        {
          "metric": "Buffer Pool Hit Ratio",
          "target": "> 95%",
          "rationale": "Disk I/O is the primary bottleneck, so a high cache hit ratio keeps hot pages out of the storage path."
        }
      ],
      "incidents": [
        {
          "scenario": "Transaction ID Wraparound",
          "detection": "System alerts as transaction ID age approaches the 32-bit wraparound safety boundary and autovacuum cannot keep up with freezing work.",
          "mitigation": "PostgreSQL protects against wraparound by forcing aggressive vacuuming when needed. Run an appropriate database-wide or targeted VACUUM to advance freezing and keep transaction ID age within the safe range. PostgreSQL autovacuum also performs anti-wraparound vacuum work when required."
        },
        {
          "scenario": "Severe Table Bloat",
          "detection": "Query latency rises, sequential scan times increase sharply, and table or index size grows faster than expected.",
          "mitigation": "Identify long running transactions that hold back the MVCC horizon and terminate them after confirming their impact. Tune autovacuum and use pg_repack or VACUUM FULL when substantial space reclamation is required."
        },
        {
          "scenario": "Disk I/O Saturation during Checkpointing",
          "detection": "I/O wait metrics spike periodically.",
          "mitigation": "Spread out checkpointing over a longer period (tuning checkpoint_completion_target) to avoid I/O spikes."
        }
      ],
      "costDrivers": [
        "High IOPS SSDs for WAL and data files",
        "Large RAM allocations for the Buffer Pool",
        "CPU for sorting, hashing, and concurrent connections"
      ],
      "multiRegion": "A single node does not provide multi region writes. Logical replication can move selected changes between regions, but it does not provide distributed consensus or strong multi primary semantics. If the requirement is cross region strong consistency, use a distributed database or an explicit single writer and failover design."
    }
  },
  title: "Design a Relational Database (PostgreSQL)",
  order: 105,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether you are designing a single node storage engine or a distributed database, because this problem focuses on the former. Confirm whether the workload is OLTP or OLAP and whether the consistency requirement is Read Committed, Repeatable Read, Serializable, or something stronger. In PostgreSQL, Serializable is implemented with Serializable Snapshot Isolation rather than strict serializability.</p>
          <ul>
            <li><strong>Relational Model</strong>: Store data in tables with rows and typed columns.</li>
            <li><strong>SQL Support</strong>: Support standard SQL queries (SELECT, INSERT, UPDATE, DELETE, JOINs, aggregations).</li>
            <li><strong>ACID Transactions</strong>: Atomicity, Consistency, Isolation, and Durability must be guaranteed.</li>
            <li><strong>Indexing</strong>: Support B tree indexes to speed up point queries and range scans.</li>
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
          <p>Your interviewer will stress test durability through WAL before data page flushes and will probe whether MVCC lets readers proceed while writers update other versions. They will also ask what happens when dead tuples accumulate, where VACUUM, autovacuum, visibility, and transaction ID wraparound become important staff level follow ups.</p>
          <ul>
            <li><strong>Durability (Zero Data Loss)</strong>: Committed transactions must survive power failures and crashes.</li>
            <li><strong>High Performance</strong>: Must leverage in memory caching through the Buffer Pool and sequential WAL I/O to maximize throughput.</li>
            <li><strong>Scalability</strong>: Vertical scaling is the primary model, though read replicas should be supported for scaling read traffic. Replica reads are potentially stale and read after write paths that require freshness should route to the primary or use LSN aware routing.</li>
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
          <p>Run page count and buffer pool math before sizing WAL throughput. At 50K TPS, group commit and checkpoint spreading determine whether the commit p99 can stay within the 5 ms target.</p>
          <CapacityTable rows={capacityRows} />
          <p>Using the stated planning approximation of 125M pages, a 256 GB buffer pool holds roughly 25% of the 1 TB dataset at 8 KB per page. The page count is a planning approximation because PostgreSQL uses an 8 KiB page while storage capacity labels may use decimal or binary units. A point lookup through a B tree with depth 3 to 4 touches 3 to 4 pages. A cache hit requires roughly 0.1ms, while a miss takes 1 to 5ms on NVMe storage. At 50K TPS, if group commit batches ~10 to 50 transactions per WAL fsync, the design can target commit p99 under 5ms.</p>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>PostgreSQL style storage combines a SQL execution layer with a transactional storage engine that provides ACID semantics through WAL and MVCC. At 50K TPS on a 1 TB dataset with only 25% of the data fitting in the 256 GB buffer pool, the design relies on sequential WAL writes, buffered page access, and snapshot based concurrency rather than read locks on every row.</p>
          <p>The diagram traces a query from the PostgreSQL wire protocol through query execution, the buffer pool, B tree indexes, and the WAL based durability path used for crash recovery.</p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Clarify single node engine vs distributed database architecture such as Citus or CockroachDB in the first two minutes. Then walk through WAL append and fsync on COMMIT before the corresponding dirty page reaches durable storage. That durability story separates a real database from a key value store with SQL on top.</p>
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
          <section>
            <h3>1. Query Execution Pipeline</h3>
            <p>Interview depth on PostgreSQL internals centers on four mechanisms: how queries become execution plans, how the buffer pool amortizes disk I/O, how WAL makes commits durable without flushing every dirty page synchronously, and how MVCC lets readers and writers coexist without blocking each other.</p>
            <p>Every query passes through parsing, semantic analysis, planning, and execution. EXPLAIN ANALYZE is how you verify whether the chosen plan actually uses the expected index or falls back to a sequential scan.</p>
            <p>When a SQL query arrives, the execution pipeline works through the following stages:</p>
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
            <p>Disk I/O is the primary bottleneck. The buffer pool caches 8 KB database pages in shared memory, with a hit ratio above 95% as the operational target. PostgreSQL uses a clock sweep style buffer replacement strategy rather than a classic LRU implementation.</p>
            <p>
              Disk I/O is slow. PostgreSQL allocates a large chunk of RAM called the <code>shared_buffers</code>.
              The database reads data from storage in fixed size blocks, usually 8 KB, called <strong>pages</strong>.
            </p>
            <ul>
              <li>When a query requests a row, the storage engine checks whether the page containing that row is already in the Buffer Pool.</li>
              <li>If it is (Cache Hit), it&apos;s returned immediately.</li>
              <li>If not, the page is loaded from storage into the Buffer Pool, and an older page may be evicted according to PostgreSQL&apos;s clock sweep based replacement policy.</li>
              <li>Modifications are made in memory first. The page becomes <strong>&quot;dirty&quot;</strong>.</li>
            </ul>
          </section>

          <section>
            <h3>3. Write Ahead Log (WAL) and Durability</h3>
            <p>WAL is the durability mechanism. PostgreSQL flushes the required WAL records at commit, while dirty data pages are written later by checkpoint and background write activity. The key rule is WAL before the corresponding data page. For downstream CDC ingestion, see the <Link prefetch={false} href="/system-design/problems/102-cdc-pipeline" className="content-internal-link">Change Data Capture (CDC) Pipeline</Link>.</p>
            <p>
              If the database crashes before dirty pages are flushed to disk, those in memory data pages can be lost, but committed changes remain recoverable from durable WAL.
              Flushing 8 KB data pages for every transaction would create excessive random I/O. The solution is the <strong>WAL</strong>, which lets the commit path persist a much smaller sequential log record while data pages are flushed later.
            </p>
            <ul>
              <li>Before modifying a page in the Buffer Pool, a small log entry describing the change is appended to the WAL in memory.</li>
              <li>On <code>COMMIT</code>, the required WAL records are flushed to durable storage before the commit is acknowledged. Group commit can let multiple transactions share one flush.</li>
              <li>Dirty data pages are written during checkpoint processing, while the <code>bgwriter</code> also writes pages proactively to smooth future write pressure.</li>
              <li><strong>Rule</strong>: The required WAL records must reach durable storage before the corresponding dirty data page is written to durable storage.</li>
              <li><strong>Checkpoint</strong>: A checkpoint flushes dirty data pages and records a redo starting point. A checkpoint is not a transaction commit and does not itself determine whether an individual transaction is committed.</li>
              <li><strong>Full page writes</strong>: With full page writes enabled, the first modification to a data page after a checkpoint can log the full page image in WAL to protect against torn page writes. This increases WAL volume after checkpoints.</li>
            </ul>
            <CodeBlock language="yaml" code={walExample} />
          </section>

          <section>
            <h3>4. Multi Version Concurrency Control (MVCC)</h3>
            <p>MVCC lets PostgreSQL readers use transaction snapshots while updates create new tuple versions. Ordinary reads therefore do not need row read locks that conflict with writers, although write write conflicts can still block or abort transactions.</p>
            <p>MVCC is designed so ordinary reads can proceed without acquiring row locks that conflict with concurrent writers. An UPDATE creates a new tuple version, allowing readers to continue using an appropriate transaction snapshot.</p>
            <AsciiDiagram diagram={mvccAscii} />
            <ul>
              <li>Each heap tuple carries MVCC metadata including <code>xmin</code> and <code>xmax</code>, which identify the inserting and deleting or updating transaction IDs.</li>
              <li>Tuple visibility is evaluated against the transaction snapshot, including transaction IDs that were committed, aborted, or still in progress. It is more precise than a simple <code>xmin/xmax</code> comparison.</li>
              <li><strong>Transaction status and hint bits</strong>: PostgreSQL uses transaction status data to determine whether relevant XIDs committed or aborted, and hint bits can cache visibility information in tuple headers so repeated checks do not always require another status lookup.</li>
              <li>Repeatable Read provides a stable snapshot for the transaction, while Serializable adds PostgreSQL&apos;s Serializable Snapshot Isolation checks to detect dangerous dependency patterns.</li>
              <li><strong>Vacuum Horizon</strong>: VACUUM cannot remove tuple versions that might still be visible to an active transaction. Long running transactions can therefore hold back cleanup and increase table bloat.</li>
              <li><strong>Autovacuum</strong>: PostgreSQL normally schedules background vacuum and analyze work based on table activity. The goal is to reclaim reusable space and keep planner statistics current before bloat or transaction ID aging becomes dangerous.</li>
            </ul>
          </section>

          <section>
            <h3>5. Indexes (B tree and Hash)</h3>
            <p>B tree indexes reduce point lookup search from O(N) scanning to O(log N) tree navigation. A tree depth of 3 to 4 at billion row scale means only a few index levels must be traversed, although some pages may already be cached and an index scan may also need a heap page fetch.</p>
            <p>
              Indexes reduce point lookup search from O(N) scanning to O(log N) tree navigation. PostgreSQL&apos;s B tree access method is the general purpose ordered index structure.
            </p>
            <AsciiDiagram diagram={btreeAscii} />
            <ul>
              <li>Leaf entries identify heap tuples through tuple identifiers unless the index can satisfy the query as an index only scan.</li>
              <li>Because the tree is balanced and highly branched, even very large tables can have only a few index levels. The exact number of storage reads depends on cache residency and whether the query can use an index only scan.</li>
              <li>PostgreSQL also supports Hash indexes, GiST for extensible search such as geospatial workloads, and GIN for inverted indexes such as full text and JSONB containment.</li>
              <li><strong>Index Only Scans</strong>: A B tree query can avoid heap fetches when all required columns are available from the index and the visibility map confirms that the relevant heap pages are all visible.</li>
            </ul>
          </section>

          <section>
            <h3>6. Connection Pooling (PgBouncer)</h3>
            <p>A dedicated PostgreSQL backend process per client connection becomes expensive when connection counts grow into the thousands. PgBouncer reduces the number of active PostgreSQL backends by multiplexing many client connections through a smaller server side pool.</p>
            <p>
              PostgreSQL normally uses one backend process per client connection. The ~10MB per connection figure is a planning estimate, not a protocol guarantee, and the actual memory cost varies with workload and session state. At scale, thousands of client connections can exhaust memory and process capacity.
              <strong>PgBouncer</strong> is used as a lightweight connection pooler sitting in front of PostgreSQL, multiplexing thousands of client connections onto a small pool of actual database connections.
            </p>
          </section>

          <section>
            <h3>7. High Availability and Replication</h3>
            <p>Single node PostgreSQL scales primarily through CPU, RAM, and storage improvements. Streaming replication provides standby copies, while a failover manager such as Patroni coordinates promotion without changing the SQL model.</p>
            <p>
              To survive a catastrophic node failure, PostgreSQL uses Replication.
            </p>
            <ul>
              <li><strong>Physical Replication (Streaming)</strong>: The primary streams WAL records to a standby, and the standby replays that WAL to maintain a physically equivalent database state.</li>
              <li><strong>Logical Replication</strong>: Decodes WAL into logical row changes for selected publications and subscriptions. It is useful for selective replication and many migration paths, including major version upgrades with minimal downtime.</li>
              <li><strong>Automated Failover</strong>: Tools such as Patroni use a distributed configuration store such as etcd, Consul, or ZooKeeper for leader election and cluster state. If the primary fails, the selected standby can be promoted and the routing layer can be updated.</li>
              <li><strong>Replica Lag</strong>: Asynchronous standbys can lag behind the primary. Applications that require read after write consistency should route those reads to the primary or wait for a replica to replay the required WAL position.</li>
            </ul>
          </section>

          <section>
            <h3>8. Heap Maintenance: FSM, Visibility Map, HOT, and TOAST</h3>
            <p>These structures explain several behaviors that appear in production once update rates and row sizes increase. They are the bridge between the logical MVCC model and the physical heap layout.</p>
            <ul>
              <li><strong>Free Space Map (FSM)</strong>: Tracks approximate free space available on relation pages so INSERT and update placement can find candidate pages efficiently.</li>
              <li><strong>Visibility Map</strong>: Maintains all visible and all frozen information for heap pages. The all visible bit can let an index only scan avoid heap visibility checks, while VACUUM uses the map to skip work that is already known to be clean and to track pages suitable for freezing related maintenance.</li>
              <li><strong>HOT Update</strong>: When indexed columns are unchanged and the page has enough free space, PostgreSQL can place the new tuple version on the same heap page without adding new index entries. This reduces index maintenance and write amplification but depends on page space and update patterns.</li>
              <li><strong>TOAST</strong>: Oversized variable length values can be compressed and stored out of line in a related TOAST table as chunked values, with the main heap row retaining the reference to the external data.</li>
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
          <section>
            <h3>Message Flow (Query)</h3>
            <p>PostgreSQL does not expose its database engine through REST. Clients normally use the stateful binary TCP based <strong>PostgreSQL Wire Protocol</strong>, which carries query, row description, data row, completion, and transaction state messages.</p>
            <CodeBlock language="yaml" code={postgresProtocolExample} />
            <p>
              This stateful connection model is why <strong>PgBouncer</strong> is useful at scale. In session pooling mode it keeps backend sessions attached for the client session, while transaction or statement pooling can multiplex more aggressively when the application does not depend on session state.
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
          <p>PostgreSQL stores tables and indexes as fixed size database pages, usually 8 KB in a standard PostgreSQL build. The database page size is an engine format choice and should not be confused with the underlying filesystem or device block size.</p>
          <CodeBlock language="c" code={diskPageSchema} />
          <ul>
            <li><strong>Line Pointers (ItemIds)</strong>: Grow forward from the page header and point to tuple locations through offset and length metadata.</li>
            <li><strong>Tuple Data</strong>: Grows backward from the free space region. The space between item identifiers and tuple data is available for new allocations.</li>
            <li><strong>MVCC Coherence</strong>: MVCC metadata is stored in the heap tuple header, so PostgreSQL can determine tuple visibility from tuple metadata plus the transaction snapshot. PostgreSQL traditionally uses heap tuple versions rather than a separate general purpose undo log for ordinary table updates.</li>
            <li><strong>Free Space and Visibility Maps</strong>: PostgreSQL maintains separate relation level maps for approximate free space and page visibility. The free space map helps find pages with room for new tuples, while the visibility map records pages whose tuples are known to be visible to all transactions and can also help index only scans.</li>
            <li><strong>HOT and TOAST</strong>: HOT updates can avoid extra index entries when updates stay on the same page and indexed columns do not change. TOAST moves oversized variable length values out of the main heap tuple into a related storage structure when necessary.</li>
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
          <h4>Recovery Process (WAL based, ARIES inspired)</h4>
          <p>If the server crashes, in memory dirty pages are lost. That is safe for committed transactions because the required WAL records were already flushed before commit was acknowledged.</p>
          <ol>
            <li>Upon startup, PostgreSQL locates the latest valid <strong>checkpoint</strong>. At checkpoint time, required dirty data pages have been flushed and a checkpoint record identifies the redo starting point. Older WAL can become recyclable when no archiving, replication, or other retention requirement still needs it.</li>
            <li>It begins reading the WAL from the checkpoint redo point forward and replays the required records.</li>
            <li><strong>REDO Phase</strong>: WAL records are replayed from the required redo point so data files reach a consistent state after the crash. This is roll forward recovery, not a replay of every SQL statement.</li>
            <li>Transactions that were in progress and had not committed are not treated as committed during visibility checks. Their tuple versions remain unreachable to normal transactions and are reclaimed later by VACUUM.</li>
          </ol>
          <p>Routine maintenance is handled by <code>autovacuum</code>, which vacuums and analyzes tables based on activity. Normal VACUUM makes dead tuple space reusable inside the relation, while VACUUM FULL rewrites the table and requires an ACCESS EXCLUSIVE lock. Continuous WAL archiving can additionally support point in time recovery. That differs from standby failover because recovery can restore the database to a chosen historical target.</p>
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
                <strong>25 minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip deep architectural variants unless targeting staff level.</p>
                <ul className="minute-cut-list">
                  <li>Single node engine vs distributed database architecture (5 min)</li>
                  <li>Slotted page layout and buffer pool hit or miss mechanics (6 min)</li>
                  <li>Durability lifecycle: WAL append and fsync on commit (5 min)</li>
                  <li>MVCC snapshot isolation and VACUUM tuple reclamation (5 min)</li>
                  <li>B tree indexing with depth 3 to 4 at billion row scale (4 min)</li>
                </ul>
              </li>
              <li>Clarify single node engine vs distributed database architectures such as Citus or CockroachDB, confirming this problem focuses on the single node engine.</li>
              <li>Walk 8 KB page layout: line pointers forward, tuples backward, free space in the middle.</li>
              <li>Durability story: append WAL records, flush the required WAL on COMMIT before the corresponding dirty page reaches durable storage, then replay WAL from the checkpoint redo point after a crash.</li>
              <li>MVCC: UPDATE creates a new tuple version, readers evaluate visibility against a snapshot, and VACUUM reclaims dead versions once no active transaction can see them.</li>
              <li>Index: B tree search is O(log N) with a few levels at billion row scale, and EXPLAIN ANALYZE verifies whether the planner actually chooses the index.</li>
              <li>Scale client connections with PgBouncer, because the one backend process per client connection model does not survive 10,000 microservices.</li>
              <li>Common pitfall: long running transactions hold back the MVCC horizon, prevent dead tuples from being reclaimed, and can drive table bloat and worsening scan performance.</li>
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
            <h3>PostgreSQL MVCC vs. MySQL InnoDB MVCC</h3>
            <p>
              PostgreSQL keeps old row versions in the heap, so frequent UPDATE and DELETE activity creates dead tuples that autovacuum must reclaim. Aborting a transaction does not rewrite every affected row to an earlier physical state. The tuple versions remain invisible according to MVCC and are cleaned up later. MySQL InnoDB keeps older row versions in undo records, giving it a different storage and history management model. Long running transactions can keep both systems from reclaiming old versions promptly.
            </p>
          </section>
          <section>
            <h3>B tree vs. LSM Tree (LevelDB/RocksDB)</h3>
            <p>
              B trees provide efficient point and range reads, but random insert workloads can cause page splits and random writes.
              LSM trees, used by systems such as Cassandra and RocksDB, reduce random write pressure by buffering writes and flushing immutable sorted files, but compaction and searches across levels can increase read and write amplification.
            </p>
          </section>
          <section>
            <h3>Synchronous vs. Asynchronous Replication</h3>
            <p>
              <strong>Async Replication</strong>: The primary can acknowledge a commit before the standby has received the WAL. This gives lower latency but a failover can lose transactions that were committed only on the primary. <br />
              <strong>Sync Replication</strong>: The commit waits for the configured synchronous standby to confirm the required WAL has reached durable storage. This can provide RPO=0 for the configured failure model, but adds at least a network round trip and can reduce availability if the synchronous standby is unavailable.
            </p>
          </section>
          <section>
            <h3>Vertical Scaling vs. Sharding</h3>
            <p>
              Relational databases can scale vertically very well, but eventually CPU, RAM, storage bandwidth, or single node write capacity becomes the limiting factor. <strong>Sharding</strong> splits data across PostgreSQL nodes, for example with Citus. Sharding can increase aggregate capacity, but cross shard joins, global constraints, and distributed transactions become more complex. See <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link>.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
