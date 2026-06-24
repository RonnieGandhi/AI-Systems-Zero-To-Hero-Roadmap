import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "48-recommendation-system",
  targetLevel: "senior",
  sheetGuidance: {
      "arch25": "Cover end-to-end design, capacity math with derivations, and 2–3 domain trade-offs for Design a Recommendation System (Netflix / TikTok Style). Include API errors and failure modes.",
      "arch50": "Extend the Arch 25 answer with idempotency, queue/event design, and what breaks at 10× scale.",
      "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  preamble: {
    prompt: "Design Recommendation System (Netflix / TikTok Style).",
    clarifyingQuestions: [
      { question: "Which of these is highest priority: Two-tower model, Candidate generation (ANN search), Ranking stage?", why: "Forces scope negotiation — senior candidates trim before drawing boxes." },
      { question: "What scale should we design for — DAU, QPS, data volume?", why: "Drives every capacity decision; shows structured thinking." },
      { question: "What are the read vs write patterns on the critical path?", why: "Determines caching, DB choice, and replication topology." },
      { question: "What consistency and durability guarantees are required?", why: "Separates strong-consistency paths from eventual ones — a senior differentiator." },
    ],
    inScope: [
      "Two-tower model",
      "Candidate generation (ANN search)",
      "Ranking stage",
      "Feature store",
      "Cold start",
      "Exploration vs exploitation",
    ],
    outOfScope: [
      "GPU cluster training and hyperparameter tuning",
      "Content moderation of recommended items",
      "Ad auction / sponsored placement ranking",
    ],
    assumptions: [
      "Index staleness of minutes is acceptable unless real-time is stated",
      "Clarify query QPS vs index update rate early",
      "Managed search/stream stack (Elasticsearch, Kafka) is fine to propose",
    ],
  },
  probes: [
    {
      question: "How would you design Two-tower model?",
      answer: "Two-tower model: separate user and item encoders → dot product in embedding space for retrieval. Train with in-batch negatives. Inference: precompute item embeddings offline; user embedding online (<5ms). ANN index (FAISS/HNSW) for top-1K candidates.",
      level: "senior",
    },
    {
      question: "How would you design candidate generation (ANN search)?",
      answer: "candidate generation (ANN search): ANN (HNSW/IVF) retrieves top-1K from millions in <10ms. Recall@K tradeoff vs latency — tune ef_search. Refresh index on embedding model update. Fallback to popularity if ANN timeout.",
      level: "senior",
    },
    {
      question: "How would you design ranking stage?",
      answer: "ranking stage: heavy cross-encoder or GBDT on top-50 candidates only — budget 50–100ms. Features: user history, item stats, context. Log scores for offline replay. A/B test ranking model changes with guardrail metrics.",
      level: "senior",
    },
    {
      question: "How would you design feature store?",
      answer: "feature store: offline features in warehouse (batch); online serving layer (Redis/Dynamo) with <10ms lookup. Same feature definitions both paths — point-in-time correct joins for training. Version features; shadow new definitions before cutover.",
      level: "staff",
    },
    {
      question: "How would you design cold start?",
      answer: "cold start: new user → popularity + demographic defaults. New item → content features (category, tags) + explore slot. Separate cold-start model or ε-greedy boost. Measure separately — don't let cold-start noise hide ranking regressions.",
      level: "staff",
    },
    {
      question: "What is the first thing that breaks as traffic grows 10×?",
      answer: "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      level: "senior",
    }
  ],
  evolution: [
    {
      phase: "Phase 1: MVP (0 to 100K users)",
      description: "Monolith or minimal services proving core recommendation system flows. Optimize for shipping speed and correctness over scale.",
      components: ["Single region", "Primary DB + Redis cache", "Synchronous core path", "Basic monitoring"],
      trigger: "p99 latency exceeds SLO or DB CPU sustained above 70%",
    },
    {
      phase: "Phase 2: Growth (100K to 10M users)",
      description: "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      components: ["Read replicas or CQRS", "Message queue for async work", "CDN / edge caching", "Service-level SLOs"],
      trigger: "Hot keys, fan-out bottlenecks, or ops toil from manual scaling",
    },
    {
      phase: "Phase 3: Scale (10M+ users)",
      description: "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      components: ["Database sharding / partitioning", "Multi-region replication", "Auto-scaling + chaos testing", "Dedicated platform/SRE ownership"],
      trigger: "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable",
    },
  ],
  operational: {
    slos: [
      { metric: "Core user-facing availability", target: "99.95%", rationale: "Budget for planned maintenance + unplanned failures without user-visible outage." },
      { metric: "p99 latency (critical path)", target: "Problem-specific — state target early and tie to capacity math", rationale: "Interview credibility comes from connecting SLO to architecture choices." },
      { metric: "Error rate (5xx)", target: "< 0.1%", rationale: "Distinguishes transient blips from systemic failure requiring rollback." },
      { metric: "Data durability", target: "99.999999999% (11 nines) for committed writes", rationale: "Define which operations require fsync/quorum vs async replication." },
    ],
    incidents: [
      {
        scenario: "Primary database unavailable",
        detection: "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        mitigation: "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists",
      },
      {
        scenario: "Traffic spike (10× normal)",
        detection: "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        mitigation: "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations",
      },
      {
        scenario: "Bad deploy causing elevated errors",
        detection: "Canary metric regression, error budget burn, deployment correlation",
        mitigation: "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility",
      },
    ],
    costDrivers: [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off",
    ],
    multiRegion: "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly.",
  },
};
