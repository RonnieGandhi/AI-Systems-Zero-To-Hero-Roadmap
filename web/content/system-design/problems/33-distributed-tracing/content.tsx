import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Microservices", calculation: "Derived", value: "2,000" },
  { metric: "Requests / sec (system-wide)", calculation: "From Requests / day ÷ 86400 (+ peak factor in value)", value: "500K" },
  { metric: "Avg spans per trace", calculation: "Given (typical workload assumption)", value: "10" },
  { metric: "Total spans / sec", calculation: "500K req/s × 10 spans/request", value: "5M (before sampling)" },
  { metric: "Sampling rate", calculation: "Derived", value: "10% (1 in 10 traces)" },
  { metric: "Sampled spans / sec", calculation: "5M × 10% sampling", value: "500K" },
  { metric: "Avg span size", calculation: "Given (typical workload assumption)", value: "500 bytes" },
  { metric: "Ingestion throughput", calculation: "500K spans × 500 bytes", value: "250 MB/s" },
  { metric: "Storage / day", calculation: "250 MB/s × 86400 ≈ 21 TB", value: "21 TB" },
  { metric: "Retention (14 days)", calculation: "21 TB × 14 ≈ 300 TB", value: "~300 TB" },
];

const samplingRows = [
  { "Strategy": "Head-based (probabilistic)", "How It Works": "Decide at trace start (e.g. sample 10% randomly)", "Pros": "Simple, low application overhead", "Cons": "May completely miss rare errors or low-volume endpoints" },
  { "Strategy": "Tail-based ⭐", "How It Works": "Collect all spans, buffer them, decide AFTER trace completes", "Pros": "Can sample 100% of error or highly latent traces", "Cons": "Requires temporary in-memory collector buffering" },
  { "Strategy": "Adaptive", "How It Works": "Adjust rate dynamically per service/endpoint based on traffic", "Pros": "Ensures excellent coverage of low-traffic endpoints", "Cons": "Complex control plane logic to implement" },
  { "Strategy": "Always-on for errors", "How It Works": "Force sample 100% of any trace registering errors", "Pros": "Never miss critical system failures", "Cons": "Error-heavy services will spike storage footprint" }
];

const ingestSpanCode = `POST /api/v1/spans
Content-Type: application/json
[
  {
    "trace_id": "abc12377a0bf",
    "span_id": "span-B78",
    "parent_span_id": "span-A21",
    "operation_name": "GET /api/users",
    "service_name": "user-service",
    "start_time": 1710320000000,
    "duration_us": 12500,
    "status": "OK",
    "tags": { "http.method": "GET", "http.status_code": 200, "db.type": "postgresql" },
    "logs": [{ "timestamp": 1710320000005, "message": "cache miss, querying DB" }]
  }
]

Response: 202 Accepted
{ "accepted": 1, "rejected": 0 }`;

const queryTracesCode = `GET /api/v1/traces?service=user-service&operation=GET+/api/users&minDuration=100ms&maxDuration=5s&limit=20&start=1710320000&end=1710406400

GET /api/v1/traces/abc12377a0bf`;

const serviceDepCode = `GET /api/v1/dependencies?start=1710320000&end=1710406400
Response: 200 OK
[
  { "parent": "api-gateway", "child": "user-service", "call_count": 150000 },
  { "parent": "user-service", "child": "postgres-primary", "call_count": 120000 }
]`;

const spanSchemaCode = `{
  "trace_id": "0af7651916cd43dd8448eb211c80319c",
  "span_id": "b7ad6b7169203331",
  "parent_span_id": "3a2fb4a1b3c4d5e6",
  "operation_name": "GET /api/users/{id}",
  "service_name": "user-service",
  "service_version": "v2.3.1",
  "environment": "production",
  "start_time_us": 1710320000000000,
  "duration_us": 12500,
  "status_code": "OK",
  "tags": {
    "http.method": "GET",
    "http.status_code": 200,
    "http.url": "/api/users/123",
    "db.type": "postgresql",
    "db.statement": "SELECT * FROM users WHERE id = $1",
    "peer.service": "postgres-primary",
    "component": "spring-web"
  },
  "logs": [
    { "timestamp_us": 1710320000005000, "event": "cache_miss" },
    { "timestamp_us": 1710320000008000, "event": "db_query_complete", "rows": 1 }
  ],
  "process": {
    "hostname": "user-svc-pod-abc123",
    "ip": "10.0.5.42"
  }
}`;

