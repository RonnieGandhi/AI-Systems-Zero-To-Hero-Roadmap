import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, checkoutFlowAscii, asyncPipelineAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Products", calculation: "Given", value: "500M" },
  { metric: "DAU", calculation: "Given", value: "100M" },
  { metric: "Search QPS", calculation: "Given", value: "200K" },
  { metric: "Orders / day", calculation: "Given", value: "10M" },
  { metric: "Orders / sec", calculation: "10M ÷ 86400 (+ peak factor)", value: "~115 (peak 10K during flash sales)" },
  { metric: "Product page views / day", calculation: "100M DAU × ~50 views", value: "5B" },
  { metric: "Cart operations / day", calculation: "100M DAU × ~5 ops", value: "500M" },
  { metric: "Avg order value", calculation: "Given", value: "$50" },
  { metric: "Daily GMV", calculation: "Given", value: "$500M" },
];

const faultToleranceRows = [
  { concern: "Overselling", solution: "Database-level CHECK (quantity >= 0) + Redis atomic DECR for flash sales" },
  { concern: "Order saga failure", solution: "Compensating transactions roll back in reverse order" },
  { concern: "Payment failure", solution: "Retry with idempotency key; if persistent → cancel order, release inventory" },
  { concern: "Inventory sync (Redis ↔ DB)", solution: "Kafka event on every inventory change; periodic reconciliation job" },
  { concern: "Search index lag", solution: "Acceptable for new products (appear within minutes)" },
  { concern: "Flash sale stampede", solution: "Redis handles stock check; rate limit orders per user; queue overflow to Kafka" },
];

const eavVsNoSql = `Product data is inherently heterogeneous:
  - A T-shirt has: size, color, fabric, fit
  - A laptop has: RAM, CPU, screen_size, GPU, battery_life
  - A book has: ISBN, author, publisher, pages, language
  
MySQL approach:
  Option A: One giant table with 200+ nullable columns → sparse, ugly, slow
  Option B: EAV (Entity-Attribute-Value) pattern → terrible query performance, 
            no type safety, complex JOINs for every attribute
  Option C: JSON column → better, but indexing JSON is limited in MySQL
  
MongoDB / DynamoDB:
  - Each product is a document with ONLY the attributes it needs
  - No schema migration when adding a new product category
  - Rich querying on nested attributes: db.products.find({"attributes.RAM": "16GB"})
  - Secondary indexes on frequently filtered attributes

  // T-shirt document
  { "product_id": "...", "title": "...", "category": "clothing",
    "attributes": { "size": ["S","M","L","XL"], "color": "Blue", "fabric": "Cotton" }}
  
  // Laptop document  
  { "product_id": "...", "title": "...", "category": "electronics",
    "attributes": { "RAM": "16GB", "CPU": "M3 Pro", "screen": "14-inch", "GPU": "10-core" }}

When MySQL IS needed:
  - Orders (ACID transactions, relational: order → items → payments)
  - Inventory (strict consistency, CHECK constraints)
  - User accounts (relational: user → addresses → payment methods)
  → Use MySQL/PostgreSQL for transactional data, MongoDB for catalog`;

