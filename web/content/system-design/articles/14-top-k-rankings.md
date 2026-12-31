"Show the top 100 apps" sounds like one SQL query. With a billion events a day, several time windows and a leaderboard per category and country, you cannot sort at read time, and the events you count include retries, late arrivals and fraud.

> **The answer in 30 seconds.** Stream events through Kafka into Flink, keep a count per item, and write ready-made top 100 lists to Redis every minute. Separately, recount each closed hour from the raw log, and use those exact numbers for history and corrections.

## Functional requirements

1. Count verified downloads and purchases.
2. Show the top 100 by category, country, time window and metric.
3. Show the rank of one item.
4. Answer "what was the top 100 on this date?"

**Out of scope:** the purchase flow itself, personalised recommendations and building the fraud model. Fraud results are an input.

**Ask before designing:** how stale may a board be, do people dispute or get paid on these ranks, and do you need the rank of any item or only those near the top?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Read latency | p99 under 50 ms | Lists are computed before the request |
| Freshness | Live boards under 5 minutes old | Stream processing, flushed each minute |
| Accuracy | Published history is exact | A batch recount from raw events |
| Ingest | 60K events per second at peak, none lost once accepted | A durable log before processing |
| Fairness | Fake events do not move a board for long | Raw events kept, weights can change |

## Capacity estimates

Take 5 million items, 1 billion events a day of 100 bytes, 50 categories, 20 countries, 5 time windows and 4 metrics.

| Estimate | Working | So what |
|---|---|---|
| Events | 1B / 86,400 = 12K per second, 60K peak | One Kafka topic handles it |
| Raw log | 100 GB a day, 7 days × 3 copies = 2.1 TB | Replay is affordable |
| Boards | 50 × 20 × 5 × 4 = 20,000 × 100 rows × 200 bytes = 400 MB | All boards fit in Redis |
| Live counters | 100M active combinations × 24 hourly values × 8 bytes = about 20 GB | Exact counting fits in stream state |

The 100 million is an assumption about how many item, country and metric combinations see traffic. The sentence to say aloud: **the boards are tiny and the counters are modest, so the hard part is being correct, not being big.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Event | Event id, item, user, type, country, time, fraud weight | Raw archive, partitioned by date and hour. The truth |
| Counter | Total for one item, metric, country and hour | Keyed state in the stream job |
| Board | Top 100 item ids and scores, with a time stamp | Redis sorted set `ranking:{category:country:window:metric}` |
| Hourly total | Exact count per item for a closed hour | Item and hour, written by batch |
| Snapshot | One board as it stood on a date | Board and date, never edited |

```
Kafka  ranking-events, key = item_id
       {event_id, item_id, user_id, type, country, occurred_at, amount}

stream state (checkpointed)
  (item_id, country, metric) -> 24 hourly counts, plus a sealed flag each

Redis (rebuildable)
  {board}:live    ZSET item_id -> score      board = category:country:window:metric
  {board}:ver     flush version, also the asOf time

raw_events    PK ((date, hour, bucket), event_id)        bucket = hash % 256
hourly_totals PK ((item_id, date), hour, country, metric) -> total
snapshots     PK ((board, date), rank) -> item_id, score
```

The 256 buckets stop one hour of events from becoming a single huge partition. At 60K per second an hour is 216 million events, or about 840K rows per bucket.

## API design

```
POST /v1/events   {eventId, itemId, userId, type,
                   country, occurredAt}  -> 202
GET  /v1/rankings?category=&country=&window=day&metric=
     -> {asOf, items: [{rank, itemId, score}]}
GET  /v1/items/{id}/rank?...   -> 37 or "100+"
GET  /v1/rankings/history?...&date=2026-11-30
```

Events come from your purchase and download services, not from the client, because a client can invent them. `202` means the event is safely in Kafka, not yet counted. A retry sends the same `eventId`. An item outside the list is "100+", since an exact rank for everything is a different and costlier feature.

## High-level design

### Stream, batch or both?

| | Batch only | Stream only | Stream plus batch |
|---|---|---|---|
| Freshness | Hours | Minutes | Minutes |
| Late events and fraud fixes | Easy, just rerun | Hard once a window closes | Easy, the batch corrects |
| Code to maintain | One path | One path | Two paths that must agree |
| Choose it for | Daily charts | Trending widgets | Charts that people dispute or that earn money |

