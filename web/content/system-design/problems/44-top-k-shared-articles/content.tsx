import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Share events / day", calculation: "Given (assumption)", value: "1B" },
  { metric: "Share events / sec", calculation: "1B ÷ 86,400 = 11.6K average, then an assumed peak of about 8.6x", value: "~12K (peak 100K)" },
  { metric: "Unique articles shared / day", calculation: "Given (assumption)", value: "10M" },
  { metric: "Top-K returned", calculation: "K", value: "100 typically" },
  { metric: "Share event size", calculation: "Given logical wire-event planning assumption", value: "100 bytes" },
  { metric: "Kafka retention (7 days, RF=3)", calculation: "1B x 100 B = 100 GB per day, x 7 days x 3 replicas", value: "2.1 TB" },
  { metric: "Peak events per Kafka partition", calculation: "100K ÷ 64", value: "≈ 1,563 events/sec/partition" },
  { metric: "Time windows", calculation: "Given (assumption)", value: "1h, 24h, 7d, 30d" },
  { metric: "5 minute panes for 24h", calculation: "24 x 12", value: "288 panes" },
  { metric: "5 minute panes for 7d", calculation: "7 x 24 x 12", value: "2,016 panes" },
  { metric: "5 minute panes for 30d", calculation: "30 x 24 x 12", value: "8,640 panes" },
  { metric: "7d pane memory (5 minute panes)", calculation: "100K active article keys x 2,016 panes x 4 bytes", value: "≈ 806 MB before framework overhead" },
  { metric: "30d pane memory (5 minute panes)", calculation: "100K active article keys x 8,640 panes x 4 bytes", value: "≈ 3.46 GB before framework overhead" },
  { metric: "30d pane memory with hourly compaction", calculation: "100K active article keys x 720 hourly panes x 4 bytes (7d needs 168 panes and 67 MB)", value: "≈ 288 MB" },
  { metric: "Live 24h of 5 minute panes kept next to the hourly panes", calculation: "100K active article keys x 288 panes x 4 bytes (replaces the newest 24 hourly panes, so the 30d total is about 394 MB)", value: "≈ 115 MB" },
  { metric: "Leaderboard contexts", calculation: "4 windows x 21 regions (20 plus global) x 51 categories (50 plus all)", value: "4,284 boards" },
  { metric: "Redis leaderboard memory", calculation: "4,284 boards x 100 entries x about 100 B per ZSET entry", value: "≈ 43 MB" },
];

const apiSignatures = `// Core domain contracts for article sharing and top-K leaderboard queries

export type ArticleId = string;
export type ShareEventId = string;
export type UserId = string;
export type CanonicalUrlHash = string;
export type RegionCode = string;
export type Category = string;
export type UnixMs = number;
export type TimeWindow = "1h" | "24h" | "7d" | "30d";
export type SharePlatform = "web" | "ios" | "android";

export interface ShareEventPayload {
  eventId: ShareEventId;
  articleId: ArticleId;
  canonicalUrl: string;
  canonicalUrlHash: CanonicalUrlHash;
  userId: UserId;
  platform: SharePlatform;
  region: RegionCode;
  category: Category;
  sharedAt: UnixMs; // Server-assigned event timestamp in Unix epoch milliseconds
}

export interface IngestShareRequest {
  url: string;
  platform: SharePlatform;
  region: RegionCode;
  category: Category;
  idempotencyKey: string; // Derived from the Idempotency-Key request header
  // userId is derived from the authenticated identity, not accepted from the client.
  // region and category are validated against server-managed allowlists or taxonomy.
}

export interface IngestShareResponse {
  eventId: ShareEventId;
  articleId: ArticleId;
  status: "queued" | "processed";
}

export interface TopArticlesQuery {
  window: TimeWindow;
  region?: RegionCode;
  category?: Category;
  limit?: number; // Default 50, maximum 100
}

export interface RankedArticleEntry {
  articleId: ArticleId;
  url: string;
  title: string;
  shareCount: number;
  rank: number;
}

export interface TopArticlesResponse {
  articles: RankedArticleEntry[];
  window: TimeWindow;
  region?: RegionCode;
  category?: Category;
  approximate: boolean; // True when the published ranking uses a bounded streaming sketch
  computedAt: string; // ISO 8601 timestamp
}`;

const topKApi = `GET /api/v1/top-articles?window=24h&region=US&category=tech&limit=50 HTTP/1.1
Host: api.example.com
Authorization: Bearer <access-token>
Accept: application/json

HTTP/1.1 200 OK
Content-Type: application/json

{
  "articles": [
    {
      "article_id": "art-123",
      "url": "https://example.com/news/tech-breakthrough",
      "title": "Major Tech Breakthrough Announced",
      "share_count": 152340,
      "rank": 1
    }
  ],
  "window": "24h",
  "region": "US",
  "category": "tech",
  "approximate": true,
  "computed_at": "2026-03-14T10:05:00Z"
}`;

const submitShareApi = `POST /api/v1/shares HTTP/1.1
Host: api.example.com
Authorization: Bearer <access-token>
Content-Type: application/json
Idempotency-Key: 01HR8Q7M9V4Y6D2P8K3N5T7W9X

{
  "url": "https://example.com/news/tech-breakthrough?utm_source=twitter",
  "platform": "web",
  "region": "US",
  "category": "tech"
}

HTTP/1.1 202 Accepted
Content-Type: application/json

{
  "event_id": "evt-98213",
  "article_id": "art-123",
  "status": "queued"
}`;

const clickhouseSchema = `CREATE TABLE share_events (
    event_id         String,
    article_id       String,
    canonical_url    String,
    user_id          String,
    platform         LowCardinality(String),
    region           LowCardinality(String),
    category         LowCardinality(String),
    shared_at        DateTime64(3)
) ENGINE = MergeTree()
PARTITION BY toYYYYMMDD(shared_at)
ORDER BY (article_id, region, category, shared_at);

-- The ClickHouse ingest worker deduplicates by stable event_id before insert.
-- Retries of the same client idempotent request or Kafka delivery therefore do not inflate historical counts.
-- ClickHouse is not relying on a uniqueness constraint, because idempotency is enforced in the ingest path.

CREATE MATERIALIZED VIEW share_counts_hourly
ENGINE = SummingMergeTree()
ORDER BY (article_id, region, category, hour)
AS SELECT
    article_id, region, category,
    toStartOfHour(shared_at) AS hour,
    count() AS share_count
FROM share_events
GROUP BY article_id, region, category, hour;`;

