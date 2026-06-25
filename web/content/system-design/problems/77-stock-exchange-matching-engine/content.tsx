import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, orderFlowSequenceAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Instruments", calculation: "Given (assumption documented in value)", value: "10,000" },
  { metric: "Orders / sec (peak)", calculation: "From Orders / day ÷ 86400 (+ peak factor in value)", value: "1M across all instruments" },
  { metric: "Orders per instrument / sec", calculation: "From Orders per instrument / day ÷ 86400 (+ peak factor in value)", value: "100 avg, 10K for hot stocks" },
  { metric: "Trades / sec", calculation: "From Trades / day ÷ 86400 (+ peak factor in value)", value: "100K" },
  { metric: "Cancels / sec", calculation: "From Cancels / day ÷ 86400 (+ peak factor in value)", value: "500K" },
  { metric: "Order book depth", calculation: "Given", value: "~1,000 price levels per side" },
  { metric: "Market data updates / sec", calculation: "From Market data updates / day ÷ 86400 (+ peak factor in value)", value: "5M" },
  { metric: "WAL write throughput", calculation: "1M events/sec × ~200 bytes", value: "200 MB/sec" },
  { metric: "Daily trade records", calculation: "Given", value: "~500M" },
];

const latencyBudgetRows = [
  { step: "FIX parse + normalize", latency: "~1-2 μs" },
  { step: "Risk checks (shared memory)", latency: "~0.5 μs" },
  { step: "Sequencer (assign + NVMe WAL write)", latency: "~1-2 μs" },
  { step: "Ring buffer publish + consume", latency: "~0.1 μs" },
  { step: "Matching engine (lookup + match)", latency: "~0.5-1 μs" },
  { step: "Execution report publish", latency: "~0.5-1 μs" },
  { step: "FIX response serialize + send", latency: "~1-2 μs" },
  { step: "Total", latency: "~5-9 μs" },
];

const faultToleranceRows = [
  { concern: "Matching engine crash", solution: "Replay from sequencer WAL; rebuild order book deterministically; recovery < 1 second" },
  { concern: "Sequencer failure", solution: "Hot standby with replicated WAL; automatic failover in < 1 sec; bounded event loss (~10μs)" },
  { concern: "Network partition", solution: "Reject orders during partition (safety over availability during market hours): CP, not AP" },
  { concern: "Duplicate orders", solution: "Seq_num dedup; each order processed exactly once; ClOrdID dedup at gateway level" },
  { concern: "Market data loss", solution: "Clients request snapshot + subscribe to stream; gap detection via seq_num; automatic re-sync" },
  { concern: "Split-brain", solution: "Fencing token: new sequencer epoch_id embedded in seq_num; old sequencer's messages rejected" },
  { concern: "Clock skew", solution: "PTP (Precision Time Protocol) for microsecond accuracy; GPS-synchronized clocks on all servers" },
  { concern: "Data center failover", solution: "Active-passive DC pair; manual failover by ops during market hours; DR site replays WAL" },
  { concern: "Algo gone rogue", solution: "Kill switch per firm; circuit breaker per instrument (LULD); order rate throttle" },
];



