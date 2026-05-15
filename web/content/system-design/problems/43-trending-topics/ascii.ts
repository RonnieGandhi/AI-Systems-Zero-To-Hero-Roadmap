export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────┐
│                    Event Sources                                     │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────────────┐    │
│  │ Tweets   │  │ Searches │  │ Posts    │  │ News articles    │    │
│  │ (text +  │  │ (queries)│  │ (social) │  │ (RSS/webhooks)   │    │
│  │ hashtags)│  │          │  │          │  │                  │    │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘  └────────┬─────────┘    │
└───────┼──────────────┼──────────────┼─────────────────┼─────────────┘
        ▼              ▼              ▼                  ▼
┌──────────────────────────────────────────────────────────────────────┐
│               Kafka (raw-events, partitioned by region)              │
└───────────────────────────┬──────────────────────────────────────────┘
                            │
              ┌─────────────┼─────────────┐
              │             │             │
     ┌────────▼────────┐ ┌──▼──────────┐  │
     │  Topic Extractor│ │ Spam/Bot    │  │
     │  (Flink)        │ │ Filter      │  │
     │                 │ │             │  │
     │  1. Extract     │ │ • Account   │  │
     │     hashtags    │ │   age check │  │
     │  2. NER/NLP     │ │ • Bot score │  │
     │     entities    │ │   ML model  │  │
     │  3. Keywords    │ │ • Content   │  │
     │  4. Normalize   │ │   similarity│  │
     │     (lowercase, │ │   (SimHash) │  │
     │      lemmatize) │ │ • Velocity  │  │
     └────────┬────────┘ │   anomaly   │  │
              │          └──────┬──────┘  │
              └────────┬────────┘         │
                       ▼                  │
              ┌───────────────────────────▼────────────────────────────┐
              │           Trend Detection Engine (Flink)               │
              │                                                        │
              │  Per (topic, region) — keyed stream:                   │
              │                                                        │
              │  1. Count in sliding 5-min window (slide=1 min)       │
              │     V_current = count(topic, region, last 5 min)      │
              │                                                        │
              │  2. Load baseline from state                           │
              │     V_baseline = avg(same hour, same day-of-week,     │
              │                  past 4 weeks)                         │
              │                                                        │
              │  3. Compute velocity (anomaly score):                  │
              │     velocity = (V_current - V_baseline)                │
              │               / max(V_baseline, 10)                   │
              │     Threshold: velocity > 2.0 → TRENDING              │
              │                                                        │
              │  4. Rank by velocity (NOT absolute volume)             │
              │     Niche topic 10→5000 (500×) ranks HIGHER           │
              │     than popular topic 100K→200K (2×)                 │
              │                                                        │
              │  5. Spam penalty: if >30% from new accounts → ×0.2   │
              │                                                        │
              │  → Output: Top 50 per region, emitted every 60s       │
              └────────────────────────┬──────────────────────────────┘
                                       │
                          ┌────────────▼────────────┐
                          │     Redis (Hot Store)    │
                          │                          │
                          │  trending:{region}       │
                          │  = Sorted Set (velocity) │
                          │                          │
                          │  topic_ctx:{topic}       │
                          │  = Hash {count, started, │
                          │    category, samples}    │
                          └────────────┬─────────────┘
                                       │
                    ┌──────────────────▼──────────┐
                    │       Trend API Service      │
                    │  GET /trends?region=US       │
                    │  → ZREVRANGE trending:US 0 19│
                    └──────────────────┬──────────┘
                                       │
                    ┌──────────────────▼──────────┐
                    │   ClickHouse (Trend History) │
                    │   Archive + analytics        │
                    └─────────────────────────────┘
`;
