import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "48-recommendation-system",
  targetLevel: "staff",
  sheetGuidance: {
    arch25:
      "ML systems design — nail the retrieval→ranking funnel, two-tower architecture, ANN candidate generation, feature store role, cold start, and explore/exploit (multi-armed bandit). Show you know the pipeline, not just collaborative filtering.",
    arch50: "Add real-time feature freshness, A/B testing infrastructure, model serving latency budgets, and re-ranking for diversity.",
    arch75: "Staff: discuss training/serving skew, embedding drift, feedback loops (filter bubble), and cost of billion-scale ANN.",
  },
  preamble: {
    prompt:
      "Design a recommendation system for an e-commerce platform that suggests products to users. Support personalized recommendations for logged-in users, reasonable defaults for new users (cold start), and balance exploitation (show what we know works) with exploration (discover new preferences). Handle 100M users and 10M products.",
    clarifyingQuestions: [
      {
        question: "What surfaces need recommendations — homepage, product page, email?",
        why: "Homepage needs diverse categories; product page needs similar items — different models/pipelines.",
      },
      {
        question: "Real-time personalization or batch-updated?",
        why: "Session-based (real-time clicks) vs daily batch (collaborative filtering matrix) — different latency budgets.",
      },
      {
        question: "What signals do we have — clicks, purchases, ratings, dwell time?",
        why: "Purchase signal is sparse but high-quality; click is dense but noisy. Drives training data design.",
      },
      {
        question: "How do we measure success — CTR, conversion, revenue, diversity?",
        why: "Optimizing CTR alone creates filter bubble; need multi-objective ranking.",
      },
    ],
    inScope: [
      "Two-tower model for retrieval",
      "ANN (Approximate Nearest Neighbor) candidate generation",
      "Ranking model (LTR) with feature store",
      "Cold start for new users and new items",
      "Explore/exploit balance (multi-armed bandit)",
      "Real-time and batch feature pipeline",
    ],
    outOfScope: [
      "Full model training pipeline (GPU cluster, hyperparameter tuning)",
      "Content moderation of recommended items",
      "Ad auction / sponsored recommendations",
    ],
    assumptions: [
      "100M users, 10M products, 1B interactions/day",
      "100ms p99 latency budget for recommendation API",
      "Return top-20 recommendations per request",
      "Logged-in users (80%) + anonymous (20%)",
    ],
  },
  probes: [
    {
      question: "Explain the two-tower architecture and why it's used for retrieval.",
      answer:
        "Two-tower: separate neural networks encode user and item into same embedding space (e.g., 128-dim vectors). User tower input: user features (age, history, context). Item tower input: product features (category, price, description embedding). Training: positive pairs (user clicked/bought item) pulled together; negative pairs pushed apart (in-batch negatives). Inference: pre-compute all item embeddings offline → store in ANN index. Online: encode user → ANN lookup → top-K candidates in <10ms. Why not one model scoring all user×item pairs? 100M × 10M = impossible. Two-tower reduces to O(1) user encoding + O(log N) ANN search. Limitation: no cross-features at retrieval stage (user×item interaction) — that's the ranker's job.",
      level: "senior",
    },
    {
      question: "How does ANN candidate generation work at scale?",
      answer:
        "Brute-force: compute cosine similarity against all 10M item embeddings — 10M × 128 float ops = too slow. ANN algorithms: (1) HNSW (Hierarchical Navigable Small World): graph-based, O(log N) search, 95%+ recall@100. Used by Spotify, Pinterest. (2) IVF (Inverted File Index): cluster items into 1000 buckets, search nearest buckets. (3) Product quantization: compress embeddings for faster distance computation. Stack: user embedding → Faiss/ScaNN index → top-500 candidates in 5-10ms. Index rebuilt daily (batch) + incremental updates for new items. Sharded by item category for smaller indices. Recall@500 > 95% vs brute-force — acceptable because ranker re-scores anyway.",
      level: "senior",
    },
    {
      question: "What does the ranking stage do and what features does it use?",
      answer:
        "Ranker: takes 500 ANN candidates, scores each with rich cross-features, returns top-20. Model: GBDT (XGBoost/LightGBM) or deep cross-network (DCN). Features from feature store: user (purchase history, avg price, category affinity), item (price, rating, popularity, inventory), cross (user-category affinity × item category, price match, co-purchase rate). Feature store (Feast/Tecton): serves pre-computed batch features (updated daily) + real-time features (last 5 clicks in session). Latency budget: 500 candidates × 50 features × model inference = 50ms. Re-ranking: after scoring, apply business rules (diversity, dedup same category, boost promoted items, filter out-of-stock).",
      level: "senior",
    },
    {
      question: "How do you handle cold start for new users and new items?",
      answer:
        "New user (no history): fallback to popularity-based (trending in user's geo/category), demographic-based (age/gender → category affinity from population stats), or content-based (if signup preferences collected). New item (no interactions): content-based retrieval — item tower still works from product attributes (category, description embedding, price). Boost new items in explore bucket (multi-armed bandit). Warm-up: after 10 interactions, blend personalized + popular (80/20 → 20/80 over 2 weeks). Cold start is why you always keep a popularity baseline — never return empty.",
      level: "senior",
    },
    {
      question: "How do you balance explore vs exploit?",
      answer:
        "Exploit: show items model predicts user will click/buy (maximize expected reward). Explore: show random/novel items to gather data (reduce uncertainty). Multi-armed bandit: ε-greedy (show explore item 10% of slots), Thompson Sampling (sample from posterior distribution), or contextual bandit (LinUCB — explore based on feature uncertainty). Implementation: ranker produces top-20 → swap 2 slots (10%) with explore candidates (random category, new items, underexposed inventory). Track explore slot CTR separately — if explore CTR > exploit for a segment, model is underfitting. Avoid filter bubble: diversity re-ranker ensures ≥3 categories in top-20.",
      level: "staff",
    },
    {
      question: "Describe the feature store architecture.",
      answer:
        "Feature store: centralized serving layer for ML features. Offline store (S3/BigQuery): batch-computed features (user avg purchase price, item 30-day CTR) — computed daily by Spark. Online store (Redis/DynamoDB): low-latency serving (<5ms) — synced from offline store + real-time features. Real-time features: stream processing (Flink) computes session features (last 5 clicks, time on page) from Kafka event stream. Point-in-time correctness: training uses historical feature values (no future leakage). Feature registry: schema, owner, freshness SLA. Example: user_purchase_count_30d (batch, daily refresh), user_last_5_clicks (real-time, 30s TTL).",
      level: "staff",
    },
    {
      question: "Training/serving skew — how do you detect and prevent it?",
      answer:
        "Skew: training features computed differently than serving features → model performs worse in production. Causes: (1) different code paths for batch vs online feature computation; (2) point-in-time violations in training data; (3) feature freshness lag (training uses yesterday's features, serving uses real-time). Prevention: (1) shared feature transformation library used in both training and serving; (2) feature store guarantees same values; (3) shadow scoring — run training pipeline features alongside serving and compare (alert on >1% divergence); (4) continuous evaluation: offline metrics (AUC, NDCG) vs online A/B metrics. Monitor: feature distribution drift (PSI > 0.2 → retrain alert).",
      level: "staff",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — Popularity + content-based baseline",
      description:
        "Batch job computes trending products per category (Spark). Content-based: product category/tag matching for logged-in users with preferences. Redis cache for top-100 per category. No ML model — rule-based.",
      components: ["Spark batch jobs", "Redis cache", "Category trending", "Content-based matching", "A/B test framework"],
      trigger: "CTR plateau on popularity; need personalization from interaction data",
    },
    {
      phase: "Phase 2 — Two-tower retrieval + LTR ranking",
      description:
        "Two-tower model trained on click/purchase data. Faiss ANN index for candidate generation. XGBoost ranker with feature store (Feast). Explore/exploit via ε-greedy. Daily model retrain + index rebuild.",
      components: ["Two-tower model", "Faiss ANN index", "XGBoost ranker", "Feast feature store", "ε-greedy explore"],
      trigger: "100ms latency budget exceeded; need real-time features and incremental index updates",
    },
    {
      phase: "Phase 3 — Real-time personalization at scale",
      description:
        "Streaming feature pipeline (Flink) for session features. Incremental ANN index updates for new items. Multi-objective ranker (CTR + revenue + diversity). Contextual bandit for explore/exploit. Shadow scoring for skew detection. GPU inference for ranker.",
      components: ["Flink streaming features", "Incremental ANN", "Multi-objective ranker", "Contextual bandit", "GPU serving", "Shadow scoring"],
      trigger: "Model complexity exceeds CPU serving capacity; need GPU inference cluster",
    },
  ],
  operational: {
    slos: [
      { metric: "Recommendation API latency", target: "< 100ms p99", rationale: "Homepage blocks on recommendations — user-visible" },
      { metric: "Feature freshness (real-time)", target: "< 30s", rationale: "Session clicks must influence same-session recommendations" },
      { metric: "ANN index freshness", target: "< 24h", rationale: "New items appear in recommendations within 1 day" },
      { metric: "Recommendation CTR (online)", target: "> baseline +5%", rationale: "Must beat popularity baseline to justify ML complexity" },
    ],
    incidents: [
      {
        scenario: "Feature store outage — ranker returns default scores",
        detection: "Feature fetch error rate > 50%; recommendation quality drops; CTR alert",
        mitigation: "Fallback to two-tower retrieval-only (no ranker features); serve popularity baseline; page on-call; feature store has Redis replica failover",
      },
      {
        scenario: "ANN index corruption after bad model deploy",
        detection: "Recommendation diversity drops to zero; same items for all users; NDCG offline metric crashed",
        mitigation: "Rollback to previous index snapshot (S3 versioned); disable new model; serve popularity fallback; post-mortem on index validation gate",
      },
      {
        scenario: "Feedback loop — filter bubble detected",
        detection: "Category diversity in top-20 drops below 2; user cohort analysis shows narrowing preferences",
        mitigation: "Increase explore rate (10% → 20%); enable diversity re-ranker; inject serendipity candidates; schedule model retrain with diversity loss term",
      },
    ],
    costDrivers: [
      "ANN index storage: 10M items × 128-dim × 4 bytes ≈ 5 GB (modest)",
      "Feature store (Redis): 100M users × 50 features × 8 bytes ≈ 40 GB",
      "GPU inference for ranker: 500 candidates × 100 RPS = dominant compute cost",
      "Training pipeline (Spark/GPU): daily retrain ≈ $5-10K/run at this scale",
    ],
    multiRegion:
      "Recommendations are regional — user history and inventory differ by market. Per-region ANN index and feature store. Global model training on all data; regional fine-tuning optional. Cross-region: don't serve US recommendations to EU users (inventory/regulatory differences).",
  },
};
