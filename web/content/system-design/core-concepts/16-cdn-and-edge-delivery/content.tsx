import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2, diagram3 } from "./ascii";

export const title = "CDN, Edge Caching, and Content Delivery";
export const summary = "'A CDN' is the lazy answer to latency problems. architectural analysis probes: (1) What exactly are you caching? (2) What are your cache keys? (3) How do you...";

const tableData_0 = [
  {
    "component": "**URL path**",
    "what_to_include": "Always",
    "why_you_d_exclude": "Core identifier"
  },
  {
    "component": "**Query parameters**",
    "what_to_include": "\\`?version=2\\` (changes content)",
    "why_you_d_exclude": "\\`?utm_source=twitter\\` (marketing tracking)"
  },
  {
    "component": "**Headers**",
    "what_to_include": "\\`Accept-Language\\` (different languages)",
    "why_you_d_exclude": "\\`User-Agent\\` (unless serving different content)"
  },
  {
    "component": "**Cookies**",
    "what_to_include": "Session cookie (authenticated vs public)",
    "why_you_d_exclude": "Tracking cookies"
  },
  {
    "component": "**Device type**",
    "what_to_include": "Mobile vs Desktop layout",
    "why_you_d_exclude": "Only if content genuinely differs"
  },
  {
    "component": "**Protocol**",
    "what_to_include": "HTTP vs HTTPS",
    "why_you_d_exclude": "Usually same content"
  }
];

const tableData_1 = [
  {
    "strategy": "**Purge by URL**",
    "how": "DELETE specific cached object",
    "speed": "Instant (< 1 second)",
    "cost": "Per-object purge API calls"
  },
  {
    "strategy": "**Purge by pattern**",
    "how": "DELETE \\`*.png\\`, \\`/images/*\\`",
    "speed": "Instant",
    "cost": "Wildcard purge; careful with broad patterns"
  },
  {
    "strategy": "**Purge by tag**",
    "how": "Tag objects at cache time: \\`tag: \"product-1234\"\\`; purge by tag later",
    "speed": "Instant (tag-based)",
    "cost": "Tags must be added at cache-set time"
  },
  {
    "strategy": "**Purge all**",
    "how": "DELETE entire cache",
    "speed": "Instant",
    "cost": "Massive origin load — last resort"
  },
  {
    "strategy": "**Short TTL**",
    "how": "Content expires quickly; next request fetches fresh",
    "speed": "0 to TTL seconds",
    "cost": "Origin load proportional to TTL"
  },
  {
    "strategy": "**Versioned URLs**",
    "how": "Change URL → effectively \"invalidate\" (old URL dies with TTL)",
    "speed": "TTL seconds",
    "cost": "Simple; no purge API needed"
  }
];

const tableData_2 = [
  {
    "system": "**YouTube**",
    "what_s_cached": "Video chunks (segments), thumbnails, static UI",
    "ttl": "Segments: permanent; Thumbnails: 1 day",
    "cache_key": "URL",
    "hit_ratio_target": "99%+"
  },
  {
    "system": "**Netflix**",
    "what_s_cached": "Video segments (adaptive bitrate), catalog metadata, images",
    "ttl": "Segments: long; Metadata: 5 min",
    "cache_key": "URL + bitrate variant",
    "hit_ratio_target": "99%+"
  },
  {
    "system": "**Instagram**",
    "what_s_cached": "Photos (versioned), stories (24h TTL), static assets",
    "ttl": "Photos: 30 days; Stories: 24h max",
    "cache_key": "URL only",
    "hit_ratio_target": "95%+"
  },
  {
    "system": "**Ecommerce**",
    "what_s_cached": "Product images, category pages, search cache",
    "ttl": "Images: 7 days; Category: 5 min",
    "cache_key": "URL",
    "hit_ratio_target": "80-90%"
  },
  {
    "system": "**News**",
    "what_s_cached": "Article content, images",
    "ttl": "Article: 30s (breaking news); Images: 30 days",
    "cache_key": "URL",
    "hit_ratio_target": "70-90%"
  }
];

