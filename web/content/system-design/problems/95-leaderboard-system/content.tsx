import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "Total players", value: "100M" },
  { metric: "Active players per leaderboard", value: "10M" },
  { metric: "Score updates / sec (peak)", value: "100K" },
  { metric: "Top-K queries / sec", value: "50K" },
  { metric: "Rank lookup queries / sec", value: "200K" },
  { metric: "Leaderboards (total)", value: "~1,000" },
  { metric: "Memory per leaderboard", value: "~1.5 GB" },
];

const faultToleranceRows = [
  { technique: "Redis persistence", application: "RDB snapshots + AOF â†’ recover on restart" },
  { technique: "Redis Cluster", application: "3 masters + 3 replicas; auto-failover" },
  { technique: "Rebuild from Kafka", application: "If Redis lost â†’ replay score events â†’ rebuild leaderboard" },
  { technique: "Read replicas", application: "Separate read replicas for top-K (heavy read load)" },
  { technique: "Leaderboard rotation", application: "Weekly reset â†’ archive to PostgreSQL â†’ DEL key" },
];

const redisSortedSet = `ZADD lb:weekly {score} {user_id}           â†’ O(log N) insert/update
ZREVRANK lb:weekly {user_id}               â†’ O(log N) get user's rank
ZREVRANGE lb:weekly 0 99 WITHSCORES        â†’ O(log N + K) top K
ZINCRBY lb:weekly {delta} {user_id}        â†’ O(log N) atomic increment
ZREVRANGE lb:weekly rank-5 rank+5          â†’ O(log N + K) neighbors

Internal: Skip List â€” balanced probabilistic data structure
  10M members: ~20 operations per query (logâ‚‚(10M) â‰ˆ 23)
  Each operation: ~1Âµs â†’ total: ~20Âµs per query
  Memory: ~1.5 GB for 10M entries (key + score + overhead)`;

const tieBreaking = `Problem: Two users have score=1000 â†’ who ranks higher?
Rule: Earlier achievement = higher rank

Implementation: Encode timestamp into the score
  score_key = score Ã— 10^10 + (MAX_TIMESTAMP - actual_timestamp)

Example:
  User A: score=1000 at t=100 â†’ key = 1000_0000000000 + 9999999989999
  User B: score=1000 at t=200 â†’ key = 1000_0000000000 + 9999999979999
  User A's key > User B's key â†’ User A ranks higher âœ“`;

const scaling = `Approach 1: Single Redis Sorted Set (recommended up to ~100M)
  100M Ã— 150 bytes = 15 GB â†’ fits in single large Redis instance
  All operations still O(log N) â‰ˆ O(27)

Approach 2: Sharded by Score Range (for > 100M)
  Shard 0: scores 0-999 â†’ Redis instance 0
  Shard N: scores 9000-9999 â†’ Redis instance N
  Top-K: query highest shard â†’ get top from that shard
  Rank: sum counts in all higher shards + ZREVRANK within shard

Approach 3: Fenwick Tree / Binary Indexed Tree (for percentile rank)
  Score range [0, MAX_SCORE] â†’ array of counts
  rank(score) = prefix_sum(MAX_SCORE) - prefix_sum(score)
  O(log S) where S = max score range, regardless of user count`;

const leaderboardRotation = `Problem: At midnight, rotate weekly leaderboard

Naive approach (WRONG):
  At 00:00:
    1. ZRANGEBYSCORE â†’ snapshot top 10K to PostgreSQL
    2. DEL lb:weekly
    3. New week begins
  Race: score update arrives between step 1 and 2 â†’ lost forever

Correct approach: Key rotation with grace period â­
  Leaderboard key includes time bucket: lb:weekly:2026-W11
  At 00:00:
    1. Update "current week" pointer: SET current_lb_week "2026-W12"
    2. All NEW scores go to lb:weekly:2026-W12
    3. Background job: snapshot old to PostgreSQL
    4. After snapshot confirmed: DEL old key
  âœ“ No race: "current week" atomically switches with SET`;

const leaderboardApi = `# Score updates
POST /api/leaderboard/{lb_id}/score
{ "user_id": "u_123", "score_delta": 50 }

# Read operations
GET /api/leaderboard/{lb_id}/top?k=100            â†’ Top K players
GET /api/leaderboard/{lb_id}/rank/{user_id}        â†’ User's rank + score
GET /api/leaderboard/{lb_id}/around/{user_id}?n=10 â†’ 10 above + 10 below
GET /api/leaderboard/{lb_id}/friends/{user_id}     â†’ Rank among friends
GET /api/leaderboard/{lb_id}/percentile/{user_id}  â†’ "Top 5%" info

# Historical
GET /api/leaderboard/{lb_id}/history?date=2026-03-01 â†’ Archived standings`;

const dbSchema = `-- PostgreSQL (Historical Snapshots)
CREATE TABLE leaderboard_snapshots (
    leaderboard_id TEXT,
    snapshot_date  DATE,
    rank           INT,
    user_id        UUID,
    score          BIGINT,
    PRIMARY KEY (leaderboard_id, snapshot_date, rank)
);

-- Redis (Active Leaderboard)
-- ZADD lb:weekly:game1 {score_with_tiebreak} {user_id}
-- HSET user:display:{user_id} name "Alice" avatar_url "..." level 42`;

