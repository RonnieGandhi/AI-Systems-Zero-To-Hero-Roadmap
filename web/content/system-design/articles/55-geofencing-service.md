"Tell me when a driver enters this area" sounds like one point-in-polygon test. With 100 million areas and 5 million positions a second, the questions become which few areas to test, what the device was doing a moment ago, and how not to fire ten alerts from a phone sitting on the edge.

> **The answer in 30 seconds.** Accept location points into Kafka. Look up the point's map cell to find the few nearby fences, and test those exactly. Keep, for each device, the set of fences it is inside. Emit an event only when that set changes, with a buffer at the boundary, and deliver events to customers with retries.

## Functional requirements

1. Customers create circle or polygon fences, with triggers for enter, exit and dwell.
2. Devices stream their location.
3. The customer's backend receives an event when a device crosses a fence or stays in it.
4. Customers can see event history and which devices are inside a fence.

**Out of scope:** routing, maps and finding nearby places, which is [a different problem](/system-design/problems/20-proximity-server).

**Ask before designing:** how small are the fences, how soon must an event arrive, and does a device ever need to be judged while offline?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Ingest | 5 million location points per second at peak | Asynchronous processing, partitioned |
| Trigger delay | Under 5 seconds at p99 | Streaming evaluation in memory |
| Scale | 100 million active fences, 10 million devices | A spatial index |
| Delivery | At least once, with a stable event ID | Retries, and receivers that deduplicate |
| Stability | No flapping from GPS noise of about 10 m | A boundary buffer |
| Availability | 99.99% | Replayable input and checkpointed state |

## Capacity estimates

Take 100 bytes per point, 500 bytes per fence and about 50 candidate fences in a point's cell.

| Estimate | Working | So what |
|---|---|---|
| Ingest | 5M × 100 bytes = 500 MB per second | A large Kafka topic |
| Brute force | 5M points × 100M fences = 500 trillion tests per second | Indexing is not optional |
| With a cell index | 5M × 50 = 250M tests per second | Cheap arithmetic across a fleet |
| Fence data | 100M × 500 bytes = 50 GB | Fits in memory when split by area |
| Device state | 10M devices × about 200 bytes = 2 GB | Small, if you store only what each is inside |
| Events | About 50,000 per second | Only 1 point in 100 changes anything |

Say this aloud: **most points change nothing, so make "nothing happened" very cheap.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Fence | Shape, triggers, dwell time, active hours, version | `(tenant_id, fence_id)`, spatial index |
| Cell entry | Fences that touch one map cell | Tenant and cell ID |
| Device state | Fences it is inside, since when, last point time | `(tenant_id, device_id)` |
| Transition event | Enter, exit or dwell, with a stable `event_id` | Tenant, fence, time |
| Subscription | Webhook URL and signing secret | `tenant_id` |

```
PostGIS (the truth for fences)
  fences  PK (tenant_id, fence_id)   geom, radius_m, triggers, dwell_s,
                                     active_hours, version, deleted_at
          GiST index on geom

Matcher memory (rebuilt from the database and a change feed)
  (tenant_id, cell) -> [fence_id, version, shape]

Tracker state (in the stream processor, checkpointed)
  (tenant_id, device_id) -> last_point_time,
                            inside: {fence_id: entered_at, dwell_sent}

ClickHouse (event history), ordered by (tenant_id, fence_id, occurred_at)
```

Only the inside pairs are stored. Keeping a row for every device and every fence nearby would be billions of "outside" rows that say nothing.

## API design

```
POST /v1/fences        {shape, triggers, dwellSeconds, activeHours}
PUT  /v1/fences/{id}   If-Match: {version}
PUT  /v1/webhook       {url}  -> signing secret
POST /v1/locations     {deviceId, points: [{ts, lat, lng, accuracy}]}  -> 202
GET  /v1/fences/{id}/events?from=&to=
GET  /v1/fences/{id}/devices      a view built from enter and exit events

webhook -> {eventId, type, deviceId, fenceId, fenceVersion, occurredAt}
```

`202` means the points are stored for processing, not evaluated. Devices keep the point timestamps when they retry or upload late.

## High-level design

### Who checks the fences, the device or the server?

| | On the device | On the server |
|---|---|---|
| Battery and bandwidth | Low, it wakes on crossing | Higher, it streams points |
| Number of fences | A handful: phone operating systems cap it (about 20 on iOS, 100 on Android) | Unlimited |
| Changing a fence | Must sync to every device | Immediate |
| Can you trust it? | Less | More |

