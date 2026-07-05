import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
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



const kafkaEventDesign = `Topic: spans-raw
  Partitions: 128
  Partition key: trace_id (keeps all spans of one trace on one partition for tail sampling)
  Retention: 24 hours (durable buffer between collectors and storage)
  Replication factor: 3, min.insync.replicas: 2

Topic: spans-sampled (after tail-based sampling in OTel Collector)
  Partitions: 64
  Partition key: service_name (groups spans for bulk Elasticsearch indexing)
  Retention: 7 days

Producer: OTel Collector exports batched spans via OTLP → Kafka exporter
  Span: { trace_id, span_id, parent_span_id, service_name, operation, duration_ms, status, tags }

Consumer groups:
  1. span-ingester — bulk index to Elasticsearch hot tier (batch 5K docs / 5s)
  2. dependency-graph — extract parent→child edges → Redis adjacency list
  3. metrics-aggregator — Flink computes p50/p99 latency, error rates → ClickHouse

Ingest path: SDK → Agent (head sampling) → Collector (tail sampling) → Kafka → storage
DLQ: spans-raw-dlq after 3 retries; alert when consumer lag > 60s`;

const commonApiErrors = buildApiErrors(["search"], []);
export const content: ProblemContent = {
  slug: "33-distributed-tracing",
    category: "observability-devops",
  difficulty: "medium",
  companies: ["Uber","Google","Netflix","Microsoft"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["29-observability-and-distributed-tracing","33-time-series-and-metrics-storage","04-scaling-0-to-1m-users","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "33-distributed-tracing",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Observability pillar — explain trace/span model, context propagation (W3C Trace Context), head vs tail sampling trade-offs, and how traces are assembled from spans.",
    "arch50": "Add storage backend choice (columnar vs indexed), cardinality management, and integration with metrics/logs (three pillars).",
    "arch75": "Staff: discuss sampling bias, PII in spans, tail sampling at 10M spans/sec, and trace-driven alerting."
  },
  "preamble": {
    "prompt": "Design a distributed tracing system (like Jaeger or Zipkin) that collects spans from microservices, assembles them into traces, supports head-based and tail-based sampling, and stores/query traces efficiently for debugging production issues.",
    "clarifyingQuestions": [
      {
        "question": "What scale — spans per second and retention?",
        "why": "10M spans/sec at 1% sampling still = 100K spans/sec stored — drives storage and indexing."
      },
      {
        "question": "Head or tail sampling — or adaptive?",
        "why": "Head sampling is simple but misses errors; tail sampling captures all errors but needs buffering."
      },
      {
        "question": "What's the query pattern — by trace ID, service, latency?",
        "why": "Trace ID lookup is O(1); service+latency range queries need indexed storage."
      },
      {
        "question": "Integration with existing metrics and logs?",
        "why": "Exemplars link metrics→traces; trace ID in logs links logs→traces (three pillars)."
      }
    ],
    "inScope": [
      "Span and trace data model",
      "Context propagation (W3C Trace Context)",
      "Head-based and tail-based sampling",
      "Trace assembly from distributed spans",
      "Columnar storage for span data",
      "Query by trace ID and service/latency"
    ],
    "outOfScope": [
      "Full APM agent instrumentation internals",
      "Metrics and logging systems (mention integration)",
      "Real-time anomaly detection on traces"
    ],
    "assumptions": [
      "10M spans/sec ingested, 1% head sampling default",
      "7-day trace retention",
      "100 microservices, avg 10 spans per trace",
      "Avg span size: 500 bytes (tags + metadata)"
    ]
  },
  "probes": [
    {
      "question": "How does span propagation work across service boundaries?",
      "answer": "W3C Trace Context standard: traceparent header (version-trace_id-parent_span_id-flags) + tracestate (vendor-specific). Outbound: service creates child span, injects traceparent into HTTP/gRPC headers. Inbound: extract traceparent, create span linked to parent_span_id. Same trace_id across all spans in request flow. Baggage: optional key-value pairs propagated alongside (user_id, tenant) — careful with PII. Auto-instrumentation (OpenTelemetry SDK) handles inject/extract for HTTP, gRPC, Kafka. Broken propagation = orphan spans (missing parent link) — monitor orphan rate. trace_id: 128-bit random; span_id: 64-bit random per span.",
      "level": "senior"
    },
    {
      "question": "Head sampling vs tail sampling — trade-offs?",
      "answer": "Head sampling: decide at trace start (first span) whether to keep entire trace. Pros: simple, no buffering, low memory. Cons: can't sample based on outcome — 99% of errors may be in the 99% of traces you discarded. Typical: 1-10% probabilistic head sampling. Tail sampling: buffer all spans until trace completes (or timeout), then decide. Pros: keep 100% of errors, high-latency, specific users. Cons: memory buffer (hold spans 30-60s), delayed decision, complex. Production pattern: head sample at 1% for baseline + tail sample collector that keeps all errors and p99+ latency. Adaptive: increase sample rate when error rate spikes.",
      "level": "senior"
    },
    {
      "question": "How are traces assembled from spans arriving out of order?",
      "answer": "Spans arrive asynchronously from different services. Assembly: group by trace_id. Within trace, link spans via parent_span_id (tree structure). Root span: no parent (or parent_span_id = 0). Collector receives spans → buffer by trace_id → wait for trace completion signal (root span with duration set, or timeout after 30s). Reconstruct tree: map span_id → span, walk parent pointers to root. Out-of-order: child arrives before parent — buffer until parent seen or timeout. Incomplete traces (missing spans): store partial, mark as incomplete. Clock skew: use span timestamps for display but don't rely on them for ordering — parent_span_id is authoritative for structure.",
      "level": "senior"
    },
    {
      "question": "Why columnar storage for trace data?",
      "answer": "Span data is write-heavy (append spans) and read by trace_id (point lookup) or service+time range (scan). Columnar (ClickHouse, Cassandra with time-series schema): compress tags/attributes column-wise (high compression for repeated service names, status codes). Point lookup: index on trace_id (B-tree or hash). Range query: partition by (service, hour) — scan only relevant partitions. Compare with row-oriented (Elasticsearch): better for full-text search on span tags but 3-5× more storage. Jaeger v2 uses ClickHouse; Tempo uses object storage (S3) with trace_id index in cache. Storage math: 10M spans/sec × 1% sample × 500 bytes × 86400 sec = ~430 GB/day.",
      "level": "staff"
    },
    {
      "question": "How do you manage cardinality in span tags?",
      "answer": "High-cardinality tags (user_id, request_id, URL path with IDs) explode storage and index size. Rules: (1) Never index unbounded tags — store but don't index. (2) Allowlist indexable tags: service, operation, status, http.status_code. (3) Sample high-cardinality tags separately (store in object storage, not indexed). (4) Metrics for cardinality: track unique tag values per hour — alert if > 10K. (5) PII scrubbing: strip user emails, tokens from tags before storage (processor in collector pipeline). OpenTelemetry attribute limits: max 128 attributes per span, 128 char value length.",
      "level": "staff"
    },
    {
      "question": "Design the collector pipeline architecture.",
      "answer": "OpenTelemetry Collector: receivers (OTLP, Jaeger, Zipkin) → processors (batch, tail_sampling, attribute scrub) → exporters (ClickHouse, Tempo, Jaeger). Agent (DaemonSet per node): lightweight, forwards to central collector. Central collector: tail sampling decision, batching, export. Pipeline: receive → batch (reduce write amplification) → tail_sample (keep errors) → scrub PII → export. Backpressure: if exporter slow, collector queues — monitor queue depth, drop with metric if exceeded (prefer losing traces over OOM). Scale collectors horizontally — stateless except tail sampling buffer (shard by trace_id hash for tail sampling state).",
      "level": "senior"
    },
    {
      "question": "How do you query 'show me slow requests to checkout in the last hour'?",
      "answer": "Requires indexed query on (service, operation, duration, timestamp) — not just trace_id lookup. Schema: partition by (service, date, hour). Index: (service, operation, duration_bucket, timestamp). Query: SELECT trace_id FROM spans WHERE service='checkout' AND duration > 2000ms AND timestamp > now()-1h LIMIT 100. Then fetch full trace by trace_id (second query). Pre-aggregate: continuous query materializes slow-request trace_ids. Alternative: derive from metrics (histogram of checkout latency) → exemplars link to trace_id for specific slow request. Don't scan all spans — use metrics for aggregation, traces for drill-down.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Basic tracing (Jaeger all-in-one)",
      "description": "OpenTelemetry SDK in services. Jaeger agent + collector + Cassandra/Elasticsearch storage. 1% head sampling. Trace ID lookup only.",
      "components": [
        "OTel SDK",
        "Jaeger collector",
        "Cassandra/ES storage",
        "Head sampling 1%",
        "Trace ID UI"
      ],
      "trigger": "Storage cost explodes at 10M spans/sec; need tail sampling and columnar storage"
    },
    {
      "phase": "Phase 2 — Production pipeline with tail sampling",
      "description": "OTel Collector with tail sampling processor (keep all errors + p99 latency). ClickHouse for columnar storage. Agent DaemonSet per K8s node. Metrics exemplars linking to traces.",
      "components": [
        "OTel Collector",
        "Tail sampling",
        "ClickHouse",
        "K8s DaemonSet agents",
        "Exemplars"
      ],
      "trigger": "Query patterns exceed trace_id lookup — need service/latency search"
    },
    {
      "phase": "Phase 3 — Hyperscale with tiered storage",
      "description": "Tempo-style object storage (S3) for traces with hot cache (Redis) for recent trace_ids. Continuous aggregation for slow-request indexing. Adaptive sampling based on error rate. Trace-driven alerting.",
      "components": [
        "S3 tiered storage",
        "Redis hot cache",
        "Adaptive sampling",
        "Slow-request index",
        "Trace alerting"
      ],
      "trigger": "7-day retention at scale exceeds $100K/month — need S3 tiering"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Trace ingestion availability",
        "target": "99.9%",
        "rationale": "Tracing loss during outage = blind to production issues"
      },
      {
        "metric": "Trace query latency (by trace_id)",
        "target": "< 2s p99",
        "rationale": "On-call needs fast drill-down during incidents"
      },
      {
        "metric": "Sampling coverage of errors",
        "target": "100%",
        "rationale": "Tail sampling must capture every error trace"
      },
      {
        "metric": "Span ingestion lag",
        "target": "< 30s p99",
        "rationale": "Traces must appear in UI within seconds of request"
      }
    ],
    "incidents": [
      {
        "scenario": "Collector OOM during traffic spike",
        "detection": "Collector pods restarting; span drop rate > 1%; queue depth maxed",
        "mitigation": "Scale collectors horizontally; increase memory limits; reduce head sample rate temporarily; enable drop policy on queue overflow"
      },
      {
        "scenario": "Storage cost doubles in one month",
        "detection": "ClickHouse/S3 bill spike; cardinality alert on new high-cardinality tag",
        "mitigation": "Identify new tag source (bad instrumentation deploy); add attribute processor to drop/scrub; reduce sample rate; shorten retention"
      },
      {
        "scenario": "Broken trace propagation after service migration",
        "detection": "Orphan span rate > 20%; traces appear as disconnected fragments",
        "mitigation": "Verify traceparent header forwarding through new proxy/LB; check gRPC metadata propagation; rollback instrumentation change"
      }
    ],
    "costDrivers": [
      "Storage: 10M spans/sec × 1% × 500B × 7 days ≈ 3 TB (largest cost with columnar compression)",
      "Collector compute: scales with ingestion rate — modest vs storage",
      "Indexed query storage: service/latency indexes add 20-30% overhead"
    ],
    "multiRegion": "Collectors are regional — spans stay in-region (data residency). Cross-region trace lookup: federated query across regional backends (slow) or replicate trace_id index globally. Tail sampling state is per-collector — shard by trace_id for consistency. Don't centralize all spans in one region — latency and compliance."
  }
} as any,
  title: "Design a Distributed Tracing System (like Jaeger / Zipkin)",
  order: 33,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Open by asking what observability depth they want. You&apos;ll need span instrumentation, collection, correlation into traces, and a UI for waterfall search — confirm whether service dependency graphs and alerting are in scope.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: if they say &apos;design Jaeger,&apos; ask whether they care about OpenTelemetry compatibility and sampling strategy.</p>
          </div>
          <ul>
          <li><strong>Instrument services</strong>: Inject trace context (trace_id, span_id, parent_span_id) into all inter-service network calls.</li>
          <li><strong>Collect spans</strong>: Emit span records representing standard units of work (start time, duration, tags, metadata) from every service.</li>
          <li><strong>Correlate traces</strong>: Reconstruct the full request flow across multiple downstream microservices using a unified trace_id.</li>
          <li><strong>Visualize traces</strong>: Present a waterfall and timeline visualization of spans showing detailed latency breakdowns.</li>
          <li><strong>Search traces</strong>: Enable searching by trace_id, service name, operation, duration, error status, and tags.</li>
          <li><strong>Service dependency graph</strong>: Discover and visualize topological service-to-service dependencies dynamically.</li>
          <li><strong>Alerting</strong>: Alert on anomalies (p99 latency spikes, high error ratios) detected within the trace telemetry stream.</li>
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
          <p>Tracing must stay off the critical path — call out the &lt;1% CPU and &lt;5% latency overhead budget early. Your interviewer will also ask about sampling: you can&apos;t store every span at scale.</p>
          <ul>
          <li><strong>Low Overhead</strong>: Tracing MUST add &lt; 1% CPU utilization and &lt; 5% latency overhead to the hot execution path.</li>
          <li><strong>High Throughput</strong>: Ingest 1M+ spans per second (every internal RPC or database lookup generates a span).</li>
          <li><strong>Sampling Control</strong>: Support head and tail-based adaptive sampling to balance diagnostic visibility and storage cost.</li>
          <li><strong>Scalability</strong>: Easily handle thousands of microservices and billions of telemetry spans daily.</li>
          <li><strong>Durability</strong>: Retain trace records for 7–14 days for comprehensive debugging and analytics.</li>
          <li><strong>Low Query Latency</strong>: Retrieve search results and specific trace IDs in &lt; 1 second.</li>
          <li><strong>Open Standards</strong>: Full compatibility with OpenTelemetry (OTel) conventions.</li>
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
          <p>Span volume explodes fast — run this math to justify head vs tail sampling. Unsampled ingest at 1M spans/sec is petabytes; sampling is a design requirement, not an optimization.</p>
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
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            We instrument services to emit spans with shared trace context, batch them through collectors, and index them for search. The diagram flows left-to-right: app code → agent/sidecar → collector → storage → query UI.</p>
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
          <p>Walk through the path a span takes from injection to visualization. Sampling decisions happen early — explain where and why.</p>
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
          <p>Show how services emit spans and how the query API retrieves a trace by ID — keep it minimal but concrete.</p>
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
              <li><strong>Relative Offsets</strong>: Store span duration and parent-child links from the SDK; the UI orders by tree structure, not wall-clock alone. OTLP export uses gRPC or HTTP/protobuf to collectors — not UDP.</li>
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
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>State the scale problem first: 500K req/s × 10 spans = 5M spans/sec — you cannot store everything (5 min)</li>
                <li>Draw three tiers: SDK propagation → per-host agent → central collector pipeline (6 min)</li>
                <li>Explain W3C traceparent header injection so child spans link into one trace tree (5 min)</li>
                <li>Propose hybrid sampling: head-based baseline + tail sampling that keeps all errors and p99 latency (5 min)</li>
                <li>Buffer with Kafka between collectors and columnar storage to absorb ingest spikes (4 min)</li>
              </ul>
            </li>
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
          <p>Head vs tail sampling, push vs pull collectors, and storage backend choices are the usual closing trade-offs.</p>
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
