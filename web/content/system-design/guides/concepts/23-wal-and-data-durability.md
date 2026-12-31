A write-ahead log is how a database keeps a promise through a power cut. It writes down what it is about to change before it changes the data files, so there is always enough on disk to finish or undo the job.

> **The answer in 30 seconds.** Append each change to a sequential log, and do not write a changed data page to disk until the log describing it is there. Commit returns after the log is flushed up to the commit record. Data pages are written later, and recovery replays the log from the last checkpoint. A local flush survives a crash, not the loss of the machine. For that, a replica must have the log before you acknowledge.

## Why it matters

Changing one row means changing a page, typically 8 KB, that holds other rows too. A transaction may touch many pages in scattered places. Writing all of them at every commit is slow, and dying halfway leaves some changed, some not and perhaps one half written.

The log solves both. Appending small records to the end of one file is cheap, and one flush makes the whole transaction recoverable. The pages can be written whenever convenient.

The same idea sits under replication, change capture, point-in-time recovery, LSM key-value stores and consensus. Understand it once and many durability questions become easy.

## How it works

```board
title: Log first, pages later
group green Commit waits for this: backend walbuf wal
client [0,0] white: Client | waits at COMMIT
backend [1,0] white: Backend process | changes pages in memory
walbuf [2,0] white: WAL buffer | records in LSN order
wal [3,0] green: WAL on disk | flushed to commit LSN
pool [1,1] blue: Buffer pool | dirty pages
data [1,2] yellow: Data files | written later
archive [2,1] yellow: WAL archive | point-in-time recovery
standby [3,1] blue: Standby | receives and replays

client -> backend
backend -> walbuf
walbuf -> wal: fsync
backend -> pool: modify
pool ..> data: checkpoint
wal ..> standby: stream
wal ..> archive
```

### The ordering rule

Every log record has a **log sequence number** (LSN), its position in the log. Each data page remembers the LSN of the last change applied to it.

```text
transaction T changes page 42

1. Append a redo record for the change. It gets LSN 180.
2. Change page 42 in memory and stamp it with 180.
3. At COMMIT, append a commit record at LSN 195.
4. Flush the log through 195, then answer the client.
5. Some time later, write page 42 to the data file.

Rule: page 42 may reach disk only after the log is durable through 180.
```

The rule is **log before page**, not "commit before page". A busy database may write out a page holding uncommitted changes to free memory. That is safe because the log for them is already down, so recovery can undo them or leave them invisible.

Records may describe raw page bytes, an operation on one page, or a logical row change, depending on the engine.

One subtlety: a page write can itself be torn by a power cut, leaving half old and half new. PostgreSQL guards against this by logging a full copy of each page the first time it changes after a checkpoint. MySQL's InnoDB writes pages to a doublewrite area first.

### What "committed" means

`write()` only hands bytes to the operating system, which holds them in memory. `fsync` or `fdatasync` asks it to force them to stable storage, and the drive must honour that rather than parking them in an unprotected cache.

| Commit policy | Client hears success | What a failure can lose |
|---|---|---|
| Flush the log locally | After the commit record is on local disk | Nothing on a process or OS crash. Everything if the disk or machine is lost |
| Also wait for a replica | After the chosen standbys confirm | Depends on the quorum, which node is promoted and how many are lost |
| Flush periodically | Before the next timed flush | The last interval of acknowledged writes |
| Leave it to the OS | After the write call | Whatever was still in memory. Rebuildable data only |

In PostgreSQL this is `synchronous_commit`:

```sql
SET synchronous_commit = off;          -- ack before flushing, may lose recent commits
SET synchronous_commit = local;        -- local flush only
SET synchronous_commit = remote_write; -- standby has handed it to its OS
SET synchronous_commit = on;           -- local flush, standby flush if one is configured
SET synchronous_commit = remote_apply; -- standby has applied it, so reads there see it
```

With `off`, a crash can lose a fraction of a second of commits but does not corrupt the database. You can set it per transaction: relaxed for click logging, strict for payments.

"We fsync every commit, so we cannot lose data" is too broad. It covers a crash on one machine. To survive losing the primary, decide whether a standby must receive, flush or apply each commit, and make sure failover cannot promote a node that is missing it. An asynchronous replica can lag however carefully the primary flushes. See [replication and failover](/system-design/core-concepts/08-replication-failover-and-leader-election).

Redis offers the same policy choice for its append-only file, though that file is not the same design as a database log. `appendfsync always` syncs on each write batch, `everysec` can normally lose about a second, and `no` leaves it to the OS.

### Group commit

