export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                         QUERY PATH (200ms p99 budget)                  │
│                                                                        │
│  User Query ──► API Gateway ──► Query Understanding                    │
│                 (spell correct, intent classify, entity extract)       │
│                         │                                              │
│         ┌───────────────┼───────────────┬──────────────────┐           │
│         │               │               │                  │           │
│  ┌──────▼──────┐ ┌──────▼──────┐ ┌──────▼──────┐   ┌───────▼───────┐   │
│  │ Stage 0     │ │ Stage 1     │ │ Stage 2     │   │ Stage 3       │   │
│  │ Retrieval   │ │ Coarse Rank │ │ Fine Rank   │   │ Re-Rank +     │   │
│  │ (ANN index) │ │ (LambdaMART)│ │ (Cross-enc) │   │ Business Rules│   │
│  │             │ │             │ │             │   │               │   │
│  │ 100B docs   │ │ 10K → 500   │ │ 500 → 50    │   │ diversity,    │   │
│  │ → 10K cand  │ │ ~30ms       │ │ ~100ms      │   │ freshness,    │   │
│  │ ~50ms       │ │ bi-encoder  │ │ GPU batch   │   │ explore slot  │   │
│  │ HNSW/IVF    │ │ + BM25 feat │ │ query×title │   │ ~20ms         │   │
│  └──────┬──────┘ └──────┬──────┘ └──────┬──────┘   └───────┬───────┘   │
│         │               │               │                  │           │
│         └───────────────┴───────────────┴──────────────────┘           │
│                         │                                              │
│                         ▼                                              │
│                  SERP (top 10 results)                                 │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│                    FEATURE & INDEX LAYER                               │
│                                                                        │
│  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐      │
│  │ Inverted Index   │  │ Vector Index     │  │ Feature Store    │      │
│  │ (Elasticsearch)  │  │ (FAISS / ScaNN)  │  │ (Redis online)   │      │
│  │                  │  │                  │  │                  │      │
│  │ BM25 retrieval   │  │ doc embeddings   │  │ user CTR history │      │
│  │ + filters        │  │ 768-dim, 100B    │  │ query features   │      │
│  │                  │  │ vectors          │  │ doc freshness    │      │
│  └──────────────────┘  └──────────────────┘  └──────────────────┘      │
│                                                                        │
│  Offline store (S3/Parquet): point-in-time feature snapshots for train │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│                    OFFLINE TRAINING & DEPLOYMENT                       │
│                                                                        │
│  Click logs + human judgments ──► Feature pipeline (Beam/Flink)        │
│         │                                                              │
│         ▼                                                              │
│  Train LambdaMART / neural ranker ──► NDCG@10 offline eval             │
│         │                                                              │
│         ▼                                                              │
│  Shadow → Interleaving → Canary 1% → Ramp 100%                         │
│  (auto-rollback if NDCG drop > 0.5% or p99 > 200ms)                    │
│                                                                        │
│  Kafka: search-impressions, click-events, query-logs                   │
└────────────────────────────────────────────────────────────────────────┘
`;
