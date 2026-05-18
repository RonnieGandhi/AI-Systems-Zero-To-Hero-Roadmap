import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2 } from "./ascii";

export const title = "Network Protocols: HTTP, gRPC, WebSocket, DNS";
export const summary = "Protocol choice is never arbitrary — it encodes decisions about latency budget, consistency requirements, developer ergonomics, and operational complexity. W...";

const tableData_0 = [
  {
    "col_0": "Direction",
    "websocket": "Bidirectional",
    "sse": "Server → Client only"
  },
  {
    "col_0": "Transport",
    "websocket": "TCP upgrade",
    "sse": "HTTP long-poll"
  },
  {
    "col_0": "Reconnection",
    "websocket": "Manual",
    "sse": "Built-in (EventSource API)"
  },
  {
    "col_0": "Binary data",
    "websocket": "Yes",
    "sse": "No (text only; base64 encode if needed)"
  },
  {
    "col_0": "Browser API",
    "websocket": "\\`new WebSocket()\\`",
    "sse": "\\`new EventSource()\\`"
  }
];

const tableData_1 = [
  {
    "use": "**Geo-routing**",
    "problem": "Return different IPs based on user's DNS resolver location"
  },
  {
    "use": "**Failover**",
    "problem": "Switch traffic to backup region via DNS change (but TTL is your enemy)"
  },
  {
    "use": "**Load balancing**",
    "problem": "Round-robin DNS → cheap, but no health-check awareness"
  },
  {
    "use": "**Service discovery**",
    "problem": "\\`api.internal.service.consul\\` → dynamic IP resolution"
  },
  {
    "use": "**CDN routing**",
    "problem": "Users resolve to nearest PoP based on DNS"
  }
];

const tableData_2 = [
  {
    "trap": "\"Just use REST\"",
    "why_it_kills_you": "Shows no critical thinking about protocol trade-offs",
    "how_to_avoid": "Walk the decision tree; justify every protocol choice"
  },
  {
    "trap": "Using gRPC for public API",
    "why_it_kills_you": "Browser clients can't consume gRPC natively",
    "how_to_avoid": "Always mention the gRPC-Web gateway requirement"
  },
  {
    "trap": "WebSocket without connection management",
    "why_it_kills_you": "1M connections each holding 10 KB = 10 GB of server RAM",
    "how_to_avoid": "Mention connection limits, heartbeat, horizontal scale via pub/sub"
  },
  {
    "trap": "Ignoring DNS as an architectural component",
    "why_it_kills_you": "Missing the first hop of every user request",
    "how_to_avoid": "Discuss TTL, propagation delay, geo-routing at edge"
  },
  {
    "trap": "No idempotency discussion",
    "why_it_kills_you": "Retries over any protocol can cause duplicate operations",
    "how_to_avoid": "Mention idempotency keys for write operations"
  }
];

