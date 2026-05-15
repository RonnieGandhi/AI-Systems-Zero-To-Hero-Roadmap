export const title = "Redis Patterns for Interview Systems";
export const summary = "| | |";
export const content = `# Redis Patterns for Interview Systems

| | |
|---|---|
| **Study time** | 25 min |
| **Interview weight** | Very High — Redis is the Swiss Army knife of system design interviews |
| **Prerequisites** | Caching Patterns (12), CAP Theorem (07) |
| **Taught in** | Rate Limiter, News Feed, Typeahead, Chat, Leaderboard, Live Likes, ID Generator, Distributed Cache, Payment, Ecommerce, Uber, Notification System |

## Why Interviewers Ask This

Redis is the most frequently proposed component in system design interviews. It shows up as a cache, rate limiter, counter store, leaderboard, session store, message broker, distributed lock, and more. Interviewers want to see that you understand WHICH data structure maps to WHICH problem, and that you know the operational limits — Redis is NOT a database, and using it like one is a red flag.

## Redis Data Structures and Their Interview Applications

### String — Simple Key-Value

\`\`\`
SET user:123:name "Alice"
GET user:123:name
INCR post:456:views
SETEX idempotency:txn_abc "processed" 3600
\`\`\`

| Use Case | Problem |
|---|---|
| Feature flags | \`GET feature:dark_mode:user:123\` |
| Configuration cache | Cached config values with TTL |
| ID counters | \`INCR global:post_id\` (Snowflake alternative) |
| Idempotency keys | \`SETEX idempotency:txn_id "processing" 3600\` (Payment) |
| Simple rate limits | \`INCR rate:user:123\` with TTL |
| Distributed locks | \`SET lock:resource NX EX 30\` (with fencing token) |

### Hash — Object Cache

\`\`\`
HSET user:123 name "Alice" email "alice@example.com" plan "premium"
HGET user:123 email
HGETALL user:123
HINCRBY user:123 login_count 1
\`\`\`

| Use Case | Problem |
|---|---|
| User session cache | Store session attributes (no need to fetch full user from DB) |
| Shopping cart | Cart items by item_id → quantity |
| Per-entity counters | User's login count, post view count (atomic per-field increment) |
| Configuration objects | Feature config with multiple properties |

### Sorted Set — Ordered Rankings by Score

\`\`\`
ZADD leaderboard:daily 1000 "user:123" 950 "user:456" 800 "user:789"
ZREVRANGE leaderboard:daily 0 9 WITHSCORES          # Top 10
ZRANK leaderboard:daily "user:123"                   # User's rank
ZREVRANGEBYSCORE leaderboard:daily +inf 500 LIMIT 0 20   # Top above score 500
\`\`\`

| Use Case | Problem |
|---|---|
| Leaderboards | Global/daily/weekly rankings (Leaderboard) |
| Rate limiting (sliding window) | Store timestamps as scores; count in window |
| Priority queues | ZADD queue:priority timestamp payload |
| Time-based feeds | ZADD feed:user:123 timestamp tweet_json |

**The sliding window rate limiter pattern**:
\`\`\`
ZADD rate:user:123 {now_ms} {now_ms}:{request_id}
ZREMRANGEBYSCORE rate:user:123 0 {now_ms - 60000}   # Remove old entries
ZCARD rate:user:123                                  # Count in last minute
→ If count > limit, reject
\`\`\`

### Set — Unique Membership

\`\`\`
SADD followers:123 "user:456" "user:789"
SISMEMBER followers:123 "user:456"
SINTER followers:123 followers:456    # Mutual followers (expensive at scale)
SCARD followers:123                  # Follower count
\`\`\`

| Use Case | Problem |
|---|---|
| Follower lists (small scale) | Membership check for follow status |
| Online users | \`SADD online_users user:123\` with TTL via heartbeat |
| Tag/interest sets | User interests, post tags |
| Unique visitor tracking | \`SADD daily_visitors:{date} {user_id}\` |

### Stream — Append-Only Event Log

\`\`\`
XADD notifications:user:123 * type "like" actor "user:456" post "post:789"
XRANGE notifications:user:123 - + COUNT 20
XREAD COUNT 10 BLOCK 5000 STREAMS notifications:user:123 0
\`\`\`

| Use Case | Problem |
|---|---|
| Notification queues | Per-user notification streams (Notification System) |
| Activity feeds | Append-optimized; consumer group fan-out |
| Lightweight message bus | When Kafka is overkill |

### HyperLogLog — Approximate Cardinality (12 KB)

\`\`\`
PFADD daily_visitors:2024-01-15 user:1 user:2 user:3 ...
PFCOUNT daily_visitors:2024-01-15     # ~unique count (0.81% error, 12 KB)
PFMERGE weekly_visitors day1 day2 ... day7
\`\`\`

| Use Case | Problem |
|---|---|
| Unique visitor counts | Analytics dashboards |
| Unique post viewers | Track unique views per post |

### Bitmap — Boolean per Bit

\`\`\`
SETBIT user:123:visited_days 1 1   # Visited on Jan 1
SETBIT user:123:visited_days 2 1   # Visited on Jan 2
BITCOUNT user:123:visited_days      # Days visited this month
\`\`\`

| Use Case | Problem |
|---|---|
| User activity streaks | "Logged in 27 of 30 days" |
| Feature access tracking | Per-user per-feature flags |
| Bloom filter implementation | Efficient membership checks (see Bloom Filter concept) |

## Redis Operational Patterns — Interview-Ready

### High Availability: Redis Sentinel vs Cluster

| Feature | Sentinel | Cluster |
|---|---|---|
| **Architecture** | Master-replica with Sentinels for failover | Hash-slotted shards (16384 slots) |
| **Failover** | Sentinels detect + promote replica (quorum-based) | Each shard has own master + replicas |
| **Sharding** | No sharding (single master) | Automatic hash-slot based |
| **Cross-slot ops** | N/A (single master) | Multi-key ops must be on same slot (hash tag) |
| **Client** | Simple (connects to master) | Cluster-aware client (redirects) |
| **Use when** | < 25 GB dataset, single region | > 25 GB dataset, multi-region |

### Persistence: RDB vs AOF

| Mode | How | Pros | Cons |
|---|---|---|---|
| **RDB** (snapshot) | Dump memory to disk on timer (e.g., every 5 min if 100 keys changed) | Fast recovery, small files | Data loss since last snapshot (minutes) |
| **AOF** (append-only) | Log every write command | Near-zero data loss (fsync every 1s) | Larger files, slower recovery |
| **Hybrid** | RDB snapshot + AOF after snapshot | Best of both | Redis 5.0+ |

**Interview answer**: "For caching, RDB is fine — data loss just means cache misses. For rate limiting counters, AOF with \`appendfsync everysec\` — we can tolerate 1 second of data loss. For anything requiring durability, Redis is not the right tool."

### Eviction Policies

\`maxmemory-policy\` setting:
- \`noeviction\`: Error on write when full (default — not good for caching)
- \`allkeys-lru\`: Evict least recently used across all keys (best for caching)
- \`volatile-lru\`: Evict LRU among keys with TTL
- \`allkeys-lfu\`: Evict least frequently used (good for skewed popularity)
- \`volatile-ttl\`: Evict keys closest to expiration

### Hot Key Mitigation in Redis

Redis is single-threaded. A hot key getting 100K QPS on one Redis instance = bottleneck.

1. **Local cache in app**: Cache hot key value in application memory (e.g., Caffeine/Guava cache)
2. **Read replicas**: Add replicas for read scaling
3. **Key replication**: \`hot:item:0\`, \`hot:item:1\`, ...; clients pick randomly; writes update all copies
4. **Cluster mode**: Hot key still on one shard → key replication across shards

## Redis Anti-Patterns (Don't Do These in Interviews)

| Anti-Pattern | Why it's bad | What to say instead |
|---|---|---|
| "We'll store everything in Redis" | Redis is in-memory; 100 TB dataset in Redis is impossibly expensive | "Redis for cache/session; Cassandra/Postgres for bulk storage" |
| Using KEYS in production | O(N) scan that blocks Redis | Use SCAN for iteration |
| No TTL on keys | Memory leak → OOM → crash | "All cache keys have TTL; eviction policy allkeys-lru as safety net" |
| Redis as message broker (Pub/Sub) at scale | No persistence, no replay, fire-and-forget | "Redis Streams or Kafka for durable messaging" |
| Transactions (MULTI/EXEC) across shards | Not supported in cluster mode | Use Lua scripts (executed atomically) |

## Lua Scripting — Atomic Multi-Step Operations

\`\`\`lua
-- Atomic rate limit check + increment
local current = redis.call('INCR', KEYS[1])
if current == 1 then
    redis.call('EXPIRE', KEYS[1], ARGV[1])
end
if current > tonumber(ARGV[2]) then
    return 0  -- rate limited
end
return 1      -- allowed
\`\`\`

Lua scripts execute atomically — no race conditions between GET and SET. This is critical for rate limiters and distributed counters.

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| Redis as primary DB | Persistence guarantees weaker than a real DB | "Redis is a cache + rate limiter; primary data lives in Postgres" |
| No eviction strategy | "We'll just add more memory" → not scalable | Specify maxmemory + allkeys-lru |
| GET-then-SET race condition | Two servers both read 99, both increment to 100 (lost update) | Use Lua script or Redis INCR (atomic) |
| No hot key awareness | Celebrity tweet cached on single Redis key → single-node bottleneck | Local caching or key replication |
| Pub/Sub for critical messages | If subscriber is down, message is lost forever | Use Redis Streams with consumer groups |

## Where This Appears Across the 103 Problems

- **Rate Limiter** (Problem 2): Sorted set sliding window; Lua atomic scripts
- **News Feed** (Problem 6): Precomputed timeline in Redis; celebrity key replication
- **Typeahead** (Problem 12): Redis sorted sets for top-K prefix caching
- **Chat** (Problem 7): Redis for online presence (Set with TTL), recent messages cache
- **Leaderboard** (Problem 35 Batch 3): Sorted sets for rankings
- **UUID Generator** (Problem 9): INCR for sequence numbers; HINCRBY for Snowflake-like ID generation
- **Live Likes/Reactions** (Problem 10 Batch 3): Write aggregation in Redis, bulk flush to DB
- **Distributed Cache** (Problem 3): This IS a Redis architecture problem
- **Notification System** (Problem 8): Streams for per-user notification queues
- **Distributed Lock Manager** (Problem 25): SET NX EX for locks; Redlock discussion

## 5-Minute Revision Card

- String: simple K/V, counters (INCR), locks, idempotency keys, rate limits
- Hash: per-object attributes, session cache, per-field atomic increments
- Sorted Set: rankings, sliding window rate limiters, time-ordered feeds
- Set: unique membership, online status, tag/interest sets
- Stream: append-only event log, consumer groups, notification queues
- HyperLogLog: approximate unique counts, 12 KB fixed size
- High availability: Sentinel (failover) vs Cluster (sharding)
- Persistence: RDB (snapshot, minute loss) vs AOF (append log, second loss)
- Eviction: allkeys-lru for caching, volatile-ttl for TTL-only data
- Golden rules: always set TTL, never use KEYS in production, Lua for atomicity`;
