import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "Observability & Distributed Tracing";
export const summary = "Observability combines logs (what happened), metrics (whether something is wrong), and traces (where latency or errors occur across service boundaries).";

const tablePillars = [
  {
    "pillar": "Logs (Event Records)",
    "mechanic": "Structured, timestamped text lines (JSON) recording discrete local events.",
    "role": "Rich context detail that answers what went wrong inside a specific thread."
  },
  {
    "pillar": "Metrics (Numeric Counters)",
    "mechanic": "Pre-aggregated time-series numeric values (CPU%, QPS, memory profiles).",
    "role": "Low-overhead monitors that answer whether there is a problem and how large it is."
  },
  {
    "pillar": "Traces (Request Pathways)",
    "mechanic": "Correlated spans tracking a single request flow across multiple microservices nodes.",
    "role": "End-to-end request paths that answer where latency or errors occur across services."
  }
];

const tableUsage = [
  {
    "system": "E-Commerce Checkout Pipeline",
    "observability": "OpenTelemetry + Jaeger Tracing",
    "rationale": "Traces propagate unique context headers across payment, cart, and inventory nodes, pinpointing exactly which downstream service triggers checkout timeouts."
  },
  {
    "system": "API Gateway Metrics",
    "observability": "Prometheus + Grafana",
    "rationale": "Collects low-overhead QPS, 500 error counts, and P99 latency charts dynamically, triggering PagerDuty alerts on failures."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Faster incident diagnosis** (correlating traces with logs shortens mean time to resolution)",
    "cost": "**Storage cost** (retaining all logs and traces at high QPS is expensive without sampling)"
  },
  {
    "benefit": "**Precise Tail Latency Maps** (distributed tracing exposes hidden down-stream queuing latencies (P99) immediately)",
    "cost": "**Application CPU Overhead** (injecting span context and exporting trace payloads consumes compute cycles)"
  }
];

