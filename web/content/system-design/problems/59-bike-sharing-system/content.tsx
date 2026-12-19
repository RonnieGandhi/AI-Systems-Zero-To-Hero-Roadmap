import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList, Formula } from "@/content/components";

const capacityRows = [
  { metric: "Total bikes", calculation: "Given", value: "50,000" },
  { metric: "Total stations", calculation: "Given", value: "5,000" },
  { metric: "Docks per station", calculation: "Given", value: "10-40 (avg 15)" },
  { metric: "Daily trips", calculation: "Given", value: "500K" },
  { metric: "Trips / sec peak", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "~50 (rush hour)" },
  { metric: "Active rides concurrently", calculation: "Given", value: "~25,000" },
  { metric: "Station status updates / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "~100" },
  { metric: "Bike heartbeat (e-bikes)", calculation: "Given", value: "~1,700/sec" },
];

const rentApi = `POST /api/v1/trips/start
{
  "station_id": "stn-42",
  "dock_id": "dock-7",
  "bike_type": "classic"
}
Response: 200 OK
{
  "trip_id": "trip-uuid",
  "bike_id": "B-123",
  "started_at": "2025-03-14T08:30:00Z",
  "pricing_plan": "annual_member",
  "free_minutes": 30,
  "unlock_status": "success"
}`;

const returnApi = `POST /api/v1/trips/end
{
  "trip_id": "trip-uuid",
  "station_id": "stn-55",
  "dock_id": "dock-12"
}
Response: 200 OK
{
  "trip_id": "trip-uuid",
  "duration_minutes": 22,
  "distance_km": 4.2,
  "fare": 0.00,
  "fare_breakdown": { "base": 0, "overage": 0, "ebike_premium": 0 }
}`;

const nearbyStations = `GET /api/v1/stations?lat=37.7749&lng=-122.4194&radius=1000&limit=10`;

const reserveBike = `POST /api/v1/reservations
{
  "station_id": "stn-42",
  "bike_type": "classic"
}
Response: 200 OK
{
  "reservation_id": "res-uuid",
  "station_id": "stn-42",
  "bike_id": "B-123",
  "expires_at": "2025-03-14T08:35:00Z"
}`;

const pgSchema = `CREATE TABLE stations (
    station_id UUID PRIMARY KEY,
    name VARCHAR(255), lat DECIMAL(10,7), lng DECIMAL(10,7),
    total_docks SMALLINT, status ENUM('active','maintenance','closed'),
    geometry GEOMETRY(Point, 4326)
);
CREATE INDEX idx_location ON stations USING GIST(geometry);

CREATE TABLE bikes (
    bike_id UUID PRIMARY KEY,
    bike_type ENUM('classic','ebike'),
    status ENUM('available','rented','maintenance','retired'),
    current_station UUID REFERENCES stations,
    battery_level DECIMAL(3,2), total_trips INT DEFAULT 0
);

CREATE TABLE trips (
    trip_id UUID PRIMARY KEY,
    user_id UUID NOT NULL, bike_id UUID NOT NULL,
    start_station_id UUID NOT NULL, end_station_id UUID,
    started_at TIMESTAMPTZ NOT NULL, ended_at TIMESTAMPTZ,
    duration_minutes DECIMAL(8,2), distance_km DECIMAL(8,2),
    fare_cents INT, status ENUM('active','completed','cancelled'),
    INDEX idx_user (user_id, started_at DESC),
    INDEX idx_bike (bike_id, started_at DESC),
    INDEX idx_active (status) WHERE status = 'active'
);

CREATE TABLE users (
    user_id UUID PRIMARY KEY, email VARCHAR(255) UNIQUE,
    name VARCHAR(100), membership_type ENUM('annual','monthly','day_pass','none'),
    membership_expires DATE, balance_cents INT DEFAULT 0
);`;

const clickhouseSchema = `CREATE TABLE trip_analytics (
    trip_id UUID, user_id UUID, bike_id UUID,
    bike_type Enum8('classic'=0,'ebike'=1),
    start_station UUID, end_station UUID,
    started_at DateTime, ended_at DateTime,
    duration_min Float32, distance_km Float32, fare_cents UInt32,
    day_of_week UInt8, hour_of_day UInt8,
    trip_date Date MATERIALIZED toDate(started_at)
) ENGINE = MergeTree()
PARTITION BY toYYYYMM(started_at)
ORDER BY (start_station, started_at);`;

const kafkaEventDesign = `topics:
  trip-completed:
    partitions: 32
    partition_key: trip_id
    retention: 7 days
  station-status-changes:
    description: "dock sensor events via MQTT bridge"
    partition_key: station_id

consumer_groups:
  billing: "charge user asynchronously on trip-completed (idempotent by trip_id)"
  rebalancing: "update demand forecast in ClickHouse"
  analytics: "trip duration, route, and fare metrics"

execution_paths:
  sync: "dock return -> MQTT -> Trip Service -> UPDATE trips -> publish trip-completed -> fare shown < 2s"
  async: "billing charge may take 5s. Idempotent on duplicate sensor events"`;
export const content: ProblemContent = {
  slug: "59-bike-sharing-system",
  quickCard: {
    kind: "hld",
    archetype: "A low-QPS inventory problem at about 50 trips/sec where winning the last bike at a station and the physical MQTT dock unlock decide correctness.",
    decisions: [
      { choice: "Redis `SET bike_lock:{bike_id} {user_id} NX EX 30` at checkout", why: "Only one rider wins a contested bike, and the 30 second TTL frees the lock if the client app crashes mid-checkout." },
      { choice: "MQTT unlock command with a 10 second ACK and one retry", why: "With no ACK the lock is released, the user gets a 503 and no trip row exists, so there are no phantom charges." },
      { choice: "Redis station counters with PostgreSQL as source of truth", why: "Checkout and return DECR and INCR the counters. They refresh from the database every 30s. PostGIS finds stations, then MGET reads counts." },
      { choice: "Return driven by the dock sensor, billing async over Kafka", why: "The rider sees the fare in under 2 seconds while billing consumes `trip-completed` and stays idempotent by `trip_id`." },
    ],
    numbers: [
      { label: "daily trips", value: "500K" },
      { label: "peak trips per second", value: "~50 (rush hour)" },
      { label: "bike unlock p99 latency", value: "< 3 s" },
      { label: "total bikes", value: "50,000" },
    ],
    failures: [
      { what: "A station shows a bike that is not there", fix: "Redis counters drifted from the dock sensor. Resync from PostgreSQL and mark the station unavailable until reconciled." },
      { what: "MQTT broker outage blocks every unlock", fix: "Fail over to the backup broker cluster and run manual unlock mode at critical stations." },
      { what: "A duplicate trip-completed event charges a rider twice", fix: "Make billing idempotent on `trip_id` and replay the DLQ with a dedup key." },
    ],
    followUps: [
      "Residential stations are empty by 9 AM. How do you predict demand and rebalance with trucks and incentives?",
      "How would the design change for dockless bikes with no dock sensors?",
      "Where do e-bike battery heartbeats and the 20% charge check fit into starting a trip?",
    ],
  },
  category: "commerce-marketplace",
  difficulty: "medium",
  companies: ["Uber", "Lyft", "Lime"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["31-system-design-interview-patterns", "06-sql-vs-nosql", "11-distributed-transactions-2pc-vs-saga", "04-scaling-0-to-1m-users", "41-geospatial-indexing-geohash-quadtree-and-s2"],
  seniorDepth: {
    "slug": "59-bike-sharing-system",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Start with Redis NX lock on bike checkout, station availability counters, and MQTT unlock to dock. Rush hour is only ~50 trips/sec.",
      "arch50": "Add dock-sensor return flow, pricing by membership tier, and rebalancing predictions for 5K stations.",
      "arch75": "Staff: incentive-based Bike Angels rebalancing, e-bike battery MQTT heartbeats at 1,700/sec, and saga for billing on trip complete."
    },
    "preamble": {
      "prompt": "Design a bike sharing system like Citi Bike. Users find nearby stations, unlock a bike, ride, and dock at any station. The system tracks real-time dock availability, handles membership pricing, and keeps stations balanced across the city.",
      "clarifyingQuestions": [
        {
          "question": "Docked bikes only, or also dockless?",
          "why": "Docked systems have station inventory and MQTT dock controllers. Dockless shifts to GPS on the bike."
        },
        {
          "question": "What is the peak checkout rate?",
          "why": "500K daily trips represents about 50/sec at rush hour, so while QPS is low, race conditions on the last bike at a station matter."
        },
        {
          "question": "How does the physical unlock work?",
          "why": "MQTT to dock hardware adds 2 to 3s latency and timeout handling to the critical path."
        },
        {
          "question": "Is rebalancing in scope?",
          "why": "The morning commute empties residential stations, requiring a prediction pipeline for operations or customer incentives."
        }
      ],
      "inScope": [
        "Station map with real-time availability",
        "Bike checkout with distributed lock",
        "Dock-sensor return and fare calculation",
        "Membership and time-based pricing",
        "5-minute bike reservation",
        "Station rebalancing predictions"
      ],
      "outOfScope": [
        "Payment gateway processing and merchant settlement (covered in Payment Gateway)",
        "City permit and station placement planning",
        "Manufacturing dock hardware"
      ],
      "assumptions": [
        "50K bikes, 5K stations, 500K daily trips, ~50 trips/sec peak",
        "Bike unlock completes in under 3 seconds",
        "Station status updates within 10 seconds"
      ]
    },
    "probes": [
      {
        "question": "How do you prevent two users from unlocking the same bike?",
        "answer": "Redis SET bike_lock:{bike_id} {user_id} NX EX 30 ensures only one NX succeeds. The losing request receives a bike unavailable response. The winning request sends an MQTT unlock command to the dock and waits for an acknowledgment within 10 seconds. If the acknowledgment fails, the service deletes the lock and releases the bike. On success, it inserts a trip record with active status. The 30-second TTL auto-releases if the client app crashes mid-checkout. At 50 trips per second peak this is trivial QPS. Correctness matters far more than raw throughput.",
        "level": "senior"
      },
      {
        "question": "How is station availability kept accurate?",
        "answer": "Redis counters: station:{id}:bikes_available and :docks_available. Checkout DECR bikes, INCR docks. Return (dock sensor MQTT event) does the reverse. PostgreSQL stations table is source of truth; Redis refreshed every 30s from DB for reads. The nearby stations API queries PostGIS with a GiST index for spatial boundaries, followed by batch MGET operations against Redis counters. Managing 5K stations with 100 status updates per second from dock heartbeats is easily sustained.",
        "level": "senior"
      },
      {
        "question": "Walk through the return and billing flow.",
        "answer": "When the dock sensor detects an inserted bike, it sends an MQTT event to the Trip Service. The service finds the active trip by bike ID, records the ended_at timestamp, computes duration minutes, and runs the pricing engine to apply membership free minutes and any per-minute overages. It updates the trips table, publishes a trip-completed event to Kafka, and allows the Billing Service to charge the payment method asynchronously. The physical dock lock engages. The rider views the calculated fare in the app within 2 seconds, while settlement completes within 5 seconds. Duplicate sensor events remain idempotent through trip status checks.",
        "level": "senior"
      },
      {
        "question": "How does station rebalancing work at commute scale?",
        "answer": "By 9 AM residential stations hit 0 bikes while business districts hit 0 docks. The Rebalancing Service runs every 5 minutes: predicted demand per station (modeled via machine learning on historical ClickHouse trips) minus current availability, sorted by absolute delta, feeds a truck vehicle routing problem solver to generate pickup and dropoff plans. A cost-effective complementary strategy is the Bike Angels incentive program offering bonus points for returning to empty stations. Predictive pre-positioning beats reactive trucks by 2 hours.",
        "level": "staff"
      },
      {
        "question": "How do e-bike battery levels fit in?",
        "answer": "E-bikes transmit an MQTT heartbeat every 30 seconds with battery level data, generating approximately 1,700 messages per second when half the fleet is electrified. Trip initiation checks that battery charge exceeds 20%. Station dashboards display per-bike charge levels, and the pricing engine applies a premium tier for e-bikes. Bikes with low battery reserves are guided to charging docks by the rebalancing service.",
        "level": "staff"
      },
      {
        "question": "What happens if MQTT to the dock fails during unlock?",
        "answer": "The service waits up to 10 seconds and retries once. If no acknowledgment arrives, it releases the Redis lock, returns HTTP 503 to the user, and alerts operations with the dock ID. The user can attempt unlocking an adjacent dock. A trip record is not created, preventing phantom charges. The dock offline rate target is under 0.1%, and stations with 3 or more offline docks trigger automatic maintenance tickets.",
        "level": "senior"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Monolith with PostgreSQL Inventory",
        "description": "Single application handles authentication, trips, and stations. SELECT FOR UPDATE on the bike row coordinates checkout. Sufficient for an initial single-neighborhood pilot.",
        "components": [
          "Monolith API",
          "PostgreSQL bikes and trips",
          "Basic station geo queries"
        ],
        "trigger": "Lock contention at popular stations. Unlock latency exceeding 5 seconds over HTTP to docks"
      },
      {
        "phase": "Phase 2: Redis Locks and MQTT Docks",
        "description": "Redis NX distributed locks and station counters. MQTT messaging to dock controllers. Kafka event streaming for trip-completed events. PostGIS for nearby station lookups.",
        "components": [
          "Redis bike_lock and station counters",
          "MQTT dock gateway",
          "Kafka trip events",
          "ClickHouse trip analytics"
        ],
        "trigger": "5K stations citywide, 500K daily trips, and a 10-second station freshness SLO"
      },
      {
        "phase": "Phase 3: Predictive Rebalancing and E-Bikes",
        "description": "Machine learning demand forecasting per station and hour. Truck routing optimizer. E-bike fleet monitoring with battery tracking. Incentive-based user rebalancing programs.",
        "components": [
          "Rebalancing prediction service",
          "Operations dashboard and truck routes",
          "E-bike telemetry pipeline",
          "Bike Angels incentive API"
        ],
        "trigger": "30% of trips fail due to empty or full stations, along with the launch of the electric bike fleet"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Bike unlock p99 latency",
          "target": "< 3 s",
          "rationale": "User standing at dock. Includes MQTT round-trip to hardware"
        },
        {
          "metric": "Station availability freshness",
          "target": "< 10 s",
          "rationale": "Rider needs accurate bike and dock counts before walking to station"
        },
        {
          "metric": "Trip record durability",
          "target": "100% without lost trips",
          "rationale": "Billing disputes and membership accounting depend on trip rows"
        },
        {
          "metric": "Service availability",
          "target": "99.9%",
          "rationale": "Downtime strands riders mid-trip or blocks returns"
        }
      ],
      "incidents": [
        {
          "scenario": "Rush-hour station runs out of bikes despite showing availability",
          "detection": "Redis counter drift vs dock sensor. User complaints spike at station_id",
          "mitigation": "Force resync counters from PostgreSQL. Mark station unavailable until reconciled"
        },
        {
          "scenario": "MQTT broker outage blocks all unlocks",
          "detection": "Unlock success rate drops to 0%. Broker health check fails",
          "mitigation": "Failover to backup broker cluster. Manual unlock mode for critical stations"
        },
        {
          "scenario": "Duplicate trip-completed charges user twice",
          "detection": "Billing support tickets. Duplicate Kafka consumer offset",
          "mitigation": "Idempotent billing on trip_id. Replay DLQ with dedup key"
        }
      ],
      "costDrivers": [
        "MQTT infrastructure for 5K dock controllers + 25K e-bike heartbeats",
        "Rebalancing truck operations, often larger than software cost",
        "ClickHouse trip analytics for demand forecasting",
        "Redis cluster hosting 5K station counters vs PostgreSQL trip storage"
      ],
      "multiRegion": "Bike sharing is city-scoped with one region per deployment, as riders do not take cross-city bike trips. Multi-city expansion relies on separate regional stacks paired with shared user accounts via a global authentication service, ensuring station inventory data never crosses regions."
    }
  },
  title: "Design a Bike Sharing System like Citi Bike",
  order: 59,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Confirm the unlock workflow, station inventory boundaries, and rebalancing scope. Key capabilities include discovering nearby bikes, locking and unlocking hardware docks, calculating trip fares, and tracking station capacity.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the interview: two users unlocking the same bike simultaneously is a classic race condition, so highlight distributed locks or conditional updates immediately.</p>
          </div>
          <ul>
            <li><strong>Station map</strong>: Show nearby docking stations with availability</li>
            <li><strong>Rent a bike</strong>: Unlock a bike from a station</li>
            <li><strong>Return a bike</strong>: Dock at any station. End the trip</li>
            <li><strong>Pricing</strong>: Time-based pricing with free minutes for members</li>
            <li><strong>Membership</strong>: Annual/monthly and single-ride passes</li>
            <li><strong>Trip history</strong>: View past rides</li>
            <li><strong>Rebalancing alerts</strong>: Notify when stations are too full/empty</li>
            <li><strong>Station status</strong>: Real-time dock availability</li>
            <li><strong>Reservation</strong>: Reserve a bike for 5 minutes</li>
            <li><strong>E-bike support</strong>: Battery level tracking, premium pricing</li>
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
          <p>Unlocking must complete within a few seconds while station bike counts maintain high accuracy. Concurrent unlocks on the last bike require strict consistency.</p>
          <ul>
            <li><strong>Effectively-once checkout</strong>: Reservation locks and idempotency keys ensure duplicate checkout requests return the original reservation.</li>
            <li><strong>Low Latency</strong>: Bike unlock in &lt; 3 seconds</li>
            <li><strong>Real-time Station Data</strong>: Updates within 10 seconds</li>
            <li><strong>Availability</strong>: 99.9%: downtime means stranded riders</li>
            <li><strong>Scalability</strong>: 50K+ bikes, 5K+ stations, 500K+ daily trips</li>
            <li><strong>Durability</strong>: Trip records for billing must never be lost</li>
            <li><strong>Fault Tolerant</strong>: Bikes unlockable during partial outages</li>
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
          <p>Fleet size, docking stations, and daily trip volume determine the storage footprint for trip records and the network throughput for GPS telemetry updates.</p>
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
            The architecture coordinates mobile clients, physical docking stations, and cloud backend microservices. Dock controllers stream hardware telemetry and lock confirmations over MQTT, while riders query station availability and initiate trips over HTTPS. Redis coordinates distributed checkout locks and real-time station availability counts, PostgreSQL provides ACID durability for trips and financial ledgers, and Kafka streams trip events downstream to billing, notifications, and analytics pipelines. For background on geofence proximity and spatial telemetry, see the <Link prefetch={false} href="/system-design/problems/55-geofencing-service" className="content-internal-link">Geofencing Service</Link> and the <Link prefetch={false} href="/system-design/problems/58-realtime-vehicle-tracking" className="content-internal-link">Real-Time Vehicle Tracking</Link> problem.
          </p>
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
            <h3>Checkout and Return State Machines</h3>
            <p>
              The user journey transitions through discovery, reservation, unlock, active ride, and return. The last bike at a station represents the primary consistency pivot. Checkout and return represent the two critical state machines in the system. Checkout races resolve atomically through a Redis NX distributed lock, whereas return is driven strictly by dock hardware sensor events rather than the rider&apos;s mobile client. Supporting domains, such as pricing, billing, and rebalancing, operate asynchronously over event streams and can tolerate latency of several seconds without degrading user experience. For coordinating multi-stage checkout steps reliably, review <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link>.
            </p>
          </section>
          <section>
            <h3>Bike Checkout (Rent) Flow: The Critical Path</h3>
            <p>The user taps &quot;Unlock Bike&quot; at Station 42, Dock 7.</p>
            <FlowList items={[
              { title: "Validate user.", children: <>Check auth, membership, balance, and no active ride.</> },
              { title: "Reserve the bike to prevent a race condition.", children: <>Redis runs <code>SET bike_lock:{"{bike_id}"} {"{user_id}"} NX EX 30</code>. NX means only one user wins; EX provides a 30s auto-release.</> },
              { title: "Unlock the bike.", children: <>Send the unlock command via MQTT to the dock controller and wait for ACK (timeout 10s, retry once).</> },
              { title: "Start the trip.", children: <code>INSERT INTO trips (...) VALUES (..., &apos;active&apos;)</code> },
              { title: "Update station availability.", children: <>Run <code>DECR station:{"{id}"}:bikes_available</code> and <code>INCR station:{"{id}"}:docks_available</code>.</> },
            ]} />
            <p>Total latency: 2-3 seconds.</p>
          </section>
          <section>
            <h3>Bike Return (Dock) Flow</h3>
            <FlowList items={[
              { title: "Detect the return.", children: <>The dock sensor detects a bike inserted and emits an MQTT event.</> },
              { title: "Complete the trip.", children: <>Trip Service finds the active trip, completes it, and calculates the fare.</> },
              { title: "Secure the bike.", children: <>Lock the bike mechanism and release the Redis lock.</> },
              { title: "Update station availability.", children: <>INCR bikes and DECR docks.</> },
              { title: "Charge asynchronously.", children: <>Publish <code>trip-completed</code>; Billing Service charges the user.</> },
              { title: "Recharge e-bikes.", children: <>Start battery charging.</> },
            ]} />
          </section>
          <section>
            <h3>Station Rebalancing: The Operational Challenge</h3>
            <p>Commuters ride from residential to business districts. By 9 AM, residential stations are EMPTY and business stations are FULL.</p>
            <ul>
              <li><strong>Truck-based (reactive)</strong>: VRP solver redistributes bikes.</li>
              <li><strong>Incentive-based ⭐</strong>: the &quot;Bike Angels&quot; program awards points for returning to empty stations.</li>
              <li><strong>Predictive</strong>: ML predicts demand per station per hour to pre-position bikes.</li>
            </ul>
            <p>The Rebalancing Service runs every 5 min. For each station it calculates:</p>
            <Formula>{String.raw`\mathrm{delta} = \mathrm{predicted\_demand} - \mathrm{current}`}</Formula>
            <p>It sorts by <code>abs(delta)</code>, generates a truck plan, and pushes it to the Ops Dashboard.</p>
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
            <h3>Rental and Station Management APIs</h3>
            <p>
              The system exposes RESTful endpoints for discovering stations, securing reservations, unlocking docks, and completing returns. Idempotency keys protect critical checkout operations against network retries.
            </p>
          </section>
          <section><h3>Rent a Bike</h3><CodeBlock language="http" code={rentApi} /></section>
          <section><h3>Return a Bike</h3><CodeBlock language="http" code={returnApi} /></section>
          <section><h3>Get Nearby Stations</h3><CodeBlock language="http" code={nearbyStations} /></section>
          <section><h3>Reserve a Bike</h3><CodeBlock language="http" code={reserveBike} /></section>

        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section><h3>PostgreSQL</h3><CodeBlock language="sql" code={pgSchema} /></section>
          <section>
            <h3>Redis: Real-time State</h3>
            <ContentTable
              headers={["Key", "Value and policy"]}
              rows={[
                { key: "station:{id}:bikes_available", value: "INT" },
                { key: "station:{id}:docks_available", value: "INT" },
                { key: "station:{id}:ebikes_available", value: "INT" },
                { key: "bike_lock:{bike_id}", value: "user_id (TTL: 30s)" },
                { key: "reservation:{station_id}:{bike_id}", value: "reservation_id (TTL: 300s)" },
                { key: "active_ride:{user_id}", value: "trip_id (TTL: 86400)" },
                { key: "ebike_battery:{bike_id}", value: "FLOAT (TTL: 120)" },
                { key: "stations:geo", value: "Sorted Set (GEOADD for nearby queries)" },
              ]}
            />
          </section>
          <section><h3>ClickHouse: Trip Analytics</h3><CodeBlock language="sql" code={clickhouseSchema} /></section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
            { concern: "Race condition on checkout", solution: "Redis SET NX (atomic lock)" },
            { concern: "Dock controller offline", solution: "Queue command. Retry when online. Manual override at kiosk" },
            { concern: "Redis failure", solution: "Fallback to PostgreSQL, and use Redis Cluster for HA" },
            { concern: "Payment failure", solution: "Start ride anyway (pre-authorized). Charge async post-ride" },
            { concern: "Trip not ended (abandoned)", solution: "Auto-end after 24h. Charge max fare. Flag for ops" },
            { concern: "Network outage at station", solution: "Local unlock capability (cached member list). Sync when online" },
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
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Start with physical-digital boundary: app unlock command must reach the dock via MQTT (5 min)</li>
                  <li>Rent flow: find nearby stations (PostGIS) to atomic Redis NX lock on bike to charge and start trip (6 min)</li>
                  <li>Station inventory as source of truth: dock sensors reconcile available bike counts (5 min)</li>
                  <li>Return flow: validate dock availability, end trip, compute fare, release lock (5 min)</li>
                  <li>Staff only: rebalancing trucks as async operations: predict shortages rather than blocking the hot unlock path (4 min)</li>
                </ul>
              </li>
              <li>Start with the physical-digital boundary: unlocking a dock solenoid is just as critical as the API layer, so plan for hardware failure modes upfront.</li>
              <li>Walk through the rent flow: find nearby stations using PostGIS, acquire an atomic Redis NX lock on the bike, decrement available counts, and open the trip record inside an ACID PostgreSQL transaction.</li>
              <li>Explain station inventory as the source of truth: reconcile dock sensors with e-bike GPS telemetry, using confidence scores whenever sensors disagree.</li>
              <li>Cover the return flow: validate dock availability, compute fares from duration and active plans, and release locks atomically across trips and station records.</li>
              <li>Discuss rebalancing as an asynchronous operations problem: predict empty and full stations and dispatch rebalancing trucks without blocking the checkout or return hot paths.</li>
              <li>Detail MQTT connections to station controllers for lock commands, along with local fallback mechanisms such as RFID member card authentication when cellular connectivity drops.</li>
              <li>Address the common pitfall of treating station bike counts as eventually consistent: concurrent race conditions when renting the last remaining bike will trigger double-unlock failures or strand riders without strong consistency.</li>
            </ul>
          </section>
          <section>
            <h3>Dock Sensor Failure: &quot;Ghost Bikes&quot;</h3>
            <ul>
              <li><strong>Detection</strong>: user reports + GPS check (e-bikes report real location).</li>
              <li><strong>Mitigation</strong>: show &quot;reported&quot; count, under-report, confidence scores.</li>
              <li><strong>Opposite: &quot;Phantom docks&quot;</strong>: kiosk override + maintenance alert.</li>
            </ul>
          </section>
          <section>
            <h3>Handling Full / Empty Stations</h3>
            <ul>
              <li><strong>Full station</strong>: extra 15 free min + show nearby alternatives.</li>
              <li><strong>Virtual return</strong>: mark &quot;returned&quot; at full station (risk: theft).</li>
              <li><strong>Push notification</strong>: &quot;Station 55 is filling up; consider Station 57&quot;.</li>
            </ul>
          </section>
          <section>
            <h3>Physical Lock Mechanism</h3>
            <p>The physical command travels from the app through the API and MQTT to the station controller, which activates the dock lock motor.</p>
            <ul>
              <li><strong>Solenoid stuck</strong>: report &quot;dock unavailable&quot; + alert maintenance.</li>
              <li><strong>Cellular outage</strong>: fall back to local member card auth.</li>
              <li><strong>Power outage</strong>: battery backup (4hr) + fail-secure (bikes stay locked).</li>
            </ul>
            <p>This is why 99.9% (not 99.99%): physical hardware fails more than software.</p>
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
            <h3>Inventory Allocation and Database Trade-Offs</h3>
            <p>
              Designing shared micro-mobility systems requires balancing inventory predictability against hardware constraints, choosing between optimistic or pessimistic locking, and picking transactional stores that support rapid checkout flows.
            </p>
          </section>
          <section>
            <h3>Should You Allow Reservations?</h3>
            <p>Reservations let the user know a bike is waiting and reduce frustration, but they reduce effective supply and no-shows waste 5 min.</p>
            <p>Citi Bike has NO reservations for regular bikes. E-bikes can be reserved (premium).</p>
            <p>If implementing them: max 1 per user, a 5-min window, and limit reservations to stations with ≥5 bikes.</p>
          </section>
          <section>
            <h3>Why PostgreSQL (Not DynamoDB/Cassandra) for Trips?</h3>
            <p>Trips need ACID for lock + start trip + update station as a multi-table atomic operation. Billing queries need SUM fares by user with JOINs + GROUP BY. The moderate scale is 500K trips/day = ~6 writes/sec.</p>
            <ContentTable
              headers={["Database", "Fit"]}
              rows={[
                { database: "PostgreSQL ✓", fit: "ACID, PostGIS, rich analytics, 6 writes/sec trivial" },
                { database: "DynamoDB ✗", fit: "25-item tx limit, no JOINs" },
                { database: "Cassandra ✗", fit: "Overkill, no transactions, no JOINs" },
              ]}
            />
            <p>At Citi Bike scale, PostgreSQL is the right choice.</p>
          </section>
        </div>
      ),
    },
  ],
};