const inventoryTradeoffs = `The overselling problem:
  100 users click "Buy" simultaneously for the last item in stock
  Without proper handling → 100 orders created, 99 customers disappointed

Approach 1: Database Lock (Pessimistic)
  BEGIN; SELECT quantity FROM inventory WHERE product_id=? FOR UPDATE;
  -- check quantity >= 1
  UPDATE inventory SET quantity = quantity - 1 WHERE product_id=?;
  COMMIT;
  
  ✓ Guaranteed correctness
  ✗ Lock contention: 100 concurrent requests serialize on one row
  ✗ DB connection pool exhaustion under high load
  ✗ Deadlocks possible with multi-item orders

Approach 2: Atomic Decrement (Optimistic) ⭐
  UPDATE inventory SET quantity = quantity - 1 
  WHERE product_id = ? AND quantity >= 1;
  -- If rows_affected = 1 → success
  -- If rows_affected = 0 → out of stock
  
  ✓ No explicit lock (DB handles atomically)
  ✓ Higher throughput than pessimistic
  ✓ No deadlocks
  ✗ Still hits DB for every request

Approach 3: Redis Pre-Decrement (Flash Sales) ⭐⭐
  Pre-load stock into Redis: SET stock:{product_id} 1000
  On purchase: result = DECR stock:{product_id}
  If result >= 0 → proceed with order (async write to DB)
  If result < 0 → INCR stock:{product_id}; return "sold out"
  
  ✓ Sub-millisecond response
  ✓ Handles 100K+ concurrent requests
  ✓ Perfect for flash sales / limited drops
  ✗ Redis and DB can diverge → need reconciliation
  ✗ If Redis crashes before DB write → sold items "reappear"
  
  Reconciliation: 
    Kafka event on every Redis DECR → async DB update
    Periodic job: compare Redis stock vs DB stock → fix discrepancies

Recommended: Approach 2 for normal operations. Approach 3 for flash sales.`;

const sagaVs2pc = `Order placement spans multiple services:
  1. Inventory Service (reserve stock)
  2. Payment Service (charge customer)
  3. Order Service (create order)
  4. Notification Service (send confirmation)

Two-Phase Commit (2PC):
  Coordinator asks all participants: "Can you commit?"
  All say YES → Coordinator: "COMMIT"
  Any says NO → Coordinator: "ABORT"
  
  ✗ Blocking: if coordinator crashes after "prepare", ALL participants hang
  ✗ High latency (multiple round trips)
  ✗ Tight coupling between services
  ✗ Not practical for microservices across different databases

Saga Pattern ⭐ (Recommended):
  Each step has a COMPENSATING action for rollback:
  
  Step 1: Reserve Inventory      ← Compensate: Release Inventory
  Step 2: Authorize Payment      ← Compensate: Void Authorization  
  Step 3: Create Order           ← Compensate: Cancel Order
  Step 4: Send Notification      ← (no compensation needed)
  
  If Step 2 fails:
    → Execute Compensate Step 1 (release inventory)
    → Return error to user
  
  Orchestration (centralized coordinator) vs Choreography (event-driven):
  
  Orchestration ⭐ (recommended for order flow):
    Order Service is the orchestrator
    Calls each service sequentially, handles failures
    ✓ Clear flow, easy to debug, centralized error handling
    ✗ Orchestrator is a single point of coordination
  
  Choreography (event-driven):
    Each service publishes events, next service reacts
    ✓ Loosely coupled
    ✗ Hard to trace the full flow, "spaghetti events"
    ✗ Harder to implement compensation`;

const esVsDbSearch = `MySQL FULLTEXT index:
  ✓ Simple, no additional infrastructure
  ✗ Limited relevance scoring
  ✗ No faceted search (filter by brand AND price AND rating simultaneously)
  ✗ No fuzzy matching ("iphne" → "iPhone")
  ✗ No autocomplete suggestions
  ✗ Becomes slow with 500M+ products

Elasticsearch ⭐:
  ✓ BM25 relevance scoring (better than TFIDF)
  ✓ Faceted search: aggregations on brand, category, price range, rating
  ✓ Fuzzy matching, synonyms, stemming ("running shoes" matches "run shoe")
  ✓ Autocomplete via completion suggester
  ✓ Horizontally scalable (sharding across nodes)
  ✓ Near real-time indexing (< 1 second from DB write to searchable)
  ✗ Additional infrastructure cost and complexity
  ✗ Not a source of truth (must sync from primary DB)
  
  Sync pattern: 
    Product created/updated in MongoDB → publish to Kafka → 
    ES consumer reads event → indexes in Elasticsearch
    Lag: typically < 2 seconds`;

