Two million phones are moving, and each ride must end up with exactly one driver. The whole problem is handling a firehose of locations you can afford to lose next to a trickle of trips you cannot.

> **The answer in 30 seconds.** Keep live driver positions in memory, indexed by map cell. Keep trips in PostgreSQL. To match, read the cells around the pickup, rank drivers by road ETA and offer the ride to one at a time. A conditional database write, not a lock, decides who gets it.

## Functional requirements

1. Drivers go online, go offline and stream their location.
2. Riders get a fare and ETA, then request or cancel a ride.
3. Each ride is matched to one nearby driver, who can accept or decline.
4. Both sides track the trip from pickup to drop-off.
5. A finished trip is charged once.

**Out of scope:** building the map routing engine, processing card payments (see the [payment gateway](/system-design/problems/24-payment-gateway)), pooled rides and driver onboarding. Say these aloud so nobody thinks you forgot them.

**Ask before designing:** how many online drivers, how often do they report, and is a few seconds of extra wait acceptable in exchange for better matching?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Matching speed | First offer within 5 seconds at p99 | Candidates come from an in-memory index |
| Location freshness | Ingest lag under 2 seconds at p99 | No disk database on the ping path |
| Assignment | Never two active trips for one driver | A transactional guard |
| Availability | 99.99% for requests and trips | Surge, analytics and notifications stay off the critical path |
| Durability | A confirmed trip is never lost | Synchronous replica for the trip database |
| Scale | 2 million online drivers, one ping every 4 seconds | Sharding by city |

Note the split personality. Location data wants speed and tolerates loss. Trip data wants correctness and tolerates a few hundred milliseconds. Almost every decision below follows from that.

## Capacity estimates

Take 2 million online drivers, 20 million rides a day, about 200 bytes per ping and a 15 minute average trip.

| Estimate | Working | So what |
|---|---|---|
| Location writes | 2 million ÷ 4 s = 500,000 per second | Far beyond one database, and each value is replaced 4 seconds later |
| Ingest bandwidth | 500,000 × 200 bytes = 100 MB per second | Modest. The problem is the request count |
| Open connections | 2 million sockets ÷ 50,000 per server = 40 servers | Run about 60, so a failed server does not overload the rest |
| Index shards | 500,000 ÷ 50,000 updates per Redis shard = 10 | Run about 20 for headroom and hot cities |
| Live state | 2 million × 200 bytes = 400 MB | Shard for write throughput, never for size |
| Rides | 20 million ÷ 86,400 = 231 per second, about 1,000 at peak | One well-run PostgreSQL per region copes |
| Trip rows | 20 million × 1 KB = 20 GB a day | Partition by month and archive old ones |
| Keeping every ping | 500,000 × 200 bytes × 86,400 = 8.6 TB a day | Do not. Keep sampled trails for trips only |

Say this aloud: locations outnumber rides about 500 to 1 even at the ride peak, so **do not let one store do both**.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Driver state | Position, cell, session, sequence, status | Driver id, in Redis |
| Cell set | Ids of available drivers in one map cell | City and H3 cell, in Redis |
| Trip | Rider, driver, status, version, fare | Trip id. PostgreSQL is the truth |
| Offer | Trip, driver, expiry, status | Offer id |
| Quote | Fare and surge multiplier, short lived | `quoteId` |
| Outbox event | One trip transition to publish | `(trip_id, version)` |

The keys and constraints are the part worth writing down:

```
Redis (rebuilt from pings, never the truth)
  driver:{city}:D7      lat, lng, cell, sessionId, seq, status, seenAt
  cell:{city}:89283...  set of available driver ids

PostgreSQL
  trips  (id, rider_id, driver_id, status, version, quote_id, fare, ...)
  offers (id, trip_id, driver_id, status, expires_at)
  outbox (trip_id, version, payload, published_at)

  UNIQUE (driver_id) on trips WHERE status is an active state
  UNIQUE (rider_id, idempotency_key) on trips
```

