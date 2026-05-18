export const diagram1 = `         ┌─────────┐
         │  CLOSED  │ ← Normal operation
         └────┬─────┘
              │ Failure threshold exceeded
              ▼
         ┌─────────┐
         │   OPEN   │ ← Fail fast (no calls to downstream)
         └────┬─────┘
              │ Timeout expires
              ▼
         ┌─────────────┐
         │  HALF-OPEN  │ ← Limited probes to test recovery
         └──────┬──────┘
         Successful│  Failed
         probe     │  probe
         ┌───┘     └───┐
         ▼              ▼
       CLOSED        OPEN`;

export const diagram2 = `Retry 1: wait 100ms    → fail → 
Retry 2: wait 200ms    → fail → 
Retry 3: wait 400ms    → fail → 
Give up (or route to dead-letter queue)

Backoff = initial_backoff × 2^attempt
Jitter = random(0, backoff × 0.3)
Actual wait = backoff + jitter`;

export const diagram3 = `Client: ProcessOrder(order_123) → timeout (no response)
Client: Retry ProcessOrder(order_123) with idempotency_key = "order_123"
Server: Checks deduplication store → "order_123 already processed" → return cached result`;

export const diagram4 = `All requests share a single thread pool:
  User Service ──┬── Payment Service (thread 1 — slow)
                 ├── Order Service  (thread 2 — ok)
                 ├── Notification   (thread 3 — ok)
                 └── Search Service (thread 4 — slow)`;

export const diagram5 = `Bulkhead = separate thread pools / connection pools per dependency:

User Service ──┬──[Pool: Payment, 10 threads]──── Payment Service
               ├──[Pool: Orders, 20 threads]────── Order Service
               ├──[Pool: Notifications, 5 threads]── Notif Service
               └──[Pool: Search, 15 threads]────── Search Service`;

export const diagram6 = `1. Circuit Breaker: "Payment is failing → stop calling it for 30 seconds"
2. Bulkhead: "Payment pool is isolated → other services are unaffected"
3. Retry with backoff: "Failed request → retry 3× with exponential backoff"
4. Timeout: "Each call gets 5 seconds → faster failure detection"
5. Fallback: "Payment failed → show cached cart; allow order without immediate payment"`;

export const diagram7 = `Client → (timeout: 10s) → API Gateway → (timeout: 8s) → Service A → (timeout: 5s) → Service B`;

