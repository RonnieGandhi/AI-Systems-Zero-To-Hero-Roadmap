Ten million vehicles each say "here I am" every five seconds, and someone watching a map expects the marker to move within three. Storing the points is the easy part. The interview is about late points, silent vehicles, and keeping a slow database away from a live map.

> **The answer in 30 seconds.** Vehicles hold an MQTT connection and send small messages. Everything goes into Kafka, keyed by vehicle. One consumer keeps the latest position in Redis and pushes it to dashboards, and a separate consumer batches the full trail into a time series store. Only a newer timestamp may move a marker.

## Functional requirements

1. Accept location reports from vehicles.
2. Show each company its fleet's live positions and status on a map.
3. Replay one vehicle's route for a time range.
4. Raise speed, idle and geofence alerts.

**Out of scope:** routes and arrival times (see [ETA calculation](/system-design/problems/57-eta-calculation-service)) and evaluating complex polygons.

**Ask before designing:** how often does a vehicle report, how fresh must the map be, and how long must raw trails be kept?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Map freshness | A marker moves within 3 seconds | A live path that skips the history store |
| Durability | No accepted point is lost | A replicated log before "accepted" |
| Availability | Ingest up 99.99% of the time | Devices buffer, consumers can lag |
| Scale | 10 million vehicles, 500,000 dashboard viewers | Partitioning, batched writes, viewport filtering |
| Retention | Raw trails 90 days, summaries 2 years | Tiered storage |
| Isolation | No company sees another's fleet | Permission checks on every read and stream |

## Capacity estimates

Assume 10 million vehicles, one report every 5 seconds, about 100 bytes per point and 500,000 dashboard viewers at peak.

| Estimate | Working | So what |
|---|---|---|
| Ingest | 10M vehicles ÷ 5 s = 2M updates/s | No database takes this row by row |
| Connections | 10M ÷ 200,000 per broker = 50 brokers | Run about 60, so a dead broker has somewhere to go |
| Trail | 2M × 100 bytes = 200 MB/s, 17 TB a day, 1.5 PB in 90 days | Batch, compress and tier |
| Latest state | 10M vehicles × 200 bytes = 2 GB | Tiny. Shard Redis for write rate, not size |
| Egress | 500,000 viewers × 200 vehicles ÷ 5 s = 20M updates/s | Send only the visible area, once a second |

Say this aloud: **latest state is tiny and the trail is huge**, so they belong in different stores.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Location event | Event ID, sequence, time, position, speed, heading | Log partition by vehicle ID |
| Latest position | Newest known point and status | Vehicle ID, in Redis |
| Heartbeat | Proof the device is connected, session number | Vehicle ID, expiring key |
| Trail (truth) | Every accepted point | `(vehicle_id, time)` |
| Alert rule | Speed, idle and fence limits | Fleet ID |
| Fleet membership | Who may see which vehicles | User ID and fleet ID |

The keys and constraints are what make retries and late data safe:

```
Redis (rebuilt from the log, never the truth)
  veh:{vehicleId}       lat, lng, speed, heading, status, ts, fleetId, cell
  conn:{vehicleId}      session, lastSeen                  expires after 5 minutes
  fleet:{fleetId}:veh   set of vehicle ids

Time series store, one table per shard
  location_points (vehicle_id, ts, event_id, lat, lng, speed, heading, ...)
  PRIMARY KEY (vehicle_id, ts, event_id)    a redelivered point is rejected
  shard = hash(vehicle_id)                  one replay touches one shard

PostgreSQL
  vehicles     (id, fleet_id, credential_id)
  memberships  (user_id, fleet_id, role)
  alert_rules  (fleet_id, type, threshold, fence_id)
  alerts       (vehicle_id, rule_id, started_at, ...)
               UNIQUE (vehicle_id, rule_id, started_at)
```

## API design

```
MQTT  v/{vehicleId}/loc   QoS 1   { eventId, seq, ts, lat, lng, speed, heading }
MQTT  v/{vehicleId}/ack           { storedUpTo: seq }        server to device
WS    /v1/fleets/{id}/live        subscribe { viewport }
GET   /v1/fleets/{id}/positions?bbox=
GET   /v1/vehicles/{id}/trail?from=&to=&simplify=true
PUT   /v1/fleets/{id}/alert-rules
GET   /v1/fleets/{id}/alerts?since=
```

**Why MQTT and not HTTP?** One connection stays open, so each update carries a few bytes of protocol around the payload instead of a full set of headers, and the server can send commands back down. HTTP/2 narrows the byte gap a lot, so do not quote a dramatic multiplier.

