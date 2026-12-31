Half a million people want twenty thousand seats in the same minute, and selling one seat twice makes the news. You have to stay correct under a crowd you mostly cannot serve.

> **The answer in 30 seconds.** Put a waiting room in front and admit people only as fast as booking can cope. Hold seats for 10 minutes, with a Redis gate to absorb the fight and a conditional PostgreSQL update as the truth. Authorize the card, mark the booking pending, then capture, and reconcile anything uncertain before reselling.

## Functional requirements

1. Find events and view a live seat map.
2. Hold chosen seats while the buyer pays.
3. Take payment and issue QR tickets.
4. Cancel and refund bookings.
5. Queue the crowd fairly during a hot on-sale.

**Out of scope:** dynamic pricing, resale and venue layout editing. A waitlist is a follow-up.

**Ask before designing:** do buyers pick exact seats or only a section, how hot is the hottest sale, and may you make people wait in a queue?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Correctness | No seat is ever sold twice | One authoritative row per seat |
| Hold latency | Under 500 ms at p99 | Losing requests rejected early |
| Map freshness | Changes visible within 1 s | Push changes, do not poll |
| Hot sale load | 50,000 booking attempts and 500,000 availability reads a second | Admission control and a cached map |
| Availability | 99.99% for browsing and the queue | Booking may refuse writes, browsing must not |

## Capacity estimates

Take a hot show: 500,000 buyers, 20,000 seats, 2 seats each.

| Estimate | Working | So what |
|---|---|---|
| Winners | At most 10,000 orders from 500,000 buyers | About 98% get nothing, so queue them |
| Admission rate | 5,000 shoppers inside ÷ 180 s each ≈ 28 a second | Derived from checkout time, never a memorised constant |
| Seat map | 20,000 seats × 1 bit = 2.5 KB | × 500,000 reads = 1.25 GB a second, so cache it and send changes |
| Everyday load | 5 million bookings a day ≈ 58 a second | The design problem is the one hot show |

Say this aloud: **serving everyone at once only makes everyone fail**. The 5,000 shoppers inside is an assumption, so adjust the rate live from database load and seats left.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Show | Event, venue, on-sale time | Show id |
| Seat | Status, hold id, held until | `(show_id, seat_id)` |
| Hold | Buyer, seats, expiry | Hold id |
| Booking | Buyer, seats, state | Booking id, indexed by buyer |
| Payment | Provider reference, state | Idempotency key |
| Ticket | Signed id for the QR code | Ticket id |

PostgreSQL holds seats, holds, bookings and payments and is the truth. Redis holds the queue, the seat gate and the cached map.

```
seats    (show_id, seat_id, status, hold_id, held_until, booking_id)
         PRIMARY KEY (show_id, seat_id)
holds    (hold_id PK, user_id, show_id, seat_ids, status, expires_at,
          idempotency_key)         UNIQUE (user_id, idempotency_key)
bookings (booking_id PK, hold_id UNIQUE, user_id, state, total)
payments (payment_id PK, hold_id, provider_ref, state,
          idempotency_key UNIQUE)
tickets  (ticket_id PK, booking_id, show_id, seat_id, status)
         UNIQUE (show_id, seat_id) WHERE status = 'ACTIVE'
outbox   (event_id PK, show_id, seat_ids, status, published_at)

Redis
  queue:{eventId}           sorted set of waiting users
  seat:{showId}:A12         hold id, expires in 600 s
  map:{showId}              bitmap of taken seats + version
```

The partial unique index on tickets is a second guarantee. Even if the seat logic had a bug, the database would refuse a second active ticket for a seat.

## API design

```
GET  /v1/events?q&city&date
POST /v1/events/{id}/queue   returns position
GET  /v1/shows/{id}/seats    snapshot + version
POST /v1/shows/{id}/holds    Queue-Token,
     Idempotency-Key, seatIds
POST /v1/holds/{id}/checkout
     Idempotency-Key, paymentToken
GET  /v1/bookings/{id}
POST /v1/bookings/{id}/cancel
     Idempotency-Key
```

