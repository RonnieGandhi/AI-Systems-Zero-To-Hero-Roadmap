import Link from "@/components/link";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Active vehicles", calculation: "Given (assumption documented in value)", value: "10M" },
  { metric: "Avg location update interval", calculation: "Given (typical workload assumption)", value: "5 seconds" },
  { metric: "Location updates / sec", calculation: "10M vehicles ÷ 5 sec interval", value: "~2M" },
  { metric: "Location updates / day", calculation: "2M/sec x 86400", value: "~173B events" },
  { metric: "Location point size", calculation: "Given (assumption documented in value)", value: "100 bytes" },
  { metric: "Raw data / day", calculation: "2M x 100B x 86400", value: "~17 TB" },
  { metric: "HTTP header overhead / day", calculation: "10M vehicles x 17,280 updates x an assumed 4 KB of request headers (auth token, cookies, user agent)", value: "~690 TB" },
  { metric: "MQTT transport / day", calculation: "10M vehicles x 17,280 updates x 120 bytes (20-byte allowance for a short topic and packet id + 100-byte payload)", value: "~21 TB" },
  { metric: "Concurrent dashboard viewers", calculation: "Given (peak load assumption)", value: "500K" },
  { metric: "Persistent client connections", calculation: "500K dashboard WebSocket + 10M vehicle MQTT", value: "10.5M total" },
  { metric: "Telemetry payload throughput", calculation: "2M updates/sec x 100B", value: "~200 MB/sec" },
  { metric: "Kafka logical retention", calculation: "2M x 100B x 172800 sec", value: "~34.6 TB for 48h before replication" },
  { metric: "Kafka replicated retention", calculation: "34.6 TB x RF 3", value: "~103.7 TB before broker overhead" },
  { metric: "Redis latest state logical payload", calculation: "10M vehicles x ~200B", value: "~2 GB before Redis overhead" },
  { metric: "Redis writes per shard", calculation: "2M updates/sec ÷ 20 shards", value: "~100K/sec per shard" },
  { metric: "TimescaleDB rows per shard", calculation: "10M rows per 5 sec batch ÷ 4 shards", value: "2.5M per batch, ~500K/sec sustained" },
  { metric: "Dashboard connections per WebSocket server", calculation: "500K viewers ÷ 10 servers", value: "~50K" },
  { metric: "Historical queries / sec", calculation: "Given (peak workload assumption)", value: "10K" },
];

