Contention is what happens when two requests want to change the same thing at the same moment. Get it wrong and one seat is sold twice, or one payment is taken twice.

> **The answer in 30 seconds.** Write the rule that must never break, then let the store that owns the data enforce it, with a conditional update or a unique constraint. Give every command an idempotency key so retries do not repeat it. Reach for distributed locks or single-writer queues only when one database cannot arbitrate.

## The problem

The bug is almost always a gap between reading and writing:

```
Request A: read stock = 1
Request B: read stock = 1
Request A: stock > 0, so write stock = 0, create order for A
Request B: stock > 0, so write stock = 0, create order for B
Result: two orders, one item
```

Wrapping this in a transaction is not automatically enough. At the default Read Committed level in PostgreSQL, both reads are allowed to see 1. You have to make the check and the change one step, or make one request wait.

Say the invariant first, as a sentence that can be tested:

- One seat has at most one active owner.
- Stock never goes below zero.
- One payment request debits at most once.
- An account balance never becomes negative across all its transfers.

Each names a different thing that must arbitrate: a row, a set of rows, a request id or an account.

## Solutions, simplest first

### 1. One atomic statement

Put the condition inside the write.

```sql
UPDATE items
SET stock = stock - 1
WHERE id = 7 AND stock >= 1;
-- 1 row updated: you got it. 0 rows: sold out.
```

The database locks the row while it updates it. A second writer waits, then checks `stock >= 1` again against the committed value. No application lock and no retry loop.

This also handles state transitions. Only one request can move a booking out of `HELD`:

```sql
UPDATE bookings SET status = 'CONFIRMED'
WHERE id = 55 AND status = 'HELD' AND hold_until > now();
```

**Move on when** the rule involves a decision that does not fit in one statement.

### 2. Let a constraint pick the winner

When the rule is "only one may exist", declare it. The database rejects the loser even if your code has a bug.

```sql
CREATE UNIQUE INDEX one_active_booking_per_seat
ON bookings (seat_id)
WHERE status IN ('HELD', 'CONFIRMED');
```

Two inserts race, one succeeds, the other gets a unique violation that you turn into "seat taken". The same trick covers one match per pair of users (store the pair in sorted order) and one record per idempotency key.

**Move on when** you must read several things, decide in code and then write.

### 3. Lock the rows you are deciding about

Pessimistic locking makes competitors wait.

```sql
BEGIN;
SELECT balance FROM accounts WHERE id IN (1, 2)
ORDER BY id FOR UPDATE;          -- lock in a fixed order
-- check funds in code, then
UPDATE accounts SET balance = balance - 50 WHERE id = 1;
UPDATE accounts SET balance = balance + 50 WHERE id = 2;
INSERT INTO ledger (from_id, to_id, amount) VALUES (1, 2, 50);
COMMIT;
```

Locking in id order avoids the classic deadlock where one transfer holds account 1 and waits for 2 while another holds 2 and waits for 1. Keep the transaction short, and never call a payment provider or wait for a user while holding locks.

For "give me any free seat", add `SKIP LOCKED` so each request takes a different row instead of queuing on the first one.

### 4. Optimistic concurrency

When clashes are rare, do not hold a lock. Read a version, and write only if it is unchanged.

```sql
UPDATE documents
SET body = 'new text', version = version + 1
WHERE id = 3 AND version = 12;
-- 0 rows: someone else saved first
```

This suits a user editing a form for two minutes, where holding a lock would be absurd. On conflict, reload and let the caller decide. Retrying the same write blindly throws away the other person's change. Under heavy contention most attempts fail and retry, so pessimistic locking does better there.

Sometimes the rows that must agree are not the rows you write. Two doctors each check that another is on call, and each removes themselves. Both commit and nobody is on call. This is write skew. Fix it by locking a shared parent row, or by using `SERIALIZABLE` isolation and retrying the transaction when the database aborts it. [Transaction isolation](/system-design/core-concepts/42-transaction-isolation-and-mvcc) explains the levels.

### 5. Hold first, confirm later

