import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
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
          <p className="text-sm mb-3">Proxies sit between clients and your services, handling TLS termination, routing, rate limiting, and auth. We distinguish forward proxies (client-side) from reverse proxies (server-side gateway).</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">Intermediary network proxy servers that intercept client-server packets to execute security, caching, routing, or identity masking policies.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Decoupling client applications from exact physical backend servers, enforcing centralized routing policies, and audit trails.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">API Gateways, corporate firewalls, reverse proxy caches, and TLS encrypt/decrypt terminators.</p>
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
          <p className="text-sm text-muted mb-2">A forward proxy sits with the client, while a reverse proxy sits with your servers. It is the same intermediary idea in opposite directions:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🛡️ Forward Client Shield (rare in HLD)</p>
              <p className="text-xs mt-1">Sits between clients and the open internet for egress filtering. Mention it briefly, since most interview designs focus on reverse proxies at the server edge.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🧱 Reverse Server Shield</p>
              <p className="text-xs mt-1">Reverse Proxy sits between clients and backend microservices, masking server identities and managing path-based API routes.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔒 SSL Terminator</p>
              <p className="text-xs mt-1">Offload security by decrypting SSL handshakes at the edge reverse proxy, routing plain HTTP back to private application nodes.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">In interviews, "API gateway" and "reverse proxy" often overlap. Clarify what the gateway owns: routing, auth, rate limits, request transformation. Don't put business logic in the proxy unless you explain why.</p>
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
          <p className="text-sm mb-2">Proxies terminate TLS, route traffic, and enforce policy at the edge, before requests hit your services. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Designing microservices mesh ingress boundaries, enforcing API gateway security, or monitoring corporate internet outbound ports.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Exposing internal server IP addresses to public attacks, duplicate SSL encryption handshakes, and uncoordinated path APIs.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">System edge security, payload routing speed, SSL handshake CPU offloading, and transaction logging.</p>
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
          <p className="text-sm">Walk reverse-proxy flow as interview steps. <strong>Step 1 (client TLS):</strong> HTTPS terminates at the proxy (nginx, Envoy, API gateway). <strong>Step 2 (auth and rate limit):</strong> validate the JWT, apply WAF rules, and throttle abusive clients. <strong>Step 3 (route):</strong> path-based routing to internal service pools. <strong>Step 4 (protocol translate):</strong> public REST to internal gRPC if needed. <strong>Step 5 (observability):</strong> inject trace headers before the upstream hop.</p>
          <AsciiDiagram diagram={diagram1} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Draw one gateway box that terminates TLS and routes /v1/users to the user service, because interviewers want to see where auth and rate limiting live, not scattered across every microservice.</p>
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
          <p className="text-sm mb-2">Forward versus reverse proxy, and sidecar versus centralized gateway, are the role comparisons we make here:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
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
          <p className="text-sm mb-2">Centralized policy enforcement trades latency and single-point complexity for security, so we state both:</p>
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
          <p className="text-sm mb-2">The proxy as a bottleneck, misconfigured timeouts, and SSL termination CPU are the usual failure modes, so we name mitigations:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🌩️ Gateway SPOF</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A single reverse proxy or API gateway fronts all inbound traffic, so OOM or CPU saturation on that tier drops every client connection.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Run a pool of proxy nodes behind an L4 load balancer (HAProxy, AWS NLB).</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 TLS Termination CPU</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> TLS handshakes at the gateway cost CPU (the bulk encryption of established connections is comparatively cheap), and at very high new-connection rates the proxy tier can become the latency bottleneck.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Hardware SSL offload, or terminate TLS at CDN edge PoPs closer to users.</p>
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
          <p className="text-sm mb-2">API gateways and service meshes are where proxy patterns appear in interviews:</p>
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
          <p className="text-sm mb-2">Add a reverse proxy when TLS termination, routing, or auth must happen before app logic:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Proxies When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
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
          <p className="text-sm">Proxies sit in front of load balancers, CDN origins, and service meshes. Once a proxy decides which backend to hit, the algorithm it uses to spread connections across the fleet is covered in <Link prefetch={false} href="/system-design/core-concepts/14-load-balancing-algorithms" className="content-internal-link">Load Balancing Algorithms</Link>. The same reverse-proxy pattern, pushed out to geographic edge PoPs that also cache content, is <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">CDN and Edge Delivery</Link>. And the application-layer translation a gateway performs, such as turning public REST into internal gRPC, draws directly on <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">Network Protocols: HTTP, gRPC, WebSocket, DNS</Link>.</p>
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
          <p className="text-sm">When deploying a reverse proxy API Gateway, systems select between two security patterns:</p>
          
          <h4>1. TLS Termination (Offloading)</h4>
          <p className="text-xs text-muted mb-2">The client establishes a TLS connection to the reverse proxy. The proxy decrypts the packets, inspects the HTTP headers, and forwards *unencrypted* plain HTTP traffic to private backend servers inside the secure VPC.</p>
          <p className="text-xs font-semibold mb-2">**Advantage**: Minimal CPU load on internal application servers, simple header lookups.</p>

          <h4>2. TLS Bridging (End-to-End Encryption)</h4>
          <p className="text-xs text-muted mb-2">The reverse proxy decrypts client packets, inspects them, and immediately *re-encrypts* them to establish a secondary TLS connection to the backend server nodes (using internal CA certificates).</p>
          <p className="text-xs font-semibold">**Advantage**: Zero plaintext leakage, strict corporate compliance (e.g. PCI-DSS), preventing packet interception on internal service networks.</p>

          <h3>API Gateway Responsibilities (Beyond TLS)</h3>
          <p className="text-sm">In microservice interviews, &quot;reverse proxy&quot; often means a full <strong>API gateway</strong> such as Kong, Envoy, AWS API Gateway, or NGINX with plugins. Core duties beyond TLS termination:</p>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>Authentication and authorization</strong>: Validate JWT or OAuth tokens once at the edge, then forward trusted identity headers to internal services.</li>
            <li><strong>Rate limiting and quotas</strong>: Per API key, per IP, and per tenant, returning 429 with Retry-After before traffic hits fragile backends.</li>
            <li><strong>Request routing and versioning</strong>: Route <code>/v1/*</code> to the legacy cluster and <code>/v2/*</code> to the new deployment, with A/B traffic splits by header or percentage.</li>
            <li><strong>Protocol translation</strong>: Terminate public REST or JSON and fan in to internal gRPC, since browsers cannot speak gRPC natively without gRPC-Web.</li>
            <li><strong>Observability injection</strong>: Attach trace IDs, emit access logs, and aggregate latency metrics at the edge.</li>
          </ul>
          <p className="text-sm">Keep business logic out of the gateway, because it should enforce cross-cutting policies rather than implement domain rules. See <Link prefetch={false} href="/system-design/core-concepts/32-api-contract-and-integration-design" className="content-internal-link">API Contract and Integration Design</Link> for the error and versioning conventions the gateway exposes.</p>
        </div>
      )
    }
  ]
};
