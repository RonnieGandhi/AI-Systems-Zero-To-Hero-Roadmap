export const diagram1 = `                               The Caching Tier Hierarchy
                               
                      ┌───────────────────────────────────────┐
                      │    User Browser (Service Worker)      │  ◄──  ~10 ms (Local RAM/Disk)
                      └───────────────────────────────────────┘
                                          │
                                          ▼
                      ┌───────────────────────────────────────┐
                      │     CDN Edge PoP (Static/Dynamic)     │  ◄──  ~30 ms (Edge Server)
                      └───────────────────────────────────────┘
                                          │
                                          ▼
                      ┌───────────────────────────────────────┐
                      │    App Cache (Distributed Redis)      │  ◄──  <1 ms (In-Memory Fleet)
                      └───────────────────────────────────────┘
                                          │
                                          ▼
                      ┌───────────────────────────────────────┐
                      │    Database Buffer Pool (Postgres)    │  ◄──  <5 ms (Shared RAM Buffers)
                      └───────────────────────────────────────┘
                                          │
                                          ▼
                      ┌───────────────────────────────────────┐
                      │   Disk Persistent Store (SSD Array)   │  ◄──  ~50 ms (Durable Blocks)
                      └───────────────────────────────────────┘`;
