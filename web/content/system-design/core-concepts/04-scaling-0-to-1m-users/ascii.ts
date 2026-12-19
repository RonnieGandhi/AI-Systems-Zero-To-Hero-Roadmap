export const diagram1 = `
  Level 3–4: Horizontal scale (stateless app tier + cache + DB replicas)

           ┌───────────┐         ┌───────────────────┐
           │   Users   │────────►│   CDN (Edge PoP)  │  static assets
           └───────────┘         └─────────┬─────────┘
                                           │ dynamic API
                                           ▼
                               ┌───────────────────────┐
                               │   Load Balancer (L7)  │
                               └───────────┬───────────┘
                               ┌───────────┴───────────┐
                               ▼                       ▼
                     ┌──────────────────┐    ┌──────────────────┐
                     │  App Server 1    │    │  App Server 2    │  (stateless; sessions in Redis)
                     └─────────┬────────┘    └─────────┬────────┘
                               │ read                  │ read
                     ┌─────────┴───────────────────────┴─────────┐
                     ▼ read (hit path)                            ▼ read (miss path)
          ┌─────────────────────┐                     ┌─────────────────────┐
          │ Cache (Redis Fleet) │                     │ Read Replicas (xN)  │
          └─────────────────────┘                     └──────────┬──────────┘
                     │                                            │
                     └────────────────────┬───────────────────────┘
                                          ▼
                               ┌─────────────────────┐
                               │ Primary DB (Writes) │
                               └──────────┬──────────┘
                                          │ async replication (e.g. WAL shipping)
                                          ▼
                               ┌─────────────────────┐
                               │  Secondary Replicas │
                               └─────────────────────┘`;

export const diagram2 = `
  Level 4: Service decomposition (when monolith + sharding is not enough)

                       ┌─────────┐
                       │ Clients │
                       └────┬────┘
                            │
                            ▼
                     ┌─────────────┐
                     │ API Gateway │ (TLS / Auth / Rate Limits)
                     └──────┬──────┘
                            │
           ┌────────────────┼────────────────┐
           ▼ (REST/gRPC)    ▼ (gRPC)         ▼ (WebSocket)
    ┌──────────────┐ ┌──────────────┐ ┌──────────────┐
    │ Feed Service │ │ User Service │ │ Chat Service │
    └──────┬───────┘ └──────┬───────┘ └──────┬───────┘
           ▼                ▼                ▼
    ┌──────────────┐ ┌──────────────┐ ┌──────────────┐
    │ Redis Cache  │ │ Redis Cache  │ │ Kafka Queue  │
    └──────┬───────┘ └──────┬───────┘ └──────┬───────┘
           ▼                ▼                ▼
    ┌──────────────┐ ┌──────────────┐ ┌──────────────┐
    │  Feed Shard  │ │  User Shard  │ │   Chat DB    │
    └──────────────┘ └──────────────┘ └──────────────┘`;
