import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";

const capacityRows = [
  { metric: "Products tracked", value: "100M" },
  { metric: "Retailers", value: "50+" },
  { metric: "Price data points / day", value: "500M (100M products x ~5 price updates avg)" },
  { metric: "Search queries / sec", value: "10K" },
  { metric: "Price alert checks / day", value: "50M" },
  { metric: "Price history storage", value: "~2 TB/year" },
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

export const content: ProblemContent = {
  slug: "71-price-comparison-engine",
  title: "Design a Price Comparison Engine",
  order: 71,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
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
      icon: "â—ˆ",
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
      title: "Product Matching",
      icon: "â‡Œ",
      content: (
        <CodeBlock code={`Same product, different retailers:
  Amazon: "Apple AirPods Pro 2nd Gen USB-C" - $199.99
  BestBuy: "AirPods Pro (2nd generation) with USB-C" - $189.99
  Walmart: "Apple AirPods Pro 2 USB-C Charging" - $194.00

How to identify these as the SAME product?

Layer 1: UPC/EAN/GTIN matching (if available)
  Universal Product Code is globally unique per product
  If two listings share UPC -> same product (99.9% confidence)
  Problem: many listings don't include UPC

Layer 2: Brand + Model Number matching
  Extract brand ("Apple") + model ("AirPods Pro 2nd Gen") from title
  NER (Named Entity Recognition) to extract structured attributes
  Normalize: "2nd Gen" = "2nd generation" = "Gen 2"
  Match if brand + model match after normalization

Layer 3: ML-based fuzzy matching
  Features: title similarity (cosine of TF-IDF), category match,
    price proximity (same product should have similar price), image similarity
  Model: Siamese network or gradient boosted classifier
  Output: P(same_product) for each pair of listings
  Threshold: > 0.9 -> auto-match, 0.7-0.9 -> human review, < 0.7 -> different

Scaling: 100M products x 50 retailers = 5B potential pairs -> impossible to compare all
  Blocking: only compare products in same category + similar price range
  Reduces to ~1M comparisons -> tractable`} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Price Ingestion Pipeline",
      icon: "â‡Œ",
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
      icon: "â‡Œ",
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
        <>
          <CodeBlock code={getPricesApi} />
        </>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "â—«",
      content: (
        <>
          <h4>PostgreSQL â€” Products &amp; Current Prices</h4>
          <CodeBlock code={pgPriceCompare} />
          <h4>ClickHouse â€” Price History</h4>
          <CodeBlock code={chPriceHistory} />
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
      title: "Deep Dive",
      icon: "â‡†",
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

