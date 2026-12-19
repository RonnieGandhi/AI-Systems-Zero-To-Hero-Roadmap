import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, Formula, FormulaList, FlowList } from "@/content/components";

const capacityRows = [
  { metric: "Total players", calculation: "Given", value: "100M" },
  { metric: "Active players per leaderboard", calculation: "Given, used as the sizing figure for every board", value: "10M" },
  { metric: "Score updates / sec (peak)", calculation: "Given peak, which spreads to ~100 per board per second over ~1,000 boards", value: "100K" },
  { metric: "Top-K queries / sec", calculation: "Given peak, served from read replicas", value: "50K" },
  { metric: "Rank lookup queries / sec", calculation: "Given peak, one ZREVRANK each", value: "200K" },
  { metric: "Leaderboards (total)", calculation: "Given baseline (the multi-game, multi-region case grows to 2,500)", value: "~1,000" },
  { metric: "Memory per leaderboard", calculation: "10M members x ~150 bytes", value: "~1.5 GB" },
  { metric: "Total Redis memory (baseline)", calculation: "~1,000 boards x 1.5 GB", value: "~1.5 TB" },
  { metric: "Memory per Redis master", calculation: "~1.5 TB / 16 masters", value: "~94 GB" },
  { metric: "Single global board", calculation: "100M members x ~150 bytes", value: "15 GB" },
];

const faultToleranceRows = [
  { technique: "Redis persistence", application: "RDB snapshots plus the AOF let a restarted node recover its data from disk" },
  { technique: "Redis Cluster", application: "16 masters, each with one replica, and automatic failover promotes the replica when a master dies" },
  { technique: "Rebuild from Kafka", application: "If Redis is lost, replaying the score events from Kafka rebuilds the leaderboard" },
  { technique: "Read replicas", application: "Separate read replicas absorb the heavy top-K read load" },
  { technique: "Leaderboard rotation", application: "At the weekly reset, writes move to the new week's key, the old key is archived to PostgreSQL, and only then is it removed with DEL" },
];

const redisCommands = `# {key} = lb:weekly:game1:2026-W12
ZADD {key} {score} {user_id}              # O(log N) insert or update
ZREVRANK {key} {user_id}                  # O(log N) get the user's 0-based rank
ZREVRANGE {key} 0 99 WITHSCORES           # O(log N + K) top K (deprecated since Redis 6.2 in favor of ZRANGE {key} 0 99 REV WITHSCORES)
ZINCRBY {key} {delta} {user_id}           # O(log N) atomic increment, for boards without the tie-break composite
ZREVRANGE {key} {max(0, rank - 5)} {rank + 5}  # O(log N + K) neighbors, clamp at 0 because negative indexes count from the end`;

const compositeUpdate = `-- KEYS[1] = board key, ARGV[1] = user_id, ARGV[2] = delta, ARGV[3] = now in whole seconds
local MAX_TS = 9999999999
local cur = redis.call('ZSCORE', KEYS[1], ARGV[1])
local raw = 0
if cur then
  local low = math.fmod(tonumber(cur), 1e10)   -- exact, unlike a division
  raw = (tonumber(cur) - low) / 1e10
end
raw = raw + tonumber(ARGV[2])
local composite = raw * 1e10 + (MAX_TS - tonumber(ARGV[3]))
redis.call('ZADD', KEYS[1], composite, ARGV[1])
return { raw, composite }`;

const leaderboardApi = `# Score update from a game server
POST /api/leaderboard/{lb_id}/score
Content-Type: application/json

{ "user_id": "u_123", "score_delta": 50 }

# Top K players
GET /api/leaderboard/{lb_id}/top?k=100

# User's rank and score
GET /api/leaderboard/{lb_id}/rank/{user_id}

# 10 above and 10 below the user
GET /api/leaderboard/{lb_id}/around/{user_id}?n=10

# Rank among friends
GET /api/leaderboard/{lb_id}/friends/{user_id}

# Percentile, for example "Top 5%"
GET /api/leaderboard/{lb_id}/percentile/{user_id}

# Archived standings
GET /api/leaderboard/{lb_id}/history?date=2026-03-01`;

const pgSchema = `-- PostgreSQL (Historical Snapshots)
CREATE TABLE leaderboard_snapshots (
    leaderboard_id TEXT,
    snapshot_date  DATE,
    rank           INT,
    user_id        UUID,
    score          BIGINT,
    PRIMARY KEY (leaderboard_id, snapshot_date, rank)
);`;

const redisActive = `# Active leaderboard: one sorted set per board and period
ZADD lb:weekly:game1:2026-W12 {score_with_tiebreak} {user_id}

# Display data for each row of the board
HSET user:display:{user_id} name "Alice" avatar_url "..." level 42`;

const whyRedisRows = [
  { solution: "MySQL ORDER BY score", topK: "O(N log N) unindexed, O(log N + K) with a score index", userRank: "O(N) COUNT of higher scores", update: "O(log N) with an index", memory: "Disk", complexity: "High" },
  { solution: "Redis Sorted Set (chosen)", topK: "O(log N + K)", userRank: "O(log N)", update: "O(log N)", memory: "RAM", complexity: "Low" },
  { solution: "Fenwick Tree", topK: "O(S)", userRank: "O(log S)", update: "O(log S)", memory: "RAM", complexity: "Medium" },
  { solution: "Pre-computed ranks", topK: "O(1)", userRank: "O(1)", update: "O(N) recompute", memory: "RAM", complexity: "High" },
];

const kafkaPayload = `{
  "lb_id": "weekly:game1",
  "user_id": "u_123",
  "delta": 50,
  "new_score": 1250,
  "tiebreak_key": 9999999500,
  "timestamp": 499
}`;

