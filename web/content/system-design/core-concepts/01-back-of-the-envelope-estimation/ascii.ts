export const diagram1 = `                         Back-of-the-Envelope Estimation Flow

  INPUTS                    TRAFFIC MATH                         STORAGE MATH
 ┌──────────────┐         ┌──────────────┐                    ┌──────────────────┐
 │ 100M DAU     │         │ DAU × actions│                    │ Peak QPS × bytes │
 │ 30 reads/user│ ──────► │  / 86,400    │ ───► Peak QPS     │  per request     │
 │ 2 KB payload │         │  ≈ avg QPS   │     (× 3–10×)      │  ≈ daily storage │
 └──────────────┘         └──────────────┘         │          └────────┬─────────┘
                                                   │                   │
                                                   ▼                   ▼
                                         ┌──────────────────┐   ┌──────────────────┐
                                         │ + 30–50% headroom│   │ × RF (e.g. 3×)   │
                                         │ for autoscale    │   │ ≈ billable disk  │
                                         └────────┬─────────┘   └────────┬─────────┘
                                                  │                      │
                                                  ▼                      ▼
                                         ┌──────────────────┐   ┌──────────────────┐
                                         │ ÷ server QPS cap │   │ daily × 365      │
                                         │ ≈ app server pool│   │ ≈ yearly storage │
                                         └──────────────────┘   └──────────────────┘

  BANDWIDTH (parallel check): Peak QPS × payload × fan-out → compare to NIC / CDN egress (bits vs bytes!)`;
