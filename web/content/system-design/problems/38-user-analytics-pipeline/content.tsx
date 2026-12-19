import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FormulaList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Events / day", calculation: "Given (typical workload assumption)", value: "100 Billion" },
  { metric: "Events / sec", calculation: "100B / 86400 = ~1.157M/sec average. 1.2M/sec is the rounded design rate", value: "~1.2 Million" },
  { metric: "Peak events / sec", calculation: "Assumed 3x peak factor on 1.2M", value: "~3.6 Million" },
  { metric: "Avg event size", calculation: "Given (typical workload assumption)", value: "500 bytes" },
  { metric: "Ingestion throughput", calculation: "1.2M x 500 B (1.8 GB/s at the 3x peak)", value: "600 MB/s" },
  { metric: "Collector requests / sec", calculation: "SDK batches of ~10 events on average (max 20): 1.2M / 10", value: "~120K req/s (360K at peak)" },
  { metric: "Storage / day (raw)", calculation: "100B x 500 bytes = 50 TB rounded. 1.2M/sec x 500 bytes = 51.84 TB/day", value: "50 TB planning figure" },
  { metric: "Storage / 90 days (uncompressed)", calculation: "50 TB/day x 90 = 4.5 PB rounded. 51.84 TB/day x 90 = ~4.67 PB", value: "4.5 PB planning figure" },
  { metric: "S3 Parquet / 90 days", calculation: "4.5 PB / 5 (assumed columnar compression)", value: "~0.9 PB" },
  { metric: "ClickHouse hot tier / 90 days", calculation: "4.5 PB / 10 (assumed compression) x 2 replicas", value: "~450 TB per replica, ~900 TB total" },
  { metric: "Kafka retention (enriched_events, 3 days)", calculation: "600 MB/s x 259,200 s = ~155 TB, x3 replication", value: "~467 TB on brokers" },
  { metric: "Kafka per-partition rate", calculation: "600 MB/s / 128 partitions", value: "~4.7 MB/s average" },
  { metric: "Customer sites (tenants)", calculation: "Given", value: "50,000" },
  { metric: "Unique users tracked", calculation: "Derived", value: "1 Billion" },
];

const ftTableRows = [
  { "Concern": "Accepted event durability", "Solution": "Kafka replication factor of 3 with min.insync.replicas of 2, idempotent producers using acks=all, and HTTP 204 only after the append is acknowledged. Downstream consumers deduplicate by the tenant-scoped (site_id, event_id) pair" },
  { "Concern": "Overload at the collectors", "Solution": "Each collector bounds its in-flight Kafka appends and sheds above that bound with HTTP 503 and Retry-After, dropping low-value event types first. Client SDKs buffer and retry with jittered exponential backoff. Flink lag never reaches the collectors because Kafka absorbs it" },
  { "Concern": "Flink failure", "Solution": "Asynchronous state checkpointing to S3 every 60 seconds with recovery resuming from the latest checkpoint. Kafka retains 3 days of events, so the replay always fits and counters catch up in minutes" },
  { "Concern": "ClickHouse failure", "Solution": "ReplicatedMergeTree tables deployed across multiple availability zones with automated replica failover" },
  { "Concern": "Client offline", "Solution": "Client SDK buffers unsent events in browser storage or app-local durable storage and flushes payloads after connectivity returns" },
  { "Concern": "Bot traffic", "Solution": "Filter known bot signatures at edge collectors, enforce token-bucket IP rate limits, and issue CAPTCHAs on burst patterns" },
  { "Concern": "Data skew", "Solution": "Key Kafka topics by site_id and salt only hot tenants (a partition above 10 MB/s, about 20K events/s) into 8 sub-keys by a stable client hash, then merge in a second stage. Partition ClickHouse by month and use site_id first in the sort key" }
];

const dbComparisonHeaders = ["Feature", "ClickHouse ⭐", "Druid", "BigQuery", "TimescaleDB"];
const dbComparisonRows = [
  { "Feature": "Query Speed", "ClickHouse ⭐": "Can be sub second for suitable filtered and aggregated queries", "Druid": "Can be sub second with pre-aggregation", "BigQuery": "Often seconds for analytical scans", "TimescaleDB": "Often seconds on large analytical scans" },
  { "Feature": "Ingestion Rate", "ClickHouse ⭐": "Can exceed 1M rows/sec depending on schema and hardware", "Druid": "Can exceed 1M rows/sec with suitable ingestion design", "BigQuery": "Managed streaming or batch ingestion with service and cost limits", "TimescaleDB": "Can reach high write rates with tuned schema and hardware" },
  { "Feature": "Storage Cost", "ClickHouse ⭐": "Low (extreme compression)", "Druid": "Moderate", "BigQuery": "Moderate storage, with on-demand queries billed by bytes scanned", "TimescaleDB": "Low" },
  { "Feature": "Real time Lag", "ClickHouse ⭐": "Near real time, workload dependent", "Druid": "Near real time, workload dependent", "BigQuery": "Latency depends on ingestion and query mode", "TimescaleDB": "Near real time for suitable workloads" },
  { "Feature": "SQL Support", "ClickHouse ⭐": "Rich SQL dialect", "Druid": "SQL with engine-specific limitations", "BigQuery": "Standard SQL", "TimescaleDB": "PostgreSQL compatible" },
  { "Feature": "Operational Complexity", "ClickHouse ⭐": "Moderate, depending on topology", "Druid": "Higher operational complexity", "BigQuery": "Low infrastructure operations because it is managed", "TimescaleDB": "Lower operational complexity when PostgreSQL is familiar" }
];

const collectPayloadCode = `{
  "site_id": "site-123",
  "client_id": "anon-uuid",
  "session_id": "sess-uuid",
  "events": [
    {
      "event_id": "event-192a-001",
      "type": "pageview",
      "url": "/pricing",
      "timestamp_ms": 1710320000000,
      "referrer": "google.com"
    },
    {
      "event_id": "event-192a-002",
      "type": "click",
      "element": "#signup-btn",
      "timestamp_ms": 1710320005000
    },
    {
      "event_id": "event-192a-003",
      "type": "custom",
      "name": "video_play",
      "props": {
        "video_id": "v123"
      },
      "timestamp_ms": 1710320010000
    }
  ]
}`;

const flinkStreamProcessingCode = `// Apache Flink speed layer
// Consumes enriched_events and writes live metrics to Redis. All three counters use processing time,
// so a dashboard value is at most about a minute old and never waits for a watermark.
// Event-time correctness (late mobile events, sessions) comes from the batch layer.

// 1. Active Users (1-minute tumbling window)
// An HLL-style sketch keeps state bounded for high cardinality tenants.
events
  .keyBy(event -> event.site_id)
  .window(TumblingProcessingTimeWindows.of(Time.minutes(1)))
  .aggregate(new HyperLogLogCounter())
  .addSink(new RedisCommandSink("SETEX active_users:{site_id} 120 {count}"));

// 2. Event Rate (10-second window sliding every 1 second)
events
  .keyBy(event -> event.site_id)
  .window(SlidingProcessingTimeWindows.of(Time.seconds(10), Time.seconds(1)))
  .aggregate(new EventRateCounter())
  .addSink(new RedisTimeSeriesSink("TS.ADD events_per_sec:{site_id} {ts_ms} {count}"));

// 3. Top Pages in the latest completed minute (1-minute tumbling window)
events
  .filter(event -> "pageview".equals(event.type))
  .keyBy(event -> event.site_id + ":" + event.url)
  .window(TumblingProcessingTimeWindows.of(Time.minutes(1)))
  .aggregate(new PageviewCounter())
  .addSink(new LatestWindowTopPagesSink("top_pages:{site_id}", "latest"));

// The sink stages the completed window, trims it to the top 100 members, and
// atomically replaces top_pages:{site_id} so the API exposes the latest window only.`;

