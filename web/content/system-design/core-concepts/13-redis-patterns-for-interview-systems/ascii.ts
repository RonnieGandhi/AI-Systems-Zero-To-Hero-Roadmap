export const diagram1 = `ZADD rate:user:123 {now_ms} {now_ms}:{request_id}
ZREMRANGEBYSCORE rate:user:123 0 {now_ms - 60000}   # Remove old entries
ZCARD rate:user:123                                  # Count in last minute
→ If count > limit, reject`;

