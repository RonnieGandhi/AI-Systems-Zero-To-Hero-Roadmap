import type { ConceptContent } from "@/content/content-types";
import { ContentTable, FlowList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "Proxy & Reverse Proxy Patterns";
export const summary = "Forward proxies control outbound client traffic, while reverse proxies sit in front of your servers to terminate TLS, route paths, and enforce rate limits at the edge.";

const tableDataComparison = [
  {
    "dimension": "Primary Target",
    "forward": "Shields and governs **Clients** (corporate workers, browsers).",
    "reverse": "Shields and coordinates **Servers** (web instances, microservices)."
  },
  {
    "dimension": "IP Visibility",
    "forward": "Masks client IPs from public destination websites.",
    "reverse": "Masks backend database/server IPs from incoming clients."
  },
  {
    "dimension": "Common Use Cases",
    "forward": "Content filtering, corporate outbound logs auditing, cache proxy.",
    "reverse": "SSL termination, API gateway path routing, rate limiting, DDoS shield."
  }
];

const tableUsage = [
  {
    "system": "Netflix Streaming API Gateway",
    "proxy": "Zuul / Envoy (Reverse Proxy)",
    "rationale": "Authenticates user keys, decrypts SSL, routes video queries by URL path, and implements fallback rate limits."
  },
  {
    "system": "Kubernetes Ingress",
    "proxy": "NGINX / Envoy (Reverse Proxy)",
    "rationale": "Terminates TLS at the cluster edge, routes by hostname and path to pod services, and enforces auth middleware."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Edge Isolation** (shields private VPC networks from direct client exposures, shielding against DDoS and direct port scans)",
    "cost": "**Operational Gateway Latency** (adding another network proxy hop introduces small packet routing latencies)"
  },
  {
    "benefit": "**Central Security Control** (terminate SSL/TLS keys centrally at the gateway, avoiding CPU handshakes on app nodes)",
    "cost": "**Single Point of Failure** (gateway crash cuts off all client connections, requiring active replica LB pairs)"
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
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p className="mb-3">Proxies sit between clients and your services, handling TLS termination, routing, rate limiting, and auth. We distinguish forward proxies (client-side) from reverse proxies (server-side gateway).</p>
          <div className="-col gap-3">
            <div>
              <p className="font-bold concept-subsection">What:</p>
              <p className="concept-subsection">Intermediary network proxy servers that intercept client-server packets to execute security, caching, routing, or identity masking policies.</p>
            </div>
            <div>
              <p className="font-bold concept-subsection">Purpose:</p>
              <p className="concept-subsection">Decoupling client applications from exact physical backend servers, enforcing centralized routing policies, and audit trails.</p>
            </div>
            <div>
              <p className="font-bold concept-subsection">Common uses:</p>
              <p className="concept-subsection">API Gateways, corporate firewalls, reverse proxy caches, and TLS encrypt/decrypt terminators.</p>
            </div>
          </div>
        </div>
      )
    },
    {
      type: "section-2",
      title: "2. Core Mental Model",
      icon: "🧠",
      content: (
        <div className="stack-md">
          <p className="mb-2">A forward proxy sits with the client, while a reverse proxy sits with your servers. It is the same intermediary idea in opposite directions:</p>
          <div >
            <div >
              <p className="font-bold concept-subsection">🛡️ Forward Client Shield (rare in HLD)</p>
              <p className="concept-subsection">Sits between clients and the open internet for egress filtering. Mention it briefly, since most interview designs focus on reverse proxies at the server edge.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">🧱 Reverse Server Shield</p>
              <p className="concept-subsection">Reverse Proxy sits between clients and backend microservices, masking server identities and managing path-based API routes.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">🔒 SSL Terminator</p>
              <p className="concept-subsection">Offload security by decrypting SSL handshakes at the edge reverse proxy, routing plain HTTP back to private application nodes.</p>
            </div>
          </div>
          <div className="concept-subsection">
            <p className="font-bold">Practical guidance</p>
            <p className="concept-subsection">In interviews, &ldquo;API gateway&rdquo; and &ldquo;reverse proxy&rdquo; often overlap. Clarify what the gateway owns: routing, auth, rate limits, request transformation. Don&apos;t put business logic in the proxy unless you explain why.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-3",
      title: "3. Why It Matters in HLD",
      icon: "🎯",
      content: (
        <div className="stack-md">
          <p className="mb-2">Proxies terminate TLS, route traffic, and enforce policy at the edge, before requests hit your services. Consider three factors:</p>
          <div >
            <div >
              <p className="font-bold concept-subsection">Use when:</p>
              <p className="concept-subsection">Designing microservices mesh ingress boundaries, enforcing API gateway security, or monitoring corporate internet outbound ports.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">Avoids:</p>
              <p className="concept-subsection">Exposing internal server IP addresses to public attacks, duplicate SSL encryption handshakes, and uncoordinated path APIs.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">Optimizes for:</p>
              <p className="concept-subsection">System edge security, payload routing speed, SSL handshake CPU offloading, and transaction logging.</p>
            </div>
          </div>
        </div>
      )
    },
    {
      type: "section-4",
      title: "4. Architecture & Data Flow",
      icon: "🗺️",
      content: (
        <div className="stack-md">
          <p>A reverse proxy applies edge policies before forwarding each request upstream.</p>
          <FlowList
            items={[
              { title: "Client TLS.", children: "HTTPS terminates at the proxy (nginx, Envoy, API gateway)." },
              { title: "Auth and rate limit.", children: "Validate the JWT, apply WAF rules, and throttle abusive clients." },
              { title: "Route.", children: "Path-based routing to internal service pools." },
              { title: "Protocol translate.", children: "Public REST to internal gRPC if needed." },
              { title: "Observability.", children: "Inject trace headers before the upstream hop." },
            ]}
          />
          <AsciiDiagram diagram={diagram1} />
        
          <div className="concept-subsection">
            <p className="font-bold">Practical guidance</p>
            <p className="concept-subsection">Draw one gateway box that terminates TLS and routes /v1/users to the user service, because interviewers want to see where auth and rate limiting live, not scattered across every microservice.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <p className="mb-2">Forward vs reverse proxy, and sidecar vs centralized gateway, are the role comparisons we make here:</p>
          <ul className="list-disc pl-4 space-y-1">
            <li>Forward proxies govern client egress while reverse proxies protect server ingress, and most HLD discussions focus on the latter:</li>
          </ul>
          <ContentTable headers={["Dimension", "Forward Proxy (Client Shield)", "Reverse Proxy (Server Shield)"]} rows={tableDataComparison} />
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="mb-2">Centralized policy enforcement trades latency and single-point complexity for security, so each choice has a cost:</p>
          <ContentTable headers={["Benefit", "Cost"]} rows={tableTradeoffs} />
        </div>
      )
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <p className="mb-2">The proxy as a bottleneck, misconfigured timeouts, and SSL termination CPU are the usual failure modes, so we name mitigations:</p>
          <div >
            <span className="font-bold text-accent">🌩️ Gateway SPOF</span>
            <p className="concept-subsection mb-2"><strong>Problem:</strong> A single reverse proxy or API gateway fronts all inbound traffic, so OOM or CPU saturation on that tier drops every client connection.</p>
            <p ><strong>Mitigation:</strong> Run a pool of proxy nodes behind an L4 load balancer (HAProxy, AWS NLB).</p>
          </div>

          <div >
            <span className="font-bold text-accent">🐢 TLS Termination CPU</span>
            <p className="concept-subsection mb-2"><strong>Problem:</strong> TLS handshakes at the gateway cost CPU (the bulk encryption of established connections is comparatively cheap), and at very high new-connection rates the proxy tier can become the latency bottleneck.</p>
            <p ><strong>Mitigation:</strong> Hardware SSL offload, or terminate TLS at CDN edge PoPs closer to users.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-8",
      title: "8. Common HLD Usage",
      icon: "💼",
      content: (
        <div className="stack-md">
          <p className="mb-2">API gateways and service meshes are where proxy patterns appear in interviews:</p>
          <ContentTable headers={["Production System", "Proxy Topology Type", "Architectural Rationale"]} rows={tableUsage} />
        </div>
      )
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="mb-2">Add a reverse proxy when TLS termination, routing, or auth must happen before app logic:</p>
          <div >
            <span className="font-bold text-accent-2 block mb-2">🎯 Think Proxies When:</span>
            <ul className="list-disc pl-4 space-y-1">
              <li>You need to build a secure ingress boundary (API Gateway) terminating SSL, managing authorization tokens, and rate-limiting user requests.</li>
              <li>You must mask internal server networks or private VPC IP addresses from public client exposures.</li>
              <li>You want to execute path-based routing (e.g. route requests by URL subdirectory paths to isolated backend fleets).</li>
            </ul>
          </div>
        </div>
      )
    },
    {
      type: "section-10",
      title: "10. Related Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p >Proxies sit in front of load balancers, CDN origins, and service meshes. Once a proxy decides which backend to hit, the algorithm it uses to spread connections across the fleet is covered in <Link prefetch={false} href="/system-design/core-concepts/14-load-balancing-algorithms" className="content-internal-link">Load Balancing Algorithms</Link>. The same reverse-proxy pattern, pushed out to geographic edge PoPs that also cache content, is <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">CDN and Edge Delivery</Link>. And the application-layer translation a gateway performs, such as turning public REST into internal gRPC, draws directly on <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">Network Protocols: HTTP, gRPC, WebSocket, DNS</Link>.</p>
        </div>
      )
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>Gateway Ingress Security: TLS Bridging vs TLS Termination</h3>
          <p >When deploying a reverse proxy API Gateway, systems select between two security patterns:</p>
          
          <h4>1. TLS Termination (Offloading)</h4>
          <p className="mb-2">The client establishes a TLS connection to the reverse proxy. The proxy decrypts the packets, inspects the HTTP headers, and forwards <em>unencrypted</em> plain HTTP traffic to private backend servers inside the secure VPC.</p>
          <p className="font-semibold mb-2"><strong>Advantage</strong>: Minimal CPU load on internal application servers, simple header lookups.</p>

          <h4>2. TLS Bridging (End-to-End Encryption)</h4>
          <p className="mb-2">The reverse proxy decrypts client packets, inspects them, and immediately <em>re-encrypts</em> them to establish a secondary TLS connection to the backend server nodes (using internal CA certificates).</p>
          <p className="font-semibold"><strong>Advantage</strong>: Zero plaintext leakage, strict corporate compliance (e.g. PCI-DSS), preventing packet interception on internal service networks.</p>

          <h3>API Gateway Responsibilities (Beyond TLS)</h3>
          <p >In microservice interviews, &quot;reverse proxy&quot; often means a full <strong>API gateway</strong> such as Kong, Envoy, AWS API Gateway, or NGINX with plugins. Core duties beyond TLS termination:</p>
          <ul className="list-disc pl-4 space-y-1">
            <li><strong>Authentication and authorization</strong>: Validate JWT or OAuth tokens once at the edge, then forward trusted identity headers to internal services.</li>
            <li><strong>Rate limiting and quotas</strong>: Per API key, per IP, and per tenant, returning 429 with Retry-After before traffic hits fragile backends.</li>
            <li><strong>Request routing and versioning</strong>: Route <code>/v1/*</code> to the legacy cluster and <code>/v2/*</code> to the new deployment, with A/B traffic splits by header or percentage.</li>
            <li><strong>Protocol translation</strong>: Terminate public REST or JSON and fan in to internal gRPC, since browsers cannot speak gRPC natively without gRPC-Web.</li>
            <li><strong>Observability injection</strong>: Attach trace IDs, emit access logs, and aggregate latency metrics at the edge.</li>
          </ul>
          <p >Keep business logic out of the gateway, because it should enforce cross-cutting policies rather than implement domain rules. See <Link prefetch={false} href="/system-design/core-concepts/32-api-contract-and-integration-design" className="content-internal-link">API Contract and Integration Design</Link> for the error and versioning conventions the gateway exposes.</p>
        </div>
      )
    }
  ]
};
