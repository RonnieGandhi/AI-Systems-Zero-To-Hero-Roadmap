import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "In-Memory Cache (LRU/LFU)";
export const summary = "Design a thread-safe in-memory cache with configurable eviction strategies (LRU, LFU), dynamic dynamic TTL expiration, and comprehensive telemetry metrics tracking.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "Strategy Pattern, Generics, Concurrent Read-Write Locks, Eviction Mechanics";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.LongAdder;
import java.util.concurrent.locks.*;

interface EvictionStrategy<K> {
    void onAccess(K key);
    void onPut(K key);
    void onRemove(K key);
    K evict();
}

class LRUEvictionStrategy<K> implements EvictionStrategy<K> {
    private final LinkedHashSet<K> order = new LinkedHashSet<>();

    @Override
    public void onAccess(K key) {
        order.remove(key);
        order.add(key);
    }

    @Override
    public void onPut(K key) {
        order.add(key);
    }

    @Override
    public void onRemove(K key) {
        order.remove(key);
    }

    @Override
    public K evict() {
        if (order.isEmpty()) return null;
        K oldest = order.iterator().next();
        order.remove(oldest);
        return oldest;
    }
}

class LFUEvictionStrategy<K> implements EvictionStrategy<K> {
    private final Map<K, Integer> counts = new HashMap<>();
    private final Map<K, Long> timestamps = new HashMap<>();

    @Override
    public void onAccess(K key) {
        counts.put(key, counts.getOrDefault(key, 0) + 1);
        timestamps.put(key, System.nanoTime());
    }

    @Override
    public void onPut(K key) {
        counts.putIfAbsent(key, 1);
        timestamps.put(key, System.nanoTime());
    }

    @Override
    public void onRemove(K key) {
        counts.remove(key);
        timestamps.remove(key);
    }

    @Override
    public K evict() {
        if (counts.isEmpty()) return null;
        K lfuKey = null;
        int minCount = Integer.MAX_VALUE;
        long minTime = Long.MAX_VALUE;

        for (Map.Entry<K, Integer> entry : counts.entrySet()) {
            K key = entry.getKey();
            int count = entry.getValue();
            long time = timestamps.get(key);
            if (count < minCount || (count == minCount && time < minTime)) {
                minCount = count;
                minTime = time;
                lfuKey = key;
            }
        }
        if (lfuKey != null) {
            counts.remove(lfuKey);
            timestamps.remove(lfuKey);
        }
        return lfuKey;
    }
}

class CacheEntry<V> {
    private final V value;
    private final long expiryTime;

    public CacheEntry(V value, long ttlMs) {
        this.value = value;
        this.expiryTime = ttlMs > 0 ? System.currentTimeMillis() + ttlMs : Long.MAX_VALUE;
    }

    public V getValue() { return value; }
    public boolean isExpired() { return System.currentTimeMillis() > expiryTime; }
}

class CacheStats {
    private final LongAdder hits = new LongAdder();
    private final LongAdder misses = new LongAdder();
    private final LongAdder evictions = new LongAdder();

    public void recordHit() { hits.increment(); }
    public void recordMiss() { misses.increment(); }
    public void recordEviction() { evictions.increment(); }

    public long getHits() { return hits.sum(); }
    public long getMisses() { return misses.sum(); }
    public long getEvictions() { return evictions.sum(); }
}

class InMemoryCache<K, V> {
    private final int capacity;
    private final Map<K, CacheEntry<V>> store = new HashMap<>();
    private final EvictionStrategy<K> evictionStrategy;
    private final CacheStats stats = new CacheStats();
    private final ReentrantReadWriteLock rwLock = new ReentrantReadWriteLock();

    public InMemoryCache(int capacity, EvictionStrategy<K> strategy) {
        this.capacity = capacity;
        this.evictionStrategy = strategy;
    }

