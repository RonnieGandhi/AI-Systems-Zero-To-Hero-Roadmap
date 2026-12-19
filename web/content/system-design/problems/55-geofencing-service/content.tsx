import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Active geofences", calculation: "Given (assumption documented in value)", value: "100M" },
  { metric: "Active devices", calculation: "Given (assumption documented in value)", value: "10M concurrently" },
  { metric: "Location updates / sec", calculation: "From Location updates / day ÷ 86400 (+ peak factor in value)", value: "5M peak" },
  { metric: "Avg geofence polygon vertices", calculation: "Given (typical workload assumption)", value: "6" },
  { metric: "Geofence storage per fence", calculation: "Given", value: "~500 bytes" },
  { metric: "Total geofence data", calculation: "100M x 500B", value: "50 GB" },
  { metric: "Trigger events / sec", calculation: "Given", value: "~50K" },
  { metric: "Event notification delivery", calculation: "Given (assumption documented in value)", value: "< 5 seconds" },
];

const createGeofence = `POST /api/v1/geofences
{
  "name": "Downtown Store 42",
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
→ { "devices": [...], "count": 42 }`;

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
    updated_at      TIMESTAMP
);
CREATE INDEX idx_geometry ON geofences USING GIST(geometry);`;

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

const kafkaEventDesign = `Topics:
  location-updates: partition key: device_id (high-volume GPS stream)
  geofence-triggers: partition key: geofence_id (exit and enter events)
  Partitions: 256 / 32; Retention: 48h / 7 days; RF=3

Producer events:
  location-updates: { device_id, lat, lng, accuracy_m, speed, timestamp }
  geofence-triggers: { device_id, geofence_id, event: enter|exit, timestamp }

Consumer groups:
  1. geofence-evaluator: Flink spatial join against R-tree index to emit triggers
  2. trigger-delivery: webhooks, push notifications, and SMS via Trigger Delivery Service
  3. event-store: append to ClickHouse for audit and analytics

