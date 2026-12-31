A time series is a stream of timestamped numbers that you mostly append and almost always read by time range. The storage is rarely the hard part. The hard part is how many distinct streams you create and how much detail you keep.

> **The answer in 30 seconds.** A series is a metric name plus one exact set of labels. Cost follows the number of active series, the sample interval and the retention. Keep labels bounded, compress samples into time blocks, index series separately, and downsample old data into aggregates you can still query correctly. Never put `user_id` or `request_id` on a metric.

## Why it matters

Almost every design has a metrics path: request rates, queue depth, driver locations, sensor readings, business counters on a dashboard. Interviewers use it to check three things.

- Can you estimate write volume and storage from a few inputs?
- Do you know why one innocent label can take the system down?
- Do you know which aggregations stay correct after you throw detail away?

The workload is unusual. Writes arrive constantly and are almost never updated. Reads select a label set and a time range, then aggregate thousands of points into one line on a chart. Recent data is read far more than old data. That shape favours sequential compressed blocks and a label index, not one mutable row per business entity.

You see it applied in [Distributed Metrics Aggregation](/system-design/problems/39-distributed-metrics-aggregation) and in the [Time-Series Database](/system-design/problems/86-time-series-database) design.

## How it works

### A series is a name plus its labels

```
http_requests_total{service="checkout", region="us-east", status="500"}   1042  @ t
```

A **sample** is the timestamp and value. The **series** is everything to the left. Change any label value and you have a new series with its own index entry, its own in-memory chunk and its own history.

Series counts multiply. Take 100 services emitting one metric, across 5 regions, with 20 route and status combinations:

```
100 services x 5 regions x 20 combinations = 10,000 series, from one metric
```

Now add `user_id`. You multiply by your active users, and users come and go, so old series die while new ones are born forever. That second effect is called **churn**, and it hurts the index even when the number of series alive at one moment looks fine.

### Three measurement types, three sets of rules

| Type | What it means | How to query it | How to aggregate it |
|---|---|---|---|
| Counter | A total that only goes up, such as `requests_total` | `rate` or `increase` over a window | Take the rate per series first, then sum |
| Gauge | A value that moves both ways, such as queue depth | Latest, min, max or average over a window | Keep min, max, sum and count |
| Histogram | A distribution as bucket counts | Estimate a quantile or the share under a limit | Add bucket counts, never average percentiles |

Counters reset to zero when a process restarts. A rate function treats a drop as a reset, not as negative traffic. That only works per series. If you sum raw counters first and then take the rate, one restart looks like a large fall in the total and the result is wrong.

A rate is also an estimate. A sample every 15 seconds tells you nothing about what happened between samples, so choose a window with several samples in it. Decide what a missing sample means too: zero, unknown and "the target is down" are three different answers.

Histogram percentiles are only as good as the bucket boundaries. Put them around the latency limits you care about, such as 100 ms, 300 ms and 1 s. Everything above the highest finite bucket lands in `+Inf`, where you learn nothing about its size. Each bucket is its own series through the `le` label, so more resolution costs more series. Native histograms and mergeable sketches change that cost, but the rule stays: merge distributions, then compute the percentile.

### The ingestion path

```board
title: Metrics from agent to tiers
group green Write path: agents gateway wal blocks
group purple Ageing: rollup warm cold

agents [0,0] white: Agents and apps | scraped or pushed | bounded labels
gateway [1,0] white: Ingest gateway | auth and tenant quota | batches samples
wal [2,0] purple: Write log | survives restart | replicated
blocks [3,0] yellow: Hot store | series index | compressed time blocks
alerts [3,1] blue: Rules and alerts | low-cardinality queries
rollup [2,1] blue: Rollup job | 1m and 1h aggregates
warm [1,1] yellow: Warm store | 90 days of 1m points
cold [0,1] yellow: Cold archive | hourly, object storage

agents -> gateway
gateway -> wal
wal -> blocks
blocks -> alerts
blocks ..> rollup
rollup ..> warm
warm ..> cold
```

1. **Collect.** Long-running services expose a `/metrics` endpoint that Prometheus scrapes. Remote agents and device fleets push batches. Each sample carries a timestamp, a unit, a tenant and bounded labels.
2. **Admit.** Authenticate, apply per-tenant quotas, batch and compress. Acknowledge only what your durability promise covers. A memory-only gateway buffer loses data on restart.
3. **Index series apart from points.** The label index turns `service="checkout"` into a list of series IDs. Time blocks hold the samples for those IDs. A dashboard must never scan every series.
4. **Compact and expire.** Merge recent blocks in the background, write rollups, drop data that has passed its tier, and replicate as far as availability requires.
5. **Bound reads.** Limit time range, series count, sample count and concurrency per query. Cache identical dashboard queries and precompute expensive expressions as recording rules.