The `{city}` tag is not decoration. In a Redis cluster it puts one city's driver and cell keys in the same slot, so a single script can update both.

## API design

```
WS   {lat, lng, sessionId, seq}            every 4 s, driver to server
POST /v1/quotes       {pickup, dropoff}    -> {quoteId, fare, etaSeconds}
POST /v1/rides        Idempotency-Key      {quoteId} -> {rideId, status}
GET  /v1/rides/{id}                        current state, after any reconnect
POST /v1/rides/{id}/cancel
POST /v1/offers/{id}/accept                200, or 409 if expired or taken
POST /v1/offers/{id}/decline
POST /v1/rides/{id}/transitions  {to}      driver: arrived, started, finished
```

Two rules matter more than the endpoint list:

- **Retries are safe.** A repeated ride request with the same key returns the same ride. A repeated accept by the same driver returns success.
- **A timeout means unknown.** If an accept times out, the app reads the ride before showing anything.

## High-level design

### One ride at a time, or in batches?

| | Greedy sequential offers | Batched matching |
|---|---|---|
| How it works | Offer the best driver for this rider now | Collect a few seconds of requests and solve them together |
| Rider waits | Shortest | A few seconds longer |
| Fleet efficiency | May give one rider the only driver another needed | Better overall assignment |
| Extra complexity | Declines and timeouts | All of those, plus the batch window and solver |
| Choose it for | Most streets, most of the day | Airports, stadium exits, shortages |

**My advice:** build greedy first and add batching for crowded zones. Greedy is easy to reason about, and saying when it stops being good is what interviewers want to hear.

### Draw this

```board
group green Location path: driver loc geo
group blue Trip path: rider trip tripdb

events [1,0] purple: Event queue | sampled locations
surge [2,0] blue: Surge pricing | capped, short expiry
driver [0,1] white: Driver app | pings every 4 s
loc [1,1] blue: Location service | holds driver sockets | checks session and seq
geo [2,1] yellow: Geo index (Redis) | H3 cell sets of | available drivers
rider [0,2] white: Rider app | request, track
trip [1,2] blue: Trip service | state machine | outbox events
match [2,2] blue: Matching service | widens rings of cells | one offer, 15 s
routing [3,2] white: Routing and ETA | OSRM or Valhalla
tripdb [1,3] green: Trip database | PostgreSQL, the truth | one active trip per driver
pay [2,3] white: Payments | charges finished trips | one key per trip

driver -> loc
loc -> geo
loc ..> events
events ..> surge
rider -> trip
trip -> match
match -> geo: nearby
match -> routing
match -> loc: offer
trip -> tripdb: write
tripdb ..> pay
```

Draw the driver path first, then the trip database, then matching between them. The event queue comes last and feeds surge pricing, live tracking and fraud checks, none of which may slow dispatch.

### One ride, end to end

Narrate this before any deep dive. It shows the pieces work together.

1. The rider asks for a quote. The fare uses the current surge for that area and is saved under a `quoteId`.
2. The rider confirms. The trip service inserts a trip as `REQUESTED` and an outbox event in one transaction.
3. Matching reads the cells around the pickup, shortlists by distance and ranks by road ETA.
4. It records an offer for the best driver, with a 15 second expiry, and pushes it down that driver's socket.
5. The driver accepts. One transaction marks the offer accepted and the trip `MATCHED`.
6. The rider now sees the driver moving, read from the live location stream.
7. The driver marks arrived, started and finished. Each is a checked state change.
8. Finishing publishes an event, and payments charges once, keyed by the trip id.

## Deep dives

### How do you take in 500,000 pings a second?

**The obvious approach** is to write each ping to a database with a location index. It fails twice. That is 500,000 index updates a second, and you are making durable a value that is worthless in 4 seconds.

**Instead**, drivers hold a WebSocket to a location service, which updates Redis and forgets. A new connection is given a `sessionId`, and each ping carries an increasing `seq`. One script checks both and moves the driver between cells:

