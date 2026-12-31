Most products are read far more often than they are written, so reads are usually the first thing to hurt. The fix is a ladder: make one query cheap, then spread the work, then keep copies closer to the reader.

> **The answer in 30 seconds.** Climb in order: index the query, store a precomputed shape, add read replicas, add a cache, then push public content to a CDN. Each step adds another copy of the data. For every copy, say who owns the truth, how stale it may be and how you rebuild it.

## The problem

A product page is read thousands of times for each time it is edited. Every read costs CPU, memory, disk and a connection on your database, and sooner or later one of those runs out.

Start with a number, because it tells you how far up the ladder to climb.

```
10 million daily users x 50 reads each = 500 million reads a day
500 million / 86,400 seconds          = about 5,800 reads a second
peak at 3x average                    = about 17,000 reads a second
```

A well-indexed database on one good machine can often serve this many simple lookups. It cannot serve 17,000 queries a second that each join five tables and sort the result. So the first question is what one read costs, not how many there are.

### The rule that applies to every step

One store is allowed to decide what is true. Call it the authority. A mapping, a balance, a booking or a permission lives there. Indexes, replicas, caches, views and edge copies are all derived from it, and none becomes the truth because it is convenient to query.

## Solutions, simplest first

| Step | What it fixes | What you now manage | Move on when |
|---|---|---|---|
| Index and query fix | One query is slow | Slower writes, more disk | Queries are cheap but the machine is busy |
| Denormalised view | Joins and aggregates repeat | Keeping the view current | The view is read more than one node can serve |
| Read replicas | One node runs out of capacity | Replication lag | Latency or cost per read is still too high |
| Cache | The same data is read repeatedly | Invalidation, stampedes | Readers are far away and content is shared |
| CDN | Distance and egress | Edge freshness and privacy | Writes or data size are now the limit |

### 1. Fix the query and index it

"Show my latest 20 orders" on a table of 50 million orders:

```sql
SELECT id, total, status, created_at
FROM orders
WHERE user_id = 42
ORDER BY created_at DESC
LIMIT 20;

CREATE INDEX orders_user_recent ON orders (user_id, created_at DESC);
```

Without the index the database reads every row and then sorts. With it, the database jumps to user 42 and reads 20 entries already in order. Going from millions of rows touched to 20 beats any amount of extra hardware.

Check the plan with `EXPLAIN ANALYZE`. Also fetch only the columns you need, replace one query per item with one query for the batch, and page with a cursor on `created_at` and `id` rather than a large `OFFSET`. A bigger machine is a fair step here too, since it changes no code. [Indexing and query optimization](/system-design/core-concepts/10-indexing-and-query-optimization) covers the details.

**Move on when** each query is already cheap and the node is still saturated, or the answer needs heavy joins every time.

### 2. Store the shape the screen needs

A product page that shows the average rating should not average 40,000 reviews on every view. Compute it once and keep it.

```sql
-- kept current by the same transaction that writes the review
UPDATE product_stats
SET review_count = review_count + 1,
    rating_sum   = rating_sum + 5
WHERE product_id = 9;
```

You have three ways to maintain a view:

- **In the same transaction.** Always consistent, but every write gets slower and a popular row becomes a queue.
- **On a schedule.** A materialized view refreshed every few minutes. Simple, and stale by up to that interval.
- **From the change stream.** A consumer updates the view seconds after the commit. This is the [Derived Views](/system-design/playbooks/ordered-facts-and-derived-views) pattern.

The [news feed](/system-design/problems/06-news-feed-system) is the large version of this idea. It builds a list of item ids for each reader ahead of time, then still filters deleted, blocked and private content while serving.

**Move on when** the precomputed read is cheap but one machine cannot answer them all.

### 3. Add read replicas

A replica receives the primary's change log and serves reads. Three replicas give you roughly three more machines of read capacity and a standby for failover. They add no write capacity, because every replica applies every write.

The catch is **lag**. Replication is usually asynchronous, so a user saves a profile, reloads, reads a replica and sees the old name. Fixes, simplest first:

1. Send that user's reads to the primary for a few seconds after a write.
2. Remember the log position of the write and use only a replica that has reached it.
3. Always read the primary for the few things that must be current, such as permissions and checkout prices.

```sql
-- on the primary, after commit: keep this with the user's session
SELECT pg_current_wal_lsn();
-- on a replica: use it only if it has replayed at least that far
SELECT pg_last_wal_replay_lsn() >= '0/3000148'::pg_lsn;
```

