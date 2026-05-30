import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "11-typeahead-autocomplete",
  targetLevel: "senior",
  sheetGuidance: {
      "arch25": "Cover end-to-end design, capacity math with derivations, and 2–3 domain trade-offs for Design Google Typeahead / Autocomplete. Include API errors and failure modes.",
      "arch50": "Extend the Arch 25 answer with idempotency, queue/event design, and what breaks at 10× scale.",
      "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  preamble: {
    prompt: "Design Design Google Typeahead / Autocomplete.",
    clarifyingQuestions: [
      { question: "Query QPS vs document corpus size vs index freshness SLA?", why: "Separates retrieval path from indexing pipeline design." },
      { question: "What scale should we design for — DAU, QPS, data volume?", why: "Drives every capacity decision; shows structured thinking." },
      { question: "What are the read vs write patterns on the critical path?", why: "Determines caching, DB choice, and replication topology." },
      { question: "What consistency and durability guarantees are required?", why: "Separates strong-consistency paths from eventual ones — a senior differentiator." },
    ],
    inScope: [
      "Trie with frequency",
      "Precomputed top-K per prefix",
      "Data collection pipeline",
      "Sampling for scale",
      "Prefix-based sharding",
      "Zookeeper for trie updates",
    ],
    outOfScope: [
      "Full web search result pages (suggestions only)",
      "Natural-language intent detection",
      "Per-language morphology and stemming",
    ],
    assumptions: [
      "Index staleness of minutes is acceptable unless real-time is stated",
      "Clarify query QPS vs index update rate early",
      "Managed search/stream stack (Elasticsearch, Kafka) is fine to propose",
    ],
  },
  probes: [
    {
      question: "How would you design Trie with frequency?",
      answer: "Trie with frequency: prefix trie or precomputed top-K per prefix in Redis (space vs compute). Collect queries via async pipeline; decay stale prefixes. Shard by first 2–3 chars. Return in <50ms p99 — cache hot prefixes aggressively. Personalization is optional second stage on top of global top-K.",
      level: "senior",
    },
    {
      question: "How would you design precomputed top-K per prefix?",
      answer: "precomputed top-K per prefix: prefix trie or precomputed top-K per prefix in Redis (space vs compute). Collect queries via async pipeline; decay stale prefixes. Shard by first 2–3 chars. Return in <50ms p99 — cache hot prefixes aggressively. Personalization is optional second stage on top of global top-K.",
      level: "senior",
    },
    {
      question: "How would you design data collection pipeline?",
      answer: "data collection pipeline: When designing data collection pipeline in typeahead autocomplete, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare data collection pipeline to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      level: "senior",
    },
    {
      question: "How would you design sampling for scale?",
      answer: "sampling for scale: inject trace_id/span_id at gateway (W3C Trace Context). Head sampling for volume control; tail sampling keeps errors and high-latency traces. Collector assembles spans by trace_id — buffer until root completes or 30s timeout. Store in columnar DB; index by service + duration. Never log PII in span tags.",
      level: "staff",
    },
    {
      question: "How would you design prefix-based sharding?",
      answer: "prefix-based sharding: prefix trie or precomputed top-K per prefix in Redis (space vs compute). Collect queries via async pipeline; decay stale prefixes. Shard by first 2–3 chars. Return in <50ms p99 — cache hot prefixes aggressively. Personalization is optional second stage on top of global top-K.",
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
      description: "Monolith or minimal services proving core typeahead autocomplete flows. Optimize for shipping speed and correctness over scale.",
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
