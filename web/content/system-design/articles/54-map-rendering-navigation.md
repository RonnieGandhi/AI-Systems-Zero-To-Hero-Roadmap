A map app is three systems sharing one screen: one ships pictures of the world, one finds shortest paths, and one learns how slow the roads are from the phones driving on them. Keep them apart and the problem becomes manageable.

> **The answer in 30 seconds.** Serve the map as versioned vector tiles from a CDN. Route on a preprocessed road graph held in memory, using a method that absorbs new road speeds quickly. Turn raw GPS into speeds per road segment with a stream processor. Let the phone run the turn-by-turn guidance.

## Functional requirements

1. Pan and zoom the map.
2. Search for places and addresses.
3. Route by car, bike or foot, obeying legal turns.
4. Guide turn by turn and reroute.
5. Work offline in downloaded areas.

**Out of scope:** collecting raw map data and matching riders with drivers. Accurate travel time in depth is the [ETA service](/system-design/problems/57-eta-calculation-service).

**Ask before designing:** is live traffic required, which travel modes matter, and must navigation keep working with no signal?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Tile latency | Under 200 ms at p99 | Prebuilt tiles on a CDN |
| Route latency | Under 1 second at p99 | A preprocessed graph in memory |
| Traffic freshness | About 1 minute old | Stream processing |
| Availability | 99.99%, guidance survives a lost signal | The phone holds the route |
| Scale | 300M daily users, 50M navigating at once | Three systems that scale apart |

## Capacity estimates

Take 2 million tile requests a second at 10 KB each, 100,000 route requests a second and one GPS point from each navigating phone every 5 seconds.

| Estimate | Working | So what |
|---|---|---|
| Tile traffic | 2M × 10 KB = 20 GB/s | A CDN. At 95% hits the origin sees 100,000/s and 1 GB/s |
| Tiles to prebuild | Zoom 0 to 14 is about 360M tiles, under 4 TB | Cheap enough to build them all |
| GPS points | 50M ÷ 5 s = 10M/s, 1 GB/s at 100 bytes | A partitioned log, not one insert per point |
| Route compute | 100,000/s × 5 ms = 500 busy cores | Few cores, but each needs a large graph in memory |

Say this aloud: **tiles are a CDN problem, GPS is a log problem and routing is a memory problem.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Road segment (truth) | Shape, one-way, turn bans, closures | Stable ID, spatial index |
| Routing graph | Cells and shortcuts for one region | Region and graph version |
| Map tile | Vector shapes for one square | `version/z/x/y` |
| Segment speed | Live speed and usual speed | Segment ID, weekday, hour |
| Navigation session | The route and the segments ahead | Session ID, and by segment |
| Place | Name, address, location | Text and location search |

```
Road database (PostGIS, the truth)
  segments    id, geom, from_node, to_node, class, oneway, speed_limit
              GiST index on geom
  turn_rules  from_segment, via_node, to_segment, rule
  closures    segment_id, starts_at, ends_at

Object storage (immutable, per build)
  tiles/{version}/{z}/{x}/{y}.mvt
  graphs/{version}/{region}

Fast state
  speed:{segment}   kph, vehicles, measured_at        expires in 120 s
  usual speed       (segment, weekday, hour), built by a batch job
  watch:{segment}   navigation sessions about to use it
```

Segment IDs must stay stable between map builds. Traffic history is keyed by them, so renumbering on each build throws your history away.

## API design

```
GET  /tiles/{version}/{z}/{x}/{y}.mvt
GET  /v1/places/search?q=&lat=&lng=
POST /v1/routes      {origin, destination, mode, avoid}
     -> {routes: [{polyline, steps, seconds, traffic: live|usual}], graphVersion}
POST /v1/telemetry   [{time, lat, lng, speed, heading}]
```

Telemetry is sent in batches under an anonymous trip ID. Losing a few points is harmless, so the call never blocks guidance.

## High-level design

### Which routing method?

| | Dijkstra or A* on raw roads | Contraction Hierarchies | Customisable route planning |
|---|---|---|---|
| Query on a continent | Seconds | About a millisecond or less | A few milliseconds |
| Preprocessing | None | Slow | Slow once, for the road layout |
| New traffic speeds | Used at once | Shortcuts must be rebuilt | Cell weights recomputed in seconds |
| Choose it for | City-sized graphs | Speeds that rarely change | Live traffic |

