import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "51-social-graph-store",
  targetLevel: "senior",
  sheetGuidance: {
      "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  preamble: {
    prompt: "Design Social Graph Store.",
    clarifyingQuestions: [
      { question: "Which of these is highest priority: Graph DB vs adjacency list in relational, Fan-out queries (friends-of-friends), Graph partitioning (edge-cut vs vertex-cut)?", why: "Forces scope negotiation — senior candidates trim before drawing boxes." },
      { question: "What scale should we design for — DAU, QPS, data volume?", why: "Drives every capacity decision; shows structured thinking." },
      { question: "What are the read vs write patterns on the critical path?", why: "Determines caching, DB choice, and replication topology." },
      { question: "What consistency and durability guarantees are required?", why: "Separates strong-consistency paths from eventual ones — a senior differentiator." },
    ],
    inScope: [
      "Graph DB vs adjacency list in relational",
      "Fan-out queries (friends-of-friends)",
      "Graph partitioning (edge-cut vs vertex-cut)",
      "Bidirectional edges",
      "Capacity estimation with shown math",
    ],
    outOfScope: [
      "Detailed frontend/UI pixel implementation",
      "Org structure, staffing, and hiring plan",
    ],
    assumptions: [
      "Millions of DAU with heavy fan-out — clarify celebrity/hot-key cases early",
      "Eventual consistency acceptable for non-critical side effects (counts, notifications)",
      "WebSocket or push infrastructure available at the edge",
    ],
  },
  probes: [
    {
      question: "How would you design Graph DB vs adjacency list in relational?",
      answer: "Graph DB vs adjacency list in relational: When designing graph db vs adjacency list in relational in social graph store, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare graph db vs adjacency list in relational to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      level: "senior",
    },
    {
      question: "How would you design fan-out queries (friends-of-friends)?",
      answer: "fan-out queries (friends-of-friends): When designing fan-out queries (friends-of-friends) in social graph store, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare fan-out queries (friends-of-friends) to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      level: "senior",
    },
    {
      question: "How would you design graph partitioning (edge-cut vs vertex-cut)?",
      answer: "graph partitioning (edge-cut vs vertex-cut): When designing graph partitioning (edge-cut vs vertex-cut) in social graph store, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare graph partitioning (edge-cut vs vertex-cut) to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      level: "senior",
    },
    {
      question: "How would you design bidirectional edges?",
      answer: "bidirectional edges: When designing bidirectional edges in social graph store, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare bidirectional edges to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      level: "staff",
    },
    {
      question: "What is the first thing that breaks as traffic grows 10×?",
      answer: "Fan-out write amplification for celebrities — one post becomes millions of timeline writes. Fix: hybrid fan-out (write for normal, read merge for celebrities), async workers with backpressure, and rate limits on publish.",
      level: "senior",
    },
    {
      question: "How do you roll out a schema or API change without downtime?",
      answer: "Expand → dual-write/dual-read → backfill → contract. For social graph store: version APIs (v1/v2 parallel), feature-flag new paths, maintain backward compatibility for in-flight clients. Database: add nullable column first, backfill async, then enforce NOT NULL in phase 2. Rollback plan: flip flag off within 5 minutes.",
      level: "staff",
    }
  ],
  evolution: [
    {
      phase: "Phase 1: MVP (0 to 100K users)",
      description: "Monolith or minimal services proving core social graph store flows. Optimize for shipping speed and correctness over scale.",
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
