import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList, Formula } from "@/content/components";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Total SKUs", calculation: "Given (assumption documented in value)", value: "100M" },
  { metric: "Warehouses / fulfillment centers", calculation: "Given (assumption documented in value)", value: "1,000" },
  { metric: "SKU-warehouse combinations", calculation: "Given", value: "~500M (not every SKU in every warehouse)" },
  { metric: "Stock check queries / sec", calculation: "From Stock check queries / day ÷ 86400 (+ peak factor in value)", value: "200K (product page views trigger stock check)" },
  { metric: "Reservation requests / sec", calculation: "From Reservation requests / day ÷ 86400 (+ peak factor in value)", value: "10K (add to cart / checkout)" },
  { metric: "Confirmed decrements / sec", calculation: "From Confirmed decrements / day ÷ 86400 (+ peak factor in value)", value: "5K (orders placed)" },
  { metric: "Flash sale peak", calculation: "Given (peak load assumption)", value: "500K stock ops/sec for hot SKUs" },
  { metric: "Stock record size", calculation: "Given", value: "~200 bytes" },
  { metric: "Total data", calculation: "500M x 200B", value: "100 GB" },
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


const flashReserveScript = `-- Keys (all three carry the {sku_id} hash tag, so they map to one Redis Cluster slot):
-- 1: flash_stock:{sku_id}:{sale_id}
-- 2: user_limit:{sku_id}:{user_id}
-- 3: reservation:{sku_id}:{reservation_id}
-- Args: qty, per_user_max, ttl_seconds, reservation_json
local qty = tonumber(ARGV[1])
local held = tonumber(redis.call('GET', KEYS[2]) or '0')
if held + qty > tonumber(ARGV[2]) then
  return 'user_limit'
end
local remaining = redis.call('DECRBY', KEYS[1], qty)
if remaining < 0 then
  redis.call('INCRBY', KEYS[1], qty)
  return 'sold_out'
end
redis.call('INCRBY', KEYS[2], qty)
redis.call('SET', KEYS[3], ARGV[4], 'EX', tonumber(ARGV[3]))
return 'reserved'`;


const ftRows = [
  { concern: "Overselling", solution: "Reservation pattern + PostgreSQL CHECK constraint + Redis DECR atomic" },
  { concern: "Reservation leak (never confirmed/released)", solution: "TTL-based expiry + cron cleanup job every 1 min" },
  { concern: "Redis ↔ PostgreSQL divergence", solution: "Periodic reconciliation every 5 minutes, where Redis is the cache and PostgreSQL is the truth" },
  { concern: "Double decrement (retry)", solution: "Idempotency key on every reserve/confirm request" },
  { concern: "Warehouse system offline", solution: "Queue updates in Kafka and apply them when the system recovers, using last-known stock meanwhile" },
  { concern: "Flash sale thundering herd", solution: "Redis absorbs all traffic and PostgreSQL writes are batched asynchronously" },
  { concern: "Database failover", solution: "PostgreSQL synchronous replication, promoting the standby on primary failure" },
];

const kafkaEventDesign = `stock-changes:
  partitions: 128
  partition_key: sku_id  # preserves per-SKU mutation ordering
  retention: 7 days  # channel sync replay
  replication_factor: 3
  min.insync.replicas: 2
  producer: Inventory Service after PostgreSQL commit (transactional outbox)
  event: { event_id, sku_id, warehouse_id, delta, new_qty, reason, timestamp }
  consumer_groups:
    channel-sync: push stock to Amazon/eBay/Shopify within seconds
    analytics: ClickHouse inventory movement reporting
    low-stock-alerts: sku below reorder point to trigger procurement notification
  dlq: stock-changes-dlq; alert when consumer lag > 30s

reservation-events:
  events: reserved, confirmed, released
  consumer: Order Service saga
low-stock-alerts:
  consumer: notify procurement team
`;

