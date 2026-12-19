export const architectureAscii = `
SERVING PATH (validate ~5K/s at peak, p99 under 50 ms. apply ~580/s at peak)

  Client (cart, checkout) ──> API Gateway ──> Coupon Service (stateless)
                                                   │
        ┌────────────────────┬─────────────────────┼─────────────────────┐
        │                    │                     │                     │
┌───────▼────────┐  ┌────────▼────────┐  ┌─────────▼────────┐  ┌─────────▼────────┐
│ In-process     │  │ Redis           │  │ PostgreSQL       │  │ User segment     │
│ rule engine    │  │ coupon:{code}   │  │ coupons          │  │ service          │
│ + 5 s local    │  │  definitions    │  │ coupon_codes     │  │ (segment, first- │
│ cache of hot   │  │  (TTL 3600)     │  │ redemptions      │  │  time buyer)     │
│ definitions    │  │ coupon_usage    │  │ (source of truth)│  └──────────────────┘
│                │  │ user_coupon     │  │                  │
│ evaluates the  │  │ holds per order │  │                  │
│ cart JSON      │  │ (Lua reserve)   │  │                  │
└────────────────┘  └─────────────────┘  └─────────┬────────┘
                                                   │ after commit
                                          ┌────────▼────────┐
                                          │ Kafka           │
                                          │ coupon-events   │
                                          └────────┬────────┘
                                 ┌─────────────────┴─────────────────┐
                          ┌──────▼──────┐                     ┌──────▼──────┐
                          │ Analytics   │                     │ Fraud       │
                          │ (ClickHouse)│                     │ detection   │
                          └─────────────┘                     └─────────────┘

APPLY PATH (checkout confirmation):
  Coupon Service ──> Redis Lua reserve (global count + per-user count + hold per order)
                 ──> PostgreSQL txn (conditional current_uses update + redemption row)
                 ──> payment ──> redeemed, or released (DECR, row reversed)

ADMIN PATH:
  Admin Dashboard ──> Coupon Admin Service ──> PostgreSQL (create or edit coupons)
                                           ──> invalidate Redis coupon:{code}
                                           ──> job queue ──> Bulk code worker
                                                              (10K-row batches into coupon_codes)
`;
