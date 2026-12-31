Scaling is a loop: find the resource that is running out, fix that one, and check what runs out next. A user count alone does not tell you which it is.

> **The answer in 30 seconds.** Start with one application and one database. Make the application stateless and run several behind a load balancer, fix queries, add a cache and read replicas for reads, send large files to object storage and a CDN, push slow work to queues, and shard the database only when one primary cannot take the writes or the data. Each step must be justified by a measured limit, and each adds a new way to fail.

## Why it matters

A link shortener and a chat app can both have a million users and have opposite problems. One is nearly all reads of tiny records. The other holds a million open connections and writes constantly.

So the interview question "how would you scale this to a million users?" is not asking you to draw every box. It asks whether you know **what forces each box**. Use [estimation](/system-design/core-concepts/01-back-of-the-envelope-estimation) to get peak rate, work in flight, bytes moved and bytes stored. Use production metrics to see which resource is exhausted first.

Run the numbers for a typical product. A million daily users making 50 requests each is 50 million a day, about 580 a second, perhaps 2,900 at peak. If 10% are writes, that is about 290 writes a second. A single well-run relational primary handles this. Reaching for shards here makes the system worse.

## How it works

### Evidence, change, new cost

| What you measure | What you change | What you now have to handle |
|---|---|---|
| App CPU or worker pool is full, and state is already external | More stateless instances behind a load balancer | Connection counts, rollout coordination, load on shared services |
| The same indexed reads repeat and fit in memory | A cache, with limits on concurrent misses | Stale data, invalidation, eviction, cold starts |
| Reads are still heavy after query work | Read replicas for queries that accept lag | Replication lag |
| Large payloads or long jobs dominate latency | Object storage, CDN, queues and workers | Progress, retries, backlogs, half-finished work |
| Primary writes, locks, storage or recovery time exceed budget | Partition along a known access path | Routing, hot keys, cross-shard work, rebalancing |

These are not stages tied to user counts. A better index, a bigger machine or removing an N+1 query (one query per item in a list) may be the cheapest next step at any size. Add machines when you cannot make the work cheaper.

### Where you usually end up

```board
title: A common shape at a million users
users [0,0] white: Users
cdn [1,0] blue: CDN | static files and media
lb [2,0] white: Load balancer | layer 7
app [3,0] white: App instances | stateless | sessions held outside
cache [3,1] yellow: Cache | sessions and hot rows
primary [1,1] green: Primary database | all writes
replica [1,2] yellow: Read replicas | may lag
queue [3,2] purple: Queue and workers | slow jobs

users -> cdn
cdn -> lb: API
lb -> app
app -> cache: read
app -> primary: write
primary ..> replica
app ..> queue
```

### 1. Make application servers replaceable

First put the database on its own machine, so CPU, memory, disk and failures can be managed separately. Then remove anything a single app server remembers between requests: session files on local disk, an in-memory list of who is online, job records that exist only in a process.

After that, any healthy instance can serve the next request, and deploys, autoscaling and crashes change capacity rather than logging people out.

| Session style | Gain | Cost |
|---|---|---|
| Server-side session in a shared store | Easy to revoke and rotate | A lookup on each request, and you must decide what happens if the store is down |
| Signed token | No lookup | Hard to revoke early, key rotation, size, stale permissions |

Some things are stateful on purpose. **WebSocket connections** belong in their own gateway tier, with a registry of who is where and a history the client can resume from. The [chat design](/system-design/problems/07-real-time-chat) keeps business logic stateless while gateways hold the sockets. Say that, rather than "the system is stateless".

A cache inside a process is fine as long as losing it loses nothing. It must never hold the only copy of a write or a job acknowledgement.

### 2. Make reads cheap

Look at the query before adding hardware. A filter with no index, a `SELECT *` on wide rows, or 50 queries to render one feed will defeat any number of replicas. [Indexing](/system-design/core-concepts/10-indexing-and-query-optimization) makes every later step cheaper.

Then ask whether reads repeat. Sessions and link lookups hit the same items again and again, so a [cache](/system-design/core-concepts/12-caching-patterns-and-invalidation) pays off. A report scanning a large table does not. Plan for the cache being cold or lost, or the database gets the full load at once.

