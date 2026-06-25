import { AsciiDiagram } from "@/components/ascii-diagram";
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
  100 pairs ? 100 independent threads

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
  6. If hot wallet balance < withdrawal amount: queue + trigger cold?hot replenishment`;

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

Option 2: In-memory matching engine ? (Binance, Kraken)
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
   If order partially filled before cancel ? fill matched, cancel remainder

3. Withdrawal After Balance Used in Trade:
   Solution: Withdrawal deducts from available, trade from reserved ? different pool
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



const kafkaEventDesign = `Topic: cryptocurrency_exchange-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "cryptocurrency_exchange-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: cryptocurrency_exchange-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Cryptocurrency Exchange: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "94-cryptocurrency-exchange",
  category: "fintech-payments",
  difficulty: "hard",
  companies: ["Coinbase","Binance","Robinhood","Kraken"],
  relatedConcepts: ["07-cap-theorem-and-consistency-models","08-replication-failover-and-leader-election","11-distributed-transactions-2pc-vs-saga","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "94-cryptocurrency-exchange",
  "targetLevel": "staff",
  "preamble": {
    "prompt": "Design Cryptocurrency Exchange.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Variant of stock exchange + wallet, Hot/cold wallet, Blockchain confirmation?",
        "why": "Forces scope negotiation — senior candidates trim before drawing boxes."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
      }
    ],
    "inScope": [
      "Variant of stock exchange + wallet",
      "Hot/cold wallet",
      "Blockchain confirmation",
      "Order matching",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Fraud ML model training (#75) — rules engine is enough unless asked",
      "Merchant onboarding / KYC workflows",
      "Building a PSP or bank from scratch"
    ],
    "assumptions": [
      "Strong consistency required on money/inventory paths — clarify idempotency early",
      "External PSP or bank APIs exist; design integration boundaries only",
      "99.99% availability target for the commit/authorize path"
    ]
  },
  "probes": [
    {
      "question": "How would you design Variant of stock exchange + wallet?",
      "answer": "Variant of stock exchange + wallet: LSM = append-friendly writes + periodic compaction (leveled vs tiered trade write amp vs read amp). B-tree = in-place updates, better point reads, harder write scale. WAL before memtable flush for durability. Tunable consistency: quorum W/R for strong reads; R=1 for eventual. Vector clocks only if multi-writer conflict resolution is in scope.",
      "level": "senior"
    },
    {
      "question": "How would you design hot/cold wallet?",
      "answer": "hot/cold wallet: LSM = append-friendly writes + periodic compaction (leveled vs tiered trade write amp vs read amp). B-tree = in-place updates, better point reads, harder write scale. WAL before memtable flush for durability. Tunable consistency: quorum W/R for strong reads; R=1 for eventual. Vector clocks only if multi-writer conflict resolution is in scope.",
      "level": "senior"
    },
    {
      "question": "How would you design blockchain confirmation?",
      "answer": "blockchain confirmation: hot/warm/cold wallet tiers. In-memory matching per pair + WAL. Withdrawal whitelist + multi-sig for large moves.",
      "level": "senior"
    },
    {
      "question": "How would you design order matching?",
      "answer": "order matching: When designing order matching in cryptocurrency exchange, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare order matching to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    },
    {
      "question": "How do you roll out a schema or API change without downtime?",
      "answer": "Expand → dual-write/dual-read → backfill → contract. For cryptocurrency exchange: version APIs (v1/v2 parallel), feature-flag new paths, maintain backward compatibility for in-flight clients. Database: add nullable column first, backfill async, then enforce NOT NULL in phase 2. Rollback plan: flip flag off within 5 minutes.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core cryptocurrency exchange flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
  }
} as any,
  title: "Design a Cryptocurrency Exchange",
  order: 94,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Order matching &lt; 1ms; API response &lt; 50ms</li>
          <li><strong>High Availability</strong>: 99.99% (downtime during volatility = massive losses)</li>
          <li><strong>Security</strong>: Cold wallet for 95% of assets; HSM for key management</li>
          <li><strong>Consistency</strong>: Account balances must NEVER be wrong</li>
          <li><strong>Auditability</strong>: Every transaction traceable for regulatory compliance</li>
          <li><strong>Throughput</strong>: 100K orders/sec peak (during market events)</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <CapacityTable rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Order Lifecycle</h3>
            <CodeBlock language="text" code={orderLifecycle} />
          </section>

          <section>
            <h3>Matching Engine Deep Dive</h3>
            <CodeBlock language="text" code={matchingEngine} />
          </section>

          <section>
            <h3>Deposit & Withdrawal Flow</h3>
            <CodeBlock language="text" code={depositWithdraw} />
          </section>

          <section>
            <h3>Race Conditions</h3>
            <CodeBlock language="text" code={raceConditions} />
          </section>

          <section>
            <h3>Blockchain Reorg Handling</h3>
            <p>Wait for N confirmations before crediting (BTC:3 ˜ 30min). Blockchain Watcher compares block hashes continuously. If reorg detected deeper than N blocks ? reverse pending credits. NEVER let users trade unconfirmed deposits.</p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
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
            <p>ACID for financial data. DECIMAL(28,18) handles crypto precision (18 decimals for ETH). SELECT FOR UPDATE prevents double-spend.</p>
            <CodeBlock language="sql" code={pgSchema} />
          </section>
          <section>
            <h3>Redis (Hot Balances + Order Book Cache)</h3>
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
            <p>Merkle tree: each leaf = hash(user_id, balance). Root published monthly. Users can verify their inclusion without revealing other users' balances. Third-party auditor verifies total on-chain assets = tree total.</p>
          </section>
          <section>
            <h3>Market Manipulation Detection</h3>
            <p>Wash trading: same entity buying from themselves ? detect via IP/device/timing correlation. Spoofing: large order placed and cancelled quickly ? detect via order lifetime analysis. Circuit breaker: price moves &gt; 10% in 5min ? halt trading for 5min cooldown.</p>
          </section>
          <section>
            <h3>vs Stock Exchange (#76)</h3>
            <p>Stock exchange: regulated, T+2 settlement, central clearing house. Crypto exchange: self-custody, instant settlement, on-chain withdrawal. Stock: assets held by DTCC ? no custody risk. Crypto: exchange holds private keys ? hack risk ? hot/cold wallet architecture. Crypto: multi-currency, 24/7/365 operation.</p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Split hot wallet (online trading) from cold wallet (majority of funds offline) — security architecture first.</li>
              <li>Explain order matching engine as single-threaded per trading pair with in-memory order book.</li>
              <li>Cover deposit/withdrawal pipeline with blockchain confirmation thresholds and reconciliation.</li>
              <li>Discuss KYC/AML as gating before account activation, not inline on every trade.</li>
              <li>Mention idempotent order placement and balance locking during open orders.</li>
              <li>Common pitfall: keeping all funds in a hot wallet — one breach drains everything; cold storage is mandatory.</li>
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
