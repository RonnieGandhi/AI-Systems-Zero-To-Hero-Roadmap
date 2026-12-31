A cart looks like a list in a database. The interview is about what that list promises: it must survive devices, logins and server failures, while promising nothing about price or stock.

> **The answer in 30 seconds.** Keep each user's cart as a hash in Redis, one field per SKU, with replicas, an append-only file and versioned snapshots in a durable database. Keep guest carts on the device and merge them at login, once. Re-check price and stock whenever the cart is shown and again at checkout.

## Functional requirements

1. Add, change and remove items, and see the same cart on every device when logged in.
2. Let guests build a cart and keep it after login.
3. Show current price, stock warnings and totals, and support "save for later".
4. Hand the cart to checkout, and remind users who abandon it.

**Out of scope:** payment, order creation and reserving stock.

**Ask before designing:** may a recent cart change ever be lost, must guests see their cart on a second device, and how long do carts live?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Latency | Read under 5 ms and add under 20 ms at p99 for the cart store | An in-memory store keyed by user |
| Availability | 99.99% | Replicas and automatic failover |
| Scale | 50 million active carts, 50,000 operations per second at peak | Partition by user |
| Durability | Lose seconds on failover, at most 5 minutes in a disaster | Append-only file, replicas, snapshots |
| Retention | Logged-in carts live 30 days | Expiry on each cart |

The latency targets cover the stored cart. A page that also prices every item has a larger budget.

## Capacity estimates

Take 500 million cart operations a day, one in five of them a change, 5 lines and 2 KB per cart, and 20 million guest carts a day.

| Estimate | Working | So what |
|---|---|---|
| Traffic | 500M ÷ 86,400 = about 6K per second, 50K at peak | A few Redis shards cover it |
| Memory | 50M × 2 KB = 100 GB, 200 GB with one replica | Memory sizes the cluster, not throughput |
| Price lookups | 40K peak reads × 5 lines = 200K SKU lookups per second | The pricing path needs batching and a cache |
| Snapshot writes | 10K peak changes per second | Coalesce several edits of one cart into one write |
| Guests kept on the server for 30 days | 20M × 30 × 2 KB = 1.2 TB | Keep guest carts on the device |

The sentence to say: **guest carts would dominate memory, so the browser is their home.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Cart line | SKU, quantity, seller, price when added, added time | Field `sku` in the user's cart hash |
| Cart meta | Version, item count, merged guest ids | Meta hash beside the cart |
| Saved list | Items set aside | Saved hash beside the cart |
| Guest cart | Lines held on the device, plus a guest id | Local storage |
| Snapshot | Whole cart and its version | `user_id` in PostgreSQL |

```
Redis, b = hash(user_id) % 1024
  cart:{b}:42       SKU-456 -> {qty, seller, price_at_add, added_at}
  meta:{b}:42       version, item_count, merged:g7, merged:g9
  saved:{b}:42      SKU-123 -> {saved_at, price}
  changes:{b}       stream of {user_id, version}

PostgreSQL
  cart_snapshots (user_id PK, version, lines JSONB,
                  updated_at DEFAULT now())
```

The braces are a Redis Cluster hash tag. All keys of one user, and that bucket's change stream, land in one slot, so one script can change them together. Cart and meta expire 30 days after the last activity.

## API design

```
GET    /v1/cart                  -> lines with current price, stock, changes, version
PUT    /v1/cart/items/{sku}      { quantity: 2 }
DELETE /v1/cart/items/{sku}
POST   /v1/cart/items/{sku}/save     move to the saved list
POST   /v1/cart/merge            { guest_id, items: [ {sku, qty} ] }
POST   /v1/cart/checkout         Idempotency-Key, { cart_version, shown_total }
```

`PUT` sets the quantity, so sending it twice is harmless. An "add one" call is not: a retry adds two, unless it carries a request id that the server remembers.

## High-level design

### Where should a cart live?

| | Redis with snapshots | Durable key-value store (DynamoDB, Cassandra) | Browser only |
|---|---|---|---|
| Speed | Sub-millisecond at the store | Single-digit milliseconds | Instant |
| Failure | Can lose recent writes | Survives node loss | Lost with the device |
| Cost driver | RAM | Requests and disk | None |
| Choose it for | Very fast, high churn carts | When a lost item is unacceptable | Guests |

**My advice:** Redis for logged-in users, the browser for guests. Losing the last second of a cart is annoying, not harmful, and nothing is charged from it without a re-check. Pick the durable store if the product owner says an item must never vanish, or if you do not want to run a snapshot pipeline.

