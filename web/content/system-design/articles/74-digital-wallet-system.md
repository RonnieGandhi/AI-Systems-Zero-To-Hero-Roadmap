A wallet looks like two numbers going up and down. The interview is about what happens when those numbers live on different database shards, the client retries, and a crash lands halfway through.

> **The answer in 30 seconds.** Keep balances and a double-entry ledger in PostgreSQL, sharded by user. Move money on one shard in one transaction. Across shards, debit the sender into an in-transit account, then credit the recipient, and make every step safe to repeat.

## Functional requirements

1. Top up from a bank or card, and withdraw back to it.
2. Send money to another user, or pay a merchant.
3. Show balances per currency and a permanent transaction history.
4. Enforce daily and monthly limits based on identity verification (KYC).

**Out of scope:** currency conversion, training fraud models, and the internals of banks and payment providers.

**Ask before designing:** can a user hold several currencies, must the recipient see money the instant the sender does, and what should happen to transfers when the fraud service is down?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Correctness | No negative balance, no money created or lost | Transactions, constraints and a double-entry ledger |
| Retries | One client intent moves money once | An idempotency key stored with the money |
| Latency | Transfer committed under 200 ms p99 | No slow external call inside the transaction |
| Availability | 99.99% for transfers | A standby per shard, and fallbacks for fraud checks |
| Durability | No acknowledged transfer is lost | Synchronous replication before replying |

## Capacity estimates

Take 100 million wallets and 50 million transactions a day, with a peak of 5,000 per second.

| Estimate | Working | So what |
|---|---|---|
| Average rate | 50M / 86,400 = about 580 per second | Peak is nearly 9 times the average, so plan for the peak |
| Cross-shard transfers | With 64 shards, 1 - 1/64 = about 98% of user-to-user sends | The two-shard path is the normal path |
| Commits per shard at peak | 5,000 × 3 commits / 64 = about 235 per second | Each shard has easy write load |
| Ledger rows | 2 per local transfer, 4 per cross-shard one, so 100M to 200M a day | Partition by month from the start |
| Ledger storage | 100M to 200M × 365 × about 500 bytes = 18 to 36 TB a year | Storage, not write rate, is why you shard |

Say this aloud: **once you shard by user, almost every transfer between users touches two databases**.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Balance | Wallet, currency, available amount in minor units | `(wallet_id, currency)`, on the owner's shard |
| Transaction | Type, amount, state, request fingerprint | `(transaction_id, leg)` |
| Ledger entry | Transaction, account, debit or credit, amount | Wallet and time, or transaction id |
| Spend window | Amount sent this day and this month | `(wallet_id, period)` |
| Outbox row | An event waiting to be published | Unpublished flag |

PostgreSQL is the truth for every row here. A cache may show a balance, but it never decides a spend.

```sql
CREATE TABLE wallets (
  wallet_id uuid PRIMARY KEY, status text, kyc_level text,
  daily_limit bigint, monthly_limit bigint
);
CREATE TABLE spend_windows (
  wallet_id uuid, period text, spent bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (wallet_id, period)
);

CREATE TABLE balances (
  wallet_id uuid, currency char(3),
  amount    bigint NOT NULL CHECK (amount >= 0),   -- minor units
  PRIMARY KEY (wallet_id, currency)
);

CREATE TABLE transactions (
  transaction_id  uuid, leg text,          -- 'debit' or 'credit'
  wallet_id       uuid NOT NULL,
  idempotency_key text,                    -- set on the sender's leg only
  request_hash    bytea, amount bigint, currency char(3),
  state           text,  -- pending, debit_done, completed, reversed, rejected
  updated_at      timestamptz,
  PRIMARY KEY (transaction_id, leg),
  UNIQUE (wallet_id, idempotency_key)
);
CREATE INDEX stuck ON transactions (updated_at) WHERE state = 'debit_done';

CREATE TABLE ledger_entries (
  entry_id bigserial, transaction_id uuid, leg text, account_id uuid,
  direction text, amount bigint CHECK (amount > 0), currency char(3),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (entry_id, created_at)
) PARTITION BY RANGE (created_at);
```

Two choices matter here. Each leg of a transfer has its own primary key, so replaying a leg collides with itself and changes nothing. And only the ledger is partitioned by month. PostgreSQL requires the partition key inside every unique index on a partitioned table, so partitioning `transactions` by date would quietly let the same idempotency key in twice.

## API design

