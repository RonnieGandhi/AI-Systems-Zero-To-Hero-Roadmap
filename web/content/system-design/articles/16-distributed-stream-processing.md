Here you design the engine, not an app that uses it. The job runs forever, holds terabytes of state, receives events out of order, and machines die while it runs. The question is how it recovers without losing or double counting anything.

> **The answer in 30 seconds.** Read from a replayable log, spread keyed state over many workers, and keep it on local disk. Every minute, take a consistent snapshot of all state together with the input offsets. After a failure, restore that snapshot and replay from those offsets.

## Functional requirements

1. Run continuous jobs with filters, maps, keyed aggregations and joins.
2. Window by the time events happened, including late ones.
3. Recover from machine failures with state intact.
4. Write results to Kafka, databases and object storage.
5. Upgrade or resize a job without losing its state.

**Out of scope:** building the message log, the SQL planner and machine learning serving.

**Ask before designing:** how fresh must results be, how much state does a job hold, and which outputs must never see a duplicate?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Throughput | 50 million events per second across 500 jobs | Parallel tasks and partitioned state |
| Latency | p99 under 5 s for windowed results to idempotent sinks | Record-at-a-time processing |
| Recovery | Processing again within 5 minutes | Frequent durable snapshots |
| Correctness | Each event affects state once | Snapshots tied to input positions |
| Headroom | 2 times normal load | Room to drain a backlog |

## Capacity estimates

Take 500-byte events, each read by 2.5 jobs on average, 50 TB of keyed state and 1% of it changing per minute.

| Estimate | Working | So what |
|---|---|---|
| Input | 50M × 500 bytes = 25 GB per second | Hundreds of log partitions at least |
| Compute | 125M job events per second / 10K per core = 12,500 cores, doubled for headroom | About 3,100 workers of 8 cores |
| State per worker | 50 TB / 3,100 = about 16 GB | Restoring one worker takes seconds, not hours |
| Checkpoint | 50 TB × 1% = 500 GB per minute, about 8 GB per second | Upload only what changed |
| Catch-up | After a 5 minute outage at 2 times capacity, 5 more minutes | With only 25% spare it would be 20 |

The 10K per core figure is an assumption to benchmark. The sentence to say aloud: **50 TB of state cannot live in memory or be copied in full every minute, so keep it on local disk and snapshot the changes.** Split the fleet into about 20 clusters, so one failure does not stop all 500 jobs.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Job graph | Operators, their parallelism and stable ids | Job id |
| Key group | A fixed slice of the key space and its state | `hash(key) % maxParallelism` |
| Keyed state | Values per key and window, in RocksDB on the worker | Key group, key, window |
| Checkpoint | Input offsets and the list of state files | Checkpoint id, in object storage |
| Watermark | How far event time has progressed | Per task, flows with the data |

There are no business tables. The durable shapes are these:

```
state on local disk (RocksDB)
  [key group][key][window]  ->  serialized value

checkpoint manifest in object storage
  {checkpointId: 812,
   source:   {"clicks-0": 9918273, "clicks-1": 9917001},
   operator: {"count-v1": {keyGroups 0-31: [sst files], ...}},
   sink:     {pending transaction ids}}
```

The offsets live **inside** the checkpoint. The offsets committed back to Kafka are only there so lag dashboards work, and recovery ignores them. The key group comes first in the state key, so a task's slice of state is one contiguous range.

## API design

```
POST /jobs                  {jar | sql, parallelism}
POST /jobs/{id}/savepoints  {stop: true}
GET  /jobs/{id}/checkpoints

events.keyBy(userId)
  .window(tumbling 1 minute)
  .allowedLateness(2 minutes)
  .sideOutputLateData(late)
  .aggregate(count)
  .sinkTo(upsertByKeyAndWindow)
```

A savepoint is a snapshot you take on purpose, for upgrades. A checkpoint is taken automatically, for recovery. Give every stateful operator a stable id in the code, or a later version cannot find its state.

## High-level design

### How do you make state survive a crash?

| | Micro-batches | Continuous operators with snapshots | Library in your app |
|---|---|---|---|
| Example | Spark Structured Streaming | Flink | Kafka Streams |
| Unit of recovery | Rerun the failed batch | Restore a checkpoint and replay | Rebuild state from a changelog topic |
| Latency | Bounded by batch interval | Very low | Low |
| Choose it for | Teams already on Spark | Large state and event-time logic | Kafka in, Kafka out, moderate state |

