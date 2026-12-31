A stream processor computes answers over input that never ends. Because the input never ends, you have to say when an answer is ready, what happens to data that turns up late, and what gets repeated after a crash.

> **The answer in 30 seconds.** Group events by their own timestamp, not by arrival time, when the question is about when things happened. A watermark guesses when a window is complete, and late events need a stated policy. State is kept locally and checkpointed together with input positions, so a crash replays some input. Make the output idempotent or transactional. If minute-old or hour-old answers are fine, run a batch query instead.

## Why it matters

"Count failed payments per card in the last five minutes and block the card at ten" cannot be answered by scanning a database on every payment at scale. You keep a running result and update it as events arrive.

That running result is where the difficulty lives. A phone goes offline in a tunnel and uploads ten minutes of events at once. A worker dies holding a day of counters. A retry counts one payment twice. Throughput alone tells an interviewer nothing about any of these.

## How it works

```board
title: A checkpointed streaming job
src [0,0] purple: Event log | retains input | replayable by offset
map [1,0] white: Parse and key | keeps event time
win [2,0] green: Window operator | local keyed state | watermark and timers
sink [3,0] yellow: Result store | upsert by window
ckpt [2,1] yellow: Checkpoint storage | state and source offsets
late [3,1] red: Late-data output | repaired later

src -> map
map -> win
win -> sink
win ..> ckpt: snapshot
win !> late: too late
ckpt ..> src: rewind
```

### Two clocks

**Event time** is when something happened. **Processing time** is when your processor saw it. The gap between them is network delay, queue lag and offline devices.

| Question | Use |
|---|---|
| "How many requests are hitting us now?" | Processing time. Simple, and nothing is ever late |
| "How active was this user between 10:00 and 10:05?" | Event time, even if the data arrives at 10:20 |

For event time, carry the original timestamp and a unique event id through every enrichment step. Replace either and a replay cannot reproduce the answer.

### Windows

A window cuts an endless stream into finite pieces.

| Window | An event belongs to | State and output |
|---|---|---|
| Tumbling, 5 minutes | Exactly one: `[10:00, 10:05)` or `[10:05, 10:10)` | One result per active key per window |
| Sliding, 5 minutes every 1 minute | Five overlapping windows | More state and more updates, one result each minute |
| Session, 30 minute gap | A burst of activity, closed by silence | A late event can merge two sessions, so earlier output may need replacing |
| None (keyed state) | A running value per payment or vehicle | Expire it only when "no record" has a defined meaning |

Billing per minute is tumbling. "Payments in the last five minutes, checked each minute" is sliding. A taxi trip with explicit start and end events is a state machine, not a session window: do not let a quiet half hour end a trip.

### Watermarks

With event time, how do you know all of 10:00 to 10:05 has arrived? You do not. A **watermark** is the processor's working assumption: "I no longer expect events older than `W`".

A common rule is the largest timestamp seen minus an allowed skew. The operator takes the **minimum** across its input partitions, so one quiet partition can hold every window open. Idleness detection sets such a partition aside until it speaks again.

```text
key user-42, tumbling window [10:00, 10:05), skew 10 s

clock     watermark   what happens
10:05:04  10:04:50    window still open
10:05:20  10:05:10    watermark passes 10:05, first result is emitted
10:06:00  10:05:45    event stamped 10:04:58 arrives: late

with allowed lateness of 2 min  -> update the state, emit a correction
state already removed           -> send it to the late-data output
```

Two settings look alike and are different:

- **Skew** delays the first result.
- **Allowed lateness** keeps a window's state after the first result, so it can be revised.

Choose both from your measured delay distribution, state budget and what the product promises. Events later than both go to a side output, a durable dead letter store or a nightly reconciliation. Dropping them silently turns an approximate total into one that looks exact.

> To pick a window and correction policy step by step, see [event time and aggregation](/system-design/playbooks/event-time-and-aggregation).

### Revised results

If a window can be corrected, the destination has to understand revisions.

```sql
INSERT INTO metric (name, window_start, window_end, revision, value)
VALUES ($1, $2, $3, $4, $5)
ON CONFLICT (name, window_start, window_end)
DO UPDATE SET value = excluded.value, revision = excluded.revision
WHERE metric.revision < excluded.revision;
```

The revision number must be one that survives a restart, so keep it in the window state. An append-only feed cannot overwrite, so it needs a retraction or a marked correction. Several updates for one window are fine. Adding them together is double counting.

### State and recovery

