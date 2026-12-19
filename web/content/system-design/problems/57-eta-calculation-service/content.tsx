import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList, Formula, FormulaList } from "@/content/components";

const capacityRows = [
  { metric: "ETA requests / sec", calculation: "From ETA requests / day ÷ 86400 (+ peak factor in value)", value: "500K peak" },
  { metric: "Single ETA latency target", calculation: "Given (assumption documented in value)", value: "< 100 ms" },
  { metric: "Batch ETA (20 pairs) target", calculation: "Given (assumption documented in value)", value: "< 500 ms" },
  { metric: "Active road segments tracked", calculation: "Given (assumption documented in value)", value: "50M globally" },
  { metric: "Traffic updates / sec", calculation: "From Traffic updates / day ÷ 86400 (+ peak factor in value)", value: "10M GPS data points" },
  { metric: "Road graph size (in-memory)", calculation: "Given", value: "~300 GB globally" },
  { metric: "ETA model features", calculation: "Given", value: "~50 per query" },
  { metric: "ETA cache hit rate", calculation: "Given", value: "~30%" },
];

const singleEta = `GET /api/v1/eta?origin_lat=37.7749&origin_lng=-122.4194&dest_lat=37.3382&dest_lng=-121.8863&mode=driving&departure_time=now
Response: 200 OK
{
  "eta_seconds": 1920,
  "eta_display": "32 min",
  "distance_meters": 72400,
  "confidence": 0.85,
  "traffic_level": "moderate",
  "breakdown": {
    "route_engine_eta": 1680,
    "traffic_adjustment": 180,
    "ml_correction": 60
  }
}`;

const batchEta = `POST /api/v1/eta/batch
{
  "origins": [
    {"lat": 37.78, "lng": -122.41, "id": "driver-1"},
    {"lat": 37.77, "lng": -122.43, "id": "driver-2"}
  ],
  "destination": {"lat": 37.7749, "lng": -122.4194},
  "mode": "driving"
}
Response: 200 OK
{
  "etas": [
    {"id": "driver-1", "eta_seconds": 240, "distance_meters": 1200},
    {"id": "driver-2", "eta_seconds": 480, "distance_meters": 2100}
  ]
}`;

const etaMatrix = `GET /api/v1/eta/matrix?origin_h3=892830926cfffff&dest_h3=89283092e3fffff`;

const etaWs = `// Server pushes every 60 seconds:
{
  "type": "eta_update",
  "session_id": "nav-uuid",
  "remaining_eta_seconds": 1080,
  "remaining_distance_meters": 35200,
  "traffic_ahead": "moderate",
  "route_changed": false
}`;

const clickhouseSchema = `CREATE TABLE completed_trips (
    trip_id         UUID,
    origin_lat      Float64, origin_lng Float64,
    dest_lat        Float64, dest_lng Float64,
    origin_h3       UInt64, dest_h3 UInt64,
    distance_meters UInt32,
    predicted_eta   UInt32, actual_duration UInt32,
    departure_hour  UInt8, day_of_week UInt8,
    is_holiday      UInt8,
    weather         Enum8('clear'=0,'rain'=1,'snow'=2,'fog'=3),
    route_segments  Array(UInt64),
    mode            Enum8('driving'=0,'walking'=1,'cycling'=2),
    created_at      DateTime
) ENGINE = MergeTree()
PARTITION BY toYYYYMM(created_at)
ORDER BY (origin_h3, dest_h3, departure_hour, day_of_week);`;

