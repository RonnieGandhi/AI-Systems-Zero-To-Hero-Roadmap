import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, Formula, FormulaList, FlowList } from "@/content/components";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Events / sec (tweets + searches + posts)", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "500K" },
  { metric: "Equivalent events / day at 500K/sec sustained", calculation: "500,000 x 86,400", value: "43.2B" },
  { metric: "Unique topics / hour", calculation: "Given", value: "10M" },
  { metric: "Trending topics displayed", calculation: "Given", value: "Top 20 per region" },
  { metric: "Regions", calculation: "Given", value: "200+ countries" },
  { metric: "Topic velocity window", calculation: "Given", value: "5-minute sliding window" },
  { metric: "Storage for trend history", calculation: "Given", value: "10 GB/day" },
];


const kafkaEventDesign = `Topic: raw-events
Configuration:
  Partitions: 64
  PartitionKey: "region + event_hash % 32"
  RetentionHours: 24
  ReplicationFactor: 3
  MinInSyncReplicas: 2
  ProducerAcks: all
  EnableIdempotentProducer: true
  Idempotency: producer reuses the same eventId across retries

ProducerEventSchema:
  eventId: "uuid"
  source: "tweet | search | post | webhook"
  text: "string"
  region: "string"
  userId: "string"
  timestamp: "int64"

PipelineStages:
  - topic: raw-events
    consumer: "topic-extractor"
    output: normalized-events
    responsibility: "Named entity recognition, hashtag extraction, canonical topic_id assignment, and keyword normalization"
  - topic: normalized-events
    consumer: "spam-filter"
    output: filtered-events
    partitionKey: "(region, topic_id_hash % 32) for normal topics, whereas hot candidate shards may use (region, topic_id, event_hash % 100)"
    responsibility: "Account-age checks, account-diversity estimation, bounded SimHash candidate analysis, and growth-anomaly detection"
  - topic: filtered-events
    consumer: "trend-detector"
    outputs:
      - "regional top-K"
      - "ClickHouse trend_snapshots"
    partitionKey: "(region, topic_id_hash % 32) for normal topics, or (region, topic_id, event_hash % 100) for hot topics"
    responsibility: "5-minute event time sliding windows, seasonal-baseline comparison, ranking, lifecycle tracking, and periodic snapshot publication with secondary merge for salted hot topics"
  - topic: filtered-events
    consumer: "hourly-aggregator"
    output: "ClickHouse topic_hourly_counts"
    partitionKey: "(region, topic_id_hash % 32)"
    responsibility: "Hourly topic mention aggregation for the 35-day regional seasonal baseline history"

HotRegionPartitioning:
  rawKey: "region + event_hash % 32"
  normalKey: "region + topic_id_hash % 32"
  hotKey: "region + topic_id + event_hash % 100"
  mergeStage: "Secondary Flink aggregation combines salted partial counts by (region, topic_id)"
  note: "Raw ingress uses event hashing so a hot region does not bottleneck one Kafka partition. After topic extraction, normal topics are keyed by (region, topic_id) semantics, while detected hot topics use event salting and a secondary merge restores the canonical (region, topic_id) aggregate."

PipelineOutput:
  destination: "Redis sorted set trending:{region}"
  role: "Materialized serving view. Flink checkpoints are the recovery source, while ClickHouse aggregates and snapshots are durable analytics sources"
  frequency: "Top 50 trends per region emitted every 60 seconds"
  deadLetterQueue: "raw-events-dlq for malformed or permanently unprocessable events"
  operationalAlert: "Alert if Flink checkpoint completion lag exceeds 120 seconds"`;

const trendingApiSignatures = `// Trending Topics Service Interface and Domain Types

type TopicId = string;
type RegionCode = string;
type UserId = string;
type ISODateTime = string;

export interface TrendingTopic {
  rank: number;
  topicId: TopicId;
  topic: string;
  volume: string;
  velocity: number;
  category: string;
  startedAt: ISODateTime;
  context?: string;
  representativePostIds?: string[]; // public, trend-eligible post IDs only
}

export type GetTrendingTopicsRequest =
  | {
      region: RegionCode;
      count?: number; // default: 20, max: 50
      category?: string;
      personalized?: false;
      viewerId?: never;
    }
  | {
      region: RegionCode;
      count?: number; // default: 20, max: 50
      category?: string;
      personalized: true;
      viewerId: UserId;
    };

export interface GetTrendingTopicsResponse {
  trends: TrendingTopic[];
  asOf: ISODateTime;
  region: RegionCode;
  personalized: boolean;
}

export interface GetTopicVelocityRequest {
  topicId: TopicId;
  region: RegionCode;
  windowMinutes?: number; // default: 5
}

export interface GetTopicVelocityResponse {
  topicId: TopicId;
  topic: string;
  region: RegionCode;
  currentCount: number;
  baselineCount: number;
  windowMinutes: number;
  velocity: number;
  isTrending: boolean;
  computedAt: ISODateTime;
}

export interface TrendingTopicsService {
  getTrendingTopics(request: GetTrendingTopicsRequest): Promise<GetTrendingTopicsResponse>;
  getTopicVelocity(request: GetTopicVelocityRequest): Promise<GetTopicVelocityResponse>;
}`;

const getTrendsApi = `GET /api/v1/trends?region=US&count=20&personalized=false HTTP/1.1
Host: api.example.com
Accept: application/json

HTTP/1.1 200 OK
Content-Type: application/json
Cache-Control: public, max-age=60

# Public caching applies only when personalized=false or omitted.
# Personalized responses must use private user scoped caching.

{
  "trends": [
    {
      "rank": 1,
      "topic_id": "entity:fifa-world-cup-2026",
      "topic": "#WorldCup2026",
      "volume": "2.3M",
      "velocity": 15.2,
      "category": "Sports",
      "started_at": "2026-07-10T08:00:00Z",
      "context": "Quarter-finals underway",
      "representative_post_ids": ["post_123", "post_456"]
    }
  ],
  "as_of": "2026-07-10T10:05:00Z",
  "region": "US",
  "personalized": false
}`;

const getTopicVelocityApi = `GET /api/v1/trends/velocity?topic_id=entity%3Afifa-world-cup-2026&region=US HTTP/1.1
Host: api.example.com
Accept: application/json

HTTP/1.1 200 OK
Content-Type: application/json

{
  "topic_id": "entity:fifa-world-cup-2026",
  "topic": "#WorldCup2026",
  "region": "US",
  "current_count": 2300000,
  "baseline_count": 141975,
  "window_minutes": 5,
  "velocity": 15.2,
  "is_trending": true,
  "computed_at": "2026-07-10T10:05:00Z"
}`;

const flinkState = `# Apache Flink Keyed State Specification: Keyed by (topic_id: String, region: String)
KeyedStateDescriptor:
  minute_buckets:
    type: "ListState<Long>"
    capacity: 5
    description: "Five one-minute event time buckets whose sum forms the active 5-minute sliding window"
  history_buffer:
    type: "ListState<Long>"
    capacity: 12
    description: "Circular buffer of previous 5-minute aggregates used for baseline comparison and velocity decay curves"
  first_seen_ts:
    type: "ValueState<Long>"
    description: "First observed event time for topic lifecycle tracking"
  peak_velocity:
    type: "ValueState<Double>"
    description: "Highest observed velocity used to identify peak lifecycle state"
  lifecycle_state:
    type: "ValueState<Enum>"
    values: "Emerging | Peak | Decaying | Normalized"
  last_emit_ts:
    type: "ValueState<Long>"
    description: "Timestamp of last emission to Redis to enforce the 60-second broadcast rate"
  event_dedupe_filter:
    type: "ValueState<BloomFilter>"
    description: "Rotating duplicate-suppression hint for event IDs within the active processing horizon. Never drop an event solely because this Bloom filter reports a match."
  distinct_account_estimator:
    type: "ValueState<HyperLogLog>"
    description: "Maintained only for promoted candidate topics to estimate unique account count"
  simhash_candidate_buckets:
    type: "ValueState<BoundedMap>"
    description: "Bounded SimHash buckets maintained only for promoted candidate topics"

# State Backend and Checkpointing Strategy
OperationalConfig:
  state_backend: "EmbeddedRocksDBStateBackend"
  checkpoint_interval_ms: 60000 # Checkpoint snapshot persisted every 60 seconds
  checkpoint_storage: "s3://trending-service-checkpoints/prod/"
  consistency_mode: "EXACTLY_ONCE"`;

