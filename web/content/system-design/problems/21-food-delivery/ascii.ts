export const architectureAscii = `
┌─────────────────────────────────────────────────────────────────────────────────────┐
│                                      CLIENTS                                        │
│                                                                                     │
│  ┌────────────────┐    ┌────────────────┐    ┌────────────────┐                     │
│  │ Customer App   │    │ Restaurant     │    │ Dasher App     │                     │
│  │                │    │ Tablet         │    │                │                     │
│  │ • Browse/menu  │    │ • Accept/reject│    │ • GPS updates  │                     │
│  │ • Place order  │    │ • Prep updates │    │   every 4s     │                     │
│  │ • Track order  │    │ • Mark READY   │    │ • Accept offer │                     │
│  │ • Rate + tip   │    │                │    │ • Navigate     │                     │
│  └───────┬────────┘    └───────┬────────┘    └──────┬─────────┘                     │
│          │ REST + WS           │ REST               │ WebSocket (GPS)               │
└──────────┼─────────────────────┼────────────────────┼───────────────────────────────┘
           │                     │                    │
┌──────────▼─────────────────────▼────────────────────▼──────────────────────────────┐
│                                    API GATEWAY                                     │
│                 Auth (JWT), rate limiting, geo-routing to nearest region           │
└──────────┬─────────────────────┬────────────────────┬──────────────────────────────┘
           │                     │                    │
┌──────────▼─────────┐  ┌────────▼─────────┐  ┌───────▼──────────┐
│ Restaurant & Menu  │  │  Order Service   │  │  Dasher Service  │
│ Service            │  │  (Saga Orchestr.)│  │                  │
│                    │  │                  │  │ • Ingest GPS     │
│ • Menu CRUD        │  │ • Order state    │  │ • Redis GEOADD   │
│ • Availability     │  │ • PostgreSQL     │  │ • Publish GPS to │
│ • Search indexing  │  │   + outbox       │  │   Kafka          │
│ • Catalog events   │  │ • Payment auth   │  │ • Online/offline │
│   via outbox       │  │   in sync saga   │  │ • Assignment     │
└─────────┬──────────┘  └────────┬─────────┘  └─────────┬────────┘
          │                      │                      │
          │                      │                      │
     ┌────▼─────┐        ┌───────▼─────────┐            │
     │  MySQL   │        │ Outbox Publisher│            │
     │ Catalog  │        │ (committed      │            │
     └──────────┘        │ events only)    │            │
                         └───────┬─────────┘            │
                                 │                      │
                                 └──────────┬───────────┘
                                            │
┌───────────────────────────────────────────▼─────────────────────────────────────────┐
│                                  KAFKA EVENT BUS                                    │
│                                                                                     │
│  order-events       → Notifications, Payment capture on DELIVERED, Dispatch         │
│  catalog-events     → Search Indexer, recommendation, cache refresh                 │
│  dasher-locations   → Real-Time Tracking, dispatch geo-index updater, analytics     │
│  dispatch-requests  → Zone Dispatch Workers (partitioned by H3 zone_id)             │
│  dispatch-events    → Dasher push workers, Order Service assignment updates         │
│  payment-events     → Order Service payment status, Finance ledger                  │
│  tracking-events    → Customer WebSocket fan-out, Cassandra trail writer            │
│                                                                                     │
│  Replication factor: 3    min.insync.replicas: 2                                    │
└──────────────┬───────────────────┬──────────────────┬───────────────────────────────┘
               │                   │                  │
       ┌───────▼────────┐  ┌───────▼─────────────┐  ┌─▼────────────────────┐
       │ Zone Dispatch  │  │ Real-Time Tracking  │  │  Search Indexer      │
       │ / Assignment   │  │ Service             │  │                      │
       │ Service        │  │                     │  │ • catalog-events     │
       │                │  │ • dasher-locations  │  │ • Elasticsearch      │
       │ • H3 single    │  │ • filter active     │  │ • cache refresh      │
       │   writer/zone  │  │   deliveries        │  └──────────────────────┘
       │ • Redis GEO    │  │ • map-snap + Kalman │
       │ • 30s batches  │  │ • tracking-events   │
       │ • proactive    │  │ • Cassandra trail   │
       │   dispatch     │  └─────────────────────┘
       │ • SETNX + DB   │
       │   version guard│
       └───────┬────────┘
               │
       ┌───────▼────────┐
       │   ETA Service  │
       │                │
       │ • ML prep time │
       │ • route time   │
       │ • live traffic │
       │ • 5m buffer    │
       │                │
       │ Dispatch calls │
       │ ETA directly   │
       └────────────────┘

              ┌──────────────────────── INDEPENDENT KAFKA CONSUMERS ───────────────────┐
              │                                                                        │
              │  ┌────────────────┐     ┌────────────────┐     ┌────────────────────┐  │
              │  │ Notification   │     │ Payment Service│     │ Dasher Push /      │  │
              │  │ Service        │     │                │     │ Order Updates      │  │
              │  │                │     │ • Authorize    │     │                    │  │
              │  │ • order-events │     │   synchronously│     │ • dispatch-events  │  │
              │  │ • dispatch-    │     │   via Order    │     │ • Offer delivery   │  │
              │  │   events       │     │   Saga         │     │ • Update order     │  │
              │  │ • APNs / FCM   │     │ • Capture on   │     └────────────────────┘  │
              │  │ • SMS / WS     │     │   DELIVERED    │                             │
              │  └────────────────┘     │ • Refunds /    │                             │
              │                         │   payouts      │                             │
              │                         └────────────────┘                             │
              │                                                                        │
              │  Each consumer group subscribes only to the Kafka topics it needs.     │
              └────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────────────────┐
│                                    DATA LAYER                                        │
│                                                                                      │
│  ┌──────────────┐  ┌──────────────┐  ┌────────────────┐  ┌───────────────────────┐   │
│  │ PostgreSQL   │  │    MySQL     │  │     Redis      │  │      Cassandra        │   │
│  │              │  │   Catalog    │  │                │  │                       │   │
│  │ • Orders     │  │ • Restaurants│  │ • Menu cache   │  │ • delivery_trail      │   │
│  │ • Payments   │  │ • Menu items │  │   (60s TTL)    │  │ • per-order partition │   │
│  │ • Users      │  │ • Availablity│  │ • Cart         │  │ • timestamp clustering│   │
│  │ • Addresses  │  │              │  │ • Dasher GEO   │  │ • 30d TTL             │   │
│  │ • Outbox     │  │              │  │ • ETA cache    │  │ • write optimized     │   │
│  │              │  │              │  │ • Active orders│  │   time-series         │   │
│  │ ACID order   │  │ Read-heavy   │  │ • Sessions     │  │                       │   │
│  │ state + saga │  │ catalog      │  │ • Surge zones  │  │                       │   │
│  └──────────────┘  └──────────────┘  └────────────────┘  └───────────────────────┘   │
│                                                                                      │
│  ┌──────────────────────────────────────────────────────────────────────────────┐    │
│  │ Elasticsearch: restaurant + menu search, filters, geo, async catalog indexing│    │
│  └──────────────────────────────────────────────────────────────────────────────┘    │
│                                                                                      │
│  ┌──────────────────────────────────────────────────────────────────────────────┐    │
│  │ S3: menu/media images and receipt PDFs                                       │    │
│  └──────────────────────────────────────────────────────────────────────────────┘    │
└──────────────────────────────────────────────────────────────────────────────────────┘
`;

