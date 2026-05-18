import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2, diagram3 } from "./ascii";

export const title = "Write-Ahead Logging (WAL)";
export const summary = "WAL is the ultimate baseline of system durability, allowing databases to trade slow, random disk updates for ultra-fast sequential logs.";

const tableFsyncPolicies = [
  {
    "policy": "`fsync` every commit",
    "durability": "Max (Zero data loss)",
    "latency": "High (~5-15ms per write)",
    "throughput": "Low"
  },
  {
    "policy": "`fsync` every N seconds (group commit)",
    "durability": "Medium (Lose up to N sec)",
    "latency": "Low",
    "throughput": "High (batched sequential writes)"
  },
  {
    "policy": "No `fsync` (OS buffered)",
    "durability": "Low (All dirty buffer at risk)",
    "latency": "Lowest (sub-millisecond)",
    "throughput": "Highest"
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Guaranteed Durability** (ensures zero data loss under crash conditions by logging intents)",
    "cost": "**Hot Disk Hotspots** (the WAL disk is a highly concurrent single point of write pressure)"
  },
  {
    "benefit": "**Ultra-Fast Writes** (replaces heavy, random B+Tree page writes with O(1) sequential appends)",
    "cost": "**Disk Space Consumption** (un-checkpointed logs can quickly eat gigabytes of storage)"
  },
  {
    "benefit": "**Replication Stream & Point-In-Time Recovery** (simplifies log-shipping replication and logical rollback)",
    "cost": "**Recovery Startup Delay** (crashed databases can take minutes to replay WAL at startup)"
  }
];

