The follow button is a single bit. The trouble is that half a million times a second a screen asks whether it is lit, and some accounts have a hundred million people behind them.

> **The answer in 30 seconds.** Make one row the truth: `(follower, followee)` in a relational database sharded by follower, committed together with the following count and an outbox record. Build the follower list and follower count from that stream. Answer "am I following them?" from a cached set for each viewer.

## Functional requirements

1. Follow and unfollow a user.
2. Block a user, which also removes existing follows.
3. List followers and following, newest first.
4. Answer "does A follow B?" and show both counts.
5. Tell the feed and notification systems about changes.

**Out of scope:** building the feed, friend-of-friend graphs and suggestions. This service only supplies them.

**Ask before designing:** how large is the biggest account, how much may counts and follower lists lag, and are there private accounts that need follow requests?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Status check latency | Under 2 ms at p99 | A cache answers, not the database |
| Follow latency | Under 100 ms at p99 | One transaction on one shard |
| Consistency | You see your own action at once, counts may lag seconds | One deciding row, derived copies |
| Correctness | A retry or replay never counts twice | A unique key, counts change only with rows |
| Scale | 1 billion users, 200 billion edges | Sharding |
| Availability | 99.99%, follows work while the queue is down | No second system in the request |

## Capacity estimates

| Estimate | Working | So what |
|---|---|---|
| Writes | 200M follows and unfollows a day = 2,300 a second, peaks near 50,000 | Sharded SQL can take it |
| Status checks | 500,000 a second | This is the path to design |
| Check cache | 500,000 ÷ 100,000 per Redis primary = 5 | Run about 10 for headroom |
| Storage | 200B edges × 24 bytes = 4.8 TB per direction | Nearly 10 TB before indexes and replicas, so shard |

Say this aloud: **checks outnumber average writes about 200 to 1**, so a check should not reach the database in the normal case.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Follow edge (truth) | Follower, followee, state, version, time | `(follower, followee)`, unique, on the follower's shard |
| Reverse edge (copy) | Followee, follower, time, version | `(followee, created_at, follower)` |
| User summary | Following count, follower count | User ID |
| Block | Who blocked whom | A row on each side's shard |
| Outbox record | A change waiting to be published | Shard, in commit order |
| Following set (cache) | IDs one viewer follows | `following:{me}` |

```
shard = hash(user_id) % 1024        logical shards, mapped to machines

Follower's shard (truth)
  follows   PK (follower_id, followee_id)     state, version, created_at
            INDEX (follower_id, created_at DESC, followee_id DESC) WHERE active
  blocks    PK (user_id, other_id, direction)
  summary   PK user_id                        following_count
  outbox    PK id                             op, follower, followee, version

Followee's shard (copy)
  followers PK (followee_id, follower_id)     state, version, created_at
            INDEX (followee_id, created_at DESC, follower_id DESC) WHERE active
  counts    PK user_id                        follower_count
```

## API design

```
PUT    /v1/me/following/{user_id}                201 new, 200 already
DELETE /v1/me/following/{user_id}                200
PUT    /v1/me/blocks/{user_id}
GET    /v1/users/{id}/followers?cursor=&limit=50
GET    /v1/users/{id}/following?cursor=&limit=50
POST   /v1/me/following:check   {user_ids}
```

`PUT` and `DELETE` describe the state you want, so an immediate retry lands in the same place. The batch check matters because one screen of a timeline shows twenty authors.

## High-level design

### Where does the truth live?

| | One row decides, copies follow | Write every copy at once (Cassandra) |
|---|---|---|
| "Was this follow new?" | The unique key answers | A blind upsert cannot tell |
| Counts | Move only on a real change | Drift on retries, repaired later |
| Follower list | A little behind | Written with the request |
| Choose it for | A product with counts and blocks | Write rates that strain sharded SQL |

**My advice:** one deciding row in sharded PostgreSQL or MySQL. A peak of 50,000 writes a second spread over a few dozen machines is ordinary work, and the transaction removes a whole class of count bugs. Choose wide-column tables if you already run them well or writes grow far past this. If the interviewer wants the storage layer alone at 500 billion edges, that is the [social graph store](/system-design/problems/51-social-graph-store).

### Draw this

```board
group green Request path: svc shard
group purple Copies: queue worker reverse

client [0,0] white: App | follow button | batch status checks
svc [1,0] white: Follow service | checks blocks | routes to shards
shard [2,0] green: Follower shard | edge + following count | + outbox, one transaction
cache [0,1] yellow: Following set | one set per viewer | deleted on change, TTL
queue [2,1] purple: Event queue | follow and unfollow | redelivers safely
feed [3,1] blue: Feed + notifications | read the same events
worker [2,2] blue: Followee consumer | adds reverse edge | then follower count
reverse [1,2] yellow: Followee shard | follower list by time | follower count

client -> svc
svc -> shard: write
svc -> cache
svc -> reverse: list followers
shard ..> queue: outbox relay
queue -> worker
queue ..> feed
worker -> reverse
```

