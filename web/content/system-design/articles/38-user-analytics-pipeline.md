Collecting clicks sounds simple. But you are asked for two things that fight each other: a live counter that is at most a minute old, and reports that are correct even though phones send yesterday's events today.

> **The answer in 30 seconds.** SDKs send events in batches. Stateless collectors confirm only after Kafka has them. From Kafka, a stream job keeps live counts in Redis, while a writer stores everything as Parquet in object storage. An hourly batch job removes duplicates, builds sessions and loads ClickHouse for reports.

## Functional requirements

1. Web and mobile SDKs send page views, clicks and custom events.
2. Show live active users and top pages for each site.
3. Report historical traffic, sessions, funnels and retention, filtered by dimensions.
4. Delete a person's data on request.

**Out of scope:** A/B testing, session replay, ad attribution and machine learning.

**Ask before designing:** how many events a second, how fresh and how exact must each screen be, and how late can an event arrive and still count?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Ingest latency | Confirmed in under 50 ms at p99 | Append to a log, process later |
| Durability | No confirmed event is lost when a machine fails | A replicated log before the reply |
| Live freshness | Under 1 minute, approximate is fine | Stream processing |
| Report accuracy | Late and duplicate events corrected | A batch pass over stored raw events |
| Query latency | Under 2 seconds at p99 | A columnar store |
| Isolation | One busy site cannot slow the others | Quotas and hot-key splitting |

## Capacity estimates

Take 100 billion events a day at 500 bytes, peaking at three times the average. Assume Parquet compresses them 5 times and ClickHouse 10 times.

| Estimate | Working | So what |
|---|---|---|
| Event rate | 100B / 86,400 = 1.2M per second, 3.6M peak | Nothing may write to a database per event |
| Requests | About 10 events per batch, so 120K per second | A modest fleet of stateless collectors |
| Bandwidth | 600 MB per second, 1.8 GB at peak | Kafka with many partitions, about 128 |
| Kafka retention | 600 MB × 3 days = 155 TB, 467 TB with 3 copies | Keep days in Kafka, not months |
| Raw storage | 50 TB a day, 4.5 PB for 90 days, 0.9 PB as Parquet | Object storage holds the history |
| Report store | 4.5 PB / 10 = 450 TB per replica | ClickHouse is sharded, and old detail is rolled up |

Say this aloud: **keep the raw events cheaply, and serve queries from a smaller, derived copy.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Event | `event_id`, client, type, event time, properties. **The truth** is the lake copy | `(site_id, event_id)`. Lake files by date and hour |
| Session | A client's events with gaps under 30 minutes | `(site_id, client_id, start)` |
| Live aggregate | Counts, top pages, unique sketch per minute | `(site_id, minute)` in Redis |
| Report row | Deduplicated events and rollups | ClickHouse: by day, sorted by `(site_id, date, client, time)` |
| Deletion request | Who to erase and how far it has got | Request ID |

```
Object storage
  raw/   arrival_date=/hour=/   appended as received
  clean/ event_date=/hour=/     deduplicated, rewritten by batch
Redis (rebuildable, expires in about an hour)
  users:{site}:{minute}         HyperLogLog
  pages:{site}:{minute}         sorted set of url -> views
ClickHouse
  events    partition by day, order by (site_id, event_date, client_id, ts)
  sessions, daily rollups       partition by day, replaced by batch
```

Two layouts of the same events matter. `raw` is organised by when data **arrived**, so a finished hour never changes. `clean` is organised by when things **happened**, which is what reports ask about.

## API design

```
POST /v1/collect                   { siteKey, events: [{eventId, clientId, type, ts, ...}] } -> 204
GET  /v1/sites/{id}/realtime
GET  /v1/sites/{id}/reports?metric=&from=&to=&groupBy=
POST /v1/privacy/deletions         { siteId, clientId } -> 202
```

The SDK creates `eventId` and `ts` once and reuses both on every retry. An overloaded collector answers 503 with `Retry-After`, never a false 204.

## High-level design

### One pipeline or two?

| | Stream only | Stream plus batch |
|---|---|---|
| Code paths | One | Two that must agree |
| Very late events | Need long-lived state and rewriting results | The next batch run picks them up |
| Sessions and funnels | Harder | Straightforward SQL-style jobs |
| Choose it for | Counters and dashboards, small teams | Billing-grade or session-heavy reports |

