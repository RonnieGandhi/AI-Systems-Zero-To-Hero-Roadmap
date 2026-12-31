A URL shortener is one table with two columns, which is why interviewers love it. Nothing hides the basics: how you hand out unique codes, how you serve a redirect fast, and whether a deleted link really stops working.

> **The answer in 30 seconds.** Give each link a 7-character code from a key service that hands out batches. Let the database's conditional insert be the final judge of uniqueness. Serve redirects from cache, fall back to a key-value database, and send click events through a queue so analytics never slow a redirect.

The interesting questions start right after you say that.

## Functional requirements

1. Create a short link, with an optional custom alias and expiry.
2. Redirect a short link to its long URL.
3. Delete a link so that it stops redirecting.
4. Report clicks by day, country, referrer and device.

**Out of scope:** preview pages, billing and the design of the login system.

**Ask before designing:** do you need every click counted, should the same long URL return the same code, and how quickly must a deleted link stop working?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Redirect latency | Under 10 ms at p99, measured at the service | A cache in front of every lookup |
| Availability | 99.99% for redirects, 99.95% for creation | Redirects never depend on analytics or the key service |
| Uniqueness | One destination per code, always | The database decides, not the cache |
| Durability | A link you returned survives the loss of a node | Three replicas and a majority write |
| Deletion | A deleted link stops within seconds | Invalidation across every cache layer |
| Analytics lag | Under 5 minutes | An asynchronous pipeline |

## Capacity estimates

Take 100 million new links a month, 100 redirects for every creation and 500 bytes per record.

| Estimate | Working | So what |
|---|---|---|
| Writes | 100M a month = about 40 per second | A slightly slow, very safe write is affordable |
| Reads | 100 × 38.6 = about 3,900 per second, 19,000 at a 5x peak | The performance story is the cache |
| Storage | 1.2 billion a year × 500 bytes = 600 GB, 3 TB in five years | Modest, even with three replicas |
| Code space | 6 billion links out of 3.5 trillion 7-character Base62 codes | Under 0.2% used |
| Hot cache | Assume 20 million active links × 500 bytes = 10 GB | The working set fits in memory on a few nodes |
| Click events | 3,900 a second × 200 bytes = 0.8 MB a second, about 67 GB a day | Keep raw events for days, keep rollups for years |

The sentence to say aloud: **writes are tiny and reads dominate**. The method is in [back-of-the-envelope estimation](/system-design/core-concepts/01-back-of-the-envelope-estimation).

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Link | Code, long URL, owner, expiry, deleted time | `code`. The database row is the truth |
| User index | A user's links, newest first | `(user_id, created_at)` |
| Idempotency record | The code reserved for one create request | `(owner_id, idempotency_key)` |
| Key counter | The next unused number | One row, in the key service's database |
| Cache entry | Target URL or a "gone" marker | `url:{code}` in Redis, never the truth |
| Click event | Event id, code, time, country, referrer, device | Code and time, in the analytics store |

The keys are the design, so write them down:

```
links          PRIMARY KEY (code)
               long_url, owner_id, request_id, created_at, expires_at, deleted_at
links_by_user  PRIMARY KEY ((owner_id), created_at, code)   newest first
create_keys    PRIMARY KEY ((owner_id, idempotency_key))    -> code, expires in a day
key_counter    single row: next_value

click_rollup   (code, minute, country, referrer, device) -> clicks
```

Two rules follow. A deleted row is never removed, only marked, so nobody can claim a dead alias and inherit its traffic. And `links_by_user` is a copy for listing, so write `links` first and repair the copy from the database's change stream if the second write fails.

## API design

```
POST   /api/v1/urls                  Idempotency-Key header
       {long_url, custom_alias?, expires_at?}     201 {code, short_url}
GET    /{code}                       302 Location: long_url
DELETE /api/v1/urls/{code}           204
GET    /api/v1/urls/{code}/stats?from=&to=&group_by=country
```

A taken alias returns `409 Conflict`. An unknown, expired or deleted code returns 404 and never redirects. Two rules are specific here:

- **A retried create returns the same link.** Without the idempotency key, one lost reply leaves two codes and two sets of click counts.
- **Only the owner may delete or read statistics.** A short code is public by design, so knowing it proves nothing.

## High-level design

### Where does the short code come from?

Every other part of the design follows from this.

