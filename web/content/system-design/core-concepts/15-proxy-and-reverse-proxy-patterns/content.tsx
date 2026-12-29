import type { ConceptContent } from "@/content/content-types";
import { ContentTable, FlowList } from "@/content/components";
import Link from "@/components/link";

export const title = "Proxy & Reverse Proxy Patterns";
export const summary = "A forward proxy mediates client egress. A reverse proxy mediates server ingress. Design the latter as a protocol and trust boundary: TLS, identity, routing, timeouts, streaming, and failure policy, not a box that vaguely adds security.";

const tlsRows = [
  {
    Mode: "TLS passthrough",
    "Proxy sees": "TCP flow and possibly TLS SNI for limited routing, but not HTTP headers",
    Benefit: "End-to-end encryption to the application, with lower certificate and decryption burden at the proxy",
    Constraint: "No HTTP path rules, request authentication, or response caching at this hop",
  },
  {
    Mode: "TLS termination",
    "Proxy sees": "Plaintext HTTP after decrypting the client connection",
    Benefit: "Central certificates, L7 routing/policy, backend connection reuse",
    Constraint: "Plaintext upstream unless separately protected. The proxy becomes a sensitive trust point",
  },
  {
    Mode: "TLS re-encryption / bridging",
    "Proxy sees": "Decrypted request, then a new protected upstream TLS connection",
    Benefit: "L7 inspection plus encryption on the internal network, often with mTLS service identity",
    Constraint: "Two TLS contexts and certificate lifecycles, which require more CPU and connection configuration",
  },
];

const timeoutRows = [
  {
    Control: "Connect + TLS timeout",
    Question: "Can the upstream establish a usable connection promptly?",
    Failure: "Fail or retry within budget. Do not let pending dials consume unbounded sockets",
  },
  {
    Control: "Request / response-header deadline",
    Question: "Has the upstream begun a valid response in time?",
    Failure: "Propagate cancellation. Retry only if the command semantics and progress make it safe",
  },
  {
    Control: "Idle stream timeout",
    Question: "Is an active download, WebSocket, or SSE stream making progress?",
    Failure: "Use heartbeat/progress semantics, not a short fixed total-request timeout",
  },
  {
    Control: "Connection and queue caps",
    Question: "Is this proxy or dependency already saturated?",
    Failure: "Reject or shed early with a bounded queue. Pooling is not permission for unbounded backlog",
  },
];

