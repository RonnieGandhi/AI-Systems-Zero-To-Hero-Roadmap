import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "08-twitter-timeline",
  targetLevel: "senior",
  sheetGuidance: {
    arch25:
      "The canonical fan-out problem. Draw the fan-out-on-write vs fan-out-on-read decision tree with a concrete follower threshold (e.g., 10K). Timeline merge and ranking basics are table stakes.",
    arch50: "Add list feeds, retweet/quote mechanics, and home vs latest vs algorithmic ranking. Discuss cache hierarchy for celebrity timelines.",
    arch75: "Staff: hybrid fan-out migration strategy, retweet dedup at scale, and what happens when a user with 100M followers tweets.",
  },
  preamble: {
    prompt:
      "Design Twitter's home timeline. Users follow other users and see a reverse-chronological feed of their tweets. Support retweets, list-based feeds, and handle users with millions of followers.",
    clarifyingQuestions: [
      {
        question: "Home timeline only, or also user profile timeline and search?",
        why: "Home timeline is fan-out heavy; profile timeline is fan-in (one user's tweets). Different optimization paths.",
      },
      {
        question: "Strict reverse-chronological or algorithmic ranking?",
        why: "Algorithmic adds ML scoring stage — changes read path from simple merge to rank + filter pipeline.",
      },
      {
        question: "What's the fan-out threshold for celebrities?",
        why: "The core architectural fork — push vs pull for high-follower accounts.",
      },
      {
        question: "Retweets: native retweet, quote tweet, or both?",
        why: "Retweet creates a new tweet entity pointing to original — affects dedup, timeline merge, and storage.",
      },
    ],
    inScope: [
      "Home timeline generation (follow-based feed)",
      "Fan-out on write vs read hybrid strategy",
      "Tweet creation and fan-out pipeline",
      "Retweet and quote-tweet mechanics",
      "List-based custom feeds",
    ],
    outOfScope: [
      "Full search/indexing system (separate problem)",
      "Ad insertion and monetization",
      "Direct messages",
      "Trending topics computation",
    ],
    assumptions: [
      "300M DAU, 500M tweets/day (~6K tweets/sec avg, 60K peak)",
      "Average 200 followers, average 500 following per user",
      "Fan-out threshold: 10K followers (hybrid boundary)",
      "Timeline page size: 20 tweets, cache last 800 per user",
    ],
  },
  probes: [
    {
      question: "Fan-out on write vs read — where do you draw the line?",
      answer:
        "Hybrid with threshold at ~10K followers. Fan-out on write (push): when user tweets, insert tweet_id into each follower's timeline Redis sorted set (score = timestamp). Cost: O(followers) writes per tweet. Works for 99.9% of users (<10K followers): 200 followers × 6K tweets/sec = 1.2M Redis writes/sec — manageable with sharded Redis cluster. Fan-out on read (pull): for celebrities (>10K followers), skip push. On timeline read, merge pre-computed timeline cache with celebrity tweets fetched live from celebrity's tweet list. Justin Bieber (100M followers) tweeting would be 100M writes — impossible on write path. Store celebrity tweets separately; pull at read time for followers.",
      level: "senior",
    },
    {
      question: "Walk through timeline merge for a user following 500 accounts including 3 celebrities.",
      answer:
        "Read path: (1) fetch user's pre-computed timeline from Redis ZSET — top 800 tweet_ids (score=timestamp); (2) identify celebrity follows (cached in user's follow metadata); (3) for each celebrity (max ~20 typical), fetch last N tweets from celebrity tweet store (Cassandra: user_id → tweet_ids); (4) merge 4 sorted lists (1 cached timeline + 3 celebrity lists) using multi-way merge — O(k log n) where k=20 page size, n=4 lists; (5) deduplicate retweets (same original tweet_id); (6) return page. Cache merged result for 10s to absorb refresh spam. p99 target: <200ms — Redis timeline fetch ~5ms, celebrity pulls ~20ms each parallelized, merge ~2ms.",
      level: "senior",
    },
    {
      question: "How do list feeds differ from home timeline?",
      answer:
        "List = curated subset of follows (max 5000 lists/user, 5000 members/list). Separate timeline cache per list_id in Redis — fan-out on write only to list subscribers, not all followers. When user tweets, check list membership bitmaps (precomputed: tweet author → list_ids they belong to) and fan-out to each list's timeline ZSET. Read path identical to home but keyed on list_id. Lists are low-traffic (maybe 5% of reads) — acceptable to compute lazily for lists with <100 subscribers. Large public lists (e.g., 'Tech News' with 50K subscribers) use pull model like celebrities. Storage: list membership in separate service (Social Graph Store) — timeline service calls it async on tweet create.",
      level: "senior",
    },
    {
      question: "Retweet mechanics — what gets stored and fanned out?",
      answer:
        "Native retweet: new tweet row with type=RETWEET, retweet_of=tweet_id, user_id=retweeter. Fan-out the retweet's tweet_id (not the original) to retweeter's followers — each follower sees it as 'X retweeted.' Original tweet_id stored for dedup: if follower already has original in timeline from following the author, collapse to single entry (show retweet badge). Quote tweet: type=QUOTE with embedded original metadata + retweeter's comment — fan-out as normal tweet. Delete cascade: if original deleted, retweets show 'This tweet is unavailable' (tombstone). Fan-out on retweet is O(retweeter's followers) — a celebrity retweeting is expensive; treat retweeter as celebrity if followers >10K and use pull for their retweets too.",
      level: "staff",
    },
    {
      question: "A user with 100M followers tweets — step by step?",
      answer:
        "Tweet create API → persist to Cassandra (user_id partition) → publish to tweet event stream. Fan-out service checks follower count: 100M > 10K threshold → SKIP push fan-out. Instead: write to celebrity tweet cache (Redis LIST of last 100 tweet_ids for this user_id). Followers' home timeline reads merge this cache at query time. Optional: pre-warm a CDN-like edge cache for top-1000 celebrity accounts' recent tweets. Notification fan-out (push/mobile) is separate and async via Kafka — batch 1M notifications over 30s, don't block tweet create. Tweet create returns in <50ms regardless of follower count. The invariant: write cost is O(1) for celebrities, read cost is O(celebrity follows) per timeline request.",
      level: "staff",
    },
    {
      question: "How do you handle unfollow without stale tweets in timeline?",
      answer:
        "Lazy deletion — don't purge unfollowed user's tweets from timeline cache. On read, filter against current follow graph (cached in Redis: user_id → follow_set, TTL 5 min). Stale tweets from unfollowed users drop out at merge time. Periodic compaction job trims timeline ZSET entries older than 7 days or from users no longer followed (nightly batch). Trade-off: slightly stale cache vs expensive immediate purge on unfollow (O(timeline entries) scan). Unfollow is low frequency — lazy is correct. Block is different: hard filter at read time + purge blocked user's tweets from cache async.",
      level: "senior",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — MVP (fan-out on read only)",
      description:
        "Simple pull model: on timeline request, fetch last 20 tweets from each followed user, merge. PostgreSQL for tweets and follows. Works to ~1M DAU.",
      components: ["Monolith", "PostgreSQL", "Pull-only timeline"],
      trigger: "Timeline p99 latency >2s at 200 follows × 20 tweets merge; DB read QPS unsustainable",
    },
    {
      phase: "Phase 2 — Hybrid fan-out (10K threshold)",
      description:
        "Redis timeline cache per user (fan-out on write for normal users). Cassandra for tweet storage. Kafka for async fan-out workers. Celebrity pull at read time. Social graph service for follow relationships.",
      components: ["Redis timeline cache", "Cassandra", "Kafka fan-out", "Social graph service"],
      trigger: "Algorithmic ranking required; or multi-region deployment for global latency",
    },
    {
      phase: "Phase 3 — Algorithmic + global",
      description:
        "ML scoring pipeline (tweet features → LightGBM ranker) between merge and response. Multi-DC Redis with user-region affinity. Separate 'Latest' (chronological) and 'Home' (ranked) endpoints. Real-time feature store for engagement signals.",
      components: ["ML ranker", "Feature store", "Multi-DC Redis", "Latest vs Home split"],
      trigger: "Regulatory requirement for chronological option (EU DMA); or ranking model refresh latency",
    },
  ],
  operational: {
    slos: [
      { metric: "Timeline read p99 latency", target: "< 200ms", rationale: "Feed is the core loop — slow feed = churn" },
      { metric: "Tweet create p99 latency", target: "< 100ms", rationale: "Write path must be O(1) regardless of follower count" },
      { metric: "Fan-out lag (normal users)", target: "p99 < 5s", rationale: "Followers see tweet within 5s of post" },
      { metric: "Timeline freshness", target: "≤ 10s stale", rationale: "Merge cache TTL bounds staleness" },
    ],
    incidents: [
      {
        scenario: "Celebrity tweet causes fan-out worker backlog misclassification",
        detection: "Fan-out queue lag >60s for normal users; mis-tagged celebrity processed with push fan-out",
        mitigation: "Kill switch on fan-out for affected user_id; drain queue; reclassify follower count cache (stale count caused mis-route); replay tweets through correct pull path",
      },
      {
        scenario: "Redis timeline cluster memory exhaustion",
        detection: "Eviction rate spikes; timeline cache hit ratio drops from 95% to 60%; p99 read latency 3×",
        mitigation: "Trim timeline ZSET max size from 800 to 400; enable compression for tweet_id entries; emergency scale Redis cluster; shift cold users to pull-only model temporarily",
      },
      {
        scenario: "Retweet dedup bug shows duplicate tweets in feed",
        detection: "User reports spike; monitoring shows dedup filter returning empty set on merge",
        mitigation: "Disable dedup filter (show duplicates temporarily); hotfix merge logic; backfill dedup index from tweet graph; root cause usually stale bloom filter on retweet_of index",
      },
    ],
    costDrivers: [
      "Redis memory: 300M users × 800 tweet_ids × 8 bytes ≈ 1.9 TB timeline cache (only active users cached)",
      "Fan-out write QPS: 6K tweets/sec × 200 avg followers = 1.2M Redis writes/sec — largest cost center",
      "Cassandra storage: 500M tweets/day × 500 bytes × 365 days ≈ 90 TB/year",
      "Kafka: fan-out event volume mirrors write QPS; 3× replication",
    ],
    multiRegion:
      "User timeline cache lives in home region (determined by user_id hash). Cross-region follows are common — celebrity tweet cache replicated globally (small: 10K celebrities × 100 tweets). Normal user fan-out stays regional. Timeline read never crosses regions except for celebrity merge — pre-replicate celebrity data to all regions via Kafka mirroring.",
  },
};
