import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Total players", calculation: "Given (assumption documented in value)", value: "100M" },
  { metric: "Active players per leaderboard", calculation: "Given (assumption documented in value)", value: "10M" },
  { metric: "Score updates / sec (peak)", calculation: "From Score updates / day ÷ 86400 (+ peak factor in value)", value: "100K" },
  { metric: "Top-K queries / sec", calculation: "From Top-K queries / day ÷ 86400 (+ peak factor in value)", value: "50K" },
  { metric: "Rank lookup queries / sec", calculation: "From Rank lookup queries / day ÷ 86400 (+ peak factor in value)", value: "200K" },
  { metric: "Leaderboards (total)", calculation: "Given", value: "~1,000" },
  { metric: "Memory per leaderboard", calculation: "Given", value: "~1.5 GB" },
];

const faultToleranceRows = [
  { technique: "Redis persistence", application: "RDB snapshots + AOF → recover on restart" },
  { technique: "Redis Cluster", application: "3 masters + 3 replicas; auto-failover" },
  { technique: "Rebuild from Kafka", application: "If Redis lost → replay score events → rebuild leaderboard" },
  { technique: "Read replicas", application: "Separate read replicas for top-K (heavy read load)" },
  { technique: "Leaderboard rotation", application: "Weekly reset → archive to PostgreSQL → DEL key" },
];

const redisSortedSet = `ZADD lb:weekly {score} {user_id}           → O(log N) insert/update
ZREVRANK lb:weekly {user_id}               → O(log N) get user's rank
ZREVRANGE lb:weekly 0 99 WITHSCORES        → O(log N + K) top K
ZINCRBY lb:weekly {delta} {user_id}        → O(log N) atomic increment
ZREVRANGE lb:weekly rank-5 rank+5          → O(log N + K) neighbors

Internal: Skip List — balanced probabilistic data structure
  10M members: ~20 operations per query (log₂(10M) ≈ 23)
  Each operation: ~1µs → total: ~20µs per query
  Memory: ~1.5 GB for 10M entries (key + score + overhead)`;

const tieBreaking = `Problem: Two users have score=1000 → who ranks higher?
Rule: Earlier achievement = higher rank

Implementation: Encode timestamp into the score
  score_key = score × 10^10 + (MAX_TIMESTAMP - actual_timestamp)

Example (MAX_TIMESTAMP = 9999999999, must be < 10^10 so it never
         disturbs the score ordering):
  User A: score=1000 at t=100 → key = 1000_0000000000 + 9999999899
  User B: score=1000 at t=200 → key = 1000_0000000000 + 9999999799
  User A's key > User B's key → User A ranks higher ✓`;

const scaling = `Approach 1: Single Redis Sorted Set (recommended up to ~100M)
  100M × 150 bytes = 15 GB → fits in single large Redis instance
  All operations still O(log N) ≈ O(27)

Approach 2: Sharded by Score Range (for > 100M)
  Shard 0: scores 0-999 → Redis instance 0
  Shard N: scores 9000-9999 → Redis instance N
  Top-K: query highest shard → get top from that shard
  Rank: sum counts in all higher shards + ZREVRANK within shard

Approach 3: Fenwick Tree / Binary Indexed Tree (for percentile rank)
  Score range [0, MAX_SCORE] → array of counts
  rank(score) = prefix_sum(MAX_SCORE) - prefix_sum(score)
  O(log S) where S = max score range, regardless of user count`;

const leaderboardRotation = `Problem: At midnight, rotate weekly leaderboard

Naive approach (WRONG):
  At 00:00:
    1. ZRANGEBYSCORE → snapshot top 10K to PostgreSQL
    2. DEL lb:weekly
    3. New week begins
  Race: score update arrives between step 1 and 2 → lost forever

Correct approach: Key rotation with grace period ⭐
  Leaderboard key includes time bucket: lb:weekly:2026-W11
  At 00:00:
    1. Update "current week" pointer: SET current_lb_week "2026-W12"
    2. All NEW scores go to lb:weekly:2026-W12
    3. Background job: snapshot old to PostgreSQL
    4. After snapshot confirmed: DEL old key
  ✓ No race: "current week" atomically switches with SET`;

