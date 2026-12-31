A hotel room is not a seat. You sell a type of room over a range of nights, and every one of those nights must be available or the booking fails. Around that small exact core sits a huge, forgiving search problem.

> **The answer in 30 seconds.** Store one inventory row per hotel, room type and night. Hold all nights of a stay in one database transaction with an expiry, take payment outside it, then confirm in a second transaction. Serve search from an index and a cache that are allowed to be slightly stale.

## Functional requirements

1. Search hotels by place, dates and number of guests.
2. See room types, availability and price for those dates.
3. Hold a room for 15 minutes, pay and confirm.
4. Cancel according to the hotel's policy.
5. Let hotels sell slightly more rooms than they have, within a set limit.

**Out of scope:** reviews, loyalty points and how prices are calculated.

**Ask before designing:** do guests book a room type or a specific room, is overbooking allowed, and how stale may search results be? The first decides the data model.

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| No accidental oversell | Never above the hotel's limit for any night | One transactional authority |
| All or nothing | Every night of a stay, or none | A multi-row transaction |
| Search latency | p99 under 200 ms | Never query inventory for every candidate |
| Booking latency | p99 under 2 s including payment | Short locks, payment outside them |
| Availability | 99.99% for search and booking | Search degrades, booking stays correct |
| Stale search | Under 1% of attempts fail because results were old | Refresh the cache on every change |

## Capacity estimates

Take 1 million hotels, 50 million rooms, four room types per hotel, 65% occupancy, three-night stays, 50,000 searches per second and a busiest second of 3,000 holds and 2,000 confirmations.

| Estimate | Working | So what |
|---|---|---|
| Inventory rows | 1M × 4 types × 365 nights = 1.5 billion | Far below 18 billion room-nights |
| Bookings | 50M × 0.65 ÷ 3 = 11 million a day, about 125 per second | Small write volume on average |
| Peak writes | 5,000 per second, 5 times that at holidays = 25,000 | 16 shards give about 1,600 each |
| Checking search live | 50,000 searches × 50 hotels = 2.5 million queries per second | Search needs a cache |

Say this aloud: **booking is a small write problem and search is a large read problem**, so design them separately.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Night inventory | Total, sell limit, booked, held, price, version | Hotel, room type, date |
| Reservation | Stay, state, price, policy, expiry, payment reference | Reservation id |
| Hotel | Location, amenities, policy | Hotel id, copied into a search index |
| Availability summary | Sellable or not, per night | Hotel, room type, month, in a cache |

PostgreSQL is the truth, sharded by `hotel_id`. Everything search reads is a copy.

```
night_inventory
  PRIMARY KEY (hotel_id, room_type_id, date)
  total, sell_limit, booked, held, price_cents, version
  CHECK (booked >= 0 AND held >= 0 AND booked + held <= sell_limit)

reservations
  PRIMARY KEY (id)
  UNIQUE (guest_id, idempotency_key)
  state: HELD | CONFIRMED | CANCELLED | EXPIRED
  checkin, checkout, price_cents, policy, expires_at, payment_ref
  INDEX (expires_at) WHERE state = 'HELD'

outbox (id, hotel_id, payload, published_at)
```

Rows for future nights are created in advance, so booking only updates them. The price and cancellation policy are copied onto the reservation, because the guest keeps what they were shown.

## API design

```
GET    /v1/hotels/search?location=&checkin=&checkout=&guests=
GET    /v1/hotels/{id}/availability?checkin=&checkout=
POST   /v1/reservations                 Idempotency-Key
       -> 201 {id, price, expires_at}   | 409 {sold_out_dates}
POST   /v1/reservations/{id}/confirm    Idempotency-Key
DELETE /v1/reservations/{id}
```

A stay covers check-in up to, but not including, check-out. The reservation id carries the hotel id, so confirm and cancel can be routed to its shard. A retried hold with the same key returns the same reservation. If `confirm` times out, read the reservation. Do not charge again.

## High-level design

### What exactly is inventory?

| | One row per physical room per night | One count per room type per night |
|---|---|---|
| Booking | Find the same free room for every night | Decrement a counter for every night |
| Fragmentation | Gaps can block a long stay | None |
| Overbooking | Awkward | Raise the limit |
| Choose it for | Guests picking an exact room | Ordinary hotel booking |

**My advice:** count rooms by type and assign a room number at check-in. That is how hotels sell, and it turns a puzzle into arithmetic.

### Draw this

