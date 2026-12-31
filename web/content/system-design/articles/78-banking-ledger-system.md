A bank ledger has one rule that never bends: every movement of money is written as equal debits and credits, and nothing written is ever changed. The hard part is keeping that rule while thousands of postings a second fight over the same balance rows.

> **The answer in 30 seconds.** Store immutable double-entry lines in PostgreSQL and update a running balance per account in the same transaction. Key every posting for retries, fix mistakes with reversing entries, and split very busy accounts into sub-balances. Check the books continuously, because the constraints only cover what you remembered to constrain.

## Functional requirements

1. Post a balanced transaction across two or more accounts, in one or more currencies.
2. Read a current balance and a statement for any date range.
3. Correct mistakes without changing history.
4. Reconcile the books and export them for audit, keeping seven years.

**Out of scope:** card networks, interest product rules, loan origination and the pricing of currency conversion.

**Ask before designing:** which accounts may go negative, how far back must statements be instant, and do any accounts receive far more traffic than the rest?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Integrity | No unbalanced transaction, ever | One atomic write for all lines of a posting |
| Durability | No acknowledged posting lost | A synchronous standby and point-in-time recovery |
| Posting latency | Under 50 ms p99 | Short transactions with nothing slow inside |
| Balance reads | 100,000 per second, under 10 ms p99 | A stored balance, not a sum over history |
| Availability | 99.99% for posting | Automatic failover that does not lose commits |
| Audit | Seven years, every change explainable | Append-only entries and cheap archives |

## Capacity estimates

Take 100 million accounts, 1 billion entries a day, a peak of 12,000 postings per second and about 500 bytes per entry with indexes.

| Estimate | Working | So what |
|---|---|---|
| Entry rate | 1B / 86,400 = about 11,600 per second on average | At least 24,000 per second at a peak of 12,000 postings |
| Daily storage | 1B × 500 bytes = 500 GB | Partition by month from day one |
| Kept online | 90 days × 500 GB = 45 TB | Many shards, for example 16 of about 3 TB |
| Seven years | 500 GB × 365 × 7 = about 1.3 PB | Old months leave the database for object storage |
| Reads vs writes | 100K reads vs 12K postings per second | Cache for display, never for spending |

Say this aloud: **one database can prove the design, but it cannot hold this history**. You will archive, and at this rate you will shard.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Account | Type, currency, status, owner | `account_id` |
| Transaction | Idempotency key, request fingerprint, reverses which one | `txn_id`, unique `(client_id, idempotency_key)` |
| Entry | Debit or credit, amount, currency, balance after | `(account_id, account_seq)` and `txn_id` |
| Balance | Current amount per account or sub-account | `account_id` |
| Outbox | Event to publish | Unpublished flag |

Entries are the truth. Balances are a stored summary that you can rebuild from them. Amounts are integers in minor units.

```sql
CREATE TABLE transactions (
  txn_id uuid PRIMARY KEY,
  client_id text, idempotency_key text, request_hash bytea,
  reverses uuid UNIQUE,                       -- one reversal per original
  UNIQUE (client_id, idempotency_key)
);

CREATE TABLE balances (
  account_id uuid PRIMARY KEY, currency char(3),
  balance  bigint NOT NULL,                   -- in the account's normal direction
  floor    bigint,                            -- NULL: may go negative
  last_seq bigint NOT NULL,
  CHECK (floor IS NULL OR balance >= floor)
);

CREATE TABLE entries (
  account_id uuid, account_seq bigint, txn_id uuid,
  direction text CHECK (direction IN ('debit','credit')),
  amount bigint CHECK (amount > 0), currency char(3),
  balance_after bigint,
  posted_at timestamptz, value_date date
) PARTITION BY RANGE (posted_at);
CREATE INDEX ON entries (account_id, account_seq);
CREATE INDEX ON entries (txn_id);
```

Two details carry weight. `account_seq` comes from `last_seq` while the balance row is locked, so each account has a gap-free order that does not depend on clocks. And the idempotency key lives on the unpartitioned `transactions` table, because a unique index on a partitioned table must include the partition key, which would let the same key repeat next month.

## API design

```
POST /v1/transactions      Idempotency-Key
     {entries: [{accountId, direction, amountMinor, currency}, ...]}
POST /v1/transactions/{id}/reversal      Idempotency-Key, {reason}
GET  /v1/accounts/{id}/balance
GET  /v1/accounts/{id}/entries?from=&to=&cursor=
POST /v1/exports     {from, to}          -> 202, audit file built in background
```

The service rejects a posting unless debits equal credits **for each currency**. Send amounts as integers or decimal strings, never floating point JSON numbers. A reused key with a different body is an error, detected by `request_hash`. A caller that times out repeats the same request with the same key, and gets the original result if it committed.

