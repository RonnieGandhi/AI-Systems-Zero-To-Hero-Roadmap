import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, hashRingAscii } from "./ascii";

const capacityRows = [
  { metric: "Total PoPs", calculation: "Given (assumption documented in value)", value: "300" },
  { metric: "Servers per PoP", calculation: "Given (assumption documented in value)", value: "50-500 (varies by PoP size)" },
  { metric: "Total edge servers", calculation: "Given (assumption documented in value)", value: "50,000" },
  { metric: "Peak bandwidth", calculation: "Given (peak load assumption)", value: "200 Tbps" },
  { metric: "Requests / sec", calculation: "From Requests / day ÷ 86400 (+ peak factor in value)", value: "50M (globally)" },
  { metric: "Cache storage per PoP", calculation: "Given (assumption documented in value)", value: "100 TB" },
  { metric: "Total cached content", calculation: "300 \u00d7 100 TB", value: "30 PB" },
  { metric: "Origin requests (10% miss rate)", calculation: "Given (assumption documented in value)", value: "5M/sec" },
];

const ftRows = [
  { concern: "PoP failure", solution: "DNS/Anycast routes to next closest PoP. Health checks every 10s" },
  { concern: "Edge server failure", solution: "Load balancer within PoP routes to healthy servers; consistent hashing rebalances" },
  { concern: "Origin failure", solution: "Serve stale content from cache (stale-while-revalidate, stale-if-error directives)" },
  { concern: "Cache stampede", solution: "Request coalescing: only one request to origin; all other waiters served from the same response" },
  { concern: "DDoS at edge", solution: "Rate limiting, WAF rules, TCP SYN cookies, challenge pages (CAPTCHA) at edge" },
  { concern: "Cable cut (region offline)", solution: "Anycast reroutes globally; regional failover to adjacent PoPs" },
];



