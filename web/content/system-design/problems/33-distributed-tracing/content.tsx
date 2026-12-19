import Link from "@/components/link";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FormulaList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Microservices", calculation: "Derived", value: "2,000" },
  { metric: "Requests / sec (system-wide)", calculation: "Given baseline workload", value: "500K" },
  { metric: "Avg spans per trace", calculation: "Given (typical workload assumption)", value: "10" },
  { metric: "Total spans / sec", calculation: "500K req/s x 10 spans/request", value: "5M (before sampling)" },
  { metric: "Effective retained trace rate", calculation: "Target", value: "10% (1 in 10 traces)" },
  { metric: "Retained spans / sec", calculation: "5M x 10% retained-volume target", value: "500K" },
  { metric: "Avg span size", calculation: "Given (typical workload assumption)", value: "500 bytes" },
  { metric: "Raw span ingress bandwidth", calculation: "5M raw spans/sec x 500 bytes", value: "2.5 GB/s" },
  { metric: "Retained ingestion throughput", calculation: "500K retained spans x 500 bytes", value: "250 MB/s" },
  { metric: "Active traces in tail window", calculation: "500K req/s x 30 to 60 seconds", value: "15 to 30M trace contexts before per-span and state overhead" },
  { metric: "Tail-sampling buffer (30 to 60s)", calculation: "5M raw spans/sec x 500 bytes x 30 to 60 seconds", value: "~75 to 150 GB raw buffer" },
  { metric: "Logical storage / day (before compression)", calculation: "250 MB/s x 86400 = 21.6 TB", value: "21.6 TB" },
  { metric: "Logical retention (14 days, before compression)", calculation: "21.6 TB x 14 ≈ 302 TB", value: "~300 TB" },
];

const samplingRows = [
  { "Strategy": "Head-based (probabilistic)", "How It Works": "Decide at trace start (for example, sample 10% randomly)", "Pros": "Simple, low application overhead", "Cons": "May completely miss rare errors or low-volume endpoints" },
  { "Strategy": "Tail-based ⭐", "How It Works": "Collect all spans for a trace, buffer them, and decide after the trace completes", "Pros": "Can retain 100% of eligible error or highly latent traces", "Cons": "Requires temporary in-memory collector buffering" },
  { "Strategy": "Adaptive", "How It Works": "Adjust the retention rate dynamically per service or endpoint based on traffic", "Pros": "Improves coverage of low-traffic endpoints", "Cons": "Requires more complex control-plane logic" },
  { "Strategy": "Always-on for errors", "How It Works": "Retain every trace that reaches the tail-sampling decision stage and registers an error", "Pros": "Preserves complete diagnostic coverage for eligible error traces", "Cons": "Error-heavy services increase storage footprint" }
];

const tracingApiInterface = `export interface SpanEventLog {
  timestampUs: number;
  message: string;
  attributes?: Record<string, string | number | boolean>;
}

export interface SpanRecord {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  operationName: string;
  serviceName: string;
  serviceVersion?: string;
  environment?: string;
  startTimeUs: number;
  durationUs: number;
  statusCode: "OK" | "ERROR" | "UNSET";
  tags: Record<string, string | number | boolean>;
  logs?: SpanEventLog[];
  process?: {
    hostname?: string;
    ip?: string;
  };
}

export interface IngestSpansResponse {
  accepted: number;
  rejected: number;
  errors?: string[];
}

export interface Trace {
  traceId: string;
  spans: SpanRecord[];
  startTimeUs: number;
  durationUs: number;
  statusCode: "OK" | "ERROR" | "UNSET";
}

export interface TraceQueryResponse {
  traces: Trace[];
  nextPageToken?: string;
}

export interface TraceQueryFilter {
  serviceName?: string;
  operationName?: string;
  minDurationUs?: number;
  maxDurationUs?: number;
  tags?: Record<string, string | number | boolean>;
  startTimeUs: number;
  endTimeUs: number;
  limit?: number;
  pageToken?: string;
}

export interface ServiceDependencyEdge {
  parentService: string;
  childService: string;
  callCount: number;
  errorCount: number;
  p99LatencyMs: number;
}`;

const ingestSpanCode = `POST /api/v1/spans
Content-Type: application/json
[
  {
    "trace_id": "0af7651916cd43dd8448eb211c80319c",
    "span_id": "b7ad6b7169203331",
    "parent_span_id": "3a2fb4a1b3c4d5e6",
    "operation_name": "GET /api/users",
    "service_name": "user-service",
    "start_time_us": 1710320000000000,
    "duration_us": 12500,
    "status_code": "OK",
    "tags": { "http.method": "GET", "http.status_code": 200, "db.type": "postgresql" },
    "logs": [{ "timestamp_us": 1710320000005000, "message": "cache miss, querying DB" }]
  }
]

Response: 202 Accepted
{ "accepted": 1, "rejected": 0 }`;

const queryTracesCode = `GET /api/v1/traces?service=user-service&operation=GET+/api/users&minDurationUs=100000&maxDurationUs=5000000&limit=20&pageToken=next-opaque-token&startTimeUs=1710320000000000&endTimeUs=1710406400000000

GET /api/v1/traces/0af7651916cd43dd8448eb211c80319c`;

const serviceDepCode = `GET /api/v1/dependencies?startTimeUs=1710320000000000&endTimeUs=1710406400000000
Response: 200 OK
[
  { "parent": "api-gateway", "child": "user-service", "call_count": 150000, "error_count": 900, "p99_latency_ms": 180 },
  { "parent": "user-service", "child": "postgres-primary", "call_count": 120000, "error_count": 120, "p99_latency_ms": 75 }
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
    { "timestamp_us": 1710320000005000, "message": "cache_miss" },
    { "timestamp_us": 1710320000008000, "message": "db_query_complete", "attributes": { "rows": 1 } }
  ],
  "process": {
    "hostname": "user-svc-pod-abc123",
    "ip": "10.0.5.42"
  }
}`;