**My advice:** customisable route planning, also called multi-level Dijkstra. It splits the preprocessing: cut the road network into cells once, then cheaply recompute the shortcuts across each cell when speeds change. If live traffic is out of scope, use Contraction Hierarchies for the faster queries.

### Draw this

```board
group blue Map tiles: cdn tiles build
group green Routing: router speeds
group purple Traffic: log job

cdn [1,0] white: CDN | versioned tile URLs | 95% of requests end here
tiles [2,0] yellow: Tile storage | vector, zoom 0 to 14 | never overwritten
build [3,0] blue: Map build | new tiles and graphs | one version for both
phone [0,1] white: Phone | holds route and tiles | reroutes when off it
router [1,1] blue: Routing service | regional graph in memory | cells reweighted often
speeds [2,1] yellow: Segment speeds | live, 120 s expiry | usual speed as fallback
roads [3,1] green: Road database | truth for roads | plus closures feed
places [0,2] yellow: Place search | names and addresses | text + location index
log [1,2] purple: GPS log | keyed by trip ID
job [2,2] blue: Stream job | map matching | median each 60 s

phone -> cdn: tiles
cdn -> tiles: miss
build -> tiles
roads -> build
build ..> router: graph
phone -> router: route
phone -> places: search
speeds -> router
phone ..> log: GPS
log -> job
job -> speeds
```

Add one system at a time:

1. **The map:** tile files behind a CDN.
2. **Directions:** a road graph loaded into a routing service.
3. **Traffic:** phones send GPS and a stream job produces speeds.
4. **Change:** a build pipeline turns road data into new tiles and graphs.

### One drive, end to end

1. The driver types an address. Place search turns it into coordinates.
2. The router snaps both ends to roads and runs a query with the current speeds.
3. The phone receives the route and steps, and fetches tiles along the way from the CDN.
4. It follows its own position against the route and speaks each turn.
5. Every few seconds it adds GPS points to a batch and sends them.
6. The stream job matches those points to roads and updates segment speeds.
7. A segment ahead slows badly. The server finds the sessions about to use it, computes a better route and offers it.
8. In a tunnel the phone keeps guiding from what it already holds.

## Deep dives

### How are tiles stored and updated?

**The obvious approach** renders a picture of the map when asked. **It breaks** at 2 million requests a second, since drawing one tile costs far more than sending a file.

**Instead**, cut the world into squares and build them ahead. Zoom level `z` has `4^z` tiles, and a phone works out which it needs from its position alone:

```
x = floor( (lng + 180) / 360 × 2^z )
r = lat in radians
y = floor( (1 - ln(tan(r) + 1/cos(r)) / π) / 2 × 2^z )
```

Use **vector tiles**, which hold roads and shapes as data rather than images. The phone draws them, so it can rotate and restyle without asking again. Vector shapes stay sharp when magnified, so the app draws zoom 15 to 18 from zoom 14 data. Each extra stored level would have multiplied the tile count by four.

Put the map version in the URL. A published tile never changes, so caches keep it for as long as they like, and a new map is a new URL. Traffic colours are a separate overlay with a short TTL, so fresh traffic never invalidates the base map.

**The trap:** overwriting tiles at the same URL and purging the CDN. Phones then mix neighbours from different builds, and a road stops at a tile edge.

**What fails next:** a new version starts with a cold cache. Rebuild only changed tiles, copy or alias the rest, and move clients to the new version gradually.

> See [CDN](/system-design/core-concepts/16-cdn-and-edge-delivery) and [Object Storage and CDN](/system-design/technologies/object-storage-and-edge).

### How does routing stay fast when traffic changes?

Junctions and road segments form a graph weighted by travel time. To obey turn bans, treat each directed segment as a node and each legal turn as an edge. A banned turn then simply does not exist, and a slow left turn can carry its own cost.

**The obvious approach** runs Dijkstra per request. **It breaks** on a continent: it explores tens of millions of nodes outward in every direction, which takes many seconds for one driver.

**Instead**, do the heavy work in advance, in three stages:

| Stage | What it does | How often |
|---|---|---|
| Partition | Cut the graph into nested cells with few border roads | Per map build |
| Customise | For each cell, compute times between every pair of border points | When speeds change |
| Query | Search real roads near both ends, jump across cells elsewhere | Per request |

A cell with 30 border points stores about 900 times, and a query crosses it in one jump instead of walking thousands of streets. A speed change on one street touches only the cells that contain it. Car, bike and foot share the partition and each keeps its own weights.

Router processes apply speed updates to a new copy of the weights and swap it in atomically, so one query never mixes old and new numbers.

