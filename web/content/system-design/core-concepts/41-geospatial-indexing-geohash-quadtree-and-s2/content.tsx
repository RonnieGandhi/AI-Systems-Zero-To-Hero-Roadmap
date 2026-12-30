import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, Formula } from "@/content/components";
import Link from "@/components/link";

export const title = "Geospatial Indexing: Geohash, Quadtree, S2 and H3";
export const summary = "Spatial cells turn nearby-point queries into a bounded set of key or range lookups, followed by exact distance filtering. Geohash, quadtrees, S2, H3, and R-trees make different tradeoffs in coverage, density adaptivity, polygon support, and sharding.";

const tableStructures = [
  { structure: "Geohash", representation: "Interleaved longitude/latitude bits encoded as a base-32 string; Z-order cells", adaptive: "Fixed size per length", strength: "Prefix range scans in a B-tree, Redis-compatible grids, simple prefix sharding" },
  { structure: "Quadtree", representation: "Recursive square quarters, split when a leaf exceeds a threshold", adaptive: "Deep in dense areas, shallow in sparse areas", strength: "In-memory catalogs with highly uneven density" },
  { structure: "S2", representation: "Six cube faces recursively subdivided; 64-bit Hilbert-ordered cell IDs", adaptive: "Mixed-level coverings per region/query", strength: "Global regions, polygons, contiguous ID-range scans" },
  { structure: "H3", representation: "Mostly hexagons plus 12 pentagons, resolutions 0–15", adaptive: "Fixed resolution per lookup/aggregation", strength: "Uniform neighbors, k-rings, supply/demand and heatmap aggregation" },
  { structure: "R-tree", representation: "Balanced tree of possibly overlapping bounding rectangles", adaptive: "Follows object extents and density", strength: "Points, lines, and polygons in PostGIS/GiST and other spatial databases" },
];

const tableGeohash = [
  { length: "3", bits: "15", size: "156 km × 156 km", use: "Large region" },
  { length: "4", bits: "20", size: "39 km × 19.5 km", use: "Metro/coarse shard prefix" },
  { length: "5", bits: "25", size: "4.9 km × 4.9 km", use: "District search" },
  { length: "6", bits: "30", size: "1.2 km × 0.6 km", use: "Walking distance and ETA cache keys" },
  { length: "7", bits: "35", size: "153 m × 153 m", use: "Street level" },
  { length: "8", bits: "40", size: "38 m × 19 m", use: "Building level" },
  { length: "9", bits: "45", size: "4.8 m × 4.8 m", use: "Doorway/parking-space level" },
];

const tableH3 = [
  { resolution: "7", area: "≈5.16 km²", edge: "≈1.22 km", use: "Dispatch, surge, traffic aggregation" },
  { resolution: "8", area: "≈0.74 km²", edge: "≈461 m", use: "Coarse urban matching/tracking" },
  { resolution: "9", area: "≈0.105 km²", edge: "≈174 m", use: "Dense driver matching and cell-to-cell ETA matrices" },
  { resolution: "10", area: "≈0.015 km²", edge: "≈65.9 m", use: "Fine-grained dense-area partitioning" },
];

const tableApplications = [
  { design: <Link prefetch={false} href="/system-design/problems/19-ride-hailing-uber" className="content-internal-link">Ride-Hailing</Link>, structure: "H3 resolution 9 in Redis, k-ring expansion, resolution 7 surge aggregates", reason: "Uniform neighbors suit expansion; routing ETA, not cell distance, ranks final candidates." },
  { design: <Link prefetch={false} href="/system-design/problems/20-proximity-server" className="content-internal-link">Proximity Server</Link>, structure: "Geohash for static places and city/prefix-sharded Redis GEO for moving friends", reason: "Read-heavy catalog and high-churn live positions have different storage needs." },
  { design: <Link prefetch={false} href="/system-design/problems/21-food-delivery" className="content-internal-link">Food Delivery</Link>, structure: "Redis GEO by city and H3 resolution 7 dispatch partitions", reason: "A zone can own ordered assignment while spatial cells constrain candidates." },
  { design: <Link prefetch={false} href="/system-design/problems/55-geofencing-service" className="content-internal-link">Geofencing</Link>, structure: "R-tree over polygon bounding boxes, then point-in-polygon", reason: "Point-cell membership alone cannot evaluate arbitrary fence shapes." },
  { design: <Link prefetch={false} href="/system-design/problems/54-map-rendering-navigation" className="content-internal-link">Map Rendering and Navigation</Link>, structure: "z/x/y tile pyramid and H3-partitioned telemetry", reason: "Map tiles are quadtree-shaped; spatial partitioning spreads dense traffic." },
  { design: <Link prefetch={false} href="/system-design/problems/57-eta-calculation-service" className="content-internal-link">ETA Calculation</Link>, structure: "Geohash length 6 cache keys and H3 resolution 9 cell-to-cell ETA matrix", reason: "Quantization converts near-identical points into shared cache entries." },
  { design: <Link prefetch={false} href="/system-design/problems/58-realtime-vehicle-tracking" className="content-internal-link">Vehicle Tracking</Link>, structure: "Geohash-scoped viewport channels", reason: "Subscribers receive only relevant geographic fan-out." },
  { design: <Link prefetch={false} href="/system-design/problems/56-foursquare-checkins" className="content-internal-link">Foursquare Check-ins</Link>, structure: "PostGIS administration, Elasticsearch geo search, exact haversine check-in validation", reason: "Search and anti-spoof validation are different responsibilities." },
  { design: <Link prefetch={false} href="/system-design/problems/59-bike-sharing-system" className="content-internal-link">Bike Sharing</Link>, structure: "PostGIS GiST or a small Redis GEO set", reason: "About 5,000 fixed stations do not justify a custom distributed grid." },
];

