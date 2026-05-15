export const title = "Caching Patterns and Invalidation";
export const summary = "| | |";
export const content = `# Caching Patterns and Invalidation

| | |
|---|---|
| **Study time** | 25 min |
| **Interview weight** | Very High — caching is the first performance lever in almost every design |
| **Prerequisites** | Redis Patterns (13), CDN (16), CAP Theorem (07) |
| **Taught in** | URL Shortener, News Feed, Rate Limiter, Typeahead, CDN, Chat, Search Engine, Payment, Ecommerce, Video Streaming, Uber, TikTok |

## Why Interviewers Ask This

"There are only two hard things in Computer Science: cache invalidation and naming things." — Phil Karlton

Interviewers test caching at three levels: (1) Do you know where to place caches? (2) Do you know which pattern fits the workload? (3) Can you handle cache failures and inconsistency? A candidate who slaps Redis on everything without thinking about stampedes, hot keys, and invalidation strategy is dangerously naive.

## Where to Cache (The Cache Hierarchy)

\`\`\`
User Browser (Service Worker, LocalStorage)
          ↓
CDN Edge (nearest PoP, static + short-TTL dynamic)
          ↓
Application Cache (Redis/Memcached, sub-ms latency)
          ↓
Database Buffer Pool (Postgres shared_buffers, InnoDB buffer pool)
          ↓
Object Store Cache (S3 cache layer, block-level)
\`\`\`

Each layer has different latency, cost, and consistency characteristics.

## Caching Patterns

### 1. Cache-Aside (Lazy Loading)

Most common. Application controls the cache entirely.

\`\`\`
Read:
  data = cache.get(key)
  if data is None:
      data = db.query(key)
      cache.set(key, data, ttl=300)
  return data

Write:
  db.update(key, data)
  cache.delete(key)  // invalidate, don't update
\`\`\`

| Pros | Cons |
|---|---|
| Cache only contains hot data | Cache miss penalty on first read |
| App has full control | Stale reads possible between DB write and cache delete |
| Cache failure = degraded performance, not failure | Race conditions possible (read stale, write new → cache has stale) |

**Staleness window**: Between \`db.update()\` and \`cache.delete()\`, another reader could read the old data and put it in the cache. Mitigation: delete first, then write. Or use a short TTL as safety net.

### 2. Read-Through

Cache sits between app and DB. App only talks to cache.

\`\`\`
Read:
  data = cache.get(key)  // cache fetches from DB on miss automatically

Write:
  cache.set(key, data)   // cache writes through to DB
\`\`\`

| Pros | Cons |
|---|---|
| App code is simpler | Cache layer must handle DB protocol |
| Fewer race conditions | Cache is a hard dependency (if it fails, system fails) |
| Consistent read model | Custom cache wrapper needed (Redis doesn't do this natively) |

### 3. Write-Through

\`\`\`
Write:
  cache.set(key, data)  // writes to cache AND DB synchronously

Read:
  data = cache.get(key)  // always fresh (assuming no other writers bypass cache)
\`\`\`

| Pros | Cons |
|---|---|
| Cache is always fresh | Write latency = DB write latency (no benefit for writes) |
| No staleness | Writes that are never read still consumed cache memory |
| Good for read-heavy workloads | Wasted cache space for write-only data |

### 4. Write-Behind (Write-Back)

\`\`\`
Write:
  cache.set(key, data)     // acknowledge immediately
  // async: flush to DB in batch
\`\`\`

| Pros | Cons |
|---|---|
| Lowest write latency | Data loss window if cache crashes before flush |
| DB write batching reduces DB load | Complex to implement correctly |
| Good for write-heavy workloads | Cache crash recovery is tricky |

### 5. Refresh-Ahead

Cache predicts which keys will be accessed soon and refreshes them before TTL expires.

\`\`\`
When key accessed with remaining TTL < threshold:
  // async: fetch fresh value from DB and update cache
  // return current (potentially slightly stale) value
\`\`\`

| Pros | Cons |
|---|---|
| No cache miss spikes for hot keys | Wasted prefetch if key is never accessed |
| Smooth latency distribution | More complex to implement |

## Invalidation Strategies

| Strategy | How | Best For | Caution |
|---|---|---|---|
| **TTL-based** | Set expiry time; key auto-deletes | Most use cases | Stale data within TTL window |
| **Event-driven** | DB change → publish event → cache invalidates | Strong consistency needs | Must guarantee event delivery |
| **Versioned keys** | Include version in cache key: \`user:123:v3\` | Bulk-safe refresh | Requires version management |
| **Write-through** | Every DB write updates cache | Read-heavy, fresh data | Write latency impact |
| **Cascade delete** | Delete pattern: \`user:123:*\` (Redis SCAN + DEL) | Entity-level invalidation | Expensive for large key sets |

## Cache Failure Modes — Critical for Interviews

### 1. Cache Stampede (Thundering Herd)

**What**: A hot key expires. Hundreds of concurrent requests all miss the cache and hit the DB simultaneously → DB overload.

**Solutions**:
- **Probabilistic early recomputation**: When key is near expiry (TTL × 0.8), probabilistically recompute in background
- **Locking (single compute)**: First request acquires a distributed lock; computes; sets cache; others wait
- **External refresh**: A cron job refreshes hot keys before they expire
- **Stale-while-revalidate**: Serve stale cache value while async refreshing

### 2. Hot Key Overload

**What**: A single cache key gets 100K QPS (celebrity's timeline, trending item price). The Redis server hosting that key becomes a bottleneck even though other keys are fine.

**Solutions**:
- **Local caching** (in-app memory): Cache hot key values in application process memory; accept slight staleness
- **Key replication**: Store the same value under multiple keys: \`item:123:0\`, \`item:123:1\`, ..., \`item:123:9\`; clients pick randomly
- **Rate limiting**: Cap reads to the hot key at the cache layer
- **Batching**: Coalesce multiple reads for the same key into a single fetch

### 3. Cache Penetration

**What**: Requests for keys that don't exist in DB either. Cache never helps (always miss → always hit DB). Malicious: attacker queries random UUIDs to overwhelm DB.

**Solutions**:
- **Bloom filter**: Pre-filter keys that definitely don't exist (see Bloom Filter concept)
- **Cache nulls** (with short TTL): Store \`key → null\` in cache for a few seconds
- **Rate limit by IP/key pattern**: Detect non-existent key patterns

### 4. Cache Avalanche

**What**: Many keys expire at the same time → simultaneous massive cache misses.

**Solutions**:
- **Randomize TTL**: \`TTL = base_TTL + random(0, base_TTL * 0.3)\`
- **Staggered warmup**: Pre-warm cache with different schedules

## Cache Eviction Policies

| Policy | Behavior | Best For |
|---|---|---|
| **LRU** (Least Recently Used) | Evict least recently accessed | General purpose (Redis default with allkeys-lru) |
| **LFU** (Least Frequently Used) | Evict least frequently accessed | Some items are always popular |
| **TTL** (Time to Live) | Evict when time expires | Session data, ephemeral content |
| **FIFO** (First In First Out) | Evict oldest | Simple queue-based caches |
| **Random** | Evict random key | Surprisingly good for some workloads |
| **2Q** / **ARC** | Adaptive: combines LRU + LFU | Mixed workloads |

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| No invalidation strategy | "We'll use Redis" — and then what? | Describe: "Write path invalidates the cache key; reads rebuild lazily. TTL = 300s with randomized jitter." |
| Ignoring stampede | Hot key expiry → DB meltdown | Mention stampede protection: locking or external refresh |
| Cache as source of truth | If Redis is your only copy of data, a crash is catastrophic | State: "Redis is a cache; PostgreSQL is the source of truth. Rebuildable from scratch." |
| No cache sizing | "Unlimited cache" → OOM kill | Estimate: "Assuming 100M active users, 100KB per timeline → 10 TB. Not cacheable. Cache only top 1M users: 100 GB." |
| One TTL everywhere | Different data has different freshness needs | Assign TTLs: session = 15min, product catalog = 1hr, static assets = 30 days |
| No cold-start plan | Cache empty after deploy → performance cliff | Pre-warm critical keys; serve stale while loading |

## Where This Appears Across the 103 Problems

- **URL Shortener** (Problem 1): Cache-aside for URL lookups; high read:write ratio
- **News Feed** (Problem 6): Precomputed timeline in Redis; celeb key replication
- **Rate Limiter** (Problem 2): Redis sorted sets for sliding window counters; TTL-critical
- **CDN** (Problem 18): This IS a caching concept applied to edge delivery
- **Chat** (Problem 7): Redis for online status + recent messages cache
- **Typeahead** (Problem 12): Precomputed top-K suggestions cached in Redis
- **Video Streaming** (Problem 17): CDN edge cache + adaptive bitrate chunk caching
- **Payment** (Problem 16): Redis for idempotency keys (short TTL)
- **Search Engine** (Problem 11): Cached query results for popular search terms

## 5-Minute Revision Card

- Cache hierarchy: browser → CDN → app (Redis) → DB buffer pool → object store
- Patterns: cache-aside (most common), read-through, write-through, write-behind, refresh-ahead
- Invalidation: TTL (simple), event-driven (fresh), versioned keys (bulk-safe)
- Failure modes: stampede (lock/early-refresh), hot key (local cache/replicate), penetration (bloom/null-cache), avalanche (randomize TTL)
- Eviction: LRU (general), LFU (stable popularity), TTL (ephemeral)
- Golden rules: cache is NOT source of truth; always have a rebuild path; randomize TTLs`;
