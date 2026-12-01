import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Registered users", calculation: "Given", value: "50M" },
  { metric: "DAU", calculation: "Given", value: "5M" },
  { metric: "Trading pairs", calculation: "Given", value: "500" },
  { metric: "Orders / sec (peak)", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "100K" },
  { metric: "Trades / sec (peak)", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "50K" },
  { metric: "WebSocket connections", calculation: "Given", value: "2M concurrent" },
  { metric: "Wallet transactions / day", calculation: "1M ÷ 86400", value: "1M" },
  { metric: "Hot wallet balance", calculation: "Given", value: "5% of total assets" },
];

const orderLifecycle = `1. User submits order: POST /api/orders {pair:BTC_USDT, side:buy, price:50000, qty:0.5}
2. Order Service:
   a. Validate: user authenticated, pair exists, qty > min
   b. Reserve funds: Lua script in Redis → USDT_available -= 25000
   c. If Redis reserve fails → reject immediately
   d. Persist order (status=open) to PostgreSQL
   e. Route to matching engine for this pair

3. Matching Engine (single-threaded, in-memory per pair):
   a. Insert order into order book (TreeMap of price levels)
   b. Match against opposite side: buy $50K vs best ask $49,950 → MATCH at $49,950
   c. Generate trade event. Write to WAL before returning.
   d. Publish trade event to Kafka

4. Post-Trade Settlement (async from Kafka):
   a. Update balances, deduct fees (maker 0.1%, taker 0.15%)
   b. All inside PostgreSQL transaction

5. WebSocket broadcast: order book update, trade feed, user events`;

const matchingEngine = `Data structure: Two TreeMaps (Red-Black Trees) per pair
  Bids: sorted by price DESC (highest first), then time ASC
  Asks: sorted by price ASC (lowest first), then time ASC

Price-Time Priority: same price → earlier order fills first (FIFO)

Single-threaded: ONE thread per trading pair
  No locks needed → predictable µs latency
  100 pairs yields 100 independent threads

WAL: Every match written to append-only file BEFORE publish
  On crash → replay WAL → rebuild order book state

Performance: 100K+ matches/sec per pair (in-memory, single-threaded)`;

const depositWithdraw = `DEPOSIT:
  1. Generate HD wallet address (unique per user per chain)
  2. Blockchain Watcher detects incoming transaction
  3. Wait for N confirmations (BTC:3, ETH:12, SOL:32)
  4. Credit user: UPDATE balances SET available = available + amount
  5. Edge case: chain reorg → reverse credit if tx disappears

WITHDRAWAL:
  1. User submits withdrawal (2FA required)
  2. Deduct from available balance (PG transaction)
  3. Hot wallet service signs transaction (HSM multi-sig 2-of-3)
  4. Broadcast to blockchain
  5. Monitor for confirmation
  6. If hot wallet balance < withdrawal amount: queue and trigger cold-to-hot replenishment`;

const exchangeHackPrevention = `1. Hot wallet = 5% of assets → limits blast radius
2. Multi-sig: hot=2-of-3, cold=3-of-5 → no single key compromise
3. HSM (Hardware Security Module) → keys never in software memory
4. Withdrawal anomaly detection → auto-freeze + human review
5. IP whitelisting for withdrawal addresses (user-configurable)
6. 24h withdrawal lock after password change
7. Circuit breaker: unusual trading volume → halt market
8. Proof of Reserves: Merkle tree of all balances → public audit`;

const inMemoryVsDb = `Option 1: Database-backed (naive)
  Order book in PostgreSQL: SELECT top bid, ask WHERE bid >= ask
  ✓ Durable (ACID)
  ✗ Throughput: 10K TPS max (DB lock contention)
  ✗ Latency: 5-20ms per match

Option 2: In-memory matching engine (Binance, Kraken)
  Bids: max-heap by price DESC. Asks: min-heap by price ASC.
  ✓ Microsecond latency, 1M+ orders/sec
  → State lost on crash
  Mitigation: WAL to Kafka + periodic snapshots to S3

Option 3: Hybrid (production-grade)
  In-memory for active order book
  PostgreSQL for trade records, order history
  Kafka as durable event log (source of truth for recovery)`;

