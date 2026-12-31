"Find drivers within 3 km" sounds like an ordinary query. It is not, because a database index orders keys in one dimension and nearness has two. The trick is to turn the map into cells with IDs, look up a few cells, then measure exact distances.

> **The answer in 30 seconds.** Convert each point to a cell ID (geohash, H3 or S2). To search, compute every cell that could touch the circle, read those cells, filter by exact distance and sort. Use Redis or an in-memory grid for moving objects, and PostGIS for shapes such as delivery zones. Never read only the cell you are standing in.

## Why it matters

A composite B-tree on `(lat, lng)` can narrow latitude to a band. It cannot order that band by distance, so it still walks every row in the band and filters on longitude. Two separate indexes give two long strips that must be intersected.

A band 10 km tall spans `10 / 111 ≈ 0.09°`, about 0.05% of all latitudes. Even spread evenly, 200 million rows put about 100,000 rows in that band. Real places cluster in cities, so it is usually worse.

With cells, work follows the number of cells you touch and how dense they are, not the size of the table. You need this for [ride hailing](/system-design/problems/19-ride-hailing-uber), [proximity search](/system-design/problems/20-proximity-server), food delivery, geofences and maps.

## How it works

### The query recipe

```board
title: Nearby search with cells
group green Read path: query encode cover fetch exact top

query [0,0] white: Query | lat, lng, radius 3 km
encode [1,0] white: Encode | home cell 9q8yy
cover [2,0] white: Cover | home + 8 neighbours
fetch [2,1] yellow: Cell index | ids per cell
exact [1,1] white: Exact distance | haversine, d <= 3 km
top [0,1] green: Sort and cut | top 20

query -> encode
encode -> cover
cover -> fetch: 9 lookups
fetch -> exact
exact -> top
```

```ts
function nearby(center: LatLng, radiusKm: number, limit: number): Place[] {
  const covering = boundedCovering(center, radiusKm); // never the home cell only
  const candidates = covering.flatMap((cell) => index.get(cell) ?? []);
  return candidates
    .map((place) => ({ place, km: haversineKm(center, place) }))
    .filter((hit) => hit.km <= radiusKm)
    .sort((a, b) => a.km - b.km)
    .slice(0, limit)
    .map((hit) => hit.place);
}
```

The cells give you **candidates**, not the answer. Corners of cells lie outside your circle, so exact filtering is mandatory, and so is a complete covering.

### Geohash

A geohash halves the longitude range and the latitude range in turns, longitude first, and writes one bit per split. Every five bits become one base-32 character from `0123456789bcdefghjkmnpqrstuvwxyz`. Each added character makes the cell 32 times smaller.

| Length | Bits | Width x height at the equator | Typical use |
|---|---|---|---|
| 3 | 15 | 156 x 156 km | Large region |
| 4 | 20 | 39 x 19.5 km | Metro area, shard prefix |
| 5 | 25 | 4.9 x 4.9 km | District search |
| 6 | 30 | 1.2 x 0.6 km | Walking distance, ETA cache key |
| 7 | 35 | 153 x 153 m | Street |
| 8 | 40 | 38 x 19 m | Building |
| 9 | 45 | 4.8 x 4.8 m | Doorway, parking space |

Width shrinks with `cos(latitude)`. In San Francisco a length-5 cell is about 3.9 km wide and 4.9 km tall. At the equator, even lengths give a 2:1 rectangle and odd lengths are close to square.

The home cell for central San Francisco and its eight neighbours:

```
            west       home        east
north      9q8zj      9q8zn       9q8zp
           9q8yv     [9q8yy]      9q8yz
south      9q8yt      9q8yw       9q8yx
```

**A shared prefix means containment.** A point in `9q8yy` is also inside `9q8y`, so a prefix is one contiguous range in a sorted store.

**The reverse is false.** Two points 40 m apart can sit on opposite sides of a cell edge. At latitude 37.77°, longitudes −0.0001° and +0.0001° are about 18 m apart across the prime meridian, and their hashes differ from the very first bit. So query the neighbours too, using a library that handles edges and the antimeridian.

