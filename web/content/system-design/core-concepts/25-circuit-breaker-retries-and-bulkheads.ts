export const title = "Circuit Breaker, Retries, and Bulkheads";
export const summary = "| | |";
export const content = `# Circuit Breaker, Retries, and Bulkheads

| | |
|---|---|
| **Study time** | 20 min |
| **Interview weight** | High — "What happens when a downstream service fails?" is asked in every microservice discussion |
| **Prerequisites** | Load Balancing (14), CAP Theorem (07) |
| **Taught in** | Circuit Breaker, Microservices, API Rate Limiter, Payment, Chat, Ecommerce, Service Discovery, Notification System, any multi-service design |

## Why Interviewers Ask This

A distributed system's most dangerous failure mode is cascading failure: Service A calls Service B, which is slow → Service A's thread pool fills with waiting requests → Service A is now slow → Service C (which calls A) fills its thread pool → the entire system collapses. Interviewers test whether you can design systems that fail gracefully, contain damage, and self-heal — not just systems that work on the happy path.

## Circuit Breaker

### The State Machine

\`\`\`
         ┌─────────┐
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
       CLOSED        OPEN
\`\`\`

### Key Parameters

| Parameter | Description | Typical Value |
|---|---|---|
| **Failure threshold** | Consecutive or percentage failures before opening | 50% error rate over 60s window, or 5 consecutive failures |
| **Open timeout** | How long to stay open before allowing half-open probes | 30–60 seconds |
| **Half-open probes** | Number of requests allowed through to test downstream | 1–3 requests |
| **Success threshold** | Consecutive successful probes before closing | 2–5 consecutive successes |
| **Sliding window** | Time window for calculating failure rate | 60–120 seconds |

### What to Count as Failure

- Connection refused / timeout
- HTTP 5xx responses
- Exception from client library
- Responses exceeding maximum latency (slow = effectively failed)

Do NOT count:
- HTTP 4xx (caller's fault, not downstream)
- Business logic rejections (e.g., "insufficient balance" — the service is working correctly)

### Where Should the Circuit Breaker Live?

Always on the **caller** side (the client making the request). The caller has the context: "This dependency is failing. I should stop calling it."

In a service mesh (Envoy, Linkerd, Istio):
- The sidecar proxy implements circuit breaking transparently
- Service code doesn't need to know about circuit breakers
- Centralized policy via control plane

## Retry Patterns

### When to Retry

| Should Retry | Should NOT Retry |
|---|---|
| Transient network error (connection timeout) | HTTP 400 (bad request — will always fail) |
| Temporary overload (503 + Retry-After header) | HTTP 403 (forbidden — retry won't help) |
| Timeout on idempotent operation (GET, safe PUT) | Non-idempotent POST without idempotency key |
| Database deadlock (will resolve on retry) | Request exceeded max payload size |

### Retry Strategy

\`\`\`
Retry 1: wait 100ms    → fail → 
Retry 2: wait 200ms    → fail → 
Retry 3: wait 400ms    → fail → 
Give up (or route to dead-letter queue)

Backoff = initial_backoff × 2^attempt
Jitter = random(0, backoff × 0.3)
Actual wait = backoff + jitter
\`\`\`

**Why jitter?** Without jitter, N clients all retry at exactly the same time → thundering herd → overloads the recovering service. Jitter spreads retries across a window.

### Retry Budget

Limit retries globally, not just per-request:
- Max 10% of total requests can be retries
- If retry budget exhausted → fail fast (don't add load to the struggling system)
- Prevents retry storms from overwhelming downstream

### Idempotency and Retries

This is the critical connection point:

\`\`\`
Client: ProcessOrder(order_123) → timeout (no response)
Client: Retry ProcessOrder(order_123) with idempotency_key = "order_123"
Server: Checks deduplication store → "order_123 already processed" → return cached result
\`\`\`

Without idempotency: duplicate charge, duplicate order, duplicate notification. With idempotency: safe to retry.

## Bulkhead Pattern

### The Problem

\`\`\`
All requests share a single thread pool:
  User Service ──┬── Payment Service (thread 1 — slow)
                 ├── Order Service  (thread 2 — ok)
                 ├── Notification   (thread 3 — ok)
                 └── Search Service (thread 4 — slow)
\`\`\`

Payment is slow → 1000 threads all waiting for Payment → Order and Notification, which are healthy, have no threads available → entire app is down.

### The Solution

\`\`\`
Bulkhead = separate thread pools / connection pools per dependency:

User Service ──┬──[Pool: Payment, 10 threads]──── Payment Service
               ├──[Pool: Orders, 20 threads]────── Order Service
               ├──[Pool: Notifications, 5 threads]── Notif Service
               └──[Pool: Search, 15 threads]────── Search Service
\`\`\`

Payment pool fills up → Payment calls queue/block → but Order, Notification, and Search pools are unaffected.

### Bulkhead Strategies

| Strategy | How | Pros | Cons |
|---|---|---|---|
| **Thread pool isolation** | Separate thread pool per dependency | Strongest isolation | Thread overhead; more context switching |
| **Semaphore isolation** | Limit concurrent calls per dependency | Lower overhead | Blocking calls still consume threads |
| **Connection pool isolation** | Separate HTTP connection pool per service | Network-level isolation | More connections; higher resource usage |
| **Request queue isolation** | Separate queue per dependency | Backpressure without thread waste | Still uses shared threads |

## Combining Patterns: Resilience Stack

\`\`\`
1. Circuit Breaker: "Payment is failing → stop calling it for 30 seconds"
2. Bulkhead: "Payment pool is isolated → other services are unaffected"
3. Retry with backoff: "Failed request → retry 3× with exponential backoff"
4. Timeout: "Each call gets 5 seconds → faster failure detection"
5. Fallback: "Payment failed → show cached cart; allow order without immediate payment"
\`\`\`

### Timeout Layering

\`\`\`
Client → (timeout: 10s) → API Gateway → (timeout: 8s) → Service A → (timeout: 5s) → Service B
\`\`\`

Each layer should have a shorter timeout than the layer calling it. This ensures:
- Service B timeout (5s) happens first → Service A gets a meaningful error
- Service A can retry or fallback within its remaining budget
- API Gateway gets a response within its 8s budget

Failure to layer timeouts: Client waits 10 seconds → Gateway times out at 8 seconds → returns error → but Client doesn't see it for 10 seconds.

## How to Answer in an Interview

1. **Identify the failure**: "If the Payment service becomes slow, synchronous calls from Order service will block..."
2. **Propose the pattern**: "We'd use a circuit breaker on the Order → Payment call path. After 5 consecutive timeouts or 50% failure rate in a 60-second window, the circuit opens and we fail fast."
3. **Add layers**: "We'd combine with bulkheads: Payment calls have a dedicated thread pool; Order and Inventory calls are unaffected. Retries with exponential backoff + jitter for transient failures. A fallback that allows orders to be created without immediate payment confirmation."
4. **Discuss idempotency**: "Payment retries use idempotency keys to prevent double-charging."
5. **Observability**: "Circuit state changes trigger alerts. We monitor open circuit duration, retry rate, and fallback frequency."

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| No idempotency before retries | Retrying a non-idempotent POST = duplicate charge | "Our retry strategy requires idempotency keys on all write operations" |
| Retry without backoff + jitter | Thundering herd kills the recovering service | "Exponential backoff: 100ms → 200ms → 400ms. Random jitter ±30%." |
| Infinite retries | Never fails; just accumulates threads → OOM | "Max 3 retries → dead-letter queue. Retry budget: max 10% of total throughput." |
| Circuit breaker at the wrong place | Breaker on service side means it can't control its callers | "Circuit breaker on the CALLER (client) side. Service mesh makes this transparent." |
| No timeout layering | Client timeout > service timeout = wasted waiting | "Timeout waterfall: Client 10s > Gateway 8s > Service 5s > DB 2s" |
| No fallback strategy | Circuit is open → user sees an error page | "Fallback: serve stale cache, return degraded response, or queue for async processing" |

## Where This Appears Across the 103 Problems

- **Circuit Breaker** (Problem 18 Batch 2): The full circuit breaker design — state machine, failure detection, fallback
- **Microservices** (Problem 30): Circuit breaker + retry + bulkhead + timeout layering
- **Payment** (Problem 16): Payment retry with idempotency keys; circuit breaker on PSP integration; timeout layering
- **Chat** (Problem 7): WebSocket connection retry with exponential backoff; circuit breaker on push notification service
- **Ecommerce** (Problem 23): Order → Inventory → Payment saga with per-step retry and compensation
- **Notification System** (Problem 8): Per-channel circuit breaker (SMS down → circuit open; push continues)
- **Service Discovery** (Problem 19 Batch 2): Circuit breaker integration — unhealthy instance detected → circuit opens for that instance

## 5-Minute Revision Card

- Circuit breaker states: CLOSED (normal) → OPEN (fail fast) → HALF-OPEN (probe) → CLOSED or OPEN
- Parameters: failure threshold, open timeout, half-open probes, success threshold, sliding window
- Retry: exponential backoff + jitter, idempotency required for writes, retry budget (max % of traffic)
- Bulkhead: isolate resource pools per dependency → failure in one pool doesn't cascade
- Timeout layering: each hop has shorter timeout than caller; client waits longest
- Fallback: cached response, degraded output, async queuing, graceful message
- Circuit breaker lives on CALLER side (client/service making the call)
- Resilience is layers: circuit breaker + bulkhead + retry + timeout + fallback working together`;
