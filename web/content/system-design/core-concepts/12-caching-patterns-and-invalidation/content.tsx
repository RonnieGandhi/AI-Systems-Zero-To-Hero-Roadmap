import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Caching Patterns and Invalidation";
export const summary = "'There are only two hard things in Computer Science: cache invalidation and naming things.' — Phil Karlton";

const tableData_0 = [
  {
    "pros": "Cache only contains hot data",
    "cons": "Cache miss penalty on first read"
  },
  {
    "pros": "App has full control",
    "cons": "Stale reads possible between DB write and cache delete"
  },
  {
    "pros": "Cache failure = degraded performance, not failure",
    "cons": "Race conditions possible (read stale, write new → cache has stale)"
  }
];

const tableData_1 = [
  {
    "pros": "App code is simpler",
    "cons": "Cache layer must handle DB protocol"
  },
  {
    "pros": "Fewer race conditions",
    "cons": "Cache is a hard dependency (if it fails, system fails)"
  },
  {
    "pros": "Consistent read model",
    "cons": "Custom cache wrapper needed (Redis doesn't do this natively)"
  }
];

const tableData_2 = [
  {
    "pros": "Cache is always fresh",
    "cons": "Write latency = DB write latency (no benefit for writes)"
  },
  {
    "pros": "No staleness",
    "cons": "Writes that are never read still consumed cache memory"
  },
  {
    "pros": "Good for read-heavy workloads",
    "cons": "Wasted cache space for write-only data"
  }
];

const tableData_3 = [
  {
    "pros": "Lowest write latency",
    "cons": "Data loss window if cache crashes before flush"
  },
  {
    "pros": "DB write batching reduces DB load",
    "cons": "Complex to implement correctly"
  },
  {
    "pros": "Good for write-heavy workloads",
    "cons": "Cache crash recovery is tricky"
  }
];

const tableData_4 = [
  {
    "pros": "No cache miss spikes for hot keys",
    "cons": "Wasted prefetch if key is never accessed"
  },
  {
    "pros": "Smooth latency distribution",
    "cons": "More complex to implement"
  }
];

const tableData_5 = [
  {
    "strategy": "**TTL-based**",
    "how": "Set expiry time; key auto-deletes",
    "best_for": "Most use cases",
    "caution": "Stale data within TTL window"
  },
  {
    "strategy": "**Event-driven**",
    "how": "DB change → publish event → cache invalidates",
    "best_for": "Strong consistency needs",
    "caution": "Must guarantee event delivery"
  },
  {
    "strategy": "**Versioned keys**",
    "how": "Include version in cache key: \\`user:123:v3\\`",
    "best_for": "Bulk-safe refresh",
    "caution": "Requires version management"
  },
  {
    "strategy": "**Write-through**",
    "how": "Every DB write updates cache",
    "best_for": "Read-heavy, fresh data",
    "caution": "Write latency impact"
  },
  {
    "strategy": "**Cascade delete**",
    "how": "Delete pattern: \\`user:123:*\\` (Redis SCAN + DEL)",
    "best_for": "Entity-level invalidation",
    "caution": "Expensive for large key sets"
  }
];

const tableData_6 = [
  {
    "policy": "**LRU** (Least Recently Used)",
    "behavior": "Evict least recently accessed",
    "best_for": "General purpose (Redis default with allkeys-lru)"
  },
  {
    "policy": "**LFU** (Least Frequently Used)",
    "behavior": "Evict least frequently accessed",
    "best_for": "Some items are always popular"
  },
  {
    "policy": "**TTL** (Time to Live)",
    "behavior": "Evict when time expires",
    "best_for": "Session data, ephemeral content"
  },
  {
    "policy": "**FIFO** (First In First Out)",
    "behavior": "Evict oldest",
    "best_for": "Simple queue-based caches"
  },
  {
    "policy": "**Random**",
    "behavior": "Evict random key",
    "best_for": "Surprisingly good for some workloads"
  },
  {
    "policy": "**2Q** / **ARC**",
    "behavior": "Adaptive: combines LRU + LFU",
    "best_for": "Mixed workloads"
  }
];

