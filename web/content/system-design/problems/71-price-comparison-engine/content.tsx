import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FormulaList, FlowList } from "@/content/components";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Products and retailers", calculation: "Given", value: "100M canonical products, 50+ retailers" },
  { metric: "Retailer offers tracked", calculation: "100M products x ~5 retailers per product (assumed average)", value: "~500M offers" },
  { metric: "Product refreshes / day", calculation: "Tier 1: 1M x 24 = 24M. Tier 2: 10M x 4 = 40M. Tier 3: 89M x 0.5 = 44.5M. Sum = 108.5M, and 108.5M ÷ 86,400 = ~1,256/s", value: "~108M, ~1,250/s" },
  { metric: "Price observations / day", calculation: "108.5M refreshes x ~5 offers = ~540M, rounded to the 500M design figure. 500M ÷ 86,400 = ~5.8K/s on average, and an assumed 2x peak gives ~12K/s", value: "500M, ~5.8K/s avg, ~12K/s peak" },
  { metric: "Scraped page loads / day", calculation: "Assume 20% of observations need a scraper, the rest come from affiliate APIs and feeds. 20% x 540M = ~108M, ÷ 86,400 = ~1,250/s", value: "~108M, ~1,250/s" },
  { metric: "Scraper fleet", calculation: "1,250 loads/s x ~3 s per page = ~3,750 concurrent pages, ÷ ~10 pages per pod", value: "~400 pods" },
  { metric: "Price changes / day", calculation: "Assume ~10% of observations differ from the stored price. Flink drops the unchanged 90%, so only 50M changes reach PostgreSQL, ClickHouse and the alert checker (~580/s average)", value: "50M" },
  { metric: "Price alert checks / day", calculation: "One check per price change, so 50M. Matched against an assumed 20M active alerts", value: "50M" },
  { metric: "Search queries / sec", calculation: "Design target at peak. 10K x 86,400 would be 864M searches per day if sustained, so it is a peak figure", value: "10K" },
  { metric: "Price history storage", calculation: "50M changes x 365 = ~18B rows per year x ~40 bytes = ~0.7 TB raw. Planned at 2 TB per year with a replica and merge headroom", value: "~2 TB/year" },
];

const getPricesApi = `GET /api/v1/products/{product_id}/prices?zip=94105
--> { "product": { "name": "AirPods Pro 2", "image": "..." },
      "prices": [
        { "retailer": "BestBuy", "price": 189.99, "shipping": 0.00, "estimated_tax": 15.20,
          "total_cost": 205.19, "in_stock": true, "url": "https://...", "updated_at": "..." },
        { "retailer": "Amazon", "price": 199.99, ... }
      ],
      "price_history": { "90d_low": 179.99, "90d_median": 214.00, "current_vs_median": "-11%" } }

GET /api/v1/search?q=airpods+pro&sort=price_asc&min_price=100&max_price=300

POST /api/v1/alerts
{ "product_id": "prod-123", "target_price": 180.00 }`;

const pgPriceCompare = `CREATE TABLE products (
    product_id UUID PRIMARY KEY, name TEXT, brand VARCHAR(100),
    category VARCHAR(100), gtin VARCHAR(14), image_url TEXT,
    attributes JSONB, created_at TIMESTAMPTZ
);
CREATE TABLE offers (
    product_id UUID, retailer_id VARCHAR(50), retailer_sku TEXT,
    match_confidence REAL, PRIMARY KEY (product_id, retailer_id, retailer_sku)
);
CREATE TABLE current_prices (
    product_id UUID, retailer_id VARCHAR(50),
    price DECIMAL(10,2), currency CHAR(3), shipping_cost DECIMAL(10,2),
    in_stock BOOLEAN, url TEXT, updated_at TIMESTAMPTZ,
    PRIMARY KEY (product_id, retailer_id)
);
CREATE TABLE price_alerts (
    alert_id UUID PRIMARY KEY, user_id UUID, product_id UUID,
    target_price DECIMAL(10,2), active BOOLEAN DEFAULT TRUE
);
CREATE INDEX idx_alert_match ON price_alerts (product_id, target_price) WHERE active;`;

const chPriceHistory = `CREATE TABLE price_history (
    product_id UUID, retailer_id LowCardinality(String), price Decimal(10,2),
    in_stock UInt8, recorded_at DateTime
) ENGINE = MergeTree() PARTITION BY toYYYYMM(recorded_at)
  ORDER BY (product_id, retailer_id, recorded_at);`;

