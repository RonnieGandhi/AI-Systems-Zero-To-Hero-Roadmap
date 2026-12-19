export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────┐
│        100,000 SERVICE INSTANCES on ~10,000 NODES (5,000 services)   │
│                                                                      │
│  ┌─────────────────────────────┐   ┌─────────────────────────────┐   │
│  │ NODE                        │   │ NODE                        │   │
│  │ payment-svc instance        │   │ order-svc instance          │   │
│  │  - on boot: register        │   │  - on SIGTERM: mark         │   │
│  │  - SIGTERM: drain 30s, then │   │    draining, wait 30s,      │   │
│  │    deregister               │   │    deregister               │   │
│  │ Local Agent (gossip member) │   │ Local Agent (gossip member) │   │
│  │  - HTTP /healthz every 10s  │   │  - sends only status        │   │
│  │    (3s timeout, 3 failures  │   │    changes to servers       │   │
│  │    = critical, ~30s)        │   │  - anti-entropy sync        │   │
│  └──────────────┬──────────────┘   └──────────────┬──────────────┘   │
│                 │ register + status changes (~50/s peak)             │
└─────────────────│──────────────────────────────────│─────────────────┘
                  ▼                                  ▼
┌────────────────────────────────────────────────────────────────────────┐
│                  REGISTRY CLUSTER (per datacenter)                     │
│                                                                        │
│  ┌──────────────────────────────────────────────────────────────┐      │
│  │  5 servers, Raft (quorum 3, tolerates 2 failures)            │      │
│  │  - Leader commits registrations and status changes           │      │
│  │  - Followers apply the log, ~50 MB catalog in memory         │      │
│  │  - Followers answer watch and stale reads                    │      │
│  └──────────────────────────────────────────────────────────────┘      │
│                                                                        │
│  ┌────────────────────────┐  ┌───────────────────────────────────┐     │
│  │  Watch / Push Manager  │  │  DNS Interface                    │     │
│  │  - 50K watch streams   │  │  - payment-svc.service.consul     │     │
│  │  - ~200 watchers per   │  │  - SRV records carry the port     │     │
│  │    service on average  │  │  - TTL 5s, healthy only           │     │
│  │  - push in ~100ms      │  │  - for legacy clients             │     │
│  └────────────────────────┘  └───────────────────────────────────┘     │
│                                                                        │
│  Gossip (LAN) between agents: membership and node failure detection    │
│  Change events also go to Kafka for audit only, never for lookups      │
└──────────────────────────────┬─────────────────────────────────────────┘
                               │ watch push (~100ms) + 10K lookups/s
                               ▼
┌────────────────────────────────────────────────────────────────────────┐
│                    CONSUMING SERVICES (Clients)                        │
│                                                                        │
│  ┌──────────────────────────────────────────────────────────────┐      │
│  │  Client Library / Sidecar Proxy                              │      │
│  │                                                              │      │
│  │  Local Cache (serves 99% of 1M lookups/s)                    │      │
│  │  - Watch for changes, poll every 30s (±10% jitter) as backup │      │
│  │  - Refresh a service when a request to it fails              │      │
│  │  - Disk copy: client can start while the registry is down    │      │
│  │  - Registry unreachable: keep routing on cached instances    │      │
│  │                                                              │      │
│  │  Client-Side Load Balancer                                   │      │
│  │  - Round-robin / weighted / locality-aware                   │      │
│  │  - Circuit breaker per instance                              │      │
│  │  - Retry on a different instance after a failure             │      │
│  └──────────────────────────────────────────────────────────────┘      │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
`;