A lost seat returns 409 and the browser repaints. A retried hold or checkout with the same key returns the same result, even while the payment is still unknown. Holds are all or nothing, so a buyer never ends up with one of the two seats they wanted together.

## High-level design

### How do you stop two people taking one seat?

| | Database row lock | Version check | Redis expiring key only |
|---|---|---|---|
| Under a rush on one seat | Requests queue and hold connections | Most fail and retry | Losers rejected in memory |
| Guarantee | Strong | Strong | Can be lost in a failover |
| Hold expiry | A column and a cleanup job | A column and a cleanup job | Built in |
| Choose it for | Ordinary events | Low contention | Never alone for money |

**My advice:** the database decides, using a conditional update. For a hot on-sale, add Redis in front so losing requests never reach the database. For a neighbourhood cinema, skip Redis and keep one system.

### Draw this

```board
group green Booking path: booking gate db pay
group blue Live seat map: queue push

buyer [0,0] white: Buyer | browser with seat map
wait [1,0] white: Waiting room | random place at opening | signed token
booking [2,0] blue: Booking service | checks the queue token
gate [3,0] yellow: Seat gate (Redis) | claims all seats or none
expiry [1,1] red: Expiry worker | releases lapsed holds
db [2,1] green: Booking DB | one row per seat | truth + outbox
pay [3,1] white: Payment provider | authorize, then capture
push [1,2] blue: Seat map push | numbered changes
queue [2,2] purple: Event queue | keyed by show
recon [3,2] red: Reconciler | asks about unknowns

buyer -> wait: join
wait -> booking: token
booking -> gate
booking -> db: hold
booking -> pay: auth, capture
expiry !> db
db ..> queue: outbox
queue ..> push
push ..> buyer: seat changes
recon !> pay: same key
recon !> db: settle
```

Build it in this order:

1. Booking service, database and payment.
2. The waiting room in front, which protects the database from buyers.
3. The Redis gate, which protects it from losing attempts.
4. The pushed seat map behind, which protects it from reads.

### One booking, end to end

1. The buyer joins the queue before the on-sale and watches their position.
2. Admitted, they get a signed token and load a seat map snapshot, then receive changes.
3. They pick two seats. The booking service checks the token and claims both in Redis.
4. One database transaction marks both seats held for 10 minutes and records the hold.
5. They pay. The card is authorized against the hold.
6. The seats and booking become `PENDING_CAPTURE`, then the money is captured.
7. The booking is confirmed, tickets are issued and the confirmation is sent.
8. Every change to a seat is published, so other browsers repaint.

## Deep dives

### What does the waiting room do?

**The obvious approach** is to scale the booking service to take 500,000 buyers. The servers scale. The 20,000 seat rows for one show do not, so you get lock waits, timeouts and retries, and fewer sales than if you had served people in turn.

**Instead**, hold the crowd outside. People who arrive before the on-sale get a **random** place when it opens, so refreshing at the exact second or running a fast bot earns nothing. Later arrivals join the back in order. A Redis sorted set does it:

```
before opening:  ZADD queue:{event} NX random(0, 1)     userId
after opening:   ZADD queue:{event} NX 1 + arrival_time userId
every second:    admit n = free places inside, take the n lowest scores
```

Both kinds of score sort correctly, since every random score is below 1 and every late arrival is above it. `NX` means rejoining does not change your place. At 28 a second, filling 10,000 orders takes about six minutes if everyone admitted buys two seats.

When your turn comes you get a signed token carrying your user id, the event and an expiry of about 10 minutes. The hold endpoint verifies it without any lookup, so calling the API directly skips nothing. Limit holds per token.

**The queue itself takes load.** 500,000 people polling every 10 seconds is 50,000 requests a second. Serve the page from the CDN, keep the position call tiny and cache the "now serving" number so most polls never reach Redis.

**What fails next:** the admission rate is wrong. Drive it from the number of shoppers currently inside, database latency and seats left, and stop admitting when nothing remains rather than letting people wait for nothing.