Keep the topic short. A topic that embeds a 36 character ID costs more than a third of the payload on every message.

## High-level design

### One pipeline or two?

The fork is whether the live map reads from the same place as history.

| | Write to one database, map reads it | Split the live path from the trail path |
|---|---|---|
| Live position | A query for the newest row | One key per vehicle in memory |
| Slow storage | Freezes the map and ingest | Delays history only |
| Parts to run | Few | A log, a cache, two consumers |
| Choose it for | A few thousand vehicles | Hundreds of thousands and up |

**My advice:** at this scale, split. The two paths want opposite things. The map wants one small value, overwritten all the time. The trail wants every point, appended in large batches. Say that the single database is the right first version, then show what breaks it: 25,000 vehicles is already 5,000 writes a second.

> The general shape is in [Real-Time Updates](/system-design/playbooks/live-state-delivery).

### Draw this

```board
group green Live path: live redis gateway
group blue Trail path: trail store

vehicles [0,0] white: Vehicles | report every 5 s | buffer when offline
broker [1,0] white: MQTT brokers | hold connections | heartbeats, last will
log [2,0] purple: Kafka | partitioned by vehicle | 48 hours of replay
alerts [0,1] red: Alert rules | speed, idle, fences | run on event time
live [2,1] blue: Live updater | writes only if newer | publishes by fleet, cell
trail [3,0] blue: Trail writer | bulk inserts | drops repeated events
dash [0,2] white: Dashboards | REST first | then live updates
gateway [1,2] white: Gateways | subscribe per viewport | batch once a second
redis [2,2] yellow: Redis | latest position | sharded Pub/Sub
store [3,1] green: Trail store | time series, truth | compress, then roll up

vehicles -> broker: MQTT
broker -> log
log -> alerts
log -> live
log -> trail
live -> redis
redis ..> gateway: push
gateway -> dash: WS
trail -> store
```

Build it in this order:

1. **One server:** devices post, a database stores, dashboards poll.
2. **Too many connections:** move devices to MQTT brokers.
3. **Bursts and slow storage:** put Kafka between ingest and everything else.
4. **Polling is too slow:** latest position in Redis, pushed over WebSockets.

### One GPS point, end to end

1. The tracker stamps a point with its clock and the next sequence number, stores it in local flash and publishes it with QoS 1.
2. The broker checks that this credential may publish to that topic, and a bridge writes the point to Kafka, keyed by vehicle ID.
3. Once enough replicas have it, the pipeline tells the device "stored up to N" and the device frees its buffer.
4. The live updater validates the point and writes it to Redis only if its timestamp is newer than the stored one.
5. It publishes the change to the channel for that fleet and map cell.
6. Gateways watching that cell keep the newest value per vehicle and send one batch a second to each viewer.
7. The trail writer, on its own offset, inserts the same point as part of a bulk write a few seconds later.
8. The alert job, also on its own offset, updates this vehicle's speed and idle state.

A budget worth stating, as a target to measure: 100 ms to the broker, 50 ms into Kafka, 500 ms of processing and 50 ms of push. That leaves over 2 seconds for the mobile network and the one second batch.

## Deep dives

### When is a point safe?

**The obvious approach** treats the broker's acknowledgement as "saved". QoS 1 means the device keeps each message until it is acknowledged, and sends it again after a reconnect. The question is what that acknowledgement promises.

**Why it breaks:** many broker-to-Kafka bridges are asynchronous, so the broker can confirm a point that is still only in its own buffer. At 40,000 messages a second per broker, losing a node that is one second behind loses 40,000 points that devices have already deleted.

Pick one boundary and say it: **a point is accepted once Kafka has it on enough replicas.** Use three replicas, `acks=all` and `min.insync.replicas=2`. Then either hold the MQTT acknowledgement until Kafka confirms, if your broker supports it, or keep points on the device until your pipeline sends back "stored up to sequence N".

I prefer the second. It works with any broker and survives a bridge crash. The number must mean "everything up to N", so send it only for a gap-free run of sequences. A gap means the device resends from there.

Device storage is not the constraint. One vehicle produces 17,280 points a day, about 1.7 MB, so a cheap tracker can hold several days.

Retries create duplicates. That is fine, because the trail table's primary key rejects a repeat and overwriting a position with itself changes nothing. A duplicate is only harmful where you count, so never compute distance travelled by adding up messages as they arrive.

