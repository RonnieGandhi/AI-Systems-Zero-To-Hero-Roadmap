import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, tripStateAscii } from "./ascii";

const capacityRows = [
  { metric: "Active drivers at any time", calculation: "Given (assumption documented in value)", value: "2M" },
  { metric: "Location updates / sec", calculation: "2M \u00f7 4s", value: "500K" },
  { metric: "Rides / day", calculation: "Given (assumption documented in value)", value: "20M" },
  { metric: "Rides / sec", calculation: "20M ÷ 86400", value: "~230 (peak 1,000)" },
  { metric: "Location update size", calculation: "Given (assumption documented in value)", value: "100 bytes" },
  { metric: "Location data / day", calculation: "500K \u00d7 100B \u00d7 86400", value: "~4 TB" },
];

const ftRows = [
  { concern: "Matching service failure", solution: "Retry matching; rider sees \"looking for driver...\" until timeout" },
  { concern: "Location service lag", solution: "Stale driver locations (within 30s) are still usable for matching" },
  { concern: "Payment failure", solution: "Retry with idempotency key; fallback to post-trip charging" },
  { concern: "Driver app crash", solution: "Trip state persisted in PostgreSQL; driver reconnects and resumes" },
  { concern: "Network partition", solution: "Driver/rider continue trip offline; sync state when reconnected" },
  { concern: "Double matching", solution: "Redis distributed lock with NX flag ensures atomic driver assignment" },
];



const kafkaEventDesign = `Topic: driver-location
  Partitions: 256 (partition by driver_id — preserves per-driver ordering)
  Retention: 24h (high-volume telemetry; analytics sinks to warehouse)
  Replication factor: 3, min.insync.replicas: 2
  Producers: Location Service (GPS ingest)
  Consumers: trip tracking, ETA traffic model, fraud/GPS-spoof detection

Topic: trip-events
  Partitions: 64 (partition by trip_id)
  Retention: 7 days (compliance + dispute replay)
  Producers: Ride Service (state transitions)
  Consumers: Notification Service, Payment Service (on COMPLETED), analytics
  Idempotency: (trip_id, transition, version) dedup on consumers

Topic: payment-events
  Partitions: 32 (partition by trip_id)
  Producers: Payment Service (charge, refund, payout)
  Consumers: Ride Service (COMPLETED → PAYMENT_DONE), finance ledger

Topic: push-notif (optional fan-out)
  Producers: Notification Service
  Consumers: APNs/FCM workers

Sync path: validate → PostgreSQL trip row → publish trip-events → return 201
Async path: location ingest, surge recompute, notifications, analytics`;

