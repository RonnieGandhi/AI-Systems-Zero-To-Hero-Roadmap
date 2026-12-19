import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "Load Balancing Algorithms";
export const summary = "Load balancers spread traffic across server pools at L4 (TCP) or L7 (HTTP). Algorithm choice and health checks matter especially for long-lived WebSocket connections.";

const tableDataAlgos = [
  {
    "algorithm": "Round Robin",
    "mechanic": "Steers requests sequentially down the server list.",
    "pros": "Zero CPU overhead and completely predictable.",
    "cons": "Ignores current server CPU load or request execution complexity."
  },
  {
    "algorithm": "Weighted Round Robin",
    "mechanic": "Each server gets a weight, so higher-capacity nodes receive proportionally more requests.",
    "pros": "Handles heterogeneous hardware (8-core vs 32-core instances).",
    "cons": "Static weights drift if load patterns change, and they require manual or autoscaler tuning."
  },
  {
    "algorithm": "Least Connections",
    "mechanic": "Steers requests to the server with the fewest active TCP sockets.",
    "pros": "Ideal for long-lived states (WebSockets, streaming channels).",
    "cons": "Requires tracking active states, adding small lookup overheads."
  },
  {
    "algorithm": "Power of Two Choices",
    "mechanic": "Pick two random servers, then route to the one with fewer active connections.",
    "pros": "Near-optimal load spread with O(1) state, and available in Envoy as its least-request policy.",
    "cons": "Slightly more randomness than global least-connections, and needs connection counters."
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
          <p className="text-sm mb-3">Once you have more than one app server, you need a load balancer, but the algorithm matters as much as the box. Round-robin is the default, while consistent hashing and least-connections solve sticky sessions and uneven load.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">Load balancers act as central gateways, routing incoming traffic streams across a fleet of backend servers to prevent hotspots and ensure high availability.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Preventing single-server exhaustion, providing failover routing, and maximizing overall system QPS capacity.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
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
          <p className="text-sm text-muted mb-2">L4 balances connections while L7 balances HTTP requests, so pick the layer that sees enough context to route correctly:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔗 Layer 4 Transport</p>
              <p className="text-xs mt-1">Low overhead routing. Looks only at IP addresses and TCP port numbers, forwarding raw packets to servers without opening them.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🧠 Layer 7 Smart Routing</p>
              <p className="text-xs mt-1">High intelligence. Decrypts HTTP/TLS traffic to steer requests dynamically based on URL paths (`/feed`), cookies, or headers.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🏥 Active Health Checks</p>
              <p className="text-xs mt-1">Continuously ping downstream nodes. Automatically eject crashed servers from the active routing pool within seconds.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Candidates draw an LB circle and stop. Say which layer (L4 vs L7), which algorithm, and whether you need sticky sessions. If WebSockets are involved, least-connections beats blind round-robin, and if connections must return to the same backend, use consistent hashing or a sticky cookie.</p>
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
          <p className="text-sm mb-2">Load balancers distribute traffic and hide backend failures, and the algorithm choice affects stickiness, fairness, and tail latency. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Your system scales beyond a single server instance, requiring horizontal pools of web hosts to handle QPS demand.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Single-point-of-failure outages, server CPU overloads, uneven user requests distribution, and network congestion.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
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
          <p className="text-sm">Walk the request path as interview steps. <strong>Step 1 (DNS and L4 entry):</strong> the client connects to a VIP, and the L4 LB forwards TCP to a healthy backend. <strong>Step 2 (L7 routing):</strong> the HTTP LB inspects the path and headers and routes to service pools. <strong>Step 3 (algorithm pick):</strong> round-robin for uniform servers, least-connections for long-lived requests, and consistent hash for cache affinity. <strong>Step 4 (health checks):</strong> evict unhealthy nodes, and state the interval and threshold. <strong>Step 5 (sticky sessions):</strong> use these only if state cannot move to Redis.</p>
          <AsciiDiagram diagram={diagram1} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Say L4 versus L7 and name your algorithm in one breath, such as "L7 round-robin for stateless REST, consistent hash for cache nodes." That signals you know the layer, not just the box.</p>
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
          <p className="text-sm mb-2">Algorithm choice depends on request length, statefulness, and hot-key distribution, so we compare:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Core Load Balancing Algorithms</strong>: Matching routing logic to workloads:</li>
          </ul>
          <ContentTable headers={["Routing Algorithm", "Steering Mechanic", "Primary Advantage", "Severe Drawback"]} rows={tableDataAlgos} />
          
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li>L4 sees TCP connections while L7 sees HTTP requests, so pick the layer that has enough context to route correctly:</li>
          </ul>
          <ContentTable headers={["Layer Profile", "Protocol Focus", "CPU / Latency Overhead", "Security Features"]} rows={tableDataLayers} />

          <p className="text-sm mt-4"><strong>Health check types:</strong> <em>TCP connect</em> (port open), <em>HTTP GET</em> (200 on <code>/health</code>), and <em>gRPC health</em> probes. Layer-7 checks catch app-level failures that TCP misses, so tune the interval and unhealthy threshold to avoid flapping during deploys.</p>
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Better distribution and failover cost complexity and potential hotspots, so we name both:</p>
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
          <p className="text-sm mb-2">Thundering herd on recovery, sticky-session traps, and health-check flapping are the usual risks, so we lead with these:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🌩️ Load Balancer SPOF</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> One load balancer in front of the fleet becomes a single point of failure, so if it dies, all traffic stops.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Active-passive LB pairs with VRRP virtual IP failover, or DNS anycast across multiple active entry points.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 WebSocket Load Imbalance</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Round robin spreads new connections evenly, but chat traffic concentrates on a subset of sockets, so some servers overload while others sit idle.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Use least-connections routing for persistent sockets and drain connections slowly during rolling deploys.</p>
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
          <p className="text-sm mb-2">These scenarios map to specific LB algorithms and layers:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>AWS ALB (L7)</strong>: Leveraged to route HTTP path queries dynamically, where `/api/v1/checkout` routes to payment fleets and `/static/logo.png` routes to a separate static-asset service (an ALB cannot target S3 directly, so static files usually go through a CDN instead).</li>
            <li><strong>NGINX Proxy (L7)</strong>: Deployed as a high-concurrency gateway handling TLS decryption, rate limiting, and sticky session cookies for downstream monolith pools.</li>
            <li><strong>HAProxy (L4/L7)</strong>: Configured at L4 to forward high-concurrency database queries directly across read replicas with very low per-connection overhead.</li>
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
          <p className="text-sm mb-2">Add a load balancer when multiple app instances serve the same API or WebSocket gateway:</p>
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
          <p className="text-sm">Load balancing connects to proxy architecture, hash-ring routing, and edge steering. The structural difference between a plain proxy, a reverse proxy, and a balancer is laid out in <Link prefetch={false} href="/system-design/core-concepts/15-proxy-and-reverse-proxy-patterns" className="content-internal-link">Proxy and Reverse Proxy Patterns</Link>. The technique that keeps sticky connections mapped to the same backend even as nodes scale up and down is <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent Hashing</Link>. And pushing that routing decision all the way out to geographic entry points is the job of <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">CDN and Edge Delivery</Link>.</p>
        </div>
      )
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>BGP Anycast Edge Steering</h3>
          <p className="text-sm">For massive global web entries, systems bypass local L7 load balancers at the entry-level by deploying **Anycast Routing** combined with **ECMP (Equal-Cost Multi-Path)** at the BGP edge routers layer:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>Multiple load balancer gateways in different datacenters advertise the exact same IP address to global routers using BGP.</li>
            <li>When a client sends TCP packets, global internet routers steer them geographically to the closest physical load balancer announcing that IP.</li>
            <li>If datacenter A goes offline, global routers automatically re-converge BGP routes to steer traffic to datacenter B, which keeps entryway downtime short, though BGP convergence is not instant.</li>
          </ol>
        </div>
      )
    }
  ]
};
