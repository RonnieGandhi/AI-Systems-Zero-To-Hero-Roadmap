import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "30-load-balancer",
  targetLevel: "senior",
  sheetGuidance: {
    arch25:
      "Classic infra question — distinguish L4 vs L7 clearly, explain consistent hashing for stateful backends, health check design, connection draining, and when sticky sessions help vs hurt.",
    arch50: "Add GSLB/DNS routing, TLS termination, weighted routing for canaries, and failure detection timing math.",
    arch75: "Staff: discuss anycast vs DNS GSLB, SYN flood handling, and load balancer as bottleneck at 1M+ conn/sec.",
  },
  preamble: {
    prompt:
      "Design a load balancer that distributes incoming traffic across a pool of backend servers. Support health checking, graceful connection draining during deploys, session affinity where needed, and both Layer 4 (TCP) and Layer 7 (HTTP) routing modes.",
    clarifyingQuestions: [
      {
        question: "L4 or L7 — or both?",
        why: "L4 for raw throughput (gaming, DB proxy); L7 for path-based routing, TLS, HTTP/2.",
      },
      {
        question: "Are backends stateful or stateless?",
        why: "Stateful requires sticky sessions or consistent hashing; stateless allows any algorithm.",
      },
      {
        question: "What's the connection rate and bandwidth?",
        why: "1M conn/sec drives kernel bypass (DPDK) vs software LB; bandwidth drives NIC sizing.",
      },
      {
        question: "Single region or global traffic?",
        why: "GSLB (GeoDNS/anycast) needed for multi-region; single region is simpler.",
      },
    ],
    inScope: [
      "L4 vs L7 load balancing",
      "Consistent hashing for session affinity",
      "Health checks (active/passive)",
      "Connection draining for zero-downtime deploys",
      "Sticky sessions (cookie-based and IP hash)",
      "Global Server Load Balancing (GSLB)",
    ],
    outOfScope: [
      "Building custom hardware LB ASIC",
      "Full service mesh (Istio) — mention as L7 evolution",
      "DDoS mitigation at edge (WAF/CDN layer)",
    ],
    assumptions: [
      "100K requests/sec peak, 500K concurrent connections",
      "Mixed stateless API (90%) and stateful WebSocket (10%)",
      "Backend pool: 50-500 instances with autoscaling",
      "99.99% LB availability (LB failure = total outage)",
    ],
  },
  probes: [
    {
      question: "L4 vs L7 — when do you use each?",
      answer:
        "L4 (Transport): operates on IP + port. No protocol awareness — forwards TCP/UDP packets. Pros: ultra-low latency (~10μs), high throughput (millions conn/sec), protocol-agnostic. Use for: database proxy, gaming UDP, internal service mesh data plane. L7 (Application): terminates HTTP, inspects headers/path/cookies. Pros: path-based routing (/api → service A, /web → service B), TLS termination, request rewriting, WAF integration. Cons: higher latency (~100μs), CPU for parsing. Use for: public API gateway, microservice routing. Hybrid: L4 LB (NLB) → L7 LB (ALB) → backends is common AWS pattern.",
      level: "senior",
    },
    {
      question: "How does consistent hashing work for load balancing?",
      answer:
        "Map backends and request keys (client IP, session ID, or hash of cookie) to a hash ring. Request routed to first backend clockwise from key hash. Backend add/remove remaps only ~1/N requests — critical for cache-heavy backends (avoids full cache invalidation on scale-out). Use 150 virtual nodes per backend for even distribution. Alternative: maglev hashing (Google) — faster lookup, better balance. Compare with round-robin (stateless, no affinity) and least-connections (dynamic load, no affinity). Consistent hash when: backend local cache benefits from key affinity (connection pools, session state).",
      level: "senior",
    },
    {
      question: "Design health checks — what makes a good one?",
      answer:
        "Active: LB sends HTTP GET /health every 5-10s. Mark unhealthy after 3 consecutive failures (15-30s to detect). Mark healthy after 2 consecutive successes (avoid flapping). Health endpoint must be cheap (no DB call ideally — or lightweight DB ping). Separate from readiness: /health = process alive; /ready = can serve traffic (DB connected). Passive: LB monitors actual request error rate — if backend returns 5xx on 50% of requests, drain it. Timing math: with 5s interval and 3 failures, worst-case 15s to detect dead backend — during which ~15s × RPS/backend requests hit dead node. Mitigation: faster interval (2s) for critical services, or outlier detection (Envoy).",
      level: "senior",
    },
    {
      question: "How does connection draining work during a deploy?",
      answer:
        "Goal: zero dropped connections during backend replacement. Process: (1) Mark backend as 'draining' — LB stops sending NEW connections but keeps existing alive. (2) Wait drain timeout (30-300s depending on longest request). (3) Force-close remaining connections. (4) Remove backend from pool. For K8s: preStop hook + terminationGracePeriodSeconds. For long-lived WebSocket: drain timeout must exceed max connection lifetime, or send reconnect signal to client. L7 draining is graceful (HTTP 503 + Retry-After). L4 draining: TCP FIN after timeout. Critical: health check must return 'draining' as healthy — otherwise LB kills connections immediately.",
      level: "senior",
    },
    {
      question: "Sticky sessions — cookie-based vs IP hash. Trade-offs?",
      answer:
        "Cookie-based (L7): LB inserts Set-Cookie: SERVERID=backend3. Pros: works behind NAT (many clients share IP). Cons: cookie manipulation risk; breaks if backend dies (must re-stick). IP hash (L4): hash(client_ip) % N. Pros: no cookie needed, works for non-HTTP. Cons: NAT breaks it (1000 users behind corporate NAT → one backend); backend add/remove remaps all IPs (unless consistent hash). Recommendation: prefer stateless backends + external session store (Redis). Use sticky only when unavoidable (WebSocket without shared state, legacy app). Sticky + autoscaling = problem: new backends get no traffic until cookies redistribute.",
      level: "staff",
    },
    {
      question: "How does GSLB route users to the nearest region?",
      answer:
        "Two approaches: (1) DNS GSLB: GeoDNS returns different A records based on client location (Route53 latency-based routing). TTL 30-60s. Pros: simple. Cons: DNS caching delays failover (60s+); client may ignore geo hint. (2) Anycast: same IP announced from multiple regions via BGP; network routes to nearest PoP. Pros: instant failover (BGP reconvergence ~30s); no DNS caching issue. Cons: complex ops; state must be regional. Health-check-based: GSLB probes each region's LB; removes unhealthy region from DNS/anycast. For active-active: each region serves local users; GSLB handles overflow to next-nearest. RTO for regional outage: DNS TTL (60s) or BGP reconvergence (30s).",
      level: "staff",
    },
    {
      question: "The load balancer itself becomes the bottleneck — what then?",
      answer:
        "Scale LB tier: (1) Horizontal: multiple LB instances behind ECMP (Equal-Cost Multi-Path) — same VIP, any LB handles any flow. (2) DNS round-robin across LB VIPs. (3) Kernel bypass: DPDK/XDP for 10M+ pps. (4) Hardware LB (F5) for 100Gbps+. (5) Move to service mesh data plane (Envoy sidecar) — distributes LB function to each node. Connection limits: each LB ~500K-1M concurrent conn — scale instances before hitting limit. SSL termination is CPU-heavy — offload to dedicated TLS termination layer or use TLS 1.3 session resumption.",
      level: "staff",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — Single L7 LB (nginx/HAProxy)",
      description:
        "Round-robin across static backend pool. HTTP health checks. TLS termination at LB. Sticky sessions via ip_hash for WebSocket.",
      components: ["nginx/HAProxy", "Round-robin", "HTTP health checks", "TLS termination", "ip_hash sticky"],
      trigger: "Need L4 for non-HTTP; multi-region routing; 100K+ RPS exceeds single LB",
    },
    {
      phase: "Phase 2 — L4 + L7 tier with autoscaling integration",
      description:
        "NLB (L4) → ALB (L7) → backends. Consistent hashing for cache affinity. Connection draining via K8s preStop. Weighted routing for canary deploys (90/10 split).",
      components: ["NLB + ALB", "Consistent hashing", "Connection draining", "Canary weights", "Autoscaling hooks"],
      trigger: "Global users need geo-routing; regional failover required",
    },
    {
      phase: "Phase 3 — Global anycast + service mesh",
      description:
        "Anycast VIP at edge PoPs. GSLB with health-check failover. Envoy sidecars for L7 per-service routing. ECMP for LB horizontal scaling. DPDK for packet processing.",
      components: ["Anycast GSLB", "Envoy mesh", "ECMP LB cluster", "DPDK", "Cross-region failover"],
      trigger: "Single-region LB at connection limit; need sub-ms routing decisions",
    },
  ],
  operational: {
    slos: [
      { metric: "LB availability", target: "99.99%", rationale: "LB down = entire service down" },
      { metric: "Request routing latency overhead", target: "< 1ms p99", rationale: "LB adds hop — must be negligible vs app latency" },
      { metric: "Unhealthy backend detection time", target: "< 30s", rationale: "Faster = less traffic to dead nodes" },
      { metric: "Connection drain success rate", target: "100%", rationale: "Zero dropped connections during deploys" },
    ],
    incidents: [
      {
        scenario: "Backend flapping — alternates healthy/unhealthy",
        detection: "Backend join/leave events > 10/min; error rate oscillates",
        mitigation: "Increase health check threshold (3→5 failures); increase interval (5→10s); investigate backend OOM/GC pauses causing slow health response",
      },
      {
        scenario: "All traffic routed to one backend (sticky session storm)",
        detection: "One backend at 100% CPU, others idle; corporate NAT IP identified",
        mitigation: "Switch from IP hash to cookie-based sticky; or disable sticky and migrate state to Redis; add backends to consistent hash ring",
      },
      {
        scenario: "Regional LB failure during peak",
        detection: "GSLB health check fails; DNS still resolving to dead region",
        mitigation: "Remove region from GSLB pool; TTL-dependent failover to secondary region; pre-warm secondary region capacity for 2× overflow",
      },
    ],
    costDrivers: [
      "LB instances: 4-8 large instances for HA ≈ $5-10K/month",
      "Cross-AZ traffic: LB ↔ backend bandwidth (often free within AZ, charged cross-AZ)",
      "TLS certificates and HSM for key management",
    ],
    multiRegion:
      "GSLB routes to nearest healthy region. Each region has independent LB + backend pool. Failover: GSLB removes unhealthy region; clients retry (DNS TTL delay). Active-active preferred over active-passive for LB tier — no cold standby delay.",
  },
};