```
POST /v1/transfers      Idempotency-Key   {toUserId, amountMinor, currency}
POST /v1/topups         Idempotency-Key   {amountMinor, currency, sourceId}   -> pending
POST /v1/withdrawals    Idempotency-Key   {amountMinor, currency, bankId}     -> pending
GET  /v1/transfers/{id}                   -> pending | completed | reversed | failed
GET  /v1/wallet/balances
GET  /v1/wallet/history?cursor=
```

The same key with the same body returns the first result. The same key with a different amount or recipient is rejected with 409, so nobody sees success for money that did not move. You detect that with `request_hash`. Amounts are integers in minor units, never floating point.

A transfer can answer `pending`. That means the sender's money has left and the recipient's credit is still being delivered. The app shows it as sent and polls, instead of offering a "try again" button.

## High-level design

### How does money cross two shards?

| | Saga with in-transit account | Two-phase commit | Distributed SQL |
|---|---|---|---|
| Commit | Local transactions, one per step | One, held open across shards | One, run by the database |
| If something stalls | Money waits in transit | Rows stay locked | Latency and retries rise |
| You write | Recovery logic | A durable coordinator | Very little saga code |
| Choose it for | Sharded PostgreSQL | Rare, short internal moves | Teams already running it well |

**My advice:** use the saga. It never holds a lock while waiting for another machine, and every intermediate state is a row you can inspect. If your company already runs a distributed SQL database, one transaction is simpler and you should say so.

> Compare the options in [Distributed Transactions](/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga).

### Draw this

```board
group green Money path: api sender recipient
group purple After commit: kafka consumers

app [0,0] white: Wallet app | sends Idempotency-Key
api [1,0] blue: Wallet service | fraud rules | routes by user id
sender [2,0] green: Sender shard | key, limit, balance | ledger and outbox | one transaction
recipient [3,0] green: Recipient shard | credit leg | unique (txn, leg)
psp [0,1] white: Bank or card PSP | confirms by webhook
kafka [1,1] purple: Event log | from the outbox
recovery [2.5,1] red: Recovery worker | finds old debit_done rows
consumers [1,2] blue: Consumers | notify, fraud scoring | analytics, settlement
audit [2.5,2] red: Reconciler | ledger sums to zero | matches bank files

app -> api
api -> sender: 1
api -> recipient: 2. credit
psp -> api: webhook
sender ..> kafka: publish
kafka ..> consumers
recovery !> sender: close or reverse
recovery !> recipient: retry credit
audit ..> recovery: mismatch
```

Build it up on a real whiteboard in this order:

1. **One database:** balances, ledger and idempotency key in one transaction.
2. **Too much data:** shard by user, and add the credit leg and recovery worker.
3. **Others need to know:** write an outbox row with the money and publish it later.
4. **Trust but verify:** reconcile the ledger internally and against the bank.

### One transfer, end to end

Alice sends Bob 50 dollars, and they live on different shards.

1. The app creates an idempotency key when Alice taps Send, and reuses it on every retry.
2. The wallet service runs fast fraud rules, then finds Alice's shard from her user id.
3. One transaction there claims the key, checks the limit, debits Alice, credits the shard's in-transit account, and writes the ledger and outbox. State is `debit_done`.
4. The service calls Bob's shard. One transaction inserts the credit leg, moves money from in-transit to Bob, and writes its own ledger and outbox rows.
5. Back on Alice's shard, a guarded update marks the transfer `completed`.
6. The relay publishes the outbox rows, and both phones get a notification.

If anything dies after step 3, the `debit_done` row is the to-do item that gets step 4 and 5 finished.

## Deep dives

### Two requests spend the last 50 dollars. What stops one?

**The obvious approach** reads the balance, checks it in code, then writes the new value. Two requests both read 50, both pass, and both write 0. Alice has sent 100 dollars she did not have. Putting the check in a cache has the same hole, because the check and the write are still two steps.

**Instead**, put the condition inside the write, in one local transaction:

```sql
BEGIN;
INSERT INTO transactions (transaction_id, leg, wallet_id, idempotency_key, ...)
VALUES (:txn, 'debit', :alice, :key, ...)
ON CONFLICT (wallet_id, idempotency_key) DO NOTHING;   -- 0 rows: a replay

INSERT INTO spend_windows (wallet_id, period) VALUES (:alice, :today)
ON CONFLICT DO NOTHING;                                -- first send of the day

UPDATE spend_windows s SET spent = s.spent + 5000
  FROM wallets w
 WHERE s.wallet_id = :alice AND s.period = :today
   AND w.wallet_id = s.wallet_id
   AND s.spent + 5000 <= w.daily_limit;                -- same for the month

UPDATE balances SET amount = amount - 5000
 WHERE wallet_id = :alice AND currency = 'USD' AND amount >= 5000;

INSERT INTO ledger_entries ...;  INSERT INTO outbox ...;
COMMIT;
```

