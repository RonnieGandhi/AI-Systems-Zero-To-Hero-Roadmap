export const diagram1 = `
  Circuit breaker state machine          Bulkhead thread isolation

        ┌──────────────┐                 ┌────────────────────────────────┐
        │    CLOSED    │                 │        API / Gateway           │
        │ (pass calls) │                 └────────┬───────────────┬───────┘
        └──────┬───────┘                          │               │
               │ failure rate > threshold         ▼               ▼
               ▼                          ┌──────────────┐ ┌──────────────┐
        ┌──────────────┐                  │ Payment pool │ │  Order pool  │
        │     OPEN     │                  │ (10 threads) │ │ (20 threads) │
        │ (fail fast)  │                  └──────┬───────┘ └──────┬───────┘
        └──────┬───────┘                         │                │
               │ cooldown expires                ▼                ▼
               ▼                          ┌──────────────┐ ┌──────────────┐
        ┌──────────────┐                  │ Payment Svc  │ │  Order Svc   │
        │  HALF-OPEN   │                  │  (slow/down) │ │  (healthy)   │
        │ (probe N)    │                  └──────────────┘ └──────────────┘
        └──────────────┘                  Order path unaffected by payment outage

  Retry with exponential backoff + jitter (avoid thundering herd):
  Attempt 1 ──► fail ──► wait 100ms + jitter ──► Attempt 2 ──► wait 200ms ──► ...`;