| | Hash the long URL | Encode a counter | Key service with batches |
|---|---|---|---|
| Collisions | Possible, check and retry | None | None between generated keys |
| Codes are guessable | No, if salted | Yes, the next one is obvious | No, keys are pre-shuffled |
| Same URL twice | Same code, naturally | Two codes | Two codes |
| Extra moving part | None | A shared counter | A small key service |

**My advice:** use a key service. It produces random-looking codes, and each write server grabs a block of a few thousand. Creating a link then needs no per-request coordination. If a server crashes, you lose the unused keys in its block, and with 3.5 trillion available you do not care.

Pick a counter when this is an internal tool and guessable links are harmless. Do not pick a truncated hash just for deduplication, because "same URL, same code" breaks as soon as two users want separate expiry dates or separate click counts.

The second choice is the store. Every hot access is a lookup by key, so a partitioned store such as Cassandra or DynamoDB fits. A single PostgreSQL with replicas would also carry these numbers, and saying so is a plus. Move off it when storage or failover time, not request rate, becomes the problem.

### Draw this

```board
group green Write path: keys write db
group blue Read path: redirect cache
group purple Click analytics: kafka flink olap

keys [0,0] white: Key service | pre-shuffled codes | hands out blocks
write [1,0] blue: Write service | takes a code from | its own block
db [2,0] yellow: URL database | the truth | insert only if absent
client [0,1] white: Clients | browser or app
redirect [1,1] blue: Redirect service | small in-process cache | checks expiry
cache [2,1] yellow: Redis | url:{code} | target or "gone"
kafka [1,2] purple: Kafka | click events
flink [2,2] blue: Flink | counts in windows
olap [3,2] yellow: ClickHouse | dashboard queries

keys -> write
client -> write: create
write -> db
client -> redirect: GET
redirect -> cache
redirect -> db: miss
redirect ..> kafka: click event
kafka ..> flink
flink ..> olap
```

Build it in this order:

1. **One service, one database:** store `code → long_url` and redirect.
2. **Reads dominate:** add a cache in front of the lookup.
3. **Collision checks hurt:** move code generation to a key service.
4. **Product wants click counts:** emit events and aggregate them off to the side.

### One link, end to end

1. The client posts a long URL with an idempotency key. The gateway authenticates the caller and applies a [creation rate limit](/system-design/problems/02-api-rate-limiter).
2. The write service validates the URL: an `http` or `https` scheme, a sane length, not on the blocklist and not pointing back at the shortener itself.
3. It takes the next code from its in-memory block, or uses the custom alias.
4. It inserts the row only if the code is absent. This insert is the commit point.
5. It writes the cache entry and returns 201.
6. A visitor opens the short link. The redirect server checks its own memory, then Redis, then the database.
7. It checks `deleted_at` and `expires_at`, and answers 302.
8. It hands a click event to a background sender and does not wait.

## Deep dives

### How does the key service hand out codes without ever repeating one?

**The obvious approach** is to generate all the codes in advance and keep a table of unused ones. It does not survive the arithmetic. There are 3.5 trillion 7-character codes, and at 10 bytes each with no index that is already 35 TB.

**Instead**, store one number and shuffle it on the way out. The key service increments a counter to reserve a block:

```sql
UPDATE key_counter SET next_value = next_value + 1000
 WHERE id = 1
RETURNING next_value - 1000 AS block_start;
```

The write server then turns each number in the block into a code:

```
scramble(n):                  -- keyed, reversible shuffle of 0 .. 62^7 - 1
    x = feistel_42_bit(n, secret_key)
    while x >= 62^7:          -- land outside the range? shuffle again
        x = feistel_42_bit(x, secret_key)
    return x

code = base62(scramble(n)), padded to 7 characters
```

A Feistel network is a permutation, so two different numbers can never produce the same output. 42 bits gives 4.4 trillion values, just above 62⁷, so the retry loop runs about one extra time in every four calls. The codes look random, and you never check for a collision between generated keys.

**Where it breaks:** the counter is now precious. If its database fails over to a replica that lagged, it can reissue a block. Replicate that one row synchronously, and keep the conditional insert on the link table as the backstop. Block requests are rare, about one every 25 seconds across the fleet with blocks of 1,000, so synchronous replication costs nothing you will notice.

A short code is still not a secret. Anyone can try random codes, and about one guess in 600 will hit once you hold 6 billion links. Rate limit unknown-code lookups and never treat a link as access control.

### How do you stop two users taking the same alias?

Both send `custom_alias: "launch"` at the same moment. **Checking first and inserting second** loses this race, because both checks find nothing and the second insert silently overwrites the first.

