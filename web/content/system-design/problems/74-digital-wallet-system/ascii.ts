export const architectureAscii = `
┌─────────────────────────────────────────────────────────────────────────┐
│  SERVING LAYER                                                          │
│  Commit p99 < 200 ms, P2P end to end < 500 ms, 99.99% commit path       │
│                                                                         │
│  Client ──> API Gateway (auth + rate limit) ──> Wallet Service          │
│                                                      │                  │
│             ┌────────────────┬────────────────┬──────┴───────────┐      │
│             │                │                │                  │      │
│     ┌───────▼──────┐ ┌───────▼──────┐ ┌───────▼─────┐ ┌──────────▼──┐   │
│     │ Transaction  │ │ Balance      │ │ History     │ │ Top-up /    │   │
│     │ Orchestrator │ │ Service      │ │ Service     │ │ Withdrawal  │   │
│     │ (P2P, pay,   │ │ (real-time   │ │ (paginated  │ │ Service     │   │
│     │ checks, then │ │  balance     │ │  txn list   │ │ (bank       │   │
│     │ double-entry │ │  from cache  │ │  from PG)   │ │  integration│   │
│     │ ledger txn   │ │  or PG)      │ │             │ │  async via  │   │
│     │ or saga)     │ │              │ │             │ │  Kafka)     │   │
│     └───────┬──────┘ └───────┬──────┘ └───────┬─────┘ └──────┬──────┘   │
│             │                │                │              │          │
│     ┌───────▼──────┐ ┌───────▼──────┐ ┌───────▼──────┐       │          │
│     │ PostgreSQL   │ │ Redis        │ │ PostgreSQL   │       │          │
│     │ (wallets,    │ │ (balance     │ │ (ledger      │       │          │
│     │  balances,   │ │  cache,      │ │  entries     │       │          │
│     │  ledger)     │ │  idempotency,│ │  partitioned │       │          │
│     │ 64 shards by │ │  spend caps, │ │  by month,   │       │          │
│     │ user_id      │ │  fraud rules)│ │ transactions)│       │          │
│     └──────────────┘ └──────────────┘ └───────┬──────┘       │          │
│                                               │              │          │
│                                               │ outbox poller│          │
│                                       ┌───────▼───────┐      │          │
│                                       │     Kafka     │<─────┘          │
│                                       │  (txn-events) │                 │
│                                       │ 256 partitions│                 │
│                                       └───────┬───────┘                 │
│                                               │                         │
│         ┌─────────────────┬─────────────────┬─┴───────────────┐         │
│         │                 │                 │                 │         │
│  ┌──────▼──────┐   ┌──────▼──────┐   ┌──────▼──────┐   ┌──────▼──────┐  │
│  │ Notification│   │ Fraud       │   │ Analytics   │   │ KYC / AML   │  │
│  │ Service     │   │ Detection   │   │ Pipeline    │   │ Service     │  │
│  │ (email, SMS,│   │ (velocity,  │   │ (ClickHouse:│   │ (sanctions  │  │
│  │  push for   │   │  geo-anomaly│   │  txn volume,│   │  screening, │  │
│  │  every txn) │   │  ML scoring)│   │  trends)    │   │  vendor KYC │  │
│  │             │   │             │   │             │   │  webhook)   │  │
│  └─────────────┘   └─────────────┘   └─────────────┘   └─────────────┘  │
│                                                                         │
│  SETTLEMENT (daily batch, reads txn-events):                            │
│                                                                         │
│  ┌────────────────┐     ┌──────────────────┐     ┌─────────────────┐    │
│  │ Settlement     │ ──> │ Bank Gateway     │ ──> │ Reconciliation  │    │
│  │ Service        │     │ (ACH, SWIFT,     │     │ Service         │    │
│  │ (net positions │     │  SEPA transfers) │     │ (match bank     │    │
│  │  per user)     │     └──────────────────┘     │  confirmations  │    │
│  └────────────────┘                              │  with ledger)   │    │
│                                                  └─────────────────┘    │
│                                                                         │
└─────────────────────────────────────────────────────────────────────────┘
`;