Earn each box:

1. **One database:** a `follows` table with a unique key.
2. **Reads swamp it:** cache who each viewer follows.
3. **Too big:** shard by follower, so your own data sits on one shard.
4. **The reverse question:** a second table sharded by followee, built from an outbox.
5. **Everyone else who cares:** feed and notifications read the same events.

### One follow, end to end

1. Alice taps follow on Bob. The service routes to Alice's shard.
2. One transaction checks blocks, writes the edge, bumps Alice's following count and records an outbox event.
3. It commits, invalidates Alice's cached following set and replies 201.
4. Alice's next screen reloads the set and shows the button as followed.
5. A relay publishes the event, keyed by Bob's ID.
6. The consumer on Bob's shard inserts the reverse row and adds one to Bob's follower count, in one transaction.
7. The notification service tells Bob, and the feed service starts including his posts for Alice.

## Deep dives

### What happens on a follow?

**The obvious approach** checks whether the edge exists, inserts it, increments two counts, updates a cache and publishes an event. **It breaks** twice. Two taps from two devices both pass the check and count twice. And any crash between the database, Redis and the queue leaves them disagreeing. Even 0.01% of 200 million daily writes is 20,000 broken records a day.

**Instead**, one transaction on the follower's shard:

```
BEGIN;
SELECT 1 FROM summary WHERE user_id = :me FOR UPDATE;
SELECT 1 FROM blocks  WHERE user_id = :me AND other_id = :them;   -- found: 403

INSERT INTO follows (follower_id, followee_id, state, version, created_at)
VALUES (:me, :them, 'ACTIVE', 1, now())
ON CONFLICT (follower_id, followee_id) DO UPDATE
  SET state = 'ACTIVE', version = follows.version + 1, created_at = now()
  WHERE follows.state = 'REMOVED'
RETURNING version;

-- only when a row came back
UPDATE summary SET following_count = following_count + 1 WHERE user_id = :me;
INSERT INTO outbox (op, follower_id, followee_id, version) VALUES (...);
COMMIT;
```

The statement returns a row only if the edge was really created or revived. An active edge is left alone, so the second tap changes nothing and returns 200. Unfollow is the mirror image: mark the row `REMOVED` if it is active, then decrement.

No step depends on two systems succeeding together. The queue can be down for an hour and follows still work, with follower lists and notifications catching up afterwards.

**What fails next:** the reply is lost. A timeout on `PUT` means you do not know whether it happened. Send it again. The unique key makes the second attempt harmless.

> See [Dealing with Contention](/system-design/playbooks/safe-commands-and-exclusive-state) and [PostgreSQL](/system-design/technologies/postgresql-for-authoritative-state).

### How do you answer 500,000 checks a second?

**The obvious approach** caches `is_following:{a}:{b}` for each pair. **It breaks** because most pairs anyone asks about are "no". You either miss on every "no" or store a negative entry for an enormous number of possible pairs, and one screen needs twenty lookups.

**Instead**, cache **the viewer's following set**, loaded on first use. The average user follows about 200 accounts, so the set is small, and one `SMISMEMBER` call answers a whole screen. "No" costs nothing extra: the ID is simply not in the set.

- With numeric IDs, 100 million active viewers × 200 IDs × 8 bytes is 160 GB raw. That is a modest Redis cluster.
- Redis deletes empty sets, so add a marker member such as 0. Otherwise "follows nobody" looks like "not loaded yet".

**The invalidation race.** A loader reads the old list, a follow commits and deletes the set, then the loader writes the old list back. Close it with a generation number:

```
on write:  INCR gen:{me}, DEL following:{me}
on load:   g = GET gen:{me}
           read the list from the primary
           script: if GET gen:{me} == g then SADD ..., EXPIRE 3600
```

**What fails next:** the cache node dies and every check becomes a database read. Coalesce loads, so one query per viewer runs at a time, and limit how fast a cold node may hit the shards. A TTL also bounds any invalidation that was lost.

> More in [Caching](/system-design/core-concepts/12-caching-patterns-and-invalidation) and [Redis](/system-design/technologies/redis-as-derived-state).

### How does the followee's side stay right?

**The obvious approach** writes both shards in the request with two-phase commit. **It breaks** availability: a follow now fails whenever either shard is slow, and a popular followee's shard holds locks for everyone.