Make the insert itself conditional: `INSERT ... IF NOT EXISTS` in Cassandra, a conditional put in DynamoDB, or a unique constraint in SQL. One request wins and the other gets the 409. In Cassandra this is a lightweight transaction that runs a consensus round between replicas, so it costs several round trips. At 40 writes a second that is fine.

**What fails next** is the reply. A conditional insert that times out may or may not have applied, so neither 201 nor 409 is safe to return yet. Put a `request_id` on the row and read it back:

```
result = insert_if_not_exists(code, url, owner, request_id)
if result is TIMEOUT:
    row = read(code, consistency = SERIAL)     -- settles the pending write
    if row is None:                   retry the same insert
    elif row.request_id == request_id:  return 201
    else:                             return 409
```

The idempotency record covers the client's own retry. Reserve `(owner, idempotency_key) → code` with its own conditional insert before writing the link. A retried request finds the reservation, reuses that code and completes whatever step was missing.

**The trap:** a custom alias can be seven characters long and land on a code your key service has not reached yet. So generated codes go through the same conditional insert. If it fails, take the next key. A Bloom filter can skip a pointless attempt, but it is never the authority.

Also avoid mixing conditional and plain writes on the same Cassandra row. They order themselves differently, and a plain update can be lost against a conditional one. Delete with a condition too: `UPDATE ... IF owner_id = ?`.

### How does a redirect stay fast when one link goes viral?

**The obvious approach** is Redis in front of the database. It works until one link receives most of the traffic. Every request for that key goes to the one Redis shard that owns it, so adding shards does not help.

Look in three places, cheapest first:

1. **A small in-process cache** on each redirect server, with a TTL of a few seconds.
2. **Redis**, filled on a miss (cache-aside), with a TTL of about a day plus random jitter.
3. **The database**, written and read at a local quorum, so that a link created a moment ago is found.

A viral link lives almost entirely in the first layer. With 20 redirect servers and a 5 second TTL, Redis sees about 4 requests a second for that key, however many visitors arrive.

The danger is the moment an entry expires and thousands of requests miss together. Let one request per server load it while the others wait, which is called singleflight. The database then sees at most one read per server, not one per visitor. Jitter stops many keys expiring in the same second.

The cache entry carries the expiry, because a cache hit must obey it too:

```
entry = local.get(code) or redis.get("url:" + code)
if entry is None:
    row = singleflight(code, () => db.read(code))
    entry = gone_marker if row is None, deleted or expired else (row.url, row.expires_at)
    ttl = 60 s if entry is gone, else min(1 day ± jitter, row.expires_at - now)
    redis.set("url:" + code, entry, EX = ttl, NX)
if entry is gone or entry.expires_at <= now:  return 404
return 302 entry.url
```

The short marker for unknown codes matters. Without it, a scanner trying random codes sends every guess to the database. The write path sets the real value after its insert, which replaces any marker that was there first.

**What breaks next:** Redis fails over or is flushed, and 19,000 reads a second head for the database. The in-process layer and singleflight absorb the hot keys. For the long tail, cap concurrent database reads per server and shed the excess with a 503, because a database that falls over takes every link with it.

> Read [Caching](/system-design/core-concepts/12-caching-patterns-and-invalidation), then [Hot state with an authority](/system-design/playbooks/hot-state-with-an-authority).

### How do you delete a link and mean it?

Deleting the cache key is not enough. A redirect server may have read the old row just before the delete, and can write it back into Redis just after.

```diagram
step  slow redirect server     delete request          Redis holds
 1    reads the row: live
 2                             marks the row deleted
 3                             writes "gone" marker    gone
 4    SET NX with old target                           gone (write refused)
```

1. Mark the row deleted in the database. This is the moment of truth.
2. **Overwrite** the Redis entry with a "gone" marker. Do not just remove it.
3. Fill the cache only if the key is absent (`SET NX`), so a slow reader cannot replace the marker.
4. Let the short in-process TTL run out, and purge the CDN if the link was cacheable.

Step 2 can fail after step 1 succeeded, and then the old target stays cached for up to a day. Do not rely on the request handler to finish the job. Run a small consumer on the database's change stream that rewrites the marker for every delete and retries until it succeeds.

**What fails next** is a Redis failover. Replication is asynchronous, so the promoted replica may never have received the marker and still holds the live target. After any failover, have the consumer replay the deletes from the last few minutes.

State the promise honestly: a deleted link stops within seconds, not at the same instant everywhere.

### Should it be a 301 or a 302, and where do the clicks go?

This is one HTTP status code with a product decision inside it.

