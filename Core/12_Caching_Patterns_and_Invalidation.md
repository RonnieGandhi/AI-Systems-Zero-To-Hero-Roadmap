# Caching Patterns and Invalidation

## What It Is
Caching stores frequently used data closer to compute to reduce latency and backend load. Invalidation ensures cached data does not drift too far from source-of-truth.

## Why It Matters in Interviews
Caching is often the first major performance lever and a frequent source of correctness bugs.

## Common Patterns
- Cache-aside: app loads data, writes cache after DB read.
- Read-through: cache layer fetches source on miss.
- Write-through: write cache and source together.
- Write-back: write cache first, flush later.

## Invalidation Techniques
- TTL expiration
- Event-based invalidation on source updates
- Versioned keys for bulk-safe refresh
- Stale-while-revalidate for smoother reads

## Failure Scenarios
- Cache stampede/thundering herd
- Hot key overload
- Cache outage fallback behavior

## Common Mistakes
- No stampede protection
- Cache key design that prevents reuse
- Treating cache as source-of-truth

## Interview Follow-up Questions
- Which pattern fits this workload and why?
- How do you avoid stale reads for critical flows?
- How do you handle cache cold-starts?
