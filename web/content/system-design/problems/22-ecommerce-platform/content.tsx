import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, checkoutFlowAscii, asyncPipelineAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList } from "@/content/components";

const capacityRows = [
  { metric: "SKUs", calculation: "Given", value: "500M" },
  { metric: "DAU", calculation: "Given", value: "100M" },
  { metric: "Search QPS", calculation: "Given", value: "200K" },
  { metric: "Orders / day", calculation: "Given", value: "10M" },
  { metric: "Orders / sec", calculation: "10M ÷ 86,400", value: "~116 avg, ~10K peak during flash sales" },
  { metric: "Product page views / day", calculation: "100M DAU x ~50 views", value: "5B" },
  { metric: "Cart operations / day", calculation: "100M DAU x ~5 ops", value: "500M" },
  { metric: "Avg order value", calculation: "Given", value: "$50" },
  { metric: "Daily GMV", calculation: "Given", value: "$500M" },
];

const faultToleranceRows = [
  { concern: "Overselling", solution: "The primary database enforces inventory invariants with transactional updates and nonnegative quantity constraints. Redis provides flash sale admission control, while durable reservation confirmation and reconciliation keep database stock authoritative" },
  { concern: "Order saga failure", solution: "The Saga executes idempotent compensating actions for completed steps that support compensation" },
  { concern: "Payment failure", solution: "Retry with an idempotency key. If authorization fails, cancel the pending order and release the inventory reservation. If the provider result is ambiguous, reconcile the provider state before compensating" },
  { concern: "Inventory sync (Redis vs DB)", solution: "Publish Kafka inventory events for asynchronous cache updates and run periodic reconciliation against the primary database" },
  { concern: "Search index lag", solution: "A 1 to 5 second discovery lag is typical, with longer lag possible during backlog. Checkout always revalidates authoritative price and live inventory" },
  { concern: "Flash sale stampede", solution: "Redis admission control, per user rate limits, a virtual waiting room, and Kafka buffering absorb bursts without making Redis the inventory source of truth" },
];

const inventoryTradeoffsSql = `-- Concurrency challenge:
-- 100 users click "Buy Now" simultaneously for the last remaining item in stock.
-- Without concurrency controls, 100 orders are created and 99 customers are disappointed.

-- Approach 1: Pessimistic Row Locking (SELECT FOR UPDATE)
BEGIN TRANSACTION;
SELECT available_quantity FROM inventory WHERE product_id = 'prod_123' AND seller_id = 'seller_456' FOR UPDATE;
-- Verify: available_quantity >= 1
UPDATE inventory SET available_quantity = available_quantity - 1 WHERE product_id = 'prod_123' AND seller_id = 'seller_456';
COMMIT;

-- Trade-offs:
-- Guaranteed correctness under high concurrency.
-- Lock contention serializes 100 concurrent requests on a single row.
-- For multi item orders, update inventory rows in a deterministic product order to reduce deadlock risk.
-- Risk of database connection pool exhaustion under sustained contention.

-- Approach 2: Atomic Conditional Decrement (Optimistic) [Recommended for standard operations]
UPDATE inventory
SET available_quantity = available_quantity - 1
WHERE product_id = 'prod_123' AND seller_id = 'seller_456' AND available_quantity >= 1;

-- Execution logic:
-- If rows_affected = 1: Stock successfully reserved, proceed to payment authorization.
-- If rows_affected = 0: Insufficient stock, reject checkout with an out of stock response.
-- Trade-offs:
-- No explicit application held row lock, eliminating lock wait bottlenecks.
-- Higher throughput for this single row conditional update. Larger multi item transactions can still encounter contention, so use a deterministic update order.
-- Every reservation request still incurs a relational database write.`;

const inventoryTradeoffsLua = `-- Approach 3: Redis In-Memory Admission Control [Recommended for high velocity flash sales]
-- Setup: Preload available inventory:
SET flash:stock:seller_456:prod_123 1000

-- Use one Lua script so check and decrement are atomic.
-- If stock is available, decrement and return the remaining count.
-- If stock is exhausted, return -1 without changing the counter.
local stock = redis.call('GET', KEYS[1])
if not stock or tonumber(stock) <= 0 then
  return -1
end
return redis.call('DECR', KEYS[1])

-- Application flow:
-- Returned value >= 0: Admit the request and issue a provisional reservation token.
-- Durable Inventory Service then confirms the token with the primary database.
-- Durable reservation failure: invalidate the token and reconcile the Redis counter.
-- Returned value -1: Reject the request as sold out.

-- Trade-offs:
-- Sub-millisecond admission latency, sustaining over 100,000 requests per second at the Redis gate.
-- Redis memory state and database state can temporarily drift during failures, so Redis is not the final source of truth.
-- Requires durable reservation processing, idempotent requests, and periodic reconciliation to synchronize Redis state with the primary database.

-- Recommendation:
-- Use Approach 2 for standard catalog purchasing.
-- Use Approach 3 for limited-quantity flash sales and high velocity promotional drops.`;


const kafkaEventDesign = `topics:
  product_events:
    partitions: 128
    partition_key: product_id
    ordering: "Guaranteed per product_id partition order"
    retention: 7 days
    producers:
      - Catalog database change stream or CDC connector (create, update, delete)
    consumers:
      - Elasticsearch indexer
      - Recommendation pipeline
      - Catalog cache invalidator

  order_events:
    partitions: 64
    partition_key: order_id
    retention: 30 days
    retention_purpose: "Fulfillment tracking and compliance replay"
    producers:
      - Order Service transactional outbox relay (state machine transitions)
    consumers:
      - Notification Service
      - Analytics pipeline (ClickHouse)
      - Fraud check engine
      - Warehouse fulfillment trigger
    deduplication:
      idempotency_key: "composite(order_id, transition, version)"

  inventory_events:
    partitions: 64
    partition_key: "product_id + seller_id"
    ordering: "Guaranteed per inventory item partition order"
    producers:
      - Inventory Service transactional outbox relay (reserve, release, commit)
    consumers:
      - Redis hot-stock synchronization
      - Elasticsearch in_stock facet updater
      - Periodic reconciliation job

  user_click_events:
    partitions: 64
    partition_key: user_id
    producers:
      - Cart Service
      - Frontend telemetry beacons
    consumers:
      - Recommendation pipeline
      - Data lake (S3)

cluster_configuration:
  replication_factor: 3
  min_insync_replicas: 2
  producer_idempotence: true
  dead_letter_queues:
    - order-events-dlq
    - product-events-dlq
  max_retries_before_dlq: 3

execution_paths:
  sync_path: "validate cart, calculate authoritative total, reserve inventory, persist order and outbox record, return HTTP 201"
  async_path: "outbox relay publishes order-events after commit, followed by asynchronous fulfillment triggers, Elasticsearch indexing, notifications, analytics ingestion, and recommendation refresh"`;

const ecommerceApiInterface = `// Domain models and client interfaces for product discovery, cart, and checkout

export interface ProductSummary {
  productId: string;
  title: string;
  price: number;
  currency: string;
  discountPrice?: number;
  rating: number;
  reviewCount: number;
  thumbnailUrl: string;
  inStock: boolean;
}

export interface SearchProductsRequest {
  query: string;
  category?: string;
  brand?: string;
  priceMin?: number;
  priceMax?: number;
  sortBy?: "relevance" | "price_asc" | "price_desc" | "rating";
  page?: number;
  cursor?: string; // use for deep pagination at scale
  pageSize?: number;
}

export interface SearchProductsResponse {
  products: ProductSummary[];
  totalMatches: number;
  page: number;
  nextCursor?: string | null;
  facets: {
    categories: Array<{ name: string; count: number }>;
    brands: Array<{ name: string; count: number }>;
    priceRanges: Array<{ range: string; count: number }>;
  };
}

export interface SellerOffer {
  sellerId: string;
  price: number;
  discountPrice?: number;
  currency: string;
  inStock: boolean;
  fulfillmentType?: "platform" | "seller";
}

export interface ProductDetail extends ProductSummary {
  description: string;
  imageUrls: string[];
  sellerId?: string;
  offers?: SellerOffer[];
  categoryPath: string[];
  attributes: Record<string, string | string[]>;
}

export interface CartItem {
  productId: string;
  sellerId: string;
  quantity: number;
  addedPrice: number;
  currentPrice: number;
}

export interface CartState {
  userId: string;
  items: CartItem[];
  subtotal: number;
  updatedAt: string;
}

export interface PlaceOrderRequest {
  shippingAddressId: string;
  paymentMethodId: string;
  promoCode?: string;
  idempotencyKey: string;
}

export type OrderStatus =
  | "created"
  | "payment_pending"
  | "payment_authorized"
  | "fulfilling"
  | "shipped"
  | "paid"
  | "delivered"
  | "cancelled"
  | "refunded";

export interface OrderResponse {
  orderId: string;
  status: OrderStatus;
  subtotal: number;
  discount: number;
  tax: number;
  shipping: number;
  total: number;
  createdAt: string;
}

export interface ECommerceClient {
  searchProducts(request: SearchProductsRequest): Promise<SearchProductsResponse>;
  getProduct(productId: string): Promise<ProductDetail>;
  getCart(): Promise<CartState>;
  updateCartItem(productId: string, quantity: number): Promise<CartState>;
  placeOrder(request: PlaceOrderRequest): Promise<OrderResponse>;
  getOrder(orderId: string): Promise<OrderResponse>;
}`;

