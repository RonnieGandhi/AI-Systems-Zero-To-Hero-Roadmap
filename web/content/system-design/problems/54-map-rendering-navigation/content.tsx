import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { "Metric": "DAU", "Calculation": "", "Value": "300 Million" },
  { "Metric": "Map tile requests / sec", "Calculation": "Multiple tiles per pan/zoom", "Value": "~2 Million" },
  { "Metric": "Route calculation requests / sec", "Calculation": "", "Value": "100K" },
  { "Metric": "Active navigation sessions", "Calculation": "Concurrently active", "Value": "50 Million" },
  { "Metric": "Traffic data points / sec", "Calculation": "GPS telemetries sent every 5s", "Value": "10 Million" },
  { "Metric": "Map data total size (raw)", "Calculation": "Vector roads, points of interest", "Value": "~20 TB" },
  { "Metric": "Tile cache (all zoom levels)", "Calculation": "Pre-rendered + cached vector", "Value": "~500 TB" },
  { "Metric": "Road graph (global)", "Calculation": "Nodes and edges representation", "Value": "~2B nodes, ~5B edges" }
];

const tileIoEstCode = `I/O Estimations:
1. Map tile bandwidth:
   - 2M tile requests/sec × 10 KB avg vector tile size = 20 GB/s egress bandwidth (handled by CDNs).
2. Traffic telemetry data ingest:
   - 10M GPS updates/sec × 100 bytes/update = 1 GB/s ingress. Kafka handles this with dynamic partitioning.`;

const getTilesCode = `GET /api/v1/tiles/{z}/{x}/{y}.mvt
Headers:
  Accept: application/vnd.mapbox-vector-tile
  Cache-Control: public, max-age=86400

Response:
  Binary Protobuf (MVT vector tile payload)`;

const geocodeCode = `GET /api/v1/geocode?address=1600+Amphitheatre+Parkway+Mountain+View
Response: 200 OK
{
  "results": [{
    "formatted_address": "1600 Amphitheatre Pkwy, Mountain View, CA 94043",
    "geometry": { "lat": 37.4220, "lng": -122.0841 },
    "place_id": "ChIJj61dQgK6j4AR4GeTYWZsKWw"
  }]
}`;

const getRouteCode = `POST /api/v1/routes
{
  "origin": { "lat": 37.7749, "lng": -122.4194 },
  "destination": { "lat": 37.3382, "lng": -121.8863 },
  "mode": "driving",
  "avoid_tolls": true
}
Response: 200 OK
{
  "routes": [{
    "route_id": "r-9921",
    "distance_meters": 72400,
    "duration_seconds": 3420,
    "duration_in_traffic_seconds": 4200,
    "encoded_polyline": "_p~iF~ps|U_ulLnnqC_mqNvxq\`@",
    "maneuvers": [
      {
        "instruction": "Turn left onto Market St",
        "distance_meters": 800,
        "duration_seconds": 120
      }
    ]
  }]
}`;

const postgresSchemaCode = `-- Road segments model edges
CREATE TABLE road_segments (
    segment_id      BIGINT PRIMARY KEY,
    start_node_id   BIGINT NOT NULL,
    end_node_id     BIGINT NOT NULL,
    road_name       TEXT,
    road_class      VARCHAR(30),
    length_meters   FLOAT,
    speed_limit_kmh INT,
    one_way         BOOLEAN DEFAULT FALSE,
    toll            BOOLEAN DEFAULT FALSE,
    geometry        GEOMETRY(LineString, 4326),
    country_code    CHAR(2)
);
CREATE INDEX idx_road_segments_geom ON road_segments USING GIST(geometry);

-- Nodes represent junctions
CREATE TABLE road_nodes (
    node_id         BIGINT PRIMARY KEY,
    lat             DECIMAL(10,7),
    lng             DECIMAL(10,7),
    geometry        GEOMETRY(Point, 4326)
);
CREATE INDEX idx_road_nodes_geom ON road_nodes USING GIST(geometry);`;

const redisCacheCode = `# Segment Congestion speeds (stale in 120s)
Key: traffic:{segment_id} -> Hash { avg_speed, congestion_level, updated_at }

# Popular geocoding locations (stale in 24 hours)
Key: geocode:{address_hash} -> JSON { lat, lng, formatted_address }`;



