Every point is tiny and almost never changes, but ten million arrive each second. A time-series database exploits how alike neighbouring points are, and it is usually broken by one badly chosen label rather than by traffic.

> **The answer in 30 seconds.** Acknowledge writes once Kafka has replicated them. Ingesters keep recent points compressed in memory with an index from labels to series, then write immutable two-hour blocks. Older data is rolled up to minutes and hours. Cap the number of series at the door.

## Functional requirements

1. Ingest points: a metric name, labels, a timestamp and a value.
2. Query by label filters and time range, with sum, average, rate and percentiles.
3. Keep recent data at full detail and older data summarised.
4. Accept points that arrive somewhat late.
5. Evaluate alert rules on fresh data.

**Out of scope:** logs and traces, joins with business tables, and dashboards themselves.

**Ask before designing:** how many distinct series are active at once, how often does each report, and how long must full detail be kept? Series count sizes memory, and retention sizes disk.

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Ingest rate | 10 million points per second | Append only, batched, sharded |
| Durability | No acknowledged point lost when one node dies | A replicated log before the reply |
| Recent queries | 99th percentile under 100 ms | Recent data in memory with an index |
| Long queries | 99th percentile under 5 s | Rollups and time-based pruning |
| Write availability | 99.99% | Writes keep working when query nodes fail |

## Capacity estimates

Take 10 million active series with one point each per second. A raw point is 16 bytes. Plan for 2 to 4 bytes compressed and size with 4.

| Estimate | Working | So what |
|---|---|---|
| Raw ingest | 10M × 16 B = 160 MB/s | Easy bandwidth, many tiny records |
| Memory for two hours | 10M × 7,200 points × 4 B = about 290 GB | At least 10 ingesters of 1 million series each |
| Compressed per day | 864 billion points × 4 B = about 3.5 TB | Two years raw would be about 2.5 PB |
| Raw for 7 days | 3.5 TB × 7 = about 24 TB | The hot tier |
| 1-minute rollups, 90 days | 10M × 1,440 × 16 B × 90 = about 21 TB | Four aggregates at 4 B each, far cheaper |
| 1-hour rollups, 2 years | 10M × 24 × 16 B × 730 = about 2.8 TB | Long history is nearly free |

The sentence to say: **tiering turns 2.5 PB into about 48 TB per copy**, and you give up per-second detail after a week.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Series | Metric name plus one exact set of labels | Series id |
| Label index | For each `label=value`, the series that have it | Label pair |
| Head block | Recent compressed chunks, in ingester memory | Series id |
| Block | Two hours of chunks plus their index, immutable | Time range |
| Rollup | Count, sum, min and max per bucket | Series, bucket start |

```
Ingester memory (head)
  series[id]      labels, open chunk (about 120 points), closed chunks
  postings[l=v]   sorted list of series ids

One sealed block, on SSD and in object storage
  meta.json       min_time, max_time, resolution, source offsets
  index           label=value -> series ids, series id -> labels and chunk refs
  chunks/         compressed chunks, series by series
  tombstones      deletes asked for by a user

Kafka
  metrics-raw     partition = hash(tenant, metric, sorted labels) % N
```

A series is its full label set: change one value and it is a new series. The partition is fixed before the gateway produces, so all points of one series arrive in order at one ingester. A block appears only when complete (written aside and renamed, or with `meta.json` uploaded last), so readers never see half of one.

## API design

```
POST /api/v1/write        [{metric, labels, [timestamp, value]...}]   -> 204
GET  /api/v1/query_range  query, start, end, step
```

Alert rules are queries that a rule evaluator runs on a timer against the same engine.

A 204 means Kafka holds the batch on at least two brokers (`acks=all`, `min.insync.replicas=2`). It becomes queryable a second or so later. On a timeout, resend. A point with the same series and timestamp is stored once, so retries are safe. A 429 means the tenant is over its rate or series limit, and the body names the metric.

## High-level design

### Why not an ordinary database?

| | PostgreSQL | Wide-column store | Time-block store |
|---|---|---|---|
| Per point | Row plus index, about 100 B | Compressed cells | 2 to 4 B |
| Label filters | Good indexes, costly to maintain | Weak without your own index | Built-in inverted index |
| Old data | Delete rows | Expire by TTL | Delete whole blocks |
| Choose it for | Tens of thousands of points/s, joins | Key and time lookups | High-rate metrics |

**My advice:** a time-block store, which is how Prometheus-style systems work. At small scale, use PostgreSQL with a time-series extension and skip everything below.

> The storage ideas are collected in [Time-Series Data](/system-design/core-concepts/33-time-series-and-metrics-storage).

### Draw this