```
if ping.session != driver.session then ignore      -- an old connection
if ping.seq <= driver.seq then ignore              -- arrived late
save position, seq, seenAt
if driver is available and cell changed:
    remove from old cell set, add to new cell set
```

Without those two checks, a packet delayed on a bad network drags a driver backwards to where they were 20 seconds ago, and matching sends them a ride they are no longer near.

Because it runs as one script, no reader sees a driver in two cells or in none. Sending a copy of each ping to a queue serves analytics and surge without slowing this path.

**Cut the load before you shard it.** A parked driver can report every 15 seconds and a moving one every 4. That alone removes a large share of writes and saves battery.

**What breaks:** a gateway dies and 50,000 phones reconnect at once. Make apps wait a random interval before retrying, and let the new session replace the old one.

> The protocols compared: [WebSockets, SSE and Polling](/system-design/core-concepts/39-real-time-delivery-websocket-sse-and-polling).

### How do you find drivers near a rider?

**The obvious approach** filters on latitude and longitude ranges. A database can use one of those ranges well, not both together, and you would be scanning a whole band of the planet.

**Instead**, cut the map into cells and keep a set of available drivers per cell.

| Index | Shape | Good at | Weakness |
|---|---|---|---|
| Geohash | Rectangles from a string prefix | Simple, works in any database | Neighbours across a boundary can share no prefix |
| Quadtree | Squares split where dense | Adapts to crowded centres | Rebalancing under constant movement |
| H3 | Hexagons | All six neighbours are about equally far | A library, not built into databases |

Pick H3. At resolution 9 a cell is about 0.1 km², with edges near 200 metres. A search reads the pickup cell and its surrounding rings. `k` rings hold `1 + 3k(k+1)` cells: 19 for two rings, 61 for four.

Start with two rings. If there are fewer than, say, 10 candidates, widen to four, then eight. Downtown finishes on the first pass, and a quiet suburb pays for the extra reads only when it needs them.

**Stale drivers are the trap.** A crashed app sends nothing, so nothing removes it. Rank positions older than 30 seconds lower, drop them after 60, and check the age when you read as well as in a background sweeper.

**What breaks:** a stadium empties and thousands of requests hit the same few cells. Cache each cell's member list in the matching service for a second, and batch requests in that zone.

> Why hexagons, and how the three compare: [Geospatial Indexing](/system-design/core-concepts/41-geospatial-indexing-geohash-quadtree-and-s2).

### How do you choose which driver to ask?

**The obvious approach** is the nearest driver in a straight line. But 300 metres across a river can be a 12 minute drive, and a driver heading away on a highway is effectively far.

**Instead**, filter cheaply, then rank expensively:

1. Take about 20 available drivers by straight-line distance.
2. Drop anyone with an open offer or a stale position.
3. Ask the routing engine for road ETA from all 20 to the pickup in one many-to-one request.
4. Score on ETA first, then acceptance history and time since their last trip.

At 1,000 matches a second that is 20,000 driver-to-pickup estimates a second, which is why routing is your expensive dependency. Cache ETAs between pairs of cells for about 60 seconds, and keep the routing engine's road graph in memory.

**What breaks:** routing is slow or down. Fall back to straight-line distance times a city-specific factor, and keep dispatching. A slightly worse match beats no ride.

**Say the fairness point.** Always choosing the top score starves some drivers. Adding waiting time to the score costs a little pickup time and keeps drivers on the platform.

### What stops two riders getting the same driver?

This is the question that decides the interview. Two matching workers can both see driver D7 as free in the same millisecond.

| Time | Matcher for rider A | Matcher for rider B |
|---|---|---|
| 1 | Reads D7 as available | Reads D7 as available |
| 2 | Offers D7 | Offers D7 |
| 3 | D7 accepts A | D7 accepts B |

**First line of defence:** before offering, run `SET offer:D7 ... NX EX 15` in Redis. Only one matcher gets it, so double offers become rare. It is **not** a guarantee: the key can expire during a long pause, or vanish when Redis fails over.

**The guarantee** is in the database, in one transaction:

