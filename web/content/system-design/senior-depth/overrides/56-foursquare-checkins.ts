import type { SeniorDepth } from "../types";

/** Hand-crafted senior/staff depth for Foursquare Check-ins */
export const seniorDepth: SeniorDepth = {
  slug: "56-foursquare-checkins",
  targetLevel: "senior",
  sheetGuidance: {
    arch25:
      "Postgres for check-ins, ES for geo search, Kafka for async side effects. Draw check-in write path and mayorship Redis ZINCRBY. Anti-fraud: 200m radius + velocity.",
    arch50:
      "Kafka consumer idempotency, mayorship tie-breaking, ES vs PostGIS trade-off, CDC sync lag. Capacity: 115 writes/sec is trivial — focus on read path (10K search QPS).",
    arch75:
      "Staff: venue dedup ML pipeline, privacy-preserving location history, recommendation embedding freshness, and multi-city trending hot keys.",
  },
  preamble: {
    prompt:
      "Design a location-based check-in system like Foursquare. Users check in at venues, discover nearby places, get recommendations, earn mayorships, and see friends' activity.",
    clarifyingQuestions: [
      {
        question: "How strict is location verification?",
        why: "GPS spoofing vs user experience — 200m radius is industry standard; tighter causes false rejections indoors.",
      },
      {
        question: "Real-time or async for mayorship and feed updates?",
        why: "Sync path must be < 200ms; gamification can lag seconds via Kafka consumers.",
      },
      {
        question: "How do recommendations balance exploration vs exploitation?",
        why: "Pure CF creates filter bubbles; geo + context signals need ε-greedy exploration.",
      },
    ],
    inScope: [
      "Check-in with location validation",
      "Nearby venue search (< 200ms)",
      "Personalized recommendations",
      "Mayorship gamification",
      "Friend activity feed",
      "Tips and venue pages",
    ],
    outOfScope: [
      "Full mapping/navigation (see problem #54)",
      "Payment at venue",
      "Venue owner dashboard",
    ],
    assumptions: [
      "100M venues, 15M DAU, 10M check-ins/day (~115/sec)",
      "10K venue search QPS peak",
      "Check-in sync path < 200ms; async side effects < 5s",
    ],
  },
  probes: [
    {
      question: "Why PostgreSQL for check-ins at 'only' 115 writes/sec?",
      answer:
        "115 writes/sec is trivial for Postgres, but the value is ACID (check-in + tip in one txn), PostGIS for admin geo queries, rich JOINs for analytics, and operational familiarity. DynamoDB loses multi-row transactions; Cassandra loses JOINs. Scale path: read replicas + ES for search + Redis for hot counts — not premature NoSQL. Staff trap: 'Postgres doesn't scale' — it scales to thousands of writes/sec with proper indexing.",
      level: "senior",
    },
    {
      question: "Elasticsearch vs PostGIS for nearby search at 10K QPS?",
      answer:
        "PostGIS: accurate ST_DWithin queries but ~100-500 QPS per shard without heavy tuning. ES geo_distance: inverted index + geohash grid → 10K+ QPS with category/rating filters. Trade-off: ES has ~1s CDC staleness from Postgres via Debezium — acceptable for search. PostGIS remains source of truth; ES is read-optimized projection. Fallback: route to PostGIS when ES down (degraded latency, not outage).",
      level: "senior",
    },
    {
      question: "Mayorship race: two users tie — who wins?",
      answer:
        "ZINCRBY is atomic per user, but tie at same count needs tie-breaker: earliest check-in timestamp wins. Implementation: composite score = count × 1e10 - timestamp (higher count wins; equal count → lower timestamp wins). Daily cron recomputes from Postgres for disputed venues (handles consumer lag > 24h or Redis eviction). Notify only on mayor CHANGE, not every check-in.",
      level: "senior",
    },
    {
      question: "How do you prevent GPS spoofing?",
      answer:
        "Layered: (1) Haversine distance < 200m from venue, (2) velocity check — last check-in > 500 km/h rejected, (3) rate limit 20 check-ins/hour, (4) device attestation (SafetyNet/Play Integrity) for high-value venues, (5) ML anomaly — user checks in NYC then London 10 min later. False positive handling: allow manual appeal with photo proof.",
      level: "staff",
    },
    {
      question: "Kafka check-in events — what if consumer is down for an hour?",
      answer:
        "Check-in record in Postgres is source of truth — user sees success. Stale: mayorship, trending, friend feed lag. Recovery: consumer catches up from offset; hourly cron reconciles mayor counts from Postgres; trending uses sliding window so old events naturally expire. Idempotent consumers: check-in_id dedup key prevents double ZINCRBY on replay.",
      level: "staff",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — Monolith + PostGIS",
      description: "Single Postgres with PostGIS, sync mayorship update, no Kafka.",
      components: ["PostgreSQL", "PostGIS", "Sync side effects"],
      trigger: "Search latency > 500ms or check-in response blocked by side effects",
    },
    {
      phase: "Phase 2 — ES + Kafka async",
      description: "Postgres source of truth, ES for search via CDC, Kafka consumers for feed/mayor/trending.",
      components: ["PostgreSQL", "Elasticsearch", "Debezium CDC", "Kafka", "Redis"],
      trigger: "10K search QPS; mayorship races under concurrent check-ins",
    },
    {
      phase: "Phase 3 — ML recommendations",
      description: "128-dim embeddings, Redis rec cache, venue dedup ML, multi-city trending sharding.",
      components: ["Spark embeddings", "Redis rec cache", "Dedup ML pipeline", "Trending shards"],
      trigger: "Recommendation p99 > 500ms; filter bubble complaints",
    },
  ],
  operational: {
    slos: [
      { metric: "Check-in API p99", target: "< 200ms", rationale: "Sync path only — user waits for response" },
      { metric: "Venue search p99", target: "< 200ms", rationale: "ES geo query on critical discovery path" },
      { metric: "Mayorship update lag", target: "< 5s", rationale: "Async via Kafka — gamification can lag slightly" },
    ],
    incidents: [
      {
        scenario: "ES cluster yellow — search degraded",
        detection: "ES health API yellow; search p99 > 1s; error rate spike",
        mitigation: "Fallback to PostGIS with rate limit; scale ES data nodes; check Debezium CDC lag",
      },
      {
        scenario: "Trending venue hot key in Redis",
        detection: "Single Redis shard CPU > 90%; trending:{city} key latency spike",
        mitigation: "Shard by geohash prefix; local cache at API layer; sliding window decay",
      },
    ],
    costDrivers: [
      "ES: 100M venues × 2KB doc = 200GB index + replicas",
      "Postgres: 10M check-ins/day × 365 × 500B = ~1.8 TB/year",
      "ML embedding compute: nightly Spark on 15M users × 128-dim",
    ],
    multiRegion:
      "Venues are global; check-ins stored in user's home region. Search uses geo-routed ES cluster per continent. Trending is per-city (no cross-region consistency needed).",
  },
};
