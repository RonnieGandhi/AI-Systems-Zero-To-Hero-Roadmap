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
export const content: ProblemContent = {
  slug: "59-bike-sharing-system",
  category: "commerce-marketplace",
  difficulty: "medium",
  companies: ["Uber","Lyft","Lime"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["31-system-design-interview-patterns","06-sql-vs-nosql","11-distributed-transactions-2pc-vs-saga","04-scaling-0-to-1m-users"],
  seniorDepth: {
  "slug": "59-bike-sharing-system",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  "preamble": {
    "prompt": "Design Bike Sharing System like Citi Bike.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Station inventory, Rebalancing algorithm, Trip lifecycle?",
        "why": "Forces scope negotiation — senior candidates trim before drawing boxes."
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
      "Station inventory",
      "Rebalancing algorithm",
      "Trip lifecycle",
      "Pricing engine",
      "IoT lock integration",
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
      "question": "How would you design Station inventory?",
      "answer": "Station inventory: When designing station inventory in bike sharing system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare station inventory to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design rebalancing algorithm?",
      "answer": "rebalancing algorithm: When designing rebalancing algorithm in bike sharing system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare rebalancing algorithm to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design trip lifecycle?",
      "answer": "trip lifecycle: server-authoritative states: REQUESTED → MATCHED → EN_ROUTE → ARRIVED → IN_PROGRESS → COMPLETED → PAID | CANCELLED. CAS transitions with version field; append events to Kafka. Idempotent on client retry. Cancellation fees vary by state.",
      "level": "senior"
    },
    {
      "question": "How would you design pricing engine?",
      "answer": "pricing engine: When designing pricing engine in bike sharing system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare pricing engine to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "How would you design IoT lock integration?",
      "answer": "IoT lock integration: OT transforms concurrent ops against each other — needs central server ordering. CRDTs merge without coordination — better for offline, higher metadata cost. Cursor sync via presence channel + version vector per doc. Operational log for undo/redo. WebSocket for sub-100ms feel.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core bike sharing system flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design a Bike Sharing System like Citi Bike",
  order: 59,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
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
      icon: "◈",
      content: (
        <ul>
          <li><strong>Effectively-once checkout</strong>: Reservation lock + idempotency key: duplicate checkout requests return the same reservation</li>
          <li><strong>Low Latency</strong>: Bike unlock in &lt; 3 seconds</li>
          <li><strong>Real-time Station Data</strong>: Updates within 10 seconds</li>
          <li><strong>Availability</strong>: 99.9%: downtime means stranded riders</li>
          <li><strong>Scalability</strong>: 50K+ bikes, 5K+ stations, 500K+ daily trips</li>
          <li><strong>Durability</strong>: Trip records for billing must never be lost</li>
          <li><strong>Fault Tolerant</strong>: Bikes unlockable during partial outages</li>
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
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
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
