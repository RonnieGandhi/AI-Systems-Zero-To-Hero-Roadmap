Two correct transactions can produce a wrong result when they run at the same time. Isolation levels decide which of these interleavings the database stops for you, and which you must stop yourself.

> **The answer in 30 seconds.** Name the rule that must stay true, then use the narrowest tool that protects it: one atomic conditional `UPDATE`, a row lock, a version check, a constraint, or `SERIALIZABLE` with retries. MVCC lets readers see a consistent snapshot without blocking writers, but snapshots alone do not stop two transactions from breaking a rule across different rows.

## Why it matters

"Use `SERIALIZABLE`" is not a design until you say what can go wrong. Do it in three steps: state the invariant, write two interleaved transactions that break it, then pick the cheapest mechanism that stops that interleaving.

For stock, the invariant is `stock >= 0`. The bad interleaving is two buyers who both read `stock = 1` and both decide to sell. One conditional update fixes it:

```sql
-- check and decrement in one statement
UPDATE items
SET stock = stock - 1
WHERE id = 42 AND stock >= 1;
-- 1 row affected: reserved.  0 rows: missing or sold out.

-- last barrier, even if another code path is buggy
ALTER TABLE items ADD CONSTRAINT stock_nonnegative CHECK (stock >= 0);
```

For "at least one doctor is on call", the two transactions update **different** rows, so the same trick does not work.

This decides correctness in [ticketing](/system-design/problems/23-ticketing-system), [hotel booking](/system-design/problems/96-hotel-booking-system), wallets, ledgers and inventory.

## How it works

### MVCC: versions instead of read locks

Multi-version concurrency control (MVCC) keeps old row versions. A writer creates a new version while readers keep seeing the one that belongs to their snapshot.

```diagram
item 42     v1 stock=10        v2 stock=9         v3 stock=8
            made by tx 100     made by tx 120     made by tx 150
            ended by tx 120    ended by tx 150    current

snapshot taken before 120 committed            → reads 10
snapshot taken after 120, before 150 committed → reads 9
snapshot taken after 150 committed             → reads 8
```

A version is visible if its creator committed before your snapshot and whatever ended it did not. You also see your own changes.

So ordinary reads do not block writes, and writes do not block ordinary reads. **Two writers of the same row still queue.** The second waits for the first to commit or abort, and then gets a result or a conflict depending on engine and level.

- **`READ COMMITTED`** takes a new snapshot for every statement.
- **`REPEATABLE READ`** and **`SERIALIZABLE`** keep one for the transaction's consistent reads.
- **`SELECT ... FOR UPDATE`** leaves the snapshot path on purpose. It locks the latest committed row, so your decision cannot race another writer of that row. (PostgreSQL at `REPEATABLE READ` or above instead raises a serialization error if the row changed after your snapshot.)

PostgreSQL stores `xmin` and `xmax` on each row version and keeps old versions in the table, so `VACUUM` must reclaim them. InnoDB updates the row in place and rebuilds old versions from undo records until purge removes them. Either way, a version cannot be removed while some snapshot may still need it.

### Five anomalies

| Anomaly | What happens | Example | Stopped by |
|---|---|---|---|
| Dirty read | You see uncommitted data that is later rolled back | T1 sets balance 0, T2 acts on it, T1 rolls back to 500 | `READ COMMITTED`. PostgreSQL never allows it, even at `READ UNCOMMITTED` |
| Non-repeatable read | The same row changes between two reads | Read 500, another commits 300, read 300 | A stable `REPEATABLE READ` snapshot |
| Phantom | The same condition returns new or missing rows | No booking for the night, then one appears | Standard: `SERIALIZABLE`. PostgreSQL snapshots and InnoDB next-key locks go further |
| Lost update | Two read-modify-writes overwrite each other | Both read stock 10 and write 9 after two sales | Atomic update, lock or version check |
| Write skew | Both read a shared condition, write different rows, and break it | Two doctors each see two on call and both leave | `SERIALIZABLE`, or locking what the decision read |

The SQL standard defines its levels using only the first three:

