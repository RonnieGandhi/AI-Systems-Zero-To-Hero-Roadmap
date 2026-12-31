A CDN is a cache spread around the world. Caching is the easy part. The hard parts are getting a user to a nearby copy, keeping a customer's server alive when the cache misses, removing content everywhere in seconds and never serving one person's page to another.

> **The answer in 30 seconds.** Send users to a nearby point of presence with Anycast. Serve from its memory or disk, and on a miss go through a regional shield and then a single origin shield, which merges identical misses. Prefer versioned URLs, and send purges to every tier through a durable log.

## Functional requirements

1. Serve cacheable content from a location near the user.
2. Fetch from the customer's origin on a miss.
3. Honour cache lifetimes and let customers purge content.
4. Terminate TLS for customer domains.
5. Report traffic and hit rates.

**Out of scope:** running code at the edge, image resizing, and the full DDoS product. Offer them as follow-ups.

**Ask before designing:** is the traffic mostly small web assets or large video, how fast must a purge take effect, and do you run your own network locations or rent cloud regions?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Latency | p99 under 50 ms for edge hits | Many locations close to users |
| Hit ratio | Over 95% served from the edge | Large caches and good cache keys |
| Availability | 99.99% | Reroute when a location fails, serve stale if the origin does |
| Purge | Gone everywhere within 30 seconds at p99 | A control channel to every server |
| Isolation | Never serve another customer's or user's content | Strict cache keys and safe defaults |

## Capacity estimates

Take 50 million requests per second, 10 Tbps at peak, 200 locations and, as an assumption, 20 servers with 4 TB of SSD in a typical location.

| Estimate | Working | So what |
|---|---|---|
| Per location | 50M / 200 = 250K requests and 50 Gbps on average | Tens of servers each, more in big cities |
| Average object | 10 Tbps / 50M = 25 KB | Request handling matters as much as bandwidth |
| Edge misses | 5% × 50M = 2.5M per second | Customer origins cannot take this |
| After shields | 10% of 2.5M = 250K per second | Shields cut origin load tenfold again |
| Index per server | 4 TB / 25 KB = 160M objects × 100 bytes = 16 GB | The RAM index entry has to stay tiny |

The 90% shield hit rate is an assumption. The sentence to say aloud: **the hit ratio decides everything, because each point lost at the edge is another 500,000 requests a second behind it.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Cache entry | Body, headers, validators, expiry, tags | Customer, host, path, chosen query parts and `Vary` headers |
| Site config | Origins, cache rules, certificates | Host name. The configuration database is the truth |
| Purge event | Customer, URL or tag, sequence number | Offset in a durable log |
| Access record | Request, hit or miss, bytes, latency | Sent to analytics, never blocks delivery |

What each server actually stores is worth drawing out:

```
Configuration database (authoritative, a copy on every server)
  sites(host PRIMARY KEY, customer_id, origins, cache_rules, cert_ref, version)

Purge log (durable, one ordered sequence)
  {seq, customer_id, kind: url | tag | site, value, mode: hard | soft}

Each cache server, in RAM
  index[hash(cache key)] -> {file, offset, length, fresh_until,
                             swr_until, sie_until, etag, tags, stored_seq}
  tag_purged[(customer_id, tag)] -> seq of the latest purge (URLs too)
  applied_seq                     -> how far this server has read the log

Each cache server, on SSD
  large append-only segment files of [headers][body]
```

The customer id is the first part of every key, so no lookup can cross tenants. `stored_seq` records where the purge log stood when the fetch for this object began. An entry is dead if any of its tags was purged at a later sequence number.

## API design

```
GET https://{customer-host}/{path}
    origin replies with Cache-Control, ETag,
    Vary, Surrogate-Key
POST /v1/purges   {urls | tags, mode: hard|soft}
     -> 202 {purgeId}
GET  /v1/purges/{id}   locations done / total
POST /v1/warm     {urls, regions}
PUT  /v1/sites/{host}
     {origins, cacheRules, certificate}
GET  /v1/sites/{host}/stats   traffic, hit ratio
```

A purge is accepted, not done, when you reply. The status call shows which locations have applied it. A **soft** purge marks entries stale so they are rechecked. A **hard** purge makes them unservable and deletes them, which is what a legal or privacy removal needs. Sending the same purge twice is harmless, so callers can retry freely.

## High-level design

### How does a user reach a nearby location?

| | GeoDNS | Anycast |
|---|---|---|
| How it works | DNS answers with an address chosen for the asker | Many locations announce the same address and routing picks one |
| Failover | Waits for cached DNS answers to expire | Routes are withdrawn, often within a minute |
| Control | Fine, you choose by region and weight | Coarse, the internet's routing decides |
| Weak point | It sees the resolver, not always the user | "Nearest" in routing is not always fastest |