A flush takes about as long for one commit as for fifty. So while one flush is running, later transactions append their records, and the next flush covers all of them. Each waits until its own record is durable, so nothing about the guarantee changes.

```
commits/s ≲ commits per flush ÷ (flush time + deliberate wait)

flush = 2 ms, one commit per flush    ->    500 commits/s
flush = 2 ms, 50 commits per flush    -> 25,000 commits/s
waiting behind one flush ≈ commit rate × flush time
```

More concurrency gives bigger groups, and a stalled flush delays the whole group. Turning flushing off is not a faster version of this. It is a different guarantee.

The log is sequential but not free. Every change costs bytes, device bandwidth and replication bandwidth, and a busy primary can saturate log writes before data file I/O. Batch small writes where the business allows, avoid huge transactions and watch commit flush latency separately from query latency.

The log covers everything in the transaction: rows, constraints and an [outbox](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox) row. Publishing that row to a broker afterwards is a separate step with its own failure. See the [PostgreSQL guide](/system-design/technologies/postgresql-for-authoritative-state).

### Checkpoints and recovery

Without checkpoints, recovery would replay the log from the beginning of time. A **checkpoint** writes dirty pages out and records a position from which recovery can start.

After a crash:

1. **Analyse.** Read from the last checkpoint and work out which pages might be stale and which transactions were open. Details differ by engine.
2. **Redo.** Reapply logged changes to any page whose LSN is older than the record. ARIES-style recovery repeats all history, including changes from transactions that never committed.
3. **Deal with the losers.** Some engines undo uncommitted changes. PostgreSQL does not physically undo them: their row versions are simply never visible, under [MVCC](/system-design/core-concepts/42-transaction-isolation-and-mvcc).
4. **Open.** Some engines accept connections before all rollback finishes.

Infrequent checkpoints mean less background writing but a longer replay and more log to keep. A checkpoint that writes too fast causes an I/O spike, so it is spread across the interval.

```
restart time ≳ replay + undo + catching up with the primary
log space    ≳ log rate × how long it must be kept + checkpoint headroom

10 MB/s of log × 2 hours of consumer outage = 72 GB
```

A checkpoint does not mean older log can be deleted. Replicas, change capture, point-in-time recovery or a long operation may still need it.

## Choosing and trade-offs

| You need | Choose | You give up |
|---|---|---|
| No loss on a crash | Flush at commit | Commit latency is at least one flush |
| No loss of the machine | Wait for a standby too | A network round trip, and writes stall if no standby answers |
| Lowest latency, some loss acceptable | Asynchronous commit | A small window of acknowledged writes |
| Recover from a bad delete | Base backup plus archived log | Storage, and restore time |

For **point-in-time recovery**, restore a consistent base backup and replay archived log up to just before the mistake. A copy of the data directory without the log is not enough. Verify archives, monitor that archiving succeeds and rehearse the restore.

### One log, several readers

| Reader | What it takes from the log |
|---|---|
| Physical replication | The records themselves, to build an identical standby |
| Logical decoding and CDC | Committed row changes, for other systems |
| Recovery | Everything since the checkpoint |

A change capture connector has a source position in the database log. That is not its Kafka offset, nor what a downstream view has applied. Across those systems, delivery is at least once unless their commit protocols are deliberately joined.

Other systems reuse the shape with different rules:

- **LSM key-value stores** log each write before adding it to the in-memory table. Once that table is saved as a sorted file and recorded in the manifest, the old log can go.
- **Raft** replicates a log of commands. An entry is normally committed when a majority has it, then applied to a state machine. It is log-first ordering with its own quorum and election rules.
- **[Kafka](/system-design/core-concepts/18-kafka-architecture-and-guarantees)** is itself a log for applications. Its acknowledgement depends on producer settings and in-sync replicas, not on a flush.

A [banking ledger](/system-design/problems/78-banking-ledger-system) wants synchronous local and standby durability, archived log and point-in-time recovery. A [CDC pipeline](/system-design/problems/102-cdc-pipeline) tails committed changes and keeps its source position through replay. A [key-value store](/system-design/problems/03-key-value-store) pairs a log with in-memory tables and sorted files.

> The database log protects database state. It does not include emails, cache writes or broker messages. For that handoff, see [ordered facts and derived views](/system-design/playbooks/ordered-facts-and-derived-views) and [Kafka as a replayable log](/system-design/technologies/kafka-as-replayable-log).

## Failure modes