Sync path: POST /location → Kafka location-updates → 202 (never block on evaluation)
Point-in-polygon query path: Geofence Query Service uses in-memory spatial index
DLQ: location-updates-dlq; alert when evaluator lag > 30s`;

const commonApiErrors = buildApiErrors(["realtime"], []);
export const content: ProblemContent = {
  slug: "55-geofencing-service",
  quickCard: {
    kind: "hld",
    archetype: "Match a stream of GPS points against 100M fences. A coarse R-tree filter plus ray casting finds the hits, and per-device state in Redis fires each transition once.",
    decisions: [
      { choice: "Two-phase check with an R-tree, then ray casting", why: "The R-tree cuts 100M fences to 10 to 50 candidates, and point-in-polygon on 6 vertices takes microseconds." },
      { choice: "Kafka and Flink instead of evaluating in the API handler", why: "Per-request PostGIS calls would exhaust connections, so the API returns 202 and Flink evaluates asynchronously." },
      { choice: "Inside or outside state in Redis per device and fence", why: "Comparing against `device_fence:{device_id}:{fence_id}` emits only on a transition, so most updates are no-ops." },
      { choice: "Hysteresis with a 10m dead zone", why: "Enter needs 10m inside and exit needs 10m outside, so a phone on the boundary cannot flap." },
      { choice: "Dwell timer as a Redis key with a TTL", why: "`dwell_timer:{device}:{fence}` is set on enter and deleted on exit, so a drive-through never fires DWELL." },
      { choice: "Regional R-tree sidecars partitioned by geohash", why: "Each Flink worker loads only its own region's fences, and Kafka fence updates refresh the index within 30 seconds." },
    ],
    numbers: [
      { label: "active geofences", value: "100M" },
      { label: "location updates per second", value: "5M peak" },
      { label: "trigger events per second", value: "~50K" },
      { label: "trigger delivery target", value: "< 5 seconds" },
    ],
    failures: [
      { what: "GPS jitter storm near store boundaries", fix: "Widen hysteresis to 15m, lengthen the dwell timer and add a 5 minute re-enter cooldown." },
      { what: "Flink consumer lag at rush hour", fix: "Auto-scale task managers, shed low-priority app evaluations and extend webhook retries." },
      { what: "R-tree index goes stale after a bulk fence import", fix: "Force an index refresh on every worker, roll back the import and verify with a canary device." },
    ],
    followUps: [
      "One dense city cell holds 500K fences. How do you stop candidate sets from saturating Flink?",
      "How do you deliver webhooks at-least-once without flooding customers with duplicates?",
      "How do you cut battery drain and still catch a fence with a 50m radius?",
    ],
  },
  category: "geo-location",
  difficulty: "medium",
  companies: ["Uber", "Lyft", "DoorDash", "Google"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["06-sql-vs-nosql", "05-consistent-hashing", "20-stream-processing-basics", "31-system-design-interview-patterns", "41-geospatial-indexing-geohash-quadtree-and-s2"],
  seniorDepth: {
    "slug": "55-geofencing-service",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Start with R-tree coarse filter plus ray-casting point-in-polygon. Explain enter/exit state in Redis per device-fence pair.",
      "arch50": "Add Flink streaming at 5M location updates/sec, dwell timers with hysteresis, and webhook delivery within 5s.",
      "arch75": "Staff: geohash partitioning of 100M fences, false-trigger rate from GPS jitter, and ClickHouse event analytics at 50K triggers/sec."
    },
    "preamble": {
      "prompt": "Design a geofencing service that lets apps define virtual boundaries and get notified when devices enter, exit, or dwell inside them. Think store arrival alerts, fleet zone monitoring, or delivery drop-off detection.",
      "clarifyingQuestions": [
        {
          "question": "How many active geofences and devices are we supporting?",
          "why": "100M fences with 10M concurrent devices drives R-tree sharding and Flink partition strategy."
        },
        {
          "question": "What's the acceptable trigger latency?",
          "why": "Under 5 seconds requires streaming evaluation, not batch cron over location history."
        },
        {
          "question": "Do we need dwell detection or just enter/exit?",
          "why": "Dwell adds Redis TTL timers and hysteresis buffers to filter GPS jitter near boundaries."
        },
        {
          "question": "How do clients send location: streaming or batched?",
          "why": "Batch uploads from mobile with spotty connectivity change Kafka ingest pattern and state reconciliation."
        }
      ],
      "inScope": [
        "Geofence CRUD with polygon and circle types",
        "Streaming location evaluation at 5M updates/sec",
        "Enter, exit, and dwell event detection",
        "Webhook and push notification delivery",
        "Spatial indexing with R-tree two-phase filter",
        "Multi-tenant fence management"
      ],
      "outOfScope": [
        "Turn-by-turn navigation (covered in Map Rendering and Navigation)",
        "Full fleet dispatch and routing",
        "Device firmware and GPS hardware"
      ],
      "assumptions": [
        "100M active geofences, 10M concurrent devices, 5M location updates/sec peak",
        "Trigger events delivered within 5 seconds of boundary crossing",
        "Geofences as small as 50m radius must work with ±10m GPS accuracy"
      ]
    },
    "probes": [
      {
        "question": "How do you evaluate a location against 100M geofences in under 10ms?",
        "answer": "You do not scan 100M fences sequentially. In Phase 1, an R-tree on bounding boxes returns 10 to 50 candidates in O(log N) time. In Phase 2, ray-casting point-in-polygon checks run on each candidate, where 6 vertices across 50 candidates requires approximately 300 edge checks, taking only microseconds. Partitioning the R-tree by geohash region ensures each Flink worker loads only fences in its metro cell. The total per-update budget is under 1ms compute, with remaining time allocated to Kafka and Redis state lookups.",
        "level": "senior"
      },
      {
        "question": "How do enter/exit events work without duplicate triggers?",
        "answer": "Redis stores device_fence:{device_id}:{fence_id} as a hash containing state (inside or outside) and entered_at timestamp. On each location update, compare the new spatial state against stored state. A state transition from inside to outside emits an EXIT event, while outside to inside emits an ENTER event. Unchanged states result in a no-op. Idempotent webhook delivery uses event_id deduplication. At 5M updates/sec and approximately 50K triggers/sec, most updates are no-ops, which is expected.",
        "level": "senior"
      },
      {
        "question": "How does dwell detection avoid false triggers from GPS jitter?",
        "answer": "The system applies hysteresis: the enter threshold requires the point to be more than 10 meters inside the boundary, while the exit threshold requires the point to be more than 10 meters outside. The 10-meter dead zone prevents oscillation right at the perimeter. On ENTER, set dwell_timer:{device}:{fence} with TTL equal to dwell_seconds (for example, 120s). Each update inside verifies if the timer expired to emit DWELL. An EXIT prior to expiry deletes the timer. Without hysteresis, a device hovering on a store boundary could fire dozens of spurious enter and exit events per minute.",
        "level": "senior"
      },
      {
        "question": "Why Flink instead of evaluating geofences in the API handler?",
        "answer": "Handling 5M location updates/sec cannot synchronously hit PostGIS per request because database connections would exhaust immediately. Instead, clients post batch locations to Kafka partitioned by device_id. Flink consumes the stream, queries the regional R-tree sidecar, updates Redis state, and emits trigger events to a separate topic. Webhook workers consume triggers asynchronously while the API returns HTTP 202 immediately. End-to-end trigger latency easily satisfies the 5-second SLO with Kafka (around 50ms), Flink (around 200ms), and webhooks (under 2 seconds).",
        "level": "staff"
      },
      {
        "question": "What breaks when a dense urban cell has 500K fences?",
        "answer": "The R-tree candidate set balloons from 50 to more than 500 candidates per query. Flink task CPU saturates, consumer lag rises, and triggers breach the 5-second SLO. Mitigations include sub-partitioning fences by app_id within the cell, using H3 resolution-10 cells for finer sharding, and alerting on p99 candidate count per geohash. In addition, the engine can pre-filter by active_hours JSON so nighttime updates skip closed commercial fences.",
        "level": "senior"
      },
      {
        "question": "How do you store 100M fence definitions efficiently?",
        "answer": "PostGIS stores polygon geometry with a GIST index at roughly 500 bytes per fence, totaling 50 GB across 100M fences, which fits comfortably in memory across the cluster. Hot fences for active metropolitan areas load into in-memory R-tree replicas per Flink worker. Fence updates publish to Kafka, allowing workers to refresh their local index within 30 seconds. Circle fences (center coordinates and radius) skip polygon storage and use haversine distance checks in phase 2 only.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: PostGIS synchronous evaluation",
        "description": "Fence definitions reside in PostgreSQL with PostGIS. The location API runs ST_Contains per update while Redis caches the last known state. This works for thousands of devices but cannot scale to millions.",
        "components": [
          "PostGIS geofences table",
          "Synchronous Location API",
          "Redis device state",
          "Webhook dispatcher"
        ],
        "trigger": "PostGIS query p99 exceeds 10ms at 50K updates/sec and connection pool exhausted"
      },
      {
        "phase": "Phase 2: Kafka and Flink streaming pipeline",
        "description": "Location batches ingest into Kafka. Flink evaluates positions using regional R-tree sidecars and emits enter, exit, and dwell events to a trigger topic, with ClickHouse storing analytics.",
        "components": [
          "Kafka location-updates (256 partitions)",
          "Flink geofence evaluation job",
          "In-memory R-tree per region",
          "ClickHouse geofence_events"
        ],
        "trigger": "5M updates/sec peak, 100M active fences, and trigger latency SLO breaches"
      },
      {
        "phase": "Phase 3: Global multi-tenant scale",
        "description": "Geohash-based worker assignment with per-app rate limits, fence quotas, active-hours filtering, and cross-region fence replication for global enterprise applications.",
        "components": [
          "Geohash-partitioned Flink cluster",
          "Per-tenant webhook delivery queues",
          "Fence group bulk APIs",
          "Multi-region PostGIS read replicas"
        ],
        "trigger": "Multi-city fleet customers and compliance requires event retention per tenant"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Geofence evaluation latency",
          "target": "< 10 ms per location update",
          "rationale": "Flink processing budget that excludes network ingest time"
        },
        {
          "metric": "Trigger delivery latency",
          "target": "< 5 s end-to-end",
          "rationale": "Store arrival alerts and fleet alerts must feel real-time to users"
        },
        {
          "metric": "Service availability",
          "target": "99.99%",
          "rationale": "Missed enter events mean missed deliveries or security alerts"
        },
        {
          "metric": "Event durability",
          "target": "At-least-once with idempotent webhooks",
          "rationale": "A duplicate webhook is acceptable but a lost trigger is not"
        }
      ],
      "incidents": [
        {
          "scenario": "GPS jitter storm near store boundaries",
          "detection": "Trigger rate 10x baseline for single fence_id, plus customer complaints about duplicate alerts",
          "mitigation": "Widen hysteresis buffer to 15m, increase dwell timer, and suppress re-enter within 5 min cooldown"
        },
        {
          "scenario": "Flink consumer lag during rush hour",
          "detection": "Consumer lag > 30s and trigger p99 latency exceeds 5s",
          "mitigation": "Auto-scale Flink task managers, shed low-priority app evaluations, and extend webhook retry window"
        },
        {
          "scenario": "R-tree index stale after bulk fence import",
          "detection": "Triggers not firing for newly created fences, plus index version mismatch alert",
          "mitigation": "Force index refresh on all workers, roll back the bulk import, and validate with canary device"
        }
      ],
      "costDrivers": [
        "Kafka ingest: 5M msgs/sec x 100 bytes ≈ 500 MB/s sustained",
        "Flink compute: ~50 task managers for 5M evals/sec with regional R-tree",
        "PostGIS storage: 50 GB fence data + GIST index overhead",
        "ClickHouse: 50K trigger events/sec x 90-day retention for analytics"
      ],
      "multiRegion": "Fence definitions replicate to regional PostGIS replicas so applications configure fences in their home region. Location evaluation executes in the region where the device is active using Geo-DNS routing on the ingest endpoint. Cross-region triggers occur only when a fence spans an administrative boundary, which is rare. The system evaluates those border cells using the parent-region R-tree index."
    }
  },
  title: "Design a Geofencing Service",
  order: 55,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Clarify fence shapes, trigger events, and device update rate. The service requires geofence registration, streaming location ingestion from devices, and reliable enter, exit, and dwell event delivery.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: GPS jitter at the boundary causes enter and exit flapping, so emphasize why hysteresis buffers and dead zones are necessary.</p>
          </div>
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
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Enter/exit detection within seconds of GPS update. Millions of devices reporting location periodically.</p>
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
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>Device count multiplied by update frequency and fence volume drives the throughput of the spatial index and stream evaluation workers.</p>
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
            Geofencing matches streaming GPS points against fence polygons, sharing ingest patterns with <Link prefetch={false} href="/system-design/problems/58-realtime-vehicle-tracking" className="content-internal-link">Real-Time Vehicle Tracking</Link> and spatial partitioning with <Link prefetch={false} href="/system-design/problems/54-map-rendering-navigation" className="content-internal-link">Map Rendering & Navigation</Link>. We index fences in an R-tree or geohash grid for coarse filtering, run point-in-polygon algorithms on candidate fences, and track enter or exit state per device-fence pair in Redis with hysteresis buffers to absorb GPS jitter at boundaries.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: synchronous inline evaluation works for dozens of fences, but at thousands per device, move to asynchronous stream processing with pre-filtered candidates.</p>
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
            <h3>Two-Phase Spatial Evaluation Flow</h3>
            <p>
              GPS updates flow from ingestion through spatial candidate queries, state transition evaluations (inside vs outside), and downstream event delivery. Hysteresis buffers prevent boundary flutter caused by noisy GPS readings.
            </p>
            <p>
              The expensive part is not the polygon geometry math, because ray casting across 6 vertices completes in microseconds. The primary scalability challenge is narrowing 100M global geofences down to a handful of local candidates per location update, followed by tracking per-device state so enter and exit events fire exactly once. For the underlying stream processing architecture, see <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Stream Processing Basics</Link>.
            </p>
          </section>
          <section>
            <h3>Spatial Index: Two-Phase Filtering</h3>
            <CodeBlock language="text" code={`Phase 1: Coarse filtering with spatial index (R-tree or Geohash)
  Each geofence has a bounding box → R-tree indexes these
  Query: "Which bounding boxes contain (lat, lng)?"
  Result: ~10-50 candidate geofences (from 100M → 50)
  Time: O(log N)

