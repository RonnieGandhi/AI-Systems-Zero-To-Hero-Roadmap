A million people want one of ten thousand items, and they all click in the same second. Almost every request must be turned away, so the design is mostly about refusing people cheaply and fairly while never selling unit 10,001.

> **The answer in 30 seconds.** Serve the page from a CDN, put buyers in a waiting room and admit them at a rate the backend can take. Decide who gets a unit with one atomic Redis script, then create the order and take payment asynchronously. Let the database enforce the final cap, so a Redis failure can disappoint a buyer but cannot oversell.

## Functional requirements

1. Schedule a sale with a fixed start time, stock and per-user limit.
2. Queue arriving buyers in order and admit them gradually.
3. Reserve a unit for 10 minutes and take payment inside that window.
4. Release unpaid units, and tell everyone still waiting when stock is gone.

**Out of scope:** the normal catalogue, cart and shipping.

**Ask before designing:** how big is the crowd compared with the stock, is strict arrival order required, and may a winner ever be apologised to?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| No oversell | Orders never exceed the allocation | An atomic counter, then a database cap |
| Burst | 1 million users, 500,000 purchase attempts per second if ungated | A waiting room and admission control |
| Latency | Reservation answers under 100 ms at p99 | No database or payment call before the answer |
| Fairness | First in line is admitted first, with per-user limits | Server-side positions and server time |
| Bots | Assume 30 to 50% of traffic is automated | Filtering before the queue |

## Capacity estimates

Take 10,000 units, 2 million page loads a second at the start, and a node that runs about 100,000 short Redis scripts a second. Benchmark that last number for your own script.

| Estimate | Working | So what |
|---|---|---|
| Page traffic | 2M per second of static content | The CDN takes all of it |
| Ungated attempts | 500K ÷ 100K = 5 nodes' worth on one stock counter | It cannot be served, so gate it |
| Admission | 10,000 per second into purchase | About 10% of one Redis primary |
| Queue joins | 1M spread over 5 early minutes = 3.3K per second | Fine. All in one second would not be |
| Queue updates | 1M users, one message every 5 s = 200K per second | A fleet of push gateways, say 20 at 50K connections each |
| Order writes | At most 10,000 winners | The database load is tiny |

The sentence to say: **you cannot scale your way to 500,000 writes on one counter, so you gate.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Sale item | Start time, allocation, committed, per-user limit | `(sale_id, sku_id)` in PostgreSQL |
| Queue entry | User and position | Sorted set per sale in Redis |
| Reservation | Token, user, SKU, quantity, expiry | Token, in Redis |
| Order | Token, user, status, expiry, amount | Unique on `reservation_token` in PostgreSQL |
| Idempotency result | What this request got | `(sale_id, key)` in Redis |

```
Redis, purchase slot {s42}                  Redis, queue slot {q42}
  stock:{s42}:sku          integer            seq:{q42}      next position
  bought:{s42}:user        units held         line:{q42}     sorted set of users
  hold:{s42}:token         hash, 24 h         upto:{q42}     admitted so far
  idem:{s42}:key           stored reply
  events:{s42}             stream

PostgreSQL
  sale_items (sale_id, sku_id, allocation, committed, starts_at,
              reconciled_at)
    CHECK (committed >= 0 AND committed <= allocation)
  orders (reservation_token UNIQUE, sale_id, user_id, qty, status, expires_at)
    INDEX (expires_at) WHERE status = 'reserved'
```

Redis decides quickly who wins. PostgreSQL holds what is true.

## API design

```
POST /v1/sales/{id}/queue            -> { position }, same answer on refresh
GET  /v1/sales/{id}/queue/events     (SSE) -> { admitted_up_to, token?, state? }
POST /v1/sales/{id}/reservations     Admission-Token, Idempotency-Key
     { sku, qty } -> 201 { reservation_token, expires_at }
                   | 409 sold out | 429 limit reached
GET  /v1/reservations/{token}        -> confirming | ready_to_pay | paid | released
POST /v1/reservations/{token}/payment
```

