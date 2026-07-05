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
         ┌──────────────────┼──────────────────┬─────────────────┐
         │                  │                  │                 │
┌────────▼──────┐  ┌────────▼──────┐  ┌────────▼──────┐ ┌───────▼──────┐
│ Search        │  │ Booking       │  │ Pricing       │ │ Notification │
│ Service       │  │ Service       │  │ Service       │ │ Service      │
│               │  │               │  │               │ │              │
│ - Geo+date    │  │ - Reserve     │  │ - Dynamic     │ │ - Confirm    │
│   queries     │  │ - Payment     │  │   pricing     │ │   emails     │
│ - Filters     │  │ - Confirm     │  │ - Demand/     │ │ - Cancel     │
│ - Sort/rank   │  │ - Cancel      │  │   season adj  │ │   alerts     │
│ - Availability│  │ - Race cond   │  │ - Rate parity │ │ - Reminders  │
│   check       │  │   prevention  │  │   enforcement │ │              │
└───────┬───────┘  └───────┬───────┘  └───────┬───────┘ └──────────────┘
        │                  │                  │
┌───────▼──────┐  ┌────────▼──────────────────▼──────────────────────┐
│Elasticsearch │  │  PostgreSQL (Primary DB)                         │
│              │  │                                                  │
│ - Hotel      │  │  - room_inventory (calendar-based, per room-night│
│   profiles   │  │  - reservations (booking records)                │
│ - Geo index  │  │  - hotels, room_types (master data)              │
│ - Amenities  │  │  - cancellation_policies                         │
│ - Reviews    │  │                                                  │
│ - Facets     │  │  SELECT ... FOR UPDATE for race condition prevent│
└──────────────┘  └──────────────────────────────────────────────────┘

┌──────────────┐  ┌──────────────┐  ┌──────────────┐
│ Redis        │  │ Kafka        │  │ Payment Svc  │
│              │  │              │  │ (Stripe/PSP) │
│ - Inventory  │  │ - booking-   │  │              │
│   cache      │  │   events     │  │ - Charge     │
│ - Price      │  │ - inventory- │  │ - Refund     │
│   cache      │  │   updates    │  │ - Webhook    │
│ - Hold locks │  │ - search-    │  │              │
│   (TTL 15m)  │  │   analytics  │  │              │
└──────────────┘  └──────────────┘  └──────────────┘
`;