const cartDesign = `Client-Side (localStorage):
  ✓ Zero server load
  ✓ Works offline
  ✗ Cart lost on device switch or browser clear
  ✗ No cross-device sync
  ✗ Can be manipulated (price tampering)
  Best for: Guest users, lightweight apps

Database (PostgreSQL/MySQL):
  ✓ Persistent across sessions and devices
  ✓ Reliable, ACID
  ✗ DB hit on every cart operation (add/remove/update)
  ✗ Overkill for ephemeral data (most carts are abandoned)
  Best for: When cart data feeds into analytics or ML

Redis ⭐ (Recommended):
  ✓ Sub-millisecond operations
  ✓ Persistent with AOF (survives restart)
  ✓ TTL: auto-expire abandoned carts after 30 days
  ✓ Hash data structure: HSET cart:{user_id} {product_id} {quantity}
  ✗ If Redis loses data → cart is lost (acceptable: user re-adds)
  Best for: Logged-in users at scale

Hybrid (Amazon's approach):
  - Guest: localStorage → merged into Redis on login
  - Logged-in: Redis (primary) + periodic backup to DB
  - Checkout: Re-validate all prices and stock from source of truth`;

const cqrsPattern = `Without CQRS:
  One DB handles both product browsing (reads) and order processing (writes)
  Problem: Black Friday → orders spike → DB under write pressure → 
           product pages slow down → conversion drops

With CQRS (Command Query Responsibility Segregation):
  Write Model: PostgreSQL for orders, inventory (optimized for transactions)
  Read Model: Elasticsearch for search, Redis for product cache, 
              MongoDB read replicas for catalog browsing
  
  Sync: Write events → Kafka → update read models asynchronously
  
  ✓ Reads and writes scale independently
  ✓ Each model optimized for its access pattern
  ✓ Write DB under heavy load doesn't affect read performance
  ✗ Eventual consistency between write and read models
  ✗ More complex architecture
  
  The consistency gap:
    Product price updated → Kafka → Elasticsearch updated (1-2 second delay)
    During this gap, a user might see an old price
    Mitigation: On checkout, ALWAYS re-fetch price from write DB (source of truth)`;



