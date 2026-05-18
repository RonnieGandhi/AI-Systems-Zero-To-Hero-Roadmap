import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Proxy & Reverse Proxy Patterns";
export const summary = "Proxies coordinate edge traffic: Forward Proxies shield and govern client identities outbound, while Reverse Proxies mask, cache, and secure server fleets inbound.";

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
    "system": "Corporate Firewall",
    "proxy": "Squid (Forward Proxy)",
    "rationale": "Audits corporate employees egress internet traffic, blocking access to unauthorized blacklisted domains."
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
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">What:</span>
              <p className="text-sm mt-1">Intermediary network proxy servers that intercept client-server packets to execute security, caching, routing, or identity masking policies.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Primary purpose:</span>
              <p className="text-sm mt-1">Decoupling client applications from exact physical backend servers, enforcing centralized routing policies, and audit trails.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Usually used for:</span>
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
          <p className="text-sm text-muted mb-2">How should I think about this inside system architectures?</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🛡️ Forward Client Shield</span>
              <p className="text-xs mt-1">Forward Proxy sits between clients and the open internet, controlling outbound packets and caching resources locally.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🧱 Reverse Server Shield</span>
              <p className="text-xs mt-1">Reverse Proxy sits between clients and backend microservices, masking server identities and managing path-based API routes.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🔒 SSL Terminator</span>
              <p className="text-xs mt-1">Offload security by decrypting SSL handshakes at the edge reverse proxy, routing plain HTTP back to private application nodes.</p>
            </div>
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
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <span className="text-xs font-bold text-accent-2 font-mono">Needed When:</span>
              <p className="text-xs mt-1">Designing microservices mesh ingress boundaries, enforcing API gateway security, or monitoring corporate internet outbound ports.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <span className="text-xs font-bold text-accent font-mono">Avoids:</span>
              <p className="text-xs mt-1">Exposing internal server IP addresses to public attacks, duplicate SSL encryption handshakes, and uncoordinated path APIs.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <span className="text-xs font-bold text-blue-400 font-mono">Optimizes For:</span>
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
          <p className="text-sm">Forward proxies route outbound queries to the internet; Reverse proxies route inbound queries to private network zones:</p>
          <AsciiDiagram diagram={diagram1} />
        </div>
      )
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Forward vs Reverse Proxy Comparison</strong>: Evaluating structural positions:</li>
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
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🌩️ Gateway Single Point of Failure (SPOF)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A reverse proxy API gateway coordinates all inbound client network streams. If this node experiences OOM crash or CPU starvation, the entire system falls completely offline.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Deploy the reverse proxy fleet behind active Layer 4 load balancers (e.g. HAProxy/AWS NLB) that distribute connections across multiple active proxy nodes.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 The SSL Decryption Bottleneck</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Decrypting TLS keys requires massive CPU handshakes. A reverse proxy terminating SSL for 100,000 QPS can experience high latency spikes, choking downstream microservice routing.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Deploy dedicated hardware SSL accelerators, or split TLS decryption tasks across localized edge CDN gateway PoPs.</p>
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
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Load Balancing Algorithms</strong>: Steering proxy connections across node fleets.</li>
            <li><strong>CDN & Edge Delivery</strong>: Edge reverse proxy caches routing customer streams.</li>
            <li><strong>Network Protocols: HTTP, gRPC, WebSocket, DNS</strong>: Application layer protocol translation inside reverse proxies.</li>
          </ul>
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
        </div>
      )
    }
  ]
};
