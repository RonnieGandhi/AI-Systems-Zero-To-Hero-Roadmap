import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, rateLimiterAscii, authAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";

const configPushExample = `// Control Plane saves new route to etcd:
PUT /v1/kv/gateway/routes/payment-service
{
  "path": "/api/v1/payments/*",
  "backend": "http://payment-service.internal:8080",
  "plugins": ["rate-limit", "jwt-auth"]
}

// All Gateway Data Plane nodes hold a long-polling watch on /gateway/routes/
// They receive the update instantly and reload their routing tables in RAM
// WITHOUT restarting the process (Zero downtime).`;

const commonApiErrors = buildApiErrorsForProblem("110-api-gateway");

export const content: ProblemContent = {
  slug: "110-api-gateway-kong",
  category: "infrastructure",
  difficulty: "hard",
  stars: 4,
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
              To achieve high throughput, gateways like Nginx (which Kong is based on) or Envoy do <strong>not</strong> use a thread-per-connection model (which would exhaust RAM). 
              Instead, they use an <strong>Event Loop</strong> (epoll/kqueue) with non-blocking I/O. A single thread can handle thousands of concurrent connections, dramatically reducing memory overhead and context-switching.
            </p>
          </section>

          <section>
            <h3>2. Dynamic Configuration (Control Plane) ⭐</h3>
            <p>
              If we have 50 gateway nodes, restarting them to update a routing rule drops active connections. 
              Instead, gateway nodes watch a highly available configuration store (like etcd, Consul, or ZooKeeper).
            </p>
            <CodeBlock language="json" code={configPushExample} />
          </section>

          <section>
            <h3>3. Distributed Rate Limiting</h3>
            <p>
              Rate limiting must be enforced globally across all gateway nodes. We use a centralized Redis cluster for this.
            </p>
            <AsciiDiagram diagram={rateLimiterAscii} />
            <p>
              <strong>Optimization (Local Caching)</strong>: Doing a Redis round-trip for <em>every</em> request adds latency. Gateways often use a two-tier approach: sync limits locally in RAM, and asynchronously flush counts to Redis every second.
            </p>
          </section>

          <section>
            <h3>4. Authentication (Stateless JWT)</h3>
            <p>
              Making a database call to the User Service to validate a session token for every request would overwhelm the User Service. 
              Instead, the gateway uses stateless JSON Web Tokens (JWT).
            </p>
            <AsciiDiagram diagram={authAscii} />
            <p>
              Because the JWT is cryptographically signed, the gateway can trust the claims (like <code>user_id</code> and <code>roles</code>) and safely inject them as HTTP headers (e.g., <code>X-User-Id</code>) for downstream microservices to consume.
            </p>
          </section>

          <section>
            <h3>5. Circuit Breaker Pattern</h3>
            <p>
              If the "Order Service" goes down, the gateway might queue up thousands of requests waiting for it to respond, eventually exhausting the gateway's own connection pool and causing a cascading failure.
            </p>
            <ul>
              <li>The Circuit Breaker tracks failure rates (e.g., 50% failures in 10 seconds).</li>
              <li>If the threshold is crossed, the circuit <strong>Opens</strong>. The gateway instantly rejects requests to the Order Service with <code>503 Service Unavailable</code> without even trying the network call.</li>
              <li>After a timeout, it shifts to <strong>Half-Open</strong>, allowing a few test requests through. If they succeed, it <strong>Closes</strong> the circuit.</li>
            </ul>
          </section>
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
              { "Failure Case": "Redis Rate Limiter Crash", "System Solution Design": "The Gateway must 'Fail Open'. If Redis is unreachable, allow the request through rather than taking down the entire API." },
              { "Failure Case": "Control Plane Crash", "System Solution Design": "Data Plane nodes cache their routing rules in memory. If the Control Plane goes down, traffic keeps flowing normally; we just can't add new routes." },
              { "Failure Case": "Backend Service Timeout", "System Solution Design": "Gateway enforces strict timeouts and can automatically retry idempotent requests (like GET) against a different healthy backend replica." },
            ]}
          />
        </div>
      ),
    },
  ],
};
