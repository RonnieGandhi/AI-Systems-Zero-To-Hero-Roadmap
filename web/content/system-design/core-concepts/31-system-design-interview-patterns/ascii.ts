export const diagram1 = `
           Reusable Interview Pattern Map
  ┌─────────────────────────────────────────────────────────┐
  │                    Client / Mobile App                  │
  └────────────┬───────────────────────────────┬────────────┘
               │ REST / gRPC                   │ WebSocket / SSE
               ▼                               ▼
        ┌─────────────┐                 ┌──────────────┐
        │  API Layer  │                 │ Real-time    │
        │  (sync)     │                 │ Fan-out Hub  │
        └──────┬──────┘                 └──────┬───────┘
               │                               │
               ▼                               ▼
        ┌─────────────┐    enqueue      ┌──────────────┐
        │ Write Path  │ ──────────────► │ Worker Queue │
        │ + Sharding  │                 │ + Workers    │
        └──────┬──────┘                 └──────┬───────┘
               │                               │
               ▼                               ▼
        ┌─────────────┐                 ┌──────────────┐
        │ Read Replicas│◄── cache ──────│ Object Store │
        │ + CDN Edge  │                 │ (multipart)  │
        └─────────────┘                 └──────────────┘
               │
               ▼
        ┌─────────────┐
        │ Saga /      │
        │ Workflow    │
        └─────────────┘`;

export const diagram2 = ``;
export const diagram3 = ``;
export const diagram4 = ``;
export const diagram5 = ``;
export const diagram6 = ``;
