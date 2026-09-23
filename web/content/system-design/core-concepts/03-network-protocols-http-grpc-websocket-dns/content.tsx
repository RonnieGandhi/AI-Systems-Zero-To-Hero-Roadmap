import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2 } from "./ascii";

export const title = "Network Protocols: HTTP, gRPC, WebSocket, DNS";
export const summary = "Your protocol choice locks in latency, connection model, and client compatibility — HTTP for public APIs, gRPC inside the VPC, WebSocket or SSE when the server must push.";

const tableSseVsWebsocket = [
  {
    "dimension": "Direction",
    "websocket": "Bidirectional (Full-duplex)",
    "sse": "Server → Client only"
  },
  {
    "dimension": "Transport Protocol",
    "websocket": "TCP persistent (HTTP Upgrade)",
    "sse": "Standard HTTP (Long-lived stream)"
  },
  {
    "dimension": "Client Reconnection",
    "websocket": "Manual client logic",
    "sse": "Built-in (EventSource auto-retry)"
  },
  {
    "dimension": "Data Serialization",
    "websocket": "Binary or Text (JSON)",
    "sse": "UTF-8 Text only (needs Base64 for binary)"
  }
];

const tableDnsUse = [
  {
    "use": "**Public REST API**",
    "problem": "HTTP/JSON at the edge for browser and third-party clients; cache GETs at CDN"
  },
  {
    "use": "**Internal gRPC mesh**",
    "problem": "Binary Protobuf RPC between services inside the VPC for low-latency typed contracts"
  },
  {
    "use": "**Live push (WebSocket / SSE)**",
    "problem": "Persistent channels for chat, live scores, or streaming AI tokens without polling overhead"
  },
  {
    "use": "**Geo-routing (DNS)**",
    "problem": "Return different IPs based on the client's physical DNS resolver location"
  },
  {
    "use": "**Disaster Failover (DNS)**",
    "problem": "Reroute user traffic to a backup region (restricted by client TTL caching delays)"
  }
];

