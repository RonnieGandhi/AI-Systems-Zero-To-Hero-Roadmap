# Network Protocols: HTTP, gRPC, WebSocket, DNS

## What It Is
Protocol choice defines communication style between services and clients: request-response, streaming, bidirectional updates, and name resolution.

## Why It Matters in Interviews
Interviewers often ask: "Why this protocol?" Good answers connect protocol semantics to latency, reliability, and developer productivity.

## Decision Matrix
| Protocol | Best For | Strength | Limitation |
|---|---|---|---|
| HTTP/REST | Public APIs, broad compatibility | Simple, debuggable, cache-friendly | Verbose payloads, weaker typing |
| gRPC | Service-to-service, low latency internal APIs | Strong contracts, efficient binary payloads, streaming | Browser support friction without gateway |
| WebSocket | Real-time bidirectional updates | Persistent connection, low update latency | Connection management complexity |
| DNS | Service discovery and routing indirection | Decouples names from hosts | TTL staleness, eventual update propagation |

## When to Use / When Not to Use
Use HTTP when interoperability and tooling matter most.
Use gRPC for high-throughput internal microservices.
Use WebSocket for chat, presence, live comments, dashboards.
Use DNS for stable service naming and traffic steering.

Avoid:
- WebSocket for simple periodic polling workloads
- gRPC as first choice for third-party public APIs
- Very low DNS TTLs without clear caching strategy

## Key Trade-offs
- HTTP: easier ecosystem, heavier payloads
- gRPC: better performance, stricter operational contracts
- WebSocket: low-latency push, stateful connection overhead
- DNS: elegant indirection, stale endpoint windows

## Practical Patterns
- API gateway: external REST, internal gRPC
- WebSocket fanout via pub/sub backbone
- DNS-based failover with health-checked load balancers

## Common Mistakes
- Selecting protocol before traffic pattern is defined
- Ignoring connection lifecycle and backpressure for WebSocket
- Treating DNS as immediate consistency system

## Interview Follow-up Questions
- How would you handle retries and idempotency per protocol?
- Where do you terminate TLS and why?
- How do you observe failures in persistent connections?
- Would you keep REST and gRPC together? How?