const kafkaEventDesign = `topic_configuration:
  name: "share-events"
  partitions: 64
  partition_key: "article_id"
  ordering: "Preserves per-article order in the baseline unsalted path"
  hot_key_mode: "For sharded viral articles, use article_id + shard_id and rely on commutative counting rather than global ordering"
  retention_days: 7
  replication_factor: 3
  min_insync_replicas: 2

producer:
  source: "Share API after deterministic URL normalization, where unresolved shorteners may use a provisional article_id"
  idempotency: "Derive one event_id per authenticated user plus idempotency key, so retries return the same event_id within the retention window"
  idempotency_retention: "Keep the request idempotency record for at least the maximum expected client retry window"
  acks: "all"
  enable_idempotence: true
  event_schema:
    event_id: "string"
    article_id: "string"
    canonical_url: "string"
    user_id: "string"
    platform: "string"
    region: "string"
    category: "string"
    timestamp: "int64"

consumer_groups:
  window_counter:
    engine: "Apache Flink"
    responsibility: "Maintains 5 minute pane counts supporting 1h, 24h, 7d, and 30d windows per article, region, and category"
  topk_aggregator:
    engine: "Apache Flink"
    responsibility: "Maintains bounded candidate summaries for active 5 minute panes, merges candidates from the relevant panes for each leaderboard context, and flushes ranked results to Redis every 60 seconds"
  persistence_writer:
    engine: "ClickHouse Ingest Worker"
    responsibility: "Uses durable idempotency state keyed by event_id, retries safely, and executes micro-batch INSERT every 10 seconds into ClickHouse for exact historical reconciliation and auditing"

operational_paths:
  read_path: "GET /api/v1/top-articles reads Redis with ZREVRANGE topk:24h:US:tech 0 99 WITHSCORES"
  dead_letter_queue:
    topic: "share-events-dlq"
    reasons: "Poison events after bounded retries, schema failures, or unrecoverable processing errors"
  consumer_lag_alert:
    threshold: "60 seconds"`;

const paneCountingCode = `pane_based_counting:
  time_slice_unit: "5 minute discrete panes"
  pane_storage: "Aggregated count of shares per article, region, and category within each 5 minute slice"
  window_aggregations:
    one_hour: "Sum of the most recent 12 panes"
    twenty_four_hours: "Sum of the most recent 288 panes"
    seven_days: "Sum of the most recent 2,016 panes, or 168 hourly panes after compaction"
    thirty_days: "Sum of the most recent 8,640 panes, or 720 hourly panes after compaction"
  hourly_compaction:
    rule: "When a 5 minute pane is older than 24 hours, add its 12 panes into one hourly pane and drop them"
    effect: "The 7d and 30d boards move on hourly boundaries, which is fine because they change slowly"
    memory: "100K active article keys * 720 panes * 4 bytes = 288 MB for 30d, and 67 MB for 7d. The newest 24 hours stay as 288 five minute panes (115 MB) for the 1h and 24h boards, so the 30d total is about 394 MB"
  memory_optimization:
    threshold_filter: "Heuristic: only articles with at least 10 shares in a pane enter candidate state. An article just under the threshold contributes at most 9 shares per pane, or 77,760 over 8,640 panes, so it cannot reach a top-100 boundary that sits in the hundreds of thousands. Lower the threshold for sparse region and category contexts"
    memory_calculation: "100K active article keys * 2,016 panes * 4 bytes ≈ 806 MB before framework overhead"
    thirty_day_memory_calculation: "100K active article keys * 8,640 panes * 4 bytes ≈ 3.46 GB before framework overhead"
    counter_width_note: "The 4 byte calculation is an illustrative lower-bound estimate, so use a wider counter type when counts can exceed 2^32"
    working_set_note: "100K active keys is an assumption to measure. If all 1,071 region and category contexts filled their 1,000 candidates, the working set would be 1.07M keys and the uncompacted 30d figure would be 37 GB"`;

const spaceSavingCode = `// Illustrative fixed-capacity Space-Saving tracker for one leaderboard context.
// Production Flink state should store the sketch in managed state so checkpoints can recover it.
class SpaceSavingTopK {
  private readonly capacity = 1000;
  private entries: Map<string, number> = new Map();

  onShareEvent(articleId: string): void {
    if (this.entries.has(articleId)) {
      // Case 1: Candidate already tracked, increment counter
      this.entries.set(articleId, (this.entries.get(articleId) ?? 0) + 1);
    } else if (this.entries.size < this.capacity) {
      // Case 2: Available capacity, insert candidate with initial count of 1
      this.entries.set(articleId, 1);
    } else {
      // Case 3: Saturated capacity, evict minimum entry and increment its score
      const [minArticleId, minCount] = this.findMinimumEntry();
      this.entries.delete(minArticleId);
      this.entries.set(articleId, minCount + 1);
    }
  }

  // The sketch bounds frequency overestimation, but boundary top-K membership is approximate.
  // This reference implementation scans K entries, so each update is O(K).
  // A production min-heap can reduce minimum lookup/update work to O(log K).
  // Reset the sketch when the 5 minute pane closes, as window state is built from recent pane summaries.
  private findMinimumEntry(): [string, number] {
    let minKey = "";
    let minVal = Number.POSITIVE_INFINITY;
    for (const [key, val] of this.entries.entries()) {
      if (val < minVal) {
        minVal = val;
        minKey = key;
      }
    }
    return [minKey, minVal];
  }
}`;

const hotKeyMitigationCode = `hotspot_scenario:
  trigger: "Breaking news event generates 1M shares in 10 minutes, about 1.7K shares per second for one article"
  failure_mode: "All increments for the article land on one Flink keyed task and on its live share counter key in Redis. One task absorbs a few thousand updates per second, so the real risk is a rate near 20K per second (a fifth of the 100K peak), which would saturate it and cause backpressure"

live_counter:
  key: "article_shares:{article_id}"
  purpose: "The live share count shown on the article card, separate from the leaderboard ZSETs that Flink publishes every 60 seconds"

remediation_strategies:
  gateway_microbatch:
    description: "API servers coalesce live-counter updates in local memory for 1 second"
    batch_flush:
      article_id: "art-123"
      count: 342
    durability_note: "Raw share events continue to Kafka, ensuring gateway memory batching is never the only durable copy"
    result: "Collapses about 1.7K updates per second for one article into one INCRBY per gateway per second"

  sub_key_sharding:
    description: "Triggered when one article exceeds 5K events per second for 30 seconds. Partition updates using hash(event_id) % 8 across 8 deterministic sub-keys"
    stage_two_merge: "Downstream Flink aggregation sums partial counts across all 8 sub-keys"
    ordering_note: "Global per-article order is relaxed in sharded mode because share counting is commutative, while identical event retries stay on the same shard"
    result: "Spreads one viral article across 8 tasks, so a 20K per second article becomes about 2.5K per second per task"`;