> Admission control is one form of [Backpressure](/system-design/core-concepts/37-backpressure-and-load-shedding).

### How is a hold taken?

**The obvious approach** reads the seat, sees "available" and writes "held". Two requests both see "available" and both write.

**Instead**, a Redis script first claims **all** requested seats or none:

```
for _, k in ipairs(KEYS) do
  if redis.call('EXISTS', k) == 1 then return 0 end
end
for _, k in ipairs(KEYS) do
  redis.call('SET', k, ARGV[1], 'EX', 600)     -- ARGV[1] = hold id
end
return 1
```

A `{showId}` hash tag puts a show's keys in one slot, which makes the script possible and also means one shard carries the whole on-sale. Then one database transaction:

```
BEGIN;
SELECT seat_id FROM seats
 WHERE show_id = :show AND seat_id = ANY(:seats)
 ORDER BY seat_id FOR UPDATE;
UPDATE seats SET status = 'HELD', hold_id = :hold,
       held_until = now() + interval '10 minutes'
 WHERE show_id = :show AND seat_id = ANY(:seats)
   AND (status = 'AVAILABLE' OR (status = 'HELD' AND held_until < now()));
-- rows changed must equal seats requested, otherwise roll back
INSERT INTO holds ...;
INSERT INTO outbox ...;
COMMIT;
```

Two friends choosing overlapping seats in different orders can deadlock, so lock the rows in seat id order first. The idempotency key on `holds` covers a lost reply: the retried request finds its own hold and returns it, instead of reporting its own seats as taken. Check for it before running the Redis script.

If Redis says free and the database says taken, **the database wins**: delete only the keys holding your hold id and return 409.

Keep the transaction to those statements. Price lookups, fraud checks and notifications happen before or after it, so each seat lock is held for a few milliseconds.

**What fails next:** a remaining-seats counter on the show row. Every hold updates that one row, so the whole show serializes on it. Count from seat rows or keep the number in cache.

> [Dealing with Contention](/system-design/playbooks/safe-commands-and-exclusive-state) covers gates, leases and authority.

### How do you take payment without losing the seat or the money?

```diagram
┌───────────┐ hold  ┌──────┐ authorized ┌─────────────────┐ captured ┌───────────┐
│ AVAILABLE │──────▶│ HELD │───────────▶│ PENDING_CAPTURE │─────────▶│ CONFIRMED │
└───────────┘       └──┬───┘            └─────────────────┘          └───────────┘
      ▲                │ expired or abandoned
      └────────────────┘
```

**Never keep a database transaction open while calling the payment provider.** A slow provider would hold seat locks and database connections for seconds.

1. Save a payment row, then authorize the card against the hold, using a key derived from that row, and save the result. A retry reuses the row, and a different card gets a new one. A timeout here is also unknown, so query before trying again.
2. In one transaction, move the seats to `PENDING_CAPTURE` only if the hold is still yours and unexpired:

```
UPDATE seats SET status = 'PENDING_CAPTURE', booking_id = :booking
 WHERE show_id = :show AND hold_id = :hold
   AND status = 'HELD' AND held_until > now();
-- changed rows must equal the number of seats in the hold
```

3. Capture.
4. On success, mark `CONFIRMED`, create the tickets and write the outbox event, in one transaction.

If step 2 fails because the hold lapsed, void the authorization. No money moved.

If capture **times out**, you do not know whether you were paid. The expiry worker ignores `PENDING_CAPTURE` seats, so they stay reserved past the original 10 minutes while a reconciler asks the provider using the same key. Give that window a limit and an owner. At the limit, get a definite answer by voiding or refunding at the provider before releasing. Releasing blindly can resell a seat someone has paid for.

**What fails next:** the process dies after capture and before step 4. The reconciler finds old `PENDING_CAPTURE` bookings, learns that the capture succeeded and finishes the confirmation. Tickets are issued only from `CONFIRMED`.

> Payment keys and reconciliation are covered in the [payment gateway](/system-design/problems/24-payment-gateway).

### What releases abandoned seats and updates the map?

