A protocol decides who can speak, when, and what happens after a disconnect. One product normally uses several, each at a different boundary.

> **The answer in 30 seconds.** Use HTTP for public request and response APIs, gRPC between services you control, Server-Sent Events when only the server pushes, WebSocket when both sides talk often, and polling when updates are rare. DNS picks where the client connects. For any long connection, say how the client catches up after it drops, because no transport does that for you.

## Why it matters

"REST or WebSocket?" is rarely a question about the whole system. A chat product might use DNS to find the edge, HTTP to load history, WebSocket for live messages and gRPC between its own services.

To make a choice you can defend, follow one interaction and ask:

- Who starts it?
- Can the response be cached?
- Does it last 20 ms or two hours?
- What happens if the connection drops halfway?
- What happens when one side cannot keep up?

## How it works

### The path of one request

```board
title: One product, several protocols
client [0,0] white: Browser or app | keeps last event id
dns [0,1] white: DNS or Anycast | picks an entry point
edge [1,0] blue: Edge and gateway | TLS, auth, rate limits
api [2,0] green: Services | gRPC with deadlines
stream [1,1] purple: Push gateway | SSE or WebSocket
log [2,1] yellow: Durable history | replay after reconnect

client -> dns: resolve
client -> edge: HTTPS
edge -> api: gRPC
client -> stream: live updates
api -> log: save first
log ..> stream
```

1. **Resolve.** DNS, or a service registry inside your network, chooses an address.
2. **Connect.** TCP or QUIC sets up the transport, and TLS secures it.
3. **Request.** The public contract is usually HTTP. A cacheable `GET` can stop at a CDN.
4. **Fan in.** Services call each other, passing identity, a trace ID and a deadline.
5. **Push.** Hold a connection open only where updates justify it.

### TCP, UDP and connection cost

**TCP** gives an ordered, reliable byte stream. A lost packet makes everything behind it wait. **UDP** sends independent packets with no retry or order, which suits voice and video where a late packet is useless.

Setting up a connection costs round trips. Take a user 100 ms away from your server:

```
new connection: TCP handshake 100 + TLS 1.3 handshake 100 + request 100 = 300 ms
reused:                                                   request 100 = 100 ms
```

So reuse connections, and terminate TLS close to users.

### HTTP

HTTP gives you methods, status codes, headers, content negotiation, caching rules and authentication conventions. JSON is just the usual body format. The semantics matter more than the format.

| Method | Safe to repeat? | Note |
|---|---|---|
| `GET` | Yes, changes nothing | Browsers and CDNs can cache it |
| `PUT` | Yes, same result each time | Replaces a resource at a known address |
| `DELETE` | Yes, same end state | A second call may return 404 |
| `POST` | No | Needs an idempotency key if clients retry |

**Stateless** means each request carries its own authorisation and context, so any server can handle it. It does not mean the system stores nothing. Sessions, connection pools and database rows still exist.

| Version | Transport | What changes |
|---|---|---|
| HTTP/1.1 | TCP | One request at a time per connection in practice, so browsers open several |
| HTTP/2 | TCP | Many streams on one connection, but one lost packet stalls them all |
| HTTP/3 | QUIC over UDP | Loss recovery per stream. Congestion and server queues remain |

Cursor pagination, a consistent error body, idempotency keys and version compatibility are part of your [API contract](/system-design/core-concepts/32-api-contract-and-integration-design). No protocol supplies them for you.

### gRPC

gRPC usually runs over HTTP/2 and encodes messages with Protocol Buffers. You write an interface and generate clients from it, with deadlines, metadata and both single and streaming calls.

```protobuf
service Links {
  rpc Lookup(LookupRequest) returns (LookupReply);
}

message LookupRequest {
  string code = 1;
}

message LookupReply {
  reserved 2;              // removed field, never reuse the number
  string target_url = 1;
  int64 version = 3;
}
```

The field **numbers** are the contract, not the names. Reserve a number when you delete a field. Unknown fields are ignored or preserved, so old and new services can run side by side during a deploy. See [schema evolution](/system-design/core-concepts/36-data-serialization-and-schema-evolution).

Binary encoding is usually smaller and cheaper to parse, but how much depends on the message. Do not replace JSON only because "binary is faster".

Two practical limits:

- **Browsers cannot speak plain gRPC.** Use gRPC-Web through a proxy, or expose HTTP and JSON and translate at the gateway.
- **Load balancing changes.** All calls share one long HTTP/2 connection. A connection-level (layer 4) balancer sends them all to one server. Use a request-level (layer 7) proxy or client-side balancing, and recycle connections now and then.

