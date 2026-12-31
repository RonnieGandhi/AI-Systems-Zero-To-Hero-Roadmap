One order involves a customer, a kitchen, a courier and a payment provider over most of an hour, and any of them can go quiet halfway. The second puzzle is timing: send the courier too late and food goes cold, too early and they stand waiting.

> **The answer in 30 seconds.** Run each order as a durable state machine in PostgreSQL, coordinated by one order service. Authorize the card at checkout and capture after delivery. Give each map zone to one dispatch worker that starts looking for a courier before the food is ready. Keep courier GPS out of the order database.

## Functional requirements

1. Customers search restaurants and menus, then place an order.
2. Restaurants accept the order and mark the food ready.
3. The system assigns a courier, who picks up and delivers.
4. All three see a live status, and the customer sees the courier move.
5. The card is charged once, and refunded when things go wrong.

**Out of scope:** the maps and routing engine, fraud models and restaurant payouts in detail.

**Ask before designing:** can a courier carry more than one order, do restaurants confirm each order, and how fast must a courier be found?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Scale | 30 million orders a day, 1,500 a second at dinner, 500,000 couriers | Shard by city |
| Latency | Search under 200 ms, placing an order under 1 s, at p99 | A search index and cache off the order path |
| Dispatch | A courier offer within 30 s of the food being ready, at p99 | Start matching before READY |
| Correctness | No duplicate charge, no courier with more than two orders | Idempotency keys and a database guard |
| Freshness | Courier position on the map within 8 s | Push updates, no polling the database |
| Availability | 99.99% | No single service that all cities wait on |

## Capacity estimates

| Estimate | Working | So what |
|---|---|---|
| Order writes | 1,500 a second × 8 state changes = 12,000 transactions a second | Shardable by city, not exotic |
| Courier GPS | 500,000 couriers ÷ 4 s = 125,000 writes a second | Memory and a log, not the order database |
| Menu searches | 50,000 a second at peak | A search index and cache, kept away from orders |

Say this aloud: **location is ten times the order traffic and worthless a few seconds later**, so it never touches the orders table.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Order | Items, price snapshot, state, version, next deadline | Order id, also indexed by customer and restaurant |
| Menu item | Price and availability, the source checkout trusts | Restaurant id |
| Courier | Active order count, at most two | Courier id, in the same city shard as orders |
| Offer | One proposal of one order to one courier, with expiry | Offer id |
| Courier position | Latest point and load, in Redis, disposable | A geo set per city |
| Outbox event | What changed, saved with the order | `(order_id, version)` |

PostgreSQL is the truth for orders and courier capacity. The search index and Redis are copies.

```
orders   (id PK, customer_id, restaurant_id, courier_id, state, version,
          idempotency_key, total, payment_ref, deadline_at)
         UNIQUE (customer_id, idempotency_key)
         INDEX  (restaurant_id, state)
         INDEX  (deadline_at) WHERE deadline_at IS NOT NULL
order_items (order_id, item_id, quantity, unit_price)
couriers (id PK, active_orders CHECK (active_orders BETWEEN 0 AND 2))
offers   (id PK, order_id, courier_id, status, expires_at)
         UNIQUE (order_id) WHERE status = 'OPEN'
outbox   (order_id, version, payload, published_at)
         PRIMARY KEY (order_id, version)
```

`unit_price` is copied onto the order line, so a menu change tonight does not rewrite this afternoon's bill. The partial index on `deadline_at` is how timeouts are found without scanning every order.

## API design

```
GET  /v1/restaurants?lat&lng&q
POST /v1/orders         Idempotency-Key, cartId, quoteId
GET  /v1/orders/{id}
POST /v1/orders/{id}/transitions   to, version
POST /v1/offers/{id}/accept        courier takes a job
POST /v1/offers/{id}/decline
```

Every transition carries the version the caller last saw. A stale version is rejected, so a late tap from a restaurant tablet cannot revive a cancelled order. A repeated `POST /v1/orders` with the same key returns the first order. A repeated accept by the same courier returns success, and an accept after expiry returns 409.

