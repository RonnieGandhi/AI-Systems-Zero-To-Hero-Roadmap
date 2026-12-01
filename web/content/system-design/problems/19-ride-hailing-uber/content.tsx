import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii, tripStateAscii } from "./ascii";

const capacityRows = [
  { metric: "Active drivers at any time", calculation: "Given (assumption documented in value)", value: "2M" },
  { metric: "Location updates / sec", calculation: "2M \u00f7 4s", value: "500K" },
  { metric: "Rides / day", calculation: "Given (assumption documented in value)", value: "20M" },
  { metric: "Rides / sec", calculation: "20M ÷ 86400", value: "~231 (peak 1,000)" },
  { metric: "Location update size", calculation: "Given (assumption documented in value)", value: "100 bytes" },
  { metric: "Raw location telemetry / day", calculation: "500K \u00d7 100B \u00d7 86400", value: "~4.3 TB" },
];

const ftRows = [
  { concern: "Matching service failure", solution: "Retry matching while rider UI displays looking for driver status until timeout" },
  { concern: "Location service lag", solution: "Locations older than 30 seconds are deprioritized, and drivers without telemetry for 60 seconds are marked unavailable and removed from active H3 availability sets" },
  { concern: "Payment failure", solution: "Retry using an idempotency key with fallback to asynchronous post trip settlement" },
  { concern: "Driver app crash", solution: "Trip state is persisted durably in PostgreSQL so drivers can reconnect and resume seamlessly" },
  { concern: "Network partition", solution: "Clients cache the last confirmed trip state. They may queue idempotent outbound intents when the current state allows them, and the server remains authoritative when those intents are reconciled after reconnect" },
  { concern: "Double matching", solution: "A short lived Redis NX lock reduces assignment contention, while a durable PostgreSQL conditional update is the authoritative guard against double assignment" },
];

const kafkaEventDesign = `topics:
  driver_location:
    partitions: 256 # Partition by driver_id to preserve per-driver ordering
    retention: 24h # Hot telemetry retention, archived to the data lake for long-term analytics
    replication_factor: 3
    min_insync_replicas: 2
    producers:
      - "Location Service (GPS ingest)"
    consumers:
      - "Trip Tracking Service"
      - "ETA Traffic Model (Flink speed aggregation)"
      - "Fraud and GPS Spoofing Detection"

  trip_events:
    partitions: 64 # Partition by trip_id
    retention: 7d # Compliance and dispute replay
    replication_factor: 3
    min_insync_replicas: 2
    producers:
      - "Ride Service through transactional outbox"
    consumers:
      - "Notification Service"
      - "Payment Service (triggered on COMPLETED)"
      - "Analytics Warehouse"
    idempotency_key: "(trip_id, transition, version)"

  payment_events:
    partitions: 32 # Partition by trip_id
    retention: 7d # Payment audit and replay
    replication_factor: 3
    min_insync_replicas: 2
    producers:
      - "Payment Service through transactional outbox (charge, refund, driver payout)"
    consumers:
      - "Ride Service (transitions COMPLETED to PAYMENT_DONE after confirmed settlement)"
      - "Finance General Ledger"

  push_notifications:
    partitions: 32
    producers:
      - "Notification Service"
    consumers:
      - "APNs and FCM dispatch workers"

execution_paths:
  sync_path: "Validate request, persist the trip row and outbox record in one PostgreSQL transaction, then return 201 Created"
  async_path: "Outbox publishing, location ingest streaming, surge recalculation, push notifications, and analytics pipelines"

reliability:
  event_delivery: "At-least-once delivery with idempotent consumers"
  outbox: "Prevents the PostgreSQL to Kafka dual-write gap for trip state events"`;