const kafkaEventDesign = `topics:
  vehicle-locations:
    partitions: 512 # illustrative starting point for 2M updates/sec, ~3,900 per partition on average
    partition_key: vehicle_id
    retention: 48h # replay after TimescaleDB or Flink recovery
    replication_factor: 3
    min_insync_replicas: 2
  vehicle-alerts:
    partitions: 64
    consumer: Notification Service (push, webhook)
  vehicle-status-changes:
    partitions: 64
    consumer: fleet management integrations

producer: MQTT broker bridge (idempotent producer)
event: { event_id, vehicle_id, lat, lng, speed, heading, timestamp, events[] }

consumer_groups:
  location-processor: "Flink: validate coordinates and speed < 300 km/h, dedup by event_id, update vehicle:{id} in Redis through the Lua timestamp guard (5-min TTL), compute movement status, publish to fleet:{fleet_id}:geo:{geohash_prefix} for dashboard WebSocket fan out, and emit status transitions to vehicle-status-changes"
  trail-writer: "Flink: 5s micro-batches, bulk INSERT into TimescaleDB location_points hypertable"
  alert-engine: "Flink: geofence breach, speed above the fleet limit, idle > 30 min -> vehicle-alerts topic"

execution_paths:
  ingest: "broker ACK < 100ms after durable acceptance, with the Kafka bridge retrying independently"
  hot_read: "dashboard reads current position from Redis"
  async: "trail history, alerts, and analytics never block GPS ingest"
  dlq: "vehicle-locations-dlq after 3 retries, with an alert when consumer lag > 60s"
  recovery: "rewind location-processor to 5 minutes back (the key TTL) and replay Kafka to rebuild Redis latest state after cache loss"`;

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
  relatedConcepts: ["31-system-design-interview-patterns", "03-network-protocols-http-grpc-websocket-dns", "20-stream-processing-basics", "12-caching-patterns-and-invalidation", "18-kafka-architecture-and-guarantees", "13-redis-patterns-for-interview-systems", "33-time-series-and-metrics-storage", "39-real-time-delivery-websocket-sse-and-polling", "41-geospatial-indexing-geohash-quadtree-and-s2"],
  seniorDepth: {
    slug: "58-realtime-vehicle-tracking",
    targetLevel: "senior",
    sheetGuidance: {
      arch25:
        "Open with the MQTT vs HTTP bandwidth math for 10M vehicles reporting every 5 seconds (about 21 TB vs 690 TB per day), then draw the hot path: MQTT broker, Kafka buffer, Flink, Redis latest position with a 5 minute TTL, and WebSocket dashboards that subscribe by geohash viewport.",
      arch50:
        "Add the durability split and the correctness details: Flink micro-batches of 10M rows into 4 TimescaleDB shards with Kafka as the replay buffer, the Lua timestamp guard for out of order points, and the separate connectivity key that tells GPS_LOST from offline.",
      arch75:
        "Staff level: defend the 17 TB per day storage plan (24 hours raw, 10 times compression to 90 days, ClickHouse rollups beyond), the Pub/Sub fan out limits at 2M updates per second, the single fleet hot partition, and what breaks first at 10x.",
    },
    preamble: {
      prompt:
        "Design a real time vehicle tracking system for fleet operators and delivery companies. Ingest GPS from millions of vehicles, show live positions on a dashboard, store route history for replay, and push ETA updates to end customers.",
      clarifyingQuestions: [
        {
          question: "How often do vehicles report location, and over what protocol?",
          why: "At 10M vehicles reporting every 5 seconds the system takes 2M updates per second. Over HTTP the request headers alone cost roughly 690 TB per day, against about 21 TB per day over persistent MQTT connections, so this answer decides the entire ingest tier.",
        },
        {
          question: "How fresh must the map be, and how many people watch it at once?",
          why: "A 3 second target from device report to map update rules out polling PostgreSQL and forces a push path from Redis Pub/Sub to WebSocket gateways. The 500K concurrent viewers then set how the channels must be partitioned.",
        },
        {
          question: "How long must raw trails be kept, and at what resolution afterwards?",
          why: "Raw points are about 17 TB per day, so 90 days is roughly 1.5 PB uncompressed. The answer decides the TimescaleDB compression tier, the ClickHouse rollups for the 2 year tier, and whether compliance allows simplified trails.",
        },
        {
          question: "Do we compute speed, idle and geofence alerts and ETAs ourselves?",
          why: "Alert rules add a stateful Flink job per vehicle and a dependency on the geofencing service, while ETA stays with the ETA Calculation Service. The answer sets how much stream processing sits beyond simple position storage.",
        },
      ],
      inScope: [
        "MQTT ingestion for 10M persistent vehicle connections at 2M updates per second",
        "Latest position in Redis with geohash scoped Pub/Sub to dashboards",
        "Durable trail storage in TimescaleDB with Kafka replay",
        "Movement status, including the GPS_LOST vs offline distinction",
        "Historical route replay for a single vehicle",
        "Customer delivery tracking that combines live position with an ETA",
      ],
      outOfScope: [
        "Turn by turn navigation and map tile rendering (covered in Map Rendering & Navigation)",
        "Polygon geofence evaluation itself (covered in Geofencing Service)",
        "The ETA algorithm (covered in ETA Calculation Service)",
        "Vehicle maintenance scheduling and driver management",
      ],
      assumptions: [
        "10M active vehicles reporting every 5 seconds, which is 2M location updates per second at about 100 bytes each",
        "500K concurrent dashboard viewers, with the map updated within 3 seconds of the device report",
        "90 days of raw trails at about 17 TB per day before compression, plus 2 or more years of aggregates",
        "99.99% ingest availability, with no point lost after durable acceptance",
      ],
    },
    probes: [
      {
        question: "Why MQTT instead of HTTP for vehicle GPS reporting, and how many brokers does 10M vehicles need?",
        answer:
          "At 12 updates per minute across 10M vehicles, an assumed 4 KB of HTTP headers per request adds up to roughly 690 TB per day of overhead alone. Persistent MQTT connections send 120 bytes per update, a 20-byte protocol allowance plus the 100-byte payload, which is about 21 TB per day and roughly 33 times less than the HTTP header overhead. QoS 1 gives at least once delivery, and Last Will and Testament lets the broker publish an offline event after an unexpected disconnect. At about 200K connections per EMQX broker the cluster needs roughly 50 nodes, a number to confirm by benchmarking connection churn and message rate before committing.",
        level: "senior",
      },
      {
        question: "Walk the path of one GPS point. How does the map stay under 3 seconds?",
        answer:
          "The device publishes over MQTT with QoS 1, the broker acknowledges within 100ms of durable acceptance, and an idempotent bridge writes the point to Kafka. Flink then validates the coordinates and a speed under 300 km/h, drops duplicates by event_id, updates vehicle:{id} in Redis with a 5-minute TTL, and publishes to a fleet:{fleet_id}:geo:{geohash_prefix} channel that the dashboard WebSocket servers subscribe to. The illustrative budget is MQTT at 100ms, Kafka at 50ms, Flink at 500ms and Pub/Sub at 50ms, about 700ms before cellular and WebSocket delivery. That leaves most of the 3 second target as headroom, and the number that counts is the measured end to end latency.",
        level: "senior",
      },
      {
        question: "Why not insert every point into TimescaleDB directly, and how is the trail writer sized?",
        answer:
          "A synchronous insert per point would put 2M database writes per second on the ingest path, so any storage slowdown would stall MQTT acknowledgements. Instead the trail-writer consumer group buffers 5 seconds of updates into 10M-row micro-batches and bulk inserts them across 4 shards, 2.5M rows per shard per batch. That is 500K rows per second sustained per shard, delivered as a burst that must finish in under 1 second, which is a target to validate with load testing rather than a promise. If TimescaleDB falls behind, Kafka keeps the points for 48h and the event_id key makes the replay idempotent.",
        level: "senior",
      },
      {
        question: "How do you tell moving, idle, parked, offline and GPS_LOST apart?",
        answer:
          "The location processor keeps a sliding window of recent speeds per vehicle. A speed above 5 km/h means moving, 2 through 5 km/h means idling, and a speed below 2 km/h counts as idling at first and as parked after more than 5 minutes. Offline and GPS_LOST are connectivity questions rather than speed questions, so a separate vehicle_connectivity key with a 5 minute TTL is refreshed from MQTT session heartbeats. A vehicle with a live heartbeat but no GPS points for 5 minutes becomes GPS_LOST, a lapsed heartbeat or a Last Will message makes it offline, and the TTL on the position key is only a stale telemetry guard.",
        level: "senior",
      },
      {
        question: "A tracker uploads buffered points after a tunnel while live points keep arriving. How do you stop the marker jumping backwards or the trail duplicating?",
        answer:
          "The Redis update runs as a Lua script that overwrites vehicle:{id} only when the incoming timestamp is strictly newer than the stored one, so a late batch cannot move the marker backwards. In TimescaleDB the primary key on event_id, timestamp and vehicle_id rejects repeated inserts of the same event, and ORDER BY timestamp keeps replay queries ordered. Flink uses event time with bounded watermarks so speed and status rules see points in their real order. A very late batch therefore lands in the trail but never changes the live position.",
        level: "senior",
      },
      {
        question: "What breaks when a single fleet sends 50K updates per second during rush hour?",
        answer:
          "If Kafka were keyed by fleet_id, every vehicle in that fleet would hash to one partition, so a single Flink subtask would see 50K updates per second while the average partition across 512 receives about 3,900. Keying by vehicle_id spreads the fleet across partitions and still keeps per vehicle ordering, which is all the Lua timestamp guard and the status window need. The second problem is egress, because pushing all 50K updates per second to every operator of that fleet would exhaust the WebSocket gateways. Dashboard clients therefore subscribe only to the geohash channels covering their map viewport.",
        level: "staff",
      },
      {
        question: "Redis Pub/Sub carries every update to 500K viewers. Where does it saturate and what do you do?",
        answer:
          "Pub/Sub is fire and forget, so a gateway that drops its connection misses messages, which is why a reconnecting client refreshes current state from the REST endpoint instead of expecting a replay. Load grows with publishes and subscriptions rather than stored data, so a subscriber storm shows up as Redis CPU at 100% and dropped sockets. The mitigations are sharding channels by geohash viewport, having each gateway subscribe once per channel on behalf of all its clients, and throttling map updates to 1 per second per vehicle. The sharding only helps if the channels use sharded Pub/Sub (SPUBLISH and SSUBSCRIBE, available from Redis 7.0), because a classic PUBLISH in Redis Cluster is broadcast to every node over the cluster bus, so adding shards would add load instead of spreading it. With sharded Pub/Sub each message stays on the one of the 20 shards that owns the channel's hash slot. The throttle only bites during catch up bursts such as a Kafka lag drain or a tracker uploading buffered points, because steady state is one update per 5 seconds.",
        level: "staff",
      },
      {
        question: "What breaks first at 10x, with 100M vehicles and 20M updates per second?",
        answer:
          "The trail writer breaks first. Its 2.5M rows per shard target already needs load test proof, and at 10x each of the 4 shards would face 5M rows per second sustained, so the plan becomes 40 shards to keep 500K rows per second each and an earlier move of older trails to ClickHouse. Kafka absorbs the gap, but 48h of retention grows from 34.6 TB to about 346 TB logical before replication, so the buffer turns into a cost problem as much as a time window. Redis follows, since 20M publishes per second needs about 200 shards to hold 100K writes per second each, and the MQTT tier needs about 500 brokers at 200K connections each.",
        level: "staff",
      },
      {
        question: "How do you serve a 4-hour route replay, and what changes after 90 days?",
        answer:
          "The service runs SELECT lat, lng, timestamp FROM location_points WHERE vehicle_id = ? AND timestamp BETWEEN ? AND ? ORDER BY timestamp, which uses the (vehicle_id, timestamp DESC) index and decompresses only that vehicle's segments in compressed chunks because compress_segmentby is vehicle_id. A 4-hour window at 5 second intervals is 2,880 points, returned as a compact GeoJSON polyline that the client animates, and simplify=true applies Douglas-Peucker to shrink it further. At the assumed peak of 10K historical queries per second each query touches one vehicle's chunks on one shard. Past 90 days the raw points are gone, so the query reads lower resolution ClickHouse aggregate segments as a background job with a progress indicator.",
        level: "senior",
      },
      {
        question: "Raw storage is 17 TB per day. How do you cut the cost without losing compliance trails?",
        answer:
          "Tier by age. The last 24 hours stay raw in TimescaleDB, days 1 to 90 are compressed about 10 times so one day shrinks from roughly 17 TB to roughly 1.7 TB, and anything older than 90 days lives as ClickHouse aggregates. That totals roughly 170 TB against about 1.5 PB uncompressed. Douglas-Peucker can cut point counts by about 50% on top of that, with an illustrative 70% on highways and 30% in dense city grids, but it is lossy, so it applies to the archive tier and never to the 90 day raw window that compliance relies on.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: HTTP ingest with PostgreSQL",
        description:
          "Vehicles post locations over HTTP while the latest position and the route trail both live in PostgreSQL, and dashboards poll every 10 seconds. The design holds up to roughly 25K vehicles, because 5K writes per second at a 5 second interval is where write QPS becomes the first limit.",
        components: ["HTTP Location API", "PostgreSQL vehicle_positions", "Polling based dashboard"],
        trigger: "DB write QPS exceeds 5K, dashboard freshness degrades, or cellular data cost becomes material",
      },
      {
        phase: "Phase 2: MQTT, Kafka, Redis, and TimescaleDB",
        description:
          "An EMQX cluster holds the persistent MQTT connections and bridges into Kafka. Flink validates and fans out to Redis for the latest position and to TimescaleDB for the trail, and dashboards receive WebSocket pushes through geohash scoped Redis Pub/Sub.",
        components: ["EMQX MQTT cluster", "Kafka + Flink processor", "Redis latest position + Pub/Sub", "TimescaleDB hypertable"],
        trigger: "17 TB per day of raw trails makes storage cost material, a 2 year retention requirement arrives, or the product adds customer facing delivery ETA links",
      },
      {
        phase: "Phase 3: Multi tenant fleet platform",
        description:
          "Per tenant isolation, geofence alert integration, customer facing delivery tracking links, ClickHouse cold analytics, and trajectory compression for the archive tier to cut storage cost.",
        components: ["Multi tenant fleet namespaces", "Geofence alert consumer", "Public tracking URL service", "ClickHouse 2 year aggregates"],
        trigger: "A regulator or tenant requires trail data to stay in its home jurisdiction, which splits the platform into regional cells with their own MQTT, Kafka, Redis and TimescaleDB",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Position freshness on dashboard",
          target: "< 3 s from device report to map update",
          rationale: "Fleet managers and delivery customers expect near real time tracking, and the illustrative pipeline budget of about 700ms leaves headroom for cellular and WebSocket delivery",
        },
        {
          metric: "Ingest availability",
          target: "99.99%",
          rationale: "Lost GPS points create gaps in compliance trails and insurance disputes, which is why trackers also buffer points locally during outages",
        },
        {
          metric: "Trail durability",
          target: "Zero data loss on committed points",
          rationale: "Kafka runs with replication factor 3 and min.insync.replicas 2, TimescaleDB inserts are idempotent by event_id, and the 48h Kafka retention allows replay if Flink fails",
        },
        {
          metric: "Dashboard fleet overview p99",
          target: "< 500 ms",
          rationale: "The overview reads the Flink-maintained counters in Redis, so it must stay fast even with 500K concurrent viewers",
        },
        {
          metric: "Kafka consumer lag on vehicle-locations",
          target: "< 60 s",
          rationale: "This is the alert threshold. Beyond it the 3 second freshness SLO is already lost, and at 5 minutes the Redis position keys begin to expire",
        },
      ],
      incidents: [
        {
          scenario: "MQTT broker cluster split brain",
          detection: "Duplicate vehicle connections and position jumps on the map",
          mitigation:
            "Quorum based cluster heal, deduplication by event_id and stale timestamp rejection in Flink and the Redis Lua guard, and an operations alert",
        },
        {
          scenario: "TimescaleDB bulk insert lag",
          detection: "Flink checkpoint duration > 60s, growing trail-writer lag in Kafka, and stale trail query results",
          mitigation:
            "Scale ingestion capacity, increase the batch window to 10s temporarily, and drain Kafka lag after recovery. The 48h Kafka retention bounds how long the outage can last before points are at risk",
        },
        {
          scenario: "Redis Pub/Sub subscriber storm",
          detection: "Redis CPU reaches 100% and dashboard WebSocket connections disconnect",
          mitigation:
            "Shard Pub/Sub by geohash viewport and throttle map updates to 1/sec per vehicle",
        },
        {
          scenario: "Redis latest state lost after a shard failure",
          detection: "Dashboards show missing vehicles and the fleet overview counters drop sharply",
          mitigation:
            "Promote the replica or restore from AOF, then rewind the location-processor consumer group about 5 minutes (the key TTL) and replay vehicle-locations. The Lua timestamp guard keeps the replay from overwriting newer points, and connectivity keys refill from the next MQTT heartbeat",
        },
      ],
      costDrivers: [
        "MQTT broker cluster: 50 nodes for 10M persistent connections, plus the cellular data of roughly 21 TB per day that MQTT keeps far below the roughly 690 TB per day HTTP would add",
        "TimescaleDB storage: 17 TB/day raw, ~1.7 TB/day compressed after policy, which totals roughly 170 TB for 90 days against about 1.5 PB uncompressed",
        "Kafka: 2M msgs/sec x 100 bytes = ~17.3 TB/day raw payload, or ~34.6 TB for 48h before replication and broker overhead, which becomes ~103.7 TB at replication factor 3",
        "Redis: 10M vehicle keys x ~200 bytes = ~2 GB logical payload before Redis object overhead, with 20 shards at 5 GB each (100 GB provisioned) for write throughput, replicas and headroom",
      ],
      multiRegion:
        "Vehicles connect to the nearest MQTT broker via Geo DNS routing, and raw location data remains in region for data sovereignty compliance. Fleet dashboards can operate globally by aggregating updates across regional Redis read replicas, where a 1 to 2 second cross region replication lag is acceptable for high level fleet overviews but would eat into the 3 second budget for a live map. Historical trail data does not leave its originating jurisdiction.",
    },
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
          <p>Clarify the coordinate update frequency and the subscriber personas, which are fleet operators, dispatchers, drivers, and the customers waiting on a delivery. The system requires GPS telemetry ingestion, real time map positioning, trip history playback, and integration with an ETA service for customer facing delivery estimates.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: distinguish this problem from <Link prefetch={false} href="/system-design/problems/57-eta-calculation-service" className="content-internal-link">ETA Calculation Service</Link>, because vehicle tracking focuses on live coordinate ingestion, current state, and alerting rather than the ETA algorithm itself.</p>
          </div>
          <ul>
            <li><strong>Live tracking</strong>: Display real time location of vehicles on a map (fleet management, delivery tracking)</li>
            <li><strong>Location ingestion</strong>: Ingest GPS coordinates from thousands to millions of vehicles at configurable intervals</li>
            <li><strong>Trip tracking</strong>: Track active trips with start, waypoints, and end, and record the full route trail</li>
            <li><strong>Geofence alerts</strong>: Trigger alerts when vehicles enter or exit defined zones</li>
            <li><strong>Historical playback</strong>: Replay a vehicle&apos;s route over any past time period</li>
            <li><strong>Speed and idle alerts</strong>: Detect speeding, excessive idling, and harsh braking events</li>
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
          <p>Position updates arriving every few seconds should become visible on the map within the 3-second SLO while the platform supports millions of concurrent active trips.</p>
          <ul>
            <li><strong>Real time</strong>: Location updates visible on dashboard within 3 seconds of device report</li>
            <li><strong>High Throughput</strong>: Handle 2M location updates/sec (10M vehicles x 5s interval)</li>
            <li><strong>Scalability</strong>: Support 10M+ simultaneously tracked vehicles</li>
            <li><strong>Durability</strong>: No location point accepted by the ingest path is lost after durable acceptance (required for compliance, insurance, and disputes)</li>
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
          <p>GPS points per second and subscriber fan out drive Kafka and WebSocket sizing, and the per shard rows show why the Redis and TimescaleDB tiers are split the way they are.</p>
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
            Vehicle tracking is a write heavy telemetry pipeline. Devices publish GPS coordinates every few seconds over MQTT, Kafka absorbs traffic surges, Flink validates and processes the stream, Redis holds the latest position for low latency reads, and TimescaleDB stores the historical trail. Three independent Flink consumer groups read the same Kafka topic, so a slow trail insert never delays the live map. WebSocket gateways shard client subscriptions by geohash so one map viewport does not trigger global fan out. Geofence events are consumed as a stream, while customer facing ETA computation is delegated to <Link prefetch={false} href="/system-design/problems/57-eta-calculation-service" className="content-internal-link">ETA Calculation Service</Link>. Map presentation and polygon geofencing integrate with <Link prefetch={false} href="/system-design/problems/54-map-rendering-navigation" className="content-internal-link">Map Rendering & Navigation</Link> and <Link prefetch={false} href="/system-design/problems/55-geofencing-service" className="content-internal-link">Geofencing Service</Link>.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: comparing MQTT with HTTP at 5 second intervals across 10M vehicles shows how much per request overhead a persistent connection and a compact binary protocol remove, even before counting handshakes.</p>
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
              Telemetry flows from vehicle sensors through the MQTT gateway into Kafka and then into the streaming processors. The processors update live state in Redis and publish deltas to geohash channels, which the WebSocket gateways forward to dashboards. Compare with streaming patterns in <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Stream Processing Basics</Link>, and see <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link> for the partitioning and replication guarantees this design leans on.
            </p>
          </section>
          <section>
            <h3>Connection Gateway: Handling 10M Persistent Connections</h3>
            <p><strong>MQTT vs HTTP for vehicle GPS</strong>: This estimate assumes about 4 KB of HTTP request headers per update, which is realistic when every request carries a bearer token and cookies. Across 12 updates per minute and 10M vehicles, those assumed headers alone total roughly 690 TB per day. <strong>MQTT ⭐</strong> keeps one persistent connection per vehicle, so a 20-byte protocol allowance plus the 100-byte payload requires only 120 bytes per update, which reduces the transport estimate to approximately 21 TB per day and is roughly 33 times less than the HTTP header overhead. QoS 1 provides at least once delivery, reconnection logic handles tunnel transitions, and Last Will and Testament publishes an offline event after the broker detects an unexpected disconnect.</p>
            <p>Two caveats keep the comparison honest. The 20-byte allowance assumes a short topic and a 2-byte packet identifier, because a topic that embeds a 36-character UUID would cost more than 50 bytes on its own, and TCP, IP and TLS framing add per-packet bytes to both protocols. A fair HTTP baseline would also keep connections alive and use HTTP/2 header compression, which shrinks repeated headers a lot, so the real gap is smaller than 33 times. MQTT still wins on per-message size, on the broker-side session state that QoS 1 and Last Will rely on, and on pushing commands back down the same connection.</p>
            <p>MQTT Broker Cluster (EMQX or VerneMQ): Using approximately 200K concurrent connections per broker as a starting capacity assumption gives about 50 broker nodes for 10M vehicles. That figure is deliberately conservative, since EMQX has published a benchmark of 100M connections on a 23 node cluster, but a sustained 2M messages per second with TLS and persistent sessions behaves very differently from idle connections. The broker acknowledges a QoS 1 publish within 100ms of durable acceptance, and the idempotent Kafka bridge retries on its own, so a slow downstream never delays the device. Benchmark connection churn, message rate, memory usage, and failover behavior before fixing the production node count.</p>
          </section>

          <section>
            <h3>Location Processor: Updating Latest Position in Redis</h3>
            <p>A Flink streaming job consumes the Kafka vehicle-locations topic and validates each point, rejecting coordinates outside latitude and longitude bounds and speeds above 300 km/h. It deduplicates points by event_id, enriches telemetry with fleet metadata, and writes the latest position to Redis through an atomic Lua script that applies HSET under vehicle:{"{vehicle_id}"} only when the incoming timestamp is newer than the cached one. The same job refreshes a separate vehicle_connectivity:{"{vehicle_id}"} key from broker session state and publishes to geohash scoped Redis Pub/Sub channels for dashboard distribution. The latest position key expires after 5 minutes as a stale telemetry guard, while the connectivity key distinguishes GPS_LOST from a disconnected vehicle. Because Redis Pub/Sub is ephemeral, clients refresh current state through the REST endpoint after reconnecting. See <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">Redis Patterns for Interview Systems</Link> for the Lua and Pub/Sub building blocks, and <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency & Exactly-Once Effects</Link> for why event_id deduplication makes replays safe.</p>
            <p><strong>Movement Status Detection</strong>: Speeds above 5 km/h indicate moving. Speeds from 2 through 5 km/h are treated as idling unless a domain rule says otherwise. Speeds below 2 km/h count as idling at first and as parked once they persist for more than 5 minutes. Each transition updates the status field and the Flink-maintained fleet_stats counters, publishes to the dashboard channel, and emits an event on vehicle-status-changes. A separate connectivity key derived from MQTT session heartbeats distinguishes GPS_LOST from offline status when the vehicle remains connected but stops sending GPS points.</p>
          </section>

          <section>
            <h3>Trail Writer: Persisting Location History</h3>
            <p>Storage choice: <strong>TimescaleDB</strong> serves the recent 90 day trail tier with time based partitioning, 10 to 20 times compression, SQL querying, PostGIS integration, and continuous aggregates, while <strong>ClickHouse</strong> serves the cold tier for 2 or more years of aggregate analytics. See <Link prefetch={false} href="/system-design/core-concepts/33-time-series-and-metrics-storage" className="content-internal-link">Time-Series & Metrics Storage</Link> for how chunking and compression behave.</p>
            <p>Batch writing: Flink accumulates location points and executes bulk inserts into TimescaleDB every 5 seconds. Processing 2M points per second across a 5 second window yields 10M rows per batch, which distributes across 4 shards at 2.5M rows per shard. That is 500K rows per second sustained per shard, delivered as a burst with an under 1 second completion target that must be validated by load testing. For a wide row with two indexes that rate is near the optimistic end for one instance, so the shard count is the first knob to raise if the test falls short. A shard here means an independent TimescaleDB instance chosen by hashing vehicle_id, because the multi-node distributed hypertables of older TimescaleDB releases were removed in version 2.14, so the application owns the routing. The trail writer is its own consumer group, so a slow insert delays only the trail and never the live map, and a replay after recovery is idempotent because of the event_id key.</p>
          </section>

          <section>
            <h3>Dashboard: Real Time Fleet View</h3>
            <p>Fleet operators connect via WebSockets to backend servers that subscribe to geohash scoped Redis Pub/Sub channels. With 10 gateway servers each one holds about 50K of the 500K viewers, and it subscribes once per channel on behalf of all its clients instead of once per client. A channel name embeds a geohash prefix, so the prefix length sets the cell size. Length 4 cells are about 39 km by 19.5 km and suit a metro wide fleet view, while length 5 cells are about 4.9 km by 4.9 km and suit a street level viewport, and a client subscribes to every cell its viewport overlaps. The size table and the boundary problem are in <Link prefetch={false} href="/system-design/core-concepts/41-geospatial-indexing-geohash-quadtree-and-s2" className="content-internal-link">Geospatial Indexing: Geohash, Quadtree, S2 and H3</Link>, and the gateway and reconnect mechanics are in <Link prefetch={false} href="/system-design/core-concepts/39-real-time-delivery-websocket-sse-and-polling" className="content-internal-link">Real-Time Delivery: WebSocket, SSE and Polling</Link>. Initial page loads use the fleet vehicle index in Redis to fetch current positions. Viewport filtering ensures servers transmit only vehicles falling within active map coordinates, while client side libraries handle clustering at lower zoom levels. When a dashboard reconnects after a missed Pub/Sub event, it refreshes current state through the REST API.</p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Three consumer groups read the same vehicle-locations topic independently, so each one keeps its own offset and a lagging group never blocks the others or the device acknowledgement.</p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
            <p>MQTT Topic: <code>vehicles/{"{vehicle_id}"}/location</code>, QoS: 1. Payload schema: <code>VehicleLocationUpdate</code>, protobuf on the wire at about 100 bytes, shown as JSON for readability.</p>
            <CodeBlock language="json" code={`{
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
            <p>The trail comes back as a compact GeoJSON polyline, and simplify=true applies Douglas-Peucker simplification to reduce the point count before it reaches the replay interface.</p>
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
            <p>Both vehicle keys use a 300 second TTL for different reasons. The position key is only a stale telemetry guard, while the connectivity key is refreshed by MQTT heartbeats, so its expiry means the session is gone.</p>
            <ContentTable
              headers={["Key or channel", "Value and policy"]}
              rows={[
                { key: "vehicle:{vehicle_id}", value: "Hash { lat, lng, speed, heading, status, fleet_id, driver_id, fuel_level, last_updated, event_id }; TTL: 300 (stale telemetry guard)" },
                { key: "vehicle_connectivity:{vehicle_id}", value: "{ state, last_heartbeat, session_epoch }; TTL: 300 (offline detection)" },
                { key: "fleet_vehicles:{fleet_id}", value: "SET of vehicle_ids" },
                { key: "fleet_stats:{fleet_id}:moving", value: "INT (Flink-maintained aggregate counter)" },
                { key: "alerts:{vehicle_id}", value: "LIST of active alert JSONs" },
                { key: "dashboard_channel", value: "fleet:{fleet_id}:geo:{geohash_prefix}" },
              ]}
            />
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

-- One hypertable per shard instance. The optional space partition on vehicle_id
-- only spreads chunks across disks inside that instance, it does not add machines
SELECT create_hypertable('location_points', 'timestamp',
    chunk_time_interval => INTERVAL '1 day',
    partitioning_column => 'vehicle_id',
    number_partitions => 4);

ALTER TABLE location_points SET (
    timescaledb.compress,
    timescaledb.compress_segmentby = 'vehicle_id',
    timescaledb.compress_orderby = 'timestamp DESC'
);

-- Compress chunks once they are older than 1 day (about 10x). A 1 day chunk is only eligible
-- after its whole range is older than that, so recent data stays raw for roughly 1 to 2 days
SELECT add_compression_policy('location_points', INTERVAL '1 day');

-- Raw trails are retained for 90 days, older data lives as ClickHouse aggregates
SELECT add_retention_policy('location_points', INTERVAL '90 days');`} />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <ContentTable
              headers={["Topic", "Configuration"]}
              rows={[
                { topic: "vehicle-locations", configuration: "512 partitions, 48h retention. Key: vehicle_id. Value: protobuf { event_id, lat, lng, speed, heading, timestamp, events[] }" },
                { topic: "vehicle-alerts", configuration: "64 partitions" },
                { topic: "vehicle-status-changes", configuration: "64 partitions" },
              ]}
            />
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
              { concern: "Kafka lag", solution: "Consumer group rebalancing and automatic Flink parallelism scaling, with an alert when lag exceeds 60s and a dead letter topic after 3 retries" },
              { concern: "Redis failure", solution: "Redis Cluster with replicas and AOF for fast recovery, followed by rebuilding latest state if cache state is lost. The location processor rewinds about 5 minutes on the Kafka vehicle-locations topic, which is the key TTL window, and the Lua timestamp guard keeps the replay from overwriting newer points" },
              { concern: "TimescaleDB write failure", solution: "Kafka retains data for 48h, then replays the affected range after database recovery" },
              { concern: "Vehicle goes offline", solution: "Use MQTT session state or heartbeat TTL for connectivity detection, preserve the last known position, and distinguish offline from GPS_LOST when the MQTT session remains active" },
              { concern: "GPS drift or spoofing", solution: "Validate speed against distance between points, timestamp monotonicity, and plausible movement, including the 300 km/h speed bound. Flag or reject impossible readings" },
            ]}
          />
          <section>
            <h3>Handling Vehicle GPS Blackout (Tunnel)</h3>
            <p>Vehicle units buffer timestamps and points locally during signal outages. Upon reconnection, the tracker uploads the batch marked with a gap indicator. If gaps exceed 5 minutes while the MQTT heartbeat is still alive, the server sets status to GPS_LOST and displays an advisory icon on the dashboard. When the cellular link drops as well, the connectivity key lapses and the vehicle shows as offline until the buffered batch arrives. Upon resume, the server can optionally interpolate the missing segment using known road geometry or a map matching service.</p>
          </section>
          <section>
            <h3>Out of Order GPS Points</h3>
            <p>In Redis, a Lua script evaluates timestamps to update stored state only if incoming readings are strictly newer than the cached timestamp, so a late buffered batch can never move the marker backwards. In TimescaleDB, the event_id plus timestamp and vehicle_id key rejects repeated inserts of the same telemetry event, while ORDER BY timestamp keeps history queries ordered. Flink streaming pipelines apply event time processing with bounded watermarks to evaluate speed violations accurately. A very late point therefore lands in the trail but never changes the live position.</p>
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
              <li>Walk through ingestion. Vehicles connect to MQTT brokers, the bridge streams their points into Kafka partitioned by vehicle_id, and independent Flink jobs handle enrichment, trail writes and geofence alerts.</li>
              <li>Explain the hot path: Redis stores the latest position per vehicle using an atomic Lua script that discards out of order timestamps, while connectivity state distinguishes GPS_LOST from a disconnected vehicle.</li>
              <li>Cover the read path: dashboard clients subscribe via WebSocket to a fan out layer reading from Redis Pub/Sub rather than querying TimescaleDB.</li>
              <li>Describe tiered historical storage. The latest 24 hours stay in the freshest raw form, TimescaleDB compression applies through 90 days, and ClickHouse aggregates serve cold analytics.</li>
              <li>Mention GPS blackout handling. The tracker buffers and replays points on reconnect, the server can interpolate gaps, and the connectivity key distinguishes GPS_LOST from true offline status.</li>
              <li>A common pitfall is writing every GPS point synchronously to TimescaleDB on the ingestion path creates a storage bottleneck at 2M writes/sec and removes the buffering benefit of Kafka.</li>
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
                { protocol: "MQTT ⭐", overhead: "2 to 5 bytes of fixed header per message, budgeted at 20 bytes in the capacity math", best: "IoT devices with constrained bandwidth" },
                { protocol: "WebSocket", overhead: "2 to 14 bytes per frame", best: "Browser based dashboards" },
                { protocol: "gRPC", overhead: "HTTP/2 + protobuf", best: "Service to service, mobile apps" },
              ]}
            />
            <p>The decision is MQTT from vehicles to the server, WebSockets from the server to dashboards, and gRPC between internal microservices. The 2 to 5 byte figure is the bare MQTT fixed header (one control byte plus a remaining length of 1 to 4 bytes), while the capacity math budgets 20 bytes per message to leave room for a short topic name and the 2 byte packet identifier, which is why the per update cost is 120 bytes rather than about 102.</p>
          </section>

          <section>
            <h3>Location Storage: Raw Points vs Compressed Trails</h3>
            <p>Start from the 17 TB/day raw point estimate. Douglas-Peucker simplification can reduce point count by 50%, with an illustrative 70% reduction on highways and 30% in dense city grids. Delta encoding inside the time series storage format can provide 10 to 15 times compression, which is the same family of savings as the 10 to 20 times TimescaleDB compression range, so the capacity plan applies a single conservative 10 times factor rather than stacking the two. The <strong>Hybrid ⭐</strong> approach keeps the last 24 hours in the freshest raw form, uses TimescaleDB with 10 times compression from 1 to 90 days, and stores data older than 90 days as ClickHouse aggregated segments. One raw day is about 17 TB and 89 compressed days are about 1.7 TB each, so the total storage footprint is roughly 170 TB compared with 1.5 PB uncompressed (90 days x 17 TB). That figure does not include any Douglas-Peucker savings. It also treats the 100 byte point as the stored row size, but a Postgres heap row with its tuple header, the wider UUID and timestamp columns and the two indexes is likely to be well above 100 bytes uncompressed, and a policy delay of up to a day keeps one more raw chunk around, so treat 170 TB as a floor to validate against a real table.</p>
          </section>

          <section>
            <h3>Scalability: 10M Vehicles at 5-Second Intervals</h3>
            <p>A starting capacity plan for 2M updates/sec uses 50 MQTT broker nodes, 18 Kafka brokers with replication factor 3 and 512 partitions, 25 Flink TaskManagers, 20 Redis shards with 5 GB memory allocated per shard, 4 TimescaleDB shards, and 10 dashboard WebSocket servers. The Redis shard count is driven by write throughput rather than memory, since 2M updates/sec over 20 shards is about 100K writes per second per shard. The 20 shards at 5 GB each (100 GB provisioned) provide substantial headroom above the roughly 2 GB logical payload estimate. Likewise 500K dashboard viewers over 10 WebSocket servers is about 50K connections per server. Treat these as initial sizing assumptions and validate them with load tests.</p>
          </section>
        </div>
      ),
    },
  ],
};
