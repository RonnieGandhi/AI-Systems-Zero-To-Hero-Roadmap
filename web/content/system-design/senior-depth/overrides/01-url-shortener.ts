import type { SeniorDepth } from "../types";

/** Gold-standard senior/staff depth for URL Shortener — reference for other problems */
export const seniorDepth: SeniorDepth = {
  slug: "01-url-shortener",
  targetLevel: "senior",
  sheetGuidance: {
    arch25:
      "The 'simple' problem where interviewers go deepest. Nail KGS vs hashing, 301 vs 302, read-path caching layers, and capacity math with numbers.",
    arch50: "Add analytics pipeline depth, abuse prevention, and multi-DC failover narrative.",
    arch75: "Staff: discuss URL normalization dedup strategy, GDPR delete propagation, and cost of 10B redirects/month.",
  },
  preamble: {
    prompt:
      "Design a URL shortening service like TinyURL or Bit.ly. Users submit long URLs and receive short links. Short links redirect to the original URL. Support optional custom aliases and basic click analytics.",
    clarifyingQuestions: [
      {
        question: "What's the read:write ratio?",
        why: "100:1 is standard — drives cache-first read path vs write-optimized store.",
      },
      {
        question: "Do we need per-click analytics or just redirects?",
        why: "302 vs 301 decision. Analytics requires async pipeline (Kafka → Flink → ClickHouse).",
      },
      {
        question: "Should the same long URL always map to the same short URL?",
        why: "Content-addressable hashing vs KGS — fundamentally different design.",
      },
      {
        question: "Custom aliases — global uniqueness or per-user?",
        why: "Affects collision handling (LWT vs per-user namespace prefix).",
      },
    ],
    inScope: [
      "Create, redirect, delete URLs",
      "Custom aliases with uniqueness guarantee",
      "Click analytics (aggregate)",
      "Capacity estimation and read-path optimization",
    ],
    outOfScope: [
      "Link preview / unfurling (Open Graph scraping)",
      "User authentication system design (assume API keys exist)",
      "Billing / tier management",
    ],
    assumptions: [
      "100M new URLs/month, 100:1 read:write ratio",
      "7-character Base58 short codes",
      "99.99% availability for redirects (analytics can lag)",
    ],
  },
  probes: [
    {
      question: "Why KGS instead of hashing the long URL?",
      answer:
        "Hashing gives content-addressable dedup for free but has collision risk (birthday paradox at scale) and retry loops on collision. KGS pre-generates unique 7-char keys offline — zero runtime collision checks, O(1) pop from batch. Trade-off: can't dedup identical URLs without a separate lookup table. Choose KGS when short code length is fixed and collisions are unacceptable; choose hashing when dedup is a primary requirement.",
      level: "senior",
    },
    {
      question: "301 or 302 — and what happens at the CDN layer?",
      answer:
        "302 if analytics matter (every click hits us). 301 if pure redirect (browser caches → we lose analytics but 30% CDN hit ratio possible). Hybrid: 302 for tracked links, 301 for enterprise tier. CDN caches Location header for 301 — invalidation is painful if target URL changes. State effective latency: 0.3×5ms CDN + 0.25×0.01ms L1 + 0.4×0.5ms Redis + 0.05×3ms Cassandra ≈ 1.9ms avg.",
      level: "senior",
    },
    {
      question: "How do you handle a viral URL getting 1M redirects/sec?",
      answer:
        "Hot key problem on Redis. Mitigations: (1) local in-process cache (Caffeine) with 60s TTL — absorbs 80% without network hop; (2) replicate hot key across Redis shards using client-side read replicas; (3) request coalescing (singleflight) on cache miss to prevent stampede; (4) for 301-enabled URLs, CDN edge caching. Monitor per-key QPS and auto-promote to L1+L2 replication when threshold exceeded.",
      level: "staff",
    },
    {
      question: "Custom alias race — two users pick 'sale2026' simultaneously?",
      answer:
        "Cassandra LWT: INSERT IF NOT EXISTS on alias partition key. One succeeds, other gets 409 Conflict. Bloom filter pre-check rejects 99% of non-existent aliases without DB hit. For staff depth: discuss why Redis SETNX alone isn't enough (no durability guarantee before redirect goes live).",
      level: "staff",
    },
    {
      question: "What breaks first at 10× traffic?",
      answer:
        "Read path, not writes. At 190K reads/sec peak, Redis network bandwidth and connection count become the bottleneck before Cassandra. Mitigation: L1 local cache + connection pooling + read replicas. Writes stay at ~380/sec — KGS batch prefetch handles this easily.",
      level: "senior",
    },
    {
      question: "How do you delete a URL and guarantee no stale redirects?",
      answer:
        "Delete from Cassandra (source of truth) → invalidate Redis key → publish cache-bust event to CDN. Redirect service checks tombstone flag. Analytics deletion is async via GDPR pipeline. Accept eventual consistency on CDN (TTL max 5 min) or use CDN purge API for immediate effect.",
      level: "staff",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — MVP (monolith, single region)",
      description:
        "PostgreSQL for URL mappings + Redis cache-aside. MD5 hash → Base62 for short codes. Single service handles create + redirect.",
      components: ["Monolith", "PostgreSQL", "Redis", "Hash-based IDs"],
      trigger: "Hash collision retries add latency; DB write QPS exceeds 500/sec",
    },
    {
      phase: "Phase 2 — Scale reads (10K+ RPS)",
      description:
        "Split read/write services. Introduce KGS for key generation. Cassandra for URL store. Kafka for click events. Redis cluster for cache.",
      components: ["Read/Write split", "KGS", "Cassandra", "Kafka + Flink", "Redis Cluster"],
      trigger: "Analytics queries slow down redirects; need dedicated OLAP",
    },
    {
      phase: "Phase 3 — Global (multi-DC, 100K+ RPS)",
      description:
        "Multi-DC Cassandra with LOCAL_ONE reads. CDN for 301 redirects. GeoDNS routing. ClickHouse for analytics. Formal SLO/error budgets.",
      components: ["Multi-DC Cassandra", "CDN", "ClickHouse", "GeoDNS", "L1 local cache"],
      trigger: "Single-region latency > 10ms p99 for international users",
    },
  ],
  operational: {
    slos: [
      { metric: "Redirect availability", target: "99.99%", rationale: "Core product — 52 min downtime/month max" },
      { metric: "Redirect p99 latency", target: "< 10ms", rationale: "Tied to 4-layer cache math" },
      { metric: "URL creation success rate", target: "99.95%", rationale: "Writes can retry; redirects cannot" },
      { metric: "Analytics pipeline lag", target: "< 5 min", rationale: "Async path — doesn't block redirects" },
    ],
    incidents: [
      {
        scenario: "Redis cluster failover during viral event",
        detection: "Cache hit ratio drops from 90% to 5%, Cassandra p99 latency spikes",
        mitigation: "L1 local cache absorbs traffic for 60s; enable read-only mode on analytics; scale Cassandra read replicas; pre-warm Redis from top-10K keys list",
      },
      {
        scenario: "KGS key pool exhausted",
        detection: "Alert: unused_keys count < 1M; create URL 503 rate increases",
        mitigation: "Emergency batch key generation job; extend short code to 8 chars as fallback; rate-limit free tier creation",
      },
      {
        scenario: "Malicious URL used in phishing campaign",
        detection: "Abuse report spike + Safe Browsing API flag",
        mitigation: "Immediate redirect block (tombstone in Cassandra + Redis purge); async scan all URLs from same API key; auto-suspend key",
      },
    ],
    costDrivers: [
      "Redirect egress at 10B/month × 500 bytes = ~5 PB/month bandwidth (CDN reduces origin by 70%)",
      "Cassandra storage: ~3 TB at 5 years with TTL compaction",
      "Kafka + Flink for analytics: dominated by click event volume, not URL storage",
    ],
    multiRegion:
      "Active-passive first: primary DC handles writes (QUORUM), secondary serves reads (LOCAL_ONE). Move to active-active only if write latency to single DC exceeds SLO — accept LWT conflict handling for custom aliases.",
  },
};
