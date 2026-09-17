export const diagram1 = `                         Back-of-the-Envelope Estimation Flow

  INPUTS                    TRAFFIC MATH                         STORAGE MATH
 ┌──────────────┐         ┌──────────────┐                    ┌──────────────────┐
 │ 100M DAU     │         │ DAU x actions│                    │ Peak QPS x bytes │
 │ 30 reads/user│ ──────► │  / 86,400    │ ───► Peak QPS     │  per request     │
 │ 2 KB payload │         │  ≈ avg QPS   │     (x 3–10x)      │  ≈ daily storage │
 └──────────────┘         └──────────────┘         │          └────────┬─────────┘
                                                   │                   │
                                                   ▼                   ▼
                                         ┌──────────────────┐   ┌──────────────────┐
                                         │ + 30–50% headroom│   │ x RF (e.g. 3x)   │
                                         │ for autoscale    │   │ ≈ billable disk  │
                                         └────────┬─────────┘   └────────┬─────────┘
                                                  │                      │
                                                  ▼                      ▼
                                         ┌──────────────────┐   ┌──────────────────┐
                                         │ ÷ server QPS cap │   │ daily x 365      │
                                         │ ≈ app server pool│   │ ≈ yearly storage │
                                         └──────────────────┘   └──────────────────┘

  BANDWIDTH (parallel check): Peak QPS x payload x fan-out → compare to NIC / CDN egress (bits vs bytes!)`;