const raceConditions = `1. Double-Spend: User has 1 BTC, submits two sell orders simultaneously
   Solution: Redis Lua atomic check-and-decrement (single-threaded, no race)
   PostgreSQL: authoritative backup with SELECT FOR UPDATE

2. Order Cancel During Matching:
   Solution: Single-threaded engine → cancel queued behind match
   If order partially filled before cancel: fill matched, cancel remainder

3. Withdrawal After Balance Used in Trade:
   Solution: Withdrawal deducts from available, trade from reserved (different balance pool)
   PostgreSQL transaction ensures atomicity`;

const pgSchema = `CREATE TABLE balances (
    user_id   UUID, currency  TEXT,
    available DECIMAL(28,18) NOT NULL DEFAULT 0 CHECK (available >= 0),
    reserved  DECIMAL(28,18) NOT NULL DEFAULT 0 CHECK (reserved >= 0),
    PRIMARY KEY (user_id, currency)
);

CREATE TABLE orders (
    order_id    UUID PRIMARY KEY, user_id UUID NOT NULL,
    pair        TEXT NOT NULL, side TEXT NOT NULL,
    order_type  TEXT NOT NULL, price DECIMAL(28,18),
    quantity    DECIMAL(28,18) NOT NULL,
    filled_qty  DECIMAL(28,18) DEFAULT 0,
    status      TEXT DEFAULT 'open',
    created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE trades (
    trade_id    UUID PRIMARY KEY, pair TEXT NOT NULL,
    buyer_id    UUID NOT NULL, seller_id UUID NOT NULL,
    price       DECIMAL(28,18) NOT NULL,
    quantity    DECIMAL(28,18) NOT NULL,
    executed_at TIMESTAMPTZ DEFAULT NOW()
);`;

const exchangeApi = `POST /api/orders              → Place order {pair, side, type, quantity, price}
DELETE /api/orders/{id}       → Cancel order
GET /api/orders?status=open   → Open orders
GET /api/orderbook/{pair}     → Order book snapshot
GET /api/trades/{pair}        → Recent trades
GET /api/wallet/balances      → Portfolio balances
POST /api/wallet/withdraw     → Initiate withdrawal (2FA required)

# WebSocket streams
WS /ws/orderbook/{pair}       → Real-time order book
WS /ws/trades/{pair}          → Real-time trades
WS /ws/user                   → User order updates, balance changes`;



