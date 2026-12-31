An order touches stock, money and a delivery truck, and each lives in a different system that can fail halfway. Order management is the record that stays right while all of them misbehave.

> **The answer in 30 seconds.** Create the order first, in one transaction, under a unique idempotency key. Drive it with an orchestrator that reserves stock and authorizes payment, saving progress after every step and compensating on failure. Change status only through guarded transitions, and publish events from an outbox.

## Functional requirements

1. Place an order, reserving stock and authorizing payment.
2. Track it through a fixed lifecycle, including several shipments.
3. Cancel or return all or part of it, with refunds.
4. Show order history and status to buyers and support.

**Out of scope:** the cart, the catalogue, warehouse picking and payment processing itself.

**Ask before designing:** must the buyer learn the payment result before the page returns, can one order ship in several parcels, and what is the peak rate compared with the average?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Exactly one order | One checkout action creates one order | A unique constraint on the idempotency key |
| Valid states | No illegal transition, ever | Conditional updates and an audit log |
| Latency | Placement under 2 s at p99, status under 50 ms | Deadlines on every external call |
| Availability | 99.99%, with placement surviving slow dependencies | A durable pending state |
| Scale | 10,000 placements per second at peak | Sharding by user |
| Retention | 7 years or more | Archiving old orders |

## Capacity estimates

Take 10 million orders a day, 5 KB each, 50 million status checks a day, and a peak of 1 million orders in 100 seconds.

| Estimate | Working | So what |
|---|---|---|
| Write rate | 115 per second on average, 10,000 at peak | Design for the peak, about 90 times higher |
| Commits at peak | 10K orders × about 4 commits each = 40K per second | Shard the database. 16 shards take 2.5K each |
| Calls in flight | 10K per second × 1 s payment call = 10,000 open calls | Deadlines, and a queued path for peaks |
| Storage | 10M × 5 KB = 50 GB a day, about 18 TB a year | Move old orders to cheaper storage |
| Status reads | 50M a day = about 580 per second | Ordinary database reads, no clever cache needed |

The sentence to say: **this is a write and correctness problem, not a read problem.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Order | Status, payment status, saga step, totals, version | `order_id`, and `(user_id, placed_at)` for history |
| Order item | SKU, quantity, price, discount and tax as charged | `order_id` |
| Shipment | Warehouse, items, carrier, tracking, its own status | `order_id`, tracking number |
| State log | Who changed what, when and why | `order_id`, append-only |
| Outbox | Events waiting to be published | Unpublished rows |

```sql
orders (order_id PK, user_id, idempotency_key, request_hash,
        status, payment_status, saga_step, next_attempt_at,
        cancel_requested, version, total_minor, currency, placed_at)
  UNIQUE (user_id, idempotency_key)
  INDEX (user_id, placed_at DESC)
  INDEX (next_attempt_at) WHERE status = 'PENDING'

order_items (order_id, line_no, sku_id, qty, unit_price_minor,
             discount_minor, tax_minor, shipment_id)
shipments (shipment_id, order_id, status, carrier, tracking_no, last_event_at)
carrier_events (carrier, event_id) UNIQUE
refunds (refund_id PK, order_id, amount_minor, status)
order_state_log (order_id, from_status, to_status, actor, reason, at)
outbox (id, order_id, order_version, type, payload, published_at)
```

Shard by `user_id` and encode the shard inside `order_id`, so either one routes directly. Money is in integer minor units. Items store the price at purchase, never a pointer to today's price.

## API design

```
POST /v1/orders              Idempotency-Key, { cart_id, address_id, payment_token }
     -> 201 confirmed | 202 pending | 402 declined | 409 out of stock
GET  /v1/orders/{id}
GET  /v1/users/me/orders?cursor=
POST /v1/orders/{id}/cancel  Idempotency-Key, { lines? }
POST /v1/orders/{id}/returns Idempotency-Key, { lines, reason }
POST /v1/webhooks/carriers/{carrier}
```

A 202 is an honest answer: the order exists, the outcome is not known yet, poll it. The same key with a different body is rejected. Prices come from the server, never from the request.

## High-level design

### Who drives the steps?

| | Orchestrator | Choreography |
|---|---|---|
| Flow is defined | In one service | Across everyone's event handlers |
| "Where is this order stuck?" | Read one row | Reconstruct from several services |
| Coupling | Orchestrator knows the steps | Services know only events |
| Choose it for | Money, stock and compensation | Side effects such as email and analytics |

**My advice:** orchestrate the steps that must succeed or be undone: reserve, authorize, confirm. Let everything else react to events. A distributed transaction across these services is not available from a payment provider, and would hold locks while you wait.

