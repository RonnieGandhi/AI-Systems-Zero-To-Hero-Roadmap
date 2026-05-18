export const diagram1 = `
                Microservices Patterns Topology
                      
   Strangler Fig Pattern                    Sidecar Proxy Mesh Pod
  ┌──────────────────────┐                 ┌──────────────────────────────┐
  │     API Gateway      │                 │          Kubernetes Pod      │
  └──────────┬───────────┘                 │  ┌────────────────────────┐  │
             │                             │  │   Application Container│  │
      ┌──────┴──────┐                      │  └───────────┬────────────┘  │
      ▼ (Old Paths) ▼ (New Paths)          │              │ (Localhost)   │
  ┌───────┐     ┌───────────┐              │  ┌───────────▼────────────┐  │
  │ Legacy│     │    New    │              │  │ Sidecar Proxy (Envoy)  │  │
  │ Mono  │     │ Micro Svc │              │  └───────────┬────────────┘  │
  └───────┘     └───────────┘              └──────────────┼───────────────┘
                                                          ▼ (mTLS Outbound)
                                                    Service Mesh Network`;

export const diagram2 = ``;
export const diagram3 = ``;
export const diagram4 = ``;
export const diagram5 = ``;
export const diagram6 = ``;
