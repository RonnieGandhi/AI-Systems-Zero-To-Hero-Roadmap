import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "12-search-engine",
  targetLevel: "senior",
  sheetGuidance: {
      "arch25": "Cover end-to-end design, capacity math with derivations, and 2–3 domain trade-offs for Design a Search Engine (Google). Include API errors and failure modes.",
      "arch50": "Extend the Arch 25 answer with idempotency, queue/event design, and what breaks at 10× scale.",
      "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  preamble: {
    prompt: "Design Search Engine (Google).",
    clarifyingQuestions: [
      { question: "Query QPS vs document corpus size vs index freshness SLA?", why: "Separates retrieval path from indexing pipeline design." },
      { question: "What scale should we design for — DAU, QPS, data volume?", why: "Drives every capacity decision; shows structured thinking." },
      { question: "What are the read vs write patterns on the critical path?", why: "Determines caching, DB choice, and replication topology." },
      { question: "What consistency and durability guarantees are required?", why: "Separates strong-consistency paths from eventual ones — a senior differentiator." },
    ],
    inScope: [
      "Inverted index construction",
      "TF-IDF / BM25 scoring",
      "Index sharding & replication",
      "Query parsing & spell correction",
      "Ranking pipeline (retrieval → re-ranking)",
      "Snippet generation",
    ],
    outOfScope: [
      "Web crawler and ingestion pipeline (#13)",
      "Ad auction and sponsored results",
      "Full PageRank iterative cluster computation",
    ],
    assumptions: [
      "Index staleness of minutes is acceptable unless real-time is stated",
      "Clarify query QPS vs index update rate early",
      "Managed search/stream stack (Elasticsearch, Kafka) is fine to propose",
    ],
  },
  probes: [
    {
      question: "How would you design Inverted index construction?",
      answer: "Inverted index construction: pipeline = retrieve (postings list) → score (BM25) → re-rank (ML, top-1K only). Shard index by term or document ID; replicate hot shards. Spell correction via edit distance on query + bigram index. Snippets from offset maps in the index. Staleness of minutes OK for web search; seconds for typeahead.",
      level: "senior",
    },
    {
      question: "How would you design TF-IDF / BM25 scoring?",
      answer: "TF-IDF / BM25 scoring: BM25 replaces TF-IDF — saturates term frequency, normalizes by doc length. Parameters k1=1.2, b=0.75 typical. IDF from corpus stats refreshed nightly. Score = sum over query terms; no ML needed for baseline.",
      level: "senior",
    },
    {
      question: "How would you design index sharding & replication?",
      answer: "index sharding & replication: shard by term hash (each shard owns subset of vocabulary) or document ID range. Replicate hot shards 3×. Scatter-gather query fans out to all shards, merge top-K. Rebalance when shard size skew >2×.",
      level: "senior",
    },
    {
      question: "How would you design query parsing & spell correction?",
      answer: "query parsing & spell correction: edit distance (Levenshtein ≤2) against dictionary + query log bigrams. Candidate generation from prefix trie. Personalization optional. Cache top corrections. Run async if p99 budget tight — show \"Did you mean?\" below results.",
      level: "staff",
    },
    {
      question: "How would you design ranking pipeline (retrieval → re-ranking)?",
      answer: "ranking pipeline (retrieval → re-ranking): pipeline = retrieve (postings list) → score (BM25) → re-rank (ML, top-1K only). Shard index by term or document ID; replicate hot shards. Spell correction via edit distance on query + bigram index. Snippets from offset maps in the index. Staleness of minutes OK for web search; seconds for typeahead.",
      level: "staff",
    },
    {
      question: "What is the first thing that breaks as traffic grows 10×?",
      answer: "Index freshness vs query QPS — merge and segment I/O cannot keep up; tail latency on popular queries. Fix: shard index, separate hot tier, async refresh pipeline, and query cache for head terms.",
      level: "senior",
    }
  ],
  evolution: [
    {
      phase: "Phase 1: MVP (0 to 100K users)",
      description: "Monolith or minimal services proving core search engine flows. Optimize for shipping speed and correctness over scale.",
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