**My advice:** evaluate on the server, since customers have many fences and many device types. Offer on-device watching of the nearest few as a battery optimisation, and have the server confirm it.

### Draw this

```board
group green Location path: devices ingest kafka match
group blue Event path: state trig deliver app

fapi [2,0] white: Fence API | create and update
db [3,0] yellow: PostGIS | fences, the truth
devices [0,1] white: Devices | batches of GPS points
ingest [1,1] white: Location API | 202 after Kafka
kafka [2,1] purple: Kafka | location points
match [3,1] blue: Geometry matcher | split by map cell | fences held in memory
app [0,2] white: Customer backend | dedupes by event ID
deliver [1,2] blue: Webhook delivery | queue per tenant, retries
trig [2,2] purple: Event topic | enter, exit, dwell
state [3,2] green: Transition tracker | split by device | inside set and timers
hist [2,3] yellow: ClickHouse | event history

fapi -> db
db ..> match
devices -> ingest
ingest -> kafka
kafka -> match
match -> state
state -> trig
trig -> deliver
deliver -> app
trig ..> hist
```

Build it in this order:

1. **One server:** test each point against every fence.
2. **Too many fences:** index them by map cell.
3. **Repeated alerts:** remember what each device is inside, emit changes.
4. **Too many points:** Kafka, then split the work by area and by device.

### One crossing, end to end

1. A courier's phone posts five points. The API writes them to Kafka, keyed by device, and replies 202.
2. The stream job computes each point's cell and sends it to the matcher that holds that cell.
3. The matcher tests the few fences listed there and passes on the point with its results.
4. The tracker for that device compares the results with its inside set.
5. The depot fence is new, and the point is well inside. The tracker records it and emits `enter`.
6. The delivery worker posts the event to the customer's webhook, signed, and retries until it gets a 2xx.
7. The customer checks the `eventId` is new and acts.

## Deep dives

### How do you avoid testing 100 million fences?

**The obvious approach** asks PostGIS which fences contain each point. **It breaks** because 5 million indexed queries a second is far beyond one database, and replicas of 100 million shapes are costly.

**Instead**, cut the map into cells, using [geohash or S2](/system-design/core-concepts/41-geospatial-indexing-geohash-quadtree-and-s2). Each fence is listed in every cell it touches, slightly enlarged to include the boundary buffer. A point looks up its one cell and tests only those fences.

```
circle:   inside if distance(point, centre) <= radius
polygon:  cast a ray from the point, count edges crossed, odd means inside
both:     also compute the distance to the edge, for the buffer
```

Use cells about a kilometre across in cities. Give huge fences their own coarser level, so a country-sized fence is not listed millions of times. Each matcher also holds the coarse fences over its area, so one matcher still answers a point completely. An R-tree also works, but it is harder to split across machines and to update one fence at a time.

Work through one lookup. A city cell lists 40 fences: 35 circles and 5 polygons with 20 corners each. That is 35 distance calculations and about 100 edge tests, which takes microseconds. Check each fence's bounding box first and most polygons are rejected before any edge is examined. Active hours and the trigger list are filtered here too, so a closed fence costs almost nothing.

The cell key includes the tenant, so a point is only ever compared with its own customer's fences. That is both an isolation rule and the biggest cut in candidate count.

**What fails next:** a new matcher must load its cells before it serves. Keep a standby copy of each cell range, or restore from a snapshot plus the change feed.

### How do you turn positions into events?

**The obvious approach** alerts whenever a point is inside a fence. **It breaks** at once: a parked van produces an alert every few seconds.

**Instead**, alert on change. Compare the matcher's results with what the device was inside before:

| Before | Now | Event |
|---|---|---|
| Outside | Inside | Enter |
| Inside | Inside | Nothing |
| Inside | Outside | Exit |

**The trap:** checking only nearby fences misses exits. A device that jumps 5 km, after a tunnel, no longer sees its old fence as a candidate. So every point reaches the tracker, even with no matches, and anything in the **inside set** that did not come back is an exit.

Order matters. Consecutive points can fall in different cells and so pass through different matchers, which may finish out of order. The tracker holds results for about a second, applies them in point-time order and ignores anything older than what it has already applied.