```
UPDATE offers SET status = 'ACCEPTED'
 WHERE id = :offer AND driver_id = :driver
   AND status = 'OPEN' AND expires_at > now();

UPDATE trips SET status = 'MATCHED', driver_id = :driver, version = version + 1
 WHERE id = :trip AND status = 'REQUESTED';

CREATE UNIQUE INDEX one_active_trip ON trips (driver_id)
 WHERE status IN ('MATCHED','EN_ROUTE','ARRIVED','IN_TRIP');
```

If either update changes no row, or the index rejects the write, roll back and return 409. Each line stops a different bug:

- The offer check stops a **late accept** after the offer expired and moved on.
- The trip condition stops **one trip taking two drivers**.
- The unique index stops **one driver taking two trips**, even if every cache is wrong.

A cancel runs the same kind of conditional update on the trip row, so cancel and accept cannot both win.

> The general shape: [Dealing with Contention](/system-design/playbooks/safe-commands-and-exclusive-state) and [Isolation and MVCC](/system-design/core-concepts/42-transaction-isolation-and-mvcc).

### How does a trip move through its life?

The server owns the state. Apps request a change and the server validates it.

```board
title: Trip states
req [0,0] white: REQUESTED | searching
mat [1,0] green: MATCHED | driver assigned
enr [2,0] blue: EN_ROUTE | heading to pickup
arr [3,0] blue: ARRIVED | waiting
trp [3,1] blue: IN_TRIP | rider on board
com [2,1] green: COMPLETED | fare final
paid [1,1] yellow: PAID | charged once
can [0,1] red: CANCELLED | fee rules apply

req -> mat
mat -> enr
enr -> arr
arr -> trp
trp -> com
com -> paid
req !> can
mat !> can
```

Each move is `UPDATE ... WHERE status = :expected`, plus an outbox row in the same transaction. A separate relay publishes the outbox to the queue, so a crash after commit delays a notification but never loses it. Consumers skip repeats by `(trip_id, version)`.

- **Driver silent before pickup:** after a grace period, write the release to the database, emit an event and match again. Doing it only in Redis leaves two parts of the system disagreeing about who has the ride.
- **Driver silent during the trip:** do not reassign. The rider is in the car. Wait, then reconcile the route from the phone's buffered points.

> The relay pattern: [Long-Running Tasks](/system-design/playbooks/durable-work-and-scheduling).

### Where does surge pricing fit?

Off to the side. It reads the event stream and never blocks a match.

A stream job counts open requests and available drivers per larger cell (H3 resolution 7, about 5 km²) over a sliding window. The multiplier rises with the ratio of demand to supply, is smoothed so it does not flicker between streets, and is capped.

Two details separate a good answer:

- **It expires.** Publish with a 60 second expiry, refreshed every 30. If the job stalls, pricing falls back to normal instead of staying at 3x all night.
- **The rider pays what they saw.** The quote stores the multiplier under its `quoteId` for a couple of minutes. A later surge change does not alter it.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Redis shard lost | Some drivers vanish for a few seconds | Pings rebuild it. Confirm busy status with the trip service before adding anyone |
| Matching worker dies | A rider waits a little longer | Another worker picks up trips still `REQUESTED` after a timeout |
| Offer never answered | Nothing | It expires at 15 seconds and the next driver is asked |
| Database primary dies | New requests pause briefly | Promote the synchronous replica, and fence the old one |
| Queue is down | Notifications and surge lag | The outbox holds events until it returns |
| Routing is down | Less accurate ETAs | Straight-line estimate |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Locations in memory only | 500,000 writes a second, cheaply | State must be rebuilt from pings after a loss |
| Sequential offers | Simple, short waits | A worse overall assignment in busy zones |
| Ranking by road ETA | Realistic pickups | A costly call that needs caching and a fallback |
| Database decides assignment | A real guarantee | A transaction for every accept |
| Shard by city | Local uniqueness checks, small blast radius | Extra care at city boundaries |
| Sampled trip trails | Manageable storage | Less detail for disputes |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Store locations in PostgreSQL and index lat and lng" | 500,000 writes a second of disposable data belongs in memory |
| "Use Kafka for matching" | Kafka carries events. Matching is a low latency read of an index |
| "A Redis lock guarantees one driver per ride" | The lock reduces contention, and a conditional write decides |
| "Pick the nearest driver" | Shortlist by distance, rank by road ETA |
| "The app tells us the trip state" | The app requests a change, and the server validates it |
| "If accept times out, offer the next driver" | Read the trip first, because the accept may have committed |

