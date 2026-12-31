Selling something you do not have means an apology email and a refund. Keeping stock correct is easy at one checkout at a time, and hard when thousands of buyers, a warehouse scanner and three marketplaces all change the same number.

> **The answer in 30 seconds.** Keep `on_hand` and `reserved` per SKU and warehouse in a relational database, and derive what is sellable. Reserve with a single conditional update, give every hold an expiry, and move each hold to confirmed or released exactly once. Serve browsing from a cache and checkout from the database.

## Functional requirements

1. Show sellable stock for a SKU, per warehouse and in total.
2. Reserve stock at checkout, then confirm, release or expire the hold.
3. Apply receipts, returns, adjustments and count corrections from warehouses, with history.
4. Publish availability to sales channels and alert on low stock.

**Out of scope:** picking and packing, purchase orders to suppliers, and the shopping cart.

**Ask before designing:** is any oversell acceptable, how long may a checkout hold stock, and are there planned flash sales on a single SKU?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Correctness | Holds never exceed stock on hand | The check and the change in one atomic write |
| Durability | No acknowledged stock change is lost | A database with synchronous replication as the truth |
| Latency | Stock check under 10 ms, reservation under 50 ms | A read cache, and short transactions |
| Scale | 200,000 checks and 10,000 reservations per second | Sharding by SKU |
| Retries | A repeated request changes stock once | Idempotency keys and guarded status changes |
| Availability | 99.99% for reserve and confirm | Channel sync and analytics stay off the checkout path |

## Capacity estimates

Take 100 million SKUs, 1,000 warehouses, 500 million stock rows of 200 bytes, and peaks of 10,000 reserves and 5,000 confirms per second.

| Estimate | Working | So what |
|---|---|---|
| Storage | 500M × 200 bytes = 100 GB | Size is not the problem |
| Write rate | 10K reserves + 5K confirms = 15K transactions per second | A handful of shards, such as eight, at about 2K each |
| One hot row | A 2 ms lock hold allows about 500 updates per second | A flash sale on one SKU needs a different path |
| Reads | 200K checks per second, 5% missing the cache = 10K database reads | The cache is required, and losing it is an incident |
| History | Average 3K changes per second × 86,400 × 200 bytes = about 52 GB a day | The history outgrows the stock table in two days. Partition it by month |

The sentence to say: **the problem is contention on a few rows, not volume across all of them.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Stock row | `on_hand`, `reserved`, reorder point, version | `(sku_id, warehouse_id)`, the primary key |
| Reservation | Order, status, expiry, request hash | Reservation id, and expiry for unfinished holds |
| Reservation line | SKU, warehouse, quantity | Reservation id |
| Stock movement | Signed change, reason, source event | Append-only, unique on source and event |
| Channel listing | Published quantity and safety buffer | `(sku_id, channel)` |

Three words must be exact. **On hand** is stock you own and have not promised to a paid order. **Reserved** is the part held by open checkouts. **Sellable** is `on_hand - reserved`, and you never store it separately.

```sql
stock (sku_id, warehouse_id, on_hand, reserved, reorder_point, version)
  PRIMARY KEY (sku_id, warehouse_id)
  CHECK (reserved >= 0 AND reserved <= on_hand)

reservations (id, order_id, request_hash, status, expires_at)
  PRIMARY KEY (id)
  INDEX (expires_at) WHERE status = 'active'

reservation_lines (reservation_id, sku_id, warehouse_id, qty)

movements (source, event_id, sku_id, warehouse_id,
           d_on_hand, d_reserved, occurred_at)
  UNIQUE (source, event_id, sku_id, warehouse_id)

outbox (id, sku_id, warehouse_id, sellable, version, published_at)
```

All of these live on the shard chosen by `sku_id`, so one reserve touches one shard and the total across warehouses is one query.

## API design

