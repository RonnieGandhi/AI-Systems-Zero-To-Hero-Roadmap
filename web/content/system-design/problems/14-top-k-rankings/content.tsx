import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Total items", calculation: "Given (assumption documented in value)", value: "5M" },
  { metric: "Events (purchases/downloads) / day", calculation: "Given (assumption documented in value)", value: "1B" },
  { metric: "Events / sec", calculation: "1B ÷ 86400", value: "~12K (peak 60K)" },
  { metric: "Event size", calculation: "Given (assumption documented in value)", value: "100 bytes" },
  { metric: "Top K lists to maintain", calculation: "1000 (categories x time periods)", value: "1000 (categories x time periods)" },
  { metric: "List storage", calculation: "1000 x 100 entries x 200B", value: "20 MB" },
  { metric: "Event storage / day", calculation: "1B x 100B", value: "100 GB" },
];

const flinkExact = `Flink Pipeline Topology (Dimension-Aware Multi-Board Aggregation):
  Source: Kafka topic 'ranking-events' (64 partitions distributing ingest throughput)
  KeyBy: (category, geography, metric, item_id) for item-level event accumulation
  Window: Tumbling or sliding window (e.g., 5-minute sliding or 24-hour tumbling)
  Aggregate: Incremental count accumulator per item within each dimension combination
  Keyed Process / Top K: Independent min-heap of size K per logical leaderboard key:
    Partition Worker
      ├── Dimension Key A (e.g., games:us:daily:downloads) → Min-Heap (size K)
      ├── Dimension Key B (e.g., productivity:global:hourly:revenue) → Min-Heap (size K)
      └── ...
  Merge Stage: Downstream reduce operator groups partial heaps by matching leaderboard key
  Sink: Redis Sorted Sets updated per board (ranking:{category}:{geography}:{period}:{metric})`;

const cmsHeapCode = `interface RankedItem {
  itemId: string;
  count: number;
}

// Maintain a min-heap of size K over incoming streaming events for a specific leaderboard
function updateTopKHeap(heap: MinHeap<RankedItem>, item: RankedItem, k: number): void {
  if (heap.size() < k) {
    heap.insert(item);
  } else if (item.count > heap.peek().count) {
    heap.poll();
    heap.insert(item);
  }
}`;

const timeWindows = `# Time-windowed aggregation configurations
hourly_rankings:
  window_type: "sliding"
  duration: "1 hour"
  slide_interval: "5 minutes"
  use_case: "Near-real-time trending leaderboards"

daily_rankings:
  window_type: "tumbling"
  duration: "24 hours"
  use_case: "Official daily top lists"

weekly_rankings:
  window_type: "tumbling"
  duration: "7 days"
  use_case: "Weekly chart summaries"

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

# Atomically update or insert an item score from Flink flush
ZADD ranking:games:US:daily:downloads 15432 app123`;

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
    bucket      INT,           -- Deterministic bucket: abs(hash(event_id)) % 64 to keep partition sizes under 100 MB (~650K rows)
    event_id    UUID,
    item_id     TEXT,
    event_type  TEXT,
    category    TEXT,
    value       INT,
    timestamp   TIMESTAMP,
    PRIMARY KEY ((event_date, event_hour, bucket), event_id)
);`;

const ftTableRows = [
  { concern: "Flink failure", solution: "Checkpoint state to S3 every 30 seconds and restart workers from the latest verified checkpoint" },
  { concern: "Redis data loss", solution: "Batch pipeline can reconstruct rankings from raw events" },
  { concern: "Count-Min Sketch drift", solution: "Hourly reconciliation via Spark batch job" },
  { concern: "Event loss", solution: "Kafka uses RF=3 and min.insync.replicas=2 to preserve acknowledged events across tolerated broker failures, while the immutable event log supports replay and downstream recovery" },
  { concern: "Stale rankings", solution: "Serve rankings directly from Redis with staleness bounded by the window interval, which remains fully acceptable for clients" },
];

const lambdaArch = `speed_layer:
  engine: "Apache Flink"
  latency: "Real-time (~5 seconds)"
  precision: "Approximate (Count-Min Sketch + Min-Heap)"
  sink: "Redis Sorted Sets"

