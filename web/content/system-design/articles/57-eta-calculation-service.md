"Your driver is 4 minutes away" hides a shortest-path search over millions of road segments whose speeds change every minute. The hard part is being fast and fresh at once, because the usual trick for fast routing is to precompute, and traffic keeps invalidating what you computed.

> **The answer in 30 seconds.** Preprocess the road graph so that new traffic weights can be applied in seconds. Turn GPS pings into a speed per road segment with a stream job, and keep those speeds in the routers' memory. Add a small model that corrects the route time, and fall back to historical speeds whenever anything live is missing.

## Functional requirements

1. Return the ETA and distance between two points for a travel mode and departure time.
2. Return ETAs from many drivers to one pickup in a single call.
3. Keep updating the ETA during an active trip, and say when the route changes.

**Out of scope:** drawing map tiles, turn-by-turn guidance and choosing which driver gets the ride.

**Ask before designing:** who calls this most (matching or riders), how far ahead can a departure be, and is one number enough or do you need a range?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Latency | One ETA under 100 ms at p99, 20 drivers under 500 ms | Precomputed routing, no per-segment network calls |
| Scale | 500,000 ETA requests per second at peak | Regional router replicas with the graph in memory |
| Freshness | A traffic change shows within 2 minutes | Streaming aggregation, fast reweighting |
| Accuracy | Median error within 10%, tracked per city and hour | A correction model and a feedback loop |
| Availability | 99.99% for ETA reads | A fallback for every live input |

Accuracy is a target across many trips. No single ETA can be guaranteed.

## Capacity estimates

Take 50 million road segments, 10 million GPS points a second, a 30% cache hit rate and 2 ms of CPU for each route.

| Estimate | Working | So what |
|---|---|---|
| Route computations | 500K × 70% misses = 350K per second | × 2 ms is about 700 busy cores |
| Live speed table | 50M segments × 20 bytes = 1 GB | It fits inside every router process |
| Lookups if speeds are remote | 350K routes × 500 segments = 175M per second | Do not call a cache once per segment |
| Samples per segment | 10M ÷ 50M = 0.2 per second on average | Quiet roads often have no live data |

The sentence to say: **the live traffic table is tiny, so copy it to the routers instead of querying it during a route search.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Road segment | Length, speed limit, turn restrictions, neighbours | Segment ID, in the graph snapshot |
| Live speed | Median speed, sample count, window end | Segment ID, in Redis and router memory |
| Historical speed | Typical speed for a time of week | Segment ID and 15 minute slot |
| Completed trip | Predicted time, actual time, route driven, features | City and date, in an analytics store |
| Navigation session | Remaining segments of the active route | Session ID |

```
Router memory (one region)
  graph snapshot v812         segments, turns, preprocessed cells
  live[segment_index]         speed, samples, window_end    4 to 20 bytes each
  usual[segment_index][slot]  7 days x 96 slots = 672 values, 1 byte each

Redis
  speed:{region}:{segment}    speed, samples, window_end    TTL 5 min
  eta:{from}:{to}:{mode}:{slot}   cached answer             TTL 5 min

Analytics store (ClickHouse)
  trips  (trip_id, city, requested_at, predicted_s, actual_s,
          model_version, features)
```

The graph build and its road data are the truth. Live speeds are disposable and rebuild within a minute or two.

## API design

```
GET  /v1/eta?origin=..&dest=..&mode=driving&depart_at=..
     -> {eta_s, p90_s, distance_m, traffic: live|mixed|historical}
POST /v1/eta/batch   {destination, mode, origins: [{id, lat, lng}]}
     -> [{id, eta_s, distance_m}] , unreachable origins marked
WS   /v1/trips/{id}/eta   -> {remaining_s, remaining_m, route_changed}
```

These are reads, so retries are safe. Never fail a request because live traffic is missing. Answer from history and say so in the `traffic` field.

## High-level design

### How do you route on roads that keep changing speed?

| | Dijkstra or A* per request | Contraction hierarchies | Customisable route planning |
|---|---|---|---|
| Query time | Far too slow for long routes | Under a millisecond or so | A few milliseconds |
| New traffic weights | Used immediately | Needs preprocessing again | Applied in seconds |
| Choose it for | Small graphs | Speeds that rarely change | Live traffic |

