import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "Redis Patterns for Interview Systems";
export const summary = "Redis is a single-threaded in-memory store with rich structures like strings, sorted sets, and streams. Use it for locks, rate limits, leaderboards, and session state at microsecond latency.";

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
    "sentinel": "Dataset fits in one node's memory (a rule of thumb, not a hard limit)",
    "cluster": "Dataset or write throughput exceeds one node, so keys are sharded across masters"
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
          <p className="text-sm mb-3">Redis shows up in more interview designs than almost any other component, but it's not a database. We use it for sub-millisecond reads, atomic counters, sorted-set rankings, and pub/sub fan-out.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">A high-performance, single-threaded in-memory key-value data store providing advanced data structures (Sorted Sets, Hashes, HyperLogLogs).</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Achieving low-latency state coordination, rate limiting, and analytics lookups under extreme query scales.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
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
          <p className="text-sm text-muted mb-2">Redis runs one command at a time per thread, so match data structures to the operation you need:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🧵 Single-Threaded Speed</p>
              <p className="text-xs mt-1">Executes all commands sequentially in a single main thread, entirely eliminating multi-threaded race conditions.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📊 Rich Data Structures</p>
              <p className="text-xs mt-1">Never treat Redis as a basic text-string bucket. Match sorted sets, bitmaps, or streams to specific computational requirements.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔒 Atomic Lock Guards</p>
              <p className="text-xs mt-1">Leverage atomic primitives like `SET NX` or Lua scripts to safely coordinate transactions across multiple application workers.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Don't treat Redis as durable primary storage unless the prompt allows data loss. Name the data structure: sorted sets for leaderboards, hashes for sessions, HyperLogLog for unique counts. Mention eviction policy (allkeys-lru) if memory is bounded.</p>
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
          <p className="text-sm mb-2">Redis is more than a key-value cache, because sorted sets, pub/sub, and atomic counters solve interview problems directly. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">You require atomic increment counters, rate limiters, real-time leaderboards, or session trackers.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Relational database lock contentions, expensive database lookups for transient states, and slow multi-threaded sync blocks.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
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
          <p className="text-sm">Walk Redis placement as interview steps. <strong>Step 1 (session store):</strong> a hash per user with a TTL for stateless app servers. <strong>Step 2 (rate limiting):</strong> a sliding window counter or token bucket in a sorted set. <strong>Step 3 (leaderboard):</strong> ZADD, ZRANK and ZREVRANGE on sorted sets, where updates and rank lookups are O(log n) and a range read adds the number of elements returned. <strong>Step 4 (pub/sub fan-out):</strong> publish events to channels for live updates. <strong>Step 5 (persistence note):</strong> state whether RDB snapshots or AOF durability is required.</p>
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
          <p className="text-sm mb-2">Each Redis data structure maps to a specific interview pattern, so we cite the structure, not just "Redis":</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Strings & Atomic Flags</strong>: The base atomic key-value workspace:</li>
          </ul>
          <ContentTable headers={["Use Case", "Command Pattern", "Why It Matters"]} rows={tableStrings} />
          
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>Sorted Sets (ZSET)</strong>: Score-based ordering maps directly to:</li>
          </ul>
          <ContentTable headers={["Use Case", "Command Pattern", "Why It Matters"]} rows={tableSortedSets} />

          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>Streams</strong> (<code>XADD</code>/<code>XREADGROUP</code>): append-only consumer groups for lightweight event processing when Kafka is overkill.</li>
            <li><strong>HyperLogLog</strong> (<code>PFADD</code>/<code>PFCOUNT</code>): ~12 KB per key for approximate unique counts (daily active users, unique visitors).</li>
            <li><strong>Pub/Sub</strong> (<code>PUBLISH</code>/<code>SUBSCRIBE</code>): fire-and-forget fan-out for cache invalidation signals, with no persistence, so use Streams or an external broker when durability matters. In a classic Redis Cluster a <code>PUBLISH</code> is broadcast to every node, which limits scale, and sharded Pub/Sub (Redis 7 and later) keeps a channel on one shard.</li>
          </ul>
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Say the data structure out loud, because "sorted set for the leaderboard" beats "we'll cache it in Redis." Interviewers score specificity.</p>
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
          <p className="text-sm mb-2">In-memory speed trades against durability and memory cost, so we state both sides:</p>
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
          <p className="text-sm mb-2">Hot keys, memory eviction, and single-threaded CPU are Redis failure modes we volunteer:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🛑 O(N) Main Thread Blocker (`KEYS` Pitfall)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Executing commands like <code>KEYS *</code> on millions of keys scans the entire dataset sequentially. Because Redis is single-threaded, this blocks all other incoming writes and reads, triggering client connection timeouts.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Never run <code>KEYS</code> in production. Use **SCAN** to iterate incrementally via safe cursors without blocking the main event thread.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">💧 Dirty Read Failures (Asynchronous Replication)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Redis master-to-replica replication is asynchronous. If a master node crashes immediately after acknowledging a write but before replicating, promotion of the replica leads to lost updates.</p>
            <p className="text-xs"><strong>Mitigation:</strong> For mission-critical writes where data loss is unacceptable, use the `WAIT` command to block until a number of replicas acknowledge the write. This narrows the loss window but does not make Redis strongly consistent, because a failover can still promote a replica that missed the write.</p>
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
          <p className="text-sm mb-2">These HLD problems map cleanly to specific Redis primitives:</p>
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
          <p className="text-sm mb-2">Reach for Redis when sub-millisecond reads, atomic counters, or pub/sub fan-out are on the critical path:</p>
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
          <p className="text-sm">Redis sits inside the broader caching, messaging, and probabilistic-structure conversation. Using it as a transient read-shielding tier in front of the database is exactly the pattern catalog in <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link>. Deciding when Redis Streams are enough and when you need a heavier broker like RabbitMQ or Kafka is part of <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues Fundamentals</Link>. And running probabilistic set-membership lookups on top of Redis bitmaps is the <Link prefetch={false} href="/system-design/core-concepts/26-bloom-filter" className="content-internal-link">Bloom Filter</Link> in action.</p>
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

          <h3>Redlock Controversy (Distributed Locks)</h3>
          <p className="text-sm">Redis <code>SET key token NX EX ttl</code> locks work for single-instance coordination. <strong>Redlock</strong> (multi-master quorum) was proposed for fault tolerance but is debated, because clock drift and long GC pauses can violate safety. Interview signal: prefer a consensus store like etcd or ZooKeeper for correctness-critical locks, and use Redis locks with fencing tokens and short TTLs for best-effort coordination such as rate limits and cron leaders.</p>
        </div>
      )
    }
  ]
};
