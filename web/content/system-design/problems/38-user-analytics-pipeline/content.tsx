import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Events / day", calculation: "Given (typical workload assumption)", value: "100 Billion" },
  { metric: "Events / sec", calculation: "From Events / day ÷ 86400 (+ peak factor in value)", value: "~1.2 Million" },
  { metric: "Avg event size", calculation: "Given (typical workload assumption)", value: "500 bytes" },
  { metric: "Ingestion throughput", calculation: "Derived", value: "600 MB/s" },
  { metric: "Storage / day (raw)", calculation: "Derived from upstream throughput × size", value: "50 TB" },
  { metric: "Storage / 90 days", calculation: "Derived", value: "4.5 PB" },
  { metric: "Unique users tracked", calculation: "Derived", value: "1 Billion" },
];

const ftTableRows = [
  { "Concern": "Event loss", "Solution": "Kafka RF=3; collector returns 204 only after Kafka ACK" },
  { "Concern": "Flink failure", "Solution": "Flink checkpointing to S3 every 60s; resume from checkpoint" },
  { "Concern": "ClickHouse failure", "Solution": "Replicated tables (ReplicatedMergeTree); multi-AZ" },
  { "Concern": "Client offline", "Solution": "SDK buffers events in localStorage; sends on reconnect" },
  { "Concern": "Bot traffic", "Solution": "Filter known bots; rate limit per IP; CAPTCHA for suspicious patterns" },
  { "Concern": "Data skew", "Solution": "Partition Kafka by site_id; ClickHouse partitioned by date + site" }
];

const dbComparisonHeaders = ["Feature", "ClickHouse ⭐", "Druid", "BigQuery", "TimescaleDB"];
const dbComparisonRows = [
  { "Feature": "Query Speed", "ClickHouse ⭐": "Sub-second on billions of rows", "Druid": "Sub-second (pre-aggregated)", "BigQuery": "Seconds (Serverless query scan)", "TimescaleDB": "Seconds on millions" },
  { "Feature": "Ingestion Rate", "ClickHouse ⭐": "1M+ rows/sec", "Druid": "1M+ rows/sec", "BigQuery": "Streaming insert API", "TimescaleDB": "100K rows/sec" },
  { "Feature": "Storage Cost", "ClickHouse ⭐": "Low (extreme compression)", "Druid": "Moderate", "BigQuery": "High (pay-per-query scan)", "TimescaleDB": "Low" },
  { "Feature": "Real-time Lag", "ClickHouse ⭐": "Near real-time (sub-second)", "Druid": "Real-time", "BigQuery": "Minutes delay", "TimescaleDB": "Real-time" },
  { "Feature": "SQL Support", "ClickHouse ⭐": "Full SQL dialect", "Druid": "Limited subset", "BigQuery": "Full Standard SQL", "TimescaleDB": "Full PostgreSQL compatibility" },
  { "Feature": "Operational Complexity", "ClickHouse ⭐": "Moderate (clustered or single)", "Druid": "Very Complex", "BigQuery": "Zero Ops (Managed)", "TimescaleDB": "Easy (PostgreSQL)" }
];

const collectPayloadCode = `POST /collect
{
  "site_id": "site-123",
  "client_id": "anon-uuid",      // browser fingerprint / cookie
  "session_id": "sess-uuid",
  "events": [
    {"type": "pageview", "url": "/pricing", "ts": 1710320000, "referrer": "google.com"},
    {"type": "click", "element": "#signup-btn", "ts": 1710320005},
    {"type": "custom", "name": "video_play", "props": {"video_id": "v123"}, "ts": 1710320010}
  ]
}`;

const flinkAggregationCode = `1. Active Users (1-minute tumbling window):
   Count distinct client_ids per site_id per minute
   Write to Redis: SETEX active_users:{site_id} 120 {count}

2. Events per second (10-second sliding window):
   Count events per site_id → write to Redis time-series database.

3. Top Pages (1-minute window):
   Count pageviews per URL per site_id → update Redis sorted set
   ZADD top_pages:{site_id} {count} {url}`;

