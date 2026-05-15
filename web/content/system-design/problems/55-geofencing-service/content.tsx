import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "Active geofences", value: "100M" },
  { metric: "Active devices", value: "10M concurrently" },
  { metric: "Location updates / sec", value: "5M peak" },
  { metric: "Avg geofence polygon vertices", value: "6" },
  { metric: "Geofence storage per fence", value: "~500 bytes" },
  { metric: "Total geofence data", value: "100M Ã— 500B = 50 GB" },
  { metric: "Trigger events / sec", value: "~50K" },
  { metric: "Event notification delivery", value: "< 5 seconds" },
];

const createGeofence = `POST /api/v1/geofences
{
  "name": "Downtown Store #42",
  "type": "polygon",
  "coordinates": [
    {"lat": 37.7749, "lng": -122.4194},
    {"lat": 37.7759, "lng": -122.4184},
    {"lat": 37.7739, "lng": -122.4174},
    {"lat": 37.7729, "lng": -122.4184}
  ],
  "triggers": ["enter", "exit", "dwell"],
  "dwell_time_seconds": 120,
  "metadata": {"store_id": "s-42"},
  "webhook_url": "https://client.example.com/geofence-events"
}
Response: 201 Created { "fence_id": "fence-uuid", "status": "active" }`;

const batchLocation = `POST /api/v1/locations/batch
{
  "device_id": "device-uuid",
  "locations": [
    {"lat": 37.7749, "lng": -122.4194, "accuracy": 10, "timestamp": 1710400000},
    {"lat": 37.7751, "lng": -122.4190, "accuracy": 8, "timestamp": 1710400005}
  ]
}`;

const getEvents = `GET /api/v1/geofences/{fence_id}/events?start=2025-03-14T00:00:00Z&end=2025-03-14T23:59:59Z`;

const activeDevices = `GET /api/v1/geofences/{fence_id}/devices?status=inside
â†’ { "devices": [...], "count": 42 }`;

const pgSchema = `CREATE TABLE geofences (
    fence_id        UUID PRIMARY KEY,
    app_id          UUID NOT NULL,
    name            VARCHAR(255),
    fence_type      ENUM('polygon', 'circle') NOT NULL,
    geometry        GEOMETRY(Polygon, 4326),
    center_lat      DECIMAL(10,7),
    center_lng      DECIMAL(10,7),
    radius_meters   INT,
    triggers        JSONB,
    dwell_seconds   INT DEFAULT 0,
    metadata        JSONB,
    group_id        UUID,
    webhook_url     TEXT,
    active          BOOLEAN DEFAULT TRUE,
    active_hours    JSONB,
    created_at      TIMESTAMP,
    updated_at      TIMESTAMP,
    SPATIAL INDEX idx_geometry (geometry)
);`;

const clickhouseSchema = `CREATE TABLE geofence_events (
    event_id        UUID,
    fence_id        UUID,
    device_id       UUID,
    app_id          UUID,
    event_type      Enum8('enter'=1, 'exit'=2, 'dwell'=3),
    timestamp       DateTime,
    lat             Float64,
    lng             Float64,
    dwell_seconds   UInt32
) ENGINE = MergeTree()
PARTITION BY toYYYYMM(timestamp)
ORDER BY (app_id, fence_id, timestamp);`;

