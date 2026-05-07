# SQL vs NoSQL

## What It Is
SQL and NoSQL are not "better vs worse" choices. They are trade-off families optimized for different access patterns, consistency needs, and scale behavior.

## Why It Matters in Interviews
Interviewers want workload-first reasoning:
- What is the primary read/write pattern?
- Is strong consistency mandatory?
- What is the schema evolution profile?

## Decision Framework
| Requirement | SQL tends to fit | NoSQL tends to fit |
|---|---|---|
| Strong transactions | Yes | Sometimes (depends on store) |
| Complex joins/reporting | Yes | Usually weaker |
| Massive horizontal writes | Possible but harder | Often easier by design |
| Flexible schema | Limited | Strong advantage |
| Strict data integrity | Strong | Varies by model |

## When to Use / When Not to Use
Use SQL when:
- Relational integrity matters (payments, ledgers, order state)
- Multi-row transactional correctness is core
- Query complexity is high

Use NoSQL when:
- High write throughput and simple access patterns dominate
- Data model evolves quickly
- Low-latency key/document access is primary

Avoid dogmatic choices. Hybrid systems are common.

## Key Trade-offs
- SQL: stronger correctness model, more planning for horizontal scaling.
- NoSQL: easier horizontal scale, often more application-side consistency handling.

## Practical Patterns
- SQL for source of truth + cache layer for read latency.
- SQL + NoSQL split by domain (transactional core vs high-volume timeline/feed).
- CQRS read stores when query shape diverges from write model.

## Common Mistakes
- Choosing NoSQL before defining access patterns
- Assuming SQL cannot scale (it can, with partitioning and careful design)
- Ignoring operational burden of running multiple data stores

## Interview Follow-up Questions
- How would you migrate from SQL to NoSQL safely?
- Where would you enforce idempotency and uniqueness constraints?
- What consistency guarantees are needed for this subsystem?
- Which tables/collections become bottlenecks first?
