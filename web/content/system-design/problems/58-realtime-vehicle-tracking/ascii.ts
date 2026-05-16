export const architectureAscii = `
┌──────────────┐    ┌───────────────┐    ┌───────────────┐
│  Vehicle GPS │    │  OBD-II       │    │  Mobile       │
│  Tracker     │    │  Device       │    │  Driver App   │
└──────┬───────┘    └───────┬───────┘    └───────┬───────┘
       │                    │                    │
       │  MQTT/TCP          │  MQTT              │  WebSocket
       └────────────────────┼────────────────────┘
                            │
                     ┌──────▼────────────────────┐
                     │   Connection Gateway      │
                     │   (MQTT Broker / WS       │
                     │    Server Cluster)        │
                     │   - Protocol translation  │
                     │   - Auth + device registry│
                     └──────┬────────────────────┘
                            │
                     ┌──────▼───────┐
                     │    Kafka     │ ← Core message bus
                     │  (location   │   Partitioned by vehicle_id
                     │   updates)   │
                     └──────┬───────┘
                            │
          ┌─────────────────┼──────────────────────────┐
          │                 │                          │
   ┌──────▼──────┐    ┌─────▼──────┐    ┌──────────────▼───────┐
   │ Location    │    │ Alert      │    │ Trail Writer         │
   │ Processor   │    │ Engine     │    │ (Location History)   │
   │ (Flink)     │    │ (Flink)    │    │                      │
   │             │    │            │    │ Batch write to       │
   │ Updates     │    │ Speed,     │    │ TimescaleDB /        │
   │ Redis with  │    │ geofence,  │    │ Cassandra            │
   │ latest loc  │    │ idle       │    │                      │
   └──────┬──────┘    └─────┬──────┘    └──────────────────────┘
          │                 │
   ┌──────▼──────┐   ┌──────▼──────┐
   │   Redis     │   │ Notification│
   │ (Latest     │   │ Service     │
   │  vehicle    │   │ (Push,      │
   │  positions) │   │  Webhook)   │
   └──────┬──────┘   └─────────────┘
          │
   ┌──────▼──────────────────────────┐
   │   Dashboard WebSocket Server    │
   │   (Push latest positions to     │
   │    connected dashboard clients) │
   └─────────────────────────────────┘
`;
