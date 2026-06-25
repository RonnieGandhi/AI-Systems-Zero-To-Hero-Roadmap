import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, rateLimiterAscii, authAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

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
    "arch50": "Focus on reverse proxying, routing, and basic cross-cutting concerns like rate limiting.",
    "arch75": "Staff angles: Data plane vs Control plane separation, plugin architectures, and zero-downtime config reloads."
  },
  "preamble": {
    "prompt": "Design an API Gateway (like Kong or AWS API Gateway).",
    "clarifyingQuestions": [
      {
        "question": "Are we designing the data plane or the control plane?",
        "why": "The data plane must be ultra-low latency; the control plane is a standard CRUD system."
      },
      {
        "question": "What scale of traffic must it handle?",
        "why": "Determines if we need a highly optimized proxy core (like Nginx/Envoy) or if a Node.js/Go proxy is sufficient."
      },
      {
        "question": "What cross-cutting features are required?",
        "why": "Rate limiting, auth, and logging require different integrations with external services (Redis, IAM, ELK)."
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
      "question": "What happens if a backend service is failing or extremely slow?",
      "answer": "The Gateway must protect itself and other services. Implement Circuit Breakers. If a backend fails repeatedly, the gateway trips the circuit and returns an immediate 503 to the client, preventing thread pool exhaustion in the gateway while giving the backend time to recover.",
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
        <ul>
          <li><strong>Routing</strong>: Route incoming HTTP requests to the correct backend microservice based on URL paths and headers.</li>
          <li><strong>Authentication & Authorization</strong>: Validate tokens (e.g., JWT) before forwarding requests.</li>
          <li><strong>Rate Limiting</strong>: Prevent abuse by limiting the number of requests per user/IP over a time window.</li>
          <li><strong>Load Balancing & Retry</strong>: Distribute traffic across healthy backend instances and retry failed requests.</li>
          <li><strong>Dynamic Configuration</strong>: Routes and limits must be updatable without restarting the gateway (zero downtime).</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Ultra-Low Latency</strong>: The gateway sits in the critical path of <em>every</em> request. Overhead must be &lt; 2ms.</li>
          <li><strong>High Throughput</strong>: Must handle tens of thousands of concurrent connections efficiently.</li>
          <li><strong>Fault Tolerance</strong>: The gateway must not crash if backend services fail (Circuit Breaking).</li>
          <li><strong>Scalability</strong>: Easily horizontally scalable by adding more gateway nodes behind an L4 Load Balancer.</li>
        </ul>
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Architecture",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            Modern API Gateways separate the <strong>Control Plane</strong> (configuration and management UI) from the <strong>Data Plane</strong> (the highly optimized proxy servers actually handling the traffic).
          </p>
          <AsciiDiagram diagram={architectureAscii} />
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
            <p>
              To achieve high throughput (10,000+ requests/sec per node), gateways like Nginx (which Kong is based on) or Envoy do <strong>not</strong> use a thread-per-connection model (like older Apache or Tomcat servers), which would exhaust CPU and RAM via context-switching overhead. 
              Instead, they use an <strong>Event Loop</strong> architecture (epoll/kqueue) with non-blocking I/O. A single worker thread handles thousands of concurrent connections efficiently, dramatically reducing memory overhead.
            </p>
          </section>

          <section>
            <h3>2. Dynamic Configuration (Control Plane) ⭐</h3>
            <p>
              If an engineering team deploys a new microservice, the gateway needs to know the new route. If we have 50 gateway nodes, restarting them to update a YAML config file drops active connections and causes an outage. 
              Modern gateways solve this by separating the Control Plane from the Data Plane. Gateway nodes maintain a long-polling watch (via gRPC/xDS) on a highly available configuration store (like etcd, Consul, or PostgreSQL).
            </p>
            <CodeBlock language="json" code={configPushExample} />
          </section>

          <section>
            <h3>3. Distributed Rate Limiting</h3>
            <p>
              Rate limiting prevents DDoS attacks and API abuse. It must be enforced globally across all gateway nodes to prevent an attacker from bypassing the limit by hitting different nodes. We use a centralized Redis cluster for this.
            </p>
            <AsciiDiagram diagram={rateLimiterAscii} />
            <p>
              <strong>Optimization (Local Caching vs Accuracy)</strong>: Doing a synchronous Redis round-trip for <em>every</em> request adds 1-2ms of latency. To optimize, gateways often use asynchronous batching: they maintain local counters in RAM and flush them to Redis every second. This trades absolute rate-limit accuracy for much lower latency.
            </p>
          </section>

          <section>
            <h3>4. Authentication (Stateless JWT)</h3>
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
              If the "Order Service" goes down, the gateway might queue up thousands of requests waiting for it to respond, eventually exhausting the gateway's own connection pool and causing a catastrophic cascading failure across the entire API platform.
            </p>
            <ul>
              <li>The Circuit Breaker tracks failure rates (e.g., 50% failures in 10 seconds).</li>
              <li>If the threshold is crossed, the circuit <strong>Opens</strong>. The gateway instantly rejects new requests to the Order Service with <code>503 Service Unavailable</code> without even trying the network call, giving the backend time to recover.</li>
              <li>After a timeout, it shifts to <strong>Half-Open</strong>, allowing a small percentage of test requests through. If they succeed, it <strong>Closes</strong> the circuit.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design (Admin API)",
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
              { "Failure Case": "Control Plane Crash", "System Solution Design": "Data Plane nodes cache their routing rules heavily in local memory. If the Control Plane goes down, traffic keeps flowing normally; we just temporarily lose the ability to add new routes." },
              { "Failure Case": "Backend Service Timeout", "System Solution Design": "Gateway enforces strict timeouts. If a backend replica times out, the Gateway can automatically retry idempotent requests (like HTTP GET) against a different healthy backend replica." },
            ]}
          />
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
