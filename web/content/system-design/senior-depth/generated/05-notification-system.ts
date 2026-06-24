import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "05-notification-system",
  targetLevel: "senior",
  sheetGuidance: {
      "arch25": "Cover end-to-end design, capacity math with derivations, and 2–3 domain trade-offs for Design a Notification System (Push, Email, SMS). Include API errors and failure modes.",
      "arch50": "Extend the Arch 25 answer with idempotency, queue/event design, and what breaks at 10× scale.",
      "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  preamble: {
    prompt: "Design Notification System (Push, Email, SMS).",
    clarifyingQuestions: [
      { question: "Which of these is highest priority: Multi-channel delivery (push/SMS/email), Priority queues, Deduplication?", why: "Forces scope negotiation — senior candidates trim before drawing boxes." },
      { question: "What scale should we design for — DAU, QPS, data volume?", why: "Drives every capacity decision; shows structured thinking." },
      { question: "What are the read vs write patterns on the critical path?", why: "Determines caching, DB choice, and replication topology." },
      { question: "What consistency and durability guarantees are required?", why: "Separates strong-consistency paths from eventual ones — a senior differentiator." },
    ],
    inScope: [
      "Multi-channel delivery (push/SMS/email)",
      "Priority queues",
      "Deduplication",
      "Rate limiting per user",
      "Template rendering",
      "Delivery guarantees vs best-effort",
    ],
    outOfScope: [
      "In-app notification UI components",
      "Full email marketing campaign builder",
      "ML send-time optimization",
    ],
    assumptions: [
      "Millions of DAU with heavy fan-out — clarify celebrity/hot-key cases early",
      "Eventual consistency acceptable for non-critical side effects (counts, notifications)",
      "WebSocket or push infrastructure available at the edge",
    ],
  },
  probes: [
    {
      question: "How would you design Multi-channel delivery (push/SMS/email)?",
      answer: "Multi-channel delivery (push/SMS/email): priority queues (OTP > marketing). Dedup by (user, template, window) to prevent spam. Template render async; provider webhooks for delivery status. Push via FCM/APNs; SMS via Twilio with rate limits. Best-effort for marketing; at-least-once for transactional with idempotent send_id.",
      level: "senior",
    },
    {
      question: "How would you design priority queues?",
      answer: "priority queues: When designing priority queues in notification system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare priority queues to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      level: "senior",
    },
    {
      question: "How would you design deduplication?",
      answer: "deduplication: chunk files (4MB) with content hash — dedup identical blocks across users. Delta sync: rsync-style rolling hash for changed chunks only. Conflict: last-writer-wins vs version vectors for multi-device edit. Metadata in SQL; blobs in object store. Notify changes via long-poll or WebSocket.",
      level: "senior",
    },
    {
      question: "How would you design rate limiting per user?",
      answer: "rate limiting per user: token bucket allows controlled bursts; sliding window log is precise but memory-heavy; sliding window counter is the Redis Lua sweet spot. Enforce at gateway (coarse) + service (weighted per endpoint). Return 429 with Retry-After. Shard counters by user_id; prefetch local tokens for hot keys to reduce Redis QPS.",
      level: "staff",
    },
    {
      question: "How would you design template rendering?",
      answer: "template rendering: priority queues (OTP > marketing). Dedup by (user, template, window) to prevent spam. Template render async; provider webhooks for delivery status. Push via FCM/APNs; SMS via Twilio with rate limits. Best-effort for marketing; at-least-once for transactional with idempotent send_id.",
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
      description: "Monolith or minimal services proving core notification system flows. Optimize for shipping speed and correctness over scale.",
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