```board
group blue Search may be stale: es search cache
group green Booking is exact: booking db sweeper

es [1,0] yellow: Search index | place and amenities
guest [0,1] white: Guest
search [1,1] blue: Search service | ranks candidates
cache [2,1] yellow: Availability cache | sellable per night | prices
relay [3,1] purple: Outbox relay | inventory changed
psp [0,2] white: Payment provider | authorize, capture
booking [1,2] blue: Booking service | hold, confirm, cancel
db [2,2] green: PostgreSQL by hotel | one row per night | booked + held <= limit
sweeper [3,2] red: Expiry sweeper | frees old holds once

guest -> search
search -> es
search -> cache
guest -> booking
booking -> psp
booking -> db
sweeper -> db
db ..> relay
relay ..> cache
```

1. **Inventory rows:** show the transaction that cannot oversell.
2. **Hold, pay, confirm:** keep payment outside the transaction.
3. **Expire holds:** a job gives abandoned rooms back.
4. **Search:** index and cache, refreshed from the outbox.

### One booking, end to end

1. The guest searches. The index finds hotels and the cache drops the sold-out ones.
2. They pick a room and dates. The booking service routes to the hotel's shard.
3. One transaction adds 1 to `held` on every night and creates a reservation with a 15 minute expiry.
4. The guest enters a card. The service asks the provider to authorize the stored price.
5. A second transaction moves each night from `held` to `booked` and marks the reservation confirmed.
6. The service captures the money, and the outbox sends the email and updates the search cache.

## Deep dives

### How do two guests never get the last room?

**The obvious approach** reads availability, then writes the booking. Both guests read "one left", and both write.

**Instead**, the hold is one transaction on the hotel's shard:

```sql
BEGIN;
INSERT INTO reservations (..., idempotency_key, state, expires_at)
VALUES (..., 'HELD', now() + interval '15 minutes')
ON CONFLICT (guest_id, idempotency_key) DO NOTHING;
-- nothing inserted: ROLLBACK and return the existing reservation
SELECT date, booked, held, sell_limit FROM night_inventory
WHERE hotel_id = :h AND room_type_id = :t
  AND date >= :checkin AND date < :checkout
ORDER BY date FOR UPDATE;
-- every night exists and has booked + held < sell_limit, else ROLLBACK
UPDATE night_inventory SET held = held + 1, version = version + 1
WHERE ...;  -- same rows
INSERT INTO outbox (...);
COMMIT;
```

The second guest waits on the lock, then sees the new count. Stays from the 20th to the 23rd and from the 22nd to the 25th share one night, and that row serializes them. Locking in date order means overlapping stays cannot deadlock. The `CHECK` constraint is a safety net for a code path that forgets the lock.

Read committed isolation is enough here, because the rows already exist and you lock them. Serializable would add retries on exactly the busiest hotels.

> See [Isolation and MVCC](/system-design/core-concepts/42-transaction-isolation-and-mvcc) and [PostgreSQL](/system-design/technologies/postgresql-for-authoritative-state).

### What happens between the hold and the payment?

**The obvious approach** keeps the transaction open while charging the card. A payment provider can take seconds or never answer, and every other guest for those nights waits behind it.

**Instead**, commit the hold, call the provider with no locks, then confirm:

```diagram
HELD───authorize card──►confirm txn───►CONFIRMED───►capture money
  │                          │
  │ 15 minutes pass          │ hold already gone and no room left
  ▼                          ▼
EXPIRED (held - 1)        FAILED, void the authorization
```

Authorize first, confirm, then capture. A failed confirm then costs a voided authorization, not a refund.

The confirm transaction locks the reservation row first, then the nights:

- **Still `HELD`**, even a little past expiry: the room is still counted for this guest, so move it from `held` to `booked`.
- **`EXPIRED`**: add to `booked` only if every night still has room.
- **Already `CONFIRMED`**: return success. This is a retry.

Who frees abandoned holds? A sweeper, running every few seconds:

```sql
SELECT id FROM reservations
WHERE state = 'HELD' AND expires_at < now()
ORDER BY expires_at LIMIT 100
FOR UPDATE SKIP LOCKED;
-- same transaction: lock the affected nights ORDER BY hotel_id, room_type_id, date
-- (the order holds use, so no deadlock), set EXPIRED, held = held - 1
```

`SKIP LOCKED` lets several sweepers work without queueing behind each other or behind a confirm in progress. Sweeper and confirm lock the same reservation row, so exactly one wins. The state change guarantees the count goes back once. If the sweeper stops, rooms look sold that are not, so alert on the oldest overdue hold.

A payment timeout means unknown. Query the provider with your idempotency key before doing anything else.

