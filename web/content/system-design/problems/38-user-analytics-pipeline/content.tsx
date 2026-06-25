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



const kafkaEventDesign = `Topic: user_analytics_pipeline-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "user_analytics_pipeline-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: user_analytics_pipeline-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a User Analytics Pipeline (like Google Analytics): async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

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
  "preamble": {
    "prompt": "Design User Analytics Pipeline (like Google Analytics).",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Lambda vs Kappa architecture, Event schema evolution, Data warehouse star schema?",
        "why": "Forces scope negotiation — senior candidates trim before drawing boxes."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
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
      "Clarify scale (DAU, QPS, data volume) for user analytics pipeline in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design Lambda vs Kappa architecture?",
      "answer": "Lambda vs Kappa architecture: When designing lambda vs kappa architecture in user analytics pipeline, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare lambda vs kappa architecture to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design event schema evolution?",
      "answer": "event schema evolution: Avro/Protobuf with Schema Registry. Compatibility modes: BACKWARD (new consumer, old data), FORWARD, FULL. Never break readers — add optional fields with defaults. CI checks schema diff before deploy.",
      "level": "senior"
    },
    {
      "question": "How would you design data warehouse star schema?",
      "answer": "data warehouse star schema: SKU × warehouse qty; reserve on order, deduct on ship. Optimistic concurrency or Redis DECR with floor at zero.",
      "level": "senior"
    },
    {
      "question": "How would you design ETL vs ELT?",
      "answer": "ETL vs ELT: When designing etl vs elt in user analytics pipeline, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare etl vs elt to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "How would you design data lake partitioning?",
      "answer": "data lake partitioning: When designing data lake partitioning in user analytics pipeline, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare data lake partitioning to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "Consumer lag and state backend size — partition skew leaves hot keys processing 10× events while others idle. Checkpoint duration exceeds interval, so recovery never catches up. Fix: rebalance partitions, increase parallelism on hot operators, tune RocksDB compaction, and alert on lag p99 before SLO breach.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core user analytics pipeline flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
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
        <ul>
          <li><strong>Event tracking</strong>: Capture client-side page views, link clicks, scroll events, and custom events across web and mobile.</li>
          <li><strong>Real-time dashboard</strong>: Show active current users, global events/sec, and top trending pages instantaneously.</li>
          <li><strong>Historical reports</strong>: Run aggregations (e.g. pageviews over 30 days grouped by country or device category).</li>
          <li><strong>Funnel conversion</strong>: Trace user conversion journeys (e.g. Landing Page → Registration → Check Out).</li>
          <li><strong>Cohort retention</strong>: Group users by registration cohorts to measure long-term user retention.</li>
          <li><strong>Custom dimensions</strong>: Allow developers to attach arbitrary key-value metadata to events.</li>
          <li><strong>Session management</strong>: Stitch independent event streams into discrete user sessions with a 30-minute inactivity threshold.</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>High Scale Ingestion</strong>: Process 1M+ incoming events per second originating from millions of active client domains.</li>
          <li><strong>Low Ingestion Latency</strong>: Enriched event data must reach historical analytics engines in &lt; 5 seconds.</li>
          <li><strong>Sub-Second Queries</strong>: Deliver high-performance dashboard aggregations in &lt; 2 seconds.</li>
          <li><strong>Petabyte Scale</strong>: Scale to process and index 100B+ events per day.</li>
          <li><strong>Tiered Retention</strong>: Retain high-fidelity raw event data for 90 days and pre-aggregated rollups for 2 years.</li>
          <li><strong>At-Least-Once Delivery</strong>: Enforce zero-event-loss ingestion pipelines utilizing replica confirmation loops.</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <div className="stack-md">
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
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            Web and Mobile SDKs batch and forward events to a geo-distributed <strong>Edge Collector Cluster</strong> (which executes validation, GeoIP enrichment, 
            and bot filtering). Enriched events pass through <strong>Kafka</strong> queues. <strong>Apache Flink</strong> aggregates real-time metrics (writing to Redis), 
            while <strong>Spark</strong> jobs build session models and load columnar <strong>ClickHouse</strong> databases for historical OLAP queries.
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
