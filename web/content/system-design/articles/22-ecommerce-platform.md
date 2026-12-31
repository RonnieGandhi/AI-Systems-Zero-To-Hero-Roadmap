An online store is two systems sharing a logo: a catalog that is read constantly and may be a few seconds stale, and a checkout that is used far less and must never sell what it does not have. The interview is about drawing that line and defending the checkout side.

> **The answer in 30 seconds.** Serve browsing from a search index and caches. Keep orders and stock in PostgreSQL. Reserve stock at checkout with a conditional update that expires after 15 minutes. Drive payment and fulfilment as a saga with compensations. Put a Redis gate in front only for flash sales.

## Functional requirements

1. Search and filter products, and view product details.
2. Keep a cart across sessions and devices.
3. Quote the price, then check out exactly once.
4. Fulfil, notify and refund the order.
5. Survive flash sales on a single product.

**Out of scope:** recommendations, warehouse operations and seller onboarding.

**Ask before designing:** is this a marketplace with many sellers per product, are flash sales in scope, and is money taken at order or at shipment?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Correctness | Stock never goes below zero | One database decides each unit |
| Catalog scale | 500 million products, 100 million daily users | Separate read copies |
| Search | 200,000 queries a second at peak, counting typeahead and filter changes, p99 under 200 ms | A search index, not the order database |
| Peak orders | 10 million a day, flash peaks of 10,000 a second | Admission control for hot items |
| Availability | Catalog 99.99%, even if checkout is struggling | Read and write paths fail separately |
| Freshness | Search catches up within a few seconds | Stale is allowed on the read side only |

## Capacity estimates

| Estimate | Working | So what |
|---|---|---|
| Orders | 10 million a day ≈ 116 a second | Small for a database |
| Browsing | 5 billion page views a day ≈ 58,000 a second | Hundreds of reads per order |
| One hot row | 2 ms per update ≈ 500 updates a second | A flash sale at 10,000 a second is 20 times over |
| Order storage | 10 million × about 2 KB = 20 GB a day | About 7 TB a year, so partition and archive |

Say this aloud: **reads get their own copies of the data, and one hot product needs its own path**. Spread across many products, 10,000 orders a second is a much easier problem, one that sharding solves.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Product | Attributes and seller offers, in a document store | Product id, and the search index |
| Cart | Items and quantities in Redis, 30-day expiry | User or guest id |
| Inventory | Available units, the truth for stock | `(sku, seller)` |
| Reservation | Quantity, status, expiry | Order id, and expiry for the sweeper |
| Order | State and a frozen price snapshot | Order id, indexed by buyer |

Inventory, reservations, orders and the outbox live in PostgreSQL, so one transaction covers them.

```
inventory    (sku, seller_id, available CHECK (available >= 0))
             PRIMARY KEY (sku, seller_id)
reservations (id PK, order_id, sku, seller_id, qty CHECK (qty > 0),
              status, expires_at)
             UNIQUE (order_id, sku, seller_id)
             INDEX (expires_at) WHERE status = 'ACTIVE'
orders       (id PK, buyer_id, idempotency_key, request_hash, state,
              version, total, currency, payment_ref)
             UNIQUE (buyer_id, idempotency_key)
             INDEX (buyer_id, created_at DESC)
order_items  (order_id, sku, seller_id, qty, unit_price)
outbox       (order_id, version, payload, published_at)

Redis
  cart:{user_id}        hash  sku -> quantity, expires in 30 days
  flash:stock:{sku}     counter, only during a sale
```

The `CHECK` on `available` is the last line of defence. Even a buggy query cannot drive stock below zero.

## API design

```
GET  /v1/search?q&filters&cursor
GET  /v1/products/{id}
PUT  /v1/cart/items/{sku}     quantity
POST /v1/quotes               price with expiry
POST /v1/checkout    Idempotency-Key, quoteId
GET  /v1/orders/{id}
POST /v1/orders/{id}/cancel   Idempotency-Key, refunds if paid
```

