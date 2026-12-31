Each data point is a few bytes, so this looks like an easy storage problem. It is not. What kills a metrics system is the number of distinct series, and one careless label from one team can multiply that overnight.

> **The answer in 30 seconds.** Agents on each host combine samples into 10-second points and push them. Distributors enforce per-tenant limits and write each series to three ingesters, succeeding on two. Ingesters keep recent data in memory with a write-ahead log, then ship two-hour blocks to object storage. Background jobs build coarser rollups for long-range queries.

## Functional requirements

1. Collect counters, gauges and histograms from a large fleet.
2. Query them by label over any time range, with sums, rates and percentiles.
3. Keep detail for weeks and summaries for years.
4. Evaluate alert rules continuously.

**Out of scope:** logs, traces and drawing the dashboards.

**Ask before designing:** how many active series and how many tenants, how long must full detail be kept, and may a minute of points be lost when something fails?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Scale | 500,000 hosts, 100 million active series | Spread series across many machines |
| Query latency | Under 500 ms at p99 | An index on labels and precomputed rollups |
| Ingest availability | 99.99% | Replicas, and agents that buffer |
| Durability | Losing one ingester loses no accepted point | Three copies and a log on disk |
| Isolation | One team cannot take down the others | Series and query limits per tenant |
| Retention | Raw 30 days, 1 minute 6 months, 1 hour 2 years, 1 day 5 years | Cheap object storage and downsampling |

## Capacity estimates

Take 200 series per host, sampled every second and reported every 10 seconds.

| Estimate | Working | So what |
|---|---|---|
| Active series | 500K × 200 = 100M | This sizes the fleet |
| Ingest | 100M / 10 s = 10M points per second, about 15 MB per second compressed at 1.5 bytes each | Bandwidth is a non-issue |
| Ingester memory | 100M × 3 copies × about 8 KB = 2.4 TB | About 200 ingesters at 1.5M series each |
| Storage | Raw 39 TB, plus three rollup tiers at four values per point, about 170 TB | About 200 TB of samples, so budget 500 TB with indexes and headroom |

Say this aloud: **series count, not bytes per second, decides how many machines I need.**

## Core entities

A **series** is one metric name with one exact set of labels.

| Entity | Holds | Found by |
|---|---|---|
| Series | Tenant and sorted labels, such as `service=api, region=eu` | Hash of tenant and labels |
| Point | Timestamp and value | `(series, timestamp)` |
| Block | Two hours of points and their index, never edited | Tenant and time range |
| Label index | Which series have each `label=value` | The label pair |
| Rollup point | Min, max, sum and count for an interval | `(series, resolution, time)` |
| Tenant limits and rules | Series budget, query budget, alert rules | Tenant ID |

```
series id   = hash(tenant, sorted labels)     full labels stored, so a clash is visible
in memory   series id -> open chunk           plus label=value -> [series ids]
on disk     write-ahead log of new series and points
block       index:  label=value -> series ids, series id -> chunk offsets
            chunks: compressed points
```

Object storage is the truth for anything older than a few hours. Before that, the truth is the three ingester copies.

## API design

```
POST /v1/write              compressed batch of series and points -> 200 | 429
GET  /v1/query_range?query=&start=&end=&step=
PUT  /v1/rules/{group}
```

The tenant comes from the credential, never from the payload. Resending a batch is safe, because the same series, timestamp and value is stored once. Retry a 429 or 5xx with backoff. Do not retry a sample rejected as invalid or over the series budget.

## High-level design

### Push or pull?

| | Agents push | Server scrapes (pull) |
|---|---|---|
| Short-lived jobs | Captured | Can vanish between scrapes |
| Knowing a target is dead | Needs a list of expected hosts | A failed scrape says so |
| Who controls the load | The sender, so you must limit it | The server |
| Choose it for | Large, changing, multi-network fleets | Stable services you can discover |

**My advice:** push, from an agent on every host. The agent can scrape local processes, so applications keep the simple pull interface. Then limit hard at the front door, because senders can flood you.

> Storage background: [Time-Series Data](/system-design/core-concepts/33-time-series-and-metrics-storage).