**My advice:** use customisable route planning (or customisable contraction hierarchies). It splits preprocessing in two. The slow part looks only at which roads connect and runs when the map changes. The fast part applies current speeds and runs every minute.

A tempting shortcut is to find the path with stale precomputed weights and then time that path with live speeds. The number looks live, but the route ignores the jam it should have avoided.

### Draw this

```board
group green Request path: client api router model
group purple Traffic path: gps kafka flink speeds

client [0,0] white: Rider, driver, matcher | single, batch, live
api [1,0] white: ETA service | cache check | picks the fallback
router [2,0] green: Route engine | graph + speeds in memory | time-aware estimate
model [3,0] blue: Correction model | adjusts route time | falls back to 1.0

gps [0,1] white: Driver GPS | 10M points per second
kafka [1,1] purple: GPS stream | keyed by vehicle
flink [2,1] blue: Map match and median | 60 s windows
speeds [2,2] yellow: Speed snapshot | segment to speed + age
trips [3,1] yellow: Trip history | predicted vs actual

client -> api
api -> router: miss
router -> model
gps -> kafka
kafka -> flink
flink ..> speeds: publish
speeds ..> router: refresh
trips ..> model: weekly training
```

Build it up in this order:

1. **One city, fixed speeds:** a graph in memory and a shortest-path search.
2. **Too slow:** preprocess the graph, and replicate routers per region.
3. **Roads are congested:** stream GPS into segment speeds and copy them to the routers.
4. **Still wrong in predictable ways:** log outcomes and train a correction.

### One request, end to end

1. A rider opens the app. The service rounds the two ends and checks its cache.
2. On a miss, it sends the request to a router that holds that region.
3. The router snaps both points to road segments.
4. It searches using the newest complete set of weights already in memory.
5. The model multiplies the route time by a correction factor.
6. The service returns the ETA, a P90 and which kind of traffic data it used, and logs what it predicted.
7. When the trip ends, the actual duration is joined to that log for training.

## Deep dives

### Where do live speeds come from, and how do they reach the router?

**The obvious approach** writes each GPS point to the segment's record and has the router read it during the search. **It breaks** twice: points are noisy and often land beside the road, and 175 million lookups a second would dwarf the routing itself.

**Instead**, a stream job **map-matches** each vehicle's trail onto segments. That needs the points of one vehicle in order, so the stream is keyed by vehicle ID. It then regroups by segment and takes the **median** speed over 60 seconds. A median ignores the one driver parked at the kerb.

Every speed carries a sample count and a window end. Define the states once and use them everywhere:

```diagram
live window, under 2 min old, at least 5 samples        traffic = live
        │
        ▼  missing or thin
average of the last 5 minutes                           traffic = mixed
        │
        ▼  missing
historical speed for this weekday and 15 minute slot    traffic = historical
        │
        ▼  missing
70% of the speed limit                                  traffic = historical
```

Each minute the job publishes the changed segments. A router builds a **new copy** of the weights, recomputes the affected cells, then swaps a pointer. A running search keeps the copy it started with, so it never mixes two minutes of traffic. The cost is memory for two sets of weights.

**The trap:** a closed road produces no samples, so it looks exactly like a quiet road and falls back to a normal historical speed. Take closure feeds from map and city sources, let operators mark an edge closed, and alert when a usually busy segment goes silent.

> More on windows and late data: [Stream Aggregation](/system-design/playbooks/event-time-and-aggregation) and [Stream Processing](/system-design/core-concepts/20-stream-processing-basics).

### How do you answer "which of 20 drivers is closest in time"?

**The obvious approach** runs 20 point-to-point searches. **It breaks** the budget at volume, and most of the work repeats, because all 20 paths end in the same few streets.

**Instead**, search **once, backwards from the pickup**, following edges in reverse so one-way streets stay correct, and stop when all 20 origins are settled. With a preprocessed hierarchy, the same idea becomes a many-to-one query: search upwards from the destination once, then match each origin's short upward search against it.

A driver is also already moving. Snap using their heading, so a car on the far carriageway is not treated as if it could turn on the spot.

The batch call also needs limits. Cap the number of origins, say at 100, and set a maximum search time, so one driver on the wrong side of a river cannot make the search walk the whole city. Return that driver as beyond the limit and answer for the rest.

