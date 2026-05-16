export const architectureAscii = `
┌─────────────────────────────────────────────────────────────────────────┐
│                         SERVING LAYER                                   │
│                                                                         │
│  Client ──> API Gateway (auth + rate limit) ──> Wallet Service          │
│                                                      │                  │
│             ┌────────────────┬────────────────┬──────┴───────────┐      │
│             │                │                │                  │      │
│     ┌───────▼──────┐ ┌───────▼──────┐ ┌───────▼─────┐ ┌──────────▼──┐   │
│     │ Transaction  │ │ Balance      │ │ History     │ │ Top-up /    │   │
│     │ Orchestrator │ │ Service      │ │ Service     │ │ Withdrawal  │   │
│     │ (P2P, pay,   │ │ (real-time   │ │ (paginated  │ │ Service     │   │
│     │  debit/credit│ │  balance     │ │  txn list   │ │ (bank       │   │
│     │  via double- │ │  from cache  │ │  from PG)   │ │  integration│   │
│     │  entry       │ │  or PG)      │ │             │ │  async via  │   │
│     │  ledger)     │ │              │ │             │ │  Kafka)     │   │
│     └──────┬───────┘ └──────┬───────┘ └──────┬──────┘ └──────┬──────┘   │
│            │                │                │               │          │
│     ┌──────▼───────┐ ┌──────▼───────┐ ┌──────▼───────┐       │          │
│     │ PostgreSQL   │ │ Redis        │ │ PostgreSQL   │       │          │
│     │ (wallets,    │ │ (balance     │ │ (ledger      │       │          │
│     │  balances,   │ │  cache,      │ │  entries,    │       │          │
│     │  ledger)     │ │  idempotency │ │  transactions|       │          │
│     │ Sharded by   │ │  keys,       │ │  partitioned |       │          │
│     │ user_id      │ │  daily_spent │ │  by month)   │       │          │
│     └──────────────┘ └──────────────┘ └──────┬───────┘       │          │
│                                              │               │          │
│                                       ┌──────▼──────┐        │          │
│                                       │    Kafka    │<───────┘          │
│                                       │ (txn-events)│                   │
│                                       └──────┬──────┘                   │
│                                              │                          │
│                        ┌─────────────────────┼─────────────────────┐    │
│                        │                     │                     │    │
│                 ┌──────▼──────┐       ┌──────▼──────┐       ┌──────▼──┐ │
│                 │ Notification│       │ Fraud       │       │Analytics│ |
│                 │ Service     │       │ Detection   │       │Pipeline │ |
│                 │ (email, SMS,│       │ Service     │       │(Click-  │ |
│                 │  push for   │       │ (velocity,  │       │ House:  │ | 
│                 │  every txn) │       │  geo-anomaly│       │ txn     │ |
│                 └─────────────┘       │  ML scoring)│       │ volume, │ |
│                                       └──────┬──────┘       │ trends) │ |
│                                              │              └─────────┘ │
│                                       ┌──────▼──────┐                   │
│                                       │ KYC / AML   │                   │
│                                       │ Service     │                   │
│                                       │ (identity   │                   │
│                                       │  verify,    │                   │
│                                       │  sanctions  │                   │
│                                       │  screening) │                   │
│                                       └─────────────┘                   │
│                                                                         │
│  SETTLEMENT (daily batch):                                              │
│  ┌────────────────┐     ┌──────────────────┐     ┌─────────────────┐    │
│  │ Settlement     │ ──> │ Bank Gateway     │ ──> │ Reconciliation  │    │
│  │ Service        │     │ (ACH, SWIFT,     │     │ Service         │    │
│  │ (net positions │     │  SEPA transfers) │     │ (match bank     │    │
│  │  per user)     │     └──────────────────┘     │  confirmations  │    │
│  └────────────────┘                              │  with ledger)   │    │
│                                                  └─────────────────┘    │ 
└─────────────────────────────────────────────────────────────────────────┘
`;