**Instead**, the outbox relay publishes events keyed by followee ID, so one consumer handles one account's followers in order. Delivery is at least once, so the consumer must be safe to repeat:

```
lock or create the followers row for (followee, follower)
if event.version <= row.version: skip          -- duplicate or old
if row was not ACTIVE and event is ACTIVE:  follower_count + 1
if row was ACTIVE and event is not ACTIVE:  follower_count - 1
save state and version
```

All of this is one transaction, so a count moves only together with its row. Removed edges stay as marked rows for a while, so a late "follow" has a newer version to lose against.

Listing uses the copy, with a keyset cursor:

```
SELECT follower_id, created_at FROM followers
 WHERE followee_id = :id AND state = 'ACTIVE'
   AND (created_at, follower_id) < (:cursor_time, :cursor_id)
 ORDER BY created_at DESC, follower_id DESC LIMIT 50;
```

An offset would skip or repeat people while new followers arrive.

**What fails next:** a bug or a manual fix makes counts drift. Reconcile counts against rows on a schedule. Find the cause before overwriting, or the bug stays hidden.

> The outbox: [Microservices Patterns](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox).

### How does a block beat a follow?

Bob blocks Alice while Alice is following him. Both must not win, and the two users live on different shards.

**The obvious approach** checks Bob's block table before writing Alice's edge. **It breaks** because the block can commit between the check and the insert.

**Instead**, make both operations meet on **Alice's** shard, behind the same row lock:

```diagram
         Alice's shard                            Bob's shard
follow   lock Alice, no block row, insert edge
block    lock Alice, add "blocked by Bob",  --->  add block row,
         remove edge Alice -> Bob                 remove edge Bob -> Alice
```

Whichever takes the lock first finishes before the other starts. Follow first: the block then removes the edge. Block first: the follow sees the row and returns 403.

The block is applied on the blocked person's shard first, then on the blocker's, with the second step driven from the first one's outbox so it cannot be lost. Both removals emit ordinary unfollow events, which clean up the reverse rows and counts.

Unblocking does not restore anything. It deletes the two block rows, and either person has to follow again. That keeps the rule simple and avoids bringing back a relationship one side ended on purpose.

A private account fits the same lock. A follow of a private account writes a `PENDING` edge instead of `ACTIVE`, counts and follower lists ignore it, and approval is one conditional update from `PENDING` to `ACTIVE`, delivered to Alice's shard where the edge lives. A block removes a pending request like any other edge.

**What fails next:** Bob's follower list still shows Alice for a few seconds. Filter Bob's own list views against his block list until the copy catches up.

### What happens when one account is enormous?

A celebrity strains three different things, and each needs its own fix and its own threshold.

| What strains | Why | Fix |
|---|---|---|
| Follower list | 100 million rows and constant inserts on one shard | Spread it over a few shards by `hash(follower_id)` |
| `follower_count` | 10,000 follows a second all lock one row | The consumer applies a batch and adds the total once |
| Publishing a post | 100 million feed writes, about 6.4 GB at 64 bytes each | Do not push it. Merge their posts when a follower reads |

For the counter, apply a second's worth of events to their reverse rows in one transaction, with the same version check, and net the rows that actually became or stopped being active. Add that number once. Ten thousand counter updates become one.

The third belongs to the [news feed](/system-design/problems/06-news-feed-system), not the graph. Measure to set each cut-off. One magic number called "celebrity" causes trouble.

**What fails next:** a spread list makes a newest-first page ask every one of those shards and merge. Keep the number small and cache the first page. Never cache a whole celebrity follower list.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Queue down | Follower counts and notifications lag | The outbox keeps events, the relay catches up |
| Relay sends twice | Nothing | Version check on the followee's shard |
| Redis node lost | Checks slow briefly | Reload sets on demand, with load coalescing |
| One shard's primary dies | Follows fail for users on that shard | Promote a synchronous replica and fence the old primary |
| Consumer far behind | A new follower is missing from the list | Scale by partition and alert on lag |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| One deciding row, sharded by follower | Exact "was it new?" and safe counts | Follower list and count lag |
| Outbox and consumers | Follows survive a queue outage | A relay to run and watch |
| Cache the viewer's set | "No" is free, one call per screen | The whole set is reloaded after a change |
| Spread a celebrity's followers | No single hot shard | Every page becomes a merge |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Run `COUNT(*)` on followers" | Keep a count and change it only when a row changes |
| "Write the database, Redis and Kafka in the request" | Commit one transaction with an outbox and derive the rest |
| "Cache `is_following` for each pair" | Cache the viewer's set, so "no" is free |
| "Check the block list, then insert" | Make block and follow take the same lock |
| "Writes are idempotent, so retries are safe" | Also say what a stale retry after an unfollow does |
| "Celebrities are a special case" | Name what breaks: the list, the counter or the feed |

