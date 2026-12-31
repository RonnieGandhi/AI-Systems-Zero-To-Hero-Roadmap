A cache keeps a copy of an answer somewhere closer or cheaper than where it came from. Reading from it is easy. What happens when the real data changes, and when the cache is suddenly empty, is where designs fail.

> **The answer in 30 seconds.** Name the source of truth, how stale a read may be, and what a miss costs. Start with cache-aside: read the cache, fall back to the database, and delete the key after a write commits. Add an expiry with jitter, stop many callers rebuilding the same key, and plan for the whole cache disappearing, because the database has to survive it.

## Why it matters

The hit ratio `h` decides how much traffic reaches the database:

```
database reads per second = total reads × (1 - h)

100,000 reads/s at 95% hits  ->   5,000 reads/s reach the database
100,000 reads/s at 80% hits  ->  20,000 reads/s reach the database
```

A drop from 95% to 80% is not "15% worse". The database gets **four times** the load. That is why a cold start or a lost cache cluster needs its own plan. The sum assumes one miss causes one database read. Request merging lowers it, and a miss that fans out into several queries raises it.

Cache only when repeated reads, expensive computation or remote latency justify a second copy. Uniformly random reads with no popular set gain little. And check the query first: caching a table scan keeps the wasted work on every miss and every refresh. An [index](/system-design/core-concepts/10-indexing-and-query-optimization) may be the real fix.

Also ask whether this is a cache at all. A cached product page can be rebuilt from the database. A cart or a rate-limit counter held only in Redis is the **real data**. "We just rebuild it" does not apply to those.

## How it works

### The layers

| Layer | Rough latency | Saves | New problem |
|---|---|---|---|
| Browser or service worker | About 0 to 10 ms | The network | You cannot reach in and delete it |
| [CDN](/system-design/core-concepts/16-cdn-and-edge-delivery) edge | A few to tens of ms | Long round trips and origin bandwidth | Purge takes time, keys must be safe |
| In-process cache | Well under 1 ms, often microseconds | The hop to Redis | One copy per server, each with its own staleness |
| Redis or Memcached | Under 1 ms inside a data centre | Database queries, shared by all servers | Another cluster to run |
| Database buffer pool | 0.1 to 1 ms for a simple read | Disk reads | Still runs the query |
| SSD, the source | 0.1 to 10 ms | Nothing | |

Pick the highest layer that can safely serve the answer. Every layer adds another copy to keep fresh.

### Read and write policies

| Policy | What happens | Good and bad |
|---|---|---|
| Cache-aside, delete after commit | A miss loads and fills. A write commits to the database, then removes the key | The default. A failed delete or a race leaves a bounded stale copy |
| Read-through or write-through | The cache layer loads misses, and writes pass through it to the store | Recent writes are warm and clients are simple. Two stores are still not atomic |
| Write-around | Writes skip the cache, later reads fill it | No memory wasted on values never read. The first read misses, and old copies still need removing |
| Write-behind | Acknowledge after the cache write, flush later in batches | Very fast writes, and repeated writes merge. Unflushed data can be lost |

Write-behind makes the cache the truth for a while. Do not use it for balances or reservations unless you have designed its durability and recovery. With write-through, say which store commits first, how a half-done write is repaired and what readers can see in between.

### Cache-aside

```python
def update_profile(user_id, changes):
    db.update(user_id, changes)          # commit first
    try:
        cache.delete(f"profile:{user_id}")
    except CacheError:
        retry_queue.add(user_id)         # the expiry is the backstop


def read_profile(user_id):
    key = f"profile:{user_id}"
    hit = cache.get(key)
    if hit is not None:
        return hit
    row = db.read(user_id)
    cache.set(key, row, ttl=300 + random.randint(0, 60))
    return row
```

**Why delete, not update?** Two writers can reach the cache in the opposite order to the database, leaving the older value behind. **Why after the commit?** Delete first and a reader can reload the old row while the write is still pending. Deleting after narrows that window without closing it.

### The stale refill race

1. Reader A misses and reads version 1 from the database.
2. Writer B commits version 2 and deletes the key, which is already empty.
3. Reader A, delayed, stores version 1.

Version 1 now stays until it expires or the next write. Comparing versions on fill only helps if something is left to compare against, and a plain delete leaves nothing. Two fixes work:

- **Leave a marker.** Instead of deleting, the writer stores `version 2, no value` for a short time. A fill succeeds only if its version is at least the stored one. Both the marker write and the fill check this atomically with a script, so neither can lower the stored version.
- **Use a fill lease.** A miss hands the reader a token. A delete cancels the token, so the late fill is refused.

