A transfer debits an account on one shard, and the process crashes before it credits the other. A payment provider charges a card, and the response is lost. These are not rare cases to clean up later. They are the thing you are designing.

> **The answer in 30 seconds.** First try to keep everything that must change together in one database transaction. If you cannot, two-phase commit gives one atomic commit decision across a few databases that support it, and it blocks if the coordinator is lost. Across services and outside providers, use a saga: commit each step locally, record progress durably, retry with the same operation ID, and compensate when a step definitely fails.

## Why it matters

Once a change spans two machines, either one can fail between your steps. You can be left with money that left one account and never arrived, stock held for an order that no longer exists, or a customer charged twice.

Two ideas solve different problems:

- **Two-phase commit (2PC)** coordinates one commit or abort decision across participants.
- **A saga** commits each local step and keeps enough durable state to finish or to undo.

Neither makes an external API transactional, and neither removes the need to handle an unknown result.

| Where the change lives | Use | What you accept |
|---|---|---|
| Rows in one database or shard | One ACID transaction, with the idempotency record and outbox row inside it | One writer and its capacity limit |
| A few databases under one transaction manager | 2PC, through XA or the database's own distributed transactions | Extra durable round trips, locks held while undecided, possible blocking |
| Independent services, outside providers, long waits or a human | A saga, usually orchestrated, with idempotent steps | Visible half-done states, business-level undo, no isolation |
| One commit plus notifications, search or analytics | Local transaction, transactional outbox, idempotent consumers | At-least-once delivery and lag in the copies |

The first row is the best answer whenever it is available. A [banking ledger](/system-design/problems/78-banking-ledger-system) posts both ledger lines, the balance changes, the idempotency record and an outbox row together on one shard. Distributed coordination starts only when account placement makes that impossible. [Sharding](/system-design/core-concepts/09-sharding-and-partitioning) is usually where that happens.

## How it works

### Two-phase commit

```diagram
Coordinator             Database A                  Database B
    |--- PREPARE ------------>|                          |
    |--- PREPARE --------------------------------------->|
    |<-- YES -----------------|  (written to disk, locked)
    |<-- YES --------------------------------------------|  (same)
    |
    |  writes "COMMIT" to its own log: the decision is now made
    |
    |--- COMMIT ------------->|  apply, unlock           |
    |--- COMMIT ---------------------------------------->|  apply, unlock
```

1. **Prepare.** Each participant checks the change, writes to disk everything needed to commit or abort it, takes the locks, and votes yes or no.
2. **Decide.** Commit only if every vote is yes. Any no, or a failed prepare, means abort. The coordinator writes the decision durably before acting on it.
3. **Commit or abort.** Participants apply the decision and acknowledge. The coordinator resends lost messages.
4. **Release.** Locks and transaction state are cleared.

A yes vote is a promise. The participant can no longer back out on its own, however long the answer takes.

The price is at least two round trips on the request path, several disk flushes, latency set by the slowest participant, and row locks held from prepare until the decision arrives. It also does not give readers a consistent snapshot across databases. That needs its own design.

**The hard case:** the coordinator dies after the yes votes and before anyone hears the decision. The participants are **in doubt**. Committing alone or aborting alone could contradict what another participant did, so they wait, holding locks, until the coordinator recovers or an operator intervenes carefully. 2PC is atomic. It is not always available.

Use it for a small, fixed set of transaction-aware databases where blocking is acceptable. Do not stretch it over ordinary HTTP services, payment providers or human approval. Three-phase commit is not the escape: its safety depends on timing assumptions that a network partition breaks.

### A saga is a state machine

An order creates a `PENDING` row, reserves stock, authorizes payment, then confirms. Each step commits on its own. If payment is definitely declined, release the reservation and mark the order `PAYMENT_FAILED`. If shipping later turns out to be impossible, void or refund the payment, depending on the state it actually reached.

```
order O91   state = PAYMENT_PENDING
  reserve_stock(O91, op = O91:reserve)        -> RESERVED
  authorize_payment(O91, op = O91:auth)       -> timeout (unknown)

Do NOT release the stock. Do NOT start a new charge.
Call authorize_payment again with the SAME op key, or query it.
  AUTHORIZED  -> move to CONFIRMED
  DECLINED    -> release_stock(O91, op = O91:release), mark PAYMENT_FAILED
```

**A timeout is not a no.** The charge may have gone through. Compensate at once and you free the stock while the money is taken. Retry with a new key and you may charge twice. So write the state down **before** calling out, resume with the same operation ID, and reconcile with the provider if retries cannot settle it.

