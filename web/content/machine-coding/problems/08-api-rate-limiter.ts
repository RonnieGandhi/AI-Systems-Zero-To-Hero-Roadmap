export const title = "API Rate Limiter";
export const summary = "Design a thread-safe API rate limiter supporting multiple algorithms (token bucket, sliding window) configurable per client, with fail-open and fail-closed modes.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "Token Bucket, Sliding Window";
export const content = `# API Rate Limiter

## Problem statement

Design a thread-safe API rate limiter supporting multiple algorithms (token bucket, sliding window) configurable per client, with fail-open and fail-closed modes.

## Core entities

- \`RateLimiter\` interface: \`boolean allow(String clientId)\`
- \`TokenBucketLimiter\`: capacity, refill rate, last-refill timestamp per client
- \`SlidingWindowLogLimiter\`: timestamped request log per client, window size
- \`RateLimiterFactory\` resolving algorithm by config
- \`ClientConfig\` with limit, window, and algorithm type

## Key design decisions

- **Strategy pattern**: algorithm implementations behind \`RateLimiter\` interface
- Token bucket: lazy refill on each \`allow()\` call — no background thread needed
- Sliding window log: evict expired timestamps before counting — O(n) but exact

## Critical interview points

- Atomicity: \`check-then-act\` must be atomic per client — use \`synchronized\` or \`ReentrantLock\`
- Distributed rate limiting: single-node approach won't work at scale — discuss Redis + Lua script atomic increment
- Sliding window counter (approximation): trade exactness for O(1) memory via two-window interpolation

## Interview checklist

1. Implement token bucket with lazy refill
2. Show sliding window log variant
3. Add per-client config lookup
4. Discuss distributed rate limiting with Redis
5. Handle fail-open vs fail-closed on limiter outage`;
