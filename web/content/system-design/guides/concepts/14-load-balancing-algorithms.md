A load balancer picks which server handles the next piece of work. The algorithm gets the attention, but what you balance, how you detect a bad server and what happens when the fleet shrinks matter just as much.

> **The answer in 30 seconds.** Make the servers stateless, then balance requests with least outstanding requests, or pick two at random and take the less busy one. Use an L7 balancer when you need to route on HTTP, and L4 for raw flows. Hash on a key only when a specific server should own it. Add health checks, draining, slow start and load shedding, or the algorithm will not save you.

## Why it matters

Ten servers are only worth ten if work spreads across them and stops going to the broken ones. A poor policy leaves one server saturated while others idle. A poor health check removes the whole fleet at once.

Two different goals share the name:

- **Equalise work.** Any server can serve the request, so send it to the least busy.
- **Preserve ownership.** The same cache key or chat room should reach the same server.

These need different policies, and calling both "load balancing" hides the choice.

First make ordinary application servers **stateless**: sessions, messages and shared counters live in their proper stores. Then work moves freely during failures and deploys. Add stickiness only when local state or cache reuse gives a measured benefit, and do not treat it as a guarantee. A server can die, a company's shared outbound IP can push thousands of users onto one backend, and a hot key defeats a perfect ring. If a session cannot survive a move, recover it from shared state or fail clearly. Quietly running against the wrong local state is worse.

## How it works

### L4 and L7

| | L4 | L7 |
|---|---|---|
| Sees | IP addresses, ports, TCP or UDP flows | HTTP or gRPC requests: host, path, headers, cookies |
| Can do | Forward flows with little CPU, keep TLS end to end | Route by path, terminate TLS, retry, rate limit, apply firewall rules, sticky cookies |
| Balances | Connections | Individual requests, even on shared connections |
| Costs | Little application awareness | Proxy CPU, certificates, connection pools, careful timeouts |

An L4 balancer does not become HTTP-aware because HTTP passes through it. An L7 proxy can send `/users` to one pool and `/feed` to another.

**Name the unit you are balancing.** A WebSocket is placed once, at the upgrade, and every later frame goes to the same server. An L4 balancer in front of HTTP/2 or gRPC places a connection once, so all the requests multiplexed on it land on one backend. Even connection counts can hide very uneven request rates.

| Traffic | Unit | Sensible start | Watch for |
|---|---|---|---|
| Stateless REST or gRPC | Request | L7, random or least outstanding, weighted if servers differ | Retries multiplying load, very different request costs |
| WebSocket chat | Connection | Least connections, with draining and reconnect | Busy rooms are invisible to connection counts |
| Cache lookup | Cache key | Consistent hash or a slot map | A viral key, cold caches |
| Large media | Flow | L4, with direct server return if the network allows | Bandwidth, source ports, origin shields |

```board
title: A common two-tier ingress
users [0,1] white: Clients | resolve by DNS
l4 [1,1] white: L4 balancers | hash the flow
p1 [2,0] blue: L7 proxy A | TLS, routing, health
p2 [2,2] blue: L7 proxy B | TLS, routing, health
users1 [3,0] green: User service | /users
feed [3,2] green: Feed service | /posts

users -> l4
l4 -> p1
l4 -> p2
p1 -> users1
p1 -> feed
p2 -> users1
p2 -> feed
```

The L4 tier stays simple and spreads connections over a fleet of proxies. The proxies do the request-level work and can be added or replaced freely. More on that tier in [proxies](/system-design/core-concepts/15-proxy-and-reverse-proxy-patterns).

### The algorithms

| Policy | Signal | Fits | Blind spot |
|---|---|---|---|
| Round robin or random, weighted | Fixed weights only | Similar cheap requests on stateless servers | Slow requests pile up, changing capacity is ignored |
| Least connections or least outstanding requests | Work in flight now | Requests of varying length, long connections | One request can cost far more than another |
| Latency-aware, such as peak EWMA | Recent response time plus in-flight load | Slow hosts predicting a worse tail | A host failing fast looks fast, so pair it with error ejection |
| Power of two choices | Load of two random servers | Large pools and many balancers | Only as good as that load signal |
| Ring hash or Maglev | A request key | Cache ownership, room affinity | Does not spread hot keys |