const sparkEtlSteps = [
  "Read raw event Parquet partitions from S3 for hours H-2 to H, partitioned by time and site bucket. Re-reading the previous 2 hours stitches sessions that cross an hour boundary (30-minute gap) and folds in late events.",
  "Deduplicate by (site_id, event_id).",
  "Reconstruct user sessions by grouping events by site_id and client_id, ordering by event timestamp, splitting sessions when inactivity exceeds 30 minutes, and calculating total session duration and page depth.",
  "Compute funnel and retention aggregations across configured conversion journeys.",
  "Materialize daily pre-aggregations, such as pageview rollups grouped by country and device type.",
  "Write the deduplicated events and the recomputed session rows into ClickHouse, replacing the affected hours.",
];

const clickhouseSchemaCode = `CREATE TABLE events (
    event_date    Date,
    site_id       String,
    session_id    String,
    client_id     String,
    event_id       String,
    event_type    LowCardinality(String),
    url           String,
    referrer      String,
    country       LowCardinality(String),
    device_type   LowCardinality(String),
    browser       LowCardinality(String),
    custom_props  Map(String, String),  -- primitive custom values normalized to strings
    timestamp     DateTime64(3)
) ENGINE = MergeTree()
PARTITION BY toYYYYMM(event_date)
ORDER BY (site_id, event_date, session_id, timestamp, event_id);`;

const analyticsApiInterface = `// Domain models for analytics ingestion and query APIs
// All event timestamps use Unix epoch milliseconds and represent client event time.

export interface AnalyticsEvent {
  event_id: string;
  user_id?: string;
  type: "pageview" | "click" | "custom" | (string & {});
  url?: string;
  element?: string;
  name?: string;
  props?: Record<string, string | number | boolean>;
  referrer?: string;
  timestamp_ms: number; // Unix epoch milliseconds representing client event time
}

export interface CollectBatchRequest {
  site_id: string;
  client_id: string;
  session_id: string;
  events: AnalyticsEvent[];
  idempotency_key?: string; // Optional request-level deduplication key for batch retries, scoped by site_id
}

export interface RealtimeMetrics {
  site_id: string;
  active_users: number; // HLL estimate, not an exact distinct count
  events_per_sec: number;
  top_pages: Array<{
    url: string;
    views: number;
  }>;
}

export interface ReportQueryFilter {
  site_id: string;
  metric: "pageviews" | "sessions" | "bounce_rate" | "conversions";
  from_date: string;
  to_date: string;
  group_by?: "country" | "device" | "browser" | "url";
}

export interface AnalyticsPipelineService {
  collectBatch(batch: CollectBatchRequest): Promise<void>;
  getRealtimeMetrics(siteId: string): Promise<RealtimeMetrics>;
  queryReport(filter: ReportQueryFilter): Promise<{ data: Record<string, string | number>[] }>;
}`;

const collectApiCode = `POST /collect HTTP/1.1
Host: analytics.example.com
Content-Type: application/json
Idempotency-Key: req-20260314-0001

{
  "site_id": "site-882",
  "client_id": "anon-uuid-2918",
  "session_id": "sess-uuid-9921",
  "events": [
    {
      "event_id": "event-192a-001",
      "type": "pageview",
      "url": "/pricing",
      "timestamp_ms": 1710320000000,
      "referrer": "google.com"
    }
  ]
}

HTTP/1.1 204 No Content`;

const queryApiCode = `GET /api/v1/analytics/site-882/realtime HTTP/1.1
Host: analytics.example.com

HTTP/1.1 200 OK
Content-Type: application/json

{
  "site_id": "site-882",
  "active_users": 1523,
  "events_per_sec": 342,
  "top_pages": [
    { "url": "/pricing", "views": 842 },
    { "url": "/docs", "views": 321 }
  ]
}

GET /api/v1/analytics/site-882/report?metric=pageviews&from=2026-03-01&to=2026-03-14&group_by=country HTTP/1.1
Host: analytics.example.com

HTTP/1.1 200 OK
Content-Type: application/json

{
  "data": [
    { "country": "US", "pageviews": 1523000 },
    { "country": "DE", "pageviews": 381000 }
  ]
}`;

const rawKafkaPayload = `{
  "event_id": "event-192a-3312",
  "site_id": "site-123",
  "session_id": "sess-abc",
  "client_id": "anon-xyz",
  "user_id": null,
  "event_type": "pageview",
  "url": "/pricing",
  "referrer": "google.com",
  "country": "US",
  "device": "mobile",
  "browser": "Chrome",
  "timestamp_ms": 1710320000000,
  "custom": {
    "plan": "pro",
    "source": "ad_campaign_123"
  }
}`;

const redisBufferYaml = `# Active users key: string counter with 120-second expiration
active_users:{site_id}:
  data_structure: "string"
  value: "HLL estimate for the latest completed one-minute window"
  ttl_seconds: 120

# Real time event velocity: rolling time-series window
events_per_sec:{site_id}:
  data_structure: "time-series"
  retention: "60 data points (1 per second)"

# Top URLs for the latest completed minute
top_pages:{site_id}:
  data_structure: "sorted-set"
  score: "pageview count in latest completed window"
  member: "page URL path"
  max_members: 100
  ttl_seconds: 120
  update: "stage completed window, trim to top 100, then atomically replace top_pages:{site_id}"`;

const hyperloglogRedisCode = `PFADD active_users:{site_id}:{minute} {client_id}
EXPIRE active_users:{site_id}:{minute} 120
PFCOUNT active_users:{site_id}:{minute}`;

const eventTimeQuery = `SELECT COUNT(*) FROM events WHERE timestamp > NOW() - INTERVAL 1 HOUR`;

const clickhouseFunnelSql = `-- Conversion Funnel Analysis across User Journeys
-- ClickHouse windowFunnel() evaluates multi step conversion chains in a vectorized scan
SELECT
  countIf(step >= 1) AS landing,
  countIf(step >= 2) AS signup,
  countIf(step >= 3) AS payment,
  countIf(step >= 4) AS purchase
FROM (
  SELECT
    site_id,
    client_id,
    windowFunnel(86400)(
      toDateTime(timestamp),
      url = '/landing',
      event_type = 'signup_complete',
      event_type = 'payment_added',
      event_type = 'purchase_complete'
    ) AS step
  FROM events
  WHERE site_id = {site_id:String}
    AND timestamp > now() - INTERVAL 7 DAY
  GROUP BY site_id, client_id
);
-- Query latency depends on filtering, grouping cardinality, data volume, and cluster resources`;

