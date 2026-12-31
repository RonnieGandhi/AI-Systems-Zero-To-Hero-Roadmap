A message broker sits between services so that producers do not wait for consumers. Design one in the style of Kafka and you have to say exactly what order, durability and "processed" mean, because each holds only within limits.

> **The answer in 30 seconds.** Each topic is split into partitions, and each partition is an append-only log on three brokers. Producers write to the partition's leader and wait for the in-sync replicas. Consumers pull at their own pace and remember an offset. Messages expire by retention, not by being read.

## Functional requirements

1. Publish records to a topic and get back a partition and offset.
2. Let several consumer groups read the same topic independently.
3. Keep records with the same key in order.
4. Retain data for days and replay it from any offset.

**Out of scope:** order across a whole topic, delayed or priority messages, and retrying one message at a time.

**Ask before designing:** how long must data be kept, does order matter per key, and may an acknowledged record ever be lost?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Throughput | 1 million messages of 2 KB a second | Partitioning and batching |
| Latency | A publish confirmed under 10 ms at p99 | Appends only, no per-message bookkeeping |
| Durability | No confirmed record lost when one broker dies | Copies on three brokers |
| Availability | 99.95%, with no operator needed for failover | Automatic leader election |
| Retention | 7 days, replayable | Cheap storage for old data |

## Capacity estimates

Take three consumer groups, and assume the peak lasts all week.

| Estimate | Working | So what |
|---|---|---|
| Traffic | 2 GB/s in, 4 GB/s to followers, 6 GB/s to consumers | 12 GB/s across the cluster |
| Storage | 2 GB × 604,800 s ≈ 1.2 PB, ≈ 3.6 PB with 3 copies | Retention dominates |
| Brokers | 3.6 PB ÷ 12 TB disks at 70% ≈ 430 | Each moves under 30 MB/s |
| Tiered | 1 day local ≈ 520 TB, about 60 brokers | Old segments go to object storage |
| Partitions | 2 GB/s ÷ 10 MB/s each = at least 200 | Use a few thousand, so each replica is small enough to move |

**Disks size this cluster, not traffic.** So the retention period is the first thing to negotiate, and compression helps again.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Topic | Retention rule and partition count | Name |
| Partition | Leader, replicas, in-sync set, leader epoch | `(topic, partition)`, chosen by `hash(key)` |
| Record | Key, value, timestamp | `(partition, offset)` |
| Segment | A file of records and its sparse index | First offset it holds |
| Group offset | The next offset to read | `(group, topic, partition)` |

```
/data/orders-7/                         one directory per partition replica
  00000000000001000000.log              record batches, first offset in name
  00000000000001000000.index            offset   -> byte position (sparse)
  00000000000001000000.timeindex        time     -> offset (sparse)
  leader-epoch-checkpoint               epoch    -> first offset

batch: base_offset, leader_epoch, producer_id, sequence, crc, records
__consumer_offsets (compacted topic): (group, topic, partition) -> offset
```

The partition logs are the truth for data. A small controller quorum is the truth for who leads what. Group offsets are themselves records in a topic, so the broker needs no separate database.

## API design

```
produce(topic, key, records, acks)          -> partition, offset
fetch(topic, partition, offset,
      min_bytes, max_wait_ms, max_bytes)    -> records, high_watermark
commit(group, topic, partition, next_offset)
metadata(topics)                            -> leader of each partition
```

- Clients ask any broker who leads each partition, then talk to leaders directly. A "not the leader" error means refresh that map and retry.
- A timed-out `produce` is **unknown**. Retrying is safe only with the idempotent producer.
- `fetch` waits until `min_bytes` is available or `max_wait_ms` passes. Raising both trades latency for fewer, fuller requests.

## High-level design

### Does reading a message delete it?

This is the choice that shapes everything.

| | Delete on acknowledgement (queue) | Keep in a log |
|---|---|---|
| Broker tracks | The state of every message | One offset per group and partition |
| Several independent readers | A copy of the message for each | All read the same log |
| Replay yesterday | Gone | Move the offset back |
| Retry one message | Built in | Your consumer must handle it |
| Choose it for | Task processing | Events that many systems consume |

**My advice:** keep a log. If the interviewer describes jobs that need individual retries and delays, say you would build a [worker queue](/system-design/problems/31-distributed-worker-queue) instead.

### Draw this

