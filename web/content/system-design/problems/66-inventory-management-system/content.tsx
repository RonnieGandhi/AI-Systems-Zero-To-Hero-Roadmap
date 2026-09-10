import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";

const capacityRows = [
  { metric: "Total SKUs", calculation: "Given (assumption documented in value)", value: "100M" },
  { metric: "Warehouses / fulfillment centers", calculation: "Given (assumption documented in value)", value: "1,000" },
  { metric: "SKU-warehouse combinations", calculation: "Given", value: "~500M (not every SKU in every warehouse)" },
  { metric: "Stock check queries / sec", calculation: "From Stock check queries / day ÷ 86400 (+ peak factor in value)", value: "200K (product page views trigger stock check)" },
  { metric: "Reservation requests / sec", calculation: "From Reservation requests / day ÷ 86400 (+ peak factor in value)", value: "10K (add to cart / checkout)" },
  { metric: "Confirmed decrements / sec", calculation: "From Confirmed decrements / day ÷ 86400 (+ peak factor in value)", value: "5K (orders placed)" },
  { metric: "Flash sale peak", calculation: "Given (peak load assumption)", value: "500K stock ops/sec for hot SKUs" },
  { metric: "Stock record size", calculation: "Given", value: "~200 bytes" },
  { metric: "Total data", calculation: "500M × 200B", value: "100 GB" },
];

const checkStockApi = `GET /api/v1/inventory/{sku_id}/stock?warehouse_id=WH-NYC
Response: 200 OK
{
  "sku_id": "SKU-123",
  "warehouse_id": "WH-NYC",
  "available": 50,
  "reserved": 5,
  "sellable": 45,
  "low_stock": false,
  "reorder_point": 10
}`;

const reserveStockApi = `POST /api/v1/inventory/reserve
Idempotency-Key: "order-uuid-abc"
{
  "items": [
    {"sku_id": "SKU-123", "quantity": 2, "warehouse_id": "WH-NYC"}
  ],
  "ttl_seconds": 600,
  "user_id": "user-uuid"
}
Response: 200 OK
{
  "reservation_id": "res-uuid",
  "status": "reserved",
  "expires_at": "2026-03-14T11:10:00Z",
  "items": [{"sku_id": "SKU-123", "reserved_qty": 2, "warehouse_id": "WH-NYC"}]
}`;

const confirmReservationApi = `POST /api/v1/inventory/confirm
{
  "reservation_id": "res-uuid",
  "order_id": "order-uuid"
}
Response: 200 OK
{ "status": "confirmed" }`;

const bulkUpdateApi = `POST /api/v1/inventory/bulk-update
{
  "warehouse_id": "WH-NYC",
  "updates": [
    {"sku_id": "SKU-123", "available": 200, "reason": "supplier_shipment"},
    {"sku_id": "SKU-456", "available": 0, "reason": "discontinued"}
  ]
}
Response: 200 OK
{ "updated": 2, "failed": 0 }`;

const pgInventory = `CREATE TABLE inventory (
    sku_id          VARCHAR(50) NOT NULL,
    warehouse_id    VARCHAR(50) NOT NULL,
    available       INT NOT NULL DEFAULT 0 CHECK (available >= 0),
    reserved        INT NOT NULL DEFAULT 0 CHECK (reserved >= 0),
    reorder_point   INT DEFAULT 10,
    max_stock       INT DEFAULT 1000,
    last_replenished TIMESTAMP,
    updated_at      TIMESTAMP DEFAULT NOW(),
    PRIMARY KEY (sku_id, warehouse_id),
    CHECK (reserved <= available)
);

CREATE TABLE reservations (
    reservation_id  UUID PRIMARY KEY,
    sku_id          VARCHAR(50) NOT NULL,
    warehouse_id    VARCHAR(50) NOT NULL,
    user_id         UUID NOT NULL,
    order_id        UUID,
    quantity        INT NOT NULL,
    status          ENUM('active', 'confirmed', 'released', 'expired') DEFAULT 'active',
    expires_at      TIMESTAMPTZ NOT NULL,
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    updated_at      TIMESTAMPTZ DEFAULT NOW(),
    INDEX idx_status_expires (status, expires_at) WHERE status = 'active',
    INDEX idx_sku (sku_id, warehouse_id)
);

CREATE TABLE stock_audit_log (
    log_id          BIGSERIAL PRIMARY KEY,
    sku_id          VARCHAR(50) NOT NULL,
    warehouse_id    VARCHAR(50) NOT NULL,
    change_type     ENUM('reserve', 'confirm', 'release', 'adjust', 'replenish', 'return'),
    quantity_change INT NOT NULL,
    previous_available INT,
    new_available   INT,
    reason          TEXT,
    actor_id        VARCHAR(50),
    idempotency_key VARCHAR(64),
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    INDEX idx_sku_time (sku_id, created_at DESC)
);`;

