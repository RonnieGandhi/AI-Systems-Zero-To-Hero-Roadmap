import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "19-ride-hailing-uber",
  targetLevel: "senior",
  sheetGuidance: {
      "arch25": "Cover end-to-end design, capacity math with derivations, and 2–3 domain trade-offs for Design a Ride-Hailing Service (Uber). Include API errors and failure modes.",
      "arch50": "Extend the Arch 25 answer with idempotency, queue/event design, and what breaks at 10× scale.",
      "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  preamble: {
    prompt: "Design Ride-Hailing Service (Uber).",
    clarifyingQuestions: [
      { question: "What city scale — concurrent trips, drivers, location update rate?", why: "Drives geo-index choice, matching QPS, and streaming ingestion throughput." },
      { question: "What scale should we design for — DAU, QPS, data volume?", why: "Drives every capacity decision; shows structured thinking." },
      { question: "What are the read vs write patterns on the critical path?", why: "Determines caching, DB choice, and replication topology." },
      { question: "What consistency and durability guarantees are required?", why: "Separates strong-consistency paths from eventual ones — a senior differentiator." },
    ],
    inScope: [
      "Geospatial indexing (S2/H3 cells)",
      "Real-time supply/demand matching",
      "Dispatch algorithm",
      "ETA prediction",
      "Surge pricing trigger",
      "Trip state machine",
    ],
    outOfScope: [
      "Full payment processing (#24)",
      "Turn-by-turn map rendering (#54)",
      "Driver/rider identity verification and background checks",
    ],
    assumptions: [
      "Single metro / region unless interviewer asks for multi-city",
      "Mobile clients with intermittent connectivity — server is source of truth",
      "Managed geo + messaging infra (Kafka, Redis, RDS) is acceptable",
    ],
  },
  probes: [
    {
      question: "How would you design Geospatial indexing (S2/H3 cells)?",
      answer: "Geospatial indexing (S2/H3 cells): H3 hex cells give equidistant neighbors; S2 has edge distortion. Index driver_id in cell → Redis ZSET with last_seen. Resolution: res 9 (~174m) urban, res 8 highway. Update: remove from old cell, add to new on each ping.",
      level: "senior",
    },
    {
      question: "How would you design real-time supply/demand matching?",
      answer: "real-time supply/demand matching: partition map by H3 cell; track supply (idle drivers) vs demand (open requests) per cell in real time. Match within cell first, expand k-ring on timeout. Rebalance supply via driver incentives. Update counts on every location ping (2–4s). Metrics: match rate, time-to-match p99.",
      level: "senior",
    },
    {
      question: "How would you design dispatch algorithm?",
      answer: "dispatch algorithm: greedy nearest-driver is O(log n) with geo index — good for 5s SLA. Batch assignment (Hungarian/min-cost flow) optimizes globally but adds latency; use for scheduled rides. Score by distance, rating, acceptance rate. Expand search radius on timeout.",
      level: "senior",
    },
    {
      question: "How would you design ETA prediction?",
      answer: "ETA prediction: blend historical averages with live traffic on route graph edges. Pickup ETA = nearest driver distance + traffic; trip ETA updates en route. Cache hot routes; ML features: time-of-day, distance, road class. Display p90 padded estimate — riders care about upper bound.",
      level: "staff",
    },
    {
      question: "How would you design surge pricing trigger?",
      answer: "surge pricing trigger: compute supply/demand ratio per geo cell (available drivers / pending requests). Apply multiplier with cap and smoothing to avoid flicker. Show price upfront (requires demand forecast) vs surprise at trip end. Store multipliers in Redis with short TTL; recalculate every 30–60s.",
      level: "staff",
    },
    {
      question: "What is the first thing that breaks as traffic grows 10×?",
      answer: "Location update ingestion — write QPS to geo-index exceeds single-cell capacity; matching latency degrades. Fix: partition by H3 cell, batch location pings, scale matching service independently from ingestion.",
      level: "senior",
    }
  ],
  evolution: [
    {
      phase: "Phase 1: MVP (0 to 100K users)",
      description: "Monolith or minimal services proving core ride hailing uber flows. Optimize for shipping speed and correctness over scale.",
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