const kafkaEventDesignYaml = `# Central Kafka Cluster Topic Topology and Consumer Groups
topics:
  enriched_events:
    purpose: "Collector output after validation, consent, bot filtering, GeoIP, user-agent parsing and PII scrubbing. There is no separate raw topic, because the collector enriches before it publishes"
    partition_key: "site_id, or site_id + stable hash(client_id) for hot tenants"
    hot_tenant_strategy: "a tenant whose partition sustains more than 10 MB/s (about 20K events/s) is salted into 8 sub-keys, followed by a second-stage aggregation to restore site_id"
    ordering_note: "Salting a hot tenant trades global per-site Kafka ordering for parallelism. Downstream aggregation restores the logical site_id result"
    partitions: 128 # about 4.7 MB/s per partition on average
    retention_days: 3 # about 155 TB, about 467 TB with replication
    replication_factor: 3
    min_insync_replicas: 2
  session_events:
    purpose: "Optional Flink output for low latency sessionized events when streaming session views are required"
    partition_key: "client_id"
    identity_note: "Use resolved user_id only when an authenticated identity is available, and otherwise partition by client_id. Preserve site_id in the record for tenant isolation."
    partitions: 128
    retention_days: 3
    replication_factor: 3
    min_insync_replicas: 2
  deletion_requests:
    purpose: "Erasure requests keyed by tenant and client identifier"
    partition_key: "site_id + client_id"
    partitions: 32
    retention_days: 30
    replication_factor: 3
    min_insync_replicas: 2

producers:
  edge_collector:
    semantics: "Idempotent Kafka producer retries plus business-level deduplication by tenant-scoped event_id"
    payload_fields:
      - "event_id"
      - "site_id"
      - "user_id"
      - "event_type"
      - "properties"
      - "timestamp_ms"
      - "geo"
      - "device"
    acknowledgment: "all (acks=-1) with enable.idempotence=true and retries enabled"

consumer_groups:
  s3_lake_writer:
    pipeline: "Persist validated and enriched Kafka events to the S3 Parquet data lake"
    sink: "S3 Parquet landing"
  flink_realtime:
    pipeline: "One-minute active users, events per second, and the latest completed top-page window, all on processing time, written to Redis"
    sink: "Redis in memory cluster"
  alert_pipeline:
    pipeline: "Automated anomaly evaluation and threshold breach detection"
    sink: "Incident response systems including PagerDuty and Slack"
  erasure_pipeline:
    pipeline: "Apply deletion tombstones to ClickHouse and schedule S3 Parquet rewrites for affected identifiers"
    sink: "ClickHouse tombstones and S3 rewrite workflow"

batch_jobs:
  spark_reporting:
    input: "S3 Parquet landing"
    pipeline: "Hourly deduplication, session reconstruction, conversion funnels, and cohort retention"
    sink: "ClickHouse OLAP columnar storage"

pipeline_paths:
  synchronous_ingest: "Client SDK batch to collector validation to durable Kafka append, targeting HTTP 204 within 50 ms under normal load"
  asynchronous_processing: "Flink streaming and Spark batch pipelines materializing views without blocking ingest"
  dead_letter_queue: "events-dlq receives messages that fail schema validation. Monitor DLQ rate and oldest-message age independently of consumer lag"`;