export const content: ProblemContent = {
  slug: "95-leaderboard-system",
  quickCard: {
    kind: "hld",
    archetype: "A write-heavy score stream with cheap rank reads. Keep every board in a Redis sorted set so update, rank and top-K all stay logarithmic.",
    decisions: [
      { choice: "One Redis sorted set per leaderboard", why: "`ZREVRANK` is O(log N) and `ZREVRANGE` is O(log N + K), while an SQL rank is an O(N) `COUNT` of higher scores." },
      { choice: "Encode the timestamp into the score for tie-breaking", why: "`score x 10^10 + (MAX_TIMESTAMP - timestamp)` ranks the earlier achiever higher, exact in float64 below 900K." },
      { choice: "Time-bucketed keys with a current-week pointer", why: "Keys like `lb:weekly:game1:2026-W12` switch atomically with one `SET`, so rotation cannot drop an in-flight score." },
      { choice: "Kafka `score-events` partitioned by `leaderboard_id`", why: "It is the rebuild source if a Redis shard is lost. Rank reads never touch Kafka." },
      { choice: "Shard by board id and give hot boards dedicated instances", why: "About 1,000 boards at 1.5 GB each outgrow one node, and a popular game cannot starve the rest." },
    ],
    numbers: [
      { label: "peak score updates per second", value: "100K" },
      { label: "rank lookups per second", value: "200K" },
      { label: "memory per board of 10M players", value: "~1.5 GB" },
      { label: "single sorted set at 100M players", value: "15 GB" },
    ],
    failures: [
      { what: "Midnight rotation deletes the key and loses a late score", fix: "Write new scores to the next week's key, snapshot the old one to PostgreSQL in the background, and `DEL` it only after the snapshot is confirmed." },
      { what: "A Redis shard fails over and loses recent scores", fix: "Recover from RDB plus AOF, replay `score-events` from Kafka, and reconcile against the PostgreSQL audit log." },
      { what: "A hot board overwhelms its shard", fix: "Migrate the board to a dedicated Redis instance and add a read replica to serve top-K and rank queries." },
    ],
    followUps: [
      "Exact global rank is too costly at 100M players. What do you give up to make it cheap?",
      "How do you build a friends leaderboard without a second data structure?",
      "How do you stop a cheater from posting inflated scores?",
    ],
  },
  category: "data-analytics",
  difficulty: "medium",
  companies: ["Sony", "Microsoft", "Apple", "Riot Games"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["13-redis-patterns-for-interview-systems", "09-sharding-and-partitioning", "12-caching-patterns-and-invalidation", "31-system-design-interview-patterns"],
  seniorDepth: {
    slug: "95-leaderboard-system",
    targetLevel: "staff",
    sheetGuidance: {
      arch25:
        "Draw one Redis sorted set per board and period, and explain why ZADD, ZREVRANK and ZREVRANGE are O(log N) or O(log N + K) while an SQL rank is an O(N) COUNT and an unindexed ORDER BY is O(N log N). Show the capacity math of 10M members x ~150 bytes = ~1.5 GB per board and ~1,000 boards = ~1.5 TB.",
      arch50:
        "Add the tie-break encoding `score x 10^10 + (MAX_TIMESTAMP - timestamp)` together with its float64 limit, the weekly key rotation with the current_lb_week pointer, and the Kafka score-events log that rebuilds a lost shard.",
      arch75:
        "Cover splitting one 100M-member board across 16 shards with a heap merge, approximate global rank from a 1,000 bucket score histogram (and why not a Count-Min Sketch), hot board isolation, and what breaks first at 10x traffic.",
    },
    preamble: {
      prompt:
        "Design a leaderboard for a multiplayer game with 100M players. Game servers post score updates at a peak of 100K per second, clients read the top K at 50K queries per second and their own rank at 200K lookups per second, across about 1,000 boards (daily, weekly, seasonal and per game mode). When two players tie on score, the one who reached it first ranks higher.",
      clarifyingQuestions: [
        {
          question: "Do players need their exact global rank, or is an approximate percentile enough?",
          why: "Exact rank means ZREVRANK on a sorted set of up to 100M members, which is O(log N), with log₂(100M) of about 27, per call at 200K calls per second. A percentile such as the top 5% can come from a 1,000 bucket histogram that fits in 8 KB, so this answer decides whether the global board needs an exact structure at all.",
        },
        {
          question: "Which boards exist, and does each one reset or roll?",
          why: "Daily, weekly, seasonal and all-time boards each need their own time-bucketed key such as lb:weekly:game1:2026-W12. A hard reset maps to key rotation with a current-week pointer, whereas a rolling window needs score decay and is a different design.",
        },
        {
          question: "How are ties broken, and how large can a raw score get?",
          why: "The composite `score x 10^10 + (MAX_TIMESTAMP - timestamp)` is stored as a float64, so it stays exact only while the raw score is below about 900K. Larger scores force a smaller timestamp field, which changes the encoding.",
        },
        {
          question: "How stale can a rank be, and does any rank drive a payout?",
          why: "A consistency budget of 1 to 2 seconds lets reads come from replicas and lets the merged global board lag by 60 seconds. A payout-critical rank cannot accept that lag, so it must be read from the master or recomputed from the Kafka log.",
        },
      ],
      inScope: [
        "One Redis sorted set per board and period with ZINCRBY, ZREVRANK and ZREVRANGE",
        "Tie-breaking by earlier achievement time with an exact float64 encoding",
        "Weekly key rotation that never drops an in-flight score",
        "Sharding by board id and splitting one oversized board",
        "Kafka score-events log for rebuilding a lost Redis shard",
        "Friends boards and percentile reads",
      ],
      outOfScope: [
        "Matchmaking and skill rating systems such as Elo",
        "Machine learning anti-cheat beyond basic server-side score validation",
        "Player profile and social graph storage (assume a friend list API exists)",
        "Reward and prize payout logic",
      ],
      assumptions: [
        "100M total players, with about 10M active members on a board sized at its maximum",
        "About 1,000 boards at ~150 bytes per sorted-set entry, so ~1.5 GB per board and ~1.5 TB in total",
        "Peak load of 100K score updates/sec, 50K top-K queries/sec and 200K rank lookups/sec",
        "Eventual consistency of 1 to 2 seconds is acceptable and availability is 99.99%",
        "Timestamps are whole seconds since the Unix epoch and stay below MAX_TIMESTAMP = 9999999999",
      ],
    },
    probes: [
      {
        question: "Why a Redis sorted set instead of SQL ORDER BY or precomputed ranks?",
        answer:
          "A sorted set is a skip list plus a hash, so ZADD, ZINCRBY and ZREVRANK are O(log N) and ZREVRANGE is O(log N + K), which is a handful of microseconds to a few tens of microseconds of server time at 10M members, far below the network round trip. Without an index on score, SQL ORDER BY with LIMIT costs O(N log N) for a full sort. With an index the top-K is cheap, but a single player's rank is a COUNT of higher scores that walks index entries, O(N) in the worst case, and the index adds write cost at 100K updates per second. Precomputed ranks turn every update into an O(N) recompute. The price is memory, because each member costs about 150 bytes, so a 10M player board takes ~1.5 GB and a 100M player board takes 15 GB.",
        level: "senior",
      },
      {
        question: "How do you break ties so the player who reached a score first ranks higher?",
        answer:
          "Encode the timestamp into the sorted-set score as `score x 10^10 + (MAX_TIMESTAMP - timestamp)` with MAX_TIMESTAMP = 9999999999. An earlier timestamp leaves a larger low part, so the earlier player gets the larger composite and ranks higher without a second sort pass. A plain ZINCRBY would add its delta to the whole composite and could not refresh the timestamp, so the Score Writer runs a small Lua script that decodes the raw score, adds the delta and writes a fresh composite, which Redis executes atomically. I would not use a fractional composite such as `score + (1 - timestamp / MAX) x 0.0001`, because adjacent seconds differ by about 10^-14 while a float64 near 1,000 only resolves about 10^-13, so the tie-break silently disappears. Two players with the same score and the same second still tie, and Redis then orders them by member string (descending for ZREVRANK and ZREVRANGE), which keeps the order deterministic. The timestamp comes from the Score Writer's clock in whole seconds, so clocks that disagree by a few seconds across writers or regions can reorder players who reached a score within that gap.",
        level: "senior",
      },
      {
        question: "What limits the tie-break encoding, and what do you change when scores get large?",
        answer:
          "Redis stores sorted-set scores as float64, which holds integers exactly only up to 2^53 = 9,007,199,254,740,992. Dividing 2^53 by the 10^10 multiplier means the raw score must stay below about 900K, otherwise two composites round to the same value and the tie-break is lost without any error. If scores can exceed that, shrink the timestamp field by counting seconds from the start of the board period. A weekly board has 604,800 seconds, so a 10^6 multiplier is enough and raw scores stay exact up to about 9 x 10^9. The cost is that the multiplier becomes part of the board definition and must never change in the middle of a period.",
        level: "staff",
      },
      {
        question: "A score update arrives while the weekly board is rotating. How do you avoid losing it?",
        answer:
          "The naive rotation snapshots the top 10K, deletes the key and loses any update that lands between those two steps. Instead the key carries the week, such as lb:weekly:game1:2026-W12, and rotation is a single atomic SET of the current_lb_week pointer. New scores go to the new key immediately, a background job snapshots the old key to PostgreSQL, and only after the snapshot is confirmed does it DEL the old key. A writer that read the old pointer just before the switch still lands in the old key, which is why the snapshot waits for a grace period.",
        level: "senior",
      },
      {
        question: "A Redis shard fails over and loses recent scores. How do you recover?",
        answer:
          "Replication is asynchronous, so the promoted replica is missing only the writes it had not yet received. The shard is restored from its RDB snapshot and AOF, then the affected boards replay score-events from Kafka, which keeps 7 days and partitions by leaderboard_id so each board replays in order. Replay writes the absolute new_score and tiebreak_key with ZADD, so applying an event twice is harmless, whereas re-applying deltas would double count. A reconciliation against the PostgreSQL audit log catches any remaining gap. A board that is older than the 7 day retention restores from RDB and AOF and replays only the tail, so it relies on the snapshots being recent.",
        level: "staff",
      },
      {
        question: "What breaks first when traffic grows 10x?",
        answer:
          "Ten times the load is 1M score updates/sec and 2M rank lookups/sec, and the first thing to break is a single hot board rather than the cluster total. A Redis master is single threaded, so the busiest board saturates its master while the others sit idle. Even a perfectly even spread would put 1M / 16 = ~62K updates/sec on each master, above the 50K ops/sec per shard alert level. The first fixes are batching and pipelining ZINCRBY in the Score Writer, adding read replicas for ZREVRANK and ZREVRANGE, and moving the hottest boards to dedicated instances.",
        level: "senior",
      },
      {
        question: "Exact rank on a 100M player board is CPU bound. What do you give up to make it cheap?",
        answer:
          "Memory is not the limit, because 100M x 150 bytes = 15 GB fits on one large instance. The pressure is CPU, since 200K ZREVRANK calls per second, each O(log N) with log₂(100M) of about 27, on top of the write load, can saturate a single-threaded Redis process. Read replicas help, but each one must hold the whole 15 GB board, and splitting the board by player hash makes an exact rank cost 16 counting calls instead of one. For the global board only, keep a score histogram of 1,000 buckets that takes 8 KB. Each update decrements the old bucket and increments the new one, prefix sums are rebuilt every minute, and a percentile or approximate rank is then a bucket lookup plus one array read, off by at most one bucket's share of players (0.1% when buckets are balanced). You give up exact rank on the global board and keep exact rank on every per-board sorted set. The reason it is a histogram and not a Count-Min Sketch is that a sketch only estimates how often one exact score occurs, and it only overestimates, so it cannot answer how many players have a higher score without a distribution structure on top.",
        level: "staff",
      },
      {
        question: "How do you serve global top-K when one board is split across shards?",
        answer:
          "Split the board by a hash of the player id into 16 sub-sets, one per master, and heap merge the top K from each shard. The merge reads about 1.6K entries for K = 100 (O(K x 16)), and it runs every 60 seconds. It loses nothing, because a player in the global top K must also be in the top K of their own sub-set, otherwise K better players in that sub-set would outrank them. The merge compares full composite scores, not raw scores, and breaks equal composites by member string in descending order to match what a single sorted set would return. That trades 60 seconds of staleness for a sub-second read path, which is fine for a display board but not for payout-critical ranks. Splitting by score range avoids the merge because top-K only queries the highest shard, but real score distributions are uneven, so some shards run much hotter than others.",
        level: "staff",
      },
      {
        question: "How do you build a friends leaderboard without a second data structure?",
        answer:
          "A friends board is a filtered read of the same sorted set. The service fetches the friend IDs from the social graph, pipelines one ZSCORE per friend (or sends one ZMSCORE, available since Redis 6.2), and sorts the results in application memory. The cost is O(F) commands plus an in-memory sort, where F is the friend count, so it suits friend lists but would not suit follower lists with millions of entries.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: One sorted set per board on a single Redis",
        description:
          "A thin Leaderboard Service applies scores synchronously to a single Redis primary, where each board is one sorted set served with ZINCRBY, ZREVRANK and ZREVRANGE. Ties break through the composite score, and RDB plus AOF give restart durability. This is enough for under 1M players.",
        components: ["Leaderboard Service", "Redis primary with RDB and AOF", "Composite score tie-break", "Top-K and rank API"],
        trigger: "Total board memory outgrows one node (each 10M member board is ~1.5 GB) or the write rate approaches 100K updates/sec.",
      },
      {
        phase: "Phase 2: Redis Cluster, time-bucketed keys and a Kafka log",
        description:
          "About 1,000 boards spread across 16 masters by board id, each master with a replica. Keys carry the period and rotate through the current_lb_week pointer, the Score Writer publishes score-events to Kafka (64 partitions, 7 days of retention), and the History Service snapshots the top 10K to PostgreSQL at each rotation.",
        components: ["Redis Cluster (16 masters with replicas)", "Time-bucketed keys and current_lb_week pointer", "Kafka score-events", "PostgreSQL snapshots", "Read replicas for top-K and rank"],
        trigger: "One hot board saturates its master (alert at 50K ops/sec), the global board merge takes longer than 500 ms, or exact global rank exceeds 1 s at 100M players.",
      },
      {
        phase: "Phase 3: Hot board isolation and approximate global rank",
        description:
          "Hot boards move to dedicated Redis instances with their own read replicas. The 100M member global board is split by player hash into 16 sub-sets with a heap-merged top-K every 60 seconds, and its percentile and approximate rank come from a 1,000 bucket histogram. Each region runs its own cluster and exchanges score-events through Kafka.",
        components: ["Dedicated Redis for hot boards", "Hash-split global board with heap merge", "Score histogram of 1,000 buckets", "Per-region clusters with cross-region Kafka sync"],
        trigger: "Ranks become payout critical or the player base reaches 1B+, where the histogram error and the 60 second staleness are no longer acceptable.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Score update latency p99",
          target: "< 5 ms",
          rationale: "The write path must stay under 5 ms at 100K updates/sec, and the Redis score script itself uses under 1 ms of that budget",
        },
        {
          metric: "Top-K query latency p99",
          target: "< 10 ms",
          rationale: "ZREVRANGE is O(log N + K) and the 50K queries/sec are served from read replicas",
        },
        {
          metric: "Rank lookup latency p99",
          target: "< 50 ms",
          rationale: "ZREVRANK is O(log N), only about 27 on the log₂ scale even at 100M members, so the budget is spent on the network, replica reads and the display name lookup at 200K lookups/sec",
        },
        {
          metric: "Board freshness p99",
          target: "< 2 s after a score update",
          rationale: "Matches the 1 to 2 second consistency budget for per-board reads, while the merged global top-K is the deliberate exception and refreshes every 60 seconds",
        },
        {
          metric: "Leaderboard availability",
          target: "99.99%",
          rationale: "The leaderboard is a core game feature, so a replica must promote within seconds instead of waiting for a restore",
        },
      ],
      incidents: [
        {
          scenario: "Redis shard failover loses recent scores",
          detection: "Board sizes (ZCARD) or top scores drop right after a failover, and the reconciliation against the PostgreSQL audit log reports mismatches",
          mitigation:
            "Restore the shard from RDB and AOF, replay score-events from Kafka for the affected boards, and reconcile the remainder against the PostgreSQL audit log.",
        },
        {
          scenario: "Hot board overwhelms a single shard",
          detection: "Shard CPU above 90%, update latency p99 above 50 ms, or single-shard ops above 50K/sec",
          mitigation:
            "Migrate the hot board to a dedicated Redis instance, add a read replica for top-K and rank queries, and pipeline ZINCRBY calls in the Score Writer.",
        },
        {
          scenario: "Weekly rotation fails at midnight",
          detection: "The current_lb_week pointer does not advance at 00:00, the snapshot job raises a failure alert, or the new week's key is empty while writes arrive",
          mitigation:
            "Make the pointer switch idempotent so it can be repeated, keep the old key until the snapshot is confirmed, fall back to the previous period's board with a warning, and trigger the snapshot job manually.",
        },
        {
          scenario: "A raw score outgrows the tie-break encoding",
          detection: "A check that decodes the low 10 digits of the composite and compares them with the event's tiebreak_key flags players whose timestamps no longer match",
          mitigation:
            "Cap raw scores below about 900K at the Score Writer, or switch the board to the period-relative encoding that uses a 10^6 multiplier, and rebuild the board from score-events.",
        },
      ],
      costDrivers: [
        "Redis memory of ~1.5 GB x ~1,000 boards = ~1.5 TB across 16 masters, plus the same again for replicas",
        "Kafka score-events retention of 7 days, which exists for rebuilds and audit",
        "Read replicas for hot boards and for the top-K and rank traffic",
        "Global board merge compute every 60 seconds",
      ],
      multiRegion:
        "Boards are regional so players compete within a region and writes stay local. Each region runs its own Redis Cluster, and score-events flow through Kafka for cross-region sync. The global board is built by an asynchronous merge across regions every 60 seconds, so a global rank can be up to 60 seconds stale while a regional rank stays inside the 1 to 2 second budget. This assumes each player has one home region. Then merging the regional top-K lists gives an exact global top K for the same reason as the shard merge, and a player who plays in several regions needs scores combined before merging.",
    },
  },
  title: "Design a Leaderboard System",
  order: 95,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer which leaderboard scopes matter. Global top-K, friends-only, and &quot;my rank among 100M players&quot; represent three distinct read patterns. Clarify tie-breaking rules and whether boards reset daily, weekly, or seasonally before you commit to a Redis key design.</p>
          <ul>
            <li><strong>Real-time global leaderboard</strong> showing top-K users by score</li>
            <li><strong>User can query their own rank</strong> among millions of players</li>
            <li><strong>Update scores in real time</strong> (increment, set, decay)</li>
            <li><strong>Multiple leaderboards</strong>: daily, weekly, seasonal, all-time, per-game-mode</li>
            <li><strong>Friends leaderboard</strong>: rank among friends only</li>
            <li><strong>Historical leaderboards</strong>: view past week/season final standings</li>
            <li><strong>Tie-breaking</strong>: when two players have the same score, the one who reached it earlier ranks higher</li>
            <li><strong>Percentile ranking</strong>: &quot;You are in the top 5% of all players&quot;</li>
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
          <p>Your interviewer will stress-test write throughput and read latency under peak gameplay, because 100K score updates/sec is a much harder requirement than top-K display. They will also probe whether eventual consistency of 1 to 2 seconds is acceptable. State that explicitly so you do not over-engineer strong consistency or cross-shard transactions.</p>
          <ul>
            <li><strong>Low Latency</strong>: Top-K query &lt; 10ms and rank lookup &lt; 50ms</li>
            <li><strong>High Write Throughput</strong>: 100K score updates/sec during peak</li>
            <li><strong>Consistency</strong>: Eventual consistency is acceptable, with a 1 to 2 second delay</li>
            <li><strong>Scalability</strong>: Up to 100M players on the largest (global) board, with about 10M active players on a typical board</li>
            <li><strong>Availability</strong>: 99.99%, because the leaderboard is a core game feature</li>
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
          <p>Redis sorted-set memory scales with player count x boards, so run the math before assuming one global ZSET fits. The baseline is ~1,000 boards at 10M members each, which is an upper bound because it sizes every board as if it were full. The multi-game, multi-region case later in this article grows that to 2,500 boards. The ~150 bytes per entry is an assumption for short member IDs, and the real figure depends on the member string length and Redis version, so verify it with MEMORY USAGE on a sample board. Sharding by score range or user_id prefix is the staff-level follow-up when ZREVRANK latency degrades.</p>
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
          <p>Walk your interviewer through the write path first. The game server posts a score delta, the leaderboard service runs ZINCRBY on a Redis sorted set, and Kafka logs the event for rebuild and analytics. This path must stay under 5 ms at 100K updates/sec.</p>
          <p>The read path is separate. ZREVRANGE returns top-K in O(log N + K), and ZREVRANK answers &quot;where am I?&quot; in O(log N). At 100M players, exact rank lookup in Redis is feasible, whereas sorting on every read in PostgreSQL is not.</p>
          <p>Shard by board_id across a Redis cluster of 16 masters, each with a replica, because ~1,000 boards x 1.5 GB each (~1.5 TB, or ~94 GB per master) exceeds single-node memory. Hot boards get dedicated shards, and historical snapshots land in PostgreSQL after each rotation.</p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Ask whether exact global rank is required or approximate top-5% is sufficient, because that single answer decides between ZREVRANK and bucketed percentile histograms at 100M scale.</p>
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
          <section>
            <h3>Redis Sorted Set: Core Data Structure</h3>
            <p>Redis sorted sets are the entire design in one data structure, so lead with ZADD and ZINCRBY semantics. Then cover tie-breaking, which encodes the timestamp into the score, and finally sharding for when a single board exceeds memory or hot-key limits. The patterns behind these commands are collected in <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">Redis Patterns for Interview Systems</Link>.</p>
            <CodeBlock language="redis" code={redisCommands} />
            <p>Internally, a sorted set combines a skip list with a hash table that maps each member to its score. With Redis&apos;s promotion probability of 1/4, search costs about <Formula inline>{String.raw`2 \times \log_2(N)`}</Formula> pointer hops:</p>
            <FormulaList items={[
              { label: "10M members", formula: String.raw`\log_2(10\mathrm{M}) \approx 23\ \mathrm{so\ about\ }47\mathrm{\ hops}` },
              { label: "100M members", formula: String.raw`\log_2(100\mathrm{M}) \approx 27\ \mathrm{so\ about\ }53\mathrm{\ hops}` },
            ]} />
            <p>Each hop is a pointer dereference, so a lookup takes microseconds of server time and the network round trip dominates what a client sees. The &quot;27&quot; quoted elsewhere on this page is log₂(100M), a proxy for that O(log N) cost, not a literal step count. Memory is ~1.5 GB for 10M entries, including the key, score and overhead.</p>
          </section>

          <section>
            <h3>Tie-Breaking Mechanism</h3>
            <p>Once scores tie, the interviewer will ask who ranks higher. Encoding the achievement timestamp into the score makes ordering deterministic without requiring a secondary sort pass.</p>
            <p>When two users have score=1000, the one who achieved it earlier ranks higher. Encode the timestamp into the score to implement that rule:</p>
            <Formula>{String.raw`\mathrm{score\_key} = \mathrm{score} \times 10^{10} + (\mathrm{MAX\_TIMESTAMP} - \mathrm{actual\_timestamp})`}</Formula>
            <p>For example, MAX_TIMESTAMP = 9999999999, which must be &lt; 10^10 so it never disturbs the score ordering. Timestamps are toy values here; real epoch seconds are about 1.8 x 10^9 today.</p>
            <FormulaList items={[
              { label: "User A: score=1000 at t=100", formula: String.raw`\mathrm{key} = 1000\_0000000000 + 9999999899 = 10009999999899` },
              { label: "User B: score=1000 at t=200", formula: String.raw`\mathrm{key} = 1000\_0000000000 + 9999999799 = 10009999999799` },
            ]} />
            <p>User A&apos;s key &gt; User B&apos;s key, so User A ranks higher.</p>
            <p>The same second can still produce two identical composites, and Redis then orders equal scores by comparing the member strings (in descending order for ZREVRANK and ZREVRANGE), so the user_id acts as the final deterministic tie-break. The timestamp comes from the Score Writer&apos;s clock in whole seconds, so writers or regions whose clocks differ by a few seconds can reorder players who reached a score within that gap.</p>
            <h4>Updating a composite score</h4>
            <p>A plain ZINCRBY adds its delta to the whole composite. It would bump the low timestamp digits instead of the raw score, and it could never refresh the timestamp to the moment the player reached the new score. On a board that uses the composite, the Score Writer therefore runs a small Lua script. Redis executes a script atomically, so reading the current composite, splitting off the raw score, adding the delta and writing the new composite cannot interleave with another update to the same player. The script costs O(log N), the same as a single ZADD, and boards that do not need tie-breaking can keep using ZINCRBY directly.</p>
            <CodeBlock language="lua" code={compositeUpdate} />
            <h4>Float64 precision limit</h4>
            <p>Redis stores sorted-set scores as float64, which represents integers exactly only up to 2^53. With a 10^10 multiplier the raw score must therefore stay below about 900K. Beyond that the low digits are rounded away and two players with different timestamps can receive the same composite, so the tie-break is lost without any error. When raw scores can grow past that bound, count seconds from the start of the board period instead of from the epoch, so the timestamp field shrinks to 604,800 values on a weekly board.</p>
            <FormulaList items={[
              { label: "Integer precision limit", formula: String.raw`2^{53} = 9007199254740992` },
              { label: "Composite score", formula: String.raw`\mathrm{score\_key} = \mathrm{score} \times 10^{10} + \mathrm{low\ part}\;(\mathrm{up\ to\ }9999999999)` },
              { label: "Raw-score boundary", formula: String.raw`2^{53} / 10^{10} \approx 900719.9` },
              { label: "score = 900718: safe cap of about 900K", formula: String.raw`\mathrm{at\ most\ }9007189999999999 < 2^{53}`, note: "The composite stays below 2^53, so the raw score remains exact at this safe cap." },
              { label: "score = 900719: no longer safe", formula: String.raw`\mathrm{can\ reach\ }9007199999999999 > 2^{53}` },
              { label: "score = 1000: inside the limit", formula: String.raw`\mathrm{score\_key} \approx 1.0 \times 10^{13}` },
              { label: "score = 1000000: adjacent seconds can collapse", formula: String.raw`\mathrm{score\_key} \approx 1.0 \times 10^{16} > 2^{53}`, note: "The spacing is 2 above 2^53." },
            ]} />
            <p>For a weekly board whose raw scores can exceed ~900K, use the period-relative variant:</p>
            <FormulaList items={[
              { label: "Period-relative encoding", formula: String.raw`\mathrm{score\_key} = \mathrm{score} \times 10^6 + (604799 - \mathrm{seconds\_since\_week\_start})` },
              { label: "Exact raw-score range", formula: String.raw`604800\mathrm{\ seconds\ per\ week} < 10^6,\quad 2^{53} / 10^6 \approx 9.0 \times 10^9` },
            ]} />
          </section>

          <section>
            <h3>Scaling Beyond 100M Members</h3>
            <p>When a single board outgrows one Redis node or hot-key limits, evaluate sharding strategies such as score-range shards, global heap merge, or Fenwick trees for percentile-only queries. The general options are covered in <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Database Sharding and Partitioning</Link>.</p>
            <h4>Approach 1: Single Redis Sorted Set (recommended up to ~100M)</h4>
            <Formula>{String.raw`100\mathrm{M} \times 150\mathrm{\ bytes} = 15\mathrm{\ GB}`}</Formula>
            <p>The board fits in a single large Redis instance. All operations remain O(log N), with log₂(100M) ≈ 27.</p>
            <h4>Approach 2: Sharded by Score Range (for &gt; 100M)</h4>
            <p>Shard 0 holds scores 0-999 on Redis instance 0, and shard N holds scores 9000-9999 on Redis instance N. Top-K queries the highest shard and gets the top entries from that shard. Rank is the sum of counts in all higher shards plus ZREVRANK within the user&apos;s shard.</p>
            <h4>Approach 3: Fenwick Tree / Binary Indexed Tree (for percentile rank)</h4>
            <p>Represent the score range [0, MAX_SCORE] as an array of counts:</p>
            <FormulaList items={[
              { label: "Players above a score", formula: String.raw`\mathrm{players\_above}(\mathrm{score}) = \mathrm{prefix\_sum}(\mathrm{MAX\_SCORE}) - \mathrm{prefix\_sum}(\mathrm{score})` },
              { label: "Rank", formula: String.raw`\mathrm{rank} = \mathrm{players\_above} + 1` },
            ]} />
            <p>This costs O(log S), where S is the maximum score range, regardless of user count.</p>
            <p>
              Memory alone does not force a split at 100M players, because 15 GB fits on one large instance. CPU is the pressure, since exact global ZREVRANK at 100M is O(log 100M), with log₂ of about 27, at 200K lookups/sec on top of the write load, which can saturate a single Redis process. Read replicas help, but each one must hold the whole 15 GB board. The global board is therefore split by a hash of the player id into 16 sub-sets, one per master, about 0.94 GB each, and the top-K is a heap merge of the top K from each shard. For K = 100 the merge reads 16 ZREVRANGE results of 100 entries each, which is about 1.6K entries (O(K x 16)), and it takes a few milliseconds when the 16 calls are issued in parallel, so a refresh every 60s costs almost nothing. The split does not shrink total memory, which stays 15 GB.
            </p>
            <p>
              The merge is exact, because a player in the global top K must also be in the top K of their own sub-set. Otherwise K better players in that same sub-set would outrank them. The merge has to compare the full composite scores and not the raw scores, and it breaks equal composites by member string in descending order, which matches what a single sorted set would return. An exact rank on a split board would need one ZCOUNT per sub-set, which is 16 calls per lookup, so exact rank stays on the per-board sets and the global board uses the approximate rank described next.
            </p>
            <p>
              For approximate rank on the global board only, use the score histogram described under percentile rank below. The async merge every 60s trades 60s of staleness for a sub-second read path, which is acceptable for display boards though not for payout-critical ranks.
            </p>
          </section>

          <section>
            <h3>Friends Leaderboard</h3>
            <p>Friends leaderboards are a filtered read rather than a separate data structure. The service fetches friend IDs from the <Link prefetch={false} href="/system-design/problems/51-social-graph-store" className="content-internal-link">Social Graph Store</Link>, pipelines ZSCORE calls for each friend, and sorts the results in application memory. The query cost scales as O(F) commands plus an in-memory sort, where F represents friend count.</p>
          </section>

          <section>
            <h3>Percentile Rank at Scale</h3>
            <p>Percentile rank (&quot;top 5%&quot;) is a common staff-level follow-up at massive scale. While exact ZREVRANK works up to roughly 100M members, keeping 1,000 score count buckets yields a constant-time lookup with a bounded error. Each bucket holds the number of players whose score falls in one score range, and each score update moves one player&apos;s count from the old bucket to the new one. The number of players above a user is the sum of the counts in all higher buckets plus an estimate for the part of the user&apos;s own bucket that sits above them, for example half of it. The percentile is that number divided by total players, and the prefix sums over the buckets are refreshed every minute so that each lookup is a bucket index calculation plus one array read.</p>
            <p>The error comes only from inside the user&apos;s own bucket, so it is at most that bucket&apos;s share of all players, which is about 0.1% when 1,000 buckets are balanced. Equal-width score ranges are balanced only for an even score distribution, so for a skewed one choose the boundaries from the observed quantiles and recompute them occasionally.</p>
            <p>The reason this is a histogram and not a Count-Min Sketch is that the two answer different questions. A Count-Min Sketch estimates how many times one specific key occurred, and its estimate can only be too high, never too low, because hash collisions add counts together. Rank asks how many players have a score higher than mine, which is a sum over a whole range of scores. A sketch cannot give that sum without a distribution structure on top of it (such as one sketch per dyadic range of scores), and summing many overestimated point counts would stack their errors. A histogram is that distribution structure in its simplest form. It stores counts per score range, so the sum over the higher ranges is exactly what rank needs.</p>
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Kafka acts as the durability layer behind Redis. If a Redis shard fails, score events are replayed to rebuild the leaderboard without losing player progress. See <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link> for partitioning and retention behavior.</p>
            <h4>score-events</h4>
            <ContentTable headers={["Setting", "Value"]} rows={[
              { setting: "Partitions", value: "64 (partition by leaderboard_id)" },
              { setting: "Partition key", value: "leaderboard_id (per-board ordering for replay)" },
              { setting: "Retention", value: "7 days (Redis rebuild buffer after failover)" },
              { setting: "Producers", value: "Score Writer after ZINCRBY/ZADD succeeds" },
              { setting: "Payload", value: <code>{"{lb_id, user_id, delta, new_score, tiebreak_key, timestamp}"}</code> },
              { setting: "Consumers", value: "Redis rebuild on failover, analytics pipeline, cross-region sync, PostgreSQL audit log" },
            ]} />
            <h4>leaderboard-snapshots</h4>
            <p>This low-volume topic emits on each rotation. The History Service consumes it and writes the top 10K to the PostgreSQL archive.</p>
            <h4>Score update path</h4>
            <FlowList items={[
              { title: "Validate the update.", children: "Check the incoming score before changing Redis." },
              { title: "Run the Redis score script.", children: <>Run ZSCORE then ZADD in Lua, taking &lt; 1ms.</> },
              { title: "Publish and respond.", children: <>Publish <code>score-events</code>, then return 200.</> },
            ]} />
            <p>Rank reads never touch Kafka. Kafka enables a rebuild if a Redis shard is lost. Replay applies the absolute new_score and tiebreak_key with ZADD, which is idempotent, instead of re-applying deltas, which would double count.</p>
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
          <p>Separate write APIs (game server posts score deltas) from read APIs (client fetches top-K and self-rank). Batch score updates where possible, because each individual ZINCRBY is cheap but 100K/sec creates significant contention on a single hot board.</p>
          <section>
            <CodeBlock language="http" code={leaderboardApi} />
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
            <h3>PostgreSQL (Historical Snapshots)</h3>
            <CodeBlock language="sql" code={pgSchema} />
          </section>
          <section>
            <h3>Redis (Active Leaderboard)</h3>
            <CodeBlock language="redis" code={redisActive} />
          </section>
          <section>
            <h3>Kafka (Score Events)</h3>
            <p>The topic is partitioned by leaderboard_id. The consumers are Redis rebuild on failover, analytics, cross-region sync, and the PostgreSQL audit log. The tiebreak_key is the low part of the composite score, which equals MAX_TIMESTAMP minus the timestamp, so 9999999500 corresponds to timestamp 499.</p>
            <CodeBlock language="json" code={kafkaPayload} />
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
            <p>A naive weekly reset snapshots the top 10K and then deletes the key, which loses any score that arrives between the two steps. Rotating by key avoids this because the pointer flips atomically, so every new score lands in the new week&apos;s key.</p>
            <p>At midnight, the weekly leaderboard must rotate without losing updates.</p>
            <h4>Naive approach (WRONG)</h4>
            <FlowList items={[
              { title: "Snapshot at 00:00.", children: <>Run <code>ZREVRANGE 0 9999</code> to snapshot the top 10K to PostgreSQL.</> },
              { title: "Delete the old board.", children: <>Run <code>DEL lb:weekly:game1</code>.</> },
              { title: "Begin the new week.", children: "Accept scores for the new period." },
            ]} />
            <p>A score update that arrives between steps 1 and 2 is lost forever.</p>
            <h4>Correct approach: Key rotation with grace period</h4>
            <p>The leaderboard key includes a time bucket, such as <code>lb:weekly:game1:2026-W11</code>. At 00:00:</p>
            <FlowList items={[
              { title: "Switch the current week.", children: <>Update the &quot;current week&quot; pointer with <code>SET current_lb_week &quot;2026-W12&quot;</code>.</> },
              { title: "Write new scores to the new key.", children: <>All NEW scores go to <code>lb:weekly:game1:2026-W12</code>.</> },
              { title: "Snapshot after the grace period.", children: "A background job snapshots the old key to PostgreSQL." },
              { title: "Delete only after confirmation.", children: "After the snapshot is confirmed, DEL the old key." },
            ]} />
            <p>There is no race because the &quot;current week&quot; pointer switches atomically with SET. A writer that read the old pointer just before the SET still lands in the old key, and the grace period lets that write finish before the snapshot.</p>
          </section>

          <section>
            <h3>Cache Stampede</h3>
            <p>When many users request top-K simultaneously, read from Redis replicas with eventual consistency. The top-K result is identical for every caller, so the Rank Reader can serve a short-lived cached copy for as long as the 1 to 2 second consistency budget allows. If a Redis master fails, a replica promotes within seconds.</p>
          </section>

          <section>
            <h3>Score Tampering</h3>
            <p>The game server validates scores rather than trusting client submissions, and anti-cheat anomaly detection flags and reviews score increases that occur too rapidly.</p>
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
            <p>Inactive players sitting at the top indefinitely make leaderboards feel stale. Effective remedies include time-windowed leaderboards with weekly resets, a daily decay background job using ZINCRBY, or recency-weighted scoring formulas.</p>
          </section>

          <section>
            <h3>Related Problems and Concepts</h3>
            <p>
              Leaderboards share the ranking mechanics of the <Link prefetch={false} href="/system-design/problems/14-top-k-rankings" className="content-internal-link">Top K Rankings System</Link>, and the friends board reads from the <Link prefetch={false} href="/system-design/problems/51-social-graph-store" className="content-internal-link">Social Graph Store</Link>. Game servers that produce the scores are covered in the <Link prefetch={false} href="/system-design/problems/91-multiplayer-game-backend" className="content-internal-link">Multiplayer Game Backend</Link>. For the building blocks, see <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">Redis Patterns for Interview Systems</Link>, <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent Hashing</Link>, <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link>, and <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">Back-of-the-Envelope Estimation</Link>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Requirements, capacity math and one Redis ZSET per board (8 min)</li>
                  <li>Update path with ZADD and ZINCRBY at O(log N), plus tie-breaking (9 min)</li>
                  <li>ZREVRANK for rank lookup, top-K reads and sharding (8 min)</li>
                </ul>
              </li>
              <li>Explain the Redis sorted set (ZADD and ZREVRANK) as the canonical leaderboard structure for O(log N) updates.</li>
              <li>Cover sharded leaderboards for global vs friends vs weekly scopes.</li>
              <li>Discuss approximate rank at billion-player scale through a bucketed score histogram instead of exact ZREVRANK.</li>
              <li>Mention that the game server should not block gameplay on the leaderboard response, while the Score Writer still applies ZINCRBY synchronously and publishes the event to Kafka afterwards.</li>
              <li>Cover the tie-breaking policy (timestamp and user_id) and state it explicitly, including the float64 limit on the encoded score.</li>
              <li>Common pitfall: SQL ORDER BY on every read, because relational databases cannot serve real-time global rankings at scale.</li>
              <li>Frame the rest with <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">System Design Interview Patterns</Link> so the answer stays structured under time pressure.</li>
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
            <ContentTable headers={["Solution", "Top-K", "User Rank", "Update", "Memory", "Complexity"]} rows={whyRedisRows} />
            <p>Redis Sorted Set wins because every operation is O(log N) without compromise. It has a built-in ZREVRANK for instant rank lookup, ZREVRANGE for top-K in one command, and ZINCRBY for atomic score updates. It also fits in memory for realistic user counts, since 100M players take 15 GB.</p>
          </section>

          <section>
            <h3>Multi-Game, Multi-Region at Scale</h3>
            <p>The baseline of ~1,000 leaderboards sizes to ~1.5 TB. If the platform grows to a multi-game, multi-region deployment of 2,500 leaderboards averaging 1.5 GB each, total memory reaches 3.75 TB, which no single node can hold. Resolve this by sharding by leaderboard_id using <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent Hashing</Link>. Hot leaderboards with over 1M active players run on dedicated Redis shards, while smaller boards share pooled shards. The 1.5 GB figure is therefore a ceiling for the largest boards, and a board with fewer active players costs proportionally less.</p>
          </section>

          <section>
            <h3>Percentile at 1B+ Players</h3>
            <p>A score histogram of 1,000 buckets requires only 8 KB of RAM (1,000 counters of 8 bytes) while keeping the error within one bucket, which is about 0.1% of players when the buckets are balanced. Each score update decrements the old bucket and increments the new bucket. Precomputing prefix sums provides constant-time rank lookups, so a game can display percentile rankings without holding a massive 15 GB sorted set for the purpose. A histogram counts players per score range, which is what rank needs, whereas a Count-Min Sketch estimates the count of one exact score and only ever overestimates it.</p>
          </section>
        </div>
      ),
    },
  ],
};
