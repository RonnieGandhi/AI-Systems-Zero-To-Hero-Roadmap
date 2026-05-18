export const diagram1 = `
                     Resilience Patterns Architecture
                       
   Circuit Breaker State Machine              Bulkhead Pool Isolation
        ┌──────────────┐                 ┌────────────────────────────────┐
        │    CLOSED    │                 │   App Service Ingress Ports    │
        │ (Normal Ops) │                 └────────┬───────────────┬────────┘
        └──────┬───────┘                          │               │
               │ (Fails > Max%)                   ▼               ▼
               ▼                         ┌──────────────┐ ┌──────────────┐
        ┌──────────────┐                 │ Payment Pool │ │  Order Pool  │
        │     OPEN     │                 │ (10 Threads) │ │ (20 Threads) │
        │ (Fail-Fast)  │                 └──────┬───────┘ └──────┬───────┘
        └──────┬───────┘                        │                │
               │ (Wait Timeout)                 ▼                ▼
               ▼                         ┌──────────────┐ ┌──────────────┐
        ┌──────────────┐                 │ Payment Svc  │ │  Order Svc   │
        │  HALF-OPEN   │                 │  (Starved!)  │ │  (Healthy)   │
        │ (Test Probe) │                 └──────────────┘ └──────────────┘
        └──────────────┘`;

export const diagram2 = ``;
export const diagram3 = ``;
export const diagram4 = ``;
export const diagram5 = ``;
export const diagram6 = ``;
export const diagram7 = ``;
