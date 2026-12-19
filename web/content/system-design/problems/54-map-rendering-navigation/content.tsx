import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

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
   - 2M tile requests/sec x 10 KB avg vector tile size = 20 GB/s egress bandwidth (handled by CDNs).
2. Traffic telemetry data ingest:
   - 10M GPS updates/sec x 100 bytes/update = 1 GB/s ingress. Kafka handles this with dynamic partitioning.`;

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
  traffic-telemetry: partition key: device_id (GPS pings from navigation clients)
  incident-reports: partition key: road_segment_id
  Partitions: 128; Retention: 24 hours; RF=3

Producer events:
  traffic-telemetry: { device_id, lat, lng, speed_mps, heading, timestamp }
  incident-reports: { segment_id, type, severity, reporter_id, timestamp }

Consumer groups:
  1. traffic-flink: HMM map-match -> aggregate speed per segment -> Redis traffic:{segment_id}
  2. tile-regenerator: trigger traffic overlay tile regen every 60s
  3. routing-updater: push congestion weights to Contraction Hierarchies index

Read path: Routing Service reads Redis segment speeds for real-time edge weights.
DLQ: traffic-telemetry-dlq, alerting when Flink lag exceeds 90 seconds.`;

const commonApiErrors = buildApiErrors([], []);