const kafkaEventDesign = `Topic: cache-purge
  Partitions: 16 (partition by tenant_id or PoP region)
  Partition key: purge_id
  Retention: 24h (audit trail for invalidation jobs)
  Producers: Purge API (admin purge, surrogate-key purge, origin webhook)
  Consumers: PoP purge workers (each PoP consumer group deletes matching cache keys)
  Propagation SLA: < 30 sec globally for exact URLs; < 5 sec for glob patterns per region

Topic: cache-warm
  Partitions: 8
  Producers: Warm API, origin push hooks (new release, viral content pre-warm)
  Consumers: Regional warm workers (fetch from origin shield → populate edge SSD/RAM)

Topic: edge-access-logs (telemetry)
  Partitions: 256 (partition by PoP_id)
  Retention: 24h → archived to S3/ClickHouse
  Producers: Edge servers (async batched hit/miss/latency events)
  Consumers: Analytics pipeline (cache hit ratio, bandwidth, latency dashboards)

Replication factor: 3, min.insync.replicas: 2
Sync path: user request → edge lookup → HIT return 200 / MISS fetch origin → cache fill
Async path: purge/warm commands via Kafka; access logs never block the response path`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "17-cdn",
      stars: 4,
  category: "infrastructure",
  difficulty: "medium",
  companies: ["Netflix","Cloudflare","Amazon","Google"],
  relatedConcepts: ["16-cdn-and-edge-delivery","15-proxy-and-reverse-proxy-patterns","04-scaling-0-to-1m-users","14-load-balancing-algorithms"],
  seniorDepth: {
  "slug": "17-cdn",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Pure infrastructure problem. Nail PoP hierarchy, cache hit ratio math, invalidation strategies, origin shield with consistent hashing, and geo-routing latency trade-offs.",
    "arch50": "Add dynamic content caching (edge compute), TLS termination at edge, and cache poisoning / request smuggling defenses.",
    "arch75": "Staff: design a CDN control plane (tenant isolation, config propagation to 200+ PoPs), and cost model for building vs buying at 10 Tbps peak."
  },
  "preamble": {
    "prompt": "Design a Content Delivery Network (CDN) that caches static and cacheable dynamic content at edge locations worldwide. Origin servers sit in one or few regions; users worldwide should get low-latency responses with high cache hit ratio.",
    "clarifyingQuestions": [
      {
        "question": "Static only, or dynamic/cacheable API responses too?",
        "why": "Static (images, JS, video segments) = long TTL, immutable URLs. Dynamic = short TTL or edge-side includes / cache keyed by Vary headers."
      },
      {
        "question": "What's peak bandwidth and request rate?",
        "why": "10 Tbps peak drives PoP count, edge server sizing, and origin shield necessity. 1M RPS drives connection handling architecture."
      },
      {
        "question": "Single tenant or multi-tenant CDN-as-a-service?",
        "why": "Multi-tenant needs config isolation, per-tenant cache namespaces, and fair queuing on origin fetch."
      },
      {
        "question": "Invalidation latency requirement?",
        "why": "Immediate purge (< 30 sec globally) vs eventual (TTL expiry) — fundamentally different control plane design."
      }
    ],
    "inScope": [
      "PoP architecture and cache hierarchy",
      "Geo-routing and DNS/load balancing to nearest edge",
      "Origin shield and consistent hashing",
      "Cache invalidation (purge API, TTL, surrogate keys)",
      "Hit ratio optimization and capacity math"
    ],
    "outOfScope": [
      "Full DNS provider design (assume GeoDNS exists)",
      "DDoS mitigation internals (WAF/scrubbing center as black box)",
      "Video-specific ABR (see #15)",
      "Origin application design"
    ],
    "assumptions": [
      "200+ PoPs globally, 10 Tbps peak aggregate egress",
      "Origin in us-east-1; 95% target cache hit ratio",
      "Mixed content: 70% static assets, 30% cacheable API",
      "Multi-tenant SaaS CDN serving 10K customers"
    ]
  },
  "probes": [
    {
      "question": "Describe the PoP architecture — what runs at the edge?",
      "answer": "Each PoP: 20–100 edge cache servers (nginx/Varnish/custom), Anycast or GeoDNS-routed IP, local SSD cache (2–10 TB per node), and a PoP director for health/load reporting. Request flow: TLS terminate → parse Host + path → cache key lookup → HIT return / MISS forward. PoP interconnects via private backbone for cache fill from sibling PoPs (mid-tier) before origin fetch. Tier 1 PoPs (50 cities) serve 80% of users; Tier 2 (150 smaller cities) fetch from nearest Tier 1 on miss. Control plane pushes config (TTL rules, origins, certs) via gRPC streaming — eventual consistency across PoPs in ~30 sec.",
      "level": "senior"
    },
    {
      "question": "Explain cache hierarchy — edge, regional, origin shield.",
      "answer": "L1 edge PoP: closest to user, smallest cache, highest hit ratio for hot content (60–70% hits). L2 regional shield (5–10 per continent): aggregates misses from many edge PoPs — one origin fetch serves all edges in region. Collapses origin load by ~10×. L3 origin shield (1–2 per origin): consistent-hash across shield nodes so same URL always maps to same shield box — maximizes single-node hit ratio and enables request coalescing (singleflight on miss). Without shield: 200 PoPs × miss rate = origin meltdown. With shield: origin sees ~0.05% of total requests at 95% edge hit × 90% shield hit.",
      "level": "senior"
    },
    {
      "question": "How does cache invalidation work at global scale?",
      "answer": "Three mechanisms: (1) TTL expiry — zero coordination, stale up to TTL; (2) Purge API — customer sends purge by URL or surrogate key (e.g., 'product-123'); control plane fans out to all PoPs via pub/sub; PoPs mark key deleted; propagation < 30 sec with ACK. (3) Cache key versioning — immutable URLs (/app.v2.js) — 'invalidation' = publish new URL. Prefer versioning for static assets; purge for dynamic. Surrogate-KEY header from origin lets one purge invalidate thousands of URL variants. Staff: soft purge (serve stale while re-fetching) vs hard purge for compliance deletes.",
      "level": "staff"
    },
    {
      "question": "Consistent hashing on origin shield — why and how?",
      "answer": "Shield cluster of N nodes; hash(cache_key) → ring → responsible node. Same URL always hits same shield cache — repeated edge misses don't multiply origin fetches. Virtual nodes (150 per physical) for even distribution. On node add/remove: only K/N keys remap (minimal cache disruption). Alternative rejected: round-robin — every shield node misses independently, origin sees N× fetches for same object. Combine with request coalescing: first miss triggers origin fetch; concurrent misses for same key wait on in-flight fetch (singleflight). Reduces origin load during thundering herd after TTL expiry.",
      "level": "senior"
    },
    {
      "question": "Geo-routing — Anycast vs GeoDNS vs latency-based routing?",
      "answer": "Anycast: same IP announced from all PoPs; BGP routes to nearest. Pros: zero DNS TTL delay, automatic failover. Cons: BGP convergence 30–60 sec on PoP failure; less precise than measured latency. GeoDNS: return PoP IP based on client resolver location. Pros: explicit control, weighted routing for capacity. Cons: DNS TTL (30–300 sec) delays failover; resolver location ≠ user location. Best practice: Anycast for HTTP with health-check withdrawal; GeoDNS overlay for capacity steering (shift 10% EU traffic from Frankfurt to Amsterdam). Measure RTT via periodic beacon from client SDK for routing table refinement.",
      "level": "staff"
    },
    {
      "question": "Cache hit ratio is 85% but target is 95%. How do you diagnose?",
      "answer": "Break down misses by type: (1) cold miss (first request) — expected; (2) expired TTL — tune TTL upward for immutable content; (3) Vary header fragmentation — Accept-Encoding creates separate cache entries per compression; normalize or cache uncompressed + compress at edge; (4) query string cache busting (?v=random) — enforce cache key ignore rules; (5) Range request misses — video segments need Range-aware caching; (6) cookie/auth on cacheable content — strip from cache key or mark no-cache. Pull miss ratio per PoP — if one PoP is 70% while others 95%, it's a routing imbalance not a TTL problem.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Single-tier edge cache",
      "description": "Deploy nginx cache at 20 PoPs. GeoDNS routes to nearest. Origin in single region. TTL-based expiry only. Manual purge via SSH to each PoP (doesn't scale).",
      "components": [
        "nginx edge cache",
        "GeoDNS",
        "Single origin",
        "TTL-only invalidation"
      ],
      "trigger": "Origin bandwidth exceeds 100 Gbps on cache miss storm; manual purge takes 30 min"
    },
    {
      "phase": "Phase 2 — Origin shield + purge API",
      "description": "Add regional origin shield layer with consistent hashing. Centralized purge API with pub/sub fanout. Surrogate-key invalidation. Anycast for top 20 PoPs. Cache key normalization rules per tenant.",
      "components": [
        "Origin shield",
        "Consistent hashing",
        "Purge control plane",
        "Anycast",
        "Surrogate keys"
      ],
      "trigger": "95% hit ratio target missed; compliance requires GDPR delete in < 60 sec"
    },
    {
      "phase": "Phase 3 — Global CDN platform",
      "description": "200+ PoPs with L1/L2 hierarchy. Edge compute (Wasm) for dynamic personalization. Multi-origin with health-checked failover. Real-time analytics per tenant (hit ratio, bandwidth, status codes). Soft purge + stale-while-revalidate.",
      "components": [
        "3-tier cache hierarchy",
        "Edge compute",
        "Multi-origin failover",
        "Tenant analytics",
        "Soft purge"
      ],
      "trigger": "Enterprise customers need sub-10ms dynamic API caching with auth at edge"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Edge response p99 latency",
        "target": "< 50ms",
        "rationale": "Cache HIT path — no origin round-trip"
      },
      {
        "metric": "Global cache hit ratio",
        "target": "> 95%",
        "rationale": "Origin cost and resilience"
      },
      {
        "metric": "Purge propagation p99",
        "target": "< 30 sec",
        "rationale": "Compliance and content freshness"
      },
      {
        "metric": "PoP availability",
        "target": "99.99%",
        "rationale": "Anycast failover should mask single-PoP failure"
      }
    ],
    "incidents": [
      {
        "scenario": "Origin overload during coordinated TTL expiry",
        "detection": "Origin 5xx rate spikes at top of every hour; shield miss ratio jumps to 40%",
        "mitigation": "Enable stale-while-revalidate; jitter TTL per object (+/- 10%); increase shield singleflight timeout; emergency TTL extension via control plane"
      },
      {
        "scenario": "Bad config push clears all edge caches",
        "detection": "Global hit ratio drops to 0%; origin bandwidth instant 100× spike",
        "mitigation": "Config rollback via versioned deployments; canary PoP before global push; origin rate limiting + auto-scale; shield request coalescing"
      },
      {
        "scenario": "Cache poisoning via Host header manipulation",
        "detection": "Users report seeing another tenant's content; security scan flags cross-tenant cache key collision",
        "mitigation": "Include tenant_id in cache key namespace; validate Host header against tenant config; emergency flush of affected PoP partition"
      }
    ],
    "costDrivers": [
      "Egress bandwidth: 10 Tbps peak × $0.01–0.05/GB depending on region — multi-billion $/year at scale",
      "PoP infrastructure: 200 PoPs × 50 servers × SSD cache — CapEx + colo fees dominate fixed cost",
      "Origin offload value: each 1% hit ratio improvement saves ~100 Gbps origin egress"
    ],
    "multiRegion": "PoPs are inherently multi-region. Origins may be multi-region with geo-aware shield routing (EU edges → EU origin). Cross-region cache fill via private backbone avoids public internet for inter-PoP transfer. Control plane active-active with CRDT-based config merge for partition tolerance."
  }
} as any,
  title: "Design a Content Delivery Network (CDN)",
  order: 17,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer about static vs dynamic content, cache invalidation requirements, and geographic coverage. Origin shielding and TLS termination are almost always in scope.</p>
          <ul>
          <li>Cache and serve static content (images, videos, CSS, JS, fonts) from edge servers closest to the user</li>
          <li>Route user requests to the optimal edge server (lowest latency)</li>
          <li>If content not cached at edge, fetch from origin server ("cache miss")</li>
          <li>Support cache invalidation / purge on demand</li>
          <li>Support SSL/TLS termination at the edge</li>
          <li>Provide analytics: bandwidth usage, cache hit ratio, latency by region</li>
          <li>Support custom cache rules (TTL, cache key customization, query string handling)</li>
        </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will care most about cache hit ratio and edge latency on this problem. Every design choice — routing, TTL, shield tier — exists to keep origin load low and p99 under 50ms.</p>
          <ul>
          <li><strong>Low Latency</strong>: Serve content in {'<'} 50 ms from edge (vs 200+ ms from origin)</li>
          <li><strong>High Availability</strong>: 99.99%: CDN failure degrades user experience globally</li>
          <li><strong>Massive Scale</strong>: Serve 100+ Tbps of bandwidth globally</li>
          <li><strong>Global Coverage</strong>: 200+ Points of Presence (PoPs) worldwide</li>
          <li><strong>Cache Efficiency</strong>: {'>'} 90% cache hit ratio for popular content</li>
          <li><strong>Fault Tolerant</strong>: Individual PoP failures should be transparent to users</li>
          <li><strong>DDoS Resilient</strong>: Absorb volumetric attacks at the edge</li>
        </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
        <p>Run this math before you size PoP storage. Traffic volume and average object size tell you how many edge nodes you need and what hit ratio to target.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: ask about cache invalidation requirements early — TTL-only is simpler; active purge adds a control plane.</p>
          </div>
          <p>
            Walk your interviewer through the diagram by request path. DNS or anycast routes users to the nearest edge PoP.
            On cache hit, the edge serves content directly from local SSD or memory. On miss, the PoP fetches through a regional origin shield so 300 edges do not hammer your origin independently.
            Purge and warm operations run async through a Kafka control plane so invalidation never blocks edge request handling.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            Next we walk through each layer on the diagram. Start with routing, then edge caching mechanics, then origin protection.
          </p>
          <section>
            <p>GeoDNS is the simplest routing approach — explain its trade-offs before mentioning anycast.</p>
            <h3>DNS-Based Routing (GeoDNS)</h3>
            <ul>
              <li>User's DNS resolver sends query for cdn.example.com</li>
              <li>CDN's authoritative DNS server looks up the resolver's IP location</li>
              <li>Returns the IP address of the closest/fastest PoP</li>
              <li><strong>Pros</strong>: Simple, widely supported</li>
              <li><strong>Cons</strong>: DNS TTL caching means slow failover; resolver IP {'\u2260'} user IP</li>
            </ul>
          </section>
          <section>
            <p>Anycast solves DNS TTL failover lag — Cloudflare uses this; CloudFront uses GeoDNS.</p>
            <h3>Anycast Routing (Alternative/Complementary)</h3>
            <ul>
              <li>Multiple PoPs announce the same IP address via BGP</li>
              <li>Network routing naturally sends packets to the closest PoP</li>
              <li><strong>Pros</strong>: Instant failover, immune to DNS TTL issues</li>
              <li><strong>Cons</strong>: No per-user control, relies on ISP routing tables</li>
              <li><strong>Real-world</strong>: Cloudflare uses Anycast; AWS CloudFront uses GeoDNS</li>
            </ul>
          </section>
          <section>
            <p>Caching is what makes the read SLO achievable at scale.</p>
            <h3>Edge Server (Cache Node)</h3>
            <ul>
              <li><strong>Reverse proxy</strong> (NGINX / custom): Handles TLS, request routing, caching</li>
              <li><strong>Cache storage</strong>: Memory (RAM) for hot content (64 GB), SSD for warm content (2-10 TB), HDD for cold content (50+ TB)</li>
              <li><strong>Cache lookup</strong>: Hash(cache_key) {'\u2192'} check memory {'\u2192'} check SSD {'\u2192'} check HDD {'\u2192'} cache miss</li>
              <li><strong>LRU eviction</strong>: Least Recently Used items evicted when cache is full</li>
              <li><strong>Consistent hashing</strong>: Within a PoP, requests are routed to specific servers based on content hash {'\u2192'} avoids duplicate caching</li>
            </ul>
          </section>
          <section>
            <p>Caching is what makes the read SLO achievable at scale.</p>
            <h3>Origin Shield (Mid-Tier Cache)</h3>
            <ul>
              <li><strong>Why</strong>: Without it, 300 PoPs each cache-miss independently {'\u2192'} origin gets hammered with 300 requests for the same content</li>
              <li><strong>How</strong>: Intermediate cache between PoPs and origin. All PoPs in a region route cache misses through the shield</li>
              <li><strong>Benefit</strong>: Origin sees 3-5 cache-miss requests instead of 300</li>
              <li><strong>Placement</strong>: 3-5 regional shields (US-East, US-West, Europe, Asia)</li>
            </ul>
          </section>
          <section>
            <p>Cache key design determines hit ratio — get this wrong and your CDN becomes an expensive pass-through.</p>
            <h3>Cache Key</h3>
            <CodeBlock language="text" code={"Default cache key:  scheme + host + path + query_string\n  https://cdn.example.com/images/logo.png?v=2\n\nCustomizable:\n  - Ignore query string (for static assets)\n  - Include cookies (for personalized content)\n  - Include headers (Accept-Encoding, Accept-Language)\n  - Include device type (mobile vs desktop)"} />
          </section>
          <section>
            <p>Cache-Control headers are how origins tell the CDN what to cache and for how long.</p>
            <h3>Cache Control Headers</h3>
            <CodeBlock language="http" code={"Cache-Control: public, max-age=86400, s-maxage=604800\n  public:    CDN can cache\n  max-age:   Browser cache TTL (1 day)\n  s-maxage:  CDN/shared cache TTL (7 days)\n\nCache-Control: private, no-store\n  Don't cache at CDN (personalized content)\n\nVary: Accept-Encoding\n  Cache different versions for gzip vs brotli"} />
          </section>
          <section>
            <p>The event bus decouples producers from consumers and buffers traffic spikes.</p>
            <h3>Control Plane: Purge & Warm (Kafka)</h3>
            <p>
              Cache invalidation and pre-warming are async control-plane operations — they must not block
              edge request handling. The Purge API accepts a URL or pattern, publishes to the{" "}
              <code>cache-purge</code> topic, and each PoP&apos;s consumer deletes matching entries locally.
            </p>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>

        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <p>CDN is mostly infrastructure — sketch purge and analytics endpoints so the interviewer sees how operators invalidate and monitor cache health.</p>
          <section>
            <h3>Cache Purge</h3>
            <CodeBlock language="http" code={"POST /api/v1/purge\n{\n  \"urls\": [\"https://cdn.example.com/images/logo.png\"],\n  \"pattern\": \"https://cdn.example.com/css/*\"\n}\nResponse: 202 Accepted\n{\n  \"purge_id\": \"purge-uuid\",\n  \"status\": \"propagating\",\n  \"estimated_completion\": \"30 seconds\"\n}"} />
          </section>
          <section>
            <h3>Cache Warm</h3>
            <CodeBlock language="http" code={"POST /api/v1/warm\n{\n  \"urls\": [\"https://cdn.example.com/videos/new-release.mp4\"],\n  \"regions\": [\"us-east\", \"eu-west\", \"ap-south\"]\n}"} />
          </section>
          <section>
            <h3>Get Analytics</h3>
            <CodeBlock language="http" code={"GET /api/v1/analytics?domain=cdn.example.com&period=24h\nResponse: 200 OK\n{\n  \"total_requests\": 50000000,\n  \"cache_hit_ratio\": 0.93,\n  \"bandwidth_gb\": 15000,\n  \"latency_p50_ms\": 12,\n  \"latency_p99_ms\": 45,\n  \"by_region\": [...]\n}"} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>

        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>Your data model is lightweight — focus on cache key structure, TTL metadata, and how purge events propagate to edge nodes.</p>
          <section>
            <h3>Edge Server Cache Entry</h3>
            <CodeBlock language="text" code={"Cache Key:  \"https://cdn.example.com/images/logo.png\"\nMetadata:\n  content_type:   \"image/png\"\n  content_length: 45678\n  etag:           \"abc123\"\n  last_modified:  \"2026-03-13T00:00:00Z\"\n  cache_control:  \"public, max-age=86400\"\n  expires_at:     \"2026-03-14T00:00:00Z\"\n  created_at:     \"2026-03-13T00:00:00Z\"\n  hit_count:      1523\n  last_accessed:  \"2026-03-13T10:30:00Z\"\nBody:\n  [binary content stored in SSD/memory]"} />
          </section>
          <section>
            <h3>DNS Routing Table</h3>
            <CodeBlock language="text" code={"Region    PoP           IP Addresses         Health\nUS-East   NYC           [203.0.113.1, ...]   healthy\nUS-East   IAD           [203.0.113.5, ...]   healthy\nEU-West   LDN           [198.51.100.1, ...]  healthy\nAP-South  MUM           [192.0.2.1, ...]     degraded"} />
          </section>
          <section>
            <h3>Purge Propagation</h3>
            <CodeBlock language="json" code={"Kafka Topic: cache-purge\n{\n  \"purge_id\": \"uuid\",\n  \"pattern\": \"https://cdn.example.com/css/*\",\n  \"initiated_at\": \"2026-03-13T10:00:00Z\",\n  \"target_pops\": [\"all\"]\n}\n\nKafka Topic: cache-warm\n{\n  \"warm_id\": \"uuid\",\n  \"urls\": [\"https://cdn.example.com/videos/new-release.mp4\"],\n  \"regions\": [\"us-east\", \"eu-west\"]\n}\n\nKafka Topic: edge-access-logs (batched telemetry → ClickHouse)"} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>Origin overload, cache stampede on expiry, and stale content after invalidation lag.</p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftRows}
          />
          <section>
            <h3>Specific: Cache Stampede / Thundering Herd</h3>
            <p>When a popular cached item expires, hundreds of concurrent requests trigger simultaneous origin fetches:</p>
            <ol>
              <li><strong>Request coalescing</strong>: First request triggers origin fetch; subsequent requests wait for the result</li>
              <li><strong>Stale-while-revalidate</strong>: Serve stale content while fetching fresh content in background</li>
              <li><strong>Jittered TTL</strong>: Add random {'\u00b1'}10% jitter to TTL {'\u2192'} different PoPs expire at different times</li>
            </ol>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>DDoS protection, compression, and HTTP/2 push are good stretch topics.</p>
          <section>
            <h3>Push vs Pull CDN</h3>
            <p><strong>Pull CDN</strong>: Edge fetches from origin on first request (cache miss): best for dynamic sites, user-generated content.</p>
            <p><strong>Push CDN</strong>: Origin proactively pushes content to edge servers: best for known popular content (video, software updates).</p>
          </section>
          <section>
            <h3>Multi-CDN Strategy</h3>
            <ul>
              <li>Use multiple CDN providers (Akamai + CloudFront + Fastly)</li>
              <li>Benefits: Redundancy, cost optimization, best performance per region</li>
              <li>Real-time switching: Traffic management layer routes to the best-performing CDN per user</li>
            </ul>
          </section>
          <section>
            <h3>Edge Computing</h3>
            <ul>
              <li>Run application logic at the edge (Cloudflare Workers, AWS Lambda@Edge)</li>
              <li>Use cases: A/B testing, header manipulation, authentication, image resizing, personalization</li>
              <li>Reduces round trips to origin</li>
            </ul>
          </section>
          <section>
            <h3>TLS at Edge</h3>
            <ul>
              <li>SSL/TLS terminated at edge server (not origin)</li>
              <li>Certificate management: Automatic certificate provisioning (Let's Encrypt) or customer certificate</li>
              <li>Edge-to-origin connection: Can be HTTP (internal network) or HTTPS (security)</li>
            </ul>
          </section>
          <section>
            <h3>Image Optimization at Edge</h3>
            <ul>
              <li>Automatic format conversion (WebP/AVIF for supported browsers)</li>
              <li>Responsive sizing (resize based on Accept header or query param)</li>
              <li>Quality adjustment based on network speed</li>
              <li>Reduces bandwidth by 30-50%</li>
            </ul>
          </section>
          <section>
            <h3>Monitoring</h3>
            <ul>
              <li>Real-time dashboards: requests/sec, bandwidth, cache hit ratio, error rate by PoP</li>
              <li>Alert on: cache hit ratio {'<'} 80%, origin error rate {'>'} 5%, latency p99 {'>'} 100ms</li>
              <li>Origin health monitoring: synthetic probes from each region</li>
            </ul>
          </section>

          <section>
            <h3>Origin shield worked example</h3>
            <p>
              At 10M requests/sec with 95% edge hit ratio, 500K miss/sec reach the regional shield. With 90% shield
              hit, origin sees 50K req/sec — manageable. Without shield: 500K req/sec collapses a single S3 bucket.
              Consistent-hash the same URL to the same shield node so the second miss from any edge PoP in the region
              hits warm cache (singleflight coalesces concurrent misses to one origin fetch).
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>FR/NFR and read-heavy traffic profile (3 min)</li>
                <li>GeoDNS vs anycast routing (6 min)</li>
                <li>Cache key design and TTL strategy (7 min)</li>
                <li>Origin shield for miss collapse (5 min)</li>
                <li>Active purge vs TTL-only invalidation (4 min)</li>
              </ul>
            </li>
              <li>Start with the read-heavy traffic profile and why origin offload is the primary goal — use Interview Patterns for cache hierarchy.</li>
              <li>Explain DNS-based vs Anycast routing to nearest PoP and how TTL affects failover during origin outages.</li>
              <li>Walk through cache key design (URL + Vary headers + query string policy) and negative caching for 404s.</li>
              <li>Cover cache invalidation strategies: TTL-only, active purge API, and versioned asset URLs for immutable content.</li>
              <li>Discuss origin shield (regional mid-tier cache) to collapse thundering herd on cache miss.</li>
              <li>Common pitfall: caching personalized HTML at the edge — without Vary or edge-side includes, users see each other&apos;s data.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <p>Your interviewer will push on routing and invalidation strategy. Walk through push vs pull CDN and state what you&apos;d pick for a global static-asset delivery network.</p>
          <section>
            <h3>Detailed Cache Miss Flow (Edge {'\u2192'} Shield {'\u2192'} Origin)</h3>
            <p>Total cold-miss latency: ~106 ms (DNS 0ms + TLS 0ms + Edge L1/L2/L3 miss 6ms + Consistent Hash 0.1ms + Origin Shield 15ms + Origin 80ms + backfill 5ms). Subsequent requests (cache hit): ~5 ms (RAM) or ~6 ms (SSD). Performance impact: 20x latency difference between hit and miss: this is why cache hit ratio (target {'>'} 90%) is the most critical CDN metric.</p>
          </section>
          <section>
            <h3>TLS 1.3 Handshake at Edge (Why Edge Termination Matters)</h3>
            <p>Without CDN: TLS to origin at 200ms RTT = 400ms before first byte (2 RTT). With CDN: TLS at edge at 5ms RTT = 10ms (cache hit). With TLS 1.3 0-RTT resumption: 5ms! Saving: 400ms {'\u2192'} 5ms = 80x faster TLS. OCSP stapling at edge avoids client's separate OCSP check, saving another RTT.</p>
          </section>
          <section>
            <h3>Consistent Hashing Within a PoP</h3>
            <p>With 100 edge servers per PoP, without coordination the same URL could be cached on ALL 100 servers = 100x wasted storage. Consistent hashing maps URLs to specific servers via a hash ring with virtual nodes. Each URL is cached on exactly ONE server within the PoP. On server failure, only ~1/N keys need to re-cache.</p>
            <AsciiDiagram diagram={hashRingAscii} />
          </section>
          <section>
            <h3>Cache Invalidation Propagation Flow</h3>
            <p>Admin triggers purge {'\u2192'} Purge Service validates {'\u2192'} Kafka topic cache-purge {'\u2192'} each PoP's purge consumer reads {'\u2192'} fans out to all edge servers {'\u2192'} each edge server deletes matching entries. Total propagation: {'<'} 1 second for exact URLs, {'<'} 5 seconds for glob patterns. Optimization: prefix tree index on cache keys for O(prefix_len) glob lookup, or tag-based purge for O(1) lookup.</p>
          </section>
          <section>
            <h3>Cache Warming vs On-Demand</h3>
            <p>On-Demand (Pull, default): first user request triggers cache miss, zero wasted cache space but first user in each PoP sees slow response. Pre-Warming (Push): proactively push content to edge, zero cold-start latency but wastes cache if content isn't popular. Recommended: hybrid: default on-demand pull + selective warm for known-popular content pre-launch.</p>
          </section>
        </div>
      ),
    },
  ],
};
