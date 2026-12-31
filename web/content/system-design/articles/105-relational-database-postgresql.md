"Design a database" sounds impossible in 45 minutes. It is really four questions about one machine: how a query finds rows, what makes a commit survive a crash, how readers and writers avoid blocking each other, and who cleans up afterwards.

> **The answer in 30 seconds.** Keep table and index data in 8 KB pages cached in memory. Before acknowledging a commit, flush a sequential write-ahead log, and write the data pages later. Keep old row versions so each reader sees a consistent snapshot, and vacuum away versions nobody can see.

## Functional requirements

1. Run SQL: inserts, updates, deletes, joins and aggregates.
2. Transactions with atomicity, isolation and durability.
3. Fast point and range lookups through indexes.
4. Handle data much larger than memory, and recover after a crash.

**Out of scope:** sharding across machines. Design one primary well, then add replicas.

**Ask before designing:** one machine or distributed, short transactions or analytics, and how much data may be lost when the machine dies?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Durability | No committed transaction lost in a crash | Flush the log before acknowledging |
| Commit latency | p99 under 5 ms | Sequential log writes, shared flushes |
| Throughput | 50,000 transactions a second | Cache hits and short locks |
| Concurrency | Reads do not block writes | Multiple row versions |
| Recovery | Back within minutes | Regular checkpoints |

## Capacity estimates

Take 1 TB of data, 256 GB of cache, and 50,000 transactions a second of which 30% write. Assume the rows in active use are about 200 GB.

| Estimate | Working | So what |
|---|---|---|
| Pages | 1 TB ÷ 8 KB = about 125 million | Memory holds a quarter of them |
| Cache | 200 GB of hot data fits in 256 GB | Most reads hit memory, only because of that assumption |
| Commits | 30% of 50K = 15,000 a second | At 1 ms per flush, one by one is impossible |
| Log volume | 15,000 × 1 KB = 15 MB/s | Easy for one SSD |
| Connections | 10,000 clients × 10 MB per process = 100 GB | Pool them down to a few hundred |

Say this aloud: **many commits must share one disk flush**, which is called group commit.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Heap page | Row versions of a table | File + page number |
| Row version | Data, creating and deleting transaction ids | Page + slot |
| B-tree index | Sorted keys pointing at row versions | Key |
| Log record | One change to a page | Log sequence number (LSN) |
| Commit status | Committed or aborted per transaction | Transaction id |

```
one 8 KB heap page
  header         page LSN, free space bounds
  line pointers  [1][2][3] ──► grow forward
  free space
  row versions            ◄── grow backward
     each: xmin, xmax, pointer to newer version, columns

index entry   (key)  ->  (page number, line pointer)
```

An index points at a line pointer, not at a byte position, so rows can be moved within a page without touching any index. The log is what makes data durable. The pages are its materialised form.

## API design

```
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT balance FROM accounts WHERE id = 7 FOR UPDATE;
UPDATE accounts SET balance = balance - 50 WHERE id = 7;
COMMIT;
```

Clients speak a binary protocol over a stateful connection. Retry the **whole transaction** on a serialization failure or deadlock. If the connection drops during `COMMIT`, the outcome is unknown, so make the transaction safe to repeat or check for its effect first.

## High-level design

### How do readers and writers stay out of each other's way?

| | Locks only | Versions in the table (PostgreSQL) | Versions in an undo log (InnoDB, Oracle) |
|---|---|---|---|
| Reader meets writer | Waits | Reads the old version | Rebuilds the old version |
| Update costs | Cheap | A new row copy, maybe new index entries | Change in place plus undo |
| Cleanup | None | Vacuum the table | Purge the undo log |

**My advice:** keep versions. Waiting readers make a busy system crawl. Putting old versions in the table, as PostgreSQL does, makes rollback and recovery simple and pushes the cost into vacuum. Say that cost out loud.

> Background: [Isolation and MVCC](/system-design/core-concepts/42-transaction-isolation-and-mvcc).

### Draw this

