import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "02-api-rate-limiter",
  targetLevel: "senior",
  sheetGuidance: {
      "arch25": "Cover end-to-end design, capacity math with derivations, and 2–3 domain trade-offs for Design an API Rate Limiter. Include API errors and failure modes.",
      "arch50": "Extend the Arch 25 answer with idempotency, queue/event design, and what breaks at 10× scale.",
      "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  preamble: {
    prompt: "Design API Rate Limiter.",
    clarifyingQuestions: [
      { question: "Which of these is highest priority: Token bucket vs sliding window log vs sliding window counter, Distributed rate limiting with Redis + Lua, Race conditions in `GET-then-SET`?", why: "Forces scope negotiation — senior candidates trim before drawing boxes." },
      { question: "What scale should we design for — DAU, QPS, data volume?", why: "Drives every capacity decision; shows structured thinking." },
      { question: "What are the read vs write patterns on the critical path?", why: "Determines caching, DB choice, and replication topology." },
      { question: "What consistency and durability guarantees are required?", why: "Separates strong-consistency paths from eventual ones — a senior differentiator." },
    ],
    inScope: [
      "Token bucket vs sliding window log vs sliding window counter",
      "Distributed rate limiting with Redis + Lua",
      "Race conditions in `GET-then-SET`",
      "Rate limiting at API gateway vs application layer",
      "Capacity estimation with shown math",
    ],
    outOfScope: [
      "WAF / volumetric DDoS mitigation (assume L3/L4 handled elsewhere)",
      "Billing metering for usage-based pricing",
      "OAuth / identity platform design (#76)",
    ],
    assumptions: [
      "Clarify scale (DAU, QPS, data volume) for api rate limiter in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks",
    ],
  },
  probes: [
    {
      question: "How would you handle Token bucket vs sliding window log vs sliding window counter?",
      answer: "Token bucket vs sliding window log vs sliding window counter: use event-time windows keyed by user/session ID. Tumbling = fixed non-overlapping buckets (e.g. 1 min); sliding = overlapping with slide interval for moving averages; session = gap-based (e.g. 30s inactivity closes window). Store aggregates in RocksDB keyed state; emit on watermark crossing window end. Allow 1–5 min lateness via allowedLateness + side output for corrections.",
      level: "senior",
    },
    {
      question: "How would you design distributed rate limiting with Redis + Lua?",
      answer: "distributed rate limiting with Redis + Lua: token bucket allows controlled bursts; sliding window log is precise but memory-heavy; sliding window counter is the Redis Lua sweet spot. Enforce at gateway (coarse) + service (weighted per endpoint). Return 429 with Retry-After. Shard counters by user_id; prefetch local tokens for hot keys to reduce Redis QPS.",
      level: "senior",
    },
    {
      question: "How would you design race conditions in `GET-then-SET`?",
      answer: "race conditions in `GET-then-SET`: When designing race conditions in `get-then-set` in api rate limiter, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare race conditions in `get-then-set` to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      level: "senior",
    },
    {
      question: "How would you design rate limiting at API gateway vs application layer?",
      answer: "rate limiting at API gateway vs application layer: token bucket allows controlled bursts; sliding window log is precise but memory-heavy; sliding window counter is the Redis Lua sweet spot. Enforce at gateway (coarse) + service (weighted per endpoint). Return 429 with Retry-After. Shard counters by user_id; prefetch local tokens for hot keys to reduce Redis QPS.",
      level: "staff",
    },
    {
      question: "What is the first thing that breaks as traffic grows 10×?",
      answer: "Hot keys and cache stampedes — a few keys absorb disproportionate traffic; miss storm after TTL sync overwhelms origin. Fix: local L1, request coalescing, TTL jitter, and pre-warm before known spikes.",
      level: "senior",
    },
    {
      question: "How do you roll out a schema or API change without downtime?",
      answer: "Expand → dual-write/dual-read → backfill → contract. For api rate limiter: version APIs (v1/v2 parallel), feature-flag new paths, maintain backward compatibility for in-flight clients. Database: add nullable column first, backfill async, then enforce NOT NULL in phase 2. Rollback plan: flip flag off within 5 minutes.",
      level: "staff",
    }
  ],
  evolution: [
    {
      phase: "Phase 1: MVP (0 to 100K users)",
      description: "Monolith or minimal services proving core api rate limiter flows. Optimize for shipping speed and correctness over scale.",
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
