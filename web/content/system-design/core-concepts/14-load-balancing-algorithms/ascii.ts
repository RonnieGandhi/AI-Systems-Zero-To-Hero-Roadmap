export const diagram1 = `                          L4 vs L7 Load Balancing

      Layer 4 (TCP/UDP)                           Layer 7 (HTTP)

  Client ──► L4 LB ──► Server A                 Client ──► L7 LB ──┬──► /users  → User Svc pool
             routes IP:port only                         reads Host,  │
             (fast, no TLS inspect)                      path, cookies └──► /posts  → Feed Svc pool

           ┌────────┐  ┌────────┐                  TLS termination, sticky sessions,
           │Server A│  │Server B│                  WAF rules happen here
           └────────┘  └────────┘

  Health checks: LB probes /health ──► eject unhealthy nodes from pool
  WebSockets: prefer least-connections (not round-robin) for long-lived sockets`;
