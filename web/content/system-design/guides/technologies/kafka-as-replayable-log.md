Kafka is a distributed log. Producers append records to the end, and each consumer keeps its own place, so reading a record does not remove it.

> **The answer in 30 seconds.** Use Kafka when several consumers need the same events, at their own pace, with the option to replay them. Choose the partition key for the order you need, run three replicas with `acks=all` and a minimum of two in sync, and make every consumer safe to run twice. For a single pool of workers running short jobs, a simple queue is less to operate.

## When to reach for it

| You need | Kafka gives you | Think twice when |
|---|---|---|
| Many independent readers of one event | Consumer groups with separate positions | There is exactly one reader |
| Rebuild a view or fix a bug by replaying | Retention by time or size | Nobody will ever replay |
| Absorb a burst without losing data | A durable buffer on disk | The caller needs the result now |
| Per-entity ordering | Order within a partition | You need one global order at high volume |
| Change capture from a database | Keyed, compacted topics | The database has one small consumer |
| Per-message delay, priority or retry | Very little | That is the main requirement |

**Rough numbers to quote:** a broker can move hundreds of megabytes a second on good disks and network, and a partition is commonly planned at about 10 MB a second. Both depend heavily on record size, batching and compression. The default record size limit is about 1 MB.

## How it works

### Topics, partitions and offsets

A **topic** is a named stream. It is split into **partitions**, and each partition is an append-only file sequence on a broker. Every record in a partition gets an increasing number, its **offset**.

```board
title: One topic, two consumer groups
prod [1.5,0] white: Producer | picks partition by key
p0 [0.5,1] purple: Partition 0 | seats A to F | leader on broker 1
p1 [2.5,1] purple: Partition 1 | seats G to M | leader on broker 2
c1 [0,2] blue: Billing consumer 1 | group billing
an [1.5,2] white: Analytics | its own group | its own offsets
c2 [3,2] blue: Billing consumer 2 | group billing

prod -> p0
prod -> p1
p0 -> c1
p1 -> c2
p0 ..> an
p1 ..> an
```

Order is guaranteed **within one partition only**. There is no order across partitions.

The producer chooses the partition. With a key, the default is a hash of the key modulo the partition count, so all events for `order-42` land together and stay in order. Without a key, records are spread in batches.

### Consumer groups

Inside a group, each partition is read by exactly one consumer at a time. Twelve partitions allow at most twelve busy consumers in a group, and a thirteenth sits idle. Different groups read everything independently, which is why adding a fraud checker does not slow billing down.

When a consumer joins or dies, partitions are reassigned. This is a **rebalance**. Processing pauses for the partitions that move, and whoever takes over starts from the last committed offset.

A consumer that takes too long between polls is treated as dead. The default `max.poll.interval.ms` is five minutes. Its partitions move elsewhere while it is still working, and the work happens twice.

### Replication and acknowledgments

Each partition has one **leader** and some **followers** on other brokers. Followers that are caught up form the **in-sync replica set** (ISR).

| Setting | Meaning | Default | Use for data you care about |
|---|---|---|---|
| Replication factor | Copies of each partition | 1 on a plain broker | 3 |
| `acks` | Who must confirm a write | `all` since 3.0 | `all` |
| `min.insync.replicas` | Smallest ISR that still accepts `acks=all` | 1 | 2 |
| `unclean.leader.election.enable` | May a lagging replica become leader | `false` | `false` |

The second and third rows work together. `acks=all` means all replicas **currently in the ISR**. If the followers fall behind, the ISR shrinks to the leader alone, and `all` means one machine. Setting the minimum to 2 makes the broker reject writes instead.

With three copies and a minimum of two, you survive one broker loss with no acknowledged data lost and writes still flowing. Lose two and writes stop. That is the correct failure.

Consumers only see records that all in-sync replicas have, so a failover does not take back something already read.

```properties
# producer
acks=all
enable.idempotence=true
compression.type=lz4
# topic (replication factor is set when you create it)
replication.factor=3
min.insync.replicas=2
```

The idempotent producer, on by default in recent versions, numbers each batch so a retried send is not appended twice. It does not protect you if your application calls `send` twice.

### Offsets and delivery guarantees

A consumer records progress by committing an offset. Where you commit decides what a crash does.