## High-level design

### Who drives the order forward?

| | Orchestration | Choreography |
|---|---|---|
| How it works | One service calls each step and records progress | Services react to each other's events |
| "Where is this order stuck?" | One row tells you | Reconstructed from several services |
| Adding a timeout | In one place | Someone has to own the clock |
| Choose it for | Long flows with money and deadlines | Side effects nobody waits for, such as analytics |

**My advice:** orchestrate the order. It has deadlines, refunds and support agents asking what happened. Publish events from it for the things that can lag.

> Both styles, and why not two-phase commit: [Distributed Transactions](/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga).

### Draw this

```board
group green Order path: orders pay orderdb queue
group blue Courier side: tracking dispatch geo location courier

search [0,0] white: Menu search | cache and search index
customer [1,0] white: Customer app | one key per order
orders [2,0] green: Order service | runs the saga | a timeout on every step
pay [3,0] white: Payment provider | authorize, later capture
orderdb [2,1] yellow: Order DB | state, version, outbox | courier capacity
queue [3,1] purple: Event queue | keyed by zone
tracking [1,2] blue: Tracking service | active orders only
dispatch [3,2] blue: Dispatch worker | one per zone | offers before READY
courier [1,3] white: Courier app | position every 4 s
location [2,3] blue: Location service | 125K pings a second
geo [3,3] yellow: Courier cache | Redis geo set + load

customer -> search: find
customer -> orders: order
orders -> pay: auth
orders -> orderdb: commit
orderdb ..> queue
queue ..> dispatch: by zone
dispatch -> orderdb: assign if under 2
dispatch -> geo: nearby
courier -> location: GPS
location -> geo
location ..> tracking
tracking ..> customer: live position
```

Build it in this order:

1. The order row and its states.
2. Payment, authorize before the kitchen starts.
3. The outbox, the zone queue and dispatch.
4. Courier positions and tracking.
5. Menu search off to the side. Mention it and move on unless asked.

### One order, end to end

1. The customer confirms the cart. The order service rechecks prices and availability against the menu database.
2. It saves the order as `PLACED`, with its lines and an outbox event, in one transaction.
3. It authorizes the card using a key derived from the order id, and only then shows the order to the restaurant.
4. The restaurant accepts and gives a prep estimate. The order becomes `ACCEPTED`.
5. Dispatch for that zone waits until the estimate says it is time, then offers the job to a courier.
6. The courier accepts. One transaction assigns them and raises their active count.
7. The restaurant marks `READY`, the courier marks `PICKED UP` and then `DELIVERED`. The customer watches the courier move.
8. Delivery triggers the capture, and the restaurant, courier and platform shares are written to a ledger.

## Deep dives

### What happens when a step fails?

**The obvious approach** is one request that does everything in sequence. If the process dies after the card is authorized, nobody remembers there was an order.

```diagram
┌────────┐   ┌──────────┐   ┌───────┐   ┌───────────┐   ┌───────────┐
│ PLACED │──▶│ ACCEPTED │──▶│ READY │──▶│ PICKED UP │──▶│ DELIVERED │
└───┬────┘   └──────────┘   └───────┘   └───────────┘   └───────────┘
    │ no answer for 8 minutes
    ▼
┌───────────┐
│ CANCELLED │
└───────────┘
```

**Instead**, every step is recorded before the next one starts, and each has an undo.

| Step | If it goes wrong later |
|---|---|
| Recheck menu and price, save order and outbox event | Mark cancelled |
| Authorize the card | Void the authorization |
| Restaurant accepts and cooks | Cancel fee or pay the restaurant, by policy |
| Courier picks up and delivers | Remake or refund, after a check |
| Capture the payment | Retry, then a recovery queue. Never a second charge |

If the authorization call times out, you do not know whether it happened. Ask the provider, or repeat the call with the same idempotency key, before you decide anything.