**Read replicas** serve queries that can tolerate slightly old data. They add no write capacity, because every replica replays every write. The classic bug: a user saves their profile, the next page reads a lagging replica, and the change seems to have vanished. Route that user's reads to the primary for a short while, or pass the write position and only use a replica that has reached it.

Serve static files and public media from a [CDN](/system-design/core-concepts/16-cdn-and-edge-delivery). It removes origin load and distance. Private or fast-changing responses need a deliberate cache key and expiry.

### 3. Protect the primary

App servers scale by adding processes. The primary does the work that cannot be spread: checking constraints, ordering locks, writing the log, replicating, checkpointing and answering reads that need the latest data. Adding app servers can speed its collapse, because they open more connections and send more concurrent work.

Size any tier like this, then verify with a load test:

```
instances = peak demand / (measured capacity per instance x target utilisation)
2,900 rps / (500 x 0.6) ≈ 10 instances
```

Plan for loss. Ten instances at 70% that lose two leave eight at `10 x 70 / 8 = 87.5%`, which is close to the edge.

Before sharding, reduce the primary's work:

- Fix slow queries.
- Pool connections and cap them.
- Batch small writes.
- Move reports to a replica or a warehouse.
- Make retries idempotent, so a timeout does not write twice.

### 4. Move big and slow work out of the request

Do not push large files through your API. In a [video platform](/system-design/problems/15-video-streaming-platform) the API checks the user and returns an upload URL, the client sends bytes straight to object storage, workers transcode, and a CDN plays it back.

Slow work goes to a [queue](/system-design/core-concepts/17-message-queues-fundamentals). It needs rules a web request does not:

- Save the job before telling the client it was accepted.
- Give it a status the user can see.
- Use a lease that expires, so a dead worker does not strand it.
- Make completion idempotent, because it can run twice.
- Watch the **age of the oldest job**, which is closer to what users feel than queue length.

This moves latency rather than removing it. The user gets a fast "accepted" and then waits, as in a [transcoding pipeline](/system-design/problems/60-video-transcoding-pipeline).

A queue absorbs bursts. It cannot fix a shortfall:

```
backlog growth = (arrival rate - processing rate) x time
```

If arrivals stay above capacity, add workers or reject work. A bigger queue only delays the failure and lengthens recovery.

## Choosing and trade-offs

### When to shard

Shard when one primary cannot meet a requirement after the cheaper fixes: sustained write load, data size, lock contention, memory, backup time or recovery time. Choose a key that keeps the hottest transaction and query inside one shard.

`account_id` suits one account's history. It does nothing for a transfer between two accounts. In a [banking ledger](/system-design/problems/78-banking-ledger-system) on one PostgreSQL, a transfer posts both entries and updates both balances in one transaction. Split the accounts across shards and it becomes two local postings through a holding (suspense) account, with retries and reconciliation.

[Sharding](/system-design/core-concepts/09-sharding-and-partitioning) also creates hot shards. One large merchant can saturate a shard while row counts look even, so measure requests per shard, not rows. Keep data movement during rebalancing within spare capacity. Prefer a managed or natively partitioned database if it meets your guarantees, because homemade shard routing, cross-shard joins and unique constraints are a real engineering product.

### When to split services

More users do not require microservices. Split when a part needs its own scaling, failure isolation, owner, release schedule or data model. Media workers, notification delivery and ledger posting have clear reasons.

```board
title: Split where the needs differ
client [0,1] white: Clients
gw [1,1] white: API gateway | TLS, auth, rate limits
feed [2,0] blue: Feed service | read heavy
user [2,1] blue: User service | plain CRUD
chat [2,2] blue: Chat service | open sockets
feeddb [3,0] yellow: Feed cache and shards
userdb [3,1] yellow: User database
chatlog [3,2] purple: Message log and store

client -> gw
gw -> feed
gw -> user
gw -> chat
feed -> feeddb
user -> userdb
chat -> chatlog
```

Every new boundary turns a function call into a network call with timeouts, partial failure, schema versions and retry rules. A transaction across two services becomes a saga. A join becomes several calls and some assembly. Pay that only when the split solves a real limit.

## Failure modes