const kafkaEventDesign = `topic: gps-traces
partitions: 256 # scale Flink map-matching parallelism
partition_key: vehicle_id # preserves per-vehicle GPS ordering for HMM map-matching
retention: 24h # high-volume telemetry at 10M points/sec
replication_factor: 3
min_insync_replicas: 2

producer: fleet GPS ingest (MQTT bridge, idempotent producer)
event: { event_id, vehicle_id, lat, lng, speed, heading, timestamp }

consumer_groups:
  traffic-aggregation: "Flink map-match -> 60s tumbling window median speed per segment -> HSET traffic:{segment_id} {speed, confidence, updated_at} in Redis (TTL 120s)"
  trip-completion: "completed trip actual_duration -> ClickHouse for ML retrain"
  anomaly-detector: "flag impossible speeds and GPS jumps for device health"

execution_paths:
  sync: "GET /eta: route engine + Redis traffic lookup + ML correction -> return < 100ms"
  async: "GPS never blocks ETA reads; Flink lag > 60s -> degrade to historical speeds"
  dlq: "gps-traces-dlq after 3 retries; alert when consumer lag > 60s"`;

export const content: ProblemContent = {
  slug: "57-eta-calculation-service",
  quickCard: {
    kind: "hld",
    archetype: "A latency-bound estimate service at 500K ETA requests/sec where a fast graph router, live segment speeds and an ML correction stack up to ±10% accuracy.",
    decisions: [
      { choice: "Three layers: Contraction Hierarchies, Redis traffic, XGBoost correction", why: "CH routes in under 1 ms, Redis adds live speed per segment, and the model fixes human biases the physics misses." },
      { choice: "Reverse Dijkstra from the destination for batch ETA", why: "One backward traversal reaches all 20 driver origins instead of running 20 separate searches." },
      { choice: "Precomputed H3 cell-to-cell ETA matrix for matching", why: "About 3 GB per city gives an O(1) lookup within 2 to 3 minutes. Only the top 3 drivers get full routing." },
      { choice: "Flink map-matching into 60 second median speeds in Redis", why: "`traffic:{segment_id}` expires after 120 seconds, so stale data falls back to historical speeds, then 70% of the speed limit." },
    ],
    numbers: [
      { label: "peak ETA requests per second", value: "500K peak" },
      { label: "single ETA latency target", value: "< 100 ms" },
      { label: "batch of 20 latency target", value: "< 500 ms" },
      { label: "ETA cache hit rate", value: "~30%" },
    ],
    failures: [
      { what: "Flink lag during a highway closure", fix: "Inject the edge closure by hand, fall back to historical speeds and push `route_changed` to active sessions." },
      { what: "ML model regression after a deploy", fix: "The A/B test shows error up 3%, so auto-rollback the model version and serve physics-only ETAs until a fix ships." },
      { what: "Road graph fails to load on a regional cluster", fix: "Fail over to the standby graph snapshot and serve coarse H3 matrix ETAs until the cluster recovers." },
    ],
    followUps: [
      "Only about 30% of requests hit the ETA cache. Which keys do you use and which routes do you pre-warm?",
      "A trip starts at 5:30 PM and ends in worse rush hour traffic. How do you predict speeds along the route?",
      "GPS jitter makes the rider's ETA flicker between 17 and 18 minutes. How do you stabilize the display?",
    ],
  },
  category: "geo-location",
  difficulty: "hard",
  companies: ["Uber", "Lyft", "Google", "Grab"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["12-caching-patterns-and-invalidation", "06-sql-vs-nosql", "01-back-of-the-envelope-estimation", "31-system-design-interview-patterns", "41-geospatial-indexing-geohash-quadtree-and-s2"],
  seniorDepth: {
    "slug": "57-eta-calculation-service",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Start with three-layer ETA: route engine physics, traffic-adjusted speeds from Redis, and why batch reverse-Dijkstra beats N separate queries.",
      "arch50": "Add ML correction model on 50M historical trips, H3 ETA matrix for matching, and 10M GPS traffic ingest pipeline.",
      "arch75": "Staff: 500K ETA req/sec peak caching strategy, 30% cache hit math, graceful degradation hierarchy, and weekly model retrain A/B."
    },
    "preamble": {
      "prompt": "Design an ETA calculation service for a ride-hailing or navigation app. Given origin, destination, and mode, return accurate travel time estimates that reflect live traffic. Support single ETAs, batch driver-to-pickup queries, and live updates during an active trip.",
      "clarifyingQuestions": [
        {
          "question": "What is the latency budget for a single ETA vs a batch of 20?",
          "why": "A 100ms single and 500ms batch SLO drives caching and compute trade-offs because the engine cannot afford to run full routing 20 separate times."
        },
        {
          "question": "How accurate must ETAs be in terms of deviation from actual travel time?",
          "why": "A requirement within ±10% accuracy justifies an ML correction layer on top of the physics-based route engine."
        },
        {
          "question": "Is this for matching (many drivers to one pickup) or passenger display?",
          "why": "Matching needs reverse Dijkstra and H3 ETA matrix at O(1), while display needs full route + traffic."
        },
        {
          "question": "How fresh must traffic data be?",
          "why": "60-second freshness requires Flink aggregation on 10M GPS points/sec, not hourly historical averages."
        }
      ],
      "inScope": [
        "Point-to-point and batch ETA APIs",
        "Live traffic ingestion and segment speed aggregation",
        "Contraction hierarchies routing with traffic weights",
        "ML correction from historical trip data",
        "H3 ETA matrix for coarse matching",
        "WebSocket ETA updates during active navigation"
      ],
      "outOfScope": [
        "Map tile rendering and client display (covered in Map Rendering and Navigation)",
        "Driver dispatch and ride-matching orchestration (covered in Ride-Sharing Service)",
        "Turn-by-turn voice guidance"
      ],
      "assumptions": [
        "500K ETA requests/sec peak, single ETA < 100ms, batch of 20 < 500ms",
        "Traffic reflected within 60 seconds and ETA accuracy ±10%",
        "50M active road segments globally, 300 GB in-memory graph per region"
      ]
    },
    "probes": [
      {
        "question": "Walk through the three-layer ETA pipeline.",
        "answer": "Layer 1: Contraction Hierarchies routing finds the path in under 1ms and sums segment length divided by the effective speed (the minimum of speed limit and current traffic speed). Layer 2: traffic speed is read from Redis key traffic:{segment_id} updated every 60s by Flink, falling back to historical averages hist_speed:{segment_id}:{dow}:{hour} if real-time data is absent. Layer 3: an XGBoost model evaluates approximately 50 features spanning route geometry, real-time traffic, weather, and temporal signals to output a correction factor, yielding final ETA equal to layer 1 multiplied by the correction factor. ML inference takes approximately 1ms, easily fitting within the 100ms latency budget with room for caching.",
        "level": "senior"
      },
      {
        "question": "How do you compute batch ETA for 20 drivers to one pickup in under 500ms?",
        "answer": "Run reverse Dijkstra or reverse Contraction Hierarchies from the destination once, reading travel times backward to all 20 driver origins. A single graph traversal covers all candidate origins in approximately 5ms, compared to 20 separate 5ms queries totaling 100ms or more. For high-scale driver matching, the system pre-computes H3 hexagonal cell-to-cell ETAs within a 30km radius. That radius covers about 2,830 km2, and a resolution 9 cell averages about 0.105 km2 (edges of about 201 meters), so the area holds about 27,000 cells and all pairs come to about 720M entries, which at 4 bytes is about 2.9 GB per metropolitan area. This matrix lookup runs in O(1) time with an accuracy within 2 to 3 minutes, sufficient for candidate ranking before refining the top 3 drivers with full routing and live traffic overlays.",
        "level": "senior"
      },
      {
        "question": "How does the traffic aggregation pipeline work at 10M GPS points/sec?",
        "answer": "GPS streams ingest through Kafka into Flink for Hidden Markov Model map-matching snapping coordinates to road segments. Flink evaluates a 60-second tumbling window to compute the median speed per segment and writes to Redis key traffic:{segment_id} with speed, confidence score, and a 120-second TTL. Confidence equals the sample count divided by 10, capped at 1.0. The fallback hierarchy steps from real-time data to 5-minute rolling averages, historical day-and-hour statistics, and finally 70% of the posted speed limit. Monitoring Flink consumer lag prevents silent degradation to historical estimates.",
        "level": "senior"
      },
      {
        "question": "Why add ML if the route engine already has traffic weights?",
        "answer": "Physics-based routing misses systematic human biases such as heavier braking near schools, protracted left turns, and non-linear delays caused by rain. The machine learning model trains on 50M completed trips in ClickHouse comparing predicted vs actual trip durations. Models retrain weekly and undergo online A/B testing prior to deployment. A typical correction adds around 10% on Friday evening urban corridors. Without ML correction, ETA errors exceed the ±10% SLO on nearly 30% of trips.",
        "level": "staff"
      },
      {
        "question": "What is your caching strategy at 500K requests/sec?",
        "answer": "The service achieves an approximate 30% cache hit rate using eta_cache:{origin_geo6}:{dest_geo6}:{mode}:{hour} with a 300-second TTL. Geohash-6 cells are about 1.2km wide by 0.6km tall at the equator (about 1.0km by 0.6km at San Francisco's latitude), which provides high cache reuse for recurring commute corridors. Cache misses execute the three-layer routing pipeline. With 500K requests/sec and a 70% miss rate, the architecture scales across stateless routing workers while pre-warming top commute routes during morning and evening rush hours. Batch dispatch matching queries bypass this cache entirely in favor of the in-memory H3 matrix.",
        "level": "senior"
      },
      {
        "question": "How do live ETA updates work during an active trip?",
        "answer": "The active navigation session maintains route_id and remaining segments in Redis. Every 60 seconds the server re-evaluates remaining travel time against live traffic speeds and pushes a WebSocket payload containing the remaining seconds and whether a route change is recommended. The mobile client smoothly counts down seconds between updates. If an incident creates significant delay on the active route, the server sets route_changed to true to trigger an in-app reroute modal without re-querying from the original trip origin.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Static routing with historical speeds",
        "description": "Contraction Hierarchies preprocessed graph with static edge weights from speed limits. Historical average speed per segment and hour from batch ETL, backed by a single ETA API with Redis caching.",
        "components": [
          "CH graph in memory",
          "PostgreSQL hist_speed table",
          "Redis eta_cache",
          "Monolith ETA Service"
        ],
        "trigger": "ETA error > 20% during rush hour and 500K req/sec on matching overloads service"
      },
      {
        "phase": "Phase 2: Live traffic and batch APIs",
        "description": "Kafka GPS ingest, Flink segment aggregation, and Redis live speeds. Reverse Dijkstra batch endpoint and H3 ETA matrices for rapid driver matching.",
        "components": [
          "Flink traffic pipeline",
          "Redis traffic:{segment_id}",
          "Batch ETA API",
          "H3 matrix precompute job"
        ],
        "trigger": "Matching latency SLO breach and traffic staleness > 2 min in incidents"
      },
      {
        "phase": "Phase 3: Machine learning correction and global scale",
        "description": "XGBoost correction model trained weekly on ClickHouse trip data. WebSocket live updates, regional graph shards, and an A/B testing framework for model versions.",
        "components": [
          "ML inference service (~50MB model)",
          "ClickHouse completed_trips",
          "WebSocket ETA push",
          "Regional routing clusters"
        ],
        "trigger": "±10% accuracy SLO not met with physics-only and expansion to 50+ cities"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Single ETA p99 latency",
          "target": "< 100 ms",
          "rationale": "Matching and UI spinner budget, where the CH query is < 1ms and ML + cache lookup fill the rest"
        },
        {
          "metric": "Batch ETA (20 pairs) p99",
          "target": "< 500 ms",
          "rationale": "Driver matching screen loads all nearby ETAs in one request"
        },
        {
          "metric": "ETA accuracy",
          "target": "Within ±10% of actual duration",
          "rationale": "Riders cancel if ETA is wrong by 15+ minutes and drivers get penalized"
        },
        {
          "metric": "Traffic data freshness",
          "target": "< 60 s",
          "rationale": "Stale traffic during incidents makes ETAs meaningless"
        }
      ],
      "incidents": [
        {
          "scenario": "Flink lag during highway closure",
          "detection": "Consumer lag > 120s and ETA error rate spikes on affected corridor",
          "mitigation": "Manual edge closure injection, fall back to historical speeds, and push route_changed to active sessions"
        },
        {
          "scenario": "ML model regression after deploy",
          "detection": "A/B test shows avg ETA error +3% on treatment, and watch time on rides drops",
          "mitigation": "Auto-rollback model version and serve physics-only ETA until fix ships"
        },
        {
          "scenario": "CH graph load failure on regional cluster",
          "detection": "Health check fails and 503 on all ETAs in one metro",
          "mitigation": "Failover to standby graph snapshot and serve H3 matrix coarse ETAs until recovery"
        }
      ],
      "costDrivers": [
        "In-memory road graphs: ~300 GB RAM per major metro cluster",
        "Flink: 10M GPS points/sec processing across map-matching + aggregation",
        "Redis: 50M segment keys x ~100 bytes + ETA cache working set",
        "ClickHouse: 50M trips/month for ML training features"
      ],
      "multiRegion": "Road graphs are region-local without cross-region routing in a single query. ETA requests are geo-routed to the nearest graph cluster, and traffic speeds remain local to each region. Machine learning models utilize consistent feature definitions but are trained per region to reflect local driving behaviors. Hexagonal H3 matrices are computed per city rather than globally."
    }
  },
  title: "Design an ETA Calculation Service",
  order: 57,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Confirm routing engine capabilities and traffic telemetry sources. The service requires point-to-point estimation, real-time traffic integration, batch queries for driver dispatch, and graceful fallback when telemetry lags.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: when live traffic is stale, ETAs silently degrade, so explain how monitoring Flink consumer lag alerts the team to stale data.</p>
          </div>
          <ul>
            <li><strong>Point-to-point ETA</strong>: Estimate travel time with current traffic</li>
            <li><strong>Multi-stop ETA</strong>: Routes with multiple waypoints</li>
            <li><strong>ETA for pickup</strong>: How long until a driver reaches a pickup point</li>
            <li><strong>Historical ETA</strong>: &quot;How long does this trip usually take on Tuesday at 8 AM?&quot;</li>
            <li><strong>Batch ETA</strong>: Compute for N origin-destination pairs efficiently</li>
            <li><strong>ETA updates</strong>: Continuously update as trip progresses</li>
            <li><strong>Multi-modal</strong>: Driving, walking, cycling, transit</li>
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
          <p>ETA returned in under 500ms, with traffic freshness under 60 seconds for ride-hail use cases.</p>
          <ul>
            <li><strong>Accuracy</strong>: ETA within ±10% of actual travel time</li>
            <li><strong>Low Latency</strong>: Single ETA in &lt; 100 ms; batch of 20 in &lt; 500 ms</li>
            <li><strong>High Throughput</strong>: 500K ETA requests/sec peak</li>
            <li><strong>Freshness</strong>: Traffic conditions reflected within 60 seconds</li>
            <li><strong>Availability</strong>: 99.99%</li>
            <li><strong>Graceful degradation</strong>: Fall back to historical patterns</li>
            <li><strong>Global</strong>: Support all major cities</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>Routing requests per second and road segment count drive graph storage and traffic aggregation.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            We combine a static road graph using Contraction Hierarchies with real-time segment speeds from GPS probes in Redis, apply traffic overlays to chosen routes, and return travel time estimates with confidence intervals. Batch matrix APIs answer multi-candidate queries in a single graph search, closely integrating with driver location streams from <Link prefetch={false} href="/system-design/problems/58-realtime-vehicle-tracking" className="content-internal-link">Real-Time Vehicle Tracking</Link> and tile vector geometries from <Link prefetch={false} href="/system-design/problems/54-map-rendering-navigation" className="content-internal-link">Map Rendering & Navigation</Link>.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: when Flink lag exceeds 60 seconds, ETAs drift silently, so emphasize alerting on traffic freshness SLO budget burn.</p>
          </div>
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
            <h3>Three-Layer ETA Architecture</h3>
            <p>
              Accuracy comes from stacking three layers: a fast graph router, real-time segment speeds aggregated from millions of GPS probes, and a machine learning correction model trained on historical trip outcomes. Each layer addresses a distinct source of estimation error.
            </p>
            <p>
              Traffic telemetry streams from vehicle probes into streaming aggregations that continuously update Redis speed hashes. When stream workers lag, a multi-tier fallback hierarchy protects latency budgets without crashing dependent services.
            </p>
          </section>
          <section>
            <h3>ETA Calculation Pipeline: Three-Layer Architecture</h3>
            <FlowList ordered={false} items={[
              { title: "Layer 1: Route Engine ETA (physics-based).", children: <>Find the route via Contraction Hierarchies (&lt; 1 ms). For each segment, time = distance / speed, using the min of speed_limit and traffic_speed.</> },
              { title: "Layer 2: Traffic-Adjusted ETA.", children: <>Read <code>traffic_speed</code> with Redis <code>GET traffic:{"{segment_id}"}</code> for the current avg speed. If no traffic data exists, use historical avg speed. Add turn penalties (15-60s per major turn) and signal delays.</> },
              { title: "Layer 3: ML Correction Model ⭐ (secret sauce).", children: <>Gradient Boosted Trees (XGBoost/LightGBM) use route, traffic, temporal, weather, historical, and spatial features to output <code>correction_factor</code>.</> },
            ]} />
            <Formula>{String.raw`\mathrm{Final\ ETA} = \mathrm{route\_engine\_ETA} \times \mathrm{correction\_factor}`}</Formula>
          </section>
          <section>
            <h3>Traffic Aggregation Pipeline</h3>
            <FlowList items={[
              { title: "GPS Ingestion.", children: <>Send 10M points/sec to Kafka.</> },
              { title: "Map Matching.", children: <>Flink maps each GPS point to a road segment.</> },
              { title: "Segment Speed Aggregation.", children: <>Flink uses a 60-sec window to calculate avg_speed = median(speeds) and confidence = min(1.0, sample_count / 10).</> },
              { title: "Store in Redis.", children: <><code>HSET traffic:{"{segment_id}"} speed {"{s}"} confidence {"{c}"}</code>, with a TTL of 120 seconds.</> },
              { title: "Fallback hierarchy.", children: <>Use real-time speeds first, then recent observations, historical data, and finally speed_limit x 0.7.</> },
            ]} />
          </section>
          <section>
            <h3>Batch ETA: Matching System Integration</h3>
            <p>For many-to-one routing, reverse Dijkstra from the destination finds all 20 origins in ~5 ms, versus 20 ms for separate queries.</p>
            <p>The pre-computed ETA matrix uses H3 cells (resolution 9: ~0.105 km2, ~201 m edges) and pre-computes cell-to-cell ETAs within 30 km.</p>
            <Formula>{String.raw`30\mathrm{\ km\ radius} = {\sim}2{,}830\mathrm{\ km^2} = {\sim}27{,}000\mathrm{\ cells};\quad {\sim}720\mathrm{M\ pairs} \times 4\mathrm{\ bytes} = {\sim}2.9\mathrm{\ GB\ per\ city}`}</Formula>
            <p>This gives an O(1) lookup with accuracy ±2-3 min, good enough for initial matching. After narrowing to the top 3, compute the exact ETA with full route + traffic.</p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
            <h3>ETA Estimation and Streaming APIs</h3>
            <p>The service exposes endpoints for single point-to-point estimates, batch driver-to-pickup queries, coarse hexagonal matrix lookups, and WebSocket connections for active trip updates.</p>
          </section>
          <section><h3>Single ETA</h3><CodeBlock language="http" code={singleEta} /></section>
          <section><h3>Batch ETA</h3><CodeBlock language="http" code={batchEta} /></section>
          <section><h3>ETA Matrix</h3><CodeBlock language="http" code={etaMatrix} /></section>
          <section><h3>Live ETA Update (WebSocket)</h3><CodeBlock language="json" code={etaWs} /></section>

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
            <h3>Redis: Live Traffic + ETA Cache</h3>
            <ContentTable
              headers={["Key", "Value and policy"]}
              rows={[
                { key: "traffic:{segment_id}", value: "Hash { speed, confidence, updated_at } (TTL: 120s)" },
                { key: "eta_matrix:{origin_h3}:{dest_h3}", value: "INT (eta_seconds) (TTL: 300s)" },
                { key: "eta_cache:{origin_geo6}:{dest_geo6}:{mode}:{hour}", value: "INT (TTL: 300s)" },
                { key: "hist_speed:{segment_id}:{dow}:{hour}", value: "FLOAT (no TTL, updated weekly)" },
              ]}
            />
          </section>
          <section><h3>ClickHouse: Historical Trip Data</h3><CodeBlock language="sql" code={clickhouseSchema} /></section>
          <section>
            <h3>ML Model Store</h3>
            <p>The model is <code>gradient_boosted_trees_v23.pkl</code>, trained on 50M trips with 50 features and occupying ~50 MB in memory.</p>
            <p>Inference time is &lt; 1 ms per prediction. It is retrained weekly and A/B tested before deployment.</p>
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <ContentTable
          headers={["Concern", "Solution"]}
          rows={[
            { concern: "Traffic service down", solution: "Fall back to historical speed patterns" },
            { concern: "ML model error", solution: "Circuit breaker: bypass ML if latency > 50ms or error > 5%" },
            { concern: "Route engine crash", solution: "Multiple replicas and fallback to pre-computed ETA matrix" },
            { concern: "Stale traffic data", solution: "TTL on Redis keys and use historical + confidence=LOW flag" },
            { concern: "GPS data pipeline lag", solution: "Flink checkpointing, and if lag > 5 min, switch to historical" },
            { concern: "ETA cache thundering herd", solution: "Singleflight: only compute once for concurrent identical requests" },
          ]}
        />
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50 and arch75 depth unless interviewing for a staff-level role.</p>
                <ul className="minute-cut-list">
                  <li>State latency budget: sub-100ms single ETA, sub-500ms batch matrix for driver matching (5 min)</li>
                  <li>Three-tier pipeline: Haversine filter, Contraction Hierarchies query, and traffic overlay from Redis (6 min)</li>
                  <li>Traffic ingestion: GPS probes into Flink aggregation with Redis traffic keys on 60 to 120s TTL (5 min)</li>
                  <li>Expose batch ETA API for matching N drivers to one pickup without N separate graph searches (5 min)</li>
                  <li>Staff only: live traffic staleness monitoring and client-side reroute on polyline deviation (4 min)</li>
                </ul>
              </li>
              <li>Open with the latency budget: sub-100 ms single ETA and sub-500 ms batch, meaning every design choice must strictly justify its place in that latency envelope.</li>
              <li>Describe a three-tier pipeline: Haversine filter, Contraction Hierarchies road distance, and full routing with live traffic plus ML correction.</li>
              <li>Explain the traffic ingestion path: GPS probes, Flink streaming aggregation, and Redis segment speeds with TTL-based staleness fallbacks.</li>
              <li>Cover batch and matrix APIs for driver matching, including pre-computing H3-cell ETA matrices for hot corridors to avoid redundant routing computations.</li>
              <li>Mention caching with singleflight to prevent thundering herd on identical origin-destination pairs during rush hour.</li>
              <li>Discuss display smoothing and percentile ETAs (P50 for riders, P90 for delivery promises) to manage user trust when raw estimates jitter.</li>
              <li>Common pitfall: computing full routing for every candidate driver in a pool of 50 without the Haversine or Contraction Hierarchies pre-filter causes latency to blow past the SLA.</li>
            </ul>
          </section>
          <section>
            <h3>Live ETA Updates: Smoothing</h3>
            <Formula>{String.raw`\mathrm{displayed\_eta} = 0.7 \times \mathrm{previous} + 0.3 \times \mathrm{raw}`}</Formula>
            <p>Only show a change when delta &gt; 2 min or &gt; 10%.</p>
            <p>GPS jitter makes ETA fluctuate ±1 min. Without smoothing, the display can alternate between &quot;17 min&quot; and &quot;18 min&quot;, which is confusing.</p>
          </section>
          <section>
            <h3>Time-Dependent Routing</h3>
            <p>The trip starts at 5:30 PM and arrives at 6:30 PM, as rush gets worse.</p>
            <FormulaList items={[
              { label: "For each segment", formula: String.raw`\mathrm{estimated\_arrival} = \mathrm{departure} + \sum \mathrm{previous\_times}` },
              { label: "Traffic speed", formula: String.raw`\mathrm{traffic\_speed} = \mathrm{predicted\_speed}(\mathrm{segment\_id}, \mathrm{estimated\_arrival})` },
            ]} />
            <p>For <code>predicted_speed</code>: within 60 min use real-time + trend; 1-3h use a blend 30/70; 3h+ use historical only.</p>
          </section>
          <section>
            <h3>ETA Percentiles</h3>
            <p>A single ETA of 28 min doesn&apos;t capture uncertainty. Better: &quot;28 min (25-35 min range)&quot;.</p>
            <p>Quantile regression uses p10, p50, and p90 models:</p>
            <ul>
              <li><strong>Rider display</strong>: P50 (median).</li>
              <li><strong>Delivery promise</strong>: P90 (90% confidence).</li>
              <li><strong>Matching</strong>: P50 for ranking, flag if P90 is too high.</li>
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
            <h3>Filtering Hierarchy and Model Selection Trade-Offs</h3>
            <p>
              Balancing fast spatial heuristics, graph shortest-path searches, and statistical machine learning models allows the system to satisfy strict latency budgets while preserving high accuracy. Review caching trade-offs in <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns & Invalidation</Link>.
            </p>
          </section>
          <section>
            <h3>Haversine vs Road Distance vs Routing ETA</h3>
            <ContentTable
              headers={["Level", "Method", "Time", "Accuracy", "Use Case"]}
              rows={[
                { level: "1", method: "Haversine", time: "< 1 μs", accuracy: "50-200% off", use: "Initial filter (5 km)" },
                { level: "2", method: "Road Distance (CH)", time: "< 1 ms", accuracy: "Distance correct, time rough", use: "Rank top 20" },
                { level: "3", method: "Routing ETA + Traffic + ML", time: "10-50 ms", accuracy: "±10%", use: "Final ETA to user" },
              ]}
            />
          </section>
          <section>
            <h3>XGBoost vs Deep Learning for ETA</h3>
            <p>XGBoost ⭐ is the better fit for tabular features: GBT excels and often beats DL on structured data. Inference is &lt; 1 ms (vs DL: 5-50 ms), feature importance is interpretable, and it trains in minutes on 50M samples.</p>
            <p>DL wins for sequence modeling (LSTM on GPS trace) and GNN for spatial dependencies. Google Maps uses GBT for base ETA + GNN for spatial traffic prediction.</p>
          </section>
        </div>
      ),
    },
  ],
};