export const content: ConceptContent = {
  slug: "41-geospatial-indexing-geohash-quadtree-and-s2",
  title,
  summary,
  order: 41,
  sections: [
    {
      type: "section-1",
      title: "1. A latitude/longitude B-tree has the wrong ordering",
      icon: "🗺️",
      content: (
        <div className="stack-md">
          <p>A composite B-tree on <code>(lat, lng)</code> can narrow latitude to a band, but it cannot order that band by distance to the query. It still scans every matching latitude row and filters longitude. Two independent indexes produce two enormous strips that must be intersected.</p>
          <p>A 10 km-tall latitude band spans about <code>10 / 111 = 0.09°</code>, roughly 0.05% of the global latitude range. Even under an unrealistic uniform distribution, 200 million rows put about 100,000 rows in that band. Real cities are clustered, so selectivity is often worse. Nearness in two dimensions has no single one-dimensional ordering that a conventional composite key can exploit.</p>
          <p>Spatial indexing changes the key. Quantize a point to a cell ID, retrieve a covering set of cells with key/range lookups, then compute exact distance on the candidates. Work follows the cells touched and local density instead of total table size.</p>
          <CodeBlock language="typescript" code={`function nearby(center: LatLng, radiusKm: number, limit: number): Place[] {
  const covering = boundedCovering(center, radiusKm); // never assume home cell only
  const candidates = covering.flatMap((cell) => index.get(cell) ?? []);
  return candidates
    .map((place) => ({ place, km: haversineKm(center, place) }))
    .filter((hit) => hit.km <= radiusKm)
    .sort((a, b) => a.km - b.km)
    .slice(0, limit)
    .map((hit) => hit.place);
}`} />
          <p>The cell index supplies candidates, not the final answer. Rectangle/hexagon corners can lie outside the requested circle, and two nearby points across a cell boundary can have no common geohash prefix. Exact geometry and a complete covering are both mandatory.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Geohash prefixes mean containment, not proximity",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>A geohash alternately halves longitude and latitude ranges and records one bit per split, longitude first. Every five bits become one base-32 character using <code>0123456789bcdefghjkmnpqrstuvwxyz</code>. Each character adds five bits and reduces cell area by a factor of 32.</p>
          <ContentTable headers={["Length", "Bits", "Approximate width × height", "Typical scale"]} rows={tableGeohash} />
          <p>These dimensions are equatorial approximations. Longitude width shrinks with <code>cos(latitude)</code>; at San Francisco a length-5 cell is about 3.9 km wide and 4.9 km tall. Even lengths allocate equal bits to both axes and produce a 2:1 width/height ratio; odd lengths give longitude one extra bit and are closer to square.</p>
          <p>If a point has hash <code>9q8yy</code>, it lies inside <code>9q8y</code>. That makes a prefix a contiguous range in a sorted key store. The converse—“nearby points share a prefix”—is false. At latitude 37.7749°, longitudes −0.0001° and +0.0001° are about 18 m apart but sit across the prime meridian; their first longitude bits differ, so their hashes diverge immediately.</p>
          <p>Therefore never query only the home prefix. Use a neighbor/covering algorithm that handles cell edges, the antimeridian, and latitude-dependent dimensions. Redis GEO&apos;s geohash implementation also has a practical latitude limit around ±85.05°, irrelevant for ordinary city workloads but important for a global API.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Cell size controls reads, over-fetch, and stopping safety",
      icon: "📏",
      content: (
        <div className="stack-md">
          <p>For a simple home-cell-plus-eight-neighbors scheme, choose the coarsest level whose <strong>shorter edge at the query latitude is at least the radius</strong>. A radius-<code>r</code> circle around any point in the home cell then stays within the adjacent ring. If the radius exceeds that shorter edge, one ring is not guaranteed to cover it.</p>
          <p>A 5 km search at San Francisco illustrates the tradeoff. A length-5 cell is only about 3.9 km wide, so eight neighbors are insufficient; use a larger verified covering. Length-6 cells are about 1.2 × 0.6 km at the equator and narrower locally, so covering the same region may require roughly 140 cells. Fine cells reduce candidate over-fetch but multiply key lookups.</p>
          <p>For k-nearest search, stopping after an arbitrary ring is unsafe. Dense far cells can hide a sparse adjacent ring. A defensible expansion maintains the kth-best exact distance found so far and continues until the minimum possible distance from the query to every unexamined region exceeds that bound. Cap covering cells, candidate count, and query time; monitor p99 candidates per query.</p>
          <p>Redis <code>GEOSEARCH BYRADIUS</code> performs cell covering and exact filtering for you. With <code>COUNT</code> but without <code>ANY</code>, it can still inspect and sort every member inside the radius, so a tiny count does not make an enormous radius cheap.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Five structures solve different spatial problems",
      icon: "🔷",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Structure", "Representation", "Density adaptation", "Where it earns its place"]} rows={tableStructures} />
          <h3>Quadtrees follow density</h3>
          <p>Split a leaf into four quadrants when it exceeds a threshold such as 100 points. Downtown becomes deep while oceans stay shallow. From a 40,075 km-wide world, 13 halvings produce cells about 4.9 km wide; dense districts keep splitting. With 200 million points and threshold 100, there are at least roughly two million leaves, so this is a memory-resident index suited to read-heavy catalogs with rebuild and update machinery.</p>
          <h3>S2 supplies mixed-level region coverings</h3>
          <p>S2 projects Earth onto six cube faces and recursively quarters them. Average area at level <code>k</code> is <code>510M / (6 × 4^k) km²</code>. Hilbert ordering preserves locality better than large Z-order jumps, and a parent ID range contains its descendants. A polygon or circle can therefore become a bounded set of mixed-level ID-range scans. It is especially useful for global data and region geometry.</p>
          <h3>H3 makes neighborhoods uniform</h3>
          <p>A hexagon&apos;s edge neighbors are equidistant; square diagonal neighbors are <Formula inline>{String.raw`\sqrt2`}</Formula> times farther than edge neighbors. An H3 k-ring contains <Formula inline>{String.raw`3k^2+3k+1`}</Formula> cells: 7, 19, and 37 for k=1,2,3. Similar areas and uniform adjacency suit aggregation and expansion. H3 hierarchy is approximate—a child is not exactly contained in its parent—so do not use parent indices as a strict containment proof.</p>
          <ContentTable headers={["H3 resolution", "Average area", "Average edge", "Typical use"]} rows={tableH3} />
          <h3>R-trees index extent, not just position</h3>
          <p>R-tree nodes hold child bounding boxes; overlapping boxes can require exploring multiple branches. PostGIS GiST uses this family to index polygons and lines as well as points. It adapts to data and handles geometry predicates inside the database, but does not provide a trivial distributed shard key and pays index-maintenance cost on writes.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Exact distance is cheap on a bounded candidate set",
      icon: "🌐",
      content: (
        <div className="stack-md">
          <Formula>{String.raw`a=\sin^2\left(\frac{\Delta\mathrm{lat}}2\right)+\cos(\mathrm{lat}_1)\cos(\mathrm{lat}_2)\sin^2\left(\frac{\Delta\mathrm{lng}}2\right)`}</Formula>
          <Formula>{String.raw`d=2R\arcsin(\sqrt a),\qquad R=6{,}371\ \mathrm{km}`}</Formula>
          <CodeBlock language="typescript" code={`function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}`} />
          <p>For San Francisco (37.7749, −122.4194) to Oakland (37.8044, −122.2712), the coordinate deltas are about 0.000515 and 0.002587 radians. The resulting haversine distance is about 13.4 km.</p>
          <p>The spherical model can differ from ellipsoidal distance by a fraction of a percent, usually irrelevant for nearby ranking. At city scale, scaling longitude by <code>cos(latitude)</code> and using planar distance is cheaper and adequate; haversine remains robust for long distances and antimeridian crossing. Routing ETA is a different metric: a spatially nearest driver need not have the shortest road time, so compute cell shortlist first and ETA ranking second.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Moving positions do not belong in a disk write-heavy index",
      icon: "📍",
      content: (
        <div className="stack-md">
          <p>Two million active drivers pinging every four seconds generate 500K updates/s and 43.2 billion pings/day—about 4.3 TB/day at 100 bytes each. Every update makes the previous position obsolete within seconds. Running all of them through a disk B-tree/PostGIS index buys random writes, WAL, and index maintenance for state nobody will read again.</p>
          <p>Keep latest availability in memory: H3/geohash sets, an in-process grid, or Redis GEO per city. Two million 64-byte live records are roughly 128 MB before indexing overhead. Send history to Kafka and batch it into a time-series/partitioned store off the matching path. A ping within the same cell can update only coordinates and last-seen time.</p>
          <CodeBlock language="redis" code={`GEOADD drivers:sf -122.4194 37.7749 driver_42
ZADD drivers:sf:seen {now_epoch} driver_42
GEOSEARCH drivers:sf FROMLONLAT -122.4194 37.7749 BYRADIUS 3 km ASC COUNT 20 WITHDIST

# periodic sweeper removes members silent beyond the cutoff
ZRANGEBYSCORE drivers:sf:seen -inf {cutoff_epoch}
ZREM drivers:sf driver_42
ZREM drivers:sf:seen driver_42`} />
          <p>Sorted-set members cannot have independent Redis TTLs. Pair GEO with a last-seen sorted set and sweeper, or rotate expiring time-bucket keys. Ignore an update whose sequence is older than the stored position so delayed telemetry cannot move a driver backward.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Prefix sharding preserves locality and concentrates cities",
      icon: "🔥",
      content: (
        <div className="stack-md">
          <p>Range/prefix sharding keeps neighboring cells together, so a nearby query can touch one or a few shards. It also concentrates a stadium or downtown rush on one prefix. Hashing each cell distributes load but makes a ring query fan out to many shards. Choose based on query shape and have a hot-prefix split plan.</p>
          <ContentTable headers={["Symptom", "Mechanism", "Response"]} rows={[
            { symptom: "Missed nearby point", mechanism: "Home-cell-only query or incomplete ring at a cell edge", response: "Compute a verified covering and exact-filter; test borders and antimeridian." },
            { symptom: "Huge query tail", mechanism: "Cells too large, runaway k-ring expansion, or unbounded candidate sorting", response: "Choose level from radius, bound cells/candidates/time, and use a safe stopping bound." },
            { symptom: "Hot city prefix", mechanism: "Spatial locality concentrates reads and writes", response: "Split to children, hash/salt subkeys with read merge, replicate reads, reduce update frequency." },
            { symptom: "Ghost driver", mechanism: "App crash leaves a live member; delayed ping rewrites newer state", response: "Expire by last-seen time and reject older per-vehicle sequence numbers." },
          ]} />
          <p>A geohash cell has 32 children and a quadtree leaf has four. Split along boundaries your queries understand; otherwise every query scatters. Salting a hot cell into <code>cell + hash(id) mod 4</code> balances writes but requires four read merges. The <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">partitioning primitive</Link> covers that tradeoff.</p>
        </div>
      ),
    },
    {
      type: "section-8",
      title: "8. Match the spatial structure to the object and workload",
      icon: "🧭",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Workload", "Starting point", "Why"]} rows={[
            { workload: "Millions of moving drivers/couriers", choice: "H3/geohash sets or Redis GEO", why: "Cheap in-memory moves and bounded nearby candidates." },
            { workload: "Static restaurant/place catalog", choice: "Geohash prefix column or in-memory quadtree", why: "Read-optimized prefix scans or density adaptation." },
            { workload: "Surge and supply/demand heatmaps", choice: "H3 aggregation cells", why: "Similar area and uniform neighbors reduce spatial bias." },
            { workload: "Geofences and delivery polygons", choice: "PostGIS R-tree or S2 covering", why: "Objects have extent and need geometric predicates." },
            { workload: "Global sorted-store region scans", choice: "S2 IDs", why: "Hilbert ordering maps a covering to contiguous ranges." },
            { workload: "Near-identical location cache keys", choice: "Geohash/H3 quantization", why: "Many coordinates collapse into one reusable result." },
            { workload: "A few thousand fixed stations", choice: "PostGIS/Redis GEO or even a scan", why: "A custom distributed grid adds complexity without a scale trigger." },
          ]} />
          <ContentTable headers={["Applied design", "Spatial mechanism", "Reason"]} rows={tableApplications} />
          <p><Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">Indexing and query optimization</Link> supplies the key-order reasoning, <Link prefetch={false} href="/system-design/technologies/redis-as-derived-state" className="content-internal-link">Redis derived state</Link> owns live positions, and <Link prefetch={false} href="/system-design/technologies/kafka-as-replayable-log" className="content-internal-link">Kafka</Link> carries historical telemetry without burdening matching. Spatial indexing is unnecessary until dataset size, update rate, or latency makes a scan measurably unsuitable.</p>
        </div>
      ),
    },
  ],
};
