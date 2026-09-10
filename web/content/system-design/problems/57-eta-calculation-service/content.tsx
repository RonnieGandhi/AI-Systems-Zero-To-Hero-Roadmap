import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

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



const kafkaEventDesign = `Topic: gps-traces
  Partitions: 256 (scale Flink map-matching parallelism)
  Partition key: vehicle_id (preserves per-vehicle GPS ordering for HMM map-matching)
  Retention: 24h (high-volume telemetry — 10M points/sec)
  Replication factor: 3, min.insync.replicas: 2

Producer: fleet GPS ingest (MQTT bridge, idempotent producer)
  Event: { event_id, vehicle_id, lat, lng, speed, heading, timestamp }

Consumer groups:
  1. traffic-aggregation — Flink: map-match → 60s tumbling window median speed per segment
     → HSET traffic:{segment_id} {speed, confidence, updated_at} in Redis (TTL 120s)
  2. trip-completion — completed trip actual_duration → ClickHouse for ML retrain
  3. anomaly-detector — flag impossible speeds / GPS jumps for device health

Sync path (GET /eta): route engine + Redis traffic lookup + ML correction → return < 100ms
Async path: GPS never blocks ETA reads; Flink lag > 60s → degrade to historical speeds
DLQ: gps-traces-dlq after 3 retries; alert when consumer lag > 60s`;