**Pull or push?** Pull gives you scrape scheduling, target discovery and a free health signal, because a target that stops answering is visible. Push fits devices behind gateways and jobs that finish before anyone can scrape them. Prometheus has a Pushgateway for some batch jobs. It is not a general durable queue between your applications and Prometheus.

### Why the samples compress so well

- **Timestamps:** with a steady 15 second interval, the difference between consecutive differences is zero. Delta-of-delta encoding stores that in about one bit.
- **Values:** neighbouring floating point values share most bits. Gorilla-style XOR encoding stores only the bits that changed. Noisy values compress much worse.

Compression covers the sample stream only. The series index, label strings, write log, metadata and replicas all sit outside that number.

### A worked estimate

Take 10,000 pods, 500 series each, scraped every 15 seconds.

```
active series   = 10,000 x 500                 = 5,000,000
ingest          = 5,000,000 / 15 s             ≈ 333,333 samples/s
compressed      = 333,333 x 2 bytes            ≈ 0.67 MB/s ≈ 57.6 GB/day
7 days of raw   = 57.6 GB x 7                  ≈ 403 GB
```

Two bytes a sample is a planning assumption, not a guarantee. The disk looks cheap. The five million active series are the real problem: if each costs a few KB of memory for index and open chunk, you need tens of GB of RAM before anyone runs a query.

> **Say this aloud:** "Storage is a few hundred GB, which is easy. Five million active series is what sizes the cluster."

## Choosing and trade-offs

### Pick the store from the query

| You need | Good fit | Do not assume |
|---|---|---|
| Operational metrics and alerting | A time-series database with a series index, compressed blocks, recording rules and rollups | It can do entity updates or rich joins |
| Exploratory business analytics | A partitioned columnar event store | Every metric question needs a metrics engine |
| One user's requests or error text | Logs or traces, linked from metrics by exemplars | A `request_id` label is a substitute |
| Exact accounting or audit | Durable facts, exact aggregation, replay and reconciliation | Downsampled monitoring data is financial truth |

A timestamp column does not by itself justify a time-series database. PostgreSQL with time partitioning handles modest telemetry well. A columnar store is often simpler when the main job is grouping wide events in new ways. A specialised engine pays off when series lookup, sustained writes, metric operators and retention dominate. See [partitioned and analytical stores](/system-design/technologies/partitioned-and-analytical-stores).

Two requests look like metrics and are not. "Top 10 of millions of changing entities" is a ranking problem, so pre-aggregate or use a system built for ranking. "Find errors containing this text" is log search.

### Retention is a resolution promise

| Tier | Resolution | Kept for | Serves |
|---|---|---|---|
| Hot, on SSD | Raw, 1 to 15 seconds | 7 to 14 days | Current health and alerts |
| Warm | 1 to 5 minute rollups | 90 days | Trends and incident review |
| Cold, object storage | 1 hour to 1 day | 2 years | Capacity planning |

These are product choices, not defaults. Alert rules or compliance can force different tiers.

A rollup must keep what later queries need. An hourly average cannot give you back the hourly maximum or p99. Store **sum and count** so a longer average stays correctly weighted, **min and max** separately, and **full bucket counts** for histograms.

At query time, pick the coarsest tier that still satisfies the requested step. Align rollup boundaries with query windows, and show the source resolution so a chart does not claim precision that no longer exists. Downsampling deletes detail for good. Moving blocks to [object storage](/system-design/technologies/object-storage-and-edge) changes cost and latency, and you still have to handle metadata listing, cache locality and small objects.

### Event time and receive time

For server metrics, the collector's clock is usually enough. For devices, keep both **event time** from the device and **receive time** at ingestion. The gap exposes bad clocks and delay. NTP helps but does not prove a remote timestamp is honest, so reject impossible future values and set a documented window for very old ones.

Late points force a policy. An append-only store can accept them into an older block that is still writable, but a rollup already computed for that hour is now wrong. In a streaming aggregator, use a watermark with allowed lateness and a correction path. Do not silently drop them, and do not keep windows open forever. [Stream processing](/system-design/core-concepts/20-stream-processing-basics) and [event-time aggregation](/system-design/playbooks/event-time-and-aggregation) cover the mechanism, and [Flink](/system-design/technologies/flink-for-event-time-state) is one way to run it before storage.

## Failure modes

| What breaks | What you see | Recovery |
|---|---|---|
| Cardinality explosion after a deploy | Memory climbs, ingestion rejects or crashes | Cap new series per tenant, drop the offending label at ingestion |
| Ingest overload | Queue age grows, alerts evaluate on stale data | Drop low-priority metrics or widen their interval, keep critical ones |
| Gateway restart | A gap in recent graphs | Acknowledge after a durable append, let agents retry |
| Retries or replicas deliver twice | Inflated totals where exactness matters | Deduplicate by device and event identity, or write keyed measurements |
| Compaction falls behind | Slow queries, disk grows | Alert on compaction lag, add capacity or reduce series |
| One expensive dashboard | Other tenants time out | Query limits, caching, recording rules, per-tenant concurrency |

