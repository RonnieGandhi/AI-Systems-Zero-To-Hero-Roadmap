Redis keeps data in memory and runs commands one at a time. That makes it very fast, and easy to reason about: no two commands ever interleave.

> **The answer in 30 seconds.** Use Redis for data you read or change far more often than your database can comfortably handle, and that you can rebuild or afford to lose. It is a cache, a counter, a ranking, a short lease or a lightweight queue. It is not where the only copy of an order or a balance lives.

## When to reach for it

| You need | Redis gives you | Think twice when |
|---|---|---|
| Faster reads of the same data | A cache with expiry | Data changes on every read |
| A counter many servers share | Atomic increment | The count is billing and must never be lost |
| A live ranking | Sorted sets | The ranking must be exact and auditable |
| "Only one worker at a time" | A key that expires | Two winners would corrupt data |
| Background jobs | Streams with consumer groups | You need weeks of replayable history |
| Push to whoever is connected | Pub/Sub | A missed message matters |
| "What is near me?" | Geo commands | You need complex shapes |

**Rough numbers to quote:** one node handles around 100,000 simple operations a second, with sub-millisecond replies inside a data centre. Real figures depend on value size and command.

## How it works

Choosing the structure is most of the design.

| Structure | Good for | Typical commands |
|---|---|---|
| String | Cached objects, counters, flags | `SET`, `GET`, `INCR` |
| Hash | An object with fields you update separately | `HSET`, `HINCRBY` |
| List | Simple queues, recent items | `LPUSH`, `BRPOP`, `LTRIM` |
| Set | Membership and uniqueness | `SADD`, `SISMEMBER` |
| Sorted set | Ranking, time windows, delayed jobs | `ZADD`, `ZRANGE`, `ZREVRANK` |
| Stream | An append-only log with consumers | `XADD`, `XREADGROUP`, `XACK` |
| Bitmap, HyperLogLog | Compact flags, approximate unique counts | `SETBIT`, `PFADD` |

A HyperLogLog counts unique visitors in about 12 KB with roughly 1% error. That is a good thing to mention when exact counting would cost gigabytes.

## Core patterns

### Cache-aside

The application checks Redis, and on a miss reads the database and fills the cache.

```
value = GET user:42
if value is null:
    value = database.load(42)
    SET user:42 value EX 300      -- expire after 5 minutes
return value
```

On a write, update the database and then **delete** the key. Updating the cached value instead lets two writers leave the older one behind.

**What breaks:** a popular key expires and thousands of requests hit the database at once. Let one request refill it while the others wait or serve the old value, and add random jitter to expiry times.

> Go deeper: [Caching](/system-design/core-concepts/12-caching-patterns-and-invalidation) and [Scaling Reads](/system-design/playbooks/hot-state-with-an-authority).

### Counters and rate limits

`INCR` is atomic, so many servers can count together. A fixed window limit is an increment plus an expiry, set only when the key is new:

```
-- Lua script, runs as one step
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return n
```

Do both in one script. If the process dies between two separate commands, the counter never expires and that user stays blocked.

Fixed windows allow a burst at the boundary. A token bucket or sliding window fixes that, as the [rate limiter](/system-design/problems/02-api-rate-limiter) shows.

### Rankings

A sorted set keeps members ordered by score.

```
ZADD board:week 1500 player:7        -- set or update a score
ZREVRANGE board:week 0 9 WITHSCORES  -- top ten
ZREVRANK board:week player:7         -- this player's position
```

Updates and rank lookups stay logarithmic, so millions of members are fine, as the [leaderboard](/system-design/problems/95-leaderboard-system) design shows. One board is one key on one node, so a very large or very busy board has to be split and merged.

### Leases and locks

```
SET lock:report:9 <random-token> NX PX 10000
```

`NX` succeeds only if nobody holds it, and `PX` frees it if the holder crashes. Release it with a script that deletes the key **only if the token is still yours**, or you may delete someone else's lock.

**This is the classic trap.** A holder that pauses for longer than the expiry wakes up believing it still has the lock. A failover can also forget a lock that was just granted. So a Redis lock reduces duplicate work, but does not guarantee it. When two winners would corrupt data, enforce the rule where the data lives, with a conditional database write or a [fencing token](/system-design/playbooks/control-plane-and-fencing).

> The wider pattern: [Dealing with Contention](/system-design/playbooks/safe-commands-and-exclusive-state).

### Queues with streams

Producers append with `XADD`. Workers in a consumer group each receive different entries and acknowledge them with `XACK`. An entry left unacknowledged by a dead worker can be claimed by another with `XAUTOCLAIM`.

Delivery is **at least once**. A slow worker looks like a dead one, so the same job can run twice. Make jobs idempotent.

Pick Kafka instead when you need long retention, several independent readers replaying history, or very high durable throughput.

### Pub/Sub

`PUBLISH` sends a message to whoever is subscribed at that instant. Nothing is stored, so a disconnected subscriber never sees it.

