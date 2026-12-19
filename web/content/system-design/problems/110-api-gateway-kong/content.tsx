import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, rateLimiterAscii, authAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import Link from "@/components/link";

const gatewayApiSignatures = `export type RouteId = string;
export type ServiceId = string;
export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";
export type PluginType = "jwt" | "rate_limiting" | "circuit_breaker";

export interface RateLimitPolicy {
  limit: number;
  windowSeconds: number;
  scope: "ip" | "user" | "organization" | "route";
}

export interface RouteConfig {
  routeId: RouteId;
  pathPrefix: string;
  methods: HttpMethod[];
  serviceId: ServiceId;
  timeoutMs: number;
  plugins: PluginType[];
  rateLimit?: RateLimitPolicy;
  version: number;
}

export interface RouteCreateRequest {
  idempotencyKey: string;
  route: Omit<RouteConfig, "routeId" | "version">;
}

export interface RouteUpdateRequest {
  expectedVersion: number;
  route: Omit<RouteConfig, "routeId" | "version">;
}`;

const adminApiExample = `// Control Plane Admin API: Add a new route
POST /admin/api/routes
Idempotency-Key: route-create-8f3c1b
Content-Type: application/json

{
  "name": "payment-service-route",
  "paths": ["/api/v1/payments"],
  "methods": ["GET", "POST"],
  "service": {
    "host": "payment.internal",
    "port": 8443
  },
  "plugins": [
    { "name": "rate-limiting", "config": { "limit": 100, "window": "1m" } },
    { "name": "jwt" }
  ]
}`;

const configPushExample = `# Versioned configuration snapshot published by the Control Plane
version: 42
route:
  name: payment-service-route
  path: /api/v1/payments/*
  methods:
    - GET
    - POST
  backend:
    service: payment-service
    port: 8443
  plugins:
    - rate-limiting
    - jwt

# The Control Plane distributes this validated snapshot through xDS.
# Data Plane nodes atomically swap the active snapshot in memory.
# Existing connections continue draining on the previous snapshot.`

const postgresSchema = `CREATE TABLE routes (
  id UUID PRIMARY KEY,
  name VARCHAR(128) NOT NULL,
  path_prefix VARCHAR(512) NOT NULL,
  upstream_service_id UUID NOT NULL,
  version BIGINT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE plugins (
  id UUID PRIMARY KEY,
  route_id UUID NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  plugin_type VARCHAR(64) NOT NULL,
  config JSONB NOT NULL
);`;

const redisSchema = `# Configuration distribution
# etcd may hold the published snapshot, while xDS is the delivery protocol.
gateway/config/{version} = validated route + plugin snapshot

# Data plane rate limiting state
# Lua atomically consumes tokens, refills according to elapsed time, and refreshes TTL.
rate_limit:{scope}:{client_id}:{route_id} = {
  tokens,
  last_refill_ms
}
TTL = expire after idle period`;

const capacityRows = [
  { metric: "Peak requests/sec (global)", calculation: "Given", value: "5M RPS" },
  { metric: "Gateway nodes (data plane)", calculation: "Given", value: "2,000" },
  { metric: "RPS per node", calculation: "5M ÷ 2000", value: "~2,500 RPS/node" },
  { metric: "Avg request size", calculation: "Given", value: "2 KB" },
  { metric: "Avg response size", calculation: "Assumed", value: "2 KB" },
  { metric: "Bidirectional bandwidth (peak)", calculation: "5M x 2KB x 2 (request + response)", value: "~20 GB/s" },
  { metric: "Concurrent connections", calculation: "Given", value: "50M" },
  { metric: "Concurrent connections per node", calculation: "50M ÷ 2000", value: "~25K/node average" },
  { metric: "Route configuration count", calculation: "Given", value: "100K" },
  { metric: "Strict global Redis checks/sec", calculation: "One atomic decision per request", value: "Up to 5M ops/s across sharded Redis" },
  { metric: "Sampled global Redis checks/sec", calculation: "5M checks x 10% reconciliation", value: "~500K ops/s with bounded overshoot" },
];

