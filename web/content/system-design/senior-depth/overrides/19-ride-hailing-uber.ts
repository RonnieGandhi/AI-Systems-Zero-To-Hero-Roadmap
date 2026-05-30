import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "19-ride-hailing-uber",
  targetLevel: "senior",
  sheetGuidance: {
    arch25:
      "The geo + real-time matching problem. Nail S2/H3 indexing, supply/demand dispatch loop, ETA service, surge pricing inputs, and trip state machine with idempotent transitions.",
    arch50:
      "Add driver location streaming at scale (1M updates/sec), batched matching optimization, and fraud (GPS spoofing) detection.",
    arch75:
      "Staff: multi-city failover, marketplace fairness (driver starvation), and how to run surge without price gouging backlash while maintaining supply equilibrium.",
  },
  preamble: {
    prompt:
      "Design a ride-hailing platform like Uber. Riders request trips, nearby drivers are matched, drivers navigate to pickup and dropoff. Support real-time ETAs, dynamic pricing (surge), and trip lifecycle from request to payment.",
    clarifyingQuestions: [
      {
        question: "What city scale — riders, drivers, concurrent active trips?",
        why: "NYC-scale: 100K concurrent trips, 50K online drivers. Drives location update throughput and matching service QPS.",
      },
      {
        question: "Matching model — nearest driver, or batch optimal assignment?",
        why: "Greedy nearest is O(log n) with geo index. Batch (Hungarian/min-cost flow) is better globally but adds 2–5 sec latency — use for scheduled rides.",
      },
      {
        question: "Surge — real-time multiplier or upfront guaranteed price?",
        why: "Upfront price needs predicted supply/demand at trip end time. Real-time surge is simpler but surprises riders.",
      },
      {
        question: "Trip state consistency — what happens if driver app crashes mid-trip?",
        why: "State machine must be server-authoritative with client sync on reconnect; idempotent state transitions.",
      },
    ],
    inScope: [
      "Driver location ingestion and geospatial indexing",
      "Supply/demand matching and dispatch",
      "ETA calculation (pickup and trip)",
      "Surge pricing based on supply/demand ratio",
      "Trip state machine and payment trigger",
    ],
    outOfScope: [
      "Full payment processing (#24)",
      "In-app navigation map rendering (#54)",
      "Driver onboarding and background checks",
      "Food delivery multi-stop (#21)",
    ],
    assumptions: [
      "Single metro: 500K DAU riders, 50K online drivers peak",
      "Driver location update every 4 sec when online",
      "Matching SLA: offer to driver within 5 sec of request",
      "99.95% availability for active trip tracking",
    ],
  },
  probes: [
    {
      question: "S2 vs H3 for driver location indexing — which and why?",
      answer:
        "Both partition Earth into hierarchical cells. S2 (Google): spherical geometry, cubic projection, 30 levels. H3 (Uber): hexagonal cells — uniform neighbor distance, better for k-ring 'nearby' queries. Choose H3 for ride-hailing: hex neighbors are equidistant (S2 has distortion at cell edges). Index: cell_id → Redis sorted set of driver_id with timestamp. Query: kRing(origin_cell, k=2) at resolution 9 (~174m edge) → ~19 cells → union driver sets → filter by status/rating. Update: on location ping, remove from old cell, add to new cell — two O(log n) ops. Resolution trade-off: res 8 (~460m) for highway; res 9 for urban matching.",
      level: "senior",
    },
    {
      question: "Walk through the dispatch flow when a rider requests a trip.",
      answer:
        "1) Rider POST /trips → Trip Service creates trip in REQUESTED state, stores pickup/dropoff. 2) Matching Service queries H3 index for drivers in k-ring around pickup, filters: ONLINE, not on trip, vehicle type match, rating > threshold. 3) Rank candidates by ETA (not straight-line — call ETA service with traffic) + acceptance rate score. 4) Send offer to top driver via push (WebSocket/FCM): 15 sec timeout. 5) Driver accepts → atomic CAS trip state REQUESTED→MATCHED, assign driver_id, lock driver status BUSY. 6) If timeout/reject: next candidate or expand k-ring. 7) Publish trip.matched event → notification, ETA recalc, surge lock for price. Idempotency key on accept prevents double-assignment.",
      level: "senior",
    },
    {
      question: "How does the ETA service work under load?",
      answer:
        "Not straight-line distance. Pre-computed travel time matrix on road graph (OSRM/Valhalla) segmented into tiles. Hot path: (1) snap pickup/dropoff to nearest graph node; (2) A* or contraction hierarchies query — 5–20ms for metro area; (3) apply real-time traffic multiplier from recent probe speeds (driver location streams aggregated per road segment in Flink). Cache ETA for (origin_cell, dest_cell) pairs — 60 sec TTL. At 10K match queries/sec: 80% cache hit → 2K graph queries/sec — feasible on 20-node cluster. Staff: ML ETA (DeepETA) blends historical + real-time; fallback to matrix on model timeout.",
      level: "staff",
    },
    {
      question: "Explain surge pricing — inputs, calculation, and rider experience.",
      answer:
        "Surge = f(supply/demand ratio) in geo-fence (H3 cell cluster or predefined zone). Demand: trip requests/min in zone. Supply: available drivers/min. Ratio > 1.5 → multiplier kicks in: 1.2×, 1.5×, 2.0× (capped). Calculated every 30 sec by Surge Service reading Redis counters; published to matching service. Upfront pricing: lock multiplier at request time for 2 min quote window. Driver payout: base fare × surge × driver share (75–80%). Anti-gouging: max 3× cap, gradual ramp (not step from 1× to 3×). Surge map displayed to riders pre-request; drivers see surge zones to reposition (supply correction loop).",
      level: "senior",
    },
    {
      question: "Trip state machine — all states and what triggers transitions?",
      answer:
        "States: REQUESTED → MATCHED → DRIVER_EN_ROUTE → ARRIVED → IN_PROGRESS → COMPLETED → PAID | CANCELLED. Transitions server-authoritative; client displays mirror. REQUESTED→MATCHED: driver accepts (CAS with expected version). MATCHED→DRIVER_EN_ROUTE: automatic on accept. DRIVER_EN_ROUTE→ARRIVED: driver GPS within 100m of pickup + manual confirm. ARRIVED→IN_PROGRESS: rider confirms pickup (or auto after 5 min). IN_PROGRESS→COMPLETED: driver ends trip at dropoff. COMPLETED→PAID: payment service callback. CANCELLED: rider/driver/system with reason code — allowed from REQUESTED/MATCHED/EN_ROUTE with different cancellation fees. Every transition: append to trip event log (Kafka), idempotent by (trip_id, transition, version). Crash recovery: client syncs state on reconnect from server truth.",
      level: "senior",
    },
    {
      question: "100 drivers in same cell all reject — rider waits forever?",
      answer:
        "Expand search: increment k-ring radius (2→3→4). After 3 expansions (~30 sec): batch matching mode — hold request 5 sec, collect all pending requests in zone, run min-cost bipartite matching (drivers × requests). Notify rider of extended wait + option to cancel. Surge auto-increases to attract supply. Last resort: queue request with ETA-to-match estimate; push notification when driver found. Monitor match rate p99 — alert if < 90% within 60 sec. Driver starvation check: don't always pick same 'nearest' driver — rotate through candidates using weighted round-robin on recent trip count.",
      level: "staff",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — Single-city MVP",
      description:
        "Monolith with PostGIS for driver locations (ST_DWithin queries). Simple nearest-driver greedy match. Fixed pricing. Trip states in PostgreSQL. Polling for location updates every 10 sec.",
      components: ["Monolith", "PostGIS", "PostgreSQL trip store", "Greedy matching", "Fixed pricing"],
      trigger: "PostGIS nearby query p99 > 500ms at 5K drivers; match timeout rate > 15%",
    },
    {
      phase: "Phase 2 — Real-time geo index",
      description:
        "H3 cell index in Redis. WebSocket location streaming (4 sec interval). Dedicated Matching + ETA services. Kafka trip events. Surge pricing by zone. Push-based driver offers.",
      components: ["H3 + Redis geo index", "WebSocket ingest", "ETA graph service", "Surge service", "Kafka events"],
      trigger: "Surge needed during rush hour; PostGIS can't handle 12K location updates/sec",
    },
    {
      phase: "Phase 3 — Multi-city platform",
      description:
        "City-sharded matching (each metro isolated). ML-enhanced ETA. Batch matching for high-demand events (stadium exit). Multi-region active-active for trip tracking. Driver repositioning nudges based on demand forecast.",
      components: ["City sharding", "ML ETA", "Batch matching", "Demand forecasting", "Multi-region trip store"],
      trigger: "Cross-city trip data residency requirements; stadium event with 5K simultaneous requests",
    },
  ],
  operational: {
    slos: [
      { metric: "Match time p99", target: "< 5 sec", rationale: "Rider waits — direct UX impact" },
      { metric: "ETA accuracy p90", target: "± 2 min", rationale: "Trust in upfront pricing" },
      { metric: "Active trip tracking availability", target: "99.95%", rationale: "Safety and billing depend on it" },
      { metric: "Location ingest lag p99", target: "< 2 sec", rationale: "Stale location → wrong match" },
    ],
    incidents: [
      {
        scenario: "GPS spoofing — fake drivers flooding a surge zone",
        detection: "Driver count in cell jumps 10× without corresponding trip completions; impossible movement speeds in location stream",
        mitigation: "Velocity sanity checks; IMU/accelerometer cross-validation on device; shadow-ban spoofed accounts; exclude from surge calculation",
      },
      {
        scenario: "Matching service deadlock — all drivers show BUSY but trips completed",
        detection: "Available driver count near zero; trip completion events not releasing driver status",
        mitigation: "Reaper job: reset drivers stuck BUSY > 2 hours without active trip; fix state transition bug; manual ops dashboard to force-release",
      },
      {
        scenario: "Surge multiplier stuck at 3× after event ends",
        detection: "Rider complaints; surge counter not decaying; supply/demand ratio shows equilibrium but multiplier high",
        mitigation: "TTL on surge keys (auto-expire after 5 min without refresh); manual zone reset via ops console; postmortem on Flink aggregation lag",
      },
    ],
    costDrivers: [
      "Location ingest: 50K drivers × 0.25 updates/sec × 200 bytes = ~2.5 GB/hr Kafka — manageable; storage for 90-day replay is costly",
      "ETA graph queries: cache hit ratio is the cost lever — each 10% miss increase adds ~1K QPS to graph cluster",
      "Push notifications for driver offers: 500K offers/day × $0.001/push — minor vs driver incentives",
    ],
    multiRegion:
      "Each metro is a shard (natural isolation). Trip data stays in region for compliance. Cross-region only for roving riders (rare) — route to home region API. Active-active for read-heavy ETA cache; matching is single-region per request.",
  },
};