const cassandraSpanCode = `-- Span storage table
CREATE TABLE traces (
    trace_id        TEXT,
    span_id         TEXT,
    parent_span_id  TEXT,
    operation_name  TEXT,
    service_name    TEXT,
    start_time      TIMESTAMP,
    duration        BIGINT,
    tags            MAP<TEXT, TEXT>,
    PRIMARY KEY (trace_id, span_id)
) WITH default_time_to_live = 1209600;  -- Auto expire in 14 days

-- Secondary index table for query lookup by service name
CREATE TABLE service_operations (
    service_name    TEXT,
    start_time      TIMESTAMP,
    trace_id        TEXT,
    duration        BIGINT,
    PRIMARY KEY ((service_name), start_time, trace_id)
) WITH CLUSTERING ORDER BY (start_time DESC);`;



const kafkaEventDesign = `Topic: distributed_tracing-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "distributed_tracing-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: distributed_tracing-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Distributed Tracing System (like Jaeger / Zipkin): async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrorsForProblem("33-distributed-tracing");
export const content: ProblemContent = {
  slug: "33-distributed-tracing",
  category: "devops",
  title: "Design a Distributed Tracing System (like Jaeger / Zipkin)",
  order: 33,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Instrument services</strong>: Inject trace context (trace_id, span_id, parent_span_id) into all inter-service network calls.</li>
          <li><strong>Collect spans</strong>: Emit span records representing standard units of work (start time, duration, tags, metadata) from every service.</li>
          <li><strong>Correlate traces</strong>: Reconstruct the full request flow across multiple downstream microservices using a unified trace_id.</li>
          <li><strong>Visualize traces</strong>: Present a waterfall and timeline visualization of spans showing detailed latency breakdowns.</li>
          <li><strong>Search traces</strong>: Enable searching by trace_id, service name, operation, duration, error status, and tags.</li>
          <li><strong>Service dependency graph</strong>: Discover and visualize topological service-to-service dependencies dynamically.</li>
          <li><strong>Alerting</strong>: Alert on anomalies (p99 latency spikes, high error ratios) detected within the trace telemetry stream.</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Overhead</strong>: Tracing MUST add &lt; 1% CPU utilization and &lt; 5% latency overhead to the hot execution path.</li>
          <li><strong>High Throughput</strong>: Ingest 1M+ spans per second (every internal RPC or database lookup generates a span).</li>
          <li><strong>Sampling Control</strong>: Support head and tail-based adaptive sampling to balance diagnostic visibility and storage cost.</li>
          <li><strong>Scalability</strong>: Easily handle thousands of microservices and billions of telemetry spans daily.</li>
          <li><strong>Durability</strong>: Retain trace records for 7–14 days for comprehensive debugging and analytics.</li>
          <li><strong>Low Query Latency</strong>: Retrieve search results and specific trace IDs in &lt; 1 second.</li>
          <li><strong>Open Standards</strong>: Full compatibility with OpenTelemetry (OTel) conventions.</li>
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
          <CodeBlock language="text" code={`Bandwidth and Processing Calculations:
1. Ingestion Volume (Sampled):
   - 500,000 spans/sec × 500 bytes/span = 250 MB/s.
2. Daily Storage Volume:
   - 250 MB/s × 86,400 seconds = 21.6 TB per day (raw JSON before compression).
