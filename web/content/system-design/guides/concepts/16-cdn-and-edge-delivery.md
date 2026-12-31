A content delivery network keeps copies of your responses in many places near users and answers from there. It pays off when many people ask for the same bytes. The design work is in deciding what may be shared, for how long, and what happens on a miss.

> **The answer in 30 seconds.** Put public, repeatable content on a CDN. Give files versioned URLs and cache them for a long time, and give the small pointers to them a short lifetime. Build the cache key so one user can never receive another's response. Put a shield cache in front of the origin and merge duplicate misses. Keep private responses out of shared caches unless you have a precise permission model.

## Why it matters

A CDN helps in two ways: it moves repeated bytes off your servers, and it finishes the TCP and TLS handshakes close to the user, which saves long round trips even for uncacheable requests. It does not make a unique response cheap.

Do the bandwidth sum before drawing the edge:

```
edge bandwidth    = requests/s × response size × 8
origin bandwidth ≈ edge bandwidth × (1 - hit ratio)

200,000 requests/s × 20 KB      = 4 GB/s   = 32 Gb/s delivered
at a 95% hit ratio              = about 1.6 Gb/s from the origin
```

This assumes one origin response per miss. Real origin traffic also includes refreshes, revalidations, uncached requests and protocol overhead. Each tier's hit ratio has its own denominator, so do not multiply them without saying what each one counts.

Video makes the point stronger. A million viewers at 5 Mb/s is 5 Tb/s. No single origin serves that. Players fetch immutable segments from the CDN, while catalogue data and permission checks stay as application traffic, as in the [video streaming platform](/system-design/problems/15-video-streaming-platform).

## How it works

### The path of a request

```board
title: Edge, shield, origin
users [0,1] white: Users | routed to a nearby edge
a [1,0] white: Edge location A | local cache
b [1,2] white: Edge location B | local cache
shield [2,1] green: Shield cache | merges misses | one fill per key
origin [3,1] yellow: Origin | app and object storage
purge [3,0] red: Purge service | by URL or tag

users -> a
users -> b
a -> shield: miss
b -> shield: miss
shield -> origin: miss
origin !> purge: changed
purge !> a
```

1. **Choose an edge.** GeoDNS answers with an address based on health and weights, but sees the resolver's location and is cached for its TTL. Anycast announces one address from many places and lets internet routing pick, rerouting as routes converge. Neither promises the geographically closest site.
2. **Look up the cache key.** A hit ends here.
3. **Miss to a shield.** Each key is sent consistently to one regional shield, so edges do not each go to the origin.
4. **Merge equal fills.** One origin request per key serves many waiting requests. Bound their wait, and cap the number of different fills in flight, or random misses bypass the protection.
5. **Store by policy.** Respect cacheability, variants, lifetime, size and permissions. Do not keep a passing `5xx` as if it were content.
6. **Protect the origin.** Rate limits per key and in total, short queues, stale answers where allowed.

Purges reach every edge and the shield, not only the one in the drawing.

### The cache key is a security boundary

The key decides which requests count as "the same".

| Input | Include | Risk if wrong |
|---|---|---|
| Host, path, query | The tenant or site, real filters, content version. Drop tracking parameters only if they cannot change the response | Cross-tenant responses without the host, or no hits with random parameters |
| Representation headers | Only the headers that change the bytes, such as encoding or an image variant | The wrong format served, or thousands of variants from raw header values |
| Viewer and permissions | Prefer public objects or signed URLs, otherwise a permission variant | The worst failure: one user's private page served to another |
| Cookies and secrets | Keep raw session values out of keys and logs, and do not share personalised responses | Leaks, a near-zero hit ratio, accidental sharing |

### Headers that control it

```http
# Immutable file: new bytes always get a new URL
Cache-Control: public, max-age=31536000, immutable
ETag: "v81-000184"

# Private response: no cache keeps it
Cache-Control: private, no-store

# Public snapshot: browsers 10s, CDN 60s, then serve stale while refreshing
Cache-Control: public, max-age=10
CDN-Cache-Control: max-age=60, stale-while-revalidate=120
Vary: Accept-Encoding
```

