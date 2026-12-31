Flink runs computations over streams that never end. It remembers things between events, groups them by when they happened, and recovers that memory after a crash.

> **The answer in 30 seconds.** Use Flink when the answer to one event depends on earlier events: counts per minute, sessions, joins between streams, or "this card was used in two countries within five minutes". Key the stream, use event time with watermarks, and turn on checkpointing. Its exactly-once promise covers its own state, so the place you write results must tolerate repeats.

## When to reach for it

| You need | Flink gives you | Think twice when |
|---|---|---|
| Windowed counts and sums | Tumbling, sliding and session windows | A nightly batch job meets the deadline |
| Correct results for late or out-of-order events | Event time and watermarks | Arrival time is good enough |
| Large per-key memory | Keyed state on local disk, checkpointed | A database `UPSERT` can hold it |
| Join two live streams | Keyed joins with timers | One side is a small lookup table in a cache |
| Act when something does **not** happen | Timers | A scheduled job scanning a table is enough |
| Parse and forward events | Far more than needed | Use a plain Kafka consumer |

Flink is a cluster to run, tune and upgrade. If your logic fits in a consumer plus a database, start there.

## How it works

### A pipeline of operators, split by key

A job is a graph: sources read, operators transform, sinks write. A **JobManager** coordinates, and **TaskManagers** run parallel copies of each operator in task slots.

`keyBy` is the important step. It routes all events with the same key to the same parallel copy, which keeps state for that key locally. No locks and no remote calls.

```java
clicks
  .assignTimestampsAndWatermarks(
      WatermarkStrategy.<Click>forBoundedOutOfOrderness(Duration.ofSeconds(10))
          .withTimestampAssigner((c, ts) -> c.occurredAt)
          .withIdleness(Duration.ofMinutes(1)))
  .keyBy(c -> c.adId)
  .window(TumblingEventTimeWindows.of(Duration.ofMinutes(1)))
  .aggregate(new CountClicks(), new AttachWindow())
  .sinkTo(resultsSink);
```

The same logic in Flink SQL is a `GROUP BY` over a `TUMBLE` window, which is often all you need.

### Two clocks

- **Processing time** is the clock on the machine handling the event.
- **Event time** is the timestamp inside the event, set when it happened.

A phone goes through a tunnel and uploads its taps two minutes late. Processing time counts them in the wrong minute. Replaying yesterday's data with processing time puts everything into "now". Use event time for anything you bill, rank or audit.

### Watermarks: deciding a window is done

With event time, Flink can never be sure that no older event is still coming. A **watermark** is its working assumption: "I do not expect anything older than T". With a 10 second bound, the watermark trails the largest timestamp seen by about 10 seconds. When it passes the end of a window, the window fires.

```diagram
 window 12:00 to 12:01, allowed out-of-orderness 10 s

 arrival order -->   12:00:05   12:00:52   12:00:31   12:01:11   12:00:58
 watermark           11:59:55   12:00:42   12:00:42   12:01:01   12:01:01
                                             |           |          |
                                       out of order,  window     late, after
                                       still counted  fires      the window
```

The bound is your main dial. A larger bound catches more stragglers and delays every result.

Two rules catch people out:

- An operator with several inputs uses the **smallest** watermark among them.
- One quiet Kafka partition therefore freezes results for the whole job, unless you mark it idle.

A late event, one behind the watermark for a window that already closed, is **dropped by default**. You can allow lateness, which keeps the window around and emits an updated result, or send late events to a side output and repair them later.

### Windows

| Window | Shape | Example | Watch out |
|---|---|---|---|
| Tumbling | Fixed, no overlap | Clicks per minute | Boundary effects |
| Sliding | Fixed length, moves by a step | Errors in the last 5 minutes, each 30 s | Each event sits in length / step windows |
| Session | Closes after a gap of silence | A user's visit | A never-ending session never closes |

A one hour window sliding every second puts each event into 3,600 windows. Keep one aggregate per small bucket and combine them instead.

Use an **aggregate function**, which keeps a running total, rather than collecting every event and counting at the end.

### State and timers

