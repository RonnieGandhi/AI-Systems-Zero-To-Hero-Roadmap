Estimation is how you find out which part of a design will break first. It is a few minutes of rounded arithmetic, and its only job is to change or confirm a decision.

> **The answer in 30 seconds.** Start from what users do, not from how many users exist. Work out peak requests per second, work in flight, hot data size, bytes on each network path and stored bytes, for reads and writes separately. Then say what each number rules in or out. If a number would not change the design, skip it.

## Why it matters

"One million users" tells you almost nothing. A million registered accounts, a million daily readers and a million open sockets need three different systems.

A good estimate does one of two things. It removes a design ("one database can take 40 writes a second, so no sharding"), or it exposes the first bottleneck ("5 Tbps of video cannot come from one region"). Arithmetic that does neither is decoration, and interviewers notice.

The useful outputs look like this:

- "About 19,000 redirects a second at peak, mostly repeats of popular links."
- "About 1,000 requests in flight inside the application at any moment."
- "About 5 Tbps of media leaving the edge."

Each one points at a component. Only after you have it should a cache, more servers or shards appear on the board.

## How it works

### The five numbers

| Number | How you get it | What it decides |
|---|---|---|
| Request rate | Daily operations / 86,400, then times a peak factor | CPU, connection pools, queue intake, database operations |
| Work in flight | Arrival rate x average time each item stays | Sockets, worker slots, memory, timeouts |
| Hot data size | Distinct hot items x bytes per cached item | Cache memory, and whether a cache helps at all |
| Network flow | Requests per second x response bytes x 8 | Network cards, egress budget, CDN, compression |
| Stored bytes | Records x record size x retention x copies | Disk, backups, recovery time |

Compute only the ones your problem needs. A chat system lives on connections and writes. A video site lives on egress. A ledger lives on writes and retention.

### Shortcuts for the arithmetic

- A day is 86,400 seconds. Round it to 100,000 for a first pass, then remember you are about 14% low.
- 1 million operations a day is about 11.6 a second.
- 1 billion a day is about 11,600 a second.
- Network speed is in bits and payloads are in bytes. 1 GB/s is 8 Gbps before protocol overhead.
- 1,000 records of 1 KB is 1 MB. A million is 1 GB. A billion is 1 TB.

Latency has its own anchors. Treat them as orders of magnitude, not facts about your system.

| Operation | Rough time |
|---|---|
| Memory read | about 100 ns |
| SSD random read | about 100 µs |
| Network round trip inside a data centre | under 1 ms to a few ms |
| Spinning disk seek | about 10 ms |
| Round trip between regions | tens of ms to well over 100 ms |

A request that makes six calls to another region, one after another, has spent most of a second before doing any work.

There is **no universal requests-per-second figure for an application server**. It depends on payload size, language, and what each request waits for. Say "I would benchmark this, and for now I will take 2,000 per instance".

### From users to load

```board
title: From user actions to decisions
actions [0,0] white: User actions | daily users x actions | reads and writes apart
avg [1,0] blue: Average rate | per day / 86,400
peak [2,0] green: Peak rate | average x 3 to 10
fleet [3,0] white: Server pool | peak / safe capacity
stored [0,1] yellow: Stored bytes | writes x size x time x copies
cache [1,1] yellow: Cache memory | hot keys x entry size
net [2,1] purple: Network flow | peak x bytes x 8

actions -> avg
avg -> peak
peak -> fleet
actions ..> stored
peak -> net
avg ..> cache
```

Take 100 million daily users who each read 30 items of 2 KB a day.

```
reads/day   = 100M x 30           = 3 billion
average     = 3B / 86,400         ≈ 35,000 reads/s
peak (x3)                         ≈ 105,000 reads/s
egress      = 105,000 x 2 KB      ≈ 210 MB/s ≈ 1.7 Gbps
```

The peak factor is an assumption, so say it out loud. Somewhere between 3 and 10 is common. A ticket sale or a live match can be far higher.

### Work in flight and Little's law

Daily volume says how often work arrives. Concurrency says how much unfinished work you must hold. For a stable system they are linked:

```
L = λ x W
in flight = arrivals per second x seconds each one stays
```

At 20,000 requests a second and 50 ms each, the application holds `20,000 x 0.05 = 1,000` requests. That sizes worker pools and database connections. It does **not** mean you need 1,000 servers.

The same split applies to streaming. Registered viewers do not set bandwidth. Concurrent viewers and bitrate do.

For a queue, work out whether it drains. If 10,000 jobs arrive each second and workers finish 8,000, the backlog grows by 2,000 a second, which is **7.2 million jobs an hour**. No queue size fixes that.

### Worked example: a URL shortener

Take the assumptions from the [URL shortener](/system-design/problems/01-url-shortener): 100 million new links a month, 100 reads for every write, 500 bytes per mapping, 30 days a month.

