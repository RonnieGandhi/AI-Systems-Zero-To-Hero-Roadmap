import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "31-distributed-worker-queue",
  targetLevel: "senior",
  sheetGuidance: {
      "arch25": "Cover end-to-end design, capacity math with derivations, and 2–3 domain trade-offs for Design a Distributed Worker Queue (RabbitMQ / SQS). Include API errors and failure modes.",
      "arch50": "Extend the Arch 25 answer with idempotency, queue/event design, and what breaks at 10× scale.",
      "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  preamble: {
    prompt: "Design Distributed Worker Queue (RabbitMQ / SQS).",
    clarifyingQuestions: [
      { question: "Which of these is highest priority: Partitioning & consumer groups, Exactly-once semantics, ISR replication?", why: "Forces scope negotiation — senior candidates trim before drawing boxes." },
      { question: "What scale should we design for — DAU, QPS, data volume?", why: "Drives every capacity decision; shows structured thinking." },
      { question: "What are the read vs write patterns on the critical path?", why: "Determines caching, DB choice, and replication topology." },
      { question: "What consistency and durability guarantees are required?", why: "Separates strong-consistency paths from eventual ones — a senior differentiator." },
    ],
    inScope: [
      "Partitioning & consumer groups",
      "Exactly-once semantics",
      "ISR replication",
      "Offset management",
      "Dead-letter queues",
      "Backpressure",
    ],
    outOfScope: [
      "Kafka broker log-segment / controller election internals",
      "Stream processing (Flink) — downstream consumer only",
      "Cross-service exactly-once distributed transactions",
    ],
    assumptions: [
      "Clarify scale (DAU, QPS, data volume) for distributed worker queue in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks",
    ],
  },
  probes: [
    {
      question: "How would you design Partitioning & consumer groups?",
      answer: "Partitioning & consumer groups: consumer group = cooperative partition assignment — each partition consumed by one member max for ordering. Rebalance on member join/leave (sticky assigner minimizes movement). Scale consumers up to partition count, not beyond.",
      level: "senior",
    },
    {
      question: "How would you design exactly-once semantics?",
      answer: "exactly-once semantics: true exactly-once end-to-end needs idempotent sinks + transactional offset commit (Kafka two-phase commit sink) or dedup table. At-least-once + idempotent writes is the pragmatic default. Define which side effects must be exactly-once (billing) vs can lag (analytics). Flink checkpoint + two-phase commit; Spark structured streaming uses WAL + idempotent foreachBatch.",
      level: "senior",
    },
    {
      question: "How would you design ISR replication?",
      answer: "ISR replication: ISR = replicas caught up within replica.lag.time.max.ms. Producer acks=all waits for ISR commit — durability vs latency. min.insync.replicas=2 prevents write to under-replicated partition. Unclean leader election tradeoff on recovery.",
      level: "senior",
    },
    {
      question: "How would you design offset management?",
      answer: "offset management: commit offset after successful process (at-least-once) or atomically with sink write (exactly-once). Auto-commit risky — crash between process and commit = duplicate or loss. Store offsets in __consumer_offsets or external store for EOS.",
      level: "staff",
    },
    {
      question: "How would you design dead-letter queues?",
      answer: "dead-letter queues: after N retries (3 typical), route poison message to DLQ topic. Alert on DLQ rate spike. Manual replay after fix — with dedup on consumer. DLQ retention longer than main topic for investigation.",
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
      description: "Monolith or minimal services proving core distributed worker queue flows. Optimize for shipping speed and correctness over scale.",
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