A stateless filter can restart from the log with little care. A window operator also owns counters, timers, session state and dedup history. Engines keep this close to the computation, often in an embedded RocksDB. Local disk is not recovery: if the machine is gone, so is the state.

[Flink](/system-design/technologies/flink-for-event-time-state) recovers from **checkpoints**:

1. **Barriers** are injected into the input streams and flow with the data.
2. Each operator **snapshots its state** when the barrier reaches it, and writes it to durable storage. The source offsets belong to the same checkpoint.
3. After a failure, the **job** (or the affected pipeline region) restores the last completed checkpoint and its sources rewind to those offsets.
4. Records after that point are **processed again**.

State and offsets move together, so each record affects the **state** exactly once. The outside world is different. A transactional sink can join the checkpoint and publish only when it completes. An idempotent sink overwrites the same keys with the same values. A plain HTTP call may already have happened, and no checkpoint retracts an email or a card charge.

Kafka Streams draws the line differently: with `processing.guarantee=exactly_once_v2` (the default is at-least-once), input offsets, state changelog records and output are committed in one [Kafka transaction](/system-design/core-concepts/18-kafka-architecture-and-guarantees). Neither approach gives exactly-once effects in an arbitrary database. That needs [idempotent writes](/system-design/core-concepts/34-idempotency-and-exactly-once-effects) there.

### Sizing state

Events per second is only part of the answer.

```
input bytes/s  = events/s × event size
window state   ≈ active keys × open windows per key × bytes per entry × copies
catch-up time  = backlog / (capacity - arrival rate)

50,000 events/s × 500 B                         = 25 MB/s
2,000,000 users × 5 sliding panes × 100 B       = 1 GB per copy
30,000,000 event backlog / (80,000 - 50,000)/s  = 1,000 s
```

The middle line is what an event rate hides. Active keys, overlapping windows, timers and remembered event ids all cost memory and checkpoint bytes, and real serialised state is larger than the raw counter.

Keep exact state for money and state machines. Use approximate distinct counts or frequencies only when the answer is allowed to have error, and label it as an estimate.

### Parallelism and backpressure

State is partitioned by key, such as user or vehicle. Source parallelism is limited by the log's partitions, and keyed parallelism by how evenly keys spread. Adding workers cannot split one hot key.

For sums and counts, pre-aggregate locally or add a salt to the key and merge in a second step. Do not salt a per-user state machine, because you destroy the order it depends on.

A slow sink fills buffers, and the pressure travels back until the source stops reading. The backlog then sits safely in the log as lag instead of filling memory, but results get staler and recovery takes longer. Speed up the slow step or batch its writes. Bigger queues only postpone the same failure.

## Choosing and trade-offs

| Choice | How it runs | Fits | Cost or limit |
|---|---|---|---|
| Flink | A dedicated cluster | Complex event-time windows, joins, large state | A cluster and its state to operate |
| Kafka Streams | A library inside your JVM service | Kafka in and Kafka out, keyed transforms | Tied to Kafka. Your deployment owns the lifecycle |
| Spark Structured Streaming | Micro-batches on Spark | Analytics next to existing Spark jobs | Latency set by the batch interval in the usual mode, and different operator behaviour |
| Scheduled SQL | A query over stored events | Minute or hour old answers, easy backfill | Not live alerting |
| A consumer with a database upsert | Your own service | Simple counts or latest value per key | Windows, late data and recovery become your problem |

My advice: start at the bottom. Scheduled SQL or a simple consumer covers many dashboards. Move to a streaming engine when you need event-time windows, joins or large state.

Keep four jobs distinct on your diagram. The [log](/system-design/technologies/kafka-as-replayable-log) retains input, the processor computes and checkpoints, an [analytical store](/system-design/technologies/partitioned-and-analytical-stores) serves scans, and a cache serves hot results. One product name for all four hides where failures happen.

## Failure modes

| What breaks | What you see | Fix |
|---|---|---|
| A quiet partition | No windows close, output stops | Idleness detection |
| A device with a wrong clock | Watermark jumps ahead and good data looks late | Reject or cap future timestamps at ingestion |
| Checkpoints keep failing | Job looks healthy, replay after a crash grows | Alert on duration, consecutive failures and age of the last success |
| Poison record | One partition loops on restart | Bounded retry, then a side output you can inspect |
| State grows without bound | Memory and checkpoint times climb | Expiry on keyed state, limits on lateness |
| Replay after recovery | Duplicate alerts or inflated totals | Dedup by event id, upsert or transactional sink |

