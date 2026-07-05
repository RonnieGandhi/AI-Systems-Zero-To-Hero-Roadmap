import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";



const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "27-distributed-cache",
      stars: 4,
  category: "infrastructure",
  difficulty: "medium",
  companies: ["Twitter","Meta","RedisLabs","Amazon"],
  relatedConcepts: ["12-caching-patterns-and-invalidation","13-redis-patterns-for-interview-systems","05-consistent-hashing","08-replication-failover-and-leader-election"],
  seniorDepth: {
  "slug": "27-distributed-cache",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Infrastructure bread-and-butter — nail consistent hashing with virtual nodes, eviction policies (LRU vs LFU), cache stampede mitigation, and write strategies (through/behind/around).",
    "arch50": "Add hot key detection, cluster rebalancing during node add/remove, and TTL vs explicit invalidation trade-offs.",
    "arch75": "Staff: discuss cache coherence across multi-DC, near-cache vs remote cache hierarchy, and when NOT to cache (financial ledgers)."
  },
  "preamble": {
    "prompt": "Design a distributed in-memory cache system (like Redis Cluster or Memcached) that supports get/set/delete with TTL, horizontal scaling across nodes, and high availability. Clients should see a single logical cache with automatic key distribution.",
    "clarifyingQuestions": [
      {
        "question": "What's the data size per key and total working set?",
        "why": "100-byte session keys vs 1 MB objects drives memory planning and eviction pressure."
      },
      {
        "question": "Read:write ratio and consistency requirements?",
        "why": "1000:1 reads favor aggressive caching; write-heavy needs write-through or invalidation strategy."
      },
      {
        "question": "Can we lose cached data on node failure?",
        "why": "Cache-aside tolerates loss (rebuild from DB). Session store requires replication."
      },
      {
        "question": "Do clients connect directly or through a proxy?",
        "why": "Smart client (Redis cluster protocol) vs proxy (Twemproxy) affects failover complexity."
      }
    ],
    "inScope": [
      "Consistent hashing with virtual nodes",
      "LRU and LFU eviction policies",
      "Cache stampede prevention",
      "Write-through, write-behind, write-around",
      "Hot key mitigation",
      "Node add/remove with minimal key movement"
    ],
    "outOfScope": [
      "Persistent storage / AOF/RDB durability internals",
      "Full Redis command set (streams, pub/sub)",
      "Building a new consensus protocol for cache metadata"
    ],
    "assumptions": [
      "10 TB total working set, ~10M keys, avg 1 KB/value",
      "100K read QPS, 10K write QPS peak",
      "Cache-aside pattern from application layer",
      "Eventual consistency acceptable (TTL-based freshness)"
    ]
  },
  "probes": [
    {
      "question": "Why consistent hashing with virtual nodes instead of simple modulo?",
      "answer": "Modulo hash(key) % N breaks when N changes — nearly all keys remap, causing cache stampede on DB. Consistent hashing maps keys and nodes to a ring (0 to 2^32); key goes to first node clockwise. Adding/removing a node only remaps ~1/N keys. Virtual nodes (vnodes): each physical node owns 100-200 points on the ring — smooths load distribution (without vnodes, uneven key density causes hot nodes). Jump consistent hash is an alternative with O(1) memory and minimal remapping. Typical: 150 vnodes per physical node for even distribution within 5% variance.",
      "level": "senior"
    },
    {
      "question": "LRU vs LFU — when do you pick each?",
      "answer": "LRU: evict least recently accessed. Good for temporal locality (session data, recently viewed pages). O(1) with doubly-linked list + hash map. Problem: one-time scan of large dataset pollutes cache (cache pollution). LFU: evict least frequently used. Better for skewed access (hot keys stay, cold one-hit wonders evicted quickly). W-TinyLFU (Redis 4.0+) combines both: admission filter (TinyLFU) + LRU eviction segment. Pick LRU for general-purpose; LFU/W-TinyLFU when access pattern is power-law (20% keys serve 80% reads). Monitor eviction rate — if > 100/sec sustained, working set exceeds cache size.",
      "level": "senior"
    },
    {
      "question": "How do you prevent cache stampede on hot key expiry?",
      "answer": "Thundering herd: popular key expires → 10K concurrent requests miss cache → all hit DB simultaneously. Mitigations: (1) Probabilistic early expiration (XFetch): refresh key in background when TTL < random threshold before actual expiry. (2) Locking: first miss acquires distributed lock (SETNX), others wait or serve stale; only one rebuilds. (3) Singleflight/request coalescing: dedupe in-flight rebuilds for same key within process. (4) Never expire hot keys — refresh TTL on every read (sliding expiration). (5) Local L1 cache in front of distributed cache — absorbs 80% of hot key reads without network hop. Combine L1 + lock for viral keys.",
      "level": "senior"
    },
    {
      "question": "Compare write-through, write-behind, and write-around.",
      "answer": "Write-through: update cache AND DB synchronously on every write. Strongest consistency, highest write latency (2 hops). Use when reads must see latest write immediately. Write-behind (write-back): update cache immediately, async flush to DB (queue/batch). Lowest write latency, risk of data loss on cache node crash before flush. Use for write-heavy, loss-tolerant (metrics, counters). Write-around: write directly to DB, skip cache — cache populated on next read (cache-aside). Avoids cache pollution from write-once-read-never data. Most production systems use write-around (cache-aside) for general data + write-through for session/critical state.",
      "level": "senior"
    },
    {
      "question": "A single key gets 500K reads/sec — how do you handle it?",
      "answer": "Hot key problem: one key maps to one shard → single node bottleneck. Mitigations: (1) Local in-process cache (Caffeine/Guava) with short TTL — 90% absorbed locally. (2) Key replication: store hot key copies on multiple nodes; client reads from random replica (Redis uses this internally for hot keys). (3) Read-only replicas per shard. (4) Split hot key into sub-keys (counter sharding): key:views → key:views:0..N, aggregate on read. (5) CDN/edge for static hot content. Detection: per-key QPS metrics, auto-promote to L1 when threshold exceeded (e.g., > 10K QPS).",
      "level": "staff"
    },
    {
      "question": "What happens when you add a node to the cluster?",
      "answer": "New node joins with empty cache. Consistent hash remaps ~1/N keys to new node — those keys miss until populated (cache-aside: DB backfill on miss). During transition: use bounded-load consistent hashing to prevent overloading new node. Gradual warmup: new node pre-fetches top keys from DB before taking traffic. Client-side: update ring metadata via gossip (Redis Cluster) or config service. Monitor miss rate spike — expect temporary 5-10% increase during rebalance. Never add node during peak without pre-warming.",
      "level": "staff"
    },
    {
      "question": "When should you NOT use a distributed cache?",
      "answer": "Strong consistency required (financial balances, inventory counts) — cache adds staleness window. Data larger than memory with no locality — cache hit ratio < 50% wastes RAM. Write-heavy with no read benefit. Small scale (< 1K QPS) — PostgreSQL with connection pooling is simpler. Multi-DC active-active with frequent invalidation — coherence cost exceeds benefit. Rule: cache when read:write > 10:1, data fits working set, stale reads acceptable within TTL.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Single Redis instance, cache-aside",
      "description": "Application checks Redis, on miss reads DB and populates cache. Simple TTL eviction (allkeys-lru). Single point of failure acceptable for non-critical data.",
      "components": [
        "Redis standalone",
        "Cache-aside client library",
        "LRU eviction",
        "TTL per key"
      ],
      "trigger": "Memory exceeds single node (256 GB); need horizontal scaling"
    },
    {
      "phase": "Phase 2 — Sharded cluster with consistent hashing",
      "description": "Redis Cluster or custom sharding with 150 vnodes/node. Client-side routing. Replication per shard (1 primary + 2 replicas). Hot key detection + L1 local cache.",
      "components": [
        "Redis Cluster",
        "Consistent hashing",
        "Shard replication",
        "L1 local cache",
        "Hot key alerts"
      ],
      "trigger": "Hot keys saturate single shards; need proactive stampede prevention"
    },
    {
      "phase": "Phase 3 — Multi-tier cache hierarchy",
      "description": "L1 (in-process, 1ms) → L2 (regional Redis, 1ms network) → L3 (cross-region, 50ms). Probabilistic early refresh. Write-behind for counters. Auto-scaling cache nodes based on memory pressure.",
      "components": [
        "L1 Caffeine",
        "L2 Redis Cluster",
        "L3 cross-region replica",
        "XFetch refresh",
        "Auto-scaling"
      ],
      "trigger": "Multi-region latency > 5ms p99 for cache hits; cross-region DB reads unacceptable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Cache hit ratio",
        "target": "> 95%",
        "rationale": "Below 90% means DB becomes bottleneck"
      },
      {
        "metric": "Get p99 latency",
        "target": "< 2ms",
        "rationale": "Cache exists to be faster than DB (10-50ms)"
      },
      {
        "metric": "Availability",
        "target": "99.9%",
        "rationale": "Cache miss fallback to DB — not revenue-critical but latency-critical"
      },
      {
        "metric": "Eviction rate",
        "target": "< 50/sec sustained",
        "rationale": "High eviction = working set exceeds capacity"
      }
    ],
    "incidents": [
      {
        "scenario": "Cache cluster failover during traffic spike",
        "detection": "Hit ratio drops from 95% to 20%; DB QPS 10× normal; p99 latency > 500ms",
        "mitigation": "Enable L1 local cache emergency mode (extend TTL to 5 min); rate-limit DB reads; pre-warm top-10K keys from DB; scale DB read replicas"
      },
      {
        "scenario": "Hot key causes single shard CPU 100%",
        "detection": "Per-shard CPU metric; single key QPS > 100K; other shards idle",
        "mitigation": "Promote key to L1 replication; split key into sub-keys; add read replicas to hot shard; alert on-call for manual key replication"
      },
      {
        "scenario": "Memory exhaustion triggers mass eviction",
        "detection": "Eviction rate > 1000/sec; hit ratio cliff; latency spike",
        "mitigation": "Emergency: increase maxmemory or add nodes; identify large keys (MEMORY USAGE); set tighter TTLs on low-value keys; disable volatile keys first"
      }
    ],
    "costDrivers": [
      "RAM: 10 TB working set × $4/GB/month ≈ $40K/month (largest cost)",
      "Cross-AZ network for replication: proportional to write QPS",
      "DB read cost when cache misses — indirect but often exceeds cache infra at low hit ratios"
    ],
    "multiRegion": "Cache is regional-first — no cross-region cache coherence (too expensive). Each region has independent cluster; cache-aside rebuilds from regional DB replica. Global hot keys: CDN or read-only global replica with 60s TTL. Invalidation: publish to regional pub/sub, not global sync."
  }
} as any,
  title: "Design a Distributed Cache (Redis / Memcached)",
  order: 27,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer about get/set/delete operations, TTL support, eviction policy, and whether replication or persistence is required.</p>
          <ul>
          <li><code>PUT(key, value, TTL)</code>: Store a key-value pair with optional time-to-live</li>
          <li><code>GET(key)</code> → value: Retrieve value by key; return null if not found or expired</li>
          <li><code>DELETE(key)</code>: Remove a key-value pair</li>
          <li>Support <strong>eviction policies</strong>: LRU, LFU, FIFO, Random</li>
          <li>Support <strong>data structures</strong> beyond strings: hashes, lists, sets, sorted sets (Redis-like)</li>
          <li>Support <strong>TTL/expiry</strong> on keys</li>
          <li>Support <strong>atomic operations</strong>: increment, compare-and-swap</li>
          <li>Distributed across multiple nodes for scalability and availability</li>
        </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will care most about sub-millisecond latency and cache hit ratio on this problem. Consistent hashing for shard placement and an eviction policy are the two decisions to state early.</p>
          <ul>
          <li><strong>Ultra-Low Latency</strong>: &lt; 1 ms p99 for read/write operations</li>
          <li><strong>High Throughput</strong>: 1M+ operations/sec per node</li>
          <li><strong>High Availability</strong>: Cache should survive node failures without total loss</li>
          <li><strong>Scalability</strong>: Horizontally scalable: add nodes to increase capacity</li>
          <li><strong>Consistency</strong>: Eventual consistency across replicas (cache is inherently best-effort)</li>
          <li><strong>Memory Efficient</strong>: Maximize useful data per GB of RAM</li>
          <li><strong>Partition Tolerant</strong>: Continue operating during network partitions</li>
        </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <ContentTable
          headers={["Metric", "Value"]}
          rows={[
            { metric: "Total data cached", value: "10 TB" },
            { metric: "Avg key size", value: "~100 bytes" },
            { metric: "Avg value size", value: "~1 KB" },
            { metric: "Total keys (approx)", value: "~10M" },
            { metric: "Entry overhead (metadata)", value: "100 bytes per entry" },
            { metric: "Entries per node (64 GB RAM)", value: "~50M entries" },
            { metric: "Nodes needed", value: "10 TB / 64 GB = ~160 nodes (without replication)" },
            { metric: "With replication (2x)", value: "~320 nodes" },
            { metric: "Operations / sec (total)", value: "100M" },
            { metric: "Operations / sec / node", value: "~600K" },
          ]}
        />
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: default to cache-aside (lazy loading) unless your interviewer asks for write-through or write-behind.</p>
          </div>
          <p>
            Walk your interviewer through the diagram by request path. Clients hash keys to shards via consistent hashing and route to the owning node.
            Each shard replicates for HA; reads can hit replicas while writes go to the primary. An eviction policy (typically LRU) runs when memory fills, and TTL handles key expiration without explicit deletes.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            Next we walk through each layer on the diagram. Multi-level caching, sharding, and eviction are the three mechanisms interviewers probe.
          </p>
          <section>
            <p>L1 in-process cache absorbs hot keys without a network hop — mention it before distributed Redis.</p>
            <h3>L1: In-Process Cache (Caffeine / Guava)</h3>
            <ul>
              <li>Local cache within each application server's JVM: no network hop, &lt; 0.1ms latency</li>
              <li><strong>Size</strong>: ~100 MB per server (limited by JVM heap: don't starve the application)</li>
              <li><strong>TTL</strong>: Short (30 seconds) to limit staleness: L1 has no cache invalidation from Redis</li>
              <li><strong>Eviction</strong>: Window TinyLFU (Caffeine): near-optimal hit rates, better than LRU for skewed workloads</li>
              <li><strong>Use case</strong>: Hottest keys only: configuration data, user session, frequently accessed product data</li>
              <li><strong>Trade-off</strong>: Each app server has its own L1 → after an update, different servers may return different values for up to 30 seconds (TTL). Acceptable for most read-heavy workloads; NOT suitable for data requiring strong consistency</li>
            </ul>
            <CodeBlock language="text" code={`Request flow:
  1. Check L1 (in-process) → hit? Return immediately (< 0.1ms)
  2. L1 miss → Check L2 (Redis) → hit? Return + populate L1 (< 1ms)
  3. L2 miss → Read from Primary DB → populate L2 + L1 (5-50ms)`} />
          </section>

          <section>
            <p>Caching is what makes the read SLO achievable at scale.</p>
            <h3>Cache Client Library</h3>
            <p>Embedded in each application server: handles routing, connections, and resilience:</p>
            <ul>
              <li><strong>Hash slot routing</strong>: Compute <code>CRC16(key) % 16384</code> → look up slot-to-node mapping → send directly to the responsible master node. No proxy overhead.</li>
              <li><strong>Slot map cache</strong>: Client stores the full slot→node mapping locally. Refreshed on MOVED redirects or periodically (every 60 seconds).</li>
              <li><strong>Connection pooling</strong>: Persistent TCP connections to each cache node (pool of 10-20 connections per node). Avoids TCP handshake overhead per request.</li>
              <li><strong>Pipelining</strong>: Batch multiple commands into a single network round-trip (e.g., fetch 50 keys in one pipeline call → 50x less latency than sequential GETs)</li>
              <li><strong>Compression</strong>: For values &gt; 1 KB, compress with LZ4 before storing (reduces memory usage and network bandwidth). Transparent to the caller.</li>
              <li><strong>Circuit breaker</strong>: Per-node circuit breaker: if a node fails 5 consecutive health checks, stop sending requests to it for 30 seconds (fallback to DB or return stale L1 data). Prevents cascading failures when a cache node is slow/down.</li>
              <li><strong>Retry with timeout</strong>: 2ms timeout per request + 1 retry on failure. Don't let a slow cache node block the application thread (cache miss to DB is better than hanging).</li>
            </ul>
          </section>

          <section>
            <p>We distribute keys across the ring so adding a node only reshuffles a fraction of data.</p>
            <h3>Consistent Hashing: Data Distribution</h3>
            <p><strong>Why not simple modulo hashing?</strong></p>
            <ul>
              <li><code>node = hash(key) % N</code> → when N changes (node added/removed), almost ALL keys are remapped → massive cache miss storm</li>
            </ul>
            <p><strong>Consistent Hashing</strong>:</p>
            <ul>
              <li>Hash ring: Both keys and nodes are hashed to positions on a circular ring (0 to 2^32-1)</li>
              <li>Key assigned to the first node found clockwise from its hash position</li>
              <li><strong>Adding a node</strong>: Only keys between the new node and its predecessor are remapped (~1/N of keys)</li>
              <li><strong>Removing a node</strong>: Only that node's keys move to the next node clockwise</li>
            </ul>
            <p><strong>Virtual Nodes</strong>:</p>
            <ul>
              <li>Each physical node has 100-200 virtual nodes spread across the ring</li>
              <li>Ensures even distribution (without vnodes, distribution is uneven)</li>
              <li>On node failure, load is spread across many surviving nodes (not just one neighbor)</li>
            </ul>
            <CodeBlock language="text" code={`Ring positions:
  vnode_A1: 1000    vnode_B1: 2500    vnode_A2: 5000
  vnode_C1: 6000    vnode_B2: 7500    vnode_C2: 9000
  
  Key "user:123" hashes to 3000 → assigned to vnode_A2 (position 5000)`} />
          </section>

          <section>
            <p>Each shard stores key-value pairs in an in-memory hash map for O(1) access.</p>
            <h3>In-Memory Data Structure: Hash Map</h3>
            <p><strong>Core storage</strong>: Hash table (like Java HashMap or C++ unordered_map)</p>
            <ul>
              <li><strong>Hash function</strong>: MurmurHash3 or xxHash (fast, low collision)</li>
              <li><strong>Collision resolution</strong>: Chaining (linked list per bucket) or open addressing</li>
              <li><strong>Load factor</strong>: Rehash when load factor &gt; 0.75</li>
            </ul>
            <p><strong>Memory layout optimization</strong>:</p>
            <ul>
              <li>Avoid per-entry heap allocations (fragmentation)</li>
              <li>Use <strong>slab allocator</strong> (Memcached approach): Pre-allocate slabs of fixed sizes (64B, 128B, 256B, 512B, 1KB, ...). Each value stored in the smallest slab that fits</li>
              <li><strong>Jemalloc</strong> (Redis approach): Advanced memory allocator that reduces fragmentation</li>
            </ul>
          </section>

          <section>
            <p>When memory fills, eviction policy decides what to drop — LRU is the default for general workloads.</p>
            <h3>Eviction Policies: Deep Dive</h3>
            <p><strong>LRU (Least Recently Used)</strong> (⭐):</p>
            <ul>
              <li>Evict the entry that hasn't been accessed for the longest time</li>
              <li>Implementation: Hash map + Doubly linked list
                <ul>
                  <li>On GET: Move entry to head of list (most recently used)</li>
                  <li>On eviction: Remove entry from tail (least recently used)</li>
                  <li>O(1) for both operations</li>
                </ul>
              </li>
            </ul>
            <p><strong>Approximated LRU (Redis approach)</strong>:</p>
            <ul>
              <li>True LRU requires maintaining a linked list → memory overhead</li>
              <li>Redis samples 5 random keys → evicts the one with the oldest access time</li>
              <li>Nearly as effective as true LRU with less memory overhead</li>
            </ul>
            <p><strong>LFU (Least Frequently Used)</strong>:</p>
            <ul>
              <li>Evict the entry with the lowest access count</li>
              <li>Better for workloads with varying popularity (some keys are consistently hot)</li>
              <li>Implementation: Morris counter (approximate frequency) with decay over time</li>
              <li>Redis uses LFU with logarithmic counter + decay</li>
            </ul>
            <p><strong>TTL-Based Eviction</strong>:</p>
            <ul>
              <li><strong>Lazy expiration</strong>: Check TTL on access; if expired, delete and return miss</li>
              <li><strong>Active expiration</strong>: Background thread periodically samples keys → deletes expired ones</li>
              <li>Redis uses both: lazy + periodic sampling (10 times/sec, sample 20 keys)</li>
            </ul>
          </section>

          <section>
            <p>Quorum reads and writes are how we tune the consistency vs availability trade-off.</p>
            <h3>Replication</h3>
            <p><strong>Redis Cluster Replication</strong>:</p>
            <ul>
              <li>Each master node has 1+ replica nodes</li>
              <li>Replication is <strong>asynchronous</strong> (eventual consistency)</li>
              <li>Writes go to master → asynchronously replicated to replicas</li>
              <li>If master fails → replica promoted to master (automatic failover)</li>
            </ul>
            <p><strong>Write flow</strong>: Client → Master → ACK to client → async replicate to replicas<br />
              <strong>Read flow</strong>: Reads from master (default) or replicas (for read scaling, with READONLY command)</p>
            <p><strong>Trade-off</strong>: Async replication means a write ACKed by master might be lost if master crashes before replicating. Acceptable for cache (data can be re-fetched from source of truth).</p>
          </section>

          <section>
            <p>Pre-computed rankings live here so reads never sort at query time.</p>
            <h3>Cluster Architecture (Redis Cluster Style)</h3>
            <ul>
              <li><strong>Hash slots</strong>: 16,384 hash slots distributed across masters</li>
              <li><code>slot = CRC16(key) % 16384</code></li>
              <li>Each master owns a range of slots (e.g., Master A: 0-5460, Master B: 5461-10922, Master C: 10923-16383)</li>
              <li>Client library knows the slot→master mapping → sends directly to correct master</li>
              <li><strong>MOVED redirect</strong>: If client sends to wrong node, node responds with <code>MOVED</code> → client updates its mapping</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <p>GET/SET/DELETE with TTL — keep it simple, Redis-compatible if possible.</p>
          <section>
            <h3>Core Operations</h3>
            <CodeBlock language="text" code={`GET(key) → value | null
PUT(key, value, ttl_seconds) → OK
DELETE(key) → OK | NOT_FOUND

// Atomic operations
INCR(key) → new_value
DECR(key) → new_value
CAS(key, expected_value, new_value) → OK | CONFLICT`} />
          </section>
          <section>
            <h3>Data Structure Operations (Redis-like)</h3>
            <CodeBlock language="text" code={`// Hash
HSET(key, field, value)
HGET(key, field) → value
HGETALL(key) → {field: value, ...}

// List
LPUSH(key, value)
RPOP(key) → value
LRANGE(key, start, stop) → [values]

// Set
SADD(key, member)
SMEMBERS(key) → [members]
SISMEMBER(key, member) → bool

// Sorted Set
ZADD(key, score, member)
ZRANGE(key, start, stop) → [members]
ZRANGEBYSCORE(key, min, max) → [members]`} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>

        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>Key-value with optional TTL metadata; no schema beyond that.</p>
          <section>
            <h3>In-Memory Entry Structure</h3>
            <CodeBlock language="c" code={`struct CacheEntry {
    char *key;              // pointer to key string
    char *value;            // pointer to value (or embedded for small values)
    uint32_t key_length;    // 4 bytes
    uint32_t value_length;  // 4 bytes
    uint64_t expiry;        // 8 bytes (Unix timestamp, 0 = no expiry)
    uint64_t last_access;   // 8 bytes (for LRU)
    uint8_t  lfu_counter;   // 1 byte (logarithmic frequency counter)
    struct CacheEntry *prev; // 8 bytes (LRU linked list)
    struct CacheEntry *next; // 8 bytes (LRU linked list)
    // Total overhead per entry: ~50 bytes (excluding key and value)
};`} />
          </section>
          <section>
            <h3>Slab Allocator (Memcached)</h3>
            <CodeBlock language="text" code={`Slab Classes:
  Class 1:  64-byte chunks   → for values ≤ 64 bytes
  Class 2:  128-byte chunks  → for values ≤ 128 bytes
  Class 3:  256-byte chunks
  Class 4:  512-byte chunks
  Class 5:  1 KB chunks
  ...
  Class 20: 1 MB chunks

Each slab page = 1 MB, divided into chunks of the class size`} />
          </section>
          <section>
            <h3>Cluster Slot Mapping</h3>
            <CodeBlock language="text" code={`Slot Range    Master Node    Replica Node
0 - 5460      Node A         Node A'
5461 - 10922  Node B         Node B'
10923 - 16383 Node C         Node C'`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>Cache stampede, hot keys, and node failure with replica promotion.</p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={[
              { concern: "Node failure", solution: "Replica promoted to master; client library redirected" },
              { concern: "Data loss on failure", solution: "Acceptable: cache is a secondary store. Data can be re-populated from primary DB" },
              { concern: "Cache stampede", solution: "Singleflight pattern: one thread fetches from DB; others wait" },
              { concern: "Hot key", solution: "Local in-process cache (L1) in front of distributed cache (L2)" },
              { concern: "Network partition", solution: "Nodes on both sides continue serving. Inconsistency resolved when partition heals" },
              { concern: "Thundering herd on cold start", solution: "Warm-up script pre-populates cache from DB before accepting traffic" },
            ]}
          />

          <h3>Cache Invalidation Strategies</h3>
          <ContentTable
            headers={["Strategy", "How", "When to Use"]}
            rows={[
              { strategy: "TTL-based", how: "Key auto-expires after N seconds", when: "Most common; simple" },
              { strategy: "Write-through", how: "Update cache on every DB write", when: "Strong consistency needed" },
              { strategy: "Write-behind", how: "Update cache first, async write to DB", when: "Write-heavy, tolerance for stale DB" },
              { strategy: "Cache-aside (⭐)", how: "App reads from cache; on miss, reads from DB and populates cache", when: "Default strategy" },
              { strategy: "Pub/Sub invalidation", how: "DB change → publish event → all cache nodes invalidate the key", when: "Multi-node, near-real-time consistency" },
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>Cache aside vs read-through vs write-through patterns are worth stating explicitly.</p>
          <section>
            <h3>Cache Warming Strategies</h3>
            <ul>
              <li><strong>On deploy</strong>: Pre-populate cache with top 1000 most accessed keys from access logs</li>
              <li><strong>Lazy warming</strong>: Let cache populate naturally from misses (cold start may cause latency spike)</li>
              <li><strong>Hybrid</strong>: Warm critical keys proactively; let long tail populate lazily</li>
            </ul>
          </section>

          <section>
            <h3>Monitoring</h3>
            <ul>
              <li><strong>Hit ratio</strong> (target &gt; 90%): <code>hits / (hits + misses)</code></li>
              <li><strong>Memory usage</strong>: Per node, per slab class</li>
              <li><strong>Eviction rate</strong>: High eviction rate → need more memory or better TTLs</li>
              <li><strong>Latency percentiles</strong>: p50, p95, p99 per operation type</li>
              <li><strong>Connection count</strong>: Per client, per node</li>
              <li><strong>Replication lag</strong>: Delay between master write and replica receiving it</li>
            </ul>
          </section>

          <section>
            <h3>Redis vs. Memcached</h3>
            <ContentTable
              headers={["Feature", "Redis", "Memcached"]}
              rows={[
                { feature: "Data structures", redis: "Hash, List, Set, Sorted Set, Stream", memcached: "Only strings" },
                { feature: "Persistence", redis: "RDB + AOF", memcached: "None" },
                { feature: "Replication", redis: "Built-in (async)", memcached: "None (client-side)" },
                { feature: "Clustering", redis: "Redis Cluster (hash slots)", memcached: "Client-side consistent hashing" },
                { feature: "Threading", redis: "Single-threaded (6.0+ has I/O threads)", memcached: "Multi-threaded" },
                { feature: "Memory efficiency", redis: "Higher overhead per key", memcached: "Lower overhead (slab allocator)" },
                { feature: "Use case", redis: "Feature-rich caching, pub/sub, leaderboards", memcached: "Simple high-throughput caching" },
              ]}
            />
          </section>

          <section>
            <h3>Multi-Level Caching</h3>
            <CodeBlock language="text" code={`L1: In-process cache (Caffeine/Guava)    → < 0.1 ms, 100 MB
L2: Distributed cache (Redis)             → ~1-5 ms, 100 GB
L3: CDN cache                             → ~10-50 ms
L4: Database                              → ~10-100 ms`} />
          </section>

          <section>
            <h3>Cache Penetration, Breakdown, and Avalanche</h3>
            <ContentTable
              headers={["Problem", "Description", "Solution"]}
              rows={[
                { problem: "Penetration", desc: "Query for key that will NEVER exist → always hits DB", sol: "Bloom filter; cache null result with short TTL" },
                { problem: "Breakdown", desc: "Hot key expires → thousands of requests simultaneously hit DB", sol: "Mutex lock (singleflight); never expire hot keys" },
                { problem: "Avalanche", desc: "Many keys expire at the same time → massive DB load", sol: "Jittered TTL (random ±10%); staggered cache warming" },
              ]}
            />
          </section>

          <section>
            <h3>Cluster sizing math</h3>
            <p>
              500 GB working set ÷ 16 GB RAM/node ≈ 32 nodes at 100% fill — target 70% utilization → ~46 nodes.
              With 3 replicas per shard: 46 × 3 = 138 Redis instances. 150 vnodes/node keeps load within ±5% when
              one node fails (only ~1/46 keys remap per failed node).
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>FR/NFR and cache-aside default (3 min)</li>
                <li>Cache-aside vs write-through trade-off (5 min)</li>
                <li>Consistent hashing for shard placement (6 min)</li>
                <li>LRU eviction and TTL expiration (5 min)</li>
                <li>Multi-level cache: L1 in-process plus Redis (6 min)</li>
              </ul>
            </li>
              <li>Default to cache-aside (lazy loading) from Caching Patterns — it is the most common pattern and easiest to reason about under failure.</li>
              <li>Walk through the failure trinity — penetration, breakdown, avalanche — and pair each with its mitigation (Bloom filter, singleflight, TTL jitter).</li>
              <li>Explain shard placement with Consistent Hashing so adding/removing nodes minimizes key redistribution.</li>
              <li>Pick an eviction policy (LRU for general workloads) and state your target hit ratio (&gt; 90%) with monitoring on eviction rate.</li>
              <li>Layer a multi-level cache: in-process (L1) → Redis (L2) → CDN (L3) → DB, citing latency at each tier.</li>
              <li>Compare Redis vs Memcached trade-offs: data structures, persistence, and replication — choose based on required features, not hype.</li>
              <li>Discuss cache warming on deploy to avoid cold-start latency spikes that trigger avalanches.</li>
              <li>Common pitfall: setting identical TTLs on millions of keys so they all expire simultaneously and stampede the database.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <p>Your interviewer will push on sharding and replication trade-offs. Walk through consistent hashing vs modulo and state what you&apos;d pick for a 10 TB cache cluster.</p>
          <section>
            <h3>Write-Through vs Write-Behind vs Cache-Aside: The Critical Pattern Choice</h3>
            <CodeBlock language="text" code={`Cache-Aside (Lazy Loading) ⭐ (Most Common):
  Read:  App checks cache → miss → read DB → write to cache → return
  Write: App writes to DB → invalidate cache (or do nothing)
  
  ✓ Simple to implement
  ✓ Only requested data is cached (no unnecessary data in cache)
  ✓ Cache failure doesn't prevent reads (just slower — goes to DB)
  ✗ First request is always a cache miss (cold start)
  ✗ Data can become stale if DB is updated without invalidating cache
  Best for: General purpose caching (most applications)

Write-Through:
  Write: App writes to cache → cache synchronously writes to DB → return
  Read:  Always from cache (guaranteed fresh)
  
  ✓ Cache always has the latest data
  ✓ Reads are always fast
  ✗ Every write has double latency (cache + DB)
  ✗ Newly written data may never be read → wasted cache space
  Best for: Read-heavy workloads where consistency is critical

Write-Behind (Write-Back):
  Write: App writes to cache → return immediately → cache async writes to DB
  
  ✓ Lowest write latency (just cache write)
  ✓ Can batch DB writes (1000 cache writes → 1 bulk DB insert)
  ✗ DATA LOSS risk: if cache crashes before async write → data lost forever
  ✗ Complex failure handling
  Best for: Write-heavy workloads where some data loss is acceptable (metrics, counters)

Read-Through:
  Read:  App reads from cache → cache auto-fetches from DB on miss → returns
  (Like cache-aside but cache handles the DB fetch, not the application)
  
  ✓ Application code is simpler
  ✗ Cache must know how to talk to DB (coupling)`} />
          </section>

          <section>
            <h3>Why Single-Threaded Redis Outperforms Multi-Threaded Alternatives</h3>
            <CodeBlock language="text" code={`Intuition: "Multi-threaded must be faster than single-threaded!"
Reality: For in-memory key-value operations, single-threaded is BETTER.

Why:
  1. No lock contention: Multi-threaded maps need locks (mutex, CAS). 
     Lock contention at 1M ops/sec creates massive overhead.
     Redis: zero locks, zero contention.
  
  2. Memory operations are fast: A GET/SET in memory takes ~100 nanoseconds.
     Thread context switching takes ~1,000 nanoseconds.
     At Redis's workload, context switching costs MORE than the actual work.
  
  3. Network I/O is the bottleneck, not CPU:
     Parsing a network packet takes ~1 microsecond.
     The in-memory operation takes ~100 nanoseconds.
     CPU is idle 90% of the time, waiting for network.
     
     Redis 6.0+ solution: Keep single-threaded for data operations,
     but use multiple I/O threads for network reading/writing.
     This gives the benefits of multi-threading WHERE IT MATTERS
     without any locking on data operations.

When multi-threading helps (Memcached advantage):
  - Very large values (> 1 KB): CPU time for serialization/copying becomes significant
  - Very high connection count (> 100K): I/O thread pool handles more connections
  - Simple GET/SET only: No complex data structures → locking is simpler`} />
          </section>

          <section>
            <h3>Consistent Hashing: Why It's Non-Negotiable</h3>
            <CodeBlock language="text" code={`Without consistent hashing (simple modulo):
  node = hash(key) % N
  
  N = 3 servers: key "user:123" → hash=7 → 7 % 3 = 1 → Server 1
  
  Add a 4th server (N = 4):
  key "user:123" → hash=7 → 7 % 4 = 3 → Server 3 (MOVED!)
  
  Result: ~75% of all keys are remapped → MASSIVE cache miss storm
  All keys hit the database simultaneously → database crashes
  
With consistent hashing:
  Adding Server 4 only moves ~1/N = 25% of keys
  The other 75% stay on their current servers → no cache miss
  
  Cost of getting this wrong:
    1M keys x 75% remapped x $0.001 per DB query = $750 in DB load
    ... and that's for a small system. At 1B keys, it's catastrophic.`} />
          </section>

          <section>
            <h3>Eviction Policy: LRU vs LFU: When Each Wins</h3>
            <CodeBlock language="text" code={`LRU (Least Recently Used):
  Evict the key that hasn't been accessed for the longest time
  Assumption: "Recently accessed keys will be accessed again soon"
  
  ✓ Works well for temporal locality (web sessions, recent pages)
  ✗ One-time scan pollutes cache: scanning 1M keys once pushes out hot data
  ✗ Doesn't consider frequency (a key accessed 1000x/day but not in last second 
     gets evicted over a key accessed once 0.5 seconds ago)

LFU (Least Frequently Used):
  Evict the key with the lowest access count
  Assumption: "Frequently accessed keys are more important"
  
  ✓ Better for skewed workloads (80/20 rule: 20% of keys get 80% of requests)
  ✓ One-time scans don't pollute cache
  ✗ "Frequency aging" problem: a key popular last month but not now stays forever
  ✗ New keys start with low frequency → evicted immediately before proving value
  
  Redis's LFU solution:
    - Logarithmic counter (8-bit) → reduces by 50% every 10 minutes
    - New keys start with count = 5 (not 0) → get a fair chance
    - This handles both the aging and cold-start problems

Recommendation:
  - General purpose: LRU (simpler, good enough for most workloads)
  - Mixed traffic with hot spots: LFU (better hit ratio, 5-10% improvement)
  - Redis default: allkeys-lru (Redis lets you configure this easily)`} />
          </section>

          <section>
            <h3>Cache Warming: Cold Start Problem</h3>
            <CodeBlock language="text" code={`Scenario: Deploy new cache cluster → all empty → 100% miss rate → 
          all traffic hits DB → DB overwhelmed → cascading failure

Solution 1: Lazy warming (do nothing)
  Let misses populate the cache organically
  ✗ 5-30 minutes of high DB load during warmup
  ✗ Latency spike visible to users
  
Solution 2: Pre-warming ⭐
  Before routing traffic to new cache:
  1. Query access logs: identify top 10K most-accessed keys
  2. Fetch those keys from DB → populate cache
  3. Route traffic to the new cache (70%+ hit rate from minute 1)
  
Solution 3: Cache replication
  Instead of cold start, replicate from existing cache cluster
  Redis: SLAVEOF → full sync → promote to master
  ✓ Zero cold start
  ✗ Requires existing cache to be available

Solution 4: Gradual traffic shift
  Route 10% traffic to new cache → warm up → increase to 25% → 50% → 100%
  ✓ Controlled load on DB
  ✗ Slower rollout`} />
          </section>

          <section>
            <h3>The Thundering Herd / Cache Stampede: Deep Dive</h3>
            <CodeBlock language="text" code={`Timeline:
  T=0:     Hot key "product:123" cached (TTL = 60s)
  T=0-59:  1000 requests/sec → all served from cache ✓
  T=60:    Key expires
  T=60.001: 1000 requests arrive simultaneously → ALL miss cache → ALL hit DB
  T=60.050: DB overwhelmed, response time spikes to 5 seconds
  T=60.100: DB connection pool exhausted → errors for all users
  T=65:    One response comes back → cache populated → cache works again
  
  The damage: 5 seconds of downtime from ONE key expiring.

Solutions:

1. Singleflight / Request Coalescing ⭐
   First request: acquires a mutex lock on the key → fetches from DB → populates cache
   Remaining 999 requests: wait for the lock → get the cached result
   Only 1 DB query instead of 1000.
   
   Implementation (Go singleflight pattern):
     mutex = redis.SET("lock:product:123", "1", NX, EX, 5)
     if mutex acquired:
       data = db.fetch("product:123")
       redis.SET("product:123", data, EX, 60)
       return data
     else:
       sleep(50ms)
       return redis.GET("product:123")  // populated by the lock holder

2. Stale-While-Revalidate
   Cache returns STALE data immediately while fetching fresh data in background
   User gets fast (slightly stale) response; cache refreshes asynchronously

3. Jittered TTL
   Instead of TTL = 60s for all keys, use TTL = 60 ± random(0, 10)s
   Keys expire at different times → no synchronized stampede

4. Never Expire + Background Refresh
   Set no TTL. Background worker refreshes popular keys every 30 seconds.
   ✗ Stale data for up to 30 seconds
   ✓ Zero cache misses ever`} />
          </section>
        </div>
      ),
    },
  ],
};

