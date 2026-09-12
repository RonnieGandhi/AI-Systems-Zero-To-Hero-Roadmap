import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, rateLimiterAscii, authAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import Link from "@/components/link";

const adminApiExample = `// Control Plane Admin API: Add a new route
POST /admin/api/routes
{
  "name": "payment-service-route",
  "paths": ["/api/v1/payments"],
  "methods": ["GET", "POST"],
  "service": {
    "host": "payment.internal",
    "port": 8080
  },
  "plugins": [
    { "name": "rate-limiting", "config": { "minute": 100 } },
    { "name": "jwt" }
  ]
}`;

const configPushExample = `// Control Plane saves new route to etcd/PostgreSQL:
PUT /v1/kv/gateway/routes/payment-service
{
  "path": "/api/v1/payments/*",
  "backend": "http://payment-service.internal:8080",
  "plugins": ["rate-limit", "jwt-auth"]
}

// All Gateway Data Plane nodes hold a long-polling watch on /gateway/routes/
// They receive the update instantly and reload their routing tables in RAM
// WITHOUT restarting the process (Zero downtime).`;

const dataModelSchema = `// 1. Control Plane Metadata (PostgreSQL / etcd)
// Stores the declarative state of the Gateway
Table routes {
  id UUID,
  path_prefix VARCHAR,
  upstream_service_id UUID
}

Table plugins {
  id UUID,
  route_id UUID,
  plugin_type VARCHAR, // "rate_limit", "auth"
  config JSONB         // e.g., {"limit": 100, "window": "1m"}
}

// 2. Data Plane Rate Limiting State (Redis)
// Uses highly efficient Lua scripts for atomic increment + expiry
Key: "rate_limit:user_123:2023-10-01T12:05" (String or Hash)
Value: 42 (Current request count for this minute)
TTL: 60 seconds`;

const capacityRows = [
  { metric: "Peak requests/sec (global)", calculation: "Given", value: "5M RPS" },
  { metric: "Gateway nodes (data plane)", calculation: "Given", value: "2,000" },
  { metric: "RPS per node", calculation: "5M ÷ 2000", value: "~2,500 RPS/node" },
  { metric: "Avg request size", calculation: "Given", value: "2 KB" },
  { metric: "Ingress bandwidth (peak)", calculation: "5M × 2KB × 2 (req+resp)", value: "~20 GB/s" },
  { metric: "Concurrent connections", calculation: "Given", value: "50M" },
  { metric: "Routes configured", calculation: "Given", value: "100K" },
  { metric: "Redis rate-limit keys/sec", calculation: "5M checks (sampled 10%)", value: "~500K ops/s" },
];

const mtlsWafSection = `mTLS (service-to-service):
  - Edge gateway terminates public TLS from clients
  - Gateway routes to upstream microservices over mTLS (SPIFFE/SPIRE or cert-manager)
  - Each service presents a workload identity cert, and the gateway validates that the SAN matches the service name
  - Prevents lateral movement if a pod is compromised

WAF / edge protection (before data plane):
  Layer 1: CDN/WAF (Cloudflare/AWS WAF)
    OWASP Top 10 rules, SQLi/XSS blocking, geo-blocking
    Bot scoring challenges suspicious IPs before they reach the origin
  Layer 2: Gateway plugins
    IP rate limiting, JWT validation, request size caps
    OWASP CRS via ModSecurity or Coraza (Wasm plugin in Envoy)
  Layer 3: Backend
    Authorization business logic (gateway only authenticates)

DDoS: absorb at the anycast edge with terabits-per-second capacity so the gateway sees cleaned traffic only.
Fail open on a Redis rate limiter outage, but fail closed on an auth plugin failure.`;

const commonApiErrors = buildApiErrors([], []);