## High-level design

### Who owns the current balance?

| | Updated inside the posting | Projected later from an event log |
|---|---|---|
| Overdraft check | Exact, on a locked row | Works on a lagging view |
| Write cost | Locks each account row | Append only, very fast |
| Hot accounts | Become a queue | No contention on write |
| Choose it for | Any account that can run out of money | Analytics, reporting, internal tallies |

**My advice:** update it inside the posting. A ledger that can accept a withdrawal it should refuse has failed at its one job. Project everything else from events.

> The append-and-project style is covered in [Event Sourcing](/system-design/core-concepts/19-event-sourcing-and-cqrs).

### Draw this

```board
group green Posting path: api primary standby
group purple Derived data: cache events archive

sweeper [2,0] red: Sweeper | folds sub-balances | into the main account
checks [3,0] red: Reconciler | debits equal credits | rebuilds balances

client [0,1] white: Banking systems | send Idempotency-Key
api [1,1] blue: Ledger service | stateless | validates balance rules
primary [2,1] green: PostgreSQL primary | entries, balances | key and outbox | one commit
standby [3,1] yellow: Sync standby | has every commit

cache [1,2] yellow: Balance cache | display only
events [2,2] purple: Event log | notify, analytics
archive [3,2] yellow: Cold archive | old monthly partitions

client -> api
api -> primary: post
primary -> standby
api -> cache
sweeper -> primary
standby ..> checks
primary ..> events
primary ..> archive
```

Build it up on a real whiteboard in this order:

1. **The books:** transactions, entries and balances in one commit.
2. **Retries and crashes:** idempotency key in that commit, plus a synchronous standby.
3. **Hot accounts:** sub-balances and a sweeper.
4. **Scale and proof:** events, reconciliation and archiving.

### One payment, end to end

A customer pays a merchant 50 dollars, and the bank keeps a 1 dollar fee.

1. The caller sends three lines with a key: debit customer 50.00, credit merchant 49.00, credit fee revenue 1.00.
2. The service checks that the lines balance and that the accounts are open.
3. One database transaction claims the key, locks the balance rows, applies the floor checks, writes three entries and the outbox row.
4. It commits once the standby has it, and the caller gets the transaction id.
5. A relay publishes the event. Notifications and analytics follow, and the balance cache is refreshed.

## Deep dives

### What exactly happens in one posting?

**The obvious approach** reads each balance, checks it in code, inserts the entries and writes the new balances. Two withdrawals read the same balance, both pass, and the second write erases the first.

**Instead**, lock, then decide, in one transaction:

```sql
BEGIN;
INSERT INTO transactions (...) ON CONFLICT (client_id, idempotency_key) DO NOTHING;
-- no row inserted: roll back and return the stored result
SELECT * FROM balances
 WHERE account_id IN (:a, :b, :c)
 ORDER BY account_id FOR UPDATE;
UPDATE balances SET balance = balance + :delta, last_seq = last_seq + 1
 WHERE account_id = :a RETURNING balance, last_seq;   -- once per account
INSERT INTO entries ...;   INSERT INTO outbox ...;
COMMIT;
```

Locking **in account id order** means two opposite transfers cannot deadlock. The floor `CHECK` refuses an overdraft and rolls everything back, key included.

The sign of `:delta` depends on the account type. A customer deposit is money the bank owes, so a credit raises it. A cash account is an asset, so a debit raises it. Saying this shows you know what double-entry is for.

**What fails next** is a slow step inside the lock, such as a fraud call. Do all of that before `BEGIN`, and set a short lock timeout so a stuck posting fails fast instead of building a queue.

**Retrying is part of the design.** A lock timeout or a serialization error means nothing was written, so the service repeats the whole transaction with the same key, a few times, with a growing pause. A lost connection during `COMMIT` is different: the outcome is unknown, so read by idempotency key before deciding anything.

> See [Dealing with Contention](/system-design/playbooks/safe-commands-and-exclusive-state) and [Isolation and MVCC](/system-design/core-concepts/42-transaction-isolation-and-mvcc).

### How do you fix a wrong entry?

**The obvious approach** edits the row. The balance after it, every statement already sent and every report built on it are now inconsistent, and nobody can show what the books said yesterday.

**Instead**, add entries that undo, then add the right ones:

```diagram
txn 101   debit customer 50.00   credit fees 50.00     the mistake
txn 188   debit fees 50.00       credit customer 50.00  reverses 101
txn 189   debit customer 5.00    credit fees 5.00       the correct fee
```

Never update or delete. Give the application role permission to insert and read entries, and nothing more. The unique `reverses` column stops two operators reversing the same transaction.

