export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                      ONLINE SEARCH SERVING PATH                                              │
│                                         200 ms p99 budget                                                    │
│                                                                                                              │
│  User Query                                                                                                  │
│      │                                                                                                       │
│      ▼                                                                                                       │
│  ┌──────────────────────┐      ┌─────────────────────────────┐                                               │
│  │ API Gateway          │─────►│ Query Understanding         │                                               │
│  │ • Auth / admission   │      │ • Normalize / spell correct │                                               │
│  │ • Rate limiting      │      │ • Intent classification     │                                               │
│  │ • Routing            │      │ • Entity extraction         │                                               │
│  └──────────────────────┘      └───────────────────────┬─────┘                                               │
│                                                        │                                                     │
│                       ┌────────────────────────────────┴──────────────────────────┐                          │
│                       │                         STAGE 0: HYBRID RETRIEVAL         │                          │
│                       │                                                           │                          │
│                ┌──────▼──────────┐                                         ┌──────▼───────────┐              │
│                │ BM25 / Lexical  │                                         │ ANN / Semantic   │              │
│                │ • exact terms   │                                         │ • embeddings     │              │
│                │ • rare terms    │                                         │ • paraphrases    │              │
│                │ • filters       │                                         │ • related docs   │              │
│                └──────┬──────────┘                                         └──────┬───────────┘              │
│                       └─────────────────────────────┬─────────────────────────────┘                          │
│                                                     ▼                                                        │
│                                      Merge + deduplicate by doc_id                                           │
│                                      Retrieval provenance + Recall@K guardrail                               │
│                                      100B docs → ~10K candidates (~50 ms target)                             │
│                                                     │                                                        │
│                                                     ▼                                                        │
│              ┌────────────────────────────────────────────────────────────────────────────────────┐          │
│              │ STAGE 1: COARSE RANKING                                                            │          │
│              │ LambdaMART / coarse ranker                                                         │          │
│              │ 10K → 500  |  ~30 ms isolated target  |  precomputed features                      │          │
│              └──────────────────────────────────────┬─────────────────────────────────────────────┘          │
│                                                     │                                                        │
│                                                     ▼                                                        │
│              ┌────────────────────────────────────────────────────────────────────────────────────┐          │
│              │ STAGE 2: FINE RANKING                                                              │          │
│              │ Transformer cross encoder                                                          │          │
│              │ 500 → 50  |  ~100 ms isolated target  |  query × document text                     │          │
│              │ Capacity implication: 100K QPS × 500 = 50M candidate scores / sec                  │          │
│              └──────────────────────────────────────┬─────────────────────────────────────────────┘          │
│                                                     │                                                        │
│                                                     ▼                                                        │
│              ┌────────────────────────────────────────────────────────────────────────────────────┐          │
│              │ STAGE 3: BUSINESS / POLICY RE-RANKING                                              │          │
│              │ 50 → 10  |  diversity + freshness + safety + ~5% exploration                       │          │
│              │ Early policy filtering can happen before expensive ranking                         │          │
│              └──────────────────────────────────────┬─────────────────────────────────────────────┘          │
│                                                     │                                                        │
│                                                     ▼                                                        │
│                                          SERP: TOP 10 RESULTS                                                │
│                                                                                                              │
│  Serving controls: head-query cache • micro-batching • explicit candidate budgets • feature/cache hits       │
│  • early exit when tail latency rises • BM25 fallback on failure                                             │
│  Note: stage latency values are isolated component targets, not additive end-to-end guarantees.              │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                              ONLINE FEATURES, INDEXES + OFFLINE STORE                                        │
│                                                                                                              │
│  ┌────────────────────────┐   ┌────────────────────────┐   ┌────────────────────────────┐                    │
│  │ Inverted Index         │   │ ANN Vector Index       │   │ Online Feature Store       │                    │
│  │ Elasticsearch / BM25   │   │ Dense document vectors │   │ Redis                      │                    │
│  │ • lexical retrieval    │   │ • semantic retrieval   │   │ • user history             │                    │
│  │ • filters / metadata   │   │ • candidate recall     │   │ • query features           │                    │
│  │ • freshness fields     │   │ • snapshot version     │   │ • doc freshness / quality  │                    │
│  └────────────┬───────────┘   └────────────┬───────────┘   │ • <5 ms p99 target         │                    │
│               │                            │               └────────────────────────────┘                    │
│               └──────────────┬─────────────┘                                                                 │
│                              ▼                                                                               │
│                      feeds HYBRID RETRIEVAL                                  serves query/user/doc features  │
│                                                                                                              │
│  ┌────────────────────────────────────────────────────────────────────────────────────────────────────┐      │
│  │ Offline Training Store: S3 / Parquet                                                               │      │
│  │ Point-in-time feature snapshots • human labels • debiased click / impression data                  │      │
│  │ Feature schema versions preserved for reproducible training and serving alignment                  │      │
│  │ Daily model retraining • hourly search index updates                                               │      │
│  └────────────────────────────────────────────────────────────────────────────────────────────────────┘      │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                               FEEDBACK, TRAINING + SAFE DEPLOYMENT                                           │
│                                                                                                              │
│  Search Response ──► Impression Log ──► Click / Dwell Events                                                 │
│                              │                                                                               │
│                              ├──────────────► training lineage: model + feature + retrieval versions         │
│                              │                                                                               │
│  Human Relevance Judgments ──┴────────┐                                                                      │
│                                       ▼                                                                      │
│                         ┌──────────────────────────────┐                                                     │
│                         │ Training / Feature Pipeline  │                                                     │
│                         │ Beam / Flink                 │                                                     │
│                         │ • point-in-time joins        │                                                     │
│                         │ • IPS propensity debiasing   │                                                     │
│                         │ • sampling / weighting       │                                                     │
│                         └──────────────┬───────────────┘                                                     │
│                                        │                                                                     │
│                                        ▼                                                                     │
│                         ┌──────────────────────────────┐                                                     │
│                         │ Train Challenger Models      │                                                     │
│                         │ LambdaMART / neural          │                                                     │
│                         └──────────────┬───────────────┘                                                     │
│                                        │                                                                     │
│                                        ▼                                                                     │
│                         ┌──────────────────────────────┐                                                     │
│                         │ Offline Evaluation           │                                                     │
│                         │ NDCG@10 + Recall@K           │                                                     │
│                         │ NDCG improvement ≥ 0.5%      │                                                     │
│                         │ p99 latency ≤ 150 ms         │                                                     │
│                         └──────────────┬───────────────┘                                                     │
│                                        │                                                                     │
│                                        ▼                                                                     │
│                 SHADOW (1-3d) ──► TEAM DRAFT (3-7d) ──► CANARY 1% (2-3d) ──► RAMP 1→5→25→50→100%             │
│                                                                            │                                 │
│                                      rollback if quality drop >1%, p99 >200 ms, or errors >0.1%              │
│                                                                                                              │
│  Production safety: keep previous model + deterministic BM25 fallback in every serving region.               │
│  Impression lineage: model version • feature schema • retrieval source • retrieval snapshot.                 │
│  Multi-region: replicate document indexes and synchronize versioned model weights.                           │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
`;
