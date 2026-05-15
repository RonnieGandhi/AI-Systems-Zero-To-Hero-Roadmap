import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";

const capacityRows = [
  { metric: "DAU with active carts", value: "50M" },
  { metric: "Cart operations / day", value: "500M" },
  { metric: "Cart operations / sec", value: "~6K (peak 50K during sales)" },
  { metric: "Avg items per cart", value: "5" },
  { metric: "Cart data per user", value: "~2 KB" },
  { metric: "Total cart data", value: "50M Ã— 2 KB = 100 GB" },
  { metric: "Guest carts / day", value: "20M (many abandoned)" },
  { metric: "Cart-to-order conversion", value: "~10%" },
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
cart:{user_id}  â†’ Hash {
  SKU-456: '{"qty":2,"price_at_add":29.99,"seller_id":"s-1","added_at":"2026-03-14T10:00:00Z"}',
  SKU-789: '{"qty":1,"price_at_add":14.99,"seller_id":"s-2","added_at":"2026-03-14T10:05:00Z"}'
}
TTL: 2592000 (30 days, refreshed on activity)

# Guest cart
cart:guest-{session_id}  â†’ Hash (same structure)
TTL: 86400 (1 day â€” shorter for guests)

# Saved for later
saved:{user_id}  â†’ Hash { SKU-123: '{"saved_at":"...","price":29.99}' }
TTL: 7776000 (90 days)

# Cart item count (for badge display â€” avoid HLEN on every page)
cart_count:{user_id}  â†’ INT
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

-- Async sync from Redis â†’ PostgreSQL every 5 minutes
-- Used for: analytics (abandonment analysis), Redis disaster recovery`;

const kafkaTopicsCart = `Topic: cart-events  (add, remove, update, checkout, abandon)
  â†’ consumed by: analytics, recommendation engine ("frequently added together")`;

const ftRows = [
  { concern: "Redis node failure", solution: "Redis Cluster (6+ nodes); AOF persistence; data replicated across shards" },
  { concern: "Redis total failure", solution: "Fall back to PostgreSQL backup (slightly stale); rebuild Redis from PG" },
  { concern: "Cart data loss", solution: "Async backup to PostgreSQL every 5 min; client-side localStorage as last resort" },
  { concern: "Duplicate add-to-cart", solution: "Idempotent: HSET is naturally idempotent (same key â†’ overwrite, not duplicate)" },
  { concern: "Price discrepancy", solution: "Always validate at checkout; show warnings on cart page" },
  { concern: "Race condition (merge)", solution: "Redis Lua script for atomic merge; no concurrent merge possible" },
  { concern: "Abandoned cart recovery", solution: "Kafka event on cart inactivity > 1 hour â†’ trigger email reminder" },
];

const deepDiveRedisDynamo = `Redis â­ (recommended):
  âœ“ Sub-millisecond latency
  âœ“ Hash data structure is perfect for cart operations
  âœ“ TTL for automatic expiry
  âœ“ Lua scripting for atomic operations (merge, validate)
  âœ— Memory-only (need AOF/RDB for persistence)
  âœ— Cost: RAM is expensive at 100 GB scale ($$$)

DynamoDB:
  âœ“ Durable (replicated, persistent)
  âœ“ Pay-per-request pricing (good for variable load)
  âœ“ Auto-scaling
  âœ— Higher latency (5-10 ms vs < 1 ms Redis)
  âœ— No TTL granularity per hash field (only per item)
  âœ— Item size limit 400 KB (fine for carts, but constraint)

Server-side session (e.g., PostgreSQL):
  âœ“ Durable, ACID
  âœ— Much higher latency (10-50 ms)
  âœ— Cart reads are very frequent â†’ DB bottleneck
  âœ— Not designed for key-value access patterns

Client-side (localStorage):
  âœ“ Zero server cost for guest carts
  âœ“ Works offline
  âœ— Not synced across devices
  âœ— Lost on browser clear
  âœ— No server-side analytics

Best practice:
  Guest carts: localStorage (client) + async backup to Redis on significant changes
  Logged-in carts: Redis (primary) + async backup to PostgreSQL
  This minimizes Redis memory usage (no guest cart storage) while keeping fast access`;

const deepDiveAbandonment = `Industry average: 70% of carts are abandoned (never checked out)

Detection:
  Cart has items + no checkout activity for 1 hour â†’ "abandoned"
  
  Kafka event: { user_id, cart_items, total_value, abandoned_at }
  â†’ Triggers:
    1. Email reminder (1 hour): "You left items in your cart"
    2. Push notification (4 hours): "Your cart is waiting"
    3. Email with discount (24 hours): "10% off your cart â€” use code COMEBACK10"
    4. Final reminder (72 hours): "Items may sell out soon"
  
  Suppress if:
    - User opted out of marketing
    - Cart value < $10 (not worth the email cost)
    - User has completed a purchase since abandonment

Analytics:
  Track: abandonment rate per step (cart â†’ shipping â†’ payment â†’ confirm)
  Identify: at which step users drop off most
  A/B test: different cart UX â†’ measure conversion rate`;

export const content: ProblemContent = {
  slug: "67-shopping-cart-system",
  title: "Design a Shopping Cart System",
  order: 67,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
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
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Cart operations (add/remove/update) in &lt; 50 ms</li>
          <li><strong>High Availability</strong>: 99.99% â€” cart failure = lost revenue</li>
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
      icon: "âŠž",
      content: <ContentTable headers={["Metric", "Value"]} rows={capacityRows} />,
    },
    {
      type: "high-level-design",
      title: "High-Level Design",
      icon: "â¬¡",
      content: <AsciiDiagram diagram={architectureAscii} />,
    },
    {
      type: "component-deep-dive",
      title: "Cart Storage: Why Redis",
      icon: "â‡Œ",
      content: (
        <>
          <p>Cart access patterns: Read cart on every page, Write on add/remove/update, TTL after 30 days of inactivity, ~2 KB per cart, 50M active carts Ã— 2 KB = 100 GB â†’ fits in Redis Cluster.</p>
          <CodeBlock code={`Option 1: Hash (one hash per cart) â­
  Key: cart:{user_id}
  Field: sku_id
  Value: JSON { quantity, price_at_add, seller_id, added_at }
  
  HSET cart:user-123 SKU-456 '{"qty":2,"price":29.99,"seller":"s-1","added":"..."}'
  HGET cart:user-123 SKU-456
  HDEL cart:user-123 SKU-456
  HGETALL cart:user-123  â†’ entire cart
  HLEN cart:user-123     â†’ item count
  
  âœ“ O(1) add/remove/update per item
  âœ“ O(N) to fetch entire cart (N = items, typically 5-10)
  âœ“ Natural per-item granularity

Option 2: Sorted Set (for ordering by add time)
  Key: cart:{user_id}
  Score: timestamp
  Member: JSON { sku_id, quantity, price }
  
  âœ— Harder to update specific item
  âœ— Members must be unique â†’ can't have same JSON twice

Decision: Hash is the right structure for shopping carts.

TTL management:
  EXPIRE cart:user-123 2592000  (30 days)
  On every cart operation: refresh the TTL (touch)
  Inactive for 30 days â†’ auto-deleted`} />
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Guest Cart â†’ Login Merge",
      icon: "â‡Œ",
      content: (
        <>
          <p>When a guest with 3 items logs in to an existing user cart with 2 items, merge by keeping max quantity for overlapping SKUs. Implemented atomically with Redis Lua script to prevent race conditions on simultaneous logins.</p>
          <CodeBlock code={`Scenario:
  1. Guest adds 3 items to cart (stored by session_id)
     cart:guest-session-abc â†’ { SKU-1: qty 1, SKU-2: qty 2, SKU-3: qty 1 }
  
  2. Guest logs in as user-123
     Existing cart: cart:user-123 â†’ { SKU-2: qty 1, SKU-4: qty 3 }
  
  3. Merge strategy:
     For items in BOTH carts (SKU-2):
       Option A: Keep higher quantity â†’ qty = max(2, 1) = 2
       Option B: Sum quantities â†’ qty = 2 + 1 = 3
       Option C: Keep guest cart quantity (most recent intent) â†’ qty = 2
       
       Amazon uses Option A (max). Most user-friendly.
     
     For items only in guest cart: add to user cart
     For items only in user cart: keep
     
     Result: cart:user-123 â†’ { SKU-1: qty 1, SKU-2: qty 2, SKU-3: qty 1, SKU-4: qty 3 }

  4. Delete guest cart: DEL cart:guest-session-abc`} />
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Price Validation at Checkout",
      icon: "â‡Œ",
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
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "â—«",
      content: (
        <>
          <h4>Redis â€” Primary Cart Store</h4>
          <CodeBlock code={redisCartModel} />
          <h4>PostgreSQL â€” Backup + Analytics</h4>
          <CodeBlock code={pgCartBackup} />
          <h4>Kafka Topics</h4>
          <CodeBlock code={kafkaTopicsCart} />
        </>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "â›¨",
      content: <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />,
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "â‡†",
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