### Draw this

```board
group green Write path: agents dist ing
group blue Query path: front query gateway

compact [3,0] white: Compactor | merges blocks | builds rollups
agents [0,1] white: Host agents | 10 s points | buffer while refused
dist [1,1] blue: Distributors | tenant limits | pick 3 ingesters
ing [2,1] green: Ingesters | log on disk, 2 of 3 | recent data in memory
obj [3,1] yellow: Object storage | 2 hour blocks
dash [0,2] white: Dashboards
front [1,2] white: Query frontend | split, cache, limit
query [2,2] blue: Queriers | merge recent and old
gateway [3,2] blue: Store gateway | reads old blocks
alerts [1,3] white: Alert manager | group and notify
rules [2,3] blue: Rule evaluator | runs on a schedule

agents -> dist
dist -> ing
ing ..> obj
compact ..> obj
dash -> front
front -> query
query -> ing
query -> gateway
gateway -> obj
rules -> query
rules -> alerts
```

Build it in this order:

1. **One Prometheus:** collect, store, query. Say where it stops.
2. **Too many series:** hash them across replicated ingesters.
3. **Too much history:** blocks in object storage, then rollups.
4. **Many teams:** limits, a query frontend and separate rule evaluation.

### One point, end to end

1. An agent reads a request counter every second and reports its value every 10 seconds.
2. It sends a compressed batch with its credential.
3. A distributor identifies the tenant, checks its rate, validates labels and hashes each series.
4. It writes the series to three ingesters in different zones. Two confirm, and the agent gets 200.
5. A rule or dashboard can read it from ingester memory at once.
6. Within about two hours the ingester cuts a block and uploads it.
7. The compactor merges the three copies and later writes rollups. Old queries are served from there.

## Deep dives

### What happens when someone adds `user_id` as a label?

Every user creates new series. A metric with 1,000 series and 10,000 users becomes up to 10 million series. At 8 KB each, times three copies, that is 240 GB of memory from one code change.

**The obvious defence** is a rate limit on points. It misses this completely, because the point rate can stay flat while the series count explodes.

**Instead**, budget **active series** per tenant and per metric at write time. Over budget, **reject new series and keep accepting existing ones**, so current graphs and alerts survive.

The count is global but the data is spread out. A practical way is to give each ingester its share: a 3 million series limit, three copies and 200 ingesters means about 45,000 each. It is approximate, and it avoids a central counter on the write path.

Count the rejections and show the team which label did it. High-detail questions such as "which user?" belong in logs or [traces](/system-design/problems/33-distributed-tracing). An exemplar can link a slow latency bucket to one trace.

**What fails next** is churn. Series that stop receiving points still occupy memory until the block is cut, so a job that restarts in a loop with a new ID each time can fill the budget with dead series and lock out live ones. Alert on the rate of new series, not only the total, and let an operator drop an offending label at the distributor without waiting for a code fix.

### What happens when an ingester dies?

**The obvious design** gives each series to one ingester. Its crash loses up to two hours of recent data, during an incident as likely as not.

**Instead**, a distributor places each series on a [hash ring](/system-design/core-concepts/05-consistent-hashing) and writes to three ingesters. Two that have logged it make a success, so one failure changes nothing. Queries read from enough replicas to overlap with any successful write and remove the duplicates.

The restarted node replays its log to rebuild memory, which can take minutes, and the other two serve meanwhile. Know whether your log is synced to disk before the reply. If not, two replicas losing power together lose seconds, so keep them in separate zones.

**What fails next** is two replicas down. Writes for their series are refused and agents buffer. At 200 series every 10 seconds, six hours is only about 7 MB per host, at an assumed 16 bytes per point. On recovery, send fresh points first so dashboards and alerts return, then backfill at a limited rate. The store must accept out-of-order points for this to work, or the backfill is rejected.

**The trap** is scaling down. An ingester holds hours of data that exists in no block yet, so it must flush and upload before leaving, one node at a time. Scaling up moves some series to the newcomer, so for a few hours queries must ask both the old and new owners.

### How do you get p99 latency across 1,000 servers?

