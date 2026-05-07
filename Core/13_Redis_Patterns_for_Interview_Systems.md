# Redis Patterns for Interview Systems

## What It Is
Redis is an in-memory data store used for low-latency counters, rate limits, session state, leaderboards, and pub/sub style workflows.

## Why It Matters in Interviews
Redis frequently appears as the first scalability tool in timelines, feed systems, and throttling designs.

## High-Value Patterns
- Rate limiting with token bucket/leaky bucket
- Sliding window counters with sorted sets
- Leaderboards with sorted sets
- Idempotency keys with TTL
- Distributed locks (carefully used)

## Data Structures Mapping
- String: simple counters/flags
- Hash: per-entity attributes
- Set: unique membership
- Sorted Set: ranking/time-ordered windows
- Stream: append-only event ingestion

## Operational Notes
- Choose sensible eviction policy for workload
- Guard against hot keys and memory fragmentation
- Use persistence mode based on durability needs

## Common Mistakes
- Unbounded key growth without TTL
- Using distributed locks without fencing/versioning
- Treating Redis durability like transactional database guarantees

## Interview Follow-up Questions
- Which Redis structure fits this problem best?
- How do you avoid race conditions in counters?
- What happens when Redis is unavailable?
