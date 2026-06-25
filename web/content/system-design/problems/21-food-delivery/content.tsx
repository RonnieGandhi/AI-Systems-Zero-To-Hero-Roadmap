import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, orderStateMachine, realtimeTrackingDataFlow } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Orders / day", calculation: "Given", value: "30M" },
  { metric: "Orders / sec", calculation: "30M ÷ 86400 (+ peak factor)", value: "~350 (peak 1,500 during dinner)" },
  { metric: "Restaurants", calculation: "Given", value: "1M" },
  { metric: "Active dashers at any time", calculation: "Given", value: "500K" },
  { metric: "Dasher location updates / sec", calculation: "500K dashers ÷ 4s", value: "125K" },
  { metric: "Menu items total", calculation: "Given", value: "50M" },
  { metric: "Search QPS", calculation: "Given", value: "50K" },
];

const ordersTable = `CREATE TABLE orders (
    order_id            UUID PRIMARY KEY,
    customer_id         UUID NOT NULL,
    restaurant_id       UUID NOT NULL,
    dasher_id           UUID,
    status              VARCHAR(20),
    delivery_address    JSONB,
    subtotal            DECIMAL(10,2),
    delivery_fee        DECIMAL(10,2),
    tax                 DECIMAL(10,2),
    tip                 DECIMAL(10,2),
    discount            DECIMAL(10,2),
    total               DECIMAL(10,2),
    promo_code          VARCHAR(32),
    estimated_prep_min  INT,
    estimated_delivery_at TIMESTAMP,
    actual_delivered_at TIMESTAMP,
    placed_at           TIMESTAMP,
    payment_status      VARCHAR(20),
    INDEX idx_customer (customer_id, placed_at DESC),
    INDEX idx_restaurant (restaurant_id, placed_at DESC),
    INDEX idx_dasher (dasher_id, placed_at DESC)
);

CREATE TABLE order_items (
    order_item_id   UUID PRIMARY KEY,
    order_id        UUID REFERENCES orders,
    menu_item_id    UUID,
    item_name       VARCHAR(256),
    quantity        INT,
    unit_price      DECIMAL(10,2),
    modifiers       JSONB,
    special_notes   TEXT
);`;

const restaurantsMenuTable = `CREATE TABLE restaurants (
    restaurant_id   UUID PRIMARY KEY,
    name            VARCHAR(256),
    cuisine_type    VARCHAR(64),
    address         TEXT,
    lat             DECIMAL(10,7),
    lng             DECIMAL(10,7),
    rating          DECIMAL(2,1),
    price_range     TINYINT,
    avg_prep_time   INT,
    is_active       BOOLEAN,
    hours           JSON
);

CREATE TABLE menu_items (
    item_id         UUID PRIMARY KEY,
    restaurant_id   UUID,
    category        VARCHAR(64),
    name            VARCHAR(256),
    description     TEXT,
    price           DECIMAL(10,2),
    image_url       TEXT,
    is_available    BOOLEAN,
    modifiers       JSON,
    INDEX idx_restaurant (restaurant_id)
);`;

const redisModel = `# Shopping cart (session-based)
Key:    cart:{customer_id}
Value:  Hash { restaurant_id, items: JSON, updated_at }
TTL:    3600

# Dasher geospatial
GEOADD dashers:available:{city} {lng} {lat} {dasher_id}

# Active orders per dasher
Key:    dasher:orders:{dasher_id}
Value:  Set of order_ids (max 2)`;

const kafkaTopics = `Topic: order-events        (placed, confirmed, preparing, ready, picked_up, delivered, cancelled)
Topic: dasher-locations     (high throughput)
Topic: dispatch-requests    (matching assignments)`;