Not by averaging each server's p99. A quiet server with three slow requests counts as much as a busy one with a million fast ones.

Send **histograms**: counts per latency bucket. Counts add up across servers and time, and you read the percentile from the total.

```diagram
                 <100ms   <500ms   <1s   slower
server A            900       80    15        5
server B             40       20    30       10
summed              940      100    45       15
p99 is sample 1,089 of 1,100, so it falls in the slower bucket
```

The answer is only as fine as the buckets. If your target is 300 ms and the edges are 100 and 500, you cannot tell whether you met it. Put edges at your targets. Sketches such as DDSketch, or native histograms, give accurate tails without choosing boundaries in advance.

Each classic bucket is its own series, so 12 buckets cost 14 series with the sum and count. Across labels this is often the biggest cardinality source. Changing bucket edges is also disruptive, since old and new buckets do not add up cleanly across a rollout. Never compute a percentile per region and then combine them. Add the bucket counts first, at whatever level you are asking about.

### How does a one-year query stay fast?

**The obvious approach** reads raw points. A year at 10 seconds is 3 million points per series, to draw a chart perhaps 1,000 pixels wide.

**Instead**, the compactor writes 1-minute, 1-hour and 1-day rollups, and the querier picks the coarsest one no coarser than the chart's step. A 30 day chart has a step of about 43 minutes, so it reads the 1-minute tier. A 90 day chart, at about 2 hours, reads hourly.

Store **min, max, sum and count**, not just the average. You can combine those correctly later, and max keeps the spike that an average hides. Counters need one more thing: a restarted process starts again from zero, so the rollup must keep a reset-corrected running value, or the rate over that hour comes out wrong.

The query frontend splits a long range into days, runs them in parallel and caches finished days. Do not cache the newest window, which is still changing.

**What breaks:** the rollup job falls behind. Fall back to finer data for the missing interval and accept a slower query. See [aggregation over time](/system-design/playbooks/event-time-and-aggregation). Late backfilled points can also land in a range already rolled up, so the builder must revisit recent blocks rather than marking them done forever.

### How does a query find the right series?

Scanning every series name for matching labels means 100 million comparisons. Use an [inverted index](/system-design/core-concepts/40-search-and-inverted-index-fundamentals) instead:

```
service=api  -> [3, 8, 12, 40, 77]
status=500   -> [8, 19, 40]
both         -> [8, 40]        walk the two sorted lists together
```

Then read chunks for only those series. Note what the hash placement costs you: series are spread by **all** their labels, so a query for `service=api` cannot know which ingesters hold matches and must ask all of the tenant's.

A matcher such as `path=~".*"` touches almost everything. Cap the series, points and time range a single query may use, and fail it with a clear message. Old blocks live in object storage, so the store gateway keeps their indexes cached locally and fetches only the chunk ranges it needs. A restarted gateway with a cold cache is slow, so replicate block ownership between gateways. Recording rules take the pressure off the worst queries by computing a popular aggregate once a minute and saving it as a new, much smaller series.

### What breaks, and what happens next?

| Failure | What users see | How you recover |
|---|---|---|
| One ingester dies | Nothing | Replay the log, others serve |
| Object storage down | Old queries fail, recent ones work | Ingesters keep blocks on disk and retry uploads, so watch disk space |
| Compactor stops | Long queries slow down | Restart. It rebuilds from blocks |
| Tenant floods writes | Only that tenant gets 429 | Per-tenant limits |
| Heavy query | Its author waits or gets an error | Query limits and per-tenant queues |
| Whole region lost | A gap, then no monitoring | An outside check, and a second region for critical alerts |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Three replicas, two must confirm | Survives a node | Triple memory |
| 10-second points | Ten times less data | Short gauge spikes vanish unless you also send a max |
| Object storage | Cheap, durable history | Slower cold queries |
| Rollups | Fast long ranges | Extra storage and lost detail |
| Strict series limits | A healthy cluster | Some useful data refused |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Put the metrics in a SQL table" | Name the series, the label index and compression |
| "It is only a few bytes per point" | Memory per series is the limit |
| "Average the p99s" | Merge histograms, then take the percentile |
| "Keep everything at full detail" | Downsample, and say the retention per tier |
| "Add Kafka" with no reason | Say what it buffers that the agent cannot |

