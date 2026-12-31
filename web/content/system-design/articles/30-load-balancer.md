A load balancer looks like the simplest box on every diagram you have drawn. Now you have to design that box, without letting it become the one thing that takes everything down.

> **The answer in 30 seconds.** Give clients one virtual IP. Spread flows across several identical L4 balancers, which feed a fleet of L7 proxies that end TLS and route requests. Pick backends by fewest requests in flight, remove dead ones using both probes and real traffic, and drain before every deploy.

## Functional requirements

1. Forward TCP and route HTTP to healthy backends.
2. Check backend health and remove failing ones.
3. Drain backends for deploys.
4. Keep a client on one backend when asked.

**Out of scope:** an [API gateway](/system-design/problems/110-api-gateway-kong) with accounts, billing and quotas.

**Ask before designing:** is the traffic HTTP or raw TCP, are connections short or long lived, and do backends hold session state?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Availability | 99.999% in a region, about 5 minutes of downtime a year | No single balancer anywhere |
| Added latency | Under 1 ms at p99 | No remote call on the request path |
| Throughput | 100,000 requests a second, 100 Gbps | A fleet that scales sideways |
| Connections | 500,000 open at once | Small per-connection state |
| Config safety | A bad change must not stop traffic | Versioned config with rollback |

## Capacity estimates

Assume one L7 proxy handles 10 Gbps and 20,000 requests a second with TLS, and there are 500 backends.

| Estimate | Working | So what |
|---|---|---|
| Proxies | Bandwidth needs 10, requests need 5 | Bandwidth sizes the fleet: 15 across three zones |
| Connection table | Even 10 million × 128 bytes ≈ 1.3 GB | Memory is not the problem |
| A dead backend | 100,000 ÷ 500 = 200 requests a second | Each second to notice costs 200 failures |

Say this aloud: **bandwidth sizes the fleet, and detection time sets the damage**. With 15 proxies, losing a zone still leaves the 10 you need.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Pool | Algorithm, health check, routes | Pool id or route rule |
| Backend | Address, weight, state | Pool and backend id |
| Health status | Recent failures, latency, in-flight count | Backend, kept in each proxy |
| Connection entry | Client and chosen backend | Addresses, ports and protocol |

```
config store (versioned, the truth)
  pool: api      algorithm=least_request  health=/health every 5s
  route:         host=api.example.com path=/orders/*  -> pool orders
  backend:       10.0.1.5:8080 weight=2 state=serving|draining

each proxy, in memory (rebuilt after a restart)
  backend -> in_flight, consecutive_failures, ejected_until
  5-tuple -> chosen target                  (L4 connection table)
```

The split matters. What **should** exist comes from the config store. What is **working right now** is each proxy's own observation. Never write a health result back into shared config on the request path, or one confused proxy removes a backend for everyone.

## API design

```
POST /v1/pools/{pool}/backends            {address, weight}
POST /v1/pools/{pool}/backends/{id}/drain {timeout_seconds}
PUT  /v1/pools/{pool}                     {algorithm, health_check, routes}
                                          If-Match: <version>
```

These change configuration, not requests. Each change is checked, versioned and rolled out gradually, so it can be undone. `If-Match` stops two operators overwriting each other. Draining an already draining backend does nothing.

## High-level design

### L4 or L7?

| | L4 (transport) | L7 (application) |
|---|---|---|
| Sees | IP addresses and ports | URLs, headers, cookies |
| Unit it balances | Connections | Requests |
| Work per packet | Very little | Ends TCP and TLS, parses HTTP |
| Choose it for | Databases, games, any non-HTTP protocol | APIs and websites that need routing |

**My advice:** for a large HTTP service, use both. A thin L4 layer gives scale and a stable address, and an L7 fleet behind it gives routing. For a small service, one pair of L7 proxies is enough, so say when you would stop there.

> The pieces are covered in [gateways and load balancing](/system-design/technologies/gateway-and-load-balancing) and [Proxies](/system-design/core-concepts/15-proxy-and-reverse-proxy-patterns).

### Draw this