const ftTableRows = [
  { concern: "Order placed but payment fails", solution: "Saga: compensate by cancelling order, releasing restaurant capacity" },
  { concern: "Restaurant tablet offline", solution: "SMS/phone call fallback; auto-cancel after 5 min if not confirmed" },
  { concern: "Dasher goes offline mid-delivery", solution: "Detect via heartbeat timeout → reassign to new dasher" },
  { concern: "Duplicate order submission", solution: "Idempotency key on order placement API" },
  { concern: "Payment double charge", solution: "Payment authorization with idempotent capture" },
  { concern: "Peak load (dinner rush)", solution: "Auto-scale order service; queue orders in Kafka; circuit breaker on payment" },
];

const sagaPattern = `1. Create Order (Order Service)          → Compensate: Delete Order
2. Authorize Payment (Payment Service)   → Compensate: Release Authorization
3. Notify Restaurant (Restaurant Svc)    → Compensate: Cancel Order at Restaurant
4. Dispatch Dasher (Dispatch Service)    → Compensate: Cancel Dispatch

If step 3 fails → execute compensations for steps 2, 1 (reverse order)`;

const dynDeliveryFee = `delivery_fee = base_fee + distance_fee + surge_fee
  base_fee = $2.99
  distance_fee = $0.50 per mile beyond 3 miles
  surge_fee = demand_multiplier * $1.00  (peak hours)`;

const dispatchAlgorithm = `Given: 100 ready orders + 80 available dashers. Assign optimally.

Naive: nearest dasher to each restaurant. Problem: globally suboptimal.
  Order A assigns Dasher X (closest). Order B's only option was also Dasher X.
  Now Order B waits much longer.

Optimal: Hungarian Algorithm (bipartite matching, O(n³)):
  Build cost matrix: C[i][j] = cost of assigning dasher j to order i
  Cost = α * distance_to_restaurant + β * estimated_delivery_time + γ * dasher_utilization
  Solve for minimum total cost assignment.
  
  At 100 orders × 80 dashers: 100³ = 1M operations → < 10 ms. Fast enough.
  Run every 30 seconds to batch assignments (not per-order — batching is better globally).

Practical: at scale (10K orders × 5K dashers in a city), Hungarian is too slow.
  Use: greedy approximation with local search refinement.
  Or: LP relaxation (linear programming) solved with simplex method.
  
  Real-time constraints:
  Food goes cold: max 5 min from "ready" to pickup → hard deadline
  Dasher at capacity: max 2 concurrent deliveries → constraint
  Dasher preferences: some dashers prefer short trips → soft constraint`;

const etaModel = `total_eta = prep_time + dasher_to_restaurant_time + restaurant_to_customer_time + buffer`;

const dispatchRaceCondition1 = `Scenario: Two dispatch workers process different orders simultaneously.
  Both score Dasher X as the best candidate for their respective orders.
  Both attempt to assign Dasher X → one order gets the dasher, other waits.

Solution 1: Distributed Lock (Redis SETNX) ⭐
  Before sending dispatch request:
    SET dasher:lock:{dasher_id} {order_id} NX EX 30
    NX = only if not exists (atomic)
    EX = expires in 30 seconds (prevents deadlock on crash)
  
  If SET succeeds → we "own" this dasher → send dispatch request
  If SET fails → dasher already assigned → try next candidate
  On dasher accept/decline → release lock
  
  ✓ Simple, fast (< 1ms Redis call)
  ✗ False exclusion: dasher locked for 30s even if first order is declined
  Mitigation: 15-second accept window + immediate lock release on decline`;

const dispatchRaceCondition2 = `Solution 2: Optimistic Concurrency in DB
  UPDATE dashers 
  SET current_order_count = current_order_count + 1, 
      version = version + 1
  WHERE dasher_id = ? AND current_order_count < 2 AND version = ?
  
  If rows_affected = 1 → success (dasher assigned)
  If rows_affected = 0 → concurrent assignment happened → retry with next dasher
  
  ✓ No external lock service
  ✗ Higher latency than Redis (DB round-trip)

Solution 3: Centralized Dispatch Queue per Zone ⭐⭐
  Partition city into zones (e.g., H3 resolution-7 hexagons)
  Each zone has ONE dispatch worker (single-writer)
  Worker consumes orders from Kafka partition for that zone
  Single-threaded per zone → NO race conditions by design
  
  ✓ Zero lock contention
  ✓ Can do batch optimization (collect orders for 5 seconds, then assign)
  ✗ Zone boundary: order near boundary might miss dashers in adjacent zone
  Mitigation: zones overlap by 1 km; dispatch worker checks neighboring zones

Recommended: Solution 3 for production (DoorDash's actual approach),
             Solution 1 for simpler deployments`;