| Level | Dirty read | Non-repeatable read | Phantom |
|---|---|---|---|
| `READ UNCOMMITTED` | Possible | Possible | Possible |
| `READ COMMITTED` | Prevented | Possible | Possible |
| `REPEATABLE READ` | Prevented | Prevented | Possible |
| `SERIALIZABLE` | Prevented | Prevented | Prevented |

Lost update and write skew are missing from that table, and they are the ones that cause incidents.

**Serializable** means the committed result equals some one-at-a-time order. It does not mean transactions run one at a time.

### Write skew, step by step

```
T1 (Alice)                               T2 (Bob)
SELECT count(*) WHERE on_call → 2
                                         SELECT count(*) WHERE on_call → 2
UPDATE doctors SET on_call=false
  WHERE name='alice'
                                         UPDATE doctors SET on_call=false
                                           WHERE name='bob'
COMMIT                                   COMMIT          → nobody is on call
```

No row was written twice, so there is no write conflict to detect. Both decisions depended on a condition that the other one changed.

The same problem appears when availability is the **absence** of a row. "No booking exists, so insert one" has nothing to lock. Pre-create inventory rows, lock a parent row, add a unique or exclusion constraint, use range locks, or use `SERIALIZABLE`.

### PostgreSQL and InnoDB differ

| Engine and level | Reads | Conflicts | What you do |
|---|---|---|---|
| PostgreSQL `READ COMMITTED` (default) | New snapshot per statement | Lost update and write skew possible in read-decide-write code | Atomic statement, row lock or version |
| PostgreSQL `REPEATABLE READ` | One snapshot, no phantoms | Updating a row changed since the snapshot fails with a serialization error. Write skew remains | Retry `40001`, lock for cross-row rules |
| PostgreSQL `SERIALIZABLE` | Snapshot plus dependency tracking (SSI) | May abort even without a same-row write, including false positives | Retry the whole transaction |
| InnoDB `REPEATABLE READ` (default) | Plain reads are snapshot reads, locking reads and writes see current rows | Plain-read lost update and write skew possible | Atomic `UPDATE` or locking reads |
| InnoDB `SERIALIZABLE` | Plain reads in a transaction become locking reads | More blocking and deadlocks | Retry victims, keep lock order |

InnoDB's **next-key lock** locks a record plus the gap before it during range scans, so others cannot insert there. An equality match on a unique index locks only that record. An `UPDATE` acts on the current row, not on the snapshot your earlier `SELECT` showed you, and mixing the two causes subtle bugs.

Always name the database and the level. The same code has different races under different defaults.

## Choosing and trade-offs

### Four SQL shapes

```sql
-- 1. Atomic conditional update: first choice for one-row stock or quota
UPDATE items SET stock = stock - 1 WHERE id = 42 AND stock >= 1;

-- 2. Pessimistic: lock in one global order, then check and write
BEGIN;
SELECT id, stock FROM items WHERE id IN (7, 42) ORDER BY id FOR UPDATE;
-- verify all rows, UPDATE them, then COMMIT

-- 3. Optimistic: compare and set, for rare conflicts and long think time
UPDATE seats
SET status = 'held', held_by = 501, version = version + 1
WHERE id = 88 AND version = 3;
-- 0 rows: reload and retry, or return HTTP 409

-- 4. Take any free row without queueing behind other workers
SELECT id FROM seats
WHERE show_id = 9 AND status = 'available'
ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED;
```

| Choose | When | Cost |
|---|---|---|
| Atomic statement | It can express the whole rule | Little, no transaction held across round trips |
| Pessimistic lock | Conflicts are likely and waiting is bounded | Waiters, possible deadlock |
| Version check | Conflicts are rare | Losers must reload |
| `SKIP LOCKED` | Workers competing for any item | Results omit locked rows on purpose, so never use it for reports |
| `SERIALIZABLE` | The rule spans rows you cannot easily lock | Aborts and retries |

### Match the tool to the invariant