export const content: ProblemContent = {
  slug: "22-ecommerce-platform",
  quickCard: {
    kind: "hld",
    archetype: "A read-heavy catalog beside a write-critical checkout. The key is never overselling stock while payment spans several services.",
    decisions: [
      { choice: "CQRS split between browsing and checkout", why: "Elasticsearch, Redis and MongoDB serve reads while PostgreSQL owns orders and inventory, so sale spikes do not slow browsing." },
      { choice: "Atomic conditional `UPDATE` for normal stock", why: "`available_quantity >= qty` in the WHERE clause needs no held row lock, and zero rows affected means out of stock." },
      { choice: "Redis Lua check-and-decrement for flash sales", why: "One script makes check and decrement atomic, then PostgreSQL confirms durably. Redis is never the source of truth." },
      { choice: "Reserve stock at checkout with a 15 minute TTL", why: "Adding to cart holds nothing, and a reaper job flips expired ACTIVE reservations to RELEASED so stock returns exactly once." },
      { choice: "Orchestrated Saga instead of 2PC", why: "Order Service runs compensations like void authorization and release inventory, avoiding coordinator blocking and held locks." },
    ],
    numbers: [
      { label: "SKUs in the catalog", value: "500M" },
      { label: "peak search QPS", value: "200K" },
      { label: "peak flash sale orders", value: "10K orders/sec" },
      { label: "oversell rate SLO", value: "< 0.01%" },
    ],
    failures: [
      { what: "Reservation leak drives available stock to zero", fix: "Run the release job manually, fix the TTL reaper, reconcile Redis counters against the database and pause sales on affected SKUs." },
      { what: "Client retry causes a duplicate charge", fix: "Enforce idempotency at the API gateway, void duplicate authorizations and derive provider keys from the persisted order ID." },
      { what: "Redis stock drifts from the database in a flash sale", fix: "Fail closed for affected admissions, invalidate the provisional token if the durable reservation fails and reconcile the counter." },
    ],
    followUps: [
      "100K users chase 10K units at once. Why do row locks fail and how does the Redis gate help?",
      "Payment is authorized but the inventory commit fails. What compensates and in what order?",
      "Search lags a price change by seconds. How does checkout avoid charging a stale price?",
    ],
  },
  stars: 4,
  category: "commerce-marketplace",
  difficulty: "medium",
  companies: ["Amazon", "Walmart", "eBay", "Shopify"],
  relatedConcepts: [
    "04-scaling-0-to-1m-users",
    "11-distributed-transactions-2pc-vs-saga",
    "12-caching-patterns-and-invalidation",
    "30-microservices-patterns-strangler-saga-outbox",
    "42-transaction-isolation-and-mvcc",
  ],
  seniorDepth: {
    slug: "22-ecommerce-platform",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Classic commerce flow. Master catalog and search separation, cart with inventory reservation TTL, order state machine, facet search, and payment orchestration with saga compensation.",
      arch50: "Add flash sale hot SKU handling, multi warehouse inventory, and eventual consistency between the search index and catalog.",
      arch75: "Staff level: global inventory split-brain prevention, idempotent payment reconciliation, and managing peak sale events without overselling.",
    },
    preamble: {
      prompt: "Design an ecommerce platform like Amazon. Users browse a product catalog, search with filters, add items to cart, checkout, and pay. Support inventory management so overselling does not occur.",
      clarifyingQuestions: [
        {
          question: "Catalog size and peak search QPS?",
          why: "Evaluating 500M SKUs with 200K peak search QPS determines whether a distributed search index is required instead of SQL full text search.",
        },
        {
          question: "Inventory model: single warehouse or multi warehouse distribution?",
          why: "Multi warehouse distribution adds reservations per fulfillment center and ship from nearest routing logic during checkout.",
        },
        {
          question: "Cart reservation TTL: how long should the system hold reserved inventory?",
          why: "Use a 15 minute reservation window as the planning assumption. Shorter windows can increase checkout abandonment, while longer windows hold scarce inventory for too long during high demand sales.",
        },
        {
          question: "Payment processing: authorize during checkout or capture upon shipment?",
          why: "Use authorization during checkout and capture after shipment as the planning assumption. This directly shapes order state transitions and the compensation flow for failed or cancelled orders.",
        },
      ],
      inScope: [
        "Product catalog and category hierarchy",
        "Search with facets and filters",
        "Shopping cart with inventory reservation",
        "Order state machine covering creation, payment, fulfillment, and shipping",
        "Payment orchestration with failure compensation",
      ],
      outOfScope: [
        "Recommendation engine implementation",
        "Review and rating system implementation",
        "Warehouse management and internal fulfillment systems",
        "Detailed fraud detection and scoring, assuming basic rule checks exist",
      ],
      assumptions: [
        "500M SKUs, 100M DAU, 10M orders/day (peak 10K orders/sec during flash sales)",
        "200K peak search QPS, with catalog browsing modeled separately from the much smaller checkout write workload",
        "15 minute cart reservation TTL",
        "One primary payment gateway in the baseline, with a provider abstraction for additional gateways or failover",
      ],
    },
    probes: [
      {
        question: "How do you structure the product catalog?",
        answer: "Separate the Catalog Service as the primary source of truth from the Search Index as a denormalized read model. The Catalog database uses MongoDB or DynamoDB to store products, SKU variants, flexible attributes, base pricing, and category hierarchies. Product detail pages read from a Redis catalog cache keyed by SKU. Category browsing uses precomputed category-to-product lists in Redis with cursor pagination. When prices change, the catalog database change stream publishes the update to Kafka. Consumers invalidate the Redis cache and trigger an asynchronous search index update. For staff-level design, avoid storing available inventory counts in the catalog database because stock tracking belongs strictly to the Inventory Service bounded context.",
        level: "senior",
      },
      {
        question: "Cart and inventory reservation to prevent overselling during checkout.",
        answer: "When a user adds an item to the cart, do not reserve stock immediately. Persist the line item in the Redis cart session. When the user proceeds to checkout, the Inventory Service reserves stock using an optimistic update such as UPDATE inventory SET available_quantity = available_quantity - qty WHERE product_id = ? AND seller_id = ? AND available_quantity >= qty, or a pessimistic row lock for a hot SKU. A successful update creates a reservation_id with a 15 minute TTL stored in Redis as reservation:{id} and recorded durably in the database. The cart checkout session binds to this reservation_id. If the reservation expires, a background reaper job queries expired ACTIVE reservations, performs a conditional ACTIVE to RELEASED transition, and then increments available_quantity exactly once. After payment confirmation, the reservation transitions to committed and the already-reserved quantity remains permanently decremented. If payment fails or times out, the service immediately releases the reservation. If two users compete for one remaining item, the second user receives an HTTP 409 Out of Stock response during reservation before any payment is attempted.",
        level: "senior",
      },
      {
        question: "Order state machine: states, transitions, and failure handling.",
        answer: "Order states progress through CREATED, PAYMENT_PENDING, PAYMENT_AUTHORIZED, FULFILLING, SHIPPED, PAID, and DELIVERED, with terminal rollback states of CANCELLED or REFUNDED. In the CREATED state, the order record persists with line items and active reservation references. In the PAYMENT_PENDING state, the order already exists durably and payment authorization begins with a stable provider idempotency key derived from the persisted order ID. In the PAYMENT_AUTHORIZED state, the gateway has confirmed the authorization, reserved inventory is committed, and an order-payment-authorized event is emitted to fulfillment workers. In the FULFILLING state, warehouse systems pick and pack items. In the SHIPPED state, tracking numbers are attached and the authorized payment is captured. The PAID state records successful capture. The CANCELLED state releases active reservations from CREATED or PAYMENT_PENDING states. If the order has reached PAYMENT_AUTHORIZED, inventory is already committed, so cancellation requires a compensating restock rather than releasing an active reservation. Cancellation after capture triggers a refund saga. If an authorization or capture response is ambiguous, the Payment Service reconciles against the provider before advancing the order state. Every state transition emits a Kafka event for downstream consumers such as notifications and analytics, using the transactional outbox pattern to atomically persist the state change and its event record.",
        level: "senior",
      },
      {
        question: "Search with facets: architecture and consistency.",
        answer: "The Elasticsearch cluster indexes one document per SKU containing denormalized fields such as title, brand, category path, price, average rating, in stock boolean flags, and nested attributes. Faceted filters use term and histogram aggregations over brands, categories, price brackets, and colors. The query flow dispatches a boolean query combining full text search with filter clauses, returning matching SKU IDs alongside facet aggregations for the client interface. Catalog updates stream through Change Data Capture (Debezium) into Kafka and then to Elasticsearch indexer workers. A sync lag of 1 to 5 seconds is acceptable for discovery browsing, with longer lag possible during backlog. Product detail pages execute a live inventory check, so stale in stock facets never authorize checkout by themselves. Schema updates use blue-green index alias swaps, avoiding runtime SQL aggregations that are not well suited to large distributed faceted search across 500M SKUs.",
        level: "senior",
      },
      {
        question: "Payment orchestration: handling failure when payment authorization succeeds but order commitment fails.",
        answer: "The system applies the Saga pattern with compensating transactions. In the successful path, the orchestrator reserves inventory, creates the order in PAYMENT_PENDING, authorizes payment, commits inventory, moves the order to PAYMENT_AUTHORIZED, and starts fulfillment. If a later step fails before capture, the orchestrator can void the authorization, release an active inventory reservation when required, or execute a compensating restock if inventory has already been committed. Payment requests use an idempotency key derived from the persisted order ID so authorization, capture, and void operations can be retried safely. Provider webhooks and a reconciliation job resolve ambiguous payment outcomes after network timeouts or provider outages. A durable orchestrator such as Temporal or a database backed state machine persists each execution step and resumes cleanly after crashes. For staff-level design, funds are not captured before shipment confirmation on long lead items when the payment provider or network has a limited authorization window. If fulfillment may exceed that window, the workflow schedules a provider supported re-authorization before the original authorization expires.",
        level: "staff",
      },
      {
        question: "Flash sale handling when 100K users attempt to purchase 10K units simultaneously.",
        answer: "Pessimistic database row locks cannot scale under 100K concurrent requests because they serialize execution. Instead, the architecture preloads the inventory availability counter into Redis and uses an atomic check and decrement operation, preferably a small Lua script, on a key such as flash:stock:{seller_id}:{product_id}. If inventory is available, the system admits the request and issues a provisional reservation token. The token is confirmed only after the durable Inventory Service records the reservation against the primary database. If the durable reservation fails, the token is invalidated and the Redis counter is reconciled. Requests are rejected at the Redis gate when no admission capacity remains. Stock counters synchronize from the primary database before the sale begins, and a background reconciliation job corrects drift afterward. Excess traffic enters a virtual waiting room where users receive real time queue position updates over WebSockets. See the Related Problems section for the dedicated flash sale design. Rate limiters restrict cart additions per user, while product detail pages are aggressively cached on CDNs without ever caching live inventory counters. The system does not intentionally accept overselling. Redis divergence is handled by failing closed for affected admissions, durable reconciliation, and customer compensation when needed.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Monolith commerce",
        description: "Single Rails or Java monolith hosting catalog, cart, orders, and inventory in a single PostgreSQL database. Basic SQL LIKE queries for search, synchronous payment gateways, and simple status enumerations on order records.",
        components: [
          "Monolith",
          "PostgreSQL",
          "SQL search",
          "Sync payment",
        ],
        trigger: "Search p99 exceeds 2 seconds at 1M SKUs, and oversell incidents occur during promotions",
      },
      {
        phase: "Phase 2: Service split and dedicated search index",
        description: "Extract independent Catalog, Inventory, Order, and Payment microservices. Deploy Elasticsearch for faceted search, Redis for cart state and reservation TTLs, Kafka for event distribution, and a payment saga with two phase authorization and capture.",
        components: [
          "Microservices",
          "Elasticsearch",
          "Redis reservations",
          "Kafka events",
          "Payment saga",
        ],
        trigger: "Black Friday traffic generates 10x order volume, and database row locks cause connection exhaustion",
      },
      {
        phase: "Phase 3: Global scale and multi warehouse distribution",
        description: "Introduce multi warehouse inventory with ship from nearest checkout routing, Redis atomic counters for high velocity flash sales, a globally distributed database for multi region inventory, Temporal for durable saga workflows, and real time change data synchronization to Elasticsearch.",
        components: [
          "Multi warehouse inventory",
          "Redis hot counters",
          "Temporal sagas",
          "CDC to ES",
          "Global DB",
        ],
        trigger: "International expansion requires inventory partitioning across geographic regions",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Search p99 latency",
          target: "< 200ms",
          rationale: "Directly impacts user browse experience and platform revenue",
        },
        {
          metric: "Checkout success rate",
          target: "99.5%",
          rationale: "Encompasses payment authorization and inventory reservation because lost carts directly forfeit GMV",
        },
        {
          metric: "Oversell rate",
          target: "< 0.01%",
          rationale: "Protects customer trust and minimizes post-order fulfillment cancellation costs",
        },
        {
          metric: "Order event processing lag",
          target: "< 30 sec",
          rationale: "Guarantees timely triggering of downstream fulfillment and shipping pipelines",
        },
      ],
      incidents: [
        {
          scenario: "Elasticsearch cluster yellow state with corrupted facet counts",
          detection: "Search latency exceeds 3x baseline, facet buckets return empty, and cluster triggers unassigned shards alert",
          mitigation: "Route search traffic to standby replica index, disable heavy optional facet aggregations, accelerate shard recovery, and continue serving product pages from Redis catalog cache",
        },
        {
          scenario: "Reservation leak causing available stock counts to drift to zero",
          detection: "Available stock reaches zero without matching completed orders, and reservation tables contain expired rows that failed to release",
          mitigation: "Trigger reservation release job manually, resolve TTL reaper worker defect, reconcile Redis stock counters against the database, and temporarily pause sales on affected SKUs",
        },
        {
          scenario: "Payment duplicate charge upon client network retry",
          detection: "Customer support escalations and payment provider dashboards reflect duplicate authorizations for identical order IDs",
          mitigation: "Enforce strict idempotency validation at API gateways, void duplicate authorizations automatically, and correct client retry logic that omitted idempotency headers",
        },
      ],
      costDrivers: [
        "Elasticsearch: 500M SKU documents with 3 KB average size across 3 replicas require approximately 4.5 TB of replicated index storage before engine overhead and headroom. RAM and heap are sized separately for query load, representing the dominant search infrastructure cost",
        "Payment processing fees: 10M orders/day with a $50 average order value at 2.9% processing fees totals approximately $14.5M/day",
        "Kafka event volume: Order events maintain modest volume compared to catalog CDC, where bulk product reindexing can generate sustained spikes of 10,000 changes per second",
      ],
      multiRegion: "Catalog data replicates globally to support read heavy browsing across geographic edges. Inventory partitions by warehouse fulfillment region, allowing checkout requests to route directly to regional inventory services. Orders remain pinned to the region of the origin warehouse. Payments process in local currencies via regional payment gateways, and localized Elasticsearch clusters maintain region-specific ranking and language analyzers.",
    },
  },
  title: "Design an Ecommerce Platform (Amazon / Flipkart)",
  order: 22,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            When discussing requirements with your interviewer, clarify catalog browsing, cart operations, checkout consistency, and inventory boundaries first. Flash sale concurrency and multi seller marketplace support serve as common senior follow-ups.
          </p>
          <ul>
            <li><strong>Product Catalog</strong>: Browse, search, and filter products with rich details, images, specifications, and seller metadata</li>
            <li><strong>Shopping Cart</strong>: Add, modify, and remove items with persistent cross session synchronization</li>
            <li><strong>Checkout and Payment</strong>: Place orders using multiple payment gateways with idempotent authorization and capture flows</li>
            <li><strong>Order Management</strong>: Track complete order lifecycles through placement, payment, fulfillment, shipping, and delivery</li>
            <li><strong>Inventory Management</strong>: Real time stock tracking with reservation guarantees to prevent overselling</li>
            <li><strong>Search and Discovery</strong>: Full text search with faceted filtering across categories, price brackets, brands, and customer ratings</li>
            <li><strong>Personalized Recommendations</strong>: Display co-purchase suggestions such as frequently bought together items and related categories, while recommendation generation remains a separate system</li>
            <li><strong>Reviews and Ratings</strong>: Display verified purchaser reviews and score distributions, while review creation and moderation remain a separate system</li>
            <li><strong>Seller Management</strong>: Seller onboarding, SKU catalog management, inventory allocation, and sales performance dashboards</li>
            <li><strong>Notifications</strong>: Multi channel delivery for order confirmations, shipping updates, and delivery alerts</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>
            Interviewers prioritize checkout data consistency and inventory correctness on this problem. Catalog read scalability is critical, but robust write path invariants differentiate senior candidates.
          </p>
          <ul>
            <li><strong>High Availability</strong>: 99.99% uptime for catalog browsing and cart access because downtime directly degrades gross merchandise value</li>
            <li><strong>Low Latency</strong>: Search query responses under 200 milliseconds and product page loads under 500 milliseconds at p99</li>
            <li><strong>Massive Scalability</strong>: Support 500M SKUs, 100M daily active users, and 10M orders per day</li>
            <li><strong>Strong Consistency</strong>: Inventory reservation and decrement require strict transactional correctness. Payment processing uses idempotent provider calls, durable state transitions, and Saga compensation because the external gateway is not part of the database transaction</li>
            <li><strong>Eventual Consistency</strong>: Search index updates, review aggregations, and recommendation models tolerate asynchronous synchronization</li>
            <li><strong>Flash Sale Resilience</strong>: Absorb 100x traffic spikes and peak loads of 10K orders per second without stock race conditions</li>
            <li><strong>Idempotent Operations</strong>: Use idempotency keys and durable state checks so network retries do not create duplicate charges or duplicate inventory reservations</li>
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
          <p>
            Establishing capacity math before defining the inventory architecture is essential. Product catalog volume and peak order write concurrency during flash sales dictate whether optimistic locking or distributed in memory counters are mandatory.
          </p>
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
            <p className="text-sm text-muted">
              In an interview setting, separate read heavy catalog browsing from write intensive, consistency critical checkout before drawing individual microservice boundaries.
            </p>
          </div>
          <p>
            The architecture divides cleanly into read optimized discovery paths and strongly consistent transaction paths. Product catalog data is served through global CDNs, Redis caches, and Elasticsearch clusters. Cart state resides in low latency Redis session stores until checkout promotion. The checkout workflow coordinates through an Order Service that reserves inventory transactionally and authorizes payment through a Saga workflow. Command Query Responsibility Segregation (CQRS) ensures catalog search performance remains insulated from high volume order write spikes, while fulfillment and notification services operate asynchronously over Kafka.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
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
            <h3>Product Catalog Service</h3>
            <p>
              Catalog browsing, shopping cart workflows, and order fulfillment represent isolated architectural paths with fundamentally distinct latency and consistency profiles. The Product Catalog Service manages the authoritative product catalog, category hierarchies, and SKU variant specifications.
            </p>
            <ul>
              <li><strong>Document Data Model</strong>: Uses MongoDB or DynamoDB because product categories have highly heterogeneous schemas where apparel requires size and color, electronics requires technical specifications, and books require ISBN and author data.</li>
              <li><strong>Multi Tier Caching</strong>: Caches hot product records in Redis to serve product detail pages accessed thousands of times per minute.</li>
              <li><strong>Entity Schema</strong>: Encapsulates title, description, CDN image URLs, base pricing, seller identifiers, dynamic attribute key-values, and nested category paths.</li>
              <li><strong>Seller Association</strong>: Maintains seller profiles and seller to SKU relationships in the account and catalog domains. Detailed seller onboarding workflows stay outside the checkout path.</li>
              <li><strong>Seller Offers</strong>: Stores seller specific price, availability, and fulfillment attributes separately from the canonical product record, so checkout can resolve the selected offer and verify its inventory. The selected seller and offer are carried into the cart and order records.</li>
            </ul>
          </section>

          <section>
            <h3>Search Service (Elasticsearch)</h3>
            <p>
              Product search synchronizes from the primary database via Change Data Capture to Elasticsearch, ensuring that browse traffic never queries transactional databases directly.
            </p>
            <ul>
              <li><strong>Inverted Index Structure</strong>: Indexes product titles, descriptions, brand names, category hierarchies, and search keywords.</li>
              <li><strong>Faceted Aggregations</strong>: Generates multi dimensional facet counts across category trees, price ranges, customer review ratings, stock availability, and verified brands.</li>
              <li><strong>Composite Ranking</strong>: Combines BM25 text relevance with sales velocity signals, average rating scores, and sponsored product boosts. Seller offer selection can be resolved after product retrieval without duplicating the canonical product document for every seller.</li>
              <li><strong>Typeahead Autocomplete</strong>: Powers prefix and fuzzy matching on product titles and brand names through completion suggesters.</li>
            </ul>
          </section>

          <section>
            <h3>Cart Service</h3>
            <p>
              Manages user shopping carts in low latency Redis memory. Cart state remains session scoped until checkout creates durable order records.
            </p>
            <ul>
              <li><strong>Authenticated Sessions</strong>: Stores active carts in Redis hashes keyed by <code>cart:{'\u007b'}user_id{'\u007d'}</code> with a 30-day sliding TTL and Append Only File persistence.</li>
              <li><strong>Guest Sessions</strong>: Persists unauthenticated carts in browser local storage and merges them into Redis upon account login.</li>
              <li><strong>Price Revalidation</strong>: Captures price at the time an item is added to the cart, but always re-verifies current authoritative catalog prices during checkout initiation.</li>
              <li><strong>Live Stock Verification</strong>: Checks stock availability when opening the cart and prompts the user if items have become scarce.</li>
            </ul>
          </section>

          <section>
            <h3>User Service</h3>
            <p>
              Maintains customer account profiles, saved shipping addresses, and payment references with aggressive caching on read heavy authorization paths.
            </p>
            <ul>
              <li><strong>Relational Storage</strong>: Uses PostgreSQL for customer profile records, multiple address books, saved payment provider tokens, and account preferences.</li>
              <li><strong>Authentication Boundary</strong>: An Authentication Service or identity provider issues signed JWT tokens. The API Gateway validates those tokens, while the User Service manages profile lifecycle and CRUD operations.</li>
              <li><strong>Checkout Binding</strong>: Associates cart sessions and completed orders with authoritative user identifiers, orchestrating guest account merges seamlessly.</li>
            </ul>
          </section>

          <section>
            <h3>Inventory Service: Concurrency and Correctness</h3>
            <p>
              Enforces strict stock integrity and prevents overselling through atomic decrement operations and durable time bounded reservations.
            </p>
            <p><strong>Standard Operations</strong>: Pessimistic locking or atomic condition updates within relational database transactions:</p>
            <CodeBlock language="sql" code={`BEGIN TRANSACTION;
  SELECT available_quantity FROM inventory WHERE product_id = ? AND seller_id = ? FOR UPDATE;
  UPDATE inventory SET available_quantity = available_quantity - ? WHERE product_id = ? AND seller_id = ?;
COMMIT;`} />
            <p>
              <strong>High Concurrency Flash Sales</strong>: Preloads available inventory counters into Redis memory. An atomic Lua check and decrement operation absorbs admission traffic without serializing every request on the primary database. The durable Inventory Service still confirms each admitted reservation against the primary database.
            </p>
          </section>

          <section>
            <h3>Pricing Service</h3>
            <p>
              Computes the authoritative checkout total from current catalog prices, promotions, taxes, and shipping rules.
            </p>
            <ul>
              <li><strong>Price Quote</strong>: Creates a short lived quote with a version or timestamp so the order records the exact price used for authorization.</li>
              <li><strong>Promotion Validation</strong>: Rechecks coupon eligibility, expiration, account limits, and minimum order values during checkout rather than trusting the cart snapshot.</li>
              <li><strong>Order Snapshot</strong>: Persists unit prices, discounts, tax, shipping, and total on the order so later catalog price changes do not alter an existing order.</li>
            </ul>
          </section>

          <section>
            <h3>Order Service: Saga Based Orchestration</h3>
            <p>
              Coordinates distributed order checkout workflows across inventory, pricing, payment, and notification boundaries without two phase commit locks.
            </p>
            <AsciiDiagram diagram={checkoutFlowAscii} />
            <FlowList items={[
              { title: "Validate Cart", children: "Cart Service verifies line items and quantities." },
              { title: "Calculate Total", children: "Pricing Service applies promotions, taxes, and shipping fees." },
              { title: "Reserve Inventory", children: "Inventory Service holds stock with 15 minute TTL." },
              { title: "Persist Order", children: "Order Service creates the order record in PAYMENT_PENDING state." },
              { title: "Authorize Payment", children: "Payment Service requests an authorization hold from the gateway." },
              { title: "Commit Inventory", children: "Inventory Service finalizes the reservation and transitions the order to PAYMENT_AUTHORIZED." },
              { title: "Start Fulfillment", children: "Order Service emits the fulfillment event after durable authorization and inventory commit." },
              { title: "Capture Payment", children: "Payment Service captures after shipment confirmation and transitions the order to PAID." },
              { title: "Dispatch Alerts", children: "Notification Service sends confirmation email and SMS asynchronously." },
            ]} />
            <h4>Compensating Actions</h4>
            <ul>
              <li>If Order persistence fails after reservation: Release the inventory hold (Step 3).</li>
              <li>If Payment authorization fails: Release the inventory hold and cancel the pending order.</li>
              <li>If inventory commit fails after payment authorization: Void the authorization, release the reservation if possible, and mark the order cancelled.</li>
              <li>If payment capture fails after shipment: Retry idempotently and reconcile with the payment provider before marking the order PAID.</li>
            </ul>
          </section>

          <section>
            <h3>Payment Service</h3>
            <p>
              Integrates with external payment service providers and enforces strict idempotency keys to prevent duplicate charges during network retries. Provider webhooks update payment state asynchronously, and a reconciliation job polls stale payment intents when the provider response is ambiguous.
            </p>
            <ul>
              <li><strong>Provider Abstraction</strong>: Integrates with external gateways such as Stripe, Adyen, and PayPal through unified client adapters.</li>
              <li><strong>Idempotency Guarantees</strong>: Enforces a unique client supplied <code>idempotency_key</code> for every charge attempt to ensure safe retries over intermittent networks.</li>
              <li><strong>Authorization and Capture</strong>: Places an authorization hold during checkout and captures funds only after the warehouse confirms shipment. Provider webhooks and reconciliation handle ambiguous or delayed payment outcomes.</li>
            </ul>
          </section>

          <section>
            <h3>Recommendation Service</h3>
            <p>
              Generates personalized product suggestions through offline co-purchase mining, serving precomputed recommendations directly from cache at query time.
            </p>
            <ul>
              <li><strong>Collaborative Filtering</strong>: Runs batch Apache Spark jobs to mine historical purchase patterns and generate frequently bought together associations.</li>
              <li><strong>Content Based Filtering</strong>: Correlates similar products by matching catalog attributes such as category taxonomy, brand affinity, and price range.</li>
              <li><strong>Real Time Session Signals</strong>: Analyzes recent browsing events within active user sessions to dynamically adjust homepage recommendations.</li>
              <li><strong>Low Latency Serving</strong>: Pre-computes top recommendation candidate lists and stores them in Redis to achieve p99 response times under 50 milliseconds.</li>
            </ul>
          </section>

          <section>
            <h3>Async Event Pipeline (Kafka)</h3>
            <p>
              Decouples synchronous checkout processing from downstream fulfillment systems while buffering high throughput traffic spikes during sales events.
            </p>
            <AsciiDiagram diagram={asyncPipelineAscii} />
            <ul>
              <li><strong>Core Event Streams</strong>: Partitions dedicated topics for <code>order-events</code>, <code>product-events</code>, <code>inventory-events</code>, and <code>click-events</code>.</li>
              <li><strong>Consumer Ecosystem</strong>: Coordinates independent consumers including Elasticsearch indexers, ClickHouse analytics pipelines, recommendation feature builders, fraud detection engines, and notification dispatchers.</li>
              <li><strong>System Decoupling</strong>: Intermittent downstream outages in notification or analytics systems do not block customer order placement because the order state and outbox record are committed synchronously before asynchronous consumers process the event.</li>
            </ul>
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              Topic configurations, partitioning strategies, and consumer group bindings govern asynchronous event propagation across the platform.
            </p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
            <h3>Client API Type Definitions</h3>
            <p>
              RESTful API contracts and TypeScript client interfaces for product search, catalog retrieval, cart management, and order checkout. The domain interfaces define product queries, faceted responses, cart states, and checkout order payloads.
            </p>
            <CodeBlock language="typescript" code={ecommerceApiInterface} />
          </section>

          <section>
            <h3>Search Products</h3>
            <p>
              Executes full text query matching across inverted indices and computes real time facet aggregations.
            </p>
            <CodeBlock language="http" code={`GET /api/v1/products/search?q=wireless+headphones&category=electronics&price_min=20&price_max=200&sort=relevance&page=1 HTTP/1.1
Host: api.ecommerce.com
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "products": [
    {
      "product_id": "prod_102938",
      "title": "Sony WH-1000XM5 Noise-Canceling Headphones",
      "price": 349.99,
      "discount_price": 279.99,
      "currency": "USD",
      "rating": 4.7,
      "review_count": 12543,
      "in_stock": true
    }
  ],
  "total_matches": 1420,
  "page": 1,
  "next_cursor": "eyJjYXRlZ29yeSI6ImVsZWN0cm9uaWNzIiwib2Zmc2V0IjoyMH0=",
  "facets": {
    "brands": [
      { "name": "Sony", "count": 42 },
      { "name": "Bose", "count": 31 }
    ],
    "price_ranges": [
      { "range": "20-50", "count": 120 },
      { "range": "200-500", "count": 85 }
    ]
  }
}`} />
          </section>

          <section>
            <h3>Get Product</h3>
            <p>
              Fetches comprehensive product specifications, current pricing, and live inventory state.
            </p>
            <CodeBlock language="http" code={`GET /api/v1/products/prod_102938 HTTP/1.1
Host: api.ecommerce.com

HTTP/1.1 200 OK
Content-Type: application/json

{
  "product_id": "prod_102938",
  "title": "Sony WH-1000XM5",
  "price": 349.99,
  "discount_price": 279.99,
  "currency": "USD",
  "rating": 4.7,
  "in_stock": true,
  "attributes": {
    "color": "Black",
    "connectivity": "Bluetooth 5.2"
  }
}`} />
          </section>

          <section>
            <h3>Place Order</h3>
            <p>
              Initiates the checkout saga with a client generated idempotency key that is persisted with the order. Repeating the same request returns the existing order instead of creating a second checkout workflow:
            </p>
            <CodeBlock language="http" code={`POST /api/v1/orders HTTP/1.1
Host: api.ecommerce.com
Authorization: Bearer <user_token>
Idempotency-Key: 7b8c9d0e-1f2a-4b3c-9d8e-5a6b7c8d9e0f
Content-Type: application/json

{
  "shipping_address_id": "addr-uuid",
  "payment_method_id": "pm-uuid",
  "promo_code": "SAVE10"
}

HTTP/1.1 201 Created
Content-Type: application/json

{
  "order_id": "order-uuid",
  "status": "payment_pending",
  "total": 299.99
}`} />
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
            <p>
              Document store model accommodating dynamic attributes across diverse merchandise categories. The overall storage architecture uses MongoDB for catalog attributes, Redis for ephemeral cart sessions and hot caches, and PostgreSQL for ACID order, line item, inventory, and reservation transactions.
            </p>
            <CodeBlock language="json" code={`{
  "_id": "product-uuid",
  "title": "Sony WH-1000XM5 Headphones",
  "category_path": ["Electronics", "Audio", "Headphones"],
  "brand": "Sony",
  "price": 349.99,
  "discount_price": 279.99,
  "attributes": {
    "color": "Black",
    "connectivity": "Bluetooth 5.2"
  },
  "rating": 4.7,
  "review_count": 12543,
  "offers": [
    {
      "seller_id": "sel_54321",
      "price": 279.99,
      "currency": "USD",
      "in_stock": true
    }
  ]
}`} />
          </section>

          <section>
            <h3>PostgreSQL: Inventory & Reservations</h3>
            <p>
              Relational schema enforcing strict nonnegative quantity constraints and expiration timestamps for stock holds.
            </p>
            <CodeBlock language="sql" code={`CREATE TABLE inventory (
    product_id UUID NOT NULL,
    seller_id UUID NOT NULL,
    available_quantity INT NOT NULL CHECK (available_quantity >= 0),
    PRIMARY KEY (product_id, seller_id)
);

CREATE TABLE reservations (
    reservation_id UUID PRIMARY KEY,
    order_id UUID,
    user_id UUID NOT NULL,
    product_id UUID NOT NULL,
    seller_id UUID NOT NULL,
    quantity INT NOT NULL CHECK (quantity > 0),
    idempotency_key VARCHAR(64) NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'committed', 'released')),
    UNIQUE (user_id, idempotency_key, product_id, seller_id)
);

CREATE INDEX idx_reservation_expiry
    ON reservations (status, expires_at);`} />
          </section>

          <section>
            <h3>PostgreSQL: Orders (ACID required)</h3>
            <p>
              Transactional table managing customer order lifecycles, financial totals, and settlement statuses. Payment authorization and capture remain separate states.
            </p>
            <CodeBlock language="sql" code={`CREATE TABLE orders (
    order_id UUID PRIMARY KEY,
    user_id UUID NOT NULL,
    status VARCHAR(24) NOT NULL
        CHECK (status IN ('created', 'payment_pending', 'payment_authorized', 'fulfilling', 'shipped', 'paid', 'delivered', 'cancelled', 'refunded')),
    idempotency_key VARCHAR(64) NOT NULL,
    payment_reference VARCHAR(128),
    payment_status VARCHAR(20) NOT NULL
        CHECK (payment_status IN ('pending', 'authorized', 'captured', 'voided', 'failed', 'refunded')),
    subtotal DECIMAL(12,2) NOT NULL,
    discount DECIMAL(12,2) NOT NULL DEFAULT 0,
    tax DECIMAL(12,2) NOT NULL DEFAULT 0,
    shipping DECIMAL(12,2) NOT NULL DEFAULT 0,
    total DECIMAL(12,2) NOT NULL,
    currency CHAR(3) NOT NULL,
    created_at TIMESTAMP NOT NULL,
    updated_at TIMESTAMP NOT NULL,
    UNIQUE (user_id, idempotency_key)
);

CREATE INDEX idx_orders_user_created
    ON orders (user_id, created_at DESC);

CREATE TABLE order_items (
    order_item_id UUID PRIMARY KEY,
    order_id UUID NOT NULL,
    product_id UUID NOT NULL,
    seller_id UUID NOT NULL,
    quantity INT NOT NULL CHECK (quantity > 0),
    unit_price DECIMAL(12,2) NOT NULL
);

CREATE INDEX idx_order_items_order
    ON order_items (order_id);`} />
          </section>

          <section>
            <h3>PostgreSQL: Transactional Outbox</h3>
            <p>
              The Order Service records each state transition and its domain event in the same database transaction, then an outbox relay publishes the event to Kafka asynchronously.
            </p>
            <CodeBlock language="sql" code={`CREATE TABLE outbox_events (
    event_id UUID PRIMARY KEY,
    aggregate_type VARCHAR(50) NOT NULL,
    aggregate_id UUID NOT NULL,
    event_type VARCHAR(100) NOT NULL,
    aggregate_version BIGINT NOT NULL,
    payload JSONB NOT NULL,
    created_at TIMESTAMP NOT NULL,
    published_at TIMESTAMP,
    UNIQUE (aggregate_type, aggregate_id, aggregate_version)
);

CREATE INDEX idx_outbox_pending
    ON outbox_events (created_at)
    WHERE published_at IS NULL;`} />
          </section>

          <section>
            <h3>Redis: Cart & Flash Sale</h3>
            <p>
              In-memory data structures support session cart operations and flash sale admission control:
            </p>
            <CodeBlock language="redis" code={`# Cart session storage (HSET cart:{user_id} {product_id} {item_json})
HSET cart:usr_102938 prod_98721 '{"quantity": 2, "price": 349.99, "seller_id": "sel_54321"}'
EXPIRE cart:usr_102938 2592000

# Flash sale inventory counter
SET flash:stock:sel_54321:prod_98721 1000
# Admission uses the atomic Lua check-and-decrement script defined in the inventory trade-off section`} />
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
            <p>
              Managing extreme traffic surges and stock contention when thousands of users compete for limited inventory. The critical failure modes are inventory divergence, payment timeouts after stock holds, and abandoned reservation cleanup.
            </p>
            <ol>
              <li><strong>Cache Prewarming</strong>: Preload available stock quantities (such as 1,000 units) into Redis before the sale event begins.</li>
              <li><strong>Purchase Rate Limiting</strong>: Enforce a strict ceiling of at most one checkout attempt per user account for promotional SKUs.</li>
              <li><strong>Virtual Waiting Room</strong>: Direct excess concurrent users to a queued waiting screen with real time queue position updates before allowing checkout access.</li>
              <li><strong>Atomic Redis Decrement</strong>: Execute <code>DECR flash:stock:{'\u007b'}seller_id{'\u007d'}:{'\u007b'}product_id{'\u007d'}</code> in Redis. If the returned value is greater than or equal to zero, issue a provisional reservation token. The durable Inventory Service then confirms the reservation against the primary database. A negative result is rejected and the counter is repaired.</li>
              <li><strong>Asynchronous Order Ingestion</strong>: Queue validated order tokens into Kafka so durable workers can smooth bursts and apply bounded concurrency without exhausting database connections.</li>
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
            <h3>Multi Seller / Marketplace Model</h3>
            <p>
              Architectural mechanisms required when an order spans independent third party merchants. These include multi seller settlement, logistics fulfillment, dynamic promotions, and connected system design considerations.
            </p>
            <ul>
              <li><strong>Fulfillment Partitioning</strong>: A single customer order can contain items from multiple independent merchants, requiring separate shipment tracking numbers and independent fulfillment lifecycles.</li>
              <li><strong>Automated Payment Splitting</strong>: The platform retains a commission fee between 15% and 30%, automatically routing the remaining balance to the respective seller accounts upon delivery confirmation.</li>
            </ul>
          </section>

          <section>
            <h3>Warehouse & Fulfillment</h3>
            <p>
              Coordinates logistics from warehouse receipt through final carrier delivery.
            </p>
            <ul>
              <li><strong>Geographic Order Routing</strong>: Evaluates multiple regional fulfillment centers to route line items to the nearest warehouse holding sufficient stock.</li>
              <li><strong>Lifecycle State Tracking</strong>: The fulfillment subsystem monitors warehouse state transitions across picking, packing, carrier handover, in transit milestones, and verified delivery.</li>
            </ul>
          </section>

          <section>
            <h3>Price and Promotion Engine</h3>
            <p>
              Computes dynamic pricing and validates coupons during checkout.
            </p>
            <ul>
              <li><strong>Dynamic Pricing Signals</strong>: Evaluates competitor pricing feeds, seasonal demand patterns, and real time inventory velocity to calculate price updates.</li>
              <li><strong>Promotion Types</strong>: Supports fixed currency discounts, percentage deductions, free shipping thresholds, and bundled buy one get one offers.</li>
              <li><strong>Checkout Verification</strong>: Validates coupon eligibility, expiration timestamps, account usage limits, and minimum order values before final payment authorization.</li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <p>
              A structured guide for navigating a 45 minute system design interview on ecommerce architectures.
            </p>
            <ul>
              <li>
                <strong>25 minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on core catalog and checkout paths, deferring multi warehouse and edge details unless requested.</p>
                <ul className="minute-cut-list">
                  <li>Functional and non functional requirements with catalog vs checkout separation (3 min)</li>
                  <li>Fast checkout walkthrough covering cart session, inventory reservation, and payment authorization (7 min)</li>
                  <li>CQRS pattern separating read heavy catalog queries from write heavy order processing (6 min)</li>
                  <li>Inventory reservation mechanics using optimistic locking or Redis atomic counters (5 min)</li>
                  <li>Elasticsearch faceted search synchronized via Change Data Capture (4 min)</li>
                </ul>
              </li>
              <li><strong>60 second checkout summary</strong>: Walk through adding an item to the Redis cart, reserving inventory with a 15 minute TTL during checkout initiation, authorizing payment through an external gateway, persisting the order record, and committing inventory. Highlight that temporary search index lag is acceptable for browsing, but checkout must always verify live stock against the primary write database.</li>
              <li>Open by contrasting massively read heavy catalog browsing with write heavy, consistency critical checkout, establishing early that these two distinct traffic shapes require isolated architectures.</li>
              <li>Explain CQRS where PostgreSQL manages orders and inventory while Elasticsearch and Redis handle product discovery and facet filtering.</li>
              <li>Address inventory race conditions explicitly by walking through row locks or Redis Lua check-and-decrement scripts, because overselling is the primary failure mode interviewers probe.</li>
              <li>Detail how Change Data Capture pipelines stream database commits into Kafka to keep Elasticsearch and Redis caches updated asynchronously.</li>
              <li>Frame the shopping cart as a session scoped Redis hash with asynchronous persistence, cleanly isolated from persistent order records.</li>
              <li>Highlight the common architectural pitfall of using a single monolithic database for catalog browsing, cart management, and order processing, which inevitably causes high volume sales browsing to exhaust checkout database connections.</li>
            </ul>
          </section>

          <section>
            <h3>Related Problems</h3>
            <p>
              Ecommerce platform architectures intersect directly with these specialized system designs and foundational distributed systems concepts:
            </p>
            <ul>
              <li>
                <Link prefetch={false} href="/system-design/problems/68-flash-sale-system" className="content-internal-link">
                  Flash Sale System
                </Link> explores high concurrency inventory decrement scripts, Redis token buckets, and virtual waiting room queues under extreme traffic spikes.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">
                  Payment Gateway
                </Link> details distributed idempotency keys, payment service provider integrations, and two phase authorization and capture settlement.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/48-recommendation-system" className="content-internal-link">
                  Recommendation System
                </Link> examines offline collaborative filtering, real time candidate generation, and low latency feature serving.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/70-review-rating-system" className="content-internal-link">
                  Review and Rating System
                </Link> analyzes asynchronous sentiment analysis, spam moderation pipelines, and rolling score aggregations.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/75-fraud-detection-system" className="content-internal-link">
                  Fraud Detection System
                </Link> details real time rule evaluation, velocity checks, and machine learning scoring on payment transactions.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">
                  Distributed Transactions: 2PC vs Saga
                </Link> provides foundational comparisons between blocking two phase commits and orchestrator-driven compensating saga workflows.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">
                  Caching Patterns and Invalidation
                </Link> explores cache aside, write through, and TTL expiration strategies across distributed caching layers.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox" className="content-internal-link">
                  Microservices Patterns: Strangler, Saga, and Outbox
                </Link> examines the transactional outbox pattern and message relay mechanisms for atomic database writes and event publishing.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/04-scaling-0-to-1m-users" className="content-internal-link">
                  Scaling 0 to 1M Users
                </Link> establishes foundational scaling tiers from monolithic databases to decoupled microservices and read replicas.
              </li>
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
            <h3>Why MongoDB or DynamoDB for Product Catalog (Not MySQL)?</h3>
            <p>
              Balancing consistency guarantees, latency SLAs, and partition tolerance across product catalogs, inventory management, distributed transactions, and search infrastructure. The first comparison evaluates document databases against relational schemas for highly variable product category attributes.
            </p>
            <p>Product data is inherently heterogeneous. Apparel has size, color, fabric, and fit attributes. Electronics has RAM, CPU, screen size, GPU, and battery life. Books have ISBN, author, publisher, page count, and language.</p>
            <ContentTable
              headers={["Relational approach", "Result"]}
              rows={[
                { "Relational approach": "Option A: Single wide table with 200+ nullable columns", "Result": "Sparse data layout, high storage overhead, and less efficient indexing." },
                { "Relational approach": "Option B: Entity Attribute Value (EAV) pattern", "Result": "Poor query latency, weak schema-level type enforcement, and multiple JOIN operations per attribute lookup." },
                { "Relational approach": "Option C: Native JSON column", "Result": "Better schema flexibility, but query optimization and secondary indexing become harder to manage at very large catalog scale." },
              ]}
              caption="Relational Database Approaches (MySQL / PostgreSQL)"
            />
            <h4>Document Database Approach (MongoDB / DynamoDB)</h4>
            <ul>
              <li>Each product record encapsulates only its relevant attributes without NULL padding.</li>
              <li>Category expansions do not require relational table schema migrations, although new indexes may still need separate rollout work.</li>
              <li>Rich queries over nested attribute structures: <code>{'db.products.find({"attributes.RAM": "16GB"})'}</code>.</li>
              <li>Secondary indexes support high cardinality filtered searches.</li>
            </ul>
            <CodeBlock language="json" code={`// Apparel document structure:
{
  "product_id": "prod_102",
  "title": "Running Crewneck",
  "category": "clothing",
  "attributes": { "size": ["S", "M", "L", "XL"], "color": "Navy", "fabric": "Cotton" }
}

// Electronics document structure:
{
  "product_id": "prod_504",
  "title": "Developer Laptop Pro",
  "category": "electronics",
  "attributes": { "RAM": "32GB", "CPU": "M3 Max", "screen": "16-inch", "GPU": "30-core" }
}`} />
            <h4>Workloads Requiring Relational Databases</h4>
            <ul>
              <li><strong>Orders:</strong> ACID transaction guarantees spanning orders, line items, and payment references.</li>
              <li><strong>Inventory:</strong> Strict consistency with <code>CHECK (quantity &gt;= 0)</code> constraints.</li>
              <li><strong>User accounts:</strong> Relational integrity across users, delivery addresses, and saved payment profiles.</li>
            </ul>
            <p><strong>Recommendation:</strong> Use PostgreSQL or MySQL for transactional order and inventory domains, and MongoDB or DynamoDB for the product catalog.</p>
          </section>

          <section>
            <h3>Inventory Management: The Hardest Problem</h3>
            <p>
              Analyzing concurrency control mechanisms to prevent overselling under high checkout contention:
            </p>
            <CodeBlock language="sql" code={inventoryTradeoffsSql} />
            <CodeBlock language="lua" code={inventoryTradeoffsLua} />
          </section>

          <section>
            <h3>Saga Pattern vs 2PC for Distributed Transactions</h3>
            <p>
              Compares distributed coordination patterns across autonomous microservice databases.
            </p>
            <p>Order placement spans multiple distributed services:</p>
            <FlowList items={[
              { title: "Inventory Service", children: "Reserve stock." },
              { title: "Order Service", children: "Create the order in PAYMENT_PENDING." },
              { title: "Payment Service", children: "Authorize payment." },
              { title: "Inventory Service", children: "Commit the reservation." },
              { title: "Order Service", children: "Move the order to PAYMENT_AUTHORIZED and start fulfillment." },
              { title: "Payment Service", children: "Capture payment after shipment." },
              { title: "Notification Service", children: "Send confirmation." },
            ]} />
            <h4>Two Phase Commit (2PC)</h4>
            <p>The coordinator asks all participants, &quot;Can you commit?&quot; If all respond YES, the coordinator broadcasts COMMIT. If any responds NO, the coordinator broadcasts ABORT.</p>
            <ul>
              <li><strong>Blocking:</strong> If the coordinator crashes after the prepare phase, participants can hold locks until recovery.</li>
              <li>High latency caused by synchronous multi phase coordination.</li>
              <li>Tight coupling across heterogeneous microservice databases.</li>
            </ul>
            <h4>Saga Pattern (Recommended)</h4>
            <p>Each step commits locally and defines an explicit compensating action for a later failure.</p>
            <ContentTable
              headers={["Step", "Compensation"]}
              rows={[
                { "Step": "1. Reserve Inventory", "Compensation": "Release Inventory" },
                { "Step": "2. Create Order (PENDING)", "Compensation": "Cancel Order" },
                { "Step": "3. Authorize Payment", "Compensation": "Void Authorization" },
                { "Step": "4. Commit Inventory + Start Fulfillment", "Compensation": "Void Authorization + release inventory if required" },
                { "Step": "5. Capture Payment after Shipment", "Compensation": "Refund if capture must be reversed" },
                { "Step": "6. Send Notification", "Compensation": "No compensation required" },
              ]}
            />
            <p><strong>Failure scenario:</strong> If Step 3 fails, cancel the pending order if required, release the inventory reservation, and return a descriptive payment failure response to the user.</p>
            <h4>Coordination Models</h4>
            <p><strong>Orchestration (Recommended for order workflows):</strong> Order Service acts as the centralized orchestrator. It invokes each service sequentially and executes compensating transactions upon failure. Benefits are an explicit state machine, clear operational tracing, and centralized error handling. The trade-off is that the orchestrator coordinates all steps and requires durable execution state.</p>
            <p><strong>Choreography (Event-driven):</strong> Services publish events to Kafka, and downstream services react autonomously. This provides a loosely coupled service architecture. The trade-offs are that cross service workflows become harder to trace, and compensations across event handlers become more complex.</p>
          </section>

          <section>
            <h3>Search: Elasticsearch vs Database Full Text Search</h3>
            <p>
              Compares native relational text indexing with dedicated distributed search clusters.
            </p>
            <ContentTable
              headers={["Search engine", "Strengths", "Limitations or trade-offs"]}
              rows={[
                { "Search engine": "MySQL FULLTEXT Index", "Strengths": "Simple operational model without additional cluster infrastructure", "Limitations or trade-offs": "Limited relevance scoring and ranking customizability. Not designed to sustain low latency faceted aggregations across brand, price range, and rating at this catalog scale. Lacks fuzzy matching for typographical errors (for example, matching iphne to iPhone). No autocomplete prefix suggesters. Query latency becomes harder to keep predictable at 500M SKUs under high concurrent search traffic" },
                { "Search engine": "Elasticsearch (Recommended)", "Strengths": "BM25 relevance scoring tuned with term frequency and document length normalization. High performance multi dimensional faceted search using bucket aggregations. Fuzzy matching, synonym dictionaries, and language-specific stemming. Low latency autocomplete using prefix completion suggesters. Horizontal scalability through shard distribution across worker nodes. Near real time indexing with typical document visibility within 1 to 5 seconds from the database write", "Limitations or trade-offs": "Additional infrastructure footprint and cluster management overhead. Not a primary source of truth, requiring continuous synchronization from transactional databases" },
              ]}
            />
            <h4>Synchronization Architecture</h4>
            <p>Catalog database changes stream through Kafka using Change Data Capture or an equivalent change stream. Elasticsearch consumer workers ingest events and index documents asynchronously. Typical end-to-end sync latency is 1 to 5 seconds under normal load.</p>
          </section>

          <section>
            <h3>Cart Design: Redis vs Database vs Client Side</h3>
            <p>
              Compares session storage tiers for shopping cart persistence, latency, and recovery.
            </p>
            <ContentTable
              headers={["Storage tier", "Strengths", "Limitations", "Best for"]}
              rows={[
                { "Storage tier": "Client Side Storage (localStorage)", "Strengths": "Zero backend server compute or storage load. Fully operational during offline periods", "Limitations": "Cart is lost upon device switch, browser cache clearance, or private browsing sessions. No cross device synchronization. Vulnerable to client tampering, requiring mandatory price revalidation", "Best for": "Unauthenticated guest browsing before session creation" },
                { "Storage tier": "Relational Database (PostgreSQL or MySQL)", "Strengths": "Persistent across sessions and devices. Strict ACID transaction guarantees", "Limitations": "Incurs a database write for every cart item addition, modification, or removal. Higher resource overhead for ephemeral sessions where many carts are abandoned", "Best for": "Carts requiring stronger durability or recovery guarantees than the session cache provides" },
                { "Storage tier": "Redis Hash (Recommended)", "Strengths": "Sub-millisecond read and write latency. Append Only File (AOF) persistence can preserve state across process restarts when configured durably. Automatic expiration using TTL (auto-expires abandoned carts after 30 days). Native hash data structure: HSET cart:{user_id} {product_id} {quantity}", "Limitations": "In-memory storage still requires replication and careful cluster sizing. A separate durable cart store is only needed when business requirements exceed Redis recovery guarantees", "Best for": "Authenticated users at high scale" },
              ]}
            />
            <h4>Hybrid Architecture (Industry Standard)</h4>
            <FlowList items={[
              { title: "Guest users", children: "Cart state persists in browser localStorage." },
              { title: "Authentication", children: "Guest cart merges into Redis session store upon user login." },
              { title: "Logged-in browsing", children: "Redis serves as the primary low latency cart store." },
              { title: "Checkout initiation", children: "Line item prices, discounts, and inventory stock are re-validated against the primary database." },
            ]} />
          </section>

          <section>
            <h3>Why Separate Read and Write Databases (CQRS)?</h3>
            <p>
              Isolates read heavy catalog browsing from write heavy order processing to maintain predictable conversion performance.
            </p>
            <p><strong>Without CQRS:</strong> A single database handles both catalog browsing reads and checkout processing writes. During sales events, spikes in checkout write traffic saturate database connections, causing product browsing pages to slow down and reducing customer conversion.</p>
            <h4>With CQRS (Command Query Responsibility Segregation)</h4>
            <p><strong>Write Model:</strong> PostgreSQL clusters manage orders and inventory with ACID transactions and CHECK constraints.</p>
            <p><strong>Read Model:</strong> Elasticsearch handles full text search and faceted filtering. Redis caches hot product detail pages. MongoDB read replicas serve catalog browsing queries.</p>
            <p><strong>Synchronization:</strong> Transactional writes record domain events in an outbox, and an outbox relay publishes them to Kafka so read models update asynchronously.</p>
            <h4>Benefits</h4>
            <ul>
              <li>Reads and writes scale independently according to traffic asymmetry. In this baseline, 5B product page views vs 10M daily orders represents roughly 500 product page views per order, which illustrates the much heavier browsing workload.</li>
              <li>Each database technology is optimized for its specific access pattern.</li>
              <li>Write database load during peak flash sales is isolated from catalog read capacity, reducing the chance that checkout spikes degrade browsing latency.</li>
            </ul>
            <p><strong>Trade-offs:</strong> Eventual consistency between write and read models introduces a transient sync lag, and architectural and operational complexity increases.</p>
            <p><strong>Mitigating the Consistency Gap:</strong> When a product price is updated, Kafka normally synchronizes Elasticsearch within 1 to 5 seconds. To prevent checkout with stale catalog data, the checkout orchestrator always re-fetches authoritative pricing and stock directly from the write database before charging the customer.</p>
          </section>
        </div>
      ),
    },
  ],
};
