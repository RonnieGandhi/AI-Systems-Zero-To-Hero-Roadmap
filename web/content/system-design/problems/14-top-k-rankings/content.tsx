import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FormulaList, FlowList } from "@/content/components";

const capacityRows = [
  { metric: "Total items", calculation: "Given (assumption)", value: "5M" },
  { metric: "Events (purchases/downloads) / day", calculation: "Given (assumption)", value: "1B" },
  { metric: "Events / sec", calculation: "1B ÷ 86,400 = 11.6K average, then an assumed 5x peak factor", value: "~12K (peak 60K)" },
  { metric: "Event size", calculation: "Given (assumption)", value: "100 bytes" },
  { metric: "Baseline boards", calculation: "50 categories x 5 periods x 4 metrics, global geography", value: "1000" },
  { metric: "Expanded boards", calculation: "50 categories x 20 geographies x 5 periods x 4 metrics", value: "20,000" },
  { metric: "Board storage in Redis", calculation: "1000 boards x 100 entries x 200 B (20,000 boards need about 400 MB)", value: "20 MB" },
  { metric: "Event storage / day", calculation: "1B x 100 B", value: "100 GB" },
  { metric: "Kafka retention (7 days, RF=3)", calculation: "100 GB x 7 x 3", value: "2.1 TB" },
  { metric: "Spark input per hourly run", calculation: "1B ÷ 24 = 41.7M events x 100 B", value: "~4 GB" },
];

const flinkExact = `Flink Pipeline Topology (Dimension-Aware Multi-Board Aggregation):
  Source: Kafka topic 'ranking-events' (64 partitions distributing ingest throughput)
  KeyBy: (category, geography, metric, item_id) for item-level event accumulation
  Window: Sliding (5-minute slide for the hourly board) or tumbling (24 hours), see the window config below
  Aggregate: Incremental count accumulator per item within each dimension combination
  Keyed Process / Top K: Independent min-heap of size K per logical leaderboard key:
    Partition Worker
      ├── Dimension Key A (e.g., games:us:daily:downloads) → Min-Heap (size K)
      ├── Dimension Key B (e.g., productivity:global:hourly:revenue) → Min-Heap (size K)
      └── ...
  Merge Stage: Reduce operator groups the 16 subtask heaps by leaderboard key (16 x K = 1,600 candidates)
  Sink: Redis Sorted Sets updated per board (ranking:{category}:{geography}:{period}:{metric})`;

const cmsHeapCode = `interface RankedItem {
  itemId: string;
  count: number;
}

// One board keeps a Count-Min Sketch for estimates and a size-K min-heap for the current candidates.
// The map gives O(1) membership so an item already in the heap is updated instead of inserted twice.
function onEvent(board: Board, itemId: string, k: number): void {
  board.sketch.add(itemId);                  // d counter increments
  const estimate = board.sketch.estimate(itemId); // min over d counters, never below the true count

  if (board.members.has(itemId)) {
    board.heap.updateKey(itemId, estimate);  // O(log K)
  } else if (board.heap.size() < k) {
    board.heap.insert({ itemId, count: estimate });
    board.members.add(itemId);
  } else if (estimate > board.heap.peek().count) {
    board.members.delete(board.heap.poll().itemId);
    board.heap.insert({ itemId, count: estimate });
    board.members.add(itemId);
  }
}`;

const timeWindows = `# Time-windowed aggregation configurations
trending_now:
  window_type: "sliding"
  duration: "5 minutes"
  slide_interval: "1 minute"
  use_case: "Live momentum board, combined with exponential decay"

hourly_rankings:
  window_type: "sliding"
  duration: "1 hour"
  slide_interval: "5 minutes"
  use_case: "Near-real-time hourly leaderboard (12 overlapping windows per event), approximate by design"

daily_rankings:
  window_type: "tumbling"
  duration: "24 hours"
  use_case: "Official daily top lists, rebuilt from exact hourly Spark totals plus the live hour"

weekly_rankings:
  window_type: "tumbling"
  duration: "7 days"
  use_case: "Weekly chart summaries, sum of 168 exact hourly totals plus the live hour"

all_time_rankings:
  window_type: "cumulative"
  duration: "unbounded"
  use_case: "All-time popular items without window resets"`;

const expDecay = `# Exponential decay scoring formula:
# score = sum(event_value * math.exp(-decay_rate * age_in_hours))
# decay_rate (lambda) = 0.1 yields a half-life of approximately 7 hours
# Recent events contribute substantially higher weight than historical events
import math

def compute_decay_score(event_value: float, age_in_hours: float, decay_rate: float = 0.1) -> float:
    return event_value * math.exp(-decay_rate * age_in_hours)`;

const redisSortedSet = `# Structure: Key = ranking:{category}:{geography}:{period}:{metric}, Score = metric score, Member = item_id

# Fetch top 10 items in games by downloads in the US for today
ZREVRANGE ranking:games:US:daily:downloads 0 9 WITHSCORES

# Look up an individual item's current weekly rank across global overall downloads
ZREVRANK ranking:overall:global:weekly:downloads app123

# Publish a new board without ever exposing a half-written one:
# build the top 100 under a temporary key, then swap it in atomically
ZADD ranking:games:US:daily:downloads:next 15432 app123 15110 app456
RENAME ranking:games:US:daily:downloads:next ranking:games:US:daily:downloads`;

const rankingApiSignatures = `interface RankingEntry {
  rank: number;
  itemId: string;
  name: string;
  score: number;
  change: string;
}

interface TopKRequest {
  category?: string; // defaults to "overall"
  geography?: string; // defaults to "global"
  period: "hourly" | "daily" | "weekly" | "monthly" | "all-time";
  metric?: "downloads" | "revenue" | "ratings" | "active_users"; // defaults to "downloads"
  limit?: number; // defaults to 50, maximum 100
}

interface TopKResponse {
  category: string;
  geography: string;
  period: string;
  metric: string;
  asOf: string; // ISO 8601 timestamp
  rankings: RankingEntry[];
}

interface ItemRankRequest {
  itemId: string;
  category?: string; // defaults to "overall"
  geography?: string; // defaults to "global"
  period?: "hourly" | "daily" | "weekly" | "monthly" | "all-time";
  metric?: "downloads" | "revenue" | "ratings" | "active_users"; // defaults to "downloads"
}

interface ItemRankResponse {
  itemId: string;
  rank: number; // Unambiguous rank in the requested leaderboard (category + geography + period + metric)
  category?: string;
  geography?: string;
  period?: string;
  metric?: string;
  ranks?: {
    overall?: number;
    category?: number;
    daily?: number;
    weekly?: number;
    [key: string]: number | undefined;
  };
}

interface HistoricalRankingRequest {
  category?: string; // defaults to "overall"
  geography?: string; // defaults to "global"
  period?: "daily" | "weekly" | "monthly";
  metric?: "downloads" | "revenue" | "ratings" | "active_users"; // defaults to "downloads"
  date: string; // Format: YYYY-MM-DD
  limit?: number;
}

// Client and internal service contract for leaderboard queries
interface RankingService {
  getTopK(request: TopKRequest): Promise<TopKResponse>;
  getItemRank(request: ItemRankRequest): Promise<ItemRankResponse>;
  getHistoricalRankings(request: HistoricalRankingRequest): Promise<TopKResponse>;
}`;

const getTopKApi = `GET /api/v1/rankings?category=games&geography=US&period=daily&metric=downloads&limit=50 HTTP/1.1
Host: api.example.com
Accept: application/json

HTTP/1.1 200 OK
Content-Type: application/json

{
  "category": "games",
  "geography": "US",
  "period": "daily",
  "metric": "downloads",
  "as_of": "2026-03-13T10:00:00Z",
  "rankings": [
    {"rank": 1, "item_id": "app123", "name": "Puzzle Master", "score": 152000, "change": "+2"},
    {"rank": 2, "item_id": "app456", "name": "Word Rush", "score": 148500, "change": "-1"}
  ]
}`;

