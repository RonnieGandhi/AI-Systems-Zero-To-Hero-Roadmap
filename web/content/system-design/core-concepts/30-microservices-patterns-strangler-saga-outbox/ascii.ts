export const diagram1 = `         ┌──────────────────┐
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
    └───────────┘   └──────────────┘`;

export const diagram2 = `Phase 1: Identify the boundary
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
  → OR: keep dual-write for rollback safety`;

export const diagram3 = `Orchestrator receives "CreateOrder" command:

Step 1: Order Service — CreateOrder(order_id, user_id, items)
  Compensation: CancelOrder(order_id)

Step 2: Inventory Service — ReserveInventory(order_id, items)
  Compensation: ReleaseInventory(order_id)

Step 3: Payment Service — ProcessPayment(order_id, amount)
  Compensation: RefundPayment(order_id, transaction_id)

Step 4: Shipment Service — CreateShipment(order_id)
  Compensation: CancelShipment(order_id)

If any step fails → run compensations in reverse order`;

export const diagram4 = `Mobile App → BFF / API Gateway → (parallel calls)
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
}`;

export const diagram5 = `Pod:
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
      Network`;

export const diagram6 = `New Service → ACL → Legacy System
           (clean model)  (messy model)`;