const redisDataModel = `# Active Leaderboard Sorted Set
leaderboard_sorted_set:
  key_pattern: "topk:{window}:{region}:{category}"
  data_type: "Sorted Set (ZSET)"
  score: "share_count plus fractional tie-breaker less than 1"
  member: "article_id"
  refresh: "Rebuild or trim the published member set every 60 seconds so expired window members are removed"
  ttl: "2x the window duration as fallback key cleanup, because TTL alone does not expire individual ZSET members"
  query_command: "ZREVRANGE topk:24h:US:tech 0 99 WITHSCORES"
  update_command: "ZADD topk:24h:US:tech 152340.000321 art-123"
  read_note: "The integer share count is recovered from the score's integer portion, while the fractional portion is reserved for tie-breaking and remains below 1"

# Article Metadata Cache
metadata_hash:
  key_pattern: "article_meta:{article_id}"
  data_type: "Hash"
  fields:
    url: "https://example.com/news/tech-breakthrough"
    title: "Major Tech Breakthrough Announced"
    image_url: "https://cdn.example.com/images/thumb-123.jpg"
    publisher: "Tech Wire"
    category: "tech"
  ttl: "7 days sliding expiration, refreshed explicitly on successful read or write"

# Live share counter shown on the article card (not used for ranking)
live_counter:
  key_pattern: "article_shares:{article_id}"
  data_type: "String counter"
  update: "INCRBY from gateway micro-batches"`;

const urlDeduplicationDesign = `canonical_url_normalization_pipeline:
  step_1_deterministic_normalization: "Normalize scheme and host casing, strip default ports, normalize safe path encoding, and remove only configured tracking parameters such as utm_* and fbclid. Do not assume http and https are equivalent without policy, and do not strip arbitrary query parameters because they may be part of content identity"
  step_2_www_policy: "Do not remove 'www.' globally, treating host aliases as equivalent only when an explicit publisher or domain policy confirms equivalence"
  step_3_hash_generation: "Compute canonical_url_hash = SHA256(deterministically_normalized_url)"
  step_4_identifier_assignment: "Use canonical_url_hash as the initial article_id for stream aggregation and caching keys, preferring a publisher supplied stable article ID when one exists"
  step_5_shortener_resolution: "Resolve HTTP 301, 302, 307, and 308 shorteners asynchronously through an isolated fetcher with timeouts, hop limits, response-size limits, protocol allowlists, and private-network SSRF protections"
  step_6_alias_reconciliation: "When async resolution proves that multiple provisional IDs map to the same destination, merge counts through an alias table and ClickHouse reconciliation job"`;

const spamFilteringDesign = `spam_detection_rules:
  account_diversity_anomaly:
    condition: "More than 80% of shares originate from fewer than 50 unique user accounts"
    classification: "Potential coordinated bot ring manipulation"
    action: "Suppress the article from the serving leaderboard while retaining raw share events for audit"

  domain_reputation_penalty:
    condition: "Article URL matches known content farm or low-reputation domain catalog"
    action: "Apply 0.1x ranking score multiplier and do not alter the raw historical share count"

  velocity_step_function:
    condition: "Share velocity spikes instantly from 0 to 100K shares within minutes without organic acceleration"
    action: "Quarantine ranking contribution for asynchronous anomaly verification"

  account_age_heuristic:
    condition: "More than 50% of sharing users registered their accounts within the past 7 days"
    action: "Down-rank or quarantine unverified shares as a ranking heuristic and retain raw events for reconciliation"

  policy_note:
    meaning: "These rules are ranking heuristics rather than proof of abuse, so keep raw events for later audit and reprocessing"`;

const viralityDetectionDesign = `virality_sliding_windows:
  metric: "Shares per minute evaluated continuously over a 5 minute sliding window"
  classification_stages:
    stage_1_emerging:
      threshold: "velocity > 50 shares/min"
      action: "Flag article in internal editorial dashboard"
    stage_2_viral:
      threshold: "velocity > 500 shares/min"
      action: "Publish Kafka event to initiate CDN edge cache pre-warming"
    stage_3_mega_viral:
      threshold: "velocity > 5000 shares/min"
      action: "Dispatch push notifications and surface on home feed carousel"`;

const mapReduceVsStream = `batch_processing_spark:
  latency: "Hours"
  accuracy: "Exact historical counts after event deduplication"
  architecture: "Full table scans across raw share events with multi-stage aggregation"

stream_processing_flink:
  latency: "Seconds (sub-minute leaderboard freshness)"
  accuracy: "Bounded approximate top-K with exact historical reconciliation"
  architecture: "Continuous stateful stream processing over partitioned Kafka topics"

recommended_hybrid:
  real_time: "Flink computes streaming top-K from pane state every 60 seconds to update Redis leaderboards"
  reconciliation: "Hourly Spark or ClickHouse batch jobs audit exact counts. Large measured drift can trigger an earlier corrective refresh"`;

const tumblingVsDecay = `fixed_tumbling_window:
  cliff_effect: "Articles drop off abruptly at window boundary (such as T + 1h), causing sudden ranking drops"
  complexity: "Low computational overhead"

exponential_decay:
  formula: "score = shares * exp(-lambda * age), with lambda = ln(2) / half_life"
  behavior: "Smooth ranking decay over time without abrupt cliff boundaries. A 6 hour half-life means lambda = 0.1155 per hour"
  complexity: "Requires periodic floating-point score recomputations"

recommended_hybrid:
  counting_tier: "Reuse the same 5 minute panes, so there is no second counter and no Redis INCR bucket stream"
  scoring_worker: "Flink recomputes decay-weighted scores for the pane candidates every 60 seconds as the sum over the last 288 panes of pane_count * exp(-lambda * pane_age)"
  serving_tier: "A separate trending ZSET per context is served via ZREVRANGE for sub-50ms reads"`;

