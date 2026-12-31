A proxy sits between two parties and speaks for one of them. A forward proxy speaks for clients going out. A reverse proxy speaks for servers taking requests in, and that is the one you will draw in almost every design.

> **The answer in 30 seconds.** Put a reverse proxy at the edge to terminate TLS, authenticate, apply limits and route to the right service. Treat it as a trust boundary: strip identity headers sent by clients, protect the hop behind it, set a deadline for every stage, stream large bodies, and do not retry an unsafe request whose outcome is unknown. Run several of them, with safe configuration rollout.

## Why it matters

"API gateway" on a whiteboard often means "security and routing happen somehow". Interviewers push on exactly that box: what does it check, what does it trust, what happens when the backend is slow, and what if it is the thing that fails?

| | Forward proxy | Reverse proxy |
|---|---|---|
| Acts for | Clients | Servers |
| Who configures it | The client side, such as a company network | The service owner |
| Hides | The client's address from the destination | The backend addresses from the client |
| Typical jobs | Outbound allow lists, malware inspection, sign-in, audit, caching public content | TLS, authentication, rate limits, routing, caching, load balancing |

NGINX, Envoy, HAProxy and cloud application load balancers can all be reverse proxies. The names overlap because the software does:

- A [load balancer](/system-design/core-concepts/14-load-balancing-algorithms) chooses among copies of a service.
- An **API gateway** adds product concerns: API keys and plans, developer routing, quotas and version migration.
- A **service mesh sidecar** applies the same machinery to traffic between your own services.

Do not draw all of them by reflex. Give each responsibility to one place.

## How it works

### One request through the edge

Take `POST /v1/payments`. The proxy does not need to know ledger rules. It must establish which caller sent which request, and hand that on faithfully.

1. **Check the protocol.** Validate the host name and HTTP framing, negotiate TLS, apply connection and body size limits, and reject ambiguous requests before routing.
2. **Authenticate.** Verify the token's signature, issuer, audience and expiry, or the API key. "May this user pay this order?" still belongs in the payment service.
3. **Admit.** Apply coarse limits per tenant, IP or key, and firewall rules, to protect capacity. This does not replace fraud or stock checks.
4. **Route and clean.** Pick the pool by path and version, remove identity headers the client sent, attach a request ID, and pass the idempotency key through unchanged.
5. **Forward with a deadline.** Bound the connect and response waits, pass on client disconnects, and do not retry a payment whose outcome is unknown.

```board
title: A payment through the edge
client [0,1] white: Client | idempotency key
proxy [1,1] blue: Reverse proxy | TLS, token, limits | strips identity headers
pay [2,1] green: Payment service | authorizes the order | mutual TLS only
db [3,1] yellow: Ledger database | truth for payments
config [1,0] purple: Config service | routes, certificates
psp [2,2] white: Payment provider | result may be unknown

client -> proxy: HTTPS
proxy -> pay
pay -> db
pay -> psp
config ..> proxy: last good copy
```

The [payment gateway](/system-design/problems/24-payment-gateway) keeps the ledger and provider reconciliation behind this edge. The [API gateway](/system-design/problems/110-api-gateway-kong) problem expands the routing, plugins, configuration and tenant policy.

### Where TLS ends

| Mode | The proxy sees | You gain | You give up |
|---|---|---|---|
| Passthrough | The TCP flow, plus the server name in the TLS hello | Encryption all the way to the application, no keys or decryption at the proxy | No path routing, request authentication or caching here |
| Termination | Plain HTTP | Central certificates, HTTP routing and policy, reused backend connections | The next hop is plain text unless protected separately, and the proxy is highly trusted |
| Re-encryption | Plain HTTP, then opens a new TLS connection to the backend | HTTP features plus encryption inside, often with mutual TLS | Two sets of certificates and more CPU |

Termination does not make internal traffic safe. It moves the plain-text boundary into your network. When that network is not enough of a boundary, re-encrypt, with each service holding its own certificate. Choose passthrough when the proxy should not hold application keys or read requests.

### Trusting headers

If a service trusts `X-User-Id`, every public entry must delete the client's copy and write its own. Better still, pass a signed internal token over mutual TLS. And check that the backend is not reachable any other way: a service you can call directly skips every rule in your diagram.