For rules that are not a simple window, a `KeyedProcessFunction` gives you state and timers.

```java
// alert if an order is not paid within 15 minutes
public void processElement(Event e, Context ctx, Collector<Alert> out) throws Exception {
    if (e.type == CREATED) {
        long deadline = e.time + 15 * 60_000;
        pending.update(deadline);
        ctx.timerService().registerEventTimeTimer(deadline);
    } else if (e.type == PAID && pending.value() != null) {
        ctx.timerService().deleteEventTimeTimer(pending.value());
        pending.clear();
    }
}
public void onTimer(long ts, OnTimerContext ctx, Collector<Alert> out) {
    out.collect(new Alert(ctx.getCurrentKey()));
    pending.clear();
}
```

Timers are saved with the state and survive restarts. An event time timer only fires when the watermark advances, so a completely silent stream never fires it.

State lives either on the Java heap, which is fast and limited by memory, or in embedded RocksDB, which spills to local disk and handles far more at a higher cost per access.

Clear state you no longer need. A "seen event IDs" set with no expiry grows until the job dies. Configure state TTL, which is based on processing time.

### Checkpoints

```board
title: Checkpoint and recovery
src [0,0] purple: Kafka source | remembers offsets
op [1,0] blue: Keyed operator | local state and timers
sink [2,0] green: Sink | idempotent or two-phase
out [3,0] yellow: Results store
store [1,1] yellow: Durable storage | state snapshot plus offsets
jm [0,1] white: JobManager | triggers checkpoints

src -> op
op -> sink
sink -> out
jm -> src: barrier
op ..> store: snapshot
```

The JobManager injects **barriers** into the sources. A barrier flows with the data, and each operator snapshots its state when the barrier reaches it. When all have reported, the checkpoint is complete: a consistent picture of state plus source offsets.

After a crash, Flink restores the last complete checkpoint and rewinds the sources to those offsets. Events since then are processed again. State comes out as if each event counted once. This needs a source you can rewind, such as Kafka.

Checkpointing is **off until you enable it**.

## Scaling and failure

### The sink decides your real guarantee

| Sink style | How repeats are handled | Cost |
|---|---|---|
| Upsert by deterministic key, such as `(ad_id, minute)` | Rewriting the same row is harmless | Simplest, my default |
| Two-phase commit, such as a transactional Kafka sink | Output becomes visible when the checkpoint completes | Output waits up to a checkpoint interval, or longer |
| Plain insert, email, webhook | Not handled | Duplicates after every recovery |

Two-phase commit has a sharp edge. The Kafka transaction timeout must outlast your worst checkpoint plus recovery. If the transaction expires first, that output is lost.

### Parallelism and skew

Keys are grouped into **key groups**, and the number of groups equals the job's max parallelism. Set it generously at the start, such as 720, because changing it later means your saved state can no longer be restored.

One celebrity ad can overload one subtask while the rest idle. For sums and counts, split the key into `(ad_id, random 0..15)`, aggregate, then combine per ad in a second step. You cannot do this when order within the key matters.

### Backpressure

A slow sink slows the operator before it, and so on back to the source, which reads Kafka more slowly. Nothing is lost, and lag grows. Barriers also queue behind the data, so checkpoints slow down or time out. Find the slowest operator in the web UI before adding parallelism everywhere. Unaligned checkpoints let barriers overtake buffered data at the cost of larger snapshots. See [backpressure and load shedding](/system-design/core-concepts/37-backpressure-and-load-shedding).

### Estimating state

```
10 million active users x 200 bytes per session  = 2 GB
plus timers, keys and RocksDB overhead           = plan several times that
checkpoint time = changed state / write bandwidth
```

State size sets recovery time. A job with hundreds of gigabytes needs incremental checkpoints, which upload only new RocksDB files.

### Upgrading

Take a **savepoint**, stop, deploy, restore from it. Give every stateful operator a fixed `uid`, or Flink cannot match old state to new code.

## When not to use it