**What fails next:** matching wants thousands of candidates. Prune first with a precomputed table between hexagonal [H3 cells](/system-design/core-concepts/41-geospatial-indexing-geohash-quadtree-and-s2), then route exactly for the best few. A 30 km radius holds about 3,800 cells at resolution 8, which is about 15 million pairs or 60 MB at 4 bytes each. Resolution 9 holds about 27,000 cells and 720 million pairs, near 3 GB. Those are raw values for one mode and one moment, and the finer table is much harder to refresh. Use it to rank, never to quote.

### What speed applies to a road you reach in 40 minutes?

**The obvious approach** uses current speeds for the whole route. **It breaks** on long trips: at 4:50 PM the city centre flows freely, but you will arrive at 5:30 when it does not.

**Instead**, make the estimate **time-dependent**. The search knows the elapsed time when it reaches a segment, so it can pick the speed for that arrival time:

```
t = departure
for segment in route:
    w     = weight of live data, 1 near now, 0 after about an hour
    speed = w * live[segment] + (1 - w) * usual[segment][slot(t)]
    t     = t + length(segment) / speed + turn_cost
```

Trust live speed fully for the first few minutes, fade it out, and use history alone after about an hour. A 5:30 PM departure then correctly expects rush hour to build.

**What fails next:** full time dependence is hard to combine with precomputed cells, because a shortcut's cost now depends on when you enter it. A common compromise is to choose a few candidate paths with current weights, then time each segment by segment as above and keep the best.

### What does the model add, and how do you keep it safe?

The route engine knows geometry and speeds. It does not know that rain slows left turns or that a mall entrance queues on Saturdays.

**The obvious approach** has a model predict the ETA from origin, destination and time. **It breaks** on any pair it has rarely seen, and it cannot react to a road closed ten minutes ago.

**Instead**, a gradient-boosted model learns the **ratio of actual time to route time** from features such as time, weather, turns and distance. Predicting a ratio keeps the design safe. If the model is slow or broken, multiply by 1.0 and you still have a sensible ETA. Give it a tight timeout, such as 20 ms, with a circuit breaker.

Clamp the ratio to a band such as 0.7 to 1.5, release new versions to a slice of traffic first, and roll back on error.

**The trap:** features computed one way in training and another way in serving. Log the features you actually served, and train on those.

### How do you stop the ETA on screen from jumping?

**The obvious approach** recomputes from the trip origin and shows whatever comes out. **It breaks** as soon as the driver takes a different street, and the number flickers between 17 and 18 minutes.

**Instead**, every minute, recompute from the vehicle's **current position along the remaining route**. That is only a sum over the segments left, so it is far cheaper than a new search. Count down locally between updates. Smooth changes of a few seconds, but show a reroute or a jump of several minutes at once, because hiding it is lying.

Push updates over a [WebSocket or SSE](/system-design/core-concepts/39-real-time-delivery-websocket-sse-and-polling) connection. Run a full new search only when the vehicle leaves the route or a segment ahead changes sharply.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Stream job stalls | ETAs marked historical | Speeds age out by timestamp, then the job replays |
| Model down or slow | Slightly worse estimates | Factor 1.0, breaker opens |
| Router dies | One retry | Another replica of the region, spares already loaded |
| Cache lost | Latency rises | Merge identical requests in flight, shed batch work first |
| Bad graph build | Impossible routes in one area | Switch back to the previous snapshot |

Routers need the headroom to run without the cache. 500,000 requests at 2 ms is 1,000 cores, not 700.

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Customisable routing | Live weights in the path search | Slower queries than plain contraction hierarchies |
| Speeds copied into routers | No network calls during a search | Replicas can differ by one refresh |
| Median over 60 seconds | Resistance to GPS outliers | A new jam shows up a minute or two late |
| Correction model | Fewer systematic errors | Training pipeline, skew and rollout risk |
| Cell-to-cell table | Instant candidate ranking | Precision, so it cannot be the quoted ETA |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Run Dijkstra with traffic weights" | Say how preprocessing survives weights that change every minute |
| "Cache the ETA by origin and destination" | Say how you round coordinates and what error that causes |
| "ML predicts the ETA" | The router computes, the model corrects, and the router works alone |
| "No data means free-flowing" | No data means unknown, so use history and watch for closures |
| "We guarantee 10% accuracy" | Name the population metric and where you measure it |