const leaderboardApi = `# Score updates
POST /api/leaderboard/{lb_id}/score
{ "user_id": "u_123", "score_delta": 50 }

# Read operations
GET /api/leaderboard/{lb_id}/top?k=100            → Top K players
GET /api/leaderboard/{lb_id}/rank/{user_id}        → User's rank + score
GET /api/leaderboard/{lb_id}/around/{user_id}?n=10 → 10 above + 10 below
GET /api/leaderboard/{lb_id}/friends/{user_id}     → Rank among friends
GET /api/leaderboard/{lb_id}/percentile/{user_id}  → "Top 5%" info

# Historical
GET /api/leaderboard/{lb_id}/history?date=2026-03-01 → Archived standings`;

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
| Redis Sorted Set ⭐ | O(log N + K) | O(log N) | O(log N) | RAM | Low |
| Fenwick Tree | O(S) | O(log S) | O(log S) | RAM | Medium |
| Pre-computed ranks | O(1) | O(1) | O(N) recompute | RAM | High |

Redis Sorted Set wins because:
  1. O(log N) for ALL operations — no trade-offs
  2. Built-in ZREVRANK for instant rank lookup
  3. ZREVRANGE for top-K in one command
  4. ZINCRBY for atomic score updates
  5. Fits in memory for realistic user counts (100M = 15 GB)`;



const kafkaEventDesign = `Topic: score-events
  Partitions: 64 (partition by leaderboard_id)
  Partition key: leaderboard_id (per-board ordering for replay)
  Retention: 7 days (Redis rebuild buffer after failover)
  Producers: Score Writer after ZINCRBY/ZADD succeeds
  Payload: {lb_id, user_id, delta, new_score, tiebreak_key, timestamp}
  Consumers: analytics pipeline, cross-region sync, PostgreSQL audit log

Topic: leaderboard-snapshots
  Low volume; emitted on weekly rotation
  Consumers: History Service → PostgreSQL archive of top 10K