The admission token is signed, names one user and expires in 60 seconds, so the API can check it without a lookup. The server clock decides when the sale starts. The browser countdown is decoration.

## High-level design

### How do you hand out a small stock to a huge crowd?

| | Everyone hits the database | Redis counter, open door | Waiting room, then Redis counter |
|---|---|---|---|
| Load on the counter | One locked row | All 500K attempts | The admission rate you chose |
| Fairness | Whoever survives timeouts | Luck of the network | Queue order |
| Extra parts | None | Redis | Queue and push gateways |
| Choose it for | Small launches | Moderate spikes | Real flash sales |

**My advice:** waiting room first, atomic counter second. The counter protects the stock. The waiting room protects the counter.

### Draw this

```board
group blue Entry path: cdn queue api
group purple After the win: stream orders db pay sweeper

cdn [0,0] white: CDN and WAF | static sale page | bot filtering
queue [1,0] blue: Waiting room | Redis sorted set | admits at a set rate
api [2,0] white: Flash sale API | checks admission token
stock [3,0] green: Redis stock slot | Lua: limit, decrement, | hold, append to stream

stream [3,1] purple: Order stream | relayed from Redis
orders [2,1] blue: Order creator | unique token
db [2,2] yellow: PostgreSQL | orders + final stock cap
pay [1,1] white: Payment | 10 minute window
sweeper [1,2] red: Expiry sweeper | releases unpaid holds

cdn -> queue: join
queue -> api: token
api -> stock
stock ..> stream
stream ..> orders
orders -> db
pay -> db: mark paid
sweeper !> db
```

Build it up in this order:

1. **The counter:** an atomic decrement that cannot go below zero.
2. **The crowd:** CDN for the page, a queue with a controlled admission rate.
3. **The winners:** a stream to create orders, then payment.
4. **The losers of payment:** expiry and release.
5. **The failures:** database cap and reconciliation.

### One buyer, end to end

1. Five minutes early, the buyer loads the page from the CDN, passes a bot check and joins the queue at position 4,500.
2. The sale starts. The line moves 10,000 a second, so within a second their gateway hands them an admission token.
3. They press buy. One script checks their limit and the stock, takes a unit, records the hold and appends an event.
4. They see "you got one" at once. The order creator writes the order a moment later, and the pay button appears.
5. They pay within 10 minutes and a conditional update marks the order paid. Otherwise the sweeper releases the unit to someone still waiting.

## Deep dives

### How does the stock never go below zero?

**The obvious approach** reads the stock, checks it in the application, then calls `DECR`. Another request slips in between, and with thousands arriving each millisecond, one always does.

**Instead**, one script does every check and change, and Redis runs nothing else in between:

```lua
local prev = redis.call('GET', KEYS[1])            -- idempotency key
if prev then return prev end
local qty = tonumber(ARGV[1])
if not qty or qty < 1 or qty % 1 ~= 0 then return 'bad_request' end
local mine = tonumber(redis.call('GET', KEYS[2]) or '0')
if mine + qty > tonumber(ARGV[2]) then return 'limit' end
if tonumber(redis.call('GET', KEYS[3]) or '0') < qty then return 'sold_out' end
redis.call('DECRBY', KEYS[3], qty)
redis.call('INCRBY', KEYS[2], qty)
redis.call('HSET', KEYS[4], 'user', ARGV[3], 'qty', qty)
redis.call('EXPIRE', KEYS[4], 86400)
redis.call('XADD', KEYS[5], '*', 'token', ARGV[4], 'user', ARGV[3],
           'sku', ARGV[5], 'qty', qty, 'expires_at', ARGV[6])
redis.call('SET', KEYS[1], ARGV[4], 'EX', 86400)
return ARGV[4]
```

The quantity check matters: `DECRBY` with a negative number adds stock. All five keys carry the tag `{sale_id}`, so they share one cluster slot and one script can reach them. That also means **one primary is the ceiling**, which is why admission is capped.

Appending the event inside the script matters too. If the API saved the hold and crashed before publishing, the unit would be gone with no order and nothing to expire it.

