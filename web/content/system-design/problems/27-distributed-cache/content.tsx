import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, Formula, FlowList } from "@/content/components";

const capacityRows = [
  { metric: "Total data cached", calculation: "Given working set assumption", value: "10 TB" },
  { metric: "Avg key size", calculation: "Given metadata assumption", value: "~100 bytes" },
  { metric: "Avg value size", calculation: "Given payload assumption", value: "~1 MB" },
  { metric: "Total keys (approx)", calculation: "10 TB ÷ 1 MB per value", value: "~10M" },
  { metric: "Entry overhead (metadata)", calculation: "Pointers, TTL expiry, allocator headers", value: "100 bytes per entry" },
  { metric: "Entries per node (64 GB RAM)", calculation: "64 GB ÷ ~1.0002 MB per entry", value: "~64K entries" },
  { metric: "Nodes needed (raw)", calculation: "10 TB ÷ 64 GB RAM per node", value: "~160 nodes before headroom and replication" },
  { metric: "Primary nodes with 70% usable RAM", calculation: "10 TB ÷ (64 GB x 0.70)", value: "~224 nodes" },
  { metric: "Total cluster nodes with replication factor 2 (1 primary + 1 replica)", calculation: "224 primary nodes x 2 (or 160 raw x 2)", value: "~320 nodes at raw capacity, or ~448 nodes with 70% usable RAM" },
  { metric: "Operations / sec (total peak)", calculation: "Given peak throughput assumption", value: "100M" },
  { metric: "Operations / sec / node", calculation: "100M ops/sec ÷ node count", value: "~625K at 160 nodes, or ~446K at 224 primary nodes" },
];

const ftRows = [
  {
    concern: "Node failure",
    solution: "Cluster failure detection detects unresponsive nodes via gossip heartbeats and automatically promotes an eligible replica to primary, while clients refresh their slot routing tables.",
  },
  {
    concern: "Data loss on failure",
    solution: "Acceptable because the cache acts as a secondary store, allowing application clients to backfill missing entries directly from the primary database under cache-aside semantics.",
  },
  {
    concern: "Cache stampede",
    solution: "Singleflight request coalescing ensures only one worker thread fetches missing data from the database while concurrent readers wait on that in-flight response.",
  },
  {
    concern: "Hot key saturation",
    solution: "An in-process L1 cache absorbs high-frequency reads directly in application memory, and hot keys are replicated across multiple shards under partitioned sub-keys.",
  },
  {
    concern: "Network partition",
    solution: "Failures remain isolated according to configured quorum policies. Primary shards retaining majority quorum continue serving traffic, while isolated minority shards reject writes to prevent split-brain inconsistencies.",
  },
  {
    concern: "Cold start thundering herd",
    solution: "Controlled pre-warming routines populate high-frequency working set keys from query logs before routing live production traffic to newly provisioned cache instances.",
  },
];

const invalidationRows = [
  {
    strategy: "TTL based",
    mechanism: "Keys expire automatically after a configured duration",
    when: "Most common baseline strategy that balances cache freshness with operational simplicity",
  },
  {
    strategy: "Write Through",
    mechanism: "Synchronously writes to cache and persistent database in the same operation",
    when: "Fresh cache state is critical and the application can absorb higher write latency",
  },
  {
    strategy: "Write Behind",
    mechanism: "Updates cache immediately and flushes modifications to the database asynchronously",
    when: "Write-heavy workloads where eventual durability is acceptable, such as view counters",
  },
  {
    strategy: "Cache Aside (⭐)",
    mechanism: "Application queries cache first, and on a miss fetches from database and backfills cache",
    when: "Standard default strategy for general-purpose application workloads",
  },
  {
    strategy: "Pub/Sub Invalidation",
    mechanism: "An application change stream, outbox, or CDC pipeline broadcasts invalidations across cluster nodes",
    when: "Multi-datacenter deployments requiring near-real-time synchronization across regions",
  },
];

const redisVsMemcachedRows = [
  { feature: "Data structures", redis: "Hash, List, Set, Sorted Set, Stream, Bitmap", memcached: "Only raw strings and blobs" },
  { feature: "Persistence", redis: "RDB snapshots and AOF append-only logs", memcached: "None (pure in-memory storage)" },
  { feature: "Replication", redis: "Built-in asynchronous primary-replica replication", memcached: "None (managed by client-side routing)" },
  { feature: "Clustering", redis: "Redis Cluster with 16,384 deterministic hash slots", memcached: "Client-side consistent hashing rings" },
  { feature: "Threading", redis: "Single-threaded core engine with multi-threaded I/O in 6.0+", memcached: "Multi-threaded with per-slab locking" },
  { feature: "Memory efficiency", redis: "Higher metadata overhead per key (~50 bytes)", memcached: "Lower overhead using slab class pre-allocation" },
  { feature: "Primary use case", redis: "Feature-rich caching, pub/sub, atomic counters, rankings", memcached: "High-throughput, simple key-value acceleration" },
];

const failureTrinityRows = [
  {
    problem: "Penetration",
    desc: "Queries target nonexistent keys repeatedly, bypassing cache and striking the database directly",
    sol: "Deploy Bloom filters upstream to intercept missing keys, and cache null values with a short TTL",
  },
  {
    problem: "Breakdown",
    desc: "A high-traffic hot key expires, causing thousands of concurrent requests to hit the database",
    sol: "Use singleflight request coalescing with distributed locks, sliding TTLs, or non-expiring keys",
  },
  {
    problem: "Avalanche",
    desc: "Large volumes of cached keys share identical TTLs and expire concurrently, triggering massive database surges",
    sol: "Apply randomized TTL jitter (such as ±10%) and stagger cache warming routines across cluster nodes",
  },
];

