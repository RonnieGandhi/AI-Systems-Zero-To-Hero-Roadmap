import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Microservices", value: "2,000" },
  { metric: "Requests / sec (system-wide)", value: "500K" },
  { metric: "Avg spans per trace", value: "10" },
  { metric: "Total spans / sec", value: "5M (before sampling)" },
  { metric: "Sampling rate", value: "10% (1 in 10 traces)" },
  { metric: "Sampled spans / sec", value: "500K" },
  { metric: "Avg span size", value: "500 bytes" },
  { metric: "Ingestion throughput", value: "250 MB/s" },
  { metric: "Storage / day", value: "21 TB" },
  { metric: "Retention (14 days)", value: "~300 TB" },
];

export const content: ProblemContent = {
  slug: "33-distributed-tracing",
  title: "Design a Distributed Tracing System (like Jaeger / Zipkin)",
  order: 33,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "\u2726",
      content: (
        <ul>
          <li><strong>Instrument services</strong>: Inject trace context (trace_id, span_id, parent_span_id) into all inter-service calls</li>
          <li><strong>Collect spans</strong>: Each service emits spans representing a unit of work (start time, duration, metadata)</li>
          <li><strong>Correlate traces</strong>: Reconstruct the full request flow across microservices using trace_id</li>
          <li><strong>Visualize traces</strong>: Waterfall/timeline view of spans showing latency breakdown</li>
          <li><strong>Search traces</strong>: By trace_id, service name, operation, duration, status, tags</li>
          <li><strong>Service dependency graph</strong>: Auto-discover and visualize service-to-service dependencies</li>
          <li><strong>Alerting</strong>: Alert on latency anomalies (p99 {'>'} threshold), error rate spikes</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "\u25C8",
      content: (
        <ul>
          <li><strong>Low Overhead</strong>: Tracing must add {'<'} 1% CPU and {'<'} 5% latency overhead to instrumented services</li>
          <li><strong>High Throughput</strong>: Ingest 1M+ spans/sec (every RPC generates a span)</li>
          <li><strong>Sampling</strong>: Support adaptive sampling (not every request needs full tracing)</li>
          <li><strong>Scalability</strong>: Handle thousands of microservices, billions of spans/day</li>
          <li><strong>Durability</strong>: Traces retained for 7-14 days for debugging</li>
          <li><strong>Low Latency Query</strong>: Search traces by ID in {'<'} 1 second</li>
          <li><strong>Open Standards</strong>: OpenTelemetry compatible (vendor-neutral)</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "\u229E",
      content: (
        <ContentTable
          headers={["Metric", "Value"]}
          rows={capacityRows}
        />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "\u2B21",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "\u21CC",
      content: (
        <div className="stack-md">
          <section>
            <h3>Trace Context Propagation</h3>
            <p>The foundation of distributed tracing: passing context across service boundaries. Service A receives HTTP request {'\u2192'} SDK generates trace_id and span_id. Service A calls Service B via HTTP with traceparent header. Service B extracts trace_id, creates new span_id with parent_id = A's span. All spans share the same trace_id {'\u2192'} can be correlated.</p>
            <p><strong>W3C Trace Context Standard</strong> (traceparent header): <code>00-{"{version}"}-{"{trace-id}"}-{"{parent-span-id}"}-{"{trace-flags}"}</code></p>
          </section>
          <section>
            <h3>Sampling Strategies</h3>
            <p>At 5M spans/sec, storing everything is too expensive. Sampling strategies: Head-based (probabilistic, simple but may miss interesting traces), Tail-based ({'\u2B50'} collect all, decide AFTER trace completes â€” can sample 100% of errors/slow traces), Adaptive (adjust rate per service), Always-on for errors (sample 100% of traces with errors). <strong>Recommended</strong>: Head-based 10% + always-on for errors + tail-based for slow traces (p99 {'>'} 2x median).</p>
          </section>
          <section>
            <h3>Span Ingester {'\u2192'} Storage</h3>
            <p>Span received {'\u2192'} validate {'\u2192'} enrich (add service name, env, version) {'\u2192'} write to storage. Storage options: Elasticsearch ({'\u2B50'} Jaeger default, rich query but expensive), Cassandra (high write throughput, limited queries), ClickHouse (columnar, 10x less storage, fast range scans), Object Store + Index ({'\u2B50'} Grafana Tempo approach, 100x cheaper than ES, infinite retention).</p>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "APIs",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Ingest Span (Collector)</h3>
            <CodeBlock language="http" code={"POST /api/v1/spans\nContent-Type: application/json\n[\n  {\n    \"trace_id\": \"abc123\",\n    \"span_id\": \"span-B\",\n    \"parent_span_id\": \"span-A\",\n    \"operation_name\": \"GET /api/users\",\n    \"service_name\": \"user-service\",\n    \"start_time\": 1710320000000,\n    \"duration_us\": 12500,\n    \"status\": \"OK\",\n    \"tags\": {\"http.method\": \"GET\", \"http.status_code\": 200, \"db.type\": \"postgresql\"},\n    \"logs\": [{\"timestamp\": 1710320000005, \"message\": \"cache miss, querying DB\"}]\n  }\n]"} />
          </section>
          <section>
            <h3>Query Traces</h3>
            <CodeBlock language="http" code={"GET /api/v1/traces?service=user-service&operation=GET+/api/users&minDuration=100ms&maxDuration=5s&limit=20&start=1710320000&end=1710406400\n\nGET /api/v1/traces/{trace_id}"} />
          </section>
          <section>
            <h3>Service Dependencies</h3>
            <CodeBlock language="http" code={"GET /api/v1/dependencies?start=1710320000&end=1710406400\nResponse: [{\"parent\": \"api-gateway\", \"child\": \"user-service\", \"call_count\": 150000}]"} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "\u25EB",
      content: (
        <div className="stack-md">
          <section>
            <h3>Span Schema</h3>
            <CodeBlock language="json" code={"{\n  \"trace_id\": \"0af7651916cd43dd8448eb211c80319c\",\n  \"span_id\": \"b7ad6b7169203331\",\n  \"parent_span_id\": \"3a2fb4a1b3c4d5e6\",\n  \"operation_name\": \"GET /api/users/{id}\",\n  \"service_name\": \"user-service\",\n  \"service_version\": \"v2.3.1\",\n  \"environment\": \"production\",\n  \"start_time_us\": 1710320000000000,\n  \"duration_us\": 12500,\n  \"status_code\": \"OK\",\n  \"tags\": {\n    \"http.method\": \"GET\",\n    \"http.status_code\": 200,\n    \"http.url\": \"/api/users/123\",\n    \"db.type\": \"postgresql\",\n    \"db.statement\": \"SELECT * FROM users WHERE id = $1\",\n    \"peer.service\": \"postgres-primary\",\n    \"component\": \"spring-web\"\n  },\n  \"logs\": [\n    {\"timestamp_us\": 1710320000005000, \"event\": \"cache_miss\"},\n    {\"timestamp_us\": 1710320000008000, \"event\": \"db_query_complete\", \"rows\": 1}\n  ],\n  \"process\": {\n    \"hostname\": \"user-svc-pod-abc123\",\n    \"ip\": \"10.0.5.42\"\n  }\n}"} />
          </section>
          <section>
            <h3>Cassandra â€” Span Storage</h3>
            <CodeBlock language="sql" code={"CREATE TABLE traces (\n    trace_id        TEXT,\n    span_id         TEXT,\n    parent_span_id  TEXT,\n    operation_name  TEXT,\n    service_name    TEXT,\n    start_time      TIMESTAMP,\n    duration        BIGINT,\n    tags            MAP<TEXT, TEXT>,\n    PRIMARY KEY (trace_id, span_id)\n) WITH default_time_to_live = 1209600;  -- 14 days\n\nCREATE TABLE service_operations (\n    service_name    TEXT,\n    start_time      TIMESTAMP,\n    trace_id        TEXT,\n    duration        BIGINT,\n    PRIMARY KEY ((service_name), start_time, trace_id)\n) WITH CLUSTERING ORDER BY (start_time DESC);"} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "\u26E8",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={[
              { concern: "Span loss during ingestion", solution: "Kafka buffer between collector and ingester; retry on failure" },
              { concern: "Collector overload", solution: "Local agent batches spans; Kafka absorbs bursts" },
              { concern: "Storage failure", solution: "Elasticsearch replicas / Cassandra RF=3" },
              { concern: "SDK failure", solution: "Tracing SDK must NEVER crash the application; all errors swallowed" },
              { concern: "Clock skew", solution: "Spans may have inconsistent timestamps. UI sorts by causal order (parent before child), not just timestamp" },
              { concern: "High cardinality tags", solution: "Limit tag key/value cardinality; reject unbounded values (e.g., user_id as tag)" },
            ]}
          />
          <section>
            <h3>Problem-Specific Challenge 1: Clock Skew</h3>
            <p><strong>Problem</strong>: Service A's clock may be 150ms behind Service B's clock. Child span appears to start AFTER parent span ends {'\u2192'} waterfall chart looks broken.</p>
            <p><strong>Solutions</strong>: (1) UI adjustment â€” use parent-child relationships (not timestamps) for ordering. (2) Relative timestamps â€” store duration (not absolute start/end) for child spans. (3) Clock sync â€” enforce NTP across all hosts (target {'<'} 10ms skew). (4) Hybrid Logical Clocks (HLC) â€” used by CockroachDB.</p>
          </section>
          <section>
            <h3>Problem-Specific Challenge 2: Trace Assembly</h3>
            <p>Spans arrive asynchronously from different services. When can we say a trace is complete? <strong>Timeout-based approach</strong> ({'\u2B50'}): If no new spans arrive for 30 seconds {'\u2192'} trace is "complete". Simple, but long-running traces may time out prematurely. Practical approach: Timeout (30s) + root span heuristic.</p>
          </section>
          <section>
            <h3>Problem-Specific Challenge 3: Cardinality Explosion</h3>
            <p>Every unique label combination creates a new "series". Good labels (low cardinality): service_name (200), http_method (5). Dangerous labels (high cardinality): user_id (100M), request_id, session_id, full_url. Impact: 100M series = 50 GB/hour of data. Solutions: Drop high-cardinality tags at collector, move to span logs (not indexed), set hard limits, alert on cardinality spikes.</p>
          </section>
          <section>
            <h3>Problem-Specific Challenge 4: SDK Overhead</h3>
            <p>Tracing adds overhead: CPU (2-5 us per span), Memory (~200 bytes per span in-flight), Network (500 bytes per span). Mitigations: Sampling at SDK level (90% less overhead), async export in background thread, agent as sidecar (UDP fire-and-forget), noop spans for non-sampled traces. <strong>Golden rule</strong>: Tracing must NEVER be in the critical path. If the tracing backend is down, the application must continue unaffected.</p>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "\u25CE",
      content: (
        <div className="stack-md">
          <section>
            <h3>No Additional Considerations section in the MD for this problem â€” see Deep Dive below</h3>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "\u21C6",
      content: (
        <div className="stack-md">
          <section>
            <h3>Why Kafka Between Collector and Storage?</h3>
            <p>Without Kafka: Collector writes directly to Elasticsearch â€” traffic spikes overwhelm ES, ES maintenance causes span loss. With Kafka buffer ({'\u2B50'}): Collector {'\u2192'} Kafka {'\u2192'} Ingester {'\u2192'} Elasticsearch. Kafka absorbs traffic spikes (2M spans/sec handled easily). ES downtime {'\u2192'} spans queue in Kafka {'\u2192'} replayed when ES is back. Multiple consumers can write to different backends simultaneously.</p>
          </section>
          <section>
            <h3>Head-Based vs Tail-Based Sampling</h3>
            <p><strong>Head-based</strong> (decide at entry point): API Gateway decides random(0,1) {'<'} 0.1 {'\u2192'} SAMPLE. trace_id carries the decision. Simple, low overhead, but 90% of errors are MISSED. <strong>Tail-based</strong> ({'\u2B50'}): ALL spans buffered for ~30 seconds. After trace completes, check if any span has error OR duration {'>'} threshold. If yes {'\u2192'} keep entire trace. If no {'\u2192'} discard. 100% of error traces captured. Requires buffering all spans temporarily (memory-intensive). Implementation: OpenTelemetry Collector with tail-sampling processor.</p>
          </section>
        </div>
      ),
    },
  ],
};

