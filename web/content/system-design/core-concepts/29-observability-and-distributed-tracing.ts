export const title = "Observability and Distributed Tracing";
export const summary = "| | |";
export const content = `# Observability and Distributed Tracing

| | |
|---|---|
| **Study time** | 20 min |
| **Interview weight** | Medium-High — "How do you debug this in production?" is a senior/staff signal |
| **Prerequisites** | Kafka (18), Stream Processing (20), CDN (16) |
| **Taught in** | Distributed Tracing, Log Aggregation, Metrics Aggregation, Realtime Dashboard, On-Call Escalation, Chat (monitoring), Payment (SLO monitoring) |

## Why Interviewers Ask This

"You designed a system with 50 microservices. A user reports a 5-second delay. How do you find the root cause?" If you can't answer, your design is incomplete. Interviewers test: (1) Do you know the three pillars? (2) Can you define SLOs? (3) How do you sample traces at scale? (4) Do you understand the cost of observability? A candidate who never mentions monitoring leaves the interviewer wondering: would this system survive day 2?

## The Three Pillars

### Metrics — "What is happening?"

Numeric measurements aggregated over time.

| Type | Example | Use |
|---|---|---|
| **Counter** | requests_total, errors_total, bytes_sent | Rate of change; cumulative |
| **Gauge** | cpu_usage_percent, queue_depth, active_connections | Point-in-time value |
| **Histogram** | request_latency_ms (p50, p95, p99) | Distribution; percentiles |
| **Summary** | Similar to histogram; client-side quantile | When server-side aggregation isn't possible |

**Key metrics for any service**:
- **RED** (Request rate, Errors, Duration) — for every service endpoint
- **USE** (Utilization, Saturation, Errors) — for every resource (CPU, memory, disk, network)

### Logs — "What specifically happened?"

Immutable timestamped records of discrete events.

| Log Level | Purpose | Example |
|---|---|---|
| **ERROR** | Something failed; needs attention | "Payment gateway timeout after 3 retries" |
| **WARN** | Something unexpected but recoverable | "Retry attempt 2/3 for order #123" |
| **INFO** | Key business events | "Order #123 created by user #456" |
| **DEBUG** | Detailed for troubleshooting | "SQL: SELECT * FROM orders WHERE id = ?" |

**Structured logging is non-negotiable**: JSON-formatted logs with consistent fields (timestamp, service, trace_id, user_id, level, message). Unstructured text logs at scale are unsearchable.

### Traces — "How did this request flow through the system?"

A trace represents the end-to-end journey of a single request through multiple services.

\`\`\`
Trace: user_click_to_checkout  (trace_id: abc123)
├── Span: API Gateway  (10ms)
│   ├── Span: Auth Service (5ms)
│   ├── Span: Order Service (100ms)
│   │   ├── Span: Validate Order (20ms)
│   │   ├── Span: Reserve Inventory (50ms)
│   │   │   └── Span: DB Query (30ms)
│   │   └── Span: Process Payment (30ms)
│   └── Span: Notification (15ms)
\`\`\`

- **Trace**: The complete end-to-end journey (trace_id)
- **Span**: A single operation within a service (name, start/end time, tags, parent span_id)
- **Propagation**: trace_id + span_id passed via HTTP headers (\`traceparent\`, \`X-B3-TraceId\`)

## Distributed Tracing Architecture

\`\`\`
Service A → Service B → Service C
   │            │            │
   └──────  Log spans  ──────┘
              │
        Trace Collector
              │
        ┌─────┴─────┐
        │  Sampling  │
        └─────┬─────┘
              │
        Trace Storage (Elasticsearch, Cassandra, ClickHouse)
              │
        Trace UI (Jaeger, Grafana Tempo)
\`\`\`

### Context Propagation

\`\`\`
Parent Service:
  span = tracer.start_span("call_payment")
  span.set_tag("http.method", "POST")
  // Inject trace headers
  headers["traceparent"] = f"00-{trace_id}-{span.span_id}-01"
  // Make HTTP call with headers

Child Service:
  // Extract trace headers
  trace_id = headers["traceparent"].split("-")[1]
  parent_span_id = headers["traceparent"].split("-")[2]
  span = tracer.start_span("process_payment", child_of=parent_span_id)
\`\`\`

Without context propagation: disconnected spans. With propagation: complete waterfall view.

### Sampling

Storing every trace at 1M QPS generates massive data. Sampling reduces cost:

| Strategy | How | Pros | Cons |
|---|---|---|---|
| **Head sampling** | Decide at trace start (first service) | Simple, low overhead | May miss interesting slow traces |
| **Tail sampling** | Decide after trace completes (collector level) | Keep all slow/error traces | Collector stores all spans temporarily (higher buffer) |
| **Probabilistic** | Random % of all traces (e.g., 1%) | Simple, predictable volume | No guarantee interesting traces are kept |
| **Adaptive** | Sample more when error rate is high; less in steady state | Dynamic cost optimization | More complex to implement |
| **Priority-based** | Low latency = sample less. Error/high latency = sample always. | Keeps the good stuff | Needs trace completion to decide |

**Production approach**: Probabilistic 1% baseline + 100% for errors + 100% for traces > p95 latency. Tail sampling at collector.

## SLOs, SLIs, and Error Budgets

| Term | Definition | Example |
|---|---|---|
| **SLI** (Service Level Indicator) | A measured metric | "99.9% of requests return in < 300ms (p99 latency)" |
| **SLO** (Service Level Objective) | The target for an SLI | "99.95% availability over 30-day rolling window" |
| **SLA** (Service Level Agreement) | Contractual promise (with consequences) | "99.9% uptime or 10% service credit" |
| **Error Budget** | 100% − SLO = acceptable failure rate | 100% − 99.9% = 0.1% = 43.8 minutes/month of allowed downtime |

### How to Define SLOs in an Interview

1. Start with user experience: "If the feed takes > 2 seconds, users perceive it as slow."
2. Set SLO: "p99 latency < 500ms over 30-day window."
3. Measure: "We track this via histogram metrics and trace span durations."
4. Use error budget: "0.1% error budget means we can have ~43 min/month of degraded performance."
5. Decision framework: "If we've burned < 50% error budget, we push features. > 80%, we freeze features and fix reliability."

## Practical Monitoring Setup

### The Alerting Hierarchy

\`\`\`
1. Page (urgent): "Checkout failure rate > 1% for 5 minutes" → wake someone up
2. Ticket: "Cache hit ratio dropped below 90%" → investigate during work hours
3. Dashboard: "Order creation QPS" → informational, no alert
4. No alert: Debug logs, detailed metrics → cost money; don't alert on them
\`\`\`

### What to Alert On

| Good Alert | Bad Alert |
|---|---|
| User-impacting: "payment failure rate > 1%" | Server-internal: "CPU usage > 80%" (not user-impacting if auto-scaling works) |
| Symptom-based: "p99 latency > 1s" | Cause-based: "thread pool queue depth > 1000" (symptom of what the user sees) |
| Actionable: "cache miss rate > 20% for 10 min" | Non-actionable: "deploy happened" |

### Common Metric Patterns

| Service | Key SLIs |
|---|---|
| **API Gateway** | Request rate, error rate (by status code), p50/p95/p99 latency |
| **Database** | QPS, connection pool usage, replication lag, deadlocks |
| **Cache** | Hit ratio, eviction rate, memory usage, key count |
| **Queue** | Enqueue/dequeue rate, queue depth, consumer lag, DLQ growth |
| **CDN** | Hit ratio, origin offload %, p95 latency, bandwidth |
| **Payment** | Success rate, idempotency replay rate, PSP latency, settlement lag |

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| No observability in design | "I've designed 50 microservices" → "How do you debug them?" → silence | "Every service emits RED metrics + structured logs + trace spans. Jaeger for traces, Prometheus for metrics, ELK for logs." |
| Logging without trace ID | Can't correlate logs across services | "Every log line includes trace_id, span_id, service_name" |
| 100% trace sampling | 1000× the storage cost for no benefit | "1% baseline + 100% for errors + 100% for high-latency traces" |
| Alerting on everything | Too many alerts → ignore all alerts | "Alert only on user-impacting symptoms. SLI-based alerting. Error budget burn rate." |
| No SLOs | "We have monitoring" → but no targets | "SLO: 99.95% availability, p99 < 300ms. Error budget: 21.9 min/month." |
| High-cardinality metrics | \`http_requests{user_id="..."}\` → millions of time series | "No user_id in metrics labels. Aggregate; use logs/traces for per-user debugging." |
| Logging PII | GDPR/CCPA violation; logs are not ephemeral | "Redact PII in logs. Structured logging with PII-safe fields only." |

## Where This Appears Across the 103 Problems

- **Distributed Tracing** (Problem 20): Core tracing architecture — span propagation, sampling, storage
- **Log Aggregation** (Problem 21): ELK pipeline — agent → collector → indexer → search
- **Metrics Aggregation** (Problem 14 Batch 3): StatsD-style push → aggregation → storage → dashboard
- **Realtime Dashboard** (Problem 15 Batch 3): WebSocket-pushed live metrics; materialized views
- **On-Call Escalation** (Problem 16 Batch 3): Alert routing, escalation policy, SLO-driven alerting
- **Payment** (Problem 16): Critical SLIs — payment success rate, PSP latency, idempotency replay rate
- **Chat** (Problem 7): WebSocket connection health, message delivery latency, presence accuracy

## 5-Minute Revision Card

- Three pillars: Metrics (aggregate numbers), Logs (discrete events), Traces (request journey)
- RED metrics: Rate, Errors, Duration — for every service endpoint
- Trace: trace_id across all services. Span: single operation. Propagation: HTTP headers (traceparent, b3).
- Sampling: head (at start) vs tail (after completion). Production: 1% baseline + 100% errors + 100% high latency.
- SLO = target (99.95% availability). SLI = measurement (current uptime). Error Budget = 100% − SLO.
- Alert on symptoms (user impact), not causes (server internals). Error budget burn rate for alert thresholds.
- Golden rules: structured logs, trace_id on every log line, no PII in logs, no user_id in metric labels`;