**My advice:** Anycast as the base, because failover does not depend on clients refreshing DNS. Use DNS on top to steer between a few Anycast address groups when you need weighting or regional rules. Neither is instant.

> Background: [CDN](/system-design/core-concepts/16-cdn-and-edge-delivery) and [Networking](/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns).

### Draw this

```board
group blue Miss path: edge shield oshield
group purple Control plane: api bus

user [0,0] white: Browser or app
edge [1,0] green: Edge location | TLS and cache key | memory then SSD
shield [2,0] blue: Regional shield | catches misses from | nearby locations
oshield [3,0] blue: Origin shield | one owner per object | merges misses

dns [0,1] white: DNS + Anycast | leads to a healthy edge
logs [2,1] purple: Access logs | analytics, async
origin [3,1] yellow: Customer origin | source of truth

api [0,2] white: Control API | purge, warm, config
bus [1,2] purple: Purge log | every location reads all

user -> edge
user -> dns
edge -> shield
shield -> oshield
oshield -> origin
api -> bus
bus ..> edge: purge
bus ..> shield
bus ..> oshield: purge first
edge ..> logs
```

Build it up in this order:

1. **One reverse proxy cache** in front of the origin.
2. **Users are far away:** many locations and Anycast.
3. **Misses crush the origin:** shields that merge requests.
4. **Content changes:** lifetimes, versioned URLs and purge.
5. **Many customers:** strict keys, certificates and config rollout.

### One request, end to end

Walk a single image request through before any deep dive.

1. The browser resolves the customer's host name and gets an Anycast address. Internet routing carries its packets to a nearby location.
2. A server there completes the TLS handshake, choosing the customer's certificate from the server name the browser sends.
3. It loads the site's cache rules, builds the cache key and hashes it to find which server in this location owns the object.
4. The owner checks RAM, then SSD. A fresh entry is returned at once, and the request ends here about 19 times in 20.
5. On a miss it asks the regional shield, which runs the same lookup and on its own miss asks the origin shield.
6. The origin shield lets the first request for this key go to the customer's origin and holds the others. The origin replies with the body, `Cache-Control`, `ETag` and tags.
7. The response streams back down. Each tier passes bytes on as they arrive while saving its own copy.
8. The edge writes an access record to a local buffer, which is shipped to analytics later.

## Deep dives

### What goes into the cache key?

**The obvious approach** is the full URL. It fails both ways. It is too narrow, because two customers can have the same path, and a response can differ by a header the URL does not show. It is too wide, because `?utm_source=...` and reordered parameters store one image a thousand times.

**Instead**, build the key from a rule per site:

```
key = customer_id
    + scheme + lowercase(host)
    + normalise(path)
    + sorted(query parameters the site says matter)
    + normalised values of the headers named in Vary
```

Normalise header values too. Browsers send `Accept-Encoding` in many spellings, so reduce it to `br`, `gzip` or none before it enters the key. `Vary: User-Agent` is effectively uncacheable, since there are thousands of distinct values. Map it to a device class at the edge if the customer needs it.

**Never put cookies or session tokens in the key, and never cache personalised responses by accident.** Treat anything with `Set-Cookie`, or marked `private` or `no-store`, as uncacheable.

**Trap one is cache poisoning.** If the origin builds a script URL from `X-Forwarded-Host` and that header is not in the key, an attacker sends their own host once and everyone receives it. Either put the header in the key or strip it before the origin sees it.

**Trap two is cache deception.** A rule says "cache everything ending in `.css`". The attacker sends a victim the link `/account/x.css`, the origin ignores the last part and returns the account page, and the edge stores it for the attacker to fetch. Cache by what the origin declares, and check that the content type matches the extension.

### What is inside one cache server?

**The obvious approach** is one file per object on an ordinary filesystem. With 160 million objects per server, the file metadata alone will not fit in memory, so a hit can cost several disk reads before the first byte.

**Instead**, keep the small index in RAM and write bodies one after another into large segment files. A hit is one hash lookup and one SSD read. When the disk fills, reclaim the oldest segment, copying forward the few objects in it that are still popular. That gives you eviction with no per-object deletes and no fragmentation.

**Admission matters as much as eviction.** A large share of URLs are requested once and never again. Writing each one to SSD wears the drive and pushes out useful objects. Keep a compact record of keys seen recently and write to disk only on the second request.

At peak, a location's 12,500 misses a second × 25 KB is about 310 MB a second of new data. Over 20 servers that is 16 MB a second each, or about 1.3 TB a day of writes, which admission reduces further.

**Across the servers in a location**, a load balancer spreads connections and each server forwards the lookup to the owner chosen by consistent hashing. Without that, all 20 servers hold the same popular objects and the location behaves like one server's cache instead of 20.

**What breaks:** one video segment becomes so popular that its owner saturates its network card. Count requests per key, and once a key crosses a threshold let several servers keep a copy.

