A distributed cache sounds like a hash map with a network in the middle. The interview is about everything a hash map never does: serving old data, losing a shard, and sending your database a flood it cannot survive.

> **The answer in 30 seconds.** Split keys into 16,384 slots spread over many primaries, each with one replica. Clients hold the slot map and talk to the right node directly. The database stays the truth: read through the cache on a miss, invalidate after a commit, and set a TTL on everything.

## Functional requirements

1. `get`, `set` and `delete` by key, with an optional TTL.
2. Atomic increment.
3. Evict entries when memory is full.
4. Add and remove nodes without taking the cache down.

**Out of scope:** being the only copy of anything, and transactions across shards.

**Ask before designing:** how large are the values, how stale may a read be, and can the database survive if the cache is empty?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Latency | A `get` under 2 ms at p99 over the network | Direct routing, no proxy hop |
| Hit ratio | Above 95% | Enough memory and a sensible eviction policy |
| Scale | 10 TB of hot data, 100 million reads a second | Hundreds of shards |
| Availability | 99.9% | A replica per shard |
| Staleness | Bounded, never forever | Invalidation plus a TTL on everything |

## Capacity estimates

Take entries of about 1 KB, and fill a 64 GB machine to 70%, leaving room for replication buffers and fragmentation.

| Estimate | Working | So what |
|---|---|---|
| Memory | 10 TB ÷ 45 GB ≈ 224 primaries | 448 machines with replicas |
| Work | 100 million ÷ 224 ≈ 450,000 a second per machine | Several shards or a multithreaded server on each |
| Misses | 95% hits sends 5 million reads a second to the database, 99% sends 1 million | The hit ratio sizes the database |
| One dead machine | 1 in 224 keys ≈ 450,000 requests a second | Without a replica, a 45% jump on 1 million |
| Network per machine | 450,000 × 1 KB ≈ 450 MB a second | Fine at 1 KB, not at 1 MB |

Say this aloud: **the hit ratio sizes your database**. One single-threaded cache process handles roughly 100,000 simple operations a second without batching. Redis Cluster is designed for up to about 1,000 nodes, so a fleet this size is usually split into several clusters.

Ask about value size. At 1 MB per value, a 25 Gbps network card serves only about 3,000 reads a second, and bandwidth replaces memory as the limit.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Entry | Value, expiry, version, eviction metadata | Key, in an in-memory hash table |
| Slot | One of 16,384 slices of the key space | `CRC16(key) % 16384` |
| Slot map | Which primary and replica own each slot | Cached in every client |
| Node | Its role, address, slots and health | Node id |

The database behind the cache is the only truth. Every entry here may vanish at any moment.

```
user:{42}:profile   -> { v: 8, data: <bytes> }     TTL 3600 s + jitter
user:{42}:settings  -> { v: 3, data: <bytes> }     same slot: same {tag}
missing:user:999    -> "not found"                 TTL 10 s
slot map            -> [ 0-72 -> node1, 73-145 -> node2, ... ]
```

Key design is part of the answer. Only the text inside `{}` is hashed when it is present, so related keys can be forced onto one shard and updated by one script. Overuse it and one shard gets all of a large customer's traffic. Each entry also costs tens of bytes of bookkeeping, so millions of tiny keys waste memory that grouping into hashes would save.

## API design

```
get(key)                          -> value | miss
set(key, value, ttl)              -> ok
set(key, value, ttl, IF_ABSENT)   -> ok | exists
delete(key)
incr(key)                         -> new value
```

- A timed-out `get` is treated as a miss, within a budget, or a slow cache becomes a flood on the database.
- A timed-out `set` or `delete` is **unknown**. Only the TTL bounds the damage if a `delete` never landed.
- A timed-out `incr` must not be retried blindly, because it may count twice.
- A node that does not own the slot replies `MOVED` with the right address.

## High-level design

### Does the cache keep a second copy?

This choice sets your bill and your failure story.

| | Replicated shards (Redis Cluster style) | No replicas, clients hash (Memcached style) |
|---|---|---|
| A node dies | Its replica takes over in seconds | Its keys miss until refilled |
| Memory cost | About double | One copy |
| Old data after failure | A lagging replica can bring it back | A node that drops out and rejoins can |
| Choose it for | A database that cannot absorb the extra misses | Cheap, simple values and plenty of database headroom |

**My advice:** one replica per shard. At the scale above, losing one machine would otherwise raise database load sharply. Say that this is the reason, because "for high availability" alone is not one.