```board
group green Write path: agents gateway kafka ingester
group blue Read path: dash front querier

agents [0,0] white: Agents and SDKs | batch, compress, retry
gateway [1,0] white: Write gateway | auth | series limits
kafka [2,0] purple: Kafka | 3 copies, acks=all | keyed by series hash
ingester [3,0] green: Ingesters | head block and label index | own a set of partitions
dash [0,1] white: Dashboards, alerts | rules run on a timer
front [1,1] blue: Query frontend | split by time | cache results
querier [2,1] blue: Query engine | pick tier | prune blocks, merge
blocks [3,1] yellow: Block store | immutable blocks | SSD, then object storage
compact [3,2] blue: Compactor | merge, roll up, expire

agents -> gateway
gateway -> kafka
kafka -> ingester
ingester -> blocks: flush
dash -> front
front -> querier
querier -> ingester
querier -> blocks
compact ..> blocks
```

Build it in this order:

1. **One machine:** append to a log, keep recent points in memory.
2. **Compress and seal** them into two-hour blocks.
3. **Index labels** so queries do not scan.
4. **Spread series** across ingesters through Kafka.
5. **Roll up and expire** in the background.

### One point, end to end

1. An agent collects `http_requests_total{job="api", region="eu"} 1027` and batches it with thousands of others.
2. The gateway authenticates the tenant, checks series limits, sorts the labels and hashes them to a partition.
3. It produces to Kafka and returns 204 once the in-sync replicas have the batch.
4. The ingester owning that partition finds the series, or creates it and adds it to the index.
5. It appends the point to the open chunk. The point is now queryable.
6. When the two-hour window closes, plus the late allowance, the chunks and index become one block.
7. The compactor later merges blocks, builds rollups and drops blocks past retention.

## Deep dives

### How does a point shrink from 16 bytes to about 2?

**The obvious approach** stores an 8-byte timestamp and an 8-byte value each time, then runs a general compressor. It misses the structure: points in one series are nearly identical to their neighbours.

**Instead**, store only how each point differs. This is Gorilla compression, applied per series chunk.

For time, take the change in the gap between points:

| Timestamp | Gap | Change in gap | Bits |
|---|---|---|---|
| 1000 | | | Full value |
| 1060 | 60 | | A small offset |
| 1120 | 60 | 0 | 1 |
| 1181 | 61 | +1 | 9 |

For values, XOR the 64-bit number with the previous one. An identical value costs 1 bit. Otherwise only the run of bits that differ is stored, with a short header that can often be reused from the point before.

Facebook reported an average of 1.37 bytes on its own data. Do not promise that. A noisy gauge that changes in every digit can cost 4 bytes or more, so reducing precision at ingest, for example by storing scaled integers, pays off.

**What breaks:** a chunk can only be decoded from its start, so chunks stay small (about 120 points). Out-of-order points cannot be appended to a compressed stream, which is why late data needs its own buffer.

### How do you find a few series among 10 million?

**The obvious approach** scans every series and checks its labels. 10 million checks per dashboard panel, with many panels refreshing, never finishes in 100 ms.

**Instead**, keep an **inverted index**. Each `label=value` points to a sorted list of series ids:

```
job=api        -> 3, 7, 9, 12, 40, ...
region=eu      -> 7, 12, 31, 40, ...
status=500     -> 9, 40, ...

job=api AND region=eu AND status=500
  -> walk the three lists together, start from the shortest -> 40
```

Then the query engine does the rest:

1. Pick the tier from the requested `step` and the age of the data.
2. Skip blocks outside the time range. 24 hours of two-hour blocks is 12 or 13.
3. In each, intersect the lists and read only those chunks.
4. A metric's series are spread over all ingesters, so fan out, aggregate on each node and merge partial sums rather than raw points.

A filter such as `path=~".*user.*"` must test every value of `path` before it can intersect anything, so cap series and points per query.

A rate adds one step. For a counter, the engine takes the increase between samples in each window, treats any drop as a restart, and divides by the window length. It does this per series and only then sums, so the order of operators is fixed by the engine and not left to luck.

**What breaks:** one dashboard asking for a year at one-second steps reads billions of points. Reject queries over a point limit, cache results for finished time windows, and split long ranges into daily pieces.

> Scan-heavy analytical stores are compared in [partitioned and analytical stores](/system-design/technologies/partitioned-and-analytical-stores).

### What actually takes these systems down?

**Cardinality**: the number of distinct label combinations. Add `user_id` to a request metric, and 1 million users across 100 metrics make 100 million series. At about 1 KB of index and chunk overhead each, that is 100 GB of memory, and ingesters die. Restarting does not help, because replay recreates the same series.