| Invariant | Protection |
|---|---|
| Stock never below zero | Conditional update, check one row changed, plus `CHECK` |
| A seat or room night sells once | Lock a pre-created row or conditionally update it, backed by `UNIQUE` |
| Debit equals credit | One transaction, lock accounts in ascending ID order, `CHECK (balance >= 0)`, unique idempotency key |
| Each event counted once | `SET n = n + 1` plus a unique event key |
| Workers claim different jobs | `FOR UPDATE SKIP LOCKED` |
| One doctor stays on call | `SERIALIZABLE` with retry, or lock every row the decision read |
| Profile edits rarely clash | Version column, `409` on zero rows |
| A long report is consistent | Read-only `REPEATABLE READ`, bounded, often on a replica |

| Design | Choice | Why |
|---|---|---|
| [Payment gateway](/system-design/problems/24-payment-gateway) | Lock the idempotency row, version state changes | Retries serialise on the claim and then see its state, and no lock or transaction is held during the provider call |
| [Banking ledger](/system-design/problems/78-banking-ledger-system) | Ordered account locks, constraints, bucketed credits for busy merchants | Correct withdrawals, more throughput on hot accounts |
| [Hotel booking](/system-design/problems/96-hotel-booking-system) | Lock pre-created room-night rows at `READ COMMITTED` | Updating existing rows avoids the phantom problem |
| [Ticketing](/system-design/problems/23-ticketing-system) | Seat locks in fixed order, versions, `SKIP LOCKED` expiry workers, admission in front | A connection pool cannot hold a whole on-sale crowd |
| [Inventory](/system-design/problems/66-inventory-management-system) | Conditional updates, Redis for extremely hot items | The tool changes when one row becomes the limit |
| [Flash sale](/system-design/problems/68-flash-sale-system) | Atomic Redis script for admission, durable order processing after | A different authority from the database, so reconcile |
| [E-commerce](/system-design/problems/22-ecommerce-platform) | Conditional decrement, ordered multi-item updates | Simplest correct statement until contention says otherwise |

[PostgreSQL internals](/system-design/problems/105-relational-database-postgresql) covers row versions and vacuum in depth, and [PostgreSQL as authoritative state](/system-design/technologies/postgresql-for-authoritative-state) covers committing changes, constraints and an outbox row together.

## Failure modes

### Retry the whole transaction

A serialization failure or deadlock kills the attempt. Rerunning only the last `UPDATE` reuses values from a dead snapshot and recreates the bug. Start again from `BEGIN`, re-read, recompute, and cap attempts with jitter.

```ts
const RETRYABLE = new Set(["40001", "40P01"]);

async function withRetry<T>(work: (tx: Transaction) => Promise<T>, max = 5): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.transaction("SERIALIZABLE", work);
    } catch (err) {
      if (!RETRYABLE.has(sqlState(err)) || attempt === max) throw err;
      await sleep(Math.random() * 20 * 2 ** attempt);
    }
  }
}
```

In PostgreSQL, `40001` is a serialization failure and `40P01` a deadlock. MySQL reports a deadlock as error 1213 with SQLSTATE `40001`.

A **lost response** is different from a known abort: the commit may have happened. Use an [idempotency key](/system-design/core-concepts/34-idempotency-and-exactly-once-effects) so a retry finds the earlier result instead of charging twice.

### Deadlock

```
T1 locks A, T2 locks B, T1 wants B, T2 wants A   → cycle, one is aborted
Both lock lowest ID first                        → a queue, never a cycle
```

### Operational limits

| Failure | Cause | Fix |
|---|---|---|
| Table and undo bloat | An old snapshot pins old versions | Time out long and idle transactions, alert on the oldest, move reports to a replica |
| Pool exhaustion | Each waiter on a hot row holds a connection | Limit admission before the database, set lock timeouts |
| Lock held across a network call | Transaction open during a payment call | Commit local state, call outside, reconcile |

A routine PostgreSQL `VACUUM` makes space reusable but usually does not shrink the file. `VACUUM FULL` rewrites the table under a much heavier lock. Treat an hours-old transaction as an incident.