const tableData_3 = [
  {
    "threat": "**Cache poisoning** (inject malicious content into cache)",
    "mitigation": "Validate Vary headers; restrict which headers form cache key"
  },
  {
    "threat": "**DDoS**",
    "mitigation": "CDN absorbs attack at edge; rate limit per IP; WAF rules at edge"
  },
  {
    "threat": "**Hotlinking** (other sites linking your assets)",
    "mitigation": "Referrer check; signed URLs (short-lived tokens)"
  },
  {
    "threat": "**Unauthorized access**",
    "mitigation": "Signed cookies / signed URLs with HMAC expiry; origin authentication"
  },
  {
    "threat": "**TLS stripping**",
    "mitigation": "HSTS headers; redirect HTTP → HTTPS at edge"
  }
];

const tableData_4 = [
  {
    "trap": "\"Put everything in CDN\"",
    "why_it_kills_you": "Not everything is cacheable",
    "how_to_avoid": "Distinguish: static (CDN-able), semi-dynamic (short TTL), per-user (not CDN-able)"
  },
  {
    "trap": "Poor cache key",
    "why_it_kills_you": "Every request gets a unique key → 0% hit ratio",
    "how_to_avoid": "Exclude tracking params, timestamps, random query strings"
  },
  {
    "trap": "No invalidation plan",
    "why_it_kills_you": "Content changes, users see stale data",
    "how_to_avoid": "Describe: versioned URLs for static; tag-based purge for dynamic"
  },
  {
    "trap": "Origin storm on purge",
    "why_it_kills_you": "Invalidating everything → origin gets 100% of traffic",
    "how_to_avoid": "Stale-while-revalidate; phased invalidation; shield cache"
  },
  {
    "trap": "Cache poisoning blind spot",
    "why_it_kills_you": "Attacker manipulates cache → serves malicious content to users",
    "how_to_avoid": "Validate headers in cache key; signed URLs for sensitive content"
  },
  {
    "trap": "No measurement",
    "why_it_kills_you": "\"We use CDN\" — but what's the hit ratio?",
    "how_to_avoid": "Mention: \"We'd track hit ratio by content type. Static > 99%, dynamic > 80%.\""
  }
];

