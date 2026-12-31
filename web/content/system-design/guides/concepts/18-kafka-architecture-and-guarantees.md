Kafka's guarantees all follow from one structure: an append-only log, split into partitions and copied to several brokers. Once you can trace a record through that structure, you can say what survives a crash and what runs twice.

> **The answer in 30 seconds.** A record is appended to the leader of one partition and fetched by followers. With `acks=all`, three replicas and a minimum of two in sync, an acknowledged record survives the loss of one broker. Consumers read only what the in-sync set has, and track their own position. Order holds within a partition only. Transactions cover Kafka-to-Kafka work, never your database or your email provider.

This page is about the internals. For when to choose Kafka, sizing partitions and operating it, read the [Kafka technology guide](/system-design/technologies/kafka-as-replayable-log).

## Why it matters

"Put Kafka there" answers none of an interviewer's questions. They ask what you lose when a broker dies, what runs again when a consumer dies, and why two events arrived in the wrong order. Each answer lives in a different part of the machine: replication, offsets and partitioning.

Kafka differs from a [task queue](/system-design/core-concepts/17-message-queues-fundamentals) in one basic way. A queue removes work once it is acknowledged. Kafka keeps the record and remembers, per consumer group and partition, how far that group has got. So search indexing, analytics and notifications read the same records and fail independently. To rebuild a projection you move one group back to an earlier offset. The producers do nothing.

## How it works

### A partition is a folder of segment files

A record carries a key, a value, a timestamp, headers and an offset that is unique within its partition. Each partition is stored as a series of **segments**:

```text
topic orders, partition 3
  00000000000000000000.log     records 0 .. 524,287
  00000000000000000000.index   offset -> byte position (sparse)
  00000000000000524288.log     the active segment, appends go here
  00000000000000524288.index
```

The file name is the first offset it holds. To read from an offset, the broker finds the segment by name, looks up the nearest indexed position and scans forward. A time index does the same for "start from 10:00". Retention deletes or compacts whole closed segments, never individual records in the active one.

Speed comes from doing simple things. Writes append sequentially into the operating system's page cache. Consumers that keep up are served from memory. Without TLS, the broker can hand file bytes to the socket with `sendfile` and avoid copying them through the application. With TLS it has to encrypt, so that shortcut is lost.

Consumers **pull** batches when they are ready. Producers batch and compress before sending, which raises throughput at the cost of a little waiting.

### The key decides order and parallelism

The producer picks the partition, usually by hashing the key. Offsets give an order inside that partition and nowhere else.

```text
topic location-events, key = vehicle id

vehicle-17 -> partition 9    481 (10:00:01)  482 (10:00:06)  483 (10:00:11)
vehicle-52 -> partition 10   900 (10:00:02)  901 (10:00:07)

vehicle-17 is always read as 481, 482, 483.
Nothing orders partition 9 against partition 10, whatever the clocks say.
```

Within a consumer group, a partition belongs to at most one consumer at a time. So `P` partitions cap that group at `P` busy consumers, and the next one sits idle. More groups do not share that cap, because each reads the whole stream. A consumer may process one partition on several threads, but then it must commit only up to the point where every earlier record is finished.

Two things break per-key order:

- **Adding partitions.** The hash now maps some keys elsewhere. Old records for a key sit in one partition, new ones in another, and the two can be read in either order. Provision headroom, or migrate to a new topic.
- **Salting a hot key.** Writing `ad-9#1` and `ad-9#2` spreads the load and deliberately gives up single-partition order for that key.

### Replication: ISR and the high watermark

Each partition has one **leader** and some **followers** on other brokers. Producers write to the leader. Followers fetch from it, much like consumers. Followers that have kept up form the **in-sync replica set** (ISR). One that has not caught up within `replica.lag.time.max.ms` (30 seconds by default) is removed, and rejoins when it catches up.