```
GET    /v1/stock/{sku}                 -> { sellable, by_warehouse, as_of }
POST   /v1/reservations                Idempotency-Key
       { order_id, lines: [ {sku, warehouse, qty} ], ttl_seconds: 600 }
       -> 201 { id, expires_at } | 409 insufficient stock
POST   /v1/reservations/{id}/pin       payment is starting, do not expire
POST   /v1/reservations/{id}/confirm
DELETE /v1/reservations/{id}
POST   /v1/warehouses/{id}/movements   { event_id, lines: [ {sku, delta, reason} ] }
```

The retry rules matter more than the paths. The reservation id is derived from the idempotency key, so a retry collides with the first attempt. The same key with a different body is a 422. Confirming a confirmed reservation returns success without touching stock. A movement with a repeated `event_id` does nothing.

## High-level design

### Where is the truth about a hold?

| | Database conditional update | Redis counter first |
|---|---|---|
| Throughput on one SKU | Hundreds per second | Tens of thousands per second |
| After a failover | Committed holds survive | Recent decrements can be lost |
| Audit and expiry | Same transaction | A second system to reconcile |
| Choose it for | Normal commerce | A planned flash sale |

**My advice:** make the database the authority for everything, and treat a flash sale as a separate path with its own fixed allocation. Putting Redis in front of every SKU buys speed that almost no SKU needs, and leaves you two numbers that disagree.

### Draw this

```board
group green Checkout path: checkout reserve db
group blue Browse path: browse query cache

checkout [0,0] white: Checkout | idempotency key
reserve [1,0] blue: Reservation service | reserve, confirm, release
db [2,0] green: Stock database | stock, holds, movements | sharded by SKU
sweeper [3,0] red: Expiry sweeper | releases stale holds

browse [0,1] white: Product pages
query [1,1] blue: Stock query | cache aside
cache [1,2] yellow: Stock cache | short lifetime
feeds [3,1] white: Warehouses and POS | deltas with event ids

outbox [2,1] purple: Stock events | from an outbox
channels [2,2] blue: Channel sync | alerts, analytics

checkout -> reserve
reserve -> db
sweeper !> db
browse -> query
query -> cache
feeds -> db: movements
db ..> outbox
outbox ..> channels
```

Build it up in this order:

1. **One warehouse:** a stock table and a conditional update.
2. **Payment takes minutes:** holds with an expiry and a sweeper.
3. **Too many readers:** cache in front, never used to approve a sale.
4. **Others care:** an outbox of stock events for channels and alerts.

### One order, end to end

1. The product page reads cached sellable stock. It may be a few seconds old.
2. At checkout, the service picks a warehouse for each line and reserves. One transaction writes the hold, raises `reserved`, records the movement and adds an outbox row.
3. Just before charging, the order service pins the hold so the sweeper leaves it alone.
4. Payment succeeds. Confirm lowers both `on_hand` and `reserved` and marks the hold confirmed. A clear decline releases it instead.
5. A relay publishes the outbox row. The cache key is deleted and marketplaces get the new quantity.
6. The warehouse picks and ships. That changes the shelf, not the numbers, because `on_hand` already excluded those units.

## Deep dives

### How do you stop two buyers taking the last unit?

**The obvious approach** is to `SELECT` the quantity, decide in application code, then `UPDATE`. Two requests both read 1 and both buy it. It passes every test you run one request at a time.

**Instead**, put the check inside the write:

```sql
BEGIN;
INSERT INTO reservations (id, order_id, request_hash, status, expires_at)
VALUES (:id, :order, :hash, 'active', now() + interval '10 minutes')
ON CONFLICT (id) DO NOTHING;        -- no row: a retry, return what is stored

INSERT INTO reservation_lines VALUES (:id, :sku, :wh, :qty);

UPDATE stock
SET    reserved = reserved + :qty, version = version + 1
WHERE  sku_id = :sku AND warehouse_id = :wh
  AND  on_hand - reserved >= :qty;  -- no row: ROLLBACK and return 409

-- movement and outbox rows
COMMIT;
```

In PostgreSQL at the default isolation level, a second writer waits for the row lock and then evaluates the `WHERE` again against the committed values. That re-check is why no explicit lock or higher isolation level is needed. The `CHECK` constraint is a last guard against a code path that forgets the condition.

