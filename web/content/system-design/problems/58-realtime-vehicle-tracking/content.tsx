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
  { metric: "Persistent client connections", calculation: "500K dashboard WebSocket + 10M vehicle MQTT", value: "10.5M total" },
  { metric: "Telemetry payload throughput", calculation: "2M updates/sec x 100B", value: "~200 MB/sec" },
  { metric: "Kafka logical retention", calculation: "2M x 100B x 172800 sec", value: "~34.6 TB for 48h before replication" },
  { metric: "Kafka replicated retention", calculation: "34.6 TB x RF 3", value: "~103.7 TB before broker overhead" },
  { metric: "Redis latest state logical payload", calculation: "10M vehicles x ~200B", value: "~2 GB before Redis overhead" },
  { metric: "Historical queries / sec", calculation: "Given (peak workload assumption)", value: "10K" },
];

const kafkaEventDesign = `Topic: vehicle-locations
  Partitions: 512 (illustrative starting point for 2M updates/sec)
  Partition key: vehicle_id
  Retention: 48h (replay after TimescaleDB or Flink recovery)
  Replication factor: 3, min.insync.replicas: 2

Producer: MQTT broker bridge (idempotent producer)
  Event: { event_id, vehicle_id, lat, lng, speed, heading, timestamp, events[] }

Consumer groups:
  1. location-processor: Flink: validate, dedup, update vehicle:{id} in Redis (5-min TTL)
     Publish to fleet:{fleet_id}:geo:{geohash_prefix} for dashboard WebSocket fan out
  2. trail-writer: batch INSERT into TimescaleDB location_points hypertable
  3. alert-engine: geofence breach, speed > 300 km/h, idle > 30 min -> vehicle-alerts topic

Topic: vehicle-alerts (64 partitions) -> Notification Service (push, webhook)
Topic: vehicle-status-changes (64 partitions) -> fleet management integrations

Ingest path: broker ACK < 100ms after durable acceptance, with the Kafka bridge retrying independently
Hot read path: dashboard reads current position from Redis
Async path: trail history, alerts, and analytics never block GPS ingest
DLQ: vehicle-locations-dlq after 3 retries, with an alert when consumer lag > 60s
Recovery: replay Kafka to rebuild Redis latest state after cache loss`;