Watch lag as a metric and take a replica out of rotation when it falls too far behind. See [replication and failover](/system-design/core-concepts/08-replication-failover-and-leader-election).

**Move on when** reads repeat heavily and you would rather not run ten replicas of a whole database to serve a small hot set.

### 4. Put a cache in front

A cache keeps the answer to a read in memory. The usual shape is cache-aside:

```
value = cache.get("product:9")
if value is missing:
    value = database.load(9)
    cache.set("product:9", value, ttl = 300s + random(0..60s))
return value

on write:
    database.update(9)      # commit first
    cache.delete("product:9")
```

The hit rate decides what the database still sees. At 17,000 reads a second, a 90% hit rate leaves 1,700 for the database. At 99% it leaves 170. The same arithmetic warns you: if the cache disappears, the database suddenly gets all 17,000.

Size memory by **distinct active keys**, not by request volume. A million reads of one profile need one entry. A million reads of a million profiles at 2 KB each need about 2 GB, plus overhead, replicas and headroom.

A small in-process cache on each app server is even faster and takes pressure off the shared one. It is also the hardest to invalidate, so give it a life of a few seconds. [Caching patterns](/system-design/core-concepts/12-caching-patterns-and-invalidation) and [Redis](/system-design/technologies/redis-as-derived-state) go further, and [distributed cache](/system-design/problems/27-distributed-cache) designs one.

### 5. Serve shared content from a CDN

A CDN keeps copies at edge locations near users. It suits images, video segments, scripts and public pages or API responses that many people see identically.

```
# a file whose name changes when its content changes
Cache-Control: public, max-age=31536000, immutable

# a public page that may be briefly stale
Cache-Control: public, s-maxage=30, stale-while-revalidate=60

# anything personal
Cache-Control: private, no-store
```

Versioned names such as `avatar.v7.jpg` avoid purging altogether. A wrong `public` header on a personal response shows one user's data to another, which is far worse than a slow page. See [CDN and edge delivery](/system-design/core-concepts/16-cdn-and-edge-delivery) and the [CDN design](/system-design/problems/17-cdn).

```board
title: Where a read is answered
group green Source of truth: primary
browser [0,0] white: Client | browser or mobile app
cdn [1,0] blue: CDN edge | shared public responses
app [2,0] white: App servers | small local cache
cache [3,0] blue: Shared cache | hot keys with expiry
primary [2,1] green: Primary database | owns every write
replica [3,1] yellow: Read replicas | slightly behind
view [1,1] yellow: Precomputed views | built from changes

browser -> cdn
cdn -> app: miss
app -> cache: get
app -> replica: miss
app -> primary: write
primary ..> replica
primary ..> view
```

A read should be answered as far left as its freshness rule allows.

### When one primary is no longer enough

If the data no longer fits one machine, or writes saturate the primary, none of the steps above will help. That is [sharding](/system-design/core-concepts/09-sharding-and-partitioning): split the data by a key so most reads touch one shard. It complicates joins and transactions, so reach for it last.

## Hard parts

### Stale data written back by a slow reader

Deleting after the commit looks safe and still has a race:

```diagram
Reader                  Cache        Database        Writer
  |  get: miss            |             |               |
  |---------------------->|             |               |
  |  load: gets v1        |             |               |
  |------------------------------------>|               |
  |                       |             |<--------------|  commit v2
  |                       |<----------------------------|  delete key
  |  set v1               |             |               |
  |---------------------->|             |               |
  |         cache now holds v1 until it expires         |
```

A short expiry bounds the damage, and for many products that is enough. When it is not, store a version with the value and let a small script write only if the incoming version is newer. After a delete, leave a short-lived marker holding the new version so the old value is rejected.

The delete itself can also fail. Retry it from an outbox, or drive invalidation from the database change log so no code path can forget it.

### The stampede

A key read 5,000 times a second expires. If reloading takes 200 ms, about 1,000 requests arrive in that gap and all go to the database. Three defences:

- **Coalesce.** One request reloads and the others wait for its result.
- **Serve stale.** Keep the old value a little longer and refresh it in the background.
- **Jitter expiry** so keys created together do not expire together.

Also cap how many database reads may run at once for cache fills. After a cache restart, shedding some traffic is better than losing the database.

### The hot key

One celebrity profile can overload the single cache node that owns it while the others idle. Cache it briefly inside each app server, or keep several copies under different keys and pick one at random. Delete all copies on write. Neither change moves the authority.

### Freshness is per field

