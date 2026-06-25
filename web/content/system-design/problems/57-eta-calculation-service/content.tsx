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



const kafkaEventDesign = `Topic: eta_calculation_service-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "eta_calculation_service-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: eta_calculation_service-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design an ETA Calculation Service: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors(["realtime"], []);
export const content: ProblemContent = {
  slug: "57-eta-calculation-service",
  category: "geo-location",
  difficulty: "hard",
  companies: ["Uber","Lyft","Google","Grab"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["12-caching-patterns-and-invalidation","06-sql-vs-nosql","01-back-of-the-envelope-estimation","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "57-eta-calculation-service",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch50": "Show domain depth beyond the baseline: async pipelines, consistency semantics, and operational SLOs.",
    "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  "preamble": {
    "prompt": "Design ETA Calculation Service.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Real-time traffic data ingestion, Graph-based routing with live weights, ML-based prediction?",
        "why": "Forces scope negotiation — senior candidates trim before drawing boxes."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
      }
    ],
    "inScope": [
      "Real-time traffic data ingestion",
      "Graph-based routing with live weights",
      "ML-based prediction",
      "Caching route segments",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Full payment processing (#24)",
      "Turn-by-turn map rendering (#54)",
      "Driver/rider identity verification and background checks"
    ],
    "assumptions": [
      "Single metro / region unless interviewer asks for multi-city",
      "Mobile clients with intermittent connectivity — server is source of truth",
      "Managed geo + messaging infra (Kafka, Redis, RDS) is acceptable"
    ]
  },
  "probes": [
    {
      "question": "How would you design Real-time traffic data ingestion?",
      "answer": "Real-time traffic data ingestion: When designing real-time traffic data ingestion in eta calculation service, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare real-time traffic data ingestion to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design graph-based routing with live weights?",
      "answer": "graph-based routing with live weights: rules for hard blocks (velocity, geo impossibility); ML for score-based review queue. Graph edges link devices/cards/merchants — ring detection via connected components. Optimize for precision on auto-decline (false positive = lost customer). Human review SLA for borderline scores. Never train on PII in logs.",
      "level": "senior"
    },
    {
      "question": "How would you design ML-based prediction?",
      "answer": "ML-based prediction: When designing ml-based prediction in eta calculation service, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare ml-based prediction to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design caching route segments?",
      "answer": "caching route segments: When designing caching route segments in eta calculation service, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare caching route segments to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    },
    {
      "question": "How do you roll out a schema or API change without downtime?",
      "answer": "Expand → dual-write/dual-read → backfill → contract. For eta calculation service: version APIs (v1/v2 parallel), feature-flag new paths, maintain backward compatibility for in-flight clients. Database: add nullable column first, backfill async, then enforce NOT NULL in phase 2. Rollback plan: flip flag off within 5 minutes.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core eta calculation service flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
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
      icon: "◈",
      content: (
        <ul>
          <li><strong>Accuracy</strong>: ETA within ±10% of actual travel time</li>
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
      icon: "⊞",
      content: (
        <CapacityTable rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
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