**My advice:** continuous operators with periodic snapshots, the Flink model. It keeps latency low, and event time and very large state are first-class. For a small Kafka-only job, a cluster is more than you need.

> Why the input must be replayable: [Kafka](/system-design/technologies/kafka-as-replayable-log).

### Draw this

```board
group green Data path: source op sink
group purple Control plane: zk coord

late [2,0] red: Late events | side output | fixed up in batch

kafka [0,1] purple: Kafka input | can be replayed
source [1,1] blue: Source tasks | track offsets | emit watermarks
op [2,1] green: Keyed operators | windows and timers | state in local RocksDB
sink [3,1] blue: Sink tasks | upsert or | two-phase commit

zk [0,2] white: Leader election | ZooKeeper or Kubernetes
coord [1,2] blue: Job manager | schedules tasks | triggers checkpoints
store [2,2] yellow: Checkpoint storage | state files and offsets
out [3,2] yellow: Outputs | Kafka, databases, S3

kafka -> source
source -> op
op -> sink
sink -> out
op !> late
op ..> store: snapshot
coord ..> source: barriers
coord -> store
zk ..> coord
```

Build it up in this order:

1. **One process:** read, keep counts in memory, write.
2. **Too much data:** partition by key and shuffle between operators.
3. **It crashes:** snapshot state together with input offsets.
4. **Events arrive late:** event time, watermarks and windows.
5. **Outputs repeat:** make each sink idempotent or transactional.

### One event, end to end

1. A click lands in a Kafka partition.
2. A source task reads it, takes its event time and remembers the offset.
3. Filtering and parsing run in the same thread, so nothing crosses the network yet.
4. `keyBy` hashes the user id and sends it to the task that owns that key group.
5. That task reads the window's count from RocksDB, adds one and writes it back.
6. When the watermark passes the window end, a timer fires and the result goes to the sink.
7. The sink writes it under `(user, window_start)`.
8. The next checkpoint records both the new state and the offset past this click.

The job manager never touches the event. It only schedules tasks and triggers checkpoints.

## Deep dives

### How does a checkpoint stay consistent without stopping the job?

**The obvious approach** pauses every task, saves everything and resumes. With terabytes of state that is minutes of silence, every minute. Letting each task save whenever it likes is worse: the state of one task includes events another has not counted.

**Instead**, the job manager tells the sources to insert a **barrier** into their streams. It divides events into "before checkpoint N" and "after".

```diagram
source A |─[e5]──[barrier N]──[e4]──[e3]──► operator
source B |─[f7]──[f6]──[barrier N]──[f5]──► operator
```

```
source on trigger N:  snapshot offsets, emit barrier N
operator on barrier N from an input:
    stop reading that input until barrier N has arrived on all of them
    snapshot state, forward barrier N, resume all inputs
    upload files in the background, report done
job manager:  all tasks done -> write the manifest, N is complete
```

When an operator has the barrier from **every** input, its state reflects exactly the events before it. The result records state and source offsets from the same cut. An incomplete checkpoint is simply discarded.

Waiting for the slower input is called alignment. **What fails next:** under heavy backpressure barriers crawl and checkpoints time out, so a later crash replays much more. **Unaligned checkpoints** let the barrier jump the queue and save the in-flight records too, at the cost of larger snapshots.

> The same idea in general: [Write-Ahead Log](/system-design/core-concepts/23-wal-and-data-durability).

### How do you hold 50 TB of state and still recover quickly?

**The obvious approach** keeps state in a hash map in memory. It is fast until the heap is large, when garbage collection pauses grow and every checkpoint has to serialize the whole map.

**Instead**, each task keeps its state in an embedded RocksDB on local NVMe disk. Recent writes sit in memory and are flushed to **immutable** files. A checkpoint therefore uploads only the files created since the last one, and the manifest lists new and old files together.

State belongs to **key groups**, a fixed number of slices set when the job is first created:

```
group = hash(key) % maxParallelism          e.g. 128
parallelism 4:  task 0 owns groups 0-31, task 1 owns 32-63, ...
```

When a worker dies, the replacement downloads the files for its groups, about 16 GB here, which is some 16 seconds at 1 GB per second. Then it seeks Kafka to the checkpointed offsets and replays. With local recovery, a task restarted on the same machine reads its own disk copy and skips the download.

