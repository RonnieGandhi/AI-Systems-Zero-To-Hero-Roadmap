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
│  │   sum = 0    │        │   from cache  │        │ - PDF/CSV    │     │
│  │ - check      │        │   or PG       │        │   generation │     │
│  │   idempotency│        │               │        │ - async via  │     │
│  │ - execute in │        │               │        │   S3         │     │
│  │   ACID txn   │        │               │        │              │     │
│  └──────┬───────┘        └───────┬───────┘        └───────┬──────┘     │
│         │                        │                        │            │
│  ┌──────▼────────────────────────┴────────────────────────▼──────┐     │
│  │                    PostgreSQL (Primary)                       │     │
│  │ ledger_entries (partitioned monthly)                          │     │
│  │ account_balances (running balance)                            │     │
│  │ transactions (idempotency key UNIQUE)                         │     │
│  │ accounts (checking, savings, loan, revenue, expense)          │     │
│  └──────┬────────────────────────┬───────────────────────────────┘     │
│         │                        │                                     │
│  ┌──────▼───────┐           ┌────▼──────────┐                          │
│  │ PostgreSQL   │           │    Redis      │                          │
│  │ (Sync        │           │ - balance     │                          │
│  │  Replica     │           │   cache       │                          │
│  │  for reads   │           │ - idempotency │                          │
│  │  ┼ standby)  │           │   keys        │                          │
│  └──────────────┘           │ - rate limits │                          │ 
│                             └───────────────┘                          │
│                                                                        │
│  ┌──────▼───────┐     ┌────────────────┐     ┌───────────────────┐     │
│  │    Kafka     │     │ Notification   │     │ ClickHouse        │     │
│  │ (ledger-     │────>│ Service        │     │ (analytics:       │     │
│  │  events)     │     │ (txn receipts, │     │  daily volumes,   │     │
│  │              │────>│  low balance   │     │  account trends,  │     │
│  │              │     │  alerts)       │     │  anomaly detect)  │     │
│  └──────────────┘     └────────────────┘     └───────────────────┘     │
│                                                                        │
│  BATCH PROCESSING (nightly):                                           │
│  ┌──────────────────┐     ┌────────────────────┐     ┌──────────────┐  │
│  │ Reconciliation   │     │ Interest           │     │ Archival     │  │
│  │ Service          │     │ Accrual Engine     │     │ Service      │  │
│  │ (recompute all   │     │ (compute daily     │     │ (move old    │  │
│  │  balances from   │     │  interest for      │     │  partitions  │  │
│  │  entries;        │     │  savings accounts; │     │  to S3       │  │
│  │  compare with    │     │  post interest     │     │  Glacier)    │  │
│  │  running balance;│     │  entries to ledger)│     │              │  │
│  │  alert on diff)  │     │                    │     │              │  │
│  └──────────────────┘     └────────────────────┘     └──────────────┘  │
└────────────────────────────────────────────────────────────────────────┘
`;
