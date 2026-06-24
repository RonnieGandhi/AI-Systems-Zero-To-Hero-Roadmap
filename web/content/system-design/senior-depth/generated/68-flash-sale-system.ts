import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "68-flash-sale-system",
  targetLevel: "senior",
  sheetGuidance: {
      "arch50": "Show domain depth beyond the baseline: async pipelines, consistency semantics, and operational SLOs.",
      "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  preamble: {
    prompt: "Design Flash Sale System.",
    clarifyingQuestions: [
      { question: "Which of these is highest priority: Inventory pre-warming, Request queuing, Atomic decrement?", why: "Forces scope negotiation — senior candidates trim before drawing boxes." },
      { question: "What scale should we design for — DAU, QPS, data volume?", why: "Drives every capacity decision; shows structured thinking." },
      { question: "What are the read vs write patterns on the critical path?", why: "Determines caching, DB choice, and replication topology." },
      { question: "What consistency and durability guarantees are required?", why: "Separates strong-consistency paths from eventual ones — a senior differentiator." },
    ],
    inScope: [
      "Inventory pre-warming",
      "Request queuing",
      "Atomic decrement",
      "Fairness under extreme write contention",
      "Graceful degradation",
      "Capacity estimation with shown math",
    ],
    outOfScope: [
      "Recommendation engine (#48)",
      "Review/rating system (#70)",
      "Warehouse management (WMS) internals",
    ],
    assumptions: [
      "Clarify scale (DAU, QPS, data volume) for flash sale system in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks",
    ],
  },
  probes: [
    {
      question: "How would you design Inventory pre-warming?",
      answer: "Inventory pre-warming: When designing inventory pre-warming in flash sale system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare inventory pre-warming to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      level: "senior",
    },
    {
      question: "How would you design request queuing?",
      answer: "request queuing: When designing request queuing in flash sale system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare request queuing to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      level: "senior",
    },
    {
      question: "How would you design atomic decrement?",
      answer: "atomic decrement: When designing atomic decrement in flash sale system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare atomic decrement to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      level: "senior",
    },
    {
      question: "How would you design fairness under extreme write contention?",
      answer: "fairness under extreme write contention: When designing fairness under extreme write contention in flash sale system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare fairness under extreme write contention to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      level: "staff",
    },
    {
      question: "How would you design graceful degradation?",
      answer: "graceful degradation: When designing graceful degradation in flash sale system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare graceful degradation to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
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
      description: "Monolith or minimal services proving core flash sale system flows. Optimize for shipping speed and correctness over scale.",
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