const kafkaEventDesign = `Topic: map_rendering_navigation-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "map_rendering_navigation-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: map_rendering_navigation-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Map Rendering and Navigation System like Google Maps: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrorsForProblem("54-map-rendering-navigation");
export const content: ProblemContent = {
  slug: "54-map-rendering-navigation",
  category: "gis",
  title: "Design a Map Rendering and Navigation System like Google Maps",
  order: 54,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Map rendering</strong>: Display interactive, zoomable, pannable maps with satellite, terrain, and traffic layers.</li>
          <li><strong>Geocoding</strong>: Convert human-readable addresses to geospatial coordinates and vice versa (reverse geocoding).</li>
          <li><strong>Route planning</strong>: Calculate optimal routes between origin and destination across multiple modes (driving, walking, cycling, transit).</li>
          <li><strong>Turn-by-turn navigation</strong>: Real-time guided navigation with voice prompts, route progression, and lane guidance.</li>
          <li><strong>Live traffic</strong>: Display real-time traffic conditions and dynamically reroute when congestion or incidents are detected.</li>
          <li><strong>Search places</strong>: Query points of interest (POIs like restaurants, gas stations, hospitals) by name, category, or distance.</li>
          <li><strong>ETA estimation</strong>: Accurately estimate time of arrival considering real-time traffic speeds, road class, and speed limits.</li>
          <li><strong>Offline maps</strong>: Download designated map regions to enable basic offline search, rendering, and route computation.</li>
          <li><strong>Street View</strong>: Provide 360° panoramic street-level imagery.</li>
          <li><strong>User contributions</strong>: Support real-time incident reports (accidents, speed traps, road closures).</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Interactive map tiles must render in &lt; 200 ms. Route planning queries must return in &lt; 1 second.</li>
          <li><strong>High Availability</strong>: 99.99% availability (navigation failure while driving is highly disruptive and unsafe).</li>
          <li><strong>Scalability</strong>: Support 1B+ MAU, 300M DAU, and 50M+ concurrent active navigation sessions.</li>
          <li><strong>Accuracy</strong>: Route paths must strictly follow road rules; ETA estimations must stay within ±10% margin of actual time.</li>
          <li><strong>Freshness</strong>: Traffic telemetry must aggregate and refresh every 30–60 seconds.</li>
          <li><strong>Bandwidth Efficiency</strong>: Minimize cellular data transfer (mandatory use of compact Vector protobuf tiles instead of raw Raster images).</li>
          <li><strong>Global Coverage</strong>: Scale to every country, supporting regional rules, traffic signs, and localized address formats.</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <div className="stack-md">
          <CapacityTable rows={capacityRows} />
          <CodeBlock language="text" code={tileIoEstCode} />
        </div>
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            The architecture divides the system into three main engines: <strong>Tile Service</strong> (renders visual map partitions), 
            <strong>Routing & Navigation Engine</strong> (computes shortest/optimal paths), and <strong>Traffic Service</strong> (collects GPS telemetry 
            and computes edge weights).
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>1. Map Tile System: Pyramids & Vector Formats ⭐</h3>
            <p>
              The world map is represented as a tile pyramid. Zoom Level 0 covers the entire planet in one 256×256 px tile. 
              Each subsequent zoom level quadruples the number of tiles (2<sup>z</sup> × 2<sup>z</sup> grid). Zoom 18 street-level 
              contains ~69 billion tiles.
            </p>
            <p><strong>Vector Tiles vs Raster Tiles:</strong></p>
            <ContentTable
              headers={["Aspect", "Raster Tiles (Traditional)", "Vector Tiles (Modern) ⭐"]}
              rows={[
                { "Aspect": "Data Content", "Raster Tiles (Traditional)": "Pre-rendered static PNG/JPEG images", "Vector Tiles (Modern) ⭐": "Raw geometric coordinates (roads, buildings, labels)" },
                { "Aspect": "Client Effort", "Raster Tiles (Traditional)": "Low (displays pre-drawn pixels)", "Vector Tiles (Modern) ⭐": "High (WebGL client GPU rendering)" },
                { "Aspect": "Dynamic Rotation", "Raster Tiles (Traditional)": "Poor (blurry/pixelated text)", "Vector Tiles (Modern) ⭐": "Flawless (vectors re-align instantly)" },
                { "Aspect": "Styling / Themes", "Raster Tiles (Traditional)": "Requires full server-side re-render", "Vector Tiles (Modern) ⭐": "Instant (client stylesheet swap)" },
                { "Aspect": "Network Size", "Raster Tiles (Traditional)": "~20–50 KB per tile", "Vector Tiles (Modern) ⭐": "~5–15 KB per tile (Google Protobuf MVT)" },
                { "Aspect": "Offline Feasibility", "Raster Tiles (Traditional)": "Extremely bulky (hundreds of GBs)", "Vector Tiles (Modern) ⭐": "Highly viable (highly compressed geometries)" }
              ]}
            />
          </section>

          <section>
            <h3>2. Routing Engine: Algorithms & Customizations ⭐</h3>
            <p>
              The road network is modeled as a weighted directed graph (~2B nodes, ~5B edges). Since a standard Dijkstra search 
              would take minutes for continental paths, optimized variations are deployed:
            </p>
            <ul>
              <li><strong>Contraction Hierarchies (CH)</strong>: A pre-processing step that eliminates "unimportant" minor nodes (cul-de-sacs, residential alleys) 
              and inserts "shortcut" edges. Bidirectional Dijkstra searches UP the hierarchy from both origin and destination. Yields sub-millisecond continental searches. 
              However, CH handles real-time traffic updates poorly due to long pre-processing recalculation times.</li>
              <li><strong>Customizable Route Planning (CRP)</strong>: Divides the global road network graph into nested geometric cells. Pre-computes boundary-to-boundary 
              clique paths within each partition. When live traffic changes edge speeds, only affected cells are re-evaluated, keeping queries exceptionally fast.</li>
              <li><strong>ALT (A*, Landmarks, Triangle Inequality)</strong>: Uses pre-selected landmark nodes to bound heuristics, offering a flexible middle-ground that easily supports live weight updates.</li>
            </ul>
          </section>

          <section>
            <h3>3. Traffic Service: Real-Time Map Matching (HMM) ⭐</h3>
            <p>
              Telemetric GPS coordinates sent by mobile clients are inherently noisy (±10m drift). Snapping these coordinates to the road graph 
              requires the <strong>Hidden Markov Model (HMM)</strong>.
            </p>
            <p>
              If a driver travels near an elevated freeway overpass and a parallel minor service road below, a simple "closest segment" 
              metric might snap them to the service road. An HMM considers the sequence of past transitions. If the vehicle is registering 
              speeds of 100 km/h, the transition matrix dictates that they must be on the highway. Flink aggregates segment speeds in 60s windows.
            </p>
          </section>

          <section>
            <h3>4. Navigation Service: Maneuvers & Rerouting</h3>
            <p>
              The initial route is computed server-side due to complete access to historical/live traffic data. The client monitors progression 
              locally (allowing offline guidance). If the GPS coordinates deviate &gt; 50m from the planned path, a local routing fallback triggers 
              immediate rerouting, while asynchronously updating the server for optimal traffic adjustments.
            </p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>

        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Get Vector Map Tiles</h3>
            <CodeBlock language="http" code={getTilesCode} />
          </section>

          <section>
            <h3>Geocoding (Address to Coordinates)</h3>
            <CodeBlock language="http" code={geocodeCode} />
          </section>

          <section>
            <h3>Get Route Path</h3>
            <CodeBlock language="http" code={getRouteCode} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>

        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>PostgreSQL + PostGIS Schema (Road Graph Source of Truth)</h3>
            <CodeBlock language="sql" code={postgresSchemaCode} />
          </section>

          <section>
            <h3>Redis Transient Caching Structure</h3>
            <CodeBlock language="text" code={redisCacheCode} />
          </section>

          <section>
            <h3>Routing Engine In-Memory Graph Memory Cost</h3>
            <p>
              To maintain sub-millisecond route checks, the entire global road graph is hosted in RAM across region shards:
            </p>
            <ul>
              <li><strong>Nodes</strong>: 2 Billion × 16 Bytes (ID, coordinates, level) = 32 GB.</li>
              <li><strong>Edges</strong>: 5 Billion × 32 Bytes (from, to, weight, attributes) = 160 GB.</li>
              <li><strong>CH Shortcuts</strong>: ~3 Billion × 32 Bytes = 96 GB.</li>
              <li><strong>Total Memory Footprint</strong>: ~288 GB (sharded into 20 global region servers of ~50-150 GB each).</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Scenario Concern", "System Solution Design"]}
            rows={[
              { "Scenario Concern": "Tile Service Ingestion Failure", "System Solution Design": "CDNs absorb &gt; 95% of traffic. Underlying render servers are decoupled via origin shields to prevent thundering herd." },
              { "Scenario Concern": "Routing Server Crash", "System Solution Design": "Routing microservices are completely stateless. Replicas partition graph data and use health check ALB failovers." },
              { "Scenario Concern": "Live Traffic Outage", "System Solution Design": "If Flink streaming fails, fall back to historical speeds mapped to the specific weekday and hour of the day." },
              { "Scenario Concern": "GPS Connection Drop (e.g. Tunnel)", "System Solution Design": "Client-side dead reckoning tracks movement using internal accelerometer and gyroscope heading sensors." },
              { "Scenario Concern": "Cross-Region Routing Splice", "System Solution Design": "Border gateway nodes are replicated across regional memory shards; routing combines local paths with border matrices." }
            ]}
          />

          <section>
            <h3>Tunnel Outage Recovery Protocol ⭐</h3>
            <p>
              When a user enters a prolonged signal dead-zone (e.g., driving through a 5-minute mountain tunnel):
            </p>
            <ol>
              <li>The mobile client holds the pre-computed maneuvers and route polyline in local memory.</li>
              <li>The GPS receiver tracks coordinate changes without cellular connectivity.</li>
              <li>Guidance calculations run on the client, updating ETA locally and triggering voice warnings.</li>
              <li>Once connection returns, buffered coordinates are sent back to Flink to refine dynamic traffic segments.</li>
            </ol>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>1. Polyline Delta Compression ⭐</h3>
            <p>
              Sending raw arrays of floats for a long route (e.g. 5,000 lat/lng coordinates from SF to LA) would consume ~200 KB. 
              Google's <strong>Encoded Polyline Algorithm</strong> uses delta compression (only encoding small variations from the previous point) 
              and base64-like character sets. This reduces the route coordinates footprint to ~15 KB (a 13× reduction), saving massive mobile data.
            </p>
          </section>

          <section>
            <h3>2. Offline Map Bounding-Box Downloads</h3>
            <p>
              When a user downloads an offline city pack (e.g., "San Francisco" region):
            </p>
            <ul>
              <li><strong>Vector Tiles</strong>: Pre-fetched zoom 0–16 MVT blocks for the bounding box (~500 MB).</li>
              <li><strong>Local Graph</strong>: Highly simplified local road graph with contraction hierarchies (~140 MB).</li>
              <li><strong>POI Search</strong>: Local SQLite-indexed places directory containing categories (~50 MB).</li>
              <li><strong>Total Weight</strong>: ~700 MB. Delivers full search and navigation offline, pulling delta updates weekly.</li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Separate tile serving (CDN-cached vector MVT pyramids) from routing (graph-based pathfinding) — they have different latency and storage profiles.</li>
              <li>Serve map tiles as vector MVT bundles at zoom levels 0–18, cached at CDN edge — clients render locally, saving bandwidth vs raster PNGs.</li>
              <li>Preprocess road networks with Contraction Hierarchies offline so A* queries on mobile complete in &lt;50ms on a simplified local graph.</li>
              <li>Compress route polylines with Google's encoded polyline algorithm — 5000 coordinates shrink from ~200 KB to ~15 KB (13× reduction).</li>
              <li>Support offline city packs: pre-fetch zoom 0–16 tiles + simplified road graph + local POI SQLite (~700 MB per city).</li>
              <li>Apply tile cache invalidation by versioning tile sets — push delta updates weekly rather than re-downloading full packs.</li>
              <li>Quantify tile storage: zoom 0–18 global coverage ≈ billions of tiles — only pre-render and cache tiles within active viewport + buffer.</li>
              <li>Common pitfall: serving raster PNG tiles at high zoom levels — storage and bandwidth scale exponentially and mobile rendering becomes sluggish.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>1. Map Tile Pre-Rendering vs On-Demand</h3>
            <p>
              Pre-rendering all 70B street-level tiles would require ~700 TB of storage and weeks of compute. 
              Any minor map correction (e.g., updating a park layout) would require costly re-rendering. 
              The system chooses a **hybrid** approach: pre-render global zoom levels 0–12 and highly popular metropolitan 
              centers (covering 90% of views). Everything else is rendered on-demand and cached with dynamic TTL invalidation tags.
            </p>
          </section>

          <section>
            <h3>2. In-Memory Routing vs SQL pgRouting</h3>
            <p>
              Using SQL extensions like <code>pgRouting</code> is simple but performs disk-bound calculations, bottlenecking under load. 
              Creating a specialized C++ in-memory routing service (like OSRM or Valhalla) requires massive sharded RAM clusters (~288 GB), 
              but guarantees sub-millisecond continental queries, fully justifying the infrastructure cost.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
