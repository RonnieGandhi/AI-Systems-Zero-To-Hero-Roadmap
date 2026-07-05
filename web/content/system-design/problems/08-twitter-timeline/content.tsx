import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "DAU", calculation: "Given (product assumption)", value: "400M" },
  { metric: "Tweets / day", calculation: "Given (~1.25 tweets/user)", value: "500M" },
  { metric: "Tweets / sec", calculation: "500M ÷ 86400", value: "~6,000 (peak ~30K)" },
  { metric: "Home timeline reads / day", calculation: "400M DAU × 25 views", value: "10B (25 views per user/day)" },
  { metric: "Reads / sec", calculation: "10B ÷ 86400", value: "~115K (peak ~500K)" },
  { metric: "Avg tweet size (metadata)", calculation: "Given (typical workload assumption)", value: "1 KB" },
  { metric: "Storage / day (tweets only)", calculation: "500M × 1 KB", value: "500 GB" },
  { metric: "Media storage / day", calculation: "50M media tweets × 2 MB", value: "100 TB" },
  { metric: "Fan-out: avg followers = 200", calculation: "500M × 200", value: "100B fan-out writes/day" },
];

const hybridStrategyRows = [
  { userType: "Normal (99.9%)", followers: "< 10K", strategy: "Fan-out on Write", reason: "Pre-compute timeline at write time; reads are instant" },
  { userType: "Celebrity (0.1%)", followers: "> 10K", strategy: "Fan-out on Read", reason: "Writing to 50M timelines is too slow" },
];

const postTweetExample = `POST /api/v1/tweets
{
  "content": "Hello Twitter! #systemdesign",
  "media_ids": ["img-uuid"],
  "reply_to": null
}
Response: 201 Created
{
  "tweet_id": "snowflake-id",
  "created_at": "2026-03-13T10:00:00Z"
}`;

const timelineExample = `GET /api/v1/timeline/home?cursor={last_tweet_id}&limit=20
Response: 200 OK
{
  "tweets": [...],
  "next_cursor": "1234567890"
}`;

const userTimelineExample = `GET /api/v1/users/{user_id}/tweets?cursor={last_tweet_id}&limit=20`;

const searchExample = `GET /api/v1/search?q=%23systemdesign&type=recent&cursor=...`;

const trendingExample = `GET /api/v1/trends?location=US
Response: 200 OK
{
  "trends": [
    {"hashtag": "#SystemDesign", "tweet_count": 125000, "rank": 1},
    ...
  ]
}`;

const tweetsSchema = `CREATE TABLE tweets (
    tweet_id    BIGINT PRIMARY KEY,  -- Snowflake ID
    user_id     BIGINT NOT NULL,
    content     VARCHAR(280),
    media_urls  JSON,
    reply_to    BIGINT,              -- null if not a reply
    retweet_of  BIGINT,              -- null if not a retweet
    like_count  INT DEFAULT 0,
    retweet_count INT DEFAULT 0,
    reply_count INT DEFAULT 0,
    created_at  TIMESTAMP,
    is_deleted  BOOLEAN DEFAULT FALSE,
    INDEX idx_user (user_id, created_at DESC)
);`;

const userTimelineSchema = `CREATE TABLE user_timeline (
    user_id     UUID,
    tweet_id    BIGINT,
    created_at  TIMESTAMP,
    PRIMARY KEY (user_id, tweet_id)
) WITH CLUSTERING ORDER BY (tweet_id DESC);`;

const elasticSchema = `{
  "tweet_id": "snowflake-id",
  "user_id": "user-uuid",
  "username": "johndoe",
  "content": "Hello Twitter! #systemdesign",
  "hashtags": ["systemdesign"],
  "mentions": [],
  "created_at": "2026-03-13T10:00:00Z",
  "engagement_score": 150,
  "language": "en"
}`;

const followsSchema = `CREATE TABLE follows (
    follower_id  BIGINT,
    followee_id  BIGINT,
    created_at   TIMESTAMP,
    PRIMARY KEY (follower_id, followee_id),
    INDEX idx_followee (followee_id, follower_id)
);`;