**How deep to go:** with one to two years of experience, agents, partitioned ingestion, time-based storage and downsampling are enough. Senior candidates raise cardinality, histograms and tenant isolation unprompted.

## 60-second recall

- **Sizing:** 100M series, so memory first.
- **Write:** agent, distributor, three ingesters, two confirm.
- **Store:** memory and log, then blocks in object storage.
- **Query:** label index, recent plus old, right resolution.
- **Percentiles:** merge histograms.
- **Safety:** per-tenant series and query limits.

:::depth Senior | Why does a sample fit in 1.5 bytes? | Neighbouring points are nearly identical.
Timestamps arrive at a regular interval, so store the change in the interval (delta of delta), which is usually zero and takes one bit. Values often repeat or change slightly, so store the XOR with the previous value and only the bits that differ. A point is 16 bytes raw, an 8 byte time and an 8 byte value.

This is the idea behind Facebook's Gorilla. The 1.5 bytes is typical, not promised: noisy floating-point values compress far worse, and at 4 bytes each your storage budget is nearly three times larger.

It also explains why series churn is expensive. A deploy that replaces 10,000 pods creates new series with short, badly compressed chunks and fresh index entries, even when the number of live series looks flat. Keep labels that change on every deploy, such as a full image hash, off your high-volume metrics. If a build identifier is needed, put it on one small info metric and join at query time.
:::

:::depth Senior | Should Kafka sit in the write path? | It trades simplicity for a shock absorber.
With Kafka between distributors and ingesters, a write succeeds when the log has it, and ingesters consume at their own pace. Ingester restarts and slowdowns stop affecting writers, and newer versions of systems such as Mimir work this way.

The price is another large system, and recent queries are only as fresh as consumer lag. Rule evaluation can then fire on stale data, so expose the lag and let alerts know about it.

Choose one acknowledgement point. Running a direct path normally and a Kafka path in emergencies means two durability stories and a risky switch at the worst moment. Whichever you pick, size retention for your longest expected outage plus the catch-up time. Six hours of 10M points at 16 bytes is about 3.5 TB before compression and replication. Also size the consumers to drain a backlog far faster than it arrives, or recovery never finishes. Decide this early, because migrating a live write path later is slow work.
:::

:::depth Senior | Alerts when data is missing | "No data" must not look like "all good".
A rule such as "error rate above 1%" stays quiet if the service stops reporting. Add an explicit rule for absent series on anything critical, and compare the hosts reporting with the hosts you expect.

Require the condition to hold for a few minutes before firing, and evaluate slightly behind real time so late points are counted. A rule that reads a partial minute sees half the errors and half the requests, or worse, only one of them.

Keep rule evaluation on separate capacity from dashboards, because a heavy dashboard during an incident must not delay the alert about that incident. Precompute expensive expressions with recording rules. Something outside this system must notice if the evaluator itself stops. An always-firing test alert that an external service expects is the simplest way to do that. A missing alert is found only when someone asks why nothing fired. Test that path, not only the rules.
:::

:::depth Staff | Keeping tenants apart | A shared cluster fails together unless you partition the blast.
Give each tenant limits on series, ingest rate, query concurrency and points read. Queue queries fairly per tenant so one heavy user waits alone.

**Shuffle sharding** assigns each tenant a random subset of ingesters and queriers. With 200 ingesters and subsets of 12, two tenants rarely share more than a couple of members. A tenant that crashes its subset therefore leaves most others with enough healthy replicas. It also shrinks query fan-out from 200 nodes to 12.

Small subsets isolate better but balance worse, and a very large tenant needs a large one. Growing a subset needs care, since queries must still reach the ingesters that held a series an hour ago. Watch series count, rejected samples and head memory per tenant, since the first warning is usually growth, not failure. Apply query limits to rule evaluation too, or one tenant's expensive rule delays everyone's alerts. Publish each tenant's usage against its limits, so teams fix growth before they hit the wall.
:::
