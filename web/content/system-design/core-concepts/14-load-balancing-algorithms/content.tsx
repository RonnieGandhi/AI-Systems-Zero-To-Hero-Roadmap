import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Load Balancing Algorithms";
export const summary = "Load balancers distribute traffic across server fleets to maximize throughput and ensure high availability, operating at either the L4 (network) or L7 (application) layers.";

const tableDataAlgos = [
  {
    "algorithm": "Round Robin",
    "mechanic": "Steers requests sequentially down the server list.",
    "pros": "Zero CPU overhead; completely predictable.",
    "cons": "Ignores current server CPU load or request execution complexity."
  },
  {
    "algorithm": "Least Connections",
    "mechanic": "Steers requests to the server with the fewest active TCP sockets.",
    "pros": "Ideal for long-lived states (WebSockets, streaming channels).",
    "cons": "Requires tracking active states, adding small lookup overheads."
  },
  {
    "algorithm": "IP / Source Hash",
    "mechanic": "Routes requests by client IP hash modulo active node count.",
    "pros": "Simple state persistence (sticky sessions) without central caches.",
    "cons": "Re-routing occurs if servers scale up/down (forces Consistent Hashing)."
  }
];

const tableDataLayers = [
  {
    "layer": "Layer 4 (L4) Transport",
    "protocol": "TCP / UDP packets routing.",
    "overhead": "Ultra-low (packets are routed immediately without reading HTTP bodies).",
    "security": "SSL decryption happens downstream at the application servers."
  },
  {
    "layer": "Layer 7 (L7) Application",
    "protocol": "HTTP / HTTP/2 / WebSocket headers parsing.",
    "overhead": "Moderate (requires full request decryption to read URL paths/headers).",
    "security": "Enables central SSL termination, header injection, and cookie sticky routing."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**L4 Latency Economy** (routes raw network packets at wire-speed without decrypting HTTP headers, maximizing throughput)",
    "cost": "**No Content-Aware Routing** (unable to route requests by URL path, query params, or client cookie types)"
  },
  {
    "benefit": "**L7 Smart Routing** (easily direct `/users` to the user service fleet, terminate SSL centrally, and enforce rate limits)",
    "cost": "**High CPU Overhead** (decrypting TLS keys and inspecting HTTP bodies requires significant compute power)"
  }
];

export const content: ConceptContent = {
  slug: "14-load-balancing-algorithms",
  title,
  summary,
  order: 14,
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
              <p className="text-sm mt-1">Load balancers act as central gateways, routing incoming traffic streams across a fleet of backend servers to prevent hotspots and ensure high availability.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Primary purpose:</span>
              <p className="text-sm mt-1">Preventing single-server exhaustion, providing failover routing, and maximizing overall system QPS capacity.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Usually used for:</span>
              <p className="text-sm mt-1">Stateless web server pools, API gateways, reverse proxies, and microservices internal meshes.</p>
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
              <span className="text-xs font-bold text-accent-2 font-mono">🔗 Layer 4 Transport</span>
              <p className="text-xs mt-1">Low overhead routing. Looks only at IP addresses and TCP port numbers, forwarding raw packets to servers without opening them.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🧠 Layer 7 Smart Routing</span>
              <p className="text-xs mt-1">High intelligence. Decrypts HTTP/TLS traffic to steer requests dynamically based on URL paths (`/feed`), cookies, or headers.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🏥 Active Health Checks</span>
              <p className="text-xs mt-1">Continuously ping downstream nodes. Automatically eject crashed servers from the active routing pool within seconds.</p>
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
              <p className="text-xs mt-1">Your system scales beyond a single server instance, requiring horizontal pools of web hosts to handle QPS demand.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <span className="text-xs font-bold text-accent font-mono">Avoids:</span>
              <p className="text-xs mt-1">Single-point-of-failure outages, server CPU overloads, uneven user requests distribution, and network congestion.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <span className="text-xs font-bold text-blue-400 font-mono">Optimizes For:</span>
              <p className="text-xs mt-1">Request latency distributions, horizontal system scale boundaries, cluster resiliency, and network resource utilizations.</p>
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
          <p className="text-sm">Layer 4 load balancers route packets directly at the network layer, while Layer 7 decrypts traffic to enable application routing:</p>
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
            <li><strong>Core Load Balancing Algorithms</strong>: Matching routing logic to workloads:</li>
          </ul>
          <ContentTable headers={["Routing Algorithm", "Steering Mechanic", "Primary Advantage", "Severe Drawback"]} rows={tableDataAlgos} />
          
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>L4 vs L7 Operational Layers Matrix</strong>: Structuring the gateway layer:</li>
          </ul>
          <ContentTable headers={["Layer Profile", "Protocol Focus", "CPU / Latency Overhead", "Security Features"]} rows={tableDataLayers} />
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
            <span className="text-sm font-bold text-accent">🌩️ The Load Balancer Single Point of Failure (SPOF)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Slapping a single load balancer in front of your server fleet creates a massive SPOF. If that LB node crashes, the entire system goes offline immediately.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Deploy active-passive load balancer pairs using **VRRP (Virtual Router Redundancy Protocol)** to handle virtual IP failover, or use DNS **Anycast** to distribute queries across multiple active LB entry points globally.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 The WebSocket Sticky Socket Meltdown</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Standard Round Robin fails under persistent connection protocols (WebSockets). If 10,000 clients connect concurrently, and the LB routes them uniformly, but 90% of active chat traffic occurs on only 10% of those sockets, specific servers experience massive resource exhaustion.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Route WebSocket connections using **Least Connections** routing, and implement slow application heartbeat drains during rolling server deployments.</p>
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
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>AWS ALB (L7)</strong>: Leveraged to route HTTP path queries dynamically (e.g. `/api/v1/checkout` routes to payment fleets; `/static/logo.png` routes directly to S3 cache buckets).</li>
            <li><strong>NGINX Proxy (L7)</strong>: Deployed as a high-concurrency gateway handling TLS decryption, rate limiting, and sticky session cookies for downstream monolith pools.</li>
            <li><strong>HAProxy (L4/L7)</strong>: Configured at L4 to forward high-concurrency database queries directly across read replicas with sub-microsecond overheads.</li>
          </ul>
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
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Load Balancing When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are designing any horizontally scaled system architecture with more than one server node.</li>
              <li>You need to decouple client applications from exact physical backend server IP addresses.</li>
              <li>You face high SSL/TLS handshake decryption overheads that must be terminated at a central infrastructure tier.</li>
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
            <li><strong>Proxy & Reverse Proxy Patterns</strong>: The structural differences between proxies and balancers.</li>
            <li><strong>Consistent Hashing</strong>: Mapping sticky connections dynamically onto scaling rings.</li>
            <li><strong>CDN & Edge Delivery</strong>: Distributing cache and routing edge gateways globally.</li>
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
          <h3>DNS Anycast Edge Steering</h3>
          <p className="text-sm">For massive global web entries, systems bypass local L7 load balancers at the entry-level by deploying **Anycast Routing** combined with **ECMP (Equal-Cost Multi-Path)** at the BGP edge routers layer:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>Multiple load balancer gateways in different datacenters advertise the exact same IP address to global routers using BGP.</li>
            <li>When a client sends TCP packets, global internet routers steer them geographically to the closest physical load balancer announcing that IP.</li>
            <li>If datacenter A goes offline, global routers automatically re-converge BGP routes to steer traffic to datacenter B, guaranteeing near-zero entryway downtime.</li>
          </ol>
        </div>
      )
    }
  ]
};
