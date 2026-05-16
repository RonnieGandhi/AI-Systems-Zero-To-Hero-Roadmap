export const architectureAscii = `
┌─────────────────────────────────────────────────────────────────────────┐
│                        DATA COLLECTION LAYER                            │
│                                                                         │
│  ┌───────────┐    ┌────────────┐    ┌───────────┐    ┌───────────┐      │
│  │ Retailer  │    │ Retailer   │    │ Retailer  │    │ RSS/Atom  │      │
│  │ API       │    │ Scraper    │    │ Affiliate │    │ Price     │      │
│  │ Connector │    │ (Playwright│    │ Feed      │    │ Feeds     │      │
│  │ Service   │    │  + Proxy   │    │ Processor │    │ Parser    │      │
│  └─────┬─────┘    │  rotation) │    └─────┬─────┘    └─────┬─────┘      │
│        │          └─────┬──────┘          │                │            │
|        |                |                 |                |            |
│        └────────────────|─────────────────┴────────────────┘            |
│                         │                                               │
│                  ┌──────▼──────┐                                        │
│                  │    Kafka    │  (raw-price-events topic)              │
│                  └──────┬──────┘                                        │
└─────────────────────────│───────────────────────────────────────────────┘
                          │
┌─────────────────────────│───────────────────────────────────────────────┐
│                  PROCESSING LAYER                                       │
│                         │                                               │
│                  ┌──────▼──────┐                                        │
│                  │ Flink       │                                        │
│                  │ Pipeline    │                                        │
│                  │             │                                        │
│                  │ 1. Dedup    │ (same retailer, same product, < 5 min) │
│                  │ 2. Validate │ (price > 0, currency correct,          │
│                  │             │  < 50% change from last known)         │
│                  │ 3. Enrich   │ (add product_id via matching engine)   │
│                  │ 4. Publish  │                                        │
│                  └──────┬──────┘                                        │
│                         │                                               │
│          ┌──────────────┼──────────────┐                                │
│          │              │              │                                │
│   ┌──────▼──────┐ ┌─────▼────┐ ┌───────▼─────┐                          │
│   │ Product     │ │ Price    │ │ Anomaly     │                          │
│   │ Matching    │ │ Alert    │ │ Detector    │                          │
│   │ Engine      │ │ Checker  │ │ (spike/drop │                          │
│   │ (UPC, NLP,  │ │ (Flink   │ │  > 50% from │                          │
│   │  Siamese    │ │  joined  │ │  rolling    │                          │
│   │  Network)   │ │  with    │ │  median)    │                          │
│   │             │ │  alert   │ │             │                          │
│   │             │ │  rules)  │ │             │                          │
│   └──────┬──────┘ └─────┬────┘ └───────┬─────┘                          │
│          │              │              │                                │
└──────────│──────────────│──────────────│────────────────────────────────┘
           │              │              │
┌──────────│──────────────│──────────────│───────────────────────────────┐
│          │         DATA LAYER          |                               │
│          │              │              │                               │
│   ┌──────▼──────┐ ┌─────▼────┐ ┌───────▼─────┐                         │
│   │ PostgreSQL  │ │ Notif    │ │ ClickHouse  │                         │
│   │ (Products,  │ │ Service  │ │ (Price      │                         │
│   │  Current    │ │ (Email,  │ │  History,   │                         │
│   │  Prices,    │ │  Push)   │ │  Anomaly    │                         │
│   │  Alerts)    │ └──────────┘ │  Log)       │                         │
│   └──────┬──────┘              └──────┬──────┘                         │
│          │                            │                                │
│   ┌──────▼──────┐              ┌──────▼──────┐                         │
│   │   Redis     │              │ S3          │                         │
│   │ (price      │              │ (scraped    │                         │
│   │  cache per  │              │  page HTML  │                         │
│   │  product,   │              │  snapshots  │                         │
│   │  search     │              │  for audit) │                         │
│   │  cache)     │              └─────────────┘                         │
│   └──────┬──────┘                                                      │
│          │                                                             │
│   ┌──────▼──────┐                                                      │
│   │Elasticsearch│                                                      │
│   │ (product    │                                                      │
│   │  search ┼   │                                                      │
│   │  faceted    │                                                      │
│   │  filtering) │                                                      │
│   └─────────────┘                                                      │
└────────────────────────────────────────────────────────────────────────┘

SERVING LAYER:
  Client ──> CDN (product pages) ──> API Gateway ──> Comparison Service
                                                        │
                                        ┌───────────────┼───────────────┐
                                        │               │               │
                                     Redis           PostgreSQL    Elasticsearch
                                   (price cache)    (current       (search ┼ 
                                                     prices)        filters)
`;
