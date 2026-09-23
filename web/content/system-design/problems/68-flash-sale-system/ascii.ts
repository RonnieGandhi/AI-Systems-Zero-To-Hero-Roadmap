export const architectureAscii = `

┌──────────────────────────────────────────────────────────────────────────────┐
│                         PRE-SALE (T-24h to T-0)                              │
│                                                                              │
│  Admin Console ──► Flash Sale Config Service ──► PostgreSQL                  │
│                                                     │                        │
│                                                     ▼                        │
│                                           ┌──────────────────────┐           │
│                                           │     Pre-warm Service │           │
│                                           │ • Pre-render sale    │           │
│                                           │   HTML               │           │
│                                           │ • Push static assets │           │
│                                           │   to global CDN      │           │
│                                           │ • Load sale stock    │           │
│                                           │   into Redis         │           │
│                                           │ • Keep 1% inventory  │           │
│                                           │   safety buffer      │           │
│                                           │ • Pre-scale API      │           │
│                                           │   servers            │           │
│                                           └──────────────────────┘           │
│                                                                              │
└──────────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────────┐
│                           SALE ACTIVE (T=0 onwards)                          │
│                                                                              │
│  User Browser                                                                │
│       │                                                                      │
│       ▼                                                                      │
│  ┌────────────────────┐                                                      │
│  │ CDN Edge           │ ◄── Pre-rendered static HTML + JS                    │
│  │ Sale page + JS     │     Server time sync for countdown                   │
│  │                    │     Buy button revealed at T=0                       │
│  └─────────┬──────────┘     2M page-load refresh storm absorbed at edge      │
│            │                                                                 │
│            ▼                                                                 │
│  ┌────────────────────┐                                                      │
│  │ WAF / Edge         │                                                      │
│  │ Cloudflare / WAF   │ ◄── Rate limit: 10 req/sec/IP                        │
│  │                    │     JS challenge + known bot signatures              │
│  │                    │     JA3 fingerprinting + 30% to 50% bot traffic      │
│  └─────────┬──────────┘                                                      │
│            │                                                                 │
│            ▼                                                                 │
│  ┌────────────────────┐                                                      │
│  │ Virtual Queue      │ ◄── Queue entry validation                           │
│  │ Service            │     CAPTCHA + device fingerprint + account age       │
│  │                    │                                                      │
│  │ Redis queue state: │     INCR queue_position for deterministic position   │
│  │ • sorted set       │     ZADD with monotonic position as score            │
│  │ • queue position   │     ZPOPMIN: admit up to 10K users/sec               │
│  │ • admission state  │     Rate tuned to stock + downstream capacity        │
│  └─────────┬──────────┘                                                      │
│            │                                                                 │
│            │ admission JWT (TTL 60s)                                         │
│            ▼                                                                 │
│  ┌────────────────────┐                                                      │
│  │ Flash Sale Service │ ◄── Validate admission JWT                           │
│  │ Stateless API      │     Validate authoritative sale.start_time           │
│  │                    │     Execute Redis Lua atomically                     │
│  │                    │     • check idempotency result                       │
│  │                    │     • check per-user limit                           │
│  │                    │     • check device ownership                         │
│  │                    │     • DECRBY stock, then undo if below zero          │
│  │                    │     • create reservation + store result              │
│  │                    │     Purchase target: <100 ms p99                     │
│  └─────────┬──────────┘                                                      │
│            │                                                                 │
│            ▼                                                                 │
│  ┌──────────────────────────────────────────────────────────────────────┐    │
│  │ Redis Cluster                                                        │    │
│  │ • flash_stock:{sale_id}:{sku_id}  • user_limit, TTL 86400            │    │
│  │ • reservation:{token}, TTL 600    • idempotency:{key}, TTL 86400     │    │
│  │ • device:{fingerprint}, TTL 86400 • queue:{sale_id}                  │    │
│  │ • queue_position:{sale_id}       • admission:{user_id}, TTL 60       │    │
│  │                                                                      │    │
│  │ Inventory reservation path is atomic through Lua.                    │    │
│  │ Lua execution target: <1 ms.                                         │    │
│  │ WAIT 1 waits for replica acknowledgment before confirmation.         │    │
│  │ Reservation expiry and compensation release stock back to this key.  │    │
│  └─────────┬───────────────────────────────────────┬────────────────────┘    │
│            │                                       │                         │
│            │ successful reservation                │ stock reaches zero      │
│            ▼                                       ▼                         │
│  ┌──────────────────────────────┐        ┌──────────────────────────────┐    │
│  │ Kafka: flash-order-events    │        │ SOLD_OUT broadcast           │    │
│  │ • 64 partitions              │        │ via queue WebSocket / SSE    │    │
│  │ • key: sale_id               │        │ to waiting queue participants│    │
│  │ • retention: 3 days          │        └──────────────────────────────┘    │
│  │ • at-least-once delivery     │                                            │
│  │ • DLQ after 3 retries        │                                            │
│  │ • lag alert if >30s active   │                                            │
│  │ • events: reservation.created│                                            │
│  │   payment.success            │                                            │
│  └──────────────┬───────────────┘                                            │
│                 │                                                            │
│       ┌─────────┼──────────────────┐                                         │
│       │         │                  │                                         │
│       ▼         ▼                  ▼                                         │
│  ┌───────────┐ ┌────────────┐ ┌───────────────────┐                          │
│  │ Order     │ │ Payment    │ │ Notification      │                          │
│  │ Creator   │ │ Consumer   │ │ Consumer          │                          │
│  │ Consumer  │ │ / Service  │ │ payment.success   │                          │
│  │ reserve.  │ │ charge     │ │ -> email / push   │                          │
│  │ created   │ │ in 10-min  │ │                   │                          │
│  │ idempotent│ │ window     │ │                   │                          │
│  │ INSERT    │ │ payment    │ │                   │                          │
│  │ into      │ │ method     │ │                   │                          │
│  │ PostgreSQL│ │ checks     │ │                   │                          │
│  └────┬──────┘ └─────┬──────┘ └───────────────────┘                          │
│       │              │                                                       │
│       ▼              ├──────────────► payment.success ────────► Kafka        │
│  ┌──────────────┐    │                                                       │
│  │ PostgreSQL   │    │  Payment failure / timeout                            │
│  │ flash_sale_  │    │        │                                              │
│  │ orders       │    │        ▼                                              │
│  │ durable      │    │  ┌──────────────────────────┐                         │
│  │ records      │    └─►│ Reservation Release      │                         │
│  └──────────────┘       │ Worker / Expiry Handler  │                         │
│                         │ • payment failure        │                         │
│                         │ • 10-min TTL expiry      │                         │
│                         │ • INCR stock             │                         │
│                         └────────────┬─────────────┘                         │
│                                      │                                       │
│                                      └────────────► Redis                    │
│                                                                              │
│  Payment success ──► Post-purchase Fraud Detection                           │
│                       • shared payment methods / addresses                   │
│                       • reseller anomaly patterns                            │
│                       • payment-method reuse checks                          │
│                       • flagged cancellation + stock release                 │
│                                      │                                       │
│                                      └────────────► Reservation Release      │
│                                                                              │
│  Post-sale Reconciliation                                                    │
│  PostgreSQL confirmed orders ──► warehouse stock comparison                  │
│  └──► cancel/refund excess orders when a failover discrepancy is detected    │
│                                                                              │
│  Queue status channel ──► User Browser: position / wait updates / SOLD_OUT   │
│                                                                              │
│  Multi-region: CDN is global, but flash-sale inventory is pinned to one      │
│  authoritative region. Only admitted purchase traffic reaches that region.   │
│                                                                              │
└──────────────────────────────────────────────────────────────────────────────┘
`;
