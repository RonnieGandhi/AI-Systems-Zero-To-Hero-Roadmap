export const architectureAscii = `
┌──────────────┐     ┌──────────────┐
│  Merchant    │     │  End Customer│
│  Dashboard   │     │  (Checkout)  │
└──────┬───────┘     └──────┬───────┘
       │ HTTPS              │
┌──────▼────────────────────▼──────────────────────────┐
│                   API Gateway                         │
│         (Auth, rate limit, idempotency key check)     │
└──────┬───────────────────────────────────────────────┘
       │
┌──────▼───────────────────────────────────────────────┐
│              Subscription Billing Platform              │
│  ┌────────────┐  ┌─────────────┐  ┌───────────────┐  │
│  │ Plan &     │  │ Subscription│  │ Invoice &     │  │
│  │ Price      │  │ Lifecycle   │  │ Proration     │  │
│  │ Catalog    │  │ Manager     │  │ Engine        │  │
│  └─────┬──────┘  └──────┬──────┘  └───────┬───────┘  │
│        │                │                  │          │
│  ┌─────▼──────┐  ┌──────▼──────┐  ┌───────▼───────┐  │
│  │ Dunning &  │  │ Billing     │  │ Webhook       │  │
│  │ Retry      │  │ Scheduler   │  │ Delivery      │  │
│  │ Manager    │  │ (Cron)      │  │ Service       │  │
│  └─────┬──────┘  └──────┬──────┘  └───────┬───────┘  │
└────────┼────────────────┼──────────────────┼──────────┘
         │                │                  │
┌────────▼────────┐ ┌─────▼──────┐    ┌──────▼───────┐
│  PostgreSQL     │ │   Kafka    │    │  #24 Payment │
│  (Plans, Subs,  │ │ subscription│    │  Gateway     │
│   Invoices,     │ │ -events,    │    │  (one-time   │
│   Event Log)    │ │ invoice-    │    │   charge API)│
└─────────────────┘ │ events      │    └──────────────┘
                    └─────────────┘
`;

export const subscriptionStateMachineAscii = `
                    ┌───────────┐
                    │  TRIALING │  ← Free trial period (optional)
                    └─────┬─────┘
                          │ trial ends / first payment
                    ┌─────▼─────┐
               ┌────│  ACTIVE   │  ← Recurring billing in good standing
               │    └─────┬─────┘
               │          │ payment fails
               │    ┌─────▼─────┐
               │    │ PAST_DUE  │  ← Dunning: retry schedule active
               │    └─────┬─────┘
               │          │ max retries exceeded
               │    ┌─────▼─────┐
               │    │ UNPAID /  │
               │    │ CANCELED  │
               │    └───────────┘
               │
               │    (user or merchant cancels)
               └────► CANCELED (at period end or immediately)
`;

export const dunningFlowAscii = `
Invoice payment failed (card declined)
        │
        ▼
┌───────────────────┐
│ Retry Day 0       │  Immediate retry (soft decline only)
└─────────┬─────────┘
          │ still failed
          ▼
┌───────────────────┐
│ Retry Day 3       │  Email: "Update payment method"
└─────────┬─────────┘
          │ still failed
          ▼
┌───────────────────┐
│ Retry Day 7       │  Email + in-app banner
└─────────┬─────────┘
          │ still failed
          ▼
┌───────────────────┐
│ Retry Day 14      │  Final attempt → cancel subscription
└───────────────────┘
`;