const getItemRankApi = `GET /api/v1/rankings/item/app123?category=games&geography=US&period=weekly&metric=downloads HTTP/1.1
Host: api.example.com
Accept: application/json

HTTP/1.1 200 OK
Content-Type: application/json

{
  "item_id": "app123",
  "category": "games",
  "geography": "US",
  "period": "weekly",
  "metric": "downloads",
  "rank": 3,
  "ranks": {
    "overall": 15,
    "category_games": 3,
    "daily": 1,
    "weekly": 5
  }
}`;

const getHistoricalRankingsApi = `GET /api/v1/rankings/history?category=games&geography=US&period=daily&metric=downloads&date=2026-03-01&limit=10 HTTP/1.1
Host: api.example.com
Accept: application/json

HTTP/1.1 200 OK
Content-Type: application/json

{
  "category": "games",
  "geography": "US",
  "period": "daily",
  "metric": "downloads",
  "snapshot_date": "2026-03-01",
  "rankings": [
    {"rank": 1, "item_id": "app123", "name": "Puzzle Master", "score": 142000},
    {"rank": 2, "item_id": "app789", "name": "Speed Racer", "score": 139800}
  ]
}`;

const kafkaEvent = `{
  "event_id": "uuid",
  "event_type": "purchase",
  "item_id": "app123",
  "category": "games",
  "timestamp": "2026-03-13T10:00:00Z",
  "value": 1,
  "metadata": {"country": "US", "price": 2.99}
}`;

const redisDataModelSchema = `# Global daily top ranking leaderboard across all categories by downloads
key: "ranking:overall:global:daily:downloads"
type: "Sorted Set (ZSET)"
member: "item_id"
score: "event_count (or revenue / weighted score)"

# Category-specific regional weekly leaderboard by revenue
key: "ranking:games:US:weekly:revenue"
type: "Sorted Set (ZSET)"
member: "item_id"
score: "event_value"`;

const historicalRankingsTable = `CREATE TABLE historical_rankings (
    category      TEXT,
    geography     TEXT,          -- 'global', 'US', 'UK', etc.
    period        TEXT,          -- 'daily', 'weekly', 'monthly'
    metric        TEXT,          -- 'downloads', 'revenue', etc.
    snapshot_date DATE,
    rank          INT,
    item_id       TEXT,
    score         BIGINT,
    PRIMARY KEY ((category, geography, period, metric), snapshot_date, rank)
) WITH CLUSTERING ORDER BY (snapshot_date DESC, rank ASC);`;

const rankingEventsTable = `CREATE TABLE ranking_events (
    event_date  DATE,
    event_hour  INT,
    bucket      INT,           -- Deterministic bucket: abs(hash(event_id)) % 256 keeps partitions near 16 MB (84 MB in a peak hour)
    event_id    UUID,
    item_id     TEXT,
    event_type  TEXT,
    category    TEXT,
    value       INT,
    timestamp   TIMESTAMP,
    PRIMARY KEY ((event_date, event_hour, bucket), event_id)
);`;

const ftTableRows = [
  { concern: "Flink failure", solution: "Checkpoint state to S3 every 30 seconds and restart workers from the latest verified checkpoint. Each board write replaces the whole top 100, so replaying events after a restart cannot double count a board" },
  { concern: "Redis data loss", solution: "Boards are derived data. The merge stage rebuilds them from the exact hourly totals plus the live hour, and the raw events remain in Kafka for 7 days and in Cassandra" },
  { concern: "Count-Min Sketch drift", solution: "Hourly Spark totals replace the sketch estimate for every closed hour, so an overcount lives at most one hour" },
  { concern: "Event loss", solution: "Kafka uses RF=3, acks=all and min.insync.replicas=2 to preserve acknowledged events across tolerated broker failures, while the immutable event log supports replay and downstream recovery" },
  { concern: "Stale rankings", solution: "Serve the last board from Redis with a staleness header while Flink catches up. Staleness is bounded by the 60 second flush plus consumer lag, which alerts at 5 minutes" },
];

const lambdaArch = `speed_layer:
  engine: "Apache Flink"
  latency: "Real-time (~5 seconds)"
  precision: "Approximate (Count-Min Sketch + Min-Heap)"
  sink: "Redis Sorted Sets via temp key + RENAME every 60 seconds"

batch_layer:
  engine: "Apache Spark"
  schedule: "Hourly, reads only the hour that just closed (~41.7M events, ~4 GB)"
  precision: "Exact hourly totals per item and board"
  storage: "Cassandra (raw events, hourly totals, historical snapshots)"

serving_layer:
  store: "Redis"
  access: "Pre-computed Sorted Sets queried via ZREVRANGE in under 5ms"
  board_composition: "Daily/weekly/monthly/all-time board = exact closed hours + sketch estimate of the live hour"`;

const multiDim = `dimensions:
  category: ["games", "productivity", "education", "utilities"]
  geography: ["US", "UK", "IN", "DE", "global"]
  time_period: ["hourly", "daily", "weekly", "monthly", "all-time"]
  metric: ["downloads", "revenue", "ratings", "active_users"]

calculation:
  formula: "total_boards = categories * geographies * periods * metrics"
  baseline: "50 categories * 1 geography (global) * 5 periods * 4 metrics = 1,000 boards (20 MB in Redis)"
  expanded: "50 categories * 20 geographies * 5 periods * 4 metrics = 20,000 boards (about 400 MB in Redis)"
  storage_strategy: "Each board is maintained independently as a Redis Sorted Set of 100 entries"`;

const kafkaEventDesign = `topic: "ranking-events"
partitions: 64
partition_key: "item_id" # keeps an item's events together, but counting does not need ordering
retention: "7 days"      # 700 GB logical, 2.1 TB with RF=3. Spark reads Cassandra, Kafka is for replay
replication_factor: 3
min_insync_replicas: 2
acks: "all"

producer:
  idempotence: true # enable.idempotence=true stops producer retries from duplicating records
  payload:
    event_id: "string (UUID)"
    event_type: "purchase | download"
    item_id: "string"
    category: "string"
    value: "number"
    timestamp: "string (ISO 8601)"
    metadata: "object"

consumer_groups:
  flink_aggregator:
    description: "Maintains dimension-keyed Top-K min-heaps and Count-Min Sketches per leaderboard, flushing to Redis every 60 seconds"
  event_archiver:
    description: "Performs batch inserts into Cassandra ranking_events partitioned by date, hour, and deterministic bucket (256)"
  fraud_detector:
    description: "Scores velocity and account age per event and publishes the scores to a fraud-signals topic that Flink joins as broadcast state"

operational_paths:
  sync_path: "Dedupe and per-IP caps, validate payload, publish to ranking-events topic, and return 202 Accepted immediately"
  async_path: "Flink stream aggregation, Redis board update, and Spark hourly reconciliation"
  dead_letter_queue: "ranking-events-dlq with retry limit of 3, alerting when consumer lag exceeds 5 minutes"`;