const sparkEtlCode = `1. Read raw events from Kafka → S3 (stored as Parquet, partitioned by date + site_id)
2. Session reconstruction: group events by session_id, calculate total session duration and page depth.
3. Funnel analysis aggregation: compute retention steps across funnel definition matrices.
4. Materialized pre-aggregations: generate daily pageview rollups grouped by country × device type.
5. Archival compaction: compact small files into large Parquet blocks in cold S3 storage.`;

const clickhouseSchemaCode = `CREATE TABLE events (
    event_date    Date,
    site_id       String,
    session_id    String,
    client_id     String,
    event_type    LowCardinality(String),
    url           String,
    referrer      String,
    country       LowCardinality(String),
    device_type   LowCardinality(String),
    browser       LowCardinality(String),
    custom_props  Map(String, String),
    timestamp     DateTime64(3)
) ENGINE = MergeTree()
PARTITION BY (event_date, site_id)
ORDER BY (site_id, event_date, session_id, timestamp);`;

const collectApiCode = `POST /collect
Content-Type: application/json

{
  "site_id": "site-882",
  "client_id": "anon-uuid-2918",
  "session_id": "sess-uuid-9921",
  "events": [...]
}

Response: 204 No Content (Compatible with JS navigator.sendBeacon API)`;

const queryApiCode = `GET /api/v1/analytics/site-882/realtime
Response: 200 OK
{
  "active_users": 1523,
  "events_per_sec": 342,
  "top_pages": [
    { "url": "/pricing", "views": 842 },
    { "url": "/docs", "views": 321 }
  ]
}

GET /api/v1/analytics/site-882/report?metric=pageviews&from=2026-03-01&to=2026-03-14&group_by=country
Response: 200 OK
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
  "event_type": "pageview",
  "url": "/pricing",
  "referrer": "google.com",
  "country": "US",
  "device": "mobile",
  "browser": "Chrome",
  "timestamp": 1710320000000,
  "custom": {
    "plan": "pro",
    "source": "ad_campaign_123"
  }
}`;

const redisBufferCode = `# Active users key (string counter)
active_users:{site_id}        → integer (TTL 120s)

# Events per second
events_per_sec:{site_id}      → time-series (last 60 data points)

# Top pages
top_pages:{site_id}           → sorted set (top 100 URLs)`;

const sessionStitchCode = `Problem: Reassembling disjointed out-of-order events from unstable networks into continuous user sessions.
Session Definition: A sequence of user interactions containing no gap > 30 minutes.

Implementation (Flink Session Windows) ⭐:
- Group events by client_id using Flink session windowing with a 30-minute inactivity gap.
- Maintain a Watermark allowing up to 5 minutes of late-arriving mobile events before sealing a window.

Edge Case: Events arriving 6 minutes late (beyond watermark).
- Consequence: Triggers a new, split session (results in ~1% session count inflation).
- Mitigation: Spark hourly cron jobs re-stitch and correct sessions offline using absolute timestamps.`;

const beaconCode = `Client browsers frequently close before XHR requests complete, dropping exit logs.

Implementation & Fallbacks:
- navigator.sendBeacon(): Uses browser background streams to guarantee POST delivery on close.
- Fallback 1 (Pixel Tracking): Get requests firing /pixel.gif?events=... bypass strict ad blocker policies.
- Fallback 2 (Local Storage Buffer): SDK saves logs locally, flushing them on the next page initialization.
- Threshold: Accept an industry-standard 2-5% analytics event loss to maintain low client overhead.`;

const hyperloglogCode = `Counting distinct active users across 50,000 corporate websites in real-time creates massive memory bottlenecks.

Solution: Redis HyperLogLog (HLL) ⭐:
- PFADD active_users:{site_id}:{minute} {client_id}
- PFCOUNT active_users:{site_id}:{minute} → Returns unique counts with a tiny ~0.81% error rate.
- Memory: Each HLL consumes a maximum of 12 KB, regardless of cardinality.
  - 50,000 active websites × 12 KB = ~600 MB memory footprint globally (trivial for Redis).`;

