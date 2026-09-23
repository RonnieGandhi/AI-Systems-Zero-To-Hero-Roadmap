export const diagram1 = `                              Network Protocol Decision Flow

  ┌──────────────────────────┐     ┌────────────────────────────────────────────────────────┐
  │ Communication need?      │──►  │ ├─ Public browser/API: HTTP/REST (JSON, cacheable GETs)│
  └──────────────────────────┘     │ ├─ Internal service mesh: gRPC (Protobuf over HTTP/2)  │
                                   │ ├─ Bidirectional push: WebSocket (persistent TCP)      │
                                   │ ├─ Server-only push: SSE (long-lived HTTP stream)      │
                                   │ └─ Entry routing: DNS geo-routing / Anycast            │
                                   └────────────────────────────────────────────────────────┘`;

export const diagram2 = `
      ┌──────────┐   DNS resolve (geo/Anycast)   ┌─────────────┐
      │  Browser │──────────────────────────────►│ Edge / CDN  │
      └────┬─────┘                               └──────┬──────┘
           │ HTTP/REST or WebSocket (TLS)               │ cache miss
           ▼                                            ▼
      ┌─────────────┐         gRPC (internal)    ┌─────────────┐
      │ API Gateway │───────────────────────────►│ Service A   │
      │ TLS, auth,  │                            │ (JVM)       │
      │ rate limits │───────────────────────────►│ Service B   │
      └─────────────┘                            │ (Go)        │
                                                 └─────────────┘`;
