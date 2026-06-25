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



const kafkaEventDesign = `Topic: inventory_management_system-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "inventory_management_system-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: inventory_management_system-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design an Inventory Management System: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "66-inventory-management-system",
  category: "commerce-marketplace",
  difficulty: "hard",
  companies: ["Amazon","Walmart","Shopify","Target"],
  relatedConcepts: ["07-cap-theorem-and-consistency-models","11-distributed-transactions-2pc-vs-saga","06-sql-vs-nosql","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "66-inventory-management-system",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  "preamble": {
    "prompt": "Design Inventory Management System.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Reserved vs available stock, Warehouse distribution, Eventual consistency?",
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
      "Reserved vs available stock",
      "Warehouse distribution",
      "Eventual consistency",
      "Oversell protection",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Recommendation engine (#48)",
      "Review/rating system (#70)",
      "Warehouse management (WMS) internals"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for inventory management system in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design Reserved vs available stock?",
      "answer": "Reserved vs available stock: When designing reserved vs available stock in inventory management system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare reserved vs available stock to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design warehouse distribution?",
      "answer": "warehouse distribution: SKU × warehouse qty; reserve on order, deduct on ship. Optimistic concurrency or Redis DECR with floor at zero.",
      "level": "senior"
    },
    {
      "question": "How would you design eventual consistency?",
      "answer": "eventual consistency: When designing eventual consistency in inventory management system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare eventual consistency to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design oversell protection?",
      "answer": "oversell protection: When designing oversell protection in inventory management system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare oversell protection to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    },
    {
      "question": "How do you roll out a schema or API change without downtime?",
      "answer": "Expand → dual-write/dual-read → backfill → contract. For inventory management system: version APIs (v1/v2 parallel), feature-flag new paths, maintain backward compatibility for in-flight clients. Database: add nullable column first, backfill async, then enforce NOT NULL in phase 2. Rollback plan: flip flag off within 5 minutes.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core inventory management system flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design an Inventory Management System",
  order: 66,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Strong Consistency</strong>: Stock counts MUST be accurate: overselling is unacceptable</li>
          <li><strong>Low Latency</strong>: Stock check in &lt; 10 ms; reservation in &lt; 50 ms</li>
          <li><strong>High Throughput</strong>: Handle 100K+ stock operations/sec during flash sales</li>
          <li><strong>Availability</strong>: 99.99%: inventory service is in the critical path for every checkout</li>
          <li><strong>Durability</strong>: Stock data never lost; every mutation is logged</li>
          <li><strong>Idempotency</strong>: Duplicate requests (network retries) must not double-decrement stock</li>
          <li><strong>Scalability</strong>: 100M+ SKUs across 1,000+ warehouses</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: <CapacityTable rows={capacityRows} />,
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: <AsciiDiagram diagram={architectureAscii} />,
    },
    {
      type: "component-deep-dive",
      title: "Stock Reservation Flow — Two-Phase Pattern",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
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
      ),
    },
    {
      type: "component-deep-dive",
      title: "Multi-Warehouse Stock Allocation",
      icon: "⇌",
      content: (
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
