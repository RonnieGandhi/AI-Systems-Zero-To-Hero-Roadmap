import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "33-distributed-tracing",
  targetLevel: "senior",
  sheetGuidance: {
      "arch25": "Cover end-to-end design, capacity math with derivations, and 2–3 domain trade-offs for Design a Distributed Tracing System (like Jaeger / Zipkin). Include API errors and failure modes.",
      "arch50": "Extend the Arch 25 answer with idempotency, queue/event design, and what breaks at 10× scale.",
      "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  preamble: {
    prompt: "Design Distributed Tracing System (like Jaeger / Zipkin).",
    clarifyingQuestions: [
      { question: "Which of these is highest priority: Span propagation (context injection), Sampling strategies (head vs tail), Trace assembly from distributed spans?", why: "Forces scope negotiation — senior candidates trim before drawing boxes." },
      { question: "What scale should we design for — DAU, QPS, data volume?", why: "Drives every capacity decision; shows structured thinking." },
      { question: "What are the read vs write patterns on the critical path?", why: "Determines caching, DB choice, and replication topology." },
      { question: "What consistency and durability guarantees are required?", why: "Separates strong-consistency paths from eventual ones — a senior differentiator." },
    ],
    inScope: [
      "Span propagation (context injection)",
      "Sampling strategies (head vs tail)",
      "Trace assembly from distributed spans",
      "Storage in columnar DBs",
      "Trace ID correlation",
      "Capacity estimation with shown math",
    ],
    outOfScope: [
      "Full APM agent bytecode instrumentation",
      "Metrics and centralized logging (integration points only)",
      "ML-based anomaly detection on trace data",
    ],
    assumptions: [
      "Distributed systems interview — prioritize correctness under partition/failure",
      "Clarify consistency vs availability trade-off before picking quorum sizes",
      "Team can run managed Kafka/etcd/RDS; focus on application semantics",
    ],
  },
  probes: [
    {
      question: "How would you design Span propagation (context injection)?",
      answer: "Span propagation (context injection): inject trace_id/span_id at gateway (W3C Trace Context). Head sampling for volume control; tail sampling keeps errors and high-latency traces. Collector assembles spans by trace_id — buffer until root completes or 30s timeout. Store in columnar DB; index by service + duration. Never log PII in span tags.",
      level: "senior",
    },
    {
      question: "How would you design sampling strategies (head vs tail)?",
      answer: "sampling strategies (head vs tail): inject trace_id/span_id at gateway (W3C Trace Context). Head sampling for volume control; tail sampling keeps errors and high-latency traces. Collector assembles spans by trace_id — buffer until root completes or 30s timeout. Store in columnar DB; index by service + duration. Never log PII in span tags.",
      level: "senior",
    },
    {
      question: "How would you design trace assembly from distributed spans?",
      answer: "trace assembly from distributed spans: inject trace_id/span_id at gateway (W3C Trace Context). Head sampling for volume control; tail sampling keeps errors and high-latency traces. Collector assembles spans by trace_id — buffer until root completes or 30s timeout. Store in columnar DB; index by service + duration. Never log PII in span tags.",
      level: "senior",
    },
    {
      question: "How would you design storage in columnar DBs?",
      answer: "storage in columnar DBs: When designing storage in columnar dbs in distributed tracing, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare storage in columnar dbs to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      level: "staff",
    },
    {
      question: "How would you design trace ID correlation?",
      answer: "trace ID correlation: When designing trace id correlation in distributed tracing, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare trace id correlation to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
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
      description: "Monolith or minimal services proving core distributed tracing flows. Optimize for shipping speed and correctness over scale.",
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
