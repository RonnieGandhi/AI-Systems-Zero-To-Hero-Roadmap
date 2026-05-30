import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "101-search-ranking-learning-to-rank",
  targetLevel: "staff",
  sheetGuidance: {
    arch75:
      "ML systems design — expect multi-stage ranking pipeline, offline vs online metrics, and model deployment safety (shadow → interleaving → canary).",
    arch50: "Understand retrieval → ranking → re-ranking stages and why you can't run a cross-encoder on 10M docs.",
  },
  preamble: {
    prompt:
      "Design a search ranking system that takes a user query and returns the most relevant documents from billions of indexed pages. The system should improve over time using click feedback.",
    clarifyingQuestions: [
      {
        question: "What's the corpus size and query QPS?",
        why: "100K QPS with 100B docs drives ANN retrieval + two-stage ranking, not brute-force scoring.",
      },
      {
        question: "Offline metric vs online metric — which do we optimize?",
        why: "NDCG@10 offline; CTR@1 online. They can diverge — position bias in click data.",
      },
      {
        question: "Personalization required or global ranking?",
        why: "Personalization adds user feature store latency budget (~5ms) and cold-start complexity.",
      },
      {
        question: "Latency budget for full pipeline?",
        why: "200ms total: ~50ms retrieval, ~100ms ranking, ~50ms re-ranking + rendering.",
      },
    ],
    inScope: [
      "Multi-stage ranking (retrieval → coarse → fine → re-rank)",
      "Feature store for online inference",
      "Offline training with NDCG optimization",
      "Safe model deployment pipeline",
    ],
    outOfScope: [
      "Full index construction (covered in Search Engine #12)",
      "Crawling and document ingestion",
      "Ad auction / monetization ranking",
    ],
    assumptions: [
      "100K queries/sec, 100B indexed documents",
      "200ms p99 latency budget for full pipeline",
      "Daily model retraining; index updated hourly",
    ],
  },
  probes: [
    {
      question: "Why three ranking stages instead of one big model?",
      answer:
        "Candidate generation (retrieval): ANN on document embeddings → 10K candidates in 50ms. Coarse ranker (bi-encoder): score 10K in 30ms using pre-computed embeddings. Fine ranker (cross-encoder): score top 500 in 100ms — captures query-doc interactions but O(n) per query. Re-ranker: diversity, freshness, business rules on top 50. Single model on 100B docs is computationally impossible.",
      level: "staff",
    },
    {
      question: "How do you handle position bias in click data?",
      answer:
        "Clicks on position 1 aren't 10× more relevant — they're 10× more visible. De-bias with inverse propensity scoring (IPS): weight click by 1/P(click|position). Better: interleaving experiments (Team Draft) to compare rankers without position bias. Train on de-biased labels; validate with interleaving before A/B.",
      level: "staff",
    },
    {
      question: "LambdaMART vs neural ranker — trade-offs?",
      answer:
        "LambdaMART (GBDT): industry workhorse, directly optimizes NDCG via lambda gradients, interpretable feature importance, fast inference. Neural (Transformer cross-encoder): better relevance on complex queries, but 10× slower inference and needs GPU. Hybrid: LambdaMART for coarse, neural for fine re-rank on top 100. Staff answer: mention cost per query at scale.",
      level: "staff",
    },
    {
      question: "Model deploy causes NDCG regression — what happened?",
      answer:
        "Check: (1) feature skew — online features don't match training (feature store version mismatch); (2) data drift — query distribution shifted; (3) feedback loop — model amplifies existing bias. Mitigation: shadow mode before canary; holdout set with human judgments; automatic rollback on NDCG drop > 0.5% or latency p99 > 200ms.",
      level: "senior",
    },
    {
      question: "Cold start for new documents with no click history?",
      answer:
        "Content-based features only (BM25, embedding similarity, domain authority). Exploration slot: reserve 5% of top-10 for new docs with high content-quality score. Graduated to full ranking once 100+ impressions collected. Don't let exploration hurt head queries — apply only to tail queries.",
      level: "senior",
    },
    {
      question: "Feature store unavailable — what do you serve?",
      answer:
        "Fallback to BM25-only ranking (no personalization, no learned features). Pre-computed default feature vector for missing user features. Degrade fine ranker first (serve coarse only) before failing entirely. Alert: feature store p99 > 5ms burns error budget.",
      level: "staff",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — BM25 + manual rules",
      description: "Inverted index with BM25 scoring. Manual boosts for freshness and domain authority. No ML.",
      components: ["Elasticsearch", "BM25", "Manual boost rules"],
      trigger: "Relevance plateaus; product wants personalization",
    },
    {
      phase: "Phase 2 — Learning to Rank (LambdaMART)",
      description: "Feature extraction pipeline. Offline training on human judgments + click data. Two-stage: BM25 retrieval → LambdaMART on top 1000.",
      components: ["Feature pipeline", "LambdaMART", "Offline eval (NDCG@10)", "A/B testing framework"],
      trigger: "Latency budget exceeded at 1000 candidates; need ANN retrieval",
    },
    {
      phase: "Phase 3 — Neural + real-time features",
      description: "Two-tower bi-encoder for retrieval. Cross-encoder fine ranker. Online feature store (Redis). Shadow → interleaving → canary deploy pipeline.",
      components: ["Two-tower ANN", "Cross-encoder", "Feature store", "Interleaving experiments", "Auto-rollback"],
      trigger: "Query QPS exceeds 100K; need sub-200ms with personalization",
    },
  ],
  operational: {
    slos: [
      { metric: "Search p99 latency (full pipeline)", target: "< 200ms", rationale: "User abandonment spikes above 300ms" },
      { metric: "NDCG@10 (offline, weekly)", target: "> baseline + 0.5% per quarter", rationale: "Primary quality metric" },
      { metric: "Zero-result rate", target: "< 2%", rationale: "Spell correction + query expansion fallback" },
      { metric: "Feature store p99", target: "< 5ms", rationale: "Budget allocation within 200ms total" },
    ],
    incidents: [
      {
        scenario: "Ranking model serves irrelevant results after deploy",
        detection: "NDCG drop in shadow mode; CTR@1 drops 3% in canary",
        mitigation: "Automatic rollback within 60s; revert to previous model version; post-mortem on feature skew",
      },
      {
        scenario: "Index replica lag causes stale results",
        detection: "Freshness feature shows docs > 1 hour old in top 10",
        mitigation: "Route to caught-up replica; increase refresh frequency; boost freshness weight temporarily",
      },
      {
        scenario: "Adversarial SEO spam in top results",
        detection: "Spam score feature spike; user report rate increases",
        mitigation: "Emergency demotion rule; retrain with spam labels; manual review queue for flagged domains",
      },
    ],
    costDrivers: [
      "GPU inference for cross-encoder on top 500 candidates per query",
      "Feature store memory (user + doc embeddings at scale)",
      "Index storage: 100B docs × inverted index + embeddings",
    ],
    multiRegion:
      "Index replicated per region for latency. Feature store: user features follow user (global); doc features local to index shard. Model serving: same model version globally; deploy synchronized to prevent ranking inconsistency.",
  },
};
