A request can succeed and still look like a failure to the caller. The caller retries, and now you may charge a card twice. Idempotency is how you make the retry harmless.

> **The answer in 30 seconds.** Retries and redelivery are unavoidable, so give every logical operation a stable ID. Record that ID under a unique constraint in the same transaction as the business change, and return the stored result on any repeat. Pass the same ID to external providers, and treat a timeout as unknown until you have checked.

## Why it matters

Three ordinary events run your handler twice:

- A client times out after the server committed, then retries.
- A consumer crashes after doing the work and before acknowledging the message.
- A workflow engine retries a step whose response was lost.

You cannot prove the code ran once. You do not need to. The goal is that repeated runs produce **one business outcome**.

Whether an operation is naturally safe depends on what it does.

| Operation | Safe to repeat? | Why |
|---|---|---|
| `SET status = 'PAID'` | Usually | The end state is the same |
| `SET balance = balance - 10` | No | Each run subtracts again |
| `DELETE /carts/7` | State yes, response maybe not | The second call may say "not found" |
| Charge, reserve, send, append | No | You must define the operation identity |

This comes up in any design with money, orders, bookings, messages or jobs. The [Payment Gateway](/system-design/problems/24-payment-gateway) and [Banking Ledger](/system-design/problems/78-banking-ledger-system) are the sharpest cases.

## How it works

### The key and the fingerprint

The client creates a random key **once per logical operation**, saves it, and reuses it after a timeout, a restart or a retry. The server does three things with it.

1. **Scope it** by tenant and operation, so two customers can never collide.
2. **Store a fingerprint**, a hash of the request in a fixed, normalised form. The same key with a different amount or recipient is a client bug. Reject it instead of returning an unrelated earlier result.
3. **Store the outcome**, so a repeat gets the original answer and not a freshly rebuilt one.

Do not derive the key from the payload alone. Two identical purchases a minute apart can both be real. Only the client knows whether this is a retry or a second order. A workflow can build a stable key from workflow ID and step ID. Never include the attempt number.

### The record lives with the business data

```sql
CREATE TABLE payment_commands (
  tenant_id       TEXT NOT NULL,
  operation       TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_hash    TEXT NOT NULL,
  status          TEXT NOT NULL
    CHECK (status IN ('processing','succeeded','failed','unknown')),
  response_body   JSONB,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, operation, idempotency_key)
);
```

When the whole effect is in one database, do it all in one transaction:

```sql
BEGIN;
INSERT INTO payment_commands (tenant_id, operation, idempotency_key,
                              request_hash, status)
VALUES ($1, 'transfer', $2, $3, 'processing')
ON CONFLICT DO NOTHING;
-- 0 rows inserted: ROLLBACK, read the existing row, compare request_hash,
-- return its stored response.

-- 1 row inserted: apply the ledger entries, then
UPDATE payment_commands SET status = 'succeeded', response_body = $4
WHERE tenant_id = $1 AND operation = 'transfer' AND idempotency_key = $2;
COMMIT;
```

The primary key does the hard work. If two copies arrive at once, PostgreSQL makes the second insert wait for the first transaction, then either conflicts or proceeds if the first rolled back. A crash rolls back both the record and the ledger entries, so a retry starts clean.

A separate Redis marker followed by a database write does not give you this. A crash or failover between the two leaves a marker with no effect, or an effect with no marker.

### When the effect is outside your database

A card network cannot join your transaction. So you split the work and accept a gap you can recover from.

```board
title: One charge, safe to retry
group green Exactly one outcome: api db

client [0,0] white: Client | creates key once | reuses it on retry
api [1.5,0] white: Payment API | claims, calls, records
provider [3,0] blue: Card provider | dedupes on same key
db [1.5,1] yellow: Command table | unique tenant + key | status and response
recon [3,1] red: Reconciler | resolves unknown rows

client -> api: POST + key
api -> db: claim, record
api -> provider: charge, key
recon ..> db: scan stale
recon ..> provider: query status
```

1. **Claim.** Insert the row as `processing` and commit. If the row already exists, return the stored response, or say the operation is still in progress with a `409` or a status URL.
2. **Call.** Send the provider **the same key**. Your local row does not stop a request that already left from being sent again after a crash.
3. **Record.** Write `succeeded` or `failed` with the response.
4. **Reconcile.** If the call timed out or the process died, keep the row. Query the provider or wait for its callback.

### Failed and unknown are different

A card decline is a **definite** failure. Store it and replay it. A timeout is **unknown**: the charge may have happened. Do not release the key because the caller is impatient. Letting the user start a new operation at that point is a product decision that accepts a duplicate risk, not routine retry logic.