**My advice:** both. Developers and sellers will challenge their rank, so you need numbers you can recompute. If the product only shows "trending now", stream alone is enough and you should say so.

> Windows and late data: [Stream Processing](/system-design/core-concepts/20-stream-processing-basics) and [Stream Aggregation](/system-design/playbooks/event-time-and-aggregation).

### Draw this

```board
group blue Live path: api kafka counter
group purple Exact path: archive spark

client [0,0] white: Purchase services | verified events only
api [1,0] blue: Event API | dedupe and rate limits | replies after Kafka ack
kafka [2,0] purple: ranking-events | keyed by item id
counter [3,0] blue: Flink counters | hourly totals per item | local top 100 per board

users [0,1] white: Users | read the charts
reader [1,1] blue: Ranking API | reads only
redis [2,1] yellow: Redis boards | one sorted set per board
merger [3,1] green: Board merger | merges partial lists | swaps whole board

history [1,3] yellow: Snapshots | by board and date
spark [3,2] blue: Hourly batch job | exact totals | removes fraud
archive [2,2] yellow: Raw event archive | by date and hour

client -> api
api -> kafka
kafka -> counter
counter -> merger
merger -> redis
users -> reader
reader -> redis
reader -> history
kafka ..> archive
archive -> spark
spark ..> history
spark ..> counter: exact hours
```

Build it up in this order:

1. **A counter table and `ORDER BY`:** fine until reads and writes grow.
2. **Too slow to read:** precompute boards into Redis.
3. **Too many writes:** count in a stream job keyed by item.
4. **Numbers disputed:** archive raw events and recount closed hours.

### One download, end to end

1. A user installs an app. The download service posts an event with a new `eventId`.
2. The event API checks limits and publishes to Kafka, keyed by item. It replies 202 after the broker acknowledges.
3. An archiver copies the event to the raw store.
4. The stream job adds it to that item's bucket for the hour it happened.
5. At the next flush, each worker sends its best 100 per board to the merger.
6. The merger writes the new board and swaps it in. The app's rank is now visible.
7. After the hour closes, the batch job recounts it from the archive and corrects the bucket.
8. After the day closes, a snapshot of each board is saved for history.

## Deep dives

### How do you accept an event without counting it twice?

**The obvious approach** marks the event id in Redis first and publishes only if the mark is new:

```
if SET seen:{eventId} NX:      -- first time
    publish to Kafka           -- what if this fails?
return 202
```

If the publish fails or times out, the caller retries, finds the mark and gets 202. The event was never stored, and you have just lost a sale.

**Instead**, set the mark only after Kafka has acknowledged:

```
if EXISTS seen:{eventId}: return 202
publish to Kafka, wait for all in-sync replicas    -- fails: return 503
SET seen:{eventId} EX 86400
return 202
```

A crash between the publish and the mark lets a retry publish a second copy. That is the right side to err on: a duplicate in the log can be removed later, a missing event cannot be recovered. The live count may be a fraction high until the batch job removes duplicates by `event_id`.

**What fails next:** if live boards must not show duplicates either, deduplicate inside the stream job with state keyed by event id and expired after a day. At 1 billion events and about 50 bytes each, that is another 50 GB of state, so buy it only if someone needs it.

### How do you get a global top 100 from parallel workers?

**The obvious approach** is one worker that holds every count and sorts. It cannot grow, and if it restarts every board stops.

**Instead**, partition by item id, so **all events for one item reach the same worker**. Each worker keeps a small min-heap of its best 100 per board. The merger combines those lists and takes the best 100.

```diagram
events for A, C --> worker 1:  A=900  C=400 --+
                                              +--> merger:  A=900  B=700  C=400
events for B, D --> worker 2:  B=700  D=100 --+
```

This is correct because an item's whole total lives in one place. An item in the global top 100 must be in the top 100 of its own worker.

A practical shape is to key by a slice of the item space, such as `hash(itemId) % 256`, and keep a map of items inside each slice:

```
on event: totals[item, country, metric].bucket[hour(occurredAt)] += weight

every 60 s, per slice:
  for each entry: sum the buckets inside each window
     offer (item, sum) to heap[category, country, metric, window], size 100
  emit (board, slice, list) for each board
merger: keep the latest list per slice; once all 256 are in, take the top 100
```

**The trap:** spreading one hot item over random workers to share load. Each holds a partial count, the item may miss every local list, and the merge is wrong. If one item is hot, pre-add its events for a second at the source, then send the subtotals to its single owner.

