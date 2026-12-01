export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                         REAL-TIME POSTING                              │
│                                                                        │
│  Client ──> API Gateway ──> Ledger Service (stateless)                 │
│                                  │                                     │
│         ┌────────────────────────┼────────────────────────┐            │
│         │                        │                        │            │
│  ┌──────▼───────┐        ┌───────▼───────┐        ┌───────▼──────┐     │
│  │ Transaction  │        │ Balance       │        │ Statement    │     │
│  │ Posting      │        │ Service       │        │ Service      │     │
│  │ Engine       │        │               │        │              │     │
│  │ - validate   │        │ - real-time   │        │ - date range │     │
│  │   entries    │        │   balance     │        │   query      │     │
│  │   sum = 0    │        │   from Redis  │        │ - PDF/CSV    │     │
│  │ - check      │        │   cache or    │        │   generation │     │
│  │   idempotency│        │   account_    │        │ - async via  │     │
│  │ - execute in │        │   balances    │        │   S3         │     │
│  │   ACID txn   │        │   (PG)        │        │              │     │
│  └──────┬───────┘        └───────┬───────┘        └───────┬──────┘     │
│         │                        │                        │            │
│  ┌──────▼────────────────────────┴────────────────────────▼──────┐     │
│  │                    PostgreSQL (Primary)                       │     │
│  │ ledger_entries (partitioned monthly)                          │     │
│  │ account_balances (running balance, hot-account buckets)       │     │
│  │ hot-account sweep: 16 buckets into main row every 5 s         │     │
│  │ processed_requests (idempotency key UNIQUE)                   │     │
│  │ accounts (checking, savings, loan, revenue, expense)          │     │
│  └──────┬────────────────────────┬──────────────────────────┬────┘     │
│         │                        │ transactional outbox     │          │
│  ┌──────▼───────┐                │                  ┌───────▼───────┐  │
│  │ PostgreSQL   │                │                  │    Redis      │  │
│  │ (Sync        │                │                  │ - balance     │  │
│  │  Replica     │                │                  │   cache       │  │
│  │  for reads   │                │                  │ - hot-account │  │
│  │  + standby)  │                │                  │   bucket map  │  │
│  └──────────────┘                │                  │   (cache)     │  │
│                                  │                  │ - rate limits │  │
│                                  │                  └───────────────┘  │
│                                  │                                     │
│  ┌─────────────────┐     ┌───────▼───────┐     ┌────────────────────┐  │
│  │ Notification    │     │     Kafka     │     │ ClickHouse         │  │
│  │ Service         │     │ ledger-events │     │ (analytics: daily  │  │
│  │ (txn receipts,  │<────│ 128 partitions│────>│  volumes, account  │  │
│  │  low balance    │     │ key=account_id│     │  trends, anomaly   │  │
│  │  alerts)        │     │               │     │  detection)        │  │
│  └─────────────────┘     └───────┬───────┘     └────────────────────┘  │
│                                  │ reconciliation consumer group       │
│  BATCH PROCESSING (nightly):     │                                     │
│  ┌─────────────────────┐  ┌──────▼───────────────┐  ┌───────────────┐  │
│  │ Interest Accrual    │  │ Reconciliation       │  │ Archival      │  │
│  │ Engine              │  │ Service              │  │ Service       │  │
│  │ (compute daily      │  │ (recompute all       │  │ (move old     │  │
│  │  interest for       │  │  balances from       │  │  partitions   │  │
│  │  savings accounts,  │  │  entries, compare    │  │  to S3        │  │
│  │  post interest      │  │  with running        │  │  Glacier)     │  │
│  │  entries to ledger) │  │  balance, alert      │  │               │  │
│  │                     │  │  on diff)            │  │               │  │
│  └─────────────────────┘  └──────────────────────┘  └───────────────┘  │
└────────────────────────────────────────────────────────────────────────┘
`;
