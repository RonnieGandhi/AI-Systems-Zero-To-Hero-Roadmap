A load balancer spreads requests over many servers. An API gateway is a load balancer that also understands your API: it checks who is calling, limits how often, and picks the service that should answer.

> **The answer in 30 seconds.** Put a gateway at the edge for the concerns every service shares: TLS, authentication, rate limits, routing, timeouts and metrics. Keep business rules and fine-grained permissions inside the services. Run several stateless instances behind a network load balancer, remove unhealthy backends automatically, and retry only idempotent requests within a budget.

## When to reach for it

| You need | Use | Think twice when |
|---|---|---|
| Spread TCP or UDP connections, very high volume | Layer 4 load balancer | You must route on path or header |
| Route by path, host or header, balance HTTP requests | Layer 7 load balancer or proxy | You need raw protocol passthrough |
| Auth, rate limits, API keys, versioning for many services | API gateway | One service with one client |
| Retries, mutual TLS and tracing between services | Service mesh | A shared client library is enough |
| Shape responses for one kind of client | A backend-for-frontend service | The gateway would fill up with business logic |

In an interview, draw one box labelled "gateway", say what it does in one sentence, and move on unless the question is about it.

## How it works

### Layer 4 and layer 7

A **layer 4** balancer sees addresses and ports. It forwards a whole connection to one backend without reading it. It is cheap and fast and works for any protocol.

A **layer 7** proxy terminates the connection and reads the request. It can send `/search` to one service and `/orders` to another, and balance each request separately.

This difference bites with gRPC and HTTP/2. They send many requests over one long-lived connection, so a layer 4 balancer pins all of them to the backend chosen at connect time. New servers stay idle. Balance at layer 7, or have the client do it. See [HTTP, gRPC and WebSocket](/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns).

### One request through the edge

```board
title: The edge of the system
client [0,0] white: Client
l4 [1,0] white: Network balancer | layer 4 | spreads connections
gw [2,0] green: API gateway | TLS, auth, limits | routes by path
orders [3,0] blue: Order service | serves /orders | checks ownership
search [3,1] blue: Search service | serves /search
limits [2,1] yellow: Limit counters | shared store
config [1,1] purple: Route config | versioned rollout

client -> l4
l4 -> gw
gw -> orders
gw -> search
gw -> limits: count
config ..> gw: push
```

A typical order of work:

1. Terminate TLS.
2. Reject oversized or malformed requests.
3. Authenticate: verify the token or API key.
4. Apply rate limits.
5. Match a route and pick a healthy backend.
6. Forward with a deadline, a request ID and the verified identity.
7. Record status and latency.

```yaml
routes:
  - match: { path_prefix: /v1/orders }
    upstream: order-service
    auth: jwt
    rate_limit: { per: user, limit: 100, window: 1m }
    timeout: 2s
    retries: { attempts: 1, methods: [GET] }
```

This is illustrative. Envoy, NGINX, Kong and cloud gateways each have their own format.

### What belongs at the gateway

The gateway can confirm that a token is valid and names user 7. It usually cannot know whether user 7 owns order 42. **That check belongs in the order service.**

Two rules that are easy to miss:

- Strip identity headers such as `X-User-Id` from incoming requests, then set them yourself. Otherwise a caller can claim to be anyone.
- Services must not trust those headers from just anywhere. Restrict who can reach them, or use mutual TLS or a signed internal token.

### Choosing a backend

| Method | How it picks | Good when |
|---|---|---|
| Round robin | Next in turn | Requests cost about the same |
| Least requests | Fewest in flight | Request cost varies |
| Two random choices | Pick two, take the less loaded | Many balancers with partial information |
| Consistent hashing | By a key such as user ID | Backends cache per key |
| Weighted | By assigned share | Mixed machine sizes, canary releases |

My default is two random choices on least requests. It avoids the herd where every balancer sends to the same "emptiest" server.

Hashing gives cache affinity, not a guarantee. When the set of backends changes, some keys move, and a very popular key still lands on one server. See [load balancing algorithms](/system-design/core-concepts/14-load-balancing-algorithms) and [consistent hashing](/system-design/core-concepts/05-consistent-hashing).

### Health checks

**Active** checks probe an endpoint on a schedule. **Passive** checks, or outlier detection, watch real traffic and eject a backend that keeps failing.

```
probe every 5 s, unhealthy after 3 failures  ->  about 15 s to notice
```

During those seconds users see errors, so combine both kinds.

Separate **liveness** (restart me) from **readiness** (send me traffic). Be careful with readiness checks that call the database. One database hiccup marks every instance unready at once, and you have turned a slow page into a full outage. Many balancers then send traffic to all backends anyway, on the grounds that trying is better than certain failure.

## Scaling and failure

### The gateway must not be the single point of failure

Run several instances across zones, keeping no per-user state in them. Put DNS or anycast and a layer 4 balancer in front. Size for the loss of a whole zone: with three zones, the other two must carry the peak, so each normally runs at no more than about two thirds.

Cloud gateways have their own limits. AWS API Gateway, for example, has a request timeout of about 29 seconds by default and a payload limit of 10 MB. Large uploads should go [straight to object storage](/system-design/technologies/object-storage-and-edge), not through the gateway.

### Timeouts and retries

Every hop needs a timeout, and inner timeouts must be shorter than outer ones. Pass the remaining deadline along so a service does not work on a request the caller has abandoned.

Retries multiply. Three attempts at the client, gateway and service give 27 calls to a struggling database.

- Retry at one layer only.
- Retry only idempotent requests, or ones carrying an idempotency key.
- Back off with jitter.
- Cap retries with a **budget**, such as 10% of normal traffic.