> Compare the choices in [SQL vs NoSQL](/system-design/core-concepts/06-sql-vs-nosql) and [Redis](/system-design/technologies/redis-as-derived-state).

### Draw this

```board
group green Cart path: client service redis
group purple Background: stream worker snap remind

client [0,0] white: Web and mobile | guest cart on device
service [1,0] blue: Cart service | stateless | merge, annotate totals
redis [2,0] green: Redis Cluster | hash per user | Lua for merge and version
catalog [1,1] white: Price and stock | batched lookups
checkout [3,0] white: Checkout | revalidates everything

stream [2,1] purple: Change stream | user id + version
worker [2,2] white: Snapshot worker | skips older versions
snap [3,2] yellow: PostgreSQL | cart snapshots
remind [3,1] white: Reminder scheduler | reset on activity

client -> service
service -> redis
service -> catalog: on read
service -> checkout: hand off
redis ..> stream: same script
stream ..> worker
worker ..> snap
stream ..> remind
```

Build it up in this order:

1. **A cart:** a stateless service and a hash per user.
2. **Guests:** store on the device, merge at login.
3. **Prices move:** batch lookups when the cart is read.
4. **Redis can fail:** replicas, an append-only file and snapshots.
5. **Business asks:** reminders and analytics off a change stream.

### One cart, from guest to order

1. A guest adds a kettle. The browser stores it locally. No server memory is used.
2. They log in. The browser sends its lines with its guest id, and the server merges them into the stored cart once.
3. Each change runs one script: update the line, raise the version, refresh the expiry, append to the change stream.
4. Opening the cart reads the hash, then prices and stock-checks all lines in one batched call.
5. Checkout sends the version and total the buyer saw. If either moved against them, they get the new cart to confirm.
6. After the order exists, only the ordered lines leave the cart.

## Deep dives

### How do you merge the guest cart at login?

**The obvious approach** keeps a server-side guest cart and merges two keys. A read then a write lets two login requests interleave, and in a cluster the guest key sits in a different slot from the user key, so one script cannot read both.

**Instead**, the device already has the guest cart, so it **sends the lines in the merge request**, and the script touches only the user's keys.

```diagram
device                  cart service                   Redis, slot of user 42
  |                          |                                   |
  |--- merge(g7, lines) ---->|                                   |
  |                          |--- run script ------------------->|
  |                          |      g7 already merged? stop      |
  |                          |      per SKU: qty = max(a, b)     |
  |                          |      mark g7, raise version       |
  |                          |<--- merged cart ------------------|
  |<--- 200, merged cart ----|                                   |
  |  clear local cart        |                                   |
```

The marker makes a retry harmless, even if the user removed an item in between. After a successful merge the device takes a new guest id.

Use `max`, not sum: someone who added one kettle on the phone and again on the laptop rarely wants two. Treat the incoming lines as untrusted input. Accept SKU and quantity only, cap both, and look up price and seller yourself.

**What fails next:** the merged cart can exceed your line limit. Keep the most recently added lines and move the rest to the saved list, so nothing vanishes silently.

Send one merge per login, but expect more. Two tabs can finish logging in together. Because the script checks the marker and writes in one step, the second call sees it and returns the merged cart.

### Which price does the cart show?

**The obvious approach** stores the price on add and shows it for weeks. The buyer sees one number and is charged another.

**Instead**, treat `price_at_add` as history, not a quote. On each read, fetch current price and stock for all SKUs in **one batched call**, show the current price, and label what changed. Five sequential calls at 10 ms each would spend 50 ms before rendering.

If the price rose, ask the buyer to confirm. If it dropped, just show the lower one. Checkout prices everything again, compares it with `shown_total`, and returns 409 if the new total is higher.

**What fails next:** the pricing service slows down and every cart view waits on it. Time out quickly, show stored prices marked "may have changed", and block checkout until a real price arrives. A [circuit breaker](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads) stops the retries piling up.

Annotate, do not mutate. A sold out item stays in the cart with a warning and a "save for later" button, because it may return. Silently removing it makes buyers think the site lost their things. Coupons are previewed on each read and claimed only at checkout.

The cart **never reserves stock**. Most carts are abandoned, and holds would make popular items look sold out. Reservation happens at checkout, as in [inventory management](/system-design/problems/66-inventory-management-system).

### What happens when Redis fails?

**The obvious approach** is "we have persistence". An append-only file synced every second can still lose a second on a crash, and a replica promoted after a failure can miss whatever had not replicated.