const stateMachineFailures = `Scenario 1: Restaurant tablet goes offline after CONFIRMED
  Detection: No heartbeat from tablet for 2 minutes
  Action:
    T+2min: Send SMS to restaurant phone number
    T+5min: Auto-call restaurant landline (IVR: "Press 1 to confirm order")
    T+8min: If still no response → auto-cancel order
    → Compensate: refund customer, release dasher assignment
    → Notify customer: "Restaurant unreachable, order cancelled. Here are similar restaurants."
  
  Edge case: Restaurant was preparing food but tablet died
    → When tablet reconnects, check if order was auto-cancelled
    → If food was prepared → restaurant eats the cost (SLA violation)
    → Platform may compensate restaurant for confirmed-then-cancelled orders

Scenario 2: Dasher app crashes during PICKED_UP
  Detection: No GPS heartbeat for 3 minutes
  Action:
    T+3min: Send push notification + SMS to dasher
    T+5min: Call dasher's phone
    T+8min: If unreachable → reassign to new dasher
    → Challenge: new dasher doesn't have the food!
    → If dasher had the food and went offline → customer gets refund
    → If dasher reconnects → resume delivery (update ETA)
  
  Prevention: "Proof of pickup" — dasher confirms pickup code from restaurant
    → System knows food was picked up → different handling than pre-pickup crash

Scenario 3: Payment capture fails after delivery
  Flow: Payment authorized at order placement, captured on delivery confirmation
  If capture fails (expired card, bank decline):
    → Retry capture 3 times with exponential backoff
    → If all retries fail → queue for manual payment recovery
    → Restaurant and dasher STILL get paid (platform absorbs the loss)
    → Never re-charge customer for same order (idempotency_key on capture)
    → Flag customer account for future orders (require upfront payment)

Scenario 4: Customer cancels after food is being prepared (PREPARING state)
  Cancellation policy based on state:
    PLACED (not confirmed):     Full refund, no penalty
    CONFIRMED (not preparing):  Full refund, restaurant gets small fee ($2)
    PREPARING:                  Partial refund (50%), restaurant keeps food cost
    READY / PICKED_UP:          No refund (food is ready, dasher is en route)
  
  Who pays for the food?
    Platform absorbs cost for CONFIRMED cancellations (acquisition cost)
    Customer pays for PREPARING+ cancellations (food already in progress)
    Restaurant always receives payment for food they've started preparing`;

const searchApi = `GET /api/v1/restaurants?lat=37.77&lng=-122.42&cuisine=italian&sort=rating&radius=5km`;

const placeOrderApi = `POST /api/v1/orders
{
  "restaurant_id": "rest-uuid",
  "items": [
    {"item_id": "item-1", "quantity": 2, "modifiers": ["extra cheese"]},
    {"item_id": "item-2", "quantity": 1}
  ],
  "delivery_address": {"lat": 37.77, "lng": -122.42, "address": "..."},
  "payment_method_id": "pm-uuid",
  "tip_amount": 5.00,
  "promo_code": "SAVE20"
}
Response: 201 Created
{
  "order_id": "order-uuid",
  "status": "placed",
  "estimated_delivery_at": "2026-03-13T11:15:00Z",
  "total": {"subtotal": 28.00, "delivery_fee": 3.99, "tax": 2.52, "tip": 5.00, "discount": -5.60, "total": 33.91}
}`;