```board
group blue Write path: producer leader followers tier
group green Read path: offsets billing search

controller [1,0] white: Controller quorum | Raft (KRaft mode) | picks leaders
offsets [2,0] yellow: Offsets topic | next offset per group | and partition
producer [0,1] white: Producer | batches records | key picks the partition
leader [1,1] green: Partition leader | appends to segment files | tracks in-sync replicas
billing [2,1] blue: Billing group | one consumer per partition | process, then commit
tier [0,2] yellow: Object storage | older segments
followers [1,2] white: 2 follower copies | on other racks
search [2,2] blue: Search group | its own offsets | can replay

producer -> leader: send
controller -> leader: who leads
leader -> followers: replicate
leader ..> tier: old data
leader -> billing: pull
leader -> search: pull
billing -> offsets: commit
```

Build it up in this order:

1. **One broker:** an append-only log that consumers read by offset.
2. **Too much traffic:** split each topic into partitions.
3. **Brokers die:** two followers per partition, and a controller to pick leaders.
4. **Many readers:** consumer groups that store their own offsets.
5. **Too much disk:** move old segments to object storage.

### One record, end to end

1. The producer hashes the key `order-881` to partition 7 and adds the record to a batch for that partition.
2. After a few milliseconds, or when the batch is full, it compresses the batch and sends it to the leader of partition 7.
3. The leader checks the producer's sequence number, assigns offsets and appends to the active segment.
4. The two followers fetch the new bytes and append them.
5. Once all in-sync replicas have them, the high watermark moves and the leader replies with the offset.
6. A consumer in the billing group, which owns partition 7, was already waiting on a fetch and receives the batch.
7. It processes the records and commits the next offset.
8. The search group reads the same bytes later, at its own offset.

## Deep dives

### Why is an append-only log fast?

**The obvious approach** is a database table of messages with a status column. Every message is an insert, several index updates, a status update and a delete. At a million messages a second that is millions of random writes, and the table churns faster than cleanup can follow.

**Instead**, a partition is a directory of segment files. New records go on the end, and an offset numbers each one. Nothing is updated in place.

- **Sequential writes**, which disks handle far better than random ones.
- **Batches**, compressed together by the producer and stored as they arrive. The broker stores and serves them compressed, without recompressing them.
- **The operating system's page cache**, so consumers that keep up mostly read from memory.
- **Zero copy**, sending file bytes to the network with less copying (lost when TLS has to encrypt them).

To find offset 1,500,042, pick the segment by its name, binary search its **sparse index** for the nearest earlier entry, and scan forward a little. An index with one entry every few kilobytes stays small enough to sit in memory. Expiring data means deleting whole old segments.

**The trap:** a consumer replaying last week reads cold data from disk and pushes hot pages out of the cache. Producers and live readers slow down with it. Set byte quotas on replaying clients, and serve old data from tiered storage, which has its own path.

> See [Kafka as a replayable log](/system-design/technologies/kafka-as-replayable-log).

### What order do you get?

**The obvious wish** is one order for the whole topic. That means one partition, one consumer and one machine's throughput, which fails the 2 GB a second target.

Order holds **within one partition**. All events for one order id hash to one partition and arrive in sequence. Within a group, each partition goes to exactly one consumer, so a group of 30 consumers on 20 partitions leaves 10 idle.

| Choose as key | You get | Risk |
|---|---|---|
| Order id | Each order's events in sequence | Orders spread evenly |
| Customer id | Sequence across a customer's orders | One huge customer overloads a partition |
| No key | The most even spread | No order at all |

Two traps. Adding partitions changes which partition a key maps to, so new events can overtake old ones still waiting. And a single hot key stays on one partition however many you add. Plan the count with headroom, and split a hot key only if its order can be given up.

Retries can also reorder. If batch 1 fails and batch 2 succeeds while both are in flight, they land the wrong way round. The idempotent producer's sequence numbers make the broker reject the gap.

> See [sharding and partitioning](/system-design/core-concepts/09-sharding-and-partitioning).

### When is a write safe?

**The obvious approach** replies when the leader has written. If that broker then dies, followers may not have the record, and it is gone although the producer was told otherwise.

The **in-sync replicas** are the copies that are keeping up with the leader. The **high watermark** marks what all of them have.

| Offset | 0 | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|
| Leader | a | b | c | d | e | f |
| Follower 1 | a | b | c | d | e | |
| Follower 2 | a | b | c | d | | |
| Can consumers read it? | Yes | Yes | Yes | Yes | No | No |

The high watermark sits at offset 4: everything before it is on all in-sync replicas, so consumers stop there.

Use all of these together:

- **Replication factor 3**, with copies in different racks or zones.
- **`acks=all`**, so the leader replies only after every in-sync replica has the record.
- **`min.insync.replicas=2`**, so writes are refused when only one copy remains.
- **Unclean leader election off**, so a lagging copy cannot become leader and erase data.

**The trap:** `acks=all` alone is weak. If the followers fall behind, "all in-sync replicas" can mean just the leader. The minimum of 2 closes that gap.

The price is availability. Lose two of three replicas and that partition refuses writes. If the reply times out, the producer does not know whether the record was stored. With the **idempotent producer**, the broker recognises the retried sequence number and stores it once.

> More in [Kafka architecture and guarantees](/system-design/core-concepts/18-kafka-architecture-and-guarantees).

### What happens when a leader dies?

**The obvious approach** lets the followers decide among themselves. Two can each believe they won, and both accept writes.

Instead, the controller quorum notices the broker's heartbeats stop, chooses a new leader from the in-sync set and raises the partition's **leader epoch**. Producers and consumers get "not the leader", refresh their map and continue. With a few thousand partitions on 430 brokers, one dead broker means only a handful of leader changes. A small cluster with thousands of replicas per broker can see a thousand at once, so the controller applies them in batches.

The old leader may only have been paused. Its epoch is now stale, so followers reject its requests. When it rejoins, it asks where its epoch ended, cuts off the records the new history never contained, and then follows.

**What fails next:** the missing replicas must be rebuilt. Refilling one replacement broker with 8 TB at 100 MB a second takes almost a day, during which another failure leaves one copy and stops writes. Spreading the new copies across many brokers is far faster. Throttle the copying so it does not starve live traffic, but not so much that the exposed window grows.

### When should a consumer commit its offset?

**The obvious approach** commits automatically on a timer. It can commit records that are still being processed, and a crash then skips them.

Commit after the work. Commit first and crash, and the record is skipped. Work first and crash, and it is processed again. Choose the second and make the work safe to repeat:

```
for record in poll():
    apply(record)          -- upsert keyed by record id, or a unique constraint
commit(next_offset)
```

A committed offset is a bookmark, not proof that your database was updated. Kafka transactions can publish results and commit offsets **atomically, inside Kafka**. A write to an external system needs its own idempotency, or must store the offset in the same database transaction as the result and seek to it on restart.

**The trap:** one failing record blocks its whole partition. After a few tries, publish it to a dead letter topic and move on, if order allows.