const tableTradeoffs = [
  {
    "benefit": "**gRPC Binary Serialization** (Protocol Buffers over durable HTTP/2 streams reduce payload size by up to 90%)",
    "cost": "**No Native Browser Access** (requires Envoy or gRPC-Web gateway proxy integration)"
  },
  {
    "benefit": "**WebSocket Persistent Push** (sub-millisecond full-duplex delivery without client polling overhead)",
    "cost": "**Memory-Heavy State** (holding 1M open TCP sockets consumes gigabytes of server RAM)"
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
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-3">Every design interview eventually asks which protocol sits on the wire. We pick HTTP, gRPC, WebSocket, or SSE based on who the client is, how long the connection lives, and whether the browser has to speak it natively.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">Application-layer protocols (HTTP, gRPC, WebSocket) plus DNS for naming and routing — each encodes different latency, connection, and client constraints.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Match the transport to payload size, connection lifetime, and who needs to speak the protocol (browser vs internal service).</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Microservice RPC, real-time push platforms, and public geo-located traffic routing.</p>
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
          <p className="text-sm text-muted mb-2">We pick the wire protocol from who talks to whom and how long the connection stays open:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🌐 Public HTTP Edge Gateway</p>
              <p className="text-xs mt-1">Serve REST/JSON at the public API boundary to maximize public firewall compliance, client ease-of-use, and CDN caching compatibility.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">⚡ Internal gRPC Microservices</p>
              <p className="text-xs mt-1">Use gRPC (HTTP/2 binary streams) inside your private VPC network to maximize microservices performance and enforce strict type contracts.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔌 Persistent Bidirectional Push</p>
              <p className="text-xs mt-1">Avoid heavy client HTTP polling loop overhead by establishing durable, stateful TCP WebSocket channels for instant push events.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Candidates often say &quot;we&apos;ll use WebSockets&quot; for any real-time feature. Ask yourself first: is the traffic bidirectional? Do you need browser support without extra libraries? SSE plus HTTP polling covers a surprising amount — reserve WebSockets for chat, gaming, or collaborative editing.</p>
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
          <p className="text-sm mb-2">Wire protocol choice shapes latency, caching, and operational complexity before we pick databases. We frame the decision around three constraints:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Designing microservices RPC meshes, low-latency mobile endpoints, push notifications, or geo-located entry endpoints.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">High client HTTP polling spikes, payload parsing CPU overhead, connection handshake renegotiation latencies, and DNS staleness.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Payload bandwidth economy, connection handshake speeds, service contract safety, and geo-located entry path latency.</p>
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
          <p className="text-sm">Walk the diagram as a request lifecycle you narrate step by step. <strong>Step 1 — DNS:</strong> client resolves a geo-routed or Anycast name to the nearest edge PoP. <strong>Step 2 — Edge entry:</strong> HTTP/REST or WebSocket hits the API gateway; static assets may short-circuit at CDN. <strong>Step 3 — Internal hop:</strong> gateway translates to gRPC over HTTP/2 inside the VPC for typed, multiplexed service calls. <strong>Step 4 — Push path:</strong> if the product needs live updates, show where the persistent WebSocket or SSE channel branches off. Use the decision tree below when the interviewer asks why not polling.</p>
          <AsciiDiagram diagram={diagram2} />
          
          <h3>Protocol Decision Tree</h3>
          <p className="text-sm">Systematically analyze connection dynamics to pick the correct application protocol:</p>
          <AsciiDiagram diagram={diagram1} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Draw HTTP at the public edge and gRPC inside the mesh — that single sentence signals senior judgment. Reserve WebSockets for bidirectional workloads; SSE plus polling covers more than candidates expect.</p>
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
          <p className="text-sm mb-2">After the boxes are drawn, we anchor the discussion in protocol characteristics — each row is a talking point:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>HTTP/REST</strong>: Stateless text format (JSON), native browser integration, robust CDN edge caching compatibility.</li>
            <li><strong>gRPC (HTTP/2)</strong>: Strongly-typed binary Protobuf contracts, full unary/bi-directional streaming support, and connection multiplexing.</li>
            <li>WebSocket and SSE both push from server to client — choose based on direction and browser constraints:</li>
          </ul>
          <ContentTable headers={["Dimension", "WebSocket", "SSE"]} rows={tableSseVsWebsocket} />
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Every protocol trades simplicity for performance. We articulate the price before committing:</p>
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
          <p className="text-sm mb-2">Connection-heavy designs fail in predictable ways — we name these before the interviewer probes WebSocket scale:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🔌 WebSocket TCP Connection Leak (RAM Exhaustion)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Each open WebSocket connection locks server RAM (~10-20KB). Failing to implement dead connection cleanup lets stale inactive sockets consume gigabytes of heap memory.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Enforce strict application heartbeats (ping/pong commands) and deploy rate limiters on concurrent open sockets per user.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 DNS Failover Staleness (TTL Pitfalls)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Using DNS routing to failover to backup datacenters is restricted by client, ISP, and OS caching. Mismatched TTL policies mean traffic continues routing to offline servers for hours.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Configure short TTL values (~30s) or utilize Anycast routing to handle IP failovers transparently behind the same DNS address.</p>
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
          <p className="text-sm mb-2">These production patterns show how wire protocol and routing combine in real systems:</p>
          <p className="text-sm">These production patterns show how wire protocol and routing choices combine — public HTTP at the edge, gRPC inside the mesh, WebSocket for push, and DNS only where geo-steering or failover is needed:</p>
          <ContentTable headers={["Use Case", "Problem Solved"]} rows={tableDnsUse} />
          <p className="text-sm text-muted">For error envelopes, idempotency keys, webhook HMAC, and versioning policy at the API surface — not the transport layer — see <strong>API Contract &amp; Integration Design</strong> (#32).</p>
        </div>
      )
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Match the prompt to a protocol axis before defaulting to REST or WebSockets:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Network Protocols When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are designing heavy microservices internal service meshes (gRPC).</li>
              <li>You must push bi-directional live stats or game data to browser clients (WebSocket).</li>
              <li>You are building public API gateways, web services, or developer-facing platforms (HTTP/REST).</li>
              <li>You need to route global customer traffic to the geographically nearest web cluster PoP (DNS Anycast).</li>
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
          <p className="text-sm mb-2">Transport choice is half the story — these concepts cover the gateway, steering, and edge layers that sit around it:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>API Contract &amp; Integration Design</strong> (#32) — error envelopes, idempotency, pagination, and webhook contracts at the API layer (complements wire-protocol choices here).</li>
            <li><strong>Proxy & Reverse Proxy Patterns</strong> — TLS termination and path routing at the gateway.</li>
            <li><strong>Load Balancing Algorithms</strong> — steering at L4 (TCP) vs L7 (HTTP).</li>
            <li><strong>CDN & Edge Delivery</strong> — caching static assets at the network edge.</li>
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
          <h3>Geography and RTT</h3>
          <p className="text-sm">Light in fiber sets a floor on latency — NYC to London is ~80 ms before your code runs. If users are global and you need low latency, you need regional deployments or edge caching (CDN), not just a faster algorithm on one server.</p>

          <h3>HTTP/2 Multiplexing Mechanics</h3>
          <p className="text-sm">Under standard HTTP/1.1, browsers are limited to a maximum of 6 concurrent TCP connections per domain. To download additional assets, requests must block in a queue (Head-of-Line Blocking at the connection level). gRPC leverages **HTTP/2** to establish a single persistent TCP connection per server, breaking data down into interleaved binary frames over multiple independent logical streams. This eliminates connection reuse latency entirely.</p>
          
          <h3>DNS Anycast Routing Internals</h3>
          <p className="text-sm">For public, high-volume entryways, systems deploy **Anycast Routing**. Instead of DNS returning different IPs depending on geographic locations, a single Anycast IP address is advertised globally via BGP (Border Gateway Protocol) routers. The global network automatically routes the client's TCP packets to the geographically closest datacenter announcing that IP, reducing connection setup times (RTT) by up to 90%.</p>

          <h3>API Design for Interviews</h3>
          <p className="text-sm">Protocol choice at the wire layer (HTTP vs gRPC vs WebSocket) is only half the story. Interviewers also probe how you shape the API contract itself — and how a **Proxy & Reverse Proxy** gateway sits in front to terminate TLS, route versioned paths, and translate public REST into internal gRPC.</p>

          <h4>REST vs GraphQL vs RPC</h4>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>REST</strong>: Resource-oriented URLs, cache-friendly GETs, simple for public third-party APIs. Weak when clients need wildly different field subsets from the same entity (over-fetching).</li>
            <li><strong>GraphQL</strong>: Single endpoint, client-specified field selection. Excellent for mobile clients with bandwidth constraints. Cost: query complexity limits, harder CDN caching, N+1 resolver risk without DataLoader batching.</li>
            <li><strong>RPC (gRPC / JSON-RPC)</strong>: Action-oriented method calls with strict schemas. Best for internal microservice meshes where both sides control the contract. Requires a gateway proxy (Envoy, gRPC-Web) for browser clients.</li>
          </ul>
          <p className="text-sm">Interview signal: public edge = REST/GraphQL behind an API gateway proxy; internal service-to-service = gRPC over a private mesh.</p>

          <h4>Cursor Pagination vs Offset</h4>
          <p className="text-sm">Offset pagination (<strong>?offset=10000&amp;limit=20</strong>) degrades on large tables because the database must scan and discard 10,000 rows before returning the next page. **Cursor pagination** encodes the last seen sort key into an opaque token and queries with an indexed predicate like <strong>WHERE id &gt; :cursor LIMIT 20</strong> — constant-time regardless of page depth. Trade-off: cursors cannot jump to an arbitrary page number (page 47 of search results).</p>
          <CodeBlock language="text" code={"# Offset (slow at depth)\nGET /posts?offset=10000&limit=20\n\n# Cursor (stable cost)\nGET /posts?cursor=eyJpZCI6MTIzfQ&limit=20\n→ SELECT * FROM posts WHERE id > 123 ORDER BY id LIMIT 20"} />

          <h4>Idempotency Keys</h4>
          <p className="text-sm">Network retries make duplicate POST requests inevitable. Clients send a unique <strong>Idempotency-Key</strong> header; the API gateway or service stores the key-to-response mapping in Redis for 24 hours. A retry with the same key returns the cached response instead of creating a second payment or order. Critical for payment and booking APIs where exactly-once semantics matter at the business layer.</p>

          <h4>API Versioning: URL vs Header</h4>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>URL path</strong> (<strong>/v2/users</strong>): Explicit, easy to route at the reverse proxy layer, visible in access logs. Most common in public REST APIs.</li>
            <li><strong>Header</strong> (<strong>Accept: application/vnd.myapp.v2+json</strong>): Keeps URLs stable; useful when the resource path stays the same but the response shape evolves. Harder to debug from logs alone.</li>
          </ul>
          <p className="text-sm">Either approach works — state your choice and note that the reverse proxy can route <strong>/v1/*</strong> to legacy pods and <strong>/v2/*</strong> to new deployments, letting you run both versions side-by-side during migration (see **Proxy &amp; Reverse Proxy Patterns**).</p>

          <p className="text-sm mt-3">For structured error envelopes, webhook delivery, batch APIs with partial success, and long-running job contracts, see <strong>API Contract &amp; Integration Design</strong> — this section focuses on wire protocol and pagination mechanics at the transport layer.</p>
        </div>
      )
    }
  ]
};