export const content: ProblemContent = {
  slug: "110-api-gateway-kong",
      stars: 4,
  category: "infrastructure",
  difficulty: "hard",
  companies: ["Kong","Stripe","Netflix","Lyft"],
  seniorDepth: {
  "slug": "110-api-gateway-kong",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch25": "Control plane (etcd/Postgres config) vs data plane (Envoy/Nginx proxy). Hot reload, no restart.",
    "arch50": "Focus on reverse proxying, routing, and basic cross-cutting concerns like rate limiting.",
    "arch75": "Staff angles: Data plane vs Control plane separation, plugin architectures, and zero-downtime config reloads."
  },
  "preamble": {
    "prompt": "Design an API Gateway (Kong/Envoy) handling 5M RPS globally across 2,000 data-plane nodes, with dynamic routing, JWT auth, distributed rate limiting, mTLS to upstreams, and WAF at the edge.",
    "clarifyingQuestions": [
      {
        "question": "Are we designing the data plane or the control plane?",
        "why": "The data plane must be ultra-low latency, whereas the control plane is a standard configuration management system."
      },
      {
        "question": "What scale of traffic must it handle?",
        "why": "Determines if we need a highly optimized proxy core (like Nginx or Envoy) or if a Node.js or Go proxy is sufficient."
      },
      {
        "question": "What cross-cutting features are required?",
        "why": "Rate limiting, authentication, and logging require different integrations with external services such as Redis, IAM, and OpenSearch."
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
      "Must add minimal latency (single digit milliseconds) to requests",
      "Must support dynamic configuration without dropping connections",
      "Will sit at the edge of the network handling millions of RPS"
    ]
  },
  "probes": [
    {
      "question": "How do you apply rate limiting across multiple API Gateway nodes efficiently?",
      "answer": "Use a centralized Redis cluster with Lua scripts for atomic increment and check (Token Bucket algorithm). To reduce Redis latency, use a hybrid approach: local memory rate limiting combined with asynchronous batch updates to Redis.",
      "level": "senior"
    },
    {
      "question": "How do you update routing rules without restarting the gateway and dropping active connections?",
      "answer": "Separate the data plane from the control plane. The data plane polls (or receives pushed events) for configuration changes. When a change arrives, the proxy core loads the new config into a new worker process. Existing connections drain on the old worker, while new connections go to the new worker (Hot Reload).",
      "level": "staff"
    },
    {
      "question": "How do you implement a plugin architecture so custom logic (like JWT validation) doesn't kill proxy performance?",
      "answer": "Plugins must execute inline with the proxy request cycle. Using an embedded scripting language (like Lua in Nginx/Kong) or WebAssembly (Wasm in Envoy) ensures plugins run at near-native speeds without the overhead of inter-process communication.",
      "level": "staff"
    },
    {
      "question": "How do mTLS and WAF fit into the gateway architecture?",
      "answer": "A WAF sits in front of the gateway at the CDN anycast edge to block OWASP attacks and bot floods before they reach the origin, ensuring the 5M RPS gateway never sees raw DDoS traffic. The gateway terminates client TLS, validates JWTs, and applies rate limits. Upstream communication uses mTLS with SPIFFE workload identities so a compromised backend cannot impersonate another service. Rate limiting fails open if the Redis cluster is down, whereas requests fail closed if the JWT signature is invalid.",
      "level": "staff"
    },
    {
      "question": "What happens if a backend service is failing or extremely slow?",
      "answer": "A circuit breaker on the gateway tracks the failure rate per upstream and trips open to return an immediate 503 without wasting connection pool slots. This is combined with strict timeouts and retries restricted to idempotent GET requests against healthy replicas.",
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
      "trigger": "Restarting Nginx to add a route causes downtime; lacks advanced rate limiting."
    },
    {
      "phase": "Phase 2: Dynamic Gateway",
      "description": "Introduce a database to hold configurations and a control plane API. The gateway dynamically pulls routes from the DB.",
      "components": [
        "Control Plane API",
        "PostgreSQL DB",
        "Redis (Rate Limiting)",
        "Dynamic Data Plane"
      ],
      "trigger": "The database becomes a bottleneck; custom business logic is needed at the edge."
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
      "trigger": "Global multi-region deployments require decentralized data planes."
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Added Latency",
        "target": "99% < 5ms",
        "rationale": "The gateway is pure overhead; it must be blazing fast."
      },
      {
        "metric": "Availability",
        "target": "99.999%",
        "rationale": "It is the front door. If it is down, the entire platform is down."
      },
      {
        "metric": "Configuration Reload Time",
        "target": "99% < 100ms",
        "rationale": "Hot reloads must propagate near-instantly to avoid dropping connections."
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
        "mitigation": "Fail open. The gateway should bypass rate limiting rather than blocking traffic, ensuring core routing remains available."
      },
      {
        "scenario": "DDoS Attack",
        "detection": "Massive spike in ingress traffic from suspicious IPs.",
        "mitigation": "Drop traffic at the edge (CDN/WAF level). Use IP-based rate limiting plugins. Implement CAPTCHA challenges for suspect traffic."
      }
    ],
    "costDrivers": [
      "Compute instances (Gateway must be over-provisioned to absorb spikes)",
      "Network Egress/Ingress bandwidth",
      "Redis cluster for rate limiting and session management"
    ],
    "multiRegion": "API Gateways are heavily localized. You deploy a cluster of gateways in every region. A global load balancer (Anycast) routes the user to the nearest gateway. The Control Plane can be centralized or regionally replicated."
  }
} as any,
  title: "Design an API Gateway (Kong / Envoy)",
  order: 110,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether you are designing the data plane (request proxy) or the control plane (route configuration), as they have different SLOs. Confirm plugin requirements (JWT auth, rate limiting, circuit breaker) and whether hot reload without dropping connections is in scope.</p>
          <ul>
          <li><strong>Routing</strong>: Route incoming HTTP requests to the correct backend microservice based on URL paths and headers.</li>
          <li><strong>Authentication & Authorization</strong>: Validate tokens (e.g., JWT) before forwarding requests to internal services.</li>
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
          <p>Your interviewer will stress-test added latency on every request and whether you fail open or fail closed when Redis rate limiting is unavailable. They will also probe control-plane vs data-plane separation and zero-downtime config reload via xDS or etcd watches.</p>
          <ul>
          <li><strong>Ultra-Low Latency</strong>: The gateway sits in the critical path of <em>every</em> request, so overhead must remain under 2ms.</li>
          <li><strong>High Throughput</strong>: Must handle tens of thousands of concurrent connections efficiently.</li>
          <li><strong>Fault Tolerance</strong>: The gateway must not crash if backend services fail, relying on the Circuit Breaker pattern.</li>
          <li><strong>Scalability</strong>: Easily horizontally scalable by adding more gateway nodes behind an L4 <Link prefetch={false} href="/system-design/problems/30-load-balancer" className="content-internal-link">Load Balancer</Link>.</li>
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
          <p>At 5M RPS globally, each of 2,000 nodes handles ~2,500 RPS, so size Redis rate-limit operations from sampled checks rather than evaluating every request synchronously to keep added latency under 2 ms.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            At 2,500 RPS/node on an event-loop architecture (epoll), each node sustains ~50K concurrent keep-alive connections.
            The added gateway latency budget is structured as under 2ms proxy overhead, 1ms JWT verification, and 1ms rate-limit check using a local cache with asynchronous Redis flushes.
            The control plane pushes configuration via xDS or etcd watches, allowing 100K routes to reload in under 100ms without dropping connections.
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
            single-digit milliseconds. The control plane owns route CRUD and plugin configuration, whereas the data plane
            manages connection handling, JWT verification, rate limiting, and upstream proxying with hot reload so
            configuration changes never drop active keep-alive sessions.
          </p>
          <p>
            The WAF and anycast edge absorb raw DDoS attacks before traffic reaches the origin, after which the gateway terminates client TLS,
            enforces authentication and quotas, and forwards requests to microservices over mTLS with SPIFFE workload identities.
            Redis holds distributed rate-limit state, while local counter caches trade strict precision to shave 1 to 2 ms off every request.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Separate the control plane (route CRUD, admin API) from the data plane (high-throughput proxy) in your first sketch. Clarify that rate limiting fails open when Redis is down but JWT auth fails closed, as that trade-off is what staff interviewers probe.</p>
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
          <p>
            Request flow crosses four concerns in sequence: terminating TLS, authenticating, rate limiting, and routing to a
            healthy upstream, with each step implemented as an inline plugin on the event-loop proxy core. The sections
            below connect async I/O architecture, zero-downtime config propagation, distributed rate limiting,
            stateless JWT auth, circuit breaking, and the edge security layers that sit in front of the gateway.
          </p>
          <section>
            <h3>1. The Data Plane (Asynchronous I/O)</h3>
            <p>
              An event-loop architecture with epoll or kqueue handles thousands of concurrent connections per worker thread rather than a thread-per-connection model, which quickly exhausts CPU through context switching.
            </p>
            <p>
              To achieve high throughput (10,000+ requests/sec per node), gateways like Nginx (which Kong is based on) or Envoy do <strong>not</strong> use a thread-per-connection model (like older Apache or Tomcat servers), which would exhaust CPU and RAM via context-switching overhead. 
              Instead, they use an <strong>Event Loop</strong> architecture (epoll/kqueue) with non-blocking I/O. A single worker thread handles thousands of concurrent connections efficiently, dramatically reducing memory overhead.
            </p>
          </section>

          <section>
            <h3>2. Dynamic Configuration (Control Plane) ⭐</h3>
            <p>
              Dynamic configuration via etcd or xDS watches lets gateway nodes reload routing tables in RAM without restarting, draining existing connections on the old worker while new connections pick up the updated configuration.
            </p>
            <p>
              If an engineering team deploys a new microservice, the gateway needs to know the new route. If we have 50 gateway nodes, restarting them to update a YAML config file drops active connections and causes an outage. 
              Modern gateways solve this by separating the Control Plane from the Data Plane. Gateway nodes maintain a long-polling watch (via gRPC/xDS) on a highly available configuration store (like etcd, Consul, or PostgreSQL).
            </p>
            <CodeBlock language="json" code={configPushExample} />
          </section>

          <section>
            <h3>3. Distributed Rate Limiting</h3>
            <p>
              Global rate limiting requires shared state across all gateway nodes, using Redis with Lua scripts for atomic increments and optional local counter caches to shave 1 to 2 ms per request.
            </p>
            <p>
              Rate limiting prevents DDoS attacks and API abuse. It must be enforced globally across all gateway nodes to prevent an attacker from bypassing the limit by hitting different nodes. We use a centralized Redis cluster for this.
            </p>
            <AsciiDiagram diagram={rateLimiterAscii} />
            <p>
              <strong>Optimization (Local Caching vs Accuracy)</strong>: Doing a synchronous Redis round-trip for <em>every</em> request adds 1-2ms of latency. To optimize, gateways often use asynchronous batching by maintaining local counters in RAM and flushing them to Redis every second. This trades absolute rate-limit accuracy for much lower latency.
            </p>
          </section>

          <section>
            <h3>4. Authentication (Stateless JWT)</h3>
            <p>
              Stateless JWT validation at the gateway avoids a database round-trip on every request by verifying signatures offline using JWKS and injecting trusted headers for downstream services.
            </p>
            <p>
              Making a database call to the User Service to validate a session token for every single API request would instantly crash the User Service database. 
              Instead, the gateway uses stateless JSON Web Tokens (JWT).
            </p>
            <AsciiDiagram diagram={authAscii} />
            <p>
              Because the JWT is cryptographically signed via asymmetric keys (RSA256), the gateway can verify the token's authenticity entirely offline. It then trusts the claims (like <code>user_id</code> and <code>roles</code>) and safely injects them as HTTP headers (e.g., <code>X-User-Id</code>) for downstream microservices, ensuring internal services never have to worry about Auth.
            </p>
          </section>

          <section>
            <h3>5. Circuit Breaker Pattern</h3>
            <p>
              Circuit breakers prevent a failing upstream from exhausting the gateway connection pool and causing cascading failure across the entire API platform.
            </p>
            <p>
              If the "Order Service" goes down, the gateway might queue up thousands of requests waiting for it to respond, eventually exhausting the gateway's own connection pool and causing a catastrophic cascading failure across the entire API platform.
            </p>
            <ul>
              <li>The Circuit Breaker tracks failure rates, such as 50% failures occurring in 10 seconds.</li>
              <li>If the threshold is crossed, the circuit <strong>Opens</strong>. The gateway instantly rejects new requests to the Order Service with <code>503 Service Unavailable</code> without even trying the network call, giving the backend time to recover.</li>
              <li>After a timeout, it shifts to <strong>Half-Open</strong>, allowing a small percentage of test requests through. If they succeed, it <strong>Closes</strong> the circuit.</li>
            </ul>
          </section>
          <section>
            <h3>6. mTLS Upstream & WAF at the Edge</h3>
            <p>
              Defense in depth spans three layers, consisting of a CDN and WAF at the edge, gateway plugins for per-user quotas, and mTLS between the gateway and upstream microservices.
            </p>
            <p>
              Defense in depth spans three layers: CDN/WAF blocks OWASP attacks and bot floods before origin,
              gateway plugins enforce per-user quotas and JWT validation, and mTLS between gateway and upstreams
              prevents lateral movement if a backend pod is compromised. Rate limiting fails open, while auth fails closed.
            </p>
            <CodeBlock language="text" code={mtlsWafSection} />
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
          <p>The Gateway itself exposes two entirely separate network interfaces: the <strong>Data Plane</strong> (port 8000) for routing user traffic, and the <strong>Control Plane Admin API</strong> (port 8001) for internal configuration.</p>
          <CodeBlock language="http" code={adminApiExample} />
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>The Gateway requires two completely different data storage systems: a persistent store for routing configuration, and a high-throughput, volatile store for rate limiting state.</p>
          <CodeBlock language="typescript" code={dataModelSchema} />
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
              { "Failure Case": "Redis Rate Limiter Crash", "System Solution Design": "The Gateway must be configured to 'Fail Open'. If Redis is unreachable, allow the request through rather than taking down the entire API." },
              { "Failure Case": "Control Plane Crash", "System Solution Design": "Data Plane nodes cache their routing rules heavily in local memory. If the Control Plane goes down, traffic keeps flowing normally, though we temporarily lose the ability to add new routes." },
              { "Failure Case": "Backend Service Timeout", "System Solution Design": "Gateway enforces strict timeouts. If a backend replica times out, the Gateway can automatically retry idempotent requests (like HTTP GET) against a different healthy backend replica." },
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
                  <li>Separate control plane (config CRUD, admin API) from high-throughput data plane proxy (5 min)</li>
                  <li>Data plane uses event-loop with non-blocking I/O rather than thread-per-connection (6 min)</li>
                  <li>Dynamic config via etcd or xDS watch (5 min)</li>
                  <li>Rate limiting: Redis Lua globally, with local counter cache (5 min)</li>
                  <li>JWT validation offline at gateway, injecting X-User-Id downstream (4 min)</li>
                </ul>
              </li>
              <li>Separate control plane (config CRUD, admin API) from data plane (high-throughput proxy), since they operate with different SLOs.</li>
              <li>Data plane uses an event-loop with non-blocking I/O rather than thread-per-connection.</li>
              <li>Dynamic config via etcd or xDS watch enables hot reload without dropping connections.</li>
              <li>Rate limiting: Redis Lua globally, with a local counter cache to shave 1 to 2 ms.</li>
              <li>JWT validation offline at gateway, injecting X-User-Id headers for backends.</li>
              <li>WAF at the CDN edge absorbs DDoS, while the gateway adds mTLS to upstream microservices.</li>
              <li>Common pitfall: synchronous Redis on every request adds latency, so batch or sample counter checks.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>API Gateway vs Service Mesh (Istio)</h3>
            <p>
              An API Gateway handles "North-South" traffic (external clients entering the datacenter). A Service Mesh handles "East-West" traffic (internal microservices talking to each other). While they share technologies (Envoy is often used for both), they serve different purposes. Gateways focus on Edge security (WAF, OAuth), while Service Meshes focus on internal mTLS, distributed tracing, and complex routing between hundreds of internal pods.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
