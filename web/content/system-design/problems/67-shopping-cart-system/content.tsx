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



const kafkaEventDesign = `Topic: cart-events
  Partitions: 64
  Partition key: user_id (preserves per-user cart event ordering)
  Retention: 7 days
  Replication factor: 3, min.insync.replicas: 2

Producer: Cart Service on mutation (idempotent producer)
  Event: { event_id, user_id, action: "add"|"remove"|"update"|"checkout"|"abandon", items[], total_value, timestamp }

Consumer groups:
  1. abandonment-recovery — no checkout 1hr → email reminder (suppress if purchased or cart < $10)
  2. analytics — ClickHouse cart funnel analysis (70% abandonment industry avg)
  3. recommendation — "frequently added together" co-occurrence mining
  4. pg-backup — async snapshot Redis cart → PostgreSQL every 5 min

Sync path: cart CRUD in Redis < 5ms; publish event fire-and-forget
Async path: abandonment emails and analytics never block add-to-cart
DLQ: cart-events-dlq; alert when abandonment consumer lag > 300s`;

const commonApiErrors = buildApiErrors(["payment"], []);
export const content: ProblemContent = {
  slug: "67-shopping-cart-system",
  category: "commerce-marketplace",
  difficulty: "medium",
  companies: ["Amazon", "Walmart", "Shopify", "eBay"],
  apiErrorDomains: ["payment"],
  relatedConcepts: ["12-caching-patterns-and-invalidation", "13-redis-patterns-for-interview-systems", "07-cap-theorem-and-consistency-models", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "67-shopping-cart-system",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Redis Hash per user cart, sub-ms reads, TTL 30 days, guest vs logged-in split.",
      "arch50": "Lua merge on login, price_at_add vs checkout validation, async PG backup.",
      "arch75": "Staff: 50M carts × 2 KB = 100 GB Redis, 50K peak ops/sec, abandonment Kafka emails."
    },
    "preamble": {
      "prompt": "Design a shopping cart for e-commerce: add/update/remove items, guest and logged-in carts, merge on login, validate prices at checkout.",
      "clarifyingQuestions": [
        { "question": "Guest vs logged-in storage?", "why": "20M guest carts/day — localStorage + Redis vs 50M user carts in Redis." },
        { "question": "Price at add vs at checkout?", "why": "price_at_add stored; checkout revalidates against catalog." },
        { "question": "Cart durability?", "why": "Redis primary + async PG backup every 5 min for DR." },
        { "question": "Peak cart ops/sec?", "why": "6K avg, 50K peak during sales drives Redis cluster sizing." }
      ],
      "inScope": ["Add/update/remove items", "Guest cart", "Login merge", "Price validation", "Saved for later", "Abandonment events"],
      "outOfScope": ["Inventory reserve (#66)", "Payment (#24)", "Recommendations"],
      "assumptions": ["50M active carts, 6K ops/sec avg 50K peak, 100 GB Redis, 10% conversion"]
    },
    "probes": [
      { "question": "Why Redis for logged-in carts?", "answer": "Cart read on every page view — PostgreSQL 10-50ms vs Redis <1ms. Hash cart:{user_id} field per SKU with JSON {qty, price_at_add, seller_id}. HSET idempotent. 50M × 2 KB = 100 GB — fits Redis Cluster with AOF.", "level": "senior" },
      { "question": "Guest cart strategy?", "answer": "localStorage on client for zero server cost. Significant changes async backup to cart:guest-{session} Redis TTL 1 day. On login, merge into user cart via Lua script — max quantity for overlaps (Amazon pattern).", "level": "senior" },
      { "question": "Price validation at checkout?", "answer": "Store price_at_add on HSET. Cart page batch_get_prices from catalog. price_changed flag if current lower (apply current) or higher (warn user). Checkout always charges current catalog price — cart is intent not contract.", "level": "senior" },
      { "question": "Redis failure?", "answer": "Async PG snapshot every 5 min — rebuild Redis from cart_snapshots. Stale up to 5 min. Client localStorage last resort for guests.", "level": "staff" },
      { "question": "Abandoned cart recovery?", "answer": "Kafka cart-events: no checkout 1 hr → email reminder. Suppress if purchased or cart < $10. 70% abandonment industry avg — drives revenue recovery.", "level": "staff" },
      { "question": "50K peak ops/sec?", "answer": "Redis Cluster shards by user_id hash. cart_count:{user_id} INT for badge avoids HLEN. Lua merge atomic — no double-merge on concurrent login.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1 — PostgreSQL session cart", "description": "Server-side session table.", "components": ["PostgreSQL"], "trigger": "Read bottleneck" },
      { "phase": "Phase 2 — Redis + PG backup", "description": "Hash carts, async snapshot.", "components": ["Redis Cluster", "PG snapshots"], "trigger": "50M DAU" },
      { "phase": "Phase 3 — Guest localStorage + abandonment", "description": "Client guest carts, Kafka abandonment pipeline.", "components": ["localStorage", "Kafka cart-events"], "trigger": "20M guest carts/day" }
    ],
    "operational": {
      "slos": [
        { "metric": "Cart read p99", "target": "< 5 ms", "rationale": "Every page load" },
        { "metric": "Add to cart p99", "target": "< 20 ms", "rationale": "HSET + publish event" },
        { "metric": "Data loss", "target": "< 5 min RPO", "rationale": "PG backup interval" }
      ],
      "incidents": [
        { "scenario": "Redis cluster failover", "detection": "Elevated latency", "mitigation": "Rebuild from PG; serve degraded" },
        { "scenario": "Merge race on login", "detection": "Duplicate SKU rows", "mitigation": "Lua script only path" }
      ],
      "costDrivers": ["Redis 100 GB RAM", "PG snapshot IOPS", "Abandonment email volume"],
      "multiRegion": "Cart regional — user shops in home region; merge on global login complex — pin to account home region."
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
        <>
          <p>Start by asking your interviewer what belongs in scope. For a shopping cart, confirm guest vs logged-in behavior, cart merge on login, and whether checkout-time price validation is in-band for this round.</p>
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
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will care most about low-latency cart mutations and cross-device consistency. Mention Redis early — it justifies sub-50 ms adds without session affinity.</p>
          <ul>
            <li><strong>Low Latency</strong>: Cart operations (add/remove/update) in &lt; 50 ms</li>
            <li><strong>High Availability</strong>: 99.99%: cart failure = lost revenue</li>
            <li><strong>Consistency</strong>: Cart state must be consistent across devices in real-time</li>
            <li><strong>Scale</strong>: 100M+ DAU, 500M+ cart operations/day</li>
            <li><strong>Durability</strong>: Cart data survives Redis restart (AOF persistence)</li>
            <li><strong>Session affinity not required</strong>: Any API server can serve any cart (stateless)</li>
            <li><strong>Idempotent</strong>: Duplicate &quot;add to cart&quot; requests don&apos;t double-add</li>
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
          <p>Run this math before you size Redis. DAU and operations-per-user tell you shard count; average cart size drives memory per key.</p>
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
            <p className="text-sm text-muted">In the room: mention guest-to-logged-in cart merge early — atomic Lua merge on login is a classic follow-up question.</p>
          </div>

          <p>Walk your interviewer through the guest vs logged-in split first. Logged-in carts live in Redis for fast reads; guests keep carts on-device until login triggers an atomic merge. Checkout revalidates prices and stock against catalog and inventory services — I draw that as a separate validation hop at the bottom.</p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Cart Storage: Why Redis",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>Next we walk through each box on the diagram. I start with cart storage because nearly every page load hits it — your interviewer will probe why Redis over PostgreSQL.</p>
          <p>
            Cart reads happen on nearly every page load, so logged-in state lives in Redis Hashes with
            sub-millisecond latency. Guest carts stay on-device until login triggers a Lua merge into the user key.
          </p>
          <section>
            <p>Cart events stream to Kafka for analytics and backup — call out that this is off the critical add-to-cart path.</p>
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
          <p>Guest-to-user merge is a classic edge case. Walk through the overlap scenario — your interviewer wants to hear atomic Lua, not read-modify-write races.</p>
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
          <p>Carts can sit for days — price and stock drift is inevitable. Explain your stale-price policy before diving into the batch lookup flow.</p>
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

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Cart as session-scoped Redis Hash with 30-day TTL (5 min)</li>
                  <li>Price-at-add semantics stored with each line item (6 min)</li>
                  <li>Guest carts (1-day TTL) and atomic merge on login (5 min)</li>
                  <li>Add/update/remove as O(1) Hash ops with version field (5 min)</li>
                  <li>Async PostgreSQL snapshots via Kafka for analytics (4 min)</li>
                </ul>
              </li>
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
          <p>Cart storage trades durability against speed — Redis for hot paths vs PostgreSQL for audit and abandoned-cart analytics.</p>
          <h4>Redis vs DynamoDB vs Session Storage for Cart</h4>
          <CodeBlock code={deepDiveRedisDynamo} />
          <h4>Cart Abandonment</h4>
          <CodeBlock code={deepDiveAbandonment} />
        </>
      ),
    },
  ],
};
