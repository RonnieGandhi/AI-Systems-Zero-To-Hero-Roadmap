export const diagram1 = `      Forward Proxy (client-side)              Reverse Proxy / API Gateway (server-side)

   ┌─────────┐                                 ┌─────────┐
   │ Client  │                                 │ Client  │
   └────┬────┘                                 └────┬────┘
        │ outbound                                 │ inbound (HTTPS)
        ▼                                          ▼
  ┌───────────┐                              ┌───────────────┐
  │  Forward  │  masks client IP             │ Reverse Proxy │  TLS terminate,
  │   Proxy   │  filters egress              │  (API Gateway)│  auth, rate limit,
  └─────┬─────┘                              └──────┬────────┘  path routing
        │                                           │
        ▼                                    ┌──────┴──────┐
  ┌───────────┐                              ▼             ▼
  │ Internet  │                        ┌───────────┐ ┌───────────┐
  └───────────┘                        │ Service A │ │ Service B │
                                       └───────────┘ └───────────┘
  Client knows it uses a proxy;          Backend IPs hidden from clients;
  origin sees proxy IP.                  origin sees proxy as the client.`;
