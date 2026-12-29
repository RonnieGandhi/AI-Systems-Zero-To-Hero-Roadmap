import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList, Formula } from "@/content/components";
import Link from "@/components/link";

export const title = "Observability & Distributed Tracing";
export const summary = "Turn service-level symptoms into evidence with bounded-cardinality metrics, correlated structured logs, propagated trace context, and sampling that preserves diagnostic outliers.";

const telemetryRoles = [
  {
    Signal: "Metric",
    "Incident question": "Is traffic, error rate, latency, or saturation changing, and where?",
    "Design constraint": "Pre-aggregate by a small label set. Never label a series with raw request, trace, or user IDs.",
  },
  {
    Signal: "Structured log",
    "Incident question": "What exact event and local state surrounded this failure?",
    "Design constraint": "Emit searchable fields and trace/span IDs; control verbosity, sensitive fields, and per-event cost.",
  },
  {
    Signal: "Trace",
    "Incident question": "Which synchronous or asynchronous path accounts for latency and errors?",
    "Design constraint": "Propagate context, preserve parent links, batch spans, and choose which complete traces to retain.",
  },
];

export const content: ConceptContent = {
  slug: "29-observability-and-distributed-tracing",
  title,
  summary,
  order: 29,
  sections: [
    {
      type: "section-1",
      title: "1. Start with a symptom, then narrow the path",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>Observability should shorten the route from “checkout p99 regressed” to “inventory calls queue behind a saturated connection pool.” A dashboard full of CPU graphs cannot make that connection without request-scoped evidence. Metrics detect and quantify, traces localize across components, and logs explain the local event.</p>
          <ContentTable headers={["Signal", "Incident question", "Design constraint"]} rows={telemetryRoles} />
          <p>Instrument boundaries where ownership or execution changes: ingress, outbound RPC, database call, cache miss, queue publish/consume, retry, and fallback. Internal function spans everywhere add cost without necessarily adding diagnostic value. Give each span an operation name, service, status, timing, and a bounded set of useful attributes.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Trace identity must survive execution handoffs",
      icon: "↗",
      content: (
        <div className="stack-md">
          <CodeBlock language="http" code="traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01" />
          <p>W3C Trace Context carries version, a 128-bit trace ID, the caller&rsquo;s 64-bit span ID, and flags. The receiving service preserves the trace ID, treats the incoming parent ID as its parent, and creates a fresh span ID. The <code>01</code> flag requests sampling; it does not force every backend to retain the trace.</p>
          <FlowList
            items={[
              { title: "Create or continue at ingress.", children: "Honor valid upstream context according to the trust boundary; otherwise start a root trace. Do not put user identity into the trace ID." },
              { title: "Inject on every outbound call.", children: "Use standard middleware for HTTP and gRPC and pass context through in-process executors so detached work does not silently create roots." },
              { title: "Carry context in messages.", children: "Serialize trace context into Kafka or queue headers. A consumer can use a child span for simple continuation or a span link for batch and fan-out semantics." },
              { title: "Export outside the response path.", children: "Batch and queue spans with bounded memory. Telemetry backend failure should drop or shed telemetry, not block customer requests." },
              { title: "Correlate the investigation.", children: "Include trace and span IDs in logs and exemplars in compatible metrics so an operator can move from aggregate symptom to individual evidence." },
            ]}
          />
          <p>A proxy that strips <code>traceparent</code>, a thread pool that drops context, or an uninstrumented queue creates disconnected fragments. Monitor orphan/root-span anomalies by route, but interpret them with known ingress traffic and intentional privacy boundaries.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Measure latency without averaging away the incident",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Record RED—rate, errors, duration—for requests and USE—utilization, saturation, errors—for resources. Histograms preserve latency distribution and can aggregate across instances; averaging per-instance p99 values does not produce the fleet p99. Keep route and status label sets bounded and consistent across services.</p>
          <p>An SLI must describe valid measured events and their source. “99.9% of eligible checkout requests complete below 300 ms over 30 days” is more useful than “the service has 99.9% uptime.” For a time-based availability SLI:</p>
          <Formula>{String.raw`\mathrm{budget}=30\times24\times60\times0.001=43.2\ \mathrm{minutes}`}</Formula>
          <p>That arithmetic applies only to the defined full-outage interpretation, not automatically to a request-based SLO. Alert on error-budget burn over complementary fast and slow windows. A single p99 threshold can miss a low-rate but financially serious error stream.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Sampling decides which evidence survives",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>Consider a diagnostic workload of 50,000 requests/s, five spans per request, and an illustrative 2 KB stored per span: <Formula inline>{String.raw`50{,}000\times5\times2\ \mathrm{KB}=500\ \mathrm{MB/s}`}</Formula>, about 43.2 TB/day before replication and indexes. Keeping 1% of that uniform stream reduces it to about 432 GB/day. Actual size depends on encoding, attributes, compression, retention, and backend.</p>
          <p><strong>Head sampling</strong> chooses near the root and is cheap, but a uniform 1% decision can discard rare errors and outliers. <strong>Tail sampling</strong> buffers spans until the request finishes or a decision window expires, allowing rules that retain failures and slow traces. It needs memory, late-span handling, and routing by trace ID so one collector can decide on a complete trace.</p>
          <p>“Keep every error” requires the error to be visible before the tail decision and enough buffering for late spans. If collectors cannot afford that state, use higher-priority local policies and accept the visibility loss explicitly. Publish effective sampling rates so stored-span counts are not mistaken for production traffic.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Telemetry has its own failure modes",
      icon: "⚠",
      content: (
        <div className="stack-md">
          <ul className="list-disc pl-4 space-y-2">
            <li><strong>Cardinality explosion:</strong> raw IDs in metric labels multiply active series and memory. Keep IDs in logs and traces; aggregate metrics over service, operation, result class, and a small number of deployment dimensions.</li>
            <li><strong>Clock and duration confusion:</strong> distributed wall clocks can skew apparent start times. Compute duration from a process-local monotonic clock and use timestamps for assembly, not as proof of exact causal order.</li>
            <li><strong>Collector overload:</strong> unbounded exporter queues consume application memory. Batch asynchronously, cap queues, apply backpressure to telemetry, and record dropped spans and logs.</li>
            <li><strong>Data leakage:</strong> URLs, SQL statements, baggage, and exception payloads can contain credentials or personal data. Allowlist attributes, redact at source, and treat telemetry access and retention as production-data controls.</li>
            <li><strong>Biased conclusions:</strong> retained slow and failed traces are deliberately nonrepresentative. Use metrics for population rates and traces for explanation; never estimate global error rate from the sampled trace store alone.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Build the debugging loop into each design",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>For an incident, begin at the user-facing SLI, compare deployment and dependency dimensions, inspect a representative slow trace, then open correlated logs and resource metrics. Add an operation-specific alert only when it leads to an action. This is more valuable than listing Prometheus, Jaeger, and Elasticsearch without defining data flow or retention.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/33-distributed-tracing" className="content-internal-link">Distributed Tracing design</Link> develops collectors, head/tail sampling, trace assembly, and storage. <Link prefetch={false} href="/system-design/problems/41-log-aggregation-search" className="content-internal-link">Log Aggregation and Search</Link> handles high-volume event indexing, while <Link prefetch={false} href="/system-design/problems/40-realtime-dashboard-metrics" className="content-internal-link">Real-Time Dashboard Metrics</Link> covers time-series aggregation and alert delivery.</p>
          <p>Use <Link prefetch={false} href="/system-design/core-concepts/33-time-series-and-metrics-storage" className="content-internal-link">Time-Series and Metrics Storage</Link> for metric retention and rollups, <Link prefetch={false} href="/system-design/technologies/kafka-as-replayable-log" className="content-internal-link">Kafka as a replayable log</Link> for buffering telemetry and asynchronous context, and <Link prefetch={false} href="/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads" className="content-internal-link">Circuit Breakers, Retries, and Bulkheads</Link> for the retry, fallback, and rejection signals that explain resilience behavior.</p>
        </div>
      ),
    },
  ],
};