const eventTimeCode = `Dashboard Query: SELECT COUNT(*) FROM events WHERE timestamp > NOW() - 1h

Case 1 (Processing Time): Count events as they land on the server.
- ✓ Highly stable (counts never shift retroactively).
- ✗ Inaccurate (delayed mobile events are counted in the wrong hour window).

Case 2 (Event Time) ⭐: Count by the timestamp recorded in the client event.
- ✓ Perfect historical accuracy.
- ✗ Dynamic shifting (counts for the last hour shift dynamically as delayed events roll in).
- Standard: Display a 5-minute "settling window" warning: "Numbers for the current hour are rolling. Final counts lock after 5 minutes."`;

const clickhouseFunnelCode = `Conversion Funnel Steps: Landing Page → Sign Up → Add Payment → First Purchase

ClickHouse windowFunnel() Optimized Analytics Engine ⭐:
SELECT 
  countIf(step >= 1) AS landing,
  countIf(step >= 2) AS signup,
  countIf(step >= 3) AS payment,
  countIf(step >= 4) AS purchase
FROM (
  SELECT client_id, 
    windowFunnel(86400)(timestamp, 
      url = '/landing',
      event = 'signup_complete',
      event = 'payment_added',
      event = 'purchase_complete'
    ) AS step
  FROM events
  WHERE timestamp > now() - INTERVAL 7 DAY
  GROUP BY client_id
);

- windowFunnel() operates natively on ClickHouse columnar arrays, computing conversion steps in sub-second timelines.`;

const gdprCode = `GDPR, CCPA, and Erasure Requirements:
1. Consent & Opt-Out: Suppress SDK logging for EU users prior to cookie banner consent.
2. Right to Erasure: Publish deletions to a "deletion-requests" Kafka stream.
3. Erasure Challenge in Immutable S3 Parquet:
   - Modifying a single client record in Parquet requires rewriting the entire daily partition.
   - Solution: Apply soft-deletes in ClickHouse in real-time, executing background weekly compaction tasks to clean cold S3 storage blocks.

Cookie-Less Tracking Strategies:
- First-Party Cookies: Set tracking IDs exclusively on the host domain (resilient, but deleted on browser swap).
- Server-Side Collection: Forward analytics through an active server backend rather than direct browser endpoints (bypasses ad blockers).
- Plausible/Fathom Aggregate Analytics: Track raw pageview volumes without collecting any unique client fingerprint identifiers (no consent required).`;



const kafkaEventDesign = `Topics (central Kafka cluster):
  raw-events — collector output after schema validation (partition key: site_id)
  enriched-events — after GeoIP, UA parse, bot filter, PII scrub (partition key: site_id)
  session-events — after Flink session stitching (partition key: user_id)

  Partitions: 128 per topic
  Retention: raw-events 48h; enriched/session 7 days
  Replication factor: 3, min.insync.replicas: 2

Producer: Edge Collector (idempotent, batched from SDK buffer)
  Event: { event_id, site_id, user_id, event_type, properties, timestamp, geo, device }

Consumer groups:
  1. flink-realtime — 1-min active users, events/sec, top pages → Redis
  2. spark-batch — hourly session recon, funnels, cohorts → ClickHouse
  3. alert-pipeline — anomaly rules → PagerDuty / Slack

Sync path: SDK batch → collector validate/enrich → Kafka → 204 No Content (< 50ms)
Async path: Flink/Spark pipelines materialize dashboards without blocking collect API
DLQ: raw-events-dlq; alert when consumer lag > 120s`;

