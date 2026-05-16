export const architectureAscii = `
┌────────────────────────────────────────────────────────────────┐
│                    Recommendation System                       │
│                                                                │
│   ┌──────────────────────────────────────────────────────┐     │
│   │              Online Serving Layer                    │     │
│   │                                                      │     │
│   │  ┌───────────────┐    ┌───────────────┐              │     │
│   │  │  Candidate    │    │  Ranking      │              │     │
│   │  │  Generation   │───►│  Model        │──► Results   │     │
│   │  │  (1000 → 100) │    │  (100 → 20)   │              │     │
│   │  └───────┬───────┘    └───────┬───────┘              │     │
│   │          │                     │                     │     │
│   │  ┌───────▼───────┐    ┌───────▼───────┐              │     │
│   │  │  Feature      │    │  Post-Rank    │              │     │
│   │  │  Store        │    │  Filters      │              │     │
│   │  │  (Redis)      │    │  (diversity,  │              │     │
│   │  │               │    │   freshness,  │              │     │
│   │  │  User + Video │    │   dedup)      │              │     │
│   │  │  features     │    │               │              │     │
│   │  └───────────────┘    └───────────────┘              │     │
│   └──────────────────────────────────────────────────────┘     │
│                                                                │
│   ┌──────────────────────────────────────────────────────┐     │
│   │              Offline Training Pipeline               │     │
│   │                                                      │     │
│   │  ┌──────────┐  ┌──────────┐  ┌──────────┐            │     │
│   │  │  Watch   │  │  Feature │  │  Model   │            │     │
│   │  │  Events  │→ │  Engin-  │→ │  Training│            │     │
│   │  │  (Kafka  │  │  eering  │  │  (Spark +│            │     │
│   │  │   → S3)  │  │  (Spark) │  │   PyTorch│            │     │
│   │  │          │  │          │  │   / TF)  │            │     │
│   │  └──────────┘  └──────────┘  └──────────┘            │     │
│   │                                                      │     │
│   │  ┌──────────┐  ┌──────────┐                          │     │
│   │  │ Embedding│  │ ANN      │                          │     │
│   │  │ Genera-  │→ │ Index    │                          │     │
│   │  │ tion     │  │ (Faiss/  │                          │     │
│   │  │ (user +  │  │  Milvus) │                          │     │
│   │  │  video)  │  │          │                          │     │
│   │  └──────────┘  └──────────┘                          │     │
│   └──────────────────────────────────────────────────────┘     │
│                                                                │
│   ┌──────────────────────────────────────────────────────┐     │
│   │              Near-Real-Time Update Pipeline          │     │
│   │                                                      │     │
│   │  User watches video → Kafka → Flink →                │     │
│   │  Update user features in Redis (< 5 min latency)     │     │
│   │                                                      │     │
│   └──────────────────────────────────────────────────────┘     │
└────────────────────────────────────────────────────────────────┘

External Services:
┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐
│  Redis       │  │  Faiss/      │  │  ClickHouse  │  │  S3          │
│ (Feature     │  │  Milvus      │  │ (Training    │  │ (Model       │
│  Store,      │  │ (ANN Index   │  │  data,       │  │  artifacts,  │
│  Cached      │  │  for embed-  │  │  metrics)    │  │  embeddings) │
│  recs)       │  │  ding search)│  │              │  │              │
└──────────────┘  └──────────────┘  └──────────────┘  └──────────────┘
`;