**Timeouts must survive a restart**, so a timer in memory is not enough. Each state sets `deadline_at`, and a worker claims due rows:

```
SELECT id, state, version FROM orders
 WHERE deadline_at < now()
 ORDER BY deadline_at
 LIMIT 100 FOR UPDATE SKIP LOCKED;
```

`SKIP LOCKED` lets several workers share the queue without blocking each other. The action is conditional on the version, so a restaurant accepting at the same instant wins or loses cleanly. A workflow engine such as Temporal gives you this ready made.

The quiet restaurant shows it: text it at 2 minutes, phone at 5, cancel and release the money at 8. That rule is for an order **nobody has acknowledged**. Once the kitchen has confirmed and is cooking, silence means call support, not auto-cancel.

> Timers that survive restarts are the subject of [Long-Running Tasks](/system-design/playbooks/durable-work-and-scheduling).

### When should you send the courier?

**The obvious approach** is to dispatch when the food is marked ready. Finding a courier and their ride over then add ten minutes while the food cools on the counter.

**Instead**, offer the job when the **remaining prep time roughly equals the courier's travel time** to the restaurant.

```
courier_arrives = now + response_time + travel_to_restaurant
pickup          = max(food_ready, courier_arrives)
customer_eta    = pickup + travel_to_customer + buffer
dispatch_at     = predicted_ready - travel_to_restaurant - response_time
```

Worked example: an order at 19:00 with a 20-minute prep estimate is ready at 19:20. A courier is typically 8 minutes away and takes about 1 minute to accept, so offer at 19:11. Prep and courier travel run **in parallel**, so adding them together overstates the ETA.

The weak input is prep time. Learn it per restaurant from past orders, adjust for how many orders the kitchen has open now, and fall back to the historical average. If the restaurant taps ready early, dispatch at once.

**What fails next:** the estimate is wrong and one side waits. Record both waits per order and feed them back. Couriers idle at a slow kitchen cost you money and goodwill, so for restaurants with erratic estimates, dispatch a little later.

### Which courier gets the job?

Ask Redis for couriers within a few kilometres, then drop anyone with a position older than about 30 seconds or two active orders. Ask the routing engine for travel time from all of them to the restaurant in one many-to-one call.

Score on more than distance:

```
cost = travel_to_restaurant
     + wait_at_restaurant
     + delay added to the order already carried
     - fairness credit for time spent idle
```

Offer to the cheapest, with about 30 seconds to accept. On decline or silence, close the old offer as declined or expired, since only one per order may be `OPEN`, then offer the next. Widen the search radius after a few misses.

**Batching** solves several orders together. Offering one by one can give the first order the only courier who suited the second. Collecting a short window of orders and solving the assignment fixes that, and can put two bags from one restaurant on one trip. A 30-second window sits badly with a promise to offer within 30 seconds of ready. Either dispatch ahead, so most orders are assigned before then, or use a shorter window.

**What fails next:** routing is slow. Fall back to straight-line distance times a factor for the city and keep assigning.

> Cell-based lookup: [Geospatial Indexing](/system-design/core-concepts/41-geospatial-indexing-geohash-quadtree-and-s2).

### How do you keep one courier from being double-booked?

Key dispatch events by zone, so one worker makes all offers in that zone and there is normally nothing to lock. That reduces races but does not end them. Neighbouring zones may both see a courier near the border, and after a queue rebalance an old worker may still be running. So the database has the final word, at the moment of acceptance:

```
UPDATE offers   SET status = 'ACCEPTED'
 WHERE id = :offer AND courier_id = :courier
   AND status = 'OPEN' AND expires_at > now();

UPDATE orders   SET courier_id = :courier, version = version + 1
 WHERE id = :order AND courier_id IS NULL AND state <> 'CANCELLED';

UPDATE couriers SET active_orders = active_orders + 1
 WHERE id = :courier AND active_orders < 2;
```

