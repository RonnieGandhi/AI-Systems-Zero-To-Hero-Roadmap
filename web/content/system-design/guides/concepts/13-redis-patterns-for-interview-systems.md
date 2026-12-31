Drawing a Redis box answers nothing. A Redis pattern is a key layout, a data structure, one atomic step, an expiry and a plan for losing it all. This page works through the patterns that come up in designs. For how Redis itself runs, clusters and persists, read [Redis as derived state](/system-design/technologies/redis-as-derived-state) first.

> **The answer in 30 seconds.** Before you use Redis, say five things: who owns the truth, what the keys and values look like, which step must be atomic, when entries expire or get evicted, and how you rebuild after losing them. Put check-and-change logic in one Lua script. Keep money, paid orders and final stock in a transactional database.

## Why it matters

Redis earns its place when a small, hot path needs in-memory speed or an atomic operation on a data structure. It does not make a system scalable or correct by being there.

A primary runs commands one at a time, so a command or a Lua script is never interleaved with another on that server. Recent versions use extra threads for network input and output, but the correctness argument rests on serial execution. That atomicity covers **one Redis server**. It does not make a transaction across Redis and PostgreSQL, a payment provider or Kafka.

Sort each use into one of three kinds, because the failure plan differs:

| Kind of state | Examples | If it vanishes |
|---|---|---|
| Derived copy | Cache, leaderboard built from events | Rebuild from the source, without flooding it |
| Live state | Cart, session, rate-limit budget, presence | Users notice. Decide acceptable loss and how to repair |
| Invariant | Balance, paid order, last unit of stock | Must not happen, so the truth lives elsewhere |

The wider version of this split is [Hot State with an Authority](/system-design/playbooks/hot-state-with-an-authority).

## How it works

### Pick the structure by access and growth

| Structure | Operations | Fits | Limit |
|---|---|---|---|
| String | `GET`, `SET NX PX`, `INCRBY` | Cached values, counters, idempotency results, leases | A marker alone does not make a later side effect atomic |
| Hash | `HSET`, `HINCRBY`, `HGETALL` | Carts, session fields, token buckets | One key is one hot unit, and huge hashes are coarse to read and evict |
| Sorted set | `ZADD`, `ZREVRANK`, `ZREVRANGE`, `ZREMRANGEBYSCORE` | Leaderboards, time-ordered feeds, rolling windows | `O(log N)` updates, and a rolling log keeps memory |
| Stream or Pub/Sub | `XADD`, `XREADGROUP` or `PUBLISH`, `SUBSCRIBE` | Light durable work, or live signals | Streams need recovery of pending entries, Pub/Sub loses messages on disconnect |
| HyperLogLog | `PFADD`, `PFCOUNT`, `PFMERGE` | Approximate distinct counts in about 12 KB | No membership test or listing, about 0.81% standard error |

Name keys for capacity as well as meaning. One global `leaderboard` key puts all writes and memory on one node, while boards per contest or per day spread out.

Avoid `KEYS`, and unbounded `HGETALL` or `SMEMBERS` on large structures. Iterate with the `SCAN` family and page through large collections. Pipelining saves round trips but is not atomic. `MULTI` and `EXEC` run together but do not roll back earlier commands when a later one fails.

### Pattern 1: token bucket rate limit

A bucket holds up to `capacity` tokens and refills at a steady rate. Each request spends one. It allows bursts and uses constant memory per user. Reading and writing the bucket in separate calls would let two gateways spend the same token, so do both in one script.

```lua
-- KEYS[1] = rate:{tenant}:{api_key}
-- ARGV    = capacity, refill_per_second, cost
local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)
local cap, rate, cost = tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3])

local b = redis.call('HMGET', KEYS[1], 'tokens', 'ts')
local tokens = tonumber(b[1]) or cap
local last = tonumber(b[2]) or now
tokens = math.min(cap, tokens + math.max(0, now - last) * rate / 1000)

local allowed = 0
if tokens >= cost then
  tokens = tokens - cost
  allowed = 1
end
redis.call('HSET', KEYS[1], 'tokens', tokens, 'ts', now)
redis.call('PEXPIRE', KEYS[1], math.ceil(cap / rate * 1000) + 1000)
return {allowed, math.floor(tokens)}
```