const commonApiErrors = buildApiErrors(["realtime"], []);
export const content: ProblemContent = {
  slug: "19-ride-hailing-uber",
  quickCard: {
    kind: "hld",
    archetype: "A location stream feeding a geo-indexed matching loop. H3 cell sets in Redis find candidates and a PostgreSQL compare and set owns assignment.",
    decisions: [
      { choice: "H3 hexagonal cells at resolution 9 held in Redis sets", why: "Hexagons give uniform neighbors, so a k-ring around the pickup cell bounds the search. Each ping moves the driver between cell sets." },
      { choice: "Redis NX lock as a gate, PostgreSQL compare and set as authority", why: "Redis cuts contention, but a conditional update plus a unique active-driver index stops any driver owning two trips." },
      { choice: "WebSocket location stream with session ID and sequence number", why: "A Lua script rejects stale sessions and older sequences, so delayed packets cannot move a driver backward." },
      { choice: "Rank candidates by routing ETA, not straight-line distance", why: "OSRM or Valhalla on a road graph with Flink traffic multipliers, cached per cell pair for 60 seconds." },
      { choice: "Batch min-cost bipartite matching as the fallback", why: "After three failed k-ring expansions, hold requests for a 5 second window and match globally instead of greedy nearest." },
    ],
    numbers: [
      { label: "online drivers", value: "2M" },
      { label: "location updates per second", value: "500K" },
      { label: "completed rides per day", value: "20M" },
      { label: "initial dispatch offer p99", value: "< 5 sec" },
    ],
    failures: [
      { what: "GPS spoofing floods a surge zone with fake drivers", fix: "Velocity sanity checks, on-device IMU cross-validation, shadow-banning spoofed accounts, and excluding them from surge calculations." },
      { what: "Drivers stay BUSY after a matching deadlock", fix: "Reaper jobs reset drivers stuck BUSY beyond 2 hours with no active trip, with ops dashboards for manual lock release." },
      { what: "Surge multiplier stays at 3x after the event ends", fix: "A 5 minute TTL on surge keys expires them unrefreshed, plus a manual zone reset and a Flink lag fix." },
    ],
    followUps: [
      "How do you stop one driver being offered two trips across app servers?",
      "How does matching change when 5K requests arrive at once?",
      "How would you shard by city and keep trip data inside its region?",
    ],
  },
  stars: 4,
  category: "geo-location",
  difficulty: "medium",
  companies: ["Uber", "Lyft", "Grab", "Didi", "Google"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["31-system-design-interview-patterns", "09-sharding-and-partitioning", "03-network-protocols-http-grpc-websocket-dns", "12-caching-patterns-and-invalidation", "41-geospatial-indexing-geohash-quadtree-and-s2"],
  seniorDepth: {
    "slug": "19-ride-hailing-uber",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "The geo plus real time matching problem. Master S2 and H3 indexing, the supply and demand dispatch loop, the ETA routing engine, surge pricing inputs, and the trip state machine with idempotent transitions.",
      "arch50": "Scale to driver location streaming at 1M updates per second, batch matching optimization, and real time fraud or GPS spoofing detection.",
      "arch75": "Staff level: multi city failover, marketplace fairness to prevent driver starvation, and dynamic surge pricing controls that maintain supply equilibrium without triggering anti-gouging backlash."
    },
    "preamble": {
      "prompt": "Design a ride hailing platform like Uber. Riders request trips, nearby drivers are matched, drivers navigate to pickup and dropoff. Support real time ETAs, dynamic pricing (surge), and trip lifecycle from request to payment.",
      "clarifyingQuestions": [
        {
          "question": "What scale is expected per city in terms of riders, drivers, and concurrent active trips?",
          "why": "A metropolitan scale like New York City requires handling 100K concurrent trips and 50K online drivers, which directly determines location update throughput and matching service QPS."
        },
        {
          "question": "What matching strategy should we adopt: immediate greedy nearest driver assignment or batch optimized dispatch?",
          "why": "Greedy nearest driver matching typically requires logarithmic index navigation followed by candidate processing. Batch matching using the Hungarian or min-cost bipartite flow algorithm provides global optimization across candidates but introduces 2 to 5 seconds of buffering latency, making it useful for scheduled rides or dense event exits."
        },
        {
          "question": "How should surge pricing be presented: as a dynamic real time multiplier or an upfront guaranteed fare quote?",
          "why": "Upfront pricing requires forecasting supply and demand through the estimated dropoff time, whereas a dynamic multiplier is simpler to compute but creates unpredictable fare surges for riders."
        },
        {
          "question": "How should trip state consistency be maintained if a driver application crashes mid-trip?",
          "why": "The state machine must remain server authoritative, allowing clients to re-synchronize upon reconnecting through idempotent state transitions."
        }
      ],
      "inScope": [
        "Driver location ingestion and geospatial indexing",
        "Supply and demand matching and dispatch",
        "ETA calculation for pickup and trip duration",
        "Dynamic surge pricing based on localized supply and demand ratios",
        "Trip state machine management and payment trigger integration"
      ],
      "outOfScope": [
        "Payment provider internals, settlement ledger design, and provider-specific reconciliation",
        "In-app navigation map rendering",
        "Driver onboarding and background checks",
        "Food delivery multi-stop orders"
      ],
      "assumptions": [
        "Global platform scale: 2M concurrent online drivers and 20M completed rides daily",
        "Example metropolitan area (NYC-scale): approximately 50K online drivers and 500K DAU riders",
        "Driver location telemetry updates every 4 seconds when online",
        "Matching SLA: present dispatch offer to driver within 5 seconds of ride request",
        "99.95% availability target for active trip tracking"
      ]
    },
    "probes": [
      {
        "question": "How do S2 and H3 compare for driver location indexing, and which is preferable for ride hailing?",
        "answer": "Both partition the Earth into hierarchical cells. Google's S2 uses spherical geometry with a cubic projection across 30 levels, while Uber's H3 uses a hierarchical hexagonal grid that provides more uniform local neighborhoods for proximity queries. H3 is a strong fit for ride hailing because its cells provide predictable neighbor expansion with less boundary distortion than a square grid. In practice, the system maps each H3 cell to a Redis set containing driver IDs. For queries, the matching engine expands a fixed k-ring around the pickup cell at resolution 9, using 19 cells for a k = 2 example, merges the candidate sets, and filters by availability and rating. On each location ping, the service moves the driver between the previous and new H3 cell sets while updating the latest timestamp and sequence. Older sequence values and timestamps are ignored so delayed packets cannot move a driver backward. For a fixed k, neighbor expansion is bounded, while candidate filtering remains proportional to the returned driver set. Resolution 8 (around 531-meter edges) is used for highway tracking, whereas resolution 9 serves dense urban matching.",
        "level": "senior"
      },
      {
        "question": "Walk through the dispatch flow when a rider requests a trip.",
        "answer": "First, the rider issues POST /rides, and the Ride Service creates a trip record in the REQUESTED state with pickup and dropoff coordinates. Second, the Matching Service starts with a bounded search radius and expands it as needed up to a configured maximum. At resolution 9, each radius maps to the required H3 k-ring. Candidates are then filtered to drivers who are ONLINE, not currently assigned, match the vehicle type, and meet minimum rating thresholds. Third, candidate drivers are ranked by real time travel ETA from the routing engine rather than straight line distance, combined with their historical acceptance rate score. Fourth, the system pushes an offer to the highest ranked candidate over WebSocket, with push notification as a fallback, and starts a 15 second acceptance window. Fifth, if the driver accepts, the service uses the Redis lock as a contention guard and then performs an authoritative PostgreSQL compare and set that claims the trip and driver together. A conditional update or unique active driver constraint prevents two trips from owning the same driver. Sixth, if the driver declines or the offer times out, the engine advances to the next candidate or expands the k-ring radius. Seventh, the Ride Service records the MATCHED transition in the outbox, and the published trip event triggers notifications and downstream ETA updates. The accept endpoint uses an idempotency key so retries return the original assignment rather than creating another one.",
        "level": "senior"
      },
      {
        "question": "How does the ETA service handle high throughput under heavy dispatch load?",
        "answer": "The system computes routing travel times over a pre partitioned road graph using OSRM or Valhalla rather than Euclidean distance. On the hot path, the service snaps pickup and dropoff coordinates to the nearest road graph nodes, executes an A* or contraction hierarchies query within 5 to 20 milliseconds across a metropolitan area, and applies traffic multipliers derived from aggregated driver speed telemetry in Apache Flink. Calculated ETAs are cached for origin and destination cell pairs with a 60 second time to live. Under peak loads of 10K match queries per second, an 80% cache hit rate reduces graph traversal load to 2K queries per second. That is an illustrative sizing target for the routing cluster, not a universal capacity guarantee. At staff scale, machine learning models such as DeepETA blend historical patterns with live telemetry and fall back to the static routing matrix if the model exceeds its latency budget.",
        "level": "staff"
      },
      {
        "question": "Explain how surge pricing calculates multipliers, updates state, and manages rider expectations.",
        "answer": "Surge pricing is calculated as a function of the localized supply-to-demand ratio within a defined geofence or H3 cell cluster. Demand represents active trip requests per minute in the zone, while supply reflects available online drivers within the same window. When the demand-to-supply ratio exceeds 1.5, the multiplier engages through increments such as 1.2x, 1.5x, and 2.0x up to a configured safety cap. The Surge Service recalculates these multipliers every 30 seconds by evaluating Redis rolling counters, publishing updated coefficients directly to the matching engine. For riders, upfront pricing locks the quoted surge multiplier for a two-minute window to provide price certainty. The ride record stores the quote expiry so later retries use the original quote while it remains valid. Driver payouts are computed as base fare multiplied by the surge factor and driver revenue share (typically 75% to 80%). Anti-gouging policies enforce an upper ceiling and mandate gradual ramping rather than abrupt step jumps. In addition, real time surge heatmaps in the rider and driver apps encourage supply rebalancing as idle drivers reposition into high demand zones.",
        "level": "senior"
      },
      {
        "question": "What states comprise the trip lifecycle, and what triggers transitions between them?",
        "answer": "The state machine manages the progression across REQUESTED, MATCHED, DRIVER_EN_ROUTE, ARRIVED, IN_TRIP, COMPLETED, and PAYMENT_DONE. CANCELLED is available as a terminal branch. Transitions are strictly server authoritative, with client applications mirroring verified state. The transition from REQUESTED to MATCHED occurs when a driver accepts via compare-and-swap verification. Moving from MATCHED to DRIVER_EN_ROUTE happens automatically upon successful assignment. DRIVER_EN_ROUTE transitions to ARRIVED when driver GPS coordinates enter within 100 meters of the pickup point accompanied by manual confirmation. ARRIVED moves to IN_TRIP when the rider boards and confirms pickup. If the rider does not board within the configured wait period, the system follows the no-show or cancellation policy rather than automatically starting the trip. IN_TRIP advances to COMPLETED when the driver ends the ride at the dropoff destination. COMPLETED transitions to PAYMENT_DONE once the payment service confirms asynchronous settlement. Cancellations can occur from REQUESTED, MATCHED, or DRIVER_EN_ROUTE states with fee rules tailored to elapsed time. Every transition records an outbox event with an idempotency key structured as (trip_id, transition, version). Kafka consumers process events at least once and use that key to make downstream effects idempotent, while crashed client apps synchronize against the server authoritative trip state after reconnecting.",
        "level": "senior"
      },
      {
        "question": "What strategy prevents a rider from waiting indefinitely if numerous drivers reject the offer?",
        "answer": "When initial candidates reject or time out, the matching engine expands the k-ring across bounded passes, for example from k = 2 to k = 3 and then k = 4, while respecting the configured maximum geographic radius. If the request remains unfulfilled after three bounded expansion passes or the configured dispatch timeout, for example around 30 seconds, the engine transitions the zone into batch matching mode. In this mode, the system holds incoming requests for a 5 second collection window and executes min-cost bipartite matching across all pending riders and available drivers within the cluster. The rider application receives an updated status notification indicating extended dispatch alongside an option to cancel. Concurrently, localized surge pricing automatically increments to attract surrounding drivers into the cell. As a safeguard, unassigned requests enter a prioritized queue with dynamic ETA-to-match updates and push notifications when a unit becomes available. System health monitors track p99 match latency, raising operational alerts if the success rate dips below 90% within 60 seconds. To prevent driver starvation, the ranking engine rotates offers using weighted round-robin policies based on recent ride counts rather than repeatedly assigning the identical nearest vehicle.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Single-city MVP",
        "description": "Monolithic backend utilizing PostGIS for driver location indexing via ST_DWithin spatial queries. Simple nearest-driver greedy matching with fixed distance pricing and trip states stored in PostgreSQL. Driver location updates are polled over HTTP at 10-second intervals.",
        "components": [
          "Monolith",
          "PostGIS",
          "PostgreSQL trip store",
          "Greedy matching",
          "Fixed pricing"
        ],
        "trigger": "PostGIS nearby query p99 exceeds 500ms at 5K drivers, pushing match timeout rates above 15%"
      },
      {
        "phase": "Phase 2: Real-time geospatial indexing",
        "description": "H3 hexagonal cell index maintained in Redis memory with continuous WebSocket location streaming at 4-second intervals. Dedicated Matching and ETA microservices communicate through Kafka trip event streams. Dynamic surge pricing calculates supply and demand per zone, and push dispatch sends offers directly to drivers.",
        "components": [
          "H3 + Redis geo index",
          "WebSocket ingest",
          "ETA graph service",
          "Surge service",
          "Kafka events"
        ],
        "trigger": "Surge pricing required during peak hours while relational databases fail to sustain 12K location updates per second"
      },
      {
        "phase": "Phase 3: Multi-city platform with batch matching",
        "description": "Geographically sharded matching clusters isolate individual metropolitan areas. Machine learning models improve ETA accuracy, and batch matching optimizes high demand events. Trip data remains authoritative in the city region, while regional replicas support tracking reads and recovery. Predictive demand models guide proactive driver repositioning.",
        "components": [
          "City sharding",
          "ML ETA",
          "Batch matching",
          "Demand forecasting",
          "Multi-region trip store"
        ],
        "trigger": "Cross-city trip data residency mandates emerge alongside stadium event surges generating 5K simultaneous trip requests"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Initial dispatch offer p99",
          "target": "< 5 sec",
          "rationale": "Gets the first viable driver offer onto the dispatch path quickly. Later acceptance or reassignment can take longer."
        },
        {
          "metric": "ETA accuracy p90",
          "target": "± 2 min",
          "rationale": "Maintains rider trust and upfront pricing accuracy"
        },
        {
          "metric": "Active trip tracking availability",
          "target": "99.95%",
          "rationale": "Crucial for passenger safety, navigation, and regulatory compliance. This is a separate tracking SLO from the 99.99% core API availability target"
        },
        {
          "metric": "Location ingest lag p99",
          "target": "< 2 sec",
          "rationale": "Low processing delay keeps fresh telemetry available to matching, while a separate 30 second freshness rule handles stale driver positions"
        }
      ],
      "incidents": [
        {
          "scenario": "GPS spoofing with simulated drivers flooding a surge zone",
          "detection": "Driver counts in a localized cell jump tenfold without corresponding trip completions, accompanied by impossible movement speeds in telemetry streams.",
          "mitigation": "Enforce velocity sanity checks, cross-validate inertial measurement unit (IMU) data on device, shadow-ban spoofed accounts, and exclude suspicious nodes from surge calculations."
        },
        {
          "scenario": "Matching service deadlock where available drivers remain stuck in BUSY status",
          "detection": "Available driver count drops near zero while trip completion events fail to release driver status in Redis.",
          "mitigation": "Deploy automated reaper background jobs to reset drivers stuck in BUSY status beyond 2 hours without an active trip, patch state transition bugs, and expose operational dashboards for manual lock release."
        },
        {
          "scenario": "Surge multiplier stuck at 3x after event ends",
          "detection": "Rider complaints rise as surge counters fail to decay, showing balanced supply and demand ratios while pricing multipliers remain elevated at 3x.",
          "mitigation": "Enforce strict TTL expiration on surge keys to auto-expire after 5 minutes without active refresh, provide manual zone reset controls in the ops console, and resolve Apache Flink aggregation streaming lag."
        }
      ],
      "costDrivers": [
        "Location telemetry ingestion: 2M drivers streaming 0.25 updates per second at 100 bytes generates approximately 180 GB per hour in Kafka. Retaining 24 hours of hot telemetry keeps broker storage manageable while cold analytics data streams to the data lake.",
        "Routing graph queries: Routing cache hit ratio is the primary operational cost lever, where every 10% drop in cache hits introduces approximately 1K additional queries per second to the routing engine cluster.",
        "Push notifications for driver dispatch: around 500K daily push fallback offers at $0.001 per push are a minor operational cost compared with driver incentive subsidies."
      ],
      "multiRegion": "Each metropolitan area operates as an independent shard with natural geographic isolation. Trip records remain within the local region to comply with data residency regulations. Ride requests route to the region serving the pickup location, while cross-region reads are limited to workloads that are permitted by data residency rules. Read-heavy ETA caches use multi region replication, whereas trip matching executes within a single region per request to prevent distributed locking overhead."
    }
  },
  title: "Design a Ride-Hailing Service (Uber)",
  order: 19,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Start by asking your interviewer about rider booking, driver matching, real time tracking, and fare estimation. Surge pricing and payments are typical follow-ups once the core match flow is clear.
          </p>
          <ul>
            <li><strong>Rider</strong>: Request a ride by specifying pickup and dropoff locations</li>
            <li><strong>Driver</strong>: Toggle online or offline availability, accept or decline ride offers, and navigate to pickup points</li>
            <li><strong>Matching</strong>: Match riders with nearby available drivers in real time</li>
            <li><strong>ETA Calculation</strong>: Provide estimated arrival times for pickup and total trip duration</li>
            <li><strong>Dynamic Pricing</strong>: Adjust fares dynamically through surge multipliers based on localized supply and demand</li>
            <li><strong>Real-time Tracking</strong>: Stream live GPS locations simultaneously to both rider and driver maps</li>
            <li><strong>Trip Lifecycle</strong>: Manage the complete state progression through request, match, pickup, in-trip transit, dropoff, payment, and rating</li>
            <li><strong>Payment Integration</strong>: Trigger rider charge and driver payout workflows under the platform commission model. Payment provider internals and settlement ledger design are covered separately.</li>
            <li><strong>Ratings and Reviews</strong>: Enable mutual ratings between riders and drivers following trip completion</li>
            <li><strong>Ride History</strong>: Allow riders and drivers to review past routes, trip summaries, and itemized receipts</li>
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
          <p>
            Interviewers focus heavily on matching latency and location update frequency. The geospatial index is the architectural centerpiece, so establish its design early before drawing service boxes.
          </p>
          <ul>
            <li><strong>Low Latency</strong>: Present the initial dispatch offer to a driver within 5 seconds</li>
            <li><strong>High Availability</strong>: Achieve 99.99% uptime because service outages leave passengers and drivers stranded</li>
            <li><strong>Real-Time Streaming</strong>: Ingest GPS coordinates every 3 to 5 seconds from all active online drivers</li>
            <li><strong>Massive Scalability</strong>: Support 100M+ registered riders, 5M+ registered drivers, and 20M+ completed trips daily</li>
            <li><strong>Strict Matching Consistency</strong>: Enforce atomic one-to-one driver assignment so two riders cannot claim the same driver</li>
            <li><strong>Geographic Distribution</strong>: Partition infrastructure cleanly across multiple cities and regional markets</li>
            <li><strong>Fault Tolerance</strong>: Ensure matched trip state is durably persisted and cannot be lost during process restarts</li>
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
          <p>
            Calculate throughput and storage requirements before selecting a geospatial indexing strategy. Concurrent driver counts, location update frequency, and index memory footprints determine whether QuadTree, S2, or H3 best fits the architecture.
          </p>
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
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In an interview, draw the core dispatch flow first: rider request, geospatial driver lookup, atomic assignment, and live tracking.</p>
          </div>
          <p>
            Walk through the architecture along the trip lifecycle. Drivers stream GPS updates into an in memory geospatial index over persistent WebSocket connections.
            When a rider requests a trip, the Matching Service queries nearby available drivers from the geospatial index and assigns one atomically using a short lived Redis contention lock followed by an authoritative PostgreSQL conditional update. The service also coordinates live location streaming between rider and driver.
            ETA remains a bounded synchronous dependency for candidate ranking, so cached route results and routing fallbacks protect the low latency dispatch path. Surge pricing runs asynchronously and does not block assignment.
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
            <h3>Location Service: Handling 500K Location Updates/Sec</h3>
            <p>Half a million location updates per second require a purpose built geospatial index rather than relational database scans.</p>
            <p><strong>Ingestion Architecture</strong>: Driver mobile applications transmit GPS coordinates every 4 seconds over persistent WebSocket connections. Each WebSocket connection receives a server assigned session ID, which is registered in Redis before location updates begin. Each update includes that session ID, a monotonic sequence number, and a timestamp. The Location Service rejects updates from stale sessions or older sequence values, then updates the in memory geospatial index. Concurrently, it publishes telemetry records to the Kafka driver-location topic for downstream analytics, trip tracking, and speed profiling.</p>
            <p><strong>Geospatial Indexing Alternatives</strong>:</p>
            <ul>
              <li><strong>GeoHash with Redis</strong>: Encodes latitude and longitude into hierarchical string prefixes where proximate points share common prefixes. While straightforward, Redis single-threaded write bottlenecks make sustaining 500K location updates per second difficult without extensive manual sharding.</li>
              <li><strong>QuadTree</strong>: Recursively partitions two-dimensional space into four quadrants where each leaf node bounds at most ~100 drivers. The driver payload alone would require about 128 MB at 64 bytes per driver, before accounting for tree nodes and other index overhead. The structure can then be naturally sharded along metropolitan boundaries.</li>
              <li><strong>Google S2 Geometry</strong>: Projects the spherical Earth onto the faces of an enclosing cube using hierarchical Hilbert curve space-filling cells across 30 levels, with each cell referenced by a 64-bit integer identifier.</li>
              <li><strong>Uber H3 Hexagonal Grid</strong>: H3 provides 16 hierarchical resolutions. Resolution 9 has an average cell area of about 0.105 km&sup2; with edges of about 201 meters, and resolution 7 (used for surge zones) has about 5.16 km&sup2; with edges of about 1.41 km. Its hexagonal layout gives more uniform local neighborhoods than a square grid, which makes radial k-ring expansion predictable. For a fixed k, neighbor expansion is bounded, while filtering remains proportional to the returned driver set.</li>
            </ul>
          </section>
          <section>
            <h3>Matching Service: The Core Algorithm</h3>
            <p>Matching combines real time geospatial candidate retrieval with atomic assignment locks to prevent double booking drivers.</p>
            <ol>
              <li>The rider initiates a booking request specifying pickup and dropoff coordinates.</li>
              <li>The engine starts with a bounded search radius and expands it as needed, up to a configured maximum such as 5 km. At resolution 9, the service converts each radius into the required k-ring and then applies exact distance filtering rather than assuming that a single ring covers the full area.</li>
              <li>The service filters candidates by status, vehicle category, and minimum rating, then ranks them using road network ETA, traffic conditions, and driver acceptance scores.</li>
              <li>The system pushes a dispatch offer to the top-ranked candidate over WebSocket or push notification, initiating a 15-second response countdown.</li>
              <li>If the driver accepts, the service performs an atomic state transition and assigns the driver. If the driver declines or times out, the engine advances to the next candidate or expands the search radius.</li>
            </ol>
            <p><strong>Batch matching fallback</strong>: When sequential k-ring expansion fails after three attempts in high contention areas, the system holds incoming requests for a 5 second collection window and executes min-cost bipartite matching across drivers and pending requests in the H3 cell, substantially improving fulfillment rates without blocking standard dispatches.</p>
            <p><strong>Assignment Concurrency</strong>: To reduce contention when two riders target the same driver, the service acquires a short lived Redis lock. The lock is not the source of truth. Final ownership is established by the PostgreSQL compare and set plus the unique active driver constraint:</p>
            <CodeBlock language="redis" code={"SET driver:lock:drv_9821a trip_4b2190e NX EX 30"} />
          </section>
          <section>
            <h3>Pricing Service: Surge Pricing</h3>
            <p>Surge pricing dynamically balances localized supply and demand while operating asynchronously off the critical dispatch path.</p>
            <p>The system partitions metropolitan areas into H3 hexagonal clusters (typically resolution 7). Within each cell, the Pricing Service tracks ride requests as demand and available drivers as supply over rolling time windows. When the demand-to-supply ratio rises above 1.5, a dynamic surge multiplier engages up to a configured ceiling of 8x. Multipliers are recalculated every 30 seconds and cached in Redis.</p>
            <p><strong>Fare Calculation Formula</strong>: The total fare is computed by taking base fare, adding elapsed duration multiplied by per-minute rates, distance multiplied by per-mile rates, applicable tolls, and booking fees, and then applying the localized surge multiplier, floored at the minimum ride fare.</p>
          </section>
          <section>
            <h3>Map and Route Service for ETA</h3>
            <p>Estimated time of arrival feeds candidate ranking and rider tracking, relying on precomputed routing graphs and cached segment traversals where possible.</p>
            <p>The routing architecture operates independently from pricing calculations. Matching and Pricing services both query its APIs, but cached lookups ensure routing computations do not impede dispatch latency.</p>
            <ul>
              <li><strong>Routing Engine</strong>: Employs Open Source Routing Machine (OSRM), Valhalla, or custom contraction hierarchies over OpenStreetMap road networks.</li>
              <li><strong>Pickup ETA</strong>: Determines driving time from candidate driver coordinates to the rider pickup point using road network topology rather than Euclidean distances.</li>
              <li><strong>Real-Time Traffic Adjustments</strong>: Aggregates driver speed telemetry from Kafka across road segments in Apache Flink to dynamically update segment speed multipliers.</li>
              <li><strong>Trip ETA</strong>: Calculates travel duration from pickup to dropoff accounting for live congestion, caching origin-destination cell pairs with a 60-second time to live.</li>
            </ul>
          </section>
          <section>
            <h3>Ride Service: Trip State Machine</h3>
            <p>The trip state machine persists authoritative transitions so matched rides survive service restarts and client network disconnects.</p>
            <p>The service orchestrates transitions across REQUESTED, MATCHED, DRIVER_EN_ROUTE, ARRIVED, IN_TRIP, COMPLETED, and PAYMENT_DONE states, with cancellation paths supported from early phases under applicable cancellation fee policies. Driver assignment is stored with the trip transition so the durable record remains the authority. Every state transition executes as an atomic PostgreSQL transaction with optimistic locking and records its Kafka event in the same transaction through the outbox. The outbox publisher delivers those events to the trip-events topic, and consumers process them idempotently. The PAYMENT_DONE transition is driven by a confirmed payment event, and client applications always resynchronize against the server authoritative state after reconnecting.</p>
            <AsciiDiagram diagram={tripStateAscii} />
          </section>
          <section>
            <h3>Payment Service</h3>
            <p>Payment integration handles post trip charging and driver payout workflows while the payment provider internals, settlement ledger, and provider-specific reconciliation remain separate. Idempotency keys and transactional outbox patterns prevent duplicate charges during network retries and payment gateway handshakes.</p>
            <ul>
              <li><strong>Trip Completion Trigger</strong>: Activates asynchronously when the Ride Service emits a COMPLETED event.</li>
              <li><strong>Final Fare Auditing</strong>: Reconciles recorded GPS mileage, actual elapsed trip duration, dynamic surge multiplier, bridge tolls, and booking fees.</li>
              <li><strong>Cardholder Processing</strong>: Submits charges to payment service providers (PSPs) using an operation scoped idempotency key such as trip_id plus charge attempt to prevent double billing while allowing separate refund or payout operations.</li>
              <li><strong>Driver Disbursement</strong>: Aggregates driver net earnings after platform commission and schedules weekly automated clearing house (ACH) payouts.</li>
              <li><strong>Fare Splitting</strong>: Divides trip totals across multiple participating riders when split fare requests are authorized.</li>
            </ul>
          </section>
          <section>
            <h3>Notification Service</h3>
            <p>Channel adapters isolate provider-specific dispatch logic across Apple Push Notification service (APNs), Firebase Cloud Messaging (FCM), and SMS fallbacks.</p>
            <ul>
              <li><strong>Lifecycle Notifications</strong>: Consumes Kafka trip-events and delivers push alerts for driver arrival, trip initiation, and payment receipts.</li>
              <li><strong>Continuous Tracking Stream</strong>: Active vehicle movement updates during DRIVER_EN_ROUTE and IN_TRIP flow over persistent WebSocket channels rather than push notifications.</li>
            </ul>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>The distributed event bus decouples core producers from downstream consumers and buffers high volume telemetry spikes during peak hours.</p>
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
            <h3>Domain Types</h3>
            <CodeBlock language="typescript" code={`export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface RequestRideRequest {
  pickup: GeoPoint;
  dropoff: GeoPoint;
  rideType: "UberX" | "Comfort" | "XL";
}

export interface AcceptRideRequest {
  acceptedAt: string;
}

export interface LocationUpdate {
  lat: number;
  lng: number;
  heading: number;
  speedMph: number;
  timestamp: string;
  sequence: number;
  sessionId: string;
}`} />
          </section>
          <section>
            <h3>Request Ride</h3>
            <p>Request ride, driver acceptance or decline, cancellation, live location update, and ride status endpoints cover the primary trip lifecycle. Rider and driver identities are derived from authenticated sessions rather than trusted from request bodies. Ride creation also accepts an idempotency key so network retries do not create duplicate trips.</p>
            <CodeBlock language="http" code={"POST /api/v1/rides HTTP/1.1\nAuthorization: Bearer <rider_token>\nContent-Type: application/json\nIdempotency-Key: idemp_request_ride_4b2190e\n\n{\n  \"pickup\": {\n    \"lat\": 37.7749,\n    \"lng\": -122.4194,\n    \"address\": \"55 Music Concourse Dr, San Francisco, CA\"\n  },\n  \"dropoff\": {\n    \"lat\": 37.7849,\n    \"lng\": -122.4094,\n    \"address\": \"100 Market St, San Francisco, CA\"\n  },\n  \"ride_type\": \"UberX\"\n}\n\n// HTTP/1.1 201 Created\n{\n  \"trip_id\": \"trip_4b2190e\",\n  \"status\": \"requested\",\n  \"estimated_fare\": {\n    \"min\": 12.50,\n    \"max\": 16.00,\n    \"surge\": 1.20\n  },\n  \"estimated_pickup_eta\": \"4 min\"\n}"} />
          </section>
          <section>
            <h3>Driver Accept or Decline</h3>
            <CodeBlock language="http" code={"POST /api/v1/rides/trip_4b2190e/accept HTTP/1.1\nAuthorization: Bearer <driver_token>\nContent-Type: application/json\nIdempotency-Key: idemp_accept_trip_4b2190e\n\n{\n  \"accepted_at\": \"2026-09-05T19:00:00Z\"\n}\n\nPOST /api/v1/rides/trip_4b2190e/decline HTTP/1.1\nAuthorization: Bearer <driver_token>\nContent-Type: application/json\n\n{\n  \"reason\": \"too_far\"\n}"} />
          </section>
          <section>
            <h3>Cancel Ride</h3>
            <CodeBlock language="http" code={"POST /api/v1/rides/trip_4b2190e/cancel HTTP/1.1\nAuthorization: Bearer <user_token>\nContent-Type: application/json\nIdempotency-Key: idemp_cancel_trip_4b2190e\n\n{\n  \"reason\": \"rider_changed_plans\"\n}"} />
          </section>
          <section>
            <h3>Update Driver Location over WebSocket</h3>
            <CodeBlock language="json" code={"{\n  \"type\": \"location_update\",\n  \"lat\": 37.7752,\n  \"lng\": -122.4190,\n  \"heading\": 45,\n  \"speed_mph\": 25,\n  \"timestamp\": \"2026-09-05T19:00:00Z\",\n  \"sequence\": 981203\n}"} />
          </section>
          <section>
            <h3>Get Ride Status</h3>
            <CodeBlock language="http" code={"GET /api/v1/rides/trip_4b2190e HTTP/1.1\n\n// HTTP/1.1 200 OK\n{\n  \"trip_id\": \"trip_4b2190e\",\n  \"status\": \"in_trip\",\n  \"driver\": {\n    \"driver_id\": \"drv_9821a\",\n    \"name\": \"Sarah T.\",\n    \"vehicle\": \"Silver Toyota Prius (7XYZ123)\",\n    \"rating\": 4.92,\n    \"current_location\": {\n      \"lat\": 37.7780,\n      \"lng\": -122.4150\n    }\n  },\n  \"pickup\": {\n    \"lat\": 37.7749,\n    \"lng\": -122.4194\n  },\n  \"dropoff\": {\n    \"lat\": 37.7849,\n    \"lng\": -122.4094\n  },\n  \"eta_to_dropoff\": \"12 min\"\n}"} />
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
          <p>Relational persistence supports financial auditability and transactional trip state. In memory structures support geospatial indexes, while the transactional outbox and Kafka provide durable event delivery.</p>
          <section>
            <h3>PostgreSQL: Trips (ACID Required for Financial Auditing)</h3>
            <CodeBlock language="sql" code={"CREATE TABLE trips (\n    trip_id          UUID PRIMARY KEY,\n    rider_id         UUID NOT NULL,\n    driver_id        UUID,\n    status           VARCHAR(32) NOT NULL,\n    ride_type        VARCHAR(20) NOT NULL,\n    pickup_lat       DECIMAL(10,7) NOT NULL,\n    pickup_lng       DECIMAL(10,7) NOT NULL,\n    dropoff_lat      DECIMAL(10,7) NOT NULL,\n    dropoff_lng      DECIMAL(10,7) NOT NULL,\n    pickup_address   TEXT,\n    dropoff_address  TEXT,\n    surge_multiplier DECIMAL(3,2) DEFAULT 1.00,\n    estimated_fare   DECIMAL(10,2),\n    actual_fare      DECIMAL(10,2),\n    distance_miles   DECIMAL(8,2),\n    duration_minutes DECIMAL(8,2),\n    started_at       TIMESTAMP WITH TIME ZONE,\n    completed_at     TIMESTAMP WITH TIME ZONE,\n    version          BIGINT NOT NULL DEFAULT 0,\n    idempotency_key   VARCHAR(128) NOT NULL,\n    created_at       TIMESTAMP WITH TIME ZONE DEFAULT NOW()\n);\n\nCREATE UNIQUE INDEX idx_trips_idempotency ON trips (rider_id, idempotency_key);\nCREATE INDEX idx_trips_rider ON trips (rider_id, created_at DESC);\nCREATE INDEX idx_trips_driver ON trips (driver_id, created_at DESC);\nCREATE UNIQUE INDEX idx_active_driver_assignment ON trips (driver_id)\n    WHERE driver_id IS NOT NULL\n      AND status IN (\'MATCHED\', \'DRIVER_EN_ROUTE\', \'ARRIVED\', \'IN_TRIP\');"} />
          </section>
          <section>
            <h3>PostgreSQL: Transactional Outbox</h3>
            <p>The Ride Service writes the trip state change and its outbox event in the same PostgreSQL transaction.</p>
            <CodeBlock language="sql" code={"CREATE TABLE trip_outbox (\n    event_id      UUID PRIMARY KEY,\n    trip_id       UUID NOT NULL,\n    event_type    VARCHAR(64) NOT NULL,\n    version       BIGINT NOT NULL,\n    payload       JSONB NOT NULL,\n    created_at    TIMESTAMP WITH TIME ZONE DEFAULT NOW(),\n    published_at  TIMESTAMP WITH TIME ZONE\n);"} />
            <p>A publisher retries unpublished rows until Kafka acknowledges the event. Downstream consumers remain idempotent because delivery is at least once.</p>
          </section>
          <section>
            <h3>Redis: Driver Availability and Spatial State</h3>
            <CodeBlock language="redis" code={"# H3 cell membership for available drivers\nSADD drivers:h3:r9:8928308280fffff \"driver_9821\"\n\n# Driver real time telemetry state\nHSET driver:state:driver_9821 status \"available\" trip_id \"\" h3_cell \"8928308280fffff\" lat 37.7749 lng -122.4194 heading 45 sequence 981203 updated_at 1710320000\n\n# Surge pricing multiplier (TTL: 60s, refreshed every 30s)\nSET surge:sf:8828308281fffff \"1.5\" EX 60\n\n# Redis lock reduces assignment contention (TTL: 30s)\nSET driver:lock:driver_9821 \"trip_7102\" NX EX 30"} />
            <p>The location update script checks the server assigned session ID and sequence number before changing state. A new WebSocket connection registers a new session ID before updates begin, so delayed packets from an older connection are rejected. The script updates the driver's current coordinates even when the driver is busy, but only maintains H3 availability set membership while the driver status is available.</p>
            <CodeBlock language="lua" code={"local active_session = redis.call('HGET', KEYS[3], 'session_id') or ''\nif active_session ~= ARGV[5] then return 0 end\n\nlocal current = tonumber(redis.call('HGET', KEYS[3], 'sequence') or '-1')\nif tonumber(ARGV[3]) <= current then return 0 end\n\nlocal old_cell = redis.call('HGET', KEYS[3], 'h3_cell') or ''\nlocal status = redis.call('HGET', KEYS[3], 'status') or 'unavailable'\n\nif status == 'available' then\n  if old_cell ~= '' then\n    redis.call('SREM', KEYS[1], ARGV[1])\n  end\n  redis.call('SADD', KEYS[2], ARGV[1])\nend\n\nredis.call('HSET', KEYS[3],\n  'h3_cell', ARGV[2],\n  'sequence', ARGV[3],\n  'updated_at', ARGV[4],\n  'lat', ARGV[6],\n  'lng', ARGV[7],\n  'heading', ARGV[8],\n  'speed_mph', ARGV[9]\n)\nreturn 1"} />
          </section>
          <section>
            <h3>Kafka Topics and Message Schemas</h3>
            <CodeBlock language="yaml" code={"driver_location:\n  description: \"High-throughput telemetry partitioned by driver_id\"\n  payload: \"{ driver_id, lat, lng, heading, speed_mph, timestamp }\"\ntrip_events:\n  description: \"Trip lifecycle state machine events\"\n  payload: \"{ trip_id, rider_id, driver_id, previous_state, new_state, version, timestamp }\"\npayment_events:\n  description: \"Payment lifecycle events partitioned by trip_id\"\n  payload: \"{ trip_id, rider_id, amount_cents, currency, status, idempotency_key }\"\nsurge_updates:\n  description: \"Pricing multiplier per H3 cell refreshed every 30 seconds\"\n  payload: \"{ city_id, h3_cell_id, multiplier, expires_at }\""} />
          </section>
          <section>
            <h3>Cassandra: Historical Location Trail</h3>
            <p>The Cassandra trail stores sampled trip associated locations needed for ride history, support, and dispute analysis. High volume raw driver telemetry remains on Kafka and is archived to the data lake rather than writing every online driver's ping to this table.</p>
            <CodeBlock language="sql" code={"CREATE TABLE trip_location_trail (\n    trip_id     UUID,\n    timestamp   TIMESTAMP,\n    lat         DECIMAL,\n    lng         DECIMAL,\n    speed       FLOAT,\n    PRIMARY KEY (trip_id, timestamp)\n) WITH CLUSTERING ORDER BY (timestamp ASC)\n  AND default_time_to_live = 2592000; -- 30-day retention"} />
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
            rows={ftRows}
          />
          <section>
            <h3>Handling Offline or Unresponsive Matched Drivers</h3>
            <p>Driver disconnection handling, telemetry staleness windows, and atomic assignment controls support high availability under network degradation.</p>
            <ol>
              <li>The Location Service detects missing driver heartbeats when no telemetry arrives for 60 seconds.</li>
              <li>The system marks the driver unavailable, removes the driver from the active H3 availability set, and schedules the affected trip for reassignment without introducing a new durable trip state.</li>
              <li>The Matching Service automatically re-enters dispatch for the rider with an elevated priority score.</li>
              <li>The rider application receives an immediate status update indicating that a new driver is being located.</li>
              <li>The system records the disconnect as a driver reliability signal for dispatch policies without treating a crash or network outage as a voluntary decline.</li>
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
          <p>Surge pricing safeguards, route pooling, passenger safety features, and operational telemetry expand platform capability beyond the primary dispatch path.</p>
          <section>
            <h3>Geofencing</h3>
            <ul>
              <li>Define virtual polygonal boundaries around airports, transit hubs, and sports arenas.</li>
              <li>When a driver crosses into an airport geofence, the dispatch system automatically places them into a virtual first-in first-out queue.</li>
              <li>When a rider requests a pickup within a designated geofence, special surcharge rules or pickup-zone instructions apply.</li>
              <li>H3 cells quickly narrow the candidate area, after which exact point in polygon checks enforce the geofence boundary.</li>
            </ul>
          </section>
          <section>
            <h3>Ride Pooling Optimization</h3>
            <ul>
              <li>Match multiple riders traveling along overlapping trajectories to share vehicle capacity.</li>
              <li>For each new booking, evaluate active trips to identify routes where detour additions remain under 5 minutes.</li>
              <li>Route evaluation requires continuous spatiotemporal route comparisons across candidate combinations.</li>
              <li>Riders receive discounted upfront fares while drivers earn compensation across the full extended route.</li>
            </ul>
          </section>
          <section>
            <h3>Passenger and Driver Safety Features</h3>
            <ul>
              <li><strong>Share My Trip</strong>: Enables riders to stream live trip coordinates and driver details to emergency contacts.</li>
              <li><strong>Emergency Assistance</strong>: Provides a one-touch in-app trigger connecting directly to emergency responders with real time GPS telemetry.</li>
              <li><strong>Real-Time ID Verification</strong>: Prompts drivers periodically for biometric selfie validation before allowing them to accept dispatches.</li>
              <li><strong>Route Deviation Detection</strong>: Flags significant deviations from recommended navigation paths and alerts safety operations teams.</li>
            </ul>
          </section>
          <section>
            <h3>Analytics and Operational Monitoring</h3>
            <ul>
              <li>Real-time operations consoles display active rides, available supply density per city, and dynamic surge heatmaps.</li>
              <li>Predictive machine learning pipelines forecast hourly demand per geographic sector and proactively distribute incentive bonuses to reposition drivers before demand spikes occur.</li>
            </ul>
          </section>
          <section>
            <h3>Related Problems and Architecture Concepts</h3>
            <p>Explore related system design problems and foundational architectural concepts that expand on patterns introduced in this design:</p>
            <ul>
              <li>
                <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">
                  Payment Gateway
                </Link>: Deep dive into two-phase payment processing, idempotency keys, and reconciliation ledgers required for post trip charging.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/54-map-rendering-navigation" className="content-internal-link">
                  Map Rendering &amp; Navigation
                </Link>: Detailed routing engines, contraction hierarchies, tile servers, and turn by turn navigation architectures.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/21-food-delivery" className="content-internal-link">
                  Food Delivery Platform
                </Link>: Multi-stop batch dispatching, courier positioning, and three sided marketplace synchronization.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">
                  System Design Interview Patterns
                </Link>: Core architectural heuristics, trade-off matrices, and interview pacing frameworks.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">
                  Sharding &amp; Partitioning
                </Link>: Geographic and hash-based data distribution strategies for global multi-tenant scale.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">
                  Network Protocols: HTTP, gRPC, WebSocket &amp; DNS
                </Link>: Persistent bidirectional WebSocket streams vs HTTP polling for real time mobile telemetry.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">
                  Caching Patterns &amp; Invalidation
                </Link>: Read-through and write-around caching techniques for geospatial proximity indices and ETA matrices.
              </li>
            </ul>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on foundational architecture unless staff level depth is explicitly requested.</p>
                <ul className="minute-cut-list">
                  <li>Functional and non-functional requirements with dispatch flow overview (3 min)</li>
                  <li>Geospatial indexing for real time driver lookup (7 min)</li>
                  <li>WebSocket location streaming at 3 to 5 second cadence (6 min)</li>
                  <li>Surge pricing as an asynchronous supply and demand feedback loop (5 min)</li>
                  <li>ETA calculation as cached route lookups (4 min)</li>
                </ul>
              </li>
              <li>Clarify the dispatch lifecycle by distinguishing between rider booking, geospatial candidate search, atomic assignment, and live trip tracking as separate subsystems.</li>
              <li>Detail geospatial indexing options such as GeoHash, S2, QuadTree, or H3 for candidate retrieval, referencing <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">System Design Interview Patterns</Link> to structure the discussion around read focused location caching.</li>
              <li>Cover driver location ingestion over WebSocket at adaptive frequencies, balancing GPS coordinate accuracy against client battery life and cellular bandwidth.</li>
              <li>Isolate surge pricing as an asynchronous background calculation driven by supply and demand ratios rather than placing it synchronously on the critical dispatch path.</li>
              <li>Explain ETA calculation using precomputed routing graphs and cached origin-destination matrices decoupled from the core matching loop.</li>
              <li>Highlight common pitfalls, such as attempting global relational database queries across all online drivers, and emphasize why geographic partitioning by metropolitan market is mandatory.</li>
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
            <h3>Geospatial Index: QuadTree vs GeoHash vs H3 vs S2</h3>
            <p>Interviewers frequently probe spatial index selection and location streaming protocols. Walk through the trade offs between GeoHash, S2, QuadTree, and H3, stating clearly why H3 fits city scale ride hailing.</p>
            <p>H3 is a strong fit because its hierarchical hexagonal cells provide more uniform local neighborhoods and predictable neighbor expansion. This makes radial candidate searches easier to bound and reduces boundary artifacts compared with square grids. H3 supports hierarchical resolutions such as resolution 9 for driver matching and resolution 7 for surge aggregation, with compact 64 bit identifiers suitable for memory efficient Redis indexing. For a fixed k, the neighbor expansion is bounded, while candidate filtering remains proportional to the number of returned drivers.</p>
          </section>
          <section>
            <h3>Why WebSocket for Driver Location Instead of HTTP Polling</h3>
            <p>HTTP polling every 4 seconds creates substantial network overhead because each HTTP request carries headers of 500 to 1,000 bytes, generating roughly 15 to 30 GB per minute across 2M active drivers. In contrast, persistent WebSocket frames transmit compact binary or JSON payloads of approximately 100 bytes, reducing payload bandwidth to about 3 GB per minute. That represents roughly a 5 to 10 times reduction in per update payload overhead before accounting for connection setup and other HTTP costs. Persistent duplex connections also enable immediate server push delivery of ride offers without polling delays.</p>
          </section>
          <section>
            <h3>Matching Algorithm: Greedy Assignment vs Batch Optimization</h3>
            <p>Greedy dispatch assigns ride requests immediately to the nearest candidate driver, minimizing rider booking latency but yielding globally suboptimal fleet efficiency. Batch optimization gathers requests within a 5-second window and applies the Hungarian algorithm or min-cost bipartite flow to maximize global matching efficiency at the cost of slight dispatch latency. Production systems implement a hybrid strategy: low-density periods use greedy dispatch, while high density areas switch to 2-second batch optimization windows.</p>
          </section>
          <section>
            <h3>Why PostgreSQL for Trips Instead of Cassandra or DynamoDB</h3>
            <p>Trip management requires strict ACID transactional guarantees because financial balances, driver assignments, and state transitions must execute atomically. PostgreSQL delivers ACID transactions, complex relational queries, foreign key constraints, and row-level locking for concurrent updates. Cassandra lacks multi-table transactions and relational joins, while DynamoDB offers limited cross-partition transaction scopes and constrained querying flexibility.</p>
          </section>
          <section>
            <h3>Surge Pricing: Technical Implementation and Consumer Protections</h3>
            <p>From a technical standpoint, surge multipliers reflect localized supply-to-demand ratios per H3 cell capped at an upper ceiling of 8x. From an ethical standpoint, systems enforce automatic surge freezes during natural disasters or civil emergencies, provide riders with upfront transparent fare quotes before booking, and display estimated wait times for lower fares. Dynamic pricing serves as an economic regulator to incentivize idle drivers into high demand zones while moderating peak request volume.</p>
          </section>
          <section>
            <h3>Driver Location Updates: Accuracy vs Battery Consumption vs Bandwidth</h3>
            <p>Transmitting updates every 4 seconds strikes an optimal balance between positional accuracy (limiting coordinate drift to 10 to 40 meters), device battery drain (approximately 5% per hour), and cellular bandwidth (under 100 KB per hour). Advanced clients adopt adaptive reporting intervals: stationary vehicles report every 30 seconds, slow-moving traffic reports every 10 seconds, normal transit reports every 4 seconds, and active trips approaching pickup points report every 2 seconds.</p>
          </section>
        </div>
      ),
    },
  ],
};
