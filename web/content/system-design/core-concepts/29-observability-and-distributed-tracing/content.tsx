import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2, diagram3 } from "./ascii";

export const title = "Observability and Distributed Tracing";
export const summary = "'You designed a system with 50 microservices. A user reports a 5-second delay. How do you find the root cause?' If you can't answer, your design is incomplet...";

const tableData_0 = [
  {
    "type": "**Counter**",
    "example": "requests_total, errors_total, bytes_sent",
    "use": "Rate of change; cumulative"
  },
  {
    "type": "**Gauge**",
    "example": "cpu_usage_percent, queue_depth, active_connections",
    "use": "Point-in-time value"
  },
  {
    "type": "**Histogram**",
    "example": "request_latency_ms (p50, p95, p99)",
    "use": "Distribution; percentiles"
  },
  {
    "type": "**Summary**",
    "example": "Similar to histogram; client-side quantile",
    "use": "When server-side aggregation isn't possible"
  }
];

const tableData_1 = [
  {
    "log_level": "**ERROR**",
    "purpose": "Something failed; needs attention",
    "example": "\"Payment gateway timeout after 3 retries\""
  },
  {
    "log_level": "**WARN**",
    "purpose": "Something unexpected but recoverable",
    "example": "\"Retry attempt 2/3 for order #123\""
  },
  {
    "log_level": "**INFO**",
    "purpose": "Key business events",
    "example": "\"Order #123 created by user #456\""
  },
  {
    "log_level": "**DEBUG**",
    "purpose": "Detailed for troubleshooting",
    "example": "\"SQL: SELECT * FROM orders WHERE id = ?\""
  }
];

const tableData_2 = [
  {
    "strategy": "**Head sampling**",
    "how": "Decide at trace start (first service)",
    "pros": "Simple, low overhead",
    "cons": "May miss interesting slow traces"
  },
  {
    "strategy": "**Tail sampling**",
    "how": "Decide after trace completes (collector level)",
    "pros": "Keep all slow/error traces",
    "cons": "Collector stores all spans temporarily (higher buffer)"
  },
  {
    "strategy": "**Probabilistic**",
    "how": "Random % of all traces (e.g., 1%)",
    "pros": "Simple, predictable volume",
    "cons": "No guarantee interesting traces are kept"
  },
  {
    "strategy": "**Adaptive**",
    "how": "Sample more when error rate is high; less in steady state",
    "pros": "Dynamic cost optimization",
    "cons": "More complex to implement"
  },
  {
    "strategy": "**Priority-based**",
    "how": "Low latency = sample less. Error/high latency = sample always.",
    "pros": "Keeps the good stuff",
    "cons": "Needs trace completion to decide"
  }
];

const tableData_3 = [
  {
    "term": "**SLI** (Service Level Indicator)",
    "definition": "A measured metric",
    "example": "\"99.9% of requests return in < 300ms (p99 latency)\""
  },
  {
    "term": "**SLO** (Service Level Objective)",
    "definition": "The target for an SLI",
    "example": "\"99.95% availability over 30-day rolling window\""
  },
  {
    "term": "**SLA** (Service Level Agreement)",
    "definition": "Contractual promise (with consequences)",
    "example": "\"99.9% uptime or 10% service credit\""
  },
  {
    "term": "**Error Budget**",
    "definition": "100% − SLO = acceptable failure rate",
    "example": "100% − 99.9% = 0.1% = 43.8 minutes/month of allowed downtime"
  }
];

const tableData_4 = [
  {
    "good_alert": "User-impacting: \"payment failure rate > 1%\"",
    "bad_alert": "Server-internal: \"CPU usage > 80%\" (not user-impacting if auto-scaling works)"
  },
  {
    "good_alert": "Symptom-based: \"p99 latency > 1s\"",
    "bad_alert": "Cause-based: \"thread pool queue depth > 1000\" (symptom of what the user sees)"
  },
  {
    "good_alert": "Actionable: \"cache miss rate > 20% for 10 min\"",
    "bad_alert": "Non-actionable: \"deploy happened\""
  }
];

