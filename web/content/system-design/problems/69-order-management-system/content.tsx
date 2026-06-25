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



const kafkaEventDesign = `Topic: order_management_system-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "order_management_system-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: order_management_system-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design an Order Management System: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors(["payment"], []);
export const content: ProblemContent = {
  slug: "69-order-management-system",
  category: "commerce-marketplace",
  difficulty: "medium",
  companies: ["Amazon","Walmart","Shopify","Uber"],
  apiErrorDomains: ["payment"],
  relatedConcepts: ["11-distributed-transactions-2pc-vs-saga","30-microservices-patterns-strangler-saga-outbox","17-message-queues-fundamentals","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "69-order-management-system",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  "preamble": {
    "prompt": "Design Order Management System.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Order state machine, Fulfillment orchestration, Return/refund flow?",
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
      "Order state machine",
      "Fulfillment orchestration",
      "Return/refund flow",
      "Event-driven status updates",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Recommendation engine (#48)",
      "Review/rating system (#70)",
      "Warehouse management (WMS) internals"
    ],
    "assumptions": [
      "Strong consistency required on money/inventory paths — clarify idempotency early",
      "External PSP or bank APIs exist; design integration boundaries only",
      "99.99% availability target for the commit/authorize path"
    ]
  },
  "probes": [
    {
      "question": "How would you design Order state machine?",
      "answer": "Order state machine: When designing order state machine in order management system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare order state machine to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design fulfillment orchestration?",
      "answer": "fulfillment orchestration: When designing fulfillment orchestration in order management system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare fulfillment orchestration to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design return/refund flow?",
      "answer": "return/refund flow: When designing return/refund flow in order management system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare return/refund flow to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design event-driven status updates?",
      "answer": "event-driven status updates: When designing event-driven status updates in order management system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare event-driven status updates to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "Database connection pool exhaustion and lock contention on hot inventory rows — p99 latency spikes cause timeout retries that make it worse. Fix: queue writes, partition ledger, shorten transactions, idempotent retries with dedup.",
      "level": "senior"
    },
    {
      "question": "How do you roll out a schema or API change without downtime?",
      "answer": "Expand → dual-write/dual-read → backfill → contract. For order management system: version APIs (v1/v2 parallel), feature-flag new paths, maintain backward compatibility for in-flight clients. Database: add nullable column first, backfill async, then enforce NOT NULL in phase 2. Rollback plan: flip flag off within 5 minutes.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core order management system flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design an Order Management System",
  order: 69,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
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
      icon: "◈",
      content: (
        <ul>
          <li><strong>Strong Consistency</strong>: Order state transitions must be ACID: no lost orders, no double charges</li>
          <li><strong>Availability</strong>: 99.99%: order placement is revenue-critical</li>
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
      icon: "⊞",
      content: <CapacityTable rows={capacityRows} />,
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: <AsciiDiagram diagram={architectureAscii} />,
    },
    {
      type: "component-deep-dive",
      title: "Order State Machine",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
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
      ),
    },
    {
      type: "component-deep-dive",
      title: "Idempotent Order Placement",
      icon: "⇌",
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