Score update path: validate → Redis ZINCRBY (< 1ms) → publish score-events → 200
  Rank reads never touch Kafka; Kafka enables rebuild if Redis shard is lost`;

const commonApiErrors = buildApiErrors(["search"], []);
export const content: ProblemContent = {
  slug: "95-leaderboard-system",
  category: "data-analytics",
  difficulty: "medium",
  companies: ["Sony","Microsoft","Apple","Riot Games"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["13-redis-patterns-for-interview-systems","09-sharding-and-partitioning","12-caching-patterns-and-invalidation","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "95-leaderboard-system",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch25": "Redis ZSET per board. ZADD O(log N). ZREVRANK for rank lookup.",
    "arch50": "100K score updates/sec, 50K top-K queries/sec, 200K rank lookups/sec. ~1,000 boards.",
    "arch75": "Shard by board_id, time-scoped boards, tie-breaking via composite score."
  },
  "preamble": {
    "prompt": "Design a leaderboard system for 100M players with 100K score updates/sec peak, 50K top-K queries/sec, and 200K rank lookups/sec across ~1,000 leaderboards.",
    "clarifyingQuestions": [
      { "question": "Global leaderboard or per-game/per-season boards?", "why": "~1,000 boards at 10M players each = 1.5 GB memory per board in Redis." },
      { "question": "Exact ranks or approximate top-K acceptable?", "why": "ZREVRANK is O(log N) exact; Count-Min Sketch approximates for 100M+ players." },
      { "question": "Time-scoped boards (daily/weekly) — reset or rolling window?", "why": "Daily reset needs new ZSET per day; rolling window needs score decay." },
      { "question": "Tie-breaking rule when scores are equal?", "why": "Composite score = score + (1 - timestamp/max_time) ensures earliest achiever ranks higher." }
    ],
    "inScope": [
      "Redis sorted sets",
      "Rank queries",
      "Sharded leaderboards",
      "Time-scoped boards",
      "Tie-breaking",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Full catalog/search infrastructure (#12)",
      "Payment checkout flow (#24)",
      "Fraud and abuse ML pipelines"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for leaderboard system in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    { "question": "How would you design Redis sorted sets?", "answer": "Invariant: score updates and top-K queries are fast. Redis ZSET per board: ZADD board:{id} score member (O(log N)). ZREVRANGE for top-K (O(log N + K)). 100K updates/sec across ~1,000 boards = ~100 updates/sec per board. Memory: 10M players × 16 bytes ≈ 1.5 GB per board. Pipeline ZADD for batch updates.", "level": "senior" },
    { "question": "How would you design rank queries?", "answer": "Invariant: player sees their exact rank instantly. ZREVRANK board:{id} player_id → O(log N). 200K rank lookups/sec. Cache rank in application memory with 5s TTL (invalidate on score update). Alternative (scan all scores) is O(N) — breaks at 10M players.", "level": "senior" },
    { "question": "How would you design sharded leaderboards?", "answer": "Invariant: no single Redis instance holds all boards. Shard by board_id hash across Redis cluster (16 shards). Each shard handles ~62 boards. Global board: shard players by hash(player_id), merge top-K from each shard via heap merge O(K × shards). Periodic global merge every 60s for display.", "level": "senior" },
    { "question": "How would you design time-scoped boards?", "answer": "Invariant: daily/weekly boards reflect only recent performance. Daily: new ZSET key board:{id}:2026-06-30, TTL 48h. Weekly: board:{id}:week-26. Rolling window: score decay ZADD with current timestamp; background job removes entries older than 7 days. Reset at midnight UTC via cron creating new ZSET.", "level": "staff" },
    { "question": "How would you design tie-breaking?", "answer": "Invariant: tied scores have deterministic, fair ordering. Composite score = score + (1 - achieved_at / MAX_TIMESTAMP) × 0.0001. Higher composite = better rank. Earlier timestamp wins ties. Store achieved_at in separate HASH; compute composite on ZADD. Players never see fractional scores.", "level": "staff" },
    { "question": "What is the first thing that breaks as traffic grows 10×?", "answer": "Hot board shard — popular game's board gets 10× updates on one Redis shard. Fix: dedicated Redis instance for top 10 boards, read replicas for rank queries, write-through cache. Alert on single-shard ops > 50K/sec.", "level": "senior" }
  ],
  "evolution": [
    { "phase": "Phase 1 — Single Redis ZSET", "description": "One global leaderboard in Redis. ZADD/ZREVRANGE/ZREVRANK. Works for < 1M players.", "components": ["Redis ZSET", "Basic API", "Top-100 query"], "trigger": "Memory exceeds single Redis node or 100K updates/sec" },
    { "phase": "Phase 2 — Sharded boards", "description": "~1,000 boards sharded across Redis cluster. Time-scoped boards. Tie-breaking.", "components": ["Redis cluster (16 shards)", "Per-board ZSETs", "Daily/weekly board rotation", "Composite score tie-break"], "trigger": "Global board merge latency > 500ms" },
    { "phase": "Phase 3 — Massive scale", "description": "100M players, approximate top-K for global board, dedicated hot board instances.", "components": ["Count-Min Sketch for approximate ranks", "Dedicated Redis for hot boards", "Async global merge", "Score decay for rolling windows"], "trigger": "Exact global rank computation exceeds 1s at 100M players" }
  ],
  "operational": {
    "slos": [
      { "metric": "Score update latency p99", "target": "< 5ms", "rationale": "100K updates/sec; ZADD must be near-instant" },
      { "metric": "Top-K query latency p99", "target": "< 10ms", "rationale": "50K top-K queries/sec; ZREVRANGE is O(log N + K)" },
      { "metric": "Rank lookup latency p99", "target": "< 5ms", "rationale": "200K rank lookups/sec; ZREVRANK with cache" },
      { "metric": "Board freshness", "target": "< 1 second after score update", "rationale": "Players expect immediate rank change after scoring" }
    ],
    "incidents": [
      { "scenario": "Redis shard failover loses recent scores", "detection": "Board scores drop; ZSET size decreases after failover", "mitigation": "Redis AOF persistence; replay score events from Kafka buffer; reconcile from PostgreSQL audit log" },
      { "scenario": "Hot board overwhelms single shard", "detection": "Shard CPU > 90%; update latency p99 > 50ms", "mitigation": "Migrate hot board to dedicated Redis instance; add read replica for queries" },
      { "scenario": "Daily board reset fails at midnight", "detection": "New day board key not created; cron job failure alert", "mitigation": "Idempotent board creation; fallback to previous day's board with warning; manual trigger" }
    ],
    "costDrivers": ["Redis cluster memory (~1.5 GB × 1,000 boards)", "Kafka score event buffer (durability)", "Global board merge compute", "Read replicas for hot boards"],
    "multiRegion": "Leaderboards regional (players compete within region for latency). Global board: async merge across regions every 60s. Redis per region; cross-region merge via Kafka score events."
  }
} as any,
  title: "Design a Leaderboard System",
  order: 95,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer which leaderboard scopes matter — global top-K, friends-only, and &quot;my rank among 100M players&quot; are three different read patterns. Clarify tie-breaking rules and whether boards reset daily, weekly, or seasonally before you commit to a Redis key design.</p>
          <ul>
          <li><strong>Real-time global leaderboard</strong> showing top-K users by score</li>
          <li><strong>User can query their own rank</strong> among millions of players</li>
          <li><strong>Update scores in real time</strong> (increment, set, decay)</li>
          <li><strong>Multiple leaderboards</strong>: daily, weekly, seasonal, all-time, per-game-mode</li>
          <li><strong>Friends leaderboard</strong>: rank among friends only</li>
          <li><strong>Historical leaderboards</strong>: view past week/season final standings</li>
          <li><strong>Tie-breaking</strong>: same score → earlier achievement time ranks higher</li>
          <li><strong>Percentile ranking</strong>: "You are in the top 5% of all players"</li>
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
          <p>Your interviewer will stress-test write throughput and read latency under peak gameplay — 100K score updates/sec is the harder number than top-K display. They will also probe whether eventual consistency of 1–2 seconds is acceptable; say that explicitly so you do not over-engineer strong consistency or cross-shard transactions.</p>
          <ul>
          <li><strong>Low Latency</strong>: Top-K query &lt; 10ms; rank lookup &lt; 50ms</li>
          <li><strong>High Write Throughput</strong>: 100K score updates/sec during peak</li>
          <li><strong>Consistency</strong>: Eventual consistency OK (1-2 second delay acceptable)</li>
          <li><strong>Scalability</strong>: 100M+ players per leaderboard</li>
          <li><strong>Availability</strong>: 99.99%: leaderboard is core game feature</li>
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
          <p>Redis sorted-set memory scales with player count × boards — run the math before assuming one global ZSET fits. Sharding by score range or user_id prefix is the staff-level follow-up when ZREVRANK latency degrades.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>Walk your interviewer through the write path first: game server posts a score delta, the leaderboard service runs ZINCRBY on a Redis sorted set, and Kafka logs the event for rebuild and analytics. This path must stay under 5 ms at 100K updates/sec.</p>
          <p>The read path is separate: ZREVRANGE returns top-K in O(log N + K), ZREVRANK answers &quot;where am I?&quot; in O(log N). At 100M players, exact rank lookup in Redis is feasible; sorting on every read in PostgreSQL is not.</p>
          <p>Shard by board_id across a Redis cluster when ~1,000 boards × 1.5 GB each exceeds single-node memory. Hot boards get dedicated shards; historical snapshots land in PostgreSQL after weekly rotation.</p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Ask whether exact global rank is required or approximate top-5% is enough — that single answer decides between ZREVRANK and bucketed percentile histograms at 100M scale.</p>
          </div>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>Redis sorted sets are the entire design in one data structure — lead with ZADD/ZINCRBY semantics, then tie-breaking (encode timestamp in the score&apos;s fractional bits), then sharding when a single board exceeds memory or hot-key limits.</p>
          <section>
            <p>Redis sorted sets are the canonical leaderboard primitive — I lead with ZADD and ZINCRBY semantics because every other design choice hangs off this data structure.</p>
            <h3>Redis Sorted Set: Core Data Structure</h3>
            <CodeBlock language="text" code={redisSortedSet} />
          </section>

          <section>
            <p>Once scores tie, the interviewer will ask who ranks higher — encode the achievement timestamp into the score so ordering is deterministic without a second sort pass.</p>
            <h3>Tie-Breaking Mechanism</h3>
            <CodeBlock language="text" code={tieBreaking} />
          </section>

          <section>
            <p>When a single board outgrows one Redis node or hot-key limits, I walk through sharding strategies — score-range shards, global heap merge, or Fenwick trees for percentile-only queries.</p>
            <h3>Scaling Beyond 100M Members</h3>
            <CodeBlock language="text" code={scaling} />
            <p>
              Global board merge at 100M players: heap-merge top-K from 16 shards costs O(K × 16) ≈ 1.6K ZREVRANGE ops every 60s — ~27ms compute but 15 GB RAM if held in one ZSET.
              Exact global ZREVRANK at 100M is O(log 100M) ≈ 27 hops × 200K lookups/sec = Redis CPU bound; use Count-Min Sketch for approximate rank on global board only.
              Async merge every 60s trades 60s staleness for sub-second read path — acceptable for display boards, not for payout-critical ranks.
            </p>
          </section>

          <section>
            <p>Friends leaderboards are a filtered read, not a separate data structure — fetch friend IDs from the social graph and pipeline ZSCORE calls, then sort in application memory.</p>
            <h3>Friends Leaderboard</h3>
            <p>Fetch all friend IDs from social graph, ZSCORE lb:weekly {"{friend_id}"} for each friend (pipelined), sort in application. Cost: O(F) where F = friend count.</p>
          </section>

          <section>
            <p>Percentile rank (&quot;top 5%&quot;) is a staff-level follow-up at billion-player scale — exact ZREVRANK works up to ~100M; beyond that, bucketed histograms give O(1) lookup with acceptable error.</p>
            <h3>Percentile Rank at Scale</h3>
            <p>Approach 1: ZCARD + ZREVRANK (exact, two Redis calls). Approach 2: Maintain 1000 score buckets, each tracking count. percentile = sum(buckets above user's score) / total_users. O(1) lookup, refreshed every 1 minute.</p>
          </section>
          <section>
            <p>Kafka is the durability layer behind Redis — if a shard fails, replay score events to rebuild the board without losing player progress.</p>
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
          <p>Separate write APIs (game server posts score deltas) from read APIs (client fetches top-K and self-rank). Batch score updates where possible — each ZINCRBY is cheap, but 100K/sec adds up on a single hot board.</p>
          <section>
            <CodeBlock language="http" code={leaderboardApi} />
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
          <CodeBlock language="sql" code={dbSchema} />
          <section>
            <h3>Kafka (Score Events)</h3>
            <CodeBlock language="text" code={`Topic: score-events (partition by leaderboard_id)
  { "lb_id": "weekly:game1", "user_id": "u_123", "delta": 50,
    "new_score": 1250, "tiebreak_key": 9999999500, "timestamp": "..." }

