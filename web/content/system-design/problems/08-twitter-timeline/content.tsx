import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";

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



const kafkaEventDesign = `Topic: twitter_timeline-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "twitter_timeline-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: twitter_timeline-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Timeline and Tweet Service (Twitter): async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrorsForProblem("08-twitter-timeline");
export const content: ProblemContent = {
  slug: "08-twitter-timeline",
  category: "social",
  difficulty: "medium",
  stars: 3,
  title: "Design a Timeline and Tweet Service (Twitter)",
  order: 8,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Post a tweet</strong>: Text (280 chars), images, videos, links</li>
          <li><strong>User timeline</strong>: View a user's own tweets (profile page)</li>
          <li><strong>Home timeline (feed)</strong>: Aggregated tweets from followed users, ranked</li>
          <li><strong>Follow / Unfollow</strong> users</li>
          <li><strong>Like, Retweet, Reply, Quote Tweet</strong></li>
          <li><strong>Search tweets</strong> by keyword, hashtag, user</li>
          <li><strong>Trending topics</strong>: Real-time trending hashtags and topics</li>
          <li><strong>Notifications</strong>: Mentions, likes, retweets, new followers</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Home timeline loads in &lt; 200 ms</li>
          <li><strong>High Availability</strong>: 99.99%</li>
          <li><strong>Scalability</strong>: 400M+ DAU, 500M tweets/day</li>
          <li><strong>Eventual Consistency</strong>: Acceptable for timeline (few seconds delay OK)</li>
          <li><strong>Read-Heavy</strong>: 100× more reads than writes</li>
          <li><strong>Real-time</strong>: Trending topics and search index updated within seconds</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <CapacityTable rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <>
          <AsciiDiagram diagram={architectureAscii} />
          <h3>Hybrid Fan-Out Strategy (Same as News Feed: Critical for Twitter)</h3>
          <p>Twitter's core architectural challenge:</p>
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
          <section>
            <h3>Tweet Service</h3>
            <ul>
              <li>Validates tweet (280 char limit, content moderation)</li>
              <li>Stores tweet in MySQL/Cassandra</li>
              <li>Uploads media to S3 + CDN</li>
              <li>Publishes to Kafka <code>tweet-events</code> topic</li>
            </ul>
          </section>

          <section>
            <h3>Timeline Service</h3>
            <ul>
              <li>Serves home timeline and user timeline requests</li>
              <li><strong>Home timeline</strong>: Reads from Redis Sorted Set (pre-computed) + celebrity merge</li>
              <li><strong>User timeline</strong>: Direct Cassandra query <code>WHERE user_id = X ORDER BY created_at DESC</code></li>
              <li>Enriches tweet IDs with full tweet data (from Tweet Cache or DB)</li>
            </ul>
          </section>

          <section>
            <h3>Fan-Out Service</h3>
            <ul>
              <li>Kafka consumer group processing <code>tweet-events</code></li>
              <li>For each tweet: queries Social Graph for follower list → writes tweet_id to each follower's Redis timeline</li>
              <li><strong>Performance</strong>: With Kafka parallelism, can process 100B fan-out writes/day</li>
              <li><strong>Handles</strong>: New tweet, delete tweet (remove from timelines), retweet</li>
            </ul>
          </section>

          <section>
            <h3>Search Service + Elasticsearch</h3>
            <ul>
              <li><strong>Indexing</strong>: Consumes from Kafka → indexes tweets in Elasticsearch in near real-time</li>
              <li><strong>Schema</strong>: <code>{'\u007b'}tweet_id, user_id, content, hashtags, mentions, created_at, engagement_score{'\u007d'}</code></li>
              <li><strong>Query</strong>: Full-text search + filters (hashtag, user, date range)</li>
              <li><strong>Relevance</strong>: BM25 text relevance + recency boost + engagement boost</li>
            </ul>
          </section>

          <section>
            <h3>Trending Service + Apache Flink</h3>
            <ul>
              <li><strong>Purpose</strong>: Identify trending hashtags and topics in real-time</li>
              <li><strong>How Flink processes trends</strong>:
                <ol>
                  <li>Consume tweet events from Kafka</li>
                  <li>Extract hashtags and keywords</li>
                  <li>Sliding window aggregation (count per 5-minute window, sliding by 1 minute)</li>
                  <li>Calculate velocity: <code>trend_score = current_window_count / previous_window_count</code></li>
                  <li>Top-K: Maintain a min-heap of top 50 trending topics</li>
                  <li>Output to Redis sorted set for serving</li>
                </ol>
              </li>
              <li><strong>Heavy Hitters / Count-Min Sketch</strong>: For approximate counting of very high-cardinality hashtags with bounded memory</li>
            </ul>
          </section>

          <section>
            <h3>Social Graph Service</h3>
            <ul>
              <li>Stores follow/following relationships</li>
              <li><strong>Redis</strong>: For fast lookups during fan-out (<code>followers:{'\u007b'}user_id{'\u007d'}</code> → SET)</li>
              <li><strong>MySQL</strong>: Durable storage for relationships</li>
            </ul>
          </section>

          <section>
            <h3>Notification Service</h3>
            <ul>
              <li>Consumes events from Kafka (<code>tweet-events</code>, <code>like-events</code>, <code>retweet-events</code>, <code>follow-events</code>)</li>
              <li><strong>Triggers</strong>:
                <ul>
                  <li><code>@mention</code> in a tweet → push notification to mentioned user</li>
                  <li>Like/retweet → notification to tweet author (batched: "Alice and 15 others liked your tweet")</li>
                  <li>New follower → "X started following you"</li>
                  <li>Reply → notification to parent tweet author</li>
                </ul>
              </li>
              <li><strong>Channels</strong>: APNs (iOS), FCM (Android), in-app notification tab, email digest (daily/weekly)</li>
              <li><strong>Batching</strong>: Collapse multiple similar events to avoid notification spam (e.g., 50 likes → 1 push)</li>
            </ul>
          </section>

          <section>
            <h3>ML Ranking Service</h3>
            <ul>
              <li>Timeline is NOT purely reverse-chronological: it's ranked by relevance</li>
              <li><strong>Features</strong>: tweet recency, engagement velocity (likes/retweets per minute), user affinity (how often you interact with author), content type (image/video/text), author verification status</li>
              <li><strong>Model</strong>: Lightweight gradient boosted tree for online scoring (&lt; 10ms per candidate set)</li>
              <li><strong>Fallback</strong>: If ranking service is unavailable → return reverse-chronological feed</li>
            </ul>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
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
            <h3>Redis: Trending Topics</h3>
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
          <h3>General</h3>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={[
              { concern: "Tweet never lost", solution: "Written to MySQL/Cassandra with replication before ack" },
              { concern: "Fan-out lag", solution: "Kafka buffers events; fan-out workers catch up after recovery" },
              { concern: "Redis timeline loss", solution: "Reconstructable from DB (fan-out service can rebuild)" },
              { concern: "Celebrity fan-out storm", solution: "Hybrid model avoids this entirely" },
              { concern: "Search index lag", solution: "Consumers process Kafka with at-least-once semantics; Elasticsearch is eventually consistent" },
              { concern: "Trending accuracy", solution: "Flink checkpointing ensures exactly-once processing; Count-Min Sketch allows bounded error" },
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
          <section>
            <h3>Trending Algorithm Deep Dive</h3>
            <ul>
              <li><strong>Not just "most tweets"</strong>: that would always show popular permanent hashtags</li>
              <li><strong>Velocity-based</strong>: <code>score = (count_in_current_window - count_in_previous_window) / count_in_previous_window</code></li>
              <li>Topics with sudden spikes rank higher than consistently popular ones</li>
              <li>Filter out spam/bot-generated trends</li>
              <li>Geo-specific trends (per country/city)</li>
            </ul>
          </section>

          <section>
            <h3>Count-Min Sketch for Trending</h3>
            <ul>
              <li>Memory-efficient probabilistic data structure</li>
              <li>Uses d hash functions mapping to w counters (d × w matrix)</li>
              <li>On increment: hash hashtag with each of d functions, increment corresponding counters</li>
              <li>On query: take minimum of d counter values (overcounts, never undercounts)</li>
              <li>Space: ~1 MB can track millions of unique hashtags with &lt; 1% error</li>
            </ul>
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
