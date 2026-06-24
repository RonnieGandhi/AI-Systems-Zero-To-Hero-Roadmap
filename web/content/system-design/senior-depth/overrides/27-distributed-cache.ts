import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "27-distributed-cache",
  targetLevel: "senior",
  sheetGuidance: {
    arch25:
      "Infrastructure bread-and-butter — nail consistent hashing with virtual nodes, eviction policies (LRU vs LFU), cache stampede mitigation, and write strategies (through/behind/around).",
    arch50: "Add hot key detection, cluster rebalancing during node add/remove, and TTL vs explicit invalidation trade-offs.",
    arch75: "Staff: discuss cache coherence across multi-DC, near-cache vs remote cache hierarchy, and when NOT to cache (financial ledgers).",
  },
  preamble: {
    prompt:
      "Design a distributed in-memory cache system (like Redis Cluster or Memcached) that supports get/set/delete with TTL, horizontal scaling across nodes, and high availability. Clients should see a single logical cache with automatic key distribution.",
    clarifyingQuestions: [
      {
        question: "What's the data size per key and total working set?",
        why: "100-byte session keys vs 1 MB objects drives memory planning and eviction pressure.",
      },
      {
        question: "Read:write ratio and consistency requirements?",
        why: "1000:1 reads favor aggressive caching; write-heavy needs write-through or invalidation strategy.",
      },
      {
        question: "Can we lose cached data on node failure?",
        why: "Cache-aside tolerates loss (rebuild from DB). Session store requires replication.",
      },
      {
        question: "Do clients connect directly or through a proxy?",
        why: "Smart client (Redis cluster protocol) vs proxy (Twemproxy) affects failover complexity.",
      },
    ],
    inScope: [
      "Consistent hashing with virtual nodes",
      "LRU and LFU eviction policies",
      "Cache stampede prevention",
      "Write-through, write-behind, write-around",
      "Hot key mitigation",
      "Node add/remove with minimal key movement",
    ],
    outOfScope: [
      "Persistent storage / AOF/RDB durability internals",
      "Full Redis command set (streams, pub/sub)",
      "Building a new consensus protocol for cache metadata",
    ],
    assumptions: [
      "10 TB total working set, 1M keys, avg 10 KB/value",
      "100K read QPS, 10K write QPS peak",
      "Cache-aside pattern from application layer",
      "Eventual consistency acceptable (TTL-based freshness)",
    ],
  },
  probes: [
    {
      question: "Why consistent hashing with virtual nodes instead of simple modulo?",
      answer:
        "Modulo hash(key) % N breaks when N changes — nearly all keys remap, causing cache stampede on DB. Consistent hashing maps keys and nodes to a ring (0 to 2^32); key goes to first node clockwise. Adding/removing a node only remaps ~1/N keys. Virtual nodes (vnodes): each physical node owns 100-200 points on the ring — smooths load distribution (without vnodes, uneven key density causes hot nodes). Jump consistent hash is an alternative with O(1) memory and minimal remapping. Typical: 150 vnodes per physical node for even distribution within 5% variance.",
      level: "senior",
    },
    {
      question: "LRU vs LFU — when do you pick each?",
      answer:
        "LRU: evict least recently accessed. Good for temporal locality (session data, recently viewed pages). O(1) with doubly-linked list + hash map. Problem: one-time scan of large dataset pollutes cache (cache pollution). LFU: evict least frequently used. Better for skewed access (hot keys stay, cold one-hit wonders evicted quickly). W-TinyLFU (Redis 4.0+) combines both: admission filter (TinyLFU) + LRU eviction segment. Pick LRU for general-purpose; LFU/W-TinyLFU when access pattern is power-law (20% keys serve 80% reads). Monitor eviction rate — if > 100/sec sustained, working set exceeds cache size.",
      level: "senior",
    },
    {
      question: "How do you prevent cache stampede on hot key expiry?",
      answer:
        "Thundering herd: popular key expires → 10K concurrent requests miss cache → all hit DB simultaneously. Mitigations: (1) Probabilistic early expiration (XFetch): refresh key in background when TTL < random threshold before actual expiry. (2) Locking: first miss acquires distributed lock (SETNX), others wait or serve stale; only one rebuilds. (3) Singleflight/request coalescing: dedupe in-flight rebuilds for same key within process. (4) Never expire hot keys — refresh TTL on every read (sliding expiration). (5) Local L1 cache in front of distributed cache — absorbs 80% of hot key reads without network hop. Combine L1 + lock for viral keys.",
      level: "senior",
    },
    {
      question: "Compare write-through, write-behind, and write-around.",
      answer:
        "Write-through: update cache AND DB synchronously on every write. Strongest consistency, highest write latency (2 hops). Use when reads must see latest write immediately. Write-behind (write-back): update cache immediately, async flush to DB (queue/batch). Lowest write latency, risk of data loss on cache node crash before flush. Use for write-heavy, loss-tolerant (metrics, counters). Write-around: write directly to DB, skip cache — cache populated on next read (cache-aside). Avoids cache pollution from write-once-read-never data. Most production systems use write-around (cache-aside) for general data + write-through for session/critical state.",
      level: "senior",
    },
    {
      question: "A single key gets 500K reads/sec — how do you handle it?",
      answer:
        "Hot key problem: one key maps to one shard → single node bottleneck. Mitigations: (1) Local in-process cache (Caffeine/Guava) with short TTL — 90% absorbed locally. (2) Key replication: store hot key copies on multiple nodes; client reads from random replica (Redis uses this internally for hot keys). (3) Read-only replicas per shard. (4) Split hot key into sub-keys (counter sharding): key:views → key:views:0..N, aggregate on read. (5) CDN/edge for static hot content. Detection: per-key QPS metrics, auto-promote to L1 when threshold exceeded (e.g., > 10K QPS).",
      level: "staff",
    },
    {
      question: "What happens when you add a node to the cluster?",
      answer:
        "New node joins with empty cache. Consistent hash remaps ~1/N keys to new node — those keys miss until populated (cache-aside: DB backfill on miss). During transition: use bounded-load consistent hashing to prevent overloading new node. Gradual warmup: new node pre-fetches top keys from DB before taking traffic. Client-side: update ring metadata via gossip (Redis Cluster) or config service. Monitor miss rate spike — expect temporary 5-10% increase during rebalance. Never add node during peak without pre-warming.",
      level: "staff",
    },
    {
      question: "When should you NOT use a distributed cache?",
      answer:
        "Strong consistency required (financial balances, inventory counts) — cache adds staleness window. Data larger than memory with no locality — cache hit ratio < 50% wastes RAM. Write-heavy with no read benefit. Small scale (< 1K QPS) — PostgreSQL with connection pooling is simpler. Multi-DC active-active with frequent invalidation — coherence cost exceeds benefit. Rule: cache when read:write > 10:1, data fits working set, stale reads acceptable within TTL.",
      level: "staff",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — Single Redis instance, cache-aside",
      description:
        "Application checks Redis, on miss reads DB and populates cache. Simple TTL eviction (allkeys-lru). Single point of failure acceptable for non-critical data.",
      components: ["Redis standalone", "Cache-aside client library", "LRU eviction", "TTL per key"],
      trigger: "Memory exceeds single node (256 GB); need horizontal scaling",
    },
    {
      phase: "Phase 2 — Sharded cluster with consistent hashing",
      description:
        "Redis Cluster or custom sharding with 150 vnodes/node. Client-side routing. Replication per shard (1 primary + 2 replicas). Hot key detection + L1 local cache.",
      components: ["Redis Cluster", "Consistent hashing", "Shard replication", "L1 local cache", "Hot key alerts"],
      trigger: "Hot keys saturate single shards; need proactive stampede prevention",
    },
    {
      phase: "Phase 3 — Multi-tier cache hierarchy",
      description:
        "L1 (in-process, 1ms) → L2 (regional Redis, 1ms network) → L3 (cross-region, 50ms). Probabilistic early refresh. Write-behind for counters. Auto-scaling cache nodes based on memory pressure.",
      components: ["L1 Caffeine", "L2 Redis Cluster", "L3 cross-region replica", "XFetch refresh", "Auto-scaling"],
      trigger: "Multi-region latency > 5ms p99 for cache hits; cross-region DB reads unacceptable",
    },
  ],
  operational: {
    slos: [
      { metric: "Cache hit ratio", target: "> 95%", rationale: "Below 90% means DB becomes bottleneck" },
      { metric: "Get p99 latency", target: "< 2ms", rationale: "Cache exists to be faster than DB (10-50ms)" },
      { metric: "Availability", target: "99.9%", rationale: "Cache miss fallback to DB — not revenue-critical but latency-critical" },
      { metric: "Eviction rate", target: "< 50/sec sustained", rationale: "High eviction = working set exceeds capacity" },
    ],
    incidents: [
      {
        scenario: "Cache cluster failover during traffic spike",
        detection: "Hit ratio drops from 95% to 20%; DB QPS 10× normal; p99 latency > 500ms",
        mitigation: "Enable L1 local cache emergency mode (extend TTL to 5 min); rate-limit DB reads; pre-warm top-10K keys from DB; scale DB read replicas",
      },
      {
        scenario: "Hot key causes single shard CPU 100%",
        detection: "Per-shard CPU metric; single key QPS > 100K; other shards idle",
        mitigation: "Promote key to L1 replication; split key into sub-keys; add read replicas to hot shard; alert on-call for manual key replication",
      },
      {
        scenario: "Memory exhaustion triggers mass eviction",
        detection: "Eviction rate > 1000/sec; hit ratio cliff; latency spike",
        mitigation: "Emergency: increase maxmemory or add nodes; identify large keys (MEMORY USAGE); set tighter TTLs on low-value keys; disable volatile keys first",
      },
    ],
    costDrivers: [
      "RAM: 10 TB working set × $4/GB/month ≈ $40K/month (largest cost)",
      "Cross-AZ network for replication: proportional to write QPS",
      "DB read cost when cache misses — indirect but often exceeds cache infra at low hit ratios",
    ],
    multiRegion:
      "Cache is regional-first — no cross-region cache coherence (too expensive). Each region has independent cluster; cache-aside rebuilds from regional DB replica. Global hot keys: CDN or read-only global replica with 60s TTL. Invalidation: publish to regional pub/sub, not global sync.",
  },
};
