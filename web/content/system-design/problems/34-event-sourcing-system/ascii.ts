export const architectureAscii = `
                    ┌───────────────────────────────────────┐
                    │         Write Path (Commands)         │
                    │                                       │
                    │  ┌──────────────┐                     │
                    │  │  Client      │                     │
                    │  │  POST /orders│                     │
                    │  └──────┬───────┘                     │
                    │         │                             │
                    │  ┌──────▼───────┐                     │
                    │  │ Command      │                     │
                    │  │ Validator    │                     │
                    │  │ (API Layer)  │                     │
                    │  └──────┬───────┘                     │
                    │         │                             │
                    │  ┌──────▼─────────────────────────┐   │
                    │  │ Aggregate Root (Domain Logic)  │   │
                    │  │                                │   │
                    │  │ 1. Load current state:         │   │
                    │  │    a) Load snapshot (v100)     │   │
                    │  │    b) Replay events v101-v105  │   │
                    │  │    c) Current state = v105     │   │
                    │  │                                │   │
                    │  │ 2. Validate business rules:    │   │
                    │  │    "Can this order be shipped?"│   │
                    │  │    assert(status == 'paid')    │   │
                    │  │                                │   │
                    │  │ 3. Generate new event:         │   │
                    │  │    OrderShipped{tracking:"X"}  │   │
                    │  └──────┬─────────────────────────┘   │
                    │         │                             │
                    │  ┌──────▼──────────────────────────┐  │
                    │  │ Event Store (PostgreSQL)        │  │
                    │  │                                 │  │
                    │  │ INSERT INTO events              │  │
                    │  │ (stream_id, version, type, data)│  │
                    │  │ VALUES ('order-123', 106, ...)  │  │
                    │  │                                 │  │
                    │  │ Optimistic Concurrency:         │  │
                    │  │ UNIQUE(stream_id, version)      │  │
                    │  │ If version 106 exists → CONFLICT│  │
                    │  │ → Retry: re-load, re-validate   │  │
                    │  └──────┬──────────────────────────┘  │
                    └─────────┼─────────────────────────────┘
                              │
                              │ CDC (Change Data Capture) or
                              │ Outbox Pattern → publish to Kafka
                              ▼
                    ┌─────────────────────────────────────┐
                    │           Kafka Event Bus           │
                    │  Topic: domain-events               │
                    │  Partitioned by: aggregate_id       │
                    │  Retention: forever (compacted)     │
                    └─────────┬───────────────────────────┘
                              │
              ┌───────────────┼─────────────────┐
              │               │                 │
    ┌─────────▼────┐  ┌───────▼─────┐  ┌────────▼──────┐
    │ Projection   │  │ Projection  │  │ Downstream    │
    │ Builder:     │  │ Builder:    │  │ Services      │
    │ Order View   │  │ Analytics   │  │ Notifications │
    │              │  │             │  │ Billing       │
    │ Tracks:      │  │ Tracks:     │  │               │
    │ Kafka offset │  │ Kafka offset│  │               │
    └──────┬───────┘  └──────┬──────┘  └───────────────┘
           │                 │
    ┌──────▼───────┐  ┌──────▼──────┐
    │ PostgreSQL   │  │ ClickHouse  │
    │ (Read Model) │  │ (Analytics) │
    │ Denormalized │  │             │
    │ for fast     │  │             │
    │ lookups      │  │             │
    └──────┬───────┘  └─────────────┘
           │
    ┌──────▼───────┐         ┌──────────────┐
    │ Redis Cache  │         │  Read Path   │
    │ (TTL: 60s)   │◄────────│  GET /orders │
    └──────────────┘         └──────────────┘
`;