**What fails next:** the planet does not fit comfortably in one server. Give each router a region, and route long trips through a small top-level graph of border points. Replicate regions and keep spares warm, because loading a graph takes minutes. A router holding a graph is not stateless.

To begin a route, snap the start point to a nearby road using a [spatial index](/system-design/core-concepts/41-geospatial-indexing-geohash-quadtree-and-s2).

### How do GPS points become traffic?

```board
title: From GPS to speed
raw [0,0] white: GPS batches | keyed by trip ID
match [1,0] blue: Map matching | state per trip
agg [2,0] blue: Window per segment | 60 s, median | enough vehicles?
live [3,0] yellow: Live speed | 120 s expiry
usual [3,1] yellow: Usual speed | weekday and hour

raw -> match
match -> agg
agg -> live
usual !> live: fallback
```

**The obvious approach** snaps each point to the nearest road. **It breaks** because GPS is often off by 10 metres or more, so a car on a motorway appears to be on the street beside it, and that street suddenly reads 100 km/h.

**Instead:**

1. Phones send batches to Kafka, keyed by trip ID so each trip stays in order.
2. A Flink job **map-matches** each trace. A hidden Markov model picks the sequence of roads that makes physical sense, not the closest road to each point.
3. It works out the speed on each matched segment from distance travelled and time taken.
4. Every 60 seconds it takes the median per segment and writes it with a 120 second expiry.
5. Routers receive the changed segments and recompute the affected cells.

Publish a live speed only when several vehicles contributed. That improves accuracy and protects the lone driver. With no fresh data, fall back to the usual speed for that weekday and hour, and mark it as such.

**The trap:** a closed road sends no samples, so it falls back to its usual speed and looks wonderful. Closures need an incident feed that overrides speeds.

**What fails next:** the job falls behind. Speeds expire on their own, so routing degrades to usual speeds instead of serving old ones as live.

> More in [Stream Aggregation](/system-design/playbooks/event-time-and-aggregation) and [Flink](/system-design/technologies/flink-for-event-time-state).

### What does the phone do while you drive?

**The obvious approach** asks the server for guidance on every GPS fix. **It breaks** in the first tunnel, and even one fix every 5 seconds turns 50 million drivers into 10 million requests a second.

**Instead**, the phone holds the route, the instructions and the tiles along the way. In a tunnel it estimates position from its motion sensors. If several fixes in a row are more than about 50 m from the route, it reroutes, from downloaded road data if it has it and otherwise by asking the server.

Now the number that catches people. Rechecking all 50 million sessions once a minute for a better route is 830,000 calculations a second, eight times your whole routing load.

So keep an index from road segment to the sessions about to use it, and remove entries as cars pass. When a segment slows badly or closes, recheck only those sessions. Offer a new route only if it saves a meaningful amount, such as two minutes, so drivers are not bounced between two similar roads.

**What fails next:** a motorway closes and 100,000 sessions need a new route at once. Spread the work over time, nearest cars first. Do not send everyone down the same side street: add the diverted traffic to its expected load, or split drivers across alternatives.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| CDN miss storm | Some tiles load late | Origin shield, merged misses, magnify the parent tile |
| Router dies | One request retries | A warm replica of that region answers |
| Stream job stops | Estimates use usual speeds | Speeds expire, the job replays from the log |
| Bad map build | Wrong turns in one area | Switch back to the previous graph and tile version |
| Phone loses signal | Guidance continues | Buffered points are sent later, marked with their own time |

Test every build on a set of known routes before switching to it. A bad import that removes one bridge is otherwise found by drivers.

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Vector tiles | Small files, restyling, offline use | More drawing work on the phone |
| Versioned tile URLs | Long caching and clean rollback | A new version starts with a cold cache |
| Customisable route planning | New speeds in seconds | Slower queries than Contraction Hierarchies |
| Regional graphs in memory | Each router fits one machine | Long trips must be stitched |
| Guidance on the phone | Works through a lost signal | A local reroute ignores live traffic |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Run Dijkstra on the map" | Preprocess the graph, and say what live traffic does to that work |
| "Render map images for every zoom" | Vector tiles to zoom 14, magnified beyond |
| "Update the graph with traffic" | Recompute cell weights, not the whole preprocessing |
| "Snap each point to the closest road" | Match the whole trace |
| "Recalculate every active route regularly" | Recheck only the routes a change affects |
| "Routing servers are stateless" | They hold a large graph, so replicas take minutes to start |