**The obvious approach** is to shard wider. It only moves the point at which it falls over, and someone can always add one more label.

**Instead**, the gateway refuses **new** series past a limit per tenant and per metric, while existing series keep flowing:

```
for each point:
    if series is already active: accept
    else if tenant.active < limit and metric.active < metric_limit:
        register it, accept
    else: reject with 429, naming the metric and the fastest growing label
```

A [Bloom filter](/system-design/core-concepts/26-bloom-filter) answers "definitely new" cheaply. It can also say "seen" for a new series, so the exact count in the ingester is the backstop. Series that stop reporting must age out of the count, or pod restarts slowly use up the limit.

Watch churn as well as the total. Redeploying 1,000 pods gives each a new `pod` label, so every series they own is replaced. Active series stay flat while the block index, which remembers all of them, keeps growing. Alert on new series per minute, and drop labels nobody queries at the gateway.

Request-level detail belongs in logs or an analytics store.

### How do you keep two years of data?

**The obvious approach** keeps everything raw, 2.5 PB per copy, and deletes old rows one by one.

**Instead**, summarise in tiers:

```diagram
head block --(seal)--> raw block ------> deleted after 7 days
                          |
                          +--> 1-minute rollup --> deleted after 90 days
                                     |
                                     +--> 1-hour rollup --> deleted after 2 years
```

For each bucket store count, sum, min and max. These merge exactly, so hours are built from minutes:

```
hour.count = sum of minute.count      hour.min = smallest minute.min
hour.sum   = sum of minute.sum        hour.max = largest minute.max
average    = sum / count, computed at query time
```

Rollups are built as soon as a block is sealed, so tiers overlap in time and a 30-day chart reads one tier without stitching. Expiry drops whole blocks, so there are no row deletes.

**The traps:** never average averages, and never merge percentiles. Delete a finer tier only after the coarser one is written and verified. If the rollup job is stuck for a week, retention must hold the raw blocks and alert, not delete on schedule.

### What if an ingester crashes, or data is late?

The head block is memory, so a crash loses it, but not the data. Kafka still holds it. The replacement replays its partitions, so keep Kafka retention well beyond two hours, such as 24.

The offset to restart from needs care. It is the oldest offset whose point is **not yet in a saved block**, not simply the latest one processed, because late points mix old timestamps into new offsets. Replaying too much is harmless, since a repeated series and timestamp is ignored.

Replay is slow: two hours at 1 million points a second is 7.2 billion points, which is 24 minutes even at 5 million a second. So run two ingesters on each partition. Queries use whichever is current, and the compactor removes the duplicate blocks. It doubles ingester memory.

For late data, accept points up to 30 minutes old, keep them in a separate small buffer, and hold each block open that long past its end. Reject older ones at the gateway with a clear error and count them. Sealed blocks stay sealed.

> See [Kafka Internals](/system-design/core-concepts/18-kafka-architecture-and-guarantees) and [Stream Aggregation](/system-design/playbooks/event-time-and-aggregation).

### What breaks, and what happens next?

| Failure | What users see | How you recover |
|---|---|---|
| Ingester dies | Nothing with a second replica | Replay partitions from Kafka |
| Kafka unavailable | Writes are refused | Agents buffer on disk and resend with backoff |
| Compactor stops | Queries slowly get slower | Block count alert, restart, work is repeatable |
| Object storage slow | Old ranges time out | Serve recent data, return a partial result flag |
| Cardinality spike | Some new series rejected | Limit holds, tenant removes the label |
| Query node overloaded | Dashboards fail | Per-tenant query limits, alerts run on a separate pool |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Immutable blocks | Cheap writes, caching and expiry | Compaction work and hard backfills |
| Kafka before reply | Durable, replayable ingest | Another cluster and a short query delay |
| Rollups | About 50 times less long-term storage | Detail inside each bucket |
| Two ingesters per partition | No query gap on a crash | Twice the memory |
| 30-minute late window | Bounded memory | Long-offline devices lose data |
| Series limits | The cluster survives bad labels | Some new series are refused |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Just use Cassandra" | Explain the label index and compression you still need |
| "Cardinality is fine, we will shard" | Limit series at ingest, because index memory grows with them |
| "Averaging the rollups gives the average" | Keep sum and count |
| "We store p99 per minute and combine" | Store histogram buckets and compute later |
| "Acknowledge, then write in the background" | Name what holds the data when you acknowledge |
| "Delete old points with a query" | Drop whole time blocks |

**How deep to go:** with one to two years of experience, a write path, time blocks, a label index and rollups make a good answer. Seniors are expected to raise cardinality and late data themselves.

## 60-second recall