A gateway timeout on `POST /payments` does **not** mean the payment failed. Return an error that lets the client ask for the status, or retry with the same key.

### Overload

When a backend slows, requests pile up and the gateway runs out of connections for everyone. Cap concurrent requests per backend so one slow service cannot take the others down. Fail fast with `503` once the cap is reached, and open a circuit breaker on repeated failure. See [circuit breakers and bulkheads](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads) and the [circuit breaker](/system-design/problems/85-circuit-breaker) design.

### Rate limits across many instances

| Approach | Accuracy | Cost |
|---|---|---|
| Each instance counts locally with its share | Rough, depends on even spread | Free |
| Shared counter in Redis | Close | A network call per request |
| Local tokens refilled in batches from a central store | Bounded overshoot | Cheap, more complex |

If the shared store is down, decide per route. Let public reads through with a local limit. Refuse login attempts and expensive operations. The [rate limiter](/system-design/problems/02-api-rate-limiter) design goes deeper.

### Draining and long connections

Before removing a server, stop sending it new requests and let in-flight ones finish. A new server should ramp up gradually while its caches and pools warm.

WebSockets stay on one backend for hours. Adding servers does not move them, and a deployment drops them all at once. Close connections in small batches, and have clients reconnect with random delay. See [real-time delivery](/system-design/core-concepts/39-real-time-delivery-websocket-sse-and-polling).

### Configuration is the biggest risk

A bad route or auth rule reaches every request at once. Validate it, roll it to a few instances first, compare error rates, then continue. Keep the previous version ready, and have instances keep their last good configuration if the control plane is unavailable.

## When not to use it

- Internal calls between two services do not need to leave through the public gateway and come back.
- A single application behind a load balancer needs no separate gateway.
- Do not put joins, price rules or workflows in gateway plugins. They are hard to test and every team shares the blast radius.
- Very large or long byte streams, such as video, belong on a [CDN](/system-design/core-concepts/16-cdn-and-edge-delivery) or direct transfer.

See the [API gateway](/system-design/problems/110-api-gateway-kong) and [load balancer](/system-design/problems/30-load-balancer) designs.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "The gateway handles auth, so services are safe" | The gateway authenticates, each service authorizes |
| "Round robin across servers" | Say what varies: request cost, connection length, cache affinity |
| "Retry failed requests" | Idempotent only, one layer, with a budget and backoff |
| "Sticky sessions for state" | Keep state in a shared store so any server can answer |
| "Health check returns 200" | Readiness, passive ejection and draining |
| "One load balancer" | Redundant instances in several zones |

## 60-second recall

- **L4** forwards connections, **L7** understands requests.
- **Gateway:** TLS, authentication, limits, routing, observability.
- **Not the gateway:** business rules and ownership checks.
- **Picking:** two random choices by default, hashing for affinity.
- **Health:** active plus passive, then drain.
- **Retries:** one layer, idempotent, budgeted.
- **Risk:** configuration changes and connection exhaustion.

:::depth Senior | Tokens at the edge | Fast verification and fast revocation pull in opposite directions.
A signed token such as a JWT can be verified with a public key, with no lookup. That is why gateways like it. The catch is that it stays valid until it expires. Log a user out or ban them, and the token still works.

The usual answer is a short lifetime, a few minutes to an hour, with a refresh token that the auth service can revoke. Where immediate cut-off matters, push a small deny list of token IDs to gateways, or check an opaque session token against a fast store and pay the lookup.

Cache the signing keys and refresh them in the background. Fetch a new key when a token names an unknown key ID, but rate limit that fetch, or a flood of junk tokens becomes a flood of calls to your auth service.

Check the issuer, the audience and the expiry, not only the signature. Accept only the algorithms you expect. A token issued for one API should not open another. The [auth system](/system-design/problems/76-auth-system-oauth-sso) design covers issuing them.
:::

:::depth Senior | Slow is worse than dead | A dead backend is removed. A slow one collects work.
A backend that answers in 5 seconds still passes a health check. With round robin it keeps receiving its share, and requests stack up until the gateway holds thousands of them.

Little's law shows the cost. In flight equals rate times duration. At 1,000 requests a second per backend and 50 ms each, you hold 50 requests. At 5 seconds you hold 5,000.

Least-requests balancing helps, because the slow backend looks busy and gets less. Add a per-backend concurrency cap, a timeout based on real latency percentiles, and outlier detection on latency as well as errors.

One trap with least-requests: a backend that fails instantly has nothing in flight and attracts everything. Outlier detection on errors must eject it.

Limit how much of the fleet can be ejected. If half your servers look slow, the problem is probably a shared dependency, and removing them only overloads the rest.
:::

:::depth Staff | Routing across regions | Getting users to a region is a different layer of the same problem.
DNS can answer with different addresses by location or health. It is simple, but resolvers and clients cache answers, so failover takes minutes for some users even with a short TTL.

Anycast announces one address from many places, and network routing delivers each client to a nearby point. It shifts traffic quickly and is what CDNs and global balancers use.

The hard part is not the routing. It is the data. Sending a user to another region helps only if that region can serve them. Stateless reads move easily. Writes need a home region per account, and a failover plan that accepts some replication lag or blocks writes until the old home is confirmed stopped.

Do not fail over automatically on a single probe. A partial network fault can make two regions each think the other is down. Require agreement from several vantage points, move traffic in steps, and check the receiving region has headroom before you send it double load. See [multi-region and disaster recovery](/system-design/core-concepts/38-multi-region-and-disaster-recovery).
:::