```board
group green Request path: router l4 l7

clients [0,0] white: Clients | connect to one virtual IP
router [1,0] white: Edge router | spreads flows (ECMP)
l4 [2,0] blue: L4 balancers | several, all active | same lookup table
l7 [3,0] green: L7 proxy fleet | ends TLS, routes | probes + passive checks
dns [0,1] white: DNS or Anycast | picks the region
control [2,1] white: Control plane | versioned config | drains backends
backends [3,1] blue: Backend pool | stateless servers
sessions [3,2] yellow: Session store | shared, so any backend works

clients -> dns: lookup
clients -> router
router -> l4
l4 -> l7
l7 -> backends: requests
backends -> sessions
control ..> l4: config
control ..> l7
control ..> backends
```

Build it in this order:

1. One proxy in front of a pool, with health checks.
2. A second proxy, so the balancer can die.
3. A router spreading flows over many L4 balancers when one pair is too small.
4. DNS or Anycast when there is more than one region.

The dashed lines carry configuration, not requests. If the control plane is down, the proxies keep serving with the last good configuration.

### One request, end to end

1. The client resolves the name and gets the virtual IP of a nearby region.
2. The edge router hashes the addresses and ports and picks one L4 balancer. Every packet of the flow takes the same path.
3. The L4 balancer hashes the same five values into its lookup table and forwards the packet, unchanged inside a tunnel, to one L7 proxy.
4. The proxy completes the TCP and TLS handshakes. It now sees HTTP.
5. It matches host and path to a pool, then picks a backend with the fewest requests in flight.
6. It sends the request over a kept-alive connection and adds headers for the client address and a request id.
7. It streams the response back and records latency and status against that backend.
8. Replies go from the proxy to the client directly, skipping the L4 tier.

## Deep dives

### Which backend gets the next request?

**The obvious approach** is round robin. It assumes every request costs the same. Mix 5 ms reads with 2 second reports and one backend collects several reports while its neighbours idle, yet it still gets the same share.

| Method | Good for | Weakness |
|---|---|---|
| Round robin | Identical servers, identical requests | Slow requests pile up unevenly |
| Least requests in flight | Mixed request costs | A new, empty server looks best |
| Two random choices, take the less busy | Many balancers acting independently | Slightly less even |
| Hash of a key | Caches and sessions | Hot keys stay hot |

Default to **least requests in flight, weighted by capacity**: pick the lowest `in_flight ÷ weight`. A slow or sick server holds its requests longer, so it is automatically given fewer.

With many proxies, each sees only its own counts. At 100,000 requests a second and 50 ms each, 5,000 are in flight, about 10 per backend and under one per backend per proxy. If every proxy picks "the" least busy server, they all see zeros and rush to the same ones. **Two random choices** fixes this: pick two backends at random and take the less busy. It avoids the worst case of pure random with no shared state.

**The trap:** HTTP/2 and gRPC send many requests over one long connection. An L4 balancer places that connection once, so one backend can receive all of its requests. Balance such traffic at L7, per request.

> See [load balancing algorithms](/system-design/core-concepts/14-load-balancing-algorithms).

### Who balances the load balancer?

**The obvious approach** is a pair sharing a virtual IP through VRRP: the standby takes the address within seconds. It is simple, but only one does the work, and connections it tracked are lost unless the two share them.

To scale out, let the router spread flows over many active L4 balancers. The risk is that a router reshuffles flows whenever a balancer joins or leaves, and the new one has never seen the connection. So all of them compute the **same choice from the packet itself**, with a lookup table such as Maglev's:

```
table has M slots (a prime, e.g. 65537)
each proxy gets its own preference order over the slots, from two hashes of its name
proxies take turns claiming their next preferred free slot until none is free
packet:  proxy = table[hash(src, sport, dst, dport, proto) % M]
```

Taking turns gives every proxy an almost equal number of slots. Removing one mostly reassigns only its slots. So a flow that moves to another balancer still reaches the same proxy, with no shared state, as long as the set of proxies has not changed.

**What breaks:** the proxy set changes too, during a deploy. A few slots move, and those connections would be reset. Each balancer therefore also keeps a connection table and prefers it over the lookup table. A flow is lost only if its balancer and its slot both change at once.

> The same idea protects caches in [Consistent Hashing](/system-design/core-concepts/05-consistent-hashing).

### How do you know a backend is dead?

**The obvious approach** is one probe that removes the server on failure. One dropped packet then ejects a healthy backend, and it flaps in and out.

Use two signals, each with a threshold.

- **Active probes:** call `/health` every 5 seconds with a 2 second timeout. Three failures remove it, two successes bring it back.
- **Passive checks:** watch real requests, and eject a backend after several failures in a row, for a period that grows if it keeps happening.