### Choosing the cell size

For the simple "home plus eight neighbours" search, pick the finest level whose **shorter edge at your latitude is still at least the radius**. Then a circle of that radius, centred anywhere in the home cell, stays inside the nine cells.

A 3 km search in San Francisco with length 5:

```
block of 9 cells       11.6 km x 14.7 km   ≈ 170 km²
circle of radius 3 km                      ≈  28 km²
share of candidates kept                   ≈  17%     (at even density)

length 6 instead       9 x 11 = 99 cells   ≈  58 km²,  about 48% kept
```

Finer cells waste fewer candidates and cost more lookups. A 5 km radius is wider than a length-5 cell there, so nine cells are not enough: use a larger computed covering, which at length 6 means well over a hundred cells.

For **k nearest**, stopping as soon as you have k results is wrong, because a closer point can sit in a cell you have not read. Track the distance of the k-th best so far and keep expanding until every unread region is farther than that. Cap cells, candidates and time.

### Exact distance

```ts
function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
```

San Francisco (37.7749, −122.4194) to Oakland (37.8044, −122.2712) comes to about 13.4 km. The sphere model is off by a fraction of a percent, which rarely matters for ranking. At city scale, flat distance with longitude scaled by `cos(latitude)` is cheaper and good enough.

Straight-line distance is not travel time. A driver 500 m away across a river may be ten minutes out. Shortlist by cells, then rank by routing estimate.

## Choosing and trade-offs

| Structure | How it divides space | Adapts to density | Earns its place when |
|---|---|---|---|
| Geohash | Alternating bit splits, base-32 string | No, fixed size per length | You want prefix scans in a B-tree, Redis grids, simple sharding |
| Quadtree | Split a square into four when it is full | Yes | In-memory catalogue with very uneven density |
| S2 | Six cube faces, recursive quarters, 64 bit IDs | Mixed levels per covering | Global data, polygons, contiguous ID range scans |
| H3 | Hexagons plus 12 pentagons, resolutions 0 to 15 | Fixed resolution per use | Neighbour expansion, supply and demand maps |
| R-tree | Balanced tree of bounding boxes | Yes | Points, lines and polygons in PostGIS |

**Quadtree.** Split a leaf when it passes, say, 100 points. Downtown gets deep and oceans stay shallow. Thirteen halvings of a 40,075 km world give cells about 4.9 km wide. With 200 million points that is at least two million leaves, kept in memory, with real machinery for rebuilds and updates.

**S2.** Average cell area at level `k` is `510M / (6 x 4^k)` km². IDs follow a Hilbert curve, which keeps neighbours close in ID order better than a geohash's Z-order, and a parent's ID range contains all its children. So a polygon or circle becomes a bounded set of range scans at mixed levels.

**H3.** A hexagon's six neighbours are all the same distance away, while a square's diagonal neighbours are 1.41 times farther. A ring of radius `k` around a cell holds `3k² + 3k + 1` cells: 7, 19 and 37 for k = 1, 2, 3. Parents do not contain their children exactly, so never use a parent index as a strict containment test.

| H3 resolution | Average area | Rough edge | Typical use |
|---|---|---|---|
| 7 | 5.16 km² | 1.2 to 1.4 km | Dispatch zones, surge |
| 8 | 0.74 km² | about 500 m | Coarse matching |
| 9 | 0.105 km² | about 200 m | Dense driver matching |
| 10 | 0.015 km² | about 70 m | Very dense areas |

**R-tree.** Each node stores the box around its children. Boxes can overlap, so a search may follow several branches. PostGIS uses this through GiST for real shapes. It gives no easy distributed shard key and costs more on every write. For a geofence, find polygons whose box holds the point, then run a point-in-polygon test.

