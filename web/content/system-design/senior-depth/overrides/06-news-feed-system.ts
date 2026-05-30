import type { SeniorDepth } from "../types";

/** Hand-crafted senior/staff depth for News Feed System */
export const seniorDepth: SeniorDepth = {
  slug: "06-news-feed-system",
  targetLevel: "senior",
  sheetGuidance: {
    arch25:
      "Fan-out on write vs read vs hybrid with celebrity threshold math. Redis sorted-set timelines, feed ranking as separate read path, and pull model for low-activity users.",
    arch50:
      "Cache invalidation on delete, ranking feature store lag, cold-start feed, and pagination cursors without deep offsets.",
    arch75:
      "Staff: eventual consistency of fan-out (repair jobs), ads injection without breaking cursor, and operating hybrid mode with automatic celebrity promotion/demotion.",
  },
  preamble: {
    prompt:
      "Design a news feed system like Facebook or Twitter home timeline. Users follow others; when someone posts, followers see it in their feed. Support pagination, rough chronological order with optional ranking, and scale to millions of followers for celebrities.",
    clarifyingQuestions: [
      {
        question: "Chronological feed or ranked (ML) feed?",
        why: "Chronological = merge sorted timelines; ranked = fetch candidate pool then score — different latency budget.",
      },
      {
        question: "What's the follower/following distribution — many celebrities?",
        why: "Celebrity with 30M followers breaks fan-out on write — drives hybrid threshold.",
      },
      {
        question: "Read:write ratio and acceptable feed staleness?",
        why: "100:1 reads typical; 30s staleness allows async fan-out and cache.",
      },
      {
        question: "Post types — text only or media-heavy?",
        why: "Media changes CDN, fan-out payload size, and pre-compute vs pointer in timeline.",
      },
    ],
    inScope: [
      "Post creation and fan-out to followers",
      "Home timeline read API with pagination",
      "Celebrity / high-fanout handling",
      "Basic ranking layer hook",
      "Follow graph integration",
    ],
    outOfScope: [
      "Full ML ranking model training",
      "Stories/ephemeral content",
      "Comment thread ranking",
    ],
    assumptions: [
      "300M DAU, 500M posts/day, avg 200 followers, 0.1% users have >1M followers",
      "Feed read 100× post write QPS",
      "Timeline page size 20 posts, cursor pagination",
    ],
  },
  probes: [
    {
      question: "Fan-out on write vs read vs hybrid — explain with numbers.",
      answer:
        "Fan-out on write: on post, push post_id into each follower's Redis ZSET timeline — read is O(1) fetch. Cost: celebrity with 30M followers = 30M writes per post (minutes, hot keys). Fan-out on read: store post only; on read merge posts from followees (300 queries for 300 followings) — write cheap, read expensive. Hybrid: fan-out write if followers < 10K; else store in celebrity post list, merge at read for followers of celebrities. Twitter ~2009 threshold ~1M. Math: 500M posts/day × 200 avg fan-out = 100B timeline writes/day — need async Kafka fan-out workers.",
      level: "senior",
    },
    {
      question: "Celebrity problem — Bieber posts, what happens?",
      answer:
        "Skip fan-out on write for user_id with follower_count > T (e.g., 10K). Post goes to celebrity_posts:user_id ZSET. Followers' home feeds merge: (1) precomputed timeline from Redis for normal followees + (2) at read time fetch recent from celebrity list for followees over threshold. Cache celebrity recent posts in CDN-like edge cache. Fan-out workers shard by follower_id ranges to parallelize normal users.",
      level: "staff",
    },
    {
      question: "Redis timeline structure and pagination?",
      answer:
        "Per user timeline: ZSET key feed:{user_id}, score = post_timestamp_ms (or Snowflake id), member = post_id. ZREVRANGE feed:123 0 19 for page 1. Cursor: last_score:last_post_id composite to avoid duplicates on tie. Cap timeline length (e.g., 1000 entries) — trim oldest. Post metadata in separate post:{id} hash or Cassandra — timeline stores pointers only.",
      level: "senior",
    },
    {
      question: "Where does feed ranking fit?",
      answer:
        "Two-phase: (1) candidate generation — fetch 500 recent from timeline + celebrity merge; (2) ranking service scores by engagement model features (precomputed in feature store, refreshed hourly). Ranked feed adds 50–100ms — run async prefetch on app open. Chronological mode skips ranker. Staff: separate training pipeline; serving path must degrade to chronological if ranker timeout.",
      level: "staff",
    },
    {
      question: "User with 5 followers and follows 2 people — optimize?",
      answer:
        "Pull model (fan-out on read): only 2 followees to fetch — cheaper than maintaining empty timeline ZSET. Detect low-out-degree users at follow time, flag account as pull-only. Saves Redis memory and fan-out write load for inactive graphs.",
      level: "senior",
    },
    {
      question: "Post deleted — how do timelines stay consistent?",
      answer:
        "Delete post record → publish delete event → fan-out workers remove post_id from timelines (expensive for viral post already in millions of feeds). Optimization: tombstone in post hash, read path filters deleted; async scrub from ZSETs. Celebrity delete still needs cache bust on celebrity list.",
      level: "staff",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — Fan-out on read (SQL)",
      description:
        "SELECT posts FROM follows JOIN posts ORDER BY time. Works for prototype; read DB melts at scale.",
      components: ["PostgreSQL", "Normalized schema"],
      trigger: "p99 read > 500ms with 300+ followings average",
    },
    {
      phase: "Phase 2 — Fan-out on write + Redis",
      description:
        "Kafka post.created → fan-out workers → ZADD to follower feeds. Cassandra for posts. Hybrid threshold for celebrities.",
      components: ["Kafka", "Fan-out workers", "Redis ZSET", "Cassandra", "Hybrid threshold"],
      trigger: "Ranking and ads need richer candidate pool than chronological ZSET",
    },
    {
      phase: "Phase 3 — Ranked + multi-region",
      description:
        "Ranking service, feature store (Redis/Velox), geo-replicated timelines with user home region. Automatic celebrity flag from follower count stream.",
      components: ["Ranker", "Feature store", "Regional Redis", "Celebrity cache"],
      trigger: "Cross-region followers require timeline replication or read-time merge latency",
    },
  ],
  operational: {
    slos: [
      { metric: "Feed read p99 latency", target: "< 200ms", rationale: "Includes merge + optional rank; chronological < 100ms" },
      { metric: "Feed freshness", target: "p95 < 5s", rationale: "Async fan-out lag acceptable for social, not for breaking news tier" },
      { metric: "Fan-out job success", target: "99.9% within 30s", rationale: "Backlog indicates Kafka/worker issues" },
      { metric: "Timeline availability", target: "99.95%", rationale: "Degrade to following list + pull on Redis failure" },
    ],
    incidents: [
      {
        scenario: "Fan-out Kafka lag 2 hours after viral post storm",
        detection: "Consumer lag metric, users report stale feeds",
        mitigation: "Scale fan-out consumers; temporarily extend hybrid threshold (more pull); prioritize active users in queue; shed inactive user fan-out",
      },
      {
        scenario: "Redis memory exhaustion on timeline cluster",
        detection: "evicted_keys > 0, OOM, elevated feed miss rate",
        mitigation: "Aggressive ZSET trim (500 entries); move cold users to pull model; shard timelines by user_id hash; add nodes",
      },
      {
        scenario: "Ranking service returns empty — blank feed",
        detection: "Error rate spike, fallback not triggered",
        mitigation: "Circuit breaker to chronological ZSET only; feature flag disable ranker; postmortem on candidate size zero bug",
      },
    ],
    costDrivers: [
      "Redis RAM: 1000 post_ids × 8 bytes × 300M active users with materialized feeds (hybrid reduces this)",
      "Fan-out Kafka write amplification: posts × average fan-out — largest cost center",
      "Ranking inference CPU if real-time features — often bigger than storage",
    ],
    multiRegion:
      "User timeline homed in signup region; celebrity posts replicated globally (small set). Cross-region follower: merge local timeline + fetch celebrity cache from global layer. Accept 1–2s extra latency for cross-region celebrity merge vs full timeline replication everywhere.",
  },
};
