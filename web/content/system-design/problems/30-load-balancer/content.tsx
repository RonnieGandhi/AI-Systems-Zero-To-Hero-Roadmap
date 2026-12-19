import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, gslbDiagram, connTable } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, Formula, FormulaList, FlowList } from "@/content/components";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Peak client requests / sec", calculation: "Baseline design target from requirements", value: "100K" },
  { metric: "Load balancer stress target / sec", calculation: "Dedicated stress-sizing target", value: "1M" },
  { metric: "Concurrent connections", calculation: "Baseline design target", value: "500K" },
  { metric: "Concurrent connections stress case", calculation: "Dedicated NAT connection-table sizing case", value: "10M" },
  { metric: "Backend servers", calculation: "Regional pool range", value: "50 to 500" },
  { metric: "Backend servers stress fleet", calculation: "Capacity scaling scenario", value: "1,000" },
  { metric: "Bandwidth", calculation: "Given network capacity target", value: "100 Gbps" },
  { metric: "Health check interval", calculation: "Given", value: "5 seconds" },
  { metric: "Health checks / sec", calculation: "1,000 servers ÷ 5s interval", value: "200" },
];

const vrrpDiagram = `LB 1 (Active Node)  <--- VRRP Heartbeat Exchange --->  LB 2 (Passive Standby)
       |                                                         |
  Virtual IP: 10.0.0.1                                      Virtual IP: Standby State
  
Failover Behavior:
  LB 2 detects 3 consecutively missed heartbeats (within about 3 seconds)
  LB 2 claims Virtual IP 10.0.0.1 by broadcasting gratuitous ARP
  New connections continue using the same Virtual IP. Established NAT flows may reset unless connection state is synchronized`;

const loadBalancerApiSignatures = `// Load Balancer Control Plane and Ingress Interface Signatures

export type BackendStatus = "HEALTHY" | "UNHEALTHY" | "DRAINING";
export type BalancingAlgorithm =
  | "ROUND_ROBIN"
  | "WEIGHTED_ROUND_ROBIN"
  | "LEAST_CONNECTIONS"
  | "LEAST_RESPONSE_TIME"
  | "RANDOM"
  | "POWER_OF_TWO_CHOICES"
  | "IP_HASH"
  | "CONSISTENT_HASHING"
  | "MAGLEV";

export type HealthCheckProtocol = "HTTP" | "TCP" | "UDP";

export interface HealthCheckConfig {
  protocol: HealthCheckProtocol;
  path?: string;
  intervalSec: number;
  timeoutSec: number;
  unhealthyThreshold: number;
  healthyThreshold: number;
}

export interface BackendRegistration {
  address: string;          // IP:Port, e.g., "10.0.1.5:8080"
  weight: number;           // Capacity weight (1-100)
  maxConnections: number;   // Maximum concurrent connections
  healthCheck: HealthCheckConfig;
}

export interface BackendRuntimeState {
  backendId: string;
  address: string;
  status: BackendStatus;
  activeConnections: number;
  weight: number;
  requestsTotal: number;
  avgResponseTimeMs: number;
}

export interface StickySessionConfig {
  enabled: boolean;
  cookieName: string;
  ttlSeconds: number;
}

export interface LoadBalancerConfig {
  configVersion: number;
  protocolMode: "L4" | "L7" | "HYBRID";
  algorithm: BalancingAlgorithm;
  stickySessions: StickySessionConfig;
  tls: {
    mode: "TERMINATE" | "PASSTHROUGH";
    certificateRef?: string;
    privateKeySecretRef?: string;
  };
  routingRules: Array<{
    pathPattern: string;
    backendPool: string;
  }>;
}

export interface LoadBalancerControlPlane {
  // Register a new backend target into an active routing pool
  registerBackend(poolId: string, backend: BackendRegistration): Promise<BackendRuntimeState>;

  // Gracefully drain connections and retire a backend target
  deregisterBackend(poolId: string, backendId: string, drainTimeoutSec: number): Promise<void>;

  // Retrieve health status and active metrics for all pool targets
  listBackends(poolId: string): Promise<BackendRuntimeState[]>;

  // Atomically update routing policies, algorithms, and sticky configurations
  updateConfiguration(config: LoadBalancerConfig, actorId: string, requestId: string): Promise<void>;
}`;

const backendMgmtApi = `POST /api/v1/backends
Content-Type: application/json

{
  "address": "10.0.1.5:8080",
  "weight": 3,
  "max_connections": 1000,
  "health_check": {
    "protocol": "HTTP",
    "path": "/health",
    "interval_sec": 5,
    "timeout_sec": 2,
    "unhealthy_threshold": 3,
    "healthy_threshold": 2
  }
}

DELETE /api/v1/backends/b_10015?drain_timeout=30

GET /api/v1/backends
Response: 200 OK
Content-Type: application/json

{
  "backends": [
    {
      "backend_id": "b_10015",
      "address": "10.0.1.5:8080",
      "status": "HEALTHY",
      "active_connections": 150,
      "weight": 3,
      "requests_total": 1500000,
      "avg_response_time_ms": 45
    }
  ]
}`;

const lbConfigApi = `PUT /api/v1/config
Content-Type: application/json

{
  "config_version": 1842,
  "protocol_mode": "L7",
  "algorithm": "LEAST_CONNECTIONS",
  "sticky_sessions": {
    "enabled": true,
    "cookie_name": "SERVERID",
    "ttl_seconds": 3600
  },
  "tls": {
    "mode": "TERMINATE",
    "certificate_ref": "cert_prod_2026_01",
    "private_key_secret_ref": "kms://lb/prod/tls-key"
  },
  "routing_rules": [
    { "path": "/api/*", "backend_pool": "api-servers" },
    { "path": "/static/*", "backend_pool": "static-servers" }
  ]
}`;

const stickyStoreYaml = `# Cookie-based session persistence (L7 HTTP Header)
cookie_header: "Set-Cookie: SERVERID=b_10015; Path=/; Max-Age=3600; HttpOnly; Secure"

# Optional shared affinity metadata for coordinated failover and observability
redis_cluster:
  key: "sticky:client_session_hash"
  value: "10.0.1.5:8080"
  ttl_seconds: 3600
  note: "Cookie routing can remain local to the LB, so Redis is not required on every request"`;

const configControlPlaneYaml = `# Versioned control-plane configuration
store: "etcd"
config_version: 1842
last_known_good_version: 1841
rollout: "atomic snapshot to data-plane instances"
validation: "schema + backend reachability + policy checks before activation"
rollback: "revert to last_known_good_version on failed rollout"`;

const ftTableRows = [
  {
    concern: "Load balancer hardware or host failure",
    solution: "Deploy an active-passive load balancer pair managed by VRRP and Keepalived, enabling automated failover in under 3 seconds.",
  },
  {
    concern: "Backend server process failure",
    solution: "Continuous active and passive health checks isolate the faulty backend, remove it from the routing table, and redistribute traffic across healthy nodes.",
  },
  {
    concern: "Connection table loss on failover",
    solution: "Under Layer 4 NAT mode, connections can drop during uncoordinated failover and require client reconnects. Direct Server Return removes the load balancer from the return path, reducing egress processing, but the inbound path still depends on the active load balancer.",
  },
  {
    concern: "Thundering herd on backend recovery",
    solution: "Enforce slow start mechanisms that gradually ramp traffic to the recovered instance, starting at 10% capacity and progressing to 100% over 30 seconds.",
  },
  {
    concern: "Load balancer capacity saturation",
    solution: "Scale horizontally across multiple load balancer Virtual IPs using DNS round robin, Anycast BGP routing, or dedicated hardware appliances for multi-terabit scale.",
  },
];

const lbComparisonRows = [
  { solution: "HAProxy", type: "Software", layer: "L4/L7", scale: "Millions of conns", useCase: "General purpose" },
  { solution: "NGINX", type: "Software", layer: "L7", scale: "100K+ req/s", useCase: "Web, reverse proxy" },
  { solution: "Envoy", type: "Software", layer: "L4/L7", scale: "Service mesh", useCase: "Microservices" },
  { solution: "AWS ALB", type: "Managed", layer: "L7", scale: "Auto-scales", useCase: "Cloud-native HTTP" },
  { solution: "AWS NLB", type: "Managed", layer: "L4", scale: "Millions of conns", useCase: "TCP/UDP, ultra-low latency" },
  { solution: "F5 BIG-IP", type: "Appliance / Software", layer: "L4/L7", scale: "100 Gbps+", useCase: "Enterprise traffic management" },
  { solution: "Maglev", type: "Software (Google)", layer: "L3/L4", scale: "Millions of pps", useCase: "Google's internal LB" },
];

