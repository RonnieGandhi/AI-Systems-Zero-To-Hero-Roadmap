import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";

const capacityRows = [
  { metric: "Products tracked", calculation: "Given", value: "100M" },
  { metric: "Retailers", calculation: "Given", value: "50+" },
  { metric: "Price data points / day", calculation: "100M products × ~5 price updates", value: "500M (100M products x ~5 price updates avg)" },
  { metric: "Search queries / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "10K" },
  { metric: "Price alert checks / day", calculation: "Given (assumption documented in value)", value: "50M" },
  { metric: "Price history storage", calculation: "Given", value: "~2 TB/year" },
];

const getPricesApi = `GET /api/v1/products/{product_id}/prices
--> { "product": { "name": "AirPods Pro 2", "image": "..." },
      "prices": [
        { "retailer": "Amazon", "price": 199.99, "shipping": "Free",
          "url": "https://...", "in_stock": true, "updated_at": "..." },
        { "retailer": "BestBuy", "price": 189.99, ... }
      ],
      "price_history": { "30d_low": 179.99, "30d_high": 249.99, "current_vs_avg": "-12%" } }

GET /api/v1/search?q=airpods+pro&sort=price_asc&min_price=100&max_price=300

POST /api/v1/alerts
{ "product_id": "prod-123", "target_price": 180.00 }`;

const pgPriceCompare = `CREATE TABLE products (
    product_id UUID PRIMARY KEY, name TEXT, brand VARCHAR(100),
    category VARCHAR(100), upc VARCHAR(20), image_url TEXT,
    attributes JSONB, created_at TIMESTAMPTZ
);
CREATE TABLE current_prices (
    product_id UUID, retailer_id VARCHAR(50),
    price DECIMAL(10,2), currency CHAR(3), shipping_cost DECIMAL(10,2),
    in_stock BOOLEAN, url TEXT, updated_at TIMESTAMPTZ,
    PRIMARY KEY (product_id, retailer_id)
);
CREATE TABLE price_alerts (
    alert_id UUID PRIMARY KEY, user_id UUID, product_id UUID,
    target_price DECIMAL(10,2), active BOOLEAN DEFAULT TRUE,
    INDEX idx_product_active (product_id, active, target_price)
);`;

const chPriceHistory = `CREATE TABLE price_history (
    product_id UUID, retailer_id String, price Float32,
    in_stock UInt8, recorded_at DateTime, recorded_date Date
) ENGINE = MergeTree() PARTITION BY toYYYYMM(recorded_at)
  ORDER BY (product_id, retailer_id, recorded_at);`;

const ftRows = [
  { concern: "Stale prices", solution: "TTL-based freshness; show 'last updated X hours ago'; flag stale" },
  { concern: "Retailer API down", solution: "Serve last known price with staleness indicator; retry with backoff" },
  { concern: "Wrong product match", solution: "Human review queue for low-confidence matches; user 'report wrong match'" },
  { concern: "Price scraping blocked", solution: "Proxy rotation, rate limiting, fallback to affiliate API" },
  { concern: "Alert notification lost", solution: "Kafka at-least-once; dedup by (alert_id, trigger_time)" },
];



const kafkaEventDesign = `Topic: price_comparison_engine-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "price_comparison_engine-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: price_comparison_engine-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Price Comparison Engine: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "71-price-comparison-engine",
  category: "commerce-marketplace",
  difficulty: "medium",
  companies: ["Google","Amazon","PayPal"],
  relatedConcepts: ["12-caching-patterns-and-invalidation","17-message-queues-fundamentals","10-indexing-and-query-optimization","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "71-price-comparison-engine",
  "targetLevel": "senior",
  "preamble": {
    "prompt": "Design Price Comparison Engine.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Web scraping pipeline, Price normalization, Product matching (entity resolution)?",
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
      "Web scraping pipeline",
      "Price normalization",
      "Product matching (entity resolution)",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Full catalog/search infrastructure (#12)",
      "Payment checkout flow (#24)",
      "Fraud and abuse ML pipelines"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for price comparison engine in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design Web scraping pipeline?",
      "answer": "Web scraping pipeline: When designing web scraping pipeline in price comparison engine, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare web scraping pipeline to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design price normalization?",
      "answer": "price normalization: When designing price normalization in price comparison engine, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare price normalization to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design product matching (entity resolution)?",
      "answer": "product matching (entity resolution): When designing product matching (entity resolution) in price comparison engine, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare product matching (entity resolution) to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    },
    {
      "question": "How do you roll out a schema or API change without downtime?",
      "answer": "Expand → dual-write/dual-read → backfill → contract. For price comparison engine: version APIs (v1/v2 parallel), feature-flag new paths, maintain backward compatibility for in-flight clients. Database: add nullable column first, backfill async, then enforce NOT NULL in phase 2. Rollback plan: flip flag off within 5 minutes.",
      "level": "staff"
    },
    {
      "question": "What would you monitor, and what page would you at 2am?",
      "answer": "Golden signals tied to user impact for price comparison engine: p99 latency on core API, 5xx rate, queue consumer lag, cache hit ratio, error budget burn. Page when: p99 > 2× SLO for 5min OR error rate > 0.5% OR lag > 120s. First action: rollback/canary halt before deep debugging. Runbook links from alert annotation.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core price comparison engine flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design a Price Comparison Engine",
  order: 71,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Aggregate prices</strong>: Collect prices for the same product from multiple retailers/sellers</li>
          <li><strong>Product matching</strong>: Identify the same product across different sites (different names/URLs)</li>
          <li><strong>Price tracking</strong>: Track price history over time; show price trends and charts</li>
          <li><strong>Price alerts</strong>: Notify users when price drops below their target</li>
          <li><strong>Search &amp; browse</strong>: Search products; filter by category, brand, price range</li>
          <li><strong>Best deal identification</strong>: Show cheapest option with total cost (price + shipping + tax)</li>
          <li><strong>Coupon integration</strong>: Show applicable coupons/deals alongside prices</li>
          <li><strong>Retailer ratings</strong>: Show retailer reliability and shipping speed</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Freshness</strong>: Prices updated at least every 6 hours; popular products every 1 hour</li>
          <li><strong>Scale</strong>: 100M+ products, 50+ retailers, 1B+ price data points</li>
          <li><strong>Search Latency</strong>: &lt; 200 ms for product search with price comparison</li>
          <li><strong>Accuracy</strong>: Prices must reflect actual retailer prices (stale prices erode trust)</li>
          <li><strong>Availability</strong>: 99.9%</li>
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
      title: "Product Matching",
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
      title: "Price Ingestion Pipeline",
      icon: "⇌",
      content: (
        <CodeBlock code={`Three data sources:

1. Affiliate APIs (best quality):
   Amazon Product Advertising API, eBay API, etc.
   Structured data: price, availability, shipping, images
   Rate limited: ~1 request/sec per API key
   Coverage: major retailers only

2. Data Feeds (bulk):
   Retailers provide CSV/XML feeds daily with all products + prices
   Process: download feed -> parse -> match products -> update prices
   Coverage: retailers with affiliate programs

3. Web Scraping (fill gaps):
   Crawl retailer websites for products without API/feed
   Challenges: anti-bot measures, dynamic JS rendering, rate limiting
   Legal: must comply with robots.txt and terms of service
   Use: headless browser (Playwright) + residential proxy rotation
    
Pipeline:
  Source -> Kafka (raw price events) -> Flink (dedup, validate, match)
    -> PostgreSQL (current prices) + ClickHouse (price history)
  
  Validation:
  - Price is positive and reasonable (not $0.01 for a laptop)
  - Currency is correct
  - Product URL is still valid
  - Price change < 50% from previous (flag for review if larger)`} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Price Alert System",
      icon: "⇌",
      content: (
        <CodeBlock code={`User sets alert: "Notify me when AirPods Pro drops below $180"

Implementation:
  1. Alerts stored in PostgreSQL:
     alerts: { alert_id, user_id, product_id, target_price, active }
     Index on (product_id, active, target_price)

  2. Price update arrives for product X at $175:
     SELECT user_id FROM alerts 
     WHERE product_id = 'X' AND active = true AND target_price >= 175

  3. For each matching user: send push/email notification
     Mark alert as triggered: UPDATE alerts SET active = false

  Optimization: batch check
    Flink consumer: accumulate price updates for 1 minute
    Batch query: SELECT * FROM alerts WHERE product_id IN (updated_products)
                 AND target_price >= current_price AND active = true
    Send notifications in batch -> reduces DB round trips`} />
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
          <CodeBlock code={getPricesApi} />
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
          <h4>PostgreSQL: Products &amp; Current Prices</h4>
          <CodeBlock code={pgPriceCompare} />
          <h4>ClickHouse: Price History</h4>
          <CodeBlock code={chPriceHistory} />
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
              <li>Frame as a crawl-and-serve system: 100M+ products with tiered refresh rates — hot products hourly, long tail every 24-48 hours.</li>
              <li>Explain product matching across retailers via UPC/GTIN normalization plus fuzzy title matching for products without barcodes.</li>
              <li>Cover total-cost comparison (price + shipping + estimated tax) — sorting by sticker price alone misleads shoppers.</li>
              <li>Walk through scraper fleet architecture: headless Chromium workers, residential proxies, 1 req/sec/domain rate limit.</li>
              <li>Mention ClickHouse for price history — rolling 90-day median detects fake "was $200, now $100" sale manipulation.</li>
              <li>Discuss price alert service: user sets target → background job compares on each crawl → push notification on drop.</li>
              <li>Common pitfall: crawling every product at the same frequency — burning proxy budget on dead listings while hot SKUs go stale.</li>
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
          <h4>Total Cost Comparison (Not Just Price)</h4>
          <CodeBlock code={`Price alone is misleading:
  Amazon: $189.99 + Free shipping + no tax in some states = $189.99
  SmallRetailer: $179.99 + $9.99 shipping + $14.40 tax = $204.38

Show total_cost = price + shipping + estimated_tax
Sort by total_cost, not just price. This is what smart shoppers actually care about.
Tax estimation: use user's zip code + product category + state tax rules.`} />
          <h4>Web Scraper Architecture</h4>
          <CodeBlock code={`Not all 100M products need the same crawl frequency:

Tier 1 (Hot products, top 1%): crawl every 1 hour
  Products with > 1000 daily views or active price alerts
  ~1M products x 24 crawls/day = 24M crawls/day

Tier 2 (Popular, top 10%): crawl every 6 hours
  ~10M products x 4 crawls/day = 40M crawls/day

Tier 3 (Long tail, 89%): crawl every 24-48 hours
  ~89M products x 0.5 crawls/day = 44.5M crawls/day

Total: ~108M crawls/day = ~1,250 crawls/sec

Scraper fleet:
  200 scraper workers (Kubernetes pods)
  Each worker: headless Chromium (Playwright) + residential proxy
  Rate limit: 1 request/sec/worker per retailer domain`} />
          <h4>Price Manipulation Detection</h4>
          <CodeBlock code={`Problem: Retailers may inflate prices before a "sale" to show larger discounts.
  Original price: $100. Retailer raises to $150, then "50% off" = $75.
  Misleading: actual discount from true price is only 25%.

Detection:
  1. Track rolling 90-day median price per product per retailer
  2. If current "original price" > 120% of 90-day median -> flag as potentially manipulated
  3. Show users: "Lowest price in 90 days: $75" and "Average price: $100"
  4. This is exactly what CamelCamelCamel does for Amazon prices`} />
        </>
      ),
    },
  ],
};