**What fails next** is throughput and deadlocks. The row stays locked from the `UPDATE` until the commit reaches the replica, so do the stock update as late as you can and never call another service inside the transaction. Two multi-line orders that lock SKU A then B, and B then A, will deadlock. Update rows in sorted `(sku_id, warehouse_id)` order and retry the loser.

> See [Isolation and MVCC](/system-design/core-concepts/42-transaction-isolation-and-mvcc) and [Dealing with Contention](/system-design/playbooks/safe-commands-and-exclusive-state).

**What if the reply is lost?** The client retries with the same key. The first insert conflicts, so the service reads the stored reservation and returns it, and `reserved` does not move again. A timeout tells the caller nothing about whether the hold exists, so it must retry or read, never assume failure.

### What happens when the buyer never pays?

**The obvious approach** is to keep the hold in Redis with a TTL. The key vanishes on time, and nothing gives the stock back. Keyspace notifications do not rescue it, because a subscriber that is restarting never hears them.

**Instead**, a hold is a database row with a small state machine:

```board
title: Hold states
act [0,0] blue: ACTIVE | has an expiry
pin [1,0] purple: PINNED | payment in flight
con [2,0] green: CONFIRMED | on_hand and reserved drop
exp [0,1] red: EXPIRED | reserved drops
rel [1,1] red: RELEASED | reserved drops

act -> pin: pin
pin -> con: paid
act !> exp: time out
pin !> rel: declined
act !> rel: cancel
```

Every arrow is `UPDATE reservations SET status = :next WHERE id = :id AND status = :expected`, with the stock change in the same transaction. Whoever changes the row first wins, so the sweeper and a payment cannot both act on it.

The sweeper claims due holds with `SELECT ... FOR UPDATE SKIP LOCKED LIMIT 100`, so several copies run without blocking each other.

If the pin changes no row, the hold has already gone, so reserve again before charging anything.

**Why the pin exists:** a slow bank can take longer than the hold. Without it you charge the card and then find the stock was released. A pinned hold is never expired by the clock. A recovery job takes pins older than a few minutes and asks the payment service what happened. Only a definite decline releases them. A timeout means unknown, so ask again.

**What fails next:** the sweeper itself. If it stops, stock slowly looks sold out with no sales. Alert on the age of the oldest overdue hold, not on whether the process is running.

### How do warehouse feeds avoid corrupting stock?

**The obvious approach** lets the warehouse send totals: "stock is 200". Delivered an hour late, that erases every sale since it was produced. Delivered out of order, the older total wins.

**Instead**, ask for changes. "Received 50" is safe whenever it arrives, as long as it applies once:

```sql
INSERT INTO movements (source, event_id, sku_id, warehouse_id, d_on_hand, occurred_at)
VALUES (:wh, :event, :sku, :wh, 50, :at)
ON CONFLICT DO NOTHING;
-- only if a row was inserted:
UPDATE stock SET on_hand = on_hand + 50, version = version + 1 WHERE ...;
```

Physical counts are totals by nature. Record when the shelf was counted, then work out what the system expected at that moment: current `on_hand` minus the sum of `d_on_hand` changes that happened after the count. Post the difference as an adjustment movement.

One trap hides here. A confirmed order has left `on_hand` but may still be on the shelf waiting for a picker. Subtract confirmed, unpicked units from the count before you compare, or every busy day creates phantom stock.

**What fails next:** a count or a damage report can push `on_hand` below `reserved`. The constraint rejects it, correctly, because some buyer holds a unit that does not exist. Cancel the newest holds explicitly, tell those buyers, then apply the adjustment. Send the rejected event to a review queue so it is not silently dropped.

### How do marketplaces stay in step?

**The obvious approach** is to commit and then call each marketplace. A crash between the two loses the update for good, and one slow marketplace slows your checkout.

**Instead**, write the event to an [outbox](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox) in the same transaction and publish it afterwards. Key the stream by `sku_id`. Each event carries the **new sellable value and the row version**, not a delta. The consumer keeps the latest version per `(sku, warehouse)`, drops anything older, and sums the warehouses it sells from. A replayed event then changes nothing.