```board
title: One partition, its ISR and high watermark
group green In-sync replica set: leader f2 f3
prod [0,0] white: Producer | acks=all | idempotent
leader [1,0] green: Leader, broker 1 | has offsets 0 to 107 | high watermark 105
f2 [1,1] blue: Follower, broker 2 | in sync, has 0 to 106
f3 [2,1] blue: Follower, broker 3 | in sync, has 0 to 104
f4 [3,1] red: Follower, broker 4 | too far behind | removed from ISR
cons [3,0] white: Consumer | reads offsets below 105
ctrl [0,1] purple: KRaft controller | picks leaders | records ISR changes

prod -> leader
f2 -> leader: fetch
f3 -> leader
f4 ..> leader
leader -> cons: committed only
ctrl ..> leader
```

The **high watermark** is the first offset not yet held by every in-sync replica. Everything below it is **committed**. Consumers cannot read past it, so a failover does not take back a record they already saw. In the picture, records 105 to 107 exist on the leader but are not visible yet.

`acks=all` means the leader replies once every replica **currently in the ISR** has the record. It does not mean every replica you configured. That is why one setting is not enough:

| Setting | Leader replies when | What can go wrong |
|---|---|---|
| `acks=0` | Never, the producer does not wait | Anything, silently |
| `acks=1` | It has appended locally | The leader dies before followers fetch, and the record is gone |
| `acks=all` | All current ISR members have it | If the ISR has shrunk to the leader, "all" is one machine |
| Plus replication 3 and `min.insync.replicas=2` | At least two replicas have it | Writes are refused when fewer than two are in sync |
| Plus clean election and replicas in separate zones | Same | Closes the last two holes below |

With three replicas and a minimum of two, one broker can be down and writes continue with less margin. Lose two and producers get errors. You trade write availability for not silently weakening durability.

The last row matters as much as the others. **Unclean leader election** lets a replica outside the ISR take over, which discards committed records it never had. Keep it off. And three replicas in one rack are one power supply away from zero, so use rack or zone aware placement.

### The controller and leader changes

One cluster component decides who leads. Current Kafka uses **KRaft**: a few controller nodes keep cluster metadata in their own Raft log, and ZooKeeper is no longer needed. The controller stays off the data path. Producers and consumers talk straight to partition leaders.

Every leader change bumps a **leader epoch**. A returning replica uses it to find where its log diverged from the new leader and truncates the extra records before fetching again. Those were never committed, so no acknowledged `acks=all` write is lost. The [distributed message broker](/system-design/problems/32-distributed-message-broker) design works through segments, epochs and elections.

### Producer idempotence

A producer sends a batch, the reply is lost, it sends again. Without help, the log now holds the batch twice.

With idempotence on (the default in current clients), the producer gets a **producer id** and numbers each batch per partition. The leader remembers recent numbers, drops a repeat and rejects a gap, so retries neither duplicate nor reorder.

The scope is narrow. It covers the client library's own retries within one producer session. If your application calls `send` twice, or restarts and resends as a new producer, those are two records. It also does nothing for the consumer's database.

### Offsets decide what a crash repeats

A consumer polls a batch, handles it, then commits the next offset it wants. Commits are stored in an internal topic, `__consumer_offsets`, keyed by group, topic and partition.

| Order of steps | Crash between them | You get |
|---|---|---|
| Commit, then apply | The record is skipped | At most once |
| Apply, then commit | The record is read again | At least once |

Choose the second and make applying safe to repeat: record the event id in the same database transaction as the change, or upsert by version. Neither order can make your database and Kafka commit atomically.

For **read, process, write back to Kafka**, transactions can. The producer writes its output records and the input offsets as one unit. Consumers with `isolation.level=read_committed` see all of it or none.

```properties
# processor
transactional.id=enricher-3
enable.auto.commit=false
# downstream consumers
isolation.level=read_committed
```

A Kafka transaction cannot unsend an email or reverse a card charge. For those, pass the provider a stable idempotency key or reconcile later. See [idempotency and exactly-once effects](/system-design/core-concepts/34-idempotency-and-exactly-once-effects), and [stream processing](/system-design/core-concepts/20-stream-processing-basics) for checkpoints.