**What fails next:** state that only grows, such as one entry per session for ever. Checkpoints get slower until they stop finishing. Give state a time to live, and watch its size.

> [Flink for event-time state](/system-design/technologies/flink-for-event-time-state).

### When can a window be closed?

**The obvious approach** closes the 12:00 window when the wall clock says 12:01. A phone that was in a tunnel delivers its events later, and a replay after a crash puts hours of data into the current minute.

**Instead**, events are windowed by their own timestamps, and a **watermark** says "I expect no more events older than T". A common rule is the newest timestamp seen minus a few seconds, say 3.

```
watermark = max event time seen - 3 s        per input partition
operator watermark = minimum over its inputs
when watermark >= window end:            emit the result
late event, watermark < end + 2 min:     update and emit again
later than that:                         send to the side output
```

For 2 more minutes of allowed lateness, a late event updates the result and it is emitted again, so the sink must overwrite, not add. After that it goes to the side output for a batch job to reconcile. The 3 second delay is part of the 5 second latency target, which leaves about 2 seconds to process and write.

**The trap:** one quiet partition holds the watermark back and no window ever fires. Mark idle inputs so that they are ignored. A bigger delay means more complete answers that arrive later. That is a product decision.

> [Stream Aggregation](/system-design/playbooks/event-time-and-aggregation).

### Is it really exactly once?

**The obvious claim** is that the engine delivers each event exactly once. It does not. Events are processed again after a failure.

Inside the engine the **effect** happens once: replay starts from a state that had not seen those events. Outputs are different. Anything written after the last checkpoint may be written again.

| Sink | What makes it safe | Cost |
|---|---|---|
| Database | Upsert on `(key, window_start)` with a deterministic value | Very little |
| Kafka | A transaction committed when the checkpoint completes | Readers wait up to about 60 s |
| Object storage | Files staged, then published after the checkpoint | Same delay |
| Email or payment call | An idempotency key the receiver honours | The receiver must support it |

The transactional sink is a two-phase commit:

```
on barrier N:        flush, pre-commit transaction N, open N+1
on "N is complete":  commit transaction N
on recovery from N:  commit N again if needed, abort anything later
```

Consumers must read only committed records, or they see the aborted ones. So the 5 second target applies to idempotent sinks. A transactional sink cannot meet it with 60 second checkpoints.

**What fails next:** the Kafka transaction timeout is shorter than the worst checkpoint plus recovery. The broker aborts a transaction you still meant to commit, and that output is lost. Set the timeout generously and alert on failed checkpoints.