    public V get(K key) {
        rwLock.writeLock().lock();
        try {
            CacheEntry<V> entry = store.get(key);
            if (entry == null) {
                stats.recordMiss();
                return null;
            }
            if (entry.isExpired()) {
                store.remove(key);
                evictionStrategy.onRemove(key);
                stats.recordMiss();
                return null;
            }
            evictionStrategy.onAccess(key);
            stats.recordHit();
            return entry.getValue();
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    public void put(K key, V value, long ttlMs) {
        rwLock.writeLock().lock();
        try {
            if (store.containsKey(key)) {
                store.put(key, new CacheEntry<>(value, ttlMs));
                evictionStrategy.onAccess(key);
            } else {
                if (store.size() >= capacity) {
                    K evictedKey = evictionStrategy.evict();
                    if (evictedKey != null) {
                        store.remove(evictedKey);
                        stats.recordEviction();
                    }
                }
                store.put(key, new CacheEntry<>(value, ttlMs));
                evictionStrategy.onPut(key);
            }
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    public CacheStats getStats() { return stats; }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== In-Memory Cache (LRU Strategy) ===");
        InMemoryCache<String, String> lruCache = new InMemoryCache<>(2, new LRUEvictionStrategy<>());
        lruCache.put("A", "Apple", 0);
        lruCache.put("B", "Banana", 0);
        lruCache.get("A");
        lruCache.put("C", "Cherry", 0); // Evicts B

        System.out.println("Hits: " + lruCache.getStats().getHits());
        System.out.println("Misses: " + lruCache.getStats().getMisses());
        System.out.println("Evictions: " + lruCache.getStats().getEvictions());
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export interface EvictionStrategy<K> {
  onAccess(key: K): void;
  onPut(key: K): void;
  onRemove(key: K): void;
  evict(): K | null;
}

export class LRUEvictionStrategy<K> implements EvictionStrategy<K> {
  private order = new Set<K>();

  public onAccess(key: K): void {
    this.order.delete(key);
    this.order.add(key);
  }

  public onPut(key: K): void {
    this.order.add(key);
  }

  public onRemove(key: K): void {
    this.order.delete(key);
  }

  public evict(): K | null {
    if (this.order.size === 0) return null;
    const oldest = this.order.values().next().value;
    if (oldest !== undefined) {
      this.order.delete(oldest);
      return oldest;
    }
    return null;
  }
}

export class LFUEvictionStrategy<K> implements EvictionStrategy<K> {
  private counts = new Map<K, number>();
  private timestamps = new Map<K, number>();

  public onAccess(key: K): void {
    this.counts.set(key, (this.counts.get(key) || 0) + 1);
    this.timestamps.set(key, Date.now());
  }

  public onPut(key: K): void {
    if (!this.counts.has(key)) {
      this.counts.set(key, 1);
    }
    this.timestamps.set(key, Date.now());
  }

  public onRemove(key: K): void {
    this.counts.delete(key);
    this.timestamps.delete(key);
  }

  public evict(): K | null {
    if (this.counts.size === 0) return null;
    let lfuKey: K | null = null;
    let minCount = Infinity;
    let minTime = Infinity;

    for (const [key, count] of this.counts.entries()) {
      const time = this.timestamps.get(key) || 0;
      if (count < minCount || (count === minCount && time < minTime)) {
        minCount = count;
        minTime = time;
        lfuKey = key;
      }
    }

    if (lfuKey !== null) {
      this.counts.delete(lfuKey);
      this.timestamps.delete(lfuKey);
    }
    return lfuKey;
  }
}

export class CacheEntry<V> {
  public readonly expiryTime: number;
  constructor(public readonly value: V, ttlMs: number) {
    this.expiryTime = ttlMs > 0 ? Date.now() + ttlMs : Infinity;
  }
  public isExpired(): boolean { return Date.now() > this.expiryTime; }
}

export class CacheStats {
  public hits = 0;
  public misses = 0;
  public evictions = 0;
}

export class InMemoryCache<K, V> {
  private store = new Map<K, CacheEntry<V>>();
  private stats = new CacheStats();

  constructor(
    private readonly capacity: number,
    private readonly evictionStrategy: EvictionStrategy<K>
  ) {}

  public get(key: K): V | null {
    const entry = this.store.get(key);
    if (!entry) {
      this.stats.misses++;
      return null;
    }
    if (entry.isExpired()) {
      this.store.delete(key);
      this.evictionStrategy.onRemove(key);
      this.stats.misses++;
      return null;
    }
    this.evictionStrategy.onAccess(key);
    this.stats.hits++;
    return entry.value;
  }

  public put(key: K, value: V, ttlMs: number): void {
    if (this.store.has(key)) {
      this.store.set(key, new CacheEntry(value, ttlMs));
      this.evictionStrategy.onAccess(key);
    } else {
      if (this.store.size >= this.capacity) {
        const evictedKey = this.evictionStrategy.evict();
        if (evictedKey !== null) {
          this.store.delete(evictedKey);
          this.stats.evictions++;
        }
      }
      this.store.set(key, new CacheEntry(value, ttlMs));
      this.evictionStrategy.onPut(key);
    }
  }

  public getStats(): CacheStats { return this.stats; }
}

export function runDriver(): void {
  console.log("=== TS LRU Cache ===");
  const cache = new InMemoryCache<string, string>(2, new LRUEvictionStrategy());
  cache.put("A", "Apple", 0);
  cache.put("B", "Banana", 0);
  cache.get("A");
  cache.put("C", "Cherry", 0);

  const stats = cache.getStats();
  console.log("Hits: " + stats.hits + ", Misses: " + stats.misses + ", Evictions: " + stats.evictions);
}


// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import time
from threading import Lock

class EvictionStrategy:
    def on_access(self, key): pass
    def on_put(self, key): pass
    def on_remove(self, key): pass
    def evict(self): pass

class LRUEvictionStrategy(EvictionStrategy):
    def __init__(self):
        self.order = []

    def on_access(self, key):
        if key in self.order:
            self.order.remove(key)
        self.order.append(key)

    def on_put(self, key):
        if key not in self.order:
            self.order.append(key)

    def on_remove(self, key):
        if key in self.order:
            self.order.remove(key)

    def evict(self):
        if not self.order:
            return None
        return self.order.pop(0)

class LFUEvictionStrategy(EvictionStrategy):
    def __init__(self):
        self.counts = {}
        self.timestamps = {}

    def on_access(self, key):
        self.counts[key] = self.counts.get(key, 0) + 1
        self.timestamps[key] = time.time_ns()

    def on_put(self, key):
        if key not in self.counts:
            self.counts[key] = 1
        self.timestamps[key] = time.time_ns()

    def on_remove(self, key):
        self.counts.pop(key, None)
        self.timestamps.pop(key, None)

    def evict(self):
        if not self.counts:
            return None
        lfu_key = None
        min_count = float('inf')
        min_time = float('inf')

        for key, count in self.counts.items():
            t = self.timestamps.get(key, 0)
            if count < min_count or (count == min_count and t < min_time):
                min_count = count
                min_time = t
                lfu_key = key

        if lfu_key is not None:
            self.counts.pop(lfu_key, None)
            self.timestamps.pop(lfu_key, None)
        return lfu_key

class CacheEntry:
    def __init__(self, value, ttl_ms: int):
        self.value = value
        self.expiry_time = time.time() + (ttl_ms / 1000.0) if ttl_ms > 0 else float('inf')

    def is_expired(self) -> bool:
        return time.time() > self.expiry_time

class CacheStats:
    def __init__(self):
        self.hits = 0
        self.misses = 0
        self.evictions = 0

class InMemoryCache:
    def __init__(self, capacity: int, strategy: EvictionStrategy):
        self.capacity = capacity
        self.store = {}
        self.eviction_strategy = strategy
        self.stats = CacheStats()
        self._lock = Lock()

    def get(self, key):
        with self._lock:
            entry = self.store.get(key)
            if not entry:
                self.stats.misses += 1
                return None
            if entry.is_expired():
                del self.store[key]
                self.eviction_strategy.on_remove(key)
                self.stats.misses += 1
                return None
            self.eviction_strategy.on_access(key)
            self.stats.hits += 1
            return entry.value

    def put(self, key, value, ttl_ms: int):
        with self._lock:
            if key in self.store:
                self.store[key] = CacheEntry(value, ttl_ms)
                self.eviction_strategy.on_access(key)
            else:
                if len(self.store) >= self.capacity:
                    evicted_key = self.eviction_strategy.evict()
                    if evicted_key is not None:
                        self.store.pop(evicted_key, None)
                        self.stats.evictions += 1
                self.store[key] = CacheEntry(value, ttl_ms)
                self.eviction_strategy.on_put(key)

    def get_stats(self) -> CacheStats:
        return self.stats
if __name__ == "__main__":
    print("=== In-Memory Cache (LRU Strategy) ===")
    lru_cache = InMemoryCache(2, LRUEvictionStrategy())
    lru_cache.put("A", "Apple", 0)
    lru_cache.put("B", "Banana", 0)
    lru_cache.get("A")
    lru_cache.put("C", "Cherry", 0) # Evicts B

    print(f"Hits: {lru_cache.get_stats().hits}")
    print(f"Misses: {lru_cache.get_stats().misses}")
    print(f"Evictions: {lru_cache.get_stats().evictions}")
`;

export const content: ProblemContent = {
  slug: "31-in-memory-cache-lru",
  quickCard: {
    kind: "lld",
    entities: [
      "InMemoryCache",
      "EvictionStrategy",
      "LRUEvictionStrategy",
      "LFUEvictionStrategy",
      "CacheEntry",
      "CacheStats",
    ],
    patterns: [
      { pattern: "Strategy", where: "`EvictionStrategy` hides LRU or LFU. The cache forwards `onAccess`, `onPut` and `onRemove`, then asks `evict()` for the victim." },
      { pattern: "Single Responsibility", where: "`CacheStats` counts hits, misses and evictions, `CacheEntry` owns its expiry, `InMemoryCache` only coordinates." },
    ],
    keyIdea: "Eviction is pure bookkeeping kept outside the store. LRU uses an insertion-ordered `LinkedHashSet` so the oldest key is O(1). LFU keeps counts plus timestamps and breaks ties by oldest access. TTL is checked lazily inside `get`.",
    hazard: "Threads corrupt the map and the strategy's ordering. `get` reorders recency and may purge an expired entry, so `get` and `put` both run under the `ReentrantReadWriteLock` write lock.",
    extensions: [
      "LFU in O(1): bucket keys by frequency instead of scanning for the minimum count.",
      "Add FIFO as one more `EvictionStrategy` with no change to `InMemoryCache`.",
      "Shard keys across several cache instances to cut lock contention under heavy traffic.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Why does get take the write lock instead of the read lock?",
        answer: "A hit calls evictionStrategy.onAccess, which in LRUEvictionStrategy removes and re-adds the key in a LinkedHashSet, so it changes shared state. An expired hit also calls store.remove. With a shared read lock, two readers could reorder the set at the same time and corrupt it. So InMemoryCache.get uses the write lock, and the read lock is never used. The cost is that all gets serialise, which is why striping or a sampled recency update is the next step under heavy load.",
        level: "senior",
      },
      {
        question: "How do you test TTL expiry deterministically?",
        answer: "CacheEntry calls System.currentTimeMillis directly, so a test would need real sleeps, which are slow and flaky. Inject a Clock or a LongSupplier into CacheEntry and InMemoryCache, and use a fake that a test advances by hand. Then put a key with ttlMs of 100, advance by 101, call get, and assert null, a recorded miss, and that the key is gone from the store. Also check that a ttlMs of zero never expires.",
        level: "senior",
      },
      {
        question: "Expired entries are only removed when read. What is the downside?",
        answer: "An entry nobody reads again stays in store and keeps taking a capacity slot. In put, when store.size is at capacity, the strategy evicts its own victim, which might be a live entry while an expired one sits elsewhere. The fix is a sweep at the start of put, or a background task that scans for expired entries under the write lock in small batches. The cost is extra lock time, so bound each sweep and keep an expiry ordered queue for a cheap scan.",
        level: "senior",
      },
      {
        question: "LFUEvictionStrategy.evict scans every key. How would you make it O(1)?",
        answer: "Replace the counts and timestamps maps with a map from key to a frequency, and a map from frequency to a LinkedHashSet of keys, plus a minFreq field. onAccess moves a key from bucket n to bucket n plus 1, and evict removes the first key in the minFreq bucket, which also breaks ties by oldest. The EvictionStrategy interface stays the same, so InMemoryCache does not change. The cost is more code and careful updating of minFreq after a removal.",
        level: "staff",
      },
      {
        question: "Add a loader so a miss fetches from a database. What races appear?",
        answer: "If get misses and the caller then loads and calls put, many threads that miss the same key all hit the database, which is a stampede. Add getOrLoad that records an in flight future per key in a ConcurrentHashMap, so one thread loads and the others wait on the same future. Do not hold the cache write lock during the load, or every other key is blocked. A failed load must remove the future, or the error is cached forever.",
        level: "staff",
      },
      {
        question: "Why is eviction a Strategy and not a subclass of the cache?",
        answer: "Eviction only needs four events from the cache, onAccess, onPut, onRemove and evict. Keeping that behind EvictionStrategy lets LRUEvictionStrategy and LFUEvictionStrategy be swapped in the constructor, and FIFO can be added with no edits to InMemoryCache. Subclassing the cache would repeat the TTL, locking and stats code in each variant. The catch is that the strategy holds its own key state, so the cache must call onRemove on every delete, or the strategy keeps keys the store no longer holds.",
        level: "senior",
      },
      {
        question: "The cache has to be shared by several application servers. What changes?",
        answer: "InMemoryCache is local to one process, so each server would have its own copy with its own hits and stale values. Either move to a shared store such as Redis, which has its own LRU and TTL, or keep local caches and add invalidation messages when a key changes. A common split is a small local cache in front of a shared one. The failure mode is stale reads between servers, so keep ttlMs short and accept that the local cache is only eventually consistent.",
        level: "staff",
      },
    ],
  },
  title: "In-Memory Cache (LRU/LFU)",
  order: 31,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & System Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Scope (In-Scope)</h3>
            <ul>
              <li><strong>Strategy-driven Eviction</strong>: Support multiple eviction mechanics (LRU and LFU) using the Strategy Pattern.</li>
              <li><strong>Dynamic TTL Expired Invalidation</strong>: Cleanly check and invalidate cache entries lazily upon query.</li>
              <li><strong>Multi-threaded Locks</strong>: Shield backing dictionaries with concurrent read-write synchronization locks.</li>
              <li><strong>Telemetry Tracking Stats</strong>: Aggregate hit, miss, and eviction totals per-cache instance.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Cluster Node Replica Sync</strong>: Bypasses state serialization across multiple servers.</li>
              <li><strong>No Swap Disk Spillage</strong>: Restricts operations memory capacity strictly to RAM storage heaps.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Class Diagram & Entity Relationships",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>The cache owns the key-value store, a stats counter, and a pluggable eviction strategy. The strategy is notified on every access, put, and remove so it can maintain its own ordering, and it alone decides which key to evict. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
In-Memory Cache (LRU/LFU)  ·  UML Class Diagram
========================================================================================================

                                ┌──────────────────────────────────────────────────┐
                                │               InMemoryCache<K, V>                │
                                ├──────────────────────────────────────────────────┤
                                │ - capacity: int                                  │
                                │ - store: Map<K, CacheEntry<V>>                   │
                                │ - evictionStrategy: EvictionStrategy<K>          │
                                │ - stats: CacheStats                              │
                                │ - rwLock: ReentrantReadWriteLock                 │
                                ├──────────────────────────────────────────────────┤
                                │ + get(key): V                                    │
                                │ + put(key, value, ttlMs): void  «evict if full»  │
                                │ + getStats(): CacheStats                         │
                                └─────────────────────────┬────────────────────────┘
                                                          │
                    ┌─────────────────────────────────────┼───────────────────────────────────────┐
                    │ evicts-via                          │ stores (values)                       │ records
                    ▼                                     ▼                                       ▼
  ┌───────────────────────────────────┐      ┌─────────────────────────┐      ┌───────────────────────────────────────┐
  │            «interface»            │      │      CacheEntry<V>      │      │              CacheStats               │
  │        EvictionStrategy<K>        │      ├─────────────────────────┤      ├───────────────────────────────────────┤
  ├───────────────────────────────────┤      │ - value: V              │      │ - hits, misses, evictions: LongAdder  │
  │ + onAccess(key): void             │      │ - expiryTime: long      │      ├───────────────────────────────────────┤
  │ + onPut(key): void                │      ├─────────────────────────┤      │ + recordHit/Miss/Eviction()           │
  │ + onRemove(key): void             │      │ + isExpired(): boolean  │      └───────────────────────────────────────┘
  │ + evict(): K  «AHA picks victim»  │      └─────────────────────────┘
  └──────────────△────────────────────┘
                 ┊
      implements ┊
                 ├──────────────────────────────────────────┐
                 ┊                                          ┊
  ┌──────────────┴─────────────┐        ┌───────────────────┴────────────────────┐
  │   LRUEvictionStrategy<K>   │        │         LFUEvictionStrategy<K>         │
  ├────────────────────────────┤        ├────────────────────────────────────────┤
  │ - order: LinkedHashSet<K>  │        │ - counts: Map<K, Integer>              │
  ├────────────────────────────┤        │ - timestamps: Map<K, Long>             │
  │ + evict(): K  «oldest»     │        ├────────────────────────────────────────┤
  └────────────────────────────┘        │ + evict(): K  «min count, oldest tie»  │
                                        └────────────────────────────────────────┘

  ·· cache forwards onAccess/onPut/onRemove to the strategy; strategy alone names the victim

  Legend:   ◆── owns    ──▶ uses/records    △── implements interface
`} />
          <ul>
            <li><strong>Pluggable eviction</strong>: <code>EvictionStrategy</code> hides whether recency (LRU) or frequency (LFU) drives eviction, chosen at construction.</li>
            <li><strong>Lazy TTL</strong>: each <code>CacheEntry</code> carries its own expiry, so staleness is resolved on read without a background sweeper.</li>
            <li><strong>Separated telemetry</strong>: <code>CacheStats</code> isolates hit, miss, and eviction counters from the coordination logic in <code>InMemoryCache</code>.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Design Patterns & SOLID Principles",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Strategy Pattern (Eviction Management)</strong>:
              Decoupling eviction rules inside concrete strategy instances makes it easy to plug in LFU, LRU, or FIFO structures at construction time.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>CacheStats</code> measures cache hit metadata, <code>CacheEntry</code> monitors lifespans, and <code>InMemoryCache</code> controls coordination.
            </li>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/dependencyinversion" className="content-internal-link">Dependency Inversion Principle (DIP)</Link> (Eviction Port)</strong>:
              <code>InMemoryCache</code> depends on the <code>EvictionStrategy</code> interface and receives a <code>LRUEvictionStrategy</code> or <code>LFUEvictionStrategy</code> through its constructor, so it never names a concrete policy.
            </li>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/iterator" className="content-internal-link">Iterator Pattern</Link> (Oldest Key Lookup)</strong>:
              <code>LRUEvictionStrategy.evict</code> calls <code>order.iterator().next()</code> on its insertion-ordered set to read the oldest key, so it never needs to know how the set stores that order. The Java and TypeScript blueprints do this, and the Python blueprint pops the front of a list instead.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: O(1) LRU and Tie-Broken LFU Eviction",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>The defining challenge of a cache is choosing a victim quickly. Both eviction policies here must keep get and put close to constant time, otherwise the cache becomes the bottleneck it was meant to remove.</p>
          <h3>LRU in Constant Time</h3>
          <p>Least-recently-used eviction needs the oldest key available instantly. The classic answer is a hash map paired with a doubly linked list, or equivalently an insertion-ordered set. On every access the key is removed and re-added so it moves to the most-recent end, and eviction simply takes the key at the oldest end. Both operations are O(1) because the map gives direct node access and relinking touches only neighbours.</p>
          <h3>LFU and the Tie-Breaker</h3>
          <p>Least-frequently-used eviction tracks an access count per key and evicts the smallest. The subtle part is ties: when several keys share the lowest count, the policy falls back to evicting the one accessed longest ago, so a second timestamp map breaks the tie. The reference implementation scans for the minimum, which is simple and interview-friendly. A production version would bucket keys by frequency to reach O(1).</p>
          <p>The aha moment is that eviction policy is pure bookkeeping kept entirely outside the store. The cache never inspects access patterns itself. It only forwards onAccess, onPut, and onRemove events and later asks the strategy to name a victim. That is what makes swapping LRU for LFU a one-line change.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Cache Get & Access Sequence</h3>
          <ol>
            <li>Caller requests key: <code>get(key)</code>.</li>
            <li>Validate existence in backing dictionary. Return null on miss.</li>
            <li>Validate TTL lifespan:
              <ol type="a">
                <li>If the entry has expired, purge it from the store, signal <code>onRemove</code> to the eviction strategy, and record a cache miss.</li>
              </ol>
            </li>
            <li>Otherwise, signal <code>onAccess</code> to register access timestamps or counts, record a cache hit, and return the item.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "concurrency-strategy",
      title: "Concurrency & Thread Safety Strategy",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>
            When multiple threads fetch, write, and evict keys simultaneously:
          </p>
          <ul>
            <li><strong>Concurrent Locks Safeguards</strong>: The Java guard is a <Link prefetch={false} href="/machine-coding/design-patterns/readwritelock" className="content-internal-link">Read-Write Lock</Link> (<code>ReentrantReadWriteLock</code>) around the store and the eviction strategy. Even <code>get</code> takes the write side, because a hit reorders the LRU list and an expired entry is purged on read, so a shared read lock would let two readers corrupt the eviction order.</li>
            <li><strong>Lazy TTL Expirations</strong>: Minimises locks holding duration by resolving item validity lazily during read execution.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Complete Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Clean reference designs demonstrating interchangeable LRU and LFU eviction caches in Java, TypeScript, and Python.</p>
          <CodeTabs
            java={javaCode}
            typescript={typescriptCode}
            python={pythonCode}
          />
        </div>
      ),
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>An in-memory cache is an infrastructure primitive built on swappable policies and concurrent access, so it shares its backbone with other infrastructure and strategy-driven designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/10-in-memory-kv-store" className="content-internal-link">In-Memory Key-Value Store</Link> is the un-evicted sibling that this cache extends with capacity and TTL.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/08-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link> is another concurrent infrastructure component with time-bound state.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/30-distributed-id-gen" className="content-internal-link">Distributed ID Generator</Link> is a companion infrastructure building block that also prizes lock-efficient throughput.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes the eviction policy swappable at construction.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> separates telemetry, entry lifespan, and coordination.</li>
          </ul>
        </div>
      ),
    },
  ],
};
