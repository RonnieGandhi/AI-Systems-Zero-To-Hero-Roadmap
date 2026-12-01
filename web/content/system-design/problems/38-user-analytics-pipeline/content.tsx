import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Events / day", calculation: "Given (typical workload assumption)", value: "100 Billion" },
  { metric: "Events / sec", calculation: "100B / 86400 = ~1.157M/sec average. 1.2M/sec is the rounded design rate", value: "~1.2 Million" },
  { metric: "Avg event size", calculation: "Given (typical workload assumption)", value: "500 bytes" },
  { metric: "Ingestion throughput", calculation: "Derived", value: "600 MB/s" },
  { metric: "Storage / day (raw)", calculation: "100B x 500 bytes = 50 TB rounded. 1.2M/sec x 500 bytes = 51.84 TB/day", value: "50 TB planning figure" },
  { metric: "Storage / 90 days", calculation: "50 TB/day x 90 = 4.5 PB rounded. 51.84 TB/day x 90 = ~4.66 PB", value: "4.5 PB planning figure" },
  { metric: "Unique users tracked", calculation: "Derived", value: "1 Billion" },
];

const ftTableRows = [
  { "Concern": "Accepted event durability", "Solution": "Kafka replication factor of 3 with idempotent producers using acks=all and HTTP 204 only after Kafka append acknowledgment. Downstream consumers deduplicate by the tenant-scoped (site_id, event_id) pair" },
  { "Concern": "Flink failure", "Solution": "Asynchronous state checkpointing to S3 every 60 seconds with state recovery resuming from the latest checkpoint" },
  { "Concern": "ClickHouse failure", "Solution": "ReplicatedMergeTree tables deployed across multiple availability zones with automated replica failover" },
  { "Concern": "Client offline", "Solution": "Client SDK buffers unsent events in browser storage or app-local durable storage and flushes payloads after connectivity returns" },
  { "Concern": "Bot traffic", "Solution": "Filter known bot signatures at edge collectors, enforce token-bucket IP rate limits, and issue CAPTCHAs on burst patterns" },
  { "Concern": "Data skew", "Solution": "Partition Kafka topics by site_id for the baseline workload and use adaptive salting with a stable client hash for hot tenants. Partition ClickHouse primarily by time and use site_id in the sort key" }
];