| Workload | Start with | Why |
|---|---|---|
| Millions of moving drivers | H3 or geohash sets, or Redis GEO | Cheap in-memory moves |
| Static places | Geohash column or in-memory quadtree | Read optimised |
| Surge heatmaps | H3 | Similar areas, uniform neighbours |
| Delivery zones, geofences | PostGIS or S2 coverings | Shapes have extent |
| Cache keys for nearby points | Geohash or H3 | Many coordinates share one result |
| A few thousand stations | PostGIS, Redis GEO or a scan | A custom grid is not justified |

See [indexing](/system-design/core-concepts/10-indexing-and-query-optimization) for why key order decides what an index can do.

### How real designs use it

| Design | Spatial choice |
|---|---|
| [Ride hailing](/system-design/problems/19-ride-hailing-uber) | H3 resolution 9 in Redis, ring expansion, resolution 7 surge totals, ETA ranks the finalists |
| [Proximity server](/system-design/problems/20-proximity-server) | Geohash for static places, Redis GEO for moving friends |
| [Food delivery](/system-design/problems/21-food-delivery) | Redis GEO per city, H3 resolution 7 dispatch partitions |
| [Geofencing](/system-design/problems/55-geofencing-service) | R-tree over polygon boxes, then point-in-polygon |
| [Map rendering](/system-design/problems/54-map-rendering-navigation) | A z/x/y tile pyramid (a quadtree), H3 partitions for telemetry |
| [ETA calculation](/system-design/problems/57-eta-calculation-service) | Geohash 6 cache keys, H3 cell-to-cell matrix |
| [Vehicle tracking](/system-design/problems/58-realtime-vehicle-tracking) | Geohash-scoped channels per map viewport |
| [Check-ins](/system-design/problems/56-foursquare-checkins) | Geo search for discovery, exact distance to validate a check-in |
| [Bike sharing](/system-design/problems/59-bike-sharing-system) | PostGIS or one small Redis GEO set for about 5,000 stations |

## Failure modes

### Moving objects in a disk index

Two million drivers reporting every four seconds is 500,000 updates a second, 43.2 billion a day, about 4.3 TB at 100 bytes each. Each position is obsolete seconds later. Writing all of them through a disk B-tree buys random writes and log volume for data nobody reads again.

Keep the **latest** position in memory. Two million records of 64 bytes is about 128 MB before index overhead. Send history to a log such as [Kafka](/system-design/technologies/kafka-as-replayable-log) and batch it into a partitioned store, away from the matching path.

```redis
GEOADD drivers:sf -122.4194 37.7749 driver_42
ZADD drivers:sf:seen {now_epoch} driver_42
GEOSEARCH drivers:sf FROMLONLAT -122.4194 37.7749 BYRADIUS 3 km ASC COUNT 20 WITHDIST

# a sweeper removes drivers that have gone silent
ZRANGEBYSCORE drivers:sf:seen -inf {cutoff_epoch}
ZREM drivers:sf driver_42
ZREM drivers:sf:seen driver_42
```

Members of a sorted set cannot expire on their own, so pair the geo set with a last-seen set and a sweeper. Ignore updates with an older sequence number, or a delayed ping moves a driver backwards. `GEOSEARCH` covers and filters for you, but with `COUNT` and no `ANY` it still examines and sorts everything in the radius, so a small count does not make a huge radius cheap. [Redis as derived state](/system-design/technologies/redis-as-derived-state) covers the wider pattern.

### Hot cells

Sharding by prefix keeps neighbours together, so a query touches one or a few shards. It also puts a whole stadium crowd on one of them. Hashing each cell spreads load and makes a ring query fan out.

| Symptom | Cause | Response |
|---|---|---|
| A nearby point is missed | Home cell only, or a short ring | Computed covering, test borders |
| Slow tail | Cells too big, runaway ring growth | Level from radius, caps on cells and candidates |
| One hot city shard | Locality concentrates traffic | Split into child cells, add read replicas, slow down updates |
| Ghost driver | App died, or a late ping | Expire by last seen, check sequence |

