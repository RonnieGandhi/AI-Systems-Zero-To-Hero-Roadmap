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
       │ Service     │       │ Service      │       │ API Service │
       └──────┬──────┘       └──────┬───────┘       └──────┬──────┘
              │                     │                      │
       ┌──────▼──────┐              │ async click events   │ queries
       │   Key Gen   │              │               ┌──────▼──────┐
       │   Service   │              ├──────────────►│   Kafka     │
       │   (KGS)     │              │               │ (click-     │
       └──────┬──────┘       ┌──────▼──────┐        │  events)    │
              │              │    Redis    │        └──────┬──────┘
              │              │   Cluster   │               │
              │              │   (Cache)   │        ┌──────▼──────┐
              │              └──────┬──────┘        │ Apache Flink│
              │                     │               │ (Stream     │
              └─────────┬───────────┘               │ Processing) │
                        │                           └──────┬──────┘
                 ┌──────▼──────┐                    ┌──────▼──────┐
                 │  Cassandra  │◄───────────────────│ ClickHouse  │
                 │  (URL Store)│   analytics API    │ (Analytics) │
                 └─────────────┘   reads aggregates └─────────────┘
`;
