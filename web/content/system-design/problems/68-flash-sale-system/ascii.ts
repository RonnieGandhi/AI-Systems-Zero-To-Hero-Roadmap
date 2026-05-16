export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                    PRE-SALE (T-24h to T-0)                             │
│                                                                        │
│  Admin Console ──> Flash Sale Config Service ──> PostgreSQL (sale defs)│
│                                                     │                  │
│                                              ┌──────▼───────┐          │
│                                              │ Pre-warm     │          │
│                                              │ Service      │          │
│                                              │ - Pre-render │          │
│                                              │   static HTML│          │
│                                              │ - Push to CDN│          │
│                                              │ - Load stock │          │
│                                              │   into Redis │          │
│                                              │ - Pre-scale  │          │
│                                              │   API servers│          │
│                                              └──────────────┘          │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│                    SALE ACTIVE (T=0 onwards)                           │
│                                                                        │
│  User Browser                                                          │
│       │                                                                │
│  ┌────▼──────────┐                                                     │
│  │ CDN (sale     │ <── Pre-rendered static HTML                        │
│  │ page ┼ JS     │     Countdown JS (client-side, no origin call)      │
│  │ countdown)    │     Buy button revealed at T=0 by JS                │
│  └────┬──────────┘     1M page loads -> zero origin traffic            │
│       │                                                                │
│       │ (user clicks "Buy" at T=0)                                     │
│       │                                                                │
│  ┌────▼──────────┐                                                     │
│  │ WAF/CDN Edge  │ <── Bot detection layer                             │
│  │ (Cloudflare)  │     Rate limit: 10 req/sec/IP                       │
│  │               │     JS challenge, JA3 fingerprint                   │
│  └────┬──────────┘     Block known bot signatures                      │
│       │                                                                │
│  ┌────▼──────────┐                                                     │
│  │ Virtual Queue │ <── Controlled admission                            │
│  │ Service       │     INCR queue_position -> show position            │
│  │               │     ZPOPMIN: admit 10K users/sec FIFO               │
│  │ Redis:        │     Issue admission JWT (TTL 60s)                   │
│  │  sorted set   │     If stock gone -> broadcast SOLD_OUT             │
│  └────┬──────────┘                                                     │
│       │                                                                │
│       │ (admitted users with JWT)                                      │
│       │                                                                │
│  ┌────▼──────────┐                                                     │
│  │ Flash Sale    │ <── Purchase decision service                       │
│  │ Service       │     Validate admission JWT                          │
│  │ (stateless    │     Validate idempotency key                        │
│  │  API servers, │     Execute Redis Lua script (atomic):              │
│  │  pre-scaled)  │       - check user limit                            │
│  └────┬──────────┘       - DECRBY stock (undo if < 0)                  │
│       │                  - INCRBY user count                           │
│       │                  Result: reserved │ sold_out │ limit_exceeded  │
│       │                                                                │
│  ┌────▼──────────┐                                                     │
│  │ Redis         │ <── Single source of truth during sale              │
│  │ (flash_stock, │     All reads/writes via Lua script                 │
│  │  user_limits, │     WAIT 1 for replica sync (durability)            │
│  │  reservations)│     TTL 600 on reservations (10-min payment window) │
│  └────┬──────────┘                                                     │
│       │                                                                │
│       │ (on successful reservation)                                    │
│       │                                                                │
│  ┌────▼──────────┐                                                     │
│  │ Kafka         │ <── Decouple purchase from order creation           │
│  │ (flash-order  │     Guaranteed delivery (at-least-once)             │
│  │  events)      │     Partitioned by sale_id                          │
│  └────┬──────────┘                                                     │
│       │                                                                │
│  ┌────▼──────────┐     ┌───────────────┐     ┌───────────────────┐     │
│  │ Order Service │────>│ Payment       │────>│ Notification      │     │
│  │ (create order,│     │ Service       │     │ Service           │     │
│  │  consume Kafka│     │ (charge within│     │ (confirmation     │     │
│  │  event,       │     │  10-min       │     │  email/push)      │     │
│  │  idempotent)  │     │  window)      │     │                   │     │
│  └────┬──────────┘     └───────┬───────┘     └───────────────────┘     │
│       │                        │                                       │
│  ┌────▼──────────┐     ┌───────▼───────┐                               │
│  │ PostgreSQL    │     │ On payment    │                               │
│  │ (flash_sale_  │     │ failure/      │                               │
│  │  orders,      │     │ timeout:      │                               │
│  │  durable      │     │ INCR stock    │                               │
│  │  records)     │     │ back in Redis │                               │
│  └───────────────┘     └───────────────┘                               │
└────────────────────────────────────────────────────────────────────────┘
`;