batch_layer:
  engine: "Apache Spark"
  schedule: "Hourly batch reconciliation"
  precision: "Exact raw event aggregation"
  storage: "Cassandra (cold snapshots) and Redis overwrite"

serving_layer:
  store: "Redis"
  access: "Pre-computed Sorted Sets queried via ZREVRANGE in under 5ms"`;

const multiDim = `dimensions:
  category: ["games", "productivity", "education", "utilities"]
  geography: ["US", "UK", "IN", "DE", "global"]
  time_period: ["hourly", "daily", "weekly", "monthly", "all-time"]
  metric: ["downloads", "revenue", "ratings", "active_users"]

calculation:
  formula: "total_lists = categories * geographies * periods * metrics"
  example: "50 categories * 20 geographies * 5 periods * 4 metrics = 20,000 ranking lists"
  storage_strategy: "Each ranking list is maintained independently as a Redis Sorted Set"`;

const exactVsApprox = `Exact counting (for small-to-medium scale):
  Each item maintains an explicit counter in a hash map
  Space complexity: O(N) where N represents unique item cardinality
  At 10M unique items * 8 bytes = 80 MB (viable for in-memory state)
  At 1B unique items * 8 bytes = 8 GB, making in-memory aggregation prohibitive
  
  Recommendation: Use when unique items N < 10M per window and exact counts are required
  Production example: App Store top 100 apps (approximately 5M total catalog items)

Approximate counting (Count-Min Sketch for massive scale):
  Space complexity: O(w * d), remaining constant regardless of item count N
  Typical parameters: w = 10,000, d = 5 yielding 50,000 counters * 8 bytes = 400 KB
  Error bound: epsilon = e / w = 2.71 / 10,000 = 0.027% maximum overcount
  
  Recommendation: Use when unique items N > 10M and exact memory allocation is prohibitive
  Production example: Trending social hashtags with billions of distinct terms

Architectural insight: Top-K ranking is significantly more tolerant of approximation than exact counting:
  Suppose true counts are: Item A = 1000, Item B = 999, Item C = 998
  Count-Min Sketch might estimate: Item A = 1001, Item B = 1000, Item C = 999 (uniform slight overcount)
  The relative ordering remains preserved, so the resulting Top-K set remains accurate
  
  Boundary condition: If two items share nearly identical counts (such as A = 1000 and B = 999):
    The sketch may swap adjacent ranks, which is acceptable for trending discovery
    This approximation is unacceptable for official financial accounting or competitive prize payouts`;

const windowTypes = `For ranking systems, three primary stream window types apply:

Tumbling Windows (non-overlapping fixed intervals):
  Intervals: [0-5 min], [5-10 min], [10-15 min]
  Advantages: Computationally simple and efficient because each event is processed exactly once
  Disadvantages: Rankings exhibit boundary jumps rather than continuous trends
    At minute 59, a 1-hour tumbling window holds only 5 minutes of data for the next window
    At minute 60, the window resets abruptly, causing sharp rank transitions
  Best for: Formal batch snapshot intervals such as official hourly charts

Sliding Windows (overlapping continuous intervals):
  Configuration: Window size = 5 minutes, slide interval = 1 minute
  Intervals: [0-5 min], [1-6 min], [2-7 min], [3-8 min]
  Advantages: Produces smooth, continuous updates that reflect immediate momentum
  Disadvantages: Increases processing overhead because each event contributes to multiple active windows
  Resource cost: Requires maintaining state across all active sliding slices in memory
  Best for: Live "Trending Now" leaderboards updating every minute

Session Windows (inactivity-based intervals):
  Configuration: Groups activity bursts separated by inactivity gaps greater than 30 minutes
  Advantages: Natural grouping for individual user navigation sessions
  Disadvantages: Unpredictable duration and cardinality make it unsuitable for global top-K lists
  Best for: User behavioral analytics rather than global rankings

Architectural recommendation for rankings:
  Real-time client display: Sliding window (5-minute window, 1-minute slide) to show continuous momentum
  Official hourly leaderboards: Tumbling window to provide stable, non-overlapping historical records
  Viral trend detection: Sliding window combined with exponential time decay`;

const lambdaReconciliation = `Lambda Architecture for Top-K Ranking Systems:

Speed Layer (Apache Flink with approximately 5-second latency):
  Operational strengths: Delivers near-real-time updates reflecting the latest 5 minutes of activity
  Operational trade-offs:
    Count-Min Sketch introduces bounded overcounting and can occasionally swap items near rank K
    Flink operator state resides in memory and relies on checkpoint recovery during node restarts
    Late-arriving events exceeding the watermark threshold are dropped, leading to slight undercounts

Batch Layer (Apache Spark running on hourly intervals):
  Operational strengths: Computes exact counts across all historical events, including late arrivals
  Operational trade-offs: Data reflects ground truth but is stale by up to 1 hour

Serving Layer (Redis Sorted Sets):
  Unified view: Serves low-latency reads directly from pre-computed sorted sets
  Correction model: Hourly batch jobs overwrite approximate values with exact reconciled counts

Why real-time cannot run in batch-only mode:
  Users expect immediate feedback for viral events, whereas hourly updates feel static and unresponsive

Why streaming alone is insufficient without batch reconciliation:
  Without an authoritative batch reconciliation job, streaming inaccuracies and dropped late events accumulate over days

Practical production pattern:
  Redis serves user reads with under 5-millisecond latency from the speed layer
  Every hour, the Spark batch job computes exact figures and overwrites the Redis keys
  Maximum inaccuracy is kept below 1% during active windows and reset hourly`;

const countInflation = `Challenge: Fraudulent actors artificially inflate event counts to boost product rankings.

Detection and Mitigation Strategies:

1. Velocity Anomaly Detection:
   Baseline: An application normally averages 10K downloads per day across 30 days
   Anomaly: The same application receives 500K downloads in 1 hour (a 50x spike)
   Action: Flag the application for review and apply a fraud discount factor to its ranking score

2. Device and Account Deduplication:
   Rule: Multiple downloads from the same physical device count only once per 24-hour window
   Implementation: SETEX dedup:{device_id}:{item_id} 86400 "1" in Redis
   Execution: Increment ranking counters only when the deduplication key is newly created (SETNX)

3. Source Velocity Throttling:
   Enforce a maximum of 1,000 downloads per IP address per hour
   Enforce a maximum of 10 downloads per user account per day for standard consumers
   Implementation: INCR downloads:{ip}:{hour} with automated TTL expiration in Redis

4. Model-Based Post-Hoc Weighting:
   Machine learning pipelines generate a fraud_score between 0 and 1 for each event
   Events with suspicious velocity from newly created accounts receive up to a 70% count discount
   Implementation: Flink computes fraud_score per event and applies a weighted count increment:
     actual_count += (1.0 - fraud_score) * event_value
   Result: Raw fraudulent events are logged, but ranking scores reflect clean, verified demand`;

const kafkaEventDesign = `topic: "ranking-events"
partitions: 64
partition_key: "item_id" # guarantees ordering per item within a partition
retention: "7 days"      # batch reconciliation replays from Cassandra when needed
replication_factor: 3
min_insync_replicas: 2

producer:
  idempotence: true # enable.idempotence=true to prevent duplicate counts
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
    description: "Performs batch inserts into Cassandra ranking_events partitioned by date, hour, and deterministic bucket"
  fraud_detector:
    description: "Evaluates velocity and per-IP thresholds before events count toward rankings"

