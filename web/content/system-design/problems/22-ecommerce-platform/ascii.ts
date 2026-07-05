export const architectureAscii = `
┌──────────────┐
│    Client    │
│ (Web/Mobile) │
└──────┬───────┘
       │
┌──────▼───────┐
│    CDN       │  ← Product images, static assets, cached pages
└──────┬───────┘
       │
┌──────▼───────┐
│ API Gateway  │  ← Auth, rate limiting, routing
└──────┬───────┘
       │
       ├──────────┬───────────┬───────────┬──────────┬──────────┐
       │          │           │           │          │          │
┌──────▼──┐ ┌─────▼────┐ ┌────▼────┐ ┌────▼───┐ ┌────▼────┐ ┌───▼──────┐
│Product  │ │ Search   │ │ Cart    │ │ User   │ │Recommend│ │Notif     │
│Catalog  │ │ Service  │ │ Service │ │Service │ │ation    │ │Service   │
│Service  │ │          │ │         │ │        │ │Service  │ │(email,   │
│         │ │          │ │         │ │        │ │(collab  │ │ push,    │
│         │ │          │ │         │ │        │ │filter,  │ │ SMS)     │
│         │ │          │ │         │ │        │ │content) │ │          │
└────┬────┘ └────┬─────┘ └───┬─────┘ └────┬───┘ └───┬─────┘ └────┬─────┘
     │           │           │            │         │            │
┌────▼────┐ ┌────▼────┐  ┌───▼───┐ ┌──────▼───┐ ┌───▼─────┐      │
│MongoDB/ │ │Elastic  │  │ Redis │ │PostgreSQL│ │ ML      │      │
│DynamoDB │ │Search   │  │(cart  │ │(Users,   │ │Pipeline │      │
│(Catalog)│ │(full-   │  │ data, │ │ Addresses│ │(Spark)  │      │
│         │ │text +   │  │ TTL   │ │ Prefs)   │ │         │      │
│         │ │facets)  │  │ 30d)  │ └──────────┘ └─────────┘      │
└────┬────┘ └─────────┘  └───┬───┘                               │
     │                       │                                   │
     │ product-events        │ cart/checkout                     │ order-events
     │                       ▼                                   │
     │              ┌────────────────┐                           │
     └─────────────►│     Kafka      │◄──────────────────────────┘
                    │ order-events,  │
                    │ product-events,│
                    │ inventory-events│
                    └───────┬────────┘
                            │
              ┌─────────────┼─────────────┐
              │             │             │
       ┌──────▼──────┐ ┌────▼────┐ ┌──────▼──────┐
       │ Inventory   │ │ Order   │ │ Payment     │
       │ Service     │ │ Service │ │ Service     │
       │ (reserve /  │ │(saga    │ │ (PSP auth / │
       │  commit)    │ │orch.)   │ │  capture)   │
       └──────┬──────┘ └────┬────┘ └─────────────┘
              │             │
       ┌──────▼─────────────▼──────┐
       │ PostgreSQL                │
       │ (inventory, reservations, │
       │  orders, payment refs)      │
       └───────────────────────────┘
`;

export const checkoutFlowAscii = `
┌────────────────────────────────────────────────────────────────────┐
│              CHECKOUT / ORDER FLOW (Saga Orchestrator)             │
│                                                                    │
│  Client places order → Order Service (orchestrator)                │
│                              │                                     │
│     Step 1                   │              Step 2                 │
│  ┌──────────────────┐        │        ┌──────────────────┐         │
│  │ Inventory Service│◄───────┼───────►│ Payment Service  │         │
│  │ (reserve stock:  │        │        │ (authorize charge│         │
│  │  SELECT...FOR    │        │        │  via PSP:        │         │
│  │  UPDATE, atomic  │        │        │  Stripe/Adyen)   │         │
│  │  decrement)      │        │        │                  │         │
│  │  Compensate:     │        │        │  Compensate:     │         │
│  │   release stock  │        │        │   void auth      │         │
│  └────────┬─────────┘        │        └────────┬─────────┘         │
│           │                  │                 │                   │
│           │            ┌─────▼──────┐          │                   │
│           │            │ Order      │          │                   │
│           └───────────►│ Service    │◄─────────┘                   │
│                        │ (PostgreSQL│                              │
│                        │  orders,   │     Step 3                   │
│                        │  state     │  ┌──────────────────┐        │
│                        │  machine)  │─►│ Notification     │        │
│                        └─────┬──────┘  │ (order confirm,  │        │
│                              │         │  shipping update)│        │
│                              ▼         └──────────────────┘        │
│                        ┌────────────┐                              │
│                        │ Inventory  │                              │
│                        │ (confirm:  │                              │
│                        │  reserved→ │                              │
│                        │  committed)│                              │
│                        └────────────┘                              │
└────────────────────────────────────────────────────────────────────┘
`;

export const asyncPipelineAscii = `
┌───────────────────────────────────────────────────────────────────┐
│                  ASYNC EVENT PIPELINE                             │
│                                                                   │
│  ┌──────────┐     ┌──────────────┐     ┌──────────────┐           │
│  │  Kafka   │────►│ Consumers:   │────►│ Downstream:  │           │
│  │(order-   │     │ • ES indexer │     │ • ClickHouse │           │
│  │ events,  │     │ • Analytics  │     │   (analytics)│           │
│  │ product- │     │ • Recommend  │     │ • Data Lake  │           │
│  │ events,  │     │   pipeline   │     │   (S3)       │           │
│  │ inventory│     │ • Fraud check│     │              │           │
│  │ -events) │     │ • Notify     │     │              │           │
│  └──────────┘     └──────────────┘     └──────────────┘           │
└───────────────────────────────────────────────────────────────────┘
`;
