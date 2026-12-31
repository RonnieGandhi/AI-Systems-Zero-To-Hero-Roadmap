PostgreSQL is a relational database that can refuse bad data for you. Transactions, constraints and locks mean a rule such as "never sell the same seat twice" holds even when a hundred requests race.

> **The answer in 30 seconds.** Make PostgreSQL your default source of truth. Pick it when several rows must change together, or a rule must hold under concurrency. Scale it with indexes first, then read replicas, then partitioning, and shard only when measured write volume or data size forces you. Say which rule the database enforces and which query each index serves.

## When to reach for it

| You need | PostgreSQL gives you | Think twice when |
|---|---|---|
| Money, stock, bookings | Transactions and constraints | Writes for one table exceed what one machine can absorb |
| Uniqueness under races | A unique index | Uniqueness must span many independent shards |
| Flexible queries and reports | Joins, secondary indexes, a query planner | Reports scan billions of rows all day |
| Semi-structured fields | `jsonb` with GIN indexes | Nearly everything is one opaque document you never query |
| A small job queue | `FOR UPDATE SKIP LOCKED` | Many consumers need to replay history |
| Modest search or vector lookup | Full-text search, the `pgvector` extension | Search is the product |

**Rough numbers to quote:** a well-provisioned primary handles thousands to tens of thousands of simple write transactions a second, and more indexed reads than that. Treat this as a starting guess, not a promise. Row size, index count, disk flush time and lock contention move it by an order of magnitude.

Most interview designs never reach those limits. Say so, with the estimate, before you reach for a distributed store.

## How it works

### Transactions and the isolation you actually get

A transaction either commits all of its changes or none. Isolation decides what concurrent transactions can see of each other.

| Level | What each statement sees | What can still go wrong |
|---|---|---|
| Read Committed (the default) | Data committed before that statement began | A read followed by a later write can act on stale data |
| Repeatable Read | One snapshot for the whole transaction | Two transactions can each break a rule that spans rows |
| Serializable | A result equal to some one-at-a-time order | Some transactions abort and must be retried |

The default surprises people. Reading a balance, checking it in application code and then writing the new value is a race. Two requests both read 100, both approve a withdrawal of 80, and one overwrites the other.

The fix is to put the check inside the write:

```sql
UPDATE accounts
SET    balance = balance - 80
WHERE  id = 42 AND balance >= 80
RETURNING balance;
```

The second writer waits for the first to commit, then checks the `WHERE` clause again against the new row. One row back means success. No row back means refused. This single statement is the most useful pattern on this page.

### Four tools for enforcing a rule

| Tool | Use it when | Example |
|---|---|---|
| Unique constraint | The rule is "only one of these" | One payment per idempotency key |
| Conditional update | The rule concerns one existing row | Stock never goes below zero |
| `SELECT ... FOR UPDATE` | You must read several rows, decide, then write | Move money between two accounts |
| Exclusion constraint | Rows must not overlap | Room bookings |

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE bookings (
  id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  room_id  bigint NOT NULL,
  during   tstzrange NOT NULL,
  EXCLUDE USING gist (room_id WITH =, during WITH &&)
);
```

No application code can create two overlapping bookings for a room. The insert fails instead.

`FOR UPDATE` has two traps. It cannot lock a row that does not exist yet, so "check nobody has this username, then insert" still needs a unique constraint. And two transactions that lock the same rows in opposite order deadlock. PostgreSQL detects this and aborts one. Lock in a fixed order, such as by ascending account ID.

> The wider pattern: [Safe commands and exclusive state](/system-design/playbooks/safe-commands-and-exclusive-state) and [isolation and MVCC](/system-design/core-concepts/42-transaction-isolation-and-mvcc).

### MVCC: why readers do not block writers

An update does not overwrite a row. It writes a new version and leaves the old one for transactions that started earlier. This is multiversion concurrency control.

Readers therefore never wait for writers. The cost is dead row versions that `VACUUM` must reclaim, normally through autovacuum. A transaction left open for hours stops cleanup of everything that died after it began, so tables and indexes grow. Keep transactions short, and never hold one open while you call a payment provider.

### Indexes: design them from the query

Write the query first, then the index.

```sql
SELECT id, total, created_at
FROM   orders
WHERE  user_id = 7 AND status = 'paid'
ORDER  BY created_at DESC, id DESC
LIMIT  20;

CREATE INDEX CONCURRENTLY orders_user_feed
  ON orders (user_id, status, created_at DESC, id DESC);
