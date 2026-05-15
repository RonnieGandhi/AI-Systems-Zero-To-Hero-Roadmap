export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────┐
│                        Share Event Sources                           │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────────────┐    │
│  │ Social   │  │ Messaging│  │ Email    │  │ Copy-Link        │    │
│  │ Share    │  │ Share    │  │ Share    │  │ (in-app)         │    │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘  └────────┬─────────┘    │
└───────┼──────────────┼──────────────┼─────────────────┼─────────────┘
        │              │              │                  │
        ▼              ▼              ▼                  ▼
┌──────────────────────────────────────────────────────────────────────┐
│                    Kafka (share-events topic)                        │
│  Key: article_id    Value: {user_id, platform, region, timestamp}   │
└───────────────────────────┬──────────────────────────────────────────┘
                            │
              ┌─────────────┼─────────────┐
              │             │             │
     ┌────────▼────────┐ ┌──▼──────────┐ ┌▼──────────────┐
     │  Window Counter │ │  Top-K      │ │ Persistence   │
     │  (Flink)        │ │  Aggregator │ │ Writer        │
     │                 │ │  (Flink)    │ │               │
     │  Maintains:     │ │             │ │ Batch write   │
     │  per (article,  │ │ Uses Space- │ │ to ClickHouse │
     │   region,       │ │ Saving algo │ │ every 10s     │
     │   category):    │ │ to maintain │ │               │
     │                 │ │ top 1000    │ │               │
     │  count_1h       │ │ per window  │ │               │
     │  count_24h      │ │ per region  │ │               │
     │  count_7d       │ │             │ │               │
     │                 │ │ Outputs to  │ │               │
     │  Using sliding  │ │ Redis every │ │               │
     │  windows with   │ │ 60 seconds  │ │               │
     │  panes          │ │             │ │               │
     └────────┬────────┘ └──────┬──────┘ └───────┬───────┘
              │                 │                 │
              └────────┬────────┘                 │
                       │                          │
              ┌────────▼────────┐        ┌───────▼───────┐
              │     Redis       │        │  ClickHouse   │
              │                 │        │               │
              │ Sorted Sets:    │        │ Share events  │
              │ topk:1h:US      │        │ for ad-hoc    │
              │ topk:24h:global │        │ queries and   │
              │ topk:7d:sports  │        │ backfill      │
              │                 │        │               │
              │ Score = count   │        │               │
              │ Member = article│        │               │
              └────────┬────────┘        └───────────────┘
                       │
              ┌────────▼────────┐
              │   Top-K API     │
              │                 │
              │ ZREVRANGE       │
              │  topk:24h:US   │
              │  0 99           │
              │  WITHSCORES     │
              └─────────────────┘
`;
