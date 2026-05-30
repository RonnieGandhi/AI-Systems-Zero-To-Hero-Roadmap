import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "06-news-feed-system",
  targetLevel: "senior",
  sheetGuidance: {
      "arch25": "Cover end-to-end design, capacity math with derivations, and 2–3 domain trade-offs for Design a News Feed System (Facebook / Instagram). Include API errors and failure modes.",
      "arch50": "Extend the Arch 25 answer with idempotency, queue/event design, and what breaks at 10× scale.",
      "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  preamble: {
    prompt: "Design News Feed System (Facebook / Instagram).",
    clarifyingQuestions: [
      { question: "Fan-out on write vs read vs hybrid? Any celebrity users?", why: "The defining trade-off for social feed architecture." },
      { question: "What scale should we design for — DAU, QPS, data volume?", why: "Drives every capacity decision; shows structured thinking." },
      { question: "What are the read vs write patterns on the critical path?", why: "Determines caching, DB choice, and replication topology." },
      { question: "What consistency and durability guarantees are required?", why: "Separates strong-consistency paths from eventual ones — a senior differentiator." },
    ],
    inScope: [
      "Fan-out on write vs read vs hybrid",
      "Celebrity problem",
      "Feed ranking with ML",
      "Precomputed timelines in Redis",
      "Sharding social graph",
      "Capacity estimation with shown math",
    ],
    outOfScope: [
      "Full ML ranking model training pipeline",
      "Direct messaging / chat (#07)",
      "Ad insertion and monetization",
    ],
    assumptions: [
      "Millions of DAU with heavy fan-out — clarify celebrity/hot-key cases early",
      "Eventual consistency acceptable for non-critical side effects (counts, notifications)",
      "WebSocket or push infrastructure available at the edge",
    ],
  },
  probes: [
    {
      question: "How would you design Fan-out on write vs read vs hybrid?",
      answer: "Fan-out on write vs read vs hybrid: fan-out on write precomputes timelines — fast reads, painful for celebrities (millions of writes per post). Fan-out on read is write-cheap, read-expensive. Hybrid: write fan-out for normal users (<10K followers), read merge for celebrities. Cache hot timelines in Redis; async worker for fan-out with retry.",
      level: "senior",
    },
    {
      question: "How would you design celebrity problem?",
      answer: "celebrity problem: fan-out on write precomputes timelines — fast reads, painful for celebrities (millions of writes per post). Fan-out on read is write-cheap, read-expensive. Hybrid: write fan-out for normal users (<10K followers), read merge for celebrities. Cache hot timelines in Redis; async worker for fan-out with retry.",
      level: "senior",
    },
    {
      question: "How would you design feed ranking with ML?",
      answer: "feed ranking with ML: When designing feed ranking with ml in news feed system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare feed ranking with ml to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      level: "senior",
    },
    {
      question: "How would you design precomputed timelines in Redis?",
      answer: "precomputed timelines in Redis: fan-out on write precomputes timelines — fast reads, painful for celebrities (millions of writes per post). Fan-out on read is write-cheap, read-expensive. Hybrid: write fan-out for normal users (<10K followers), read merge for celebrities. Cache hot timelines in Redis; async worker for fan-out with retry.",
      level: "staff",
    },
    {
      question: "How would you design sharding social graph?",
      answer: "sharding social graph: adjacency list sharded by followee (fan-out) or follower (timeline). Cache counts with reconciliation. Asymmetric follow vs mutual friend.",
      level: "staff",
    },
    {
      question: "What is the first thing that breaks as traffic grows 10×?",
      answer: "Fan-out write amplification for celebrities — one post becomes millions of timeline writes. Fix: hybrid fan-out (write for normal, read merge for celebrities), async workers with backpressure, and rate limits on publish.",
      level: "senior",
    }
  ],
  evolution: [
    {
      phase: "Phase 1: MVP (0 to 100K users)",
      description: "Monolith or minimal services proving core news feed system flows. Optimize for shipping speed and correctness over scale.",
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