| Failure | What happens | Guard |
|---|---|---|
| Cache restarts empty | Every read hits the database | Warm it, limit concurrent refills, shed extra load |
| App tier scales out | Database runs out of connections | A connection pooler and a cap per instance |
| Replica lags | Users see their own writes disappear | Read-your-writes routing and lag alerts |
| Workers fall behind | Jobs finish hours late | Alert on oldest-job age, scale workers, limit intake |
| Flash crowd | Autoscaling arrives minutes late | Headroom, rate limits, a degraded mode |
| One tier gets faster | It floods the next one | Re-measure after every change |

After each change, check three things: the bottleneck really moved, the old tier has not become a new unlimited dependency, and overload degrades in a controlled way.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "A million users, so shard and use microservices" | "Peak is about 300 writes a second, so one primary with replicas is enough" |
| "Add replicas to handle more writes" | "Replicas add read capacity only, and writes need batching or sharding" |
| "Add a queue and the database is protected" | "The queue smooths bursts, and average capacity must still exceed arrivals" |
| "Make everything stateless" | "Requests are stateless, sockets and data are not, and here is where they live" |
| "Autoscaling handles spikes" | "It lags, so I keep headroom and shed load" |

A good answer can end early. Stateless APIs, a protected primary with replicas, object storage and a CDN for bytes, workers for slow jobs and perhaps one partitioned store is a complete design for many products.

## 60-second recall

- **Loop:** measure, fix the limit, check what moved.
- **Order of thinking:** cheaper work first, then more machines.
- **App tier:** stateless, sessions outside, sockets in their own gateways.
- **Reads:** indexes, cache, replicas, CDN.
- **Writes:** batch, cap connections, queue bursts, shard last.
- **Bytes and slow jobs:** object storage, workers, visible status.
- **Services:** split for a reason, not for a user count.

:::depth Senior | Connection limits break before CPU does | Twenty app servers can starve a database that is nearly idle.
Each app instance keeps a pool of database connections. With 4 instances and 50 connections each, the database sees 200. Autoscale to 40 instances and it sees 2,000. In PostgreSQL every connection is a separate process with its own memory, so thousands of them cost memory and scheduling overhead even when idle, and the server may simply refuse new ones.

The number that does useful work at once is small, often a few times the number of CPU cores for short queries. Beyond that, extra concurrency adds contention and latency rises for everyone.

Put a **connection pooler** (PgBouncer is the usual one) between the apps and the database. In transaction mode a server connection is borrowed only for the length of a transaction, so thousands of client connections share a few hundred. The catch: features tied to a session, such as session settings or session-level advisory locks, no longer behave as expected.

Then set the app pool small and the wait for a connection short. A request that fails fast is better than a queue of requests whose users have already left.
:::

:::depth Senior | The cache that becomes a hard dependency | At a 95% hit rate, losing the cache multiplies database load by twenty.
Before the cache, the database handled all reads. Months later the cache absorbs 95% of them, traffic has grown, and nobody has tested the database alone since.

At 10,000 reads a second the database sees 500. If the cache cluster restarts, it sees 10,000. It was never sized for that, so queries time out, the cache cannot refill, and the outage sustains itself.

Guard it in layers. Let only one request per key refill at a time while others wait briefly or get a stale value. Cap total refill concurrency, and reject the excess quickly. Warm the most popular keys before shifting traffic to a new cache. Run the cache with replicas so one node failing does not empty a large share. Add random jitter to expiry times so thousands of keys do not expire together.

Then state the honest answer: "If the cache is gone, we serve a fraction of requests and shed the rest, and we recover without a human." That is much stronger than "the cache is highly available".
:::

:::depth Staff | Choosing the shard key before you need it | The key is cheap to plan and very expensive to change.
You may not shard for years, but the schema you write today decides whether you can. A multi-tenant product that puts `tenant_id` on every table, and includes it in primary keys and queries, can later move tenants to separate shards with little change. One that relies on global joins and global auto-increment IDs cannot.

Test a candidate key with three questions. Does the most frequent transaction stay on one shard? Does the most frequent query? Can the largest single value of the key fit on one shard, with room to grow? If one tenant is 30% of traffic, `tenant_id` alone fails the third test, and you need a composite key or a dedicated shard for that tenant.

Then list what becomes harder: unique email across shards, reports over everyone, moving money or ownership between keys. Each needs a mechanism, such as a small global lookup table, a warehouse fed by change events, or a saga.

Using many logical shards mapped onto few physical machines lets you rebalance later by moving whole logical shards, without rehashing every row.
:::