Taking the time inside the script avoids trusting every gateway's clock. The expiry is just over one full refill, so an idle bucket disappears and comes back full, which is what it would have been anyway.

### Pattern 2: exact sliding window

When the rule is "at most 100 in any 60 seconds", keep one sorted set entry per request.

```
-- one script, so steps 1 to 3 cannot interleave
1  ZREMRANGEBYSCORE rate:user:100 0 <now - 60000>    drop old requests
2  ZCARD rate:user:100                               count what remains
3  if count < limit: ZADD rate:user:100 <now> <uuid> and PEXPIRE, allow
   else: return 429
```

Add only when you allow. If you add first and count afterwards, rejected requests fill the window and a client that keeps retrying never gets back in, which is rarely what you want. This is exact, but memory grows with the limit, so prefer the bucket for large limits.

The [API rate limiter](/system-design/problems/02-api-rate-limiter) uses this atomic decision while the rules live in a durable store. Say what happens when Redis is down: a local limit per gateway, or fail open for cheap reads and closed for costly or risky calls. Silently allowing everything is a choice, not high availability.

### Pattern 3: leaderboard

```
ZADD      board:{contest:9} 1500 player:7
ZREVRANGE board:{contest:9} 0 9 WITHSCORES     -- top ten, O(log N + K)
ZREVRANK  board:{contest:9} player:7           -- my rank, O(log N)
ZREMRANGEBYRANK board:{contest:9} 0 -10001     -- keep the best 10,000
```

Never pull a million scores into the application to sort them. The trap is replay: a redelivered "add 50 points" event applied with `ZINCRBY` counts twice. Either write the absolute score computed by the source, or record the event ID and apply the increment in the same script. The [leaderboard](/system-design/problems/95-leaderboard-system) design covers splitting very large boards.

### Pattern 4: reserve scarce stock

Check the per-user limit and the stock, then take both, in one step.

```lua
-- KEYS: {sale:42}:stock  {sale:42}:user:91  {sale:42}:res:<request>  {sale:42}:expiring
-- ARGV: qty, per_user_limit, expires_at_ms, request_id, user_id
if redis.call('EXISTS', KEYS[3]) == 1 then return 'ALREADY' end
local qty = tonumber(ARGV[1])
if tonumber(redis.call('GET', KEYS[2]) or '0') + qty > tonumber(ARGV[2]) then
  return 'LIMIT'
end
if tonumber(redis.call('GET', KEYS[1]) or '0') < qty then return 'SOLD_OUT' end
redis.call('DECRBY', KEYS[1], qty)
redis.call('INCRBY', KEYS[2], qty)
redis.call('HSET', KEYS[3], 'qty', qty, 'user', ARGV[5])
redis.call('ZADD', KEYS[4], ARGV[3], ARGV[4])
return 'RESERVED'
```

The `{sale:42}` hash tag puts all keys in one cluster slot, which a script requires. The cost is that the whole sale runs on one primary.

A key that expires on its own does **not** give stock back. A sweeper reads due entries from the sorted set and releases them with another script that runs once per reservation.

```board
title: Reserve in Redis, commit in the database
buyer [0,0] white: Checkout API | sends a request id
redis [0,1] green: Redis | one script checks | limit and stock
queue [1,0] purple: Order queue | at least once
worker [2,0] blue: Order worker | dedup by request id
db [2,1] yellow: Order database | truth for paid orders
sweep [0,2] red: Sweeper | returns expired holds

buyer -> redis
buyer ..> queue
queue -> worker
worker -> db: insert once
sweep !> redis: release
```

