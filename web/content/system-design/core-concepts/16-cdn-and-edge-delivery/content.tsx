import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2, diagram3 } from "./ascii";

export const title = "CDN, Edge Caching, and Content Delivery";
export const summary = "CDNs are the frontline of latency-sensitive systems, acting as a global caching shield that handles up to 99%+ of user request volumes.";

const tableTradeoffs = [
  {
    "benefit": "**Vastly Reduced Latency** (TTFB goes from ~300ms to <20ms globally)",
    "cost": "**Stale Content Risks** (cache invalidation lag means users may see outdated state)"
  },
  {
    "benefit": "**Origin Cost Protection** (offloads 99% of bandwidth and read compute from database/origin)",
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
    "usage": "Permanent edge-caching of video segments (chunks) near users"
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
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">What:</span>
              <p className="text-sm mt-1">CDN (Content Delivery Network) is a globally distributed system of proxy servers and caching caches.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Primary purpose:</span>
              <p className="text-sm mt-1">Serving static and semi-dynamic data with sub-millisecond latency by shifting storage closer to users.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Usually used for:</span>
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
          <p className="text-sm text-muted mb-2">How should I think about this inside system architectures?</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🚀 Push Content Closer</span>
              <p className="text-xs mt-1">Physically reduce the distance packets travel to minimize physical round-trip times (RTT).</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">💾 Trade Storage for Latency</span>
              <p className="text-xs mt-1">Replicate storage capacity globally across hundreds of edge locations to bypass origin lookup times.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🛡️ Reduce Origin Pressure</span>
              <p className="text-xs mt-1">Serve as a defensive shield that absorbs 99%+ of read traffic, preserving central API servers and databases.</p>
            </div>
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
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <span className="text-xs font-bold text-accent-2 font-mono">Needed When:</span>
              <p className="text-xs mt-1">Users are distributed globally, media files are large (video/images), or you face sudden traffic spikes.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <span className="text-xs font-bold text-accent font-mono">Avoids:</span>
              <p className="text-xs mt-1">Centralized network bottlenecks, expensive cross-region database lookups, and origin server CPU exhaust.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <span className="text-xs font-bold text-blue-400 font-mono">Optimizes For:</span>
              <p className="text-xs mt-1">Read latency (Time to First Byte - TTFB), bandwidth/egress costs, and central database availability.</p>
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
          <p className="text-sm">CDNs rely on a multi-tier cache hierarchy to minimize origin calls:</p>
          <AsciiDiagram diagram={diagram1} />
          
          <h3>The Request Flow</h3>
          <p className="text-sm">A client request always hits the Edge PoP first. If there is a miss, it propagates through Shield caches before ever querying your origin server:</p>
          <AsciiDiagram diagram={diagram2} />
        </div>
      )
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Edge PoPs</strong>: Highly distributed small data centers globally situated inside Internet Service Providers (ISPs).</li>
            <li><strong>Anycast Routing</strong>: Routes users to the topologically nearest Edge PoP automatically using the same shared IP address.</li>
            <li><strong>Origin Shields</strong>: A high-capacity centralized cache tier protecting the primary backend API from thundering herds.</li>
            <li><strong>Optimized Cache Keys</strong>: Defining unique cache identifiers (e.g. omitting tracking tokens) to maximize hit ratios.</li>
            <li><strong>TCP Edge Termination</strong>: Ends client connection handshakes close to the user, speeding up subsequent TLS connections.</li>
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
              <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Clearing the global cache instantly (e.g., purging all product pages after a CMS deploy) forces 100% of global traffic directly to the origin, causing immediate database meltdown.</p>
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
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Consistent Hashing</strong> (distributing cache targets across nodes)</li>
            <li><strong>Reverse Proxy</strong> (origin-facing request forwarding and balancing)</li>
            <li><strong>HTTP Caching Headers</strong> (controlling browser and proxy behavior with Cache-Control)</li>
            <li><strong>Anycast Routing</strong> (topological DNS and IP routing algorithms)</li>
            <li><strong>Cache Stampede Prevention</strong> (distributed locking and prefetching)</li>
          </ul>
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
          <p className="text-sm">Anycast is a network routing technique where multiple physical machines globally advertise the exact same IP address using the BGP (Border Gateway Protocol) routing mesh. When a user requests your site, internet routers naturally forward the packets to the topologically closest hop. This ensures instant hardware-level routing near users without geo-DNS delays.</p>

          <h3>Edge Compute & Serverless Functions</h3>
          <p className="text-sm">Modern CDNs (Cloudflare Workers, Fastly Compute, AWS Lambda@Edge) allow running lightweight JavaScript/Rust code directly inside Edge PoPs. Rather than just returning cached files, you can execute logic at the edge: (1) authenticating API tokens, (2) performing A/B testing splits, (3) dynamically resizing images, or (4) stitching personalized HTML templates (SSI) with sub-20ms latencies.</p>

          <h3>Signed URLs & HMAC Security</h3>
          <p className="text-sm">For paid or private content (e.g. Netflix movies or Dropbox files), you cannot expose public URLs. CDNs secure content with <strong>Signed URLs</strong>: the origin generates a temporary access URL containing an expiration timestamp and a cryptographic HMAC signature. The Edge PoP validates the signature locally without contacting the origin, immediately blocking hotlinking or unauthorized sharing.</p>
        </div>
      )
    }
  ]
};