> [Consistent Hashing](/system-design/core-concepts/05-consistent-hashing) and [Caching](/system-design/core-concepts/12-caching-patterns-and-invalidation).

### What happens when a popular object expires?

**The obvious approach** treats an expired entry as a miss. An object served 10,000 times a second from an origin that takes 200 ms to answer sends 2,000 requests to the origin before the first one returns. The origin slows, so more pile up.

```diagram
edge A -- miss --+
edge B -- miss --+--> shield: one fetch, the rest wait --> origin
edge C -- miss --+
```

**Instead**, decide in this order:

```
entry = lookup(key)
if entry is fresh:                      serve it
elif within stale-while-revalidate:     serve it now
                                        start one refresh if none is running
else:                                   join the fetch for this key, or start it
if the fetch fails and within stale-if-error:  serve the old copy
```

- **Request merging** happens at every tier, and consistent hashing means only one server per tier can be fetching a key.
- **Refresh** with `If-None-Match`. A 304 renews the entry without sending the body again.
- **Jitter** shortens each stored lifetime by a small random amount, so objects cached together do not expire together. Shorten only, never extend past what the origin allowed.

**What fails next:** the merged fetch turns out to be uncacheable, say a response with `Set-Cookie`. You must not hand that one response to all the waiters, because it belongs to one user. Release them to fetch separately, and remember for a few seconds that this key cannot be merged. Also give waiters a timeout, or one hung origin connection stalls them all.

### How do you purge everywhere in under 30 seconds?

**Best of all, do not need to.** Put a content hash in the file name, such as `app.4f2a.js`, cache it for a year and change the HTML that points to it.

**The obvious approach** for the rest is to have the control API call every server. With 4,000 servers, some are always restarting or unreachable, and the caller cannot tell which ones missed the call.

**Instead**, append the purge to a durable log. Every location reads **all** of it and reports the sequence number it has reached. A location that was offline replays what it missed before serving again.

```diagram
API --> purge log --> origin shield --ack--> regional shields --ack--> edges
                                                                          |
              status page <------- applied_seq per location <-------------+
```

**Order matters.** Apply at the origin shield first, then the regional shields, then the edges, each tier after the one above confirms. Otherwise an edge deletes its copy and immediately refills the old one from a shield that has not heard yet.

A second race hides inside that one. A fetch that started before the purge can finish after it. That is why an entry is stamped with the log position from when its fetch **began**, not when it was stored. Request merging needs the same rule: a request that arrives after a purge must not join a fetch that began before it.

**Purge by tag cannot scan 160 million entries** per server. Record `tag_purged[tag] = seq` and treat any older entry with that tag as dead on its next lookup. The purge costs one map write. A background scrub deletes the bytes later, which a legal removal must be able to report as finished.

**What breaks:** a location loses its link to the log but keeps serving. Set a limit, say a few minutes without contact, after which it stops serving cached content for sites that require hard purge and passes requests upward instead.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| One cache server dies | A few slower requests | It leaves the hash ring and neighbours take its share |
| A whole location fails | Connections reset, then slower | Withdraw its route. The next location is cold, and shields absorb the wave |
| Origin shield fails | Misses take longer | Hash its keys onto other shield servers, and cap concurrent origin fetches |
| Customer origin is down | Cached content still works | Serve stale inside the allowed window, back off, return a clear error for the rest |
| Purge log unavailable | Purges are delayed | Delivery continues, the API reports purges as pending |
| Bad configuration pushed | Errors everywhere at once | Roll to a few locations first, watch error rates, roll back automatically |
| Certificate expires | Browsers refuse the site | Renew weeks early and alert on days remaining |

The configuration row deserves a sentence aloud: your own deploy is the failure most likely to take down every location together, so staged rollout is part of the design.

> [Object Storage and CDN](/system-design/technologies/object-storage-and-edge).

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Shield tiers | Much less origin load | An extra hop on a miss and more places to purge |
| Long lifetimes | A high hit ratio | Slower changes without a purge |
| Serving stale | Survives origin failures | Users may see old content |
| Pull on demand | Stores only what is requested | The first viewer pays for the miss |
| Anycast | Failover without client changes | Little control over which location wins |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "DNS sends users to the closest server" | Compare DNS with Anycast and their failover times |
| "On a miss, go to the origin" | Shield the origin and merge identical misses |
| "Purge by deleting the key" | Purge is a fan-out to every tier in order, with acknowledgements |
| "Cache the API responses too" | Say what is in the key and what must never be cached |
| "Set a TTL" | Versioned URLs, revalidation and serving stale |

**How deep to go:** with one to two years of experience, edge caching, cache headers and origin protection are enough. Senior candidates are expected to cover purge propagation, cache key safety and rollout.

## 60-second recall

