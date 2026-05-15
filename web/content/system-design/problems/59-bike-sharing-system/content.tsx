import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "Total bikes", value: "50,000" },
  { metric: "Total stations", value: "5,000" },
  { metric: "Docks per station", value: "10-40 (avg 15)" },
  { metric: "Daily trips", value: "500K" },
  { metric: "Trips / sec peak", value: "~50 (rush hour)" },
  { metric: "Active rides concurrently", value: "~25,000" },
  { metric: "Station status updates / sec", value: "~100" },
  { metric: "Bike heartbeat (e-bikes)", value: "~1,700/sec" },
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
    geometry GEOMETRY(Point, 4326),
    SPATIAL INDEX idx_location (geometry)
);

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

export const content: ProblemContent = {
  slug: "59-bike-sharing-system",
  title: "Design a Bike Sharing System like Citi Bike",
  order: 59,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
      content: (
        <ul>
          <li><strong>Station map</strong>: Show nearby docking stations with availability</li>
          <li><strong>Rent a bike</strong>: Unlock a bike from a station</li>
          <li><strong>Return a bike</strong>: Dock at any station; end the trip</li>
          <li><strong>Pricing</strong>: Time-based pricing with free minutes for members</li>
          <li><strong>Membership</strong>: Annual/monthly and single-ride passes</li>
          <li><strong>Trip history</strong>: View past rides</li>
          <li><strong>Rebalancing alerts</strong>: Notify when stations are too full/empty</li>
          <li><strong>Station status</strong>: Real-time dock availability</li>
          <li><strong>Reservation</strong>: Reserve a bike for 5 minutes</li>
          <li><strong>E-bike support</strong>: Battery level tracking, premium pricing</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>Consistency</strong>: Bike checkout MUST be exactly-once</li>
          <li><strong>Low Latency</strong>: Bike unlock in &lt; 3 seconds</li>
          <li><strong>Real-time Station Data</strong>: Updates within 10 seconds</li>
          <li><strong>Availability</strong>: 99.9% â€” downtime means stranded riders</li>
          <li><strong>Scalability</strong>: 50K+ bikes, 5K+ stations, 500K+ daily trips</li>
          <li><strong>Durability</strong>: Trip records for billing must never be lost</li>
          <li><strong>Fault Tolerant</strong>: Bikes unlockable during partial outages</li>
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
            <h3>Bike Checkout (Rent) Flow â€” The Critical Path</h3>
            <CodeBlock language="text" code={`User taps "Unlock Bike" at Station 42, Dock 7:

Step 1: Validate user (auth, membership, balance, no active ride)

Step 2: Reserve the bike (prevent race condition)
  Redis: SET bike_lock:{bike_id} {user_id} NX EX 30
  NX = only one user wins. EX = 30s auto-release.

Step 3: Unlock the bike
  Send unlock command via MQTT to dock controller
  Wait for ACK (timeout 10s, retry once)

Step 4: Start trip
  INSERT INTO trips (...) VALUES (..., 'active')

Step 5: Update station availability
  DECR station:{id}:bikes_available
  INCR station:{id}:docks_available

Total latency: 2-3 seconds`} />
          </section>
          <section>
            <h3>Bike Return (Dock) Flow</h3>
            <CodeBlock language="text" code={`1. Dock sensor detects bike inserted â†’ MQTT event
2. Trip Service: find active trip â†’ complete it â†’ calculate fare
3. Lock the bike mechanism â†’ release Redis lock
4. Update station availability (INCR bikes, DECR docks)
5. Publish "trip-completed" â†’ Billing Service charges user
6. E-bikes: start battery charging`} />
          </section>
          <section>
            <h3>Station Rebalancing â€” The Operational Challenge</h3>
            <CodeBlock language="text" code={`Commuters ride from residential to business districts.
By 9 AM: residential EMPTY, business FULL.

Strategies:
  1. Truck-based (reactive): VRP solver to redistribute bikes
  2. Incentive-based â­: "Bike Angels" program â€” points for returning to empty stations
  3. Predictive: ML predicts demand per station per hour â†’ pre-position bikes

Rebalancing Service (every 5 min):
  For each station: delta = predicted_demand - current
  Sort by abs(delta) â†’ generate truck plan â†’ push to Ops Dashboard`} />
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
      icon: "â—«",
      content: (
        <div className="stack-md">
          <section><h3>PostgreSQL</h3><CodeBlock language="sql" code={pgSchema} /></section>
          <section>
            <h3>Redis â€” Real-time State</h3>
            <CodeBlock language="text" code={`station:{id}:bikes_available â†’ INT
station:{id}:docks_available â†’ INT
station:{id}:ebikes_available â†’ INT
bike_lock:{bike_id} â†’ user_id (TTL: 30s)
reservation:{station_id}:{bike_id} â†’ reservation_id (TTL: 300s)
active_ride:{user_id} â†’ trip_id (TTL: 86400)
ebike_battery:{bike_id} â†’ FLOAT (TTL: 120)
stations:geo â†’ Sorted Set (GEOADD for nearby queries)`} />
          </section>
          <section><h3>ClickHouse â€” Trip Analytics</h3><CodeBlock language="sql" code={clickhouseSchema} /></section>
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
            { concern: "Race condition on checkout", solution: "Redis SET NX (atomic lock)" },
            { concern: "Dock controller offline", solution: "Queue command; retry when online; manual override at kiosk" },
            { concern: "Redis failure", solution: "Fallback to PostgreSQL; Redis Cluster for HA" },
            { concern: "Payment failure", solution: "Start ride anyway (pre-authorized); charge async post-ride" },
            { concern: "Trip not ended (abandoned)", solution: "Auto-end after 24h; charge max fare; flag for ops" },
            { concern: "Network outage at station", solution: "Local unlock capability (cached member list); sync when online" },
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
            <h3>Dock Sensor Failure â€” "Ghost Bikes"</h3>
            <CodeBlock language="text" code={`Detection: user reports + GPS check (e-bikes report real location)
Mitigation: show "reported" count, under-report, confidence scores
Opposite: "Phantom docks" â€” kiosk override + maintenance alert`} />
          </section>
          <section>
            <h3>Handling Full / Empty Stations</h3>
            <CodeBlock language="text" code={`Full station: extra 15 free min + show nearby alternatives
Virtual return: mark "returned" at full station (risk: theft)
Push notification: "Station 55 is filling up â€” consider Station 57"`} />
          </section>
          <section>
            <h3>Physical Lock Mechanism</h3>
            <CodeBlock language="text" code={`App â†’ API â†’ MQTT â†’ Station Controller â†’ Dock Lock Motor

Failure modes:
  a. Solenoid stuck â†’ "dock unavailable" + alert maintenance
  b. Cellular outage â†’ fallback: local member card auth
  c. Power outage â†’ battery backup (4hr) + fail-secure (bikes stay locked)

This is why 99.9% (not 99.99%): physical hardware fails more than software`} />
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
            <h3>Should You Allow Reservations?</h3>
            <CodeBlock language="text" code={`Pros: user knows bike is waiting, reduces frustration
Cons: reduces effective supply, no-shows waste 5 min

Citi Bike: NO reservations for regular bikes. E-bikes can be reserved (premium).

If implementing: max 1 per user, 5-min window, limit to stations with â‰¥5 bikes`} />
          </section>
          <section>
            <h3>Why PostgreSQL (Not DynamoDB/Cassandra) for Trips?</h3>
            <CodeBlock language="text" code={`ACID required: lock + start trip + update station (multi-table atomic)
Billing queries: SUM fares by user (JOINs + GROUP BY)
Moderate scale: 500K trips/day = ~6 writes/sec

PostgreSQL âœ“: ACID, PostGIS, rich analytics, 6 writes/sec trivial
DynamoDB âœ—: 25-item tx limit, no JOINs
Cassandra âœ—: overkill, no transactions, no JOINs

At Citi Bike scale: PostgreSQL is the right choice.`} />
          </section>
        </div>
      ),
    },
  ],
};