**Instead**, layer three defences: a replica for a dead node, the append-only file for a restart, and snapshots for losing both. The script appends to its bucket's stream, which shares the slot, so there is no separate publish to forget. A worker reads the whole current cart and upserts it:

```sql
INSERT INTO cart_snapshots (user_id, version, lines) VALUES (:u, :v, :lines)
ON CONFLICT (user_id) DO UPDATE
SET version = :v, lines = :lines, updated_at = now()
WHERE cart_snapshots.version < :v;
```

A plain counter version breaks here. After a failover Redis may sit at version 40 while the snapshot holds 42, so the next real edits are ignored. Set `version = max(version + 1, now_in_ms)` inside the script, and new edits always win.

**Restore is the other trap.** If the data is gone and a buyer adds one item first, a restore that only fills missing carts would skip them and their old lines are lost. So the mutation script refuses to run when the meta key is missing. The service loads the snapshot, or an empty cart, fills it only if still missing, then retries. Ignore snapshots older than the 30 day lifetime, or carts that expired on purpose come back.

An item removed just before the loss can reappear. Say so, and rely on checkout showing the final list.

> Why an asynchronous replica can lose writes: [Replication and failover](/system-design/core-concepts/08-replication-failover-and-leader-election).

Practise the restore. Loading 50 million carts in bulk takes a while, which is why restoring on first access matters: active buyers get theirs back in the first minutes, and a background job fills in the rest.

### What happens to the cart after checkout?

**The obvious approach** deletes the cart when the buyer presses pay. A declined card then leaves them with nothing, and an item added in another tab during payment disappears.

**Instead**, keep the cart until the order exists. The order event carries the ordered lines and the order id. A script subtracts those quantities, removes lines that reach zero, and records the order id so a redelivered event does nothing. An item added meanwhile survives.

Checkout receives `cart_version`. If the stored version differs, another device changed something, and the buyer reviews the new cart before paying. Lines carry their seller, so checkout can split them into one shipment group each.

**What fails next:** the order event is delayed and the buyer still sees bought items. Have the confirmation page trigger the same script. Both paths share the order id, so it applies once.

### How do you send abandoned-cart reminders?

**The obvious approach** publishes an "abandoned" event after an hour of silence. Nothing fires by itself an hour later, and the absence of events is not an event.

**Instead**, keep a delayed-job index: a sorted set scored by the time the reminder is due. The stream consumer runs `ZADD due GT <activity + 1 hour> user`, which only moves the score forward, so replays are harmless. Checkout removes the entry.

A scheduler claims due entries, then **looks at the cart again** before sending: not bought, not empty, user opted in, not reminded recently. Price the items at send time. Record `(user, cart version, step)` before sending, so a crash does not repeat the email forever.

**What fails next:** a long outage leaves a huge due backlog. Drop reminders more than a few hours late instead of blasting everyone at once. One reminder or two is plenty. A discount in every follow-up teaches buyers to abandon carts on purpose.

> This is [Long-Running Tasks](/system-design/playbooks/durable-work-and-scheduling) in miniature.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Redis primary dies | A short error, maybe the last edit gone | Promote the replica, the client refetches |
| A whole shard is lost | Cart loads slower once, may be slightly old | Restore on first access from snapshots |
| Snapshot worker stops | Nothing, until a disaster | Alert on stream lag, before old entries are trimmed |
| Pricing service slow | "Price may have changed" | Serve stored prices, block checkout |
| Cart service instance dies | A retried request | Stateless, and `PUT` is safe to repeat |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Redis as the cart store | Very fast reads and writes | RAM cost and a loss window |
| Guest carts on the device | Almost no server memory | No cross-device cart or full analytics for guests |
| Prices checked on read | Buyers never pay a stale price | A dependency on every cart view |
| Set quantity, not increment | Safe retries | Two devices editing one line is last write wins |
| No stock hold in the cart | Stock is not locked by browsers | An item can sell out before checkout |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Reserve stock on add to cart" | Reserve at checkout, warn in the cart |
| "Store the price in the cart and charge it" | Re-price on read and at checkout |
| "Merge both keys in one Lua script" | They are in different slots, so send the guest lines |
| "Redis persistence means nothing is lost" | Name the loss window for failover and for disaster |
| "Publish an event and email after an hour" | A delayed job that activity can cancel |
| "Clear the cart when they pay" | Remove only ordered lines, after the order exists |

**How deep to go:** with one to two years of experience, a clean cart model, guest merge and re-pricing are enough. Senior candidates are expected to discuss the loss window, merge retries and reliable background work.

## 60-second recall

