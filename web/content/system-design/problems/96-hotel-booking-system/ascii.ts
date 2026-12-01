export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                         CLIENTS                                        │
│  Web / Mobile App / OTA Partners (Booking.com, Expedia APIs)           │
└───────────────────────────┬────────────────────────────────────────────┘
                            │
┌───────────────────────────▼────────────────────────────────────────────┐
│                    API GATEWAY                                         │
│  Rate limiting, JWT auth, partner API key validation                   │
└───────────────────────────┬────────────────────────────────────────────┘
                            │
         ┌──────────────────┼──────────────────┬────────────────┐
         │                  │                  │                │
┌────────▼──────┐  ┌────────▼──────┐  ┌────────▼──────┐ ┌───────▼──────┐
│ Search        │  │ Booking       │  │ Pricing       │ │ Notification │
│ Service       │  │ Service       │  │ Service       │ │ Service      │
│               │  │               │  │               │ │              │
│ - Geo+date    │  │ - Redis hold  │  │ - Dynamic     │ │ - Confirm    │
│   queries     │  │   (TTL 15m)   │  │   pricing     │ │   emails     │
│ - Filters     │  │ - Payment     │  │ - Demand/     │ │ - Cancel     │
│ - Sort/rank   │  │ - Confirm with│  │   season adj  │ │   alerts     │
│ - Availability│  │   FOR UPDATE  │  │ - Rate parity │ │ - Reminders  │
│   bitmap check│  │ - Cancel      │  │   enforcement │ │              │
└───────┬───────┘  └───────┬───────┘  └───────┬───────┘ └──────────────┘
        │                  │                  │
┌───────▼──────┐  ┌────────▼──────────────────▼──────────────────────┐
│Elasticsearch │  │  PostgreSQL (16 shards by hotel_id)              │
│              │  │                                                  │
│ - Hotel      │  │  - room_inventory (monthly date partitions)      │
│ - Geo index  │  │  - reservations (booking records)                │
│ - Amenities  │  │  - hotels, room_types (master data)              │
│ - Reviews    │  │  - cancellation_policies                         │
│              │  │                                                  │
│ - Facets     │  │  READ COMMITTED + SELECT ... FOR UPDATE          │
└──────────────┘  └──────────────────────────────────────────────────┘

┌────────────────────┐  ┌────────────────────┐  ┌────────────────────┐
│ Redis              │  │ Kafka              │  │ Payment Svc        │
│                    │  │                    │  │ (Stripe/PSP)       │
│ - Availability     │  │ - booking-events   │  │                    │
│   bitmap (30s)     │  │ - inventory-       │  │ - Charge           │
│ - Price cache      │  │   updates          │  │ - Refund           │
│ - Checkout holds   │  │ - search-          │  │ - Webhook          │
│   (TTL 15m)        │  │   analytics        │  │                    │
└────────────────────┘  └────────────────────┘  └────────────────────┘

Search path:  Search Service → Elasticsearch (geo + filters) → Redis
              availability bitmap (top 50 hotels) → Pricing Service
Booking path: Booking Service → Redis hold (TTL 15m) → Payment Svc →
              PostgreSQL confirm (FOR UPDATE on every night) →
              Kafka booking-events → Notification Service
Refresh path: Kafka inventory-updates → bitmap refresh (every 30s and
              on every booking or cancellation)
`;
