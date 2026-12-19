import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock, FlowList } from "@/content/components";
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
          <p className="mb-3">You can&apos;t debug a distributed system from logs alone. We instrument metrics (what), logs (why), and traces (where in the call graph), and tie them together with a shared trace ID.</p>
          <div className="-col gap-3">
            <div>
              <p className="font-bold concept-subsection">What:</p>
              <p className="concept-subsection">Observability measures a distributed system&apos;s internal health based on its external outputs: structured Logs, real-time numeric Metrics, and distributed Traces.</p>
            </div>
            <div>
              <p className="font-bold concept-subsection">Purpose:</p>
              <p className="concept-subsection">Diagnosing root causes of failures, tracing latencies across microservice networks, and keeping system downtime minimal.</p>
            </div>
            <div>
              <p className="font-bold concept-subsection">Common uses:</p>
              <p className="concept-subsection">Microservices health checking, cloud cluster monitoring, API gateway profiling, and alert automation.</p>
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
          <p className="mb-2">Metrics tell you <em>something is wrong</em>, logs tell you <em>what happened locally</em>, and traces tell you <em>where in the call chain</em>. You need all three, but at different cost. The metrics backends are covered in <Link prefetch={false} href="/system-design/core-concepts/33-time-series-and-metrics-storage" className="content-internal-link">Time-Series and Metrics Storage</Link>, and the <Link prefetch={false} href="/system-design/problems/33-distributed-tracing" className="content-internal-link">Distributed Tracing</Link> problem is the full tracing HLD.</p>
          <div >
            <div >
              <p className="font-bold concept-subsection">🪵 The Log Microscope</p>
              <p className="concept-subsection">Logs detail exactly what happened inside a single node process at a specific timestamp. Always structure logs as searchable JSON key-values.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">📈 The Metric Radar</p>
              <p className="concept-subsection">Low-cost time-series counters. Monitor the four golden signals: Latency, Traffic (QPS), Errors (5xx), and Saturation (CPU/RAM).</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">🕸️ Distributed Request Tracing</p>
              <p className="concept-subsection">Trace request flows across servers. Gateways generate a <code>trace_id</code> header propagated to all downstream RPC calls to group child <code>spans</code> together.</p>
            </div>
          </div>
          <div className="concept-subsection">
            <p className="font-bold">Practical guidance</p>
            <p className="concept-subsection">Instrument services with metrics, logs, and traces. Sample high-volume traces, use RED or USE metrics, and propagate trace identifiers in structured logs. OpenTelemetry provides a common instrumentation standard.</p>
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
          <p className="mb-2">You cannot fix what you cannot see, and metrics, logs, and traces are the production debugging stack. Consider three factors:</p>
          <div >
            <div >
              <p className="font-bold concept-subsection">Use when:</p>
              <p className="concept-subsection">Deploying multi-tier distributed microservices where identifying whether API latency originates from database locks or network lag is impossible without traces.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">Avoids:</p>
              <p className="concept-subsection">Blind debug sessions during outages, slow response bottlenecks, bloated storage bills, and missing critical error warnings.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">Optimizes for:</p>
              <p className="concept-subsection">Mean Time To Resolution (MTTR), tail latency profiles (P99), infrastructure capacity planning, and alert signal accuracy.</p>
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
          <p>Follow one traced request from ingress through context propagation, span export, and incident analysis.</p>
          <FlowList
            items={[
              { title: "Ingress.", children: <>The gateway generates a <code>trace-id</code> and opens the root span.</> },
              { title: "Propagate.", children: "Inject trace context headers on every RPC hop." },
              { title: "Record a span per service.", children: "Each microservice records start and end times, tags, and errors." },
              { title: "Export.", children: "Batch spans to a collector such as Jaeger or Tempo." },
              { title: "Correlate.", children: <>Link metrics (RED) and logs via the <code>trace-id</code> for incident drill-down.</> },
            ]}
          />
          <AsciiDiagram diagram={diagram1} />

          <div className="concept-subsection">
            <p className="font-bold">Practical guidance</p>
            <p className="concept-subsection">Mention RED (rate, errors, duration) for each service and trace-id propagation across gRPC, since that shows ops maturity beyond drawing boxes.</p>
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
          <p className="mb-2">Metrics, logs, and traces are three pillars with different cardinality and cost, which we compare as complementary views of system behavior:</p>
          <ContentTable headers={["Observability Pillar", "Data Model & Mechanic", "Architectural Role"]} rows={tablePillars} />
          <ul className="list-disc pl-4 space-y-1 concept-subsection">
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
          <p className="mb-2">Full visibility trades vs storage cost and instrumentation overhead, so each choice has a cost:</p>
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
          <p className="mb-2">Cardinality explosion, missing context propagation, and sampling bias are the usual pitfalls, so we name mitigations:</p>
          <div >
            <span className="font-bold text-accent">Trace storage cost at scale</span>
            <p className="concept-subsection mb-2"><strong>Problem:</strong> At 50k requests/sec, storing every span and debug log fills Elasticsearch quickly and can cost more than the services being monitored. For example, 50k requests/sec with 5 spans per request at about 2 KB per span is 500 MB/sec, or about 43 TB per day. Sampling 1% of success paths cuts that to about 430 GB per day before adding the retained errors.</p>
            <p ><strong>Mitigation:</strong> Sample traces (e.g., 1% of success paths) but always retain failures and slow requests (5xx, latency above SLO). Use tail-based sampling where the collector decides after the request completes.</p>
          </div>

          <div >
            <span className="font-bold text-accent">🐢 The Context Propagation Leak</span>
            <p className="concept-subsection mb-2"><strong>Problem:</strong> When transitioning from HTTP API calls to asynchronous message queues (e.g., publishing to Kafka), developers forget to serialize and pass trace context headers. The trace breaks, appearing as two isolated request fragments, blinding root-cause analyses.</p>
            <p ><strong>Mitigation:</strong> Propagate <strong>W3C Trace Context</strong> headers into Kafka record metadata (and other async handoffs) so spans stay linked across sync and async boundaries.</p>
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
          <p className="mb-2">Microservice latency debugging and SLO dashboards rely on observability stacks:</p>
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
          <p className="mb-2">Add tracing when requests cross more than three services or tail latency is an SLA:</p>
          <div >
            <span className="font-bold text-accent-2 block mb-2">🎯 Think Observability When:</span>
            <ul className="list-disc pl-4 space-y-1">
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
          <p >Observability connects to metrics storage, resilience instrumentation, and stream aggregation. The Prometheus and TSDB backends for metrics live in <Link prefetch={false} href="/system-design/core-concepts/33-time-series-and-metrics-storage" className="content-internal-link">Time-Series and Metrics Storage</Link>, while breaker state and retry counts come from <Link prefetch={false} href="/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads" className="content-internal-link">Circuit Breakers, Retries, and Bulkheads</Link>. Real-time metric aggregation pipelines are built on <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Stream Processing Basics</Link>. For full builds, the <Link prefetch={false} href="/system-design/problems/33-distributed-tracing" className="content-internal-link">Distributed Tracing</Link> problem is the span propagation and sampling HLD, the <Link prefetch={false} href="/system-design/problems/40-realtime-dashboard-metrics" className="content-internal-link">Real-Time Dashboard</Link> problem covers metrics visualization and alerting, and the <Link prefetch={false} href="/system-design/problems/41-log-aggregation-search" className="content-internal-link">Log Aggregation</Link> problem covers structured log search at scale.</p>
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
          <p >To trace a request end-to-end, OpenTelemetry propagates a runtime context across network boundaries using inject/extract on each hop:</p>

          <ol className="list-decimal pl-4 space-y-1">
            <li><strong>Context Object</strong>: An in-memory key-value map holding metadata, primarily:
              <ContentTable
                headers={["Field", "Value", "Meaning"]}
                rows={[
                  { field: "trace_id", value: "a7e39f88b022e11a5c4d0e7b9f31a2c6", meaning: "32 hex chars" },
                  { field: "parent_span_id", value: "c08f921b332d4a15", meaning: "16 hex chars" },
                  { field: "span_id", value: "e39b2b8c2d1c4f07", meaning: "16 hex chars" },
                  { field: "trace_flags", value: "01", meaning: "Sampled" },
                ]}
              />
            </li>
            <li><strong>Injection (Client Side)</strong>: When Service A calls Service B via HTTP/gRPC, the tracing library serializes this Context map into standardized headers (W3C Trace Context format):
              <CodeBlock language="http" code="traceparent: 00-a7e39f88b022e11a5c4d0e7b9f31a2c6-e39b2b8c2d1c4f07-01" />
            </li>
            <li><strong>Extraction (Server Side)</strong>: Upon receiving the request, Service B&apos;s tracing middleware extracts the <code>traceparent</code> header, instantiates B&apos;s parent context, and creates a child span linked to the caller.</li>
          </ol>
          <p >This trace-correlation flow runs inside application middlewares, so common frameworks need little manual code once auto-instrumentation is enabled. The traceparent header has four dash-separated fields: version (00), the 128-bit trace id, the caller&apos;s 64-bit span id, and trace flags.</p>
        </div>
      )
    }
  ]
};
