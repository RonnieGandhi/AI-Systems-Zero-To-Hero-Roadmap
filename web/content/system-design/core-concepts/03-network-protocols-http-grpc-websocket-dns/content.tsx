import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList } from "@/content/components";
import Link from "@/components/link";

export const title = "Network Protocols: HTTP, gRPC, WebSocket, DNS";
export const summary = "Design the request, stream, and recovery behavior before naming a protocol. HTTP, gRPC, WebSocket, SSE, and DNS solve different parts of that path and impose different failure modes.";

const streamRows = [
  {
    Property: "Traffic direction",
    WebSocket: "Client and server frames in both directions",
    SSE: "Server events to the client; submissions use another request/channel",
  },
  {
    Property: "Wire format",
    WebSocket: "Text or binary application frames",
    SSE: "UTF-8 event stream with named events and IDs",
  },
  {
    Property: "Browser recovery",
    WebSocket: "Application-defined reconnect and resume protocol",
    SSE: "EventSource reconnects and sends Last-Event-ID after the server assigned event IDs; the server must implement replay",
  },
  {
    Property: "Delivery guarantee",
    WebSocket: "Ordered bytes on a live connection, not durable application delivery",
    SSE: "Same; replay requires a server buffer or persistent event history",
  },
  {
    Property: "Good fit",
    WebSocket: "Chat commands, collaborative input, game input plus server updates",
    SSE: "LLM tokens, feed badges, progress, notifications",
  },
];