- Each event is handled on its own. Use consumers, as in [Kafka](/system-design/technologies/kafka-as-replayable-log).
- Results are needed once a day. A batch job is cheaper and easier to rerun.
- The calculation fits in a database query over recent rows.
- You need to answer a user's request directly. Flink computes and writes, and something else serves.
- Your team cannot operate it. A managed service or Kafka Streams, a library inside your own application, may fit better.

See it applied in [distributed stream processing](/system-design/problems/16-distributed-stream-processing), a [user analytics pipeline](/system-design/problems/38-user-analytics-pipeline), [geofencing](/system-design/problems/55-geofencing-service) and [fraud detection](/system-design/problems/75-fraud-detection-system). The shared approach is in [event time and aggregation](/system-design/playbooks/event-time-and-aggregation).

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Flink gives exactly once" | Its state is exactly once, and my sink upserts by window key |
| "Group by minute" | Event time, with this watermark bound and this late-data rule |
| "Late events are handled" | State whether they are dropped, update the result or go to a side output |
| "Scale by adding parallelism" | Check for a hot key and source partition count first |
| "Keep all events in state" | Keep running aggregates and expire what you no longer need |
| "Query Flink for the dashboard" | Write results to a store built for reads |

## 60-second recall

- **Use:** stateful work over streams, grouped by key.
- **Time:** event time, with watermarks to close windows.
- **Late data:** dropped unless you configure otherwise.
- **Recovery:** checkpoint of state and offsets, then replay.
- **Sink:** idempotent upsert, or two-phase commit.
- **Limits:** state size, hot keys, idle partitions, backpressure.
- **Upgrades:** savepoints and stable operator IDs.

:::depth Senior | Fast results and correct results | Emit early, then correct.
A dashboard wants a number now. Billing wants the right number. One watermark bound cannot serve both.

A common design emits early results while the window is still open, for example every few seconds with a custom trigger, then a final result when the watermark passes, then corrections for events within the allowed lateness. Each emission carries the same key, such as `(ad_id, window_start)`, and overwrites the previous one. The reader always sees the best current estimate.

That only works if the store supports overwriting. If the consumer adds up everything it receives, you must emit differences or explicit retractions instead, which Flink SQL calls a changelog stream.

For money, add a second line of defence. Keep raw events in object storage and recompute each day's totals in batch. Compare the two, and treat the batch figure as the bill. This catches events that arrived hours late and bugs in the streaming code. An [ad click aggregator](/system-design/problems/98-ad-click-prediction) is the standard place to say this.
:::

:::depth Senior | Why barrier alignment matters | A snapshot is only useful if every part agrees on the cut.
An operator with two inputs receives a barrier on input A before input B. To get a consistent snapshot, it must include everything before the barrier on both inputs and nothing after. So it stops processing A, keeps processing B until B's barrier arrives, then snapshots.

Under normal load this takes milliseconds. Under backpressure, B's barrier sits behind a long queue, A stays blocked, and checkpoints stretch from seconds to minutes. A checkpoint that times out is abandoned, so the recovery point drifts further back, and a crash now replays a large amount of data into an already slow job.

Unaligned checkpoints store the in-flight records as part of the snapshot, so barriers can jump the queue. Snapshots get bigger and recovery reads more.

You can also choose at-least-once checkpointing, which never blocks inputs and may count some events twice after recovery. It is reasonable for an idempotent "latest value" pipeline and wrong for sums.
:::

:::depth Staff | Changing the logic of a running job | The old state was built by the old code.
A savepoint restores state into new code only when the operators and state types still match. Adding a field may be handled by state schema evolution for supported serializers. Changing the key, or what the aggregate means, is not.

For a real logic change, run the new job beside the old one. Start it from retained Kafka data, or from a bounded read of historical files followed by the live stream. Write to a new output table. Once it has caught up and the numbers have been compared, switch readers and stop the old job.

This needs two things you should plan from day one. Retention long enough to rebuild the longest window you care about, and versioned outputs so both jobs can write without clashing. It also costs double compute for a while.

If a job's state cannot be rebuilt from any retained source, such as a lifetime counter fed by a seven day topic, you are one bad savepoint away from permanent loss. Write periodic totals to a durable store and seed state from it.
:::