Work out the probe delay honestly. If the backend hangs just after a good probe, the third failed probe starts 15 seconds later and times out at about **17 seconds**. At 200 requests a second, up to 3,400 requests can reach a dead server in that time, which is why passive checks matter. A server that returns errors fails five real requests in 25 ms. A hanging one is only seen when your request timeout fires, so keep that tight.

Keep `/health` shallow. If it queries the database, one database hiccup marks every backend dead at once. Also cap how much of the pool can be ejected, say 10% by passive checks. If the checks say almost everything is down, suspect the check, spread traffic over everyone and shed excess load rather than crush the few survivors.

### Can you retry a failed request?

**The obvious approach** retries anything that failed, up to three times. When a pool is struggling, that triples its traffic. Stack three layers that each try three times and one user click becomes 27 attempts.

A refused connection never reached the application, so retry it elsewhere. A timeout means **unknown**: the order may already be placed.

| Failure | Retry? |
|---|---|
| Connect refused or reset before anything was sent | Yes, on another backend |
| Timeout or reset after the request was sent | Only safe methods, or with an idempotency key the backend honours |
| `503` with a retry hint | Yes, after the hint, within budget |
| A response already streaming to the client | No |

Set a retry budget, such as retries never exceeding 10% of live requests. Retry at one layer only, and give each request a deadline that attempts share. See [retries and circuit breakers](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads).

### How do you deploy without dropping requests?

**The obvious approach** restarts servers and lets health checks notice. Every restart then costs those 17 seconds of errors.

```diagram
┌─────────┐ drain  ┌──────────┐ requests done  ┌─────────┐ healthy  ┌─────────┐
│ HEALTHY │───────▶│ DRAINING │───────────────▶│ STOPPED │─────────▶│ WARMING │
└─────────┘        └──────────┘                └─────────┘          └────┬────┘
      ▲                                                                  │ ramp up
      └──────────────────────────────────────────────────────────────────┘
```

1. Mark the backend **draining**. It gets no new requests.
2. Let requests in flight finish, up to a timeout such as 30 to 300 seconds. Close idle keep-alive connections, and send `GOAWAY` on HTTP/2.
3. Stop it, deploy, and wait for health checks to pass.
4. **Ramp traffic up slowly**, for example by raising its weight over a minute. A cold server with empty caches falls over if least requests sends it everything.

WebSockets do not end by themselves. Ask clients to reconnect, spread over time, or they all return in the same second. Deploy in small batches, and stop if the new version's error rate rises.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| A backend hangs | Some slow or failed requests | Passive checks eject it, safe requests retry |
| An L7 proxy dies | Its connections drop, clients reconnect | L4 removes it from the lookup table |
| An L4 balancer dies | A brief stall | The router stops sending to it, others compute the same proxy |
| A zone is lost | Reconnects, no lasting outage | Remaining 10 proxies carry the load |
| Control plane down | Nothing | Proxies serve the last good config. Membership is frozen |
| A bad config is pushed | Errors on whatever it touched | Validate, roll out to a few proxies first, roll back automatically |

The last row causes more real outages than hardware. A config must be checked, applied to a small share, watched, then spread.

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| L4 in front of L7 | Scale plus content routing | Two layers to run and debug |
| Active and active L4 fleet | All capacity in use | Needs router support and consistent hashing |
| Least requests in flight | Slow servers get less work | Each proxy sees only its own counts |
| Aggressive health checks | Faster removal | More false ejections |
| Ending TLS at the proxy | Routing on content, one place for certificates | Proxy CPU, and keys to protect |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Add a load balancer for availability" | Say what happens when the balancer itself dies |
| "Round robin" | Name the traffic, then pick the method |
| "Health checks remove bad servers" | Give the detection time and what fails during it |
| "Retry on another server" | Only if repeating the request is safe |
| "Sticky sessions" | Keep backends stateless, and pin only when you must |
| "DNS will fail over" | Clients cache answers, so it is slow and partial |

**How deep to go:** with one to two years of experience, L4 against L7, a sensible algorithm, health checks and draining are a strong answer. Senior candidates are expected to remove the single point of failure and do the detection arithmetic.

## 60-second recall

