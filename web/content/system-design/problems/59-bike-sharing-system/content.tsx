import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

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



const commonApiErrors = buildApiErrors(["realtime"], []);

const kafkaEventDesign = `Topic: trip-completed
  Partitions: 32
  Partition key: trip_id
  Retention: 7 days

Topic: station-status-changes (dock sensor events via MQTT bridge)
  Partition key: station_id

Consumer groups:
  1. billing — charge user async on trip-completed (idempotent by trip_id)
  2. rebalancing — update demand forecast in ClickHouse
  3. analytics — trip duration, route, fare metrics

Sync path: dock return → MQTT → Trip Service → UPDATE trips → publish trip-completed → fare shown < 2s
Async path: billing charge may take 5s; idempotent on duplicate sensor events`;
export const content: ProblemContent = {
  slug: "59-bike-sharing-system",
  category: "commerce-marketplace",
  difficulty: "medium",
  companies: ["Uber", "Lyft", "Lime"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["31-system-design-interview-patterns", "06-sql-vs-nosql", "11-distributed-transactions-2pc-vs-saga", "04-scaling-0-to-1m-users"],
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
          "why": "Docked systems have station inventory and MQTT dock controllers; dockless shifts to GPS on the bike."
        },
        {
          "question": "What's the peak checkout rate?",
          "why": "500K daily trips ≈ 50/sec at rush hour — low QPS but race conditions on the last bike at a station matter."
        },
        {
          "question": "How does the physical unlock work?",
          "why": "MQTT to dock hardware adds 2–3s latency and timeout handling to the critical path."
        },
        {
          "question": "Is rebalancing in scope?",
          "why": "Morning commute empties residential stations — ops or incentives need a prediction pipeline."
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
        "Full payment gateway internals (#24)",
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
        "answer": "Redis SET bike_lock:{bike_id} {user_id} NX EX 30 — only one NX succeeds. Loser gets 'bike unavailable'. Winner sends MQTT unlock to dock, waits for ACK within 10s. If ACK fails, DEL the lock and release. On success, INSERT trip with status active. The 30s TTL auto-releases if the app crashes mid-checkout. At 50 trips/sec peak this is trivial QPS; correctness matters more than throughput.",
        "level": "senior"
      },
      {
        "question": "How is station availability kept accurate?",
        "answer": "Redis counters: station:{id}:bikes_available and :docks_available. Checkout DECR bikes, INCR docks. Return (dock sensor MQTT event) does the reverse. PostgreSQL stations table is source of truth; Redis refreshed every 30s from DB for reads. Nearby-stations API reads Redis only — PostGIS GIST index for geo query, then batch MGET counters. 5K stations × 100 status updates/sec from dock heartbeats is manageable.",
        "level": "senior"
      },
      {
        "question": "Walk through the return and billing flow.",
        "answer": "Dock sensor detects bike inserted → MQTT to Trip Service → find active trip by bike_id → set ended_at, compute duration_minutes → pricing engine applies membership free minutes then per-minute overage → UPDATE trips → publish trip-completed to Kafka → Billing Service charges async. Physical lock engages. User sees fare on app within 2s; charge may take 5s. Idempotent on duplicate sensor events via trip_id status check.",
        "level": "senior"
      },
      {
        "question": "How does station rebalancing work at commute scale?",
        "answer": "By 9 AM residential stations hit 0 bikes, business districts hit 0 docks. Rebalancing Service runs every 5 min: predicted_demand per station (ML on historical ClickHouse trips) minus current availability → sort by abs(delta) → truck VRP solver for pickup/dropoff plan. Cheaper alternative: Bike Angels incentive program — bonus points for returning to empty stations. Predictive pre-positioning beats reactive trucks by 2 hours.",
        "level": "staff"
      },
      {
        "question": "How do e-bike battery levels fit in?",
        "answer": "E-bikes MQTT heartbeat every 30s with battery_level → ~1,700 msgs/sec for half the fleet on e-bikes. Trip start checks battery > 20%. Station dashboard shows per-bike charge. Premium pricing tier for e-bikes applied in pricing engine. Low battery bike routed to charging dock by rebalancing service.",
        "level": "staff"
      },
      {
        "question": "What happens if MQTT to the dock fails during unlock?",
        "answer": "Timeout 10s, retry once. Still no ACK → release Redis lock, return 503 to user, alert ops on dock_id. User can try adjacent dock. Trip NOT created — no phantom charges. Dock offline rate target < 0.1%; stations with 3+ offline docks get maintenance ticket auto-created.",
        "level": "senior"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1 — Monolith + PostgreSQL inventory",
        "description": "Single app handles auth, trips, stations. SELECT FOR UPDATE on bike row for checkout. Works for one neighborhood pilot.",
        "components": [
          "Monolith API",
          "PostgreSQL bikes + trips",
          "Basic station geo queries"
        ],
        "trigger": "Lock contention at popular stations; unlock latency > 5s with HTTP to docks"
      },
      {
        "phase": "Phase 2 — Redis locks + MQTT docks",
        "description": "Redis NX locks and station counters. MQTT to dock controllers. Kafka for trip-completed events. PostGIS for nearby search.",
        "components": [
          "Redis bike_lock + station counters",
          "MQTT dock gateway",
          "Kafka trip events",
          "ClickHouse trip analytics"
        ],
        "trigger": "5K stations citywide; 500K daily trips; 10-second station freshness SLO"
      },
      {
        "phase": "Phase 3 — Predictive rebalancing + e-bikes",
        "description": "ML demand forecast per station/hour. Truck routing optimizer. E-bike fleet with battery tracking. Incentive-based user rebalancing.",
        "components": [
          "Rebalancing prediction service",
          "Ops dashboard + truck routes",
          "E-bike telemetry pipeline",
          "Bike Angels incentive API"
        ],
        "trigger": "30% of trips fail due to empty/full stations; e-bike fleet launch"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Bike unlock p99 latency",
          "target": "< 3 s",
          "rationale": "User standing at dock; includes MQTT round-trip to hardware"
        },
        {
          "metric": "Station availability freshness",
          "target": "< 10 s",
          "rationale": "Rider needs accurate bike/dock counts before walking to station"
        },
        {
          "metric": "Trip record durability",
          "target": "100% — no lost trips",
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
          "detection": "Redis counter drift vs dock sensor; user complaints spike at station_id",
          "mitigation": "Force resync counters from PostgreSQL; mark station unavailable until reconciled"
        },
        {
          "scenario": "MQTT broker outage blocks all unlocks",
          "detection": "Unlock success rate drops to 0%; broker health check fails",
          "mitigation": "Failover to backup broker cluster; manual unlock mode for critical stations"
        },
        {
          "scenario": "Duplicate trip-completed charges user twice",
          "detection": "Billing support tickets; duplicate Kafka consumer offset",
          "mitigation": "Idempotent billing on trip_id; replay DLQ with dedup key"
        }
      ],
      "costDrivers": [
        "MQTT infrastructure for 5K dock controllers + 25K e-bike heartbeats",
        "Rebalancing truck ops — often larger than software cost",
        "ClickHouse trip analytics for demand forecasting",
        "Redis cluster — small (5K station counters) vs PostgreSQL trip storage"
      ],
      "multiRegion": "Bike sharing is city-scoped — one region per deployment. No cross-city trips. Multi-city expansion = separate regional stacks with shared user accounts via global auth service. Station data never crosses regions."
    }
  } as any,
  title: "Design a Bike Sharing System like Citi Bike",
  order: 59,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Confirm unlock flow, station inventory, and rebalancing scope. You&apos;ll want find nearby bike, unlock/lock, trip billing, and station capacity tracking.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: two users unlocking the same bike is a classic race — mention distributed locks or conditional updates.</p>
          </div>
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
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Unlock in under a few seconds and accurate station bike counts. Concurrent unlocks on the last bike need strong consistency.</p>
          <ul>
            <li><strong>Effectively-once checkout</strong>: Reservation lock + idempotency key: duplicate checkout requests return the same reservation</li>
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
          <p>Bikes, stations, and trips per day size inventory DB and GPS update throughput.</p>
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
            We track bike state (available/in-use), geo-index stations, handle unlock with distributed lock, and bill on trip end.</p>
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
          <p>Walk find-bike → reserve → unlock → ride → return. Last-bike-at-station is the consistency pivot.</p>
          <p>
            Checkout and return are the two state machines that matter. Checkout races are won with a Redis NX lock;
            return is driven by dock hardware events, not the rider&apos;s phone. Everything else — pricing, billing,
            rebalancing — can lag by seconds without the rider noticing.
          </p>
          <section>
            <h3>Bike Checkout (Rent) Flow: The Critical Path</h3>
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
            <CodeBlock language="text" code={`1. Dock sensor detects bike inserted → MQTT event
2. Trip Service: find active trip → complete it → calculate fare
3. Lock the bike mechanism → release Redis lock
4. Update station availability (INCR bikes, DECR docks)
5. Publish "trip-completed" → Billing Service charges user
6. E-bikes: start battery charging`} />
          </section>
          <section>
            <h3>Station Rebalancing: The Operational Challenge</h3>
            <CodeBlock language="text" code={`Commuters ride from residential to business districts.
By 9 AM: residential EMPTY, business FULL.

Strategies:
  1. Truck-based (reactive): VRP solver to redistribute bikes
  2. Incentive-based ⭐: "Bike Angels" program — points for returning to empty stations
  3. Predictive: ML predicts demand per station per hour → pre-position bikes

Rebalancing Service (every 5 min):
  For each station: delta = predicted_demand - current
  Sort by abs(delta) → generate truck plan → push to Ops Dashboard`} />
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
          <p>Show nearby-bikes, unlock, and end-trip endpoints.</p>
          <section><h3>Rent a Bike</h3><CodeBlock language="http" code={rentApi} /></section>
          <section><h3>Return a Bike</h3><CodeBlock language="http" code={returnApi} /></section>
          <section><h3>Get Nearby Stations</h3><CodeBlock language="http" code={nearbyStations} /></section>
          <section><h3>Reserve a Bike</h3><CodeBlock language="http" code={reserveBike} /></section>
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
          <section><h3>PostgreSQL</h3><CodeBlock language="sql" code={pgSchema} /></section>
          <section>
            <h3>Redis: Real-time State</h3>
            <CodeBlock language="text" code={`station:{id}:bikes_available → INT
station:{id}:docks_available → INT
station:{id}:ebikes_available → INT
bike_lock:{bike_id} → user_id (TTL: 30s)
reservation:{station_id}:{bike_id} → reservation_id (TTL: 300s)
active_ride:{user_id} → trip_id (TTL: 86400)
ebike_battery:{bike_id} → FLOAT (TTL: 120)
stations:geo → Sorted Set (GEOADD for nearby queries)`} />
          </section>
          <section><h3>ClickHouse — Trip Analytics</h3><CodeBlock language="sql" code={clickhouseSchema} /></section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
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
                  <li>Rent flow: find nearby stations (PostGIS) → atomic Redis NX lock on bike → charge + start trip (6 min)</li>
                  <li>Station inventory as source of truth: dock sensors reconcile available bike counts (5 min)</li>
                  <li>Return flow: validate dock availability, end trip, compute fare, release lock (5 min)</li>
                  <li>Staff only: rebalancing trucks as async ops — predict shortages, not on the hot unlock path (4 min)</li>
                </ul>
              </li>
              <li>Start with the physical-digital boundary: unlocking a dock solenoid is as critical as the API — plan for hardware failure modes upfront.</li>
              <li>Walk through rent flow: find nearby stations (PostGIS) → atomic trip start (lock bike, decrement dock count, open trip record) in one PostgreSQL transaction.</li>
              <li>Explain station inventory as the source of truth: dock sensors + e-bike GPS heartbeats, with confidence scores when sensors disagree.</li>
              <li>Cover return flow: validate dock availability, compute fare from duration/plan, release lock — again ACID across trips and station tables.</li>
              <li>Discuss rebalancing as an async ops problem: predict empty/full stations and dispatch trucks without blocking the rent/return hot path.</li>
              <li>Mention MQTT to station controllers for lock commands with local fallback (member card auth) when cellular is down.</li>
              <li>Common pitfall: treating station bike counts as eventually consistent — a race between two users renting the last bike causes double-unlock or angry riders.</li>
            </ul>
          </section>
          <section>
            <h3>Dock Sensor Failure: "Ghost Bikes"</h3>
            <CodeBlock language="text" code={`Detection: user reports + GPS check (e-bikes report real location)
Mitigation: show "reported" count, under-report, confidence scores
Opposite: "Phantom docks" — kiosk override + maintenance alert`} />
          </section>
          <section>
            <h3>Handling Full / Empty Stations</h3>
            <CodeBlock language="text" code={`Full station: extra 15 free min + show nearby alternatives
Virtual return: mark "returned" at full station (risk: theft)
Push notification: "Station 55 is filling up — consider Station 57"`} />
          </section>
          <section>
            <h3>Physical Lock Mechanism</h3>
            <CodeBlock language="text" code={`App → API → MQTT → Station Controller → Dock Lock Motor

Failure modes:
  a. Solenoid stuck → "dock unavailable" + alert maintenance
  b. Cellular outage → fallback: local member card auth
  c. Power outage → battery backup (4hr) + fail-secure (bikes stay locked)

This is why 99.9% (not 99.99%): physical hardware fails more than software`} />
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
          <p>Optimistic vs pessimistic inventory, station vs free-floating models, and rebalancing ops.</p>
          <section>
            <h3>Should You Allow Reservations?</h3>
            <CodeBlock language="text" code={`Pros: user knows bike is waiting, reduces frustration
Cons: reduces effective supply, no-shows waste 5 min

Citi Bike: NO reservations for regular bikes. E-bikes can be reserved (premium).

If implementing: max 1 per user, 5-min window, limit to stations with ≥5 bikes`} />
          </section>
          <section>
            <h3>Why PostgreSQL (Not DynamoDB/Cassandra) for Trips?</h3>
            <CodeBlock language="text" code={`ACID required: lock + start trip + update station (multi-table atomic)
Billing queries: SUM fares by user (JOINs + GROUP BY)
Moderate scale: 500K trips/day = ~6 writes/sec

PostgreSQL ✓: ACID, PostGIS, rich analytics, 6 writes/sec trivial
DynamoDB ✗: 25-item tx limit, no JOINs
Cassandra ✗: overkill, no transactions, no JOINs

At Citi Bike scale: PostgreSQL is the right choice.`} />
          </section>
        </div>
      ),
    },
  ],
};
