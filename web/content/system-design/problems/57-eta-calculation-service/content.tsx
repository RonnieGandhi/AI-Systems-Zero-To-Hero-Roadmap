import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "ETA requests / sec", value: "500K peak" },
  { metric: "Single ETA latency target", value: "< 100 ms" },
  { metric: "Batch ETA (20 pairs) target", value: "< 500 ms" },
  { metric: "Active road segments tracked", value: "50M globally" },
  { metric: "Traffic updates / sec", value: "10M GPS data points" },
  { metric: "Road graph size (in-memory)", value: "~300 GB globally" },
  { metric: "ETA model features", value: "~50 per query" },
  { metric: "ETA cache hit rate", value: "~30%" },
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

export const content: ProblemContent = {
  slug: "57-eta-calculation-service",
  title: "Design an ETA Calculation Service",
  order: 57,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
      content: (
        <ul>
          <li><strong>Point-to-point ETA</strong>: Estimate travel time with current traffic</li>
          <li><strong>Multi-stop ETA</strong>: Routes with multiple waypoints</li>
          <li><strong>ETA for pickup</strong>: How long until a driver reaches a pickup point</li>
          <li><strong>Historical ETA</strong>: "How long does this trip usually take on Tuesday at 8 AM?"</li>
          <li><strong>Batch ETA</strong>: Compute for N origin-destination pairs efficiently</li>
          <li><strong>ETA updates</strong>: Continuously update as trip progresses</li>
          <li><strong>Multi-modal</strong>: Driving, walking, cycling, transit</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>Accuracy</strong>: ETA within Â±10% of actual travel time</li>
          <li><strong>Low Latency</strong>: Single ETA in &lt; 100 ms; batch of 20 in &lt; 500 ms</li>
          <li><strong>High Throughput</strong>: 500K ETA requests/sec peak</li>
          <li><strong>Freshness</strong>: Traffic conditions reflected within 60 seconds</li>
          <li><strong>Availability</strong>: 99.99%</li>
          <li><strong>Graceful degradation</strong>: Fall back to historical patterns</li>
          <li><strong>Global</strong>: Support all major cities</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "âŠž",
      content: (
        <ContentTable headers={["Metric", "Value"]} rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "â¬¡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "â‡Œ",
      content: (
        <div className="stack-md">
          <section>
            <h3>ETA Calculation Pipeline â€” Three-Layer Architecture</h3>
            <CodeBlock language="text" code={`Layer 1: Route Engine ETA (physics-based)
  Find route via Contraction Hierarchies (< 1 ms)
  For each segment: time = distance / speed (min of speed_limit, traffic_speed)
  
Layer 2: Traffic-Adjusted ETA
  traffic_speed = Redis GET traffic:{segment_id} â†’ current avg speed
  If no traffic data: use historical avg speed
  Add turn penalties (15-60s per major turn) and signal delays

Layer 3: ML Correction Model â­ (secret sauce)
  Gradient Boosted Trees (XGBoost/LightGBM)
  Features: route, traffic, temporal, weather, historical, spatial
  Output: correction_factor
  Final ETA = route_engine_ETA Ã— correction_factor`} />
          </section>
          <section>
            <h3>Traffic Aggregation Pipeline</h3>
            <CodeBlock language="text" code={`1. GPS Ingestion (10M points/sec) â†’ Kafka
2. Map Matching (Flink): GPS point â†’ road segment
3. Segment Speed Aggregation (Flink, 60-sec window):
   avg_speed = median(speeds), confidence = min(1.0, sample_count / 10)
4. Store in Redis: HSET traffic:{segment_id} speed {s} confidence {c}
   TTL: 120 seconds
5. Fallback hierarchy: real-time â†’ recent â†’ historical â†’ speed_limit Ã— 0.7`} />
          </section>
          <section>
            <h3>Batch ETA â€” Matching System Integration</h3>
            <CodeBlock language="text" code={`Many-to-One Routing:
  Reverse Dijkstra from destination â†’ find all 20 origins
  ~5 ms for 20 origins (vs 20 ms for separate queries)

ETA Matrix (pre-computed):
  H3 cells (resolution 9 â‰ˆ 175m), pre-compute cell-to-cell ETAs within 30 km
  ~500M pairs Ã— 4 bytes = 2 GB per city â†’ O(1) lookup
  Accuracy Â±2-3 min, good enough for initial matching

Refinement: After narrowing to top 3, compute exact ETA with full route + traffic`} />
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
      icon: "â—«",
      content: (
        <div className="stack-md">
          <section>
            <h3>Redis â€” Live Traffic + ETA Cache</h3>
            <CodeBlock language="text" code={`traffic:{segment_id} â†’ Hash { speed, confidence, updated_at } (TTL: 120s)
eta_matrix:{origin_h3}:{dest_h3} â†’ INT (eta_seconds) (TTL: 300s)
eta_cache:{origin_geo6}:{dest_geo6}:{mode}:{hour} â†’ INT (TTL: 300s)
hist_speed:{segment_id}:{dow}:{hour} â†’ FLOAT (no TTL, updated weekly)`} />
          </section>
          <section><h3>ClickHouse â€” Historical Trip Data</h3><CodeBlock language="sql" code={clickhouseSchema} /></section>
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
      icon: "â›¨",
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
      icon: "â—Ž",
      content: (
        <div className="stack-md">
          <section>
            <h3>Live ETA Updates â€” Smoothing</h3>
            <CodeBlock language="text" code={`displayed_eta = 0.7 Ã— previous + 0.3 Ã— raw
Only show change when delta > 2 min or > 10%

Why: GPS jitter â†’ ETA fluctuates Â±1 min
Without smoothing: "17 min" â†’ "18 min" â†’ "17 min" â†’ confusing`} />
          </section>
          <section>
            <h3>Time-Dependent Routing</h3>
            <CodeBlock language="text" code={`Trip starts at 5:30 PM, arrives at 6:30 PM (rush gets worse)

For each segment: estimated_arrival = departure + sum(previous_times)
  traffic_speed = predicted_speed(segment_id, estimated_arrival)

predicted_speed: within 60 min â†’ real-time + trend; 1-3h â†’ blend 30/70; 3h+ â†’ historical only`} />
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
      icon: "â‡†",
      content: (
        <div className="stack-md">
          <section>
            <h3>Haversine vs Road Distance vs Routing ETA</h3>
            <ContentTable
              headers={["Level", "Method", "Time", "Accuracy", "Use Case"]}
              rows={[
                { level: "1", method: "Haversine", time: "< 1 Î¼s", accuracy: "50-200% off", use: "Initial filter (5 km)" },
                { level: "2", method: "Road Distance (CH)", time: "< 1 ms", accuracy: "Distance correct, time rough", use: "Rank top 20" },
                { level: "3", method: "Routing ETA + Traffic + ML", time: "10-50 ms", accuracy: "Â±10%", use: "Final ETA to user" },
              ]}
            />
          </section>
          <section>
            <h3>XGBoost vs Deep Learning for ETA</h3>
            <CodeBlock language="text" code={`XGBoost â­:
  - Tabular features â†’ GBT excels (often beats DL on structured data)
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
