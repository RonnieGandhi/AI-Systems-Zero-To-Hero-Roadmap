export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                                      CLIENTS                                           │
│                                                                                        │
│  ┌────────────────────────┐                         ┌────────────────────────┐         │
│  │       Rider App        │                         │      Driver App        │         │
│  │                        │                         │                        │         │
│  │ • Request ride         │                         │ • GPS stream (4s)      │         │
│  │ • Track driver         │                         │ • Accept / decline     │         │
│  │ • Rate + pay           │                         │ • Navigation           │         │
│  └───────────┬────────────┘                         └──────────┬─────────────┘         │
│              │ REST + WebSocket                                │ WebSocket (GPS)       │
└──────────────│─────────────────────────────────────────────────│───────────────────────┘
               │                                                 │
┌──────────────▼─────────────────────────────────────────────────▼───────────────────────┐
│                                      API GATEWAY                                       │
│                     Auth (JWT), rate limiting, geo-routing                             │
│                          to the local market / region                                  │
└──────────────┬──────────────────────┬───────────────────────────────┬──────────────────┘
               │                      │                               │
      ┌────────▼─────────┐   ┌────────▼──────────┐          ┌─────────▼──────────────┐
      │   Ride Service   │   │ Location Service  │          │   Matching Service     │
      │                  │   │                   │          │                        │
      │ Trip State       │   │ • Ingest 500K     │          │ 1. Query H3 index      │
      │ Machine          │   │   GPS updates/s   │          │    for nearby drivers  │
      │                  │   │ • Validate session│          │ 2. Filter availability │
      │ REQUESTED        │   │   and sequence    │          │    and vehicle type    │
      │ MATCHED          │   │ • Update in-memory│          │ 3. Rank by ETA, rating │
      │ DRIVER_EN_ROUTE  │   │   H3 cell index   │          │    and acceptance      │
      │ ARRIVED          │   │ • Publish driver  │          │ 4. Offer with 15s      │
      │ IN_TRIP          │   │   location events │          │    acceptance timeout  │
      │ COMPLETED        │   │   to Kafka        │          │ 5. Decline / timeout   │
      │ PAYMENT_DONE     │   └────────┬──────────┘          │    → next candidate    │
      │                  │            │                     │ 6. Accept → atomically │
      │ Durable state in │    ┌───────▼────────┐            │    claim trip + driver │
      │ PostgreSQL       │    │ H3 Geospatial  │            │                        │
      │                  │    │ Index          │            │ Assignment guard:      │
      │ Transactional    │    │                │            │ Redis NX lock reduces  │
      │ outbox for       │    │ Redis per-city │            │ contention, then the   │
      │ trip events      │    │ H3 cell sets + │            │ PostgreSQL conditional │
      │                  │    │ driver state   │            │ update is authoritative│
      │ Cancellation /   │    └────────────────┘            └───────────┬────────────┘
      │ dispute policy   │                                              │
      └────────┬─────────┘                                              │ fare inputs
               │                                                        │
               │                                                ┌───────▼─────────────┐
               │                                                │  Pricing Service    │
               │                                                │ • Surge from local  │
               │                                                │   demand / supply   │
               │                                                │ • Recalculate every │
               │                                                │   30 seconds        │
               │                                                │ • Uses Map Service  │
               │                                                │   for ETA / routes  │
               │                                                └─────────┬───────────┘
               │                                                          │
               │                                  Matching + Pricing      │
               │                                  query ETA / routes      │
               │                                                          │
               │                                                ┌─────────▼────────────┐
               │                                                │ Map / Route Service  │
               │                                                │ • OSRM / Valhalla /  │
               │                                                │   external directions│
               │                                                │ • Pickup + trip ETA  │
               │                                                │ • Live traffic from  │
               │                                                │   GPS telemetry      │
               │                                                │ • 60s ETA cache      │
               │                                                └──────────────────────┘
               │
               │ trip state changes
               ▼
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                                      KAFKA                                             │
│                                                                                        │
│ driver_location        trip_events          payment_events       push_notifications    │
│ partitioned by         partitioned by       partitioned by       downstream topic      │
│ driver_id              trip_id             trip_id                                     │
│                                                                                        │
│ Independent consumer groups:                                                           │
│ • Trip Tracking    • ETA / Flink      • Fraud / GPS spoofing                           │
│ • Payment          • Finance          • Notification   • Analytics                     │
└──────────────┬──────────────────────┬───────────────────────┬──────────────────────────┘
               │                      │                       │
               │ trip_events          │ payment_events        │ driver_location
               │                      │                       │
      ┌────────▼─────────┐   ┌────────▼──────────┐   ┌────────▼────────────────────┐
      │ Notification     │   │ Finance /         │   │ Tracking / ETA / Fraud /    │
      │ Service          │   │ Payment Consumers │   │ Analytics                   │
      │                  │   │                   │   │                             │
      │ • Driver arrival │   │ • Payment event   │   │ • Trip tracking             │
      │ • Trip start     │   │   processing      │   │ • ETA traffic model         │
      │ • Payment receipt│   │ • Finance ledger  │   │ • GPS spoofing / fraud      │
      │ • APNs + FCM     │   │   updates         │   │ • Analytics / warehouse     │
      │   + SMS          │   │                   │   │                             │
      └──────────────────┘   └───────────────────┘   └─────────────────────────────┘

             Payment Service consumes COMPLETED and publishes payment_events
                                      │
                                      ▼
                              ┌──────────────────┐
                              │    Ride Service  │
                              │   PAYMENT_DONE   │
                              │ after confirmed  │
                              │    settlement    │
                              └──────────────────┘