The cart call sets a quantity instead of saying "add one", so a retry is safe. Checkout with a repeated key returns the first order, and the same key with a different body is refused. An expired quote is refused too, so the buyer sees the new price.

## High-level design

### When do you take the stock?

| | At add to cart | At checkout | After payment |
|---|---|---|---|
| Buyer experience | Item is theirs while they browse | Held while they pay | May pay and then hear "sold out" |
| Abandoned carts | Lock up stock for hours | Lock it for minutes | Lock nothing |
| Extra work | Expiry for millions of carts | Expiry for active checkouts | Refunds and apologies |
| Choose it for | Rarely | Almost everything | Goods that cannot run out |

**My advice:** reserve at checkout. Carts are wish lists, and most never turn into orders. Say clearly that adding to a cart holds nothing.

### Draw this

```board
group blue Browse side, stale is fine: browse search
group green Checkout, strict: orders pay orderdb queue

shopper [0,0] white: Shopper | browses far more than buys
browse [1,0] white: Browse and cart | carts in Redis, no hold
search [3,0] yellow: Search index + cache | may be seconds behind
gate [0,1] white: Flash sale gate | waiting room | Redis Lua counter
orders [1,1] green: Order service | runs the checkout saga
pay [2,1] white: Payment provider | authorize, later capture
orderdb [1,2] yellow: Order DB | stock truth, reservations | orders + outbox
queue [2,2] purple: Event queue | from the outbox
sweeper [1,3] red: Sweeper | releases expired holds
fulfil [2,3] blue: Fulfilment | ship, notify, capture

shopper -> browse: read
browse -> search
browse -> orders: checkout
shopper -> gate: hot item
gate -> orders: token
orders -> pay: auth
orders -> orderdb: reserve and save
orderdb ..> queue
queue ..> fulfil
queue ..> search: index
sweeper !> orderdb: after 15 min
```

Build it in this order:

1. Order database and checkout, because that is where correctness lives.
2. Payment, then the sweeper for abandoned checkouts.
3. The read side: search index and caches.
4. The queue that connects them.
5. The flash sale gate, last.

### One checkout, end to end

1. The buyer asks for a quote. The pricing service returns items, tax, shipping and discounts with an expiry.
2. They confirm with an idempotency key. The order service checks the quote is still valid.
3. **One transaction** reserves the stock, saves the order as `PENDING` with its price snapshot and writes an outbox event.
4. It asks the payment provider to authorize, using a key derived from the order id.
5. On approval, one transaction commits the reservation and marks the order `CONFIRMED`.
6. The outbox relay publishes the event. Fulfilment picks it up and the buyer gets an email.
7. When the parcel ships, the money is captured.
8. Stock changes flow to the search index a few seconds later.

## Deep dives

### How do you never oversell?

**The obvious approach** reads the stock, checks it in code and writes it back. Two buyers both read 1, both pass the check and both write 0. One unit is sold twice.

**Instead**, let the database check and subtract in one statement, and record the reservation in the same transaction:

```
BEGIN;
UPDATE inventory SET available = available - :qty
 WHERE sku = :sku AND seller_id = :seller AND available >= :qty;
-- zero rows changed: out of stock, roll back
INSERT INTO reservations (order_id, sku, seller_id, qty, status, expires_at)
VALUES (:order, :sku, :seller, :qty, 'ACTIVE', now() + interval '15 minutes');
COMMIT;
```

The second buyer's update waits for the first to commit, rechecks the condition against the new value and changes nothing. This holds at PostgreSQL's default read committed level. For several items, update them in a fixed order such as by SKU, so two carts cannot deadlock.

```diagram
┌────────┐  payment authorized  ┌───────────┐
│ ACTIVE │─────────────────────▶│ COMMITTED │
└───┬────┘                      └───────────┘
    │ 15 minutes pass, or checkout fails
    ▼
┌──────────┐
│ RELEASED │  stock added back once
└──────────┘
```

