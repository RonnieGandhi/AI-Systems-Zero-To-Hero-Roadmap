import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "21-food-delivery",
  targetLevel: "senior",
  sheetGuidance: {
      "arch50": "Show domain depth beyond the baseline: async pipelines, consistency semantics, and operational SLOs.",
      "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  preamble: {
    prompt: "Design Food Delivery Platform (DoorDash / Zomato).",
    clarifyingQuestions: [
      { question: "What city scale — concurrent trips, drivers, location update rate?", why: "Drives geo-index choice, matching QPS, and streaming ingestion throughput." },
      { question: "What scale should we design for — DAU, QPS, data volume?", why: "Drives every capacity decision; shows structured thinking." },
      { question: "What are the read vs write patterns on the critical path?", why: "Determines caching, DB choice, and replication topology." },
      { question: "What consistency and durability guarantees are required?", why: "Separates strong-consistency paths from eventual ones — a senior differentiator." },
    ],
    inScope: [
      "Three-sided marketplace (user, restaurant, driver)",
      "Order dispatch",
      "Real-time tracking",
      "Kitchen prep time estimation",
      "Batching orders",
    ],
    outOfScope: [
      "Full payment processing (#24)",
      "Turn-by-turn map rendering (#54)",
      "Driver/rider identity verification and background checks",
    ],
    assumptions: [
      "Single metro / region unless interviewer asks for multi-city",
      "Mobile clients with intermittent connectivity — server is source of truth",
      "Managed geo + messaging infra (Kafka, Redis, RDS) is acceptable",
    ],
  },
  probes: [
    {
      question: "How would you design Three-sided marketplace (user, restaurant, driver)?",
      answer: "Three-sided marketplace (user, restaurant, driver): When designing three-sided marketplace (user, restaurant, driver) in food delivery, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare three-sided marketplace (user, restaurant, driver) to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      level: "senior",
    },
    {
      question: "How would you design order dispatch?",
      answer: "order dispatch: When designing order dispatch in food delivery, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare order dispatch to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      level: "senior",
    },
    {
      question: "How would you design real-time tracking?",
      answer: "real-time tracking: When designing real-time tracking in food delivery, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare real-time tracking to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      level: "senior",
    },
    {
      question: "How would you design kitchen prep time estimation?",
      answer: "kitchen prep time estimation: When designing kitchen prep time estimation in food delivery, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare kitchen prep time estimation to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      level: "staff",
    },
    {
      question: "How would you design batching orders?",
      answer: "batching orders: When designing batching orders in food delivery, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare batching orders to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      level: "staff",
    },
    {
      question: "What is the first thing that breaks as traffic grows 10×?",
      answer: "Location update ingestion — write QPS to geo-index exceeds single-cell capacity; matching latency degrades. Fix: partition by H3 cell, batch location pings, scale matching service independently from ingestion.",
      level: "senior",
    }
  ],
  evolution: [
    {
      phase: "Phase 1: MVP (0 to 100K users)",
      description: "Monolith or minimal services proving core food delivery flows. Optimize for shipping speed and correctness over scale.",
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
