The traffic is tiny, about 50 trips a second at rush hour, so scale is not the point. The point is that a database row and a metal latch must agree about who has a bike, over a network that can lose the reply.

> **The answer in 30 seconds.** Keep bikes, docks and trips in PostgreSQL. Claim a bike with one conditional update that creates a trip in a "starting" state, then send the dock an unlock command with an ID. If the reply is lost, do not guess: ask the dock, and wait for its events. A dock sensor ends the trip, and billing runs afterwards.

## Functional requirements

1. Show nearby stations with available bikes and free docks.
2. Unlock a bike and start a trip.
3. End the trip when the bike docks, and price it.
4. Reserve a bike for 5 minutes, where the operator offers it.

**Out of scope:** card settlement (that belongs to a [payment gateway](/system-design/problems/24-payment-gateway)) and planning where stations are built.

**Ask before designing:** docked or dockless, can a dock answer "what happened to that command", and are reservations offered?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Unlock latency | Under 3 seconds for 99% of attempts | A short synchronous path |
| Exclusivity | One bike never goes to two riders | One database row decides |
| Durability | No trip is ever lost | A record before the hardware moves |
| Billing | Never charged twice | Billing keyed by trip ID |
| Freshness | Station counts under 10 seconds old | A cache updated on each change |
| Availability | 99.9% | A primary with a synchronous standby |

## Capacity estimates

Assume 50,000 bikes, 5,000 stations and 500,000 trips a day.

| Estimate | Working | So what |
|---|---|---|
| Trips | 500,000 ÷ 86,400 = 6 a second, about 50 at peak | One PostgreSQL primary. Do not shard |
| Riding at once | Assume 25,000 at peak, half the fleet | Half of all bikes are in no dock |
| Inventory | 50,000 bikes and 5,000 stations | All live state fits in memory many times over |
| E-bike heartbeats | 50,000 bikes every 30 s = 1,700 a second at most | The largest stream. Keep it off the trips database |

Say this aloud early: **this is a correctness problem, not a scale problem.** It tells the interviewer where you will spend your time.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Bike (truth) | Status, station, dock, battery flag | Bike ID |
| Trip (truth) | User, bike, state, start, end, fare | Trip ID, unique open trip per bike and user |
| Station | Location, docks, counts with a version | Geospatial index |
| Reservation | Bike, user, `expires_at` | Fields on the bike row |
| Dock command | Command ID, expiry, outcome | Command ID |
| Outbox record | A "trip completed" event to publish | Commit order |

The constraints do most of the work:

```sql
bikes (bike_id PK, type, status, station_id, dock_id,
       battery_ok, held_by, hold_expires_at)

trips (trip_id PK, user_id, bike_id, status, request_key,
       command_id, start_station, started_at, end_station, ended_at,
       price_plan, fare_cents)

CREATE UNIQUE INDEX one_trip_per_bike ON trips (bike_id)
  WHERE status IN ('starting','active','review');
CREATE UNIQUE INDEX one_trip_per_user ON trips (user_id)
  WHERE status IN ('starting','active');
CREATE UNIQUE INDEX one_start_per_request ON trips (user_id, request_key);

stations (station_id PK, location GEOMETRY,      -- GiST index
          bikes, ebikes, free_docks, version)
charges  (trip_id, kind, amount, status, UNIQUE (trip_id, kind))
outbox   (id, trip_id, payload, published_at)
```

## API design

```
GET  /v1/stations?lat=&lng=&radius=
POST /v1/reservations    { stationId, bikeType }          Idempotency-Key
POST /v1/trips           { stationId, dockId }            Idempotency-Key
GET  /v1/trips/{id}      -> starting | active | completed | failed | review

MQTT dock/{id}/cmd       { commandId, tripId, bikeId, expiresAt }
MQTT dock/{id}/events    { eventId, type, bikeId, commandId, time }
```

There is no "end trip" button to trust. The dock ends the trip.

A retry of `POST /v1/trips` with the same key returns the same trip in whatever state it has reached. It never sends a second unlock.