If the insert returns nothing, stop and return the stored result. If either update changes no row, roll back the whole thing, key included, so a later retry is judged afresh.

The second spender waits on Alice's row lock. When the first commits, PostgreSQL re-evaluates `amount >= 5000` against the new row and the update matches nothing. Read committed, the default level, is enough because the condition lives in the update itself. `CHECK (amount >= 0)` is the safety net for any code path that forgets.

**What fails next** is deadlock on a same-shard transfer. Alice pays Bob while Bob pays Alice, and each holds one row and wants the other. Always update the two balance rows in wallet id order, even if that means crediting before debiting. A failed debit still rolls the credit back.

> See [Dealing with Contention](/system-design/playbooks/safe-commands-and-exclusive-state) and [Isolation and MVCC](/system-design/core-concepts/42-transaction-isolation-and-mvcc).

### What if you crash after debiting the sender?

**The obvious approach** is "debit here, call the other shard, and if it fails, put the money back". It breaks on the word *fails*. A timeout does not say whether Bob was credited. Refund Alice after a credit that did land, and you have created 50 dollars.

**Instead**, give every shard an **in-transit account**, so each step is a balanced posting on its own:

```diagram
1. Sender shard     debit Alice, credit in-transit      state = debit_done
                                   │
                                   ▼
2. Recipient shard  debit in-transit, credit Bob        key = (txn, 'credit')
                                   │
                                   ▼
3. Sender shard     mark the transfer done              state = completed
```

The recipient leg records a **decision**, not just a success:

```
insert (txn, 'credit') with ON CONFLICT DO NOTHING
if it already existed:  return the state stored there
if Bob's wallet cannot receive:  store state = rejected, commit
else:                            post the money, store state = completed, commit
```

A recovery worker scans the partial index for `debit_done` rows older than a few seconds and calls the recipient shard again with the same transaction id. Every answer is now safe:

- **Completed:** close the transfer with `UPDATE ... WHERE state = 'debit_done'`.
- **Rejected:** flip to `reversed` with the same guard. Only if one row changed, move the money from in-transit back to Alice and give back the spend limit.
- **No answer:** do nothing but retry later, with a growing delay. Never reverse.

The rejection is committed on Bob's side first, so a delayed copy of the credit request cannot land after Alice has been refunded. It finds `rejected` and stops.

**What fails next** is a transfer that stays stuck, for example while Bob's shard is down. Alert after 5 minutes and show it to an operator, but let the same guarded code resolve it. A human editing balances by hand is how one incident becomes two.

Do not keep a running balance for the in-transit account. Every outgoing transfer on the shard would queue on that one row. Sum its entries when you reconcile.

### How do you stop a user passing their limit?

**The obvious approach** increments a Redis counter and compares it with the limit. It is fast and wrong at the edges. The counter and the money commit separately, so a rolled-back transfer still counts, a crash after commit misses one, and a Redis restart resets everyone to zero.

**Instead**, the spend window is a row that changes in the same transaction as the balance, as in the SQL above. Two concurrent sends queue on that row, and the second sees the first one's amount. The cost is one more row update per transfer, on the same shard.

The limit itself comes from identity verification. An illustrative ladder:

| Level | Daily cap | Monthly cap | Largest send if fraud is down without review |
|---|---|---|---|
| Unverified | 0 | 0 | Cannot send |
| Basic | $500 | $2,000 | $20 |
| Verified | $5,000 | $20,000 | $100 |
| Enhanced | $50,000 | $200,000 | $500 |

The verification provider's webhook rewrites `daily_limit` and `monthly_limit` on the wallet. Because the debit reads them inside its transaction, a downgrade applies to every debit that runs after it commits, including requests already accepted.

**What fails next** is the boundary. State whose midnight starts a "day" (UTC is the simple choice), and create the window row with `spent = 0` before the conditional update. A bare upsert would let the first insert of the day skip the condition. A reversal must give the amount back to the period it was taken from, not to today.

The last column is the fraud fallback. Velocity rules still run in the request path. Between the tier's threshold and 500 dollars, allow and queue for review. Above 500, decline. The scorer itself is [its own design](/system-design/problems/75-fraud-detection-system).

