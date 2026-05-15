import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "Instruments", value: "10,000" },
  { metric: "Orders / sec (peak)", value: "1M across all instruments" },
  { metric: "Orders per instrument / sec", value: "100 avg, 10K for hot stocks" },
  { metric: "Trades / sec", value: "100K" },
  { metric: "Cancels / sec", value: "500K" },
  { metric: "Order book depth", value: "~1,000 price levels per side" },
  { metric: "Market data updates / sec", value: "5M" },
  { metric: "WAL write throughput", value: "1M events/sec Ã— ~200 bytes = 200 MB/sec" },
  { metric: "Daily trade records", value: "~500M" },
];

const latencyBudgetRows = [
  { step: "FIX parse + normalize", latency: "~1-2 Î¼s" },
  { step: "Risk checks (shared memory)", latency: "~0.5 Î¼s" },
  { step: "Sequencer (assign + NVMe WAL write)", latency: "~1-2 Î¼s" },
  { step: "Ring buffer publish + consume", latency: "~0.1 Î¼s" },
  { step: "Matching engine (lookup + match)", latency: "~0.5-1 Î¼s" },
  { step: "Execution report publish", latency: "~0.5-1 Î¼s" },
  { step: "FIX response serialize + send", latency: "~1-2 Î¼s" },
  { step: "Total", latency: "~5-9 Î¼s" },
];

const faultToleranceRows = [
  { concern: "Matching engine crash", solution: "Replay from sequencer WAL; rebuild order book deterministically; recovery < 1 second" },
  { concern: "Sequencer failure", solution: "Hot standby with replicated WAL; automatic failover in < 1 sec" },
  { concern: "Network partition", solution: "Reject orders during partition â€” CP, not AP" },
  { concern: "Duplicate orders", solution: "Seq_num dedup; each order processed exactly once" },
  { concern: "Split-brain", solution: "Fencing token: new sequencer epoch_id embedded in seq_num" },
  { concern: "Algo gone rogue", solution: "Kill switch per firm; circuit breaker per instrument (LULD); order rate throttle" },
];