> The same states appear in [payment gateway](/system-design/problems/24-payment-gateway). Retries are covered in [Dealing with Contention](/system-design/playbooks/safe-commands-and-exclusive-state).

### What does a retried request do?

**The obvious approach** treats each request as new. A guest on a train taps "book", the reply is lost, and the app tries again. Now two rooms are held, and perhaps two cards are charged.

**Instead**, the client makes one key per checkout and sends it on every attempt. The hold transaction inserts the reservation under `UNIQUE (guest_id, idempotency_key)` before it touches any night:

```
insert conflicts?  -> return the existing reservation, change no counts
same key, different dates or room?  -> reject with 422
sold out after inserting?  -> roll back, so the reservation vanishes too
```

The order matters. If you checked availability first, a retry for the last room would see it taken, by its own first attempt, and report "sold out". Inserting first answers the retry correctly, and a concurrent duplicate waits on the index until the original commits. The index is per shard, which works because a retry names the same hotel.

Confirm is safe to repeat too: it reads the state under the lock, and a confirmed reservation simply answers success. Pass a key derived from the reservation id to the payment provider for authorize and capture, so their side also deduplicates.

### How does search stay fast?

**The obvious approach** joins hotels to inventory for every search. At 2.5 million availability checks a second, readers swamp the database that bookings depend on. A read replica does not save you, because the number of replicas needed grows with searches.

**Instead**, narrow in two cheap steps:

1. The search index returns 50 or more hotels matching place and filters.
2. A cache says which have every requested night sellable, and at what price.
3. The service ranks and returns a page.

Each inventory change writes an [outbox](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox) row in the same transaction, and a consumer updates the cache. Updating the cache from application code after the commit would lose the update whenever the process died between the two.

Send the night's new values and its `version`, not "minus one". The consumer ignores anything older than what it holds, so repeats and reordering are harmless. A scheduled job reloads the cache from the database to repair anything missed.

A summary for one room type and month is small: a sellable flag and a price per night. A stay of five nights needs one lookup per hotel, or two when it crosses a month, so a page of 50 hotels is one pipelined batch.

A stale entry only means a guest sees "just sold out" at the hold step. If the cache is down, show results marked "check availability". Do not fall back to millions of database queries.

### How do overbooking and cancellation work?

**The obvious approach** caps sales at the number of rooms. Some guests never arrive, so those rooms sit empty.

**Instead**, a hotel may set `sell_limit` above `total`, for example 105 for 100 rooms. The number comes from its no-show history. When everyone does arrive, staff move a guest to a comparable hotel and pay for it. That is a business decision, so make it a per-hotel setting.

A hotel may also lower the limit when a room breaks. It cannot go below what is already promised, so set it to the larger of the new figure and `booked + held`, stop sales and tell the hotel how many guests are over.

Cancelling is one transaction: change `CONFIRMED` to `CANCELLED` and subtract one from `booked` for each night. The state change guarantees a repeated cancel releases nothing twice. Refund afterwards through the outbox, using the policy saved on the reservation at booking time, not today's. A non-refundable cancel can still return the room to sale.

**What fails next:** a partial refund. Store the amount to refund on the cancelled reservation in the same transaction, computed from the saved policy and the hotel's local time. The refund worker sends exactly that amount with a key made from the reservation id, so a retry cannot pay twice. "Free until the day before" means nothing until you say in which time zone.

### What breaks, and what happens next?

| Failure | What the guest sees | How you recover |
|---|---|---|
| Crash after hold | A room held for 15 minutes | Sweeper frees it |
| Payment reply lost | "Checking your payment" | Query the provider, then confirm or void |
| Crash after confirm, before capture | Confirmed, not yet charged | A worker finds uncaptured confirmations and retries |
| Outbox relay down | Search grows stale | Relay resumes, booking unaffected |
| Shard primary dies | Those hotels cannot be booked briefly | Promote a synchronous replica, fence the old one |
| Cache lost | Availability not shown in search | Reload from the database at a limited rate |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Count per room type | Simple, no fragmentation | No choosing a specific room |
| Holds in the database | One authority, no drift | A write for every abandoned checkout |
| Authorize before confirm | Easy to undo | Some payment methods cannot do it |
| Cached search | Cheap, fast search | Occasional "sold out" at checkout |
| Overbooking | Fewer empty rooms | Now and then a relocated guest |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "One availability flag per room" | Inventory is per night, and a stay spans several |
| "A distributed lock on the hotel" | Row locks in one transaction, on only the nights needed |
| "Charge, then check availability" | Hold first, authorize, confirm, capture |
| "The TTL releases the hold" | Something must add the count back, exactly once |
| "Search reads live inventory" | Search is a stale copy, booking is the check |

