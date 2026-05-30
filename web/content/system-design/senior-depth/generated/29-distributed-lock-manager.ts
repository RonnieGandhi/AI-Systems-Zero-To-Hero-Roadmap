import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "29-distributed-lock-manager",
  targetLevel: "senior",
  sheetGuidance: {
      "arch50": "Show domain depth beyond the baseline: async pipelines, consistency semantics, and operational SLOs.",
      "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  preamble: {
    prompt: "Design Distributed Lock Manager.",
    clarifyingQuestions: [
      { question: "Which of these is highest priority: Redlock algorithm, Fencing tokens, Lease-based locks?", why: "Forces scope negotiation — senior candidates trim before drawing boxes." },
      { question: "What scale should we design for — DAU, QPS, data volume?", why: "Drives every capacity decision; shows structured thinking." },
      { question: "What are the read vs write patterns on the critical path?", why: "Determines caching, DB choice, and replication topology." },
      { question: "What consistency and durability guarantees are required?", why: "Separates strong-consistency paths from eventual ones — a senior differentiator." },
    ],
    inScope: [
      "Redlock algorithm",
      "Fencing tokens",
      "Lease-based locks",
      "ZooKeeper vs etcd for coordination",
      "Lock contention & fairness",
      "Clock drift issues",
    ],
    outOfScope: [
      "Application business logic that acquires and releases locks",
      "Building ZooKeeper or etcd from scratch (use as coordination backends)",
      "Workflow / saga orchestration (#103) — locks are a primitive, not an orchestrator",
      "Multi-region active-active lock federation (unless staff asks)",
    ],
    assumptions: [
      "Distributed systems interview — prioritize correctness under partition/failure",
      "Clarify consistency vs availability trade-off before picking quorum sizes",
      "Team can run managed Kafka/etcd/RDS; focus on application semantics",
    ],
  },
  probes: [
    {
      question: "How would you design Redlock algorithm?",
      answer: "Redlock algorithm: acquire lock on N independent Redis masters with TTL; quorum = N/2+1. Contested — Martin Kleppmann critique: without fencing token, delayed holder can corrupt data. Prefer etcd/ZooKeeper for correctness-critical locks.",
      level: "senior",
    },
    {
      question: "How would you design fencing tokens?",
      answer: "fencing tokens: monotonic token issued with lock grant. Client passes token to storage layer; storage rejects writes with token ≤ last seen. Prevents stale lock holder from writing after TTL expiry. Essential with lease-based locks.",
      level: "senior",
    },
    {
      question: "How would you design lease-based locks?",
      answer: "lease-based locks: lock has TTL; holder must heartbeat to extend. If holder dies, lock auto-releases after TTL. Risk: GC pause exceeds TTL → split brain. Keep TTL > 3× p99 pause; use fencing token on resource access.",
      level: "senior",
    },
    {
      question: "How would you design ZooKeeper vs etcd for coordination?",
      answer: "ZooKeeper vs etcd for coordination: both provide ephemeral nodes + watches for lock recipes. etcd: gRPC, Raft, K8s native. ZooKeeper: znodes, mature Java ecosystem. Use for lock/coordination, not high-throughput data. Session timeout = lock TTL semantics.",
      level: "staff",
    },
    {
      question: "How would you design lock contention & fairness?",
      answer: "lock contention & fairness: exponential backoff + jitter on acquire failure. Fair queue (FIFO waiters) prevents starvation. Short critical sections — lock metadata not business logic. Metrics: lock wait time p99, hold time, contention rate.",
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
      description: "Monolith or minimal services proving core distributed lock manager flows. Optimize for shipping speed and correctness over scale.",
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
