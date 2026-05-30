import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Caching Patterns and Invalidation";
export const summary = "Caching intercepts slow disk queries in high-speed memory, but introduces immediate trade-offs around stale reads and complex invalidation schemes.";

const tableSseVsWebsocket = [
  {
    "pattern": "Cache-Aside (Lazy)",
    "pros": "Cache contains only active hot keys; simple to code; node crash is degraded, not fatal",
    "cons": "Cache miss penalty on first read; data can fall stale if not proactively deleted"
  },
  {
    "pattern": "Write-Through",
    "pros": "Zero cache staleness; highly consistent; ideal for read-heavy key sets",
    "cons": "Write latency increases (must write synchronously to both cache and database)"
  },
  {
    "pattern": "Write-Behind (Back)",
    "pros": "Ultra-low write latency; DB write batching offloads high transactional disk I/O",
    "cons": "Immediate risk of data loss if the in-memory cache nodes crash before syncing to disk"
  }
];

const tableEvictions = [
  {
    "policy": "LRU (Least Recently)",
    "evicts": "Evicts items that have not been read for the longest time",
    "use": "Standard general-purpose caching (Redis `allkeys-lru` default)"
  },
  {
    "policy": "LFU (Least Frequently)",
    "evicts": "Evicts items with the lowest access frequency counter",
    "use": "Ideal for static assets that must maintain permanent popularity"
  },
  {
    "policy": "TTL (Time To Live)",
    "evicts": "Evicts keys immediately upon expiration of absolute epoch duration",
    "use": "Ephemerals, shopping carts, session tokens, or OTP entries"
  }
];

const tableUsage = [
  {
    "strategy": "TTL-Based",
    "how": "Attach absolute expiration time window to cache keys",
    "best": "General session data"
  },
  {
    "strategy": "Event-Driven",
    "how": "Listen to CDC db change event → publish invalidate command to Redis",
    "best": "Strong consistency"
  },
  {
    "strategy": "Key Versioning",
    "how": "Append static version strings to route keys: `user:100:v2`",
    "best": "Safe zero-lock rollouts"
  }
];