const commonApiErrors = `HTTP/1.1 401 Unauthorized
{
  "error": "invalid_or_expired_token"
}

HTTP/1.1 403 Forbidden
{
  "error": "insufficient_permissions"
}

HTTP/1.1 404 Not Found
{
  "error": "route_not_found"
}

HTTP/1.1 409 Conflict
{
  "error": "config_version_conflict"
}

HTTP/1.1 429 Too Many Requests
Retry-After: 60
{
  "error": "rate_limit_exceeded"
}

HTTP/1.1 502 Bad Gateway
{
  "error": "upstream_connect_failed"
}

HTTP/1.1 503 Service Unavailable
{
  "error": "upstream_unavailable"
}

HTTP/1.1 504 Gateway Timeout
{
  "error": "upstream_timeout"
}`;

export const content: ProblemContent = {
  slug: "110-api-gateway-kong",
  quickCard: {
    kind: "hld",
    archetype: "An event loop data plane adding under 5ms p99 at 5M RPS, split from a config pushing control plane, where rate limiting and hot reload are the hard parts.",
    decisions: [
      { choice: "Control plane and data plane split over xDS snapshots", why: "Validated versioned snapshots are swapped atomically in memory, so route changes never restart the proxy or drop keep-alive sessions." },
      { choice: "Event loop proxy core on epoll", why: "One worker thread serves thousands of connections, where thread per connection burns CPU on context switching." },
      { choice: "Redis Lua token bucket for strict limits", why: "Check and refill are atomic, but each call adds 1 to 2 ms, so tolerant endpoints use local buckets with async reconciliation." },
      { choice: "Stateless JWT verification with cached JWKS keys", why: "Offline signature checks skip a User Service call per request, and client identity headers are stripped first." },
      { choice: "Per upstream circuit breaker", why: "Opening at 50% failures in 10 seconds returns 503 instantly, so a dead Order Service cannot exhaust the connection pool." },
    ],
    numbers: [
      { label: "global peak requests per second", value: "5M RPS" },
      { label: "data plane gateway nodes", value: "2,000" },
      { label: "added gateway latency target", value: "p99 < 5ms" },
      { label: "Redis checks per second at 10% sampling", value: "~500K ops/s" },
    ],
    failures: [
      { what: "Bad configuration pushed to every gateway", fix: "Canary new versions, reject out-of-order snapshots and keep the last validated snapshot for instant rollback." },
      { what: "Redis rate limiter goes down", fix: "Fail open on availability-oriented endpoints with a bounded local bucket, and fail closed on security-sensitive ones." },
      { what: "Slow or failing upstream service", fix: "Strict timeouts, a breaker that returns 503, and bounded retries only for idempotent requests before a response is committed." },
    ],
    followUps: [
      "How do you enforce a per user limit across 2,000 nodes without a Redis call on every request?",
      "How do you stop a custom Lua or Wasm plugin from stalling the event loop?",
      "How does an API gateway differ from a service mesh like Istio?",
    ],
  },
  stars: 4,
  category: "infrastructure",
  difficulty: "hard",
  companies: ["Kong", "Stripe", "Netflix", "Lyft"],
  seniorDepth: {
    "slug": "110-api-gateway-kong",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Separate the control plane from the data plane. Store canonical route configuration durably and distribute validated snapshots for hot reload without restarting the proxy.",
      "arch50": "Focus on reverse proxying, routing, authentication, rate limiting, and circuit breaking.",
      "arch75": "Staff angles: control plane vs data plane separation, plugin execution isolation, configuration propagation, global rate limiting, and zero downtime reloads."
    },
    "preamble": {
      "prompt": "Design an API Gateway (Kong/Envoy) handling 5M RPS globally across 2,000 data plane nodes, with dynamic routing, JWT auth, distributed rate limiting, mTLS to upstreams, and WAF at the edge.",
      "clarifyingQuestions": [
        {
          "question": "Are we designing the data plane or the control plane?",
          "why": "The data plane must be ultra low latency, whereas the control plane is a standard configuration management system."
        },
        {
          "question": "What scale of traffic must it handle?",
          "why": "Determines if we need a highly optimized proxy core (like Nginx or Envoy) or if a Node.js or Go proxy is sufficient."
        },
        {
          "question": "What cross cutting features are required?",
          "why": "Rate limiting, authentication, logging, circuit breaking, and WAF integration have different data and failure dependencies."
        }
      ],
      "inScope": [
        "Data plane (Request routing and proxying)",
        "Control plane (Configuration management)",
        "Plugin execution model (Auth, Rate Limiting)",
        "High availability and scaling"
      ],
      "outOfScope": [
        "Detailed implementation of the backend microservices",
        "Billing systems for monetization"
      ],
      "assumptions": [
        "Must add minimal latency in the single digit milliseconds, with a p99 target below 5 ms",
        "Must support dynamic configuration without dropping active connections",
        "Will sit at the edge of the network handling millions of RPS"
      ]
    },
    "probes": [
      {
        "question": "How do you apply rate limiting across multiple API Gateway nodes efficiently?",
        "answer": "Use Redis with Lua for an atomic Token Bucket decision when strict global enforcement is required. For latency sensitive endpoints where bounded overshoot is acceptable, use a local token bucket with a preallocated per node budget and periodically reconcile usage with Redis. This keeps the error bounded while avoiding a synchronous Redis call on every request. Make the approximation explicit because asynchronous local updates do not provide exact global limits.",
        "level": "senior"
      },
      {
        "question": "How do you update routing rules without restarting the gateway and dropping active connections?",
        "answer": "Separate the data plane from the control plane. The control plane validates and versions configuration, then distributes snapshots through xDS or an equivalent watch channel. The proxy atomically swaps the active configuration in memory. Implementations that use worker generations can drain old workers while new connections use the updated configuration, preserving active sessions during hot reload.",
        "level": "staff"
      },
      {
        "question": "How do you implement a plugin architecture so custom logic (like JWT validation) doesn't kill proxy performance?",
        "answer": "Plugins execute inline with the proxy request cycle through an embedded runtime such as Lua in Nginx or Kong, or WebAssembly in Envoy. At staff scale, impose CPU, memory, execution time, and failure isolation limits so a faulty plugin cannot stall the event loop or exhaust the proxy.",
        "level": "staff"
      },
      {
        "question": "How do mTLS and WAF fit into the gateway architecture?",
        "answer": "An edge WAF sits in front of the gateway to block OWASP attacks, bot floods, and volumetric traffic before they reach the gateway. The gateway terminates client TLS, validates JWTs, applies rate limits, and routes to upstreams over mTLS with SPIFFE workload identities. The gateway strips untrusted inbound identity headers before injecting authenticated identity headers for downstream services. Rate limiting can fail open where the availability policy permits it, while authentication failures fail closed.",
        "level": "staff"
      },
      {
        "question": "What happens if a backend service is failing or extremely slow?",
        "answer": "A circuit breaker on the gateway tracks failure rates per upstream and trips open to return an immediate 503 without consuming more connection pool capacity. This is combined with strict per request deadlines and a bounded retry budget. Retries are restricted to requests that are safe to retry, such as GET, or explicitly idempotent requests protected by an idempotency key. A retry is attempted only before a response is committed and only against a healthy endpoint.",
        "level": "senior"
      },
      {
        "question": "How does the gateway discover healthy upstream instances?",
        "answer": "The control plane or service discovery system provides versioned endpoint assignments, commonly through xDS endpoint discovery, service registry updates, or DNS. The data plane keeps the endpoint set in memory and combines passive failure tracking with active health checks. When an endpoint becomes unhealthy, it is removed from the load balancing set without waiting for every request to time out.",
        "level": "staff"
      },
      {
        "question": "How do you prevent stale or malicious identity headers from reaching backends?",
        "answer": "The gateway strips client supplied identity headers before authentication. After validating the JWT, it writes its own trusted identity headers over the mTLS protected connection. Backends accept those headers only from the trusted gateway path and still enforce authorization against their own resource policy.",
        "level": "senior"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Simple Reverse Proxy",
        "description": "A monolithic Nginx or HAProxy instance with a static configuration file.",
        "components": [
          "Nginx",
          "Static Config File"
        ],
        "trigger": "Restarting Nginx to add a route causes downtime and the static proxy lacks centralized policy enforcement."
      },
      {
        "phase": "Phase 2: Dynamic Gateway",
        "description": "Introduce a durable configuration database and control plane API. The control plane validates changes, assigns a monotonically increasing version, and publishes snapshots for the data plane rather than making gateways query the database on every request.",
        "components": [
          "Control Plane API",
          "PostgreSQL DB",
          "Redis (Rate Limiting)",
          "Dynamic Data Plane"
        ],
        "trigger": "Direct configuration reads do not scale cleanly with a large gateway fleet, while custom edge logic requires a safe plugin model."
      },
      {
        "phase": "Phase 3: Extensible & Distributed",
        "description": "Adopt a robust proxy core (Envoy/Kong), separate control/data planes via gRPC streams (xDS), and support Wasm/Lua plugins.",
        "components": [
          "Envoy / Kong Data Plane",
          "xDS Control Plane",
          "Plugin Engine",
          "Global Anycast Edge"
        ],
        "trigger": "Global regional deployments require localized data planes with consistent configuration propagation."
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Added Gateway Latency",
          "target": "p99 < 5ms",
          "rationale": "The gateway is on the critical path for every request, so its added latency must remain bounded."
        },
        {
          "metric": "Availability",
          "target": "99.999%",
          "rationale": "It is the front door. If it is down, the entire platform is down."
        },
        {
          "metric": "Configuration Reload Time",
          "target": "99% < 100ms",
          "rationale": "Validated configuration should propagate quickly enough that route changes become effective without restarting data plane nodes."
        }
      ],
      "incidents": [
        {
          "scenario": "Bad Configuration Deployed",
          "detection": "Global spike in 5xx errors originating from the gateway.",
          "mitigation": "The control plane must support versioned configs and instant rollbacks. Implement canary deployments for gateway configs."
        },
        {
          "scenario": "Redis goes down (Rate Limiting Dependency)",
          "detection": "Gateway latency spikes as Redis connections time out.",
          "mitigation": "Fail open only where the endpoint policy allows availability to win over strict quota enforcement. Use bounded local fallback state and emit telemetry. Security sensitive endpoints can be configured to fail closed."
        },
        {
          "scenario": "DDoS Attack",
          "detection": "Massive spike in ingress traffic from suspicious IPs.",
          "mitigation": "Drop traffic at the edge (CDN/WAF level). Use IP based rate limiting plugins. Implement CAPTCHA challenges for suspect traffic."
        }
      ],
      "costDrivers": [
        "Compute instances, which must be over provisioned to absorb traffic spikes",
        "Network ingress and egress bandwidth, plus TLS and protocol overhead",
        "Redis cluster for distributed rate limiting state and related gateway metadata"
      ],
      "multiRegion": "API Gateways are heavily localized. Deploy a cluster of gateways in every region, with an anycast global load balancer routing users to the nearest gateway. A central or regionally replicated control plane publishes validated, monotonically versioned configuration snapshots through regional xDS or etcd distribution paths. Each data plane applies only newer versions and retains the last known good snapshot for rollback."
    }
  },
  title: "Design an API Gateway (Kong / Envoy)",
  order: 110,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether you are designing the data plane (request proxy) or the control plane (route configuration), because they have different SLOs. Confirm plugin requirements such as JWT authentication, rate limiting, circuit breaking, and hot reload without dropping active connections.</p>
          <ul>
            <li><strong>Routing</strong>: Route incoming HTTP requests to the correct backend microservice based on URL paths and headers.</li>
            <li><strong>Authentication & Authorization</strong>: The gateway validates authentication tokens such as JWTs, while backend services enforce resource authorization.</li>
            <li><strong>Rate Limiting</strong>: Prevent abuse by limiting the number of requests per user or IP over a time window, applying principles from an <Link prefetch={false} href="/system-design/problems/02-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link>.</li>
            <li><strong>Load Balancing & Retry</strong>: Distribute traffic across healthy backend instances and retry failed idempotent requests.</li>
            <li><strong>Dynamic Configuration</strong>: Routes and limits must be updatable without restarting the gateway (zero downtime).</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will stress-test added latency on every request and the chosen fail open vs fail closed behavior when Redis rate limiting is unavailable. They will also probe control plane vs data plane separation and zero downtime configuration reload through xDS or etcd watches.</p>
          <ul>
            <li><strong>Ultra Low Latency</strong>: The gateway sits in the critical path of <em>every</em> request, so total added overhead should remain in the single digit milliseconds, with a p99 target below 5 ms.</li>
            <li><strong>High Throughput</strong>: Must support 50M concurrent connections globally, distributed across the gateway fleet.</li>
            <li><strong>Fault Tolerance</strong>: The gateway must not crash if backend services fail, relying on the Circuit Breaker pattern.</li>
            <li><strong>Scalability</strong>: Scale horizontally by adding gateway nodes behind an L4 <Link prefetch={false} href="/system-design/problems/30-load-balancer" className="content-internal-link">Load Balancer</Link>.</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>At 5M RPS globally, each of 2,000 nodes handles about 2,500 RPS. The ~500K Redis operations per second figure assumes 10% synchronous global checks. Strict per request Redis enforcement would approach 5M operations per second, so local bounded state is a deliberate accuracy and latency tradeoff rather than the default for security sensitive limits.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            At 2,500 RPS/node on an event loop architecture using epoll, each node carries about 25K concurrent keep alive connections under the stated 50M global connection target.
            The added gateway latency budget is modeled as under 2 ms of proxy overhead, about 1 ms for JWT verification, and about 1 ms for the rate limit decision. This gives a roughly 4 ms internal processing budget before network and upstream time, leaving room under the p99 gateway overhead target.
            The control plane pushes validated configuration through xDS or etcd watches, allowing 100K routes to reload in under 100 ms without dropping active connections.
          </p>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            At 5M RPS globally, the API gateway introduces overhead on every request, which means added latency must stay in
            single digit milliseconds. The control plane owns route CRUD and plugin configuration, whereas the data plane
            manages connection handling, JWT verification, rate limiting, and upstream proxying with hot reload so
            configuration changes never drop active keep alive sessions.
          </p>
          <p>
            The WAF and anycast edge absorb raw DDoS attacks before traffic reaches the origin, after which the gateway terminates client TLS,
            enforces authentication and quotas, and forwards requests to microservices over mTLS with SPIFFE workload identities.
            Redis holds distributed rate limit state, while optional local counter caches trade strict precision for lower latency when the endpoint policy permits bounded overshoot.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Separate the control plane (route CRUD, admin API) from the data plane (high throughput proxy) in your first sketch. Clarify that rate limiting can fail open when policy permits it, while JWT authentication fails closed.</p>
          </div>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>1. The Data Plane (Asynchronous I/O)</h3>
            <p>Request flow crosses four concerns in sequence: terminating TLS, authenticating, rate limiting, and routing to a healthy upstream, with each step implemented as an inline plugin on the event loop proxy core. The sections below connect asynchronous I/O architecture, zero downtime configuration propagation, distributed rate limiting, stateless JWT authentication, circuit breaking, and the edge security layers that sit in front of the gateway.</p>
            <p>
              An event loop architecture with epoll or kqueue handles thousands of concurrent connections per worker thread rather than a thread per connection model, which quickly exhausts CPU through context switching.
            </p>
            <p>
              To achieve high throughput (10,000+ requests/sec per node), gateways like Nginx (which Kong is based on) or Envoy do <strong>not</strong> use a thread per connection model (like older Apache or Tomcat servers), which would exhaust CPU and RAM via context switching overhead.
              Instead, they use an <strong>Event Loop</strong> architecture (epoll/kqueue) with non-blocking I/O. A single worker thread handles thousands of concurrent connections efficiently, dramatically reducing memory overhead.
            </p>
          </section>

          <section>
            <h3>2. Dynamic Configuration (Control Plane) ⭐</h3>
            <p>
              Dynamic configuration via xDS streams or etcd watches lets gateway nodes receive validated routing snapshots without restarting. The proxy atomically swaps the active configuration in memory, while worker generations can drain existing connections before retiring old state.
            </p>
            <p>
              If an engineering team deploys a new microservice, the gateway needs to know the new route. If we have 50 gateway nodes, restarting them to update a YAML config file drops active connections and causes an outage.
              Modern gateways solve this by separating the control plane from the data plane. The control plane stores durable configuration, validates it, and publishes versioned snapshots through xDS or an equivalent distribution channel. Data plane nodes consume those snapshots locally instead of querying PostgreSQL on the request path.
            </p>
            <CodeBlock language="yaml" code={configPushExample} />
          </section>

          <section>
            <h3>3. Distributed Rate Limiting</h3>
            <p>
              Global rate limiting requires shared state across gateway nodes when the quota must be exact. Redis with Lua provides atomic Token Bucket decisions for that strict mode. Optional local token buckets can reduce latency when the policy accepts bounded global overshoot and asynchronous reconciliation.
            </p>
            <p>
              Rate limiting mitigates application abuse and request floods. Volumetric DDoS is primarily handled at the CDN or anycast WAF edge. For globally enforced limits, the gateway shares Redis state across nodes so an attacker cannot bypass a limit simply by reaching another node.
            </p>
            <AsciiDiagram diagram={rateLimiterAscii} />
            <p>
              <strong>Optimization (Local Caching vs Accuracy)</strong>: A synchronous Redis round trip for every request can add 1 to 2 ms of latency. A local token bucket with a preallocated per node budget can reduce that cost, with asynchronous reconciliation to Redis. This trades exact global enforcement for bounded overshoot, so it is appropriate only for policies that explicitly accept approximate global enforcement.
            </p>
          </section>

          <section>
            <h3>4. Authentication (Stateless JWT)</h3>
            <p>
              Stateless JWT validation at the gateway avoids a database round trip on every request by verifying signatures offline using cached JWKS keys and validating the issuer, audience, expiry, not before, and required scopes or roles. Refresh JWKS on an unknown key identifier and allow key overlap during key rotation.
            </p>
            <p>
              Making a database call to the User Service to validate a session token for every API request creates unnecessary dependency and latency. Instead, the gateway uses stateless JSON Web Tokens (JWT).
            </p>
            <AsciiDiagram diagram={authAscii} />
            <p>
              Because the JWT is cryptographically signed with asymmetric keys such as RS256, the gateway can verify the token&apos;s authenticity offline using cached JWKS keys. It trusts only validated claims such as <code>user_id</code> and <code>roles</code>. The gateway first strips any client supplied identity headers, then injects its own authenticated identity headers over the mTLS protected upstream connection. Backend services still enforce authorization based on the trusted identity and resource policy.
            </p>
          </section>

          <section>
            <h3>5. Circuit Breaker Pattern</h3>
            <p>
              Circuit breakers prevent a failing upstream from exhausting the gateway connection pool and causing cascading failure across the entire API platform.
            </p>
            <p>
              If the &ldquo;Order Service&rdquo; goes down, the gateway might queue up thousands of requests waiting for it to respond, eventually exhausting the gateway&apos;s own connection pool and causing a catastrophic cascading failure across the entire API platform.
            </p>
            <ul>
              <li>The Circuit Breaker tracks failure rates, such as 50% failures occurring in 10 seconds.</li>
              <li>If the threshold is crossed, the circuit <strong>Opens</strong>. The gateway instantly rejects new requests to the Order Service with <code>503 Service Unavailable</code> without even trying the network call, giving the backend time to recover.</li>
              <li>After a timeout, it shifts to <strong>Half-Open</strong>, allowing a small percentage of test requests through. If they succeed, it <strong>Closes</strong> the circuit. Failed test requests reopen it.</li>
            </ul>
          </section>
          <section>
            <h3>6. mTLS Upstream & WAF at the Edge</h3>
            <p>
              Defense in depth spans three layers. The edge WAF blocks OWASP attacks, bot floods, and volumetric traffic. Gateway plugins enforce authentication, request limits, and circuit breaking. mTLS and workload identity protect the gateway to service path. Rate limiting can fail open where endpoint policy permits it, while authentication failures fail closed.
            </p>
            <h4>mTLS between services</h4>
            <ul>
              <li>The edge security layer filters public traffic before the gateway.</li>
              <li>The gateway routes to upstream microservices over mTLS using SPIFFE/SPIRE or an equivalent workload PKI.</li>
              <li>The gateway validates the workload identity in the certificate against the expected service identity.</li>
              <li>Backend services accept gateway traffic only over the authenticated channel.</li>
              <li>This limits lateral movement if a pod is compromised.</li>
            </ul>
            <h4>WAF and edge protection</h4>
            <ContentTable headers={["Layer", "Responsibility"]} rows={[
              { Layer: "Anycast CDN/WAF", Responsibility: "OWASP Top 10 rules, SQLi/XSS blocking, geo-blocking, bot scoring, and volumetric DDoS absorption. If the WAF terminates TLS, it re-encrypts traffic to the gateway. Otherwise the gateway terminates client TLS." },
              { Layer: "Gateway plugins", Responsibility: "IP rate limiting, JWT validation, request size caps, and circuit breaking." },
              { Layer: "Backend", Responsibility: "Resource authorization remains in the backend service. The gateway authenticates the caller but does not replace resource authorization." },
            ]} />
            <h4>Rate-limiting policy</h4>
            <ul>
              <li>Strict global limits use an atomic Redis decision.</li>
              <li>Latency sensitive endpoints may use bounded local token buckets with asynchronous reconciliation when the policy permits controlled overshoot.</li>
              <li>Availability oriented endpoints may fail open on Redis outage. Security sensitive endpoints may fail closed.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Typed Gateway Domain Contract</h3>
            <p>The control plane exposes typed route and plugin configuration objects, while the data plane remains a high throughput proxy interface rather than a business API.</p>
            <CodeBlock language="typescript" code={gatewayApiSignatures} />
          </section>
          <section>
            <h3>Control Plane Admin API</h3>
            <p>The Gateway exposes a private administrative interface for route and plugin configuration. It is protected by workload identity or mTLS plus RBAC and is never placed on the public request path.</p>
            <CodeBlock language="http" code={adminApiExample} />
          </section>
          <section>
            <h3>Standard Data Plane Errors</h3>
            <p>The data plane uses stable HTTP error semantics so clients can distinguish authentication failures, quota rejection, missing routes, upstream failures, and gateway timeouts.</p>
            <CodeBlock language="http" code={commonApiErrors} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>The Gateway requires two different storage roles. PostgreSQL holds durable control plane configuration, while Redis holds high throughput, volatile rate limiting state and fast distributed coordination data.</p>
          <CodeBlock language="sql" code={postgresSchema} />
          <CodeBlock language="redis" code={redisSchema} />
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Failure Case", "System Solution Design"]}
            rows={[
              { "Failure Case": "Redis Rate Limiter Crash", "System Solution Design": "Fail open only where endpoint policy permits availability to win over strict quota enforcement. Use local bounded fallback state and emit telemetry. Security sensitive endpoints can fail closed." },
              { "Failure Case": "Control Plane Crash", "System Solution Design": "Data Plane nodes retain the last validated routing snapshot in local memory. Existing traffic continues while configuration changes pause until a healthy control plane resumes publication." },
              { "Failure Case": "Stale Configuration Snapshot", "System Solution Design": "Gateways apply monotonically increasing versions, reject out of order snapshots, and canary new versions before global rollout. A previous validated snapshot remains available for rollback." },
              { "Failure Case": "Backend Service Timeout", "System Solution Design": "Gateway enforces strict timeouts and bounded retries. Retry only safe or explicitly idempotent requests before a response is committed, and only against healthy endpoints." },
              { "Failure Case": "Plugin Runtime Failure", "System Solution Design": "Bound plugin CPU, memory, and execution time. A faulty plugin instance is isolated from the proxy event loop, disabled or rolled back, and reported through control plane health signals." },
              { "Failure Case": "WAF or Edge Dependency Failure", "System Solution Design": "Keep multiple edge providers or regional edge capacity where availability requirements justify it. Preserve gateway capacity for traffic that remains admitted after edge protection." },
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless interviewing for a staff or principal role.</p>
                <ul className="minute-cut-list">
                  <li>Separate control plane (config CRUD, admin API) from high throughput data plane proxy (5 min)</li>
                  <li>Data plane uses event loop with non-blocking I/O rather than thread per connection (6 min)</li>
                  <li>Dynamic config via xDS stream or etcd watch (5 min)</li>
                  <li>Rate limiting: Redis Lua globally, with optional local bounded cache (5 min)</li>
                  <li>JWT validation offline at gateway, injecting X-User-Id downstream (4 min)</li>
                </ul>
              </li>
              <li>Separate control plane (config CRUD, admin API) from data plane (high throughput proxy), since they operate with different SLOs.</li>
              <li>Data plane uses an event loop with non-blocking I/O rather than thread per connection.</li>
              <li>Dynamic config via xDS stream or etcd watch enables hot reload without dropping connections.</li>
              <li>Rate limiting: Redis Lua globally, with an optional local bounded token bucket where bounded overshoot is acceptable.</li>
              <li>JWT validation offline at gateway, injecting X-User-Id headers for backends.</li>
              <li>WAF at the CDN edge absorbs volumetric and application attacks, while the gateway adds mTLS to upstream microservices.</li>
              <li>Track per route p50, p95, and p99 latency, upstream error rate, circuit breaker state, rate limit decisions, active connections, configuration version skew, and plugin execution time.</li>
              <li>Common pitfall: a synchronous Redis call on every request adds latency, so use exact Redis enforcement where required and local bounded state only where policy permits approximate global enforcement.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Tradeoffs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>API Gateway vs Service Mesh (Istio)</h3>
            <p>
              An API Gateway handles &ldquo;north south&rdquo; traffic (external clients entering the datacenter). A Service Mesh handles &ldquo;east west&rdquo; traffic (internal microservices talking to each other). While they share technologies (Envoy is often used for both), they serve different purposes. Gateways focus on Edge security (WAF, OAuth), while Service Meshes focus on internal mTLS, distributed tracing, and complex routing between hundreds of internal pods.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
