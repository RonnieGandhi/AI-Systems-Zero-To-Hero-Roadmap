export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                    TRADING LAYER                                       │
│                                                                        │
│  Client (Web/Mobile/API)                                               │
│     │                                                                  │
│     ├── REST API (order placement, portfolio, history)                 │
│     └── WebSocket (order book, trades, ticker, user events)            │
│                                                                        │
│  ┌────────────────────────────────────────────────────────────┐        │
│  │  API Gateway                                               │        │
│  │  - Rate limiting, JWT auth, IP whitelisting (for API keys) │        │
│  │  - Request validation, HMAC signature verification         │        │
│  └──────────────────────┬─────────────────────────────────────┘        │
│                         │                                              │
│  ┌──────────────────────▼─────────────────────────────────────┐        │
│  │  Order Service                                             │        │
│  │  - Pre-trade balance check (Redis: available balance)      │        │
│  │  - Reserve funds (Redis DECR atomically)                   │        │
│  │  - Route to correct matching engine shard (by trading pair)│        │
│  └──────────────────────┬─────────────────────────────────────┘        │
│                         │                                              │
│  ┌──────────────────────▼─────────────────────────────────────┐        │
│  │  Matching Engine (one per trading pair, single-threaded)   │        │
│  │  - Price-time priority order book (FIFO matching)          │        │
│  │  - In-memory sorted data structures (TreeMap bids/asks)    │        │
│  │  - WAL for durability (persist before ACK)                 │        │
│  │  - Produces: trades, order updates, book updates           │        │
│  └──────────────────────┬─────────────────────────────────────┘        │
│                         │                                              │
│  ┌──────────────────────▼─────────────────────────────────────┐        │
│  │  Post-Trade Processing                                     │        │
│  │  - Settlement: update balances (PostgreSQL + Redis)        │        │
│  │  - Fee calculation (maker/taker, tier-based)               │        │
│  │  - Trade event → Kafka → WebSocket broadcast               │        │
│  │  - Audit log (immutable, append-only)                      │        │
│  └────────────────────────────────────────────────────────────┘        │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│                    WALLET LAYER (Critical Security)                    │
│                                                                        │
│  ┌────────────────────────────────────────────────────────────┐        │
│  │  Hot Wallet Service (5% of assets, online)                 │        │
│  │  - Auto-process small withdrawals                          │        │
│  │  - HSM (Hardware Security Module) for signing transactions │        │
│  │  - Multi-sig: 2-of-3 signatures required                   │        │
│  │  - Per-user and global withdrawal limits                   │        │
│  │  - Anomaly detection triggers manual review                │        │
│  └────────────────────────────────────────────────────────────┘        │
│                                                                        │
│  ┌────────────────────────────────────────────────────────────┐        │
│  │  Cold Wallet (95% of assets, air-gapped)                   │        │
│  │  - Offline signing ceremony (multi-sig, 3-of-5)            │        │
│  │  - Geo-distributed key shards (3 continents)               │        │
│  │  - Scheduled replenishment: cold → hot (daily)             │        │
│  │  - Manual approval required for large movements            │        │
│  └────────────────────────────────────────────────────────────┘        │
│                                                                        │
│  ┌────────────────────────────────────────────────────────────┐        │
│  │  Blockchain Watchers (one per supported chain)             │        │
│  │  - Monitor deposit addresses for incoming transactions     │        │
│  │  - Wait for N confirmations before crediting:              │        │
│  │    Bitcoin: 3 confirmations (~30 min)                      │        │
│  │    Ethereum: 12 confirmations (~3 min)                     │        │
│  │  - Detect chain reorgs → reverse unconfirmed credits       │        │
│  │  - Gas optimization for batch withdrawals (ETH)            │        │
│  └────────────────────────────────────────────────────────────┘        │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│                    SECURITY & COMPLIANCE LAYER                         │
│                                                                        │
│  KYC Service ──── Fraud Detection ──── AML Monitoring                  │
│  (identity         (withdrawal         (transaction                    │
│   verification)     anomalies)          pattern analysis)              │
│                                                                        │
│  Circuit Breaker: halt trading during suspected hack                   │
│  Proof of Reserves: periodic auditing (Merkle tree of balances)        │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
`;