Marketplaces rate limit their APIs, so do not forward every event. Keep only the latest quantity per listing and flush it every few seconds. A hundred sales of one item become one call.

A marketplace cannot join your transaction, so there is always a window where it shows stock you sold. Publish `max(0, sellable - buffer)`, with a bigger buffer for fast sellers. An external order then goes through the same reserve call, and if that returns 409 you cancel it with the marketplace. Say this plainly: zero oversell is a promise about your own reservations, not about their listings.

**What fails next:** the sync drifts, because an update was rejected or a listing was edited on the marketplace side. Periodically read back the published quantity and compare it with what you meant to send. Fix differences by sending the current value again.

### Which warehouse ships a multi-item order?

**The obvious approach** takes the nearest warehouse for each line. A three-line order can then become three parcels, and shipping cost triples.

**Instead**, score plans. Say item A is only in New York, B only in Los Angeles and C in both. The plan is A and C from New York and B from Los Angeles. Prefer one warehouse that has every line. Otherwise pick greedily: the warehouse covering the most remaining lines, breaking ties by shipping cost and promised date. Finding the true minimum is a set cover problem, and greedy is good enough for carts of a few lines.

The plan is only a guess until the reservation succeeds, because it was made from cached counts. If a conditional update fails, replan without that warehouse.

**What fails next:** lines on different shards cannot share a transaction. Reserve each shard's part under the same reservation id, and release the earlier parts if a later one fails. Record on the order which shards hold lines, so confirm and release reach all of them. A crash in between is safe because unpinned holds expire. After payment, retry confirm until every part has answered. Pinned parts wait, so none can expire halfway.

