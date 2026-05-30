import type { SeniorDepth } from "../types";

/** Hand-crafted senior/staff depth for Follower/Following System */
export const seniorDepth: SeniorDepth = {
  slug: "52-follower-following-system",
  targetLevel: "senior",
  sheetGuidance: {
    arch25:
      "Draw the dual-table Cassandra model (following + followers). Explain is-following hot path, celebrity bucket sharding, and fan-out threshold (100K). Show follow write sequence with idempotency.",
    arch50:
      "Count reconciliation, block list interaction, Kafka fan-out lag SLOs, and Redis failure fallback to Cassandra. Quantify celebrity fan-out cost (100M × 64B).",
    arch75:
      "Staff: TAO pattern vs graph DB for multi-hop queries, follow spam bot detection, and cross-region follow consistency (celebrity in US, follower in EU).",
  },
  preamble: {
    prompt:
      "Design a follower/following system like Twitter. Users can follow/unfollow, view follower and following lists, see counts on profiles, and get follow suggestions. The system must handle celebrities with 100M+ followers.",
    clarifyingQuestions: [
      {
        question: "Is the graph directed or bidirectional?",
        why: "Follow is directed (A follows B ≠ B follows A). Affects storage model and suggestion algorithms.",
      },
      {
        question: "What's the fan-out model for feed delivery?",
        why: "Fan-out-on-write vs read determines whether follow graph is on critical path for posts.",
      },
      {
        question: "How fresh must follower counts be?",
        why: "Eventual consistency (seconds lag) is acceptable for counts; follow action must be immediately visible to actor.",
      },
      {
        question: "Do we need multi-hop queries (friends-of-friends)?",
        why: "1-hop is O(1) with lookup table; 2-hop requires graph traversal or pre-computation.",
      },
    ],
    inScope: [
      "Follow/unfollow with block list",
      "Follower/following lists with pagination",
      "Follower/following counts",
      "Is-following check at 500K QPS",
      "Celebrity scaling (100M followers)",
      "Follow suggestions (friends-of-friends)",
    ],
    outOfScope: [
      "Full news feed design (reference fan-out integration only)",
      "Direct messaging",
      "Account verification / blue check",
    ],
    assumptions: [
      "1B users, 200 avg followers, 200M follows/day",
      "Follow/unfollow p99 < 100ms",
      "Celebrity threshold: 100K followers → fan-out-on-read",
    ],
  },
  probes: [
    {
      question: "Why dual Cassandra tables instead of one adjacency list?",
      answer:
        "Follow graph queries are asymmetric: 'who does Alice follow?' scans following:(alice) partition; 'who follows Bob?' scans followers:(bob). A single edge table requires secondary index or full scan for one direction — O(n) at scale. Dual denormalized tables make both directions O(log n) within partition. Cost: 2× write on follow/unfollow, acceptable at 2.3K writes/sec.",
      level: "senior",
    },
    {
      question: "How do you handle a celebrity with 100M followers?",
      answer:
        "Bucket followers into 100 partitions: PRIMARY KEY ((user_id, bucket), follower_id) where bucket = hash(follower_id) % 100. Never cache full follower list in Redis (100M × 64B = 6GB+). Count via Redis INCR, not COUNT(*). Fan-out-on-read for posts — writing to 100M feeds costs ~6.4GB and 100M Redis ops per post. Paginate follower list from Cassandra with cursor, 50/page = 2M pages.",
      level: "senior",
    },
    {
      question: "500K is-following checks/sec — how do you serve that?",
      answer:
        "Dedicated is_following(follower_id, followee_id) table — O(1) partition lookup. Redis cache with 24h TTL: is_following:{a}:{b}. Negative cache '0' with 5min TTL for misses. Pipelined MGET for batch checks (mutual friends: 50 keys in one round trip). p99 target < 2ms. At 500K QPS, Redis cluster with 20 shards × 25K ops each.",
      level: "senior",
    },
    {
      question: "What happens when Redis dies mid-follow?",
      answer:
        "Cassandra BATCH is source of truth — follow edge exists. Redis rebuild: async worker reads is_following table, populates cache. Counts may lag seconds (acceptable per NFR). is-following checks fall back to Cassandra (+3ms latency). Alert on cache miss rate spike. Never auto-overwrite counts from DB without reconciliation — masks INCR bugs.",
      level: "staff",
    },
    {
      question: "Graph DB (Neo4j) vs TAO pattern — when does each win?",
      answer:
        "Neo4j wins for multi-hop (2-3 hops): friends-of-friends, shortest path, recommendation graph walks. Breaks at ~10B edges for write throughput. TAO (Cassandra + Redis) wins for 1-hop at billions of edges: 200B edges, 2.3K writes/sec, proven at Facebook/Twitter scale. Hybrid: TAO for follow/unfollow + Redis for hot 1-hop; offline Spark for 2-hop suggestions daily.",
      level: "staff",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — MVP (single Postgres)",
      description: "Single followers table with indexes. Redis cache for is-following. Fan-out-on-write for all users.",
      components: ["PostgreSQL", "Redis", "Sync fan-out"],
      trigger: "Hash hot partitions or celebrity fan-out exceeds Redis write budget",
    },
    {
      phase: "Phase 2 — Cassandra + hybrid fan-out",
      description: "Dual Cassandra tables, bucketed celebrity partitions, fan-out-on-read above 100K followers.",
      components: ["Cassandra", "Redis counts", "Kafka follow-events", "Hybrid fan-out"],
      trigger: "500M+ users; count drift requires reconciliation pipeline",
    },
    {
      phase: "Phase 3 — TAO at billion scale",
      description: "Dedicated is_following service, geo-replicated Cassandra, offline graph ML for suggestions, bot detection.",
      components: ["Multi-region Cassandra", "Spark reconciliation", "Graph ML", "Bot detection"],
      trigger: "Cross-region follow latency > 100ms p99; follow spam attacks",
    },
  ],
  operational: {
    slos: [
      { metric: "Follow/unfollow p99 latency", target: "< 100ms", rationale: "User-facing write — must feel instant to actor" },
      { metric: "Is-following p99", target: "< 2ms", rationale: "Called on every profile/timeline render at 500K QPS" },
      { metric: "Count drift after reconciliation", target: "< 1%", rationale: "Eventual consistency acceptable but bounded" },
    ],
    incidents: [
      {
        scenario: "Celebrity follow causes hot partition timeout",
        detection: "Cassandra write timeout rate spikes for single user_id partition",
        mitigation: "Verify bucket distribution; rate-limit follows to celebrity; enable fan-out-on-read for that user",
      },
      {
        scenario: "Follower count shows 0 for active user",
        detection: "User reports vs reconciliation job drift > 1%",
        mitigation: "Check Redis INCR/DECR logs; run reconciliation; find root cause before blind overwrite",
      },
    ],
    costDrivers: [
      "Cassandra storage: 200B edges × 24B = 4.8 TB",
      "Redis: is-following cache ~50GB at 95% hit rate",
      "Kafka follow-events: 200M/day × 200B = 40 GB/day",
    ],
    multiRegion:
      "Follow edges stored in home region of followee. Cross-region follow adds ~50ms. Celebrity reads use local read replica. Counts are eventually consistent across regions (CRDT or periodic sync).",
  },
};