const tlsTermination = `Client <==== HTTPS (Encrypted) ====> Load Balancer <==== HTTPS / mTLS (Preferred) ====> Backend Servers
                                  |
                                  +==== HTTP only on a trusted private network when policy permits ====> Backend Servers

Architectural Advantages:
1. Cryptographic Offloading: Frees backend compute instances from CPU-intensive TLS handshakes and session key negotiations.
2. Centralized Certificate Management: Certificates and renewal cycles are maintained at the load balancer rather than replicated across hundreds of backend servers.
3. Deep Layer 7 Inspection: Enables the load balancer to inspect decrypted HTTP headers, paths, and cookies for intelligent routing decisions.`;

export const content: ProblemContent = {
  slug: "30-load-balancer",
  quickCard: {
    kind: "hld",
    archetype: "A regional ingress tier. Pick L4 forwarding or L7 routing, keep backends honest with health checks and draining, and remove the LB as a single point of failure.",
    decisions: [
      { choice: "L4 NLB tier in front of an autoscaled L7 ALB fleet", why: "L4 forwards by IP and port at millions of connections. L7 adds path routing, TLS termination and cookies at more CPU cost." },
      { choice: "Least connections, weighted by capacity", why: "It picks the lowest `active_connections / weight`, which handles long-lived connections and uneven request cost better than round robin." },
      { choice: "Consistent hashing or Maglev for stateful backends", why: "Only about 1/N of keys move when a server joins or leaves, so cache locality and affinity survive." },
      { choice: "Active probes plus passive outlier detection", why: "A 5s probe with 3 failures marks a node UNHEALTHY in 15s. Over 50% 5xx within 30 seconds trips it sooner." },
      { choice: "DRAINING state before deregistering a backend", why: "New requests stop at once while in-flight ones finish within a 30 to 300 second drain timeout." },
    ],
    numbers: [
      { label: "baseline peak requests per second", value: "100K" },
      { label: "baseline concurrent connections", value: "500K" },
      { label: "unhealthy backend detection target", value: "< 15s" },
      { label: "load balancer availability", value: "99.999%" },
    ],
    failures: [
      { what: "The active load balancer node dies", fix: "A Keepalived VRRP standby claims the VIP by gratuitous ARP after 3 missed heartbeats. Unsynced NAT flows still reset." },
      { what: "A backend flaps between healthy and unhealthy", fix: "Raise the failure threshold from 3 to 5, probe every 10s, and look for GC pauses or pool exhaustion behind slow probes." },
      { what: "Sticky sessions pile a corporate NAT onto one backend", fix: "Switch from L4 IP hashing to L7 cookie injection, or move state to Redis so nodes are stateless." },
    ],
    followUps: [
      "When would you use Direct Server Return, and what does it cost you?",
      "The load balancer tier is the bottleneck. How do you scale it?",
      "How do you drain a backend holding long-lived WebSockets during a deploy?",
    ],
  },
  stars: 3,
  category: "infrastructure",
  difficulty: "easy",
  companies: ["Google", "AWS", "Microsoft", "Netflix", "Cloudflare"],
  relatedConcepts: ["14-load-balancing-algorithms", "15-proxy-and-reverse-proxy-patterns", "05-consistent-hashing", "32-api-contract-and-integration-design"],
  seniorDepth: {
    slug: "30-load-balancer",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Classic infrastructure question. Distinguish clearly between Layer 4 and Layer 7, explain consistent hashing for stateful backends, design active and passive health checks, detail connection draining, and evaluate the trade-offs of sticky sessions.",
      arch50: "Incorporate Global Server Load Balancing (GSLB) with DNS and Anycast routing, discuss TLS termination vs passthrough, implement weighted routing for canary releases, and walk through failure detection timing calculations.",
      arch75: "Staff level: evaluate Anycast BGP vs DNS GSLB convergence, analyze SYN flood mitigation techniques, and address the load balancer as an architectural bottleneck when processing more than 1M connections per second."
    },
    preamble: {
      prompt: "Design a load balancer that distributes incoming traffic across a pool of backend servers. Support health checking, graceful connection draining during deploys, session affinity where needed, and both Layer 4 (TCP) and Layer 7 (HTTP) routing modes.",
      clarifyingQuestions: [
        {
          question: "Layer 4, Layer 7, or a hybrid architecture of both?",
          why: "Layer 4 operates at the transport layer for raw throughput and protocol neutrality such as gaming and database proxies, whereas Layer 7 inspects application headers for path routing, TLS termination, and HTTP/2 multiplexing."
        },
        {
          question: "Are the backend servers stateful or stateless?",
          why: "Stateful workloads require sticky sessions or consistent hashing, whereas stateless backends can leverage any balancing algorithm such as round robin or least connections."
        },
        {
          question: "What is the anticipated connection rate and network bandwidth?",
          why: "Processing 1M new connections per second is a high stress case that may require kernel bypass technologies such as DPDK or optimized XDP paths rather than standard software load balancing, while aggregate bandwidth dictates Network Interface Card (NIC) sizing."
        },
        {
          question: "Is the system deployed within a single region or globally across multiple regions?",
          why: "Multi-region deployments require Global Server Load Balancing (GSLB) using GeoDNS or Anycast BGP, whereas single-region topologies rely on local high-availability pairs."
        }
      ],
      inScope: [
        "Layer 4 vs Layer 7 load balancing architectures",
        "Consistent hashing and Maglev hashing for stable backend affinity",
        "Active and passive health check mechanisms",
        "Connection draining for graceful deployments",
        "Sticky sessions using cookie injection and IP hashing",
        "Global Server Load Balancing (GSLB) with Anycast and DNS"
      ],
      outOfScope: [
        "Building custom hardware load balancing Application-Specific Integrated Circuits (ASICs)",
        "Implementing a full service mesh control plane, although sidecar data planes are evaluated as an evolutionary stage",
        "Edge Distributed Denial of Service (DDoS) scrubbing centers, which belong to the WAF and CDN layer"
      ],
      assumptions: [
        "100K requests per second peak and 500K concurrent connections in the baseline design, with 1M requests per second and 10M concurrent connections used as stress-sizing scenarios",
        "Traffic mix of 90% stateless HTTP REST API calls and 10% stateful WebSocket connections",
        "Backend pool scaling dynamically between 50 and 500 instances with autoscaling hooks",
        "99.999% load balancer availability because a regional ingress-tier failure can block all traffic entering that region"
      ]
    },
    probes: [
      {
        question: "How do Layer 4 and Layer 7 load balancers differ, and when should each be chosen?",
        answer: "Layer 4 transport load balancers operate strictly on IP addresses and TCP or UDP ports without inspecting application payloads. They deliver ultra-low packet latency around 10 microseconds and scale to millions of concurrent connections, making them ideal for gaming, database proxies, and low-level traffic ingress. Layer 7 application load balancers terminate TCP and TLS connections to inspect HTTP headers, URL paths, and cookies. This enables content-based routing, URL rewrites, SSL termination, and WAF integration at the cost of higher latency around 100 microseconds and increased CPU overhead. In modern cloud architectures, a common pattern places a Layer 4 Network Load Balancer (NLB) in front of an autoscaled Layer 7 Application Load Balancer (ALB) fleet.",
        level: "senior"
      },
      {
        question: "How does consistent hashing work for load balancing stateful backends?",
        answer: "Consistent hashing maps backend servers and request keys (such as client IP, session identifier, or cookie hash) to an integer hash ring. Requests are routed clockwise to the nearest server node. When servers join or leave the pool, only roughly 1/N of keys are remapped, preventing catastrophic cache invalidation across the cluster. Implementing 150 virtual nodes per physical server can improve distribution for a given workload, but the required virtual-node count depends on the key and capacity distribution. Alternatively, Google Maglev hashing builds a precomputed lookup table that delivers O(1) table lookup with bounded load selection policies. Consistent hashing is chosen whenever backend local memory, open connection pools, or sticky sessions benefit from key affinity.",
        level: "senior"
      },
      {
        question: "How should health check probing be designed to prevent routing to failing nodes?",
        answer: "Effective health monitoring combines active probes and passive observation. In active probing, the load balancer sends synthetic HTTP GET /health requests every 5 seconds with a 2-second timeout. Marking a node unhealthy requires 3 consecutive failures, giving an upper bound of about 15 seconds under the stated probe schedule, while recovery requires 2 consecutive successes to avoid flapping. The health endpoint must remain lightweight without executing heavy database queries. Passive monitoring tracks live client transactions. If a backend yields 5xx errors on more than 50% of sampled client requests within a 30-second window after a sufficient sample count, an outlier detection circuit breaker can immediately mark it unhealthy. The active detection window is bounded by the probe interval and failure threshold, while passive detection can react faster during a visible error spike.",
        level: "senior"
      },
      {
        question: "How does connection draining minimize disruption during backend deployments?",
        answer: "Connection draining prevents in-flight transaction aborts when replacing or upgrading backend instances. When a deployment begins, the control plane marks the target instance as DRAINING. The load balancer immediately stops assigning new client connections and new requests to that instance while permitting eligible existing connections to complete until a configured drain timeout, typically between 30 and 300 seconds, elapses. Once the timeout expires, any residual connections receive TCP FIN terminations, and the instance is removed from the active pool. In Kubernetes, this integrates with pod preStop hooks and terminationGracePeriodSeconds. For long-lived WebSocket sessions, the server can issue an application-level reconnect message so clients migrate smoothly.",
        level: "senior"
      },
      {
        question: "What are the trade-offs between cookie-based sticky sessions and IP hashing?",
        answer: "Cookie-based affinity operates at Layer 7 by injecting a persistent tracking cookie such as SERVERID into the HTTP response. This accurately tracks individual users behind corporate NAT gateways, but it incurs TLS decryption overhead and breaks if the designated backend crashes. IP hashing operates at Layer 4 by computing hash(client_ip) modulo N. While computationally cheap and protocol-agnostic, large corporate networks or mobile carriers funnel thousands of distinct users through a single public IP, producing severe traffic hotspots on a single backend instance. Best practice prefers stateless application backends backed by a distributed Redis cache, reserving sticky sessions for legacy state or WebSocket connection pinning.",
        level: "staff"
      },
      {
        question: "How does Global Server Load Balancing (GSLB) direct traffic to the optimal region?",
        answer: "GSLB uses either DNS-based routing or Anycast BGP routing. DNS GSLB uses GeoDNS servers to return regional IP addresses based on resolver location or client-subnet signals when available, combined with real-time regional health checks. However, client-side and ISP DNS caching governed by TTLs can delay failover by 30 to 60 seconds. Anycast BGP announces the same public IP address from multiple edge Points of Presence across the globe, allowing Internet routing protocols to select a path according to routing policy and network topology. If a regional data center fails, BGP route withdrawals reconverge traffic within 10 to 30 seconds without relying on client DNS updates. Hybrid architectures use Anycast at edge PoPs to terminate TLS and forward requests over private backbones to regional data centers.",
        level: "staff"
      },
      {
        question: "How do you scale the load balancer tier itself when it becomes the bottleneck?",
        answer: "When traffic exceeds the limits of a single load balancer pair, scaling requires a tiered defense. First, horizontally scale load balancer instances using Equal-Cost Multi-Path (ECMP) routing on top-of-rack switches, where multiple load balancers share the same Virtual IP and switches hash 5-tuples across instances. Second, use DPDK for user-space packet processing or eBPF/XDP for very early in-kernel processing when the workload benefits from lower packet-processing overhead. Third, offload TLS decryption onto dedicated cryptographic accelerators or terminate TLS at edge reverse proxies. Finally, adopt a service mesh architecture such as Envoy sidecars, which decentralizes load balancing into the application pod itself for internal east-west traffic.",
        level: "staff"
      }
    ],
    evolution: [
      {
        phase: "Phase 1: Single Layer 7 Reverse Proxy (NGINX or HAProxy)",
        description: "Deploy an active-passive software proxy pair managing a static backend pool using round robin. Terminate TLS, conduct basic HTTP health checks, and enforce session affinity through IP hashing.",
        components: [
          "NGINX or HAProxy Active-Passive Pair",
          "Round Robin Balancing",
          "HTTP Active Health Probes",
          "TLS Termination",
          "IP Hash Session Persistence"
        ],
        trigger: "Traffic grows beyond 100K requests per second, requiring non-HTTP protocol support and high-throughput Layer 4 forwarding."
      },
      {
        phase: "Phase 2: Layered L4 Network and L7 Application Architecture",
        description: "Introduce a high-performance Layer 4 tier (such as AWS NLB or LVS) in front of an autoscaled Layer 7 Application Load Balancer fleet. Implement consistent hashing for stateful cache efficiency, weighted routing for canary rollouts, and connection draining coordinated with Kubernetes lifecycles.",
        components: [
          "Layer 4 NLB and Layer 7 ALB Tiering",
          "Consistent Hashing Ring",
          "Graceful Connection Draining",
          "Weighted Canary Routing",
          "Autoscaling Group Webhooks"
        ],
        trigger: "Expanding into multiple geographic regions with requirements for sub-second failover and multi-datacenter traffic steering."
      },
      {
        phase: "Phase 3: Global Anycast Ingress with Distributed Service Mesh",
        description: "Deploy Anycast BGP routing across worldwide edge Points of Presence to terminate ingress connections nearest to the user. Route internal east-west service traffic through Envoy sidecars within a service mesh, utilizing Maglev hashing and DPDK kernel bypass for line-rate packet handling.",
        components: [
          "Anycast BGP Edge Routing",
          "Global Server Load Balancing (GSLB)",
          "Envoy Service Mesh Data Plane",
          "ECMP Load Balancer Clusters",
          "DPDK Packet Acceleration Engine"
        ],
        trigger: "Single-region infrastructure reaches hardware capacity and distributed microservices require microsecond routing control."
      }
    ],
    operational: {
      slos: [
        {
          metric: "Load balancer availability",
          target: "99.999%",
          rationale: "The load balancer is the logical ingress tier for each region, so a regional tier outage can block all downstream traffic entering that region."
        },
        {
          metric: "Request routing latency overhead",
          target: "< 1ms at p99",
          rationale: "Network proxy overhead should remain negligible relative to backend application processing time while still allowing required Layer 7 inspection and policy checks."
        },
        {
          metric: "Unhealthy backend detection time",
          target: "< 15s",
          rationale: "Rapid fault isolation minimizes the volume of client requests dispatched into failing or unresponsive backend nodes."
        },
        {
          metric: "Connection drain success rate",
          target: "100% of eligible drains complete without intentional termination",
          rationale: "Rolling software deployments should not intentionally sever eligible in-flight customer transactions before the configured drain policy expires."
        }
      ],
      incidents: [
        {
          scenario: "Backend flapping where an instance rapidly alternates between healthy and unhealthy states",
          detection: "Alert triggers when backend state transitions exceed 10 events per minute and p99 latency spikes cyclically.",
          mitigation: "Increase the consecutive failure threshold from 3 to 5 probes, lengthen probe intervals from 5 to 10 seconds, and investigate backend garbage collection pauses or database connection pool exhaustion causing delayed probe responses."
        },
        {
          scenario: "Traffic skew where a single backend experiences CPU saturation under sticky session storms",
          detection: "One backend instance reaches 100% CPU utilization while adjacent nodes remain idle, correlated with a concentrated client subnet.",
          mitigation: "Switch session stickiness from Layer 4 IP hashing to Layer 7 cookie injection, migrate state to an external Redis cluster to make nodes fully stateless, or rebalance hash rings with bounded load caps."
        },
        {
          scenario: "Regional data center failure during peak operational hours",
          detection: "GSLB health monitors report 100% probe failure for an entire region while DNS queries continue returning the failed VIP.",
          mitigation: "Withdraw the regional Anycast BGP prefix or update GeoDNS pool configurations immediately, shifting ingress traffic to secondary regions with pre-warmed capacity."
        }
      ],
      costDrivers: [
        "Load balancer compute instances: Redundant high-memory instances provisioned for high-availability clusters",
        "Cross-Availability-Zone data transfer: Inter-zone egress bandwidth between load balancers and backend compute instances",
        "Hardware Security Modules and TLS certificates: Dedicated appliances for cryptographic offload and secure private key storage"
      ],
      multiRegion: "Global Server Load Balancing routes traffic to a healthy region selected by routing policy, health, and network conditions. Each region maintains an independent load balancing tier and autoscaled backend pool. During catastrophic regional failure, Anycast BGP withdraws routing announcements or GeoDNS removes the unhealthy endpoint within TTL limits. Active-active multi-region deployment is strongly preferred over active-passive architectures to eliminate cold-standby latency and maximize infrastructure efficiency."
    }
  },
  title: "Design a Load Balancer",
  order: 30,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            In the system design interview, establish whether the architecture requires Layer 4 transport forwarding, Layer 7 application routing, or a layered hybrid of both. Health checking, dynamic autoscaling hooks, SSL termination, and session affinity are foundational discussion areas.
          </p>
          <ul>
            <li><strong>Distribute traffic</strong>: Route incoming client requests efficiently across a pool of healthy backend servers.</li>
            <li><strong>Health checks</strong>: Detect unhealthy or degraded backend instances and immediately halt traffic distribution to them.</li>
            <li><strong>Multiple algorithms</strong>: Support round robin, weighted round robin, least connections, least response time, random selection, power of two choices, IP hashing, consistent hashing, and Maglev.</li>
            <li><strong>Session affinity (sticky sessions)</strong>: Pin requests originating from the same client session to the identical backend server when required.</li>
            <li><strong>SSL and TLS termination</strong>: Decrypt HTTPS connections at the load balancer to offload cryptographic overhead from backend instances.</li>
            <li><strong>Autoscaling integration</strong>: Dynamically register newly provisioned backends and deregister decommissioned nodes.</li>
            <li><strong>Rate limiting</strong>: Protect downstream infrastructure by enforcing request rate ceilings per client IP or session.</li>
            <li><strong>Content-based request routing</strong>: Route traffic based on HTTP URL path prefixes, headers, hostnames, or query parameters.</li>
            <li><strong>Connection draining</strong>: Gracefully complete in-flight transactions before retiring backend servers from the pool.</li>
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
            Fair workload distribution, minimal proxy latency, and high availability form the core criteria for evaluating this infrastructure component. The load balancer is the logical ingress tier for each region, so regional load balancer failure directly affects the availability of traffic entering that region.
          </p>
          <ul>
            <li><strong>High Availability</strong>: 99.999% uptime because the load balancer serves as the primary ingress gateway, where any downtime causes a total system outage.</li>
            <li><strong>Ultra-Low Latency</strong>: Add less than 1 millisecond of network routing overhead per request.</li>
            <li><strong>High Throughput</strong>: Support millions of concurrent connections and over 100K requests per second at peak.</li>
            <li><strong>Scalability</strong>: Horizontally scale the load balancer tier without introducing bottlenecks as backend capacity expands.</li>
            <li><strong>Fault Tolerance</strong>: Prevent single points of failure through active-passive or active-active redundant clustering.</li>
            <li><strong>Transparency</strong>: Maintain a stable service endpoint such as a DNS name or Virtual IP so clients do not need to know the backend topology.</li>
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
            Evaluate traffic volume, connection concurrency, and backend instance counts before selecting a load balancer topology. The baseline design targets 100K requests per second and 500K concurrent connections, while the separate 1M requests per second and 10M connection figures are stress cases used to size the load balancer tier and NAT connection table.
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
              In the interview, clarify Layer 4 vs Layer 7 scope early because it dictates whether path routing and TLS termination occur at the load balancer.
            </p>
          </div>
          <p>
            Walk your interviewer through the request lifecycle across the architecture. Clients connect to a redundant load balancer cluster that actively probes backend health and balances incoming flows using configured routing algorithms. In Layer 4 mode, the load balancer forwards TCP packets by IP and port with minimal latency overhead. In Layer 7 mode, it terminates HTTP and TLS, inspects headers and URL paths, and maintains session affinity through persistent cookies. During rolling deployments, connection draining prevents new requests from reaching retiring instances while in-flight operations complete cleanly.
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
            The following sections analyze Layer 4 vs Layer 7 forwarding mechanics, core load balancing algorithms, active and passive health checking, Virtual Router Redundancy Protocol (VRRP) failover, and graceful connection draining.
          </p>
          <section>
            <h3>Layer 4 (Transport Layer: TCP/UDP)</h3>
            <p>
              Layer 4 forwarding delivers raw packet throughput by routing on IP address and port coordinates. In NAT mode it performs address translation without inspecting application payloads, while DSR forwards packets without rewriting the Layer 3 IP headers.
            </p>
            <ul>
              <li><strong>Forwarding mechanism</strong>: Evaluates routing decisions strictly using Layer 3 IP addresses and Layer 4 TCP or UDP port numbers.</li>
              <li><strong>Protocol transparency</strong>: Does not inspect application payloads, HTTP headers, or request URLs.</li>
              <li><strong>Packet manipulation</strong>: Implements Network Address Translation (NAT) or Direct Server Return (DSR).</li>
              <li><strong>Processing efficiency</strong>: Kernel-level and hardware-accelerated packet forwarding provides sub-millisecond routing speeds.</li>
              <li><strong>Target use cases</strong>: High-volume TCP streams, database connection pooling, and latency-sensitive gaming backends.</li>
              <li><strong>Common implementations</strong>: AWS Network Load Balancer (NLB), F5 BIG-IP appliances, and Linux Virtual Server (IPVS).</li>
            </ul>
            <p>
              In Layer 4 NAT mode, the load balancer receives incoming client flows, maintains flow state, performs destination and source address translation, and reverses the translation on returning responses. It does not terminate the application session in the Layer 4 sense.
            </p>
            <FlowList items={[
              { title: "Client request", children: "Client -> LB (VIP: 10.0.0.1:80) -> LB DNATs destination to backend (10.0.1.5:8080)." },
              { title: "Source translation", children: "LB SNATs the client source to its internal address so backend responses return through the LB." },
              { title: "Backend response", children: "Backend -> LB -> LB reverses NAT -> Client." }
            ]} />
            <p><strong>Client perspective:</strong> Communicates exclusively with 10.0.0.1 while backend IPs remain internal.</p>
            <p><strong>Direct Server Return (DSR) Optimization:</strong></p>
            <FlowList items={[
              { title: "Client request", children: "Client -> LB -> LB forwards packet to backend (rewrites Layer 2 MAC address without changing IP headers)." },
              { title: "Backend response", children: "Backend -> Responds DIRECTLY to client (bypasses load balancer completely on the return path)." }
            ]} />
            <p><strong>Throughput Advantage:</strong> Load balancer avoids return-path processing, reducing LB bandwidth load substantially. In the illustrative 1 KB request vs 100 KB response mix, the LB handles roughly 100x less response traffic than NAT mode because outbound responses are much larger than requests.</p>
          </section>

          <section>
            <h3>Layer 7 (Application Layer: HTTP/HTTPS)</h3>
            <p>
              Layer 7 routing inspects HTTP headers, URL paths, and cookies to enable content-based routing, TLS termination, and granular session affinity.
            </p>
            <ul>
              <li><strong>Inspection depth</strong>: Decrypts and parses HTTP request headers, query strings, cookies, and message bodies to make intelligent routing decisions.</li>
              <li><strong>Advanced traffic policies</strong>: Supports URL path routing, header-based canary releases, cookie-based session persistence, response compression, and caching.</li>
              <li><strong>Performance profile</strong>: Incurs higher processing overhead than Layer 4 due to full TCP termination and HTTP parsing, but provides rich routing intelligence.</li>
              <li><strong>Target use cases</strong>: Web applications, microservice API gateways, and multi-tenant routing platforms.</li>
              <li><strong>Common implementations</strong>: AWS Application Load Balancer (ALB), NGINX, HAProxy, and Envoy Proxy.</li>
            </ul>
            <p><strong>Content-Based Path Routing:</strong></p>
            <ContentTable
              headers={["Rule", "Path", "Destination"]}
              rows={[
                { Rule: "Rule 1", Path: "/api/v1/users/*", Destination: "User Service (servers 1 through 5)" },
                { Rule: "Rule 2", Path: "/api/v1/orders/*", Destination: "Order Service (servers 6 through 10)" },
                { Rule: "Rule 3", Path: "/static/*", Destination: "CDN or Static Asset Server" },
                { Rule: "Rule 4", Path: "/admin/*", Destination: "Admin Service (servers 11 through 12)" },
                { Rule: "Default", Path: "", Destination: "Frontend Web Service" }
              ]}
            />
          </section>

          <section>
            <h3>Load Balancing Algorithms: Deep Dive</h3>
            <p>
              The chosen algorithm governs both resource utilization fairness and cache locality across the backend fleet.
            </p>
            <h4>1. Round Robin</h4>
            <p>
              Dispatches each consecutive request to the next server in sequence (Server 1, then Server 2, then Server 3, before cycling back to Server 1).
            </p>
            <ul>
              <li><strong>Advantages</strong>: Simple to implement with deterministic, perfectly equal request distribution across identical hardware.</li>
              <li><strong>Limitations</strong>: Disregards differing backend capacities and real-time connection loads, which can lead to overloaded instances.</li>
            </ul>

            <h4>2. Weighted Round Robin</h4>
            <p>
              Assigns proportional request quotas based on server capacity ratings. An instance with weight 3 receives three times the request volume of an instance with weight 1.
            </p>
            <ul>
              <li><strong>Target use cases</strong>: Heterogeneous server environments combining differing CPU core counts or memory configurations.</li>
            </ul>
            <p><strong>Weights:</strong> S1 = 3, S2 = 1, S3 = 2</p>
            <p><strong>Routing Sequence:</strong> S1, S1, S1, S2, S3, S3, S1, S1, S1, S2, S3, S3, ...</p>

            <h4>3. Least Connections (Recommended for Long-Lived Connections)</h4>
            <p>
              Steers incoming requests to the backend server with the smallest count of active open connections.
            </p>
            <ul>
              <li><strong>Architectural value</strong>: Mitigates hotspots when transaction processing times vary significantly across requests.</li>
              <li><strong>Weighted formula</strong>: Computes effective load as <code>effective_load = active_connections / weight</code>, routing to the lowest resulting value.</li>
            </ul>
            <FormulaList items={[
              { label: "Server 1: 150 active connections, weight 3", formula: String.raw`\mathrm{effective\_load} = 150 / 3 = 50` },
              { label: "Server 2: 80 active connections, weight 1", formula: String.raw`\mathrm{effective\_load} = 80 / 1 = 80` },
              { label: "Server 3: 90 active connections, weight 2", formula: String.raw`\mathrm{effective\_load} = 90 / 2 = 45`, note: "Routed here because effective load is lowest." }
            ]} />

            <h4>4. IP Hash and Consistent Hashing</h4>
            <p>
              Calculates a deterministic hash from the client IP address to select the target server.
            </p>
            <ul>
              <li><strong>Session affinity</strong>: Requests originating from the same client always land on the same backend, providing session persistence without cookie inspection.</li>
              <li><strong>Consistent hashing optimization</strong>: Adding or removing servers remaps only a fraction of keys, preserving backend cache locality.</li>
              <li><strong>Target use cases</strong>: Caching layers and stateful services where memory locality directly influences latency.</li>
            </ul>

            <h4>5. Least Response Time</h4>
            <p>
              Monitors moving averages of backend response latency and active connection counts, directing traffic to the fastest responding node.
            </p>
            <ul>
              <li><strong>Performance tracking</strong>: Tracks exponential moving average round-trip times across backend health and request streams.</li>
              <li><strong>Target use cases</strong>: Geographically distributed or heterogeneous compute clusters where instance performance fluctuates.</li>
            </ul>

            <h4>6. Random and Power of Two Random Choices</h4>
            <p>
              Picks backend instances at random, producing a statistically uniform distribution at high traffic volumes.
            </p>
            <ul>
              <li><strong>Power of Two Random Choices</strong>: Picks two servers at random and dispatches the request to the one with fewer active connections.</li>
              <li><strong>Algorithmic efficiency</strong>: Reduces maximum load variance compared with naive random selection without requiring a global lock or global queue.</li>
            </ul>

            <h4>7. Consistent Hashing with Bounded Loads and Maglev</h4>
            <p>
              Enhances consistent hashing by capping the maximum requests permitted per server at <code>(1 + ε) * average_load</code>.
            </p>
            <ul>
              <li><strong>Spillover handling</strong>: If the primary hashed backend exceeds its capacity ceiling, the load balancer sequentially routes to the next server along the hash ring.</li>
              <li><strong>Production adoption</strong>: Maglev was developed by Google and is available in Envoy and other high-performance load balancing systems. Bounded-load spillover is an additional capacity policy rather than a property of basic table lookup.</li>
            </ul>
          </section>

          <section>
            <h3>Health Checks</h3>
            <p>
              Health checks isolate failing backend instances before client requests hit dead nodes, combining active probes with passive anomaly detection.
            </p>
            <p><strong>Active Health Checking:</strong> Evaluation Interval: Every 5 seconds.</p>
            <FlowList items={[
              { title: "Probe every backend", children: "For each backend server in pool, dispatch HTTP GET /health." },
              { title: "Evaluate the response", children: "If response 200 OK arrives within 2 seconds: Mark probe successful." },
              { title: "Mark failed backends unhealthy", children: "If 3 consecutive probes fail: Mark server UNHEALTHY and stop routing traffic. Detection completes within at most 15 seconds under the stated 5-second probe interval." },
              { title: "Restore recovered backends", children: "If 2 consecutive probes succeed while unhealthy: Mark server HEALTHY and resume traffic distribution." }
            ]} />
            <p><strong>Passive Health Checking (Outlier Detection):</strong></p>
            <ul>
              <li><strong>Traffic analysis</strong>: Observes real-time client transactions without injecting synthetic probe traffic.</li>
              <li><strong>Protocol-aware probes</strong>: For non-HTTP Layer 4 services, use TCP connect checks or protocol-specific probes instead of assuming an HTTP health endpoint.</li>
              <li><strong>Outlier threshold</strong>: If an instance returns 5xx error codes on more than 50% of sampled requests over a 30-second window after a sufficient sample count, the circuit breaker can mark the node unhealthy.</li>
              <li><strong>Hybrid strategy</strong>: Combines active synthetic probes for baseline availability verification with passive outlier detection for immediate incident containment.</li>
            </ul>
          </section>

          <section>
            <h3>Overload Protection, Retries, and SYN Flood Defense</h3>
            <p>Load balancers need explicit backpressure so a traffic spike does not turn proxy saturation into cascading backend failure.</p>
            <ul>
              <li><strong>Connection and queue limits</strong>: Enforce per backend and per client limits on concurrent connections, requests, and queued work. Shed load with bounded queues and fast failures instead of allowing unbounded memory growth.</li>
              <li><strong>Retry policy</strong>: Retry only safe or explicitly idempotent requests when a failure occurred before the backend could complete the operation. Use request identifiers so application-level deduplication can protect mutations that are intentionally retryable.</li>
              <li><strong>Circuit breaking</strong>: Temporarily stop sending traffic to overloaded or erroring backends and use slow start when capacity recovers.</li>
              <li><strong>SYN flood mitigation</strong>: Use SYN cookies or SYN proxying at the Layer 4 edge, connection rate limits, and upstream filtering when half-open connection pressure exceeds safe thresholds. Volumetric DDoS scrubbing remains an edge or WAF concern and is out of scope here.</li>
              <li><strong>Admission control</strong>: Prefer rejecting excess traffic with bounded error responses rather than allowing the load balancer or backend connection pools to become memory-bound.</li>
              <li><strong>Rate limiting</strong>: Apply token-bucket or leaky-bucket limits per client, API key, tenant, or connection class. Keep local enforcement on the fast path and use coordinated shared state only when a global quota is required.</li>
            </ul>
          </section>

          <section>
            <h3>High Availability via VRRP (Virtual Router Redundancy Protocol)</h3>
            <p>
              Virtual Router Redundancy Protocol (VRRP) maintains an active-passive load balancer pair sharing a common Virtual IP, enabling fast failover without cold-start delays. Existing NAT connections can still reset unless state is synchronized.
            </p>
            <ul>
              <li><strong>Primary node (Active)</strong>: Owns the Virtual IP (such as <code>10.0.0.1</code>), handles production traffic, and broadcasts VRRP heartbeats to the standby node every 1 second.</li>
              <li><strong>Standby node (Passive)</strong>: Monitors incoming heartbeats. If 3 consecutive heartbeats are missed in under 3 seconds, the standby promotes itself to active.</li>
              <li><strong>Gratuitous ARP failover</strong>: The newly promoted active node broadcasts gratuitous ARP frames across the local network switch to bind the Virtual IP to its MAC address.</li>
              <li><strong>Sub-second acceleration</strong>: For mission-critical environments, Bidirectional Forwarding Detection (BFD) pairs with VRRP to reduce detection windows below 500 milliseconds.</li>
            </ul>
            <CodeBlock language="text" code={vrrpDiagram} />
            <p><strong>Implementation:</strong> Managed by the Keepalived daemon running across both load balancer nodes.</p>
            <p><strong>Active-Active Alternative:</strong></p>
            <ul>
              <li><strong>DNS round robin</strong>: Publishes multiple load balancer IP addresses, allowing traffic to distribute across both active nodes simultaneously.</li>
              <li><strong>Failover latency constraint</strong>: If one node fails, DNS caching delays client traffic redirection until TTL expiry.</li>
              <li><strong>Anycast routing</strong>: Preferred approach where both load balancers announce the identical IP address via BGP, achieving automated network route convergence.</li>
            </ul>
          </section>

          <section>
            <h3>Connection Draining (Graceful Shutdown)</h3>
            <p>
              Connection draining allows backend instances to finish processing in-flight transactions before retirement, preventing dropped requests during software deployments.
            </p>
            <ol>
              <li>Stop assigning new incoming connections or requests to the target backend instance.</li>
              <li>Allow existing active TCP streams and in-flight HTTP transactions to finish within a configurable drain timeout window, typically 30 to 300 seconds. For HTTP keep-alive connections, stop accepting new requests and signal connection closure or HTTP/2 GOAWAY as appropriate.</li>
              <li>For long-lived WebSocket sessions, send an application-level reconnect signal and allow the client to establish a new session on a healthy backend.</li>
              <li>Once the drain timeout window expires, forcefully terminate any lingering idle or stalled connections using TCP FIN or RST flags.</li>
              <li>Safely deregister the backend instance from the active routing pool and shut down the host process.</li>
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
          <p>
            The load balancer control plane exposes administrative interfaces for registering backend targets, setting routing configurations, tuning health checks, and inspecting runtime cluster metrics. Administrative access should use strong authentication, role-based authorization, audit logging, and secret references rather than sending private TLS keys through configuration APIs.
          </p>
          <section>
            <h3>Control Plane API Signatures</h3>
            <CodeBlock language="typescript" code={loadBalancerApiSignatures} />
          </section>
          <section>
            <h3>Backend Management HTTP Endpoints</h3>
            <CodeBlock language="http" code={backendMgmtApi} />
          </section>
          <section>
            <h3>Load Balancer Configuration HTTP Endpoints</h3>
            <CodeBlock language="http" code={lbConfigApi} />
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
            The load balancer maintains state across three concerns: durable control-plane configuration, transient in-memory connection and affinity state, and optional shared metadata used during failover coordination.
          </p>
          <section>
            <h3>Configuration Control Plane and Versioned Rollout</h3>
            <p>Routing policy, backend membership, health settings, and certificates need a durable source of truth outside the packet data path. The control plane validates a new version, distributes an immutable snapshot to load balancer instances, activates it atomically, and retains the last known good version for rollback.</p>
            <CodeBlock language="yaml" code={configControlPlaneYaml} />
          </section>
          <section>
            <h3>Control Plane Security and Secrets</h3>
            <p>Configuration changes are administrative operations. Authenticate operators and automation with strong identity, authorize changes by role, audit every version change, and keep private TLS material in a KMS or HSM rather than in load balancer configuration payloads. Certificate rotation uses versioned secret references and an atomic data-plane reload so private keys do not travel through the configuration API.</p>
          </section>
          <section>
            <h3>Connection Tracking Table (Layer 4 NAT Mode)</h3>
            <AsciiDiagram diagram={connTable} />
          </section>
          <section>
            <h3>Session Affinity Store (Layer 7 Cookie and Redis Layout)</h3>
            <CodeBlock language="yaml" code={stickyStoreYaml} />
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
            Maintaining high availability requires systematic defenses against host failure, backend crashes, connection state loss, thundering herds, and load balancer saturation.
          </p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftTableRows}
          />
          <section>
            <h3>Graceful Backend Crash Detection and Recovery</h3>
            <h4>Timeline of Backend Failure Handling</h4>
            <FlowList items={[
              { title: "T=0s: Backend crashes", children: "Server 3 experiences a hardware crash." },
              { title: "T=0s: In-flight requests fail", children: "In-flight requests to Server 3 encounter connection reset, prompting the load balancer to retry idempotent requests on Server 1 or 2." },
              { title: "T=5s: First failed probe", children: "Active synthetic health check probe fails (first failed probe recorded)." },
              { title: "T=10s: Second failed probe", children: "Active synthetic health check probe fails (second failed probe recorded)." },
              { title: "T=15s: Backend marked unhealthy", children: "Active synthetic health check probe fails (third consecutive failure), causing Server 3 to be marked UNHEALTHY." },
              { title: "T=15s: Traffic shifted", children: "All subsequent incoming client traffic is dispatched exclusively to Server 1 and 2." }
            ]} />
            <h4>Passive Anomaly Detection Alternative</h4>
            <p><strong>T=0s to 2s:</strong> Over 50% of real client requests routed to Server 3 return 5xx server errors, causing outlier detection to trip the circuit breaker and mark Server 3 UNHEALTHY immediately.</p>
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
            Advanced architectures incorporate Global Server Load Balancing (GSLB), hardware-accelerated TLS termination, and decentralized sidecar proxies to eliminate single points of failure and scale across multiple geographical regions.
          </p>
          <section>
            <h3>Global Server Load Balancing (GSLB)</h3>
            <p>
              Global Server Load Balancing steers traffic across geographically distributed data centers to reduce latency and maintain business continuity:
            </p>
            <AsciiDiagram diagram={gslbDiagram} />
            <ul>
              <li><strong>GeoDNS routing</strong>: Resolves client domain queries to a regional endpoint selected from resolver location or client-subnet signals when available, subject to health checks and routing policy.</li>
              <li><strong>Automated failover</strong>: If a data center experiences a total failure, health monitoring purges its IP address from DNS records, redirecting subsequent traffic to surviving regions.</li>
              <li><strong>Operational use cases</strong>: Disaster recovery, latency optimization, and compliance with regional data sovereignty regulations.</li>
            </ul>
          </section>

          <section>
            <h3>TLS/SSL Termination</h3>
            <p>
              Terminating TLS connections at the load balancer provides centralized certificate administration and offloads cryptographic computation from backend fleets.
            </p>
            <CodeBlock language="text" code={tlsTermination} />
          </section>

          <section>
            <h3>Modern Load Balancers: Service Mesh</h3>
            <p>
              In modern microservices architectures, centralized load balancers can be augmented by decentralized sidecar proxies deployed alongside each container pod. For east-west traffic, sidecars can perform discovery, balancing, retries, and circuit breaking locally:
            </p>
            <p>Service A Instance -&gt; Envoy Sidecar Proxy -&gt; Envoy Sidecar Proxy -&gt; Service B Instance</p>
            <p>Each microservice container pod runs a dedicated Envoy sidecar handling:</p>
            <ol>
              <li>Client-side load balancing with latency-aware routing</li>
              <li>Dynamic service discovery via control plane integration</li>
              <li>Outlier detection and automated circuit breaking</li>
              <li>Request retries, timeouts, and deadline propagation</li>
              <li>Mutual TLS (mTLS) authentication and encryption between services</li>
              <li>Distributed tracing, metrics export, and access logging</li>
            </ol>
            <ul>
              <li><strong>Production implementations</strong>: Istio and Linkerd provide robust service mesh control planes.</li>
              <li><strong>Data plane engine</strong>: Envoy runs as an out-of-process sidecar proxy handling Layer 4 and Layer 7 traffic routing.</li>
              <li><strong>Reduces bottlenecks</strong>: Moves much of east-west load balancing, retries, and circuit breaking into the service data plane, reducing dependence on centralized internal proxy hops.</li>
            </ul>
          </section>

          <section>
            <h3>Comparison of LB Solutions</h3>
            <p>
              Production load balancing solutions balance throughput, Layer 7 feature richness, and operational complexity across distinct deployment models:
            </p>
            <ContentTable
              headers={["Solution", "Type", "Layer", "Scale", "Use Case"]}
              rows={lbComparisonRows}
            />
          </section>

          <section>
            <h3>Monitoring</h3>
            <p>
              Key telemetry signals required to maintain load balancer health and isolate degraded backend instances include:
            </p>
            <ul>
              <li><strong>Requests per second per backend</strong>: Detects traffic imbalances and uneven algorithm distribution.</li>
              <li><strong>Error rate per backend</strong>: Identifies failing servers and isolates 5xx server faults.</li>
              <li><strong>Latency percentiles (p50, p95, p99) per backend</strong>: Uncovers slow nodes and tail latency degradation.</li>
              <li><strong>Active connections per backend</strong>: Monitors connection pool saturation across upstream targets.</li>
              <li><strong>Load balancer CPU and memory</strong>: Ensures the load balancer itself does not become an operating bottleneck.</li>
              <li><strong>Health check success rate</strong>: Tracks flapping nodes and infrastructure health trends.</li>
              <li><strong>Connection queue depth</strong>: Measures incoming client requests queued while waiting for backend sockets.</li>
            </ul>
          </section>

          <section>
            <h3>25-Minute Interview Cheat Sheet</h3>
            <p>
              Begin by establishing the architectural boundary between Layer 4 transport forwarding and Layer 7 application routing. Layer 4 forwarding prioritizes raw packet throughput and minimal latency by routing on IP and port coordinates, whereas Layer 7 inspection enables path-based routing, TLS termination, and cookie-based sticky sessions. When presenting routing algorithms, distinguish between round robin for uniform stateless fleets, least connections for long-lived connections, and consistent hashing or Maglev tables for cache locality and stateful affinity. Emphasize that health checking must pair synthetic active probes with passive 5xx error monitoring so faulty nodes are isolated before traffic black-holes. For multi-datacenter scale, explain how Anycast BGP and GeoDNS guide traffic toward an appropriate healthy regional point of presence while connection draining minimizes avoidable disruption during continuous deployments.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50 and arch75 depth unless the interview targets staff level.</p>
                <ul className="minute-cut-list">
                  <li>Requirements clarification and Layer 4 vs Layer 7 scope (3 min)</li>
                  <li>Balancing algorithms and stateful session affinity (7 min)</li>
                  <li>Active vs passive health check mechanics (5 min)</li>
                  <li>TLS termination strategy vs passthrough (5 min)</li>
                  <li>Connection draining and high availability failover (5 min)</li>
                </ul>
              </li>
              <li>Clarify Layer 4 vs Layer 7 scope early because Layer 4 forwards packets by IP and port with minimal latency, whereas Layer 7 parses HTTP headers, URLs, and cookies to support path routing.</li>
              <li>Contrast core algorithms by explaining that round robin assumes homogeneous servers, least connections prevents overloading on long-lived connections, and consistent hashing preserves cache affinity.</li>
              <li>Detail health checks by combining active periodic probes with passive error detection, noting how grace periods during connection draining prevent dropping in-flight requests.</li>
              <li>Address TLS termination at the load balancer vs passthrough, noting that edge termination centralizes certificates and enables HTTP/2 multiplexing at the cost of additional cryptographic CPU load.</li>
              <li>Evaluate sticky session trade-offs between Layer 7 cookie injection and Layer 4 IP hashing, highlighting that IP hashing creates uneven hotspots when users sit behind corporate NAT gateways.</li>
              <li>Introduce Direct Server Return (DSR) as an optimization for Layer 4 architectures when egress response payload dwarfs inbound request volume.</li>
              <li>Highlight the pitfall of applying naive round robin across heterogeneous backend instances, which causes underpowered nodes to experience elevated p99 latencies.</li>
              <li>Explain overload protection with bounded queues, connection limits, safe retries, circuit breaking, and basic SYN flood defenses before treating volumetric DDoS scrubbing as an edge concern.</li>
            </ul>
          </section>

          <section>
            <h3>Related Problems and Concepts</h3>
            <p>
              Explore how load balancing algorithms, reverse proxies, and session management connect across core concepts and distributed system architectures:
            </p>
            <ul>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/14-load-balancing-algorithms" className="content-internal-link">
                  Load Balancing Algorithms
                </Link>
                {" "}: In-depth analysis of round robin, weighted least connections, and latency-based traffic scheduling.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/15-proxy-and-reverse-proxy-patterns" className="content-internal-link">
                  Proxy and Reverse Proxy Patterns
                </Link>
                {" "}: Forward proxies, reverse proxies, TLS termination, and edge traffic routing.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">
                  Consistent Hashing
                </Link>
                {" "}: Ring partitioning, virtual nodes, and bounded load algorithms for distributed affinity.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/02-api-rate-limiter" className="content-internal-link">
                  Design an API Rate Limiter
                </Link>
                {" "}: Protecting load balancers and backend services from traffic spikes and abusive clients.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/110-api-gateway-kong" className="content-internal-link">
                  Design an API Gateway (Kong)
                </Link>
                {" "}: Layer 7 routing, authentication, request transformation, and plugin ecosystems.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/27-distributed-cache" className="content-internal-link">
                  Design a Distributed Cache
                </Link>
                {" "}: Partitioning, cache locality, and load balancing across memory nodes.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/32-api-contract-and-integration-design" className="content-internal-link">
                  API Contract and Integration Design
                </Link>
                {" "}: Designing resilient ingress APIs, idempotent mutations, and graceful error envelopes.
              </li>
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
            Interviewers frequently evaluate trade-offs around routing algorithms, kernel network bottlenecks, and high availability tiers. Be prepared to compare round robin, least connections, and consistent hashing, explaining how each behaves when managing stateful WebSocket backends.
          </p>
          <section>
            <h3>Layer 4 vs Layer 7 Packet Path Walkthrough</h3>
            <h4>Layer 4 Load Balancer (NAT Mode) Packet Flow</h4>
            <FlowList items={[
              {
                title: "1. Client sends initial packet",
                children: <>Source: <code>198.51.100.5:4321</code>. Destination: <code>10.0.0.1:80</code> (Virtual IP).</>
              },
              {
                title: "2. Load balancer receives packet and selects Server 2 (10.0.1.6:8080)",
                children: <>Rewrites destination address from <code>10.0.0.1:80</code> to <code>10.0.1.6:8080</code> (Destination NAT). Rewrites the client source to <code>10.0.0.254:55000</code> (Source NAT) so the response returns through the LB. Stores flow mapping in connection table: <code>{"{198.51.100.5:4321, 10.0.0.1:80} -> {10.0.1.6:8080, 10.0.0.254:55000}"}</code>. Forwards packet to backend network with Source: <code>10.0.0.254:55000</code> and Destination: <code>10.0.1.6:8080</code>.</>
              },
              {
                title: "3. Server 2 produces response",
                children: <>Source: <code>10.0.1.6:8080</code>. Destination: <code>10.0.0.254:55000</code>.</>
              },
              {
                title: "4. Load balancer intercepts return packet and consults connection table",
                children: <>Reverses source and destination NAT, restoring the client-facing tuple: Source: <code>10.0.0.1:80</code>; Destination: <code>198.51.100.5:4321</code>. Forwards packet to client.</>
              }
            ]} />
            <p><strong>Client Transparency:</strong> Client communicates only with 10.0.0.1:80 and remains unaware of the internal backend topology.</p>
            <p><strong>Operational Trade-offs:</strong></p>
            <ul>
              <li><strong>Per-packet cost</strong>: Two address rewrites per packet (inbound DNAT and outbound SNAT).</li>
              <li><strong>Throughput</strong>: Kernel-level routing can process millions of packets per second with appropriately tuned hardware.</li>
              <li><strong>Bottleneck</strong>: The load balancer must process all inbound and outbound traffic, creating a bandwidth constraint for egress-heavy workloads such as media streaming.</li>
            </ul>

            <h4>Layer 4 Load Balancer (Direct Server Return / DSR Mode) Packet Flow</h4>
            <FlowList items={[
              {
                title: "1. Client sends initial packet",
                children: <>Source: <code>198.51.100.5:4321</code>. Destination: <code>10.0.0.1:80</code> (Virtual IP).</>
              },
              {
                title: "2. Load balancer receives packet and selects Server 2",
                children: "Rewrites the Layer 2 Ethernet frame MAC address to Server 2 MAC address. Leaves the Layer 3 IP headers completely unmodified. Packet arrives at Server 2 with Destination still set to 10.0.0.1:80. (Server 2 must have the Virtual IP configured on a local loopback interface with ARP disabled)."
              },
              {
                title: "3. Server 2 responds DIRECTLY to the client",
                children: "Source: 10.0.0.1:80 (Virtual IP). Destination: 198.51.100.5:4321. Return packets travel across the network switch directly to the client gateway, bypassing the load balancer entirely."
              }
            ]} />
            <p><strong>Operational Advantages:</strong></p>
            <ul>
              <li><strong>Asymmetric bandwidth optimization</strong>: In typical web traffic, incoming requests average 1 KB while outgoing responses exceed 100 KB.</li>
              <li>The load balancer avoids return-path processing, so in the illustrative 1 KB request vs 100 KB response mix it handles roughly 100x less response traffic than NAT mode.</li>
            </ul>
            <p><strong>Network Constraints:</strong> Classic ARP-based DSR typically requires the load balancer and backend servers to share a Layer 2 broadcast domain. Routed or tunneled DSR variants can relax this constraint. DSR still depends on the load balancer for the inbound path.</p>

            <h4>Layer 7 Load Balancer (Full Application Inspection) Request Flow</h4>
            <FlowList items={[
              {
                title: "1. Client initiates connection",
                children: <>Client conducts TLS handshake with the load balancer. The load balancer terminates TLS and decrypts HTTP payload. Parses request: <code>GET /api/v1/users/123</code> with <code>Host: api.example.com</code>.</>
              },
              {
                title: "2. Load balancer evaluates application routing rules",
                children: <>Path matches prefix <code>/api/v1/users/*</code> and routes to pool <code>user-service</code>. Least-connections algorithm selects Server 3 because it has the lowest active connection count.</>
              },
              {
                title: "3. Load balancer establishes an upstream TCP connection to Server 3",
                children: <>Source: <code>Load_Balancer_Internal_IP</code>. Destination: <code>10.0.1.7:8080</code>. Injects proxy headers: <code>X-Forwarded-For: 198.51.100.5</code>, <code>X-Forwarded-Proto: https</code>. Sends proxied request over a trusted private network or an HTTPS/mTLS upstream connection.</>
              },
              {
                title: "4. Server 3 processes request and replies to load balancer",
                children: "Load balancer receives upstream HTTP response, compresses payload where configured, re-encrypts over the client TLS session, and transmits response to client."
              }
            ]} />
            <p><strong>Operational Trade-offs:</strong></p>
            <ul>
              <li><strong>Overhead</strong>: Full TCP connection termination, TLS cryptographic decryption, and HTTP parsing on every request.</li>
              <li><strong>Throughput</strong>: Approximately 100K requests per second per instance in this illustrative comparison, vs millions of packets per second for tuned Layer 4 forwarding.</li>
              <li><strong>Capabilities</strong>: Enables content-based routing, header rewriting, response caching, compression, and Web Application Firewall inspection.</li>
            </ul>
          </section>

          <section>
            <h3>Connection Table Scaling</h3>
            <p>Scaling the Layer 4 NAT Connection Table:</p>
            <h4>Memory Footprint Calculation</h4>
            <p>At 10M concurrent connections with 128 bytes per connection state record:</p>
            <Formula>{String.raw`10{,}000{,}000\ \mathrm{connections} \times 128\ \mathrm{bytes} = 1.28\ \mathrm{GB\ RAM}`}</Formula>

            <h4>Connection Table Operations</h4>
            <ContentTable
              headers={["Operation", "Complexity and Trigger"]}
              rows={[
                { Operation: "Insert", "Complexity and Trigger": "O(1) hash table insertion upon receiving initial TCP SYN packet." },
                { Operation: "Lookup", "Complexity and Trigger": "O(1) hash lookup per packet indexed by 5-tuple: (src_ip, dst_ip, src_port, dst_port, protocol)." },
                { Operation: "Delete", "Complexity and Trigger": "O(1) removal upon TCP FIN/RST or inactivity timeout expiry." }
              ]}
            />

            <h4>Memory Bus and Cache Pressure</h4>
            <p>While 1.28 GB easily fits into physical RAM, a 10M-entry hash table causes continuous CPU L1/L2/L3 cache misses under random traffic access.</p>
            <p>Processing 1M packets per second requires 1M random memory lookups per second, which can create memory bus pressure and CPU cache thrashing under this access pattern.</p>

            <h4>High-Performance Solution: DPDK and XDP</h4>
            <ul>
              <li>DPDK can bypass the operating system network stack and process raw packets in user space using poll-mode drivers.</li>
              <li>XDP executes very early in the Linux networking path inside the kernel, reducing per-packet overhead without being a full user-space bypass.</li>
              <li>Pre-allocate connection table memory within huge pages (2 MB / 1 GB pages) to reduce Translation Lookaside Buffer (TLB) misses.</li>
              <li>Pin worker threads to dedicated CPU cores to reduce scheduler and context-switch overhead.</li>
            </ul>
            <p><strong>Result:</strong> Can target 10M+ packets per second on appropriately tuned commodity server hardware, depending on packet size, NIC, CPU, and rule complexity.</p>

            <h4>Connection Inactivity Timeouts</h4>
            <ContentTable
              headers={["State", "Illustrative Timeout"]}
              rows={[
                { State: "TCP Established state", "Illustrative Timeout": "300 seconds is an illustrative default." },
                { State: "TCP TIME_WAIT state", "Illustrative Timeout": "120 seconds is an illustrative value and is operating-system dependent." },
                { State: "UDP stream state", "Illustrative Timeout": "30 seconds is an illustrative default." }
              ]}
            />
            <p>Aggressive timeouts reclaim table capacity quickly, but risk resetting connections for slow or idle clients.</p>

            <h4>SNAT Port Exhaustion</h4>
            <p>NAT mode consumes source ports for each source-IP and destination tuple. At high fan-out, use multiple source IPs or equivalent port allocation strategies and monitor available SNAT ports to avoid ephemeral-port exhaustion.</p>

            <h4>Connection Table High Availability Synchronization</h4>
            <p>The active load balancer replicates active connection state records to the standby node through a dedicated low-latency state replication channel.</p>
            <p>A production design can target synchronization for more than 99% of established connection states, but any unsynchronized flows may still reset during failover. Any missing connection states receive TCP RST packets, prompting clean client-side reconnection.</p>
            <p>Under Direct Server Return (DSR), no return connection table is maintained at the load balancer, simplifying failover mechanics while the inbound path still depends on the active node.</p>
          </section>

          <section>
            <h3>Maglev Lookup and Bounded Load Spillover</h3>
            <h4>Limitations of Standard Ring Consistent Hashing</h4>
            <p>Standard hash rings can produce significant imbalance when a node sits after a large gap on the ring. For example, Server S3 might receive 40% of traffic while S1 and S2 each receive 30%.</p>
            <p>While adding virtual nodes improves balance, it requires 100 to 200 virtual nodes per server, increasing memory and requiring O(log N) binary searches per lookup.</p>

            <h4>Google Maglev Lookup Table Construction</h4>
            <p>Precompute a lookup table of prime size M, typically M = 65537 entries. Each backend server generates a deterministic permutation preference list across table indices:</p>
            <FormulaList items={[
              { formula: String.raw`\mathrm{preference}[i] = (\mathrm{offset} + i \times \mathrm{skip}) \bmod M` },
              { formula: String.raw`\mathrm{offset} = \mathrm{hash1}(\mathrm{backend\_name}) \bmod M` },
              { formula: String.raw`\mathrm{skip} = \mathrm{hash2}(\mathrm{backend\_name}) \bmod (M - 1) + 1` }
            ]} />

            <h4>Table Population Algorithm</h4>
            <p>Iterate round robin through all backend servers, allowing each server to claim its next preferred unoccupied table index until all M slots are filled:</p>
            <FlowList items={[
              { title: "Iteration 0", children: "Backend A claims its highest preference available slot." },
              { title: "Iteration 1", children: "Backend B claims its highest preference available slot." },
              { title: "Iteration 2", children: "Backend C claims its highest preference available slot." },
              { title: "Continue", children: "Continue round-robin allocation until all M slots are occupied." }
            ]} />

            <h4>Packet Routing Lookup</h4>
            <Formula>{String.raw`\mathrm{backend} = \mathrm{table}[\mathrm{hash}(\mathrm{5\text{-}tuple}) \bmod M]`}</Formula>

            <h4>Key Architectural Properties</h4>
            <ul>
              <li><strong>Minimal Disruption</strong>: Adding or removing 1 backend out of N instances moves only roughly 1/N of total table entries.</li>
              <li><strong>Near-Perfect Uniformity</strong>: Each backend receives approximately floor(M/N) or ceil(M/N) table entries for an evenly built table.</li>
              <li><strong>Sub-Microsecond Speed</strong>: Direct array indexing provides O(1) lookup time. A 65,537-entry table can remain cache-friendly when the stored backend reference is compact.</li>
            </ul>

            <h4>Bounded Loads Enforcement</h4>
            <p>Enforces a target upper load bound: no backend server should receive more than (1 + epsilon) * average_load, where epsilon is typically 0.25 (targeting a cap of 25% over average when capacity allows).</p>
            <FlowList items={[
              { title: "Check capacity", children: "If the hashed backend target exceeds its capacity bound, the load balancer walks sequentially to the next backend in the preference list." },
              { title: "Find available capacity", children: "Repeats until locating an instance operating below the capacity threshold." }
            ]} />
            <p><strong>Outcome:</strong> Limits workload skew while retaining the connection stability of consistent hashing. If every backend is at capacity, admission control and load shedding still protect the tier.</p>
          </section>

          <section>
            <h3>Defense in Depth: Reducing Single Points of Failure</h3>
            <h4>Tier 1: Local Active-Passive Redundancy (VRRP and Keepalived)</h4>
            <p>Two load balancer nodes share a common Virtual IP address (VIP). The active node processes all incoming network traffic. The passive standby node monitors the active instance using heartbeats sent every 1 second.</p>
            <p>If the active node fails, the passive node broadcasts a gratuitous ARP to claim the VIP within about 3 seconds. New connections resume through the same VIP. Established NAT flows can still reset unless connection state is synchronized.</p>
            <ul>
              <li><strong>Advantages</strong>: Simple and widely used operational model.</li>
              <li><strong>Trade-offs</strong>: Standby node remains idle during normal operations (50% hardware utilization), and failover can cause a 1 to 3 second drop in active TCP connections.</li>
            </ul>

            <h4>Tier 2: Active-Active Clustering with DNS Round Robin</h4>
            <p>Authoritative DNS returns multiple load balancer IP addresses (for example, 10.0.0.1 and 10.0.0.2). All load balancer nodes process production traffic simultaneously. If a node fails, automated DNS health probes remove the failing IP address from the record set.</p>
            <ul>
              <li><strong>Advantages</strong>: 100% hardware utilization across all provisioned nodes under normal operation.</li>
              <li><strong>Trade-offs</strong>: Recursive resolver and client DNS caching can delay failover until cached records expire, and DNS round robin does not adapt dynamically to backend load variations.</li>
            </ul>

            <h4>Tier 3: Anycast BGP Routing</h4>
            <p>Multiple load balancer clusters advertise the identical public IP address using Border Gateway Protocol (BGP). Internet routers select a path according to routing policy and network topology, which often brings traffic to a nearby healthy load balancer cluster. If an entire cluster fails, BGP route withdrawals cause upstream routers to reconverge traffic to the next nearest cluster.</p>
            <ul>
              <li><strong>Advantages</strong>: Automated, network-level failover within 10 to 30 seconds with natural geographic distribution.</li>
              <li><strong>Trade-offs</strong>: Requires BGP-capable network infrastructure, and convergence time depends on the network and policy configuration. The illustrative design assumes 10 to 30 seconds during routing shifts.</li>
            </ul>
            <p>Commonly used by large-scale edge networks and implemented by several infrastructure platforms. Cloud providers may abstract the same global routing ideas behind managed products.</p>

            <h4>Tier 4: Distributed Sidecar Data Plane (Service Mesh)</h4>
            <p>Augments centralized internal load balancing with decentralized Envoy sidecar proxies deployed alongside each application instance. Client applications dispatch requests to their local sidecar, which performs client-side load balancing, service discovery, and circuit breaking directly.</p>
            <ul>
              <li><strong>Advantages</strong>: Moves much of the east-west load balancing and resiliency work into the service data plane, reducing centralized proxy bottlenecks for internal traffic.</li>
              <li><strong>Trade-offs</strong>: Increases operational complexity and consumes additional CPU and memory resources per container pod.</li>
            </ul>
            <p>Commonly deployed in Kubernetes environments with service mesh control planes such as Istio or Linkerd.</p>
          </section>
        </div>
      ),
    },
  ],
};
