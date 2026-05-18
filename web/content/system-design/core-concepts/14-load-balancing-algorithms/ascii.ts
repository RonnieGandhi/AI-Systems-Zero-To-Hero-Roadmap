export const diagram1 = `                                 L4 vs L7 Load Balancing Topologies
                                 
      Layer 4 (L4) Load Balancing                 Layer 7 (L7) Load Balancing
  ┌───────────────────────────────────┐       ┌───────────────────────────────────┐
  │ Client ──► L4 LB (TCP Packets)    │       │ Client ──► L7 LB (HTTP Request)   │
  │            - Routes by IP & Port  │       │            - Reads Headers/Paths  │
  └─────────────┬───────────┬─────────┘       └─────────────┬───────────┬─────────┘
                │           │                               │           │
                ▼           ▼                               ▼           ▼
           ┌────────┐   ┌────────┐                     ┌────────┐   ┌────────┐
           │ Server │   │ Server │                     │ /users │   │ /posts │
           │ Node A │   │ Node B │                     │ Node A │   │ Node B │
           └────────┘   └────────┘                     └────────┘   └────────┘`;
