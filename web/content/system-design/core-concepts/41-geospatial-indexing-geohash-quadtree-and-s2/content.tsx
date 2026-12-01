import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1, diagram2, diagram3 } from "./ascii";

export const title = "Geospatial Indexing: Geohash, Quadtree, S2 and H3";
export const summary = "A B-tree on latitude and longitude cannot answer near me, so geospatial systems map each point to a cell ID, read the home cell and its neighbours, and finish with an exact haversine distance. Geohash, quadtrees, S2, H3 and R-trees differ in cell shape, density adaptivity, and how well they shard.";

const tableGeohash = [
  { length: "1", bits: "5", cell: "5,000 km by 5,000 km", use: "Continent scale, almost never queried directly" },
  { length: "2", bits: "10", cell: "1,250 km by 625 km", use: "Country or large region" },
  { length: "3", bits: "15", cell: "156 km by 156 km", use: "Region or state" },
  { length: "4", bits: "20", cell: "39 km by 19.5 km", use: "Metro area, a good shard prefix" },
  { length: "5", bits: "25", cell: "4.9 km by 4.9 km", use: "District search, radii up to a few km" },
  { length: "6", bits: "30", cell: "1.2 km by 0.6 km", use: "Walking distance, ETA cache cells" },
  { length: "7", bits: "35", cell: "153 m by 153 m", use: "Street level" },
  { length: "8", bits: "40", cell: "38 m by 19 m", use: "Building level" },
  { length: "9", bits: "45", cell: "4.8 m by 4.8 m", use: "Doorway or parking space" },
];

const tableCompare = [
  { structure: "Geohash", shape: "Lat/lng rectangles, base 32 string, Z-order curve", adapts: "No, one size per length", best: "Prefix range scans on any B-tree, Redis keys, cheap sharding by prefix" },
  { structure: "Quadtree", shape: "Recursive quarters, split when a leaf exceeds a threshold", adapts: "Yes, deep in cities and shallow in deserts", best: "In-memory index over very uneven point density" },
  { structure: "S2", shape: "Cube faces projected on a sphere, 64-bit IDs along a Hilbert curve, levels 0 to 30", adapts: "Per query, via mixed-level coverings", best: "Region coverings, global data, ID range scans in a sorted store" },
  { structure: "H3", shape: "Hexagons (plus 12 pentagons), 64-bit index, resolutions 0 to 15", adapts: "No, one size per resolution", best: "Uniform neighbours, ring search, surge and heatmap aggregation" },
  { structure: "R-tree", shape: "Nested bounding rectangles, balanced tree", adapts: "Yes, follows the data", best: "Polygons and rectangles inside a database (PostGIS GiST)" },
];

const tableH3 = [
  { resolution: "7", area: "about 5.16 km2", edge: "about 1.41 km", use: "Surge pricing zones, dispatch zones, traffic partitions" },
  { resolution: "8", area: "about 0.74 km2", edge: "about 531 m", use: "Highway tracking, coarser dispatch zones" },
  { resolution: "9", area: "about 0.105 km2", edge: "about 201 m", use: "Dense urban driver matching, cell to cell ETA matrix" },
  { resolution: "10", area: "about 0.015 km2", edge: "about 76 m", use: "Fine sharding of very dense areas" },
];

const tableTradeoffs = [
  {
    benefit: "**Key lookups instead of scans** (a spatial query becomes 9 or so ordinary lookups on a hash map, sorted set or B-tree)",
    cost: "**Over-fetch and an exact pass** (cells are not circles, so corners return extra candidates that haversine must discard)",
  },
  {
    benefit: "**Fixed grids are easy to shard, cache and precompute** (a cell ID is a plain key for routing, caching and ETA matrices)",
    cost: "**One cell size cannot fit downtown and the desert** (a quadtree adapts, but it is a stateful in-memory structure you must rebuild and shard yourself)",
  },
  {
    benefit: "**Hexagons give uniform neighbours** (every neighbour is the same distance away, so ring expansion and heatmaps are fair)",
    cost: "**Library and hierarchy cost** (H3 needs a library, and a child hexagon is only approximately inside its parent, unlike a geohash prefix)",
  },
];