3. Columnar ClickHouse Compression:
   - Highly compressed ClickHouse schemas reduce this by ~5–10×, requiring only ~3 TB/day.`} />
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
            The distributed tracing architecture comprises three primary tiers: the <strong>Data Plane SDK</strong> (generates and propagates trace context), 
            the <strong>Per-Host Agent Sidecar</strong> (batches, filters, and uploads spans), and the <strong>Centralized Collector &amp; Ingestion Pipeline</strong> 
            (aggregates spans, enforces tail-based sampling, and writes asynchronously to cold/hot storage backends).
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
            <h3>1. Trace Context Propagation</h3>
            <p>
              Distributed tracing relies on passing trace context across process boundaries. When Service A initiates an outbound call:
            </p>
            <ul>
              <li>The SDK generates a globally unique <code>trace_id</code> and a local <code>span_id</code>.</li>
              <li>Outbound calls inject headers following the W3C Trace Context standard:</li>
            </ul>
            <CodeBlock language="text" code={`W3C traceparent structure:
traceparent: {version}-{trace-id}-{parent-span-id}-{trace-flags}
Example:     00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01

- version: 2 hex chars (currently 00).
- trace-id: 32 hex chars (unique across the system).
- parent-span-id: 16 hex chars (tracks the caller's span).
- trace-flags: 8-bit flags (01 means the trace is sampled).`} />
            <p>
              Downstream Service B extracts the header, matches the <code>trace_id</code>, and spawns a child span with B's parent set to A's <code>span_id</code>.
            </p>
          </section>

          <section>
            <h3>2. Advanced Sampling Strategies ⭐</h3>
            <p>
              Emitting 5M spans/sec generates massive network/storage costs. We implement a hybrid model to balance cost and fidelity:
            </p>
            <ContentTable
              headers={["Strategy", "How It Works", "Pros", "Cons"]}
              rows={samplingRows}
            />
            <p>
              <strong>Optimal Production Mix:</strong> Combine Head-Based 10% (for uniform coverage) + Always-on for Errors (via OTel collector buffering) 
              + Tail-Based Sampling for slow traces (where p99 latency &gt; 2× median).
            </p>
          </section>

          <section>
            <h3>3. Storage Engine Trade-offs</h3>
            <p>
              Choosing the right backend determines both query latency and operational costs:
            </p>
            <ul>
              <li><strong>Elasticsearch / OpenSearch</strong>: Fully indexes every field, allowing fast searches on dynamic trace tags and logs. However, it is highly resource-intensive and expensive at high scale.</li>
              <li><strong>Cassandra</strong>: High write throughput and built-in TTL support, but queries are heavily restricted. You can only retrieve traces if you already know the specific <code>trace_id</code> or primary index.</li>
              <li><strong>ClickHouse</strong>: Columnar storage with outstanding data compression (often 10× superior to Elasticsearch). Exceptional for OLAP metrics aggregation, though less mature for complex nested JSON trace searching.</li>
              <li><strong>Object Store + Index (Grafana Tempo) ⭐</strong>: Stores spans as compressed blocks in S3/GCS, creating a compact Redis/Bloom filter index mapping <code>trace_id</code> to object paths. Reduces costs by up to 100×, enabling infinite retention.</li>
            </ul>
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
            <h3>1. Ingest Spans (Collector API)</h3>
            <CodeBlock language="http" code={ingestSpanCode} />
          </section>

          <section>
            <h3>2. Query Traces</h3>
            <CodeBlock language="http" code={queryTracesCode} />
          </section>

          <section>
            <h3>3. Service Dependency Discovery</h3>
            <CodeBlock language="http" code={serviceDepCode} />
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
            <h3>Span Document Schema (JSON Format)</h3>
            <CodeBlock language="json" code={spanSchemaCode} />
          </section>

          <section>
            <h3>Cassandra Schema Design</h3>
            <CodeBlock language="sql" code={cassandraSpanCode} />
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
            headers={["Scenario Concern", "System Solution Design"]}
            rows={[
              { "Scenario Concern": "Collector Overload", "System Solution Design": "OTel Agents implement backpressure, buffering up to 500 spans locally before gracefully dropping non-sampled telemetry." },
              { "Scenario Concern": "Storage Ingestion Failures", "System Solution Design": "Stateless collector pool writes to a highly durable, partitioned Kafka cluster before committing to Elasticsearch/S3." },
              { "Scenario Concern": "Application SDK Overhead", "System Solution Design": "SDK operations run asynchronously; context propagation relies on UDP sidecars to avoid blocking the hot CPU execution path." },
              { "Scenario Concern": "Unbounded Tag Cardinality", "System Solution Design": "Centralized collectors strip dynamic user-specific tags (e.g. user_id) at ingestion, directing them to unindexed log strings." }
            ]}
          />

          <section>
            <h3>1. Handling Clock Skew Across Services ⭐</h3>
            <p>
              Microservices run on virtual hosts with independent system clocks. A skew of 150ms could make a child span 
              appear to start *before* its parent span began, breaking timeline visualizations.
            </p>
            <ul>
              <li><strong>UI Adjustment</strong>: Use absolute parent-child relationship keys (not absolute timestamps) to draw the timeline tree sequentially.</li>
              <li><strong>Relative Offsets</strong>: The parent SDK logs the exact duration of downstream HTTP requests. The collector estimates and normalizes network transport delays.</li>
              <li><strong>Clock Synchronization</strong>: Implement NTP synchronization across cluster nodes to keep skew under &lt; 10ms.</li>
            </ul>
          </section>

          <section>
            <h3>2. Trace Assembly Windows</h3>
            <p>
              Because spans arrive out-of-order and asynchronously, the tail-sampling processor holds a sliding 30-second assembly window. 
              If the root span completes, or if the 30-second TTL expires without new child activity, the collector commits the trace decision.
            </p>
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
            <h3>Observer Effect Mitigation</h3>
            <p>
              To ensure the tracing SDK itself never degrades production request performance, the SDK employs a <strong>No-Op Span Pool</strong>. 
              If the head-based sampler decides a request is not to be sampled, the SDK returns a statically allocated, lightweight 
              no-op memory pointer. This entirely avoids heap allocations and serializations for 90% of requests.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Frame the scale problem first: 500K req/s × 10 spans = 5M spans/sec raw — storing everything is financially impossible without sampling.</li>
              <li>Describe the three tiers: SDK propagation → per-host agent batching → centralized collector with tail-based sampling.</li>
              <li>Explain W3C <code>traceparent</code> header injection so child spans link to parent spans across service boundaries.</li>
              <li>Propose hybrid sampling: 10% head-based for baseline coverage, 100% for errors and traces exceeding p99 latency thresholds.</li>
              <li>Insert Kafka between collectors and storage backends to absorb ingestion spikes without dropping spans during ES maintenance.</li>
              <li>Compare storage options: Elasticsearch (rich search) vs S3+compact index (Tempo-style, 100× cheaper at petabyte scale).</li>
              <li>Address clock skew: normalize waterfall rendering using parent-child relationships, not absolute timestamps alone.</li>
              <li>Common pitfall: proposing 100% span retention without sampling — interviewers will push back on the 300 TB/14-day storage bill.</li>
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
            <h3>1. Why Introduce Kafka Durability Buffers?</h3>
            <p>
              Direct ingestion from collectors to Elasticsearch can lead to thundering herd query spikes, stalling the cluster. 
              Adding Kafka between collectors and span ingesters adds a tiny 5–10ms delay but delivers complete buffer safety. 
              During Elasticsearch maintenance, Kafka persists spans safely on disk, avoiding any data loss.
            </p>
          </section>

          <section>
            <h3>2. Head-Based vs Tail-Based Sampling</h3>
            <p>
              Head-based sampling is trivial to implement and scales infinitely with zero collector memory buffering. 
              However, random head-based choices might discard 90% of slow database calls or production application errors. 
              Tail-based sampling offers flawless analytical visibility (100% of errors are stored) but requires substantial 
              in-memory buffer infrastructure inside the collector tier to compile the full trace before executing the decision.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
