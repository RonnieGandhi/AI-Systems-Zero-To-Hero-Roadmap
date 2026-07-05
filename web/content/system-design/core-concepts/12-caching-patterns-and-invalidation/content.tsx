import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Caching Patterns and Invalidation";
export const summary = "A cache is a copy of hot data in fast memory; the hard part is invalidation — when and how to drop or refresh entries when the database changes.";

const tableCachingPatterns = [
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
          <p className="text-sm mb-3">Caching is the fastest lever in system design — and the easiest to get wrong. We add a cache when read QPS or latency demands it, then pick an invalidation strategy before drawing the Redis box.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">An in-memory layer (Redis, Memcached) that sits between your app and the database. Reads check the cache first and only hit disk on a miss.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Cut read latency from milliseconds to microseconds and keep the database from becoming the bottleneck on hot keys.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Sessions, precomputed feeds, rate limit counters, and any key that gets read far more often than it gets written.</p>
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
          <p className="text-sm text-muted mb-2">Start with one rule: the cache is a copy, not the source of truth. If Redis disappears, you rebuild from the database. Everything else follows from how reads and writes interact with that copy.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔋 Cache is ephemeral</p>
              <p className="text-xs mt-1">Never store data you cannot recreate. The database (or object store) owns durability; the cache owns speed.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🎯 Cache-aside (lazy load)</p>
              <p className="text-xs mt-1">Read: check cache, on miss load from DB and populate. Write: update DB, then delete the cache key so the next read gets fresh data.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔀 Write-behind</p>
              <p className="text-xs mt-1">Acknowledge the write in memory immediately and flush to the database in background batches. Fast writes, but you can lose recent data if the cache node crashes.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Saying "we'll cache everything" without an invalidation story is a common stumble. State cache-aside vs write-through, name your TTL, and explain what happens on a write. If they ask about thundering herd, mention singleflight or request coalescing.</p>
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
          <p className="text-sm mb-2">Caching is the first lever on read-heavy designs — but only if we have an invalidation story. Three lenses:</p>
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
          <p className="text-sm">Walk the cache stack top-down as interview steps. <strong>Step 1 — Browser/CDN:</strong> cache static and cacheable GETs at the edge. <strong>Step 2 — App check:</strong> read path hits Redis before the database. <strong>Step 3 — Miss path:</strong> load from DB, populate cache with TTL. <strong>Step 4 — Write path:</strong> update DB, then delete or update cache key — state cache-aside vs write-through. <strong>Step 5 — Stampede guard:</strong> mention singleflight or probabilistic early refresh for hot keys.</p>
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
          <p className="text-sm mb-2">Pattern choice determines staleness vs write latency — we walk the table row by row:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Lazy vs Aggressive Loading</strong>: Cache-Aside loads on demand; Write-Through preempts misses at the cost of write speeds.</li>
            <li>Read and write paths differ — cache-aside, write-through, and write-behind each trade staleness against write latency:</li>
          </ul>
          <ContentTable headers={["Pattern", "Pros", "Cons"]} rows={tableCachingPatterns} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-4">
            <li><strong>Eviction policies</strong> — when memory fills, the cache must drop keys:</li>
          </ul>
          <ContentTable headers={["Policy", "Evicts", "Primary Use Case"]} rows={tableEvictions} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">If they ask about thundering herd, say singleflight or XFetch — not "we'll add more Redis." Invalidation strategy matters as much as the cache box on the diagram.</p>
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
          <p className="text-sm mb-2">Cache-aside, write-through, and write-behind each optimize a different axis — we compare openly:</p>
          <p className="text-sm">Cache-aside minimizes wasted memory but allows brief staleness; write-through maximizes consistency at the cost of write latency; write-behind maximizes write throughput but risks loss on crash.</p>
        </div>
      )
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Thundering herd, cache penetration, and avalanche are the classic interview probes — we lead with mitigations:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐂 The Cache Stampede (Thundering Herd)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A hot key like <code>homepage_feed</code> expires and hundreds of threads miss at once, each querying the database for the same row.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Use a lock so only one thread rebuilds the key (singleflight), or probabilistic early refresh (XFetch) to recompute before expiry.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🕳️ Cache Penetration (Malicious UUID Misses)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Attackers request random keys that do not exist. Every request misses the cache and hits the database.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Bloom filter at the gateway to reject unknown keys, or cache null results with a short TTL (30s).</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">❄️ Cache Avalanche (Staggered TTLs)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Many keys get the same TTL at boot time and expire together, causing a synchronized DB spike.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Add random jitter to TTLs (e.g. base + random 0–30s) so expirations spread out.</p>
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
          <p className="text-sm mb-2">Invalidation strategy follows from how stale the product can tolerate — match strategy to use case:</p>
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
          <p className="text-sm mb-2">Add a cache when read QPS dominates and hot keys follow a Zipfian distribution:</p>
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
          <p className="text-sm mb-2">Caching connects to Bloom filters, CDN edge delivery, and Redis data structures:</p>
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

          <p className="text-sm mt-3">Do not cache everything — profile read paths first and cache only keys with high read frequency and tolerable staleness. Caching data that changes every request adds latency without benefit.</p>

          <h3>Hot Key Mitigation</h3>
          <p className="text-sm">A viral post or celebrity profile concentrates reads on one cache key. A single Redis node serving that key becomes a bottleneck. Mitigations: replicate the hot key across Redis nodes with random read selection, local in-process caching on app servers for ultra-hot keys, or pre-warm CDN/edge caches before traffic spikes.</p>
        </div>
      )
    }
  ]
};
