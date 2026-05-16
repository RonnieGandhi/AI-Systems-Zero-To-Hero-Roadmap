export const architectureAscii = `
┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│  Rider App   │     │ Matching Svc │     │ Delivery Svc │
└──────┬───────┘     └──────┬───────┘     └──────┬───────┘
       │                    │                    │
       └────────────────────┼────────────────────┘
                            │
                     ┌──────▼───────┐
                     │  ETA Service │ ← Unified API
                     │  (API layer) │
                     └──────┬───────┘
                            │
              ┌─────────────┼─────────────┐
              │             │             │
       ┌──────▼──────┐ ┌────▼──────┐ ┌────▼─────────┐
       │  Route      │ │ Traffic   │ │ ML ETA       │
       │  Engine     │ │ Service   │ │ Prediction   │
       │  (OSRM/     │ │ (Live     │ │ Model        │
       │   Valhalla) │ │  segment  │ │ (Correction  │
       │             │ │  speeds)  │ │  layer)      │
       └──────┬──────┘ └───┬───────┘ └───┬──────────┘
              │            │             │
       ┌──────▼──────┐ ┌───▼───────┐ ┌───▼──────────┐
       │  Road Graph │ │ Redis     │ │ Feature      │
       │  (In-memory │ │ (Live     │ │ Store        │
       │   CH graph) │ │  traffic  │ │ (Redis/      │
       │             │ │  per seg) │ │  ClickHouse) │
       └─────────────┘ └───┬───────┘ └──────────────┘
                           │
                     ┌─────▼────────┐
                     │   Kafka      │
                     │ (GPS traces, │
                     │  traffic     │
                     │  aggregation)│
                     └──────┬───────┘
                            │
                     ┌──────▼───────┐
                     │  Traffic     │
                     │  Aggregation │
                     │  (Flink)     │
                     └──────────────┘
`;