| Symptom | Cause | Response |
|---|---|---|
| Log volume fills and writes stop | Archiving fails, a replication slot lags, a long transaction or checkpoint pressure | Alert on size, oldest retained position and the reason. Fix the consumer or drop it knowingly |
| Commit p99 spikes | Slow flushes, device stall, checkpoint burst or a slow synchronous standby | Separate local flush time from remote wait, smooth checkpoints |
| Replica can never catch up | The log it needs was removed | Rebuild it from a new base backup. Current rows cannot recreate the missing log |
| Restart takes too long | A large replay or rollback | Tune checkpoints and transaction size, test it and count it in your recovery target |

The classic incident is an abandoned **replication slot**. A consumer is switched off, its slot still tells PostgreSQL to keep the log, and the disk fills days later. `max_wal_size` will not save you: it paces checkpoints and is not a hard cap. `max_slot_wal_keep_size` does bound retention, but a slot that passes it becomes unusable and the replica or connector must be rebuilt. You are choosing which thing breaks.

Raising checkpoint settings does nothing for a stuck slot. Find the oldest position still required and ask why.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "The database writes to disk on commit" | It flushes the log. Data pages follow later |
| "Nothing uncommitted reaches disk" | It can, as long as its log got there first |
| "`write()` returned, so it is saved" | Only a successful flush is, and only if the hardware honours it |
| "fsync means no data loss" | For a crash on one machine. Losing it needs a replica |
| "We have replicas, so no backups" | A bad delete replicates. Recovery needs a backup plus log |
| "Just keep all the log" | It fills the disk, so bound it and alert |

## 60-second recall

- **Rule:** log before page.
- **Commit:** flush the log through the commit record.
- **LSN:** position in the log, also stamped on pages.
- **Group commit:** one flush, many commits, same guarantee.
- **Checkpoint:** limits replay, not necessarily log retention.
- **Recovery:** redo from checkpoint, then undo or hide losers.
- **Machine loss:** needs a replica that already has the log.

:::depth Senior | When fsync fails | Retrying a failed flush can silently lose data.
The intuitive handling of an `fsync` error is to try again. On Linux that is dangerous. After a failed write-back, the kernel may mark the affected pages clean and report the error only once. A second `fsync` then succeeds while the data never reached disk.

PostgreSQL developers found this in 2018, and since the 2019 releases (version 12, also back-ported to older branches) the server by default treats a failed flush as fatal: it panics and recovers from the log, which still holds the changes, instead of trusting the page cache.

The lesson for your own code is broader. If you append to a file and the flush fails, do not acknowledge and do not assume the file holds what you wrote. Treat the outcome as unknown, stop using that file handle and recover from a source you trust.

The same applies to creating files. Flushing a new file's contents does not necessarily persist its name. You also need to flush the directory. The usual safe replacement is: write a temporary file, flush it, rename it over the old one, then flush the directory.
:::

:::depth Senior | A commit whose answer was lost | The one outcome the log cannot tell your client.
The client sends `COMMIT`. The server flushes the log. The network drops before the reply arrives. The transaction is committed, and the client does not know it.

Retrying blindly creates a second transfer. Assuming failure shows the user an error for money that moved.

Give the operation an identity that the client creates before the first attempt, and store it under a unique constraint inside the same transaction:

```sql
BEGIN;
INSERT INTO transfer (request_id, from_acct, to_acct, amount)
VALUES ($1, $2, $3, $4);   -- UNIQUE (request_id)
-- balance updates here
COMMIT;
```

On a timeout, the client retries with the same `request_id`. Either it succeeds for the first time or it hits the constraint, and the server returns the recorded result. This is [idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects), and durable commits do not replace it.

A failover adds a second case. If the standby was asynchronous, the commit and its `request_id` may both be gone, so the retry runs again against the older state. That is consistent within the new primary, but anything already sent outside the database needs reconciliation.
:::

:::depth Staff | Separating log and data I/O | Commit latency is usually the latency of one sequential write path.
Data page writes are deferred and can be spread out. The log flush sits in front of every commit. So when commits are slow, look at the log device first.

Putting the log on its own volume stops checkpoint bursts and large scans from queueing in front of it, and lets you choose storage for low, steady flush latency rather than capacity. It helps less when both volumes share one underlying network or throughput limit, which is common in cloud setups.

Cross-zone synchronous commit adds the round trip to every transaction, often around a millisecond or a few. Because commits group, throughput survives with enough concurrency, but a single session doing sequential small transactions slows sharply. Batch those into one transaction.

Some cloud databases change the shape: they ship log records to a replicated storage service and acknowledge on a quorum there, and the storage layer builds pages from the log. That removes data page writes from the primary. The principle is the same. The log is the durable truth, and pages are a materialised view of it.
:::
