import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "07-real-time-chat",
  targetLevel: "senior",
  sheetGuidance: {
      "arch25": "Cover end-to-end design, capacity math with derivations, and 2–3 domain trade-offs for Design a Real-Time Chat Application (WhatsApp / Slack). Include API errors and failure modes.",
      "arch50": "Extend the Arch 25 answer with idempotency, queue/event design, and what breaks at 10× scale.",
      "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  preamble: {
    prompt: "Design Real-Time Chat Application (WhatsApp / Slack).",
    clarifyingQuestions: [
      { question: "Which of these is highest priority: WebSocket connection management at scale, Message ordering guarantees, Read receipts?", why: "Forces scope negotiation — senior candidates trim before drawing boxes." },
      { question: "What scale should we design for — DAU, QPS, data volume?", why: "Drives every capacity decision; shows structured thinking." },
      { question: "What are the read vs write patterns on the critical path?", why: "Determines caching, DB choice, and replication topology." },
      { question: "What consistency and durability guarantees are required?", why: "Separates strong-consistency paths from eventual ones — a senior differentiator." },
    ],
    inScope: [
      "WebSocket connection management at scale",
      "Message ordering guarantees",
      "Read receipts",
      "Group chat fan-out",
      "Offline message queue",
      "End-to-end encryption architecture",
    ],
    outOfScope: [
      "Voice/video calling (WebRTC)",
      "Full Signal E2E protocol implementation",
      "Content moderation ML pipeline",
    ],
    assumptions: [
      "Millions of DAU with heavy fan-out — clarify celebrity/hot-key cases early",
      "Eventual consistency acceptable for non-critical side effects (counts, notifications)",
      "WebSocket or push infrastructure available at the edge",
    ],
  },
  probes: [
    {
      question: "How would you design WebSocket connection management at scale?",
      answer: "WebSocket connection management at scale: shard gateways by user_id hash; sticky sessions or shared pub/sub for cross-node delivery. Heartbeat 30s, offline TTL 2.5× interval. Per-conversation sequence numbers for ordering + gap fetch. Offline: persist to inbox queue, push on reconnect. Group fan-out: write once to Kafka, N delivery workers.",
      level: "senior",
    },
    {
      question: "How would you design message ordering guarantees?",
      answer: "message ordering guarantees: per-conversation monotonic sequence from single writer (partition by conversation_id). Client detects gaps and fetches range. Cross-conversation order irrelevant. For groups: total order via server-assigned seq, not client timestamp.",
      level: "senior",
    },
    {
      question: "How would you design read receipts?",
      answer: "read receipts: sender stores message_id → delivered/read bitmap per recipient. Recipient client ACKs read → server updates + notifies sender via WebSocket. At scale: batch ACKs every 2s. Privacy: disable read receipts per conversation setting.",
      level: "senior",
    },
    {
      question: "How would you design group chat fan-out?",
      answer: "group chat fan-out: fan-out to N members on send — write once to Kafka topic partitioned by group_id. Each member's inbox gets copy async. Large groups (>256): lazy fan-out on read. Sequence number per group for ordering.",
      level: "staff",
    },
    {
      question: "How would you design offline message queue?",
      answer: "offline message queue: persist undelivered messages in inbox table keyed by user_id. On reconnect, client sends last_ack_seq → server streams gap. TTL on offline queue (30 days). Push notification triggers fetch, not full payload in push.",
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
      description: "Monolith or minimal services proving core real time chat flows. Optimize for shipping speed and correctness over scale.",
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
