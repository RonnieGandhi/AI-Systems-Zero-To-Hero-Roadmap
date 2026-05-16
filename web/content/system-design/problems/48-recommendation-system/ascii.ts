export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────┐
│                     Client Request: GET /recommendations             │
└───────────────────────────┬──────────────────────────────────────────┘
                            │
                            ▼
┌──────────────────────────────────────────────────────────────────────┐
│                  Recommendation API Service                          │
│  (Orchestrates the pipeline, caches results)                         │
└───────┬──────────────────────────────────────────────────────────────┘
        │
        │  Step 1: Fetch user profile + recent activity
        ▼
┌───────────────────────────────────────┐
│         Feature Store (Redis)         │
│                                       │
│  user:{uid}:profile                   │
│  = {embedding_128d, interests,        │
│     country, age_group, language,     │
│     last_50_watched, last_10_liked}   │
│                                       │
│  item:{iid}:features                  │
│  = {embedding_128d, genre, tags,      │
│     avg_completion_rate, like_rate,   │
│     recency_score, popularity}        │
└───────────────────┬───────────────────┘
                    │
        ┌───────────▼───────────┐
        │                       │
        ▼                       ▼
┌───────────────────┐  ┌───────────────────────────────────────────┐
│ Candidate         │  │        Candidate Generation               │
│ Sources           │  │        (Recall Stage — ~50ms)             │
│                   │  │                                           │
│ 1. Collaborative  │  │  Each source returns ~3K candidates:      │
│    Filtering      │  │                                           │
│    (ANN search:   │  │  Source 1: "Users like you watched..."    │
│     user emb →    │  │  → ANN search in item embedding space     │
│     nearest item  │  │  → HNSW index (Faiss/Milvus/Pinecone)     │
│     embeddings)   │  │  → dot_product(user_emb, item_emb)        │
│                   │  │  → 3K items in ~10ms                      │
│ 2. Content-based  │  │                                           │
│    (similar to    │  │  Source 2: "Similar to recently watched"  │
│     recently      │  │  → For each of last 5 watched items,      │
│     watched)      │  │    find 200 similar items (ANN search)    │
│                   │  │  → 1K items                               │
│ 3. Popular /      │  │                                           │
│    Trending       │  │  Source 3: "Trending in your region"      │
│    (by region)    │  │  → Pre-computed daily, cached in Redis    │
│                   │  │  → 500 items                              │
│ 4. Editor picks / │  │                                           │
│    curated lists  │  │  Source 4: "New releases in your genres"  │
│                   │  │  → 500 items                              │
│ 5. Exploration    │  │                                           │
│    (random from   │  │  Source 5: Random exploration             │
│     underexposed  │  │  → 200 items from low-exposure pool       │
│     items)        │  │                                           │
└───────────────────┘  │  Union + dedup → ~5K unique candidates    │
                       └───────────────────┬───────────────────────┘
                                           │
                                           ▼
                       ┌───────────────────────────────────────────┐
                       │     Ranking Model (Precision — ~100ms)    │
                       │                                           │
                       │  Input per (user, item) pair:             │
                       │    user_features (64 dims)                │
                       │    item_features (64 dims)                │
                       │    context: {time_of_day, device,         │
                       │              day_of_week, session_depth}  │
                       │    cross_features: {user×item interaction │
                       │              history if any}              │
                       │                                           │
                       │  Model: Deep Neural Network (DNN)         │
                       │    or Transformer-based (BERT4Rec)        │
                       │                                           │
                       │  Output:                                  │
                       │    P(watch_complete)  × w1                │
                       │    P(like)            × w2                │
                       │    P(share)           × w3                │
                       │    P(subscribe)       × w4                │
                       │    Score = weighted sum                   │
                       │                                           │
                       │  GPU inference on TensorFlow Serving      │
                       │  Batch: score 5K items in one forward pass│
                       │  → Top 500 ranked items                   │
                       └───────────────────┬───────────────────────┘
                                           │
                                           ▼
                       ┌───────────────────────────────────────────┐
                       │     Re-Ranking (Business Rules — ~10ms)   │
                       │                                           │
                       │  1. De-duplicate creators (max 2 per)     │
                       │  2. Genre/category diversity              │
                       │     (not all horror, not all comedy)      │
                       │  3. Freshness boost (new items get        │
                       │     guaranteed exposure in top 50)        │
                       │  4. Already-watched filter                │
                       │     (Redis SET watched:{uid})             │
                       │  5. Brand safety / content policy         │
                       │  6. Sponsored content insertion (ad slots)│
                       │  7. A/B test variant selection            │
                       │                                           │
                       │  → Final 100 items for this session       │
                       └───────────────────┬───────────────────────┘
                                           │
                                           ▼
                       ┌───────────────────────────────────────────┐
                       │     Response Cache (Redis)                │
                       │  feed:{uid} = [item_ids] (TTL: 30 min)    │
                       │  Return first 20 to client                │
                       │  Subsequent pages: pop next 20 from cache │
                       └───────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────┐
│                    Offline Training Pipeline                        │
│                                                                     │
│  Kafka (user-events) → Spark ETL → Feature Engineering              │
│  → Training Data (S3 Parquet) → Model Training (GPU cluster)        │
│  → Model Validation (offline metrics: NDCG, recall@K)               │
│  → Model Registry → Canary Deploy → TF Serving                      │
│                                                                     │
│  Daily: retrain embedding model (collaborative filtering)           │
│  Weekly: retrain ranking DNN                                        │
│  Real-time: update user features in Redis (via Flink from Kafka)    │
└─────────────────────────────────────────────────────────────────────┘
`;