A third option is a versioned key such as `profile:42:v817`. Old and new values cannot collide, but readers must learn that the current version is 817 from a fresh pointer. Bumping a number in the database while readers still ask for `v816` changes nothing. Old versions also need to expire.

### Invalidation from the change log

Application code forgets write paths: admin tools, batch jobs, a second service. Publishing changes from an [outbox or change data capture](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox) stream catches them all without making the write wait for the cache. It is still asynchronous and can delay or repeat messages, so make invalidation safe to repeat and watch the lag. In-process caches on many servers need the same treatment, or a short expiry that you accept as bounded staleness.

## Choosing and trade-offs

### Expiry and eviction are different

**Expiry (TTL)** says how long an entry may be used. **Eviction** removes entries when memory is full. An entry can be evicted long before it expires, so a long TTL does not protect a hot set from being pushed out.

| Eviction policy | Favours | Weak spot |
|---|---|---|
| LRU | Recently used | One big scan pushes out useful entries |
| LFU | Frequently used | Keeps counters, adapts slowly to new favourites |
| Admission filter such as TinyLFU | Only lets in keys likely to be reused | More machinery |

Add **jitter** to expiry times. If you load everything at startup with exactly 300 seconds, it all expires at the same moment.

A cache expiry is not a business rule. [Ephemeral stories](/system-design/problems/49-ephemeral-stories) check `expires_at` and deletion on every read, then let the database TTL and object storage lifecycle rules clean up later. A cached copy or a signed URL must never outlive the content.

### What goes in the key

Include every input that changes the answer or who may see it: tenant, locale, encoding, schema version, ranking snapshot and permission scope. Leave out per-request noise, or nothing ever hits. A shared key for a private response that omits the viewer serves one person's data to another.

### Size it

Take 10 million entries, each a 50 byte key, a 1 KB value and about 100 bytes of overhead. That is roughly 11.5 GB. With one replica and 30% headroom for fragmentation and a lost node, plan about 30 GB. The [distributed cache](/system-design/problems/27-distributed-cache) design adds how keys are placed across nodes.

## Failure modes

| Pressure | What the database sees | Control |
|---|---|---|
| One hot key expires | Many readers rebuild the same value at once | Merge misses, serve the old value briefly, refresh early |
| Many keys expire together | A broad spike | Jitter, staged warm-up, a limit on database concurrency |
| Requests for keys that do not exist | Every request misses | Validate keys, rate limit, cache "not found" briefly |
| One viral key | One cache node or network card saturates despite a high hit ratio | Small in-process copies, `key:0` to `key:R-1` replicas, a CDN |
| Working set larger than memory | Constant eviction, hit ratio collapses | Smaller values, admission, more nodes, or stop caching it |

### Stop the stampede

**Singleflight** lets one caller fill a missing key while others in the same process wait. It does nothing across servers, so add a short lease in the shared cache to choose one rebuilder. Give waiters a deadline, and let the lease expire so a crashed rebuilder cannot wedge the key. Better for hot keys: keep serving the old value while one worker refreshes.

```board
title: One rebuild per missing key
apps [0,1] white: App servers | singleflight per process
cache [1,1] green: Shared cache | value, lease, version
db [2,1] yellow: Database | source of truth
log [2,0] purple: Change log | committed writes
inv [1,0] blue: Invalidator | safe to repeat

apps -> cache
apps -> db
db ..> log
log ..> inv
inv ..> cache: mark stale
```

The winner of the lease follows the arrow to the database and stores the result. Everyone else reads the cache again shortly.

For keys that do not exist, cache the "not found" for a short time, and bound it, or an attacker fills memory with unique misses. A [Bloom filter](/system-design/core-concepts/26-bloom-filter) over the known keys can reject most of them. "Maybe present" still needs a real lookup.

For one viral key, an in-process copy kept a few seconds removes most shared cache traffic. Independent counters can be split and summed. Do not split a value that needs one atomic writer.

### When the cache is down

If every server retries the database on its own, a cache incident becomes a database incident. Fail over to the database only through a **bounded** path, or serve stale or degraded answers where the product allows it. Limit concurrency per key and in total, drop optional requests and back off with jitter.