A sweeper releases expired reservations. The stock goes back only if this statement actually flipped the status, so two sweepers cannot return it twice:

```
WITH freed AS (
  UPDATE reservations SET status = 'RELEASED'
   WHERE id = :id AND status = 'ACTIVE' AND expires_at < now()
  RETURNING sku, seller_id, qty)
UPDATE inventory i SET available = i.available + f.qty
  FROM freed f WHERE i.sku = f.sku AND i.seller_id = f.seller_id;
```

The sweeper also leaves alone any order whose payment is still unknown. Watch the count of reservations past expiry: if it keeps growing, popular items look sold out while units sit in the warehouse, which loses sales without raising a single error.

**The race to name:** payment succeeds just as the sweeper releases. Committing the reservation is also conditional on `ACTIVE`. If it changes nothing, try to reserve again: run the conditional stock update and flip the same row from `RELEASED` to `COMMITTED` in one transaction, because the unique key forbids a second row. If the stock is gone, void the payment and tell the buyer.

> Why this is safe at common isolation levels: [Isolation and MVCC](/system-design/core-concepts/42-transaction-isolation-and-mvcc).

### What if payment times out or the process dies?

**The obvious approach** wraps the whole checkout in one database transaction, payment call included. A provider taking 5 seconds then holds row locks on a popular item for 5 seconds, and everyone behind it queues. It still cannot roll back money.

**Instead**, commit before the call, commit after it, and give each step an undo:

| Step done | If a later step fails |
|---|---|
| Stock reserved, order `PENDING` | Release the reservation, cancel the order |
| Payment authorized | Void the authorization |
| Reservation committed | Restock once, as a compensating change |
| Shipped and captured | Refund, and handle the return |

The one case you must not treat as failure is a **payment timeout**. The money may be held. Mark the order `PAYMENT_UNKNOWN`, push the reservation's expiry out, and ask the provider about your key. Its webhook may answer first. Both paths use the same conditional state change, so only one of them acts.

**A crash between steps** leaves the order row saying how far it got. A recovery worker finds orders stuck in a state for too long and either continues or compensates. That works because every call it might repeat carries the same key. A workflow engine such as Temporal stores this progress for you.

**Events must not be lost between the database and the queue.** Publishing after commit can crash in between. Writing the event to the outbox inside the transaction means a relay will publish it, possibly twice, so consumers skip repeats by `(order_id, version)`.

> Compensation and the outbox are explained in [Microservices Patterns](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox).

### How do you survive a flash sale?

**The obvious approach** lets everyone hit the checkout. 10,000 requests a second on one row that does 500 means connections pile up, timeouts trigger retries and the whole checkout stops, including for unrelated products.

**Instead**, keep the crowd away from the database. A waiting room admits shoppers at a rate checkout can handle. Then a script checks and decrements a counter in one step:

```
-- KEYS[1] = flash:stock:{sku}   KEYS[2] = flash:buyers:{sku}
if redis.call('SISMEMBER', KEYS[2], ARGV[1]) == 1 then return -2 end  -- one each
local left = tonumber(redis.call('GET', KEYS[1]) or '0')
if left < 1 then return -1 end                                        -- sold out
redis.call('DECR', KEYS[1])
redis.call('SADD', KEYS[2], ARGV[1])
return left - 1
```

A winner gets a short-lived signed token, and everyone else gets "sold out" from memory in a millisecond. Workers with a bounded queue turn tokens into real reservations using the same conditional update as before. Only winners reach the database, so 1,000 units means about 1,000 writes, about two seconds of work, instead of a million attempts.

Redis only decides **who gets to try**. A failover can lose recent decrements and let too many through, and then the database rejects the extras. A token that never becomes a reservation expires, and a reconciliation step returns that unit to the counter and removes the buyer from the set, once. If the two disagree badly, stop admitting, reset the counter from the database and resume.

