Every request to the company passes through this box, so anything slow or fragile you put in it becomes everyone's problem. The interview is really about what you keep out of the request path.

> **The answer in 30 seconds.** Split it in two. A control plane stores, validates and versions configuration, then pushes snapshots to a fleet of event-loop proxies. Each proxy authenticates, rate limits and routes from memory, and makes a network call only when a limit has to be exact.

## Functional requirements

1. Route each request to a backend service by host, path and headers.
2. Authenticate callers and enforce per-client and per-IP limits.
3. Balance across healthy instances, with timeouts, safe retries and circuit breaking.
4. Change routes and policies without restarting proxies or cutting open connections.

**Out of scope:** service-to-service traffic inside the cluster (a service mesh), resource-level authorization (the backend owns it) and billing.

**Ask before designing:** how much latency may the gateway add, must any rate limit be exact, and who is allowed to write plugins?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Added latency | p99 under 5 ms, not counting the backend | Decide from memory, not from a database |
| Scale | 5 million requests per second, 50 million open connections | Horizontal fleet, non-blocking I/O |
| Availability | 99.999% | Keeps serving when the control plane is down |
| Config propagation | p99 under 100 ms as a goal to benchmark | Push, not poll |
| Safety | A bad config or a dead backend stays contained | Versions, canaries, breakers |

## Capacity estimates

Take 2,000 proxy nodes, 2 KB requests, 2 KB responses and 100,000 routes at about 1 KB of config each.

| Estimate | Working | So what |
|---|---|---|
| Per node | 5M ÷ 2,000 = 2,500 requests per second | Modest CPU load for a modern proxy |
| Connections per node | 50M ÷ 2,000 = 25,000 | A thread per connection is out |
| Bandwidth | 5M × 4 KB = 20 GB per second, or 10 MB per second per node | Bytes are not the problem |
| Full config push | 100K × 1 KB × 2,000 nodes = 200 GB | Send only what changed |
| Exact limit on every request | 5M Redis decisions per second, about 50 shards at 100K each | Reserve exactness for the routes that need it |

Say this aloud: **the expensive part is not proxying bytes, it is anything that needs a network call per request.** The method is in [back-of-the-envelope estimation](/system-design/core-concepts/01-back-of-the-envelope-estimation).

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Route | Match rules, target service, plugins, timeout, version | Host and longest path prefix |
| Snapshot | One validated, numbered build of all routes and policies | Config version |
| Upstream | Healthy endpoints and breaker state, in each proxy's memory | Service name |
| Signing keys | The identity provider's public keys, cached from its JWKS endpoint | Key id in the token header |
| Token bucket | Tokens left and last refill time, in Redis | Scope, client id and route id |

```
PostgreSQL (truth for configuration)
  routes      (id, host, path_prefix, service, timeout_ms, plugins, version)
              UNIQUE (host, path_prefix)
  policies    (id, route_id, kind, settings, version)
  snapshots   (config_version, content, status, created_by)
  changes     (seq, route_id, config_version)      -- outbox, same transaction

Redis (counters only)
  bucket:{client}:{route}    tokens, last_refill     with an expiry

Proxy memory (and last good copy on local disk)
  route tree: host -> path radix tree       services -> endpoints
```

The unique key stops two teams claiming the same path, which would otherwise make routing depend on load order.

## API design

```
POST /admin/routes          Idempotency-Key
PUT  /admin/routes/{id}     If-Match: {version}        412 on conflict
POST /admin/rollback        { "toVersion": 41 }        published as a new version
```

The data plane has no API of its own. It forwards yours, and adds predictable errors: 401 for a bad token, 403 for a missing scope, 429 with `Retry-After`, 502 when it cannot connect, 503 when no backend is usable, 504 when the backend times out.

A 504 means **unknown**. The backend may have done the work, so the gateway must not replay a `POST` unless the client supplied an idempotency key that the backend honours.

## High-level design

### Where does a proxy get its answers?

| | Look it up per request | Push it into memory |
|---|---|---|
| Added latency | A database or auth service call each time | Microseconds |
| If that system is down | All traffic fails | The last good snapshot keeps serving |
| Freshness | Immediate | A short delay while a change spreads |
| Choose it for | Exact shared counters | Routes, policies, signing keys, endpoints |

**My advice:** push everything you can into memory, and treat each remaining per-request call as a decision you have to defend. Only strict rate limiting passes that test.

