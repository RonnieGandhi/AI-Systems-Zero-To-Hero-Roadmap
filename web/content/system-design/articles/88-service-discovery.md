Instances start, die and move all day, and every caller needs to know where they are right now. The catch is that if discovery goes down, nothing can call anything. So the best design is one that keeps working when its own registry does not.

> **The answer in 30 seconds.** Keep a catalog in a small replicated registry. An agent on each host registers services and health-checks them. Callers cache the answer, receive changes by watch, and pick an instance themselves. If the registry is unreachable, they keep using the last list they had.

## Functional requirements

1. Instances register and deregister themselves.
2. Callers get the healthy instances of a service, filtered by tags such as version or zone.
3. Dead or hung instances stop receiving traffic without manual work.
4. Callers hear about changes quickly.
5. Legacy clients can resolve services through DNS.

**Out of scope:** routing rules for user traffic, secrets and application configuration.

**Ask before designing:** how many instances and how often do they change, how many languages do the callers use, and does it span more than one datacenter?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Lookup availability | 99.999% | Answers come from a local cache |
| Lookup latency | Under 1 ms | No network call per request |
| Freshness | Changes visible in under 5 s | Push, not only polling |
| Failure detection | Traffic stops within about 30 s | Frequent checks near the instance |
| Registry safety | No two conflicting catalogs | A majority commits every write |

## Capacity estimates

Take 5,000 services, 100,000 instances on 10,000 hosts, and 1 million lookups a second.

| Estimate | Working | So what |
|---|---|---|
| Catalog | 100,000 × 500 B = 50 MB | Fits in memory on every registry node |
| Lookups at the registry | 1M × 1% cache misses = 10,000/s | Caching removes 99% |
| Health checks | 100,000 ÷ 10 s = 10,000/s | 1 a second per host agent, heavy for one central checker |
| Registry writes | About 50 changes a second | Easy for a consensus group |
| Watch pushes | 50 changes/s × 200 watchers = 10,000/s | Fine on average, bursty for popular services |

The sentence to say: **the data is tiny, so the problem is availability and fan-out, not storage.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Service | Name and namespace | Name |
| Instance | Address, port, tags, weight, draining flag | Service name, instance id |
| Check | How to test health and the latest result | Instance id |
| Host | Agent liveness | Host id |
| Client cache | Last known instance list and its version number | Service name |

```
Registry (in memory on 5 servers, made durable by the consensus log)
  services/{name}/{instance}  -> host, address, port, tags, weight,
                                 draining, check status, modify_index
  hosts/{host}                -> address, alive or failed

Agent (local disk)
  its own registrations and check definitions

Caller (memory, copied to disk)
  {service} -> instances, index
```

Each fact has one owner. The agent owns what runs on its host and how healthy it is. The registry owns the shared catalog. A caller's cache is only a copy. The agent compares its list with the catalog now and then and repairs any difference, so a lost update does not stay lost.

## API design

```
PUT    /v1/instances/{id}     {service, address, port, tags, weight, check}
PATCH  /v1/instances/{id}     {draining: true}
DELETE /v1/instances/{id}
GET    /v1/services/{name}?passing=true&tag=v2&index=812&wait=30s
DNS    SRV {name}.service.internal
```

The `GET` is a blocking query: the registry holds it until the list changes past version 812 or the wait ends. Registering the same id again overwrites it, so retries are safe.

## High-level design

### Who picks the instance?

| | Caller's SDK | Sidecar proxy (mesh) | Central load balancer |
|---|---|---|---|
| Extra hop | None | A local one | A network hop |
| Languages | A library each | Any | Any |
| Failure reach | One caller | One host | Everyone |
| Choose it for | Few languages, low latency | Many languages | Edge traffic, simple setups |

**My advice:** pick in the caller. Use an SDK if you have one or two languages, and a sidecar if you have many. It is the same design with the cache and choice moved into a proxy.

> The picking itself is covered in [Load Balancing](/system-design/core-concepts/14-load-balancing-algorithms).

### Draw this

```board
group blue On each host: svc agent
group green Calling side: caller cache

svc [0,0] white: Service instance | exposes /healthz
agent [1,0] blue: Local agent | checks every 10 s | sends changes, gossips
registry [2,0] green: Registry, 5 nodes | Raft | catalog and health
dns [3,0] white: DNS interface | SRV, TTL 5 s
caller [0,1] white: Caller | picks an instance | retries another
cache [2,1] yellow: Caller's cache | memory and disk
remote [3,1] white: Other datacenter | its own registry

svc -> agent
agent -> registry
registry -> dns
registry -> cache: watch and poll
caller -> cache: lookup
caller -> svc: direct call
registry ..> remote
```