- **301, permanent:** browsers and CDNs may remember the target. Repeat visits can skip your servers, so you save load and lose those clicks. You also cannot reliably take the link back.
- **302, temporary:** clients come back each time. You see every click and can delete or retarget a link.

**Default to 302.** The load it keeps is a peak of cache lookups that Redis handles easily. Offer 301 only for links whose owner gives up analytics and deletion speed, and send a `Cache-Control: max-age` with it so the memory has an end. More on edge caching in [CDN and edge delivery](/system-design/core-concepts/16-cdn-and-edge-delivery).

**For the clicks, the obvious approach** is `UPDATE links SET clicks = clicks + 1` on each redirect. It turns 3,900 reads a second into 3,900 writes, and a viral link hammers one row.

**Instead**, the redirect server puts an event on a bounded in-memory queue, and a background sender publishes it to [Kafka](/system-design/core-concepts/18-kafka-architecture-and-guarantees). When the queue is full you drop the event. Do not call the producer from the request thread, since a Kafka client can block while the cluster is unreachable or its buffer is full.

Spread events across partitions by event id, not by code, or one viral link fills one partition. Flink groups them into one-minute windows of code, country, referrer and device. It writes whole window totals to a ClickHouse ReplacingMergeTree ordered by that key. Queries use `FINAL`, so a replay after a crash replaces a number instead of adding to it. The statistics API queries the rollups and never touches the redirect path.

You are choosing to lose a few events when a server dies, and a retried publish can count a click twice. Both are fine for a dashboard. If clicks are billed, say that the design must change: a durable write before the redirect, and deduplication by event id.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Redis shard lost | Slower redirects for a while | Refill from the database through singleflight, with a cap on concurrent reads |
| One database node lost | Nothing | Quorum of the other two replicas, then repair the returning node |
| Database majority lost for a partition | Cached links work, others fail, creation fails | Serve from cache and restore quorum before accepting writes |
| Key service down | Nothing for minutes | Write servers spend their current block and the next one |
| Kafka or Flink down | Dashboards go stale | Redirects continue, and events beyond the buffer are lost |
| Delete marker not written | A deleted link still redirects | The change-stream consumer retries until the marker is in place |
| A link turns malicious | Visitors at risk | Tombstone it, write the marker, purge the CDN and review the owner's other links |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Key service with batches | No collisions, no coordination per create | A service to run, and a few lost keys |
| 302 by default | Every click counted, links can be taken back | Your servers carry every visit |
| Layered caching | Fast redirects, a protected database | Invalidation you must get right |
| Fire-and-forget click events | Analytics never slow a redirect | A few events lost or counted twice |
| Key-value database | Easy partitioning | Ad hoc queries |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Hash the URL and take seven characters" | Say what happens on a collision, or use pre-generated keys |
| "Check whether the alias exists, then insert" | One conditional insert, so the database picks the winner |
| "Use 301, it is faster" | 301 hides repeat clicks and makes deletion unreliable |
| "Delete from the database and the cache" | Explain the slow reader that puts the old value back |
| "Quorum writes and single-replica reads" | A new link can 404, so reads and writes must overlap |
| "We need massive scale for writes" | Writes are tiny, and the work is in reads |

**How deep to go:** with one to two years of experience, a clean read path, a sound way to make codes and a correct answer on 301 against 302 is strong. Senior candidates are expected to raise deletion races, hot links, unknown insert results and expiry without being asked.

## 60-second recall

- **Codes:** 7 Base62 characters, a counter shuffled by a keyed permutation, handed out in blocks.
- **Uniqueness:** conditional insert decides, for aliases and generated codes alike.
- **Unknown result:** read the row back and compare the request id.
- **Reads:** in-process cache, then Redis, then database, with singleflight.
- **Redirect:** 302 by default to keep clicks and control.
- **Delete:** mark in the database, cache a "gone" marker, fill with `SET NX`.
- **Numbers:** 40 writes and 3,900 reads a second, 3 TB in five years.

:::depth Senior | Do you even need a key service? | Random codes plus a conditional insert is simpler than it sounds.
Generate seven random characters and insert if absent. The chance that a new code collides equals the share of the space already used. With 6 billion codes out of 3.5 trillion, that is under 0.2% even at the end of year five. One retry handles it, and two collisions in a row happen about three times in a million creates.

That removes a service, its counter and its failure mode. You give up very little: each create needs a conditional write, which you already pay for alias safety.