> Why not two-phase commit here: [2PC versus Saga](/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Shard primary dies | Reserves for some SKUs fail for seconds | Promote the synchronous standby, fence the old primary, clients retry with the same key |
| Stock cache lost | Slow product pages | Coalesce misses per SKU and rate limit, or 200K reads a second land on the database |
| Service dies after payment | Order looks stuck | The hold is pinned. Recovery asks payment, then confirms |
| Sweeper stops | Items look sold out | Alert on overdue holds, run a second sweeper |
| Event broker down | Channels lag | The outbox keeps events. Raise channel buffers while behind |
| Warehouse link down | Its counts go stale | It queues movements with ids and replays them, safely |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Conditional update | Correct with a short lock | One hot SKU is capped by one row |
| Holds with expiry and pin | Payment can take minutes | Stock looks sold out while it is only held, and pins need a recovery job |
| Shard by SKU | Each stock check stays on one shard | Multi-item orders need compensation |
| Cached browse counts | Cheap reads | Pages can show stock that just went |
| Channel safety buffer | Fewer external oversells | Some units are never listed |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Check stock, then decrement" | One conditional update |
| "Redis DECR prevents overselling" | It is fast, but a failover can forget decrements |
| "A cron releases expired holds" | A status-guarded release, safe against a concurrent confirm |
| "Use a distributed lock per SKU" | The row lock already serializes writers |
| "The warehouse sends the latest count" | Apply deltas with event ids, and reconcile counts by time |

**How deep to go:** with one to two years of experience, get the two numbers, the conditional update and hold expiry right. Senior candidates are expected to raise hot SKUs, slow payments, multi-shard orders and channel lag.

## 60-second recall

- **Model:** on hand, reserved, sellable is the difference.
- **Reserve:** conditional update plus reservation row, one transaction, rows locked in sorted order.
- **Lifecycle:** active, pinned, then confirmed, released or expired, each once.
- **Feeds:** deltas with event ids, counts compared as of the count time.
- **Channels:** outbox, latest value with a version, safety buffer.
- **Reads:** cached and approximate. **Checkout:** database.
- **Line to remember:** put the check inside the write.

:::depth Senior | Splitting a hot row into buckets | More rows means more locks, and stranded stock at the end.
Store one SKU's stock as, say, 20 bucket rows. A reservation picks a bucket at random and runs the same conditional update there, so writers spread across 20 locks. At 500 updates per second per row, the ceiling moves from 500 to about 10,000, if the database can commit that fast.

The cost appears near sell-out. The chosen bucket is empty while others still have units, so you retry other buckets, and a request for 3 units may find 1 in each of three rows. Each retry is another round trip, so failures get slower exactly when traffic peaks.

Rebalance in the background by moving units between rows in one transaction, locking them in bucket order. Collapse back to one row when stock runs low. Keep `reserved` per bucket, and let the reservation line record which bucket it came from, or a release will credit the wrong row.

Use it for a SKU that is persistently busy. For a one-off event, admission control is simpler.
:::

:::depth Senior | The flash sale path, and what it cannot promise | Carve out an allocation so the fast counter can only give away what was set aside.
Before the sale, move 10,000 units into a sale allocation in the database. Normal checkout can no longer sell them. Load that number into Redis. One Lua script checks the per-user limit, decrements the counter and appends the hold to a Redis stream, with all three keys sharing a `{sku}` hash tag.

A consumer reads the stream and writes holds to the database in batches, raising `held` only while it stays within the allocation. Payment starts after that write, not after the Redis reply.

A failover can lose recent decrements and hand out units twice. The database rejects the excess, so those buyers get a late "sorry" instead of an order you cannot ship. A key expiring restores nothing, so expired holds are returned by a sweeper, once per hold id.

One SKU lives on one Redis shard. If demand exceeds what a shard handles, admit buyers through a queue or split the allocation across tags. More in [flash sale design](/system-design/problems/68-flash-sale-system).
:::

:::depth Senior | Why a relational database here | A key-value store can do the conditional write, but not the rest as comfortably.
DynamoDB can reserve safely with a conditional write. Its condition expressions do not do arithmetic, so you would store `sellable` as an attribute and require `sellable >= :qty`, updating it together with `reserved`. A transaction can cover the hold record and the stock item, up to 100 items.

It removes manual sharding, which is a real saving. What you give up: ad hoc queries across warehouses for operations staff, a `CHECK` that guards every code path, and cheap reconciliation joins between holds and counters. One item is also capped by its partition, at about 1,000 writes per second and half that inside a transaction, so a hot SKU still needs buckets.

I would choose it for a team already running on it with simple access patterns. I would choose PostgreSQL when finance and operations need to ask new questions of the same data. In both cases the design is the same: conditional write, hold record, guarded status change, outbox or change stream.

Check that rows changed where you expected, and that no movement is missing, by summing the movement history for a sample of SKUs and comparing it with the current row.
:::

:::depth Senior | Retries and the stored response | An idempotency key is only as good as what you save with it.
Derive the reservation id from the key and let the primary key reject the second attempt. The insert and the stock change commit together, so there is no state where one exists without the other.

Also store a hash of the request. The same key with a different quantity is a client bug, so reject it with 422 and do not return the old answer.

A failed attempt needs a decision. If a 409 rolls back the whole transaction, a later retry with that key can succeed once stock returns. That is usually fine for a buyer. If a client needs a stable answer, commit a `rejected` reservation row with no stock change.

Checking a cache first and writing later is not enough. Two concurrent retries both miss, and both reserve. A cache may answer repeats faster, but the constraint decides. See [idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).
:::

:::depth Staff | Reconciliation without erasing fresh holds | Repair differences, never overwrite live counters.
Three things can drift: `reserved` against the sum of unfinished holds, the cache against the database, and your numbers against the warehouse.

The first is checkable in one query per SKU, joining lines to holds that are active or pinned. Run it in a single snapshot, or a commit between two reads shows a false gap. It should never differ, so alert and investigate before repairing. When you do repair, apply a delta with its own movement row. Do not assign a number you computed a minute ago.

For the cache, delete the key and let the next read fill it. Writing a value you read earlier can put back an old number. A reader that loaded just before a commit can still cache the old value, which is why the key also has a short lifetime.

For warehouses, compare as of the count time and post an adjustment. Holds taken since then stay intact. Track the size of adjustments per warehouse, because a steady drift in one site points to a scanning process problem, not a software one.
:::