- **Write:** gateway, Kafka, head block, immutable block.
- **Compression:** delta-of-delta time, XOR values, 2 to 4 bytes.
- **Query:** label index, then time pruning, then merge.
- **Retention:** raw 7 days, minutes 90 days, hours 2 years.
- **Recovery:** replay from the oldest offset not yet in a block.
- **Numbers:** 160 MB/s in, 3.5 TB a day.
- **Line to remember:** cardinality, not throughput, is what breaks it.

:::depth Senior | Where the bytes per point really go | The famous 1.37 bytes depends on data that barely changes.
Price the two halves. With a steady scrape interval the change in gap is zero, so a timestamp costs 1 bit. Facebook saw that for about 96% of timestamps.

Values decide the total. An unchanged value costs 1 bit, so a flat gauge is about 2 bits a point, a quarter of a byte. A value that changes costs 2 control bits plus the differing bits. An integer counter might need 20 bits, about 3 bytes. A float such as 63.48271 differs in most of its 52 mantissa bits, so it costs 6 bytes or more and hardly compresses.

That is why you round. Keeping three significant decimals does little on its own with floating point, because the bits still differ. Scaling to an integer or choosing values with trailing zero bits helps much more.

Measure your own fleet before sizing disks. The 2.5 PB to 48 TB argument survives any of these numbers, because it comes from storing fewer points.
:::

:::depth Senior | Percentiles that survive aggregation | A p99 of p99s is not a p99.
Percentiles cannot be combined. Ten servers each reporting a p99 tell you nothing exact about the fleet.

Record **histograms** instead: a counter for each latency bucket. Counters add across servers and across time, and you estimate the percentile from the summed buckets at query time. The error depends on bucket width, so place narrow buckets near the latency targets you alert on.

The cost is cardinality: 20 buckets means 20 series for each label combination. A service with 500 label combinations becomes 10,000 series for one latency metric. Sketches that merge, such as t-digest, are another option when buckets cannot be chosen in advance. Exact percentiles need the raw values, which you only have for seven days.

Keep bucket boundaries identical across services, or their counters cannot be added. So choose the few latency metrics that deserve histograms, and keep their other labels small.
:::

:::depth Senior | Counters need different rollups | Min and max cannot recover a rate after a restart.
A request counter only goes up, until the process restarts and it falls to zero. A rate is the increase over time, so the reader has to detect that drop and not report a huge negative value.

Take samples 100, 150, 20, 60. The real increase is 50, then 20 since the restart, then 40, for 110. Min 20 and max 150 suggest 130, and last minus first gives minus 40.

So for counters, store the first value, last value and the reset-adjusted increase for each bucket. Those chain correctly across buckets.

Order of operations matters for queries too: take the rate of each series first, then sum. Summing raw counters first turns one restart into a false spike.

Gauges such as memory use have no resets, so count, sum, min and max remain the right four for them. Store the metric type with the series so the rollup job knows which to apply. Test this with a restart in the middle of a bucket and at its edge, which is where the mistakes hide.
:::

:::depth Staff | When compaction falls behind | Queries degrade long before writes do.
Many small blocks means every query opens more indexes. Watch the block count and compaction lag, and alert well before the disk fills.

In order: add compaction workers, merge less aggressively for a while, delay rollups for old data, and lower the limit on query range or concurrency. Shed low-priority tenants' ingest only as a last step.

Compaction must be safe to repeat. Write the merged block, make it visible, and only then mark the sources for deletion. A crash in between leaves duplicates, which readers ignore by series and timestamp.

Protect the read path separately. One heavy dashboard can starve everyone, so give queries per-tenant concurrency limits, as in [backpressure and load shedding](/system-design/core-concepts/37-backpressure-and-load-shedding).

Compact by time range and level, so a two-hour block is rewritten a few times and not every hour. Keep enough free disk for a merge, because it writes the new block before it removes the old ones.
:::

:::depth Staff | Many regions, one dashboard | Keep writes local and fan out reads.
Each region runs its own gateways, Kafka, ingesters and blocks, so no write crosses an ocean. A global query goes to every region, which returns partial aggregates for merging.

A missing region must show as **partial**, not as a drop in traffic, or it will page the wrong people.

Evaluate alerts inside each region, against local data, so a broken link does not silence them. Also alert on missing data. A dead exporter looks exactly like a quiet one unless a rule checks for absence. The metrics pipeline around this store is covered in [metrics aggregation](/system-design/problems/39-distributed-metrics-aggregation).

Label every series with its region at the gateway, so results merge without collisions. If a region must survive its own loss, copy sealed blocks to object storage elsewhere. That is cheap, lags by a couple of hours and should be described that way.
:::
