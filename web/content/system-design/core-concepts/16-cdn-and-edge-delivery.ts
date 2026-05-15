export const title = "CDN, Edge Caching, and Content Delivery";
export const summary = "| | |";
export const content = `# CDN, Edge Caching, and Content Delivery

| | |
|---|---|
| **Study time** | 25 min |
| **Interview weight** | Very High — CDN is the first scale answer for any read-heavy, geo-distributed service |
| **Prerequisites** | Caching Patterns (12), Network Protocols (03), DNS (from 03) |
| **Taught in** | CDN, Video Streaming (YouTube), Instagram, Netflix, Dropbox, Ecommerce, Chat (file uploads), TikTok, Notification System (static assets) |

## Why Interviewers Ask This

"A CDN" is the lazy answer to latency problems. Interviewers probe: (1) What exactly are you caching? (2) What are your cache keys? (3) How do you invalidate globally and fast? (4) How do you protect your origin? A candidate who understands CDN internals — cache hierarchies, invalidation strategies, origin shielding, cache poisoning — has real production experience.

## CDN Architecture

### The Physical Layout

\`\`\`
                    [Origin Server]  (your datacenter)
                          │
                    [Shield / Mid-Tier Cache]  (regional aggregation)
                    ┌─────────┼─────────┐
               [Edge PoP 1]  [Edge PoP 2]  [Edge PoP 3]  ... (near users)
               ┌───┼───┐
          [User A] [User B] [User C]
\`\`\`

- **Edge PoP (Point of Presence)**: Nearest cache layer to users; serves content with minimal latency
- **Shield / Mid-Tier Cache**: Aggregates Edge requests to reduce origin load; if Edge misses, Shield likely has it
- **Origin**: Your actual backend servers; should rarely be hit directly

### How a Request Flows

\`\`\`
User request → Edge PoP
  ├─ Cache HIT (90%+ target) → Return immediately
  └─ Cache MISS
      └─ Shield Cache
          ├─ HIT → Return to Edge (cache it) → Return to User
          └─ MISS → Origin Server → Return to Shield → Return to Edge → Return to User
\`\`\`

Every miss cascades. A high miss ratio (low hit ratio) means your origin gets hammered.

## Cache Key Design — The Most Important Decision

The cache key defines what makes content "the same" vs "different."

### Cache Key Components

| Component | What to include | Why you'd exclude |
|---|---|---|
| **URL path** | Always | Core identifier |
| **Query parameters** | \`?version=2\` (changes content) | \`?utm_source=twitter\` (marketing tracking) |
| **Headers** | \`Accept-Language\` (different languages) | \`User-Agent\` (unless serving different content) |
| **Cookies** | Session cookie (authenticated vs public) | Tracking cookies |
| **Device type** | Mobile vs Desktop layout | Only if content genuinely differs |
| **Protocol** | HTTP vs HTTPS | Usually same content |

### Good Cache Key → High Hit Ratio
\`\`\`
https://cdn.example.com/images/product_1234.webp
\`\`\`

### Bad Cache Key → Low Hit Ratio
\`\`\`
https://cdn.example.com/images/product_1234.webp?session=abc&timestamp=1234567890
\`\`\`
Every request has a unique key → zero cache reuse.

### Real-World Cache Key Strategy
\`\`\`
For static assets:  URL only (versioned: /v3/logo.png)
For API responses:  URL + Accept-Language + Authorization (per-user)
For images:         URL + requested dimensions (?w=400)
For video chunks:   URL only (segment_001.ts)
\`\`\`

## CDN Caching Strategies

### 1. Static Content (Images, CSS, JS, Fonts)

- **TTL**: Very long (30 days to 1 year)
- **Versioned URLs**: \`/app.v3.abc123.js\` → new version = new URL → never invalidate
- **Cache key**: URL only
- **Hit ratio target**: 99%+ (essentially everything cached after first request)

### 2. Semi-Dynamic Content (API Responses, User Profiles, Product Pages)

- **TTL**: Short (30 seconds to 5 minutes)
- **Cache key**: URL + Accept-Language + Authorization (partial)
- **Hit ratio target**: 80-90%
- **Freshness**: Use \`stale-while-revalidate\` to serve slightly stale while refreshing in background

### 3. Dynamic / Personalized Content (User Feed, Dashboard)

- Cannot be fully cached at CDN (per-user)
- BUT: Edge can cache the "shell" / framework; personalized content loaded client-side
- Or: CDN edge function (Cloudflare Workers, Lambda@Edge) assembles personalized page at edge

## Invalidation — The Hard Problem

### Cache Invalidation Strategies

| Strategy | How | Speed | Cost |
|---|---|---|---|
| **Purge by URL** | DELETE specific cached object | Instant (< 1 second) | Per-object purge API calls |
| **Purge by pattern** | DELETE \`*.png\`, \`/images/*\` | Instant | Wildcard purge; careful with broad patterns |
| **Purge by tag** | Tag objects at cache time: \`tag: "product-1234"\`; purge by tag later | Instant (tag-based) | Tags must be added at cache-set time |
| **Purge all** | DELETE entire cache | Instant | Massive origin load — last resort |
| **Short TTL** | Content expires quickly; next request fetches fresh | 0 to TTL seconds | Origin load proportional to TTL |
| **Versioned URLs** | Change URL → effectively "invalidate" (old URL dies with TTL) | TTL seconds | Simple; no purge API needed |

### Invalidation Timing Problem
\`\`\`
User uploads new profile picture
  → Origin updates → Purge signal sent to CDN
  → Edge PoPs globally purge cache entry
  → Next request: cache miss → fetch from origin → cache

Time to global consistency: Purge propagation time (~1-5 seconds)
\`\`\`

### Stale-While-Revalidate

\`\`\`
Cache-Control: max-age=60, stale-while-revalidate=300
\`\`\`

Serves stale content up to 5 minutes while asynchronously refreshing in background. Users never experience a cache-miss latency spike.

## Origin Protection

Without protection, a cache-miss storm or malicious cache-busting can overwhelm your origin.

### Protection Layers

1. **Shield / Mid-Tier Cache**: All Edge misses hit Shield first. If 100 Edges miss, only 1 request goes to Origin.
2. **Origin Rate Limiting**: Origin rejects requests above threshold → CDN serves stale content
3. **Cache-on-miss with TTL**: Even on miss, cache the error response (short TTL) to prevent retry storms
4. **Stale-if-error**: If origin is unreachable, serve stale content up to X seconds
5. **Request collapsing**: Multiple identical requests = single origin fetch

### Cache Stampede at CDN Scale

A popular page expires → thousands of users simultaneously miss → origin dies.

**CDN-specific solutions**:
- **Request collapsing** (built into most CDNs)
- **Stale-while-revalidate** (never serve a cache miss to users)
- **Pre-warming**: Cron jobs hit CDN to keep hot pages cached

## Real CDN Usage in Common Systems

| System | What's Cached | TTL | Cache Key | Hit Ratio Target |
|---|---|---|---|---|
| **YouTube** | Video chunks (segments), thumbnails, static UI | Segments: permanent; Thumbnails: 1 day | URL | 99%+ |
| **Netflix** | Video segments (adaptive bitrate), catalog metadata, images | Segments: long; Metadata: 5 min | URL + bitrate variant | 99%+ |
| **Instagram** | Photos (versioned), stories (24h TTL), static assets | Photos: 30 days; Stories: 24h max | URL only | 95%+ |
| **Ecommerce** | Product images, category pages, search cache | Images: 7 days; Category: 5 min | URL | 80-90% |
| **News** | Article content, images | Article: 30s (breaking news); Images: 30 days | URL | 70-90% |

## CDN Security

| Threat | Mitigation |
|---|---|
| **Cache poisoning** (inject malicious content into cache) | Validate Vary headers; restrict which headers form cache key |
| **DDoS** | CDN absorbs attack at edge; rate limit per IP; WAF rules at edge |
| **Hotlinking** (other sites linking your assets) | Referrer check; signed URLs (short-lived tokens) |
| **Unauthorized access** | Signed cookies / signed URLs with HMAC expiry; origin authentication |
| **TLS stripping** | HSTS headers; redirect HTTP → HTTPS at edge |

## How to Answer CDN Questions in an Interview

1. **What goes in CDN?** "Static assets with versioned URLs — images, CSS, JS. Also, semi-dynamic product pages with 5-minute TTL. Video chunks for YouTube-like systems."

2. **Cache key design?** "For static: URL only, versioned paths. For API: URL + Accept-Language + Authorization. We exclude tracking query params and User-Agent to maintain high hit ratio."

3. **Invalidation strategy?** "Static: versioned URLs — never invalidate. Semi-dynamic: short TTL + stale-while-revalidate. If instant invalidation needed (profile photo change), purge by tag or URL."

4. **Origin protection?** "Shield cache + request collapsing + stale-if-error. Origin should see < 1% of total traffic."

5. **Multi-region?** "CDN inherently multi-region (PoPs globally). For dynamic origin, use geo-DNS to route to nearest datacenter. Origin shielding prevents cross-region origin storms."

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| "Put everything in CDN" | Not everything is cacheable | Distinguish: static (CDN-able), semi-dynamic (short TTL), per-user (not CDN-able) |
| Poor cache key | Every request gets a unique key → 0% hit ratio | Exclude tracking params, timestamps, random query strings |
| No invalidation plan | Content changes, users see stale data | Describe: versioned URLs for static; tag-based purge for dynamic |
| Origin storm on purge | Invalidating everything → origin gets 100% of traffic | Stale-while-revalidate; phased invalidation; shield cache |
| Cache poisoning blind spot | Attacker manipulates cache → serves malicious content to users | Validate headers in cache key; signed URLs for sensitive content |
| No measurement | "We use CDN" — but what's the hit ratio? | Mention: "We'd track hit ratio by content type. Static > 99%, dynamic > 80%." |

## Where This Appears Across the 103 Problems

- **CDN** (Problem 18): This IS the core architecture — PoP design, cache hierarchy, origin shielding, invalidation
- **Video Streaming** (Problem 17): Chunk-based video caching at edge; adaptive bitrate delivery
- **Instagram** (Problem 2 Batch 2): Photo CDN (pre-signed URLs, S3 origin), story caching
- **Dropbox** (Problem 19): Delta sync reduces CDN usage; large file chunks cached at edge
- **Ecommerce** (Problem 23): Product image CDN; semi-dynamic product pages with short TTL
- **TikTok** (Problem 3 Batch 2): Short video segment caching at edge PoPs
- **YouTube** (Problem 17): Video chunk caching with high hit ratio targets

## 5-Minute Revision Card

- CDN hierarchy: Edge PoPs → Shield/Mid-Tier → Origin
- Cache key = what makes content unique. Include: URL + content-affecting headers. Exclude: tracking params, random tokens
- Static: versioned URLs + long TTL. Semi-dynamic: short TTL + stale-while-revalidate. Per-user: not CDN-able
- Invalidation: versioned URLs (no purge needed), tag-based purge (targeted), purge by URL (instant)
- Origin protection: Shield cache, request collapsing, stale-if-error, origin rate limiting
- Hit ratio targets: static 99%+, semi-dynamic 80-90%, personalized 0-20% (not CDN)
- Stale-while-revalidate + stale-if-error are critical for smooth user experience under origin failure`;
