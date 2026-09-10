import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";

const capacityRows = [
  { metric: "Orders / day", calculation: "Given (assumption documented in value)", value: "10M" },
  { metric: "Orders / sec", calculation: "10M ÷ 86400", value: "~115 (peak 10K during sales)" },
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

const redisOrders = `# Order status cache (avoid DB hit for frequent polling)
order_status:{order_id}   --> Hash { status, tracking, updated_at }
TTL: 300

# Idempotency (prevent duplicate order placement)
idempotency:{key}         --> order_id (if already processed)
TTL: 86400

# User's recent orders (for quick display)
user_orders:{user_id}     --> List of order_ids (last 20)
TTL: 3600`;

const kafkaOrders = `Topic: order-events       (placed, confirmed, shipped, delivered -- all state transitions)
Topic: payment-events     (payment success/failure -- consumed by order service)
Topic: shipment-events    (tracking updates from carrier webhooks)
Topic: return-events      (return initiated, received, refunded)`;

const ftRows = [
  { concern: "Duplicate order", solution: "Idempotency key (unique per checkout attempt); DB UNIQUE constraint" },
  { concern: "Payment succeeds but order update fails", solution: "Saga with compensation: payment service publishes event; order service consumes and updates; if missed, reconciliation job retries" },
  { concern: "Inventory reserved but payment fails", solution: "Compensation step releases inventory; TTL-based reservation auto-expires" },
  { concern: "State machine corruption", solution: "Valid transitions enforced in code + DB CHECK constraint; state_log is immutable audit trail" },
  { concern: "Carrier webhook missed", solution: "Poll carrier API every 30 min for orders in SHIPPED state; reconcile" },
  { concern: "DB failover", solution: "PostgreSQL synchronous replication; promote standby with zero data loss" },
];



const kafkaEventDesign = `Topic: order-events
  Partitions: 128
  Partition key: order_id (preserves per-order state transition ordering)
  Retention: 30 days (saga replay + compliance)
  Replication factor: 3, min.insync.replicas: 2

Producer: Order Service after PostgreSQL state change (transactional outbox)
  Event: { order_id, user_id, status, items[], payment_id, timestamp }

Consumer groups:
  1. notification — email/SMS/push on confirmed, shipped, delivered
  2. shipping — create label, assign carrier on confirmed
  3. search-indexer — CDC → Elasticsearch for CS dashboard order search
  4. analytics — ClickHouse order funnel metrics
  5. recommendation — "bought together" co-purchase mining

Topic: payment-events (success/failure) → Order Service saga compensation
Topic: shipment-events (carrier webhooks) → Tracking Service
Topic: return-events (initiated, received, refunded) → Inventory release

Sync path: POST /orders saga (inventory reserve + payment) < 500ms
Async path: notifications, shipping, search never block order confirmation
DLQ: order-events-dlq; alert when consumer lag > 60s`;

const commonApiErrors = buildApiErrors(["payment"], []);
export const content: ProblemContent = {
  slug: "69-order-management-system",
  category: "commerce-marketplace",
  difficulty: "medium",
  companies: ["Amazon", "Walmart", "Shopify", "Uber"],
  apiErrorDomains: ["payment"],
  relatedConcepts: ["11-distributed-transactions-2pc-vs-saga", "30-microservices-patterns-strangler-saga-outbox", "17-message-queues-fundamentals", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "69-order-management-system",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Order state machine, idempotent place order, PostgreSQL source of truth, Redis status cache.",
      "arch50": "Saga with inventory + payment; shipment webhooks; return/refund flow.",
      "arch75": "Staff: 10M orders/day, 10K peak place/sec, immutable state_log audit, carrier reconciliation."
    },
    "preamble": {
      "prompt": "Design an order management system: place orders, track status through fulfillment, handle cancellations and returns, integrate payment and inventory via sagas.",
      "clarifyingQuestions": [
        { "question": "Peak place order rate?", "why": "115/sec avg, 10K peak during sales — idempotency and DB write capacity." },
        { "question": "Sync or async payment?", "why": "Saga: payment event drives state transition; compensation on failure." },
        { "question": "Split shipments?", "why": "Multi-warehouse allocation creates multiple shipment_id per order." },
        { "question": "Return/refund scope?", "why": "Reverse saga releases inventory and triggers refund processing." }
      ],
      "inScope": ["Place/cancel order", "State machine", "Payment saga", "Shipment tracking", "Returns/refunds", "Idempotency"],
      "outOfScope": ["Inventory service internals (#66)", "Payment gateway", "WMS pick/pack"],
      "assumptions": ["10M orders/day, 50M status checks/day, 18 TB/year storage, 99.99% durability"]
    },
    "probes": [
      { "question": "Order state machine?", "answer": "placed → payment_pending → paid → processing → shipped → delivered | cancelled | returned. Valid transitions enforced in code + immutable order_state_log. Illegal transition returns 409. Redis order_status:{id} cache TTL 300s for polling.", "level": "senior" },
      { "question": "Idempotent place order?", "answer": "Idempotency-Key on POST /orders → UNIQUE in DB + Redis idempotency:{key} → order_id 24h. Retry returns same 201 body. Prevents double charge on client timeout.", "level": "senior" },
      { "question": "Payment succeeds but order update fails?", "answer": "Saga: payment service publishes payment-events. Order consumer transitions to paid. If consumer misses, reconciliation job polls payment API for orphan captures. Compensation: refund if order cannot be fulfilled.", "level": "senior" },
      { "question": "Inventory reserved but payment fails?", "answer": "Compensation step calls inventory release on payment_failed event. Reservation TTL 10 min auto-release backup.", "level": "staff" },
      { "question": "Carrier webhook missed?", "answer": "Poll carrier API every 30 min for SHIPPED orders. Reconcile tracking_number status into shipments table. Push notification on DELIVERED.", "level": "senior" },
      { "question": "10K orders/sec peak?", "answer": "Shard orders by user_id or time. Write-behind Kafka order-events for analytics. Sync path only critical INSERT orders + items. Read scale via Redis cache + replicas for GET /orders.", "level": "staff" }
    ],
    "evolution": [
      { "phase": "Phase 1 — Monolith PG", "description": "Single DB, sync payment.", "components": ["PostgreSQL"], "trigger": "Payment-inventory coupling failures" },
      { "phase": "Phase 2 — Saga + Kafka", "description": "order-events, payment-events, inventory reserve confirm.", "components": ["Kafka", "OMS", "Redis cache"], "trigger": "10M orders/day" },
      { "phase": "Phase 3 — Multi-shipment + returns", "description": "Shipment service, carrier webhooks, return saga.", "components": ["Shipment service", "Returns", "State log"], "trigger": "Split warehouse fulfillment" }
    ],
    "operational": {
      "slos": [
        { "metric": "Place order p99", "target": "< 500 ms", "rationale": "Checkout UX includes reserve + create" },
        { "metric": "Status read p99", "target": "< 50 ms", "rationale": "Redis cache; 50M checks/day" },
        { "metric": "State consistency", "target": "100% valid transitions", "rationale": "Audit log immutable" }
      ],
      "incidents": [
        { "scenario": "Duplicate orders", "detection": "Same idempotency key two rows", "mitigation": "UNIQUE constraint; refund duplicate" },
        { "scenario": "Stuck payment_pending", "detection": "Age > 1 hr", "mitigation": "Reconciliation job; cancel + release" },
        { "scenario": "Lost shipment update", "detection": "SHIPPED > 7 days no delivery", "mitigation": "Carrier poll job" }
      ],
      "costDrivers": ["PostgreSQL 18 TB/year", "Kafka order events", "Redis status cache"],
      "multiRegion": "Orders pinned to purchase region for tax/fulfillment; cross-border needs explicit flow."
    }
  } as any,
  title: "Design an Order Management System",
  order: 69,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer what order lifecycle states matter and whether split shipments, returns, or carrier tracking are in scope for this round.</p>
          <ul>
            <li><strong>Place order</strong>: Create order from cart with shipping address, payment method, and delivery preferences</li>
            <li><strong>Order lifecycle</strong>: Track states: placed, payment_confirmed, processing, shipped, out_for_delivery, delivered, returned, cancelled</li>
            <li><strong>Multi-item orders</strong>: Orders with items from multiple sellers/warehouses (split shipments)</li>
            <li><strong>Order tracking</strong>: Real-time shipment tracking with carrier integration (FedEx, UPS, USPS)</li>
            <li><strong>Returns &amp; refunds</strong>: Initiate return, generate return label, process refund on receipt</li>
            <li><strong>Order history</strong>: View past orders with search, filter, and reorder capability</li>
            <li><strong>Notifications</strong>: Email/SMS/push at each state transition</li>
            <li><strong>Invoice generation</strong>: Generate PDF invoices for each order</li>
            <li><strong>Cancellation</strong>: Cancel order before shipment; partial cancellation for multi-item orders</li>
            <li><strong>Order modification</strong>: Change shipping address or delivery date before processing cutoff</li>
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
          <p>Your interviewer will care most about ACID state transitions and saga orchestration across payment and inventory. Mention idempotency on place-order — retries at 10M orders/day are inevitable.</p>
          <ul>
            <li><strong>Strong Consistency</strong>: Order state transitions must be ACID: no lost orders, no double charges</li>
            <li><strong>Availability</strong>: 99.99%: order placement is revenue-critical</li>
            <li><strong>Low Latency</strong>: Order placement in &lt; 2 seconds (including payment)</li>
            <li><strong>Scalability</strong>: 10M+ orders/day; 50M+ order status checks/day</li>
            <li><strong>Idempotent</strong>: Duplicate order submission must not create two orders</li>
            <li><strong>Auditability</strong>: Every state change immutably logged</li>
            <li><strong>Durability</strong>: Order data retained for 7+ years (regulatory compliance)</li>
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
          <p>Run this math before you pick PostgreSQL sharding. Orders per day and status-check ratio tell you write vs read pressure; seven-year retention drives archival strategy.</p>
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
            <p className="text-sm text-muted">In the room: say saga with compensating steps, not 2PC — payment, inventory, and shipping cannot share one distributed lock.</p>
          </div>

          <p>Walk your interviewer through the saga flow first. Orders are the system of record in PostgreSQL; payment, inventory, and shipping coordinate through Kafka sagas with an immutable state log for every transition — I draw each downstream service as an async compensating step, not a 2PC participant.</p>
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
          <p>Next we walk through each box on the diagram. I start with the state machine because every saga step maps to a valid transition — invalid jumps are rejected at the API.</p>
          <p>State transitions are append-only facts. Invalid jumps are rejected at the API — never patched silently in the database.</p>
          <section>
            <p>Order events fan out to warehouse, email, and analytics — emphasize this is off the synchronous place-order path.</p>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Order Placement — Saga Pattern",
      icon: "⇌",
      content: (
        <>
          <p>The saga pattern is the core interview answer here — walk through each step and its compensating transaction before drawing boxes.</p>
          <p>Order placement uses SAGA (not 2PC). Step 1 creates order, Step 2 reserves inventory, Step 3 charges payment, Step 4 confirms. On failure, compensating transactions rollback in reverse order.</p>
          <CodeBlock code={`Placing an order involves multiple services. Use SAGA pattern (not 2PC):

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
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Split Shipments",
      icon: "⇌",
      content: (
        <>
          <p>Multi-warehouse orders are a common follow-up. Explain how parent order state derives from child shipment states — partial ship and partial cancel must compose cleanly.</p>
          <CodeBlock code={`Split Shipments — Example:

An order with 3 items sourced from different warehouses is automatically split:
- Item A — only available at WH-NYC
- Item B — only available at WH-LAX
- Item C — available at both warehouses, allocated to WH-NYC (proximity)

Result: 2 independent shipments:
- Shipment 1 (WH-NYC): Item A + Item C → FedEx tracking #12345
- Shipment 2 (WH-LAX): Item B → UPS tracking #67890

Each shipment has its own tracking, carrier, state machine, and EDD.
Parent order state is derived:
- If any shipment SHIPPED → order = PARTIALLY_SHIPPED
- All shipments DELIVERED → order = DELIVERED
- Partial cancellation cancels one shipment independently.`} />
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Idempotent Order Placement",
      icon: "⇌",
      content: (
        <>
          <p>Network timeouts on checkout are guaranteed at scale — your interviewer wants to hear client-generated idempotency keys, not server-side dedup alone.</p>
          <CodeBlock code={`Problem: User clicks "Place Order" and network times out. User clicks again.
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
        </>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <>
              <h4>Place Order</h4>
              <CodeBlock code={placeOrderApi} />
              <h4>Get Order Status</h4>
              <CodeBlock code={getOrderApi} />
              <h4>Cancel Order</h4>
              <CodeBlock code={cancelOrderApi} />
              <h4>Initiate Return</h4>
              <CodeBlock code={returnOrderApi} />
            </>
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
        <>
          <h4>PostgreSQL: Source of Truth</h4>
          <CodeBlock code={pgOrders} />
          <h4>Redis: Caching + Idempotency</h4>
          <CodeBlock code={redisOrders} />
          <h4>Kafka Topics</h4>
          <CodeBlock code={kafkaOrders} />
        </>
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
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Order state machine: CREATED → PAYMENT_PENDING → SHIPPED (5 min)</li>
                  <li>Saga orchestration over 2PC: reserve → pay → ship (6 min)</li>
                  <li>Idempotency keys on place-order API (5 min)</li>
                  <li>PostgreSQL ACID writes; Kafka for downstream events (5 min)</li>
                  <li>Warehouse pick lists and email via async consumers (4 min)</li>
                </ul>
              </li>
              <li>Lead with the order state machine: CREATED → PAYMENT_PENDING → CONFIRMED → SHIPPED → DELIVERED — each transition is an event, not a silent UPDATE.</li>
              <li>Explain saga orchestration over 2PC: reserve inventory → charge payment → create shipment, with compensating transactions on failure.</li>
              <li>Cover idempotency keys on place-order — at 10M orders/day even 1% retries means 100K potential duplicates without dedup.</li>
              <li>Walk through PostgreSQL as write path (ACID state transitions) and Elasticsearch as read path (customer-service search via CDC).</li>
              <li>Mention Kafka events for downstream: warehouse pick lists, email notifications, analytics — none block the synchronous order response.</li>
              <li>Discuss cancellation rules: only allow cancel before SHIPPED; release inventory reservation and initiate refund as compensating steps.</li>
              <li>Common pitfall: using 2PC across inventory, payment, and shipping — one slow service blocks all participants and the coordinator becomes a SPOF.</li>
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
        <>
          <p>Distributed orders trade strong consistency against availability — saga compensations vs two-phase commit.</p>
          <h4>Saga vs 2PC for Distributed Order Placement</h4>
          <CodeBlock code={`2PC (Two-Phase Commit):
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
          <h4>Order Search: Why Elasticsearch</h4>
          <CodeBlock code={`Customer service needs: "Find all orders for user X with product Y shipped in March"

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
        </>
      ),
    },
  ],
};
