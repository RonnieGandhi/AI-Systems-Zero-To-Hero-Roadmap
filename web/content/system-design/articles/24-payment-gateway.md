The money moves inside systems you do not control, over a network that can lose the answer. Your job is to never charge twice and never lose track, even when you do not yet know what happened.

> **The answer in 30 seconds.** Require an idempotency key and store it in PostgreSQL. Run each payment as a state machine. Call the provider with a stable key of your own, treat a timeout as pending, and resolve it by query, webhook and reconciliation. Record money in an append-only double-entry ledger. Never touch raw card numbers.

A PSP, or payment service provider, is a company such as Stripe or Adyen that talks to card networks for you.

## Functional requirements

1. Create, capture, void and refund payments.
2. Route payments to several providers and receive their callbacks.
3. Notify merchants of every outcome.
4. Keep a ledger of all money movements.
5. Reconcile against provider files and bank deposits.

**Out of scope:** the card vault, currency pricing and fraud models.

**Ask before designing:** are you the gateway or a merchant calling one, do you authorize and capture separately, and how many providers must you route between?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Correctness | No operation takes effect twice | Durable idempotency keys |
| Auditability | Debits equal credits, nothing edited | An append-only ledger |
| Scale | 500 million transactions a day, 20,000 a second at peak | Sharding by merchant |
| Latency | Authorization under 500 ms at p99 | A short, mostly straight path |
| Availability | 99.99% for the payment API | Several providers, each isolated |
| Card safety | No raw card numbers on your servers | Hosted fields and tokens |

## Capacity estimates

| Estimate | Working | So what |
|---|---|---|
| Write load | 20,000 payments a second, several commits each | Far past one primary, shard by merchant |
| Shards | 20,000 ÷ about 2,000 per primary = 10 | Start with 32 logical shards for headroom |
| Ledger growth | 1 billion entries a day × 500 bytes ≈ 500 GB a day, 180 TB a year | Partition by date and archive from day one |
| Calls in flight | 20,000 a second × 0.5 s = 10,000 open calls | A connection limit and timeout per provider |

The 2,000 payments per primary is an assumption to replace with a load test. Say this aloud: **if one provider slows to 5 seconds, its share of open calls grows tenfold**, so without separate limits one slow provider starves the rest.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Idempotency record | Request hash, lease, saved response | `(merchant, idempotency_key)`, unique |
| Payment | Amount, state, version, PSP reference | Payment id, PSP reference |
| Operation | One capture, void, refund or chargeback | Its own id, linked to the payment |
| Ledger entry | Account, debit or credit, currency | Account and date, append only |
| Webhook event | Provider event and processed flag | Provider event id, unique |

All five live in PostgreSQL, sharded by merchant so one payment's rows stay together. Redis and the event queue are never the record.

```
idempotency (merchant_id, idem_key, request_hash, status,
             locked_until, response, payment_id)
            PRIMARY KEY (merchant_id, idem_key)
payments    (id PK, merchant_id, amount_minor, currency, state, version,
             psp, psp_ref, captured_minor, refunded_minor)
            UNIQUE (psp, psp_ref)
operations  (id PK, payment_id, kind, amount_minor, state, psp_ref)
ledger      (id PK, operation_id, account_id, direction, amount_minor
             CHECK (amount_minor > 0), currency, created_at)
            UNIQUE (operation_id, account_id, direction)
            INDEX (account_id, created_at)
psp_events  (provider, event_id, payload, processed_at)
            PRIMARY KEY (provider, event_id)
outbox      (payment_id, version, payload, published_at)
```

Amounts are integers in the smallest currency unit, so no floating point rounding. A payment id encodes its shard, and you pass that id to the provider as your reference, so a callback can be routed to the right database without searching them all.

## API design

```
POST /v1/payments
     Idempotency-Key, amount, currency, token
POST /v1/payments/{id}/captures    amount
POST /v1/payments/{id}/voids
POST /v1/payments/{id}/refunds     amount
GET  /v1/payments/{id}
POST /v1/psp-webhooks/{provider}   signed
```

Every `POST` that moves money needs an `Idempotency-Key`. A 202 means pending, not failed, and the merchant should wait for the callback or call `GET`. A decline is a normal result with a reason code, not a server error, so clients do not retry it automatically. Provider webhooks may repeat and may arrive late.

## High-level design

### One step or two?

| | Direct charge | Authorize, then capture |
|---|---|---|
| Money | Taken at once | Held, then taken when you say |
| Customer cancels | Refund, which costs money and days | Void the hold |
| Partial shipment | Charge all, refund some | Capture what you ship |
| Extra burden | Little | Holds expire and add states |
| Choose it for | Downloads, instant services | Anything delivered later |

**My advice:** support authorize and capture as the core model, and treat a direct charge as both at once. Designing for two steps covers one step. The reverse is painful.