Payment takes a minute, and you cannot keep a database transaction open that long. Make the hold a piece of data with an expiry.

```sql
UPDATE seats
SET status = 'HELD', holder = 'u42', hold_until = now() + interval '5 minutes'
WHERE id = 'A7'
  AND (status = 'FREE' OR (status = 'HELD' AND hold_until < now()));
```

Confirmation is another conditional update that requires `holder = 'u42'` and an unexpired hold. A background sweep tidies old holds, but correctness does not depend on it, because the `WHERE` clause already treats an expired hold as free. The [ticketing system](/system-design/problems/23-ticketing-system) is built on this.

**Move on when** so many requests hit one row that they spend their time queuing.

### 6. Reduce or order the contention

A row lock held for 5 ms allows about 200 updates a second on that row. A flash sale can bring 50,000 requests for one item.

| Technique | How it helps | Catch |
|---|---|---|
| Admission gate in Redis | A script decrements a counter and turns most buyers away cheaply | The database still enforces stock |
| Split the stock | Ten buckets of 100 units, each its own row | A buyer may need to try another bucket |
| Single writer per key | Commands for one item go to one partition and run in order | That partition's speed is the ceiling |
| Virtual waiting room | Only a bounded number of users reach checkout | Product has to accept a queue |

A single writer is how a [matching engine](/system-design/problems/77-stock-exchange-matching-engine) works: one ordered stream per symbol, no locks. The [flash sale](/system-design/problems/68-flash-sale-system) design combines the gate and the database check.

## Hard parts

### Retries: the same command twice

A client times out and sends the request again. A timeout does not tell it whether the first one worked. So the client creates an **idempotency key** once per intent and sends it on every attempt.

```sql
BEGIN;
INSERT INTO requests (owner_id, idem_key, payload_hash, status)
VALUES (42, 'b1f0', 'e3a9', 'PENDING')
ON CONFLICT (owner_id, idem_key) DO NOTHING;
-- inserted: do the work and save the response in this transaction
-- not inserted: compare payload_hash, then return the saved outcome
COMMIT;
```

The rules are part of the API:

- Scope the key to the caller, so two users cannot collide.
- Same key with a different payload is an error, not a second execution.
- Keep keys longer than any client will retry.
- Save the outcome, so the retry gets the original answer.