const tableData_5 = [
  {
    "service": "**API Gateway**",
    "key_slis": "Request rate, error rate (by status code), p50/p95/p99 latency"
  },
  {
    "service": "**Database**",
    "key_slis": "QPS, connection pool usage, replication lag, deadlocks"
  },
  {
    "service": "**Cache**",
    "key_slis": "Hit ratio, eviction rate, memory usage, key count"
  },
  {
    "service": "**Queue**",
    "key_slis": "Enqueue/dequeue rate, queue depth, consumer lag, DLQ growth"
  },
  {
    "service": "**CDN**",
    "key_slis": "Hit ratio, origin offload %, p95 latency, bandwidth"
  },
  {
    "service": "**Payment**",
    "key_slis": "Success rate, idempotency replay rate, PSP latency, settlement lag"
  }
];

const tableData_6 = [
  {
    "trap": "No observability in design",
    "why_it_kills_you": "\"I've designed 50 microservices\" → \"How do you debug them?\" → silence",
    "how_to_avoid": "\"Every service emits RED metrics + structured logs + trace spans. Jaeger for traces, Prometheus for metrics, ELK for logs.\""
  },
  {
    "trap": "Logging without trace ID",
    "why_it_kills_you": "Can't correlate logs across services",
    "how_to_avoid": "\"Every log line includes trace_id, span_id, service_name\""
  },
  {
    "trap": "100% trace sampling",
    "why_it_kills_you": "1000× the storage cost for no benefit",
    "how_to_avoid": "\"1% baseline + 100% for errors + 100% for high-latency traces\""
  },
  {
    "trap": "Alerting on everything",
    "why_it_kills_you": "Too many alerts → ignore all alerts",
    "how_to_avoid": "\"Alert only on user-impacting symptoms. SLI-based alerting. Error budget burn rate.\""
  },
  {
    "trap": "No SLOs",
    "why_it_kills_you": "\"We have monitoring\" → but no targets",
    "how_to_avoid": "\"SLO: 99.95% availability, p99 < 300ms. Error budget: 21.9 min/month.\""
  },
  {
    "trap": "High-cardinality metrics",
    "why_it_kills_you": "\\`http_requests{user_id=\"...\"}\\` → millions of time series",
    "how_to_avoid": "\"No user_id in metrics labels. Aggregate; use logs/traces for per-user debugging.\""
  },
  {
    "trap": "Logging PII",
    "why_it_kills_you": "GDPR/CCPA violation; logs are not ephemeral",
    "how_to_avoid": "\"Redact PII in logs. Structured logging with PII-safe fields only.\""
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
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>"You designed a system with 50 microservices. A user reports a 5-second delay. How do you find the root cause?" If you can't answer, your design is incomplete. designing at scale requires analyzing: (1) Do you know the three pillars? (2) Can you define SLOs? (3) How do you sample traces at scale? (4) Do you understand the cost of observability? A candidate who never mentions monitoring leaves the evaluator wondering: would this system survive day 2?</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <h3>Metrics — "What is happening?"</h3>
          <p>Numeric measurements aggregated over time.</p>
          <ContentTable headers={["Type","Example","Use"]} rows={tableData_0} />
          <p><strong>Key metrics for any service</strong>:</p>
          <ul>
  <li><strong>RED</strong> (Request rate, Errors, Duration) — for every service endpoint</li>
  <li><strong>USE</strong> (Utilization, Saturation, Errors) — for every resource (CPU, memory, disk, network)</li>
</ul>
          <h3>Logs — "What specifically happened?"</h3>
          <p>Immutable timestamped records of discrete events.</p>
          <ContentTable headers={["Log Level","Purpose","Example"]} rows={tableData_1} />
          <p><strong>Structured logging is non-negotiable</strong>: JSON-formatted logs with consistent fields (timestamp, service, trace_id, user_id, level, message). Unstructured text logs at scale are unsearchable.</p>
          <h3>Traces — "How did this request flow through the system?"</h3>
          <p>A trace represents the end-to-end journey of a single request through multiple services.</p>
          <AsciiDiagram diagram={diagram1} />
          <ul>
  <li><strong>Trace</strong>: The complete end-to-end journey (trace_id)</li>
  <li><strong>Span</strong>: A single operation within a service (name, start/end time, tags, parent span_id)</li>
  <li><strong>Propagation</strong>: trace_id + span_id passed via HTTP headers (\<code>traceparent\</code>, \<code>X-B3-TraceId\</code>)</li>
</ul>
          <h3>Distributed Tracing Architecture</h3>
          <AsciiDiagram diagram={diagram2} />
          <h3>Context Propagation</h3>
          <CodeBlock language="text" code={"Parent Service:\n  span = tracer.start_span(\"call_payment\")\n  span.set_tag(\"http.method\", \"POST\")\n  // Inject trace headers\n  headers[\"traceparent\"] = f\"00-{trace_id}-{span.span_id}-01\"\n  // Make HTTP call with headers\n\nChild Service:\n  // Extract trace headers\n  trace_id = headers[\"traceparent\"].split(\"-\")[1]\n  parent_span_id = headers[\"traceparent\"].split(\"-\")[2]\n  span = tracer.start_span(\"process_payment\", child_of=parent_span_id)"} />
          <p>Without context propagation: disconnected spans. With propagation: complete waterfall view.</p>
          <h3>Sampling</h3>
          <p>Storing every trace at 1M QPS generates massive data. Sampling reduces cost:</p>
          <ContentTable headers={["Strategy","How","Pros","Cons"]} rows={tableData_2} />
          <p><strong>Production approach</strong>: Probabilistic 1% baseline + 100% for errors + 100% for traces &gt; p95 latency. Tail sampling at collector.</p>
          <h3>SLOs, SLIs, and Error Budgets</h3>
          <ContentTable headers={["Term","Definition","Example"]} rows={tableData_3} />
          <h3>How to Define SLOs in production environments</h3>
          <ol>
  <li>Start with user experience: "If the feed takes &gt; 2 seconds, users perceive it as slow."</li>
  <li>Set SLO: "p99 latency &lt; 500ms over 30-day window."</li>
  <li>Measure: "We track this via histogram metrics and trace span durations."</li>
  <li>Use error budget: "0.1% error budget means we can have ~43 min/month of degraded performance."</li>
  <li>Decision framework: "If we've burned &lt; 50% error budget, we push features. &gt; 80%, we freeze features and fix reliability."</li>
</ol>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Practical Real-World Implementations",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <h3>The Alerting Hierarchy</h3>
          <AsciiDiagram diagram={diagram3} />
          <h3>What to Alert On</h3>
          <ContentTable headers={["Good Alert","Bad Alert"]} rows={tableData_4} />
          <h3>Common Metric Patterns</h3>
          <ContentTable headers={["Service","Key SLIs"]} rows={tableData_5} />
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_6} />
        </div>
      ),
    },
    {
      type: "section-5",
      title: "3. Practical Real-World Implementations",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <ul>
  <li><strong>Distributed Tracing</strong> (Problem 20): Core tracing architecture — span propagation, sampling, storage</li>
  <li><strong>Log Aggregation</strong> (Problem 21): ELK pipeline — agent {"\u2192"} collector {"\u2192"} indexer {"\u2192"} search</li>
  <li><strong>Metrics Aggregation</strong> (Problem 14 Batch 3): StatsD-style push {"\u2192"} aggregation {"\u2192"} storage {"\u2192"} dashboard</li>
  <li><strong>Realtime Dashboard</strong> (Problem 15 Batch 3): WebSocket-pushed live metrics; materialized views</li>
  <li><strong>On-Call Escalation</strong> (Problem 16 Batch 3): Alert routing, escalation policy, SLO-driven alerting</li>
  <li><strong>Payment</strong> (Problem 16): Critical SLIs — payment success rate, PSP latency, idempotency replay rate</li>
  <li><strong>Chat</strong> (Problem 7): WebSocket connection health, message delivery latency, presence accuracy</li>
</ul>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "5. Key Takeaways & Core Concepts Summary",
      icon: "⏱️",
      content: (
        <div className="stack-md">
          <ul>
  <li>Three pillars: Metrics (aggregate numbers), Logs (discrete events), Traces (request journey)</li>
  <li>RED metrics: Rate, Errors, Duration — for every service endpoint</li>
  <li>Trace: trace_id across all services. Span: single operation. Propagation: HTTP headers (traceparent, b3).</li>
  <li>Sampling: head (at start) vs tail (after completion). Production: 1% baseline + 100% errors + 100% high latency.</li>
  <li>SLO = target (99.95% availability). SLI = measurement (current uptime). Error Budget = 100% − SLO.</li>
  <li>Alert on symptoms (user impact), not causes (server internals). Error budget burn rate for alert thresholds.</li>
  <li>Golden rules: structured logs, trace_id on every log line, no PII in logs, no user_id in metric labels</li>
</ul>
        </div>
      ),
    },
  ],
};
