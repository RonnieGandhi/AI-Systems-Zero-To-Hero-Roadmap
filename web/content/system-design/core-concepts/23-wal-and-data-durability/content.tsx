import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2, diagram3 } from "./ascii";

export const title = "WAL and Data Durability";
export const summary = "'What happens if the database crashes mid-transaction?' The answer is WAL. this is critical to analyze whether you understand the difference between 'data ac...";

const tableData_0 = [
  {
    "policy": "\\`fsync\\` every commit",
    "durability": "No data loss on crash",
    "write_latency": "High (disk sync per transaction)",
    "write_throughput": "Low"
  },
  {
    "policy": "\\`fsync\\` every N seconds (group commit)",
    "durability": "Lose up to N seconds of committed data",
    "write_latency": "Medium",
    "write_throughput": "High (batching)"
  },
  {
    "policy": "No \\`fsync\\` (async)",
    "durability": "All data since last \\`fsync\\` at risk",
    "write_latency": "Lowest",
    "write_throughput": "Highest"
  }
];

const tableData_1 = [
  {
    "system": "**PostgreSQL**",
    "wal_implementation": "WAL (Write-Ahead Log)",
    "notes": "16 MB segment files; used for replication (streaming), PITR (archive)"
  },
  {
    "system": "**MySQL/InnoDB**",
    "wal_implementation": "Redo Log",
    "notes": "Circular; two files by default; \\`innodb_flush_log_at_trx_commit\\` controls sync"
  },
  {
    "system": "**RocksDB / LevelDB**",
    "wal_implementation": "WAL + MemTable → SSTable",
    "notes": "LSM-tree: WAL protects MemTable; SSTables are persistent"
  },
  {
    "system": "**Kafka**",
    "wal_implementation": "Commit log IS the WAL",
    "notes": "Append-only; replication for durability; no separate WAL + data separation"
  },
  {
    "system": "**etcd / Raft**",
    "wal_implementation": "Raft log = WAL",
    "notes": "Log entries replicated to majority before applied to state machine"
  },
  {
    "system": "**Redis** (AOF)",
    "wal_implementation": "Append-Only File",
    "notes": "Optional; \\`appendfsync always/everysec/no\\`; not the primary storage model"
  },
  {
    "system": "**ZooKeeper**",
    "wal_implementation": "Transaction log",
    "notes": "Write-ahead log + snapshot for recovery"
  }
];

const tableData_2 = [
  {
    "trap": "\"Data is committed when SQL returns\"",
    "why_it_kills_you": "Until WAL is fsync'd, crash = data loss",
    "how_to_avoid": "Explicitly say: \"acknowledgment after WAL fsync, not after SQL execution\""
  },
  {
    "trap": "Confusing WAL with backup",
    "why_it_kills_you": "WAL protects against crash, not accidental deletion or datacenter loss",
    "how_to_avoid": "\"WAL for crash recovery; snapshots for logical recovery; backups for disaster recovery\""
  },
  {
    "trap": "No checkpoint strategy",
    "why_it_kills_you": "WAL grows unbounded → disk fills → system halts",
    "how_to_avoid": "\"Checkpoints every N minutes or WAL segments; archive old WAL if PITR needed\""
  },
  {
    "trap": "Ignoring checkpoint I/O impact",
    "why_it_kills_you": "Checkpoint flushes dirty pages → spike in disk I/O → latency spike",
    "how_to_avoid": "\"Rate-limited checkpointing (spread I/O over time); monitor checkpoint duration\""
  },
  {
    "trap": "Async WAL for financial data",
    "why_it_kills_you": "\\`fsync=off\\` for payment database = catastrophic",
    "how_to_avoid": "\"For payments, \\`fsync\\` every commit. Durability is non-negotiable.\""
  }
];