- **Cold cluster:** warm a measured set of valuable keys and ramp traffic. Warming everything recreates the spike.
- **Lost node:** clients refresh their routing, and you need headroom for the moved keys. Moving few keys still means those keys miss.
- **Late invalidation:** track change-to-invalidate age, the oldest queued event and version mismatches.
- **Reads that protect money or access:** check price, stock, permissions, revocation and balance at the source.

Watch hit ratio per key family, fill latency, evictions, fragmentation, hot keys and the oldest stale entry. One good average can hide a failing tenant or a single collapsing key.

For Redis structures and atomic scripts, see [Redis Patterns](/system-design/core-concepts/13-redis-patterns-for-interview-systems).

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Add a cache" | What is the key, the hit ratio, the cost of a miss and the staleness allowed |
| "Update the cache on write" | Delete or mark it after the commit, with a TTL as backstop |
| "Cache and database stay consistent" | They converge within a bound you name |
| "If Redis dies we read the database" | Only through a limit, since it may get many times its normal load |
| "Set a TTL so memory is fine" | Eviction policy and size decide memory, TTL decides freshness |
| "Write-back for speed" | Unflushed writes can be lost, so say what that loses |

## 60-second recall

- **Load:** database reads are total reads times (1 - hit ratio).
- **Default:** cache-aside, delete after commit, TTL with jitter.
- **Race:** a late fill can restore old data. Use a version marker or lease.
- **Expiry is not eviction.**
- **Stampede:** singleflight, lease, serve stale, refresh early.
- **Outage:** protect the database first.
- **Line to remember:** every copy needs a rule for how it becomes wrong and how it gets fixed.

:::depth Senior | Refresh early without coordination | Let the chance of a refresh rise as expiry approaches.
A value takes 2 seconds to rebuild and is read 500 times a second. When it expires, about 1,000 requests arrive before the first rebuild finishes.

Probabilistic early refresh, often called XFetch, lets one reader volunteer before that. Store the rebuild time `Δ` with the value. On each read, with `t` seconds left and `U` a random number in (0, 1]:

```
refresh now if   t + β × Δ × ln(U)  <=  0
```

`ln(U)` is negative, so the test is true when `-β Δ ln(U) >= t`. With `Δ = 2` and `β = 1`, at `t = 10` a reader needs `U <= e^-5`, under 1%. At `t = 4` it is about 14%. At `t = 1` about 61%. With heavy traffic, somebody refreshes well before expiry, and expensive values start earlier because `Δ` is larger. Raise `β` to refresh more eagerly.

Its limits matter. It helps hot keys only, since a cold key has nobody to volunteer. Several readers can still pick themselves, so cap concurrent refreshes. And it does nothing for a key that is already missing, where you still need singleflight or a lease.
:::

:::depth Staff | How stale can this really be | Add up every layer, because staleness stacks.
A product says prices update "within a minute". The page has a browser cache of 30 seconds, a CDN entry of 60 seconds, an in-process copy of 30 seconds and a shared cache of 300 seconds that is deleted on write.

If the delete works, the shared entry is fresh, but a server may hold its copy for 30 more seconds, the CDN may then fetch that old answer and keep it 60 seconds, and a browser another 30. The worst case is about two minutes. If the delete is lost, add up to 300 seconds, for about seven minutes.

So state the bound per data type, and make it true:

| Data | Bound | How |
|---|---|---|
| Description, images | Minutes | Long TTL, versioned URLs |
| Displayed price | Under a minute | Short TTL at every layer, invalidate on change |
| Price charged | None | Read the source inside the order transaction |

The third row is the strong move: allow a stale display and verify at the point of commitment. It is cheaper than making every layer strongly consistent, and you should say what the user sees when the two differ.
:::

:::depth Senior | Warming after a cold start | Traffic has to be ramped, or the database never catches up.
Your database handles 8,000 reads a second. Normal load is 100,000 reads a second at a 95% hit ratio, so it sees 5,000. After a full cache loss the hit ratio starts at zero and the database is offered 100,000, more than twelve times what it can do. Queries slow down, fills time out, the cache stays empty, and the loop feeds itself.

Admit only what the database can serve. Put a concurrency limit in front of it, reject or degrade the rest, and merge identical fills. The hot keys enter first, since they are requested most, so the hit ratio climbs quickly: with a skewed workload, a few percent of keys can carry most reads.

Then open traffic in steps, watching database latency, not only hit ratio. To shorten the recovery, preload the most requested keys from a recent access log, at a rate the database can absorb alongside live misses. Replicas and persistence in the cache reduce how often you face a fully cold start, but they do not remove the need for the limit.
:::
