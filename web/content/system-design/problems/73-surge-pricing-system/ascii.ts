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
│  │ locations      │           │ (partitioned by  │                     │
│  │ (partitioned   │           │  H3 zone prefix) │                     │
│  │  by zone)      │           └──────┬───────────┘                     │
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
│  │     - Count available drivers per zone │                            │
│  │                                        │                            │
│  │  2. Compute demand/supply ratio        │                            │
│  │     - demand = requests / window_min   │                            │
│  │     - supply = drivers / window_min    │                            │
│  │                                        │                            │
│  │  3. Apply surge function               │                            │
│  │     - Piecewise linear mapping         │                            │
│  │     - Apply cap from surge_cap:{city}  │                            │
│  │                                        │                            │
│  │  4. Exponential smoothing              │                            │
│  │     - 0.7 * previous + 0.3 * new       │                            │
│  │     - Read previous from Redis         │                            │
│  │                                        │                            │
│  │  5. Neighbor blending                  │                            │
│  │     - 0.6 * zone + 0.4 * avg(6 nbrs)   │                            │
│  │     - Lookup neighbor zone IDs via H3  │                            │
│  │                                        │                            │
│  │  6. Write to Redis + ClickHouse        │                            │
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
│  │ TTL: 120s    │     │  -> Redis GET  │     │  zones to nearby  │     │
│  │              │     │  -> return     │     │  drivers via push)│     │
│  │ surge_cap:   │     │  multiplier)   │     │                   │     │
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
