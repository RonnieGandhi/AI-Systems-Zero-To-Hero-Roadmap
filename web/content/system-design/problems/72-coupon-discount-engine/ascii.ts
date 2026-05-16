export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────┐
│                        SERVING PATH                                  │
│                                                                      │
│  Client (Checkout) ──> API Gateway ──> Coupon Service (stateless)    │
│                                            │                         │
│           ┌───────────────┬────────────────┼────────────────┐        │
│           │               │                │                │        │
│   ┌───────▼──────┐ ┌──────▼───────┐ ┌──────▼──────┐ ┌───────▼────┐   │
│   │ Rule Engine  │ │ Redis        │ │ PostgreSQL  │ │ User       │   │
│   │ (in-process, │ │ (usage       │ │ (coupon     │ │ Segment    │   │
│   │  evaluate    │ │  counters,   │ │  definitions│ │ Service    │   │
│   │  conditions  │ │  per-user    │ │  redemption │ │ (check     │   │
│   │  against     │ │  limits,     │ │  history)   │ │  membership│   │
│   │  cart JSON)  │ │  coupon      │ │             │ │  first-time│   │
│   │              │ │  cache)      │ │             │ │  buyer)    │   │
│   └──────────────┘ └──────────────┘ └──────┬──────┘ └────────────┘   │
│                                            │                         │
│                                     ┌──────▼──────┐                  │
│                                     │    Kafka    │                  │
│                                     │ (coupon-    │                  │
│                                     │  events)    │                  │
│                                     └──────┬──────┘                  │
│                                            │                         │
│                          ┌─────────────────┼──────────────────┐      │
│                          │                 │                  │      │
│                   ┌──────▼──────┐   ┌──────▼──────┐   ┌───────▼───┐  │
│                   │ Analytics   │   │ Fraud       │   │ Auto-Apply│  │
│                   │ Pipeline    │   │ Detection   │   │ Service   │  │
│                   │ (ClickHouse:│   │ (multi-acct │   │ (evaluate │  │
│                   │  redemption │   │  same IP,   │   │  all auto-│  │
│                   │  rates,     │   │  velocity,  │   │  promos   │  │
│                   │  revenue    │   │  coupon     │   │  against  │  │
│                   │  impact,    │   │  aggregator │   │  cart at  │  │
│                   │  A/B test)  │   │  detection) │   │  page load│  │
│                   └─────────────┘   └─────────────┘   └───────────┘  │
└──────────────────────────────────────────────────────────────────────┘

ADMIN PATH:
  Admin Dashboard ──> Coupon Admin Service ──> PostgreSQL (CRUD coupons)
                                           ──> Bulk Code Generator (async, Kafka)
                                           ──> Campaign Analytics (ClickHouse)
`;