const tableUsage = [
  {
    system: <Link prefetch={false} href="/system-design/problems/19-ride-hailing-uber" className="content-internal-link">Ride-Hailing Service (Uber)</Link>,
    pattern: "H3 resolution 9 cells in Redis sets, k-ring expansion from the pickup cell, surge on resolution 7 clusters",
    rationale: "Uniform neighbours make ring growth predictable, and ranking by routing ETA happens after the cell lookup.",
  },
  {
    system: <Link prefetch={false} href="/system-design/problems/20-proximity-server" className="content-internal-link">Proximity Server</Link>,
    pattern: "Geohash length 5 index with the home cell plus 8 neighbours (more cells as the radius nears the cell size), then haversine. Redis GEO keys per city and geohash prefix for Nearby Friends",
    rationale: "Static catalog reads and moving friend writes are different workloads, so they get different indexes.",
  },
  {
    system: <Link prefetch={false} href="/system-design/problems/21-food-delivery" className="content-internal-link">Food Delivery</Link>,
    pattern: "Redis GEO of available dashers per city, dispatch workers keyed by H3 resolution 7 zone",
    rationale: "One writer per zone serializes assignment, and the zone doubles as the Kafka partition key.",
  },
  {
    system: <Link prefetch={false} href="/system-design/problems/55-geofencing-service" className="content-internal-link">Geofencing Service</Link>,
    pattern: "R-tree over fence bounding boxes, then point-in-polygon, partitioned by geohash region",
    rationale: "Fences are polygons rather than points, so a bounding box tree shortlists them and ray casting confirms.",
  },
  {
    system: <Link prefetch={false} href="/system-design/problems/54-map-rendering-navigation" className="content-internal-link">Map Rendering and Navigation</Link>,
    pattern: "z/x/y tile pyramid (each tile splits into four) and traffic telemetry partitioned by H3 resolution 7",
    rationale: "The tile scheme is quadtree shaped, and spatial partitioning spreads dense metro traffic across Kafka partitions.",
  },
  {
    system: <Link prefetch={false} href="/system-design/problems/56-foursquare-checkins" className="content-internal-link">Foursquare Check-ins</Link>,
    pattern: "PostGIS for admin queries, Elasticsearch geo_distance for search, haversine 200 m check at check-in, trending keys sharded by geohash prefix",
    rationale: "Search wants filters and 10K QPS, while the exact distance check guards against spoofed check-ins.",
  },
  {
    system: <Link prefetch={false} href="/system-design/problems/57-eta-calculation-service" className="content-internal-link">ETA Calculation Service</Link>,
    pattern: "Geohash length 6 origin and destination as the cache key, H3 resolution 9 cell to cell ETA matrix",
    rationale: "Snapping points to cells turns near-identical requests into cache hits and makes matching an O(1) lookup.",
  },
  {
    system: <Link prefetch={false} href="/system-design/problems/58-realtime-vehicle-tracking" className="content-internal-link">Real-Time Vehicle Tracking</Link>,
    pattern: "Dashboards subscribe to geohash scoped Redis Pub/Sub channels for their viewport",
    rationale: "A map only needs vehicles in view, so cells bound the fan out instead of broadcasting every ping.",
  },
  {
    system: <Link prefetch={false} href="/system-design/problems/59-bike-sharing-system" className="content-internal-link">Bike Sharing System</Link>,
    pattern: "PostGIS GiST index (or a Redis GEO set) over about 5,000 stations",
    rationale: "A small static set needs no clever cell scheme, which is a good thing to say out loud.",
  },
];

const tableDecision = [
  { useCase: "Nearby drivers or couriers (millions of moving points)", pick: "H3 or geohash cells in Redis, ring or neighbour lookup", why: "In-memory, and a ping is one cheap move between two cell sets" },
  { useCase: "Static catalog such as restaurants, radius search", pick: "Geohash column with a prefix range scan, or an in-memory quadtree", why: "Reads dominate, and a quadtree adapts to dense cities" },
  { useCase: "Nearby friends (moving, small candidate set)", pick: "Redis GEO sharded by city and prefix", why: "GEOSEARCH is built in, and a sweeper expires stale members" },
  { useCase: "Surge, supply and demand heatmaps", pick: "H3 resolution 7 and a GROUP BY cell", why: "Uniform neighbours and near-equal cell areas make comparisons fair" },
  { useCase: "Polygons: geofences, delivery zones, neighbourhoods", pick: "R-tree (PostGIS GiST) or an S2 covering", why: "Point cell indexes cannot hold shapes, so use bounding boxes or covered cell sets" },
  { useCase: "Global data in a sorted key store", pick: "S2 cell ID ranges", why: "Hilbert ordering turns a region into a few contiguous ID ranges" },
  { useCase: "Cache key for near-identical location queries", pick: "Geohash length 5 or 6, or H3 resolution 8 or 9", why: "Quantizing the point converts many distinct requests into one key" },
  { useCase: "A few thousand fixed points", pick: "Any spatial index or even a scan", why: "At this size the simplest option wins" },
];