An unbounded ingestion queue does not absorb overload. It only moves the memory problem upstream and makes the data older. Watch rejected series, dropped samples, queue age, compaction lag and per-tenant consumption. Your monitoring needs monitoring from somewhere outside itself.

**Hot shards** follow queries as well as writes. Hashing series IDs spreads ordinary load, but one popular tenant dashboard still fans out to many shards. Putting one time range together on a node makes range scans local and makes the newest partition hot for writes. Real layouts hash by series within a time partition to balance the two.

Metrics, logs and traces answer different questions, so keep all three. [Observability and tracing](/system-design/core-concepts/29-observability-and-distributed-tracing) explains the split, and the [real-time dashboard](/system-design/problems/40-realtime-dashboard-metrics) design shows the read side.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Add a user ID label so we can debug" | Keep labels bounded, put IDs in logs or traces and link an example |
| "Hash the ID to keep labels small" | Hashing shortens the string and leaves the series count unchanged |
| "Average the p99 across servers" | Add the histogram buckets, then compute p99 |
| "Store averages to save space" | Store sum, count, min, max and buckets |
| "Put it all in a time-series database" | Name the query first, some of it belongs in logs or a columnar store |
| "A queue handles spikes" | A bounded queue plus a rule for what to drop |

## 60-second recall

- **Series:** metric name plus exact label set. Cardinality is the limit.
- **Types:** rate each counter then sum, summarise gauges, merge histogram buckets.
- **Path:** collect, admit with quotas, log, compress into blocks, roll up, expire.
- **Compression:** delta-of-delta for time, XOR for values, about 2 bytes a sample as a planning figure.
- **Retention:** raw for days, minutes for months, hours for years.
- **Late data:** a policy with a watermark and corrections, not a silent drop.
- **Line to remember:** a dropped label is cheaper than a bigger cluster.

:::depth Senior | Finding the label that exploded | You have minutes before the store runs out of memory, so know where to cut.
A release adds `path` as a label, using the raw URL. Every order ID becomes a new series. Say each pod normally holds 500 series and now creates 50 new ones a second. After ten minutes that is 30,000 extra per pod, and across 1,000 pods it is 30 million.

Three controls, in order of where they act:

1. **In the library:** label values come from a fixed list. Templates such as `/orders/{id}` replace raw paths.
2. **At ingestion:** a per-tenant and per-metric series limit. New series over the limit are rejected while existing ones keep flowing. Alerts stay alive.
3. **At query:** a series limit, so one broad selector cannot exhaust memory.

Rejecting new series is better than rejecting all writes. It is also not harmless: a new pod after a deploy creates legitimate new series, and a tight limit will blind you to it. Alert on the rejection counter, name the metric that hit the limit, and drop the single bad label with a relabelling rule while the code is fixed.
:::

:::depth Senior | Why averaged percentiles lie | A two-server example is enough to end the argument.
Server A handles 1,000 requests with p99 of 100 ms. Server B handles 10 requests with p99 of 2,000 ms. The average of the two p99 values is 1,050 ms. Almost no user saw anything like it. Combine the raw requests and only 10 of 1,010 are slow, which is just under 1%, so the true p99 sits near A's value.

Histograms fix this because counts add:

```
bucket le=0.1   A: 990   B: 0    total: 990
bucket le=0.3   A: 1000  B: 0    total: 1000
bucket le=+Inf  A: 1000  B: 10   total: 1010
```

The 99th percentile is request number 999.9 of 1,010, which falls in the 0.1 to 0.3 bucket. The system interpolates inside that bucket, so the answer has an error as wide as the bucket.

For a service level objective, skip the quantile. Ask "what share of requests finished under 300 ms?" and put a bucket boundary exactly at 300 ms. That ratio is exact, adds across servers and survives rollup.
:::

:::depth Staff | Sharding a multi-tenant metrics store | The write path wants spread, the query path wants locality.
Hash on tenant alone and one large tenant lands on one shard. Hash on the full series and every query for a tenant touches every shard. Both fail at scale.

A practical middle is to give each tenant a subset of shards, sized to its series count, and hash series within that subset. A small tenant uses 3 shards, a large one 30. A noisy tenant can then hurt only the shards in its subset, and queries fan out to a known, bounded group.

Time adds the second dimension. Recent blocks live in memory and local disk on ingesters. Completed blocks move to object storage, where separate query workers read them. A query for the last six hours hits both, and the results must be merged and deduplicated, because each sample was written to several replicas.

What you give up is simplicity. Resizing a tenant's subset changes where series live, so queries must consult both the old and new placement for the overlap period. Say that out loud if you propose it, and say that a single replicated node is the right answer for a few million series.
:::