**Compensation is a new business action, not a rewind.** A refund is a second ledger entry. An email cannot be unsent, and shipped goods need a return process. Put reversible steps such as reservations before irreversible ones, and show states such as pending, reserved and refunding to the rest of the system.

The [order management](/system-design/problems/69-order-management-system) and [digital wallet](/system-design/problems/74-digital-wallet-system) designs persist these transitions. A stuck saga retries under its original transaction ID, and a reversal is guarded so it applies once.

## Choosing and trade-offs

### Orchestration or choreography

| Style | How it moves | You gain | You pay |
|---|---|---|---|
| Choreography | Each service reacts to events and picks its next local step | Services stay loosely coupled | The overall state and undo order are spread everywhere |
| Orchestration | One durable workflow records the step and calls each service | One place for status, timeouts, retries and undo order | Another stateful system that must be highly available and versioned |

For a multi-step checkout, choose orchestration. One history answers which step ran, what it returned and what to undo next. Choose choreography for a short reaction chain or independent copies of data, where nothing needs undoing.

```board
title: An orchestrated order saga
api [0,0] white: Order API | creates PENDING order
flow [1,0] green: Orchestrator | records each step | retries same op id
store [2,0] yellow: Workflow store | history, current state
stock [0,1] blue: Stock service | reserve, release
pay [1,1] blue: Payment service | authorize, void
ship [2,1] blue: Fulfilment | confirm
ops [3,0] red: Operator queue | stuck or contradictory

api -> flow: start
flow -> store
flow -> stock
flow -> pay
flow -> ship
store !> ops
```

"Orchestrator" does not mean a loop in one API server's memory. If that server restarts, the saga is lost. Transitions must be stored, and another worker must be able to resume. Workflow engines rebuild progress from recorded history and run a failed step again. Steps therefore run **at least once**, and external effects still need stable idempotency keys. Never put the attempt number in the key, or a retry becomes a new charge. The [workflow orchestration](/system-design/problems/103-workflow-orchestration-temporal) design goes further.

### The outbox: database to message bus

You need to save an order and publish `OrderCreated`. Publish first and the transaction may roll back. Commit first and you may crash before publishing. The **transactional outbox** writes both into the database in one commit:

```sql
BEGIN;
INSERT INTO orders (order_id, idempotency_key, status)
VALUES (:order, :key, 'PENDING');
INSERT INTO outbox (event_id, aggregate_id, type, payload)
VALUES (:event, :order, 'OrderCreated', :payload);
COMMIT;
```

A relay then publishes committed rows to Kafka or SQS. It can read the database change log with a tool such as Debezium, or poll for unpublished rows with an index and mark them as sent.