export const content: ConceptContent = {
  slug: "12-caching-patterns-and-invalidation",
  title,
  summary,
  order: 12,
  sections: [
    {
      type: "section-1",
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">High-speed in-memory caches (Redis, Memcached) deployed to intercept slow database read patterns before they hit durable disk storage.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Minimizing read query latencies, boosting system throughput, and offloading transactional load from databases.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">User session storage, precomputed feeds, heavy analytics, and API gateway rate limiters.</p>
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
              <p className="text-xs font-bold mt-1">🔋 The Transient Cache Rule</p>
              <p className="text-xs mt-1">Caches are NOT the source of truth. They must remain ephemeral and safely rebuildable from the database at any moment.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🎯 Lazy Cache-Aside</p>
              <p className="text-xs mt-1">Check the cache first. On miss, query the database, populate the cache, and return. Delete keys on write to prevent stale states.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔀 Decoupled Write-Back</p>
              <p className="text-xs mt-1">Acknowledge writes instantly in-memory, queueing changes asynchronously to flush to PostgreSQL in background micro-batches.</p>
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
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Read-to-write ratios are massive (e.g. 99:1), database disk I/O bottlenecks, or sub-millisecond latencies are strict SLAs.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Database CPU exhaustion, slow point-lookup sequential scans, expensive duplicate calculations, and high cloud database hosting costs.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Sub-millisecond query response speeds, scalable read concurrency, and backend resource preservation.</p>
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
          <p className="text-sm">In production systems, caching is established at every layer of the request journey to maximize system response speeds:</p>
          <AsciiDiagram diagram={diagram1} />
          
          <h3>Core Caching Patterns Code Layout</h3>
          <p className="text-sm">Standard lazy-load Cache-Aside query and update paths executed in code:</p>
          <CodeBlock language="text" code={"Read:\n  data = cache.get(key)\n  if data is None:\n      data = db.query(key)\n      cache.set(key, data, ttl=300)\n  return data\n\nWrite:\n  db.update(key, data)\n  cache.delete(key)  // Invalidate immediately to prevent stales"} />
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
            <li><strong>Lazy vs Aggressive Loading</strong>: Cache-Aside loads on demand; Write-Through preempts misses at the cost of write speeds.</li>
            <li><strong>Caching Pattern Matrix</strong>: Evaluating read and write paths:</li>
          </ul>
          <ContentTable headers={["Pattern", "Pros", "Cons"]} rows={tableSseVsWebsocket} />
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Eviction Policies</strong>: When memory hits limits, caches must select which keys to drop to prevent crash:</li>
          </ul>
          <ContentTable headers={["Policy", "Evicts", "Primary Use Case"]} rows={tableEvictions} />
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
            <span className="text-sm font-bold text-accent">🐂 The Cache Stampede (Thundering Herd)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A hot key (e.g. <code>homepage_feed</code>) expires. Hundreds of concurrent client threads all miss the cache at the exact same millisecond, crushing the primary database with duplicate queries.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Implement distributed locks (Mutex) around cache misses, or use <strong>Probabilistic Early Expiry (XFetch)</strong> to recompute values asynchronously before they decay.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🕳️ Cache Penetration (Malicious UUID Misses)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Clients query non-existent keys (e.g. random UUIDs). The cache misses continuously, letting queries flow straight through to exhaust database capacity.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Deploy a **Bloom Filter** at the gateway to filter keys that definitely do not exist, or cache null values temporarily (`TTL = 30s`).</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">❄️ Cache Avalanche (Staggered TTLs)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Multiple cache keys are generated at the exact same moment (e.g. system boot). They all expire simultaneously, producing an immediate database query spike.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Inject randomized **jitter** to TTL allocations (e.g. `TTL = base_duration + random(0, 30s)`).</p>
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
          <ContentTable headers={["Invalidation Strategy", "Action Path", "Best Case Use"]} rows={tableUsage} />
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
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Caching When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>Your system design workload has highly unequal distribution (e.g., Pareto Zipfian 80/20 read hotspots).</li>
              <li>You are designing heavy read platforms like social feeds, user profiles, or product inventories.</li>
              <li>You face high point-lookup speeds that must return in sub-5 milliseconds.</li>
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
            <li><strong>Bloom Filter</strong>: Space-efficient checks for non-existent cache keys.</li>
            <li><strong>CDN & Edge Delivery</strong>: Caching static resources at the geographical network boundary.</li>
            <li><strong>Redis Patterns</strong>: Specific in-memory data configurations and storage features.</li>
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
          <h3>The XFetch Probabilistic Cache Expiration Algorithm</h3>
          <p className="text-sm">To eliminate the Cache Stampede entirely without blocking thread pools, high-scale systems deploy **XFetch**. Instead of waiting for a key to expire to trigger recomputation, readers evaluate a probabilistic test during normal gets:</p>
          <CodeBlock language="python" code={"# Probabilistic early compute check\nimport random, math\n\ndef should_recompute(remaining_ttl, compute_time, beta=1.0):\n    # beta > 1.0 makes early recomputation more aggressive\n    return (remaining_ttl - (compute_time * beta * math.log(random.random()))) < 0"} />
          <p className="text-sm">If the test evaluates to `True`, the reader returns the current cached value immediately, but asynchronously kicks off a background thread to refresh the cache key from the database.</p>
          
          <h3>Cache Consistency Race Conditions</h3>
          <p className="text-sm">Under high concurrency, the Cache-Aside pattern (write: update DB, delete cache) has a rare but catastrophic race condition:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>Cache is empty. Client A queries key $K$; misses; queries DB and gets value $V1$.</li>
            <li>Client B updates key $K$ in DB to $V2$; deletes cache key (currently empty anyway).</li>
            <li>Client A (delayed by CPU scheduling) writes stale value $V1$ back into the cache.</li>
            <li>The cache now stores stale value $V1$ indefinitely until the next TTL or write.</li>
          </ol>
          <p className="text-sm"><strong>Mitigation:</strong> Enforce short TTL values as a safety net, or use transactional locking layers (e.g., MySQL locks or Redis locks) during cache recomputation.</p>

          <h3>Multi-Layer Cache Stack</h3>
          <p className="text-sm">Caching is not only &quot;Redis in front of Postgres.&quot; Production systems stack layers — each with different TTL, invalidation cost, and hit ratio:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li><strong>Client / browser cache</strong>: HTTP Cache-Control headers for static assets and idempotent GET responses — zero server load on repeat visits.</li>
            <li><strong>CDN edge</strong>: Geo-distributed cache for images, video segments, and public API GETs with short TTL — see CDN &amp; Edge Delivery.</li>
            <li><strong>In-process (local) cache</strong>: Caffeine/Guava map inside each app pod — microsecond reads for config and hot keys; invalidated via pub/sub on change.</li>
            <li><strong>Distributed cache (Redis/Memcached)</strong>: Shared across pods; survives pod restarts; handles hot keys with replication or key splitting.</li>
            <li><strong>Database buffer pool</strong>: OS/page cache and InnoDB buffer — last line before disk; not a substitute for application-level design.</li>
          </ol>
          <p className="text-sm">Interview signal: walk the read path top-down — &quot;CDN miss → Redis miss → read replica → primary&quot; — and state where each layer adds value vs complexity.</p>

          <h3>Hot Key Mitigation</h3>
          <p className="text-sm">A viral post or celebrity profile concentrates reads on one cache key. A single Redis node serving that key becomes a bottleneck. Mitigations: replicate the hot key across Redis nodes with random read selection, local in-process caching on app servers for ultra-hot keys, or pre-warm CDN/edge caches before traffic spikes.</p>
        </div>
      )
    }
  ]
};