const kafkaEventDesign = `Topic: stock_exchange_matching_engine-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "stock_exchange_matching_engine-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: stock_exchange_matching_engine-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Stock Exchange Matching Engine: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "77-stock-exchange-matching-engine",
  category: "fintech-payments",
  difficulty: "hard",
  companies: ["Nasdaq","NYSE","Robinhood","Coinbase","Goldman Sachs"],
  relatedConcepts: ["07-cap-theorem-and-consistency-models","08-replication-failover-and-leader-election","13-redis-patterns-for-interview-systems","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "77-stock-exchange-matching-engine",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch50": "Show domain depth beyond the baseline: async pipelines, consistency semantics, and operational SLOs.",
    "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  "preamble": {
    "prompt": "Design Stock Exchange Matching Engine.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Order book data structure (price-time priority), Matching algorithm, Lock-free queues?",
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
      "Order book data structure (price-time priority)",
      "Matching algorithm",
      "Lock-free queues",
      "Nanosecond latency",
      "Market data dissemination",
      "Regulatory audit trail"
    ],
    "outOfScope": [
      "Retail brokerage mobile app",
      "Regulatory reporting to SEC/FINRA",
      "Blockchain settlement layer"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for stock exchange matching engine in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design Order book data structure (price-time priority)?",
      "answer": "Order book data structure (price-time priority): order book = price levels with FIFO queues per price (price-time priority). Matching in single thread per symbol for determinism. Lock-free ring buffer between gateway and matcher. Market data fan-out via multicast or dedicated feed handler. Audit every trade append-only for regulators.",
      "level": "senior"
    },
    {
      "question": "How would you design matching algorithm?",
      "answer": "matching algorithm: When designing matching algorithm in stock exchange matching engine, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare matching algorithm to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design lock-free queues?",
      "answer": "lock-free queues: When designing lock-free queues in stock exchange matching engine, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare lock-free queues to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design nanosecond latency?",
      "answer": "nanosecond latency: order book = price levels with FIFO queues per price (price-time priority). Matching in single thread per symbol for determinism. Lock-free ring buffer between gateway and matcher. Market data fan-out via multicast or dedicated feed handler. Audit every trade append-only for regulators.",
      "level": "staff"
    },
    {
      "question": "How would you design market data dissemination?",
      "answer": "market data dissemination: order book = price levels with FIFO queues per price (price-time priority). Matching in single thread per symbol for determinism. Lock-free ring buffer between gateway and matcher. Market data fan-out via multicast or dedicated feed handler. Audit every trade append-only for regulators.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core stock exchange matching engine flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design a Stock Exchange Matching Engine",
  order: 77,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Order types</strong>: Limit orders, market orders, stop orders, stop-limit orders, IOC, FOK, GTC</li>
          <li><strong>Order matching</strong>: Match buy and sell orders by price-time priority (FIFO within same price)</li>
          <li><strong>Order book</strong>: Maintain real-time order book per instrument (bids and asks sorted by price)</li>
          <li><strong>Trade execution</strong>: Execute matched orders; generate trade records with unique trade IDs</li>
          <li><strong>Order lifecycle</strong>: New, acknowledged, partially filled, filled, cancelled, expired, rejected</li>
          <li><strong>Market data</strong>: Publish real-time L1 (BBO), L2 (depth), L3 (full order book)</li>
          <li><strong>Order modification</strong>: Amend quantity (reduce only) or price (loses time priority on price change)</li>
          <li><strong>Cancel</strong>: Cancel resting orders; cancel-on-disconnect for algo traders</li>
          <li><strong>Opening/closing auctions</strong>: Batch matching at market open and close (call auction)</li>
          <li><strong>Pre-trade risk checks</strong>: Position limits, order rate limits, fat-finger checks</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Ultra-Low Latency</strong>: Order-to-acknowledgement in &lt; 10 microseconds (p99.9)</li>
          <li><strong>Deterministic</strong>: Same input sequence always produces same output (for regulatory replay)</li>
          <li><strong>Throughput</strong>: 1M+ orders/sec across all instruments; 10K+/sec per hot instrument</li>
          <li><strong>Fairness</strong>: Strict price-time priority (FIFO at each price level)</li>
          <li><strong>Durability</strong>: Every order and trade persisted to WAL before acknowledgement</li>
          <li><strong>Availability</strong>: 99.99% during market hours (9:30 AM – 4:00 PM ET)</li>
          <li><strong>Consistency</strong>: No phantom fills, no double fills, no lost orders</li>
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
        <div className="stack-md">
          <AsciiDiagram diagram={architectureAscii} />

          <section>
            <h3>Critical Path Latency Budget</h3>
            <ContentTable headers={["Step", "Latency"]} rows={latencyBudgetRows} />
          </section>

          <section>
            <h3>Order-to-Trade Flow</h3>
            <AsciiDiagram diagram={orderFlowSequenceAscii} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>1. Matching Algorithm: Price-Time Priority</h3>
            <p>Order book is split into Bid and Ask sides. Within the same price level, priority is strictly determined by arrival time.</p>
            <CodeBlock language="text" code={`Order Book for AAPL:
BUY (Bids)                          SELL (Asks)
Price    Qty    Time                 Price    Qty    Time
$150.10  100    09:30:01.001        $150.15  200    09:30:01.002
$150.10  50     09:30:01.005        $150.20  300    09:30:01.003

Data structure:
  Bids: sorted map (price DESC → doubly-linked list of orders FIFO)
  Asks: sorted map (price ASC → doubly-linked list of orders FIFO)
  orders: HashMap<OrderId, pointer-to-node-in-linked-list>
  
  Cancel by order_id: O(1) — critical since algos cancel 90% of orders`} />
          </section>

          <section>
            <h3>2. Sequencer: Total Ordering of Events</h3>
            <p>Fairness is paramount. The order that reaches the sequencer first must be processed first. Single-threaded assignment ensures exact sequencing.</p>
            <CodeBlock language="text" code={`Why total ordering? Fairness. The order that arrives first MUST be processed first.

Implementation:
  All gateways → Sequencer (single thread, single machine per partition)
  For each incoming order:
    1. Assign seq_num = atomic_counter++
    2. Write {seq_num, order_data} to WAL on local NVMe SSD (~1μs)
    3. Replicate WAL entry to standby server
    4. Publish to ring buffer for matching engine consumption

Throughput: ~10M seq assignments/sec
Latency: ~1-2 μs per assignment`} />
          </section>

          <section>
            <h3>3. Why Single-Threaded Matching (Not Multi-Threaded)</h3>
            <p>Rather than complex locking or CAS operations inside the hot path, single-threading per partition provides unmatched performance.</p>
            <CodeBlock language="text" code={`1. No locking overhead: Single-threaded = zero lock contention
2. Deterministic replay: Same input → same output, always
3. CPU cache efficiency: Hot order book data fits in L1/L2 cache
4. Good enough throughput: Single core processes 500K+ ops/sec per instrument

Per-instrument parallelism:
  10,000 instruments across 64 partitions
  Each partition on dedicated hardware
  Core pinning: Thread for AAPL always runs on core 4 (no context switches)`} />
          </section>

          <section>
            <h3>4. Pre-Trade Risk Engine: Sub-Microsecond Checks</h3>
            <p>Shared memory allows non-blocking, sub-100ns checks across gateway threads.</p>
            <ul>
              <li><strong>Fat-Finger Detection</strong>: if order.price &gt; 2× last_traded_price → REJECT</li>
              <li><strong>Position Limit</strong>: net exposure tracker updated on every fill, validated on new orders</li>
              <li><strong>Order Rate Throttle</strong>: token bucket per firm to prevent DDoS spikes</li>
              <li><strong>Self-Trade Prevention (STP)</strong>: automatically skips or cancels matched same-firm orders</li>
              <li><strong>Kill Switch</strong>: operational switch to halt all trading for an individual firm</li>
            </ul>
          </section>

          <section>
            <h3>5. Deterministic Order Book Recovery</h3>
            <p>If the engine crashes, we reboot from the last snapshot and replay the sequenced WAL. Pure in-memory replay hits up to 10M events/second.</p>
            <CodeBlock language="text" code={`Matching engine crashes at 10:30:15 AM. How to recover?

1. Sequencer WAL contains: every order, cancel, and amend event with seq_num
   WAL persisted to local NVMe SSD + replicated to standby server.

2. Recovery process:
   a. Start fresh matching engine with empty order books
   b. Replay ALL events from WAL starting from market open (9:30:00 AM)
   c. Each event replayed in strict seq_num order
   d. Same events → same state (deterministic guarantee)
   e. Order book fully reconstructed to exact pre-crash state

3. Recovery time:
   1 hour of events ≈ 3.6M events (at 1K/sec per instrument)
   Replay speed: 10M events/sec (pure in-memory, no I/O, no network)
   Recovery time: < 1 second

4. Gap detection:
   After recovery, matching engine announces its last processed seq_num.
   If any client's last seen seq_num > engine's → client detects gap → reconnects.