const ftRows = [
  { concern: "Stale prices", solution: "Each tier has a freshness budget (1 hour, 6 hours, 48 hours). The API shows the last updated time and flags a price once it is older than twice its budget" },
  { concern: "Retailer API down", solution: "Serve the last known price with a staleness indicator and retry with exponential backoff" },
  { concern: "Wrong product match", solution: "Matches below 0.85 confidence go to a human review queue, and users can report a wrong match" },
  { concern: "Price scraping blocked", solution: "Rotate proxies, honor per-IP rate limits, and fall back to the affiliate API" },
  { concern: "Alert notification lost or duplicated", solution: "Kafka delivery is at least once, so the notifier dedupes on (alert_id, trigger_time) and the alert flips to inactive in the same transaction that records the trigger" },
  { concern: "Out of order or duplicate price events", solution: "The current price upsert only applies when the event's scraped_at is newer than the stored updated_at" },
];

export const content: ProblemContent = {
  slug: "71-price-comparison-engine",
  quickCard: {
    kind: "hld",
    archetype: "A crawl-and-serve pipeline where tiered refresh and cross-retailer product matching decide quality, and ingestion never blocks the read API.",
    decisions: [
      { choice: "Affiliate APIs first, bulk feeds second, scraping last", why: "APIs and feeds give the best data, so scrapers only fill the roughly 20% of observations nobody else supplies." },
      { choice: "Tiered crawl by popularity", why: "Top 1% hourly, the next 10% every 6 hours, the tail every 24 to 48 hours, so proxies are not wasted on dead listings." },
      { choice: "Entity resolution by GTIN, then fuzzy title", why: "A GTIN is an exact match. Fuzzy title and brand covers the rest, and matches below 0.85 go to human review." },
      { choice: "Sort by landed cost, not sticker price", why: "`total_cost = price + shipping + estimated_tax` can flip the winner, for example $179.99 becoming $204.38." },
      { choice: "Kafka, then Flink, then PostgreSQL and ClickHouse", why: "Flink drops the unchanged 90%, PostgreSQL holds current offers, and ClickHouse keeps history and 90-day medians." },
      { choice: "Alert matching in 60-second Flink windows", why: "One join per window against the `(product_id, target_price)` index beats a query for every price change." },
    ],
    numbers: [
      { label: "products tracked", value: "100M" },
      { label: "price data points ingested per day", value: "500M" },
      { label: "search queries per second", value: "10K" },
      { label: "search p99 latency", value: "< 200ms" },
    ],
    failures: [
      { what: "Retailer blocks the scraper IP range", fix: "Rotate the residential proxy pool, fall back to the affiliate API, and serve last-known prices with a staleness badge." },
      { what: "Wrong product match spikes user reports", fix: "Raise the fuzzy-match threshold, send low-confidence matches to review, and disable auto-match in that category." },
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
    slug: "71-price-comparison-engine",
    targetLevel: "senior",
    sheetGuidance: {
      arch25:
        "Name the two paths. A crawl-and-serve ingestion pipeline refreshes prices on tiers (hourly, 6 hours, 24 to 48 hours), and a separate read path serves comparisons from Redis and PostgreSQL. Sort by landed cost, meaning price plus shipping plus estimated tax.",
      arch50:
        "Add the numbers. About 500M observations per day (~5.8K/s) flow through Kafka and Flink, which drops the unchanged 90%, so only about 50M changes reach PostgreSQL, ClickHouse and the alert checker. Affiliate APIs and feeds supply about 80% of observations and scrapers about 20% (~1,250 page loads per second).",
      arch75:
        "Go to staff depth with GTIN-first entity resolution that prefers precision over recall, out-of-order event handling by scraped_at, confirmation fetches for 50% price jumps, fake-sale detection against a 90-day median, and what breaks first at 10x (the scraper fleet, not the databases).",
    },
    preamble: {
      prompt:
        "Design a price comparison engine that aggregates prices from 50+ retailers for 100M products, shows price history, and notifies users when a price falls below their target.",
      clarifyingQuestions: [
        {
          question: "Do retailers give us feeds and APIs, or must we scrape most of the data?",
          why: "Feeds and affiliate APIs are structured and polite, while scraping needs proxies, headless browsers and legal care. We assume about 80% of observations come from APIs and feeds and 20% from scrapers, which sizes the fleet at roughly 400 pods.",
        },
        {
          question: "How fresh must a price be, and does that differ by product?",
          why: "Uniform freshness is unaffordable. Tiering lets 1M hot products refresh hourly, the next 10M every 6 hours and the remaining 89M every 24 to 48 hours, which comes to about 108M refreshes per day.",
        },
        {
          question: "Do shoppers compare sticker price or total landed cost?",
          why: "Shipping and tax change the ranking. A $179.99 offer with $9.99 shipping and $14.40 tax costs $204.38 and loses to a $189.99 offer with free shipping, so we store each component and rank by total_cost for the shopper's ZIP code.",
        },
        {
          question: "Is a price alert any drop, or a drop below a user-set target, and how fast must it fire?",
          why: "A target price keeps matching a range query. With about 50M price changes per day and a 15 minute delivery goal, a 60 second batch window is affordable, while a query per change is not.",
        },
      ],
      inScope: [
        "Multi-source price ingestion from affiliate APIs, bulk feeds and scrapers",
        "Product entity resolution across retailers with a human review queue",
        "Landed cost normalization for currency, shipping and estimated tax",
        "Search and comparison API serving 10K queries per second at peak",
        "Price history charts and fake-sale detection from a 90-day median",
        "Price-drop alerts matched in batches",
      ],
      outOfScope: [
        "Checkout and payment processing, because the user buys on the retailer site",
        "Reviews and ratings, which belong to the Review and Rating System",
        "Affiliate contracts, billing and commission accounting",
        "Personalized ranking and recommendations",
      ],
      assumptions: [
        "100M canonical products, 50+ retailers and about 5 offers per product, so about 500M offers",
        "About 500M price observations per day (~5.8K/s average, ~12K/s at an assumed 2x peak), of which about 10% change the price",
        "About 20% of observations need a scraper (~108M page loads per day, ~1,250/s) and about 20M price alerts are active",
        "Search peaks at 10K queries per second with p99 under 200 ms, and availability is 99.9% with last-known prices served during an ingestion outage",
      ],
    },
    probes: [
      {
        question: "Why not just scrape every retailer, and how do you decide where each price comes from?",
        answer:
          "Scraping is the most expensive and fragile source, so it ranks last. Affiliate APIs come first because they return structured price, stock and shipping, though they are throttled per key (often only a few requests per second, and the limit differs by provider). Daily CSV or XML feeds come second and cover a whole catalog in one download. Scrapers fill the remaining gap, about 20% of observations or roughly 108M page loads per day (~1,250/s). At about 3 seconds per Playwright page that is about 3,750 concurrent pages, or about 400 pods at 10 pages each. Every connector writes the same event to Kafka, so the rest of the pipeline does not care about the source. The failure mode is a block, so each retailer keeps a success-rate alert and an API fallback.",
        level: "senior",
      },
      {
        question: "How do you decide how often to refresh each product?",
        answer:
          "Tier by demand. Tier 1 is about 1M products with more than 1,000 daily views or an active alert, refreshed hourly (24M refreshes per day). Tier 2 is the next 10M, refreshed every 6 hours (40M). Tier 3 is the remaining 89M, refreshed every 24 to 48 hours (44.5M), for 108.5M refreshes or about 1,256 per second. A scheduler promotes a product to a hotter tier when views or alerts rise and demotes it after a stretch with no price change. The trade-off is that a tail product can be 2 days stale, so the API shows the last updated time and flags prices older than twice their tier budget. Without tiering you would spend the proxy budget on dead listings while hot products go stale.",
        level: "senior",
      },
      {
        question: "How do you match the same product across retailers whose titles and IDs differ?",
        answer:
          "Match on GTIN or UPC first because it is an exact key across retailers. For listings without a barcode, which we assume is about 5% of SKUs, search candidates in Elasticsearch on brand, model number and title, then score them with an embedding model. A score of 0.85 or higher auto-matches, and anything lower goes to a human review queue. We prefer precision over recall because a wrong match, such as a phone case shown as the phone, destroys trust faster than a missing offer. Matching runs once per new listing and stores the result in an offers table, so the scrapers revisit known URLs and the 5.8K events per second never wait on the matcher. A user report of a wrong match reopens the pair, and a rising report rate in one category raises its threshold.",
        level: "senior",
      },
      {
        question: "How do you rank offers when shipping, tax and currency differ?",
        answer:
          "Store price, currency and shipping separately and compute total_cost = price + shipping + estimated_tax at read time for the shopper's ZIP code. Foreign prices convert with a daily reference rate table (the ECB publishes rates once per working day) cached in memory and Redis. Tax comes from a rules table keyed by jurisdiction and product tax category, so the comparison service does only arithmetic and the 200 ms budget holds at 10K queries per second. Sorting by total_cost can flip the winner, as in $179.99 plus $9.99 shipping plus $14.40 tax at $204.38 against $189.99 with free shipping. The trade-off is that tax is an estimate, so the UI labels it as one and links to the retailer for the final figure.",
        level: "senior",
      },
      {
        question: "What breaks first when traffic grows 10x?",
        answer:
          "The scraper fleet and its proxy budget break first, not the databases. Observations would reach 5B per day (~58K/s), which Kafka handles with more partitions, and Flink drops 90% of them so PostgreSQL still sees only about 5.8K upserts per second. Scraping at the same 20% share would need ~12,500 page loads per second, roughly 4,000 pods plus a proxy bill that scales linearly. So you hold the scrape volume flat by tightening tier rules, demoting products that never change, and pushing more retailers onto feeds. The second pressure point is the alert checker at 500M changes per day, which needs more batch workers. The first user-visible symptom is stale tail prices, which the staleness flags make honest.",
        level: "senior",
      },
      {
        question: "How do price alerts work at 50M checks per day without querying the database per update?",
        answer:
          "Alerts live in PostgreSQL with a partial index on (product_id, target_price) where active. The alert checker consumes price-changes, collects changed (product_id, new_price) pairs for 60 seconds, and runs one join against a VALUES list of those pairs: alerts where target_price >= new_price and active. At about 35K changes per minute that is a few dozen queries of 1,000 products each. The query needs a per-product price, so it joins on a pair list, not a single IN list with one price. The notifier dedupes on (alert_id, trigger_time), and the trigger flips the alert to inactive in the same transaction, so a replayed Kafka batch cannot notify twice. The batch window adds about 1 minute, well inside the 15 minute target.",
        level: "staff",
      },
      {
        question: "Two scrapers return different prices for the same offer, one of them late. Which one wins?",
        answer:
          "The one with the newer scraped_at wins, not the one that arrives last. Kafka is partitioned by product_id so one product's events stay in order per partition, but retries and multiple sources still reorder them. The current-price writer upserts with a condition that the stored updated_at is older than the event's scraped_at, and a late event that fails the condition is dropped. History still records it in ClickHouse, ordered by recorded_at, so the chart is correct. Flink also drops an identical price for the same offer within 5 minutes to cut duplicates. The failure mode is clock skew between scrapers, so scraped_at is set by the connector service on receipt of the response, not inside the page.",
        level: "staff",
      },
      {
        question: "A product price drops 80% overnight. Is it a real deal or a scraping bug?",
        answer:
          "Treat any move above 50% against the last known price as suspect. Flink does not publish it. It enqueues a confirmation fetch from a different proxy about 10 minutes later and publishes only if both observations agree. If they agree, the change goes out but the anomaly detector still lists it for review when the new price is also below 50% of the rolling median. This catches bugs such as a $0.01 laptop from a broken page parse or a price read from the wrong element. The trade-off is that a real flash sale shows up about 10 minutes late, which is acceptable for tail products and is skipped for tier 1 products, where a second hourly crawl confirms it. Parser changes at a retailer show up as a spike in rejected changes for one domain.",
        level: "staff",
      },
      {
        question: "How do you detect a fake sale where a retailer inflates the original price first?",
        answer:
          "ClickHouse keeps the price history per product and retailer, and a job computes the rolling 90-day median. If the advertised original price is above 120% of that median, the offer is flagged as promotional inflation. Example: the baseline is $100, the retailer lifts it to $150 and advertises $75 as 50% off, but the true discount against the median is 25%. The UI shows lowest in 90 days and the 90-day median next to the current offer, so the shopper sees the real picture. The risk is a false flag on a product with a genuine price rise, so the badge states the comparison and does not accuse. History is stored on change only, so a median query scans about 10 rows per offer on average (50M changes per day over 500M offers is 0.1 per day, or about 9 in 90 days) and not thousands, though hot products have more.",
        level: "staff",
      },
      {
        question: "How do you serve 10K searches per second under 200 ms when prices change constantly?",
        answer:
          "Search and price reads are separate. Elasticsearch holds product text, brand, category and facets, roughly 100M documents, and returns product IDs in about 50 ms. The comparison service then reads current offers per product from the Redis price cache and falls back to PostgreSQL read replicas on a miss. The current-price writer refreshes the Redis key on every change, so a hit is always the latest price, with a short TTL as a safety net. Popular product pages also sit behind the CDN with a one minute TTL. Only changed prices touch these stores (~580 per second on average), so the read path is not slowed by 5.8K ingest events per second. The failure mode is a cache stampede on a viral product, handled by request coalescing on the key.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Single-retailer MVP",
        description:
          "Poll one major retailer through its affiliate API. PostgreSQL holds products and current prices, a cron job checks alerts, and a basic Elasticsearch index serves search. This proves the matching and notification flow.",
        components: ["Affiliate API poller", "PostgreSQL products and prices", "Alert cron and email worker", "Basic Elasticsearch search"],
        trigger: "Product requires multi-retailer comparison",
      },
      {
        phase: "Phase 2: Multi-retailer ingestion",
        description:
          "Kafka and Flink carry about 500M observations per day, and Flink drops the unchanged 90%. Add the matching service, tiered crawl scheduler, scraper fleet with proxy rotation, ClickHouse for price history and the 60 second batch alert matcher.",
        components: ["Scraper fleet and proxy rotation", "Kafka and Flink pipeline", "Matching service and review queue", "ClickHouse price history", "Batch alert matcher"],
        trigger: "Search p99 exceeds 200 ms at 10K QPS, or the cron alert job misses its 15 minute target",
      },
      {
        phase: "Phase 3: Scale and trust",
        description:
          "Add CDN-cached comparison pages, fake-sale detection from the 90-day median, read replicas, and regional crawl pools near each retailer. Shard PostgreSQL by product_id once current_prices outgrows one primary.",
        components: ["Read replicas and Redis cache", "90-day median manipulation detection", "Regional scraper pools", "PostgreSQL sharded by product_id"],
        trigger: "Proxy costs become unsustainable, retailer blocking increases, or current_prices exceeds what one primary serves",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Search p99 latency",
          target: "< 200ms",
          rationale: "At 10K queries per second, shoppers compare prices while browsing. Elasticsearch takes about 50 ms and the Redis price lookup a few milliseconds.",
        },
        {
          metric: "Price freshness (hot tier)",
          target: "< 1 hour",
          rationale: "About 1M hot products are refreshed hourly, and the staleness flag appears at 2 hours.",
        },
        {
          metric: "Alert delivery latency",
          target: "< 15 minutes after the price drop",
          rationale: "The 60 second batch window adds about 1 minute, leaving the rest for Flink lag, the join query and the push or email provider.",
        },
        {
          metric: "Wrong-match reports",
          target: "Below 3x the baseline report rate",
          rationale: "A rising report rate in one category is the earliest sign that a matching threshold is too loose.",
        },
        {
          metric: "Availability",
          target: "99.9%",
          rationale: "The read path serves last-known prices with a staleness badge even if ingestion is down.",
        },
      ],
      incidents: [
        {
          scenario: "Retailer blocks the scraper IP range",
          detection: "HTTP 403 rate above 10% for one domain, and a drop in crawl success rate",
          mitigation: "Rotate the residential proxy pool, fall back to the affiliate API if one exists, serve stale prices with a timestamp, and reduce crawl frequency for that retailer.",
        },
        {
          scenario: "Wrong product match spikes user reports",
          detection: "Report-wrong-match rate above 3x baseline",
          mitigation: "Raise the fuzzy-match confidence threshold, route low-confidence matches to human review, and disable auto-match for the affected category.",
        },
        {
          scenario: "Flink consumer lag on price events",
          detection: "Consumer lag above 5 minutes, which also threatens the alert delivery target",
          mitigation: "Scale Flink task managers, increase Kafka partitions, and temporarily skip tier 3 crawls to catch up.",
        },
      ],
      costDrivers: [
        "Residential proxy bandwidth for about 1,250 page loads per second",
        "About 400 headless browser pods",
        "ClickHouse storage, about 0.7 TB raw per year and planned at 2 TB",
        "Elasticsearch index for 100M products",
      ],
      multiRegion:
        "Crawl workers sit near retailer geographies, such as US-East for US retailers and EU-West for European ones. A single region owns the product catalog and the matching service, and comparison reads are replicated to the edge through the CDN and Redis. ClickHouse history replicates across regions for analytics only.",
    },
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
            <li><strong>Coupon integration</strong>: Show applicable coupons and deals alongside prices, using the rules from the <Link prefetch={false} href="/system-design/problems/72-coupon-discount-engine" className="content-internal-link">Coupon and Discount Engine</Link></li>
            <li><strong>Retailer reliability</strong>: Show shipping speed and a retailer score next to each offer</li>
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
            <li><strong>Freshness</strong>: Tiered. The top 1% of products refresh hourly, the next 10% every 6 hours, and the long tail every 24 to 48 hours</li>
            <li><strong>Scale</strong>: 100M products, 50+ retailers, about 500M price observations per day</li>
            <li><strong>Search Latency</strong>: p99 under 200 ms for product search with price comparison at 10K queries per second</li>
            <li><strong>Accuracy</strong>: Prices must reflect actual retailer prices (stale prices erode trust)</li>
            <li><strong>Availability</strong>: 99.9%, serving last-known prices with a staleness badge if ingestion is down</li>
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
          <p>Run this math before you size the crawl fleet. The tier schedule gives refreshes per day, offers per product turn that into price observations, and the scraped share of those observations sizes the pods and proxy bandwidth. The 10% that change the price drive alerts, history storage and database writes.</p>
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
            <p className="text-sm text-muted">In the interview: product entity resolution across retailers is the central challenge because the same SKU carries different titles across sites, so matching must be reliable before any price comparison means anything.</p>
          </div>

          <p>
            The system separates the ingestion path (crawling, validation, and entity resolution) from the low-latency serving path (search and comparison). Connectors publish raw observations to Kafka, and a Flink job drops duplicates and unchanged prices, validates the rest and resolves each offer to a canonical product. Only the roughly 10% that changed continue on a second topic to the current price writer, the alert checker, the anomaly detector and the history writer, so ingestion never blocks public API queries. PostgreSQL stores canonical products and current offers, while ClickHouse tracks historical prices for trend charts and manipulation detection. For related commerce patterns, see the <Link prefetch={false} href="/system-design/problems/70-review-rating-system" className="content-internal-link">Review and Rating System</Link> and the <Link prefetch={false} href="/system-design/problems/72-coupon-discount-engine" className="content-internal-link">Coupon and Discount Engine</Link>.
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
              Product matching is the core algorithmic challenge in multi-retailer aggregation because the same product has different titles, formats and identifiers on each site. The pipeline tries an exact GTIN or UPC match first, then falls back to fuzzy matching and a human review queue.
            </p>
            <p>Matching steps for a new listing (known listings skip this because they already have a row in offers):</p>
            <FlowList items={[
              { title: "Match the barcode.", children: "GTIN or UPC present: look up the canonical product. Exact match, confidence 1.0." },
              { title: "Find candidates.", children: "No barcode (assumed about 5% of SKUs): search Elasticsearch candidates on brand, model number and title." },
              { title: "Score candidates.", children: "Score each candidate with an embedding model. Confidence >= 0.85 auto-matches." },
              { title: "Review uncertain matches.", children: "Confidence < 0.85: send to the human review queue and keep the listing unmatched until a reviewer decides." },
              { title: "Save the result.", children: "Save in the offers table (product_id, retailer_id, retailer_sku, match_confidence)." },
            ]} />
            <p>Precision matters more than recall: a wrong match (a phone case shown as the phone) costs more trust than a missing offer. User reports of a wrong match reopen the pair and feed the review queue and the model&apos;s training data.</p>
            <p>
              Because the result is stored, the scrapers revisit known offer URLs and the matcher runs only for newly discovered listings. That keeps the matching service off the hot path of about 5.8K events per second.
            </p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              Two topics separate raw observations from validated changes. Partitioning both by product_id keeps one product&apos;s events in order, which the 5 minute dedup and the 50% change check depend on.
            </p>
            <p><strong>Topic: raw-price-events.</strong> 64 partitions. Partition key: <code>product_id</code> (keeps one product&apos;s observations in order for dedup and the 50% check). Retention: 7 days (replay after a Flink outage). Replication factor: 3, <code>min.insync.replicas: 2</code>. Sizing: ~12K events/s at peak x ~500 B = ~6 MB/s, so 64 partitions is for parallelism and replay speed, not throughput.</p>
            <p>Producer: API connectors, feed processors and scraper workers (idempotent producer). Event: <code>{'{ retailer_id, offer_url, price, currency, scraped_at, raw_html_s3_key }'}</code>.</p>
            <p><strong>Topic: price-changes</strong> (written by Flink after dedup, validation and matching). Partition key: <code>product_id</code>, retention 7 days. Event: <code>{'{ product_id, retailer_id, old_price, new_price, currency, in_stock, scraped_at }'}</code>.</p>
            <FlowList items={[
              { title: "current-price-writer.", children: "Upserts PostgreSQL current_prices and refreshes the Redis price cache." },
              { title: "alert-checker.", children: "Batches product IDs over 60 seconds and joins them to price_alerts." },
              { title: "anomaly-detector.", children: "Sends moves of more than 50% against the rolling median to the review queue." },
              { title: "history-writer.", children: "Inserts the change into ClickHouse price_history." },
            ]} />
            <p>The Flink job on <code>raw-price-events</code> drops duplicates for the same offer within 5 minutes, validates the price, and maps the offer to a <code>product_id</code> (known URLs from the offers table, new listings through the matching service).</p>
            <p>Sync path: <code>GET /prices</code> reads the Redis price cache, then PostgreSQL on a miss, in under 50 ms. Async path: ~500M daily observations never block the read API. DLQ: <code>raw-price-events-dlq</code>. Alert when Flink lag exceeds 5 minutes.</p>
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
              Ingestion prefers affiliate APIs first, structured bulk feeds second, and headless browser scraping last as a targeted gap filler with rate limiting and proxy rotation.
            </p>
            <ContentTable
              headers={["Data source", "Details"]}
              rows={[
                { "Data source": "1. Affiliate APIs (highest data quality)", details: "Marketplace affiliate APIs (for example Amazon's Creators API, which replaced the Product Advertising API in 2026, and eBay's Browse API) and retailer partner APIs. Structured data: price, availability, shipping, and product imagery. Rate limited per key (often only a few requests per second, and limits differ by provider). Coverage: major national retailers" },
                { "Data source": "2. Data Feeds (bulk ingestion)", details: "Retailers provide daily CSV or XML dumps containing all active catalog prices. Process: download feed -> parse rows -> match canonical products -> update prices. Coverage: merchants enrolled in affiliate networks" },
                { "Data source": "3. Web Scraping (filling catalog gaps)", details: "Crawl merchant product pages when no programmatic API or feed exists. Challenges: anti-bot fingerprinting, dynamic JavaScript rendering, and rate limits. Compliance: strictly honor robots.txt and published terms of service. Execution: headless Chromium (Playwright) backed by rotating residential proxy pools. Share: assumed about 20% of observations, roughly 1,250 page loads per second" },
              ]}
            />
            <p>Pipeline execution: <code>Source -&gt; Kafka raw-price-events -&gt; Flink (dedup, validate, match, drop unchanged) -&gt; Kafka price-changes -&gt; PostgreSQL (current prices) + ClickHouse (history) + alert checker</code>.</p>
            <ul>
              <li>Price is positive and realistic (flagging obvious anomalies such as a $0.01 laptop)</li>
              <li>Currency codes match country specifications</li>
              <li>Product target URL returns HTTP 200 and remains active</li>
              <li>Price changes above 50% against the last known price wait for a confirmation fetch before they are published</li>
            </ul>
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
              Price alerts invert the normal read path. Instead of a user asking for a price, each price change is matched against stored user thresholds, and the checks are batched so a burst of changes does not become a burst of queries.
            </p>
            <p>User sets alert: &quot;Notify me when AirPods Pro drops below $180.&quot;</p>
            <FlowList items={[
              { title: "Store alerts in PostgreSQL.", children: <><code>price_alerts: {"{ alert_id, user_id, product_id, target_price, active }"}</code>, with a partial index on <code>(product_id, target_price) WHERE active</code>.</> },
              { title: "Match a change (naive version, one query per change).", children: "A price change arrives for product X at $175." },
              { title: "Notify.", children: <>For each matching user, dispatch push or email notification. Mark the alert as triggered: <code>UPDATE price_alerts SET active = false</code>.</> },
            ]} />
            <CodeBlock language="sql" code={`SELECT user_id FROM price_alerts
WHERE product_id = 'X' AND active AND target_price >= 175;`} />
            <p>The batched version (what we build) collects <code>(product_id, new_price)</code> pairs for 60 seconds (~50M changes/day is ~35K per minute, split into chunks of 1,000 products):</p>
            <CodeBlock language="sql" code={`SELECT a.alert_id, a.user_id FROM price_alerts a
JOIN (VALUES ('X', 175.00), ('Y', 42.50), ...) AS c(product_id, new_price)
  ON a.product_id = c.product_id
WHERE a.active AND a.target_price >= c.new_price;`} />
            <p>A single IN list cannot work, because each product has its own new price. The trigger flips the alert inactive in one transaction, and the notifier dedupes on <code>(alert_id, trigger_time)</code>.</p>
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
              The platform exposes REST endpoints to query current offers across retailers for a ZIP code, search products by price range, and register user price-drop alerts.
            </p>
            <CodeBlock language="http" code={getPricesApi} />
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
              PostgreSQL stores canonical products, the offer mapping from each retailer listing to a product, current prices, and user price alerts. A partial index on active alerts keeps the batch join small.
            </p>
            <CodeBlock language="sql" code={pgPriceCompare} />
          </section>
          <section>
            <h3>ClickHouse Schema: Price History</h3>
            <p>
              ClickHouse keeps one row per price change, partitioned by month, to draw price trend charts and compute 90-day medians. Prices use Decimal because floating point types cannot represent money exactly.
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
              <li>Frame it as a crawl-and-serve system: 100M products with tiered refresh rates, updating hot products hourly and long-tail items every 24 to 48 hours.</li>
              <li>Explain product matching across retailers via UPC and GTIN normalization, combined with fuzzy title matching for products without barcodes.</li>
              <li>Cover total-cost comparison including price, shipping, and estimated tax, emphasizing that sorting by sticker price alone misleads shoppers.</li>
              <li>Walk through the scraper fleet: about 400 headless Chromium pods, residential proxies, and a politeness limit of about 1 request per second per exit IP for each retailer (a design assumption).</li>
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
              Price engines trade real-time accuracy for polite crawl intervals, and they rank offers by what the shopper actually pays.
            </p>
            <p>Price alone is misleading:</p>
            <ContentTable
              headers={["Offer", "Landed cost"]}
              rows={[
                { offer: "Amazon: $189.99 with free shipping and no regional tax", "Landed cost": "$189.99" },
                { offer: "Specialty Retailer: $179.99 + $9.99 shipping + $14.40 tax", "Landed cost": "$204.38" },
              ]}
            />
            <FormulaList items={[
              { label: "Landed cost", formula: String.raw`\mathrm{total\_cost} = \mathrm{price} + \mathrm{shipping} + \mathrm{estimated\_tax}` },
            ]} />
            <p>Sorting by <code>total_cost</code> rather than sticker price reflects actual checkout expense. Tax estimation uses user postal code, product tax category, and state jurisdiction rules.</p>
          </section>
          <section>
            <h3>Web Scraper Architecture and Tiered Crawling</h3>
            <p>
              Splitting products into refresh tiers gives in-demand items a high crawl frequency without exceeding the proxy bandwidth budget.
            </p>
            <ContentTable
              headers={["Tier", "Refresh policy", "Daily refreshes"]}
              rows={[
                { tier: "Tier 1 (hot products, top 1%)", "Refresh policy": "Every 1 hour. Products with > 1000 daily views or active user price alerts", "Daily refreshes": "~1M products x 24 refreshes/day = 24M" },
                { tier: "Tier 2 (popular, the next 10%)", "Refresh policy": "Every 6 hours", "Daily refreshes": "~10M products x 4 refreshes/day = 40M" },
                { tier: "Tier 3 (long tail, the remaining 89%)", "Refresh policy": "Every 24 to 48 hours", "Daily refreshes": "~89M products x 0.5 refreshes/day = 44.5M" },
              ]}
              caption="Tiered crawl distribution across 100M catalog products"
            />
            <FormulaList items={[
              { label: "Total refresh load", formula: String.raw`24\mathrm{M} + 40\mathrm{M} + 44.5\mathrm{M} = 108.5\mathrm{M\ refreshes/day} \approx 1{,}256\mathrm{\ refreshes/sec}` },
              { label: "Observations", formula: String.raw`108.5\mathrm{M} \times {\sim}5\mathrm{\ offers} \approx 540\mathrm{M\ observations/day}`, note: "The ~500M design figure." },
              { label: "Scraped page loads", formula: String.raw`20\% \times 540\mathrm{M} \approx 108\mathrm{M\ page\ loads/day} \approx 1{,}250/\mathrm{sec}` },
              { label: "Concurrent pages", formula: String.raw`1{,}250\mathrm{\ loads/s} \times {\sim}3\mathrm{\ s/page} \approx 3{,}750\mathrm{\ concurrent\ pages}` },
              { label: "Retailer IP pool", formula: String.raw`1{,}250\mathrm{\ loads/s} / 50\mathrm{\ retailers} \approx 25/\mathrm{s\ per\ retailer}`, note: "Each retailer needs a pool of at least ~25 IPs on average." },
            ]} />
            <p>Scraper infrastructure: ~400 containerized scraper pods (Kubernetes), ~10 concurrent pages each. Worker stack: headless Chromium (Playwright) + rotating residential proxies. Politeness: about 1 request per second per exit IP per retailer.</p>
          </section>
          <section>
            <h3>Price Manipulation Detection</h3>
            <p>
              Tracking historical price distributions prevents retailers from exaggerating discounts through temporary pre-sale markups.
            </p>
            <p>Retailers may inflate prices immediately before promotional events to advertise deceptive discounts. With a baseline price of $100, the retailer marks up to $150, then claims &quot;50% off&quot; at $75. Actual savings: the true discount from baseline is 25%, not 50%.</p>
            <FlowList items={[
              { title: "Track history.", children: "Track rolling 90-day median price per product per retailer in ClickHouse." },
              { title: "Detect inflation.", children: "If current \"original price\" exceeds 120% of 90-day median, flag as promotional inflation." },
              { title: "Display transparent badges.", children: "\"Lowest price in 90 days: $75\" and \"90-day median: $100\"." },
              { title: "Show public price history.", children: "This is the same idea as the public price history charts that price trackers show." },
            ]} />
          </section>
        </div>
      ),
    },
  ],
};
