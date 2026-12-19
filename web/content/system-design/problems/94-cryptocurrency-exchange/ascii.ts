export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                    TRADING LAYER                                       │
│                                                                        │
│  Client (Web/Mobile/API)                                               │
│     │                                                                  │
│     ├── REST (orders, portfolio, history)                              │
│     └── WebSocket (public book + trades, private fills)                │
│                                                                        │
│  ┌────────────────────────────────────────────────────────────┐        │
│  │  API Gateway                                               │        │
│  │  - Rate limiting, JWT auth, HMAC signatures for API keys   │        │
│  │  - Validation, Idempotency-Key required on POST /orders    │        │
│  └──────────────────────┬─────────────────────────────────────┘        │
│                         │                                              │
│  ┌──────────────────────▼─────────────────────────────────────┐        │
│  │  Order Service                                             │        │
│  │  - Validate pair, tick size, price band                    │        │
│  │  - Reserve funds: one PostgreSQL txn on the user's shard   │        │
│  │    (16 shards by user_id, UNIQUE user_id + client_order_id)│        │
│  └──────────────────────┬─────────────────────────────────────┘        │
│                         │                                              │
│  ┌──────────────────────▼─────────────────────────────────────┐        │
│  │  Sequencer + Journal (per pair)                            │        │
│  │  - Stamp pair_seq, group-commit append, fencing epoch      │        │
│  │  - Replicate to hot standby, then ACK "accepted"           │        │
│  └──────────────────────┬─────────────────────────────────────┘        │
│                         │                                              │
│  ┌──────────────────────▼─────────────────────────────────────┐        │
│  │  Matching Engine (one thread per pair, 500 pairs)          │        │
│  │  - Price levels with FIFO queues, price-time priority      │        │
│  │  - Deterministic state machine, snapshot every ~1 s        │        │
│  │  - p99 < 1 ms, hot standby applies the same journal        │        │
│  └──────────────────────┬─────────────────────────────────────┘        │
│                         │ trades, order updates, book deltas           │
│  ┌──────────────────────▼─────────────────────────────────────┐        │
│  │  Kafka: trade-events (128 partitions, key = pair)          │        │
│  │         order-events (64 partitions, key = order_id)       │        │
│  └───────┬───────────────────┬───────────────────┬────────────┘        │
│          │                   │                   │                     │
│  ┌───────▼────────┐  ┌───────▼─────────┐  ┌──────▼──────────────┐      │
│  │ Settlement     │  │ Market Data     │  │ Audit + Surveillance│      │
│  │ - 2 half-trades│  │ Publisher       │  │ - immutable archive │      │
│  │   per trade    │  │ - 250 ms deltas │  │ - wash trade and    │      │
│  │ - UNIQUE keys  │  │   per pair      │  │   spoofing checks   │      │
│  │ - fees, release│  └───────┬─────────┘  └─────────────────────┘      │
│  │   unused hold  │          │                                         │
│  └───────┬────────┘  ┌───────▼─────────────────────────────────┐       │
│          │           │ Edge WebSocket Gateways                 │       │
│  ┌───────▼────────┐  │ - 200 nodes x 10K connections = 2M      │       │
│  │ PostgreSQL     │  │ - 16M msgs/sec of public data (~26 Gbps)│       │
│  │ 16 shards      │  │ - private fills pushed immediately      │       │
│  │ balances,      │  └─────────────────────────────────────────┘       │
│  │ ledger, orders │                                                    │
│  └────────────────┘                                                    │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│                    WALLET LAYER (Critical Security)                    │
│                                                                        │
│  ┌────────────────────────────────────────────────────────────┐        │
│  │  Hot Wallet Service (5% of assets, online)                 │        │
│  │  - Auto-sign withdrawals under the auto-approve limit      │        │
│  │  - HSM signing, 2-of-3 quorum                              │        │
│  │  - Per-user and global limits, anomaly review queue        │        │
│  │  - Refill request when balance falls below 2% of assets    │        │
│  └────────────────────────────────────────────────────────────┘        │
│                                                                        │
│  ┌────────────────────────────────────────────────────────────┐        │
│  │  Cold Wallet (95% of assets, air-gapped)                   │        │
│  │  - Offline signing ceremony, 3-of-5 quorum                 │        │
│  │  - Geo-distributed key holders, human approval             │        │
│  │  - Refill to hot takes hours                               │        │
│  └────────────────────────────────────────────────────────────┘        │
│                                                                        │
│  ┌────────────────────────────────────────────────────────────┐        │
│  │  Blockchain Watchers (one per supported chain)             │        │
│  │  - Scan blocks for payments to deposit addresses           │        │
│  │  - Credit at the threshold: BTC 3 conf (~30 min),          │        │
│  │    ETH 12 blocks (~2.4 min)                                │        │
│  │  - Compare block hashes, reverse credits on a deep reorg   │        │
│  │  - Batch sweeps and withdrawals to save fees               │        │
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
│  Circuit breaker: more than 10% move in 5 min halts a pair for 5 min   │
│  Kill switch: stops all withdrawals and signing                        │
│  Proof of Reserves: periodic Merkle tree of balances                   │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
`;
