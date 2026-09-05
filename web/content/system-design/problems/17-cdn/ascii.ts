export const architectureAscii = `
                              ┌──────────────┐
                              │    User      │
                              └──────┬───────┘
                                     │
                              ┌──────▼───────┐
                              │ DNS / Routing│
                              │ GeoDNS /     │
                              │ Anycast      │
                              └──────┬───────┘
                                     │
                         GeoDNS selection OR Anycast/BGP
                                     │
          ┌──────────────────────────┼─────────────────────────┐
          │                          │                         │
   ┌──────▼──────┐           ┌───────▼──────┐           ┌──────▼──────┐
   │  PoP: NYC   │           │  PoP: LDN    │           │  PoP: TKY   │
   │    L1 Edge  │           │    L1 Edge   │           │    L1 Edge  │
   │             │           │              │           │             │
   │ ┌─────────┐ │           │ ┌──────────┐ │           │ ┌─────────┐ │
   │ │  Edge   │ │           │ │   Edge   │ │           │ │  Edge   │ │
   │ │ Servers │ │           │ │  Servers │ │           │ │ Servers │ │
   │ │  Cache  │ │           │ │   Cache  │ │           │ │  Cache  │ │
   │ └─────────┘ │           │ └──────────┘ │           │ └─────────┘ │
   └──────┬──────┘           └───────┬──────┘           └──────┬──────┘
          │                          │                         │
          └──────────────────────────┼─────────────────────────┘
                                     │ cache miss
                                     ▼
                     ┌─────────────────────────────┐
                     │     L2 Regional Shield      │
                     │  5–10 facilities / continent│
                     │  Aggregates many PoPs       │
                     └─────────────┬───────────────┘
                                   │ regional miss
                                   ▼
                     ┌────────────────────────────┐
                     │     L3 Origin Shield       │
                     │  1–2 origin-adjacent       │
                     │  clusters / consistent hash│
                     │  + primary ownership       │
                     │  + singleflight coalescing │
                     └─────────────┬──────────────┘
                                   │ origin miss
                                   ▼
                     ┌────────────────────────────┐
                     │          Origin            │
                     │ Customer servers / S3      │
                     └────────────────────────────┘


   ┌──────────────────────────────────────────────────────────────┐
   │                    Control Plane                             │
   │                                                              │
   │  Purge API → Kafka (cache-purge) → PoP consumers             │
   │                         │                                    │
   │                         └── exact URL / surrogate-key purge  │
   │                             → local cache eviction           │
   └──────────────────────────────────────────────────────────────┘
`;

export const hashRingAscii = `Hash Ring (virtual nodes — primary cache ownership):
┌───────────────────────────────────────────────────────────┐
│  0°                                                  360° │
│  │    S1   S3    S2   S1   S3   S2    S1   S3   S2   │    │
│  │    ▼    ▼     ▼    ▼    ▼    ▼     ▼    ▼    ▼    │    │
│  ├────●────●─────●────●────●────●─────●────●────●────┤    │
│       ▲                                                   │
│   hash("/images/hero.jpg") lands here                     │
│              → primary owner: S3                          │
│              → hot objects may use secondary replicas     │
└───────────────────────────────────────────────────────────┘`;
