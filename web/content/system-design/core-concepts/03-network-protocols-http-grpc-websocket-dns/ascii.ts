export const diagram1 = `Is the communication:
├─ Client ↔ Server (public API, browser)?
│  └─ HTTP/REST (cache-friendly, tooling-rich)
│
├─ Service ↔ Service (internal, high-throughput)?
│  ├─ gRPC (low latency, strong contracts)
│  └─ HTTP/REST if tooling simplicity matters more
│
├─ Real-time bidirectional updates?
│  └─ WebSocket (persistent, low-latency push)
│
├─ One-directional push only?
│  ├─ Server-Sent Events (SSE) if browser-only
│  └─ WebSocket if bidirectional needed later
│
├─ Service discovery / traffic steering?
│  └─ DNS (name → IP indirection)`;

export const diagram2 = `Browser → API Gateway (REST/JSON)
API Gateway → Internal Services (gRPC)`;

