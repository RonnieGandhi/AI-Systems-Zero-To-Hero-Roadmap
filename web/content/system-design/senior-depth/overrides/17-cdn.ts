import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "17-cdn",
  targetLevel: "senior",
  sheetGuidance: {
    arch25:
      "Pure infrastructure problem. Nail PoP hierarchy, cache hit ratio math, invalidation strategies, origin shield with consistent hashing, and geo-routing latency trade-offs.",
    arch50:
      "Add dynamic content caching (edge compute), TLS termination at edge, and cache poisoning / request smuggling defenses.",
    arch75:
      "Staff: design a CDN control plane (tenant isolation, config propagation to 200+ PoPs), and cost model for building vs buying at 10 Tbps peak.",
  },
  preamble: {
    prompt:
      "Design a Content Delivery Network (CDN) that caches static and cacheable dynamic content at edge locations worldwide. Origin servers sit in one or few regions; users worldwide should get low-latency responses with high cache hit ratio.",
    clarifyingQuestions: [
      {
        question: "Static only, or dynamic/cacheable API responses too?",
        why: "Static (images, JS, video segments) = long TTL, immutable URLs. Dynamic = short TTL or edge-side includes / cache keyed by Vary headers.",
      },
      {
        question: "What's peak bandwidth and request rate?",
        why: "10 Tbps peak drives PoP count, edge server sizing, and origin shield necessity. 1M RPS drives connection handling architecture.",
      },
      {
        question: "Single tenant or multi-tenant CDN-as-a-service?",
        why: "Multi-tenant needs config isolation, per-tenant cache namespaces, and fair queuing on origin fetch.",
      },
      {
        question: "Invalidation latency requirement?",
        why: "Immediate purge (< 30 sec globally) vs eventual (TTL expiry) — fundamentally different control plane design.",
      },
    ],
    inScope: [
      "PoP architecture and cache hierarchy",
      "Geo-routing and DNS/load balancing to nearest edge",
      "Origin shield and consistent hashing",
      "Cache invalidation (purge API, TTL, surrogate keys)",
      "Hit ratio optimization and capacity math",
    ],
    outOfScope: [
      "Full DNS provider design (assume GeoDNS exists)",
      "DDoS mitigation internals (WAF/scrubbing center as black box)",
      "Video-specific ABR (see #15)",
      "Origin application design",
    ],
    assumptions: [
      "200+ PoPs globally, 10 Tbps peak aggregate egress",
      "Origin in us-east-1; 95% target cache hit ratio",
      "Mixed content: 70% static assets, 30% cacheable API",
      "Multi-tenant SaaS CDN serving 10K customers",
    ],
  },
  probes: [
    {
      question: "Describe the PoP architecture — what runs at the edge?",
      answer:
        "Each PoP: 20–100 edge cache servers (nginx/Varnish/custom), Anycast or GeoDNS-routed IP, local SSD cache (2–10 TB per node), and a PoP director for health/load reporting. Request flow: TLS terminate → parse Host + path → cache key lookup → HIT return / MISS forward. PoP interconnects via private backbone for cache fill from sibling PoPs (mid-tier) before origin fetch. Tier 1 PoPs (50 cities) serve 80% of users; Tier 2 (150 smaller cities) fetch from nearest Tier 1 on miss. Control plane pushes config (TTL rules, origins, certs) via gRPC streaming — eventual consistency across PoPs in ~30 sec.",
      level: "senior",
    },
    {
      question: "Explain cache hierarchy — edge, regional, origin shield.",
      answer:
        "L1 edge PoP: closest to user, smallest cache, highest hit ratio for hot content (60–70% hits). L2 regional shield (5–10 per continent): aggregates misses from many edge PoPs — one origin fetch serves all edges in region. Collapses origin load by ~10×. L3 origin shield (1–2 per origin): consistent-hash across shield nodes so same URL always maps to same shield box — maximizes single-node hit ratio and enables request coalescing (singleflight on miss). Without shield: 200 PoPs × miss rate = origin meltdown. With shield: origin sees ~0.05% of total requests at 95% edge hit × 90% shield hit.",
      level: "senior",
    },
    {
      question: "How does cache invalidation work at global scale?",
      answer:
        "Three mechanisms: (1) TTL expiry — zero coordination, stale up to TTL; (2) Purge API — customer sends purge by URL or surrogate key (e.g., 'product-123'); control plane fans out to all PoPs via pub/sub; PoPs mark key deleted; propagation < 30 sec with ACK. (3) Cache key versioning — immutable URLs (/app.v2.js) — 'invalidation' = publish new URL. Prefer versioning for static assets; purge for dynamic. Surrogate-KEY header from origin lets one purge invalidate thousands of URL variants. Staff: soft purge (serve stale while re-fetching) vs hard purge for compliance deletes.",
      level: "staff",
    },
    {
      question: "Consistent hashing on origin shield — why and how?",
      answer:
        "Shield cluster of N nodes; hash(cache_key) → ring → responsible node. Same URL always hits same shield cache — repeated edge misses don't multiply origin fetches. Virtual nodes (150 per physical) for even distribution. On node add/remove: only K/N keys remap (minimal cache disruption). Alternative rejected: round-robin — every shield node misses independently, origin sees N× fetches for same object. Combine with request coalescing: first miss triggers origin fetch; concurrent misses for same key wait on in-flight fetch (singleflight). Reduces origin load during thundering herd after TTL expiry.",
      level: "senior",
    },
    {
      question: "Geo-routing — Anycast vs GeoDNS vs latency-based routing?",
      answer:
        "Anycast: same IP announced from all PoPs; BGP routes to nearest. Pros: zero DNS TTL delay, automatic failover. Cons: BGP convergence 30–60 sec on PoP failure; less precise than measured latency. GeoDNS: return PoP IP based on client resolver location. Pros: explicit control, weighted routing for capacity. Cons: DNS TTL (30–300 sec) delays failover; resolver location ≠ user location. Best practice: Anycast for HTTP with health-check withdrawal; GeoDNS overlay for capacity steering (shift 10% EU traffic from Frankfurt to Amsterdam). Measure RTT via periodic beacon from client SDK for routing table refinement.",
      level: "staff",
    },
    {
      question: "Cache hit ratio is 85% but target is 95%. How do you diagnose?",
      answer:
        "Break down misses by type: (1) cold miss (first request) — expected; (2) expired TTL — tune TTL upward for immutable content; (3) Vary header fragmentation — Accept-Encoding creates separate cache entries per compression; normalize or cache uncompressed + compress at edge; (4) query string cache busting (?v=random) — enforce cache key ignore rules; (5) Range request misses — video segments need Range-aware caching; (6) cookie/auth on cacheable content — strip from cache key or mark no-cache. Pull miss ratio per PoP — if one PoP is 70% while others 95%, it's a routing imbalance not a TTL problem.",
      level: "senior",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — Single-tier edge cache",
      description:
        "Deploy nginx cache at 20 PoPs. GeoDNS routes to nearest. Origin in single region. TTL-based expiry only. Manual purge via SSH to each PoP (doesn't scale).",
      components: ["nginx edge cache", "GeoDNS", "Single origin", "TTL-only invalidation"],
      trigger: "Origin bandwidth exceeds 100 Gbps on cache miss storm; manual purge takes 30 min",
    },
    {
      phase: "Phase 2 — Origin shield + purge API",
      description:
        "Add regional origin shield layer with consistent hashing. Centralized purge API with pub/sub fanout. Surrogate-key invalidation. Anycast for top 20 PoPs. Cache key normalization rules per tenant.",
      components: ["Origin shield", "Consistent hashing", "Purge control plane", "Anycast", "Surrogate keys"],
      trigger: "95% hit ratio target missed; compliance requires GDPR delete in < 60 sec",
    },
    {
      phase: "Phase 3 — Global CDN platform",
      description:
        "200+ PoPs with L1/L2 hierarchy. Edge compute (Wasm) for dynamic personalization. Multi-origin with health-checked failover. Real-time analytics per tenant (hit ratio, bandwidth, status codes). Soft purge + stale-while-revalidate.",
      components: ["3-tier cache hierarchy", "Edge compute", "Multi-origin failover", "Tenant analytics", "Soft purge"],
      trigger: "Enterprise customers need sub-10ms dynamic API caching with auth at edge",
    },
  ],
  operational: {
    slos: [
      { metric: "Edge response p99 latency", target: "< 50ms", rationale: "Cache HIT path — no origin round-trip" },
      { metric: "Global cache hit ratio", target: "> 95%", rationale: "Origin cost and resilience" },
      { metric: "Purge propagation p99", target: "< 30 sec", rationale: "Compliance and content freshness" },
      { metric: "PoP availability", target: "99.99%", rationale: "Anycast failover should mask single-PoP failure" },
    ],
    incidents: [
      {
        scenario: "Origin overload during coordinated TTL expiry",
        detection: "Origin 5xx rate spikes at top of every hour; shield miss ratio jumps to 40%",
        mitigation: "Enable stale-while-revalidate; jitter TTL per object (+/- 10%); increase shield singleflight timeout; emergency TTL extension via control plane",
      },
      {
        scenario: "Bad config push clears all edge caches",
        detection: "Global hit ratio drops to 0%; origin bandwidth instant 100× spike",
        mitigation: "Config rollback via versioned deployments; canary PoP before global push; origin rate limiting + auto-scale; shield request coalescing",
      },
      {
        scenario: "Cache poisoning via Host header manipulation",
        detection: "Users report seeing another tenant's content; security scan flags cross-tenant cache key collision",
        mitigation: "Include tenant_id in cache key namespace; validate Host header against tenant config; emergency flush of affected PoP partition",
      },
    ],
    costDrivers: [
      "Egress bandwidth: 10 Tbps peak × $0.01–0.05/GB depending on region — multi-billion $/year at scale",
      "PoP infrastructure: 200 PoPs × 50 servers × SSD cache — CapEx + colo fees dominate fixed cost",
      "Origin offload value: each 1% hit ratio improvement saves ~100 Gbps origin egress",
    ],
    multiRegion:
      "PoPs are inherently multi-region. Origins may be multi-region with geo-aware shield routing (EU edges → EU origin). Cross-region cache fill via private backbone avoids public internet for inter-PoP transfer. Control plane active-active with CRDT-based config merge for partition tolerance.",
  },
};
