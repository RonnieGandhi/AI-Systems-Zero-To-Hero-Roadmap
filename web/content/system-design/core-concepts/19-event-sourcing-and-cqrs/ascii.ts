export const diagram1 = `                                 CQRS & Event Sourcing Architecture
                                 
      Command (Write) Path                         Query (Read) Path
  ┌──────────────────────────┐               ┌──────────────────────────┐
  │ Client ──► POST Request  │               │ Client ──► GET Request   │
  └─────────────┬────────────┘               └─────────────▲────────────┘
                │                                          │
                ▼                                          │ (Fast Read Query)
  ┌──────────────────────────┐               ┌─────────────┴────────────┐
  │     Command Handler      │               │      Query Handler       │
  └─────────────┬────────────┘               └─────────────▲────────────┘
                │                                          │
                ▼ (Append-Only)                            │ (Read Projection)
  ┌──────────────────────────┐               ┌─────────────┴────────────┐
  │       Event Store        │──►Projection─►│   Projection Database    │
  │     (Kafka / EventDB)    │    Stream     │    (Elasticsearch / DB)  │
  └──────────────────────────┘               └──────────────────────────┘`;

export const diagram2 = ``;
