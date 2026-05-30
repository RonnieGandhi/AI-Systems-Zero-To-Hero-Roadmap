import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "11-typeahead-autocomplete",
  targetLevel: "senior",
  sheetGuidance: {
    arch25:
      "Latency is everything — p99 <50ms. Nail trie + top-K per prefix, how prefix sharding works, and why you can't just query Elasticsearch. Show capacity math for query QPS vs index update rate.",
    arch50: "Add personalization (recent searches boost), fuzzy matching for typos, and multi-tenant isolation.",
    arch75: "Staff: sampling-based frequency estimation at scale, index rebuild without downtime, and adversarial query patterns.",
  },
  preamble: {
    prompt:
      "Design a typeahead/autocomplete system like Google Search suggestions or Amazon product search. As the user types, return the top 5-10 suggestions ranked by popularity within 50ms.",
    clarifyingQuestions: [
      {
        question: "What's the query volume and corpus size?",
        why: "10K QPS with 10M terms is trie-in-memory; 100K QPS with 1B terms needs sharded prefix index.",
      },
      {
        question: "Static corpus or dynamic (updates from user queries)?",
        why: "Dynamic requires streaming frequency updates — trie with mutable top-K is harder than rebuild-from-batch.",
      },
      {
        question: "Exact prefix match only, or fuzzy/typo tolerance?",
        why: "Fuzzy adds edit-distance computation — usually a separate spell-check path, not the hot trie lookup.",
      },
      {
        question: "Personalized suggestions or global top-K?",
        why: "Personalization adds user context to ranking — second lookup layer after prefix match.",
      },
    ],
    inScope: [
      "Prefix-based autocomplete with top-K results",
      "Trie or equivalent prefix index structure",
      "Frequency-based ranking with approximate updates",
      "Low-latency serving architecture (<50ms p99)",
      "Prefix sharding for horizontal scale",
    ],
    outOfScope: [
      "Full web search results (only suggestions)",
      "Natural language understanding / intent detection",
      "Multi-language morphology (stemming per language)",
      "Frontend UI implementation",
    ],
    assumptions: [
      "100K autocomplete QPS peak, 10K avg",
      "Corpus: 100M unique terms/phrases, avg 20 chars",
      "Top-K = 10 suggestions per prefix",
      "Index updates: 1M new query events/day for frequency refresh",
    ],
  },
  probes: [
    {
      question: "Trie + top-K per node — how does it work and what's stored?",
      answer:
        "Each trie node represents a character prefix. At each node, store top-10 (term, frequency) pairs — the highest-frequency completions from this prefix downward. Lookup 'appl' → traverse a→p→p→l → return node's top-10 list in O(prefix_length) = O(4). No DFS needed at query time. Storage cost: ~100M terms × avg depth 10 × 10 entries × 30 bytes ≈ 300 GB — too big for one machine. Mitigation: only store top-K at nodes where branch factor justifies it (prune nodes with <100 descendant terms). Precompute offline via batch job: sort all terms by frequency, insert into trie bottom-up, bubble top-K up at each node. Rebuild nightly; serve from immutable snapshot.",
      level: "senior",
    },
    {
      question: "How do you maintain top-K per prefix under streaming query updates?",
      answer:
        "Exact per-query trie update is too slow at 1M updates/day on 100M terms. Use approximate streaming: (1) query log → Kafka → Flink aggregates term frequencies in 5-min windows; (2) delta file of (term, new_count) pairs; (3) merge into trie via periodic batch (hourly micro-rebuild of affected subtrees). For near-real-time: Count-Min Sketch per prefix bucket estimates frequency without touching trie — used for trending detection. Space-Saving algorithm maintains approximate top-K stream per prefix in Redis (compact, ~1KB per active prefix). Trade-off: suggestions lag reality by 1 hour — acceptable for autocomplete (not trending topics). Exact counts only needed for top-1000 global terms.",
      level: "staff",
    },
    {
      question: "Prefix sharding — how do you split the trie across machines?",
      answer:
        "Shard by first 2-3 characters of prefix (256-4096 shards). 'ap' shard owns all prefixes starting with 'ap'. Each shard is a self-contained trie served by 2-3 replicas. Router: consistent hash on prefix → shard. 'apple' and 'application' live on same shard. Load imbalance: 's' and 't' shards are hot (more English words) — use 3-char sharding for high-frequency first chars or replicate hot shards 5×. Query path: client → API gateway → prefix router → shard lookup → return top-K. 100K QPS / 4096 shards ≈ 25 QPS/shard — trivial. Cross-shard only needed for fuzzy fallback (Levenshtein across shards) — avoid in hot path.",
      level: "senior",
    },
    {
      question: "Sampling at scale — how do you estimate term frequency without counting every query?",
      answer:
        "Reservoir sampling on query stream: sample 1 in 100 queries into Kafka compacted topic. Flink aggregates sampled counts, multiply by 100 for estimate. Error bound: ±5% at 1M samples — sufficient for ranking top-10 where #1 term has 1000× frequency of #10. For tail terms (freq <10/day): don't index — autocomplete shouldn't suggest rare terms. Bloom filter on indexed terms rejects unknown prefixes before trie lookup (saves shard hop). HLL (HyperLogLog) for unique query count per prefix — cheap cardinality for deciding whether to materialize a prefix node. Production: Google uses aggregated search logs with differential privacy noise; same principle at smaller scale.",
      level: "staff",
    },
    {
      question: "User types 'amzn' — how do you handle abbreviations and aliases?",
      answer:
        "Separate alias map (not trie-native): {'amzn': 'amazon', 'fb': 'facebook'} stored in Redis hash, checked before trie lookup. Populated manually + mined from query reformulation logs (user typed X, then selected Y → X is alias for Y). Alias lookup adds ~1ms. For product search: SKU and brand aliases indexed as separate trie entries pointing to same entity. Don't merge into trie structure — keep as pre-lookup normalization step. Synonym expansion ('laptop' → also search 'notebook') is a ranking boost, not prefix match change.",
      level: "senior",
    },
    {
      question: "Index rebuild without downtime — how?",
      answer:
        "Blue-green index deployment: build new trie snapshot on offline cluster (Spark job: 2-3 hours for 100M terms). Validate top-100 prefixes match expected results. Atomic swap: update router config to point to new shard endpoints. Old shards drain for 5 min (in-flight queries complete), then decommission. During rebuild, serve from old index — staleness up to 24h for frequency updates is fine. Incremental: for hourly updates, only rebuild affected subtrees (prefix 'cov' changed → rebuild 'cov' shard's subtree, not full trie). Version tag on each shard; router sends query with version hint; mismatched versions still serve (degrade, don't fail).",
      level: "staff",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — MVP (single trie in memory)",
      description:
        "Single server loads pre-built trie from batch job (nightly). Top-10 per node. Redis cache for hot prefixes ('a', 's', 't'). Serves 1K QPS.",
      components: ["In-memory trie", "Nightly batch builder", "Redis hot-prefix cache"],
      trigger: "Memory exceeds 64 GB; or QPS exceeds 10K on single host",
    },
    {
      phase: "Phase 2 — Sharded prefix index",
      description:
        "4096 shards by 2-char prefix, 3 replicas each. Prefix router with consistent hashing. Kafka + Flink for streaming frequency updates. Hourly micro-rebuild of dirty subtrees.",
      components: ["Sharded trie fleet", "Prefix router", "Kafka + Flink", "Blue-green deploy"],
      trigger: "Personalization required; or corpus grows to 1B terms",
    },
    {
      phase: "Phase 3 — Personalized + fuzzy",
      description:
        "Two-stage: global trie top-20 → personalized rerank using user's recent searches (Redis sorted set). Fuzzy fallback via separate edit-distance index (SymSpell, 1-edit neighbors precomputed). A/B test framework for ranking tweaks.",
      components: ["Personalization layer", "SymSpell fuzzy index", "A/B testing", "User history store"],
      trigger: "Multi-tenant SaaS (each customer own corpus); or sub-10ms p99 SLA",
    },
  ],
  operational: {
    slos: [
      { metric: "Autocomplete p99 latency", target: "< 50ms", rationale: "User types fast — lag feels broken" },
      { metric: "Autocomplete p50 latency", target: "< 10ms", rationale: "Most queries hit hot-prefix cache" },
      { metric: "Index freshness", target: "< 1 hour", rationale: "Frequency updates don't need real-time" },
      { metric: "Availability", target: "99.99%", rationale: "Autocomplete is on every search page — outage is visible" },
    ],
    incidents: [
      {
        scenario: "Hot prefix shard ('co' for COVID-related surge) overloaded",
        detection: "Shard 'co' p99 latency >200ms; CPU 95%; other shards normal",
        mitigation: "Emergency replicate 'co' shard to 10× replicas; enable CDN edge cache for top-100 'co*' prefixes; rate-limit autocomplete to 50 req/sec per IP as circuit breaker",
      },
      {
        scenario: "Bad batch index deploys offensive suggestions",
        detection: "User reports + automated blocklist scan flags terms in top-K",
        mitigation: "Instant rollback to previous index version (blue-green swap <30s); add terms to blocklist filter (post-trie lookup safety net); root cause: poisoned query log data in frequency aggregation",
      },
      {
        scenario: "Flink aggregation lag causes stale trending suggestions",
        detection: "Known trending term missing from autocomplete; Flink consumer lag >2 hours",
        mitigation: "Bypass Flink — inject trending terms via manual override API (Redis sorted set with TTL); scale Flink workers; accept 2h stale global index while override covers gap",
      },
    ],
    costDrivers: [
      "Trie shard fleet: 4096 shards × 3 replicas × 8 GB RAM ≈ 100 TB aggregate RAM (pruned trie)",
      "Kafka query log ingestion: 100K QPS × 50 bytes = 5 MB/sec — modest",
      "Batch rebuild compute: nightly Spark job, 500 executor-hours for 100M terms",
      "Personalization Redis: 300M users × 20 recent searches × 30 bytes ≈ 180 GB",
    ],
    multiRegion:
      "Trie index is read-only and replicated globally — same snapshot deployed to all regions. Query logs aggregated to single region for frequency updates (avoids double-counting). User personalization data stays regional. Prefix router directs to nearest shard replica via geo-DNS. Index deploy is global coordinated — all regions swap within 5-min window.",
  },
};
