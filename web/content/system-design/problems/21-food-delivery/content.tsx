import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, orderStateMachine, realtimeTrackingDataFlow } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, Formula, FormulaList, FlowList } from "@/content/components";

const capacityRows = [
  { metric: "Orders / day", calculation: "Given", value: "30M" },
  { metric: "Orders / sec", calculation: "30M ÷ 86400 (+ peak factor)", value: "~350 (peak 1,500 during dinner)" },
  { metric: "Restaurants", calculation: "Given", value: "1M" },
  { metric: "Active dashers at any time", calculation: "Given", value: "500K" },
  { metric: "Dasher location updates / sec", calculation: "500K active dashers ÷ 4s active-delivery baseline", value: "125K" },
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
    idempotency_key     VARCHAR(64) NOT NULL UNIQUE,
    version             BIGINT NOT NULL DEFAULT 0
);

CREATE INDEX idx_customer ON orders (customer_id, placed_at DESC);
CREATE INDEX idx_restaurant ON orders (restaurant_id, placed_at DESC);
CREATE INDEX idx_dasher ON orders (dasher_id, placed_at DESC);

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

const orderOutboxTable = `CREATE TABLE order_outbox (
    event_id       UUID PRIMARY KEY,
    order_id       UUID NOT NULL,
    event_type     VARCHAR(64) NOT NULL,
    payload        JSONB NOT NULL,
    created_at     TIMESTAMP NOT NULL,
    published_at   TIMESTAMP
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

# Restaurant menu cache
Key:    restaurant:menu:{restaurant_id}
Value:  Cached menu and availability JSON
TTL:    60s
Invalidation: catalog-events updates or invalidates the cache

# Dasher geospatial index
GEOADD dashers:available:{city} {lng} {lat} {dasher_id}

# Active orders per dasher
Key:    dasher:orders:{dasher_id}
Value:  Set of order_ids (max 2)`;

const kafkaEventDesign = `Topic: order-events
  Partitions: 64 # partitioned by order_id to preserve per-order lifecycle ordering
  Retention: 7 days # dispute replay and saga compensation
  Producers: Order Service via transactional outbox (lifecycle: PLACED, CONFIRMED, PREPARING, READY, PICKED_UP, DELIVERED, CANCELLED)
  Consumers: Notification Service, Payment Service (capture on DELIVERED), Dispatch Service

Topic: catalog-events
  Partitions: 32 # partitioned by restaurant_id
  Retention: 7 days # replay for search-index recovery
  Producers: Restaurant & Menu Service via transactional outbox (menu, availability, restaurant metadata changes)
  Consumers: Search Indexer, recommendation and cache refresh workers

Topic: dasher-locations
  Partitions: 256 # partitioned by dasher_id
  Retention: 24h # high-volume GPS telemetry
  Producers: Dasher Service (GPS pings every 4s via WebSocket)
  Consumers: Real-Time Tracking Service, Dispatch geo-index updater, Flink analytics

Topic: dispatch-requests
  Partitions: 32 # partitioned by H3 zone_id for single-writer assignment per zone
  Producers: Order Service when orders become READY or proactive dispatch is triggered
  Consumers: Zone Dispatch Workers (one authoritative writer per zone)

Topic: dispatch-events
  Partitions: 32 # partitioned by H3 zone_id for per-zone assignment ordering
  Producers: Dispatch Service (assignment offers, accepts, declines, reassignments)
  Consumers: Dasher push workers, Order Service (dasher_id assignment updates)

Topic: payment-events
  Partitions: 32 # partitioned by order_id
  Producers: Payment Service (auth, capture, refund, restaurant and dasher payouts)
  Consumers: Order Service (payment_status), finance accounting ledger

Topic: tracking-events
  Partitions: 64 # partitioned by order_id
  Producers: Real-Time Tracking Service (Kalman-filtered lat/lng, dynamic ETA updates)
  Consumers: Customer WebSocket fan-out, Cassandra delivery_trail writer

Configuration:
  Replication factor: 3
  min.insync.replicas: 2
  Synchronous path: validate the idempotency key, persist the order and outbox event in PostgreSQL, coordinate payment authorization through the order saga, and return HTTP 201 Created after successful placement.
  Asynchronous path: the outbox publisher emits committed order events to Kafka, while dasher-locations drives real-time tracking and dispatch-events drives courier matching`;

const ftTableRows = [
  { concern: "Order placed but payment fails", solution: "Execute distributed saga compensation by cancelling the order and releasing reserved restaurant capacity." },
  { concern: "Restaurant tablet offline", solution: "Send SMS at 2 minutes, place an automated IVR call at 5 minutes, and auto-cancel at 8 minutes if the order remains unacknowledged." },
  { concern: "Dasher goes offline mid-delivery", solution: "Detect courier loss through heartbeat timeouts and automatically reassign the delivery to an available nearby dasher." },
  { concern: "Duplicate order submission", solution: "Require an idempotency key on order placement endpoints to reject repeated checkouts." },
  { concern: "Payment double charge", solution: "Authorize payment at checkout and capture it idempotently after delivery to prevent duplicate debits." },
  { concern: "Peak load (dinner rush)", solution: "Auto-scale the order service fleet, buffer incoming orders in Kafka, and activate payment gateway circuit breakers." },
];

const etaModel = `total_eta = prep_time + dasher_to_restaurant_time + restaurant_to_customer_time + buffer;`;

const foodDeliveryApiInterface = `export interface PlaceOrderRequest {
  restaurantId: string;
  items: Array<{
    itemId: string;
    quantity: number;
    modifiers?: string[];
  }>;
  deliveryAddress: {
    lat: number;
    lng: number;
    address: string;
  };
  paymentMethodId: string;
  tipAmount: number;
  promoCode?: string;
}

export interface PlaceOrderResponse {
  orderId: string;
  status: "placed" | "confirmed" | "preparing" | "ready" | "picked_up" | "delivered" | "cancelled";
  estimatedDeliveryAt: string;
  total: {
    subtotal: number;
    deliveryFee: number;
    tax: number;
    tip: number;
    discount: number;
    total: number;
  };
}

export interface RestaurantSearchQuery {
  lat: number;
  lng: number;
  cuisine?: string;
  sort?: "rating" | "distance" | "delivery_time";
  radiusKm?: number;
}

export interface RealtimeTrackingMessage {
  orderId: string;
  dasherId: string;
  lat: number;
  lng: number;
  heading: number;
  speedKmh: number;
  estimatedRemainingMinutes: number;
  updatedAt: string;
}`;

