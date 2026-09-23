export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────────────┐
│                                  CLIENT                                      │
└──────────────────────────────────────┬───────────────────────────────────────┘
                                       │
                    ┌──────────────────┴───────────────────┐
                    │                                      │
              Static / media                         API requests
                    │                                      │
             ┌──────▼───────┐                      ┌───────▼───────┐
             │     CDN      │                      │  API Gateway  │
             │ images, JS,  │                      │ auth, routing,│
             │ cached pages │                      │ rate limiting │
             └──────────────┘                      └───────┬───────┘
                                                           │
              ┌────────────────────┬───────────────────────┼──────────────────┐
              │                    │                       │                  │
       ┌──────▼──────┐      ┌──────▼──────┐        ┌───────▼─────┐      ┌─────▼──────┐
       │   Product   │      │   Search    │        │    Cart     │      │    User    │
       │   Catalog   │      │   Service   │        │   Service   │      │   Service  │
       │   Service   │      │             │        │             │      │            │
       │ catalog CRUD│      │ full-text + │        │ Redis cart  │      │ profiles,  │
       │ categories  │      │ facets      │        │ + TTL       │      │ addresses, │
       └──────┬──────┘      └──────┬──────┘        └──────┬──────┘      │ payment    │
              │                    │                      │             │ references │
              │              ┌─────▼────────┐             │             └─────┬──────┘
              │              │Elasticsearch │             │                   │
              │              │ search index │        ┌────▼──────┐       ┌────▼───────┐
              │              └──────────────┘        │  Redis    │       │ PostgreSQL │
              │                                      │ carts +   │       │ users,     │
         ┌────▼─────┐                                │ flash     │       │ addresses, │
         │ Catalog  │                                │ counters  │       │ payment    │
         │ MongoDB /│                                └───────────┘       │ refs       │
         │ DynamoDB │                                                    └────────────┘
         └────┬─────┘
              │
              │ Catalog CDC
              ▼
       ┌───────────────────────────────────────────────────────────────────┐
       │                         Kafka Event Backbone                      │
       │ product-events | inventory-events | order-events | click-events   │
       └───────────────┬────────────────┬────────────────┬─────────────────┘
                       │                │                │
                 ┌─────▼───────┐   ┌────▼─────────┐ ┌────▼───────────────┐
                 │Elasticsearch│   │Recommendation│ │Notifications /     │
                 │indexers     │   │pipeline      │ │Analytics / Fraud   │
                 └─────────────┘   └──────────────┘ └────────────────────┘

                                        │
                                        │ Checkout request
                                        ▼
                               ┌───────────────────┐
                               │   Order Service   │
                               │  Saga Orchestrator│
                               │  order state      │
                               └────────┬────┬─────┘
                                        │    │
                         ┌──────────────┘    └───────────────┐
                         │                                   │
                  ┌──────▼─────────┐                  ┌──────▼─────────┐
                  │ Inventory      │                  │ Pricing        │
                  │ Service        │                  │ Service        │
                  │ reserve /      │                  │ discounts,     │
                  │ commit /       │                  │ tax, shipping  │
                  │ release        │                  └────────────────┘
                  └──────┬─────────┘
                         │
                  ┌──────▼──────────┐
                  │   PostgreSQL    │
                  │ inventory,      │
                  │ reservations,   │
                  │ orders, payment │
                  │ references      │
                  └──────┬──────────┘
                         │
                  ┌──────▼──────────┐
                  │ Transactional   │
                  │ Outbox / Relay  │
                  │ order events    │
                  └──────┬──────────┘
                         │
                         └──────────────────────────────► Kafka

                               Payment auth / capture
                                         │
                                  ┌──────▼─────────┐
                                  │ Payment Service│
                                  │ auth / void /  │
                                  │ capture        │
                                  └──────┬─────────┘
                                         │
                                   ┌─────▼─────┐
                                   │ External  │
                                   │ PSP       │
                                   │ Stripe /  │
                                   │ Adyen /   │
                                   │ PayPal    │
                                   └───────────┘

