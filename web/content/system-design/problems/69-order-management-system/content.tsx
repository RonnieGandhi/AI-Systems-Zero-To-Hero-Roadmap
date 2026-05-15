import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";

const capacityRows = [
  { metric: "Orders / day", value: "10M" },
  { metric: "Orders / sec", value: "~115 (peak 10K during sales)" },
  { metric: "Order status checks / day", value: "50M" },
  { metric: "Avg items per order", value: "3" },
  { metric: "Order record size", value: "~5 KB (with items, addresses, payment)" },
  { metric: "Storage / day", value: "10M x 5 KB = 50 GB" },
  { metric: "Storage / year", value: "~18 TB" },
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

export const content: ProblemContent = {
  slug: "69-order-management-system",
  title: "Design an Order Management System",
  order: 69,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>Strong Consistency</strong>: Order state transitions must be ACID â€” no lost orders, no double charges</li>
          <li><strong>Availability</strong>: 99.99% â€” order placement is revenue-critical</li>
          <li><strong>Low Latency</strong>: Order placement in &lt; 2 seconds (including payment)</li>
          <li><strong>Scalability</strong>: 10M+ orders/day; 50M+ order status checks/day</li>
          <li><strong>Idempotent</strong>: Duplicate order submission must not create two orders</li>
          <li><strong>Auditability</strong>: Every state change immutably logged</li>
          <li><strong>Durability</strong>: Order data retained for 7+ years (regulatory compliance)</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "âŠž",
      content: <ContentTable headers={["Metric", "Value"]} rows={capacityRows} />,
    },
    {
      type: "high-level-design",
      title: "High-Level Design",
      icon: "â¬¡",
      content: <AsciiDiagram diagram={architectureAscii} />,
    },
    {
      type: "component-deep-dive",
      title: "Order State Machine",
      icon: "â‡Œ",
      content: (
        <>
          <p>Order lifecycle states: placed â†’ payment_confirmed â†’ processing â†’ shipped â†’ out_for_delivery â†’ delivered. Transitions also include returned, cancelled, and payment_failed.</p>
          <CodeBlock code={`State machine transitions (simplified):

  placed â”€â”€â”€â”€â†’ payment_confirmed â”€â”€â†’ processing â”€â”€â†’ shipped â”€â”€â†’ out_for_delivery â”€â”€â†’ delivered
     â”‚                â”‚                                                                    â”‚
     â”œâ”€â”€â†’ cancelled   â”œâ”€â”€â†’ payment_failed â”€â”€â†’ cancelled                                   â”‚
     â”‚                â”‚                                                                    â”‚
     â”‚                â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¤
     â”‚                                                                                    â”‚
     â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜  returned

  Partial states:
    If any shipment SHIPPED â†’ order = PARTIALLY_SHIPPED
    All shipments DELIVERED â†’ order = DELIVERED
    Partial cancellation â†’ cancelled items removed, remaining items continue`} />
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Order Placement â€” Saga Pattern",
      icon: "â‡Œ",
      content: (
        <>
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
      icon: "â‡Œ",
      content: (
        <CodeBlock code={`Split Shipments â€” Example:

An order with 3 items sourced from different warehouses is automatically split:
- Item A â€” only available at WH-NYC
- Item B â€” only available at WH-LAX
- Item C â€” available at both warehouses, allocated to WH-NYC (proximity)

Result: 2 independent shipments:
- Shipment 1 (WH-NYC): Item A + Item C â†’ FedEx tracking #12345
- Shipment 2 (WH-LAX): Item B â†’ UPS tracking #67890

Each shipment has its own tracking, carrier, state machine, and EDD.
Parent order state is derived:
- If any shipment SHIPPED â†’ order = PARTIALLY_SHIPPED
- All shipments DELIVERED â†’ order = DELIVERED
- Partial cancellation cancels one shipment independently.`} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Idempotent Order Placement",
      icon: "â‡Œ",
      content: (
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
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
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
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "â—«",
      content: (
        <>
          <h4>PostgreSQL â€” Source of Truth</h4>
          <CodeBlock code={pgOrders} />
          <h4>Redis â€” Caching + Idempotency</h4>
          <CodeBlock code={redisOrders} />
          <h4>Kafka Topics</h4>
          <CodeBlock code={kafkaOrders} />
        </>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "â›¨",
      content: <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />,
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "â‡†",
      content: (
        <>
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

