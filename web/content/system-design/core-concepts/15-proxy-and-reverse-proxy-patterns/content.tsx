import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2, diagram3, diagram4, diagram5 } from "./ascii";

export const title = "Proxy, Reverse Proxy, and API Gateway Patterns";
export const summary = "Every production system has an edge tier. designing at scale requires analyzing: (1) Can you position TLS termination correctly? (2) Do you know what belongs...";

const tableData_0 = [
  {
    "capability": "TLS termination",
    "reverse_proxy__nginx": "Yes (core)",
    "api_gateway__kong": "Yes (core)"
  },
  {
    "capability": "Path-based routing",
    "reverse_proxy__nginx": "Yes (basic)",
    "api_gateway__kong": "Yes (rich, header/query/method-aware)"
  },
  {
    "capability": "Rate limiting",
    "reverse_proxy__nginx": "Yes (per-IP, basic)",
    "api_gateway__kong": "Yes (per-API, per-user, per-tenant, quota)"
  },
  {
    "capability": "Authentication",
    "reverse_proxy__nginx": "Basic (client cert)",
    "api_gateway__kong": "Full (JWT validation, OAuth, API key, mTLS)"
  },
  {
    "capability": "Request transformation",
    "reverse_proxy__nginx": "Limited (rewrites)",
    "api_gateway__kong": "Rich (header/body modification, JSON-to-XML)"
  },
  {
    "capability": "Response aggregation",
    "reverse_proxy__nginx": "No",
    "api_gateway__kong": "Yes (compose responses from multiple services)"
  },
  {
    "capability": "API version routing",
    "reverse_proxy__nginx": "Limited (path regex)",
    "api_gateway__kong": "Rich (version header, path version, content negotiation)"
  },
  {
    "capability": "Analytics / logging",
    "reverse_proxy__nginx": "Access logs",
    "api_gateway__kong": "API usage metrics, developer portal analytics"
  },
  {
    "capability": "Documentation",
    "reverse_proxy__nginx": "Manual",
    "api_gateway__kong": "Auto-generated from OpenAPI spec"
  },
  {
    "capability": "Caching",
    "reverse_proxy__nginx": "Yes (HTTP cache)",
    "api_gateway__kong": "Yes (API-aware, per-endpoint TTL)"
  },
  {
    "capability": "WebSocket support",
    "reverse_proxy__nginx": "Yes (proxy pass)",
    "api_gateway__kong": "Yes (gateway tunnels)"
  }
];

const tableData_1 = [
  {
    "strategy": "**URI path**",
    "how": "\\`/v1/orders\\`, \\`/v2/orders\\`",
    "pros": "Simplest; visible in logs",
    "cons": "URI forever tied to version"
  },
  {
    "strategy": "**Header**",
    "how": "\\`Accept-Version: v2\\`",
    "pros": "Clean URIs",
    "cons": "Harder to debug (not visible in access logs)"
  },
  {
    "strategy": "**Query param**",
    "how": "\\`/orders?version=2\\`",
    "pros": "Easy testing",
    "cons": "Ugly; pollutes URL"
  },
  {
    "strategy": "**Content negotiation**",
    "how": "\\`Accept: application/vnd.api+json;version=2\\`",
    "pros": "REST purist approach",
    "cons": "Complex, hard for API consumers"
  }
];

const tableData_2 = [
  {
    "trap": "Gateway with business logic",
    "why_it_kills_you": "Gateway becomes a bottleneck and deployment chokepoint",
    "how_to_avoid": "\"Gateway validates tokens and rate limits; all domain logic lives in services\""
  },
  {
    "trap": "No API versioning plan",
    "why_it_kills_you": "Breaking API changes = client crashes",
    "how_to_avoid": "\"Version via URI path; gateway routes to correct service version\""
  },
  {
    "trap": "Auth in every service",
    "why_it_kills_you": "Duplicated auth logic, inconsistent enforcement",
    "how_to_avoid": "\"Gateway validates JWT; service checks domain authorization\""
  },
  {
    "trap": "Gateway as SPOF",
    "why_it_kills_you": "Single gateway = single failure domain",
    "how_to_avoid": "\"Multiple gateway instances behind LB; stateless; health-checked\""
  },
  {
    "trap": "No fallback when gateway degrades",
    "why_it_kills_you": "Gateway down = entire system down even though individual services are healthy",
    "how_to_avoid": "Discuss: \"Direct-to-service failover? Or graceful degradation with cached routes?\""
  }
];

