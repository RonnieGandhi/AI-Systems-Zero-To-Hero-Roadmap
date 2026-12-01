import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Products tracked", calculation: "Given", value: "100M" },
  { metric: "Retailers", calculation: "Given", value: "50+" },
  { metric: "Price data points / day", calculation: "100M products x ~5 price updates", value: "500M (100M products x ~5 price updates avg)" },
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

const kafkaEventDesign = `Topic: raw-price-events
  Partitions: 256
  Partition key: retailer_id (preserves per-retailer crawl ordering)
  Retention: 7 days (replay after Flink outage)
  Replication factor: 3, min.insync.replicas: 2

Producer: Crawler connectors + affiliate feed processors (idempotent producer)
  Event: { retailer_id, product_url, price, currency, scraped_at, raw_html_s3_key }

Consumer groups:
  1. price-pipeline: Flink handles deduplication under 5 minutes, validates changes under 50%, and performs entity resolution to map product_id
  2. alert-checker: batches affected product IDs over 60 seconds and queries alerts where target_price >= new_price
  3. anomaly-detector: flags spikes or drops exceeding 50% from the rolling median to a manual review queue
  4. history-writer: inserts time-series records into ClickHouse price_history for trend charts

Sync path: GET /compare reads Redis price cache + PostgreSQL current prices < 50ms
Async path: 500M daily price updates never block synchronous API
DLQ: raw-price-events-dlq; alert when Flink lag > 5 min`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "71-price-comparison-engine",
  quickCard: {
    kind: "hld",
    archetype: "A crawl-and-serve pipeline where tiered refresh and cross-retailer product matching decide quality, and ingestion never blocks the read API.",
    decisions: [
      { choice: "Affiliate APIs first, bulk feeds second, scraping last", why: "APIs give the best data, so Playwright workers behind rotating proxies only fill catalog gaps." },
      { choice: "Tiered crawl by popularity", why: "Top 1% hourly, top 10% every 6 hours, tail every 24 to 48 hours. Uniform crawling wastes proxies on dead listings." },
      { choice: "Entity resolution by UPC, then fuzzy title", why: "UPC or GTIN is an exact match. Fuzzy title and brand covers items without barcodes, with low-confidence matches sent to human review." },
      { choice: "Sort by landed cost, not sticker price", why: "`total_cost = price + shipping + estimated_tax` can flip the winner, for example $179.99 becoming $204.38." },
      { choice: "Kafka, then Flink, then PostgreSQL and ClickHouse", why: "Flink dedupes and validates, PostgreSQL holds current offers, and ClickHouse keeps history for charts and 90-day medians." },
      { choice: "Alert matching in 1-minute Flink windows", why: "One `IN` query per window on the `(product_id, active, target_price)` index beats a query for every price update." },
    ],
    numbers: [
      { label: "products tracked", value: "100M" },
      { label: "price data points ingested per day", value: "500M" },
      { label: "search queries per second", value: "10K" },
      { label: "search p99 latency", value: "< 200ms" },
    ],
    failures: [
      { what: "Retailer blocks the scraper IP range", fix: "Rotate the residential proxy pool, fall back to the affiliate API, and serve last-known prices with a staleness badge." },
      { what: "Wrong product match spikes user reports", fix: "Raise the fuzzy-match confidence threshold, send low-confidence matches to the review queue, and disable auto-match in that category." },
      { what: "Flink consumer lag on price events", fix: "Scale Flink task managers and Kafka partitions, and pause long-tail crawls until the backlog clears." },
    ],
    followUps: [
      "How do you spot a retailer inflating the original price to fake a 50% off sale?",
      "How do you stop the same price drop from notifying a user twice?",
      "How do you compare prices across retailers that list in different currencies?",
    ],
  },
  category: "commerce-marketplace",
  difficulty: "medium",
  companies: ["Google", "Amazon", "PayPal"],
  relatedConcepts: ["12-caching-patterns-and-invalidation", "17-message-queues-fundamentals", "10-indexing-and-query-optimization", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "71-price-comparison-engine",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Crawl, normalize, match, and serve. Tiered refresh rates for hot vs long-tail SKUs. Total cost = price + shipping + tax.",
      "arch50": "Affiliate APIs for major retailers, scraping for gaps. Flink pipeline dedupes and validates. ClickHouse for price history.",
      "arch75": "Product entity resolution (UPC + fuzzy title), proxy rotation ethics, alert batching at 50M checks/day."
    },
    "preamble": {
      "prompt": "Design a price comparison engine that aggregates prices from 50+ retailers for 100M products, shows price history, and notifies users when prices drop below a target.",
      "clarifyingQuestions": [
        {
          "question": "Single retailer (Amazon-only) or multi-retailer comparison?",
          "why": "Multi-retailer needs product matching across different titles and URLs; single-retailer simplifies to crawl + alert."
        },
        {
          "question": "How fresh must prices be, such as hourly, daily, or real-time?",
          "why": "Drives the tiered crawl schedule with hot products refreshed hourly for ~1M SKUs, and the long tail refreshed every 24 to 48 hours for ~89M SKUs."
        },
        {
          "question": "Do users care about sticker price or total landed cost?",
          "why": "Price + shipping + estimated tax changes sort order; showing sticker price alone misleads shoppers."
        },
        {
          "question": "What triggers a price alert, any price drop or only drops below a user threshold?",
          "why": "50M alert checks/day against 500M price updates; batch matching in Flink reduces DB round trips."
        }
      ],
      "inScope": [
        "Multi-source price ingestion (APIs, feeds, scraping)",
        "Product entity resolution across retailers",
        "Price normalization (currency, shipping, tax)",
        "Search and comparison API",
        "Price-drop alert notifications"
      ],
      "outOfScope": [
        "Checkout and payment processing",
        "User product reviews and ratings",
        "Building retailer partnerships or affiliate billing"
      ],
      "assumptions": [
        "100M products, 50+ retailers, 10K search queries/sec",
        "500M price data points ingested per day",
        "Prices may be eventually consistent; staleness shown to users"
      ]
    },
    "probes": [
      {
        "question": "How would you design the web scraping pipeline?",
        "answer": "Three ingestion tiers: affiliate APIs (structured, rate-limited ~1 req/sec/key), daily CSV/XML feeds, and headless-browser scraping for gaps. Raw events land in Kafka; Flink validates (positive price, <50% change flags review), normalizes currency, and matches to canonical product_id. Tiered crawl: top 1% hourly (24M/day), top 10% every 6h (40M/day), long tail every 24 to 48 hours (~45M/day), totaling approximately 1,250 crawls/sec across 200 Playwright workers. Alert on crawl failure rate per retailer domain.",
        "level": "senior"
      },
      {
        "question": "How would you design price normalization?",
        "answer": "Store raw price, currency, shipping_cost, and estimated_tax separately. Compute total_cost = price + shipping + tax_estimate(user_zip). Convert foreign currencies via daily ECB rate table cached in Redis. Sort comparison results by total_cost, not sticker price. Flag stale prices (>6h for hot, >48h for tail) in API response. At 10K search queries per second, normalization is pure CPU, so cache exchange rates and tax rules in memory.",
        "level": "senior"
      },
      {
        "question": "How would you design product matching (entity resolution)?",
        "answer": "Primary key: UPC/GTIN when available (exact match across retailers). Fallback: fuzzy title + brand + model number via Elasticsearch more_like_this, human review queue for confidence < 0.85. User 'report wrong match' feeds back to training data. Wrong matches erode trust faster than stale prices, making it vital to prioritize precision over recall. Approximately 5% of SKUs lack barcodes and need fuzzy matching.",
        "level": "senior"
      },
      {
        "question": "What is the first thing that breaks as traffic grows 10x?",
        "answer": "Scraper fleet capacity and proxy budgets, because crawling every product at the same frequency wastes residential proxies on dead listings while hot SKUs go stale. At 10x price updates (5B/day), Flink consumer lag exceeds alert SLA. Fix: enforce tiered refresh, scale Flink partitions, batch alert queries (accumulate 1 min of price changes then one IN-query against alerts table).",
        "level": "senior"
      },
      {
        "question": "How do price alerts work at 50M checks per day?",
        "answer": "Alerts indexed on (product_id, active, target_price) in PostgreSQL. On price update: Flink batches affected product_ids for 60 seconds, runs SELECT user_id FROM alerts WHERE product_id IN (...) AND target_price >= new_price AND active = true. Dedup notifications by (alert_id, trigger_time) via Kafka. Mark alert inactive after trigger. Alternative (per-update query) breaks at 500M updates/day.",
        "level": "staff"
      },
      {
        "question": "How do you detect fake sale prices?",
        "answer": "Track rolling 90-day median per product per retailer in ClickHouse. If listed 'original' price exceeds 120% of median, flag as potentially manipulated. Show users 'Lowest in 90 days' and 'Average price' alongside current offer. This is the CamelCamelCamel pattern applied across retailers.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Single-Retailer MVP",
        "description": "Crawl one major retailer via affiliate API. PostgreSQL for current prices, simple alert cron. Proves matching and notification flow.",
        "components": [
          "Affiliate API poller",
          "PostgreSQL products + prices",
          "Email alert worker",
          "Basic search (Elasticsearch)"
        ],
        "trigger": "Product requests multi-retailer comparison"
      },
      {
        "phase": "Phase 2: Multi-Retailer Ingestion",
        "description": "Kafka + Flink pipeline for 500M daily price events. Entity resolution service. ClickHouse for price history charts. Tiered crawl scheduler.",
        "components": [
          "Scraper fleet + proxy rotation",
          "Flink validation pipeline",
          "ClickHouse price history",
          "Batch alert matcher"
        ],
        "trigger": "Search p99 exceeds 200ms at 10K QPS"
      },
      {
        "phase": "Phase 3: Scale and Trust",
        "description": "CDN-cached comparison pages, manipulation detection, coupon integration. Shard PostgreSQL by product_id prefix. Regional crawl nodes per retailer geography.",
        "components": [
          "Read replicas + Redis cache",
          "Manipulation detection (90-day median)",
          "Multi-region scraper pools",
          "Chrome extension price overlay"
        ],
        "trigger": "Proxy costs unsustainable or retailer blocking increases"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Search p99 latency",
          "target": "< 200ms",
          "rationale": "10K queries/sec; users compare prices in real time during shopping"
        },
        {
          "metric": "Price freshness (hot tier)",
          "target": "< 1 hour",
          "rationale": "Top 1% products (~1M SKUs) crawled hourly"
        },
        {
          "metric": "Alert delivery latency",
          "target": "< 15 minutes after price drop",
          "rationale": "50M alert checks/day; batch window adds ~1 min, notification pipeline < 14 min"
        },
        {
          "metric": "Availability",
          "target": "99.9%",
          "rationale": "Serve last-known prices with staleness badge during ingestion outage"
        }
      ],
      "incidents": [
        {
          "scenario": "Retailer blocks scraper IP range",
          "detection": "HTTP 403 rate > 10% per domain; crawl success rate drops",
          "mitigation": "Rotate residential proxy pool; fall back to affiliate API if available; serve stale prices with timestamp; reduce crawl frequency for that retailer"
        },
        {
          "scenario": "Wrong product match spikes user reports",
          "detection": "Report-wrong-match rate > 3x baseline",
          "mitigation": "Raise fuzzy-match confidence threshold; route low-confidence matches to human review queue; disable auto-match for affected category"
        },
        {
          "scenario": "Flink consumer lag on price events",
          "detection": "Consumer lag > 5 min; alert delivery SLA breach",
          "mitigation": "Scale Flink task managers; increase Kafka partitions; temporarily skip long-tail tier crawls to catch up"
        }
      ],
      "costDrivers": [
        "Residential proxy bandwidth (~1,250 crawls/sec x page size)",
        "ClickHouse storage (~2 TB/year price history)",
        "Headless browser compute (200 Playwright pods)",
        "Elasticsearch index size for 100M products"
      ],
      "multiRegion": "Crawl workers near retailer CDN edges (US-East for Amazon US, EU-West for European retailers). Single authoritative product catalog region; replicate read-only comparison API to edge via CDN. Price history in ClickHouse with cross-region replication for analytics."
    }
  },
  title: "Design a Price Comparison Engine",
  order: 71,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer how fresh prices must be and whether product matching across retailers is in scope. Clarify if price alerts and historical charts are required for this round.</p>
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
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Interviewers focus heavily on price freshness and search latency. Call out the ingestion vs serving split early, as crawls are inherently slow and bursty, and the user-facing comparison API must never block on web scrape latency.</p>
          <ul>
            <li><strong>Freshness</strong>: Prices updated at least every 6 hours; popular products every 1 hour</li>
            <li><strong>Scale</strong>: 100M+ products, 50+ retailers, 1B+ price data points</li>
            <li><strong>Search Latency</strong>: &lt; 200 ms for product search with price comparison</li>
            <li><strong>Accuracy</strong>: Prices must reflect actual retailer prices (stale prices erode trust)</li>
            <li><strong>Availability</strong>: 99.9%</li>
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
          <p>Run this math before you size the crawl fleet. Products tracked, crawl frequency, and retailer count tell you proxy bandwidth; ClickHouse history drives storage for price charts.</p>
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
            <p className="text-sm text-muted">In the interview: product entity resolution across retailers is the central challenge because the same SKU carries different titles across sites, requiring robust matching before price comparisons.</p>
          </div>

          <p>
            The system separates the ingestion path (crawling, validation, and entity resolution) from the low-latency serving path (search, comparison, and price alerts). Price updates stream through Kafka so that consumer writes never block public API queries. PostgreSQL stores canonical product metadata and current retailer offers, while ClickHouse tracks historical price points for trend charts and manipulation detection. For related commerce patterns, see the <Link prefetch={false} href="/system-design/problems/70-review-rating-system" className="content-internal-link">Review and Rating System</Link> and the <Link prefetch={false} href="/system-design/problems/72-coupon-discount-engine" className="content-internal-link">Coupon and Discount Engine</Link>.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Product Matching",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Product Entity Resolution</h3>
            <p>
              Product matching represents the core algorithmic challenge in multi-retailer aggregation because identical SKUs feature divergent titles, formats, and identifiers across platforms. Matching pipelines pair UPC barcodes with fuzzy title matching and human verification queues.
            </p>
          </section>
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
        <div className="stack-md">
          <section>
            <h3>Multi-Source Ingestion Architecture</h3>
            <p>
              Ingestion prioritizes high-confidence affiliate APIs first, structured bulk feeds second, and headless browser scraping as a targeted gap filler with rate limiting and proxy rotation.
            </p>
            <CodeBlock language="text" code={`Three data sources:

1. Affiliate APIs (highest data quality):
   Amazon Product Advertising API, eBay Finding API, and retailer partner APIs
   Structured data: price, availability, shipping, and product imagery
   Rate limited: approximately 1 request per second per API key
   Coverage: major national retailers

2. Data Feeds (bulk ingestion):
   Retailers provide daily CSV or XML dumps containing all active catalog prices
   Process: download feed -> parse rows -> match canonical products -> update prices
   Coverage: merchants enrolled in affiliate networks

3. Web Scraping (filling catalog gaps):
   Crawl merchant product pages when no programmatic API or feed exists
   Challenges: anti-bot fingerprinting, dynamic JavaScript rendering, and rate limits
   Compliance: strictly honor robots.txt and published terms of service
   Execution: headless Chromium (Playwright) backed by rotating residential proxy pools
    
Pipeline execution:
  Source -> Kafka (raw price events) -> Flink (deduplication, validation, matching)
    -> PostgreSQL (current prices) + ClickHouse (historical time-series)
  
Validation rules:
  - Price is positive and realistic (flagging obvious anomalies such as a $0.01 laptop)
  - Currency codes match country specifications
  - Product target URL returns HTTP 200 and remains active
  - Price changes exceeding 50% relative to prior observations trigger review queues`} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Price Alert System",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Asynchronous Price Alert Pipeline</h3>
            <p>
              Price alerts invert the standard read path by evaluating price drops against stored user thresholds and batching notifications to avoid sudden alert storms.
            </p>
            <CodeBlock language="text" code={`User sets alert: "Notify me when AirPods Pro drops below $180"

Implementation:
  1. Alerts stored in PostgreSQL:
     alerts: { alert_id, user_id, product_id, target_price, active }
     Index on (product_id, active, target_price)

  2. Price update arrives for product X at $175:
     SELECT user_id FROM alerts 
     WHERE product_id = 'X' AND active = true AND target_price >= 175

  3. For each matching user: dispatch push or email notification
     Mark alert as triggered: UPDATE alerts SET active = false

  Optimization for batch processing:
    Flink consumer accumulates price updates over 1-minute tumbling windows
    Batch query: SELECT * FROM alerts WHERE product_id IN (updated_products)
                 AND target_price >= current_price AND active = true
    Dispatch notifications in batched worker pools, minimizing database round trips`} />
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
            <h3>Price Comparison and Alert APIs</h3>
            <p>
              The platform exposes RESTful endpoints to query current offers across retailers, search products by price range, and register user price-drop notifications.
            </p>
            <CodeBlock language="http" code={getPricesApi} />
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
            <h3>PostgreSQL Schema: Products and Current Prices</h3>
            <p>
              PostgreSQL stores canonical product definitions, current active retailer prices, and indexed user price alerts.
            </p>
            <CodeBlock language="sql" code={pgPriceCompare} />
          </section>
          <section>
            <h3>ClickHouse Schema: Price History</h3>
            <p>
              ClickHouse maintains columnar time-series price snapshots partitioned by month to generate interactive price trend charts and identify promotional manipulation.
            </p>
            <CodeBlock language="sql" code={chPriceHistory} />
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
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Crawl, normalize, match, and serve pipeline (8 min)</li>
                  <li>Tiered refresh rates for hot vs long-tail SKUs (9 min)</li>
                  <li>Total cost calculation including price, shipping, and tax (8 min)</li>
                </ul>
              </li>
              <li>Frame as a crawl-and-serve system: 100M+ products with tiered refresh rates, updating hot products hourly and long-tail items every 24 to 48 hours.</li>
              <li>Explain product matching across retailers via UPC and GTIN normalization, combined with fuzzy title matching for products without barcodes.</li>
              <li>Cover total-cost comparison including price, shipping, and estimated tax, emphasizing that sorting by sticker price alone misleads shoppers.</li>
              <li>Walk through scraper fleet architecture: headless Chromium workers, residential proxies, and strict 1 request per second per domain rate limits.</li>
              <li>Mention ClickHouse for price history: rolling 90-day medians detect fake markdown sales and price manipulation.</li>
              <li>Discuss the price alert service: users set targets, background workers evaluate incoming price updates, and push notifications fire when drops occur.</li>
              <li>Highlight the common pitfall of crawling every product at the same frequency, which exhausts proxy budgets on inactive listings while hot SKUs go stale.</li>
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
            <h3>Total Cost Comparison vs Sticker Price</h3>
            <p>
              Price engines balance crawl freshness against retailer load limits, trading real-time accuracy for polite crawl intervals while ensuring shoppers evaluate true landed costs.
            </p>
            <CodeBlock language="text" code={`Price alone is misleading:
  Amazon: $189.99 with free shipping and no regional tax = $189.99
  Specialty Retailer: $179.99 + $9.99 shipping + $14.40 tax = $204.38

Landed cost computation:
  total_cost = price + shipping + estimated_tax

Sorting by total_cost rather than sticker price reflects actual checkout expense.
Tax estimation uses user postal code, product tax category, and state jurisdiction rules.`} />
          </section>
          <section>
            <h3>Web Scraper Architecture and Tiered Crawling</h3>
            <p>
              Partitioning products into distinct refresh tiers ensures high crawl frequency on in-demand items without exceeding proxy bandwidth budgets.
            </p>
            <CodeBlock language="text" code={`Tiered crawl distribution across 100M catalog products:

Tier 1 (Hot products, top 1%): crawl every 1 hour
  Products with > 1000 daily views or active user price alerts
  ~1M products x 24 crawls/day = 24M crawls/day

Tier 2 (Popular, top 10%): crawl every 6 hours
  ~10M products x 4 crawls/day = 40M crawls/day

Tier 3 (Long tail, 89%): crawl every 24 to 48 hours
  ~89M products x 0.5 crawls/day = 44.5M crawls/day

Total volume: ~108M crawls/day ≈ 1,250 crawls/sec

Scraper infrastructure:
  200 containerized scraper workers (Kubernetes pods)
  Worker stack: headless Chromium (Playwright) + rotating residential proxies
  Rate limits: maximum 1 request per second per worker per retailer domain`} />
          </section>
          <section>
            <h3>Price Manipulation Detection</h3>
            <p>
              Tracking historical price distributions prevents retailers from exaggerating discounts through temporary pre-sale markups.
            </p>
            <CodeBlock language="text" code={`Retailers may inflate prices immediately before promotional events to advertise deceptive discounts:
  Baseline price: $100. Retailer marks up to $150, then claims "50% off" at $75.
  Actual savings: true discount from baseline is 25%, not 50%.

Algorithmic detection:
  1. Track rolling 90-day median price per product per retailer in ClickHouse
  2. If current "original price" exceeds 120% of 90-day median, flag as promotional inflation
  3. Display transparent badges: "Lowest price in 90 days: $75" and "90-day average: $100"
  4. Emulates historical transparency standards established by CamelCamelCamel`} />
          </section>
        </div>
      ),
    },
  ],
};