All three run in one transaction, together with the outbox row, and each update must change exactly one row, otherwise roll back. If a retry finds that this courier's offer is already `ACCEPTED`, return success. The first stops a late accept, the second stops two couriers on one order, the third stops a third bag. The count comes down in the same transaction that marks an order delivered or cancelled, conditionally, so a repeated delivery tap does not decrement twice.

**What fails next:** the worker dies with offers outstanding. Offers live in the database with expiry times, so the replacement reads open offers and unassigned orders and carries on. Nothing is rebuilt from memory.

> [Dealing with Contention](/system-design/playbooks/safe-commands-and-exclusive-state).

### How does the customer watch the courier move?

**The obvious approach** writes each ping to the order row and has the app poll it. That is 125,000 writes a second on your most important database, plus millions of reads of values that are seconds old.

**Instead**, the courier app sends a position to the location service, which updates the Redis geo set used by dispatch and appends to a log. A tracking consumer keeps only couriers on active orders, snaps the point to a road, pushes it over the customer's open connection and writes a trail for disputes.

A 4-second ping leaves about 4 seconds for the pipeline inside the 8-second target. Save battery by pinging less often when the courier is stationary or has no job.

**What fails next:** phones lose signal. Queue the courier's status updates on the device with ids, and accept them late and once. Show the customer "last seen 40 seconds ago" rather than a confident dot. When the customer reconnects, send the latest position and order state first, then resume the stream.

> Push channels and reconnects: [Real-Time Updates](/system-design/playbooks/live-state-delivery).

### What breaks, and what happens next?

| Failure | What users see | How you recover |
|---|---|---|
| Order service instance dies | A retried request | The key returns the same order, deadlines are in the database |
| City database primary dies | Orders in that city pause | Promote the synchronous standby, fence the old one |
| Payment provider slow | Checkout shows "confirming" | Keep the order pending, query with the same key |
| Queue unavailable | Dispatch is delayed | The outbox holds events, sweep for unassigned orders |
| Redis lost | Map freezes briefly | The next pings rebuild it |
| Menu search down | Cannot browse, live orders continue | Serve cached menus |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Orchestrated saga | One place to see and time out every order | A central service to scale and keep alive |
| Proactive dispatch | Less food waiting on the counter | Couriers idle when prep time is wrong |
| One worker per zone | No locking between offers | Busy zones need splitting, borders race |
| Positions only in memory and a log | Cheap, fast writes | A lost cache is rebuilt from the next pings |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "One transaction covers order, payment and courier" | A saga, because the payment provider is outside your database |
| "Charge the card when they order" | Authorize, then capture, so cancelling costs a void |
| "Dispatch when the food is ready" | Dispatch ahead, using predicted prep and travel time |
| "One worker per zone, so no conflicts" | Also check courier capacity in the database |
| "The menu cache has the price" | Checkout revalidates price and availability against the source |

**How deep to go:** with one to two years of experience, a clear order state machine with safe payment steps and a sensible dispatch loop is enough. Senior candidates should bring up prep-time error, zone borders and unknown payment outcomes.

## 60-second recall

- **Order:** orchestrated saga, state and outbox committed together.
- **Money:** authorize at checkout, capture on delivery, both idempotent.
- **Timers:** a deadline column and a worker, never a timer in memory.
- **Dispatch:** one worker per zone, offer before the food is ready.
- **Guard:** offer, order and courier updated conditionally in one transaction.
- **Tracking:** 125K pings a second to memory and a log.
- **Line to remember:** every step needs a timeout and an undo.

:::depth Senior | Matching a batch of orders to couriers | Optimal assignment is affordable for a small zone and too slow for a large one.
Build a cost for each courier and order pair from travel time to the restaurant, waiting time there, delivery time and current load. The Hungarian algorithm then finds the one-to-one assignment with the lowest total.