**How deep to go:** with one to two years of experience, a clean schema, the check path and the celebrity problem are plenty. Senior candidates handle the block race and explain why a redelivered event cannot count twice.

## 60-second recall

- **Truth:** one edge row on the follower's shard, with a unique key.
- **Transaction:** edge, following count and outbox together.
- **Derived:** follower list, follower count, feed and notifications.
- **Checks:** a set per viewer, batch membership, a generation number and a TTL.
- **Blocks:** serialised with follows on the blocked user's shard.
- **Numbers:** 500,000 checks against 2,300 writes a second.
- **Celebrity:** spread the list, batch the counter, pull the posts.

:::depth Senior | The late retry that follows again | Safe to repeat is not the same as safe to delay.
Alice taps follow. The response is lost and her phone queues a retry. Meanwhile she unfollows from her laptop. The old `PUT` then arrives and follows Bob again.

An `Idempotency-Key` stops this. Store the key and its result in the same transaction as the edge, and answer a repeat from the stored result without applying it again. Keep keys for about a day, partitioned by date so old ones drop cheaply.

The other option is to send the edge version the client last read and reject a write based on old state with 409. The app then refreshes the button and asks the user again.

For a follow button the window is small and the damage mild. For a paid subscription it is not. See [idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

Walk through it once with a key. The first `PUT` stores key K with "followed, version 3". The unfollow makes version 4. When the delayed `PUT` with key K arrives, the service returns the stored result and the edge stays at version 4, removed. The app then reads the current state and shows the button unlit.
:::

:::depth Senior | The wide-column design, done honestly | Three tables, one batch, and what the batch does not promise.
Write `following`, `followers` and `is_following` in a Cassandra logged batch. The first two are ordered by time for listing, so the third gives a one-row check without knowing when the follow happened.

A logged batch means all three apply eventually. It does not isolate them, and it cannot say whether the edge already existed. For careful counts you need a lightweight transaction on `is_following`, which costs extra round trips and cannot cover the other two tables, or you accept drift and reconcile often.

Its strengths are real: writes scale by adding nodes, the follower list is written by the request itself, and no relay stands between the two directions. Pick it when counts may be approximate and write volume is the hard part.

At the peak of 50,000 follows a second this is 150,000 row writes before replication, plus the batch log. That is routine for a Cassandra cluster, so throughput is not where it hurts. The pain is every question that starts with "did this change anything?", which the counts, the notifications and the block rule all ask.
:::

:::depth Senior | Publishing the outbox in order | A sequence number is not commit order.
The relay reads unsent rows and publishes them. Two transactions can take IDs 10 and 11 and commit as 11 then 10, so a relay that remembers "last ID sent" can skip row 10 forever.

Two safe choices. Read the database's write-ahead log with a change capture tool, which delivers in commit order. Or poll for rows not yet marked sent and mark them after the queue acknowledges, which never skips and may repeat.

Order between different pairs does not matter here. For one pair, the edge row lock already makes versions increase in commit order, and the consumer rejects anything older.

If one database host produces 2,000 events a second, ten minutes of backlog is 1.2 million rows. Alert on the age of the oldest unsent row, and make sure the relay can drain several times faster than the normal rate.
:::

:::depth Staff | Follow bots | A rate limit stops only the careless ones.
A cap such as 100 follows an hour per account protects the write path and returns 429. A bot farm uses thousands of accounts that each stay under it.

Score follows afterwards from the event stream: account age, bursts of new accounts aimed at one profile, shared devices or addresses, and rapid follow and unfollow churn. Remove bad edges through the normal unfollow path, so counts and follower lists correct themselves.

Keep suspicious follows out of public counts and suggestions until they are scored. That is kinder to real users than blocking them at the door.

Measure the damage too. A profile that gains 50,000 followers in an hour from accounts created that week should not send 50,000 notifications. Batch them into one, and hold it until the accounts have been scored.
:::

:::depth Staff | Two regions | Give each follow one writer, and let reads be local.
Give every user a home region that owns their shard. Their follows commit there, and the followee's region applies the reverse row from the replicated stream.

A travelling user writes across an ocean. That costs a round trip and keeps a single order. Other reads can use local caches and replicas that lag a little, but the acting user's own view should come from home for a few seconds after a write.

A block is the one operation where lag hurts, so apply it at the blocked user's home before replying. Accepting writes in both regions means a follow and an unfollow can cross, and you must pick a winner. Few follow products need that.

State the recovery point as well. If a home region is lost, follows committed in the last moments may not have replicated. Fence the old region before promoting the standby, or both may accept writes for the same user.
:::