export const content: ConceptContent = {
  slug: "16-cdn-and-edge-delivery",
  title,
  summary,
  order: 16,
  sections: [
    {
      type: "section-1",
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>"A CDN" is the lazy answer to latency problems. architectural analysis probes: (1) What exactly are you caching? (2) What are your cache keys? (3) How do you invalidate globally and fast? (4) How do you protect your origin? A candidate who understands CDN internals — cache hierarchies, invalidation strategies, origin shielding, cache poisoning — has real production experience.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <h3>The Physical Layout</h3>
          <AsciiDiagram diagram={diagram1} />
          <ul>
  <li><strong>Edge PoP (Point of Presence)</strong>: Nearest cache layer to users; serves content with minimal latency</li>
  <li><strong>Shield / Mid-Tier Cache</strong>: Aggregates Edge requests to reduce origin load; if Edge misses, Shield likely has it</li>
  <li><strong>Origin</strong>: Your actual backend servers; should rarely be hit directly</li>
</ul>
          <h3>How a Request Flows</h3>
          <AsciiDiagram diagram={diagram2} />
          <p>Every miss cascades. A high miss ratio (low hit ratio) means your origin gets hammered.</p>
          <h3>Cache Key Design — The Most Important Decision</h3>
          <p>The cache key defines what makes content "the same" vs "different."</p>
          <h3>Cache Key Components</h3>
          <ContentTable headers={["Component","What to include","Why you'd exclude"]} rows={tableData_0} />
          <h3>Good Cache Key {"\u2192"} High Hit Ratio</h3>
          <CodeBlock language="text" code={"https://cdn.example.com/images/product_1234.webp"} />
          <h3>Bad Cache Key {"\u2192"} Low Hit Ratio</h3>
          <CodeBlock language="text" code={"https://cdn.example.com/images/product_1234.webp?session=abc&timestamp=1234567890"} />
          <p>Every request has a unique key {"\u2192"} zero cache reuse.</p>
          <h3>Real-World Cache Key Strategy</h3>
          <CodeBlock language="text" code={"For static assets:  URL only (versioned: /v3/logo.png)\nFor API responses:  URL + Accept-Language + Authorization (per-user)\nFor images:         URL + requested dimensions (?w=400)\nFor video chunks:   URL only (segment_001.ts)"} />
          <h3>CDN Caching Strategies</h3>
          <h3>1. Static Content (Images, CSS, JS, Fonts)</h3>
          <ul>
  <li><strong>TTL</strong>: Very long (30 days to 1 year)</li>
  <li><strong>Versioned URLs</strong>: \<code>/app.v3.abc123.js\</code> {"\u2192"} new version = new URL {"\u2192"} never invalidate</li>
  <li><strong>Cache key</strong>: URL only</li>
  <li><strong>Hit ratio target</strong>: 99%+ (essentially everything cached after first request)</li>
</ul>
          <h3>2. Semi-Dynamic Content (API Responses, User Profiles, Product Pages)</h3>
          <ul>
  <li><strong>TTL</strong>: Short (30 seconds to 5 minutes)</li>
  <li><strong>Cache key</strong>: URL + Accept-Language + Authorization (partial)</li>
  <li><strong>Hit ratio target</strong>: 80-90%</li>
  <li><strong>Freshness</strong>: Use \<code>stale-while-revalidate\</code> to serve slightly stale while refreshing in background</li>
</ul>
          <h3>3. Dynamic / Personalized Content (User Feed, Dashboard)</h3>
          <ul>
  <li>Cannot be fully cached at CDN (per-user)</li>
  <li>BUT: Edge can cache the "shell" / framework; personalized content loaded client-side</li>
  <li>Or: CDN edge function (Cloudflare Workers, Lambda@Edge) assembles personalized page at edge</li>
</ul>
          <h3>Invalidation — The Hard Problem</h3>
          <h3>Cache Invalidation Strategies</h3>
          <ContentTable headers={["Strategy","How","Speed","Cost"]} rows={tableData_1} />
          <h3>Invalidation Timing Problem</h3>
          <AsciiDiagram diagram={diagram3} />
          <h3>Stale-While-Revalidate</h3>
          <CodeBlock language="text" code={"Cache-Control: max-age=60, stale-while-revalidate=300"} />
          <p>Serves stale content up to 5 minutes while asynchronously refreshing in background. Users never experience a cache-miss latency spike.</p>
          <h3>Origin Protection</h3>
          <p>Without protection, a cache-miss storm or malicious cache-busting can overwhelm your origin.</p>
          <h3>Protection Layers</h3>
          <ol>
  <li><strong>Shield / Mid-Tier Cache</strong>: All Edge misses hit Shield first. If 100 Edges miss, only 1 request goes to Origin.</li>
  <li><strong>Origin Rate Limiting</strong>: Origin rejects requests above threshold {"\u2192"} CDN serves stale content</li>
  <li><strong>Cache-on-miss with TTL</strong>: Even on miss, cache the error response (short TTL) to prevent retry storms</li>
  <li><strong>Stale-if-error</strong>: If origin is unreachable, serve stale content up to X seconds</li>
  <li><strong>Request collapsing</strong>: Multiple identical requests = single origin fetch</li>
</ol>
          <h3>Cache Stampede at CDN Scale</h3>
          <p>A popular page expires {"\u2192"} thousands of users simultaneously miss {"\u2192"} origin dies.</p>
          <p><strong>CDN-specific solutions</strong>:</p>
          <ul>
  <li><strong>Request collapsing</strong> (built into most CDNs)</li>
  <li><strong>Stale-while-revalidate</strong> (never serve a cache miss to users)</li>
  <li><strong>Pre-warming</strong>: Cron jobs hit CDN to keep hot pages cached</li>
</ul>
          <h3>Real CDN Usage in Common Systems</h3>
          <ContentTable headers={["System","What's Cached","TTL","Cache Key","Hit Ratio Target"]} rows={tableData_2} />
          <h3>CDN Security</h3>
          <ContentTable headers={["Threat","Mitigation"]} rows={tableData_3} />
          <h3>How to Answer CDN Questions in production environments</h3>
          <ol>
  <li><strong>What goes in CDN?</strong> "Static assets with versioned URLs — images, CSS, JS. Also, semi-dynamic product pages with 5-minute TTL. Video chunks for YouTube-like systems."</li>
</ol>
          <ol>
  <li><strong>Cache key design?</strong> "For static: URL only, versioned paths. For API: URL + Accept-Language + Authorization. We exclude tracking query params and User-Agent to maintain high hit ratio."</li>
</ol>
          <ol>
  <li><strong>Invalidation strategy?</strong> "Static: versioned URLs — never invalidate. Semi-dynamic: short TTL + stale-while-revalidate. If instant invalidation needed (profile photo change), purge by tag or URL."</li>
</ol>
          <ol>
  <li><strong>Origin protection?</strong> "Shield cache + request collapsing + stale-if-error. Origin should see &lt; 1% of total traffic."</li>
</ol>
          <ol>
  <li><strong>Multi-region?</strong> "CDN inherently multi-region (PoPs globally). For dynamic origin, use geo-DNS to route to nearest datacenter. Origin shielding prevents cross-region origin storms."</li>
</ol>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_4} />
        </div>
      ),
    },
    {
      type: "section-4",
      title: "3. Practical Real-World Implementations",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <ul>
  <li><strong>CDN</strong> (Problem 18): This IS the core architecture — PoP design, cache hierarchy, origin shielding, invalidation</li>
  <li><strong>Video Streaming</strong> (Problem 17): Chunk-based video caching at edge; adaptive bitrate delivery</li>
  <li><strong>Instagram</strong> (Problem 2 Batch 2): Photo CDN (pre-signed URLs, S3 origin), story caching</li>
  <li><strong>Dropbox</strong> (Problem 19): Delta sync reduces CDN usage; large file chunks cached at edge</li>
  <li><strong>Ecommerce</strong> (Problem 23): Product image CDN; semi-dynamic product pages with short TTL</li>
  <li><strong>TikTok</strong> (Problem 3 Batch 2): Short video segment caching at edge PoPs</li>
  <li><strong>YouTube</strong> (Problem 17): Video chunk caching with high hit ratio targets</li>
</ul>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Takeaways & Core Concepts Summary",
      icon: "⏱️",
      content: (
        <div className="stack-md">
          <ul>
  <li>CDN hierarchy: Edge PoPs {"\u2192"} Shield/Mid-Tier {"\u2192"} Origin</li>
  <li>Cache key = what makes content unique. Include: URL + content-affecting headers. Exclude: tracking params, random tokens</li>
  <li>Static: versioned URLs + long TTL. Semi-dynamic: short TTL + stale-while-revalidate. Per-user: not CDN-able</li>
  <li>Invalidation: versioned URLs (no purge needed), tag-based purge (targeted), purge by URL (instant)</li>
  <li>Origin protection: Shield cache, request collapsing, stale-if-error, origin rate limiting</li>
  <li>Hit ratio targets: static 99%+, semi-dynamic 80-90%, personalized 0-20% (not CDN)</li>
  <li>Stale-while-revalidate + stale-if-error are critical for smooth user experience under origin failure</li>
</ul>
        </div>
      ),
    },
  ],
};
