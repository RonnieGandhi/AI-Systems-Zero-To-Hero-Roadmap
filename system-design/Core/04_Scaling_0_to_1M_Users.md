# Scaling from 0 to 1M Users

## What It Is
A staged system evolution strategy: start simple, measure bottlenecks, and introduce complexity only when metrics require it.

## Why It Matters in Interviews
Strong candidates show sequencing, not just end-state architecture. Interviewers care whether you can avoid premature complexity while staying prepared for growth.

## Evolution Path
## Stage 1: 0 to 10K users
- Single service + relational database
- Basic caching for hot reads
- Simple monitoring and alerts

## Stage 2: 10K to 100K users
- Stateless app replicas behind load balancer
- Read replicas
- Background workers for async tasks
- CDN for static/media assets

## Stage 3: 100K to 1M users
- Service decomposition by domain boundaries
- Sharding/partitioning for write-heavy tables
- Event-driven pipelines for non-critical workflows
- Robust observability, rate limiting, and resilience controls

## Stage 4: Beyond 1M
- Multi-region strategy
- Advanced consistency decisions per subsystem
- Capacity planning automation and cost governance

## When to Use / When Not to Use
Use this model when:
- Product and traffic are expected to grow fast
- Team needs predictable migration checkpoints

Do not force every stage when:
- Workload remains small and stable
- Complexity overhead exceeds reliability benefit

## Key Trade-offs
| Decision | Benefit | Cost |
|---|---|---|
| Early microservices | Team autonomy | Operational overhead |
| Late decomposition | Simpler operations | Slower scale response |
| Heavy caching | Lower latency | Invalidation complexity |

## Common Mistakes
- Building "final scale" architecture on day one
- Scaling compute while ignoring DB/query bottlenecks
- No rollback strategy during migrations
- No SLOs to justify scaling work

## Interview Follow-up Questions
- What breaks first at 10x load?
- Which metrics trigger your next scaling step?
- How would you migrate to sharding with minimal downtime?
- What stays in the monolith the longest and why?