The tracker's whole job for one device fits in a few lines:

```
if point.time <= last_point_time: drop
for fence in inside:
    if fence not in results or results[fence] == OUTSIDE:
        emit exit, cancel dwell timer, remove from inside
for fence, verdict in results:
    if verdict == INSIDE and fence not in inside:
        emit enter, add to inside, set dwell timer
last_point_time = point.time
```

A verdict of "near the edge" changes nothing in either loop. A fence missing from the results is safely outside, because the matcher returns every fence whose enlarged shape covers the point.

**What fails next:** phones upload old points after a dead zone. Apply them in their own time order, and let the customer see from `occurredAt` that the news is late. Also bound the phone's clock against server receipt time, since one point stamped next year would make every later point look old.

Keep this state inside the [stream processor](/system-design/technologies/flink-for-event-time-state), keyed by device. A remote cache lookup per candidate would be hundreds of millions of calls a second.

### How do you stop a phone on the boundary from flapping?

**The obvious approach** draws one line and compares. **It breaks** because a fix is only good to about 10 metres, so a phone resting on the line flips with each reading.

**Instead**, use **hysteresis**: two thresholds instead of one line.

```diagram
  10 m or more inside    ->  inside   (may emit enter)
  within 10 m of edge    ->  keep the previous answer
  10 m or more outside   ->  outside  (may emit exit)
```

A fix wobbling across the edge changes nothing. Also distrust fixes whose reported accuracy is much worse than the fence size: a reading good to 500 m says nothing about a 50 m fence. For that fence, keep the previous answer. Drop very poor fixes before matching, because a fence merely left out of the results reads as an exit.

**What fails next:** a tiny real visit is missed, and a fence only 20 m wide has almost no "clearly inside" area. Make the buffer configurable per fence, and set a minimum fence size.

### How does dwell work if the phone goes quiet?

**The obvious approach** writes a cache key with a TTL equal to the dwell time. **It breaks** because a key that merely expires is not an event. Nothing runs.

**Instead**, on enter, register a timer in the tracker for `entered_at + dwell`, and cancel it on exit. A drive-through never fires. The timer is part of the checkpointed state, so it survives a restart.

When it fires, check how old the last point is. If it is recent, say within two reporting intervals, emit dwell once and mark `dwell_sent`. If the device has been silent, you do not know it stayed. Wait for the next point: still inside means emit now, outside means an exit and no dwell.

### How do events reach the customer after a crash?

**The obvious approach** sends the webhook from the tracker and remembers what it sent. **It breaks** because a slow customer stalls the processing of every device on that worker, and a crash between sending and saving repeats the send anyway.

**Instead**, the tracker writes events to a topic and delivery reads from it. After a crash the processor restores its last checkpoint and replays Kafka from there, so some events are produced again. Build a stable ID:

```
enter, exit:  event_id = hash(device, fence, type, point_time)
dwell:        event_id = hash(device, fence, "dwell", entered_at)
```

A replay yields the same ID, and customers treat a repeated ID as already handled. Do not deduplicate by "same device and fence within 5 minutes", which silently drops a real exit and return.

A transactional sink would hide repeats in the topic, but consumers would only see events at each checkpoint, which eats your 5 seconds. It would not cover the webhook call either.

**What fails next:** one customer's endpoint is down. Queue per tenant, so it does not delay others. Retry with backoff, then park the event for later redelivery. Sign each request with the tenant's secret so they can reject forgeries. See [event time and replay](/system-design/playbooks/event-time-and-aggregation).

### What breaks, and what happens next?

| Failure | What the customer sees | How you recover |
|---|---|---|
| Matcher dies | Events delayed for its area | A standby takes its cells, points replay from Kafka |
| Tracker dies | A short delay, then some repeats | Restore the checkpoint, stable IDs absorb repeats |
| Change feed lags | An edited fence behaves as before for a while | Events carry `fenceVersion`, alert on feed lag |
| Phone offline for an hour | Events arrive late | Apply points by their own time, and label `occurredAt` |
| Traffic spike | Delay grows past 5 seconds | Kafka buffers, add matchers, shed low-priority tenants |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Asynchronous evaluation | Survives spikes | A few seconds of delay |
| Cell index | Easy to split and update | Extra candidates to test |
| Boundary buffer | No flapping | Short edge visits are missed |
| State in the processor | No remote calls | Recovery needs checkpoints and replay |
| At-least-once delivery | No silent losses | Receivers must deduplicate |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Query PostGIS for every point" | Index in memory, database for the fences |
| "Alert when the point is inside" | Alert when inside **changes** |
| "Check fences near the device" | Also check the ones it was inside |
| "A TTL key handles dwell" | A timer someone owns, with a freshness check |
| "Events are delivered exactly once" | At least once, with a stable ID |
| "Ignore GPS error" | Buffer the boundary and use accuracy |

