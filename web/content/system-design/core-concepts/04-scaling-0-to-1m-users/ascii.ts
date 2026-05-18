export const diagram1 = `Users → CDN (static) → LB → App Servers → Redis (cache) → DB Primary + Read Replicas
                                              ↓
                                         Background Queue → Workers`;

export const diagram2 = `Client → CDN → API Gateway (rate limits, auth) → Service Mesh
           ├── Feed Service → Redis → Sharded Timeline DB
           ├── User Service → Redis → Sharded User DB
           ├── Chat Service → WebSocket → Kafka → Chat DB
           └── Analytics Pipeline → Kafka → Flink → Data Warehouse`;

