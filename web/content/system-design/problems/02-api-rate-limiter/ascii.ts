export const architectureAscii = `
                              ┌──────────────┐
                              │   Clients    │
                              └──────┬───────┘
                                     │
                              ┌──────▼───────┐
                              │    L7 Load   │
                              │   Balancer   │
                              └──────┬───────┘
                                     │
                              ┌──────▼───────┐
                              │ Rate Limiter │  ← Middleware / Sidecar
                              │  Middleware  │     (local rules cache)
                              └──────┬───────┘
                                     │
                    ┌────────────────┼────────────────┐
                    │                │                │
             ┌──────▼──────┐ ┌───────▼─────┐  ┌───────▼─────┐
             │ API Server  │ │ API Server  │  │ API Server  │
             │  Instance 1 │ │  Instance 2 │  │  Instance N │
             └─────────────┘ └─────────────┘  └─────────────┘
                    │                │                │
                    └────────────────┼────────────────┘
                                     │
                              ┌──────▼───────┐
                              │    Redis     │
                              │   Cluster    │  ← Centralized counters
                              │ (Rate State) │
                              └──────┬───────┘
                                     │
                              ┌──────▼───────┐
                              │  Rules DB    │  ← Rate limit configurations
                              │ (MySQL/Cfg)  │
                              └──────┬───────┘
                                     │
                              ┌──────▼───────┐
                              │  Rules       │
                              │  Config Svc  │  ← Admin dashboard to manage rules
                              └──────────────┘
`;