Phase 2: Precise point-in-polygon test (ray casting)
  For each candidate, ray from point to infinity
  Count intersections with polygon edges
  Odd → inside; Even → outside
  Time: O(V) per polygon (~300 operations → microseconds)

Total: < 1 ms per location update`} />
          </section>
          <section>
            <h3>Geofence Evaluation Engine: Processing 5M Updates/Sec</h3>
            <CodeBlock language="text" code={`Architecture: Flink streaming application

Kafka Topic: location-updates (256 partitions by device_id)

Flink Job:
  1. Consume location updates
  2. Query spatial index (R-tree via sidecar)
  3. Get candidate geofences (10-50)
  4. Point-in-polygon check for each
  5. Compare with previous state (Redis lookup)
  6. If state changed → emit trigger event to Kafka

Scaling: Partition by geohash region, each worker loads only its region's fences`} />
          </section>
          <section>
            <h3>Dwell Detection: Preventing False Triggers</h3>
            <CodeBlock language="text" code={`On ENTER: Start a dwell timer (e.g., 60 seconds)
  SET dwell_timer:{device}:{fence} 1 EX 60

On each update inside: check if timer expired → trigger DWELL event
On EXIT before expiry: delete timer → pass-through ignored

GPS Jitter handling: Hysteresis buffer
  Enter threshold: > 10m inside boundary
  Exit threshold: > 10m outside boundary
  Dead zone: within 10m → maintain current state`} />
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
            <h3>Geofence Lifecycle APIs</h3>
            <p>The service exposes endpoints to register virtual boundaries, stream batched client locations, retrieve event history, and inspect active devices inside a fence perimeter.</p>
          </section>
          <section><h3>Create Geofence</h3><CodeBlock language="http" code={createGeofence} /></section>
          <section><h3>Batch Location Update</h3><CodeBlock language="http" code={batchLocation} /></section>
          <section><h3>Get Geofence Events</h3><CodeBlock language="http" code={getEvents} /></section>
          <section><h3>Query Active Devices</h3><CodeBlock language="http" code={activeDevices} /></section>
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
          <section><h3>PostgreSQL and PostGIS: Geofence Definitions</h3><CodeBlock language="sql" code={pgSchema} /></section>
          <section>
            <h3>Redis: Device State and Dwell Timers</h3>
            <CodeBlock language="text" code={`device_fence:{device_id}:{fence_id} → Hash { state, entered_at }
dwell_timer:{device_id}:{fence_id} → "1" (TTL: dwell_seconds)
device_loc:{device_id} → Hash { lat, lng, accuracy, timestamp }
fence_device_count:{fence_id} → INT`} />
          </section>
          <section><h3>ClickHouse: Event Analytics</h3><CodeBlock language="sql" code={clickhouseSchema} /></section>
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
            { concern: "Evaluation engine failure", solution: "Flink checkpointing and consumer group rebalance" },
            { concern: "Spatial index crash", solution: "Rebuild from PostGIS (2-3 min for 100M fences), and replicas serve during rebuild" },
            { concern: "Redis state loss", solution: "Redis Cluster with AOF persistence" },
            { concern: "Webhook delivery failure", solution: "Exponential backoff retry (max 5) with dead letter queue routing" },
            { concern: "Duplicate triggers", solution: "Idempotent processing: deduplicate by (device, fence, type, 5-min window)" },
            { concern: "GPS accuracy poor", solution: "Ignore updates with accuracy greater than 100 meters" },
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
            <h3>Battery Optimization: Adaptive Location Frequency</h3>
            <CodeBlock language="text" code={`Far from geofence (>5km): update every 5 min (cell tower) → negligible battery
Approaching (1-5km): update every 60 sec (WiFi-assisted) → ~1%/hr
Near boundary (<1km): update every 10 sec (GPS) → ~3%/hr
Inside fence (dwell): update every 30 sec → ~2%/hr`} />
          </section>
          <section>
            <h3>Client-Side vs Server-Side vs Hybrid</h3>
            <CodeBlock language="text" code={`Hybrid Approach ⭐:
  1. Server manages all 100M geofences
  2. For each device, server identifies 20 nearest fences
  3. Push these 20 to client's native geofencing API
  4. Client triggers instantly (offline-capable)
  5. Client also sends location updates for fences beyond the 20`} />
          </section>

          <section>
            <h3>Per-Subscription Fence Subsets</h3>
            <p>
              Scanning 100M global fences per GPS update does not scale. Index fences by geohash cell. For each device
              subscription, maintain only the fence IDs that intersect the user&apos;s recent cells (typically 20 to 50).
              Push that subset to the client for offline enter/exit, and the server reconciles on reconnect.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50 and arch75 depth unless interviewing for a staff-level role.</p>
                <ul className="minute-cut-list">
                  <li>Point-in-polygon and radius checks against geofence definitions (5 min)</li>
                  <li>Geohash grid indexing to narrow candidate fences before evaluation (6 min)</li>
                  <li>Event-driven triggers: location ingestion, candidate matching, and queue delivery (5 min)</li>
                  <li>Synchronous inline evaluation vs asynchronous stream processing trade-offs (5 min)</li>
                  <li>Fence versioning when businesses update geographical boundaries (4 min)</li>
                </ul>
              </li>
              <li>Frame the core evaluation as a point-in-polygon or radius check against geofence definitions, using a batch spatial pre-filter before executing exact geometry algorithms.</li>
              <li>Explain geohash grid indexing to narrow candidate fences before running precise intersection tests.</li>
              <li>Cover event-driven triggers where incoming location updates match candidate fences and publish enter or exit events directly to a streaming queue.</li>
              <li>Discuss synchronous inline evaluation with low latency for limited fences vs asynchronous evaluation for millions of fences with seconds of delay.</li>
              <li>Mention fence versioning when businesses update boundaries because in-flight trips and active evaluations require a consistent fence snapshot.</li>
              <li>Common pitfall: brute-force checking every fence globally fails at scale, so using a hierarchical spatial index is non-negotiable.</li>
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
            <h3>Spatial Indexing Architecture: R-tree vs Geohash Grid vs Quadtree</h3>
            <p>
              Grid indexes, bounding volume hierarchies, and adaptive quadtrees offer distinct trade-offs across query throughput, memory overhead, and irregular polygon support. Compare with spatial partitioning patterns in <Link prefetch={false} href="/system-design/problems/56-foursquare-checkins" className="content-internal-link">Foursquare Check-ins</Link>.
            </p>
            <ContentTable
              headers={["Index", "Characteristics", "Memory", "Best For"]}
              rows={[
                { index: "R-tree ⭐", chars: "Balanced tree of bounding rectangles, great for overlapping polygons", memory: "10 GB for 100M", best: "General purpose, PostGIS" },
                { index: "Geohash Grid", chars: "Divide world into grid cells, simpler, works with Redis", memory: "Depends on precision", best: "Distributed cache, simpler deployments" },
                { index: "Quadtree", chars: "Recursive subdivision, adapts to density", memory: "Dynamic", best: "Non-uniform distribution (dense + sparse)" },
              ]}
            />
          </section>
          <section>
            <h3>In-Line vs Async Evaluation</h3>
            <CodeBlock language="text" code={`In-Line: Synchronous check in request path → lowest latency but can't handle 5M/sec
Async (Kafka + Flink) ⭐: Decouple ingestion from evaluation → handles 5M/sec easily
  For safety-critical: use in-line path for high-priority fences`} />
          </section>
        </div>
      ),
    },
  ],
};