**My advice:** run both here. The stream answers "what is happening now" and the batch answers "what happened". Label recent numbers as provisional. If the product only needs counters, drop the batch job.

> Background: [Stream Processing](/system-design/core-concepts/20-stream-processing-basics).

### Draw this

```board
group green Live path: flink redis
group blue Report path: writer lake spark ch

sdk [0,0] white: Browser and app SDKs | batch, retry, sendBeacon
collector [1,0] blue: Collectors | consent, bot filter | 204 after Kafka has it
kafka [2,0] purple: Kafka | keyed by site_id | 3 days kept
writer [3,0] white: Lake writer | rolls large files
flink [2,1] blue: Stream job | dedup and 1 min windows
lake [3,1] yellow: Parquet lake | raw events, replayable
redis [2,2] yellow: Redis | live counts, top pages
spark [3,2] blue: Hourly batch | dedup, sessions, funnels
viewer [0,3] white: Dashboard user
query [1,3] white: Query API
ch [3,3] yellow: ClickHouse | reports

sdk -> collector
collector -> kafka
kafka ..> writer
writer -> lake
kafka ..> flink
flink -> redis
lake ..> spark
spark -> ch
viewer -> query
query -> redis
query -> ch
```

Build it in this order:

1. **Collector and log:** never lose an event.
2. **Lake:** keep everything, cheaply.
3. **Batch into ClickHouse:** correct reports.
4. **Stream job:** live numbers on top.

### One page view, end to end

1. The SDK records the view with a new `eventId` and its own clock time, and queues it.
2. A few seconds later it sends a batch of ten.
3. A collector checks the site key and consent, adds country and device, stamps the receive time and appends to Kafka. Then it answers 204.
4. Within seconds the stream job adds the visitor to this minute's sketch and the URL to this minute's top pages.
5. The lake writer adds the event to the current arrival-hour file, and commits its offset once the file is safely stored.
6. Five minutes after the hour, the batch job moves it into the clean data, assigns it to a session and loads ClickHouse.

## Deep dives

### How do you take 1.2 million events a second?

**The obvious approach** inserts each event into a database as it arrives. At 1.2 million a second, with indexes, that fails on the first day, and every database hiccup loses data.

**Instead**, make the edge do very little. The collector validates, filters, appends to Kafka with acknowledgement from the in-sync replicas, and replies. It looks up location and device from files held in memory, so no request waits on another service. It replies 204 only when every event in the batch is acknowledged. Otherwise the client resends the whole batch and duplicates are removed later.

The trap is enriching too destructively. A parser bug is then baked into the only copy. Keep the raw user agent string beside the parsed fields so you can parse it again. Drop the IP address after the location lookup, and accept that location cannot be recomputed. Cap the size of each event and the number of custom properties, or one customer's debug blob becomes everyone's storage bill. Reject unknown shapes into a side topic so the customer can be told why.

**What fails next:** Kafka slows and requests pile up in collector memory until the process dies, losing all of them. Cap appends in flight, answer 503 above the cap, and shed low-value events such as mouse movement first. The site key sits in public page source, so anyone can send junk with it. Enforce per-site and per-address quotas.

> See [Backpressure](/system-design/core-concepts/37-backpressure-and-load-shedding).

### How do you handle duplicates?

Retries and consumer restarts both repeat events. **The obvious approach** remembers every ID forever. At 100 billion a day that is impossible in memory.

**Instead**, remove them by `(site_id, event_id)` in two places with different jobs.

The stream job remembers IDs for 10 minutes: 1.2M × 600 is 720 million keys, about 36 GB of state at 50 bytes each. That catches quick retries only. A phone retrying hours later, or a three-day Kafka replay, gets past it.

The batch job makes reports right, using one fact: a retry carries the **same client timestamp**. Partition `clean` by that untouched value, and both copies land in the same hour, however late the second arrives.

```
for each event hour touched by newly arrived raw files:
    merge new rows into clean[hour] on (site_id, event_id)
    insert only the rows not already there
```

So deduplication never has to search all of history. Two copies inside one batch are collapsed before the merge. Only one job writes a given hour at a time, otherwise two runs can both find the row missing and insert it twice. Keeping the stream's memory short is a choice you should [state out loud](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

