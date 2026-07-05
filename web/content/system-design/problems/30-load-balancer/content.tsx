import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, gslbDiagram, connTable } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Requests / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "1M" },
  { metric: "Concurrent connections", calculation: "Given", value: "10M" },
  { metric: "Backend servers", calculation: "Given", value: "1,000" },
  { metric: "Bandwidth", calculation: "Given", value: "100 Gbps" },
  { metric: "Health check interval", calculation: "Given", value: "5 seconds" },
  { metric: "Health checks / sec", calculation: "1,000 servers ÷ 5s interval", value: "200" },
];

const l4NatExample = `Client → LB (VIP: 10.0.0.1:80) → LB rewrites dst IP to backend (10.0.1.5:8080)
Backend → LB → LB rewrites src IP back to VIP → Client

Client sees: 10.0.0.1 (doesn't know about backend)`;

const dsrExample = `Client → LB → LB forwards packet to backend (only changes MAC, not IP)
Backend → responds DIRECTLY to client (bypasses LB on return path!)

Advantage: LB only handles inbound traffic → 10x more throughput
           (outbound is much larger than inbound for web traffic)`;

const l7Routing = `Rule 1: /api/v1/users/*    → User Service (servers 1-5)
Rule 2: /api/v1/orders/*   → Order Service (servers 6-10)
Rule 3: /static/*          → CDN / Static Server
Rule 4: /admin/*           → Admin Service (servers 11-12)
Default:                    → Frontend Service`;

const weightedRR = `Weights: S1=3, S2=1, S3=2
Sequence: S1, S1, S1, S2, S3, S3, S1, S1, S1, S2, S3, S3, ...`;

const leastConn = `Server 1: 150 connections, weight 3 → effective = 50
Server 2: 80 connections, weight 1 → effective = 80
Server 3: 90 connections, weight 2 → effective = 45  ← route here`;

const healthCheck = `Every 5 seconds:
  For each backend server:
    Send HTTP GET /health
    If response 200 within 2 seconds → healthy
    If 3 consecutive failures → mark UNHEALTHY → stop routing
    If 2 consecutive successes after unhealthy → mark HEALTHY → resume routing`;

const vrrpDiagram = `LB 1 (Active)  ←── VRRP heartbeat ──→  LB 2 (Passive)
     │                                       │
  VIP: 10.0.0.1                        VIP: (standby)
  
If LB 1 fails:
  LB 2 detects missed heartbeat (< 3 seconds)
  LB 2 takes over VIP: 10.0.0.1
  Clients see no interruption (same IP)`;

const crashTimeline = `Timeline:
  T=0:  Server 3 crashes
  T=0:  In-flight requests to Server 3 fail → LB retries on Server 1 or 2
  T=5:  Active health check fails (1st attempt)
  T=10: Active health check fails (2nd attempt)
  T=15: Active health check fails (3rd attempt) → Server 3 marked UNHEALTHY
  T=15: All new traffic routed to Server 1 and 2 only
  
  Passive health check would detect it faster:
  T=0-2: > 50% of requests to Server 3 return errors → circuit-break → immediate UNHEALTHY`;

const backendMgmtApi = `POST /api/v1/backends
{
  "address": "10.0.1.5:8080",
  "weight": 3,
  "max_connections": 1000,
  "health_check": {
    "path": "/health",
    "interval_sec": 5,
    "timeout_sec": 2,
    "unhealthy_threshold": 3,
    "healthy_threshold": 2
  }
}

DELETE /api/v1/backends/{backend_id}?drain_timeout=30

GET /api/v1/backends
Response: 200 OK
{
  "backends": [
    {
      "address": "10.0.1.5:8080",
      "status": "healthy",
      "active_connections": 150,
      "weight": 3,
      "requests_total": 1500000,
      "avg_response_time_ms": 45
    }
  ]
}`;

const lbConfigApi = `PUT /api/v1/config
{
  "algorithm": "least_connections",
  "sticky_sessions": {
    "enabled": true,
    "cookie_name": "SERVERID",
    "ttl_seconds": 3600
  },
  "ssl": {
    "certificate": "...",
    "key": "..."
  },
  "routing_rules": [
    {"path": "/api/*", "backend_pool": "api-servers"},
    {"path": "/static/*", "backend_pool": "static-servers"}
  ]
}`;

const backendPool = `BackendPool:
  pool_name: "api-servers"
  algorithm: LEAST_CONNECTIONS
  backends:
    - {address: "10.0.1.5:8080", weight: 3, status: HEALTHY, connections: 150}
    - {address: "10.0.1.6:8080", weight: 3, status: HEALTHY, connections: 142}
    - {address: "10.0.1.7:8080", weight: 2, status: UNHEALTHY, connections: 0}

RoutingRules:
  - {pattern: "/api/v1/users/*", pool: "user-service"}
  - {pattern: "/api/v1/orders/*", pool: "order-service"}
  - {default: "frontend-service"}`;

const stickyStore = `Cookie: SERVERID=10.0.1.5_8080; Path=/; Max-Age=3600

Or in Redis (for LB cluster):
  Key:    sticky:{client_id_hash}
  Value:  "10.0.1.5:8080"
  TTL:    3600`;

