export const diagram1 = `
  Metrics ingest → tiered retention (hot / warm / cold)

  ┌─────────┐  scrape or   ┌──────────────┐  rollups    ┌─────────────┐
  │ Agents  │  push append │ Hot TSDB     │  1m / 5m    │ Warm store  │
  │ / Apps  │ ───────────► │ (7–14 days)  │ ──────────► │ (90 days)   │
  └─────────┘              └──────┬───────┘             └──────┬──────┘
                                  │                            │
                                  ▼                            ▼
                           Real-time alerts              Cold archive
                           (low-cardinality)           (Parquet / S3, 1h–1d)
  Label cardinality drives memory — never put user_id on every HTTP counter`;
