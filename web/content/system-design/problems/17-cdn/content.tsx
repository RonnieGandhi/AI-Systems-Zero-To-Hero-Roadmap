import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii, hashRingAscii } from "./ascii";

const capacityRows = [
  { metric: "Total PoPs", calculation: "Given (baseline topology assumption)", value: "200+ (50 Tier 1 + 150 Tier 2)" },
  { metric: "Servers per PoP", calculation: "Given (assumption documented in value)", value: "50-500 (varies by PoP tier)" },
  { metric: "Total edge servers", calculation: "Weighted average across 200+ PoPs", value: "20,000-50,000" },
  { metric: "Peak bandwidth", calculation: "Primary baseline egress (headroom for 100+ Tbps hyperscale)", value: "10 Tbps" },
  { metric: "Requests / sec", calculation: "From Requests / day ÷ 86400 (+ peak factor in value)", value: "50M (globally)" },
  { metric: "Cache storage per PoP", calculation: "Given (assumption documented in value)", value: "100 TB" },
  { metric: "Total cached content", calculation: "200+ PoPs x 100 TB (scaling up to 30 PB across 300 PoPs at hyperscale)", value: "20 PB" },
  { metric: "Edge misses (95% hit ratio)", calculation: "50M requests/sec x 5% edge miss rate", value: "2.5M/sec" },
  { metric: "Origin requests with shield (90% hit)", calculation: "2.5M misses x 10% shield miss rate (0.5% of total traffic)", value: "250K/sec" },
  { metric: "Degraded origin load (no shield)", calculation: "50M requests/sec x 10% unshielded edge miss rate (stress scenario)", value: "5M/sec" },
];

const ftRows = [
  { concern: "PoP failure", solution: "Anycast avoids DNS TTL-based failover delays, but actual failover depends on health-check withdrawal and BGP route convergence (typically 30 to 60 seconds) to reroute traffic to the next closest healthy PoP." },
  { concern: "Edge server failure", solution: "The load balancer within each PoP routes traffic to healthy servers, and consistent hashing rebalances cache keys." },
  { concern: "Origin failure", solution: "Serve stale cached content using stale-while-revalidate and stale-if-error cache directives." },
  { concern: "Cache stampede", solution: "Request coalescing sends only one request to origin while all concurrent waiting requests are served from that same response." },
  { concern: "DDoS at edge", solution: "Absorb attacks directly at the edge using rate limiting, WAF rules, TCP SYN cookies, and challenge pages." },
  { concern: "Cable cut (region offline)", solution: "Anycast reroutes traffic globally while regional failover redirects traffic to adjacent PoPs." },
];

const kafkaEventDesign = `topic_cache_purge:
  partitions: 16 # Partitioned by tenant_id or PoP region
  partition_key: "purge_id"
  retention: "24h" # Audit trail for invalidation jobs
  producers:
    - "Purge API (administrative purge, surrogate-key invalidation, origin webhooks)"
  consumers:
    - "PoP purge workers (each PoP consumer group invalidates matching local cache keys)"
  propagation_sla: "Under 30 seconds globally (p99) for exact URLs, under 5 seconds for regional tag and pattern sweeps (local edge eviction under 1 second once received)"

topic_cache_warm:
  partitions: 8
  producers:
    - "Warm API and origin push hooks for new releases and viral content pre-warming"
  consumers:
    - "Regional warm workers (fetch from origin shield and populate edge SSD or memory)"

topic_edge_access_logs:
  partitions: 256 # Partitioned by PoP_id
  retention: "24h" # Retained for 24 hours then archived to S3 and ClickHouse
  producers:
    - "Edge servers (asynchronously batched cache hit, miss, and latency events)"
  consumers:
    - "Analytics telemetry pipeline (hit ratios, egress bandwidth, and latency percentiles)"

cluster_configuration:
  replication_factor: 3
  min_insync_replicas: 2
  synchronous_path: "User request -> Edge lookup -> Return HTTP 200 on hit, or fetch from origin and populate cache on miss"
  asynchronous_path: "Purge and warming commands execute via Kafka, ensuring telemetry logging never blocks edge delivery"`;

const clientApiInterface = `// Domain types for CDN control plane and purge management
export type PurgeType = "soft_purge" | "hard_purge";
export type PurgeStatus = "propagating" | "completed" | "failed";
export type WarmStatus = "queued" | "in_progress" | "completed";

export interface PurgeRequest {
  urls?: string[];
  pattern?: string;
  surrogateKeys?: string[];
  purgeType?: PurgeType;
}

export interface PurgeResponse {
  purgeId: string;
  status: PurgeStatus;
  estimatedCompletionSeconds: number; // Operational p99 SLA estimate (exact URL < 30s, regional tag < 5s), not a deterministic guarantee
  initiatedAt: string;
}

export interface WarmRequest {
  urls: string[];
  regions: string[];
  priority?: "normal" | "high";
}

export interface WarmResponse {
  warmId: string;
  status: WarmStatus;
  targetPops: number;
}

export interface RegionalMetrics {
  region: string;
  requests: number;
  hitRatio: number;
  bandwidthGb: number;
  latencyP50Ms: number;
  latencyP99Ms: number;
}

export interface AnalyticsResponse {
  domain: string;
  period: string;
  totalRequests: number; // Example aggregate count across the queried window (e.g. 24h), distinct from the 50M RPS baseline capacity
  cacheHitRatio: number;
  bandwidthGb: number;
  latencyP50Ms: number;
  latencyP99Ms: number;
  byRegion: RegionalMetrics[];
}

export interface CdnControlPlaneClient {
  purgeCache(request: PurgeRequest): Promise<PurgeResponse>;
  warmCache(request: WarmRequest): Promise<WarmResponse>;
  getAnalytics(domain: string, period: string): Promise<AnalyticsResponse>;
}`;

const cachePurgeHttp = `POST /api/v1/purge HTTP/1.1
Host: api.cdn.example.com
Authorization: Bearer <tenant_api_token>
Content-Type: application/json

{
  "urls": ["https://cdn.example.com/images/logo.png"],
  "pattern": "https://cdn.example.com/css/*",
  "purge_type": "soft_purge"
}

HTTP/1.1 202 Accepted
Content-Type: application/json

{
  "purge_id": "purge_7a8b9c0d-1e2f-3a4b-5c6d",
  "status": "propagating",
  "estimated_completion": "30 seconds"
}`;

