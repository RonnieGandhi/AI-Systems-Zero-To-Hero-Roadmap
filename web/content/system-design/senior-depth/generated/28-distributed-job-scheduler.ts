import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "28-distributed-job-scheduler",
  targetLevel: "senior",
  sheetGuidance: {
      "arch25": "Cover end-to-end design, capacity math with derivations, and 2–3 domain trade-offs for Design a Distributed Job Scheduler (Quartz / Airflow). Include API errors and failure modes.",
      "arch50": "Extend the Arch 25 answer with idempotency, queue/event design, and what breaks at 10× scale.",
      "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  preamble: {
    prompt: "Design Distributed Job Scheduler (Quartz / Airflow).",
    clarifyingQuestions: [
      { question: "Which of these is highest priority: Exactly-once execution, Task deduplication, Priority scheduling?", why: "Forces scope negotiation — senior candidates trim before drawing boxes." },
      { question: "What scale should we design for — DAU, QPS, data volume?", why: "Drives every capacity decision; shows structured thinking." },
      { question: "What are the read vs write patterns on the critical path?", why: "Determines caching, DB choice, and replication topology." },
      { question: "What consistency and durability guarantees are required?", why: "Separates strong-consistency paths from eventual ones — a senior differentiator." },
    ],
    inScope: [
      "Exactly-once execution",
      "Task deduplication",
      "Priority scheduling",
      "Cron expression parsing",
      "Fault-tolerant task pickup with distributed locks",
      "Capacity estimation with shown math",
    ],
    outOfScope: [
      "Full workflow engine with sagas and compensation (#103)",
      "Container orchestrator design (Kubernetes handles that layer)",
      "Real-time streaming job processing (#16)",
    ],
    assumptions: [
      "Distributed systems interview — prioritize correctness under partition/failure",
      "Clarify consistency vs availability trade-off before picking quorum sizes",
      "Team can run managed Kafka/etcd/RDS; focus on application semantics",
    ],
  },
  probes: [
    {
      question: "How would you design Exactly-once execution?",
      answer: "Exactly-once execution: true exactly-once end-to-end needs idempotent sinks + transactional offset commit (Kafka two-phase commit sink) or dedup table. At-least-once + idempotent writes is the pragmatic default. Define which side effects must be exactly-once (billing) vs can lag (analytics). Flink checkpoint + two-phase commit; Spark structured streaming uses WAL + idempotent foreachBatch.",
      level: "senior",
    },
    {
      question: "How would you design task deduplication?",
      answer: "task deduplication: chunk files (4MB) with content hash — dedup identical blocks across users. Delta sync: rsync-style rolling hash for changed chunks only. Conflict: last-writer-wins vs version vectors for multi-device edit. Metadata in SQL; blobs in object store. Notify changes via long-poll or WebSocket.",
      level: "senior",
    },
    {
      question: "How would you design priority scheduling?",
      answer: "priority scheduling: When designing priority scheduling in distributed job scheduler, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare priority scheduling to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      level: "senior",
    },
    {
      question: "How would you design cron expression parsing?",
      answer: "cron expression parsing: bucket scheduled time in Redis ZSET; workers atomic ZREM claim. Exactly-once execution = idempotent task handler + dedup key (task_id + run_date). DAG deps via counter (decrement when upstream completes). Missed fire: misfire policy (skip vs catch-up). Leader election for scheduler singleton.",
      level: "staff",
    },
    {
      question: "How would you design fault-tolerant task pickup with distributed locks?",
      answer: "fault-tolerant task pickup with distributed locks: When designing fault-tolerant task pickup with distributed locks in distributed job scheduler, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare fault-tolerant task pickup with distributed locks to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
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
      description: "Monolith or minimal services proving core distributed job scheduler flows. Optimize for shipping speed and correctness over scale.",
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