### Draw this

```board
group green The straight path: merchant orch adapter psp
group blue How the truth comes back: hooks recon

merchant [0,0] white: Merchant | card token, never the card
orch [1,0] green: Payment orchestrator | idempotency + state machine
adapter [2,0] white: PSP adapter | limit and timeout per PSP
psp [3,0] white: Provider (PSP) | talks to card networks
db [1,1] yellow: Payments DB | keys, states, ledger | and outbox, one commit
hooks [2,1] white: Webhook ingest | verify signature | dedupe by event id
recon [3,1] red: Reconciliation | files and bank deposits
notify [0,2] white: Merchant webhooks | signed, retried for 24 h
queue [1,2] purple: Event queue | from the outbox

merchant -> orch: pay
orch -> adapter
adapter -> psp
orch -> db: commit
psp ..> hooks: callback
hooks -> db: apply
recon -> psp: files
recon !> db: repair
db ..> queue
queue ..> notify
notify ..> merchant: signed events
```

Build it in this order:

1. The straight path: merchant, orchestrator, provider.
2. The database, written before the provider is called.
3. The second way truth arrives: callbacks and files. That loop is what makes it a payment system.
4. The outbox, queue and merchant webhooks.

### One payment, end to end

1. The buyer types the card into fields hosted by the provider. The merchant's page receives a token and never sees the number.
2. The merchant's server posts the token and amount with an idempotency key.
3. The orchestrator commits the idempotency record and a `PENDING` payment.
4. The adapter calls the provider, using the operation id as the provider's key.
5. The provider approves. One transaction marks the payment `AUTHORIZED`, saves the response and writes the outbox. No money has moved, so no ledger entries yet.
6. When the goods ship, the merchant captures. The same steps run, and this time balanced ledger entries commit with the state change.
7. The outbox relay publishes, and the merchant receives a signed webhook.
8. Later the provider's settlement file and the bank deposit are matched against the ledger.

## Deep dives

### What states can a payment be in?

```diagram
┌─────────┐  send  ┌─────────┐  approved  ┌────────────┐  capture  ┌──────────┐
│ CREATED │───────▶│ PENDING │───────────▶│ AUTHORIZED │──────────▶│ CAPTURED │
└─────────┘        └────┬────┘            └─────┬──────┘           └──────────┘
                        │ refused               │ void or expiry
                        ▼                       ▼
                   ┌──────────┐            ┌──────────┐
                   │ DECLINED │            │ VOIDED   │
                   └──────────┘            └──────────┘
```

**The obvious approach** is a status column that anything may set. Then a delayed "authorized" callback overwrites "captured", and the books are wrong.

**Instead**, states only move forward, and every change is conditional on what was read:

```
UPDATE payments SET state = 'AUTHORIZED', version = version + 1
 WHERE id = :id AND state = 'PENDING' AND version = :seen;
```

Zero rows means someone else moved it first. Reread and decide whether there is anything left to do. This one rule protects you from a racing webhook, a racing sweeper and a paused worker that wakes up late.

One payment can be captured in parts and refunded several times, so those are separate operation rows with their own small state machines. The payment keeps running totals.

**What fails next:** an authorization expires unused, typically after about a week, depending on the card network. Store the expiry, and alert the merchant before it passes.

> Locking choices: [Isolation and MVCC](/system-design/core-concepts/42-transaction-isolation-and-mvcc).

### How does a retry avoid a second charge?

**The obvious approach** looks for the key, and if absent processes the payment and saves it. Two retries arriving together both find nothing and both charge.

**Instead**, claim the key first under a unique constraint, with a hash of the request, and **commit** it:

```
INSERT INTO idempotency (merchant_id, idem_key, request_hash,
                         status, locked_until)
VALUES (:m, :key, :hash, 'IN_PROGRESS', now() + interval '30 seconds')
ON CONFLICT DO NOTHING;
```

One row inserted means you own the request. Zero rows means read the existing one:

| On the next request with that key | Answer |
|---|---|
| Same body, finished | The stored response |
| Same body, still running | 409, try again shortly |
| Different body | Reject, the key is being misused |
| Owner died and its lease expired | Take the lease, ask the provider what happened, then continue |

Send the provider a key derived from your operation id, the same on every attempt. That covers the gap a lease cannot: if the old owner was only paused and wakes up, both callers use one provider key, and the version check lets only one of them write.

**The trap:** providers remember keys for a limited time, often around a day. A retry after that is a new charge to them. So before resending anything old, query by your reference.

Redis may cache finished responses. It must not be the record, because a failover can forget a key and let a duplicate through.