const commonApiErrors = buildApiErrors(["realtime"], []);
export const content: ProblemContent = {
  slug: "57-eta-calculation-service",
  category: "geo-location",
  difficulty: "hard",
  companies: ["Uber", "Lyft", "Google", "Grab"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["12-caching-patterns-and-invalidation", "06-sql-vs-nosql", "01-back-of-the-envelope-estimation", "31-system-design-interview-patterns"],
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
          "question": "What's the latency budget for a single ETA vs a batch of 20?",
          "why": "100ms single and 500ms batch drives caching vs compute trade-offs — you can't run full routing 20 times."
        },
        {
          "question": "How accurate must ETAs be — within what percentage of actual?",
          "why": "±10% accuracy justifies an ML correction layer on top of the physics-based route engine."
        },
        {
          "question": "Is this for matching (many drivers to one pickup) or passenger display?",
          "why": "Matching needs reverse Dijkstra and H3 ETA matrix at O(1); display needs full route + traffic."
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
        "Map tile rendering (#54)",
        "Driver dispatch and matching orchestration (#19)",
        "Turn-by-turn voice guidance"
      ],
      "assumptions": [
        "500K ETA requests/sec peak, single ETA < 100ms, batch of 20 < 500ms",
        "Traffic reflected within 60 seconds; ETA accuracy ±10%",
        "50M active road segments globally, 300 GB in-memory graph per region"
      ]
    },
    "probes": [
      {
        "question": "Walk through the three-layer ETA pipeline.",
        "answer": "Layer 1: CH routing finds the path in < 1ms, sums segment_length / min(speed_limit, traffic_speed). Layer 2: traffic_speed comes from Redis traffic:{segment_id} updated every 60s by Flink; fallback to hist_speed:{segment_id}:{dow}:{hour} if missing. Layer 3: XGBoost model takes ~50 features (route, traffic, weather, temporal) and outputs a correction_factor; final ETA = layer1 × correction_factor. ML adds ~1ms inference. Total fits the 100ms budget with room for caching.",
        "level": "senior"
      },
      {
        "question": "How do you compute batch ETA for 20 drivers to one pickup in under 500ms?",
        "answer": "Run reverse Dijkstra (or reverse CH) from the destination once, reading distances to all 20 origin nodes. One graph traversal covers all origins — ~5ms vs 20 × 5ms = 100ms for separate queries. For initial matching at scale, pre-compute H3 cell-to-cell ETAs within 30km (~500M pairs × 4B = 2 GB per city). Matrix lookup is O(1) at ±2–3 min accuracy. Refine top 3 candidates with full route + traffic before showing the rider.",
        "level": "senior"
      },
      {
        "question": "How does the traffic aggregation pipeline work at 10M GPS points/sec?",
        "answer": "GPS → Kafka → Flink map-matching (HMM snaps to segment) → 60-second tumbling window median speed per segment → HSET traffic:{segment_id} {speed, confidence, updated_at} in Redis with 120s TTL. Confidence = min(1.0, sample_count / 10). Fallback hierarchy: real-time → recent 5-min → historical dow/hour → speed_limit × 0.7. When Flink lags, ETAs silently degrade to historical — monitor lag to keep freshness under 60s.",
        "level": "senior"
      },
      {
        "question": "Why add ML if the route engine already has traffic weights?",
        "answer": "Physics-based routing misses systematic biases: drivers brake more near schools, left turns take longer than the model predicts, rain adds non-linear delay. The model trains on 50M completed_trips in ClickHouse with predicted vs actual duration. Weekly retrain, A/B test before deploy. Typical correction: +10% on Friday 5pm urban corridors. Without ML, ETA error exceeds ±10% SLO on 30% of trips.",
        "level": "staff"
      },
      {
        "question": "What's your caching strategy at 500K requests/sec?",
        "answer": "~30% cache hit rate on eta_cache:{origin_geo6}:{dest_geo6}:{mode}:{hour} with 300s TTL. Geo6 cells are ~1.2km — good enough for repeated commutes. Cache miss runs full pipeline. At 500K/sec × 70% miss × 100ms = need ~35K concurrent routing workers or aggressive pre-warm during rush hour for top origin-destination pairs. Batch matching bypasses this cache entirely — use H3 matrix instead.",
        "level": "senior"
      },
      {
        "question": "How do live ETA updates work during an active trip?",
        "answer": "Navigation session holds route_id and remaining segments. Every 60s the server recomputes ETA on the remaining sub-route with fresh traffic speeds, pushes via WebSocket {type: eta_update, remaining_eta_seconds, route_changed}. Client shows countdown. If a faster alternate appears (traffic incident on current route), route_changed: true triggers UI reroute prompt. Session state in Redis; no full re-query from origin.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1 — Static routing + historical speeds",
        "description": "CH preprocessed graph with static edge weights from speed limits. Historical avg speed per segment/hour from batch ETL. Single ETA API with Redis cache.",
        "components": [
          "CH graph in memory",
          "PostgreSQL hist_speed table",
          "Redis eta_cache",
          "Monolith ETA Service"
        ],
        "trigger": "ETA error > 20% during rush hour; 500K req/sec on matching overloads service"
      },
      {
        "phase": "Phase 2 — Live traffic + batch APIs",
        "description": "Kafka GPS ingest, Flink segment aggregation, Redis live speeds. Reverse Dijkstra batch endpoint. H3 ETA matrix for matching.",
        "components": [
          "Flink traffic pipeline",
          "Redis traffic:{segment_id}",
          "Batch ETA API",
          "H3 matrix precompute job"
        ],
        "trigger": "Matching latency SLO breach; traffic staleness > 2 min in incidents"
      },
      {
        "phase": "Phase 3 — ML correction + global scale",
        "description": "XGBoost correction model trained weekly on ClickHouse trip data. WebSocket live updates. Regional graph shards. A/B testing framework for model versions.",
        "components": [
          "ML inference service (~50MB model)",
          "ClickHouse completed_trips",
          "WebSocket ETA push",
          "Regional routing clusters"
        ],
        "trigger": "±10% accuracy SLO not met with physics-only; expansion to 50+ cities"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Single ETA p99 latency",
          "target": "< 100 ms",
          "rationale": "Matching and UI spinner budget; CH query is < 1ms, ML + cache lookup fill the rest"
        },
        {
          "metric": "Batch ETA (20 pairs) p99",
          "target": "< 500 ms",
          "rationale": "Driver matching screen loads all nearby ETAs in one request"
        },
        {
          "metric": "ETA accuracy",
          "target": "Within ±10% of actual duration",
          "rationale": "Riders cancel if ETA is wrong by 15+ minutes; drivers get penalized"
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
          "detection": "Consumer lag > 120s; ETA error rate spikes on affected corridor",
          "mitigation": "Manual edge closure injection; fall back to historical speeds; push route_changed to active sessions"
        },
        {
          "scenario": "ML model regression after deploy",
          "detection": "A/B test shows avg ETA error +3% on treatment; watch time on rides drops",
          "mitigation": "Auto-rollback model version; serve physics-only ETA until fix ships"
        },
        {
          "scenario": "CH graph load failure on regional cluster",
          "detection": "Health check fails; 503 on all ETAs in one metro",
          "mitigation": "Failover to standby graph snapshot; serve H3 matrix coarse ETAs until recovery"
        }
      ],
      "costDrivers": [
        "In-memory road graphs: ~300 GB RAM per major metro cluster",
        "Flink: 10M GPS points/sec processing across map-matching + aggregation",
        "Redis: 50M segment keys × ~100 bytes + ETA cache working set",
        "ClickHouse: 50M trips/month for ML training features"
      ],
      "multiRegion": "Road graphs are region-local — no cross-region routing in one query. ETA requests geo-routed to nearest graph cluster. Traffic speeds are per-region. ML models can be global (same features) but trained per-region for local driving behavior. H3 matrices computed per city, not globally."
    }
  } as any,
  title: "Design an ETA Calculation Service",
  order: 57,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Confirm routing engine and traffic data sources. You&apos;ll want point-to-point ETA, real-time traffic integration, and fallback when live data is stale.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: when live traffic is stale, ETAs silently degrade — say you&apos;d monitor Flink lag.</p>
          </div>
          <ul>
            <li><strong>Point-to-point ETA</strong>: Estimate travel time with current traffic</li>
            <li><strong>Multi-stop ETA</strong>: Routes with multiple waypoints</li>
            <li><strong>ETA for pickup</strong>: How long until a driver reaches a pickup point</li>
            <li><strong>Historical ETA</strong>: "How long does this trip usually take on Tuesday at 8 AM?"</li>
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
          <p>ETA returned in under 500ms; traffic freshness under 60 seconds for ride-hail use cases.</p>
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
            We combine a static road graph (Contraction Hierarchies for millisecond queries) with real-time segment speeds from GPS probes in Redis, apply traffic overlays on the chosen route, and return ETA with confidence intervals. Batch matrix APIs answer &quot;ETA from this pickup to N drivers&quot; in one graph search, not N separate calls.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: when Flink lag exceeds 60s, ETAs drift silently — say you&apos;d alert on traffic freshness SLO burn.</p>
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
          <p>Walk traffic ingestion → segment speed update → routing query. Fallback hierarchy when Flink lags is a staff-level detail.</p>
          <p>
            Accuracy comes from stacking three layers: a fast graph router, real-time segment speeds aggregated from
            millions of GPS probes, and a machine-learning correction trained on historical trip outcomes. Each layer
            addresses a different source of error.
          </p>
          <section>
            <h3>ETA Calculation Pipeline: Three-Layer Architecture</h3>
            <CodeBlock language="text" code={`Layer 1: Route Engine ETA (physics-based)
  Find route via Contraction Hierarchies (< 1 ms)
  For each segment: time = distance / speed (min of speed_limit, traffic_speed)
  
Layer 2: Traffic-Adjusted ETA
  traffic_speed = Redis GET traffic:{segment_id} → current avg speed
  If no traffic data: use historical avg speed
  Add turn penalties (15-60s per major turn) and signal delays

Layer 3: ML Correction Model ⭐ (secret sauce)
  Gradient Boosted Trees (XGBoost/LightGBM)
  Features: route, traffic, temporal, weather, historical, spatial
  Output: correction_factor
  Final ETA = route_engine_ETA × correction_factor`} />
          </section>
          <section>
            <h3>Traffic Aggregation Pipeline</h3>
            <CodeBlock language="text" code={`1. GPS Ingestion (10M points/sec) → Kafka
2. Map Matching (Flink): GPS point → road segment
3. Segment Speed Aggregation (Flink, 60-sec window):
   avg_speed = median(speeds), confidence = min(1.0, sample_count / 10)
4. Store in Redis: HSET traffic:{segment_id} speed {s} confidence {c}
   TTL: 120 seconds
5. Fallback hierarchy: real-time → recent → historical → speed_limit × 0.7`} />
          </section>
          <section>
            <h3>Batch ETA: Matching System Integration</h3>
            <CodeBlock language="text" code={`Many-to-One Routing:
  Reverse Dijkstra from destination → find all 20 origins
  ~5 ms for 20 origins (vs 20 ms for separate queries)

ETA Matrix (pre-computed):
  H3 cells (resolution 9 ≈ 175m), pre-compute cell-to-cell ETAs within 30 km
  ~500M pairs × 4 bytes = 2 GB per city → O(1) lookup
  Accuracy ±2-3 min, good enough for initial matching

Refinement: After narrowing to top 3, compute exact ETA with full route + traffic`} />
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
          <p>Show ETA request with origin, destination, and departure time.</p>
          <section><h3>Single ETA</h3><CodeBlock language="http" code={singleEta} /></section>
          <section><h3>Batch ETA</h3><CodeBlock language="http" code={batchEta} /></section>
          <section><h3>ETA Matrix</h3><CodeBlock language="http" code={etaMatrix} /></section>
          <section><h3>Live ETA Update (WebSocket)</h3><CodeBlock language="json" code={etaWs} /></section>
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
            <h3>Redis: Live Traffic + ETA Cache</h3>
            <CodeBlock language="text" code={`traffic:{segment_id} → Hash { speed, confidence, updated_at } (TTL: 120s)
eta_matrix:{origin_h3}:{dest_h3} → INT (eta_seconds) (TTL: 300s)
eta_cache:{origin_geo6}:{dest_geo6}:{mode}:{hour} → INT (TTL: 300s)
hist_speed:{segment_id}:{dow}:{hour} → FLOAT (no TTL, updated weekly)`} />
          </section>
          <section><h3>ClickHouse — Historical Trip Data</h3><CodeBlock language="sql" code={clickhouseSchema} /></section>
          <section>
            <h3>ML Model Store</h3>
            <CodeBlock language="text" code={`Model: gradient_boosted_trees_v23.pkl
  50M trips trained, 50 features, ~50 MB in memory
  Inference time: < 1 ms per prediction
  Retrained weekly, A/B tested before deployment`} />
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
            { concern: "Route engine crash", solution: "Multiple replicas; fallback to pre-computed ETA matrix" },
            { concern: "Stale traffic data", solution: "TTL on Redis keys; use historical + confidence=LOW flag" },
            { concern: "GPS data pipeline lag", solution: "Flink checkpointing; if lag > 5 min, switch to historical" },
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
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>State latency budget: sub-100ms single ETA, sub-500ms batch matrix for driver matching (5 min)</li>
                  <li>Three-tier pipeline: Haversine filter → Contraction Hierarchies query → traffic overlay from Redis (6 min)</li>
                  <li>Traffic ingestion: GPS probes → Flink aggregation → traffic:{'{segment_id}'} keys with 60–120s TTL (5 min)</li>
                  <li>Expose batch ETA API for matching N drivers to one pickup without N separate graph searches (5 min)</li>
                  <li>Staff only: live traffic staleness monitoring and client-side reroute on polyline deviation (4 min)</li>
                </ul>
              </li>
              <li>Open with the latency budget: sub-100 ms single ETA and sub-500 ms batch — every design choice must justify its place in that envelope.</li>
              <li>Describe a three-tier pipeline: Haversine filter → Contraction Hierarchies road distance → full routing with live traffic and ML correction.</li>
              <li>Explain the traffic ingestion path: GPS probes → Flink aggregation → Redis segment speeds with TTL-based staleness fallbacks.</li>
              <li>Cover batch and matrix APIs for driver matching — pre-compute H3-cell ETA matrices for hot corridors to avoid redundant routing work.</li>
              <li>Mention caching with singleflight to prevent thundering herd on identical origin-destination pairs during rush hour.</li>
              <li>Discuss display smoothing and percentile ETAs (P50 for riders, P90 for delivery promises) to manage user trust when raw estimates jitter.</li>
              <li>Common pitfall: computing full routing for every candidate driver in a pool of 50 without the Haversine/CH pre-filter — latency blows past the SLA.</li>
            </ul>
          </section>
          <section>
            <h3>Live ETA Updates: Smoothing</h3>
            <CodeBlock language="text" code={`displayed_eta = 0.7 × previous + 0.3 × raw
Only show change when delta > 2 min or > 10%

Why: GPS jitter → ETA fluctuates ±1 min
Without smoothing: "17 min" → "18 min" → "17 min" → confusing`} />
          </section>
          <section>
            <h3>Time-Dependent Routing</h3>
            <CodeBlock language="text" code={`Trip starts at 5:30 PM, arrives at 6:30 PM (rush gets worse)

For each segment: estimated_arrival = departure + sum(previous_times)
  traffic_speed = predicted_speed(segment_id, estimated_arrival)

predicted_speed: within 60 min → real-time + trend; 1-3h → blend 30/70; 3h+ → historical only`} />
          </section>
          <section>
            <h3>ETA Percentiles</h3>
            <CodeBlock language="text" code={`Single ETA = 28 min doesn't capture uncertainty.
Better: "28 min (25-35 min range)"

Quantile regression: p10, p50, p90 models
  Rider display: P50 (median)
  Delivery promise: P90 (90% confidence)
  Matching: P50 for ranking, flag if P90 too high`} />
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
          <p>Live traffic vs historical averages, map-matching accuracy, and multi-stop routing.</p>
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
            <CodeBlock language="text" code={`XGBoost ⭐:
  - Tabular features → GBT excels (often beats DL on structured data)
  - Inference < 1 ms (vs DL: 5-50 ms)
  - Interpretable feature importance
  - Trains in minutes on 50M samples

When DL wins: sequence modeling (LSTM on GPS trace), GNN for spatial dependencies
Google Maps: GBT for base ETA + GNN for spatial traffic prediction`} />
          </section>
        </div>
      ),
    },
  ],
};