Publishing and marking are two separate systems, so a crash between them publishes the event again. You get reliable **at-least-once** delivery, not exactly-once effects. Each consumer records the `event_id` in the same transaction as its own change. The outbox also does not move the saga forward by itself. See [Saga and Outbox](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox) and [idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

Keep notification, search and analytics consumers off the request path. Alert on the age of the oldest unpublished row and on consumer lag, not only on queue depth.

## Failure modes

### No isolation between steps

After the debit commits and before the credit does, another request can read the lower total. If the saga later reverses, that state was real and somebody may have acted on it. A saga gives neither atomicity nor isolation across the whole workflow. You design around it:

- **Model value in flight.** Separate available from reserved money, and available from held stock, so nobody spends a pending amount.
- **Guard every transition.** Update only from the expected state, tagged with the saga and operation ID. A late reply from an abandoned attempt must not reopen a finished saga.
- **Use semantic locks.** Block cancel or ship while payment is pending, with a status column rather than a database lock held for minutes.
- **Reconcile.** Compare provider authorizations, ledger entries, reservations and workflow history. Retrying a compensation forever is not recovery.

**TCC** (try, confirm, cancel) is the reservation-shaped variant for services that can implement all three calls. It still needs durable coordination and idempotency.

### Design recovery before the happy path

Every step, forward or compensating, needs a timeout, a bounded retry policy with backoff and jitter, a stable key, a list of final errors, and a query that reports what really happened. Send poisoned or contradictory cases to an operator queue with the full history.

| What breaks | What you see | Recovery |
|---|---|---|
| Orchestrator dies mid-step | Saga sits in one state | Another worker resumes and repeats the call with the same key |
| Response lost after an external effect | Unknown result | Query or retry, then advance |
| Compensation keeps failing | Money or stock stuck | Alert, operator queue, manual action recorded in the history |
| Reservation expires while payment completes | Two paths race | One conditional update decides. The loser voids or refunds |
| Relay stops | Downstream goes stale | Alert on oldest outbox row, resume from it |

The reservation race deserves care. Expiry should reclaim abandoned holds, but a timeout release and a final confirm must never both apply.

Measure the oldest in-flight saga, attempts per step, compensation failures, outbox age and reconciliation differences. Then test a crash after every local commit and a lost response after every external effect. That list proves the design converges. The number of boxes does not.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Use 2PC across the microservices" | A saga with durable state, since providers cannot prepare and blocking spreads |
| "If it times out, roll back" | The result is unknown. Retry or query with the same key |
| "The saga makes it atomic" | Other requests see the middle. Model pending states |
| "The outbox gives exactly-once" | At-least-once, so consumers deduplicate |
| "Kafka transactions solve it" | They cover Kafka reads and writes, not your payment provider |
| "Compensate to undo" | A new action that can itself fail and must be retried |

## 60-second recall

- **First choice:** one local transaction.
- **2PC:** prepare, decide, commit. Blocks when the coordinator is lost after yes votes.
- **Saga:** local commits plus durable state, retries and compensation.
- **Unknown:** a timeout is not a rejection, so reuse the operation ID.
- **Outbox:** event row in the same commit, delivered at least once.
- **Isolation:** none across steps, so reserve, guard and reconcile.
- **Line to remember:** say what happens after a crash between any two steps.

:::depth Senior | The guarded update that settles a race | One conditional write decides between expiry and late payment.
A reservation expires at 10:15. The payment callback arrives at 10:15. Both workers read `RESERVED`, both proceed, and you have released stock for a confirmed order.

Never read then write. Put the expected state in the update:

```sql
-- payment confirmed
UPDATE reservation SET state = 'CONFIRMED'
 WHERE id = :id AND state = 'RESERVED';

-- expiry sweeper
UPDATE reservation SET state = 'EXPIRED'
 WHERE id = :id AND state = 'RESERVED' AND expires_at <= now();
```

The database locks the row, so one statement changes one row and the other changes none. Zero rows is information, not an error.

No distributed lock and no leader election is needed, because both paths meet at one row. If the confirm changes nothing, look at why. `CONFIRMED` means this is a duplicate callback, so return success. `EXPIRED` means money was taken for stock you gave away, so start a void or refund, or try to reserve again and tell the customer which happened.

Do the stock adjustment in the same transaction as the state change. A separate "release stock" call after marking `EXPIRED` can be lost, so drive it from an outbox row written in that commit and make the release idempotent on the reservation ID.
:::

:::depth Staff | 2PC inside modern databases | Replicating the coordinator and participants removes most of the blocking, not the cost.
The classic complaint is that a dead coordinator freezes participants. Systems such as Spanner and CockroachDB still commit across ranges with a form of two-phase commit, but each participant, and the transaction record that holds the decision, lives in a consensus group. If one machine dies, another replica takes over with the same state, so the decision can still be found.

That changes the answer in an interview. "2PC blocks" is true for one coordinator on one disk. A replicated version stays available while a majority of each group survives. It still pays quorum round trips, still holds or detects conflicting writes, and latency grows when the groups are in different regions. A transaction touching two regions 80 ms apart cannot commit in 5 ms.

So the choice is rarely "2PC or saga" in the abstract. It is: can one database product own all this data? If yes, its distributed transaction is simpler than hand-written compensation. If the steps cross services, providers or people, no database transaction covers them, and you need a saga regardless.

PostgreSQL offers `PREPARE TRANSACTION` for external coordinators. A forgotten prepared transaction keeps its locks and blocks vacuum cleanup, so monitor `pg_prepared_xacts` if you use it.
:::

:::depth Senior | Idempotent steps, concretely | The participant must remember the operation and return the same answer.
A saga is only safe if every participant treats a repeated call as the same call. Store the operation key with the effect, in one transaction:

```sql
BEGIN;
INSERT INTO operation (op_key, request_hash, status)
VALUES ('O91:reserve', :hash, 'DONE')
ON CONFLICT (op_key) DO NOTHING;
-- if a row was inserted, apply the effect
UPDATE stock SET available = available - 1, reserved = reserved + 1
 WHERE sku = :sku AND available > 0;
COMMIT;
```

The application branches on the insert count. If nothing was inserted, read the stored result and return it. Reject a matching key with a different request hash, since that is a client bug. If the stock update changes no row, record the refusal as the result, so a retry after restocking does not quietly succeed for an order already marked failed.

Compensation needs one more guard. A release can arrive **before** the delayed reserve it is cancelling. Have the release write a marker for the operation even when there is nothing to undo, and have the reserve check that marker. Without it, the late reserve holds stock forever.

Keep operation records longer than the longest possible retry, including a manual replay from the operator queue days later. Deleting them early quietly turns a retry back into a new request.
:::