A worker every few seconds releases holds past `held_until`, conditionally on the seat still being `HELD` by that hold id, and deletes the Redis key only if it still holds that hold id. Deleting without that check can remove the next buyer's claim.

Redis expiry alone is not enough, because it frees the gate but leaves the row saying held. The database condition `held_until < now()` already lets a new buyer take such a seat, so the worker's real job is to make the map and counts honest.

**For the map**, do not let 500,000 browsers poll the database. Keep a bitmap per show with a version number. Serve the snapshot through a cache with a 1 second lifetime, and push changes after it:

- Each seat change writes an outbox event, published to a queue keyed by show, so changes arrive in order.
- One map updater per show applies them and bumps the version, so there is one numbering. Push servers send `{version, seats, status}` to connected browsers, batched every few hundred milliseconds.
- A browser that sees a version gap refetches the snapshot.

The map is a hint. Someone will click a seat that just went, get a 409 and see it repaint. That is fine, and trying to make the map exactly current is wasted effort.

**What fails next:** the push tier drops connections. Browsers fall back to fetching the cached snapshot every few seconds, with a random delay so they do not all return together.

> See [Real-Time Updates](/system-design/playbooks/live-state-delivery) for reconnects and gaps.

### What breaks, and what happens next?

| Failure | What the buyer sees | How you recover |
|---|---|---|
| Redis lost | Admission slows or pauses | Rebuild gate keys from held rows, the database still protects seats |
| Database primary dies | Booking pauses for seconds | Promote the synchronous standby, fence the old primary |
| Payment provider slow | "Confirming your payment" | Keep seats pending, reduce admissions |
| Booking instance dies | A retried request | Same key returns the same hold or booking |
| Expiry worker stops | Seats look sold that are not | Alert on overdue holds, release in batches |
| Queue service down | Waiting room stalls | Admit nobody, keep positions, resume |

Choose the standby rule aloud. With synchronous replication, if the standby cannot confirm, writes stop. For seats, refusing to sell is better than selling and then forgetting.

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Waiting room | Booking runs at a load it can handle | Buyers wait, and the queue is one more system |
| Redis gate before the database | Far fewer connections and retries | Two states to keep in step |
| 10-minute holds | People can finish paying | Unsold seats look taken for longer |
| Synchronous standby for seats | No lost holds on failover | Writes stop if the standby cannot confirm |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Autoscale to handle the spike" | Queue the crowd, because one show's seats cannot be scaled out |
| "A Redis lock makes double booking impossible" | Redis filters, the conditional database write guarantees |
| "Charge the card inside the transaction" | Commit state around the call, never across it |
| "If payment times out, release the seat" | Keep it pending and find out what happened |
| "Promote a replica quickly if the primary dies" | Use a synchronous standby, and refuse writes rather than lose holds |

**How deep to go:** with one to two years of experience, a correct hold with expiry plus a queue is a good answer. Senior candidates should lead with the unknown payment outcome and what a Redis failover does.

## 60-second recall

- **Crowd:** waiting room, random order at opening, signed token, derived rate.
- **Hold:** Redis all or none, then conditional update, 10 minutes.
- **Pay:** authorize, pending capture, capture, confirm.
- **Unknown:** seat stays held while you ask the provider.
- **Expiry:** conditional release, delete only your own Redis key.
- **Map:** cached bitmap plus numbered changes, only a hint.
- **Line to remember:** it is better to show "try again" than to sell a seat twice.

:::depth Senior | Redis forgets a lock | The gate can fail open without causing a double sale.
Redis replication is asynchronous, so a promoted replica may not have the newest keys. Buyer A claimed seat A12 and the key vanished in the failover. Buyer B now passes the script. B's database update finds the row already held, changes zero rows and returns 409.

The damage is extra load, not a wrong sale. That is the reason the database condition exists even though Redis "already checked".

If Redis is down entirely, slow admissions sharply, say to a tenth of the normal rate, and let the database take the reduced traffic. When it returns, repopulate keys from rows that are `HELD` or `PENDING_CAPTURE` with their remaining time, or leave it empty and accept some wasted database attempts until holds turn over.