Every call needs a **deadline**, and cancellation should travel with it. Ten calls in sequence add up their latency and multiply retry risk, so run independent calls in parallel, batch where you can, and limit fan-out.

### Polling, long polling, SSE and WebSocket

| Method | How it works | Use when |
|---|---|---|
| Polling | Ask every few seconds | Updates are rare and a delay is fine |
| Long polling | The server holds the request until there is news | You need faster updates with plain HTTP |
| SSE | One HTTP response stays open and the server writes events | Only the server pushes |
| WebSocket | An HTTP request upgrades to two-way messages | Both sides send often |

Long polling still holds connections and server state, and every reply or timeout needs a new request. At high update rates a persistent stream is cleaner.

| | SSE | WebSocket |
|---|---|---|
| Direction | Server to client. The client sends with ordinary requests | Both ways |
| Format | UTF-8 text with event names and IDs | Text or binary |
| Reconnect | The browser retries and sends `Last-Event-ID` | You build it |
| Replay | Only if your server keeps events | Only if your server keeps events |

Neither is a mailbox. Both give ordered bytes on a live connection and nothing more.

### Recovering after a disconnect

In [an LLM chat](/system-design/problems/108-llm-chat-application-chatgpt) text flows mostly one way, so SSE is enough. Number each chunk and keep a short replay buffer. On reconnect, `Last-Event-ID` says where to resume. If the buffer has expired, read the saved answer for that same generation. Do not start a second one.

In [a messaging app](/system-design/problems/07-real-time-chat) the client also sends messages, typing signals and read markers, so WebSocket fits. Save each message with its sequence number in the conversation **before** you acknowledge it. On reconnect the client sends the last number it saw and reads the rest from storage. The pub/sub push is only the fast path.

Order matters during catch-up:

```
1. subscribe to live events and buffer them
2. read history after last_seen_seq
3. apply history, then the buffer, skipping sequence numbers already applied
```

Reading history first and subscribing second leaves a gap where messages vanish.

## Choosing and trade-offs

Choose at each boundary, not once.

| Boundary | Default | Switch when |
|---|---|---|
| Public API | HTTP with JSON | Clients need push |
| Service to service | gRPC | The team or tooling favours plain HTTP, or payloads are tiny and few |
| Server updates | SSE | Clients send frequently on the same channel |
| Interactive | WebSocket | Traffic is one way, so SSE is simpler |
| Live voice and video | UDP-based media | Networks block UDP, so relay over TCP |

Streaming moves the cost from requests to **held state**. Ten million idle sockets send few messages but use memory, file descriptors and load balancer entries, and must all reconnect if something fails. If each connection takes about 64 KB of buffers, 100,000 need about **6.4 GB** before any application data. Measure your own figure, since it depends on runtime and TLS settings.

A [video call](/system-design/problems/83-video-conferencing-zoom) shows the split well: reliable WebSocket for signalling, UDP-based SRTP for media, because waiting to resend an old frame only adds delay. The wider comparison is in [real-time delivery](/system-design/core-concepts/39-real-time-delivery-websocket-sse-and-polling).

### DNS, Anycast and service discovery

A client asks a resolver for a name, and the resolver often answers from cache. **Geo-DNS** returns different addresses by location, but it sees the resolver's location, which can be far from the user with a public resolver. An extension called EDNS Client Subnet passes more location detail where supported, at some cost to privacy and caching.

**TTL is a caching hint, not a guarantee.** Resolvers, operating systems and applications may keep an answer longer, and open connections do not move when a record changes. A 30 second TTL does not mean failover in 30 seconds. Traffic drains gradually.

**Anycast** announces one IP address from many sites, and internet routing (BGP) picks a route to one. It brings connections to a nearby edge and can withdraw a failed site. The chosen route is not always the fastest.

Inside your own network, use a **service registry** or pushed endpoint updates for quick removal of unhealthy servers. An [API gateway](/system-design/problems/110-api-gateway-kong) keeps its last good routing table if the control plane fails: configuration changes stop, traffic continues. See [proxy patterns](/system-design/core-concepts/15-proxy-and-reverse-proxy-patterns).

## Failure modes

