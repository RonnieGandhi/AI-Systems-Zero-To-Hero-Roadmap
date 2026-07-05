export const diagram1 = `
  Idempotency key dedup — duplicate POST short-circuit

  Client                    API Gateway              Dedup Store (Redis/DB)        Handler
    │                            │                            │                        │
    │  POST /charge              │                            │                        │
    │  Idempotency-Key: abc123   │                            │                        │
    ├───────────────────────────►│  GET idempotency:abc123    │                        │
    │                            ├───────────────────────────►│                        │
    │                            │◄── MISS (first attempt) ───┤                        │
    │                            │  SET abc123 = "processing" │                        │
    │                            ├───────────────────────────►│                        │
    │                            │                            │  charge($50)           │
    │                            │                            ├───────────────────────►│
    │                            │                            │◄── 200 + txn_id ───────┤
    │                            │  SET abc123 = cached body  │                        │
    │◄── 200 (txn_id) ───────────┤                            │                        │
    │                            │                            │                        │
    │  POST /charge (retry)      │                            │                        │
    │  Idempotency-Key: abc123   │                            │                        │
    ├───────────────────────────►│  GET idempotency:abc123    │                        │
    │                            ├───────────────────────────►│                        │
    │                            │◄── HIT (cached 200 body) ──┤                        │
    │◄── 200 (same txn_id) ──────┤  (handler NOT invoked)     │                        │
    │                            │                            │                        │

  At-least-once delivery + idempotent handler = effectively-once side effect`;
