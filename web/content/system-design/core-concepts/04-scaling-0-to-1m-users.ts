export const title = "Scaling from 0 to 1M Users";
export const summary = "| | |";
export const content = `# Scaling from 0 to 1M Users

| | |
|---|---|
| **Study time** | 20 min |
| **Interview weight** | Very high — "How would you scale this from 1K to 1M users?" appears in almost every design round |
| **Prerequisites** | Estimation (01), SQL vs NoSQL (06), Load Balancing (14), Caching (12) |
| **Taught in** | Every product system (News Feed, Chat, Uber, Ecommerce, etc.) and every infrastructure system (CDN, Rate Limiter, Job Scheduler) |

## Why Interviewers Ask This

This question tests whether you sequence complexity, not whether you memorize architecture. The strongest answer shows you would deliberately start simple and only add infrastructure when the previous stage's bottleneck is actually measured — not predicted. A candidate who jumps to "microservices + Kafka + Redis Cluster + 20 Cassandra nodes" for 1,000 users loses credibility instantly. A candidate who says "single server with Postgres and a backup script; we migrate to read replicas at 10K users when we measure DB read saturation > 70%" wins.

## Stage 1: 0 to 10K Users (Single Box)

**Architecture**: Single server running app + DB on same machine.

**What you have**:
- Monolithic application
- SQL database (Postgres/MySQL)
- Cron jobs for background work
- Basic monitoring (CPU, memory, disk, DB connections)

**What you deliberately do NOT have**:
- No load balancer (single server)
- No caching layer (DB buffer pool is enough)
- No message queue (sync processing for everything)
- No read replicas (single writer, single reader)

**When to leave this stage**: When the DB hits 60–70% sustained CPU or connection pool exhaustion. Measure — don't guess.

## Stage 2: 10K to 100K Users (Separation of Concerns)

**What changes**:

| Change | Why |
|---|---|
| App + DB on separate machines | Competing for CPU/RAM on one box now matters |
| Add read replicas | Read-heavy workloads offload primary |
| Stateless app tier with LB | Horizontal scale for application compute |
| Application-level caching (Redis/Memcached) | Hot queries (sessions, config, popular content) bypass DB |
| CDN for static assets | Offload image/CSS/JS serving; reduce origin bandwidth |
| Async workers (basic queue) | Move email, thumbnail generation, notifications off the hot path |

**What you deliberately do NOT do**:
- No sharding (single DB primary can handle this scale with good indexing)
- No microservices (monolith with background workers is operationally simpler)
- No multi-region (latency not yet critical; operational cost too high)

**The architecture at this stage**:
\`\`\`
Users → CDN (static) → LB → App Servers → Redis (cache) → DB Primary + Read Replicas
                                              ↓
                                         Background Queue → Workers
\`\`\`

## Stage 3: 100K to 1M Users (Specialization)

**What changes**:

| Change | Why |
|---|---|
| DB sharding/partitioning | Single primary write throughput saturated; reads can no longer be cached |
| Service decomposition | Teams grow; monolith deployment becomes bottleneck; independent scaling needed |
| Event-driven pipelines | Async boundaries for non-critical workflows (analytics, recommendation updates, search indexing) |
| Robust observability | Debugging distributed failures requires traces, structured logs, centralized metrics |
| Rate limiting + circuit breakers | Protect downstream services from cascading failure |
| Feature flags + canary deploys | Safe rollout in a distributed system |

**The architecture at this stage**:
\`\`\`
Client → CDN → API Gateway (rate limits, auth) → Service Mesh
           ├── Feed Service → Redis → Sharded Timeline DB
           ├── User Service → Redis → Sharded User DB
           ├── Chat Service → WebSocket → Kafka → Chat DB
           └── Analytics Pipeline → Kafka → Flink → Data Warehouse
\`\`\`

## Stage 4: Beyond 1M (Multi-Region)

**What changes**:

| Change | Why |
|---|---|
| Multi-region deployment | Latency, regulatory compliance, disaster recovery |
| Geo-routed DNS or Anycast | Route users to nearest healthy region |
| Cross-region replication | Async replication with conflict resolution strategy |
| Per-region data sovereignty | GDPR, data localization laws |
| Cost governance | Capacity planning, spot instance usage, reserved capacity commitment |

## How to Present This in an Interview

Don't list all four stages. Instead:

1. Ask: "What scale are we designing for today?"
2. Present the architecture for the target scale.
3. Then say: "If we started smaller, I'd begin with [Stage 1]. The trigger to move to the current architecture would be [specific metric threshold]. Here's the migration path..."

This shows you can architect both the destination AND the journey.

## Key Cross-Cutting Patterns

### What Breaks First at Each Scale?

| Users | Most common bottleneck | Fix |
|---|---|---|
| 1K–10K | Single server CPU/RAM | Separate app + DB |
| 10K–100K | DB reads | Read replicas + cache |
| 100K–1M | DB writes | Sharding |
| 1M–10M | Cross-service latency | Async boundaries, CQRS, regional routing |
| 10M+ | Hot partitions, regional consistency | Hot key isolation, geo-partitioning, eventual consistency |

### The "Don't Jump" Rule

Never implement a Stage 4 solution for a Stage 1 problem. Every piece of infrastructure you add:
- Costs money
- Adds operational complexity
- Adds failure modes
- Requires monitoring and on-call knowledge

The correct answer is always: "We'd start simple, measure the bottleneck, then add only what solves the measured problem."

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| Microservices at day one | Shows you've never operated a small system | Start with monolith; decompose only when team/scale demands it |
| Scaling before measuring | Architecture not driven by data | Mention specific metric thresholds for each transition |
| Ignoring the migration | "Just shard it" without discussing how | Discuss dual-write, shadow read, gradual cutover |
| No rollback strategy | Migrations fail; what then? | Mention canary, feature flag, traffic mirroring before full cutover |
| Forgetting cost | Architecture costs real money | Mention that simplicity is cheaper at low scale |

## Where This Appears Across the 103 Problems

Every product-system problem includes a scaling discussion. The ones where scaling path is THE core discussion:

- **URL Shortener** (Problem 1): Cache scaling, DB partitioning as traffic grows
- **News Feed** (Problem 6): Read-heavy at all scales; different bottlenecks at 1K vs 1M vs 100M DAU
- **Chat** (Problem 7): Connection count scaling is the primary constraint
- **Ecommerce** (Problem 23): Flash-sale spikes vs steady-state traffic
- **Scaling 0 to 1M Users**: Not a separate problem — this is the mental framework applied to every problem

## 5-Minute Revision Card

- Stage 1 (0–10K): single box, measure, don't overbuild
- Stage 2 (10K–100K): separate app+DB, read replicas, cache, CDN, async workers
- Stage 3 (100K–1M): sharding, service decomposition, events, observability
- Stage 4 (1M+): multi-region, geo-routing, data sovereignty, cost governance
- Always give a metric trigger for each transition ("when DB CPU > 70% sustained...")
- Always mention the migration path with safety (dual-write, shadow, canary rollback)
- The "don't jump" rule: complexity matches measured need, not predicted need`;
