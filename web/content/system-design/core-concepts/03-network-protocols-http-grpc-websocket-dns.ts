export const title = "Network Protocols: HTTP, gRPC, WebSocket, DNS";
export const summary = "| | |";
export const content = `# Network Protocols: HTTP, gRPC, WebSocket, DNS

| | |
|---|---|
| **Study time** | 25 min |
| **Interview weight** | High — "Why this protocol?" is a recurring theme across nearly every problem |
| **Prerequisites** | Estimation (01), Client-Server vs P2P (02) |
| **Taught in** | Chat, Notification System, Live Streaming, Google Docs, Zoom, Video Streaming, CDN, Service Discovery, API Rate Limiter, Load Balancer |

## Why Interviewers Ask This

Protocol choice is never arbitrary — it encodes decisions about latency budget, consistency requirements, developer ergonomics, and operational complexity. When you say "use REST," an interviewer immediately checks: do you understand the overhead? When you say "use gRPC," they check: do you know the browser/API-gateway implications? The strongest candidates explain not just WHAT protocol they picked, but WHY it matches the traffic pattern.

## The Protocol Decision Tree

\`\`\`
Is the communication:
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
│  └─ DNS (name → IP indirection)
\`\`\`

## Deep Dive: HTTP/REST vs gRPC

### HTTP/REST
- **Wire format**: JSON (text-based, verbose)
- **Schema**: Usually informal (OpenAPI optional)
- **Performance**: Headers + JSON serialization overhead (easily 10× overhead vs binary)
- **Streaming**: Chunked transfer (server); no native bidirectional streaming
- **Browser support**: Native — no gateway needed
- **Caching**: HTTP caching semantics built-in (ETag, Cache-Control, CDN-friendly)
- **Debugging**: curl, Postman, browser devtools — trivial
- **When to use**: Public APIs, browser clients, third-party integrations, any endpoint where caching matters

### gRPC
- **Wire format**: Protobuf (binary, compact)
- **Schema**: \`.proto\` file (strongly typed, auto-generated stubs)
- **Performance**: Binary encoding + HTTP/2 multiplexing → 7–10× faster than JSON/REST
- **Streaming**: Native support: unary, server-streaming, client-streaming, bidirectional
- **Browser support**: Needs gRPC-Web proxy or Envoy → additional infrastructure
- **Caching**: Not natively cacheable at HTTP level; application-layer caching required
- **Debugging**: Needs grpcurl or specialized tools; not curl-friendly
- **When to use**: Internal microservices, high-throughput data pipelines, real-time streaming between services, mobile-to-server where bandwidth matters

### Combined Pattern (Most Real Systems)
\`\`\`
Browser → API Gateway (REST/JSON)
API Gateway → Internal Services (gRPC)
\`\`\`
This gives you the best of both: browser-friendly public API + efficient internal communication.

## WebSocket Deep Dive

### When WebSocket Beats Polling
WebSocket is a persistent TCP connection with a full-duplex upgrade from HTTP. Key properties:
- **Latency**: Sub-millisecond push (polling is at minimum poll-interval stale)
- **Overhead**: Single handshake; then ~2 bytes per frame header vs full HTTP request per poll
- **Connection count**: Server must hold N open connections for N users → non-trivial at 1M+ concurrent users
- **Backpressure**: Server controls write rate; client's TCP window throttles when slow

### WebSocket at Scale Checklist
1. Load balancer must support WebSocket upgrade (not all L4/L7 LBs do)
2. Connection draining during deploy: close with code 1001, let client reconnect
3. Heartbeat/ping-pong: detect dead connections (TCP keepalive is not enough)
4. Horizontal scaling: use pub/sub backbone (Redis/Kafka) for cross-server fan-out
5. Auth: authenticate on upgrade request; pass token to backend

### WebSocket vs SSE (Server-Sent Events)
| | WebSocket | SSE |
|---|---|---|
| Direction | Bidirectional | Server → Client only |
| Transport | TCP upgrade | HTTP long-poll |
| Reconnection | Manual | Built-in (EventSource API) |
| Binary data | Yes | No (text only; base64 encode if needed) |
| Browser API | \`new WebSocket()\` | \`new EventSource()\` |

## DNS as Infrastructure

DNS is the internet's service discovery layer. In system design, it matters because:

| Use | Problem |
|---|---|
| **Geo-routing** | Return different IPs based on user's DNS resolver location |
| **Failover** | Switch traffic to backup region via DNS change (but TTL is your enemy) |
| **Load balancing** | Round-robin DNS → cheap, but no health-check awareness |
| **Service discovery** | \`api.internal.service.consul\` → dynamic IP resolution |
| **CDN routing** | Users resolve to nearest PoP based on DNS |

### DNS Gotchas in System Design
- **TTL staleness**: Even after you update DNS, clients cache old records for TTL seconds. Low TTL (30s) helps failover but increases DNS query volume.
- **Multi-level caching**: OS, router, ISP all cache DNS. You cannot guarantee instant propagation.
- **DNS-based failover is slow**: 5-minute DNS failover is optimistic. Real worst case can be hours.

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| "Just use REST" | Shows no critical thinking about protocol trade-offs | Walk the decision tree; justify every protocol choice |
| Using gRPC for public API | Browser clients can't consume gRPC natively | Always mention the gRPC-Web gateway requirement |
| WebSocket without connection management | 1M connections each holding 10 KB = 10 GB of server RAM | Mention connection limits, heartbeat, horizontal scale via pub/sub |
| Ignoring DNS as an architectural component | Missing the first hop of every user request | Discuss TTL, propagation delay, geo-routing at edge |
| No idempotency discussion | Retries over any protocol can cause duplicate operations | Mention idempotency keys for write operations |

## Where This Appears Across the 103 Problems

- **Chat** (Problem 7): WebSocket for bidirectional messaging; protocol choice is THE core decision
- **Notification System** (Problem 8): Push (SSE/WebSocket) vs pull (polling) decision
- **Google Docs** (Problem 26): WebSocket for collaborative editing sync
- **Zoom** (Problem 17 Batch 2): WebRTC + WebSocket for signaling; SFU media routing
- **YouTube** (Problem 17): HTTP chunked upload for videos; DASH/HLS for streaming
- **CDN** (Problem 18): DNS-based geo-routing to nearest PoP
- **Service Discovery** (Problem 19 Batch 2): DNS vs Consul/etcd for service resolution
- **Load Balancer** (Problem 31): L4 vs L7; WebSocket upgrade handling
- **API Rate Limiter** (Problem 2): Where rate limiting lives (gateway level) and protocol implications

## 5-Minute Revision Card

- REST → public APIs, caching, browser clients, debuggability
- gRPC → internal microservices, high throughput, strong contracts
- WebSocket → real-time bidirectional, needs connection management and pub/sub backbone for scale
- SSE → server-to-client push only, browser-native, simpler than WebSocket
- DNS → service discovery, geo-routing, TTL is your failure-budget constraint
- Pattern: external REST via API Gateway → internal gRPC
- Always mention idempotency when discussing retries over any protocol`;
