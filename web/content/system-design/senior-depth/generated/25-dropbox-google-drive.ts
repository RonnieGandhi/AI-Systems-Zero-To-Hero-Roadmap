import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "25-dropbox-google-drive",
  targetLevel: "senior",
  sheetGuidance: {
      "arch50": "Show domain depth beyond the baseline: async pipelines, consistency semantics, and operational SLOs.",
      "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  preamble: {
    prompt: "Design Design Dropbox / Google Drive (File Storage + Sync).",
    clarifyingQuestions: [
      { question: "Which of these is highest priority: File chunking & deduplication, Delta sync (rsync), Conflict resolution?", why: "Forces scope negotiation — senior candidates trim before drawing boxes." },
      { question: "What scale should we design for — DAU, QPS, data volume?", why: "Drives every capacity decision; shows structured thinking." },
      { question: "What are the read vs write patterns on the critical path?", why: "Determines caching, DB choice, and replication topology." },
      { question: "What consistency and durability guarantees are required?", why: "Separates strong-consistency paths from eventual ones — a senior differentiator." },
    ],
    inScope: [
      "File chunking & deduplication",
      "Delta sync (rsync)",
      "Conflict resolution",
      "Block-level storage",
      "Metadata DB design",
      "Notification of changes across devices",
    ],
    outOfScope: [
      "Client desktop/mobile app implementation",
      "End-user file preview rendering for every format",
      "Building raw block storage hardware",
    ],
    assumptions: [
      "Clarify scale (DAU, QPS, data volume) for dropbox google drive in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks",
    ],
  },
  probes: [
    {
      question: "How would you design File chunking & deduplication?",
      answer: "File chunking & deduplication: split files into 4MB chunks; content-hash (SHA-256) each chunk. Dedup: identical hash → store once, reference count. Upload only missing chunks (rsync-style). Metadata maps file → ordered chunk hash list.",
      level: "senior",
    },
    {
      question: "How would you design delta sync (rsync)?",
      answer: "delta sync (rsync): rolling hash (Rabin fingerprint) finds changed 4KB blocks without full file compare. Client sends weak hashes; server returns strong hash mismatches → client uploads delta blocks only. Bandwidth savings 90%+ on small edits.",
      level: "senior",
    },
    {
      question: "How would you design conflict resolution?",
      answer: "conflict resolution: detect conflict via version vector or file revision. Strategies: last-writer-wins (simple), keep both copies (Dropbox), or OT/CRDT for text. User prompt for manual merge on binary files. Never silent overwrite without user ack.",
      level: "senior",
    },
    {
      question: "How would you design block-level storage?",
      answer: "block-level storage: chunks addressed by content hash in object store — immutable, deduplicated. Metadata DB maps (user, path) → chunk list + revision. Garbage collect unreferenced chunks after retention. Encrypt at rest per tenant key optional.",
      level: "staff",
    },
    {
      question: "How would you design metadata DB design?",
      answer: "metadata DB design: SQL for path tree, permissions, revision history. Blobs never in DB — only chunk hash refs. Index on (user_id, parent_path). Soft delete with tombstone; purge async after 30 days.",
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
      description: "Monolith or minimal services proving core dropbox google drive flows. Optimize for shipping speed and correctness over scale.",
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
