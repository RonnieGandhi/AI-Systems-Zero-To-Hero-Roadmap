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
│ - Geo+date    │  │ - Hold script │  │ - Dynamic     │ │ - Confirm    │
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
│ - Avail counters   │  │ - search-          │  │ - Webhook          │
│   + holds (15m)    │  │   analytics        │  │                    │
└────────────────────┘  └────────────────────┘  └────────────────────┘

Search path:  Search Service → Elasticsearch (geo + filters) → Redis
              availability bitmap (top 50 hotels) → Pricing Service
Booking path: Booking Service → Redis hold (Lua: decrement the counter of
              every night, TTL 15m) → Payment Svc →
              PostgreSQL confirm (FOR UPDATE on every night) →
              Kafka booking-events → Notification Service
Hold release: confirm drops the hold, cancel or expiry (sweeper) INCRs each
              night counter once. Redis loss: rebuild counters = overbooking_limit
              - booked_rooms - unexpired PENDING holds from PostgreSQL.
Refresh path: Kafka inventory-updates → bitmap refresh (every 30s and
              on every booking or cancellation)

Load targets (busiest second of a normal day, 5x at the holiday peak):
  50K searches/s and 5K booking attempts/s, which is 3,125 hold requests
  plus 1,875 confirmations at a 60% hold-to-confirm rate.
  Holiday peak: 250K searches/s and 25K attempts/s (15,625 holds + 9,375
  confirmations). Only confirmations lock room-night rows.
Daily demand: 50M rooms x 65% occupancy / 3-night stays = ~10.8M confirmed
  bookings per day, about 125/s on average, so 5K/s is peak headroom (~15x)
  and not a daily rate.
`;