That is exactly right for "tell the gateway holding this user's socket that something changed", provided the client can then fetch the current state. In a cluster, use `SPUBLISH` and `SSUBSCRIBE` so channels spread across shards.

> Related: [Real-Time Updates](/system-design/playbooks/live-state-delivery).

## Scaling and failure

```board
title: A Redis Cluster
app [1.5,0] white: Application | client caches slot map
a [0,1] green: Primary A | slots 0 to 5460
b [1.5,1] green: Primary B | slots 5461 to 10922
c [3,1] green: Primary C | slots 10923 to 16383
ra [0,2] white: Replica A | takes over on failure
rb [1.5,2] white: Replica B | takes over on failure
rc [3,2] white: Replica C | takes over on failure

app -> a
app -> b
app -> c
a ..> ra
b ..> rb
c ..> rc
```

A cluster divides keys into **16,384 hash slots** and gives each primary a share. The client works out the slot from the key and goes straight to the right node. If slots have moved, the node replies `MOVED` and the client refreshes its map.

Two consequences shape your key names:

- A command or script can only touch keys **in one slot**. There is no cross-node join.
- A **hash tag** forces keys together: only the text inside braces is hashed, so `cart:{u42}` and `stock:{u42}` share a slot. Overuse it and one shard carries everything.

Replicas add read capacity and failover. Reading from them means accepting slightly old data, and they do nothing for a key that is hot on writes.

### Durability and failure

| Setting | What it does | You can lose |
|---|---|---|
| No persistence | Memory only | Everything on restart |
| RDB snapshots | Periodic point-in-time files | Writes since the last snapshot |
| AOF, sync every second | Logs each write, the common choice | About a second of writes |
| AOF, sync always | Syncs before replying | Very little, at a large cost in speed |

Replication is **asynchronous**. A primary can confirm your write, die before the replica receives it, and the promoted replica never had it. The `WAIT` command narrows this window but does not make Redis strongly consistent.

So decide this for every key: **if it vanished now, what happens?** A cache reloads. A rate limit briefly allows extra requests. A lock is granted twice. An order disappears, which means it never belonged here.

### Memory and hot keys

Memory is the limit you hit first. Estimate keys × (key size + value size + overhead), then add replica copies and headroom. When memory is full, the default policy **rejects writes**. A cache should use `allkeys-lru` or `allkeys-lfu` so old entries are dropped.

A **hot key** overloads one shard while others idle. Fixes, in order of effort:

1. Cache it briefly inside each application server.
2. Copy it under several keys and read one at random.
3. Split a counter into parts and add them when reading.

A **big key** is the other trap. Commands run one at a time, so reading a set with a million members stalls everyone else. Keep values small, use `SCAN` rather than `KEYS`, and pipeline many small commands to save round trips.

## When not to use it

- It would be the only copy of data you cannot lose.
- The data does not fit in memory at a sensible price.
- You need joins, ad hoc queries or transactions across many records.
- You need to replay days of events to new consumers.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Add Redis to make it fast" | Name the key, the hit rate you expect and what a miss costs |
| "The Redis lock guarantees it" | The lock reduces contention, and the database enforces it |
| "Pub/Sub will deliver it" | Only to clients connected right now |
| "Redis is durable with AOF" | Syncing every second can lose about a second, and failover can lose more |

## 60-second recall

- **Shape:** in memory, one command at a time, rich data structures.
- **Jobs:** cache, counter, ranking, lease, queue, push, geo.
- **Cluster:** 16,384 slots, one slot per command, hash tags to group.
- **Loss:** asynchronous replication, so plan for missing writes.
- **Traps:** hot keys, big keys, locks treated as guarantees.
- **Line to remember:** ask what happens if this key disappears.

:::depth Senior | Why single-threaded is fast | Most time is spent on the network, not on the command.
A command touches memory and finishes in microseconds, so one core can serve a great many. Running them one at a time removes locks and makes each command atomic for free. Recent versions use extra threads for network input and output, but commands still execute one at a time.

The cost is that one slow command blocks the whole node. That is why big keys, `KEYS` and long Lua scripts hurt. To use more cores, run more shards.
:::

:::depth Senior | Scripts and transactions | Both run without interruption, but neither is a database transaction.
`MULTI` and `EXEC` queue commands and run them together. `WATCH` aborts the block if a watched key changed first, which gives optimistic concurrency. A Lua script can read, decide and write in one step, which `MULTI` alone cannot.

Neither rolls back. If a command inside fails, earlier ones stay applied. Keep scripts short and deterministic, and remember that their keys must share a slot.
:::

:::depth Staff | Keeping a cache and database consistent | Deleting after the write is good, not perfect.
A reader can miss, load an old row, and write it into the cache just after a writer deleted the key. The stale value then lives until it expires.

Keep a short expiry as the backstop. Where staleness matters, store a version with the value and only overwrite with a newer one, or drive invalidation from the database change log so no write path can forget it. For permissions and prices at checkout, read the source of truth.
:::