### How do top-ups and withdrawals work with a slow bank?

**The obvious approach** calls the bank inside the database transaction. A 20 second bank call now holds the user's balance row for 20 seconds, and a crash after the bank said yes rolls back your only record of it.

**Instead**, split it into two local transactions with the external call between them.

- **Top-up:** record it as `pending`. Credit the wallet only when the provider's signed webhook confirms. The handler runs `UPDATE ... WHERE state = 'pending'` and posts debit provider-clearing, credit wallet in the same transaction. A repeated webhook changes no rows.
- **Withdrawal:** move the money from the wallet to a withdrawal-clearing account first, then call the bank with your transaction id as its idempotency key. Success moves clearing to bank. A definite failure moves it back.

If the bank call times out, leave it pending and ask the bank for its status. Sending a second payout under a new reference is how wallets lose real money. Webhooks get lost too, so a job polls every `pending` row older than the provider's usual settlement time.

**What fails next** is a chargeback. A card top-up can be reversed weeks later, after the money has been spent. The balance cannot go negative, so post the shortfall to a receivable account, freeze sending, and collect from the next incoming money. Holding withdrawals of card-funded money for a few days shrinks the exposure.

> The same pattern, in depth: [design a payment gateway](/system-design/problems/24-payment-gateway).

### How do you prove the ledger is right?

**The obvious approach** is one query that sums every entry and expects zero. It hides two errors that cancel, and it cannot tell you which transfer is wrong.

**Instead**, run checks that each catch something different:

| Check | Runs on | Catches |
|---|---|---|
| Debits equal credits per `(transaction_id, leg)` | One shard | A posting bug |
| Stored balance equals the sum of the account's entries | One shard | A write that skipped the ledger |
| In-transit entries net to zero per finished transfer | All shards | A missing or doubled leg |
| Ledger against bank and provider settlement files | Daily | Reality disagreeing with you |

Drive the third check from saga state, not from a time window. A job that sums "the last hour" will see one leg inside the window and the other outside and cry wolf, or miss a real gap. Pick transfers marked `completed` or `reversed` since the last run, then fetch both legs by transaction id.

The balance check must compare a balance and its entries as of one snapshot, or a transfer that commits mid-query looks like drift.

Never edit an entry. Fix mistakes with a new reversing entry that points at the original.

> Keeping every change as an immutable fact: [Event Sourcing and CQRS](/system-design/core-concepts/19-event-sourcing-and-cqrs).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Reply lost after commit | A spinner, then the same result | The retry hits the key and reads the stored transaction |
| Crash before commit | An error | Nothing was written, key included, so the retry is fresh |
| Recipient shard down | "Sent, arriving soon" | Recovery worker delivers the credit when it returns |
| Sender primary dies | Transfers for those users pause | Fence it, promote the synchronous standby |
| Event log down | Late notifications | The outbox holds rows until it returns |
| Fraud service down | Large sends declined | Tiered fallback, then re-score what was allowed |
| Bank times out | Withdrawal shows pending | Query the bank, never resend blindly |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Shard by user | A spend is one local transaction | Transfers between users cross shards |
| Saga over two-phase commit | No locks held across machines | Recipient sees money slightly later, and you own recovery |
| Limits stored in the database | Exact caps under concurrency | One more write per transfer |
| Outbox | No lost or phantom events | Delayed, repeated delivery |
| Cached balance for display | Cheap reads | It can be a little stale |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Lock the balance in Redis" | The database row is updated with a condition, in the transaction that writes the ledger |
| "If the credit times out, refund the sender" | Retry the credit with the same leg key, and reverse only on a definite rejection |
| "We check the idempotency key in cache" | The key is unique in the database and commits with the money |
| "Kafka gives us exactly-once" | Events repeat, so consumers deduplicate by transaction id |
| "Balance is just the sum of the ledger" | Keep a running balance for speed and reconcile it against the entries |

**How deep to go:** with one to two years of experience, a correct single-database transfer with a ledger and idempotency is a strong start, then describe the two-shard path. Senior candidates are expected to handle the crash between legs and reconciliation without being asked.

## 60-second recall

- **Truth:** PostgreSQL balances plus an append-only, double-entry ledger.
- **Spend:** unique key, limit, conditional debit, ledger and outbox in one commit.
- **Two shards:** debit to in-transit, credit once, close. Reverse only on a definite no.
- **Banks:** pending until confirmed, and a timeout means unknown.
- **Numbers:** 580 average, 5K peak per second, 18 to 36 TB of ledger a year, 98% cross-shard.
- **Proof:** balanced legs, balances match entries, ledger matches the bank.
- **Line to remember:** a timeout is a question, not an answer.

