export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────┐
│  SERVING PATH (p99 < 10ms: 2ms features, 5ms model, 3ms other)   │
│                                                                  │
│  Bid request from a DSP: 1 user, ~200 candidate ads              │
│                                                                  │
│  1. User features: 1 Redis read (< 2ms). Ad features: local cache│
│  2. Stage 1 LightGBM scores 200 candidates (~1ms, CPU)           │
│  3. Stage 2 DCN re-ranks the top 50 (~4ms, GPU, batched)         │
│  4. Set position = 1, apply isotonic calibration, return p_click │
│                                                                  │
│  Other 3ms: in-DC network hop, parse, calibration, serialize     │
│  Stage 2 skipped if > 3ms already used. Champion + challenger    │
│  models stay warm in memory on every host                        │
└──────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────┐
│  FEATURE STORE (Redis Cluster, 1B users x 2 KB = 2 TB)           │
│                                                                  │
│  ~500 primaries (~4 GB each) + 1 replica each. Reads: 50M/s      │
│                                                                  │
│  Batch (Spark, daily): long-term fields, key TTL 48h             │
│  Stream (Flink, from Kafka): session fields, single writer per   │
│  user because topics are partitioned by user_id                  │
│  Session fields older than 1 hour are ignored at read time       │
│                                                                  │
│  Down or missing: population-median defaults + 60s local cache   │
└──────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────┐
│  FEEDBACK AND TRAINING (daily base, hourly delta)                │
│                                                                  │
│  Topics (key user_id, 256 partitions): ad-impressions,           │
│  click-events, prediction-logs (0.1% sample)                     │
│                                                                  │
│  1. 2.5M impressions/s, features logged for a 10% hash sample    │
│  2. Label join: click within 30 min of the impression            │
│  3. Keep all positives, 1-in-10 negatives (~2.4B rows/day)       │
│  4. Train LightGBM / DCN, then fit isotonic calibration          │
│  5. Gates: AUC, log loss, ECE, PSI (drift) vs champion           │
│  6. Deploy: shadow 1% -> canary 5% -> 50% -> 100%                │
│  7. Hourly delta model blended in: 0.7 base + 0.3 delta          │
│                                                                  │
│  Challenge: CTR ~1%, so 99% of rows are negatives                │
└──────────────────────────────────────────────────────────────────┘
`;