The load into ClickHouse can repeat too, if a job dies halfway. Give each load a stable `insert_deduplication_token`, which ClickHouse honours only for recent inserts. For an older repeat, rebuild that day's partition in a staging table and swap it in.

### What do you do with late events?

There are two clocks: when it **happened** and when you **got it**. Live counters use the collector's receive time and never wait. Reports use event time.

**The obvious approach** closes each hour once and adds up whatever was there. A phone that was offline on a flight is then missing from yesterday forever, or lands in today.

**Instead**, each batch run reads what is new in `raw`, finds which event hours it touches, and recomputes them. It **replaces** results rather than adding to them, so running twice is harmless.

A session ends after 30 minutes of silence, so it can cross an hour boundary. Read the neighbouring hours and stitch:

```
new_session = ts - previous ts for this client > 30 minutes, or no previous
session_no  = running total of new_session, ordered by ts
```

A late event can merge two sessions into one or move a session's start, so delete and rewrite all sessions for that client in the affected range. A daily run catches what arrived later still. Publish a cut-off, say 3 days, after which late events are stored but do not change reports.

```diagram
                 happened            arrived            batch run that counts it
normal event     10:02  -----------> 10:02  ----------> 11:05 builds hour 10
phone offline    10:40  -----------> 15:10  ----------> 16:05 rebuilds hour 10
```

**What breaks:** device clocks can be days or years wrong. Compare the client's send time with your receive time to estimate the skew, or reject absurd values. Store the corrected time in a **separate** column for reports. Overwriting the original would give two retries different times and break deduplication. More in [event time and aggregation](/system-design/playbooks/event-time-and-aggregation).

### How do you count unique users live?

**The obvious approach** keeps a set of IDs per site. A site with 10 million visitors at 40 bytes each needs 400 MB for one window.

**Instead**, use **HyperLogLog**: at most about 12 KB per counter with roughly 0.81% standard error. Keep one per site per minute. "Active in the last 5 minutes" is the merge of five:

```
PFADD  users:{site42}:1207  client9
PFCOUNT users:{site42}:1203 ... users:{site42}:1207
```

You cannot simply add the counts, because the same person appears in several minutes. Worst case, 50,000 sites × 12 KB is 600 MB per minute kept, or 36 GB for an hour. Small sites use far less.

**The trap** is what a restart does. The stream job resumes from its last checkpoint and reprocesses some events. `PFADD` of the same ID changes nothing, but `INCR` of page views counts them again. So the job keeps counts in its own checkpointed state and writes the **total** for each minute. Bucket by receive time, not by the job's clock, or a replay after an outage shows a huge false spike right now.

### One customer sends half the traffic. What breaks?

Keying by `site_id` puts a site in one partition, and one consumer cannot keep up. Fair share here is under 5 MB a second per partition.

For a site above, say, 10 MB a second, key by `site_id` plus `hash(client_id) % 8`. Keeping one client together preserves their order. Totals now need a second stage that merges the 8 partial results: counts add, sketches merge, and top pages combine the partial counts before ranking.

Merging only each part's top 10 can miss a page that is eleventh everywhere. Pass a longer list, such as the top 100, to the second stage.

**What fails next** is the report store, where the same site dominates one shard. Shard large sites by client hash there too. Also give each site a query limit, or the biggest customer's dashboard slows everyone's reports. See the [Flink guide](/system-design/technologies/flink-for-event-time-state).

### What breaks, and what happens next?

| Failure | What the customer sees | How you recover |
|---|---|---|
| Collector dies | Nothing | SDKs retry unconfirmed batches |
| Kafka unavailable | New data is delayed | 503, and SDKs buffer within their storage limit |
| Stream job down | Live numbers freeze | Restart from checkpoint, and show the age of the data |
| Batch job fails | Reports are stale | Rerun the hour. It replaces its own output |
| Bad deploy corrupts data | Wrong reports | Recompute from `raw` with fixed code |
| ClickHouse shard down | Slow or failed queries | Read the replica, or reload from the lake |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Confirm after Kafka | Nothing confirmed is lost | A few milliseconds |
| Stream plus batch | Fresh and correct | Two codebases with two answers |
| HyperLogLog | Tiny, mergeable counters | About 1% error |
| Short stream dedup | Small state | Live counts include late retries |
| Columnar store | Fast scans, good compression | Deletes and updates are expensive |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Write each event to the database" | Append to a log, load in batches |
| "Kafka gives us exactly once" | Phones retry, so deduplicate by event ID |
| "Use a 30 minute session window and done" | Say what happens to an event that arrives a day late |
| "Count users with a set" | A sketch, and say the error |
| "Partition by site ID" | Name the hot site and how you split it |