const kafkaEventDesign = `Topic: ecommerce_platform-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "ecommerce_platform-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: ecommerce_platform-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design an E-Commerce Platform (Amazon / Flipkart): async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "22-ecommerce-platform",
      stars: 4,
  category: "commerce-marketplace",
  difficulty: "medium",
  companies: ["Amazon","Walmart","eBay","Shopify"],
  relatedConcepts: ["04-scaling-0-to-1m-users","11-distributed-transactions-2pc-vs-saga","12-caching-patterns-and-invalidation","30-microservices-patterns-strangler-saga-outbox"],
  seniorDepth: {
  "slug": "22-ecommerce-platform",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Classic commerce flow. Nail catalog/search separation, cart with inventory reservation TTL, order state machine, facet search, and payment orchestration with saga/compensation.",
    "arch50": "Add flash sale hot-SKU handling (#68), multi-warehouse inventory, and eventual consistency between search index and catalog.",
    "arch75": "Staff: global inventory split-brain prevention, idempotent payment reconciliation, and how to run Black Friday without overselling."
  },
  "preamble": {
    "prompt": "Design an e-commerce platform like Amazon. Users browse a product catalog, search with filters, add items to cart, checkout, and pay. Support inventory management so overselling doesn't occur.",
    "clarifyingQuestions": [
      {
        "question": "Catalog size and search QPS?",
        "why": "100M SKUs with 50K search QPS drives Elasticsearch cluster sizing vs SQL full-text."
      },
      {
        "question": "Inventory model — single warehouse or multi-warehouse?",
        "why": "Multi-warehouse adds reservation per location and ship-from-nearest logic at checkout."
      },
      {
        "question": "Cart reservation TTL — how long hold inventory?",
        "why": "15 min standard; too short = checkout anxiety; too long = inventory locked during flash sales."
      },
      {
        "question": "Payment — authorize at checkout or capture at ship?",
        "why": "Auth-hold at checkout + capture at ship is standard; affects order state machine and compensation on cancel."
      }
    ],
    "inScope": [
      "Product catalog and category hierarchy",
      "Search with facets/filters",
      "Shopping cart with inventory reservation",
      "Order state machine (create → pay → fulfill → ship)",
      "Payment orchestration with failure compensation"
    ],
    "outOfScope": [
      "Recommendation engine (#48)",
      "Review/rating system (#70)",
      "Warehouse management / WMS internals",
      "Fraud detection (#75) — assume basic rules exist"
    ],
    "assumptions": [
      "100M SKUs, 10M DAU, 100K orders/day peak",
      "50K search QPS peak, 10:1 browse-to-buy ratio",
      "15-min cart reservation TTL",
      "Single payment provider with auth + capture API"
    ]
  },
  "probes": [
    {
      "question": "How do you structure the product catalog?",
      "answer": "Separate Catalog Service (source of truth) from Search Index (denormalized read model). Catalog DB (PostgreSQL/CockroachDB): products, variants (SKU), attributes, pricing, category tree (closure table or materialized path). Product page reads from catalog cache (Redis) keyed by SKU. Category browsing: pre-computed category → product_id lists in Redis, paginated. Price changes: event to Kafka → invalidate cache + async search index update. Staff: avoid storing inventory count in catalog — that's Inventory Service's domain (separate bounded context).",
      "level": "senior"
    },
    {
      "question": "Cart + inventory reservation — prevent overselling during checkout.",
      "answer": "On 'Add to Cart': soft reservation NOT yet — just cart line item in Redis/DB. On 'Proceed to Checkout': Inventory Service reserves stock: UPDATE inventory SET available = available - qty WHERE sku = ? AND available >= qty (optimistic) or SELECT FOR UPDATE (pessimistic for hot SKUs). Success → reservation_id with 15-min TTL (Redis key reservation:{id} + DB row). Cart binds to reservation_id. TTL expiry: background job releases reservation (available += qty). On payment success: reservation → committed (permanent decrement). On payment fail/timeout: release reservation. Two users, 1 item left: second checkout gets 409 Out of Stock at reservation step, not after payment.",
      "level": "senior"
    },
    {
      "question": "Order state machine — states, transitions, and failure handling.",
      "answer": "States: CREATED → PAYMENT_PENDING → PAID → FULFILLING → SHIPPED → DELIVERED | CANCELLED | REFUNDED. CREATED: order persisted with line items + reservation_ids. PAYMENT_PENDING: payment auth initiated (idempotency key = order_id). PAID: auth confirmed → reservation committed → emit order.paid to fulfillment. FULFILLING: warehouse picks/packs. SHIPPED: tracking number assigned; payment captured (if auth+capture split). CANCELLED: from CREATED/PAYMENT_PENDING (release reservation) or PAID (refund saga). Every transition: event sourced to Kafka for downstream (email, analytics, search index stock update). Outbox pattern ensures DB write + event publish atomicity.",
      "level": "senior"
    },
    {
      "question": "Search with facets — architecture and consistency.",
      "answer": "Elasticsearch index: document per SKU with denormalized fields (title, brand, category_path, price, avg_rating, in_stock boolean, attributes as nested). Facets: terms aggregation on brand, category, price ranges, color. Query flow: Search API → ES bool query (text match + filter facets) → return SKU IDs + aggregations for filter UI. Catalog changes → CDC (Debezium) → Kafka → indexer updates ES doc. Lag: 1–5 sec acceptable for browse; 'in_stock' facet may be stale — product page does live inventory check. Reindex strategy: blue-green index alias swap for schema changes. Avoid facet counts from DB at query time — too slow at 100M SKUs.",
      "level": "senior"
    },
    {
      "question": "Payment orchestration — auth succeeds but order commit fails?",
      "answer": "Saga pattern with compensation. Happy path: reserve inventory → create order → auth payment → commit inventory → mark PAID. Failure after auth: compensation runs — void auth (payment provider API), release reservation, mark order CANCELLED. Idempotency: payment provider keyed by order_id; void is safe to retry. Orchestrator (Temporal/Camunda or hand-rolled state machine) persists saga state; on crash, resumes from last step. Staff: never capture before ship confirmation for long-lead items — auth hold expires in 7 days (Visa rules). Re-auth cron for orders stuck in FULFILLING > 5 days.",
      "level": "staff"
    },
    {
      "question": "Flash sale — 10K units, 100K users hit checkout simultaneously?",
      "answer": "Hot SKU path: pessimistic row lock too slow (serializes 100K requests). Use Redis DECR with pre-loaded stock counter: DECR sku:123:available → if >= 0, reservation token granted; else rollback INCR. Counter synced from DB pre-sale; reconciliation job fixes drift post-sale. Queue excess users: 'You are #4,521 in line' with WebSocket position updates (see #68). Rate-limit add-to-cart per user. CDN-cache product page but NEVER cache inventory count. Accept ~0.1% oversell with post-sale cancellation + compensation as last resort — business decision.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Monolith commerce",
      "description": "Single Rails/Java monolith: catalog + cart + orders + inventory in one PostgreSQL. SQL LIKE search. Synchronous payment. Simple status enum on orders.",
      "components": [
        "Monolith",
        "PostgreSQL",
        "SQL search",
        "Sync payment"
      ],
      "trigger": "Search p99 > 2 sec at 1M SKUs; oversell incident during promotion"
    },
    {
      "phase": "Phase 2 — Service split + search index",
      "description": "Extract Catalog, Inventory, Order, Payment services. Elasticsearch for search/facets. Redis cart + reservation TTL. Kafka for order events. Payment saga with auth/capture split.",
      "components": [
        "Microservices",
        "Elasticsearch",
        "Redis reservations",
        "Kafka events",
        "Payment saga"
      ],
      "trigger": "Black Friday: 10× order volume; inventory contention causes 503s"
    },
    {
      "phase": "Phase 3 — Scale + multi-warehouse",
      "description": "Multi-warehouse inventory with ship-from-nearest at checkout. Redis hot-SKU counters for flash sales. CockroachDB for global inventory. Temporal for durable sagas. Real-time stock sync to ES via CDC.",
      "components": [
        "Multi-warehouse inventory",
        "Redis hot counters",
        "Temporal sagas",
        "CDC to ES",
        "Global DB"
      ],
      "trigger": "International expansion requires inventory split across regions"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Search p99 latency",
        "target": "< 200ms",
        "rationale": "Browse experience — direct revenue impact"
      },
      {
        "metric": "Checkout success rate",
        "target": "99.5%",
        "rationale": "Includes payment + reservation — lost cart = lost revenue"
      },
      {
        "metric": "Oversell rate",
        "target": "< 0.01%",
        "rationale": "Trust and fulfillment cost"
      },
      {
        "metric": "Order event processing lag",
        "target": "< 30 sec",
        "rationale": "Downstream fulfillment trigger"
      }
    ],
    "incidents": [
      {
        "scenario": "Elasticsearch cluster yellow — facet counts wrong",
        "detection": "Search latency 3× baseline; missing facet buckets; unassigned shards alert",
        "mitigation": "Route search to replica index; disable non-critical facets; accelerate replica recovery; product pages still serve from catalog cache"
      },
      {
        "scenario": "Reservation leak — inventory counts drift to zero without sales",
        "detection": "Available stock = 0 but no pending orders; reservation table has expired rows not released",
        "mitigation": "Run release job manually; fix TTL reaper bug; reconcile Redis counters from DB; pause sales on affected SKUs"
      },
      {
        "scenario": "Payment double-charge on retry",
        "detection": "Customer support tickets; payment provider shows duplicate auth for same order_id",
        "mitigation": "Idempotency keys enforced at gateway; void duplicate auths; root cause in client retry without idempotency header"
      }
    ],
    "costDrivers": [
      "Elasticsearch: 100M docs × 3 KB avg × 3 replicas ≈ 900 GB RAM cluster — dominant search cost",
      "Payment fees: 100K orders × $50 AOV × 2.9% ≈ $145K/day",
      "Kafka order events: low volume vs catalog CDC — CDC at 10K changes/sec during reindex is the spike"
    ],
    "multiRegion": "Catalog replicated globally (read-heavy). Inventory partitioned by warehouse region — checkout routes to regional inventory service. Orders pinned to region of ship-from warehouse. Payment in local currency via regional provider. Search index per region (locale-specific ranking)."
  }
} as any,
  title: "Design an E-Commerce Platform (Amazon / Flipkart)",
  order: 22,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Product Catalog</strong>: Browse, search, filter products with details, images, reviews</li>
          <li><strong>Shopping Cart</strong>: Add/remove items, persist across sessions</li>
          <li><strong>Checkout & Payment</strong>: Place orders with multiple payment methods</li>
          <li><strong>Order Management</strong>: Track order status (placed → shipped → delivered → returned)</li>
          <li><strong>Inventory Management</strong>: Real-time stock tracking, prevent overselling</li>
          <li><strong>Search</strong>: Full-text search with filters (category, price range, rating, brand)</li>
          <li><strong>Recommendations</strong>: "Customers who bought this also bought...", "Frequently bought together"</li>
          <li><strong>Reviews & Ratings</strong>: Write/read product reviews</li>
          <li><strong>Seller Management</strong>: Sellers list products, manage inventory, view sales dashboards</li>
          <li><strong>Notifications</strong>: Order confirmation, shipping updates, delivery alerts</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>High Availability</strong>: 99.99%: downtime = lost revenue</li>
          <li><strong>Low Latency</strong>: Search results &lt; 200 ms, page loads &lt; 500 ms</li>
          <li><strong>Scalability</strong>: 500M+ products, 100M+ DAU, 10M+ orders/day</li>
          <li><strong>Strong Consistency</strong>: Inventory and payments MUST be strongly consistent</li>
          <li><strong>Eventual Consistency</strong>: Product reviews, recommendations can be eventually consistent</li>
          <li><strong>Flash Sale Support</strong>: Handle 100× traffic spikes during sales events (Prime Day, Black Friday)</li>
          <li><strong>Idempotent Payments</strong>: No double-charging</li>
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
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Product Catalog Service</h3>
            <ul>
              <li><strong>Why MongoDB/DynamoDB</strong>: Products have highly variable schemas (clothing has size/color; electronics has specs; books have ISBN). Document DB handles schema flexibility well</li>
              <li><strong>Caching</strong>: Hot products in Redis (product pages accessed 1000s of times per minute)</li>
              <li><strong>Product data</strong>: title, description, images (CDN URLs), price, seller, attributes, category tree</li>
            </ul>
          </section>

          <section>
            <h3>Search Service (Elasticsearch)</h3>
            <ul>
              <li><strong>Index</strong>: Product title, description, brand, category, tags</li>
              <li><strong>Filters</strong> (aggregations): category facets, price range, rating, availability, brand, seller</li>
              <li><strong>Ranking</strong>: BM25 text relevance × sales velocity × rating × sponsored boost</li>
              <li><strong>Autocomplete</strong>: Prefix matching on product names and brands</li>
            </ul>
          </section>

          <section>
            <h3>Cart Service</h3>
            <ul>
              <li><strong>Logged-in users</strong>: Cart stored in <strong>Redis</strong> (fast, persistent with AOF): Key: <code>cart:{'\u007b'}user_id{'\u007d'}</code>, TTL: 30 days</li>
              <li><strong>Guest users</strong>: Cart stored in browser localStorage; merged on login</li>
              <li><strong>Price consistency</strong>: Cart stores the price at add-time; on checkout, re-validate current prices</li>
              <li><strong>Stock validation</strong>: On checkout, verify items are still in stock</li>
            </ul>
          </section>

          <section>
            <h3>Inventory Service: Critical for Correctness</h3>
            <p><strong>Solution</strong>: Pessimistic locking with database transactions</p>
            <CodeBlock language="sql" code={`BEGIN TRANSACTION;
  SELECT quantity FROM inventory WHERE product_id = ? AND seller_id = ? FOR UPDATE;
  UPDATE inventory SET quantity = quantity - ? WHERE product_id = ? AND seller_id = ?;
