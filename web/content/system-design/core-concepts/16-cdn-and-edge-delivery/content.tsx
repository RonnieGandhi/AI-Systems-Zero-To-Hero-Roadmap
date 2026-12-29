import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "CDN, Edge Caching, and Content Delivery";
export const summary = "Use a CDN to move repeatable bytes and connection setup near users. Engineer the cache key, freshness and authorization contract, then shield and admit origin misses. An edge hit ratio alone does not prove safety or origin relief.";

const keyRows = [
  {
    Input: "Host, path, normalized query",
    Include: "Tenant/site, real filters, and content version. Remove tracking parameters only when they cannot change the response",
    Risk: "Cross-tenant responses if Host is omitted. Hit collapse if arbitrary tokens remain",
  },
  {
    Input: "Representation headers",
    Include: "Relevant Vary dimensions such as encoding or an explicit device/image variant",
    Risk: "Serving an incompatible variant, or exploding variants with unnormalized values",
  },
  {
    Input: "Viewer and authorization",
    Include: "Prefer public shared objects or short signed URLs. Otherwise explicitly partition by permission variant",
    Risk: "The most severe failure: one user's private response served to another",
  },
  {
    Input: "Cookies and request metadata",
    Include: "Do not put raw session secrets into keys/logs. Default personalized responses to private/no-store",
    Risk: "Secret leakage, unbounded cardinality, and accidental shared caching",
  },
];