> Background: [Distributed Transactions](/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga).

### Draw this

```board
group green Placement: client orders db recover
group purple Side effects: outbox bus consumers

client [0,0] white: Checkout | idempotency key
orders [1,0] blue: Order orchestrator | reserve, then authorize | saves each step | compensates on failure
stock [2,0] white: Inventory | reserve with expiry
pay [3,0] white: Payment | authorize, capture later

db [1,1] green: Order database | order, items, key, | state log, outbox
recover [0,1] red: Recovery worker | finishes stuck orders
outbox [1,2] purple: Outbox relay
bus [2,2] purple: Order events | keyed by order id
consumers [3,2] white: Downstream | shipping, invoice, | email, search
carriers [2,1] white: Carrier updates | webhooks and polling

client -> orders
orders -> stock
orders -> pay
orders -> db
recover !> orders
db ..> outbox
outbox ..> bus
bus ..> consumers
carriers -> db
```

Build it up in this order:

1. **The record:** order, items and idempotency key in one transaction.
2. **The steps:** reserve, authorize, confirm, with progress saved.
3. **The crashes:** a recovery worker and reconciliation.
4. **The rest of the company:** outbox and events.
5. **The truck:** shipments and carrier updates.

### One order, end to end

1. The buyer presses "Place order" with a key made when the checkout page loaded.
2. The orchestrator prices the cart and commits the order as `PENDING`.
3. It reserves stock with a hold that outlasts the payment step, then authorizes the card.
4. One transaction marks the order `CONFIRMED`, records the saga step and adds an outbox row. The buyer gets 201. The outbox event then drives confirming the stock hold, retried until it succeeds.
5. The relay publishes the event. Shipping creates parcels, and email goes out.
6. As each parcel leaves, you capture its amount. Carrier updates move it to delivered.

## Deep dives

### How does a double click create only one order?

**The obvious approach** checks a cache, then the database, then inserts. Two concurrent requests both find nothing and both create. At 10 million orders a day, even 1% retries is 100,000 chances.

**Instead**, insert the order with `(user_id, idempotency_key)` in the **first** transaction. The second request violates the unique constraint, reads the existing order and returns its current state. Compare `request_hash`: a different body under the same key is a bug in the client, so reject it.

A cache may speed up retries, but the constraint decides. It works on a sharded database only because both requests carry the same `user_id` and so reach the same shard.

The first response matters too. If the original request is still running, the duplicate finds a `PENDING` order. Return 202 with the order id. Do not start a second saga beside the first, and do not wait on a lock for it to finish.

**What fails next:** the buyer reloads checkout and gets a new key. Tie the key to the checkout session and cart version, not to the page view.