- **Shape:** virtual IP, router, L4 balancers, L7 proxies, backends.
- **Pick:** least requests in flight, hash only when you need affinity.
- **L4:** same lookup table everywhere, connection table for existing flows.
- **Health:** probes plus real traffic, about 17 seconds worst case for probes alone.
- **Retry:** safe requests only, with a budget.
- **Deploy:** drain, deploy, check, ramp up.
- **Numbers:** bandwidth sizes the proxies, 15 across three zones.

:::depth Senior | Direct server return | Responses skip the balancer, and it loses the right to read them.
Responses are usually far larger than requests: 1 KB in and 100 KB out is normal for reads. With direct server return, the L4 balancer forwards the request by rewriting only the MAC address, or by tunnelling it. The receiver owns the virtual IP on its loopback interface and replies straight to the client.

The balancer now carries only the inbound direction. It cannot end TLS, edit responses or see how long they took. Rewriting the MAC needs both machines on one network segment. Tunnelling crosses subnets but shrinks the usable packet size, so clamp the TCP segment size or raise the network's frame size.

Between an L4 tier and L7 proxies this is the normal choice, because the proxy still sees everything. Pointing it straight at application servers suits video or downloads, not a typical API, since you give up every L7 feature.

With network address translation instead, both directions pass through the balancer, which is simpler to set up and far more expensive in bandwidth.
:::

:::depth Senior | Affinity, and how it goes wrong | Every form of stickiness fails when its target dies.
**Hashing the client IP** works at L4 but puts a whole office or mobile carrier behind one address onto one backend. **A cookie** set by the L7 proxy is per browser and spreads better. **Hashing a key** such as the user id or document id suits caches and in-memory rooms.

With plain modulo, adding a backend moves almost every session. Use consistent hashing, and bound the load: if the chosen backend is already above, say, 125% of the average, pass to the next. That trades a little affinity for protection against a hot key.

Either way, when the backend dies its sessions move. If they lived only in that server's memory, users are logged out. Store sessions in a shared store, or in a signed token, and treat affinity as a cache warmth optimisation.

If a backend truly owns state, do not silently route elsewhere. Return an error until ownership has moved, or two servers will both believe they own it.
:::

:::depth Senior | Running out of ports | A proxy can exhaust connections while every server is idle.
A connection is identified by source address and port plus destination address and port. From one proxy address to one backend address and port you get at most about 64,000 connections, and about 28,000 with common Linux defaults. Closed ones linger in `TIME_WAIT` on the side that closed first.

At 2,000 new connections a second to one backend, and 60 seconds of lingering, you need 120,000 ports. You run out long before the CPU notices.

Reuse connections to backends with keep-alive pools. HTTP/2 to the backend goes further, since one connection carries many requests. If that is not enough, give the proxy more source addresses or give backends more ports.

Also set the proxy's idle timeout shorter than the backend's. Otherwise the backend closes a connection just as the proxy reuses it, and you see rare, puzzling `502` errors. Watch connect errors and port usage, because CPU graphs will look healthy.
:::

:::depth Staff | Choosing a region | DNS is slow to change, and Anycast moves packets for you.
**GeoDNS** answers with the address of a nearby healthy region. Resolvers and clients cache answers, so some traffic keeps going to a dead region after the TTL says it should not. It also sees the resolver's location, which may be far from the user.

**Anycast** announces one address from many places and lets internet routing choose. Failover means withdrawing a route, with no client change, though convergence time is not guaranteed and a route change can break open TCP connections.

In both cases the surviving regions need spare capacity for the moved traffic, or you turn one outage into three. With three regions, each must be able to take half of another's load, so plan to run near 60% at most.

Fail a region out on a signal measured from outside it. A region that judges its own health can report "fine" while nobody can reach it. And drain slowly on the way back in, because its caches are cold.
:::

:::depth Staff | Overload and floods | A balancer should refuse early and cheaply.
Bound connections per backend and the length of every queue. When they are full, return `503` with a retry hint. A long queue only delays the failure and wastes work on requests whose clients have gone. A queue of 10,000 requests in front of a pool that serves 1,000 a second means the last one waits 10 seconds.

Shed by priority: drop analytics calls and prefetches before checkouts. Rate limit per client at the edge, and say that a global limit needs shared state, so per-proxy limits are approximate.

SYN floods fill the half open connection table. SYN cookies let the server answer without storing anything until the client replies. Slow request attacks hold connections open by sending bytes very slowly, so put a deadline on receiving headers and body.

Leave volumetric attacks to the network provider, since no balancer can absorb a saturated link.
:::