**Closing a month** needs a mechanism too. Keep a `periods` row per month. Every posting reads it `FOR SHARE` and refuses a closed month, while the close takes it `FOR UPDATE`. So the close waits for postings in flight and blocks later ones from slipping in. A correction for a closed month is dated in the open one, with a link to the original.

### A merchant gets 1,000 payments a second. What breaks?

**The obvious approach** treats it like any account. Every payment updates one balance row, and each waits for the previous commit. If a commit with a synchronous standby holds the lock for 3 ms, the row does about 330 a second. The queue grows until callers time out and retry.

**Instead**, give the account **16 sub-balances**. Each payment credits one, chosen by hashing the transaction id, about 63 per second per row.

A sweeper moves each sub-balance into the main account with its own small balanced posting:

```
for each bucket, one transaction each:
    lock bucket and main account, in id order
    n = bucket.balance
    if n > 0: post  debit bucket n, credit main n
```

It never locks all 17 rows at once. It moves whatever it finds under the lock, so running it twice moves nothing extra. Payouts spend from the main account only, and can trigger a sweep when it is short.

The price: the spendable main balance lags by a few seconds, and the exact total means reading 17 rows.

**The trap:** collecting payments in Redis and writing totals later. Acknowledged money would exist only in a cache. Sub-balances also do not help an account with heavy **debits** and a floor, since each bucket would need its own share of the money. There, batch several debits into one posting, or give each bucket an allowance that it may spend and refill it from the main account.

### How do you shard without losing atomic transfers?

**The obvious approach** shards by account and wraps a cross-shard transfer in two-phase commit. It works, but a coordinator failure leaves rows locked on both shards, including shared ones such as fee accounts.

**Instead**, keep an account's entries with its balance, so a transfer inside one shard stays a single commit. Across shards, each shard posts its own balanced transaction through a **suspense account**:

```
shard A:  debit customer 50     credit suspense-out 50    state = sent
shard B:  debit suspense-in 50  credit recipient 50       key = transfer id + "B"
shard A:  state = completed
```

A recovery job retries the second step until shard B answers. Shard B records either "posted" or "rejected" under that key, so a repeat posts once. Reverse on shard A only after a recorded rejection, never after a timeout.

With 16 shards and unrelated accounts, about 15 transfers in 16 cross shards, so this is the normal path. Give each shard its own fee and suspense accounts, or every posting in the fleet queues on one row. Even per shard, a suspense account is busy, so give it sub-balances too, or derive its balance from entries instead of updating a row.

Money sitting in suspense is a visible liability. Alert on its age. Compare the choices in [2PC and sagas](/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga).

### How do you prove the books are right?

**The obvious approach** checks that total debits equal total credits. Two opposite errors cancel, and a balance edited by hand does not show at all.

**Instead**, layer the checks:

| Check | Catches |
|---|---|
| Debits equal credits per transaction and currency | A broken write path |
| Balance equals last checkpoint plus entries after it | Drift or a manual edit |
| `account_seq` has no gaps | A deleted entry |
| Trial balance across all accounts is zero | Missing lines between shards, after allowing for suspense |
| Match against external settlement files | Money the bank and the ledger disagree about |

A replica is safe for these because it applies whole transactions, so lag means you check slightly older books, not half a posting. Compare a balance and its entries inside one snapshot.

**The trap** is the time window. `now()` in PostgreSQL is when the transaction **started**, so a posting can commit after the job has passed its timestamp and never be checked. Cap transaction duration, check a window that closed several minutes ago, and overlap windows.

Across shards there is no shared snapshot, so compare up to a cut-off and treat items in transit separately.

### What breaks, and what happens next?

| Failure | What the caller sees | How you recover |
|---|---|---|
| Reply lost after commit | A timeout | The retry hits the key and returns the original |
| Primary dies | Postings pause | Fence it, promote a synchronous standby |
| Both standbys unreachable | Postings stop | Restore one. Do not switch to unsafe commits |
| Sweeper stalls | Spendable balance lags | Restart it, no money is at risk |
| A shard is down | Transfers to it stay in suspense | Retry, escalate by age |
| Reconciliation finds drift | Nothing yet | Freeze the account, find the cause, rebuild or reverse |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Balance updated in the posting | Exact overdraft checks and fast reads | Lock contention on busy accounts |
| Sub-balances | Far higher credit throughput | A lagging spendable balance |
| Immutable entries | A history you can defend | Corrections add rows forever |
| Suspense sagas across shards | No distributed locks | Money in transit to watch |
| Archiving old months | A database you can operate | Slower audit queries |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Update the balance column" | Append entries and update the balance in the same commit |
| "Delete the wrong transaction" | Post a reversal that points to it |
| "Sum the entries to get the balance" | Store it, and use the sum to verify it |
| "Use a float for amounts" | Integer minor units, with the currency |
| "Cross-currency is one debit and one credit" | Each currency balances on its own, linked by a conversion record |