const redisInventory = `# Sellable stock cache (read path)
stock:{sku_id}:{warehouse_id}  → INT (sellable = available - reserved)
TTL: 60 seconds (refreshed from PostgreSQL)

# Flash sale atomic counters
flash_stock:{sale_id}:{sku_id}  → INT
No TTL (managed explicitly)

# Reservation TTL keys
reservation:{reservation_id}   → JSON { sku_id, warehouse_id, quantity, user_id }
TTL: 600 (10 minutes)

# Idempotency (prevent duplicate reserve/confirm)
idempotency:{key}  → response JSON
TTL: 86400`;

const kafkaInventory = `Topic: stock-changes         (every mutation → consumed by channel sync, analytics, alerts)
Topic: reservation-events    (reserved, confirmed, released → consumed by order service)
Topic: low-stock-alerts      (sku dropped below reorder point → notify procurement)`;

const ftRows = [
  { concern: "Overselling", solution: "Reservation pattern + PostgreSQL CHECK constraint + Redis DECR atomic" },
  { concern: "Reservation leak (never confirmed/released)", solution: "TTL-based expiry + cron cleanup job every 1 min" },
  { concern: "Redis ↔ PostgreSQL divergence", solution: "Periodic reconciliation (every 5 min); Redis is cache, PostgreSQL is truth" },
  { concern: "Double decrement (retry)", solution: "Idempotency key on every reserve/confirm request" },
  { concern: "Warehouse system offline", solution: "Queue updates in Kafka; apply when system recovers; use last-known stock" },
  { concern: "Flash sale thundering herd", solution: "Redis absorbs all traffic; PostgreSQL writes batched asynchronously" },
  { concern: "Database failover", solution: "PostgreSQL synchronous replication; promote standby on primary failure" },
];