5. Snapshot optimization:
   Periodically (every 5 minutes): snapshot entire order book state to disk.
   On recovery: load snapshot + replay only events SINCE snapshot.
   Reduces replay from 6.5 hours (full day) to < 5 minutes of events.`} />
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
            <h3>FIX Protocol (Institutional / Algo)</h3>
            <p>The standard protocol for low-latency institutional trading. Text-tag value pairs parsed at the gateway, or optimized via Simple Binary Encoding (SBE).</p>
            <CodeBlock language="text" code={`FIX 4.4 / 5.0 — ASCII tag-value protocol; SBE binary encoding for sub-millisecond communication.
  New Order: MsgType=D, ClOrdID, Symbol, Side, OrdType, Price, OrderQty, TimeInForce
  Cancel: MsgType=F, OrigClOrdID
  Execution Report: MsgType=8, ExecType=0 (New), F (Fill), 4 (Cancelled), 8 (Rejected)`} />
          </section>

          <section>
            <h3>REST/WebSocket (Retail)</h3>
            <p>Gateways transform JSON/HTTP requests into the internal binary format before sending to the sequencer.</p>
            <CodeBlock language="http" code={`POST /api/v1/orders
{ "instrument": "AAPL", "side": "buy", "type": "limit", "price": 150.10, "quantity": 100 }
→ 201 { "order_id": "ord-uuid", "status": "new", "seq_num": 4523781 }

DELETE /api/v1/orders/{order_id}
→ 200 { "status": "cancelled", "remaining_qty": 50 }

GET /api/v1/orderbook/AAPL?depth=10
→ { "bids": [...], "asks": [...], "last_trade": {"price":150.10,"qty":100} }`} />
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
            <h3>1. In-Memory Order Book (per instrument, hot path)</h3>
            <p>Must be fully pre-allocated to avoid Garbage Collection (GC) pauses or memory allocation overhead on the hot path.</p>
            <CodeBlock language="text" code={`OrderBook {
  bids: TreeMap<PriceTicks, DoublyLinkedList<Order>>   // price DESC
  asks: TreeMap<PriceTicks, DoublyLinkedList<Order>>    // price ASC
  best_bid / best_ask: PriceTicks   // cached
  orders: HashMap<OrderId, NodePointer>   // O(1) cancel
  stop_buys / stop_sells: TreeMap<TriggerPrice, List<StopOrder>>
  last_trade_price: PriceTicks
  state: ENUM(pre_open, auction, continuous, halted, closed)
}

Order {
  order_id: UUID, firm_id: String, side: BUY | SELL
  price: PriceTicks (integer, e.g. 15010 = $150.10)
  remaining_qty: int, original_qty: int
  time_in_force: DAY | GTC | IOC | FOK
  seq_num: long, timestamp_ns: long
}`} />
          </section>

          <section>
            <h3>2. PostgreSQL: Durable Store (async write-behind)</h3>
            <p>PostgreSQL partitions the trades and orders tables daily to handle high-write volumes without index fragmentation.</p>
            <CodeBlock language="sql" code={`CREATE TABLE orders (
    order_id UUID PRIMARY KEY, instrument VARCHAR(10),
    firm_id VARCHAR(20), side ENUM('buy','sell'),
    order_type ENUM('limit','market','stop','stop_limit','ioc','fok'),
    price BIGINT, original_qty INT, filled_qty INT,
    status ENUM('new','partial','filled','cancelled','expired','rejected'),
    seq_num BIGINT UNIQUE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL
) PARTITION BY RANGE (created_at);