**How deep to go:** with one to two years of experience, get the two data paths, the cell index and the assignment guard right. Senior candidates should raise stale pings, disconnects and hotspots before being asked.

## 60-second recall

- **Two paths:** 500,000 pings a second to memory, about 231 rides a second to PostgreSQL.
- **Ping:** session and sequence checked in one script, stale positions expired.
- **Index:** H3 cells of available drivers, sharded by city, widened ring by ring.
- **Match:** shortlist 20 by distance, rank by road ETA, one offer with 15 seconds to accept.
- **Guard:** offer check, conditional trip update, unique active-driver index.
- **State:** server-owned machine, outbox for every change.
- **Line to remember:** the lock is advice, the database write is the decision.

:::depth Senior | When to switch to batched matching | Solving several riders together beats serving whoever asked first.
Switch when offers keep failing, or a zone has far more requests than drivers. Hold new requests for about 5 seconds, then build a cost matrix of pickup ETAs between waiting riders and free drivers.

Greedy would give rider A the driver 2 minutes away, leaving rider B with one 12 minutes away. If that first driver is 3 minutes from B and another is 4 minutes from A, swapping costs A two minutes and saves B nine. Solving a minimum-cost bipartite matching finds these swaps.

The result still goes out as offers that can be declined, and each accept passes the same database guard. Batching changes who you ask, not how ownership is decided. Cap the matrix by zone, because the exact algorithm grows roughly with the cube of its size.
:::

:::depth Senior | Idempotency and lost replies | Most duplicate rides are retries, not bugs in matching.
A rider taps confirm in a lift. The request commits, the reply is lost, and the app retries. Without a key you now have two rides and two drivers.

Store `(rider_id, idempotency_key)` as a unique column on the trip. The retry hits the constraint, and you return the existing ride. Do not check first and insert second, because two retries can both pass the check.

Do the same for payment with the trip id as the provider's idempotency key. If the charge times out, ask the provider what happened before charging again, and keep the trip in a pending payment state until you know.
:::

:::depth Senior | Losing a Redis shard | The index rebuilds from the next pings, but it forgets who was busy.
Positions return within one ping interval, so there is nothing to restore from disk. The danger is status: a rebuilt entry could show a driver who is already carrying a rider.

When the location service sees a driver with no record, have it ask the trip service whether they have an active trip, and add them to a cell only if not. Spread these lookups over a few seconds, since a whole shard's drivers arrive at once. If a mistake slips through, the unique index rejects the second assignment and the cost is one wasted offer.
:::

:::depth Staff | City boundaries and regions | Keeping a city inside one region is what makes the guard cheap.
Give each market its own slice of the geo index and trip database. The uniqueness rule then needs no agreement across regions.

Edges are real. A search near a boundary must read cells on both sides, and a driver who crosses into the next market should move home only when they have no active trip. A trip that starts in one market and ends in another stays with the market that created it.

For region failure, replicate trips to a standby and accept that asynchronous replication can lose the last moments. Fence the old region before promoting, or both will assign the same driver. State the recovery point you are promising instead of implying nothing is lost.
:::

:::depth Staff | Fake GPS and fake supply | A forged location can steal rides and move prices.
Reject jumps that imply impossible speed, compare GPS with motion sensors where available, and watch for groups of accounts that move identically or go offline together to force a surge.

Do not only block at ingest. Flag the account, keep it out of matching and out of the supply count that drives surge, and review it. These checks run on the event stream, so a slow fraud model never delays a real match.
:::
