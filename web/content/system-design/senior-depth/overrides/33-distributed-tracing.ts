import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "33-distributed-tracing",
  targetLevel: "senior",
  sheetGuidance: {
    arch25:
      "Observability pillar — explain trace/span model, context propagation (W3C Trace Context), head vs tail sampling trade-offs, and how traces are assembled from spans.",
    arch50: "Add storage backend choice (columnar vs indexed), cardinality management, and integration with metrics/logs (three pillars).",
    arch75: "Staff: discuss sampling bias, PII in spans, tail sampling at 10M spans/sec, and trace-driven alerting.",
  },
  preamble: {
    prompt:
      "Design a distributed tracing system (like Jaeger or Zipkin) that collects spans from microservices, assembles them into traces, supports head-based and tail-based sampling, and stores/query traces efficiently for debugging production issues.",
    clarifyingQuestions: [
      {
        question: "What scale — spans per second and retention?",
        why: "10M spans/sec at 1% sampling still = 100K spans/sec stored — drives storage and indexing.",
      },
      {
        question: "Head or tail sampling — or adaptive?",
        why: "Head sampling is simple but misses errors; tail sampling captures all errors but needs buffering.",
      },
      {
        question: "What's the query pattern — by trace ID, service, latency?",
        why: "Trace ID lookup is O(1); service+latency range queries need indexed storage.",
      },
      {
        question: "Integration with existing metrics and logs?",
        why: "Exemplars link metrics→traces; trace ID in logs links logs→traces (three pillars).",
      },
    ],
    inScope: [
      "Span and trace data model",
      "Context propagation (W3C Trace Context)",
      "Head-based and tail-based sampling",
      "Trace assembly from distributed spans",
      "Columnar storage for span data",
      "Query by trace ID and service/latency",
    ],
    outOfScope: [
      "Full APM agent instrumentation internals",
      "Metrics and logging systems (mention integration)",
      "Real-time anomaly detection on traces",
    ],
    assumptions: [
      "10M spans/sec ingested, 1% head sampling default",
      "7-day trace retention",
      "100 microservices, avg 10 spans per trace",
      "Avg span size: 500 bytes (tags + metadata)",
    ],
  },
  probes: [
    {
      question: "How does span propagation work across service boundaries?",
      answer:
        "W3C Trace Context standard: traceparent header (version-trace_id-parent_span_id-flags) + tracestate (vendor-specific). Outbound: service creates child span, injects traceparent into HTTP/gRPC headers. Inbound: extract traceparent, create span linked to parent_span_id. Same trace_id across all spans in request flow. Baggage: optional key-value pairs propagated alongside (user_id, tenant) — careful with PII. Auto-instrumentation (OpenTelemetry SDK) handles inject/extract for HTTP, gRPC, Kafka. Broken propagation = orphan spans (missing parent link) — monitor orphan rate. trace_id: 128-bit random; span_id: 64-bit random per span.",
      level: "senior",
    },
    {
      question: "Head sampling vs tail sampling — trade-offs?",
      answer:
        "Head sampling: decide at trace start (first span) whether to keep entire trace. Pros: simple, no buffering, low memory. Cons: can't sample based on outcome — 99% of errors may be in the 99% of traces you discarded. Typical: 1-10% probabilistic head sampling. Tail sampling: buffer all spans until trace completes (or timeout), then decide. Pros: keep 100% of errors, high-latency, specific users. Cons: memory buffer (hold spans 30-60s), delayed decision, complex. Production pattern: head sample at 1% for baseline + tail sample collector that keeps all errors and p99+ latency. Adaptive: increase sample rate when error rate spikes.",
      level: "senior",
    },
    {
      question: "How are traces assembled from spans arriving out of order?",
      answer:
        "Spans arrive asynchronously from different services. Assembly: group by trace_id. Within trace, link spans via parent_span_id (tree structure). Root span: no parent (or parent_span_id = 0). Collector receives spans → buffer by trace_id → wait for trace completion signal (root span with duration set, or timeout after 30s). Reconstruct tree: map span_id → span, walk parent pointers to root. Out-of-order: child arrives before parent — buffer until parent seen or timeout. Incomplete traces (missing spans): store partial, mark as incomplete. Clock skew: use span timestamps for display but don't rely on them for ordering — parent_span_id is authoritative for structure.",
      level: "senior",
    },
    {
      question: "Why columnar storage for trace data?",
      answer:
        "Span data is write-heavy (append spans) and read by trace_id (point lookup) or service+time range (scan). Columnar (ClickHouse, Cassandra with time-series schema): compress tags/attributes column-wise (high compression for repeated service names, status codes). Point lookup: index on trace_id (B-tree or hash). Range query: partition by (service, hour) — scan only relevant partitions. Compare with row-oriented (Elasticsearch): better for full-text search on span tags but 3-5× more storage. Jaeger v2 uses ClickHouse; Tempo uses object storage (S3) with trace_id index in cache. Storage math: 10M spans/sec × 1% sample × 500 bytes × 86400 sec = ~430 GB/day.",
      level: "staff",
    },
    {
      question: "How do you manage cardinality in span tags?",
      answer:
        "High-cardinality tags (user_id, request_id, URL path with IDs) explode storage and index size. Rules: (1) Never index unbounded tags — store but don't index. (2) Allowlist indexable tags: service, operation, status, http.status_code. (3) Sample high-cardinality tags separately (store in object storage, not indexed). (4) Metrics for cardinality: track unique tag values per hour — alert if > 10K. (5) PII scrubbing: strip user emails, tokens from tags before storage (processor in collector pipeline). OpenTelemetry attribute limits: max 128 attributes per span, 128 char value length.",
      level: "staff",
    },
    {
      question: "Design the collector pipeline architecture.",
      answer:
        "OpenTelemetry Collector: receivers (OTLP, Jaeger, Zipkin) → processors (batch, tail_sampling, attribute scrub) → exporters (ClickHouse, Tempo, Jaeger). Agent (DaemonSet per node): lightweight, forwards to central collector. Central collector: tail sampling decision, batching, export. Pipeline: receive → batch (reduce write amplification) → tail_sample (keep errors) → scrub PII → export. Backpressure: if exporter slow, collector queues — monitor queue depth, drop with metric if exceeded (prefer losing traces over OOM). Scale collectors horizontally — stateless except tail sampling buffer (shard by trace_id hash for tail sampling state).",
      level: "senior",
    },
    {
      question: "How do you query 'show me slow requests to checkout in the last hour'?",
      answer:
        "Requires indexed query on (service, operation, duration, timestamp) — not just trace_id lookup. Schema: partition by (service, date, hour). Index: (service, operation, duration_bucket, timestamp). Query: SELECT trace_id FROM spans WHERE service='checkout' AND duration > 2000ms AND timestamp > now()-1h LIMIT 100. Then fetch full trace by trace_id (second query). Pre-aggregate: continuous query materializes slow-request trace_ids. Alternative: derive from metrics (histogram of checkout latency) → exemplars link to trace_id for specific slow request. Don't scan all spans — use metrics for aggregation, traces for drill-down.",
      level: "staff",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — Basic tracing (Jaeger all-in-one)",
      description:
        "OpenTelemetry SDK in services. Jaeger agent + collector + Cassandra/Elasticsearch storage. 1% head sampling. Trace ID lookup only.",
      components: ["OTel SDK", "Jaeger collector", "Cassandra/ES storage", "Head sampling 1%", "Trace ID UI"],
      trigger: "Storage cost explodes at 10M spans/sec; need tail sampling and columnar storage",
    },
    {
      phase: "Phase 2 — Production pipeline with tail sampling",
      description:
        "OTel Collector with tail sampling processor (keep all errors + p99 latency). ClickHouse for columnar storage. Agent DaemonSet per K8s node. Metrics exemplars linking to traces.",
      components: ["OTel Collector", "Tail sampling", "ClickHouse", "K8s DaemonSet agents", "Exemplars"],
      trigger: "Query patterns exceed trace_id lookup — need service/latency search",
    },
    {
      phase: "Phase 3 — Hyperscale with tiered storage",
      description:
        "Tempo-style object storage (S3) for traces with hot cache (Redis) for recent trace_ids. Continuous aggregation for slow-request indexing. Adaptive sampling based on error rate. Trace-driven alerting.",
      components: ["S3 tiered storage", "Redis hot cache", "Adaptive sampling", "Slow-request index", "Trace alerting"],
      trigger: "7-day retention at scale exceeds $100K/month — need S3 tiering",
    },
  ],
  operational: {
    slos: [
      { metric: "Trace ingestion availability", target: "99.9%", rationale: "Tracing loss during outage = blind to production issues" },
      { metric: "Trace query latency (by trace_id)", target: "< 2s p99", rationale: "On-call needs fast drill-down during incidents" },
      { metric: "Sampling coverage of errors", target: "100%", rationale: "Tail sampling must capture every error trace" },
      { metric: "Span ingestion lag", target: "< 30s p99", rationale: "Traces must appear in UI within seconds of request" },
    ],
    incidents: [
      {
        scenario: "Collector OOM during traffic spike",
        detection: "Collector pods restarting; span drop rate > 1%; queue depth maxed",
        mitigation: "Scale collectors horizontally; increase memory limits; reduce head sample rate temporarily; enable drop policy on queue overflow",
      },
      {
        scenario: "Storage cost doubles in one month",
        detection: "ClickHouse/S3 bill spike; cardinality alert on new high-cardinality tag",
        mitigation: "Identify new tag source (bad instrumentation deploy); add attribute processor to drop/scrub; reduce sample rate; shorten retention",
      },
      {
        scenario: "Broken trace propagation after service migration",
        detection: "Orphan span rate > 20%; traces appear as disconnected fragments",
        mitigation: "Verify traceparent header forwarding through new proxy/LB; check gRPC metadata propagation; rollback instrumentation change",
      },
    ],
    costDrivers: [
      "Storage: 10M spans/sec × 1% × 500B × 7 days ≈ 3 TB (largest cost with columnar compression)",
      "Collector compute: scales with ingestion rate — modest vs storage",
      "Indexed query storage: service/latency indexes add 20-30% overhead",
    ],
    multiRegion:
      "Collectors are regional — spans stay in-region (data residency). Cross-region trace lookup: federated query across regional backends (slow) or replicate trace_id index globally. Tail sampling state is per-collector — shard by trace_id for consistency. Don't centralize all spans in one region — latency and compliance.",
  },
};