## High-level design

### Who decides that a rider got the bike?

| | Redis lock, then unlock, then insert the trip | Claim in the database first, then unlock |
|---|---|---|
| Two riders, one bike | The lock usually picks one | The row update picks exactly one |
| Crash after unlocking | A bike leaves with no trip | A "starting" trip exists to reconcile |
| Lock expires early or Redis fails over | Two riders can win | Not applicable |
| Extra parts | A lock service | None |

**My advice:** claim in the database. At 50 trips a second a conditional update is nowhere near a bottleneck, and it leaves a record before anything physical happens. A Redis lock is a fine extra to absorb double taps, but it should never be the authority.

> Why a lease alone is not enough: [Dealing with Contention](/system-design/playbooks/safe-commands-and-exclusive-state).

### Draw this

```board
group blue Find a bike: stations cache
group green Claim and unlock: trip db
group purple Billing, later: queue billing

stations [1,0] blue: Station service | nearby lookup | geospatial index
cache [2,0] yellow: Count cache | full counts + version | a hint, not a promise
app [0,1] white: Rider app | shows "unlocking" | polls trip state
trip [1,1] blue: Trip service | trip state machine | reconciles old commands
db [2,1] green: PostgreSQL | bikes, trips, outbox | conditional claim
queue [3,1] purple: Event queue | trip completed
billing [3,2] blue: Billing | keyed by trip ID | retries safely
broker [1,2] white: MQTT broker | commands and events
dock [1,3] white: Dock | ignores stale commands | sensor ends the trip

app -> stations: nearby
stations -> cache
app -> trip: start
trip -> db: claim
db ..> cache: new counts
db ..> queue
queue -> billing
trip -> broker: unlock + ID
broker ..> trip: events
broker -> dock
dock ..> broker
```

Build it up:

1. **Inventory:** stations, bikes and trips in one database.
2. **Hardware:** commands to docks and events back, over MQTT.
3. **Slow charging:** publish "trip completed" and bill from a queue.
4. **Heavy map traffic:** serve station counts from a cache.

### One ride, end to end

1. The app lists nearby stations: locations from a geospatial query, counts from the cache.
2. The rider taps unlock at dock 7. The app sends the request with a new idempotency key.
3. One transaction checks the account, claims the bike in that dock and inserts a trip as `starting` with a command ID.
4. The service publishes the unlock command and returns the trip ID. The app shows "unlocking".
5. The dock releases the latch, sees the bike leave and publishes `removed` with the same command ID.
6. The service moves the trip to `active` and records the dock's event time as the start.
7. Twenty minutes later another dock reads the bike's tag and publishes `docked`.
8. One transaction closes the trip, prices it, frees the bike at the new station and writes the outbox row.
9. The app shows the fare, and billing charges it a few seconds later.

## Deep dives

### How do you give the last bike to one rider?

**The obvious approach** reads the bike, sees "available", then writes "rented". Two requests can both read before either writes. A popular station at 9 AM makes that likely, and each collision ends with a rider tugging at a bike that will not move.

**Instead**, make the check and the change one statement:

```sql
BEGIN;
UPDATE bikes SET status = 'claimed', held_by = NULL
 WHERE bike_id = $1 AND dock_id = $3 AND battery_ok
   AND (status = 'available'
     OR (status = 'held' AND (held_by = $2 OR hold_expires_at < now())));
-- continue only if exactly one row changed. If none did, look up
-- (user_id, request_key): a retry gets its earlier trip back
INSERT INTO trips (trip_id, user_id, bike_id, request_key, command_id, status)
VALUES ($4, $2, $1, $5, $6, 'starting');
COMMIT;
```

The second transaction waits on the row lock, rechecks the condition after the first commits, and changes nothing. No lock service is involved.

The two open-trip indexes back this up. Even if a bug elsewhere sets a claimed bike back to "available", the database refuses a second open trip on it, and the whole transaction rolls back.