**What fails next:** the scan itself. 100 million entries every 60 seconds is about 1.7 million a second across the cluster. Add slices and workers, or flush long windows less often than the hourly ones.

### How do "last 24 hours" boards work?

**The obvious approach** keeps 24 overlapping windows and adds each event to all of them. That multiplies 60K writes a second by 24.

**Instead**, keep one total per item per hour. A day is the sum of 24 such buckets, so sliding forward means adding the newest and dropping the oldest. Each event touches one bucket, chosen by the time it happened, not the time it arrived.

An item can enter the list with **no new events**, because a rival's old hour fell out of the window. So the flush must compare all items' totals, not only the ones that just changed.

The current hour is partly filled, so the window covers between 23 and 24 hours. If that matters, use 5 minute buckets and pay for twelve times the state.

For weekly and monthly boards, do not hold every hour in the stream. The job adds closed days from the batch output to each item's live count before it picks the local top 100.

**What fails next:** events arrive late. A watermark says how far event time has safely advanced. An event behind it still updates its bucket while that bucket is open, and goes to a side output once it is sealed. The batch job picks it up.

### Exact counters or a Count-Min Sketch?

**The obvious approach** in interviews is to reach for a sketch at once. A Count-Min Sketch is a small grid of counters. Each event adds one in several rows, each chosen by a different hash. An item's estimate is the smallest of its cells.

```
add(item):      for row in 1..d: grid[row][h_row(item)] += 1
estimate(item): return min over rows of grid[row][h_row(item)]
```

| | Exact keyed state | Count-Min Sketch |
|---|---|---|
| Memory | Grows with the number of items | Fixed |
| Error | None | Only overcounts |
| Listing all items | Yes | No, it cannot enumerate them |

**Instead**, with 5 million known items, count exactly. 20 GB of state spread over a cluster is routine, and you avoid explaining why a seller's number is wrong. Reach for a sketch with a heap when the keys are unbounded, such as search terms or URLs. Its error can swap two items near position 100, so never publish sketch numbers as official history.

**What fails next** with exact counting: state for items nobody touches any more. Delete an entry when all its buckets are zero.

> Where this choice flips: [trending topics](/system-design/problems/43-trending-topics).

### How do you publish a board without showing half of it?

**The obvious approach** runs `ZINCRBY` on the live board for each event. A replay after a crash adds everything twice, and readers see a board mid-update.

**Instead**, write complete values to a temporary key and swap it over the live one:

```
-- one script, all keys share the hash tag {board}
if version <= GET {board}:ver: return          -- an older flush, ignore
DEL {board}:next
ZADD {board}:next score item ...               -- all 100 rows
RENAME {board}:next {board}:live
SET {board}:ver version
```

Readers see the old board or the new one. In a Redis Cluster the shared hash tag keeps the keys in one slot, which `RENAME` needs.

The version is the event time the flush covers. After a restart the job replays from its last checkpoint and recomputes older boards, and the script refuses them until it has caught up. Each response carries `asOf`. If the stream job lags, you serve a stale board and say how stale.

**What fails next:** Redis loses its data. Nothing is gone: the next flush writes every board again within a minute.

> [Redis](/system-design/technologies/redis-as-derived-state) explains why losing these boards is safe.

### How do you make the official numbers exact?

**The obvious approach** trusts the stream totals. But the API accepts retries, so the same event can be counted twice, late events miss sealed buckets and fraud is often found hours later.

**Instead**, an hourly job recounts one **closed** hour, about 42 million events or 4 GB on average:

```
events = raw rows with occurred_at inside the hour
         (read the partitions for that hour and the next few, for late arrivals)
events = one row per event_id
total  = SUM(fraud_weight) GROUP BY item_id, country, metric
```

Those totals are written to storage and fed back into the stream job, which **sets** the closed bucket to the exact value and seals it. Setting is safe to repeat, adding is not. Sealing matters too: a late event added afterwards would be counted twice.