Do not rebuild correctness inside Redis with more elaborate locking across several nodes. Those schemes add latency and still depend on timing assumptions: a buyer's process can pause past a lock's expiry and continue as if it still held it. The database already provides the guarantee, because it checks the condition at the moment of writing.
:::

:::depth Senior | General admission is a different problem | A standing area needs a counter, not ten thousand seat rows.
Keep one row per show and section with the remaining quantity. Take tickets with `UPDATE sections SET remaining = remaining - 2 WHERE show_id = :s AND section = :x AND remaining >= 2`, and record a hold row with the quantity and expiry in the same transaction. Releasing the hold adds the quantity back once, conditional on the hold still being active.

That one row now takes every update. If a commit takes 2 ms, it handles about 500 holds a second, which is comfortably above an admission rate of 28 a second. This is another reason the waiting room comes first.

If the rate has to be far higher, split 10,000 tickets into 20 buckets of 500 and pick one at random. Updates spread out, and the last few tickets take extra tries to find, since a buyer may hit an empty bucket while others still have stock. Merge buckets when the total runs low.

A venue often mixes both kinds, so the hold API should accept either seat ids or a section and quantity, and share the payment flow afterwards.
:::

:::depth Staff | Tickets at the gate with no network | A signature proves a ticket is real, not that it is unused.
The QR code holds the ticket id, the show and a signature made with your private key. A scanner carries the public key, so it can verify a ticket with no connection at all. A screenshot of the code passes the same check at a second gate.

Single use needs shared state. Scanners at one venue can talk to a local server on the venue network and record each id on first entry. That survives losing the internet connection. A scanner that is fully isolated cannot stop a copy that is used at another gate. It can only upload its scans later, so the fraud is found but not prevented.

Cancelled tickets need the same channel. Push the list of revoked ids to scanners before doors open and refresh it while connected.

Rotating codes in the app, changing every few seconds, make screenshots useless, at the cost of requiring a charged phone and your app. ID checks cover high-value events. State the limit plainly in the interview, because claiming offline single use is a guarantee you cannot give.
:::

:::depth Staff | When the expiry worker stops | Seats look sold out while nobody is buying them.
The hold statement already treats an expired hold as free, so a direct request for that seat still succeeds. The map and the counts are what go wrong: they show the seats as taken, so nobody asks, and during a hot sale the show appears sold out with thousands of seats unsold.

Alert on the number of holds past their expiry by more than a few seconds, not only on whether the process is alive. A worker can be running and stuck.

Recovery is the same idempotent release run in batches, followed by a snapshot refresh so that browsers see the seats return. Release a few thousand at a time, or one huge transaction will hold locks that block live buyers.

Run two or more workers, claiming rows with `FOR UPDATE SKIP LOCKED` so they do not collide. Pause admissions if the backlog is large, then release seats in waves, so the people at the front of the queue get the first chance at them rather than whoever happens to be refreshing.
:::

:::depth Senior | Cancellations and the waitlist | A returned seat should go to someone specific, not to whoever refreshes fastest.
Cancellation is its own guarded transition. In one transaction, move the booking from `CONFIRMED` to `CANCELLED`, mark its tickets revoked, return the seats and write an outbox event. The condition on the old state means a double click returns the seats once. The refund is then requested with its own key and tracked until the provider confirms it, because the money can fail to move after the seats have.

For a sold-out show, a waitlist turns returns into offers. The cancel transaction returns those seats as held for the waitlist, not as available, so nobody can grab them in the gap. A consumer of the seat events takes the next person in the waitlist and moves that hold to them with a longer expiry, say 30 minutes, then notifies them. The same hold mechanism does the work, so no new correctness rules appear. If they ignore it, the expiry worker releases the seats and the next person is offered.

Do not put the seats back on the public map while an offer is open. Also process one offer per freed seat at a time, keyed by show in the queue, so two consumers cannot offer it twice. The database condition would reject the second anyway.
:::
