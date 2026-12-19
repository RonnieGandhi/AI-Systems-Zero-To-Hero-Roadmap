import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Orders / day", calculation: "Given (assumption documented in value)", value: "10M" },
  { metric: "Orders / sec", calculation: "10M ÷ 86400", value: "~115 average, 10K platform-wide peak (about 87x)" },
  { metric: "Peak orders / sec (platform-wide)", calculation: "1M orders (10% of 10M) in a 100 s sale window ÷ 100 s", value: "10K across all merchants and SKUs" },
  { metric: "Order status checks / day", calculation: "Given (assumption documented in value)", value: "50M" },
  { metric: "Avg items per order", calculation: "Given (typical workload assumption)", value: "3" },
  { metric: "Order record size", calculation: "Given", value: "~5 KB (with items, addresses, payment)" },
  { metric: "Storage / day", calculation: "10M x 5 KB", value: "50 GB" },
  { metric: "Storage / year", calculation: "Given", value: "~18 TB" },
];

const placeOrderApi = `POST /api/v1/orders
Idempotency-Key: "order-abc-123"
{
  "items": [
    {"sku_id": "SKU-123", "quantity": 2, "price": 29.99},
    {"sku_id": "SKU-456", "quantity": 1, "price": 49.99}
  ],
  "shipping_address": { "street": "...", "city": "...", "zip": "...", "country": "US" },
  "payment_method_id": "pm-uuid",
  "delivery_preference": "standard"
}
Response: 201 Created
{
  "order_id": "order-uuid",
  "status": "payment_pending",
  "estimated_delivery": "2026-03-18",
  "total": 109.97,
  "shipments": [
    {"shipment_id": "ship-1", "items": ["SKU-123","SKU-456"], "warehouse": "WH-NYC"}
  ]
}`;

const getOrderApi = `GET /api/v1/orders/{order_id}
Response: 200 OK
{
  "order_id": "order-uuid",
  "status": "shipped",
  "placed_at": "2026-03-14T10:00:00Z",
  "items": [...],
  "shipments": [
    {"shipment_id": "ship-1", "status": "in_transit", "carrier": "FedEx",
     "tracking_number": "794644790132", "estimated_delivery": "2026-03-18",
     "tracking_url": "https://fedex.com/track?id=794644790132"}
  ],
  "payment": { "method": "Visa ending 4242", "amount": 109.97, "status": "captured" }
}`;

const cancelOrderApi = `POST /api/v1/orders/{order_id}/cancel
{ "reason": "changed_mind" }
Response: 200 OK
{ "status": "cancelled", "refund_amount": 109.97, "refund_status": "processing" }`;

const returnOrderApi = `POST /api/v1/orders/{order_id}/return
{
  "items": [{"sku_id": "SKU-123", "quantity": 1, "reason": "defective"}],
  "return_method": "mail"
}
Response: 200 OK
{
  "return_id": "ret-uuid",
  "return_label_url": "https://s3.../return-label.pdf",
  "refund_amount": 29.99,
  "refund_status": "pending_return_receipt"
}`;