const cacheWarmHttp = `POST /api/v1/warm HTTP/1.1
Host: api.cdn.example.com
Authorization: Bearer <tenant_api_token>
Content-Type: application/json

{
  "urls": ["https://cdn.example.com/videos/new-release.mp4"],
  "regions": ["us-east", "eu-west", "ap-south"]
}

HTTP/1.1 202 Accepted
Content-Type: application/json

{
  "warm_id": "warm_4b5c6d7e-8f9a-0b1c-2d3e",
  "status": "queued",
  "target_pops": 85
}`;

const analyticsHttp = `GET /api/v1/analytics?domain=cdn.example.com&period=24h HTTP/1.1
Host: api.cdn.example.com
Authorization: Bearer <tenant_api_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "total_requests": 50000000,
  "cache_hit_ratio": 0.93,
  "bandwidth_gb": 15000,
  "latency_p50_ms": 12,
  "latency_p99_ms": 45,
  "by_region": [
    {
      "region": "us-east",
      "requests": 22000000,
      "hit_ratio": 0.95,
      "bandwidth_gb": 6800,
      "latency_p50_ms": 10,
      "latency_p99_ms": 38
    },
    {
      "region": "eu-west",
      "requests": 16000000,
      "hit_ratio": 0.92,
      "bandwidth_gb": 4900,
      "latency_p50_ms": 13,
      "latency_p99_ms": 46
    },
    {
      "region": "ap-south",
      "requests": 12000000,
      "hit_ratio": 0.91,
      "bandwidth_gb": 3300,
      "latency_p50_ms": 15,
      "latency_p99_ms": 52
    }
  ]
}`;

const cacheKeyConfig = `# Default cache key format: scheme + host + path + query_string
GET https://cdn.example.com/images/logo.png?v=2 HTTP/1.1

# Normalized cache key rules:
# 1. Strip irrelevant query strings for static media assets
# 2. Safe authenticated caching: Personalized responses default to Cache-Control: private, no-store.
#    Never include raw session tokens or user cookies in cache keys (destroys hit ratios and risks cross-user data leaks).
#    For explicitly cacheable responses, segment keys only by non-sensitive dimensions (e.g., X-User-Tier, X-User-Role).
# 3. Include Accept-Encoding header (gzip, brotli) to serve matched compression
# 4. Include Accept-Language or device headers when serving localized variants`;

const cacheControlHeaders = `Cache-Control: public, max-age=86400, s-maxage=604800
# public:    Any downstream shared cache or CDN can store this response
# max-age:   Browser client cache TTL (1 day = 86,400 seconds)
# s-maxage:  Shared CDN edge cache TTL (7 days = 604,800 seconds)

Cache-Control: private, no-store
# private:   Restricted to end-user client, so intermediate CDNs must not cache
# no-store:  Never write to disk or cache memory, and always re-fetch from origin

Vary: Accept-Encoding
# Instructs CDN to maintain separate cache entries for gzip vs brotli`;

const cacheEntryYaml = `cache_key: "https://cdn.example.com/images/logo.png"
metadata:
  content_type: "image/png"
  content_length: 45678
  etag: "\\"abc123\\""
  last_modified: "2026-03-13T00:00:00Z"
  cache_control: "public, max-age=86400"
  expires_at: "2026-03-14T00:00:00Z"
  created_at: "2026-03-13T00:00:00Z"
  hit_count: 1523
  last_accessed: "2026-03-13T10:30:00Z"
body: "[binary content stored on NVMe SSD or memory]"`;

const dnsRoutingTable = `Region    PoP    IP Addresses          Health Status
US-East   NYC    [203.0.113.1, ...]    healthy
US-East   IAD    [203.0.113.5, ...]    healthy
EU-West   LDN    [198.51.100.1, ...]   healthy
AP-South  MUM    [192.0.2.1, ...]      degraded`;

const purgeEventJson = `{
  "topic": "cache-purge",
  "event_id": "evt_7f8a9b0c-1d2e-3a4b",
  "purge_id": "purge_3c4d5e6f-7a8b-9c0d",
  "tenant_id": "tenant_enterprise_01",
  "pattern": "https://cdn.example.com/css/*",
  "initiated_at": "2026-03-13T10:00:00Z",
  "target_pops": ["all"],
  "purge_type": "soft_purge"
}`;