COMMIT;`} />
            <p><strong>For flash sales (extreme concurrency)</strong>: Pre-load stock into Redis; <code>DECR inventory:{'\u007b'}product_id{'\u007d'}</code> is atomic → no race conditions.</p>
          </section>

          <section>
            <h3>Order Service: Saga-Based Orchestration</h3>
            <AsciiDiagram diagram={checkoutFlowAscii} />
            <CodeBlock language="text" code={`1. Validate Cart       → Cart Service
2. Reserve Inventory   → Inventory Service (lock stock)
3. Calculate Total     → Pricing Service (apply coupons, tax, shipping)
4. Process Payment     → Payment Service (authorize)
5. Create Order        → Order Service (persist order)
6. Confirm Inventory   → Inventory Service (deduct stock)
7. Notify              → Notification Service (email, push)

If step 4 fails → Compensate: Release Inventory (step 2)
If step 5 fails → Compensate: Refund Payment + Release Inventory`} />
          </section>

          <section>
            <h3>Payment Service</h3>
            <ul>
              <li>Integrates with payment gateways (Stripe, PayPal, RazorPay)</li>
              <li><strong>Idempotency</strong>: Every payment attempt has a unique <code>idempotency_key</code> → retry-safe</li>
              <li><strong>Two-phase</strong>: Authorize on order placement → Capture on shipment confirmation</li>
            </ul>
          </section>

          <section>
            <h3>Recommendation Service</h3>
            <ul>
              <li><strong>Collaborative filtering</strong> (batch Spark job): Mine co-purchase patterns from order history</li>
              <li><strong>Content-based</strong>: Similar products by attributes (brand, category, price range)</li>
              <li><strong>Session-based</strong>: Real-time recommendations from current session</li>
              <li>Pre-computed recommendations stored in Redis → served in &lt; 50ms</li>
            </ul>
          </section>

          <section>
            <h3>Async Event Pipeline (Kafka)</h3>
            <AsciiDiagram diagram={asyncPipelineAscii} />
            <ul>
              <li><strong>Topics</strong>: <code>order-events</code>, <code>product-events</code>, <code>inventory-events</code>, <code>user-events</code>, <code>click-events</code></li>
              <li><strong>Consumers</strong>: ES Indexer, Analytics Pipeline (ClickHouse), Recommendation Pipeline, Fraud Detection, Notification Service, Data Lake (S3)</li>
              <li>Decouples services: if Notification Service is down, orders still process</li>
            </ul>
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
            <h3>Search Products</h3>
            <CodeBlock language="http" code={`GET /api/v1/products/search?q=wireless+headphones&category=electronics&price_min=20&price_max=200&sort=relevance&page=1`} />
          </section>

          <section>
            <h3>Get Product</h3>
            <CodeBlock language="http" code={`GET /api/v1/products/{product_id}