export const content: ConceptContent = {
  slug: "41-geospatial-indexing-geohash-quadtree-and-s2",
  title,
  summary,
  order: 41,
  sections: [
    {
      type: "section-1",
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-3">Every near me feature, from nearby drivers to restaurants to friends to bikes, needs the same primitive, which is finding the few points around a location without scanning every row. Geospatial indexing turns a two dimensional position into a cell identifier so that an ordinary key lookup returns the candidates, and an exact distance check finishes the job.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">A way to map a latitude and longitude to a cell ID (geohash string, quadtree leaf, S2 cell ID, H3 index) or to a bounding box in a tree (R-tree), so that points close in space share a cell or sit in neighbouring cells.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Answer &quot;what is within r of here&quot; and &quot;which k are nearest&quot; in milliseconds, with work proportional to the cells touched rather than the table size.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Driver and courier matching, nearby search for businesses and friends, geofencing, surge zones and heatmaps, ETA caching, and sharding location traffic by region.</p>
            </div>
          </div>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Mental Model",
      icon: "🧠",
      content: (
        <div className="stack-md">
          <p className="text-sm text-muted mb-2">Think of a map cut into labelled tiles. The label is a key, so finding points near you is a lookup of your tile and the tiles around it, followed by an exact distance check. The tile size is the knob that trades candidates fetched against lookups performed.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🧩 Cell ID</p>
              <p className="text-xs mt-1">Quantize the plane into cells, give each a sortable ID, and store points under the ID of the cell they fall in. A key or range lookup on the ID is a spatial lookup.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔲 Cell plus neighbours</p>
              <p className="text-xs mt-1">A point near an edge has its closest neighbours in the next cell, so a query always reads the home cell and the ring around it, never the home cell alone.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📏 Exact distance last</p>
              <p className="text-xs mt-1">Cells are rectangles or hexagons rather than circles, so they only shortlist candidates. The haversine formula, which gives the great-circle distance between two latitude and longitude pairs, decides the final answer and the order.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Say the recipe in four beats: find the cell and its neighbours, fetch candidates, compute exact great-circle distance, sort and cut off. Then volunteer how you pick the cell size from the radius and what happens in a dense downtown cell. Name one structure and give a reason, for example geohash for static data and prefix scans, H3 for moving drivers and surge.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Why It Matters in HLD",
      icon: "🎯",
      content: (
        <div className="stack-md">
          <h3>Why a latitude and longitude index cannot answer near me</h3>
          <p className="text-sm">A B-tree sorts keys along one dimension. A composite index on (lat, lng) can narrow latitude to a range, but every row in that band is contiguous in the index no matter its longitude, so the longitude test becomes a filter applied while scanning the whole band. A 5 km radius needs a band 10 km tall, which is 10 / 111 = 0.09 degrees out of 180, or 0.05 percent of the latitude range. Even if 200M rows were spread evenly across latitude, that band holds 200M x 0.0005 = 100,000 rows that are scanned to find a few hundred, and real data is clumpier so it is worse. Two separate single column indexes fare no better, because each returns a huge strip (a band around the world and a band from pole to pole) and the engine must intersect them.</p>
          <p className="text-sm">The root cause is that nearness in two dimensions has no one dimensional order. Cell IDs fix this by giving points in the same area the same key or a contiguous key range, so a B-tree, a Redis sorted set or a hash map becomes useful again. This is the same move as in <Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">Indexing and Query Optimization</Link>: pick an index whose ordering matches the access pattern.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">The product says nearby, closest, within a zone, or in this area, and the data set or the update rate is too large for a scan.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Full table scans, latitude band scans, rectangle corners returning wrong answers, and one overloaded shard holding a whole city.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Query latency that depends on cells touched, cheap location updates for moving objects, and shard keys that keep nearby data together.</p>
            </div>
          </div>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Architecture & Data Flow",
      icon: "🗺️",
      content: (
        <div className="stack-md">
          <p className="text-sm"><strong>Step 1 (index):</strong> encode every point at one fixed level and store its ID under that cell. <strong>Step 2 (query):</strong> encode the query point at a level chosen from the radius. <strong>Step 3 (neighbours):</strong> add the ring of surrounding cells. <strong>Step 4 (candidates):</strong> fetch every point stored in those cells. <strong>Step 5 (exact):</strong> compute the haversine distance, drop anything beyond the radius, sort, and cut off.</p>
          <AsciiDiagram diagram={diagram1} />
          <h3>How a geohash is built</h3>
          <p className="text-sm">A geohash halves the longitude range and the latitude range in turn and records one bit per halving, 1 for the upper half and 0 for the lower half. The bits are interleaved with longitude first, then every 5 bits become one base 32 character from the alphabet 0123456789bcdefghjkmnpqrstuvwxyz (digits and lowercase letters without a, i, l and o). Each extra character adds 5 bits and divides the cell area by 2^5 = 32.</p>
          <CodeBlock language="text" code={`Encode latitude 42.6, longitude -5.6 at length 5 (25 bits)

longitude -5.6 in [-180, 180]:  0 1 1 1 1 1 0 0 0 0 0 0 0   (13 bits)
  step 1: -5.6 >= 0 ? no,  bit 0, keep [-180, 0]
  step 2: -5.6 >= -90 ? yes, bit 1, keep [-90, 0]   and so on
latitude 42.6 in [-90, 90]:     1 0 1 1 1 1 0 0 1 0 0 1     (12 bits)

interleave, longitude first:    0110111111110000010000010
5-bit groups:                   01101 11111 11000 00100 00010
values:                         13    31    24    4     2
base 32 digits:                 e     z     s     4     2     gives "ezs42"`} />
          <p className="text-sm">Two properties drive every geohash design. <strong>Prefix means containment</strong>, since every point hashed to 9q8yy lies inside the cell 9q8yy, which lies inside 9q8y, so a prefix match is a range scan that an ordinary B-tree serves. The converse is false, which is the <strong>boundary problem</strong>. Two points a few metres apart on opposite sides of a cell edge can share no prefix at all. For example, at latitude 37.7749 the points at longitude -0.0001 and +0.0001 are about 18 m apart (0.0002 x 111.32 km x cos 37.77 degrees = 0.0176 km) yet hash to eyxyzu and sn8nbh at length 6, because crossing the prime meridian flips the very first bit. That is why a query reads the home cell and its 8 neighbours, never one prefix alone.</p>
          <h3>The nearest neighbour recipe</h3>
          <AsciiDiagram diagram={diagram2} />
          <CodeBlock language="typescript" code={`type LatLng = { lat: number; lng: number };
type Place = LatLng & { id: string };

const EARTH_RADIUS_KM = 6371;
const rad = (deg: number) => (deg * Math.PI) / 180;

function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

function findNearby(center: LatLng, radiusKm: number, limit: number): Place[] {
  const level = levelForRadius(radiusKm, center.lat);      // 1. pick the cell size
  const cells = cellWithNeighbours(center, level);         // 2. home cell plus the ring
  const candidates = cells.flatMap((cell) => index.get(cell) ?? []);  // 3. fetch
  return candidates
    .map((place) => ({ place, km: haversineKm(center, place) }))      // 4. exact distance
    .filter((hit) => hit.km <= radiusKm)                   // drops the rectangle corners
    .sort((x, y) => x.km - y.km)                           // 5. sort, then cut off
    .slice(0, limit)
    .map((hit) => hit.place);
}`} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Draw the 3 by 3 block, mark the query circle crossing a cell edge, and say why the neighbours are mandatory. Then say the cell index only shortlists. The haversine pass gives the real distance and the order, and any category or rating filter runs on the shortlist before the final cut.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Five structures cover almost every interview. They differ in cell shape, whether cells adapt to density, and what they shard well:</p>
          <ContentTable headers={["Structure", "Shape", "Adapts", "Best"]} rows={tableCompare} />
          <h3>Geohash cell size by length</h3>
          <p className="text-sm">Sizes below are at the equator. A degree of longitude shrinks by cos(latitude), so at San Francisco a length 5 cell is 4.89 x 0.79 = 3.9 km wide and still 4.9 km tall. Longitude spans 360 degrees against 180 for latitude, so even lengths (equal bits on each axis) are twice as wide as tall, while odd lengths get one extra longitude bit and come out close to square.</p>
          <ContentTable headers={["Length", "Bits", "Cell (width by height)", "Typical use"]} rows={tableGeohash} />
          <h3>Quadtree</h3>
          <p className="text-sm">A quadtree starts with one node for the whole area and splits a node into four quadrants when it holds more than a threshold of points, for example 100 as in <Link prefetch={false} href="/system-design/problems/20-proximity-server" className="content-internal-link">Proximity Server</Link> and <Link prefetch={false} href="/system-design/problems/19-ride-hailing-uber" className="content-internal-link">Ride-Hailing Service (Uber)</Link>. Dense downtowns end up deep and empty oceans stay shallow, which a fixed grid cannot do. Each level halves the cell width, so from a world 40,075 km wide it takes 13 levels to reach about 4.9 km (40,075 / 2^13 = 4.9), and a dense district simply keeps splitting. Search walks from the root, prunes boxes that miss the circle, and collects points from the leaves that intersect it. With 200M points and a threshold of 100 there are at least 200M / 100 = 2M leaves. It lives in memory, so it suits read-heavy catalogs that are rebuilt nightly with incremental updates in between.</p>
          <h3>S2</h3>
          <p className="text-sm">S2 projects the Earth onto the six faces of a cube and recursively quarters each face, so there is no polar blow-up. Levels run from 0 (a whole face, about 85 million km2) to 30 (about 0.7 cm2), and a level k cell has an average area of 510 million km2 / (6 x 4^k), which is about 5 km2 at level 12 and about 0.02 km2 at level 16. Cells are numbered along a Hilbert curve, which preserves locality better than geohash&apos;s Z-order, which has long ID jumps between adjacent cells at the big quadrant boundaries. A parent&apos;s ID range contains its children, so a circle or polygon becomes a bounded covering of mixed-level cells and each covering cell is one contiguous ID range to scan in a sorted store. MongoDB&apos;s 2dsphere index is built on S2 cells. Elsewhere S2 is usually a library that your application calls rather than a database feature, and in interviews it is the answer for polygons and global data.</p>
          <h3>H3</h3>
          <p className="text-sm">H3 tiles the globe with hexagons, plus 12 pentagons per resolution to close the shape, across resolutions 0 to 15. Every neighbour of a hexagon is the same centre distance away, whereas a square has diagonal neighbours sqrt(2) = 1.41 times farther than edge neighbours. A k-ring, which is the cell plus every cell within k steps of it, is therefore a fair stand-in for a circle and contains 3k^2 + 3k + 1 cells, which is 7 for k = 1, 19 for k = 2 and 37 for k = 3. Uniform neighbours and similar areas per resolution are why surge pricing, supply and demand ratios and heatmaps use hexagons, since a per-cell value has no corner bias. The hierarchy is approximate, because a child hexagon is not exactly inside its parent, so use H3 for neighbourhoods and aggregation rather than strict containment.</p>
          <ContentTable headers={["Resolution", "Average area", "Average edge", "Typical use"]} rows={tableH3} />
          <h3>R-trees in databases</h3>
          <p className="text-sm">An R-tree is a balanced tree where each node stores the bounding rectangle of its children and leaves store the bounding boxes of real objects. Boxes may overlap, so a search can descend a few branches, but it still touches a tiny part of the tree. PostGIS builds it through GiST indexes and MySQL spatial indexes are R-trees. Because it indexes extents rather than points, it handles polygons and lines, and it adapts to density. The costs are rebalancing on writes and the fact that you cannot shard it by a simple key. The <Link prefetch={false} href="/system-design/problems/55-geofencing-service" className="content-internal-link">Geofencing Service</Link> uses it to cut 100M fences to 10 to 50 candidates before ray casting confirms the hit.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Cells trade exactness and uniformity for speed and shardability, so we state both sides:</p>
          <ContentTable headers={["Benefit", "Cost"]} rows={tableTradeoffs} />
          <p className="text-sm mt-3">Sharding has its own tradeoff. Sharding by cell prefix keeps neighbours on the same shard so a query touches one or two shards, but it concentrates a busy city on one machine. Hashing the cell balances load, but a ring query now fans out to as many as 9 shards. The usual answer is range or prefix sharding with a split plan for hot prefixes, as covered in <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Database Sharding and Partitioning</Link>. In most interviews the pragmatic default is geohash or H3 in Redis for moving points, a geohash column or quadtree for static catalogs, and PostGIS or S2 only when shapes appear.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Boundary misses, mis-sized cells, hot downtown cells and stale positions are the usual traps, so we name the mitigation for each:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🧱 Boundary Misses</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Querying only the home cell misses a point 40 m away across a cell edge. Cells also wrap at longitude 180, and they shrink toward the poles, so the edge cases are not only local.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Always read the home cell plus its ring, verify with haversine, and test at cell borders and the antimeridian. Redis GEO rejects latitudes beyond about 85.05 degrees, which is fine for cities.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🔍 Wrong Cell Size</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Cells far larger than the radius return huge candidate sets, and cells far smaller force dozens or hundreds of lookups (99 instead of 9 in the diagram above). Cutting the list by cell order before measuring distance also lets far points displace near ones.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Derive the level from the radius, cap the covering cell count, alert on p99 candidate count per query, and always sort by exact distance before the cut off.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🔥 Hot Downtown Cell</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A stadium event or rush hour puts a disproportionate share of writes and reads on one cell, so its shard saturates while others idle.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Split the hot cell into its 32 children, salt keys inside it, add read replicas, and stretch client update intervals at peak. The deep dive walks through each option.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🕸️ Stale Positions</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A driver whose app crashed stays in a cell forever, and a delayed ping can move a driver backwards in time.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Expire members after a short silence (for example 60 seconds without telemetry removes a driver from availability sets), and ignore pings with an older sequence number than the stored one.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-8",
      title: "8. Common HLD Usage",
      icon: "💼",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Matching, nearby search, geofencing, ETA caching and fleet maps all reuse the same cell ideas, so these are the designs to link to when the question arises:</p>
          <ContentTable headers={["Design", "Spatial pattern", "Rationale"]} rows={tableUsage} />
        </div>
      ),
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Pick the structure from the workload, which means moving or static points, points or shapes, and how uneven the density is:</p>
          <ContentTable headers={["Use case", "Reach for", "Why"]} rows={tableDecision} />
          <div className="p-4 rounded-xl border border-line bg-panel mt-3">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Reach for a cell index when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li><strong>Geohash</strong> when you want cell IDs in any database column, prefix range scans, or a simple shard prefix.</li>
              <li><strong>Quadtree</strong> when density varies wildly and the catalog is read-heavy enough to hold in memory.</li>
              <li><strong>H3</strong> when you need uniform neighbours, ring expansion, or per-cell aggregates such as surge.</li>
              <li><strong>S2</strong> when regions are polygons, the data is global, or you scan ID ranges in a sorted store.</li>
              <li><strong>R-tree</strong> when objects have extent (fences, zones) and a database index is acceptable.</li>
            </ul>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel mt-3">
            <span className="text-sm font-bold text-accent block mb-2">⏭️ Classic mistakes to avoid:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>Proposing a B-tree on (lat, lng) and calling the search done, or querying only the home cell.</li>
              <li>Writing every location ping to a disk index when only the latest position matters.</li>
              <li>Using one cell size for downtown and the countryside, or forgetting that a cell is narrower than it is tall away from the equator.</li>
              <li>Cutting the candidate list before computing exact distance, and skipping the haversine pass.</li>
            </ul>
          </div>
        </div>
      ),
    },
    {
      type: "section-10",
      title: "10. Related Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Cell IDs are keys, so everything about keys applies. <Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">Indexing and Query Optimization</Link> explains how a B-tree&apos;s key order decides which queries it can serve and lists R-tree and S2 style geospatial indexes among the index types. <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Database Sharding and Partitioning</Link> covers range versus hash sharding, directory routing and salting a hot key, which map directly onto the hot downtown cell problem. <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent Hashing</Link> keeps the cell to shard map stable when shards are added, and <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">Redis Patterns for Interview Systems</Link> covers the sorted set and Pub/Sub building blocks behind GEO keys, expiry sweepers and viewport channels in live location designs.</p>
          <p className="text-sm mb-2">On the problem side, <Link prefetch={false} href="/system-design/problems/19-ride-hailing-uber" className="content-internal-link">Ride-Hailing Service (Uber)</Link> and <Link prefetch={false} href="/system-design/problems/21-food-delivery" className="content-internal-link">Food Delivery</Link> are the moving-point designs, <Link prefetch={false} href="/system-design/problems/20-proximity-server" className="content-internal-link">Proximity Server</Link> compares geohash, quadtree, S2 and H3 head to head, and <Link prefetch={false} href="/system-design/problems/55-geofencing-service" className="content-internal-link">Geofencing Service</Link> is the polygon case. <Link prefetch={false} href="/system-design/problems/58-realtime-vehicle-tracking" className="content-internal-link">Real-Time Vehicle Tracking</Link>, <Link prefetch={false} href="/system-design/problems/57-eta-calculation-service" className="content-internal-link">ETA Calculation Service</Link>, <Link prefetch={false} href="/system-design/problems/54-map-rendering-navigation" className="content-internal-link">Map Rendering and Navigation</Link>, <Link prefetch={false} href="/system-design/problems/56-foursquare-checkins" className="content-internal-link">Foursquare Check-ins</Link> and <Link prefetch={false} href="/system-design/problems/59-bike-sharing-system" className="content-internal-link">Bike Sharing System</Link> each use cells for a different purpose, namely fan out, cache keys, partitioning, validation and a small static lookup.</p>
        </div>
      ),
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>Choosing a cell size from the query radius</h3>
          <p className="text-sm">The rule is to take the coarsest level whose <em>shorter</em> cell edge, measured at your latitude, is at least the radius. A circle of radius r around any point in the home cell then reaches at most r past the home cell boundary, which is inside the ring of 8 neighbours, so 9 cells always cover it. The tradeoff is candidates against lookups, shown with a 3 km radius at San Francisco.</p>
          <CodeBlock language="text" code={`Length 5: cell 3.87 km wide by 4.88 km tall, shorter edge 3.87 km >= 3 km, so 9 cells cover it
  block = (3 x 3.87) by (3 x 4.88) = 11.6 km by 14.6 km = about 170 km2
  circle = pi x 3^2 = 28.3 km2, so 28.3 / 170 = 17% of the fetched points survive

Length 6: cell 0.97 km wide by 0.61 km tall
  rings needed: ceil(3 / 0.97) = 4 east and west, ceil(3 / 0.61) = 5 north and south
  cells = (2 x 4 + 1) x (2 x 5 + 1) = 9 x 11 = 99, area = 99 x 0.59 = 58.4 km2
  28.3 / 58.4 = 48% survive, but that is 99 lookups instead of 9

H3 resolution 9: cell width (flat to flat) about sqrt(2 x 0.105 / 1.732) = 0.35 km
  1 km radius: ceil(1 / 0.35) = 3 rings, plus 1 for the point's offset in its cell = k 4
  cells = 3 x 4^2 + 3 x 4 + 1 = 61`} />
          <p className="text-sm">A 5 km radius is the borderline case at length 5, because the cell is only 4.9 km tall at best and 3.9 km wide at San Francisco, so read the larger 5 by 5 block or the full covering set rather than 9 cells. At length 6 the same 5 km search is a 10 km by 10 km box over 1.2 km by 0.6 km cells, which is about 140 cells as in <Link prefetch={false} href="/system-design/problems/20-proximity-server" className="content-internal-link">Proximity Server</Link>, so the finer length trades 9 or 25 lookups for about 140 and far less over-fetch. For k nearest instead of within r, expand ring by ring and stop once the k-th best distance is no larger than j x (shorter cell edge) after ring j, because every point outside that block is at least that far from the query. Redis <code>GEOSEARCH BYRADIUS</code> chooses the cell size and does the neighbour reads for you by checking the home area plus its 8 neighbours and discarding anything outside the circle. With <code>COUNT</code> but without <code>ANY</code> it still collects and sorts every member inside the radius, so a tiny COUNT over a huge radius is slow.</p>
          <h3>Haversine, with arithmetic</h3>
          <CodeBlock language="text" code={`a = sin^2(dLat / 2) + cos(lat1) x cos(lat2) x sin^2(dLng / 2)
d = 2 x R x asin(sqrt(a))          R = 6,371 km, the mean Earth radius

San Francisco (37.7749, -122.4194) to Oakland (37.8044, -122.2712)
dLat = 0.0295 degrees = 0.000515 rad, dLng = 0.1482 degrees = 0.002587 rad
sin^2(dLat / 2) = 0.0000000663
cos(lat1) x cos(lat2) = 0.7904 x 0.7901 = 0.6245
sin^2(dLng / 2) = 0.000001673, times 0.6245 = 0.000001045
a = 0.0000000663 + 0.000001045 = 0.000001111, sqrt(a) = 0.001054
d = 2 x 6371 x 0.001054 = 13.4 km`} />
          <p className="text-sm">Haversine treats Earth as a sphere, so it can be off by a fraction of a percent against the true ellipsoid, which is irrelevant for ranking nearby places. At city scale a flat approximation (scale longitude by cos of latitude, then Pythagoras) is also fine, but haversine stays correct near the antimeridian and for long distances, and it is cheap enough to run on a few hundred candidates.</p>
          <h3>Indexing fast moving objects</h3>
          <p className="text-sm">A driver pings every 4 seconds, so 2M active drivers produce 2M / 4 = 500K updates per second, or 500K x 86,400 = 43.2 billion pings a day, about 4.3 TB at 100 bytes each. Every ping overwrites a position that is stale within seconds, so pushing each one through a disk B-tree or PostGIS index buys random page writes, WAL traffic and index maintenance for data nobody reads again. Keep only the latest position in memory, as an in-process grid (cell ID to a set of driver IDs), Redis sets per cell as in <Link prefetch={false} href="/system-design/problems/19-ride-hailing-uber" className="content-internal-link">Ride-Hailing Service (Uber)</Link>, or a Redis GEO key per city. The live index is small, since 2M drivers x 64 bytes = 128 MB, and a ping that stays inside its cell only refreshes a timestamp. History goes to a Kafka topic and a batched append to Cassandra or a time-series store, off the matching path.</p>
          <p className="text-sm">Redis GEO members are sorted set entries and cannot carry their own TTL, so pair the GEO key with a second sorted set scored by last-seen time and sweep it, or rotate keys per time bucket and let EXPIRE drop whole keys. The <Link prefetch={false} href="/system-design/problems/20-proximity-server" className="content-internal-link">Proximity Server</Link> Nearby Friends design uses the sweeper with a 15 second expiry.</p>
          <CodeBlock language="redis" code={`GEOADD drivers:sf -122.4194 37.7749 driver_42
ZADD drivers:sf:seen {now_epoch} driver_42
GEOSEARCH drivers:sf FROMLONLAT -122.4194 37.7749 BYRADIUS 3 km ASC COUNT 20 WITHDIST

# sweeper: find members silent since the cutoff, then remove them from both keys
ZRANGEBYSCORE drivers:sf:seen -inf {cutoff_epoch}
ZREM drivers:sf driver_42
ZREM drivers:sf:seen driver_42`} />
          <h3>Sharding by cell and splitting hot cells</h3>
          <AsciiDiagram diagram={diagram3} />
          <p className="text-sm">Route by a cell prefix and keep the prefix to shard map in a small config that every gateway caches, using a directory or consistent hashing so a new shard takes few prefixes. When a prefix runs hot, apply these in order of cost. First, split it one level, because a geohash cell has 32 children (9q8yy0 to 9q8yyz, each about 1.0 km by 0.6 km at this latitude) and a quadtree leaf has 4, and route the children by hash so the load spreads. Second, split by load rather than area, which is what an adaptive quadtree does when a leaf passes its threshold. Third, salt write-heavy keys inside the cell (cell plus id mod 4) and merge the sub-keys on read. Fourth, cut the load itself with read replicas and longer client update intervals at peak, as the Proximity Server design does with 10 seconds. Split along the same boundaries your queries use, so a typical query still touches few shards.</p>
        </div>
      ),
    },
  ],
};