const commonApiErrors = buildApiErrors(["realtime"], []);
export const content: ProblemContent = {
  slug: "58-realtime-vehicle-tracking",
  quickCard: {
    kind: "hld",
    archetype: "A write-heavy GPS telemetry pipeline at 2M updates/sec where Kafka absorbs bursts, Redis serves the latest position and trails are written in batches.",
    decisions: [
      { choice: "MQTT instead of HTTP for vehicle reporting", why: "Persistent connections send 120 bytes per update, about 21 TB per day, against roughly 690 TB per day of HTTP header overhead." },
      { choice: "Kafka partitioned by `vehicle_id`, not fleet", why: "A fleet sending 50K updates/sec would hash to one partition and saturate a single Flink subtask while others sit idle." },
      { choice: "Flink micro-batches 5 seconds into bulk TimescaleDB inserts", why: "10M-row batches over 4 shards keep trail writes off the ingest path, and Kafka replays the range after a failure." },
      { choice: "Dashboards subscribe to geohash scoped Redis Pub/Sub channels", why: "Viewport channels avoid global fan out. A reconnecting client refreshes current state over REST." },
    ],
    numbers: [
      { label: "location updates per second", value: "~2M" },
      { label: "active vehicles", value: "10M" },
      { label: "raw trail data per day", value: "~17 TB" },
      { label: "device report to map update", value: "< 3 s" },
    ],
    failures: [
      { what: "Redis Pub/Sub subscriber storm", fix: "Redis CPU hits 100% and sockets drop. Shard Pub/Sub by geohash viewport and throttle map updates to 1/sec per vehicle." },
      { what: "TimescaleDB bulk insert lag", fix: "Flink checkpoints exceed 60s. Scale ingestion, widen the batch window to 10s for now and drain Kafka lag after recovery." },
      { what: "A vehicle drives through a tunnel and loses GPS", fix: "The tracker buffers points and uploads them with a gap flag. Past 5 minutes the server sets `GPS_LOST` while MQTT stays up." },
    ],
    followUps: [
      "How do you tell a vehicle that is offline from one that is connected but has lost GPS?",
      "How do you serve a 4-hour route replay, and what changes for trails older than 90 days?",
      "Raw storage is 17 TB per day. How do you cut that cost without losing compliance trails?",
    ],
  },
  category: "geo-location",
  difficulty: "medium",
  companies: ["Uber", "Lyft", "Grab", "DoorDash"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["31-system-design-interview-patterns", "03-network-protocols-http-grpc-websocket-dns", "20-stream-processing-basics", "12-caching-patterns-and-invalidation"],
  seniorDepth: {
    "slug": "58-realtime-vehicle-tracking",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Start with MQTT vs HTTP bandwidth math for 10M vehicles at 5 second intervals. Redis for latest position, basic dashboard WebSocket.",
      "arch50": "Add Flink validation pipeline, TimescaleDB batch trail writes, and Redis Pub/Sub for 500K dashboard viewers.",
      "arch75": "Staff: 17 TB/day storage tiering, trajectory compression, geofence integration, and 10M persistent MQTT connections."
    },
    "preamble": {
      "prompt": "Design a real time vehicle tracking system for fleet operators and delivery companies. Ingest GPS from millions of vehicles, show live positions on a dashboard, store route history for replay, and push ETA updates to end customers.",
      "clarifyingQuestions": [
        {
          "question": "How often do vehicles report location and over what protocol?",
          "why": "At 10M vehicles, 5 second updates over MQTT require roughly 21 TB/day, while the assumed HTTP request overhead alone is roughly 690 TB/day."
        },
        {
          "question": "How fresh must dashboard updates be?",
          "why": "3-second freshness requires Redis latest position writes and Pub/Sub, not polling PostgreSQL."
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
        "Turn by turn navigation and map tile rendering (covered in Map Rendering and Navigation)",
        "Full scale polygon geofencing platform (covered in Geofencing Service)",
        "Vehicle maintenance scheduling"
      ],
      "assumptions": [
        "10M active vehicles, 2M location updates/sec, 5 second reporting interval",
        "Dashboard updates visible within 3 seconds, with 17 TB of raw data per day",
        "90 day raw trail retention, with 99.99% availability"
      ]
    },
    "probes": [
      {
        "question": "Why MQTT instead of HTTP for vehicle GPS reporting?",
        "answer": "HTTP costs approximately 4 KB of overhead per request. At 12 updates per minute across 10M vehicles, headers alone consume roughly 690 TB per day. In contrast, persistent MQTT connections transmit only 120 bytes per update, using a 20-byte protocol header and a 100-byte payload, which requires approximately 21 TB per day. That is roughly 34 times less cellular bandwidth. MQTT QoS 1 provides at least once delivery. The Last Will and Testament feature lets the broker publish an offline event after it detects an unexpected disconnect. An EMQX cluster sized at roughly 200K connections per broker would require about 50 brokers for 10M vehicles, subject to connection and message rate benchmarking.",
        "level": "senior"
      },
      {
        "question": "How does the latest position path stay under 3 seconds?",
        "answer": "The MQTT broker bridges into Kafka, where Flink validates coordinates within latitude and longitude bounds, checks speed below 300 km/h, deduplicates readings by event_id, updates vehicle:{id} in Redis with a 5-minute TTL, and publishes the update to a geohash scoped fleet channel. The dashboard WebSocket server subscribes to the relevant Redis Pub/Sub channels. An illustrative latency budget is MQTT at 100ms, Kafka at 50ms, Flink at 500ms, Pub/Sub at 50ms, plus network and WebSocket delivery. The measured end to end target remains below 3 seconds.",
        "level": "senior"
      },
      {
        "question": "How do you write 2M location points/sec to durable storage?",
        "answer": "Rather than writing points synchronously, Flink buffers 5 seconds of updates into 10M-row micro batches. TimescaleDB hypertables partitioned by time and vehicle_id ingest 2.5M rows per shard across 4 nodes with an under 1 second completion target using bulk inserts, a target that teams should validate with load testing. Automated compression policies compress 17 TB of daily raw data down to roughly 2 TB on disk after 7 days, and ClickHouse absorbs multi year aggregated rollups for analytics. Kafka provides the replay buffer when downstream storage falls behind.",
        "level": "senior"
      },
      {
        "question": "How does movement status detection work?",
        "answer": "Flink tracks a sliding window of recent speeds per vehicle. A speed exceeding 5 km/h marks the status as moving. Speed below 5 km/h for less than 5 minutes indicates idling. Speed below 2 km/h for more than 5 minutes indicates parked, while the remaining 2 to 5 km/h range is treated as idling unless a domain specific rule says otherwise. No updates for more than 5 minutes indicates offline when the Redis TTL expires. State transitions publish directly to the fleet dashboard channel so operators can filter map views without scanning database history.",
        "level": "staff"
      },
      {
        "question": "How do you serve historical replay for a 4-hour delivery route?",
        "answer": "The service queries TimescaleDB with SELECT lat, lng, timestamp FROM location_points WHERE vehicle_id = ? AND timestamp BETWEEN ? AND ? ORDER BY timestamp. For a 4-hour window at 5 second intervals, this yields 2,880 points returned as a compact GeoJSON polyline. The client side replay interface animates the vehicle along the polyline. If querying cold data older than 90 days from ClickHouse, the system presents a progress indicator for the background query.",
        "level": "senior"
      },
      {
        "question": "What breaks when a single fleet sends 50K updates/sec during rush hour?",
        "answer": "If Kafka were partitioned by fleet_id, all vehicles in a large fleet would hash to a single partition, saturating one Flink subtask while others sit idle. Furthermore, broadcasting all 50K updates to hundreds of connected dashboard operators would exhaust WebSocket egress. The architecture mitigates this by partitioning Kafka by vehicle_id and having dashboard clients subscribe only to geohash channels matching their current map viewport.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: HTTP ingest with PostgreSQL",
        "description": "Vehicles post locations over HTTP while the latest position and route trail reside in PostgreSQL. Dashboards poll every 10 seconds. The design scales to thousands of vehicles before connection limits become the primary constraint.",
        "components": [
          "HTTP Location API",
          "PostgreSQL vehicle_positions",
          "Polling based dashboard"
        ],
        "trigger": "DB write QPS exceeds 5K, dashboard freshness degrades, or cellular data cost becomes material"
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
        "trigger": "10M vehicles, 2M updates/sec, and a 3-second freshness SLO"
      },
      {
        "phase": "Phase 3: Multi tenant fleet platform",
        "description": "Per tenant isolation, geofence alert integration, customer facing delivery tracking links, ClickHouse cold analytics, trajectory compression for storage cost.",
        "components": [
          "Multi tenant fleet namespaces",
          "Geofence alert consumer",
          "Public tracking URL service",
          "ClickHouse 2 year aggregates"
        ],
        "trigger": "17 TB/day storage cost, a 2 year retention requirement, and a customer facing delivery ETA feature"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Position freshness on dashboard",
          "target": "< 3 s from device report to map update",
          "rationale": "Fleet managers and delivery customers expect near real time tracking"
        },
        {
          "metric": "Ingest availability",
          "target": "99.99%",
          "rationale": "Lost GPS points create gaps in compliance trails and insurance disputes"
        },
        {
          "metric": "Trail durability",
          "target": "Zero data loss on committed points",
          "rationale": "Kafka and TimescaleDB replication, with replay from Kafka if Flink fails"
        },
        {
          "metric": "Dashboard load p99",
          "target": "< 500 ms for fleet overview aggregations",
          "rationale": "500K concurrent viewers polling fleet stats"
        }
      ],
      "incidents": [
        {
          "scenario": "MQTT broker cluster split brain",
          "detection": "Duplicate vehicle connections and position jumps on the map",
          "mitigation": "Quorum based cluster heal, deduplication by event_id and stale timestamp rejection in Flink, and an operations alert"
        },
        {
          "scenario": "TimescaleDB bulk insert lag",
          "detection": "Flink checkpoint duration > 60s and stale trail query results",
          "mitigation": "Scale ingestion capacity, increase the batch window to 10s temporarily, and drain Kafka lag after recovery"
        },
        {
          "scenario": "Redis Pub/Sub subscriber storm",
          "detection": "Redis CPU reaches 100% and dashboard WebSocket connections disconnect",
          "mitigation": "Shard Pub/Sub by geohash viewport and throttle map updates to 1/sec per vehicle"
        }
      ],
      "costDrivers": [
        "MQTT broker cluster: 50 nodes for 10M persistent connections",
        "TimescaleDB storage: 17 TB/day raw, ~2 TB/day compressed after policy",
        "Kafka: 2M msgs/sec x 100 bytes = ~17.3 TB/day raw payload, or ~34.6 TB for 48h before replication and broker overhead",
        "Redis: 10M vehicle keys x ~200 bytes = ~2 GB logical payload before Redis object overhead, with extra provisioned memory for replicas and headroom"
      ],
      "multiRegion": "Vehicles connect to the nearest MQTT broker via Geo DNS routing, and raw location data remains in region for data sovereignty compliance. Fleet dashboards can operate globally by aggregating updates across regional Redis read replicas, where a 1 to 2 second cross region replication lag is acceptable for high level fleet overviews. Historical trail data does not leave its originating jurisdiction."
    }
  },
  title: "Design a Real-Time Vehicle Tracking System",
  order: 58,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Clarify coordinate update frequency and subscriber personas across riders, drivers, and operations dispatchers. The system requires GPS telemetry ingestion, real time map positioning, comprehensive trip history playback, and integration with an ETA service for customer facing delivery estimates.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: distinguish this problem from <Link prefetch={false} href="/system-design/problems/57-eta-calculation-service" className="content-internal-link">ETA Calculation Service</Link>, because vehicle tracking focuses on live coordinate ingestion, current state, and alerting rather than the ETA algorithm itself.</p>
          </div>
          <ul>
            <li><strong>Live tracking</strong>: Display real time location of vehicles on a map (fleet management, delivery tracking)</li>
            <li><strong>Location ingestion</strong>: Ingest GPS coordinates from thousands/millions of vehicles at configurable intervals</li>
            <li><strong>Trip tracking</strong>: Track active trips with start, waypoints, and end, and record the full route trail</li>
            <li><strong>Geofence alerts</strong>: Trigger alerts when vehicles enter/exit defined zones</li>
            <li><strong>Historical playback</strong>: Replay a vehicle's route over any past time period</li>
            <li><strong>Speed/idle alerts</strong>: Detect speeding, excessive idling, harsh braking events</li>
            <li><strong>Fleet dashboard</strong>: Real time overview of entire fleet: active, idle, offline vehicles</li>
            <li><strong>ETA for deliveries</strong>: Show customer the live position and ETA of their delivery</li>
            <li><strong>Multi tenant</strong>: Support multiple fleet operators on the same platform</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Position updates every few seconds should become visible on the map within the 3-second SLO while supporting millions of concurrent active trips.</p>
          <ul>
            <li><strong>Real time</strong>: Location updates visible on dashboard within 3 seconds of device report</li>
            <li><strong>High Throughput</strong>: Handle 2M location updates/sec (10M vehicles x 5s interval)</li>
            <li><strong>Scalability</strong>: Support 10M+ simultaneously tracked vehicles</li>
            <li><strong>Durability</strong>: No location point accepted by the ingest path is lost after durable acceptance (required for compliance, insurance, disputes)</li>
            <li><strong>Low Latency</strong>: Map updates in &lt; 3 seconds, with dashboard aggregations in &lt; 500 ms</li>
            <li><strong>Availability</strong>: 99.99%</li>
            <li><strong>Data Retention</strong>: Raw location trails retained for 90 days, with aggregated data retained for 2+ years</li>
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
          <p>GPS points per second and subscriber fan out drive Kafka and WebSocket sizing.</p>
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
            Vehicle tracking is a write heavy telemetry pipeline. Devices publish GPS coordinates every few seconds over MQTT, Kafka absorbs traffic surges, Flink validates and processes the stream, Redis holds the latest position for low latency reads, and TimescaleDB stores the historical trail. WebSocket gateways shard client subscriptions by geohash so one map viewport does not trigger global fan out. Geofence events are consumed as a stream, while customer facing ETA computation is delegated to <Link prefetch={false} href="/system-design/problems/57-eta-calculation-service" className="content-internal-link">ETA Calculation Service</Link>. Map presentation and polygon geofencing integrate with <Link prefetch={false} href="/system-design/problems/54-map-rendering-navigation" className="content-internal-link">Map Rendering & Navigation</Link> and <Link prefetch={false} href="/system-design/problems/55-geofencing-service" className="content-internal-link">Geofencing Service</Link>.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: comparing MQTT with HTTP at 5 second intervals across 10M vehicles demonstrates that persistent connections eliminate massive TCP and TLS handshake overhead.</p>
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
              The write path is optimized for high volume streaming telemetry. MQTT keeps 10M persistent vehicle connections lean, Kafka buffers bursts, and Flink validates and fans out updates to Redis for live lookups and TimescaleDB for historical trails. Dashboard operators subscribe over WebSocket channels to receive real time updates without polling.
            </p>
            <p>
              Telemetry flows from vehicle sensors through the gateway into streaming processors. The processors update live state in Redis and push deltas over WebSockets. Compare with streaming patterns in <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Stream Processing Basics</Link>.
            </p>
          </section>
          <section>
            <h3>Connection Gateway: Handling 10M Persistent Connections</h3>
            <p><strong>MQTT vs HTTP for vehicle GPS</strong>: HTTP requires approximately 4 KB of overhead per update. Across 12 updates per minute and 10M vehicles, the assumed headers alone total roughly 690 TB per day. <strong>MQTT ⭐</strong>: Persistent connections with a 20-byte header and 100-byte payload require only 120 bytes per update, reducing the transport payload estimate to approximately 21 TB per day. QoS 1 provides at least once delivery. Reconnection logic handles tunnel transitions, while Last Will and Testament publishes an offline event after the broker detects an unexpected disconnect.</p>
            <p>MQTT Broker Cluster (EMQX or VerneMQ): Using approximately 200K concurrent connections per broker as a starting capacity assumption gives about 50 broker nodes for 10M vehicles. Benchmark connection churn, message rate, memory usage, and failover behavior before fixing the production node count.</p>
          </section>

          <section>
            <h3>Location Processor: Updating Latest Position in Redis</h3>
            <p>A Flink streaming job consumes from the Kafka vehicle-locations topic, validates coordinates, deduplicates points by event_id, enriches telemetry with fleet metadata, writes to Redis via HSET under vehicle:{"{vehicle_id}"}, refreshes a separate vehicle_connectivity:{"{vehicle_id}"} key from broker session state, and publishes to geohash scoped Redis Pub/Sub channels for dashboard distribution. The latest position key can expire after 5 minutes as a stale telemetry guard, while connectivity state distinguishes GPS_LOST from a disconnected vehicle. Because Redis Pub/Sub is ephemeral, clients can refresh current state through the REST endpoint after reconnecting.</p>
            <p><strong>Movement Status Detection</strong>: Speeds above 5 km/h indicate moving. Speeds below 2 km/h for more than 5 minutes indicate parked. Speeds from 2 through 5 km/h are treated as idling unless a domain rule says otherwise. A separate connectivity key derived from MQTT session heartbeats distinguishes GPS_LOST from offline status when the vehicle remains connected but stops sending GPS points.</p>
          </section>

          <section>
            <h3>Trail Writer: Persisting Location History</h3>
            <p>Storage choice: <strong>TimescaleDB</strong> serves the recent 90 day trail tier with time based partitioning, 10 to 20 times compression, SQL querying, PostGIS integration, and continuous aggregates. <strong>ClickHouse</strong> serves the cold tier for 2 or more years of aggregate analytics.</p>
            <p>Batch writing: Flink accumulates location points and executes bulk inserts into TimescaleDB every 5 seconds. Processing 2M points per second across a 5 second window yields 10M rows per batch, which distributes across 4 shards at 2.5M rows per shard, with an under 1 second completion target that must be validated by load testing.</p>
          </section>

          <section>
            <h3>Dashboard: Real Time Fleet View</h3>
            <p>Fleet operators connect via WebSockets to backend servers that subscribe to geohash scoped Redis Pub/Sub channels. Initial page loads use the fleet vehicle index in Redis to fetch current positions. Viewport filtering ensures servers transmit only vehicles falling within active map coordinates, while client side libraries handle clustering at lower zoom levels. When a dashboard reconnects after a missed Pub/Sub event, it refreshes current state through the REST API.</p>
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
            <p>The platform accepts high throughput binary telemetry over MQTT while exposing REST and WebSocket endpoints for fleet operators to monitor status, review history, query aggregate statistics, and serve customer delivery tracking views.</p>
          </section>
          <section>
            <h3>Domain Types</h3>
            <CodeBlock language="typescript" code={`interface VehicleLocationUpdate {
  eventId: string;
  vehicleId: string;
  lat: number;
  lng: number;
  speed: number;
  heading: number;
  timestamp: number;
  fuelLevel?: number;
  engineStatus?: "on" | "off";
  events?: string[];
}

interface DriverSummary {
  name: string;
  phone: string;
}

interface VehicleLocationResponse {
  vehicleId: string;
  lat: number;
  lng: number;
  speed: number;
  heading: number;
  status: "moving" | "idle" | "parked" | "offline" | "GPS_LOST";
  lastUpdated: string;
  driver?: DriverSummary;
}

interface DeliveryTrackingResponse {
  deliveryId: string;
  vehicleId: string;
  lat: number;
  lng: number;
  eta?: string;
  lastUpdated: string;
}

interface FleetOverviewResponse {
  fleetId: string;
  totalVehicles: number;
  moving: number;
  idle: number;
  parked: number;
  offline: number;
  alertsActive: number;
}`} />
          </section>
          <section>
            <h3>Send Location Update (MQTT)</h3>
            <CodeBlock language="text" code={`MQTT Topic: vehicles/{vehicle_id}/location  QoS: 1
Payload schema: VehicleLocationUpdate (protobuf on the wire)
{
  "event_id": "evt-uuid",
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
            <h3>Get Customer Delivery Tracking</h3>
            <CodeBlock language="http" code={`GET /api/v1/deliveries/{delivery_id}/tracking
Response: 200 OK
{
  "delivery_id": "d-uuid",
  "vehicle_id": "v-uuid",
  "lat": 37.7749,
  "lng": -122.4194,
  "eta": "2026-09-23T18:45:00Z",
  "last_updated": "2026-09-23T18:32:10Z"
}`} />
            <p>The tracking service combines the latest vehicle position with the ETA returned by <Link prefetch={false} href="/system-design/problems/57-eta-calculation-service" className="content-internal-link">ETA Calculation Service</Link>. A customer facing stream or WebSocket can push ETA changes without requiring the customer application to poll continuously.</p>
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
            <CodeBlock language="text" code={`vehicle:{vehicle_id}  -> Hash { lat, lng, speed, heading, status, fleet_id, driver_id, fuel_level, last_updated, event_id }
TTL: 300 (stale telemetry guard)
vehicle_connectivity:{vehicle_id}  -> { state, last_heartbeat, session_epoch }
TTL: 300 (offline detection)
fleet_vehicles:{fleet_id}  -> SET of vehicle_ids
fleet_stats:{fleet_id}:moving  -> INT (Flink-maintained aggregate counter)
alerts:{vehicle_id}  -> LIST of active alert JSONs
dashboard_channel -> fleet:{fleet_id}:geo:{geohash_prefix}`} />
          </section>
          <section>
            <h3>TimescaleDB: Location Trail (90 Days)</h3>
            <CodeBlock language="sql" code={`CREATE TABLE location_points (
    event_id        UUID NOT NULL,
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
    events          JSONB,
    PRIMARY KEY (event_id, timestamp, vehicle_id)
);

CREATE INDEX idx_location_points_vehicle_time
    ON location_points (vehicle_id, timestamp DESC);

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
              { concern: "MQTT broker failure", solution: "Cluster with session handoff and durable sessions. QoS 1 provides at least once delivery, and the bridge retries Kafka publication when necessary" },
              { concern: "Kafka lag", solution: "Consumer group rebalancing and automatic Flink parallelism scaling" },
              { concern: "Redis failure", solution: "Redis Cluster with replicas and AOF for fast recovery, followed by rebuilding latest state from the Kafka vehicle-locations topic if cache state is lost" },
              { concern: "TimescaleDB write failure", solution: "Kafka retains data for 48h, then replays the affected range after database recovery" },
              { concern: "Vehicle goes offline", solution: "Use MQTT session state or heartbeat TTL for connectivity detection, preserve the last known position, and distinguish offline from GPS_LOST when the MQTT session remains active" },
              { concern: "GPS drift/spoofing", solution: "Validate speed against distance between points, timestamp monotonicity, and plausible movement. Flag or reject impossible readings" },
            ]}
          />
          <section>
            <h3>Handling Vehicle GPS Blackout (Tunnel)</h3>
            <p>Vehicle units buffer timestamps and points locally during signal outages. Upon reconnection, the tracker uploads the batch marked with a gap indicator. If gaps exceed 5 minutes, the server sets status to GPS_LOST while keeping the MQTT session active, displaying an advisory icon on the dashboard. Upon resume, the server can optionally interpolate the missing segment using known road geometry or a map matching service.</p>
          </section>
          <section>
            <h3>Out of Order GPS Points</h3>
            <p>In Redis, a Lua script evaluates timestamps to update stored state only if incoming readings are strictly newer than the cached timestamp. In TimescaleDB, the event_id plus timestamp and vehicle_id key rejects repeated inserts of the same telemetry event, while ORDER BY timestamp keeps history queries ordered. Flink streaming pipelines apply event time processing with bounded watermarks to evaluate speed violations accurately.</p>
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
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50 and arch75 depth unless interviewing for a staff level role.</p>
                <ul className="minute-cut-list">
                  <li>Frame as a write heavy telemetry pipeline handling 2M GPS updates/sec at peak (5 min)</li>
                  <li>Ingestion flow: vehicles to MQTT brokers, Kafka buffering, and stream processors (6 min)</li>
                  <li>Hot path: Redis stores latest position per vehicle_id with short TTL (5 min)</li>
                  <li>Read path: dashboard clients subscribe via WebSockets to geohash sharded channels (5 min)</li>
                  <li>Staff topics: historical trails in ClickHouse, map tile overlays, and partition hot spots (4 min)</li>
                </ul>
              </li>
              <li>Frame the problem as a write heavy telemetry pipeline where 2M location updates/sec must not wait for TimescaleDB or alert processing before the vehicle receives its MQTT publish acknowledgement.</li>
              <li>Walk through ingestion: vehicles connect to MQTT brokers, streaming into Kafka partitioned by vehicle_id, followed by Flink enrichment and geofence alerts.</li>
              <li>Explain the hot path: Redis stores the latest position per vehicle using an atomic Lua script that discards out of order timestamps, while connectivity state distinguishes GPS_LOST from a disconnected vehicle.</li>
              <li>Cover the read path: dashboard clients subscribe via WebSocket to a fan out layer reading from Redis Pub/Sub rather than querying TimescaleDB.</li>
              <li>Describe tiered historical storage, keeping the latest 24 hours in the freshest raw form, applying TimescaleDB compression through 90 days, and generating ClickHouse aggregates for cold analytics.</li>
              <li>Mention GPS blackout handling: buffer and replay on reconnect, interpolating gaps, and distinguishing GPS_LOST from true offline status.</li>
              <li>Common pitfall: writing every GPS point synchronously to TimescaleDB on the ingestion path creates a storage bottleneck at 2M writes/sec and removes the buffering benefit of Kafka.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Protocol and Storage Architecture Trade Offs</h3>
            <p>
              The platform balances network protocols, trajectory compression, and time series database tiering so it can support millions of connected vehicles economically. Review network transport trade offs in <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">Network Protocols</Link> and compare with shared fleets in <Link prefetch={false} href="/system-design/problems/59-bike-sharing-system" className="content-internal-link">Bike-Sharing System</Link>.
            </p>
          </section>
          <section>
            <h3>MQTT vs WebSocket vs gRPC for Vehicle Communication</h3>
            <ContentTable
              headers={["Protocol", "Overhead", "Best For"]}
              rows={[
                { protocol: "MQTT ⭐", overhead: "2-4 bytes per message", best: "IoT devices with constrained bandwidth" },
                { protocol: "WebSocket", overhead: "2-14 bytes per frame", best: "Browser based dashboards" },
                { protocol: "gRPC", overhead: "HTTP/2 + protobuf", best: "Service to service, mobile apps" },
              ]}
            />
            <p>Decision: Vehicles to Server uses MQTT, Dashboard to Server uses WebSockets, and internal microservices communicate via gRPC.</p>
          </section>

          <section>
            <h3>Location Storage: Raw Points vs Compressed Trails</h3>
            <p>Start from the 17 TB/day raw point estimate. Douglas-Peucker simplification can reduce point count by 50%, with an illustrative 70% reduction on highways and 30% in dense city grids. Delta encoding can provide another 10 to 15 times compression on top of the time series storage format. The <strong>Hybrid ⭐</strong> approach keeps the last 24 hours in the freshest raw form, uses TimescaleDB with 10 times compression from 1 to 90 days, and stores 90 or more days as ClickHouse aggregated segments. Under these assumptions, the total storage footprint is roughly 170 TB compared with 1.5 PB uncompressed.</p>
          </section>

          <section>
            <h3>Scalability: 10M Vehicles at 5-Second Intervals</h3>
            <p>A starting capacity plan for 2M updates/sec uses 50 MQTT broker nodes, 18 Kafka brokers with replication factor 3 and 512 partitions, 25 Flink TaskManagers, 20 Redis shards with 5 GB memory allocated per shard, 4 TimescaleDB shards, and 10 dashboard WebSocket servers. The 5 GB per Redis shard allocation provides substantial headroom above the roughly 2 GB logical payload estimate. Treat these as initial sizing assumptions and validate them with load tests.</p>
          </section>
        </div>
      ),
    },
  ],
};