operational_paths:
  sync_path: "Validate payload, publish to ranking-events topic, and return 202 Accepted immediately"
  async_path: "Flink stream aggregation, Redis board update, and Spark hourly reconciliation"
  dead_letter_queue: "ranking-events-dlq with retry limit of 3, alerting when consumer lag exceeds 5 minutes"`;

const commonApiErrors = buildApiErrors(["search"], []);

export const content: ProblemContent = {
  slug: "14-top-k-rankings",
  quickCard: {
    kind: "hld",
    archetype: "A write-heavy event stream folded into precomputed leaderboards. Flink keeps a sketch and a min-heap per board so every read is one Redis sorted set lookup.",
    decisions: [
      { choice: "Count-Min Sketch plus a size-K min-heap per leaderboard", why: "Memory stays constant instead of one counter per item, and a heap update is O(log K). The sketch only overcounts, so ranks near K may swap." },
      { choice: "Flink state keyed by category, geography, metric and item", why: "One global heap would mix unrelated boards. Each board key gets its own heap, merged by key every 60 seconds before Redis." },
      { choice: "Redis sorted sets hold the precomputed boards", why: "ZREVRANGE returns the top K with no sorting at read time. The key encodes category, geography, period and metric." },
      { choice: "Hourly Spark job reconciles against raw events", why: "Exact counts overwrite Redis, fixing sketch drift and dropped late events, and Cassandra snapshots serve point-in-time queries." },
      { choice: "Sliding windows for trending, tumbling for official charts", why: "Sliding gives smooth momentum but each event hits several windows. Tumbling gives stable, non-overlapping records." },
    ],
    numbers: [
      { label: "events per day", value: "1B" },
      { label: "events per second", value: "~12K (peak 60K)" },
      { label: "items tracked", value: "5M" },
      { label: "top-K read p99 latency", value: "< 50ms" },
    ],
    failures: [
      { what: "Bot farm or viral launch inflates a board", fix: "Flag a velocity z-score above 3, dedupe by device for 24 hours, cap per-IP rates, and send jumps over 1000 ranks in an hour to manual review." },
      { what: "Flink consumer lag passes 5 minutes", fix: "Scale task managers and partition parallelism, and serve the previous board with a staleness warning header while it catches up." },
      { what: "Sketch swaps ranks at the K boundary", fix: "The hourly Spark exact counts overwrite Redis, and official historical boards use only the exact batch results." },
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
      arch25: "Start with event ingestion at 12K/sec (60K peak). Show local min-heap per partition maintaining Top-K candidates in O(log K) per event before scaling to multi-dimensional approximate sketches.",
      arch50: "Add Count-Min Sketch for 5M items, Flink tumbling windows for daily/weekly boards, Redis ZSET cache for reads.",
      arch75: "Staff: multi-dimensional boards (1000 category x period combos), Spark hourly reconciliation, and time-decay scoring for trending."
    },
    preamble: {
      prompt: "Design a top-K rankings system like the App Store or Amazon Bestsellers. Track 1B purchase/download events per day across 5M items and serve top-10/50/100 lists by category and time window within minutes.",
      clarifyingQuestions: [
        {
          question: "Must rankings be exact, or is approximate within 1% acceptable?",
          why: "Exact accuracy requires dedicated per-item counters, whereas approximate counting unlocks Count-Min Sketch and suits trending boards where minor rank boundary differences do not impact user experience."
        },
        {
          question: "Which time windows are required, such as real-time, hourly, daily, weekly, or all-time?",
          why: "Each window requires a dedicated aggregation pipeline, because all-time rankings require cumulative storage whereas an hourly window uses a tumbling or sliding window."
        },
        {
          question: "Do we need historical rankings to answer queries such as what ranked number one last Tuesday?",
          why: "This requires persisting Cassandra snapshots per window, which increases storage requirements but represents a standard feature in app store leaderboards."
        },
        {
          question: "How many independent ranking lists exist across categories, regions, and metrics?",
          why: "Caching 1000 boards with 100 entries each requires only 20 MB of memory, whereas scaling to 100K boards requires a distributed multi-level merge strategy."
        }
      ],
      inScope: [
        "Min-heap per partition",
        "Map-reduce merge",
        "Approximate algorithms",
        "Time-decay scoring",
        "Multi-level aggregation",
        "Capacity estimation with shown math"
      ],
      outOfScope: [
        "Detailed frontend/UI pixel implementation",
        "Org structure, staffing, and hiring plan"
      ],
      assumptions: [
        "1B events/day (~12K/sec, 60K peak), 5M items, rankings stale up to 5 minutes",
        "1000 ranking lists (categories x time periods), with top-K reads completing in under 50ms",
        "Approximate counts within 1% are acceptable for trending discovery, while exact counts are maintained for final daily boards"
      ]
    },
    probes: [
      {
        question: "How would you design Min-heap per partition?",
        answer: "Kafka partitioning across 64 partitions distributes event ingestion load. Within each Flink partition worker, aggregation is keyed by leaderboard dimensions (such as category, geography, metric, and window). Rather than maintaining a single global heap that incorrectly conflates unrelated rankings, Flink keyed state maintains an independent min-heap of size K for each distinct leaderboard key. When an event arrives, the worker updates the item count or sketch for that specific dimension key. If the matching leaderboard's heap has fewer than K entries, it inserts the item directly. If the count exceeds the minimum at the heap root, it pops the root and inserts the new item. At K = 100, each heap update takes O(log K) time, which remains computationally inexpensive even at 60K events per second across partitions. Each local leaderboard heap periodically flushes to a dimension-aligned merge stage before updating Redis sorted sets.",
        level: "senior"
      },
      {
        question: "How would you design map-reduce merge?",
        answer: "In the map phase, each of the 64 Flink partition workers emits a local top-100 list for each active leaderboard key (for example, games in US daily downloads). The downstream reduce phase groups these incoming partial heaps strictly by matching leaderboard dimension key (category, geography, metric, and time window). For each logical leaderboard, the reducer combines up to P = 64 partial heaps into a unified top-100 list using a global min-heap of size K in O(P * K * log K) time. This dimension-aligned merge executes every 60 seconds to refresh the corresponding Redis sorted set for each board, while an hourly Spark batch job reconciles exact counts from raw immutable event partitions.",
        level: "senior"
      },
      {
        question: "How would you design approximate algorithms?",
        answer: "A Count-Min Sketch tracks all 5M items within approximately 2 MB of memory while bounding overcounts to 1%. Pairing the sketch with a min-heap enables efficient streaming updates because every incoming event increments the sketch and immediately checks whether the updated estimate qualifies for the top-K heap. The trade-off is that items near the K boundary may occasionally swap ranks. This small variance is acceptable for trending leaderboards, and an hourly Spark batch job reconciles any drift. At 1B events per day, storing exact per-item counters in Redis would require 5M keys * 8 bytes = 40 MB per window, which is feasible for 5M items but becomes prohibitive as catalog sizes scale to 100M items.",
        level: "senior"
      },
      {
        question: "How would you design time-decay scoring?",
        answer: "Relying purely on raw download counts disproportionately favors established perennial bestsellers. To highlight momentum, the system computes score as current_window_count * decay_factor(age), alongside a velocity metric that calculates the rate delta between the latest hour and the prior hour as a z-score. Redis maintains per-shard counters across sliding windows and merges them globally every 60 seconds. A bot filter enforces rate limits on downloads per IP per hour before incrementing counters, and monitoring alerts trigger when an unknown item exhibits a velocity z-score above 3 to catch potential manipulation early.",
        level: "staff"
      },
      {
        question: "How would you design multi-level aggregation?",
        answer: "Aggregation follows a three-tier hierarchy from item to category and finally to global rankings, where each tier maintains its own dedicated top-K heap. With 1000 categories, 4 time periods, and 3 metrics, the system maintains 12K total leaderboards. Storing 100 entries at 200 bytes each consumes only 20 MB of memory in Redis. Each category leaderboard updates directly from partition heaps, while the global leaderboard merges the top-10 entries from each category rather than rescanning all 5M items. The read path executes a single Redis ZREVRANGE command, ensuring queries require zero sorting or computation at runtime.",
        level: "staff"
      },
      {
        question: "What is the first thing that breaks as traffic grows 10x?",
        answer: "The primary bottleneck is the Flink stream processing job at 600K events per second, where single-operator heap updates become CPU-bound. Because partition counts were originally sized for 60K events per second (64 Kafka partitions consumed across 16 Flink subtasks), a tenfold increase requires scaling Kafka partitions and Flink parallelism proportionally. The secondary bottleneck is Redis hot key contention on viral items during rapid spikes. To resolve this, counters are sharded using an item_id hash prefix and subsequently aggregated during the flush step.",
        level: "senior"
      }
    ],
    evolution: [
      {
        phase: "Phase 1: MVP with Redis Sorted Sets per Category",
        description: "Ingest events synchronously, run INCR per item in a Redis Sorted Set, and execute ZREVRANGE for top-K queries. This handles a single category within a daily window.",
        components: [
          "Event API",
          "Redis ZSET per category",
          "Cron job to snapshot daily board"
        ],
        trigger: "5M items across 4 windows exceeds Redis memory capacity, alongside INCR hot-key contention on viral applications"
      },
      {
        phase: "Phase 2: Stream Processing with Flink and Partitioned Heaps",
        description: "Ingest events through Kafka at 12K per second. Flink maintains a min-heap per partition and flushes to Redis every 60 seconds, using a Count-Min Sketch for approximate tracking across all items.",
        components: [
          "Kafka (ranking-events, 64 partitions)",
          "Flink (heap per partition + CMS)",
          "Redis (cached top-K boards)",
          "Spark hourly reconciliation"
        ],
        trigger: "Sub-5-minute freshness requirements across 1000 category boards exceed synchronous capacity"
      },
      {
        phase: "Phase 3: Multi-Dimensional Scale",
        description: "Introduce time-decay scoring, historical snapshots in Cassandra, bot detection on download velocity, and multi-region read replicas for global store leaderboards.",
        components: [
          "Cassandra (historical rankings)",
          "Velocity-based trending detection",
          "Multi-level aggregation from category to global leaderboards",
          "Bot filter (per-IP rate cap)"
        ],
        trigger: "Historical point-in-time queries are required and rank manipulation is detected during launch campaigns"
      }
    ],
    operational: {
      slos: [
        {
          metric: "Top-K read p99 latency",
          target: "< 50ms",
          rationale: "Pre-computed Redis ZREVRANGE eliminates any sorting at query time"
        },
        {
          metric: "Ranking freshness",
          target: "< 5 minutes",
          rationale: "Flink flushes heaps to Redis every 60 seconds while Spark reconciles boards hourly"
        },
        {
          metric: "Event ingest throughput",
          target: "60K events/sec peak",
          rationale: "1B events per day with a 5x peak factor, with Kafka partition counts sized accordingly"
        },
        {
          metric: "CMS drift vs exact count",
          target: "< 1% error at K boundary",
          rationale: "Hourly Spark reconciliation corrects Count-Min Sketch overcounts"
        }
      ],
      incidents: [
        {
          scenario: "Viral app launch inflates download counts",
          detection: "Velocity z-score exceeds 3 on a single item, or per-IP download rates exceed 100 requests per hour",
          mitigation: "Bot filter caps per-IP rates and routes items that jump over 1000 ranks in one hour to a manual review queue"
        },
        {
          scenario: "Flink consumer lag exceeds 5 minutes",
          detection: "Kafka consumer lag alerts trigger when lag exceeds 5 minutes and Redis board timestamps become stale",
          mitigation: "Scale Flink task managers, increase partition parallelism, and serve the previous board with a staleness warning header"
        },
        {
          scenario: "Count-Min Sketch rank swap at K boundary",
          detection: "Spark reconciliation identifies an item ranked number 99 in approximate output but number 105 in exact computation",
          mitigation: "Hourly Spark batch jobs correct Redis entries, maintaining acceptable trending performance while official historical boards use exact batch results"
        }
      ],
      costDrivers: [
        "Kafka retention: 100 GB/day event storage at 1B x 100B",
        "Flink compute: scales with partition count and event rate",
        "Redis memory: 20 MB for 1000 boards provides cost-efficient storage, while Count-Min Sketch state adds approximately 10 MB",
        "Spark batch: hourly reconciliation job over 1B daily events"
      ],
      multiRegion: "Rankings are eventually consistent globally. Computations execute in the primary region and replicate Redis boards to read replicas, while historical snapshots reside in Cassandra with regional partitioning for data residency."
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
            Run this math before choosing between exact and approximate counting. Events per second and unique item cardinality determine whether a min-heap alone suffices or requires a Count-Min Sketch. Here, 1000 leaderboards serves as the baseline capacity assumption for initial back-of-the-envelope sizing (such as 200 categories across 5 time periods with default global geography and default downloads metric), while 12K and 20K represent expanded multi-dimensional deployment scales discussed later.
          </p>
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
              <li><strong>Fraud filter</strong>: Velocity caps per IP and account are enforced in Flink before events qualify for heap updates</li>
            </ul>
          </section>

          <section>
            <h3>Stream Processing (Apache Flink): The Core Engine</h3>
            <p>This is where event aggregation happens, with the choice between exact and approximate counting serving as the critical architectural decision.</p>
            <p><strong>Approach 1: Exact Count Pipeline (for small-to-medium scale)</strong></p>
            <CodeBlock language="text" code={flinkExact} />
            <p><strong>Approach 2: Approximate Count (for massive scale): Count-Min Sketch + Heap</strong></p>
            <p>When tracking millions of unique items, maintaining exact counters for every entity in memory becomes cost-prohibitive.</p>
            <p><strong>Count-Min Sketch</strong>:</p>
            <ul>
              <li>Probabilistic data structure consisting of d hash functions across a matrix of w counters</li>
              <li>On an event for item X, hash the item key with each of the d functions and increment the corresponding d counters</li>
              <li>To query the frequency of item X, evaluate all d mapped counters and take their minimum value</li>
              <li><strong>Space</strong>: O(w x d), requiring typically 2 MB of memory for under 0.1% error rate</li>
              <li><strong>Error</strong>: The sketch always overcounts and never undercounts, with error bounded mathematically by ε = e / w</li>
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
              Because the system supports multiple dimensions such as category, geography, time period, and metric (potentially yielding 12K to 20K independent ranking lists), streaming aggregation is keyed by the specific leaderboard dimensions:
            </p>
            <CodeBlock language="text" code={`Partition Worker
  ├── Dimension Key A (e.g., games:us:daily:downloads) → Top-K Min-Heap State
  ├── Dimension Key B (e.g., productivity:global:hourly:revenue) → Top-K Min-Heap State
  └── Dimension Key C (e.g., education:uk:weekly:ratings) → Top-K Min-Heap State`} />
            <p>
              Kafka partitioning provides distributed ingest throughput across 64 partitions. Flink keyed state using <code>KeyBy(category, geography, metric, item_id)</code> maintains independent aggregation state for each relevant leaderboard. Crucially, the system does not maintain a single heap that incorrectly mixes unrelated leaderboards together. Downstream, local Top-K heap results from partition workers are merged exclusively for their corresponding category, geography, metric, and time window.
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
            <p>Each ranking leaderboard is backed by a Redis Sorted Set with atomic update operations:</p>
            <CodeBlock language="redis" code={redisSortedSet} />
          </section>

          <section>
            <h3>Ranking Service (Read API)</h3>
            <p>The read API delivers pre-computed leaderboards from cache, keeping computationally heavy sorting off the critical hot path.</p>
            <ul>
              <li>Stateless API instances serve read requests directly from Redis cluster replicas</li>
              <li>Querying <code>ZREVRANGE ranking:{'{'}category{'}'}:{'{'}geography{'}'}:{'{'}period{'}'}:{'{'}metric{'}'} 0 K-1</code> returns the top-K leaderboard in under 5 milliseconds</li>
              <li><code>ZREVRANK</code> executes fast single-item rank lookups across multiple leaderboards concurrently</li>
              <li>Historical point-in-time queries route to Cassandra snapshots generated by the hourly Spark batch process</li>
            </ul>
          </section>

          <section>
            <h3>Batch Pipeline (Spark): Reconciliation</h3>
            <p>An hourly batch reconciliation pipeline corrects any mathematical drift introduced by the approximate real-time stream processing layer.</p>
            <ul>
              <li>Hourly Spark batch jobs read raw, immutable event logs from Cassandra bucketed partitions in parallel (and alternatively from cloud object storage such as S3 in Parquet format), avoiding single monolithic partition scans</li>
              <li>The job computes exact rankings across all dimensions without probabilistic approximations</li>
              <li>It reconciles existing Redis sorted sets, correcting any Count-Min Sketch overcount drift</li>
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
              At ~1B events per day (~41.7M events per hour), composite partitioning by <code>(event_date, event_hour, bucket)</code> splits hourly events across 64 deterministic buckets derived via <code>abs(hash(event_id)) % 64</code>. This limits each partition to ~650K rows (~65 MB to 90 MB), maintaining partition sizes safely below Cassandra&apos;s 100 MB operational ceiling. Spark reconciliation reads these bucketed partitions concurrently in parallel rather than scanning an unmanageable monolithic hourly partition. Cloud object storage (such as S3 with Parquet formatting) also serves as an alternate or complementary immutable event store for long-term batch processing.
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
          <p>Multi-dimensional leaderboards, time-decay scoring, and fraud detection represent advanced system design evaluation topics.</p>
          <section>
            <h3>Lambda Architecture (Real-time and Batch)</h3>
            <CodeBlock language="yaml" code={lambdaArch} />
          </section>
          <section>
            <h3>Multi-Dimensional Rankings</h3>
            <p className="text-sm text-muted mb-2">
              Note on leaderboard scale scenarios: 1000 lists is the baseline capacity assumption used for initial sizing; 12K lists is a larger staff-level multi-dimensional scenario (1000 categories x 4 time periods x 3 metrics); and 20K lists represents an expanded deployment across all orthogonal dimensions (50 categories x 20 geographies x 5 periods x 4 metrics).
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
              for velocity scoring models. Probabilistic sketch structures and hash matrix foundations are detailed in{" "}
              <Link prefetch={false} href="/system-design/core-concepts/26-bloom-filter" className="content-internal-link">
                Bloom Filter
              </Link>.
            </p>
          </section>

          <section>
            <h3>Min-Heap Throughput Example at 60K Events/Sec</h3>
            <p>
              At an ingestion rate of 60K events per second with K = 100, each partition worker maintains a min-heap of size 100 over Count-Min Sketch frequency estimates across its assigned leaderboard dimension keys. In this illustrative configuration, 16 Flink subtasks consume the 64 Kafka partitions in parallel, averaging approximately 4 Kafka partitions per subtask. Kafka partition count and Flink operator parallelism are decoupled: Kafka partitions provide storage-level parallel ingress, while Flink task parallelism can scale independently based on compute load.
            </p>
            <p>
              For every incoming event, incrementing the sketch consumes approximately 200 nanoseconds, while comparing the resulting estimate against the corresponding leaderboard heap root requires roughly 50 nanoseconds. Across the 16 Flink subtasks, this represents approximately 750K operations per subtask each second, totalling around 12M operations per second across the cluster. A periodic full heap rebuild occurs every 10 seconds from a sketch snapshot to catch items that entered the top-K thresholds late in the window. Storing 100 entries at 64 bytes each requires only 6.4 KB of memory per leaderboard window per partition, which is negligible compared to retaining counters for all 5M items.
            </p>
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
              <li>Compare exact hash map aggregation against approximate counting, explaining that exact counts work for small catalog cardinalities whereas sketches scale seamlessly to billions of events.</li>
              <li>Discuss the end-to-end update flow, where events arrive via Kafka, stream processors increment sketch counters, and periodic flushes refresh the Redis leaderboard cache for API reads.</li>
              <li>Specify the mathematical error tolerance, emphasizing that Count-Min Sketch overcounts but never undercounts, which suits trending discovery leaderboards rather than billing systems.</li>
              <li>Clarify the dual-path accuracy model: real-time streaming rankings rely on approximate sketches for speed, whereas authoritative historical leaderboards are reconciled via exact batch jobs over partitioned event logs.</li>
              <li>Apply <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">Back-of-the-Envelope Estimation</Link> to show that 1M events per second with 8-byte counters across hash functions requires memory in megabytes rather than terabytes.</li>
              <li>Address the common pitfall of attempting periodic full batch sorts, noting that sorting billions of raw events cannot complete before subsequent streaming windows close.</li>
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
            <CodeBlock language="text" code={exactVsApprox} />
          </section>

          <section>
            <h3>Flink Tumbling vs Sliding vs Session Windows</h3>
            <CodeBlock language="text" code={windowTypes} />
          </section>

          <section>
            <h3>Reconciling Real-Time vs Batch Rankings</h3>
            <CodeBlock language="text" code={lambdaReconciliation} />
          </section>

          <section>
            <h3>The Count Inflation Problem in Ranking Systems</h3>
            <CodeBlock language="text" code={countInflation} />
          </section>
        </div>
      ),
    },
  ],
};
