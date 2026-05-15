import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "Requests / sec", value: "1M" },
  { metric: "Concurrent connections", value: "10M" },
  { metric: "Backend servers", value: "1,000" },
  { metric: "Bandwidth", value: "100 Gbps" },
  { metric: "Health check interval", value: "5 seconds" },
  { metric: "Health checks / sec", value: "200" },
];

const l4NatExample = `Client â†’ LB (VIP: 10.0.0.1:80) â†’ LB rewrites dst IP to backend (10.0.1.5:8080)
Backend â†’ LB â†’ LB rewrites src IP back to VIP â†’ Client

Client sees: 10.0.0.1 (doesn't know about backend)`;

const dsrExample = `Client â†’ LB â†’ LB forwards packet to backend (only changes MAC, not IP)
Backend â†’ responds DIRECTLY to client (bypasses LB on return path!)

Advantage: LB only handles inbound traffic â†’ 10Ã— more throughput
           (outbound is much larger than inbound for web traffic)`;

const l7Routing = `Rule 1: /api/v1/users/*    â†’ User Service (servers 1-5)
Rule 2: /api/v1/orders/*   â†’ Order Service (servers 6-10)
Rule 3: /static/*          â†’ CDN / Static Server
Rule 4: /admin/*           â†’ Admin Service (servers 11-12)
Default:                    â†’ Frontend Service`;

const weightedRR = `Weights: S1=3, S2=1, S3=2
Sequence: S1, S1, S1, S2, S3, S3, S1, S1, S1, S2, S3, S3, ...`;

const leastConn = `Server 1: 150 connections, weight 3 â†’ effective = 50
Server 2: 80 connections, weight 1 â†’ effective = 80
Server 3: 90 connections, weight 2 â†’ effective = 45  â† route here`;

const healthCheck = `Every 5 seconds:
  For each backend server:
    Send HTTP GET /health
    If response 200 within 2 seconds â†’ healthy
    If 3 consecutive failures â†’ mark UNHEALTHY â†’ stop routing
    If 2 consecutive successes after unhealthy â†’ mark HEALTHY â†’ resume routing`;

const vrrpDiagram = `LB 1 (Active)  â†â”€â”€ VRRP heartbeat â”€â”€â†’  LB 2 (Passive)
     â”‚                                       â”‚
  VIP: 10.0.0.1                        VIP: (standby)
  
If LB 1 fails:
  LB 2 detects missed heartbeat (< 3 seconds)
  LB 2 takes over VIP: 10.0.0.1
  Clients see no interruption (same IP)`;

const crashTimeline = `Timeline:
  T=0:  Server 3 crashes
  T=0:  In-flight requests to Server 3 fail â†’ LB retries on Server 1 or 2
  T=5:  Active health check fails (1st attempt)
  T=10: Active health check fails (2nd attempt)
  T=15: Active health check fails (3rd attempt) â†’ Server 3 marked UNHEALTHY
  T=15: All new traffic routed to Server 1 and 2 only
  
  Passive health check would detect it faster:
  T=0-2: > 50% of requests to Server 3 return errors â†’ circuit-break â†’ immediate UNHEALTHY`;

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

const connTable = `â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
â”‚ Client Address   â”‚ Backend Address   â”‚ State            â”‚
â”œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¤
â”‚ 203.0.113.5:4321 â”‚ 10.0.1.5:8080    â”‚ ESTABLISHED      â”‚
â”‚ 198.51.100.2:5678â”‚ 10.0.1.6:8080    â”‚ ESTABLISHED      â”‚
â”‚ 192.0.2.10:9012  â”‚ 10.0.1.5:8080    â”‚ TIME_WAIT        â”‚
â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜`;

const stickyStore = `Cookie: SERVERID=10.0.1.5_8080; Path=/; Max-Age=3600

Or in Redis (for LB cluster):
  Key:    sticky:{client_id_hash}
  Value:  "10.0.1.5:8080"
  TTL:    3600`;

