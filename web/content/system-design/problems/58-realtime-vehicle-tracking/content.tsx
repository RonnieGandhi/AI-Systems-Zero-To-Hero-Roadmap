import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Active vehicles", calculation: "Given (assumption documented in value)", value: "10M" },
  { metric: "Avg location update interval", calculation: "Given (typical workload assumption)", value: "5 seconds" },
  { metric: "Location updates / day", calculation: "2M/sec × 86400", value: "~173B events" },
  { metric: "Location updates / sec", calculation: "10M vehicles ÷ 5 sec interval", value: "~2M" },
  { metric: "Location point size", calculation: "Given (assumption documented in value)", value: "100 bytes" },
  { metric: "Raw data / day", calculation: "2M × 100B × 86400", value: "~17 TB" },
  { metric: "Concurrent dashboard viewers", calculation: "Given (peak load assumption)", value: "500K" },
  { metric: "WebSocket connections", calculation: "Given (assumption documented in value)", value: "500K (dashboard) + 10M (vehicles)" },
  { metric: "Historical queries / sec", calculation: "From Historical queries / day ÷ 86400 (+ peak factor in value)", value: "10K" },
];



const kafkaEventDesign = `Topic: vehicle-locations
  Partitions: 512 (scale Flink consumers — 2M updates/sec)
  Partition key: vehicle_id (NOT fleet_id — avoids hot-partition on large fleets)
  Retention: 48h (replay after TimescaleDB outage)
  Replication factor: 3, min.insync.replicas: 2

Producer: MQTT broker bridge (idempotent producer)
  Event: { vehicle_id, lat, lng, speed, heading, timestamp, events[] }

Consumer groups:
  1. location-processor — Flink: validate, dedup, HSET vehicle_loc:{id} in Redis (5-min TTL)
     → PUBLISH fleet:{fleet_id} for dashboard WebSocket fan-out
  2. trail-writer — batch INSERT into TimescaleDB location_points hypertable
  3. alert-engine — geofence breach, speed > 300 km/h, idle > 30 min → vehicle-alerts topic

Topic: vehicle-alerts (64 partitions) → Notification Service (push, webhook)
Topic: vehicle-status-changes (64 partitions) → fleet management integrations

Sync path: MQTT ingest ACK < 100ms; dashboard reads Redis latest position
Async path: trail history and alerts never block GPS ingest
DLQ: vehicle-locations-dlq after 3 retries; alert when consumer lag > 60s`;

