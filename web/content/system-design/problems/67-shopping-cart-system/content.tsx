import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";

const capacityRows = [
  { metric: "DAU with active carts", calculation: "Given (assumption documented in value)", value: "50M" },
  { metric: "Cart operations / day", calculation: "50M users × ~10 ops/day", value: "500M" },
  { metric: "Cart operations / sec", calculation: "500M ÷ 86400", value: "~6K (peak 50K during sales)" },
  { metric: "Avg items per cart", calculation: "Given (typical workload assumption)", value: "5" },
  { metric: "Cart data per user", calculation: "Given", value: "~2 KB" },
  { metric: "Total cart data", calculation: "50M × 2 KB", value: "100 GB" },
  { metric: "Guest carts / day", calculation: "Given (assumption documented in value)", value: "20M (many abandoned)" },
  { metric: "Cart-to-order conversion", calculation: "Given", value: "~10%" },
];

const addToCartApi = `POST /api/v1/cart/items
{
  "sku_id": "SKU-456",
  "quantity": 2,
  "seller_id": "seller-1"
}
Response: 200 OK
{
  "cart_id": "cart:user-123",
  "item_count": 5,
  "item": {"sku_id": "SKU-456", "quantity": 2, "price": 29.99, "seller_id": "seller-1"}
}`;

const getCartApi = `GET /api/v1/cart
Response: 200 OK
{
  "items": [
    {"sku_id": "SKU-456", "name": "Wireless Mouse", "quantity": 2,
     "price_at_add": 29.99, "current_price": 29.99, "price_changed": false,
     "in_stock": true, "seller": "TechStore", "image": "https://cdn..."}
  ],
  "subtotal": 59.98,
  "item_count": 5,
  "promotions_applied": [{"code": "SAVE10", "discount": -5.99}],
  "estimated_total": 53.99
}`;

const updateItemApi = `PUT /api/v1/cart/items/{sku_id}
{ "quantity": 3 }
Response: 200 OK`;

const removeItemApi = `DELETE /api/v1/cart/items/{sku_id}
Response: 200 OK`;

const mergeCartApi = `POST /api/v1/cart/merge
{ "guest_session_id": "session-abc" }
Response: 200 OK
{ "merged_items": 3, "conflicts_resolved": 1 }`;

const redisCartModel = `# User cart (Hash)
cart:{user_id}  → Hash {
  SKU-456: '{"qty":2,"price_at_add":29.99,"seller_id":"s-1","added_at":"2026-03-14T10:00:00Z"}',
  SKU-789: '{"qty":1,"price_at_add":14.99,"seller_id":"s-2","added_at":"2026-03-14T10:05:00Z"}'
}
TTL: 2592000 (30 days, refreshed on activity)

# Guest cart
cart:guest-{session_id}  → Hash (same structure)
TTL: 86400 (1 day — shorter for guests)

# Saved for later
saved:{user_id}  → Hash { SKU-123: '{"saved_at":"...","price":29.99}' }
TTL: 7776000 (90 days)

# Cart item count (for badge display — avoid HLEN on every page)
cart_count:{user_id}  → INT
TTL: 2592000`;

const pgCartBackup = `CREATE TABLE cart_snapshots (
    user_id         UUID NOT NULL,
    sku_id          VARCHAR(50) NOT NULL,
    quantity        INT NOT NULL,
    price_at_add    DECIMAL(10,2),
    seller_id       VARCHAR(50),
    added_at        TIMESTAMPTZ,
    updated_at      TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (user_id, sku_id)
);

-- Async sync from Redis → PostgreSQL every 5 minutes
-- Used for: analytics (abandonment analysis), Redis disaster recovery`;

const kafkaTopicsCart = `Topic: cart-events  (add, remove, update, checkout, abandon)
  → consumed by: analytics, recommendation engine ("frequently added together")`;

const ftRows = [
  { concern: "Redis node failure", solution: "Redis Cluster (6+ nodes); AOF persistence; data replicated across shards" },
  { concern: "Redis total failure", solution: "Fall back to PostgreSQL backup (slightly stale); rebuild Redis from PG" },
  { concern: "Cart data loss", solution: "Async backup to PostgreSQL every 5 min; client-side localStorage as last resort" },
  { concern: "Duplicate add-to-cart", solution: "Idempotent: HSET is naturally idempotent (same key → overwrite, not duplicate)" },
  { concern: "Price discrepancy", solution: "Always validate at checkout; show warnings on cart page" },
  { concern: "Race condition (merge)", solution: "Redis Lua script for atomic merge; no concurrent merge possible" },
  { concern: "Abandoned cart recovery", solution: "Kafka event on cart inactivity > 1 hour → trigger email reminder" },
];