> The split between the two planes is covered in [Gateways and Load Balancing](/system-design/technologies/gateway-and-load-balancing), and proxy layers in [Proxies](/system-design/core-concepts/15-proxy-and-reverse-proxy-patterns).

### Draw this

```board
group green Data plane: edge lb gateway services
group blue Control plane: admin control db

edge [0,0] white: CDN and WAF | absorbs floods | blocks known attacks
lb [1,0] white: Load balancer | one set per region
gateway [2,0] green: Gateway nodes | TLS, JWT, limit, route | config and keys in memory
services [3,0] blue: Backend services | check resource ownership

admin [1,1] white: Admin API | RBAC and versions
control [2,1] blue: Config server | validate, canary, push
redis [3,1] yellow: Redis | strict token buckets
db [1,2] yellow: PostgreSQL | routes and policies

edge -> lb
lb -> gateway
gateway -> services: mTLS
gateway -> redis: limit
admin -> db: save
db ..> control: changes
control ..> gateway: push
```

On a real whiteboard, build it up in this order:

1. **One reverse proxy** with a static route file.
2. **More traffic:** many identical proxies behind a regional load balancer.
3. **Routes change hourly:** add the control plane, which pushes versioned snapshots.
4. **Policy at the edge:** JWT checks in memory, then limits, with Redis only where exactness matters.

### One request, end to end

`POST /v1/orders` arrives. The order of the steps matters: cheap rejections come first.

1. The proxy terminates TLS, or accepts re-encrypted traffic from the WAF.
2. It matches host and path in the route tree. No match is a 404 with no further work.
3. It deletes any identity headers the client sent.
4. It verifies the token with a cached public key and checks scopes.
5. It takes a token from the client's bucket, locally or in Redis.
6. It picks a healthy instance whose breaker is closed, preferring the less busy of two chosen at random.
7. It forwards over mTLS with its own identity headers and a deadline.
8. It streams the response back and records latency and status for the route.

## Deep dives

### How do you rate limit across 2,000 nodes?

**The obvious approach** is a counter on each node with "1/2000 of the limit". For 100 requests a minute that is 0.05 tokens per node, and clients never spread evenly anyway.

**Instead**, keep a [token bucket](/system-design/core-concepts/13-redis-patterns-for-interview-systems) in Redis, updated by one Lua script:

```
now      = redis TIME                      -- not each gateway's clock
tokens   = stored tokens, or burst if the key is missing
tokens   = min(burst, tokens + (now - last_refill) * rate)
allowed  = tokens >= 1
if allowed: tokens = tokens - 1
save tokens and now, expire after twice the refill time
return allowed
```

The script makes it atomic, so two nodes cannot spend the same token. Reading and writing in two commands would let both see the last one. Shard by client key.

That costs a network round trip, around 1 ms of a 5 ms budget. So offer two modes per route:

| Mode | How | Use for |
|---|---|---|
| Strict | Ask Redis on every request | Login, payments, paid quotas, small limits |
| Leased | A node takes a batch of tokens and spends it locally | High limits, such as 50,000 per second |

With batches of 100, a 50,000 per second limit needs 500 Redis calls a second instead of 50,000. Leasing from the central bucket keeps the total from being exceeded but can strand unused tokens on idle nodes. Counting locally and reporting later can overshoot. Say which one you mean, and how far it can be off.

**What breaks next:** Redis is slow. Give the check a timeout of a few milliseconds and decide per route whether a timeout allows or rejects.

### How do you change routes without dropping connections?

**The obvious approach** is to write a new config file and restart. Across 2,000 nodes holding 25,000 connections each, that drops millions of connections per deploy, and routes change many times a day.

**Instead**, the control plane validates and saves the change with an outbox row in the same transaction, so a crash cannot leave one saved and never pushed. The config server builds a snapshot with a higher version and sends the **difference** to the proxies, using xDS in Envoy. Each proxy builds the new routing table beside the old one and swaps a pointer. Requests in flight finish on the old table, and client connections stay open. Some changes, such as a new listener, need old workers to drain.

Order matters between related objects. A new route that arrives before its backend's endpoints returns 503. Send the service and endpoints first, then the route, and remove in the reverse order.

Versions only move forward: the config server never sends an older one. Envoy treats the version as an opaque string, so that ordering is your job. It stops a slow publisher undoing a newer change, and it means **a rollback is a new version with old contents**.

```diagram
save v42 --> canary nodes --ack, healthy--> one region --> all nodes
                  |
                  +-- reject or error spike --> publish v43 = old contents
```

