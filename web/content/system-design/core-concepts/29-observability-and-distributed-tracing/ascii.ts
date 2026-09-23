export const diagram1 = `
  Distributed trace (trace_id: abc123) — span waterfall (wall-clock ms)

  0ms        10ms       30ms              60ms                    100ms
  ├──────────┼──────────┼─────────────────┼───────────────────────┤
  │ API Gateway (10ms)    │                 │                       │
  ├──────────┴──────────┤                 │                       │
  │   Auth Service (20ms)                 │                       │
  ├──────────┴────────────────────────────┤                       │
  │   Order Service (30ms own work)       │                       │
  ├──────────┬────────────────────────────┴───────┐               │
  │ Reserve  │ (30ms)         Process Payment (40ms, parallel)    │
  │ Inventory│                                    │               │
  └──────────┴────────────────────────────────────┴───────────────┘
  Total ≈ 10 + 20 + 30 + max(30, 40) = 100ms  |  Critical path: payment span`;