const tableUsage = [
  {
    "problem": "Payment Transaction Ledger",
    "usage": "WAL with synchronous `fsync` on every commit to prevent double-spending"
  },
  {
    "problem": "Redis Append-Only File (AOF)",
    "usage": "WAL layer written asynchronously to disk to reconstruct Redis cache on reboot"
  },
  {
    "problem": "LSM-Tree Storage Engine (RocksDB)",
    "usage": "Sequential WAL protecting in-memory MemTable before data is flushed to SSTables"
  },
  {
    "problem": "Distributed Consensus Logs (Raft/Paxos)",
    "usage": "Raft log acts as the WAL replicated to a majority quorum before execution"
  },
  {
    "problem": "Database Change Data Capture (CDC)",
    "usage": "CDC pipelines stream updates by direct-parsing the database engine's binary WAL"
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
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">What:</span>
              <p className="text-sm mt-1">Write-Ahead Logging (WAL) is an append-only sequential log stored on disk.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Primary purpose:</span>
              <p className="text-sm mt-1">Providing ACID transaction durability and crash recovery at sub-millisecond latencies.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Usually used for:</span>
              <p className="text-sm mt-1">Relational databases, key-value stores (LSM-Trees), message brokers, and consensus state machines.</p>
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
              <span className="text-xs font-bold text-accent-2 font-mono">✍️ Log Intent Sequentially</span>
              <p className="text-xs mt-1">Always record transaction intents to the append-only WAL first. Only update complex in-memory indexes and database pages after the log is written.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">⚡ Sequential &gt; Random I/O</span>
              <p className="text-xs mt-1">Writing sequentially to disk is extremely fast, while updating random leaf pages inside B+Tree files requires slow disk heads search times.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🔄 Recoverable State</span>
              <p className="text-xs mt-1">If power fails, memory is lost, but the WAL survives. Scan the log on boot to redo committed transactions and undo uncommitted updates.</p>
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
              <span className="text-xs font-bold text-accent-2 font-mono">Needed When:</span>
              <p className="text-xs mt-1">You require strict financial or transactional durability (ACID), fast write times, or real-time logical backup replication.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <span className="text-xs font-bold text-accent font-mono">Avoids:</span>
              <p className="text-xs mt-1">Silent database page corruptions, write bottleneck queues on live tables, and mismatched state machines after system crashes.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <span className="text-xs font-bold text-blue-400 font-mono">Optimizes For:</span>
              <p className="text-xs mt-1">Transaction commit latency, hardware failure tolerance, point-in-time state recovery, and high write volume scaling.</p>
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
          <p className="text-sm">In a WAL architecture, transactions write intent to a sequential file in the synchronous path, deferring slow data file updates to background workers:</p>
          <AsciiDiagram diagram={diagram1} />
          
          <h3>The Crash Recovery Pipeline</h3>
          <p className="text-sm">When database processes crash, physical memory pages are wiped. On boot, the engine replays the log forward from the last known checkpoint:</p>
          <AsciiDiagram diagram={diagram2} />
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
            <li><strong>Log Sequence Number (LSN)</strong>: An ever-increasing unique integer assigned to every WAL transaction to verify precise sync order.</li>
            <li><strong>Sequential Disk I/O</strong>: Eliminates mechanical head latency by only appending records to the end of the log file.</li>
            <li><strong>Checkpointing</strong>: Background sweep flushes all dirty memory pages to disk, letting the engine safely truncate old WAL segments.</li>
            <li><strong>Fsync Write Frequency Matrix</strong>: Choosing how often to physically lock data to disk plateaus:</li>
          </ul>
          <ContentTable headers={["Policy", "Durability", "Latency", "Throughput"]} rows={tableFsyncPolicies} />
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
          <div className="stack-md">
            <div className="p-4 rounded-xl border border-line bg-panel">
              <span className="text-sm font-bold text-accent">⚡ Synchronous Fsync Saturation</span>
              <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Running high-concurrency database queries with <code>fsync every commit</code> forces the physical storage controller to sync disk operations repeatedly, choking throughput and pushing latency to ~15ms.</p>
              <p className="text-xs"><strong>Mitigation:</strong> Implement Group Commits (batching multiple concurrent transactions into a single physical WAL sync) or utilize high-speed NVMe storage with battery-backed write caches.</p>
            </div>

            <div className="p-4 rounded-xl border border-line bg-panel">
              <span className="text-sm font-bold text-accent">⛈️ Checkpoint Storm I/O Spike</span>
              <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> When database checkpoint sweeps trigger, the engine flushes massive amounts of dirty in-memory pages to database files on disk, saturating the disk controller and inducing user latency spikes.</p>
              <p className="text-xs"><strong>Mitigation:</strong> Tune rate-limited checkpointing parameters (e.g. Postgres's <code>checkpoint_completion_target</code>) to spread page flushes continuously over time instead of in single burst storms.</p>
            </div>

            <div className="p-4 rounded-xl border border-line bg-panel">
              <span className="text-sm font-bold text-accent">🛑 Unbounded Log Growth (Disk Full)</span>
              <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Long-running transaction or broken replication listener prevents database engine from advancing checkpoints, letting WAL files accumulate indefinitely until disk space is fully exhausted.</p>
              <p className="text-xs"><strong>Mitigation:</strong> Deploy disk alert monitors and configure strict max WAL segment storage limits (e.g., PostgreSQL's <code>max_wal_size</code> or active replica limits).</p>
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
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think WAL When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are designing storage engines, transactional ledgers, or custom databases.</li>
              <li>You must support real-time point-in-time data recovery (PITR).</li>
              <li>You require absolute guarantees that "acknowledged" writes survive complete hardware power failures.</li>
              <li>You need to replicate transactions across network nodes reliably (log shipping / streaming replication).</li>
              <li>You face heavy write workloads and want to avoid random-access disk write overhead in the transaction path.</li>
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
            <li><strong>LSM-Tree Storage Engines</strong> (utilizing a sequential WAL paired with SSTables)</li>
            <li><strong>Raft Log Consensus</strong> (replicating WAL updates to a quorum to reach global agreement)</li>
            <li><strong>Postgres Streaming Replication</strong> (direct network log shipping of LSN files)</li>
            <li><strong>Point-in-Time Recovery (PITR)</strong> (replaying archival WAL files to construct snapshots)</li>
            <li><strong>ACID Guarantees</strong> (the foundation of atomic rollback and database durability)</li>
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
          <h3>Fsync Group Commit Internals</h3>
          <p className="text-sm">To prevent database performance from falling off a cliff under heavy write concurrency, database engines implement <strong>Group Commit</strong>. When a transaction completes, instead of calling <code>fsync</code> immediately, it joins a wait-queue. The leading thread blocks for a microsecond window (e.g. <code>commit_delay</code>) to aggregate subsequent concurrent commits. It then executes a single physical disk flush for the entire batch, reducing physical disk synchronization overhead to a fraction.</p>

          <h3>ARIES Recovery Algorithm Internals</h3>
          <p className="text-sm">Most transaction recovery systems are based on the **ARIES (Algorithms for Recovery and Isolation Exploiting Semantics)** model, executing three phases during boot recovery:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li><strong>Analysis Phase</strong>: Scan the WAL forward starting from the last checkpoint to identify active transactions (loser list) and dirty pages in memory at the moment of the crash.</li>
            <li><strong>REDO Phase</strong>: Replay all logged operations forward (both committed and uncommitted) to return the database state to the exact point of crash.</li>
            <li><strong>UNDO Phase</strong>: Scan the log backward to rollback (reverse) all transactions that were active but uncommitted (loser list) during the crash, ensuring database atomicity.</li>
          </ol>

          <h3>Streaming Replication & Log Shipping</h3>
          <p className="text-sm">In high-availability configurations, WAL is shipped across network nodes to keep replica databases synchronized:</p>
          <AsciiDiagram diagram={diagram3} />
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>File-Based Log Shipping</strong>: The primary database writes complete WAL segment files (typically 16MB) and sends them to replicas on completion. This introduces data lag up to the segment write time.</li>
            <li><strong>Streaming Replication</strong>: Replicas connect directly to the primary's WAL stream, receiving real-time byte updates down to the Log Sequence Number (LSN) level, reducing latency to near zero.</li>
          </ul>

          <h3>Redis Append-Only File (AOF) Compaction</h3>
          <p className="text-sm">In Redis, WAL is represented by the AOF file. Because Redis records every mutate command sequentially, AOF file sizes grow rapidly over time. To prevent disk overflow, Redis executes **AOF Rewrite** in the background: a child process forks, scans the current memory database state, and writes the minimum required commands to represent the final state (e.g., compaction of 100 increments into a single set command), cleanly replacing the historic WAL log.</p>
        </div>
      )
    }
  ]
};
