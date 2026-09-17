export const architectureAscii = `
                                    ┌──────────────────────────────┐
                                    │       CONTROL PLANE          │
                                    │                              │
                                    │  Admin API + RBAC + mTLS     │
                                    │  Route / Plugin Config       │
                                    │  Validate + Version Snapshot │
                                    │  Canary + Rollback / Last OK │
                                    └───────────────┬──────────────┘
                                                    │ xDS / etcd watch
                                                    │ versioned snapshots
                                                    ▼
┌───────────────┐      ┌──────────────────┐     ┌───────────────────────────┐
│  Mobile / Web │─────►│ Anycast CDN/WAF  │────►│ L4 / L7 Load Balancer     │
│    Clients    │ HTTPS│ DDoS + OWASP +   │     │ regional gateway routing  │
│               │ TLS  │ bot protection   │     └─────────────┬─────────────┘
└───────────────┘      └──────────────────┘                   │
                                                              ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                         API GATEWAY FLEET                                   │
│                    Kong / Envoy / Nginx Data Plane                          │
│                                                                             │
│  Client TLS Termination                                                     │
│          │                                                                  │
│          ▼                                                                  │
│  [JWT / JWKS Auth] ─► [Rate Limiter] ─► [Circuit Breaker] ─► [L7 Routing]   │
│          │                 │                                      │         │
│          │                 │                                      ▼         │
│          │                 │                        [Healthy endpoint set   │
│          │                 │                      + active/passive health]  │
│          │                 │                                 │              │
│          │                 │                                 ▼              │
│          │                 │                        [Bounded Retry:         │
│          │                 │                 safe or explicitly idempotent] │
│          │                 │                                                │
│          │                 │                                                │
│          │                 │                                                │
│          │                 │                                                │
│          │                 └─► Redis Lua Token Bucket                       │
│          │                      strict global mode or bounded local mode    │
│          │                                                                  │
│          └─► strip client identity headers                                  │
│              inject validated identity headers only                         │
└───────────────────────────────┬───────────────────────┬─────────────────────┘
                                │                       │
                       mTLS + workload identity         │
                                │                       │
                ┌───────────────▼──────────┐    ┌───────▼─────────────────┐
                │      User Service        │    │      Order Service      │
                │                          │    │                         │
                │ Backend authorization    │    │ Backend authorization   │
                │ on resource ownership    │    │ on resource ownership   │
                └──────────────────────────┘    └─────────────────────────┘


┌─────────────────────────────────────────────────────────────────────────────┐
│                         CONFIGURATION STATE                                 │
│                                                                             │
│  ┌──────────────────────────┐      ┌─────────────────────────────────────┐  │
│  │ PostgreSQL               │      │ etcd / xDS Distribution             │  │
│  │                          │      │                                     │  │
│  │ • Routes                 │─────►│ • Validated versioned snapshots     │  │
│  │ • Plugins                │      │ • Monotonic config versions         │  │
│  │ • Policies / metadata    │      │ • Regional distribution             │  │
│  │ • Durable source of truth│      │ • Data plane watch / stream         │  │
│  └──────────────────────────┘      └─────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────┘


┌────────────────────────────────────────────────────────────────────────────┐
│                         REDIS DATA PLANE STATE                             │
│                                                                            │
│  ┌─────────────────────────────┐     ┌───────────────────────────────────┐ │
│  │ Strict Global Rate Limit    │     │ Approximate Low Latency Mode      │ │
│  │                             │     │                                   │ │
│  │ Lua Token Bucket            │     │ Local bounded token bucket        │ │
│  │ key = scope + client +      │     │ + asynchronous Redis              │ │
│  │       route                 │     │ reconciliation                    │ │
│  │ atomic consume + refill     │     │ bounded global overshoot          │ │
│  └─────────────────────────────┘     └───────────────────────────────────┘ │
└────────────────────────────────────────────────────────────────────────────┘


Capacity reference: 5M global RPS • 2,000 gateway nodes • ~2,500 RPS/node
Connection reference: 50M concurrent connections • ~25K/node average
Bandwidth reference: ~20 GB/s bidirectional at 2 KB request + 2 KB response
Route reference: 100K configured routes • horizontally scaled data plane
Rate-limit reference: strict mode up to 5M Redis decisions/sec • sampled mode ~500K/sec
`;

export const rateLimiterAscii = `
                         DISTRIBUTED RATE LIMITING
                         Redis Lua Token Bucket

Request
  │
  ▼
┌───────────────────────────────┐
│ Gateway extracts scope        │
│ client_id + route_id + policy │
└───────────────┬───────────────┘
                │
                ▼
┌──────────────────────────────────────────────────────────────┐
│ Redis Lua: atomic Token Bucket decision                      │
│                                                              │
│ key = "rate_limit:{scope}:{client_id}:{route_id}"            │
│                                                              │
│ state = {                                                    │
│   tokens,                                                    │
│   last_refill_ms                                             │
│ }                                                            │
│                                                              │
│ 1. Refill = elapsed_time x refill_rate                       │
│ 2. tokens = min(capacity, tokens + refill)                   │
│ 3. If tokens >= 1: consume 1 and ALLOW                       │
│ 4. Else: DENY and return retry_after                         │
│ 5. Refresh TTL after the atomic update                       │
└───────────────────────────────┬──────────────────────────────┘
                                │
                 ┌──────────────┴──────────────┐
                 │                             │
              ALLOW                           DENY
                 │                             │
                 ▼                             ▼
        ┌─────────────────┐          ┌──────────────────────┐
        │ Route request   │          │ HTTP 429             │
        │ to healthy      │          │ Retry-After: <value> │
        │ upstream        │          └──────────────────────┘
        └─────────────────┘

Strict mode:
  Atomic Redis decision for exact global enforcement.

Low latency mode:
  Use a preallocated local token budget only when the endpoint policy
  accepts bounded global overshoot, then reconcile asynchronously with Redis.
`;

export const authAscii = `
                         STATELESS JWT AUTHENTICATION

Client
  │
  │ Authorization: Bearer <JWT>
  ▼
┌─────────────────────────────────────────────────────────────────┐
│ API Gateway                                                     │
│                                                                 │
│  1. Parse JWT                                                   │
│     [alg: RS256] . [sub, exp, nbf, aud, iss, roles/scopes]      │
│                                                                 │
│  2. Load cached JWKS public key                                 │
│     • Refresh on unknown kid                                    │
│     • Allow overlapping keys during rotation                    │
│                                                                 │
│  3. Verify signature + validate claims                          │
│     • Signature                                                 │
│     • issuer / audience                                         │
│     • expiry / not-before                                       │
│     • required scopes / roles                                   │
│                                                                 │
│  4. Strip any client-supplied identity headers                  │
│                                                                 │
│  5. Inject gateway-authenticated identity headers               │
│                                                                 │
└──────────────────────────────┬──────────────────────────────────┘
                               │
                               │ mTLS + workload identity
                               ▼
                      ┌───────────────────────┐
                      │ Internal Microservice │
                      │                       │
                      │ Enforces resource     │
                      │ authorization using   │
                      │ trusted identity      │
                      └───────────────────────┘

If JWT validation fails:
  → HTTP 401 / fail closed

If authenticated but unauthorized:
  → HTTP 403

The gateway authenticates the caller, while backend services remain
responsible for resource-level authorization.
`;
