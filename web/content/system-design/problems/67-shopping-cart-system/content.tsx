import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList } from "@/content/components";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

const capacityRows = [
  { metric: "DAU with active carts", calculation: "Given (assumption documented in value)", value: "50M" },
  { metric: "Cart operations / day", calculation: "50M users x ~10 ops/day", value: "500M" },
  { metric: "Cart operations / sec", calculation: "500M ÷ 86400", value: "~6K (peak 50K during sales)" },
  { metric: "Avg items per cart", calculation: "Given (typical workload assumption)", value: "5" },
  { metric: "Cart data per user", calculation: "Given", value: "~2 KB" },
  { metric: "Total cart data", calculation: "50M x 2 KB", value: "100 GB" },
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
HSET cart:{user_id} SKU-456 '{"qty":2,"price_at_add":29.99,"seller_id":"s-1","added_at":"2026-03-14T10:00:00Z"}'
HSET cart:{user_id} SKU-789 '{"qty":1,"price_at_add":14.99,"seller_id":"s-2","added_at":"2026-03-14T10:05:00Z"}'
EXPIRE cart:{user_id} 2592000  # 30 days, refreshed on activity

# Guest cart (same Hash structure, shorter TTL for anonymous guests)
EXPIRE cart:guest-{session_id} 86400  # 1 day

# Saved for later
HSET saved:{user_id} SKU-123 '{"saved_at":"...","price":29.99}'
EXPIRE saved:{user_id} 7776000  # 90 days

# Cart item count (for badge display to avoid HLEN on every page)
SET cart_count:{user_id} 3
EXPIRE cart_count:{user_id} 2592000`;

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

-- Asynchronous sync from Redis to PostgreSQL every 5 minutes
-- Used for: analytics (abandonment analysis) and Redis disaster recovery`;

const ftRows = [
  { concern: "Redis node failure", solution: "Redis Cluster with 6 or more nodes, AOF persistence, and data replicated across shards." },
  { concern: "Redis total failure", solution: "Fall back to PostgreSQL backup with slightly stale state, then rebuild Redis keys from PostgreSQL." },
  { concern: "Cart data loss", solution: "Asynchronous backup to PostgreSQL every 5 minutes, with client-side localStorage as last resort." },
  { concern: "Duplicate add-to-cart", solution: "Idempotent mutations because HSET overwrites identical keys instead of creating duplicate records." },
  { concern: "Price discrepancy", solution: "Always validate at checkout and display clear price drift warnings on the cart page." },
  { concern: "Race condition during merge", solution: "Redis Lua script for atomic merge so concurrent merge attempts cannot collide." },
  { concern: "Abandoned cart recovery", solution: "Kafka event published after 1 hour of cart inactivity to trigger notification workflows." },
];

export const content: ProblemContent = {
  slug: "67-shopping-cart-system",
  quickCard: {
    kind: "hld",
    archetype: "A high-churn per-user key-value store where Redis Hashes give sub-millisecond cart reads and the hard parts are guest merge, price drift and recovery.",
    decisions: [
      { choice: "Redis Hash per cart with one field per SKU", why: "`HSET` is O(1) and naturally idempotent, so retries cannot inflate quantities. `cart:{user_id}` keeps a 30-day TTL refreshed on activity." },
      { choice: "Guest carts in localStorage with a 1-day Redis backup", why: "Anonymous carts stay off server memory and only sync to `cart:guest-{session_id}` on key actions." },
      { choice: "Atomic Lua merge on login keeping the max quantity", why: "A read-modify-write would race across concurrent logins. Overlapping SKUs keep the higher quantity." },
      { choice: "Store `price_at_add` and revalidate at checkout", why: "A lower current price applies and a higher one sets `price_changed` for confirmation. A cart is intent, not a locked price." },
      { choice: "Async PostgreSQL snapshots every 5 minutes", why: "They give Redis disaster recovery and abandonment analytics off the hot path, bounding data loss to 5 minutes." },
    ],
    numbers: [
      { label: "daily active users with carts", value: "50M" },
      { label: "peak cart operations per second", value: "50K" },
      { label: "total cart data in Redis", value: "100 GB" },
      { label: "cart read latency target", value: "< 5 ms" },
    ],
    failures: [
      { what: "Redis loses all cart data", fix: "Serve stale reads from PostgreSQL `cart_snapshots`, then rebuild the Redis keys from it. At most 5 minutes is lost." },
      { what: "Two logins merge the same guest cart", fix: "Run the merge as a single Redis Lua script so concurrent attempts cannot create duplicate SKUs or wrong quantities." },
      { what: "A cart sits idle while prices change", fix: "On read, batch-fetch catalog prices and flag `price_changed`. Checkout revalidates and asks the user to confirm any increase." },
    ],
    followUps: [
      "How do you detect abandoned carts without spamming users with reminders?",
      "Why Redis over DynamoDB or a PostgreSQL session table for logged-in carts?",
      "How does a multi-seller cart split into orders at checkout?",
    ],
  },
  category: "commerce-marketplace",
  difficulty: "medium",
  companies: ["Amazon", "Walmart", "Shopify", "eBay"],
  apiErrorDomains: ["payment"],
  relatedConcepts: ["12-caching-patterns-and-invalidation", "13-redis-patterns-for-interview-systems", "07-cap-theorem-and-consistency-models", "31-system-design-interview-patterns"],
  seniorDepth: {
    slug: "67-shopping-cart-system",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Redis Hash per user cart, sub-millisecond reads, 30-day TTL, and clear guest vs logged-in separation.",
      arch50: "Atomic Lua script merge on login, price-at-add vs checkout catalog validation, and asynchronous PostgreSQL snapshots.",
      arch75: "Staff: sizing for 50M carts across 100 GB Redis RAM, 50K peak operations per second, and Kafka-driven abandonment funnels."
    },
    preamble: {
      prompt: "Design an e-commerce shopping cart system supporting add, update, and remove actions, guest and logged-in carts, login cart merging, and price validation at checkout.",
      clarifyingQuestions: [
        { question: "Guest vs logged-in storage strategy?", why: "20M guest carts per day using client localStorage and Redis compared to 50M persistent user carts in Redis." },
        { question: "Price capture at add time vs checkout?", why: "Price at add time is recorded in the cart line item, whereas checkout revalidates against the catalog service." },
        { question: "Cart durability requirements?", why: "Redis serves as primary fast store with asynchronous PostgreSQL backups every 5 minutes for disaster recovery." },
        { question: "Peak cart operations per second?", why: "Average 6K operations per second scaling to 50K during promotional sales determines Redis cluster shard sizing." }
      ],
      inScope: ["Add, update, and remove cart items", "Guest cart management", "Login cart merge", "Checkout price validation", "Save for later wishlist", "Cart abandonment events"],
      outOfScope: ["Inventory reservation lifecycle", "Payment processing", "Recommendations"],
      assumptions: ["50M active carts, 6K average operations per second with 50K peak, 100 GB Redis footprint, and 10% conversion rate."]
    },
    probes: [
      { question: "Why choose Redis for logged-in carts over a relational database?", answer: "Cart reads occur on almost every page view. PostgreSQL requires 10 to 50 ms compared to sub-millisecond latency in Redis. Using a Hash keyed by cart:{user_id} with field per SKU and JSON metadata makes HSET naturally idempotent. Storing 50M carts at 2 KB each requires 100 GB, which easily fits a Redis Cluster with AOF persistence.", level: "senior" },
      { question: "How should guest carts be handled without overloading memory?", answer: "Guest carts store initially in browser localStorage for zero server overhead. On critical interactions, state asynchronously syncs to Redis under cart:guest-{session} with a short 1-day TTL. On login, an atomic Redis Lua script merges the guest cart into the user cart, applying max quantity for overlapping items.", level: "senior" },
      { question: "How is price drift resolved when carts sit for days?", answer: "The system stores price_at_add in the Redis hash field. On cart page load, a batch lookup checks current prices from the catalog service. If the current price is lower, the lower price applies. If higher, a price_changed flag warns the user. Checkout always charges current catalog price because a cart represents shopping intent rather than a locked contract.", level: "senior" },
      { question: "How does the system recover from catastrophic Redis failure?", answer: "An asynchronous worker writes cart snapshots to PostgreSQL every 5 minutes. If Redis experiences catastrophic data loss, worker nodes reconstruct Redis keys from the PostgreSQL cart_snapshots table, bounding data loss to at most 5 minutes. Client localStorage provides additional resilience for active sessions.", level: "staff" },
      { question: "How does the cart abandonment pipeline function?", answer: "The cart service publishes to a Kafka cart-events topic. An abandonment processor monitors inactivity, and if no checkout occurs within 1 hour it triggers email or notification reminders. Suppression filters skip users who completed orders or hold low cart values under $10.", level: "staff" },
      { question: "How do we handle 50K peak operations per second without hot-spotting?", answer: "Redis Cluster partitions data across shards using a hash of user_id. Cart item counts are mirrored in cart_count:{user_id} integer keys for header badge display, eliminating repetitive HLEN calls. Atomic Lua scripts prevent duplicate cart merges if multiple login requests arrive concurrently.", level: "senior" }
    ],
    evolution: [
      { phase: "Phase 1: PostgreSQL session cart", description: "Server-side relational session table for initial low-traffic launch.", components: ["PostgreSQL"], trigger: "Database read latency bottleneck" },
      { phase: "Phase 2: Redis Cluster with PostgreSQL backup", description: "In-memory Redis Hash storage with asynchronous PostgreSQL snapshot backups.", components: ["Redis Cluster", "PostgreSQL Snapshots"], trigger: "Scaling past 50M daily active users" },
      { phase: "Phase 3: Client guest carts and Kafka abandonment pipeline", description: "Browser localStorage for anonymous guests and an asynchronous Kafka pipeline for abandonment marketing.", components: ["localStorage", "Kafka cart-events"], trigger: "20M guest carts per day and cart abandonment recovery needs" }
    ],
    operational: {
      slos: [
        { metric: "Cart read p99", target: "< 5 ms", rationale: "Executed on every navigation and page load" },
        { metric: "Add to cart p99", target: "< 20 ms", rationale: "Performs Redis HSET and publishes Kafka event" },
        { metric: "Data loss RPO", target: "< 5 min", rationale: "Corresponds to PostgreSQL backup sync interval" }
      ],
      incidents: [
        { scenario: "Redis cluster failover", detection: "Elevated cart API latency and circuit breaker trips", mitigation: "Serve reads from PostgreSQL replica fallback while the cluster re-elects masters" },
        { scenario: "Merge race on login", detection: "Duplicate SKU rows or inconsistent quantities reported", mitigation: "Enforce execution exclusively through atomic Redis Lua scripts" }
      ],
      costDrivers: ["Redis 100 GB RAM allocation", "PostgreSQL snapshot IOPS", "High-volume abandonment email delivery"],
      multiRegion: "Cart storage is regional because users shop primarily in their home region. To handle cross-region travel, login requests route to the user home region Redis cluster to maintain consistency."
    }
  },
  title: "Design a Shopping Cart System",
  order: 67,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by aligning with your interviewer on the system scope. For an e-commerce shopping cart, confirm guest vs logged-in behaviors, cart merge semantics on login, and whether price revalidation or checkout inventory reservation belongs in-band.</p>
          <ul>
            <li><strong>Add and remove items</strong>: Add products with specified quantities, update quantities dynamically, and remove items.</li>
            <li><strong>Persist cart across sessions</strong>: Ensure a logged-in user cart survives application termination and synchronizes across multiple devices.</li>
            <li><strong>Guest cart support</strong>: Allow anonymous visitors to accumulate items without authentication and merge items cleanly upon login.</li>
            <li><strong>Price and availability validation</strong>: Recheck catalog prices and inventory stock at checkout time because carts can sit idle for weeks before purchase. For stock reservation mechanics, see the <Link prefetch={false} href="/system-design/problems/66-inventory-management-system" className="content-internal-link">Inventory Management System</Link>.</li>
            <li><strong>Saved for later</strong>: Allow users to move items out of the active cart into a persistent secondary wishlist.</li>
            <li><strong>Configurable cart expiry</strong>: Automatically expire abandoned guest and user carts according to retention policies (such as 30 days).</li>
            <li><strong>Promotions and discounts</strong>: Apply coupon codes, bundle pricing, and display itemized order discounts.</li>
            <li><strong>Multi-seller carts</strong>: Support items sourced from multiple vendors within one cart, displaying per-seller subtotals before handoff to the <Link prefetch={false} href="/system-design/problems/69-order-management-system" className="content-internal-link">Order Management System</Link>.</li>
            <li><strong>Shipping estimation</strong>: Calculate estimated shipping fees and delivery timelines based on item dimensions and destination zip code.</li>
            <li><strong>Cart sharing</strong>: Allow customers to export and share read-only cart links for gift registries and collaboration.</li>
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
          <p>Interviewers focus primarily on low-latency mutations and consistent cross-device synchronization. Introducing an in-memory key-value pattern early justifies sub-50 ms updates without tying connections to session affinity.</p>
          <ul>
            <li><strong>Low Latency</strong>: Process cart mutations (add, update, delete) in under 50 ms p99, with cart read latencies under 5 ms.</li>
            <li><strong>High Availability</strong>: Achieve 99.99% uptime because cart service degradation immediately stalls checkout conversion and revenue.</li>
            <li><strong>Consistency</strong>: Guarantee real-time cross-device consistency for logged-in accounts using centralized session storage.</li>
            <li><strong>Scale</strong>: Support 50M daily active cart users and handle 500M daily operations, scaling up to 50K operations per second during major events such as a <Link prefetch={false} href="/system-design/problems/68-flash-sale-system" className="content-internal-link">Flash Sale System</Link>.</li>
            <li><strong>Durability</strong>: Ensure cart state survives Redis server restarts via append-only file (AOF) persistence and periodic relational database snapshots.</li>
            <li><strong>Stateless Application Layer</strong>: Eliminate sticky sessions so any API gateway or cart worker instance can serve any incoming request.</li>
            <li><strong>Idempotency</strong>: Ensure duplicate network requests or retries do not inadvertently increment item quantities.</li>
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
          <p>Calculate memory and throughput bounds before finalizing the cluster topology. Active daily users and operations per user determine partition count, while average item volume dictates memory sizing.</p>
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
            <p className="text-sm text-muted">In the room: mention the guest-to-authenticated cart merge early, because atomic Lua scripts on login represent a classic follow-up topic.</p>
          </div>

          <p>Guide the interviewer through the guest vs logged-in architectural split. Authenticated carts reside directly in Redis for fast reads, whereas anonymous guests retain state on-device until login triggers an atomic merge. Final checkout rechecks prices and item stock against catalog and inventory clusters, separated into a dedicated validation hop.</p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Cart Storage Architecture: Redis Hash Pattern",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>In-Memory Key-Value Storage</h3>
            <p>
              Cart reads occur on almost every storefront page navigation, so authenticated cart data is maintained in Redis Hashes with sub-millisecond access. For a broader overview of caching tiers, review <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">Redis Patterns</Link> and <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns</Link>. Anonymous guest carts remain on the client device until login triggers an atomic Lua script merge into the primary user key.
            </p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Cart state changes stream asynchronously to Kafka for analytics and relational snapshots, completely decoupled from the latency-sensitive add-to-cart path.</p>
            <p><strong>Topic: cart-events.</strong> 64 partitions. Partition key: <code>user_id</code> (preserves per-user cart event ordering). Retention: 7 days. Replication factor: 3, <code>min.insync.replicas: 2</code>.</p>
            <p>Producer: Cart Service on mutation (idempotent producer). Event: <code>{'{ event_id, user_id, action: "add" | "remove" | "update" | "checkout" | "abandon", items[], total_value, timestamp }'}</code>.</p>
            <FlowList items={[
              { title: "abandonment-recovery.", children: "Triggers recovery emails if no checkout occurs within 1 hour (suppressed if purchased or cart < $10)." },
              { title: "analytics.", children: "Ingests cart funnels into ClickHouse to evaluate drop-offs." },
              { title: "recommendation.", children: "Mines \"frequently added together\" co-occurrence patterns." },
              { title: "pg-backup.", children: "Asynchronous snapshots from Redis cart to PostgreSQL every 5 minutes." },
            ]} />
            <p>Sync path: cart CRUD in Redis executes in under 5 ms, and the cart service publishes events asynchronously. Async path: abandonment emails and analytics processing never block the add-to-cart request. DLQ: <code>cart-events-dlq</code>, alerting when abandonment consumer lag exceeds 300 seconds.</p>
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Guest Cart to Login Merge",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Atomic Merge Workflow</h3>
            <p>Merging guest carts into existing user carts is a critical edge case. Interviewers expect an atomic transaction model rather than vulnerable read-modify-write patterns that risk race conditions.</p>
            <p>When a guest with 3 items signs in to an account that already contains 2 items, the service merges entries by taking the maximum quantity for overlapping SKUs. Executing this logic via a Redis Lua script ensures complete atomicity against concurrent login sessions.</p>
            <FlowList items={[
              { title: "Build the guest cart.", children: <>Guest adds 3 items to cart (stored by <code>session_id</code>): <code>cart:guest-session-abc -&gt; {"{ SKU-1: qty 1, SKU-2: qty 2, SKU-3: qty 1 }"}</code>.</> },
              { title: "Log in.", children: <>Guest logs in as user-123 with existing cart: <code>cart:user-123 -&gt; {"{ SKU-2: qty 1, SKU-4: qty 3 }"}</code>.</> },
              { title: "Merge.", children: "For items only in the guest cart, insert into the user cart. For items only in the user cart, retain unchanged." },
              { title: "Delete the guest cart.", children: "DEL cart:guest-session-abc." },
            ]} />
            <p>For items present in BOTH carts (SKU-2), the choices are:</p>
            <ContentTable
              headers={["Option", "Quantity rule", "Result"]}
              rows={[
                { option: "Option A", "Quantity rule": "Keep higher quantity", result: "qty = max(2, 1) = 2" },
                { option: "Option B", "Quantity rule": "Sum quantities", result: "qty = 2 + 1 = 3" },
                { option: "Option C", "Quantity rule": "Retain guest cart quantity as most recent intent", result: "qty = 2" },
              ]}
            />
            <p>Standard e-commerce convention selects Option A (max quantity) for optimal user experience. Result: <code>cart:user-123 -&gt; {"{ SKU-1: qty 1, SKU-2: qty 2, SKU-3: qty 1, SKU-4: qty 3 }"}</code>.</p>
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Price Validation and Stale Data Handling",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Checkout Price Verification</h3>
            <p>Shopping carts frequently sit untouched for days or weeks, making product price changes and inventory depletion inevitable. Clarify your stale-pricing policy before detailing batch lookup flows.</p>
            <p>The system adopts a hybrid resolution policy: capture item price at initial add time, then reconcile against current catalog rates during checkout. If the current price is lower, the customer receives the discount. If higher, the UI flags the increase and prompts confirmation before charging.</p>
            <p>On cart page load:</p>
            <CodeBlock language="python" code={`cart_items = redis.hgetall("cart:user-123")
current_prices = catalog_service.batch_get_prices([sku_ids])

for item in cart_items:
    item.current_price = current_prices[item.sku_id]
    item.price_changed = (item.current_price != item.price_at_add)
    item.in_stock = inventory_service.check_stock(item.sku_id)

# Return cart with annotations`} />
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
            <h3>Cart Mutation and Query Endpoints</h3>
            <p>All endpoints enforce idempotent semantics. Line items identify by product SKU, and modifications validate through standard REST verbs.</p>
            <h4>Add to Cart</h4>
            <CodeBlock language="http" code={addToCartApi} />
            <h4>Get Cart</h4>
            <CodeBlock language="http" code={getCartApi} />
            <h4>Update Item Quantity</h4>
            <CodeBlock language="http" code={updateItemApi} />
            <h4>Remove Item</h4>
            <CodeBlock language="http" code={removeItemApi} />
            <h4>Merge Guest Cart</h4>
            <CodeBlock language="http" code={mergeCartApi} />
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
            <h3>Redis Primary Cart Store</h3>
            <p>User and guest carts utilize Redis Hash structures to provide O(1) mutations and reads per line item without serializing the full cart array.</p>
            <CodeBlock language="redis" code={redisCartModel} />
          </section>
          <section>
            <h3>PostgreSQL Backup and Analytics Schema</h3>
            <p>Asynchronous workers persist snapshot records into relational tables to power recovery tooling and cart abandonment analytics.</p>
            <CodeBlock language="sql" code={pgCartBackup} />
          </section>
          <section>
            <h3>Kafka Event Streaming Specifications</h3>
            <p>Cart state transitions publish to streaming topics to feed recommendation systems and customer recovery campaigns.</p>
            <p><strong>Topic: cart-events</strong> (actions: add, remove, update, checkout, abandon). Consumed by the analytics pipeline and recommendation engine (&quot;frequently added together&quot;).</p>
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
                <strong>25-minute pacing strategy</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Prioritize core architecture before diving into deep multi-region or analytics pipelines.</p>
                <ul className="minute-cut-list">
                  <li>Cart modeled as session-scoped Redis Hash with 30-day TTL (5 min)</li>
                  <li>Price-at-add semantics stored with each line item (6 min)</li>
                  <li>Guest carts with 1-day TTL and atomic Lua merge on login (5 min)</li>
                  <li>Add, update, and remove mutations via O(1) Hash operations with version tracking (5 min)</li>
                  <li>Asynchronous PostgreSQL snapshots via Kafka for disaster recovery (4 min)</li>
                </ul>
              </li>
              <li>Frame the cart as a session-scoped, high-churn key-value store using a Redis Hash per user with a 30-day TTL refreshed on activity.</li>
              <li>Explain price-at-add semantics: store the initial price when the item enters the cart, then flag <code>price_changed</code> on read without silently updating totals.</li>
              <li>Cover guest carts with shorter TTL (1 day) and the merge flow on login, resolving quantity conflicts by summing or keeping the higher quantity.</li>
              <li>Walk through add, update, and remove as O(1) Hash operations with a separate <code>cart_count</code> key for header badge display without full hash scans.</li>
              <li>Detail asynchronous PostgreSQL snapshots via Kafka for analytics and disaster recovery, keeping Redis as primary while PostgreSQL serves as a backup rather than residing on the hot path.</li>
              <li>Discuss multi-seller carts: each line item carries seller identification so checkout can split line items into separate fulfillment orders in the <Link prefetch={false} href="/system-design/problems/69-order-management-system" className="content-internal-link">Order Management System</Link>.</li>
              <li>Common pitfall: storing the cart in session cookies or JWT tokens introduces strict size limits, prevents server-side cart merging, and eliminates cross-device synchronization.</li>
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
            <h3>Storage Engine Comparison</h3>
            <p>Cart storage balances durability against throughput, leveraging Redis for hot mutation paths and PostgreSQL for audit trails and abandoned-cart analytics.</p>
            <ContentTable
              headers={["Storage", "Advantages", "Disadvantages"]}
              rows={[
                { storage: "Redis (Recommended)", advantages: "Sub-millisecond latency. Hash data structure matches cart operations directly. Native TTL for automatic expiration. Lua scripting for atomic operations (merge, validate)", disadvantages: "In-memory storage (requires AOF and RDB for persistence). Higher RAM cost at 100 GB scale" },
                { storage: "DynamoDB", advantages: "Fully managed persistence and replication. Pay-per-request pricing suitable for variable loads. Automatic scaling", disadvantages: "Higher latency (5 to 10 ms compared to sub-millisecond Redis). No TTL granularity per hash field (TTL applies per item). Item size limit of 400 KB" },
                { storage: "Server-side session (e.g., PostgreSQL)", advantages: "Fully durable with ACID guarantees", disadvantages: "Much higher latency (10 to 50 ms). Frequent cart reads create a database bottleneck. Relational schemas are suboptimal for rapid key-value access" },
                { storage: "Client-side (localStorage)", advantages: "Zero server cost for guest carts. Operates offline", disadvantages: "Does not synchronize across devices. Lost if browser data is cleared. Lacks server-side analytics visibility" },
              ]}
            />
            <p>Best practice: guest carts use localStorage on the client with asynchronous backup to Redis on key actions, and logged-in carts use Redis as primary store with asynchronous backup to PostgreSQL. This strategy minimizes Redis memory consumption while sustaining low read latency.</p>
          </section>
          <section>
            <h3>Cart Abandonment Strategy</h3>
            <p>Recovering abandoned carts requires identifying inactivity thresholds and orchestrating targeted notification workflows without generating spam.</p>
            <p>Industry benchmark: approximately 70% of shopping carts are abandoned without checkout. A cart containing items with no checkout activity for 1 hour is flagged as abandoned.</p>
            <p>The Kafka event is <code>{"{ user_id, cart_items, total_value, abandoned_at }"}</code>. It triggers these downstream workflows:</p>
            <FlowList items={[
              { title: "Email reminder after 1 hour.", children: "\"You left items in your cart\"" },
              { title: "Push notification after 4 hours.", children: "\"Your cart is waiting\"" },
              { title: "Email with discount after 24 hours.", children: "\"10% off your cart with code COMEBACK10\"" },
              { title: "Final reminder after 72 hours.", children: "\"Items in your cart may sell out soon\"" },
            ]} />
            <p>Suppression rules skip a user who has opted out of marketing communications, a cart whose total value is under $10 (email cost exceeds expected margin), and a user who has completed an order since the abandonment event.</p>
            <p>Analytics track conversion rates at each checkout funnel stage (cart to shipping to payment to confirmation), identify the specific drop-off step with highest friction, and support A/B testing on cart layouts and incentives to lift conversion rates.</p>
          </section>
        </div>
      ),
    },
  ],
};