const clickhouseSchema = `CREATE TABLE topic_hourly_counts (
    region        LowCardinality(String),
    topic_id      String,
    hour_start    DateTime,
    mention_count UInt64
) ENGINE = MergeTree()
PARTITION BY toYYYYMMDD(hour_start)
ORDER BY (region, topic_id, hour_start)
TTL hour_start + INTERVAL 35 DAY;

CREATE TABLE trend_snapshots (
    region      LowCardinality(String),
    topic_id    String,
    velocity    Float64,
    volume      UInt64,
    rank        UInt16,
    snapshot_at DateTime
) ENGINE = MergeTree()
PARTITION BY toYYYYMMDD(snapshot_at)
ORDER BY (region, snapshot_at, rank);`;

const ftTableRows = [
  { concern: "Flink worker failure", solution: "Persist RocksDB checkpoints to Amazon S3 every 60 seconds and resume execution from the last validated checkpoint snapshot." },
  { concern: "Redis cluster outage", solution: "Redis serving becomes unavailable and the Flink sink path may backpressure while internal state remains recoverable from durable checkpoints. When Redis recovers, the serving layer rebuilds regional top K sorted sets from the latest completed computation output or restored Flink state." },
  { concern: "Kafka consumer lag", solution: "Trends experience proportional processing latency, triggering automated alerts whenever lag exceeds 2 minutes and activating capacity or partition remediation." },
  { concern: "Coordinated spam surge", solution: "Inline filters evaluate account age, distinct-account concentration, bounded SimHash similarity, growth acceleration, and geographic anomalies before ranking." },
  { concern: "Topic cardinality explosion", solution: "Track all topics in the fixed-footprint Count-Min Sketch and promote only a bounded candidate set above the heavy-hitter threshold." },
  { concern: "Event-time watermark stall", solution: "Monitor partition watermarks and source idleness. Mark inactive partitions idle so one stalled partition cannot indefinitely hold back downstream window evaluation." },
];