const ftTableRows = [
  { concern: "LB failure", solution: "Active-passive pair with VRRP/Keepalived; failover < 3 seconds" },
  { concern: "Backend failure", solution: "Health check detects → removed from pool; traffic redistributed" },
  { concern: "Connection table loss", solution: "L4 NAT: connections drop on LB failover (clients reconnect). DSR: unaffected (return path doesn't go through LB)" },
  { concern: "Thundering herd on server recovery", solution: "Slow start: gradually increase traffic to recovered server (start at 10%, ramp to 100% over 30 seconds)" },
  { concern: "LB overloaded", solution: "DNS-based multi-LB, Anycast, or hardware LB for extreme scale" },
];

const lbComparisonRows = [
  { solution: "HAProxy", type: "Software", layer: "L4/L7", scale: "Millions of conns", useCase: "General purpose" },
  { solution: "NGINX", type: "Software", layer: "L7", scale: "100K+ req/s", useCase: "Web, reverse proxy" },
  { solution: "Envoy", type: "Software", layer: "L4/L7", scale: "Service mesh", useCase: "Microservices" },
  { solution: "AWS ALB", type: "Managed", layer: "L7", scale: "Auto-scales", useCase: "Cloud-native HTTP" },
  { solution: "AWS NLB", type: "Managed", layer: "L4", scale: "Millions of conns", useCase: "TCP/UDP, ultra-low latency" },
  { solution: "F5 BIG-IP", type: "Hardware", layer: "L4/L7", scale: "100 Gbps+", useCase: "Enterprise, legacy" },
  { solution: "Maglev", type: "Software (Google)", layer: "L3/L4", scale: "Millions of pps", useCase: "Google's internal LB" },
];

const l4Walkthrough = `L4 Load Balancer (NAT mode) — what happens to each packet:

  Client sends:
    SRC: 198.51.100.5:4321  DST: 10.0.0.1:80 (VIP)
    
  LB receives, selects Server 2 (10.0.1.6:8080):
    Rewrites DST: 10.0.0.1:80 → 10.0.1.6:8080
    Stores mapping in connection table:
      {198.51.100.5:4321} → {10.0.1.6:8080}
    Forwards packet:
    SRC: 198.51.100.5:4321  DST: 10.0.1.6:8080
    
  Server 2 responds:
    SRC: 10.0.1.6:8080  DST: 198.51.100.5:4321
    
  LB receives, looks up connection table:
    Rewrites SRC: 10.0.1.6:8080 → 10.0.0.1:80
    Forwards to client:
    SRC: 10.0.0.1:80  DST: 198.51.100.5:4321
    
  Client sees response from 10.0.0.1:80 (VIP) → transparent
  
  Cost: 2 rewrites per packet (DNAT inbound, SNAT outbound)
  Throughput: kernel-level NAT → millions of packets/sec
  Limitation: LB sees ALL traffic (both directions) → bottleneck for 
              bandwidth-heavy responses (e.g., video streaming)`;

const dsrWalkthrough = `L4 Load Balancer (DSR mode) — bypasses LB on return:

  Client sends:
    SRC: 198.51.100.5:4321  DST: 10.0.0.1:80 (VIP)
    
  LB receives, selects Server 2:
    Changes L2 header (MAC address) to Server 2's MAC
    Does NOT rewrite IP addresses
    Packet arrives at Server 2 with DST still = 10.0.0.1 (VIP)
    (Server 2 must have VIP configured on loopback interface)
    
  Server 2 responds DIRECTLY to client:
    SRC: 10.0.0.1:80 (VIP)  DST: 198.51.100.5:4321
    (Response goes straight to client, NOT through LB)
    
  Advantage: LB only handles inbound traffic
    For web traffic: request = 1 KB, response = 100 KB
    LB handles 1% of total traffic → 100x more capacity than NAT mode
    
  Requirement: LB and backends must be in same L2 network (same VLAN)
    DSR doesn't work across subnets (L2 rewrite only)`;

const l7Walkthrough = `L7 Load Balancer — full HTTP inspection:

  Client sends:
    TLS ClientHello → LB terminates TLS → decrypts HTTP
    LB reads: GET /api/v1/users/123  Host: api.example.com
    
  LB routing decision:
    Path matches "/api/v1/users/*" → backend pool "user-service"
    Algorithm: least connections → Server 3 (fewest active)
    
  LB opens NEW TCP connection to Server 3:
    SRC: LB_internal_IP  DST: 10.0.1.7:8080
    Sends proxied HTTP request (adds X-Forwarded-For header)
    
  Server 3 responds → LB receives → re-encrypts → sends to client
  
  Cost: full TCP termination + TLS + HTTP parse on EVERY request
  Throughput: ~100K req/sec per LB instance (vs millions for L4)
  Advantage: content-based routing, caching, compression, WAF`;

const connTableScaling = `Problem: L4 NAT LB maintains a connection table entry for EVERY active connection
  10M concurrent connections × 128 bytes per entry = 1.28 GB
  
  Connection table operations:
    Insert: O(1) hash table insert per new connection
    Lookup: O(1) per packet (hash by 5-tuple: src_ip, dst_ip, src_port, dst_port, proto)
    Delete: O(1) on connection close or timeout
    
  Memory pressure:
    10M entries fits in RAM easily
    But: hash table with 10M entries → cache misses for random access
    At 1M packets/sec → 1M hash lookups/sec → CPU cache thrashing
    
  Solution: Kernel bypass (DPDK, XDP)
    Bypass the kernel network stack entirely
    Process packets in user space with poll-mode drivers
    Pre-allocate connection table in huge pages (no TLB misses)
    Pin to dedicated CPU cores (no context switches)
    Result: 10M+ packets/sec on commodity hardware

  Connection timeout:
    TCP established: 300 seconds (default)
    TCP time_wait: 120 seconds
    UDP: 30 seconds
    Aggressive timeouts free table entries faster but may drop slow clients

  Connection table failover:
    Active LB syncs connection table to standby via multicast
    On failover: standby has ~99% of connections → most clients unaffected
    Missing entries: those connections reset → client reconnects
    For DSR: no connection table needed on return path → cleaner failover`;