```

Equality columns go first, then the sort columns. The database jumps to the right place, reads 20 entries and stops.

| Index type | Good for |
|---|---|
| B-tree (default) | Equality, ranges, ordering |
| GIN | `jsonb` keys, arrays, full-text search |
| GiST | Ranges, geometry, exclusion constraints |
| BRIN | Huge tables whose physical order follows the column, such as time |

Every index makes writes slower and uses memory. A partial index such as `WHERE status = 'pending'` stays tiny when only a few rows matter. A foreign key does not create an index on the referencing column, so add it yourself when you join or delete through it.

Check the plan with `EXPLAIN (ANALYZE, BUFFERS)`. Note that `ANALYZE` really runs the statement. Look at rows read compared with rows returned. An index that reads a million entries to return 20 is the wrong index.

For pagination, avoid large `OFFSET` values, because the database reads and discards every skipped row. Ask for rows after the last one seen:

```sql
AND (created_at, id) < ($last_created_at, $last_id)
```

> Go deeper: [Indexing and query optimization](/system-design/core-concepts/10-indexing-and-query-optimization).

## Scaling and failure

Climb this ladder in order, and say which rung your estimate needs.

1. **Fix queries and indexes.** Often a hundredfold gain for free.
2. **Pool connections.** Each connection is a server process with its own memory, and the default limit is 100. A pooler such as PgBouncer lets thousands of clients share a few dozen connections.
3. **Scale up.** Modern machines are very large.
4. **Cache and add read replicas** for reads that may be slightly old.
5. **Partition** large tables, mainly to make old data cheap to drop and indexes smaller. All partitions still live on one server.
6. **Shard** by a key that keeps each transaction on one machine, such as tenant or account.

```board
title: One primary, replicas and recovery
app [0,0] white: Application | writes and fresh reads
pool [1,0] white: Connection pool | PgBouncer
primary [2,0] green: Primary | accepts every write | WAL on disk
replica [3,0] blue: Read replica | stale-tolerant reads
archive [2,1] yellow: Backup and WAL | point-in-time recovery
relay [1,1] purple: Outbox relay | publishes events