`max-age` applies to every cache, and `s-maxage` overrides it for shared ones. By the HTTP standard, `s-maxage` also forbids a shared cache from serving the entry stale, so the snapshot above gives the edge its own `CDN-Cache-Control` header instead. Check that your CDN supports it. `Vary` splits the entry by the listed request headers, which only works if their values are normalised and your CDN honours them, so check. An `ETag` lets a cache ask "has this changed?" and receive a short `304`. It is not automatically a checksum, and never a permission check.

### Signed URLs

For private media, sign the URL with an expiry and an HMAC. The edge verifies it without calling your origin for every segment.

```
/media/v81/720p/000184.m4s?expires=1767225600&sig=HMAC(secret, path + expires)
```

The link works for anyone who has it until it expires, and you cannot cheaply revoke it early. Keep lifetimes short for revocable content, and check deletion, entitlement and story expiry when you **issue** the URL or playlist. Leave the signature out of the cache key after verifying it, or every viewer misses. DRM licences are a separate protection for the content itself.

## Choosing and trade-offs

### Freshness per kind of content

The cleanest update is a new URL. Upload the new files under versioned or content-hashed names, wait until they are all durable, then switch the short-lived page or playlist that points to them. Clients holding the old pointer finish consistently.

| Content | Policy | How it changes |
|---|---|---|
| Video segments, images, hashed bundles | Long, immutable | Never overwrite a URL, publish a new one |
| Playlist or app HTML | Short lifetime or revalidate | Switch after referenced files exist, purge if required |
| Anonymous product or config response | Short lifetime with stale-while-revalidate | Purge by tag or surrogate key to tighten |
| Personal feed or account | Private, no-store | Not shared. A higher hit ratio is not worth a leak |

A new avatar therefore needs no purge: the profile points at a new URL. **Purge** is for removing or correcting something at an existing URL. It is asynchronous until every tier confirms. For legal or privacy deletion you need a complete purge **and** the origin refusing new requests. A soft purge marks entries stale and may keep serving them while refreshing. Tag purges need an index that has its own cost and delay.

`stale-while-revalidate` hides refresh latency, and `stale-if-error` keeps you up while the origin is down. Neither is right when a stale answer breaks a rule: stock, permissions, balances or revoked content. Add jitter so popular entries do not expire together.

### Streaming

HLS and DASH players fetch a playlist, then short segments. Packaging once as CMAF or fragmented MP4 lets both formats share the same cached files. Shorter or partial segments lower live delay and adapt faster, at the price of more requests, more playlist updates, more packaging work and more origin misses.

Warm the first segments and playlists of a big release, and let the long tail fill on demand. Byte-range requests cache well if ranges are handled consistently. Personalised ads can change each viewer's playlist while the content and ad segments stay shared. [Live streaming](/system-design/problems/61-live-streaming-platform) has playlists that change every few seconds, while [podcast delivery](/system-design/problems/64-podcast-delivery-platform) is mostly stable feeds and audio with conditional requests.

### Edge compute

Code at the edge can check tokens, resize images, assign experiments or add headers. Do not let it call a database in another region on each request: that brings back the delay and dependency the CDN removed. Expect execution limits, cold starts and state that is not instantly consistent.

### When not to bother

Use a CDN when repeated public bytes, distance to users or origin bandwidth dominate. Skip shared caching for unique personal responses, though you may still terminate connections at the edge. The edge is a [reverse proxy](/system-design/core-concepts/15-proxy-and-reverse-proxy-patterns) spread worldwide, and its miss handling matches [application caching](/system-design/core-concepts/12-caching-patterns-and-invalidation).

## Failure modes

| What breaks | What happens | Control |
|---|---|---|
| An edge location fails | Users and their misses move to other sites, which are cold for that content | Headroom, shield, merged fills |
| Origin fails | Cached immutable files still work, dynamic requests and writes do not | Stale serving where allowed, queue or reject writes |
| Broad purge | Every edge misses at once | Purge narrowly, prefer versioned URLs, limit origin concurrency |
| Viral release | Many cold edges ask for the same new file | Shield, merged fills, warm only predicted hot files |
| Bad cache rule | Private data shared, or errors cached | Default to no-store, test headers and keys |

Merging fills inside one edge process does not coordinate the whole fleet. A shield reduces duplicate misses across locations, but adds a lookup, storage and another tier to purge. Warming the whole catalogue wastes bandwidth and can overload the origin you meant to protect. The [CDN design](/system-design/problems/17-cdn) separates edge, regional and origin shield roles.

