import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "24-payment-gateway",
  targetLevel: "senior",
  sheetGuidance: {
      "arch25": "Cover end-to-end design, capacity math with derivations, and 2–3 domain trade-offs for Design a Payment Gateway (Handling ACID Transactions). Include API errors and failure modes.",
      "arch50": "Extend the Arch 25 answer with idempotency, queue/event design, and what breaks at 10× scale.",
      "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  preamble: {
    prompt: "Design Payment Gateway (Handling ACID Transactions).",
    clarifyingQuestions: [
      { question: "Authorize-only vs capture later? Refunds and chargebacks in scope?", why: "Sets idempotency, ledger, and reconciliation boundaries." },
      { question: "What scale should we design for — DAU, QPS, data volume?", why: "Drives every capacity decision; shows structured thinking." },
      { question: "What are the read vs write patterns on the critical path?", why: "Determines caching, DB choice, and replication topology." },
      { question: "What consistency and durability guarantees are required?", why: "Separates strong-consistency paths from eventual ones — a senior differentiator." },
    ],
    inScope: [
      "Idempotency keys",
      "Two-phase payment (authorize → capture)",
      "PSP integration",
      "Reconciliation",
      "Ledger design",
      "PCI compliance",
    ],
    outOfScope: [
      "Fraud ML model training (#75) — rules engine is enough unless asked",
      "Merchant onboarding / KYC workflows",
      "Building a PSP or bank from scratch",
    ],
    assumptions: [
      "Strong consistency required on money/inventory paths — clarify idempotency early",
      "External PSP or bank APIs exist; design integration boundaries only",
      "99.99% availability target for the commit/authorize path",
    ],
  },
  probes: [
    {
      question: "How would you design Idempotency keys?",
      answer: "Idempotency keys: client sends idempotency_key header on every mutating request. Store (merchant_id, key) → response hash in Redis/DB with 24h TTL. On duplicate, return cached response without re-calling PSP. Key must be client-generated UUID — server cannot infer intent on retry after timeout.",
      level: "senior",
    },
    {
      question: "How would you design two-phase payment (authorize → capture)?",
      answer: "two-phase payment (authorize → capture): authorize holds funds without capture; capture settles later (ship event). Separate auth_id and capture_id in ledger. Never capture more than authorized. Partial capture for split shipments. Timeout uncaptured auth (7 days typical) — auto-void job.",
      level: "senior",
    },
    {
      question: "How would you design PSP integration?",
      answer: "PSP integration: abstract PSP behind adapter interface (Stripe/Adyen swap). Webhooks for async outcomes — verify HMAC signature. Treat HTTP timeout as UNKNOWN, not failure — reconcile via webhook or polling. Circuit breaker per PSP; fallback routing for multi-PSP.",
      level: "senior",
    },
    {
      question: "How would you design reconciliation?",
      answer: "reconciliation: nightly batch compares internal ledger to PSP settlement files. Flag mismatches (missing capture, duplicate refund). Idempotent reconciliation job keyed by settlement_date. Human queue for amount deltas > threshold. Never auto-adjust without audit trail.",
      level: "staff",
    },
    {
      question: "How would you design ledger design?",
      answer: "ledger design: append-only double-entry — every debit has matching credit. Balance = SUM(entries), never updated in place. Partition by merchant_id. Immutable audit log for regulators. Snapshot balances periodically for fast reads.",
      level: "staff",
    },
    {
      question: "What is the first thing that breaks as traffic grows 10×?",
      answer: "Database connection pool exhaustion and lock contention on hot inventory rows — p99 latency spikes cause timeout retries that make it worse. Fix: queue writes, partition ledger, shorten transactions, idempotent retries with dedup.",
      level: "senior",
    }
  ],
  evolution: [
    {
      phase: "Phase 1: MVP (0 to 100K users)",
      description: "Monolith or minimal services proving core payment gateway flows. Optimize for shipping speed and correctness over scale.",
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
