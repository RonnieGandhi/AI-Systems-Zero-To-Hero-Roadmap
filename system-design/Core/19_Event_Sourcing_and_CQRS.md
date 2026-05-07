# Event Sourcing and CQRS

## What It Is
- Event Sourcing: store state changes as immutable events.
- CQRS: separate write model from read model to optimize each path independently.

## Why It Matters in Interviews
Useful when auditability, history reconstruction, and divergent read/write workloads are key design drivers.

## Event Sourcing Basics
- Append-only event log is source-of-truth.
- Rebuild state by replaying events.
- Snapshots reduce replay cost.

## CQRS Basics
- Command side enforces invariants and writes events.
- Query side serves denormalized, fast read views.

## Trade-offs
- Strong audit/history benefits
- Higher operational and mental complexity
- Event versioning and schema evolution overhead

## Common Mistakes
- No idempotency on event handlers
- Tight coupling between event schemas and consumers
- Underestimating projection lag implications

## Interview Follow-up Questions
- When would you avoid event sourcing?
- How do you migrate event schema versions?
- How do you recover a corrupted projection?