const whyRedisWins = `| Solution | Top-K | User Rank | Update | Memory | Complexity |
|---|---|---|---|---|---|---|
| MySQL ORDER BY score | O(N log N) | O(N) | O(log N) | Disk | High |
| Redis Sorted Set â­ | O(log N + K) | O(log N) | O(log N) | RAM | Low |
| Fenwick Tree | O(S) | O(log S) | O(log S) | RAM | Medium |
| Pre-computed ranks | O(1) | O(1) | O(N) recompute | RAM | High |

Redis Sorted Set wins because:
  1. O(log N) for ALL operations â€” no trade-offs
  2. Built-in ZREVRANK for instant rank lookup
  3. ZREVRANGE for top-K in one command
  4. ZINCRBY for atomic score updates
  5. Fits in memory for realistic user counts (100M = 15 GB)`;

export const content: ProblemContent = {
  slug: "95-leaderboard-system",
  title: "Design a Leaderboard System",
  order: 95,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
      content: (
        <ul>
          <li><strong>Real-time global leaderboard</strong> showing top-K users by score</li>
          <li><strong>User can query their own rank</strong> among millions of players</li>
          <li><strong>Update scores in real time</strong> (increment, set, decay)</li>
          <li><strong>Multiple leaderboards</strong>: daily, weekly, seasonal, all-time, per-game-mode</li>
          <li><strong>Friends leaderboard</strong>: rank among friends only</li>
          <li><strong>Historical leaderboards</strong>: view past week/season final standings</li>
          <li><strong>Tie-breaking</strong>: same score â†’ earlier achievement time ranks higher</li>
          <li><strong>Percentile ranking</strong>: "You are in the top 5% of all players"</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Top-K query &lt; 10ms; rank lookup &lt; 50ms</li>
          <li><strong>High Write Throughput</strong>: 100K score updates/sec during peak</li>
          <li><strong>Consistency</strong>: Eventual consistency OK (1-2 second delay acceptable)</li>
          <li><strong>Scalability</strong>: 100M+ players per leaderboard</li>
          <li><strong>Availability</strong>: 99.99% â€” leaderboard is core game feature</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "âŠž",
      content: (
        <ContentTable headers={["Metric", "Calculation", "Value"]} rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "â¬¡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "â‡Œ",
      content: (
        <div className="stack-md">
          <section>
            <h3>Redis Sorted Set â€” Core Data Structure</h3>
            <CodeBlock language="text" code={redisSortedSet} />
          </section>

          <section>
            <h3>Tie-Breaking Mechanism</h3>
            <CodeBlock language="text" code={tieBreaking} />
          </section>

          <section>
            <h3>Scaling Beyond 100M Members</h3>
            <CodeBlock language="text" code={scaling} />
          </section>

          <section>
            <h3>Friends Leaderboard</h3>
            <p>Fetch all friend IDs from social graph, ZSCORE lb:weekly {"{friend_id}"} for each friend (pipelined), sort in application. Cost: O(F) where F = friend count.</p>
          </section>

          <section>
            <h3>Percentile Rank at Scale</h3>
            <p>Approach 1: ZCARD + ZREVRANK (exact, two Redis calls). Approach 2: Maintain 1000 score buckets, each tracking count. percentile = sum(buckets above user's score) / total_users. O(1) lookup, refreshed every 1 minute.</p>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "APIs",
      icon: "{ }",
      content: (
        <CodeBlock language="http" code={leaderboardApi} />
      ),
    },
    {
      type: "data-model",
      title: "Data Models",
      icon: "â—«",
      content: (
        <div className="stack-md">
          <CodeBlock language="sql" code={dbSchema} />
          <section>
            <h3>Kafka (Score Events)</h3>
            <CodeBlock language="text" code={`Topic: score-events
  Key: user_id
  Value: { "lb_id": "weekly:game1", "user_id": "u_123", "delta": 50,
           "new_score": 1250, "timestamp": "..." }`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "â›¨",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Technique", "Application"]} rows={faultToleranceRows} />

          <section>
            <h3>Leaderboard Rotation â€” Race Condition</h3>
            <CodeBlock language="text" code={leaderboardRotation} />
          </section>

          <section>
            <h3>Cache Stampede</h3>
            <p>Many users request top-K simultaneously. Solution: Read from Redis replicas (eventual consistency OK). If Redis master fails â†’ replica promotes in ~seconds.</p>
          </section>

          <section>
            <h3>Score Tampering</h3>
            <p>Server validates scores (never trust client-submitted scores). Anti-cheat: anomaly detection (score increase too fast â†’ flag + review).</p>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "â—Ž",
      content: (
        <div className="stack-md">
          <section>
            <h3>Score Decay</h3>
            <p>Inactive players sit at top forever â†’ leaderboard feels stale. Solutions: Separate leaderboards with time windows (weekly resets), daily decay job (ZINCRBY), or recency-weighted score.</p>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Deep Dive: Engineering Trade-offs",
      icon: "â‡†",
      content: (
        <div className="stack-md">
          <section>
            <h3>Why Redis Sorted Set Wins</h3>
            <CodeBlock language="text" code={whyRedisWins} />
          </section>

          <section>
            <h3>Multi-Game, Multi-Region at Scale</h3>
            <p>2,500 leaderboards Ã— 1.5 GB avg = 3.75 TB. Won't fit in single Redis cluster. Solution: Shard by leaderboard_id (consistent hashing). Hot leaderboards (&gt; 1M active): dedicated Redis shard. Cold (&lt; 100K): shared.</p>
          </section>

          <section>
            <h3>Percentile at 1B+ Players</h3>
            <p>Score Histogram: 1000 buckets Ã— 8 bytes = 8 KB. Accuracy Â±0.1%. Update: decrement old bucket, increment new. Precompute prefix sums â†’ O(1) lookup. This is how games like Candy Crush show "Top 5%" without 15 GB Redis sorted sets.</p>
          </section>
        </div>
      ),
    },
  ],
};