Build it in this order:

1. **A table** of service names and addresses, with register and lookup.
2. **Health:** an agent beside each instance.
3. **Availability:** five registry nodes with consensus.
4. **Scale:** caller caches and watches.
5. **Extras:** DNS and other datacenters.

### One instance, from start to first request

1. A new `payments` process starts and becomes ready.
2. It registers with the agent on its host, with its port and health check.
3. The agent runs the check. When it passes, it writes the instance to the registry.
4. A majority of registry nodes commit the change and the catalog version moves to 813.
5. Every blocking query waiting on `payments` returns the new list.
6. Each caller swaps in the list and writes it to disk.
7. On the next request, the caller picks an instance from memory and connects to it directly.

The registry is never on the request path.

## Deep dives

### How is a dead instance removed?

**The obvious approach** is a central monitor that pings all 100,000 instances. It must do 10,000 checks a second, it is one more thing to fail, and a broken link between the monitor and a rack looks like the rack dying.

**Instead**, the agent owns the health of the instances on its host. It checks `/healthz` every 10 s with a 3 s timeout and reports only **changes**, so the registry does not see 10,000 results a second. Use an HTTP check, because a hung process still accepts TCP connections.

```diagram
t = 0 s      the instance hangs
t = ~30 s    3 checks failed   ->  critical, callers stop picking it
t = 1 day    still critical    ->  deleted from the catalog
```

Delete late. An early delete would leave nothing for the safety net to return.

**What breaks:** a dead host takes its agent with it, and nobody reports anything. Agents therefore probe one another by [gossip](/system-design/core-concepts/28-gossip-protocol):

1. Every second or so, each member pings one other member chosen at random.
2. No answer? It asks a few others to ping that member for it.
3. Still nothing: the member is marked suspect and given a short time to deny it.
4. No denial: it is declared failed, and the news spreads on later pings.

Each member does a fixed amount of work per round, whatever the cluster size, so this scales to thousands of hosts where an all-to-all heartbeat would not.

The registry then marks every service on that host unavailable, within seconds. The indirect ping stops one bad link from condemning a healthy host. A host verdict from gossip overrides whatever its agent last reported.

### How do you avoid removing the whole fleet by mistake?

**The obvious approach** makes the health check thorough: query the database, call the dependencies. Then one database blip marks every instance critical and callers have nowhere to go, although many requests would have worked.

**Instead**, keep discovery checks **shallow**: is this process able to accept requests? Watch dependencies with alerts and circuit breakers, not with removal.

| Check | Catches | Risk |
|---|---|---|
| TCP connect | A crashed process | Misses a hung one |
| Shallow HTTP | A hung or broken server | Small |
| Deep HTTP | Broken dependencies | Fails everywhere at once |

Add a safety net. When fewer than half of a service's instances look healthy, return all of them, because the checker or a shared dependency is more likely broken than most hosts. Sending everything to a few survivors would crush them anyway.

This never applies to instances an operator or security policy has removed. Those stay out.

Say what the threshold protects against with numbers. A service has 100 instances and a bad check config fails 80 of them. Without the rule, 20 instances take five times their normal load and fall over one by one. With it, all 100 share the load as before, and the only damage is that any truly broken ones receive their share of requests.

**What breaks:** the instances really are dead, and the safety net now sends calls to corpses. Callers need short connect timeouts and a retry on another instance, or panic mode just turns errors into slow errors.

### What if the registry is unreachable?

**The obvious approach** gives cache entries a time to live. When the registry is down longer than that, every cache empties and the whole platform stops.

**Instead**, never expire what you cannot replace. Callers carry on with what they have:

```
load list and index from disk, if any
loop:
    reply = GET /v1/services/payments?passing=true&index=I&wait=30s
    on error:        keep the list, sleep with backoff and jitter
    on newer index:  swap the list, save to disk, I = reply.index
    on lower index:  I = 0, fetch afresh      -- the registry was restored
```

Around that loop sit three more layers. A full **poll** every 30 s, with jitter, catches anything missed. A **failed call** triggers an immediate refresh and a retry on another instance. A **disk copy** lets a restarted caller start without the registry.

Give the client a way to report how old its list is. A caller running for an hour on a frozen copy still works, but someone should know. Alert on time since the last successful watch reply, not on the age of the list, since a quiet service may not change for days.

