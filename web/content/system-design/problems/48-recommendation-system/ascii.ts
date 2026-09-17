export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                              CLIENT REQUEST:  GET /recommendations                               │
│                   viewer identity | surface | context | count | opaque cursor                    │
└─────────────────────────────────────────────────┬────────────────────────────────────────────────┘
                                                  ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                    RECOMMENDATION API SERVICE                                    │
│                                                                                                  │
│  Orchestrates the serving path, assigns request / experiment context, and enforces the           │
│  online latency budget (< 100 ms p95, < 200 ms p99 end to end).                                  │
└─────────────────────────────────────────────────┬────────────────────────────────────────────────┘
                                                  │ fetch hot features + cached candidates
                             ┌────────────────────┴──────────────────────────────┐
                             │                                                   │
                             ▼                                                   ▼
┌────────────────────────────────────────────────────────┐    ┌────────────────────────────────────┐
│              ONLINE FEATURE STORE (Redis)              │    │    PRECOMPUTED CANDIDATE CACHE     │
│                   read target < 5 ms                   │    │                                    │
│                                                        │    │ recommendation_candidates:{uid}    │
│ user:{uid}:embedding    128d vector, 512 B             │    │ ~500 items, TTL 30 min             │
│ user:{uid}:history      last 100 interacted item IDs   │    │                                    │
│ user:{uid}:profile      region / language / age band   │    │ Acceleration + fallback only,      │
│ recent_items:{uid}      dedup set, TTL 30d             │    │ never the response source of truth │
│ item:{iid}:embedding    hot catalog items only         │    │                                    │
│ item:{iid}:stats        rolling CVR / ATC / view counts│    │                                    │
└────────────────────────────┬───────────────────────────┘    └──────────────────┬─────────────────┘
                             │                                                   │
                             └────────────────────┬──────────────────────────────┘
                                                  │ context + features
                                                  ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                  CANDIDATE GENERATION / RECALL                                   │
│                          ~3,000 recalled  →  ~500 selected for ranking                           │
│                                                                                                  │
│  1. Two-tower ANN       user embedding → HNSW / Faiss, < 10 ms at the index layer                │
│  2. Similar item        recently viewed items → related catalog items                            │
│  3. Popular / trending  regional and category popularity                                         │
│  4. Curated / new       editor picks, new items, category or brand matches                       │
│  5. Exploration         underexposed catalog items                                               │
│                                                                                                  │
│  Union sources → deduplicate → cheap eligibility prefilter (region, category, policy)            │
│  Budget: ~30 ms end to end for this stage                                                        │
└─────────────────────────────────────────────────┬────────────────────────────────────────────────┘
                                                  │ ~500 eligible candidates
                                                  ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                          RANKING MODEL                                           │
│                                  ~500 candidates → scored list                                   │
│                                                                                                  │
│  Features: user + item + context + user x item cross features (~200 per pair)                    │
│  Model:    XGBoost / LightGBM / DCN / DNN, depending on the serving design                       │
│  Execution: batched feature fetch (~20 ms) + batched inference                                   │
│                                                                                                  │
│  Budget: ~40 ms. Separate GPU benchmark scores 5,000 items in ~50 ms.                            │
└─────────────────────────────────────────────────┬────────────────────────────────────────────────┘
                                                  │ scored candidates
                                                  ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                           RE-RANKING + BUSINESS CONSTRAINTS   (~10 ms)                           │
│                                                                                                  │
│  1. Deduplicate repeated items and creators                                                      │
│  2. Category, brand, price diversity (<= 3 consecutive, <= 40% one category)                     │
│  3. Allocate exploration slots, typically 10% to 15% of positions                                │
│  4. Freshness / exposure boost for new items when qualified traffic exists                       │
│  5. Filter recently interacted items using recent_items:{uid}                                    │
│  6. Apply policy and content eligibility rules                                                   │
│  7. Select experiment variant, attach modelVersion + requestId                                   │
└─────────────────────────────────────────────────┬────────────────────────────────────────────────┘
                                                  │ authoritative eligibility check
                                                  ▼
            ┌──────────────────────────────────────────────────────────────────────────┐
            │                    AUTHORITATIVE CATALOG / INVENTORY                     │
            │                                                                          │
            │ Current stock, price, region, policy, and catalog active status          │
            │                                                                          │
            │ Recommendation eligibility is not purchase authority: checkout must      │
            │ revalidate stock and price at order time.                                │
            └────────────────────────────────────┬─────────────────────────────────────┘
                                                 │ validated candidates
                                                 ▼
            ┌──────────────────────────────────────────────────────────────────────────┐
            │                                 RESPONSE                                 │
            │                                                                          │
            │ Top 20 items + nextCursor + requestId + modelVersion + experimentId?     │
            │                                                                          │
            │ Cursor is opaque and bound to viewer, surface, and serving snapshot.     │
            │ Items failing the eligibility check are backfilled from a validated pool.│
            └──────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                    REAL TIME FEATURE PIPELINE                                    │
│                                                                                                  │
│  User events ──► Kafka topic user-events (256 partitions, key = user_id)                         │
│       │                                                                                          │
│       ▼                                                                                          │
│  Apache Flink                                                                                    │
│       │                                                                                          │
│       ├──► session + recent-view features ──► Redis          (freshness < 1 min)                 │
│       ├──► rolling category / item aggregates ──► Redis       (< 30 min)                         │
│       └──► event_id dedup (atomic Lua) + checkpoint / replay safety                              │
│                                                                                                  │
│  Batch tier: demographics and long term aggregates refreshed daily via Spark.                    │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                   OFFLINE TRAINING + INDEXING                                    │
│                                                                                                  │
│  Kafka user-events                                                                               │
│       │                                                                                          │
│       ├──► Spark ETL ──► S3 Parquet ──► feature generation ──► model training                    │
│       │                                       │                                                  │
│       │                                       ├─ point-in-time feature reconstruction            │
│       │                                       ├─ Recall@K / NDCG@20 / calibration                │
│       │                                       └─ slice, leakage, and policy checks               │
│       │                                                                                          │
│       └──► daily embedding refresh (two-tower user + item vectors)                               │
│                                                                                                  │
│  Catalog metadata ──► item embeddings ──► ANN index build                                        │
│                                              │                                                   │
│                                              ├─ nightly full rebuild                             │
│                                              ├─ incremental inserts / updates                    │
│                                              ├─ tombstones for removed items                     │
│                                              └─ atomic version swap + rollback                   │
│                                                                                                  │
│  Model Registry ──► shadow validation ──► canary ──► production                                  │
│  Retrieval model version and ANN index version are validated, and rolled back, as a pair.        │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                   EXPERIMENTATION + TELEMETRY                                    │
│                                                                                                  │
│  Deterministic assignment: hash(experimentId + user_id | session_id) % 100                       │
│       └──► experimentId + modelVersion attached to every response                                │
│  Impression logging: position + propensity + requestId + impressionId                            │
│  Interaction events ──► Kafka ──► offline analysis + online guardrails                           │
│  Integrity: sample ratio mismatch, assignment stickiness, bot exclusion,                         │
│             complete exposure logging, sequential testing controls                               │
│                                                                                                  │
│  Primary: conversion rate     Guardrails: retention, diversity, coverage                         │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
`;