const ftTableRows = [
  { concern: "LB failure", solution: "Active-passive pair with VRRP/Keepalived; failover < 3 seconds" },
  { concern: "Backend failure", solution: "Health check detects â†’ removed from pool; traffic redistributed" },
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

const l4Walkthrough = `L4 Load Balancer (NAT mode) â€” what happens to each packet:

  Client sends:
    SRC: 198.51.100.5:4321  DST: 10.0.0.1:80 (VIP)
    
  LB receives, selects Server 2 (10.0.1.6:8080):
    Rewrites DST: 10.0.0.1:80 â†’ 10.0.1.6:8080
    Stores mapping in connection table:
      {198.51.100.5:4321} â†’ {10.0.1.6:8080}
    Forwards packet:
    SRC: 198.51.100.5:4321  DST: 10.0.1.6:8080
    
  Server 2 responds:
    SRC: 10.0.1.6:8080  DST: 198.51.100.5:4321
    
  LB receives, looks up connection table:
    Rewrites SRC: 10.0.1.6:8080 â†’ 10.0.0.1:80
    Forwards to client:
    SRC: 10.0.0.1:80  DST: 198.51.100.5:4321
    
  Client sees response from 10.0.0.1:80 (VIP) â†’ transparent
  
  Cost: 2 rewrites per packet (DNAT inbound, SNAT outbound)
  Throughput: kernel-level NAT â†’ millions of packets/sec
  Limitation: LB sees ALL traffic (both directions) â†’ bottleneck for 
              bandwidth-heavy responses (e.g., video streaming)`;

const dsrWalkthrough = `L4 Load Balancer (DSR mode) â€” bypasses LB on return:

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
    LB handles 1% of total traffic â†’ 100Ã— more capacity than NAT mode
    
  Requirement: LB and backends must be in same L2 network (same VLAN)
    DSR doesn't work across subnets (L2 rewrite only)`;

const l7Walkthrough = `L7 Load Balancer â€” full HTTP inspection:

  Client sends:
    TLS ClientHello â†’ LB terminates TLS â†’ decrypts HTTP
    LB reads: GET /api/v1/users/123  Host: api.example.com
    
  LB routing decision:
    Path matches "/api/v1/users/*" â†’ backend pool "user-service"
    Algorithm: least connections â†’ Server 3 (fewest active)
    
  LB opens NEW TCP connection to Server 3:
    SRC: LB_internal_IP  DST: 10.0.1.7:8080
    Sends proxied HTTP request (adds X-Forwarded-For header)
    
  Server 3 responds â†’ LB receives â†’ re-encrypts â†’ sends to client
  
  Cost: full TCP termination + TLS + HTTP parse on EVERY request
  Throughput: ~100K req/sec per LB instance (vs millions for L4)
  Advantage: content-based routing, caching, compression, WAF`;

const connTableScaling = `Problem: L4 NAT LB maintains a connection table entry for EVERY active connection
  10M concurrent connections Ã— 128 bytes per entry = 1.28 GB
  
  Connection table operations:
    Insert: O(1) hash table insert per new connection
    Lookup: O(1) per packet (hash by 5-tuple: src_ip, dst_ip, src_port, dst_port, proto)
    Delete: O(1) on connection close or timeout
    
  Memory pressure:
    10M entries fits in RAM easily
    But: hash table with 10M entries â†’ cache misses for random access
    At 1M packets/sec â†’ 1M hash lookups/sec â†’ CPU cache thrashing
    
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
    On failover: standby has ~99% of connections â†’ most clients unaffected
    Missing entries: those connections reset â†’ client reconnects
    For DSR: no connection table needed on return path â†’ cleaner failover`;

const maglevHashing = `Problem with standard consistent hashing for LB:
  Server S3 has hash position right after a large gap on the ring
  â†’ S3 gets 40% of traffic while S1 and S2 get 30% each
  Virtual nodes help but don't guarantee bounds

Google's Maglev hashing:
  Build a lookup table of size M (prime, e.g., 65537)
  Each backend gets a "preference list" of table positions:
    preference[i] = (offset + i Ã— skip) mod M
    offset = hash1(backend_name) mod M
    skip = hash2(backend_name) mod (M-1) + 1
    
  Fill the table round-robin by preference:
    Entry 0: Backend A (A's first preference is position 0)
    Entry 1: Backend B (B's first preference is position 1)
    Entry 2: Backend C (C's first preference is position 2)
    ...continue until all M entries filled
    
  Lookup: table[hash(5-tuple) mod M] â†’ backend
  
  Properties:
    Disruption: adding/removing 1 of N backends moves only ~1/N of entries
    Uniformity: each backend gets exactly M/N Â± 1 entries (near-perfect balance)
    Speed: single array lookup â†’ O(1) per packet (cache-friendly)
    
  Why it's better than ring-based consistent hashing:
    Ring: 100-200 virtual nodes needed for reasonable balance â†’ memory
    Maglev: one 65K-entry table â†’ 512 KB â†’ fits in L2 cache
    Ring: O(log N) binary search for closest node
    Maglev: O(1) array lookup

Bounded loads addition:
  Hard limit: no server gets more than (1 + Îµ) Ã— average load
  Îµ = 0.25 â†’ max 25% over average
  
  If selected server exceeds bound:
    Walk to next server in the table
    Repeat until finding one below bound
    
  Provides: strict load balancing guarantee + consistent hashing benefits
  Used by: Google (Maglev), Envoy (ring_hash with overprovisioning_factor)`;

const defenseInDepth = `Layer 1: Active-Passive (VRRP/Keepalived)
  Two LB instances share a VIP
  Active handles all traffic
  Passive monitors Active via heartbeat (every 1 second)
  Active dies â†’ Passive claims VIP via gratuitous ARP (< 3 seconds)
  âœ“ Simple, proven
  âœ— Passive wastes resources (idle), 50% hardware utilization
  âœ— Failover gap: 1-3 seconds of dropped connections

Layer 2: Active-Active (DNS round-robin)
  DNS returns multiple LB IPs: [10.0.0.1, 10.0.0.2]
  Both LBs handle traffic simultaneously
  If one fails â†’ DNS health check removes it
  âœ“ 100% hardware utilization
  âœ— DNS TTL means clients cache stale IP â†’ traffic to dead LB for TTL duration
  âœ— Uneven distribution (DNS round-robin is not load-aware)

Layer 3: Anycast (BGP)
  Both LBs advertise the SAME IP via BGP
  Network routes packets to the NEAREST LB (by BGP path)
  If one LB fails â†’ BGP withdraws route â†’ traffic converges to other LB
  âœ“ Automatic, network-level failover (< 30 seconds)
  âœ“ Natural geographic load distribution
  âœ— BGP convergence can take 10-30 seconds
  âœ— Requires BGP-capable network infrastructure
  Used by: Cloudflare, Google, AWS NLB

Layer 4: Distributed LB (no single LB)
  Service mesh: every service has a sidecar proxy (Envoy)
  Each sidecar does its own load balancing (client-side LB)
  No centralized LB â†’ no SPOF
  âœ“ Eliminates LB as bottleneck entirely
  âœ— Every service needs sidecar â†’ operational complexity
  âœ— Sidecar resource overhead (CPU/memory per pod)
  Used by: Kubernetes with Istio/Linkerd`;

const gslbDiagram = `                    â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
                    â”‚   DNS    â”‚  â† GeoDNS: routes to closest DC
                    â””â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”˜
                         â”‚
            â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
            â”‚            â”‚            â”‚
     â”Œâ”€â”€â”€â”€â”€â”€â–¼â”€â”€â”€â”€â”€â”€â” â”Œâ”€â”€â”€â–¼â”€â”€â”€â” â”Œâ”€â”€â”€â”€â”€â–¼â”€â”€â”€â”€â”€â”
     â”‚  DC: US-Eastâ”‚ â”‚DC: EU â”‚ â”‚DC: AP-Southâ”‚
     â”‚  (LB â†’ BEs) â”‚ â”‚(LBâ†’BEsâ”‚ â”‚(LB â†’ BEs) â”‚
     â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜ â””â”€â”€â”€â”€â”€â”€â”€â”˜ â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜`;

const tlsTermination = `Client â”€â”€â”€â”€ HTTPS (encrypted) â”€â”€â”€â”€ LB â”€â”€â”€â”€ HTTP (unencrypted) â”€â”€â”€â”€ Backend

Benefits:
- Backend servers don't need to handle TLS (CPU savings)
- Centralized certificate management
- LB can inspect HTTP headers for L7 routing`;

const serviceMesh = `Service A â†’ Sidecar Proxy (Envoy) â†’ Service B's Sidecar Proxy â†’ Service B

Each service has a sidecar proxy that handles:
- Load balancing (client-side)
- Service discovery
- Circuit breaking
- Retry/timeout
- mTLS (mutual TLS)
- Observability`;

export const content: ProblemContent = {
  slug: "30-load-balancer",
  category: "infrastructure",
  difficulty: "medium",
  stars: 3,
  title: "Design a Load Balancer",
  order: 30,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>High Availability</strong>: 99.999% â€” LB is the single entry point; if it's down, everything is down</li>
          <li><strong>Ultra-Low Latency</strong>: Add &lt; 1 ms overhead per request</li>
          <li><strong>High Throughput</strong>: Handle millions of concurrent connections, 100K+ requests/sec</li>
          <li><strong>Scalability</strong>: Scale with traffic; must not be a bottleneck</li>
          <li><strong>Fault Tolerant</strong>: LB failure must not cause total outage (redundancy required)</li>
          <li><strong>No Single Point of Failure</strong>: Active-passive or active-active LB pairs</li>
          <li><strong>Transparency</strong>: Clients should be unaware of the load balancer (pass-through)</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "âŠž",
      content: (
        <ContentTable
          headers={["Metric", "Value"]}
          rows={capacityRows}
        />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "â¬¡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "â‡Œ",
      content: (
        <div className="stack-md">
          <section>
            <h3>Layer 4 (Transport Layer â€” TCP/UDP)</h3>
            <ul>
              <li><strong>How</strong>: Makes routing decision based on IP address and TCP/UDP port</li>
              <li><strong>Does NOT</strong> inspect packet content (no HTTP headers, no URL)</li>
              <li><strong>Mechanism</strong>: Network Address Translation (NAT) or Direct Server Return (DSR)</li>
              <li><strong>Performance</strong>: Extremely fast (kernel-level, hardware-accelerated)</li>
              <li><strong>Use cases</strong>: High throughput TCP traffic, database connections, gaming servers</li>
              <li><strong>Examples</strong>: AWS NLB, F5 BIG-IP, LVS (Linux Virtual Server)</li>
            </ul>
            <p><strong>NAT-Based L4 Load Balancing</strong>:</p>
            <CodeBlock language="text" code={l4NatExample} />
            <p><strong>Direct Server Return (DSR)</strong>:</p>
            <CodeBlock language="text" code={dsrExample} />
          </section>

          <section>
            <h3>Layer 7 (Application Layer â€” HTTP/HTTPS)</h3>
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
            <h3>Load Balancing Algorithms â€” Deep Dive</h3>
            <h4>1. Round Robin</h4>
            <ul>
              <li>Each request goes to the next server in rotation: S1 â†’ S2 â†’ S3 â†’ S1 â†’ ...</li>
              <li><strong>Pros</strong>: Simple, even distribution when servers are identical</li>
              <li><strong>Cons</strong>: Ignores server capacity and current load</li>
            </ul>

            <h4>2. Weighted Round Robin</h4>
            <ul>
              <li>Each server has a weight. Server with weight 3 gets 3Ã— more traffic than weight 1</li>
              <li><strong>Use case</strong>: Different-sized servers (8-core vs 16-core)</li>
            </ul>
            <CodeBlock language="text" code={weightedRR} />

            <h4>3. Least Connections â­ (recommended for long-lived connections)</h4>
            <ul>
              <li>Route to the server with the fewest active connections</li>
              <li><strong>Why</strong>: Some requests take longer than others. Least connections naturally avoids overloading slow servers</li>
              <li><strong>Weighted variant</strong>: <code>effective_load = active_connections / weight</code></li>
            </ul>
            <CodeBlock language="text" code={leastConn} />

            <h4>4. IP Hash (Consistent)</h4>
            <ul>
              <li><code>server = hash(client_IP) % num_servers</code></li>
              <li>Same client always goes to the same server â†’ natural sticky sessions</li>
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
              <li><strong>Power of Two Random Choices</strong>: Pick 2 random servers â†’ route to the one with fewer connections. Surprisingly effective â€” exponentially better than single random choice</li>
            </ul>

            <h4>7. Consistent Hashing with Bounded Loads</h4>
            <ul>
              <li>Consistent hashing + cap: no server gets more than <code>(1 + Îµ) Ã— average_load</code></li>
              <li>If the target server is overloaded â†’ spill to the next server on the ring</li>
              <li>Google's approach for their internal LB</li>
            </ul>
          </section>

          <section>
            <h3>Health Checks</h3>
            <p><strong>Active Health Checks</strong>:</p>
            <CodeBlock language="text" code={healthCheck} />
            <p><strong>Passive Health Checks</strong>:</p>
            <ul>
              <li>Monitor actual request/response patterns</li>
              <li>If server returns 5xx for &gt; 50% of requests in last 30 seconds â†’ circuit-break â†’ mark unhealthy</li>
              <li><strong>Advantage</strong>: No extra health check traffic; detects issues faster</li>
            </ul>
            <p><strong>Combination</strong>: Use both active (guaranteed detection) and passive (faster detection)</p>
          </section>

          <section>
            <h3>High Availability via VRRP (Virtual Router Redundancy Protocol)</h3>
            <p>Two load balancer instances share a <strong>Virtual IP (VIP)</strong>. Only the active node responds to traffic on the VIP.</p>
            <ul>
              <li><strong>LB 1 (Active)</strong> â€” Owns the VIP (e.g. <code>10.0.0.1</code>), processes all traffic, sends VRRP heartbeat to LB 2 every ~1 second.</li>
              <li><strong>LB 2 (Passive)</strong> â€” Monitors heartbeats. If 3 consecutive heartbeats are missed (&lt; 3 seconds), LB 2 assumes LB 1 has failed.</li>
              <li><strong>Failover</strong> â€” LB 2 broadcasts a gratuitous ARP to claim the VIP. Clients see no interruption because the IP address is the same.</li>
            </ul>
            <p>Failover time is typically under 3 seconds. For sub-second failover, use BFD (Bidirectional Forwarding Detection) alongside VRRP.</p>
            <CodeBlock language="text" code={vrrpDiagram} />
            <p><strong>Implementation</strong>: Keepalived daemon on both LB instances</p>
            <p><strong>Active-Active Setup</strong>:</p>
            <ul>
              <li>DNS returns multiple LB IPs (DNS round robin)</li>
              <li>Both LBs handle traffic simultaneously</li>
              <li>If one fails, DNS health check removes it (slow: DNS TTL)</li>
              <li>Better: Anycast â€” both LBs announce same IP via BGP</li>
            </ul>
          </section>

          <section>
            <h3>Connection Draining (Graceful Shutdown)</h3>
            <p>When removing a server from the pool:</p>
            <ol>
              <li>Stop sending NEW connections to the server</li>
              <li>Allow EXISTING connections to complete (with a timeout, e.g., 30 seconds)</li>
              <li>After timeout â†’ forcefully close remaining connections</li>
              <li>Remove server from the pool</li>
            </ol>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "APIs",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Backend Management</h3>
            <CodeBlock language="http" code={backendMgmtApi} />
          </section>
          <section>
            <h3>LB Configuration</h3>
            <CodeBlock language="http" code={lbConfigApi} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "â—«",
      content: (
        <div className="stack-md">
          <section>
            <h3>LB Configuration State (in-memory + persisted)</h3>
            <CodeBlock language="text" code={backendPool} />
          </section>
          <section>
            <h3>Connection Table (L4 LB â€” NAT)</h3>
            <CodeBlock language="text" code={connTable} />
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
      icon: "â›¨",
      content: (
        <div className="stack-md">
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
      icon: "â—Ž",
      content: (
        <div className="stack-md">
          <section>
            <h3>Global Server Load Balancing (GSLB)</h3>
            <p>For multi-datacenter deployments:</p>
            <CodeBlock language="text" code={gslbDiagram} />
            <ul>
              <li>DNS resolves to the LB IP in the nearest datacenter</li>
              <li>If a DC goes down, DNS removes it â†’ traffic shifts to surviving DCs</li>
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
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "â‡†",
      content: (
        <div className="stack-md">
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
            <h3>The LB as Single Point of Failure â€” Defense in Depth</h3>
            <CodeBlock language="text" code={defenseInDepth} />
          </section>
        </div>
      ),
    },
  ],
};