A small example shows why it matters. Courier A is 2 minutes from restaurant X and 3 from restaurant Y. Courier B is 4 minutes from X and 12 from Y. Serving X first greedily takes A and leaves B for Y, 14 minutes in total. Swapping gives 4 plus 3, which is 7.

The algorithm grows with the cube of the size. That is fine for dozens or a few hundred and painful for thousands, since ten times the orders is a thousand times the work. In a large zone, start with a greedy assignment and then try swaps that lower the total, stopping at a time limit.

Carrying two orders breaks the one-to-one model. Treat a sensible pair, the same restaurant and nearby drop-offs, as a single job before matching, and reject pairs that would delay the first customer by more than a few minutes.
:::

:::depth Senior | The courier disappears with the food | A lost courier after pickup is a support case, not a simple reassignment.
Before pickup, release the job and offer it to someone else. In one transaction, clear `courier_id`, lower that courier's count and emit an event. The condition on state stops you releasing a job that was just marked picked up.

After pickup, the food is wherever that courier is, so reassigning it is meaningless. Silence is often just a lift or a basement, so wait a few minutes, try calling, and tell the customer what you know.

Then decide: remake and send a new courier, or refund. Both cost money, so the decision should be a recorded action by support or a clear rule, never a silent timeout. Keep the original order's state history intact and create the replacement as a new order linked to it, with no second charge to the customer.

The original courier may reappear and tap delivered. Their transition carries an old version and the order has moved on, so it is rejected and flagged for review. Pay and penalties are settled from the trail.
:::

:::depth Staff | Dinner rush in one zone | Splitting a busy zone trades worker load for more border cases.
One dense zone can swamp its single worker. Split it into smaller cells, each with its own queue partition, and let workers read courier candidates from neighbouring cells. The database capacity check absorbs the extra races, at the cost of some wasted offers, so watch the accept failure rate as you split.

Changing the split while live needs care. Two workers must not both believe they own a cell. Give the zone map a version, stop or drain the old owner, then start the new ones, and reject offers carrying an older version. Since offers and assignments live in the database, the new workers see everything outstanding.

When supply simply runs out, no algorithm helps. Orders queue, and every extra order makes all ETAs worse. Lengthen quoted times honestly, raise courier pay in that area, shrink the delivery radius of busy restaurants or stop accepting orders there for a while. Say this in the interview, because it shows you know where engineering stops.
:::

:::depth Staff | Splitting the money three ways | Settlement is a ledger you reconcile, not an atomic transfer.
One captured payment becomes money owed to the restaurant, pay owed to the courier and your fee. For a 30.00 order with a 3.00 delivery fee, the entries might credit the restaurant 21.60, the courier 5.00 and the platform 6.40, against a 33.00 receivable from the payment provider. The entries must balance.

Record them when the order completes, keyed by order id, so a redelivered event cannot post twice. Then pay out in daily or weekly batches.

Banks give you no transaction spanning all parties. A failed payout stays as an owed balance and is retried. A refund after payout becomes new reversing entries, netted against the next payout. Nothing is edited in place, so a dispute can always be explained line by line.

Reconcile every day: captured totals from the provider against the ledger, and payouts sent against bank statements. Differences go to a queue a person works through.
:::

:::depth Senior | A menu that is wrong for thirty seconds | Browsing may be stale, checkout may not.
Menus are read far more than they change, so cache each restaurant's menu in Redis for about 60 seconds and feed the search index from a change stream. A dish can therefore show as available just after the kitchen ran out.

Checkout closes the gap by reading price and availability from the menu database, not the cache. If something changed, reject the order with the new values and let the customer confirm. Charging a different price from the one shown is worse than an extra tap.

The "sold out" tap on the restaurant tablet should also invalidate that menu's cache key and publish to the index, so the window is seconds rather than a full minute.

A restaurant that stops responding is the other case. Heartbeat the tablet, and if it has been silent for a few minutes, mark the restaurant as not accepting orders. That prevents a queue of orders that will all be cancelled at minute 8, each with a payment authorization to void.
:::