const warmEventJson = `{
  "topic": "cache-warm",
  "event_id": "evt_1a2b3c4d-5e6f-7a8b",
  "warm_id": "warm_8b9c0d1e-2f3a-4b5c",
  "tenant_id": "tenant_enterprise_01",
  "urls": ["https://cdn.example.com/videos/new-release.mp4"],
  "regions": ["us-east", "eu-west"],
  "priority": "high"
}`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "17-cdn",
  quickCard: {
    kind: "hld",
    archetype: "A read-heavy edge cache where hit ratio is everything. Tier the caches, shield the origin with consistent hashing and coalescing, and purge by async fan-out.",
    decisions: [
      { choice: "Origin shield tier with consistent hashing", why: "The same URL always lands on one shield node, so many edge misses collapse into one origin fetch." },
      { choice: "Singleflight request coalescing on a miss", why: "The first miss fetches from origin and concurrent misses for that key wait on the in-flight response." },
      { choice: "Anycast for ingress with a GeoDNS overlay", why: "Anycast avoids DNS TTL failover delay but depends on BGP convergence. GeoDNS adds weighted capacity steering." },
      { choice: "Kafka purge fan-out, versioned URLs for static assets", why: "Purge dynamic content actively and publish new paths like `/app.v2.js` for static. Surrogate keys invalidate thousands of URLs at once." },
      { choice: "Normalized cache keys and `private, no-store` for personalized pages", why: "Stripping tracking query strings lifts hit ratio. Session tokens in keys destroy hits and risk cross-user leaks." },
    ],
    numbers: [
      { label: "peak requests per second globally", value: "50M" },
      { label: "edge misses at 95% hit ratio", value: "2.5M/sec" },
      { label: "origin load behind a 90% hit shield", value: "250K/sec" },
      { label: "global purge propagation p99", value: "< 30 sec" },
    ],
    failures: [
      { what: "Coordinated TTL expiry floods the origin", fix: "Add plus or minus 10% TTL jitter, serve `stale-while-revalidate`, and let shield coalescing absorb the rest." },
      { what: "A bad config push empties every edge cache", fix: "Roll back to the previous versioned config and canary on one PoP first. Shield coalescing blunts the 100x origin spike." },
      { what: "Cache poisoning through Host header manipulation", fix: "Prefix every cache key with the tenant ID, validate Host against tenant config, and purge the affected partitions." },
    ],
    followUps: [
      "Hit ratio is 85% but the target is 95%. How do you diagnose it?",
      "When is a hard purge required instead of a soft purge, and how fast does it propagate?",
      "How do you cache authenticated responses without leaking one user's data to another?",
    ],
  },
  stars: 4,
  category: "infrastructure",
  difficulty: "medium",
  companies: ["Netflix", "Cloudflare", "Amazon", "Google"],
  relatedConcepts: ["16-cdn-and-edge-delivery", "15-proxy-and-reverse-proxy-patterns", "04-scaling-0-to-1m-users", "14-load-balancing-algorithms"],
  seniorDepth: {
    slug: "17-cdn",
    targetLevel: "senior",
    sheetGuidance: {
      arch25:
        "Pure infrastructure problem. Cover PoP hierarchy, cache hit ratio math, invalidation strategies, origin shield with consistent hashing, and geo-routing latency trade-offs.",
      arch50:
        "Add dynamic content caching through edge compute, TLS termination at the edge, and defenses against cache poisoning and request smuggling.",
      arch75:
        "Staff level: design a CDN control plane with tenant isolation, configuration propagation to 200+ PoPs, and a cost model evaluating build vs buy at 10 Tbps peak.",
    },
    preamble: {
      prompt:
        "Design a Content Delivery Network (CDN) that caches static and cacheable dynamic content at edge locations worldwide. Origin servers sit in one or few regions, while users worldwide obtain low-latency responses with a high cache hit ratio.",
      clarifyingQuestions: [
        {
          question: "Static only, or dynamic and cacheable API responses too?",
          why: "Static content such as images, JavaScript, and video segments requires long TTLs and immutable URLs, whereas dynamic content requires short TTLs, edge-side includes, or cache keys segmented by Vary headers.",
        },
        {
          question: "Invalidation latency requirement?",
          why: "Immediate purge in under 30 seconds globally vs eventual expiration via TTL requires a fundamentally different control plane design.",
        },
        {
          question: "Single tenant or multi-tenant CDN-as-a-service?",
          why: "Multi-tenant architectures require configuration isolation, per-tenant cache namespaces, and fair queuing on origin fetches.",
        },
        {
          question: "What is peak bandwidth and request rate?",
          why: "A 10 Tbps peak drives PoP count, edge server sizing, and origin shield necessity, while 50M requests per second shapes connection handling architecture.",
        },
      ],
      inScope: [
        "PoP architecture and cache hierarchy",
        "Geo-routing and DNS or load balancing to nearest edge",
        "Origin shield and consistent hashing",
        "Cache invalidation (purge API, TTL, surrogate keys)",
        "Hit ratio optimization and capacity math",
      ],
      outOfScope: [
        "Full DNS provider design (assume GeoDNS exists)",
        "DDoS mitigation internals (WAF and scrubbing centers treated as external modules)",
        "Video-specific adaptive bitrate streaming (covered in Video Streaming Platform)",
        "Origin application design",
      ],
      assumptions: [
        "200+ PoPs globally, 10 Tbps peak aggregate egress",
        "Origin in us-east-1, targeting a 95% cache hit ratio",
        "Mixed content: 70% static assets, 30% cacheable API",
        "Multi-tenant SaaS CDN serving 10K customers",
      ],
    },
    probes: [
      {
        question: "Describe the PoP architecture and what runs at the edge.",
        answer:
          "Each PoP houses 20 to 100 edge cache servers running NGINX, Varnish, or custom daemons, an Anycast or GeoDNS-routed IP, local SSD caching providing 2 to 10 TB per node, and a PoP director for health and load telemetry. The edge request flow terminates TLS, parses the Host and request path, and performs a cache key lookup, returning a cached response on a hit or forwarding to upstream on a miss. PoPs interconnect over a private dedicated backbone to support cache fills from sibling mid-tier PoPs before initiating an origin fetch. Tier 1 PoPs across 50 major cities serve 80% of users, while Tier 2 PoPs across 150 smaller edge locations fetch from the nearest Tier 1 facility on a miss. The control plane distributes configuration including TTL rules, origin definitions, and TLS certificates using streaming gRPC, achieving global eventual consistency across all PoPs within roughly 30 seconds.",
        level: "senior",
      },
      {
        question: "Explain the cache hierarchy across edge, regional, and origin shield tiers.",
        answer:
          "The L1 edge PoP sits closest to the user with the smallest cache capacity, capturing hot content with an initial 60% to 70% cache hit ratio. The L2 regional shield tier deploys 5 to 10 facilities per continent to aggregate cache misses from dozens of local edge PoPs, ensuring a single origin fetch satisfies all edge nodes across that entire geography and collapsing origin egress by approximately 10x. The L3 origin shield tier deploys 1 or 2 clusters directly adjacent to origin data centers, using consistent hashing across shield nodes so identical URLs always route to the same cache server. This structure maximizes single-node cache retention and enables request coalescing through singleflight locks on cache misses. Without an origin shield, 200+ PoPs multiplying their miss rates simultaneously would overwhelm origin databases during traffic spikes. With an origin shield in place, origin servers handle only approximately 0.5% of total aggregate request volume (250K requests/sec at 50M peak RPS) under a 95% edge hit ratio combined with a 90% shield hit ratio.",
        level: "senior",
      },
      {
        question: "How does cache invalidation work at global scale?",
        answer:
          "Global invalidation relies on three core mechanisms. First, TTL expiration requires zero coordination, allowing content to remain stale only up to its specified TTL. Second, the Purge API enables customers to submit invalidations by exact URL or surrogate key such as 'product-123', which the control plane fans out to all PoPs over pub/sub so local nodes mark matching keys deleted with acknowledged propagation completed in under 30 seconds globally. Third, cache key versioning uses immutable asset paths such as /app.v2.js, where invalidation is achieved simply by publishing a new asset URL. Teams should prefer versioned URLs for static assets and active purges for dynamic content. Upstream origins can also return Surrogate-Key headers so a single purge request invalidates thousands of related URL variants. For advanced operations, CDNs support soft purges that serve stale content while asynchronously re-fetching from origin, contrasting with immediate hard purges required for privacy and legal compliance deletions.",
        level: "staff",
      },
      {
        question: "Explain why and how consistent hashing is implemented on the origin shield.",
        answer:
          "In an origin shield cluster containing N nodes, each request key maps onto a hash ring using hash(cache_key) to select the responsible node. Routing identical URLs to the same shield cache ensures that concurrent edge misses do not multiply origin fetch operations. The ring provisions approximately 150 virtual nodes per physical host to ensure uniform key distribution. When nodes are added or removed, only K/N keys remap across the cluster, keeping cache disruption to a minimum. A naive alternative like round-robin load balancing is rejected because every shield node would experience independent cold misses, causing origin servers to receive N separate fetches for the exact same object. Consistent hashing pairs with request coalescing so that the first cache miss initiates an upstream origin fetch while concurrent misses for that same key wait on the in-flight singleflight request, eliminating thundering herds during coordinated TTL expirations.",
        level: "senior",
      },
      {
        question: "Geo-routing: Anycast vs GeoDNS vs latency-based routing",
        answer:
          "Anycast announces the same IP address from every PoP using BGP so the internet routing fabric directs packets to the topologically closest location. Anycast avoids DNS TTL-based failover delays, but actual failover depends on health-check withdrawal and BGP route convergence (typically 30 to 60 seconds) during PoP outages, and lacks awareness of real-time application latency. GeoDNS returns specific PoP IP addresses based on the client resolver location, providing explicit administrative control and weighted traffic splitting for capacity management. However, DNS TTL caching between 30 and 300 seconds delays failover, and recursive resolver IP locations do not always match the end user location. A production best practice combines Anycast for general HTTP ingress with automated BGP health-check route withdrawal, layered under a GeoDNS overlay for granular capacity steering such as shifting 10% of European traffic from Frankfurt to Amsterdam. CDNs refine these routing tables continuously by collecting round-trip latency telemetry via lightweight client SDK beacons.",
        level: "staff",
      },
      {
        question: "Cache hit ratio is 85% but target is 95%. How do you diagnose?",
        answer:
          "Diagnose cache hit ratio degradations by categorizing misses into specific operational root causes. First, distinguish unavoidable cold misses on first request from premature TTL expirations, increasing TTL values for immutable assets. Second, inspect Vary header fragmentation where varying Accept-Encoding values create redundant cache entries for gzip, Brotli, and uncompressed variants, resolving this by normalizing incoming headers or storing uncompressed objects and compressing dynamically at the edge. Third, eliminate query string cache busting such as random tracking parameters by configuring cache key stripping rules. Fourth, address byte-range request misses on large media files by enabling Range-aware slicing and caching. Fifth, verify whether upstream responses include unnecessary Set-Cookie headers or auth tokens on static assets, configuring the edge proxy to strip unneeded cookies from the cache key. Finally, evaluate hit ratios per PoP because an isolated drop to 70% in one facility while other regions maintain 95% indicates an unbalanced traffic routing anomaly rather than a systemic TTL issue.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Single-Tier Edge Cache",
        description:
          "Deploy NGINX caching proxies across 20 PoPs with GeoDNS directing users to the closest facility. The origin resides in a single region, relying strictly on TTL expiration while operators perform manual purges via SSH scripts across individual nodes.",
        components: [
          "nginx edge cache",
          "GeoDNS",
          "Single origin",
          "TTL-only invalidation",
        ],
        trigger:
          "Origin bandwidth exceeds 100 Gbps on cache miss storm, while manual purge scripts take 30 minutes to propagate.",
      },
      {
        phase: "Phase 2: Origin Shield and Purge API",
        description:
          "Introduce a regional origin shield tier governed by consistent hashing, alongside a centralized purge API using pub/sub fan-out for global invalidation. Deploy Anycast routing across the top 20 PoPs, support surrogate-key invalidations, and enforce tenant cache key normalization rules.",
        components: [
          "Origin shield",
          "Consistent hashing",
          "Purge control plane",
          "Anycast",
          "Surrogate keys",
        ],
        trigger:
          "The 95% hit ratio target is missed, and compliance requires verified GDPR deletion within 30 seconds globally.",
      },
      {
        phase: "Phase 3: Global Multi-Tier CDN Platform",
        description:
          "Scale to more than 200 PoPs across a hierarchical L1 and L2 caching topology. Execute WebAssembly edge computing for personalized dynamic logic, configure multi-origin routing with automated health-checked failover, stream real-time tenant analytics, and enable soft purges backed by stale-while-revalidate policies.",
        components: [
          "3-tier cache hierarchy",
          "Edge compute",
          "Multi-origin failover",
          "Tenant analytics",
          "Soft purge",
        ],
        trigger:
          "Enterprise customers require sub-10 millisecond dynamic API caching with edge-level authentication.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Edge response p99 latency",
          target: "< 50ms",
          rationale: "Cache hit path without requiring origin round-trips",
        },
        {
          metric: "Global cache hit ratio",
          target: "> 95%",
          rationale: "Origin cost containment and backend resilience",
        },
        {
          metric: "Purge propagation p99",
          target: "< 30 sec",
          rationale: "Global propagation SLA for exact URLs, requiring under 5 seconds for regional tag and pattern sweeps, alongside sub-second local edge server eviction once received",
        },
        {
          metric: "PoP availability",
          target: "99.99%",
          rationale: "Anycast route failover masks individual PoP outages once BGP converges (30 to 60 seconds), avoiding DNS TTL delays",
        },
      ],
      incidents: [
        {
          scenario: "Origin overload during coordinated TTL expiry",
          detection:
            "Origin 5xx rates spike at the top of the hour, and shield miss ratios jump to 40%.",
          mitigation:
            "Enable stale-while-revalidate directives, apply a random plus or minus 10% jitter to object TTLs, extend the shield singleflight timeout, and dispatch emergency TTL extensions via the control plane.",
        },
        {
          scenario: "Bad config push clears all edge caches",
          detection:
            "Global hit ratio drops to 0%, causing an immediate 100x spike in origin bandwidth.",
          mitigation:
            "Trigger automated rollback to the previous versioned configuration, enforce canary validation on a single PoP before global rollouts, rate-limit origin traffic, and rely on shield request coalescing.",
        },
        {
          scenario: "Cache poisoning via Host header manipulation",
          detection:
            "Users report seeing another tenant's content, and security telemetry flags cross-tenant cache key collisions.",
          mitigation:
            "Prefix all cache keys with tenant identifiers, validate incoming Host headers against customer tenant configurations, and trigger an emergency purge of the affected PoP cache partitions.",
        },
      ],
      costDrivers: [
        "Egress bandwidth: 10 Tbps peak at $0.01 to $0.05 per GB depending on regional transit rates, totaling billions annually at peak scale.",
        "PoP infrastructure: 200 PoPs housing 50 edge servers with enterprise SSD arrays, where colocation and transit cross-connects dominate fixed costs.",
        "Origin offload value: every 1% improvement in global cache hit ratio saves approximately 100 Gbps in origin egress bandwidth.",
      ],
      multiRegion:
        "PoPs are distributed globally across multiple regions by default. Origins can also run multi-region deployments with geo-aware shield routing that directs European edges to European origin clusters. Cross-region cache fills traverse a dedicated private backbone to avoid public internet transit for inter-PoP synchronization. The control plane operates active-active across multiple core regions using CRDT-based configuration merging to ensure partition tolerance.",
    },
  },
  title: "Design a Content Delivery Network (CDN)",
  order: 17,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Start by asking your interviewer about static vs dynamic content, cache invalidation requirements, and geographic coverage. Origin shielding and TLS termination are almost always in scope.
          </p>
          <ul>
            <li>Cache and serve static content including images, videos, CSS, JavaScript, and web fonts from edge servers closest to the user.</li>
            <li>Route user requests to the optimal edge server with the lowest network latency.</li>
            <li>Fetch content from the upstream origin server on a cache miss when content is not cached locally at the edge.</li>
            <li>Support on-demand cache invalidation and purge operations across all edge locations.</li>
            <li>Terminate SSL/TLS encryption directly at the edge to minimize handshake latency.</li>
            <li>Provide real-time telemetry and analytics covering bandwidth usage, cache hit ratios, and regional latency.</li>
            <li>Support custom caching policies including TTL specifications, cache key customization, and query string filtering.</li>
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
          <p>
            Interviewers evaluate cache hit ratio and edge latency most heavily on this problem. Every design choice, including routing mechanisms, TTL tiers, and origin shield clustering, exists to keep origin load minimal and maintain p99 edge response latency under 50 milliseconds.
          </p>
          <ul>
            <li><strong>Low Latency</strong>: Serve content in under 50 ms from edge servers compared to 200+ ms from origin.</li>
            <li><strong>High Availability</strong>: Deliver 99.99% availability, because CDN outages degrade user experiences worldwide.</li>
            <li><strong>Massive Scale</strong>: Deliver 10 Tbps of peak aggregate egress bandwidth globally (with architecture headroom scaling to 100+ Tbps for future hyperscale scenarios).</li>
            <li><strong>Global Coverage</strong>: Deploy across 200+ Points of Presence (PoPs) worldwide.</li>
            <li><strong>Cache Efficiency</strong>: Maintain greater than 95% cache hit ratio for popular content.</li>
            <li><strong>Fault Tolerant</strong>: Mask individual edge server and PoP failures transparently from clients.</li>
            <li><strong>DDoS Resilient</strong>: Absorb volumetric attacks and Layer 7 floods directly at the edge.</li>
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
          <p>
            Run this math before sizing PoP storage, because traffic volume and average object sizes dictate the required edge server count and cache hit ratio targets. At our baseline 50M requests/sec and a 95% edge cache hit ratio, edge misses generate 2.5M requests/sec. Passing through an origin shield with a 90% hit ratio reduces origin load to just 250K requests/sec (0.5% of total traffic), whereas a degraded 90% edge hit ratio without a shield would subject the origin to 5M requests/sec.
          </p>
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
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              In the interview room, clarify cache invalidation requirements early. While TTL-only expiration is architecturally simpler, on-demand active purges necessitate a dedicated asynchronous control plane.
            </p>
          </div>
          <p>
            Walk your interviewer through the architecture following the user request path. DNS or Anycast directs users to their nearest edge PoP. On a cache hit, the edge node serves content immediately from local SSD storage or memory. On a cache miss, the PoP proxies through a regional origin shield cluster so that hundreds of PoPs do not overload the origin with duplicate fetches. Purge and warming requests flow asynchronously through a Kafka-backed control plane, guaranteeing that invalidation workflows never stall synchronous edge request handling.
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
            Walk through each layer of the architecture sequentially. Begin with client geo-routing, detail local edge caching mechanics, and examine the origin protection tier.
          </p>

          <section>
            <h3>DNS-Based Routing (GeoDNS)</h3>
            <p>
              GeoDNS offers an accessible routing mechanism, though you should explain its trade-offs before introducing Anycast.
            </p>
            <ul>
              <li>The user&apos;s recursive DNS resolver issues a query for <code>cdn.example.com</code>.</li>
              <li>The CDN&apos;s authoritative GeoDNS server maps the client resolver&apos;s IP address to a geographic region.</li>
              <li>The DNS server responds with the IP address of the closest, lowest-latency edge PoP.</li>
              <li><strong>Pros</strong>: Simple to deploy, widely supported across all client devices, and enables granular per-client traffic steering.</li>
              <li><strong>Cons</strong>: DNS resolver caching can delay failover by minutes, and resolver IP locations do not always match the actual user&apos;s location (though EDNS Client Subnet helps mitigate this).</li>
            </ul>
          </section>

          <section>
            <h3>Anycast Routing (Alternative and Complementary)</h3>
            <p>
              Anycast avoids DNS TTL-based failover delays by allowing multiple PoPs to announce the same IP address through BGP. Cloudflare relies primarily on Anycast, whereas AWS CloudFront combines Anycast with GeoDNS.
            </p>
            <ul>
              <li>Multiple global PoPs announce identical IP prefixes to neighboring Autonomous Systems using BGP.</li>
              <li>Internet routing automatically delivers user packets to the topologically closest PoP along the shortest AS path.</li>
              <li><strong>Pros</strong>: Anycast avoids DNS TTL-based failover delays, natively absorbs volumetric DDoS traffic across multiple PoPs, and automates network-level route withdrawal, though actual failover depends on health-check withdrawal and BGP route convergence (typically 30 to 60 seconds).</li>
              <li><strong>Cons</strong>: Provides less granular per-user traffic steering and remains subject to ISP routing policies and route flappings.</li>
              <li><strong>Real-world implementation</strong>: Cloudflare deploys Anycast globally, whereas AWS CloudFront combines Anycast with GeoDNS-based routing.</li>
            </ul>
          </section>

          <section>
            <h3>Edge Server (Cache Node)</h3>
            <p>
              Multi-tiered caching inside edge servers is what keeps read latency within the sub-50 millisecond SLO at global scale.
            </p>
            <ul>
              <li><strong>Reverse proxy</strong>: NGINX, Envoy, or custom software terminates TLS, inspects headers, and executes caching rules.</li>
              <li><strong>Multi-tier storage</strong>: High-speed RAM stores the hottest objects (64 GB per node), NVMe SSDs retain warm content (2 to 10 TB per node), and high-capacity HDDs retain colder assets (50+ TB).</li>
              <li><strong>Cache lookup path</strong>: The node hashes the cache key, checks memory first, falls back to SSD, checks HDD if configured, and declares a cache miss if absent.</li>
              <li><strong>Eviction policy</strong>: Least Recently Used (LRU) or TwoQ eviction discards cold entries when storage reaches high-water marks.</li>
              <li><strong>Consistent hashing</strong>: Consistent hashing within the PoP establishes a primary cache owner per key to prevent redundant caching across multiple local nodes. For extremely popular (hot) objects, the edge proxy can optionally replicate cached items across a small secondary set of nodes (such as 2 to 3 replicas) to alleviate single-node CPU and network concurrency bottlenecks.</li>
            </ul>
          </section>

          <section>
            <h3>Origin Shield (Mid-Tier Cache)</h3>
            <p>
              An origin shield serves as an intermediate regional caching layer that protects upstream origin clusters from concurrent cache miss waves.
            </p>
            <ul>
              <li><strong>Problem</strong>: Without a shield, 200+ edge PoPs that miss on the same object would simultaneously hit the origin with 200+ redundant requests.</li>
              <li><strong>Mechanism</strong>: Regional shields sit between edge PoPs and origin data centers, aggregating misses across all local PoPs in that continental zone.</li>
              <li><strong>Impact</strong>: Regional shields aggregate traffic across hundreds of edge PoPs, ensuring the origin interfaces with a small set of continental shield aggregates rather than 200+ independent edge sources. Concurrent duplicate fetches are collapsed, and with a 90% shield hit ratio, actual origin traffic drops from 2.5M edge misses/sec down to 250K origin requests/sec (a 90% reduction in origin load).</li>
              <li><strong>Deployment footprint</strong>: Strategically placed across 3 to 5 continental regions including US-East, US-West, Europe, and Asia-Pacific.</li>
            </ul>
          </section>

          <section>
            <h3>Cache Key Configuration</h3>
            <p>
              Cache key design directly governs the cache hit ratio. Inefficient key schemas fragment cached objects and turn the CDN into an expensive pass-through proxy. Crucially, personalized and authenticated responses must default to <code>Cache-Control: private, no-store</code>. Raw session tokens, Authorization headers, or user cookies must never be incorporated into cache keys by default, as doing so destroys cache hit ratios and introduces severe cross-user data leak risks. If authenticated responses are explicitly cacheable, the edge should segment cache keys only on coarse, non-sensitive operational dimensions such as user role (<code>X-User-Role</code>) or subscription tier (<code>X-User-Tier</code>).
            </p>
            <CodeBlock language="http" code={cacheKeyConfig} />
          </section>

          <section>
            <h3>Cache Control Headers</h3>
            <p>
              HTTP Cache-Control and Vary headers instruct edge proxies how to cache, revalidate, and serve stored representations.
            </p>
            <CodeBlock language="http" code={cacheControlHeaders} />
          </section>

          <section>
            <h3>Control Plane: Purge and Warm (Kafka)</h3>
            <p>
              Cache invalidation and pre-warming operate as asynchronous control plane workflows so that they never block edge request handling. The Purge API accepts an exact URL, surrogate key, or pattern, publishes the task to the <code>cache-purge</code> topic, and each PoP consumer group deletes matching local cache keys.
            </p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
          <p>
            While CDNs primarily operate as HTTP caching proxies, the control plane exposes RESTful endpoints for cache invalidation, proactive warming, and operational telemetry.
          </p>

          <section>
            <h3>Control Plane Type Definitions</h3>
            <p>TypeScript domain signatures defining cache purge requests, warming targets, and regional telemetry metrics:</p>
            <CodeBlock language="typescript" code={clientApiInterface} />
          </section>

          <section>
            <h3>Cache Purge Endpoint</h3>
            <p>Dispatches asynchronous purge tasks by exact URL (p99 SLA under 30 seconds globally), glob pattern, or surrogate key tag (target under 5 seconds regionally). The returned <code>estimated_completion</code> communicates an operational p99 SLA estimate rather than a deterministic completion guarantee, while local edge servers evict matching keys in under 1 second once the message arrives at the PoP:</p>
            <CodeBlock language="http" code={cachePurgeHttp} />
          </section>

          <section>
            <h3>Cache Warm Endpoint</h3>
            <p>Proactively populates regional edge caches ahead of high-traffic software releases or media launches:</p>
            <CodeBlock language="http" code={cacheWarmHttp} />
          </section>

          <section>
            <h3>Get Telemetry Analytics Endpoint</h3>
            <p>Retrieves aggregate request volumes, cache hit ratios, bandwidth consumption, and latency percentiles by region (the 50,000,000 <code>total_requests</code> illustrates a representative multi-hour reporting period aggregate, distinct from our 50M requests/sec instantaneous global capacity baseline):</p>
            <CodeBlock language="http" code={analyticsHttp} />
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
          <p>
            The CDN data model emphasizes localized in-memory cache indexing, serialized file metadata on SSD, authoritative DNS routing state, and event schemas for asynchronous control operations.
          </p>

          <section>
            <h3>Edge Server Cache Entry</h3>
            <p>Edge nodes persist object metadata alongside cached file bodies in NVMe SSD storage or RAM:</p>
            <CodeBlock language="yaml" code={cacheEntryYaml} />
          </section>

          <section>
            <h3>DNS Routing Table</h3>
            <p>GeoDNS authoritative nameservers maintain dynamic routing tables mapping geographical regions to healthy PoP VIPs:</p>
            <CodeBlock language="text" code={dnsRoutingTable} />
          </section>

          <section>
            <h3>Purge and Invalidation Event Schemas</h3>
            <p>Control plane events published to Kafka coordinate invalidation, pre-warming, and telemetry logging across all PoPs:</p>
            <CodeBlock language="json" code={purgeEventJson} />
            <p className="mt-3">Pre-warming jobs follow a similar asynchronous event envelope:</p>
            <CodeBlock language="json" code={warmEventJson} />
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
          <p>
            A global CDN must gracefully handle origin server outages, cache stampedes during coordinated TTL expirations, regional fiber cuts, and targeted volumetric DDoS attacks without degrading user availability.
          </p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftRows}
          />

          <section>
            <h3>Cache Stampede and Thundering Herd Mitigation</h3>
            <p>
              When a highly popular cached object expires, hundreds or thousands of concurrent incoming requests can trigger simultaneous upstream origin fetches, threatening to take down backend origin servers. The CDN employs three complementary defenses to protect origin infrastructure:
            </p>
            <ul>
              <li>
                <strong>Request coalescing (singleflight)</strong>: When a cache miss occurs for a key, the edge proxy or origin shield locks that key so only the first request dispatches an upstream origin fetch. All subsequent concurrent requests wait on that in-flight network socket and are satisfied by the single upstream response once it returns.
              </li>
              <li>
                <strong>Stale-while-revalidate</strong>: Edge servers immediately serve the expired cached representation to users with zero added latency while asynchronously dispatching a background thread to fetch the refreshed object from origin.
              </li>
              <li>
                <strong>Jittered TTL</strong>: The origin or edge proxy adds a pseudo-random jitter of plus or minus 10% to the base TTL value, ensuring that cached representations across 200+ PoPs expire at staggered intervals rather than all at once.
              </li>
            </ul>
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
          <p>
            Advanced CDN implementations address modern transport protocols (HTTP/3 with QUIC, persistent origin connection reuse, and 103 Early Hints), ingestion strategies, multi-vendor redundancy, edge compute runtimes, TLS termination nuances, and dynamic asset optimization.
          </p>

          <section>
            <h3>Push vs Pull CDN</h3>
            <p>
              In a <strong>Pull CDN</strong>, edge servers do not cache content until a user requests it. On that initial cache miss, the edge node fetches the asset from origin, stores it locally, and serves subsequent requests directly from cache. This pattern is ideal for dynamic websites, rapidly evolving user-generated content, and sites with broad, unpredictable catalogs.
            </p>
            <p>
              In contrast, a <strong>Push CDN</strong> requires the origin server or deployment pipeline to upload assets directly to edge locations before any user requests arrive. This approach eliminates cold-miss latencies entirely, making it best suited for predictable, high-profile assets such as major software release binaries, operating system updates, and scheduled video-on-demand releases.
            </p>
          </section>

          <section>
            <h3>Multi-CDN Strategy</h3>
            <ul>
              <li><strong>Provider diversification</strong>: Organizations combine multiple edge providers such as Akamai, CloudFront, and Fastly to prevent vendor lock-in and avoid single-vendor global outages.</li>
              <li><strong>Regional optimization and cost leverage</strong>: Traffic is routed to specific providers based on regional peering advantages, such as one vendor excelling across Latin America and another in East Asia, while enabling competitive commercial rate negotiation.</li>
              <li><strong>Real-time synthetic switching</strong>: A client-side SDK or external DNS traffic director continuously samples latency and packet loss to steer traffic dynamically to the fastest available CDN network for each user.</li>
            </ul>
          </section>

          <section>
            <h3>Edge Computing</h3>
            <ul>
              <li><strong>Runtime execution at the edge</strong>: Serverless execution environments like Cloudflare Workers and AWS Lambda@Edge execute lightweight JavaScript or WebAssembly logic directly within PoP facilities.</li>
              <li><strong>Primary use cases</strong>: Edge runtimes evaluate JWT authentication tokens, rewrite request headers, run split A/B tests, and perform dynamic geo-targeted content personalization.</li>
              <li><strong>Origin round-trip reduction</strong>: Handling computation at edge servers eliminates origin round-trips for request verification, reducing response latency from hundreds of milliseconds to under 10 milliseconds.</li>
            </ul>
          </section>

          <section>
            <h3>TLS at Edge</h3>
            <ul>
              <li><strong>Edge TLS termination</strong>: Cryptographic handshakes terminate at the nearest edge server, slashing connection establishment times for distant international users from multiple origin round-trips down to a single local RTT.</li>
              <li><strong>Automated certificate management</strong>: The edge control plane provisions and renews TLS certificates automatically through ACME protocols like Let&apos;s Encrypt while allowing enterprise customers to upload custom certificates.</li>
              <li><strong>Tiered upstream connections</strong>: Edge servers maintain persistent, pre-warmed HTTPS connection pools back to the origin, amortizing TLS handshake and TCP slow-start overhead across thousands of user requests.</li>
            </ul>
          </section>

          <section>
            <h3>Image Optimization at Edge</h3>
            <ul>
              <li><strong>Automatic format negotiation</strong>: The edge proxy inspects client <code>Accept</code> headers to convert legacy JPEG or PNG images into modern WebP or AVIF formats on the fly.</li>
              <li><strong>Responsive resizing</strong>: Images are resized and cropped dynamically based on client viewport dimensions specified in query parameters or Client Hints headers.</li>
              <li><strong>Adaptive quality compression</strong>: Dynamic compression algorithms adjust image bitrate based on client network conditions, reducing total bandwidth consumption by 30% to 50% without visible quality loss.</li>
            </ul>
          </section>

          <section>
            <h3>Monitoring and Telemetry</h3>
            <ul>
              <li><strong>Real-time PoP telemetry</strong>: Operations dashboards track aggregate requests per second, egress bandwidth, cache hit ratio, and HTTP status code distributions across every PoP.</li>
              <li><strong>Automated threshold alerts</strong>: Automated alerts trigger when global cache hit ratio drops below 80%, origin 5xx error rates exceed 5%, or p99 edge response latency exceeds 100 milliseconds.</li>
              <li><strong>Synthetic health probes</strong>: Edge clusters dispatch synthetic HTTP health checks to origin endpoints every 5 to 10 seconds to detect regional network routing degradations immediately.</li>
            </ul>
          </section>

          <section>
            <h3>Origin Shield Worked Capacity Calculation</h3>
            <p>
              Consider a representative sub-scale cohort handling 10 million requests per second (which scales linearly to our 50M requests/sec baseline). With a 95% edge cache hit ratio, 500,000 cache misses per second leave the edge tier and reach the regional origin shield (scaling to 2.5M/sec at full 50M scale). With a 90% shield hit ratio, upstream origin servers receive only 50,000 requests per second (scaling to 250K requests/sec at 50M baseline), which represents a highly manageable 0.5% origin load. Without an origin shield layer, the full miss volume (500K/sec cohort, 2.5M/sec baseline) would hit the origin directly, overwhelming a standard object storage bucket or web cluster. Consistent hashing maps identical URLs to the exact same shield node, ensuring that subsequent misses for the same URL route to that responsible node where they either hit the already cached object or join the existing in-flight singleflight request if the first fetch has not completed, collapsing concurrent in-flight misses into a single origin fetch.
            </p>
          </section>

          <section>
            <h3>Related Problems and Core Concepts</h3>
            <p>
              Media distribution and adaptive bitrate streaming connect directly to{" "}
              <Link prefetch={false} href="/system-design/problems/15-video-streaming-platform" className="content-internal-link">
                Video Streaming Platform
              </Link>.
              Reverse proxying, connection pooling, and SSL termination patterns align with{" "}
              <Link prefetch={false} href="/system-design/core-concepts/15-proxy-and-reverse-proxy-patterns" className="content-internal-link">
                Proxy and Reverse Proxy Patterns
              </Link>.
              To deepen your architectural foundation, review{" "}
              <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">
                CDN and Edge Delivery
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">
                Consistent Hashing
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">
                Caching Patterns and Invalidation
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/14-load-balancing-algorithms" className="content-internal-link">
                Load Balancing Algorithms
              </Link>, and{" "}
              <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">
                System Design Interview Patterns
              </Link>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">
                  Skip arch50 and arch75 depth unless interviewing for a staff-level role.
                </p>
                <ul className="minute-cut-list">
                  <li>Functional and non-functional requirements with traffic profiling (3 min)</li>
                  <li>GeoDNS vs Anycast routing trade-offs (6 min)</li>
                  <li>Cache key design, Vary headers, and TTL strategies (7 min)</li>
                  <li>Origin shield architecture for cache miss collapse (5 min)</li>
                  <li>Active purge API vs TTL-only invalidation (4 min)</li>
                </ul>
              </li>
              <li>Start with the read-heavy traffic profile to establish why origin offload is the primary engineering objective, referencing <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">System Design Interview Patterns</Link> to structure the cache hierarchy discussion.</li>
              <li>Explain DNS-based GeoDNS vs Anycast routing to the nearest PoP, contrasting how DNS TTL caching delays failover during origin outages against BGP route convergence.</li>
              <li>Walk through cache key design encompassing URLs, Vary headers, and query string stripping policies, including negative caching rules for HTTP 404 responses.</li>
              <li>Detail cache invalidation strategies across TTL expiration, active purge APIs with pub/sub fan-out, and content-addressed immutable URLs for static assets.</li>
              <li>Explain how an origin shield leverages <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent Hashing</Link> and singleflight request coalescing to collapse thundering herds during cache miss storms.</li>
              <li>Address common interview pitfalls such as caching personalized user HTML at the edge, clarifying how to use Vary headers, edge-side includes, or dynamic edge compute to prevent cross-tenant data leaks.</li>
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
          <p>
            Your interviewer will evaluate your judgment on routing trade-offs and invalidation mechanics. Contrast push vs pull caching paradigms and defend your architectural recommendations for global asset distribution.
          </p>

          <section>
            <h3>Detailed Cache Miss Flow from Edge to Shield to Origin</h3>
            <p>
              A cold cache miss incurs approximately 106 milliseconds of total latency across the tiered lookup path. This includes 0 ms for established DNS and TLS, 6 ms for local edge L1 memory, L2 SSD, and L3 storage checks, 0.1 ms for consistent hash node computation, 15 ms to reach the regional origin shield, 80 ms for origin round-trip retrieval, and 5 ms for local SSD backfill. In contrast, subsequent requests result in immediate cache hits served in approximately 5 ms from RAM or 6 ms from local SSD. This creates a 20x latency difference between a hit and a miss, illustrating why maintaining a global cache hit ratio above 95% is the single most critical CDN performance metric.
            </p>
          </section>

          <section>
            <h3>TLS 1.3 Handshake at Edge (Why Edge Termination Matters)</h3>
            <p>
              Without a CDN, establishing a TLS handshake directly with an origin located 200 milliseconds away requires two round trips, totaling 400 ms before the client receives the first byte. Terminating TLS at an edge PoP with a 5 ms round-trip time completes the standard TLS 1.3 handshake in just 10 ms for cached assets, dropping to 5 ms when utilizing TLS 1.3 zero round-trip time (0-RTT) connection resumption. Reducing connection setup from 400 ms down to 5 ms yields an 80x acceleration in transport security negotiation. In addition, enabling Online Certificate Status Protocol (OCSP) stapling at the edge relieves clients from performing separate OCSP revocation lookups, eliminating yet another network round trip.
            </p>
          </section>

          <section>
            <h3>Consistent Hashing Within a PoP</h3>
            <p>
              In a PoP housing 100 edge servers, naive independent caching would cause identical URLs to be duplicated across all 100 nodes, wasting up to 100x the available storage capacity. Implementing <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent Hashing</Link> maps each asset URL to a specific server using a virtual-node hash ring. In the baseline design, each key resolves to exactly one primary cache owner within the facility. For viral or ultra-hot objects, the cluster can optionally replicate the key across a small secondary set of nodes (such as 2 or 3 replicas) to fan out read concurrency without forfeiting storage efficiency. If an individual node fails, only approximately 1/N of the cached keys require re-caching on adjacent ring nodes rather than triggering a full PoP invalidation.
            </p>
            <AsciiDiagram diagram={hashRingAscii} />
          </section>

          <section>
            <h3>Cache Invalidation Propagation Flow</h3>
            <p>
              When an administrator or automated webhook triggers an invalidation, the Purge Service validates the request and publishes an event to the <code>cache-purge</code> Kafka topic. Purge consumer daemons in each global PoP ingest the message from their respective partition and fan out the deletion command across all local edge servers, which purge matching cache keys from memory and disk. Global purge propagation achieves a p99 under 30 seconds for exact URLs and under 5 seconds for regional tag or pattern sweeps. Once an invalidation message arrives at a local PoP consumer daemon, local edge server eviction executes in under 1 second across memory and disk indexes. PoPs optimize pattern matching using a prefix-tree trie index over cached URLs to execute wildcard purges in O(prefix_len) time, while surrogate tags enable instantaneous O(1) tag-indexed invalidations.
            </p>
          </section>

          <section>
            <h3>Cache Warming vs On-Demand Pull</h3>
            <p>
              Under default on-demand pull caching, the first incoming user request triggers a cold miss that fetches content from origin. While this avoids wasting cache capacity on unrequested files, the initial user in each PoP experiences higher latency. Conversely, proactive cache warming pushes content to edge servers ahead of time, ensuring zero cold-start latency for end users at the cost of consuming valuable edge SSD space if the content fails to achieve expected viewership. Production systems favor a hybrid architecture that relies on on-demand pull caching as the general default while selectively pre-warming high-impact assets like major software updates and anticipated video releases.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