export const orderStateMachine = `
                         ┌──────────┐
                         │  PLACED  │ ← Customer places order
                         └────┬─────┘
                              │ restaurant notified
                         ┌────▼───────┐
                         │ CONFIRMED  │ ← Restaurant accepts
                         └────┬───────┘
                              │
                         ┌────▼───────┐
                         │ PREPARING  │ ← Restaurant starts cooking
                         └────┬───────┘
                              │
                         ┌────▼───────┐
                         │   READY    │ ← Food is ready, dispatch may happen earlier
                         └────┬───────┘
                              │
                         ┌────▼───────┐
                         │ PICKED_UP  │ ← Dasher collects food
                         └────┬───────┘
                              │
                         ┌────▼───────┐
                         │ DELIVERED  │ ← Customer receives order
                         └────────────┘

      Restaurant rejects or customer cancels in an allowed state
                              │
                              ▼
                         ┌───────────┐
                         │ CANCELLED │ ← Preserve order for audit/reconciliation
                         └───────────┘
`;

export const realtimeTrackingDataFlow = `
  Dasher App                                                    Customer App
      │                                                              │
      │ GPS updates: 4s normal active, adaptive by courier state     │
      │                                                              │
      ├───► API Gateway                                              │
      │       │                                                      │
      │    ┌──▼─────────────┐                                        │
      │    │ Dasher Service │                                        │
      │    │ • Update Redis │                                        │
      │    │   GEOADD       │                                        │
      │    │ • Publish GPS  │                                        │
      │    │   to Kafka     │                                        │
      │    └────┬───────────┘                                        │
      │         │                                                    │
      │    ┌────▼────────────────────────────────────────────────┐   │
      │    │ Kafka: dasher-locations                             │   │
      │    │ partitioned by dasher_id                            │   │
      │    └────┬────────────────────────────────────────────────┘   │
      │         │                                                    │
      │    ┌────▼────────────────────────────────────────────────┐   │
      │    │ Real-Time Tracking Service                          │   │
      │    │                                                     │   │
      │    │ 1. Filter telemetry to active deliveries            │   │
      │    │ 2. Map-snap GPS to nearest road segment             │   │
      │    │ 3. Kalman-filter GPS jitter                         │   │
      │    │ 4. Write delivery trail to Cassandra                │   │
      │    │ 5. Publish tracking-events for live fan-out         │   │
      │    └───────────────┬───────────────────────┬─────────────┘   │
      │                    │                       │                 │
      │                    │ tracking-events       │ delivery trail  │
      │                    ▼                       ▼                 │
      │          Customer WebSocket        Cassandra delivery_trail  │
      │          fan-out: {lat, lng,       (order_id + timestamp,    │
      │          heading, eta}             TTL 30d)                  │
      └──────────────────────────────────────────────────────────────┘
`;
