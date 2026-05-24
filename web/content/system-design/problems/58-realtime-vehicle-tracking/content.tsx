import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Active vehicles", value: "10M" },
  { metric: "Avg location update interval", value: "5 seconds" },
  { metric: "Location updates / sec", value: "2M" },
  { metric: "Location point size", value: "100 bytes" },
  { metric: "Raw data / day", value: "2M Ã— 100B Ã— 86400 = ~17 TB" },
  { metric: "Concurrent dashboard viewers", value: "500K" },
  { metric: "WebSocket connections", value: "500K (dashboard) + 10M (vehicles)" },
  { metric: "Historical queries / sec", value: "10K" },
];

export const content: ProblemContent = {
  slug: "58-realtime-vehicle-tracking",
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
          <li><strong>Fleet dashboard</strong>: Real-time overview of entire fleet — active, idle, offline vehicles</li>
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
        <ContentTable
          headers={["Metric", "Value"]}
          rows={capacityRows}
        />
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
            <h3>Connection Gateway — Handling 10M Persistent Connections</h3>
            <p><strong>MQTT vs HTTP for vehicle GPS</strong>: HTTP has ~4 KB overhead per update Ã— 12 updates/min Ã— 10M vehicles = 480 TB/day wasted bandwidth. <strong>MQTT ⭐</strong>: Persistent connection with ~20 bytes header + 100 bytes payload = 120 bytes per update. For 10M vehicles: 86 GB/day (5500Ã— less!). QoS 1 ensures at-least-once delivery. Built-in reconnection handling for tunnels/rural areas. Last Will Testament detects vehicle offline.</p>
            <p>MQTT Broker Cluster (EMQX/VerneMQ): Each broker handles ~200K connections. 10M vehicles → 50 brokers. Clustered with shared subscriptions and session persistence.</p>
          </section>

          <section>
            <h3>Location Processor — Updating Latest Position in Redis</h3>
            <p>Flink streaming job consumes from Kafka "vehicle-locations": validates (lat/lng range, speed &lt; 300 km/h), de-duplicates, enriches with fleet info from device registry, updates Redis (HSET with 5-min TTL), and publishes to Redis Pub/Sub channel for real-time dashboard updates.</p>
            <p><strong>Movement Status Detection</strong>: speed &gt; 5 km/h → "moving"; speed &lt; 5 km/h for &lt; 5 min → "idle"; speed &lt; 2 km/h for &gt; 5 min → "parked"; no update for &gt; 5 min → "offline" (TTL expiry).</p>
          </section>

          <section>
            <h3>Trail Writer — Persisting Location History</h3>
            <p>Storage choice: <strong>TimescaleDB</strong> for hot (90 days) — time-based partitioning, 10-20Ã— compression, SQL queries, PostGIS integration, continuous aggregates. <strong>ClickHouse</strong> for cold analytics (2+ years) — daily summaries.</p>
            <p>Batch writing: Flink accumulates updates → batch write to TimescaleDB every 5 seconds. 2M/sec Ã— 5s = 10M rows per batch, sharded across 4 nodes = 2.5M rows per shard. TimescaleDB handles 2.5M bulk insert in &lt; 1 second.</p>
          </section>

          <section>
            <h3>Dashboard — Real-Time Fleet View</h3>
            <p>Fleet manager connects via WebSocket → server subscribes to Redis Pub/Sub for the fleet. Initial load: SCAN Redis for all vehicles in fleet. Ongoing: Redis Pub/Sub pushes updates → server forwards to client. Server-side viewport filtering sends only vehicles in the current map bounds. Client-side clustering at low zoom levels (Supercluster library).</p>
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
            <h3>Redis — Latest Vehicle State</h3>
            <CodeBlock language="text" code={`vehicle:{vehicle_id}  → Hash { lat, lng, speed, heading, status, fleet_id, driver_id, fuel_level, last_updated }
TTL: 300 (offline detection)
fleet_vehicles:{fleet_id}  → SET of vehicle_ids
fleet_stats:{fleet_id}:moving  → INT (atomic counter)
alerts:{vehicle_id}  → LIST of active alert JSONs`} />
          </section>
          <section>
            <h3>TimescaleDB — Location Trail (90 Days)</h3>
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
            <p>Vehicle buffers timestamps with gaps during signal loss. When GPS recovers, sends batch with gap indicator. Server detects 5+ minute gap, marks status = "GPS_LOST" (not offline — MQTT may still be alive), shows icon with "?". When GPS resumes, interpolates the gap (straight-line or map-matched). Edge case: OBD-II fallback via cell tower triangulation (~200m accuracy).</p>
          </section>
          <section>
            <h3>Out-of-Order GPS Points</h3>
            <p>Redis: use Lua script to only update if incoming timestamp &gt; stored timestamp. TimescaleDB: insert all points regardless of order, ORDER BY timestamp for chronological queries, ON CONFLICT DO NOTHING for idempotency. Flink: use event-time processing with watermarks for speed alerts.</p>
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
            <p style={{ marginTop: "1rem" }}><strong>Delta encoding</strong>: 10-15Ã— compression on top of TimescaleDB.</p>
            <p style={{ marginTop: "1rem" }}><strong>Hybrid ⭐</strong>: Real-time (last 24h): raw points. Recent (1-90 days): TimescaleDB compression (10Ã—). Cold (90+ days): ClickHouse aggregated segments (100Ã—). Total: ~170 TB vs 1.5 PB uncompressed.</p>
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