`X-Forwarded-For` is a list that each hop appends to. Only entries added by **your** proxies can be believed. Read from the right, skipping your own trusted hops. Anything further left was supplied by someone else and may be invented.

```
X-Forwarded-For: 1.2.3.4, 203.0.113.9
                 ^ sent by the client, could be anything
                          ^ added by your edge proxy: the real peer
```

Normalise the host, scheme and forwarded prefix too, or an attacker can poison generated links, tenant routing or cache keys.

## Choosing and trade-offs

### Timeouts are part of routing

| Limit | Question | When it trips |
|---|---|---|
| Connect and TLS timeout | Can we reach the backend quickly? | Fail or retry within budget, do not pile up pending dials |
| Response header deadline | Has the backend started answering? | Cancel downstream, retry only if the operation is safe |
| Idle stream timeout | Is a download or socket still making progress? | Use heartbeats, not a short total time limit |
| Connection and queue caps | Are we already saturated? | Reject early with a short queue |

A slow backend fills the proxy's connection pool, queued requests age out, and clients retry while the originals are still running. So give each hop a deadline inside the end-to-end budget. If the client waits 3 seconds, the proxy might give the service 2.5 seconds, and the service gives its database 1. Each inner limit is shorter, leaving time to report the outcome.

Automatic retries should normally cover only a connection that failed **before the request was sent**, or operations that are explicitly safe or idempotent, with a small budget and jitter. A `504` does not prove that the payment, email or stock change did not happen. A stable request ID lets the service find the real result. More in [retries, circuit breakers and bulkheads](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads).

### Stream large bodies, or bypass the proxy

Do not buffer a whole upload or response just because the proxy can transform requests. Streaming keeps memory bounded and lets a slow reader slow down the sender. If a firewall or transformation must buffer, set explicit size and disk limits.

Large media should usually skip your application entirely: issue a short-lived signed URL and let the client upload straight to object storage. The [video transcoding pipeline](/system-design/problems/60-video-transcoding-pipeline) sends multipart uploads directly to storage, while the API handles permission, completion checks and workflow state. Pushing gigabytes through the gateway makes it a data pipe. See the [large payload lifecycle](/system-design/playbooks/large-payload-lifecycle).

### Long-lived protocols

- **WebSocket and server-sent events:** long idle timeouts, application heartbeats, bounded outbound queues, and a drain that asks clients to reconnect.
- **HTTP/2 and gRPC:** one connection carries many streams, so limit streams and upstream connections, respect flow control, and balance per request rather than per connection.

The [real-time chat](/system-design/problems/07-real-time-chat) design gives these duties to stateful gateways instead of treating sockets like short requests.

### Caching at the proxy

A reverse proxy can serve repeated public responses itself. A [CDN](/system-design/core-concepts/16-cdn-and-edge-delivery) is the same idea spread near users. For what travels over these connections, see [network protocols](/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns).

## Failure modes

### The proxy tier is shared by everything

Run several behind a redundant L4 entry point. Size for new TLS handshakes, open connections and bytes, not only requests per second.

The bigger risk is **configuration**. One bad route or certificate breaks every service at once. So:

- Version and validate configuration, roll it out to a few proxies first, and keep the last good copy.
- A configuration service outage must not stop proxies from serving current routes.
- Apply a route and its authentication rules together, or a request may reach a new backend with old rules.
- Distribute and rotate certificates and keys through a managed system, and alert well before expiry.
- Cache the token signing keys with an expiry, and decide in advance what happens if the identity provider is down.

| What breaks | What users see | Recovery |
|---|---|---|
| One proxy dies | Dropped connections, then retries succeed | L4 health check removes it |
| Bad config pushed | Errors on many routes | Staged rollout, automatic rollback |
| Backend slows | Timeouts and `503` | Deadlines, caps, circuit breaking, shed optional work |
| Certificate expires | Every new connection fails | Automated rotation and expiry alerts |
| Identity provider down | New keys cannot be fetched | Keep verifying with cached keys inside their allowed age |

### What to watch