const maglevHashing = `Problem with standard consistent hashing for LB:
  Server S3 has hash position right after a large gap on the ring
  → S3 gets 40% of traffic while S1 and S2 get 30% each
  Virtual nodes help but don't guarantee bounds

Google's Maglev hashing:
  Build a lookup table of size M (prime, e.g., 65537)
  Each backend gets a "preference list" of table positions:
    preference[i] = (offset + i × skip) mod M
    offset = hash1(backend_name) mod M
    skip = hash2(backend_name) mod (M-1) + 1
    
  Fill the table round-robin by preference:
    Entry 0: Backend A (A's first preference is position 0)
    Entry 1: Backend B (B's first preference is position 1)
    Entry 2: Backend C (C's first preference is position 2)
    ...continue until all M entries filled
    
  Lookup: table[hash(5-tuple) mod M] → backend
  
  Properties:
    Disruption: adding/removing 1 of N backends moves only ~1/N of entries
    Uniformity: each backend gets exactly M/N ± 1 entries (near-perfect balance)
    Speed: single array lookup → O(1) per packet (cache-friendly)
    
  Why it's better than ring-based consistent hashing:
    Ring: 100-200 virtual nodes needed for reasonable balance → memory
    Maglev: one 65K-entry table → 512 KB → fits in L2 cache
    Ring: O(log N) binary search for closest node
    Maglev: O(1) array lookup

Bounded loads addition:
  Hard limit: no server gets more than (1 + ε) × average load
  ε = 0.25 → max 25% over average
  
  If selected server exceeds bound:
    Walk to next server in the table
    Repeat until finding one below bound
    
  Provides: strict load balancing guarantee + consistent hashing benefits
  Used by: Google (Maglev), Envoy (ring_hash with overprovisioning_factor)`;

const defenseInDepth = `Layer 1: Active-Passive (VRRP/Keepalived)
  Two LB instances share a VIP
  Active handles all traffic
  Passive monitors Active via heartbeat (every 1 second)
  Active dies → Passive claims VIP via gratuitous ARP (< 3 seconds)
  ✓ Simple, proven
  ✗ Passive wastes resources (idle), 50% hardware utilization
  ✗ Failover gap: 1-3 seconds of dropped connections

Layer 2: Active-Active (DNS round-robin)
  DNS returns multiple LB IPs: [10.0.0.1, 10.0.0.2]
  Both LBs handle traffic simultaneously
  If one fails → DNS health check removes it
  ✓ 100% hardware utilization
  ✗ DNS TTL means clients cache stale IP → traffic to dead LB for TTL duration
  ✗ Uneven distribution (DNS round-robin is not load-aware)

Layer 3: Anycast (BGP)
  Both LBs advertise the SAME IP via BGP
  Network routes packets to the NEAREST LB (by BGP path)
  If one LB fails → BGP withdraws route → traffic converges to other LB
  ✓ Automatic, network-level failover (< 30 seconds)
  ✓ Natural geographic load distribution
  ✗ BGP convergence can take 10-30 seconds
  ✗ Requires BGP-capable network infrastructure
  Used by: Cloudflare, Google, AWS NLB

Layer 4: Distributed LB (no single LB)
  Service mesh: every service has a sidecar proxy (Envoy)
  Each sidecar does its own load balancing (client-side LB)
  No centralized LB → no SPOF
  ✓ Eliminates LB as bottleneck entirely
  ✗ Every service needs sidecar → operational complexity
  ✗ Sidecar resource overhead (CPU/memory per pod)
  Used by: Kubernetes with Istio/Linkerd`;

const tlsTermination = `Client ──── HTTPS (encrypted) ──── LB ──── HTTP (unencrypted) ──── Backend

Benefits:
- Backend servers don't need to handle TLS (CPU savings)
- Centralized certificate management
- LB can inspect HTTP headers for L7 routing`;

const serviceMesh = `Service A → Sidecar Proxy (Envoy) → Service B's Sidecar Proxy → Service B

Each service has a sidecar proxy that handles:
- Load balancing (client-side)
- Service discovery
- Circuit breaking
- Retry/timeout
- mTLS (mutual TLS)
- Observability`;