export const content: ConceptContent = {
  slug: "03-network-protocols-http-grpc-websocket-dns",
  title,
  summary,
  order: 3,
  sections: [
    {
      type: "section-1",
      title: "1. Draw the lifetime of one interaction",
      icon: "🛰️",
      content: (
        <div className="stack-md">
          <p>A protocol choice becomes defensible when you can trace one operation through it. Who initiates? Must the response be cached? Does it last 20 ms or two hours? What happens after a disconnect? Which side applies backpressure?</p>
          <FlowList
            items={[
              { title: "Resolve and connect.", children: "DNS or a service registry selects an endpoint; TCP or QUIC and TLS establish a secure transport. Geo-DNS, Anycast, and service discovery are different mechanisms." },
              { title: "Enter through a public contract.", children: "Browsers and third parties commonly use HTTP resource APIs. Static GET responses can terminate at a CDN; authenticated commands continue to the application." },
              { title: "Make internal calls explicit.", children: "A gateway may call services through gRPC. Propagate identity, trace context, and a deadline rather than hiding a distributed call behind a local-looking method." },
              { title: "Branch long-lived delivery.", children: "Open WebSocket or SSE only where updates justify a held connection. Keep durable history and reconnect recovery behind it." },
            ]}
          />
          <p>This combination is normal: one product can use DNS for entry, HTTP at its edge, gRPC internally, and SSE for generation progress. &quot;REST versus WebSocket&quot; is rarely a whole-system choice.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. HTTP semantics are more important than JSON",
      icon: "🌐",
      content: (
        <div className="stack-md">
          <p>HTTP supplies methods, status codes, headers, content negotiation, cache controls, and authentication conventions. JSON is merely a common representation. A safe, cacheable <code>GET</code> can be reused by browsers, CDNs, and crawlers; a non-idempotent <code>POST</code> needs an application idempotency strategy when retries can repeat its effect.</p>
          <p>Statelessness means each request carries its authorization and context, not that the server holds no durable data. Connection pooling, sessions in a database, and downstream state still exist. Protocol choice does not eliminate them.</p>
          <p>HTTP/1.1 allows limited concurrent requests per connection, so browsers open multiple connections. HTTP/2 multiplexes streams over one TCP connection, removing application-level head-of-line blocking between requests, but TCP packet loss can still stall all streams. HTTP/3 uses QUIC over UDP so loss recovery is per stream; it does not remove congestion or application queueing.</p>
          <p>Use long polling when updates are infrequent and simplicity matters. Holding many HTTP requests still consumes connections and server state, and each timeout/reconnect creates another request. For high-rate server updates, a persistent stream is cleaner.</p>
          <p>Cursor pagination, error envelopes, idempotency keys, and version compatibility belong to the API contract. They are not supplied by HTTP or gRPC automatically; see <Link prefetch={false} href="/system-design/core-concepts/32-api-contract-and-integration-design" className="content-internal-link">API Contract and Integration Design</Link>.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. gRPC makes internal calls typed—and distributed",
      icon: "⚙️",
      content: (
        <div className="stack-md">
          <p>gRPC normally runs over HTTP/2 and encodes messages with Protocol Buffers. Its advantage is a versioned interface with generated clients, deadlines, metadata, and unary or streaming methods. Binary encoding often reduces parsing and payload cost, but the gain depends on the message; do not replace JSON solely because &quot;binary is faster.&quot;</p>
          <CodeBlock
            language="protobuf"
            code={`service Redirects {
  rpc Resolve(ResolveRequest) returns (ResolveResponse);
}

message ResolveRequest {
  string short_code = 1;
}

message ResolveResponse {
  string destination_url = 2;
  int64 mapping_version = 3;
}`}
          />
          <p>Field numbers are part of the compatibility contract: reserve removed numbers rather than reusing them. Optional fields and unknown-field handling let old and new deployments coexist. Schema rules are covered in <Link prefetch={false} href="/system-design/core-concepts/36-data-serialization-and-schema-evolution" className="content-internal-link">Data Serialization and Schema Evolution</Link>.</p>
          <p>Browsers cannot directly speak ordinary gRPC. gRPC-Web uses a proxy-compatible protocol subset; alternatively expose HTTP/JSON and translate at the gateway. Also avoid one hidden TCP bottleneck: HTTP/2 multiplexing means an L4 load balancer sees a long-lived connection, not individual RPCs. Use client-side/L7 balancing, periodic connection rebalancing, or a proxy that understands streams.</p>
          <p>Every call needs a deadline and cancellation propagation. Ten sequential internal calls multiply tail latency and retry risk; batch or parallelize independent calls, and put a bound on fan-out.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. A push channel needs a recovery protocol",
      icon: "🔌",
      content: (
        <div className="stack-md">
          <p>WebSocket upgrades an HTTP request to persistent framed communication. SSE keeps an HTTP response open and writes a defined text event format. Neither turns transient socket delivery into a durable mailbox.</p>
          <ContentTable headers={["Property", "WebSocket", "SSE"]} rows={streamRows} />
          <p>For <Link prefetch={false} href="/system-design/problems/108-llm-chat-application-chatgpt" className="content-internal-link">LLM Chat</Link>, output flows mostly from model to browser, so SSE is sufficient and works through ordinary HTTP infrastructure. Assign each chunk an event ID and retain a short replay buffer. On reconnect, <code>Last-Event-ID</code> identifies the gap; if it has expired, reconcile against the same generation rather than starting another assistant turn.</p>
          <p>For <Link prefetch={false} href="/system-design/problems/07-real-time-chat" className="content-internal-link">Real-Time Chat</Link>, clients also send messages, typing signals, and read cursors, making WebSocket useful. Persist a message and its conversation sequence before acknowledging it. Reconnect supplies the last synced sequence and reads missing history from durable storage; Pub/Sub notification is only the fast path.</p>
          <p>Subscribe to live events before backfilling a gap, buffer the new events briefly, then deduplicate during the handoff. Backfill first and subscribe second creates a loss window. The broader delivery comparison is in <Link prefetch={false} href="/system-design/core-concepts/39-real-time-delivery-websocket-sse-and-polling" className="content-internal-link">Real-Time Delivery</Link>.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Capacity moves from requests to held state",
      icon: "📈",
      content: (
        <div className="stack-md">
          <p>Polling costs requests per unit time; streaming costs live connections plus events per unit time. Estimate both before choosing. Ten million idle sockets may be cheap in messages but expensive in memory, file descriptors, load-balancer state, and recovery work.</p>
          <p>If one connection consumes an illustrative 64 KB across kernel and application buffers, 100K connections require about <strong>6.4 GB</strong> before other application state. That number must be measured for the runtime and TLS configuration; it is not a protocol constant.</p>
          <ul className="list-disc pl-5 space-y-2">
            <li><strong>Half-open connections:</strong> TCP keepalive alone can miss application failure promptly. Use heartbeats and expiration, then remove stale session registry entries.</li>
            <li><strong>Slow consumers:</strong> bound per-socket buffers. Drop or coalesce ephemeral updates, disconnect abusive clients, or fall back to resync; unbounded queues exhaust the gateway.</li>
            <li><strong>Gateway failure:</strong> reconnect with exponential backoff and jitter. Otherwise tens of thousands of clients create a synchronized handshake and history-read surge.</li>
            <li><strong>Ordered transport:</strong> TCP prevents reordering on one connection, not duplicate business effects across retries. Use event IDs, command IDs, and idempotent processing.</li>
            <li><strong>Large payloads:</strong> keep files off WebSocket control frames. Upload to object storage and send a reference so media bytes do not block small control messages.</li>
          </ul>
          <p>The <Link prefetch={false} href="/system-design/problems/83-video-conferencing-zoom" className="content-internal-link">Video Conferencing</Link> design deliberately uses reliable WebSocket signaling but UDP/SRTP media. A late video packet is often useless; waiting for ordered retransmission would add avoidable delay.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. DNS changes endpoint selection, not application consistency",
      icon: "🧭",
      content: (
        <div className="stack-md">
          <p>A recursive resolver answers a name query, often from cache. Geo-DNS returns an address based on routing policy and information visible to the resolver. That may represent the resolver&apos;s location rather than the device&apos;s, especially with public DNS. EDNS Client Subnet can provide more location information where supported, at a privacy and cache-efficiency cost.</p>
          <p>TTL is a caching instruction, not a distributed lease. Resolvers, operating systems, and applications can retain answers beyond the intended interval, and already established connections do not move when a record changes. DNS failover therefore drains traffic gradually; it cannot guarantee a 30-second cutover merely because the TTL is 30 seconds.</p>
          <p>Anycast is different: several sites advertise the same IP through BGP, and network routing selects a reachable announcement. It can steer connection setup to a nearby edge and withdraw a failed site, but BGP path selection is not guaranteed to minimize user latency. Existing routes and connection behavior still matter.</p>
          <p>Inside a service mesh, prefer a service registry or xDS endpoint updates for rapid health-based removal. The <Link prefetch={false} href="/system-design/problems/110-api-gateway-kong" className="content-internal-link">API Gateway</Link> keeps the last valid routing snapshot if its control plane fails; configuration changes pause while existing data-plane traffic continues. Public DNS is not a substitute for that control loop.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Make the choice at each boundary",
      icon: "✅",
      content: (
        <div className="stack-md">
          <p>Use HTTP for public request/response contracts and cacheable resources. Choose gRPC where controlled clients benefit from typed schemas, streaming, and efficient service integration. Use SSE for server-dominated streams, WebSocket for frequent two-way interaction, and polling when updates are rare enough that connection state is unnecessary.</p>
          <p>Then specify the failure behavior: deadline and retry ownership for RPC, resumption cursor for a stream, heartbeat and buffer limits for sockets, and stale-route behavior for DNS. Without those details, a protocol label is only a transport preference.</p>
          <p>Finally, place security and flow control outside the acronym. TLS, authorization, quotas, payload limits, backpressure, idempotency, and observability determine whether the interaction survives production. The gateway mechanisms are in <Link prefetch={false} href="/system-design/core-concepts/15-proxy-and-reverse-proxy-patterns" className="content-internal-link">Proxy and Reverse Proxy Patterns</Link> and <Link prefetch={false} href="/system-design/core-concepts/37-backpressure-and-load-shedding" className="content-internal-link">Backpressure and Load Shedding</Link>.</p>
        </div>
      ),
    },
  ],
};
