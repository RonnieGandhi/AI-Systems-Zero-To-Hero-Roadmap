export const diagram1 = `                              The QPS & Storage Estimation Flow
                              
     Assumptions             Avg QPS Math                Peak QPS Math (Jitter)
  ┌───────────────┐        ┌───────────────┐        ┌──────────────────────────────┐
  │   100M DAU    │ ───►   │ DAU / 86,400  │ ───►   │ Avg QPS * Peak Multiplier    │
  │               │        │   ~1,157 QPS  │        │    (e.g., 3x to 10x Spike)   │
  └───────────────┘        └───────────────┘        └──────────────────────────────┘
                                                                   │
                                                                   ▼
     Yearly Size             Daily Storage                Replication Size
  ┌───────────────┐        ┌───────────────┐        ┌──────────────────────────────┐
  │ Daily * 365   │ ◄───   │ QPS * Bytes   │ ◄───   │ Daily Storage * RF (e.g. 3x) │
  │  ~120 TB/yr   │        │   ~100 GB/day │        │  Adds durability safety net  │
  └───────────────┘        └───────────────┘        └──────────────────────────────┘`;