**How deep to go:** with one to two years of experience, per-night inventory and a correct transaction are a strong answer. Senior candidates are expected to handle expiry races and payment uncertainty.

## 60-second recall

- **Model:** one row per hotel, room type and night.
- **Hold:** lock all nights in date order, increment `held`, set an expiry.
- **Pay:** authorize, confirm, capture, never inside a lock.
- **Release:** a state change guarantees once.
- **Search:** index plus cache from the outbox, stale is fine.
- **Shard:** by hotel, so no booking spans shards.
- **Line to remember:** search may guess, booking must check.

:::depth Senior | Holding in Redis instead | Faster under a rush, with a second source of truth.
A Lua script can check and decrement every night's counter atomically and set a 15-minute hold. Abandoned checkouts never touch the database.

You then own two stores that cannot commit together. Redis needs a sweeper to add counts back, because a key expiring returns nothing. A failover can forget holds, so the database confirm must still check the limit, and a paying guest can be refused. After a loss, rebuild counters from the booked rooms in the database. Live holds are gone, so the database confirm is the final check.

Choose it only when measurements show row contention on hot nights.

Keys for one room type must share a cluster slot, or the script cannot change all nights together. Keep an index of holds by expiry time, so the sweeper finds them, and release only if the hold entry still exists. Confirming deletes the hold without adding the count back.
:::

:::depth Senior | A concert comes to town | One row takes all the traffic, and more shards do not help.
Ten thousand people want the same hotel and night. Each hold waits for the same row lock. If one transaction takes 5 ms, that row handles about 200 holds a second, however large the database is.

Keep the transaction tiny, with no network calls inside. Put a short lock timeout on it and return "try again" instead of queueing forever. In front of the service, admit a limited rate of hold attempts per hotel and reject the rest early. Once the count is zero, answer "sold out" from cache without opening a transaction, and let an expiry or cancellation clear that flag.

A waiting room works well here: give guests a place in line and let them through at the rate the row can take. It is fairer than random retries and stops one bot from hammering the lock. A sold-out answer must be cheap, because most of the ten thousand will receive it. Load test one night on one row, because that number, not the total, is your real limit.
:::

:::depth Senior | Money taken, room gone | Have a path for it even if it should be rare.
Capture can fail after confirmation, and confirmation can fail after authorization. Treat each as a step with a compensating action: void, refund or cancel the reservation.

Record the intent before calling the provider, so a crashed process is resumed by a worker. Some payment methods charge at once and cannot authorize. For those a failed confirm needs a refund, which takes days to reach the guest, so consider a longer hold for them.

Reconcile provider reports against reservations daily, and alert on money with no confirmed stay. This is [durable work](/system-design/playbooks/durable-work-and-scheduling).

Model it as states on the reservation: `capture_pending`, `captured`, `void_pending`, `refunded`. A worker picks up anything pending for too long, asks the provider what happened using the same idempotency key, and only then acts. The guest sees an honest status at every step rather than an error. Page someone when the oldest pending item is more than a few minutes old.
:::

:::depth Staff | Selling through other agencies | Your inventory is also on someone else's site.
Partners either call your booking API live, or receive pushed availability and send bookings back.

Live calls keep one authority. Pushed copies are stale by design, so a partner can sell a room you no longer have. Protect yourself with a smaller allotment per channel, versioned updates so old messages are ignored, and an idempotent import keyed by the partner's booking id.

A partner booking you cannot honour still exists in the guest's mind. Decide in advance who relocates the guest and who pays.

For example, give a partner 10 of 100 rooms. However stale their copy is, they cannot sell the other 90. Release unsold allotment back a few days before arrival, and reconcile their bookings against yours every day, because a lost message looks like nothing happened. Log every message in both directions with its version.
:::

:::depth Staff | Shards and regions | A booking never needs two hotels in one transaction.
Sharding by `hotel_id` keeps every booking local. With 1 million hotels on 16 shards, each owns about 62,500, and partitioning inventory by month keeps current rows compact and old ones easy to drop. "My trips" spans shards, so maintain a per-guest copy fed by the outbox.

Give each hotel a home region and route its bookings there. Copies of search data live everywhere. Making inventory writable in two regions means two guests can take the last room on opposite sides of a partition, so do not.

Route with a small table from hotel to shard, not a fixed hash, so that one very busy hotel can be moved to its own shard. Move it by copying, catching up, briefly stopping writes for that hotel, then switching the entry. Reservation ids keep working because they name the hotel.
:::
