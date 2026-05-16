export const architectureAscii = `
                              ┌──────────────┐
                              │   Clients    │
                              │ (Browser/App)│
                              └──────┬───────┘
                                     │
                              ┌──────▼──────┐
                              │    CDN      │  ← Cache 301 redirects at edge
                              └──────┬──────┘
                                     │
                              ┌──────▼──────┐
                              │   DNS +     │
                              │  Global LB  │  ← GeoDNS routes to nearest DC
                              └──────┬──────┘
                                     │
                              ┌──────▼──────┐
                              │ API Gateway │  ← Rate limiting, auth, SSL termination
                              └──────┬──────┘
                                     │
              ┌──────────────────────┼─────────────────────┐
              │                      │                     │
       ┌──────▼──────┐       ┌───────▼──────┐       ┌──────▼──────┐
       │ URL Write   │       │ URL Read     │       │ Analytics   │
       │ Service     │       │ Service      │       │ Service     │
       └──────┬──────┘       └──────┬───────┘       └──────┬──────┘
              │                     │                      │
       ┌──────▼──────┐              │               ┌──────▼──────┐
       │   Key Gen   │              │               │   Kafka     │
       │   Service   │              │               │ (click-     │
       │   (KGS)     │              │               │  events)    │
       └──────┬──────┘       ┌──────▼──────┐        └──────┬──────┘
              │              │    Redis    │               │
              │              │   Cluster   │        ┌──────▼──────┐
              │              │   (Cache)   │        │ Apache Flink│
              │              └──────┬──────┘        │ (Stream     │
              │                     │               │ Processing) │
              └─────────┬───────────┘               └──────┬──────┘
                        │                                  │
                 ┌──────▼──────┐                    ┌──────▼──────┐
                 │  Cassandra  │                    │ ClickHouse  │
                 │  (URL Store)│                    │ (Analytics) │
                 └─────────────┘                    └─────────────┘
`;
