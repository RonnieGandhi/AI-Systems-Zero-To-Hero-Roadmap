export const diagram1 = `                         Redis Sliding Window Rate Limiter
                         
  ┌───────────────────────────────────────────────────────────────────────┐
  │ 1. Add current request timestamp as both value and score to ZSET:     │
  │    ZADD rate:user:100 <now_ms> <now_ms>:<request_uuid>                │
  └───────────────────────────────────────────────────────────────────────┘
                                      │
                                      ▼
  ┌───────────────────────────────────────────────────────────────────────┐
  │ 2. Purge expired requests older than the sliding window boundary:     │
  │    ZREMRANGEBYSCORE rate:user:100 0 <now_ms - 60000>                  │
  └───────────────────────────────────────────────────────────────────────┘
                                      │
                                      ▼
  ┌───────────────────────────────────────────────────────────────────────┐
  │ 3. Query the number of active requests in the current window:         │
  │    ZCARD rate:user:100                                                │
  └───────────────────────────────────────────────────────────────────────┘
                                      │
                                      ▼
  ┌───────────────────────────────────────────────────────────────────────┐
  │ 4. Evaluate: If ZCARD > MaxLimit, return HTTP 429 (Too Many Requests) │
  └───────────────────────────────────────────────────────────────────────┘`;
