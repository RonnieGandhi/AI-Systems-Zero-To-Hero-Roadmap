import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, orderFlowSequenceAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";

const orderBook = `
Order Book (AAPL): Price-Time Priority

      BUY (Bids)                          SELL (Asks)
Price    Qty    Time                 Price    Qty    Time
$150.10  100    09:30:01.001        $150.15  200    09:30:01.002
$150.10  50     09:30:01.005        $150.20  300    09:30:01.003
$150.05  200    09:30:01.003        $150.25  100    09:30:01.001
$150.00  500    09:30:00.999

New SELL order: 120 shares @ $150.10

1. Match best bid ($150.10)
2. FIFO: 100 shares @ 09:30:01.001 matched
3. Remaining 20 shares match next at $150.10 (09:30:01.005)
4. Result: 2 trades (100@150.10, 20@150.10)
`;

export const content: ProblemContent = {
  slug: "76-stock-exchange-matching-engine",
  category: "fintech",
  title: "Design a Stock Exchange Matching Engine",
  order: 76,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Order Matching</strong>: Price-time priority (FIFO within same price).</li>
          <li><strong>Order Types</strong>: Limit, Market, Stop, stop-limit, IOC (Immediate-or-Cancel), FOK (Fill-or-Kill), GTC (Good-Till-Cancelled).</li>
          <li><strong>Order Book</strong>: Real-time bids and asks per instrument.</li>
          <li><strong>Trade Execution</strong>: Execute matched orders and generate trade records.</li>
          <li><strong>Market Data</strong>: Publish real-time L1 (BBO), L2 (depth), and L3 (full order book).</li>
          <li><strong>Pre-trade Risk</strong>: Position limits, fat-finger checks, and order rate limits.</li>
          <li><strong>Auctions</strong>: Opening/closing batch matching to discover clearing prices.</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Ultra-Low Latency</strong>: &lt; 10 microseconds end-to-end (Order-to-Ack).</li>
          <li><strong>Deterministic</strong>: Same input sequence always produces same output (for regulatory replay).</li>
          <li><strong>High Throughput</strong>: 1M+ orders/sec across the cluster.</li>
          <li><strong>Fairness</strong>: Strict FIFO for co-located participants.</li>
          <li><strong>Durability</strong>: Every order/trade persisted to WAL before ACK.</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Metric", "Value"]}
            rows={[
              { "Metric": "Instruments", "Value": "10,000" },
              { "Metric": "Peak Orders / sec", "Value": "1M" },
              { "Metric": "Peak Market Data Updates / sec", "Value": "5M" },
              { "Metric": "WAL Throughput", "Value": "200 MB/sec" },
              { "Metric": "Daily Trade Records", "Value": "500M" },
            ]}
          />
          <CodeBlock language="text" code={`Latency Budget (< 10μs):
  FIX Parse + Normalize: 1-2 μs
  Risk Checks (Shared Memory): 0.5 μs
  Sequencer (NVMe WAL): 1-2 μs
  Matching (Disruptor): 0.5-1 μs
  Exec Report + FIX Send: 2-3 μs`} />
        </div>
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <AsciiDiagram diagram={architectureAscii} />
          <p>The core engine uses a <strong>Sequencer-Matching</strong> architecture. Gateways normalize traffic, a Sequencer ensures total ordering, and partitioned Matching Engines process orders in single-threaded event loops.</p>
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
            <h3>1. Pre-Trade Risk Engine ⭐</h3>
            <p>Runs sub-microsecond checks in shared memory before the sequencer.</p>
            <ul>
              <li><strong>Fat-Finger</strong>: Price &gt; 2x last trade or Qty &gt; limit.</li>
              <li><strong>Position Limits</strong>: Net exposure per firm/instrument.</li>
              <li><strong>Order Rate Throttle</strong>: Token bucket (e.g., 5K orders/sec per firm).</li>
              <li><strong>Kill Switch</strong>: Instant firm-wide halt capability.</li>
            </ul>
          </section>

          <section>
            <h3>2. Sequencer & WAL ⭐</h3>
            <p>Assigns a monotonic <code>seq_num</code> and writes to NVMe SSD (e.g., Intel Optane) for durability.</p>
            <ul>
              <li><strong>Determinism</strong>: Replaying the WAL from a snapshot rebuilds the exact order book state in &lt; 1 second.</li>
              <li><strong>Replication</strong>: Synchronous or bounded-async replication to a hot standby.</li>
            </ul>
          </section>

          <section>
            <h3>3. Matching Engine (LMAX Disruptor) ⭐</h3>
            <p>Single-threaded processing per instrument partition to avoid lock contention.</p>
            <CodeBlock language="text" code={orderBook} />
            <CodeBlock language="text" code={`Order Book Structures:
  Bids: TreeMap<Price, LinkedList<Order>> (Sorted by Price DESC)
  Asks: TreeMap<Price, LinkedList<Order>> (Sorted by Price ASC)
  Order Map: HashMap<OrderId, Pointer> (O(1) Cancel/Amend)`} />
          </section>

          <section>
            <h3>4. Time-in-Force (TIF) Handling</h3>
            <ul>
              <li><strong>IOC (Immediate-or-Cancel)</strong>: Fill what you can now, cancel the rest.</li>
              <li><strong>FOK (Fill-or-Kill)</strong>: Fill the entire order now, or cancel everything.</li>
              <li><strong>DAY</strong>: Resting order expires at market close.</li>
              <li><strong>GTC (Good-Till-Cancelled)</strong>: Persists across days.</li>
            </ul>
          </section>

          <section>
            <h3>5. Market Data: Multicast UDP</h3>
            <p>Low-latency feeds (L1/L2/L3) broadcast via UDP. Reliability via sequence numbers and retransmission servers.</p>
          </section>

          <section>
            <h3>6. Surveillance & Compliance</h3>
            <p>Async systems consume the <strong>Audit Trail</strong> from Kafka to detect patterns like Spoofing, Layering, and Wash Trading.</p>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs & Deep Dives",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Single-Threaded vs. Multi-Threaded</h3>
            <p>Single-threaded matching on pinned cores achieves 3-10x better performance than lock-based concurrent designs due to zero lock overhead and 99%+ CPU cache hit rates.</p>
          </section>

          <section>
            <h3>NVMe vs. BBRAM for WAL</h3>
            <p>NVMe (10μs) is common; Battery-Backed RAM (0.1μs) is for ultra-low-latency venues. The choice is a trade-off between cost and the nanosecond arms race.</p>
          </section>

          <section>
            <h3>Race Condition: Cancel-on-Disconnect (CoD) ⭐</h3>
            <p>If a firm's connection drops, CoD triggers a mass-cancel of all resting orders within milliseconds to prevent execution at stale prices while the firm's algos are offline.</p>
          </section>

          <section>
            <h3>Opening/Closing Auctions</h3>
            <p>Uses a clearing price algorithm that maximizes matched volume while minimizing imbalance. This concentrates liquidity and provides fair price discovery.</p>
          </section>
        </div>
      ),
    },
  ],
};
