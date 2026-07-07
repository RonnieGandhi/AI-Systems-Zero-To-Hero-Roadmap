export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                        SERVICE A (Caller)                              │
│                                                                        │
│  ┌──────────────────────────────────────────────────────────┐          │
│  │  Application Code                                        │          │
│  │                                                          │          │
│  │  result = circuitBreaker.execute(() -> {                 │          │
│  │      return httpClient.call(serviceB, "/api/data");      │          │
│  │  }, fallback: () -> {                                    │          │
│  │      return cache.get("last_known_data");                │          │
│  │  });                                                     │          │
│  └──────────────────────┬───────────────────────────────────┘          │
│                         │                                              │
│  ┌──────────────────────▼───────────────────────────────────┐          │
│  │  Circuit Breaker (In-Process)                            │          │
│  │                                                          │          │
│  │  ┌─────────┐    ┌───────────┐    ┌─────────┐             │          │
│  │  │ CLOSED  │───►│   OPEN    │───►│HALF-OPEN│             │          │
│  │  │         │    │           │    │         │             │          │
│  │  │ Pass all│    │ Block all │    │ Allow   │             │          │
│  │  │ requests│    │ requests  │    │ N probe │             │          │
│  │  │         │    │ Return    │    │ requests│             │          │
│  │  │ Track   │◄───│ fallback  │◄───│         │             │          │
│  │  │ metrics │    │           │    │ If probe│             │          │
│  │  │         │    │ Wait for  │    │ succeeds│             │          │
│  │  │ If fail │    │ timeout   │    │ → CLOSED│             │          │
│  │  │ rate >  │    │ then →    │    │ If fails│             │          │
│  │  │ thresh  │    │ HALF-OPEN │    │ → OPEN  │             │          │
│  │  │ → OPEN  │    │           │    │         │             │          │
│  │  └─────────┘    └───────────┘    └─────────┘             │          │
│  │                                                          │          │
│  │  Sliding Window:                                         │          │
│  │  ┌─┬──┬─┬──┬─┬──┬─┬─┬──┬─┐                               │          │
│  │  │✓│✓│✗│✓│✗│✗│✓│✗│✗│✗│  fail rate: 60%                   │          │
│  │  └──┴──┴──┴──┴──┴──┴──┴──┘   threshold: 50%              │          │
│  │  Last 10 calls (sliding window)     → TRIP OPEN!         │          │
│  └──────────────────────────────────────────────────────────┘          │
│                         │                                              │
│  ┌──────────────────────▼───────────────────────────────────┐          │
│  │  Metrics Emitter                                         │          │
│  │  - Circuit state transitions → Prometheus / StatsD       │          │
│  │  - Call outcomes (success/failure/timeout/rejected)      │          │
│  │  - Latency histogram                                     │          │
│  │  - Fallback invocations count                            │          │
│  └──────────────────────┬───────────────────────────────────┘          │
│                         │                                              │
└─────────────────────────│──────────────────────────────────────────────┘
                          │ HTTP (when circuit CLOSED / HALF-OPEN probe)
                          ▼
┌────────────────────────────────────────────────────────────────────────┐
│                   SERVICE B (Downstream Dependency)                    │
│                                                                        │
│  ┌──────────────────────────────────────────────────────────────┐      │
│  │  /api/data endpoint                                          │      │
│  │  - Healthy: 200 in < 100ms                                   │      │
│  │  - Degraded: 5xx / timeout → failures counted in sliding win │      │
│  │  - When circuit OPEN: receives zero traffic (fail fast)      │      │
│  └──────────────────────────────────────────────────────────────┘      │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
                          │
                          ▼
┌────────────────────────────────────────────────────────────────────────┐
│                   CONTROL PLANE (Optional)                             │
│                                                                        │
│  ┌────────────────────┐  ┌───────────────────┐  ┌──────────────────┐   │
│  │ Config Service     │  │ Metrics Aggregator│  │ Dashboard        │   │
│  │ (etcd / Consul)    │  │ (Prometheus)      │  │ (Grafana)        │   │
│  │                    │  │                   │  │                  │   │
│  │ - Threshold configs│  │ - Aggregate CB    │  │ - Service health │   │
│  │   per service      │  │   metrics from    │  │   map            │   │
│  │ - Manual overrides │  │   all instances   │  │ - Open circuits  │   │
│  │ - Feature flags    │  │ - Alert on open   │  │   alerts         │   │
│  │   for fallback     │  │   circuits        │  │ - Fallback rates │   │
│  │   behavior         │  │                   │  │ - Latency trends │   │
│  └────────────────────┘  └───────────────────┘  └──────────────────┘   │
│                                                                        │
│  ┌────────────────────────────────────────────────────────────────┐    │
│  │  Service Mesh Integration (Envoy / Istio)                      │    │
│  │                                                                │    │
│  │  Alternative to in-process CB: sidecar proxy handles CB logic  │    │
│  │  - outlier_detection in Envoy config                           │    │
│  │  - Ejection: remove unhealthy upstream from load balancer pool │    │
│  │  - Per-host circuit breaking (vs per-service in-process)       │    │
│  │  - Advantage: language-agnostic, centrally managed             │    │
│  │  - Disadvantage: less flexible fallback logic                  │    │
│  └────────────────────────────────────────────────────────────────┘    │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
`;
