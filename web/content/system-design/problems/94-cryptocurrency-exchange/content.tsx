import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList } from "@/content/components";

const capacityRows = [
  { metric: "Registered users / daily active users", calculation: "Given", value: "50M / 5M" },
  { metric: "Trading pairs", calculation: "Given", value: "500" },
  { metric: "Average orders / sec", calculation: "Assumed 40 orders per daily active user (bots and market makers dominate): 5M x 40 = 200M orders/day, then 200M ÷ 86,400", value: "~2.3K" },
  { metric: "Peak orders / sec", calculation: "Given (a volatility burst, about 43x the average of 2.3K)", value: "100K" },
  { metric: "Orders / sec on an average pair", calculation: "100K ÷ 500 pairs", value: "200" },
  { metric: "Orders / sec on the busiest pair", calculation: "Assumed 20% of peak traffic lands on BTC_USDT, since volume is heavily skewed", value: "20K" },
  { metric: "Peak trades / sec", calculation: "Given (half of peak orders fill, the rest rest on the book or cancel)", value: "50K" },
  { metric: "Balance rows written at peak settlement", calculation: "50K trades x 4 rows (buyer and seller, base and quote currency)", value: "200K / sec" },
  { metric: "Settlement and reserve writes per balance shard", calculation: "(200K settlement rows + 100K reserves) ÷ 16 user shards", value: "~19K / sec" },
  { metric: "Storage / day", calculation: "200M orders x ~200 B + 100M trades x ~150 B (assumed daily trade count) + 100M trades x 4 ledger rows x ~100 B (assumed row size, fees and deposits excluded) = 40 GB + 15 GB + 40 GB", value: "95 GB" },
  { metric: "Storage / year", calculation: "95 GB x 365", value: "~35 TB" },
  { metric: "WebSocket connections", calculation: "Given", value: "2M concurrent" },
  { metric: "Public market data messages / sec", calculation: "2M connections x 2 subscribed pairs x 4 messages/sec (updates conflated to 250 ms)", value: "16M" },
  { metric: "Market data bandwidth", calculation: "16M msgs/sec x ~200 B = 3.2 GB/s, spread over 200 gateways (10K connections each)", value: "~26 Gbps total, ~128 Mbps per gateway" },
  { metric: "On-chain wallet transactions / day", calculation: "Given 1M deposits and withdrawals, then 1M ÷ 86,400", value: "1M (~12 / sec)" },
  { metric: "Hot wallet share of assets", calculation: "Given target, with a refill floor of 2%", value: "5%" },
];

const pgSchema = `CREATE TABLE balances (
    user_id     UUID NOT NULL,
    currency    TEXT NOT NULL,
    available   DECIMAL(36,18) NOT NULL DEFAULT 0 CHECK (available >= 0),
    reserved    DECIMAL(36,18) NOT NULL DEFAULT 0 CHECK (reserved >= 0),
    PRIMARY KEY (user_id, currency)
);  -- 16 shards by user_id. A derived cache of ledger_entries, rebuilt in the daily reconciliation.

CREATE TABLE ledger_entries (
    entry_id    BIGSERIAL PRIMARY KEY,
    user_id     UUID NOT NULL,
    currency    TEXT NOT NULL,
    delta       DECIMAL(36,18) NOT NULL,           -- signed change, immutable once inserted
    ref_type    TEXT NOT NULL,                     -- 'trade', 'fee', 'deposit', 'withdrawal', 'release'
    ref_id      TEXT NOT NULL,                     -- trade_id plus side, or chain tx hash
    created_at  TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (ref_type, ref_id, user_id, currency)   -- makes every posting idempotent
);

CREATE TABLE orders (
    order_id         UUID PRIMARY KEY,
    user_id          UUID NOT NULL,
    client_order_id  TEXT NOT NULL,
    pair             TEXT NOT NULL,
    side             TEXT NOT NULL,
    order_type       TEXT NOT NULL,
    price            DECIMAL(36,18),
    quantity         DECIMAL(36,18) NOT NULL,
    filled_qty       DECIMAL(36,18) NOT NULL DEFAULT 0,
    status           TEXT NOT NULL DEFAULT 'open',
    created_at       TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (user_id, client_order_id)
);

CREATE TABLE trades (
    trade_id         UUID PRIMARY KEY,
    pair             TEXT NOT NULL,
    pair_seq         BIGINT NOT NULL,              -- the engine's sequence number, gap-free per pair
    maker_order_id   UUID NOT NULL,
    taker_order_id   UUID NOT NULL,
    price            DECIMAL(36,18) NOT NULL,
    quantity         DECIMAL(36,18) NOT NULL,
    executed_at      TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (pair, pair_seq)
);`;

const exchangeApi = `POST /api/v1/orders HTTP/1.1
Idempotency-Key: 7c1f2e9a-order-0001
Content-Type: application/json

{ "pair": "BTC_USDT", "side": "buy", "type": "limit", "time_in_force": "GTC",
  "price": "50000.00", "quantity": "0.5" }

HTTP/1.1 202 Accepted
{ "order_id": "ord-123", "status": "open", "sequence": 88213412 }

DELETE /api/v1/orders/{order_id}                  cancel (journaled, may race a fill)
GET    /api/v1/orders?status=open&limit=100       open orders
GET    /api/v1/orderbook/{pair}?depth=50          snapshot with a sequence number
GET    /api/v1/trades/{pair}?limit=100            recent trades
GET    /api/v1/wallet/balances                    available and reserved per currency
POST   /api/v1/wallet/withdrawals                 requires 2FA, a whitelisted address and Idempotency-Key

# WebSocket streams
WS /ws/v1/market/{pair}    public order book deltas (conflated to 250 ms) and trades, each with a sequence number
WS /ws/v1/user             private order updates and balance changes, pushed immediately`;