**What breaks next:** a config that is valid and wrong, such as every route pointing at staging. Schema checks pass, which is why the canary watches error rate and latency before widening. If the control plane itself dies, changes stop and traffic does not.

### How do you authenticate without calling the user service?

**The obvious approach** looks up a session on every request. That is 5 million lookups a second and a dependency whose failure takes down every API.

**Instead**, verify the JWT signature with the cached public key, then check issuer, audience, expiry, not-before and scopes. It costs CPU in the tens of microseconds and no network. Accept only the signing algorithms you configured, never whatever the token header asks for.

Then do the step people forget: **delete any identity headers the client sent**, add your own, and forward over mTLS. Otherwise a client sends `X-User-Id: 1` and becomes user 1. Backends trust those headers only from the gateway, and still check that this user owns this order.

**Key rotation:** publish the new key before signing with it, and keep the old one until its tokens expire. On an unknown key id, fetch the keys again, but at most once every few seconds. Otherwise tokens with random ids turn your gateway into an attack on the identity provider.

**The price is revocation.** A signed token stays valid until it expires, so keep lifetimes short, and push a small deny list with the config for emergencies.

If the key endpoint is down, keep using cached keys. Authentication still fails closed: no valid signature, no entry.

### What happens when a backend gets slow?

**The obvious approach** waits for the backend and retries failures. A slow backend is worse than a dead one. A node sending 2,500 requests a second to a backend that takes 50 ms has 125 in flight. At 10 seconds it has 25,000, each holding memory and a connection, and unrelated routes starve.

**Instead**, stack four limits:

- **Deadline** on every request.
- **Concurrency cap** per backend, so one service cannot use up the node. Over the cap, reply 503 at once.
- **Breaker** per backend, with a minimum request count so two failures do not open it.
- **Retry** only safe or explicitly idempotent requests, only before any response byte reaches the client, and only to a different healthy instance.

```diagram
CLOSED  --(failure rate over 50% in 10 s)-->  OPEN        fail fast with 503
OPEN    --(cool-down ends)---------------->  HALF-OPEN   let a few probes through
HALF-OPEN --(probes succeed)-------------->  CLOSED
HALF-OPEN --(a probe fails)--------------->  OPEN
```

**Why the retry budget:** if the gateway, the service and its client library each try 3 times, one user request can become 27 calls on a database that is already struggling. Cap retries at, say, 10% of requests.

**Choosing the instance matters too.** Round robin keeps sending an equal share to the one instance stuck in a long garbage collection. Picking two healthy instances at random and taking the one with fewer requests in flight steers away from it, with no coordination between nodes. A newly started instance has no requests and would attract a burst, so ramp its weight up over a few seconds.

**What breaks next:** each of 2,000 nodes has its own breaker. Even one probe each is 2,000 requests at a recovering service, so jitter the cool-down and ramp traffic back gradually.

> The full pattern is in [Circuit Breakers](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads).

### What breaks, and what happens next?

| Failure | What callers see | How you recover |
|---|---|---|
| A gateway node dies | Its connections reset | Load balancer removes it, clients reconnect |
| Control plane or database down | Nothing | Proxies serve the last snapshot, changes wait |
| Node restarts during that outage | Nothing, if prepared | Load the last good snapshot from local disk |
| Redis down | Depends on the route | Fail closed for login, capped local bucket elsewhere |
| Backend slow | Fast 503 or 504 on its routes only | Deadline, concurrency cap, breaker |
| Plugin hangs | Requests on that worker stall | Time limits, disable the plugin, roll back |
| Bad config shipped | Errors on the canary | Stop the rollout, publish the old contents |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Config pushed to memory | No per-request lookup, survives control plane outage | Changes are briefly inconsistent across nodes |
| Leased token batches | Almost no Redis traffic | Stranded tokens, poor fit for small limits |
| Offline JWT checks | No auth service in the path | Slow revocation |
| Inline plugins | Low latency | A bad plugin can stall the worker it runs on |
| One shared gateway | One place for policy | One place that can take everything down |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "The gateway reads routes from the database" | Proxies route from an in-memory snapshot that is pushed to them |
| "Rate limit with a counter on each node" | Name strict or leased mode, and the error bound |
| "Retry on failure" | Retry idempotent requests only, within a budget |
| "The gateway handles authorization" | It authenticates. The backend decides who owns the resource |
| "If Redis is down we allow everything" | Fail open for some routes with a local cap, fail closed for login and payments |