**Partition by vehicle, not fleet.** A fleet sending 50,000 updates a second, keyed by fleet ID, lands on one partition while the average of 512 partitions carries about 3,900. You only need order within a vehicle.

**What fails next:** Kafka itself is unreachable. Acknowledgements stop, devices buffer, and the map goes stale but nothing is lost. When it returns, millions of devices flush at once. Have each send its newest point first and drain the backlog at a capped rate, so the map recovers before history does.

> See [Kafka Internals](/system-design/core-concepts/18-kafka-architecture-and-guarantees) and [Idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### Why does the marker never jump backwards?

**The obvious approach** is last write wins. A truck leaves a tunnel and uploads two minutes of buffered points while live points keep arriving, and the marker leaps back into the tunnel.

Kafka does not save you here. It keeps the order in which points arrived, not the order in which they happened.

**Instead**, the live updater writes through a Redis script that compares event time:

```
-- KEYS[1] = veh:{vehicleId}   ARGV: ts, serverNow, lat, lng, speed, heading
if ts > serverNow + 30s then return "clock_ahead" end
if stored_ts and ts <= stored_ts then return "older" end
HSET KEYS[1] ts lat lng speed heading
return "moved"
```

The script makes the read and the write one step, so two updater instances during a rebalance cannot interleave. Publish only when it returns "moved", as a separate call, because the channel may live on another Redis shard.

```diagram
event time     10:00   10:01   10:02   10:03   10:04
arrives at     10:03   10:03   10:02   10:03   10:04
                 │       │       │       │       │
live marker    skip    skip    move    move    move
trail store    keep    keep    keep    keep    keep
```

So the rule is: **history takes every point, live state takes only newer ones.**

**The trap:** one tracker with a clock set to next year freezes its own marker, because nothing is ever newer. Reject timestamps more than a little ahead of server time, alert on the device, and prefer the GPS receiver's time over the unit's own clock.

**What fails next:** plausible but wrong points. A multipath reflection puts a van 2 km away for one reading. Compare distance with elapsed time and flag anything implying more than, say, 300 km/h. Keep the flagged point in the trail, because it is evidence, but do not move the marker to it.

Alert rules need the same care. "Above 100 km/h for 30 seconds" evaluated in arrival order fires on a replayed backlog, or misses a real breach. Run windows on event time with a limit on how late a point may be, as covered in [event time and aggregation](/system-design/playbooks/event-time-and-aggregation).

### Is the vehicle offline, or just without GPS?

**The obvious approach** marks a vehicle offline when no position arrives. A parked van in an underground garage and a dead tracker then look identical, and the operator sends someone to check a healthy van.

**Instead**, track two signals. The device sends a small heartbeat even without a fix.

| Heartbeat | GPS fix | Speed | Show |
|---|---|---|---|
| Recent | Recent | Above 5 km/h | Moving |
| Recent | Recent | 5 km/h or less | Idle, then parked after 5 minutes below 2 |
| Recent | Stale | Unknown | GPS lost, at the last known place |
| Missing | Stale | Unknown | Offline, at the last known place |

The heartbeat refreshes a key that expires. The **position itself does not expire**, because "where was it last?" is the question an operator asks about a missing truck. Staleness comes from its timestamp.

An expiring key tells nobody when it expires. Redis expiry notifications are fire and forget, so do not build status changes on them. Keep a sorted set of last-seen times per updater shard, and sweep it every few seconds for entries older than the limit. The sweep emits one "went offline" change, which updates counts and dashboards.

MQTT's Last Will lets the broker announce an unexpected disconnect sooner. It can also arrive after the device has already reconnected, so attach a session number and ignore a will from an older session.

**What fails next:** a mobile carrier has a regional outage and 50,000 vehicles go offline together. Group these into one incident per area rather than 50,000 alerts, or operators stop reading alerts altogether.

### How do dashboards get updates?

**The obvious approach** pushes every fleet update to every viewer of that fleet. A company with 20,000 vehicles produces 4,000 updates a second, and 100 dispatchers make that 400,000 messages a second for one customer. No browser can draw it.

**Instead**, send only what is on screen. The live updater publishes to a channel named by fleet and map cell, such as `fleet:42:9q8yy`. A geohash of length 5 is about 4.9 km square for street level, and length 4 is about 39 by 20 km for a city view.

A gateway subscribes once per channel on behalf of all its viewers and changes subscriptions as they pan. A viewport covers several cells, so subscribe to every cell it overlaps. For each viewer, the gateway holds a map from vehicle to newest position and flushes it once a second. A slow browser then skips intermediate positions instead of growing a queue.

When a vehicle crosses into a new cell, publish to the old channel as well, marked "left". Otherwise a viewer of only the old cell sees a ghost parked at the edge.

Zoomed out to a whole country, stop sending vehicles. Send counts per cell, computed every few seconds.

Redis Pub/Sub does not replay. A viewer that reconnects first subscribes, buffers, reads current positions over REST, then applies buffered messages that are newer than what it read. Reading first leaves a gap.

**The trap:** in Redis Cluster, a plain `PUBLISH` is broadcast to every node, so adding nodes adds load. Use sharded Pub/Sub (`SPUBLISH` and `SSUBSCRIBE`, Redis 7 and later), which keeps a channel on one shard.

**What fails next:** a gateway dies and its 50,000 viewers reconnect together, each asking for a snapshot. Make clients wait a random interval, and serve snapshots from Redis, never from the trail store.

> Compare transports in [WebSockets, SSE and Polling](/system-design/core-concepts/39-real-time-delivery-websocket-sse-and-polling), and cell sizes in [Geospatial Indexing](/system-design/core-concepts/41-geospatial-indexing-geohash-quadtree-and-s2).

### How do you store 17 TB a day?

**The obvious approach** inserts each point as it arrives. That is 2 million transactions a second, and any stall in the database stalls ingest.

**Instead**, the trail writer collects about 5 seconds of points and inserts them in bulk into a [time series store](/system-design/core-concepts/33-time-series-and-metrics-storage) such as TimescaleDB, spread across instances by a hash of vehicle ID. The query is always "one vehicle, one time range", so a replay stays on one instance. Four hours at this rate is only 2,880 points.

The writer commits its Kafka offset after the insert succeeds. A crash in between replays the batch, and the primary key drops the repeats. Insert with `ON CONFLICT DO NOTHING`, or one duplicate fails the whole batch.

Each 5 second batch is 10 million rows. Across four instances that is 500,000 rows a second each, which is optimistic for wide rows with indexes. Start your estimate nearer sixteen, at 125,000 each, and load test.

Partition each table by day. Compress chunks older than a day, segmented by vehicle and ordered by time, which often gets around 10 times. That takes 90 days from 1.5 PB to roughly 170 TB. Treat it as a floor, since row headers and indexes make real rows larger than 100 bytes. Drop whole chunks after 90 days, only once their summaries are confirmed written to the analytics store.

**The trap:** a device that was offline for a week writes into compressed chunks, which is far slower than appending. Send very late points through a separate slow lane so they do not stall the live batches.

**What fails next:** the store falls behind. Kafka holds the points. With 48 hours of retention that is about 35 TB per copy, 104 TB with three copies. Alert on consumer lag long before the retention edge, because data that ages out of the log is gone.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| MQTT broker dies | 200,000 vehicles reconnect, a short gap | Random backoff. Devices resend unacknowledged points |
| Live updater lags | Markers trail reality | Add consumers up to the partition count, and skip publishing stale points while catching up |
| Redis shard dies | Some vehicles missing from the map | Promote the replica, or replay from a snapshot |
| Trail store slow or down | Replay is missing recent minutes | Kafka retains, the writer drains later |
| Alert job restarts | Delayed or repeated alerts | Restore from checkpoint, dedup on vehicle, rule and start time |
| Gateway dies | Dashboards reconnect | Subscribe, read snapshot, apply newer updates |
| GPS drift or spoofing | A marker jumps | Speed check, flag the point, keep the marker |
| Poison message | One partition stops advancing | Retry a few times, then dead-letter it and move on |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Split live and trail paths | Slow history never freezes the map | Two consumers that can disagree briefly |
| MQTT | Small overhead and a way to send commands | A broker fleet to run |
| Accept only after Kafka has it | No confirmed point vanishes | Devices hold points longer, plus an ack channel |
| Bulk trail inserts | Cheap, steady writes | History trails the live map by seconds |
| Redis Pub/Sub for push | Fast and simple fan-out | No replay after a disconnect |
| One update a second per viewer | Bounded egress and browser load | Motion is slightly less smooth |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "The broker acknowledged it, so it is saved" | Name the durable boundary and what happens before it |
| "Last write wins" | Newest event time wins, and future timestamps are rejected |
| "No update for five minutes means offline" | Heartbeat and GPS are separate signals |
| "Redis Pub/Sub delivers the updates" | Pub/Sub is a hint, and a reconnect reads current state |
| "Partition by fleet so data stays together" | Partition by vehicle to avoid one hot partition |
| "Dashboards query the time series database" | Live reads come from Redis, history from the store |

**How deep to go:** with one to two years of experience, a split live and history pipeline with the newer-timestamp rule is a strong answer. Senior candidates are expected to define the acknowledgement boundary and the offline states unprompted.

## 60-second recall

- **Shape:** MQTT, Kafka keyed by vehicle, independent consumers for live, trail and alerts.
- **Live:** one Redis value per vehicle, overwritten only by a newer timestamp.
- **History:** bulk inserts, compressed, then summarised.
- **Accepted means:** replicated in Kafka, and the device keeps it until then.
- **States:** heartbeat and GPS freshness are tracked separately.
- **Push:** channels per fleet and map cell, sharded, batched once a second, with no replay.
- **Numbers:** 2M updates a second, 17 TB a day.

:::depth Senior | Rebuilding the live map after Redis dies | The log is your backup, if you rewind far enough.
Promote a replica first. If the data is gone, rewind the live updater in Kafka and replay. The newer-timestamp script makes the replay safe to run alongside live traffic.

The catch is silent vehicles. A truck parked for three days sent nothing recently, so a short rewind misses it, and Kafka only keeps 48 hours anyway. Either persist Redis to disk, or snapshot latest positions to a durable store every few minutes, together with the Kafka offsets they cover.

Recovery then has two steps. Load the snapshot, which is about 2 GB and takes seconds to a few minutes depending on how you load it. Replay from the saved offsets. With a 5 minute old snapshot that is 600 million points behind. If you can process 4 million a second while 2 million keep arriving, you gain 2 million a second and catch up in about 5 minutes.

Do not republish every replayed point to dashboards. Rebuild state quietly, then let viewers refresh. Also rebuild fleet counts from the rebuilt entries rather than trusting counters that were incremented twice.
:::

:::depth Senior | Who is allowed to see this truck? | A channel name is not a permission.
Each vehicle authenticates to the broker with its own credential, such as a client certificate, and may publish only to its own topic. Otherwise one stolen tracker can move any marker. Revoking that one credential must not touch the rest of the fleet.

The server takes the vehicle ID from the authenticated session, never from the payload.

The gateway checks that the viewer belongs to the fleet before subscribing, and checks again when permissions change. Publish a revocation event so gateways drop live subscriptions, since a WebSocket opened yesterday is still open after someone leaves the company.

Customer tracking links are narrower still. One token maps to one delivery, one vehicle, and only while that delivery is in progress, with an expiry. Resolve the vehicle on the server at each update rather than putting its ID in the link. When the driver moves on to the next customer, the first link must go dark, or a stranger can watch the van drive to another house.

Trails are personal data about drivers. Restrict who can replay them, log each access, and delete on the retention schedule.
:::

:::depth Senior | Cheaper trails without losing evidence | Lossy tricks belong after the compliance window.
Columnar compression is lossless and does well here, because neighbouring points differ very little. A timestamp stored as the change in its change is usually zero for a tracker reporting every 5 seconds, and coordinates differ only in their last digits.

Line simplification (Douglas-Peucker) is different. It drops points that lie close to the line between their neighbours, so a straight motorway stretch of 200 points can become 2. That is great for drawing a route and can halve or better the points sent to a browser.

It also destroys evidence. Those 2 points show the average speed over the stretch, not whether the truck did 140 km/h in the middle. Simplify on read for drawing, or in the archive tier, never the raw data that disputes and insurance claims depend on.

Ask what the legal retention actually requires before choosing. A second, cheaper option is to move raw compressed chunks to object storage after 30 days. Replays of old trips become slower, and you keep every point.
:::

:::depth Staff | What breaks at ten times the load | The trail path first, then the bill.
At 20 million updates a second, the trail store needs roughly ten times the instances, and sharding in the application starts to hurt. Adding an instance means moving vehicles, and that migration is your code. A store that shards itself becomes attractive, or a fixed set of many logical shards that you map onto machines from the start.

Kafka retention grows from 35 TB to about 350 TB per copy for the same 48 hours, so the recovery window becomes a budget decision. Redis needs about ten times the shards. Brokers go from 50 to 500.

At that size, stop growing one system. Split into independent regional cells, each with its own brokers, log, cache and trail store. A failure then takes out one region's map instead of all of them.

A global fleet view queries cells and merges, or reads summaries shipped to a central place. This also answers data residency, since raw trails stay in their region. Vehicles crossing a border need one rule for which cell owns them, such as "home cell by fleet", and a replay that spans cells must merge by event time.
:::