export const content: ProblemContent = {
  slug: "27-distributed-cache",
  quickCard: {
    kind: "hld",
    archetype: "A sharded in-memory tier, cache-aside by default. The work is key placement, eviction, and shielding the database from stampedes and hot keys.",
    decisions: [
      { choice: "Cache-aside as the default write strategy", why: "A cache outage only slows reads, and losing entries is fine because the database backfills them." },
      { choice: "Consistent hashing with vnodes, or 16,384 Redis Cluster slots", why: "Modulo remaps nearly every key on a resize. A ring moves about 1/N, and slots move by range with `MOVED` redirects." },
      { choice: "In-process L1 cache in front of Redis", why: "A 10 to 30 second TTL absorbs hot reads with no network hop, at the cost of brief staleness per instance." },
      { choice: "LRU by default, W-TinyLFU for skewed traffic", why: "LRU is O(1) but a one-time scan pollutes it. LFU protects hot keys under 80/20 access." },
      { choice: "Asynchronous primary-replica replication", why: "Writes ack at once to stay sub-millisecond, so a crash can lose an acknowledged write, which a cache tolerates." },
    ],
    numbers: [
      { label: "peak operations per second", value: "100M" },
      { label: "primary nodes (64 GB RAM, 70% usable)", value: "~224 nodes" },
      { label: "target hit ratio", value: "> 95%" },
      { label: "get p99 latency target", value: "< 2ms" },
    ],
    failures: [
      { what: "A hot key expires and stampedes the database", fix: "Singleflight coalesces misses in-process and a `SETNX` lock coordinates instances. Add TTL jitter and background refresh." },
      { what: "Cluster failover drops hit ratio from 95% to 20%", fix: "Extend L1 TTLs to 5 minutes, rate-limit database queries, pre-warm the top 10,000 keys, and add database read replicas." },
      { what: "One key saturates a single shard at 100K QPS", fix: "Promote it to L1, split it across sub-keys, and attach read replicas. Detect it with sliding-window counters." },
    ],
    followUps: [
      "Requests for nonexistent keys keep reaching the database. How do you stop that?",
      "How do you stop stale data returning after a database update?",
      "What happens to hit ratio when you add a node, and how do you soften it?",
    ],
  },
  stars: 4,
  category: "infrastructure",
  difficulty: "medium",
  companies: ["Twitter", "Meta", "RedisLabs", "Amazon"],
  relatedConcepts: ["12-caching-patterns-and-invalidation", "13-redis-patterns-for-interview-systems", "05-consistent-hashing", "08-replication-failover-and-leader-election"],
  seniorDepth: {
    "slug": "27-distributed-cache",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Master consistent hashing with virtual nodes, eviction policies (LRU vs LFU), cache stampede mitigation, and write strategies such as write through, write behind, and write around.",
      "arch50": "Incorporate hot key detection, cluster rebalancing during node topology shifts, and TTL vs explicit invalidation trade offs.",
      "arch75": "At the staff level, evaluate cache coherence across multi datacenter environments, near cache vs remote cache hierarchies, and critical scenarios where caching should be avoided, such as financial ledgers."
    },
    "preamble": {
      "prompt": "Design a distributed in memory cache system (like Redis Cluster or Memcached) that supports get/set/delete with TTL, horizontal scaling across nodes, and high availability. Clients should see a single logical cache with automatic key distribution.",
      "clarifyingQuestions": [
        {
          "question": "What is the data size per key and the total working set?",
          "why": "Contrasting 100-byte session keys against 1 MB media objects directly determines memory sizing, slab allocation efficiency, and eviction pressure."
        },
        {
          "question": "What is the read-to-write ratio and what are the consistency requirements?",
          "why": "A 1000:1 read ratio favors aggressive cache-aside strategies, whereas write-heavy workloads require write-through or proactive event-driven invalidation."
        },
        {
          "question": "Can we tolerate transient cache loss on node failure?",
          "why": "Cache-aside architectures tolerate transient node outages by repopulating misses from the database, whereas session stores require replication to prevent dropped user sessions."
        },
        {
          "question": "Do clients connect directly to nodes or route through an intermediate proxy?",
          "why": "Smart clients that maintain direct cluster slot mappings eliminate proxy network hops, whereas proxies like Twemproxy simplify client connection pooling at the cost of an extra network hop."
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
        "10 TB logical payload working set, ~10M keys, avg 1 MB/value before per-entry metadata, allocator overhead, replication, and reserved headroom",
        "100M operations/sec peak, with the read/write mix confirmed during requirements",
        "Cache aside pattern from application layer",
        "Eventual consistency acceptable (TTL based freshness)"
      ]
    },
    "probes": [
      {
        "question": "Why consistent hashing with virtual nodes instead of simple modulo?",
        "answer": "Modulo hash(key) % N breaks when N changes because nearly all keys remap, causing a severe cache stampede on the database. In contrast, consistent hashing maps keys and nodes to a 32-bit circular ring spanning 0 to 2^32 - 1, where each key maps to the first node encountered moving clockwise. With a balanced ring, adding or removing a node only remaps roughly 1/N of the keys. Each physical node is assigned 100 to 200 virtual nodes across the ring, which smooths out key distribution and reduces hot nodes caused by uneven hash density. Jump consistent hash serves as an alternative with O(1) memory and minimal remapping. A typical illustrative configuration uses about 150 virtual nodes per physical node. The resulting variance depends on the hash function and vnode placement, so a 5% distribution target should be treated as a sizing objective rather than a universal guarantee.",
        "level": "senior"
      },
      {
        "question": "LRU vs LFU: when should you choose each?",
        "answer": "Least Recently Used (LRU) evicts the item that has not been accessed for the longest duration, making it effective for temporal locality such as session data and recently viewed pages. It executes in O(1) time using a doubly linked list paired with a hash map, though a one-time sequential scan of a large dataset can cause cache pollution by flushing hot data. Least Frequently Used (LFU) evicts keys with the lowest access count, which protects hot items from being evicted by cold one-hit wonders in skewed access patterns. Window TinyLFU (W-TinyLFU) combines an admission filter with an LRU eviction segment to balance both recency and frequency. Choose LRU for general-purpose caching workloads, and pick LFU or W-TinyLFU when access follows a power-law distribution where 20% of keys serve 80% of reads. Track the eviction rate closely. A sustained increase in eviction rate can indicate that the active working set is approaching or exceeding available cache capacity.",
        "level": "senior"
      },
      {
        "question": "How do you prevent a cache stampede when a hot key expires?",
        "answer": "A cache stampede or thundering herd occurs when a high-traffic key expires, causing thousands of concurrent read misses to hit the database simultaneously. The main defenses are probabilistic early expiration with XFetch, distributed mutex locking with SETNX for coordination across application instances, in-process request coalescing with singleflight, background refresh using sliding or non-expiring policies for very hot keys, and a short-lived in-process L1 cache that can absorb up to 80% of hot key reads without a network round trip. A distributed lock coordinates work across instances, while singleflight coalesces identical in-flight requests within one process. Combining the appropriate coordination scope with L1 caching provides robust protection for viral keys.",
        "level": "senior"
      },
      {
        "question": "Compare write through, write behind, and write around.",
        "answer": "Write-through synchronously updates the cache and database during the write operation. The primary cache reflects the write before the operation returns, which provides a stronger consistency model when reads are routed appropriately, at the expense of higher write latency from the extra cache round trip. Write-behind (write-back) updates the cache immediately and flushes updates asynchronously to the database in batches. While this delivers the lowest write latency, it introduces data loss risk if the cache node crashes before flushing, making it best for write-heavy, loss-tolerant metrics and counters. Write-around writes directly to the database while bypassing the cache, allowing data to be loaded on demand during a subsequent read. This prevents cache pollution from write-heavy data that is rarely read again. Most production architectures adopt write-around (cache-aside) for general product data and reserve write-through for critical session state.",
        "level": "senior"
      },
      {
        "question": "When a single key receives 500K reads per second, how do you handle it?",
        "answer": "The hot key problem arises when one popular key maps to a single shard, turning that specific node into a severe bottleneck. A strong mitigation is a local in process cache such as Caffeine or Guava with a short 10 to 30 second TTL, which can absorb over 90% of reads directly on application servers. Key replication can store copies of the hot key across multiple cluster nodes under hashed suffixes such as key:1 through key:N, allowing clients to distribute reads across nodes. Dedicated read only replicas can further distribute reads from the target shard. For counters, split the value into partitioned sub keys such as item:views:0 through item:views:15 and sum them at read time. Static payloads can instead be served through an edge CDN. Detect hot keys with real time sliding window counters and automatically promote keys exceeding 10,000 QPS to in process L1 caching.",
        "level": "staff"
      },
      {
        "question": "What happens when you add a node to the cluster?",
        "answer": "When a new node joins the cluster, it begins with an empty in-memory store. Consistent hashing remaps approximately 1/N of the total keys to this new node, causing these keys to miss until repopulated from the database under cache-aside semantics. During the rebalancing transition, bounded-load consistent hashing prevents the new node from becoming overwhelmed. A controlled pre-warming routine pre-fetches high-frequency keys from the primary store before routing production traffic. Clients update their hash ring or slot mapping via cluster gossip protocols or a configuration coordinator. Expect a temporary 5% to 10% elevation in miss rates during the rebalance window, and avoid adding nodes during peak traffic intervals without prior key warming.",
        "level": "staff"
      },
      {
        "question": "When should you NOT use a distributed cache?",
        "answer": "Distributed caching should be avoided when absolute linearizable consistency is required, such as financial balances or strict inventory reservations, because caching introduces an inevitable staleness window. It is also ineffective when working set size vastly exceeds memory without temporal or spatial access locality, yielding hit ratios below 50% and wasting expensive RAM. Systems that are exclusively write-heavy gain little performance advantage from caching. At lower throughput under 1,000 QPS, relational database connection pooling and read replicas can provide a simpler architecture without distributed cache operational overhead. Finally, active-active multi-datacenter deployments with continuous writes incur cross-region invalidation latency that often outweighs caching gains. As a rule of thumb, deploy a cache when the read-to-write ratio exceeds 10:1, the working set fits comfortably in memory, and the application tolerates bounded eventual consistency within configured TTLs.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Single Redis instance with cache-aside",
        "description": "Application checks Redis, on miss reads the database and populates the cache. Simple TTL eviction manages capacity using allkeys-lru. A single point of failure is acceptable for non critical cached data.",
        "components": [
          "Redis standalone",
          "Cache-aside client library",
          "LRU eviction",
          "TTL per key"
        ],
        "trigger": "Memory usage exceeds single node capacity (256 GB) and horizontal scaling is required."
      },
      {
        "phase": "Phase 2: Sharded cluster with Redis Cluster slots or custom consistent hashing",
        "description": "Use Redis Cluster with its 16,384 hash slots for the standard Redis topology, or custom sharding with a virtual-node consistent hash ring when that routing model is required. Client side routing uses one primary and one replica per shard. Hot key detection is paired with an L1 local cache.",
        "components": [
          "Redis Cluster",
          "Consistent hashing",
          "Shard replication",
          "L1 local cache",
          "Hot key alerts"
        ],
        "trigger": "Hot keys saturate single shards and proactive stampede prevention is necessary."
      },
      {
        "phase": "Phase 3: Multi tier cache hierarchy",
        "description": "L1 in process caching (sub millisecond) backed by L2 regional Redis clusters (1 millisecond network latency) and L3 cross region replicas (50 milliseconds). Probabilistic early refresh prevents stampedes. Write behind can buffer rapid counters, and cache nodes scale dynamically based on memory pressure.",
        "components": [
          "L1 Caffeine",
          "L2 Redis Cluster",
          "L3 cross region replica",
          "XFetch refresh",
          "Autoscaling"
        ],
        "trigger": "Multi region latency exceeds 5ms p99 for cache hits and cross region database reads become unacceptable."
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Cache hit ratio",
          "target": "> 95%",
          "rationale": "Sustained hit ratios below 90% cause read queries to saturate the primary database."
        },
        {
          "metric": "Get p99 latency",
          "target": "< 2ms",
          "rationale": "The cache layer must consistently respond faster than underlying database lookups, which typically require 10 to 50 milliseconds."
        },
        {
          "metric": "Availability",
          "target": "99.9%",
          "rationale": "Fallback reads to the database are permissible during transient node recovery because caching primarily optimizes latency rather than serving as the system of record."
        },
        {
          "metric": "Eviction rate",
          "target": "< 50/sec sustained",
          "rationale": "A sustained high eviction rate indicates that the active working set exceeds provisioned RAM capacity."
        }
      ],
      "incidents": [
        {
          "scenario": "Cache cluster failover during traffic spike",
          "detection": "Hit ratio drops from 95% to 20%, database QPS surges to 10x normal, and p99 latency exceeds 500ms.",
          "mitigation": "Activate emergency mode in the local L1 cache by extending TTLs to 5 minutes, rate-limit outbound database queries, pre-warm the top 10,000 keys from persistent storage, and scale database read replicas."
        },
        {
          "scenario": "Hot key causes single shard CPU 100%",
          "detection": "Per-shard CPU saturation where a single key exceeds 100K QPS while sibling shards remain idle.",
          "mitigation": "Promote the hot key to local in-process L1 caching, partition the key across multiple sub-keys, attach read replicas to the saturated shard, and alert on-call engineers for manual key replication."
        },
        {
          "scenario": "Memory exhaustion triggers mass eviction",
          "detection": "Eviction rate exceeds 1,000 per second accompanied by a hit ratio collapse and elevated query latency.",
          "mitigation": "Increase maxmemory or provision additional nodes, identify memory anomalies using MEMORY USAGE, enforce tighter TTLs on low-priority keys, and configure eviction policies to discard volatile keys first."
        }
      ],
      "costDrivers": [
        "RAM: 10 TB logical working set x $4/GB/month ≈ $40K/month before replication, allocator overhead, and headroom. The physical production footprint is higher once those factors are included.",
        "Cross-AZ network bandwidth for replication, which scales proportionally with write QPS.",
        "Database read costs incurred when cache misses occur, which can exceed direct cache infrastructure expenses under depressed hit ratios."
      ],
      "multiRegion": "Cache clusters operate regional-first without synchronous cross-region coherence because distributed coordination across regions is too expensive. Each cloud region runs an independent cluster where cache-aside logic repopulates items from regional database replicas. Global hot keys rely on edge CDNs or regional read replicas with a 60-second TTL. Invalidation events publish to regional pub/sub channels rather than requiring blocking global synchronization."
    }
  },
  title: "Design a Distributed Cache (Redis / Memcached)",
  order: 27,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Start by clarifying whether the system requires basic string key-value semantics or structured collections, TTL expiration, eviction policies, and replication guarantees:
          </p>
          <ul>
            <li><code>PUT(key, value, TTL)</code>: Store a key-value pair with an optional time-to-live duration.</li>
            <li><code>GET(key)</code>: Retrieve the value associated with a key, returning null if the key is absent or expired.</li>
            <li><code>DELETE(key)</code>: Explicitly remove a key-value pair from storage.</li>
            <li>Support configurable <strong>eviction policies</strong> including LRU, LFU, FIFO, and Random.</li>
            <li>Support structured <strong>data types</strong> beyond raw strings, including hashes, lists, sets, and sorted sets.</li>
            <li>Support per-key <strong>TTL and expiration</strong> with active and passive cleanup.</li>
            <li>Support <strong>atomic primitives</strong> such as increment, decrement, and compare-and-swap.</li>
            <li>Distribute keys across multiple nodes for horizontal scalability and high availability.</li>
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
          <p>
            Interviewers prioritize sub-millisecond latency, hit ratio stability, and partition tolerance. Establish consistent hashing for shard placement and an eviction strategy early in the discussion:
          </p>
          <ul>
            <li><strong>Ultra-Low Latency</strong>: Sub-millisecond p99 latency (&lt; 1 ms) for in-memory read and write operations.</li>
            <li><strong>High Throughput</strong>: 1M+ operations per second per node through connection pooling and pipelining.</li>
            <li><strong>High Availability</strong>: Survive single-node and rack failures without total cache loss via automated replica failover.</li>
            <li><strong>Horizontal Scalability</strong>: Dynamically add nodes with minimal key redistribution to scale memory capacity.</li>
            <li><strong>Eventual Consistency</strong>: Bounded eventual consistency across replicas under best-effort cache semantics.</li>
            <li><strong>Memory Efficiency</strong>: Maximize usable payload density per gigabyte of RAM using optimized memory allocators.</li>
            <li><strong>Partition Behavior</strong>: Keep failures isolated and avoid cascading overload, while making stale or unavailable reads explicit during network partitions.</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: <CapacityTable rows={capacityRows} />,
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              In the room: default to cache-aside (lazy loading) unless your interviewer specifically requests write-through or write-behind semantics.
            </p>
          </div>
          <p>
            Walk your interviewer through the architecture following the client request path. Application servers route keys using the configured sharding scheme. Custom sharding can use consistent hashing, while Redis Cluster uses its deterministic hash slot mapping. Each shard replicates state asynchronously to replicas for high availability, allowing reads to scale across replicas while writes target the primary. When memory reaches provisioned capacity, an eviction policy such as LRU discards cold entries, while background timers expire entries based on TTL without requiring explicit delete calls.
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

          <section>
            <h3>L1: In-Process Cache (Caffeine / Guava)</h3>
            <p>
              An in-process L1 cache absorbs extreme read spikes directly inside application heap memory, eliminating network latency before requests reach a distributed Redis cluster. Multi-level caching, sharding, and eviction form the foundational mechanisms that interviewers examine.
            </p>
            <ul>
              <li><strong>Zero-Hop Latency</strong>: Embedded directly within each application server JVM or process memory, delivering sub-0.1ms latency without network hops.</li>
              <li><strong>Memory Footprint</strong>: Approximately 100 MB per instance to ensure cache allocations do not exhaust JVM heap or trigger garbage collection pauses.</li>
              <li><strong>Bounded TTL</strong>: Short durations of 10 to 30 seconds limit staleness because the L1 cache does not receive synchronized push invalidations from Redis.</li>
              <li><strong>Eviction Strategy</strong>: Window TinyLFU (used by Caffeine) maintains near-optimal hit ratios and outperforms classic LRU for skewed access patterns.</li>
              <li><strong>Use Cases</strong>: Highest-frequency keys including dynamic configuration flags, active user sessions, and viral product catalog entries.</li>
              <li><strong>Architectural Trade-off</strong>: Each application server maintains an isolated L1 cache, meaning updates can leave different instances returning divergent values until the short TTL expires. This eventual consistency is acceptable for read-heavy catalog data, but unsuitable for linearizable data models.</li>
            </ul>
            <p>The request flow proceeds through the cache tiers:</p>
            <FlowList
              items={[
                { title: "Check L1 in-process cache", children: "On hit, return the value immediately (< 0.1ms)." },
                { title: "On L1 miss, check L2 distributed cache (Redis)", children: "On hit, return the value and backfill L1 (< 1ms)." },
                { title: "On L2 miss, read from primary database", children: "Return the value, populate L2, and backfill L1 (5-50ms)." },
              ]}
            />
          </section>

          <section>
            <h3>Cache Client Library</h3>
            <p>
              Sub-millisecond read SLOs require an intelligent client library. Embedded directly within each application process, the client manages sharded routing, connection pooling, compression, and circuit breaking without proxy hops.
            </p>
            <ul>
              <li><strong>Hash Slot Routing</strong>: For Redis Cluster, computes <code>CRC16(key) % 16384</code>, looks up the target node in its cached slot map, and transmits requests directly to the responsible master shard without proxy overhead. Custom consistent hashing deployments instead use the configured hash ring.</li>
              <li><strong>Slot Map Cache</strong>: Stores the complete cluster slot-to-node topology in application memory, refreshing the table automatically upon receiving <code>MOVED</code> redirects or via periodic 60-second polling.</li>
              <li><strong>Connection Pooling</strong>: Maintains persistent TCP socket pools of 10 to 20 connections per cache node, avoiding recurring TCP handshake and TLS negotiation overhead.</li>
              <li><strong>Pipelining</strong>: Batches multiple commands into a single network round trip, reducing per-command overhead and network round trips during batch lookups.</li>
              <li><strong>Compression</strong>: Automatically compresses payloads larger than 1 KB with LZ4 prior to transmission, reducing memory footprint and network bandwidth transparently.</li>
              <li><strong>Circuit Breaker</strong>: Isolates failing nodes when five consecutive health checks fail, halting outbound requests to that instance for 30 seconds and falling back to the primary database or stale L1 data to prevent cascading thread starvation.</li>
              <li><strong>Timeouts and Retries</strong>: Enforces a strict 2ms request timeout with a single retry, ensuring a lagging cache node does not block client threads.</li>
            </ul>
          </section>

          <section>
            <h3>Consistent Hashing: Data Distribution</h3>
            <p>
              Consistent hashing organizes keys and nodes onto a circular identifier ring, ensuring that scaling the cluster up or down reallocates only a minimal fraction of the total keys.
            </p>

            <h4>Why Simple Modulo Hashing Fails</h4>
            <p>
              Using naive modulo hashing where <code>node = hash(key) % N</code> causes nearly every key to remap whenever the cluster size <code>N</code> changes. Adding or removing even a single node invalidates approximately <code>(N - 1) / N</code> of cached entries, triggering a catastrophic cache miss storm that overwhelms the primary database.
            </p>

            <h4>Consistent Hashing Architecture</h4>
            <p>
              Consistent hashing projects both keys and physical nodes onto a continuous 32-bit circular ring spanning <code>0</code> to <code>2^32 - 1</code>. Each key is assigned to the first node encountered moving clockwise from its hashed position. When a new node joins, it only assumes responsibility for keys located between itself and its immediate counterclockwise predecessor, which limits key remapping to roughly <code>1/N</code> of the total keyspace. Similarly, when a node is removed or fails, only its local keys migrate to its clockwise neighbor, leaving the remainder of the cluster undisturbed.
            </p>

            <h4>Virtual Nodes (Vnodes)</h4>
            <p>
              To prevent hash skew where uneven node distribution creates hot shards, each physical node is assigned 100 to 200 virtual node positions distributed evenly across the ring. Virtual nodes smooth out key density across the cluster, ensuring that when a physical host fails, its workload disperses across multiple surviving servers rather than concentrating onto a single neighbor.
            </p>
            <ContentTable
              caption="Ring positions"
              headers={["Virtual node", "Position"]}
              rows={[
                { vnode: "vnode_A1", position: "1000" },
                { vnode: "vnode_B1", position: "2500" },
                { vnode: "vnode_A2", position: "5000" },
                { vnode: "vnode_C1", position: "6000" },
                { vnode: "vnode_B2", position: "7500" },
                { vnode: "vnode_C2", position: "9000" },
              ]}
            />
            <p>Key <code>user:123</code> hashes to 3000 and is assigned to <code>vnode_A2</code> at position 5000.</p>
          </section>

          <section>
            <h3>In-Memory Storage Engine and Layout</h3>
            <p>
              Each cache shard maintains an in-memory hash table providing average O(1) time complexity for lookups, inserts, and deletes, paired with specialized memory allocators to prevent fragmentation under continuous write churn.
            </p>

            <h4>Core Storage Engine</h4>
            <p>
              The primary storage layer operates like an optimized C++ hash table (such as <code>std::unordered_map</code>). High-throughput hash functions like MurmurHash3 or xxHash minimize collision probability across keys. Collisions are resolved through separate chaining with linked lists or open addressing with Robin Hood hashing. To prevent latency spikes during table resizing, progressive incremental rehashing migrates entries across two internal tables in small increments when the load factor exceeds 0.75.
            </p>

            <h4>Memory Layout Optimization</h4>
            <p>
              Continuous allocation and deallocation of variable-length cache values can cause severe external memory fragmentation, leading to premature out-of-memory errors despite free RAM. Systems employ specialized allocators to maintain high payload density:
            </p>
            <ul>
              <li><strong>Slab Allocator (Memcached Approach)</strong>: Pre-allocates fixed 1 MB memory pages partitioned into uniform chunk classes (such as 64B, 128B, 256B, 512B, 1KB, up to 1 MB), placing each entry into the smallest fitting chunk class to eliminate external fragmentation.</li>
              <li><strong>Jemalloc (Redis Approach)</strong>: Utilizes an advanced general-purpose memory allocator with multiple memory arenas and fine-grained size bins, minimizing fragmentation while dynamically adapting to variable-length payloads without rigid chunk boundaries.</li>
            </ul>
          </section>

          <section>
            <h3>Eviction Policies and Lifecycle Management</h3>
            <p>
              When memory reaches provisioned capacity limits, an eviction policy determines which keys to discard to accommodate incoming writes. Selecting the right policy directly governs hit ratio stability under skewed or shifting access distributions.
            </p>

            <h4>Least Recently Used (LRU)</h4>
            <p>
              LRU evicts the entry that has gone unaccessed for the longest duration, optimizing for strong temporal locality where recently referenced data is likely to be queried again.
            </p>
            <ul>
              <li><strong>Data Structure</strong>: Combines an O(1) hash map with a doubly linked list tracking access order.</li>
              <li><strong>Read Updates</strong>: On a successful <code>GET</code>, the corresponding node is unlinked and spliced to the head of the doubly linked list.</li>
              <li><strong>Eviction Execution</strong>: When memory is exhausted, the tail node representing the stalest key is evicted in O(1) time.</li>
            </ul>

            <h4>Approximated LRU (Redis Approach)</h4>
            <p>
              Strict LRU requires 16 bytes of pointer metadata (prev and next) per entry, which consumes gigabytes of RAM across hundreds of millions of keys. Redis avoids this overhead through probabilistic sampling:
            </p>
            <ul>
              <li><strong>Sampling Algorithm</strong>: When memory exceeds <code>maxmemory</code>, the engine samples a configurable number of random keys (typically 5) and evicts the candidate with the longest idle time.</li>
              <li><strong>Memory Efficiency</strong>: Sampling eliminates explicit linked-list pointers while approximating true LRU behavior within a few percentage points of accuracy.</li>
            </ul>

            <h4>Least Frequently Used (LFU)</h4>
            <p>
              LFU evicts keys with the lowest cumulative access frequency, making it ideal for power-law workloads where 20% of catalog keys drive 80% of read traffic. Unlike LRU, a one-off sequential table scan will not flush established hot keys from memory. Redis implements LFU using an 8-bit Morris logarithmic counter paired with configurable exponential decay, allowing historical popularity to decrease gradually so older items do not occupy cache memory indefinitely.
            </p>

            <h4>TTL-Based Expiration</h4>
            <p>
              Keys with an explicit time-to-live are reclaimed through a complementary pair of passive and active expiration mechanisms:
            </p>
            <ul>
              <li><strong>Passive Expiration</strong>: Evaluates key expiration during read lookups, immediately deleting the expired record and returning a cache miss.</li>
              <li><strong>Active Expiration</strong>: A background timer periodically samples a random batch of volatile keys (such as 20 keys ten times per second) and purges expired entries to reclaim RAM before client queries occur.</li>
            </ul>
          </section>

          <section>
            <h3>Replication and Failover Architecture</h3>
            <p>
              Replication decouples read scaling from write throughput while protecting cache availability during physical hardware failures.
            </p>

            <h4>Cluster Replication Model</h4>
            <p>
              Each primary shard coordinates with one or more asynchronous read replicas. Writes are executed on the primary shard and acknowledged immediately to preserve sub-millisecond latency, after which modifications stream asynchronously to replicas. Reads target the primary by default to ensure read-your-writes consistency, while read replicas can absorb offloaded queries for workloads that tolerate replication lag.
            </p>
            <ul>
              <li><strong>Heartbeat Failure Detection</strong>: Shards exchange periodic gossip heartbeats to monitor node health and detect network partitions.</li>
              <li><strong>Automated Replica Promotion</strong>: When a primary fails to respond within the configured timeout, surviving peers conduct an election to promote an eligible replica with the highest replication offset to primary status.</li>
              <li><strong>Consistency Trade-off</strong>: Because replication operates asynchronously, an acknowledged write can be lost if the primary crashes before streaming updates to its replicas. In caching architectures, this brief window of data loss is acceptable because missing entries are backfilled on demand from the database.</li>
            </ul>
          </section>

          <section>
            <h3>Cache Coherence and Stale Write Protection</h3>
            <p>
              Cache-aside invalidation can race with concurrent reads when a database update and a cache refill execute concurrently. To maintain coherence, the application commits the database modification before invalidating the cached entry, and incorporates version numbers or monotonic timestamps into cache values. When refilling the cache after a miss, the client verifies that the database version is newer than the currently cached version before writing. For enterprise architectures requiring durable invalidation propagation across distributed regions, a transactional outbox or Change Data Capture (CDC) pipeline publishes versioned invalidation events to Kafka, providing durable and replayable delivery across cache clusters. If network delivery is delayed, the configured TTL bounds normal cache lifetime, subject to the cache expiration and serving policy.
            </p>
            <ul>
              <li><strong>Commit-First Invalidation</strong>: Commit the primary database transaction before issuing cache invalidation requests to prevent premature cache repopulation with old data.</li>
              <li><strong>Versioned Refill Guard</strong>: Attach version numbers to cached payloads to reject refill attempts where a slow concurrent read could overwrite newer committed data.</li>
              <li><strong>Durable Invalidation Streaming</strong>: Propagate invalidation notices through an asynchronous change stream or CDC pipeline to provide durable and replayable delivery across regional cache clusters.</li>
              <li><strong>Bounded TTL Fallback</strong>: Enforce an upper bound on cache lifespan so uninvalidated entries eventually expire even if network partitions interrupt pub/sub invalidation events.</li>
            </ul>
          </section>

          <section>
            <h3>Cluster Architecture (Redis Cluster Hash Slots)</h3>
            <p>
              Redis Cluster partitions the keyspace across 16,384 deterministic hash slots, providing clients with predictable routing across independent master shards without requiring a centralized proxy layer. This deterministic slot model contrasts with consistent hashing rings used by Memcached and Twemproxy topologies.
            </p>
            <ul>
              <li><strong>Deterministic Hash Slots</strong>: The cluster divides the keyspace into 16,384 discrete slots distributed evenly across primary nodes. Clients compute <code>CRC16(key) % 16384</code> to identify the responsible slot.</li>
              <li><strong>Explicit Slot Allocation</strong>: Each primary master owns an assigned range of slots (for example, Node A manages slots 0 to 5,460, Node B manages 5,461 to 10,922, and Node C manages 10,923 to 16,383).</li>
              <li><strong>Direct Client Routing</strong>: Smart client libraries cache the slot-to-node mapping locally, transmitting commands directly to the target primary socket without intermediary hops.</li>
              <li><strong>MOVED Redirect Protocol</strong>: During cluster rebalancing or node migration, a contacted node that no longer owns the requested slot returns a <code>MOVED slot target_ip:port</code> response, instructing the client to execute the command on the new node and update its internal slot table.</li>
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
          <section>
            <h3>Core Cache Operations</h3>
            <p>
              The client interface exposes key-value primitives and atomic operations, establishing clean domain contracts for application developers:
            </p>
            <CodeBlock language="typescript" code={`export type CacheValue = string | Uint8Array;

export interface PutOptions {
  ttlSeconds?: number;
  nx?: boolean; // Set only if key does not already exist
  xx?: boolean; // Set only if key already exists
}

export interface CacheClient {
  // Retrieve value by key, returning null if the key is missing or expired
  get(key: string): Promise<CacheValue | null>;

  // Store a key-value pair with optional time-to-live and condition flags
  put(key: string, value: CacheValue, options?: PutOptions): Promise<boolean>;

  // Explicitly delete a key, returning true if removed or false if absent
  delete(key: string): Promise<boolean>;

  // Atomically increment an integer counter by step (default 1)
  incr(key: string, step?: number): Promise<number>;

  // Atomically decrement an integer counter by step (default 1)
  decr(key: string, step?: number): Promise<number>;

  // Compare-and-swap: update key to newValue only if current value matches expectedValue
  cas(key: string, expectedValue: CacheValue, newValue: CacheValue): Promise<boolean>;
}`} />
          </section>
          <section>
            <h3>Data Structure Operations (Redis-Compatible)</h3>
            <p>
              Rich collections support complex access patterns including dictionaries, queues, unique sets, and sorted priority rankings:
            </p>
            <CodeBlock language="typescript" code={`export interface RedisDataStructures {
  // Hash operations: set field value, retrieve field, or fetch all fields
  hset(key: string, field: string, value: string): Promise<number>;
  hget(key: string, field: string): Promise<string | null>;
  hgetall(key: string): Promise<Record<string, string>>;

  // List operations: push to head, pop from tail, or slice index range
  lpush(key: string, ...values: string[]): Promise<number>;
  rpop(key: string): Promise<string | null>;
  lrange(key: string, start: number, stop: number): Promise<string[]>;

  // Set operations: add members, retrieve all members, or test membership
  sadd(key: string, ...members: string[]): Promise<number>;
  smembers(key: string): Promise<string[]>;
  sismember(key: string, member: string): Promise<boolean>;

  // Sorted Set operations: add member with score, range by rank, range by score
  zadd(key: string, score: number, member: string): Promise<number>;
  zrange(key: string, start: number, stop: number): Promise<string[]>;
  zrangebyscore(key: string, min: number, max: number): Promise<string[]>;
}`} />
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
          <section>
            <h3>In-Memory Entry Structure</h3>
            <p>
              In-memory cache entries store raw values alongside eviction metadata, timestamp tracking, and doubly linked list pointers:
            </p>
            <CodeBlock language="c" code={`struct CacheEntry {
    char *key;              // pointer to key string
    char *value;            // pointer to value (or embedded for small values)
    uint32_t key_length;    // 4 bytes
    uint32_t value_length;  // 4 bytes
    uint64_t expiry;        // 8 bytes (Unix timestamp, 0 = no expiry)
    uint64_t last_access;   // 8 bytes (for LRU tracking)
    uint8_t  lfu_counter;   // 1 byte (logarithmic frequency counter)
    struct CacheEntry *prev; // 8 bytes (LRU linked list previous pointer)
    struct CacheEntry *next; // 8 bytes (LRU linked list next pointer)
    // Logical metadata footprint: ~50 bytes before alignment and allocator overhead
};`} />
          </section>
          <section>
            <h3>Slab Allocator (Memcached)</h3>
            <p>
              Memcached organizes memory into pre-allocated slab pages divided into uniform chunk sizes to eliminate external heap fragmentation:
            </p>
            <ContentTable
              headers={["Slab class", "Chunk size", "Allocation"]}
              rows={[
                { class: "Class 1", size: "64-byte chunks", allocation: "Allocated for values <= 64 bytes" },
                { class: "Class 2", size: "128-byte chunks", allocation: "Allocated for values <= 128 bytes" },
                { class: "Class 3", size: "256-byte chunks", allocation: "Allocated for values <= 256 bytes" },
                { class: "Class 4", size: "512-byte chunks", allocation: "Allocated for values <= 512 bytes" },
                { class: "Class 5", size: "1 KB chunks", allocation: "Allocated for values <= 1024 bytes" },
                { class: "...", size: "...", allocation: "..." },
                { class: "Class 20", size: "1 MB chunks", allocation: "Maximum single-item cache payload" },
              ]}
            />
            <p>Each slab page is 1 MB, divided into uniform chunks of the corresponding class size.</p>
          </section>
          <section>
            <h3>Cluster Slot Mapping</h3>
            <p>
              Redis Cluster assigns 16,384 slots across master instances with asynchronous replication to dedicated secondary nodes:
            </p>
            <ContentTable
              headers={["Slot Range", "Master Node", "Replica Node"]}
              rows={[
                { range: "0 - 5460", master: "Node A", replica: "Node A'" },
                { range: "5461 - 10922", master: "Node B", replica: "Node B'" },
                { range: "10923 - 16383", master: "Node C", replica: "Node C'" },
              ]}
            />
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
          <p>
            Resilience mechanisms protect the underlying database from cache stampedes, isolate hot keys, and automate replica promotion during host outages:
          </p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftRows}
          />

          <section>
            <h3>Cache Invalidation Strategies</h3>
            <p>
              Selecting the right invalidation mechanism balances data freshness against write latency and recovery complexity:
            </p>
            <ContentTable
              headers={["Strategy", "Mechanism", "When to Use"]}
              rows={invalidationRows}
            />
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>
            Advanced production considerations cover cache warming, operational monitoring, multi-level hierarchy, and resilience against systemic failure modes.
          </p>

          <section>
            <h3>Cache Warming Strategies</h3>
            <p>
              Pre-populating cache instances before routing live user traffic prevents cold-start latency surges and avoids immediate database stampedes.
            </p>
            <ul>
              <li><strong>Deployment Warming</strong>: Pre-populate the cache with the top 1,000 to 10,000 most accessed keys identified from access query logs prior to routing user traffic.</li>
              <li><strong>Lazy Warming</strong>: Allow the cache to populate organically from database misses, accepting a temporary cold-start latency elevation.</li>
              <li><strong>Hybrid Warming</strong>: Proactively warm business-critical catalog and configuration keys while allowing the long tail of low-frequency items to populate lazily.</li>
            </ul>
          </section>

          <section>
            <h3>Monitoring and Telemetry</h3>
            <p>
              Comprehensive operational metrics ensure early detection of working set growth, allocator fragmentation, and replication lag:
            </p>
            <ul>
              <li><strong>Hit Ratio</strong>: Target &gt; 95%, computed as <code>hits / (hits + misses)</code>. Sustained drops below 90% indicate a working set shift, premature eviction, or cache key fragmentation.</li>
              <li><strong>Memory Utilization</strong>: Track memory consumption per node and per slab class to spot fragmentation early.</li>
              <li><strong>Eviction Rate</strong>: A sustained increase in eviction rate indicates that the working set is approaching or exceeding provisioned cache capacity or that TTL policies need adjustment.</li>
              <li><strong>Latency Percentiles</strong>: Monitor p50, p95, and p99 latencies independently for GET, PUT, and batch pipelined commands.</li>
              <li><strong>Connection Saturation</strong>: Track active client TCP socket counts per node to ensure connection pools do not exhaust file descriptors.</li>
              <li><strong>Replication Lag</strong>: Measure the time delta between master write completion and replica offset acknowledgment.</li>
            </ul>
          </section>

          <section>
            <h3>Redis vs. Memcached Architecture</h3>
            <p>
              Contrasting Redis and Memcached helps engineering teams balance rich collection data structures against lightweight multi-threaded concurrency:
            </p>
            <ContentTable
              headers={["Feature", "Redis", "Memcached"]}
              rows={redisVsMemcachedRows}
            />
          </section>

          <section>
            <h3>Multi-Level Caching Tiers</h3>
            <p>
              Layered caching tiers balance latency and capacity across process memory, distributed nodes, and persistent storage:
            </p>
            <ContentTable
              headers={["Tier", "Technology", "Latency", "Allocation"]}
              rows={[
                { tier: "Tier 1", technology: "In-Process Cache: Caffeine/Guava", latency: "< 0.1 ms", allocation: "~100 MB heap allocation" },
                { tier: "Tier 2", technology: "Distributed Cache: Redis Cluster", latency: "~1-5 ms", allocation: "~10-100 GB RAM allocation" },
                { tier: "Tier 3", technology: "Edge Delivery: Regional CDN", latency: "~10-50 ms", allocation: "n/a" },
                { tier: "Tier 4", technology: "Primary Persistent Store: Database", latency: "~10-100 ms", allocation: "n/a" },
              ]}
            />
          </section>

          <section>
            <h3>Cache Penetration, Breakdown, and Avalanche</h3>
            <p>
              Recognizing the classic cache failure modes prevents severe downstream database overload during peak load:
            </p>
            <ContentTable
              headers={["Problem", "Description", "Solution"]}
              rows={failureTrinityRows}
            />
          </section>

          <section>
            <h3>Cluster Sizing Math</h3>
            <p>
              Worked example for a smaller custom consistent hashing deployment: a 500 GB working set provisioned across nodes with 16 GB of RAM requires 32 nodes at 100% memory utilization. Targeting 70% usable memory to preserve 30% headroom scales the requirement to approximately 46 primary shards. Deploying two replicas per primary shard yields 46 x 3 = 138 Redis instances (replication factor 3). A typical configuration might provision 150 virtual nodes per physical instance. The observed distribution variance depends on hash quality and vnode placement, so the ±5% figure should be treated as an illustrative sizing target rather than a universal guarantee. A single shard failure remaps roughly 1/46 of the key space before the replacement topology stabilizes. Redis Cluster instead rebalances its 16,384 hash slots rather than using this virtual-node calculation.
            </p>
          </section>

          <section>
            <h3>Related Problems and Core Concepts</h3>
            <p>
              In-memory storage and partition routing connect directly to{" "}
              <Link prefetch={false} href="/system-design/problems/03-key-value-store" className="content-internal-link">
                Key-Value Store
              </Link>{" "}
              and{" "}
              <Link prefetch={false} href="/system-design/problems/02-api-rate-limiter" className="content-internal-link">
                API Rate Limiter
              </Link>.
              Distributed coordination primitives and lock acquisition mechanisms are explored in{" "}
              <Link prefetch={false} href="/system-design/problems/29-distributed-lock-manager" className="content-internal-link">
                Distributed Lock Manager
              </Link>.
              Handling extreme hot key concurrency during traffic surges is covered in{" "}
              <Link prefetch={false} href="/system-design/problems/68-flash-sale-system" className="content-internal-link">
                Flash Sale System
              </Link>{" "}
              and{" "}
              <Link prefetch={false} href="/system-design/problems/42-like-count-high-profile" className="content-internal-link">
                Like Counter for High-Profile Posts
              </Link>.
              To master the architectural foundations, review{" "}
              <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">
                Caching Patterns and Invalidation
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">
                Redis Patterns for Interview Systems
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">
                Consistent Hashing
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">
                Replication, Failover, and Leader Election
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/26-bloom-filter" className="content-internal-link">
                Bloom Filter
              </Link>, and{" "}
              <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">
                System Design Interview Patterns
              </Link>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50 and arch75 depth unless interviewing for a staff-level role.</p>
                <ul className="minute-cut-list">
                  <li>Functional and non-functional requirements and cache-aside baseline (3 min)</li>
                  <li>Cache-aside vs write-through trade offs (5 min)</li>
                  <li>Consistent hashing for shard placement (6 min)</li>
                  <li>LRU eviction and TTL expiration policies (5 min)</li>
                  <li>Multi-level cache hierarchy with L1 in-process plus Redis (6 min)</li>
                </ul>
              </li>
              <li>Default to cache-aside (lazy loading) as detailed in <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link>, because it represents the most battle-tested pattern and simplifies failure recovery.</li>
              <li>Walk through the failure trinity of cache penetration, cache breakdown, and cache avalanche, pairing each failure mode with its concrete mitigation such as <Link prefetch={false} href="/system-design/core-concepts/26-bloom-filter" className="content-internal-link">Bloom filters</Link>, singleflight request coalescing, and randomized TTL jitter.</li>
              <li>Explain shard placement using <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent Hashing</Link> with virtual nodes so adding or removing cluster instances minimizes key remapping to approximately 1/N of total entries.</li>
              <li>Select an eviction policy such as LRU for general workloads or W-TinyLFU for skewed power-law distributions, state a clear target hit ratio above 95%, and monitor eviction rates to detect when working sets outgrow memory.</li>
              <li>Design a layered multi-level cache hierarchy progressing from an in-process L1 cache (sub-0.1ms) to a distributed L2 Redis cluster (1ms) and an <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">edge CDN</Link> (10 to 50ms) before hitting the primary database (10 to 100ms), citing latency expectations at each tier.</li>
              <li>Compare Redis and Memcached across data structures, thread concurrency models, memory efficiency, and native replication, guiding your selection based on concrete engineering requirements rather than hype.</li>
              <li>Discuss cache warming on deploy to avoid cold-start latency spikes that trigger avalanches.</li>
              <li>Address the common pitfall of assigning identical TTLs to millions of keys, which causes synchronized expirations that stampede the database.</li>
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
          <p>
            Interview discussions frequently evaluate write strategies, concurrency threading models, sharding schemes, eviction dynamics, cache warming, and thundering herd mitigations. Defend each architectural choice based on concrete operational characteristics.
          </p>

          <section>
            <h3>Write-Through vs Write-Behind vs Cache-Aside: The Critical Pattern Choice</h3>
            <p>
              Selecting how writes interact with cache and persistent storage represents the central architectural choice in cache system design:
            </p>
            <h4>Cache-Aside (Lazy Loading) ⭐ (Most Common)</h4>
            <p>
              <strong>Read:</strong> The app checks cache, and on a miss reads the DB, writes to cache, and returns the value. <strong>Write:</strong> The app writes to the DB, then invalidates the cache entry or relies on TTL expiration.
            </p>
            <ul>
              <li>✓ Simple to implement and maintain.</li>
              <li>✓ Only requested data is cached (no unused records consuming memory).</li>
              <li>✓ Cache failure doesn&apos;t prevent reads, although fallback reads are slower.</li>
              <li>✗ First request is always a cache miss (cold-start penalty).</li>
              <li>✗ Data can become temporarily stale if DB updates occur without prompt invalidation.</li>
            </ul>
            <p><strong>Best for:</strong> General purpose caching across the majority of web applications.</p>

            <h4>Write-Through</h4>
            <p>
              <strong>Write:</strong> The app writes to cache, which synchronously writes to the DB before returning. <strong>Read:</strong> Requests are served directly from cache when it reflects the latest committed state.
            </p>
            <ul>
              <li>✓ Cache reflects the committed write before the operation returns when the cache is the write path.</li>
              <li>✓ Read operations are consistently fast.</li>
              <li>✗ Every write incurs extra latency from cache and DB operations.</li>
              <li>✗ Newly written data may never be read, wasting cache capacity.</li>
            </ul>
            <p><strong>Best for:</strong> Read-heavy workloads that need a stronger consistency model and can tolerate higher write latency.</p>

            <h4>Write-Behind (Write-Back)</h4>
            <p><strong>Write:</strong> The app writes to cache, returns immediately, and the cache flushes asynchronously to the DB.</p>
            <ul>
              <li>✓ Lowest write latency (acknowledges as soon as memory write succeeds).</li>
              <li>✓ Can batch DB writes (1000 cache writes aggregated into 1 bulk DB insert).</li>
              <li>✗ DATA LOSS risk: if cache crashes before async flush, uncommitted updates are lost.</li>
              <li>✗ Complex failure recovery and dual-write reconciliation.</li>
            </ul>
            <p><strong>Best for:</strong> Write-heavy workloads where minor data loss is acceptable (activity counters, view metrics).</p>

            <h4>Read-Through</h4>
            <p>
              <strong>Read:</strong> The app reads from cache, which auto-fetches from the DB on a miss and returns the value. This is similar to cache-aside, but the cache layer encapsulates the DB fetch logic.
            </p>
            <ul>
              <li>✓ Application client code is simplified.</li>
              <li>✗ Cache layer must maintain DB connection drivers and query logic (tight coupling).</li>
            </ul>
          </section>

          <section>
            <h3>Why Redis Performs Well With a Mostly Single-Threaded Command Path</h3>
            <p>
              A common intuition is that multi-threaded systems are always faster. For in-memory key-value stores, a single-threaded command path eliminates lock synchronization and thread context switching, which can otherwise exceed the 100-nanosecond cost of DRAM lookups:
            </p>
            <p>
              The intuition that <strong>&quot;more threads must always be faster&quot;</strong> is misleading. For many in memory key value workloads, a mostly single threaded data path can be very effective.
            </p>
            <FlowList
              items={[
                {
                  title: "No lock contention",
                  children: "Multi-threaded hash maps require synchronization (mutexes, spinlocks, CAS). Lock contention at 1M operations/sec creates massive CPU thrashing. Redis avoids mutex contention in its core single threaded command path.",
                },
                {
                  title: "In-memory access is ultra-fast",
                  children: "A GET/SET in DRAM takes ~100 nanoseconds. Thread context switching costs ~1,000 nanoseconds. At in memory speeds, thread scheduling overhead can exceed the actual data lookup cost.",
                },
                {
                  title: "Network I/O is the bottleneck, not CPU core execution",
                  children: "Parsing a network packet takes ~1 microsecond. The in-memory dictionary lookup takes ~100 nanoseconds. In this illustrative network bound workload, the CPU core can remain idle for over 85% of the time while waiting on socket buffers.",
                },
              ]}
            />
            <p>
              The <strong>Redis 6.0+ hybrid approach</strong> retains mostly single-threaded command execution, but offloads network socket I/O to background I/O worker threads. This unlocks multi-core network throughput without introducing locking overhead.
            </p>
            <p>Multi-threading helps in these cases, giving Memcached an advantage:</p>
            <ul>
              <li><strong>Very large values (&gt; 1 KB)</strong>: CPU time for serialization and payload copying becomes significant.</li>
              <li><strong>Very high concurrent connection counts (&gt; 100K)</strong>: Dedicated I/O worker pools handle socket scaling.</li>
              <li><strong>Pure string GET/SET operations</strong>: No complex data structures, keeping locking overhead minimal.</li>
            </ul>
          </section>

          <section>
            <h3>Consistent Hashing: Why It Is Non-Negotiable</h3>
            <p>
              Modulo hashing causes catastrophic key redistribution when cluster topology changes. Consistent hashing bounds key movement to roughly 1/N of the keyspace, preventing database collapse during cluster scaling:
            </p>
            <h4>Without consistent hashing: simple modulo hashing</h4>
            <Formula>{String.raw`\text{node} = \operatorname{hash}(\text{key}) \bmod N`}</Formula>
            <p>
              With <code>N = 3</code> servers, key <code>user:123</code> with hash 7 maps to <code>7 % 3 = 1</code> (Server 1). After adding a 4th server (<code>N = 4</code>), the same key maps to <code>7 % 4 = 3</code> (Server 3, remapped).
            </p>
            <p>
              The result is that ~75% of all keys are remapped, triggering a massive cache miss storm. All keys miss cache and hit the database simultaneously, risking total database collapse.
            </p>
            <h4>With consistent hashing</h4>
            <p>
              Adding Server 4 only moves <code>~1/N = 25%</code> of keys. The remaining 75% remain assigned to their existing servers without cache misses.
            </p>
            <p>The cost of getting this wrong is substantial:</p>
            <Formula>{String.raw`1\text{M keys} \times 75\%\text{ remapped} \times \$0.001\text{ per DB query} = \$750\text{ in emergency DB load}`}</Formula>
            <p>At 1B keys, uncoordinated remapping causes catastrophic cascade failure.</p>
          </section>

          <section>
            <h3>Eviction Policy: LRU vs LFU Trade-offs</h3>
            <p>
              Selecting between LRU and LFU requires analyzing access distribution skew. LRU preserves temporal recency but is vulnerable to scan pollution, whereas LFU protects persistent working sets across power-law distributions:
            </p>
            <ContentTable
              headers={["Policy", "Behavior and assumption", "Advantages", "Disadvantages"]}
              rows={[
                {
                  policy: "LRU (Least Recently Used)",
                  behavior: "Evicts the key that has gone unaccessed for the longest duration. Core Assumption: \"Recently accessed keys will be accessed again soon.\"",
                  advantages: "✓ Excellent for temporal locality (user sessions, recent feed timelines)",
                  disadvantages: "✗ Vulnerable to cache pollution: a one-time scan of 1M keys flushes hot items. ✗ Ignores frequency: a key accessed 1000 times/hour can be evicted by a one-off request",
                },
                {
                  policy: "LFU (Least Frequently Used)",
                  behavior: "Evicts the key with the lowest cumulative access frequency. Core Assumption: \"Frequently accessed keys represent core working set value.\"",
                  advantages: "✓ Superior for power-law skewed workloads (80/20 rule: top 20% of keys serve 80% traffic). ✓ One-time bulk scans do not displace established hot keys",
                  disadvantages: "✗ Frequency aging problem: an item viral last week remains cached indefinitely. ✗ Cold start penalty: newly written keys start with low frequency and risk instant eviction",
                },
              ]}
            />
            <p>The Redis LFU implementation has three important characteristics:</p>
            <ul>
              <li>An 8-bit logarithmic counter with configurable decay so older access history gradually loses influence.</li>
              <li>Newly admitted keys start with an initial <code>count = 5</code> to survive initial admission trials.</li>
              <li>It balances frequency protection with active recency decay.</li>
            </ul>
            <p><strong>Recommendation:</strong></p>
            <ul>
              <li>General purpose workloads: LRU (simple, reliable, minimal CPU overhead).</li>
              <li>Highly skewed access patterns: LFU (some workloads see 5% to 10% higher hit ratios).</li>
              <li>Redis default maxmemory policy: <code>noeviction</code>. <code>allkeys-lru</code> is a common configuration for cache workloads.</li>
            </ul>
          </section>

          <section>
            <h3>Cache Warming: Cold Start Mitigations</h3>
            <p>
              Deploying a cold cache cluster with empty memory exposes the underlying database to an instantaneous 100% miss rate. Structured pre-warming routines protect backend datastores by pre-fetching high-frequency keys before cutover:
            </p>
            <p>
              Deploying a cold cache cluster with empty memory results in a 100% initial miss rate, flooding the database and risking cascading collapse.
            </p>
            <h4>Solution 1: Lazy warming (passive fallback)</h4>
            <p>Let natural application misses populate the cache over time:</p>
            <ul>
              <li>✗ 5-30 minutes of severe database load and elevated query latency.</li>
              <li>✗ User-visible latency degradation during the cold-start window.</li>
            </ul>
            <h4>Solution 2: Pre-warming ⭐ (Recommended)</h4>
            <p>Before routing production traffic to the new cache cluster:</p>
            <FlowList
              items={[
                { title: "Extract", children: "Extract the top 10,000 most-accessed keys from database query access logs." },
                { title: "Populate", children: "Batch-fetch those records from the primary database and populate the cache." },
                { title: "Route", children: "Route live traffic to the warmed cache (achieves 70%+ hit rate immediately)." },
              ]}
            />
            <h4>Solution 3: Cache replication</h4>
            <p>
              Instead of cold provisioning, attach the new cluster as replicas of the active cluster. In Redis, issue <code>REPLICAOF</code>, perform initial synchronization, and promote to an independent master.
            </p>
            <ul>
              <li>✓ Zero cold start latency penalty.</li>
              <li>✗ Requires the active source cache cluster to be reachable and sized for sync bandwidth.</li>
            </ul>
            <h4>Solution 4: Gradual traffic shift</h4>
            <p>Route 10% traffic to the new cache, verify stability, then increase traffic to 25%, 50%, and 100%.</p>
            <ul>
              <li>✓ Controlled database load during cache population.</li>
              <li>✗ Requires canary routing infrastructure and prolonged deployment duration.</li>
            </ul>
          </section>

          <section>
            <h3>The Thundering Herd and Cache Stampede Mitigations</h3>
            <p>
              When a popular hot key expires, thousands of concurrent requests miss the cache simultaneously and overwhelm the database. Request coalescing and probabilistic early expiration collapse redundant queries into a single database fetch:
            </p>
            <ContentTable
              caption="Thundering herd timeline"
              headers={["Time", "Event"]}
              rows={[
                { time: "T=0", event: "Hot key \"product:123\" cached (TTL = 60s)" },
                { time: "T=0-59s", event: "1,000 requests/sec served directly from cache ✓" },
                { time: "T=60s", event: "Key expires" },
                { time: "T=60.001s", event: "1,000 requests arrive simultaneously, all miss cache, and all hit DB concurrently" },
                { time: "T=60.050s", event: "Database CPU spikes to 100%, response time jumps to 5 seconds" },
                { time: "T=60.100s", event: "Database connection pool exhausts, throwing connection errors to users" },
                { time: "T=65s", event: "First DB query completes, cache repopulates, and normal operation resumes" },
              ]}
            />
            <p><strong>The damage:</strong> 5 seconds of total service outage caused by a single key expiring.</p>

            <h4>1. Request Coalescing / Singleflight ⭐</h4>
            <p>
              The first request becomes the leader for that key, fetches from the DB, and populates the cache. Remaining requests in the same application process wait on that in-flight work. Only 1 database query is executed instead of 1000 within that process.
            </p>
            <p>For coordination across application instances, add a distributed mutex:</p>
            <CodeBlock language="python" code={`mutex = redis.SET("lock:product:123", "1", NX, EX, 5)
if mutex acquired:
    data = db.fetch("product:123")
    redis.SET("product:123", data, EX, 60)
    return data
else:
    deadline = now() + seconds(2)
    while now() < deadline:
        data = redis.GET("product:123")
        if data exists:
            return data
        sleep(milliseconds(50))
    return fallback_or_error()  # leader may have failed before repopulating cache`} />

            <h4>2. Stale-While-Revalidate</h4>
            <p>
              The cache serves slightly stale data immediately while triggering an asynchronous background fetch. Users receive sub millisecond responses while the cache refreshes out of band.
            </p>

            <h4>3. Randomized TTL Jitter</h4>
            <p>
              Instead of a uniform <code>TTL = 60s</code>, apply <code>TTL = 60s ± random(0, 10)s</code>. Keys expire asynchronously across time, preventing synchronized herd spikes.
            </p>

            <h4>4. Never-Expiring Hot Keys with Periodic Background Refresh</h4>
            <p>Hot keys are provisioned without TTL, while asynchronous cron workers refresh values every 30 seconds.</p>
            <ul>
              <li>✓ Zero cache misses on hot keys.</li>
              <li>✗ Consumes constant background polling bandwidth.</li>
            </ul>
          </section>
        </div>
      ),
    },
  ],
};