See [idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### Why a distributed lock is not enough

A lease in Redis (`SET key token NX PX 10000`) stops most duplicate work. It cannot promise one owner. A worker can pause for longer than the lease, wake up and write, while a second worker already holds the lock.

So treat the lock as an optimisation and put the guarantee where the data lives: a conditional update, a unique constraint or a fencing token that the store checks. [Leases and Fencing](/system-design/playbooks/control-plane-and-fencing) covers this in full.

### Two writes are not one transaction

Committing the order and then publishing "order placed" has a crash window between them. Publishing first is worse. Write the event into an outbox table in the same transaction and let a relay publish it. The relay may send it twice, so consumers deduplicate by event id.

### The call you cannot roll back

A card charge lives outside your database. The safe shape records intent before acting:

```board
title: A payment command
client [0,0] white: Client | one key per intent
api [1,0] white: Payment API | checks key and payload
db [2,0] green: Database | request, PENDING, outbox
worker [2,1] white: Charge worker | sends the same key
provider [3,1] blue: Card provider | may time out
recon [1,1] red: Reconciler | asks about stale PENDING

client -> api: pay
api -> db
db ..> worker: outbox
worker -> provider
worker -> db: record result
recon !> provider: query status
recon !> db
```

If the provider call times out, the payment stays `PENDING`. Query the provider with the same id before doing anything else. Charging again with a new id is how customers get billed twice. The [payment gateway](/system-design/problems/24-payment-gateway) walks through this.

### Across services

If stock and payments sit in different databases, one transaction cannot cover both. Two-phase commit can, at the price of locks held while a coordinator decides, and it needs every participant to support it. The common choice is a saga: a series of local commits, each with a compensating action such as releasing the hold or refunding. Other users can see the middle states, so name them. [Distributed transactions](/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga) compares the two.

Before splitting, ask whether the things that must change together can simply stay in one database.

## Trade-offs

| Mechanism | You gain | You give up |
|---|---|---|
| Conditional update | Simple, fast, no retry logic | Rule must fit one statement |
| Unique constraint | Enforced even against buggy code | Only expresses "at most one" |
| `FOR UPDATE` | Free-form logic on current data | Waiting and deadlock risk |
| Optimistic version | No locks held during think time | Wasted work when clashes are common |
| Serializable | Catches write skew for you | Aborted transactions to retry |
| Single writer per key | No locking, clear order | Per-key ceiling and failover work |

If no shared state changes and nothing visible happens outside, you need none of this.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "I use a transaction, so it is safe" | Name the isolation level and the condition or lock that stops the race |
| "A Redis lock prevents double booking" | It reduces clashes, and a database constraint prevents them |
| "Retry if it times out" | Retry with the same key, or check the outcome first |
| "Use two-phase commit" | Keep the invariant in one store, or use a saga with named states |
| "A queue gives exactly-once" | Delivery repeats, so the handler must be idempotent |

## 60-second recall

- **Start:** write the invariant, then find who can enforce it.
- **Ladder:** atomic update, constraint, row lock or version check, hold with expiry, single writer.
- **Retries:** caller-scoped idempotency key, payload hash, stored outcome.
- **Locks:** fixed order, short transactions, no network calls inside.
- **Distributed locks:** an optimisation unless the resource checks a fencing token.
- **External effects:** record `PENDING`, call, reconcile.
- **Line to remember:** a timeout means unknown.

:::depth Senior | Idempotency while the first attempt is still running | The retry often arrives before the original has finished.
If the request row and the work commit in one short transaction, a concurrent duplicate blocks on the unique index until the first commits, then reads its result. That is the clean case.

When the work includes an external call, you commit `PENDING` first. A duplicate now finds an unfinished record. Do not run the work again. Return a "still processing" status with a link to poll, or wait briefly.

If the first process died, something has to finish the record. Give it an owner and a lease, such as `locked_until`. After expiry another worker takes over, but it first asks the external system what happened using the same id.

Decide what failures are stored. A card decline is a final outcome and should be replayed to retries. A network error on your side is not final, so leave the record retryable. Mixing these up either blocks a legitimate retry forever or charges again after a result you already had.
:::

:::depth Senior | Hot counters without one hot row | Split the number when only the total matters.
A like counter updated 5,000 times a second cannot live in one row. Keep 100 rows per post, add to a random one, and sum them when reading or cache the sum. Writers now collide 100 times less often.

This works because addition does not care about order. It gets harder when there is a limit. With 1,000 units split into ten buckets, each bucket enforces its own `stock >= 1`, so the total can never oversell. But a buyer may hit an empty bucket while others have stock, so you retry another bucket or rebalance between them.

Do not split anything whose rules depend on order, such as a seat's state or a bank balance with an overdraft rule that spans all writes. There a single writer is the honest answer: queue commands for that key, apply them one at a time and return "busy" when the queue exceeds what users will wait for.
:::

:::depth Staff | Serializable or explicit locks | One moves the reasoning into the database, the other keeps it in your code.
With `SERIALIZABLE`, PostgreSQL tracks what each transaction read and aborts one if the combined result could not come from running them one after another. You write ordinary queries and wrap the transaction in a retry loop for serialization failures.

The benefit is that new rules are covered without anyone remembering to add a lock. The costs are aborted work under contention, the need for every participating transaction to use that level, and retries that must not repeat side effects outside the database.

Explicit locks are predictable. You can see who waits for what, and hot paths do not waste work. The risk is the query someone adds later that skips the lock.

A practical split: constraints for every "at most one" rule, conditional updates or `FOR UPDATE` on the few hot paths, and serializable for complex, low-volume rules such as scheduling or quota allocation. Whichever you choose, test it by running the racing requests concurrently. A single-threaded test will pass either way.
:::