> [Idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### What happens when a sink is slow or one key is hot?

**The obvious approach** lets upstream tasks buffer whatever the slow one cannot take. Memory fills and the worker dies, which makes the backlog worse.

**Instead**, a downstream task hands out **credits** for free buffers. With none left, upstream stops sending, and the pressure reaches the source, which simply reads Kafka more slowly. Nothing is dropped, but lag grows, and if it outlasts retention, data is gone. Alert on lag against retention.

A hot key lands on one task however many you add, and rebalancing before `keyBy` does not help. For sums and counts, split the key and combine:

```
events.keyBy(userId, hash(eventId) % 16).window(1 min).count()   -- 16 partials
      .keyBy(userId).window(1 min).combine()                     -- final total
```

The suffix comes from the event itself because a key function must return the same key every time. In Flink, calling a random generator inside it corrupts keyed state access.

This works for sums, counts and maxima, not for a median. With allowed lateness, a partial is emitted again with its new total, so the second step must **replace** each partial by `(user, suffix, window)`. Adding it would count twice.

### How do you upgrade or resize a running job?

**The obvious approach** kills the job and starts the new version. It begins with empty state, or restores a checkpoint it can no longer match to its operators, and every running total is wrong.

**Instead**, take a savepoint and start the new version from it:

```
1. POST /jobs/{id}/savepoints {stop: true}   -- snapshot, then stop cleanly
2. start the new code with that savepoint and the new parallelism
3. state is matched by operator id, then split by key group
4. replay from the offsets in the savepoint
```

Changing parallelism only reassigns ranges of key groups, so no key is rehashed. Three things must be true. Each stateful operator has a fixed id set in the code, or a harmless refactor leaves its old state unmatched. The new code can read the old serialized values, so test a schema change against a real savepoint. And `maxParallelism` stays the same, because changing it gives up the state. It is also the ceiling on parallelism, so set it well above any size you expect.

**What fails next:** the new version has a bug. Stop it and restart the old one from the same savepoint. That replays input already processed, so idempotent sinks cope and a payment call without a key does not. For a risky change, run the new job beside the old one, write to a separate output and compare before switching.

### What breaks, and what happens next?

| Failure | What you see | How you recover |
|---|---|---|
| Worker dies | The job pauses, lag rises | Restart from the last checkpoint and replay |
| Job manager dies | No new checkpoints briefly | A standby takes over and reads durable metadata |
| Checkpoints keep failing | Nothing at first | Alert, since replay grows until one succeeds |
| Sink database slow | Lag grows | Backpressure, then scale or batch the writes |
| Bad record crashes a task | A restart loop | Route undecodable records to a side output |
| Object storage unavailable | Checkpoints fail | Processing continues, retry and watch lag |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Frequent checkpoints | Less to replay, fresher transactional output | More I/O |
| State on local disk | Terabytes of state at low cost | Slower than memory, and compaction work |
| Unaligned checkpoints | They finish under backpressure | Bigger snapshots |
| Longer allowed lateness | Fewer dropped events | More state held, later final answers |
| Many smaller clusters | A failure stays contained | Less shared spare capacity |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "The job manager routes the events" | It only coordinates, and data flows between workers |
| "Exactly once, so no duplicates" | State is exactly once, sinks need their own protocol |
| "Use the current time for windows" | Use event time and a watermark |
| "Add more workers for the hot key" | Split the key and combine in two steps |
| "Replicate the state to a standby" | Snapshot to durable storage and replay the log |

**How deep to go:** with one to two years of experience, partitioned state, replay and windows are a good answer. Senior candidates are expected to explain barriers, sink guarantees and backpressure without prompting.

## 60-second recall

- **Recovery:** checkpoint state plus offsets, restore, replay.
- **Barriers:** snapshot when all inputs deliver barrier N.
- **State:** RocksDB locally, incremental files in object storage.
- **Time:** watermarks close windows, late events go aside.
- **Sinks:** upsert or transaction.
- **Pressure:** credits push slowness back to Kafka lag.
- **Line to remember:** exactly once is about effects, not about processing.

:::depth Senior | Making recovery fast | Detection is quick, moving state is slow.
After a worker dies, the job manager notices the missing heartbeat, restarts the affected tasks and has them load the last checkpoint. Heartbeat timeout, getting a replacement machine and downloading state all add up.

- **Local recovery:** keep a copy of state on local disk, so tasks that restart on the same machine skip the download.
- **Spare slots:** do not wait for a new machine to boot.
- **Regional failover:** restart only the connected part of the graph, when there is no shuffle joining everything.

Restoring is not the end. The job then has to work through up to a checkpoint interval of replay plus everything that arrived while it was down. Report recovery time and catch-up time separately.
:::

:::depth Senior | Joining two streams | Every join needs a rule for forgetting.
To join clicks with impressions, you must hold one side until its partner arrives. Without a limit, state grows forever.

A **window join** matches events that fall in the same window. An **interval join** matches when one event is within a set time of the other. Watermarks tell the engine when old entries can be deleted.

For enriching a stream with slowly changing reference data, feed the changes in as their own stream and keep the latest value per key. Calling a database per event is simpler but caps your throughput at the database's.
:::

:::depth Staff | Why three job managers do not triple capacity | One leads and the others wait.
The job manager schedules tasks and coordinates checkpoints. High availability means standbys, with leadership held in ZooKeeper or Kubernetes, and job metadata in durable storage.

A new leader reads that metadata, finds the latest completed checkpoint and resumes the jobs from it.

Because it coordinates thousands of tasks, one huge cluster becomes fragile: more tasks per checkpoint and a wider blast radius. Grouping jobs into cells limits both. Put jobs with strict targets in their own cells, away from experimental ones.
:::

:::depth Staff | Operating it | Four signals catch most problems early.
- **Consumer lag:** the clearest sign that processing is behind.
- **Checkpoint duration and failures:** rising duration usually means backpressure or growing state. Repeated failures mean recovery will replay much more.
- **Watermark delay:** results are stuck even if throughput looks fine.
- **State size and compaction backlog:** disks fill quietly.

Upgrade with a savepoint, and test that the new code can read old state before touching production. Keep the previous savepoint so you can roll back, and remember that rolling back replays input, so sinks must cope.
:::