const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "30-load-balancer",
      stars: 3,
  category: "infrastructure",
  difficulty: "easy",
  companies: ["Google","AWS","Microsoft","Netflix","Cloudflare"],
  relatedConcepts: ["14-load-balancing-algorithms","15-proxy-and-reverse-proxy-patterns","05-consistent-hashing","32-api-contract-and-integration-design"],
  seniorDepth: {
  "slug": "30-load-balancer",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Classic infra question — distinguish L4 vs L7 clearly, explain consistent hashing for stateful backends, health check design, connection draining, and when sticky sessions help vs hurt.",
    "arch50": "Add GSLB/DNS routing, TLS termination, weighted routing for canaries, and failure detection timing math.",
    "arch75": "Staff: discuss anycast vs DNS GSLB, SYN flood handling, and load balancer as bottleneck at 1M+ conn/sec."
  },
  "preamble": {
    "prompt": "Design a load balancer that distributes incoming traffic across a pool of backend servers. Support health checking, graceful connection draining during deploys, session affinity where needed, and both Layer 4 (TCP) and Layer 7 (HTTP) routing modes.",
    "clarifyingQuestions": [
      {
        "question": "L4 or L7 — or both?",
        "why": "L4 for raw throughput (gaming, DB proxy); L7 for path-based routing, TLS, HTTP/2."
      },
      {
        "question": "Are backends stateful or stateless?",
        "why": "Stateful requires sticky sessions or consistent hashing; stateless allows any algorithm."
      },
      {
        "question": "What's the connection rate and bandwidth?",
        "why": "1M conn/sec drives kernel bypass (DPDK) vs software LB; bandwidth drives NIC sizing."
      },
      {
        "question": "Single region or global traffic?",
        "why": "GSLB (GeoDNS/anycast) needed for multi-region; single region is simpler."
      }
    ],
    "inScope": [
      "L4 vs L7 load balancing",
      "Consistent hashing for session affinity",
      "Health checks (active/passive)",
      "Connection draining for zero-downtime deploys",
      "Sticky sessions (cookie-based and IP hash)",
      "Global Server Load Balancing (GSLB)"
    ],
    "outOfScope": [
      "Building custom hardware LB ASIC",
      "Full service mesh (Istio) — mention as L7 evolution",
      "DDoS mitigation at edge (WAF/CDN layer)"
    ],
    "assumptions": [
      "100K requests/sec peak, 500K concurrent connections",
      "Mixed stateless API (90%) and stateful WebSocket (10%)",
      "Backend pool: 50-500 instances with autoscaling",
      "99.99% LB availability (LB failure = total outage)"
    ]
  },
  "probes": [
    {
      "question": "L4 vs L7 — when do you use each?",
      "answer": "L4 (Transport): operates on IP + port. No protocol awareness — forwards TCP/UDP packets. Pros: ultra-low latency (~10μs), high throughput (millions conn/sec), protocol-agnostic. Use for: database proxy, gaming UDP, internal service mesh data plane. L7 (Application): terminates HTTP, inspects headers/path/cookies. Pros: path-based routing (/api → service A, /web → service B), TLS termination, request rewriting, WAF integration. Cons: higher latency (~100μs), CPU for parsing. Use for: public API gateway, microservice routing. Hybrid: L4 LB (NLB) → L7 LB (ALB) → backends is common AWS pattern.",
      "level": "senior"
    },
    {
      "question": "How does consistent hashing work for load balancing?",
      "answer": "Map backends and request keys (client IP, session ID, or hash of cookie) to a hash ring. Request routed to first backend clockwise from key hash. Backend add/remove remaps only ~1/N requests — critical for cache-heavy backends (avoids full cache invalidation on scale-out). Use 150 virtual nodes per backend for even distribution. Alternative: maglev hashing (Google) — faster lookup, better balance. Compare with round-robin (stateless, no affinity) and least-connections (dynamic load, no affinity). Consistent hash when: backend local cache benefits from key affinity (connection pools, session state).",
      "level": "senior"
    },
    {
      "question": "Design health checks — what makes a good one?",
      "answer": "Active: LB sends HTTP GET /health every 5-10s. Mark unhealthy after 3 consecutive failures (15-30s to detect). Mark healthy after 2 consecutive successes (avoid flapping). Health endpoint must be cheap (no DB call ideally — or lightweight DB ping). Separate from readiness: /health = process alive; /ready = can serve traffic (DB connected). Passive: LB monitors actual request error rate — if backend returns 5xx on 50% of requests, drain it. Timing math: with 5s interval and 3 failures, worst-case 15s to detect dead backend — during which ~15s × RPS/backend requests hit dead node. Mitigation: faster interval (2s) for critical services, or outlier detection (Envoy).",
      "level": "senior"
    },
    {
      "question": "How does connection draining work during a deploy?",
      "answer": "Goal: zero dropped connections during backend replacement. Process: (1) Mark backend as 'draining' — LB stops sending NEW connections but keeps existing alive. (2) Wait drain timeout (30-300s depending on longest request). (3) Force-close remaining connections. (4) Remove backend from pool. For K8s: preStop hook + terminationGracePeriodSeconds. For long-lived WebSocket: drain timeout must exceed max connection lifetime, or send reconnect signal to client. L7 draining is graceful (HTTP 503 + Retry-After). L4 draining: TCP FIN after timeout. Critical: health check must return 'draining' as healthy — otherwise LB kills connections immediately.",
      "level": "senior"
    },
    {
      "question": "Sticky sessions — cookie-based vs IP hash. Trade-offs?",
      "answer": "Cookie-based (L7): LB inserts Set-Cookie: SERVERID=backend3. Pros: works behind NAT (many clients share IP). Cons: cookie manipulation risk; breaks if backend dies (must re-stick). IP hash (L4): hash(client_ip) % N. Pros: no cookie needed, works for non-HTTP. Cons: NAT breaks it (1000 users behind corporate NAT → one backend); backend add/remove remaps all IPs (unless consistent hash). Recommendation: prefer stateless backends + external session store (Redis). Use sticky only when unavoidable (WebSocket without shared state, legacy app). Sticky + autoscaling = problem: new backends get no traffic until cookies redistribute.",
      "level": "staff"
    },
    {
      "question": "How does GSLB route users to the nearest region?",
      "answer": "Two approaches: (1) DNS GSLB: GeoDNS returns different A records based on client location (Route53 latency-based routing). TTL 30-60s. Pros: simple. Cons: DNS caching delays failover (60s+); client may ignore geo hint. (2) Anycast: same IP announced from multiple regions via BGP; network routes to nearest PoP. Pros: instant failover (BGP reconvergence ~30s); no DNS caching issue. Cons: complex ops; state must be regional. Health-check-based: GSLB probes each region's LB; removes unhealthy region from DNS/anycast. For active-active: each region serves local users; GSLB handles overflow to next-nearest. RTO for regional outage: DNS TTL (60s) or BGP reconvergence (30s).",
      "level": "staff"
    },
    {
      "question": "The load balancer itself becomes the bottleneck — what then?",
      "answer": "Scale LB tier: (1) Horizontal: multiple LB instances behind ECMP (Equal-Cost Multi-Path) — same VIP, any LB handles any flow. (2) DNS round-robin across LB VIPs. (3) Kernel bypass: DPDK/XDP for 10M+ pps. (4) Hardware LB (F5) for 100Gbps+. (5) Move to service mesh data plane (Envoy sidecar) — distributes LB function to each node. Connection limits: each LB ~500K-1M concurrent conn — scale instances before hitting limit. SSL termination is CPU-heavy — offload to dedicated TLS termination layer or use TLS 1.3 session resumption.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Single L7 LB (nginx/HAProxy)",
      "description": "Round-robin across static backend pool. HTTP health checks. TLS termination at LB. Sticky sessions via ip_hash for WebSocket.",
      "components": [
        "nginx/HAProxy",
        "Round-robin",
        "HTTP health checks",
        "TLS termination",
        "ip_hash sticky"
      ],
      "trigger": "Need L4 for non-HTTP; multi-region routing; 100K+ RPS exceeds single LB"
    },
    {
      "phase": "Phase 2 — L4 + L7 tier with autoscaling integration",
      "description": "NLB (L4) → ALB (L7) → backends. Consistent hashing for cache affinity. Connection draining via K8s preStop. Weighted routing for canary deploys (90/10 split).",
      "components": [
        "NLB + ALB",
        "Consistent hashing",
        "Connection draining",
        "Canary weights",
        "Autoscaling hooks"
      ],
      "trigger": "Global users need geo-routing; regional failover required"
    },
    {
      "phase": "Phase 3 — Global anycast + service mesh",
      "description": "Anycast VIP at edge PoPs. GSLB with health-check failover. Envoy sidecars for L7 per-service routing. ECMP for LB horizontal scaling. DPDK for packet processing.",
      "components": [
        "Anycast GSLB",
        "Envoy mesh",
        "ECMP LB cluster",
        "DPDK",
        "Cross-region failover"
      ],
      "trigger": "Single-region LB at connection limit; need sub-ms routing decisions"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "LB availability",
        "target": "99.99%",
        "rationale": "LB down = entire service down"
      },
      {
        "metric": "Request routing latency overhead",
        "target": "< 1ms p99",
        "rationale": "LB adds hop — must be negligible vs app latency"
      },
      {
        "metric": "Unhealthy backend detection time",
        "target": "< 30s",
        "rationale": "Faster = less traffic to dead nodes"
      },
      {
        "metric": "Connection drain success rate",
        "target": "100%",
        "rationale": "Zero dropped connections during deploys"
      }
    ],
    "incidents": [
      {
        "scenario": "Backend flapping — alternates healthy/unhealthy",
        "detection": "Backend join/leave events > 10/min; error rate oscillates",
        "mitigation": "Increase health check threshold (3→5 failures); increase interval (5→10s); investigate backend OOM/GC pauses causing slow health response"
      },
      {
        "scenario": "All traffic routed to one backend (sticky session storm)",
        "detection": "One backend at 100% CPU, others idle; corporate NAT IP identified",
        "mitigation": "Switch from IP hash to cookie-based sticky; or disable sticky and migrate state to Redis; add backends to consistent hash ring"
      },
      {
        "scenario": "Regional LB failure during peak",
        "detection": "GSLB health check fails; DNS still resolving to dead region",
        "mitigation": "Remove region from GSLB pool; TTL-dependent failover to secondary region; pre-warm secondary region capacity for 2× overflow"
      }
    ],
    "costDrivers": [
      "LB instances: 4-8 large instances for HA ≈ $5-10K/month",
      "Cross-AZ traffic: LB ↔ backend bandwidth (often free within AZ, charged cross-AZ)",
      "TLS certificates and HSM for key management"
    ],
    "multiRegion": "GSLB routes to nearest healthy region. Each region has independent LB + backend pool. Failover: GSLB removes unhealthy region; clients retry (DNS TTL delay). Active-active preferred over active-passive for LB tier — no cold standby delay."
  }
} as any,
  title: "Design a Load Balancer",
  order: 30,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer about L4 vs L7 scope, health check behavior, and whether backends are stateful. SSL termination and sticky sessions are almost always discussed.</p>
          <ul>
          <li><strong>Distribute traffic</strong>: Route incoming requests across a pool of backend servers</li>
          <li><strong>Health checks</strong>: Detect unhealthy servers and stop routing traffic to them</li>
          <li><strong>Multiple algorithms</strong>: Support Round Robin, Weighted Round Robin, Least Connections, IP Hash, etc.</li>
          <li><strong>Session affinity (sticky sessions)</strong>: Route requests from the same client to the same server</li>
          <li><strong>SSL/TLS termination</strong>: Decrypt HTTPS at the load balancer (offload from backends)</li>
          <li><strong>Auto-scaling integration</strong>: Dynamically add/remove backend servers</li>
          <li><strong>Rate limiting</strong>: Limit requests per client/IP</li>
          <li><strong>Request routing</strong>: Route by URL path, headers, or other request attributes (Layer 7)</li>
          <li><strong>Connection draining</strong>: Gracefully drain connections before removing a server</li>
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
          <p>Your interviewer will care most about fair request distribution and fast failover on this problem. The LB is a single entry point — its availability is the whole service&apos;s availability.</p>
          <ul>
          <li><strong>High Availability</strong>: 99.999%: LB is the single entry point; if it's down, everything is down</li>
          <li><strong>Ultra-Low Latency</strong>: Add &lt; 1 ms overhead per request</li>
          <li><strong>High Throughput</strong>: Handle millions of concurrent connections, 100K+ requests/sec</li>
          <li><strong>Scalability</strong>: Scale with traffic; must not be a bottleneck</li>
          <li><strong>Fault Tolerant</strong>: LB failure must not cause total outage (redundancy required)</li>
          <li><strong>No Single Point of Failure</strong>: Active-passive or active-active LB pairs</li>
          <li><strong>Transparency</strong>: Clients should be unaware of the load balancer (pass-through)</li>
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
        <p>Run this math before you pick an LB tier. Requests per second, concurrent connections, and backend count tell you whether one instance suffices or you need ECMP horizontal scaling.</p>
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
            <p className="text-sm text-muted">In the room: clarify L4 vs L7 upfront — it changes whether you can do path routing and TLS termination at the LB.</p>
          </div>
          <p>
            Walk your interviewer through the diagram by request path. Clients hit a redundant LB pair that health-checks backends and routes via the chosen algorithm.
            L4 mode forwards TCP by IP/port with minimal overhead; L7 mode terminates HTTP, inspects headers and paths, and can pin sticky sessions via cookies.
            During deploys, connection draining stops new requests to retiring backends while existing connections finish gracefully.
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
            Next we walk through L4 vs L7 modes, then routing algorithms, then health checks and connection draining.
          </p>
          <section>
            <p>L4 is for raw throughput — no HTTP awareness, kernel-level forwarding.</p>
            <h3>Layer 4 (Transport Layer: TCP/UDP)</h3>
            <ul>
              <li><strong>How</strong>: Makes routing decision based on IP address and TCP/UDP port</li>
              <li><strong>Does NOT</strong> inspect packet content (no HTTP headers, no URL)</li>
              <li><strong>Mechanism</strong>: Network Address Translation (NAT) or Direct Server Return (DSR)</li>
              <li><strong>Performance</strong>: Extremely fast (kernel-level, hardware-accelerated)</li>
              <li><strong>Use cases</strong>: High throughput TCP traffic, database connections, gaming servers</li>
              <li><strong>Examples</strong>: AWS NLB, F5 BIG-IP, LVS (Linux Virtual Server)</li>
            </ul>
            <p>
            We&apos;ll terminate connections at the LB, health-check backends, apply a routing algorithm, and forward to healthy instances.
          </p>
            <CodeBlock language="text" code={l4NatExample} />
            <p><strong>Direct Server Return (DSR)</strong>:</p>
            <CodeBlock language="text" code={dsrExample} />
          </section>

          <section>
            <p>L7 inspects HTTP — path routing, TLS termination, and cookie-based sticky sessions live here.</p>
            <h3>Layer 7 (Application Layer: HTTP/HTTPS)</h3>
            <ul>
              <li><strong>How</strong>: Inspects HTTP headers, URL, cookies, body to make routing decisions</li>
              <li><strong>Can do</strong>: URL-based routing, header-based routing, cookie-based sticky sessions, A/B testing, request rewriting, compression, caching</li>
              <li><strong>Performance</strong>: Slower than L4 (must parse HTTP), but much more flexible</li>
              <li><strong>Use cases</strong>: Web applications, microservices, API gateways</li>
              <li><strong>Examples</strong>: AWS ALB, NGINX, HAProxy, Envoy</li>
            </ul>
            <p><strong>Content-Based Routing (L7)</strong>:</p>
            <CodeBlock language="text" code={l7Routing} />
          </section>

          <section>
            <p>Algorithm choice affects fairness and session stickiness.</p>
            <h3>Load Balancing Algorithms: Deep Dive</h3>
            <h4>1. Round Robin</h4>
            <ul>
              <li>Each request goes to the next server in rotation: S1 → S2 → S3 → S1 → ...</li>
              <li><strong>Pros</strong>: Simple, even distribution when servers are identical</li>
              <li><strong>Cons</strong>: Ignores server capacity and current load</li>
            </ul>

            <h4>2. Weighted Round Robin</h4>
            <ul>
              <li>Each server has a weight. Server with weight 3 gets 3x more traffic than weight 1</li>
              <li><strong>Use case</strong>: Different-sized servers (8-core vs 16-core)</li>
            </ul>
            <CodeBlock language="text" code={weightedRR} />

            <h4>3. Least Connections ⭐ (recommended for long-lived connections)</h4>
            <ul>
              <li>Route to the server with the fewest active connections</li>
              <li><strong>Why</strong>: Some requests take longer than others. Least connections naturally avoids overloading slow servers</li>
              <li><strong>Weighted variant</strong>: <code>effective_load = active_connections / weight</code></li>
            </ul>
            <CodeBlock language="text" code={leastConn} />

            <h4>4. IP Hash (Consistent)</h4>
            <ul>
              <li><code>server = hash(client_IP) % num_servers</code></li>
              <li>Same client always goes to the same server → natural sticky sessions</li>
              <li><strong>With consistent hashing</strong>: Adding/removing servers only affects minimal clients</li>
              <li><strong>Use case</strong>: Caching servers where cache locality matters</li>
            </ul>

            <h4>5. Least Response Time</h4>
            <ul>
              <li>Route to the server with the lowest average response time</li>
              <li>LB tracks response times per server (exponential moving average)</li>
              <li><strong>Best for</strong>: Heterogeneous servers with different performance characteristics</li>
            </ul>

            <h4>6. Random</h4>
            <ul>
              <li>Randomly pick a server. Statistically even distribution at scale</li>
              <li><strong>Power of Two Random Choices</strong>: Pick 2 random servers → route to the one with fewer connections. Surprisingly effective: exponentially better than single random choice</li>
            </ul>

            <h4>7. Consistent Hashing with Bounded Loads</h4>
            <ul>
              <li>Consistent hashing + cap: no server gets more than <code>(1 + ε) * average_load</code></li>
              <li>If the target server is overloaded → spill to the next server on the ring</li>
              <li>Google's approach for their internal LB</li>
            </ul>
          </section>

          <section>
            <p>Backends that fail health checks stop receiving traffic immediately.</p>
            <h3>Health Checks</h3>
            <p><strong>Active Health Checks</strong>:</p>
            <CodeBlock language="text" code={healthCheck} />
            <p><strong>Passive Health Checks</strong>:</p>
            <ul>
              <li>Monitor actual request/response patterns</li>
              <li>If server returns 5xx for &gt; 50% of requests in last 30 seconds → circuit-break → mark unhealthy</li>
              <li><strong>Advantage</strong>: No extra health check traffic; detects issues faster</li>
            </ul>
            <p><strong>Combination</strong>: Use both active (guaranteed detection) and passive (faster detection)</p>
          </section>

          <section>
            <p>VRRP keeps a standby LB ready to take the VIP if the primary fails — no cold start.</p>
            <h3>High Availability via VRRP (Virtual Router Redundancy Protocol)</h3>
            <p>Two load balancer instances share a <strong>Virtual IP (VIP)</strong>. Only the active node responds to traffic on the VIP.</p>
            <ul>
              <li><strong>LB 1 (Active)</strong>: Owns the VIP (e.g. <code>10.0.0.1</code>), processes all traffic, sends VRRP heartbeat to LB 2 every ~1 second.</li>
              <li><strong>LB 2 (Passive)</strong>: Monitors heartbeats. If 3 consecutive heartbeats are missed (&lt; 3 seconds), LB 2 assumes LB 1 has failed.</li>
              <li><strong>Failover</strong>: LB 2 broadcasts a gratuitous ARP to claim the VIP. Clients see no interruption because the IP address is the same.</li>
            </ul>
            <p>Failover time is typically under 3 seconds. For sub-second failover, use BFD (Bidirectional Forwarding Detection) alongside VRRP.</p>
            <CodeBlock language="text" code={vrrpDiagram} />
            <p><strong>Implementation</strong>: Keepalived daemon on both LB instances</p>
            <p><strong>Active-Active Setup</strong>:</p>
            <ul>
              <li>DNS returns multiple LB IPs (DNS round robin)</li>
              <li>Both LBs handle traffic simultaneously</li>
              <li>If one fails, DNS health check removes it (slow: DNS TTL)</li>
              <li>Better: Anycast → both LBs announce same IP via BGP</li>
            </ul>
          </section>

          <section>
            <p>Connection draining is how you deploy without dropping in-flight requests — set a grace period.</p>
            <h3>Connection Draining (Graceful Shutdown)</h3>
            <p>When removing a server from the pool:</p>
            <ol>
              <li>Stop sending NEW connections to the server</li>
              <li>Allow EXISTING connections to complete (with a timeout, e.g., 30 seconds)</li>
              <li>After timeout → forcefully close remaining connections</li>
              <li>Remove server from the pool</li>
            </ol>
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
          <p>LB is infrastructure — mention health check config and backend registration APIs if asked.</p>
          <section>
            <h3>Backend Management</h3>
            <CodeBlock language="http" code={backendMgmtApi} />
          </section>
          <section>
            <h3>LB Configuration</h3>
            <CodeBlock language="http" code={lbConfigApi} />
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
          <p>Backend registry with health state and connection tracking tables.</p>
          <section>
            <h3>LB Configuration State (in-memory + persisted)</h3>
            <CodeBlock language="text" code={backendPool} />
          </section>
          <section>
            <h3>Connection Table (L4 LB: NAT)</h3>
            <AsciiDiagram diagram={connTable} />
          </section>
          <section>
            <h3>Sticky Session Store (L7 LB)</h3>
            <CodeBlock language="text" code={stickyStore} />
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
          <p>Thundering herd on recovery, sticky session imbalance, and health check false positives.</p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftTableRows}
          />
          <section>
            <h3>Specific: Graceful Handling of Backend Crashes</h3>
            <CodeBlock language="text" code={crashTimeline} />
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
          <p>SSL offloading, connection draining, and geographic LB are stretch topics.</p>
          <section>
            <h3>Global Server Load Balancing (GSLB)</h3>
            <p>For multi-datacenter deployments:</p>
            <AsciiDiagram diagram={gslbDiagram} />
            <ul>
              <li>DNS resolves to the LB IP in the nearest datacenter</li>
              <li>If a DC goes down, DNS removes it → traffic shifts to surviving DCs</li>
              <li>Also used for: disaster recovery, compliance (data sovereignty), latency optimization</li>
            </ul>
          </section>

          <section>
            <h3>TLS/SSL Termination</h3>
            <CodeBlock language="text" code={tlsTermination} />
          </section>

          <section>
            <h3>Modern Load Balancers: Service Mesh</h3>
            <p>In microservices architectures, instead of a centralized LB:</p>
            <CodeBlock language="text" code={serviceMesh} />
            <ul>
              <li><strong>Istio, Linkerd</strong>: Service mesh implementations</li>
              <li><strong>Envoy</strong>: The sidecar proxy used by most service meshes</li>
              <li>Eliminates the centralized LB bottleneck for east-west (service-to-service) traffic</li>
            </ul>
          </section>

          <section>
            <h3>Comparison of LB Solutions</h3>
            <ContentTable
              headers={["Solution", "Type", "Layer", "Scale", "Use Case"]}
              rows={lbComparisonRows}
            />
          </section>

          <section>
            <h3>Monitoring</h3>
            <ul>
              <li><strong>Requests/sec</strong> per backend (detect imbalanced distribution)</li>
              <li><strong>Error rate</strong> per backend (detect unhealthy servers)</li>
              <li><strong>Latency percentiles</strong> (p50, p95, p99) per backend</li>
              <li><strong>Active connections</strong> per backend</li>
              <li><strong>LB CPU and memory</strong> (is the LB itself a bottleneck?)</li>
              <li><strong>Health check success rate</strong></li>
              <li><strong>Connection queue depth</strong> (requests waiting for a backend connection)</li>
            </ul>
          </section>

          <section>
            <h3>25-Minute Interview Cheat Sheet</h3>
            <p>
              L4 (TCP) vs L7 (HTTP): when TLS termination and path routing matter. Algorithms: round-robin (equal),
              least-connections (long-lived), consistent hash (sticky cache). Health checks: passive (observe 5xx) vs
              active (synthetic probe). GSLB/anycast for multi-region. Pitfall: no health check → black-hole traffic to dead nodes.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>FR/NFR and L4 vs L7 scope (3 min)</li>
                <li>Routing algorithms comparison (7 min)</li>
                <li>Active vs passive health checks (5 min)</li>
                <li>TLS termination at LB vs passthrough (5 min)</li>
                <li>Sticky sessions and connection draining (5 min)</li>
              </ul>
            </li>
              <li>Clarify L4 vs L7 upfront — L4 routes by IP/port (fast, no TLS termination), L7 inspects HTTP headers/cookies (sticky sessions, path routing).</li>
              <li>Compare algorithms: round-robin (simple), least connections (handles long-lived requests), consistent hash (minimal disruption on scale-down).</li>
              <li>Explain health checks: active HTTP probes vs passive (mark unhealthy after N consecutive 5xx) — discuss grace period during deploys.</li>
              <li>Cover TLS termination at the LB vs passthrough — terminating at LB enables HTTP/2 and certificate centralization but adds a decrypt hop.</li>
              <li>Discuss sticky sessions: cookie-based affinity vs shared session store — sticky breaks when backends are replaced unevenly.</li>
              <li>Mention DSR (Direct Server Return) for L4 when LB bandwidth is the bottleneck — response bypasses the LB on the return path.</li>
              <li>Common pitfall: round-robin to backends with unequal capacity — one powerful server gets the same share as a weak one, skewing p99 latency.</li>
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
          <p>Your interviewer will push on routing algorithm and LB tier choice. Walk through round-robin vs least-connections vs consistent hash and state what you&apos;d pick for stateful WebSocket backends.</p>
          <section>
            <h3>L4 vs L7: Packet Path Walkthrough</h3>
            <CodeBlock language="text" code={l4Walkthrough} />
            <CodeBlock language="text" code={dsrWalkthrough} />
            <CodeBlock language="text" code={l7Walkthrough} />
          </section>

          <section>
            <h3>Connection Table Scaling</h3>
            <CodeBlock language="text" code={connTableScaling} />
          </section>

          <section>
            <h3>Consistent Hashing with Bounded Loads (Google Maglev)</h3>
            <CodeBlock language="text" code={maglevHashing} />
          </section>

          <section>
            <h3>The LB as Single Point of Failure: Defense in Depth</h3>
            <CodeBlock language="text" code={defenseInDepth} />
          </section>
        </div>
      ),
    },
  ],
};