### Group membership and rebalances

A broker acting as **group coordinator** tracks the members of each group. When one joins, leaves or stops sending heartbeats, partitions are reassigned.

```text
steady            eager rebalance             after
C1: P0            C1: nothing                 C1: P0, P1
C2: P1            C2: nothing   (C2 died)     C3: P2
C3: P2            C3: nothing
```

| Mechanism | Effect |
|---|---|
| Eager protocol | Everyone gives up everything, then gets a new assignment. The group stops |
| Cooperative or the newer broker-driven protocol | Only the partitions that move are paused |
| `group.instance.id` (static membership) | A quick restart keeps its partitions, so rolling deploys cause less churn |

Liveness has two clocks. Heartbeats show the process is alive. `max.poll.interval.ms` (five minutes by default) shows it is making progress. Exceed it and your partitions move while you are still working. Fit the batch size to the worst case, or pause the partition and keep polling. Raising the limit hides slow work and delays detecting a truly stuck consumer.

## Choosing and trade-offs

### Retention: what replay can reach

| Policy | What remains | Fits | Replay hazard |
|---|---|---|---|
| Delete by time or size (seven days by default) | Records inside the window | Clickstreams, telemetry, short recovery | A consumer that falls further behind loses data |
| Compact, optionally with delete | Eventually at least the latest value per key | Change feeds, rebuilding current state | Intermediate changes disappear |
| Keep everything, with archive and snapshots | The full history | Audit and event history | Cost and replay time grow without limit |

Compaction rewrites closed segments in the background:

```text
before                          after compaction
0  user-123  name "Alice"       1  user-124  name "Bob"
1  user-124  name "Bob"         2  user-123  name "Alice S."
2  user-123  name "Alice S."
```

Offsets keep their original numbers, with gaps. A record with a null value is a **tombstone** that removes the key, and the tombstone itself is cleared after a grace period. Compaction is asynchronous, so readers must cope with seeing older values first.

Never compact an [event sourcing](/system-design/core-concepts/19-event-sourcing-and-cqrs) topic keyed by aggregate. You would delete the very transitions you promised to keep.

### One stream, several projections

The [vehicle tracking](/system-design/problems/58-realtime-vehicle-tracking) design keys location events by vehicle. One group updates the latest position in Redis, guarded by timestamp. Another appends the trail to a time series store. A third raises alerts. A slow trail writer catches up from retained data, which plain pub/sub could not offer.

The [analytics pipeline](/system-design/problems/38-user-analytics-pipeline) and [distributed tracing](/system-design/problems/33-distributed-tracing) use the log to absorb bursts ahead of slower stores. A [CDC pipeline](/system-design/problems/102-cdc-pipeline) publishes keyed changes, where compaction suits rebuilding current state but an audit needs separate history. A [news feed](/system-design/problems/06-news-feed-system) fanning out from events still needs dedup and replay-safe writes.

Count every extra group in your bandwidth. Each one reads the full stream, on top of follower replication.

## Failure modes

### Lag

```
lag per partition   = log end offset - committed offset
catch-up time       = lag / (C - λ)          when C > λ
disk for retention  = bytes/s × 86,400 × days × replication

5 MB/s × 86,400 × 7 days × 3 = about 9.1 TB, before indexes and headroom
```

Also leave room for uneven partitions and filesystem reserve. Lag counts records, but the age of the oldest unread record and the projected catch-up time are closer to what users feel.

Add consumers only if there are spare partitions and the destination can take the writes. Otherwise batch the sink writes, make decoding cheaper, isolate slow subscribers and move poison records aside.

### Hot partitions

If one key is half of the traffic, one leader and one consumer do half the work. Extra brokers and consumers do not help. Keep the key if order matters and make that consumer faster. Salt it only if the results can be merged later.

### Replay

