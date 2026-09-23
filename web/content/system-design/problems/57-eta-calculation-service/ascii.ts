export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                         CLIENTS                                        │
│  ┌──────────────────────┐              ┌─────────────────────┐         │
│  │  Rider / Driver App  │              │  Matching Service   │         │
│  │  • Single ETA        │              │  • Batch ETA (20    │         │
│  │  • Live nav updates  │              │    driver→pickup)   │         │
│  │  • H3 matrix lookup  │              │  • H3 ETA matrix    │         │
│  └──────────┬───────────┘              └──────────┬──────────┘         │
│             │ REST / WebSocket                    │ gRPC               │
└─────────────│─────────────────────────────────────│────────────────────┘
              │                                     │
┌─────────────▼─────────────────────────────────────▼─────────────────────┐
│                         ETA Service (API Layer)                         │
│  Cache key: origin_h3 + dest_h3 + mode + departure_bucket (~30% hit)    │
└─────────────┬──────────────┬──────────────────────┬─────────────────────┘
              │              │                      │
┌─────────────▼────┐  ┌──────▼──────────┐   ┌───────▼────────────────┐
│  Route Engine    │  │ Traffic Service │   │ ML ETA Correction      │
│  (OSRM/Valhalla) │  │                 │   │ Model                  │
│                  │  │ • Redis live    │   │                        │
│ • Contraction    │  │   segment speeds│   │ • 50 features/query    │
│   Hierarchies    │  │ • Fallback:     │   │ • ClickHouse training  │
│ • 300 GB in-mem  │  │   historical    │   │   on completed trips   │
│   road graph     │  │   dow/hour      │   │ • Weekly retrain A/B   │
│ • Reverse        │  │ • Confidence    │   │                        │
│   Dijkstra batch │  │   score         │   │                        │
└────────┬─────────┘  └────────┬────────┘   └────────────────────────┘
         │                     │
         │              ┌──────▼───────┐
         │              │    Kafka     │
         │              │ gps-traces   │
         │              │ (10M pts/s)  │
         │              └──────┬───────┘
         │                     │
         │              ┌──────▼───────┐
         │              │ Flink        │
         │              │ • Map-match  │
         │              │ • 60s window │
         │              │   median per │
         │              │   segment    │
         │              └──────┬───────┘
         │                     │
         │              ┌──────▼───────┐
         └──────────────│    Redis     │
                        │ traffic:     │
                        │ {segment_id} │
                        │ TTL 120s     │
                        └──────────────┘

┌─────────────────────────────────────────────────────────┐
│                         DATA LAYER                      │
│  ┌──────────────┐   ┌──────────────┐   ┌──────────────┐ │
│  │ Road Graph   │   │    Redis     │   │ ClickHouse   │ │
│  │ (in-memory   │   │ • ETA cache  │   │ • completed  │ │
│  │  CH per city)│   │ • traffic    │   │   trips for  │ │
│  │              │   │   speeds     │   │   ML train   │ │
│  │              │   │ • H3 matrix  │   │ • segment    │ │
│  │              │   │   cache      │   │   history    │ │
│  └──────────────┘   └──────────────┘   └──────────────┘ │
└─────────────────────────────────────────────────────────┘
`;
