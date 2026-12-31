Splitting a system into services creates problems one database used to solve for you. Three patterns handle the big ones: moving traffic off a monolith, finishing a workflow that spans services, and publishing an event that matches what was saved.

> **The answer in 30 seconds.** Use the **strangler fig** to move one capability at a time behind a router, with a way back. Use a **saga** when one business action needs several local transactions, and write a compensation for each step that can be undone. Use a **transactional outbox** to save the change and the event in the same database transaction. They solve different problems, so use only the ones you have.

## Why it matters

In a monolith, "create the order, reserve stock, record payment" can be one transaction. Once orders, inventory and payments own separate databases, any step can succeed while the next fails or times out.

Moving code into new repositories does not finish a split. You still have to shift live traffic without a risky big-bang release, survive half-finished operations, and tell other services what happened without losing or inventing events.

Also be ready to argue against splitting. Separate services pay off when teams need to deploy independently or parts need to scale differently. A boundary on a class diagram is not a reason. If one service can own the whole rule, keep one local transaction.

## How it works

### Strangler fig: migrate one slice at a time

A strangler fig grows around a tree until the tree is gone. Here, a router sits in front of the old system and takes over one capability at a time.

```board
title: Strangler routing
client [0,0] white: Clients | one public address
router [1,0] white: Router or gateway | routes by path and cohort
legacy [2,0] blue: Legacy monolith | still owns /users
newsvc [2,1] green: Orders service | now owns /orders
olddb [3,0] yellow: Legacy database
newdb [3,1] yellow: Orders database | the write authority

client -> router
router -> legacy
router -> newsvc
legacy -> olddb
newsvc -> newdb
olddb ..> newdb: backfill and CDC
```

At first the router forwards everything to the monolith. Then:

1. **Pick a coherent capability,** such as order history, not a scattering of methods.
2. **Fix the contract.** An **anti-corruption layer** translates the old data shapes, so the new service does not inherit the old tables.
3. **Backfill and verify.** Copy history in checkpointed batches, record the log position where live changes must continue from, and reconcile counts and sample values.
4. **Choose one write authority.** Change data capture can feed a shadow copy. Having the application write both databases independently lets them drift apart.
5. **Shift by cohort.** Internal users, then a small tenant group, comparing results, latency and business numbers.
6. **Retire the old path** once you no longer need to roll back.

The hard part is data, not routing. Flipping the route back is easy for reads. After the new service has accepted writes, the old system does not have them, so rollback needs reverse sync or is only safe for reads. Say which is true for each step.

### Saga: a workflow with compensations

A saga is a chain of local transactions. Each commits on its own. If a later step fails, you run new actions that undo the business effect of the earlier ones.

```diagram
  Order --------> Payment --------> Inventory --------> Shipping
  create          authorise         reserve             send
  OK              OK                FAIL

  Compensate, newest first:   void the authorisation, then cancel the order
```

A compensation is not a rollback. Other requests could see the order while it existed. A refund appears on a statement beside the charge. An email cannot be unsent.

| Style | Where progress lives | Use it when |
|---|---|---|
| Orchestration | A durable coordinator records each step and calls participants | The flow is long, branches or needs timeouts. You must run the coordinator |
| Choreography | Each service reacts to events and emits the next | The chain is short and stable. The overall state is harder to see as it grows |
| One local transaction | One database | One service owns the whole rule. Prefer this |

Every participant needs the same discipline:

- **Idempotent commands,** because they will be delivered twice.
- **Saved state** for each transition, so a restart can resume.
- **Timeout is not rejection.** "Payment timed out" means pending. Query or reconcile before you refund or retry.
- **A pivot step.** Once something cannot be undone, such as shipping a parcel, the saga only moves forward, retrying until done.

Sagas give no isolation. Others can see stock reserved while payment is still pending. Make that visible with states like `RESERVED` and `PAYMENT_PENDING`, refuse illegal transitions, and sweep up stalled workflows with expiry or reconciliation jobs. [2PC vs saga](/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga) compares this with atomic commit.

### Transactional outbox: save and publish together

Writing the database and then publishing to a broker is a **dual write**. A crash between them loses the event. Publishing first can announce an order that was rolled back.

Write the event into a table in the same transaction instead:

```sql
BEGIN;
WITH paid AS (
  UPDATE orders SET status = 'PAID'
  WHERE id = $1 AND status = 'PAYMENT_PENDING'
  RETURNING id
)
INSERT INTO outbox_events (event_id, aggregate_id, event_type, payload)
SELECT $2, id, 'OrderPaid', $3 FROM paid;   -- no transition, no event
COMMIT;
```

A separate relay then publishes the rows.

| Relay | How | Trade-off |
|---|---|---|
| Polling | Query unsent rows, publish, mark sent | Simple. Adds database load and needs careful locking between relays |
| Change data capture | Read committed inserts from the write-ahead log | Low load on tables. Another system to run and monitor |

Delivery is **at least once**. The relay can publish, crash before recording it, and publish again. So give each event a stable id and schema version, use the entity id as the partition key when order matters, and make consumers ignore ids they have processed. A broker's idempotent producer only removes duplicates from its own retries within a producer session. It does not cover a restarted relay resending a row.

The outbox does not make the database and broker commit together, and it promises nothing about delay. Alert on the age of the oldest unpublished row or on capture lag. Delete rows only after they are safely captured, plus a margin for replay.

### The sidecar, briefly

As services multiply, each needs encryption between services, retries and telemetry. A **service mesh** puts a proxy such as Envoy beside each application container.