Running two CDN providers improves resilience, and costs you consistent keys and purges, certificates, monitoring and money twice.

Watch edge and shield hit ratios separately, origin requests and bytes, fill time, waiting fills, revalidation rate, purge age per tier, cached errors and the hottest keys or tenants. Split time to first byte into hit, miss and revalidated, because a good average can hide a struggling origin.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Put a CDN in front of everything" | Which content is shared, and what hit ratio you expect |
| "Purge when it changes" | Versioned URLs, with purge for removal |
| "Signed URLs secure it" | Anyone with the link can use it until expiry |
| "The CDN protects the origin" | Only with shielding, merged fills and limits, and not for cold or unique content |
| "Cache API responses" | Public ones with a stated key and lifetime, private ones `no-store` |
| "99% hit ratio, so we are fine" | Which requests, and what the other 1% costs the origin |

## 60-second recall

- **Pays off** for repeated bytes and long distances.
- **Origin traffic:** delivered traffic times (1 - hit ratio).
- **Key:** every input that changes the response or who may see it.
- **Updates:** new URL for new bytes, short lifetime on the pointer.
- **Miss path:** shield, merge, limit.
- **Private:** no-store, or signed URLs with short expiry.
- **Line to remember:** a CDN is a shared cache, so prove a response is safe to share.

:::depth Senior | How hit ratio moves origin load | The last few percent matter more than they look.
Take 100,000 requests a second at the edge.

| Edge hit ratio | Origin requests/s |
|---|---|
| 90% | 10,000 |
| 95% | 5,000 |
| 99% | 1,000 |

Going from 99% to 95% multiplies origin load by five. Common causes are a new query parameter in links that enters the key, a `Vary: User-Agent` that creates thousands of variants, a lifetime shortened during an incident and never restored, or a deploy that changes every asset URL at once.

The last one is worth designing for. Hash each file separately, so an unchanged file keeps its URL across releases and stays cached. Keep old files available for a while, because pages loaded before the deploy still ask for them. Upload new files before publishing the HTML that references them.

With a shield, say 100,000 edge requests at 90% gives 10,000 to the shield, and a shield hit ratio of 80% of **those** leaves 2,000 at the origin. That is 98% overall offload, computed from stages with different denominators.
:::

:::depth Senior | Caching errors and missing objects | A briefly cached failure protects the origin, a long one is an outage you made.
A link to a missing image goes viral. Every request misses and reaches the origin, since nothing was stored. Caching the `404` for 30 seconds turns thousands of requests a second into roughly one per edge or shield per window.

But consider upload flows. A client requests `/avatar/v9.jpg` a moment before the object is written, the edge caches the `404`, and the user sees a broken image after the upload succeeded. Publish the reference only after the object is durable, and keep negative lifetimes short.

For `5xx`, cache for a few seconds at most, and prefer serving the last good copy with `stale-if-error`. Never cache an error for the immutable lifetime of the URL, which can happen if the origin sends a long `max-age` on every response regardless of status. Set cache headers from the response outcome, not from the route alone.

Check your provider's defaults for which status codes it stores without explicit headers. They differ, and assuming is how a temporary failure becomes a day-long one.
:::

:::depth Staff | Taking something down now | Deletion needs the origin to say no before the caches are cleared.
A user deletes a photo for privacy reasons. Its URL was cached for a year at many edges and in browsers.

Order matters. First mark it deleted at the source of truth, so the origin refuses it. Then purge the CDN, including shields, and every derived size or format, which is why grouping them under one tag helps. Verify acknowledgements and retry. Purge first and a request in between can refill the edge from the still-available origin.

A CDN purge cannot remove a copy from a user's browser or a saved file. So for content that may need recall, do not give browsers a one-year lifetime: use a short `max-age` and a long `s-maxage`, so the CDN keeps it and you can purge there. Signed URLs with short expiry add a second limit, although already cached browser copies remain.

The design question is therefore decided at upload time: is this content ever revocable? Product logos can be immutable for a year. User photos should trade a few extra revalidations for the ability to take them down. State the promise, such as "gone from our servers and CDN within minutes", and do not promise more than that.
:::