export const content: ConceptContent = {
  slug: "15-proxy-and-reverse-proxy-patterns",
  title,
  summary,
  order: 15,
  sections: [
    {
      type: "section-1",
      title: "1. Direction describes whose side the proxy represents",
      icon: "🧭",
      content: (
        <div className="stack-md">
          <p>A <strong>forward proxy</strong> accepts outbound requests on behalf of clients. Enterprises use it for egress allowlists, malware inspection, authentication, and audit. The destination sees the proxy as the network client. It can cache public responses, but its main responsibility is client-side policy.</p>
          <p>A <strong>reverse proxy</strong> accepts inbound requests on behalf of servers. It exposes a stable public endpoint while hiding backend topology, selecting a service pool, and enforcing ingress policy. NGINX, Envoy, HAProxy, and cloud application load balancers can all fill this role.</p>
          <p>The categories overlap in implementation, not responsibility. A reverse proxy may also be a load balancer and cache. An API gateway adds product-facing concerns such as API-key plans, developer routing, quotas, and version migration. A service-mesh sidecar applies similar proxy machinery to east-west traffic. Do not draw all three boxes by default. Assign the required responsibility once.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Follow one request through the ingress contract",
      icon: "🛂",
      content: (
        <div className="stack-md">
          <p>For <code>POST /v1/payments</code>, the proxy should have a precise sequence and failure contract. It does not need to know ledger rules, but it must establish which caller and which request reached the payment service.</p>
          <FlowList items={[
            { title: "Establish the protocol boundary.", children: "Validate Host/SNI and HTTP framing, negotiate TLS, apply connection/body limits, and reject malformed or ambiguous requests before routing." },
            { title: "Authenticate the edge identity.", children: "Verify token signature, issuer, audience, expiry, and API key as appropriate. Authorization that depends on order ownership or payment state still belongs in the domain service." },
            { title: "Apply coarse admission.", children: "Use per-tenant/IP/API-key limits and WAF rules to protect capacity. A proxy rule is not a substitute for business fraud or inventory checks." },
            { title: "Route and normalize carefully.", children: "Select the payment pool by path/version, strip untrusted inbound identity headers, attach a trace/request ID, and preserve an idempotency key unchanged." },
            { title: "Proxy with deadlines and cancellation.", children: "Bound connection and response waits, propagate client disconnects, and avoid automatic retries after an ambiguous non-idempotent payment attempt." },
          ]} />
          <p>The <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">Payment Gateway</Link> keeps ledger and provider-result reconciliation behind this edge. The <Link prefetch={false} href="/system-design/problems/110-api-gateway-kong" className="content-internal-link">API Gateway</Link> problem expands the routing, plugin, configuration, and tenant-policy machinery.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. TLS placement determines what the proxy can know",
      icon: "🔐",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Mode", "Proxy sees", "Benefit", "Constraint"]} rows={tlsRows} />
          <p>TLS termination does not inherently &ldquo;make internal traffic safe.&rdquo; It moves the plaintext boundary into the proxy-to-backend network. Re-encryption with workload identity is the usual choice when that network is not a sufficient trust boundary. Passthrough is the alternative when the proxy should not hold application keys or inspect requests.</p>
          <p>Edge authentication also needs header hygiene. If a service trusts <code>X-User-Id</code>, every public proxy must remove the client-supplied version and insert its own authenticated identity. Better still, use a signed internal token over mTLS. A backend directly reachable around the gateway can bypass every policy the diagram claims.</p>
          <p>Handle forwarding headers only at trusted hops. The rightmost <code>X-Forwarded-For</code> appended by your proxy is meaningful. Arbitrary values supplied earlier are not automatically the real client IP. Normalize Host, scheme, and forwarded-prefix rules to prevent generated links, tenant routes, or cache keys from being poisoned.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Timeout and retry policy is part of routing",
      icon: "⏲️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Control", "Question", "Failure"]} rows={timeoutRows} />
          <p>A proxy adds another place for work to accumulate. If the upstream slows down, connection pools fill, queued requests age out, and clients retry while the original operations still run. Allocate an explicit deadline to each hop inside the end-to-end SLO, leaving time for the proxy and client to receive the outcome. Otherwise reduce scope or return a terminal/degraded result.</p>
          <p>Automatic L7 retries should normally cover connection failure before a request was written, or explicitly safe/idempotent operations under a small budget with jitter. A 504 does not prove the payment, email, or stock mutation did not happen. Stable request IDs let the downstream determine the actual result.</p>
          <p>Health-based backend selection and overload behavior are covered in <Link prefetch={false} href="/system-design/core-concepts/14-load-balancing-algorithms" className="content-internal-link">Load Balancing Algorithms</Link>. Retry interaction with circuit breaking is in <Link prefetch={false} href="/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads" className="content-internal-link">Circuit Breakers, Retries, and Bulkheads</Link>.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Stream bytes and long-lived protocols deliberately",
      icon: "🌊",
      content: (
        <div className="stack-md">
          <p>Do not buffer an entire upload, download, or response merely because the gateway supports request transformation. Streaming proxying bounds memory and lets backpressure reach the client or upstream. Buffering may be necessary for a WAF or transformation, but then set explicit size and spool limits.</p>
          <p>Large user media should normally bypass application and gateway bandwidth through a scoped, signed direct-to-object-store upload. The <Link prefetch={false} href="/system-design/problems/60-video-transcoding-pipeline" className="content-internal-link">Video Transcoding Pipeline</Link> sends multipart bytes straight to S3. The API handles authorization, completion verification, and workflow state. Routing gigabytes through the API gateway would make it the data plane.</p>
          <p>WebSocket and SSE connections need long idle timeouts, application heartbeats, bounded outbound queues, and drain/reconnect behavior. HTTP/2 and gRPC require flow-control awareness and upstream connection limits. A single client connection can carry many concurrent streams. The <Link prefetch={false} href="/system-design/problems/07-real-time-chat" className="content-internal-link">Real-Time Chat</Link> design puts these responsibilities on stateful gateways rather than treating sockets as ordinary short requests.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Keep the control plane off the request path",
      icon: "🎛️",
      content: (
        <div className="stack-md">
          <p>Replicate the proxy tier behind redundant L4 ingress and scale it on connections, new TLS sessions, bandwidth, and HTTP processing, not just requests per second. Configuration should be versioned, validated, canaried, and distributed with last-known-good behavior. A temporary configuration-service outage should not stop proxies from serving their current valid routes.</p>
          <p>Certificates and private keys need managed distribution and rotation. Authentication/JWKS caching needs expiry and outage policy. Route or plugin updates must be atomic enough that a request cannot see a new upstream with old authentication rules. A reverse proxy pool is a shared failure domain. Redundancy without safe configuration only makes bad rollout faster.</p>
          <p>Observe upstream connect time, response-header latency, active/queued connections, retry count, 4xx/5xx by route, TLS handshakes, and bytes streamed. Keep per-user labels out of metrics. Access logs need redaction because URLs and headers can contain tokens or personal data.</p>
          <p>For cacheable public responses, a <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">CDN</Link> pushes reverse-proxy caching toward users. For the protocol details behind REST, gRPC, WebSocket, and DNS, use <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">Network Protocols</Link>. Neither replaces the ingress trust and timeout contract defined here.</p>
        </div>
      ),
    },
  ],
};