export const content: ConceptContent = {
  slug: "23-wal-and-data-durability",
  title,
  summary,
  order: 23,
  sections: [
    {
      type: "section-1",
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>"What happens if the database crashes mid-transaction?" The answer is WAL. this is critical to analyze whether you understand the difference between "data acknowledged to the client" and "data safely on disk." A candidate who says "we use Redis for durability" or "the transaction is committed once the SQL executes" doesn't understand crash recovery. WAL is the most fundamental durability mechanism in databases, message brokers, and consensus systems.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>Databases store data in two places:</p>
          <ol>
  <li><strong>In-memory</strong> (buffer pool): Fast reads/writes, but lost on crash</li>
  <li><strong>On-disk</strong> (data files/pages): Durable, but random writes are slow</li>
</ol>
          <p>If you write directly to disk data pages, a crash mid-write leaves the page in an inconsistent state. You cannot atomically update a complex data structure (B-tree page, index entry, data row) with a single disk write.</p>
          <p><strong>WAL solves this</strong>: Write the INTENT to a sequential log FIRST. Then apply to data pages lazily. If the system crashes, replay the log from the last checkpoint to recover.</p>
          <h3>How WAL Works</h3>
          <h3>Normal Operation</h3>
          <AsciiDiagram diagram={diagram1} />
          <h3>Crash Recovery</h3>
          <AsciiDiagram diagram={diagram2} />
          <h3>Key Design Decision: WAL Write Frequency</h3>
          <ContentTable headers={["Policy","Durability","Write Latency","Write Throughput"]} rows={tableData_0} />
          <p><strong>architectural baseline</strong>: "For financial data, we use \<code>fsync\</code> on every commit — durability &gt; latency. For analytics, group commit every 1 second is acceptable. For cache, no WAL at all."</p>
          <h3>WAL in Different Systems</h3>
          <ContentTable headers={["System","WAL Implementation","Notes"]} rows={tableData_1} />
          <h3>WAL and Replication</h3>
          <p>In primary-replica replication:</p>
          <AsciiDiagram diagram={diagram3} />
          <p>The primary's WAL is the replication stream. This is how PostgreSQL streaming replication, MySQL binlog replication, and Kafka partition replication work.</p>
          <h3>WAL Retention and Checkpointing</h3>
          <p>WAL cannot grow forever. Checkpointing truncates the WAL:</p>
          <ol>
  <li><strong>Checkpoint</strong>: Flush all dirty pages from buffer pool to disk data files</li>
  <li><strong>WAL truncation</strong>: All WAL entries BEFORE the checkpoint LSN (Log Sequence Number) are no longer needed for recovery {"\u2192"} can be deleted/archived</li>
  <li><strong>PITR</strong> (Point-in-Time Recovery): If WAL is archived (shipped to separate storage), you can replay to any point in time {"\u2192"} recover from logical errors</li>
</ol>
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
  <li><strong>KV Store</strong> (Problem 10): LSM-tree WAL + MemTable + SSTable design</li>
  <li><strong>Kafka</strong> (Problem 5): The commit log IS the WAL — same append-only, sequential-write design</li>
  <li><strong>Stock Exchange</strong> (Problem 28): WAL + event-sourced order book for crash recovery</li>
  <li><strong>CDC Pipeline</strong> (Problem 31 Batch 2): CDC reads the database WAL (MySQL binlog, Postgres WAL) — the CDC pipeline IS WAL consumption</li>
  <li><strong>Payment</strong> (Problem 16): WAL with synchronous replication for financial durability</li>
  <li><strong>Distributed Consensus</strong> (Problem 30): Raft log = WAL; log replication = WAL shipping</li>
  <li><strong>Event Sourcing</strong> (Problem 22): Event log as immutable WAL; state rebuilt from log replay</li>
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
  <li>WAL: write intent to sequential log BEFORE updating data pages</li>
  <li>Crash recovery: checkpoint (consistent snapshot) + replay WAL (redo committed, undo uncommitted)</li>
  <li>Write policies: \<code>fsync\</code> every commit (max durability), group commit (balance), async (max throughput)</li>
  <li>Checkpointing: flush dirty pages {"\u2192"} truncate WAL {"\u2192"} bound recovery time</li>
  <li>WAL is the replication stream: primary WAL {"\u2192"} streamed to replicas {"\u2192"} applied locally</li>
  <li>Not a backup: WAL protects against crash. Backups protect against deletion/datacenter loss.</li>
  <li>Every database, consensus system, and durable queue uses WAL or a variant of it</li>
</ul>
        </div>
      ),
    },
  ],
};
