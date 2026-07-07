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
└────────┬────────┘ └────┬──┬──┬────┘ └────┬───────────┘ └────┬──────────┘ └─────────────┘
         │               │  │  │           │                  │
┌────────▼────────┐ ┌────▼──┴──┴───┐ ┌─────▼──────────┐ ┌─────▼─────────┐
│ Elasticsearch   │ │   Redis      │ │   Payment      │ │   Redis       │
│ (Event search   │ │ Cluster      │ │   Gateway      │ │ (Queue ZSET)  │
│  index)         │ │ (Seat locks, │ │ (Stripe/       │ └───────────────┘
└─────────────────┘ │  avail cache,│ │  RazorPay)     │
                    │  hold timers)│ └────────────────┘
┌─────────────────┐ └──────┬───┬───┘
│ MySQL           │        │   │
│ (Events, Venues,│ ┌──────▼───┴──┐
│  Show Catalog)  │ │ PostgreSQL  │  ← Source of truth for bookings & seat status
└─────────────────┘ │ (Bookings,  │
                    │  Seats,     │
                    │  Payments,  │
                    │  Audit Log) │
                    └──────────┬──┘
                               │
                    ┌──────────▼──┐
                    │    Kafka    │  ← booking-events, payment-events, notification-events
                    └──────┬──────┘
                           │
           ┌───────────────┼────────────────┬───────────────┐
           │               │                │               │
    ┌──────▼──────┐ ┌──────▼──────┐  ┌──────▼──────┐ ┌────▼────────┐
    │ Hold Expiry │ │ Analytics   │  │ Waitlist    │ │ Seat Map    │
    │ Worker      │ │ Consumer    │  │ Consumer    │ │ Service     │
    │ (cleanup)   │ │(ClickHouse) │  │             │ │ (WebSocket) │
    └─────────────┘ └─────────────┘  └─────────────┘ └─────────────┘
`;

export const bookingFlowAscii = `
Booking & Hold Sequence:

User                 API GW           VirtualQ         BookingSvc         Redis            PostgreSQL       PaymentSvc
 │                     │                 │                │                 │                  │                │
 │─── "Book Tickets" ─►│── isHotEvent? ─►│                │                 │                  │                │
 │◄── "Queue pos #42" ─│◄────────────────│                │                 │                  │                │
 │◄── "Your turn!" ────│◄─ issue JWT ────│                │                 │                  │                │
 │                     │                 │                │                 │                  │                │
 │─── POST /hold ─────►│─── validate JWT ────────────────►│                 │                  │                │
 │                     │                 │                │── SET NX EX ───►│                  │                │
 │                     │                 │                │◄── OK ──────────│                  │                │
 │                     │                 │                │── UPDATE status ──────────────────►│                │
 │◄── hold confirmed ──│◄─────────────────────────────────│                 │                  │                │
 │                     │                 │                │                 │                  │                │
 │─── POST /confirm ──►│─────────────────────────────────►│                 │                  │                │
 │                     │                 │                │── verify hold──►│                  │                │
 │                     │                 │                │────────────────── auth payment ────────────────────►│
 │                     │                 │                │◄─────────────────── payment OK ─────────────────────│
 │                     │                 │                │── BEGIN TXN ──────────────────────►│                │
 │                     │                 │                │   BOOKING RECORD                   │                │
 │                     │                 │                │── COMMIT ─────────────────────────►│                │
 │◄── booking success ─│◄─────────────────────────────────│                 │                  │                │
`;

export const seatStatesAscii = `
Seat Lifecycle:

  ┌───────────┐    hold acquired     ┌───────────┐    payment OK       ┌───────────┐
  │ AVAILABLE │ ──────────────────►  │   HELD    │ ──────────────────► │  BOOKED   │
  │ (available)│                     │  (held)   │                     │ (booked)  │
  └───────────┘                      └─────┬─────┘                     └─────┬─────┘
       ▲                                   │                                 │
       │              hold expired /       │                          cancel/refund
       │              payment failed       │                                 │
       └───────────────────────────────────┘                                 │
       ▲                                                                     │
       └─────────────────────────────────────────────────────────────────────┘
`;
