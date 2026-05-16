export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                         REAL-TIME SERVING                              │
│                                                                        │
│  Buyer (EUR) ──> API Gateway ──> Payment Service                       │
│                                       │                                │
│            ┌───────────────┬──────────┴─────┬─────────────────────┐    │
│            │               │                │                     │    │
│    ┌───────▼──────┐ ┌──────▼───────┐ ┌──────▼──────┐ ┌────────────▼─┐  │
│    │ FX Service   │ │ Ledger       │ │ Payment     │ │ Compliance   │  │
│    │ (quote, lock,│ │ Service      │ │ Processor   │ │ Service      │  │
│    │  convert)    │ │ (multi-ccy   │ │ (charge     │ │ (sanctions   │  │
│    │              │ │  double-     │ │  buyer's    │ │  check,      │  │
│    │              │ │  entry       │ │  card in    │ │  capital     │  │
│    │              │ │  posting)    │ │  local ccy) │ │  controls,   │  │
│    └──────┬───────┘ └──────┬───────┘ └──────┬──────┘ │  country     │  │
│           │                │                │        │  restrictions│  │
│    ┌──────▼───────┐ ┌──────▼───────┐ ┌──────▼──────┐ └───────────┬──┘  │
│    │ Redis        │ │ PostgreSQL   │ │ PSP Gateway │             │     │
│    │ (live FX     │ │ (ledger      │ │ (Stripe,    │             │     │
│    │  rates,      │ │  entries,    │ │  Adyen —    │             │     │
│    │  rate locks, │ │  balances,   │ │  supports   │             │     │
│    │  conversion  │ │  fx_locks,   │ │  multi-ccy  │             │     │
│    │  cache)      │ │  conversions)│ │  natively)  │             │     │
│    └──────────────┘ └──────────────┘ └─────────────┘             │     │
│                                                                  │     │
│                                                           ┌──────▼──┐  │
│                                                           │ Kafka   │  │
│                                                           │ (payment│  │
│                                                           │  events)│  │
│                                                           └────┬────┘  │
│                                                                │       │
│                          ┌────────────────────┬────────────────┴───┐   │
│                          │                    │                    │   │
│                   ┌──────▼──────┐      ┌──────▼──────┐      ┌──────▼─┐ │
│                   │ Notification│      │ FX Risk     │      │ Settle │ │
│                   │ Service     │      │ Engine      │      │ ment   │ │
│                   │ (receipt,   │      │ (monitor net│      │ Service│ │
│                   │  FX details)│      │  exposure   │      │ (daily │ │
│                   └─────────────┘      │  per ccy,   │      │  batch │ │
│                                        │  auto-hedge │      │  pay-  │ │
│                                        │  if > $1M)  │      │  outs) │ │
│                                        └─────────────┘      └────────┘ │
│                                                                        │ 
│  FX RATE INGESTION (background):                                       │
│  ┌────────────────┐    ┌───────────┐    ┌───────────┐                  │
│  │ Reuters API    │───>│           │───>│           │                  │
│  ├────────────────┤    │ Rate      │    │   Redis   │                  │
│  │ ECB API        │───>│ Ingestion │    │ fx_rate:  │                  │
│  ├────────────────┤    │ Service   │───>│ {base}:   │                  │
│  │ Open Exchange  │───>│ (poll 30s,│    │ {quote}   │                  │
│  │ Rates API      │    │  validate,│    │           │                  │
│  └────────────────┘    │  best bid)│    └───────────┘                  │
│                        └───────────┘                                   │
└────────────────────────────────────────────────────────────────────────┘
`;
