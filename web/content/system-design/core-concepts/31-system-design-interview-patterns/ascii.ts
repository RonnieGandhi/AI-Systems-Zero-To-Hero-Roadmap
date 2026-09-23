export const diagram1 = `
  Reusable interview architecture — compose only what the problem needs

  ┌─────────────────────────────────────────────────────────┐
  │                 Client / Mobile App                     │
  └────────────┬───────────────────────────────┬────────────┘
               │ REST / gRPC (sync)            │ WebSocket / SSE (push)
               ▼                               ▼
        ┌─────────────┐                 ┌──────────────┐
        │  API Layer  │                 │ Real-time    │
        │  + auth     │                 │ Fan-out Hub  │
        └──────┬──────┘                 └──────┬───────┘
               │                               │
               ▼                               ▼
        ┌─────────────┐    enqueue      ┌──────────────┐
        │ Write Path  │ ──────────────► │ Worker Queue │
        │ + sharding  │                 │ + workers    │
        └──────┬──────┘                 └──────┬───────┘
               │                               │
               ▼                               ▼
        ┌─────────────┐                 ┌──────────────┐
        │ Read replicas│◄── cache ──────│ Object store  │
        │ + CDN edge  │                 │ (multipart)   │
        └──────┬──────┘                 └──────────────┘
               │
               ▼
        ┌─────────────┐
        │ Saga /      │  multi-step workflows with compensations
        │ workflow    │
        └─────────────┘`;
