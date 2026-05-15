import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "DAU", value: "300M" },
  { metric: "Map tile requests / sec", value: "~2M" },
  { metric: "Route calculation requests / sec", value: "100K" },
  { metric: "Active navigation sessions", value: "50M concurrently" },
  { metric: "Traffic data points / sec", value: "10M" },
  { metric: "Map data total size", value: "~20 TB" },
  { metric: "Road graph (edges + nodes)", value: "~2B nodes, ~5B edges" },
];

export const content: ProblemContent = {
  slug: "54-map-rendering-navigation",
  title: "Design a Map Rendering and Navigation System like Google Maps",
  order: 54,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
      content: (
        <ul>
          <li><strong>Map rendering</strong>: Display interactive, zoomable, pannable maps with satellite/terrain/traffic layers</li>
          <li><strong>Geocoding</strong>: Convert addresses to coordinates and vice versa (reverse geocoding)</li>
          <li><strong>Route planning</strong>: Calculate optimal routes between origin and destination (driving, walking, cycling, transit)</li>
          <li><strong>Turn-by-turn navigation</strong>: Real-time guided navigation with voice prompts, lane guidance</li>
          <li><strong>Live traffic</strong>: Show real-time traffic conditions; reroute when congestion detected</li>
          <li><strong>Search places</strong>: Search for POIs (restaurants, gas stations, hospitals) by name or category</li>
          <li><strong>ETA estimation</strong>: Accurate estimated time of arrival considering traffic, road type, speed limits</li>
          <li><strong>Offline maps</strong>: Download map regions for use without internet</li>
          <li><strong>Street View</strong>: 360Â° panoramic imagery at street level</li>
          <li><strong>User contributions</strong>: Report road closures, accidents, speed traps</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Map tiles render in &lt; 200 ms; route calculations in &lt; 1 second</li>
          <li><strong>High Availability</strong>: 99.99% â€” navigation failure while driving is dangerous</li>
          <li><strong>Scalability</strong>: 1B+ MAU, 50M+ active navigation sessions concurrently</li>
          <li><strong>Accuracy</strong>: Routes must reflect real road conditions; ETA within Â±10% of actual</li>
          <li><strong>Freshness</strong>: Traffic data updated every 30â€“60 seconds</li>
          <li><strong>Bandwidth Efficiency</strong>: Minimize data transfer for mobile users (vector tiles vs raster)</li>
          <li><strong>Global Coverage</strong>: Support every country, including local address formats and driving rules</li>
          <li><strong>Offline Capable</strong>: Core navigation must work without connectivity</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "âŠž",
      content: (
        <ContentTable
          headers={["Metric", "Value"]}
          rows={capacityRows}
        />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "â¬¡",
      content: (
        <>
          <p><em>The map rendering and navigation system spans tile serving, route computation, traffic aggregation, geocoding, POI search, and real-time navigation guidance.</em></p>
          <AsciiDiagram diagram={architectureAscii} />
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "â‡Œ",
      content: (
        <div className="stack-md">
          <section>
            <h3>Map Tile System â€” How Maps Are Rendered</h3>
            <p>The world map is divided into a tile pyramid. Zoom Level 0: entire world = 1 tile (256Ã—256 px). Zoom Level 18: ~69 billion tiles (street level). Each tile is addressed as <code>(zoom, x, y)</code>.</p>
            <p>Total tiles across all zoom levels â‰ˆ Î£(4^z) for z=0..22 â†’ ~5.6 trillion tiles. Strategy: pre-render zoom 0-10 (global), zoom 11-14 for populated areas, zoom 15-18 on-demand. This avoids rendering billions of ocean/desert tiles.</p>
            <h4>Raster vs Vector Tiles</h4>
            <ContentTable
              headers={["Aspect", "Raster Tiles", "Vector Tiles â­"]}
              rows={[
                { aspect: "Content", pre: "Pre-rendered PNG/JPEG", vec: "Raw geometry data (roads, buildings)" },
                { aspect: "Rendering", pre: "Simple display", vec: "Client renders via GPU/WebGL" },
                { aspect: "Rotation", pre: "Pixelated", vec: "Smooth (vectors re-render)" },
                { aspect: "Styling", pre: "Requires re-render", vec: "Client-side style sheets" },
                { aspect: "Size", pre: "~20-50 KB/tile", vec: "~5-15 KB/tile (protobuf)" },
                { aspect: "Offline", pre: "Bulky", vec: "Compact â€” feasible" },
              ]}
            />
            <p>Google moved to vector tiles: 10Ã— less bandwidth, smooth rotation and 3D, dynamic styling (night mode, traffic overlay), and viable offline maps.</p>
          </section>

          <section>
            <h3>Routing Engine â€” How Route Calculation Works</h3>
            <p>The road network is a weighted directed graph with ~2 billion nodes and ~5 billion edges. Naive Dijkstra would take minutes per query.</p>
            <p><strong>Optimized algorithms</strong>:</p>
            <ul>
              <li><strong>Contraction Hierarchies (CH) â­</strong>: Pre-process to create shortcut edges bypassing unimportant nodes. Bidirectional Dijkstra on contracted graph. Query time: &lt; 1ms for continental routes. Trade-off: pre-processing takes hours to days; doesn't handle real-time traffic well.</li>
              <li><strong>Customizable Route Planning (CRP)</strong>: Partition graph into cells, pre-compute boundary-to-boundary distances. Live traffic only re-computes affected cells.</li>
              <li><strong>A* with ALT</strong>: Use ~20 landmark nodes for admissible heuristic. 10-50Ã— faster than Dijkstra. Supports dynamic edge weights.</li>
            </ul>
            <p>Google uses a multi-modal + traffic-aware CRP variant with pre-computed hierarchy overlaid with real-time traffic data.</p>
          </section>

          <section>
            <h3>Traffic Service â€” Real-Time Aggregation</h3>
            <p>Data sources: GPS traces from Google Maps users (every 5 seconds), connected vehicles, historical patterns, and reported incidents.</p>
            <p>Pipeline: Phone â†’ Kafka â†’ Flink streaming job that map-matches GPS to road segments (HMM-based), aggregates speed per segment per 60-second window, compares to free-flow speed for congestion level, and emits to Redis. Tile Service regenerates traffic overlay tiles every 60 seconds.</p>
            <p><strong>Map Matching (HMM)</strong>: States are candidate road segments near GPS point. Viterbi algorithm finds most likely sequence considering transition probabilities. Handles highway overpasses, GPS drift in urban canyons, and tunnels.</p>
          </section>

          <section>
            <h3>Navigation Service â€” Turn-by-Turn Guidance</h3>
            <p>Once route is computed: generate maneuvers (turn type, distance, instruction, lane guidance). Client sends GPS every 1-2 seconds. Server (or client) matches position to route. If off route (&gt; 50m deviation) or traffic changes significantly â†’ reroute within 2 seconds.</p>
            <p>Google Maps uses a hybrid approach: initial route computed server-side, maneuver progression tracked client-side (works offline), periodic server check for traffic (every 60s), rerouting tries client-side first then falls back to server.</p>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "APIs",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Get Map Tiles</h3>
            <CodeBlock language="http" code={`GET /tiles/{z}/{x}/{y}.mvt
Response: Binary protobuf (vector tile)
Cache-Control: public, max-age=86400
Served via CDN (95%+ cache hit rate)`} />
          </section>
          <section>
            <h3>Geocode</h3>
            <CodeBlock language="http" code={`GET /api/v1/geocode?address=1600+Amphitheatre+Parkway+Mountain+View
Response: 200 OK
{
  "results": [{
    "formatted_address": "1600 Amphitheatre Pkwy, Mountain View, CA 94043",
    "geometry": {"lat": 37.4220, "lng": -122.0841},
    "place_id": "ChIJj61dQgK6j4AR4GeTYWZsKWw"
  }]
}`} />
          </section>
          <section>
            <h3>Get Route</h3>
            <CodeBlock language="http" code={`POST /api/v1/routes
{
  "origin": {"lat": 37.7749, "lng": -122.4194},
  "destination": {"lat": 37.3382, "lng": -121.8863},
  "mode": "driving",
  "alternatives": true,
  "avoid": ["tolls", "ferries"]
}
Response: 200 OK
{
  "routes": [{
    "route_id": "r-uuid",
    "distance_meters": 72400,
    "duration_seconds": 3420,
    "duration_in_traffic_seconds": 4200,
    "polyline": "encoded_polyline_string",
    "legs": [...],
    "maneuvers": [...]
  }]
}`} />
          </section>
          <section>
            <h3>Get Route</h3>
            <CodeBlock language="http" code={`GET /api/v1/places/search?q=gas+station&lat=37.77&lng=-122.41&radius=5000`} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "â—«",
      content: (
        <div className="stack-md">
          <section>
            <h3>PostgreSQL + PostGIS â€” Road Network Graph</h3>
            <CodeBlock language="sql" code={`CREATE TABLE road_segments (
    segment_id      BIGINT PRIMARY KEY,
    start_node_id   BIGINT NOT NULL,
    end_node_id     BIGINT NOT NULL,
    road_name       TEXT,
    road_class      ENUM('motorway','trunk','primary','secondary','tertiary','residential','service'),
    length_meters   FLOAT,
    speed_limit_kmh INT,
    one_way         BOOLEAN DEFAULT FALSE,
    toll            BOOLEAN DEFAULT FALSE,
    geometry        GEOMETRY(LineString, 4326),
    country_code    CHAR(2),
    SPATIAL INDEX idx_geometry (geometry)
);

CREATE TABLE road_nodes (
    node_id         BIGINT PRIMARY KEY,
    lat             DECIMAL(10,7),
    lng             DECIMAL(10,7),
    geometry        GEOMETRY(Point, 4326),
    SPATIAL INDEX idx_geometry (geometry)
);

CREATE TABLE places (
    place_id        VARCHAR(64) PRIMARY KEY,
    name            TEXT NOT NULL,
    category        VARCHAR(50),
    lat             DECIMAL(10,7),
    lng             DECIMAL(10,7),
    address         TEXT,
    rating          DECIMAL(2,1),
    geometry        GEOMETRY(Point, 4326),
    SPATIAL INDEX idx_geometry (geometry)
);`} />
          </section>
          <section>
            <h3>Redis â€” Traffic & Tile Cache</h3>
            <CodeBlock language="text" code={`traffic:{segment_id}  â†’ Hash { avg_speed, congestion_level, sample_count, updated_at }
TTL: 120 seconds

tile:{z}:{x}:{y}     â†’ Binary (protobuf vector tile)
TTL: 3600 (zoom 0-10), 300 (zoom 11-14), 60 (zoom 15+)

geocode:{address_hash} â†’ JSON { lat, lng, formatted_address }
TTL: 86400`} />
          </section>
          <section>
            <h3>Routing Engine â€” In-Memory Graph</h3>
            <p>The routing engine loads the entire road graph into memory: ~288 GB total (2B nodes Ã— 16B + 5B edges Ã— 32B + 3B shortcuts Ã— 32B). Sharding by region into ~20 partitions (50-150 GB each), with 3 replicas per region.</p>
          </section>
          <section>
            <h3>Elasticsearch â€” POI Search</h3>
            <CodeBlock language="json" code={`Index: places
{
  "name": "Starbucks",
  "category": "cafe",
  "location": { "lat": 37.7749, "lon": -122.4194 },
  "rating": 4.3
}
Queries: text search + geo filter, category filter + geo sort, autocomplete`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "â›¨",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={[
              { concern: "Tile server failure", solution: "CDN absorbs 95%+; origin behind ALB with auto-scaling" },
              { concern: "Routing engine crash", solution: "Stateless; multiple replicas per region; retry on another" },
              { concern: "Traffic data lag", solution: "Fall back to historical patterns (same day/time last week)" },
              { concern: "GPS signal loss", solution: "Client-side dead reckoning (speed + heading from last known)" },
              { concern: "CDN cache miss storm", solution: "Origin shield prevents thundering herd" },
              { concern: "Cross-region routing", solution: "Border nodes replicated on both region shards; stitching layer" },
            ]}
          />
          <section>
            <h3>Navigation During Network Outage</h3>
            <p>Client has full route pre-loaded. GPS works without cellular. Turn-by-turn instructions continue from pre-computed maneuvers. No traffic updates â€” user follows original route (acceptable). When signal returns: client sends buffered GPS traces, server checks for significant traffic changes, and pushes reroute if needed. Key: navigation must be primarily client-side.</p>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "â‡†",
      content: (
        <div className="stack-md">
          <section>
            <h3>Tile Rendering: Pre-Render All vs On-Demand vs Hybrid</h3>
            <p><strong>Pre-render all</strong>: 70B tiles, 700 TB storage, weeks to render. Instant response but massive storage and any update requires re-rendering. <strong>On-demand</strong>: Only renders tiles people view. Always up-to-date. First request is slow. <strong>Hybrid â­ (Google/Mapbox)</strong>: Pre-render zoom 0-12 globally (~16M tiles) + major cities at 13-18 (~1B tiles). Everything else on-demand with cache.</p>
          </section>

          <section>
            <h3>Map Matching: Nearest Road vs HMM</h3>
            <p>Nearest road algorithm fails on highway overpasses (picks service road that's 8m away vs highway 10m away). HMM considers sequence of GPS points: if traveling at 100 km/h, the highway is the correct match. HMM also handles parallel roads, GPS drift in urban canyons, tunnel entry/exit, and U-turns.</p>
          </section>

          <section>
            <h3>Offline Maps: What Gets Downloaded?</h3>
            <p>For "San Francisco": vector tiles (500 MB) + road graph (40 MB) + POIs (50 MB) + Contraction Hierarchies (100 MB) + style sheet (2 MB) = ~700 MB. Capabilities: map viewing, route calculation, POI search, turn-by-turn all work offline. Only live traffic and real-time rerouting require network. Delta updates: 10-50 MB weekly.</p>
          </section>

          <section>
            <h3>Why Separate Routing Engine from PostGIS?</h3>
            <p>pgRouting reads from disk (I/O bound), no contraction hierarchies, and can't handle 100K req/sec. Dedicated in-memory engine (OSRM/Valhalla) is 100-1000Ã— faster with &lt; 1ms continental routes. PostGIS is the source of truth; routing engine is an optimized read-only copy rebuilt every 6 hours.</p>
          </section>
        </div>
      ),
    },
  ],
};

