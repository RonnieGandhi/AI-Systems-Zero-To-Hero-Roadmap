import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "22-ecommerce-platform",
  targetLevel: "senior",
  sheetGuidance: {
    arch25:
      "Classic commerce flow. Nail catalog/search separation, cart with inventory reservation TTL, order state machine, facet search, and payment orchestration with saga/compensation.",
    arch50:
      "Add flash sale hot-SKU handling (#68), multi-warehouse inventory, and eventual consistency between search index and catalog.",
    arch75:
      "Staff: global inventory split-brain prevention, idempotent payment reconciliation, and how to run Black Friday without overselling.",
  },
  preamble: {
    prompt:
      "Design an e-commerce platform like Amazon. Users browse a product catalog, search with filters, add items to cart, checkout, and pay. Support inventory management so overselling doesn't occur.",
    clarifyingQuestions: [
      {
        question: "Catalog size and search QPS?",
        why: "100M SKUs with 50K search QPS drives Elasticsearch cluster sizing vs SQL full-text.",
      },
      {
        question: "Inventory model — single warehouse or multi-warehouse?",
        why: "Multi-warehouse adds reservation per location and ship-from-nearest logic at checkout.",
      },
      {
        question: "Cart reservation TTL — how long hold inventory?",
        why: "15 min standard; too short = checkout anxiety; too long = inventory locked during flash sales.",
      },
      {
        question: "Payment — authorize at checkout or capture at ship?",
        why: "Auth-hold at checkout + capture at ship is standard; affects order state machine and compensation on cancel.",
      },
    ],
    inScope: [
      "Product catalog and category hierarchy",
      "Search with facets/filters",
      "Shopping cart with inventory reservation",
      "Order state machine (create → pay → fulfill → ship)",
      "Payment orchestration with failure compensation",
    ],
    outOfScope: [
      "Recommendation engine (#48)",
      "Review/rating system (#70)",
      "Warehouse management / WMS internals",
      "Fraud detection (#75) — assume basic rules exist",
    ],
    assumptions: [
      "100M SKUs, 10M DAU, 100K orders/day peak",
      "50K search QPS peak, 10:1 browse-to-buy ratio",
      "15-min cart reservation TTL",
      "Single payment provider with auth + capture API",
    ],
  },
  probes: [
    {
      question: "How do you structure the product catalog?",
      answer:
        "Separate Catalog Service (source of truth) from Search Index (denormalized read model). Catalog DB (PostgreSQL/CockroachDB): products, variants (SKU), attributes, pricing, category tree (closure table or materialized path). Product page reads from catalog cache (Redis) keyed by SKU. Category browsing: pre-computed category → product_id lists in Redis, paginated. Price changes: event to Kafka → invalidate cache + async search index update. Staff: avoid storing inventory count in catalog — that's Inventory Service's domain (separate bounded context).",
      level: "senior",
    },
    {
      question: "Cart + inventory reservation — prevent overselling during checkout.",
      answer:
        "On 'Add to Cart': soft reservation NOT yet — just cart line item in Redis/DB. On 'Proceed to Checkout': Inventory Service reserves stock: UPDATE inventory SET available = available - qty WHERE sku = ? AND available >= qty (optimistic) or SELECT FOR UPDATE (pessimistic for hot SKUs). Success → reservation_id with 15-min TTL (Redis key reservation:{id} + DB row). Cart binds to reservation_id. TTL expiry: background job releases reservation (available += qty). On payment success: reservation → committed (permanent decrement). On payment fail/timeout: release reservation. Two users, 1 item left: second checkout gets 409 Out of Stock at reservation step, not after payment.",
      level: "senior",
    },
    {
      question: "Order state machine — states, transitions, and failure handling.",
      answer:
        "States: CREATED → PAYMENT_PENDING → PAID → FULFILLING → SHIPPED → DELIVERED | CANCELLED | REFUNDED. CREATED: order persisted with line items + reservation_ids. PAYMENT_PENDING: payment auth initiated (idempotency key = order_id). PAID: auth confirmed → reservation committed → emit order.paid to fulfillment. FULFILLING: warehouse picks/packs. SHIPPED: tracking number assigned; payment captured (if auth+capture split). CANCELLED: from CREATED/PAYMENT_PENDING (release reservation) or PAID (refund saga). Every transition: event sourced to Kafka for downstream (email, analytics, search index stock update). Outbox pattern ensures DB write + event publish atomicity.",
      level: "senior",
    },
    {
      question: "Search with facets — architecture and consistency.",
      answer:
        "Elasticsearch index: document per SKU with denormalized fields (title, brand, category_path, price, avg_rating, in_stock boolean, attributes as nested). Facets: terms aggregation on brand, category, price ranges, color. Query flow: Search API → ES bool query (text match + filter facets) → return SKU IDs + aggregations for filter UI. Catalog changes → CDC (Debezium) → Kafka → indexer updates ES doc. Lag: 1–5 sec acceptable for browse; 'in_stock' facet may be stale — product page does live inventory check. Reindex strategy: blue-green index alias swap for schema changes. Avoid facet counts from DB at query time — too slow at 100M SKUs.",
      level: "senior",
    },
    {
      question: "Payment orchestration — auth succeeds but order commit fails?",
      answer:
        "Saga pattern with compensation. Happy path: reserve inventory → create order → auth payment → commit inventory → mark PAID. Failure after auth: compensation runs — void auth (payment provider API), release reservation, mark order CANCELLED. Idempotency: payment provider keyed by order_id; void is safe to retry. Orchestrator (Temporal/Camunda or hand-rolled state machine) persists saga state; on crash, resumes from last step. Staff: never capture before ship confirmation for long-lead items — auth hold expires in 7 days (Visa rules). Re-auth cron for orders stuck in FULFILLING > 5 days.",
      level: "staff",
    },
    {
      question: "Flash sale — 10K units, 100K users hit checkout simultaneously?",
      answer:
        "Hot SKU path: pessimistic row lock too slow (serializes 100K requests). Use Redis DECR with pre-loaded stock counter: DECR sku:123:available → if >= 0, reservation token granted; else rollback INCR. Counter synced from DB pre-sale; reconciliation job fixes drift post-sale. Queue excess users: 'You are #4,521 in line' with WebSocket position updates (see #68). Rate-limit add-to-cart per user. CDN-cache product page but NEVER cache inventory count. Accept ~0.1% oversell with post-sale cancellation + compensation as last resort — business decision.",
      level: "staff",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — Monolith commerce",
      description:
        "Single Rails/Java monolith: catalog + cart + orders + inventory in one PostgreSQL. SQL LIKE search. Synchronous payment. Simple status enum on orders.",
      components: ["Monolith", "PostgreSQL", "SQL search", "Sync payment"],
      trigger: "Search p99 > 2 sec at 1M SKUs; oversell incident during promotion",
    },
    {
      phase: "Phase 2 — Service split + search index",
      description:
        "Extract Catalog, Inventory, Order, Payment services. Elasticsearch for search/facets. Redis cart + reservation TTL. Kafka for order events. Payment saga with auth/capture split.",
      components: ["Microservices", "Elasticsearch", "Redis reservations", "Kafka events", "Payment saga"],
      trigger: "Black Friday: 10× order volume; inventory contention causes 503s",
    },
    {
      phase: "Phase 3 — Scale + multi-warehouse",
      description:
        "Multi-warehouse inventory with ship-from-nearest at checkout. Redis hot-SKU counters for flash sales. CockroachDB for global inventory. Temporal for durable sagas. Real-time stock sync to ES via CDC.",
      components: ["Multi-warehouse inventory", "Redis hot counters", "Temporal sagas", "CDC to ES", "Global DB"],
      trigger: "International expansion requires inventory split across regions",
    },
  ],
  operational: {
    slos: [
      { metric: "Search p99 latency", target: "< 200ms", rationale: "Browse experience — direct revenue impact" },
      { metric: "Checkout success rate", target: "99.5%", rationale: "Includes payment + reservation — lost cart = lost revenue" },
      { metric: "Oversell rate", target: "< 0.01%", rationale: "Trust and fulfillment cost" },
      { metric: "Order event processing lag", target: "< 30 sec", rationale: "Downstream fulfillment trigger" },
    ],
    incidents: [
      {
        scenario: "Elasticsearch cluster yellow — facet counts wrong",
        detection: "Search latency 3× baseline; missing facet buckets; unassigned shards alert",
        mitigation: "Route search to replica index; disable non-critical facets; accelerate replica recovery; product pages still serve from catalog cache",
      },
      {
        scenario: "Reservation leak — inventory counts drift to zero without sales",
        detection: "Available stock = 0 but no pending orders; reservation table has expired rows not released",
        mitigation: "Run release job manually; fix TTL reaper bug; reconcile Redis counters from DB; pause sales on affected SKUs",
      },
      {
        scenario: "Payment double-charge on retry",
        detection: "Customer support tickets; payment provider shows duplicate auth for same order_id",
        mitigation: "Idempotency keys enforced at gateway; void duplicate auths; root cause in client retry without idempotency header",
      },
    ],
    costDrivers: [
      "Elasticsearch: 100M docs × 3 KB avg × 3 replicas ≈ 900 GB RAM cluster — dominant search cost",
      "Payment fees: 100K orders × $50 AOV × 2.9% ≈ $145K/day",
      "Kafka order events: low volume vs catalog CDC — CDC at 10K changes/sec during reindex is the spike",
    ],
    multiRegion:
      "Catalog replicated globally (read-heavy). Inventory partitioned by warehouse region — checkout routes to regional inventory service. Orders pinned to region of ship-from warehouse. Payment in local currency via regional provider. Search index per region (locale-specific ranking).",
  },
};
