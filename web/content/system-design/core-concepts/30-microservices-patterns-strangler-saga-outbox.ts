export const title = "Microservices Design Patterns";
export const summary = "| | |";
export const content = `# Microservices Design Patterns

| | |
|---|---|
| **Study time** | 25 min |
| **Interview weight** | High — the difference between "designing a system" and "designing for evolution and operations" |
| **Prerequisites** | Distributed Transactions (11), Circuit Breaker (25), Message Queues (17), Kafka (18) |
| **Taught in** | Microservices Patterns, Ecommerce, Payment, Ticketing, CDC Pipeline, Workflow Orchestration, Order Management, any problem with multiple services |

## Why Interviewers Ask This

Most "senior" follow-ups are about service boundaries and cross-service correctness: "How do you migrate from monolith? How do you reliably publish events? How do you handle retries across services?" A candidate who proposes 50 microservices without discussing patterns like Strangler, Outbox, or Saga has designed a distributed monolith. The interviewer is testing operational maturity — can you run what you've designed?

## Pattern 1: Strangler Fig — Monolith to Microservices Migration

### The Problem

You have a monolith you want to decompose. You cannot rewrite it from scratch (too risky). You need to migrate incrementally with zero downtime and the ability to rollback at any point.

### The Solution

Incrementally replace monolith endpoints with new services:

\`\`\`
         ┌──────────────────┐
         │   API Gateway    │
         └──────┬───────────┘
                │
         ┌──────┴───────────┐
         │  Route Dispatcher│
         └──┬───────────┬───┘
            │           │
    ┌───────▼───┐   ┌───▼──────────┐
    │  Monolith  │   │  New Service │
    │  (legacy)  │   │  (orders)    │
    └───────────┘   └──────────────┘
\`\`\`

### Migration Strategy

\`\`\`
Phase 1: Identify the boundary
  → Extract OrderService from monolith
  → New codebase, separate deployment

Phase 2: Route traffic
  → Gateway routes /api/v2/orders → new OrderService
  → /api/v1/orders still goes to monolith

Phase 3: Feature flag / canary
  → 1% of orders → new service
  → Monitor: errors, latency, correctness
  → 10% → 50% → 100%

Phase 4: Deprecate old endpoint
  → Monolith endpoint removed
  → OR: keep dual-write for rollback safety
\`\`\`

### Key Decisions

| Question | Answer |
|---|---|
| **How to share data?** | Start with monolith DB (anti-corruption layer). Eventually migrate tables to service's own DB. |
| **How to handle shared tables?** | Identify aggregate roots. One service owns each aggregate. Other services access via API. |
| **Rollback strategy?** | Keep monolith endpoint alive. Feature flag to route back to monolith instantly. |
| **How long to keep dual path?** | Until confidence is high (weeks without incidents). |

## Pattern 2: Outbox — Reliable Event Publishing

### The Problem

Service A writes to its database AND publishes an event to Kafka. If the DB write succeeds but Kafka publish fails, you have inconsistency. If Kafka publish succeeds but DB write fails, you have a phantom event.

### The Solution

Write the event to an OUTBOX table in the SAME database transaction as the business data change. A separate relay process publishes events to the message broker.

\`\`\`sql
BEGIN;
  -- Business operation
  INSERT INTO orders (id, user_id, status, total) VALUES (123, 456, 'CREATED', 99.99);
  
  -- Outbox entry (same transaction)
  INSERT INTO outbox (id, aggregate_type, aggregate_id, event_type, payload, created_at)
  VALUES (uuid(), 'Order', '123', 'OrderCreated',
          '{"order_id": 123, "user_id": 456, "total": 99.99}', NOW());
COMMIT;

-- Relay process (async, separate transaction)
BEGIN;
  SELECT * FROM outbox WHERE published = false ORDER BY created_at LIMIT 100;
  FOR EACH event:
    publish_to_kafka(event.topic, event.payload);
    UPDATE outbox SET published = true WHERE id = event.id;
COMMIT;
\`\`\`

### Delivery Guarantees

- **At-least-once**: Relay may publish an event and crash before updating \`published = true\` → duplicate event. Consumers must be idempotent.
- **Ordering**: Events published in \`created_at\` order per aggregate (if relay processes sequentially).
- **Latency**: Relay polls on interval (typically 100ms–1s). Additional 100ms–1s latency on event publication.

### Alternatives to Outbox

| Approach | Pros | Cons |
|---|---|---|
| **CDC (Debezium)** | Zero application code; reads WAL directly | Infrastructure complexity; WAL format dependency |
| **Transactional Outbox** (above) | Simple; application-controlled | Slight latency; polling overhead |
| **2PC / XA** | Atomicity guaranteed | Heavy; blocking; poor availability |
| **Event Sourcing** | Inherently reliable (events ARE the source of truth) | Entirely different data model |

## Pattern 3: Saga — Distributed Transaction Orchestration

(See also: Distributed Transactions (11) — this section focuses on the microservice-specific aspects.)

### Saga Orchestrator Design

\`\`\`
Orchestrator receives "CreateOrder" command:

Step 1: Order Service — CreateOrder(order_id, user_id, items)
  Compensation: CancelOrder(order_id)

Step 2: Inventory Service — ReserveInventory(order_id, items)
  Compensation: ReleaseInventory(order_id)

Step 3: Payment Service — ProcessPayment(order_id, amount)
  Compensation: RefundPayment(order_id, transaction_id)

Step 4: Shipment Service — CreateShipment(order_id)
  Compensation: CancelShipment(order_id)

If any step fails → run compensations in reverse order
\`\`\`

### Orchestrator Implementation

\`\`\`json
{
  "saga_id": "saga_abc123",
  "saga_type": "CreateOrder",
  "status": "IN_PROGRESS",
  "current_step": 2,
  "steps": [
    {"step_name": "CreateOrder", "status": "COMPLETED", "response": {"order_id": 123}},
    {"step_name": "ReserveInventory", "status": "IN_PROGRESS", "request": {...}},
    {"step_name": "ProcessPayment", "status": "PENDING"},
    {"step_name": "CreateShipment", "status": "PENDING"}
  ],
  "compensations_executed": []
}
\`\`\`

### Saga Production Concerns

| Concern | Solution |
|---|---|
| **Orchestrator crash mid-saga** | Persist saga state; on restart, continue from last step |
| **Duplicate step execution** | Idempotency keys in each step command |
| **Compensation failure** | Retry compensation N times → escalate to manual ops |
| **Step timeout** | Each step has a timeout; on timeout → compensate |
| **Concurrent sagas for same entity** | Optimistic locking / version check on aggregate |
| **Observability** | Trace_id across all saga steps; saga status dashboard |

## Pattern 4: API Composition / Backend for Frontend (BFF)

### The Problem

A mobile client needs data from 5 microservices to render one screen. 5 sequential API calls = high latency and battery drain.

### The Solution

\`\`\`
Mobile App → BFF / API Gateway → (parallel calls)
  ├── User Service (profile)
  ├── Order Service (recent orders)
  ├── Notification Service (unread count)
  └── Recommendation Service (suggestions)
  
BFF aggregates into single response:
{
  "profile": {...},
  "recent_orders": [...],
  "unread_count": 5,
  "suggestions": [...]
}
\`\`\`

### BFF Variations

| BFF Type | Responsibility |
|---|---|
| **Mobile BFF** | Minimal data, paginated, no large binary |
| **Web BFF** | Full page data, SSR support |
| **Third-party BFF** | Rate-limited, coarse-grained, no internal data |
| **IoT BFF** | Binary protocol, minimal power, batch uploads |

**Caution**: BFF should NOT contain business logic. It's a data aggregation layer with minimal transformation.

## Pattern 5: Sidecar / Service Mesh

### The Problem

Every service needs TLS, retry, circuit breaker, metrics, tracing, service discovery. Copy-pasting these into every service = unmaintainable.

### The Solution

A sidecar proxy (Envoy, Linkerd) runs alongside each service, handling cross-cutting concerns transparently.

\`\`\`
Pod:
  ┌────────────────────┐
  │  Application       │
  │  (business logic)  │
  └────────┬───────────┘
           │ 127.0.0.1
  ┌────────▼───────────┐
  │  Sidecar Proxy     │  ← TLS termination, retry, circuit breaker, metrics, tracing
  │  (Envoy)           │
  └────────┬───────────┘
           │
      Network
\`\`\`

Benefits: applications don't need circuit breaker libraries, retry logic, or tracing instrumentation. The mesh handles it.

## Pattern 6: Anti-Corruption Layer

### The Problem

A legacy system has a messy API. You don't want the legacy model to leak into your clean new service.

### The Solution

An anti-corruption layer (ACL) translates between the legacy model and your clean model. It's a deliberate boundary that prevents contamination.

\`\`\`
New Service → ACL → Legacy System
           (clean model)  (messy model)
\`\`\`

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| Too many services | 50 services for 5 engineers = operational nightmare | "Start with 3-5 services; decompose only when team/scale requires it" |
| Shared database | Microservices sharing a DB = distributed monolith | "Each service owns its data. Cross-service access via API only." |
| No Outbox pattern | DB writes succeed but events lost → data inconsistency | "Transactional Outbox for reliable event publication" |
| Ignoring dual-write problems | Writing to service DB + publishing event in separate transactions | "Outbox or CDC for atomic DB+event" |
| No migration strategy | "We'll rewrite it as microservices" → 2 years later, monolith still running | "Strangler Fig pattern: incremental migration with traffic routing" |
| Chatty services | 20 API calls to render one page → high latency | "BFF aggregation, coarse-grained APIs, GraphQL federation" |

## Where This Appears Across the 103 Problems

- **Microservices Patterns** (Problem 30): THE concept — all patterns in one place
- **Ecommerce** (Problem 23): Saga for order processing; Strangler for legacy migration; Outbox for events
- **Payment** (Problem 16): Outbox for payment event publication; Saga for PSP integration
- **CDC Pipeline** (Problem 31 Batch 2): Outbox + CDC as event publication strategy
- **Workflow Orchestration** (Problem 32 Batch 2): Saga orchestrator for long-running workflows
- **Order Management** (Problem 26 Batch 3): Saga for order lifecycle; API composition for order views
- **Auth System** (Problem 23 Batch 2): BFF for auth token validation; sidecar for mTLS

## 5-Minute Revision Card

- Strangler: incremental migration with traffic routing. New service → canary → full cutover. Keep rollback path.
- Outbox: write event in same DB transaction as data change. Relay publishes async. Guarantees at-least-once delivery.
- Saga: sequence of local transactions + compensating actions. Orchestration (central) vs choreography (event-driven).
- BFF: aggregate data from multiple services for frontend. No business logic. Per-client BFF (mobile, web, third-party).
- Sidecar/Service Mesh: proxy handles TLS, retry, circuit breaker, metrics, tracing — transparent to application.
- Anti-Corruption Layer: translate between legacy and clean models. Prevent contamination.
- Golden rule: one service owns one aggregate. Cross-service = API call, not DB join.
- Start small: 3-5 services. Decompose when measured bottleneck demands it.`;