- **Timeout.** The outcome is unknown. The request may have run. Retry only with an idempotency key or a safe method.
- **Half-open connection.** One side is gone and the other has not noticed. TCP keepalive can be slow, so send heartbeats and expire silent sessions.
- **Slow consumer.** A client reads slower than you write. Bound each socket's buffer, then drop or merge throwaway updates, force a resync, or disconnect.
- **Gateway death.** Tens of thousands reconnect together and all read history. Use exponential backoff with random jitter.
- **Duplicates.** TCP keeps order on one connection. It does not stop a retry from applying twice. Give commands and events IDs and process them idempotently.
- **Big payloads on a control channel.** A file on a WebSocket blocks small messages. Upload it to object storage and send a reference.
- **Stale DNS.** Some clients keep using the old address. Keep it answering, or make it fail fast.

Security and flow control sit outside the protocol name: TLS, authorisation, quotas, payload limits, [backpressure](/system-design/core-concepts/37-backpressure-and-load-shedding) and tracing decide whether it survives production.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "WebSocket for real time" | "Updates are one way here, so SSE, with event IDs for resume" |
| "WebSocket guarantees delivery" | "I persist first and the client catches up by sequence number" |
| "gRPC everywhere" | "gRPC inside, HTTP and JSON for browsers and partners" |
| "DNS failover takes 30 seconds" | "DNS drains slowly, so health checks at the load balancer do the fast part" |
| "HTTP is stateless so there is no state" | "Any server can take a request, and state lives in shared stores" |

## 60-second recall

- **Ask:** who starts, can it cache, how long, what on drop, what if slow.
- **HTTP:** public contracts and caching. `POST` needs idempotency to retry.
- **gRPC:** typed internal calls, deadlines, balance per request.
- **SSE** for server push, **WebSocket** for two-way, polling for rare updates.
- **Reconnect:** subscribe, backfill by sequence, deduplicate.
- **DNS:** picks an endpoint, caches unpredictably, moves no open connection.

:::depth Senior | The gRPC load balancing surprise | Ten servers behind a balancer, and one of them does all the work.
A service calls another over gRPC through a layer 4 load balancer. The balancer picks a backend when a connection opens. gRPC opens one connection and multiplexes thousands of calls on it, so every call from that client lands on one backend. Scaling the backend from 3 to 10 changes nothing, because no new connections are being opened.

There are three fixes. A **layer 7 proxy** (Envoy is a common choice) understands HTTP/2 and balances each call. **Client-side balancing** has the client resolve all backend addresses and spread calls itself, which saves a hop but puts logic in every client. A **maximum connection age** on the server closes connections periodically so clients reconnect and spread out, which is crude but cheap.

Set the connection age with jitter, or every client reconnects at the same moment. Long streaming calls need a grace period so they are not cut in half.

The same trap applies to WebSocket after a scale-out: old connections stay where they are. New capacity helps only new connections unless you drain the old ones gradually.
:::

:::depth Senior | What HTTP/3 and 0-RTT actually buy | Fewer round trips and no shared stall, with one replay trap.
HTTP/2 runs many streams over one TCP connection. TCP does not know about streams, so one lost packet holds back all of them until it is resent. QUIC tracks streams itself, so a loss delays only the stream it belonged to. The gain shows on lossy mobile networks and is small on a clean data centre link.

QUIC also merges the transport and TLS handshakes, so a new connection needs one round trip instead of two. A returning client can send data in the very first packet (0-RTT).

That first packet can be **replayed** by someone who captured it. Allow it only for requests that are safe to repeat, such as a `GET`, and never for a payment or an order.

QUIC connections are identified by an ID rather than by address and port, so a phone can move from Wi-Fi to mobile data without reconnecting. Some networks block UDP, so clients keep HTTP/2 as a fallback.
:::

:::depth Staff | Deadlines should shrink as they travel | An inner service should not work on a request its caller has abandoned.
A user request has 800 ms. The gateway spends 50 ms and calls the order service, which calls pricing, which calls inventory. If each hop uses its own fixed 1 second timeout, inventory can still be working long after the user has seen an error, and every retry piles on more abandoned work.

Pass the **remaining** budget instead. gRPC does this with deadlines when the context is propagated. Over plain HTTP you carry it in a header. Each service subtracts what it spent and refuses to start if too little is left.

Budget the retries inside the same deadline. One retry after 300 ms fits in 800 ms, three do not. Retry at a single layer, only on errors that suggest another attempt might work, and only for operations that are idempotent.

Cancellation completes the picture. When the caller gives up, downstream queries should stop. A database query that keeps running after its caller left holds a connection that a live request needs.
:::
