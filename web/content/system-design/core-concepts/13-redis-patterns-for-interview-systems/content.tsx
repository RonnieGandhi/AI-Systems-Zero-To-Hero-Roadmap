import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList } from "@/content/components";
import Link from "@/components/link";

export const title = "Redis Patterns for Interview Systems";
export const summary = "Use Redis as a low-latency state engine: name the authority, key layout, data structure, atomic operation, expiry, and recovery path. Lua gives command atomicity, not distributed transaction durability or safe locks by itself.";

const structureRows = [
  {
    Structure: "String / counter",
    Operation: "GET, SET NX PX, INCRBY, compare-and-delete in Lua",
    Fit: "Cached values, counters, idempotency results, short leases",
    Limit: "A marker alone does not make the later external effect atomic",
  },
  {
    Structure: "Hash",
    Operation: "HGETALL, HSET, HINCRBY",
    Fit: "Small carts, session fields, token-bucket state",
    Limit: "One key is one hot unit. Large hashes make updates and eviction coarse",
  },
  {
    Structure: "Sorted set",
    Operation: "ZADD, ZREVRANK, ZREVRANGE, ZREMRANGEBYSCORE",
    Fit: "Leaderboards, timestamped feeds, exact rolling windows",
    Limit: "Rank/update is O(log N), and ranges add returned items. Rolling logs retain memory",
  },
  {
    Structure: "Stream / Pub/Sub",
    Operation: "XADD + XREADGROUP / PUBLISH + SUBSCRIBE",
    Fit: "Durable lightweight work / ephemeral live signals respectively",
    Limit: "Streams need pending-entry recovery. Pub/Sub disconnects lose messages",
  },
  {
    Structure: "HyperLogLog",
    Operation: "PFADD, PFCOUNT, PFMERGE",
    Fit: "Approximate distinct users with roughly 12 KB per key",
    Limit: "No exact membership or enumeration. Standard error is about 0.81%",
  },
];

const recoveryRows = [
  {
    Responsibility: "Derived cache or leaderboard",
    Failure: "Eviction, restart, or failover removes hot state",
    Recovery: "Bound database reads, coalesce misses, rebuild from authority or retained events",
  },
  {
    Responsibility: "Session, cart, or live coordinator",
    Failure: "Users lose state or duplicate work after failover",
    Recovery: "Reauthenticate/resync where possible, and specify acceptable loss, snapshots/AOF, and repair",
  },
  {
    Responsibility: "Stock, balance, or payment truth",
    Failure: "Acknowledged state disappears or two writers act on stale ownership",
    Recovery: "Keep the decisive invariant in a transactional authority and reconcile Redis reservations",
  },
];

