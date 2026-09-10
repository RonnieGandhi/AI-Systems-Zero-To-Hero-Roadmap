import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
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



const kafkaEventDesign = `Topics:
  traffic-telemetry — partition key: device_id (GPS pings from navigation clients)
  incident-reports — partition key: road_segment_id
  Partitions: 128; Retention: 24 hours; RF=3

Producer events:
  traffic-telemetry: { device_id, lat, lng, speed_mps, heading, timestamp }
  incident-reports: { segment_id, type, severity, reporter_id, timestamp }

Consumer groups:
  1. traffic-flink — HMM map-match → aggregate speed per segment → Redis traffic:{segment_id}
  2. tile-regenerator — trigger traffic overlay tile regen every 60s
  3. routing-updater — push congestion weights to Contraction Hierarchies index

Read path: Routing Service reads Redis segment speeds for real-time edge weights
DLQ: traffic-telemetry-dlq; alert when Flink lag > 90s`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "54-map-rendering-navigation",
  category: "geo-location",
  difficulty: "hard",
  companies: ["Google", "Apple", "Uber", "Mapbox"],
  relatedConcepts: ["12-caching-patterns-and-invalidation", "16-cdn-and-edge-delivery", "09-sharding-and-partitioning", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "54-map-rendering-navigation",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Start with the tile pyramid and why CDN cache hits matter at 2M tile requests/sec. Cover vector MVT vs raster and basic route planning.",
      "arch50": "Add contraction hierarchies vs CRP for live traffic, HMM map matching on 10M GPS points/sec, and turn-by-turn reroute logic.",
      "arch75": "Staff: 500 TB tile cache tiering, 20 GB/s CDN egress math, Flink traffic aggregation windows, and offline region packaging."
    },
    "preamble": {
      "prompt": "Design a map rendering and navigation system like Google Maps. Users pan and zoom interactive maps, search places, get driving directions with live traffic, and receive turn-by-turn guidance while driving.",
      "clarifyingQuestions": [
        {
          "question": "Vector tiles or pre-rendered raster tiles?",
          "why": "Vector MVT at ~10 KB per tile vs 20–50 KB raster changes CDN bandwidth math at 2M requests/sec."
        },
        {
          "question": "How fresh must traffic data be for routing?",
          "why": "Sub-minute traffic needs Flink aggregation and CRP/ALT routing, not static contraction hierarchies alone."
        },
        {
          "question": "Is offline navigation in scope?",
          "why": "Offline shifts storage to device and requires downloadable vector region packs instead of CDN-only serving."
        },
        {
          "question": "What's the peak concurrent navigation session count?",
          "why": "50M active sessions means reroute and ETA push load is separate from tile read QPS."
        }
      ],
      "inScope": [
        "Vector tile pyramid and CDN delivery",
        "Geocoding and place search",
        "Route planning with live traffic weights",
        "Turn-by-turn navigation and rerouting",
        "GPS telemetry ingestion and map matching",
        "Traffic aggregation for edge speed updates"
      ],
      "outOfScope": [
        "Ride dispatch and driver matching (#19)",
        "Raw map data collection / OSM ingestion pipelines",
        "Street View imagery capture"
      ],
      "assumptions": [
        "300M DAU, 2M tile requests/sec, 100K route calculations/sec",
        "Traffic telemetry refreshes every 30–60 seconds",
        "99.99% availability — navigation failure while driving is unsafe"
      ]
    },
    "probes": [
      {
        "question": "Why use vector tiles instead of raster at 2M requests/sec?",
        "answer": "Raster tiles are pre-rendered PNGs at ~20–50 KB each. At 2M requests/sec that's 40–100 GB/s egress before CDN caching. Vector MVT tiles carry raw geometry at ~5–15 KB and the client GPU renders them, so theme changes and rotation don't need a server re-render. CDN cache hit ratio above 95% brings effective origin load to ~100 GB/s, still dominated by bandwidth cost. Raster only wins for satellite imagery layers where vectors can't represent pixels.",
        "level": "senior"
      },
      {
        "question": "How do contraction hierarchies make continental routing sub-millisecond?",
        "answer": "The road graph has ~2B nodes and ~5B edges — naive Dijkstra is minutes. CH preprocessing removes unimportant nodes and adds shortcut edges. Bidirectional search goes UP the hierarchy from origin and destination, touching only ~100 nodes. Query time drops to sub-ms. Trade-off: CH rebuild takes hours when the base graph changes, so it's poor for minute-by-minute traffic updates. Pair CH with a traffic overlay layer or use CRP/ALT when live weights matter.",
        "level": "senior"
      },
      {
        "question": "How does HMM map matching fix GPS snapping on freeway overpasses?",
        "answer": "Raw GPS drifts ±10m. A naive closest-segment snap might put a car doing 100 km/h on a parallel service road under the freeway. HMM treats candidate segments as hidden states and transition probabilities favor physically plausible paths. Flink consumes 10M GPS points/sec, emits segment-speed aggregates in 60-second windows, and writes traffic:{segment_id} to Redis with 120s TTL. Wrong snapping corrupts traffic speeds for entire corridors.",
        "level": "senior"
      },
      {
        "question": "When does the client reroute locally vs calling the server?",
        "answer": "Initial route is server-side with full traffic graph access. During navigation the client tracks position against the polyline. Deviation > 50m triggers immediate local reroute using cached road tiles so the driver isn't waiting on a round trip. Server reroute runs async with fresher traffic and pushes an updated polyline over the session WebSocket. This keeps perceived latency under 200ms even when the routing API p99 is 800ms.",
        "level": "staff"
      },
      {
        "question": "What breaks first when rush-hour traffic doubles GPS ingest?",
        "answer": "Kafka partition hot spots. Partitioning by device_id keeps ordering per vehicle but a dense metro cell can land thousands of devices on few partitions. Flink backpressure raises end-to-end traffic freshness from 60s to 3+ minutes, and ETAs drift. Fix: secondary partition key by H3 cell at resolution 7, scale Flink task managers per metro, and alert on consumer lag per region before routing SLO burns.",
        "level": "senior"
      },
      {
        "question": "How do you tier the 500 TB tile cache?",
        "answer": "Zoom 0–10 tiles are global and tiny — keep on CDN edge permanently. Zoom 11–15 are city-level hot paths — cache in regional POPs with 24h TTL. Zoom 16–18 street level is long-tail — origin fetch on miss, cache 1h. Pre-warm tiles along active navigation corridors when a session starts. Storage cost: ~500 TB on SSD edge vs recomputing MVT from PostGIS on every miss at 2M RPS is impossible.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1 — Single-region tiles + basic routing",
        "description": "PostGIS road graph, pre-rendered MVT tiles on S3 behind CloudFront, Dijkstra routing with static edge weights. Geocode cached in Redis.",
        "components": [
          "PostGIS road_segments + road_nodes",
          "S3 + CDN tile serving",
          "Monolith Routing Service",
          "Redis geocode cache"
        ],
        "trigger": "Route p99 exceeds 1s on 50km trips; CDN miss ratio spikes above 10% during commute hours"
      },
      {
        "phase": "Phase 2 — Live traffic + CH preprocessing",
        "description": "Kafka ingests 10M GPS points/sec. Flink aggregates segment speeds. Contraction hierarchies for sub-ms queries. CRP partitions for traffic overlay updates without full CH rebuild.",
        "components": [
          "Kafka + Flink traffic pipeline",
          "Redis traffic:{segment_id}",
          "CH preprocessed graph (300 GB in-memory per region)",
          "Navigation session service with WebSocket ETA push"
        ],
        "trigger": "50M concurrent navigation sessions; traffic stale > 2 min visible in ETA complaints"
      },
      {
        "phase": "Phase 3 — Global scale with regional graphs",
        "description": "Shard road graph by country/region. Multi-region CDN with geo-DNS. Offline region packs for top 500 cities. Incident reports from users feed back into traffic graph within 90s.",
        "components": [
          "Regional routing clusters (graph loaded per metro)",
          "Multi-CDN failover",
          "Offline vector pack generator",
          "User incident Kafka topic → traffic edge closure"
        ],
        "trigger": "Cross-continental routing latency; data residency requirements for EU road telemetry"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Tile load p99 latency",
          "target": "< 200 ms",
          "rationale": "Pan/zoom must feel instant; CDN cache hit path is ~20ms, miss path budget is 180ms"
        },
        {
          "metric": "Route calculation p99",
          "target": "< 1 s",
          "rationale": "Users accept a spinner on directions; CH query is ms, traffic overlay + polyline encoding fills the rest"
        },
        {
          "metric": "Navigation availability",
          "target": "99.99%",
          "rationale": "Active drivers lose guidance on outage — safety and liability concern"
        },
        {
          "metric": "Traffic data freshness",
          "target": "< 60 s end-to-end",
          "rationale": "Stale traffic makes ETAs wrong by 10+ minutes in congestion events"
        }
      ],
      "incidents": [
        {
          "scenario": "CDN origin overload during map app update",
          "detection": "Tile 5xx rate > 0.5%; CDN miss ratio jumps from 5% to 40%",
          "mitigation": "Enable stale-while-revalidate; throttle zoom-18 fetches; pre-warm top 100 metro bounding boxes"
        },
        {
          "scenario": "Flink lag corrupts traffic speeds",
          "detection": "Consumer lag > 120s on traffic-aggregation job; ETA error rate alert",
          "mitigation": "Fall back to historical speed profiles per segment; scale Flink parallelism; drain hot partitions"
        },
        {
          "scenario": "CH graph corruption after bad road data import",
          "detection": "Routes through pedestrian-only paths; spike in user reroute events",
          "mitigation": "Rollback to previous graph snapshot; disable affected region; serve last-known-good routes"
        }
      ],
      "costDrivers": [
        "CDN egress: 2M tile req/sec × 10 KB × (1 - cache_hit) ≈ 20 GB/s at 95% hit rate",
        "Kafka ingest: 10M GPS updates/sec × 100 B = 1 GB/s ingress storage",
        "Tile cache storage: ~500 TB SSD at edge POPs globally",
        "In-memory road graphs: ~300 GB RAM per major metro routing cluster"
      ],
      "multiRegion": "Tiles and static road data replicate globally via CDN — immutable content, easy. Live traffic is region-local: GPS from Tokyo feeds Tokyo segment speeds only. Cross-region routing stitches regional graphs at border cells. Active-active traffic ingest per region; no cross-region GPS replication needed."
    }
  } as any,
  title: "Design a Map Rendering and Navigation System like Google Maps",
  order: 54,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Narrow scope: tile serving, routing, or both. You&apos;ll want map tile CDN, turn-by-turn routing, and ETA — confirm real-time traffic integration scope.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: don&apos;t design the whole of Google Maps — pick tiles, routing, or traffic and go deep.</p>
          </div>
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
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Tile load under 100ms and route calculation under a few seconds for metro areas.</p>
          <ul>
            <li><strong>Low Latency</strong>: Interactive map tiles must render in &lt; 200 ms. Route planning queries must return in &lt; 1 second.</li>
            <li><strong>High Availability</strong>: 99.99% availability (navigation failure while driving is highly disruptive and unsafe).</li>
            <li><strong>Scalability</strong>: Support 1B+ MAU, 300M DAU, and 50M+ concurrent active navigation sessions.</li>
            <li><strong>Accuracy</strong>: Route paths must strictly follow road rules; ETA estimations must stay within ±10% margin of actual time.</li>
            <li><strong>Freshness</strong>: Traffic telemetry must aggregate and refresh every 30–60 seconds.</li>
            <li><strong>Bandwidth Efficiency</strong>: Minimize cellular data transfer (mandatory use of compact Vector protobuf tiles instead of raw Raster images).</li>
            <li><strong>Global Coverage</strong>: Scale to every country, supporting regional rules, traffic signs, and localized address formats.</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <div className="stack-md">
          <p>Tile pyramid storage and routing graph size for your coverage area drive CDN and server memory. At 2M tile requests/sec, CDN hit ratio is the headline metric — a 1% miss rate can overwhelm origin. Run zoom-level math before sizing SSD edge caches.</p>
          <CapacityTable rows={capacityRows} />
          <CodeBlock language="text" code={tileIoEstCode} />
        </div>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            Map serving splits into three paths: tile pyramids behind CDN (2M+ RPS at pan/zoom), routing on a preprocessed road graph (Contraction Hierarchies for sub-second queries), and optional live traffic overlay from a Kafka → Flink → Redis pipeline. Pick one path to go deep — interviewers rarely expect all three fully designed.
          </p>
          <p>
            Vector MVT tiles compress better than raster and scale with zoom; routing loads a regional CH graph (~300 GB in-memory per metro) and applies traffic edge weights from Redis before returning an encoded polyline.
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
          <p>Start with tile pyramid and CDN caching, then routing graph and A* / contraction hierarchies.</p>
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
          <p>Show tile URL pattern and routing request/response at minimum.</p>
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

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Separate tile serving (CDN-cached vector MVT pyramids)… (5 min)</li>
                  <li>Serve map tiles as vector MVT bundles at zoom levels… (6 min)</li>
                  <li>Preprocess road networks with Contraction Hierarchies… (5 min)</li>
                  <li>Compress route polylines with Google's encoded… (5 min)</li>
                  <li>Support offline city packs: pre-fetch zoom 0–16 tiles… (4 min)</li>
                </ul>
              </li>
              <li>Separate tile serving (CDN-cached vector MVT pyramids) from routing (graph-based pathfinding) — they have different latency and storage profiles.</li>
              <li>Serve map tiles as vector MVT bundles at zoom levels 0–18, cached at CDN edge — clients render locally, saving bandwidth vs raster PNGs.</li>
              <li>Preprocess road networks with Contraction Hierarchies offline so A* queries on mobile complete in &lt;50ms on a simplified local graph.</li>
              <li>Compress route polylines with Google's encoded polyline algorithm — 5000 coordinates shrink from ~200 KB to ~15 KB (13× reduction).</li>
              <li>Support offline city packs: pre-fetch zoom 0–16 tiles + simplified road graph + local POI SQLite (~700 MB per city).</li>
              <li>Apply tile cache invalidation by versioning tile sets — push delta updates weekly rather than re-downloading full packs.</li>
              <li>Quantify tile storage: zoom 0–18 global coverage ≈ billions of tiles — only pre-render and cache tiles within active viewport + buffer.</li>
              <li>On mobile, downsample GPS to ~1 Hz while moving and pause updates when stationary — saves battery without hurting turn-by-turn.</li>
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
          <p>Vector vs raster tiles, offline maps, and traffic-aware vs static routing.</p>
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