A `processing` row that is five minutes old does not prove that no worker is still running. A cleanup job that simply deletes it can authorise a second charge. Recovery needs an owner lease with a fencing number where several workers may resume, plus a status check or a rule enforced at the final side effect.

### Delivery guarantees and what they stop short of

| Guarantee | Promise | What it does not cover |
|---|---|---|
| At most once | No retry, so an attempt may be lost | Nothing says the effect happened. Fine for some telemetry |
| At least once | Retry until acknowledged | Duplicates are normal and your handler must cope |
| Transactional stream processing | Inputs, outputs and offsets commit together inside one system | Other databases and HTTP calls |
| Effectively once effect | Repeated attempts converge on one outcome | The handler may still run many times |

"Exactly once" without naming the boundary hides the part most likely to duplicate.

In [Kafka](/system-design/core-concepts/18-kafka-architecture-and-guarantees), the idempotent producer removes duplicates caused by its own retries. Transactions with a stable `transactional.id` let a consume, transform and produce loop commit outputs and offsets together, and consumers set to `read_committed` see only committed results. Producer epochs fence off an old copy of the producer. None of that makes your database update or HTTP call part of the transaction. [Kafka as a replayable log](/system-design/technologies/kafka-as-replayable-log) covers the broker side.

For a database sink, commit the event ID together with the derived change, or make the write an upsert on a stable key. You cannot fix this by reordering two separate commits:

- Save the offset **after** the external effect, and a crash in between repeats the effect.
- Save the offset **before**, and a crash in between loses it.

The [CDC Pipeline](/system-design/problems/102-cdc-pipeline) depends on idempotent sinks during replay. [Message queues](/system-design/core-concepts/17-message-queues-fundamentals) covers acknowledgement and redelivery.

### Publishing and compensating

The **transactional outbox** writes the business change and the outgoing event row in one local transaction. A relay publishes the row and marks it done. This removes the unsafe dual write where you commit and then crash before publishing. The relay can still publish twice, so consumers deduplicate by event ID.

A workflow engine records each step's intent and completion, then retries activities at least once, so each activity needs a stable key. In a saga, a refund or a release is a new operation with its own identity and recovery path. Compensation is not a rollback. It can fail or arrive late. See [outbox and saga patterns](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox) and [Temporal](/system-design/technologies/temporal-for-durable-workflows).

## Choosing and trade-offs

| Mechanism | What it gives you | Where it stops |
|---|---|---|
| Unique key in the business database | Dedup and result commit atomically with the truth | Needs one transaction boundary, and the index grows |
| Conditional upsert or full-state `PUT` | Naturally replayable for the same resource | Useless for increment, append or charge |
| Redis `SET NX` claim and cached result | Fast concurrency guard for a short window | TTL, eviction or failover can lose the only record |
| Provider idempotency key and status query | The outside system deduplicates its own effect | Scope and retention differ per provider |

**My advice:** put the unique constraint where the truth lives. Add Redis in front only to answer repeats cheaply, and let the database stay the judge.

For a seat booking, a conditional update checks that the seat is free, and a unique `(show_id, seat_id)` constraint stops two owners. A retry reads the reservation linked to its command key. A distributed lock around that logic adds another way to fail and replaces neither check.

A Bloom filter is a poor choice for payment dedup. A false positive would silently swallow a new payment, and a plain filter cannot list or expire entries. Use one only to skip expensive lookups when an authoritative check still follows, or when wrongly skipping an item is acceptable.

For emails and webhooks, keep one durable outbound record and use the provider's key. The recipient may still need to deduplicate on event ID. Exactly-once state does not mean a human sees one message.

### How long to keep the records

Keep them at least as long as the longest possible repeat: client retries, broker retention, workflow retries and disaster-recovery replay, plus any audit period. A 24 hour TTL is a product policy, not a payment guarantee. If an old message can be replayed after its record expired, the duplicate comes back. Archive or compact, but keep any identity that a retained event can still refer to.

## Failure modes

| What breaks | Risk | Response |
|---|---|---|
| Crash after claim, before call | Row stuck in `processing` | Resume under a lease with the same downstream key |
| Timeout from the provider | Charge may exist | Mark `unknown`, query or await callback |
| Redis flushed or failed over | Cached results and markers vanish | Rebuild from the database, never treat a missing marker as permission |
| Provider outage | Retries multiply at every layer | Persist pending work, bounded retries with jitter, show "delayed" |
| Duplicate burst | Dedup store becomes the bottleneck | Quotas and backpressure, since rejecting a duplicate still costs a lookup |
| One very busy account | Hot partition on that account's rows | Keep the dedup row in the same transaction as the data, and split the account itself (sub-balances, queued writes) |