> More on [Redis patterns](/system-design/core-concepts/13-redis-patterns-for-interview-systems) and [hot state with an authority](/system-design/playbooks/hot-state-with-an-authority).

The API also protects the script. It rejects a bad token by signature, limits calls per token, and after a sold-out reply answers from local memory for a second without asking Redis. Keep that memory short, because released units make stock positive again.

**What fails next:** a reply is lost after the script ran. The buyer retries with the same idempotency key and gets the same token back, with no second unit taken. A new key from the same buyer is still stopped by the per-user count.

### How do you queue a million people?

**The obvious approach** keeps each user's rank fresh by asking Redis for it every 5 seconds. That is 200,000 reads a second of rank lookups, more than the stock node's whole budget.

**Instead**, join with one script: if the user already has a score, return it, else take the next number and `ZADD` it. A refresh keeps the original place. An admitter raises `admitted_up_to` at the chosen rate. Each gateway reads that **one number** and pushes it to all its connections, and each client computes `mine - admitted_up_to`.

When a gateway sees a connected user's position fall under the line, it signs their token. The API then verifies a signature and never asks the queue.

Give the queue its own hash tag, so joins and admissions do not spend the stock primary's capacity.

**What fails next:** a gateway dies and 50,000 buyers reconnect. Their positions are in Redis, so they keep their places. Make clients wait a random few seconds before reconnecting. If the admitter dies, the line freezes, so run a standby that advances `upto` only while holding a lease with a fencing token.

> Why one-way push is enough here: [real-time delivery](/system-design/core-concepts/39-real-time-delivery-websocket-sse-and-polling).

Admission is a guess about demand. Admitting 10,000 does not mean 10,000 buy, because some have closed the tab. Drive the line from what is left: while units remain and error rate and stream lag are healthy, keep advancing. When stock is nearly gone, slow to a trickle so you do not invite thousands of people to a shelf with ten items.

### What happens after "you got one"?

**The obvious approach** writes the order and calls the payment provider inside the purchase request. A 300 ms provider call during the spike ties up every API connection.

**Instead**, answer first. The order creator consumes the event and writes both facts together:

```sql
BEGIN;
INSERT INTO orders (reservation_token, sale_id, user_id, qty, status, expires_at)
VALUES (...) ON CONFLICT (reservation_token) DO NOTHING;   -- no row: redelivery, stop
UPDATE sale_items SET committed = committed + :qty
WHERE sale_id = :sale AND sku_id = :sku AND committed + :qty <= allocation;
-- no row updated: ROLLBACK and record a rejection instead
COMMIT;
```

That is one hot row. At a few hundred single commits a second, 10,000 winners would take tens of seconds, so insert and count 100 events in one transaction, and redo a batch that would pass the cap one event at a time. Payment starts only after the order row exists, so nobody is charged for a unit that cannot be honoured.

The buyer sees "confirming" until the row exists, usually well under a second. Their page polls the reservation by token, and a redelivered event or a refreshed page reads the same row. If creation is rejected, the same status call tells them why.

The stream is the only copy of a win until that commit. Acknowledge an entry only after the database transaction succeeds, and let another consumer claim entries a dead one left pending. An event that keeps failing goes to a dead letter queue with an alert, because behind it is a buyer waiting for a pay button.

The order moves through conditional updates, so each transition happens once:

```diagram
 reserved ---- buyer submits ----> paying ---- success ----> paid
    |                                |
    +---- 10 minutes ----> expired   +---- definite decline ----> cancelled
```

A payment timeout means **unknown**. Keep the order in `paying`, ask the provider with the order's idempotency key, and release only on a definite failure.

### How is a unit released exactly once?

**The obvious approach** releases when the Redis hold key expires. Expiry notifications are not stored or redelivered, and the expired key no longer says whose it was.

**Instead**, a sweeper reads PostgreSQL for orders still `reserved` past `expires_at`. It flips each with `WHERE status = 'reserved'` and lowers `committed` in the same transaction. Payment does the same kind of flip, so only one of them wins.

Then a second script returns the stock and the user's quota, guarded by `SET released:{sale}:token NX` inside that script. Retrying it is safe. If the sweeper dies between the commit and the script, a repair pass reruns it for recently expired orders. Until then you undersell, which is the safe direction.

