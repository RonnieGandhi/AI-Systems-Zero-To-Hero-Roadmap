# Distributed Transactions: 2PC vs Saga

## What It Is
Two common patterns for multi-service transactional workflows:
- 2PC (Two-Phase Commit): coordinator-driven atomic commit.
- Saga: sequence of local transactions with compensation.

## Why It Matters in Interviews
Critical for payment/order/inventory flows where operations span multiple services.

## 2PC
- Pros: atomicity across participants.
- Cons: coordinator bottleneck, blocking behavior, lower availability under failures.

## Saga
- Pros: better scalability and availability.
- Cons: eventual consistency, compensation complexity, visibility into partial progress needed.

## Choosing Framework
Use 2PC when strict atomicity is mandatory and operational constraints allow it.
Use Saga for large-scale microservice workflows where availability and decoupling matter.

## Common Mistakes
- Assuming compensation is always straightforward
- Missing idempotency for retried steps
- Not modeling timeout and orphan step handling

## Interview Follow-up Questions
- How do you recover from partial Saga completion?
- What invariants cannot tolerate eventual consistency?
- How do you track transaction state across services?