const cassandraSpanCode = `-- Trace lookup by trace_id
CREATE TABLE traces (
    trace_id        TEXT,
    span_id         TEXT,
    parent_span_id  TEXT,
    operation_name  TEXT,
    service_name    TEXT,
    service_version TEXT,
    environment     TEXT,
    start_time_us   BIGINT,
    duration_us     BIGINT,
    status_code     TEXT,
    tags            MAP<TEXT, TEXT>,
    logs_json       TEXT,
    process_json    TEXT,
    PRIMARY KEY (trace_id, span_id)
) WITH default_time_to_live = 1209600;  -- Auto expire in 14 days

-- Secondary lookup table for service/operation/time/duration queries
CREATE TABLE service_operations (
    service_name      TEXT,
    operation_name    TEXT,
    hour_bucket       TEXT,
    duration_bucket   INT,
    start_time_us     BIGINT,
    trace_id          TEXT,
    span_id           TEXT,
    duration_us       BIGINT,
    status_code       TEXT,
    PRIMARY KEY ((service_name, operation_name, hour_bucket, duration_bucket), start_time_us, trace_id, span_id)
) WITH CLUSTERING ORDER BY (start_time_us DESC) AND default_time_to_live = 1209600;`;

const clickHouseSpanCode = `CREATE TABLE spans (
    trace_id        String,
    span_id         String,
    parent_span_id  String,
    operation_name  LowCardinality(String),
    service_name    LowCardinality(String),
    service_version LowCardinality(String),
    environment     LowCardinality(String),
    start_time      DateTime64(6),
    duration_us     UInt64,
    status_code     LowCardinality(String),
    tags            Map(String, String),
    logs_json       String,
    process_json    String
) ENGINE = MergeTree
PARTITION BY toStartOfHour(start_time)
ORDER BY (service_name, operation_name, start_time, trace_id, span_id)
TTL start_time + INTERVAL 14 DAY;`;

const kafkaEventDesign = `Topic: spans-raw
  Partitions: 128 # Partitioned by trace_id so all spans for one trace reach the same tail-sampling consumer partition
  Partition key: trace_id
  Retention: 24 hours # Durable buffer before the tail-sampling and storage stages
  Replication factor: 3
  Min insync replicas: 2

Topic: spans-sampled # Output after the tail-sampling decision
  Partitions: 64
  Partition key: trace_id # Preserves complete trace locality for downstream reconstruction
  Retention: 14 days

Topic: span-metrics # Low-volume aggregates derived before trace sampling
  Partitions: 64
  Partition key: service_name
  Retention: 24 hours
  Producers: Central Collector metrics processor
  Contains: request counts, error counts, latency histogram buckets, and parent-to-child edge counts

Producer:
  Source: OpenTelemetry Collector exporting batched spans via OTLP to Kafka
  Span Schema: "{ trace_id, span_id, parent_span_id, service_name, operation, duration_us, status_code, tags }"

Consumer Groups:
  tail-sampler: Buffers each trace for 30 to 60 seconds, retains all eligible errors and latency outliers, and emits retained spans to spans-sampled
  trace-writer: Writes retained spans from spans-sampled to Cassandra by trace_id for bounded trace reconstruction
  span-writer: Writes retained spans from spans-sampled to ClickHouse in batches for analytical scans and retained-span storage
  search-indexer: Indexes curated low-cardinality attributes from spans-sampled into Elasticsearch / OpenSearch for flexible search
  dependency-graph: Consumes lightweight 100%-coverage parent-to-child edge summaries from span-metrics and updates the Redis service adjacency list
  metrics-aggregator: Consumes lightweight 100%-coverage latency/error aggregates from span-metrics and uses Apache Flink to compute p50 and p99 metrics into ClickHouse

Ingestion Pipeline:
  Path: "SDK to Node Agent to Central Collector to Kafka spans-raw to Tail Sampler to Kafka spans-sampled to Storage"
  Head sampling: Optional 10% baseline mode when full-fidelity tail sampling is not required. Use it as a separate mode for the stream.
  Tail sampling: Canonical production path receives the full spans-raw stream for error and latency-aware decisions
  Dedupe key: (trace_id, span_id) so retried deliveries do not create duplicate spans
  Dead Letter Queue: spans-raw-dlq after 3 delivery retries
  Alerting: Trigger warning when consumer lag exceeds 60 seconds`;