> See [Idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### How does the order survive a crash between steps?

**The obvious approach** calls inventory and payment from the request and writes the order afterwards. A crash after the charge leaves money taken and no record of why.

**Instead**, save the step before moving on, and give each external call a key derived from the order, such as `order-811-authorize`.

```diagram
orchestrator          database            inventory          payment
     |                    |                   |                  |
     |--- PENDING ------->|                   |                  |
     |--- reserve --------------------------->|                  |
     |--- reserved ------>|                   |                  |
     |--- authorize -------------------------------------------->|
     |                    |                   |   timeout: ?     |
     |--- query by key ----------------------------------------->|
     |--- CONFIRMED ----->|                   |                  |
```

A recovery worker takes `PENDING` orders whose `next_attempt_at` has passed, using `FOR UPDATE SKIP LOCKED`, and pushes that time forward as its lease. The slow original request may still be running, so every step result is written with `WHERE version = :v`. The loser re-reads. Repeating the external call is safe because the other side recognises the key.

The stock hold must outlive the slowest payment path. Reserve with a generous expiry, and before authorizing, mark the hold as in payment so the inventory sweeper does not release it while you wait. See [inventory holds](/system-design/problems/66-inventory-management-system).

Order the steps so the hardest to undo comes last. Releasing a hold is free and invisible. Voiding an authorization leaves a pending line on the buyer's bank statement for days. So reserve first, and touch money only when stock is certain.

A timeout from payment means **unknown**. Do not release stock and mark it failed. Query the provider, and compensate only on a definite answer: void the authorization, release the reservation.

**What fails next:** "not found" can mean the request has not arrived yet. Retry with the same key, or cancel by your reference, and reconcile daily so a late authorization on a failed order gets voided.

### How do you make illegal transitions impossible?

**The obvious approach** is a status column that any service may set. A delayed "confirmed" message then revives a cancelled order.

**Instead**, publish one state machine and keep payment status in its own field:

```diagram
PENDING ---> CONFIRMED ---> SHIPPED ---> DELIVERED ---> RETURNED
   |             |
   +--> FAILED   +--> CANCELLED
```

Every change is `UPDATE orders SET status = :to, version = version + 1 WHERE order_id = :id AND status = :from AND version = :v`, with the log row and the outbox row in the same transaction. Zero rows updated means someone else moved it: reload and decide again.

A conflict is normal, not an error. The API answers a late cancel with 409 and the current state. An event consumer that finds the order already past its target treats the message as done. Only a transition that should be impossible, such as delivery of a cancelled order, raises an alert, because it means the warehouse and your record disagree.

The log makes this debuggable. Support can answer "why is this cancelled?" from one query showing who, when and why.

With several parcels, derive the parent from the shipments and never set it by hand. Some shipped and some not reads as partially shipped. All delivered reads as delivered.

**What fails next:** two parcels update at once. Each transaction reads the other's old status, and neither marks the order delivered. Lock the order row first, then update the shipment and recompute, so the two run one after the other.

> The anomaly has a name, write skew: [Isolation and MVCC](/system-design/core-concepts/42-transaction-isolation-and-mvcc).

### How do you handle carrier updates?

**The obvious approach** trusts webhooks and applies each as it arrives. They arrive twice, late and out of order, and some never arrive.

**Instead**, verify the signature, insert `(carrier, event_id)` so duplicates stop at the constraint, and apply a status only if the transition is allowed and the carrier's event time is newer. A late "in transit" cannot undo "delivered". "Delivery failed, out again tomorrow" is a legal step backwards, so list the allowed moves and do not just rank statuses.

Acknowledge fast. Store the raw event, return 200, and process from a queue. A carrier that waits on your database will time out and resend, and in a backlog the resends double your load.

The webhook knows a tracking number, not your shard. Write a small global lookup from tracking number to order id when you create the label.

Poll shipments that have been quiet too long, say every 30 minutes, and raise a support task after several days of silence.

### What if the buyer cancels or returns?

**The obvious approach** sets `CANCELLED` and refunds. Meanwhile the warehouse seals the box and ships it.

**Instead**, cancellation is a **request** once picking starts. The warehouse is the authority on whether the box can still be stopped. If it can, put the stock back and void the authorization. If not, the order continues and becomes a return. A cancel that arrives while the order is still `PENDING` sets a flag, and the confirm update refuses to proceed when it is set, so the orchestrator compensates and marks the order `FAILED`.

A partial cancel releases only those lines. If nothing has been captured, lower the amount you capture later. If the money was taken, create a refund for what was paid on those lines.

For a return, refund only after the parcel is received and checked. Each refund has its own row and id, used as the provider's idempotency key. Reject any refund that would take the total refunded above the total captured.

**What fails next:** the refund call times out. Leave it `pending` and query it. Sending a second refund with a new id pays the buyer twice.

> Steps that run for days, such as a return waiting for a parcel: [durable work and scheduling](/system-design/playbooks/durable-work-and-scheduling).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Orchestrator dies | "Processing" for a minute | Recovery resumes from the saved step |
| Inventory is down | Checkout fails fast | No charge was attempted. Buyer retries |
| Payment is slow | A 202 and a pending order | Query by key, keep the stock hold alive |
| Outbox relay stops | No emails or labels | Events wait in the table. Alert on the oldest unpublished row |
| Shard primary dies | Those users cannot order briefly | Promote a synchronous standby and fence the old primary |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Orchestrated saga | One visible flow with compensation | Intermediate states that the UI must show |
| Synchronous reserve and authorize | The buyer learns the result at once | Latency tied to two other systems |
| Capture at shipment | Cheap cancellation | Expiring authorizations to manage |
| Shard by user | Atomic order creation and fast history | Support search needs a separate index |
| Events from an outbox | No lost or phantom events | Consumers lag and must handle duplicates |

**Capture when you ship**, not at placement. Cancelling before shipment is then a void, not a refund. Authorizations expire after some days, so long back-orders need a new one. Check that your provider allows several partial captures before promising one per parcel.

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Use a distributed transaction" | A saga with compensation, because external services commit on their own |
| "Check Redis for the idempotency key" | A unique constraint in the same transaction |
| "If payment times out, cancel" | Query first, because the charge may have gone through |
| "Publish to Kafka after saving" | Write an outbox row in the same transaction |
| "Status is just a column" | A state machine enforced by conditional updates, with history |

**How deep to go:** with one to two years of experience, show the state machine, idempotent placement and compensation. Senior candidates are expected to handle unknown outcomes, recovery and the outbox without prompting.

## 60-second recall

- **First write:** order plus unique idempotency key.
- **Saga:** reserve, authorize, confirm, saving each step.
- **Timeouts:** unknown, so query and reconcile.
- **States:** conditional updates, logged, parent derived under a lock.
- **Events:** outbox, then consumers that deduplicate.
- **Carriers:** dedupe, check the transition, poll the gaps.
- **Line to remember:** record the intent before you touch the outside world.

:::depth Senior | The outbox and duplicate events | At-least-once delivery moves the work of deduplication to each consumer.
The relay reads unpublished rows, publishes them, then marks them. It can crash between the two, so events arrive twice.

One trap: do not poll with `WHERE id > last_seen`. Ids are assigned before commit, so row 101 can become visible after row 102 and is skipped for ever. Poll on `published_at IS NULL`, or read the database log with change data capture.

Each consumer records the event id in the same transaction as its own effect. For effects outside a database, such as email, pass the id to the provider if it supports idempotency, and accept a rare duplicate if not.

Delete or archive published rows in batches, or the table and its index grow without limit.

Key the topic by order id and run one relay per shard, so one order's events stay in order. Include the order version, and ignore anything older. See [ordered facts](/system-design/playbooks/ordered-facts-and-derived-views).

Measure relay delay as a number people watch.
:::

:::depth Staff | Absorbing a 10,000 per second peak | Accept fast, process at the rate the slowest dependency allows.
A payment call that takes 1 second at 10,000 orders a second means 10,000 calls in flight, and the provider may rate limit you long before your database struggles.

Under pressure, write the order as `PENDING`, return 202 and let workers drive the saga from a queue. The buyer sees "processing" for a few seconds.

Size the workers to the provider's agreed rate. At 4,000 authorizations a second, a 100 second burst of 1 million orders takes 250 seconds to drain, so the last buyer waits about two and a half minutes. Say that number.

Status polls also rise with the wait, so tell the app how long to wait before asking again.

Bound the queue and watch the age of the oldest pending order. If it keeps growing, stop accepting new orders instead of taking ones that will fail an hour later. Stock reservations must outlive the backlog.
:::

:::depth Senior | Refunding one line of a discounted order | Refund what was paid for that line, not its list price.
An order has a jacket at 60 and shoes at 40, with a coupon taking 10 off the whole basket. Allocate the discount at order time, in proportion: 6 to the jacket and 4 to the shoes. Store it on each line.

Returning the shoes refunds 36 plus the tax actually charged on 36. Refunding 40 would give money away, and a buyer could return lines one by one to keep the whole coupon.

Work in minor units. Proportional splits leave remainders, so give the last line whatever is left, and the parts always sum to the total. Shipping follows its own rule: many shops refund it only when the whole order comes back or the fault is theirs.

Decide what happens if the remaining basket no longer qualifies for the coupon. Either claw the discount back from the refund or honour it. It is a policy, so store the rule version with the order. See [coupon design](/system-design/problems/72-coupon-discount-engine).
:::

:::depth Staff | Search and support queries | The transactional shards cannot answer "find the order with this email".
Sharding by user makes a lookup by email or product a fan-out to every shard.

Feed a search index from change data capture or the outbox, holding a flattened copy of each order. Update it only when the event's order version is newer than the indexed one. It lags by seconds, so support opens the found order from the primary before acting on it. Never drive a status change from the index.

Be careful with fan-out queries as a fallback. They work in testing and fail when support is busiest.

Old orders can leave the primary after a year or so into partitioned archive storage, with the index still pointing at them. Deletion requests must reach both, while records you must keep for tax stay with personal fields reduced to what the law requires.

Record the refund against the line, so a second return of the same shoes is rejected by the database.
:::

:::depth Senior | What survives losing the primary | Say which failures you cover instead of saying zero data loss.
Commit to a synchronous standby in another zone, and an acknowledged order survives losing one machine or one zone.

It costs commit latency, and if no standby can confirm, writes stall unless you allow falling back to asynchronous, which reopens the loss window. Choose that behaviour in advance.

Fence the old primary before promoting. A primary that was only cut off and keeps accepting writes creates two histories of the same order, which is far harder to repair than a short outage. Test the failover on purpose, with orders in flight.

A region loss is different. With asynchronous cross-region copies, the last seconds of orders may be missing. The payment provider still knows about their authorizations, so reconciliation can find them by your order reference and void or rebuild them. Inventory holds for those orders expire on their own.

Test the index rebuild from scratch, because one day you will need it.
:::
