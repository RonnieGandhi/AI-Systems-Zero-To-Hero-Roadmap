export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                    SERVICE INSTANCES                                    │
│                                                                        │
│  ┌────────────┐  ┌────────────┐  ┌────────────┐  ┌────────────┐      │
│  │ payment-svc│  │ payment-svc│  │ order-svc  │  │ user-svc   │      │
│  │ instance-1 │  │ instance-2 │  │ instance-1 │  │ instance-1 │      │
│  │            │  │            │  │            │  │            │      │
│  │ On startup:│  │            │  │            │  │            │      │
│  │ Register   │  │            │  │            │  │            │      │
│  │ with SD    │  │            │  │            │  │            │      │
│  │            │  │            │  │            │  │            │      │
│  │ Heartbeat  │  │            │  │            │  │            │      │
│  │ every 10s  │  │            │  │            │  │            │      │
│  └─────┬──────┘  └─────┬──────┘  └─────┬──────┘  └──────┬─────┘      │
│        │               │               │                 │            │
└────────│───────────────│───────────────│─────────────────│────────────┘
         │               │               │                 │
         └───────────────┼───────────────┼─────────────────┘
                         │               │
┌────────────────────────▼───────────────▼──────────────────────────────┐
│                SERVICE DISCOVERY CLUSTER                               │
│                                                                        │
│  ┌──────────────────────────────────────────────────────────────┐      │
│  │  Service Registry (Consul / etcd / ZooKeeper / Eureka)      │      │
│  │                                                              │      │
│  │  ┌────────────────────────────────────────────┐              │      │
│  │  │  Consensus Layer (Raft / ZAB)              │              │      │
│  │  │  - 3 or 5 nodes for HA                     │              │      │
│  │  │  - Leader handles writes (register/dereg)  │              │      │
│  │  │  - All nodes handle reads                  │              │      │
│  │  │  - Data replicated to all nodes            │              │      │
│  │  └────────────────────────────────────────────┘              │      │
│  │                                                              │      │
│  │  ┌────────────────────────────────────────────┐              │      │
│  │  │  Health Checker                             │              │      │
│  │  │  - HTTP GET /healthz every 10s per instance │              │      │
│  │  │  - 3 consecutive failures → mark unhealthy │              │      │
│  │  │  - Recovery: 2 consecutive passes → healthy│              │      │
│  │  │  - Gossip-based distributed health (Consul)│              │      │
│  │  └────────────────────────────────────────────┘              │      │
│  │                                                              │      │
│  │  ┌────────────────────────────────────────────┐              │      │
│  │  │  Watch / Push Manager                       │              │      │
│  │  │  - Long-poll / gRPC streaming to clients   │              │      │
│  │  │  - Push updates on service changes         │              │      │
│  │  │  - Blocking query with index (Consul style)│              │      │
│  │  └────────────────────────────────────────────┘              │      │
│  │                                                              │      │
│  │  ┌────────────────────────────────────────────┐              │      │
│  │  │  DNS Interface                              │              │      │
│  │  │  - payment-svc.service.consul → A records  │              │      │
│  │  │  - SRV records with port info              │              │      │
│  │  │  - TTL: 0 or very short (5s)               │              │      │
│  │  │  - For legacy clients that only speak DNS  │              │      │
│  │  └────────────────────────────────────────────┘              │      │
│  └──────────────────────────────────────────────────────────────┘      │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│                    CONSUMING SERVICES (Clients)                        │
│                                                                        │
│  ┌──────────────────────────────────────────────────────────────┐      │
│  │  Client Library / Sidecar Proxy                              │      │
│  │                                                              │      │
│  │  ┌────────────────────────────────────────────┐              │      │
│  │  │  Local Cache                                │              │      │
│  │  │  - Cached service → instances mapping      │              │      │
│  │  │  - Updated via watch/push or periodic poll │              │      │
│  │  │  - If SD cluster unreachable → use cache   │              │      │
│  │  │    (stale but available > nothing)          │              │      │
│  │  └────────────────────────────────────────────┘              │      │
│  │                                                              │      │
│  │  ┌────────────────────────────────────────────┐              │      │
│  │  │  Client-Side Load Balancer                  │              │      │
│  │  │  - Round-robin / weighted / least-connections│             │      │
│  │  │  - Circuit breaker per instance              │             │      │
│  │  │  - Retry with different instance on failure  │             │      │
│  │  └────────────────────────────────────────────┘              │      │
│  └──────────────────────────────────────────────────────────────┘      │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
`;