For HTTP, **outstanding requests** beats open connections: an idle keep-alive connection is not work. The count still cannot see that one request burns CPU and another waits on a disk. Latency-based routing adapts better but can chase noise, so smooth the samples and keep a health gate.

**Power of two choices** avoids asking every server for the global minimum. It is cheap, and it stops many balancers, each with slightly old information, from all rushing to the same "least loaded" host. It does not promise a good tail for every workload. Envoy's least request policy works this way for equally weighted hosts.

Set weights from **measured** capacity, not machine count or vCPU numbers. A new server with a cold cache or unopened connection pools should **slow start**, taking a rising share. Autoscaling also adds servers at moments when a dependency is throttled or a deploy has halved capacity, so more instances do not always mean more throughput.

## Choosing and trade-offs

### Size for the fleet after failures

```
N = ceil(peak_rate / (per_server_rate × target_utilisation)) + failures_to_survive

peak 100,000/s, one server 2,000/s, target 60%, survive 2 failures
100,000 / 1,200 = 83.3  ->  84, plus 2  =  86 servers
```

The per-server rate must come from a load test with a realistic mix, and the target leaves room for bursts and slow requests. This is a headroom sum, not a latency model, and it says nothing about whether the database can take the same traffic.

### Stable hashing

`hash(key) mod N` moves most keys when `N` changes. A [consistent hash ring](/system-design/core-concepts/05-consistent-hashing) with virtual nodes, or a Maglev lookup table, moves only a small part and finds the owner quickly. When placement, replication and migration need to be explicit, a slot map held by a configuration service is often clearer.

Decide what happens when the owner is overloaded: try the next replica, serve a stale copy, or shed the request. Blindly spilling to the next node can topple the ring one server at a time. Hashing a viral key more cleverly still picks one owner, so replicate read-only values under sub-keys, add a small local cache or precompute the response.

The [distributed cache](/system-design/problems/27-distributed-cache) uses key ownership for locality, and [autocomplete](/system-design/problems/11-typeahead-autocomplete) needs hot prefixes replicated on top of routing by prefix.

### Which to say

Start with random or least outstanding requests for stateless services. Move to power of two choices when there are many balancers or a large pool. Use latency-aware only when slow hosts are a real problem. Use key hashing only when a server owns something.

## Failure modes

### Health is a lifecycle

1. **Ready.** An open port is not readiness. The process may still be loading configuration, a snapshot or certificates.
2. **Serving, and watched two ways.** Active probes such as `/health` find dead hosts. Passive outlier detection reacts to real 5xx, timeouts and connection errors.
3. **Draining.** Stop new work, let in-flight requests finish, send HTTP/2 `GOAWAY`, and ask WebSocket clients to reconnect after a grace period.
4. **Returning.** Require several successes, then ramp the weight, so a cold host is not hit by a synchronised burst.

Do not make a health check test every dependency. If the database hiccups, every server fails its check together and the balancer removes the whole fleet. Many balancers then fall back to sending traffic anyway, but do not rely on it.

Probe timing sets detection time. Probes **started** every 5 seconds, a 2 second timeout and three failures: the third fails 12 seconds after the first began. If the scheduler waits 5 seconds after each result, it is 16 seconds. Add up to 5 more for a failure just after a good probe. Faster probing costs more traffic and ejects healthy hosts during short stalls.

### Overload

A balancer can make overload worse by pushing more work onto the few healthy hosts left. Cap connections and requests per server, keep queues short, be fair between tenants and shed load. With 40% of the fleet alive, accepting 100% of requests means serving almost none of them in time. See [backpressure](/system-design/core-concepts/37-backpressure-and-load-shedding).

Retries need a budget, for example at most 10% extra requests. Retry a safe or idempotent request on a different host. Never blindly repeat a payment after a timeout, because it may have happened. **Hedging**, sending a second copy of a slow read and using the first answer, is for measured tail problems on reads only, with the loser cancelled. See [retries and bulkheads](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads).

### The balancer itself

The [load balancer](/system-design/problems/30-load-balancer) design stacks regional steering with GeoDNS or Anycast, a redundant virtual IP, L4 forwarding and an L7 fleet. Each has a catch:

- **Virtual IP failover** (for example VRRP) can lose connection or NAT state that was not synchronised, so clients must reconnect.
- **Anycast** follows internet routing, not geography, and takes time to converge after a site fails.
- **DNS TTLs** are advice. Resolvers, clients and open connections outlast them.
- **Direct server return** keeps large responses off the balancer, but needs the right layer 2 or tunnel setup, and inbound flows are still tracked.
- **Source NAT** fleets can run out of source IP and port combinations towards a backend.

For [real-time chat](/system-design/problems/07-real-time-chat), least connections will not notice that one gateway holds several very busy rooms. Watch heartbeats, socket memory, outbound bandwidth and message rates, and apply backpressure per room.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Round robin across the servers" | What a unit of work is, and why this policy suits its cost |
| "Sticky sessions" | Stateless servers with shared session state, or a stated recovery when a server dies |
| "Consistent hashing balances load" | It keeps ownership stable. A hot key stays hot |
| "Health checks handle failures" | Detection takes seconds, and in-flight requests still need deadlines and safe retries |
| "Autoscaling covers peaks" | It lags, and new servers are cold, so keep headroom |
| "The balancer is one box" | A redundant pair or fleet, with a stated failover effect |

## 60-second recall

- **Goal first:** equalise work or preserve ownership.
- **L4** forwards flows, **L7** balances requests and applies HTTP rules.
- **Default:** least outstanding requests or power of two choices.
- **Long connections** are placed once.
- **Sizing:** peak over usable rate, plus failures.
- **Lifecycle:** ready, serving, draining, gone.
- **Overload:** limit and shed before retries make it worse.

:::depth Senior | Why two random choices work so well | One extra sample removes most of the imbalance of pure random.
Throw `n` requests at `n` servers at random. Most servers get zero to two, but the unluckiest gets about `ln n / ln ln n`. For 1,000 servers that is around 5 or 6 in practice, several times the average of 1.

Now pick two servers at random for each request and use the less loaded one. The maximum drops to roughly `ln ln n / ln 2` plus a small constant, around 3 for 1,000 servers. The gain from one to two choices is large. Going to three or four adds little.

It matters even more with several independent balancers. Each sees only its own traffic or a slightly old report. If all of them send to "the least loaded server", they pick the same one at once, it becomes the most loaded, and the herd moves to the next. Random sampling breaks that synchronisation.

The model assumes short, similar tasks and a load number that means something. Count outstanding requests, not connections. Do not count a host that returns errors in 1 ms as idle: eject it first, or it will win every comparison and attract traffic precisely because it is broken.
:::

:::depth Senior | In-flight requests and Little's law | Latency rising is load rising, even when the request rate is flat.
Little's law says average requests in flight equals arrival rate times time in the system.

A server takes 1,000 requests a second at 50 ms each, so 50 are in flight. A dependency slows and each request now takes 500 ms. At the same rate, 500 are in flight. If the server has 200 worker threads, it saturates at 400 requests a second, and the other 600 queue.

Three things follow. A concurrency limit per server is a more honest protection than a request rate limit, since it tightens by itself when things slow down. Least outstanding requests naturally sends less to the slow server, because its count stays high. And if every server depends on the same slow database, no balancing policy helps: there is nowhere better to send the work, so shed it early and return quickly.

Set the queue short. A request that waits longer than its caller's deadline will be computed and thrown away, which wastes the capacity you are short of. Drop expired requests before starting them, and pass the remaining deadline downstream.
:::

:::depth Staff | Draining during a deploy | A rolling deploy is a planned failure of every server, one batch at a time.
Take 50 chat gateways with 20,000 sockets each. Replacing them five at a time moves 100,000 connections per batch. If clients reconnect immediately, the survivors absorb 100,000 handshakes, authentications and missed-message fetches within a second or two.

A better drain:

1. Mark the server draining, so it gets no new connections.
2. Send a "please reconnect" message to clients in waves over a few minutes, each with random jitter.
3. Close what remains at a hard deadline.
4. Ramp the replacement's weight as it warms.

Size the batch so the remaining fleet stays under its target utilisation with one extra unplanned failure. Here that leaves 44 servers holding a million sockets, about 22,700 each, so check that limit before the deploy does.

For plain HTTP, the common bug is order: the process exits before the balancer has noticed it is leaving. Fail the readiness check first, keep serving for at least the detection time, then stop accepting and finish in-flight work.
:::