- **Route:** Anycast, with DNS steering on top.
- **Read:** edge, regional shield, origin shield, origin.
- **Key:** customer plus normalised URL plus `Vary`.
- **Server:** tiny RAM index, segment files on SSD, admit on second request.
- **Stampede:** merge misses, serve stale, add jitter.
- **Change:** versioned URLs first, ordered purge log second.
- **Line to remember:** a wrong cache key is a data leak.

:::depth Senior | TLS at the edge | Ending the handshake nearby saves hundreds of milliseconds, even for uncacheable pages.
A new HTTPS connection costs a TCP handshake and a TLS 1.3 handshake before the first request, so two round trips of setup and a third for the request and reply.

Take a user 150 ms of round trip from the origin and 10 ms from an edge. Going direct costs about 450 ms to the first byte. Ending both handshakes at the edge costs 30 ms for a cache hit. For a miss it costs those 30 ms plus one trip to the origin on a connection the edge already holds open, roughly 180 ms in total. You still win without caching anything.

The price is that private keys, or the ability to use them, must exist in many locations. Keep them encrypted, limit which servers can read them, rotate automatically and prefer short-lived certificates. Some customers will not hand over a key at all, so offer a remote signing call to their key server and accept one extra round trip on full handshakes.

Resumption with early data removes another round trip, but an attacker can replay that first request. Allow it only for requests that are safe to repeat, such as a `GET` with no side effects.
:::

:::depth Senior | Large files and video | Do not fetch 4 GB to answer a request for 1 MB.
Split large objects into fixed-size slices, say 1 MB, each cached under `key + slice number` and fetched from above with a range request. A viewer who seeks to the middle of a 4 GB file pulls a few slices, not 4,000. The slices also spread over different servers in the location, so one large file does not land on a single owner.

The risk is mixing versions. If the customer replaces the file while half the slices are cached, a download stitches old and new bytes together into corrupt output. Store the origin's `ETag` with every slice, request further slices with `If-Match`, and drop all slices for the object when it changes. Versioned file names avoid the problem entirely.

Video already arrives as segments of a few seconds, so it fits well without slicing. The hard moment is a live event, where hundreds of thousands of players ask for the newest segment within the same second, before anyone has cached it. Request merging turns that into one upstream fetch per server per tier. Without it, every new segment is a stampede.
:::

:::depth Senior | Push, pull and warming | Fill the cache early only when you can predict demand.
Pull is the default. The first request fetches the object, you store only what people want, and there is nothing to plan. Its cost is one slow request per object per location.

Warming copies content before anyone asks, through the warm API. Use it when a wave of simultaneous misses is certain, such as a game patch at a fixed hour. A 50 GB patch warmed into 200 locations is 10 TB of copying, so send it to the shields first and let the busy edges pull from them.

Do not warm everything everywhere. A location where nobody plays that game loses 50 GB of disk and may evict content in active use. Choose locations from past download data.

Small locations will always show a lower hit ratio than the global figure, because they see fewer repeat requests. An individual edge at 60 to 70 percent can coexist with a global result above 95 percent once the shields are counted, so define which ratio you mean before you promise one.
:::

:::depth Staff | Multiple CDNs | Redundancy against a whole provider, at the price of the lowest common features.
Large customers split traffic between two or more providers and steer it using latency and error measurements taken by real users' browsers or players. DNS or the client library shifts the share when one provider degrades.

It protects against a provider-wide failure or a bad configuration push. The costs are real. Purge APIs, tag support and header handling differ, so every purge is sent to each provider and tracked until each confirms. The slowest provider sets your purge guarantee. Cache key rules must be written twice and tested for drift, since a difference can leak content on one side only.

Each provider also has its own cold cache. Splitting traffic in half lowers both hit ratios and raises origin load. Put one shield that you control in front of the origin, so both providers miss into the same place.

Keep enough capacity headroom on the survivor. If each provider normally takes half, a failover doubles one of them, and its contract and caches need to be ready for that.
:::

:::depth Staff | Origin protection | The CDN must not become the attack.
Attackers add a random query string to every request, so that each one has a new cache key and misses. Include only the parameters a site declares, so `?x=8812` changes nothing. Where all parameters matter, limit concurrent origin fetches per customer at the origin shield and queue or reject the excess.

Cache error responses such as 404 briefly, say for a few seconds to a minute, so repeated requests for a missing file stop at the edge. Never cache an error for long, or one bad minute at the origin lasts all day. A 500 should normally fall back to stale content rather than be cached.

Lock the origin down so that it accepts traffic only from your shields, using mutual TLS or a signed header that you rotate. An address allow list alone is weak, because other customers of the same CDN share those addresses. If the origin address leaks and is not locked, attackers simply go around you.

Finally, apply limits at the edge per client and per site. It is far cheaper to reject a flood in 200 places than at one origin.
:::