**How deep to go:** with one to two years of experience, a spatial index, stored inside/outside state and async delivery are strong. Senior candidates raise flapping, missed exits and dwell timing unprompted.

## 60-second recall

- **Ingest:** points to Kafka, `202`.
- **Filter:** map cell to a few fences, then exact test.
- **State:** the inside set per device, in the stream processor.
- **Emit:** only changes, with a 10 m buffer.
- **Dwell:** a timer, cancelled on exit, checked for freshness.
- **Deliver:** at least once, stable event ID, queue per tenant.
- **Line to remember:** an exit is a fence you were inside that did not come back.

:::depth Senior | A fence changes while devices are inside | Editing a shape can create events nobody moved to cause.
Version every fence and stamp events with the version used. The matcher updates its cells from a change feed, within, say, 30 seconds.

Decide the product rule. If a fence shrinks and a parked car is now outside, you can emit an exit on its next point, or silently reset its state. For a deleted fence, drop it from inside sets without events and cancel dwell timers, which means the tracker reads the change feed too, or the missing fence looks like an exit. Active hours raise the same question: decide whether a device already inside at opening time gets an enter.

A replay after a crash may run old points against a newer shape and give a different answer. The version on the event makes that explainable. Bulk imports should be validated and reversible.

A worked case: a fence shrinks at 10:00 while a van is parked in the removed strip. Its 10:01 point is evaluated against version 8, falls outside, and produces an exit stamped with version 8. The customer can then see that the edit caused it, not the van.
:::

:::depth Senior | Watching fences on the phone | Save battery without trusting the client.
Send the device only the fences nearest to it, plus one large circle around the whole group. The operating system wakes the app when any is crossed. Leaving the large circle means "ask for a new set".

While nothing happens, the app can report rarely, which saves far more than any server optimisation. A server can also tell a device how often to report: every few minutes when the nearest fence is 5 km away, every few seconds when it is close.

The server still confirms each crossing from the reported point, because the fence list may be stale and location can be faked. The price is delay: operating systems decide when to report a crossing, and it can be minutes.

For example, a phone with 500 relevant fences gets the 19 nearest plus one circle reaching to the 20th. While the courier stays inside that circle, no new list is needed. Keep a slow regular report as well, so a dead app is distinguishable from a quiet one.
:::

:::depth Staff | A stadium on match day | One cell gets far more than its share.
A single dense cell means many points and many candidate fences in one place. Split hot cells into smaller ones, or spread one cell's points over several matcher instances that each hold its fences. The matcher keeps no per-device state, so this is safe.

The tracker is split by device and stays even. If lag still grows, degrade by tenant priority, or process only the newest point per device for low-priority customers. Say what that loses: a short visit between two sampled points disappears.

Test with the shape of the real event, not the average. Ten times normal load in one cell is a different problem from ten times everywhere. See [backpressure](/system-design/core-concepts/37-backpressure-and-load-shedding).

In numbers: 60,000 phones reporting every 5 seconds in one cell is 12,000 points a second. Against 200 overlapping polygons that is 2.4 million tests a second. At about a microsecond each, one cell alone keeps more than two cores busy, so spread it over four matchers.
:::

:::depth Staff | Location data is sensitive | A movement history says where someone sleeps.
Collect only with consent, and only as often as the use case needs. Keep raw points briefly, and keep transition events longer under a stated retention. Encrypt both, restrict who can query a single device, and audit it.

Enforce tenant isolation in the matcher itself: a device belonging to one customer must never be tested against another's fences, even though they share a cell. Keying cell entries by tenant also shrinks candidate lists. Deleting a person's data must cover history, state and any replayable log once it expires.

Aggregate views can leak too. A count of devices inside a fence drawn around one house identifies the person who lives there. Set a minimum fence size for analytics, hide counts below a threshold, and review customers who create tiny fences around homes, clinics or places of worship.
:::
