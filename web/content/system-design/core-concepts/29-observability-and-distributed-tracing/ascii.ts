export const diagram1 = `
  Distributed trace (trace_id: abc123) — span waterfall (wall-clock ms, 1 char = 2 ms)

  ms:                0   10   30        60        100
                     ├────┼────┼─────────┼─────────┤
  API Gateway  10ms  █████
  Auth Service 20ms       ██████████
  Order Svc    30ms                 ███████████████
  Reserve Inv. 30ms                                ███████████████
  Payment      40ms                                ████████████████████

  Reserve Inventory and Payment run in parallel after Order Service finishes.
  Total = 10 + 20 + 30 + max(30, 40) = 100ms  |  Critical path: payment span`;