export const content: ProblemContent = {
  slug: "14-top-k-rankings",
  quickCard: {
    kind: "hld",
    archetype: "A write-heavy event stream folded into precomputed boards. Flink keeps a sketch and min-heap per board, so a read is one Redis lookup.",
    decisions: [
      { choice: "Count-Min Sketch plus a size-K min-heap per leaderboard", why: "A sketch is about 5.4 MB per busy board against roughly 10 GB of exact counters. It only overcounts, so ranks near K may swap." },
      { choice: "Flink state keyed by category, geography, metric and item", why: "One global heap would mix boards. Each item lives on one subtask, so merging subtask heaps by board key is exact, every 60 seconds." },
      { choice: "Redis sorted sets hold the precomputed boards", why: "ZREVRANGE returns the top K with no sorting at read time, and a RENAME swap publishes each board atomically." },
      { choice: "Hourly Spark job computes exact totals for the closed hour", why: "Daily and longer boards are exact closed hours plus the live hour, so a sketch overcount lives at most one hour." },
      { choice: "Sliding windows for trending, tumbling for official charts", why: "Sliding gives smooth momentum but each event hits 5 to 12 windows. Tumbling gives stable records." },
    ],
    numbers: [
      { label: "events per day", value: "1B" },
      { label: "events per second", value: "~12K (peak 60K)" },
      { label: "items tracked", value: "5M" },
      { label: "top-K read p99 latency", value: "< 50ms" },
    ],
    failures: [
      { what: "Bot farm or viral launch inflates a board", fix: "Flag a velocity z-score above 3, dedupe by device for 24 hours, cap each IP at 1,000 per hour, and review jumps over 1000 ranks." },
      { what: "Flink consumer lag passes 5 minutes", fix: "Scale task managers and parallelism, and serve the previous board with a staleness header." },
      { what: "Sketch swaps ranks at the K boundary", fix: "Hourly Spark totals replace the estimate for closed hours, and official history uses only exact results." },
    ],
    followUps: [
      "Traffic grows 10x to 600K events per second. What breaks first?",
      "When do exact per-item counters beat a Count-Min Sketch?",
      "How do you answer what ranked first in games last Tuesday?",
    ],
  },
  stars: 4,
  category: "data-analytics",
  difficulty: "medium",
  companies: ["Apple", "Amazon", "Google", "Netflix", "Twitter"],
  apiErrorDomains: ["search"],
  relatedConcepts: [
    "13-redis-patterns-for-interview-systems",
    "20-stream-processing-basics",
    "01-back-of-the-envelope-estimation",
    "31-system-design-interview-patterns"
  ],
  seniorDepth: {
    slug: "14-top-k-rankings",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Start with event ingestion at 12K per second (60K peak) into Kafka. Show one min-heap of size K per leaderboard key, updated in O(log K) per event, and a Redis sorted set per board so reads never sort.",
      arch50: "Add the Count-Min Sketch sizing (about 5.4 MB per busy board), sliding windows for the hourly board and tumbling windows for daily charts, the 16-subtask heap merge every 60 seconds, and the 1000 board capacity math.",
      arch75: "Staff: exact Spark totals for each closed hour composed with the live sketch estimate, the 20,000 board expansion, skew at 10x traffic, exact category-to-global merging, and fraud handling that does not corrupt the log."
    },
    preamble: {
      prompt: "Design a top-K rankings system like the App Store or Amazon Bestsellers. Track 1B purchase and download events per day across 5M items and serve top 10, 50 and 100 lists by category, geography, metric and time window, fresh within minutes.",
      clarifyingQuestions: [
        {
          question: "Must every board be exact, or may live boards be off by a small, bounded amount?",
          why: "Exact counters for 5M items on 40 boards per item are about 200M counters (roughly 10 GB of state). If live boards may overcount by under 1% and closed hours are exact, a 5.4 MB Count-Min Sketch per busy board replaces that state, so the answer decides the whole aggregation layer."
        },
        {
          question: "Which windows are needed, and which of them are official charts that must never change after they close?",
          why: "A trending board wants a sliding window that moves every minute, while an official daily chart wants a tumbling window that is final. Sliding windows cost 5 to 12 window updates per event, tumbling windows cost one, so the mix sets Flink state and CPU."
        },
        {
          question: "How many boards exist across categories, geographies, periods and metrics, and do we need an item's rank outside the top 100?",
          why: "1000 boards at 100 entries cost 20 MB of Redis and 20,000 boards cost about 400 MB, which is tiny. But a board stores only 100 entries, so ZREVRANK cannot rank item 5,000. Either we accept a '100+' answer or we run a separate rank-estimation path."
        },
        {
          question: "Do we need to answer what ranked first last Tuesday, and how are bots and refunds treated?",
          why: "History needs exact, immutable daily snapshots in Cassandra from the Spark totals, which is cheap. Fraud handling decides whether discounts happen in the ingestion API before the log or in Flink after it, and the raw log must stay unmodified for audit."
        }
      ],
      inScope: [
        "One Count-Min Sketch and min-heap per board, merged across Flink subtasks",
        "Sliding and tumbling windows with hourly exact reconciliation in Spark",
        "Redis sorted set boards published with a temp key and RENAME",
        "Exponential decay scoring for the trending board",
        "Category to global merging and the 20,000 board expansion",
        "Historical snapshots in Cassandra and fraud mitigation at ingestion"
      ],
      outOfScope: [
        "Personalized recommendations and search relevance ranking",
        "Payment processing and refund workflows beyond dropping refunded events",
        "Detailed frontend and UI implementation",
        "Catalog metadata management"
      ],
      assumptions: [
        "1B events per day, about 12K per second on average and 60K at peak (a 5x planning factor), 100 bytes per event",
        "5M items, 1000 baseline boards (50 categories x 5 periods x 4 metrics for the global geography) and 20,000 boards when 20 geographies are enabled",
        "Live boards refresh every 60 seconds and are fresh within 5 minutes, top-K reads under 50 ms at p99 and under 5 ms in Redis",
        "The item ranked K holds at least 1M events per day on the busiest board, so a sketch overcount under 10K stays below 1%"
      ]
    },
    probes: [
      {
        question: "Why not just run ZINCRBY on Redis sorted sets for every event and skip Kafka and Flink?",
        answer: "That is the Phase 1 design and it works for one category and one window. Each event must update its category board and the overall board for every period, which is about 10 ZINCRBY calls. At 60K events per second that is 600K Redis writes per second, well beyond one node, and the load grows with every added board. Windows also cannot expire: a Redis sorted set has no way to subtract events that fell out of the last hour, so you need the raw stream anyway. Kafka plus Flink gives replayable input, window state that expires, and one board write per 60 seconds instead of one per event. The cost is a second system and a lag of up to a minute.",
        level: "senior"
      },
      {
        question: "How do you maintain top K per board in Flink, and why is one global heap wrong?",
        answer: "Flink keys state by (category, geography, metric, item_id), and each logical board key owns its own min-heap of size K = 100. On an event the subtask increments the sketch, reads the estimate, and either updates the item inside the heap, inserts it if the heap has fewer than K entries, or replaces the root if the estimate is larger. Each step is O(log K), which is about 7 comparisons. A single global heap would mix a games board with a revenue board and return nonsense, so the heap must be per board. The risk is the number of boards: at 20,000 boards each with a 6.4 KB heap, the heaps cost only about 130 MB, so the real cost is the sketch state.",
        level: "senior"
      },
      {
        question: "How do you merge the partial heaps from parallel workers, and is the result exact?",
        answer: "Each of the 16 Flink subtasks emits its local top 100 for every active board key every 60 seconds. A reduce stage groups the partial heaps by board key and merges 16 x 100 = 1,600 candidates with a size-100 min-heap, which is a negligible cost. The merge is exact with respect to the counts because keyBy sends every event of an item to one subtask, so no item's count is split. Any item in the global top 100 is therefore in the top 100 of its own subtask. If keys were instead spread by event, an item with 40 events on each of 16 subtasks would be missed by every local top K, so the item_id key is what makes the merge correct. The trade-off is skew when one item is extremely hot.",
        level: "senior"
      },
      {
        question: "Why a Count-Min Sketch plus heap and not exact counters, and what error do you accept?",
        answer: "At 5M items exact counters work, so this is a headroom decision. An item sits on its category board and the overall board, for 5 periods and 4 metrics, which is 40 counters per item and 200M counters in total. At about 50 bytes each in RocksDB that is roughly 10 GB, and 20 geographies would push it to about 200 GB. A sketch with w = 272,000 and d = 5 is 5.4 MB and overcounts by at most (e / w) x N, about 0.001% of the window's N events, with probability above 99%. For N = 1B that is under 10K events, below 1% of an item holding 1M. The sketch never undercounts, but two items near rank 100 can swap, which is acceptable for discovery and never for payouts.",
        level: "senior"
      },
      {
        question: "The board holds only 100 entries. How does ZREVRANK answer an item's rank?",
        answer: "It cannot for an item outside the top 100, because that item is not in the sorted set and Redis returns nil. The API therefore returns the exact rank when the item is in the top 100 and a bucketed answer such as 100+ otherwise. If a product needs the real rank for any item, keep a second path that holds a sorted set of the top 10,000 refreshed every 5 minutes. At 100 B per entry that costs 1 MB per board, or 1 GB for 1000 boards, which is still small. Do not store all 5M items per board, because 5M x 1000 boards would be 5B entries in Redis.",
        level: "senior"
      },
      {
        question: "How do the approximate Flink boards and the exact Spark totals fit together without overwriting each other?",
        answer: "Spark reads only the hour that just closed, about 41.7M events or 4 GB from the 256 Cassandra buckets, and writes exact hourly totals. A daily board is then 23 or 24 exact hourly totals plus the sketch estimate for the live hour, built by the same merge stage that already writes Redis. A sketch overcount can therefore survive at most one hour, and there is only one writer to each Redis key, so there is no race between a Spark overwrite and a Flink flush. The hourly sliding board stays approximate because its whole life is under an hour. The cost is that the merge stage depends on Spark finishing, so if Spark is late the board falls back to the sketch estimate for that hour and the dashboard flags it.",
        level: "staff"
      },
      {
        question: "Traffic grows 10x to 600K events per second. What breaks first?",
        answer: "It is skew and shuffle, not CPU. A sketch update plus heap check is about 250 ns and each event hits about 32 windows, so 600K events per second needs only about 5 cores. Kafka also copes, since 64 partitions carry about 9.4K events per second each, or roughly 1 MB per second per partition. What breaks is one viral item: if it carries 20% of traffic that is 120K updates per second on a single keyed subtask, which exceeds what one subtask handles. The fixes are a 1 second local pre-aggregation before the keyBy, which collapses a hot item to one update per subtask per second, and sharding the hot key across 8 sub-keys that are summed afterwards. Then grow Kafka to 256 partitions and Flink to 64 subtasks for the shuffle and checkpoint size.",
        level: "staff"
      },
      {
        question: "How do you build the global board from category boards, and where does that go wrong?",
        answer: "Each item belongs to one category, so categories partition the items. Any item in the global top 100 is also in the top 100 of its own category, so the global board merges the top 100 of each of 50 categories, which is 5,000 candidates. Merging only the top 10 of each category would be wrong, because 30 of the global top 100 can come from games alone. This holds for additive counts like downloads and revenue. It does not hold for ratings, where an average is not additive and the merge needs the sum and the count per item. It also assumes the category boards are fresh together, so the merge stage reads them from the same flush.",
        level: "staff"
      },
      {
        question: "How do you stop bots from buying their way into the top 100 without losing real traffic?",
        answer: "Cheap checks run in the ingestion API before the log: a Redis SET NX EX 86400 per device and item dedupes downloads for 24 hours, and each IP is capped at 1,000 downloads per hour and each account at 10 downloads a day. The expensive checks run in Flink on the raw stream: a z-score above 3 against the 30-day baseline flags a 50x spike, and a fraud score discounts a suspicious event's contribution by up to 70%. The raw event is always logged, only the board contribution is reduced, so rules can be changed and replayed. The trade-off is false positives, such as a legitimate launch that is 50x its baseline, which is why jumps over 1000 ranks in an hour go to a manual review queue instead of an automatic penalty.",
        level: "staff"
      },
      {
        question: "How do you answer what ranked first in games last Tuesday, and what does history cost?",
        answer: "At the close of each day Spark writes the exact top 100 of every daily board to Cassandra, partitioned by (category, geography, period, metric) and clustered by snapshot_date descending and rank ascending, so the query is one partition read. Only the daily boards are snapshotted every day, which is 4,000 of the 20,000 boards (20,000 divided by 5 periods). That is 400K rows per day, about 146M rows a year or roughly 9 GB at 60 bytes per row, which is small. Weekly and monthly snapshots add little because they are written once per week or month. These snapshots are written once from exact totals and never from the sketch, so history never changes. The failure to handle is a late correction to a closed day, for example a refund batch. Write a new snapshot version rather than editing rows, and serve the latest version.",
        level: "staff"
      }
    ],
    evolution: [
      {
        phase: "Phase 1: MVP with Redis Sorted Sets per Category",
        description: "Ingest events synchronously, run ZINCRBY per item on a Redis sorted set per board, and execute ZREVRANGE for top-K queries. This handles a single category within a daily window and a cron job snapshots the board each day.",
        components: [
          "Event API",
          "Redis ZSET per category",
          "Cron job to snapshot daily board"
        ],
        trigger: "Each event updates about 10 boards, so 60K peak events per second means 600K Redis writes per second, and hourly windows cannot expire members"
      },
      {
        phase: "Phase 2: Stream Processing with Flink and Partitioned Heaps",
        description: "Ingest events through Kafka at 12K per second. Flink keeps a Count-Min Sketch and a size-K heap per board, merges the 16 subtask heaps every 60 seconds, and publishes boards to Redis with a RENAME swap. Spark computes exact totals for each closed hour.",
        components: [
          "Kafka (ranking-events, 64 partitions)",
          "Flink (sketch + heap per board)",
          "Redis (cached top-K boards)",
          "Spark hourly exact totals"
        ],
        trigger: "Sub-5-minute freshness across 1000 boards and sliding windows exceed what per-event Redis writes can sustain"
      },
      {
        phase: "Phase 3: Multi-Dimensional Scale",
        description: "Enable 20 geographies for 20,000 boards, add exponential decay for the trending board, Cassandra historical snapshots, fraud scoring, local pre-aggregation with hot-key sharding, and read replicas of Redis in each region.",
        components: [
          "Cassandra (historical rankings)",
          "Velocity-based trending detection",
          "Category to global merge",
          "Fraud-signals broadcast state"
        ],
        trigger: "Product needs per-country boards and point-in-time history, or one viral item exceeds what a single keyed subtask handles"
      }
    ],
    operational: {
      slos: [
        {
          metric: "Top-K read p99 latency",
          target: "< 50ms",
          rationale: "A board is a precomputed Redis sorted set read in under 5 ms, which leaves the budget for the API hop and serialization"
        },
        {
          metric: "Ranking freshness",
          target: "< 5 minutes",
          rationale: "Flink flushes boards every 60 seconds, so the budget covers up to 4 minutes of consumer lag before it alerts"
        },
        {
          metric: "Event ingest throughput",
          target: "60K events/sec peak",
          rationale: "1B events per day is 11.6K per second on average, and a 5x peak factor sizes Kafka partitions and Flink parallelism"
        },
        {
          metric: "Sketch error on the live hour",
          target: "< 1% at the K boundary",
          rationale: "The overcount bound is about 10K events on the busiest daily board and closed hours are replaced by exact Spark totals"
        }
      ],
      incidents: [
        {
          scenario: "Viral app launch or bot farm inflates download counts",
          detection: "Velocity z-score exceeds 3 on a single item, or many IPs hit the 1,000 downloads per hour cap at once",
          mitigation: "Per-device dedupe and IP caps drop most of the traffic at ingestion, and items that jump over 1000 ranks in one hour go to a manual review queue"
        },
        {
          scenario: "Flink consumer lag exceeds 5 minutes",
          detection: "Kafka consumer lag alerts trigger when lag exceeds 5 minutes and Redis board timestamps become stale",
          mitigation: "Scale Flink task managers, increase partition parallelism, and serve the previous board with a staleness warning header"
        },
        {
          scenario: "Count-Min Sketch rank swap at K boundary",
          detection: "The hourly comparison with exact Spark totals shows an item ranked 99 in the approximate output but 105 in the exact one",
          mitigation: "The exact total replaces the estimate for the closed hour, so the swap lasts at most one hour, and official historical boards use only the exact results"
        },
        {
          scenario: "Spark hourly job is late or fails",
          detection: "The latest hourly totals partition is older than 75 minutes",
          mitigation: "The merge stage keeps using the sketch estimate for that hour and marks the board as approximate, then catches up when Spark finishes because the raw events remain in Cassandra"
        }
      ],
      costDrivers: [
        "Kafka retention: 100 GB per day, 700 GB over 7 days and 2.1 TB with replication factor 3",
        "Flink compute and state: scales with boards and window fan-out, about 32 window updates per event, and checkpoint size",
        "Redis memory: 20 MB for 1000 boards and about 400 MB for 20,000 boards, which is cheap",
        "Spark batch: an hourly job over about 4 GB rather than a rescan of 100 GB per day"
      ],
      multiRegion: "Rankings are eventually consistent globally. Computation runs in the primary region and replicates Redis boards to read replicas in other regions, while historical snapshots reside in Cassandra with regional partitioning for data residency."
    }
  },
  title: "Design Top K Rankings System (App Store / Amazon Bestsellers)",
  order: 14,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer which metrics you rank by, which time windows matter, and whether approximate counts are acceptable. Historical snapshots and multi-dimensional boards are common follow-ups.</p>
          <ul>
            <li>Compute and display top K items (K = 10, 50, 100) ranked by a chosen metric (sales, downloads, ratings, revenue), distinguishing between near-real-time approximate trending views and authoritative exact historical leaderboards</li>
            <li>Support multi-dimensional ranking across category (e.g., games, productivity, overall), geography (e.g., US, UK, global), time period (hourly, daily, weekly, monthly, all-time), and metric (downloads, revenue, ratings, active users)</li>
            <li>Near real-time updates ensuring rankings reflect recent activity within minutes</li>
            <li>Support historical point-in-time rankings to resolve queries such as identifying what ranked number one on a past date</li>
            <li>Handle large scale across millions of items and billions of events such as purchases and downloads</li>
            <li>Expose pre-computed ranked lists via low-latency client APIs</li>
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
          <p>Your interviewer will care most about read latency on precomputed boards and event ingestion throughput. Frame this as a streaming problem early, because storing every item counter in memory is impossible at billion-event scale.</p>
          <ul>
            <li><strong>Low Latency</strong>: Return top K lists in under 50 ms</li>
            <li><strong>High Availability</strong>: 99.99% uptime for read paths</li>
            <li><strong>Scalability</strong>: Process billions of ranking events per day</li>
            <li><strong>Accuracy</strong>: Real-time streaming leaderboards use approximate Count-Min Sketch frequency estimation paired with Top-K heap state and may exhibit small boundary rank variance. In contrast, official daily, weekly, and historical rankings are reconciled using exact batch aggregation, with Redis continuously serving the precomputed ranking view for clients.</li>
            <li><strong>Freshness</strong>: Update rankings every 1 to 5 minutes</li>
            <li><strong>Read-Heavy</strong>: Millions of users viewing rankings with relatively few events generated per user</li>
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
          <p>
            Run this math before choosing between exact and approximate counting. Events per second and the number of boards decide how much counter state exists, which in turn decides whether exact counters are enough or a Count-Min Sketch is worth its complexity. The baseline is 1000 boards, which is 50 categories times 5 time periods times 4 metrics for the global geography. The expanded scenario adds 20 geographies and reaches 20,000 boards.
          </p>
          <CapacityTable rows={capacityRows} />
          <p>
            The 1B events per day divide by 86,400 seconds to give about 11.6K events per second, and the 60K peak is a 5x planning factor for launches and holiday spikes. Each board keeps 100 entries at about 200 bytes, so 1000 boards need 20 MB in Redis and 20,000 boards need about 400 MB. Both fit on one small Redis cluster, so memory in the serving tier is never the constraint. The raw log is 1B times 100 bytes, or 100 GB per day, which becomes 700 GB over the 7 day Kafka retention and 2.1 TB once replicated three times.
          </p>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: ask whether rankings must be exact or approximate, because that single requirement dictates the entire aggregation layer architecture.</p>
          </div>
          <p>
            Walk your interviewer through the diagram by write vs read paths. Events enter through Kafka and get aggregated in Flink using min-heaps and optional Count-Min Sketches.
            We flush precomputed top-K boards to Redis sorted sets so reads never sort at query time. An hourly Spark job reconciles approximate counts against raw events and writes historical snapshots to Cassandra.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            The aggregation layer forms the central pivot of the architecture, requiring a structured discussion of event ingestion, stream processing, and read serving in sequence.
          </p>
          <section>
            <h3>Event Ingestion (Purchase and Download Services)</h3>
            <p>Events enter the pipeline here, where keeping the ingestion path asynchronous ensures client writes and downstream reads remain fast.</p>
            <ul>
              <li>Validate incoming events through verified purchase confirmation and deduplicate by device identifier within a 24-hour window for free downloads</li>
              <li>Publish to the Kafka <code>ranking-events</code> topic using <code>item_id</code> as the partition key to guarantee item-level ordering</li>
              <li>Return HTTP 202 Accepted immediately because ranking aggregation is fully asynchronous</li>
              <li><strong>Fraud filter</strong>: Device dedupe and velocity caps per IP and account are enforced here, before publishing. Model-based fraud scores are applied later in Flink before events qualify for heap updates</li>
            </ul>
          </section>

          <section>
            <h3>Stream Processing (Apache Flink): The Core Engine</h3>
            <p>This is where event aggregation happens, with the choice between exact and approximate counting serving as the critical architectural decision.</p>
            <p><strong>Approach 1: Exact Count Pipeline (for small-to-medium scale)</strong></p>
            <CodeBlock language="yaml" code={flinkExact} />
            <p><strong>Approach 2: Approximate Count (for massive scale): Count-Min Sketch + Heap</strong></p>
            <p>When tracking millions of unique items, maintaining exact counters for every entity in memory becomes cost-prohibitive.</p>
            <p><strong>Count-Min Sketch</strong>:</p>
            <ul>
              <li>Probabilistic data structure consisting of d hash functions across a matrix of w counters</li>
              <li>On an event for item X, hash the item key with each of the d functions and increment the corresponding d counters</li>
              <li>To query the frequency of item X, evaluate all d mapped counters and take their minimum value</li>
              <li><strong>Space</strong>: O(w x d) counters, independent of how many items exist. With w = 272,000 and d = 5 at 4 bytes per counter, the busiest board needs about 5.4 MB</li>
              <li><strong>Error</strong>: The sketch only overcounts. An estimate exceeds the true count by at most ε x N with probability at least 1 minus e^-d, where ε = e / w and N is the number of events in the window. Here ε is about 0.001%, so on the busiest daily board (N = 1B) the overcount stays under 10K, and that is at most 1% of a boundary item that holds at least 1M events</li>
              <li><strong>Windows</strong>: Sketches are linear, so a sliding window is the element-wise sum of its per-slide sketches</li>
            </ul>
            <p><strong>Min-Heap for Top K</strong>:</p>
            <CodeBlock language="typescript" code={cmsHeapCode} />
            <p><strong>Combined Streaming Approach</strong>:</p>
            <ol>
              <li>Count-Min Sketch tracks approximate counts across all items with minimal memory consumption</li>
              <li>A Min-Heap of size K maintains the running set of current top candidates</li>
              <li>When a new event arrives:
                <ul>
                  <li>Increment the item count across sketch counters</li>
                  <li>Query the minimum counter estimate to check if the item qualifies for the top-K heap</li>
                  <li>If the count exceeds the heap root, insert or update the item in the heap</li>
                </ul>
              </li>
              <li>Periodically flush the local heap state to Redis sorted sets</li>
            </ol>
            <p><strong>Multi-Dimensional Keyed State Architecture</strong>:</p>
            <p>
              Because the system supports multiple dimensions such as category, geography, time period, and metric (1000 boards at baseline and up to 20,000 when every geography is enabled), streaming aggregation is keyed by the specific leaderboard dimensions:
            </p>
            <CodeBlock language="text" code={`Partition Worker
  ├── Dimension Key A (e.g., games:us:daily:downloads) → Top-K Min-Heap State
  ├── Dimension Key B (e.g., productivity:global:hourly:revenue) → Top-K Min-Heap State
  └── Dimension Key C (e.g., education:uk:weekly:ratings) → Top-K Min-Heap State`} />
            <p>
              Kafka partitioning provides distributed ingest throughput across 64 partitions. Flink keyed state using <code>KeyBy(category, geography, metric, item_id)</code> maintains independent aggregation state for each relevant leaderboard. Crucially, the system does not maintain a single heap that incorrectly mixes unrelated leaderboards together. Downstream, local Top-K heap results from the Flink subtasks are merged exclusively for their corresponding category, geography, metric, and time window. This merge is exact because keyBy sends every event of an item to one subtask, so an item&apos;s count is never split. Any item in the global top K must therefore be in the top K of the one subtask that owns it.
            </p>
          </section>

          <section>
            <h3>Time-Windowed Rankings</h3>
            <p>The choice between sliding and tumbling windows fundamentally changes how trending content feels to users, making it important to justify your selection.</p>
            <CodeBlock language="yaml" code={timeWindows} />
            <p><strong>Exponential Decay for Trending Calculations</strong>:</p>
            <p>Instead of rigid fixed windows, exponential decay weights recent activity higher than historical events:</p>
            <CodeBlock language="python" code={expDecay} />
          </section>

          <section>
            <h3>Redis (Ranking Cache)</h3>
            <p>Pre-computed rankings reside in memory so client reads never require on-the-fly sorting at query time.</p>
            <p>Each ranking leaderboard is backed by a Redis Sorted Set. The merge stage never edits a live board in place. It builds the new top 100 under a temporary key and swaps it in with <code>RENAME</code>, so a reader sees either the old board or the new one and members that fell out of the top K disappear with the swap. In Redis Cluster both keys must hash to the same slot for <code>RENAME</code> to work, so wrap the board name in a hash tag (for example <code>{'{'}ranking:games:US:daily:downloads{'}'}:next</code>) and delete any leftover temporary key before building.</p>
            <CodeBlock language="redis" code={redisSortedSet} />
          </section>

          <section>
            <h3>Ranking Service (Read API)</h3>
            <p>The read API delivers pre-computed leaderboards from cache, keeping computationally heavy sorting off the critical hot path.</p>
            <ul>
              <li>Stateless API instances serve read requests directly from Redis cluster replicas</li>
              <li>Querying <code>ZREVRANGE ranking:{'{'}category{'}'}:{'{'}geography{'}'}:{'{'}period{'}'}:{'{'}metric{'}'} 0 K-1</code> returns the top-K leaderboard in under 5 milliseconds</li>
              <li><code>ZREVRANK</code> executes fast single-item rank lookups across multiple leaderboards concurrently. A board holds only 100 entries, so an item outside the top 100 gets a bucketed answer such as 100+ instead of an exact rank</li>
              <li>Historical point-in-time queries route to Cassandra snapshots generated by the hourly Spark batch process</li>
            </ul>
          </section>

          <section>
            <h3>Batch Pipeline (Spark): Reconciliation</h3>
            <p>An hourly batch reconciliation pipeline corrects any mathematical drift introduced by the approximate real-time stream processing layer.</p>
            <ul>
              <li>Each hourly Spark job reads only the hour that just closed, about 41.7M events or 4 GB, from the 256 Cassandra buckets in parallel (and alternatively from cloud object storage such as S3 in Parquet format), avoiding single monolithic partition scans</li>
              <li>The job computes exact counts per item and board for that hour without probabilistic approximations and stores them as hourly totals, so a daily board is the sum of 24 exact hourly totals and never needs a 100 GB rescan</li>
              <li>The Flink merge stage builds each daily, weekly, monthly and all-time board as the exact totals of the closed hours plus the sketch estimate of the live hour, so a sketch overcount survives at most one hour and Spark and Flink never overwrite each other</li>
              <li>The pipeline persists immutable historical ranking snapshots into Cassandra to support point-in-time queries</li>
            </ul>
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>The event bus decouples ingestion producers from downstream processing consumers and absorbs burst traffic spikes.</p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
          <p>
            Sketch the primary read endpoints first, focusing on top-K leaderboard retrieval and individual item rank lookups because interviewers frequently prioritize these contracts.
          </p>
          <section>
            <h3>Ranking API Domain Signatures</h3>
            <p>TypeScript interfaces defining operational signatures and parameters across services:</p>
            <CodeBlock language="typescript" code={rankingApiSignatures} />
          </section>
          <section>
            <h3>Get Top K Leaderboard</h3>
            <CodeBlock language="http" code={getTopKApi} />
          </section>
          <section>
            <h3>Get Item Rank</h3>
            <CodeBlock language="http" code={getItemRankApi} />
          </section>
          <section>
            <h3>Get Historical Rankings</h3>
            <CodeBlock language="http" code={getHistoricalRankingsApi} />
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
          <p>Your data model separates active leaderboards in Redis from cold historical records in Cassandra so live reads never query the raw event log.</p>
          <section>
            <h3>Kafka Topic: <code>ranking-events</code></h3>
            <CodeBlock language="json" code={kafkaEvent} />
          </section>
          <section>
            <h3>Redis: Ranked Lists</h3>
            <CodeBlock language="yaml" code={redisDataModelSchema} />
          </section>
          <section>
            <h3>Cassandra: Historical Rankings</h3>
            <p className="text-sm text-muted mb-2">
              Historical rankings are partitioned by composite key <code>(category, geography, period, metric)</code> to cleanly isolate historical snapshots across every supported multi-dimensional leaderboard. Within each partition, rows cluster by <code>snapshot_date DESC, rank ASC</code> to provide immediate point-in-time leaderboard retrieval.
            </p>
            <CodeBlock language="sql" code={historicalRankingsTable} />
          </section>
          <section>
            <h3>Cassandra: Raw Events (for batch reconciliation)</h3>
            <p className="text-sm text-muted mb-2">
              At ~1B events per day (~41.7M events per hour), composite partitioning by <code>(event_date, event_hour, bucket)</code> splits hourly events across 256 deterministic buckets derived via <code>abs(hash(event_id)) % 256</code>. At roughly 100 bytes per row that is about 163K rows (16 MB) per partition on an average hour, and even a full hour at the 60K per second peak (216M events) stays near 844K rows (84 MB). That keeps every partition under the commonly cited guideline of about 100 MB for Cassandra. Spark reconciliation reads these bucketed partitions concurrently in parallel rather than scanning an unmanageable monolithic hourly partition. Cloud object storage (such as S3 with Parquet formatting) also serves as an alternate or complementary immutable event store for long-term batch processing.
            </p>
            <CodeBlock language="sql" code={rankingEventsTable} />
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
          <p>Flink worker failover, Count-Min Sketch drift, and fraud-inflated counts require explicit architectural protections.</p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftTableRows}
          />
          <section>
            <h3>Specific: Handling Rank Manipulation and Fraud</h3>
            <p>Bad actors frequently attempt to manipulate top charts through automated bot farms and simulated download activity.</p>
            <ul>
              <li>Only count verified financial transactions and completed downloads, discarding refunded or cancelled events</li>
              <li>Employ device fingerprinting to detect coordinated bot farm installations</li>
              <li>Apply velocity anomaly checks to flag sudden download spikes for review</li>
              <li>Filter out events originating from flagged fraudulent accounts before updating ranking heaps</li>
            </ul>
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
          <p>Multi-dimensional leaderboards, time-decay scoring, and fraud detection represent advanced system design evaluation topics. The share-count variant of this problem is <Link prefetch={false} href="/system-design/problems/44-top-k-shared-articles" className="content-internal-link">Top K Most Shared Articles</Link>, which swaps the Count-Min Sketch for Space-Saving summaries over fixed panes.</p>
          <section>
            <h3>Lambda Architecture (Real-time and Batch)</h3>
            <CodeBlock language="yaml" code={lambdaArch} />
          </section>
          <section>
            <h3>Multi-Dimensional Rankings</h3>
            <p className="text-sm text-muted mb-2">
              This article uses two board counts. The baseline is 1000 boards (50 categories x 5 periods x 4 metrics for the global geography), which is what the capacity table sizes. The expanded deployment is 20,000 boards (50 categories x 20 geographies x 5 periods x 4 metrics). Every sizing figure elsewhere in the article refers to one of these two.
            </p>
            <CodeBlock language="yaml" code={multiDim} />
          </section>
          <section>
            <h3>Heavy Hitters Problem</h3>
            <p>The Top-K problem connects to the classic Heavy Hitters problem in streaming algorithms:</p>
            <ul>
              <li><strong>Misra-Gries Algorithm</strong>: Maintains at most K-1 candidates using O(K) space</li>
              <li><strong>Space-Saving Algorithm</strong>: Keeps top K counters and replaces the minimum counter when a new item arrives</li>
              <li><strong>Lossy Counting</strong>: Maintains approximate counts with a mathematically guaranteed error bound</li>
            </ul>
            <p>For system design interviews, pairing a <strong>Count-Min Sketch with a Min-Heap</strong> is the most practical and widely recognized pattern.</p>
          </section>

          <section>
            <h3>Related Problems and Concepts</h3>
            <p>
              Windowed aggregation patterns connect directly to{" "}
              <Link prefetch={false} href="/system-design/problems/16-distributed-stream-processing" className="content-internal-link">
                Distributed Stream Processing
              </Link>{" "}
              for Flink state management and{" "}
              <Link prefetch={false} href="/system-design/problems/43-trending-topics" className="content-internal-link">
                Trending Topics
              </Link>{" "}
              for velocity scoring models. The variant that ranks articles by share count over rolling windows, with pane based windows and Space-Saving instead of a Count-Min Sketch, is{" "}
              <Link prefetch={false} href="/system-design/problems/44-top-k-shared-articles" className="content-internal-link">
                Top K Most Shared Articles
              </Link>
              . Probabilistic sketch structures and hash matrix foundations are detailed in{" "}
              <Link prefetch={false} href="/system-design/core-concepts/26-bloom-filter" className="content-internal-link">
                Bloom Filter
              </Link>.
            </p>
          </section>

          <section>
            <h3>Min-Heap Throughput Example at 60K Events/Sec</h3>
            <p>
              At the 60K events per second peak with K = 100, 16 Flink subtasks consume the 64 Kafka partitions, which is about 4 partitions and 3,750 events per second per subtask. Kafka partition count and Flink parallelism are decoupled, so Kafka provides storage-level parallel ingress while Flink parallelism scales independently with compute load.
            </p>
            <p>
              Each event updates about 32 window instances, which is 2 boards (its category and overall) times 16 windows (12 overlapping hourly slides plus daily, weekly, monthly and all-time). A sketch increment costs roughly 200 nanoseconds and the comparison against the heap root roughly 50 nanoseconds, so one event costs about 8 microseconds of CPU. At 60K events per second that is under half a core of work across the whole job, and 600K events per second would need about 5 cores. Sketch arithmetic is therefore never the bottleneck, and the pressure shows up in the keyBy shuffle, state size and skew instead. Each board window holds 100 heap entries at 64 bytes, which is 6.4 KB, so heaps are negligible next to the sketches.            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on core streaming architecture unless the interviewer prompts for staff depth.</p>
                <ul className="minute-cut-list">
                  <li>Requirements and scope clarification between exact and approximate counting (3 min)</li>
                  <li>Count-Min Sketch combined with min-heap aggregation (7 min)</li>
                  <li>Kafka ingestion and Flink stream windowing (7 min)</li>
                  <li>Redis Sorted Set serving path (5 min)</li>
                  <li>Hourly batch reconciliation sketch (3 min)</li>
                </ul>
              </li>
              <li>Frame the scenario as a streaming problem early, explaining that storing all item counts in memory is infeasible at scale and bounded memory requires approximate algorithms.</li>
              <li>Present the Count-Min Sketch for constant-time frequency estimation, paired with dimension-keyed min-heaps of size K to track candidates per leaderboard without cross-board interference.</li>
              <li>Compare exact aggregation against approximate counting by sizing both. Exact counters for 5M items at 40 counters per item (2 boards x 5 periods x 4 metrics) are about 200M counters (roughly 10 GB of state), while a sketch is 5.4 MB per board, and the gap widens to about 200 GB once geographies are added.</li>
              <li>Discuss the end-to-end update flow, where events arrive via Kafka, stream processors increment sketch counters, and periodic flushes refresh the Redis leaderboard cache for API reads.</li>
              <li>Specify the mathematical error tolerance, emphasizing that Count-Min Sketch overcounts but never undercounts, which suits trending discovery leaderboards rather than billing systems.</li>
              <li>Clarify the dual-path accuracy model: real-time streaming rankings rely on approximate sketches for speed, whereas authoritative historical leaderboards are reconciled via exact batch jobs over partitioned event logs.</li>
              <li>Apply <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">Back-of-the-Envelope Estimation</Link> to show that a sketch with 5 rows of 272,000 four-byte counters needs about 5.4 MB, where exact counters for every item on every board need tens of gigabytes.</li>
              <li>Address the common pitfall of attempting periodic full batch sorts, noting that sorting a day of 1B raw events cannot complete before subsequent streaming windows close, which is why Spark only reads the one hour that just closed.</li>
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
          <p>Your interviewer will evaluate your trade-off analysis between exact and approximate counting and stream window selection. Walk through each trade-off and state your architectural choice for an App Store-style leaderboard.</p>
          <section>
            <h3>Exact vs Approximate Counting: When Approximate Is Good Enough</h3>
            <h4>Exact counting: a counter per item per board in Flink keyed state</h4>
            <p>Each item appears in its category board and the overall board, for 5 periods and 4 metrics.</p>
            <FormulaList items={[
              { label: "Baseline", formula: String.raw`5\mathrm{M\ items} \times 2\mathrm{\ boards} \times 5\mathrm{\ periods} \times 4\mathrm{\ metrics} = 200\mathrm{M\ counters}`, note: "At about 50 bytes per counter in RocksDB state that is roughly 10 GB, feasible but heavy to checkpoint." },
              { label: "With 20 geographies", formula: String.raw`4\mathrm{B\ counters} \approx 200\mathrm{\ GB}`, note: "This is not feasible. State grows with items x boards, so cost multiplies as dimensions are added." },
            ]} />
            <h4>Approximate counting: Count-Min Sketch, one per board</h4>
            <ul>
              <li><strong>Space:</strong> O(w x d), independent of the number of items.</li>
              <li><strong>Parameters:</strong> w = 272,000 and d = 5 give 1.36M counters x 4 bytes = 5.4 MB for the busiest board.</li>
              <li><strong>Error:</strong> An estimate exceeds the truth by at most (e / w) x N = about 0.001% of the N events in the window, with probability at least 1 - e^-5 = 99.3%. For N = 1B that is under 10K events.</li>
              <li>Boards with less traffic use narrower sketches, so the total stays in the low gigabytes.</li>
            </ul>
            <p><strong>Decision:</strong> At 5M items and 1000 boards exact counting also works, so the sketch is a headroom choice. Choose exact below roughly 10 GB of counter state and sketches once boards or items multiply it. Social hashtags with billions of distinct terms are a case where only a sketch fits.</p>
            <h4>Why a small error is acceptable for top-K</h4>
            <ContentTable
              headers={["Item", "True count", "Sketch estimate"]}
              rows={[
                { "Item": "A", "True count": "1000", "Sketch estimate": "1001" },
                { "Item": "B", "True count": "999", "Sketch estimate": "1000" },
                { "Item": "C", "True count": "998", "Sketch estimate": "999" },
              ]}
              caption="A uniform slight overcount keeps the order."
            />
            <p>Near rank K two items can swap, which is acceptable for trending discovery. It is not acceptable for financial accounting or prize payouts, which is why closed hours use exact Spark totals.</p>
          </section>

          <section>
            <h3>Flink Tumbling vs Sliding vs Session Windows</h3>
            <p>For ranking systems, three primary stream window types apply:</p>
            <ContentTable
              headers={["Window", "Intervals or configuration", "Advantages", "Disadvantages", "Best for"]}
              rows={[
                { "Window": "Tumbling (non-overlapping fixed intervals)", "Intervals or configuration": "[0-5 min], [5-10 min], [10-15 min]", "Advantages": "Computationally simple and efficient because each event is processed exactly once", "Disadvantages": "Rankings exhibit boundary jumps rather than continuous trends. A 1-hour tumbling window that just reset holds almost no data, so its board is nearly empty for the first minutes", "Best for": "Official daily and weekly charts that should not move after they close" },
                { "Window": "Sliding (overlapping continuous intervals)", "Intervals or configuration": "Window size = 5 minutes, slide interval = 1 minute. [0-5 min], [1-6 min], [2-7 min], [3-8 min]", "Advantages": "Produces smooth, continuous updates that reflect immediate momentum", "Disadvantages": "Each event lands in size / slide windows (5 for this trending board, 12 for the 1-hour window with a 5-minute slide). Requires maintaining state across all active sliding slices in memory", "Best for": "Live Trending Now and the hourly leaderboard" },
                { "Window": "Session (inactivity-based intervals)", "Intervals or configuration": "Groups activity bursts separated by inactivity gaps greater than 30 minutes", "Advantages": "Natural grouping for individual user navigation sessions", "Disadvantages": "Unpredictable duration and cardinality make it unsuitable for global top-K lists", "Best for": "User behavioral analytics rather than global rankings" },
              ]}
            />
            <h4>Recommendation for rankings</h4>
            <ul>
              <li>Live trending board: sliding window (5-minute window, 1-minute slide).</li>
              <li>Hourly leaderboard: sliding window (1 hour, 5-minute slide).</li>
              <li>Daily, weekly and monthly charts: tumbling windows built from exact hourly totals.</li>
              <li>Viral trend detection: sliding window combined with exponential time decay.</li>
            </ul>
          </section>

          <section>
            <h3>Reconciling Real-Time vs Batch Rankings</h3>
            <ContentTable
              headers={["Layer", "Operational strengths", "Operational trade-offs"]}
              rows={[
                { "Layer": "Speed Layer: Apache Flink with approximately 5-second latency", "Operational strengths": "Delivers near-real-time updates reflecting the latest 5 minutes of activity", "Operational trade-offs": "Count-Min Sketch introduces bounded overcounting and can occasionally swap items near rank K. Flink operator state resides in memory and relies on checkpoint recovery during node restarts. Late-arriving events exceeding the watermark threshold are dropped, leading to slight undercounts" },
                { "Layer": "Batch Layer: Apache Spark running on hourly intervals", "Operational strengths": "Computes exact counts for the hour that just closed, including late arrivals", "Operational trade-offs": "Data reflects ground truth but is stale by up to 1 hour" },
                { "Layer": "Serving Layer: Redis Sorted Sets", "Operational strengths": "Serves low-latency reads directly from pre-computed sorted sets", "Operational trade-offs": "The merge stage builds each daily, weekly, monthly and all-time board as exact closed-hour totals from Spark plus the sketch estimate of the live hour, so Spark never overwrites Redis and the two writers cannot race" },
              ]}
            />
            <p><strong>Why real-time cannot run in batch-only mode:</strong> Users expect immediate feedback for viral events, whereas hourly updates feel static and unresponsive.</p>
            <p><strong>Why streaming alone is insufficient without batch reconciliation:</strong> Without an authoritative batch reconciliation job, streaming inaccuracies and dropped late events accumulate over days.</p>
            <FlowList items={[
              { title: "Serve reads", children: "Redis serves user reads with under 5-millisecond latency from the speed layer." },
              { title: "Reconcile every hour", children: "The Spark batch job computes exact totals for the closed hour." },
              { title: "Bound the error", children: "The error of a board is limited to the live hour, where the sketch bound applies (under 1% for the busiest boards)." },
            ]} />
          </section>

          <section>
            <h3>The Count Inflation Problem in Ranking Systems</h3>
            <p>Fraudulent actors artificially inflate event counts to boost product rankings.</p>
            <h4>1. Velocity Anomaly Detection</h4>
            <p>An application normally averages 10K downloads per day across 30 days. The same application then receives 500K downloads in 1 hour, a full day&apos;s average repeated 50 times within one hour. Flag the application for review and apply a fraud discount factor to its ranking score.</p>
            <h4>2. Device and Account Deduplication (in the ingestion API, before publishing)</h4>
            <p>Multiple downloads from the same physical device count only once per 24-hour window.</p>
            <CodeBlock language="redis" code={`SET dedup:{device_id}:{item_id} 1 NX EX 86400`} />
            <p>Publish the event only when SET returns OK, meaning the key was newly created.</p>
            <h4>3. Source Velocity Throttling (in the ingestion API)</h4>
            <ul>
              <li>Enforce a maximum of 1,000 downloads per IP address per hour, high enough for shared NAT addresses.</li>
              <li>Enforce a maximum of 10 downloads per user account per day for standard consumers.</li>
            </ul>
            <CodeBlock language="redis" code={`INCR downloads:{ip}:{hour}
EXPIRE downloads:{ip}:{hour} 3600`} />
            <h4>4. Model-Based Post-Hoc Weighting (in Flink)</h4>
            <p>Machine learning pipelines generate a <code>fraud_score</code> between 0 and 1 for each event. Events with suspicious velocity from newly created accounts receive up to a 70% count discount. The <code>fraud_detector</code> consumer publishes scores to a <code>fraud-signals</code> topic, and Flink reads it as broadcast state and applies a weighted count increment:</p>
            <CodeBlock language="typescript" code={`actual_count += (1.0 - fraud_score) * event_value`} />
            <p>Raw fraudulent events are logged, but ranking scores reflect clean, verified demand.</p>
          </section>
        </div>
      ),
    },
  ],
};
