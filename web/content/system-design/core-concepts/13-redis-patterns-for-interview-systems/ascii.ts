export const diagram1 = `                    Redis Sliding-Window Rate Limiter (ZSET)

  API Gateway ──► Redis (single-threaded, atomic per command)

  Step 1  ZADD rate:user:100 <now_ms> <now_ms>:<uuid>     add this request
          │
          ▼
  Step 2  ZREMRANGEBYSCORE rate:user:100 0 <now_ms-60000>  drop expired window
          │
          ▼
  Step 3  ZCARD rate:user:100                              count active requests
          │
          ▼
  Step 4  if ZCARD > limit → HTTP 429 else allow

  Production: wrap steps 2–4 in a Lua script for atomicity under concurrency.`;