Upstream connect time, time to response headers, active and queued connections, retries, `4xx` and `5xx` per route, TLS handshakes and bytes streamed. Keep user IDs out of metric labels. Redact access logs, since URLs and headers can carry tokens and personal data.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "The gateway handles security" | It authenticates the caller. The service still authorizes the action |
| "TLS ends at the load balancer, so we are secure" | State what protects the next hop |
| "Use `X-Forwarded-For` for the client IP" | Only the part added by trusted hops |
| "The proxy retries failures" | Only safe or idempotent requests, within a budget |
| "Uploads go through the gateway" | A signed URL straight to object storage |
| "The gateway is a single box" | A fleet, with staged config and last good fallback |

## 60-second recall

- **Forward** proxy acts for clients, **reverse** proxy for servers.
- **Edge order:** protocol checks, authentication, limits, clean and route, forward with deadline.
- **TLS:** passthrough, terminate or re-encrypt, each a different trust boundary.
- **Headers:** delete client identity headers, trust only your own hops.
- **Timeouts:** shorter at each inner hop, and a timeout means unknown.
- **Large bytes:** stream, or go direct to storage.
- **Biggest risk:** a bad configuration pushed everywhere at once.

:::depth Senior | Request smuggling | Two servers that disagree on where a request ends can be tricked into serving an attacker.
HTTP/1.1 reuses a connection for many requests, so each side must agree where one body stops. The length can come from `Content-Length` or from chunked `Transfer-Encoding`. If a request carries both, and the proxy believes one while the backend believes the other, the leftover bytes are read by the backend as the start of the **next** request.

That next request may belong to another user, sharing the pooled upstream connection. The hidden prefix can change its path or headers, slip past rules applied only at the proxy, or poison a cache.

Defences:

- Reject requests with conflicting or malformed length headers instead of guessing.
- Use one consistent, up-to-date HTTP parser at both ends where you can, and normalise what you forward.
- Prefer HTTP/2 to the backend, which frames messages explicitly. Watch for gateways that downgrade HTTP/2 to HTTP/1.1 and reintroduce the ambiguity.
- Do authorization in the service as well, so a bypassed edge rule is not the only barrier.

You are unlikely to be asked for an exploit. Saying "the proxy rejects ambiguous framing before routing" shows you treat it as a parser on a trust boundary.
:::

:::depth Senior | A deadline budget, worked through | Retries multiply across layers unless one layer owns them.
The client allows 3 seconds. The proxy, the order service and the inventory service each retry twice, so each makes up to 3 attempts. In the worst case the database receives 3 × 3 × 3 = 27 attempts for one click, exactly while it is struggling.

Two rules fix it. First, retry in **one** layer, usually the one that knows whether the operation is safe, and cap retries as a share of normal traffic, say 10%. Second, pass the **remaining** time downstream instead of a fresh timeout at each hop. gRPC deadlines do this naturally.

```
client budget            3000 ms
proxy to order service   2700 ms remaining
order to inventory       1800 ms remaining
inventory to database     800 ms remaining
```

A service that receives 50 ms of budget for work that takes 200 should fail at once rather than start. Cancel downstream when the caller disconnects, but remember that cancellation is a request, not proof: the write may already have committed. That is why the idempotency key travels with the request the whole way.
:::

:::depth Staff | Gateway or mesh, and what belongs where | Central policy is convenient until the gateway becomes where business logic goes to live.
A gateway handles north-south traffic, from outside to your services. A mesh handles east-west traffic, between services, with a proxy next to each one giving mutual TLS, retries and metrics without code changes.

A mesh is worth it when you have many services in several languages and need identity and consistent policy between them. It costs memory and latency on every hop, and a control plane your team must understand during an incident. For a handful of services, a shared client library and one gateway are usually enough.

Keep the gateway generic. Authentication, coarse limits, routing and request IDs belong there. Rules such as "only the order owner can refund" need domain data and belong in the service. Once the gateway aggregates responses and applies business rules, every team waits on one deploy and one failure domain.

A common middle ground is a small **backend for frontend** per client type, owned by the client team, sitting behind the shared gateway. It can combine calls for mobile without loading the edge with product logic.
:::