export const content: ConceptContent = {
  slug: "15-proxy-and-reverse-proxy-patterns",
  title,
  summary,
  order: 15,
  sections: [
    {
      type: "section-1",
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>Every production system has an edge tier. designing at scale requires analyzing: (1) Can you position TLS termination correctly? (2) Do you know what belongs at the gateway vs in services? (3) Can you avoid the "smart gateway, dumb services" anti-pattern? (4) How do you handle API versioning and tenant isolation? A candidate who puts auth logic in every service or business logic in the gateway has design problems.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <h3>Forward Proxy (Client-Side)</h3>
          <AsciiDiagram diagram={diagram1} />
          <ul>
  <li>Represents clients to external servers</li>
  <li>Use cases: corporate egress control, content filtering, caching, anonymity, VPN-like routing</li>
  <li>Example: Squid, corporate network proxy, VPN gateway</li>
  <li>in practical designs: rarely the focus unless designing a VPN/anonymity service</li>
</ul>
          <h3>Reverse Proxy (Server-Side Edge)</h3>
          <AsciiDiagram diagram={diagram2} />
          <ul>
  <li>Represents backend servers to clients</li>
  <li>Use cases: TLS termination, compression, static file serving, simple path-based routing, caching</li>
  <li>Example: Nginx, HAProxy, Envoy (as edge proxy)</li>
  <li>Key property: lightweight, fast, doesn't understand API semantics</li>
</ul>
          <h3>API Gateway (API-Facing Edge)</h3>
          <AsciiDiagram diagram={diagram3} />
          <ul>
  <li>API-aware routing and policy enforcement</li>
  <li>Use cases: auth enforcement, rate limiting, API versioning, request/response transformation, aggregation, tenant isolation</li>
  <li>Example: Kong, AWS API Gateway, Envoy (with control plane), Apigee</li>
  <li>Key property: understands API contracts, can transform requests/responses</li>
</ul>
          <h3>Comparison Table</h3>
          <ContentTable headers={["Capability","Reverse Proxy (Nginx)","API Gateway (Kong)"]} rows={tableData_0} />
          <h3>Where Should Things Live?</h3>
          <h3>At the API Gateway:</h3>
          <ul>
  <li><strong>Auth validation</strong> (validate JWT/OAuth token — but not business-level authorization)</li>
  <li><strong>Rate limiting / throttling</strong> (global rate limits; service-level limits augment)</li>
  <li><strong>TLS termination</strong></li>
  <li><strong>Request logging / audit trail</strong></li>
  <li><strong>API version routing</strong> (\<code>/v1/orders {"\u2192"} v1-service\</code>, \<code>/v2/orders {"\u2192"} v2-service\</code>)</li>
  <li><strong>Request validation</strong> (schema validation, required headers)</li>
  <li><strong>Tenant isolation</strong> (route based on \<code>X-Tenant-ID\</code> header)</li>
  <li><strong>Response compression</strong> (gzip/brotli)</li>
</ul>
          <h3>At the Individual Services:</h3>
          <ul>
  <li><strong>Business logic</strong> (pricing rules, inventory checks, fraud detection)</li>
  <li><strong>Domain authorization</strong> (\<code>user.can_access(order_id)\</code>) — the gateway can't know domain rules</li>
  <li><strong>Data validation</strong> (business rule validation: "amount must be &gt; 0")</li>
  <li><strong>Database transactions</strong> — gateway should NEVER access databases directly</li>
  <li><strong>Service-level circuit breakers</strong> (circuit breaker per downstream dependency)</li>
</ul>
          <h3>What Should NEVER Be in the Gateway:</h3>
          <ul>
  <li>Business logic (the "smart pipe" anti-pattern)</li>
  <li>Database connections (makes gateway stateful and fragile)</li>
  <li>Complex orchestrations (use a dedicated orchestrator or Saga coordinator)</li>
  <li>File processing, image manipulation, long-running tasks</li>
</ul>
          <h3>Common Patterns</h3>
          <h3>1. TLS Termination + Internal Re-encryption</h3>
          <AsciiDiagram diagram={diagram4} />
          <p>Termination at gateway: offloads TLS from services, enables WAF inspection.</p>
          <p>Internal mTLS: services authenticate to each other within the trusted network. Zero-trust principle.</p>
          <h3>2. API Versioning Strategies</h3>
          <ContentTable headers={["Strategy","How","Pros","Cons"]} rows={tableData_1} />
          <p><strong>Recommendation</strong>: URI path for simplicity (\<code>/v2/orders\</code>). Gateway routes to correct service version.</p>
          <h3>3. Canary / Blue-Green Deployment via Routing</h3>
          <CodeBlock language="text" code={"Gateway:\n  route: /api/orders\n    blue:  orders-v1  (weight: 90%)\n    canary: orders-v2 (weight: 10%, header: X-Canary: true)"} />
          <p>The gateway can split traffic by weight, header, or cookie. This enables safe rollout without DNS changes or client coordination.</p>
          <h3>4. Response Aggregation (BFF Pattern — Backend for Frontend)</h3>
          <AsciiDiagram diagram={diagram5} />
          <p>Gateway fetches from multiple services and composes a single response. Useful for mobile clients where reducing round-trips saves battery + latency. BUT: beware of gateway becoming a bottleneck; keep aggregation simple.</p>
          <h3>5. Global Rate Limiting at Gateway + Local Guardrails in Services</h3>
          <CodeBlock language="text" code={"Gateway: 1000 req/sec per user (global limit)\nService: 100 req/sec per user (local limit, protects DB)"} />
          <p>The gateway prevents a single user from overwhelming the entire system. The service-level limit protects the database (which may have lower capacity than the service layer).</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_2} />
        </div>
      ),
    },
    {
      type: "section-4",
      title: "3. Practical Real-World Implementations",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <ul>
  <li><strong>Rate Limiter</strong> (Problem 2): Implementation at gateway level (IP/user/API-key based)</li>
  <li><strong>Chat</strong> (Problem 7): WebSocket-aware reverse proxy with connection upgrades</li>
  <li><strong>Auth System</strong> (Problem 23 Batch 2): OAuth tokens validated at gateway</li>
  <li><strong>API Rate Limiter</strong> (Problem 2, same): Gateway is the enforcement point</li>
  <li><strong>Notification System</strong> (Problem 8): Push notifications via gateway routing</li>
  <li><strong>Microservices</strong> (Problem 30): Gateway as unified API boundary</li>
  <li><strong>CDN</strong> (Problem 18): Reverse proxy caching patterns at edge</li>
</ul>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Takeaways & Core Concepts Summary",
      icon: "⏱️",
      content: (
        <div className="stack-md">
          <ul>
  <li>Forward proxy = client-side (corporate egress); Reverse proxy = server-side (edge); API Gateway = API-aware (policy + routing)</li>
  <li>Gateway responsibilities: auth validation, rate limiting, TLS, version routing, request logging, compression</li>
  <li>Service responsibilities: business logic, domain authorization, data validation, DB transactions</li>
  <li>NEVER: business logic in gateway, DB access from gateway, complex orchestration in gateway</li>
  <li>Patterns: TLS termination + mTLS, URI versioning, canary weighting, BFF aggregation, global + local rate limits</li>
  <li>Gateway is stateless and horizontally scalable — deploy N instances behind an L4 load balancer</li>
</ul>
        </div>
      ),
    },
  ],
};