export const content: ProblemContent = {
  slug: "55-geofencing-service",
  title: "Design a Geofencing Service",
  order: 55,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
      content: (
        <ul>
          <li><strong>Create geofences</strong>: Define virtual geographic boundaries with metadata</li>
          <li><strong>Real-time trigger</strong>: Detect enter, exit, or dwell events</li>
          <li><strong>Event notifications</strong>: Fire webhooks/push on geofence triggers</li>
          <li><strong>Bulk management</strong>: Support millions of active geofences</li>
          <li><strong>Geofence types</strong>: Static, dynamic, time-based</li>
          <li><strong>Dwell detection</strong>: Trigger after user stays inside for N seconds</li>
          <li><strong>Geofence groups</strong>: Group by category</li>
          <li><strong>Analytics</strong>: Track entry/exit counts, dwell time</li>
          <li><strong>Multi-tenant</strong>: Support multiple clients</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Geofence check in &lt; 10 ms per device update</li>
          <li><strong>Real-time</strong>: Event triggered within 5 seconds</li>
          <li><strong>Scale</strong>: 100M+ active geofences, 10M+ devices</li>
          <li><strong>Throughput</strong>: 5M location updates/sec at peak</li>
          <li><strong>Accuracy</strong>: Handle geofences as small as 50m radius</li>
          <li><strong>Availability</strong>: 99.99%</li>
          <li><strong>Durability</strong>: No trigger events lost (at-least-once delivery)</li>
          <li><strong>Battery Aware</strong>: Minimize GPS polling frequency</li>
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
            <h3>Spatial Index â€” Two-Phase Filtering</h3>
            <CodeBlock language="text" code={`Phase 1: Coarse filtering with spatial index (R-tree or Geohash)
  Each geofence has a bounding box â†’ R-tree indexes these
  Query: "Which bounding boxes contain (lat, lng)?"
  Result: ~10-50 candidate geofences (from 100M â†’ 50)
  Time: O(log N)

Phase 2: Precise point-in-polygon test (ray casting)
  For each candidate, ray from point to infinity
  Count intersections with polygon edges
  Odd â†’ inside; Even â†’ outside
  Time: O(V) per polygon (~300 operations â†’ microseconds)

Total: < 1 ms per location update`} />
          </section>
          <section>
            <h3>Geofence Evaluation Engine â€” Processing 5M Updates/Sec</h3>
            <CodeBlock language="text" code={`Architecture: Flink streaming application

Kafka Topic: location-updates (256 partitions by device_id)

Flink Job:
  1. Consume location updates
  2. Query spatial index (R-tree via sidecar)
  3. Get candidate geofences (10-50)
  4. Point-in-polygon check for each
  5. Compare with previous state (Redis lookup)
  6. If state changed â†’ emit trigger event to Kafka

Scaling: Partition by geohash region, each worker loads only its region's fences`} />
          </section>
          <section>
            <h3>Dwell Detection â€” Preventing False Triggers</h3>
            <CodeBlock language="text" code={`On ENTER: Start a dwell timer (e.g., 60 seconds)
  SET dwell_timer:{device}:{fence} 1 EX 60

On each update inside: check if timer expired â†’ trigger DWELL event
On EXIT before expiry: delete timer â†’ pass-through ignored

GPS Jitter handling: Hysteresis buffer
  Enter threshold: > 10m inside boundary
  Exit threshold: > 10m outside boundary
  Dead zone: within 10m â†’ maintain current state`} />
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
          <section><h3>Create Geofence</h3><CodeBlock language="http" code={createGeofence} /></section>
          <section><h3>Batch Location Update</h3><CodeBlock language="http" code={batchLocation} /></section>
          <section><h3>Get Geofence Events</h3><CodeBlock language="http" code={getEvents} /></section>
          <section><h3>Query Active Devices</h3><CodeBlock language="http" code={activeDevices} /></section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "â—«",
      content: (
        <div className="stack-md">
          <section><h3>PostgreSQL + PostGIS â€” Geofence Definitions</h3><CodeBlock language="sql" code={pgSchema} /></section>
          <section>
            <h3>Redis â€” Device State + Dwell Timers</h3>
            <CodeBlock language="text" code={`device_fence:{device_id}:{fence_id} â†’ Hash { state, entered_at }
dwell_timer:{device_id}:{fence_id} â†’ "1" (TTL: dwell_seconds)
device_loc:{device_id} â†’ Hash { lat, lng, accuracy, timestamp }
fence_device_count:{fence_id} â†’ INT`} />
          </section>
          <section><h3>ClickHouse â€” Event Analytics</h3><CodeBlock language="sql" code={clickhouseSchema} /></section>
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
            { concern: "Evaluation engine failure", solution: "Flink checkpointing; consumer group rebalance" },
            { concern: "Spatial index crash", solution: "Rebuild from PostGIS (2-3 min for 100M fences); replicas serve during rebuild" },
            { concern: "Redis state loss", solution: "Redis Cluster with AOF persistence" },
            { concern: "Webhook delivery failure", solution: "Exponential backoff retry (max 5); DLQ" },
            { concern: "Duplicate triggers", solution: "Idempotent processing: dedup by (device, fence, type, 5-min window)" },
            { concern: "GPS accuracy poor", solution: "Ignore updates with accuracy > 100m" },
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
            <h3>Battery Optimization: Adaptive Location Frequency</h3>
            <CodeBlock language="text" code={`Far from geofence (>5km): update every 5 min (cell tower) â†’ negligible battery
Approaching (1-5km): update every 60 sec (WiFi-assisted) â†’ ~1%/hr
Near boundary (<1km): update every 10 sec (GPS) â†’ ~3%/hr
Inside fence (dwell): update every 30 sec â†’ ~2%/hr`} />
          </section>
          <section>
            <h3>Client-Side vs Server-Side vs Hybrid</h3>
            <CodeBlock language="text" code={`Hybrid Approach â­:
  1. Server manages all 100M geofences
  2. For each device, server identifies 20 nearest fences
  3. Push these 20 to client's native geofencing API
  4. Client triggers instantly (offline-capable)
  5. Client also sends location updates for fences beyond the 20`} />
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
            <h3>R-tree vs Geohash Grid vs Quadtree</h3>
            <ContentTable
              headers={["Index", "Characteristics", "Memory", "Best For"]}
              rows={[
                { index: "R-tree â­", chars: "Balanced tree of bounding rectangles, great for overlapping polygons", memory: "10 GB for 100M", best: "General purpose, PostGIS" },
                { index: "Geohash Grid", chars: "Divide world into grid cells, simpler, works with Redis", memory: "Depends on precision", best: "Distributed cache, simpler deployments" },
                { index: "Quadtree", chars: "Recursive subdivision, adapts to density", memory: "Dynamic", best: "Non-uniform distribution (dense + sparse)" },
              ]}
            />
          </section>
          <section>
            <h3>In-Line vs Async Evaluation</h3>
            <CodeBlock language="text" code={`In-Line: Synchronous check in request path â†’ lowest latency but can't handle 5M/sec
Async (Kafka + Flink) â­: Decouple ingestion from evaluation â†’ handles 5M/sec easily
  For safety-critical: use in-line path for high-priority fences`} />
          </section>
        </div>
      ),
    },
  ],
};