Response: 200 OK
{
  "product_id": "...",
  "title": "Sony WH-1000XM5",
  "price": 349.99,
  "discount_price": 279.99,
  "rating": 4.7,
  "in_stock": true,
  "attributes": {"color": "Black", "connectivity": "Bluetooth 5.2"}
}`} />
          </section>

          <section>
            <h3>Place Order</h3>
            <CodeBlock language="http" code={`POST /api/v1/orders
{
  "shipping_address_id": "addr-uuid",
  "payment_method_id": "pm-uuid",
  "promo_code": "SAVE10"
}
Response: 201 Created
{
  "order_id": "order-uuid",
  "status": "placed",
  "total": 299.99
}`} />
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
            <h3>MongoDB: Product Catalog</h3>
            <CodeBlock language="json" code={`{
  "_id": "product-uuid",
  "title": "Sony WH-1000XM5 Headphones",
  "category_path": ["Electronics", "Audio", "Headphones"],
  "brand": "Sony",
  "price": 349.99,
  "discount_price": 279.99,
  "attributes": {"color": "Black", "connectivity": "Bluetooth 5.2"},
  "rating": 4.7,
  "review_count": 12543
}`} />
          </section>

          <section>
            <h3>PostgreSQL: Orders (ACID required)</h3>
            <CodeBlock language="sql" code={`CREATE TABLE orders (
    order_id UUID PRIMARY KEY,
    user_id UUID NOT NULL,
    status VARCHAR(20),
    subtotal DECIMAL(12,2),
    total DECIMAL(12,2),
    payment_status VARCHAR(20),
    placed_at TIMESTAMP,
    INDEX idx_user (user_id, placed_at DESC)
);`} />
          </section>

          <section>
            <h3>Redis: Cart & Flash Sale</h3>
            <CodeBlock language="text" code={`# Cart
