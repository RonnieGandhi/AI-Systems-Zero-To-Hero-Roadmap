export const diagram1 = `                              Network Protocol Decision Flow
                              
  ┌──────────────────────────┐     ┌────────────────────────────────────────────────────────┐
  │ Communication Type?      │──►  │ ├─ Client ↔ Server: HTTP/REST (public, browser-native) │
  └──────────────────────────┘     │ ├─ Service ↔ Service: gRPC (low latency, protobuf)     │
                                   │ ├─ Bidirectional Push: WebSocket (TCP persistent)      │
                                   │ ├─ Unidirectional Push: Server-Sent Events (SSE)       │
                                   │ └─ Traffic Steering: DNS Geo-routing                   │
                                   └────────────────────────────────────────────────────────┘`;

export const diagram2 = `
           ┌───────────┐      HTTP/REST / JSON       ┌─────────────┐
           │  Browser  │────────────────────────────►│ API Gateway │
           └───────────┘                             └──────┬──────┘
                                                            │
                                            ┌───────────────┴───────────────┐
                                      gRPC  │                         gRPC  │
                                            ▼                               ▼
                                   ┌─────────────────┐             ┌─────────────────┐
                                   │ Service A (JVM) │             │ Service B (Go)  │
                                   └─────────────────┘             └─────────────────┘`;