> The idea underneath this design is that [Redis holds derived state](/system-design/technologies/redis-as-derived-state). You must be able to lose all of it.

### Draw this

```board
group green Cache cluster: shardA shardB repA repB
group purple Keeps it honest: db inval

app [1,0] white: App server | tiny L1 cache | slot map + timeouts
db [3,0] yellow: Database | the truth
shardA [0,1] green: Shard A primary | slots 0 to 8191
shardB [1,1] green: Shard B primary | slots 8192 to 16383
inval [3,1] white: Invalidator | tails the change log | retries until done
repA [0,2] white: Replica A | promoted on failure
repB [1,2] white: Replica B | promoted on failure

app -> shardA: get, set
app -> shardB
app -> db: on a miss
db ..> inval: change log
inval -> shardB: delete keys
shardA ..> repA: async
shardB ..> repB: async
```

Earn each box:

1. One cache node beside the database, filled on a miss.
2. The data no longer fits, so split it across shards.
3. A lost shard hurts the database, so replicate it.
4. Writes leave old values behind, so invalidate from the database's change log.
5. A few keys take most of the traffic, so keep a tiny cache inside each app server.

### One read and one write, end to end

1. The app looks in its L1 cache. A hit costs no network call at all.
2. It computes the slot from the key, looks up the owner in its cached slot map and sends `get` on a pooled connection.
3. On a hit, the value comes back in under a millisecond or two.
4. On a miss, one request per key loads the row from the database, with a deadline.
5. It stores the value with its version and a jittered TTL, then answers.
6. A write commits to the database first. The app then invalidates the key.
7. The invalidator reads the same change from the database log and invalidates again, in case step 6 never ran.
8. The primary copies each change to its replica shortly afterwards.

## Deep dives

### Which node has my key?

**The obvious approach** is `hash(key) % number_of_nodes`. Go from 224 nodes to 225 and more than 99% of keys now point somewhere else. Nearly every read misses at once, and 100 million reads a second land on a database sized for 1 to 5 million.

**Instead**, use a fixed number of slots and a table that says which node owns each one. `CRC16(key) % 16384` never changes. Only the table changes. With 224 primaries, each owns about 73 slots.

Clients cache the table and connect straight to the owner. If the table is stale, the `MOVED` reply corrects it, and the client retries and refreshes.

Adding a node means moving some slots to it while they are in use:

```
1. Mark slot 900 as MIGRATING on the old node, IMPORTING on the new.
2. Copy its keys across in small batches.
3. A key still on the old node is served there.
4. A key already moved gets ASK: try the new node, this request only.
5. Hand over ownership. Clients now get MOVED and update their map.
```

A slot whose keys are copied causes no misses. A new node that simply starts empty causes a burst of them. Move a few slots at a time, and watch for large values, because moving one blocks the node while it is sent.

> Compare hash slots with a hash ring in [Consistent Hashing](/system-design/core-concepts/05-consistent-hashing).

### How do stale values get in?

**The obvious approach** is to update the cache right after updating the database. Two writers can then apply their changes in opposite orders in the two stores, and the cache keeps the older one.

Use **cache-aside** instead: read the cache, on a miss read the database and fill the cache. On a write, commit to the database first and then invalidate. That removes the writer against writer race, but one race remains:

```diagram
Slow reader              Cache                    Writer
  │  miss, reads v7      │                        │
  │                      │      commits v8, then  │
  │                      │◀───────────────────────┤
  │  stores v7           │                        │
  ├─────────────────────▶│  old value is back     │
  ▼                      ▼                        ▼
```

Nothing deletes it again, so it stays until the TTL. The fix is to leave evidence behind. Instead of deleting, the writer stores a short-lived marker that carries version 8 and no data, which readers count as a miss. Every write to the cache goes through one atomic script:

```
current = entry.v
if current exists and current > new.v: refuse      -- older than what we know
replace the entry with new.v, plus new.data unless it is a marker
set TTL (30 s for a marker, normal TTL for data)
```

The reader holding version 7 is refused. A reader that loaded version 8 is accepted, which is why the test is "greater than" and not "greater or equal". The marker has to outlive the slowest refill, so give the database read a deadline well under 30 seconds and drop fills that exceed it.

The second gap: the app commits and crashes before invalidating. Have a separate process tail the database's change log and invalidate, retrying until it works. TTL is the last line of defence, not the plan.

> [Caching](/system-design/core-concepts/12-caching-patterns-and-invalidation) covers the other write patterns, and [hot state with an authority](/system-design/playbooks/hot-state-with-an-authority) covers who is allowed to be right.