export const content: ProblemContent = {
  slug: "54-map-rendering-navigation",
  quickCard: {
    kind: "hld",
    archetype: "Three decoupled paths: CDN-cached vector tiles, routing on an in-memory Contraction Hierarchies graph, and a Kafka and Flink pipeline feeding live edge weights.",
    decisions: [
      { choice: "Vector MVT tiles instead of raster PNGs", why: "Tiles are about 5 to 15 KB against 20 to 50 KB, and the client GPU restyles and rotates them without a server re-render." },
      { choice: "Contraction Hierarchies for the road graph", why: "Shortcut edges let a bidirectional search finish in under 1 ms, where plain Dijkstra over about 2B nodes takes minutes." },
      { choice: "Customizable Route Planning once live traffic matters", why: "A CH rebuild takes hours, while CRP re-evaluates only the graph cells whose edge speeds changed." },
      { choice: "HMM map matching before aggregating segment speeds", why: "GPS drifts by 10m, so nearest-segment snapping puts a fast car on the service road below the freeway. Transition odds fix it." },
      { choice: "Server plans the route, client reroutes locally past 50m", why: "Cached tiles let the phone reroute with no pause, then it asks the routing service for the traffic-optimized path in the background." },
    ],
    numbers: [
      { label: "tile requests per second", value: "~2 Million" },
      { label: "route calculations per second", value: "100K" },
      { label: "GPS updates per second", value: "10 Million" },
      { label: "tile load p99 target", value: "< 200 ms" },
    ],
    failures: [
      { what: "CDN origin overloads after a map app update", fix: "Serve stale-while-revalidate, rate limit zoom-18 requests and pre-warm the top 100 metropolitan areas." },
      { what: "Flink lag leaves traffic speeds stale", fix: "Route on per-segment historical speed profiles, add task managers and drain the congested partitions." },
      { what: "A bad road data import corrupts the CH graph", fix: "Roll back to the previous graph snapshot and disable routing in the affected region until it is rebuilt." },
    ],
    followUps: [
      "Rush hour doubles GPS ingest and Kafka partitions run hot. What changes first?",
      "How do you ship offline city packs and keep them fresh without a full re-download?",
      "How do you keep the route polyline small for a trip with thousands of points?",
    ],
  },
  category: "geo-location",
  difficulty: "hard",
  companies: ["Google", "Apple", "Uber", "Mapbox"],
  relatedConcepts: ["12-caching-patterns-and-invalidation", "16-cdn-and-edge-delivery", "09-sharding-and-partitioning", "31-system-design-interview-patterns", "41-geospatial-indexing-geohash-quadtree-and-s2"],
  seniorDepth: {
    slug: "54-map-rendering-navigation",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Start with the tile pyramid and explain why CDN cache hits matter at 2M tile requests per second. Contrast vector MVT vs raster tiles and outline basic route planning.",
      arch50: "Detail contraction hierarchies vs customizable route planning for live traffic, Hidden Markov Model map matching on 10M GPS points per second, and turn-by-turn rerouting.",
      arch75: "Staff: analyze 500 TB tile cache tiering, 20 GB/s CDN egress calculations, Flink traffic aggregation windows, and offline region packaging."
    },
    preamble: {
      prompt: "Design a map rendering and navigation system like Google Maps. Users can pan and zoom interactive maps, search points of interest, compute driving directions with live traffic, and receive turn-by-turn guidance while driving.",
      clarifyingQuestions: [
        {
          question: "Vector tiles or pre-rendered raster tiles?",
          why: "Vector MVT tiles at ~10 KB per tile vs 20 to 50 KB raster tiles drastically changes CDN egress economics at 2M requests per second."
        },
        {
          question: "How fresh must traffic data be for routing?",
          why: "Sub-minute traffic updates require Flink stream aggregation and Customizable Route Planning rather than static contraction hierarchies alone."
        },
        {
          question: "Is offline navigation in scope?",
          why: "Offline navigation shifts storage to client devices and requires downloadable vector region packages rather than online-only tile serving."
        },
        {
          question: "What is the peak concurrent navigation session count?",
          why: "50M active sessions creates a continuous reroute and ETA push workload that is distinct from map tile viewing QPS."
        }
      ],
      inScope: [
        "Vector tile pyramid and CDN delivery",
        "Geocoding and place search",
        "Route planning with live traffic weights",
        "Turn-by-turn navigation and rerouting",
        "GPS telemetry ingestion and map matching",
        "Traffic aggregation for edge speed updates"
      ],
      outOfScope: [
        "Ride dispatch and driver matching systems",
        "Raw map data collection and OSM ingestion pipelines",
        "Street View imagery capture"
      ],
      assumptions: [
        "300M DAU, 2M tile requests per second, and 100K route calculations per second.",
        "Traffic telemetry refreshes every 30 to 60 seconds.",
        "99.99% availability, because navigation failure while driving creates severe safety and liability risks."
      ]
    },
    probes: [
      {
        question: "Why use vector tiles instead of raster at 2M requests/sec?",
        answer: "Raster tiles are pre-rendered PNG images requiring 20 to 50 KB each, which generates 40 to 100 GB/s of egress before CDN caching at 2M requests per second. Vector MVT tiles carry raw geometry in protobuf format at only 5 to 15 KB and allow the client GPU to render them dynamically. This enables dynamic styling and rotation without server re-renders. A CDN cache hit ratio above 95% reduces effective origin load to ~100 GB/s.",
        level: "senior"
      },
      {
        question: "How do contraction hierarchies make continental routing sub-millisecond?",
        answer: "The global road graph contains ~2B nodes and ~5B edges, making standard Dijkstra search require minutes. Contraction Hierarchies (CH) pre-process the graph by eliminating lower-importance nodes and inserting shortcut edges. A bidirectional search moves up the hierarchy from origin and destination, evaluating only ~100 nodes and returning in under 1 ms. Because rebuilding CH takes hours, it is paired with traffic overlays or Customizable Route Planning (CRP) when live traffic updates are required.",
        level: "senior"
      },
      {
        question: "How does HMM map matching fix GPS snapping on freeway overpasses?",
        answer: "Raw GPS signals drift by ±10m. A naive closest-segment search might snap a car moving at 100 km/h to a parallel service road underneath a freeway. A Hidden Markov Model (HMM) evaluates candidate road segments as hidden states, where transition probabilities favor physically plausible paths given vehicle speed and heading. Apache Flink aggregates 10M GPS updates per second into 60-second windows and writes segment speeds to Redis with a 120-second TTL.",
        level: "senior"
      },
      {
        question: "When does the client reroute locally vs calling the server?",
        answer: "Initial route computation runs server-side with access to the global live traffic graph. During navigation, the mobile client tracks location against the route polyline. If the vehicle deviates by more than 50 meters, the client immediately calculates a local reroute using cached road tiles to avoid driver hesitation. Concurrently, it queries the routing service asynchronously to fetch traffic-optimized global adjustments.",
        level: "staff"
      },
      {
        question: "What breaks first when rush-hour traffic doubles GPS ingest?",
        answer: "Kafka partition hot spots emerge. Partitioning by device_id maintains vehicle-level ordering, but high vehicle density in a metropolitan area can overwhelm assigned partitions. Flink backpressure can elevate traffic latency from 60 seconds to over 3 minutes. Mitigations include compound partitioning using H3 spatial cells at resolution 7, scaling Flink workers per metro area, and setting alerts on consumer lag.",
        level: "senior"
      },
      {
        question: "How do you tier the 500 TB tile cache?",
        answer: "Zoom 0 to 10 tiles are global and compact, kept permanently on the CDN edge. Zoom 11 to 15 are city-level hot paths, cached in regional POPs with a 24-hour TTL. Zoom 16 to 18 street-level tiles represent the long-tail, fetched from origin on miss and cached for 1 hour. Active navigation sessions pre-warm tiles along their anticipated route corridor.",
        level: "staff"
      }
    ],
    evolution: [
      {
        phase: "Phase 1: Single-region tiles with basic routing",
        description: "PostGIS road graph, pre-rendered MVT tiles on S3 behind CloudFront, and Dijkstra routing with static speed limit edge weights.",
        components: [
          "PostGIS road_segments and road_nodes",
          "S3 and CDN tile delivery",
          "Monolithic Routing Service",
          "Redis geocode cache"
        ],
        trigger: "Route calculations exceed 1 second on 50 km trips and commute-hour CDN miss rates spike above 10%"
      },
      {
        phase: "Phase 2: Live traffic with CH preprocessing",
        description: "Kafka stream ingesting 10M GPS pings per second, Flink aggregating segment speeds, Contraction Hierarchies providing sub-millisecond searches, and WebSocket session pushes.",
        components: [
          "Kafka and Flink traffic pipeline",
          "Redis segment speeds",
          "In-memory CH graph clusters",
          "Navigation session WebSocket gateway"
        ],
        trigger: "50M concurrent navigation sessions and stale traffic resulting in inaccurate ETAs"
      },
      {
        phase: "Phase 3: Global scale with regional graphs",
        description: "Road graph sharded by geographic territory, multi-region CDN routing, offline downloadable vector packages for top 500 cities, and automated road closure ingestion.",
        components: [
          "Regional routing clusters",
          "Multi-CDN geo-DNS failover",
          "Offline vector pack generator",
          "User incident event stream"
        ],
        trigger: "Cross-continental routing latency and European Union telemetry data residency mandates"
      }
    ],
    operational: {
      slos: [
        {
          metric: "Tile load p99 latency",
          target: "< 200 ms",
          rationale: "Pan and zoom interactions must feel instantaneous, so CDN cache hits resolve in ~20 ms with an origin miss budget of 180 ms"
        },
        {
          metric: "Route calculation p99",
          target: "< 1 s",
          rationale: "Users tolerate brief loading indicators, and the CH query executes in milliseconds while polyline encoding consumes the remaining window"
        },
        {
          metric: "Navigation availability",
          target: "99.99%",
          rationale: "Active drivers lose guidance on outage, which creates a critical safety and liability concern"
        },
        {
          metric: "Traffic data freshness",
          target: "< 60 s end-to-end",
          rationale: "Stale traffic creates severe ETA inaccuracies during dynamic traffic incidents"
        }
      ],
      incidents: [
        {
          scenario: "CDN origin overload during map app update",
          detection: "Tile 5xx error rate exceeds 0.5% and CDN cache miss ratio jumps from 5% to 40%",
          mitigation: "Enable stale-while-revalidate headers, rate limit zoom-18 requests, and pre-warm top 100 metropolitan areas"
        },
        {
          scenario: "Flink lag corrupts traffic speeds",
          detection: "Consumer lag exceeds 120 seconds on traffic aggregation pipelines",
          mitigation: "Fall back to historical speed profiles per segment, scale Flink task managers, and drain congested partitions"
        },
        {
          scenario: "CH graph corruption after bad road data import",
          detection: "Routes navigate through pedestrian paths, with a sharp spike in reroute events",
          mitigation: "Roll back to previous graph snapshot and disable routing in the affected region"
        }
      ],
      costDrivers: [
        "CDN egress: 2M tile req/sec x 10 KB x (1 - cache_hit) ≈ 20 GB/s at 95% hit rate",
        "Kafka ingest: 10M GPS updates/sec x 100 B = 1 GB/s ingress storage",
        "Tile cache storage: ~500 TB SSD at edge POPs globally",
        "In-memory road graphs: ~300 GB RAM per major metro routing cluster"
      ],
      multiRegion: "Tiles and static road data replicate globally via CDN as immutable content. Live traffic is region-local: GPS telemetry from Tokyo updates Tokyo segment speeds only. Cross-region routing stitches regional graphs at border boundary nodes."
    }
  },
  title: "Design a Map Rendering and Navigation System like Google Maps",
  order: 54,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Scope the problem carefully across tile rendering, routing, and real-time traffic telemetry. Key capabilities include map tile delivery via CDN, turn-by-turn route planning, and ETA calculations, while confirming the scope of live traffic integration.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: avoid designing the entirety of Google Maps. Focus deeply on either tiles, routing, or real-time traffic.</p>
          </div>
          <ul>
            <li><strong>Interactive Map Rendering</strong>: Render smooth, zoomable, pannable vector maps with satellite and live traffic overlays.</li>
            <li><strong>Geocoding &amp; Reverse Geocoding</strong>: Translate human-readable street addresses into geographic coordinates and vice versa.</li>
            <li><strong>Multi-Modal Route Planning</strong>: Compute optimal travel paths across driving, walking, cycling, and public transit modes.</li>
            <li><strong>Turn-by-Turn Navigation</strong>: Provide real-time maneuvers, voice prompts, and lane guidance as drivers progress.</li>
            <li><strong>Live Traffic &amp; Dynamic Rerouting</strong>: Ingest crowd-sourced vehicle telemetry to detect congestion and compute alternate paths. Related problems include the <Link prefetch={false} href="/system-design/problems/57-eta-calculation-service" className="content-internal-link">ETA Calculation Service</Link> and <Link prefetch={false} href="/system-design/problems/58-realtime-vehicle-tracking" className="content-internal-link">Real-Time Vehicle Tracking</Link>.</li>
            <li><strong>Place Search &amp; POI Discovery</strong>: Query points of interest by business name, category, and spatial proximity.</li>
            <li><strong>Accurate ETA Prediction</strong>: Estimate arrival times factoring in live segment speeds, intersection delays, and road classifications.</li>
            <li><strong>Offline Map Packs</strong>: Support pre-downloaded regional packs for basic offline search, rendering, and routing.</li>
            <li><strong>Incident Reporting</strong>: Allow motorists to submit real-time reports of road hazards, accidents, and speed cameras.</li>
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
          <p>Map tiles must load in under 200 ms and route planning must complete within 1 second for metropolitan areas.</p>
          <ul>
            <li><strong>Low Latency</strong>: Interactive vector tiles must render in under 200 ms, while route planning queries return in under 1 second.</li>
            <li><strong>High Availability</strong>: Achieve 99.99% availability, because navigation outages while driving create severe safety and liability issues.</li>
            <li><strong>Massive Scalability</strong>: Support 300M DAU, 2M tile requests per second, and 50M concurrent active navigation sessions.</li>
            <li><strong>High Accuracy</strong>: Routes must strictly obey legal driving maneuvers, one-way streets, and turn restrictions, keeping ETAs within ±10% of actual trip duration.</li>
            <li><strong>Data Freshness</strong>: Traffic telemetry must aggregate and refresh every 30 to 60 seconds.</li>
            <li><strong>Bandwidth Efficiency</strong>: Minimize mobile cellular data usage by leveraging compressed Vector protobuf tiles rather than heavy raster images. Explore <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">CDN and Edge Delivery</Link> for edge caching patterns.</li>
            <li><strong>Global Coverage</strong>: Provide worldwide geographic data, handling localized address schemas and international road regulations.</li>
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
          <p>Tile pyramid storage and routing graph size for your coverage area drive CDN and server memory. At 2M tile requests/sec, CDN hit ratio is the headline metric, because a 1% miss rate can overwhelm origin capacity. Run zoom-level math before sizing SSD edge caches.</p>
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
            Map serving splits into three paths: tile pyramids behind CDN (2M+ RPS at pan/zoom), routing on a preprocessed road graph (Contraction Hierarchies for sub-second queries), and optional live traffic overlay from a Kafka, Flink, and Redis pipeline. Pick one path to go deep, because interviewers rarely expect all three fully designed.
          </p>
          <p>
            Vector MVT tiles compress better than raster and scale with zoom. Routing loads a regional CH graph (~300 GB in-memory per metro) and applies traffic edge weights from Redis before returning an encoded polyline.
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
            <h3>1. Map Tile System: Pyramids and Vector Formats</h3>
            <p>Start with the tile pyramid and CDN edge caching hierarchy before explaining routing graphs and pathfinding algorithms.</p>
            <p>
              The world map is represented as a tile pyramid. Zoom Level 0 covers the entire planet in one 256x256 px tile.
              Each subsequent zoom level quadruples the number of tiles (2<sup>z</sup> x 2<sup>z</sup> grid). Zoom 18 street-level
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
                { "Aspect": "Network Size", "Raster Tiles (Traditional)": "~20 to 50 KB per tile", "Vector Tiles (Modern) ⭐": "~5 to 15 KB per tile (Google Protobuf MVT)" },
                { "Aspect": "Offline Feasibility", "Raster Tiles (Traditional)": "Extremely bulky (hundreds of GBs)", "Vector Tiles (Modern) ⭐": "Highly viable (highly compressed geometries)" }
              ]}
            />
          </section>

          <section>
            <h3>2. Routing Engine: Algorithms and Customizations</h3>
            <p>
              The road network is modeled as a weighted directed graph (~2B nodes, ~5B edges). Since a standard Dijkstra search
              would take minutes for continental paths, optimized variations are deployed:
            </p>
            <ul>
              <li><strong>Contraction Hierarchies (CH)</strong>: A pre-processing step that eliminates lower-importance minor nodes (cul-de-sacs, residential alleys)
                and inserts shortcut edges. Bidirectional Dijkstra searches UP the hierarchy from both origin and destination, yielding sub-millisecond continental searches.
                However, CH handles real-time traffic updates poorly due to long pre-processing recalculation times.</li>
              <li><strong>Customizable Route Planning (CRP)</strong>: Divides the global road network graph into nested geometric cells. Pre-computes boundary-to-boundary
                clique paths within each partition. When live traffic changes edge speeds, only affected cells are re-evaluated, keeping queries exceptionally fast.</li>
              <li><strong>ALT (A*, Landmarks, Triangle Inequality)</strong>: Uses pre-selected landmark nodes to bound heuristics, offering a flexible middle-ground that easily supports live weight updates.</li>
            </ul>
          </section>

          <section>
            <h3>3. Traffic Service: Real-Time Map Matching (HMM)</h3>
            <p>
              Telemetric GPS coordinates sent by mobile clients are inherently noisy (±10m drift). Snapping these coordinates to the road graph
              requires the <strong>Hidden Markov Model (HMM)</strong>.
            </p>
            <p>
              If a driver travels near an elevated freeway overpass and a parallel minor service road below, a simple closest-segment
              metric might snap them to the service road. An HMM considers the sequence of past transitions. If the vehicle registers
              speeds of 100 km/h, the transition matrix dictates that they must be on the highway. Flink aggregates segment speeds in 60s windows.
            </p>
          </section>

          <section>
            <h3>4. Navigation Service: Maneuvers and Rerouting</h3>
            <p>
              The initial route is computed server-side due to complete access to historical and live traffic data. The client monitors progression
              locally (allowing offline guidance). If the GPS coordinates deviate &gt; 50m from the planned path, a local routing fallback triggers
              immediate rerouting, while asynchronously updating the server for optimal traffic adjustments.
            </p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Traffic telemetry and incident reports publish to partitioned Kafka topics, driving stream aggregation in Flink and edge speed updates in Redis.</p>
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
            <h3>Map and Navigation Endpoints</h3>
            <p>The API exposes vector tile fetching, forward and reverse geocoding, and multi-modal route planning.</p>
            <h4>Get Vector Map Tiles</h4>
            <CodeBlock language="http" code={getTilesCode} />
            <h4>Geocoding (Address to Coordinates)</h4>
            <CodeBlock language="http" code={geocodeCode} />
            <h4>Get Route Path</h4>
            <CodeBlock language="http" code={getRouteCode} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <p>Structured error responses for unroutable origin-destination pairs, invalid bounding boxes, and rate limiting.</p>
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
              <li><strong>Nodes</strong>: 2 Billion x 16 Bytes (ID, coordinates, level) = 32 GB.</li>
              <li><strong>Edges</strong>: 5 Billion x 32 Bytes (from, to, weight, attributes) = 160 GB.</li>
              <li><strong>CH Shortcuts</strong>: ~3 Billion x 32 Bytes = 96 GB.</li>
              <li><strong>Total Memory Footprint</strong>: ~288 GB (sharded into 20 global region servers of ~50-150 GB each). For distribution details, see <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding and Partitioning</Link>.</li>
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
              { "Scenario Concern": "Tile Service Ingestion Failure", "System Solution Design": "CDNs absorb > 95% of traffic. Underlying render servers are decoupled via origin shields to prevent thundering herd." },
              { "Scenario Concern": "Routing Server Crash", "System Solution Design": "Routing microservices are completely stateless. Replicas partition graph data and use health check ALB failovers." },
              { "Scenario Concern": "Live Traffic Outage", "System Solution Design": "If Flink streaming fails, fall back to historical speeds mapped to the specific weekday and hour of the day." },
              { "Scenario Concern": "GPS Connection Drop (e.g. Tunnel)", "System Solution Design": "Client-side dead reckoning tracks movement using internal accelerometer and gyroscope heading sensors." },
              { "Scenario Concern": "Cross-Region Routing Splice", "System Solution Design": "Border gateway nodes are replicated across regional memory shards, and routing combines local paths with border matrices." }
            ]}
          />

          <section>
            <h3>Tunnel Outage Recovery Protocol</h3>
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
            <h3>1. Polyline Delta Compression</h3>
            <p>
              Sending raw arrays of floats for a long route (e.g. 5,000 lat/lng coordinates from SF to LA) would consume ~200 KB.
              Google's <strong>Encoded Polyline Algorithm</strong> uses delta compression (only encoding small variations from the previous point)
              and base64-like character sets. This reduces the route coordinates footprint to ~15 KB (a 13x reduction), saving massive mobile data.
            </p>
          </section>

          <section>
            <h3>2. Offline Map Bounding-Box Downloads</h3>
            <p>
              When a user downloads an offline city pack (e.g., &quot;San Francisco&quot; region):
            </p>
            <ul>
              <li><strong>Vector Tiles</strong>: Pre-fetched zoom 0 to 16 MVT blocks for the bounding box (~500 MB).</li>
              <li><strong>Local Graph</strong>: Highly simplified local road graph with contraction hierarchies (~140 MB).</li>
              <li><strong>POI Search</strong>: Local SQLite-indexed places directory containing categories (~50 MB).</li>
              <li><strong>Total Weight</strong>: ~700 MB. Delivers full search and navigation offline, pulling delta updates weekly.</li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute pacing strategy</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Prioritize vector tile pyramids and Contraction Hierarchies before delving into offline package synchronization.</p>
                <ul className="minute-cut-list">
                  <li>Separate tile serving from routing engines with distinct performance profiles (5 min)</li>
                  <li>Serve vector MVT tile bundles cached at the CDN edge for client-side GPU rendering (6 min)</li>
                  <li>Preprocess road networks with Contraction Hierarchies for sub-millisecond continental searches (5 min)</li>
                  <li>Compress route polylines using delta encoding algorithms (5 min)</li>
                  <li>Support offline city packs with localized SQLite POI stores and tile bounding boxes (4 min)</li>
                </ul>
              </li>
              <li>Separate tile serving (CDN-cached vector MVT pyramids) from routing (graph-based pathfinding), because they have different latency and storage profiles.</li>
              <li>Serve map tiles as vector MVT bundles at zoom levels 0 to 18, cached at the CDN edge so clients render locally to conserve bandwidth compared to raster PNGs.</li>
              <li>Preprocess road networks with Contraction Hierarchies offline so A* queries on mobile complete in &lt;50ms on a simplified local graph.</li>
              <li>Compress route polylines with Google's encoded polyline algorithm: 5000 coordinates shrink from ~200 KB to ~15 KB (a 13x reduction).</li>
              <li>Support offline city packs: pre-fetch zoom 0 to 16 tiles, simplified road graphs, and local POI SQLite databases (~700 MB per city).</li>
              <li>Apply tile cache invalidation by versioning tile sets, pushing delta updates weekly rather than re-downloading full packs.</li>
              <li>Quantify tile storage: global coverage across zoom 0 to 18 comprises billions of tiles, so only pre-render and cache tiles within the active viewport and immediate buffer.</li>
              <li>On mobile, downsample GPS to ~1 Hz while moving and pause updates when stationary to save battery without degrading turn-by-turn guidance.</li>
              <li>Common pitfall: serving raster PNG tiles at high zoom levels, because storage and bandwidth scale exponentially and mobile rendering becomes sluggish.</li>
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
            <h3>Architectural Trade-offs</h3>
            <p>Map rendering architectures balance vector vs raster tile formats, offline storage burdens against connectivity, and pre-computed static hierarchies against dynamic traffic routing.</p>
          </section>
          <section>
            <h3>1. Map Tile Pre-Rendering vs On-Demand</h3>
            <p>
              Pre-rendering all 70B street-level tiles would require ~700 TB of storage and weeks of compute.
              Any minor map correction (e.g., updating a park layout) would require costly re-rendering.
              The system chooses a hybrid approach: pre-render global zoom levels 0 to 12 and highly popular metropolitan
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
