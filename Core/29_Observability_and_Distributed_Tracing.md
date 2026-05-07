# Observability and Distributed Tracing

## What It Is
Observability combines metrics, logs, and traces to explain system behavior and accelerate incident diagnosis.

## Why It Matters in Interviews
Scalable systems are not complete without clear debugging and SLO monitoring strategy.

## Three Pillars
- Metrics: trends, rates, latency distributions, error ratios
- Logs: detailed event context and audit signals
- Traces: end-to-end request path with per-hop latency

## Distributed Tracing Basics
- Trace ID spans all services for one request.
- Span captures one operation and timing metadata.
- Propagation headers maintain continuity across hops.

## Practical Monitoring Model
- Define SLOs/SLIs (availability, latency, correctness)
- Alert on symptoms (user impact), not noisy internals only
- Correlate spikes with trace exemplars

## Common Mistakes
- High-cardinality metrics explosion
- Missing trace context propagation at boundaries
- Logging sensitive data without controls

## Interview Follow-up Questions
- Which SLIs matter most for this service?
- How would you debug a p99 latency spike?
- What sampling policy would you use for traces?
