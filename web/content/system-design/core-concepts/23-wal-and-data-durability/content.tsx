import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2, diagram3 } from "./ascii";

export const title = "Write-Ahead Logging (WAL)";
export const summary = "Write-ahead logging records transaction intents to a sequential on-disk log before updating data pages — the foundation of crash recovery and durable commits in most databases.";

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
          <p className="text-sm mb-3">Every durable database you name in an interview almost certainly uses a write-ahead log. We append changes to the WAL before applying them to data pages — that's how crash recovery works.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">Write-Ahead Logging (WAL) is an append-only sequential log stored on disk.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Providing ACID transaction durability and crash recovery at sub-millisecond latencies.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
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
          <p className="text-sm text-muted mb-2">WAL is the durability backbone inside PostgreSQL, RocksDB, Redis AOF, and Raft logs. If your design needs crash-safe commits or CDC, you need WAL semantics. If the store is purely ephemeral (session cache) or eventually consistent (analytics counter), skip it.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">✍️ Log Intent Sequentially</p>
              <p className="text-xs mt-1">Always record transaction intents to the append-only WAL first. Only update complex in-memory indexes and database pages after the log is written.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">⚡ Sequential &gt; Random I/O</p>
              <p className="text-xs mt-1">Writing sequentially to disk is extremely fast, while updating random leaf pages inside B+Tree files requires slow disk heads search times.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔄 Recoverable State</p>
              <p className="text-xs mt-1">If power fails, memory is lost, but the WAL survives. Scan the log on boot to redo committed transactions and undo uncommitted updates.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">WAL connects replication and durability: async replicas trail the primary's WAL; sync replication waits for WAL flush on replicas. If they ask "what happens on crash," say uncommitted WAL entries are replayed on restart.</p>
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
          <p className="text-sm mb-2">WAL is how databases survive crashes — write the log first, apply to pages later. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">You require strict financial or transactional durability (ACID), fast write times, or real-time logical backup replication.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Silent database page corruptions, write bottleneck queues on live tables, and mismatched state machines after system crashes.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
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
          <p className="text-sm">Walk the WAL path as interview steps. <strong>Step 1 — Commit:</strong> transaction appends record to WAL on disk. <strong>Step 2 — fsync:</strong> force WAL to persistent storage before ACK. <strong>Step 3 — Apply:</strong> background process updates in-memory/disk pages. <strong>Step 4 — Checkpoint:</strong> flush dirty pages, truncate old WAL segments. <strong>Step 5 — Replica:</strong> stream WAL to followers for replication.</p>
          <AsciiDiagram diagram={diagram1} />
          
          <h3>The Crash Recovery Pipeline</h3>
          <p className="text-sm">When database processes crash, physical memory pages are wiped. On boot, the engine replays the log forward from the last known checkpoint:</p>
          <AsciiDiagram diagram={diagram2} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">When they ask "what happens on crash mid-transaction," walk WAL replay — uncommitted records roll back, committed records replay. That beats hand-waving about "ACID."</p>
          </div>
        </div>
      )
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Write-ahead ordering, checkpoint frequency, and group commit — key characteristics we cite:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Log Sequence Number (LSN)</strong>: An ever-increasing unique integer assigned to every WAL transaction to verify precise sync order.</li>
            <li><strong>Sequential Disk I/O</strong>: Eliminates mechanical head latency by only appending records to the end of the log file.</li>
            <li><strong>Checkpointing</strong>: Background sweep flushes all dirty memory pages to disk, letting the engine safely truncate old WAL segments.</li>
            <li><strong>Fsync policy trade-offs</strong> — durability vs latency vs throughput:</li>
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
          <p className="text-sm mb-2">Durability guarantees cost write latency — we compare sync vs group commit:</p>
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
          <p className="text-sm mb-2">Disk full on WAL volume, replay time after crash — we name failure modes:</p>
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
          <p className="text-sm mb-2">PostgreSQL, MySQL, and Kafka all lean on append-only log durability:</p>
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
          <p className="text-sm mb-2">Discuss WAL when explaining how databases achieve durability and replication:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think WAL When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are designing storage engines, transactional ledgers, or custom databases.</li>
              <li>You must support real-time point-in-time data recovery (PITR).</li>
              <li>You require absolute guarantees that &quot;acknowledged&quot; writes survive complete hardware power failures.</li>
              <li>You need to replicate transactions across network nodes reliably (log shipping / streaming replication).</li>
              <li>You face heavy write workloads and want to avoid random-access disk write overhead in the transaction path.</li>
            </ul>
            <span className="text-sm font-bold text-accent block mt-3 mb-2">🚫 Skip or mention briefly when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>Data is ephemeral (Redis cache without AOF, session tokens) — durability is not required.</li>
              <li>You use managed append-only logs (Kafka, concept <strong>#18</strong>) at the application layer — the broker&apos;s log replaces a custom WAL.</li>
              <li>Eventual consistency is acceptable and you already have replication via gossip or quorum (concept <strong>#08</strong>) — WAL is an implementation detail inside the DB, not your design focus.</li>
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
          <p className="text-sm mb-2">WAL connects to replication failover, Kafka logs, and distributed transactions:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>#19 Event Sourcing &amp; CQRS</strong> — CDC tails the database WAL to feed projection streams (see also problem <strong>#102 CDC Pipeline</strong>).</li>
            <li><strong>#18 Kafka Architecture</strong> — application-level append log with similar durability trade-offs.</li>
            <li><strong>#22 RAID &amp; Durability Basics</strong> — physical disk layer beneath WAL files.</li>
            <li><strong>#03 Key-Value Store</strong> (problem) — LSM engines pair WAL with SSTable flushes.</li>
            <li><strong>#78 Banking Ledger</strong> (problem) — synchronous WAL/fsync on every financial commit.</li>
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
          <p className="text-sm">Under heavy write concurrency, engines batch commits into a single <code>fsync</code> via group commit instead of flushing after every transaction — trading a few milliseconds of latency for much higher throughput.</p>

          <h3>ARIES Recovery Algorithm Internals</h3>
          <p className="text-sm">Most recovery implementations follow the <strong>ARIES</strong> model in three phases on boot:</p>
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