**How deep to go:** with one to two years of experience, correct double-entry, one atomic posting and reversals make a strong answer. Senior candidates are expected to handle hot accounts, sharding and reconciliation.

## 60-second recall

- **Truth:** immutable entries, balanced per currency.
- **Posting:** key, ordered locks, floor check, entries, balances, outbox, one commit.
- **Fixes:** reversing entries, never edits.
- **Hot account:** 16 sub-balances and a sweeper.
- **Across shards:** suspense accounts and a saga.
- **Numbers:** 12K postings a second, 500 GB a day, 1.3 PB over seven years.
- **Line to remember:** balances are a summary, entries are the books.

:::depth Senior | Where should the balanced rule be enforced? | A rule checked only in application code is a rule one script can skip.
Validate in the service to give a clear error. Enforce again in the database, using one of two tools.

- **A stored procedure** as the only way to write. Revoke direct insert rights, and let the procedure refuse unbalanced lines.
- **A deferred constraint trigger** that runs at commit and sums the lines of the transaction per currency. It must be deferred, because the first line alone is never balanced.

A plain `CHECK` cannot do this, since it sees one row. It can handle the overdraft floor, which is why that lives on the balance row.

These cost a little write time and turn a silent accounting bug into a failed request. Test them by trying to write an unbalanced transaction with the application's own database role, and keep that test in your build.

Across shards no constraint can see both halves, which is exactly why the suspense account and the reconciliation job exist.
:::

:::depth Senior | Statements for a date range | Pick which date you mean before you design the index.
A ledger has at least two times: when you recorded the entry, and the value date it takes effect, which can be earlier for a late card settlement.

- **Recorded order** only moves forward per account, so pages of a statement stay stable. Page by `account_seq`.
- **Value date** is what interest and month-end reports care about. A late entry can change an interest figure already calculated, so post an adjustment, do not recompute silently.

Store both. An opening balance comes from the nearest daily checkpoint plus the entries after it. For an account with 100 entries a day, that reads at most about 100 rows, not ten years of history.

Generate large exports as background jobs from the archive and replicas, and hand back a file link. Include the closing balance and a row count in the file, so an auditor can tell a truncated export from a complete one.
:::

:::depth Senior | Two currencies in one transaction | A conversion is two balanced postings joined by a record.
Moving euros into dollars cannot be one debit of euros against one credit of dollars, because the amounts are not comparable.

At an assumed rate of 1.10, converting 100 euros writes four lines:

```
debit  customer EUR        100.00
credit bank position EUR   100.00
debit  bank position USD   110.00
credit customer USD        110.00
```

Each currency sums to zero, and a conversion record holds the rate and the source of the quote. On one shard, post all four lines in one transaction.

If the two currencies live on different shards, the suspense pattern applies to each leg, and the rate is fixed before the first one posts.

The position accounts then show your currency exposure: the bank now holds 100 more euros and 110 fewer dollars. Quoting and locking the rate is [its own problem](/system-design/problems/79-multi-currency-payment). A reversal of a conversion uses the original rate, so any market movement lands in your own gain or loss account, not in the customer's.
:::

:::depth Staff | Could an insider change history? | Permissions stop the application, not whoever administers the database.
Insert-only grants protect against bugs and ordinary users. An administrator can still alter rows, or drop a partition.

Make tampering **detectable**. Each day, hash each shard's entries in a fixed order such as account then sequence, chain that hash to the previous day's, and store it on write-once storage controlled by a different team. Auditors recompute it from the archive.

Do not chain every entry to the one before it at write time. That makes every posting wait for the previous one, and throughput collapses to one writer.

This proves a change happened, not what the right value was. You still need backups and point-in-time recovery for that. A blockchain is rarely worth proposing when one organisation owns the ledger. Also log every administrative session, and require two people for schema changes on the ledger.
:::

:::depth Staff | Failover without losing a posting | Acknowledge only what two machines have.
Run synchronous replication to two standbys in other zones and require any one of them, so one slow machine does not stall commits. If neither is available, stop accepting postings. For a ledger that is the right failure.

Fence the old primary before promoting, and promote the standby that is furthest ahead, or an acknowledged posting can be left behind. Clients that got a timeout retry with the same key. Rehearse this: a failover that has never been run is a guess about your durability.

A second region normally receives changes asynchronously, so losing a whole region can lose the latest postings. Say that openly, and recover by matching against external payment records, or pay the cross-region latency. See [replication and failover](/system-design/core-concepts/08-replication-failover-and-leader-election) and [multi-region and recovery](/system-design/core-concepts/38-multi-region-and-disaster-recovery).
:::