:::depth Senior | Why not serializable for everything? | A stronger level changes what the losing request sees, and your code must handle it.
In PostgreSQL, serializable and repeatable read do not let the second spender quietly continue with the new balance. Its update fails with a serialization error (SQLSTATE 40001), and you must run the whole transaction again.

That is safe if the retry uses the same idempotency key and the retry count is bounded. It gets expensive on a popular row. With 50 requests queued on one merchant balance, each commit can abort the others, so most of the work is thrown away and redone.

Use it when a rule spans rows you cannot lock or express as a condition, such as "the total across all of this user's currencies stays under a cap". Two transactions can each read the total, each add to a different row, and each look legal alone. That is write skew, and read committed will not stop it.

The cheaper fix for that case is to create one guard row per user and update it first, so both transactions queue on it. Here, a conditional update on each row you care about is cheaper and easier to reason about than a stronger level everywhere.
:::

:::depth Senior | The merchant that everyone pays | One balance row can only be updated one commit at a time.
A busy merchant turns its balance row into a queue. If a commit with a synchronous standby holds the lock for 5 ms, that row tops out near 200 updates a second. Push 1,000 a second at it and lock waits pass 200 ms, clients retry, and retries add load.

- **Split incoming money:** credit one of, say, 16 sub-balances chosen by hashing the transaction id. A sweep moves them into the main balance.
- **Sweep safely:** debit a bucket and credit the main row in one transaction with balanced entries, so running it twice moves only what is there.
- **Cost:** showing the total reads 17 rows, and withdrawable money lags until the sweep runs.
- **Do not split spending:** a user's own balance must stay one row, or you have to lock all the pieces to check it.

Buffering credits in Redis looks faster, but it moves money into a store that can lose it.
:::

:::depth Senior | Publishing events without losing money news | The outbox makes the event exist exactly when the transfer does.
Writing to the database and then to Kafka can fail between the two, so a paid merchant never hears about it. Writing to Kafka first can announce a transfer that rolled back.

So insert the event into an outbox table inside the money transaction. A relay publishes it and marks it sent. If the relay crashes between those two steps, it publishes again.

Every consumer therefore deduplicates on `(transaction_id, leg, event_type)`, using a unique row written in the same transaction as its own effect. This matters most for settlement, where a repeated event could become a repeated bank payment.

Key the topic by wallet id so one wallet's events stay in order. Alert on the age of the oldest unsent row, not only the count. A count of 1,000 is normal at 5,000 transfers a second, while a row that is five minutes old is not.

See [the outbox pattern](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox).
:::

:::depth Staff | When the primary dies | A promoted standby must have every transfer you said yes to.
Replicate synchronously to a standby in another zone before acknowledging. Asynchronous replication can promote a copy that is missing confirmed money movements, and no saga logic can repair a debit that no longer exists.

The cost is that a stalled standby stalls commits. Run two candidates and require either one, so one slow machine does not stop the shard. In PostgreSQL that is `synchronous_standby_names = 'ANY 1 (a, b)'`. Promotion must then pick whichever of the two is further ahead.

During failover, clients see errors or timeouts. They retry with the same key, and the unique constraint on the new primary returns the earlier result. Fence the old primary before promoting, so two machines never accept writes for one shard.

One subtlety: if a client cancels while the primary waits for the standby, the commit can exist locally without being replicated. Treat that as unknown and let the retry find out. See [replication and failover](/system-design/core-concepts/08-replication-failover-and-leader-election).
:::

:::depth Staff | Resharding without moving money twice | Choose many logical shards early so users can move as a unit.
Create a few thousand logical shards and map them onto a handful of machines. Growing means moving whole logical shards, not rehashing users. With 4,096 logical shards on 64 machines, each holds 64 of them, and doubling the fleet moves half of each machine's share.

To move one: copy it, stream the changes, briefly stop writes for that shard, verify balance totals and ledger counts, then switch the routing entry and fence the old location.

Sagas in flight carry user ids, not machine addresses, so recovery finds the new home. A recovery call that reaches the old location must be refused, not served, or a credit lands in an abandoned copy.

Expect a pause of seconds for those users. Do not promise a move with no interruption unless you can name the mechanism. See [sharding and partitioning](/system-design/core-concepts/09-sharding-and-partitioning).
:::