const kafkaEventDesign = `Topics (each with dedicated consumer groups):
  tweet-events       — new tweet, delete, retweet, quote
  like-events        — like / unlike on tweets
  follow-events      — follow / unfollow
  mention-events     — @mention notifications

tweet-events:
  Partitions: 128
  Partition key: author_id (tweet_id ordering per author on one partition)
  Retention: 7 days
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer (enable.idempotence=true)
  Event: { event_id, tweet_id, author_id, type, content, created_at }

Consumer groups (each reads tweet-events independently):
  1. fan-out-worker   — ZADD tweet_id to follower Redis timelines (< 10K followers)
  2. search-indexer   — index tweet in Elasticsearch
  3. notification     — @mention, reply, retweet push (APNs/FCM)
  4. analytics        — Flink → ClickHouse engagement metrics

Note: trending computation is out of scope here — see #43 Trending Topics for velocity-based hashtag ranking.

Sync path: validate → persist to MySQL/Cassandra → publish tweet-events → return 201
Async path: fan-out, search index, notifications — never block tweet create
DLQ: tweet-events-dlq after 3 retries; alert when fan-out consumer lag > 60s`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "08-twitter-timeline",
      stars: 3,
  category: "social",
  difficulty: "easy",
  companies: ["Twitter","Meta","LinkedIn","Uber"],
  relatedConcepts: ["09-sharding-and-partitioning","12-caching-patterns-and-invalidation","04-scaling-0-to-1m-users","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "08-twitter-timeline",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "The canonical fan-out problem. Draw the fan-out-on-write vs fan-out-on-read decision tree with a concrete follower threshold (e.g., 10K). Timeline merge and ranking basics are table stakes.",
    "arch50": "Add list feeds, retweet/quote mechanics, and home vs latest vs algorithmic ranking. Discuss cache hierarchy for celebrity timelines.",
    "arch75": "Staff: hybrid fan-out migration strategy, retweet dedup at scale, and what happens when a user with 100M followers tweets."
  },
  "preamble": {
    "prompt": "Design Twitter's home timeline. Users follow other users and see a reverse-chronological feed of their tweets. Support retweets, list-based feeds, and handle users with millions of followers.",
    "clarifyingQuestions": [
      {
        "question": "Home timeline only, or also user profile timeline and search?",
        "why": "Home timeline is fan-out heavy; profile timeline is fan-in (one user's tweets). Different optimization paths."
      },
      {
        "question": "Strict reverse-chronological or algorithmic ranking?",
        "why": "Algorithmic adds ML scoring stage — changes read path from simple merge to rank + filter pipeline."
      },
      {
        "question": "What's the fan-out threshold for celebrities?",
        "why": "The core architectural fork — push vs pull for high-follower accounts."
      },
      {
        "question": "Retweets: native retweet, quote tweet, or both?",
        "why": "Retweet creates a new tweet entity pointing to original — affects dedup, timeline merge, and storage."
      }
    ],
    "inScope": [
      "Home timeline generation (follow-based feed)",
      "Fan-out on write vs read hybrid strategy",
      "Tweet creation and fan-out pipeline",
      "Retweet and quote-tweet mechanics",
      "List-based custom feeds"
    ],
    "outOfScope": [
      "Full search/indexing system (separate problem)",
      "Ad insertion and monetization",
      "Direct messages",
      "Trending topics computation"
    ],
    "assumptions": [
      "400M DAU, 500M tweets/day (~6K tweets/sec avg, 30K peak)",
      "Average 200 followers, average 500 following per user",
      "Fan-out threshold: 10K followers (hybrid boundary)",
      "Timeline page size: 20 tweets, cache last 800 per user"
    ]
  },
  "probes": [
    {
      "question": "Fan-out on write vs read — where do you draw the line?",
      "answer": "Hybrid with threshold at ~10K followers. Fan-out on write (push): when user tweets, insert tweet_id into each follower's timeline Redis sorted set (score = timestamp). Cost: O(followers) writes per tweet. Works for 99.9% of users (<10K followers): 200 followers × 6K tweets/sec = 1.2M Redis writes/sec — manageable with sharded Redis cluster. Fan-out on read (pull): for celebrities (>10K followers), skip push. On timeline read, merge pre-computed timeline cache with celebrity tweets fetched live from celebrity's tweet list. Justin Bieber (100M followers) tweeting would be 100M writes — impossible on write path. Store celebrity tweets separately; pull at read time for followers.",
      "level": "senior"
    },
    {
      "question": "Walk through timeline merge for a user following 500 accounts including 3 celebrities.",
      "answer": "Read path: (1) fetch user's pre-computed timeline from Redis ZSET — top 800 tweet_ids (score=timestamp); (2) identify celebrity follows (cached in user's follow metadata); (3) for each celebrity (max ~20 typical), fetch last N tweets from celebrity tweet store (Cassandra: user_id → tweet_ids); (4) merge 4 sorted lists (1 cached timeline + 3 celebrity lists) using multi-way merge — O(k log n) where k=20 page size, n=4 lists; (5) deduplicate retweets (same original tweet_id); (6) return page. Cache merged result for 10s to absorb refresh spam. p99 target: <200ms — Redis timeline fetch ~5ms, celebrity pulls ~20ms each parallelized, merge ~2ms.",
      "level": "senior"
    },
    {
      "question": "How do list feeds differ from home timeline?",
      "answer": "List = curated subset of follows (max 5000 lists/user, 5000 members/list). Separate timeline cache per list_id in Redis — fan-out on write only to list subscribers, not all followers. When user tweets, check list membership bitmaps (precomputed: tweet author → list_ids they belong to) and fan-out to each list's timeline ZSET. Read path identical to home but keyed on list_id. Lists are low-traffic (maybe 5% of reads) — acceptable to compute lazily for lists with <100 subscribers. Large public lists (e.g., 'Tech News' with 50K subscribers) use pull model like celebrities. Storage: list membership in separate service (Social Graph Store) — timeline service calls it async on tweet create.",
      "level": "senior"
    },
    {
      "question": "Retweet mechanics — what gets stored and fanned out?",
      "answer": "Native retweet: new tweet row with type=RETWEET, retweet_of=tweet_id, user_id=retweeter. Fan-out the retweet's tweet_id (not the original) to retweeter's followers — each follower sees it as 'X retweeted.' Original tweet_id stored for dedup: if follower already has original in timeline from following the author, collapse to single entry (show retweet badge). Quote tweet: type=QUOTE with embedded original metadata + retweeter's comment — fan-out as normal tweet. Delete cascade: if original deleted, retweets show 'This tweet is unavailable' (tombstone). Fan-out on retweet is O(retweeter's followers) — a celebrity retweeting is expensive; treat retweeter as celebrity if followers >10K and use pull for their retweets too.",
      "level": "staff"
    },
    {
      "question": "A user with 100M followers tweets — step by step?",
      "answer": "Tweet create API → persist to Cassandra (user_id partition) → publish to tweet event stream. Fan-out service checks follower count: 100M > 10K threshold → SKIP push fan-out. Instead: write to celebrity tweet cache (Redis LIST of last 100 tweet_ids for this user_id). Followers' home timeline reads merge this cache at query time. Optional: pre-warm a CDN-like edge cache for top-1000 celebrity accounts' recent tweets. Notification fan-out (push/mobile) is separate and async via Kafka — batch 1M notifications over 30s, don't block tweet create. Tweet create returns in <50ms regardless of follower count. The invariant: write cost is O(1) for celebrities, read cost is O(celebrity follows) per timeline request.",
      "level": "staff"
    },
    {
      "question": "How do you handle unfollow without stale tweets in timeline?",
      "answer": "Lazy deletion — don't purge unfollowed user's tweets from timeline cache. On read, filter against current follow graph (cached in Redis: user_id → follow_set, TTL 5 min). Stale tweets from unfollowed users drop out at merge time. Periodic compaction job trims timeline ZSET entries older than 7 days or from users no longer followed (nightly batch). Trade-off: slightly stale cache vs expensive immediate purge on unfollow (O(timeline entries) scan). Unfollow is low frequency — lazy is correct. Block is different: hard filter at read time + purge blocked user's tweets from cache async.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — MVP (fan-out on read only)",
      "description": "Simple pull model: on timeline request, fetch last 20 tweets from each followed user, merge. PostgreSQL for tweets and follows. Works to ~1M DAU.",
      "components": [
        "Monolith",
        "PostgreSQL",
        "Pull-only timeline"
      ],
      "trigger": "Timeline p99 latency >2s at 200 follows × 20 tweets merge; DB read QPS unsustainable"
    },
    {
      "phase": "Phase 2 — Hybrid fan-out (10K threshold)",
      "description": "Redis timeline cache per user (fan-out on write for normal users). Cassandra for tweet storage. Kafka for async fan-out workers. Celebrity pull at read time. Social graph service for follow relationships.",
      "components": [
        "Redis timeline cache",
        "Cassandra",
        "Kafka fan-out",
        "Social graph service"
      ],
      "trigger": "Algorithmic ranking required; or multi-region deployment for global latency"
    },
    {
      "phase": "Phase 3 — Algorithmic + global",
      "description": "ML scoring pipeline (tweet features → LightGBM ranker) between merge and response. Multi-DC Redis with user-region affinity. Separate 'Latest' (chronological) and 'Home' (ranked) endpoints. Real-time feature store for engagement signals.",
      "components": [
        "ML ranker",
        "Feature store",
        "Multi-DC Redis",
        "Latest vs Home split"
      ],
      "trigger": "Regulatory requirement for chronological option (EU DMA); or ranking model refresh latency"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Timeline read p99 latency",
        "target": "< 200ms",
        "rationale": "Feed is the core loop — slow feed = churn"
      },
      {
        "metric": "Tweet create p99 latency",
        "target": "< 100ms",
        "rationale": "Write path must be O(1) regardless of follower count"
      },
      {
        "metric": "Fan-out lag (normal users)",
        "target": "p99 < 5s",
        "rationale": "Followers see tweet within 5s of post"
      },
      {
        "metric": "Timeline freshness",
        "target": "≤ 10s stale",
        "rationale": "Merge cache TTL bounds staleness"
      }
    ],
    "incidents": [
      {
        "scenario": "Celebrity tweet causes fan-out worker backlog misclassification",
        "detection": "Fan-out queue lag >60s for normal users; mis-tagged celebrity processed with push fan-out",
        "mitigation": "Kill switch on fan-out for affected user_id; drain queue; reclassify follower count cache (stale count caused mis-route); replay tweets through correct pull path"
      },
      {
        "scenario": "Redis timeline cluster memory exhaustion",
        "detection": "Eviction rate spikes; timeline cache hit ratio drops from 95% to 60%; p99 read latency 3×",
        "mitigation": "Trim timeline ZSET max size from 800 to 400; enable compression for tweet_id entries; emergency scale Redis cluster; shift cold users to pull-only model temporarily"
      },
      {
        "scenario": "Retweet dedup bug shows duplicate tweets in feed",
        "detection": "User reports spike; monitoring shows dedup filter returning empty set on merge",
        "mitigation": "Disable dedup filter (show duplicates temporarily); hotfix merge logic; backfill dedup index from tweet graph; root cause usually stale bloom filter on retweet_of index"
      }
    ],
    "costDrivers": [
      "Redis memory: 400M users × 800 tweet_ids × 8 bytes ≈ 2.5 TB timeline cache (only active users cached)",
      "Fan-out write QPS: 6K tweets/sec × 200 avg followers = 1.2M Redis writes/sec — largest cost center",
      "Cassandra storage: 500M tweets/day × 500 bytes × 365 days ≈ 90 TB/year",
      "Kafka: fan-out event volume mirrors write QPS; 3× replication"
    ],
    "multiRegion": "User timeline cache lives in home region (determined by user_id hash). Cross-region follows are common — celebrity tweet cache replicated globally (small: 10K celebrities × 100 tweets). Normal user fan-out stays regional. Timeline read never crosses regions except for celebrity merge — pre-replicate celebrity data to all regions via Kafka mirroring."
  }
} as any,
  title: "Design a Timeline and Tweet Service (Twitter)",
  order: 8,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <div className="p-4 rounded-xl border border-line bg-panel mb-4">
            <p className="text-sm">
              <strong>Variant of #06 News Feed</strong> — focus here on Twitter-specific constraints: 280-character tweets,
              hybrid fan-out threshold, retweet/quote dedup, and list feeds. Read <strong>#06</strong> first for the canonical fan-out pattern.
            </p>
          </div>
        <ul>
          <li><strong>User timeline</strong>: View a user's own tweets (profile page)</li>
          <li><strong>Home timeline (feed)</strong>: Aggregated tweets from followed users, ranked</li>
          <li><strong>Follow / Unfollow</strong> users</li>
          <li><strong>Like, Retweet, Reply, Quote Tweet</strong></li>
          <li><strong>Search tweets</strong> by keyword, hashtag, user (indexing only — full search is a separate problem)</li>
          <li><strong>Trending topics</strong>: Out of scope — defer to <strong>#43 Trending Topics</strong></li>
          <li><strong>Notifications</strong>: Mentions, likes, retweets, new followers</li>
        </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Clarify tweet creation, home timeline, user profile timeline, and search scope. Your interviewer will expect you to name a celebrity fan-out threshold — retweets, likes, and media are typical follow-ups.</p>
          <ul>
          <li><strong>Low Latency</strong>: Home timeline loads in &lt; 200 ms</li>
          <li><strong>High Availability</strong>: 99.99%</li>
          <li><strong>Scalability</strong>: 400M+ DAU, 500M tweets/day</li>
          <li><strong>Eventual Consistency</strong>: Acceptable for timeline (few seconds delay OK)</li>
          <li><strong>Read-Heavy</strong>: 100× more reads than writes</li>
          <li><strong>Real-time search index</strong>: Elasticsearch updated within seconds of tweet create (trending velocity is separate)</li>
        </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
        <p>Tweets per day and fan-out factor determine whether you can precompute home timelines.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: name your celebrity threshold before drawing fan-out — one misclassified account can enqueue millions of writes per tweet.</p>
          </div>
          <p>
            We&apos;ll fan out tweets on write for normal users, pull on read for celebrities, and merge ranked results at serve time.
          </p>
          <p>
            Normal users (&lt;10K followers) get fan-out on write — their tweets land in each follower&apos;s
            pre-computed Redis timeline at post time. Celebrities skip push fan-out entirely; followers merge
            celebrity tweets at read time instead of paying millions of writes per tweet.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <h3>Hybrid Fan-Out Strategy</h3>
          <p>
            The core fan-out trade-off matches #06 News Feed. Twitter&apos;s twist is the celebrity threshold:
            a single misclassified account can enqueue millions of unnecessary writes. The table below shows
            where each user type lands on the push-vs-pull spectrum.
          </p>
          <ContentTable
            headers={["User Type", "Followers", "Strategy", "Reason"]}
            rows={hybridStrategyRows}
          />
          <h4>Implementation</h4>
          <ol>
            <li>User A tweets → Tweet Service publishes to Kafka</li>
            <li>Fan-out Service consumes event, checks follower count</li>
            <li>If &lt; 10K followers → fetch follower list → write tweet_id to each follower's Redis timeline</li>
            <li>If ≥ 10K followers → skip fan-out; store tweet in author's timeline only</li>
            <li>When User B reads home timeline:
              <ul>
                <li>Fetch pre-computed timeline from Redis (fan-out-on-write results)</li>
                <li>Separately fetch latest tweets from any celebrities User B follows (fan-out-on-read)</li>
                <li>Merge and rank</li>
              </ul>
            </li>
          </ol>
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            Fan-out on write vs read is the pivotal decision. We&apos;ll cover tweet storage, timeline cache, and the social graph next — your interviewer expects the hybrid threshold before you name Redis or Cassandra.
          </p>
          <section>
            <h3>Tweet Service</h3>
            <p>
              The write path must return in under 100ms regardless of follower count. Tweet Service validates
              the 280-character limit and runs content moderation, persists the tweet to MySQL or Cassandra,
              uploads any media to S3 behind a CDN, and publishes a <code>tweet-events</code> message to Kafka.
              The API responds with 201 as soon as durable storage succeeds — fan-out, search indexing, and
              notifications are entirely downstream.
            </p>
          </section>

          <section>
            <p>Timeline serving merges precomputed and on-demand data.</p>
            <h3>Timeline Service</h3>
            <p>
              Timeline Service owns both read paths. Home timeline reads a pre-computed Redis sorted set (up to
              800 tweet IDs per user), merges in celebrity tweets fetched on demand, ranks candidates, and
              hydrates full tweet objects from cache or Cassandra. User profile timelines skip fan-out entirely —
              they query <code>WHERE user_id = X ORDER BY created_at DESC</code> directly against the author&apos;s
              partition.
            </p>
          </section>

          <section>
            <p>We&apos;ll walk through Fan-Out Service next on the diagram.</p>
            <h3>Fan-Out Service</h3>
            <p>
              Fan-Out Service is a Kafka consumer group on <code>tweet-events</code>. For each new tweet it
              checks the author&apos;s follower count: below the 10K threshold it fetches the follower list from
              Social Graph and ZADDs the tweet ID into each follower&apos;s Redis timeline; at or above the
              threshold it skips push and writes only to the author&apos;s own timeline cache. The same worker
              handles deletes (ZREM from follower timelines) and retweets. Kafka parallelism lets the fleet
              absorb peak fan-out without blocking tweet creation.
            </p>
          </section>

          <section>
            <p>We&apos;ll walk through Search Service + Elasticsearch next on the diagram.</p>
            <h3>Search Service + Elasticsearch</h3>
            <p>
              Search indexing is a near-real-time consumer on <code>tweet-events</code> — not the full search
              product (see #12), but enough to keep tweet discovery fresh within seconds of publish. Each indexed
              document carries tweet ID, author, content, hashtags, mentions, timestamp, and an engagement score
              for BM25 text relevance combined with recency and engagement boosts at query time.
            </p>
          </section>

          <section>
            <p>We&apos;ll walk through Trending topics (out of scope — see #43) next on the diagram.</p>
            <h3>Trending topics (out of scope — see #43)</h3>
            <p>
              Velocity-based hashtag trending (Flink sliding windows, Count-Min Sketch) is a separate problem.
              This design publishes <code>tweet-events</code> to Kafka so a downstream trending service can consume
              them, but we do not implement trending computation here — focus the interview on timeline merge and fan-out.
            </p>
          </section>

          <section>
            <p>The follow graph drives fan-out scope.</p>
            <h3>Social Graph Service</h3>
            <p>
              Follow and unfollow relationships live in a dedicated Social Graph Service. MySQL holds durable
              storage; Redis caches <code>followers:{'\u007b'}user_id{'\u007d'}</code> sets for fast fan-out
              lookups and <code>follow_set</code> per user for lazy unfollow filtering at read time. The fan-out
              worker calls this service on every tweet; timeline reads call it to filter stale entries from users
              no longer followed.
            </p>
          </section>

          <section>
            <p>Channel adapters isolate provider-specific retry logic.</p>
            <h3>Notification Service</h3>
            <p>
              Notifications are fully async — they never sit on the tweet-create critical path. A separate
              consumer group listens to <code>tweet-events</code>, <code>like-events</code>, and
              <code>follow-events</code>, triggering push (APNs/FCM), in-app alerts, and email digests. Similar
              events batch into a single notification (&quot;Alice and 15 others liked your tweet&quot;) to
              avoid spamming users during viral moments.
            </p>
          </section>

          <section>
            <p>The read API serves pre-computed boards — no computation on the hot path.</p>
            <h3>ML Ranking Service</h3>
            <p>
              Home timeline is ranked, not purely reverse-chronological. After the k-way merge produces candidate
              tweet IDs, a lightweight gradient-boosted model scores each by recency, engagement velocity, user
              affinity, content type, and author verification status — all under 10ms for a page of candidates.
              If the ranker is unavailable, Timeline Service falls back to reverse-chronological order (the
              &quot;Latest Tweets&quot; toggle).
            </p>
          </section>

          <section>
            <p>Analytics runs on a separate SLA from the hot path.</p>
            <h3>Analytics Pipeline</h3>
            <p>
              Engagement signals feed back into ranking offline. Flink aggregates <code>tweet-events</code>,
              <code>like-events</code>, and <code>follow-events</code> into ClickHouse for creator dashboards
              and feature engineering. This pipeline is read-only with respect to timeline serving — it never
              blocks the hot path.
            </p>
          </section>

          <section>
            <p>The event bus decouples producers from consumers and buffers traffic spikes.</p>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              <code>tweet-events</code> is the hub topic: fan-out, search indexing, notifications, and analytics
              each run as independent consumer groups on the same stream. Trending velocity computation is out
              of scope here — see #43 — but that service would consume the same topic downstream.
            </p>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>

        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <p>Tweet compose and timeline fetch are your two core endpoints. Show cursor pagination.</p>
          <section>
            <h3>Post Tweet</h3>
            <CodeBlock language="http" code={postTweetExample} />
          </section>
          <section>
            <h3>Get Home Timeline</h3>
            <CodeBlock language="http" code={timelineExample} />
          </section>
          <section>
            <h3>Get User Timeline</h3>
            <CodeBlock language="http" code={userTimelineExample} />
          </section>
          <section>
            <h3>Search</h3>
            <CodeBlock language="http" code={searchExample} />
          </section>
          <section>
            <h3>Like / Retweet</h3>
            <CodeBlock language="http" code={`POST /api/v1/tweets/{tweet_id}/like
POST /api/v1/tweets/{tweet_id}/retweet`} />
          </section>
          <section>
            <h3>Get Trending</h3>
            <p className="text-sm">
              Trending computation is out of scope for this design — see <strong>#43 Trending Topics</strong>.
              The endpoint below illustrates the API shape a downstream trending service would expose.
            </p>
            <CodeBlock language="http" code={trendingExample} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>

        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>Tweets by ID, timelines by user ID, follow graph as a separate store.</p>
          <section>
            <h3>MySQL (Sharded by tweet_id): Tweets</h3>
            <CodeBlock language="sql" code={tweetsSchema} />
          </section>
          <section>
            <h3>Cassandra: User Timeline</h3>
            <CodeBlock language="sql" code={userTimelineSchema} />
          </section>
          <section>
            <h3>Redis: Home Timeline Cache</h3>
            <CodeBlock language="text" code={`Key:    timeline:home:{user_id}
Type:   Sorted Set
Members: tweet_id
Scores:  timestamp
Max:     800 entries
TTL:     48 hours`} />
          </section>
          <section>
            <h3>Redis: Trending Topics (downstream — see #43)</h3>
            <p className="text-sm">
              This timeline design does not compute trending scores. A separate trending service (#43) would
              consume <code>tweet-events</code> and maintain per-country sorted sets like the schema below.
            </p>
            <CodeBlock language="text" code={`Key:    trending:{country_code}
Type:   Sorted Set
Members: hashtag
Scores:  trend_score`} />
          </section>
          <section>
            <h3>Elasticsearch: Tweet Search Index</h3>
            <CodeBlock language="json" code={elasticSchema} />
          </section>
          <section>
            <h3>MySQL: Social Graph</h3>
            <CodeBlock language="sql" code={followsSchema} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>Celebrity fan-out, hot tweets, and timeline staleness are what break first at scale.</p>
          <h3>General</h3>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={[
              { concern: "Tweet never lost", solution: "Written to MySQL/Cassandra with replication before ack" },
              { concern: "Fan-out lag", solution: "Kafka buffers events; fan-out workers catch up after recovery" },
              { concern: "Redis timeline loss", solution: "Reconstructable from DB (fan-out service can rebuild)" },
              { concern: "Celebrity fan-out storm", solution: "Hybrid model avoids this entirely" },
              { concern: "Search index lag", solution: "Consumers process Kafka with at-least-once semantics; Elasticsearch is eventually consistent" },
              { concern: "Delete propagation", solution: "Tweet deletion published to Kafka → fan-out service removes from timelines + search index marked as deleted" },
              { concern: "Hot tweet (viral)", solution: "Cache full tweet object in distributed Redis; use read replicas" },
            ]}
          />

          <h3>Specific: Handling Tweet Deletion</h3>
          <ol>
            <li>Mark tweet as <code>is_deleted = true</code> in DB (soft delete)</li>
            <li>Publish <code>tweet-deleted</code> event to Kafka</li>
            <li>Fan-out service removes tweet_id from all followers' Redis timelines (async, eventual)</li>
            <li>Search service removes from Elasticsearch index</li>
            <li>Client-side: on receiving deleted tweet_id, removes from UI</li>
          </ol>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>Trending topics, media attachments, and mute/block filters round out a strong answer.</p>
          <section>
            <h3>Related problems</h3>
            <p>
              The hybrid fan-out pattern is covered generically in <strong>#06 News Feed</strong> — this article adds
              retweet dedup, list feeds, and ranked merge. Search indexing overlaps <strong>#12 Search Engine</strong>;
              trending velocity is <strong>#43 Trending Topics</strong>.
            </p>
          </section>

          <section>
            <h3>Real-Time Feed Updates</h3>
            <ul>
              <li>Use Server-Sent Events (SSE) for "new tweets" indicator</li>
              <li>Don't push every tweet in real-time (bandwidth waste)</li>
              <li>Instead: send "12 new tweets" notification, user pulls to refresh</li>
            </ul>
          </section>

          <section>
            <h3>Tweet Thread / Conversation View</h3>
            <ul>
              <li>Recursive data model: <code>reply_to</code> forms a tree</li>
              <li>To render a thread: fetch root tweet, then all replies recursively</li>
              <li>Optimize with a <code>conversation_id</code> field → fetch all tweets in a conversation in one query</li>
            </ul>
          </section>

          <section>
            <h3>Content Moderation</h3>
            <ul>
              <li>Pre-publish: ML classifier checks for hate speech, spam, misinformation</li>
              <li>Post-publish: User reports → moderation queue → human review</li>
              <li>Automated actions: Shadow ban (reduce visibility), warning labels, account suspension</li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Fan-out decision: push vs pull vs hybrid (5 min)</li>
                <li>Celebrity threshold + Redis timeline cache (6 min)</li>
                <li>Home timeline merge at read time (5 min)</li>
                <li>Tweet write path + Kafka fan-out worker (5 min)</li>
                <li>Capacity math: write amplification (4 min)</li>
              </ul>
            </li>
              <li>Open with fan-out on write vs read — this single decision shapes storage, latency, and celebrity handling for the entire design.</li>
              <li>Propose the hybrid model: precompute timelines for normal users (&lt;10K followers), merge celebrity tweets at read time for power users.</li>
              <li>Store home timelines in Redis sorted sets (tweet_id as score) for O(log N) range reads with cursor-based pagination.</li>
              <li>Walk through the home timeline merge: fetch precomputed feed + query recent tweets from followed celebrities + k-way merge by timestamp.</li>
              <li>Apply Sharding and Partitioning by user_id for tweet storage and timeline caches to isolate hot accounts.</li>
              <li>Use Back-of-the-Envelope Estimation on write amplification: 500M tweets/day × 200 avg followers = 100B fan-out writes — justify the hybrid threshold.</li>
              <li>Common pitfall: fan-out on write for all users including celebrities, stalling the post API for minutes during high-follower events.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <p>Push vs pull fan-out for home timeline — defend your hybrid threshold.</p>
          <section>
            <h3>Home Timeline Assembly: The Merge Walkthrough</h3>
            <CodeBlock language="text" code={`User B opens home feed. B follows 300 normal users + 5 celebrities.

Step 1: Fetch pre-computed timeline from Redis (1 ms)
  ZREVRANGEBYSCORE timeline:home:{B} +inf -inf LIMIT 0 200
  → Returns ~200 tweet_ids from fan-out-on-write results
  These are tweets from B's 300 normal followees, already placed here
  at write time by the Fan-out Service.

Step 2: Fetch celebrity tweets (5 parallel Redis calls, 2 ms)
  For each celebrity B follows:
    ZREVRANGEBYSCORE timeline:user:{celeb_id} {now} {now - 24h} LIMIT 0 20
  → Returns ~100 recent tweet_ids from 5 celebrities
  These were NOT pre-computed into B's timeline (fan-out-on-read)

Step 3: Merge and Rank (5 ms in-process)
  Combine 200 + 100 = 300 candidate tweet_ids

  For each candidate, compute ranking score:
    score = α × recency + β × engagement + γ × affinity + δ × content_type

    recency:      decay function → tweets from 5 min ago > 5 hours ago
    engagement:   like_count + 2 × retweet_count + 3 × reply_count
    affinity:     how often does B interact with this author?
                  (likes, replies, profile views in last 30 days)
    content_type: photos > text > links (engagement data shows this)

  Sort by score → top 20 for the first page

  Reverse-chronological as fallback:
    If user has algorithmic timeline disabled → sort by timestamp only
    (Twitter's "Latest Tweets" toggle)

Step 4: Hydrate tweet objects (3 ms)
  For each of top 20 tweet_ids:
    Fetch full tweet from Tweet Cache (Redis hash):
      HGETALL tweet:{tweet_id}
    If cache miss → fetch from Cassandra, populate cache

  Attach: author profile (from User Cache), engagement counts,
          whether B has liked/retweeted it, conversation thread context

Step 5: Return to client (total: ~12 ms)
  {
    "tweets": [ fully hydrated tweet objects ],
    "next_cursor": "tweet_id_of_200th_item"
  }

Why the merge doesn't bottleneck:
  Pre-computed (step 1): O(1) Redis read for the common case
  Celebrity fetch (step 2): only 5 calls, not 5 million
  Ranking (step 3): 300 candidates × simple arithmetic = microseconds
  The genius: 99.9% of the work (fan-out to 300 followees) was done at WRITE time`} />
          </section>

          <section>
            <h3>The Celebrity Threshold: 10K Followers, Why?</h3>
            <CodeBlock language="text" code={`Fan-out-on-write cost per tweet:
  1 tweet × N followers = N Redis ZADD operations

  N = 100 followers:   100 ZADDs → < 1 ms → trivially fast
  N = 10,000:          10K ZADDs → ~10 ms → acceptable
  N = 100,000:         100K ZADDs → ~100 ms → starting to hurt
  N = 50,000,000:      50M ZADDs → ~50 seconds → IMPOSSIBLE per tweet

  Celebrity tweets: 10-50 per day × 50M ZADDs = 500M-2.5B writes/day from ONE user
  That's more than the entire non-celebrity fan-out combined.

Threshold choice:
  At 10K: fan-out cost is ~10 ms → acceptable with batching
  Below 10K: 99.9% of users, and their fan-out completes in < 10 ms
  Above 10K: ~0.1% of users, but they generate 80%+ of fan-out writes

  Dynamic threshold: can be tuned per system load
    During low traffic (2 AM): raise to 50K (pre-compute more)
    During peak (Super Bowl): lower to 5K (reduce fan-out load)

Fallback if fan-out is slow:
  Fan-out workers lag behind (spike in tweets)
  User opens feed → pre-computed timeline is stale (missing recent tweets)
  Solution: Timeline Service detects staleness (last_updated > 30s ago)
    → falls back to fan-out-on-read for ALL followees (not just celebrities)
    → slower but always fresh
    → cached result used for subsequent reads until fan-out catches up`} />
          </section>

          <section>
            <h3>Delete Propagation: The Consistency Challenge</h3>
            <CodeBlock language="text" code={`User tweets → fan-out to 5000 followers → user deletes tweet

Deletion must undo the fan-out:
  1. Mark tweet as deleted in DB (soft delete, instant)
  2. Publish tweet-deleted event to Kafka
  3. Fan-out Service: for each of 5000 followers:
       ZREM timeline:home:{follower} {tweet_id}
     This takes ~5 ms (same speed as fan-out-on-write)
  4. Remove from Elasticsearch search index

Problem: between steps 1 and 3, some followers may still SEE the tweet
  They fetch their timeline → tweet_id is there → hydrate from cache →
  cache still has the tweet? Maybe.

  Solution: Tweet Cache check
    During hydration (Step 4 of timeline assembly):
    Fetch tweet from cache → check is_deleted flag → if deleted, skip
    Even if timeline still has the tweet_id, it's filtered out at read time

    Belt and suspenders: deletion in timeline (eventual) + filtering at read (immediate)

Celebrity tweet deletion:
  Celebrity deletes tweet → no fan-out to undo (was never written to followers)
  Just mark as deleted in DB → when followers do fan-out-on-read,
  the celebrity's timeline no longer includes it → naturally disappears`} />
          </section>
        </div>
      ),
    },
  ],
};