> The full technique: [Idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### The provider timed out. Now what?

**The obvious approach** marks the payment failed and lets the customer try again. The first charge may have succeeded, so now they have paid twice.

**Instead**, the payment stays **PENDING**.

- 500 ms is the normal target. At about 2 seconds, stop waiting and answer the merchant with 202 and pending.
- Ask the provider for the status of your reference, with growing delays.
- Accept its webhook if that arrives first.
- A sweeper picks up anything still pending after a few minutes.
- Reconciliation catches whatever all of those miss.

Read the query answers carefully. "Approved" and "declined" are final. **"Not found" is not proof** that it failed, because your request may still be in flight. Retry it with the same key to the same provider, or wait.

**Never resend that payment to a different provider.** The second one has never heard of your first attempt, so you can charge twice. Fail over only when the first provider definitely did not accept it, such as a refused connection before anything was sent. A circuit breaker may steer **new** payments away from a sick provider. It may not move uncertain ones.

**What fails next:** the slow provider consumes all your workers. Give each provider its own connection pool, concurrency limit and timeout, so 10,000 stuck calls to one cannot block the others. Past the limit, fail fast or route new payments elsewhere.

> See [Circuit Breakers](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads).

### How do you record the money?

**The obvious approach** adds to a balance column. When the number is wrong, nothing tells you which operation broke it.

**Instead**, every movement is two or more entries whose debits equal credits in each currency. Capturing 100 dollars with a 3 dollar fee:

| Account | Debit | Credit |
|---|---|---|
| Receivable from provider | 100 | |
| Merchant balance | | 97 |
| Platform fee | | 3 |

When the provider pays out 100 to your bank, debit cash and credit the receivable. A receivable that never clears is money you were promised and did not get.

A mistake is corrected by a reversing entry, never an update, so history always explains the balance. The unique key on `(operation_id, account_id, direction)` means a replayed capture cannot post twice.

The state change, the ledger entries and the outbox event commit in **one local transaction**. That transaction cannot include the provider, which is why pending states and reconciliation exist. An independent job checks the books:

```
SELECT operation_id, currency FROM ledger
 GROUP BY operation_id, currency
HAVING SUM(CASE direction WHEN 'D' THEN amount_minor
                          ELSE -amount_minor END) <> 0;
```

It should return nothing. A balance table updated in the same transaction is fine for fast reads, as long as it can be recomputed from the entries.

> The outbox is described in [Microservices Patterns](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox).

### What can go wrong with webhooks and files?

**Incoming:** verify the signature over the raw body and reject old timestamps. Insert the event under the unique provider event id, then apply it and mark it processed in one transaction. Remembering the id first and crashing before applying would lose the event forever. Events also arrive out of order, which the state rules above already handle. Reply quickly, or the provider retries and may disable your endpoint.

**Outgoing:** you deliver to merchants at least once, signed, with growing delays for up to 24 hours. Tell them to deduplicate by event id and to fetch the payment for its current state. One merchant's dead server must not delay others, so queue per merchant and cap concurrency.

**Reconciliation** is the backstop that needs no event to arrive:

1. Match your ledger against each provider's settlement file by reference and amount.
2. Match the provider's totals against bank deposits.

Expect three kinds of break: they have it and you do not (a lost response), you have it and they do not (never submitted or reversed), and amounts differ (fees or currency conversion). Fix each with new entries and a recorded reason. Even 99.9% automatic matching leaves 500,000 unmatched items a day at this volume, so invest in matching rules and a real work queue.

### What breaks, and what happens next?

| Failure | What the merchant sees | How you recover |
|---|---|---|
| Crash after provider approval | Pending | Sweeper or webhook completes it |
| Provider outage | Higher latency, then another route | Breaker steers new payments, uncertain ones wait |
| Shard primary dies | Errors for those merchants briefly | Promote the synchronous standby, fence the old one |
| Queue down | Late notifications | The outbox keeps events |
| Redis cache lost | Slightly slower replays | Read the idempotency table |
| Webhook endpoint of ours down | Slower confirmation | Provider retries, and queries cover the gap |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Idempotency record in the database | Survives crashes and failovers | An extra commit on every payment |
| Answer "pending" after 2 s | No false declines, no blocked merchant | Merchants must handle a later result |
| Shard by merchant | One local transaction per payment | A very large merchant becomes a hot shard |
| Append-only ledger | A full audit trail | Fast storage growth and archiving work |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "ACID guarantees the charge and the record agree" | ACID covers your database, and reconciliation covers the provider |
| "On timeout, mark it failed" | Mark it pending and find out |
| "Retry on the backup provider" | Only if the first one certainly did not accept it |
| "Update the merchant's balance" | Append balanced entries, and derive or update the balance with them |
| "We encrypt card numbers in our database" | Hosted fields send cards to the provider, and you keep a token |

**How deep to go:** with one to two years of experience, idempotency and honest pending states matter most. Senior candidates should explain the crash after provider success, ledger design and reconciliation without being led.

## 60-second recall

- **Key:** merchant plus idempotency key plus request hash, durable before any call.
- **State:** forward only, conditional on the version read.
- **Timeout:** pending, resolved by query, webhook or reconciliation.
- **Failover:** new payments only, never an uncertain one.
- **Ledger:** balanced, append-only, committed with the state change.
- **Scale:** shard by merchant, isolate each provider.
- **Line to remember:** unknown is a state, and you must model it.

:::depth Senior | Crash right after the provider said yes | The committed intent is what makes the charge recoverable.
You committed `PENDING`, called the provider, got approval and died before saving it. The buyer's money is held and your database still says pending.

On restart a sweeper claims payments that have been pending too long, using `FOR UPDATE SKIP LOCKED` so several workers can share the job. It commits a short lease first, so no transaction stays open, and then queries the provider by your reference. The webhook may get there first. Both paths use the same conditional transition from `PENDING`, so exactly one of them changes the row, and only that transaction writes the outbox event and the saved response. The other sees zero rows and stops.

The merchant, meanwhile, retries with the same key. They find the idempotency record in progress with an expired lease, which sends them down the same query path instead of charging again.

This works only because the record existed **before** the call. Call first and save second, and you can hold money that no row in your system knows about. Then the only thing that finds it is the settlement file, a day later, as an unexplained item.
:::

:::depth Senior | Partial captures and refunds | Each operation is its own record with its own key.
Keep a payment intent, and separate rows for every capture, void, refund and chargeback. A single status column cannot describe a payment captured twice and refunded once.

Two refunds of 60 arriving together against a capture of 100 must not both succeed. Reserve the amount conditionally before calling the provider: `UPDATE payments SET refunded_minor = refunded_minor + 6000 WHERE id = :id AND refunded_minor + 6000 <= captured_minor`. The second one changes no rows and is refused.

If the refund then fails for certain, subtract the reservation. If it times out, leave it reserved until you know, because releasing it early allows a second refund on top of one that may have happened.

Ledger entries post when the refund is confirmed: debit the merchant balance, credit the receivable. Whether your fee is returned is a contract rule, and it is its own pair of entries. A merchant balance can go negative after a refund of money already paid out, so decide how you recover it, usually by netting against the next payout.
:::

:::depth Staff | A busy merchant's balance row | Updating one balance in every transaction serializes your biggest customer.
If each commit holds the balance row's lock for 2 ms, that merchant tops out near 500 payments a second, however many servers you add.

One option is to split the balance into, say, 16 sub-accounts, credit one at random and sum them on read. Balances stay current. Checks such as "may this payout proceed" must lock all 16, in order, which is acceptable because payouts are rare.

The other option is to append entries only, with no balance update in the payment transaction, and have one consumer per merchant compute balances in order a moment later. Writes are as fast as inserts, but the balance lags, so a payout must wait until the computation has passed a known point before it trusts the number.

Choose by whether anything must be refused when funds run short. Incoming payments never need that check, so they can use either. Debits do.

A very large merchant may also need its own shard, or to be split by sub-merchant, since sharding by merchant cannot spread one merchant.
:::

:::depth Staff | Losing a region | Active-passive is the honest default for money.
Two regions accepting the same idempotency key independently can both charge it, because neither sees the other's record in time. Run one writer, with a synchronous standby in another zone and a replica in a second region.

Cross-region replication is usually asynchronous, so failover can lose the newest commits, including idempotency records. Say the lag is 2 seconds at 20,000 payments a second: up to 40,000 payments may be missing in the new region while the providers have them.

So fence the old writer first, promote, and do not immediately accept everything. Pull the providers' transactions for the window and recreate the missing rows from your reference, which they echo back. Until that finishes, treat an unknown idempotency key for the affected period with suspicion and query the provider before charging.

Making replication synchronous across regions removes the gap and adds tens of milliseconds or more to every commit, plus an outage whenever the link drops. Some businesses accept that for the ledger. State which you chose and what it costs.
:::

:::depth Senior | Chargebacks, payouts and keeping cards out | Money can move back weeks after you thought a payment was finished.
A chargeback is the buyer's bank reversing a payment. Treat it as a new operation with its own states: opened, evidence sent, won or lost. Deduplicate on the chargeback id, since providers report it more than once. Post entries that move the amount and any fee out of the merchant balance when it opens, and reverse them if you win. Evidence has a deadline, so it needs a timer.

Settlement pays merchants in batches, commonly a day or two after capture. A payout is an operation too: reserve the balance conditionally, send it, and keep it pending until the bank confirms. A rejected transfer returns the amount to the balance through new entries.

On card safety, the point of hosted fields is scope. If the number never reaches your servers, logs or database, far less of your system falls under the strictest card data rules. Watch the places it leaks by accident: request logging, error reports and support tools. Store the token, the last four digits and the expiry, which is enough to show the buyer which card was used.
:::