export const content: ProblemContent = {
  slug: "94-cryptocurrency-exchange",
  quickCard: {
    kind: "hld",
    archetype: "Two systems welded together: a single-threaded matching engine per pair and a hot and cold wallet layer, with Kafka keeping settlement off the ack path.",
    decisions: [
      { choice: "One single-threaded in-memory order book per trading pair", why: "No locks, so matching is predictable, and a cancel racing a fill is decided by journal sequence." },
      { choice: "Reserve funds in PostgreSQL on the user's shard before matching", why: "A reservation that survives a crash means a matched trade can always settle. Redis could lose about a second." },
      { choice: "Journal every order, replicate it to a hot standby, then acknowledge", why: "Recovery is a 1 second snapshot plus a short replay, and no acknowledged order is lost." },
      { choice: "Settle asynchronously from `trade-events`, keyed by trade and side", why: "Balance updates never block the ack, and a redelivered event changes nothing the second time." },
      { choice: "Hot wallet at 5% of assets, cold wallet behind 3-of-5 signing", why: "A breach drains only the hot slice, and HSMs keep keys out of memory." },
    ],
    numbers: [
      { label: "peak orders per second", value: "100K" },
      { label: "peak trades per second", value: "50K" },
      { label: "WebSocket connections", value: "2M concurrent" },
      { label: "engine matching latency p99", value: "< 1 ms" },
    ],
    failures: [
      { what: "A user double-spends with two simultaneous sell orders", fix: "Both run a conditional UPDATE on one balance row, so the second matches zero rows and is rejected." },
      { what: "The matching engine primary crashes", fix: "Promote the hot standby under a new fencing epoch and republish from the last published sequence." },
      { what: "An exploit drains the hot wallet", fix: "Pull the kill switch, sweep what is left to cold, and refill only after the investigation." },
    ],
    followUps: [
      "A chain reorg erases a deposit you already credited and the user withdrew it. What do you do?",
      "A volatility spike floods 2M WebSocket connections with updates. How do you protect the broadcast tier?",
      "How would a circuit breaker halt a market during a flash crash, and how does it reopen?",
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
      "arch25": "Draw two boxes with Kafka between them. A single-threaded in-memory book per pair that matches by price-time priority with a journal for durability, and a wallet layer with a hot wallet at 5% of assets and cold storage for the rest.",
      "arch50": "Add the numbers: 100K orders per second and 50K trades per second at peak, balances reserved in PostgreSQL before the order reaches the book, asynchronous settlement from Kafka, confirmation thresholds for deposits, and 2M WebSocket connections fed by conflated market data.",
      "arch75": "Go to staff depth with the hot standby and fencing epoch, idempotent half-trade settlement across 16 balance shards, reorg handling after a credit, withdrawal risk tiers and the 3-of-5 refill ceremony, and what breaks first at 10x."
    },
    "preamble": {
      "prompt": "Design a custodial cryptocurrency exchange with 50M registered users and 5M daily actives. It lists 500 trading pairs, takes up to 100K orders per second at peak, streams market data to 2M concurrent WebSocket connections, and moves funds on and off chain through hot and cold wallets.",
      "clarifyingQuestions": [
        { "question": "Is the exchange custodial, where it holds the keys, or a decentralized exchange where users keep them?", "why": "Custodial means trades are ledger entries inside the exchange and the hard problems are the matching engine and wallet security. A decentralized exchange moves settlement on chain and changes the whole design, so the answer sets the scope." },
        { "question": "Which order types and which priority rule apply, and what happens during a flash crash?", "why": "Price-time priority with limit, market and stop orders fixes the data structure, and a price-band circuit breaker (for example more than 10% in 5 minutes halts the pair) decides how the engine behaves when the market goes wrong." },
        { "question": "Which chains are supported and how many confirmations before a deposit is credited?", "why": "Confirmation depth sets the delay users see (Bitcoin at 3 confirmations is about 30 minutes, Ethereum at 12 blocks is about 2.4 minutes) and the size of the reorg risk that the exchange itself carries." },
        { "question": "How much may leave automatically, and how large is the hot wallet?", "why": "A hot wallet at 5% of assets with an auto-approve limit per withdrawal bounds the loss from a breach, while anything larger needs review and a cold refill that takes hours." },
        { "question": "Do traded coins have to be usable instantly, and is some delay between a fill and spendable balance acceptable?", "why": "Instant spendability would force settlement onto the match path. Accepting tens of milliseconds of lag lets settlement run asynchronously from Kafka and keeps matching under 1 ms." }
      ],
      "inScope": [
        "Limit, market and stop orders with price-time priority matching",
        "Balance reservation, asynchronous settlement and fee charging",
        "Crash recovery and failover for the matching engine",
        "Deposits with confirmation thresholds and reorg handling",
        "Withdrawals through hot and cold wallets with HSM signing",
        "Order book and trade streaming to 2M WebSocket connections",
        "Proof of Reserves and the circuit breaker"
      ],
      "outOfScope": [
        "Fiat on-ramps and card payments",
        "Margin, futures and lending products",
        "Full KYC document verification (treated as a gate before account activation)",
        "ML model training for fraud and wash trading detection"
      ],
      "assumptions": [
        "100K orders per second at peak, about 43x the 2.3K average, with 50K trades per second",
        "The busiest pair takes 20% of peak traffic, so 20K orders per second, while an average pair sees 200",
        "16 PostgreSQL shards by user_id hold balances, orders and the ledger, about 19K row writes per second per shard at peak",
        "A deposit is credited after 3 Bitcoin confirmations or 12 Ethereum blocks, and the hot wallet holds 5% of assets with a 2% refill floor",
        "Engine matching p99 under 1 ms, order accept API p99 under 50 ms, availability 99.99% on the trading path"
      ]
    },
    "probes": [
      {
        "question": "How does one matching engine stay under 1 ms at 20K orders per second on the busiest pair, and what do you give up for it?",
        "answer": "Each pair is one thread that owns its book, so there are no locks and nothing to contend on. The book is a sorted map from price level to a FIFO queue, plus a hash map from order_id to its queue node. Matching at the best level is O(1) per fill, a new price level costs O(log P), and a cancel is O(1) through the hash map. Price-time priority means best price first, then earliest arrival, and the trade executes at the resting maker's price, so a buy at 50,000 against an ask of 49,950 trades at 49,950. The 500 books share a few dozen cores and the busiest pairs get a pinned core each. The cost is that one pair cannot be spread over several threads, so its ceiling is one core, and a heap is the wrong structure because it cannot cancel from the middle or preserve FIFO within a level.",
        "level": "senior"
      },
      {
        "question": "Two sell orders for the same 1 BTC arrive together. How do you stop the user from spending it twice, and why not do the check in Redis?",
        "answer": "The Order Service reserves funds before the order reaches the book, using one PostgreSQL transaction on the user's shard. It runs UPDATE balances SET available = available - 1, reserved = reserved + 1 WHERE available >= 1 and inserts the order row, so row locking serializes the two requests and the second updates zero rows and is rejected. CHECK (available >= 0) is the backstop. At 100K orders per second over 16 shards this is about 6K reserve transactions per second per shard, which a primary sustains and which fits the 50 ms API budget. I would not use a Redis Lua script as the authority. Redis with AOF everysec can lose about a second of reservations on a crash, and a matched order whose reservation vanished would fail to settle against the CHECK constraint, leaving the exchange to cover the gap. Redis stays as a read cache for balances and a cheap pre-check.",
        "level": "senior"
      },
      {
        "question": "The primary matching engine for BTC_USDT dies mid-flight. How do you avoid losing or double-filling an order?",
        "answer": "Every order and cancel gets a sequence number from the pair's sequencer, is appended to a journal with group commit, and is replicated to a hot standby before the client sees accepted. The engine is deterministic, so the standby applying the same journal holds the identical book. The primary also snapshots the book about once a second, so a cold restart is the snapshot plus a short replay. On failure a lease expires and the standby is promoted under a higher fencing epoch, which the journal enforces so a zombie primary cannot append. Trade events carry pair_seq. After promotion the new primary republishes from the last sequence Kafka confirmed, and consumers skip anything at or below the sequence they already applied, so there are no double fills downstream. The cost is the replication round trip, about a few hundred microseconds inside one availability zone pair, added to every accepted order.",
        "level": "senior"
      },
      {
        "question": "When do you credit a deposit, and what happens if a chain reorganization removes it afterwards?",
        "answer": "The Blockchain Watcher shows a deposit as pending with its confirmation count and credits at the threshold, which is 3 for Bitcoin (about 30 minutes) and 12 blocks for Ethereum (about 2.4 minutes), and the credit is one PostgreSQL transaction guarded by a UNIQUE key on (chain, tx_hash, output_index), so a rescan cannot credit twice. A reorg that removes a deposit before the threshold just resets it to pending. The dangerous case is a reorg deeper than the threshold after the credit. Then the credit is reversed, and if the user already withdrew the funds the balance goes negative and the account is frozen with the loss logged against a reserve fund. To make that rare, credited deposits above a size limit stay non-withdrawable until a deeper confirmation count, and the watcher compares block hashes continuously and alerts when its node falls more than 10 blocks behind.",
        "level": "senior"
      },
      {
        "question": "Walk through a withdrawal and explain how the hot and cold tiers limit the damage of a breach.",
        "answer": "The request needs 2FA and a whitelisted address, and one PostgreSQL transaction moves the amount from available into a pending withdrawal. Risk checks run next. A withdrawal under the auto-approve limit (for example 10K dollars) that the hot wallet can cover is signed immediately, with HSMs producing 2-of-3 signatures, then broadcast and tracked to confirmation. Anything larger waits for a human. The hot wallet holds 5% of assets, so with 1B dollars of customer assets a full breach loses at most 50M, and a monitor refills it from cold when it falls under 2%. Cold storage is air-gapped and needs a 3-of-5 signing ceremony that takes hours, which is the price of safety. On Bitcoin that is native multi-sig, while Ethereum-style chains typically use MPC threshold signing or a contract wallet. A kill switch stops all signing in one action.",
        "level": "senior"
      },
      {
        "question": "Settlement runs asynchronously from Kafka. How do you keep balances exact when buyer and seller live on different shards?",
        "answer": "Each trade is split into two half-settlements, buyer side and seller side, each routed to the user's own shard and applied in one local transaction. The ledger rows are keyed by (ref_type, ref_id, user_id, currency) under a UNIQUE constraint, so a Kafka redelivery or a consumer restart changes nothing, and no distributed transaction is needed, which is the saga idea of letting each side finish independently. Consumers read trade-events partitioned by pair, so each pair settles in sequence order, and they batch up to about 500 trades or 20 ms and net the deltas per user, which also turns the fee account, otherwise one hot row, into one update per batch. Peak is 50K trades per second, 200K balance rows per second, about 19K row writes per second per shard together with reservations. The visible side effect is that bought coins become sellable only when settlement lands, typically within tens of milliseconds, and the SLO is p99 under 500 ms. A daily job recomputes balances from the ledger and compares them with the on-chain totals.",
        "level": "staff"
      },
      {
        "question": "How do you push market data to 2M connections during a volatility spike without melting the gateways?",
        "answer": "A market data publisher consumes trade-events once and builds one conflated book delta per pair every 250 ms, so the core work is about 500 pairs x 4 per second, around 2K publishes per second, regardless of how many users are watching. Edge gateways subscribe to the pairs their connections want and fan out locally. With 2M connections, two subscribed pairs each and 4 updates per second, that is 16M messages per second and about 3.2 GB/s, which is roughly 128 Mbps per gateway across 200 gateways of 10K connections. Every message carries a sequence number so a client that detects a gap fetches a snapshot, and a slow connection that falls behind is dropped to snapshot mode instead of buffering without bound. Private order and balance events skip conflation and go out immediately, so the private latency target is under 50 ms while the public feed lags up to about 300 ms.",
        "level": "staff"
      },
      {
        "question": "What breaks first at 10x traffic, 1M orders per second?",
        "answer": "The PostgreSQL reservation and settlement tier breaks first. At 1M orders per second the 16 shards would each take about 60K reserve transactions per second, plus about 125K settlement row updates per second, far past what a disk-backed primary does. The first fix is more shards, about 160, but the next one is architectural, moving balances into an in-memory account service per user shard with its own journal, the same pattern as the matching engine, and keeping PostgreSQL as the asynchronous ledger. The busiest pair would then be at 200K orders per second, which is still one core of matching but strains the journal replication, so journal batching and a faster network path become the limit. The WebSocket tier scales with connections rather than orders, because conflation caps the message rate.",
        "level": "staff"
      },
      {
        "question": "How do you ship a new matching engine version without risking the books?",
        "answer": "Because the engine is a deterministic state machine over the journal, a new build can run in shadow mode, consuming the live journal on a separate host and emitting trades that a comparer checks against the production stream, with the sequence number as the join key. Any divergence blocks the rollout. Then the standby is upgraded first, promoted under a new fencing epoch during a quiet window, and the old primary is upgraded as the new standby. A flag keeps the previous binary one promotion away, so a rollback is another failover of about seconds, not a data migration. Schema changes on the journal format are additive and versioned, and old journal files are replayed in the test suite on every build.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: One pair on PostgreSQL",
        "description": "A single trading pair matches inside PostgreSQL with row locks, balances and orders share one database, and wallet operations are manual. This is simple and fully auditable and is enough for a launch.",
        "components": ["PostgreSQL order book", "Row-lock matching", "Manual deposits and withdrawals"],
        "trigger": "Matching passes a few thousand trades per second, row locks on the best price level serialize traffic, or more pairs are listed"
      },
      {
        "phase": "Phase 2: In-memory engines and asynchronous settlement",
        "description": "Move matching into one single-threaded engine per pair with a replicated journal and hot standby. Reserve balances in sharded PostgreSQL, settle from Kafka, stream conflated market data, and split the wallet into hot and cold tiers with HSM signing.",
        "components": ["Per-pair engines with hot standby", "Input journal and snapshots", "16 balance shards", "Kafka trade-events", "Market data publisher", "Hot and cold wallets"],
        "trigger": "Peak orders approach 100K per second, or a security review demands that most funds sit in cold storage"
      },
      {
        "phase": "Phase 3: Institutional scale and hardening",
        "description": "Add edge WebSocket gateways for 2M connections, a multi-chain node cluster, threshold or multi-sig custody, Proof of Reserves, surveillance for wash trading and spoofing, and the circuit breaker. Evaluate in-memory balances if reservation load keeps growing.",
        "components": ["200 edge gateways", "Blockchain node cluster", "Multi-sig or MPC custody", "Proof of Reserves", "Surveillance and circuit breaker"],
        "trigger": "Regulatory audit requirements, 2M concurrent connections, or reservation load approaching what a PostgreSQL primary sustains"
      }
    ],
    "operational": {
      "slos": [
        { "metric": "Engine matching latency p99", "target": "< 1 ms", "rationale": "Measured from journal receipt to output event on one pair, with the busiest pair at about 20K orders per second" },
        { "metric": "Order accept API p99", "target": "< 50 ms", "rationale": "Covers validation, the PostgreSQL reservation of a few milliseconds, journal replication to the standby, and the engine" },
        { "metric": "Private user event latency p99", "target": "< 50 ms", "rationale": "Fills and balance changes are pushed immediately and are not conflated" },
        { "metric": "Public market data lag p99", "target": "< 300 ms", "rationale": "Book deltas are conflated to 250 ms to bound the 16M messages per second fan-out" },
        { "metric": "Settlement lag p99", "target": "< 500 ms", "rationale": "Time from trade event to both balances updated, which decides how soon bought coins are sellable" },
        { "metric": "Deposit credit time", "target": "BTC about 30 min, ETH about 2.4 min", "rationale": "Set by the 3 and 12 confirmation thresholds" },
        { "metric": "Hot wallet balance", "target": "Never below 2% of assets", "rationale": "A refill from cold takes hours, so the floor must cover that window of withdrawals" },
        { "metric": "Acknowledged orders lost", "target": "0", "rationale": "Every accepted order is in the journal on two hosts before the client sees accepted" }
      ],
      "incidents": [
        {
          "scenario": "Hot wallet drained by an exploit",
          "detection": "Hot wallet balance falls below 2% or withdrawals deviate sharply from the user baseline",
          "mitigation": "Pull the kill switch to stop signing, sweep what remains to cold, freeze affected accounts, investigate, then refill from cold through the 3-of-5 ceremony"
        },
        {
          "scenario": "Matching engine primary crashes",
          "detection": "Heartbeat lease expires and the order accept error rate for one pair spikes",
          "mitigation": "Promote the hot standby under a new fencing epoch, republish trade events from the last confirmed pair_seq, and verify the first minutes against the journal before the pair reopens"
        },
        {
          "scenario": "Blockchain node falls out of sync",
          "detection": "Block height lag of more than 10 blocks or deposit confirmations stop advancing",
          "mitigation": "Fail over to a second node from another provider, pause crediting for that chain until it catches up, and review urgent deposits manually"
        },
        {
          "scenario": "Settlement consumers fall behind",
          "detection": "Consumer lag on trade-events grows and settlement p99 passes 500 ms",
          "mitigation": "Add consumers up to the partition count, increase batch size, and keep trading on because reservations already protect against overspending"
        },
        {
          "scenario": "Deposit reorged after it was credited",
          "detection": "The watcher sees a different block hash at a height it already credited",
          "mitigation": "Reverse the credit, freeze the account if the balance goes negative, and cover the loss from the reserve fund while opening a case"
        }
      ],
      "costDrivers": [
        "Matching engine hosts with pinned cores, hot standbys and low latency networking, which is a fixed cost per pair group",
        "A WebSocket fleet of about 200 gateways for 2M connections and about 26 Gbps of market data",
        "16 PostgreSQL shards with replicas, growing about 35 TB per year of orders, trades and ledger rows",
        "HSMs, security audits and insurance for the hot and cold wallets",
        "Blockchain node infrastructure for every supported chain, in more than one region"
      ],
      "multiRegion": "Each pair's engine and its hot standby sit in one region, in different availability zones, because the journal replication adds to every order and matching is latency critical. A second region holds an asynchronous copy of the journal for disaster recovery, so a regional loss costs a few seconds of orders that were acknowledged but not yet shipped, and this recovery point is an explicit decision for the business. WebSocket edge gateways run in every region and read the market data stream. Cold wallet keys are held in geographically separate secure locations, and blockchain nodes run in several regions for redundancy."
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
          <p>Start by asking whether you are designing the matching engine, the custody layer, or both, and whether the exchange holds user keys. This article designs a custodial exchange, so trades are ledger entries inside the exchange and only deposits and withdrawals touch a blockchain. Confirm idempotency and audit trail requirements before drawing boxes, because balances must never be wrong.</p>
          <ul>
            <li><strong>Order placement</strong>: limit, market and stop orders on 500 pairs, with GTC, IOC, FOK and post-only options</li>
            <li><strong>Order matching</strong>: price-time priority, with the trade price set by the resting order</li>
            <li><strong>Wallet management</strong>: deposit and withdraw crypto on chain through hot and cold wallets</li>
            <li><strong>Real-time market data</strong>: order book and trade feed over WebSocket, plus private order and balance events</li>
            <li><strong>Portfolio</strong>: balances, open orders, trade history and P&amp;L</li>
            <li><strong>Fees</strong>: tiered maker and taker pricing, for example 0.10% maker and 0.15% taker</li>
            <li><strong>Security and compliance</strong>: 2FA and hardware keys, KYC before activation, AML monitoring, and Proof of Reserves</li>
            <li><strong>Market protection</strong>: price-band circuit breaker and surveillance for wash trading and spoofing</li>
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
          <p>The interviewer will test whether you see the latency split between sub-millisecond matching and asynchronous settlement. Lead with the statement that balances must never be wrong, then describe how the wallet tiers limit a breach before you talk about throughput.</p>
          <ul>
            <li><strong>Matching latency</strong>: engine p99 under 1 ms, and order accept API p99 under 50 ms</li>
            <li><strong>Availability</strong>: 99.99% on the trading path, because downtime during volatility is the most expensive kind</li>
            <li><strong>Durability</strong>: no acknowledged order is lost, even if the primary engine dies</li>
            <li><strong>Consistency</strong>: user balances reconcile exactly with the ledger and, daily, with on-chain holdings</li>
            <li><strong>Security</strong>: 95% of assets in cold storage, with keys held in HSMs</li>
            <li><strong>Throughput</strong>: 100K orders per second and 50K trades per second at peak</li>
            <li><strong>Freshness</strong>: private fills pushed in under 50 ms, public market data within about 300 ms</li>
            <li><strong>Auditability</strong>: every order, trade and balance change traceable for regulators</li>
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
          <p>Size each tier separately, because the engine, the balance database and the WebSocket fleet are limited by different things. The engine is limited by one core per pair, the database by row writes per shard, and the gateways by messages per second.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            Three results shape the design. Traffic is skewed, so the busiest pair at 20K orders per second decides the engine design while the average pair at 200 does not. Settlement is the heaviest database load, because each trade touches four balance rows, so 50K trades per second becomes 200K row updates per second, or about 19K row writes per second per shard once reservations are included across 16 shards. And the WebSocket fan-out is only affordable because updates are conflated to 250 ms, since sending every trade to every subscriber would be many times larger than 16M messages per second.
          </p>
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
            <p className="text-sm text-muted">In the room: draw the matching engine and the wallet layer as separate boxes with Kafka between them. The hot wallet holds about 5% of assets, and cold storage limits the blast radius of a breach.</p>
          </div>

          <p>
            A crypto exchange is two systems welded together. The trading side is a deterministic matching engine per pair that must be fast, ordered and durable. The wallet side holds real keys and real money on public chains, where the goal is to limit what any single failure can lose. Kafka connects them to everything that must not slow down matching, which means settlement, market data and audit.
          </p>
          <p>
            An order passes through the API gateway to the Order Service, which reserves funds on the user&apos;s PostgreSQL shard, then to the pair&apos;s sequencer, which journals it and replicates it to the hot standby before acknowledging. The engine matches it in memory and emits trades to Kafka. Settlement applies each half of the trade to the owning shards, the market data publisher builds conflated book deltas for the edge gateways, and the private event stream pushes fills to the user right away.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <p>
            The diagram shows the three layers. The trading layer ends at the journal and engine, with PostgreSQL balances beside it rather than inside the match path. The wallet layer has the hot wallet at 5% of assets, the cold wallet at 95%, and one Blockchain Watcher per chain. The security layer covers KYC, fraud and AML checks, the circuit breaker and Proof of Reserves. Compared with a <Link prefetch={false} href="/system-design/problems/77-stock-exchange-matching-engine" className="content-internal-link">Stock Exchange Matching Engine</Link>, the matching core is the same idea, and the extra work here is custody.
          </p>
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
            Money moves in two phases. The synchronous phase validates, reserves funds, journals the order and matches it. The asynchronous phase settles balances, charges fees and notifies users. The sections below follow an order through both phases, then cover the wallet side and the failure cases.
          </p>
          <section>
            <h3>Order Lifecycle</h3>
            <p>
              The Order Service reserves funds in PostgreSQL before the matching engine sees the order, so a failed reservation returns an error without touching the book. A reservation is a conditional update on one row, and the same transaction inserts the order with a UNIQUE (user_id, client_order_id), which makes a client retry safe. The reserve includes the worst-case fee, and whatever the match does not use is released at settlement.
            </p>
            <FlowList items={[
              { title: "Submit.", children: <><code>POST /api/v1/orders</code> with <code>{"{pair: BTC_USDT, side: buy, type: limit, price: 50000, quantity: 0.5}"}</code> and <code>Idempotency-Key = client_order_id</code>.</> },
              { title: "Validate.", children: "Order Service validates: user authenticated, pair active, price on the tick grid, quantity above the minimum, price inside the pair's price band." },
              { title: "Reserve funds.", children: <>In ONE PostgreSQL transaction on the user&apos;s shard (<code>user_id mod 16</code>), run <code>UPDATE balances SET available = available - 25037.50, reserved = reserved + 25037.50 WHERE user_id = ? AND currency = &apos;USDT&apos; AND available &gt;= 25037.50</code> and <code>INSERT INTO orders (..., status = &apos;open&apos;)</code>. <code>UNIQUE (user_id, client_order_id)</code> rejects a duplicate. 25,037.50 = 0.5 x 50,000 plus the worst-case 0.15% taker fee of 37.50. Zero rows updated means reject with 422.</> },
              { title: "Journal and acknowledge.", children: "Send the order to the pair's engine. The sequencer stamps the next sequence number, appends to the journal, replicates it to the hot standby, and only then acknowledges \"accepted\" to the client." },
              { title: "Match.", children: <>The single-threaded pair engine crosses against the best ask: buy at 50,000 meets the ask at 49,950, so the trade executes at the maker&apos;s price 49,950. Cost is 0.5 x 49,950 = 24,975. Taker fee 0.15% x 24,975 = 37.46. The unused 25,037.50 - 24,975 - 37.46 = 25.04 is released. Emit <code>trade(pair, seq, trade_id, price, qty, maker_order_id, taker_order_id)</code> to the output stream.</> },
              { title: "Publish.", children: "The output stream is published to Kafka (trade-events, order-events). Settlement and market data consume from there." },
              { title: "Settle.", children: "Settlement (asynchronous, typically within tens of milliseconds) moves balances, charges fees, and releases price improvement. Newly bought coins become sellable when settlement lands." },
            ]} />
          </section>

          <section>
            <h3>Matching Engine Deep Dive</h3>
            <p>
              Price-time priority means the best bid meets the best ask at the maker&apos;s price, with FIFO order inside a price level. One thread per pair removes lock contention and makes the cancel-during-match case deterministic, because the sequence number decides who wins.
            </p>
            <ContentTable
              headers={["Order-book structure", "Purpose"]}
              rows={[
                { "Order-book structure": "Bids: sorted map of price level to FIFO queue", purpose: "Best (highest) price first" },
                { "Order-book structure": "Asks: sorted map of price level to FIFO queue", purpose: "Best (lowest) price first" },
                { "Order-book structure": "Index: hash map order_id to its node in the queue", purpose: "Cancel is O(1)" },
                { "Order-book structure": "Cached best bid and best ask pointers", purpose: "The common match touches no tree at all" },
              ]}
            />
            <p>Matching at the best level is O(1) per fill. Adding a new price level is O(log P) for P active levels. Cancel is O(1) through the index. A market order sweeps levels from the best price outward.</p>
            <p>Price-time priority means best price first, and at the same price the earlier order fills first (FIFO). The trade price is always the resting (maker) order&apos;s price.</p>
            <p>ONE thread owns each book, so there are no locks and no cache-line contention. 500 books are packed onto a few dozen cores, and the busiest pairs (20K orders/sec) get a pinned core each. A well-built single-threaded book handles far more than the 20K/sec assumed for the busiest pair.</p>
            <p>The engine is a pure state machine over the sequenced input journal: same journal in, same trades out. That one property gives crash recovery, hot standby and shadow testing. Cancels travel through the same journal, so a cancel racing a match is ordered by sequence number. If the order already filled, the cancel is rejected. If it partially filled, the remainder is cancelled.</p>
            <p>Order types: limit, market, stop (held in a separate stop book and converted when the last trade price crosses the trigger), plus post-only (rejected if it would cross), IOC and FOK.</p>
          </section>

          <section>
            <h3>Durability, Failover and Fencing</h3>
            <p>
              The sequencer stamps every order and cancel with the next sequence number for its pair and appends it to a journal using group commit, which batches many appends into one durable write. The batch is replicated to a hot standby, and only then does the client receive accepted. The standby applies the same journal, so its book is identical to the primary&apos;s at any sequence number. The primary also snapshots its book about every second, so even a cold restart needs only the latest snapshot and a short replay. With 200 orders per second on an average pair and 20K on the busiest, that replay is a few thousand records at most.
            </p>
            <p>
              Failover is the dangerous moment. The primary holds a lease, and when it lapses the standby is promoted under a higher fencing epoch that the journal checks on every append. A primary that was only slow, not dead, then finds that its writes are rejected and stops. Downstream, trade events carry pair_seq, so after promotion the new primary republishes from the last sequence Kafka confirmed and consumers drop duplicates. The same journal powers shadow testing of new builds. For the general mechanics see <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">Replication, Failover, &amp; Leader Election</Link> and <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">Write-Ahead Logging (WAL)</Link>.
            </p>
          </section>

          <section>
            <h3>Settlement</h3>
            <p>
              Settlement turns a trade into balance changes. Each trade yields two half-settlements, one for the buyer and one for the seller, and each is applied in a single local transaction on the owning user&apos;s shard. Because a ledger row is unique on (ref_type, ref_id, user_id, currency), a redelivered event does nothing, and neither side needs a distributed transaction to stay correct, much like the saga pattern in <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link>. Consumers batch roughly 500 trades or 20 ms and net the deltas per user. That also avoids a hot row on the fee account, which would otherwise take an update per trade. The ledger design follows the <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger System</Link>, where balances are a cache over immutable entries.
            </p>
          </section>

          <section>
            <h3>Deposit &amp; Withdrawal Flow</h3>
            <p>
              A deposit waits for chain confirmations before crediting, and a withdrawal is debited first and signed later. Small withdrawals that the hot wallet can cover are signed automatically, while large ones wait for review and may need a cold refill.
            </p>
            <h4>Deposit</h4>
            <FlowList items={[
              { title: "Derive an address.", children: "Derive a unique address per user per chain from an HD wallet (BIP-32), so no key is stored per user." },
              { title: "Watch the chain.", children: "The Blockchain Watcher scans each new block for payments to deposit addresses." },
              { title: "Wait for confirmations.", children: "Show the deposit as pending with its confirmation count until the threshold is reached (BTC 3 confirmations, about 30 min. ETH 12 blocks, about 2.4 min. SOL finalized commitment, about 13 sec)." },
              { title: "Credit once.", children: <>In one PostgreSQL transaction, INSERT the ledger row (<code>UNIQUE on chain, tx_hash, output_index</code>) and <code>UPDATE balances SET available = available + amount</code>, so a re-scan can never credit twice.</> },
              { title: "Sweep.", children: "Batch-sweep the deposit address into the hot wallet (needed on account-based chains such as Ethereum)." },
            ]} />
            <h4>Withdrawal</h4>
            <FlowList items={[
              { title: "Authenticate.", children: "User submits the request with 2FA and a whitelisted address. A 24h lock follows a password change." },
              { title: "Reserve.", children: "One PostgreSQL transaction moves the amount from available to a pending withdrawal and writes the request row." },
              { title: "Check risk.", children: "Risk checks: per-user and global limits, address screening, anomaly score." },
              { title: "Approve.", children: "Under the auto-approve limit (for example $10K) and covered by the hot wallet balance: sign right away. Above it: manual review queue, then sign." },
              { title: "Sign.", children: "The hot wallet service builds the transaction and the HSMs produce 2-of-3 signatures." },
              { title: "Broadcast.", children: "Broadcast, then track confirmations. On a stuck transaction, replace it with a higher fee." },
              { title: "Complete.", children: "Mark the withdrawal complete. A failed one returns the amount to available." },
              { title: "Refill when needed.", children: "If the hot wallet holds less than the amount or falls below 2% of assets: queue the withdrawal and request a cold-to-hot refill (3-of-5 signing ceremony, hours, with human approval)." },
            ]} />
          </section>

          <section>
            <h3>Race Conditions</h3>
            <p>
              Double-spend, cancel during matching, and withdrawal while an order is open are the classic failure modes. Each is closed by a conditional update on one balance row, or by the journal sequence number.
            </p>
            <FlowList items={[
              { title: "Double-spend.", children: <>User holds 1 BTC and submits two sell orders of 1 BTC at once. Both run <code>UPDATE balances SET available = available - 1 WHERE available &gt;= 1</code> on the same row. Row locking serializes them, so the second matches zero rows and is rejected. <code>CHECK (available &gt;= 0)</code> is the backstop.</> },
              { title: "Cancel during matching.", children: "Cancels are journaled like orders, so the sequence number decides who wins. Cancel first: the order never fills. Fill first: the cancel is rejected, or cancels only the unfilled remainder." },
              { title: "Withdraw while an order is open.", children: "The order holds its funds in reserved, and a withdrawal can only take from available. Both live on the same balance row inside one PostgreSQL transaction." },
              { title: "Replayed events.", children: <>Settlement keys each half of a trade by <code>(trade_id, side)</code> under a UNIQUE constraint, so a Kafka redelivery changes nothing the second time.</> },
            ]} />
          </section>

          <section>
            <h3>Blockchain Reorg Handling</h3>
            <p>A blockchain reorganization replaces recent blocks with a different chain, so a payment that looked confirmed can disappear. The exchange credits only at the threshold, which is 3 confirmations on Bitcoin (about 30 minutes) and 12 blocks on Ethereum (about 2.4 minutes). Ethereum also offers finality after roughly 13 minutes, which an exchange can require for very large deposits. The Blockchain Watcher compares block hashes continuously. A reorg before the threshold only resets the deposit to pending. A reorg after the credit reverses it, and if the user has already withdrawn the coins, the account goes negative and is frozen. To keep that case small, large credited deposits stay non-withdrawable until a deeper confirmation count, and users never trade against unconfirmed deposits.</p>
          </section>

          <section>
            <h3>Market Data Fan-out</h3>
            <p>
              Delivering every trade to 2M connections would overwhelm the edge, so the design separates two feeds. Public book deltas are built once per pair every 250 ms by the market data publisher and fanned out by 200 gateways, each holding about 10K connections. Private events such as fills and balance changes are not conflated and go out immediately. Each public message carries a sequence number so that a client noticing a gap requests a snapshot, and a connection that cannot keep up is moved to snapshot mode instead of buffering without limit, as discussed in <Link prefetch={false} href="/system-design/core-concepts/37-backpressure-and-load-shedding" className="content-internal-link">Backpressure and Load Shedding</Link> and <Link prefetch={false} href="/system-design/core-concepts/39-real-time-delivery-websocket-sse-and-polling" className="content-internal-link">Real-Time Delivery: WebSocket, SSE and Polling</Link>.
            </p>
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              Trade events are keyed by trading pair, so a pair always lands in one partition and stays in order. Settlement, market data, audit and surveillance read the same durable stream. The engine journal, not Kafka, is the recovery source for the order book, and Kafka is the distribution layer, so a publish lag never risks an acknowledged order. See <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link>.
            </p>
            <ContentTable
              headers={["Topic", "Partitioning and retention", "Events and consumers"]}
              rows={[
                { topic: "trade-events", "Partitioning and retention": "128 partitions, key = trading pair (preserves per-pair order, a pair always lands in one partition). Replication factor 3, acks=all, min.insync.replicas=2. Retention: 7 days. Compliance copies go to object storage and the trades table", "Events and consumers": "Payload: {trade_id, pair, pair_seq, price, qty, maker_order_id, taker_order_id, buyer_id, seller_id}. Producer: the engine's output publisher, after the journal entry is durable. Consumers: settlement, market data publisher, audit archive, surveillance. Dedupe: consumers track the last (pair, pair_seq) they applied and skip anything at or below it" },
                { topic: "order-events", "Partitioning and retention": "64 partitions, key = order_id", "Events and consumers": "Events: accepted, partially_filled, filled, cancelled, rejected. Consumers: Order Service state sync, private user WebSocket push" },
                { topic: "wallet-events", "Partitioning and retention": "Not specified", "Events and consumers": "Events: deposit_pending, deposit_confirmed, deposit_reversed, withdrawal_requested, withdrawal_broadcast, withdrawal_confirmed. Consumers: Blockchain Watcher, AML monitoring, Proof of Reserves aggregator" },
              ]}
            />
            <p>Path: <code>journal append (replicated to the standby) -&gt; match -&gt; output stream -&gt; Kafka -&gt; settlement</code>. A crash between the match and the publish is repaired by republishing from the last published <code>pair_seq</code>.</p>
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
          <p>REST handles order placement and account reads, while WebSocket streams carry the order book, trades and private events. Every order submission carries an Idempotency-Key, because duplicate submissions during a volatility spike are a classic failure mode. The order response is 202 Accepted, since the fill arrives later on the private stream.</p>
          <section>
            <CodeBlock language="http" code={exchangeApi} />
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
            <p>Balances, orders and ledger rows live on 16 shards by user_id. The trades table has two users per row, so it is kept by pair in a separate store and is not sharded by user. DECIMAL(36,18) stores amounts with 18 decimal places, enough for Ethereum&apos;s 18 decimals with room for large totals. <code>ledger_entries</code> is the immutable record and <code>balances</code> is a cache of it that the daily reconciliation can rebuild. The <code>trades</code> table is written once per trade by the settlement path, and UNIQUE (pair, pair_seq) lets an audit confirm that no sequence number is missing.</p>
            <CodeBlock language="sql" code={pgSchema} />
          </section>
          <section>
            <h3>Redis (Read Cache Only)</h3>
            <p>Redis holds disposable copies, so a Redis failure never changes a balance. Balance reads and the order book snapshot for new WebSocket clients come from here, and a cheap pre-check can reject an obviously unfunded order before it reaches PostgreSQL.</p>
            <CodeBlock language="redis" code={`HSET balance:{user_id} BTC_available "1.234" BTC_reserved "0.5"
SET orderbook:BTC_USDT '{"seq":88213412,"bids":[...],"asks":[...]}' EX 1`} />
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
          <p>Each failure below is bounded by a decision made earlier. The journal bounds engine loss, idempotent ledger keys bound settlement errors, and the wallet tiers bound custody loss.</p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={[
              { concern: "Matching engine crash", solution: "Hot standby holds the same journal, promotion under a new fencing epoch, and republish from the last confirmed pair_seq" },
              { concern: "Journal disk or host loss", solution: "Two hosts hold each acknowledged order, and an asynchronous copy goes to a second region for disaster recovery" },
              { concern: "Settlement consumer crash or redelivery", solution: "UNIQUE ledger keys per trade and side make replays harmless, and consumers resume from committed offsets" },
              { concern: "PostgreSQL shard failure", solution: "Synchronous replica promoted, and only users on that shard lose trading while the other 15 shards continue" },
              { concern: "Redis loss", solution: "Nothing authoritative is stored there, so caches rebuild from PostgreSQL" },
              { concern: "Blockchain node out of sync", solution: "Fail over to a second node, pause crediting for that chain, and alert at more than 10 blocks of lag" },
              { concern: "Gateway overload", solution: "Conflated market data, snapshot mode for slow clients, and load shedding of public feeds before private events" },
            ]}
          />
          <section>
            <h3>Exchange Hack Prevention</h3>
            <FlowList items={[
              { title: "Limit the hot wallet.", children: "Hot wallet holds 5% of assets, so a full breach loses at most that slice (illustration: with $1B of customer assets the hot wallet holds $50M and refills when it drops under $20M)." },
              { title: "Require a signing quorum.", children: "2-of-3 for the hot wallet and 3-of-5 for cold. Bitcoin supports this natively as multi-sig. Account-based chains such as Ethereum typically use threshold signing (MPC) or a smart-contract wallet instead." },
              { title: "Protect keys.", children: "Keys live in HSMs (hardware security modules) and never appear in application memory." },
              { title: "Detect anomalies.", children: "Withdrawal anomaly detection freezes the account and opens a human review." },
              { title: "Whitelist addresses.", children: "Address whitelisting with a delay before a new address can receive funds." },
              { title: "Lock after credential changes.", children: "24h withdrawal lock after a password or 2FA change." },
              { title: "Keep a kill switch.", children: "One operator action stops all withdrawals and signing." },
              { title: "Publish Proof of Reserves.", children: "Merkle tree of user balances published periodically for public audit." },
            ]} />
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
            <p>A Merkle tree aggregates user balances, where each leaf is a hash of a user identifier and balance. The root is published periodically, and a user can verify that their balance is included without seeing anyone else&apos;s. An independent auditor then confirms that on-chain assets in cold and hot wallets cover the total of the tree, usually by having the exchange sign a message from the wallet addresses. The idea is explained in <Link prefetch={false} href="/system-design/core-concepts/27-merkle-tree" className="content-internal-link">Merkle Tree</Link>.</p>
          </section>
          <section>
            <h3>Market Manipulation and the Circuit Breaker</h3>
            <p>Wash trading happens when one entity trades with itself, and it is detected by correlating IP, device fingerprint and execution timing. Spoofing is placing large orders and cancelling them quickly, detected through order lifetime analysis. A price-band circuit breaker halts a pair for a 5-minute cooldown when the price moves more than 10% inside 5 minutes. During a halt the pair accepts cancels but no new orders, and it reopens after the cooldown with a call auction, which collects orders and then sets one clearing price, so the first trade is not a stampede. A separate global kill switch stops withdrawals during a suspected hack.</p>
          </section>
          <section>
            <h3>Comparison with a Traditional Stock Exchange</h3>
            <p>
              A <Link prefetch={false} href="/system-design/problems/77-stock-exchange-matching-engine" className="content-internal-link">Stock Exchange Matching Engine</Link> uses the same order book ideas, but settlement and custody differ. Stock trades settle on T+1 (the United States moved to this in 2024) through a central clearing house such as the DTCC, and the broker does not hold the shares in its own wallet. A custodial crypto exchange settles internally at once, because both legs are ledger entries it controls, and it trades 24 hours a day on every day of the year. In exchange it carries custody risk, since it holds the private keys, which is why the hot and cold wallet design matters. For the consumer side of holding balances see the <Link prefetch={false} href="/system-design/problems/74-digital-wallet-system" className="content-internal-link">Digital Wallet System</Link>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Per-pair in-memory matching engine with a replicated journal (8 min)</li>
                  <li>Hot wallet at about 5% of assets and cold storage for the rest (9 min)</li>
                  <li>Kafka bridging the match to asynchronous settlement (8 min)</li>
                </ul>
              </li>
              <li>Open with the two systems, then say which one fails how. The engine must never lose an acknowledged order, and the wallet must never lose more than the hot slice.</li>
              <li>Explain the book as price levels with FIFO queues, one thread per pair, and a journal that makes the engine deterministic.</li>
              <li>Cover reservation first, with the conditional update on the balance row, then asynchronous settlement keyed by trade and side.</li>
              <li>Cover deposits with confirmation thresholds and the reorg-after-credit case, then withdrawals with risk tiers and HSM signing.</li>
              <li>Mention idempotent order placement and that KYC and AML gate account activation rather than every trade.</li>
              <li>Common pitfall: keeping all funds in a hot wallet, where a single breach drains everything, which makes cold storage mandatory.</li>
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
            <p>Exchanges trade matching latency against durability. The design here keeps matching in memory and gets durability from a replicated input journal, so neither side is given up.</p>
            <ContentTable
              headers={["Option", "How it works", "Advantages", "Costs"]}
              rows={[
                { option: "1. Database-backed order book", "How it works": "Matching in PostgreSQL: SELECT the best opposite order FOR UPDATE, then insert the trade and update both orders", advantages: "Durable and simple to audit", costs: "Every match takes row locks on the best price level, so the hot level serializes everything. Each match is several round trips (milliseconds), so it saturates in the low thousands of matches per second per pair" },
                { option: "2. Pure in-memory engine", "How it works": "Sorted price levels with FIFO queues, one thread per pair", advantages: "Microsecond matching and no lock contention", costs: "State is lost on a crash unless every input is journaled first" },
                { option: "3. In-memory engine plus a replicated input journal (what this design uses)", "How it works": "Journal every sequenced order and cancel, replicate to a hot standby, snapshot the book about every 1 second", advantages: "Microsecond matching with no acknowledged order lost. Recovery is snapshot plus a short replay, and the standby is already warm", costs: "Needs sequencing, fencing and an operations story for the journal" },
              ]}
            />
            <p>PostgreSQL still holds orders, trades and balances, but it is never on the match path.</p>
          </section>

          <section>
            <h3>Where to Reserve Funds: PostgreSQL or Redis</h3>
            <p>
              Redis is faster, but a reservation that vanishes in a crash leaves a matched trade that cannot settle. PostgreSQL costs a few milliseconds and sits inside the 50 ms API budget, so it wins here. At 10x load the answer changes, and the reservation tier moves into an in-memory account service with its own journal, the same pattern as the matching engine.
            </p>
          </section>

          <section>
            <h3>Order Types Implementation</h3>
            <p><strong>Market order:</strong> Match immediately against the best asks, sweeping levels outward. A market buy reserves against the price band ceiling.</p>
            <p><strong>Limit order:</strong> If a crossing order exists, trade at the resting price, otherwise rest on the book.</p>
            <p><strong>Stop order:</strong> Held in a separate stop book and converted to a market order when the last trade price crosses the trigger.</p>
          </section>

          <section>
            <h3>Regulatory Compliance: KYC/AML Architecture</h3>
            <p>KYC level sets trading and withdrawal limits. AML combines rules (structuring, pass-through accounts, velocity) with a model layer for transaction graph analysis. In the United States a Suspicious Activity Report is filed with FinCEN. The Travel Rule requires passing sender and receiver details with transfers above a threshold, which the FATF recommends at 1,000 USD or EUR and the US rule sets at 3,000 USD.</p>
          </section>
        </div>
      ),
    },
  ],
};