### What happens when a popular key expires?

Every request misses at the same moment and runs the same expensive query. A key read 50,000 times a second whose query takes 200 ms puts about 10,000 identical queries in flight. This is a **stampede**, and each query slows the others, so the key may never refill.

- **Inside one server:** let one request load the key and make the rest wait for it. With 200 servers the database sees at most 200 queries, not 10,000.
- **Across servers:** if even that is too many, one server takes a short lock and refills while the others serve the old value.
- **Before it expires:** store a soft expiry inside the value, shorter than the real TTL. The first reader past it refreshes in the background, and everyone else keeps getting the old value.

```
v = cache.get(key)
if v and now < v.softExpiry:  return v
if cache.set("lock:"+key, me, ttl=5s, IF_ABSENT):
    refresh, then store with a new softExpiry
else if v:  return v               -- slightly old, on purpose
else:       wait briefly, read again
```

Two related floods need their own fix. Keys loaded together expire together, so add random jitter to TTLs. Keys that do not exist never get cached, so store "not found" for a few seconds, or a script probing random ids reaches the database every time.

### What about one very hot key?

A key lives on one shard. Adding shards does not split it. At 500,000 reads a second for one key, that shard is finished while the other 223 sit idle.

**First**, put a tiny L1 cache inside each app server. If 200 servers each keep the key for one second, the shard sees about 200 reads a second instead of 500,000. The price is that each server may be a second behind.

**If values are too big or too fresh for that**, store copies as `key#1` to `key#8`, which hash to different slots, and read one at random. Every write must now invalidate all eight, and for a moment they disagree.

**For a hot counter**, copies do not help, because the load is writes. Split it into sub-keys, increment a random one and add them up on read.

Say how you find the key: sample commands in the client, count per key over a few seconds, and promote a key to L1 once it crosses a threshold. A hot key list configured by hand is out of date on the day it matters.

### What happens when a node dies?

The other primaries stop hearing from it, agree it is gone and promote its replica. That takes seconds, governed by a node timeout. Too short a timeout causes failovers during a brief network wobble.

During those seconds, its slots answer nothing. If every app thread waits for a socket timeout, the app stalls even for keys on healthy shards. So give cache calls a timeout of a few tens of milliseconds, stop calling a node that keeps failing, and **cap how many requests may fall through to the database at once**. Reject the rest. An uncapped fallback turns a cache problem into a full outage.

Replication is asynchronous, so writes the old primary had accepted but not copied are lost. A lost `set` is just a miss. **The trap** is a lost invalidation, which brings an old value back to life. Your TTL bounds how long, so choose it per data type.

One setting matters for a cache. By default Redis Cluster stops serving everything if any slot has no owner. Turn that off (`cluster-require-full-coverage no`), so losing one shard and its replica costs only that shard's keys.