**Where the unit goes next** is the part people miss. Do not tell the queue "sold out" while holds are unpaid. Say "all units are held", keep positions, and admit a few more buyers as units return. Declare sold out only when every unit is paid.

Worked case: a hold expires at 12:10:00 and the pay request lands just as the sweeper runs. Both updates target a `reserved` row. If payment moves it to `paying` first, the sweeper matches nothing. If the sweeper wins, payment matches nothing and the buyer is told the hold ended, before any charge.

### What if Redis fails in the middle of a sale?

**The obvious approach** says Redis is atomic, so nothing oversells. Atomic is about one node at one moment. Replication is asynchronous, and a promoted replica may not have the latest decrements, so it can give the same unit twice.

**Instead**, narrow the window and then contain it:

- `WAIT 1 20` asks one replica to acknowledge before you answer, waiting up to 20 ms. It is not a durability guarantee.
- If no replica answers, do not confirm. Release the hold, overwrite the stored reply with a failure so a retry cannot read success, and append a cancel event, because the order event is already in the stream. The cancel writes a `cancelled` row for that token even if it is processed first. If a `reserved` row already exists, it cancels it and lowers `committed`.
- Load 9,900 of 10,000 units, so a little overflow still fits the allocation.
- The database cap is what holds. An order beyond the allocation is rejected, and that buyer gets an apology before paying.

After a failover, do not trust the counter. Pause admission, let the order creator drain the stream, set stock to the loaded amount minus live order quantities, and resume. Wins that existed only in the lost part of the stream have no order, so those buyers are told to try again. They were never asked to pay.

**What fails next:** the per-user counters are lost too. Enforce the limit again when creating the order, with a count of that user's live orders in the same transaction.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Stock primary fails | Buying pauses for seconds | Stop admission, drain the stream, reset stock from live orders, resume |
| Order creator lags | "Confirming" stays on screen | Scale consumers. Start the payment window when the order is written if lag is large |
| Provider slows | Payments spin | Circuit break new charges, keep `paying` orders, extend rather than release |
| Sweeper stops | Units look held for ever | Alert on the oldest overdue hold |
| Bot wave at the start | Humans queue behind bots | Tighten challenges at the edge, cancel linked accounts before shipping |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Waiting room | A predictable load and visible fairness | Buyers wait, and you run push gateways |
| One slot per sale | Atomic checks with no coordination | A hard ceiling of one primary |
| Asynchronous orders | A fast answer and a calm database | A short gap where the win is not yet durable |
| 10 minute holds | Time to pay | Sold out can turn back into available |
| Stock buffer | Fewer apologies after failover | A few units sold later or elsewhere |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Autoscale the API servers" | The counter cannot scale that way, so gate admission |
| "Lock the row in the database" | A million waiting connections time out first |
| "Redis is atomic, so no oversell" | Atomic on one node, not durable across failover |
| "Release holds when the key expires" | A sweeper with a guarded status change |
| "Rate limit by IP to stop bots" | Layer account, device and behaviour checks, and limit per user |

**How deep to go:** with one to two years of experience, explain the CDN, queue, atomic script and expiry. Senior candidates are expected to raise failover oversell, the publish gap and payment timeouts.

## 60-second recall

- **Edge:** CDN for the page, filter bots early.
- **Queue:** fixed positions, one moving number, admit at a set rate.
- **Win:** one Lua script for limit, stock, hold and event.
- **Order:** unique token and database cap, then payment.
- **Release:** guarded status change, then return stock once.
- **Failover:** `WAIT` narrows, a buffer absorbs, the database decides.
- **Line to remember:** the queue protects the counter, the database protects the promise.

:::depth Senior | Stopping bots | No single check works, so make each fake buyer expensive.
Filter in layers, cheapest first.

| Where | Check |
|---|---|
| Edge | Rate limits, known signatures, TLS fingerprint, a browser challenge |
| Queue entry | Invisible CAPTCHA, device fingerprint, account age, verified phone |
| Purchase script | Per-user limit, one account per device |
| Payment and after | Shared cards or addresses across accounts |