Replaying is a normal operation, so consumers must be deterministic and repeatable. Use event ids or entity versions so deltas are not applied twice and old values do not overwrite new ones. Rate limit the replay, or it competes with live traffic for disk and page cache.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Kafka preserves order" | Within a partition. The key puts an entity's events in one |
| "`acks=all` makes it durable" | With replication 3, minimum ISR 2 and unclean election off |
| "The idempotent producer removes duplicates" | Only its own retries. My consumer still dedups |
| "Exactly once is enabled" | For Kafka input to Kafka output. External effects need their own key |
| "Consumers read the latest record" | They read up to the high watermark, or the last stable offset with `read_committed` |
| "We can add partitions later" | Yes, and keys move, so order breaks across the change |

## 60-second recall

- **Storage:** partition, segments, sparse index, append only.
- **Order and parallelism:** per partition, one consumer per partition per group.
- **Committed:** held by the whole ISR, marked by the high watermark.
- **Safe writes:** replication 3, `acks=all`, minimum ISR 2, clean election.
- **Producer retries:** producer id and sequence numbers.
- **Consumer crash:** replays from the committed offset.
- **Retention:** delete keeps a window, compaction keeps latest per key.

:::depth Senior | How a transaction commits | Commit markers in the log are what make a write atomic.
A producer with a `transactional.id` registers with a **transaction coordinator**, a broker that keeps the transaction's state in an internal replicated topic. Each partition written is added to the transaction first. Records go into the normal logs straight away, flagged as transactional. The consumer's offsets are added the same way.

On commit, the coordinator records the decision, then writes a **commit marker** into every partition involved. An abort writes an abort marker. A `read_committed` consumer is only served up to the **last stable offset**, the start of the oldest still-open transaction, and skips aborted records.

Two consequences follow. One slow or hung transaction stalls every `read_committed` reader of that partition, until `transaction.timeout.ms` (60 seconds by default) aborts it. And output latency is tied to how often you commit, so very frequent commits cost throughput while rare ones delay readers.

Zombies are handled by epochs. When a replacement starts with the same `transactional.id`, the epoch is bumped and the old instance's writes are rejected. This fences the old producer inside Kafka. It does nothing to stop that old process from writing to your database.
:::

:::depth Senior | Why durability is not about fsync | A broker normally acknowledges before anything reaches the disk platter.
By default Kafka writes to the page cache and lets the operating system flush later. An acknowledged record may exist only in memory on three machines.

That is a deliberate bet. Losing one machine, or its power, leaves two copies. A clean process crash loses nothing, because the page cache belongs to the kernel. The bet fails when all replicas lose power at once, which is why placing them in separate zones is part of the guarantee and not an optional extra.

You can force flushes with `flush.messages` or `flush.ms` on a topic. Throughput drops sharply, because batching in the page cache is what made the disk cheap. Reach for it only when a correlated power loss is in your failure model and you cannot separate the replicas.

Compare a database, where commit normally waits for a [write-ahead log](/system-design/core-concepts/23-wal-and-data-durability) flush on the primary. The two systems buy safety differently, one with a local flush plus replicas and the other mainly with replicas. When you quote a guarantee, say which failures it covers.
:::

:::depth Staff | The ISR trade-off under stress | A shrinking ISR keeps you writing by quietly removing your safety margin.
One follower's disk slows. It falls behind, leaves the ISR, and the high watermark speeds up again because the leader stops waiting for it. Latency looks healthy. You are now one failure from refusing writes.

So alert on **under-replicated partitions** and on partitions at or below the minimum ISR, not only on produce latency. Watch for ISR membership flapping, which usually means an overloaded broker or network, and which repair traffic can make worse.

Then decide the policy before the incident. With minimum ISR 2 of 3, a second failure stops writes on those partitions. Producers must handle that: buffer for a bounded time, fail the user request, or write to an outbox and publish later. A producer that drops the error turns a safe refusal into data loss.

If every in-sync replica of a partition is gone, you choose between waiting for one to return and enabling unclean election to accept lost records. For a payment ledger you wait. For metrics you might not. Set this per topic and write it down, because nobody makes that call well at 3am.

Newer releases also offer share groups, which acknowledge record by record like a queue. Everything above about offsets describes classic consumer groups.
:::