const commonApiErrors = buildApiErrors(["realtime"], []);
export const content: ProblemContent = {
  slug: "19-ride-hailing-uber",
      stars: 4,
  category: "geo-location",
  difficulty: "medium",
  companies: ["Uber","Lyft","Grab","Didi","Google"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["31-system-design-interview-patterns","09-sharding-and-partitioning","03-network-protocols-http-grpc-websocket-dns","12-caching-patterns-and-invalidation"],
  seniorDepth: {
  "slug": "19-ride-hailing-uber",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "The geo + real-time matching problem. Nail S2/H3 indexing, supply/demand dispatch loop, ETA service, surge pricing inputs, and trip state machine with idempotent transitions.",
    "arch50": "Add driver location streaming at scale (1M updates/sec), batched matching optimization, and fraud (GPS spoofing) detection.",
    "arch75": "Staff: multi-city failover, marketplace fairness (driver starvation), and how to run surge without price gouging backlash while maintaining supply equilibrium."
  },
  "preamble": {
    "prompt": "Design a ride-hailing platform like Uber. Riders request trips, nearby drivers are matched, drivers navigate to pickup and dropoff. Support real-time ETAs, dynamic pricing (surge), and trip lifecycle from request to payment.",
    "clarifyingQuestions": [
      {
        "question": "What city scale — riders, drivers, concurrent active trips?",
        "why": "NYC-scale: 100K concurrent trips, 50K online drivers. Drives location update throughput and matching service QPS."
      },
      {
        "question": "Matching model — nearest driver, or batch optimal assignment?",
        "why": "Greedy nearest is O(log n) with geo index. Batch (Hungarian/min-cost flow) is better globally but adds 2–5 sec latency — use for scheduled rides."
      },
      {
        "question": "Surge — real-time multiplier or upfront guaranteed price?",
        "why": "Upfront price needs predicted supply/demand at trip end time. Real-time surge is simpler but surprises riders."
      },
      {
        "question": "Trip state consistency — what happens if driver app crashes mid-trip?",
        "why": "State machine must be server-authoritative with client sync on reconnect; idempotent state transitions."
      }
    ],
    "inScope": [
      "Driver location ingestion and geospatial indexing",
      "Supply/demand matching and dispatch",
      "ETA calculation (pickup and trip)",
      "Surge pricing based on supply/demand ratio",
      "Trip state machine and payment trigger"
    ],
    "outOfScope": [
      "Full payment processing (#24)",
      "In-app navigation map rendering (#54)",
      "Driver onboarding and background checks",
      "Food delivery multi-stop (#21)"
    ],
    "assumptions": [
      "Global platform: 2M concurrent online drivers, 20M rides/day",
      "Example metro (NYC-scale): ~50K online drivers, 500K DAU riders",
      "Driver location update every 4 sec when online",
      "Matching SLA: offer to driver within 5 sec of request",
      "99.95% availability for active trip tracking"
    ]
  },
  "probes": [
    {
      "question": "S2 vs H3 for driver location indexing — which and why?",
      "answer": "Both partition Earth into hierarchical cells. S2 (Google): spherical geometry, cubic projection, 30 levels. H3 (Uber): hexagonal cells — uniform neighbor distance, better for k-ring 'nearby' queries. Choose H3 for ride-hailing: hex neighbors are equidistant (S2 has distortion at cell edges). Index: cell_id → Redis sorted set of driver_id with timestamp. Query: kRing(origin_cell, k=2) at resolution 9 (~174m edge) → ~19 cells → union driver sets → filter by status/rating. Update: on location ping, remove from old cell, add to new cell — two O(log n) ops. Resolution trade-off: res 8 (~460m) for highway; res 9 for urban matching.",
      "level": "senior"
    },
    {
      "question": "Walk through the dispatch flow when a rider requests a trip.",
      "answer": "1) Rider POST /trips → Trip Service creates trip in REQUESTED state, stores pickup/dropoff. 2) Matching Service queries H3 index for drivers in k-ring around pickup, filters: ONLINE, not on trip, vehicle type match, rating > threshold. 3) Rank candidates by ETA (not straight-line — call ETA service with traffic) + acceptance rate score. 4) Send offer to top driver via push (WebSocket/FCM): 15 sec timeout. 5) Driver accepts → atomic CAS trip state REQUESTED→MATCHED, assign driver_id, lock driver status BUSY. 6) If timeout/reject: next candidate or expand k-ring. 7) Publish trip.matched event → notification, ETA recalc, surge lock for price. Idempotency key on accept prevents double-assignment.",
      "level": "senior"
    },
    {
      "question": "How does the ETA service work under load?",
      "answer": "Not straight-line distance. Pre-computed travel time matrix on road graph (OSRM/Valhalla) segmented into tiles. Hot path: (1) snap pickup/dropoff to nearest graph node; (2) A* or contraction hierarchies query — 5–20ms for metro area; (3) apply real-time traffic multiplier from recent probe speeds (driver location streams aggregated per road segment in Flink). Cache ETA for (origin_cell, dest_cell) pairs — 60 sec TTL. At 10K match queries/sec: 80% cache hit → 2K graph queries/sec — feasible on 20-node cluster. Staff: ML ETA (DeepETA) blends historical + real-time; fallback to matrix on model timeout.",
      "level": "staff"
    },
    {
      "question": "Explain surge pricing — inputs, calculation, and rider experience.",
      "answer": "Surge = f(supply/demand ratio) in geo-fence (H3 cell cluster or predefined zone). Demand: trip requests/min in zone. Supply: available drivers/min. Ratio > 1.5 → multiplier kicks in: 1.2×, 1.5×, 2.0× (capped). Calculated every 30 sec by Surge Service reading Redis counters; published to matching service. Upfront pricing: lock multiplier at request time for 2 min quote window. Driver payout: base fare × surge × driver share (75–80%). Anti-gouging: max 3× cap, gradual ramp (not step from 1× to 3×). Surge map displayed to riders pre-request; drivers see surge zones to reposition (supply correction loop).",
      "level": "senior"
    },
    {
      "question": "Trip state machine — all states and what triggers transitions?",
      "answer": "States: REQUESTED → MATCHED → DRIVER_EN_ROUTE → ARRIVED → IN_TRIP → COMPLETED → PAYMENT_DONE | CANCELLED. Transitions server-authoritative; client displays mirror. REQUESTED→MATCHED: driver accepts (CAS with expected version). MATCHED→DRIVER_EN_ROUTE: automatic on accept. DRIVER_EN_ROUTE→ARRIVED: driver GPS within 100m of pickup + manual confirm. ARRIVED→IN_TRIP: rider confirms pickup (or auto after 5 min). IN_TRIP→COMPLETED: driver ends trip at dropoff. COMPLETED→PAYMENT_DONE: payment service callback. CANCELLED: rider/driver/system with reason code — allowed from REQUESTED/MATCHED/DRIVER_EN_ROUTE with different cancellation fees. Every transition: append to trip-events (Kafka), idempotent by (trip_id, transition, version). Crash recovery: client syncs state on reconnect from server truth.",
      "level": "senior"
    },
    {
      "question": "100 drivers in same cell all reject — rider waits forever?",
      "answer": "Expand search: increment k-ring radius (2→3→4). After 3 expansions (~30 sec): batch matching mode — hold request 5 sec, collect all pending requests in zone, run min-cost bipartite matching (drivers × requests). Notify rider of extended wait + option to cancel. Surge auto-increases to attract supply. Last resort: queue request with ETA-to-match estimate; push notification when driver found. Monitor match rate p99 — alert if < 90% within 60 sec. Driver starvation check: don't always pick same 'nearest' driver — rotate through candidates using weighted round-robin on recent trip count.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Single-city MVP",
      "description": "Monolith with PostGIS for driver locations (ST_DWithin queries). Simple nearest-driver greedy match. Fixed pricing. Trip states in PostgreSQL. Polling for location updates every 10 sec.",
      "components": [
        "Monolith",
        "PostGIS",
        "PostgreSQL trip store",
        "Greedy matching",
        "Fixed pricing"
      ],
      "trigger": "PostGIS nearby query p99 > 500ms at 5K drivers; match timeout rate > 15%"
    },
    {
      "phase": "Phase 2 — Real-time geo index",
      "description": "H3 cell index in Redis. WebSocket location streaming (4 sec interval). Dedicated Matching + ETA services. Kafka trip events. Surge pricing by zone. Push-based driver offers.",
      "components": [
        "H3 + Redis geo index",
        "WebSocket ingest",
        "ETA graph service",
        "Surge service",
        "Kafka events"
      ],
      "trigger": "Surge needed during rush hour; PostGIS can't handle 12K location updates/sec"
    },
    {
      "phase": "Phase 3 — Multi-city platform",
      "description": "City-sharded matching (each metro isolated). ML-enhanced ETA. Batch matching for high-demand events (stadium exit). Multi-region active-active for trip tracking. Driver repositioning nudges based on demand forecast.",
      "components": [
        "City sharding",
        "ML ETA",
        "Batch matching",
        "Demand forecasting",
        "Multi-region trip store"
      ],
      "trigger": "Cross-city trip data residency requirements; stadium event with 5K simultaneous requests"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Match time p99",
        "target": "< 5 sec",
        "rationale": "Rider waits — direct UX impact"
      },
      {
        "metric": "ETA accuracy p90",
        "target": "± 2 min",
        "rationale": "Trust in upfront pricing"
      },
      {
        "metric": "Active trip tracking availability",
        "target": "99.95%",
        "rationale": "Safety and billing depend on it"
      },
      {
        "metric": "Location ingest lag p99",
        "target": "< 2 sec",
        "rationale": "Stale location → wrong match"
      }
    ],
    "incidents": [
      {
        "scenario": "GPS spoofing — fake drivers flooding a surge zone",
        "detection": "Driver count in cell jumps 10× without corresponding trip completions; impossible movement speeds in location stream",
        "mitigation": "Velocity sanity checks; IMU/accelerometer cross-validation on device; shadow-ban spoofed accounts; exclude from surge calculation"
      },
      {
        "scenario": "Matching service deadlock — all drivers show BUSY but trips completed",
        "detection": "Available driver count near zero; trip completion events not releasing driver status",
        "mitigation": "Reaper job: reset drivers stuck BUSY > 2 hours without active trip; fix state transition bug; manual ops dashboard to force-release"
      },
      {
        "scenario": "Surge multiplier stuck at 3× after event ends",
        "detection": "Rider complaints; surge counter not decaying; supply/demand ratio shows equilibrium but multiplier high",
        "mitigation": "TTL on surge keys (auto-expire after 5 min without refresh); manual zone reset via ops console; postmortem on Flink aggregation lag"
      }
    ],
    "costDrivers": [
      "Location ingest: 2M drivers × 0.25 updates/sec × 100 bytes = ~180 GB/hr Kafka — 24h retention keeps hot tier manageable; warehouse for long replay",
      "ETA graph queries: cache hit ratio is the cost lever — each 10% miss increase adds ~1K QPS to graph cluster",
      "Push notifications for driver offers: 500K offers/day × $0.001/push — minor vs driver incentives"
    ],
    "multiRegion": "Each metro is a shard (natural isolation). Trip data stays in region for compliance. Cross-region only for roving riders (rare) — route to home region API. Active-active for read-heavy ETA cache; matching is single-region per request."
  }
} as any,
  title: "Design a Ride-Hailing Service (Uber)",
  order: 19,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer about rider booking, driver matching, real-time tracking, and fare estimation. Surge pricing and payments are typical follow-ups once the core match flow is clear.</p>
          <ul>
          <li><strong>Rider</strong>: Request a ride by specifying pickup and dropoff locations</li>
          <li><strong>Driver</strong>: Go online/offline, accept/decline ride requests, navigate to pickup</li>
          <li><strong>Matching</strong>: Match riders with nearby available drivers in real-time</li>
          <li><strong>ETA</strong>: Show estimated time of arrival for pickup and trip</li>
          <li><strong>Pricing</strong>: Dynamic pricing (surge pricing) based on supply-demand</li>
          <li><strong>Real-time tracking</strong>: Both rider and driver see each other's live location on a map</li>
          <li><strong>Trip lifecycle</strong>: Request {'\u2192'} Match {'\u2192'} Pickup {'\u2192'} In-Trip {'\u2192'} Dropoff {'\u2192'} Payment {'\u2192'} Rating</li>
          <li><strong>Payment</strong>: Charge rider, pay driver (commission model)</li>
          <li><strong>Rating</strong>: Mutual rating (rider rates driver, driver rates rider)</li>
          <li><strong>Ride history</strong>: View past trips, receipts</li>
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
          <p>Your interviewer will care most about matching latency and location update frequency on this problem. The geospatial index is the architectural centerpiece — name it before you draw boxes.</p>
          <ul>
          <li><strong>Low Latency</strong>: Match rider with driver in {'<'} 5 seconds</li>
          <li><strong>High Availability</strong>: 99.99%: downtime means stranded riders</li>
          <li><strong>Real-time</strong>: Location updates every 3-5 seconds from all active drivers</li>
          <li><strong>Scalability</strong>: 100M+ riders, 5M+ drivers, 20M+ rides/day</li>
          <li><strong>Consistency</strong>: Ride-to-driver matching must be exactly one-to-one (no double booking)</li>
          <li><strong>Geo-distributed</strong>: Multi-city, multi-country</li>
          <li><strong>Fault Tolerant</strong>: A matched ride must never be lost</li>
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
        <p>Run this math before you pick a geospatial index. Concurrent riders, location updates per second, and index size tell you whether geohash, S2, or a quadtree fits.</p>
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
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: draw the match flow first — rider request, geospatial driver lookup, assignment, then real-time tracking.</p>
          </div>
          <p>
            Walk your interviewer through the diagram by trip lifecycle. Drivers stream GPS updates into a geospatial index via WebSocket.
            When a rider requests a trip, the matching service queries nearby available drivers, assigns one atomically, and both parties receive real-time location updates.
            Pricing and ETA run as separate services so surge calculation never blocks the match path.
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
          <p>
            Next we walk through each box on the diagram. Start with location ingestion, then matching, then trip state management.
          </p>
          <section>
            <p>Half a million location updates per second need a purpose-built geospatial index — not a relational database scan.</p>
            <h3>Location Service: Handling 500K Location Updates/Sec</h3>
            <p><strong>Ingestion</strong>: Driver app sends GPS coordinates every 4 seconds via WebSocket. Location Service receives and updates the in-memory geospatial index. Also publishes to Kafka driver-location topic for analytics and trip tracking.</p>
            <p><strong>Geospatial Index Options</strong>:</p>
            <ul>
              <li><strong>GeoHash + Redis</strong>: Encode lat/lng into a string. Nearby points share a prefix. Simple but Redis single-threaded bottleneck for 500K updates/sec.</li>
              <li><strong>QuadTree</strong> ({'\u2B50'} recommended for Uber-scale): Recursively subdivide 2D space into 4 quadrants. Each leaf node contains max ~100 drivers. Entire QuadTree fits in memory (~2M drivers {'\u00d7'} 64 bytes = 128 MB). Shard by city.</li>
              <li><strong>S2 Geometry (Google's approach)</strong>: Maps earth's surface onto a sphere, then to a cube, then to 6 squares. Each cell has a unique 64-bit Cell ID.</li>
              <li><strong>H3 (Uber's Actual Index)</strong>: Hexagonal grid system. Each hex cell has a unique ID at various resolutions (0-15). Resolution 9 {'\u2248'} 0.1 km{'^2'} per cell. Finding neighbors is O(1): hexagons tile evenly.</li>
            </ul>
          </section>
          <section>
            <p>Matching is the core algorithm — geospatial lookup plus atomic assignment to prevent double-booking.</p>
            <h3>Matching Service: The Core Algorithm</h3>
            <ol>
              <li>Rider requests a ride at location (lat, lng)</li>
              <li>Find nearby available drivers (within 5 km radius) via geospatial index</li>
              <li>Rank candidates by: distance, ETA (accounting for traffic), driver rating, acceptance rate, vehicle type match</li>
              <li>Send ride request to top-ranked driver</li>
              <li>Driver has 15 seconds to accept/decline. If declined or timed out {'\u2192'} send to next driver. If accepted {'\u2192'} create trip, notify rider</li>
            </ol>
            <p><strong>Batch matching fallback</strong>: When k-ring expansion fails after 3 attempts, hold requests for 5 sec and run min-cost bipartite matching (drivers × pending requests in the H3 cell) — improves match rate in supply-starved zones without blocking the happy path.</p>
            <p><strong>Consistency</strong>: Use distributed lock on driver_id to prevent double-matching: <code>Redis SET driver:lock:{"{driver_id}"} {"{trip_id}"} NX EX 30</code></p>
          </section>
          <section>
            <p>Surge pricing is supply-demand driven — keep it off the critical match path.</p>
            <h3>Pricing Service: Surge Pricing</h3>
            <p>Surge multiplier based on local supply-demand: surge = demand_in_area / supply_in_area. Cap at 8x. Divide city into hexagonal cells (H3 resolution 7). Count riders requesting rides (demand) and available drivers (supply) in each cell. Compute surge per cell every 30 seconds. Store in Redis.</p>
            <p><strong>Fare Calculation</strong>: fare = base_fare + (per_minute {'\u00d7'} duration) + (per_mile {'\u00d7'} distance) + booking_fee + tolls, then multiplied by surge multiplier, floored at minimum_fare.</p>
          </section>
          <section>
            <p>ETA feeds both the match decision and the rider UI — cache or precompute where possible.</p>
            <h3>Map / Route Service (ETA)</h3>
            <p>Shown separately in the diagram from Pricing Service. Matching and Pricing both call it; it does not sit on the dispatch critical path beyond cached lookups.</p>
            <ul>
              <li>Routing engine: OSRM, Google Maps Directions API, or in-house graph (contraction hierarchies)</li>
              <li><strong>Pickup ETA</strong>: For each driver candidate, road-network distance to rider (not straight-line)</li>
              <li><strong>Real-time traffic</strong>: Aggregate driver-location Kafka stream per road segment {'\u2192'} live speed multipliers</li>
              <li><strong>Trip ETA</strong>: Route from pickup to dropoff with current traffic; cache (origin_cell, dest_cell) pairs ~60 sec</li>
            </ul>
          </section>
          <section>
            <p>The trip state machine must be durable — a matched ride cannot be lost on service restart.</p>
            <h3>Ride Service: Trip State Machine</h3>
            <p>Manages the full lifecycle: REQUESTED {'\u2192'} MATCHED {'\u2192'} DRIVER_EN_ROUTE {'\u2192'} ARRIVED {'\u2192'} IN_TRIP {'\u2192'} COMPLETED {'\u2192'} PAYMENT_DONE. Cancellation possible at any stage with appropriate refund/fee. Each state transition is a PostgreSQL transaction with optimistic locking. On each transition, publish to Kafka trip-events topic.</p>
            <AsciiDiagram diagram={tripStateAscii} />
          </section>
          <section>
            <p>Idempotency keys prevent duplicate charges on retries.</p>
            <h3>Payment Service</h3>
            <ul>
              <li>Triggered on trip completion</li>
              <li>Calculate final fare (actual distance {'\u00d7'} per-mile + actual time {'\u00d7'} per-min + surge + tolls + booking fee)</li>
              <li>Charge rider's card via PSP with idempotency_key = trip_id</li>
              <li>Driver payout: Batched weekly via ACH/bank transfer</li>
              <li>Split fare: Multiple riders on same trip, split total {'\u00f7'} N riders</li>
            </ul>
          </section>
          <section>
            <p>Channel adapters isolate provider-specific retry logic.</p>
            <h3>Notification Service</h3>
            <ul>
              <li>Consumes events from Kafka trip-events and triggers push notifications (APNs for iOS, FCM for Android, SMS fallback)</li>
              <li>Real-time tracking during DRIVER_EN_ROUTE and IN_TRIP uses WebSocket (continuous stream, not push notification)</li>
            </ul>
          </section>
          <section>
            <p>The event bus decouples producers from consumers and buffers traffic spikes.</p>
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
          <p>Request ride, accept/cancel, and live location update endpoints cover the core flow.</p>
          <section>
            <h3>Request Ride</h3>
            <CodeBlock language="http" code={"POST /api/v1/rides\n{\n  \"rider_id\": \"user-uuid\",\n  \"pickup\": {\"lat\": 37.7749, \"lng\": -122.4194, \"address\": \"...\"},\n  \"dropoff\": {\"lat\": 37.7849, \"lng\": -122.4094, \"address\": \"...\"},\n  \"ride_type\": \"UberX\"\n}\nResponse: 201 Created\n{\n  \"ride_id\": \"ride-uuid\",\n  \"status\": \"requested\",\n  \"estimated_fare\": {\"min\": 12.50, \"max\": 16.00, \"surge\": 1.2},\n  \"estimated_pickup_eta\": \"4 min\"\n}"} />
          </section>
          <section>
            <h3>Driver Accept/Decline</h3>
            <CodeBlock language="http" code={"POST /api/v1/rides/{ride_id}/accept\nPOST /api/v1/rides/{ride_id}/decline"} />
          </section>
          <section>
            <h3>Update Driver Location (WebSocket)</h3>
            <CodeBlock language="json" code={"{\n  \"type\": \"location_update\",\n  \"driver_id\": \"driver-uuid\",\n  \"lat\": 37.7752,\n  \"lng\": -122.4190,\n  \"heading\": 45,\n  \"speed\": 25,\n  \"timestamp\": 1710320000\n}"} />
          </section>
          <section>
            <h3>Get Ride Status</h3>
            <CodeBlock language="http" code={"GET /api/v1/rides/{ride_id}\nResponse: 200 OK\n{\n  \"ride_id\": \"...\",\n  \"status\": \"in_trip\",\n  \"driver\": {\"name\": \"...\", \"vehicle\": \"...\", \"rating\": 4.9, \"location\": {...}},\n  \"pickup\": {...},\n  \"dropoff\": {...},\n  \"eta_to_dropoff\": \"12 min\"\n}"} />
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
          <p>Geospatial index (QuadTree/Geohash/S2), trip state machine, and user profiles.</p>
          <section>
            <h3>PostgreSQL: Trips (ACID required for financial data)</h3>
            <CodeBlock language="sql" code={"CREATE TABLE trips (\n    trip_id         UUID PRIMARY KEY,\n    rider_id        UUID NOT NULL,\n    driver_id       UUID,\n    status          ENUM('requested','matched','driver_en_route',\n                         'arrived','in_trip','completed','payment_done','cancelled'),\n    ride_type       VARCHAR(20),\n    pickup_lat      DECIMAL(10,7),\n    pickup_lng      DECIMAL(10,7),\n    dropoff_lat     DECIMAL(10,7),\n    dropoff_lng     DECIMAL(10,7),\n    pickup_address  TEXT,\n    dropoff_address TEXT,\n    surge_multiplier DECIMAL(3,1),\n    estimated_fare  DECIMAL(10,2),\n    actual_fare     DECIMAL(10,2),\n    distance_miles  DECIMAL(8,2),\n    duration_minutes DECIMAL(8,2),\n    started_at      TIMESTAMP,\n    completed_at    TIMESTAMP,\n    created_at      TIMESTAMP,\n    INDEX idx_rider (rider_id, created_at DESC),\n    INDEX idx_driver (driver_id, created_at DESC)\n);"} />
          </section>
          <section>
            <h3>Redis: Driver Availability & Location</h3>
            <CodeBlock language="text" code={"# Geospatial index\nGEOADD drivers:available:{city} {lng} {lat} {driver_id}\n\n# Driver state\nKey:    driver:state:{driver_id}\nValue:  Hash { status: \"available|on_trip|offline\", trip_id, lat, lng, heading, updated_at }\n\n# Surge pricing\nKey:    surge:{city}:{h3_cell_id}\nValue:  1.5\nTTL:    60 seconds (refreshed every 30s)\n\n# Driver lock (prevent double-matching)\nKey:    driver:lock:{driver_id}\nValue:  trip_id\nTTL:    30 seconds"} />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock language="text" code={"Topic: driver-location  (high throughput, partitioned by driver_id)\nTopic: trip-events       (lifecycle: requested → matched → in_trip → completed)\nTopic: payment-events    (charge, refund, payout — partitioned by trip_id)\nTopic: surge-updates     (pricing multiplier per H3 cell, refreshed every 30s)"} />
          </section>
          <section>
            <h3>Cassandra: Location History</h3>
            <CodeBlock language="sql" code={"CREATE TABLE trip_location_trail (\n    trip_id     UUID,\n    timestamp   TIMESTAMP,\n    lat         DECIMAL,\n    lng         DECIMAL,\n    speed       FLOAT,\n    PRIMARY KEY (trip_id, timestamp)\n) WITH CLUSTERING ORDER BY (timestamp ASC)\n  AND default_time_to_live = 2592000;  -- 30 days"} />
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
          <p>Driver ghosting, stale locations, and split-brain during matching need handling.</p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftRows}
          />
          <section>
            <h3>What Happens if a Matched Driver Goes Offline?</h3>
            <ol>
              <li>Driver doesn't send heartbeat for 60 seconds</li>
              <li>System detects driver offline {'\u2192'} trip status = "driver_unavailable"</li>
              <li>Auto-reassign: Re-enter matching for rider with priority boost</li>
              <li>Notify rider: "Finding a new driver..."</li>
              <li>Original driver penalized (lower acceptance rate score)</li>
            </ol>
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
          <p>Surge pricing, route optimization, and safety features are below-the-line unless asked.</p>
          <section>
            <h3>Geofencing</h3>
            <ul>
              <li>Define virtual boundaries (airports, stadiums, city limits)</li>
              <li>When driver enters a geofence {'\u2192'} auto-queue for airport rides</li>
              <li>When rider requests from a geofence {'\u2192'} apply special pricing/rules</li>
              <li>H3 hexagons make geofence membership checks efficient</li>
            </ul>
          </section>
          <section>
            <h3>Ride Pooling (UberPool / Share)</h3>
            <ul>
              <li>Match multiple riders with similar routes</li>
              <li>Algorithm: For each new request, check if existing in-progress rides have a detour {'<'} 5 minutes</li>
              <li>Computationally expensive: requires real-time route comparison</li>
              <li>Riders get discounted fare; driver gets paid for the full route</li>
            </ul>
          </section>
          <section>
            <h3>Safety Features</h3>
            <ul>
              <li>Trip sharing: Rider shares trip status with trusted contacts</li>
              <li>Emergency button: Direct call to emergency services with live location</li>
              <li>Driver identity verification: Periodic selfie check</li>
              <li>Route deviation alerts: If driver deviates significantly from planned route</li>
            </ul>
          </section>
          <section>
            <h3>Analytics & Monitoring</h3>
            <ul>
              <li>Real-time dashboards: rides in progress, available drivers per city, surge heatmap</li>
              <li>Demand forecasting: ML model predicts demand per area per hour {'\u2192'} proactively incentivize drivers to position there</li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>FR/NFR and match flow overview (3 min)</li>
                <li>Geospatial indexing for driver lookup (7 min)</li>
                <li>WebSocket location updates at 3-5s cadence (6 min)</li>
                <li>Surge pricing as async supply/demand signal (5 min)</li>
                <li>ETA as cached route lookup (4 min)</li>
              </ul>
            </li>
              <li>Clarify the match flow: rider request → geospatial driver search → dispatch → trip tracking as distinct subsystems.</li>
              <li>Explain geospatial indexing (geohash, S2, or quadtree) for nearby-driver queries with Interview Patterns for read-heavy location data.</li>
              <li>Cover driver location updates via WebSocket at adaptive frequency — balance GPS accuracy against battery and bandwidth.</li>
              <li>Discuss surge pricing as a separate real-time supply/demand signal, not inline in the match path.</li>
              <li>Mention ETA calculation as a precomputed or ML-cached lookup decoupled from the dispatch critical path.</li>
              <li>Common pitfall: scanning all online drivers globally — geospatial partition by city/region is mandatory at scale.</li>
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
          <p>Your interviewer will push on spatial index choice and location update pattern. Walk through geohash vs S2 and state what you&apos;d pick for city-scale ride matching.</p>
          <section>
            <h3>Geospatial Index: QuadTree vs GeoHash vs H3 vs S2</h3>
            <p>Uber chose H3 because: hexagons tile uniformly (every neighbor is equidistant from center: circles approximate better with hexagons), multi-resolution (Res 9 for matching, Res 7 for surge zones), O(1) neighbor finding via h3.k_ring, and hierarchical containment for natural aggregation.</p>
          </section>
          <section>
            <h3>Why WebSocket for Driver Location (Not HTTP Polling)?</h3>
            <p>HTTP polling every 4 seconds wastes 120 GB/min for 2M drivers (4 KB overhead per poll). WebSocket uses ~100 bytes per update = 3 GB/min (40x less). WebSocket also enables real-time server-push for ride request delivery to drivers.</p>
          </section>
          <section>
            <h3>Matching Algorithm: Greedy vs Batch Optimization</h3>
            <p>Greedy assigns immediately to nearest driver {'\u2192'} lowest latency but globally suboptimal. Batch Optimization collects requests in a 5-second window and solves the assignment problem (Hungarian algorithm) {'\u2192'} globally optimal but higher latency. Uber's actual approach: hybrid: low demand uses greedy, high demand uses batch optimization with 2-second windows.</p>
          </section>
          <section>
            <h3>Why PostgreSQL for Trips (Not Cassandra/DynamoDB)?</h3>
            <p>Trips require ACID transactions (state machine transitions must be atomic), complex queries (JOINs, aggregations, window functions), foreign key relationships, and row-level locking for concurrent updates. PostgreSQL provides all of these. Cassandra has no transactions or JOINs. DynamoDB has limited transaction scope and query flexibility.</p>
          </section>
          <section>
            <h3>Surge Pricing: Ethical and Technical Considerations</h3>
            <p>Technically: demand/supply ratio per H3 cell, capped at 8x. Ethically: auto-cap at 1.0 during declared emergencies, show surge multiplier BEFORE booking, provide wait-time option for non-surge rides. Surge pricing is essential to incentivize drivers to high-demand areas and reduce demand to balance supply/demand.</p>
          </section>
          <section>
            <h3>Driver Location Update: Accuracy vs Battery Life vs Bandwidth</h3>
            <p>Every 4 seconds ({'\u2B50'} Uber's actual interval): good balance: position error ~10-40m, battery ~5% per hour, bandwidth 90 KB/hour. Adaptive approach: stationary (30s), slow moving (10s), normal (4s), in active ride (2s).</p>
          </section>
        </div>
      ),
    },
  ],
};