**Barriers and backpressure** interact. An operator with several inputs pauses the faster ones until the barrier arrives on the slowest, and a congested job slows barriers too. Unaligned checkpoints store the in-flight records instead of waiting, which finishes sooner under pressure but makes checkpoints larger.

### On real problems

A [fraud detection system](/system-design/problems/75-fraud-detection-system) keys activity by account and checks velocity over sliding windows, with dedup so retries do not inflate counts. The authorisation still has a deadline. If the stream is behind, apply the risk policy rather than wait for a watermark.

In [vehicle tracking](/system-design/problems/58-realtime-vehicle-tracking) and [ETA calculation](/system-design/problems/57-eta-calculation-service), a delayed GPS point belongs in the trail but must not replace a newer current position. Handling lateness is not always "put it back in the window".

The [analytics pipeline](/system-design/problems/38-user-analytics-pipeline) pairs live counters with durable history and batch repair, and throttles backfills so they do not starve live work. The [stream processing](/system-design/problems/16-distributed-stream-processing) design walks through checkpoints, idle sources and recovery.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Count events in five minute windows" | By event time or arrival time, and what late data does |
| "The watermark guarantees completeness" | It is an estimate, so here is the late path |
| "Flink gives exactly once" | For its state. The sink must be idempotent or transactional |
| "Scale out to handle the hot key" | Salt and merge if the maths allows, otherwise speed up that key |
| "Use Flink for the report" | A scheduled query is enough if nobody needs it live |
| "State is in memory" | State is checkpointed, and here is its size |

## 60-second recall

- **Time:** event time for what happened, processing time for what is arriving.
- **Windows:** tumbling, sliding, session, or plain keyed state.
- **Watermark:** a guess. Skew delays firing, lateness allows revision.
- **Recovery:** state and offsets checkpointed together, then replay.
- **Sinks:** upsert or transaction. External effects are not rolled back.
- **Limits:** hot keys, state size, the slowest sink.

:::depth Senior | Why one idle partition stops everything | The minimum rule is safe and surprising.
An operator reading four partitions keeps a watermark for each and uses the smallest. Three partitions are at 10:30. The fourth, holding a region that went quiet at night, is stuck at 02:00. The operator's watermark is 02:00. Nothing closes, state grows, and the job reports no errors.

The reason for the minimum is sound: that fourth partition might still deliver a 02:01 event, and closing windows would make it late.

Idleness detection marks a partition as idle after a period with no data and leaves it out of the minimum. When it wakes, its old events may now be late, so you have traded completeness for progress. Set the idle timeout longer than normal gaps.

A related problem is uneven speed. During a replay, one partition may race days ahead while another lags. The watermark still follows the slowest, so the fast partition's data piles up in state. Watermark alignment can pause the fast reader.

When output stops but input flows, check the watermark per partition before anything else.
:::

:::depth Senior | Joining two streams | A join is two pieces of state waiting for each other.
"Match each order with its payment" sounds like a database join, but neither side is complete. The processor must remember unmatched orders until a payment arrives and unmatched payments until an order arrives.

Without a time bound that state grows for ever, so state one: match if the payment is within 30 minutes of the order. At 200 orders a second, 30 minutes is 360,000 pending entries, at 1 KB each about 360 MB. When the bound expires, emit an "unpaid order" result rather than discarding quietly.

Both inputs must be partitioned by the join key, or the two halves never meet on the same worker.

Enriching events with slowly changing data, such as a customer's tier, is different. Feed changes from the database as a stream and keep the latest value per key in state. Be clear which value you want. The tier **at the time of the event** needs versioned state. The **current** tier is simpler but gives different answers on replay. Calling the database per event is easy to write and usually becomes the bottleneck.
:::

:::depth Staff | Changing a running job | The code is easy to deploy and the state is not.
A streaming job holds days of state in a format tied to its operators. Deploy a new version carelessly and you either fail to restore or silently start counting from zero.

In Flink, take a **savepoint**, stop the job and start the new version from it. Give stateful operators stable ids, so the savepoint can be matched after you add or reorder steps. Check that state serialisers can read the old schema.

Some changes cannot reuse state, such as a new key or a different window size. Then run the new job beside the old one, feed it from retained input far enough back to warm its state, write to a new output, compare, and switch readers. This only works if the log still holds that history, which makes retention part of your deployment plan.

The same method fixes a bug that corrupted results: replay into a new table and swap. Watch two things. Lookups against external services during replay return today's values, not the values at the time. And any side effect, such as an alert, must be disabled or deduplicated, or the backfill pages someone about last Tuesday.
:::