Notes:
• CDN serves static assets, media, and cacheable pages. Dynamic APIs go through the API Gateway.
• Catalog, Inventory, Order, and Payment stay on their respective synchronous service paths.
• Kafka is the asynchronous event backbone for indexing, fulfillment, notifications, analytics, recommendations, and fraud.
• PostgreSQL is authoritative for durable inventory, reservations, orders, and payment references.
• Redis provides low-latency cart state, hot caches, and flash-sale admission counters.
`;


export const checkoutFlowAscii = `
┌────────────────────────────────────────────────────────────────────────────────────┐
│                         CHECKOUT / ORDER FLOW                                      │
│                         Saga Orchestrated by Order Service                         │
│                                                                                    │
│  Client                                                                            │
│    │                                                                               │
│    ▼                                                                               │
│  ┌───────────────────────────────┐                                                 │
│  │ Order Service                 │                                                 │
│  │ Saga Orchestrator             │                                                 │
│  └───────────────┬───────────────┘                                                 │
│                  │                                                                 │
│     ┌────────────┼────────────┬──────────────┬───────────────┬──────────────┐      │
│     │            │            │              │               │              │      │
│     ▼            ▼            ▼              ▼               ▼              ▼      │
│  1. Validate  2. Reserve   3. Calculate   4. Authorize    5. Persist     6. Commit │
│     Cart         Inventory     Total          Payment          Order          Stock│
│     │            │            │              │               │              │      │
│     ▼            ▼            ▼              ▼               ▼              ▼      │
│  Cart Svc     Inventory      Pricing      Payment Svc     PostgreSQL      Inventory│
│               Service       Service          │             + outbox         Service│
│                                              │                                     │
│                                              ▼                                     │
│                                         External PSP                               │
│                                         auth / void                                │
│                                                                                    │
│  7. Publish order event → Kafka → Notification / Fulfillment / Analytics / Fraud   │
│                                                                                    │
│  Compensation:                                                                     │
│  • Payment authorization fails → release the inventory reservation.                │
│  • Order persistence fails after authorization → void payment and release stock.   │
│  • Later cancellation after payment → refund payment and release / adjust stock.   │
│                                                                                    │
│  Important:                                                                        │
│  • Order Service coordinates the synchronous checkout saga.                        │
│  • Kafka is used for downstream propagation, not as a prerequisite for HTTP 201.   │
│  • Payment authorization and payment capture are separate operations.              │
└────────────────────────────────────────────────────────────────────────────────────┘
`;


export const asyncPipelineAscii = `
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│                            ASYNC EVENT PIPELINE                                               │
│                                                                                               │
│                                   ┌───────────────┐                                           │
│                                   │     Kafka     │                                           │
│                                   │ Event Backbone│                                           │
│                                   │               │                                           │
│                                   │ product-events│                                           │
│                                   │ inventory-    │                                           │
│                                   │ events        │                                           │
│                                   │ order-events  │                                           │
│                                   │ click-events  │                                           │    
│                                   └───────┬───────┘                                           │
│                                           │                                                   │
│              ┌────────────────────────────┼────────────────────┬───────────────────┐          │
│              │                            │                    │                   │          │
│       ┌──────▼────────┐          ┌────────▼───────┐     ┌──────▼───────┐    ┌──────▼──────┐   │
│       │ Elasticsearch │          │ Recommendation │     │ Notification │    │ ClickHouse/ │   │
│       │ Indexers      │          │ Pipeline       │     │ Service      │    │ Data Lake   │   │
│       │               │          │ Spark + session│     │ Email / Push │    │ (Analytics) │   │
│       │ Catalog sync  │          │ signals        │     │ / SMS        │    │             │   │
│       └───────┬───────┘          └────────┬───────┘     └──────────────┘    └─────────────┘   │
│               │                           │                                                   │
│        ┌──────▼──────┐             ┌──────▼───────┐                                           │
│        │ Search Index│             │ Redis /      │                                           │
│        │             │             │ Feature      │                                           │
│        └─────────────┘             │ Stores       │                                           │
│                                    └──────────────┘                                           │
│                                                                                               │
│  Independent consumer groups also handle fulfillment triggers and fraud checks.               │
│  Consumers scale and fail independently, and retained Kafka events can be replayed.           │
│  Downstream consumer outages do not block synchronous checkout.                               │
└───────────────────────────────────────────────────────────────────────────────────────────────┘
`;