const kafkaEventDesign = `Topic: trade-events
  Partitions: 128 (partition by trading_pair to preserve per-pair ordering)
  Retention: compacted by trade_id (compliance; replay rebuilds order book state)
  Producers: Matching Engine immediately after WAL append (before ACK to client)
  Payload: {trade_id, pair, price, qty, buyer_id, seller_id, maker_order_id, taker_order_id}
  Consumers: Settlement Service, WebSocket broadcaster, audit log, market data feed

Topic: order-events
  Partitions: 64 (partition by order_id)
  Events: placed, partially_filled, cancelled, expired
  Consumers: Order Service state sync, user notification WebSocket

Topic: wallet-events
  Events: deposit_confirmed, withdrawal_submitted, withdrawal_broadcast, balance_adjusted
  Consumers: Blockchain Watcher, AML monitoring, Proof-of-Reserves aggregator

Match path: in-memory match → WAL fsync → publish trade-events → return fill to client
  Settlement (balance update, fees) consumes trade-events asynchronously`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "94-cryptocurrency-exchange",
  quickCard: {
    kind: "hld",
    archetype: "Two systems welded together: a single-threaded in-memory matching engine per pair and a hot/cold custodial wallet, with Kafka keeping settlement off the ack path.",
    decisions: [
      { choice: "One single-threaded in-memory order book per trading pair", why: "No locks means predictable microsecond latency, and a cancel queues behind the match it races with." },
      { choice: "Reserve funds in Redis with a Lua script before matching", why: "Atomic check-and-decrement rejects a bad order before it touches the book. PostgreSQL `SELECT FOR UPDATE` is the backup." },
      { choice: "WAL fsync before the Kafka publish and the client ack", why: "A crash replays the WAL to rebuild the book, so an acknowledged trade is never lost." },
      { choice: "Settlement consumes `trade-events` asynchronously", why: "Balance updates and fees never block the order ack, and partitioning by pair keeps per-book ordering." },
      { choice: "Hot wallet at 5% of assets, cold behind 3-of-5 multi-sig", why: "A breach can only drain the hot tier, and HSMs keep keys out of software memory." },
    ],
    numbers: [
      { label: "peak orders per second", value: "100K" },
      { label: "peak trades per second", value: "50K" },
      { label: "WebSocket connections", value: "2M concurrent" },
      { label: "order matching latency target", value: "< 1ms" },
    ],
    failures: [
      { what: "A user double-spends with two simultaneous sell orders", fix: "Redis Lua atomic check-and-decrement moves funds from available to reserved, with PostgreSQL `SELECT FOR UPDATE` as the authoritative backup." },
      { what: "The matching engine crashes mid-trade", fix: "Recover from the last WAL snapshot and replay, verify the book, and halt trading until recovery is confirmed." },
      { what: "An exploit drains the hot wallet", fix: "Freeze all withdrawals, sweep remaining hot funds to cold, then replenish from cold via multi-sig after the investigation." },
    ],
    followUps: [
      "A chain reorg erases a deposit you already credited. How do you reverse it safely?",
      "A volatility spike floods 2M WebSocket connections with updates. How do you protect the broadcast tier?",
      "How would a circuit breaker halt a market during a flash crash?",
    ],
  },
  category: "fintech-payments",
  difficulty: "hard",
  companies: ["Coinbase", "Binance", "Robinhood", "Kraken"],
  relatedConcepts: ["07-cap-theorem-and-consistency-models", "08-replication-failover-and-leader-election", "11-distributed-transactions-2pc-vs-saga", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "94-cryptocurrency-exchange",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "In-memory matching engine per pair. Hot wallet 5% of assets. WAL for durability.",
      "arch50": "100K orders/sec peak, 50K trades/sec, 2M WebSocket connections. 500 trading pairs.",
      "arch75": "Cold wallet multi-sig, blockchain confirmation tracking, withdrawal whitelist."
    },
    "preamble": {
      "prompt": "Design a cryptocurrency exchange handling 100K orders/sec peak across 500 trading pairs, with in-memory matching, hot/cold wallet architecture, and 2M concurrent WebSocket price feeds.",
      "clarifyingQuestions": [
        { "question": "Custodial (exchange holds keys) or non-custodial (user holds keys)?", "why": "Custodial requires hot/cold wallet security; non-custodial is DEX model." },
        { "question": "Matching engine: price-time priority like a stock exchange?", "why": "100K orders/sec needs in-memory order book per pair with WAL." },
        { "question": "How many blockchain confirmations before crediting deposit?", "why": "BTC: 3 confirmations (~30 min); ETH: 12 blocks (~3 min). Affects user experience." },
        { "question": "Withdrawal limits and multi-sig for large amounts?", "why": "Hot wallet holds 5% of assets; large withdrawals need cold wallet multi-sig." }
      ],
      "inScope": [
        "Variant of stock exchange + wallet",
        "Hot/cold wallet",
        "Blockchain confirmation",
        "Order matching",
        "Capacity estimation with shown math"
      ],
      "outOfScope": [
        "Fraud ML model training: rules engine is sufficient unless specifically asked",
        "Merchant onboarding / KYC workflows",
        "Building a PSP or bank from scratch"
      ],
      "assumptions": [
        "Strong consistency required on money and inventory paths; clarify idempotency early",
        "External PSP or bank APIs exist; design integration boundaries only",
        "99.99% availability target for the commit/authorize path"
      ]
    },
    "probes": [
      { "question": "How does the in-memory matching engine achieve sub-ms latency at 100K orders/sec?", "answer": "Invariant: trades execute at best price with price-time priority. In-memory order book per trading pair (500 pairs). Buy/sell limit orders in sorted data structure (red-black tree). Match: highest bid ≥ lowest ask produces trade at maker's price. WAL persists every state change before ACK. 100K orders/sec, 50K trades/sec. WebSocket pushes trade and price updates to 2M connections.", "level": "senior" },
      { "question": "How do hot/cold/warm wallet tiers limit blast radius on a breach?", "answer": "Invariant: 95% of assets safe in cold storage; 5% available for withdrawals. Hot wallet: online, automated withdrawals < $10K. Warm wallet: semi-online, $10K-$100K with 2-of-3 multi-sig. Cold wallet: air-gapped HSM, > $100K requires 3-of-5 multi-sig + 24h delay. Rebalance hot wallet when balance drops below 2% threshold.", "level": "senior" },
      { "question": "When do you credit a deposit: on-chain or after N blockchain confirmations?", "answer": "Invariant: deposits credited only after sufficient confirmations. Monitor blockchain nodes for incoming transactions to deposit addresses. BTC: 3 confirmations (~30 min). ETH: 12 blocks (~3 min). Credit user balance after threshold. Show 'pending' status with confirmation count. 1M wallet transactions/day. Alert on blockchain node sync lag.", "level": "senior" },
      { "question": "How do you prevent double-fills and lost orders during a matching-engine crash?", "answer": "Invariant: no order lost, no double-fill. Single-threaded matching per pair (avoid lock contention). Price-time priority: best price first, then earliest timestamp. Market orders sweep the book. WAL: log every order/trade before responding. Snapshot order book to disk every 1s for recovery. At 100K orders/sec across 500 pairs = ~200 orders/sec per pair.", "level": "staff" },
      { "question": "What is the first thing that breaks as traffic grows 10x?", "answer": "WebSocket fan-out: 2M connections receiving price updates on every trade (50K/sec x 500 pairs). Mitigation: throttle updates to 100ms batches, subscribe only to watched pairs, and deploy edge WebSocket servers. Alert on WebSocket message queue depth > 1000 per connection.", "level": "senior" },
      { "question": "How do you roll out a schema or API change without downtime?", "answer": "Matching engine: dual-write to old and new order book format during migration. API: version endpoints (v1/v2 parallel). Wallet: add new address format support before deprecating old. Feature flag new matching logic; compare trade results in shadow mode before cutover. Rollback: flip flag within 5 minutes.", "level": "staff" }
    ],
    "evolution": [
      { "phase": "Phase 1: Basic exchange", "description": "Single trading pair, PostgreSQL order book, manual wallet management.", "components": ["PostgreSQL order book", "Basic matching", "Manual deposits/withdrawals"], "trigger": "Volume exceeds 1K orders/sec or multiple trading pairs needed" },
      { "phase": "Phase 2: High-frequency matching", "description": "In-memory matching per pair, WAL, WebSocket feeds. Hot/cold wallet tiers.", "components": ["In-memory order books (500 pairs)", "WAL + snapshots", "WebSocket price feeds", "Hot/cold wallet"], "trigger": "100K orders/sec or security audit requires cold storage" },
      { "phase": "Phase 3: Institutional scale", "description": "2M WebSocket connections, multi-sig withdrawals, blockchain monitoring, compliance reporting.", "components": ["Edge WebSocket servers", "Multi-sig cold wallet", "Blockchain node cluster", "Compliance audit trail"], "trigger": "Regulatory requirements or hot wallet breach risk" }
    ],
    "operational": {
      "slos": [
        { "metric": "Order matching latency p99", "target": "< 1ms", "rationale": "100K orders/sec; in-memory matching must be sub-millisecond" },
        { "metric": "WebSocket update latency", "target": "< 50ms", "rationale": "2M connections expect near-real-time price feeds" },
        { "metric": "Deposit confirmation time", "target": "BTC < 30 min, ETH < 3 min", "rationale": "Blockchain confirmation thresholds" },
        { "metric": "Hot wallet availability", "target": "> 2% of total assets always in hot wallet", "rationale": "Withdrawals must not stall waiting for cold→hot transfer" }
      ],
      "incidents": [
        { "scenario": "Hot wallet drained by exploit", "detection": "Hot wallet balance drops below 2%; unusual withdrawal pattern", "mitigation": "Freeze all withdrawals immediately; transfer remaining hot funds to cold; investigate; replenish from cold via multi-sig" },
        { "scenario": "Matching engine crash mid-trade", "detection": "Order book unresponsive; WAL write failures", "mitigation": "Recover from last WAL snapshot + replay; verify order book integrity; halt trading until recovery confirmed" },
        { "scenario": "Blockchain node out of sync", "detection": "Deposit confirmations delayed; block height lag > 10", "mitigation": "Switch to backup blockchain node; pause deposits until synced; manual confirmation for urgent deposits" }
      ],
      "costDrivers": ["Hot wallet insurance / security audits", "Blockchain node infrastructure", "WebSocket server fleet (2M connections)", "Cold wallet HSM hardware"],
      "multiRegion": "Matching engine single-region (latency-critical). WebSocket edge servers per region for 2M connections. Cold wallet in geographically secure location. Blockchain nodes in multiple regions for redundancy."
    }
  },
  title: "Design a Cryptocurrency Exchange",
  order: 94,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether you are designing the matching engine, custody layer, or both. Clarify regulatory scope (KYC/AML, fiat on-ramps) and confirm idempotency plus audit trail requirements before you sketch boxes because money correctness is non-negotiable.</p>
          <ul>
            <li><strong>Order placement</strong>: limit, market, stop-loss orders for crypto pairs</li>
            <li><strong>Order matching engine</strong>: price-time priority</li>
            <li><strong>Wallet management</strong>: deposit, withdraw crypto (on-chain) and fiat</li>
            <li><strong>Hot wallet</strong> (online, for fast withdrawals) and <strong>cold wallet</strong> (offline, for security)</li>
            <li><strong>Real-time order book</strong> and trade feed (WebSocket)</li>
            <li><strong>Portfolio</strong>: view balances, P&L, transaction history</li>
            <li><strong>KYC/AML</strong>: identity verification, transaction monitoring</li>
            <li><strong>Multi-factor authentication</strong> (2FA, hardware keys)</li>
            <li><strong>Trading fees</strong> with tiered pricing (maker/taker)</li>
            <li><strong>Staking and lending</strong> features</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will test whether you understand the latency split: sub-millisecond matching vs async settlement. Lead with &quot;balances must never be wrong&quot; and hot/cold wallet blast-radius before discussing throughput.</p>
          <ul>
            <li><strong>Low Latency</strong>: Order matching &lt; 1ms; API response &lt; 50ms</li>
            <li><strong>High Availability</strong>: 99.99% (downtime during volatility = massive losses)</li>
            <li><strong>Security</strong>: Cold wallet for 95% of assets; HSM for key management</li>
            <li><strong>Consistency</strong>: Account balances must NEVER be wrong</li>
            <li><strong>Auditability</strong>: Every transaction traceable for regulatory compliance</li>
            <li><strong>Throughput</strong>: 100K orders/sec peak (during market events)</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>Size the matching engine per trading pair because single-threaded in-memory books avoid lock contention at 100K orders/sec peak. Wallet and WebSocket fan-out numbers justify why settlement stays async.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: draw matching engine and wallet layer as separate boxes: the hot wallet holds approximately 5% of assets, while cold storage limits breach blast radius.</p>
          </div>

          <p>
            In the interview, draw the matching engine and wallet layer as separate boxes with Kafka between them.
            A crypto exchange is two systems welded together: a sub-millisecond matching engine where price-time
            priority and WAL durability are non-negotiable, and a custodial wallet layer where hot and cold tiers
            limit blast radius on breach. Kafka bridges the match event to async settlement so balance updates
            never block the order ACK path.
          </p>
          <p>
            At 100K orders/sec peak across 500 pairs, each pair runs single-threaded in memory without lock
            contention, yielding predictable microsecond latency. WebSocket feeds fan out trade and order-book updates
            to 2M concurrent connections; edge throttling prevents a volatility spike from melting the broadcast tier.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            Money paths split into a synchronous commit phase (reserve funds, match, WAL append) and an async
            settlement phase (balance deduction, fees, notifications). The sections below trace that lifecycle
            through the matching engine, wallet tiers, race-condition guards, and the Kafka topics that make
            recovery after a crash replayable.
          </p>
          <section>
            <h3>Order Lifecycle</h3>
            <p>
              The Order Service validates and reserves funds in Redis before the matching engine ever sees the
              order, meaning a failed reserve returns immediately without polluting the book. Settlement consumers
              apply PostgreSQL ledger updates idempotently from trade events.
            </p>
            <CodeBlock language="text" code={orderLifecycle} />
          </section>

          <section>
            <h3>Matching Engine Deep Dive</h3>
            <p>
              Price-time priority means the best bid meets the best ask at the maker&apos;s price, and FIFO queueing within a
              price level prevents queue-jumping. Single-threaded execution per pair eliminates lock contention
              and makes cancel-during-match semantics deterministic.
            </p>
            <CodeBlock language="text" code={matchingEngine} />
          </section>

          <section>
            <h3>Deposit & Withdrawal Flow</h3>
            <p>
              Deposits wait for chain confirmations before crediting, so a reorg deeper than the threshold reverses
              pending credits. Withdrawals drain the hot wallet first, while large amounts queue for cold-wallet
              multi-sig with human review on anomaly signals.
            </p>
            <CodeBlock language="text" code={depositWithdraw} />
          </section>

          <section>
            <h3>Race Conditions</h3>
            <p>
              Double-spend, cancel-during-match, and withdraw-while-trading are the three classic failure modes.
              Redis Lua and PostgreSQL <code>SELECT FOR UPDATE</code> split available vs reserved balances
              so concurrent orders cannot oversell the same coins.
            </p>
            <CodeBlock language="text" code={raceConditions} />
          </section>

          <section>
            <h3>Blockchain Reorg Handling</h3>
            <p>The system waits for N confirmations before crediting deposits (such as 3 confirmations or approximately 30 minutes on Bitcoin, and 12 confirmations or approximately 3 minutes on Ethereum). The Blockchain Watcher compares block hashes continuously. If a reorg is detected deeper than N blocks, the system reverses pending credits. The exchange never permits users to trade against unconfirmed deposits.</p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              Trade events partition by trading pair to preserve per-book ordering, allowing settlement, WebSocket broadcast,
              and audit consumers to replay from the same durable log. WAL fsync precedes Kafka publish so a
              crash never loses a matched trade that was ACKed to the client.
            </p>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>

        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <p>REST APIs handle order placement and account balances, while WebSocket streams power real-time order-book and trade execution feeds. Every order submission must provide an idempotency key on <code>POST /orders</code> because duplicate submissions during market volatility spikes are a classic failure mode.</p>
          <section>
            <CodeBlock language="http" code={exchangeApi} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>PostgreSQL (Ledger: Source of Truth)</h3>
            <p>ACID transactions protect all financial ledger operations. DECIMAL(28,18) handles cryptocurrency precision (supporting 18 decimal places for Ethereum), while SELECT FOR UPDATE locks user records to prevent double-spending.</p>
            <CodeBlock language="sql" code={pgSchema} />
          </section>
          <section>
            <h3>Redis (Hot Balances and Order Book Cache)</h3>
            <CodeBlock language="text" code={`HSET balance:{user_id} BTC_available "1.234" BTC_reserved "0.5"

# Atomic reservation via Lua script:
local avail = tonumber(redis.call('HGET', KEYS[1], ARGV[1]))
if avail >= tonumber(ARGV[2]) then
    redis.call('HINCRBYFLOAT', KEYS[1], ARGV[1], -tonumber(ARGV[2]))
    redis.call('HINCRBYFLOAT', KEYS[1], ARGV[3], tonumber(ARGV[2]))
    return 1
end
return 0

# Order book snapshot cache
SET orderbook:BTC_USDT '{bids:[...],asks:[...]}' EX 1`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <section>
            <h3>Exchange Hack Prevention</h3>
            <CodeBlock language="text" code={exchangeHackPrevention} />
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Proof of Reserves</h3>
            <p>A cryptographic Merkle tree aggregates account balances, where each leaf represents a hash of the user identifier and account balance. The root hash is published periodically, allowing users to verify that their balance is included in the tree without revealing other users&apos; balances to the public. An independent auditor then confirms that total on-chain assets held in cold and hot wallets equal or exceed the Merkle root total.</p>
          </section>
          <section>
            <h3>Market Manipulation Detection</h3>
            <p>Wash trading occurs when the same entity buys and sells against themselves, which the system detects through IP, device fingerprint, and execution timing correlation. Spoofing occurs when large orders are placed and canceled quickly, detected via order lifetime analysis. A circuit breaker automatically halts market trading for a 5-minute cooldown whenever the price moves more than 10% within a 5-minute window.</p>
          </section>
          <section>
            <h3>Comparison with a Traditional Stock Exchange</h3>
            <p>
              Compared to a traditional <Link prefetch={false} href="/system-design/problems/77-stock-exchange-matching-engine" className="content-internal-link">Stock Exchange</Link>, a cryptocurrency exchange operates under fundamentally different settlement and custody models. Stock exchanges operate in heavily regulated environments with T+1 or T+2 settlement and central clearing houses (such as the DTCC) holding underlying assets, eliminating direct brokerage custody risk. In contrast, cryptocurrency exchanges manage direct self-custody or user keys, execute instant internal settlement, and support 24/7/365 multi-currency operations alongside on-chain deposits and withdrawals. Because the exchange holds private keys, hack prevention requires a strict hot and cold wallet architecture.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>In-memory matching engine per pair + WAL (8 min)</li>
                  <li>Hot wallet ~5% of assets, and cold storage for the rest (9 min)</li>
                  <li>Kafka bridges match to async settlement (8 min)</li>
                </ul>
              </li>
              <li>Split the hot wallet (online trading) from the cold wallet (majority of funds offline) to establish security architecture first.</li>
              <li>Explain the order matching engine as single-threaded per trading pair with an in-memory order book.</li>
              <li>Cover the deposit and withdrawal pipeline with blockchain confirmation thresholds and ledger reconciliation.</li>
              <li>Discuss KYC and AML as gating steps before account activation, not inline on every trade.</li>
              <li>Mention idempotent order placement and balance locking during open orders.</li>
              <li>Common pitfall: keeping all funds in a hot wallet, where a single breach drains everything, making cold storage mandatory.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <p>Exchanges balance matching latency against settlement safety, contrasting fast in-memory books with a durable database-backed audit trail.</p>
          <section>
            <h3>Matching Engine: In-Memory vs Database-Backed</h3>
            <CodeBlock language="text" code={inMemoryVsDb} />
          </section>

          <section>
            <h3>Order Types Implementation</h3>
            <p><strong>Market Order:</strong> Match immediately against best available asks.</p>
            <p style={{ marginTop: "1rem" }}><strong>Limit Order:</strong> If matching ask exists, execute; otherwise add to book.</p>
            <p style={{ marginTop: "1rem" }}><strong>Stop-Loss:</strong> Stored in separate stop order book; when triggered, converted to market order.</p>
          </section>

          <section>
            <h3>Regulatory Compliance: KYC/AML Architecture</h3>
            <p>KYC levels determine trading limits. AML: rules-based (structuring, pass-through, velocity) + ML layer (transaction graph analysis, pattern detection, network clustering). Suspicious Activity Report (SAR) filed with FinCEN. Travel Rule (FATF): share sender/receiver KYC for transfers &gt; $3,000.</p>
          </section>
        </div>
      ),
    },
  ],
};