const deepDiveRedisDynamo = `Redis ⭐ (recommended):
  ✓ Sub-millisecond latency
  ✓ Hash data structure is perfect for cart operations
  ✓ TTL for automatic expiry
  ✓ Lua scripting for atomic operations (merge, validate)
  ✗ Memory-only (need AOF/RDB for persistence)
  ✗ Cost: RAM is expensive at 100 GB scale ($$$)

DynamoDB:
  ✓ Durable (replicated, persistent)
  ✓ Pay-per-request pricing (good for variable load)
  ✓ Auto-scaling
  ✗ Higher latency (5-10 ms vs < 1 ms Redis)
  ✗ No TTL granularity per hash field (only per item)
  ✗ Item size limit 400 KB (fine for carts, but constraint)

Server-side session (e.g., PostgreSQL):
  ✓ Durable, ACID
  ✗ Much higher latency (10-50 ms)
  ✗ Cart reads are very frequent → DB bottleneck
  ✗ Not designed for key-value access patterns

Client-side (localStorage):
  ✓ Zero server cost for guest carts
  ✓ Works offline
  ✗ Not synced across devices
  ✗ Lost on browser clear
  ✗ No server-side analytics

Best practice:
  Guest carts: localStorage (client) + async backup to Redis on significant changes
  Logged-in carts: Redis (primary) + async backup to PostgreSQL
  This minimizes Redis memory usage (no guest cart storage) while keeping fast access`;

const deepDiveAbandonment = `Industry average: 70% of carts are abandoned (never checked out)

Detection:
  Cart has items + no checkout activity for 1 hour → "abandoned"
  
  Kafka event: { user_id, cart_items, total_value, abandoned_at }
  → Triggers:
    1. Email reminder (1 hour): "You left items in your cart"
    2. Push notification (4 hours): "Your cart is waiting"
    3. Email with discount (24 hours): "10% off your cart — use code COMEBACK10"
    4. Final reminder (72 hours): "Items may sell out soon"
  
  Suppress if:
    - User opted out of marketing
    - Cart value < $10 (not worth the email cost)
    - User has completed a purchase since abandonment

Analytics:
  Track: abandonment rate per step (cart → shipping → payment → confirm)
  Identify: at which step users drop off most
  A/B test: different cart UX → measure conversion rate`;