The counter is loaded from the database before the sale opens, and admissions stay closed until that load is verified. Show winners a "securing your item" state while the worker writes the reservation, and let them poll the order.

**What fails next:** bots take all the units. Require login, limit per account and per payment method, and randomise admission for people already waiting when the sale opens.

> Script patterns: [Redis Patterns](/system-design/core-concepts/13-redis-patterns-for-interview-systems). Rejecting early: [Backpressure](/system-design/core-concepts/37-backpressure-and-load-shedding).

### How does browsing stay fast and roughly right?

**The obvious approach** queries the product tables for every search. Text matching, typo tolerance and facet counts across 500 million products at 200,000 queries a second would swamp the database that takes orders.

**Instead**, products live in a document store, since a laptop and a shirt share few attributes (PostgreSQL with JSON columns is a fair choice too). Changes flow through the queue into a search index.

Two details matter:

- **Ordering.** Key the queue by product id, and index with the document's version number, so a delayed older update is rejected rather than overwriting a newer one.
- **Rebuilds.** Build a new index beside the old one from a snapshot plus the log, then switch an alias. A mapping change never takes search down.

So a result can show an item that just sold out. That is acceptable, because checkout rechecks price and stock against the database. Filtering out sold-out items in the index is a nicety, updated only when stock crosses zero, not on every sale.

**Carts** live in Redis as a hash per user with a 30-day expiry and persistence on. A failover can lose the last few edits, which is tolerable for a cart and never for an order. On login, merge the guest cart by taking the larger quantity per item, so running the merge twice does not double anything.

### What breaks, and what happens next?

| Failure | What the buyer sees | How you recover |
|---|---|---|
| Search cluster down | No filters or text search | Serve cached category and product pages |
| Order database primary dies | Checkout pauses | Promote the synchronous standby, fence the old primary |
| Payment provider down | "We are confirming your payment" or try later | Stop admitting new payments, resolve unknown ones by query |
| Sweeper stops | Items show sold out while unsold | Alert on overdue reservations, release in batches |
| Queue down | Delayed emails and stale search | Outbox holds events until it returns |
| Redis lost during a sale | Sale pauses | Rebuild the counter from the database before reopening |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Separate read copies | Browsing never slows checkout | Search can show sold-out items |
| Reserve at checkout | Stock is locked for minutes, not hours | A buyer can lose an item sitting in the cart |
| Saga across order and payment | No lock held across an outside call | Visible in-between states and undo code |
| Redis gate for flash sales | The database sees only winners | Two counts that can drift and need reconciling |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Lock the inventory when added to cart" | Carts hold nothing, checkout reserves with an expiry |
| "Check stock, then decrement" | One conditional update, and check the row count |
| "Use two-phase commit across order and payment" | A saga, because the provider will not join your transaction |
| "Redis holds the inventory" | Redis gates the crowd, PostgreSQL decides |
| "Allow a tiny oversell rate" | Zero is the rule, and any oversell is an incident |

**How deep to go:** with one to two years of experience, separate reads from checkout and get the conditional update and expiry right. Senior candidates should handle payment timeouts, the sweeper race and hot products unasked.

## 60-second recall

- **Split:** stale-tolerant browsing, strict checkout.
- **Reserve:** at checkout, 15 minutes, conditional update.
- **Release:** `ACTIVE` to `RELEASED` once, restock in the same transaction.
- **Saga:** reserve and save, authorize, commit, ship, capture.
- **Unknown payment:** keep the hold, ask the provider with the same key.
- **Flash sale:** waiting room, Redis gate, database confirms.
- **Line to remember:** never let a read model authorize a purchase.

:::depth Senior | Locking choices for stock | The conditional update wins by default, and the alternatives have specific uses.
`SELECT ... FOR UPDATE` locks the row, lets you read it, apply complex rules and then write. Use it when the decision needs several rows, such as choosing which warehouses fill an order. It holds locks across more round trips, and under contention the waiting requests tie up the connection pool.