The script makes the decision fast. It does not make it durable: the process can die before the order is queued, and a failover can forget the reservation. So the database still enforces final stock with a guarded update, payment and expiry are guarded state changes, and a job reconciles the two. See [flash sale](/system-design/problems/68-flash-sale-system).

### Pattern 5: live routing and ephemeral delivery

Chat needs to know which gateway holds a user's connection. Store `presence:{user}` as a hash of device to gateway with a heartbeat expiry, then publish to that gateway's channel. Pub/Sub drops messages for anyone disconnected, so [real-time chat](/system-design/problems/07-real-time-chat) keeps messages in Cassandra and clients fetch what they missed using a cursor. Switching to Streams is reasonable only if you also design claiming of pending entries, retries, retention and replay.

### Pattern 6: Redis as the live primary

A [shopping cart](/system-design/problems/67-shopping-cart-system) can live in a hash, with a script that merges a guest cart into the user's cart at login. This is not a cache. Eviction must not silently empty a basket, so run it with a no-eviction policy, persistence, replicas and a snapshot into a database.

## Choosing and trade-offs

### A lease is not a lock

`SET lock:job <token> NX PX 30000` creates a claim that expires. Release it with a script that deletes only if the token is still yours, so a slow worker cannot delete its successor's lease. Neither step stops a worker that paused past the expiry while another took over.

- **Use a unique token and an expiry.** Renewing proves you can reach Redis now, not that your earlier work was uninterrupted.
- **Fence the resource.** Give each grant an increasing number and make the protected store reject older ones. Best if that store issues the number itself. A Redis `INCR` can go backwards after a failover, and no number helps if nothing checks it.
- **Make completion safe to repeat.** Store the result or a conditional state change with the real effect. A lease schedules work, it does not deduplicate it.

When two owners would corrupt data, rely on a conditional write, a consensus-based election or a single writer queue. Redlock does not remove the problem of paused processes and clock assumptions. See [Safe Commands and Exclusive State](/system-design/playbooks/safe-commands-and-exclusive-state) and the [distributed lock manager](/system-design/problems/29-distributed-lock-manager).

### Redis or something else

| Need | Redis is fine | Choose instead |
|---|---|---|
| Limit or counter | Approximate under failover | Database counter if billing depends on it |
| Work queue | Short-lived jobs, modest retention | Kafka for long replay, a workflow engine for long steps |
| Cache | Shared across servers | In-process copy for one very hot, read-only value |
| Lock | Avoiding duplicate effort | Database constraint when correctness depends on it |

## Failure modes

| State | What goes wrong | Recovery |
|---|---|---|
| Derived cache or ranking | Eviction, restart or failover empties it | Limit database reads, merge misses, rebuild from source or events |
| Session, cart, coordinator | Lost state or repeated work | Reauthenticate or resync, state the loss, use snapshots and AOF |
| Stock or money | An acknowledged write disappears | Keep the decisive check in a transactional database and reconcile |

**Persistence** narrows loss. RDB snapshots restore quickly and lose writes since the snapshot. AOF with `appendfsync everysec` can lose about a second, and `always` costs latency. **Replication is asynchronous.** `WAIT 1 100` waits up to 100 ms for one replica to confirm. It shrinks the window but does not guarantee that replica is promoted. If the remaining loss could oversell or double-spend, Redis cannot be the only record.

**Sentinel** handles failover for one primary with replicas. **Cluster** splits keys into 16,384 slots and fails over each shard, and clients must follow `MOVED` and `ASK` redirects. A script cannot span slots.

**Hot keys** defeat the cluster. Replicas do not add write capacity, and one large value can fill a network link. Serve hot reads from short local copies or `key:0` to `key:R-1`. Batch hot writes, split counters that can be summed, or hand each node a quota. A single stock number cannot be decremented independently on many shards without such a quota.

**Memory** includes object overhead, fragmentation, replicas and headroom. `allkeys-lru` can evict a key long before its TTL.

**Pub/Sub** in a classic cluster sends each message to every node. Redis 7 sharded Pub/Sub keeps a channel within one slot. Neither replays.