A key service earns its place in two cases. The first is when conditional inserts are too slow for your write rate and you want plain writes. Then every generated code must be unique by construction, and custom aliases need their own namespace, such as a different length, or a plain write could overwrite one. The second is when codes must be screened offline for offensive words before anyone receives them.

In an interview, naming the simple option and then saying why you did or did not take it is worth more than the service itself.
:::

:::depth Senior | Same user, same URL | Deduplication needs its own table, not a clever hash.
If the product says one user shortening one URL twice gets one link, your tables keyed by code cannot answer "have I seen this before?".

Add a table keyed by `(owner_id, sha256(normalised_url))` that stores the code, written with a conditional insert. Two parallel requests then agree on one winner, and the loser reads the winner's code. Store the normalised URL in the row and compare it, so you never trust a hash match alone.

Normalise carefully. Lower-casing the scheme and host is safe, and so is dropping the default port. Reordering query parameters or removing a trailing slash can change what a server returns, so leave them alone. `HTTP://Example.com:80/A?b=2&a=1` becomes `http://example.com/A?b=2&a=1`, and nothing more.

Then decide the awkward cases. If the existing link has expired or been deleted, issue a new code and repoint the dedup row. If the second request asks for a different expiry, it is a different link, so include that in the key or skip deduplication.
:::

:::depth Senior | Expiry is a read check, not a cleanup job | A TTL that deletes rows late must never be what stops a redirect.
Compare `expires_at` with the clock on every read, including cache hits. That makes expiry correct the moment it passes, whatever the storage engine does later.

Physical removal is a separate concern. Cassandra and DynamoDB can expire rows for you, but both do it lazily, and both remove the row entirely. A removed row frees the code, so the next conditional insert for that alias succeeds and the new owner receives the old link's visitors. For a shortener that is a security hole.

So do not set a row TTL on the link table. Keep expired rows as small tombstones, drop the long URL if privacy requires it, and keep the code reserved. At 500 bytes a row the storage is cheap, and a stripped row is under 100 bytes.

Default expiry is a product choice. If links last forever unless the user says otherwise, say that storage grows without bound at about 600 GB a year, which is still comfortable.
:::

:::depth Senior | Running out of codes, or losing the key service | A block on each write server buys you time.
Write servers ask for the next block before the current one is empty. With 40 creates a second across four servers, each uses 10 codes a second, so a spare block of 1,000 covers over a minute and a spare block of 100,000 covers nearly three hours. Size the block for the outage you want to survive, and accept that a crash throws it away.

Waste is cheap. Even 1,000 crashes a year, each losing 200,000 codes, burns 200 million codes out of 3.5 trillion.

Capacity itself is not a near risk: 1.2 billion links a year would take almost 3,000 years to fill 62⁷. A far more likely failure is somebody creating links in a loop, which the rate limit handles.

Moving to eight characters is a planned change. Check column types, routing rules and clients first, and run both lengths side by side, since existing seven-character links never change.
:::

:::depth Staff | Surviving a region | Reads are easy to spread, alias uniqueness is not.
Replicate the mapping table to every region and serve redirects from the nearest one. Replication between regions is asynchronous, so a link created in Europe may briefly be unknown in Asia. On a miss, a redirect server should ask the link's home region before answering 404, and must not cache that miss for long. Encode the home region in the key block so the code itself says where to ask.

Custom aliases are the hard part. A conditional insert limited to one region lets two regions both accept "launch", and replication then keeps whichever wrote last. Either run the condition across regions and pay that latency on creation, or give the alias namespace one home region and accept that alias creation fails while it is down.

Generated codes are safe if each region draws from its own counter range.

Deletes need the same care. Each region has its own caches, so every region needs its own change-stream consumer writing markers locally.
:::

:::depth Staff | Abuse is the real operational load | A shortener is a gift to anyone sending phishing links.
Rate limit creation per account and per address. Check new destinations against a blocklist, and keep re-checking popular ones, since a safe page can turn malicious later. A destination that redirects again can hide the real target, so follow the chain when you scan and refuse links that point at your own domain.

Takedown uses the same tombstone path as deletion, but the response should be a warning page or 410, and the event should be audited. Because 302 keeps every visit on your servers, a takedown takes effect quickly. Links served as 301 may live on in browser caches, which is one more reason to keep 302 as the default.

One account can create millions of links. Keep a reverse index by owner and by destination domain, so that one report can disable a whole campaign instead of one code at a time.

If you fetch destinations to scan them, do it from an isolated network. A URL pointing at an internal address would otherwise let a stranger probe your own services.
:::
