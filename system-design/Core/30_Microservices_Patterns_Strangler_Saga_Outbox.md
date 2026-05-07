# Microservices Design Patterns

## What It Is
Microservices patterns are recurring solutions for evolving and operating distributed services safely: Saga, Strangler, Outbox, Idempotency, and resilience controls.

## Why It Matters in Interviews
Many "senior" interview follow-ups are about service boundaries and cross-service correctness. Interviewers expect concrete pattern selection, not generic "use microservices" answers.

## Core Patterns
## Saga Pattern
Coordinates multi-step business workflows across services with compensating actions instead of global locks.
- Orchestration: central coordinator controls steps.
- Choreography: services react to events.

## Strangler Pattern
Incrementally replaces a monolith by routing new/selected traffic to new services while old endpoints remain active.

## Outbox Pattern
Writes domain state change and outbound event in one local transaction; async relay publishes event to broker.

## Idempotency
Ensures retried operations do not duplicate side effects.

## When to Use / When Not to Use
Use Saga when transactions span services and eventual consistency is acceptable.
Use Strangler for low-risk migration from monolith to services.
Use Outbox for reliable event publication after local state updates.

Avoid splitting into many services if team/process maturity is low.

## Key Trade-offs
| Pattern | Benefit | Cost |
|---|---|---|
| Saga | Scales cross-service workflows | Compensation complexity |
| Strangler | Safer migration path | Dual-stack overhead |
| Outbox | Reliable event delivery | Additional relay infrastructure |

## Common Mistakes
- No compensation strategy in Saga flows
- Event ordering assumptions without explicit guarantees
- Over-granular service boundaries causing chatty latency

## Interview Follow-up Questions
- When would you choose Saga over 2PC?
- How do you make a payment workflow retry-safe?
- How does Strangler routing avoid user-visible inconsistencies?
- How do you detect and replay stuck outbox events?