const commonApiErrors = buildApiErrors(["realtime"], []);
export const content: ProblemContent = {
  slug: "58-realtime-vehicle-tracking",
  category: "geo-location",
  difficulty: "medium",
  companies: ["Uber", "Lyft", "Grab", "DoorDash"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["31-system-design-interview-patterns", "03-network-protocols-http-grpc-websocket-dns", "20-stream-processing-basics", "12-caching-patterns-and-invalidation"],
  seniorDepth: {
    "slug": "58-realtime-vehicle-tracking",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Start with MQTT vs HTTP bandwidth math for 10M vehicles at 5s intervals. Redis for latest position, basic dashboard WebSocket.",
      "arch50": "Add Flink validation pipeline, TimescaleDB batch trail writes, and Redis Pub/Sub for 500K dashboard viewers.",
      "arch75": "Staff: 17 TB/day storage tiering, trajectory compression, geofence integration, and 10M persistent MQTT connections."
    },
    "preamble": {
      "prompt": "Design a real-time vehicle tracking system for fleet operators and delivery companies. Ingest GPS from millions of vehicles, show live positions on a dashboard, store route history for replay, and push ETA updates to end customers.",
      "clarifyingQuestions": [
        {
          "question": "How often do vehicles report location and over what protocol?",
          "why": "5-second intervals over MQTT vs HTTP changes bandwidth from 21 TB/day to 690 TB/day at 10M vehicles."
        },
        {
          "question": "How fresh must dashboard updates be?",
          "why": "3-second freshness requires Redis latest-position writes and Pub/Sub, not polling PostgreSQL."
        },
        {
          "question": "How long must historical trails be retained?",
          "why": "90 days raw + 2 years aggregated drives TimescaleDB hot tier vs ClickHouse cold tier."
        },
        {
          "question": "Do we need geofence alerts and speed violations?",
          "why": "Event detection adds Flink stateful processing beyond simple position storage."
        }
      ],
      "inScope": [
        "MQTT ingestion for 10M vehicles",
        "Latest position in Redis with Pub/Sub to dashboards",
        "Trail persistence in TimescaleDB",
        "Fleet dashboard with 500K concurrent viewers",
        "Historical route replay",
        "Movement status detection (moving/idle/offline)"
      ],
      "outOfScope": [
        "Turn-by-turn navigation (#54)",
        "Full geofencing platform (#55)",
        "Vehicle maintenance scheduling"
      ],
      "assumptions": [
        "10M active vehicles, 2M location updates/sec, 5-second reporting interval",
        "Dashboard updates visible within 3 seconds; 17 TB raw data per day",
        "90-day raw trail retention; 99.99% availability"
      ]
    },
    "probes": [
      {
        "question": "Why MQTT instead of HTTP for vehicle GPS reporting?",
        "answer": "HTTP costs ~4 KB overhead per request. At 12 updates/min × 10M vehicles that's ~690 TB/day in headers alone. MQTT persistent connections send ~120 bytes per update (20-byte header + 100-byte payload) = ~21 TB/day — 34× less bandwidth. QoS 1 gives at-least-once delivery. Last Will Testament detects offline vehicles when the connection drops. EMQX cluster: ~200K connections per broker × 50 brokers = 10M vehicles.",
        "level": "senior"
      },
      {
        "question": "How does the latest-position path stay under 3 seconds?",
        "answer": "MQTT broker bridges to Kafka. Flink validates (lat/lng range, speed < 300 km/h), deduplicates, HSET vehicle_loc:{id} in Redis with 5-min TTL, and PUBLISH to fleet:{fleet_id} channel. Dashboard WebSocket subscribes to Redis Pub/Sub. End-to-end: MQTT (~100ms) + Kafka (~50ms) + Flink (~500ms) + Pub/Sub (~50ms) ≈ 700ms typical, well under 3s SLO.",
        "level": "senior"
      },
      {
        "question": "How do you write 2M location points/sec to durable storage?",
        "answer": "Don't write each point synchronously. Flink batches 5 seconds of updates → 10M rows per batch. TimescaleDB hypertable with time partitioning handles 2.5M rows per shard across 4 nodes in < 1s bulk insert. Compression policy reduces 17 TB/day raw to ~2 TB/day on disk after 7 days. ClickHouse takes over for 2+ year analytics aggregates.",
        "level": "senior"
      },
      {
        "question": "How does movement status detection work?",
        "answer": "Flink tracks last N speeds per vehicle. speed > 5 km/h → moving. speed < 5 km/h for < 5 min → idle. speed < 2 km/h for > 5 min → parked. No update for > 5 min → offline (Redis TTL expiry). Status changes publish to fleet dashboard channel. Fleet operators filter map view by status without querying history.",
        "level": "staff"
      },
      {
        "question": "How do you serve historical replay for a 4-hour delivery route?",
        "answer": "Query TimescaleDB: SELECT lat, lng, timestamp FROM vehicle_trail WHERE vehicle_id = ? AND timestamp BETWEEN ? AND ? ORDER BY timestamp. PostGIS optional for map-matched trail. For 4 hours at 5s intervals = 2,880 points — return as GeoJSON polyline. Replay UI animates client-side. Cold data (> 90 days) may need ClickHouse export — warn user of 30s load time.",
        "level": "senior"
      },
      {
        "question": "What breaks when a single fleet sends 50K updates/sec during rush hour?",
        "answer": "Kafka partition hot spot if all vehicles share one fleet_id as partition key. One Flink subtask processes 50K/sec while others idle. Redis Pub/Sub fan-out to 500 dashboard viewers on that fleet spikes network. Fix: partition Kafka by vehicle_id not fleet_id; dashboard subscribes only to viewport bounding-box via geohash channels.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1 — HTTP ingest + PostgreSQL",
        "description": "Vehicles POST location over HTTP. Latest position and trail in PostgreSQL. Dashboard polls every 10s. Works for thousands of vehicles.",
        "components": [
          "HTTP Location API",
          "PostgreSQL vehicle_positions",
          "Polling-based dashboard"
        ],
        "trigger": "DB write QPS exceeds 5K; dashboard feels stale; cellular data costs anger fleet customers"
      },
      {
        "phase": "Phase 2 — MQTT + Redis + TimescaleDB",
        "description": "MQTT broker cluster for 10M connections. Flink pipeline to Redis (latest) and TimescaleDB (trail). WebSocket dashboard via Redis Pub/Sub.",
        "components": [
          "EMQX MQTT cluster",
          "Kafka + Flink processor",
          "Redis latest position + Pub/Sub",
          "TimescaleDB hypertable"
        ],
        "trigger": "10M vehicles; 2M updates/sec; 3-second freshness SLO"
      },
      {
        "phase": "Phase 3 — Multi-tenant fleet platform",
        "description": "Per-tenant isolation, geofence alert integration, customer-facing delivery tracking links, ClickHouse cold analytics, trajectory compression for storage cost.",
        "components": [
          "Multi-tenant fleet namespaces",
          "Geofence alert consumer",
          "Public tracking URL service",
          "ClickHouse 2-year aggregates"
        ],
        "trigger": "17 TB/day storage cost; compliance requires 2-year retention; delivery ETA customer feature"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Position freshness on dashboard",
          "target": "< 3 s from device report to map update",
          "rationale": "Fleet managers and delivery customers expect near-real-time tracking"
        },
        {
          "metric": "Ingest availability",
          "target": "99.99%",
          "rationale": "Lost GPS points create gaps in compliance trails and insurance disputes"
        },
        {
          "metric": "Trail durability",
          "target": "Zero data loss on committed points",
          "rationale": "Kafka + TimescaleDB replication; replay from Kafka if Flink fails"
        },
        {
          "metric": "Dashboard load p99",
          "target": "< 500 ms for fleet overview aggregations",
          "rationale": "500K concurrent viewers polling fleet stats"
        }
      ],
      "incidents": [
        {
          "scenario": "MQTT broker cluster split-brain",
          "detection": "Duplicate vehicle connections; position jumps on map",
          "mitigation": "Quorum-based cluster heal; dedup by (vehicle_id, timestamp) in Flink; alert ops"
        },
        {
          "scenario": "TimescaleDB bulk insert lag",
          "detection": "Flink checkpoint duration > 60s; trail query returns stale data",
          "mitigation": "Scale DB write replicas; increase batch window to 10s temporarily; drain Kafka lag"
        },
        {
          "scenario": "Redis Pub/Sub subscriber storm",
          "detection": "Redis CPU 100%; dashboard WebSocket disconnects",
          "mitigation": "Shard Pub/Sub by geohash viewport; throttle updates to 1/sec per vehicle on map"
        }
      ],
      "costDrivers": [
        "MQTT broker cluster: 50 nodes for 10M persistent connections",
        "TimescaleDB storage: 17 TB/day raw, ~2 TB/day compressed after policy",
        "Kafka: 2M msgs/sec × 100 bytes retention buffer",
        "Redis: 10M vehicle_loc keys × ~200 bytes = 2 GB working set"
      ],
      "multiRegion": "Vehicles connect to nearest MQTT broker via geo-DNS. Location data stays in-region for compliance. Fleet dashboards can be global — aggregate via regional Redis read replicas with 1–2s cross-region lag acceptable for fleet overview. Trail data does not cross regions."
    }
  } as any,
  title: "Design a Real-time Vehicle Tracking System",
  order: 58,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Clarify update frequency and who subscribes (rider, driver, ops). You&apos;ll want GPS ingestion, live map position, and trip history.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: distinguish from #57 (ETA math) — here you&apos;re tracking position, not predicting arrival.</p>
          </div>
          <ul>
            <li><strong>Live tracking</strong>: Display real-time location of vehicles on a map (fleet management, delivery tracking)</li>
            <li><strong>Location ingestion</strong>: Ingest GPS coordinates from thousands/millions of vehicles at configurable intervals</li>
            <li><strong>Trip tracking</strong>: Track active trips with start, waypoints, and end; record full route trail</li>
            <li><strong>Geofence alerts</strong>: Trigger alerts when vehicles enter/exit defined zones</li>
            <li><strong>Historical playback</strong>: Replay a vehicle's route over any past time period</li>
            <li><strong>Speed/idle alerts</strong>: Detect speeding, excessive idling, harsh braking events</li>
            <li><strong>Fleet dashboard</strong>: Real-time overview of entire fleet: active, idle, offline vehicles</li>
            <li><strong>ETA for deliveries</strong>: Show customer the live position and ETA of their delivery</li>
            <li><strong>Multi-tenant</strong>: Support multiple fleet operators on the same platform</li>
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
          <p>Position updates every few seconds visible on map within 1-2 seconds. Millions of concurrent active trips.</p>
          <ul>
            <li><strong>Real-time</strong>: Location updates visible on dashboard within 3 seconds of device report</li>
            <li><strong>High Throughput</strong>: Handle 2M location updates/sec (10M vehicles × 5s interval)</li>
            <li><strong>Scalability</strong>: Support 10M+ simultaneously tracked vehicles</li>
            <li><strong>Durability</strong>: No location data point lost (required for compliance, insurance, disputes)</li>
            <li><strong>Low Latency</strong>: Map updates in &lt; 3 seconds; dashboard aggregations in &lt; 500 ms</li>
            <li><strong>Availability</strong>: 99.99%</li>
            <li><strong>Data Retention</strong>: Raw location trails retained for 90 days; aggregated data for 2+ years</li>
            <li><strong>Bandwidth Efficiency</strong>: Minimize cellular data usage for vehicle trackers</li>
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
          <p>GPS points per second and subscriber fan-out drive Kafka and WebSocket sizing.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <>
          <p>
            Vehicle tracking is a write-heavy telemetry pipeline: devices publish GPS every few seconds over MQTT, Kafka absorbs spikes, Flink aggregates optional trail history, and Redis holds the latest position per vehicle for sub-10ms dashboard reads. WebSocket gateways shard subscriptions by geohash so one map viewport does not fan out globally.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: MQTT vs HTTP — at 5s intervals × 10M vehicles, persistent connections save enormous handshake overhead.</p>
          </div>
          <AsciiDiagram diagram={architectureAscii} />
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>Walk GPS → Kafka → state update → WebSocket push. Geospatial indexing helps nearby-driver matching.</p>
          <p>
            The write path is optimized for volume: MQTT keeps 10M vehicle connections lean, Flink validates and
            fans out to Redis for live reads and TimescaleDB for durable trails. Dashboard viewers subscribe over
            WebSocket to Redis Pub/Sub instead of polling the database.
          </p>
          <section>
            <h3>Connection Gateway: Handling 10M Persistent Connections</h3>
            <p><strong>MQTT vs HTTP for vehicle GPS</strong>: HTTP has ~4 KB overhead per update × 12 updates/min × 10M vehicles ≈ 690 TB/day wasted bandwidth. <strong>MQTT ⭐</strong>: Persistent connection with ~20 bytes header + 100 bytes payload = 120 bytes per update. For 10M vehicles: ~21 TB/day (~34× less!). QoS 1 ensures at-least-once delivery. Built-in reconnection handling for tunnels/rural areas. Last Will Testament detects vehicle offline.</p>
            <p>MQTT Broker Cluster (EMQX/VerneMQ): Each broker handles ~200K connections. 10M vehicles → 50 brokers. Clustered with shared subscriptions and session persistence.</p>
          </section>

          <section>
            <h3>Location Processor: Updating Latest Position in Redis</h3>
            <p>Flink streaming job consumes from Kafka "vehicle-locations": validates (lat/lng range, speed &lt; 300 km/h), de-duplicates, enriches with fleet info from device registry, updates Redis (HSET with 5-min TTL), and publishes to Redis Pub/Sub channel for real-time dashboard updates.</p>
            <p><strong>Movement Status Detection</strong>: speed &gt; 5 km/h → "moving"; speed &lt; 5 km/h for &lt; 5 min → "idle"; speed &lt; 2 km/h for &gt; 5 min → "parked"; no update for &gt; 5 min → "offline" (TTL expiry).</p>
          </section>

          <section>
            <h3>Trail Writer: Persisting Location History</h3>
            <p>Storage choice: <strong>TimescaleDB</strong> for hot (90 days): time-based partitioning, 10-20× compression, SQL queries, PostGIS integration, continuous aggregates. <strong>ClickHouse</strong> for cold analytics (2+ years): daily summaries.</p>
            <p>Batch writing: Flink accumulates updates → batch write to TimescaleDB every 5 seconds. 2M/sec × 5s = 10M rows per batch, sharded across 4 nodes = 2.5M rows per shard. TimescaleDB handles 2.5M bulk insert in &lt; 1 second.</p>
          </section>

          <section>
            <h3>Dashboard: Real-Time Fleet View</h3>
            <p>Fleet manager connects via WebSocket → server subscribes to Redis Pub/Sub for the fleet. Initial load: SCAN Redis for all vehicles in fleet. Ongoing: Redis Pub/Sub pushes updates → server forwards to client. Server-side viewport filtering sends only vehicles in the current map bounds. Client-side clustering at low zoom levels (Supercluster library).</p>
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
          <p>Show location update and subscribe-to-vehicle endpoints.</p>
          <section>
            <h3>Send Location Update (MQTT)</h3>
            <CodeBlock language="text" code={`MQTT Topic: vehicles/{vehicle_id}/location  QoS: 1
Payload (protobuf):
{
  "vehicle_id": "v-uuid",
  "lat": 37.7749, "lng": -122.4194,
  "speed": 45.3, "heading": 180,
  "timestamp": 1710400000,
  "fuel_level": 0.65,
  "engine_status": "on",
  "events": ["harsh_brake"]
}`} />
          </section>
          <section>
            <h3>Get Vehicle Current Location</h3>
            <CodeBlock language="http" code={`GET /api/v1/vehicles/{vehicle_id}/location
Response: 200 OK
{
  "vehicle_id": "v-uuid",
  "lat": 37.7749, "lng": -122.4194,
  "speed": 45.3, "heading": 180,
  "status": "moving",
  "last_updated": "2025-03-14T10:23:45Z",
  "driver": {"name": "John", "phone": "+1..."}
}`} />
          </section>
          <section>
            <h3>Get Vehicle Route History</h3>
            <CodeBlock language="http" code={`GET /api/v1/vehicles/{vehicle_id}/trail?start=2025-03-14T08:00:00Z&end=2025-03-14T18:00:00Z&simplify=true`} />
          </section>
          <section>
            <h3>Fleet Overview</h3>
            <CodeBlock language="http" code={`GET /api/v1/fleets/{fleet_id}/overview
Response: 200 OK
{
  "fleet_id": "f-uuid",
  "total_vehicles": 5000,
  "moving": 3200,
  "idle": 800,
  "parked": 700,
  "offline": 300,
  "alerts_active": 12
}`} />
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
            <h3>Redis: Latest Vehicle State</h3>
            <CodeBlock language="text" code={`vehicle:{vehicle_id}  → Hash { lat, lng, speed, heading, status, fleet_id, driver_id, fuel_level, last_updated }
TTL: 300 (offline detection)
fleet_vehicles:{fleet_id}  → SET of vehicle_ids
fleet_stats:{fleet_id}:moving  → INT (atomic counter)
alerts:{vehicle_id}  → LIST of active alert JSONs`} />
          </section>
          <section>
            <h3>TimescaleDB: Location Trail (90 Days)</h3>
            <CodeBlock language="sql" code={`CREATE TABLE location_points (
    vehicle_id      UUID NOT NULL,
    timestamp       TIMESTAMPTZ NOT NULL,
    lat             DOUBLE PRECISION,
    lng             DOUBLE PRECISION,
    speed           REAL,
    heading         SMALLINT,
    altitude        REAL,
    status          TEXT,
    odometer        REAL,
    fuel_level      REAL,
    events          JSONB
);

SELECT create_hypertable('location_points', 'timestamp',
    chunk_time_interval => INTERVAL '1 day',
    partitioning_column => 'vehicle_id',
    number_partitions => 4);

ALTER TABLE location_points SET (
    timescaledb.compress,
    timescaledb.compress_segmentby = 'vehicle_id',
    timescaledb.compress_orderby = 'timestamp DESC'
);`} />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock language="text" code={`Topic: vehicle-locations  (512 partitions, 48h retention)
  Key: vehicle_id  Value: protobuf { lat, lng, speed, heading, timestamp, events[] }

Topic: vehicle-alerts  (64 partitions)
Topic: vehicle-status-changes  (64 partitions)`} />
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
            headers={["Concern", "Solution"]}
            rows={[
              { concern: "MQTT broker failure", solution: "Cluster with session handoff; QoS 1 ensures no message loss" },
              { concern: "Kafka lag", solution: "Consumer group rebalancing; auto-scale Flink parallelism" },
              { concern: "Redis failure", solution: "Redis Cluster (6+ nodes); AOF persistence" },
              { concern: "TimescaleDB write failure", solution: "Kafka retains data (48h); replay after DB recovery" },
              { concern: "Vehicle goes offline", solution: "TTL-based detection; alert fleet manager; last known position preserved" },
              { concern: "GPS drift/spoofing", solution: "Validate speed vs distance between points; reject impossible" },
            ]}
          />
          <section>
            <h3>Handling Vehicle GPS Blackout (Tunnel)</h3>
            <p>Vehicle buffers timestamps with gaps during signal loss. When GPS recovers, sends batch with gap indicator. Server detects 5+ minute gap, marks status = "GPS_LOST" (not offline: MQTT may still be alive), shows icon with "?". When GPS resumes, interpolates the gap (straight-line or map-matched). Edge case: OBD-II fallback via cell tower triangulation (~200m accuracy).</p>
          </section>
          <section>
            <h3>Out-of-Order GPS Points</h3>
            <p>Redis: use Lua script to only update if incoming timestamp &gt; stored timestamp. TimescaleDB: insert all points regardless of order, ORDER BY timestamp for chronological queries, ON CONFLICT DO NOTHING for idempotency. Flink: use event-time processing with watermarks for speed alerts.</p>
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
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Frame as a write-heavy telemetry pipeline: 2M GPS updates/sec at peak (5 min)</li>
                  <li>Draw ingestion: vehicles → MQTT brokers → Kafka → stream processors (6 min)</li>
                  <li>Hot path: Redis stores latest position per vehicle_id with short TTL (5 min)</li>
                  <li>Read path: dashboard clients subscribe via WebSocket to geohash-sharded channels (5 min)</li>
                  <li>Staff only: historical trail in ClickHouse, map tile overlays, and partition hot spots (4 min)</li>
                </ul>
              </li>
              <li>Frame the problem as a write-heavy telemetry pipeline: 2M location updates/sec must never block the vehicle&apos;s MQTT publish ACK.</li>
              <li>Walk through ingestion: vehicles → MQTT brokers → Kafka (partitioned by vehicle_id) → Flink for stream enrichment and geofence alerts.</li>
              <li>Explain the hot path: Redis stores latest position per vehicle with a Lua script that rejects out-of-order timestamps.</li>
              <li>Cover the read path: dashboard clients subscribe via WebSocket to a fan-out service that reads Redis, not TimescaleDB.</li>
              <li>Describe tiered historical storage — raw points for 24h, TimescaleDB compression for 90 days, ClickHouse aggregates for cold analytics.</li>
              <li>Mention GPS blackout handling: buffer-and-replay on reconnect, interpolate gaps, distinguish GPS_LOST from true offline.</li>
              <li>Common pitfall: writing every GPS point synchronously to PostgreSQL on the ingestion path — the database becomes the bottleneck at 2M writes/sec.</li>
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
          <p>Push vs poll map updates, storage for trip replay, and privacy/retention.</p>
          <section>
            <h3>MQTT vs WebSocket vs gRPC for Vehicle Communication</h3>
            <ContentTable
              headers={["Protocol", "Overhead", "Best For"]}
              rows={[
                { protocol: "MQTT ⭐", overhead: "2-4 bytes per message", best: "IoT devices with constrained bandwidth" },
                { protocol: "WebSocket", overhead: "2-14 bytes per frame", best: "Browser-based dashboards" },
                { protocol: "gRPC", overhead: "HTTP/2 + protobuf", best: "Service-to-service, mobile apps" },
              ]}
            />
            <p>Decision: Vehicles → Server: MQTT. Dashboard → Server: WebSocket. Internal services: gRPC.</p>
          </section>

          <section>
            <h3>Location Storage: Raw Points vs Compressed Trails</h3>
            <p><strong>Raw points</strong>: 17 TB/day.</p>
            <p style={{ marginTop: "1rem" }}><strong>Douglas-Peucker simplification</strong>: 50% reduction (highway: 70%, city: 30%).</p>
            <p style={{ marginTop: "1rem" }}><strong>Delta encoding</strong>: 10-15× compression on top of TimescaleDB.</p>
            <p style={{ marginTop: "1rem" }}><strong>Hybrid ⭐</strong>: Real-time (last 24h): raw points. Recent (1-90 days): TimescaleDB compression (10×). Cold (90+ days): ClickHouse aggregated segments (100×). Total: ~170 TB vs 1.5 PB uncompressed.</p>
          </section>

          <section>
            <h3>Scalability: 10M Vehicles at 5-Second Intervals</h3>
            <p>2M updates/sec: 50 MQTT broker nodes, 18 Kafka brokers (RF=3, 512 partitions), 25 Flink TaskManagers, 20 Redis shards (5 GB memory), 4 TimescaleDB shards, 10 dashboard WebSocket servers.</p>
          </section>
        </div>
      ),
    },
  ],
};
