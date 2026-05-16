export const architectureAscii = `
┌───────────────────────────────────────────────────────────────────────┐
│                            CLIENTS                                    │
│                                                                       │
│  ┌──────────────┐     ┌──────────────┐     ┌──────────────┐           │
│  │ Customer App │     │ Restaurant   │     │  Dasher App  │           │
│  │              │     │ Tablet       │     │              │           │
│  │ • Browse /   │     │              │     │ • GPS stream │           │
│  │   search     │     │ • Accept /   │     │   (every 4s) │           │
│  │ • Place order│     │   reject     │     │ • Accept     │           │
│  │ • Track      │     │ • Update     │     │   dispatch   │           │
│  │   dasher     │     │   prep time  │     │ • Navigate   │           │
│  │ • Rate + tip │     │ • Mark ready │     │ • Confirm    │           │
│  └──────┬───────┘     └──────┬───────┘     └──────┬───────┘           │
│         │ REST + WS          │ REST               │ WS (location)     │
└─────────│────────────────────│────────────────────│───────────────────┘
          │                    │                    │
┌─────────▼────────────────────▼────────────────────▼───────────────────┐
│                         API Gateway                                   │
│  Auth (JWT), rate limiting, geo-routing to nearest DC                 │
└─────────┬────────────────────┬─────────────────────┬──────────────────┘
          │                    │                     │
┌─────────▼───────┐    ┌───────▼───────┐    ┌────────▼────────┐
│ Restaurant &    │    │ Order Service │    │ Dasher Service  │
│ Menu Service    │    │ (Saga Orch.)  │    │                 │
│                 │    │               │    │ • Ingest GPS    │
│ • Menu CRUD     │    │ States:       │    │ • Update geo    │
│ • Dynamic       │    │ PLACED →      │    │   index         │
│   availability  │    │ CONFIRMED →   │    │ • Publish to    │
│ • Search via    │    │ PREPARING →   │    │   Kafka for     │
│   Elasticsearch │    │ READY →       │    │   tracking      │
│ • Restaurant    │    │ PICKED_UP →   │    │                 │
│   rating cache  │    │ DELIVERED     │    │ Geospatial      │
│                 │    │               │    │ Index:          │
│                 │    │ Each step →   │    │ Redis GEOADD    │
│                 │    │ Kafka event   │    │ or QuadTree     │
└────────┬────────┘    │ + compensate  │    │ (in-memory)     │
         │             │ on failure    │    └────────┬────────┘
    ┌────▼────┐        └───────┬───────┘             │
    │Elastic  │                │                     │
    │Search   │                │                     │
    │(menus,  │       ┌────────▼─────────────────────▼─────────────┐
    │cuisine, │       │            Kafka (Event Bus)               │
    │location)│       │  order-events, dasher-location, dispatch-  │
    └─────────┘       │  events, tracking-events, payment-events   │
                      └────────────┬──────────┬──────────┬─────────┘
                                   │          │          │
                         ┌─────────▼───┐ ┌────▼───────┐  │
                         │ Dispatch /  │ │ Real-Time  │  │
                         │ Assignment  │ │ Tracking   │  │
                         │ Service     │ │ Service    │  │
                         │             │ │            │  │
                         │ • Find      │ │ • Consume  │  │
                         │   nearby    │ │   dasher   │  │
                         │   dashers   │ │   location │  │
                         │ • Score:    │ │   from     │  │
                         │   ETA +     │ │   Kafka    │  │
                         │   load +    │ │ • Push to  │  │
                         │   rating    │ │   customer │  │
                         │ • Batch:    │ │   via      │  │
                         │   same-     │ │   WebSocket│  │
                         │   restaurant│ │ • Store    │  │
                         │   orders →  │ │   trail    │  │
                         │   1 dasher  │ │   in       │  │
                         │ • Proactive:│ │   Cassandra│  │
                         │   dispatch  │ │            │  │
                         │   when      │ └────────────┘  │
                         │   prep_time │                 │
                         │   ≈ travel  │                 │
                         └─────────────┘                 │
                                                         │
                    ┌────────────────────────────────────▼─────┐
                    │         DOWNSTREAM CONSUMERS             │
                    │                                          │
                    │  ┌──────────┐ ┌─────────┐ ┌───────────┐  │
                    │  │ Payment  │ │ ETA     │ │ Notif     │  │
                    │  │ Service  │ │ Service │ │ Service   │  │
                    │  │          │ │         │ │           │  │
                    │  │ Auth on  │ │ ML prep │ │ Push:     │  │
                    │  │ place →  │ │ time +  │ │ "Order    │  │
                    │  │ capture  │ │ route   │ │  confirmed│  │
                    │  │ on       │ │ time +  │ │ ", "Dasher│  │
                    │  │ delivery │ │ traffic │ │  arriving"│  │
                    │  │          │ │ buffer  │ │ , receipt │  │
                    │  │ Split:   │ │         │ │           │  │
                    │  │ platform │ │         │ │ APNs/FCM  │  │
                    │  │ + rest.  │ │         │ │ + SMS     │  │
                    │  │ + dasher │ │         │ │           │  │
                    │  └──────────┘ └─────────┘ └───────────┘  │
                    └──────────────────────────────────────────┘

┌───────────────────────────────────────────────────────────────────┐
│                         DATA LAYER                                │
│                                                                   │
│  ┌──────────────┐  ┌──────────┐  ┌───────────┐  ┌──────────┐      │
│  │ PostgreSQL   │  │  Redis   │  │Cassandra  │  │  S3      │      │
│  │              │  │          │  │           │  │          │      │
│  │ • Orders     │  │ • Dasher │  │ • Delivery│  │ • Menu   │      │
│  │ • Payments   │  │   geo    │  │   location│  │   images │      │
│  │ • Restaurants│  │   (GEOADD│  │   trail   │  │ • Receipt│      │
│  │ • Users      │  │   )      │  │   (per    │  │   PDFs   │      │
│  │ • Addresses  │  │ • Cart   │  │   order,  │  │          │      │
│  │              │  │ • Session│  │   TTL 30d)│  │          │      │
│  │ ACID for     │  │ • ETA    │  │           │  │          │      │
│  │ order state  │  │   cache  │  │ Write-    │  │          │      │
│  │ transitions  │  │ • Surge  │  │ optimized │  │          │      │
│  │              │  │   zones  │  │ time-     │  │          │      │
│  │              │  │          │  │ series    │  │          │      │
│  └──────────────┘  └──────────┘  └───────────┘  └──────────┘      │
└───────────────────────────────────────────────────────────────────┘
`;