const dbComparisonHeaders = ["Feature", "ClickHouse ⭐", "Druid", "BigQuery", "TimescaleDB"];
const dbComparisonRows = [
  { "Feature": "Query Speed", "ClickHouse ⭐": "Can be sub second for suitable filtered and aggregated queries", "Druid": "Can be sub second with pre-aggregation", "BigQuery": "Often seconds for analytical scans", "TimescaleDB": "Often seconds on large analytical scans" },
  { "Feature": "Ingestion Rate", "ClickHouse ⭐": "Can exceed 1M rows/sec depending on schema and hardware", "Druid": "Can exceed 1M rows/sec with suitable ingestion design", "BigQuery": "Managed streaming or batch ingestion with service and cost limits", "TimescaleDB": "Can reach high write rates with tuned schema and hardware" },
  { "Feature": "Storage Cost", "ClickHouse ⭐": "Low (extreme compression)", "Druid": "Moderate", "BigQuery": "High (pay-per-query scan)", "TimescaleDB": "Low" },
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

const flinkStreamProcessingCode = `// Apache Flink Stream Processing Aggregations
// Consumes enriched-events topic and writes low latency metrics to Redis

// 1. Active Users (1-minute tumbling processing time window for live freshness)
// Use an HLL-style sketch to keep state bounded for high cardinality tenants.
events
  .keyBy(event -> event.site_id)
  .window(TumblingProcessingTimeWindows.of(Time.minutes(1)))
  .aggregate(new HyperLogLogCounter())
  .addSink(new RedisCommandSink("SETEX active_users:{site_id} 120 {count}"));

// 2. Event Rate (10-second sliding processing time window with 1-second slide)
events
  .keyBy(event -> event.site_id)
  .window(SlidingProcessingTimeWindows.of(Time.seconds(10), Time.seconds(1)))
  .aggregate(new EventRateCounter())
  .addSink(new RedisTimeSeriesSink("TS.ADD events_per_sec:{site_id} {ts_ms} {count}"));

// 3. Top Pages in the Latest Completed Minute (event time)
events
  .assignTimestampsAndWatermarks(
    WatermarkStrategy.forBoundedOutOfOrderness(Duration.ofMinutes(5)))
  .filter(event -> "pageview".equals(event.type))
  .keyBy(event -> event.site_id + ":" + event.url)
  .window(TumblingEventTimeWindows.of(Time.minutes(1)))
  .allowedLateness(Time.minutes(5))
  .aggregate(new PageviewCounter())
  .addSink(new LatestWindowTopPagesSink("top_pages:{site_id}", "latest"));\n\n// The sink stages the completed window, trims it to the top 100 members, and\n// atomically replaces top_pages:{site_id} so the API exposes the latest window only.`;

const sparkEtlCode = `1. Read raw event Parquet partitions already landed in S3, partitioned by time and site bucket.
2. Reconstruct user sessions by grouping events by site_id and client_id, ordering events by timestamp, splitting sessions when inactivity exceeds 30 minutes, and calculating total session duration and page depth.
3. Compute funnel analysis aggregations by calculating retention steps across configured conversion journeys.
4. Materialize daily pre-aggregations by generating daily pageview rollups grouped by country and device type.
5. Execute archival compaction jobs that merge small hourly files into large 128 to 256 MB Parquet blocks in cold S3 storage.`;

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

const sessionStitchCode = `Session Definition: A sequence of user interactions within a site containing no inactivity gap greater than 30 minutes.

Flink Session Windowing:
1. Group incoming events by site_id and client_id using Flink session windows with a 30-minute inactivity gap.
2. Advance event time watermarks with a 5-minute bounded-out-of-orderness tolerance, then keep window state available for the separately configured allowed lateness.

Late Event Edge Case:
- Condition: Mobile events arriving after the watermark has advanced beyond the session window.
- Streaming impact: Events arriving within the configured 5-minute allowed-lateness period can update or merge an existing session. Events arriving after window state has been cleaned up may form a separate session or be routed to a late-event stream. In this scenario, late events beyond the allowed lateness are expected to cause approximately 1% real time session count inflation.
- Batch mitigation: Hourly Spark jobs re-stitch raw S3 events using true event timestamps to reconcile accurate historical session counts.`;

const beaconCode = `Problem: Client browsers often terminate or navigate away before asynchronous requests complete, causing lost exit events.

Delivery Mechanisms and Fallbacks:
1. Primary transport (navigator.sendBeacon): Queues an HTTP POST asynchronously without blocking page navigation. A successful return means the browser accepted the payload for transfer, not that the analytics server acknowledged it. Browser implementations also limit the queued payload size to roughly 64 KiB.
2. Page lifecycle guidance: Flush on visibilitychange when the document becomes hidden, with pagehide as a fallback, rather than relying on unload or beforeunload.
3. Fallback transport 1 (Pixel Tracking): Sends an HTTP GET request to /pixel.gif with encoded event parameters. It can work in some browser contexts but may be blocked by content blockers and privacy tooling.
4. Fallback transport 2 (Durable Client Buffer): The web SDK saves unconfirmed events in browser storage and the mobile SDK uses app-local durable storage. Buffered batches retry when the application becomes active and connectivity returns.
5. Tolerance threshold: Treat 2% to 5% event loss as an explicit product-level tolerance for this scenario rather than an industry-wide guarantee. Stronger requirements should use durable client queues, event IDs, and retry semantics.`;

const hyperloglogCode = `Problem: Counting distinct active users across 50,000 corporate websites in real time creates massive memory bottlenecks if tracking raw sets.

Flink + HyperLogLog (HLL) Solution:
1. Write: The Flink keyed window maintains an HLL-style sketch per site and one-minute bucket. Each client_id updates the sketch instead of materializing the full distinct-user set.
2. Read: The window aggregate emits an estimated distinct-user count to Redis as active_users:{site_id}, with a 120-second TTL so stale live metrics expire naturally.
3. Accuracy: HyperLogLog provides an approximate distinct count with a standard relative error of approximately 0.81% for the canonical configuration.
4. Memory efficiency: Each HyperLogLog sketch consumes at most about 12 KB regardless of cardinality.
5. Scale footprint: One active minute bucket for 50,000 customer websites multiplied by 12 KB yields roughly 600 MB before allocator and replication overhead. Retaining 60 minute buckets would require roughly 36 GB before overhead, so retention policy directly affects state sizing.

Alternative Redis-native implementation:
PFADD active_users:{site_id}:{minute} {client_id}
EXPIRE active_users:{site_id}:{minute} 120
PFCOUNT active_users:{site_id}:{minute}`;

const eventTimeCode = `Dashboard Query: SELECT COUNT(*) FROM events WHERE timestamp > NOW() - INTERVAL 1 HOUR

Case 1 (Processing Time): Count events at the moment they reach the ingestion collector.
- Advantage: Stable output because historical numbers never shift retroactively.
- Disadvantage: Inaccurate because delayed mobile events are attributed to the wrong time window.

Case 2 (Event Time): Count events using the client side recorded creation timestamp.
- Advantage: Provides more faithful historical attribution based on when the user action occurred, subject to timestamp quality, clock skew, duplicates, and the configured lateness policy.
- Disadvantage: Dynamic shifting occurs because metrics for the latest hour update as delayed events arrive.
- Operational convention: Display a 5-minute settling window warning in user interfaces indicating that current hour counts remain provisional until the configured 5-minute settling period has elapsed.`;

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
      timestamp,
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

const gdprCode = `GDPR, CCPA, and Erasure Compliance:
1. Consent and Opt-Out: Suppress client SDK telemetry collection where consent is the required legal basis until the applicable consent signal is granted.
2. Right to Erasure: Publish user deletion requests keyed by site_id and client_id to the dedicated deletion_requests Kafka topic so downstream storage and analytical consumers can apply the same erasure decision. Raw Kafka topics use bounded retention, so directly identifying fields should be minimized before publication or retained only for the documented short retention period.
3. Managing Immutable S3 Parquet Storage:
   - Challenge: Deleting a single client record directly in Parquet requires rewriting affected partition files.
   - Solution: Mark deleted identifiers in ClickHouse immediately so analytical queries exclude them, then run background S3 rewrite jobs on a cadence that satisfies the applicable erasure SLA. Weekly is an illustrative cadence, not a universal compliance requirement.

Tracking Alternatives:
1. First-Party Cookies: Set tracking identifiers strictly on the host domain, which remains durable within the browser but clears if the user switches browsers.
2. Server-Side Collection: Route analytics payloads through the customer origin server instead of direct browser endpoints, reducing client side ad-blocker suppression.
3. Privacy-First Aggregate Analytics: Record aggregate pageview counts without storing unique client fingerprints or IP addresses. This can reduce privacy exposure and may change consent obligations depending on jurisdiction and implementation, but it does not universally eliminate legal requirements.`;

const kafkaEventDesignYaml = `# Central Kafka Cluster Topic Topology and Consumer Groups
topics:
  raw_events:
    purpose: "Collector output following schema validation"
    partition_key: "site_id, or site_id + stable hash(client_id) for hot tenants"
    hot_tenant_strategy: "apply salting only to hot tenants, followed by a second-stage aggregation to restore site_id"
    partitions: 128
    retention_hours: 48
    replication_factor: 3
    min_insync_replicas: 2
  enriched_events:
    purpose: "Payloads enriched with GeoIP, user-agent parsing, bot filtering, and PII scrubbing"
    partition_key: "site_id, or site_id + stable hash(client_id) for hot tenants"
    hot_tenant_strategy: "apply salting only to hot tenants, followed by a second-stage aggregation to restore site_id"
    ordering_note: "Salting a hot tenant trades global per-site Kafka ordering for parallelism. Downstream aggregation restores the logical site_id result"
    partitions: 128
    retention_days: 7
    replication_factor: 3
    min_insync_replicas: 2
  session_events:
    purpose: "Optional Flink output for low latency sessionized events when streaming session views are required"
    partition_key: "client_id"
    identity_note: "Use resolved user_id only when an authenticated identity is available, and otherwise partition by client_id. Preserve site_id in the record for tenant isolation."
    partitions: 128
    retention_days: 7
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
    pipeline: "One-minute active users, events per second, and the latest completed top-page window written to Redis"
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
    pipeline: "Hourly session reconstruction, conversion funnels, and cohort retention"
    sink: "ClickHouse OLAP columnar storage"

pipeline_paths:
  synchronous_ingest: "Client SDK batch to collector validation to durable Kafka append, targeting HTTP 204 within 50 ms under normal load"
  asynchronous_processing: "Flink streaming and Spark batch pipelines materializing views without blocking ingest"
  dead_letter_queue: "raw-events-dlq receives unparseable messages. Monitor DLQ rate and oldest-message age independently of consumer lag"`;

const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "38-user-analytics-pipeline",
  quickCard: {
    kind: "hld",
    archetype: "A write-dominated firehose of 100 billion events/day. Kafka is the durable spine, with Flink for live counters and Spark plus ClickHouse for accurate reports.",
    decisions: [
      { choice: "Return HTTP 204 only after a durable Kafka append", why: "Idempotent producers use `acks=all` and replication factor 3. Retry duplicates are removed by tenant-scoped (`site_id`, `event_id`)." },
      { choice: "Lambda split of Flink to Redis and Spark to ClickHouse", why: "Flink gives one-minute counters. Session stitching and funnels are easier in Spark batch, at the cost of two pipelines to reconcile." },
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
  ],
  seniorDepth: {
    slug: "38-user-analytics-pipeline",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Collect events via client SDK batching, buffer into Kafka, run Flink for real time counters and Spark for warehouse batch jobs, and query aggregates through ClickHouse.",
      arch50: "Add Lambda vs Kappa trade-off, schema registry evolution, star schema in warehouse, ELT to data lake.",
      arch75: "Staff: 100B events/day ingestion, bot filtering, session reconstruction, and 4.5 PB retention economics."
    },
    preamble: {
      prompt: "Design a user analytics pipeline like Google Analytics. Track pageviews, clicks, and custom events from websites/apps, process them for real time dashboards and batch reporting.",
      clarifyingQuestions: [
        {
          question: "Event volume: what are the expected daily events and peak ingestion rates?",
          why: "100B events daily (~1.2M/sec) drives Kafka partition planning, edge collector horizontal scaling, and peak capacity headroom."
        },
        {
          question: "Real time vs batch latency requirements?",
          why: "Active user counts in 1-minute windows require Flink streaming, whereas daily executive reports tolerate hours of batch latency, leading to a Lambda architecture."
        },
        {
          question: "Query patterns: do clients require real time counters or ad hoc SQL exploratory queries?",
          why: "Use ClickHouse for OLAP aggregations, Redis for low latency live counters, and an S3 data lake for long term raw retention."
        },
        {
          question: "Privacy requirements: are PII fields present, and what are the retention and GDPR erasure rules?",
          why: "Directly influences schema normalization, hashing rules at ingestion, and partition key strategy for customer erasure requests."
        }
      ],
      inScope: [
        "Lambda vs Kappa architecture",
        "Event schema evolution",
        "Data warehouse star schema",
        "ETL vs ELT",
        "Data lake partitioning",
        "Capacity estimation with shown math"
      ],
      outOfScope: [
        "Detailed frontend/UI pixel implementation",
        "Org structure, staffing, and hiring plan"
      ],
      assumptions: [
        "100B events/day, 1.2M events/sec average, 600 MB/s ingestion",
        "1B unique users tracked via client_id cookie or another privacy-approved pseudonymous identifier",
        "90-day hot storage in ClickHouse, with a cold archive in S3 Parquet",
        "Client SDK batches events (max 20 per request, flush every 5s)"
      ]
    },
    probes: [
      {
        question: "Lambda vs Kappa architecture: which do you choose and why?",
        answer: "A Lambda architecture maintains a speed layer where Flink writes real time counters to Redis, paired with a batch layer where Spark reads raw S3 Parquet and produces historical ClickHouse rollups. This dual-pipeline approach increases implementation and reconciliation complexity. A Kappa architecture can use a single durable event log and one streaming computation path for both real time processing and replay. Lambda is preferable when heavy multi pass joins, session reconstruction, or batch reprocessing are materially easier in Spark than in the streaming path. The choice depends on workload shape and operational priorities.",
        level: "senior"
      },
      {
        question: "How do you evolve event schemas without breaking pipelines?",
        answer: "Event schemas are governed using Avro or Protocol Buffers in a Schema Registry. By default, pipelines enforce backward compatibility so that new consumers can process older data by adding optional fields with safe defaults. Forward compatibility allows older consumers to read newly published data when the schema rules support it. Continuous integration pipelines block breaking changes before deployment. If legacy data needs schema changes, Flink consumers upcast older payloads dynamically. Teams should not alter an existing field type in place. Instead, they introduce a new field and deprecate the legacy field. Identifiers such as site_id, event_id, client_id, session_id, and event_type form the stable core, while custom_props uses a key-value Map for domain specific extensibility, with primitive values normalized to strings before insertion.",
        level: "senior"
      },
      {
        question: "How do you model the data warehouse star schema?",
        answer: "The fact table stores atomic events containing site_id, session_id, client_id, event_id, event_type, url, timestamp, and custom_props. Surrounding dimension tables include dim_date, dim_page for URL categorization, dim_device derived from user-agent parsing, and dim_geo resolved from client IP addresses. Pre-aggregated tables accelerate routine reports, such as daily_pageviews tracking counts by site and date, and funnel_steps recording conversions per stage. ClickHouse MergeTree tables are primarily partitioned by month for lifecycle management and use site_id early in the ORDER BY key for tenant-scoped index pruning. The high cardinality site_id is kept out of the PARTITION BY clause to avoid creating a large number of tiny partitions. This star schema accelerates high concurrency business intelligence dashboards, while raw events remain in the S3 data lake for deep ad hoc analysis.",
        level: "senior"
      },
      {
        question: "ETL vs ELT: where should transformations execute?",
        answer: "In ETL, data is transformed before loading, where Spark cleans and enriches raw records, writes structured Parquet to S3, and loads the output into ClickHouse. This fits workloads where raw logs are malformed or sensitive personal data must be stripped prior to storage. In ELT, raw records load directly into storage, and transformations execute downstream using SQL or dbt models. This works well when schemas evolve rapidly and columnar engines execute SQL aggregations quickly. This analytics pipeline adopts a hybrid approach: edge collectors perform lightweight ETL to scrub PII and filter bot noise before appending to Kafka, Flink maintains live Redis counters, and Spark plus ClickHouse handle downstream batch transformations and historical rollups.",
        level: "staff"
      },
      {
        question: "How do you partition the data lake?",
        answer: "The S3 object storage path follows a structured partition scheme such as s3://events/raw/date=2026-06-30/hour=14/site_bucket=37/part-000.parquet, where site_bucket is derived as hash(site_id) modulo 256. Time and a bounded site bucket are used as physical partitions so the design avoids creating a partition per customer. site_id remains a column used for filtering and sorting. Target file sizes range between 128 MB and 256 MB to avoid the small-file overhead that degrades distributed query engines. Nightly Spark compaction jobs merge small hourly files into optimized Parquet blocks. Distributed query engines such as Athena and Spark prune unneeded time and bucket partitions during scans. To mitigate partition skew on massive enterprise websites, workloads can further salt ingestion keys by a stable hash of client_id while retaining site_id for tenant isolation.",
        level: "staff"
      },
      {
        question: "What breaks first at 10x event volume?",
        answer: "At 10 times volume, Kafka consumer lag spikes first on streaming jobs when hot site partitions overwhelm individual Flink task managers, followed by bottlenecked insert rates on single ClickHouse shards. To remediate this bottleneck, detect hot tenants and selectively salt their Kafka partition keys with a stable hash of client_id, then use a second-stage aggregation where the original site_id is required for the final metric. Scale Flink subtask parallelism across additional task slots and distribute ClickHouse tables across a multi-node cluster. If edge ingestion nears capacity limits, edge collectors return HTTP 503 with a Retry-After header, prompting client SDKs to buffer events locally in browser storage until capacity recovers.",
        level: "senior"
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
        description: "Deploys regional collectors with Kafka tiered storage, distributed ClickHouse clusters with automatic S3 storage lifecycle policies, edge bot-filtering pipelines, and automated GDPR erasure propagation keyed by client_id.",
        components: [
          "Regional collectors",
          "ClickHouse cluster",
          "S3 cold tier",
          "Bot filter",
          "GDPR delete pipeline"
        ],
        trigger: "Retention storage costs approach 4.5 PB while compliance mandates strict regional data residency."
      }
    ],
    operational: {
      slos: [
        {
          metric: "Collector ingest availability",
          target: "99.9%",
          rationale: "Client SDKs buffer events locally during transient disconnections, but prolonged outages risk client buffer evictions."
        },
        {
          metric: "Real time counter freshness",
          target: "< 60 sec",
          rationale: "Processing-time live counters use one-minute windows. Event-time views use a five-minute bounded-out-of-orderness tolerance and a separately configured allowed-lateness period."
        },
        {
          metric: "Batch report latency",
          target: "< 4 hours after midnight UTC",
          rationale: "Daily executive reports and cohort retention tables must finalize before business hours."
        },
        {
          metric: "ClickHouse query p99",
          target: "< 3 sec",
          rationale: "Interactive analytics exploration across 90 days of event history requires sub-3 second p99 latency."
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
          scenario: "Schema deployment breaking downstream deserializers",
          detection: "Spike in Kafka consumer deserialization exceptions across stream and batch consumer groups",
          mitigation: "Roll back the offending schema version in Schema Registry and ensure consumer decoders use backward-compatible readers with default property values."
        }
      ],
      costDrivers: [
        "S3 storage: 50 TB/day raw x 90 days = 4.5 PB",
        "Kafka: ~600 MB/s ingress throughput plus replicated storage for the retention window",
        "ClickHouse: compression ~10x but hot cluster RAM for merges"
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
            <li><strong>High Scale Ingestion</strong>: Sustain approximately 1.2 million incoming events per second as the average design rate, with additional peak headroom for bursty client traffic across millions of active client domains.</li>
            <li><strong>Low Ingestion Latency</strong>: Enriched events must reach the durable event log and data lake within 5 seconds of receipt. Real time dashboard freshness is governed separately by the streaming SLO, while hourly batch reporting follows its own latency target.</li>
            <li><strong>Low-Latency Queries</strong>: Set a product objective below 2 seconds at p99 for supported dashboard query patterns, with an operational SLO below 3 seconds at p99.</li>
            <li><strong>Petabyte Scale</strong>: Scale to process and index over 100 billion events daily, totaling approximately 4.5 petabytes of raw data over 90 days.</li>
            <li><strong>Tiered Retention</strong>: Retain high-fidelity raw event data for 90 days in hot storage and pre-aggregated rollups for 2 years in cold archives.</li>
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
          <CodeBlock language="text" code={`I/O and Bandwidth Derivations:
- Global Ingestion rate: 100,000,000,000 events / 86,400 sec = ~1,157,400 events/sec average.
- Network Bandwidth: 1.2M events/sec x 500 bytes = 600 MB/s network ingestion rate.
- Storage Calculations (Raw Events):
  - 600 MB/s x 86,400 sec = 51.84 TB raw logs per day.
  - 90-Day Raw Storage Footprint: 51.84 TB x 90 = ~4.66 Petabytes.`} />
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
            Client SDKs batch telemetry events locally and transmit them to stateless edge collectors. Kafka buffers the stream, an S3 lake writer persists the durable raw and enriched event archive, Flink handles low latency windowed metrics in Redis, Spark manages batch sessionization from S3, and ClickHouse powers interactive OLAP queries.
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
              The client SDK batches events locally before forwarding them over HTTP to minimize mobile radio wakeups and network overhead. Where consent or another legal basis is required, edge collectors apply that decision before enrichment or durable storage. Stateless collectors then parse, validate, and enrich the incoming JSON payload before publishing to Kafka.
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
              Apache Flink consumes the enriched event stream from Kafka, deduplicates the tenant-scoped (site_id, event_id) pair within a bounded retention horizon, and executes tumbling and sliding windows to maintain live counters. Processing-time windows are used for live freshness metrics, while event time windows with watermarks and allowed lateness are reserved for metrics where historical timestamp accuracy matters:
            </p>
            <CodeBlock language="text" code={flinkStreamProcessingCode} />
          </section>

          <section>
            <h3>3. Batch Processing and Session Stitching (Apache Spark)</h3>
            <p>
              Apache Spark pulls raw event partitions from S3 on scheduled hourly cadences, executing complex multi pass calculations that require broader temporal context:
            </p>
            <CodeBlock language="text" code={sparkEtlCode} />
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

          <section>
            <h3>Common Error Responses</h3>
            <p>
              Standardized error responses cover payload validation failures and queue throttling.
            </p>
            <CodeBlock language="json" code={commonApiErrors} />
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
            <CodeBlock language="text" code={sessionStitchCode} />
          </section>

          <section>
            <h3>2. Browser Exit Loss and Beacon Delivery</h3>
            <p>
              When a user abruptly closes a browser tab, pending asynchronous HTTP requests are often cancelled. The client SDK deploys background delivery methods and persistent local buffers to reduce telemetry loss during page lifecycle transitions:
            </p>
            <CodeBlock language="text" code={beaconCode} />
          </section>

          <section>
            <h3>3. High Scale Unique Counting with HyperLogLog</h3>
            <p>
              Maintaining exact distinct user sets in memory across tens of thousands of client websites creates severe memory bottlenecks. The system deploys Redis HyperLogLog for probabilistic cardinalities:
            </p>
            <CodeBlock language="text" code={hyperloglogCode} />
          </section>

          <section>
            <h3>4. Event Identity and Deduplication</h3>
            <p>
              The ingestion contract treats the tenant-scoped pair (<code>site_id</code>, <code>event_id</code>) as the stable idempotency key because the pipeline uses at least once delivery. Retries can therefore produce the same logical event more than once. Flink streaming aggregates the (site_id, event_id) pair within a bounded retention period before updating live counters, while batch jobs deduplicate immutable S3 events before producing historical rollups. The retention horizon must cover the expected retry and replay window. ClickHouse retains <code>site_id</code> and <code>event_id</code> in the fact schema so reconciliation jobs can identify duplicate records and audit lineage.
            </p>
          </section>

          <section>
            <h3>5. Late Arriving Event Windowing Accuracy</h3>
            <p>
              Balancing dashboard update immediacy against historical analytical precision requires clear delineation between processing time and event time:
            </p>
            <CodeBlock language="text" code={eventTimeCode} />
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
            <CodeBlock language="text" code={gdprCode} />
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
                  <li>Justify choosing event time over processing time, emphasizing how watermarks and allowed lateness bound event time completeness for funnel accuracy (4 min)</li>
                </ul>
              </li>
              <li>Separate the ingestion path from client SDK to Kafka from the analytical query path in ClickHouse, as they have opposing latency and optimization goals.</li>
              <li>Use <code>navigator.sendBeacon()</code> and client side local storage buffering to reduce page unload event loss when the browser tab closes.</li>
              <li>Apply a Lambda architecture with Redis as the speed layer for live counters and ClickHouse as the analytical engine for deep cohort and funnel queries.</li>
              <li>Stitch user sessions using Flink session windows per site_id and client_id with a 30-minute inactivity threshold, a bounded-out-of-orderness tolerance of 5 minutes, and a separately configured allowed-lateness policy.</li>
              <li>Choose event time over processing time for accuracy, displaying a 5-minute settling window banner so dashboard numbers avoid confusing dynamic shifts.</li>
              <li>Use HyperLogLog for unique visitor estimation, capping memory at 12 KB per customer site regardless of visitor cardinality while maintaining an error rate of roughly 0.81%.</li>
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