const pgOrders = `CREATE TABLE orders (
    order_id        UUID PRIMARY KEY,
    user_id         UUID NOT NULL,
    status          VARCHAR(30) NOT NULL DEFAULT 'placed',
    subtotal        DECIMAL(10,2),
    tax             DECIMAL(10,2),
    shipping_cost   DECIMAL(10,2),
    total           DECIMAL(10,2),
    currency        CHAR(3) DEFAULT 'USD',
    shipping_address JSONB,
    payment_method_id VARCHAR(64),
    payment_status  VARCHAR(20),
    idempotency_key VARCHAR(64) UNIQUE,
    placed_at       TIMESTAMPTZ DEFAULT NOW(),
    updated_at      TIMESTAMPTZ DEFAULT NOW(),
    INDEX idx_user (user_id, placed_at DESC),
    INDEX idx_status (status)
);

CREATE TABLE order_items (
    item_id         BIGSERIAL PRIMARY KEY,
    order_id        UUID NOT NULL REFERENCES orders(order_id),
    sku_id          VARCHAR(50) NOT NULL,
    quantity        INT NOT NULL,
    unit_price      DECIMAL(10,2),
    total_price     DECIMAL(10,2),
    shipment_id     UUID,
    status          VARCHAR(20) DEFAULT 'active',
    INDEX idx_order (order_id)
);

CREATE TABLE shipments (
    shipment_id     UUID PRIMARY KEY,
    order_id        UUID NOT NULL REFERENCES orders(order_id),
    warehouse_id    VARCHAR(50),
    carrier         VARCHAR(20),
    tracking_number VARCHAR(64),
    status          VARCHAR(30) DEFAULT 'pending',
    shipped_at      TIMESTAMPTZ,
    delivered_at    TIMESTAMPTZ,
    INDEX idx_order (order_id),
    INDEX idx_tracking (tracking_number)
);

CREATE TABLE order_state_log (
    log_id          BIGSERIAL PRIMARY KEY,
    order_id        UUID NOT NULL,
    from_state      VARCHAR(30),
    to_state        VARCHAR(30) NOT NULL,
    actor           VARCHAR(50),
    reason          TEXT,
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    INDEX idx_order (order_id, created_at)
);

CREATE TABLE returns (
    return_id       UUID PRIMARY KEY,
    order_id        UUID NOT NULL,
    user_id         UUID NOT NULL,
    status          VARCHAR(20) DEFAULT 'initiated',
    refund_amount   DECIMAL(10,2),
    reason          TEXT,
    return_label_url TEXT,
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    INDEX idx_order (order_id)
);`;

const redisOrders = `# Order status cache (avoids direct database queries for polling)
order_status:{order_id}   --> Hash { status, tracking, updated_at }
TTL: 300

# Idempotency token cache (prevents duplicate checkout execution)
idempotency:{key}         --> order_id (if already processed)
TTL: 86400

# User recent orders list (for rapid profile loading)
user_orders:{user_id}     --> List of order_ids (last 20)
TTL: 3600`;

const kafkaOrders = `Topic: order-events       (placed, confirmed, shipped, delivered: captures state transitions)
Topic: payment-events     (payment authorization outcome consumed by order orchestrator)
Topic: shipment-events    (carrier checkpoint updates from tracking webhooks)
Topic: return-events      (return initiated, parcel received, refund authorized)`;

const ftRows = [
  { concern: "Duplicate order placement", solution: "Idempotency keys generated per checkout session enforced via database UNIQUE constraints." },
  { concern: "Payment succeeds but order update fails", solution: "Saga compensation pattern where payment events reconcile into order state and background workers resolve stranded charges." },
  { concern: "Inventory reserved but payment fails", solution: "Compensating release action triggered on payment failure, backed by a TTL-based auto-release timer." },
  { concern: "State machine corruption", solution: "Strict transition validation enforced in application logic, verified with an append-only order_state_log table." },
  { concern: "Carrier webhook failure", solution: "Scheduled poller querying carrier tracking endpoints every 30 minutes for all active in-transit shipments." },
  { concern: "Database node failure", solution: "PostgreSQL synchronous standby replication ensuring zero data loss failovers." },
];

const kafkaEventDesign = `Topic: order-events
  Partitions: 128
  Partition key: order_id (preserves per-order state transition ordering)
  Retention: 30 days (allows saga replay and regulatory audit compliance)
  Replication factor: 3, min.insync.replicas: 2

Producer: Order Service following PostgreSQL transaction commit (transactional outbox pattern)
  Event: { order_id, user_id, status, items[], payment_id, timestamp }

Consumer groups:
  1. notification: email, SMS, and push alerts on confirmed, shipped, and delivered states
  2. shipping: generates shipping labels and assigns carriers upon payment confirmation
  3. search-indexer: CDC to Elasticsearch for customer service dashboard queries
  4. analytics: ClickHouse order funnel metrics
  5. recommendation: co-purchase association mining

Topic: payment-events (success or failure) -> Order Service saga compensation
Topic: shipment-events (carrier webhooks) -> Tracking Service
Topic: return-events (initiated, received, refunded) -> Inventory release workflows

Sync path: POST /orders saga (inventory reservation and payment authorization) in under 500 ms.
Async path: notifications, warehouse label generation, and search indexing never block order confirmation.
DLQ: order-events-dlq, triggering alerts when consumer lag exceeds 60 seconds.`;

