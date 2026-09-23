export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                      TELEMETRY SOURCES                                                   │
│   10M active vehicles · GPS / telematics devices · 5s reporting · persistent MQTT connections · QoS 1    │
└───────────────────────────────────────────────┬──────────────────────────────────────────────────────────┘
                                                │ MQTT / TLS
                                                ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                  MQTT CONNECTION GATEWAY                                                 │
│  Broker cluster (EMQX / VerneMQ)                                                                         │
│  • Device authentication + registry                                                                      │
│  • Persistent sessions + heartbeat / Last Will                                                           │
│  • ~200K connections per broker as a starting capacity assumption                                        │
│  • ~50 brokers for 10M vehicles                                                                          │
└───────────────────────────────────────────────┬──────────────────────────────────────────────────────────┘
                                                │ idempotent bridge
                                                ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                             KAFKA                                                        │
│  vehicle-locations · 512 partitions · key = vehicle_id · RF = 3 · min ISR = 2 · 48h retention            │
│  Durable buffer so ingest acknowledgement does not wait for storage, alerting, or dashboard fan-out      │
└───────────────────────────────────────────────┬──────────────────────────────────────────────────────────┘
                                                │
                 ┌──────────────────────────────┼───────────────────────────────┐
                 │                              │                               │
                 ▼                              ▼                               ▼
┌────────────────────────────────┐ ┌────────────────────────────────┐ ┌────────────────────────────────┐
│        LOCATION PROCESSOR      │ │         ALERT ENGINE           │ │          TRAIL WRITER          │
│             Flink              │ │            Flink               │ │             Flink              │
│                                │ │                                │ │                                │
│ • Validate coordinates         │ │ • Speed + idle rules           │ │ • Buffer 5 seconds             │
│ • Deduplicate by event_id      │ │ • Movement status              │ │ • 10M row micro-batches        │
│ • Enrich fleet metadata        │ │ • Geofence integration         │ │ • Idempotent replay            │
│ • Update latest position       │ │ • Publish alert + status       │ │ • Bulk insert into TimescaleDB │
│ • Maintain live state          │ │   change events                │ │                                │
└───────────────┬────────────────┘ └───────────┬───────────────┬────┘ └───────────────────┬────────────┘
                │                              │               │ ▲                        │
                ▼                              │      geofence │ │                        ▼
┌─────────────────────────────────────┐        │    evaluation │ │          ┌────────────────────────────────┐
│                REDIS                │        │               │ │          │          TIMESCALEDB           │
│                                     │        │               │ │          │                                │
│ • vehicle:{vehicle_id}              │        │               │ │          │ • location_points              │
│   latest position + event_id        │        │               │ │          │ • Recent 90-day trails         │
│ • vehicle_connectivity:{vehicle_id} │        │               │ │          │ • Time + vehicle partitioning  │
│   session / heartbeat state         │        │               │ │          │ • 10M row micro-batches        │
│ • fleet_vehicles:{fleet_id}         │        │               │ │          │ • Compression + replay         │
│ • fleet stats + active alerts       │        │               │ │          │ • SQL / PostGIS / replay       │
│ • geohash-scoped Pub/Sub channels   │        │               │ │          │                                │
└───────────────┬─────────────────────┘        │               │ │          └─────────────────┬──────────────┘
                │                              │               │ │                            │
                │ geohash-scoped Pub/Sub       └─────────┐     │ │geofence results            │ 90d+ rollups / cold data
                ▼                                        │     ▼ │                            ▼
┌────────────────────────────────────────────────────┐   │  ┌──────────────────────────┐  ┌────────────────────────────────┐
│             DASHBOARD WEBSOCKET GATEWAYS           │   │  │    GEOFENCING SERVICE    │  │          CLICKHOUSE            │
│                                                    │   │  │                          │  │                                │
│ • 500K concurrent dashboard connections            │   │  │ • Polygon / zone logic   │  │ • 2+ year cold analytics       │
│ • Subscribe by fleet + geohash viewport            │   │  │ • Enter / exit events    │  │ • Aggregate segments / rollups │
│ • Push live position deltas                        │   │  │ • Returns alert results  │  │ • Historical analytics         │
│ • Reconnect → refresh current state via REST       │   │  └──────────────────────────┘  └────────────────────────────────┘
└──────────────────────────────┬─────────────────────┘   │                
                               │ WebSocket / TLS         │alert / status events
                               ▼                         ▼                
┌────────────────────────────────────────────────────┐  ┌──────────────────────────────┐
│                   FLEET / CUSTOMER CLIENTS         │  │        DERIVED EVENTS        │
│  • Fleet dashboard · live map · alerts             │  │ vehicle-alerts · 64 parts    │
│  • Historical route replay · fleet overview        │  │ vehicle-status-changes       │
│  • Customer delivery tracking · ETA updates        │  │ • Notification Service       │
└──────────────────────────────┬─────────────────────┘  │ • Fleet integrations         │
                               │ REST / HTTPS           └──────────────────────────────┘
                               ▼
┌────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                      FLEET / TRACKING API                                                  │
│  • Current location · trail history · fleet overview · delivery tracking                                   │
│  • REST refresh after WebSocket reconnect                                                                  │
│  • Multi-tenant authorization + customer access control                                                    │
└───────────────────────────────┬───────────────────────┬──────────────────────────┬─────────────────────────┘
                                │                       │                          │                        
                                │ current state         │ recent / cold history    │ ETA request / response  
                                ▼                       ▼                          ▼                        
                       ┌────────────────┐    ┌──────────────────────────┐    ┌──────────────────────────┐
                       │     REDIS      │    │ TIMESCALEDB / CLICKHOUSE │    │ ETA CALCULATION SERVICE  │
                       │ latest + stats │    │ recent trails / analytics│    │ external integration     │
                       └────────────────┘    └──────────────────────────┘    └──────────────────────────┘

┌────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                  RELIABILITY / RECOVERY / OPERATIONS                                       │
│  Kafka replay → rebuild Redis · Flink checkpoints · TimescaleDB replay · GPS blackout buffer / replay      │
│  event-time watermarks · bounded out-of-order handling · DLQ after 3 retries · alert on Kafka lag > 60s    │
│  Redis loss → rebuild latest state from Kafka · downstream storage failures do not block telemetry ingest  │
└────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
`;