A geohash cell splits into 32 children and a quadtree leaf into 4. Split along boundaries your queries already understand. Salting a hot cell as `cell + hash(id) mod 4` balances writes and makes every read merge four keys. See [sharding and partitioning](/system-design/core-concepts/09-sharding-and-partitioning).

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Index latitude and longitude" | A B-tree cannot order by 2D distance, use cells |
| "Query the user's geohash" | The home cell and its covering |
| "Same prefix means nearby, so different means far" | Only the first half is true |
| "Store every ping in PostGIS" | Latest position in memory, history through a log |
| "Nearest by distance wins" | Shortlist by distance, rank by ETA |
| "Build a custom quadtree service" | State the size first, a scan or Redis may do |

## 60-second recall

- **Problem:** B-trees are one dimensional.
- **Recipe:** encode, cover, fetch, exact filter, sort.
- **Geohash:** prefix means containment, edges break the converse.
- **H3:** uniform neighbours. **S2:** regions and ranges. **R-tree:** shapes.
- **Cell size:** shorter edge at least the radius for one ring.
- **Moving data:** memory for now, log for history.
- **Line to remember:** cells find candidates, maths decides.

:::depth Senior | How many candidates a query really reads | Density, not database size, sets the latency.
Take 10,000 drivers spread over a 500 km² city, so 20 per km² on average. A 3 km search with nine length-5 cells at San Francisco's latitude reads 170 km², about 3,400 candidates, to keep about 560. At 1,000 searches a second that is 3.4 million distance calculations a second. Haversine is cheap, but moving 3,400 records from a cache per query is not free.

Now apply real clustering: a downtown with 10 times the average density gives 34,000 candidates for one query, and you wanted 20.

Two fixes. Search **inside out**: read the home cell and one ring of small cells, and widen only if fewer than 20 eligible drivers appear. Dense areas then stop early and sparse areas do the extra work they need. And move the cheap filters before the distance calculation, for example by keeping separate sets for available drivers per vehicle type, so busy drivers are never read at all.

Monitor candidates per query at p99, not only latency. It tells you the cell size is wrong before users do.
:::

:::depth Senior | A driver crossing a cell boundary | Moving between cells is two writes, and readers can see the gap.
With your own cell sets (not Redis GEO), a move means removing the driver from the old cell and adding to the new one. A reader between the two steps sees the driver twice or not at all. A crash between them leaves a ghost in the old cell forever.

```
driver:42 → {cell: C1, seq: 880, lat, lng}
cell:C1   → {42, ...}
```

Do the move in one atomic script: check that the sequence is newer, remove from the old cell, add to the new, store the record. Atomic scripts need both keys on one node, so shard by city or a coarse parent cell, not by the fine cell. Drivers crossing a shard boundary then need a different rule: add to the new shard first, remove from the old after, and let readers deduplicate by driver ID. A short double appearance is harmless, while a disappearance loses a match.

A driver idling on a boundary can flap between cells on GPS noise. Only move them after they are clearly inside the new cell.
:::

:::depth Staff | Sharding a global location service | The shard key decides whether a query stays in one place.
Shard by city and a search stays on one node. It fails in two places: a city too big for one node, and a user near a border whose circle covers two cities.

| Key | Query | Weakness |
|---|---|---|
| City | One shard almost always | Uneven sizes, borders |
| Coarse cell prefix | One to four shards | Hot prefixes need splitting |
| Hash of fine cell | Fans out across many shards | Even load, high tail latency |

A practical design uses a directory from coarse cell to shard. A dense coarse cell is split into children, and only its entry changes. The query computes its covering, groups cells by shard and calls each shard once.

During a split, location writes must reach the new owner while old readers still ask the old one. Because positions refresh every few seconds, you have an unusually easy migration: write to both for a minute, then switch reads and drop the old copy. There is nothing to backfill, since live state rebuilds itself from the next pings. Say that. It is the reason to keep live positions disposable and history elsewhere.
:::
