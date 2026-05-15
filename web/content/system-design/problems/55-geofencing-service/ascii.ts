export const architectureAscii = `
┌──────────────┐    ┌──────────────┐    ┌──────────────┐
│  Mobile App  │    │  IoT Devices │    │ Fleet GPS    │
│  (SDK)       │    │  (Trackers)  │    │  Trackers    │
└──────┬───────┘    └──────┬───────┘    └──────┬───────┘
       │                    │                    │
       └────────────────────┼────────────────────┘
                            │
                     ┌──────▼───────┐
                     │  API Gateway │
                     │  / LB        │
                     └──────┬───────┘
                            │
              ┌─────────────┼─────────────┐
              │             │             │
       ┌──────▼──────┐ ┌───▼───────┐ ┌───▼──────────┐
       │  Location   │ │ Geofence  │ │ Geofence     │
       │  Ingestion  │ │ Mgmt      │ │ Query        │
       │  Service    │ │ Service   │ │ Service      │
       │  (Kafka     │ │ (CRUD)    │ │ (Point-in-   │
       │   producer) │ │           │ │  fence check)│
       └──────┬──────┘ └───┬───────┘ └───┬──────────┘
              │             │             │
       ┌──────▼──────┐     │      ┌──────▼───────┐
       │    Kafka    │     │      │  Geofence    │
       │  (location  │     │      │  Spatial     │
       │   updates)  │     │      │  Index       │
       └──────┬──────┘     │      │  (In-memory  │
              │             │      │   R-tree/    │
       ┌──────▼──────┐     │      │   Quadtree)  │
       │  Geofence   │     │      └──────────────┘
       │  Evaluation │     │
       │  Engine     │─────┘
       │  (Flink /   │
       │   Workers)  │
       └──────┬──────┘
              │
       ┌──────▼──────┐    ┌──────────────┐
       │    Kafka    │    │  Trigger     │
       │  (trigger   │───▶│  Delivery    │
       │   events)   │    │  Service     │
       └─────────────┘    │ (Webhooks,   │
                          │  Push, SMS)  │
                          └──────┬───────┘
                                 │
                          ┌──────▼───────┐
                          │  Event       │
                          │  Store       │
                          │  (ClickHouse)│
                          └──────────────┘
`;
