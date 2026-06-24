export const diagram1 = `
     Metrics Ingest → Tiered Retention Pipeline
  ┌─────────┐   append    ┌──────────────┐   rollups   ┌─────────────┐
  │ Agents  │ ──────────► │ Hot TSDB     │ ──────────► │ Warm Store  │
  │ / Apps  │   only      │ (7–14 days)  │  1m / 5m    │ (90 days)   │
  └─────────┘             └──────┬───────┘             └──────┬──────┘
                                 │                            │
                                 ▼                            ▼
                          Real-time alerts              Cold archive
                          (low cardinality)           (Parquet / S3)`;

export const diagram2 = ``;
export const diagram3 = ``;
export const diagram4 = ``;
export const diagram5 = ``;
export const diagram6 = ``;