export const content: ConceptContent = {
  slug: "13-redis-patterns-for-interview-systems",
  title,
  summary,
  order: 13,
  sections: [
    {
      type: "section-1",
      title: "1. The Redis box is not the design",
      icon: "🧭",
      content: (
        <div className="stack-md">
          <p>Redis earns its place when a small, hot access path needs in-memory latency or an atomic data-structure operation. It does not automatically make a system scalable or correct. State five things before using it: the authoritative owner, key and value layout, atomic operation, expiry/eviction behavior, and reconstruction path.</p>
          <p>A Redis primary executes commands sequentially on its main thread, so a single command or Lua script cannot be interleaved by another command on that server. That gives <strong>server-side atomic execution</strong>, not serializable transactions across Redis and PostgreSQL, a payment provider, and Kafka. Recent Redis versions can thread some I/O; the correctness argument still rests on serialized command execution, not a performance promise of one core.</p>
          <p>Keep ordinary cache entries reconstructable. Treat a Redis-backed cart or rate-limit budget as live state, not disposable cache. Put balances, paid orders, and final inventory decisions in a system that can enforce their invariant transactionally. The distinction is developed in <Link prefetch={false} href="/system-design/technologies/redis-as-derived-state" className="content-internal-link">Redis as Derived State</Link> and <Link prefetch={false} href="/system-design/playbooks/hot-state-with-an-authority" className="content-internal-link">Hot State with an Authority</Link>.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Choose a structure by its access and growth",
      icon: "🧱",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Structure", "Operation", "Fit", "Limit"]} rows={structureRows} />
          <p>A sorted-set leaderboard is a strong fit because score update and rank lookup are <code>O(log N)</code>, while returning <code>K</code> entries costs <code>O(log N + K)</code>. Do not fetch and sort a million scores in the application. Bound materialized feeds with <code>ZREMRANGEBYRANK</code>. Memory grows with retained entries, not reads.</p>
          <p>Key naming is part of capacity design. A global <code>leaderboard</code> key concentrates writes and memory. Boards scoped by contest or time bucket can scale independently. In Redis Cluster, a multi-key Lua script needs all its keys in one hash slot, normally via a hashtag such as <code>{"{sale:42}:stock"}</code> and <code>{"{sale:42}:user:91"}</code>. Colocating an entire viral sale also puts its full command load on one primary.</p>
          <p>Avoid <code>KEYS</code> and unbounded <code>HGETALL</code>/<code>SMEMBERS</code> on production-sized structures. Use <code>SCAN</code> families for incremental iteration, and paginate large collections explicitly. Pipelining reduces round trips but does not make the batch atomic. <code>MULTI</code>/<code>EXEC</code> does not roll back a command that failed after earlier commands ran.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Put check and mutation inside one Lua execution",
      icon: "⚛️",
      content: (
        <div className="stack-md">
          <p>A token bucket is a better default than an exact rolling log when bounded bursts are allowed and memory must stay constant per identity. Store tokens and last-refill time in a hash, calculate elapsed refill from a consistent clock, then either deduct and save or reject. Reading those fields and updating them in separate client calls races other gateway workers.</p>
          <CodeBlock language="lua" code={`-- KEYS[1] = rate:{tenant}:{api_key}; same Cluster slot
-- ARGV = capacity, refill_tokens_per_second, now_ms, requested
local b = redis.call('HMGET', KEYS[1], 'tokens', 'ts')
local capacity = tonumber(ARGV[1])
local tokens = tonumber(b[1])
local previous_ts = tonumber(b[2])
if not tokens or not previous_ts then
  tokens = capacity
  previous_ts = tonumber(ARGV[3])
end
tokens = math.min(capacity, tokens
  + math.max(0, tonumber(ARGV[3]) - previous_ts) * tonumber(ARGV[2]) / 1000)
local idle_ms = math.ceil(capacity / tonumber(ARGV[2]) * 1000) + 1000
if tokens < tonumber(ARGV[4]) then
  redis.call('HSET', KEYS[1], 'tokens', tokens, 'ts', ARGV[3])
  redis.call('PEXPIRE', KEYS[1], idle_ms)
  return {0, math.floor(tokens)}
end
redis.call('HSET', KEYS[1], 'tokens', tokens - tonumber(ARGV[4]), 'ts', ARGV[3])
redis.call('PEXPIRE', KEYS[1], idle_ms)
return {1, math.floor(tokens - tonumber(ARGV[4]))}`} />
          <p>Passing a timestamp captured by the caller is acceptable only if gateway clocks are disciplined. Obtaining time inside the script avoids relying on each application clock. Expiry after a full-capacity refill interval lets an abandoned bucket reset without keeping idle identities forever. Keep the script short: it blocks other commands while running. An exact sliding-window alternative removes old sorted-set entries, counts the rest, adds a unique request ID, and trims in the same script, but retains up to the permitted window&apos;s request count.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/02-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link> uses this atomic-decision boundary while durable rules live elsewhere. On Redis failure, bounded local limits or route-specific fail-open/fail-closed behavior must be explicit. Transparently allowing everything is a policy, not high availability.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. A lease is not a lock proof",
      icon: "⏱️",
      content: (
        <div className="stack-md">
          <p><code>SET lock:job token NX PX 30000</code> creates an expiring ownership claim. Release it with Lua only when the stored token matches, so a delayed worker cannot delete its successor&apos;s lease. Acquisition and safe release still do not stop a worker that paused beyond expiry while another worker acquired the lease.</p>
          <FlowList items={[
            { title: "Acquire with an expiry.", children: "Use a unique owner token and TTL. Renewal proves the process can still talk to Redis, not that its earlier work was uninterrupted." },
            { title: "Fence the resource.", children: "Issue a monotonically increasing token from a failover-safe sequence and make the guarded store reject older tokens. The transactional authority enforcing the resource condition can usually allocate that epoch. Redis INCR alone can regress after asynchronous failover, and no token helps unless the resource checks it." },
            { title: "Make completion retry-safe.", children: "Persist the operation result or conditional state transition with the actual side effect. A lease is a scheduling aid, not the idempotency mechanism." },
          ]} />
          <p>For correctness-critical ownership, prefer the transactional condition, consensus-backed election, or single-writer queue that directly protects the invariant. Redlock does not erase process-pause and clock/failover arguments. See <Link prefetch={false} href="/system-design/playbooks/safe-commands-and-exclusive-state" className="content-internal-link">Safe Commands and Exclusive State</Link> and the <Link prefetch={false} href="/system-design/problems/29-distributed-lock-manager" className="content-internal-link">Distributed Lock Manager</Link>.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Decide what survives restart and failover",
      icon: "🧯",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Responsibility", "Failure", "Recovery"]} rows={recoveryRows} />
          <p>RDB snapshots recover a point in time quickly but lose later writes. AOF records writes. <code>appendfsync everysec</code> normally bounds, rather than eliminates, recent loss, while <code>always</code> pays a latency/throughput cost. Neither option turns asynchronous replica promotion into a strongly consistent transaction.</p>
          <p>Replication is asynchronous. <code>WAIT 1 100</code> waits for one replica to acknowledge prior writes within 100 ms to narrow the unreplicated window. It does not ensure the acknowledged replica will be elected or make failover linearizable. If that residual loss can oversell stock or double-spend, Redis cannot be the only authority.</p>
          <p>Sentinel coordinates failover for a primary/replica deployment. Redis Cluster partitions keys into 16,384 hash slots and adds replica failover per shard. It is not merely &ldquo;Sentinel with more memory.&rdquo; Clients need slot-aware routing and a refresh path after <code>MOVED</code>/<code>ASK</code>. Cross-slot scripts and transactions do not provide general distributed atomicity.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Size the hot key, not only the cluster",
      icon: "🔥",
      content: (
        <div className="stack-md">
          <p>Adding replicas does not multiply writes to one key. One sorted set, one counter, or one sale hashtag still lands on one primary, and one large value can saturate its network link. Split only operations whose semantics permit it: independent counters can use subkeys and sum on read; a single atomic stock counter cannot be independently decremented across shards without a different allocation protocol.</p>
          <ul className="list-disc pl-4 space-y-1">
            <li><strong>Hot reads:</strong> short-lived process-local copies, replicated read subkeys, or a CDN where freshness permits.</li>
            <li><strong>Hot writes:</strong> batch deltas, shard commutative counters, preallocate quotas, or serialize one owner deliberately.</li>
            <li><strong>Memory pressure:</strong> include object metadata, allocator overhead, fragmentation, replicas, and headroom. TTL expiry and eviction are different. <code>allkeys-lru</code> can evict a key whose TTL is still far away.</li>
            <li><strong>Pub/Sub fan-out:</strong> classic cluster Pub/Sub broadcasts broadly. Redis 7 sharded Pub/Sub confines a channel to a slot. Neither supplies offline replay.</li>
          </ul>
          <p>Measure command latency and slowlog, CPU on each primary, evictions, keyspace hit ratio by family, replication lag, and per-key concentration. Aggregate throughput can look healthy while one shard melts.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Apply the responsibility test to real designs",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>The <Link prefetch={false} href="/system-design/problems/07-real-time-chat" className="content-internal-link">Real-Time Chat</Link> design uses Redis for recipient-device location and ephemeral Pub/Sub delivery, while Cassandra retains messages and reconnect cursors recover missed history. Replacing that with durable Streams would be reasonable only if pending-entry claiming, retries, retention, and replay semantics were also designed.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/95-leaderboard-system" className="content-internal-link">Leaderboard</Link> can serve ranked reads from sorted sets, but updates need an event identity or authoritative score rule so replay does not apply a delta twice. The <Link prefetch={false} href="/system-design/problems/67-shopping-cart-system" className="content-internal-link">Shopping Cart</Link> is different again: Redis can be the live primary with a Lua guest-cart merge, yet its snapshot/recovery contract matters because eviction should not silently empty a customer&apos;s cart.</p>
          <p>For flash-sale reservations, colocated Lua keys can enforce stock and per-user limits atomically in Redis, but durable order creation and guarded payment/expiry transitions remain necessary. The <Link prefetch={false} href="/system-design/problems/68-flash-sale-system" className="content-internal-link">Flash Sale</Link> design shows why <code>WAIT</code>, safety buffers, and reconciliation reduce rather than abolish failover risk.</p>
          <p>Use <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching and Invalidation</Link> for cache-aside races and miss admission, and <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency</Link> for the side effect after the Redis decision. Naming those boundaries is more valuable than listing every Redis command.</p>
        </div>
      ),
    },
  ],
};
