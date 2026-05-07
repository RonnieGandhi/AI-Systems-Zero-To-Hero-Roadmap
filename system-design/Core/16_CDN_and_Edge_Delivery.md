# CDN, Edge Caching, and Content Delivery

## What It Is
A CDN (Content Delivery Network) serves content from geographically distributed edge locations to reduce latency, offload origin traffic, and improve resilience.

## Why It Matters in Interviews
CDN is a frequent follow-up when you design media, static assets, or public APIs. Interviewers expect clarity on cache keys, invalidation, and origin protection.

## Core Concepts
- Edge cache: first-hop content store near users
- Origin: source of truth backend
- Cache key: what defines uniqueness (URL, headers, query, device variants)
- TTL: freshness lifetime for cached content

## When to Use / When Not to Use
Use CDN when:
- Global users need low-latency content
- Read-heavy workloads dominate
- Static and semi-static payloads are significant

Less useful when:
- Content is highly personalized per request and uncacheable
- Internal-only traffic in single-region systems

## Key Trade-offs
| Choice | Benefit | Cost |
|---|---|---|
| Longer TTL | Better hit ratio | Staler content risk |
| Aggressive purge | Freshness control | Higher origin load |
| Many cache key variants | Correct personalization | Lower cache efficiency |

## Practical Patterns
- Cache static assets with long TTL + versioned URLs.
- For dynamic APIs, cache selective endpoints with short TTL.
- Use stale-while-revalidate for smoother user experience.
- Add origin shielding (mid-tier cache) to prevent origin storms.

## Common Mistakes
- Poor cache key design (accidental low hit ratio)
- Purging entire zones for small changes
- No fallback behavior when edge misses spike

## Interview Follow-up Questions
- How would you invalidate content globally fast?
- How do you prevent cache poisoning?
- What would you cache for a social feed and why?
- How do you measure CDN effectiveness (hit ratio, origin offload, p95 latency)?