CREATE TABLE trades (
    trade_id UUID PRIMARY KEY, order_id_buy UUID NOT NULL, order_id_sell UUID NOT NULL,
    instrument VARCHAR(10), price BIGINT, quantity INT,
    seq_num BIGINT UNIQUE NOT NULL, created_at TIMESTAMPTZ NOT NULL
) PARTITION BY RANGE (created_at);`} />
          </section>

          <section>
            <h3>3. Shared Memory: Risk Engine State</h3>
            <p>Ensures Gateway threads access current position thresholds in lock-free, sub-100ns operations.</p>
            <CodeBlock language="cpp" code={`struct FirmRiskState {
  char firm_id[20];
  std::atomic<long> position[10000];     // net shares per instrument (+buy, -sell)
  std::atomic<long> order_count_window;  // order counter in current second
  std::atomic<bool> kill_switch;         // emergency halt flag
  long max_position;                      // configured net threshold
  int max_order_rate;                     // max orders/sec limit
};
// Shared memory segment mapped across all Gateway process memory layouts.
// Updated on every fill (atomic add). Checked on new orders (atomic read).`} />
          </section>

          <section>
            <h3>4. Kafka: Async Downstream Fan-out</h3>
            <p>Used strictly for non-blocking downstream processes. Kafka is never on the critical transaction path.</p>
            <CodeBlock language="text" code={`Topic: market-data-raw       (raw order book changes, trades — analytics)
Topic: trade-reports         (executed fills — clearing, settlement, drop copy)
Topic: audit-trail           (comprehensive event records — SEC Rule 613 compliance)
  Retention: 7 years. Tiered storage: recent in Kafka, archived in S3.`} />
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
          <ContentTable headers={["Concern", "Solution"]} rows={faultToleranceRows} />

          <section>
            <h3>Specific recovery detail: Deterministic Replay Guarantee</h3>
            <p>Why deterministic replay is non-negotiable:</p>
            <ul>
              <li><strong>Regulatory requirement</strong>: Exchanges must prove any historical state can be reconstructed.</li>
              <li><strong>Audit auditability</strong>: "What was the exact order book state at 10:15:23.456789 AM?" can be resolved by replaying the WAL to that exact seq_num.</li>
              <li>SEC Rule 613 (Consolidated Audit Trail) strictly mandates this functionality.</li>
            </ul>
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
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Lead with the latency requirement: order-to-ACK in single-digit microseconds — this dictates single-threaded, lock-free architecture.</li>
              <li>Walk through the sequencer: gateway → pre-trade risk checks → single-threaded matching engine → WAL append → ACK to client.</li>
              <li>Explain price-time priority matching: best price first, then FIFO at each level — implemented as a sorted book per instrument.</li>
              <li>Cover the WAL as the source of truth: every event gets a monotonic seq_num for deterministic replay and regulatory audit (SEC CAT).</li>
              <li>Mention why Kafka is wrong for the hot path (2-5 ms p99) but right for async downstream market data and clearing feeds.</li>
              <li>Discuss pre-trade risk gates (15c3-5): max order size, fat-finger collars, and self-trade prevention before the order hits the book.</li>
              <li>Common pitfall: multi-threaded matching with locks — cancel/fill race conditions produce ambiguous state that regulators cannot reconstruct.</li>
            </ul>
          </section>
          <section>
            <h3>1. Regulatory Compliance</h3>
            <ul>
              <li><strong>SEC Rule 613 (CAT)</strong>: Every single event must be logged with nanosecond timestamping, participant credentials, and absolute sequence numbers.</li>
              <li><strong>Reg NMS</strong>: Quotations must be routed to the exchange displaying the National Best Bid/Offer (NBBO) or rejected/routed away.</li>
              <li><strong>MiFID II (EU)</strong>: Enforces strict clock synchronization to 100μs granularity across all servers.</li>
              <li><strong>Market Access Rule (15c3-5)</strong>: Brokers must have financial and regulatory pre-trade risk gates in place before orders reach the book.</li>
            </ul>
          </section>

          <section>
            <h3>2. Co-Location and Fairness</h3>
            <p>High-Frequency Trading (HFT) firms co-locate their servers inside the exchange’s physical data center (e.g., Mahwah for NYSE). The exchange provides <strong>equal-length fiber cables</strong> to all racks to neutralize the physical speed-of-light advantage. Some venues (like IEX) introduce a 350-microsecond coiled fiber "speed bump" to neutralize latency arbitrage.</p>
          </section>

          <section>
            <h3>3. Dark Pools</h3>
            <p>Off-exchange venues with zero pre-trade transparency. Matching operates via a midpoint priority model (matching bids and asks at the mid of the public NBBO) to prevent market impact for massive block trades.</p>
          </section>

          <section>
            <h3>4. Multi-Asset Class Support</h3>
            <p>Equities run on standard Price-Time priority. Options include expiry, strike price, put/call tags, and complex multi-leg combinations. Futures require real-time margin adjustments and daily mark-to-market. The infrastructure keeps gateways and sequencers uniform, but runs dedicated, specialized matching logic containers per asset class.</p>
          </section>

          <section>
            <h3>5. Market Making and Liquidity Programs</h3>
            <p>Designated Market Makers (DMMs) receive trading fee rebates (~$0.002 per share) in exchange for maintaining continuous, two-sided bid/ask quotes within spread limits. Takers pay a fee (~$0.003 per share) to offset this rebate.</p>
          </section>

          <section>
            <h3>6. Monitoring & Alerting</h3>
            <p>Systems continuously track latency percentiles (p50, p99, p99.99) for order-to-ACK times. CPU core usage is pinned and kept under 30% to prevent dynamic frequency/thermal throttling, which would introduce microsecond jitter.</p>
          </section>

          <section>
            <h3>7. End-of-Day and Corporate Actions</h3>
            <p>At 4:00 PM, all resting DAY orders are systematically cancelled. overnight corporate actions (stock splits, ex-dividend price reductions) are processed while matching engines are offline between the closing and opening auctions.</p>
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
            <h3>1. The LMAX Disruptor Pattern</h3>
            <p>The industry benchmark for trading architecture. Rather than multi-threaded queues with locks, LMAX utilizes a lock-free, single-threaded consumer spinning over a pre-allocated ring buffer.</p>
            <CodeBlock language="text" code={`Pre-allocated ring buffer: Circular array of size 2^N (allows fast bitwise masking)
  Slot index = seq_num & (buffer_size - 1)  // Bitwise masking instead of modulo

Consumer features:
  - Cache-line padding: prevents false sharing between thread cores
  - Zero-allocation hot path: pre-instantiated event objects, no runtime GC
  - Busy-spin wait: never yields to the OS scheduler, avoiding context switch lag
  - sub-1μs delivery time in Java/C++`} />
          </section>

          <section>
            <h3>2. Why Not Kafka for Order Sequencing?</h3>
            <p>Kafka is designed for high throughput and durability, but its 2-5ms p99 latency profile is thousands of times too slow for a matching engine critical path requiring &lt;10μs bounds.</p>
            <CodeBlock language="text" code={`Kafka Jitter Sources:
  1. TCP round-trip and broker batching delay.
  2. ISR (in-sync replicas) sync acknowledgments over WAN.
  3. OS page cache flush cycles causing microsecond stalls.

Strategy: Use custom Sequencer with NVMe storage for hot path. Use Kafka only for async downstream.`} />
          </section>

          <section>
            <h3>3. Circuit Breakers: LULD Mechanics</h3>
            <p>A rogue algorithm or flash crash can wipe out billions. Limit Up-Limit Down (LULD) price bands protect market stability.</p>
            <CodeBlock language="python" code={`def after_trade(trade):
    # Band width: e.g. 5% for large-cap stocks
    upper_band = reference_price * (1 + band_width)
    lower_band = reference_price * (1 - band_width)
    
    if trade.price > upper_band or trade.price < lower_band:
        set_instrument_state(LIMIT_STATE)
        start_timer(15_seconds) # Halt if no clearance in 15 seconds

def on_timer_expire():
    if still_in_limit_state:
        set_instrument_state(HALTED)
        start_timer(5_minutes) # 5-minute cooling-off halt`} />
          </section>

          <section>
            <h3>4. Market Order Edge Case: Sweeping the Book</h3>
            <p>A thin order book combined with an aggressive market order can lead to disastrous execution prices (e.g. paying $200/share instead of $150).</p>
            <ul>
              <li><strong>Market Order Collar</strong>: Execution halts if the filled price deviates by more than 5% from the NBBO midpoint.</li>
              <li><strong>Synthetic Limit Conversion</strong>: The exchange converts market orders internally to aggressive limit orders capped at the collar boundary.</li>
              <li><strong>Notional Value Cap</strong>: Restricts market orders exceeding $1M, requiring explicit limit parameters.</li>
            </ul>
          </section>

          <section>
            <h3>5. Order Cancel and Amend Race Conditions</h3>
            <p>In a multi-threaded system, an incoming Cancel request and a matching execution Fill trigger complex race conditions. Single-threaded serialization resolves this cleanly.</p>
            <CodeBlock language="text" code={`Race 1: Cancel arrives while Fill is executing
  - Because sequencer enforces seq_num total ordering, whichever event receives the seq_num first wins.
  - If Fill seq_num < Cancel seq_num: order is matched, and Cancel gets a NACK (too late to cancel).
  - If Cancel seq_num < Fill seq_num: order is canceled, and incoming trade matches against the next level.

Amend Price:
  - Amending price always results in: Cancel old order + insert new order at new price.
  - This loses time priority.
  - Amending quantity down maintains the existing queue priority.`} />
          </section>

          <section>
            <h3>6. Self-Trade Prevention (STP) Modes</h3>
            <p>Algorithmic firms have hundreds of bots crossing bids/asks. Matching same-firm orders represents illegal wash trading.</p>
            <ul>
              <li><strong>Cancel Newest (CN)</strong>: The incoming order is instantly cancelled.</li>
              <li><strong>Cancel Oldest (CO)</strong>: The resting order in the book is cancelled.</li>
              <li><strong>Decrement and Cancel (DC)</strong>: Reduces both order quantities by the overlapping size, preserving priority on the remainder.</li>
            </ul>
          </section>

          <section>
            <h3>7. Market Data Distribution: Multicast UDP vs TCP</h3>
            <p>Distributing 5M updates/second to 10K clients requires optimized network routing.</p>
            <CodeBlock language="text" code={`TCP Unicast:
  5M updates × 10,000 clients = 50B packets/sec (overwhelming, doesn't scale).

Multicast UDP:
  - Exchange publishes 1 packet to a multicast group (e.g. 224.1.1.1 per partition).
  - Network switches replicate the packet at the hardware layer.
  - Clients detect gaps using sequential ITCH/SBE message numbers.
  - Missed packets are recovered out-of-band via TCP retransmission servers.`} />
          </section>

          <section>
            <h3>8. Why Java/C++ (Not Go/Rust/Python) for the Engine</h3>
            <ul>
              <li><strong>Python</strong>: GIL + dynamic memory allocation + interpreter overhead makes it ~1000x too slow.</li>
              <li><strong>Go</strong>: Mandatory Garbage Collector pauses (even if sub-500μs) introduce unacceptable tail-latency jitter.</li>
              <li><strong>Rust</strong>: Offers microsecond speed and memory safety, but suffers from a smaller pool of battle-tested financial libraries and HFT engineering talent.</li>
              <li><strong>C++</strong>: The absolute standard. Provides kernel bypass (DPDK, Solarflare OpenOnload), manual struct cache alignment, and placement-new memory pools.</li>
              <li><strong>Java</strong>: Utilized in custom environments (LMAX) with the Zing/Graal VM, off-heap buffers, and zero-allocation codebases to eliminate GC pauses entirely.</li>
            </ul>
          </section>

          <section>
            <h3>9. Clearing and Settlement: T+1</h3>
            <p>Clearing aggregates all executed trades from Kafka asynchronously, calculating net settlement positions at the end of the day. Because clearing occurs overnight, it resides entirely outside the microsecond critical path.</p>
          </section>

          <section>
            <h3>10. Order Book Data Structure: TreeMap vs Array</h3>
            <ul>
              <li><strong>TreeMap (Red-Black Tree)</strong>: Offers O(log P) inserts for new price levels. Poor L1/L2 cache locality due to pointer chasing. Best for general instruments.</li>
              <li><strong>Direct Array</strong>: Direct index mapping (\`Array[price_in_cents]\`). Provides absolute O(1) performance and contiguous cache alignment, but wastes gigabytes of memory on sparse order books.</li>
            </ul>
          </section>

          <section>
            <h3>11. Storage Choice: NVMe WAL vs BBRAM vs PMEM</h3>
            <CodeBlock language="text" code={`SATA SSD fsync: 50-200 μs (Unusable).
NVMe SSD fsync: 5-20 μs (Intel Optane: 7-10 μs) — Good baseline.
Battery-Backed RAM (BBRAM): 0.1-0.5 μs (Ideal, ultra-low latency, expensive).`} />
          </section>
        </div>
      ),
    },
  ],
};