Across services, one transaction is no longer available. [Sagas](/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga) replace it with local steps and compensation, and [safe commands](/system-design/playbooks/safe-commands-and-exclusive-state) puts the pieces together. Isolation also says nothing about replicas: even `SERIALIZABLE` does not let a lagging replica show your own write.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "We use transactions, so no races" | Name the level and the interleaving it stops |
| "MVCC means no locking" | Writers of the same row still wait |
| "Repeatable read prevents everything" | Write skew gets through |
| "Use serializable" | Name the invariant, and show the retry loop |
| "Lock the booking row" | There is no row yet, pre-create it or constrain it |
| "Just retry the query" | Retry the whole transaction |

## 60-second recall

- **Start:** invariant, bad interleaving, cheapest fix.
- **MVCC:** snapshots for readers, queues for same-row writers.
- **Defaults:** PostgreSQL `READ COMMITTED`, InnoDB `REPEATABLE READ`.
- **Traps:** lost update and write skew.
- **Tools:** atomic update, `FOR UPDATE`, version, constraint, `SERIALIZABLE`.
- **Retry:** from `BEGIN`, with jitter and an idempotency key.
- **Line to remember:** a snapshot is not a lock.

:::depth Senior | The throughput ceiling of one hot row | Adding application servers cannot help a single row.
A transaction holds a row lock from the first write until commit. If that is 5 ms including network round trips, the row allows at most `1 / 0.005 = 200` such transactions a second. With 500,000 buyers for one product, that is at least 2,500 seconds, about 42 minutes.

Ways out, in order:

| Change | Effect | Cost |
|---|---|---|
| Shorten the lock | One statement, lock near commit, perhaps 1 ms and 1,000 a second | Small code change |
| Split into 10 stock buckets | About 10 times the rate | A buyer may find their bucket empty while others have stock |
| Admit through an atomic in-memory counter | Tens of thousands a second | Two authorities to reconcile |
| Queue and process in order | Smooths the spike | Buyers get an answer later |

Read replicas do nothing here, because every sale writes the same row. Also refuse early: once sold out, cache that fact and stop sending buyers to the database at all. Most of those 500,000 requests are asking a question whose answer is already known.
:::

:::depth Senior | Optimistic retries under contention | Versions are cheap when conflicts are rare and dreadful when they are not.
100 writers read version 7 at once and each does a compare-and-set. One wins. The other 99 reload and try again, and one wins. Continuing in lockstep:

```
100 + 99 + 98 + ... + 1 = 5,050 attempts for 100 updates
```

About 50 attempts each on average. Jitter spreads them and lowers the waste, but the row still accepts one change per round, so the work grows with the square of the number of writers.

With a pessimistic lock the same 100 writers form a queue: 100 attempts, each waiting its turn. With `SET stock = stock - 1 WHERE stock >= 1` the queue is there too, but each holds the lock for one statement rather than a read, a think and a write.

The rule of thumb: optimistic when a conflict is surprising, such as two people editing one profile. A lock or atomic statement when conflict is the expected case, such as stock in a sale. Measure the abort rate. If more than a few percent of attempts fail, your choice is probably wrong for that row.
:::

:::depth Staff | How serializable snapshot isolation catches write skew | It watches what you read, without making you wait.
PostgreSQL `SERIALIZABLE` runs on ordinary snapshots and records which data each transaction read, using lightweight predicate locks that block nobody. When T2 writes something T1 had read, there is a **read-write dependency** from T1 to T2. In the doctor example T1 read what T2 changed and T2 read what T1 changed. A dangerous pattern of such dependencies means no serial order can explain the result, so one transaction gets `40001`.

Three consequences for your design:

- **False positives happen.** Reads are tracked by row, page or whole relation. A sequential scan can mark the whole table as read, so any insert conflicts. Good indexes reduce aborts.
- **All participants must use it.** A writer running at `READ COMMITTED` is not fully tracked, so the guarantee does not cover its interaction with serializable transactions.
- **Results read inside an aborted transaction are invalid.** Do not send the email until commit succeeds.

Compare locking the rows with `FOR UPDATE`. Locking waits, is predictable and needs you to find every row the rule depends on. SSI finds the dependency for you and pays in retries. For a rule touched by a few transactions, lock. For many complex rules maintained by many developers, SSI is harder to get wrong.
:::