Each can be beaten. Farms with aged accounts and real phones get through, which is why the last row matters: cancel linked orders before shipping and return the units. A release for fraud returns stock but not the account's quota. Do not rely on address limits alone, since a block of flats or a campus shares one.

Arrival order also rewards whoever hammers at the first millisecond. Put everyone who arrived before the start into a pre-queue and admit them in random order, then serve later arrivals in order. Say which definition of fair you chose.
:::

:::depth Senior | When one Redis primary is not enough | Split the stock, and accept that sold out gets fuzzy.
Divide 10,000 units into 10 shards of 1,000, each with its own slot. A buyer is routed to one shard by user id, so per-user limits stay local.

Throughput grows about tenfold. The price: one shard empties while others still have stock, and strict global queue order is gone. You need a fallback hop to another shard, a marker so one buyer cannot collect from several, and a rule for declaring the sale over, such as every shard empty and no unpaid holds.

The database cap stays on one row, fed in batches, so it does not need splitting at this size. Separate sales already spread across the cluster on their own, because each has its own tag.

At 10,000 admissions a second you do not need any of this. Say so, then mention it.

Put the fallback in the script of each shard, not in a loop that searches all of them, or the last seconds of a sale turn into ten times the traffic.
:::

:::depth Senior | Charging saved cards automatically | The payment consumer, not Redis, becomes the slow part.
Some sales charge a stored card without waiting for the buyer. A consumer then calls the provider for every win. Take 300 ms per call. One sequential stream clears about 3 a second, so 1,000 winners need 5 minutes and 10,000 would miss a 10 minute hold completely.

Partition the events by `(sale_id, token mod 16)`. One reservation always maps to one partition, so its events stay in order, and no consumer needs an order across the sale, because the script already chose the winners. Each consumer also keeps several calls in flight: 50 concurrent calls clear 10,000 charges in about a minute, if the provider allows that rate. Ask it beforehand.

Each call carries the reservation token as its idempotency key, so a redelivered event cannot charge twice. If the provider slows, stop sending new charges and let holds wait in `reserved`. Extend their expiry instead of letting a provider problem throw winners out. See [Kafka](/system-design/core-concepts/18-kafka-architecture-and-guarantees).
:::

:::depth Senior | Reconciling after the sale | Wait until nothing is in flight before counting what is left.
Run it once every hold has resolved, the consumer lag is zero and the dead letter queue is empty. Running earlier returns units that someone is still paying for.

Let `P` be paid units out of an allocation of 10,000. The leftover `10,000 - P` goes back to normal inventory, including any unused buffer. If `P` is above 9,900, the buffer absorbed the difference and every order stands. It cannot exceed 10,000, because the cap rejected those earlier.

Return the leftover exactly once: `UPDATE sale_items SET reconciled_at = now() WHERE ... AND reconciled_at IS NULL`, and move stock only if that changed a row, in the same transaction or through an outbox row it writes.

Also compare Redis holds with order rows. A hold with no order points to a lost or stuck event worth investigating. Keep the Redis keys for a day after the sale for exactly this, then delete them.

Publish what you did: paid, released, rejected and returned counts should add up to the allocation.
:::

:::depth Staff | Operating the start line | Autoscaling is too slow for a spike that lasts seconds.
New instances take minutes to become useful, and the sale can be over in under one. Scale API nodes and gateways beforehand, warm connection pools, push the page to the CDN and load stock into Redis. Load test with the real admission rate and a primary failover in the middle.

Rehearse the unhappy paths: a gateway restart during the countdown, a full dead letter queue, a provider that times out.

Keep the admission rate as a live control. If error rate or stream lag rises, turn it down and the queue absorbs the difference. Have a pause switch that freezes `upto` without losing anyone's place.

Pin stock to one region. Pages and queue edges can be global, but two regions decrementing one stock need coordination you do not want during a 30 second sale. See [load shedding](/system-design/core-concepts/37-backpressure-and-load-shedding).

Name one person who can stop the sale.
:::