**How deep to go:** with one to two years of experience, explain the graph, preprocessing, live speeds and fallbacks. Senior candidates are expected to raise time-dependent routing, reverse search for batches and model safety.

## 60-second recall

- **Core:** road graph in memory, reweighted every minute, swapped whole.
- **Traffic:** GPS, map match, median per segment, snapshot copied to routers.
- **Fallback:** live, recent, historical, fraction of speed limit, and say which.
- **Batch:** one reverse search from the pickup.
- **Far ahead:** pick the speed for the time you arrive on each segment.
- **Model:** corrects a ratio, defaults to 1.0.
- **Line to remember:** silence on a road is not the same as free flow.

:::depth Senior | A cache on rounded coordinates can lie | A 30% hit rate is worth little if the cached answer started a kilometre away.
A six-character geohash cell is roughly 1.2 km by 0.6 km. Two riders in one cell can be on opposite sides of a river or a highway.

That error is small on a 40 minute airport run and enormous on a 3 minute pickup.

- Use finer cells, or snap both ends to road segments and cache on segment pairs.
- Cache only trips above a few kilometres.
- Keep the lifetime short, a few minutes, and include mode and departure slot in the key.
- Coalesce identical requests in flight, which helps at a stadium exit without serving anything old.

Measure the hit rate and the error of hits against fresh computations together. A higher hit rate bought with a worse answer is not a saving.

For example, two points 300 metres apart across a canal may share a cell, while the drive between them is 4 km over the nearest bridge. A cache keyed on the snapped road segments keeps them apart at once.
:::

:::depth Staff | Routing across regions | The graph is too big for one box, so decide where the cuts go.
Take the full graph as a few hundred gigabytes. Each router loads one region, which keeps memory bounded and restarts fast.

A cross-region trip needs an **overlay**: the boundary points of every region and precomputed travel times between them. A query searches the start region to its boundary, crosses the overlay, then searches the end region.

Customisable route planning already works this way, with nested cells. Long trips read the overlay, which every router can hold. Traffic updates only require recomputing the cells whose speeds changed, and then the overlay entries above them.

Pickups near a border are the awkward case. Give each region a margin of its neighbour's roads, so a two kilometre trip never needs two routers.

A small case: a trip leaves region A, crosses B and ends in C. Only A and C are searched road by road. B is crossed on overlay edges, so the cost barely grows with how far apart the two ends are.
:::

:::depth Senior | Quote P50 or P90? | The right number depends on what a wrong answer costs.
One number hides the spread. An airport trip with a P50 of 30 minutes may have a P90 of 50.

- **Matching and ranking:** use the median, since you are comparing candidates.
- **Rider promise:** a little above the median feels honest, because arriving early annoys nobody.
- **"Leave by" advice:** use P90, because missing a flight is expensive.

Train quantile models for P50 and P90 instead of adding a fixed margin. Then check calibration: about 90% of trips should finish within the P90 you quoted. If only 80% do, the range is too narrow, however good the median looks.

Do not add up segment P90s to get a route P90. Every road being slow at once is far rarer than one, so the sum overstates the range.

Store which number you showed. When a complaint arrives, you need to know whether the rider saw the median or a padded figure, and which model version produced it.
:::

:::depth Staff | Measuring accuracy without fooling yourself | Your training data is shaped by your own predictions.
Compare the ETA shown at request time with the real duration, not the last recomputed value, which is always close.

- Slice by city, hour, trip length and weather. A global average hides a broken city.
- Track bias as well as absolute error. Being consistently 2 minutes early is a different bug.
- Handle detours and stops: score the route actually driven, or filter those trips, and report how many you filtered.
- Cancelled trips never produce an actual time, so long ETAs are under-represented in training.

Before shipping a model, replay last week's requests through it in shadow and compare by slice. A better average with one city much worse should not ship.

A worked case: a model ships and median error improves from 11% to 10% overall. Broken down, airport trips moved from 9% to 15% because a new terminal road is missing from the graph. Only the slice shows it, and retraining would not fix it.
:::
