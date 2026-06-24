import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "105-relational-database-postgresql",
  targetLevel: "staff",
  sheetGuidance: {
      "arch50": "Demonstrate understanding of ACID properties, WAL (Write-Ahead Logging), and B-Tree indexing.",
      "arch75": "Staff angles: MVCC (Multi-Version Concurrency Control), transaction isolation levels, and buffer pool management."
  },
  preamble: {
    prompt: "Design a Relational Database (like PostgreSQL).",
    clarifyingQuestions: [
      { question: "Are we designing a single-node engine or a distributed database?", why: "Single-node focuses on disk I/O and locks; distributed focuses on consensus and replication." },
      { question: "What is the primary workload?", why: "OLTP requires row-oriented storage and B-Trees; OLAP requires columnar storage." },
      { question: "Do we need to support strict serializability?", why: "Dictates the complexity of our concurrency control implementation." },
    ],
    inScope: [
      "Storage engine and page layouts",
      "Write-Ahead Logging (WAL) for durability",
      "Concurrency control (MVCC)",
      "Index structures (B-Tree)",
    ],
    outOfScope: [
      "SQL parsing and query optimization engine",
      "Network protocol implementation",
      "Distributed consensus (focusing on single-node internals first)",
    ],
    assumptions: [
      "The database must guarantee ACID properties",
      "The working set size exceeds available RAM",
      "Storage is backed by SSDs/HDDs, not purely in-memory",
    ],
  },
  probes: [
    {
      question: "How do you ensure data is not lost if the server crashes in the middle of a transaction?",
      answer: "Write-Ahead Logging (WAL). Before any modification to a data page is written to disk, the change is first appended to the WAL and fsync'd. On crash recovery, the database replays the WAL to reconstruct the exact state of memory.",
      level: "senior",
    },
    {
      question: "How does the database handle multiple transactions reading and writing the same row without blocking each other?",
      answer: "MVCC (Multi-Version Concurrency Control). Instead of overwriting rows, updates create a new version of the row. Each transaction is assigned an ID. Readers only see row versions created by transactions that committed before their transaction started. This ensures readers don't block writers, and writers don't block readers.",
      level: "staff",
    },
    {
      question: "What happens when the disk gets full of old row versions from MVCC?",
      answer: "A vacuum process must clean them up. In PostgreSQL, 'VACUUM' scans for row versions (tuples) that are no longer visible to any active transaction and marks their space as reusable. If not tuned properly, aggressive updates can lead to table bloat.",
      level: "staff",
    },
    {
      question: "Explain how a B-Tree index speeds up lookups and how it is maintained during inserts.",
      answer: "A B-Tree remains balanced, ensuring O(log N) lookups. When inserting, if a leaf node is full, it splits, and the median key is pushed to the parent. To ensure this is crash-safe, the page split operation itself is heavily logged in the WAL.",
      level: "senior",
    }
  ],
  evolution: [
    {
      phase: "Phase 1: In-Memory + Append-Only Log",
      description: "A basic engine that keeps all data in memory and writes an append-only log to disk for durability.",
      components: ["In-memory Hash Map", "Append-only File"],
      trigger: "Data exceeds RAM; need structured disk access.",
    },
    {
      phase: "Phase 2: Paged Storage & Buffer Pool",
      description: "Data is organized into fixed-size pages on disk. A Buffer Pool caches hot pages in memory.",
      components: ["Page Manager", "Buffer Pool (LRU cache)", "B-Tree Indexes"],
      trigger: "Need for concurrent transactions and ACID guarantees.",
    },
    {
      phase: "Phase 3: MVCC & WAL",
      description: "Full implementation of Multi-Version Concurrency Control and Write-Ahead Logging for crash recovery.",
      components: ["MVCC Tuple visibility", "WAL Manager", "Vacuum Process"],
      trigger: "Read locks are blocking write throughput.",
    },
  ],
  operational: {
    slos: [
      { metric: "Transaction Commit Latency", target: "99% < 5ms", rationale: "fsync latency on modern NVMe drives is sub-millisecond; software overhead should be minimal." },
      { metric: "Data Durability", target: "100%", rationale: "A relational database cannot lose committed transactions." },
      { metric: "Buffer Pool Hit Ratio", target: "> 95%", rationale: "Disk I/O is the primary bottleneck; hot data must stay in RAM." },
    ],
    incidents: [
      {
        scenario: "Transaction ID Wraparound",
        detection: "System alerts approaching the maximum 32-bit transaction ID.",
        mitigation: "PostgreSQL stops accepting writes if wraparound is imminent. Must run an aggressive database-wide VACUUM FREEZE to mark old rows as universally visible.",
      },
      {
        scenario: "Severe Table Bloat",
        detection: "Query latency increases; sequential scan times double.",
        mitigation: "Identify long-running transactions holding back the MVCC horizon. Kill them. Run pg_repack or VACUUM FULL to rewrite the table.",
      },
      {
        scenario: "Disk I/O Saturation during Checkpointing",
        detection: "I/O wait metrics spike periodically.",
        mitigation: "Spread out checkpointing over a longer period (tuning checkpoint_completion_target) to avoid I/O spikes.",
      },
    ],
    costDrivers: [
      "High-IOPS SSDs for WAL and data files",
      "Large RAM allocations for the Buffer Pool",
      "CPU for sorting, hashing, and concurrent connections",
    ],
    multiRegion: "Single-node databases don't scale natively across regions. Require logical replication or specialized distributed layers (like Citus or CockroachDB architectures) to achieve multi-region consensus.",
  },
};