const kafkaEventDesign = `Topic: stock-changes
  Partitions: 128
  Partition key: sku_id (preserves per-SKU mutation ordering)
  Retention: 7 days (channel sync replay)
  Replication factor: 3, min.insync.replicas: 2

Producer: Inventory Service after PostgreSQL commit (transactional outbox)
  Event: { event_id, sku_id, warehouse_id, delta, new_qty, reason, timestamp }

Consumer groups:
  1. channel-sync — push stock to Amazon/eBay/Shopify within seconds
  2. analytics — ClickHouse inventory movement reporting
  3. low-stock-alerts — sku below reorder point → procurement notification

Topic: reservation-events (reserved, confirmed, released) → Order Service saga
Topic: low-stock-alerts → notify procurement team

Sync path: GET /stock reads Redis cache-aside; reserve uses PostgreSQL + Redis DECR
Async path: channel sync and analytics never block stock check < 10ms
DLQ: stock-changes-dlq; alert when consumer lag > 30s`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "66-inventory-management-system",
  category: "commerce-marketplace",
  difficulty: "hard",
  companies: ["Amazon", "Walmart", "Shopify", "Target"],
  relatedConcepts: ["07-cap-theorem-and-consistency-models", "11-distributed-transactions-2pc-vs-saga", "06-sql-vs-nosql", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "66-inventory-management-system",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "available vs reserved vs sellable; reserve TTL; PostgreSQL truth + Redis cache.",
      "arch50": "Flash sale Redis DECR path at 500K ops/sec; reconciliation job.",
      "arch75": "Staff: 200K stock checks/sec read path, oversell prevention, idempotent reserve/confirm saga."
    },
    "preamble": {
      "prompt": "Design inventory management for e-commerce: track stock per SKU per warehouse, support reservations during checkout, prevent overselling, and handle flash-sale spikes.",
      "clarifyingQuestions": [
        { "question": "Read vs write QPS?", "why": "200K stock checks/sec vs 10K reservations/sec — cache the read path." },
        { "question": "Flash sale peak?", "why": "500K ops/sec on hot SKU needs Redis atomic path, not PostgreSQL row locks." },
        { "question": "Reservation TTL?", "why": "10-min checkout hold with expiry releases stock automatically." },
        { "question": "Oversell tolerance?", "why": "Zero — CHECK constraints and atomic DECR." }
      ],
      "inScope": ["Stock check API", "Reserve / confirm / release", "Warehouse-level inventory", "Flash sale mode", "Audit log", "Low-stock alerts"],
      "outOfScope": ["WMS pick/pack", "Supplier procurement", "Cart (#67)"],
      "assumptions": ["500M SKU-warehouse rows, 200K checks/sec, 500K flash ops/sec peak, zero oversell"]
    },
    "probes": [
      { "question": "available vs reserved vs sellable?", "answer": "available = physical on shelf. reserved = held for active checkout reservations. sellable = available - reserved. Stock check returns sellable from Redis cache stock:{sku}:{wh} refreshed every 60s from PostgreSQL truth.", "level": "senior" },
      { "question": "Two-phase reserve pattern?", "answer": "Reserve: PostgreSQL transaction increments reserved, idempotency key prevents duplicate. Redis cache decremented. TTL 600s. Confirm: move reserved to permanent decrement on order placed. Release/expiry: cron every 1 min returns reserved to available. CHECK reserved <= available.", "level": "senior" },
      { "question": "Flash sale 500K ops/sec?", "answer": "PostgreSQL cannot handle it. Pre-load flash_stock:{sale}:{sku} in Redis. Lua DECR atomic; remaining < 0 undo. Async batch sync to PostgreSQL post-sale. Normal catalog stays on PG + Redis cache.", "level": "senior" },
      { "question": "Redis vs PostgreSQL drift?", "answer": "PostgreSQL is truth. Reconciliation every 5 min: read PG sellable, fix Redis if >0.1% drift. Alert on flash SKU mismatch after sale ends.", "level": "staff" },
      { "question": "Idempotent reserve?", "answer": "Idempotency-Key header → Redis idempotency:{key} stores response 24h. Retry returns same reservation_id without double-reserve.", "level": "senior" },
      { "question": "200K stock checks/sec?", "answer": "Redis MGET on stock keys — sub-ms. PostgreSQL only on cache miss (<5%). 500M rows × 200B = 100 GB fits sharded PG or regional warehouses.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1 — PostgreSQL only", "description": "SELECT quantity FOR UPDATE on checkout.", "components": ["PostgreSQL"], "trigger": "Lock contention; flash sale meltdown" },
      { "phase": "Phase 2 — Redis cache + reservations", "description": "Cache-aside sellable; reservation table with TTL cron.", "components": ["PostgreSQL", "Redis", "Kafka stock-changes"], "trigger": "200K checks/sec" },
      { "phase": "Phase 3 — Flash Redis path", "description": "Dedicated flash_stock keys; async PG reconciliation.", "components": ["Redis Lua", "Batch sync job"], "trigger": "500K ops/sec flash events" }
    ],
    "operational": {
      "slos": [
        { "metric": "Stock check p99", "target": "< 10 ms", "rationale": "Product page load" },
        { "metric": "Reserve p99", "target": "< 50 ms", "rationale": "Checkout path" },
        { "metric": "Oversell rate", "target": "0", "rationale": "Legal and CX disaster" }
      ],
      "incidents": [
        { "scenario": "Reservation leak", "detection": "sellable trending to 0 with no sales", "mitigation": "Expiry cron; manual release" },
        { "scenario": "Flash oversell", "detection": "PG < 0 after sync", "mitigation": "Halt sale; honor orders to count; refund rest" },
        { "scenario": "Redis failover", "detection": "Cache miss storm", "mitigation": "Rebuild from PG; rate limit checks" }
      ],
      "costDrivers": ["Redis cluster for flash", "PostgreSQL 100 GB + IOPS", "Kafka stock events"],
      "multiRegion": "Inventory regional per warehouse; no cross-region reserve without transfer workflow."
    }
  } as any,
  title: "Design an Inventory Management System",
  order: 66,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by confirming what inventory guarantees the business needs. Ask whether you must prevent overselling at all costs, how multi-warehouse allocation works, and whether flash-sale spikes are in scope for this round.</p>
          <ul>
            <li><strong>Track stock levels</strong>: Real-time quantity tracking per SKU across warehouses, stores, and channels</li>
            <li><strong>Stock reservation</strong>: Temporarily hold inventory for pending orders (soft lock) before payment confirmation</li>
            <li><strong>Stock decrement</strong>: Atomically reduce stock on confirmed purchase; prevent overselling</li>
            <li><strong>Multi-warehouse</strong>: Track inventory per warehouse/fulfillment center with inter-warehouse transfers</li>
            <li><strong>Replenishment alerts</strong>: Notify when stock falls below reorder point (low-stock threshold)</li>
            <li><strong>Batch updates</strong>: Bulk ingest from suppliers, warehouse scans, POS systems</li>
            <li><strong>Stock adjustments</strong>: Manual adjustments for damage, theft, counting discrepancies</li>
            <li><strong>Inventory holds</strong>: Reserve stock for flash sales, bundles, pre-orders before they go live</li>
            <li><strong>Multi-channel sync</strong>: Sync available stock across website, mobile app, marketplace (Amazon, eBay), and physical stores</li>
            <li><strong>Audit trail</strong>: Immutable log of every stock change with reason, actor, and timestamp</li>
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
          <p>Your interviewer will care most about consistency and overselling prevention here. Call out the two-phase reserve/confirm pattern early — it separates fast checkout from durable ledger writes.</p>
          <ul>
            <li><strong>Strong Consistency</strong>: Stock counts MUST be accurate: overselling is unacceptable</li>
            <li><strong>Low Latency</strong>: Stock check in &lt; 10 ms; reservation in &lt; 50 ms</li>
            <li><strong>High Throughput</strong>: Handle 100K+ stock operations/sec during flash sales</li>
            <li><strong>Availability</strong>: 99.99%: inventory service is in the critical path for every checkout</li>
            <li><strong>Durability</strong>: Stock data never lost; every mutation is logged</li>
            <li><strong>Idempotency</strong>: Duplicate requests (network retries) must not double-decrement stock</li>
            <li><strong>Scalability</strong>: 100M+ SKUs across 1,000+ warehouses</li>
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
          <p>Run this math before you commit to a storage split. SKU count and warehouse fan-out tell you how much PostgreSQL you need; flash-sale QPS justifies a Redis fast path on top.</p>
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
            <p className="text-sm text-muted">In the room: lead with reserve-then-confirm two-phase checkout — overselling is the failure mode they will probe hardest.</p>
          </div>

          <p>Walk your interviewer through the read vs write split first. Product pages hit a cached sellable count; checkout moves stock through reserve and confirm phases in PostgreSQL while flash events bypass the database with Redis atomic counters. I draw this as two lanes — browse traffic never contends with checkout locks.</p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Stock Reservation Flow — Two-Phase Pattern",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>Next we walk through each box on the diagram. I start with the two-phase reservation flow because it is the correctness backbone — every checkout depends on it.</p>
          <p>Normal catalog traffic uses cached PostgreSQL sellable counts; flash traffic swaps to Redis atomic decrements and reconciles to the ledger after the event.</p>
          <section>
            <p>Stock mutations fan out asynchronously so the reservation API stays under 50 ms — your interviewer will ask what happens if Kafka lags.</p>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Flash Sale Concurrency — Redis Counter",
      icon: "⇌",
      content: (
        <>
          <p>When the interviewer pushes on spike traffic, this is the section to open. PostgreSQL row locks collapse under concurrent buys — we offload atomic decrements to Redis and reconcile later.</p>
          <CodeBlock code={`Problem: Flash sale of 1,000 units. 500K users hit "Buy" simultaneously.
  PostgreSQL: SELECT ... FOR UPDATE → row-level lock → 500K waiting → timeout/crash

Solution: Use Redis as the fast path for stock decrements.

Pre-sale setup:
  SET flash_stock:{sku_id} 1000

On purchase attempt:
  local remaining = redis.call('DECR', 'flash_stock:SKU-FLASH-1')
  if remaining >= 0 then
    -- SUCCESS: user got one
    -- Async: write to PostgreSQL, create order
    return 'reserved'
  else
    -- SOLD OUT
    redis.call('INCR', 'flash_stock:SKU-FLASH-1')  -- undo the DECR
    return 'sold_out'
  end

Why this works:
  Redis DECR is atomic (single-threaded) → no race conditions
  500K DECR operations/sec → Redis handles easily (100K ops/sec per shard)
  After Redis confirms → async write to PostgreSQL (no lock contention)`} />
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Multi-Warehouse Stock Allocation",
      icon: "⇌",
      content: (
        <>
          <p>Multi-warehouse allocation is a common follow-up. Clarify whether you optimize for shipping cost, delivery speed, or load balance — Amazon&apos;s hybrid scoring is a strong staff-level answer.</p>
          <CodeBlock code={`User orders SKU-123. It's available in 3 warehouses:
  WH-NYC: 50 units (200 miles from user)
  WH-CHI: 30 units (700 miles)  
  WH-LAX: 100 units (2500 miles)

Allocation strategies:

1. Nearest warehouse (minimize shipping cost + time):
   Sort warehouses by distance to delivery address
   Pick closest with stock → WH-NYC ✓

2. Load-balanced (prevent one warehouse from depleting):
   Pick warehouse with highest stock level → WH-LAX

3. Cost-optimized (minimize total fulfillment cost):
   cost = shipping_cost + handling_cost + last_mile_cost
   Consider: shipping zone, carrier rates, warehouse labor cost
   Pick minimum cost

4. Hybrid ⭐ (Amazon's approach):
   score = w1 × (1 / distance) + w2 × stock_level + w3 × (1 / cost) 
           + w4 × delivery_speed_guarantee
   Pick highest score

Split shipment:
  Order has 3 items: SKU-A (only in WH-NYC), SKU-B (only in WH-LAX), SKU-C (both)
  → Split into 2 shipments: {SKU-A, SKU-C} from WH-NYC, {SKU-B} from WH-LAX
  → Minimize number of shipments while respecting stock constraints
  → NP-hard problem at scale → greedy heuristic: maximize items per shipment`} />
        </>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <>
              <h4>Check Stock</h4>
              <CodeBlock code={checkStockApi} />
              <h4>Reserve Stock</h4>
              <CodeBlock code={reserveStockApi} />
              <h4>Confirm Reservation</h4>
              <CodeBlock code={confirmReservationApi} />
              <h4>Bulk Stock Update</h4>
              <CodeBlock code={bulkUpdateApi} />
            </>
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
        <>
          <h4>PostgreSQL: Source of Truth (Sharded by sku_id)</h4>
          <CodeBlock code={pgInventory} />
          <h4>Redis: Hot Path Cache + Flash Sale</h4>
          <CodeBlock code={redisInventory} />
          <h4>Kafka Topics</h4>
          <CodeBlock code={kafkaInventory} />
        </>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />,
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

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Reserve → confirm → release lifecycle (5 min)</li>
                  <li>PostgreSQL source of truth with SELECT FOR UPDATE (6 min)</li>
                  <li>Hot-SKU path: Redis atomic counters for flash sales (5 min)</li>
                  <li>Multi-channel sync via Kafka stock-change events (5 min)</li>
                  <li>Safety buffer: channel pause when stock drops below 5 (4 min)</li>
                </ul>
              </li>
              <li>Start with the reserve → confirm → release lifecycle — inventory must never go negative and checkout must be atomic.</li>
              <li>Explain PostgreSQL as source of truth with <code>SELECT ... FOR UPDATE</code> and CHECK constraints on available/reserved columns.</li>
              <li>Cover the hot-SKU path: Redis fronts flash-sale writes with Lua atomic decrement, PostgreSQL updated asynchronously for durability.</li>
              <li>Walk through multi-channel sync: push stock-change events via Kafka to Amazon/eBay/Shopify within seconds, not 30-second polling.</li>
              <li>Mention safety buffer: when stock drops below 5, set channel quantity to 0 — phantom out-of-stock beats overselling during push lag.</li>
              <li>Discuss sharding by sku_id hash so hot SKUs land on dedicated shards instead of contending on one PostgreSQL row.</li>
              <li>Common pitfall: checking stock at cart-add but not re-validating at checkout — two users reserve the last unit simultaneously.</li>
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
        <>
          <p>Inventory correctness trades optimistic concurrency against checkout latency — PostgreSQL locks vs Redis atomic counters.</p>
          <h4>PostgreSQL vs DynamoDB for Inventory</h4>
          <CodeBlock code={`PostgreSQL ⭐:
  ✓ ACID transactions: critical for reserve → confirm atomicity
  ✓ CHECK constraints: available >= 0, reserved <= available
  ✓ SELECT ... FOR UPDATE: row-level locking for safe concurrent updates
  ✓ Rich queries for analytics: "total stock across all warehouses"
  ✗ Single-writer bottleneck for hot SKUs (millions of updates to same row)
  
  Scaling: shard by sku_id hash → each shard handles subset of SKUs
  Hot SKU (flash sale): Redis fronts the hot path; PostgreSQL is async

DynamoDB:
  ✓ Horizontal scalability (no sharding management)
  ✓ Conditional writes: UpdateExpression with ConditionExpression
    SET available = available - 1 WHERE available >= 1
  ✓ Auto-scaling for burst traffic
  ✗ No multi-row transactions (25-item limit)
  ✗ Eventual consistency by default (need strongly consistent reads)
  ✗ More expensive at high write throughput

Decision: PostgreSQL for most e-commerce (ACID is critical).
  DynamoDB if: AWS-native, massive scale (100M+ SKUs), can tolerate 25-item txn limit.
  Both: Redis in front for read-heavy + flash-sale write-heavy paths.`} />
          <h4>Inventory: Push vs Pull for Channel Sync</h4>
          <CodeBlock code={`Push (event-driven) ⭐:
  Stock changes → Kafka event → Channel Sync Service → update Amazon/eBay/Shopify
  Latency: 1-5 seconds from stock change to channel update
  ✓ Near real-time; prevents overselling across channels
  ✗ Requires reliable event delivery (Kafka at-least-once)

Pull (polling):
  Each channel polls our API every 30 seconds for stock updates
  ✓ Simple; channel controls frequency
  ✗ 30-second stale window → overselling risk
  ✗ Wasteful: 90% of polls return "no change"

Hybrid:
  Push for critical changes (stock < 10 → urgent)
  Pull as fallback reconciliation (every 5 minutes)
  
  For safety buffer: when stock < 5, set channel stock = 0
    Prevents overselling during push delivery lag
    "Phantom out-of-stock" is better than overselling`} />
        </>
      ),
    },
  ],
};