- **Store:** one Redis hash per user, one field per SKU, all keys in one slot.
- **Guests:** on the device, merged once with `max`.
- **Writes:** set the quantity, so retries are safe.
- **Reads:** batch current price and stock.
- **Safety:** replicas, append-only file, snapshots with a version that only grows.
- **Checkout:** remove ordered lines after the order exists.
- **Line to remember:** a cart is intent, not a promise.

:::depth Senior | Two devices, one cart | Per-item fields stop most clobbering, and a version catches the rest.
Because each SKU is its own field, a phone adding socks and a laptop adding a lamp do not overwrite each other. A read-modify-write of one JSON blob would: both read three lines, each writes four, and one addition disappears.

Two devices changing the **same** SKU is last write wins, which is usually fine for a cart. The buyer sees the result and corrects it.

Where it is not fine, such as checkout, send the cart version the buyer saw. If the stored version moved on, return 409 with the new cart, and let them look before paying. Do the same for a "quantity must not exceed 2" rule: check it inside the script, where no other write can slip between the check and the change.

Save for later is the other two-device case. The script moves the line between two hashes in one step, so it is never in both or neither.

To keep open sessions fresh, refetch when a tab regains focus. A push channel is possible, but a cart rarely justifies holding millions of connections open.
:::

:::depth Senior | Why the snapshot worker reads instead of replaying | Copying current state is simpler than applying deltas in order.
The stream entry only says "user 42 changed". The worker reads the current lines and version in one script, then upserts where the stored version is lower.

Duplicates and reordering stop mattering, because every copy is a whole cart with a version. A hundred quick edits can collapse into one write: collect user ids for a few seconds, remove repeats, then read each cart once.

Workers share a bucket's stream through a consumer group and acknowledge only after the database commit. If one dies, another claims its pending entries with `XAUTOCLAIM`. Applying them twice is harmless.

Keep the stream capped by length so it cannot fill memory, and alert well before a lagging worker would lose entries to trimming.

The one case to handle is an emptied cart. Write an empty list with its new version and do not delete the row, or an older copy could recreate it. The same is why meta survives an emptied cart in Redis.
:::

:::depth Senior | When a durable key-value store wins | Paying a few milliseconds removes the whole snapshot pipeline.
With DynamoDB or a similar store, each cart line is an item under partition key `user_id` and sort key `sku`. A write is acknowledged after it is replicated, conditional writes give you versions and merge guards, and a change stream drives reminders without a script appending to anything.

You lose sub-millisecond reads, pay per request, and lose cheap multi-key scripts: a merge becomes a transaction or a loop of conditional writes that must tolerate retries. Expiry is per item, so refreshing a whole cart's lifetime means touching each line or storing the cart as one item.

It also removes the loss window after a failover and the restore logic with its traps, which is real engineering time saved.

Whichever you choose, the rules above do not change: guests on the device, absolute quantities, re-pricing on read, and remove only ordered lines.

Lifetimes matter too. Refresh the expiry on both regions' copies, or a cart that one region thinks is active quietly disappears from the other and then comes back on the next merge.
:::

:::depth Staff | Carts across regions | Always-writable carts bring deleted items back.
The simple design gives each user a home region and routes writes there. A region failure then means a short outage for those users, or a failover that loses the replication lag.

Accepting writes in two regions keeps carts writable during a split, but the copies must be merged. A union of items is safe for additions and wrong for removals: the deleted item returns. You need a tombstone or a version per line, and tombstones must outlive the longest partition you plan to survive.

For a cart this is often acceptable, which is why Amazon's Dynamo paper used carts as its example. State the behaviour, do not hide it. Checkout still needs one region to decide, so route it to the user's home and have it read the merged cart there.

Decide the order of sacrifice before the day, and put each step behind a switch. Rehearse with the pricing dependency deliberately slowed, because a timeout that was never exercised is usually set far too high.
:::

:::depth Staff | A sale day on the cart tier | The dependencies break first, not Redis.
Every cart view fans out to pricing and stock, so peak traffic multiplies there.

- Batch by SKU list and cache prices for a few seconds. Checkout still asks for the live price.
- Set tight timeouts and a circuit breaker, then degrade to labelled stored prices.
- Cap items per cart, say 100, so one script or one annotation call stays small.
- Keys are per user, so the load spreads well. A single hot key usually means a shared or bot account: rate limit it.
- Turn off reminders and co-purchase analytics first. They read the same streams and nobody misses them for an hour.

For the buying side of a sale, the problem changes shape entirely. See [flash sale design](/system-design/problems/68-flash-sale-system).
:::