export const content: ProblemContent = {
  slug: "43-trending-topics",
  variantOf: { slug: "14-top-k-rankings", baseTitle: "Design Top K Rankings System (App Store / Amazon Bestsellers)", relation: "variant", same: "Both stream events through Kafka and Flink with a Count-Min Sketch, then publish a precomputed top-K per board to Redis sorted sets for reads under 50 ms.", changes: ["Ranking is by velocity over a seasonal baseline, not a raw metric count, so a surprise spike beats a steady high-volume topic.", "A weekly Spark job builds day-of-week and hour baselines from the prior 4 weeks, where the base runs an hourly exact-count reconciliation.", "The sketch counts every topic, and only about 10,000 promoted heavy-hitter candidates get exact counters.", "A surge such as the Super Bowl lands on one partition, so hot topics are salted and partial counts merged in a second Flink stage."] },
  quickCard: {
    kind: "hld",
    archetype: "A streaming top-K problem where ranking by velocity against a seasonal baseline, not raw volume, surfaces real spikes out of 500K events per second.",
    decisions: [
      { choice: "Rank by velocity over a seasonal baseline", why: "A jump from 10 to 5,000 mentions scores 499 while a steady 100,000 to 200,000 doubling scores 1.0, so surprises beat evergreen topics." },
      { choice: "5-minute sliding window with a 1-minute slide in Flink", why: "A tumbling window splits a 10:04 to 10:06 spike across two buckets. Sliding costs 5x more RocksDB state." },
      { choice: "Count-Min Sketch with heavy-hitter promotion", why: "A 200 KB sketch counts every topic and only about 10,000 candidates get exact counters, cutting 2 GB to 2.2 MB." },
      { choice: "Weekly Spark baseline by day of week and hour", why: "Averaging the prior 4 weeks stops recurring spikes like #MondayMotivation trending. Unseen topics get a floor of 10." },
      { choice: "Redis sorted set per region written with ZADD", why: "The score is velocity and the top 50 refresh every 60 seconds. Replayed scores overwrite, never accumulate." },
    ],
    numbers: [
      { label: "events ingested per second", value: "500K" },
      { label: "unique topics per hour", value: "10M" },
      { label: "GET /trends p99 latency", value: "< 50ms" },
      { label: "leaderboard publication interval", value: "<= 60 seconds" },
    ],
    failures: [
      { what: "Weekly Spark baseline job fails silently", fix: "Warn at 7 days of baseline age, fail hard at 14, then fall back to a baseline of at least half the current volume." },
      { what: "Flink crash replays events and doubles topic counts", fix: "Checkpoint offsets with state to S3 every 60 seconds, use Kafka transactions, and write Redis scores idempotently." },
      { what: "Super Bowl surge overloads one regional partition", fix: "Salt hot topics with `event_hash % 100`, then merge partial counts by region and topic_id in a second Flink stage." },
    ],
    followUps: [
      "How would you personalize the board without a second counting pipeline?",
      "How do you merge #WorldCup and #CopaDelMundo into a single trend?",
      "What happens to windows when one idle Kafka partition stalls the watermark?",
    ],
  },
  category: "data-analytics",
  difficulty: "medium",
  companies: ["Twitter", "ByteDance", "Meta", "Google"],
  apiErrorDomains: ["search"],
  relatedConcepts: [
    "20-stream-processing-basics",
    "13-redis-patterns-for-interview-systems",
    "01-back-of-the-envelope-estimation",
    "31-system-design-interview-patterns",
  ],
  seniorDepth: {
    slug: "43-trending-topics",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Begin with the velocity growth formula rather than raw volume counts. Diagram the ingestion pipeline connecting Kafka, Apache Flink streaming workers, and Redis sorted sets, then quantify scale targets of 500,000 events per second and 10 million unique topics per hour.",
      arch50: "Incorporate sliding windows rather than tumbling windows to prevent split spikes, introduce a Count-Min Sketch with promotion to bound memory, implement inline bot and spam filtering, and account for day-of-week and hour-of-day baseline seasonality.",
      arch75: "Address staff-level edge cases including hot partition mitigation during major sporting events, exactly-once checkpoint replay deduplication, automated sensitive topic suppression, and multi-language entity merging.",
    },
    preamble: {
      prompt: "Design a trending topics system like Twitter's Trends. Detect hashtags and keywords with abnormal growth, rank by velocity, update every 1 to 5 minutes, and show top 20 per region.",
      clarifyingQuestions: [
        {
          question: "Velocity vs raw count: which metric drives ranking?",
          why: "Taylor Swift consistently generates 500,000 mentions per hour but is not trending. Velocity surfaces genuine statistical spikes rather than baseline popular topics.",
        },
        {
          question: "What event volume and unique topic cardinality must the system support?",
          why: "Ingesting 500,000 events per second alongside 10 million unique topics per hour makes exact per-topic in memory counting cost-prohibitive.",
        },
        {
          question: "How do you detect and handle bot or spam amplification?",
          why: "Coordinated bot networks can simulate organic spikes. Inline filtering must evaluate accounts before scoring rather than relying on delayed post-hoc cleanup.",
        },
        {
          question: "Are trends computed per region or globally?",
          why: "Serving more than 200 geographic regions requires partitioned Flink state and regional Redis sorted sets, while viral national events create partition hotspots.",
        },
      ],
      inScope: [
        "Sliding window counting",
        "Exponential decay and velocity scoring",
        "Count-Min Sketch for approximate counts",
        "Heavy hitters algorithm",
        "Spam and bot filtering with bounded candidate analysis",
        "Regional top-K serving from Redis",
      ],
      outOfScope: [
        "Full content moderation pipeline",
        "Personalized feed ranking (only trend re-ranking)",
        "Real time full text search on tweets",
      ],
      assumptions: [
        "500,000 events per second ingest, 10 million unique topics per hour, and top 20 topics displayed per region",
        "5-minute sliding window with 1-minute slide intervals",
        "Trend leaderboards refresh every 1 to 5 minutes, meaning sub-second query freshness is not required",
      ],
    },
    probes: [
      {
        question: "Why velocity instead of raw mention count?",
        answer: "Ranking strictly by raw mention count consistently favors permanently popular entities such as major celebrities or news organizations that sustain 500,000 mentions every hour. Velocity measures the relative rate of change over time using the formula velocity = (V_current - V_baseline) / max(V_baseline, 10). Under this metric, an obscure topic jumping from 10 baseline mentions to 5,000 mentions scores a velocity of 499, whereas a doubling of a high-baseline topic from 100,000 to 200,000 scores 1.0. Baselines are computed weekly through batch jobs that calculate hourly averages partitioned by day of week and hour of day, while new cold-start topics default to a minimum floor baseline of 10.",
        level: "senior",
      },
      {
        question: "Tumbling vs sliding windows: why window selection matters",
        answer: "Fixed tumbling windows evaluate distinct, non-overlapping intervals such as 10:00 to 10:05 and 10:05 to 10:10. If an intense spike occurs between 10:04 and 10:06, the volume splits evenly between two separate windows, causing neither interval to register a surge that crosses the trending threshold. A sliding window measuring 5 minutes wide with a 1-minute slide interval fully captures the spike within the 10:01 to 10:06 window. Although overlapping sliding windows require approximately five times more state storage inside Flink, the accuracy improvement is essential for timely spike detection. State is efficiently tracked inside a 12-slot circular buffer of 5-minute counts per topic and region key.",
        level: "senior",
      },
      {
        question: "How does Count-Min Sketch reduce memory at 10M topics/hour?",
        answer: "Maintaining an exact in memory hash map for 10 million distinct topics requires roughly 2 GB of memory per Flink worker instance. A Count-Min Sketch uses a compact 200 KB two-dimensional array paired with independent hash functions to provide approximate frequencies with one-sided overestimation error bounds. In the hybrid sketch-and-promote design, all incoming events update the Count-Min Sketch, and only topics whose estimated frequency surpasses an established surge threshold are promoted to an exact hash map. Because only approximately 10,000 topics qualify for promotion, total worker memory decreases from 2 GB to 2.2 MB, achieving a 1,000-fold reduction while ensuring that final top K ranking runs strictly on exact counters.",
        level: "senior",
      },
      {
        question: "How do you filter bot-coordinated trend manipulation?",
        answer: "The Flink streaming pipeline analyzes five distinct behavioral signals inline before calculating velocity. First, when more than 30% of mentions stem from accounts created within the past 7 days, the pipeline dampens the topic score by a 0.2 factor. Second, when more than 50% of total volume originates from fewer than 100 unique accounts, the pipeline suppresses the topic entirely. Third, if SimHash near duplicate content similarity exceeds 60%, the topic is flagged as automated spam and withheld. Fourth, the system evaluates the acceleration profile, suppressing instant step function spikes characteristic of coordinated bot swarms while passing gradual organic adoption curves. Fifth, it flags geographic anomalies where the claimed trending country conflicts with originating account timezone patterns.",
        level: "staff",
      },
      {
        question: "What breaks during a Super Bowl-scale regional spike?",
        answer: "During a massive televised event such as the Super Bowl, the United States region receives more than 10 times its standard event volume. When events are partitioned strictly by geographic region, a single Flink worker node becomes overwhelmed with processing lag while adjacent worker nodes remain idle. To prevent partition skew, the system sub-partitions hot geographic zones into regional subdivisions such as US-east, US-west, and US-central before merging them in a secondary aggregation stage. Alternatively, events can be partitioned by a composite key of region and topic hash modulo 100 across 100 parallel workers. On the serving layer, the corresponding Redis key trending:US can experience read hot spotting, requiring prefix sharding across replica instances. Engineers monitor per-partition consumer lag metrics and trigger automated alerts whenever lag exceeds 2 minutes.",
        level: "staff",
      },
      {
        question: "How do you handle sensitive topics trending during crises?",
        answer: "Handling sensitive crisis events requires a multi-tiered trust and safety pipeline. An automated keyword blocklist immediately blocks graphic, offensive, and dangerous terms from reaching public boards. Next, real time sentiment analysis flags sudden surges that exhibit overwhelmingly negative sentiment paired with crisis-related keywords, routing them to an urgent human review queue. An administrative override dashboard allows on-call safety teams to suppress harmful terms or enrich breaking news trends with verified headlines and source links. During critical emergencies, surfacing verified contextual summaries rather than unmoderated hashtags protects user safety and preserves platform integrity.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Hourly Batch Processing with Spark",
        description: "An hourly Spark batch job counts mentions per hashtag, compares the total against a 7-day historical rolling average, and writes the top 20 results to Redis. While straightforward to operate, 60-minute batch latency fails to surface rapidly breaking news.",
        components: [
          "Kafka event archive",
          "Spark batch job",
          "Redis ZSET per region",
        ],
        trigger: "Users report trends appearing more than 30 minutes after events break because hourly batch jobs introduce unacceptable reporting latency",
      },
      {
        phase: "Phase 2: Real-Time Stream Processing with Apache Flink",
        description: "Apache Flink streaming jobs evaluate sliding windows to compute topic velocity per region. Inline spam filters discard inorganic surges before results are published to Redis sorted sets every 60 seconds, while Spark updates historical seasonal baselines weekly and ClickHouse archives trend snapshots for analytics.",
        components: [
          "Flink (sliding windows)",
          "Redis trending ZSETs",
          "Spark baseline job",
          "Count-Min Sketch",
        ],
        trigger: "A volume of 10 million unique topics per hour exhausts Flink state memory, requiring approximate frequency estimation",
      },
      {
        phase: "Phase 3: Global Scale, Entity Resolution, and Personalization",
        description: "A hybrid Count-Min Sketch and promotion architecture bounds worker memory while multi language entity resolution unifies equivalent foreign hashtags into singular trends. An optional personalization layer blends regional velocity with user interest embeddings, and an automated trust and safety pipeline safeguards against toxic trends.",
        components: [
          "Entity resolution dictionary",
          "Personalized re-ranker",
          "Trust & Safety pipeline",
          "Sub-partitioned Flink",
        ],
        trigger: "The same global event appears multiple times across different languages, creating redundant trends and potential filter bubbles",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Trend list freshness",
          target: "< 5 minutes from event spike",
          rationale: "Users expect near-real time trends during breaking news events",
        },
        {
          metric: "GET /trends p99 latency",
          target: "< 50ms",
          rationale: "Leaderboards are served directly from Redis sorted sets to ensure rapid homepage rendering",
        },
        {
          metric: "Flink consumer lag",
          target: "< 2 minutes",
          rationale: "Consumer lag exceeding 2 minutes causes trend detection to miss fast breaking events",
        },
        {
          metric: "Late events dropped",
          target: "Near zero except beyond allowed lateness",
          rationale: "Late data beyond the event time bound should be visible as an operational signal rather than silently altering closed ranking windows",
        },
        {
          metric: "False positive trend rate",
          target: "< 1% of displayed trends",
          rationale: "Trends driven by bot inflation or outdated baselines degrade platform trust",
        },
        {
          metric: "Leaderboard publication interval",
          target: "<= 60 seconds",
          rationale: "Regional top K results are emitted at least once per minute so serving freshness remains predictable",
        },
      ],
      incidents: [
        {
          scenario: "Spark baseline computation fails, causing stale historical baselines to artificially inflate velocity",
          detection: "Baseline freshness metrics exceed 14 days, and recurring patterns like #MondayMotivation trigger false positive spikes every week.",
          mitigation: "Apply the conservative fallback where the baseline is calculated as max(V_baseline, V_current * 0.5) after the 14-day hard-failure threshold, configure automated retries with exponential backoff for the Spark job, and alert when baseline age exceeds 7 days.",
        },
        {
          scenario: "Flink checkpoint replay duplicates event counts after an uncommitted crash",
          detection: "Topic volumes double following a worker restart, causing abrupt score jumps in the Redis sorted set.",
          mitigation: "Enable two-phase commit exactly-once semantics using Kafka transactions, write scores idempotently to Redis sorted sets so identical scores overwrite rather than accumulate, and restore state exclusively from Flink managed checkpoints.",
        },
        {
          scenario: "Coordinated bot network attempts to artificially inflate a fabricated trend",
          detection: "Topic velocity exceeds 100 times baseline while fewer than 100 unique accounts generate over half the volume, triggering inline spam filters.",
          mitigation: "Automatically suppress the topic using inline stream filters, escalate the pattern to the Trust and Safety review dashboard, and apply account-level velocity dampening.",
        },
        {
          scenario: "Idle or stalled Kafka partition prevents event time watermarks from advancing",
          detection: "A source partition remains idle while watermark lag increases beyond 5 minutes and downstream windows stop advancing for the affected key groups.",
          mitigation: "Enable source idleness detection, mark inactive partitions idle, alert on persistent partition lag, and track late events separately from the active ranking window.",
        },
      ],
      costDrivers: [
        "Flink streaming compute: 500,000 events per second distributed across keyed state per topic and region with adaptive salting for hot topics",
        "Redis cluster memory: 200 geographic regions hosting top-20 sorted sets requires modest storage, though high-traffic keys can require sub-key sharding during major events",
        "ClickHouse historical storage: 10 GB per day for trend snapshots, hourly baseline aggregates, and long-term analytics",
        "Kafka log retention: 24-hour retention buffer on raw event topics to support stream replay and worker recovery",
      ],
      multiRegion: "Trending topics are regional by definition, which allows deployment of regional Flink streaming jobs and localized Redis clusters. Regional trend boards do not require cross-region transactional consistency. A globally maintained entity-resolution dictionary can replicate through Amazon S3 and edge distribution, while regional ranking state remains local to each serving jurisdiction.",
    },
  },
  title: "Design a Trending Topics System",
  order: 43,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Clarify the core definition of trending early in the discussion, distinguishing velocity growth from raw volume, establishing sliding window boundaries, and confirming regional granularity. Key architectural requirements include token and hashtag extraction, stateful sliding window counters, and a low latency ranked serving API.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              In an interview setting, clarify how the platform defines trending, because ranking first by total volume over the past hour requires an entirely different architecture from real time spike detection.
            </p>
          </div>
          <ul>
            <li>
              <strong>Detect trends</strong>: Identify topics, hashtags, and keywords experiencing an abnormal surge in volume.
            </li>
            <li>
              <strong>Real time freshness</strong>: Ensure trending topics refresh every 1 to 5 minutes.
            </li>
            <li>
              <strong>Velocity ranking</strong>: Display top 10, 20, or 50 trending topics ranked by acceleration over baseline rather than raw volume.
            </li>
            <li>
              <strong>Regional boards</strong>: Support country and city level leaderboards, with personalized user ranking treated as a staff level extension.
            </li>
            <li>
              <strong>Explanatory context</strong>: Provide context alongside each trend, such as volume estimates and sample representative posts.
            </li>
            <li>
              <strong>Lifecycle tracking</strong>: Detect the emergence, peak velocity, and natural decay of topics over time.
            </li>
            <li>
              <strong>Abuse filtering</strong>: Suppress coordinated bot activity and artificial amplification before topics enter ranking sets.
            </li>
            <li>
              <strong>Privacy and data minimization</strong>: Avoid exposing private source events through public trend context and retain only the event fields required for ranking, auditing, and abuse detection.
            </li>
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
            The system requires freshness within minutes and resilience against coordinated hashtag inflation, where approximate counting balances high ingestion throughput with bounded memory constraints.
          </p>
          <ul>
            <li>
              <strong>Low Latency</strong>: Detect emerging surges within 1 to 5 minutes of onset and serve trend rankings via API with p99 latency under 50 milliseconds.
            </li>
            <li>
              <strong>High Throughput</strong>: Ingest and process more than 500,000 events per second across posts, searches, and interactions.
            </li>
            <li>
              <strong>Horizontal Scalability</strong>: Scale to billions of daily events distributed across more than 200 distinct geographic regions.
            </li>
            <li>
              <strong>Statistical Accuracy</strong>: Maintain a displayed trend false positive rate under 1% for bot inflation and stale baseline anomalies.
            </li>
            <li>
              <strong>High Availability</strong>: Maintain 99.99% uptime for the trend serving API and streaming ingestion pipeline.
            </li>
            <li>
              <strong>Event time Correctness</strong>: Process events by event time with bounded lateness so delayed records do not corrupt already closed ranking windows.
            </li>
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
            Inbound event velocity and unique topic cardinality determine stream processing state size, partition counts, and Redis memory footprints.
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
        <>
          <p>
            Inbound posts and interactions pass through an ingestion gateway into an event bus, where streaming workers extract topics, evaluate sliding window velocity against historical baselines, and publish regional top-K leaderboards into an in-memory datastore for fast query serving.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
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
            <h3>Velocity Over Volume: The Core Algorithm</h3>
            <p>
              Velocity scoring, approximate frequency tracking, inline bot suppression, and rolling baseline calculation operate together inside the streaming pipeline before aggregated leaderboards reach Redis. The core mathematical model is shown first, followed by defensive controls and stream partitioning details.
            </p>
            <p>
              Raw mention count favors topics with high constant volume, such as celebrity names, which fail to capture newsworthy spikes. By tracking velocity as the relative surge above a historical baseline, the system highlights emerging conversations regardless of their baseline scale.
            </p>
            <h4>Why velocity takes precedence over raw mention volume</h4>
            <p>
              A high-baseline topic such as <strong>Taylor Swift</strong> consistently generates 500,000 mentions/hour. It is not trending because this represents normal expected volume. A low-baseline topic such as <strong>#ObscureEvent</strong> typically generates 10 mentions/hour and surges to 5,000. It is trending because this represents a 500x statistical anomaly.
            </p>
            <h4>Interval normalization</h4>
            <p>
              The current measurement and historical baseline MUST use the same evaluation interval. For a 5-minute scoring window, convert the hourly baseline to its equivalent 5-minute rate:
            </p>
            <Formula>{String.raw`V_{\text{baseline\_5m}} = \frac{V_{\text{baseline\_hourly}}}{12}`}</Formula>
            <h4>Mathematical formulation</h4>
            <Formula>{String.raw`\text{velocity} = \frac{V_{\text{current}} - V_{\text{baseline}}}{\max(V_{\text{baseline}}, \text{min\_floor} = 10)}`}</Formula>
            <p>
              Here <code>V_current</code> and <code>V_baseline</code> are counts for the same evaluation interval and <code>min_floor</code> is 10 mentions per interval. Apply a separate minimum-support threshold so tiny samples do not rank highly only because their baseline is small.
            </p>
            <h4>Concrete numerical walkthrough</h4>
            <FormulaList
              items={[
                {
                  label: "Topic A (Celebrity)",
                  formula: String.raw`\frac{200{,}000 - 100{,}000}{100{,}000} = 1.0`,
                  note: "V_current = 200,000 mentions and V_baseline = 100,000 mentions, so current volume is 2x the normal baseline.",
                },
                {
                  label: "Topic B (Breaking Event)",
                  formula: String.raw`\frac{5{,}000 - 10}{10} = 499.0`,
                  note: "V_current = 5,000 mentions and V_baseline = 10 mentions, so current volume is 500x the normal baseline.",
                },
              ]}
            />
            <p>
              Topic B ranks substantially higher than Topic A despite a 40x lower absolute volume. This formula surfaces genuinely surprising, newsworthy events across any topic scale.
            </p>
            <h4>Optional exponential smoothing</h4>
            <Formula>{String.raw`\text{smoothed\_velocity}_t = \lambda \times \text{velocity}_t + (1 - \lambda) \times \text{smoothed\_velocity}_{t-1}, \quad 0 < \lambda \leq 1`}</Formula>
            <h4>Natural decay dynamics</h4>
            <p>
              Following a surge, the rolling baseline gradually incorporates the higher volume, causing computed velocity to drop back toward zero as the topic transitions:
            </p>
            <FlowList
              ordered={false}
              items={[
                { title: "Emerging", children: "The topic begins accelerating above its baseline." },
                { title: "Peak", children: "The topic reaches its highest observed velocity." },
                { title: "Decaying", children: "The rolling baseline absorbs the higher volume and velocity falls." },
                { title: "Normalized", children: "Computed velocity returns toward zero." },
              ]}
            />
          </section>

          <section>
            <h3>Spam and Manipulation Detection</h3>
            <p>
              Coordinated bot networks frequently attempt to game trending leaderboards using automated astroturfing campaigns. The streaming pipeline evaluates multi dimensional behavioral heuristics inline to neutralize inorganic surges before they enter scoring stages.
            </p>
            <p>Apache Flink applies these stream filtering heuristics inline:</p>
            <FlowList
              items={[
                {
                  title: "Account Age Weighting",
                  children: "If more than 30% of mentions originate from accounts younger than 7 days, penalize the final velocity score by multiplying it by 0.2.",
                },
                {
                  title: "Account Diversity Ratio",
                  children: "For promoted candidate topics, estimate distinct account count with HyperLogLog. If more than 50% of volume stems from fewer than 100 unique account IDs, suppress the topic completely to block coordinated bot farms.",
                },
                {
                  title: "Near-Duplicate Text Clustering (SimHash)",
                  children: "Compute 64-bit SimHash fingerprints only for promoted candidate topics. Bucket fingerprints by leading bits before Hamming-distance comparison so the system avoids all-pairs comparison across the full 500,000 events/sec ingress stream. If more than 60% of candidate posts exhibit a Hamming distance <= 3, mark the volume as copy paste astroturfing and suppress.",
                },
                {
                  title: "Growth Velocity Curve",
                  children: "As a heuristic, organic human trends often ramp gradually over a 15 to 30 minute window. Bot campaigns can manifest as an instantaneous step function within a single minute, triggering automated rate-limiting flags.",
                },
                {
                  title: "Geographic Telemetry Validation",
                  children: "Detect mismatches between the targeted trending region and the timezone or IP origin of participating accounts as an anomaly signal rather than an automatic block, because VPNs, travel, and shared networks can produce legitimate mismatches.",
                },
              ]}
            />
          </section>

          <section>
            <h3>Baseline Management and Seasonality</h3>
            <p>
              Topic volume naturally exhibits strong cyclical patterns across hours of the day and days of the week. Maintaining rolling seasonal baselines ensures regular cyclical spikes are recognized as normal traffic rather than false positive breaking news.
            </p>
            <h4>Seasonal baseline model: day of week combined with hour of day</h4>
            <p>
              ClickHouse <code>topic_hourly_counts</code> is the historical source of truth, retaining hourly mention aggregates for the prior 35 days. Redis stores the baseline at <code>baseline:{"{region}:{topic_id}:{day_of_week}:{hour}"}</code> with a cache TTL of 2,592,000 seconds (30 days), refreshed weekly. The <code>day_of_week</code> and <code>hour</code> use the region&apos;s canonical local timezone.
            </p>
            <p>Apache Spark performs the batch calculation weekly:</p>
            <FormulaList
              items={[
                {
                  label: "Hourly baseline",
                  formula: String.raw`V_{\text{baseline\_hourly}} = \operatorname{average}(\text{historical hourly volume for this day and hour across the prior 4 weeks})`,
                },
                {
                  label: "Five-minute baseline",
                  formula: String.raw`V_{\text{baseline\_5m}} = \frac{V_{\text{baseline\_hourly}}}{12}`,
                },
              ]}
            />
            <h4>Concrete example: #MondayMotivation</h4>
            <ul>
              <li>Historical Monday 08:00 baseline: 50,000 mentions/hour (regular recurring morning spike).</li>
              <li>Historical Tuesday 08:00 baseline: 2,000 mentions/hour.</li>
            </ul>
            <p>
              The following worked examples use the same hourly interval for current and baseline counts so the original arithmetic remains directly comparable. Production scoring uses the 5-minute window after converting the hourly baseline with <code>V_baseline_5m = V_baseline_hourly / 12</code>.
            </p>
            <FormulaList
              items={[
                {
                  label: "Scenario 1: Monday at 08:00 with 55,000 mentions",
                  formula: String.raw`\text{velocity} = \frac{55{,}000 - 50{,}000}{50{,}000} = 0.1`,
                  note: "Not trending because volume matches expected Monday morning seasonality.",
                },
                {
                  label: "Scenario 2: Tuesday at 08:00 with 20,000 mentions",
                  formula: String.raw`\text{velocity} = \frac{20{,}000 - 2{,}000}{2{,}000} = 9.0`,
                  note: "Actively trending because a 10x surge is highly unusual for a Tuesday.",
                },
              ]}
            />
            <p><strong>Cold-start provisioning:</strong> Unseen topics with no historical record default to <code>min_floor = 10</code> as their baseline.</p>
          </section>

          <section>
            <h3>Event Bus Architecture (Kafka)</h3>
            <p>
              Partitioning strategy on the message broker distributes ingestion load, while Flink keys state by region and topic and uses event-time windows and watermarks to handle out-of-order arrival across Kafka partitions.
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
            <h3>Service Interface and Domain Types</h3>
            <p>
              The trending topics service provides low latency REST endpoints for fetching regional leaderboards and inspecting topic level velocity metrics. Non-personalized regional responses can use shared edge caching, while personalized responses require user scoped private caching and must not enter a shared public cache.
            </p>
            <p>
              Domain interfaces specify strongly typed request and response contracts for leaderboard retrieval and velocity inspection.
            </p>
            <CodeBlock language="typescript" code={trendingApiSignatures} />
          </section>
          <section>
            <h3>Get Trending Topics Endpoint</h3>
            <p>
              Fetches the top trending topics for a specified geographic region with category tags, volume estimates, and contextual summaries.
            </p>
            <CodeBlock language="http" code={getTrendsApi} />
          </section>
          <section>
            <h3>Topic Velocity Inspection Endpoint</h3>
            <p>
              Provides detailed acceleration and baseline metrics for a specific topic. Counts are measured over the requested window, which defaults to 5 minutes, and are intended for auditing trend calculations.
            </p>
            <CodeBlock language="http" code={getTopicVelocityApi} />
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
            <h3>Redis In-Memory Serving Store</h3>
            <p>
              The data layer spans volatile in-memory sorted sets for low latency serving, stateful RocksDB checkpoints for stream processing, and columnar storage for long-term historical trend snapshots.
            </p>
            <p>
              Redis sorted sets store regional leaderboards scored by velocity for logarithmic range queries, while associated hashes store topic metadata and volume strings.
            </p>
            <ContentTable
              headers={["Key", "Structure", "Contents and lifecycle", "Query"]}
              rows={[
                {
                  key: "trending:{region}",
                  structure: "Sorted Set (ZSET)",
                  contents: "Score: velocity (IEEE 754 floating point). Member: topic_id. Tie-break: deterministic secondary ordering by topic_id when velocity scores are equal. TTL: None (periodically refreshed and pruned to top 50 every 60 seconds)",
                  query: "ZREVRANGEBYSCORE trending:US +inf -inf WITHSCORES LIMIT 0 20",
                },
                {
                  key: "topic_ctx:{region}:{topic_id}",
                  structure: "Hash (HSET)",
                  contents: "display_topic: string (for example, \"#WorldCup2026\"). volume: string (for example, \"2.3M\"). started_at: ISO 8601 timestamp string. category: string (for example, \"Sports\"). context: string (editorial summary or breaking snippet). representative_post_ids: JSON array of post IDs. TTL: 86,400 seconds (24 hours)",
                  query: "HGETALL topic_ctx:US:entity:fifa-world-cup-2026",
                },
                {
                  key: "baseline:{region}:{topic_id}:{day_of_week}:{hour}",
                  structure: "Integer string",
                  contents: "Value: Rolling 4-week historical average mention volume for this regional hourly slot. TTL: 2,592,000 seconds (30 days), refreshed weekly",
                  query: "GET baseline:US:entity:monday-motivation:1:8",
                },
              ]}
            />
            <p>
              Hot-region keys use <code>trending:{"{region}:{shard}"}</code> only when a regional leaderboard becomes a read hot spot. Query shards in parallel and merge their local top-K results before returning the regional board.
            </p>
          </section>
          <section>
            <h3>Apache Flink Streaming State</h3>
            <p>
              Keyed operator state in Apache Flink maintains sliding window counters, circular historical buffers, and deduplication bloom filters backed by embedded RocksDB.
            </p>
            <CodeBlock language="yaml" code={flinkState} />
          </section>
          <section>
            <h3>ClickHouse Historical Snapshots</h3>
            <p>
              ClickHouse archives periodic snapshots of regional leaderboards and retains hourly topic aggregates produced by the streaming pipeline. These aggregates support historical analytics, auditability, and the weekly baseline calculation used for velocity scoring.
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
        <div className="stack-md">
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftTableRows}
          />
          <section>
            <h3>Failure Modes and Edge Cases</h3>
            <p>
              Streaming trend detection must handle worker failover, partition hotspots, stale baseline fallbacks, event time stalls, and content safety overrides without disrupting leaderboard availability.
            </p>
            <p>
              The following subsections analyze critical edge cases that arise under real time streaming operations, ranging from window boundary splits to crisis content moderation.
            </p>
            <h4>Window Boundary Splitting</h4>
            <p>
              When fixed tumbling windows are used, an event spike that spans the boundary between two windows gets split in half, preventing either window from detecting a significant surge. Implementing sliding windows with overlapping intervals ensures the full spike is captured within a single evaluation window.
            </p>
            <p><strong>Tumbling window split boundary condition:</strong></p>
            <ContentTable
              headers={["Window or event", "Observed mentions"]}
              rows={[
                { window: "Window 1: [10:00, 10:05)", mentions: "2,500" },
                { window: "Window 2: [10:05, 10:10)", mentions: "2,500" },
                { window: "Real-world event concentrated between 10:04 and 10:06", mentions: "5,000" },
              ]}
            />
            <p>
              Both windows observe only half the surge volume, causing the spike to miss the velocity threshold. A 5-minute event time window width with a 1-minute slide interval resolves this: evaluation at T=10:06 covers [10:01, 10:06] and captures all 5,000 mentions intact.
            </p>
            <p>
              Events arriving after the configured lateness bound are no longer eligible to update the active window and are counted in late-data metrics or routed to a late-data side output. Overlapping buckets require 5x more state tracking inside Flink RocksDB, which is justified by reliable detection.
            </p>

            <h4>Hot Key Partition Skew</h4>
            <p>
              High-profile regional events, such as the Super Bowl in the United States, generate disproportionate traffic spikes on a single Kafka partition and Flink worker. Key salting and two-stage aggregation distribute this load across worker instances.
            </p>
            <p>
              A Super Bowl broadcast drives a 10x traffic surge concentrated in the US region. Without load spreading, the US region or a single hot topic can concentrate disproportionate work on one Kafka partition or Flink task while other workers remain largely idle.
            </p>
            <FlowList
              items={[
                {
                  title: "Multi-Stage Hierarchical Partitioning",
                  children: "Split hot regions into geographic sub-keys (US-East, US-West, US-Central). Each sub-partition aggregates independently, followed by a secondary Flink merge stage.",
                },
                {
                  title: "Key Salting with Event Shards",
                  children: "Partition incoming events by compound key: (region, topic_hash, event_hash % 100). This spreads a hot topic across 100 first-stage worker shards, followed by a second-stage merge by (region, topic_id).",
                },
                {
                  title: "Redis Read Sharding",
                  children: "Store regional leaderboards as trending:{region}:{shard} and query each shard in parallel, then merge the shard-local top-K results before returning the regional board.",
                },
              ]}
            />

            <h4>Stale Trend: Outdated Baselines</h4>
            <p>
              If upstream batch jobs that update historical baselines experience silent failures, normal recurring events get compared against outdated baselines and trigger false positive trending alerts. Active freshness monitoring and fallback baseline formulas prevent stale trends.
            </p>
            <p>
              The hashtag <strong>#MondayMotivation</strong> experiences an expected surge every Monday morning. If the weekly Spark batch job fails silently and leaves a 2-week-old baseline in place, the normal Monday surge gets evaluated against an outdated, lower baseline. The topic registers an enormous velocity score and ranks falsely as breaking news.
            </p>
            <FlowList
              items={[
                {
                  title: "Freshness Monitoring",
                  children: "Emit a warning when baseline age exceeds 7 days and escalate to a hard failure at 14 days.",
                },
                {
                  title: "Conservative Fallback Heuristic",
                  children: "When baseline age exceeds 14 days, evaluate the fallback baseline below. This formula guarantees that velocity cannot exceed 1.0 solely due to stale baseline data.",
                },
                {
                  title: "Resilience",
                  children: "Trigger automated Spark job retries with exponential backoff and failure alerting.",
                },
              ]}
            />
            <Formula>{String.raw`\text{fallback\_baseline} = \max(V_{\text{baseline}}, V_{\text{current}} \times 0.5)`}</Formula>

            <h4>Flink Checkpoint Recovery: Replay Idempotency</h4>
            <p>
              When a Flink worker crashes between periodic checkpoints, restarting from the last committed offset causes intermediate Kafka events to be processed a second time. Using Kafka transactional producers and idempotent Redis sorted set operations prevents count doubling.
            </p>
            <p>In this simplified single-partition example:</p>
            <FlowList
              items={[
                { title: "T=10:00", children: "Flink persists state checkpoint at Kafka offset 1000." },
                { title: "T=10:00 to 10:03", children: "The worker ingests events from offset 1001 to 1500." },
                { title: "T=10:03", children: "The worker process crashes before writing the next checkpoint." },
                { title: "Recovery", children: "Flink restarts the task from offset 1000, causing events 1001 to 1500 to be re-read." },
              ]}
            />
            <p>
              Replaying events can repeat downstream side effects that were emitted after the last completed checkpoint. Flink&apos;s restored state itself starts from the checkpoint boundary before replaying those records.
            </p>
            <FlowList
              items={[
                {
                  title: "Checkpointed State and Offsets",
                  children: "Flink stores source offsets together with operator state in the checkpoint snapshot, so recovery resumes from a consistent state boundary.",
                },
                {
                  title: "Exactly-Once Kafka Outputs",
                  children: "Flink can use Kafka transactions so downstream Kafka consumers observe committed results only after the checkpoint and transactional output are completed.",
                },
                {
                  title: "Idempotent Redis Materialization",
                  children: "Rankings in Redis are written using idempotent ZADD commands with explicit scores, so replaying an identical velocity calculation overwrites the score rather than incrementing. Kafka transactions do not make Redis itself transactional.",
                },
                {
                  title: "Managed State Recovery",
                  children: "Worker memory state restores exclusively from the RocksDB snapshot rather than re-reading Redis.",
                },
              ]}
            />

            <h4>Trend Suppression: Sensitive Content</h4>
            <p>
              During breaking tragedies or emergencies, raw velocity surges can surface sensitive, graphic, or exploitative topics to the top of public boards. Multi-stage automated filtering paired with editorial tooling ensures responsible contextualization.
            </p>
            <p>
              Breaking violent events or crises surge instantly in velocity, creating the risk that graphic or sensitive content trends inappropriately. The content moderation and crisis response pipeline applies these protection stages:
            </p>
            <FlowList
              items={[
                { title: "Automated Keyword Blocklist", children: "Explicit, violent, and hate terms are dropped before reaching scoring operators." },
                { title: "Sentiment and Acceleration Correlation", children: "Surges combining high negative sentiment with sensitive keywords trigger urgent human review." },
                { title: "Trust and Safety Control Panel", children: "On-call safety personnel can instantly suppress abusive tags across all regional boards." },
                { title: "Contextual Story Banners", children: "Rather than displaying a raw hashtag, platform curators replace the entry with a verified news headline and authoritative journalistic source link." },
              ]}
            />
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
            <h3>Interview Walkthrough</h3>
            <p>
              Structuring the discussion around velocity scoring, streaming window mechanics, and memory-bounded estimation keeps the interview focused on high-signal architectural trade-offs.
            </p>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip deep dive extensions unless interviewing for staff-level scope.</p>
                <ul className="minute-cut-list">
                  <li>Define trending as velocity and acceleration rather than raw mention volume over the past hour (5 min)</li>
                  <li>Diagram the Kafka ingestion, Flink sliding window aggregation, and Redis sorted set serving pipeline (6 min)</li>
                  <li>Quantify 500,000 events per second and 10 million unique topics per hour using Count-Min Sketch estimation (5 min)</li>
                  <li>Establish inline bot and spam filtering heuristics before topics enter velocity scoring sets (5 min)</li>
                  <li>Staff extension: Address hot partition rebalancing, checkpoint replay deduplication, and cross language entity merging (4 min)</li>
                </ul>
              </li>
              <li>
                Lead with velocity over volume because trending represents recent acceleration relative to historical baselines rather than total lifetime mention count.
              </li>
              <li>
                Ingest posts and events into <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link> using a routing key that spreads raw ingress load. Flink then keys state by region and canonical topic_id for normal topics, uses salted shards for detected hot topics, and relies on event-time windows and watermarks rather than Kafka partition ordering for cross-partition correctness.
              </li>
              <li>
                Compute windowed counts using principles from <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Stream Processing Basics</Link> with 5-minute sliding windows and 1-minute slide intervals to eliminate window boundary splitting.
              </li>
              <li>
                Incorporate a Count-Min Sketch with heavy-hitter promotion to bound Flink state memory when tracking 10 million unique topics per hour, reducing worker memory from 2 GB to 2.2 MB.
              </li>
              <li>
                Deploy multi-signal spam detection inline to suppress bot farms, SimHash near duplicate spam, and step function velocity spikes before ranking.
              </li>
              <li>
                Serve regional top-K boards with under 50 millisecond latency using <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">Redis Patterns for Interview Systems</Link> sorted sets and hash metadata. Keep shared regional responses publicly cacheable, but keep personalized results user scoped.
              </li>
              <li>
                Mitigate partition hotspots during viral events by sub-partitioning hot geographic keys and combining partial aggregations in a downstream Flink stage.
              </li>
              <li>
                Quantify stream capacity and storage bounds using <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">Back-of-the-Envelope Estimation</Link> to validate that 10 GB of daily snapshot storage fits comfortably on disk.
              </li>
              <li>
                Common pitfall: Ranking by lifetime total volume, which causes evergreen topics like music or sports teams to dominate permanently and prevents genuine breaking news from surfacing.
              </li>
            </ul>
          </section>

          <section>
            <h3>Related Problems and Concepts</h3>
            <p>
              Explore how real time stream aggregation, in-memory ranking, and distributed counter architectures connect across related system designs:
            </p>
            <ul>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">
                  Stream Processing Basics
                </Link>: Sliding vs tumbling windows, event time vs processing time, watermarks, and stateful stream joins.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">
                  Redis Patterns for Interview Systems
                </Link>: Sorted sets for real time leaderboards, hashes for topic metadata, and atomic script execution.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">
                  Kafka Architecture and Guarantees
                </Link>: Partitioning keys, consumer groups, log retention policies, and exactly-once transactional sinks.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">
                  Back-of-the-Envelope Estimation
                </Link>: Sizing memory footprints for 500,000 events per second and 10 million unique topics per hour.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">
                  System Design Interview Patterns
                </Link>: High-signal pacing, requirements scoping, and trade-off articulation in distributed systems.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/16-distributed-stream-processing" className="content-internal-link">
                  Distributed Stream Processing
                </Link>: Designing distributed stream engines with fault-tolerant checkpointing, state backends, and backpressure handling.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/32-distributed-message-broker" className="content-internal-link">
                  Distributed Message Broker
                </Link>: Log storage structures, segment indexing, replication protocols, and high throughput ingestion.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/42-like-count-high-profile" className="content-internal-link">
                  Like Count for High-Profile Posts
                </Link>: Handling high-concurrency counter updates, hot key mitigation, and write-behind reconciliation.
              </li>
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
            <h3>Exact Counting vs Count-Min Sketch</h3>
            <p>
              Evaluating trade-offs between memory efficiency and ranking precision, streaming engine architectures, personalization layers, and cross language deduplication determines the operational scalability of the trending platform.
            </p>
            <p>
              Tracking exact counts for 10 million distinct topics per hour exhausts worker memory, whereas an approximate sketch dramatically reduces memory at the cost of bounded overestimation error. A hybrid sketch-and-promote architecture balances both approaches.
            </p>
            <ContentTable
              headers={["Approach", "Memory and accuracy", "Operational implication"]}
              rows={[
                {
                  approach: "Exact Counting with Hash Maps",
                  memory: "Memory Complexity: O(N) where N represents unique topics per hour (10,000,000 topics). Storage Demand: approximately 2 GB of RAM per Flink worker node under the stated workload assumption.",
                  implication: "Unbounded cardinality spikes can trigger JVM garbage collection thrashing or OOM crashes.",
                },
                {
                  approach: "Count-Min Sketch (Approximate Frequency Estimation)",
                  memory: "Fixed Footprint: 200 KB for 4 hash functions and an array width of 2,000 slots, plus implementation overhead. Counts do not under-estimate true frequency, but additive overestimation depends on sketch width and traffic volume.",
                  implication: "Choose sketch width and depth from an explicit error budget rather than treating 200 KB as a universal accuracy setting.",
                },
              ]}
            />
            <p>The hybrid sketch-and-promote architecture works as follows:</p>
            <FlowList
              items={[
                { title: "Stream Ingestion", children: "All 10,000,000 topics increment the compact 200 KB Count-Min Sketch." },
                { title: "Promotion Threshold", children: "When a topic's estimated frequency crosses the heavy-hitter threshold, it becomes eligible for promotion to an exact tracking hash map." },
                { title: "Bounded State", children: "Only roughly 10,000 candidate topics are maintained in exact memory at a time, with a hard cap that evicts the lowest estimated candidates when necessary." },
                { title: "Leaderboard Precision", children: "Top-K ranking runs exclusively on promoted exact counters." },
                { title: "Memory Economy", children: "Core sketch plus candidate counters are approximately 2.2 MB before auxiliary lifecycle, SimHash, and metadata state, preserving the original design estimate of roughly 1,000-fold reduction." },
              ]}
            />
          </section>

          <section>
            <h3>Flink vs Spark Structured Streaming vs Kafka Streams</h3>
            <p>
              Selecting the appropriate stream processing engine requires balancing latency requirements, windowing capabilities, and state management complexity across the pipeline.
            </p>
            <ContentTable
              headers={["Feature", "Apache Flink", "Spark Structured Streaming", "Kafka Streams"]}
              rows={[
                {
                  feature: "Processing Model",
                  flink: "True streaming execution",
                  spark: "Micro-batch by default, while Continuous Processing is separate",
                  kafka: "True streaming execution",
                },
                {
                  feature: "Windowing Engine",
                  flink: "Rich sliding, session, and tumbling",
                  spark: "Event-time windows and watermarks",
                  kafka: "Event-time windows with grace periods",
                },
                {
                  feature: "Keyed State",
                  flink: "Managed keyed state with Embedded RocksDB option",
                  spark: "Stateful operators use state stores and checkpointing",
                  kafka: "Local RocksDB state stores with changelog topics",
                },
                {
                  feature: "Exactly-Once",
                  flink: "Checkpointed state consistency, where end-to-end depends on sink semantics",
                  spark: "Replayable sources, checkpointing, and idempotent or transactional sinks",
                  kafka: "exactly_once_v2 when configured for Kafka-native flows",
                },
                {
                  feature: "Latency",
                  flink: "Low latency, event-driven execution",
                  spark: "Workload and trigger dependent, where micro-batch can trade latency for throughput",
                  kafka: "Millisecond-scale event processing is possible for common topologies",
                },
                {
                  feature: "Best Suited For",
                  flink: "Complex event processing with large keyed state",
                  spark: "Unified SQL/data processing and existing Spark stack",
                  kafka: "Kafka-centric applications with local state and joins",
                },
              ]}
            />
            <p>
              <strong>Selection verdict:</strong> Apache Flink is a strong fit for trending topics because it combines event time windows, stateful streaming, and low latency execution with scalable keyed state.
            </p>
          </section>

          <section>
            <h3>Personalized Trends (Staff Extension)</h3>
            <p>
              Reordering trending topics for individual users risks introducing filter bubbles and complicates regional caching. Personalization should operate as an optional post scoring re-ranking phase applied to the top regional candidates rather than requiring an independent counting pipeline. This design keeps streaming state unified while allowing personalized blending based on user interest embeddings.
            </p>
            <p>
              Standard trending produces the top 20 topics for a geographic region, serving identical rankings to all users in that territory from Redis cache. The personalization layer blends broad regional news with individual user engagement history without fragmenting the underlying stream aggregation pipeline.
            </p>
            <FlowList
              items={[
                { title: "Profile Vectors", children: "Offline Spark jobs generate 64-dimensional user interest vectors daily." },
                { title: "Topic Embeddings", children: "Trending topics receive category vectors generated from entity analysis." },
                { title: "Real-Time Re-ranking", children: "Blend velocity with relevance using the formulas and example weights below." },
              ]}
            />
            <FormulaList
              items={[
                {
                  label: "Relevance",
                  formula: String.raw`\text{relevance} = \operatorname{cosine\_similarity}(\text{topic\_embedding}, \text{user\_interest\_embedding})`,
                },
                {
                  label: "Final score",
                  formula: String.raw`\text{final\_score} = (w_1 \times \text{velocity}) + (w_2 \times \text{relevance})`,
                  note: "Example weights: w1 = 0.0930769231, w2 = 2.0384615385.",
                },
              ]}
            />
            <p>A user follows #Technology and #ArtificialIntelligence:</p>
            <ContentTable
              headers={["Topic", "Velocity", "User relevance", "Blended score"]}
              rows={[
                { topic: "Global topic #WorldCup", velocity: "15.0", relevance: "0.1", score: "1.6" },
                { topic: "Niche topic #GPT5Release", velocity: "5.0", relevance: "0.9", score: "2.3" },
              ]}
            />
            <p>
              The personalized feed elevates #GPT5Release while retaining #WorldCup in view. Re-ranking evaluates only the top 50 regional candidates at query time, with a p99 target of under 10 ms.
            </p>
          </section>

          <section>
            <h3>Trend Category Auto-Classification</h3>
            <p>
              Categorizing topics into verticals such as Sports, Politics, and Entertainment enables vertical-specific trend filtering and enriches candidate ranking context without relying solely on manual taxonomy mapping.
            </p>
            <p>
              The automated topic categorization pipeline assigns broad taxonomy tags (Sports, Politics, Tech, Entertainment) to facilitate category-specific trend boards and provide context to downstream recommendation engines.
            </p>
            <FlowList
              items={[
                { title: "Named Entity Recognition (NER)", children: "Extract recognized proper nouns from post text, classifying \"Taylor Swift\" as a PERSON, for example." },
                { title: "Knowledge Graph Resolution", children: "Map extracted entities to Wikidata or knowledge graph nodes, classifying \"Taylor Swift\" as a Musician." },
                { title: "Lightweight Topic Modeling", children: "Run pre-trained embeddings or lightweight BERT classifiers across sample post clusters." },
                { title: "Curated Hashtag Taxonomy", children: "Direct keyword lookups for major recurring tags, mapping #WorldCup to Sports, for example." },
              ]}
            />
            <p>Topics with ambiguous or unclassified signals default to the generic <strong>Trending</strong> category.</p>
          </section>

          <section>
            <h3>Multi-Language Trend Merging</h3>
            <p>
              Global events spark concurrent discussions across multiple languages and distinct hashtags. Resolving different linguistic variants to a shared entity identifier prevents identical news stories from fragmenting attention and crowding regional leaderboards.
            </p>
            <p>A global event produces distinct language-specific hashtags:</p>
            <ul>
              <li>Spanish: <strong>#CopaDelMundo</strong></li>
              <li>English: <strong>#WorldCup</strong></li>
              <li>Japanese: <strong>#ワールドカップ</strong></li>
            </ul>
            <p>
              Without entity resolution, the identical sporting event occupies three distinct positions on a global or bilingual leaderboard, diluting engagement volume and crowding out other newsworthy topics.
            </p>
            <p>Cross-lingual trend entity merging resolves this in three stages:</p>
            <FlowList
              items={[
                { title: "Entity Dictionary", children: "An offline dictionary maps multilingual synonyms to a canonical entity ID (\"FIFA World Cup 2026\")." },
                { title: "Aggregation Key", children: "Flink partitions and counts by canonical entity_id rather than raw text." },
                { title: "Localized Display", children: "The serving layer displays the user's localized text variant while reporting the aggregated global volume (for example, displaying \"2.3M posts\")." },
              ]}
            />
          </section>
        </div>
      ),
    },
  ],
};