A version column (optimistic locking) holds no lock while you think. You update `WHERE version = :seen` and retry on zero rows. That works well for rarely contested data such as a seller editing a listing. On a popular item, 100 concurrent buyers read the same version, one wins and 99 retry, which multiplies load exactly when you have none to spare.

The single conditional update holds the row lock only from the statement to the commit and needs no retry loop. Keep that transaction short, put the hottest update last so its lock is held for the least time, and never call a remote service inside it.

A serializable isolation level also prevents oversell, but hot rows turn into serialization failures that you must retry, with the same storm as optimistic locking.
:::

:::depth Senior | Carts and orders with many sellers | One checkout becomes several shipments that succeed or fail separately.
Create a parent order for the buyer and a sub-order per seller, each with its own stock, shipment and state. The buyer can receive one item while another is cancelled. The parent's status is derived from its children, never set separately, or the two will disagree.

Authorize the total once. Capture per shipment if the provider allows several partial captures. Otherwise capture once at first shipment and refund what fails later. Rounding and order-level discounts need a rule: split a discount across lines at checkout and store each line's share, so a partial refund is exact and repeatable.

Seller payouts are ledger entries settled later, after the return window in many cases. Do not claim one atomic payment to all sellers, because no such thing exists across banks. A failed payout stays as an owed balance and is retried.

If sellers' stock sits in different database shards, a checkout cannot reserve them in one transaction. Reserve shard by shard and release the earlier ones if a later one fails.
:::

:::depth Staff | One product hotter than one row | Splitting stock into buckets multiplies write capacity and complicates the last few units.
Divide 10,000 units into 20 rows of 500 and send each buyer to one at random. Updates now spread over 20 rows, so row contention allows up to 20 times more, until the database's commit rate becomes the limit.

The catch comes near sell-out. A buyer may hit an empty bucket while others still hold stock, so try another bucket or two, then give up, or merge remaining units into one row once the total is low. A quantity larger than one bucket holds needs several updates in one transaction, taken in bucket order to avoid deadlock.

Showing "units left" now means summing rows, so cache that number and accept that it lags.

Reach for this only after admission control. A 1,000-unit sale behind a gate never needs it. It earns its complexity when you have hundreds of thousands of units of one item selling at once. Often it is simpler to queue buyers than to make the database faster, and buyers accept a short wait more readily than an error.
:::

:::depth Staff | Selling from two regions | Reads can live anywhere, but each unit of stock needs one owner.
Replicate catalog and search to every region, so browsing is local. For stock there are two honest choices.

Give each product a home region. Checkout from elsewhere makes a cross-region call of 100 to 200 ms, which is small beside the payment step. Or allocate separate stock to each region's warehouses, which keeps checkout local and can show "sold out" in one region while another has units. That matches physical reality when the parcel ships from a local warehouse anyway.

Two regions writing the same counter independently will oversell, and merging the counters afterwards cannot unsell the unit.

On failover, fence the old writer before the new one accepts orders. With asynchronous replication, the newest reservations may be missing, so compare recent payment provider activity against orders and cancel or honour the gaps. State the recovery point you are promising. If losing any order is unacceptable, you need synchronous replication and a commit that costs a round trip between regions.
:::

:::depth Senior | Capture at shipment | Holding money is free to undo, but the hold does not last forever.
Authorization reserves funds on the card. Capture takes them. Capturing at shipment means a cancellation before then is a void with no refund fees, and in many places it is what card network rules expect for physical goods.

The problem is expiry. An authorization is typically valid for about a week, though it varies by card network and merchant type. A backordered item shipping in three weeks will find it dead.

So store the expiry with the payment. A scheduled job looks for authorized orders that are close to it and not yet shipped, and re-authorizes using a new key tied to the order and the attempt number. If that is declined, tell the buyer and hold the shipment. Ship only against a valid authorization.

Capture itself can time out. Query before retrying, reuse the same capture key and never treat the lack of a reply as failure, or you will ship goods you were not paid for or charge twice.
:::
