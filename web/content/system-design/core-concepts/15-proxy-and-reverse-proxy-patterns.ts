export const title = "Proxy, Reverse Proxy, and API Gateway Patterns";
export const summary = "| | |";
export const content = `# Proxy, Reverse Proxy, and API Gateway Patterns

| | |
|---|---|
| **Study time** | 20 min |
| **Interview weight** | Medium-High — gateway/edge tier appears in nearly every architecture diagram |
| **Prerequisites** | Network Protocols (03), Load Balancing (14), CDN (16) |
| **Taught in** | API Rate Limiter, Chat, Microservices, Notification System, Auth, Payment, CDN |

## Why Interviewers Ask This

Every production system has an edge tier. Interviewers test: (1) Can you position TLS termination correctly? (2) Do you know what belongs at the gateway vs in services? (3) Can you avoid the "smart gateway, dumb services" anti-pattern? (4) How do you handle API versioning and tenant isolation? A candidate who puts auth logic in every service or business logic in the gateway has design problems.

## The Three Roles

### Forward Proxy (Client-Side)

\`\`\`
Corporate Users → [Forward Proxy] → Internet
\`\`\`

- Represents clients to external servers
- Use cases: corporate egress control, content filtering, caching, anonymity, VPN-like routing
- Example: Squid, corporate network proxy, VPN gateway
- In interviews: rarely the focus unless designing a VPN/anonymity service

### Reverse Proxy (Server-Side Edge)

\`\`\`
Internet → [Reverse Proxy] → App Server 1, App Server 2, App Server 3
\`\`\`

- Represents backend servers to clients
- Use cases: TLS termination, compression, static file serving, simple path-based routing, caching
- Example: Nginx, HAProxy, Envoy (as edge proxy)
- Key property: lightweight, fast, doesn't understand API semantics

### API Gateway (API-Facing Edge)

\`\`\`
Client → [API Gateway] → User Service, Order Service, Payment Service
\`\`\`

- API-aware routing and policy enforcement
- Use cases: auth enforcement, rate limiting, API versioning, request/response transformation, aggregation, tenant isolation
- Example: Kong, AWS API Gateway, Envoy (with control plane), Apigee
- Key property: understands API contracts, can transform requests/responses

## Comparison Table

| Capability | Reverse Proxy (Nginx) | API Gateway (Kong) |
|---|---|---|
| TLS termination | Yes (core) | Yes (core) |
| Path-based routing | Yes (basic) | Yes (rich, header/query/method-aware) |
| Rate limiting | Yes (per-IP, basic) | Yes (per-API, per-user, per-tenant, quota) |
| Authentication | Basic (client cert) | Full (JWT validation, OAuth, API key, mTLS) |
| Request transformation | Limited (rewrites) | Rich (header/body modification, JSON-to-XML) |
| Response aggregation | No | Yes (compose responses from multiple services) |
| API version routing | Limited (path regex) | Rich (version header, path version, content negotiation) |
| Analytics / logging | Access logs | API usage metrics, developer portal analytics |
| Documentation | Manual | Auto-generated from OpenAPI spec |
| Caching | Yes (HTTP cache) | Yes (API-aware, per-endpoint TTL) |
| WebSocket support | Yes (proxy pass) | Yes (gateway tunnels) |

## Where Should Things Live?

### At the API Gateway:
- **Auth validation** (validate JWT/OAuth token — but not business-level authorization)
- **Rate limiting / throttling** (global rate limits; service-level limits augment)
- **TLS termination**
- **Request logging / audit trail**
- **API version routing** (\`/v1/orders → v1-service\`, \`/v2/orders → v2-service\`)
- **Request validation** (schema validation, required headers)
- **Tenant isolation** (route based on \`X-Tenant-ID\` header)
- **Response compression** (gzip/brotli)

### At the Individual Services:
- **Business logic** (pricing rules, inventory checks, fraud detection)
- **Domain authorization** (\`user.can_access(order_id)\`) — the gateway can't know domain rules
- **Data validation** (business rule validation: "amount must be > 0")
- **Database transactions** — gateway should NEVER access databases directly
- **Service-level circuit breakers** (circuit breaker per downstream dependency)

### What Should NEVER Be in the Gateway:
- Business logic (the "smart pipe" anti-pattern)
- Database connections (makes gateway stateful and fragile)
- Complex orchestrations (use a dedicated orchestrator or Saga coordinator)
- File processing, image manipulation, long-running tasks

## Common Patterns

### 1. TLS Termination + Internal Re-encryption

\`\`\`
Client → [TLS] → Gateway (terminate) → [TLS] → Service (internal, mTLS)
                                              → Service (internal, mTLS)
\`\`\`

Termination at gateway: offloads TLS from services, enables WAF inspection.
Internal mTLS: services authenticate to each other within the trusted network. Zero-trust principle.

### 2. API Versioning Strategies

| Strategy | How | Pros | Cons |
|---|---|---|---|
| **URI path** | \`/v1/orders\`, \`/v2/orders\` | Simplest; visible in logs | URI forever tied to version |
| **Header** | \`Accept-Version: v2\` | Clean URIs | Harder to debug (not visible in access logs) |
| **Query param** | \`/orders?version=2\` | Easy testing | Ugly; pollutes URL |
| **Content negotiation** | \`Accept: application/vnd.api+json;version=2\` | REST purist approach | Complex, hard for API consumers |

**Recommendation**: URI path for simplicity (\`/v2/orders\`). Gateway routes to correct service version.

### 3. Canary / Blue-Green Deployment via Routing

\`\`\`
Gateway:
  route: /api/orders
    blue:  orders-v1  (weight: 90%)
    canary: orders-v2 (weight: 10%, header: X-Canary: true)
\`\`\`

The gateway can split traffic by weight, header, or cookie. This enables safe rollout without DNS changes or client coordination.

### 4. Response Aggregation (BFF Pattern — Backend for Frontend)

\`\`\`
Mobile App → Gateway → User Profile + Recent Orders + Notifications
                        │              │               │
                    User Service   Order Service   Notif Service
\`\`\`

Gateway fetches from multiple services and composes a single response. Useful for mobile clients where reducing round-trips saves battery + latency. BUT: beware of gateway becoming a bottleneck; keep aggregation simple.

### 5. Global Rate Limiting at Gateway + Local Guardrails in Services

\`\`\`
Gateway: 1000 req/sec per user (global limit)
Service: 100 req/sec per user (local limit, protects DB)
\`\`\`

The gateway prevents a single user from overwhelming the entire system. The service-level limit protects the database (which may have lower capacity than the service layer).

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| Gateway with business logic | Gateway becomes a bottleneck and deployment chokepoint | "Gateway validates tokens and rate limits; all domain logic lives in services" |
| No API versioning plan | Breaking API changes = client crashes | "Version via URI path; gateway routes to correct service version" |
| Auth in every service | Duplicated auth logic, inconsistent enforcement | "Gateway validates JWT; service checks domain authorization" |
| Gateway as SPOF | Single gateway = single failure domain | "Multiple gateway instances behind LB; stateless; health-checked" |
| No fallback when gateway degrades | Gateway down = entire system down even though individual services are healthy | Discuss: "Direct-to-service failover? Or graceful degradation with cached routes?" |

## Where This Appears Across the 103 Problems

- **Rate Limiter** (Problem 2): Implementation at gateway level (IP/user/API-key based)
- **Chat** (Problem 7): WebSocket-aware reverse proxy with connection upgrades
- **Auth System** (Problem 23 Batch 2): OAuth tokens validated at gateway
- **API Rate Limiter** (Problem 2, same): Gateway is the enforcement point
- **Notification System** (Problem 8): Push notifications via gateway routing
- **Microservices** (Problem 30): Gateway as unified API boundary
- **CDN** (Problem 18): Reverse proxy caching patterns at edge

## 5-Minute Revision Card

- Forward proxy = client-side (corporate egress); Reverse proxy = server-side (edge); API Gateway = API-aware (policy + routing)
- Gateway responsibilities: auth validation, rate limiting, TLS, version routing, request logging, compression
- Service responsibilities: business logic, domain authorization, data validation, DB transactions
- NEVER: business logic in gateway, DB access from gateway, complex orchestration in gateway
- Patterns: TLS termination + mTLS, URI versioning, canary weighting, BFF aggregation, global + local rate limits
- Gateway is stateless and horizontally scalable — deploy N instances behind an L4 load balancer`;
