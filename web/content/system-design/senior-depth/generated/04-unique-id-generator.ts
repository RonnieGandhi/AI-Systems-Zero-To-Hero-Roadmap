import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "04-unique-id-generator",
  targetLevel: "senior",
  sheetGuidance: {
      "arch25": "Cover end-to-end design, capacity math with derivations, and 2–3 domain trade-offs for Design a Unique ID Generator (Twitter Snowflake). Include API errors and failure modes.",
      "arch50": "Extend the Arch 25 answer with idempotency, queue/event design, and what breaks at 10× scale.",
      "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  preamble: {
    prompt: "Design Unique ID Generator (Twitter Snowflake).",
    clarifyingQuestions: [
      { question: "Which of these is highest priority: Snowflake ID, UUID trade-offs, Clock skew handling?", why: "Forces scope negotiation — senior candidates trim before drawing boxes." },
      { question: "What scale should we design for — DAU, QPS, data volume?", why: "Drives every capacity decision; shows structured thinking." },
      { question: "What are the read vs write patterns on the critical path?", why: "Determines caching, DB choice, and replication topology." },
      { question: "What consistency and durability guarantees are required?", why: "Separates strong-consistency paths from eventual ones — a senior differentiator." },
    ],
    inScope: [
      "Snowflake ID",
      "UUID trade-offs",
      "Clock skew handling",
      "Database ticket servers",
      "K-sortable IDs",
      "Tiny problem but the depth of clock reasoning catches people",
    ],
    outOfScope: [
      "Two-phase commit transaction IDs across services",
      "Human-readable short codes (URL shortener problem)",
      "Blockchain-style global consensus per ID",
    ],
    assumptions: [
      "Clarify scale (DAU, QPS, data volume) for unique id generator in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks",
    ],
  },
  probes: [
    {
      question: "How would you design Snowflake ID?",
      answer: "Snowflake ID: 64-bit: timestamp (41) + datacenter (5) + worker (5) + sequence (12). ~4096 IDs/ms per machine, k-sortable for B-tree locality. NTP sync required; on clock regression, wait until caught up or borrow bits from sequence.",
      level: "senior",
    },
    {
      question: "How would you design UUID trade-offs?",
      answer: "UUID trade-offs: UUID v4 = 122 random bits — no coordination, but random insert kills DB index locality (page splits). UUID v7 time-ordered is middle ground. Use UUID when global uniqueness without ordering is fine; Snowflake when sortable IDs matter.",
      level: "senior",
    },
    {
      question: "How would you design clock skew handling?",
      answer: "clock skew handling: Snowflake breaks if machine clock goes backward — IDs collide or sort wrong. Fix: wait until NTP catches up, or use logical epoch leap (skip timestamp bits). Monitor clock drift alert >500ms. Never rely on wall clock alone for distributed ordering.",
      level: "senior",
    },
    {
      question: "How would you design database ticket servers?",
      answer: "database ticket servers: DB allocates blocks (Hi/Lo): fetch block of 1000 IDs in one transaction, hand out from memory. Simple but DB is SPOF and bottleneck at high QPS. Batch size tunes DB round-trips vs waste on crash. Alternative: Snowflake removes DB from hot path.",
      level: "staff",
    },
    {
      question: "How would you design k-sortable IDs?",
      answer: "k-sortable IDs: k-sortable = IDs roughly ordered by creation time — great for range scans and sharding by time. Snowflake/UUID v7/Twitter ID all k-sortable. Enables \"give me IDs after T\" without secondary index on created_at.",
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
      description: "Monolith or minimal services proving core unique id generator flows. Optimize for shipping speed and correctness over scale.",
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