export const content: ConceptContent = {
  slug: "16-cdn-and-edge-delivery",
  title,
  summary,
  order: 16,
  sections: [
    {
      type: "section-1",
      title: "1. Put egress math before the edge diagram",
      icon: "📉",
      content: (
        <div className="stack-md">
          <p>A CDN pays when many users retrieve the same bytes, or when nearby TLS/TCP termination removes long-haul round trips. It does not make a unique, uncacheable response cheap. Calculate delivered traffic and miss-driven origin traffic separately.</p>
          <FormulaList items={[
            { label: "Delivered bandwidth", formula: String.raw`B_{edge}=R\times S\times8` },
            { label: "Logical origin share", formula: String.raw`B_{origin}\approx B_{edge}(1-h)` },
            { label: "Illustrative API payloads", formula: String.raw`R=200{,}000/s,\;S=20\,KB,\;h=95\%\Rightarrow B_{origin}\approx1.6\,Gb/s` },
          ]} />
          <p>The example assumes one origin response per miss and 20 KB decimal payloads. Real origin traffic also includes cache refreshes, revalidation, bypassed requests, shield behavior, and protocol overhead. A regional shield can collapse many edge misses into one origin fill, so per-tier hit ratios must not be multiplied or compared without defining their denominators.</p>
          <p>Media makes this distinction unavoidable: players consume immutable segments through the CDN while catalog metadata and authorization remain application traffic. The <Link prefetch={false} href="/system-design/problems/15-video-streaming-platform" className="content-internal-link">Video Streaming Platform</Link> uses origin shields and targeted warming for viral starts. The origin does not need to carry every viewer&apos;s playback bandwidth.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. The cache key is an authorization boundary",
      icon: "🔑",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Input", "Include", "Risk"]} rows={keyRows} />
          <CodeBlock language="http" code={`# Immutable public representation: new bytes require a new URL
Cache-Control: public, max-age=31536000, immutable
ETag: "sha256-9f2..."
# Example: /media/v81/4s/720p/000184.m4s

# Browser-specific private response, not a shared CDN entry
Cache-Control: private, no-store

# Short-lived public catalog snapshot; eligible for asynchronous refresh
Cache-Control: public, max-age=60, stale-while-revalidate=120
Vary: Accept-Encoding`} />
          <p><code>Vary</code> asks the cache to partition a URL by selected request headers. It works only when the CDN and origin agree on which dimensions matter and those dimensions are normalized. An <code>ETag</code> supports revalidation. It is not automatically a cryptographic checksum or an authorization check.</p>
          <p>Signed URLs let an edge validate an expiry and HMAC without calling the origin for every segment. They limit link use until expiry. They do not instantly revoke an already-issued URL. Keep lifetimes short for revocable/private media and enforce deletion, entitlement, and story expiry when issuing playback or manifests. DRM licenses address a separate content-protection concern.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Freshness is chosen per representation",
      icon: "🏷️",
      content: (
        <div className="stack-md">
          <p>Content-addressed or versioned URLs are the cleanest update mechanism. Publish new segment, image, CSS, or JavaScript bytes under a new key with a long immutable TTL, then switch a shorter-lived manifest or HTML pointer after all required assets are durable. Clients already holding the old pointer can finish consistently. New reads discover the new version.</p>
          <ContentTable headers={["Content", "Freshness policy", "Update behavior"]} rows={[
            { Content: "Video/image segments and hashed bundles", "Freshness policy": "Long immutable TTL", "Update behavior": "Never mutate bytes at a URL. Publish a new content version" },
            { Content: "HLS/DASH manifest or app HTML", "Freshness policy": "Short TTL or explicit revalidation", "Update behavior": "Switch only after referenced assets are ready. Purge if the product requires it" },
            { Content: "Anonymous product/config response", "Freshness policy": "Short TTL plus stale-while-revalidate when tolerated", "Update behavior": "Surrogate-key/tag purge narrows staleness. stale-if-error can protect availability" },
            { Content: "Personalized feed or account data", "Freshness policy": "Private/no-store by default", "Update behavior": "Do not trade a privacy incident for a higher edge hit ratio" },
          ]} />
          <p>A purge is asynchronous distributed cleanup until every tier acknowledges it. Hard privacy/legal deletion needs a complete purge plus authoritative denial of new access. Soft invalidation may intentionally allow stale-while-revalidate. Pattern purges and tag indexes have their own propagation and indexing costs.</p>
          <p>TTL jitter prevents synchronized expiry. Early refresh or <code>stale-while-revalidate</code> hides origin latency for suitable public values. <code>stale-if-error</code> can extend availability during origin failure, but neither directive is appropriate when serving stale stock, permissions, balances, or revoked content violates the invariant.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. A miss needs admission control all the way to the origin",
      icon: "🚪",
      content: (
        <div className="stack-md">
          <FlowList items={[
            { title: "Select an edge.", children: "GeoDNS offers explicit health/weight steering but depends on resolver location and TTL caches. Anycast follows BGP topology and can reroute during convergence. Neither promises the geographically closest PoP." },
            { title: "Look up the normalized key.", children: "A local hit avoids every upstream hop. On a miss, consistent ownership directs fills to a regional shield instead of letting each edge choose an arbitrary origin route." },
            { title: "Collapse equivalent fills.", children: "One in-flight origin request per key at a process or shield serves many waiters. Bound their wait and cap distinct concurrent fills so random misses cannot bypass admission." },
            { title: "Store according to policy.", children: "Respect response cacheability, variant dimensions, TTL, object size, and authorization. Avoid caching a transient 5xx or an error caused by a bad origin response." },
            { title: "Protect the origin.", children: "Use global/per-key rate limits, bounded queues, stale responses where allowed, and staged warming. A broad purge or PoP loss is an origin-capacity event." },
          ]} />
          <p>Singleflight inside one edge process does not coordinate the fleet. Shields reduce cross-PoP duplication but add lookup latency, storage, and another purge tier. Warm only predicted hot assets. Prewarming an entire long-tail catalog spends bandwidth and storage and can itself overload the origin.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/17-cdn" className="content-internal-link">CDN</Link> design separates edge, regional shield, and origin-shield responsibilities. The same miss-admission ideas apply to application caches in <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching and Invalidation</Link>.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Streaming reuses immutable units, not viewer state",
      icon: "🎬",
      content: (
        <div className="stack-md">
          <p>HLS/DASH players request manifests and short media segments. Shared CMAF/fMP4 segments let both protocols reuse the same cached objects. Shorter segments or low-latency partial segments reduce adaptation and glass-to-glass delay but increase request rate, manifest updates, packaging work, and origin-miss exposure.</p>
          <p>Opening segments and manifests deserve targeted release warming. The long tail can fill lazily. Byte-range audio/video also caches well when range handling and the cache key are consistent. Personalized ad decisions can vary the playlist while the content and pre-encoded ad segments remain shared cache entries.</p>
          <p>Edge compute can validate signed tokens, rewrite image variants, select experiments, or attach bounded headers. It should not perform a cross-region database call on every viewer request: that keeps the latency and availability dependency the CDN was meant to remove. Runtime limits, cold starts, and inconsistent global state constrain this tier.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/61-live-streaming-platform" className="content-internal-link">Live Streaming</Link> and <Link prefetch={false} href="/system-design/problems/64-podcast-delivery-platform" className="content-internal-link">Podcast Delivery</Link> designs show two variants: constantly changing live manifests versus mostly stable RSS/audio with conditional requests.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Degrade by content class during failure",
      icon: "🧯",
      content: (
        <div className="stack-md">
          <p>On PoP loss, steering moves clients and misses to other edges, increasing their cold-fill load. On origin failure, immutable hits continue, stale eligible content can be served within policy, and uncacheable dynamic writes fail or queue according to product semantics. Multi-CDN steering adds provider resilience but also key/purge consistency, certificate, observability, and cost complexity.</p>
          <p>Monitor edge and shield hit ratios independently, origin requests and bytes, fill latency, collapsed/waiting fills, revalidation rate, purge age by tier, 5xx caching, and per-key/per-tenant concentration. TTFB should be split into hit, miss, and revalidated paths. A fast aggregate can hide a melting origin.</p>
          <p>Use a CDN when repeated public bytes, global connection distance, or origin bandwidth dominates. Skip shared caching for unique personalized responses unless a precise variant and authorization model justifies it. Reverse-proxy responsibilities are in <Link prefetch={false} href="/system-design/core-concepts/15-proxy-and-reverse-proxy-patterns" className="content-internal-link">Proxy Patterns</Link>, and stable key ownership is covered in <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent Hashing</Link>.</p>
        </div>
      ),
    },
  ],
};