const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "38-user-analytics-pipeline",
    category: "data-analytics",
  difficulty: "hard",
  companies: ["Google","Mixpanel","Amplitude","Segment"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["20-stream-processing-basics","18-kafka-architecture-and-guarantees","01-back-of-the-envelope-estimation","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "38-user-analytics-pipeline",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Collect → Kafka → stream (Flink) for real-time + batch (Spark) for warehouse. Nail event schema, client SDK batching, and ClickHouse for analytics queries.",
    "arch50": "Add Lambda vs Kappa trade-off, schema registry evolution, star schema in warehouse, ELT to data lake.",
    "arch75": "Staff: 100B events/day ingestion, bot filtering, session reconstruction, and 4.5 PB retention economics."
  },
  "preamble": {
    "prompt": "Design a user analytics pipeline like Google Analytics. Track pageviews, clicks, and custom events from websites/apps, process them for real-time dashboards and batch reporting.",
    "clarifyingQuestions": [
      {
        "question": "Event volume — events/day and peak ingestion rate?",
        "why": "100B events/day (1.2M/sec) drives Kafka partitioning and collector scale-out."
      },
      {
        "question": "Real-time vs batch latency requirements?",
        "why": "Active users in 1-min window needs Flink; daily reports tolerate hours — Lambda architecture."
      },
      {
        "question": "Query patterns — real-time counters vs ad-hoc SQL?",
        "why": "ClickHouse for OLAP; Redis for live counters; S3 data lake for raw retention."
      },
      {
        "question": "Privacy — PII in events, retention, GDPR delete?",
        "why": "Affects schema design and partition keys for user deletion."
      }
    ],
    "inScope": [
      "Lambda vs Kappa architecture",
      "Event schema evolution",
      "Data warehouse star schema",
      "ETL vs ELT",
      "Data lake partitioning",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Detailed frontend/UI pixel implementation",
      "Org structure, staffing, and hiring plan"
    ],
    "assumptions": [
      "100B events/day, 1.2M events/sec average, 600 MB/s ingestion",
      "1B unique users tracked via client_id cookie/fingerprint",
      "90-day hot storage in ClickHouse; cold archive in S3 Parquet",
      "Client SDK batches events (max 20 per request, flush every 5s)"
    ]
  },
  "probes": [
    {
      "question": "Lambda vs Kappa — which do you use and why?",
      "answer": "Lambda: separate speed layer (Flink → Redis active users, top pages) and batch layer (Spark → S3 → ClickHouse daily rollups). Same events, two pipelines — code duplication risk. Kappa: single Kafka stream, Flink handles both real-time and batch via windowed aggregation + replay for backfill. Pick Lambda when batch logic differs significantly (session reconstruction, funnel joins). Pick Kappa when one stream processor suffices. At 100B events/day, most teams use Lambda: Flink for < 1 min latency, Spark for heavy ETL.",
      "level": "senior"
    },
    {
      "question": "How do you evolve event schemas without breaking pipelines?",
      "answer": "Avro/Protobuf in Schema Registry. BACKWARD compatibility default: new consumers read old data (add optional fields with defaults). FORWARD: old consumers read new data (don't remove fields). CI blocks breaking changes. Upcast old events in Flink consumer if needed. Never change field type in place — add new field, deprecate old. site_id, client_id, session_id, event_type are stable core; custom_props is Map for extensibility.",
      "level": "senior"
    },
    {
      "question": "How do you model the data warehouse star schema?",
      "answer": "Fact table: events (site_id, session_id, client_id, event_type, url, timestamp, custom_props). Dimensions: dim_date, dim_page (url → category), dim_device (user_agent parsed), dim_geo (IP → country). Pre-aggregate: daily_pageviews (site_id, date, url, count), funnel_steps (site_id, funnel_id, step, conversions). ClickHouse MergeTree partitioned by (event_date, site_id) for prune on query. Star schema optimizes BI queries; raw events stay in lake for ad-hoc.",
      "level": "senior"
    },
    {
      "question": "ETL vs ELT — where do transforms run?",
      "answer": "ETL: transform before load (Spark cleans/enriches → write clean Parquet to S3 → load ClickHouse). Good when raw data is messy or PII must be stripped before storage. ELT: load raw to S3/ClickHouse first, transform with SQL (dbt models). Good when schema evolves frequently and warehouse SQL is fast. Analytics pipeline: ELT to ClickHouse (load raw events, materialized views for rollups). PII scrubbing at collector (ETL edge) before Kafka — GDPR delete propagates from there.",
      "level": "staff"
    },
    {
      "question": "How do you partition the data lake?",
      "answer": "S3 path: s3://events/raw/site_id={id}/date=2026-06-30/hour=14/part-000.parquet. Partition by site_id + date (required filters). Hour sub-partition for compaction jobs. File size target 128–256 MB. Small file problem: Spark compaction job merges hourly files nightly. Query engines (Athena, Spark) prune partitions — never full scan 4.5 PB. Hot site_id skew: sub-partition by hash(client_id) for parallel writes.",
      "level": "staff"
    },
    {
      "question": "What breaks first at 10× event volume?",
      "answer": "Kafka consumer lag on Flink job — hot site_id partition processes 10× events. ClickHouse insert rate on single shard. Fix: repartition Kafka by site_id + hash(client_id); scale Flink parallelism; ClickHouse distributed cluster; collector returns 503 with Retry-After to shed load (SDK buffers locally).",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Collector + Kafka + batch only",
      "description": "JS SDK → Collector API → Kafka → nightly Spark → PostgreSQL reports. No real-time. Works to 1B events/day.",
      "components": [
        "Collector API",
        "Kafka",
        "Nightly Spark",
        "PostgreSQL reports"
      ],
      "trigger": "Product wants real-time active user counter"
    },
    {
      "phase": "Phase 2 — Lambda (Flink + Spark)",
      "description": "Flink for 1-min windows → Redis. Spark ETL → S3 Parquet → ClickHouse. Schema registry. Session reconstruction in batch layer.",
      "components": [
        "Flink speed layer",
        "Spark batch",
        "ClickHouse",
        "S3 data lake",
        "Schema registry"
      ],
      "trigger": "100B events/day; PostgreSQL/Spark too slow for ad-hoc queries"
    },
    {
      "phase": "Phase 3 — Hyperscale analytics",
      "description": "Regional collectors. Kafka tiered storage. ClickHouse cluster with TTL to S3. Bot filtering pipeline. GDPR delete by client_id propagation.",
      "components": [
        "Regional collectors",
        "ClickHouse cluster",
        "S3 cold tier",
        "Bot filter",
        "GDPR delete pipeline"
      ],
      "trigger": "4.5 PB retention cost; compliance requires EU data residency"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Collector ingest availability",
        "target": "99.9%",
        "rationale": "SDK buffers locally on failure — but prolonged outage loses events"
      },
      {
        "metric": "Real-time counter freshness",
        "target": "< 60 sec",
        "rationale": "Active users dashboard — Flink 1-min tumbling window"
      },
      {
        "metric": "Batch report latency",
        "target": "< 4 hours after midnight UTC",
        "rationale": "Daily executive dashboards"
      },
      {
        "metric": "ClickHouse query p99",
        "target": "< 3 sec",
        "rationale": "Analyst ad-hoc exploration"
      }
    ],
    "incidents": [
      {
        "scenario": "Flink job failure — stale real-time counters",
        "detection": "Checkpoint failures; Redis active_users not updating",
        "mitigation": "Restart from last S3 checkpoint; show stale banner in UI; batch layer still correct"
      },
      {
        "scenario": "Bot traffic skews metrics 10×",
        "detection": "Single site_id event rate anomaly; bounce rate impossible",
        "mitigation": "Enable bot filter rules; rate limit per IP; CAPTCHA on collector"
      },
      {
        "scenario": "Schema deploy breaks deserializer",
        "detection": "Kafka consumer deserialization errors spike",
        "mitigation": "Rollback schema version; consumers use BACKWARD compatible reader"
      }
    ],
    "costDrivers": [
      "S3 storage: 50 TB/day raw × 90 days = 4.5 PB",
      "Kafka: 600 MB/s retention buffer",
      "ClickHouse: compression ~10× but hot cluster RAM for merges"
    ],
    "multiRegion": "Regional collectors write to regional Kafka. Aggregate to global ClickHouse via cross-region replication or federated queries. GDPR: EU events never leave EU bucket."
  }
} as any,
  title: "Design a User Analytics Pipeline (like Google Analytics)",
  order: 38,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Clarify event schema and reporting needs. You&apos;ll want client-side event capture, reliable ingestion, sessionization, and dashboards for funnels/retention — confirm real-time vs batch reporting.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: ask whether they need per-user funnels or only aggregate page views — that changes storage entirely.</p>
          </div>
          <ul>
          <li><strong>Event tracking</strong>: Capture client-side page views, link clicks, scroll events, and custom events across web and mobile.</li>
          <li><strong>Real-time dashboard</strong>: Show active current users, global events/sec, and top trending pages instantaneously.</li>
          <li><strong>Historical reports</strong>: Run aggregations (e.g. pageviews over 30 days grouped by country or device category).</li>
          <li><strong>Funnel conversion</strong>: Trace user conversion journeys (e.g. Landing Page → Registration → Check Out).</li>
          <li><strong>Cohort retention</strong>: Group users by registration cohorts to measure long-term user retention.</li>
          <li><strong>Custom dimensions</strong>: Allow developers to attach arbitrary key-value metadata to events.</li>
          <li><strong>Session management</strong>: Stitch independent event streams into discrete user sessions with a 30-minute inactivity threshold.</li>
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
          <p>Ingestion must survive client spikes without dropping events. Your interviewer will ask about data accuracy (dedup, bot filtering) vs latency of reports.</p>
          <ul>
          <li><strong>High Scale Ingestion</strong>: Process 1M+ incoming events per second originating from millions of active client domains.</li>
          <li><strong>Low Ingestion Latency</strong>: Enriched event data must reach historical analytics engines in &lt; 5 seconds.</li>
          <li><strong>Sub-Second Queries</strong>: Deliver high-performance dashboard aggregations in &lt; 2 seconds.</li>
          <li><strong>Petabyte Scale</strong>: Scale to process and index 100B+ events per day.</li>
          <li><strong>Tiered Retention</strong>: Retain high-fidelity raw event data for 90 days and pre-aggregated rollups for 2 years.</li>
          <li><strong>At-Least-Once Delivery</strong>: Enforce zero-event-loss ingestion pipelines utilizing replica confirmation loops.</li>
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
          <p>Billions of events per day — size Kafka ingestion and columnar storage before designing the query layer.</p>
          <CapacityTable rows={capacityRows} />
          <CodeBlock language="text" code={`I/O and Bandwidth Derivations:
- Global Ingestion rate: 100,000,000,000 events / 86,400 sec = ~1,157,400 events/sec average.
- Network Bandwidth: 1.2M events/sec × 500 bytes = 600 MB/s network ingestion rate.
- Storage Calculations (Raw Events):
  - 600 MB/s × 86,400 sec = 51.84 TB raw logs per day.
  - 90-Day Raw Storage Footprint: 51.84 TB × 90 = ~4.66 Petabytes.`} />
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
            We collect events from SDKs, buffer through a queue, process in stream/batch jobs, and serve aggregates from OLAP storage.</p>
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
          <p>Walk from pixel/SDK fire to dashboard query. Sessionization and identity stitching are common deep-dive pivots.</p>
          <section>
            <h3>1. Edge Collector & Enrichment Architecture</h3>
            <p>
              The client SDK batches events locally before forwarding them to reduce network overhead. 
              The stateless collectors enrich the incoming payload:
            </p>
            <CodeBlock language="json" code={collectPayloadCode} />
            <ul>
              <li><strong>GeoIP Lookup</strong>: Resolve client IP to country and city utilizing an in-memory MaxMind database.</li>
              <li><strong>User-Agent Resolution</strong>: Parse client browser, OS version, and device type.</li>
              <li><strong>Bot Filtering</strong>: Cross-reference signatures against known bot lists to filter noise.</li>
            </ul>
          </section>

          <section>
            <h3>2. Real-Time Processing (Apache Flink)</h3>
            <p>
              Flink consumes the enriched event stream from Kafka, executing windowed aggregations:
            </p>
            <CodeBlock language="text" code={flinkAggregationCode} />
          </section>

          <section>
            <h3>3. Batch Processing & Session Stitching (Apache Spark)</h3>
            <p>
              Spark pulls raw records from S3 partitions, running intensive hourly processing jobs:
            </p>
            <CodeBlock language="text" code={sparkEtlCode} />
          </section>

          <section>
            <h3>4. ClickHouse OLAP Columnar Store</h3>
            <p>
              Row-oriented relational databases (like PostgreSQL) fail when executing analytical aggregates across billions of rows. 
              We leverage ClickHouse's columnar MergeTree engine:
            </p>
            <CodeBlock language="sql" code={clickhouseSchemaCode} />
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
          <p>Show the event ingest endpoint and a sample analytics query API.</p>
          <section>
            <h3>1. Collect Events (Ingestion API)</h3>
            <CodeBlock language="http" code={collectApiCode} />
          </section>

          <section>
            <h3>2. Query Real-Time & Historical Reports</h3>
            <CodeBlock language="http" code={queryApiCode} />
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
            <h3>Raw Enriched Event Schema (Kafka / S3 Parquet)</h3>
            <CodeBlock language="json" code={rawKafkaPayload} />
          </section>

          <section>
            <h3>Redis Real-Time Cache Topology</h3>
            <CodeBlock language="text" code={redisBufferCode} />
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
            headers={["Ingestion Component", "System Failure Solution"]}
            rows={ftTableRows}
          />

          <section>
            <h3>1. Real-Time Session Stitching & Watermarks ⭐</h3>
            <p>
              Out-of-order events from unstable networks make it difficult to determine when a user's session ends. 
              We solve this with Flink session windows:
            </p>
            <CodeBlock language="text" code={sessionStitchCode} />
          </section>

          <section>
            <h3>2. Browser Exit Loss & navigator.sendBeacon()</h3>
            <p>
              If a user closes a browser tab, pending click logs can be lost. 
              We mitigate exit loss using background delivery methods:
            </p>
            <CodeBlock language="text" code={beaconCode} />
          </section>

          <section>
            <h3>3. High-Scale Unique Counting (HyperLogLog) ⭐</h3>
            <p>
              Counting millions of unique active users in memory is extremely expensive. 
              We implement HyperLogLog:
            </p>
            <CodeBlock language="text" code={hyperloglogCode} />
          </section>

          <section>
            <h3>4. Late-Arriving Event Windowing Accuracy ⭐</h3>
            <p>
              Handling events that arrive hours late without distorting real-time report lines 
              requires a clear timing strategy:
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
            <h3>1. GDPR Right to Erasure & De-identification</h3>
            <p>
              Under privacy legislation, users can request that all their analytics events be erased. 
              This presents a challenge when dealing with immutable files in S3:
            </p>
            <CodeBlock language="text" code={gdprCode} />
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Separate ingest (client SDK → Kafka) from query (ClickHouse/warehouse) paths on the whiteboard (5 min)</li>
                <li>Cover client reliability: sendBeacon, local buffering, and batching so tab closes don&apos;t drop events (6 min)</li>
                <li>Apply Lambda architecture: Flink speed layer for real-time + Spark batch for reconciliation (5 min)</li>
                <li>Stitch sessions with Flink session windows and identity stitching across anonymous IDs (5 min)</li>
                <li>Choose event time over processing time — late events and watermarks matter for funnel accuracy (4 min)</li>
              </ul>
            </li>
              <li>Separate the ingest path (client SDK → Kafka) from the query path (ClickHouse OLAP) — they have opposite optimization needs.</li>
              <li>Use <code>navigator.sendBeacon()</code> and local-storage buffering so page-unload events are not lost when the browser closes.</li>
              <li>Apply Lambda architecture: Redis speed layer for real-time counters, ClickHouse batch layer for historical funnel analysis.</li>
              <li>Stitch sessions with Flink session windows (30-minute inactivity gap) and watermarks for late-arriving mobile events.</li>
              <li>Choose event time over processing time for accuracy — display a 5-minute settling window so dashboard numbers don't shift retroactively.</li>
              <li>Use HyperLogLog for unique visitor counts: 12 KB per site regardless of cardinality, with ~0.81% error.</li>
              <li>Plan GDPR erasure with pseudonymization at ingest — deleting from immutable S3 parquet files requires tombstone markers, not row deletes.</li>
              <li>Common pitfall: counting raw pageview events as unique users without deduplication — DAU inflates by 2–5× from repeat visits.</li>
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
          <p>Real-time vs batch pipelines, sampling, and privacy (GDPR delete) trade-offs.</p>
          <section>
            <h3>1. Columnar OLAP Database Analysis</h3>
            <ContentTable
              headers={dbComparisonHeaders}
              rows={dbComparisonRows}
            />
          </section>

          <section>
            <h3>2. Conversion Funnel Query Optimization ⭐</h3>
            <p>
              Calculating funnel conversion steps across billions of rows requires deep SQL optimizations. 
              We leverage ClickHouse funnel functions:
            </p>
            <CodeBlock language="sql" code={clickhouseFunnelCode} />
          </section>
        </div>
      ),
    },
  ],
};