```diagram
  Kubernetes pod
  +-----------------------------------------------+
  |  app container  <--- localhost --->  Envoy    |
  +------------------------------------------|----+
                                             |  mTLS
                                             v
                              other pods' Envoy sidecars
```

You get mutual TLS and uniform metrics without changing application code. You pay memory, an extra hop on each side and a control plane to operate. The app must still forward trace headers and keep writes idempotent. With a handful of services, a shared library is usually enough.

## Choosing and trade-offs

| Your problem | Pattern | Not needed when |
|---|---|---|
| Replace part of a live system | Strangler fig | You are building new, or can afford a planned cutover |
| One action, several databases | Saga | One database can own the rule |
| Other services must learn of changes | Outbox | Nothing downstream depends on the change |
| Cross-service reads | API composition or a read model | None of the three is required |

They compose well. Checkout saves the order and an `OrderCreated` row together. An orchestrator consumes it, reserves stock, authorises payment with a stable key and records each result, using an outbox for its own commands. Later, the order read API can move to a new service by strangler routing without changing who owns the workflow.

The events describe facts already committed. Search, analytics and notifications are [derived views](/system-design/playbooks/ordered-facts-and-derived-views) that can be rebuilt. [PostgreSQL](/system-design/technologies/postgresql-for-authoritative-state) gives the local transaction and log, and a [workflow engine](/system-design/technologies/temporal-for-durable-workflows) can hold saga state and timers. Neither makes your business operations idempotent for you.

## Failure modes

| What goes wrong | Why | Fix |
|---|---|---|
| Old and new code disagree on a schema | Both run during migration | Expand first, migrate writers then readers, contract last |
| A compensation fails | The refund call is down | Retry with the same command id, stay in `COMPENSATING`, then hand to a person |
| Duplicate event applied twice | Consumer crashed before saving its position | Record the event id in the same transaction as the effect |
| Outbox backlog | Relay was down | Alert on age, size for catch-up, clean up by partition, throttle replay |
| Distributed monolith | Shared tables and lockstep releases | Merge the services back, or give each real ownership and a contract |

The [e-commerce platform](/system-design/problems/22-ecommerce-platform) shows order states and compensation, including the detail that cancelling after stock is committed means restocking, not releasing a reservation. The [payment gateway](/system-design/problems/24-payment-gateway) keeps unknown provider results pending. The [CDC pipeline](/system-design/problems/102-cdc-pipeline) covers log capture, safe outbox cleanup and the limits of ordering across tables.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Use microservices to scale" | Name the part that scales or deploys differently |
| "A saga rolls everything back" | It compensates, and others may see the steps between |
| "Save, then publish to Kafka" | That loses events, use an outbox |
| "The outbox gives exactly-once" | At least once, with consumer deduplication |
| "Dual write during migration" | One write authority, others follow from its log |

## 60-second recall

- **Strangler:** router, one capability, one write owner, cohort rollout.
- **Saga:** local commits, saved state, compensations, a pivot.
- **Outbox:** state and event in one transaction, relay later.
- **Delivery:** at least once, so deduplicate.
- **Restraint:** one database beats a saga when you can have it.
- **Line to remember:** never write two systems and hope.

:::depth Senior | The inbox on the consumer side | Deduplication must commit with the effect.
A consumer that applies an event and then commits its offset can crash between them and apply it again. Checking a cache of seen ids first has the same gap.

Put an inbox table in the consumer's database. In one transaction, insert the event id under a unique constraint and apply the change. If the insert conflicts, you have done this one already, so skip it and acknowledge.

This works when the effect is in the same database. For an external effect, such as sending a payment, pass a stable idempotency key to the provider instead, and record the outcome when you learn it.

Expire inbox rows only after the longest possible redelivery, including a manual replay of the topic. Where events carry a version per entity, you can avoid the table: apply only if the incoming version is higher than the stored one. Say which of the two you use for each consumer.
:::

:::depth Senior | Ordering in the outbox | Commit order is not the order you assigned ids.
A polling relay often reads "rows with id greater than the last one I sent". With concurrent transactions, id 101 can commit before id 100. The relay sends 101, moves its mark past 100, and 100 is never published.

Mark rows as sent instead of tracking a high-water mark, or use log-based capture, which sees transactions in commit order.

With several polling relays, `FOR UPDATE SKIP LOCKED` lets them share work, but two of them can then publish events for one order out of sequence. Partition the work by entity id, or run one active relay per partition.

Ordering holds only per partition key. A consumer that needs "order created" before "payment captured" across two topics must tolerate the reverse: park the early event, or fetch current state. Test this by replaying events shuffled and duplicated, and check that the final state still comes out right. Do this before production does it for you.
:::

:::depth Staff | Sagas and the missing isolation | Design the states other requests are allowed to see.
Two sagas can interleave. One cancels an order while another is still shipping it. Because there are no held locks, you add protection yourself.

A **semantic lock** is a status such as `CANCELLING` that other operations must respect. A **commutative update** (add 5, subtract 5) stays correct in any order, where "set to 40" does not. **Rereading** the version before a step catches a change made since the saga started. **Reordering** steps helps too: put the ones likely to fail early, and the irreversible ones last.

Also decide what happens to a command that arrives after its compensation. A delayed "reserve" after "release" can leave stock held forever. Record the saga id as cancelled and reject late commands that carry it. This is the same fencing idea used for stale workers. Write the allowed transitions down as a table and reject everything else, so a surprising interleaving fails loudly instead of corrupting an order.
:::
