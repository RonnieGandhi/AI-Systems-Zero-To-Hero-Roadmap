export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                     DATA INGESTION LAYER                               │
│                                                                        │
│  Driver App                    Rider App                               │
│  (GPS every 4s)                (ride request)                          │
│       │                              │                                 │
│  ┌────▼─────────┐             ┌──────▼─────────┐                       │
│  │ Location     │             │ Ride Request   │                       │
│  │ Service      │             │ Service        │                       │
│  │ (validate,   │             │ (validate,     │                       │
│  │  H3 zone     │             │  geocode,      │                       │
│  │  assignment) │             │  H3 zone)      │                       │
│  └────┬─────────┘             └──────┬─────────┘                       │
│       │                              │                                 │
│  ┌────▼───────────┐           ┌──────▼───────────┐                     │
│  │ Kafka          │           │ Kafka            │                     │
│  │ driver-        │           │ ride-requests    │                     │
│  │ locations      │           │ (key = res 7     │                     │
│  │ (key = res 7   │           │  zone id)        │                     │
│  │  zone id)      │           └──────┬───────────┘                     │
│  └────┬───────────┘                  │                                 │
│       │                              │                                 │
└───────│──────────────────────────────│─────────────────────────────────┘
        │                              │
┌───────│──────────────────────────────│─────────────────────────────────┐
│       │    SURGE COMPUTATION LAYER   │                                 │
│       │                              │                                 │
│  ┌────▼──────────────────────────────▼────┐                            │
│  │         Apache Flink Pipeline          │                            │
│  │                                        │                            │
│  │  1. Sliding Window (5 min, slide 1 min)│                            │
│  │     - Count ride requests per zone     │                            │
│  │     - Count DISTINCT available drivers │                            │
│  │                                        │                            │
│  │  2. Compute demand/supply ratio        │                            │
│  │     - ratio = reqs / max(drivers, 1)   │                            │
│  │     - under 5 requests: stays 1.0x     │                            │
│  │                                        │                            │
│  │  3. Apply piecewise surge function     │                            │
│  │     - Continuous slopes 0.5, 1.0, 1.5  │                            │
│  │     - Max 8.0x (reached at ratio 6.5)  │                            │
│  │                                        │                            │
│  │  4. Exponential smoothing              │                            │
│  │     - 0.7 * previous + 0.3 * new       │                            │
│  │     - Up max 0.5x/min, down 0.3x/min   │                            │
│  │     - Previous kept in Flink state     │                            │
│  │                                        │                            │
│  │  5. Neighbor blending (H3 gridDisk)    │                            │
│  │     - 0.6 * zone + 0.4 * avg(6 nbrs)   │                            │
│  │                                        │                            │
│  │  6. Write Redis + ClickHouse           │                            │
│  └────┬───────────────────────────────────┘                            │
│       │                                                                │
└───────│────────────────────────────────────────────────────────────────┘
        │
┌───────│────────────────────────────────────────────────────────────────┐
│       │              SERVING LAYER                                     │
│       │                                                                │
│  ┌────▼─────────┐     ┌────────────────┐     ┌───────────────────┐     │
│  │    Redis     │     │ Surge API      │     │ Driver Incentive  │     │
│  │ surge:{zone} │<────│ Service        │     │ Service           │     │
│  │ = multiplier │     │ (lat,lng -> H3 │     │ (push high-surge  │     │
│  │ TTL: 120s    │     │ -> GET zone +  │     │ zones to nearby   │     │
│  │              │     │ city cap, take │     │ drivers via push) │     │
│  │ surge_cap:   │     │ min of both)   │     │                   │     │
│  │ {city} = cap │     └───────┬────────┘     └────────┬──────────┘     │
│  └──────────────┘             │                       │                │
│                               ▼                       ▼                │
│                        Rider App              Driver App               │
│                        (shows surge           (heatmap of              │
│                         before booking)        high-demand zones)      │
│                                                                        │
│  ┌────────────────┐     ┌────────────────────┐                         │
│  │ ClickHouse     │     │ Predictive Surge   │                         │
│  │ (surge history │     │ Service (XGBoost)  │                         │
│  │  for analytics │     │ - historical demand│                         │
│  │  and ML        │     │ - weather API      │                         │
│  │  training)     │     │ - events calendar  │                         │
│  └────────────────┘     │ - real-time trend  │                         │
│                         │ -> 15-min forecast │                         │
│                         └────────────────────┘                         │
│                                                                        │
│  ┌────────────────────┐                                                │
│  │ Monitoring +       │                                                │
│  │ Alerting Service   │                                                │
│  │ - surge > 5x for   │                                                │
│  │   > 30 min: alert  │                                                │
│  │ - supply = 0 in    │                                                │
│  │   zone: alert      │                                                │
│  │ - emergency detect │                                                │
│  │   (demand > 10x    │                                                │
│  │   + news API)      │                                                │
│  └────────────────────┘                                                │
└────────────────────────────────────────────────────────────────────────┘
`;
