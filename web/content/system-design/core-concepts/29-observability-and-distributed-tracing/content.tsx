import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Observability & Distributed Tracing";
export const summary = "Observability isolates execution bugs across complex microservices meshes by correlating the 'Three Pillars': structured Logs, aggregated Metrics, and distributed request Traces.";

const tablePillars = [
  {
    "pillar": "Logs (Event Records)",
    "mechanic": "Structured, timestamped text lines (JSON) recording discrete local events.",
    "role": "Rich context detail; answers **exactly what went wrong** inside a specific thread."
  },
  {
    "pillar": "Metrics (Numeric Counters)",
    "mechanic": "Pre-aggregated time-series numeric values (CPU%, QPS, memory profiles).",
    "role": "Low-overhead monitors; answers **whether there is a problem** and its blast magnitude."
  },
  {
    "pillar": "Traces (Request Pathways)",
    "mechanic": "Correlated spans tracking a single request flow across multiple microservices nodes.",
    "role": "End-to-end trace maps; answers **where latency bottlenecks or crashes occur**."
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
    "benefit": "**Rapid Incident Root-Cause** (correlating traces to logs reduces MTTR from hours of team debugging to seconds)",
    "cost": "**Massive Storage Costs** (storing 100% of logs and traces at high QPS scales consumes massive Elasticsearch budget)"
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
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">What:</span>
              <p className="text-sm mt-1">Observability measures a distributed system's internal health based on its external outputs: structured Logs, real-time numeric Metrics, and distributed Traces.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Primary purpose:</span>
              <p className="text-sm mt-1">Diagnosing root causes of failures, tracing latencies across microservice networks, and keeping system downtime minimal.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Usually used for:</span>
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
          <p className="text-sm text-muted mb-2">How should I think about this inside system architectures?</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🪵 The Log Microscope</span>
              <p className="text-xs mt-1">Logs detail exactly what happened inside a single node process at a specific timestamp. Always structure logs as searchable JSON key-values.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">📈 The Metric Radar</span>
              <p className="text-xs mt-1">Low-cost time-series counters. Monitor the four golden signals: Latency, Traffic (QPS), Errors (5xx), and Saturation (CPU/RAM).</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🕸️ Distributed Request Tracing</span>
              <p className="text-xs mt-1">Trace request flows across servers. Gateways generate a `trace_id` header propagated to all downstream RPC calls to group child `spans` together.</p>
            </div>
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
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <span className="text-xs font-bold text-accent-2 font-mono">Needed When:</span>
              <p className="text-xs mt-1">Deploying multi-tier distributed microservices where identifying whether API latency originates from database locks or network lag is impossible without traces.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <span className="text-xs font-bold text-accent font-mono">Avoids:</span>
              <p className="text-xs mt-1">Blind debug sessions during outages, slow response bottlenecks, bloated storage bills, and missing critical error warnings.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <span className="text-xs font-bold text-blue-400 font-mono">Optimizes For:</span>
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
          <p className="text-sm">In distributed request tracing, an entry gateway creates a trace context injected into downstream metadata headers, mapping transaction timelines:</p>
          <AsciiDiagram diagram={diagram1} />
        </div>
      )
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>The Three Pillars of Observability Matrix</strong>: Structuring instrumentation types:</li>
          </ul>
          <ContentTable headers={["Observability Pillar", "Data Model & Mechanic", "Architectural Role"]} rows={tablePillars} />
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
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
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🌩️ The Trace Storage Storage Bill Meltdown</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> At high traffic scales (e.g. 50,000 API requests/sec), exporting and saving 100% of distributed trace spans and debug logs consumes massive CPU, network bandwidth, and terabytes of expensive Elasticsearch storage, often exceeding primary server costs.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Enforce strict **Head-based or Tail-based Sampling**. For example, store only 1% of successful (HTTP 200) traces, but guarantee saving 100% of failed (HTTP 5xx) or slow (latency &gt; 500ms) traces.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 The Context Propagation Leak</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> When transitioning from HTTP API calls to asynchronous message queues (e.g., publishing to Kafka), developers forget to serialize and pass trace context headers. The trace breaks, appearing as two isolated request fragments, blinding root-cause analyses.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Utilize **W3C Trace Context** specifications, explicitly serializing tracing headers into Kafka record metadata headers during event dispatches.</p>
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
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Network Protocols: HTTP, gRPC, WebSocket, DNS</strong>: Utilizing HTTP/gRPC metadata headers to propagate trace contexts.</li>
            <li><strong>Message Queues Fundamentals</strong>: Forwarding trace contexts asynchronously inside event message headers.</li>
            <li><strong>Circuit Breakers, Retries, & Bulkheads</strong>: Monitoring short-circuit events via aggregated metrics.</li>
          </ul>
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
          <p className="text-sm">To trace a request end-to-end across multiple independent microservices, OpenTelemetry propagates a runtime **Context** across network bounds using explicit Inject/Extract protocols:</p>
          
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li><strong>Context Object</strong>: An in-memory key-value map holding metadata, primarily:
              <CodeBlock language="text" code="trace_id: a7e39f88b022e11a\nparent_span_id: c08f921b332d\nspan_id: e39b2b8c2d1c\ntrace_flags: 01 (Sampled)" />
            </li>
            <li><strong>Injection (Client Side)</strong>: When Service A calls Service B via HTTP/gRPC, the tracing library serializes this Context map into standardized headers (W3C Trace Context format):
              <CodeBlock language="http" code="traceparent: 00-a7e39f88b022e11a-e39b2b8c2d1c-01" />
            </li>
            <li><strong>Extraction (Server Side)</strong>: Upon receiving the request, Service B's tracing middleware extracts the `traceparent` header, instantiates B's parent context, and creates a child span linked to the caller.</li>
          </ol>
          <p className="text-sm">This trace-correlation flow runs transparently inside application middlewares, enabling real-time trace mapping with zero manual developer coding.</p>
        </div>
      )
    }
  ]
};
