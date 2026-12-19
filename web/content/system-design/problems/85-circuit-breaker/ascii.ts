export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                        SERVICE A (Caller instance)                     │
│                                                                        │
│  ┌──────────────────────────────────────────────────────────┐          │
│  │  Application Code                                        │          │
│  │  result = breaker.execute(() -> serviceB.get("/data"),   │          │
│  │                           fallback: () -> cache.get(k))  │          │
│  └──────────────────────┬───────────────────────────────────┘          │
│                         │                                              │
│  ┌──────────────────────▼───────────────────────────────────┐          │
│  │  Bulkhead (20 permits for service B) then Breaker        │          │
│  │  Breaker key: service B + endpoint                       │          │
│  │                                                          │          │
│  │  ┌──────────┐  rate > 50%   ┌───────────┐  wait 30s      │          │
│  │  │  CLOSED  │──────────────►│   OPEN    │──────┐         │          │
│  │  │ pass all │  and >= 20    │ reject    │      │         │          │
│  │  │ record   │  calls        │ run       │      ▼         │          │
│  │  │ outcomes │               │ fallback  │  ┌──────────┐  │          │
│  │  │          │◄──────────────┼───────────┼──│HALF-OPEN │  │          │
│  │  └──────────┘  all 5 probes │           │  │ 5 probes │  │          │
│  │                succeed      │           │◄─│ any fail │  │          │
│  │                             └───────────┘  └──────────┘  │          │
│  │                         (wait doubles: 30, 60, 120, 240, 300s)│          │
│  │                                                          │          │
│  │  Count window: last 100 calls, ring buffer, O(1)         │          │
│  │  Example: 62 of 100 failed or slow = 62% > 50%           │          │
│  │           minimum 20 calls met, so trip OPEN             │          │
│  └──────────────────────┬───────────────────────────────────┘          │
│                         │                                              │
│  ┌──────────────────────▼───────────────────────────────────┐          │
│  │  Metrics Emitter (scraped every 5s)                      │          │
│  │  - state, success, failure, slow, not_permitted          │          │
│  │  - 5 series x 5,000 breakers x 10 instances = 250K       │          │
│  └──────────────────────┬───────────────────────────────────┘          │
│                         │                                              │
└─────────────────────────│──────────────────────────────────────────────┘
                          │ HTTP only when CLOSED or for a HALF-OPEN probe
                          ▼
┌────────────────────────────────────────────────────────────────────────┐
│                   SERVICE B (Downstream Dependency)                    │
│  - Healthy: 200 within the 2s slow-call threshold                      │
│  - Degraded: 5xx, timeouts (3s read limit) and slow calls              │
│  - While the breaker is OPEN it receives no traffic from this caller   │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│                      CONTROL PLANE (Optional)                          │
│                                                                        │
│  ┌────────────────────┐  ┌───────────────────┐  ┌──────────────────┐   │
│  │ Config Service     │  │ Metrics Aggregator│  │ Dashboard        │   │
│  │ (etcd / Consul)    │  │ (Prometheus)      │  │ (Grafana)        │   │
│  │ - thresholds per   │  │ - 50K samples/s   │  │ - open circuits  │   │
│  │   service+endpoint │  │ - alert on        │  │ - fallback rates │   │
│  │ - force open/close │  │   correlated OPEN │  │ - state flaps    │   │
│  └────────────────────┘  └───────────────────┘  └──────────────────┘   │
│                                                                        │
│  ┌────────────────────────────────────────────────────────────────┐    │
│  │  Service Mesh (Envoy / Istio outlier detection)                │    │
│  │  Runs beside the library, not instead of it                    │    │
│  │  - ejects a host after 5 consecutive 5xx (Envoy default)       │    │
│  │  - connection level, language agnostic, no fallback logic      │    │
│  └────────────────────────────────────────────────────────────────┘    │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
`;
