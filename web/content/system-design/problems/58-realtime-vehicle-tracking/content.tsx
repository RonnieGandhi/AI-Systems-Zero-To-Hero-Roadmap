import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Active vehicles", calculation: "Given (assumption documented in value)", value: "10M" },
  { metric: "Avg location update interval", calculation: "Given (typical workload assumption)", value: "5 seconds" },
  { metric: "Location updates / sec", calculation: "From Location updates / day ÷ 86400 (+ peak factor in value)", value: "2M" },
  { metric: "Location point size", calculation: "Given (assumption documented in value)", value: "100 bytes" },
  { metric: "Raw data / day", calculation: "2M × 100B × 86400", value: "~17 TB" },
  { metric: "Concurrent dashboard viewers", calculation: "Given (peak load assumption)", value: "500K" },
  { metric: "WebSocket connections", calculation: "Given (assumption documented in value)", value: "500K (dashboard) + 10M (vehicles)" },
  { metric: "Historical queries / sec", calculation: "From Historical queries / day ÷ 86400 (+ peak factor in value)", value: "10K" },
];



const kafkaEventDesign = `Topic: realtime_vehicle_tracking-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "realtime_vehicle_tracking-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: realtime_vehicle_tracking-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Real-time Vehicle Tracking System: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors(["realtime"], []);
export const content: ProblemContent = {
  slug: "58-realtime-vehicle-tracking",
  category: "geo-location",
  difficulty: "medium",
  companies: ["Uber","Lyft","Grab","DoorDash"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["31-system-design-interview-patterns","03-network-protocols-http-grpc-websocket-dns","20-stream-processing-basics","12-caching-patterns-and-invalidation"],
  seniorDepth: {
  "slug": "58-realtime-vehicle-tracking",
  "targetLevel": "senior",
  "preamble": {
    "prompt": "Design Real-time Vehicle Tracking System.",
    "clarifyingQuestions": [
      {
        "question": "What city scale — concurrent trips, drivers, location update rate?",
        "why": "Drives geo-index choice, matching QPS, and streaming ingestion throughput."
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
      "High-frequency location ingestion",
      "Geospatial pub/sub",
      "Trajectory compression",
      "Map matching",
      "Historical replay",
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
      "question": "How would you design High-frequency location ingestion?",
      "answer": "High-frequency location ingestion: When designing high-frequency location ingestion in realtime vehicle tracking, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare high-frequency location ingestion to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design geospatial pub/sub?",
      "answer": "geospatial pub/sub: When designing geospatial pub/sub in realtime vehicle tracking, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare geospatial pub/sub to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design trajectory compression?",
      "answer": "trajectory compression: When designing trajectory compression in realtime vehicle tracking, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare trajectory compression to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design map matching?",
      "answer": "map matching: When designing map matching in realtime vehicle tracking, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare map matching to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "How would you design historical replay?",
      "answer": "historical replay: reset consumer offset to earlier position — reprocess history. Use for new consumer bootstrap, bug fix reprocessing, or audit. Idempotent consumers required. Time-bound replay window to control cost.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "Location update ingestion — write QPS to geo-index exceeds single-cell capacity; matching latency degrades. Fix: partition by H3 cell, batch location pings, scale matching service independently from ingestion.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core realtime vehicle tracking flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design a Real-time Vehicle Tracking System",
  order: 58,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Real-time</strong>: Location updates visible on dashboard within 3 seconds of device report</li>
          <li><strong>High Throughput</strong>: Handle 5M+ location updates/sec across all fleets</li>
          <li><strong>Scalability</strong>: Support 10M+ simultaneously tracked vehicles</li>
          <li><strong>Durability</strong>: No location data point lost (required for compliance, insurance, disputes)</li>
          <li><strong>Low Latency</strong>: Map updates in &lt; 3 seconds; dashboard aggregations in &lt; 500 ms</li>
          <li><strong>Availability</strong>: 99.99%</li>
          <li><strong>Data Retention</strong>: Raw location trails retained for 90 days; aggregated data for 2+ years</li>
          <li><strong>Bandwidth Efficiency</strong>: Minimize cellular data usage for vehicle trackers</li>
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
        <>
          <p><em>Vehicles stream GPS data via MQTT to a broker cluster, which bridges to Kafka. Flink processes the stream, updating Redis (latest position) and TimescaleDB (trail). Dashboards receive real-time updates via WebSocket subscribed to Redis Pub/Sub.</em></p>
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
