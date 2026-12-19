import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1, diagram2, diagram3 } from "./ascii";

export const title = "CDN, Edge Caching, and Content Delivery";
export const summary = "CDNs cache content at edge PoPs near users, cutting latency and origin load for static assets, video segments, and cacheable API responses.";

const tableTradeoffs = [
  {
    "benefit": "**Vastly Reduced Latency** (for a cache hit, TTFB drops from a cross-ocean origin round trip, often hundreds of milliseconds, to a nearby edge round trip, often tens of milliseconds)",
    "cost": "**Stale Content Risks** (cache invalidation lag means users may see outdated state)"
  },
  {
    "benefit": "**Origin Cost Protection** (a high hit ratio, often well above 90% for static assets, offloads most bandwidth and read compute from the database and origin)",
    "cost": "**Additional Egress Fees** (commercial CDNs charge per gigabyte of transferred data)"
  },
  {
    "benefit": "**DDoS & Spikes Security** (absorbs massive traffic floods at edge PoPs)",
    "cost": "**Cache Invalidation Complexity** (purging millions of edge caches is expensive and tricky)"
  }
];

const tableUsage = [
  {
    "problem": "YouTube Video Playback",
    "usage": "Long-lived edge caching of video segments (chunks) near users, since segments are immutable"
  },
  {
    "problem": "Instagram Photo Loading",
    "usage": "High-availability caching of versioned user photos globally"
  },
  {
    "problem": "E-commerce Product Catalogs",
    "usage": "Edge-caching of static product descriptions and images with short TTL"
  },
  {
    "problem": "Web App Shells (React/Vue builds)",
    "usage": "Caching static index.html, JS bundles, and CSS stylesheet assets"
  },
  {
    "problem": "Global Dynamic APIs",
    "usage": "Edge routing optimization and TCP termination to reduce round-trip times"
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
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-3">When egress bandwidth or global latency is the bottleneck, we push static and cacheable content to a CDN edge. Origin servers stay authoritative, while edges serve the long tail of reads close to users.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">A CDN is a geographically distributed network of edge servers that cache and serve content close to users.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Reduce latency and origin load by serving repeated reads from edge PoPs instead of the central datacenter.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Static asset delivery (JS, CSS, images), video segment streaming, API acceleration, and DDoS protection.</p>
            </div>
          </div>
        </div>
      )
    },
    {
      type: "section-2",
      title: "2. Core Mental Model",
      icon: "🧠",
      content: (
        <div className="stack-md">
          <p className="text-sm text-muted mb-2">CDNs trade replicated edge storage for lower RTT and a smaller blast radius on the origin:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🚀 Push Content Closer</p>
              <p className="text-xs mt-1">Physically reduce the distance packets travel to minimize physical round-trip times (RTT).</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">💾 Trade Storage for Latency</p>
              <p className="text-xs mt-1">Replicate storage capacity globally across hundreds of edge locations to bypass origin lookup times.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🛡️ Reduce Origin Pressure</p>
              <p className="text-xs mt-1">Serve as a buffer that absorbs most read traffic so APIs and databases see only cache misses and uncacheable requests.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Candidates add a CDN box without saying what's cached. Name cacheable assets (images, JS, video segments), TTL strategy, and cache invalidation on deploy. For dynamic APIs, mention that CDNs help less unless you cache at the edge with surrogate keys.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-3",
      title: "3. Why It Matters in HLD",
      icon: "🎯",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">A CDN moves bytes closer to users, which is essential when egress bandwidth or global latency dominates. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Users are distributed globally, media files are large (video/images), or you face sudden traffic spikes.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Centralized network bottlenecks, expensive cross-region database lookups, and origin server CPU exhaust.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Read latency (Time to First Byte, TTFB), bandwidth/egress costs, and central database availability.</p>
            </div>
          </div>
        </div>
      )
    },
    {
      type: "section-4",
      title: "4. Architecture & Data Flow",
      icon: "🗺️",
      content: (
        <div className="stack-md">
          <p className="text-sm">Walk a cache miss and hit as interview steps. <strong>Step 1 (DNS):</strong> geo-DNS or Anycast resolves to the nearest edge PoP. <strong>Step 2 (edge lookup):</strong> the PoP checks its local cache for the object key. <strong>Step 3 (cache hit):</strong> serve from the edge, so the origin is never touched. <strong>Step 4 (cache miss):</strong> the edge fetches from an origin shield or the origin directly, then stores with a TTL. <strong>Step 5 (invalidation):</strong> use a purge API or versioned URLs when content changes.</p>
          <AsciiDiagram diagram={diagram1} />
          
          <h3>The Request Flow</h3>
          <p className="text-sm">A client request normally hits the Edge PoP first. On a miss, an optional Shield cache tier can absorb the request before it reaches your origin server:</p>
          <AsciiDiagram diagram={diagram2} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">If your napkin math shows 20 GB/s egress, say CDN before drawing more app servers. Interviewers want to see you catch bandwidth walls early.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Cache TTL, cache key design, and the split between dynamic and static content determine CDN effectiveness, so we compare:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Edge PoPs</strong>: Highly distributed data centers around the world, many located at or inside Internet Service Providers (ISPs) and internet exchanges.</li>
            <li><strong>Anycast Routing</strong>: Routes users to the topologically nearest Edge PoP automatically using the same shared IP address.</li>
            <li><strong>Origin Shields</strong>: A high-capacity centralized cache tier protecting the primary backend API from thundering herds.</li>
            <li><strong>Optimized Cache Keys</strong>: Defining unique cache identifiers (e.g. omitting tracking tokens) to maximize hit ratios.</li>
            <li><strong>TCP Edge Termination</strong>: Ends client connection handshakes close to the user, speeding up subsequent TLS connections.</li>
            <li><strong>Dynamic API caching</strong>: Short-TTL edge cache on public GET endpoints like product catalog or config, used when responses are identical across users. Never cache personalized or auth-gated payloads in a shared cache unless the cache key includes the user or variant, and mark such responses <code>Cache-Control: private</code> otherwise.</li>
            <li><strong>Pull versus push origins</strong>: Pull CDNs fetch on first miss, which is simple and lazy, while push CDNs pre-upload assets before traffic arrives for live events and app releases. Pick push when you know the catalog ahead of a spike.</li>
          </ul>
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Global latency and origin offload cost cache staleness and invalidation complexity, so we state both:</p>
          <ContentTable headers={["Benefit", "Cost"]} rows={tableTradeoffs} />
        </div>
      )
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Cache stampede on the origin, stale content after deploy, and dynamic API misuse are the usual problems, so we volunteer fixes:</p>
          <div className="stack-md">
            <div className="p-4 rounded-xl border border-line bg-panel">
              <span className="text-sm font-bold text-accent">⏰ Cache Invalidation / Stale Content</span>
              <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Content is modified at the origin (e.g., user changes their avatar) but Edge PoPs continue serving the old version due to active Time-To-Live (TTL) policies.</p>
              <p className="text-xs"><strong>Mitigation:</strong> Implement event-driven cache purges using unique tags (Cache-Tags) or utilize immutable content-addressable URLs (like adding hashes <code>/avatar.abc123x.png</code>) so new content naturally maps to a new key.</p>
              <AsciiDiagram diagram={diagram3} />
            </div>

            <div className="p-4 rounded-xl border border-line bg-panel">
              <span className="text-sm font-bold text-accent">❄️ Cold Edge Latency (Cache Miss Penalty)</span>
              <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> When a request misses the CDN cache, the user experiences a double-penalty: the time to travel to the edge plus the full transit time to the central origin server.</p>
              <p className="text-xs"><strong>Mitigation:</strong> Pre-warm caches by programmatically hitting new or popular URLs before users request them, and use <code>stale-while-revalidate</code> to immediately serve slightly stale content while fetching fresh data in the background.</p>
            </div>

            <div className="p-4 rounded-xl border border-line bg-panel">
              <span className="text-sm font-bold text-accent">⛈️ Origin Storm on Broad Purge</span>
              <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A global purge after a deploy sends every edge miss to the origin at once and can overwhelm the backend.</p>
              <p className="text-xs"><strong>Mitigation:</strong> Enforce request collapsing (locking concurrent misses into a single origin request) and deploy an Origin Shield (Mid-Tier Cache) to aggregate edge requests.</p>
            </div>
          </div>
        </div>
      )
    },
    {
      type: "section-8",
      title: "8. Common HLD Usage",
      icon: "💼",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Media, static assets, and cacheable API GETs are classic CDN use cases:</p>
          <ContentTable headers={["Problem", "Usage"]} rows={tableUsage} />
        </div>
      )
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Reach for CDN when back-of-envelope egress math exceeds single-origin capacity:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think CDN When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>Your users are distributed globally, causing poor performance in distant countries.</li>
              <li>You are building media-heavy platforms (Netflix, Instagram, TikTok, YouTube).</li>
              <li>Your reads outnumber your writes by a huge ratio (e.g. 100:1 or more).</li>
              <li>You require robust, edge-level security filters (Web Application Firewall, WAF) to block bad bots.</li>
              <li>You have highly structured, public metadata that remains static for minutes to days.</li>
            </ul>
          </div>
        </div>
      )
    },
    {
      type: "section-10",
      title: "10. Related Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p className="text-sm">A CDN connects to caching patterns, hash-based placement, and proxy routing. The way edges distribute cache targets across many nodes without reshuffling everything on a change is <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent Hashing</Link>. Each edge PoP is itself an origin-facing cache that forwards and balances misses, which is exactly the role described in <Link prefetch={false} href="/system-design/core-concepts/15-proxy-and-reverse-proxy-patterns" className="content-internal-link">Proxy and Reverse Proxy Patterns</Link>. And the TTL, stampede-prevention, and invalidation strategies that decide what the edge keeps come straight from <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link>. Beyond those, HTTP Cache-Control headers and Anycast routing round out how browser, proxy, and network layers cooperate.</p>
        </div>
      )
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>Cache Key Normalization & Vary Headers</h3>
          <p className="text-sm">The primary way to optimize CDN hit ratio is normalized cache keys. If clients send varied query params (like tracking analytics tokens: <code>?utm_source=x</code>), the CDN will treat each as a separate key, dropping your hit ratio to 0%.</p>
          <p className="text-sm"><strong>Normalization:</strong> At the edge, the proxy rewrites incoming request keys, stripping tracking parameters and sorting the remaining arguments before checking the cache.</p>
          <p className="text-sm"><strong>Vary Headers:</strong> When serving dynamic responses (like compression formats <code>gzip</code> vs <code>brotli</code>), the origin returns <code>Vary: Accept-Encoding</code>. This instructs the CDN to cache distinct variants for the exact same URL based on the client's capabilities.</p>
          
          <h3>Anycast Routing Mechanics</h3>
          <p className="text-sm">Anycast is a network routing technique where multiple physical machines globally advertise the exact same IP address using the BGP (Border Gateway Protocol) routing mesh. When a user requests your site, internet routers naturally forward the packets to the topologically closest hop. This routes users to a nearby PoP in network terms without relying on geo-DNS, although BGP "closest" is not always geographically closest, and a route change can shift a user mid-connection.</p>

          <h3>Edge Compute & Serverless Functions</h3>
          <p className="text-sm">Modern CDNs (Cloudflare Workers, Fastly Compute, AWS Lambda@Edge) allow running lightweight JavaScript/Rust code directly inside Edge PoPs. Rather than just returning cached files, you can execute logic at the edge: (1) authenticating API tokens, (2) performing A/B testing splits, (3) dynamically resizing images, or (4) stitching personalized HTML templates (SSI) with low added latency.</p>

          <h3>Signed URLs & HMAC Security</h3>
          <p className="text-sm">For paid or private content (e.g. Netflix movies or Dropbox files), you cannot expose public URLs. CDNs secure content with <strong>Signed URLs</strong>: the origin generates a temporary access URL containing an expiration timestamp and a cryptographic HMAC signature. The Edge PoP validates the signature locally without contacting the origin, immediately blocking hotlinking or unauthorized sharing.</p>
        </div>
      )
    }
  ]
};
