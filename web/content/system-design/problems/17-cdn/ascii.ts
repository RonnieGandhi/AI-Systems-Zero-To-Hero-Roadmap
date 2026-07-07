export const architectureAscii = `
                         ┌──────────────┐
                         │    User      │
                         └──────┬───────┘
                                │
                         ┌──────▼───────┐
                         │   DNS        │  ← GeoDNS / Anycast routing
                         │   Resolver   │
                         └──────┬───────┘
                                │ (resolves to nearest PoP IP)
                                │
          ┌─────────────────────┼───────────────────┐
          │                     │                   │
   ┌──────▼──────┐      ┌───────▼─────┐      ┌──────▼──────┐
   │  PoP: NYC   │      │  PoP: LDN   │      │  PoP: TKY   │
   │             │      │             │      │             │
   │ ┌─────────┐ │      │ ┌─────────┐ │      │ ┌─────────┐ │
   │ │  Edge   │ │      │ │  Edge   │ │      │ │  Edge   │ │
   │ │ Servers │ │      │ │ Servers │ │      │ │ Servers │ │
   │ │ (Cache) │ │      │ │ (Cache) │ │      │ │ (Cache) │ │
   │ └─────────┘ │      │ └─────────┘ │      │ └─────────┘ │
   └──────┬──────┘      └───────┬─────┘      └──────┬──────┘
          │                     │                   │
          └─────────────────────┼───────────────────┘
                                │ (cache miss)
                         ┌──────▼───────┐
                         │ Origin Shield│  ← Mid-tier cache (reduces origin load)
                         │  (Regional)  │
                         └──────┬───────┘
                                │ (still a miss)
                         ┌──────▼───────┐
                         │   Origin     │  ← Customer's server or S3
                         │   Server     │
                         └──────┬───────┘
                                │
                    ┌───────────▼────────────────┐
                    │  Control Plane (Purge API) │
                    │  → Kafka: cache-purge      │
                    │  → PoP consumers evict keys│
                    └────────────────────────────┘
`;

export const hashRingAscii = `Hash Ring (virtual nodes):
┌───────────────────────────────────────────────────────────┐
│  0°                                                  360° │
│  │    S1   S3    S2   S1   S3   S2    S1   S3   S2   │    │
│  │    ▼    ▼     ▼    ▼    ▼    ▼     ▼    ▼    ▼    │    │
│  ├────●────●─────●────●────●────●─────●────●────●────┤    │
│       ▲                                                   │
│   hash("/images/hero.jpg") lands here → routed to S3      │
└───────────────────────────────────────────────────────────┘`;