const commonApiErrors = buildApiErrors(["realtime"], []);
export const content: ProblemContent = {
  slug: "21-food-delivery",
      stars: 4,
  category: "commerce-marketplace",
  difficulty: "medium",
  companies: ["DoorDash","Uber","Instacart","Grubhub"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["31-system-design-interview-patterns","11-distributed-transactions-2pc-vs-saga","17-message-queues-fundamentals","04-scaling-0-to-1m-users"],
  seniorDepth: {
  "slug": "21-food-delivery",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch50": "Show domain depth beyond the baseline: async pipelines, consistency semantics, and operational SLOs.",
    "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  "preamble": {
    "prompt": "Design Food Delivery Platform (DoorDash / Zomato).",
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
      "Three-sided marketplace (user, restaurant, driver)",
      "Order dispatch",
      "Real-time tracking",
      "Kitchen prep time estimation",
      "Batching orders"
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
      "question": "How would you design Three-sided marketplace (user, restaurant, driver)?",
      "answer": "Three-sided marketplace (user, restaurant, driver): When designing three-sided marketplace (user, restaurant, driver) in food delivery, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare three-sided marketplace (user, restaurant, driver) to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design order dispatch?",
      "answer": "order dispatch: When designing order dispatch in food delivery, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare order dispatch to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design real-time tracking?",
      "answer": "real-time tracking: When designing real-time tracking in food delivery, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare real-time tracking to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design kitchen prep time estimation?",
      "answer": "kitchen prep time estimation: When designing kitchen prep time estimation in food delivery, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare kitchen prep time estimation to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "How would you design batching orders?",
      "answer": "batching orders: When designing batching orders in food delivery, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare batching orders to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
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
      "description": "Monolith or minimal services proving core food delivery flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design a Food Delivery Platform (DoorDash / Zomato)",
  order: 21,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Customer</strong>: Browse restaurants, view menus, place orders, track delivery in real-time</li>
          <li><strong>Restaurant</strong>: Manage menu items, accept/reject orders, update order status (preparing → ready)</li>
          <li><strong>Delivery Partner (Dasher)</strong>: Go online/offline, accept delivery requests, navigate to pickup/dropoff</li>
          <li><strong>Order lifecycle</strong>: Browse → Cart → Checkout → Restaurant Accept → Preparing → Ready → Picked Up → Delivered</li>
          <li><strong>Search</strong>: Search restaurants by name, cuisine, location</li>
          <li><strong>Ratings & Reviews</strong>: Rate restaurant and dasher after delivery</li>
          <li><strong>Payment</strong>: Process payment, handle tips, restaurant payouts, dasher earnings</li>
          <li><strong>Promotions</strong>: Coupons, discounts, free delivery offers</li>
          <li><strong>ETA</strong>: Estimated delivery time considering prep time + pickup + travel</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>High Availability</strong>: 99.99%: especially during meal rushes (lunch/dinner peaks)</li>
          <li><strong>Low Latency</strong>: Search results &lt; 200 ms, order placement &lt; 1 s</li>
          <li><strong>Real-time Tracking</strong>: Dasher location updates every 4 seconds</li>
          <li><strong>Scalability</strong>: 30M+ orders/day, 1M+ restaurants, 5M+ dashers</li>
          <li><strong>Consistency</strong>: Order and payment must be strongly consistent (no double charges, no lost orders)</li>
          <li><strong>Fault Tolerant</strong>: Active orders must survive any single component failure</li>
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
            <h3>Restaurant & Menu Service</h3>
            <ul>
              <li><strong>Menu hierarchy</strong>: Restaurant → Menu Categories → Menu Items → Modifiers/Add-ons</li>
              <li><strong>Dynamic menus</strong>: Items can be available/unavailable based on time of day, stock</li>
              <li><strong>Search</strong>: Elasticsearch indexes restaurant name, cuisine type, menu items, tags</li>
              <li><strong>Recommendation</strong>: "Popular near you", "Based on your past orders"</li>
            </ul>
          </section>

          <section>
            <h3>Order Service: The Core State Machine</h3>
            <ul>
              <li><strong>Idempotent transitions</strong>: Each state change has a unique event_id → replay-safe</li>
              <li><strong>Saga pattern</strong>: Order placement involves multiple services (inventory, payment, restaurant, dasher). Use saga with compensating actions on failure</li>
            </ul>
            <AsciiDiagram diagram={orderStateMachine} />
          </section>

          <section>
            <h3>Dispatch / Assignment Service: Complex Optimization</h3>
            <p>Unlike Uber (1 rider → 1 driver), food delivery has a <strong>batching opportunity</strong>: one dasher can pick up orders from the same restaurant or nearby restaurants.</p>
            <p><strong>Matching Algorithm</strong>:</p>
            <ol>
              <li>When an order is ready (or near-ready), find candidate dashers:
                <ul>
                  <li>Available dashers within radius of restaurant</li>
                  <li>Dashers with current deliveries whose route passes near the restaurant</li>
                </ul>
              </li>
              <li>Score each candidate:
                <ul>
                  <li>Distance/ETA to restaurant</li>
                  <li>Current delivery load (0, 1, or 2 active orders)</li>
                  <li>Dasher's acceptance rate</li>
                  <li>Customer priority (premium subscribers)</li>
                </ul>
              </li>
              <li><strong>Batching optimization</strong>: If two orders are from the same restaurant → assign to same dasher</li>
              <li>Assign top-scored dasher, send dispatch request (30-second timeout to accept)</li>
            </ol>
            <p><strong>Proactive dispatching</strong>: Start finding a dasher BEFORE the food is ready → dasher arrives at restaurant just as food is ready (reduces total delivery time)</p>
            <ul>
              <li><strong>ETA model</strong>: <code>prep_time_estimate + travel_to_restaurant</code> → dispatch when <code>prep_time_remaining ≈ travel_to_restaurant</code></li>
            </ul>
          </section>

          <section>
            <h3>ETA Service</h3>
            <ul>
              <li><strong>Components of delivery ETA</strong>:</li>
            </ul>
            <CodeBlock language="text" code={etaModel} />
            <ul>
              <li><strong>Prep time estimation</strong>: ML model trained on historical data per restaurant
                <ul>
                  <li>Features: restaurant, day of week, time of day, order complexity, current pending orders</li>
                </ul>
              </li>
              <li><strong>Travel time</strong>: Routing engine (OSRM/Google Maps) with real-time traffic</li>
              <li><strong>Buffer</strong>: 5-minute padding for pickup logistics</li>
            </ul>
          </section>

          <section>
            <h3>Payment Service</h3>
            <ul>
              <li><strong>Payment flow</strong>: Authorization on order placement → Capture on delivery confirmation</li>
              <li><strong>Split payment</strong>: Customer pays → platform takes commission → restaurant gets food amount → dasher gets delivery fee + tip</li>
              <li><strong>Refunds</strong>: For missing items, late delivery, quality issues → automated rules + manual review</li>
            </ul>
          </section>

          <section>
            <h3>Dasher Service (Location + Geospatial Index)</h3>
            <ul>
              <li><strong>GPS ingestion</strong>: Dasher app sends location every 4 seconds via WebSocket → Dasher Service updates the geospatial index</li>
              <li><strong>Geospatial index</strong>: Redis <code>GEOADD dashers:available {'\u007b'}lng{'\u007d'} {'\u007b'}lat{'\u007d'} {'\u007b'}dasher_id{'\u007d'}</code> for finding nearby dashers → <code>GEORADIUS</code> queries during dispatch</li>
              <li><strong>Dasher state</strong>: Redis hash <code>dasher:{'id'}</code> → <code>{'{\"status\": \"available|picking_up|delivering\", \"active_orders\": [order_ids], \"lat\", \"lng\", \"last_updated\"}'}</code></li>
              <li><strong>Kafka publishing</strong>: Every location update → Kafka <code>dasher-location</code> topic → consumed by Real-Time Tracking Service and Analytics</li>
              <li><strong>Dasher availability management</strong>: When dasher goes online/offline, update availability index. When dispatched, set status to <code>picking_up</code> → remove from available pool</li>
            </ul>
          </section>

          <section>
            <h3>Real-Time Tracking Service</h3>
            <ul>
              <li><strong>Purpose</strong>: Stream live dasher location to the customer who is waiting for their order</li>
              <li><strong>How</strong>:
                <ol>
                  <li>Consume dasher location events from Kafka <code>dasher-location</code> topic</li>
                  <li>Filter: only forward locations for dashers with active deliveries</li>
                  <li>Look up customer WebSocket connection for that order</li>
                  <li>Push location update to customer app via WebSocket (every 4 seconds)</li>
                </ol>
              </li>
              <li><strong>Customer UX</strong>: Map shows dasher's live position, estimated time of arrival, and distance</li>
              <li><strong>Location trail storage</strong>: Write dasher route to Cassandra <code>delivery_trail</code> table (partition key = order_id, clustering key = timestamp): used for dispute resolution and analytics (TTL 30 days)</li>
            </ul>
          </section>

          <section>
            <h3>Notification Service</h3>
            <ul>
              <li>Consumes order events from Kafka and triggers notifications to all parties:
                <ul>
                  <li><strong>Customer</strong>: "Order confirmed", "Restaurant is preparing your food", "Dasher is on the way", "Arriving in 2 minutes", "Delivered! Rate your experience"</li>
                  <li><strong>Restaurant</strong>: "New order received" (with sound alert on tablet), "Dasher arriving for pickup"</li>
                  <li><strong>Dasher</strong>: "New delivery available" (with pickup/dropoff details and earnings estimate)</li>
                </ul>
              </li>
              <li><strong>Channels</strong>: Push notification (APNs/FCM), in-app alerts, SMS (for delivery confirmation to customers who don't have the app open)</li>
              <li><strong>Urgency-based</strong>: "New order" to restaurant = high priority (immediate sound alert). "Rate your experience" = low priority (silent push, delayed 30 minutes after delivery)</li>
            </ul>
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
            <h3>Search Restaurants</h3>
            <CodeBlock language="http" code={searchApi} />
          </section>
          <section>
            <h3>Place Order</h3>
            <CodeBlock language="http" code={placeOrderApi} />
          </section>
          <section>
            <h3>Restaurant Accept/Reject</h3>
            <CodeBlock language="http" code={`POST /api/v1/orders/{order_id}/accept
{ "estimated_prep_time_minutes": 20 }

POST /api/v1/orders/{order_id}/reject
{ "reason": "too_busy" }`} />
          </section>
          <section>
            <h3>Track Order (Real-time)</h3>
            <CodeBlock language="http" code={`GET /api/v1/orders/{order_id}/track
WebSocket: /ws/v1/orders/{order_id}/track`} />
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
            <h3>PostgreSQL: Orders (ACID required)</h3>
            <CodeBlock language="sql" code={ordersTable} />
          </section>
          <section>
            <h3>MySQL: Restaurant & Menu</h3>
            <CodeBlock language="sql" code={restaurantsMenuTable} />
          </section>
          <section>
            <h3>Redis: Cart, Dasher Geo, Dispatch</h3>
            <CodeBlock language="text" code={redisModel} />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock language="text" code={kafkaTopics} />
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
            rows={ftTableRows}
          />
          <section>
            <h3>Saga Pattern for Order Placement</h3>
            <CodeBlock language="text" code={sagaPattern} />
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
            <h3>Dynamic Delivery Fees</h3>
            <CodeBlock language="python" code={dynDeliveryFee} />
          </section>

          <section>
            <h3>Restaurant Capacity Management</h3>
            <ul>
              <li>Restaurants can set max concurrent orders (e.g., 15)</li>
              <li>When at capacity → mark as "busy" in search results, increase estimated prep time</li>
              <li>Prevent overloading the kitchen during peak hours</li>
            </ul>
          </section>

          <section>
            <h3>Batched Delivery</h3>
            <ul>
              <li>One dasher picks up from Restaurant A + Restaurant B (nearby) → delivers both</li>
              <li>Routing optimization: minimize total route distance</li>
              <li>Customer sees a slight delay but cheaper delivery (shared fee)</li>
            </ul>
          </section>

          <section>
            <h3>Fraud Detection</h3>
            <ul>
              <li>Fake deliveries (dasher marks delivered without delivery)</li>
              <li>Multiple refund abuse by customers</li>
              <li>Detect via: GPS verification at delivery address, photo proof of delivery, ML anomaly detection</li>
            </ul>
          </section>

          <section>
            <h3>Dispatch Matching Algorithm: The Core Challenge</h3>
            <CodeBlock language="text" code={dispatchAlgorithm} />
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Split order lifecycle (state machine: placed → confirmed → picked up → delivered) from real-time tracking (location stream).</li>
              <li>Explain restaurant menu/catalog as read-heavy with Caching Patterns vs order writes requiring transactional consistency.</li>
              <li>Cover dispatch: match courier to order using geospatial search + ETA from a precomputed routing service.</li>
              <li>Discuss live tracking via WebSocket push of courier GPS — don&apos;t poll the API every second.</li>
              <li>Mention idempotent order placement and inventory reservation to prevent double-charging on retries.</li>
              <li>Common pitfall: coupling menu browse and order placement in one monolith DB — catalog reads starve checkout writes.</li>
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
            <h3>Race Conditions in Dispatch</h3>
            <CodeBlock language="text" code={dispatchRaceCondition1} />
            <CodeBlock language="text" code={dispatchRaceCondition2} />
          </section>

          <section>
            <h3>Order State Machine Failure Scenarios</h3>
            <CodeBlock language="text" code={stateMachineFailures} />
          </section>

          <section>
            <h3>Real-Time Tracking Data Flow</h3>
            <div className="stack-sm">
              <AsciiDiagram diagram={realtimeTrackingDataFlow} />

              <h4>GPS Optimization (Adaptive Frequency)</h4>
              <ul>
                <li><strong>Dasher stationary (speed = 0)</strong>: Update every 30 seconds (saves battery).</li>
                <li><strong>Dasher walking to restaurant (&lt; 5 km/h)</strong>: Update every 10 seconds.</li>
                <li><strong>Dasher driving (&gt; 10 km/h)</strong>: Update every 4 seconds.</li>
                <li><strong>Dasher approaching customer (&lt; 500m)</strong>: Update every 2 seconds for highly precise final ETA.</li>
              </ul>

              <h4>GPS Jitter & Noise Handling (Kalman Filtering)</h4>
              <p>
                Raw mobile GPS suffers from a ±10–30 meter inaccuracy due to atmospheric distortions and urban canyons (multipath reflection off skyscrapers). Without smoothing, the UI would show a dasher "jumping" between buildings or crossing rivers erratically.
              </p>
              <p>
                We apply a <strong>Kalman Filter</strong> to predict the next logical coordinates using the dasher's previous speed, heading, and current reading, heavily discounting GPS measurements when the sensor reports low confidence.
              </p>

              <h4>Map Snapping</h4>
              <p>
                After Kalman filtering, the coordinate stream is snapped onto the nearest road segment utilizing the local street map graph database (e.g., OpenStreetMap or Google Roads API) ensuring the vehicle is cleanly displayed driving down active streets.
              </p>

              <h4>Dynamic ETA Updates</h4>
              <p>
                Delivery ETAs are not simple linear estimates. We periodically recalculate the remaining trip length by querying real-time traffic segments on the route, adding a 2–3 minute buffer for parking logistics, elevator transits, and building access control.
              </p>
            </div>
          </section>
        </div>
      ),
    },
  ],
};
