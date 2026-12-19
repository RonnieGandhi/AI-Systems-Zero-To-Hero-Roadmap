export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                       CHECKOUT PATH (sync, < 500 ms)                   │
│                                                                        │
│  Buyer (EUR) ──> API Gateway ──> Payment Service                       │
│  (country and currency blocks)          │                              │
│                                         │                              │
│        ┌───────────────┬────────────────┼─────────────────────┐        │
│        │               │                │                     │        │
│ ┌──────▼───────┐ ┌─────▼────────┐ ┌─────▼───────┐ ┌───────────▼────┐   │
│ │ FX Service   │ │ Ledger       │ │ Payment     │ │ Compliance     │   │
│ │ (quote, lock,│ │ Service      │ │ Processor   │ │ Service        │   │
│ │  claim,      │ │ (per-ccy     │ │ (routing    │ │ (sanctions     │   │
│ │  convert)    │ │  double-     │ │  table, one │ │  screening,    │   │
│ │              │ │  entry +     │ │  breaker    │ │  capital       │   │
│ │              │ │  outbox)     │ │  per PSP)   │ │  controls)     │   │
│ └──────┬───────┘ └─────┬────────┘ └─────┬───────┘ └────────────────┘   │
│        │               │                │                              │
│ ┌──────▼───────┐ ┌─────▼────────┐ ┌─────▼───────┐                      │
│ │ Redis        │ │ PostgreSQL   │ │ PSPs        │                      │
│ │ (fx_rate,    │ │ (ledger,     │ │ (global and │                      │
│ │  fx_lock,    │ │  fx_         │ │  regional   │                      │
│ │  15 min TTL) │ │  conversions)│ │  acquirers) │                      │
│ └──────▲───────┘ └─────┬────────┘ └─────────────┘                      │
│        │               │ outbox relay                                  │
│        │         ┌─────▼────────────┐                                  │
│        │         │ Kafka            │                                  │
│        │         │ (payment-events, │                                  │
│        │         │  24 partitions)  │                                  │
│        │         └─────┬────────────┘                                  │
│        │      ┌────────┴──────────┬──────────────────┐                 │
│        │ ┌────▼───────┐   ┌───────▼─────┐   ┌────────▼─────┐           │
│        │ │Notification│   │ FX Risk     │   │ Settlement   │           │
│        │ │(receipt,   │   │ Engine      │   │ Service      │           │
│        │ │ FX detail) │   │ (net open   │   │ (daily net,  │           │
│        │ └────────────┘   │  position,  │   │  payouts     │           │
│        │                  │  hedge if   │   │  T+1 to T+2) │           │
│        │                  │  > $1M)     │   └──────────────┘           │
│        │                  └─────────────┘                              │
│        │                                                               │
│  FX RATE INGESTION (background, every 30 s):                           │
│  ┌──────────────────┐     ┌────────────────┐                           │
│  │ 1. LSEG (Reuters)│────>│ Rate Ingestion │───> Redis fx_rate:{b}:{q} │
│  │ 2. Bloomberg     │────>│ Service        │                           │
│  │ 3. Open Exchange │────>│ (failover by   │───> PostgreSQL            │
│  │    Rates         │     │  priority,     │     fx_rate_history       │
│  │ ECB (daily check)│────>│  validate)     │                           │
│  └──────────────────┘     └────────────────┘                           │
└────────────────────────────────────────────────────────────────────────┘
`;