A reservation is the same claim with an expiry: set `held`, `held_by` and `hold_expires_at`. A sweeper releases expired holds, and the claim query also treats an expired hold as free, so a late sweeper blocks nobody.

**The trap:** reservations remove supply. Ten holds on a station with ten bikes shows walkers an empty station while bikes sit there. Allow one per user, and many operators offer none for ordinary bikes, so ask.

**What fails next:** the primary dies. Unlocks stop until the standby is promoted. That is the right choice here, because a few seconds of refusals is cheaper than two owners. Use a synchronous standby so a promoted database still knows every claim it acknowledged, and fence the old primary.

### What if the dock never replies?

This is the question that decides the interview. **The obvious approach** is "no reply in time, release the bike, create no trip". It is wrong. The dock may have unlocked and only the reply was lost, and then a rider is pedalling away on a bike your system calls available.

**A timeout means unknown.** So give every command an ID and an expiry, and make the dock enforce both:

```
on command c:
  if c.id already handled:       resend the stored result
  else if now > c.expiresAt:     store and send "expired"
  else if my bike != c.bikeId:   store and send "rejected"
  else: store "started", release latch, send "removed" or "not_taken"
```

The dock stores this on disk, so a reboot does not forget. Its clock must be synced, and the command must never be published as a retained message.

A reconciler picks up trips still `starting` after a few seconds and asks the dock about the command ID. The same job covers a service that crashed between committing the claim and publishing the command.

```board
title: Trip states
start [0,0] white: STARTING | claim committed | command sent
act [1.5,0] green: ACTIVE | bike left the dock
done [3,0] blue: COMPLETED | dock sensor | fare final
fail [0,1] red: FAILED | still locked | bike freed
rev [1.5,1] yellow: REVIEW | dock silent or | ride overdue

start -> act: removed
act -> done: docked
start !> fail: expired
start !> rev: no answer
act !> rev: overdue
rev ..> done: late events
```

Each arrow is `UPDATE trips SET status = ... WHERE trip_id = ? AND status = ?`, so a late reply and the reconciler cannot both win.

Mark a trip `failed` only when the dock says the bike is still locked and the command can no longer run. If the dock is unreachable, move it to `review` and tell the rider to try another bike.

That is why the two indexes differ. The doubtful bike stays blocked until the dock reconnects, but the rider is free to take a different one. Nobody is charged for a trip that never shows a removal. If it turns out the first bike did leave, keep that trip in `review` and settle it by rule.

The 3 second target is for the normal case. Waiting for a silent dock cannot fit inside it, so let the app poll.

> The same pattern, a state machine with reconciliation, is in [Long-Running Tasks](/system-design/playbooks/durable-work-and-scheduling).

### How does a trip end?

**The obvious approach** lets the app say "I have returned it", then charges the card in the same request. A phone with a flat battery leaves the trip open for hours, and a slow payment provider leaves the rider waiting at the dock.

**Instead**, the dock reads the bike's tag and sends `docked`, keeping the event until you acknowledge it. The service finds the open trip for that bike and, in one transaction, closes it, prices it, sets the bike available at that station and writes a `trip_completed` row to an outbox table. A relay publishes it to Kafka.

- **Duplicate event:** the trip is already closed, so nothing changes.
- **Dock offline:** it sends the event later. Price using the **dock's** event time, not arrival time, or the rider pays for your outage.
- **Old event after a new trip:** ignore a dock event older than the open trip's start.
- **Docked again within a minute:** likely a broken bike. Charge nothing and flag it for repair.

Copy the price plan onto the trip when it starts, so a price change mid-ride does not alter what the rider agreed to.

The outbox matters because "update the database, then publish" can crash in between and lose the charge. Billing inserts a row in `charges`, unique on trip ID and kind, then passes the trip ID and kind to the payment provider as the [idempotency key](/system-design/core-concepts/34-idempotency-and-exactly-once-effects). The row matters because providers forget old keys. If the provider call times out, ask what happened before charging again.