┌──────────────────────────────────────────────────────────────────────────────────────┐
│                                    DATA LAYER                                        │
│                                                                                      │
│ ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐  ┌────────────────┐ │
│ │   PostgreSQL     │  │      Redis       │  │    Cassandra     │  │     Kafka      │ │
│ │                  │  │                  │  │                  │  │                │ │
│ │ • Trips          │  │ • H3 cell sets   │  │ • Historical     │  │ • Driver       │ │
│ │ • Payments       │  │ • Driver state   │  │   trip trail     │  │   location     │ │
│ │ • Driver profiles│  │ • Surge cache    │  │ • 30-day TTL     │  │ • Trip events  │ │
│ │ • Vehicles       │  │ • ETA cache      │  │                  │  │ • Payment      │ │
│ │ • Regions        │  │ • Driver lock    │  │ PK: trip_id      │  │   events       │ │
│ │                  │  │                  │  │ CK: timestamp    │  │ • Push events  │ │
│ │ Source of truth  │  │ Low-latency      │  │ Historical       │  │                │ │
│ │ for trip state   │  │ serving state    │  │ location data    │  │ → Tracking     │ │
│ │ + transaction    │  │                  │  │                  │  │ → ETA / Fraud  │ │
│ │   outbox         │  │                  │  │                  │  │ → Analytics    │ │
│ └──────────────────┘  └──────────────────┘  └──────────────────┘  └────────────────┘ │
└──────────────────────────────────────────────────────────────────────────────────────┘
`;

export const tripStateAscii = `
REQUESTED ─────────→ MATCHED ─────────→ DRIVER_EN_ROUTE ─────────→ ARRIVED
    │                   │                       │                       │
    └── CANCEL          └── CANCEL              └── CANCEL              │
          ↓                   ↓                       ↓                 │
     cancel/refund      cancel/refund           cancel_fee              │
                                                                        ▼
                                                                      IN_TRIP
                                                                        │
                                                                        ▼
                                                                     COMPLETED
                                                                        │
                                                    ┌───────────────────┴─────────────┐
                                                    │                                 │
                                                    ▼                                 ▼
                                             PAYMENT_DONE                       DISPUTE / REVIEW

Normal cancellation is supported only before IN_TRIP.
Safety or emergency handling remains a separate path after the trip begins.
`;