A slightly stale list mostly works. An empty list is a total outage. Dead entries are handled by retries and a [circuit breaker](/system-design/problems/85-circuit-breaker), which skips an instance after real requests fail, long before any check does.

The registry itself chooses consistency: in a 3 and 2 split, only the majority accepts writes. Availability comes from the caches. A new process with no disk copy, on the wrong side, is the one that cannot start.

### How do watches scale?

**The obvious approach** gives every process its own watch and sends it the full list on every change.

The average is easy. A service that everyone calls is not. If 50,000 processes watch `auth`, which has 200 instances of 500 bytes, one change sends 100 KB to each, or 5 GB. A rolling deploy changes it 400 times.

**Instead:**

| Change | Effect |
|---|---|
| One watch per host agent, shared by its processes | 10,000 watchers, not 50,000 |
| Batch changes for about 100 ms or more | A deploy sends far fewer updates |
| Serve watches from follower nodes | The leader only handles writes |
| Send only what changed | Kilobytes, not the whole list |

Followers can lag, so each reply carries its version. A follower holds a blocking query until it has caught up past the caller's version, so callers do not go backwards. Bound the lag, and drop a follower from rotation if it falls too far behind.

**What breaks:** a registry node restarts and all its watchers reconnect to the others at once. Jitter the reconnect and cap watches per node.

> Product choices are compared in [ZooKeeper and etcd](/system-design/technologies/coordination-and-discovery).

### How does a rolling deploy drop no requests?

**The obvious approach** stops the old process and deregisters it afterwards. Until every cache updates, callers keep connecting to a closed port.

**Instead**, a new instance registers only after it is ready. An old one, on SIGTERM:

1. Marks itself **draining**, so it leaves lookup results.
2. Keeps serving for a few seconds while callers' caches catch up.
3. Stops accepting, and finishes in-flight requests within a deadline.
4. Deregisters and exits.

The wait in step 2 is the part people skip. It must exceed the normal propagation time. Long-lived connections need one more thing: tell the client to reconnect (HTTP/2 has a GOAWAY message for this), or it stays attached to the old instance until the process dies.

For canaries, give the new version a small weight and raise it while watching errors.

### What breaks, and what happens next?

| Failure | What callers see | How you recover |
|---|---|---|
| Instance hangs | Some errors for up to 30 s | Caller retries another, check marks it critical |
| Host dies | A few errors for seconds | Gossip fails the host, all its instances leave |
| Registry leader dies | Nothing | New leader within seconds, watches reconnect |
| Registry loses its majority | No new registrations | Cached lists keep working, restore the nodes |
| Agent crashes | Its host looks failed | Restart it, it reloads registrations from disk |
| Bad check deployed | Many instances turn critical | Panic threshold returns all, roll the check back |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Consensus registry | One agreed catalog | No writes without a majority |
| Long-lived caller cache | Survives registry outages | Stale entries for a while |
| Caller picks | No extra hop | Logic in every language or sidecar |
| Fast health checks | Quick removal | More false alarms |
| Agents check locally | Load spreads with the fleet | An agent on every host |
| DNS support | Works with anything | Stale for the TTL, weak filtering, weights often ignored |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Callers ask the registry on every request" | They cache and watch |
| "Put a load balancer in front of the registry and done" | Say what callers do when it is down |
| "A heartbeat proves the service works" | It proves the sender is alive, so check the serving path |
| "Check the database in the health check" | Shallow checks, or one blip empties the fleet |
| "DNS handles it" | Clients cache records, sometimes past the TTL |
| "Deregister when the process exits" | A crashed process never does, so check and gossip |

**How deep to go:** with one to two years of experience, registration, health checks and caching are enough. Seniors are expected to discuss partitions, false mass removal and draining.

## 60-second recall

- **Registry:** 5 nodes, consensus, 50 MB of catalog.
- **Agent:** shallow check every 10 s, report changes.
- **Dead host:** gossip, because its agent is gone too.
- **Caller:** cache, watch, poll, disk copy.
- **Safety:** below half healthy, return everyone.
- **Deploy:** drain, wait, then stop.
- **Line to remember:** a stale list beats an empty one.

:::depth Senior | A consistent registry or an available one? | Both are defensible, as long as you say what callers do in a split.
Systems built on consensus (Consul, etcd, ZooKeeper) refuse writes on the minority side. An instance that starts there cannot register until the split heals.

Eureka takes the other path: every server accepts registrations and copies them to peers. It stays writable, and different callers can see different lists. Instances renew by heartbeat, and when too many renewals vanish at once the server stops evicting, on the same reasoning as a panic threshold.