Consumers: Redis rebuild on failover, analytics, cross-region sync`} />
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
          <ContentTable headers={["Technique", "Application"]} rows={faultToleranceRows} />

          <section>
            <h3>Leaderboard Rotation: Race Condition</h3>
            <CodeBlock language="text" code={leaderboardRotation} />
          </section>

          <section>
            <h3>Cache Stampede</h3>
            <p>Many users request top-K simultaneously. Solution: Read from Redis replicas (eventual consistency OK). If Redis master fails → replica promotes in ~seconds.</p>
          </section>

          <section>
            <h3>Score Tampering</h3>
            <p>Server validates scores (never trust client-submitted scores). Anti-cheat: anomaly detection (score increase too fast → flag + review).</p>
          </section>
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
            <h3>Score Decay</h3>
            <p>Inactive players sit at top forever → leaderboard feels stale. Solutions: Separate leaderboards with time windows (weekly resets), daily decay job (ZINCRBY), or recency-weighted score.</p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Redis ZSET per board (8 min)</li>
                <li>ZADD O(log N) (9 min)</li>
                <li>ZREVRANK for rank lookup (8 min)</li>
              </ul>
            </li>
              <li>Explain Redis sorted set (ZADD/ZREVRANK) as the canonical leaderboard structure for O(log N) updates.</li>
              <li>Cover sharded leaderboards for global vs friends vs weekly scopes.</li>
              <li>Discuss approximate rank at billion-player scale via HyperLogLog or bucketed tiers.</li>
              <li>Mention async score updates from game events via queue — don&apos;t block gameplay on leaderboard write.</li>
              <li>Cover tie-breaking policy (timestamp, user_id) and state it explicitly.</li>
              <li>Common pitfall: SQL ORDER BY on every read — relational DB cannot serve real-time global rankings at scale.</li>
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
            <h3>Why Redis Sorted Set Wins</h3>
            <CodeBlock language="text" code={whyRedisWins} />
          </section>

          <section>
            <h3>Multi-Game, Multi-Region at Scale</h3>
            <p>2,500 leaderboards × 1.5 GB avg = 3.75 TB. Won't fit in single Redis cluster. Solution: Shard by leaderboard_id (consistent hashing). Hot leaderboards (&gt; 1M active): dedicated Redis shard. Cold (&lt; 100K): shared.</p>
          </section>

          <section>
            <h3>Percentile at 1B+ Players</h3>
            <p>Score Histogram: 1000 buckets × 8 bytes = 8 KB. Accuracy ±0.1%. Update: decrement old bucket, increment new. Precompute prefix sums → O(1) lookup. This is how games like Candy Crush show "Top 5%" without 15 GB Redis sorted sets.</p>
          </section>
        </div>
      ),
    },
  ],
};