export const content: ConceptContent = {
  slug: "03-network-protocols-http-grpc-websocket-dns",
  title,
  summary,
  order: 3,
  sections: [
    {
      type: "section-1",
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>Protocol choice is never arbitrary — it encodes decisions about latency budget, consistency requirements, developer ergonomics, and operational complexity. When you say "use REST," an evaluator immediately checks: do you understand the overhead? When you say "use gRPC," they check: do you know the browser/API-gateway implications? The strongest candidates explain not just WHAT protocol they picked, but WHY it matches the traffic pattern.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <AsciiDiagram diagram={diagram1} />
          <h3>Deep Dive: HTTP/REST vs gRPC</h3>
          <h3>HTTP/REST</h3>
          <ul>
  <li><strong>Wire format</strong>: JSON (text-based, verbose)</li>
  <li><strong>Schema</strong>: Usually informal (OpenAPI optional)</li>
  <li><strong>Performance</strong>: Headers + JSON serialization overhead (easily 10× overhead vs binary)</li>
  <li><strong>Streaming</strong>: Chunked transfer (server); no native bidirectional streaming</li>
  <li><strong>Browser support</strong>: Native — no gateway needed</li>
  <li><strong>Caching</strong>: HTTP caching semantics built-in (ETag, Cache-Control, CDN-friendly)</li>
  <li><strong>Debugging</strong>: curl, Postman, browser devtools — trivial</li>
  <li><strong>When to use</strong>: Public APIs, browser clients, third-party integrations, any endpoint where caching matters</li>
</ul>
          <h3>gRPC</h3>
          <ul>
  <li><strong>Wire format</strong>: Protobuf (binary, compact)</li>
  <li><strong>Schema</strong>: \<code>.proto\</code> file (strongly typed, auto-generated stubs)</li>
  <li><strong>Performance</strong>: Binary encoding + HTTP/2 multiplexing {"\u2192"} 7–10× faster than JSON/REST</li>
  <li><strong>Streaming</strong>: Native support: unary, server-streaming, client-streaming, bidirectional</li>
  <li><strong>Browser support</strong>: Needs gRPC-Web proxy or Envoy {"\u2192"} additional infrastructure</li>
  <li><strong>Caching</strong>: Not natively cacheable at HTTP level; application-layer caching required</li>
  <li><strong>Debugging</strong>: Needs grpcurl or specialized tools; not curl-friendly</li>
  <li><strong>When to use</strong>: Internal microservices, high-throughput data pipelines, real-time streaming between services, mobile-to-server where bandwidth matters</li>
</ul>
          <h3>Combined Pattern (Most Real Systems)</h3>
          <AsciiDiagram diagram={diagram2} />
          <p>This gives you the best of both: browser-friendly public API + efficient internal communication.</p>
          <h3>WebSocket Deep Dive</h3>
          <h3>When WebSocket Beats Polling</h3>
          <p>WebSocket is a persistent TCP connection with a full-duplex upgrade from HTTP. Key properties:</p>
          <ul>
  <li><strong>Latency</strong>: Sub-millisecond push (polling is at minimum poll-interval stale)</li>
  <li><strong>Overhead</strong>: Single handshake; then ~2 bytes per frame header vs full HTTP request per poll</li>
  <li><strong>Connection count</strong>: Server must hold N open connections for N users {"\u2192"} non-trivial at 1M+ concurrent users</li>
  <li><strong>Backpressure</strong>: Server controls write rate; client's TCP window throttles when slow</li>
</ul>
          <h3>WebSocket at Scale Checklist</h3>
          <ol>
  <li>Load balancer must support WebSocket upgrade (not all L4/L7 LBs do)</li>
  <li>Connection draining during deploy: close with code 1001, let client reconnect</li>
  <li>Heartbeat/ping-pong: detect dead connections (TCP keepalive is not enough)</li>
  <li>Horizontal scaling: use pub/sub backbone (Redis/Kafka) for cross-server fan-out</li>
  <li>Auth: authenticate on upgrade request; pass token to backend</li>
</ol>
          <h3>WebSocket vs SSE (Server-Sent Events)</h3>
          <ContentTable headers={["","WebSocket","SSE"]} rows={tableData_0} />
          <h3>DNS as Infrastructure</h3>
          <p>DNS is the internet's service discovery layer. In system design, it matters because:</p>
          <ContentTable headers={["Use","Problem"]} rows={tableData_1} />
          <h3>DNS Gotchas in System Design</h3>
          <ul>
  <li><strong>TTL staleness</strong>: Even after you update DNS, clients cache old records for TTL seconds. Low TTL (30s) helps failover but increases DNS query volume.</li>
  <li><strong>Multi-level caching</strong>: OS, router, ISP all cache DNS. You cannot guarantee instant propagation.</li>
  <li><strong>DNS-based failover is slow</strong>: 5-minute DNS failover is optimistic. Real worst case can be hours.</li>
</ul>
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
  <li><strong>Chat</strong> (Problem 7): WebSocket for bidirectional messaging; protocol choice is THE core decision</li>
  <li><strong>Notification System</strong> (Problem 8): Push (SSE/WebSocket) vs pull (polling) decision</li>
  <li><strong>Google Docs</strong> (Problem 26): WebSocket for collaborative editing sync</li>
  <li><strong>Zoom</strong> (Problem 17 Batch 2): WebRTC + WebSocket for signaling; SFU media routing</li>
  <li><strong>YouTube</strong> (Problem 17): HTTP chunked upload for videos; DASH/HLS for streaming</li>
  <li><strong>CDN</strong> (Problem 18): DNS-based geo-routing to nearest PoP</li>
  <li><strong>Service Discovery</strong> (Problem 19 Batch 2): DNS vs Consul/etcd for service resolution</li>
  <li><strong>Load Balancer</strong> (Problem 31): L4 vs L7; WebSocket upgrade handling</li>
  <li><strong>API Rate Limiter</strong> (Problem 2): Where rate limiting lives (gateway level) and protocol implications</li>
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
  <li>REST {"\u2192"} public APIs, caching, browser clients, debuggability</li>
  <li>gRPC {"\u2192"} internal microservices, high throughput, strong contracts</li>
  <li>WebSocket {"\u2192"} real-time bidirectional, needs connection management and pub/sub backbone for scale</li>
  <li>SSE {"\u2192"} server-to-client push only, browser-native, simpler than WebSocket</li>
  <li>DNS {"\u2192"} service discovery, geo-routing, TTL is your failure-budget constraint</li>
  <li>Pattern: external REST via API Gateway {"\u2192"} internal gRPC</li>
  <li>Always mention idempotency when discussing retries over any protocol</li>
</ul>
        </div>
      ),
    },
  ],
};