```board
group blue Query path: client pool backend
group green Durability: wal disk standby

client [0,0] white: Application | SQL over TCP
pool [1,0] white: Connection pooler | reuses server processes
backend [2,0] blue: Backend process | parse, plan, execute
cache [3,0] blue: Buffer pool | 8 KB pages in memory
files [3,1] yellow: Data files | heap and index pages
wal [2,1] green: Write-ahead log | flushed before commit ack
ckpt [3,2] white: Checkpointer | writes dirty pages
vacuum [0,1] red: Autovacuum | removes dead versions
standby [2,2] yellow: Standby | replays the log
disk [1,2] yellow: Log archive | point-in-time restore

client -> pool
pool -> backend
backend -> cache
cache -> files: miss
backend -> wal
wal ..> standby: stream
wal ..> disk
ckpt ..> files
vacuum ..> wal: cleanup is logged
```

Build it up in this order:

1. **Pages on disk**, cached in a buffer pool.
2. **Indexes**, so a lookup reads 3 or 4 pages instead of millions.
3. **The log**, so memory can be lost safely.
4. **Versions and vacuum**, for concurrency.
5. **A standby and an archive**, for machine and human failure.

### One update, end to end

1. The pooler hands the transaction to a free backend process.
2. The backend parses the `UPDATE` and the planner picks the index on `id`.
3. It walks the index to a page number and slot, and loads that page into the buffer pool if needed.
4. It marks the old version with its transaction id, writes a new version, and appends log records.
5. `COMMIT` flushes the log up to the commit record and replies.
6. Much later, the checkpointer writes the page and vacuum removes the old version.

## Deep dives

### How does a query find one row in 1 TB?

**The obvious approach** reads the table from the start. At 1 GB a second, 1 TB takes about 17 minutes.

**Instead**, keep a B-tree: sorted keys in 8 KB pages, each pointing to children. A page holds a few hundred keys, so four levels cover billions of rows. A lookup reads 3 or 4 index pages, then the heap page. The upper levels are used by every query and stay cached, so a miss usually costs one or two disk reads.

Leaf pages link to their neighbours, which makes range scans and `ORDER BY` cheap. An index that contains every column the query needs can skip the heap, if the page is known to be visible to everyone.

```
planner: estimated rows small  -> index scan  (random reads)
         estimated rows large  -> sequential scan (one ordered read)
```

**What fails next** is writes. Every index must be updated, and a full page splits in two. Random keys such as random UUIDs touch leaf pages all over the tree, so more of it must be in memory and more pages are dirtied, each needing a full copy in the log after a checkpoint. Time-ordered keys append at one edge. Add indexes for queries you have, not queries you imagine.

> See [Indexing](/system-design/core-concepts/10-indexing-and-query-optimization).

### What happens when you commit?

**The obvious approach** writes every changed data page to disk before replying. One transaction may change a heap page and several index pages in different places, and each is 8 KB for a change of a few bytes.

**Instead**, write a small description of each change to one sequential log, and flush only that:

```diagram
UPDATE -> change page in memory, append log record in memory
COMMIT -> append commit record, flush log to disk, reply OK
later  -> checkpointer writes the changed page to the data file
```

The rule is **log first**: a changed page may not reach disk before the log record describing it.

A flush takes about 1 ms, so one at a time allows 1,000 commits a second. While one flush runs, later commits queue and share the next:

```
on commit at LSN L:
    while flushed_lsn < L:
        if nobody is flushing:  flush everything buffered, set flushed_lsn
        else:                   wait for that flush to end
```

At 15,000 commits a second, each flush carries about 15 of them. `synchronous_commit = off` replies before the flush. It is faster, and a crash can lose the last moments of acknowledged commits. It does not corrupt the database. Say which you chose.

**What fails next** is the flush itself. Commit latency is mostly the log disk, so a slow or shared volume raises it for every writer at once. Put the log on storage with low, steady flush times, and alert on that number directly. A very large transaction is the other trap: it writes a great deal of log, which a standby must receive and replay, so lag jumps. Break bulk loads and backfills into batches, each safe to run again.

With a synchronous standby, the commit also waits one network round trip. Shared flushes keep throughput up, but every transaction holds its row locks for that longer time, so a hot row serves fewer updates a second.

> See [Write-Ahead Log](/system-design/core-concepts/23-wal-and-data-durability).

### How does the database recover from a crash?

**The obvious approach** replays the log from the first day. Recovery would take longer every week.

