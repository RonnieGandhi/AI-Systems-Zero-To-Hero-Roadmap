"How many clicks per minute?" sounds trivial until events arrive late, arrive twice or arrive while your processor is restarting. Stream aggregation is how you keep running totals that stay right anyway.

> **The answer in 30 seconds.** Start with a query or a batch job. Stream only when results must be seconds old. Then group by the time the event happened, decide how long to wait for late events, checkpoint the processor's state and write results so that replaying them does not count twice.

## The problem

An ad platform receives 100,000 click events a second and wants clicks per campaign per minute.

```
100,000 events/s x 200 bytes = 20 MB/s, about 1.7 TB a day
```

Recomputing totals from raw events on every dashboard refresh is hopeless. But computing them as events flow raises questions that a query never did:

- A phone was offline and sends a 10:00 click at 10:07. Which minute gets it?
- The same click is sent twice. Is it counted once?
- The processor crashes. Where does it resume, and what happens to half-built totals?
- One campaign takes half of all traffic. Which machine can keep up?

## Solutions, simplest first

### 1. Query the raw data

```sql
SELECT campaign_id, date_trunc('minute', occurred_at) AS minute, count(*)
FROM clicks
WHERE occurred_at >= now() - interval '1 hour'
GROUP BY 1, 2;
```

Always correct for whatever has arrived, and late events appear by themselves. A column store can scan billions of rows quickly, so do not dismiss this. See [analytical stores](/system-design/technologies/partitioned-and-analytical-stores).

**Move on when** many dashboards repeat the same heavy scan.

### 2. Update a counter on each event

```sql
INSERT INTO clicks_per_minute (campaign_id, minute, n)
VALUES (7, '2026-03-01 10:00', 1)
ON CONFLICT (campaign_id, minute)
DO UPDATE SET n = clicks_per_minute.n + 1;
```

Reads become trivial. Every event is now a database write, a popular campaign becomes one hot row, and a retried event counts twice. Batching in the application helps and loses whatever is in memory on a crash.

### 3. Batch jobs

Every hour, recompute the last few hours from raw events and overwrite those totals. It is simple, naturally repeatable and absorbs late data by recomputing. The result is as old as the schedule. For billing and reporting this is often the right answer.

**Move on when** the business needs results within seconds, such as fraud blocking or live budget pacing.

### 4. A stream processor with windows

Events go to a partitioned log. A processor keeps counts in memory, or on local disk, for each key and time window, and emits them.

```board
title: Streaming counts with a batch safety net
src [0,0] white: Producers | event id, occurred time
log [1,0] purple: Event log | keyed by campaign
proc [2,0] blue: Stream processor | windows, dedup, watermark
serve [3,0] yellow: Serving store | upsert by key and window
ckpt [2,1] green: Checkpoints | state plus log offsets
raw [1,1] yellow: Raw event archive | keeps everything
batch [2,2] white: Batch recompute | corrects totals

src -> log
log -> proc
proc -> serve
proc ..> ckpt: snapshot
log ..> raw
raw -> batch
batch -> serve: overwrite
```

[Flink](/system-design/technologies/flink-for-event-time-state) is the usual name here. A plain Kafka consumer with a state store works for simpler cases. [Stream processing basics](/system-design/core-concepts/20-stream-processing-basics) introduces the parts.

### Pick the window

| Window | Question it answers | State to remember |
|---|---|---|
| Tumbling | Clicks in each minute | One total per key per window |
| Sliding | Failed logins in the last 5 minutes, checked every minute | Each event belongs to 5 windows |
| Session | How long was this visit, ending after 30 idle minutes | Windows grow, and a late event can merge two |
| No window | Is this vehicle inside the zone | Last known state per key until it ends |

## Hard parts

### Which time, and when is a window done

**Event time** is when it happened. **Processing time** is when you saw it. After an outage, processing time puts an hour of clicks into one minute. Use event time for anything a user will read.

With event time you never know for certain that a minute is complete. A **watermark** is the processor's estimate, for example "the newest event time seen minus 30 seconds". When the watermark passes 10:01, the 10:00 window is emitted.

```diagram
arrival order:   10:00:50   10:01:10   10:00:55   10:01:35   10:00:40
watermark:       10:00:20   10:00:40   10:00:40   10:01:05   10:01:05
                                          |          |          |
                                     counted in   10:00 is   too late,
                                     10:00        emitted    needs a rule
```

For events behind the watermark, choose:

- **Allowed lateness:** keep the window a while longer and emit a corrected total.
- **Side output:** store them separately and let a batch job fold them in.
- **Drop:** acceptable for a trend graph, never for billing. Count what you drop.

A longer wait means more complete results, later, with more state. One source can also hold everything back: if the watermark is the minimum across partitions, an idle partition stalls it unless marked idle.

Do not trust device clocks blindly. Record the server receive time too, and reject timestamps far in the future, which would push the watermark ahead and make normal events look late.

### Duplicates

Producers retry, so give each event an id at the source. Keep seen ids for as long as a duplicate can plausibly arrive.

```
100,000 events/s x 3,600 s = 360 million ids an hour
at about 50 bytes each     = about 18 GB of state per hour kept
```

So bound it, for example to one hour, and let the batch recompute catch older repeats.

### Surviving a crash

A checkpoint saves the processor's state together with the log position it corresponds to. After a failure, restore both and replay from there. State and input line up, so nothing is counted twice **inside the processor**.

The output is another matter. Results written after the last checkpoint are written again during replay. Two safe sinks:

- **Upsert the full value** keyed by `(campaign, window_start)`. Writing 4,210 twice is harmless. Adding 4,210 twice is not.
- **Transactional sink** that commits output only when the checkpoint completes. Readers can wait up to about one checkpoint interval to see results.

An email or a charge triggered by the stream is covered by neither. It needs its own idempotency key.

### Hot keys and top lists

Partitioning by campaign sends the biggest campaign to one worker. Split its key into `campaign#0` to `campaign#15`, count each, then add the parts in a second step. This is safe because counts can be added in any order. It is not safe for a state machine where order changes the result, such as reserving a seat.

For a top 10, partition by item, find each partition's top 10, then merge. This is correct only if all events for one item reach the same partition. If you salted the item, combine its parts **before** ranking, or a heavy item can miss every local list.

### When exact is too expensive

| Need | Structure | Error |
|---|---|---|
| Distinct visitors | HyperLogLog, about 12 KB | Around 1% |
| Frequency of many items | Count-Min Sketch | Can overcount, never undercounts |
| Heavy hitters | Sketch plus a small heap | May misorder near the cut-off |
| Membership | [Bloom filter](/system-design/core-concepts/26-bloom-filter) | False positives |

Money stays in an exact ledger. A [trending topics](/system-design/problems/43-trending-topics) list can accept approximate candidates and count only the finalists exactly.

### Silence is not an event

"Alert when a driver stays in a zone for 10 minutes" must fire even if no further event arrives. Set a timer in durable processor state, or schedule a [delayed job](/system-design/playbooks/durable-work-and-scheduling). A cache key that quietly expires notifies nobody reliably. See [geofencing](/system-design/problems/55-geofencing-service).

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Query raw data | Exactness and flexibility | Read cost that grows with volume |
| Counter per event | Cheap reads | Write load and duplicate counts |
| Batch | Simple and repeatable | Freshness |
| Streaming | Results in seconds | State, watermarks and operations |
| Sketches | Small fixed memory | Exact answers |

Many real systems run a fast approximate path and a slower exact one that overwrites it. Say which number users see and when it becomes final. The [analytics pipeline](/system-design/problems/38-user-analytics-pipeline) and [metrics aggregation](/system-design/problems/39-distributed-metrics-aggregation) designs show this.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Kafka and Flink, so it is real time" | State the freshness needed and why batch is not enough |
| "Count per minute" | Minute of occurrence or of arrival |
| "The watermark means the window is complete" | It is an estimate, and here is what happens to later events |
| "Flink gives exactly-once" | For its state. Say how the sink handles replay |
| "Shard the hot key" | Only for work that can be merged in any order |

## 60-second recall

- **Ladder:** query, counter, batch, stream.
- **Time:** event time, watermark, a stated late-event rule.
- **Windows:** tumbling, sliding, session, or plain state per key.
- **Replay:** checkpoint state with offsets, upsert full values.
- **Skew:** split, aggregate, merge, then rank.
- **Truth:** keep raw events so you can recompute.
- **Line to remember:** decide when a number is final.

:::depth Senior | Changing the logic of a running job | New code meets old state.
Fixing a bug in a streaming job raises two questions: can the new version read the old checkpoint, and are the old results now wrong?

For compatible changes, take a savepoint, stop, deploy and restore. Stateful operators need stable identifiers, or the new job cannot match state to code. Changing a key or a window size usually makes old state meaningless.

If past results are wrong, run the new job from an earlier point in the log or from the raw archive into a new output table. Let it catch up, compare the two and switch readers. Never add a replay's counts onto the existing totals.

Replay speed matters. To reprocess 7 days in one day, the job needs seven times its normal throughput plus whatever live traffic still needs. Check partition count and sink capacity before promising a fast backfill.

A replayed job sees event time move far faster than normal, so anything based on wall clock time, such as a lookup against a current reference table, will produce different answers. Join against versioned reference data.
:::

:::depth Senior | Joining two streams | A join is state waiting for its partner.
To attribute a click to an ad impression, both must reach the same worker, so key both streams by impression id. The processor stores whichever arrives first and emits when the other appears.

That store cannot grow for ever. Bound it with a business rule such as "a click counts within 30 minutes of the impression", then expire entries when the watermark passes that bound. A click whose impression was already dropped is unmatched, so count those, because a rising number means lag on one stream or too tight a window.

Watermarks follow the slower input. If the impression stream stalls, the job holds clicks and state grows. Alert on the lag of each input, not only the total.

For enrichment with slowly changing data, such as campaign names or prices, do not call a database per event. Feed the table in as a change stream and keep a local copy, keyed and versioned, so the price applied is the one in force at event time.
:::

:::depth Staff | Reconciliation as a design element | The fast number needs an exact one to check it.
A streaming total can drift through dropped late events, a duplicate outside the dedup horizon or a bug. Without an independent calculation you will not know.

Archive raw events before processing, so the archive does not share the processor's mistakes. A daily batch recomputes the totals, compares them with the streamed ones and records the difference per key. Small differences are expected from lateness. A sudden jump is an incident.

Make the outcome explicit in the data: each total carries a status such as provisional or final, and the time it was last computed. Invoices and payouts read only final rows. Dashboards may show provisional ones with a label.

Corrections after finalisation should be new adjustment entries, not silent overwrites, because someone may already have been billed. This is the same discipline as a ledger, and the [ad click prediction](/system-design/problems/98-ad-click-prediction) world depends on it when the same events feed both money and models.
:::