const commonApiErrors = buildApiErrors(["payment"], []);

export const content: ProblemContent = {
  slug: "69-order-management-system",
  quickCard: {
    kind: "hld",
    archetype: "A write-critical order lifecycle spanning payment, inventory and shipping, where an orchestrated saga plus idempotency keys replaces 2PC.",
    decisions: [
      { choice: "Orchestrated saga instead of 2PC", why: "2PC holds locks across services and makes the coordinator a SPOF. Each saga step commits locally and compensates in reverse order." },
      { choice: "Client-generated `Idempotency-Key` checked in Redis, then PostgreSQL", why: "A UNIQUE constraint on `idempotency_key` means retries return the same order. `idempotency:{key}` is cached for 24 hours." },
      { choice: "Validated state machine with append-only `order_state_log`", why: "Illegal transitions return 409 Conflict, and every change is recorded, so state corruption is detectable." },
      { choice: "Transactional outbox to Kafka `order-events`", why: "Notifications, labels and search indexing stay async. Keying by `order_id` preserves per-order transition ordering." },
      { choice: "Derive parent order state from child shipments", why: "Each warehouse shipment has its own carrier and tracking. Any SHIPPED shipment makes the order PARTIALLY_SHIPPED." },
    ],
    numbers: [
      { label: "orders per day", value: "10M" },
      { label: "platform-wide peak placements per second", value: "10K" },
      { label: "place order p99", value: "< 500 ms" },
      { label: "order storage per year", value: "~18 TB" },
    ],
    failures: [
      { what: "Payment captured but the order update fails", fix: "Payment events reconcile into order state, and a background job polls the provider for orphaned authorizations and refunds." },
      { what: "Inventory reserved but payment declined", fix: "The saga releases the holds and marks the order `PAYMENT_FAILED`. A 10-minute reservation TTL is the fallback." },
      { what: "Carrier webhook never arrives", fix: "A worker polls carrier APIs every 30 minutes for in-transit shipments and alerts support after 7 days with no update." },
    ],
    followUps: [
      "A user double-clicks Place Order after a timeout. How do you guarantee exactly one order and one charge?",
      "What does the 10K per second peak count, and how does placement hold up at that rate during a sale?",
      "How do you cancel one item of a split order after the other shipment has already left?",
    ],
  },
  category: "commerce-marketplace",
  difficulty: "medium",
  companies: ["Amazon", "Walmart", "Shopify", "Uber"],
  apiErrorDomains: ["payment"],
  relatedConcepts: ["11-distributed-transactions-2pc-vs-saga", "30-microservices-patterns-strangler-saga-outbox", "17-message-queues-fundamentals", "31-system-design-interview-patterns"],
  seniorDepth: {
    slug: "69-order-management-system",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Order state machine, idempotent order creation, PostgreSQL source of truth, and Redis status caching.",
      arch50: "Saga orchestration integrating inventory and payment, carrier webhook ingestion, and return refund lifecycles.",
      arch75: "Staff: scaling to 10M orders per day, 10K platform-wide peak placement throughput, immutable state_log audit trails, and carrier discrepancy reconciliation."
    },
    preamble: {
      prompt: "Design an order management system supporting order placement, lifecycle tracking through multi-warehouse fulfillment, cancellations, returns, and distributed saga coordination across payment and inventory.",
      clarifyingQuestions: [
        { question: "Peak order placement throughput?", why: "The 10K per second figure counts platform-wide order placements across all merchants and SKUs, not one hot item. It is derived as 10% of 10M daily orders (1M) landing in a 100 second sale window, against an average of 115 per second, and it sizes database write capacity. A single hot item is far lower because stock caps it at 33 to 200 reservations per second per 1,000 units, as covered in the Flash Sale System." },
        { question: "Synchronous vs asynchronous payment handling?", why: "A distributed saga model uses payment event publishing to advance states and triggers compensating steps on failure." },
        { question: "Support for split shipments?", why: "Orders containing items across multiple warehouses require dynamic splitting into independent shipment records." },
        { question: "Returns and refund scope?", why: "A reverse saga orchestrates return label generation, warehouse receipt confirmation, and payment refund processing." }
      ],
      inScope: ["Order placement and cancellation", "Finite state machine", "Payment saga orchestration", "Shipment tracking", "Returns and refunds", "Idempotency safeguards"],
      outOfScope: ["Inventory service internals", "Payment gateway integration", "Warehouse pick and pack execution"],
      assumptions: ["10M orders per day, 50M status queries daily, 18 TB per year storage accumulation, and 99.99% durability."]
    },
    probes: [
      { question: "How is the order state machine structured?", answer: "Transitions flow as placed -> payment_pending -> paid -> processing -> shipped -> delivered, with terminal branches for cancelled and returned. Valid transitions are enforced in application code and recorded in an immutable order_state_log. Illegal transitions return 409 Conflict. A Redis cache under order_status:{id} with a 300-second TTL absorbs polling reads.", level: "senior" },
      { question: "How does the system ensure idempotent order placement?", answer: "Clients submit an Idempotency-Key header on POST /orders. The service enforces a UNIQUE constraint in PostgreSQL and caches the key in Redis under idempotency:{key} -> order_id for 24 hours. Duplicate submissions return the identical 201 response body without re-charging the buyer.", level: "senior" },
      { question: "What happens if payment succeeds but the order record update fails?", answer: "Under saga orchestration, the payment service publishes a payment-events record. The order service consumer processes this event and transitions order state to paid. If the consumer misses the event, a background reconciliation cron polls payment provider APIs for orphaned authorizations and initiates compensation refunds if fulfillment cannot proceed.", level: "senior" },
      { question: "How does the system compensate when inventory is reserved but payment fails?", answer: "The saga orchestrator triggers compensating actions upon receiving payment_failed: it releases warehouse inventory holds and updates order status to payment_failed. A 10-minute reservation TTL acts as an automatic fallback.", level: "staff" },
      { question: "How are missed carrier webhooks handled?", answer: "A scheduled worker polls carrier APIs every 30 minutes for all orders in SHIPPED status, reconciling tracking_number checkpoints into the shipments table and triggering push notifications upon delivery.", level: "senior" },
      { question: "How does the architecture sustain 10K orders per second at peak?", answer: "The 10K counts platform-wide placements across all merchants and SKUs, derived as 1M orders (10% of 10M per day) in a 100 second window, about 87x the 115 per second average. It is not one hot item, because a single item is capped by its stock, so the single hot item case belongs to the Flash Sale System design with its queue and Redis reservation. Here order tables are spread across shards, for example 16 shards by user_id at roughly 600 placements per second each. Order tables are sharded by user_id or hash ranges. Non-critical operations stream to Kafka via the transactional outbox pattern. The synchronous path executes only the essential INSERT into orders and order_items, while read queries leverage Redis caching and read replicas.", level: "staff" }
    ],
    evolution: [
      { phase: "Phase 1: Monolithic PostgreSQL", description: "Single relational database with synchronous payment authorization.", components: ["PostgreSQL"], trigger: "Tight coupling between inventory and payment leading to high latency and failure cascades" },
      { phase: "Phase 2: Saga with Kafka Orchestration", description: "Event-driven saga orchestration using order-events, payment-events, and inventory confirmation.", components: ["Kafka", "Order Service Orchestrator", "Redis Status Cache"], trigger: "Scaling past 10M orders per day across microservices" },
      { phase: "Phase 3: Multi-Shipment and Reverse Returns", description: "Dynamic warehouse shipment splitting, carrier webhook integration, and reverse refund sagas.", components: ["Shipment Service", "Returns Service", "State Audit Log"], trigger: "Multi-warehouse fulfillment and cross-border carrier tracking demands" }
    ],
    operational: {
      slos: [
        { metric: "Place order p99", target: "< 500 ms", rationale: "Synchronous checkout path including inventory reservation and order creation" },
        { metric: "Status query p99", target: "< 50 ms", rationale: "Absorbed primarily by Redis caching under 50M daily status checks" },
        { metric: "State machine integrity", target: "100% valid transitions", rationale: "Verified via immutable audit state logs" }
      ],
      incidents: [
        { scenario: "Duplicate order submissions", detection: "Unique constraint violations on idempotency_key", mitigation: "Return existing order details from cache and refund duplicate payment captures if detected" },
        { scenario: "Orders stalled in payment_pending", detection: "Order records remaining in payment_pending for over 1 hour", mitigation: "Automated reconciliation job releases inventory reservations and transitions orders to cancelled" },
        { scenario: "Missing carrier delivery updates", detection: "Orders marked SHIPPED with no carrier update for more than 7 days", mitigation: "Automated tracking polling cron queries carrier endpoints and alerts support" }
      ],
      costDrivers: ["PostgreSQL storage volume at 18 TB per year", "Kafka cluster partition retention", "Redis cluster caching footprint"],
      multiRegion: "Orders are pinned to the user home region for tax calculation and warehouse allocation. Cross-region order processing routes through standardized global messaging topics."
    }
  },
  title: "Design an Order Management System",
  order: 69,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Align with your interviewer on the order lifecycle scope. Inquire whether split multi-warehouse shipments, return workflows, and carrier tracking integration fall within the required design boundaries.</p>
          <ul>
            <li><strong>Place order</strong>: Convert active cart items from the <Link prefetch={false} href="/system-design/problems/67-shopping-cart-system" className="content-internal-link">Shopping Cart System</Link> into a confirmed order with shipping addresses, payment methods, and delivery tiers.</li>
            <li><strong>Order lifecycle management</strong>: Progress orders through a finite state machine: placed, payment_confirmed, processing, shipped, out_for_delivery, delivered, returned, and cancelled.</li>
            <li><strong>Multi-item split shipments</strong>: Split single orders across multiple warehouses or third-party sellers into independent shipment tracking records.</li>
            <li><strong>Real-time order tracking</strong>: Ingest carrier status updates (FedEx, UPS, USPS) via webhooks and polling to surface live transit checkpoints.</li>
            <li><strong>Returns and refunds</strong>: Provide customer return initiation, generate printable return labels, and authorize automated refunds upon warehouse receipt.</li>
            <li><strong>Order history and search</strong>: Enable customers and support agents to search, filter, and review historic orders.</li>
            <li><strong>Customer notifications</strong>: Dispatch email, SMS, and push alerts at every meaningful lifecycle transition.</li>
            <li><strong>Automated invoice generation</strong>: Generate immutable PDF invoices stored in object storage upon payment authorization.</li>
            <li><strong>Order cancellation</strong>: Permit full or partial order cancellations prior to physical warehouse dispatch.</li>
            <li><strong>Address and preference modifications</strong>: Allow shipping address modifications before orders reach the warehouse processing cutoff.</li>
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
          <p>Interviewers focus primarily on ACID state transition guarantees and saga orchestration across payment and inventory services. Emphasize idempotency during order placement, because network retries are inevitable at 10M daily orders.</p>
          <ul>
            <li><strong>Strong Consistency</strong>: Enforce strict ACID guarantees across order states to eliminate lost orders and phantom charges.</li>
            <li><strong>High Availability</strong>: Achieve 99.99% uptime because checkout degradation immediately blocks commercial revenue.</li>
            <li><strong>Low Latency</strong>: Return initial order placement confirmations in under 2 seconds, including inventory hold and payment handoff.</li>
            <li><strong>Scalability</strong>: Support 10M+ orders daily and handle 50M+ status inquiries, scaling to a platform-wide peak of 10K order placements per second (about 87x the 115 per second average, derived from 10% of 10M daily orders landing in a 100 second sale window) across all merchants and items. The single hot item case, where one SKU has limited stock behind a queue, is designed in the <Link prefetch={false} href="/system-design/problems/68-flash-sale-system" className="content-internal-link">Flash Sale System</Link>, which feeds this service at far lower per-item rates.</li>
            <li><strong>Idempotency</strong>: Ensure accidental double submissions or client retry storms never create duplicate orders or bill customers twice.</li>
            <li><strong>Comprehensive Auditability</strong>: Record every state mutation in an append-only, immutable audit trail.</li>
            <li><strong>Long-Term Durability</strong>: Retain finalized order records for 7+ years to comply with statutory accounting and tax regulations.</li>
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
          <p>Examine throughput and capacity numbers before proposing relational database partitioning schemes. Daily order volume and status read frequencies establish the read-to-write ratio, while multi-year regulatory retention mandates a tiered archiving strategy.</p>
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
            <p className="text-sm text-muted">In the room: say saga with compensating steps rather than 2PC, because payment, inventory, and shipping cannot share one distributed lock.</p>
          </div>

          <p>Walk your interviewer through the distributed saga workflow. Orders serve as the authoritative system of record in PostgreSQL, while payment, inventory, and shipping coordinate through asynchronous event topics with an immutable state log for every transition, and I draw each downstream service as an asynchronous compensating step rather than a 2PC participant.</p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Order State Machine",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Lifecycle State Transitions</h3>
            <p>Every saga progression maps directly to a validated transition in the state machine. State transitions represent append-only facts, and invalid state jumps are rejected at the API gateway rather than patched silently in the database.</p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Order state changes publish to an event streaming bus using the transactional outbox pattern. Downstream consumers for warehouse fulfillment, notification dispatch, and search indexing operate asynchronously, completely decoupled from the synchronous place-order path. Learn more in <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues Fundamentals</Link>.</p>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Order Placement: Saga Pattern",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Distributed Saga Orchestration</h3>
            <p>The saga pattern is the central architecture topic for distributed order workflows. Walk through each sequential forward step and its corresponding compensating transaction before detailing service boundaries. For a detailed breakdown of 2PC vs Saga, review <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link> and <Link prefetch={false} href="/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox" className="content-internal-link">Microservices Patterns: Saga and Outbox</Link>.</p>
            <p>Step 1 records the initial order entity, Step 2 reserves inventory in the <Link prefetch={false} href="/system-design/problems/66-inventory-management-system" className="content-internal-link">Inventory Management System</Link>, Step 3 captures payment, and Step 4 confirms the order. If any step fails, compensating transactions execute in reverse order to release holds and restore consistency.</p>
            <CodeBlock language="text" code={`Placing an order involves multiple services. Use SAGA pattern (not 2PC):

Step 1: Create order (Order Service)
  INSERT order with status = 'PLACED'
  
Step 2: Reserve inventory (Inventory Service)
  For each item: reserve stock at selected warehouse
  If ANY item out of stock --> compensate: cancel order, release other reservations
  
Step 3: Charge payment (Payment Service)
  Authorize + capture payment
  If payment fails --> compensate: release all inventory reservations, mark order PAYMENT_FAILED
  
Step 4: Confirm order (Order Service)
  Update status = 'PAYMENT_CONFIRMED'
  Publish order-confirmed event
  
Step 5 (async): Generate invoice, send confirmation email, update analytics

Saga compensation (rollback):
  If Step 3 fails (payment declined):
    - Undo Step 2: release inventory reservations
    - Undo Step 1: mark order as PAYMENT_FAILED
    - Notify user: "Payment failed. Your items are still in your cart."

  If Step 2 fails (out of stock):
    - Undo Step 1: mark order as CANCELLED
    - Notify user: "Sorry, [item] is no longer available."

Why SAGA (not distributed transaction / 2PC)?
  2PC: requires all services to hold locks simultaneously --> blocks everything if one is slow
  SAGA: each step commits independently; compensating transactions undo on failure
  At e-commerce scale, SAGA is the industry standard (Amazon, Shopify, etc.)`} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Split Shipments",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Multi-Warehouse Fulfillment</h3>
            <p>Multi-warehouse orders represent a common real-world operational requirement. Explain how parent order states derive dynamically from child shipment states, ensuring partial shipments and cancellations compose cleanly.</p>
            <CodeBlock language="text" code={`Split Shipments: Multi-Warehouse Example:

An order with 3 items sourced from different warehouses is automatically split:
- Item A: only available at WH-NYC
- Item B: only available at WH-LAX
- Item C: available at both warehouses, allocated to WH-NYC due to regional proximity

Result: 2 independent shipments:
- Shipment 1 (WH-NYC): Item A + Item C -> FedEx tracking ID 12345
- Shipment 2 (WH-LAX): Item B -> UPS tracking ID 67890

Each shipment has its own tracking, carrier, state machine, and EDD.
Parent order state is derived:
- If any shipment SHIPPED -> order = PARTIALLY_SHIPPED
- All shipments DELIVERED -> order = DELIVERED
- Partial cancellation cancels one shipment independently.`} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Idempotent Order Placement",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Client-Generated Idempotency Keys</h3>
            <p>Network timeouts during checkout are guaranteed at massive scale, so interviewers expect client-generated idempotency tokens rather than relying solely on server-side deduplication.</p>
            <CodeBlock language="text" code={`Problem: User clicks "Place Order" and network times out. User clicks again.
  Without idempotency: two identical orders created, charged twice.

Solution:
  Client generates idempotency_key (UUID) on checkout page load.
  Both clicks send same idempotency_key.
  
  Server:
    1. Check Redis: GET idempotency:{key}
       If exists --> return cached order (already processed)
    2. Check PostgreSQL: SELECT order_id FROM orders WHERE idempotency_key = ?
       If exists --> return existing order
    3. If neither exists --> proceed with order creation
    4. After creation: SET idempotency:{key} {order_id} in Redis (TTL 24h)
    
  Result: exactly one order, regardless of retries.`} />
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
            <h3>Order Endpoints</h3>
            <p>The order API exposes idempotent resource operations for order creation, tracking queries, customer-initiated cancellations, and returns.</p>
            <h4>Place Order</h4>
            <CodeBlock language="http" code={placeOrderApi} />
            <h4>Get Order Status</h4>
            <CodeBlock language="http" code={getOrderApi} />
            <h4>Cancel Order</h4>
            <CodeBlock language="http" code={cancelOrderApi} />
            <h4>Initiate Return</h4>
            <CodeBlock language="http" code={returnOrderApi} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <p>Structured error contracts returned for payment declines, inventory exhaustion, and invalid state transitions.</p>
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
            <h3>PostgreSQL: Source of Truth</h3>
            <p>Normalized relational schemas persist parent orders, line items, warehouse shipments, returns, and the immutable transition audit log.</p>
            <CodeBlock language="sql" code={pgOrders} />
          </section>
          <section>
            <h3>Redis: Caching and Idempotency</h3>
            <p>Fast in-memory structures cache order tracking summaries for status polling and enforce 24-hour idempotency deduplication.</p>
            <CodeBlock language="text" code={redisOrders} />
          </section>
          <section>
            <h3>Kafka Event Streaming Specifications</h3>
            <p>State changes stream across dedicated event partitions to synchronize payment, shipping, and reverse return lifecycles.</p>
            <CodeBlock language="text" code={kafkaOrders} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />,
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
                <strong>25-minute pacing strategy</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Prioritize state transitions and saga compensation mechanics before detailing carrier webhooks or analytics CDC pipelines.</p>
                <ul className="minute-cut-list">
                  <li>Order state machine: CREATED to PAYMENT_PENDING to SHIPPED (5 min)</li>
                  <li>Saga orchestration over 2PC: reserve to pay to ship (6 min)</li>
                  <li>Idempotency keys on place-order API (5 min)</li>
                  <li>PostgreSQL ACID writes with Kafka for downstream events (5 min)</li>
                  <li>Warehouse pick lists and email notifications via async consumers (4 min)</li>
                </ul>
              </li>
              <li>Lead with the order state machine: CREATED to PAYMENT_PENDING to CONFIRMED to SHIPPED to DELIVERED, ensuring each transition is recorded as an immutable event rather than a silent database overwrite.</li>
              <li>Explain saga orchestration over 2PC: reserve inventory, charge payment, and create shipments, with compensating transactions automatically rolling back on failure.</li>
              <li>Cover idempotency keys on order placement: at 10M orders per day, even a 1% retry rate creates 100K potential duplicate charges without deduplication.</li>
              <li>Walk through PostgreSQL as the write path for ACID state transitions, accompanied by Elasticsearch as the read path for customer-service search via change data capture.</li>
              <li>Mention Kafka events for downstream consumers such as warehouse pick lists, email notifications, and analytics, none of which block the synchronous order confirmation response.</li>
              <li>Discuss cancellation rules: only allow cancellations prior to the SHIPPED state, triggering inventory release and payment refund as compensating steps.</li>
              <li>Common pitfall: attempting two-phase commit across inventory, payment, and shipping, where one slow dependency locks all participants and the coordinator turns into a single point of failure.</li>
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
            <h3>Consistency vs Availability in Order Orchestration</h3>
            <p>Distributed order systems balance strong consistency against overall availability, using saga compensating actions rather than rigid two-phase commit protocols.</p>
          </section>
          <section>
            <h3>Saga vs 2PC for Distributed Order Placement</h3>
            <CodeBlock language="text" code={`2PC (Two-Phase Commit):
  Coordinator asks all services: "Can you commit?"
  All say yes --> "Commit." All commit atomically.
  
  Problems at e-commerce scale:
  - Coordinator is SPOF
  - All services hold locks during prepare phase --> latency, blocking
  - If any service is slow --> ALL are blocked
  - Not supported across heterogeneous systems (different DBs, services)

Saga (Choreography or Orchestration):
  Each step commits locally. Failures trigger compensating transactions.
  
  Choreography: each service publishes event; next service reacts
    Order created --> Inventory listens, reserves stock --> Payment listens, charges
    Loose coupling but hard to debug (no central view of saga progress)
  
  Orchestration (recommended): central orchestrator coordinates steps
    Order Service calls Inventory, then Payment, then Shipping
    On failure: orchestrator calls compensating actions in reverse order
    Easy to monitor, debug, and modify

  Trade-off:
    2PC: strong consistency, but fragile and slow at scale
    Saga: eventual consistency during saga execution, but resilient and fast
    For e-commerce: Saga is the clear winner. Brief inconsistency during
    the 2-second order placement window is acceptable.`} />
          </section>
          <section>
            <h3>Order Search: Why Elasticsearch</h3>
            <CodeBlock language="text" code={`Customer service needs: "Find all orders for user X with product Y shipped in March"

PostgreSQL can do this, but:
  - Full-text search across product names, addresses is slow
  - Complex compound filters with pagination are expensive
  - At 10M orders/day, queries slow down without heavy indexing

Elasticsearch:
  - Index order data (denormalized): order_id, user, items, status, dates
  - Support full-text search + filters + aggregations
  - Sub-200ms response for complex queries
  
  CDC pipeline: PostgreSQL --> Debezium --> Kafka --> ES consumer --> Elasticsearch
  Lag: < 5 seconds from order placed to searchable in ES
  
  Use PostgreSQL for: order placement, state transitions (ACID)
  Use Elasticsearch for: search, customer service dashboard, analytics queries`} />
          </section>
        </div>
      ),
    },
  ],
};