export const content: ConceptContent = {
  slug: "29-observability-and-distributed-tracing",
  title,
  summary,
  order: 29,
  sections: [
    {
      type: "section-1",
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-3">You can't debug a distributed system from logs alone. We instrument metrics (what), logs (why), and traces (where in the call graph), and tie them together with a shared trace ID.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">Observability measures a distributed system's internal health based on its external outputs: structured Logs, real-time numeric Metrics, and distributed Traces.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Diagnosing root causes of failures, tracing latencies across microservice networks, and keeping system downtime minimal.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Microservices health checking, cloud cluster monitoring, API gateway profiling, and alert automation.</p>
            </div>
          </div>
        </div>
      )
    },
    {
      type: "section-2",
      title: "2. Core Mental Model",
      icon: "🧠",
      content: (
        <div className="stack-md">
          <p className="text-sm text-muted mb-2">Metrics tell you <em>something is wrong</em>, logs tell you <em>what happened locally</em>, and traces tell you <em>where in the call chain</em>. You need all three, but at different cost. The metrics backends are covered in <Link prefetch={false} href="/system-design/core-concepts/33-time-series-and-metrics-storage" className="content-internal-link">Time-Series and Metrics Storage</Link>, and the <Link prefetch={false} href="/system-design/problems/33-distributed-tracing" className="content-internal-link">Distributed Tracing</Link> problem is the full tracing HLD.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🪵 The Log Microscope</p>
              <p className="text-xs mt-1">Logs detail exactly what happened inside a single node process at a specific timestamp. Always structure logs as searchable JSON key-values.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📈 The Metric Radar</p>
              <p className="text-xs mt-1">Low-cost time-series counters. Monitor the four golden signals: Latency, Traffic (QPS), Errors (5xx), and Saturation (CPU/RAM).</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🕸️ Distributed Request Tracing</p>
              <p className="text-xs mt-1">Trace request flows across servers. Gateways generate a `trace_id` header propagated to all downstream RPC calls to group child `spans` together.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Candidates say "we'll add monitoring" without the three pillars. Mention sampling for high-QPS traces, RED/USE metrics for services, and structured logging with trace_id propagation. OpenTelemetry is the safe name-drop.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-3",
      title: "3. Why It Matters in HLD",
      icon: "🎯",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">You cannot fix what you cannot see, and metrics, logs, and traces are the production debugging stack. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Deploying multi-tier distributed microservices where identifying whether API latency originates from database locks or network lag is impossible without traces.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Blind debug sessions during outages, slow response bottlenecks, bloated storage bills, and missing critical error warnings.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Mean Time To Resolution (MTTR), tail latency profiles (P99), infrastructure capacity planning, and alert signal accuracy.</p>
            </div>
          </div>
        </div>
      )
    },
    {
      type: "section-4",
      title: "4. Architecture & Data Flow",
      icon: "🗺️",
      content: (
        <div className="stack-md">
          <p className="text-sm">Walk a traced request as interview steps. <strong>Step 1 (ingress):</strong> the gateway generates a trace-id and opens the root span. <strong>Step 2 (propagate):</strong> inject trace context headers on every RPC hop. <strong>Step 3 (span per service):</strong> each microservice records start and end times, tags, and errors. <strong>Step 4 (export):</strong> spans batch to a collector such as Jaeger or Tempo. <strong>Step 5 (correlate):</strong> link metrics (RED) and logs via the trace-id for incident drill-down.</p>
          <AsciiDiagram diagram={diagram1} />

          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Mention RED (rate, errors, duration) for each service and trace-id propagation across gRPC, since that shows ops maturity beyond drawing boxes.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Metrics, logs, and traces are three pillars with different cardinality and cost, which we compare as complementary views of system behavior:</p>
          <ContentTable headers={["Observability Pillar", "Data Model & Mechanic", "Architectural Role"]} rows={tablePillars} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>SLI, SLO, and error budget</strong>: An SLI is a measured signal (for example, p99 latency below 300ms), an SLO is the target (99.9% of requests meet it over 30 days), and the error budget is how much failure you can afford before a feature freeze. A 99.9% target leaves 0.1% of 43,200 minutes, which is about 43 minutes of full downtime per 30 days. Burn-rate alerts fire when budget consumption accelerates.</li>
            <li><strong>Cost order of magnitude</strong>: Metrics are roughly 1 to 2 bytes per sample compressed in a Prometheus-style TSDB and cheap at millions of samples per second. Logs are roughly 500 bytes to 2 KB per line, so hundreds of times more bytes than a metric sample at the same event rate. Traces are roughly 1 to 5 KB per span and the most expensive, so sample aggressively on success paths and retain all errors.</li>
          </ul>
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Full visibility trades against storage cost and instrumentation overhead, so we state both:</p>
          <ContentTable headers={["Benefit", "Cost"]} rows={tableTradeoffs} />
        </div>
      )
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Cardinality explosion, missing context propagation, and sampling bias are the usual pitfalls, so we name mitigations:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">Trace storage cost at scale</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> At 50k requests/sec, storing every span and debug log fills Elasticsearch quickly and can cost more than the services being monitored. For example, 50k requests/sec with 5 spans per request at about 2 KB per span is 500 MB/sec, or about 43 TB per day. Sampling 1% of success paths cuts that to about 430 GB per day before adding the retained errors.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Sample traces (e.g., 1% of success paths) but always retain failures and slow requests (5xx, latency above SLO). Use tail-based sampling where the collector decides after the request completes.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 The Context Propagation Leak</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> When transitioning from HTTP API calls to asynchronous message queues (e.g., publishing to Kafka), developers forget to serialize and pass trace context headers. The trace breaks, appearing as two isolated request fragments, blinding root-cause analyses.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Propagate <strong>W3C Trace Context</strong> headers into Kafka record metadata (and other async handoffs) so spans stay linked across sync and async boundaries.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-8",
      title: "8. Common HLD Usage",
      icon: "💼",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Microservice latency debugging and SLO dashboards rely on observability stacks:</p>
          <ContentTable headers={["Instrumented System", "Observability Engine", "Architectural Rationale"]} rows={tableUsage} />
        </div>
      )
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Add tracing when requests cross more than three services or tail latency is an SLA:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Observability When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are designing distributed microservice graphs where diagnosing single-node latency spikes from standard metrics is impossible.</li>
              <li>You need to configure automated pager alerting systems that monitor P99 latency bounds.</li>
              <li>You want to establish structured, searchable audit trails mapping transaction execution steps.</li>
            </ul>
          </div>
        </div>
      )
    },
    {
      type: "section-10",
      title: "10. Related Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p className="text-sm">Observability connects to metrics storage, resilience instrumentation, and stream aggregation. The Prometheus and TSDB backends for metrics live in <Link prefetch={false} href="/system-design/core-concepts/33-time-series-and-metrics-storage" className="content-internal-link">Time-Series and Metrics Storage</Link>, while breaker state and retry counts come from <Link prefetch={false} href="/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads" className="content-internal-link">Circuit Breakers, Retries, and Bulkheads</Link>. Real-time metric aggregation pipelines are built on <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Stream Processing Basics</Link>. For full builds, the <Link prefetch={false} href="/system-design/problems/33-distributed-tracing" className="content-internal-link">Distributed Tracing</Link> problem is the span propagation and sampling HLD, the <Link prefetch={false} href="/system-design/problems/40-realtime-dashboard-metrics" className="content-internal-link">Real-Time Dashboard</Link> problem covers metrics visualization and alerting, and the <Link prefetch={false} href="/system-design/problems/41-log-aggregation-search" className="content-internal-link">Log Aggregation</Link> problem covers structured log search at scale.</p>
        </div>
      )
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>OpenTelemetry Context Propagation under the Hood</h3>
          <p className="text-sm">To trace a request end-to-end, OpenTelemetry propagates a runtime context across network boundaries using inject/extract on each hop:</p>

          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li><strong>Context Object</strong>: An in-memory key-value map holding metadata, primarily:
              <CodeBlock language="text" code="trace_id: a7e39f88b022e11a5c4d0e7b9f31a2c6 (32 hex chars)\nparent_span_id: c08f921b332d4a15 (16 hex chars)\nspan_id: e39b2b8c2d1c4f07 (16 hex chars)\ntrace_flags: 01 (Sampled)" />
            </li>
            <li><strong>Injection (Client Side)</strong>: When Service A calls Service B via HTTP/gRPC, the tracing library serializes this Context map into standardized headers (W3C Trace Context format):
              <CodeBlock language="http" code="traceparent: 00-a7e39f88b022e11a5c4d0e7b9f31a2c6-e39b2b8c2d1c4f07-01" />
            </li>
            <li><strong>Extraction (Server Side)</strong>: Upon receiving the request, Service B's tracing middleware extracts the `traceparent` header, instantiates B's parent context, and creates a child span linked to the caller.</li>
          </ol>
          <p className="text-sm">This trace-correlation flow runs inside application middlewares, so common frameworks need little manual code once auto-instrumentation is enabled. The traceparent header has four dash-separated fields: version (00), the 128-bit trace id, the caller&apos;s 64-bit span id, and trace flags.</p>
        </div>
      )
    }
  ]
};