```
writes/s     = 100M / (30 x 86,400)   ≈ 38
reads/s      = 38 x 100               ≈ 3,800
peak (x5)    = 3,800 x 5              ≈ 19,000
storage/year = 100M x 12 x 500 B      = 600 GB
5 years                               ≈ 3 TB raw
```

The conclusion is clear. This is a read-heavy lookup, not a write pipeline. 38 writes a second does not justify a write cluster. The interesting problem is 19,000 reads a second, and how unevenly they fall across links.

The 3 TB is raw data. Indexes, replicas, backups and overhead come on top. Add them as separate lines, because they serve different purposes. Multiplying only the last number by three hides that a database replica and a cache replica are different things with different costs.

### Cache: size the hot set, not the dataset

Total storage says little about cache memory. You need the number of **distinct** items asked for while they would still be cached. A link read a million times needs one entry.

```
cache memory = distinct hot keys x (key + value + overhead)
```

If 10 million mappings are hot, the values alone are `10M x 500 B = 5 GB`. That is a floor. Keys, expiry metadata, memory fragmentation, replicas and headroom come on top, so do not promise that a 5 GB node is enough.

Then estimate the misses, because they are what reaches the database:

```
database reads = request rate x (1 - hit rate)
19,000 x (1 - 0.95) =   950/s
19,000 x (1 - 0.80) = 3,800/s
```

A hit rate that slides from 95% to 80% quadruples database load while the cache still looks healthy. The familiar "20% of items get 80% of traffic" is a guess to measure, not a law. See [caching patterns](/system-design/core-concepts/12-caching-patterns-and-invalidation) for eviction and admission.

### Bandwidth: follow each path

One "bandwidth" number for the whole diagram is meaningless. Uploads, service-to-service traffic, replication, client downloads and cache misses are separate flows.

For a [video platform](/system-design/problems/15-video-streaming-platform) with 1 million concurrent viewers at 5 Mbps:

```
edge egress     = 1M x 5 Mbps   = 5 Tbps   = 625 GB/s
origin (5% miss) = 5 Tbps x 0.05 = 250 Gbps ≈ 31 GB/s
```

The first number forces a [CDN](/system-design/core-concepts/16-cdn-and-edge-delivery). The second sizes the origin, before any request coalescing or shield layer. A miss rate of 10% instead of 5% doubles it.

Fan-out multiplies small payloads. A 2 KB update sent to 100,000 sockets is **200 MB of egress for one event**, before framing and encryption. Batching ten updates into one message saves per-message work, not payload bytes.

## Choosing and trade-offs

End every estimate with a sentence that could be proven wrong. "Traffic is large, so add a cache" is not one. "19,000 peak lookups a second over a repeating hot set, so cache them and limit how many misses can reach storage at once" is.

| What the number says | What to do | Watch for |
|---|---|---|
| One dependency is over its measured budget | Fix the query, batch, or add capacity | Quoting a fixed per-server figure you never measured |
| Reads repeat a bounded set of items | Cache it | Scans of unique items evict useful entries |
| Bytes dominate near the user | CDN | Unique or private responses still hit the origin |
| Arrivals burst and work can wait | A bounded queue | Average capacity must exceed average arrivals |
| Writes, storage or recovery exceed one primary | [Partition](/system-design/core-concepts/09-sharding-and-partitioning) | Cross-shard transactions and hot keys |

Never size for 100% use:

```
instances = peak demand / (measured capacity per instance x target utilisation)
          = 105,000 / (5,000 x 0.6) = 35
```

Then lose a zone. If those 35 sit in three zones and one disappears, about 23 remain, each carrying about 4,500 requests a second, or 90% of what was measured. To stay near 60% after the failure you need about 18 per zone, 54 in total.

**How much rounding is fine?** Round hard enough to do it in your head, but never lose a factor of ten. A clear range built on stated assumptions beats a precise figure built on an invented hit rate. Write down the assumptions that matter: peak factor, payload size, hit rate and retention.

## Failure modes

Most bad estimates are unit mistakes or hidden waiting, not weak mental maths.

- **Bits and bytes mixed.** An error of exactly eight times.
- **Average treated as peak.** The system is sized for a quiet afternoon.
- **Latency held constant.** When a dependency slows from 50 ms to 2 s, work in flight grows forty times at the same request rate. Recalculate with the slow case and put a limit on every pool and queue.
- **Replicas counted as write capacity.** A primary with two replicas does three copies of the write work. It does not accept three times the writes.
- **Retries forgotten.** Two retries turn one failing request into three attempts, exactly when the system is weakest. Budget for it with deadlines, backoff with jitter, and [idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).
- **Skew hidden by averages.** An even 19,000 a second can still land on one celebrity link, one time bucket or one region. Estimate the hottest partition separately.
- **Compression assumed free.** It saves bytes, costs CPU, and can delay flushing a stream. Say which you are trading.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "We have 10 million users, so we need to shard" | "That is about 500 writes a second. One primary holds it, and I would shard when writes or storage outgrow it" |
| "Storage is 600 TB" and nothing else | "600 TB rules out one node, so I partition by user" |
| "Each server does 10,000 requests a second" | "I will take 2,000 per instance until we benchmark it" |
| "We cache 20% of the data" | "We cache the distinct items read within the expiry window, and I would measure that" |
| "The average is 4,000 a second" | "Peak is about 20,000, and one hot key may take a tenth of it" |