The merger sees only partial top 100 lists, so it cannot do this correction itself. Keep a single writer of boards, so batch and stream never overwrite each other. Daily snapshots are cut after the day closes, with a grace period for late events.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Stream worker dies | Boards stop moving briefly | Restore the checkpoint and replay from its offsets |
| Stream job lags | Older `asOf` | Scale out, alert on lag |
| Event API times out | Nothing | The caller retries with the same `eventId` |
| Merger restarts | A skipped flush | Partial lists return at the next flush |
| Redis lost | Empty charts for up to a minute | The next flush rewrites them |
| Batch job late | The hour stays provisional | Rerun it, snapshots wait |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Precomputed boards | Very fast reads | Up to a few minutes of staleness |
| Partition by item | A merge that is correct | Skew when one item is hot |
| Hourly buckets | Cheap sliding windows | The window moves in steps |
| Batch recount | Exact, fraud-corrected history | A second code path |
| Exact counters | No estimation error | State that grows with items |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Run `GROUP BY` and sort on each request" | Precompute the boards |
| "Increment a Redis sorted set on every event" | Replays double count, so write totals from checkpointed state |
| "Count-Min Sketch solves top-K" | A sketch only estimates, and you still need a heap |
| "Flink is exactly once" | Its state is. Duplicate requests and external writes need their own handling |
| "Delete fraudulent events" | Keep the log, lower their weight and recompute |

**How deep to go:** with one to two years of experience, a stream job, precomputed boards in Redis and a clear merge is strong. Senior candidates are expected to discuss late events, sliding windows and reconciliation.

## 60-second recall

- **Flow:** event API, Kafka, Flink, merger, Redis.
- **Partition:** by item, then merge local top 100 lists.
- **Windows:** hourly buckets, rescan totals at flush.
- **Publish:** temporary key, version check, rename, never increment.
- **Truth:** raw log, recounted per closed hour.
- **Sizes:** 12K events a second, 400 MB of boards.
- **Line to remember:** approximate for the screen, exact for the record.

:::depth Senior | Sizing a sketch, if you use one | Width controls the error and depth controls the luck.
With `w` counters per row and `d` rows, the overcount is at most about `e / w` times the total number of events, with probability `1 - e^-d`.

For example, `w = 100,000` and `d = 5` costs 500,000 counters, about 4 MB with 8-byte values. After 1 billion events the bound is about 27,000, with over 99% confidence. That is fine if rank 100 has millions of events and useless if it has thousands.

The bound depends on total volume, so size each board and window from its own traffic. Real errors are usually far smaller, especially with skewed data, but measure before relying on that. Sliding a window needs one sketch per time pane, summed or subtracted.
:::

:::depth Senior | Late events and watermarks | Decide when an hour is finished.
Events carry the time they happened, and some arrive minutes later. The stream job advances a **watermark**, its belief that nothing older than this is still coming, and closes a bucket when the watermark passes it.

Allow a little lateness for live boards and update the bucket if something arrives within it. Anything later goes to a side output instead of being silently dropped. The batch job reads by event time from the archive, so it picks those up when the hour is recounted.

Run the hourly job after a delay, and be ready to rerun an hour. Say that "closed" is a policy, not a fact. A phone that was offline for two days can still send an event, so choose a cut-off after which history does not change.
:::

:::depth Senior | Trending is not the same as top | Rank by change, not by size.
A top-downloads board barely moves, because the biggest apps stay biggest. "Trending" compares recent activity with that item's own baseline, such as the last hour against the average hour over the past week.

Require a minimum volume, or an app going from 1 to 20 downloads wins. Add smoothing to the baseline so that new items do not divide by zero.

It reuses the same hourly buckets and only changes the score function. It is also easier to manipulate, so apply stricter fraud weights to it.
:::

:::depth Staff | Rank manipulation | Bought downloads are the normal case, not an edge case.
Deduplicate and rate limit per user, device and address at the API. That stops cheap attacks only.

Better signals arrive later: bursts from new accounts, installs that are never opened, many buyers sharing devices, refunds. A scoring job assigns a weight between 0 and 1 to events or accounts, and the batch recount applies it.

Because boards are derived from an untouched log, you can change the rules and recompute last week. Publish corrections openly inside the company, and keep the reason for each weight so a disputed developer can be answered.
:::

:::depth Staff | Ten times the traffic | The shuffle and skew hurt before the arithmetic does.
Adding more counters is cheap. Moving every event across the network to its item owner, with a few items taking most of the traffic, is what saturates first.

Pre-aggregate in the source tasks for a second or so before the shuffle. This shrinks hot items to a handful of subtotals. Set the Kafka partition count and the job's maximum parallelism with growth in mind. Adding partitions moves keys, and a new maximum parallelism cannot restore the old state.

Split independent regions into separate jobs if global boards are not needed in real time.
:::
