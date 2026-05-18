export const diagram1 = `          ┌──────────────┐
 Write →  │ Command Model │ → Events → Event Store
          └──────────────┘                │
                                          ├→ Projection 1 (Current State DB)
                                          ├→ Projection 2 (Search Index)
                                          └→ Projection 3 (Analytics)

 Read ← ── Projection 1 (optimized for query patterns)`;

export const diagram2 = `API Layer:
  POST /orders → Command Handler → validate → save OrderPlaced event → Event Store (Kafka)
  GET /orders/{id} → Query Handler → read from Order Projection DB (Postgres read replica)
  GET /orders/report → Report Handler → read from Analytics Projection (ClickHouse/columnar)

Event Processing:
  Event Store → Event Processor 1 → updates Order Projection DB
              → Event Processor 2 → updates Search Index (Elasticsearch)
              → Event Processor 3 → streams to Analytics (ClickHouse)`;