export const content: ProblemContent = {
  slug: "38-user-analytics-pipeline",
  quickCard: {
    kind: "hld",
    archetype: "A write-dominated firehose of 100 billion events/day. Kafka is the durable spine, with Flink for live counters and Spark plus ClickHouse for accurate reports.",
    decisions: [
      { choice: "Return HTTP 204 only after a durable Kafka append", why: "Idempotent producers use `acks=all` and replication factor 3. Retry duplicates are removed by tenant-scoped (`site_id`, `event_id`)." },
      { choice: "Lambda split of Flink to Redis and Spark to ClickHouse", why: "Flink gives one-minute processing-time counters. Session stitching and funnels are easier in Spark batch, at the cost of two pipelines to reconcile." },
      { choice: "Kafka keyed by site_id, salting only hot tenants", why: "Salting with a stable `client_id` hash adds parallelism but gives up per-site ordering. A second-stage aggregation restores the site total." },
      { choice: "ClickHouse partitioned by month, ordered by site_id", why: "Keeping high-cardinality `site_id` out of `PARTITION BY` avoids tiny partitions while the sort key still prunes per tenant." },
      { choice: "HyperLogLog for active users", why: "About 12 KB per sketch at roughly 0.81% error, against unbounded memory for exact distinct sets." },
    ],
    numbers: [
      { label: "events per day", value: "100 Billion" },
      { label: "events per second, design rate", value: "~1.2 Million" },
      { label: "ingestion throughput", value: "600 MB/s" },
      { label: "raw storage over 90 days", value: "4.5 PB planning figure" },
    ],
    failures: [
      { what: "Flink fails and live counters flatline", fix: "Restart from the latest S3 checkpoint taken every 60 seconds, show a degraded data banner, and trust the batch layer for history." },
      { what: "Late mobile events inflate session counts", fix: "Session windows tolerate 5 minutes of out-of-orderness. Hourly Spark re-stitches raw S3 events by true event time." },
      { what: "A tab closes before the request completes", fix: "Flush with `sendBeacon` on `visibilitychange` and keep a durable client buffer. Accept 2% to 5% loss as a stated tolerance." },
    ],
    followUps: [
      "Would Kappa work here, or does session reconstruction justify Lambda?",
      "How do you honor a GDPR erasure request against immutable S3 Parquet files?",
      "How do you evolve the event schema without breaking consumers?",
    ],
  },
  category: "data-analytics",
  difficulty: "hard",
  companies: ["Google", "Mixpanel", "Amplitude", "Segment"],
  apiErrorDomains: ["queue"],
  relatedConcepts: [
    "20-stream-processing-basics",
    "18-kafka-architecture-and-guarantees",
    "01-back-of-the-envelope-estimation",
    "31-system-design-interview-patterns",
    "37-backpressure-and-load-shedding",
    "36-data-serialization-and-schema-evolution",
  ],
  seniorDepth: {
    slug: "38-user-analytics-pipeline",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Collect events through SDK batching and stateless collectors, append to Kafka before returning 204, run Flink for live counters in Redis and Spark for session and funnel batches, and serve reports from ClickHouse. Quote 100B events/day as about 1.2M/sec and 600 MB/s.",
      arch50: "Add the Lambda vs Kappa decision, deduplication by (site_id, event_id), HyperLogLog for active users at about 12 KB per sketch, hot tenant salting for any partition above 10 MB/s, and schema evolution through a registry.",
      arch75: "Staff: lake and ClickHouse layout with the sizing math (4.5 PB uncompressed, about 0.9 PB Parquet), GDPR erasure against immutable Parquet, collector shedding with 503 and Retry-After, and what breaks first at 10x."
    },
    preamble: {
      prompt: "Design a user analytics pipeline like Google Analytics. Websites and apps send pageviews, clicks and custom events, about 100 billion a day for 50,000 customer sites. Show live dashboards with sub-minute freshness and serve historical reports, funnels and retention over 90 days with a p99 under 3 seconds.",
      clarifyingQuestions: [
        {
          question: "How fresh must the dashboards be, and may live numbers differ slightly from the reports?",
          why: "A one-minute freshness target is met by a Flink speed layer on processing time. Allowing small differences from the reports (late mobile events, about 1% session inflation) is what makes the Lambda design acceptable, whereas exact live numbers would force event-time windows and a 5 minute wait."
        },
        {
          question: "How many events per second at peak, and how skewed is the biggest customer?",
          why: "100B events a day is about 1.2M/sec on average and about 3.6M/sec at a 3x peak. A single large tenant above about 20K events/sec saturates one Kafka partition, so skew decides the partition key and whether salting is needed."
        },
        {
          question: "Is losing 2% to 5% of events in the browser acceptable, and are duplicates?",
          why: "Browsers cannot guarantee delivery on tab close, so the SDK buffers and retries. Retries create duplicates, which the (site_id, event_id) key removes, and the stated tolerance decides how much client-side engineering is worth it."
        },
        {
          question: "What are the retention and erasure rules, and where must data stay?",
          why: "90 days of raw events set storage at about 4.5 PB uncompressed, and longer-lived daily rollups add comparatively little. Erasure requests against immutable Parquet and regional residency in the EU decide the identifiers we keep and the rewrite jobs we run."
        }
      ],
      inScope: [
        "Collector ingest with durable Kafka append before 204",
        "Lambda split: Flink live counters and Spark batch reconciliation",
        "Deduplication by (site_id, event_id) and event-time session stitching",
        "HyperLogLog active users and hot tenant partitioning",
        "S3 Parquet layout, ClickHouse schema and funnel queries",
        "Schema evolution, GDPR erasure and overload shedding"
      ],
      outOfScope: [
        "Frontend dashboard and SDK implementation details",
        "Attribution modelling and ad-platform integrations",
        "Machine-learning anomaly detection internals",
        "Org structure, staffing, and hiring plan"
      ],
      assumptions: [
        "100B events/day, about 1.2M events/sec average and about 3.6M/sec at a 3x peak, 500 bytes each, 600 MB/s of ingest",
        "50,000 customer sites and 1B tracked users, SDK batches of about 10 events (max 20, flushed every 5 seconds)",
        "90 days hot in ClickHouse (about 450 TB per replica at 10x compression) and S3 Parquet (about 0.9 PB at 5x), Kafka retention of 3 days",
        "5 minute out-of-order tolerance for sessions, 30 minute session gap, hourly Spark jobs starting 5 minutes after the hour"
      ]
    },
    probes: [
      {
        question: "When does the collector return 204, and what keeps an event from being lost or counted twice?",
        answer: "The collector validates the batch, applies consent and bot checks, enriches it and appends to Kafka with acks=all, idempotent producers, replication factor 3 and min.insync.replicas 2. Only after the append is acknowledged does it return 204, targeting 50 ms p99, so an accepted event survives the loss of one broker. If the append fails the collector returns 503 and the SDK retries, which creates duplicates, so every event carries an event_id and (site_id, event_id) is the dedupe key. Flink deduplicates inside a 10 minute horizon, about 720M keys or 36 GB of state, and Spark deduplicates for good before loading ClickHouse. The cost is at-least-once delivery, so a retry that lands after the horizon can double count in live counters until the batch layer corrects the hour.",
        level: "senior"
      },
      {
        question: "Lambda or Kappa for this pipeline?",
        answer: "I choose Lambda. Flink keeps approximate processing-time counters in Redis that are fresh within 60 seconds, and hourly Spark reads the S3 Parquet, deduplicates, stitches sessions by event time and loads ClickHouse. The price is two code paths that can disagree, for example the speed layer inflates session counts by about 1% when late mobile events split a session, and the batch layer overwrites those hours. Kappa would use one streaming job and replay the log, but Kafka keeps only 3 days, so a 90-day correction would read the S3 lake anyway, and multi-pass work such as 30-minute sessions and 7-day funnels is far cheaper as batch. I keep the shared logic small, mainly the schema and the dedupe key, so the two paths drift less, and I would revisit Kappa if one engine could write the corrected sessions itself.",
        level: "senior"
      },
      {
        question: "How do you count active users per site in real time across 1B users?",
        answer: "A Flink window per site and minute updates a HyperLogLog sketch with each client_id and emits the estimate to Redis as active_users with a 120 second TTL. A sketch is about 12 KB at a standard error near 0.81%, so 50,000 sites cost about 600 MB per minute bucket, and keeping 60 minutes would be about 36 GB before overhead. Exact sets would need 1B identifiers in memory, which is not feasible. Sketches merge by union, which also makes the second-stage merge for salted hot tenants correct. The limits are that a sketch cannot remove one user, so erasure only affects the batch tables, and the number is an estimate, which the API labels as such.",
        level: "senior"
      },
      {
        question: "One large customer sends 30% of your traffic. How do you partition Kafka and Flink?",
        answer: "I key by site_id so per-site windows stay local. With 128 partitions the average is 4.7 MB/s, but one big tenant can pass 10 MB/s, about 20K events/sec, which saturates one partition leader and one Flink subtask while the rest idle. I detect it from per-partition byte rates and salt only that tenant into 8 sub-keys using a stable hash of client_id, so one client's events still land in the same partition. A second stage re-keys by site_id and merges the partial counts and sketches. The cost is giving up per-site ordering and paying an extra shuffle, which is acceptable because the aggregates are commutative and sessions are keyed by client_id anyway. Salting everyone would lose ordering for no gain, and adding partitions later remaps every key.",
        level: "senior"
      },
      {
        question: "A user clicks Buy and closes the tab immediately. How do you keep that event?",
        answer: "The SDK sends the event with navigator.sendBeacon from a visibilitychange handler, with pagehide as a fallback, because unload handlers are unreliable. The beacon returning true only means the browser queued the payload, not that the server received it, and queued payloads are limited to about 64 KiB. So the SDK also writes unconfirmed events to local storage (SQLite on mobile) and retries on the next session, with batches of up to 20 events or 5 seconds. Each event has an event_id, so the retry cannot double count. Ad blockers and aggressive privacy tools still block some traffic, which is why we state a 2% to 5% loss tolerance and offer server-side collection through the customer origin for conversions that matter.",
        level: "senior"
      },
      {
        question: "How do you evolve the event schema without breaking Flink, Spark and ClickHouse?",
        answer: "Events use Avro or Protobuf in a schema registry with BACKWARD compatibility enforced in CI, so new consumers can read old data. Changes are limited to adding optional fields with defaults, and a type change means a new field and a deprecation of the old one. The stable core is site_id, event_id, client_id, session_id and event_type, with custom properties in a Map of string values. The collector validates against the registry and sends violations to events-dlq, so a bad producer cannot poison a pipeline that moves 1.2M events/sec. Alerts watch the DLQ rate and the oldest message age. If a bad version ships anyway, I roll it back in the registry, and consumers use readers that fill defaults for missing fields.",
        level: "staff"
      },
      {
        question: "How do you lay out the S3 lake and ClickHouse for 4.5 PB?",
        answer: "S3 paths are date, hour and a site bucket of hash(site_id) modulo 256, never a partition per site with 50,000 customers. One hour is about 2.16 TB raw, roughly 430 GB as Parquet at 5x, so a bucket-hour holds about 1.7 GB. The lake writer rolls files every 5 minutes at about 140 MB each, giving roughly 12 files per bucket-hour, and a nightly job merges stragglers from skewed buckets into 128 to 256 MB blocks. In ClickHouse I partition by month, order by site_id then date, session and timestamp so a tenant query prunes, and insert in large hourly batches to avoid too many small parts. About 450 TB per replica holds 90 days. The risk is a heavy tenant making one site bucket larger than the rest, which salting and per-bucket file sizes expose.",
        level: "staff"
      },
      {
        question: "How do you honor a GDPR erasure request against immutable Parquet and a 90-day ClickHouse table?",
        answer: "The request goes to a deletion_requests topic keyed by site_id and client_id. A consumer writes a tombstone into ClickHouse right away, and queries exclude tombstoned identifiers, so the user disappears from reports immediately. Parquet cannot be edited in place, so a rewrite job batches tombstones and rewrites the affected files. One client's events span up to 90 days x 24 hours, about 2,160 partition-hours inside one site bucket, so batching requests weekly rewrites each file once instead of once per request. A month is the usual response window, so weekly fits, and I keep the tombstone until the rewrite finishes. Kafka needs nothing because its 3-day retention expires, and the HyperLogLog counters expire in 2 minutes.",
        level: "staff"
      },
      {
        question: "What breaks first at 10x, about 12M events/sec and 6 GB/s?",
        answer: "The Kafka partitions break first. The average goes from 4.7 to about 47 MB/s per partition, so I move to roughly 512 partitions through a new topic and a cutover, because adding partitions in place remaps keys. Next the collectors hit their in-flight append cap when append latency rises, and they must shed instead of queue, returning 503 with Retry-After and dropping scroll events before conversions, as described in Backpressure and Load Shedding. SDK backoff with jitter prevents a retry storm. Flink lag is absorbed by 3 days of Kafka retention, and ClickHouse loads, now about 43B rows per hourly batch, become the slow path, so I scale shards and keep inserts large. Cost scales linearly, so I would also check which events deserve full fidelity.",
        level: "staff"
      }
    ],
    evolution: [
      {
        phase: "Phase 1: Collector, Kafka, and Batch Processing",
        description: "Client SDKs push events to stateless collector APIs, buffering payloads into Kafka for nightly Spark batch jobs that populate PostgreSQL reports without real time streaming, scaling comfortably to 1 billion events per day.",
        components: [
          "Collector API",
          "Kafka",
          "Nightly Spark",
          "PostgreSQL reports"
        ],
        trigger: "Product requirements demand real time active user counters and instantaneous trend detection."
      },
      {
        phase: "Phase 2: Lambda Architecture with Flink and Spark",
        description: "Introduces Apache Flink for one-minute windowed counters in Redis alongside Spark batch jobs writing Parquet files to S3 and populating ClickHouse. Enforces a Schema Registry and runs session reconstruction in the batch tier.",
        components: [
          "Flink speed layer",
          "Spark batch",
          "ClickHouse",
          "S3 data lake",
          "Schema registry"
        ],
        trigger: "Traffic scales to 100 billion events daily while PostgreSQL and pure batch jobs become too slow for interactive ad hoc queries."
      },
      {
        phase: "Phase 3: Hyperscale Multi-Region Analytics",
        description: "Deploys regional collectors with Kafka tiered storage, distributed ClickHouse clusters with automatic S3 storage lifecycle policies, edge bot-filtering pipelines, collector load shedding, and automated GDPR erasure propagation keyed by client_id.",
        components: [
          "Regional collectors",
          "ClickHouse cluster",
          "S3 cold tier",
          "Bot filter",
          "GDPR delete pipeline"
        ],
        trigger: "Retention storage costs approach 4.5 PB uncompressed while compliance mandates strict regional data residency."
      }
    ],
    operational: {
      slos: [
        {
          metric: "Collector ingest availability",
          target: "99.9% of requests answered with 204 or an explicit 503 shed",
          rationale: "SDKs buffer events locally through brief outages, but prolonged ones risk client buffer eviction, so silent timeouts count against the target while deliberate sheds do not."
        },
        {
          metric: "Real time counter freshness",
          target: "< 60 sec",
          rationale: "The live counters use one-minute processing-time windows, so a value is at most about a minute old. Event-time session views would trail by about 35 minutes (30 minute gap plus 5 minute tolerance), which is why they are batch only."
        },
        {
          metric: "Batch report latency",
          target: "< 4 hours after midnight UTC",
          rationale: "Daily executive reports and cohort retention tables must finalize before business hours, and hourly jobs start 5 minutes after the hour so late events have landed."
        },
        {
          metric: "ClickHouse query p99",
          target: "< 3 sec (internal objective 2 sec)",
          rationale: "Interactive exploration across 90 days of history needs sub-3 second p99, and the tighter 2 second objective leaves room before the SLO alert fires."
        }
      ],
      incidents: [
        {
          scenario: "Flink job failure leading to stale real time counters",
          detection: "Stream checkpoint failures accompanied by flatlined Redis active_users counters",
          mitigation: "Restart the Flink pipeline from the latest validated S3 checkpoint, display a degraded data banner in user interfaces, and rely on the batch layer for verified historical data."
        },
        {
          scenario: "Bot traffic inflating ingestion metrics tenfold",
          detection: "Abrupt event rate anomalies on isolated site_id partitions with near-zero session durations and abnormal bounce rates",
          mitigation: "Activate edge bot filtering rules, enforce token-bucket rate limits per client IP, and trigger CAPTCHA challenges on suspicious collector traffic."
        },
        {
          scenario: "Kafka append latency rises and collectors start shedding",
          detection: "p99 append latency above 50 ms, rising 503 rate with Retry-After, and the in-flight cap reached on several collectors",
          mitigation: "Let collectors shed low-value event types first, check broker and partition hot spots, salt any tenant above 10 MB/s, and confirm SDK backoff is jittered so retries do not synchronize."
        },
        {
          scenario: "Schema deployment breaking downstream deserializers",
          detection: "Spike in events-dlq rate and Kafka consumer deserialization exceptions across stream and batch consumer groups",
          mitigation: "Roll back the offending schema version in Schema Registry and ensure consumer decoders use backward-compatible readers with default property values."
        }
      ],
      costDrivers: [
        "S3 storage: about 4.5 PB uncompressed over 90 days, about 0.9 PB as Parquet at an assumed 5x compression",
        "Kafka: 600 MB/s ingress plus about 467 TB of replicated storage for 3 days of retention",
        "ClickHouse: about 450 TB per replica at an assumed 10x compression, plus cluster RAM for merges"
      ],
      multiRegion: "Regional collectors ingest events into local Kafka clusters. Approved aggregate metrics can reach global ClickHouse instances through cross region replication or federated queries, while raw European event data and restricted identifiers remain within European storage boundaries under applicable GDPR requirements."
    }
  },
  title: "Design a User Analytics Pipeline (like Google Analytics)",
  order: 38,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Clarify the event schema, data freshness targets, and reporting capabilities with your interviewer. The design requires client side event capture, high throughput ingestion, sessionization, and analytical dashboards for funnels and retention, confirming whether reporting requires real time streaming, batch processing, or both.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              In the room: ask whether they need per user funnels or only aggregate page views, because that distinction fundamentally changes storage engine selection and partition key strategy.
            </p>
          </div>
          <ul>
            <li><strong>Event tracking</strong>: Capture client side page views, link clicks, scroll events, and custom events across web and mobile platforms.</li>
            <li><strong>Real time dashboard</strong>: Display active current users, events per second, and top pages for the latest completed window with sub minute freshness.</li>
            <li><strong>Historical reports</strong>: Run analytical aggregations, such as pageviews over 30 days grouped by country or device category.</li>
            <li><strong>Funnel conversion</strong>: Trace multi step user conversion journeys, such as progressing from Landing Page to Registration and completing Check Out.</li>
            <li><strong>Cohort retention</strong>: Group users by registration cohorts to measure user retention curves over days, weeks, and months.</li>
            <li><strong>Custom dimensions</strong>: Allow developers to attach arbitrary key-value metadata to custom events.</li>
            <li><strong>Session management</strong>: Stitch independent event streams into discrete user sessions using a 30-minute inactivity threshold.</li>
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
            The ingestion tier must withstand sharp client traffic spikes without dropping accepted events while balancing near real time dashboard updates with petabyte-scale durability and cost efficiency.
          </p>
          <ul>
            <li><strong>High Scale Ingestion</strong>: Sustain approximately 1.2 million incoming events per second as the average design rate, with a 3x peak factor (about 3.6 million per second) for bursty client traffic across 50,000 customer sites and 1 billion tracked users.</li>
            <li><strong>Low Ingestion Latency</strong>: A collector returns HTTP 204 only after the Kafka append, targeting 50 ms p99 under normal load. Events reach the S3 lake within about 5 minutes, because the lake writer rolls files on a timer. Dashboard freshness and batch reporting have their own targets.</li>
            <li><strong>Low-Latency Queries</strong>: Set a product objective below 2 seconds at p99 for supported dashboard query patterns, with an operational SLO below 3 seconds at p99.</li>
            <li><strong>Petabyte Scale</strong>: Scale to process and index over 100 billion events daily, totaling approximately 4.5 petabytes of uncompressed data over 90 days (about 0.9 PB as Parquet).</li>
            <li><strong>Tiered Retention</strong>: Retain event data for 90 days in ClickHouse and the S3 lake, and pre-aggregated rollups for 2 years in cold archives. Kafka keeps only 3 days, which bounds replay.</li>
            <li><strong>At-Least-Once Delivery</strong>: Durably append accepted events before acknowledging HTTP clients. Duplicates are allowed by the delivery model and are removed from business aggregates using tenant-scoped (site_id, event_id) deduplication.</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <div className="stack-md">
          <p>
            With 100 billion events generated daily, sizing Kafka ingestion pipelines, network bandwidth, and columnar storage tiers is essential before designing the query layer:
          </p>
          <CapacityTable rows={capacityRows} />
          <h3>I/O and Bandwidth Derivations</h3>
          <FormulaList items={[
            { label: "Global ingestion rate", formula: String.raw`\frac{100{,}000{,}000{,}000\ \text{events}}{86{,}400\ \text{sec}} \approx 1{,}157{,}400\ \text{events/sec average}` },
            { label: "Network bandwidth", formula: String.raw`1.2\text{M events/sec} \times 500\ \text{bytes} = 600\ \text{MB/s network ingestion rate}` },
            { label: "Raw logs per day", formula: String.raw`600\ \text{MB/s} \times 86{,}400\ \text{sec} = 51.84\ \text{TB}` },
            { label: "90-day raw storage footprint", formula: String.raw`51.84\ \text{TB} \times 90 \approx 4.67\ \text{PB}`, note: "4.5 PB planning figure." },
            { label: "S3 Parquet at 5x", formula: String.raw`4.5\ \text{PB} \div 5 \approx 0.9\ \text{PB}` },
            { label: "ClickHouse at 10x", formula: String.raw`4.5\ \text{PB} \div 10 \approx 450\ \text{TB per replica}` },
            { label: "Kafka (enriched_events)", formula: String.raw`600\ \text{MB/s} \times 3\ \text{days} \times 86{,}400 \approx 155\ \text{TB}`, note: "3x replication = ~467 TB." },
          ]} />
          <p>Lake and OLAP sizes depend on compression, so both are stated assumptions.</p>
          <p><strong>Hot tenant:</strong> a partition carrying more than 10 MB/s (about 20K events/s, twice the 4.7 MB/s average) gets salted.</p>
        </div>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            Client SDKs batch telemetry events locally and transmit them to stateless edge collectors, which validate, filter and enrich them. Kafka buffers the stream, an S3 lake writer persists the durable event archive, Flink maintains low latency counters in Redis on processing time, Spark does the event-time work (deduplication, sessionization, funnels) from S3, and ClickHouse powers interactive OLAP queries. Fast and approximate on one path, slow and exact on the other, is the Lambda trade-off.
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
          <section>
            <h3>1. Edge Collector and Enrichment Architecture</h3>
            <p>
              Tracing data movement from client side beacon capture to columnar warehouse queries reveals critical optimizations in session stitching, memory bounds, and storage partitioning.
            </p>
            <p>
              The client SDK batches events locally before forwarding them over HTTP to minimize mobile radio wakeups and network overhead. Where consent or another legal basis is required, edge collectors apply that decision before enrichment or durable storage. Stateless collectors then parse, validate, and enrich the incoming JSON payload and publish the result to Kafka as the single enriched_events topic. The collector enriches before publishing, so the 204 path stays at one Kafka append, and the trade-off is that a GeoIP or parser bug cannot be corrected by replaying an unenriched topic.
            </p>
            <CodeBlock language="json" code={collectPayloadCode} />
            <ul>
              <li><strong>GeoIP Lookup</strong>: Resolve client IP addresses to geographic country and city using an in memory MaxMind database without blocking network I/O, then discard or minimize raw IP retention according to the privacy policy.</li>
              <li><strong>User-Agent Resolution</strong>: Parse client browser families, operating system versions, and device categories into structured LowCardinality fields.</li>
              <li><strong>Bot and Abuse Filtering</strong>: Match client fingerprints against known crawler signatures, enforce per-site quotas and per-IP rate limits, and reject suspicious traffic before event publication.</li>
            </ul>
          </section>

          <section>
            <h3>2. Real Time Processing (Apache Flink)</h3>
            <p>
              Apache Flink consumes the enriched event stream from Kafka, deduplicates the tenant-scoped (site_id, event_id) pair within a bounded retention horizon, and executes tumbling and sliding windows to maintain live counters. All three live counters use processing time so they never wait for a watermark. Event-time accuracy for late mobile events comes from the hourly Spark job, and event-time session windows are used only where a streaming session view is required:
            </p>
            <CodeBlock language="java" code={flinkStreamProcessingCode} />
          </section>

          <section>
            <h3>3. Batch Processing and Session Stitching (Apache Spark)</h3>
            <p>
              Apache Spark pulls event partitions from S3 on an hourly cadence and executes multi pass calculations that need broader temporal context. It also loads the deduplicated result into ClickHouse:
            </p>
            <p>The hourly job for hour H starts at H+5 minutes so events delayed up to the 5-minute tolerance have reached S3:</p>
            <ol>{sparkEtlSteps.map((step) => <li key={step}>{step}</li>)}</ol>
            <p><strong>Nightly:</strong> run compaction that merges small files into 128 to 256 MB Parquet blocks in S3.</p>
          </section>

          <section>
            <h3>4. ClickHouse OLAP Columnar Store</h3>
            <p>
              Row-oriented relational databases struggle when executing analytical aggregations across billions of records. ClickHouse stores data in columnar format with extreme data compression using the MergeTree engine:
            </p>
            <CodeBlock language="sql" code={clickhouseSchemaCode} />
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              A distributed event log decouples stateless ingestion collectors from downstream stream processors and storage sinks. It buffers traffic surges while preserving order for records that share the configured Kafka key. Selective hot tenant salting trades global tenant ordering for additional parallelism when necessary. A second-stage aggregation restores the logical site_id metric.
            </p>
            <CodeBlock language="yaml" code={kafkaEventDesignYaml} />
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
            <h3>Service Contract and Data Types</h3>
            <p>
              The analytics API separates high throughput ingestion from low latency querying, ensuring write traffic does not compete with interactive report generation.
            </p>
            <p>
              Strong domain types define the batch collection request, real time metrics payload, and report query filter:
            </p>
            <CodeBlock language="typescript" code={analyticsApiInterface} />
          </section>

          <section>
            <h3>1. Collect Events (Ingestion API)</h3>
            <p>
              The edge ingestion endpoint accepts batched client events and returns HTTP 204 No Content after durable Kafka append for seamless browser beacon integration.
            </p>
            <CodeBlock language="http" code={collectApiCode} />
          </section>

          <section>
            <h3>2. Query Real-Time and Historical Reports</h3>
            <p>
              Query interfaces power interactive user analytics dashboards across active visitor metrics and historical dimensional rollups.
            </p>
            <CodeBlock language="http" code={queryApiCode} />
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
            <h3>Raw Enriched Event Schema (Kafka and S3 Parquet)</h3>
            <p>
              Analytics data structures are split across an immutable event log in S3 Parquet, in memory cache structures in Redis, and a columnar ClickHouse schema partitioned primarily by time.
            </p>
            <p>
              Enriched event payload containing core tracking identifiers, including the tenant-scoped event identity (site_id, event_id), normalized device and geographic dimensions, and arbitrary custom properties. The edge timestamp_ms value is converted to ClickHouse DateTime64(3).
            </p>
            <CodeBlock language="json" code={rawKafkaPayload} />
          </section>

          <section>
            <h3>Redis Real-Time Cache Topology</h3>
            <p>
              In-memory data structures supporting sub second dashboard telemetry, separating atomic counters, time-series velocity, and sorted URL leaderboards:
            </p>
            <CodeBlock language="yaml" code={redisBufferYaml} />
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
          <section>
            <h3>Failure Matrix</h3>
            <p>
              High volume analytics pipelines must preserve event continuity across network drops, stream worker crashes, and skewed customer workloads. The failure matrix covers durability, stream recovery, client reliability, abuse control, and partition skew.
            </p>
            <ContentTable
              headers={["Ingestion Component", "System Failure Solution"]}
              rows={ftTableRows}
            />
          </section>

          <section>
            <h3>1. Real Time Session Stitching and Watermarks</h3>
            <p>
              Out-of-order events from mobile devices and spotty networks make it difficult to determine when a user session concludes. The pipeline coordinates Flink session windows with event time, watermarks, and an explicit allowed-lateness policy.
            </p>
            <p><strong>Session Definition:</strong> A sequence of user interactions within a site containing no inactivity gap greater than 30 minutes.</p>
            <ol>
              <li>Group incoming events by <code>site_id</code> and <code>client_id</code> using Flink session windows with a 30-minute inactivity gap.</li>
              <li>Advance event time watermarks with a 5-minute bounded-out-of-orderness tolerance, then keep window state available for the separately configured allowed lateness. A session closes only after its 30-minute gap plus the 5-minute tolerance, so the streaming session output trails by about 35 minutes. That is why live dashboards show active users and rates, and session metrics come from the hourly batch.</li>
            </ol>
            <h4>Late Event Edge Case</h4>
            <ul>
              <li><strong>Condition</strong>: Mobile events arriving after the watermark has advanced beyond the session window.</li>
              <li><strong>Streaming impact</strong>: Events arriving within the configured 5-minute allowed-lateness period can update or merge an existing session. Events arriving after window state has been cleaned up may form a separate session or be routed to a late-event stream. In this scenario we assume late events beyond the allowed lateness inflate real time session counts by about 1%.</li>
              <li><strong>Batch mitigation</strong>: Hourly Spark jobs re-stitch raw S3 events using true event timestamps to reconcile accurate historical session counts.</li>
            </ul>
          </section>

          <section>
            <h3>2. Browser Exit Loss and Beacon Delivery</h3>
            <p>
              When a user abruptly closes a browser tab, pending asynchronous HTTP requests are often cancelled. The client SDK deploys background delivery methods and persistent local buffers to reduce telemetry loss during page lifecycle transitions:
            </p>
            <ol>
              <li><strong>Primary transport (<code>navigator.sendBeacon</code>)</strong>: Queues an HTTP POST asynchronously without blocking page navigation. A successful return means the browser accepted the payload for transfer, not that the analytics server acknowledged it. Browser implementations also limit the queued payload size to roughly 64 KiB.</li>
              <li><strong>Page lifecycle guidance</strong>: Flush on <code>visibilitychange</code> when the document becomes hidden, with <code>pagehide</code> as a fallback, rather than relying on <code>unload</code> or <code>beforeunload</code>.</li>
              <li><strong>Fallback transport 1 (Pixel Tracking)</strong>: Sends an HTTP GET request to <code>/pixel.gif</code> with encoded event parameters. It can work in some browser contexts but may be blocked by content blockers and privacy tooling.</li>
              <li><strong>Fallback transport 2 (Durable Client Buffer)</strong>: The web SDK saves unconfirmed events in browser storage and the mobile SDK uses app-local durable storage. Buffered batches retry when the application becomes active and connectivity returns.</li>
              <li><strong>Tolerance threshold</strong>: Treat 2% to 5% event loss as an explicit product-level tolerance for this scenario rather than an industry-wide guarantee. Stronger requirements should use durable client queues, event IDs, and retry semantics.</li>
            </ol>
          </section>

          <section>
            <h3>3. High Scale Unique Counting with HyperLogLog</h3>
            <p>
              Maintaining exact distinct user sets in memory across tens of thousands of client websites creates severe memory bottlenecks. The system deploys Redis HyperLogLog for probabilistic cardinalities:
            </p>
            <p>Counting distinct active users across 50,000 corporate websites in real time creates massive memory bottlenecks if tracking raw sets. Flink + HyperLogLog (HLL) solves this as follows:</p>
            <ol>
              <li><strong>Write</strong>: The Flink keyed window maintains an HLL-style sketch per site and one-minute bucket. Each <code>client_id</code> updates the sketch instead of materializing the full distinct-user set.</li>
              <li><strong>Read</strong>: The window aggregate emits an estimated distinct-user count to Redis as <code>active_users:{"{site_id}"}</code>, with a 120-second TTL so stale live metrics expire naturally.</li>
              <li><strong>Accuracy</strong>: HyperLogLog provides an approximate distinct count with a standard relative error of approximately 0.81% for the canonical configuration.</li>
              <li><strong>Memory efficiency</strong>: A dense HyperLogLog sketch (the Redis form) consumes at most about 12 KB regardless of cardinality, and sketches from different workers or minutes can be merged.</li>
            </ol>
            <FormulaList items={[
              { label: "One active minute bucket", formula: String.raw`50{,}000\ \text{sites} \times 12\ \text{KB} \approx 600\ \text{MB}`, note: "Before allocator and replication overhead." },
              { label: "Retaining 60 minute buckets", formula: String.raw`60 \times 600\ \text{MB} \approx 36\ \text{GB}`, note: "Before overhead. Retention policy directly affects state sizing." },
            ]} />
            <p>Alternative Redis-native implementation:</p>
            <CodeBlock language="bash" code={hyperloglogRedisCode} />
          </section>

          <section>
            <h3>4. Event Identity and Deduplication</h3>
            <p>
              The ingestion contract treats the tenant-scoped pair (<code>site_id</code>, <code>event_id</code>) as the stable idempotency key because the pipeline uses at least once delivery. Retries can therefore produce the same logical event more than once. Flink streaming aggregates the (site_id, event_id) pair within a bounded retention period before updating live counters (a 10 minute horizon is about 720M keys, roughly 36 GB of RocksDB state with TTL at an assumed 50 bytes per key), while batch jobs deduplicate immutable S3 events before producing historical rollups. The retention horizon must cover the expected retry and replay window. ClickHouse retains <code>site_id</code> and <code>event_id</code> in the fact schema so reconciliation jobs can identify duplicate records and audit lineage.
            </p>
          </section>

          <section>
            <h3>5. Overload and Backpressure</h3>
            <p>
              Collectors face the public internet, so they cannot ask browsers to slow down. The pressure points are the Kafka append, which has a 50 ms p99 target, and everything behind Kafka. Flink or ClickHouse falling behind never reaches the collectors, because Kafka absorbs it as consumer lag within its 3 day retention. Only a slow append blocks the 204. Each collector therefore caps its in-flight appends and returns HTTP 503 with Retry-After above the cap, dropping low-value event types such as scroll before pageviews and conversions. SDKs retry with jittered exponential backoff and keep their local buffer. This follows <Link prefetch={false} href="/system-design/core-concepts/37-backpressure-and-load-shedding" className="content-internal-link">Backpressure and Load Shedding</Link>, where bounded queues and priority shedding sit at the edge and pull-based consumers set their own pace inside.
            </p>
          </section>

          <section>
            <h3>6. Late Arriving Event Windowing Accuracy</h3>
            <p>
              Balancing dashboard update immediacy against historical analytical precision requires clear delineation between processing time and event time:
            </p>
            <p>Dashboard query:</p>
            <CodeBlock language="sql" code={eventTimeQuery} />
            <ContentTable
              headers={["Time model", "Advantage", "Disadvantage"]}
              rows={[
                {
                  "Time model": "Processing Time: Count events at the moment they reach the ingestion collector.",
                  Advantage: "Stable output because historical numbers never shift retroactively. The Flink speed layer uses this model so live counters stay fresh.",
                  Disadvantage: "Inaccurate because delayed mobile events are attributed to the wrong time window.",
                },
                {
                  "Time model": "Event Time: Count events using the client side recorded creation timestamp.",
                  Advantage: "Provides more faithful historical attribution based on when the user action occurred, subject to timestamp quality, clock skew, duplicates, and the configured lateness policy.",
                  Disadvantage: "Dynamic shifting occurs because metrics for the latest hour update as delayed events arrive.",
                },
              ]}
            />
            <p><strong>Operational convention:</strong> The batch layer uses event time. The hourly job starts 5 minutes after the hour, and historical reports show the current and previous hour as provisional because later runs can still fold in late events.</p>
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
            <h3>1. GDPR Right to Erasure and De-identification</h3>
            <p>
              Enterprise analytics architectures must address privacy compliance, long term retention economics, and practical interview execution.
            </p>
            <p>
              Privacy regulations require systems to erase individual user histories upon request, presenting significant challenges for append only columnar files stored in S3:
            </p>
            <h4>GDPR, CCPA, and Erasure Compliance</h4>
            <ol>
              <li><strong>Consent and Opt-Out</strong>: Suppress client SDK telemetry collection where consent is the required legal basis until the applicable consent signal is granted.</li>
              <li><strong>Right to Erasure</strong>: Publish user deletion requests keyed by <code>site_id</code> and <code>client_id</code> to the dedicated <code>deletion_requests</code> Kafka topic so downstream storage and analytical consumers can apply the same erasure decision. Raw Kafka topics use bounded retention, so directly identifying fields should be minimized before publication or retained only for the documented short retention period.</li>
              <li><strong>Managing Immutable S3 Parquet Storage</strong>: Deleting a single client record directly in Parquet requires rewriting affected partition files. Mark deleted identifiers in ClickHouse immediately so analytical queries exclude them, then run background S3 rewrite jobs on a cadence that satisfies the applicable erasure SLA. Weekly is an illustrative cadence, not a universal compliance requirement.</li>
            </ol>
            <h4>Tracking Alternatives</h4>
            <ol>
              <li><strong>First-Party Cookies</strong>: Set tracking identifiers strictly on the host domain, which remains durable within the browser but clears if the user switches browsers.</li>
              <li><strong>Server-Side Collection</strong>: Route analytics payloads through the customer origin server instead of direct browser endpoints, reducing client side ad-blocker suppression.</li>
              <li><strong>Privacy-First Aggregate Analytics</strong>: Record aggregate pageview counts without storing unique client fingerprints or IP addresses. This can reduce privacy exposure and may change consent obligations depending on jurisdiction and implementation, but it does not universally eliminate legal requirements.</li>
            </ol>
          </section>

          <section>
            <h3>Related Problems and Concepts</h3>
            <p>
              Real time stream processing, sliding window aggregations, and top trending algorithms share architectures with{" "}
              <Link prefetch={false} href="/system-design/problems/43-trending-topics" className="content-internal-link">
                Trending Topics
              </Link>
              ,{" "}
              <Link prefetch={false} href="/system-design/problems/14-top-k-rankings" className="content-internal-link">
                Top-K Rankings
              </Link>
              , and{" "}
              <Link prefetch={false} href="/system-design/problems/42-like-count-high-profile" className="content-internal-link">
                Like Count (High-Profile)
              </Link>
              . Foundational stream mechanics connect directly to{" "}
              <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">
                Stream Processing Basics
              </Link>
              ,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">
                Kafka Architecture and Guarantees
              </Link>
              ,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">
                Back-of-the-Envelope Estimation
              </Link>
              , and{" "}
              <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">
                System Design Interview Patterns
              </Link>
              .
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <p>
              Structuring the discussion during a 45 minute architectural interview:
            </p>
            <ul>
              <li>
                <strong>25 minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip deep multi region and staff-level compaction mechanics unless requested.</p>
                <ul className="minute-cut-list">
                  <li>Separate ingest from query paths clearly on the whiteboard (5 min)</li>
                  <li>Cover client reliability including beacon delivery, local buffering, and batching to reduce event loss during page unloads (6 min)</li>
                  <li>Detail the Lambda architecture with a Flink speed tier for real time counters and a Spark batch tier for reconciliation (5 min)</li>
                  <li>Explain session stitching using Flink session windows and identity resolution across anonymous client IDs within each site (5 min)</li>
                  <li>Justify processing time for live counters and event time for the batch layer, emphasizing how watermarks and allowed lateness bound completeness for funnel accuracy (4 min)</li>
                </ul>
              </li>
              <li>Separate the ingestion path from client SDK to Kafka from the analytical query path in ClickHouse, as they have opposing latency and optimization goals.</li>
              <li>Use <code>navigator.sendBeacon()</code> and client side local storage buffering to reduce page unload event loss when the browser tab closes.</li>
              <li>Apply a Lambda architecture with Redis as the speed layer for live counters and ClickHouse as the analytical engine for deep cohort and funnel queries.</li>
              <li>Stitch user sessions using Flink session windows per site_id and client_id with a 30-minute inactivity threshold, a bounded-out-of-orderness tolerance of 5 minutes, and a separately configured allowed-lateness policy.</li>
              <li>Use processing time in the speed layer for freshness and event time in the batch layer for accuracy, and mark the current and previous hour as provisional so dashboard numbers do not shift unexpectedly.</li>
              <li>Use HyperLogLog for unique visitor estimation, capping memory at about 12 KB per sketch (one per site per minute) regardless of visitor cardinality while maintaining an error rate of roughly 0.81%.</li>
              <li>Plan GDPR erasure by scrubbing personal identifiers at ingest and issuing tombstone markers rather than executing destructive row deletes on immutable S3 Parquet files.</li>
              <li>Avoid the common pitfall of counting raw pageview events as unique users without deduplication, which can materially inflate daily active user metrics, with the impact depending on traffic and deduplication behavior.</li>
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
            <h3>1. Columnar OLAP Database Analysis</h3>
            <p>
              Key architectural trade-offs evaluate columnar storage efficiency, real time vs batch reconciliation, and multi step conversion funnel calculations.
            </p>
            <p>
              Comparing analytical storage engines across query latency, ingestion throughput, compression efficiency, and operational overhead:
            </p>
            <ContentTable
              headers={dbComparisonHeaders}
              rows={dbComparisonRows}
            />
          </section>

          <section>
            <h3>2. Conversion Funnel Query Optimization</h3>
            <p>
              Evaluating multi step conversion funnels across billions of events requires vectorized analytical engines rather than iterative self-joins. We leverage ClickHouse windowFunnel functions:
            </p>
            <CodeBlock language="sql" code={clickhouseFunnelSql} />
          </section>
        </div>
      ),
    },
  ],
};