app -> pool
pool -> primary
primary ..> replica
primary ..> archive: archive
primary ..> relay: unsent events
```

### Durability and what you can lose

Every change is written to the write-ahead log (WAL) before the data files. On commit, the primary flushes that log to disk, so a crash and restart loses no acknowledged transaction.

Losing the whole machine is different. Replication is **asynchronous by default**. A primary can confirm a commit and die before any replica has it.

| Setting | Commit waits for | Trade |
|---|---|---|
| `synchronous_commit = off` | Nothing on disk yet | Fast, can lose the last fraction of a second on a crash |
| Default, no synchronous standby | Local WAL flush | Loses recent commits if the primary is destroyed |
| Synchronous standby | Flush on the primary and a standby | Survives losing one machine, adds a round trip |
| `remote_apply` | Standby has applied it | Reads on that standby see the write |

With one synchronous standby, writes stall if it goes away. Run two or more candidates and require any one of them.

Replicas are not backups. A bad `DELETE` replicates faithfully. You need base backups plus archived WAL so you can restore to the minute before the mistake, and you need to have tested the restore.

Failover is not built in. A tool such as Patroni, or your cloud provider, promotes a replica and must ensure the old primary cannot keep accepting writes. See [replication and failover](/system-design/core-concepts/08-replication-failover-and-leader-election).

### Replica lag

A user saves their profile, the next read hits a lagging replica, and the change appears to be gone. Read your own recent writes from the primary for a short window, or record the commit position and use a replica only once it has replayed that far.

### Publishing events without losing them

Writing to the database and then to Kafka can fail between the two. Put the event in an `outbox` table in the same transaction, and let a relay publish it. The relay may publish twice, so consumers must ignore repeats. A [payment gateway](/system-design/problems/24-payment-gateway) depends on exactly this.

## When not to use it

- Sustained writes are far beyond one primary and the access is simple key lookups. A wide-column or key-value store fits better. See [Cassandra and ClickHouse](/system-design/technologies/partitioned-and-analytical-stores).
- You mostly scan billions of rows to aggregate a few columns. Use a columnar store.
- You store large files. Keep bytes in [object storage](/system-design/technologies/object-storage-and-edge) and a reference in the row.
- Relevance-ranked text search is central. Use a search engine fed from the database.
- You need writes accepted in several regions at once. A single primary cannot do that.

For a [hotel booking system](/system-design/problems/96-hotel-booking-system) or a [banking ledger](/system-design/problems/78-banking-ledger-system), it is the natural choice.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "SQL does not scale" | State the write rate and data size, then show which rung you need |
| "Wrap it in a transaction" | Name the isolation level, and the constraint or conditional write that stops the race |
| "Add read replicas for more writes" | Replicas add read capacity only |
| "Replicas are our backup" | Replicas copy mistakes, so keep backups and archived WAL |
| "Index every column" | One index per important query, because writes pay for each |
| "Shard from day one" | Shard when measured limits demand it, on a key that keeps transactions local |

## 60-second recall

- **Default:** the source of truth for data with rules.
- **Race fix:** conditional update, unique or exclusion constraint, or `FOR UPDATE`.
- **Isolation:** Read Committed by default, so check inside the write.
- **MVCC:** readers do not block writers, long transactions block cleanup.
- **Scale:** indexes, pooling, bigger box, replicas, partitions, shards.
- **Loss:** replication is asynchronous unless you configure it otherwise.
- **Events:** commit an outbox row with the change.

:::depth Senior | Write skew | Every transaction looks correct alone, and together they break the rule.
A hospital requires at least one doctor on call. Alice and Bob are both on call. Each runs a transaction that counts on-call doctors, sees two, and removes themselves. Under Repeatable Read both commit, because they updated different rows and neither saw the other. Nobody is on call.

A conditional update on your own row does not help, since the rule covers a set of rows. You have three fixes.

1. Use Serializable. PostgreSQL tracks what each transaction read, aborts one with error code `40001`, and your code retries the whole transaction from the first read.
2. Lock the set with `SELECT ... FOR UPDATE` on all on-call rows before counting.
3. Turn the rule into one row, such as `shifts.on_call_count`, and update it conditionally.

The third is my usual choice because it is explicit and cheap. Its cost is that every change for that shift now queues on one row. Serializable is better when rules are many and contention is low. Under heavy contention it spends its time aborting and retrying.
:::

:::depth Senior | Schema changes on a live table | A quick ALTER can stall the whole application.
Many `ALTER TABLE` forms need an exclusive lock on the table. The change itself may take milliseconds, but it must first wait for running queries to finish. While it waits, every new query on that table queues **behind it**. One slow report plus one migration equals an outage.

Set a short `lock_timeout` in the migration session, so it gives up and retries later instead of blocking traffic.

```sql
SET lock_timeout = '2s';
ALTER TABLE orders ADD COLUMN channel text;
```

Make changes in compatible steps. Add the column as nullable. Deploy code that writes it. Backfill in small batches, committing each one. Then add the constraint as `NOT VALID` and run `VALIDATE CONSTRAINT`, which checks old rows without blocking reads and writes.

Build indexes with `CREATE INDEX CONCURRENTLY`. It takes longer, cannot run inside a transaction block, and if it fails it leaves an invalid index that you must drop.
:::

:::depth Staff | Sharding without losing your guarantees | The shard key decides which rules the database can still enforce.
Sharding splits rows across independent primaries. Constraints, joins and transactions now stop at the shard boundary. A unique email across all shards needs a separate lookup table keyed by email, written before the account and cleaned up if creation fails.

Choose the key so the common transaction stays on one shard. Tenant ID works well for business software. Account ID works for a ledger until a transfer crosses two accounts, which then needs a saga: debit into a pending state, credit, then finalise, with each step safe to repeat. See [2PC and saga](/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga).

Plan for moving data before you need to. Map keys to many logical shards, such as 1,024, and map logical shards to servers. Moving a logical shard then means copying it with logical replication, pausing its writes briefly, and switching the map. Hashing straight to servers forces you to reshuffle nearly everything when you add one.

Watch for one large tenant. A shard holding a customer a hundred times bigger than the rest is a hot spot that more shards will not fix.
:::

:::depth Staff | The limits that page you at night | Three slow problems that look healthy until they are not.
**Transaction ID wraparound.** Transaction IDs are 32 bits, so old rows must be frozen by vacuum. If autovacuum is blocked for long enough, the database stops accepting new writes to protect the data. Alert on the age of the oldest unfrozen transaction ID.

**Replication slots.** A slot keeps WAL until its consumer reads it. A dead change-capture connector can fill the disk of the primary. Set `max_slot_wal_keep_size` and alert on slot lag. A [CDC pipeline](/system-design/problems/102-cdc-pipeline) lives or dies on this.

**Hot rows.** Updates to one row run one after another, each holding the lock until commit. If commit takes 5 ms, that row tops out near 200 updates a second however large the machine is. Split the counter into several rows and sum them, or append entries and aggregate later. Shorten the transaction so the contended update happens last.

None of these show up as high CPU. Monitor lock waits, the oldest open transaction, dead tuples and replication lag.
:::