Discovery tolerates staleness well, because a wrong entry just causes a retry. That is a fair case for availability. I still pick the consensus store: people also use the registry for leader election and configuration, where two truths are dangerous.

See [CAP and consistency](/system-design/core-concepts/07-cap-theorem-and-consistency-models).

Either way, write down what a new caller with an empty cache does, because that is where the two designs really differ. A caller that cannot fetch any list should fail fast and keep trying, not start with an empty one and report itself ready.
:::

:::depth Senior | Leases instead of agents | Without an agent, expiry does the cleanup, and the renewal load is yours.
In a store such as etcd, an instance writes its entry attached to a lease with a time to live, and renews it every few seconds. If renewals stop, the entry disappears.

It is simple and needs no health checker. Price it: 100,000 instances renewing every 10 s is 10,000 renewals a second, all reaching the leader. One lease per host cuts that to 1,000, but then a dead process on a live host stays registered unless something local checks it.

A lease also proves less than it seems. A process can renew happily while every request it serves fails, because the renewing thread is fine. Make renewal depend on the serving path, and keep the caller's own failure detection.

Do not delete entries early if you want a panic threshold to have anything to fall back on.

If you use leases, stagger renewals with jitter and set the time to live to about three renewal periods, so one lost packet does not remove a healthy instance.
:::

:::depth Senior | How the caller picks | The newest, fastest-looking instance is often the worst choice to flood.
Round robin ignores how busy each instance is. Always choosing the one with the fewest requests sends a whole fleet of callers to the same new instance at once.

**Power of two choices** works well: pick two instances at random and use the one with fewer requests in flight from this caller. It needs no shared state and avoids herding.

Layer on top: weights for canaries, a preference for the same zone to save latency and cross-zone cost, and a fall back to other zones when the local healthy share is low. Spill gradually, or a small zone receives far more than it can carry.

Ramp a new instance's weight over a minute so a cold cache is not hit with a full share.

Finally, skip instances that just failed, for a short and growing period.

Long-lived connections change the picture. With gRPC, one connection carries thousands of requests, so balance per request and not per connection.
:::

:::depth Senior | What DNS can and cannot do | Universal, and always a little behind.
Every language speaks DNS, so it is the easiest way to include old services. An SRV record even carries ports and weights, although most ordinary clients only ask for addresses.

But the client decides how long to cache. Some runtimes and connection pools keep an address long after the TTL, and an open connection never looks anything up again. A short TTL also raises query load.

DNS cannot express "only version 2 in this zone". Use it as a compatibility door, with the API and watch as the real interface.

Kubernetes shows both: a stable virtual address behind a name for ordinary clients, and watchable endpoint lists for clients that want to choose for themselves.

When a legacy client misbehaves during a deploy, check its DNS caching first. Extending the drain wait to cover the longest cache you know of is often the practical fix, and putting a small proxy in front of that client is the thorough one.
:::

:::depth Staff | Who may register as the payment service? | Anyone who can write to the catalog can redirect your traffic.
Without authentication, one compromised host can register itself as `payments` and receive real requests.

Require a credential per service identity, allow it to write only its own name, and use mutual TLS between callers and instances so a caller can verify who answered. A stale or forged entry then produces a failed handshake, not a leaked card number. Audit every registration change.

This is also why a sidecar mesh is attractive: it issues identities and checks them without changing application code.

Tie the credential to the workload, not to a secret copied into a config file. A platform can issue a short-lived certificate to each instance from what it already knows about it, such as its service account. Rotation is then automatic, and a stolen certificate expires within hours. Treat reads with care too, since the full catalog is a map of your internal network. Let a service see only what it needs to call.
:::

:::depth Staff | More than one datacenter | Keep writes local, and be careful with failover.
Run one registry per datacenter. A single global consensus group would make every registration cross oceans and stop when that link drops.

Callers prefer local instances and use a remote datacenter only when too few local ones are healthy. Shift traffic gradually: sending all of one region's calls to another can overload it and take both down. Check that the remote side has spare capacity, and use longer timeouts across regions.

Ownership questions are covered in [control planes and fencing](/system-design/playbooks/control-plane-and-fencing).

Decide who triggers failover. Callers doing it on their own react quickly and can stampede, while a central switch is slower and predictable. A common compromise is automatic spill with a cap on the share of traffic that may leave the region, plus a manual override for the rest. Practise it, because the remote path is rarely exercised and often broken by a firewall rule nobody noticed.
:::
