export const architectureAscii = `
                         ┌──────────────────┐
                         │      Client      │
                         │ (Browser / App)  │
                         └────────┬─────────┘
                                  │
                    ┌─────────────┴─────────────┐
                    │                           │
              Static assets                API / WebSocket
                    │                           │
                    ▼                           ▼
           ┌────────────────┐        ┌──────────────────────────┐
           │      CDN       │        │       API Gateway        │
           │ Seat maps,     │        │ JWT, rate limiting,      │
           │ posters, JS/CSS│        │ bot checks, queue gate   │
           └────────────────┘        └───────────┬──────────────┘
                                                 │
                         ┌───────────────────────┼──────────────────────┐
                         │                       │                      │
                         ▼                       ▼                      ▼
                 ┌────────────────┐      ┌───────────────┐      ┌────────────────┐
                 │ Event / Search │      │ Virtual Queue │      │    Booking     │
                 │ Service        │      │ Service       │      │    Service     │
                 │                │      │               │      │ Hold + Book    │
                 │ Event catalog, │      │ Admission     │      │ Reserved + GA  │
                 │ show metadata  │      │ control       │      │ inventory      │
                 └───────┬────────┘      └───────┬───────┘      └───────┬────────┘
                         │                       │                      │
                         ▼                       ▼                      │
                 ┌──────────────┐       ┌──────────────┐                │
                 │ Elasticsearch│       │ Redis        │◄───────────────┤
                 │ Event search │       │ Queue ZSET   │                │
                 └──────────────┘       └──────────────┘                │
                                                                        │
                                   ┌────────────────────────────────────┤
                                   │                                    │
                                   ▼                                    ▼
                            ┌───────────────┐                    ┌────────────────┐
                            │    Redis      │                    │    Payment     │
                            │    Cluster    │                    │    Service     │
                            │ Seat locks    │                    │ Authorize,     │
                            │ Hold TTLs     │                    │ Capture,       │
                            │ Availability  │                    │ Reconcile      │
                            │ cache         │                    └───────┬────────┘
                            └───────┬───────┘                            │
                                    │                                    ▼
                                    │                            ┌────────────────┐
                                    │                            │ Payment Gateway│
                                    │                            │ Stripe /       │
                                    │                            │ Razorpay       │
                                    │                            └────────────────┘
                                    │
                                    ▼
                    ┌───────────────────────────────────────────┐
                    │               PostgreSQL                  │
                    │ Authoritative transactional store         │
                    │                                           │
                    │ Venues / Sections                         │
                    │ Seats / Holds / Bookings                  │
                    │ Payments / Audit Log                      │
                    │ Seat / Booking / Payment Outboxes         │
                    │ available_seats maintained transactionally│
                    └──────────────────────┬────────────────────┘
                                           │
                              ┌────────────▼─────────────┐
                              │ Transactional Outbox     │
                              │ Publishers               │
                              └────────────┬─────────────┘
                                           │
                                           ▼
                              ┌──────────────────────────┐
                              │          Kafka           │
                              │ seat-status-changes      │
                              │ booking-events           │
                              │ payment-events           │
                              │ notification-events      │
                              └────────────┬─────────────┘
                                           │
                ┌──────────────────────────┼───────────────────────────┐
                │                          │                           │
                ▼                          ▼                           ▼
       ┌────────────────┐         ┌────────────────┐          ┌────────────────┐
       │ Seat Map       │         │ Notification   │          │ Analytics      │
       │ Service        │         │ Service        │          │ Consumer       │
       │ WebSocket      │         │ Email / SMS /  │          │ ClickHouse     │
       │ availability   │         │ Push           │          └────────────────┘
       └────────────────┘         └───────┬────────┘
                                          │
                                          ▼
                                 ┌────────────────┐
                                 │ Channel Workers│
                                 │ Email / SMS /  │
                                 │ Push providers │
                                 └────────────────┘

                         Other Kafka consumers:
                         • Waitlist Consumer
                         • Payment Reconciliation
                         • Availability Cache Updater

                 Background path:
                 Hold Expiry Worker
                    → PostgreSQL expiry transaction
                    → Seat Status Outbox
                    → Kafka
`;

export const bookingFlowAscii = `
Booking & Hold Sequence:

User        API GW       VirtualQ       BookingSvc       Redis        PostgreSQL      PaymentSvc       PSP
 │            │             │               │              │              │              │             │
 │── Buy ────►│             │               │              │              │              │             │
 │            │── isHot? ──►│               │              │              │              │             │
 │◄─ queue ───│◄────────────│               │              │              │              │             │
 │◄─ turn/JWT │◄────────────│               │              │              │              │             │
 │            │             │               │              │              │              │             │
 │── POST hold►─────────────┴──────────────►│              │              │              │             │
 │            │                             │── Lua hold ─►│              │              │             │
 │            │                             │◄── OK ───────│              │              │             │
 │            │                             │── HOLD TX ─────────────────►│              │             │
 │            │                             │  seats held + count + outbox│              │             │
 │            │                             │◄─────── COMMIT ─────────────│              │             │
 │◄─ hold OK ─│◄────────────────────────────│              │              │              │             │
 │            │                             │              │              │              │             │
 │── POST confirm──────────────────────────►│              │              │              │             │
 │            │                             │── authorize ──────────────────────────────►│             │
 │            │                             │              │              │              │── authorize►│
 │            │                             │              │              │              │◄── OK ──────│
 │            │                             │◄──────── authorization persisted ──────────│             │
 │            │                             │── BOOKING TX ─────────────────────────────►│             │
 │            │                             │   seats BOOKED + pending_capture + outbox  │             │
 │            │                             │◄──────────── COMMIT ────────│              │             │
 │            │                             │── capture ────────────────────────────────►│             │
 │            │                             │              │              │              │── capture ─►│
 │            │                             │              │              │              │◄── success ─│
 │            │                             │◄──────────── capture success ──────────────│             │
 │            │                             │── confirm TX ─────────────────────────────►│             │
 │            │                             │   booking = confirmed + outbox             │             │
 │            │                             │◄──────────── COMMIT ─────────│             │             │
 │◄── booking confirmed ────────────────────│              │               │             │             │
`;

export const seatStatesAscii = `
Seat Lifecycle:

  ┌────────────┐       successful hold        ┌────────────┐
  │  AVAILABLE │ ───────────────────────────► │    HELD    │
  │            │                              │            │
  └─────▲──────┘                              └─────┬──────┘
        │                                           │
        │ hold expires /                            │ booking transaction
        │ authorization fails                       │ commits
        │ before booking                            │
        │                                           ▼
        │                                    ┌────────────┐
        │                                    │   BOOKED   │
        │                                    │            │
        │                                    │ Seat stays │
        │                                    │ booked and │
        │                                    │ booking is │
        │                                    │ pending_   │
        │                                    │ capture    │
        │                                    │ until PSP  │
        │                                    │ capture    │
        │                                    │ succeeds   │
        │                                    └─────┬──────┘
        │                                          │
        │                                          │ payment capture
        │                                          │ succeeds
        │                                          ▼
        │                                  Booking status becomes
        │                                  CONFIRMED (seat remains
        │                                  BOOKED)
        │
        │                             cancellation / payment compensation
        │                             when inventory is returned
        └──────────────────────────────────────────┘
`;