**Instead**, a **checkpoint** periodically writes dirty pages and records where recovery may start. After a crash, replay forward from there. Each page stores the LSN of its last change, so replay is safe to repeat:

```
for record in log from checkpoint_redo_point:
    page = read(record.page)
    if page.lsn < record.lsn: apply(record, page); page.lsn = record.lsn
```

A crash can also leave half an 8 KB page on disk, and a small change cannot repair that. So the first change to a page after a checkpoint logs the **whole page**, and recovery starts from that clean copy.

PostgreSQL needs no undo pass. An unfinished transaction is never marked committed, so its row versions are simply invisible.

**What fails next** is the trade between recovery and steady load. Frequent checkpoints mean fast recovery but more full-page writes, and a rushed checkpoint floods the disk and raises commit latency. Spread its writes across most of the interval.

### Which row version do you see?

**The obvious approach** locks a row for readers and writers alike. One report reading a million rows then stops every payment that touches them.

**Instead**, every version records `xmin`, the transaction that created it, and `xmax`, the one that deleted or replaced it. A transaction takes a **snapshot** of which others had committed:

```
visible(version):
    if xmin is not mine and not committed in my snapshot:  no
    if xmax is empty or is only a row lock:                yes
    if xmax is mine or committed in my snapshot:           no
    yes
```

| Level | Snapshot taken | Still possible |
|---|---|---|
| Read Committed (default) | Each statement | Two reads in one transaction differ |
| Repeatable Read | Once per transaction | Write skew |
| Serializable | Once, plus dependency checks | No anomalies, but you must retry aborts |

Two writers of the same row never run together: the second waits for the first. Then under Read Committed it rechecks its condition against the new version, and under Repeatable Read it fails and you retry.

**Write skew:** two doctors each check that the other is on call, then both go off call. Each wrote a different row, so no lock stopped them. Use Serializable, or lock the rows you based the decision on.

**What fails next** is a deadlock: two transactions update rows 1 and 2 in opposite orders. The database detects the cycle and aborts one. Lock rows in a fixed order, and retry.

### Why does the table keep growing?

**The obvious approach** deletes the old version at update time. Some transaction may still need it, so it must stay.

**Instead**, **vacuum** runs later. It finds versions that no open transaction can see, removes their index entries, then frees their space for reuse. Usually the file does not shrink.

Three traps:

- **One old transaction** left open for hours stops cleanup for everyone. So does an abandoned replication slot with `hot_standby_feedback`. Tables bloat and queries slow down.
- **Default triggers are proportional.** Autovacuum waits for about 20% of a table to change. On a 500 million row table that is 100 million dead versions. Lower the threshold for large, busy tables.
- **Transaction ids are 32-bit** and wrap around. Vacuum **freezes** old rows to mark them permanently visible. If that falls too far behind, the database stops accepting writes to protect itself. Monitor the oldest transaction age.

If an update changes no indexed column and the new version fits on the same page, no index entry is added. This is a HOT update, and leaving some free space per page helps it happen.

### What breaks, and what happens next?

| Failure | What happens | Recovery |
|---|---|---|
| One backend crashes | All sessions are reset to protect shared memory | Replay the log, clients reconnect |
| Power loss | Service stops | Replay from the last checkpoint |
| A disk flush reports failure | The server stops itself rather than retry | Recover from the log, check the disk |
| Data disk dies | Primary is lost | Promote the standby |
| Someone drops a table | Replicas drop it too | Restore a backup, replay the log to just before |
| Standby or archive stalls | Log piles up on the primary | Alert on retained log, limit slot retention |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Write-ahead log | Fast, durable commits | Every change written twice |
| Versions in the table | Readers never wait for writers | Vacuum and bloat |
| B-tree indexes | Fast point and range reads | Random writes and page splits |
| Process per connection | Strong isolation | Few connections, so a pooler |
| Synchronous standby | No loss on failover | Slower commits, stalls if it is gone |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Commit writes the row to disk" | Commit flushes the log, pages follow later |
| "MVCC means there are no locks" | Writers of the same row still block |
| "Repeatable Read is fully safe" | It allows write skew |
| "Just add more connections" | Pool them, because each is a process |
| "Replicas scale everything" | They scale reads, and can be stale |