| Order of steps | A crash in the middle | Name |
|---|---|---|
| Commit, then process | The record is skipped | At most once |
| Process, then commit | The record runs again | At least once |

Choose at least once and make processing safe to repeat:

```sql
-- apply each event once, in one database transaction
INSERT INTO processed (event_id) VALUES ($1) ON CONFLICT DO NOTHING;
-- if a row was inserted, apply the change, otherwise skip
```

Watch out for `enable.auto.commit`, which is on by default. It commits on a timer, during later polls. If you hand records to another thread and keep polling, offsets can be committed for work that never finished. Turn it off and commit yourself.

> See [idempotency and exactly-once effects](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### Exactly once, and where it stops

Kafka transactions let a producer write to several partitions and commit consumer offsets as one unit. Consumers that set `isolation.level=read_committed` see all of it or none. The default is `read_uncommitted`, so you must set this.

That covers read from Kafka, process, write to Kafka. It does **not** cover a card charge, an email or a row in your database. For those you still need an idempotency key at the destination.

### Retention and compaction

By default records are kept for seven days, then whole old segments are deleted, whether or not anyone read them. A consumer that is down longer than that loses data.

A **compacted** topic instead keeps at least the latest record for each key. It suits "current state of every user". It does not keep history, so it is not an audit log. A record with a null value deletes the key.

## Scaling and failure

### Choosing the partition count

Take the larger of two figures, then leave headroom.

```
by throughput:  peak 60 MB/s / 10 MB/s per partition        = 6
by consumers:   peak 20,000 msg/s / 500 msg/s per consumer  = 40
choose:         48 to 64 partitions
```

The consumer figure usually wins, because processing is slower than appending. You can add partitions later but cannot remove them, and adding them changes which partition a key maps to. Events for one key can then be in two places, and ordering breaks during the change. Over-provision modestly at the start. Each partition costs files, memory and recovery time, so do not create thousands by reflex.

### Hot partitions

If one key carries half the traffic, one partition and one consumer carry half the work. More brokers do not help.

- **Order matters** (a seat, a bank account): keep the key. Make the consumer faster, or batch its writes.
- **Order does not matter** (click counts): add a suffix such as `ad-9#3`, then merge partial counts downstream.

An [ad click aggregator](/system-design/problems/98-ad-click-prediction) or a [top-k ranking](/system-design/problems/14-top-k-rankings) hits this with popular items.

### Lag is the health metric

Lag is the newest offset minus the committed offset. Convert it to time: 3 million records behind at 5,000 a second net drain rate is ten minutes. Alert on lag age, not only count.

To drain faster, add consumers up to the partition count, batch writes to the destination, or process different keys in parallel within a consumer while committing only completed offsets.

### Poison messages

A record that always fails blocks its partition, because Kafka has no per-message acknowledgment in a consumer group. Retry a few times, then publish it to a dead letter topic and move on. You build that yourself. Skipping it breaks ordering for that key, so for a state machine you may have to park every later event for that key too.

### When a broker dies

A controller picks a new leader from the ISR, clients refresh metadata and retry. You see a short stall on the affected partitions. Current Kafka runs its own Raft quorum for cluster metadata (KRaft), and version 4.0 removed the ZooKeeper dependency.

### Publishing safely from a database

Writing to the database and then to Kafka leaves a gap where one succeeds and the other fails. Use a transactional outbox or change data capture, as in a [CDC pipeline](/system-design/problems/102-cdc-pipeline). The wider pattern is [ordered facts and derived views](/system-design/playbooks/ordered-facts-and-derived-views).

## When not to use it

- You want a job queue with delays, priorities and per-job retries. Use a queue service or a database table. See [message queues](/system-design/core-concepts/17-message-queues-fundamentals).
- The caller is waiting for the answer. Call the service directly.
- You need to look up events by anything other than position. Kafka has no secondary index.
- Volume is tiny. A [PostgreSQL](/system-design/technologies/postgresql-for-authoritative-state) outbox and one worker is enough.
- You need to push to millions of individual users. A topic per user does not scale well. Consume from Kafka into connection gateways.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Kafka keeps messages in order" | In order within a partition, so the key is the entity that needs order |
| "Kafka gives exactly once" | Within Kafka with transactions, and my sink is idempotent for the rest |
| "Add consumers to go faster" | Only up to the partition count |
| "`acks=all` means it is safe" | Also three replicas and `min.insync.replicas=2` |
| "Put Kafka between the services" | Name who consumes, what they replay and what lag is acceptable |
| "Store the video in the message" | Store the file elsewhere and send its key |

## 60-second recall

- **Model:** topic, partitions, offsets. Reading does not delete.
- **Order:** per partition. The key picks the partition.
- **Parallelism:** one consumer per partition per group.
- **Safety:** replication 3, `acks=all`, minimum ISR 2.
- **Delivery:** commit after processing, and make processing repeatable.
- **Operate:** watch lag as time, plan partitions early, handle poison records.
- **Retention:** seven days by default. Compaction keeps latest per key, not history.

:::depth Senior | Why an append-only log is fast | The disk does the easy kind of work.
A broker appends to the end of a file and lets the operating system page cache hold recent data. Consumers that keep up are served from memory, without a disk read. Old data is read sequentially, which disks handle far better than random access.

Records travel in batches, compressed by the producer and usually stored as they arrive, so the broker does little per message. Without TLS, the broker can also send file data to the socket without copying it through the application.

This explains the tuning knobs. `linger.ms` makes the producer wait a few milliseconds to build bigger batches, trading a little latency for much higher throughput. Larger batches compress better.

It also explains a failure pattern. A consumer replaying last week reads cold data from disk and competes with live traffic for disk bandwidth and page cache. A large backfill can raise latency for everyone, so throttle it with quotas, or let tiered storage serve old segments from object storage.

Note that the default does not force each write to disk before acknowledging. Durability comes from copies on several brokers. Three replicas in three zones matter more than flush settings.
:::

:::depth Senior | Rebalances | The pause nobody budgets for.
The classic protocol could stop the whole group while partitions were reshuffled. Cooperative rebalancing moves only the partitions that need to move, and newer brokers and clients support a protocol where the broker coordinates assignment incrementally.

Deployments are the usual trigger. Restarting 40 consumers one by one can cause 40 rebalances. Static membership, set with `group.instance.id`, lets a restarted consumer reclaim its partitions if it returns within the session timeout.

Handle revocation in code. Before giving up a partition, finish or abandon in-flight records and commit what completed. A consumer that was paused by garbage collection can wake after losing the partition and still write to your database. Kafka rejects its offset commit, but your database knows nothing about that. Guard the sink with a version or a condition:

```sql
UPDATE projection SET data = $2, source_offset = $3
WHERE  id = $1 AND source_offset < $3;
```

Offsets from one partition only compare within that partition, which holds here because a key stays on one partition unless you change the count.
:::

:::depth Staff | Retrying without blocking | Retry topics trade order for progress.
A downstream service fails for one customer. Retrying inline stalls every other customer on that partition. The common answer is a chain of retry topics, such as `orders.retry.1m`, `orders.retry.10m` and `orders.dlq`. The main consumer publishes the failed record onward and commits. A retry consumer waits until the record is old enough, then tries again.

The cost is order. A later "cancel order" can now run before the retried "create order". Decide per topic whether that is acceptable.

If it is not, keep a set of blocked keys. When a record for `order-42` fails, store it in a database table, mark the key blocked, and append later records for that key to the same table. A separate worker drains the table in order and unblocks the key. You have built a small per-key queue, and you must make its state survive a rebalance.

Also decide who reads the dead letter topic. Without an owner, an alert and a replay tool, it is just a slower way to lose data.
:::

:::depth Staff | Multi-region | A copy of a log is not the same log.
Replicating between regions, for example with MirrorMaker 2, is asynchronous. A regional failure loses whatever had not crossed yet, and that window grows with lag. Offsets are not guaranteed to match between clusters, so consumers need translated offsets or must tolerate reprocessing from an earlier point.

The simpler design gives each region its own cluster, produces locally, and mirrors into region-prefixed topics that a global consumer reads. Each entity has one home region that writes it, so there is no conflict to resolve.

Active writes to the same key in two regions give you two orders with no truth between them. If the business needs that, define the merge rule first, such as adding counters or last writer by version.

Stretching one cluster across zones is normal. Stretching it across distant regions makes every `acks=all` write pay the round trip, and a network split can stall producers. Do it only when losing a single acknowledged record is unacceptable and the regions are close.
:::
