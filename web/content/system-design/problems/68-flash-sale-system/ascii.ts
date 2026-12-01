export const architectureAscii = `

┌──────────────────────────────────────────────────────────────────────────────┐
│                           PRE-SALE (T-24h to T-0)                            │
│                                                                              │
│  Admin Console ──► Flash Sale Config Service ──► PostgreSQL                  │
│                                                      │                       │
│                                                      ▼                       │
│                                           ┌──────────────────────┐           │
│                                           │ Pre-warm Service     │           │
│                                           │ • Pre-render sale    │           │
│                                           │   HTML               │           │
│                                           │ • Push static assets │           │
│                                           │   to global CDN      │           │
│                                           │ • Load sale stock    │           │
│                                           │   into Redis (990 of │           │
│                                           │   1,000 units)       │           │
│                                           │ • Keep 1% inventory  │           │
│                                           │   safety buffer      │           │
│                                           │ • Pre-scale API      │           │
│                                           │   servers            │           │
│                                           └──────────────────────┘           │
└──────────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────────┐
│                          SALE ACTIVE (T=0 onwards)                           │
│                                                                              │
│  User Browser                                                                │
│       │                                                                      │
│       ▼                                                                      │
│  ┌────────────────────┐                                                      │
│  │ CDN Edge           │ ◄── Pre-rendered static HTML + JS                    │
│  │ Sale page + JS     │     Server time sync for countdown                   │
│  │                    │     Buy button revealed at T=0                       │
│  │                    │     2M page loads/sec absorbed at the edge           │
│  └─────────┬──────────┘                                                      │
│            │                                                                 │
│            ▼                                                                 │
│  ┌────────────────────┐                                                      │
│  │ WAF / Edge         │                                                      │
│  │ Cloudflare / WAF   │ ◄── Rate limit: 10 req/sec/IP                        │
│  │                    │     JS challenge + known bot signatures              │
│  │                    │     JA3 fingerprinting flags non-browsers            │
│  └─────────┬──────────┘     30% to 50% of requests are bots                  │
│            │                                                                 │
│            ▼                                                                 │
│  ┌────────────────────┐                                                      │
│  │ Virtual Queue      │ ◄── Queue opens at T-5 min, users enter early        │
│  │ Service            │     Entry validation: invisible CAPTCHA, device      │
│  │                    │     fingerprint, account age (<24h blocked)          │
│  │ Redis queue state: │     INCR queue_position for a deterministic position │
│  │ • sorted set       │     ZADD with monotonic position as score            │
│  │ • queue position   │     ZPOPMIN: admit up to 10K users/sec               │
│  │ • admission state  │     Rate tuned to stock + downstream capacity        │
│  │                    │     Position updates every 5 s over WebSocket / SSE  │
│  └─────────┬──────────┘                                                      │
│            │                                                                 │
│            │ admission JWT (TTL 60s) goes to the client for POST /purchase   │
│            ▼                                                                 │
│  ┌────────────────────┐                                                      │
│  │ Flash Sale Service │ ◄── Validate admission JWT                           │
│  │ Stateless API      │     Validate authoritative sale.start_time           │
│  │                    │     Execute Redis Lua atomically                     │
│  │                    │     • check idempotency result                       │
│  │                    │     • check per-user limit (max 2 units)             │
│  │                    │     • check device ownership                         │
│  │                    │     • DECRBY stock, then undo if below zero          │
│  │                    │     • create reservation + store result              │
│  │                    │     Then WAIT 1 20 for replica acknowledgment        │
│  │                    │     Purchase target: <100 ms p99                     │
│  └─────────┬──────────┘                                                      │
│            │                                                                 │
│            ▼                                                                 │
│  ┌──────────────────────────────────────────────────────────────────────┐    │
│  │ Redis Cluster (every key of a sale carries the {sale_id} hash tag)   │    │
│  │ • flash_stock:{sale_id}:{sku_id}  atomic DECRBY, 990 of 1,000 loaded │    │
│  │ • user_limit:{sale_id}:{user_id}  max 2, TTL 86400, freed on release │    │
│  │ • idempotency:{sale_id}:{key}     reservation result, TTL 86400      │    │
│  │ • reservation:{sale_id}:{token}   user, sku, qty, TTL 600            │    │
│  │ • released:{sale_id}:{token}      release marker, TTL 86400          │    │
│  │ • device:{sale_id}:{fingerprint}  owning user_id, TTL 86400          │    │
│  │ • queue:{sale_id}                 sorted set, score = queue position │    │
│  │ • queue_position:{sale_id}        INCR counter                       │    │
│  │ • admission:{sale_id}:{user_id}   admitted flag, TTL 60              │    │
│  │                                                                      │    │
│  │ Inventory reservation is atomic through Lua (<1 ms per execution).   │    │
│  │ WAIT 1 20 waits for replica acknowledgment before confirmation.      │    │
│  │ Reservation expiry and compensation release stock back to this key.  │    │
│  └─────────┬──────────────────────────────────────┬─────────────────────┘    │
│            │                                      │                          │
│            │ successful reservation               │ stock reaches 0          │
│            ▼                                      ▼                          │
│  ┌──────────────────────────────┐        ┌──────────────────────────────┐    │
│  │ Kafka: flash-order-events    │        │ SOLD_OUT broadcast           │    │
│  │ • 64 partitions              │        │ via queue WebSocket / SSE    │    │
│  │ • key: sale_id#shard (16)    │        │ to waiting queue participants│    │
│  │ • retention: 3 days          │        │                              │    │
│  │ • at-least-once delivery     │        │                              │    │
│  │ • DLQ after 3 retries        │        │                              │    │
│  │ • lag alert if >30s active   │        │                              │    │
│  │ • events: reservation.created│        │                              │    │
│  │   (Flash Sale Service) and   │        │                              │    │
│  │   payment.success (payment)  │        │                              │    │
│  └──────────────┬───────────────┘        └──────────────────────────────┘    │
│                 │                                                            │
│            ┌────┴───────────────────┬────────────────────────┐               │
│            ▼                        ▼                        ▼               │
│  ┌────────────────────┐ ┌────────────────────────┐ ┌────────────────────┐    │
│  │ Order Creator      │ │ Payment consumer       │ │ Notification       │    │
│  │ consumer           │ │ charge, 10-min window  │ │ consumer           │    │
│  │ reservation.created│ │ payment method checks  │ │ on payment.success │    │
│  │ idempotent INSERT  │ │ circuit breaker around │ │ -> email / push    │    │
│  │ into PostgreSQL    │ │ the provider call      │ │                    │    │
│  │                    │ │ emits payment.success  │ │                    │    │
│  │                    │ │                        │ │                    │    │
│  └─────────┬──────────┘ └───────────┬────────────┘ └────────────────────┘    │
│            │                        │ payment failure / timeout              │
│            ▼                        ▼                                        │
│  ┌────────────────────┐ ┌──────────────────────────┐                         │
│  │ PostgreSQL         │ │ Reservation Release      │                         │
│  │ flash_sale_orders  │ │ Worker / Expiry Handler  │                         │
│  │ durable records    │ │ • payment failure        │                         │
│  │                    │ │ • 10-min TTL expiry      │                         │
│  │                    │ │ • fraud (quota kept)     │                         │
│  │                    │ │ • release once, guarded  │                         │
│  └────────────────────┘ │   by order status        │                         │
│                         │ • Lua: stock + quota     │                         │
│                         └───────────┬──────────────┘                         │
│                                     │                                        │
│                                     └──► Redis: release Lua (stock + quota)  │
│                                                                              │
│  Payment success ──► Post-purchase Fraud Detection                           │
│                         • shared payment methods / addresses                 │
│                         • reseller anomaly patterns                          │
│                         • payment-method reuse checks                        │
│                         • flagged cancellation + stock release               │
│                                     │                                        │
│                                     └──► Reservation Release Worker          │
│                                                                              │
│  Post-sale Reconciliation                                                    │
│  PostgreSQL paid orders (P) ──► warehouse stock comparison                   │
│  Runs once every hold has resolved and Kafka lag is 0. Leftover = 1,000 - P  │
│  ├──► P up to 990: the 10 buffer units + unsold units return to stock        │
│  ├──► P 991 to 1,000: buffer absorbs the overflow, the remainder returns     │
│  └──► P above 1,000: cancel/refund the latest orders, nothing returns        │
│  Returned units go to regular inventory at the regular price, once           │
│                                                                              │
│  Queue status channel ──► User Browser: position / wait updates / SOLD_OUT   │
│                                                                              │
│  Multi-region: CDN is global, but flash-sale inventory is pinned to one      │
│  authoritative region. Only admitted purchase traffic reaches that region.   │
└──────────────────────────────────────────────────────────────────────────────┘
`;
