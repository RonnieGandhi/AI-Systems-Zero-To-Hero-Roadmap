import Link from "@/components/link";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Active vehicles", calculation: "Given (assumption documented in value)", value: "10M" },
  { metric: "Avg location update interval", calculation: "Given (typical workload assumption)", value: "5 seconds" },
  { metric: "Location updates / day", calculation: "2M/sec x 86400", value: "~173B events" },
  { metric: "Location updates / sec", calculation: "10M vehicles ÷ 5 sec interval", value: "~2M" },
  { metric: "Location point size", calculation: "Given (assumption documented in value)", value: "100 bytes" },
  { metric: "Raw data / day", calculation: "2M x 100B x 86400", value: "~17 TB" },
  { metric: "Concurrent dashboard viewers", calculation: "Given (peak load assumption)", value: "500K" },
  { metric: "WebSocket connections", calculation: "Given (assumption documented in value)", value: "500K (dashboard) + 10M (vehicles)" },
  { metric: "Historical queries / sec", calculation: "From Historical queries / day ÷ 86400 (+ peak factor in value)", value: "10K" },
];

const kafkaEventDesign = `Topic: vehicle-locations
  Partitions: 512 (scale Flink consumers to 2M updates/sec)
  Partition key: vehicle_id (not fleet_id, which avoids hot partitioning on large fleets)
  Retention: 48h (replay after TimescaleDB outage)
  Replication factor: 3, min.insync.replicas: 2

Producer: MQTT broker bridge (idempotent producer)
  Event: { vehicle_id, lat, lng, speed, heading, timestamp, events[] }

Consumer groups:
  1. location-processor: Flink: validate, dedup, HSET vehicle_loc:{id} in Redis (5-min TTL)
     → PUBLISH fleet:{fleet_id} for dashboard WebSocket fan-out
  2. trail-writer: batch INSERT into TimescaleDB location_points hypertable
  3. alert-engine: geofence breach, speed > 300 km/h, idle > 30 min → vehicle-alerts topic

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
        "Turn-by-turn navigation and map tile rendering (covered in Map Rendering and Navigation)",
        "Full-scale polygon geofencing platform (covered in Geofencing Service)",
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
        "answer": "HTTP costs approximately 4 KB of overhead per request. At 12 updates per minute across 10M vehicles, headers alone consume roughly 690 TB per day. In contrast, persistent MQTT connections transmit only 120 bytes per update (20-byte header plus 100-byte payload), requiring approximately 21 TB per day, which represents 34 times less cellular bandwidth. MQTT QoS 1 guarantees at-least-once delivery, while the Last Will and Testament feature immediately detects offline vehicles when a TCP socket drops. An EMQX cluster scaling 200K connections per broker across 50 brokers easily accommodates all 10M vehicles.",
        "level": "senior"
      },
      {
        "question": "How does the latest-position path stay under 3 seconds?",
        "answer": "The MQTT broker bridges into Kafka, where Flink validates coordinates (latitude/longitude boundaries and speed under 300 km/h), deduplicates readings, writes HSET vehicle_loc:{id} to Redis with a 5-minute TTL, and publishes the update to the fleet:{fleet_id} channel. The dashboard WebSocket server subscribes to Redis Pub/Sub. End-to-end latency includes MQTT (100ms), Kafka (50ms), Flink (500ms), and Pub/Sub (50ms), totaling roughly 700ms and comfortably meeting the 3-second SLO.",
        "level": "senior"
      },
      {
        "question": "How do you write 2M location points/sec to durable storage?",
        "answer": "Rather than writing points synchronously, Flink buffers 5 seconds of updates into 10M-row micro-batches. TimescaleDB hypertables partitioned by time and vehicle_id ingest 2.5M rows per shard across 4 nodes in under 1 second using bulk inserts. Automated compression policies compress 17 TB of daily raw data down to roughly 2 TB on disk after 7 days, and ClickHouse absorbs multi-year aggregated rollups for analytics.",
        "level": "senior"
      },
      {
        "question": "How does movement status detection work?",
        "answer": "Flink tracks a sliding window of recent speeds per vehicle. A speed exceeding 5 km/h marks the status as moving, speed below 5 km/h for under 5 minutes indicates idling, speed below 2 km/h for over 5 minutes indicates parked, and no updates for over 5 minutes indicates offline upon Redis TTL expiration. State transitions publish directly to the fleet dashboard channel so operators can filter map views without scanning database history.",
        "level": "staff"
      },
      {
        "question": "How do you serve historical replay for a 4-hour delivery route?",
        "answer": "The service queries TimescaleDB with SELECT lat, lng, timestamp FROM vehicle_trail WHERE vehicle_id = ? AND timestamp BETWEEN ? AND ? ORDER BY timestamp. For a 4-hour window at 5-second intervals, this yields 2,880 points returned as a compact GeoJSON polyline. The client-side replay interface animates the vehicle along the polyline. If querying cold data older than 90 days from ClickHouse, the system presents a progress indicator for the background query.",
        "level": "senior"
      },
      {
        "question": "What breaks when a single fleet sends 50K updates/sec during rush hour?",
        "answer": "If Kafka were partitioned by fleet_id, all vehicles in a large fleet would hash to a single partition, saturating one Flink subtask while others sit idle. Furthermore, broadcasting all 50K updates to hundreds of connected dashboard operators would exhaust WebSocket egress. The architecture mitigates this by partitioning Kafka strictly by vehicle_id and having dashboard clients subscribe only to geohash channels matching their current map viewport.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: HTTP ingest with PostgreSQL",
        "description": "Vehicles post locations over HTTP while the latest position and route trail reside in PostgreSQL. Dashboards poll every 10 seconds, scaling to thousands of vehicles before connection limits are reached.",
        "components": [
          "HTTP Location API",
          "PostgreSQL vehicle_positions",
          "Polling-based dashboard"
        ],
        "trigger": "DB write QPS exceeds 5K; dashboard feels stale; cellular data costs anger fleet customers"
      },
      {
        "phase": "Phase 2: MQTT, Redis, and TimescaleDB",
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
        "phase": "Phase 3: Multi-tenant fleet platform",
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
        "Kafka: 2M msgs/sec x 100 bytes retention buffer",
        "Redis: 10M vehicle_loc keys x ~200 bytes = 2 GB working set"
      ],
      "multiRegion": "Vehicles connect to the nearest MQTT broker via Geo-DNS routing, and raw location data remains in-region for data sovereignty compliance. Fleet dashboards can operate globally by aggregating updates across regional Redis read replicas, where a 1 to 2 second cross-region replication lag is acceptable for high-level fleet overviews. Historical trail data does not leave its originating jurisdiction."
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
          <p>Clarify coordinate update frequency and subscriber personas across riders, drivers, and operations dispatchers. The system requires GPS telemetry ingestion, real-time map positioning, and comprehensive trip history playback.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: distinguish this problem from <Link prefetch={false} href="/system-design/problems/57-eta-calculation-service" className="content-internal-link">ETA Calculation Service</Link>, as vehicle tracking focuses on live coordinate ingestion and alerting rather than pathfinding algorithms.</p>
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
            <li><strong>High Throughput</strong>: Handle 2M location updates/sec (10M vehicles x 5s interval)</li>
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
            Vehicle tracking is a write-heavy telemetry pipeline: devices publish GPS coordinates every few seconds over MQTT, Kafka absorbs traffic surges, Flink aggregates trail history, and Redis holds the latest position per vehicle for sub-10ms dashboard reads. WebSocket gateways shard client subscriptions by geohash so one map viewport does not trigger global fan-out, closely coordinating with <Link prefetch={false} href="/system-design/problems/54-map-rendering-navigation" className="content-internal-link">Map Rendering & Navigation</Link> and <Link prefetch={false} href="/system-design/problems/55-geofencing-service" className="content-internal-link">Geofencing Service</Link>.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: comparing MQTT with HTTP at 5-second intervals across 10M vehicles demonstrates that persistent connections eliminate massive TCP and TLS handshake overhead.</p>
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
          <section>
            <h3>Streaming Telemetry Architecture</h3>
            <p>
              The write path is optimized for high-volume streaming telemetry: MQTT keeps 10M persistent vehicle connections lean, Kafka buffers bursts, and Flink validates and fans out updates to Redis for live lookups and TimescaleDB for historical trails. Dashboard operators subscribe over WebSocket channels to receive real-time updates without polling.
            </p>
            <p>
              Telemetry flows from vehicle sensors through the gateway into streaming processors, updating live state in Redis before pushing deltas over WebSockets. Compare with streaming patterns in <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Stream Processing Basics</Link>.
            </p>
          </section>
          <section>
            <h3>Connection Gateway: Handling 10M Persistent Connections</h3>
            <p><strong>MQTT vs HTTP for vehicle GPS</strong>: HTTP requires approximately 4 KB overhead per update, which across 12 updates per minute and 10M vehicles totals roughly 690 TB per day of wasted header bandwidth. <strong>MQTT ⭐</strong>: Persistent connections with a 20-byte header and 100-byte payload require only 120 bytes per update, dropping bandwidth to approximately 21 TB per day. QoS 1 ensures at-least-once delivery, with reconnection logic handling tunnel transitions and Last Will and Testament identifying disconnected vehicles.</p>
            <p>MQTT Broker Cluster (EMQX or VerneMQ): Each broker node manages approximately 200K concurrent connections, allowing a 50-node cluster to handle 10M vehicles with shared subscriptions and distributed session persistence.</p>
          </section>

          <section>
            <h3>Location Processor: Updating Latest Position in Redis</h3>
            <p>A Flink streaming job consumes from the Kafka vehicle-locations topic, validates coordinates, deduplicates points, enriches telemetry with fleet metadata, writes to Redis via HSET with a 5-minute TTL, and publishes to Redis Pub/Sub channels for dashboard distribution.</p>
            <p><strong>Movement Status Detection</strong>: Speeds exceeding 5 km/h indicate moving, speeds under 5 km/h for less than 5 minutes indicate idling, speeds under 2 km/h for over 5 minutes indicate parked, and an absence of updates beyond 5 minutes indicates offline status upon Redis key expiration.</p>
          </section>

          <section>
            <h3>Trail Writer: Persisting Location History</h3>
            <p>Storage choice: <strong>TimescaleDB</strong> serves the hot tier (90 days) with time-based partitioning, 10 to 20 times compression, SQL querying, PostGIS integration, and continuous aggregates. <strong>ClickHouse</strong> serves the cold tier (2 or more years) for daily aggregate summaries.</p>
            <p>Batch writing: Flink accumulates location points and executes bulk inserts into TimescaleDB every 5 seconds. Processing 2M points per second across a 5-second window yields 10M rows per batch, which distributes across 4 shards at 2.5M rows per shard, completing in under 1 second.</p>
          </section>

          <section>
            <h3>Dashboard: Real-Time Fleet View</h3>
            <p>Fleet operators connect via WebSockets to backend servers subscribing to Redis Pub/Sub channels for their fleet. Initial page loads scan Redis for all vehicles in the fleet. Viewport filtering ensures servers transmit only vehicles falling within active map coordinates, while client-side libraries handle clustering at lower zoom levels.</p>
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
            <h3>Telemetry and Fleet Management APIs</h3>
            <p>The platform accepts high-throughput binary telemetry over MQTT while exposing REST and WebSocket endpoints for fleet operators to monitor status, review history, and query aggregate statistics.</p>
          </section>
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
              { concern: "GPS drift/spoofing", solution: "Validate speed vs distance between points; reject impossible readings" },
            ]}
          />
          <section>
            <h3>Handling Vehicle GPS Blackout (Tunnel)</h3>
            <p>Vehicle units buffer timestamps and points locally during signal outages. Upon reconnection, the tracker uploads the batch marked with a gap indicator. If gaps exceed 5 minutes, the server sets status to GPS_LOST while keeping the MQTT session active, displaying an advisory icon on the dashboard. Upon resume, the server interpolates the missing segment along known road geometry.</p>
          </section>
          <section>
            <h3>Out-of-Order GPS Points</h3>
            <p>In Redis, a Lua script evaluates timestamps to update stored state only if incoming readings are strictly newer than the cached timestamp. In TimescaleDB, all points insert idempotently, using ORDER BY timestamp during history queries. Flink streaming pipelines apply event-time processing with bounded watermarks to evaluate speed violations accurately.</p>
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
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50 and arch75 depth unless interviewing for a staff-level role.</p>
                <ul className="minute-cut-list">
                  <li>Frame as a write-heavy telemetry pipeline handling 2M GPS updates/sec at peak (5 min)</li>
                  <li>Ingestion flow: vehicles to MQTT brokers, Kafka buffering, and stream processors (6 min)</li>
                  <li>Hot path: Redis stores latest position per vehicle_id with short TTL (5 min)</li>
                  <li>Read path: dashboard clients subscribe via WebSockets to geohash-sharded channels (5 min)</li>
                  <li>Staff topics: historical trails in ClickHouse, map tile overlays, and partition hot spots (4 min)</li>
                </ul>
              </li>
              <li>Frame the problem as a write-heavy telemetry pipeline where 2M location updates/sec must never block the vehicle&apos;s MQTT publish acknowledgement.</li>
              <li>Walk through ingestion: vehicles connect to MQTT brokers, streaming into Kafka partitioned by vehicle_id, followed by Flink enrichment and geofence alerts.</li>
              <li>Explain the hot path: Redis stores latest position per vehicle using an atomic Lua script that discards out-of-order timestamps.</li>
              <li>Cover the read path: dashboard clients subscribe via WebSocket to a fan-out layer reading from Redis Pub/Sub rather than querying TimescaleDB.</li>
              <li>Describe tiered historical storage, keeping raw points for 24 hours, applying TimescaleDB compression for 90 days, and generating ClickHouse aggregates for cold analytics.</li>
              <li>Mention GPS blackout handling: buffer-and-replay on reconnect, interpolating gaps, and distinguishing GPS_LOST from true offline status.</li>
              <li>Common pitfall: writing every GPS point synchronously to PostgreSQL on the ingestion path causes the database to collapse as a bottleneck at 2M writes/sec.</li>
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
            <h3>Protocol and Storage Architecture Trade-Offs</h3>
            <p>
              Balancing network protocols, trajectory compression, and time-series database tiering allows the platform to support millions of connected vehicles economically. Review network transport trade-offs in <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">Network Protocols</Link> and compare with shared fleets in <Link prefetch={false} href="/system-design/problems/59-bike-sharing-system" className="content-internal-link">Bike-Sharing System</Link>.
            </p>
          </section>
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
            <p>Decision: Vehicles to Server uses MQTT, Dashboard to Server uses WebSockets, and internal microservices communicate via gRPC.</p>
          </section>

          <section>
            <h3>Location Storage: Raw Points vs Compressed Trails</h3>
            <p><strong>Raw points</strong>: 17 TB/day.</p>
            <p style={{ marginTop: "1rem" }}><strong>Douglas-Peucker simplification</strong>: 50% reduction (70% on highways, 30% in dense city grids).</p>
            <p style={{ marginTop: "1rem" }}><strong>Delta encoding</strong>: 10 to 15 times compression on top of TimescaleDB.</p>
            <p style={{ marginTop: "1rem" }}><strong>Hybrid ⭐</strong>: Real-time (last 24 hours) keeps raw points, recent data (1 to 90 days) utilizes TimescaleDB 10-times compression, and cold data (90 or more days) uses ClickHouse aggregated segments. Total storage footprint is roughly 170 TB compared to 1.5 PB uncompressed.</p>
          </section>

          <section>
            <h3>Scalability: 10M Vehicles at 5-Second Intervals</h3>
            <p>Sustaining 2M updates/sec requires 50 MQTT broker nodes, 18 Kafka brokers (replication factor 3 with 512 partitions), 25 Flink TaskManagers, 20 Redis shards (5 GB memory working set), 4 TimescaleDB shards, and 10 dashboard WebSocket servers.</p>
          </section>
        </div>
      ),
    },
  ],
};
