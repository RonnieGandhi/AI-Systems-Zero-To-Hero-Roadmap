export const architectureAscii = `
INGESTION PATH (async, ~5.8K events/s average, ~12K/s peak)

  ┌─────────────┐  ┌─────────────┐  ┌──────────────┐
  │ Affiliate   │  │ Feed        │  │ Scraper fleet│
  │ API         │  │ processor   │  │ ~400 pods,   │
  │ connectors  │  │ (CSV / XML) │  │ Playwright + │
  │ (80% total) │  │ (80% total) │  │ proxies (20%)│
  └──────┬──────┘  └──────┬──────┘  └──────┬───────┘
         └────────────────┼────────────────┘
                          │
                 ┌────────▼─────────┐
                 │ Kafka            │  key: product_id, 64 partitions
                 │ raw-price-events │
                 └────────┬─────────┘
                          │
                 ┌────────▼─────────────────────────────────┐
                 │ Flink                                    │
                 │ 1. Dedup (same offer, under 5 min)       │      ┌───────────────┐
                 │ 2. Validate (price > 0, currency)        │◀────▶│ Matching      │
                 │ 3. Resolve offer to product_id           │      │ service (GTIN,│
                 │ 4. Drop unchanged prices (~90%)          │      │ fuzzy title,  │
                 └────────┬─────────────────────────────────┘      │ review queue) │
                          │ ~50M changes/day                       └───────────────┘
                 ┌────────▼─────────┐
                 │ Kafka            │
                 │ price-changes    │
                 └────────┬─────────┘
          ┌───────────────┼───────────────┬────────────────┐
          │               │               │                │
  ┌───────▼───────┐ ┌─────▼──────┐ ┌──────▼───────┐ ┌──────▼───────┐
  │ Current price │ │ Alert      │ │ Anomaly      │ │ History      │
  │ writer        │ │ checker    │ │ detector     │ │ writer       │
  │ (upsert if    │ │ (60 s      │ │ (> 50% move  │ │              │
  │  scraped_at   │ │  windows)  │ │  vs median)  │ │              │
  │  is newer)    │ │            │ │              │ │              │
  └───────┬───────┘ └─────┬──────┘ └──────┬───────┘ └──────┬───────┘
          │               │               │                │
  ┌───────▼───────┐ ┌─────▼──────┐ ┌──────▼───────┐ ┌──────▼───────┐
  │ PostgreSQL    │ │ Notifier   │ │ Review queue │ │ ClickHouse   │
  │ products,     │ │ (push,     │ │ (human)      │ │ price_history│
  │ offers,       │ │  email)    │ │              │ │ (~0.7 TB/yr) │
  │ current_prices│ └────────────┘ └──────────────┘ └──────────────┘
  │ price_alerts  │
  └───────┬───────┘      S3: raw page HTML for audit (written by scrapers)
          │
SERVING PATH (sync, 10K search QPS at peak, p99 under 200 ms)

  Client ──> CDN (product pages) ──> API Gateway ──> Comparison Service
                                                          │
                              ┌───────────────────────────┼────────────────┐
                              │                           │                │
                      ┌───────▼───────┐           ┌───────▼───────┐ ┌──────▼───────┐
                      │ Redis         │  miss     │ PostgreSQL    │ │Elasticsearch │
                      │ price cache   │──────────▶│ read replicas │ │ search and   │
                      │ per product   │           │ current_prices│ │ facet filters│
                      └───────────────┘           └───────────────┘ └──────────────┘
`;