Key:    cart:{user_id}
Value:  Hash { product_id → JSON{quantity, price, seller_id} }
TTL:    2592000 (30 days)

# Flash sale inventory (atomic operations)
Key:    flash:stock:{product_id}
Value:  integer (remaining stock)`} />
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
            <h3>Flash Sale Architecture</h3>
            <ol>
              <li><strong>Pre-warming</strong>: Load limited stock (e.g., 1000 units) into Redis</li>
              <li><strong>Rate limiting</strong>: Max 1 purchase per user per product</li>
              <li><strong>Queue-based</strong>: Frontend shows "You're in the queue" → background processes orders sequentially</li>
              <li><strong>Redis atomic</strong>: DECR flash:stock:{'\u007b'}product_id{'\u007d'} {'->'} if result &gt;= 0, proceed; else, sold out</li>
              <li><strong>Async order processing</strong>: Order details queued in Kafka → order workers process</li>
            </ol>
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
            <h3>Multi-Seller / Marketplace Model</h3>
            <ul>
              <li>One order can contain items from multiple sellers: each shipped independently</li>
              <li>Payment split: Platform takes 15-30% commission; rest goes to seller</li>
            </ul>
          </section>

          <section>
            <h3>Warehouse & Fulfillment</h3>
            <ul>
              <li>Multiple warehouses per region → route order to nearest warehouse with stock</li>
              <li>Fulfillment service tracks: pick → pack → ship → in-transit → delivered</li>
            </ul>
          </section>

          <section>
            <h3>Price and Promotion Engine</h3>
            <ul>
              <li>Dynamic pricing: Competitor monitoring, demand-based pricing</li>
              <li>Coupon types: flat discount, percentage, free shipping, buy-one-get-one</li>
              <li>Promo validation on checkout: verify eligibility, expiry, usage limits</li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Open with catalog browse (massively read-heavy) vs checkout (write-heavy, consistency-critical) — two traffic shapes, two paths.</li>
              <li>Explain CQRS: write model for orders/inventory, read-optimized replicas or search index for product discovery.</li>
              <li>Cover inventory reservation with Distributed Lock Manager or DB row lock during checkout — overselling is the failure mode interviewers probe.</li>
              <li>Discuss search via Elasticsearch synced by CDC pipeline, not SQL LIKE queries on the primary DB.</li>
              <li>Mention cart as session-scoped Redis state with async persistence, decoupled from order placement.</li>
              <li>Common pitfall: single monolithic database for catalog, cart, and orders — peak sale traffic on reads kills checkout writes.</li>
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
            <h3>Why MongoDB/DynamoDB for Product Catalog (Not MySQL)?</h3>
            <CodeBlock language="text" code={eavVsNoSql} />
          </section>

          <section>
            <h3>Inventory Management: The Hardest Problem</h3>
            <CodeBlock language="text" code={inventoryTradeoffs} />
          </section>

          <section>
            <h3>Saga Pattern vs 2PC for Distributed Transactions</h3>
            <CodeBlock language="text" code={sagaVs2pc} />
          </section>

          <section>
            <h3>Search: Elasticsearch vs Database Full-Text Search</h3>
            <CodeBlock language="text" code={esVsDbSearch} />
          </section>

          <section>
            <h3>Cart Design: Redis vs Database vs Client-Side</h3>
            <CodeBlock language="text" code={cartDesign} />
          </section>

          <section>
            <h3>Why Separate Read and Write Databases (CQRS)?</h3>
            <CodeBlock language="text" code={cqrsPattern} />
          </section>
        </div>
      ),
    },
  ],
};
