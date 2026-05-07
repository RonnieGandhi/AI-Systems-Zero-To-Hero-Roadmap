# Message Queues Fundamentals

## What It Is
Message queues decouple producers and consumers via asynchronous delivery, smoothing traffic spikes and improving fault isolation.

## Why It Matters in Interviews
Queue-based buffering is central to resilient, scalable architecture for notifications, media pipelines, and background jobs.

## Core Concepts
- Producer, broker, consumer
- Queue/topic, offset/acknowledgment
- Visibility timeout and retries
- Dead-letter queue (DLQ)

## Delivery Semantics
- At-most-once: may lose messages
- At-least-once: may duplicate messages
- Exactly-once: strong semantics with additional complexity

## Practical Concerns
- Backpressure and consumer lag
- Ordering guarantees scope (partition-level vs global)
- Idempotent consumer design

## Common Mistakes
- No DLQ policy for poison messages
- Retries without jitter leading to retry storms
- Missing monitoring for lag growth

## Interview Follow-up Questions
- Which delivery guarantee do you need and why?
- How do you recover from consumer outages?
- How do you enforce ordering for a user timeline?