> See [Idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| A broker dies | A pause of seconds on its partitions | New leaders elected, replicas rebuilt elsewhere |
| A follower falls behind | Nothing at first | Removed from the in-sync set, rejoins when caught up |
| Only one replica left | Writes refused, reads continue | Restore replicas. Producers buffer and retry |
| Controller leader dies | No leader changes for a moment | Another member takes over, data keeps flowing |
| A consumer dies | Its partitions pause | Group rebalances, new owner resumes from the commit |
| Consumers fall behind retention | Records are gone | Alert on lag in time, long before the limit |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| A log, not a queue | Replay and many independent readers | Per-message retries and delays |
| Order per partition | Throughput grows with partitions | Order across the topic |
| At least two in-sync copies | Confirmed records survive a broker | Writes stop when two replicas are unhealthy |
| Consumers pull | Each reads at its own pace | Lag builds quietly unless you watch it |
| Tiered storage | A far smaller cluster | Slower replays of old data |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Kafka keeps messages in order" | In order within a partition only |
| "`acks=all`, so nothing is lost" | Also set the minimum in-sync replicas and disable unclean election |
| "Add consumers to cut lag" | Only up to the number of partitions |
| "Add partitions for the hot key" | One key still lands on one partition |
| "Kafka is exactly once" | Within Kafka, with transactions, not into your database |

**How deep to go:** with one to two years of experience, partitions, consumer groups, offsets and replication are a strong answer. Senior candidates are expected to explain the durability settings and what happens during a leader failure.

## 60-second recall

- **Shape:** topics, partitions, a leader and two followers each.
- **Order:** per partition, chosen by key.
- **Safe write:** three copies, `acks=all`, minimum two in sync.
- **Failover:** controller picks from the in-sync set and raises the epoch.
- **Read:** pull, process, then commit the offset.
- **Storage:** segments, sparse index, old data deleted or tiered.
- **Numbers:** 3.6 PB a week, so retention decides the cluster size.

:::depth Senior | What the idempotent producer and transactions add | They remove duplicates inside Kafka, within clear limits.
The broker gives each producer an id, and the producer numbers its batches per partition. A retried batch with a sequence already seen is dropped, and a gap is refused. A restarted producer gets a new id, so it does not cover an application resending after a crash.

A **transaction** writes to several partitions and commits consumed offsets as one unit:

```
beginTransaction()
send(out_topic, result)
sendOffsetsToTransaction(input_offsets, group)
commitTransaction()
```

A stable transactional id lets the broker fence an older instance of the same producer, so a paused copy cannot commit after its replacement starts. Consumers must use `read_committed`, or they will see aborted records. Such a consumer also waits behind the oldest open transaction, so a long one delays everyone reading that partition.

None of this covers an email sent or a row written elsewhere.
:::

:::depth Senior | Retention, compaction and tiering | Keep history, keep the latest value, or move history somewhere cheaper.
**Time or size retention** deletes old segments, whether or not anyone read them. Deletion works on whole segments, and the active one is never removed, so a quiet partition can keep data longer than the setting says. A consumer that is down longer than the retention loses data, so alert on lag measured in time.

**Compaction** keeps at least the latest value for each key, and a record with a null value deletes the key. A background thread rewrites old segments, so offsets keep their values but have gaps. A reader can still see several versions of a key, because the newest part of the log is not yet compacted. Use it for changelogs, such as the current profile of each user, never for events where every one matters.

**Tiered storage** keeps recent segments on broker disks and older ones in object storage. A broker then holds far less, and replacing a dead one is much quicker because there is less to copy. Reading old data costs more latency. Compacted topics cannot use it.
:::

:::depth Senior | Rebalancing without stopping everyone | Every membership change moves partitions.
When a consumer joins, leaves or stops responding, partitions are reassigned. The old eager protocol paused the whole group while everyone gave up everything. **Cooperative** rebalancing moves only the partitions that need to move, and **static membership** lets a consumer restart quickly without triggering one.

A common surprise: processing a batch takes longer than the allowed poll interval, the group assumes the consumer died, and another one redoes the work. The first may still be running. Fetch fewer records, pause the partition while slow work runs, or move slow work off the polling loop.

Watch the rebalance rate as a health signal. A group that rebalances every few minutes does little useful work, and the usual causes are slow batches, long garbage collection pauses and a deploy that restarts members one by one without static ids.

Before giving up a partition, commit what you finished. In the revoke callback, stop processing, commit and then release. Anything done after the last commit will be done again by the new owner.
:::

:::depth Staff | Controllers and stale leaders | A numbered epoch decides who may write.
A small quorum of controllers, using Raft in KRaft mode, stores which broker leads each partition as a log of metadata changes. Brokers follow that log, so they learn of changes without being told one by one. A new controller leader already has the state and takes over quickly. Run 3 controllers to survive one failure, or 5 to survive two. If the quorum is lost, existing leaders keep serving, but no new leader can be chosen and no topic can change.

When a partition leader fails, the controller picks a new one from the in-sync set and raises the **leader epoch**. A paused old leader may wake up still believing it leads. Followers and the controller reject its stale epoch. When it rejoins, it truncates to the point where its history diverged. Records it accepted with `acks=1` can vanish here.

If every in-sync replica is gone, you must choose. Wait for one to return, and the partition stays unavailable. Elect an out of date replica, and you accept losing records. Choose per topic, and say which.
:::

:::depth Staff | An acknowledgement is not a disk flush | Durability comes from copies, not from fsync.
By default the replicas acknowledge once a record is in the operating system's page cache, and it reaches disk shortly after. One machine losing power is covered by the other copies. All three losing power at once could lose confirmed records.

Rack and zone placement make that unlikely. Forcing a flush on every write removes much of the throughput, because each flush waits for the device. Say which failure your promise covers: "any single broker or zone", not "any failure".

Zone placement has a price. With replicas in three zones, most replication traffic crosses zones: about 4 GB a second here, which cloud providers may bill by the gigabyte. Letting consumers fetch from a replica in their own zone cuts the read side of that bill. They still see data only up to the high watermark.
:::

:::depth Staff | A second region | Copies across regions are asynchronous, and offsets may differ.
Run a separate cluster per region and mirror topics between them. A stretched cluster makes every write wait for a distant replica.

Mirroring lags, so a region failure can lose the latest records. State that as your recovery point, and monitor mirror lag against it. Offsets in the copy are not guaranteed to match, so consumers need translated offsets or must restart from a timestamp and tolerate repeats.

Decide which region accepts writes for each key. If both do, order per key no longer exists across them. Avoid mirroring the same topic in both directions without naming or tagging that stops loops.

Practise the switch back as well. Records written to the old region that never reached the other one must be reconciled or given up.
:::