const kafkaEventDesign = `Topic: shopping_cart_system-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "shopping_cart_system-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: shopping_cart_system-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Shopping Cart System: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors(["payment"], []);
export const content: ProblemContent = {
  slug: "67-shopping-cart-system",
  category: "commerce-marketplace",
  difficulty: "medium",
  companies: ["Amazon","Walmart","Shopify","eBay"],
  apiErrorDomains: ["payment"],
  relatedConcepts: ["12-caching-patterns-and-invalidation","13-redis-patterns-for-interview-systems","07-cap-theorem-and-consistency-models","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "67-shopping-cart-system",
  "targetLevel": "senior",
  "preamble": {
    "prompt": "Design Shopping Cart System.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Guest vs logged-in cart merge, Cart ↔ inventory sync, Pricing at checkout?",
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
      "Guest vs logged-in cart merge",
      "Cart ↔ inventory sync",
      "Pricing at checkout",
      "Session management",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Recommendation engine (#48)",
      "Review/rating system (#70)",
      "Warehouse management (WMS) internals"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for shopping cart system in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design Guest vs logged-in cart merge?",
      "answer": "Guest vs logged-in cart merge: When designing guest vs logged-in cart merge in shopping cart system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare guest vs logged-in cart merge to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design cart ↔ inventory sync?",
      "answer": "cart ↔ inventory sync: When designing cart ↔ inventory sync in shopping cart system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare cart ↔ inventory sync to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design pricing at checkout?",
      "answer": "pricing at checkout: When designing pricing at checkout in shopping cart system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare pricing at checkout to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design session management?",
      "answer": "session management: server-side session in Redis with sliding TTL. Session ID in HttpOnly Secure cookie. Invalidate all sessions on password change. Concurrent session limit optional. vs JWT: easier revocation, harder to scale globally.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    },
    {
      "question": "How do you roll out a schema or API change without downtime?",
      "answer": "Expand → dual-write/dual-read → backfill → contract. For shopping cart system: version APIs (v1/v2 parallel), feature-flag new paths, maintain backward compatibility for in-flight clients. Database: add nullable column first, backfill async, then enforce NOT NULL in phase 2. Rollback plan: flip flag off within 5 minutes.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core shopping cart system flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design a Shopping Cart System",
  order: 67,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Add / remove items</strong>: Add products with quantity; update quantity; remove items</li>
          <li><strong>Persist cart across sessions</strong>: Logged-in user&apos;s cart survives app close, device switch</li>
          <li><strong>Guest cart</strong>: Visitors can add items without login; merge cart on sign-in</li>
          <li><strong>Price &amp; availability validation</strong>: Re-validate prices and stock at checkout (cart may sit for days)</li>
          <li><strong>Saved for later</strong>: Move items from cart to &quot;Save for Later&quot; wishlist</li>
          <li><strong>Cart expiry</strong>: Auto-remove items after configurable TTL (e.g., 30 days)</li>
          <li><strong>Promotions</strong>: Apply coupons, show discounted prices, bundle discounts</li>
          <li><strong>Multi-seller</strong>: Items from different sellers in one cart; show per-seller subtotals</li>
          <li><strong>Shipping estimation</strong>: Show estimated delivery date and shipping cost per item</li>
          <li><strong>Cart sharing</strong>: Share cart via link (gift registries, wishlists)</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Cart operations (add/remove/update) in &lt; 50 ms</li>
          <li><strong>High Availability</strong>: 99.99%: cart failure = lost revenue</li>
          <li><strong>Consistency</strong>: Cart state must be consistent across devices in real-time</li>
          <li><strong>Scale</strong>: 100M+ DAU, 500M+ cart operations/day</li>
          <li><strong>Durability</strong>: Cart data survives Redis restart (AOF persistence)</li>
          <li><strong>Session affinity not required</strong>: Any API server can serve any cart (stateless)</li>
          <li><strong>Idempotent</strong>: Duplicate &quot;add to cart&quot; requests don&apos;t double-add</li>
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
      title: "Cart Storage: Why Redis",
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
      title: "Guest Cart → Login Merge",
      icon: "⇌",
      content: (
        <>
          <p>When a guest with 3 items logs in to an existing user cart with 2 items, merge by keeping max quantity for overlapping SKUs. Implemented atomically with Redis Lua script to prevent race conditions on simultaneous logins.</p>
          <CodeBlock code={`Scenario:
  1. Guest adds 3 items to cart (stored by session_id)
     cart:guest-session-abc → { SKU-1: qty 1, SKU-2: qty 2, SKU-3: qty 1 }
  
  2. Guest logs in as user-123
     Existing cart: cart:user-123 → { SKU-2: qty 1, SKU-4: qty 3 }
  
  3. Merge strategy:
     For items in BOTH carts (SKU-2):
       Option A: Keep higher quantity → qty = max(2, 1) = 2
       Option B: Sum quantities → qty = 2 + 1 = 3
       Option C: Keep guest cart quantity (most recent intent) → qty = 2
       
       Amazon uses Option A (max). Most user-friendly.
     
     For items only in guest cart: add to user cart
     For items only in user cart: keep
     
     Result: cart:user-123 → { SKU-1: qty 1, SKU-2: qty 2, SKU-3: qty 1, SKU-4: qty 3 }

  4. Delete guest cart: DEL cart:guest-session-abc`} />
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Price Validation at Checkout",
      icon: "⇌",
      content: (
        <>
          <p>Hybrid approach: store price at add time, compare with current price at checkout. Use current price if lower (customer wins), show warning if higher.</p>
          <CodeBlock code={`Implementation:
  On cart page load:
    cart_items = redis.hgetall("cart:user-123")
    current_prices = catalog_service.batch_get_prices([sku_ids])
    
    for item in cart_items:
      item.current_price = current_prices[item.sku_id]
      item.price_changed = (item.current_price != item.price_at_add)
      item.in_stock = inventory_service.check_stock(item.sku_id)
    
    return cart with annotations`} />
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
          <h4>Add to Cart</h4>
          <CodeBlock code={addToCartApi} />
          <h4>Get Cart</h4>
          <CodeBlock code={getCartApi} />
          <h4>Update Item Quantity</h4>
          <CodeBlock code={updateItemApi} />
          <h4>Remove Item</h4>
          <CodeBlock code={removeItemApi} />
          <h4>Merge Guest Cart</h4>
          <CodeBlock code={mergeCartApi} />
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
          <h4>Redis: Primary Cart Store</h4>
          <CodeBlock code={redisCartModel} />
          <h4>PostgreSQL: Backup + Analytics</h4>
          <CodeBlock code={pgCartBackup} />
          <h4>Kafka Topics</h4>
          <CodeBlock code={kafkaTopicsCart} />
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
              <li>Frame the cart as a session-scoped, high-churn key-value store — Redis Hash per user with 30-day TTL refreshed on activity.</li>
              <li>Explain price-at-add semantics: store the price when the item enters the cart, then flag <code>price_changed</code> on read without silently updating totals.</li>
              <li>Cover guest carts with shorter TTL (1 day) and the merge flow on login — resolve quantity conflicts by summing or keeping higher qty.</li>
              <li>Walk through add/update/remove as O(1) Hash operations with a separate <code>cart_count</code> key for badge display without HLEN scans.</li>
              <li>Mention async PostgreSQL snapshots via Kafka for analytics and disaster recovery — Redis is primary, PG is backup not hot path.</li>
              <li>Discuss multi-seller carts: each line item carries seller_id so checkout can split into separate fulfillment orders.</li>
              <li>Common pitfall: storing the cart in the session cookie or JWT — size limits, no server-side merge, and no cross-device sync.</li>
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
          <h4>Redis vs DynamoDB vs Session Storage for Cart</h4>
          <CodeBlock code={deepDiveRedisDynamo} />
          <h4>Cart Abandonment</h4>
          <CodeBlock code={deepDiveAbandonment} />
        </>
      ),
    },
  ],
};
