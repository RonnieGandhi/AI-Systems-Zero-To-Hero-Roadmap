# Circuit Breaker, Retries, and Bulkheads

## What It Is
Resilience patterns that prevent cascading failures in distributed systems.
- Circuit breaker: stop calling failing dependency temporarily.
- Retries: reattempt transient failures with backoff.
- Bulkheads: isolate resources so one failure domain cannot consume all capacity.

## Why It Matters in Interviews
Reliability discussions are incomplete without failure-containment strategy.

## Circuit Breaker States
- Closed: normal traffic
- Open: fail fast
- Half-open: limited probes to test recovery

## Retry Best Practices
- Use exponential backoff + jitter
- Respect idempotency requirements
- Enforce retry budgets/timeouts

## Bulkhead Patterns
- Separate thread pools/queues per dependency class
- Rate limit expensive downstream calls

## Common Mistakes
- Retrying non-idempotent operations blindly
- No timeout layering (client + service + dependency)
- Shared resource pools across unrelated traffic classes

## Interview Follow-up Questions
- How do you avoid retry storms?
- Where should circuit breaker live (client or service)?
- What should fail-open vs fail-closed in your system?
