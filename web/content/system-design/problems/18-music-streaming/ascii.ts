export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                         CLIENTS                                        │
│                                                                        │
│  ┌──────────────────────┐              ┌─────────────────────┐         │
│  │  Rider App           │              │  Driver App         │         │
│  │  • Request ride      │              │  • GPS stream (4s)  │         │
│  │  • Track driver      │              │  • Accept/decline   │         │
│  │  • Rate + pay        │              │  • Navigation       │         │
│  └──────────┬───────────┘              └──────────┬──────────┘         │
│             │ REST + WebSocket                    │ WebSocket (loc)    │
└─────────────│─────────────────────────────────────│────────────────────┘
              │                                     │
┌─────────────▼─────────────────────────────────────▼─────────────────────┐
│                         API Gateway                                     │
│  Auth (JWT), rate limiting, geo-routing to nearest DC                   │
└─────────────┬──────────────┬──────────────────────┬─────────────────────┘
              │              │                      │
┌─────────────▼────┐  ┌──────▼──────────┐   ┌───────▼────────────────┐
│  Ride Service    │  │ Location        │   │ Matching Service       │
│  (Trip State     │  │ Service         │   │                        │
│   Machine)       │  │                 │   │ 1. Query geo-index for │
│                  │  │ • Ingest 500K   │   │    nearby drivers      │
│  States:         │  │   GPS updates/s │   │ 2. Filter: available,  │
│  requested →     │  │ • Update in-mem │   │    correct vehicle type│
│  matched →       │  │   geospatial    │   │ 3. Rank by ETA +       │
│  driver_en_route→│  │   index         │   │    rating + acceptance │
│  arrived →       │  │ • Publish to    │   │ 4. Send request to top │
│  in_progress →   │  │   Kafka for     │   │    driver (15s timeout)│
│  completed →     │  │   tracking +    │   │ 5. Decline → next      │
│  payment_done    │  │   analytics     │   │    candidate           │
│                  │  │                 │   │ 6. Accept → create trip│
│  Compensation:   │  └────────┬────────┘   │                        │
│  cancel → refund │           │            │ Distributed lock:      │
│  dispute → review│  ┌────────▼────────┐   │ SET driver:lock:{id}   │
│                  │  │ Geospatial      │   │ NX EX 30               │
│                  │  │ Index           │   │ (prevent double-match) │
└────────┬─────────┘  │                 │   └────────────────────────┘
         │            │ In-Memory:      │
         │            │ QuadTree / H3   │          ┌──────────────────┐
         │            │ (2M drivers x   │          │ Pricing Service  │
         │            │  64B = 128 MB)  │          │                  │
         │            │                 │          │ • Surge: demand/ │
         │            │ Per-city shard  │          │   supply per H3  │
         │            │                 │          │   cell (every 30s│
         │            └─────────────────┘          │ • ETA: OSRM /    │
         │                                         │   Google Maps    │
         │                                         │ • Fare: base +   │
         │                                         │   time + dist    │
         │                                         │   x surge        │
         │                                         └──────────────────┘
         │
         ├──────────────────────┬───────────────────────┐
         │                      │                       │
┌────────▼──────┐  ┌────────────▼──────┐  ┌─────────────▼──────┐
│ Payment       │  │ Notification      │  │ Map / Route        │
│ Service       │  │ Service           │  │ Service            │
│               │  │                   │  │                    │
│ • Charge rider│  │ • Push: "Driver   │  │ • OSRM / Google    │
│   at trip end │  │   arriving in 3m" │  │   Maps Directions  │
│ • Pay driver  │  │ • SMS:trip receipt│  │ • ETA computation  │
│   weekly      │  │ • Rider ↔ Driver  │  │ • Live traffic     │
│ • Stripe/PSP  │  │   match notifs    │  │   from driver GPS  │
│ • Refunds     │  │ • APNs + FCM      │  │   data aggregation │
│ • Split fare  │  │                   │  │                    │
└───────────────┘  └───────────────────┘  └────────────────────┘

┌─────────────────────────────────────────────────────────┐
│                         DATA LAYER                      │
│                                                         │
│  ┌──────────────┐   ┌──────────────┐   ┌──────────────┐ │
│  │ PostgreSQL   │   │    Redis     │   │   Kafka      │ │
│  │              │   │              │   │              │ │
│  │ • trips      │   │ • Driver loc │   │ • driver-    │ │
│  │ • users      │   │   (GeoSet)   │   │   location   │ │
│  │ • payments   │   │ • Session    │   │ • trip-events│ │
│  │ • driver     │   │ • Surge      │   │ • payment-   │ │
│  │   profiles   │   │   cache per  │   │   events     │ │
│  │ • vehicles   │   │   H3 cell    │   │ • push-notif │ │
│  │ • regions    │   │ • Driver     │   │              │ │
│  │              │   │   lock       │   │ → Analytics  │ │
│  │              │   │   (match     │   │ → Fraud      │ │
│  │              │   │   guard)     │   │ → ETA model  │ │
│  └──────────────┘   └──────────────┘   └──────────────┘ │
└─────────────────────────────────────────────────────────┘
`;

export const playbackRoyaltyAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                   PLAYBACK & ROYALTY PIPELINE                          │
│                                                                        │
│  Client ──playback report──► API ──► Kafka (playback-events)           │
│                                          │                             │
│                                    ┌─────▼──────┐                      │
│                                    │ Flink      │                      │
│                                    │(Dedup,     │                      │
│                                    │ validate   │                      │
│                                    │ ≥30s,      │                      │
│                                    │ fraud      │                      │
│                                    │ filter)    │                      │
│                                    └─────┬──────┘                      │
│                                          │                             │
│                              ┌───────────┼───────────┐                 │
│                              │           │           │                 │
│                        ┌─────▼─────┐ ┌───▼──────┐ ┌──▼────────┐        │
│                        │ PostgreSQL│ │ClickHouse│ │ Royalty   │        │
│                        │(Stream    │ │(Listening│ │ Ledger DB │        │
│                        │ Counts)   │ │Analytics)│ │(Payments) │        │
│                        └───────────┘ └──────────┘ └───────────┘        │
└────────────────────────────────────────────────────────────────────────┘
`;

export const rangeRequestsAscii = `
Client                                                 CDN Edge
  │                                                       │
  │ GET /audio/track-42/320.ogg                           │
  │ Range: bytes=0-262143                                 │  ← First 256 KB chunk
  │──────────────────────────────────────────────────────►│
  │                                                       │
  │ 206 Partial Content                                   │
  │ Content-Range: bytes 0-262143/5242880                 │
  │◄──────────────────────────────────────────────────────│
  │                                                       │
  │ (decode + start playing after ~1s)                    │
  │                                                       │
  │ Range: bytes=262144-524287                            │  ← Second chunk (prefetch)
  │──────────────────────────────────────────────────────►│
  │                                                       │
  │ ...continues until song ends...                       │
`;