The command table is write-heavy, so count its index and write amplification in your capacity numbers. [Safe commands](/system-design/playbooks/safe-commands-and-exclusive-state) ties identity, authority and exclusive changes together, and [durable work](/system-design/playbooks/durable-work-and-scheduling) covers resuming after crashes. The [workflow orchestration](/system-design/problems/103-workflow-orchestration-temporal) design applies both.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Kafka gives exactly once, so we are safe" | Only inside Kafka, the sink and the provider need their own identity |
| "Check Redis, then write the database" | One transaction with a unique constraint |
| "On timeout, retry with a new ID" | Same key, or you have made a second operation |
| "Delete stuck records after five minutes" | Resolve them by asking the system that may have acted |
| "Hash the request body as the key" | The client names the operation, the hash only detects misuse |
| "The lock prevents double booking" | The database constraint prevents it |

## 60-second recall

- **Cause:** timeouts, redelivery and retries are normal.
- **Key:** created once per operation, scoped by tenant, checked against a fingerprint.
- **Atomic:** dedup record and business change in one transaction.
- **External:** same key downstream, `unknown` state, reconcile.
- **Kafka:** exactly-once processing stops at Kafka's edge.
- **Outbox:** fixes the dual write, not duplicates.
- **Retention:** longer than anything can be replayed.

:::depth Senior | Two requests at the same instant | The interesting bug is not the retry an hour later, it is the double click.
Two copies of one command reach two servers 5 ms apart. A "read, then insert if missing" check passes on both, because neither has written yet. Only an atomic claim works.

With a unique index, the second `INSERT ... ON CONFLICT DO NOTHING` waits on the first transaction's uncommitted row. If the first commits, the second inserts nothing and reads the stored response. If the first rolls back, the second inserts and does the work. No lock service is involved.

With the two-phase flow for an external call, the claim commits early, so the second request sees `processing`. You have three honest choices:

| Choice | Client experience | Cost |
|---|---|---|
| Return `409` | Must retry later | Simplest, needs client backoff |
| Return `202` and a status URL | Polls for the result | One more endpoint |
| Wait briefly for the first | Gets the real answer | Holds connections during an outage |

Prefer the status URL for payments. Waiting looks friendly until the provider slows down, and then every duplicate occupies a connection for the full timeout and your pool empties.
:::

:::depth Senior | Resuming a half-finished charge safely | A lease lets one worker take over, and a fencing number stops the old one.
A row has been `processing` for two minutes. The original worker may be dead, or paused and about to wake up.

```sql
-- extra columns: owner, owner_version, lease_until (the first claim sets it too)
UPDATE payment_commands
SET owner = $worker, owner_version = owner_version + 1,
    lease_until = now() + interval '30 seconds'
WHERE tenant_id = $tenant AND operation = $operation AND idempotency_key = $key
  AND status = 'processing' AND lease_until < now()
RETURNING owner_version;
```

Only one reconciler gets a row back. Every later write includes `WHERE owner_version = $mine`, so the woken original updates nothing.

That protects your database. It does not protect the provider, which never sees your version number. The protection there is the shared idempotency key: both workers send it, and the provider returns one charge. Check how long the provider keeps keys. If some keep them for 24 hours and your reconciler runs after two days, a repeat is treated as new. Past that age, query by your own reference and do not resend. If the provider offers neither, escalate to a human and leave the row `unknown`.
:::

:::depth Staff | Outbox relay and consumer inbox as one chain | Each hop is at least once, so each hop needs its own memory.
The producer side writes `orders` and `outbox` together. The relay publishes and then marks the row. A crash between those two steps publishes the event again, with the same event ID.

The consumer keeps an inbox:

```sql
BEGIN;
INSERT INTO inbox (consumer, event_id) VALUES ($1, $2)
ON CONFLICT DO NOTHING;
-- insert skipped: already applied, just acknowledge
UPDATE shipment SET ... ;
COMMIT;
```

The key includes the consumer name, because two different consumers must each apply the event once. Acknowledge after commit.

Three details separate a working chain from a slide. The event ID must be assigned when the outbox row is written, not by the relay, or republishing makes a new ID. Inbox rows must outlive the broker's retention and any manual replay, so a 7 day topic means keeping them longer than 7 days. And dedup does not restore order: if "cancelled" arrives before "created", compare a per-order version and hold or ignore the stale one.
:::