export const content: ProblemContent = {
  slug: "66-inventory-management-system",
  quickCard: {
    kind: "hld",
    archetype: "A correctness-first stock ledger where overselling is unacceptable, so checkout holds stock in PostgreSQL and hot flash-sale SKUs divert to Redis counters.",
    decisions: [
      { choice: "Track available, reserved and sellable separately", why: "Sellable is available minus reserved, and `CHECK (reserved <= available)` stops a negative count at the database." },
      { choice: "Two-phase reserve then confirm with a 600s TTL", why: "Reserve holds stock during checkout and confirm decrements on order placement. A cron every minute frees expired holds." },
      { choice: "PostgreSQL as truth sharded by `sku_id`, Redis as cache", why: "ACID keeps reserve to confirm atomic. Redis serves `stock:{sku}:{wh}` reads on a 60 second TTL so browsing never touches locks." },
      { choice: "Redis Lua `DECR` path for flash sales", why: "Row locks on one hot SKU collapse at 500K ops/sec. PostgreSQL is written asynchronously and reconciled after the sale." },
      { choice: "`Idempotency-Key` on every reserve and confirm", why: "The response is stored 24 hours in `idempotency:{key}`, so a retry returns the original `reservation_id` with no second hold." },
    ],
    numbers: [
      { label: "stock check queries per second", value: "200K" },
      { label: "flash sale peak on hot SKUs", value: "500K" },
      { label: "stock check latency target", value: "< 10 ms" },
      { label: "total stock data", value: "100 GB" },
    ],
    failures: [
      { what: "Reservations leak and sellable trends to 0 with no sales", fix: "TTL expiry plus a cron job every minute returns unconfirmed holds to available, with manual release as backup." },
      { what: "Redis and PostgreSQL counts drift apart", fix: "Reconcile every 5 minutes and treat PostgreSQL as truth. Alert on post-sale flash mismatches." },
      { what: "Flash sale oversells and PostgreSQL goes negative after sync", fix: "Halt the sale, honor orders up to the PostgreSQL count and refund the rest." },
    ],
    followUps: [
      "An order needs a SKU held in three warehouses. How do you allocate and split shipments?",
      "How do you stop Amazon and eBay listings selling the last units during sync lag?",
      "Why PostgreSQL over DynamoDB for the ledger, and when would you switch?",
    ],
  },
  category: "commerce-marketplace",
  difficulty: "hard",
  companies: ["Amazon", "Walmart", "Shopify", "Target"],
  relatedConcepts: ["07-cap-theorem-and-consistency-models", "11-distributed-transactions-2pc-vs-saga", "06-sql-vs-nosql", "31-system-design-interview-patterns", "42-transaction-isolation-and-mvcc"],
  seniorDepth: {
    "slug": "66-inventory-management-system",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Distinguish available, reserved, and sellable stock, with a reserve TTL and PostgreSQL as truth behind a Redis cache.",
      "arch50": "Flash sale Redis DECR path handling 500K ops/sec with async database reconciliation.",
      "arch75": "Staff: 200K stock checks/sec read path, zero-oversell prevention, idempotent reserve and confirm saga."
    },
    "preamble": {
      "prompt": "Design inventory management for e-commerce: track stock per SKU per warehouse, support reservations during checkout, prevent overselling, and handle flash-sale spikes.",
      "clarifyingQuestions": [
        { "question": "Read vs write QPS?", "why": "Handling 200K stock checks/sec vs 10K reservations/sec requires aggressive caching on the read path." },
        { "question": "Flash sale peak?", "why": "Handling 500K ops/sec on hot SKUs requires a Redis atomic execution path rather than PostgreSQL row locks." },
        { "question": "Reservation TTL?", "why": "A 10-minute checkout hold with automated expiry releases uncommitted stock safely." },
        { "question": "Oversell tolerance?", "why": "Zero tolerance for overselling, enforced via database CHECK constraints and atomic DECR operations." }
      ],
      "inScope": ["Stock check API", "Reserve / confirm / release", "Warehouse-level inventory", "Flash sale mode", "Audit log", "Low-stock alerts"],
      "outOfScope": ["WMS pick and pack", "Supplier procurement", "Shopping cart lifecycle"],
      "assumptions": ["500M SKU-warehouse rows, 200K checks/sec, 500K flash ops/sec peak, zero oversell"]
    },
    "probes": [
      { "question": "available vs reserved vs sellable?", "answer": "Available equals physical shelf inventory. Reserved represents stock temporarily held for active checkout reservations. Sellable equals available minus reserved. Stock check requests return sellable inventory from Redis stock:{sku_id}:{warehouse_id} refreshed every 60s from PostgreSQL truth.", "level": "senior" },
      { "question": "Two-phase reserve pattern?", "answer": "Reserve: a PostgreSQL transaction increments reserved stock while an idempotency key prevents duplicates, simultaneously decrementing the Redis cache with a 600s TTL. Confirm: permanently decrements available on order placement. Release: a cron job running every minute releases expired reservations back to available, protected by CHECK reserved <= available.", "level": "senior" },
      { "question": "Flash sale 500K ops/sec?", "answer": "PostgreSQL cannot withstand 500K ops/sec on single rows. Pre-load flash_stock:{sku_id}:{sale_id} into Redis and run one Lua script that checks the per-user counter, DECRBYs the stock and writes the reservation. Every key in the script carries the {sku_id} hash tag so Redis Cluster keeps them in one slot, and the script undoes the decrement if remaining drops below zero. Reconcile back to PostgreSQL via asynchronous batching post-sale, while standard catalog items continue using PostgreSQL with Redis cache.", "level": "senior" },
      { "question": "Redis vs PostgreSQL drift?", "answer": "PostgreSQL remains the source of truth. A reconciliation job runs every 5 minutes to read PostgreSQL sellable stock and correct Redis drift exceeding 0.1%, with automated alerts firing on post-sale flash mismatches.", "level": "staff" },
      { "question": "Idempotent reserve?", "answer": "The Idempotency-Key header maps to Redis idempotency:{key} storing the response for 24 hours. Retries return the original reservation_id without duplicate stock holds.", "level": "senior" },
      { "question": "200K stock checks/sec?", "answer": "Redis MGET queries return stock in sub-millisecond time, hitting PostgreSQL only on cache misses (<5%). 500M rows at 200 bytes equals 100 GB, fitting comfortably in sharded PostgreSQL or regional instances.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1: PostgreSQL Only", "description": "SELECT quantity FOR UPDATE on checkout.", "components": ["PostgreSQL"], "trigger": "Lock contention and flash sale meltdown" },
      { "phase": "Phase 2: Redis Cache and Reservations", "description": "Cache-aside sellable stock plus a reservation table with a TTL cron.", "components": ["PostgreSQL", "Redis", "Kafka stock-changes"], "trigger": "200K checks/sec" },
      { "phase": "Phase 3: Flash Redis Path", "description": "Dedicated flash_stock keys with async PostgreSQL reconciliation.", "components": ["Redis Lua", "Batch sync job"], "trigger": "500K ops/sec flash events" }
    ],
    "operational": {
      "slos": [
        { "metric": "Stock check p99", "target": "< 10 ms", "rationale": "Product page load" },
        { "metric": "Reserve p99", "target": "< 50 ms", "rationale": "Checkout path" },
        { "metric": "Oversell rate", "target": "0", "rationale": "Legal and CX disaster" }
      ],
      "incidents": [
        { "scenario": "Reservation leak", "detection": "sellable trending to 0 with no sales", "mitigation": "Expiry cron, with manual release as backup" },
        { "scenario": "Flash oversell", "detection": "PG < 0 after sync", "mitigation": "Halt the sale, honor orders up to the count and refund the rest" },
        { "scenario": "Redis failover", "detection": "Cache miss storm", "mitigation": "Rebuild from PostgreSQL and rate limit checks" }
      ],
      "costDrivers": ["Redis cluster for flash", "PostgreSQL 100 GB + IOPS", "Kafka stock events"],
      "multiRegion": "Inventory is regional per warehouse, with no cross-region reserve without a transfer workflow."
    }
  },
  title: "Design an Inventory Management System",
  order: 66,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by confirming what inventory guarantees the business requires. Inquire whether you must prevent overselling at all costs, how multi-warehouse allocation operates, and whether flash-sale traffic spikes are in scope. Inventory management integrates closely with the <Link prefetch={false} href="/system-design/problems/67-shopping-cart-system" className="content-internal-link">Shopping Cart System</Link> and the <Link prefetch={false} href="/system-design/problems/69-order-management-system" className="content-internal-link">Order Management System</Link> across the commerce lifecycle.</p>
          <ul>
            <li><strong>Track stock levels</strong>: Real-time quantity tracking per SKU across warehouses, stores, and channels</li>
            <li><strong>Stock reservation</strong>: Temporarily hold inventory for pending orders (soft lock) before payment confirmation</li>
            <li><strong>Stock decrement</strong>: Atomically reduce stock on a confirmed purchase to prevent overselling</li>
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
          <p>Interviewers focus heavily on consistency and overselling prevention in this design. Establish the two-phase reserve and confirm pattern early, as it decouples fast customer checkout from durable ledger commits. Review <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link> to structure the reservation coordination.</p>
          <ul>
            <li><strong>Strong Consistency</strong>: Stock counts MUST be accurate: overselling is unacceptable</li>
            <li><strong>Low Latency</strong>: Stock check in &lt; 10 ms; reservation in &lt; 50 ms</li>
            <li><strong>High Throughput</strong>: Handle 100K+ stock operations/sec during flash sales</li>
            <li><strong>Availability</strong>: 99.99%: inventory service is in the critical path for every checkout</li>
            <li><strong>Durability</strong>: Stock data is never lost and every mutation is logged</li>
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
          <p>Analyze data volumes before deciding on storage architecture. SKU counts and warehouse fan-out dictate PostgreSQL storage requirements, while peak flash-sale QPS justifies an in-memory Redis atomic path on top.</p>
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
            <p className="text-sm text-muted">In the room: lead with the two-phase reserve-then-confirm checkout flow, because overselling is the critical failure mode interviewers probe deepest.</p>
          </div>

          <p>Walk through the read vs write split first. Product browse pages query a cached sellable count, whereas checkout transitions stock through explicit reserve and confirm phases in PostgreSQL. High-velocity flash events bypass database row locks entirely by using Redis atomic counters. Structuring this as two distinct lanes ensures browse traffic never contends with checkout locks.</p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Stock Reservation Flow: Two-Phase Pattern",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Two-Phase Reservation Lifecycle</h3>
            <p>The two-phase reservation flow forms the architectural backbone for consistency, ensuring that checkout reservations never result in overselling.</p>
            <p>Normal catalog traffic relies on cached PostgreSQL sellable counts, whereas flash sale traffic shifts to Redis atomic decrements and reconciles back to the durable database ledger asynchronously after the event.</p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Stock mutations fan out asynchronously to ensure the reservation API maintains p99 latencies under 50ms, decoupling channel updates and audit streams from the critical checkout path.</p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
            <p>The synchronous <code>GET /stock</code> path reads Redis cache-aside, while reserve uses PostgreSQL + Redis DECR. Asynchronous channel sync and analytics never block a stock check under 10ms.</p>
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Flash Sale Concurrency: Redis Counter",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Flash Sale Concurrency: Redis Counter</h3>
            <p>When interviewers probe spike traffic, explain that PostgreSQL row locks collapse under concurrent transactions. We offload atomic decrements to Redis and reconcile back to the database later.</p>
            <p><strong>Problem</strong>: a flash sale of 1,000 units attracts 500K users hitting &quot;Buy&quot; simultaneously. In PostgreSQL, <code>SELECT ... FOR UPDATE</code> takes a row-level lock, leaving 500K waiting and causing timeout/crash.</p>
            <p><strong>Solution</strong>: use Redis as the fast path for stock decrements. Pre-sale setup is:</p>
            <CodeBlock language="redis" code={'SET flash_stock:{SKU-FLASH-1}:{sale-9} 1000'} />
            <p>A reservation touches three keys at once: the stock counter, the per-user purchase counter and the reservation record. They must change together or not at all, so they run inside one Lua script. Redis Cluster only runs a multi-key script when every key sits in the same hash slot, and it hashes only the part inside the first pair of braces. Every key of the script therefore starts with <code>{"{sku_id}"}</code> as its first brace pair, exactly like the flash sale design in the <Link prefetch={false} href="/system-design/problems/68-flash-sale-system" className="content-internal-link">Flash Sale System</Link> article, which tags everything with its sale id. Here the SKU is the natural tag because it is also the PostgreSQL shard key, and a script never needs keys of two SKUs. An order with several SKUs runs one script per SKU, and the PostgreSQL transaction stays the single place that makes the whole order atomic.</p>
            <CodeBlock language="lua" code={flashReserveScript} />
            <p>Confirm and release look the SKU up from the reservation row in PostgreSQL, so they can build the same tagged keys and run their own script in the same slot. Redis runs commands one at a time, so the script cannot interleave with another request.</p>
            <p>This works because the script is atomic (single-threaded), so there is no race between the stock check and the user counter. Spread 500K ops/sec over many hot SKUs across at least 5 shards at about 100K ops/sec each. One SKU&apos;s keys share one slot, so a single SKU is bounded by one shard&apos;s throughput. After Redis confirms, an asynchronous write to PostgreSQL avoids lock contention.</p>
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Multi-Warehouse Stock Allocation",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Multi-Warehouse Stock Allocation Strategies</h3>
            <p>Multi-warehouse allocation is a common interview probe. Clarify whether you optimize for shipping costs, delivery speed, or regional inventory balance. Amazon&apos;s hybrid scoring model demonstrates a strong senior design approach.</p>
            <p>A user orders SKU-123, which is available in 3 warehouses:</p>
            <ContentTable
              headers={["Warehouse", "Available units", "Distance from user"]}
              rows={[
                { warehouse: "WH-NYC", units: 50, distance: "200 miles" },
                { warehouse: "WH-CHI", units: 30, distance: "700 miles" },
                { warehouse: "WH-LAX", units: 100, distance: "2500 miles" },
              ]}
            />
            <FlowList items={[
              { title: "Nearest warehouse (minimize shipping cost + time).", children: "Sort warehouses by distance to the delivery address and pick the closest with stock → WH-NYC ✓." },
              { title: "Load-balanced (prevent one warehouse from depleting).", children: "Pick the warehouse with the highest stock level → WH-LAX." },
              { title: "Cost-optimized (minimize total fulfillment cost).", children: <>Consider shipping zone, carrier rates, and warehouse labor cost, then pick minimum cost.<Formula>{String.raw`\mathrm{cost} = \mathrm{shipping\_cost} + \mathrm{handling\_cost} + \mathrm{last\_mile\_cost}`}</Formula></> },
              { title: "Hybrid ⭐ (Amazon's approach).", children: <>Pick the highest score.<Formula>{String.raw`\mathrm{score} = w_1 \times (1 / \mathrm{distance}) + w_2 \times \mathrm{stock\_level} + w_3 \times (1 / \mathrm{cost}) + w_4 \times \mathrm{delivery\_speed\_guarantee}`}</Formula></> },
            ]} />
            <p><strong>Split shipment</strong>: an order has 3 items: SKU-A (only in WH-NYC), SKU-B (only in WH-LAX), and SKU-C (both). Split it into 2 shipments: <code>{"{SKU-A, SKU-C}"}</code> from WH-NYC and <code>{"{SKU-B}"}</code> from WH-LAX. Minimize the number of shipments while respecting stock constraints. This is an NP-hard problem at scale, so use a greedy heuristic: maximize items per shipment.</p>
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
            <h3>Inventory Endpoints</h3>
            <h4>Check Stock</h4>
            <CodeBlock language="http" code={checkStockApi} />
            <h4>Reserve Stock</h4>
            <CodeBlock language="http" code={reserveStockApi} />
            <h4>Confirm Reservation</h4>
            <CodeBlock language="http" code={confirmReservationApi} />
            <h4>Bulk Stock Update</h4>
            <CodeBlock language="http" code={bulkUpdateApi} />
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
            <h3>PostgreSQL: Source of Truth (Sharded by sku_id)</h3>
            <CodeBlock language="sql" code={pgInventory} />
          </section>
          <section>
            <h3>Redis: Hot Path Cache and Flash Sale</h3>
            <p>Every key that a Lua script touches together carries <code>{"{sku_id}"}</code> as the first brace pair. Redis Cluster hashes only that part, so all of one SKU&apos;s keys land in one slot and one script can run on them atomically.</p>
            <ContentTable
              headers={["Purpose", "Key", "Value", "TTL"]}
              rows={[
                { purpose: "Sellable stock cache (read path)", key: "stock:{sku_id}:{warehouse_id}", value: "INT (sellable = available - reserved)", ttl: "60 seconds (refreshed from PostgreSQL)" },
                { purpose: "Flash sale atomic counters", key: "flash_stock:{sku_id}:{sale_id}", value: "INT", ttl: "No TTL (managed explicitly)" },
                { purpose: "Per-user purchase counter for a flash SKU", key: "user_limit:{sku_id}:{user_id}", value: "INT (units this user holds)", ttl: "86400" },
                { purpose: "Reservation", key: "reservation:{sku_id}:{reservation_id}", value: "JSON { warehouse_id, quantity, user_id }", ttl: "600 (10 minutes)" },
                { purpose: "Idempotency (prevent duplicate reserve/confirm), read before any script runs", key: "idempotency:{key}", value: "response JSON", ttl: "86400" },
              ]}
            />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <ContentTable
              headers={["Topic", "Event and consumers"]}
              rows={[
                { topic: "stock-changes", purpose: "Every mutation → consumed by channel sync, analytics, alerts" },
                { topic: "reservation-events", purpose: "Reserved, confirmed, released → consumed by order service" },
                { topic: "low-stock-alerts", purpose: "SKU dropped below reorder point → notify procurement" },
              ]}
            />
          </section>
        </div>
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
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50 and arch75 depth unless interviewing for a staff-level role.</p>
                <ul className="minute-cut-list">
                  <li>Reserve, confirm, and release lifecycle (5 min)</li>
                  <li>PostgreSQL source of truth with row-level locks and check constraints (6 min)</li>
                  <li>Hot-SKU execution path: Redis atomic counters for flash sales (5 min)</li>
                  <li>Multi-channel synchronization via Kafka stock-change events (5 min)</li>
                  <li>Safety buffer strategies: pausing channels when stock drops below 5 (4 min)</li>
                </ul>
              </li>
              <li>Start with the reserve, confirm, and release lifecycle, ensuring inventory never drops negative and checkout remains atomic.</li>
              <li>Explain PostgreSQL as the source of truth using <code>SELECT ... FOR UPDATE</code> and CHECK constraints across available and reserved columns.</li>
              <li>Cover the hot-SKU path where Redis fronts flash-sale writes with Lua atomic decrements, updating PostgreSQL asynchronously for durable auditability.</li>
              <li>Walk through multi-channel synchronization, pushing stock-change events through Kafka to Amazon, eBay, and Shopify within seconds instead of relying on periodic polling.</li>
              <li>Mention safety buffers where stock below 5 sets channel availability to 0, because phantom out-of-stock states are preferable to overselling during propagation lag.</li>
              <li>Discuss sharding by SKU hash so that high-velocity products map to dedicated database partitions rather than contending on a single table partition.</li>
              <li>Avoid the common pitfall of checking stock only during cart addition without re-validating at checkout, which allows concurrent users to claim the last unit.</li>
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
            <h3>PostgreSQL vs DynamoDB for Inventory</h3>
            <p>Inventory correctness fundamentally trades optimistic concurrency control against checkout latency, contrasting PostgreSQL relational locks with Redis atomic counters.</p>
            <ContentTable
              headers={["Database", "Strengths", "Limitations and scaling"]}
              rows={[
                { database: "PostgreSQL ⭐", strengths: "ACID transactions are critical for reserve-then-confirm atomicity. CHECK constraints enforce available >= 0 and reserved <= available. SELECT ... FOR UPDATE provides row-level locking for safe concurrent updates. Rich queries support analytics such as total stock across all warehouses", limitations: "Single-writer bottleneck for hot SKUs (millions of updates to same row). Scale by sharding on sku_id hash so each shard handles a subset of SKUs. For a hot SKU (flash sale), Redis fronts the hot path and PostgreSQL is async" },
                { database: "DynamoDB", strengths: "Horizontal scalability without sharding management. Conditional writes use UpdateExpression with ConditionExpression, SET available = available - 1 WHERE available >= 1. Auto-scaling supports burst traffic", limitations: "No multi-row transactions beyond the 25-item limit. Eventual consistency is the default, so strongly consistent reads are needed here. More expensive at high write throughput" },
              ]}
            />
            <p><strong>Decision</strong>: PostgreSQL for most e-commerce because ACID is critical. Choose DynamoDB if the system is AWS-native, at massive scale (100M+ SKUs), and can tolerate the 25-item txn limit. With both, put Redis in front for read-heavy and flash-sale write-heavy paths.</p>
          </section>
          <section>
            <h3>Inventory: Push vs Pull for Channel Sync</h3>
            <ContentTable
              headers={["Mode", "Behavior and latency", "Trade-offs"]}
              rows={[
                { mode: "Push (event-driven) ⭐", behavior: "Stock changes → Kafka event → Channel Sync Service → update Amazon/eBay/Shopify. Latency: 1-5 seconds from stock change to channel update", tradeoffs: "Near real-time delivery prevents overselling across channels. Requires reliable event delivery (Kafka at-least-once)" },
                { mode: "Pull (polling)", behavior: "Each channel polls our API every 30 seconds for stock updates", tradeoffs: 'Simple, and the channel controls frequency. The 30-second stale window creates overselling risk, and it is wasteful: 90% of polls return "no change"' },
                { mode: "Hybrid", behavior: "Push critical changes, treating stock < 10 as urgent. Pull as fallback reconciliation every 5 minutes", tradeoffs: "Combines urgent propagation with periodic reconciliation" },
              ]}
            />
            <p>For the safety buffer, when stock &lt; 5, set channel stock = 0. This prevents overselling during push delivery lag: &quot;phantom out-of-stock&quot; is better than overselling.</p>
          </section>
        </div>
      ),
    },
  ],
};