**What fails next:** the card is declined after the ride. The trip stays completed, the debt is recorded, and the next unlock is refused until it is paid. A small pre-authorisation at unlock reduces this for pay-as-you-go riders.

> See [ordered facts and derived views](/system-design/playbooks/ordered-facts-and-derived-views).

### How do station counts stay right?

**The obvious approach** keeps counters in Redis and runs `DECR` on unlock and `INCR` on return. One lost or repeated message and the counter is wrong forever, and riders walk to a station with no bikes.

**Instead**, change the station row inside the same transaction as the bike, and bump its version. Then publish the **full counts with that version** to the [cache](/system-design/core-concepts/12-caching-patterns-and-invalidation):

```
if new.version > cached.version:
    cached = { bikes, ebikes, freeDocks, version }
```

A lost update is repaired by the next one, and an out of order update is ignored. Station locations barely change, so a [geospatial index](/system-design/core-concepts/41-geospatial-indexing-geohash-quadtree-and-s2) such as PostGIS answers the nearby part.

The claim is still the check. A rider may see one bike and be told it has just gone, and that is acceptable.

**E-bike batteries** arrive at up to 1,700 messages a second. Write levels to Redis with a short expiry, and touch the bike row only when `battery_ok` flips, such as below 20%. The claim query then stays correct and the database sees a few writes instead of thousands.

**What fails next:** a dock sensor disagrees with the database, for example a bike pushed in badly. Trust the physical observation, correct the record through the same versioned path, and flag the dock for a visit.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Reply to unlock lost | "Unlocking" for longer | Reconciler asks the dock by command ID |
| Dock loses network | That station cannot unlock | Keep bikes locked, returns are stored and replayed |
| MQTT broker down | Unlocks fail everywhere | Standby broker, docks reconnect with random backoff |
| Service crashes after the claim | A trip stuck in `starting` | Reconciler queries, then fails or activates it |
| Database primary dies | Unlocks pause briefly | Promote the synchronous standby, fence the old one |
| Redis lost | Map counts missing | Reload from the station rows |
| Kafka or billing down | Receipts arrive late | Outbox holds events until they publish |
| Power cut at a station | Station unavailable | Battery backup, and latches fail locked |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Claim in the database first | One winner and a record before hardware moves | Unlocks stop while the primary fails over |
| Keep doubtful trips open | No bike is given away silently | A bike can sit blocked until its dock returns |
| Bill from a queue | A slow payment provider never blocks a return | The receipt arrives a little later |
| Full counts with a version | Mistakes repair themselves | The map can be a few seconds stale |
| Dock ends the trip | No trust in the phone | A badly pushed bike keeps the meter running |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "A Redis lock stops double booking" | The database row decides, and a unique index backs it |
| "No acknowledgement, so roll back" | The outcome is unknown until the dock says |
| "The app tells us the ride ended" | The dock sensor ends it, using its own timestamp |
| "We need to shard for millions of users" | 50 trips a second fits one primary |
| "Kafka guarantees one charge" | Billing is idempotent on trip ID, end to end |
| "Increment and decrement the station counter" | Publish full counts with a version |

**How deep to go:** with one to two years of experience, a clean claim, a trip state machine and idempotent billing make a strong answer. Senior candidates are expected to raise the lost reply before being asked.

## 60-second recall

- **Truth:** PostgreSQL holds bikes and trips.
- **Claim:** conditional update plus a `starting` trip, before touching hardware.
- **Unlock:** command ID with expiry, and a timeout means unknown.
- **Return:** dock event closes the trip and writes the outbox in one transaction.
- **Billing:** asynchronous, one charge row per trip.
- **Counts:** full values with a version, and only a hint.
- **Numbers:** 50 trips a second at peak, at most 1,700 heartbeats a second.

:::depth Senior | What changes with dockless bikes | You lose the trusted sensor at both ends.
The lock is on the bike, talking over cellular. The same claim and command flow works, but the reply is slower and lost more often, so some designs unlock over Bluetooth. The server signs a short-lived token naming the bike, rider and trip. The phone passes it to the lock, which verifies the signature without any network. The trip still starts as `starting` on the server, and the lock or phone reports back.