const searchApi = `GET /api/v1/restaurants?lat=37.77&lng=-122.42&cuisine=italian&sort=rating&radiusKm=5`;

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

export const content: ProblemContent = {
  slug: "21-food-delivery",
  quickCard: {
    kind: "hld",
    archetype: "A three-sided marketplace where an order saga drives the lifecycle and one dispatch writer per H3 zone assigns dashers without double booking.",
    decisions: [
      { choice: "Authorize at checkout and capture on delivery", why: "A failed restaurant step triggers saga compensation that releases the authorization, and an idempotent capture avoids double charges." },
      { choice: "One single-writer dispatch worker per H3 zone", why: "Kafka partitions keyed by `zone_id` serialize assignments, which removes lock contention and suits 30-second batch matching." },
      { choice: "Hungarian matching in 30-second batches", why: "Global assignment beats nearest-dasher greedy. Large metros fall back to greedy plus local search because O(n³) gets too slow." },
      { choice: "Proactive dispatch before the order is READY", why: "Offering the job when remaining prep time roughly equals dasher travel time lets the courier arrive as the food is boxed." },
      { choice: "GPS pings via Kafka to WebSocket fan-out, Cassandra trail", why: "Telemetry skips PostgreSQL, Redis GEOADD serves dispatch only, and `delivery_trail` keeps a 30-day history for disputes." },
    ],
    numbers: [
      { label: "orders per day", value: "30M" },
      { label: "peak orders per second at dinner", value: "1,500" },
      { label: "dasher location updates per second", value: "125K" },
      { label: "dispatch assignment p99 SLO", value: "< 30s from READY" },
    ],
    failures: [
      { what: "The restaurant tablet goes offline after confirmation", fix: "Send SMS at 2 minutes, place an IVR call at 5, then auto-cancel at 8 with a full refund and saga compensation." },
      { what: "Two workers offer the same dasher", fix: "Route each zone to one worker, and keep a database `version` check on the dasher order count as the authoritative guard." },
      { what: "Payment capture fails after a successful delivery", fix: "Retry 3 times with exponential backoff, then use an async recovery queue, with an idempotency key so nobody is charged twice." },
    ],
    followUps: [
      "How would you bundle two orders from the same restaurant onto one dasher?",
      "What breaks first in a 10x dinner rush, and what do you shard?",
      "How do you keep the courier's map position smooth despite noisy GPS?",
    ],
  },
  stars: 4,
  category: "commerce-marketplace",
  difficulty: "medium",
  companies: ["DoorDash", "Uber", "Instacart", "Grubhub"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["31-system-design-interview-patterns", "11-distributed-transactions-2pc-vs-saga", "17-message-queues-fundamentals", "04-scaling-0-to-1m-users", "41-geospatial-indexing-geohash-quadtree-and-s2"],
  seniorDepth: {
    slug: "21-food-delivery",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Three-sided marketplace flow spanning browsing and search, cart management, order saga coordination, restaurant acceptance, dasher dispatch, and real-time tracking. Master the order state machine and explain why food delivery dispatch differs fundamentally from ride-sharing in its handling of kitchen prep times and same-restaurant batching.",
      arch50: "Add 125K location updates/sec via Kafka, H3 zone dispatch workers, Hungarian vs greedy matching, and saga compensation on restaurant timeout.",
      arch75: "Staff: dinner-rush 10x spike, dasher double-assignment prevention (Redis SETNX vs single-writer zones), payment capture-after-delivery failures, and proactive dispatch before food is ready."
    },
    preamble: {
      prompt: "Design a food delivery platform like DoorDash or Zomato. Customers browse restaurants, place orders, restaurants prepare food, and dashers pick up and deliver. Support real-time order tracking and intelligent dasher dispatch.",
      clarifyingQuestions: [
        {
          question: "Single city or multi-city? Peak orders/sec and active dashers?",
          why: "Handling 30M orders per day alongside 125K location updates per second drives Kafka streaming ingestion and specialized geo-index architecture rather than standard PostgreSQL lat/lng table queries."
        },
        {
          question: "Can one dasher carry multiple orders (batching)?",
          why: "Food delivery's primary efficiency advantage over ride-sharing centers on same-restaurant batching, which fundamentally alters the dispatch optimization algorithm."
        },
        {
          question: "When is payment captured, upon order placement or upon delivery?",
          why: "Authorizing at checkout and capturing upon delivery confirmation is the production standard, directly impacting distributed saga compensation and restaurant payout settlement."
        },
        {
          question: "How fresh must dasher location be for customer tracking?",
          why: "Ingesting 4-second GPS updates across 500K active dashers generates 125K writes per second, which dictates WebSocket fan-out architecture and Cassandra delivery trail persistence."
        }
      ],
      inScope: [
        "Three-sided marketplace (user, restaurant, driver)",
        "Order dispatch",
        "Real-time tracking",
        "Kitchen prep time estimation",
        "Batching orders"
      ],
      outOfScope: [
        "Full payment gateway processing and settlement (Payment Gateway)",
        "Turn-by-turn map rendering and navigation tile generation (Map Rendering and Navigation)",
        "Driver and rider identity verification and background checks"
      ],
      assumptions: [
        "Single metro or region deployment baseline unless the interviewer requests multi-region scale",
        "Mobile clients experience intermittent connectivity, establishing the server as the authoritative source of truth",
        "Managed spatial indexing and messaging infrastructure such as Kafka, Redis, and relational database clusters are acceptable"
      ]
    },
    probes: [
      {
        question: "How does the three-sided marketplace differ from ride-sharing architecturally?",
        answer: "Ride-sharing matches a passenger with a driver in a single direct step. Food delivery introduces a restaurant with variable preparation latency (5 to 45 minutes) between order placement and pickup. The dispatch service must coordinate three distinct timelines: customer delivery expectation, kitchen preparation, and dasher transit. Furthermore, the restaurant tablet operates as a third independent client with distinct offline failure modes. Payment splits across three parties (platform commission, restaurant food cost, and dasher delivery fee plus tip). Search and browsing exhibit read-heavy access patterns at 50K QPS, whereas dispatch becomes write-intensive during peak meal rushes reaching 1,500 orders per second.",
        level: "senior"
      },
      {
        question: "Walk through order dispatch and explain how you assign dashers without double-booking.",
        answer: "When an order transitions to READY (or proactively when remaining kitchen prep time approximates dasher travel time), the system publishes a dispatch request partitioned by H3 zone_id. The authoritative zone worker consumes that request, queries Redis GEORADIUS on dashers:available:{city} within a 3 km radius, and scores candidates based on proximity, active load (capped at 2 orders), and historical acceptance rate. In production, systems deploy one single-writer dispatch worker per H3 zone and execute batch assignments every 30 seconds using the Hungarian algorithm for small batches and greedy heuristics for large candidate pools. The service uses Redis SETNX dasher:lock:{id} as a rapid pre-check, backed by database optimistic concurrency with a version column as the authoritative guard. This mirrors the pattern used in ticketing seat reservations to guarantee one assignment per dasher without race conditions.",
        level: "senior"
      },
      {
        question: "How does real-time tracking work at 125K location updates/sec?",
        answer: "The dasher application transmits GPS updates every 4 seconds over WebSocket to the Dasher Service, which publishes them to the Kafka dasher-locations topic partitioned by dasher_id. The Real-Time Tracking Service consumes this stream, filters down to dashers fulfilling active deliveries, resolves the corresponding customer WebSocket session, and pushes refreshed coordinates every 4 seconds. The complete route trail is asynchronously written to Cassandra in the delivery_trail table partitioned by order_id with a 30-day TTL for customer disputes and mileage audits. Telemetry pings bypass PostgreSQL entirely because 125K writes per second would exhaust relational connection pools, while Redis GEOADD retains ephemeral spatial coordinates strictly for active dispatch queries.",
        level: "senior"
      },
      {
        question: "How do you estimate kitchen prep time?",
        answer: "A machine learning regression model is trained per restaurant using features such as day of week, hour of day, item count, current kitchen queue depth, and historical completion percentiles. The model outputs prep time estimates with p50 and p90 confidence intervals. This estimate powers two primary workflows. First, the customer-facing ETA display calculates the sum of kitchen prep time, dasher travel time, and a five-minute logistics buffer. Second, proactive dispatch schedules a courier when remaining kitchen prep time approximately equals dasher transit time, ensuring the courier arrives right as the food is boxed. If a model encounters a cold start, it falls back to restaurant.avg_prep_time from the catalog. Models retrain nightly on completed order traces. At staff level, maintain separate models for national fast-food chains vs independent dining venues because preparation variance differs threefold.",
        level: "staff"
      },
      {
        question: "When does order batching help and how do you implement it?",
        answer: "The system batches deliveries when two orders share the same restaurant or originate from venues within 200 meters of each other, provided delivery destinations align along the same route. The dispatch worker clusters compatible orders in the READY state and assigns a single courier using traveling salesperson heuristics. Key constraints limit couriers to a maximum of 2 concurrent orders and enforce a strict 30-minute food freshness window from completion. Route score improvements must save at least 5 minutes relative to separate individual dispatches. During peak dinner rushes in dense urban cores, batching improves courier utilization by 20%, significantly reducing the number of drivers required. The dispatcher avoids bundling across different cuisines with divergent cooking times unless both orders have already reached the READY state.",
        level: "staff"
      },
      {
        question: "What breaks first during dinner rush (10x normal)?",
        answer: "Location update ingestion fails first because 125K writes per second against a spatial index exceeds the throughput of a single Redis cluster node. As a result, matching latency degrades from 200ms to 2 seconds and customer tracking displays stale ETAs. To resolve this bottleneck, shard dashers across Redis instances by H3 spatial cell, throttle location indexing to every 8 seconds for idle couriers while maintaining 4-second intervals for active deliveries, and decouple Kafka ingestion consumers from dispatch computation workers. The second system breaker is the restaurant tablet confirmation queue, which requires SMS escalation at 2 minutes, IVR escalation at 5 minutes, and automatic cancellation at 8 minutes if the order remains unacknowledged.",
        level: "senior"
      }
    ],
    evolution: [
      {
        phase: "Phase 1: Monolith in one city",
        description: "Single Rails or Java application deploying PostgreSQL for orders, Redis for carts, synchronous payment processing, and nearest-dasher greedy dispatch. The restaurant tablet polls for orders. This architecture operates reliably until dinner rushes exceed 200 orders per second.",
        components: [
          "Monolith",
          "PostgreSQL",
          "Redis cart + GEOADD",
          "Greedy dispatch",
          "Polling tablet"
        ],
        trigger: "Dinner rush causes dispatch p99 latency to exceed 30 seconds alongside double dasher assignment incidents"
      },
      {
        phase: "Phase 2: Service split with event-driven dispatch",
        description: "Extract Order, Dispatch, Dasher, Payment, and Notification services into independent microservices. Deploy Kafka for order-events and dasher-locations streams. Orchestrate order placement through sagas, assign deliveries via H3 zone dispatch workers with batch matching, stream location via WebSockets, and index catalog search with Elasticsearch.",
        components: [
          "Microservices",
          "Kafka",
          "Order saga",
          "Zone dispatch workers",
          "WebSocket tracking",
          "Elasticsearch"
        ],
        trigger: "Multi-city expansion reaching 30M orders per day requires prep-time machine learning models for accurate ETA calculations"
      },
      {
        phase: "Phase 3: National scale",
        description: "Shard order databases by geographic region. Persist historical delivery trails in Cassandra. Train per-restaurant ML models for kitchen preparation estimation. Implement proactive dispatch schedules, payment capture upon delivery with automated ledger reconciliation, and multi-region read replicas for restaurant menus and search.",
        components: [
          "Regional sharding",
          "Cassandra trails",
          "ML prep estimation",
          "Proactive dispatch",
          "Capture-on-delivery"
        ],
        trigger: "Demand for cross-city dasher pooling and state-level compliance data residency requirements"
      }
    ],
    operational: {
      slos: [
        {
          metric: "Order placement p99",
          target: "< 1s",
          rationale: "Customer at checkout, including payment authorization and saga coordination"
        },
        {
          metric: "Search p99",
          target: "< 200ms",
          rationale: "Browsing experience drives conversion, backed by Elasticsearch and Redis caching"
        },
        {
          metric: "Dispatch assignment p99",
          target: "< 30s from READY",
          rationale: "Food freshness degrades if an order waits too long, leaving customers on a finding-dasher screen"
        },
        {
          metric: "Location update freshness",
          target: "< 8s on map",
          rationale: "Combining a 4s mobile GPS ping with 4s pipeline latency keeps the live map indicator accurate"
        }
      ],
      incidents: [
        {
          scenario: "Dinner rush causes dispatch queue backlog",
          detection: "Orders remain stuck in READY state for over 10 minutes, Kafka dispatch worker consumer lag increases, and GEORADIUS p99 latency spikes",
          mitigation: "Scale zone dispatch workers, activate dynamic surge pricing to moderate incoming order volume, temporarily widen the GEORADIUS candidate search radius, and send automated SMS alerts to restaurants to confirm kitchen status."
        },
        {
          scenario: "Dasher double-assigned to two conflicting orders",
          detection: "Customer support escalations increase and dasher:lock audit logs reveal concurrent overlapping assignments",
          mitigation: "Reassign one of the conflicting orders, resolve zone worker partition boundary overlaps, and enforce database version checking as an authoritative guard."
        },
        {
          scenario: "Restaurant tablet offline causes unconfirmed orders",
          detection: "Order acceptance rates drop precipitously and orders remain in the PLACED state for over 5 minutes",
          mitigation: "Trigger SMS and automated IVR phone calls to the venue, auto-cancel unacknowledged orders at 8 minutes with full customer refunds, and issue promotional credits."
        }
      ],
      costDrivers: [
        "Dasher location Kafka: 125K msg/sec x 50 bytes = 6.25 MB/s continuous",
        "Elasticsearch restaurant index: 1M restaurants x 50M menu items",
        "Platform commission revenue: 30M orders/day x ~3% take rate",
        "Push/SMS notifications: 3x parties x 6 events per order"
      ],
      multiRegion: "Deploy single-region architecture per metropolitan area because order fulfillment and courier dispatch are inherently local. Replicate restaurant menus and search indexes to a secondary region for disaster recovery. Support cross-metro access only for corporate accounts, acknowledging that couriers do not cross metropolitan boundaries."
    }
  },
  title: "Design a Food Delivery Platform (DoorDash / Zomato)",
  order: 21,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer about customer ordering, restaurant management, delivery assignment, and real-time tracking. Payments and ratings are follow-ups once the order lifecycle is clear.</p>
          <ul>
            <li><strong>Customer</strong>: Browse restaurants, view menus, place orders, and track delivery in real-time.</li>
            <li><strong>Restaurant</strong>: Manage menu items, accept or reject incoming orders, and update preparation status from preparing to ready.</li>
            <li><strong>Delivery Partner (Dasher)</strong>: Toggle online availability, accept delivery offers, and navigate to pickup and dropoff destinations.</li>
            <li><strong>Order Lifecycle</strong>: Smooth transitions from browsing and cart creation through checkout, restaurant acceptance, food preparation, courier pickup, and final delivery.</li>
            <li><strong>Search & Discovery</strong>: Discover restaurants filtered by venue name, cuisine category, rating, and geographic radius.</li>
            <li><strong>Ratings and Reviews</strong>: Submit ratings and feedback for both the restaurant and dasher following delivery completion.</li>
            <li><strong>Payment & Settlement</strong>: Authorize payment at checkout, handle customer tips, process restaurant food payouts, and credit dasher earnings.</li>
            <li><strong>Promotions</strong>: Apply promotional vouchers, percent-off discounts, and free delivery perks at checkout.</li>
            <li><strong>ETA Calculation</strong>: Compute accurate delivery arrival estimates combining kitchen cooking, pickup logistics, and travel time.</li>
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
          <p>Your interviewer will care most about order-to-delivery time and dispatcher assignment latency on this problem. Peak lunch and dinner rushes are when the architecture gets stress-tested.</p>
          <ul>
            <li><strong>High Availability</strong>: 99.99% uptime, maintaining resilience during lunch and dinner meal rushes.</li>
            <li><strong>Low Latency</strong>: Search responses return under 200 ms and order placement completes in under 1 second.</li>
            <li><strong>Real-time Tracking</strong>: Courier GPS coordinates target 4-second updates during normal movement for active orders, with adaptive frequency based on courier state.</li>
            <li><strong>Scalability</strong>: Support 30M+ orders per day across 1M+ active restaurants and 500K concurrent couriers.</li>
            <li><strong>Data Consistency</strong>: Strong consistency for order state transitions and financial transactions to eliminate double charges and dropped orders.</li>
            <li><strong>Fault Tolerance</strong>: Active orders must survive any individual component failure without data corruption or lost deliveries.</li>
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
          <p>Run this math before you size the dispatcher. Orders per hour and concurrent active deliveries tell you how many dasher location updates you need to ingest per second.</p>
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
            <p className="text-sm text-muted">In the room: walk the order state machine early, highlighting the transitions between placed, accepted, preparing, picked up, and delivered states.</p>
          </div>
          <p>
            Walk your interviewer through the diagram by order lifecycle. Customers browse cached restaurant menus and place orders that flow to restaurants for kitchen acceptance.
            Once accepted, the dispatch service matches a nearby dasher using spatial lookups, while both customer and restaurant receive real-time status updates via WebSockets.
            Payments and customer reviews execute asynchronously after delivery confirmation.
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
            <h3>Restaurant & Menu Service</h3>
            <p>
              Manages restaurant metadata, multi-tier menu hierarchies, and catalog search indexing for high-throughput browsing. This is the read-heavy catalog pipeline, separate from order fulfillment, dispatch optimization, and real-time courier tracking.
            </p>
            <ul>
              <li><strong>Menu Hierarchy</strong>: Restaurants organize menus into categories, containing individual menu items that support customizable modifiers and add-ons.</li>
              <li><strong>Dynamic Menus</strong>: Items update availability dynamically based on kitchen inventory, operating hours, and depleted ingredients.</li>
              <li><strong>Search & Discovery</strong>: Elasticsearch indexes restaurant metadata, cuisine classifications, menu items, and dietary tags for low-latency full-text discovery. Menu mutations emit catalog events through the transactional outbox so search indexes can be updated asynchronously without coupling checkout to indexing.</li>
              <li><strong>Personalized Feeds</strong>: Recommendation engines highlight popular venues nearby and suggest dishes based on user re-order history.</li>
              <li><strong>Ratings & Reviews</strong>: Post-delivery ratings and review submissions are persisted separately and update restaurant and dasher aggregates asynchronously.</li>
            </ul>
          </section>

          <section>
            <h3>Order Service: The Core State Machine</h3>
            <p>
              Checkout orchestrates cart validation, payment authorization, and fulfillment dispatch across distributed services.
            </p>
            <ul>
              <li><strong>Idempotent State Transitions</strong>: Each state transition checks the expected order version and writes the new state with its outbox event atomically. A distinct event identifier makes retries and replay buffers idempotent.</li>
              <li><strong>Distributed Sagas</strong>: Order fulfillment spans multiple distributed domains including cart checkout, payment processing, restaurant kitchen confirmation, and dasher dispatch. We orchestrate this multi-service workflow with a <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Saga pattern</Link>, executing compensating transactions whenever any downstream step fails.</li>
            </ul>
            <AsciiDiagram diagram={orderStateMachine} />
          </section>

          <section>
            <h3>Dispatch / Assignment Service: Complex Optimization</h3>
            <p>
              Matching available couriers to ready orders constitutes the primary operational engine of the platform.
            </p>
            <p>
              Unlike ride-sharing platforms that match a single passenger with an individual driver in a single hop, food delivery introduces an essential batching opportunity. A single courier can bundle multiple orders originating from the same kitchen or adjacent restaurants along an identical delivery corridor.
            </p>
            <p><strong>Matching Algorithm Execution</strong>:</p>
            <ol>
              <li>When an order approaches completion, identify candidate dashers:
                <ul>
                  <li>Available idle dashers within the target restaurant search radius.</li>
                  <li>Active dashers fulfilling current deliveries whose dropoff trajectory passes adjacent to the pickup restaurant.</li>
                </ul>
              </li>
              <li>Score each candidate courier using weighted parameters:
                <ul>
                  <li>Distance and travel duration to the pickup venue.</li>
                  <li>Current concurrent delivery load, strictly capped at two active orders.</li>
                  <li>Historical courier dispatch acceptance rate.</li>
                  <li>Customer priority tiers such as premium subscription members.</li>
                </ul>
              </li>
              <li><strong>Batching Optimization</strong>: When two orders originate from the same restaurant or venues within 200 meters of each other, evaluate bundling both deliveries to the same courier.</li>
              <li>Assign the highest-scoring candidate and transmit a dispatch offer with a 30-second acceptance timeout.</li>
            </ol>
            <p>
              <strong>Proactive Dispatching</strong>: Initiate courier search before kitchen preparation finishes. By scheduling the dasher so transit time matches remaining cooking time, the courier arrives at the restaurant precisely as the meal is boxed, shaving critical minutes off customer wait times.
            </p>
            <ul>
              <li><strong>Predictive Dispatch Model</strong>: Evaluates <code>prep_time_estimate + travel_to_restaurant</code>, dispatching the offer when <code>prep_time_remaining ≈ travel_to_restaurant</code>.</li>
            </ul>
          </section>

          <section>
            <h3>ETA Service</h3>
            <p>
              Delivery ETA combines prep time, pickup transit, and delivery travel, caching route computations to maintain sub-second response times.
            </p>
            <p>Delivery ETA is calculated across four key segments:</p>
            <CodeBlock language="typescript" code={etaModel} />
            <ul>
              <li><strong>Kitchen Prep Time Estimation</strong>: An ML regression model predicts kitchen cooking duration using restaurant historical throughput, day of week, time of day, order item count, and active kitchen queue depth.</li>
              <li><strong>Travel Time Computation</strong>: A routing engine such as OSRM or Google Maps computes transit duration factoring in real-time road traffic conditions.</li>
              <li><strong>Logistical Buffer</strong>: A 5-minute buffer accounts for parking access, building check-in, and courier handoff logistics.</li>
            </ul>
          </section>

          <section>
            <h3>Payment Service</h3>
            <p>
              Idempotency keys prevent duplicate credit card charges and redundant payouts during network retries.
            </p>
            <ul>
              <li><strong>Payment Authorization and Capture</strong>: Authorize the card payment upon order placement, then capture funds only after successful delivery confirmation.</li>
              <li><strong>Multi-Party Split Settlement</strong>: Customer charges are split atomically, where the platform retains its marketplace commission, the restaurant receives food reimbursement, and the courier collects delivery earnings plus tips. Explore full settlement architectures in our <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">Payment Gateway</Link> design.</li>
              <li><strong>Automated Refunds</strong>: Missing items, delayed deliveries, or food quality defects trigger automated refund rules and escalation to manual customer support review.</li>
            </ul>
          </section>

          <section>
            <h3>Dasher Service (Location + Geospatial Index)</h3>
            <p>
              Spatial indexing enables sub-millisecond radius lookups over half a million active courier coordinates.
            </p>
            <ul>
              <li><strong>GPS Telemetry Ingestion</strong>: The mobile dasher application streams GPS telemetry every 4 seconds over persistent WebSocket connections to the Dasher Service, updating the spatial index.</li>
              <li><strong>Geospatial Indexing</strong>: Redis geospatial indexes store coordinates using <code>GEOADD dashers:available:{'{'}city{'}'} {'{'}lng{'}'} {'{'}lat{'}'} {'{'}dasher_id{'}'}</code> to track available dashers and execute <code>GEORADIUS</code> lookups during dispatch.</li>
              <li><strong>Courier State Caching</strong>: Redis hashes maintain operational state under <code>dasher:{'{'}id{'}'}</code> with fields for status, active order assignments, current coordinates, and update timestamps.</li>
              <li><strong>Kafka Telemetry Publishing</strong>: Every location update publishes to the Kafka <code>dasher-locations</code> topic, where streaming workers consume telemetry for tracking and analytics.</li>
              <li><strong>Availability Management</strong>: Transitioning online or offline adjusts the availability index, while dispatch acceptance updates status to <code>picking_up</code>, removing the driver from the unassigned pool.</li>
            </ul>
          </section>

          <section>
            <h3>Real-Time Tracking Service</h3>
            <p>
              Customers and couriers both require real-time location visibility, where WebSocket push delivers fresh map updates without API polling.
            </p>
            <ul>
              <li><strong>Operational Purpose</strong>: Stream live vehicle coordinates directly to customer map views during active deliveries.</li>
              <li><strong>Stream Processing Pipeline</strong>:
                <ol>
                  <li>Consume courier location events from the Kafka <code>dasher-locations</code> topic.</li>
                  <li>Filter telemetry down strictly to couriers fulfilling active orders.</li>
                  <li>Resolve active customer WebSocket gateway sessions registered to that order.</li>
                  <li>Push coordinate updates to the customer client application every 4 seconds.</li>
                </ol>
              </li>
              <li><strong>Customer Experience</strong>: Real-time map displays the courier&apos;s live location, vehicle heading, estimated arrival time, and remaining distance.</li>
              <li><strong>Delivery Trail Storage</strong>: The system writes historical vehicle routes to Cassandra in the <code>delivery_trail</code> table partitioned by order_id with clustering by timestamp, applying a 30-day TTL for dispute resolution and operational analytics.</li>
            </ul>
          </section>

          <section>
            <h3>Notification Service</h3>
            <p>
              Channel adapters isolate provider-specific retry logic and delivery receipt protocols.
            </p>
            <p>
              Consumes lifecycle events from Kafka and coordinates alerts across customers, restaurants, and couriers, as detailed in our dedicated <Link prefetch={false} href="/system-design/problems/05-notification-system" className="content-internal-link">Notification Service</Link> deep dive.
            </p>
            <ul>
              <li><strong>Multi-Party Alerts</strong>:
                <ul>
                  <li><strong>Customer</strong>: Order confirmation, food preparation updates, courier departure notices, two-minute arrival warnings, and post-delivery review prompts.</li>
                  <li><strong>Restaurant</strong>: Urgent audio alerts for new order tickets and courier arrival notices for food handoff.</li>
                  <li><strong>Dasher</strong>: Delivery dispatch opportunities with pickup location, dropoff route, and projected earnings.</li>
                </ul>
              </li>
              <li><strong>Delivery Channels</strong>: Mobile push notifications via APNs and FCM, in-app WebSocket banners, and SMS notifications for users without open apps.</li>
              <li><strong>Priority Routing</strong>: New restaurant orders receive critical priority with persistent audio alerts, whereas post-delivery rating requests are scheduled as low-priority silent notifications delayed 30 minutes.</li>
            </ul>
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              The distributed event bus decouples producers from consumers and absorbs massive traffic spikes during lunch and dinner rushes, following patterns in <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues</Link>.
            </p>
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
            <h3>Client API Type Definitions</h3>
            <p>RESTful HTTP endpoints and WebSocket streaming contracts cover restaurant discovery, order placement, merchant acceptance, and real-time courier tracking. These TypeScript domain interfaces define the core request and response shapes:</p>
            <CodeBlock language="typescript" code={foodDeliveryApiInterface} />
          </section>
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
Idempotency-Key: accept-uuid
If-Match: 7
{ "estimated_prep_time_minutes": 20 }

POST /api/v1/orders/{order_id}/reject
Idempotency-Key: reject-uuid
If-Match: 7
{ "reason": "too_busy" }`} />
          </section>
          <section>
            <h3>Track Order (Real-time)</h3>
            <CodeBlock language="http" code={`GET /api/v1/orders/{order_id}/track
WebSocket: /ws/v1/orders/{order_id}/track`} />
            <p>The tracking endpoint authorizes access for the customer, restaurant, or dasher associated with the order before opening the WebSocket stream.</p>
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
            <h3>PostgreSQL: Orders (ACID Required)</h3>
            <p>Order records require ACID state transitions, while restaurant menus, courier coordinates, and tracking streams use different read and write patterns.</p>
            <CodeBlock language="sql" code={ordersTable} />
            <CodeBlock language="sql" code={orderOutboxTable} />
          </section>
          <section>
            <h3>MySQL: Restaurant & Menu Catalog</h3>
            <CodeBlock language="sql" code={restaurantsMenuTable} />
          </section>
          <section>
            <h3>Redis: Cart, Dasher Geo, and Dispatch State</h3>
            <CodeBlock language="redis" code={redisModel} />
          </section>
          <section>
            <h3>Kafka Event Bus Schemas</h3>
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
        <div className="stack-md">
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftTableRows}
          />
          <section>
            <h3><Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Saga Pattern</Link> for Order Placement</h3>
            <p>Courier dropouts, restaurant timeouts, and concurrent assignment collisions require idempotent compensation and automated circuit breaking. The saga coordinates multi-service transactions with compensating actions instead of locking distributed databases.</p>
            <ContentTable
              headers={["Forward transaction", "Compensation"]}
              rows={[
                { "Forward transaction": "1. Create Order (Order Service)", "Compensation": "Mark Order CANCELLED" },
                { "Forward transaction": "2. Authorize Payment (Payment Service)", "Compensation": "Release Payment Authorization" },
                { "Forward transaction": "3. Notify Restaurant (Restaurant Svc)", "Compensation": "Cancel Order at Restaurant" },
                { "Forward transaction": "4. Dispatch Dasher (Dispatch Service)", "Compensation": "Cancel Courier Dispatch" },
              ]}
            />
            <p>If Step 3 fails, the saga orchestrator executes compensations in reverse order: Step 2 (Release Payment Authorization) followed by Step 1 (Mark Order CANCELLED).</p>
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
            <p>Dynamic pricing, scheduled orders, multi-restaurant batching, and fraud detection are advanced production considerations. This section begins with delivery fee calculation based on base rates, distance mileage, and peak surge multipliers:</p>
            <FormulaList items={[
              { label: "Total delivery fee", formula: String.raw`\mathrm{delivery\_fee} = \mathrm{base\_fee} + \mathrm{distance\_fee} + \mathrm{surge\_fee}` },
              { label: "Base fee", formula: String.raw`\mathrm{base\_fee} = 2.99` },
              { label: "Distance fee", formula: String.raw`\mathrm{distance\_fee} = \max(0.0, (\mathrm{distance\_miles} - 3.0) \times 0.50)` },
              { label: "Surge fee", formula: String.raw`\mathrm{surge\_fee} = \mathrm{demand\_multiplier} \times 1.00`, note: "Applied during peak hours." },
            ]} />
          </section>

          <section>
            <h3>Restaurant Capacity Management</h3>
            <p>Protective kitchen throttling mechanisms to prevent operational overload:</p>
            <ul>
              <li>Restaurants configure maximum concurrent active order thresholds, such as 15 simultaneous tickets.</li>
              <li>When a kitchen reaches capacity, search results flag the restaurant as busy and automatically increase estimated prep times.</li>
              <li>This protective throttling prevents kitchen bottlenecks and delivery delays during peak dinner hours.</li>
            </ul>
          </section>

          <section>
            <h3>Batched Delivery Optimization</h3>
            <p>Route bundling strategies that improve driver economics and customer delivery efficiency:</p>
            <ul>
              <li>A single courier bundles orders originating from Restaurant A and adjacent Restaurant B, delivering both along a shared route.</li>
              <li>The routing engine solves a traveling salesperson heuristic to minimize total transit distance and fuel consumption.</li>
              <li>Customers experience negligible delivery delays while benefiting from reduced, shared delivery fees.</li>
            </ul>
          </section>

          <section>
            <h3>Fraud Detection & Verification</h3>
            <p>Multi-layered anomaly detection protecting merchants, drivers, and platform economics:</p>
            <ul>
              <li>Mitigate phantom deliveries where couriers falsely mark orders as delivered without completing handoffs.</li>
              <li>Prevent coordinated customer refund abuse and fraudulent non-delivery claims.</li>
              <li>Enforce multi-modal fraud detection via geofence GPS verification at delivery addresses, mandatory photo dropoff proof, and machine learning anomaly scoring.</li>
            </ul>
          </section>

          <section>
            <h3>Dispatch Matching Algorithm: The Core Challenge</h3>
            <p>Mathematical modeling of the global assignment optimization problem:</p>
            <p>Given 100 ready orders and 80 available dashers in a city zone, compute optimal assignments.</p>
            <h4>Naive Approach</h4>
            <p>Assign the nearest courier to each restaurant in isolation. This is globally suboptimal. Order A takes Dasher X, the closest. Order B&apos;s only viable option was also Dasher X, leaving Order B stranded with excessive delay.</p>
            <h4>Optimal Approach: Hungarian Algorithm (Bipartite Graph Matching, O(n³))</h4>
            <p>Construct a cost matrix where <code>C[i][j]</code> is the cost of assigning dasher j to order i, then solve for the global minimum total assignment cost.</p>
            <Formula>{String.raw`\mathrm{Cost} = \alpha \times \mathrm{distance\_to\_restaurant} + \beta \times \mathrm{estimated\_delivery\_time} + \gamma \times \mathrm{dasher\_utilization}`}</Formula>
            <p>At 100 orders x 80 dashers: 100³ = 1,000,000 operations, executing in under 10 ms. Execute in 30-second batch windows rather than per-order dispatch to maximize global efficiency.</p>
            <h4>Scale-Out Approach: Large Metros (10,000 orders x 5,000 dashers)</h4>
            <p>The Hungarian algorithm becomes computationally prohibitive at O(n³). Production strategies are:</p>
            <ol>
              <li>Greedy approximation with local k-opt neighborhood search refinement.</li>
              <li>Linear programming (LP) relaxation solved via simplex or interior point methods.</li>
            </ol>
            <h4>Real-Time Hard Constraints</h4>
            <ul>
              <li>Pickup wait constraint: Maximum 5 minutes from READY state to courier pickup.</li>
              <li>End-to-end food freshness target: Maximum 30 minutes from preparation completion to customer delivery.</li>
              <li>Courier capacity limit: Strict maximum of 2 concurrent active deliveries per dasher.</li>
              <li>Courier soft preferences: Route distance preferences factored into scoring weights.</li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless interviewing at staff level.</p>
                <ul className="minute-cut-list">
                  <li>Functional, non-functional requirements, and order lifecycle overview (3 min)</li>
                  <li>Menu caching strategies for read-heavy browsing (6 min)</li>
                  <li>Order state machine orchestration and restaurant timeout fallbacks (7 min)</li>
                  <li>Geospatial courier dispatch and concurrency locking (6 min)</li>
                  <li>Real-time tracking delivery via WebSockets (3 min)</li>
                </ul>
              </li>
              <li>Walk through the restaurant timeout sequence: an SMS notification at 2 minutes, an automated IVR phone call at 5 minutes, and final auto-cancellation at 8 minutes accompanied by customer notification and saga compensation.</li>
              <li>At peak, menu cache staleness with a Redis TTL of 60 seconds is acceptable because checkout re-validates item availability and price directly against the primary write database.</li>
              <li>Separate the order lifecycle state machine (transitions across placed, confirmed, picked up, and delivered) from the high-throughput real-time tracking stream.</li>
              <li>Explain restaurant menu and catalog browsing as a read-heavy workload leveraging <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link> in contrast with transactional order writes.</li>
              <li>Cover dispatch architecture: match couriers to orders using geospatial lookups combined with precomputed routing service ETAs.</li>
              <li>Discuss live tracking through WebSocket push of courier GPS rather than polling the HTTP API every second.</li>
              <li>Emphasize idempotent order placement and inventory reservation to prevent double charges during client retries.</li>
              <li>Highlight the common pitfall of coupling menu browsing and checkout in a single monolithic database, where catalog reads starve transactional order writes.</li>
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
            <p>Your interviewer will evaluate your dispatch architecture and concurrency controls. Contrast centralized and distributed dispatch strategies and justify the choice for peak dinner rushes.
              Hundreds of orders can become ready simultaneously during dinner rushes. Concurrent dispatch workers can then attempt to assign the same optimal courier, so the system needs strict synchronization such as <Link prefetch={false} href="/system-design/problems/29-distributed-lock-manager" className="content-internal-link">Distributed Locking</Link>.
            </p>
            <p>Two dispatch workers evaluate distinct orders concurrently. Both score Dasher X as the optimal candidate for their respective orders. Without coordination, both attempt to assign Dasher X, causing a race condition.</p>
            <h4>Solution 1: Distributed Lock (Redis SETNX)</h4>
            <p>Before dispatching an offer to Dasher X:</p>
            <CodeBlock language="redis" code={`SET dasher:lock:{dasher_id} {order_id} NX EX 30`} />
            <ul>
              <li><strong>NX</strong>: Atomically set only if the key does not already exist.</li>
              <li><strong>EX</strong>: Set a 30-second TTL to prevent deadlock if the worker crashes.</li>
            </ul>
            <p>If SET succeeds, the worker owns the dasher assignment and sends the dispatch offer. If SET fails, the dasher is already locked, so the worker advances to the next candidate. On dasher acceptance or decline, the worker immediately releases the Redis lock.</p>
            <p><strong>Advantage:</strong> Simple implementation with sub-millisecond Redis latency. <strong>Drawback:</strong> False exclusion occurs if a dasher is locked for 30 seconds when an order is declined. <strong>Mitigation:</strong> Enforce a 15-second response window with immediate lock release on decline.</p>
            <h4>Solution 2: Optimistic Concurrency Control in Database</h4>
            <CodeBlock language="sql" code={`UPDATE dashers
SET current_order_count = current_order_count + 1,
    version = version + 1
WHERE dasher_id = ? AND current_order_count < 2 AND version = ?`} />
            <p>If <code>rows_affected == 1</code>, assignment succeeds with atomic concurrency protection. If <code>rows_affected == 0</code>, a concurrent update has occurred, so retry with the next candidate dasher.</p>
            <p><strong>Advantage:</strong> Eliminates external lock management by leveraging transactional database state. <strong>Drawback:</strong> Incurs higher latency due to relational database round-trips.</p>
            <h4>Solution 3: Centralized Single-Writer Queue per Spatial Zone (Production Standard)</h4>
            <p>Partition the metropolitan area into spatial zones using Uber H3 resolution-7 hexagons. Assign exactly one dispatch worker per zone to act as the authoritative single writer. The worker consumes orders from the Kafka partition mapped to that specific zone. Because processing is serialized per zone, race conditions are eliminated by design.</p>
            <p><strong>Advantage:</strong> Zero lock contention with natural support for 30-second batch matching algorithms. <strong>Drawback:</strong> Orders near zone perimeters might miss optimal couriers positioned across the boundary. <strong>Mitigation:</strong> Configure zones with a 1 km overlap, enabling workers to query adjacent zone candidates.</p>
            <p><strong>Recommendation:</strong> Adopt Solution 3 for large-scale multi-city deployments (DoorDash production pattern). Use Solution 1 for earlier stage architectures or simpler single-city setups.</p>
          </section>

          <section>
            <h3>Order State Machine Failure Scenarios</h3>
            <p>
              Handling real-world operational anomalies across disconnected restaurant tablets, offline couriers, failed payment captures, and mid-prep cancellations requires explicit recovery state machines.
            </p>
            <h4>Scenario 1: Restaurant tablet disconnects after order confirmation</h4>
            <p>Detection: Heartbeat signal absent from restaurant tablet for 2 minutes.</p>
            <FlowList items={[
              { title: "T+2 min", children: "Dispatch automated SMS notification to restaurant contact number." },
              { title: "T+5 min", children: "Trigger automated phone call with IVR prompt asking the kitchen to confirm." },
              { title: "T+8 min", children: "If no response received, automatically cancel order." },
            ]} />
            <p>Compensation: Refund customer in full and release courier assignment. Customer UX: Notify customer of restaurant unavailability and recommend nearby alternatives.</p>
            <p><strong>Edge case:</strong> The kitchen prepared food before the tablet lost connectivity. When the tablet reconnects, the system checks cancellation state. If food was prepared, the platform covers costs under partnership SLA guarantees.</p>
            <h4>Scenario 2: Dasher mobile application crashes during delivery transit (PICKED_UP state)</h4>
            <p>Detection: GPS telemetry stream absent for 3 consecutive minutes.</p>
            <FlowList items={[
              { title: "T+3 min", children: "Dispatch push notification and SMS alert to courier." },
              { title: "T+5 min", children: "Trigger automated phone call to courier device." },
              { title: "T+8 min", children: "If courier remains unreachable, evaluate reassignment." },
            ]} />
            <p>If the courier already picked up the food and went offline, the customer receives a full refund and remake. If the courier reconnects, resume tracking and publish an updated ETA.</p>
            <p><strong>Prevention:</strong> Require proof of pickup where the courier scans or enters the restaurant verification code.</p>
            <h4>Scenario 3: Payment capture fails following successful delivery</h4>
            <p>Payment is authorized at checkout and captured upon courier delivery confirmation.</p>
            <ul>
              <li>Retry capture 3 times using exponential backoff.</li>
              <li>If all retries fail, route the transaction to an asynchronous payment recovery queue.</li>
              <li>Restaurant and dasher receive full payment while the platform absorbs transient risk.</li>
              <li>Enforce an idempotency key on payment capture to guarantee customers are never charged twice.</li>
              <li>Flag the account for mandatory upfront payment capture on subsequent orders.</li>
            </ul>
            <h4>Scenario 4: Customer requests cancellation during food preparation (PREPARING state)</h4>
            <ContentTable
              headers={["Lifecycle state", "Cancellation policy"]}
              rows={[
                { "Lifecycle state": "PLACED (unconfirmed)", "Cancellation policy": "Full refund is issued with zero merchant penalty." },
                { "Lifecycle state": "CONFIRMED (not yet cooking)", "Cancellation policy": "Full refund is issued and restaurant receives nominal courtesy fee." },
                { "Lifecycle state": "PREPARING", "Cancellation policy": "Partial 50% refund is issued and restaurant retains food preparation reimbursement." },
                { "Lifecycle state": "READY or PICKED_UP", "Cancellation policy": "No refund is permitted because food is prepared and courier is en route." },
              ]}
            />
            <p><strong>Cost settlement:</strong> The platform absorbs costs for early cancellations as merchant acquisition expense. The customer covers preparation costs once kitchen cooking is actively underway. Restaurants always receive full compensation for ingredients and labor once preparation begins.</p>
          </section>

          <section>
            <h3>Real-Time Tracking Data Flow</h3>
            <div className="stack-sm">
              <p>
                End-to-end telemetry architecture streaming vehicle coordinates from couriers to waiting customers while filtering GPS noise and snapping positions to road networks.
              </p>
              <AsciiDiagram diagram={realtimeTrackingDataFlow} />

              <h4>GPS Optimization (Adaptive Frequency)</h4>
              <ul>
                <li><strong>Dasher stationary (speed = 0)</strong>: Update every 30 seconds to conserve mobile battery.</li>
                <li><strong>Dasher walking to restaurant (&lt; 5 km/h)</strong>: Update every 10 seconds.</li>
                <li><strong>Dasher driving (&gt; 10 km/h)</strong>: Update every 4 seconds.</li>
                <li><strong>Dasher approaching customer (&lt; 500m)</strong>: Update every 2 seconds for highly precise final arrival estimation.</li>
              </ul>

              <h4>GPS Jitter & Noise Handling (Kalman Filtering)</h4>
              <p>
                Raw mobile GPS suffers from a ±10–30 meter inaccuracy due to atmospheric distortions and urban canyons caused by multipath reflection off skyscrapers. Without smoothing, the customer interface would display the courier jumping between buildings or crossing rivers erratically.
              </p>
              <p>
                We apply a <strong>Kalman Filter</strong> to predict the next logical coordinates using the dasher&apos;s previous speed, heading, and current reading, heavily discounting GPS measurements when the sensor reports low confidence.
              </p>

              <h4>Map Snapping</h4>
              <p>
                After Kalman filtering, the coordinate stream is snapped onto the nearest road segment utilizing the local street map graph database (such as OpenStreetMap or Google Roads API), ensuring the vehicle is cleanly displayed driving down active streets.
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
