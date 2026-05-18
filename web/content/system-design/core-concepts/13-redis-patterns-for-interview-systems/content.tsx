import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Redis Patterns for Interview Systems";
export const summary = "Redis serves as a versatile in-memory workspace providing high-throughput data structures like Strings, Hashes, Sorted Sets, and Streams.";

const tableStrings = [
  {
    "use": "Idempotency Keys",
    "cmd": "SETEX idempotency:txn_100 \"processing\" 3600",
    "why": "Preventing duplicate payments or processing runs"
  },
  {
    "use": "Distributed Locks",
    "cmd": "SET lock:resource token NX EX 30",
    "why": "Ensuring mutually exclusive task coordination"
  }
];

const tableSortedSets = [
  {
    "use": "Global Leaderboards",
    "cmd": "ZADD rankings score user_id",
    "why": "Retrieve rankings in $O(\\log N)$ time"
  },
  {
    "use": "Sliding Window Rate Limiters",
    "cmd": "ZADD rate:user timestamp timestamp",
    "why": "Filter sliding windows atomically using epoch timestamps"
  }
];

const tableReplicaOptions = [
  {
    "feature": "High Availability",
    "sentinel": "Master-Replica with Sentinels for quorum failover",
    "cluster": "Hash-slotted shard replication (16384 total slots)"
  },
  {
    "feature": "Optimal Scale Dataset",
    "sentinel": "< 25 GB memory dataset (Single-node limits)",
    "cluster": "> 25 GB datasets (Distributed shard pools)"
  }
];

const tableTradeoffs = [
  {
    "benefit": "**In-Memory Latency** (executes operations in microsecond speeds by avoiding heavy disk context switches)",
    "cost": "**Memory Space Limits** (RAM storage is highly expensive compared to SSD persistent blocks)"
  },
  {
    "benefit": "**Atomicity via Single-Threading** (avoids concurrency race conditions using serial commands)",
    "cost": "**Single-Core Blocking** (O(N) operations like `KEYS` lock the entire engine thread for other clients)"
  }
];

export const content: ConceptContent = {
  slug: "13-redis-patterns-for-interview-systems",
  title,
  summary,
  order: 13,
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
              <p className="text-sm mt-1">A high-performance, single-threaded in-memory key-value data store providing advanced data structures (Sorted Sets, Hashes, HyperLogLogs).</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Primary purpose:</span>
              <p className="text-sm mt-1">Achieving low-latency state coordination, rate limiting, and analytics lookups under extreme query scales.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Usually used for:</span>
              <p className="text-sm mt-1">Distributed locking, sliding-window rate limiters, session caches, and leaderboards.</p>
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
              <span className="text-xs font-bold text-accent-2 font-mono">🧵 Single-Threaded Speed</span>
              <p className="text-xs mt-1">Executes all commands sequentially in a single main thread, entirely eliminating multi-threaded race conditions.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">📊 Rich Data Structures</span>
              <p className="text-xs mt-1">Never treat Redis as a basic text-string bucket. Match sorted sets, bitmaps, or streams to specific computational requirements.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🔒 Atomic Lock Guards</span>
              <p className="text-xs mt-1">Leverage atomic primitives like `SET NX` or Lua scripts to safely coordinate transactions across multiple application workers.</p>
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
              <p className="text-xs mt-1">You require atomic increment counters, rate limiters, real-time leaderboards, or session trackers.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <span className="text-xs font-bold text-accent font-mono">Avoids:</span>
              <p className="text-xs mt-1">Relational database lock contentions, expensive database lookups for transient states, and slow multi-threaded sync blocks.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <span className="text-xs font-bold text-blue-400 font-mono">Optimizes For:</span>
              <p className="text-xs mt-1">Write concurrency, microsecond point lookups, transaction atomicity, and memory density.</p>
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
          <p className="text-sm">Redis structures transient state workflows in memory. Here is how a sliding window rate limiter coordinates within a Redis ZSET:</p>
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
            <li><strong>Strings & Atomic Flags</strong>: The base atomic key-value workspace:</li>
          </ul>
          <ContentTable headers={["Use Case", "Command Pattern", "Why It Matters"]} rows={tableStrings} />
          
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>Sorted Sets (ZSET)</strong>: Score-based ordering maps directly to:</li>
          </ul>
          <ContentTable headers={["Use Case", "Command Pattern", "Why It Matters"]} rows={tableSortedSets} />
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
            <span className="text-sm font-bold text-accent">🛑 O(N) Main Thread Blocker (`KEYS` Pitfall)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Executing commands like <code>KEYS *</code> on millions of keys scans the entire dataset sequentially. Because Redis is single-threaded, this blocks all other incoming writes and reads, triggering client connection timeouts.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Never run <code>KEYS</code> in production. Use **SCAN** to iterate incrementally via safe cursors without blocking the main event thread.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">💧 Dirty Read Failures (Asynchronous Replication)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Redis master-to-replica replication is asynchronous. If a master node crashes immediately after acknowledging a write but before replicating, promotion of the replica leads to lost updates.</p>
            <p className="text-xs"><strong>Mitigation:</strong> For mission-critical writes where data loss is unacceptable, utilize the `WAIT` command to enforce synchronous replica acknowledgments.</p>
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
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Sentinel vs Cluster Configuration</strong>: Structuring Redis high availability at scale:</li>
          </ul>
          <ContentTable headers={["Feature", "Redis Sentinel", "Redis Cluster"]} rows={tableReplicaOptions} />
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
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Redis When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You need distributed locking or high-concurrency rate limiting features.</li>
              <li>You are building real-time player scoreboards, tracking dynamic user session counts, or unique daily visitors.</li>
              <li>You require atomic mathematical transactions (e.g. tracking transient inventory counts) without database locks.</li>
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
            <li><strong>Caching Patterns & Invalidation</strong>: Using Redis as a transient read shielding tier.</li>
            <li><strong>Message Queues Fundamentals</strong>: Using Redis Streams vs RabbitMQ/Kafka.</li>
            <li><strong>Bloom Filter</strong>: Running probabilistic set lookups using Redis Bitmaps.</li>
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
          <h3>Atomic Transactions via Lua Scripting</h3>
          <p className="text-sm">To perform multi-step conditional updates without locking overhead (like verifying a user's rate limits and incrementing their requests count), execute **Lua scripts**. Redis guarantees that Lua scripts run atomically, preventing other threads from modifying the state in the middle of execution:</p>
          <CodeBlock language="lua" code={"-- Atomic Rate Limit Check Lua\nlocal current = redis.call('INCR', KEYS[1])\nif current == 1 then\n    redis.call('EXPIRE', KEYS[1], ARGV[1])\nend\nif current > tonumber(ARGV[2]) then\n    return 0 -- Rejected\nend\nreturn 1 -- Allowed"} />
          
          <h3>Persistence Tuning: RDB vs AOF</h3>
          <p className="text-sm">Redis offers two models to sync memory state onto persistent disk storage:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li><strong>RDB (Redis Database Backup)</strong>: Periodic point-in-time snapshots (e.g. every 5 minutes). High recovery speeds, but crashes can cause minutes of data loss.</li>
            <li><strong>AOF (Append Only File)</strong>: Log every write operation sequentially. Minimal data loss (fsync every 1s), but larger file footprints and slower reboot times.</li>
          </ol>
          <p className="text-sm">**Production Best Practice**: Combine both! Use RDB snapshots for rapid disaster boots, and tail them with AOF lines to reconstruct missing transactions.</p>
        </div>
      )
    }
  ]
};
