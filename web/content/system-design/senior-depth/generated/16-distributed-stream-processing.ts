import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "16-distributed-stream-processing",
  targetLevel: "senior",
  sheetGuidance: {
      "arch50": "Show domain depth beyond the baseline: async pipelines, consistency semantics, and operational SLOs.",
      "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  preamble: {
    prompt: "Design Distributed Stream Processing System (Apache Flink).",
    clarifyingQuestions: [
      { question: "Which of these is highest priority: Windowing (tumbling, sliding, session), Watermarks & late data, Exactly-once in Flink/Spark?", why: "Forces scope negotiation — senior candidates trim before drawing boxes." },
      { question: "What scale should we design for — DAU, QPS, data volume?", why: "Drives every capacity decision; shows structured thinking." },
      { question: "What are the read vs write patterns on the critical path?", why: "Determines caching, DB choice, and replication topology." },
      { question: "What consistency and durability guarantees are required?", why: "Separates strong-consistency paths from eventual ones — a senior differentiator." },
    ],
    inScope: [
      "Windowing (tumbling, sliding, session)",
      "Watermarks & late data",
      "Exactly-once in Flink/Spark",
      "Stateful operators",
      "Checkpointing",
      "Capacity estimation with shown math",
    ],
    outOfScope: [
      "Batch ETL warehouse design (Spark offline)",
      "Exactly-once Kafka broker internals",
      "ML feature store (#99) unless ranking is in scope",
    ],
    assumptions: [
      "Clarify scale (DAU, QPS, data volume) for distributed stream processing in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks",
    ],
  },
  probes: [
    {
      question: "How would you design Windowing (tumbling, sliding, session)?",
      answer: "Windowing (tumbling, sliding, session): use event-time windows keyed by user/session ID. Tumbling = fixed non-overlapping buckets (e.g. 1 min); sliding = overlapping with slide interval for moving averages; session = gap-based (e.g. 30s inactivity closes window). Store aggregates in RocksDB keyed state; emit on watermark crossing window end. Allow 1–5 min lateness via allowedLateness + side output for corrections.",
      level: "senior",
    },
    {
      question: "How would you design watermarks & late data?",
      answer: "watermarks & late data: watermarks bound event-time progress — per partition monotonic, merged upstream as the minimum. When watermark ≥ windowEnd, fire the window result. Late events: drop (strict SLA), route to side output, or update if within allowedLateness (trades accuracy for state retention cost). Idle sources need periodic watermark advancement to unblock downstream windows.",
      level: "senior",
    },
    {
      question: "How would you design exactly-once in Flink/Spark?",
      answer: "exactly-once in Flink/Spark: true exactly-once end-to-end needs idempotent sinks + transactional offset commit (Kafka two-phase commit sink) or dedup table. At-least-once + idempotent writes is the pragmatic default. Define which side effects must be exactly-once (billing) vs can lag (analytics). Flink checkpoint + two-phase commit; Spark structured streaming uses WAL + idempotent foreachBatch.",
      level: "senior",
    },
    {
      question: "How would you design stateful operators?",
      answer: "stateful operators: partition state by key so each subtask owns disjoint keys (Kafka partition affinity). Use embedded RocksDB for large state; heap for small counters. On rescale, state redistributes via savepoint restore. Watch state size growth — TTL on windows, incremental cleanup on timer. Avoid unbounded ListState without compaction.",
      level: "staff",
    },
    {
      question: "How would you design checkpointing?",
      answer: "checkpointing: inject aligned barriers through the DAG; when all operators ack, snapshot keyed state + input offsets atomically. On failure, restart from last completed checkpoint — replay from Kafka offset with idempotent sinks. Savepoints enable code upgrades with state schema migration. Size checkpoints to remote storage (S3); tune interval vs recovery time (30s–5min typical).",
      level: "staff",
    },
    {
      question: "What is the first thing that breaks as traffic grows 10×?",
      answer: "Consumer lag and state backend size — partition skew leaves hot keys processing 10× events while others idle. Checkpoint duration exceeds interval, so recovery never catches up. Fix: rebalance partitions, increase parallelism on hot operators, tune RocksDB compaction, and alert on lag p99 before SLO breach.",
      level: "senior",
    }
  ],
  evolution: [
    {
      phase: "Phase 1: MVP (0 to 100K users)",
      description: "Monolith or minimal services proving core distributed stream processing flows. Optimize for shipping speed and correctness over scale.",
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