const commonApiErrors = buildApiErrors(["search"], []);
export const content: ProblemContent = {
  slug: "44-top-k-shared-articles",
  variantOf: { slug: "14-top-k-rankings", baseTitle: "Design Top K Rankings System (App Store / Amazon Bestsellers)", relation: "variant", same: "Both fold a high-volume event stream through Kafka and Flink into precomputed Redis sorted sets, so top-K reads never sort at query time.", changes: ["Per pane Space-Saving summaries of 1,000 candidates are the main counter, where the base pairs a Count-Min Sketch with a size-K heap.", "Fixed 5 minute panes are summed into 1h, 24h, 7d and 30d windows, which avoids the cliff effect of tumbling windows.", "Share URLs are canonicalized by dropping utm_* and fbclid then hashing, so one article is not split across counter keys.", "A viral article hammers one key, so updates coalesce for 1 second and sustained hot spots shard the counter across 8 sub-keys."] },
  quickCard: {
    kind: "hld",
    archetype: "A write-heavy share stream turned into precomputed leaderboards, where bounded sketches over 5 minute panes keep memory small and reads trivial.",
    decisions: [
      { choice: "5 minute panes summed per window", why: "The 1h, 24h, 7d and 30d boards reuse the same panes, which avoids the cliff effect of fixed tumbling windows." },
      { choice: "Space-Saving sketch with 1,000 candidates", why: "Bounded memory per leaderboard context replaces exact counters for 10M articles, within a 5% error target." },
      { choice: "Flink publishes Redis ZSETs every 60 seconds", why: "Reads become a precomputed `ZREVRANGE`, so no sort runs on the query path." },
      { choice: "Kafka keyed by article_id with 64 partitions", why: "Per-article order holds in the baseline path, and Flink and ClickHouse writers consume independently." },
      { choice: "Hourly ClickHouse reconciliation", why: "Exact counts from deduplicated raw events audit the approximate ranking and can trigger a corrective refresh." },
      { choice: "Canonicalize URLs before counting", why: "Dropping `utm_*` and `fbclid` then hashing with SHA256 stops one article splitting across counter keys." },
    ],
    numbers: [
      { label: "share events per day", value: "1B" },
      { label: "peak share events per second", value: "100K" },
      { label: "top-K read p99 latency", value: "< 50ms" },
      { label: "published count error target", value: "within 5%" },
    ],
    failures: [
      { what: "A viral article hammers one Redis key and one Flink task", fix: "Coalesce updates for 1 second, then shard the counter across 8 sub-keys above 5K events per second." },
      { what: "Flink lag leaves the leaderboard stale", fix: "Scale the Flink task workers and serve the cached ranking with an `X-Stale-Ranking` header until lag clears." },
      { what: "A canonicalization bug splits one article across IDs", fix: "Patch the normalizer, merge duplicate counts through a ClickHouse batch job, and redeploy the canonicalization service." },
    ],
    followUps: [
      "How would you add exponential decay so old viral stories fade smoothly instead of dropping at the window edge?",
      "How do you keep a bot ring from pushing an article into the top 100?",
      "A low-velocity article grows across many panes. How do you stop the candidate cutoff from missing it?",
    ],
  },
  category: "data-analytics",
  difficulty: "medium",
  companies: ["Twitter", "Meta", "LinkedIn", "Reddit"],
  apiErrorDomains: ["search"],
  relatedConcepts: [
    "13-redis-patterns-for-interview-systems",
    "20-stream-processing-basics",
    "26-bloom-filter",
    "12-caching-patterns-and-invalidation",
  ],
  seniorDepth: {
    slug: "44-top-k-shared-articles",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Ingest shares through an idempotent API into Kafka, normalize the URL before counting, and count in 5 minute panes that Flink sums into the 1h and 24h boards. Publish a precomputed Redis sorted set per context.",
      arch50: "Add the Space-Saving candidate summaries (1,000 per pane and context), the pane memory math (288, 2,016 and 8,640 panes), hourly compaction for 7d and 30d, and ClickHouse reconciliation.",
      arch75: "Staff: hot article handling above 5K events per second, the candidate threshold failure mode, late events and corrective refreshes, spam heuristics that keep raw events, and what breaks at 10x."
    },
    preamble: {
      prompt:
        "Design a system that tracks article shares and returns the top-K most shared articles per time window (1h, 24h, 7d, 30d), category, and region. Handle 1B share events per day, with rankings updating within 1 to 5 minutes.",
      clarifyingQuestions: [
        {
          question: "Is an exact share count required, or is an estimate within 5% acceptable?",
          why: "A 5% target allows bounded Space-Saving summaries instead of an exact counter for each of 10M daily articles in every region and category. Exact counts are still kept in ClickHouse for audit and corrective refreshes.",
        },
        {
          question: "How do we decide that two URLs are the same article?",
          why: "Without normalization, shares of one viral article split across utm_* variants, shorteners and host aliases, and the true leader never reaches the top. The rules decide how many article_id values one story gets and how counts are merged later.",
        },
        {
          question: "Do we rank by cumulative shares or by velocity, and what is the longest window?",
          why: "Cumulative counts favor old evergreen stories and need pane sums, velocity needs sliding windows and decay. A 30 day window needs 8,640 five minute panes, which is 3.46 GB at 100K active keys, so the longest window drives state size.",
        },
        {
          question: "What is the read rate on the top-K endpoint compared with the 100K per second peak of shares?",
          why: "Shares are the write-heavy side at 1B per day. Reads hit 4,284 precomputed boards of about 43 MB in total, so reads are cheap and the design effort goes into the write path.",
        },
      ],
      inScope: [
        "Pane based windows for 1h, 24h, 7d and 30d with hourly compaction of old panes",
        "Space-Saving candidate summaries and the threshold heuristic",
        "URL canonicalization and asynchronous shortener resolution",
        "Hot article handling with gateway coalescing and 8 sub-keys",
        "ClickHouse reconciliation and corrective Redis refreshes",
        "Spam heuristics that keep raw events",
      ],
      outOfScope: [
        "Personalized feeds and recommendation ranking",
        "Fetching and rendering article content",
        "Detailed frontend implementation",
        "Social graph and share targeting",
      ],
      assumptions: [
        "1B share events per day (about 12K average and 100K peak, roughly 8.6x), 10M unique articles shared per day, 100 bytes per event",
        "Top 100 per window, region and category with published counts within 5% and boundary ranks that may still swap",
        "21 regions (20 plus global) and 51 categories (50 plus all) give 4,284 boards over 4 windows",
        "Rankings update within 1 to 5 minutes, top-K reads stay under 50 ms at p99 and Redis lookups under 5 ms",
      ],
    },
    probes: [
      {
        question: "Why count in 5 minute panes instead of keeping one counter per window?",
        answer:
          "One pane count serves every window, so an event is counted once instead of four times. The 1h board sums 12 panes, 24h sums 288, 7d sums 2,016 and 30d sums 8,640. A window that slides one pane at a time also removes the cliff of a tumbling window, where an article vanishes at the boundary. The cost is memory: 100K active keys at 4 bytes per counter is about 806 MB for 7d and 3.46 GB for 30d. After 24 hours, 12 panes are added into one hourly pane, which leaves 168 and 720 hourly panes and cuts 30d to 288 MB, or about 394 MB once the newest 24 hours stay as 5 minute panes. The trade-off is that the 7d and 30d boards then move on hourly boundaries, which is fine because they change slowly.",
        level: "senior",
      },
      {
        question: "How does Space-Saving pick candidates, and how wrong can it be?",
        answer:
          "Each pane and context keeps 1,000 counters. A tracked article is incremented, a new article takes a free slot, and when the set is full the smallest entry is evicted and the newcomer inherits its count plus one. An estimate can only be too high, by at most the pane's event count divided by the capacity. For the global context an average pane holds 3.5M events, so the bound is about 3.5K, and a 100K per second peak pane holds 30M events for a bound of 30K. The reference code scans 1,000 entries per eviction, which is O(K), and a heap makes it O(log K). Summaries only nominate candidates. Their scores are recomputed from the pane counters, so the summary error does not leak into the published count. At 100 bytes per entry one summary is 100 KB.",
        level: "senior",
      },
      {
        question: "How do you make sure shares of one article are not split across keys?",
        answer:
          "Normalize before counting. Lowercase scheme and host, strip default ports, normalize path encoding and remove only configured tracking parameters such as utm_* and fbclid. Do not drop arbitrary query parameters, because some sites identify the article there, and do not treat www and non-www as equal without a publisher rule. The article_id is SHA256 of the normalized URL, or the publisher's stable ID when one exists. Shorteners resolve asynchronously in an isolated fetcher with timeouts, hop limits and SSRF protection, so the share is counted under a provisional ID and an alias table plus a ClickHouse job merge the counts later. The failure mode is a split, which shows up as the same canonical URL under two IDs in the top 100.",
        level: "senior",
      },
      {
        question: "A client retries a share request after a timeout. How do you avoid double counting?",
        answer:
          "The API derives one event_id from the authenticated user and the Idempotency-Key, and keeps the key record for at least the longest client retry window, so a retry returns the same event_id. Kafka idempotence only prevents duplicates from producer retries and cannot see a client retry, so the ClickHouse ingest worker also deduplicates on event_id in durable state before each 10 second micro-batch. Flink pane counts are protected by checkpointed state, and a replay after a restart reuses the same event_ids. The residual risk is a retry that arrives after the dedupe record expired, which is why the retention is sized to the client retry policy.",
        level: "senior",
      },
      {
        question: "One article gets 1M shares in 10 minutes. What do you do about the hot key?",
        answer:
          "That is about 1.7K shares per second, which one Flink keyed task and one Redis key can absorb, so the first fix is cheap. Gateways coalesce live-counter updates for 1 second, which turns 1.7K updates per second into one INCRBY per gateway per second, and raw events still go to Kafka so the buffer is never the only copy. Sharding is for the real danger, a single article above 5K events per second for 30 seconds, headed toward 20K per second. It splits into 8 sub-keys by hash(event_id) modulo 8 and a second stage sums them. Counting is commutative, so losing per-article order is harmless, and a retried event stays on the same shard because the hash uses event_id.",
        level: "senior",
      },
      {
        question: "The 10 shares per pane threshold keeps memory small. When does it hide a real top-100 article?",
        answer:
          "An article just under the threshold adds at most 9 shares per pane, so over 8,640 panes it totals at most 77,760 shares. A global top-100 boundary is in the hundreds of thousands, so a global board is safe. A sparse context such as one region and one niche category can have a boundary of only a few hundred shares, and there a slow steady article can sit below 10 in every pane and still rank. The fix is to scale the threshold to the context's volume, and to let hourly ClickHouse totals nominate candidates the panes missed, because exact reconciliation is the source of truth. The 5% target must be measured per context, not assumed.",
        level: "staff",
      },
      {
        question: "Events arrive late or out of order. How do you keep the leaderboards right?",
        answer:
          "Flink uses event-time watermarks with a 5 minute out-of-orderness bound, so a pane waits for stragglers before it closes. Events after the watermark go to a side output instead of being dropped, and they are written to ClickHouse like every other share. The hourly ClickHouse comparison finds the difference between exact and published counts and triggers a corrective refresh of the affected Redis boards when the error exceeds the 5% target. A late share therefore changes the board at the next refresh and never silently. The cost is that boards can lag by up to the watermark delay plus the 60 second publishing interval, which fits the 1 to 5 minute freshness target.",
        level: "staff",
      },
      {
        question: "How do you publish a board so readers never see a half-built one, and recover when Redis is lost?",
        answer:
          "Every 60 seconds Flink builds each context's top 100 under a temporary key and swaps it in with RENAME, so a reader sees either the old list or the new one and members that fell out of the window disappear with the swap. A key TTL of 2 times the window is only cleanup, because a TTL expires whole keys and not individual members. If Redis is lost, Flink restores its checkpointed pane state, which is saved every 60 seconds, and republishes all 4,284 boards, which is about 430K members and takes seconds to write. The 60 second rebuild is a target that excludes checkpoint restore time. In the meantime the API serves a stale response marked with an X-Stale-Ranking header.",
        level: "staff",
      },
      {
        question: "How do you keep a bot ring from pushing an article into the top 100?",
        answer:
          "Treat the checks as ranking heuristics, not proof, and never edit the raw log. Suppress an article when more than 80% of its shares come from fewer than 50 accounts, apply a 0.1x multiplier to known low-reputation domains, quarantine a jump from 0 to 100K shares in minutes until an async check clears it, and down-rank articles where over half the sharers registered in the last 7 days. A per-user cap of 100 shares per hour limits any single account. Because raw events stay in Kafka and ClickHouse, a wrong rule can be fixed and the boards recomputed. The trade-off is false positives on organic spikes, which is why quarantine is reviewed rather than permanent.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: MVP with Redis Counters and Scheduled Cron",
        description:
          "The Share API issues Redis INCR commands per article while a scheduled cron job sorts the top 100 entries every 5 minutes, which works while each context has few articles.",
        components: [
          "Share API",
          "Redis per-article counters",
          "Cron top-K sort job",
        ],
        trigger: "Sorting counters for 10M articles across 1,071 region and category contexts and 4 windows cannot finish inside the 5 minute interval, and counters cannot drop old shares from a 1h or 24h window",
      },
      {
        phase: "Phase 2: Stream Pipeline with Kafka and Flink",
        description:
          "The platform introduces asynchronous share ingestion through Kafka, 5 minute pane aggregation in Flink with bounded candidate summaries, Redis sorted sets published every 60 seconds, and ClickHouse for historical audit.",
        components: [
          "Kafka (share-events)",
          "Flink (windowed aggregation)",
          "Redis ZSET leaderboards",
          "ClickHouse (share_events + MV)",
        ],
        trigger: "Rankings require 1 to 5 minute freshness across all region, category, and window permutations",
      },
      {
        phase: "Phase 3: Global Scale at 100K Shares per Second",
        description:
          "The system adds hourly compaction of old panes, hot key sharding for viral articles, Count-Min Sketch estimation with heap refinement for very high cardinality contexts, real-time velocity detection, and regional read replicas for global leaderboard queries.",
        components: [
          "Hourly pane compaction",
          "Sharded hot-article counters",
          "Count-Min Sketch + heap",
          "Regional leaderboard replicas",
        ],
        trigger: "Pane state for 7d and 30d windows grows toward gigabytes, or a single article exceeds 5K shares per second while the approximate leaderboard still satisfies the product",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Share ingest ACK p99",
          target: "< 100ms",
          rationale: "Validates input, publishes the share event to Kafka, and returns HTTP 202 without waiting for synchronous aggregation",
        },
        {
          metric: "Top-K query p99 latency",
          target: "< 50ms",
          rationale: "Serves responses directly from precomputed Redis ZREVRANGE sorted sets, which return in under 5 ms",
        },
        {
          metric: "Ranking freshness",
          target: "1 to 5 minutes under normal event-time lag",
          rationale: "Bounded by the 60 second publishing interval plus observed event-time and watermark delay. Late corrections can arrive later through the reconciliation path.",
        },
        {
          metric: "Share ingest throughput",
          target: "100K events/sec peak",
          rationale: "Engineered for 1B shares per day with a peak of about 8.6x the 11.6K average. Kafka partition count is treated as a capacity assumption and must be validated against partition throughput and hotspot distribution.",
        },
        {
          metric: "Published count error",
          target: "within 5% on the top 100",
          rationale: "Measured hourly against exact ClickHouse totals, and a breach triggers a corrective refresh of the affected boards",
        },
      ],
      incidents: [
        {
          scenario: "Viral article hot key on the live counter or a Flink task",
          detection: "Per-article update rate exceeds 5K per second for 30 seconds, or a Redis node shows a CPU spike",
          mitigation: "Activate in-process 1-second batch buffering and shard the counter across 8 sub-keys",
        },
        {
          scenario: "Flink lag causes stale leaderboard",
          detection: "Leaderboard last_updated timestamp exceeds 5 minutes or consumer lag alerts trigger",
          mitigation: "Scale Flink task workers and serve the cached leaderboard with an X-Stale-Ranking header",
        },
        {
          scenario: "URL canonicalization bug splits counts",
          detection: "The same canonical URL or publisher article identifier appears under multiple article_id values in the top-100 leaderboard",
          mitigation: "Patch URL normalizer rules, merge duplicate counts through a ClickHouse batch job, and redeploy the canonicalization service",
        },
        {
          scenario: "Redis leaderboard loss",
          detection: "Redis health checks fail or top-K reads return empty sorted sets",
          mitigation: "Restore Flink pane state from the latest checkpoint, republish all 4,284 boards, and serve stale cached responses meanwhile",
        },
      ],
      costDrivers: [
        "Kafka storage for 1B events per day at 100 bytes per event, which is 100 GB logical per day and 2.1 TB for a 7 day window with 3 replicas",
        "ClickHouse columnar storage for exact share event history and SummingMergeTree materialized views",
        "Flink pane state, about 3.46 GB for 30d at 5 minute granularity or about 394 MB after hourly compaction (288 MB hourly plus the live 24 hours), plus checkpoints",
        "Redis memory of about 43 MB for 4,284 boards, so the leaderboard tier is cheap and the write path is the cost",
      ],
      multiRegion:
        "Ingest share events in regional Kafka clusters and merge the global leaderboard in the primary region every 60 seconds. Serve regional top-K queries from local Redis leaderboard copies. The regional views can be slightly fresher than the merged global view, which intentionally uses eventual consistency across regions.",
    },
  },
  title: "Design Top K Most Shared Articles",
  order: 44,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            This design shares core streaming aggregation patterns with{" "}
            <Link prefetch={false} href="/system-design/problems/14-top-k-rankings" className="content-internal-link">
              Top K Rankings System
            </Link>
            , adapted specifically for tracking article shares across pane based windows and configurable leaderboard contexts. During requirements gathering, clarify the time windows, filtering dimensions by category and region, and whether share-count estimates within a 5% target are acceptable.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              In an interview, cross-reference the{" "}
              <Link prefetch={false} href="/system-design/problems/14-top-k-rankings" className="content-internal-link">
                Top K Rankings System
              </Link>{" "}
              problem because both fold an event stream through Kafka and Flink into precomputed Redis sorted sets. This one counts in fixed panes and nominates candidates with Space-Saving, where the base problem uses a Count-Min Sketch with a min-heap.
            </p>
          </div>
          <ul>
            <li><strong>Track shares</strong>: Record each article share event with URL, user, timestamp, category, and regional metadata.</li>
            <li><strong>Top-K ranking</strong>: Return the K most shared articles across configured time windows including 1h, 24h, 7d, and 30d.</li>
            <li><strong>Near real-time freshness</strong>: Update leaderboard rankings within 1 to 5 minutes of new share events.</li>
            <li><strong>Category filtering</strong>: Query top-K rankings partitioned by vertical categories such as technology, sports, or politics.</li>
            <li><strong>Regional filtering</strong>: Query top-K rankings partitioned by geographic country or region.</li>
            <li><strong>Trending detection</strong>: Identify and flag emerging articles exhibiting rapid spikes in share velocity.</li>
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
          <p>
            The system must support sub-50ms read latency on precomputed leaderboard views while maintaining ranking freshness within minutes. Because write heavy share workloads peak at scale, ingest processing relies on stream-based aggregation.
          </p>
          <ul>
            <li><strong>High Throughput</strong>: Sustain the 100K share events per second peak design target, with headroom validated through load testing.</li>
            <li><strong>Low Latency</strong>: Serve top-K read queries in under 50 milliseconds at p99.</li>
            <li><strong>Accuracy SLA</strong>: Share-count estimates within a 5% target are acceptable, which enables bounded memory streaming sketches.</li>
            <li><strong>Scalability</strong>: Support 1B share events per day across tens of millions of distinct articles.</li>
            <li><strong>High Availability</strong>: Target 99.99% uptime for both share ingestion and leaderboard retrieval paths.</li>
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
            Share events per day and the volume of independent leaderboard views drive Flink partitioning and Redis memory sizing. At billions of shares, exact counters for every active article create large O(N) state, which makes it essential to justify bounded approximation algorithms like Space-Saving or Count-Min Sketch early in the conversation. The table sizes pane state first and then shows hourly compaction, which turns the 3.46 GB for 30 days into 288 MB of hourly panes, or about 394 MB with the newest 24 hours kept as 5 minute panes.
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
          <p>
            The ingestion architecture records incoming share events, applies deterministic URL normalization, aggregates 5 minute pane counts per article, region, and category, and derives 1h, 24h, 7d, and 30d leaderboards through stream processing. Flink maintains bounded candidate summaries per 5 minute pane and leaderboard context, merges candidates from the relevant recent panes, and refreshes Redis every 60 seconds. Redis lookup targets are under 5 milliseconds, while the Top-K API targets under 50 milliseconds at p99. ClickHouse remains off the critical path and stores the durable event history used for exact reconciliation and ad hoc analytics after viral spikes, canonicalization changes, or approximation drift.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              In an interview, emphasize that deterministic URL normalization runs before stream aggregation, while shortener resolution can complete asynchronously and reconcile provisional article IDs so shares for the same article do not remain split across multiple keys.
            </p>
          </div>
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
          <section>
            <h3>Multi-Window Counting with Panes</h3>
            <p>
              Pane based counting turns the high volume share stream into fixed 5 minute summaries that can be reused across the 1 hour, 24 hour, 7 day, and 30 day leaderboard windows. Because 100K share events per second cannot trigger global sorts on demand, the platform maintains pane state and derives bounded candidate sets before publishing rankings to Redis.
            </p>
            <p>
              Fixed tumbling windows suffer from artificial cliff effects at window boundaries. In contrast, pane based counting divides time into discrete 5 minute buckets, enabling 1 hour, 24 hour, 7 day, and 30 day leaderboards to be computed as running sums of recent panes. To conserve memory, only articles that register meaningful velocity enter the active candidate set. The threshold is a heuristic. An article just under it adds at most 9 shares per pane, which stays far below a global top 100 boundary, but a sparse region and category context needs a lower threshold. Validate it against the 5% accuracy target. After 24 hours, panes are also added into hourly panes, so the 7d and 30d boards use 168 and 720 panes and move on hourly boundaries.
            </p>
            <CodeBlock language="yaml" code={paneCountingCode} />
          </section>
          <section>
            <h3>Approximate Top-K: Space-Saving Algorithm</h3>
            <p>
              Tracking exact per-article counters across 10M unique URLs per day creates O(N) state, and the memory multiplies across regions, categories, windows, and retention horizons. The Space-Saving algorithm addresses this by maintaining a fixed candidate set of 1,000 entries for each active 5 minute pane and leaderboard context while bounding frequency overestimation. The reference implementation scans 1,000 entries and therefore runs in O(K) per update. A production min-heap implementation can reduce update work to O(log K). When a pane closes, its bounded candidate summary feeds the window aggregator, which merges candidates from the recent panes for the 1h, 24h, 7d, and 30d views. We combine this approximation with hourly ClickHouse reconciliation for the published top-100 leaderboard. One summary of 1,000 entries at 100 bytes is 100 KB, and its overestimation is bounded by the pane's event count divided by 1,000, about 3.5K for an average global pane. The summary only nominates candidates, and their published scores are recomputed from exact pane counters. The 1,000 candidate capacity is an illustrative starting point. The 5% accuracy target is a product and measurement SLA, not a universal Space-Saving guarantee, so the pipeline must validate observed error against the target and increase candidate capacity or refine candidates when needed.
            </p>
            <CodeBlock language="typescript" code={spaceSavingCode} />
          </section>
          <section>
            <h3>Viral Article: Single Key Hot Spot</h3>
            <p>
              A viral article can become an early hotspot when 1M shares arrive within 10 minutes and concentrate counter updates on one Redis key and one Flink keyed task. That averages about 1.7K shares per second for one article, which a single Flink task and a single Redis key can absorb. The first fix is therefore cheap: gateways coalesce the live share counter updates for 1 second, which collapses them into one INCRBY per gateway per second, while raw share events remain durable in Kafka. The dangerous case is an article near 20K shares per second, a fifth of the 100K peak. Monitoring triggers sharding when one article stays above 5K events per second for 30 seconds. It then splits the counter across 8 deterministic sub-keys using hash(event_id) modulo 8 and sums the partial counts in a second aggregation stage. The 5K trigger is a tuning heuristic rather than a universal limit.
            </p>
            <CodeBlock language="yaml" code={hotKeyMitigationCode} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              The Kafka event bus decouples asynchronous ingestion from downstream processing consumers, including window counters, top-K sketch aggregators, and persistent ClickHouse writers. At 100 GB per day the 7 day log is 700 GB, or 2.1 TB with 3 replicas. Partitioning topics by article_id preserves in-order delivery for each article in the baseline unsalted path, while checkpointed Flink state preserves the required recovery point across worker restarts. Hot-key sharding intentionally relaxes global per-article ordering because counting is commutative.
            </p>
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
          <section>
            <h3>Ranking API Domain Signatures</h3>
            <p>
              The ranking API defines the domain contracts used to return precomputed top-K views from Redis. The read path does not sort the full article catalog on demand, which supports the under 50 millisecond p99 target. The share ingest path uses an idempotency key so client retries do not create duplicate logical share events.
            </p>
            <p>
              TypeScript domain models define the interface contracts for authenticated share events, time window aggregations, and leaderboard response structures.
            </p>
            <CodeBlock language="typescript" code={apiSignatures} />
          </section>
          <section>
            <h3>Get Top-K Shared Articles</h3>
            <p>
              Retrieves the top-K most shared articles for a specified time window, geographic region, and content category from precomputed Redis sorted sets.
            </p>
            <CodeBlock language="http" code={topKApi} />
          </section>
          <section>
            <h3>Record Article Share</h3>
            <p>
              Ingests an article share event asynchronously into the streaming pipeline, validating the payload and returning an HTTP 202 acknowledgment.
            </p>
            <CodeBlock language="http" code={submitShareApi} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <p>
              Standard error codes returned across the ingestion and leaderboard read endpoints.
            </p>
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
            <h3>Redis Storage Schema</h3>
            <p>
              The Redis schema supports the active leaderboard view by storing sorted sets for ranking and hashes for article metadata. Durable share history remains in ClickHouse for reconciliation and audit.
            </p>
            <CodeBlock language="redis" code={redisDataModel} />
          </section>
          <section>
            <h3>ClickHouse Columnar Storage</h3>
            <p>
              ClickHouse provides append only columnar storage for all raw share events, coupled with a SummingMergeTree materialized view that aggregates hourly share counts per article, region, and category for audit and reconciliation.
            </p>
            <CodeBlock language="sql" code={clickhouseSchema} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <ContentTable
          headers={["Concern", "Solution"]}
          rows={[
            { concern: "Flink failure", solution: "Checkpoint Flink pane and operator state to S3 every 60 seconds and resume from the latest consistent checkpoint upon worker restart." },
            { concern: "Redis loss", solution: "Flink restores managed pane state from the latest consistent checkpoint and rebuilds the affected top-K Redis sorted sets. The 60-second rebuild target is a scenario SLO rather than a Redis guarantee and excludes checkpoint restoration time when the latest checkpoint is older." },
            { concern: "Late events", solution: "Flink bounded-out-of-orderness watermarks advance event time using a 5 minute out-of-order tolerance. Configure allowed lateness and side-output handling for records that arrive after the watermark so late events can be reconciled and corrective leaderboard refreshes can be triggered without silently changing the published approximate count." },
            { concern: "Article metadata missing", solution: "Enqueue asynchronous metadata enrichment workers and fall back to displaying the canonical URL if the title is not yet cached." },
            { concern: "Spam shares", solution: "Apply sliding window rate limits of 100 shares per hour per user account and trigger bot anomaly detection algorithms." },
          ]}
        />
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>URL Deduplication for Articles</h3>
            <p>
              Raw article URLs often contain varying protocols, domain aliases, redirect shorteners, and campaign tracking parameters. A canonical normalization pipeline ensures that all shares of a given story resolve to a single deterministic identifier.
            </p>
            <CodeBlock language="yaml" code={urlDeduplicationDesign} />
          </section>
          <section>
            <h3>Clickbait and Spam Filtering</h3>
            <p>
              Viral share counts can be manipulated through bot coordination or syndicated spam networks. The system preserves raw share events for audit while applying suppression, quarantine, or ranking penalties to the serving score rather than rewriting the authoritative historical count.
            </p>
            <CodeBlock language="yaml" code={spamFilteringDesign} />
          </section>
          <section>
            <h3>Virality Detection</h3>
            <p>
              Sudden surges in article sharing indicate breaking news or viral trends that warrant priority indexing, CDN cache pre-warming, and editorial notifications.
            </p>
            <CodeBlock language="yaml" code={viralityDetectionDesign} />
          </section>
          <section>
            <h3>Related Problems and Concepts</h3>
            <p>
              These links provide complementary coverage for leaderboard rankings, event streaming, and velocity detection.
            </p>
            <ul>
              <li>
                <Link prefetch={false} href="/system-design/problems/43-trending-topics" className="content-internal-link">
                  Trending Topics
                </Link>
                : Optimizes for share velocity and sudden bursts using z-score computations on hashtags, whereas this design computes cumulative share volumes over rolling windows built from 5 minute panes.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/14-top-k-rankings" className="content-internal-link">
                  Top K Rankings System
                </Link>
                : The base problem this one varies. It ranks app store and e-commerce bestsellers with a Count-Min Sketch and one min-heap per board, where this design uses Space-Saving summaries over fixed panes.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">
                  Stream Processing Basics
                </Link>
                : Details tumbling, sliding, and session window semantics, event time processing, and watermark mechanics in Apache Flink.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">
                  Redis Patterns for Interview Systems
                </Link>
                : Explains sorted sets, fast ZREVRANGE retrieval, and atomic Lua scripting for high throughput counting.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">
                  Caching Patterns and Invalidation
                </Link>
                : Covers TTL policies and cache stampede mitigations when serving hot leaderboard queries at scale.
              </li>
            </ul>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <p>
              Structure the 45 minute discussion around the path from a share click to the precomputed Redis sorted set.
            </p>
            <ul>
              <li>
                <strong>25 minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">
                  Skip secondary operational deep dives unless the interviewer pushes for staff-level depth.
                </p>
                <ul className="minute-cut-list">
                  <li>Normalize URLs before counting by removing known tracking parameters and handling short link resolution safely (5 min).</li>
                  <li>Count in 5 minute panes and sum them into the 1h, 24h, 7d and 30d windows (6 min).</li>
                  <li>Implement the Space-Saving sketch or Count-Min Sketch for bounded approximate streaming counts (5 min).</li>
                  <li>Deploy spam detection heuristics on share velocity anomalies to filter out coordinated bots (5 min).</li>
                  <li>Penalize and quarantine articles where more than 80% of shares originate from low-diversity accounts (4 min).</li>
                </ul>
              </li>
              <li>Normalize URLs before counting by stripping tracking parameters, expanding short links, and converting hostnames to lowercase because otherwise shares for the same article split across multiple identifiers.</li>
              <li>Use pane based windows for every ranking window, compact panes older than 24 hours into hourly panes to cap memory, and apply time decay on the same panes only where the product wants recency weighting.</li>
              <li>Apply Space-Saving or Count-Min Sketch for approximate per-article counts. The reference Space-Saving implementation is O(K) per event because it scans the candidate set, while a heap-backed implementation can approach O(log K). This avoids an O(N log N) global sort on every share event.</li>
              <li>Run spam detection on share velocity anomalies because organic growth builds gradually, whereas malicious bot campaigns jump abruptly from 0 to 100K shares within minutes.</li>
              <li>Penalize articles when more than 80% of shares originate from fewer than 50 unique accounts or when more than half of the sharers registered within the past 7 days.</li>
              <li>Publish virality stage transitions through Kafka events to trigger automated CDN edge cache prewarming and editorial newsroom alerts.</li>
              <li>Quantify ingest scale: 100K shares/sec multiplied by 100 bytes per event yields approximately 10 MB/s of logical event payload throughput, before Kafka protocol overhead, replication, and storage overhead. With 64 partitions, that is approximately 1,563 events/sec per partition on average, but partition sizing must still account for uneven article popularity and hot keys.</li>
              <li>Highlight the common architectural pitfall of executing an exact global sort on every share event, which causes memory and CPU consumption to explode once the catalog exceeds 10M entries.</li>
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
            <h3>Exact vs Approximate Top-K</h3>
            <p>
              Selecting between full cardinality counters and bounded streaming sketches determines the memory cost and accuracy tradeoff for the top-K leaderboard.
            </p>
            <ContentTable
              headers={["Approach", "Memory", "Accuracy", "Speed"]}
              rows={[
                { approach: "Exact (Full Count)", memory: "O(N) = 10M+ entries", accuracy: "Perfect", speed: "Expensive sort" },
                { approach: "Space-Saving ⭐", memory: "O(K) = 1000 entries", accuracy: "Approximate. Measured error target is within 5%.", speed: "O(K) reference, O(log K) with heap" },
                { approach: "Hybrid (Count-Min + Heap + Exact refinement)", memory: "O(10K)", accuracy: "Approximate until exact candidate refinement", speed: "Fast candidate filtering" },
              ]}
            />
          </section>
          <section>
            <h3>MapReduce vs Stream Processing</h3>
            <p>
              Balancing batch aggregation with streaming analytics provides low latency ranking freshness while retaining an exact historical reconciliation path.
            </p>
            <CodeBlock language="yaml" code={mapReduceVsStream} />
          </section>
          <section>
            <h3>Fixed Tumbling Window vs Exponential Decay</h3>
            <p>
              Determining how scores decay over time prevents older viral stories from monopolizing leaderboard positions while avoiding abrupt boundary drop-offs.
            </p>
            <CodeBlock language="yaml" code={tumblingVsDecay} />
          </section>
        </div>
      ),
    },
  ],
};