**How deep to go:** with one to two years of experience, a clear routing, auth and rate limit path with sensible failure behaviour is a strong answer. Senior candidates are expected to split the planes and discuss config safety unprompted.

## 60-second recall

- **Shape:** control plane pushes versioned snapshots, data plane decides from memory.
- **Per node:** 2,500 requests per second and 25,000 connections, on event loops.
- **Limits:** Lua token bucket when exact, leased batches when approximate is fine.
- **Auth:** verify JWT locally, strip client identity headers, add trusted ones.
- **Backends:** deadline, concurrency cap, breaker, retry budget.
- **Line to remember:** every per-request network call needs a defence.

:::depth Senior | Why event loops, and what breaks them | One blocking plugin freezes thousands of connections.
A thread per connection costs stack memory and context switches. At 25,000 connections and even 512 KB of stack each, that is over 12 GB before any work. An event loop lets one worker per core watch thousands of sockets and work only on those with data.

The catch is that everything on the loop must be non-blocking. A Lua or Wasm plugin that spins on the CPU or makes a synchronous call delays every connection that worker owns. A plugin that takes 5 ms of CPU limits that core to 200 requests a second.

In-process limits help, but they are not strong isolation. For trusted light logic, run inline with CPU time and memory caps where the runtime enforces them. For heavy or untrusted logic, call a separate process with a short timeout and decide up front whether a timeout means allow or deny.

Large bodies are the other trap. Stream them through instead of buffering, which also means a request cannot be retried once its body has been partly sent.
:::

:::depth Senior | What Redis failure should do | The answer is per route, not per system.
Put a short timeout on the limit check, or a slow Redis adds its delay to every request. After repeated timeouts, stop asking for a while, using the same breaker idea you use for backends.

- **Availability matters more** (product listing): fall back to a local bucket with a small fixed cap per node, and alert.
- **Abuse matters more** (login, password reset, paid calls): reject.

Size the fallback cap with the fleet in mind. "10 per second per node" is 20,000 per second across 2,000 nodes, which may be far above the limit you meant to enforce.

A failover to a Redis replica can also lose recent decrements, so even strict mode can overshoot briefly then. If a quota is money (paid API calls), record usage durably from access logs and bill from that, not from the bucket.
:::

:::depth Senior | Health checks on 2,000 nodes | Active probes alone can flood the backend.
Passive checks watch real traffic and eject an instance after repeated errors. Active checks probe on a timer and find recovery, which passive checks cannot, since an ejected instance gets no traffic.

If 2,000 gateways each probe every instance once a second, a single instance receives 2,000 probes a second. Probe from a few checkers and distribute the result with the endpoint list, and let each node add passive ejection locally.

Cap how much of a pool can be ejected, for example half. If every instance looks unhealthy, the health check is probably wrong, or a shared dependency is down and ejecting everything only guarantees failure.

Draining is the other half. When an instance is shutting down, remove it from new picks first, let requests in flight finish, then let it exit. Endpoint updates take time to reach 2,000 nodes, so the instance should keep accepting for a few seconds after it is marked as leaving.
:::

:::depth Staff | Config as the biggest outage risk | A global push is a global failure waiting to happen.
The dangerous config is the one that passes schema checks. Roll out by stage: a few nodes, one region, then the rest, with automatic stop on error rate or latency. Leave time between stages, since some failures need traffic or a cache expiry to appear.

Each proxy should reject a snapshot it cannot load, report the rejection and keep the old one. Persist the last good snapshot to local disk, otherwise a node that restarts during a control plane outage comes up with no routes.

Limit what one team can break: they may edit routes under their own hosts and prefixes, and global plugins need a second approver.

Also plan for reconnect storms. When the config server restarts, 2,000 nodes ask for state at once, so add jitter and serve deltas.
:::

:::depth Staff | Global traffic and limits across regions | A global limit and low latency fight each other.
Anycast or DNS sends a client to a nearby region, and each region runs its own gateways and Redis.

A single global counter would add a cross-region round trip of tens of milliseconds or more, many times the whole latency budget. Instead give each region a share of the quota and rebalance the shares in the background based on demand. A client that spreads requests across regions can then get slightly more, or be refused while another region has spare tokens.

If a product truly needs one exact global quota, give each client a home region and accept the extra latency for that route only.

When a region is lost, its share is gone until you reassign it, and the surviving regions receive its traffic. Size them for that load, or shed low-priority routes first.
:::
