# Stream Processing Basics

## What It Is
Stream processing continuously computes over event flows with low latency, often using windows, aggregations, and joins.

## Why It Matters in Interviews
Appears in analytics, fraud detection, ranking, metrics, and alerting systems.

## Core Concepts
- Event time vs processing time
- Watermarks and late data handling
- Windowing: tumbling, hopping, sliding, session
- Stateful operators and checkpoints

## Reliability Model
- At-least-once processing with idempotent sinks is common.
- Exactly-once style processing requires careful state and sink coordination.

## Practical Concerns
- Backpressure control
- Out-of-order events
- Reprocessing and replay strategy

## Common Mistakes
- Ignoring clock skew and event-time correctness
- Unbounded state growth
- No strategy for late arrivals

## Interview Follow-up Questions
- Which window type fits this metric?
- How do you handle replays without double counting?
- What happens when one operator becomes slow?