**How deep to go:** with one to two years of experience, buffer pool, B-tree, log and versions is a strong answer. Senior candidates are expected to discuss vacuum, checkpoints and isolation anomalies.

## 60-second recall

- **Storage:** 8 KB pages, cached in memory.
- **Lookup:** B-tree, three or four levels, then the heap page.
- **Commit:** log flushed, then reply. Pages later.
- **Recovery:** replay the log from the last checkpoint.
- **Concurrency:** versions with `xmin` and `xmax`, judged by a snapshot.
- **Cleanup:** vacuum frees dead versions and freezes old ids.
- **Line to remember:** the log is flushed before you hear "committed".

:::depth Senior | How a query gets a plan | The same SQL can be fast or a disaster.
The query is parsed, checked against the catalog, then the planner estimates the cost of several ways to run it: sequential or index scan, and nested loop, hash or merge join. It uses statistics about row counts and value distribution gathered by `ANALYZE`.

| Join | Good when |
|---|---|
| Nested loop | One side is tiny and the other is indexed |
| Hash join | Large unsorted inputs, the smaller fits in memory |
| Merge join | Both sides are already sorted on the join key |

Stale or misleading statistics cause the classic failure: the planner expects 10 rows, gets a million and picks a nested loop, so an inner lookup runs a million times. Look at `EXPLAIN ANALYZE` and compare estimated with actual rows.

Correlated columns fool it too, such as city and country, because it multiplies their selectivities as if independent. Extended statistics can fix that. An index is not always better. If a query needs a large share of the table, reading it in order is cheaper.
:::

:::depth Senior | What the buffer pool evicts | A big scan should not flush the hot pages.
PostgreSQL uses a clock sweep: each page has a small usage counter, and a moving hand lowers counters until it finds an unused, unpinned page. It is cheaper than a strict least-recently-used list under heavy concurrency.

A backend pins a page while using it, so it cannot be evicted mid-read, and takes a short lock on it while changing it. A thousand sessions updating one page queue on that lock, which is a hotspot no index can fix.

Large sequential scans reuse a small ring of buffers, so one report does not push out everything else. A dirty page must have its log flushed before it is written.

The operating system also caches the files, so very large buffer pools can hold the same page twice. The usual starting point is about a quarter of memory, then measure.

Watch the hit ratio together with read latency. A high ratio can still hide one query that reads millions of cached pages.
:::

:::depth Senior | Replicas and reading your own write | A standby is behind until proven otherwise.
Physical replication ships the log to a standby that replays it. Asynchronous is the default: fast, and a failover can lose recent commits.

Synchronous commit has levels. The primary can wait for the standby to receive the log, to flush it to disk, or to apply it so reads there see it. Only flushing protects against losing both machines' memory, and only applying gives fresh reads on that standby. With a single synchronous standby, its failure stalls writes.

A user who saves and reloads may read a stale replica. Send that read to the primary, or remember the commit's LSN and use the replica only once it has replayed past it.

Long queries on a standby can conflict with replay that removes rows they still need, so they are cancelled, or they hold back vacuum on the primary.

Failover needs one authority to promote and to fence the old primary, or two servers accept writes. See [replication and failover](/system-design/core-concepts/08-replication-failover-and-leader-election).
:::

:::depth Staff | When one primary is not enough | Sharding gives up what made SQL pleasant.
Go in order: fix queries and indexes, pool connections, cache, add read replicas, scale the machine up, partition large tables, and only then shard.

Pooling in transaction mode gives the biggest gain, since a connection is held only while a transaction runs. It breaks features that live on a session, such as temporary tables or session settings, so check the application first.

Partitioning splits a table inside one server and makes dropping old data cheap, because removing a partition creates no dead versions. Sharding splits across servers and costs you cross-shard joins, transactions and unique constraints. Choose a key that keeps a tenant's or user's rows together so most transactions stay on one shard.

See [sharding and partitioning](/system-design/core-concepts/09-sharding-and-partitioning) and the [PostgreSQL field guide](/system-design/technologies/postgresql-for-authoritative-state).

Move to shards while you can still copy data with headroom to spare, using logical replication, and keep a way back until the cutover has proved itself.
:::