Do not give a whole object one rule. A product description can be five minutes old. Stock shown on the page can be a few seconds old if checkout checks it again. A deleted or blocked item must disappear at once, so check that on the serving path even when the payload is cached.

The [URL shortener](/system-design/problems/01-url-shortener) shows it well. The destination is safe to cache for a long time, but expiry and deletion still apply. A permanent `301` redirect is cached by browsers, so you may never be able to revoke it. A `302` keeps you in control at the cost of more traffic.

### When the copy store fails

Decide what the reader sees. A cache outage usually means slower reads with a cap on database load. In [presence](/system-design/problems/50-user-presence-system), losing the lease store means "unknown", and must not become "everyone is offline".

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Index | Far cheaper reads | Slower writes and more storage |
| Denormalised view | No joins at read time | Extra write work and drift to repair |
| Read replicas | More read capacity and a standby | Possibly stale reads |
| Cache | Very low latency and origin relief | Invalidation logic and a new failure mode |
| CDN | Low latency worldwide, cheaper egress | Hard purges and privacy mistakes |

Skip a step when the one before it meets your latency and throughput targets. An extra copy is justified by measured reuse, not by appearing in a reference diagram.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Reads are high, so add Redis" | Name the slow read, try an index, then give the key and hit rate |
| "Replicas will scale the database" | They scale reads only, and they lag |
| "We invalidate on write, so it is consistent" | Describe the race and the expiry or version that bounds it |
| "The hit rate is high, so we are safe" | Say what happens to the database when the cache is empty |
| "Put the API behind a CDN" | Only shared responses, with a cache key that cannot leak |

## 60-second recall

- **Ladder:** index, precompute, replicate, cache, CDN, then shard.
- **One authority:** every other copy is derived and can be rebuilt.
- **Replicas:** read capacity, not write capacity. Plan for read-your-writes.
- **Cache:** commit first, then delete. Keep a jittered expiry as backstop.
- **Failures:** stampede, hot key, stale write-back, empty cache.
- **Sizing:** memory follows distinct keys, load follows miss rate.
- **Line to remember:** ask how stale each field may be.

:::depth Senior | Leases against stale fills | A token handed out on a miss stops a slow reader from overwriting fresher state.
When a read misses, the cache returns a short lease token along with the miss. The reader loads from the database and sends the token with its `set`. A write that deletes the key also voids outstanding tokens, so a fill that started before the write is rejected.

The same token solves part of the stampede. While one lease is outstanding, other missing readers are told to wait a few milliseconds and retry rather than all going to the database.

Plain Redis does not do this for you. You can build it with a short script: on a miss, `SET lease:{key} token NX PX 2000`, where the braces keep both keys in one cluster slot. On fill, write the value only if the lease still holds your token. On update, delete both the value and the lease.

The cost is one extra key and a round trip on misses. It is worth it for keys that are both hot and frequently written. For ordinary keys, a short expiry is simpler and good enough.

A lease here is only about cache freshness. It is not an ownership lock, and nothing important should depend on it being exclusive.
:::

:::depth Senior | Read-your-writes across a fleet | Sticky windows are easy, log positions are exact.
The easy rule is "after a write, read the primary for five seconds". It needs a timestamp in the session or a signed cookie, and it fails only when lag exceeds the window, which is exactly when the system is unhealthy.

The exact rule carries a log position. The write returns the commit position, the client sends it with later reads, and the router picks a replica whose replayed position is at least that high. If none qualifies, it waits briefly or falls back to the primary.

Neither rule helps a second user. If Asha changes a document's permissions, Ben's reads carry no position from her write. For access control, read the authority or publish a version that every reader must have reached.

Also plan the fallback load. If all replicas lag and every read moves to the primary, the primary can fail. Put a limit on fallback reads and degrade the less important screens first.
:::

:::depth Staff | Planning for an empty cache | The hit rate you rely on is also your largest hidden dependency.
At 99% hits, the database is sized by habit for 1% of traffic. A cache flush, a bad deploy that changes the key format or a lost shard can multiply database load by a hundred in seconds. The database slows, fills time out, nothing gets cached and the system cannot recover on its own.

Design the recovery path. Limit concurrent fills per app server and in total. Reject or degrade excess requests quickly so admitted ones finish and populate the cache. Coalesce identical fills. Keep stale copies that can be served while the origin is unhealthy.

For planned changes, warm before switching. Write both old and new key formats for one expiry period, or replay the most popular keys into a new cluster before moving traffic.

Then test it. Ask what request rate the database survives with no cache at all. If the answer is far below peak, say so, and name the load shedding that covers the gap.
:::