export const content: ProblemContent = {
  slug: "33-distributed-tracing",
  quickCard: {
    kind: "hld",
    archetype: "A write-heavy span firehose where sampling is mandatory. Kafka and a 30 to 60 second tail-sampling window keep every error trace while cutting storage.",
    decisions: [
      { choice: "Tail sampling behind Kafka as the canonical path", why: "Buffering each trace lets the sampler keep all eligible errors and p99 outliers. Head sampling stays a cheaper mode." },
      { choice: "Partition `spans-raw` by `trace_id`", why: "All spans of one trace reach the same tail-sampling consumer partition, so the decision sees the complete trace." },
      { choice: "W3C `traceparent` propagation", why: "The SDK injects trace ID and parent span ID into HTTP, gRPC and message headers so child spans share one trace." },
      { choice: "Cassandra by `trace_id` plus ClickHouse for analytics", why: "Cassandra gives bounded trace lookups, while ClickHouse columnar compression handles duration and service scans." },
      { choice: "Index only low-cardinality tags", why: "Allowlist service, operation, environment and status. User IDs stay in the raw payload and PII is scrubbed in the collector." },
    ],
    numbers: [
      { label: "raw spans per second", value: "5M" },
      { label: "retained trace rate", value: "10%" },
      { label: "tail-sampling buffer window", value: "30 to 60 seconds" },
      { label: "trace search latency SLO", value: "< 1s p99" },
    ],
    failures: [
      { what: "Collector out-of-memory crash during a traffic spike", fix: "Scale collector pods out, raise memory, throttle head sampling and gracefully shed non-sampled spans on queue overflow." },
      { what: "Orphan span rate above 20% after a service migration", fix: "Check that gateways and meshes forward `traceparent`, confirm gRPC metadata propagation and roll back incomplete instrumentation." },
      { what: "Storage cost doubles in one billing cycle", fix: "Find the unparameterized tag from a recent deploy, strip it with a collector attribute processor, then tune sampling and retention." },
    ],
    followUps: [
      "How do you find slow checkout requests in the last hour without scanning all span storage?",
      "Spans arrive out of order and some are lost. How is a trace assembled and flagged incomplete?",
      "How do you keep tail sampling correct at 10M spans per second across many collectors?",
    ],
  },
  category: "observability-devops",
  difficulty: "medium",
  companies: ["Uber", "Google", "Netflix", "Microsoft"],
  apiErrorDomains: ["search"],
  relatedConcepts: [
    "29-observability-and-distributed-tracing",
    "33-time-series-and-metrics-storage",
    "04-scaling-0-to-1m-users",
    "31-system-design-interview-patterns"
  ],
  seniorDepth: {
    slug: "33-distributed-tracing",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Key observability pillar: explain the trace and span model, context propagation using W3C Trace Context, trade-offs between head and tail sampling, and how traces assemble asynchronously from spans.",
      arch50: "Detail storage backend trade-offs between columnar stores and inverted indexes, cardinality control, and correlation across metrics, logs, and traces as the three pillars of observability.",
      arch75: "Staff-level discussion: analyze sampling bias, PII scrubbing in span attributes, tail sampling at 10M spans per second, and trace-driven alerting."
    },
    preamble: {
      prompt: "Design a distributed tracing system (like Jaeger or Zipkin) that collects spans from microservices, assembles them into traces, supports head-based and tail-based sampling, and stores and queries traces efficiently for debugging production issues.",
      clarifyingQuestions: [
        {
          question: "What is the expected scale in terms of spans per second and retention window?",
          why: "A 10M spans per second stress scenario with a 1% head-sampled mode produces 100K spans per second retained in that lower-cost mode, while the canonical full-fidelity path targets about 10% average retained volume. This demonstrates why the storage tier and indexing strategy must be decoupled from raw ingestion."
        },
        {
          question: "Should we optimize for head-based sampling, tail-based sampling, or an adaptive approach?",
          why: "Head sampling introduces minimal overhead but misses rare anomalies, whereas tail sampling captures all errors at the cost of memory buffering."
        },
        {
          question: "What are the primary query patterns across trace identifiers, service names, and latency boundaries?",
          why: "Direct trace ID lookups are bounded by the number of spans in the trace, while multi-dimensional range queries across services and latency boundaries require indexed columnar storage."
        },
        {
          question: "How should traces integrate with existing metrics and log aggregation platforms?",
          why: "Metrics exemplars directly reference trace identifiers, while structured logs embed trace IDs to unify telemetry across the three observability pillars."
        }
      ],
      inScope: [
        "Span and trace data model",
        "Context propagation (W3C Trace Context)",
        "Head-based and tail-based sampling",
        "Trace assembly from distributed spans",
        "Columnar storage for span data",
        "Query by trace ID and service/latency"
      ],
      outOfScope: [
        "Low-level bytecode manipulation in APM language runtimes",
        "General metrics aggregation and log search systems (covered in Distributed Metrics Aggregation and Log Aggregation and Search). Trace-derived latency, error, and dependency aggregates needed by this tracing system remain in scope.",
        "Real-time anomaly detection and root-cause machine learning engines"
      ],
      assumptions: [
        "5M raw spans/sec baseline with a 10% retained-volume target. The 10M spans/sec scenario is the staff stress case.",
        "14-day trace retention target, with shorter hot tiers possible",
        "2,000 microservices at the system scale, avg 10 spans per trace",
        "Avg span size: 500 bytes (tags + metadata)"
      ]
    },
    probes: [
      {
        question: "How does span propagation work across service boundaries?",
        answer: "Context propagation across service boundaries relies on the W3C Trace Context standard, specifically the traceparent header containing the version, 128-bit trace ID, 64-bit parent span ID, and trace flags, accompanied by an optional vendor-specific tracestate header. When an upstream service initiates an outbound HTTP or gRPC call, the OpenTelemetry SDK creates a child span and injects the traceparent header into the request metadata. For asynchronous message queues, the same trace context is propagated in message headers so the consumer can create a child span or a linked span for the asynchronous work. The downstream service extracts this header upon receipt and starts a new span referencing the received span ID as its parent, ensuring the same trace ID persists across the entire distributed execution graph. Optional W3C Baggage key-value pairs such as tenant identifiers can travel alongside trace context, though high-cardinality and sensitive user identifiers should be avoided to prevent data leaks. If any intermediate proxy or uninstrumented service drops the header, subsequent spans become orphan records lacking parent references, making continuous tracking of orphan span rates essential for pipeline health.",
        level: "senior"
      },
      {
        question: "Head sampling vs tail sampling trade-offs?",
        answer: "Head-based sampling makes an irrevocable sampling decision at the root span when a request enters the system. A 1% or 10% head sample adds little buffering overhead, but it can discard rare failures and latency anomalies before their outcomes are known. Tail-based sampling instead routes the full spans for each trace to a decision stage that buffers them for 30 to 60 seconds. This lets the collector evaluate the complete trace and retain 100% of eligible error traces, slow execution paths exceeding the p99 threshold, or targeted high-value customer flows. The recommended production path sends the full-fidelity stream to Kafka before tail sampling so the decision stage can apply error and latency policies. Head-based sampling remains a lower-cost mode for workloads where complete tail-sampling fidelity is not required.",
        level: "senior"
      },
      {
        question: "How are traces assembled from spans arriving out of order?",
        answer: "Because microservices emit telemetry asynchronously across different network paths, spans inevitably arrive out of order at the ingestion layer. Collectors group spans by their common trace ID and use parent span IDs to assemble the directed acyclic execution tree. The root span is identified because it has no parent pointer. Collectors buffer spans in memory by trace ID and wait either for the root span to finish reporting its total duration or for the 30 to 60 second sliding assembly window to expire. When reconstructing the tree, the engine indexes spans by span ID and traverses parent pointers back to the root. If a child span arrives before its parent, the collector temporarily retains it in the assembly buffer. When spans are permanently lost because of network drops, the collector flushes the partial trace with an incomplete status flag. Furthermore, rather than relying on wall-clock timestamps that may suffer from inter-host clock skew, the visualization engine uses authoritative parent-child relationships to determine logical execution hierarchy.",
        level: "senior"
      },
      {
        question: "Why columnar storage for trace data?",
        answer: "Trace telemetry is predominantly write-heavy append traffic that requires two distinct access patterns. The first is a single-trace lookup by trace ID, which should resolve to a bounded partition or indexed point lookup. The second is a filtered range query across service names, operation names, duration windows, and time. Columnar storage backends like ClickHouse excel at the second workload because repetitive strings like service names, environment tags, and HTTP status codes compress well along columnar blocks. A dedicated trace ID index or trace-oriented lookup store handles the first workload, while time and service partitions prune the second workload. In comparison, document stores like Elasticsearch provide flexible full-text indexing over nested attributes but require three to five times more disk space. Modern architectures like Grafana Tempo store raw compressed span blocks directly in cloud object storage while maintaining lightweight trace ID indexes in memory or Redis, keeping daily storage requirements economical even when ingesting tens of millions of spans per day.",
        level: "staff"
      },
      {
        question: "How do you manage cardinality in span tags?",
        answer: "High-cardinality attributes such as unique user identifiers, request IDs, and unparameterized URL paths with embedded IDs can rapidly exhaust indexing memory and inflate storage costs. To prevent index explosion, systems enforce strict indexing policies. First, unbounded identifiers are persisted in raw span payloads but excluded from search indexes. Second, indexing is restricted to a curated allowlist of low-cardinality fields such as service name, operation, deployment environment, and HTTP status code. Third, collector pipelines continuously monitor unique tag counts per hour and trigger alerts when cardinality exceeds ten thousand distinct values. Fourth, dedicated collector processors scrub sensitive personal data including emails, authorization tokens, and credentials before persistence. Finally, the instrumentation layer enforces OpenTelemetry attribute bounds, restricting spans to a maximum of 128 attributes with value lengths capped at 128 characters.",
        level: "staff"
      },
      {
        question: "Design the collector pipeline architecture.",
        answer: "The collector architecture follows a multi-tier pipeline based on OpenTelemetry standards, comprising node-local agents and a scalable central collector pool. Local agents run as Kubernetes DaemonSets to receive telemetry from co-located application containers over lightweight local connections and perform initial batching. In the canonical production path, they forward full-fidelity spans to central collectors, which publish them to the trace-keyed spans-raw Kafka topic. A tail-sampling consumer then buffers spans for 30 to 60 seconds and evaluates the complete trace before emitting retained spans to spans-sampled. Attribute processors scrub sensitive fields before storage indexing. To handle downstream storage latency spikes, collectors use bounded queues and Kafka as the durable backpressure boundary. If raw ingestion itself becomes saturated, the system can enter a documented degraded mode that lowers sampling coverage rather than silently claiming 100% error retention. Because spans are partitioned by trace_id, all spans for one trace converge on the same tail-sampling consumer partition.",
        level: "senior"
      },
      {
        question: "How do you query slow requests to checkout in the last hour?",
        answer: "Locating slow requests to a specific service requires a compound query across service name, operation, duration, and timestamp boundaries rather than a simple point lookup. The Cassandra lookup table partitions by service, operation, hour, and duration bucket, while clustering by start time and trace identifiers. The query engine first enumerates the relevant duration buckets and hourly partitions before fetching candidate trace IDs. The query engine first identifies candidate trace IDs by querying the index for checkout spans whose duration exceeds two seconds within the target time window, and then performs a secondary point fetch to assemble the full trace graphs for those IDs. To accelerate latency investigations at high scale, systems combine trace data with metrics exemplars. When Prometheus or OpenTelemetry metric histograms record latency outliers, they record exemplar trace IDs directly inside metric buckets, allowing engineers to transition instantly from aggregate latency graphs to exact trace waterfalls without executing heavy full-table scans across span storage.",
        level: "staff"
      }
    ],
    evolution: [
      {
        phase: "Phase 1: Basic Tracing with OpenTelemetry and Jaeger",
        description: "Deploy the OpenTelemetry SDK across microservices alongside a lightweight Jaeger agent, central collector, and Cassandra or Elasticsearch storage. Implement 1% probabilistic head-based sampling and support direct trace ID lookups as the initial low-cost architecture.",
        components: [
          "OTel SDK",
          "Jaeger collector",
          "Cassandra/ES storage",
          "Head sampling 1%",
          "Trace ID UI"
        ],
        trigger: "Storage cost escalates at high throughput, creating an urgent need for tail-based sampling and columnar storage."
      },
      {
        phase: "Phase 2: Production Pipeline with Tail Sampling",
        description: "Deploy central OpenTelemetry Collectors with Kafka-backed tail sampling so full-fidelity spans can be buffered before the sampling decision. Retain eligible failed requests and p99 latency outliers, introduce ClickHouse for columnar compression, run node-level DaemonSet agents, and link metrics exemplars to trace records.",
        components: [
          "OTel Collector",
          "Tail sampling",
          "ClickHouse",
          "K8s DaemonSet agents",
          "Exemplars"
        ],
        trigger: "Query patterns expand beyond simple trace ID lookups to multi-dimensional queries across service names, operations, and latency boundaries."
      },
      {
        phase: "Phase 3: Hyperscale Tiered Storage and Adaptive Control",
        description: "Adopt Tempo-style object storage on S3 for raw span blocks while maintaining an in-memory Redis index for active trace lookups. Implement continuous background aggregations for slow-request discovery, automated PII sanitization, and adaptive sampling tuned to traffic fluctuations.",
        components: [
          "S3 tiered storage",
          "Redis hot cache",
          "Adaptive sampling",
          "Slow-request index",
          "Trace alerting"
        ],
        trigger: "Extended retention costs across petabyte-scale trace volumes require aggressive tiered storage architectures."
      }
    ],
    operational: {
      slos: [
        {
          metric: "Trace ingestion availability",
          target: "99.9%",
          rationale: "Tracing loss during an active outage leaves operators blind to production issues."
        },
        {
          metric: "Trace search latency",
          target: "< 1s p99",
          rationale: "Filtered trace discovery must remain responsive during active incidents."
        },
        {
          metric: "Trace reconstruction latency",
          target: "< 2s p99",
          rationale: "Complete waterfall reconstruction is more expensive than simple indexed search."
        },
        {
          metric: "Sampling coverage of errors",
          target: "100%",
          rationale: "The full-fidelity tail-sampling path must reliably retain every trace that reaches the decision stage with an error, subject to the stated overload and degraded-mode policy and excluding telemetry that was already irretrievably lost upstream."
        },
        {
          metric: "Span ingestion freshness",
          target: "< 90s p99",
          rationale: "The tail-sampling window can wait up to 60 seconds before committing a trace, leaving additional budget for Kafka scheduling, indexing, and persistence before the trace becomes queryable."
        }
      ],
      incidents: [
        {
          scenario: "Collector out-of-memory crash during traffic spike",
          detection: "Collector pods experience crash loops, span drop rates exceed 1%, and queue buffer limits reach capacity.",
          mitigation: "Scale collector pods horizontally, increase memory allocations, temporarily throttle head sampling rates, and enforce graceful shedding of non-sampled spans on queue overflow."
        },
        {
          scenario: "Storage cost doubles within a single billing cycle",
          detection: "Cloud storage invoices spike unexpectedly and cardinality monitors alert on unindexed dynamic tag explosion.",
          mitigation: "Identify the unparameterized attribute from recent deployments, apply collector attribute processors to strip the offending tag, adjust sampling rates, and shorten retention windows."
        },
        {
          scenario: "Broken trace propagation following service migration",
          detection: "Orphan span rates exceed 20% and traces render as fragmented, disconnected trees.",
          mitigation: "Verify that upstream API gateways and service meshes forward the traceparent header, confirm gRPC metadata propagation across transport boundaries, and roll back incomplete instrumentation releases."
        }
      ],
      costDrivers: [
        "Raw Kafka buffer: 5M raw spans/sec x 500 bytes x 86,400 seconds ≈ 216 TB/day before compression and replication. With replication factor 3, broker storage capacity must account for roughly 648 TB/day before compression, overhead, and retention headroom. At the 10M spans/sec staff stress case, these figures approximately double.",
        "Storage cost example: Ingesting 10M spans per second with 1% sampling and 500 bytes per span produces approximately 3 TB of compressed columnar storage over 7 days under the stated compression assumption. This is a lower-retention cost scenario than the canonical 14-day planning model.",
        "Collector Compute: Node-local agents and central collector pods scale with ingestion rates, requiring modest compute relative to storage.",
        "Secondary Search Indexes: Inverted indexes over service names, operations, and durations add approximately 20% to 30% storage overhead."
      ],
      multiRegion: "Deploy regional collector clusters to maintain telemetry within geographic compliance boundaries and avoid cross-region network egress costs. For cross-region trace investigations, use federated query coordinators that query regional storage engines on demand or replicate a centralized trace ID lookup index globally. Within each region, use consistent hashing on the trace ID so spans for an individual trace converge on the same collector pod for tail-sampling evaluation. If a single trace crosses regions, preserve regional residency and use a federated trace assembly path rather than forcing cross-region raw-span movement."
    }
  },
  title: "Design a Distributed Tracing System (like Jaeger / Zipkin)",
  order: 33,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Open by clarifying the expected observability depth with the interviewer. Essential capabilities include span instrumentation, pipeline collection, correlation into end-to-end traces, and a waterfall search interface, while verifying whether automated service dependency graphs and latency anomaly alerts are within project scope.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              In the room: if asked to design Jaeger or Zipkin, verify early whether the interviewer prioritizes OpenTelemetry standard compliance, specific storage engines, and head vs tail sampling mechanics.
            </p>
          </div>
          <ul>
            <li><strong>Instrument services</strong>: Inject trace context including trace identifiers, span identifiers, and parent references into all inter-service network calls.</li>
            <li><strong>Collect spans</strong>: Emit structured span records representing standard units of execution containing start times, durations, tags, and runtime metadata from every service.</li>
            <li><strong>Correlate traces</strong>: Reconstruct the full request flow across multiple downstream microservices using a unified trace identifier.</li>
            <li><strong>Visualize traces</strong>: Present waterfall and timeline visualizations of spans that display clear execution hierarchies and latency breakdowns.</li>
            <li><strong>Search traces</strong>: Enable multi-attribute searching across trace identifiers, service names, operations, duration boundaries, error statuses, and custom tags.</li>
            <li><strong>Service dependency graph</strong>: Discover and visualize topological service-to-service communication dependencies dynamically.</li>
            <li><strong>Alerting</strong>: Trigger notifications on latency outliers and elevated error rates detected within the streaming trace telemetry path.</li>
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
            Telemetry collection must never impede user-facing traffic. Call out the strict budget of less than 1% additional CPU utilization and less than 5% latency overhead on the application hot path early, and emphasize that intelligent sampling is an architectural requirement to control storage scale.
          </p>
          <ul>
            <li><strong>Low Overhead</strong>: Tracing must introduce strictly less than 1% additional CPU utilization and less than 5% latency overhead to the critical execution path.</li>
            <li><strong>High Throughput</strong>: The capacity baseline processes 5,000,000 raw spans per second system-wide, with the architecture scaling to the 10,000,000 spans per second staff stress case.</li>
            <li><strong>Sampling Control</strong>: Support head-based, tail-based, and adaptive sampling strategies to balance diagnostic visibility against infrastructure cost.</li>
            <li><strong>Scalability</strong>: Horizontally scale across thousands of microservices generating billions of telemetry events daily.</li>
            <li><strong>Durability</strong>: Retain trace records for 14 days in the canonical planning model, with shorter hot-query tiers permitted when older data is retained more cheaply.</li>
            <li><strong>Low Query Latency</strong>: Return trace search results in less than 1 second, and complete trace waterfall reconstructions in less than 2 seconds.</li>
            <li><strong>Open Standards</strong>: Maintain full compatibility with OpenTelemetry data models and W3C Trace Context specifications.</li>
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
            Telemetry volume grows rapidly in microservice architectures. Calculating raw vs sampled throughput demonstrates why sampling is a core system requirement rather than an optional optimization, because ingesting millions of spans per second without filtering creates unsustainable petabyte-scale storage costs.
          </p>
          <CapacityTable rows={capacityRows} />
          <FormulaList items={[
            { label: "Ingestion Volume (Sampled)", formula: String.raw`500{,}000\mathrm{\ spans/sec} \times 500\mathrm{\ bytes/span} = 250\mathrm{\ MB/s}` },
            { label: "Daily Storage Volume", formula: String.raw`250\mathrm{\ MB/s} \times 86{,}400\mathrm{\ seconds} = 21.6\mathrm{\ TB\ per\ day}`, note: "Raw JSON before compression" },
            { label: "Columnar ClickHouse Compression", formula: String.raw`21.6\mathrm{\ TB/day} \div (5\text{--}10) \approx 3\mathrm{\ TB/day}`, note: "Highly compressed ClickHouse schemas reduce this by ~5–10x" },
          ]} />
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
            Microservices emit telemetry with shared trace context, transmitting spans through node-level agents into a centralized collector tier that batches and buffers the full-fidelity stream through Kafka before tail sampling, then indexes retained records into columnar storage and search backends for interactive visualization.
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
            <h3>Telemetry Pipeline Overview</h3>
            <p>
              Distributed tracing follows a span from context injection through agent aggregation, durable message buffering, tail-sampling decisions, and storage indexing. A lower-cost head-sampled mode is available when full-fidelity tail sampling is not required.
            </p>
          </section>

          <section>
            <h3>1. Trace Context Propagation</h3>
            <p>
              Distributed tracing relies on passing trace context across process boundaries. When an upstream service initiates an outbound call, the instrumentation SDK generates a globally unique <code>trace_id</code> and a local <code>span_id</code>, then injects metadata into the transport layer following the W3C Trace Context standard.
            </p>
            <p>The W3C traceparent structure is <code>traceparent: {"{version}"}-{"{trace-id}"}-{"{parent-span-id}"}-{"{trace-flags}"}</code>.</p>
            <CodeBlock language="http" code={`traceparent: 00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01`} />
            <ContentTable
              headers={["Field", "Format and meaning"]}
              rows={[
                { field: "version", format: "2 hex characters (currently 00)" },
                { field: "trace-id", format: "32 hex characters (globally unique per request flow)" },
                { field: "parent-span-id", format: "16 hex characters (identifies the caller&apos;s active span)" },
                { field: "trace-flags", format: "8-bit bitmap (01 indicates the trace is marked for sampling)" },
              ]}
            />
            <p>
              Upon receiving the request, the downstream service extracts the <code>traceparent</code> header, preserves the <code>trace_id</code>, and instantiates a child span whose parent reference points directly to the caller&apos;s <code>span_id</code>.
            </p>
          </section>

          <section>
            <h3>2. Advanced Sampling Strategies ⭐</h3>
            <p>
              Ingesting 5M raw spans per second creates severe network bandwidth and storage overhead. To balance operational visibility with infrastructure cost, production systems implement a multi-layered hybrid sampling model.
            </p>
            <ContentTable
              headers={["Strategy", "How It Works", "Pros", "Cons"]}
              rows={samplingRows}
            />
            <p>
              <strong>Optimal Production Mix:</strong> The canonical diagnostic path sends the full-fidelity span stream into the tail-sampling stage. It targets an average retained volume of about 10% while retaining eligible error traces and latency outliers. A separate 10% head-based mode remains available when lower overhead is more important than complete tail-sampling fidelity. Adaptive policies can increase retention during incidents.
            </p>
          </section>

          <section>
            <h3>3. Storage Engine Trade-offs</h3>
            <p>
              Selecting the appropriate persistence backend establishes the baseline for query latency, retention economics, and operational complexity across high-throughput telemetry workloads.
            </p>
            <ul>
              <li><strong>Elasticsearch / OpenSearch</strong>: Indexes span attributes and tags into inverted indices, enabling flexible multi-attribute queries and rapid full-text searches. However, indexing overhead requires significant CPU and memory resources, driving high infrastructure expenses at scale.</li>
              <li><strong>Cassandra</strong>: Delivers high write throughput with native time-to-live expiration per row. However, query capabilities are strictly limited to known primary keys, requiring queries to supply the exact <code>trace_id</code> or maintain separate lookup tables.</li>
              <li><strong>ClickHouse</strong>: Employs columnar compression that typically achieves 5 to 10 times greater data compaction than Elasticsearch. It provides exceptional performance for analytical scans and duration aggregations, making it a primary choice for high-volume span persistence.</li>
              <li><strong>Object Store with Compact Index (Grafana Tempo) ⭐</strong>: Persists immutable span blocks directly into object storage such as Amazon S3 or Google Cloud Storage, while maintaining lightweight Bloom filter or Redis indexes mapping <code>trace_id</code> to storage chunk paths. This architecture reduces storage expenditures up to 100-fold and supports cost-effective long-term retention.</li>
            </ul>
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              A partitioned event buffer decoupled through <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link> isolates collectors from ingestion backpressure, absorbs traffic bursts, and enables downstream workers to process raw and sampled telemetry independently.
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
            <h3>Tracing Domain Type Definitions</h3>
            <p>
              Strong typing across the instrumentation SDK, ingestion collector endpoints, and analytical query interfaces standardizes span serialization and trace assembly.
            </p>
            <CodeBlock language="typescript" code={tracingApiInterface} />
          </section>

          <section>
            <h3>1. Ingest Spans (Collector API)</h3>
            <p>
              Services push batched spans over HTTP or gRPC using OpenTelemetry protocols to node agents or centralized collectors.
            </p>
            <CodeBlock language="http" code={ingestSpanCode} />
          </section>

          <section>
            <h3>2. Query Traces</h3>
            <p>
              Operational dashboards query traces by service, operation, and duration bounds, or fetch complete span waterfalls by trace ID.
            </p>
            <CodeBlock language="http" code={queryTracesCode} />
          </section>

          <section>
            <h3>3. Service Dependency Discovery</h3>
            <p>
              Background streaming workers aggregate parent-to-child span links to build topological dependency graphs across microservices.
            </p>
            <CodeBlock language="http" code={serviceDepCode} />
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
            <p>
              Individual spans encapsulate operational metadata, microsecond timing precision, key-value tags, and chronological event logs.
            </p>
            <CodeBlock language="json" code={spanSchemaCode} />
          </section>

          <section>
            <h3>Cassandra Schema Design</h3>
            <p>
              The primary table organizes spans by trace identifier, while secondary lookup tables partition service operations by start time and duration bucket for filtered range scans. Both tables use the same 14-day retention policy. Because the in-memory domain allows string, numeric, and boolean tag values, collectors normalize those values to strings when writing the Cassandra MAP and ClickHouse Map columns.
            </p>
            <CodeBlock language="sql" code={cassandraSpanCode} />
          </section>

          <section>
            <h3>ClickHouse Schema for Analytical Queries</h3>
            <p>
              ClickHouse stores retained spans in a time-partitioned columnar table for service, operation, duration, and latency analysis. The trace-oriented Cassandra table remains optimized for bounded trace reconstruction, while ClickHouse handles analytical scans over the retained span population.
            </p>
            <CodeBlock language="sql" code={clickHouseSpanCode} />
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
              { "Scenario Concern": "Collector Overload", "System Solution Design": "OpenTelemetry agents implement backpressure, buffering up to 500 spans locally before applying the configured overload policy. The canonical full-fidelity path relies on the durable Kafka buffer and an explicit degraded mode when capacity is exhausted, preserving error traces first and shedding only the lowest-priority telemetry when the bounded buffer is full." },
              { "Scenario Concern": "Storage Ingestion Failures", "System Solution Design": "Stateless collector pools stream events to a highly durable, partitioned Kafka cluster before committing records to ClickHouse or object storage." },
              { "Scenario Concern": "Application SDK Overhead", "System Solution Design": "SDK operations execute asynchronously, and local agent communication uses bounded buffers to prevent blocking the hot execution path." },
              { "Scenario Concern": "Unbounded Tag Cardinality", "System Solution Design": "Centralized collectors strip dynamic user-specific tags at ingestion, redirecting high-cardinality values to unindexed log strings." }
            ]}
          />

          <section>
            <h3>1. Handling Clock Skew Across Services ⭐</h3>
            <p>
              Microservices run on virtual hosts with independent system clocks. A skew of 150ms could make a child span appear to start before its parent span began, breaking timeline visualizations.
            </p>
            <ul>
              <li><strong>UI Adjustment</strong>: Use explicit parent-child relationships rather than wall-clock timestamps alone to render the execution tree sequentially.</li>
              <li><strong>Relative Offsets</strong>: The SDK records span duration alongside explicit parent-child links so that the visualization layer orders elements by tree structure rather than relying solely on wall-clock readings. Telemetry export uses reliable gRPC or HTTP protocols with protocol buffers to stream spans to collectors instead of lossy datagrams.</li>
              <li><strong>Clock Synchronization</strong>: Enforce network time protocol synchronization across cluster hosts to maintain clock skew under 10ms.</li>
            </ul>
          </section>

          <section>
            <h3>2. Trace Assembly Windows</h3>
            <p>
              Because spans arrive asynchronously and out of order across diverse microservices, the tail-sampling processor maintains an in-memory sliding assembly window of 30 to 60 seconds. When the root span reports its final duration, the collector waits for a bounded grace period for late child spans before committing the sampling decision. If the trace remains incomplete until the maximum 60-second window expires, the collector commits the available trace and marks it incomplete when later spans arrive. Traces that exceed the maximum assembly window are marked incomplete if later spans arrive after the decision.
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
              To ensure the tracing SDK itself never degrades production request performance, the SDK employs a <strong>No-Op Span Pool</strong>. In the 10% head-sampled baseline mode, if the head-based sampler decides a request is not to be sampled, the SDK returns a statically allocated, lightweight no-op memory pointer. This avoids heap allocations and serialization overhead for approximately 90% of requests in that mode. The full-fidelity tail-sampling mode uses a different trade-off because spans must remain available for the later sampling decision.
            </p>
          </section>

          <section>
            <h3>Security and Access Control</h3>
            <p>
              Trace data can contain sensitive request metadata, so query APIs authenticate callers and authorize access by service, team, or tenant. Collector processors scrub credentials, authorization tokens, email addresses, and other sensitive fields before persistence. Collector and query traffic uses TLS, stored telemetry is encrypted at rest, and trace access is audited for compliance and incident review.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-Minute Structured Interview Pace</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Reserve deep storage tiering and cardinality management for staff-level inquiries.</p>
                <ul className="minute-cut-list">
                  <li><strong>Scale Quantification (5 min)</strong>: Establish that 500K requests per second generating 10 spans each yields 5M raw spans per second, proving that persistent storage of all spans is impractical without sampling.</li>
                  <li><strong>Tiered Architecture (6 min)</strong>: Detail the three operational tiers, moving from client SDK context propagation through per-host agent batching to the centralized collector pipeline.</li>
                  <li><strong>Context Propagation (5 min)</strong>: Explain W3C traceparent header injection and extraction across network boundaries so child spans reliably link into a unified execution tree.</li>
                  <li><strong>Hybrid Sampling Strategy (5 min)</strong>: Explain the trade-off between a 10% head-based baseline mode and the full-fidelity tail-sampling path. Tail sampling is the mode that can retain all eligible errors and p99 latency outliers because it sees the complete trace.</li>
                  <li><strong>Resilient Storage and Buffering (4 min)</strong>: Introduce Kafka between collectors and columnar storage engines like ClickHouse to decouple ingestion and absorb downstream maintenance spikes.</li>
                </ul>
              </li>
              <li>
                <strong>Quantify Scale Upfront</strong>: Emphasize that 500,000 requests per second with an average of 10 spans per request generates 5,000,000 raw spans per second. Explain that retaining every span without sampling requires roughly 300 TB of logical storage over a 14-day retention window before compression and index overhead, which makes an intelligent sampling pipeline mandatory.
              </li>
              <li>
                <strong>Architect Three Clear Tiers</strong>: Structure the pipeline into application SDK context propagation, node-level agent batching, and centralized collector pools that publish to Kafka before tail-based sampling decisions. Call out that a 30 to 60 second tail window at the 500K request per second baseline represents 15 to 30 million active trace contexts before per-span and runtime overhead.
              </li>
              <li>
                <strong>Standardize Context Propagation</strong>: Highlight how injecting the W3C <code>traceparent</code> header across HTTP, gRPC, and message queue boundaries allows child spans to establish explicit parent links throughout the distributed service graph.
              </li>
              <li>
                <strong>Justify Sampling Modes</strong>: Use a 10% probabilistic head sample when low overhead is the priority. When error fidelity and latency-aware retention are required, route the full-fidelity span stream through tail sampling so the decision stage can retain 100% of eligible error traces or p99 latency outliers.
              </li>
              <li>
                <strong>Decouple with Message Buffers</strong>: Place a partitioned message queue between collectors and storage backends using <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link>, ensuring that database maintenance or Elasticsearch re-indexing never drops in-flight spans.
              </li>
              <li>
                <strong>Evaluate Storage Trade-Offs</strong>: Contrast Elasticsearch for rich attribute search against columnar engines like ClickHouse and object storage solutions like Grafana Tempo, explaining how columnar compression achieves up to 100-fold cost reductions at hyperscale.
              </li>
              <li>
                <strong>Compensate for System Clock Skew</strong>: Explain why the visualization layer constructs execution timelines using explicit parent-child span relationships and duration measurements rather than relying solely on wall-clock timestamps.
              </li>
              <li>
                <strong>Address Common Interview Pitfalls</strong>: Avoid proposing 100% span retention without an explicit sampling model, because interviewers will immediately challenge the multi-petabyte storage cost and write amplification on the database tier.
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
            <h3>1. Why Introduce Kafka Durability Buffers?</h3>
            <p>
              Streaming spans directly from collectors into Elasticsearch or ClickHouse exposes storage clusters to thundering herd spikes during site-wide traffic surges. Introducing a partitioned Kafka topic between collectors and storage ingesters adds a modest 5 to 10 millisecond processing latency while providing robust buffer isolation. If storage clusters undergo maintenance or experience temporary index throttling, Kafka reliably buffers pending spans on disk, preventing data loss and smoothing ingestion traffic.
            </p>
          </section>

          <section>
            <h3>2. Head-Based vs Tail-Based Sampling Trade-offs</h3>
            <p>
              Head-based sampling is straightforward to implement and scales effortlessly because collectors require no stateful in-memory buffering. However, random head sampling decisions inevitably discard up to 90% of rare production errors and transient latency outliers. Conversely, tail-based sampling provides complete diagnostic fidelity for eligible error traces and latency outliers, but demands substantial in-memory buffer infrastructure across the collector tier to accumulate spans until the entire trace completes or the maximum decision window expires.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