export const content: ProblemContent = {
  slug: "77-stock-exchange-matching-engine",
  title: "Design a Stock Exchange Matching Engine",
  order: 77,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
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
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>Ultra-Low Latency</strong>: Order-to-acknowledgement in &lt; 10 microseconds</li>
          <li><strong>Deterministic</strong>: Same input sequence always produces same output (for regulatory replay)</li>
          <li><strong>Throughput</strong>: 1M+ orders/sec across all instruments; 10K+/sec per hot instrument</li>
          <li><strong>Fairness</strong>: Strict price-time priority (FIFO at each price level)</li>
          <li><strong>Durability</strong>: Every order and trade persisted to WAL before acknowledgement</li>
          <li><strong>Availability</strong>: 99.99% during market hours (9:30 AM â€“ 4:00 PM ET)</li>
          <li><strong>Consistency</strong>: No phantom fills, no double fills, no lost orders</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "âŠž",
      content: (
        <ContentTable headers={["Metric", "Value"]} rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "â¬¡",
      content: (
        <div className="stack-md">
          <AsciiDiagram diagram={architectureAscii} />

          <section>
            <h3>Critical Path Latency Budget</h3>
            <ContentTable headers={["Step", "Latency"]} rows={latencyBudgetRows} />
          </section>

          <section>
            <h3>Order-to-Trade Flow</h3>
            <CodeBlock language="text" code={`Client â†’ FIX Gateway â†’ Pre-Trade Risk Engine â†’ Sequencer (WAL + seq_num)
  â†’ Ring Buffer â†’ Matching Engine (price-time priority) â†’ Order Book
  â†’ Execution Report â†’ FIX Response â†’ Client`} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "â‡Œ",
      content: (
        <div className="stack-md">
          <section>
            <h3>Matching Algorithm â€” Price-Time Priority</h3>
            <CodeBlock language="text" code={`Order Book for AAPL:
BUY (Bids)                          SELL (Asks)
Price    Qty    Time                 Price    Qty    Time
$150.10  100    09:30:01.001        $150.15  200    09:30:01.002
$150.10  50     09:30:01.005        $150.20  300    09:30:01.003

Data structure:
  Bids: sorted map (price DESC â†’ doubly-linked list of orders FIFO)
  Asks: sorted map (price ASC â†’ doubly-linked list of orders FIFO)
  orders: HashMap<OrderId, pointer-to-node-in-linked-list>
  
  Cancel by order_id: O(1) â€” critical since algos cancel 90% of orders`} />
          </section>

          <section>
            <h3>Sequencer â€” Total Ordering of Events</h3>
            <CodeBlock language="text" code={`Why total ordering? Fairness. The order that arrives first MUST be processed first.

Implementation:
  All gateways â†’ Sequencer (single thread, single machine per partition)
  For each incoming order: 77 Assign seq_num = atomic_counter++
    2. Write {seq_num, order_data} to WAL on local NVMe SSD (~1Î¼s)
    3. Replicate WAL entry to hot standby
    4. Publish to ring buffer for matching engine consumption

Throughput: ~10M seq assignments/sec
Latency: ~1-2 Î¼s per assignment`} />
          </section>

          <section>
            <h3>Why Single-Threaded Matching (Not Multi-Threaded)</h3>
            <CodeBlock language="text" code={`1. No locking overhead: Single-threaded = zero lock contention
2. Deterministic replay: Same input â†’ same output, always
3. CPU cache efficiency: Hot order book data fits in L1/L2 cache
4. Good enough throughput: Single core processes 500K+ ops/sec per instrument

Per-instrument parallelism:
  10,000 instruments across 64 partitions
  Each partition on dedicated hardware
  Core pinning: Thread for AAPL always runs on core 4 (no context switches)`} />
          </section>

          <section>
            <h3>Pre-Trade Risk Engine â€” Sub-Microsecond Checks</h3>
            <ul>
              <li><strong>Fat-Finger Detection</strong>: if order.price &gt; 2Ã— last_traded_price â†’ REJECT</li>
              <li><strong>Position Limit</strong>: per-firm per-instrument position counter in shared memory</li>
              <li><strong>Order Rate Throttle</strong>: Token bucket per (firm_id, instrument_id)</li>
              <li><strong>Self-Trade Prevention (STP)</strong>: Same firm can't trade with itself</li>
              <li><strong>Kill Switch</strong>: Ops can instantly disable a firm â€” all orders rejected</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "APIs",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>FIX Protocol (Institutional / Algo)</h3>
            <CodeBlock language="text" code={`FIX 4.4 / 5.0 â€” Binary protocol for sub-millisecond communication.
  New Order: MsgType=D, ClOrdID, Symbol, Side, OrdType, Price, OrderQty, TimeInForce
  Cancel: MsgType=F, OrigClOrdID
  Execution Report: MsgType=8, ExecType=0 (New), F (Fill), 4 (Cancelled), 8 (Rejected)`} />
          </section>

          <section>
            <h3>REST/WebSocket (Retail)</h3>
            <CodeBlock language="http" code={`POST /api/v1/orders
{ "instrument": "AAPL", "side": "buy", "type": "limit", "price": 150.10, "quantity": 100 }
â†’ 201 { "order_id": "ord-uuid", "status": "new", "seq_num": 4523781 }

DELETE /api/v1/orders/{order_id}
â†’ 200 { "status": "cancelled", "remaining_qty": 50 }

GET /api/v1/orderbook/AAPL?depth=10
â†’ { "bids": [...], "asks": [...], "last_trade": {"price":150.10,"qty":100} }`} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "â—«",
      content: (
        <div className="stack-md">
          <section>
            <h3>In-Memory Order Book (per instrument, hot path)</h3>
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
            <h3>PostgreSQL â€” Durable Store (async write-behind)</h3>
            <CodeBlock language="sql" code={`CREATE TABLE orders (
    order_id UUID PRIMARY KEY, instrument VARCHAR(10),
    firm_id VARCHAR(20), side ENUM('buy','sell'),
    order_type ENUM('limit','market','stop','stop_limit','ioc','fok'),
    price BIGINT, original_qty INT, filled_qty INT,
    status ENUM('new','partial','filled','cancelled','expired','rejected'),
    seq_num BIGINT UNIQUE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL
) PARTITION BY RANGE (created_at);`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "â›¨",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Concern", "Solution"]} rows={faultToleranceRows} />

          <section>
            <h3>Deterministic Order Book Recovery</h3>
            <CodeBlock language="text" code={`1. Sequencer WAL contains every order, cancel, amend event with seq_num
2. Recovery: start fresh matching engine, replay ALL events from WAL
3. Same events â†’ same state (deterministic guarantee)
4. Recovery time: 1 hour of events â‰ˆ 3.6M events â†’ replayed in < 1 second
5. Periodic snapshot (every 5 min): reduce replay from 6.5 hours to < 5 min

Why deterministic replay is non-negotiable:
  SEC Rule 613 (Consolidated Audit Trail) mandates this capability.
  Audit question: "What was the order book state at 10:15:23.456789 AM?"
  Answer: replay WAL to that exact seq_num â†’ exact state reproduced.`} />
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "â—Ž",
      content: (
        <div className="stack-md">
          <section>
            <h3>LMAX Disruptor Pattern</h3>
            <CodeBlock language="text" code={`The gold standard for exchange matching engines.
Single-threaded event processing with lock-free ring buffer.

Ring buffer: pre-allocated circular array (power of 2 size)
  Producer (sequencer): writes events to next slot
  Consumer (matching engine): reads events in order, spins on sequence counter
  No allocation, no GC, no locks, no system calls

LMAX achieves: 6M transactions/sec with < 1 microsecond latency.`} />
          </section>

          <section>
            <h3>Market Data Distribution â€” Multicast vs Kafka</h3>
            <CodeBlock language="text" code={`Multicast UDP (what real exchanges use):
  One copy per update to multicast group address
  Network switches replicate to all subscribers
  Reliability: sequence numbers + retransmission server + snapshot service
  
Kafka for async downstream (analytics, compliance, drop copy).
Both running in parallel.`} />
          </section>

          <section>
            <h3>Circuit Breakers â€” Market Halts</h3>
            <CodeBlock language="text" code={`Market-wide (SEC-mandated):
  Level 1: S&P 500 drops 7% â†’ 15-min halt
  Level 2: S&P 500 drops 13% â†’ 15-min halt
  Level 3: S&P 500 drops 20% â†’ market closed for day

Per-instrument LULD (Limit Up-Limit Down):
  Price bands calculated every 5 min (5% for large-cap, 10% for small-cap)
  If trade outside bands â†’ Limit State â†’ 15 sec â†’ 5-min halt â†’ reopen with auction`} />
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Deep Dive: Engineering Trade-offs",
      icon: "â‡†",
      content: (
        <div className="stack-md">
          <section>
            <h3>Why Not Kafka for Order Sequencing?</h3>
            <CodeBlock language="text" code={`Kafka latency: 2-5 ms per message (99th percentile)
Exchange requirement: < 10 microseconds
Kafka is 500-5000Ã— too slow for the matching hot path.

Where Kafka IS used:
  - Trade reporting to clearing house (async, 100ms OK)
  - Market data distribution to analytics (async, seconds OK)
  - Regulatory audit trail (async, minutes OK)
  - NOT in the order-to-match critical path`} />
          </section>

          <section>
            <h3>Market Order Edge Case â€” Sweeping the Book</h3>
            <CodeBlock language="text" code={`Protection mechanisms:
1. Market order price collar: Stop execution at 5% from mid
2. Synthetic limit: Convert market order to limit at 5% above mid
3. Maximum notional value per market order
4. Minimum book depth requirement for market orders`} />
          </section>

          <section>
            <h3>Order Book Data Structure Trade-offs</h3>
            <CodeBlock language="text" code={`TreeMap: O(log P) insert at new price, O(1) best price with cached pointer
  âœ“ Handles arbitrary price levels
  âœ— Poor cache locality (pointer-heavy)

Array indexed by price: O(1) everything with cached best pointer
  âœ“ Excellent cache locality
  âœ— Wastes memory for sparse price ranges

Recommended: TreeMap for general case. Array for hot instruments (AAPL).`} />
          </section>
        </div>
      ),
    },
  ],
};