**How deep to go:** with one to two years of experience, a durable ingest path, stored raw data and a separate query store is strong. Senior candidates raise late data, skew and erasure unprompted.

## 60-second recall

- **Ingest:** batch, append to Kafka, then 204.
- **Live:** stream job to Redis, write totals, approximate.
- **Truth:** Parquet in object storage, by arrival hour.
- **Reports:** hourly batch into ClickHouse, replacing results.
- **Duplicates:** event ID, short in stream, by event hour in batch.
- **Late data:** recompute the hours it touches.

:::depth Senior | How do you erase one person from immutable files? | Hiding a row is not deleting it.
Record the request, then immediately exclude that client from queries. That is only the first half.

Physically, delete the rows in ClickHouse and rewrite every Parquet file containing them, in both `raw` and `clean`. A table format such as Iceberg or Delta tracks which files to rewrite. Its old snapshots still point at the old files, so expire them too, or the data is still there.

Batch requests daily, since each rewrite is expensive, and finish within your legal deadline. Kafka copies expire after 3 days. A later replay or recompute must consult the deletion list, or it brings the person back. Do not forget derived tables, exports and backups. Pseudonymous IDs with a separate, deletable mapping make all of this cheaper. Keep proof of completion for each request, with the files rewritten and the time, because an auditor will ask. Test it with a fake person: create events, request erasure and search every store.
:::

:::depth Senior | How do funnels work at this size? | Order matters, so plain counting is not enough.
"Viewed product, then added to cart, then paid within a day" needs each user's events in time order.

ClickHouse has `windowFunnel` for this: group by client, find how far each got inside the window, then count clients per step. Sorting data by site, date and client prunes most of the table. If a site is split across shards, shard by client hash so one journey stays on one machine.

For the few funnels everyone opens, precompute them in the batch job. Ad hoc funnels over months can sample by a hash of the client ID, which keeps whole journeys together, and report that the result is sampled. Sampling random events instead would break every journey and understate conversion badly. Say too what happens at the edges: a journey that starts near midnight or near the end of the range needs events from outside it, so read one conversion window further than the report asks for. State how long after the entry event a late conversion still counts, because changing that window changes every funnel number.
:::

:::depth Senior | Small files and storage cost | The lake gets slow long before it gets big.
A writer that flushes every minute for 128 partitions makes about 184,000 files a day, and query engines spend their time opening them. Roll files by size or a few minutes, then compact nightly into files of 128 to 256 MB.

Sort within files by site so readers can skip most blocks. Move raw data older than a few weeks to colder storage, and remember that cold tiers charge for retrieval, which hurts during a reprocessing run.

Keep daily rollups for years, since they are tiny next to raw events. Unique counts cannot be re-added from daily totals, so store the sketch in the rollup, not only the number. A site's monthly unique visitor figure is then a merge of 30 sketches, not a scan of a month of raw events. See [storage types](/system-design/core-concepts/21-storage-types-block-file-object). Watch the average file size per partition and alert when it falls. Both cost little compared with the queries they save.
:::

:::depth Staff | Reprocessing after a bug | The lake is what makes mistakes recoverable.
Version the transformation code. Run the fixed version over the affected hours into new tables or partitions, compare totals with the old ones, then swap. Never patch the live tables in place.

Reprocessing competes with the hourly job for compute, so give it its own capacity. A week of data is 350 TB raw. At an assumed 10 GB a second of processing, that is about 10 hours, so measure your real rate before promising a date.

Tell customers that past numbers moved and why. The one thing you cannot reprocess is data you never captured or deliberately threw away, such as the IP address. That is the argument for keeping raw inputs where privacy rules allow it. Keep the old output until the new one has been checked, so a bad fix can be undone by switching back. Record the code version on every output partition. Rehearse one on a single day of data.
:::