Watch latency and the slow log, CPU per primary, evictions, hit ratio per key family, replication lag and the busiest keys. Total throughput can look fine while one shard melts.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Redis handles the rate limit" | A token bucket in one script, with a stated behaviour when Redis is down |
| "Lua makes it a transaction" | Atomic on one server, with no rollback and nothing about other systems |
| "The reservation expires by TTL" | A sweeper returns the stock, since expiry alone runs no logic |
| "`WAIT` makes it safe" | It narrows loss, and the database still enforces the rule |
| "Add replicas for the hot key" | Reads yes, writes no |

## 60-second recall

- **Five things:** authority, keys, atomic step, expiry, rebuild.
- **Rate limit:** token bucket by default, sorted set when exact.
- **Scripts:** check and change together, short, one slot.
- **Lease:** reduces duplicate work, fencing protects the resource.
- **Replay:** increments need event IDs.
- **Loss:** plan for missing writes after failover.
- **Line to remember:** say what happens between the Redis decision and the durable record.

For cache-aside races see [caching and invalidation](/system-design/core-concepts/12-caching-patterns-and-invalidation), and for the side effect after a Redis decision see [idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

:::depth Senior | An idempotency claim done properly | SET NX claims the work, but the states after the claim carry the design.
A client retries a payment request. You claim its key:

```
SET idem:{user:91}:ab12 "PENDING:<hash>" NX PX 60000
```

If it succeeds, you do the work, then overwrite the value with the result and a long expiry such as 24 hours. If it fails, read the value. A stored result is returned as is. `PENDING` means another attempt is running, so answer "try again shortly". A different request hash under the same key is a client error.

Now the hard parts. If the worker dies, the short pending expiry frees the key and a retry runs the work again, even though the first attempt may have charged the card. A failover can also lose the claim. So Redis is a fast filter here, not the guarantee. Pass the same key to the provider, and put a unique constraint on it in the database that records the payment. Those two stop the double charge. Redis only saves you the round trip for most duplicates.

Say that out loud. Interviewers often ask "what if Redis loses the key?", and the good answer is "then the database constraint still holds".
:::

:::depth Senior | What a long script costs | Every millisecond in a script is a pause for every other client of that node.
A node serves 50,000 commands a second. A script that loops over a 200,000-member set might take 100 ms. During that time about 5,000 commands queue behind it, and their callers may start timing out and retrying, which adds load.

Keep a script to a bounded number of operations. Do not clean up unbounded history inside the request path: trim a little on each call, or let a background job work in batches of a few hundred. Delete very large keys with `UNLINK`, which frees memory in the background.

Scripts are also not rolled back. If one fails halfway, for example on a wrong type, the earlier writes stay. Check the preconditions first, then write. `SCRIPT KILL` stops a runaway script only if it has not written anything yet.

Declare every key a script touches in `KEYS`, so the cluster can route it correctly. Building key names inside the script works on one node and breaks when slots move.
:::

:::depth Staff | Quotas for a key too hot for one node | Hand out budget in batches and accept a bounded error.
A global limit of 1,000,000 requests a second for one large customer cannot go through a single key: one primary handles around 100,000 simple operations a second.

Split the budget. Each of 100 gateways asks Redis for a lease of tokens, say 1,000 at a time, and spends them from local memory. Redis then sees about 1,000 calls a second instead of a million.

The trade is precision. Tokens leased to an idle or crashed gateway are unused until they expire, so the customer may get less than the limit. If leases outlive the window, they can briefly get more, by at most the outstanding leased amount: here 100,000 tokens, a tenth of one second's budget. Smaller batches tighten the bound and raise Redis traffic. Size batches from each gateway's recent rate.

The same idea works for stock: give each shard a slice of 10,000 units. You will then have to handle one shard selling out while others still hold units, by rebalancing or by letting buyers try another shard. State that, because "shard the counter" alone does not preserve the limit.
:::