Returning is the hard part. The rider ends the trip in the app, and you check the bike's GPS against allowed zones, ask for a photo, and require the lock to report closed. GPS can be tens of metres out between tall buildings, so zones need a margin and a disputed case needs a human.

Station counts become "bikes near this cell". That is a moving-object index instead of a fixed list: update a bike's cell from its parked position, and only show bikes whose last report is recent and whose battery passes.

Theft and vandalism also rise, so a locked bike that moves should raise an alert.
:::

:::depth Senior | Unlocking when the network is down | Decide how much risk you will accept, out loud.
A station with no uplink cannot ask your database. The safe default is to keep bikes locked. Returns must still work, with the dock storing events in order and replaying them when the link returns.

If the business insists on offline unlocking for members, the dock can accept a signed member credential with an expiry of, say, one day. You then accept that a suspended member might ride until the credential expires.

The dock limits it to one bike per credential until it sees that bike come back. It cannot enforce the limit across stations that cannot talk, so a shared screenshot could take one bike at each dead station.

When the link returns, the dock uploads each offline unlock. The server creates the trip after the fact, using the dock's event ID as the request key so a replay creates nothing extra. If the rider already has an open trip, record this one as `review` rather than discarding it. The bike really did leave.

State the choice plainly: availability for members against the chance of an unbilled or unauthorised ride.
:::

:::depth Senior | Keeping stations balanced | Trucks are slow, so predict two hours ahead.
By 9 AM, homes have no bikes and offices have no free docks. Every few minutes, work out for each station where it will be in two hours: current bikes, plus expected arrivals, minus expected departures.

A station with 4 bikes, 30 forecast departures and 6 arrivals is heading to minus 20. It needs bikes before the rush, not after it. Rank stations by how far they fall outside a comfortable band, such as 20% to 80% full, then give each truck a route that alternates surplus and deficit stops within its capacity.

Start the forecast with "same hour, same weekday average", adjusted for rain, before proposing a model. Note the bias: an empty station records no departures, so history understates demand exactly where you are short. Count only periods when bikes were available.

Offering riders credit for returning bikes to empty stations moves some bikes for less money than a truck. Run all of this from an analytics copy, never from the unlock path.
:::

:::depth Senior | The rider who never docks | An open trip needs an ending.
Bikes get stolen, docks fail to read, and riders think a bike is locked when it is not. A scheduled check finds trips open longer than a limit, such as a few hours, and notifies the rider. Later, say at 24 hours, it moves the trip to review with a capped fee and puts a hold on the account. The hold is separate from the trip indexes, so it blocks new unlocks.

If the dock event arrives afterwards, it wins. Recompute the fare from the real dock time and refund the difference. A stuck reader that delayed the event is your fault, so support needs a way to set the true return time, and to record who changed it and why.

Keep fare changes as new ledger entries, never edits:

```
charge  trip 91   cap fee     +50.00
refund  trip 91   late dock   -46.50
```

Support can then explain every amount, and the unique key on trip ID and kind still stops a double refund.
:::

:::depth Staff | Saga thinking without a saga framework | The dock cannot join your transaction, so design around it.
Two-phase commit is impossible here: a latch has no prepare step you can roll back. What you have is a local commit of intent, a command that may or may not happen, and observations that settle it.

There is no true compensation either. You cannot "undo" an unlock once the rider has the bike. So order the steps so that everything reversible happens first: check the account, place a payment hold, claim the bike, and only then move metal.

A trip table with explicit states plus a job that revisits old `starting` rows is enough. A workflow engine such as Temporal earns its place when the steps multiply (payment hold, age check, unlock, insurance) and each needs its own retry and timeout.

Either way, the engine retries commands. It does not make the hardware idempotent. The command ID and the dock's stored result do that. When a vendor's dock offers neither, say so, and keep every unanswered unlock in review until a sensor event or a site visit settles it.
:::