Stop when another decimal place would not change the architecture. Leave the board with a short list: the constraints, the assumptions that could move them, and the resource that runs out first.

## 60-second recall

- **Start** from user actions, with reads and writes kept apart.
- **Rate:** per day / 86,400, times a stated peak factor. 1 million a day is about 12 a second.
- **In flight:** arrival rate x time in system.
- **Cache:** distinct hot items x entry size, then check what misses do to the database.
- **Bandwidth:** bytes per second x 8, one figure per path, fan-out included.
- **Capacity:** measured capacity x target utilisation, then survive a lost zone.
- **Finish** each number with the decision it forces.

:::depth Senior | When latency rises, concurrency explodes | A slow dependency can exhaust your pools without any extra traffic.
Little's law is usually quoted for the happy path. Its real value is in the bad one.

Take 2,000 requests a second, each calling a payment service that answers in 100 ms. About 200 calls are in flight, so a pool of 300 connections looks generous. Now the service slows to 3 seconds. The arrival rate has not changed, but in flight becomes `2,000 x 3 = 6,000`. The pool is full after the first 150 ms of the slowdown, and every request that needs a connection waits behind it, including requests that never touch payments if they share the same threads.

Three settings follow from this calculation. A **deadline** caps the time each item can stay. With a 500 ms timeout, in flight can never exceed about 1,000. A **bounded pool per dependency** stops one slow service from taking every thread. **Load shedding** rejects work early when the queue is already longer than the client will wait.

In an interview, size the pool twice: once at normal latency and once at the timeout. The second figure is the one that protects you. More on this in [backpressure and load shedding](/system-design/core-concepts/37-backpressure-and-load-shedding).
:::

:::depth Senior | Fan-out turns rare slowness into normal slowness | A call that is slow 1% of the time is slow for most users once you make 100 of them.
Suppose one page load asks 100 shards for data and waits for all of them. Each shard answers quickly 99% of the time.

```
chance all 100 are fast = 0.99^100 ≈ 0.37
chance the page is slow ≈ 63%
```

The shard's 99th percentile has become the page's typical experience. This changes the estimate, because you can no longer add up average latencies along the path. You have to ask how many parallel calls each request makes.

The fixes, in rough order: fan out to fewer places by choosing a better partition key, precompute the combined answer, return partial results when a deadline passes, or send a second copy of a slow request to another replica. That last one, often called hedging, adds load, so send it only after a delay such as the 95th percentile and cap the share of requests that may hedge.

Ask about fan-out whenever a design reads from "all shards". A query touching 100 nodes is a different system from a query touching one.
:::

:::depth Staff | Size the hottest partition, not the average one | The cluster can be 10% busy while one shard is on fire.
Spread 19,000 reads a second across 20 cache shards and each takes under 1,000. Now one link goes viral and takes 30% of all traffic, which is 5,700 a second for one key. Add that shard's share of the rest, and it carries about 6,400 while its neighbours carry about 665 each, nearly ten times as much. Adding shards does not help, because one key still lives in one place.

So make a second estimate for skew. Pick a believable worst case ("the top key gets a few percent, and in an incident much more") and check it against one node, not the fleet. Do the same for time: if all scheduled jobs fire at midnight, the daily average of 100 a second may hide 200,000 in one second.

The response depends on what the hot key is. Read-only values can be copied into application memory or several cache keys. Counters can be split into parts and summed on read. A serialised balance or a single seat cannot be split without changing the meaning, so you queue or reject there.

Saying this unprompted is a strong signal, because it shows you know that capacity is a property of the busiest part.
:::

:::depth Staff | Retries multiply through layers | Three attempts at three layers is 27 calls to the database.
A client retries twice, the gateway retries twice and the service retries twice. Each layer makes up to three attempts, so one user action can reach the database `3 x 3 x 3 = 27` times. This happens only when the database is already struggling, which is how a short stall becomes a long outage.

Estimate the worst case, then design it down. Retry at **one** layer, usually the one closest to the user that knows whether the operation is safe to repeat. Give each request a total deadline and pass the remaining time downstream, so an inner call does not start work nobody is waiting for. Add a retry budget, for example allowing retries to add at most 10% on top of normal traffic, so a broad failure does not triple the load. Use exponential backoff with jitter so clients do not return together.

A circuit breaker then stops calls to a dependency that is clearly down, as covered in [circuit breakers and retries](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads).
:::
