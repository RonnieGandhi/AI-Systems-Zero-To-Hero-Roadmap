export const architectureAscii = `
┌──────────────────┐
│      Client      │
│ (Browser / App)  │
└────────┬─────────┘
         │
┌────────▼─────────┐
│   CDN (Static)   │  ← Seat map SVGs, event posters, JS/CSS
└────────┬─────────┘
         │
┌────────▼─────────┐
│   API Gateway    │  ← Rate limiting, JWT auth, bot detection, virtual queue gate
└────────┬─────────┘
         │
         ├───────────────┬──────────────────┬──────────────────┬───────────────────┐
         │               │                  │                  │                   │
┌────────▼────────┐ ┌────▼──────────┐ ┌─────▼──────────┐ ┌─────▼─────────┐ ┌───────▼─────┐
│ Event / Search  │ │   Booking     │ │   Payment      │ │   Virtual     │ │ Notification│
│ Service         │ │   Service     │ │   Service      │ │   Queue Svc   │ │ Service     │
│                 │ │ (Hold + Book) │ │                │ │               │ │(Email/SMS/  │
│                 │ │               │ │                │ │               │ │ Push)       │
└────────┬────────┘ └────┬──┬───────┘ └────┬───────────┘ └────┬──────────┘ └─────────────┘
         │               │  │              │                  │
┌────────▼────────┐ ┌────▼──▼──────┐ ┌─────▼──────────┐ ┌─────▼─────────┐
│ Elasticsearch   │ │   Redis      │ │   Payment      │ │   Redis       │
│ (Event search   │ │ Cluster      │ │   Gateway      │ │ (Queue ZSET)  │
│  index)         │ │ (Seat locks, │ │ (Stripe/       │ └───────────────┘
└─────────────────┘ │  avail cache,│ │  RazorPay)     │
                    │  hold timers)│ └────────────────┘
┌─────────────────┐ └──────┬───────┘
│ MySQL           │        │
│ (Events, Venues,│ ┌──────▼──────┐
│  Show Catalog)  │ │ PostgreSQL  │  ← Source of truth for bookings & seat status
└─────────────────┘ │ (Bookings,  │
                    │  Seats,     │
                    │  Payments,  │
                    │  Audit Log) │
                    └──────┬──────┘
                           │
                    ┌──────▼──────┐
                    │    Kafka    │  ← booking-events, payment-events, notification-events
                    └──────┬──────┘
                           │
           ┌───────────────┼────────────────┐
           │               │                │
    ┌──────▼──────┐ ┌──────▼──────┐  ┌──────▼──────┐
    │ Hold Expiry │ │ Analytics   │  │ Waitlist    │
    │ Worker      │ │ Consumer    │  │ Consumer    │
    │ (cleanup)   │ │(ClickHouse) │  │             │
    └─────────────┘ └─────────────┘  └─────────────┘

┌─────────────────────┐
│ Seat Map Service    │  ← WebSocket / SSE for real-time seat status push
│ (Real-time updates) │
└─────────────────────┘
`;