**How deep to go:** with one to two years of experience, tiles on a CDN, a preprocessed graph and a traffic pipeline make a strong answer. Senior candidates explain how new speeds reach the router and how map versions roll out.

## 60-second recall

- **Tiles:** vector, versioned URL, CDN, built to zoom 14.
- **Routing:** cells preprocessed once, weights refreshed often, regions in memory.
- **Traffic:** Kafka, map matching, 60 second medians, then usual speeds.
- **Phone:** follows the route itself and reroutes when off it.
- **Reroute:** an index from segment to sessions, not a recheck of everyone.
- **Numbers:** 20 GB/s of tiles, 10M GPS points and 100,000 routes a second.
- **Line to remember:** no data is not the same as a clear road.

:::depth Senior | Why plain Contraction Hierarchies struggle with traffic | The shortcuts were built from weights that just changed.
Contraction removes less important nodes and adds shortcut edges that preserve shortest distances. Which shortcuts are needed depends on the weights. Change a motorway's speed and some are wrong or missing.

Customisable Contraction Hierarchies fix this by choosing the node order from the road layout alone, so only weights are recomputed. Customisable route planning gets the same split from a multi-level partition: each cell stores distances between its border points, and a changed road affects only the cells that contain it.

OSRM offers both plain Contraction Hierarchies and multi-level Dijkstra, for exactly this trade between query speed and update speed.

A way to say it in one breath: contraction is fast to query because it bakes the weights into its structure, and that same fact makes it slow to change. Customisable methods keep the structure free of weights and pay a few milliseconds per query for it.
:::

:::depth Senior | How map matching chooses a road | The right road belongs to the trace, not to a single point.
For each fix, take the few segments nearby as candidates. Score each by how close it is, and score each step between candidates by how well the driving distance agrees with the straight-line distance moved. The Viterbi algorithm finds the best sequence.

Jumping from the motorway to the side street would need a long detour through the next exit, so it scores badly even when the point is closer.

The cost is state for each trip and a short delay, because a later fix can change the answer for an earlier one. Partition by trip so one task holds that state. The matched segments then go to a second step partitioned by segment, where the median is taken.

A small case: three fixes sit 8 metres from the side street and 15 metres from the motorway, 140 metres apart along the road, one every 5 seconds. That is about 100 km/h with no exit in between, so the motorway wins despite being farther from each point.
:::

:::depth Staff | Leaving now, arriving later | A long route should not be priced with this minute's traffic.
A three hour drive reaches the city at a different time of day. Current speeds say little about the far end.

Time-dependent routing gives each edge a speed curve and reads it at the expected arrival time. It is more accurate and much harder to preprocess. A practical middle ground finds a few candidate routes with current weights, then prices each by walking it in order, blending from live speeds near the start to historical speeds further out.

For example, live data might count fully for the first 15 minutes of the drive and fade out by the end of the first hour. Tune that window against completed trips rather than guessing.

Check it against reality. Compare the time shown at departure with the time taken, split by trip length, because errors in this blend show up on long trips first. If long trips run late in the evening peak, the usual-speed curves are too optimistic.
:::

:::depth Staff | Offline regions | You are shipping a small copy of the backend to a phone.
A downloaded area needs tiles, a road graph and a place index, all built from the same map version. Package them per region and send updates as differences instead of full downloads.

The phone should receive a graph that is already preprocessed, because building one there is too costly. It has no live traffic and should say so.

Packs stay installed for months. Keep the app able to read older formats, and ask users to refresh when road changes make an old pack unreliable. Privacy improves too: a route computed on the phone never leaves it.

For example, if 2% of a region's tiles changed since the installed version, a difference download is a small fraction of the full pack. Apply it to a copy and switch only when it completes, so a dropped connection never leaves a half-updated map.
:::

:::depth Staff | When everyone asks for the same cold tiles | A new release or a big event turns misses into a wave.
Many CDN edges can miss the same tile at once. Put an origin shield between the edges and storage, so one request fills them all, and merge concurrent misses into a single render.

For tiles rendered on demand, serve the previous copy while refreshing. If the renderer is overloaded, magnify the parent tile. A less detailed map beats a grey square for someone who is driving.

Warm the busiest cities before a release rather than after the first complaints. Request logs from the previous version tell you which tiles those are, usually a small fraction of the total.

In numbers: at 2 million requests a second, dropping the hit rate from 95% to 80% raises origin traffic from 100,000 to 400,000 requests a second. A release that changes every URL can push it lower still, which is why rollout is gradual.
:::