const tableData_7 = [
  {
    "trap": "No invalidation strategy",
    "why_it_kills_you": "\"We'll use Redis\" — and then what?",
    "how_to_avoid": "Describe: \"Write path invalidates the cache key; reads rebuild lazily. TTL = 300s with randomized jitter.\""
  },
  {
    "trap": "Ignoring stampede",
    "why_it_kills_you": "Hot key expiry → DB meltdown",
    "how_to_avoid": "Mention stampede protection: locking or external refresh"
  },
  {
    "trap": "Cache as source of truth",
    "why_it_kills_you": "If Redis is your only copy of data, a crash is catastrophic",
    "how_to_avoid": "State: \"Redis is a cache; PostgreSQL is the source of truth. Rebuildable from scratch.\""
  },
  {
    "trap": "No cache sizing",
    "why_it_kills_you": "\"Unlimited cache\" → OOM kill",
    "how_to_avoid": "Estimate: \"Assuming 100M active users, 100KB per timeline → 10 TB. Not cacheable. Cache only top 1M users: 100 GB.\""
  },
  {
    "trap": "One TTL everywhere",
    "why_it_kills_you": "Different data has different freshness needs",
    "how_to_avoid": "Assign TTLs: session = 15min, product catalog = 1hr, static assets = 30 days"
  },
  {
    "trap": "No cold-start plan",
    "why_it_kills_you": "Cache empty after deploy → performance cliff",
    "how_to_avoid": "Pre-warm critical keys; serve stale while loading"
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
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>"There are only two hard things in Computer Science: cache invalidation and naming things." — Phil Karlton</p>
          <p>designing at scale requires analyzing caching at three levels: (1) Do you know where to place caches? (2) Do you know which pattern fits the workload? (3) Can you handle cache failures and inconsistency? A candidate who slaps Redis on everything without thinking about stampedes, hot keys, and invalidation strategy is dangerously naive.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <AsciiDiagram diagram={diagram1} />
          <p>Each layer has different latency, cost, and consistency characteristics.</p>
          <h3>Caching Patterns</h3>
          <h3>1. Cache-Aside (Lazy Loading)</h3>
          <p>Most common. Application controls the cache entirely.</p>
          <CodeBlock language="text" code={"Read:\n  data = cache.get(key)\n  if data is None:\n      data = db.query(key)\n      cache.set(key, data, ttl=300)\n  return data\n\nWrite:\n  db.update(key, data)\n  cache.delete(key)  // invalidate, don't update"} />
          <ContentTable headers={["Pros","Cons"]} rows={tableData_0} />
          <p><strong>Staleness window</strong>: Between \<code>db.update()\</code> and \<code>cache.delete()\</code>, another reader could read the old data and put it in the cache. Mitigation: delete first, then write. Or use a short TTL as safety net.</p>
          <h3>2. Read-Through</h3>
          <p>Cache sits between app and DB. App only talks to cache.</p>
          <CodeBlock language="text" code={"Read:\n  data = cache.get(key)  // cache fetches from DB on miss automatically\n\nWrite:\n  cache.set(key, data)   // cache writes through to DB"} />
          <ContentTable headers={["Pros","Cons"]} rows={tableData_1} />
          <h3>3. Write-Through</h3>
          <CodeBlock language="text" code={"Write:\n  cache.set(key, data)  // writes to cache AND DB synchronously\n\nRead:\n  data = cache.get(key)  // always fresh (assuming no other writers bypass cache)"} />
          <ContentTable headers={["Pros","Cons"]} rows={tableData_2} />
          <h3>4. Write-Behind (Write-Back)</h3>
          <CodeBlock language="text" code={"Write:\n  cache.set(key, data)     // acknowledge immediately\n  // async: flush to DB in batch"} />
          <ContentTable headers={["Pros","Cons"]} rows={tableData_3} />
          <h3>5. Refresh-Ahead</h3>
          <p>Cache predicts which keys will be accessed soon and refreshes them before TTL expires.</p>
          <CodeBlock language="text" code={"When key accessed with remaining TTL < threshold:\n  // async: fetch fresh value from DB and update cache\n  // return current (potentially slightly stale) value"} />
          <ContentTable headers={["Pros","Cons"]} rows={tableData_4} />
          <h3>Invalidation Strategies</h3>
          <ContentTable headers={["Strategy","How","Best For","Caution"]} rows={tableData_5} />
          <h3>Cache Failure Modes — Critical for high-scale production</h3>
          <h3>1. Cache Stampede (Thundering Herd)</h3>
          <p><strong>What</strong>: A hot key expires. Hundreds of concurrent requests all miss the cache and hit the DB simultaneously {"\u2192"} DB overload.</p>
          <p><strong>Solutions</strong>:</p>
          <ul>
  <li><strong>Probabilistic early recomputation</strong>: When key is near expiry (TTL × 0.8), probabilistically recompute in background</li>
  <li><strong>Locking (single compute)</strong>: First request acquires a distributed lock; computes; sets cache; others wait</li>
  <li><strong>External refresh</strong>: A cron job refreshes hot keys before they expire</li>
  <li><strong>Stale-while-revalidate</strong>: Serve stale cache value while async refreshing</li>
</ul>
          <h3>2. Hot Key Overload</h3>
          <p><strong>What</strong>: A single cache key gets 100K QPS (celebrity's timeline, trending item price). The Redis server hosting that key becomes a bottleneck even though other keys are fine.</p>
          <p><strong>Solutions</strong>:</p>
          <ul>
  <li><strong>Local caching</strong> (in-app memory): Cache hot key values in application process memory; accept slight staleness</li>
  <li><strong>Key replication</strong>: Store the same value under multiple keys: \<code>item:123:0\</code>, \<code>item:123:1\</code>, ..., \<code>item:123:9\</code>; clients pick randomly</li>
  <li><strong>Rate limiting</strong>: Cap reads to the hot key at the cache layer</li>
  <li><strong>Batching</strong>: Coalesce multiple reads for the same key into a single fetch</li>
</ul>
          <h3>3. Cache Penetration</h3>
          <p><strong>What</strong>: Requests for keys that don't exist in DB either. Cache never helps (always miss {"\u2192"} always hit DB). Malicious: attacker queries random UUIDs to overwhelm DB.</p>
          <p><strong>Solutions</strong>:</p>
          <ul>
  <li><strong>Bloom filter</strong>: Pre-filter keys that definitely don't exist (see Bloom Filter concept)</li>
  <li><strong>Cache nulls</strong> (with short TTL): Store \<code>key {"\u2192"} null\</code> in cache for a few seconds</li>
  <li><strong>Rate limit by IP/key pattern</strong>: Detect non-existent key patterns</li>
</ul>
          <h3>4. Cache Avalanche</h3>
          <p><strong>What</strong>: Many keys expire at the same time {"\u2192"} simultaneous massive cache misses.</p>
          <p><strong>Solutions</strong>:</p>
          <ul>
  <li><strong>Randomize TTL</strong>: \<code>TTL = base_TTL + random(0, base_TTL * 0.3)\</code></li>
  <li><strong>Staggered warmup</strong>: Pre-warm cache with different schedules</li>
</ul>
          <h3>Cache Eviction Policies</h3>
          <ContentTable headers={["Policy","Behavior","Best For"]} rows={tableData_6} />
        </div>
      ),
    },
    {
      type: "section-3",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_7} />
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
  <li><strong>URL Shortener</strong> (Problem 1): Cache-aside for URL lookups; high read:write ratio</li>
  <li><strong>News Feed</strong> (Problem 6): Precomputed timeline in Redis; celeb key replication</li>
  <li><strong>Rate Limiter</strong> (Problem 2): Redis sorted sets for sliding window counters; TTL-critical</li>
  <li><strong>CDN</strong> (Problem 18): This IS a caching concept applied to edge delivery</li>
  <li><strong>Chat</strong> (Problem 7): Redis for online status + recent messages cache</li>
  <li><strong>Typeahead</strong> (Problem 12): Precomputed top-K suggestions cached in Redis</li>
  <li><strong>Video Streaming</strong> (Problem 17): CDN edge cache + adaptive bitrate chunk caching</li>
  <li><strong>Payment</strong> (Problem 16): Redis for idempotency keys (short TTL)</li>
  <li><strong>Search Engine</strong> (Problem 11): Cached query results for popular search terms</li>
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
  <li>Cache hierarchy: browser {"\u2192"} CDN {"\u2192"} app (Redis) {"\u2192"} DB buffer pool {"\u2192"} object store</li>
  <li>Patterns: cache-aside (most common), read-through, write-through, write-behind, refresh-ahead</li>
  <li>Invalidation: TTL (simple), event-driven (fresh), versioned keys (bulk-safe)</li>
  <li>Failure modes: stampede (lock/early-refresh), hot key (local cache/replicate), penetration (bloom/null-cache), avalanche (randomize TTL)</li>
  <li>Eviction: LRU (general), LFU (stable popularity), TTL (ephemeral)</li>
  <li>Golden rules: cache is NOT source of truth; always have a rebuild path; randomize TTLs</li>
</ul>
        </div>
      ),
    },
  ],
};