See [circuit breakers and bulkheads](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| A primary dies | Misses on 1 in 224 keys for seconds | Replica promoted, clients refresh the slot map |
| Primary and replica both die | Those keys miss until replaced | Database cap holds, a new empty node takes the slots |
| Network split | The minority side stops accepting writes | The majority side promotes, stale entries age out by TTL |
| Invalidator stops | Values stay old, silently | Alert on its lag behind the change log, replay from its offset |
| Memory full | Hit ratio falls, evictions climb | Add shards, or shorten TTLs on low value data |
| Whole cluster restarts | Database near its limit | Let in a small share of traffic and grow it as the cache warms |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Smart client with a slot map | One network hop | Routing logic in every client language |
| Asynchronous replication | Fast writes | Recent writes lost on failover |
| Cache-aside | The cache can fail without losing data | Stale reads and a miss penalty |
| L1 cache in each server | Absorbs hot keys | Servers disagree for a moment |
| Long TTLs | A higher hit ratio | A missed invalidation lasts longer |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Consistent hashing, so adding nodes is free" | Moved keys miss unless you copy them |
| "Write-through keeps them consistent" | Two systems share no transaction, so say what happens when one write fails |
| "If the cache is down, read the database" | Only up to a limit the database can take |
| "Shard more for the hot key" | One key cannot be sharded, so copy it or cache it locally |
| "Redis Cluster never loses data" | Failover with async replication can lose acknowledged writes |
| "Delete the key after the write, done" | A slow reader can put the old value back |

**How deep to go:** with one to two years of experience, slots, cache-aside, TTLs and a clear stampede answer are strong. Senior candidates are expected to raise the refill race and protect the database during a failure.

## 60-second recall

- **Shape:** 16,384 slots, many primaries, one replica each, smart client.
- **Truth:** the database. The cache may be empty at any moment.
- **Write:** commit, then invalidate from code and from the change log.
- **Race:** a slow reader can restore an old value, so compare versions.
- **Stampede:** one loader per key, stale while refreshing, jittered TTLs.
- **Hot key:** local cache first, then copies.
- **Line to remember:** the hit ratio sizes your database.

:::depth Senior | A hash ring instead of slots | Same goal, different owner of the map.
With client-side consistent hashing, keys and nodes are placed on a ring and a key belongs to the next node clockwise. Finding it is a binary search over the sorted node positions. Give each machine 100 to 200 virtual points, or the shares will be badly uneven. Adding a node to `N` moves about `1/(N+1)` of the keys, all of them to the new node.

It needs no cluster protocol, which is why it suits Memcached. The weakness is agreement: two app servers with different node lists write the same key to different nodes, and one of those copies becomes stale. A node that drops out of the list and returns later still holds what it had, including values that were invalidated elsewhere while it was gone. Push the list from one configuration service, keep TTLs, and flush a node before letting it rejoin.

Bounded-load hashing adds one rule: a node already above, say, 125% of the average passes the key to the next one. It protects against uneven load, not against a single hot key.
:::

:::depth Senior | Eviction is approximate, and expiry is lazy | Know what your cache really does when memory is full.
Redis does not keep a perfect LRU list, which would cost two pointers per entry and an update on every read. It samples a few keys, five by default, and evicts the best candidate among them. Its LFU mode keeps a small, decaying frequency counter.

Pick the policy on purpose. `allkeys-lru` may evict anything. `volatile-lru` only evicts keys that have a TTL, so if nothing has one, writes start failing.

Expired keys are removed when touched, plus by background sampling, so memory can stay occupied after TTLs pass.

Choose **LRU** for recency-driven traffic. A one-off scan can flush it: a nightly job that reads every user pushes out the users who are actually online. Choose **LFU**, or an admission policy such as W-TinyLFU in an in-process cache, when a few keys stay popular for a long time. In Memcached, memory is split into size classes, so one class can evict while another sits half empty.
:::

:::depth Senior | Write-through and write-behind | Neither gives you a transaction.
**Write-through** updates the database and the cache on every write. Reads are fresher, writes are slower, and you still have to decide what happens when the second step fails. Concurrent writers need the version check too, or the cache can end up holding the older of two writes.

**Write-behind** updates the cache and writes the database later in batches. It is fast and absorbs bursts: 10,000 increments to one counter become one update. But a crash loses whatever was not flushed, and here the cache is briefly the only copy. Use it for view counts, never for orders.

**Refresh ahead** reloads a popular key shortly before it expires, which spares readers the miss. It wastes work on keys nobody reads again, so apply it only to keys with recent traffic.

**Write-around** (writing past the cache) updates the database and leaves the cache alone until someone reads. It is what you get from cache-aside, and it keeps write-heavy, rarely read data from filling memory.
:::

:::depth Staff | Warming a cold cluster | A new or restarted cache is a load test on your database.
Never point all traffic at an empty cluster. At 100 million reads a second, even a 50% hit ratio in the first minutes means 50 million database reads. Options, in order of preference:

- Let the new cluster fill from the old one on a miss, before it falls back to the database. Invalidations must reach both clusters while this runs, or you copy stale values across.
- Shift a small share of traffic first, say 1%, and grow it as the hit ratio rises.
- Preload the most popular keys from recent access logs. Load them through the same versioned write, so a preload cannot overwrite a newer value.

Watch database load, not the cache, while you do it. Stop the shift if load approaches the limit you agreed, and have the switch back ready before you start.
:::

:::depth Staff | Caches in more than one region | An invalidation can arrive before the data it describes.
Run an independent cache per region, filled from that region's database replica. If the write region sends deletes directly, a remote reader can miss, read the not yet replicated old row, and cache it again.

Drive each region's invalidation from its own replica's change stream, so the delete happens after the new data is there. A short marker with the new version also works: the old row from a lagging replica is refused.

Readers who must see their own write can be sent to the write region for a few seconds, using a cookie that records when they last wrote.

Do not replicate the cache itself across regions. Copying entries moves stale values as fast as fresh ones, and most keys are never read in the other region. A region that loses its link keeps serving what it has until TTLs expire. Decide whether that is acceptable per data type. A product description can be an hour old. A permission or a price probably cannot, so give it a short TTL or do not cache it there.
:::
