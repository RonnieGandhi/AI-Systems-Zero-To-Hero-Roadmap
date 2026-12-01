import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Services", calculation: "Given", value: "5,000 distinct names" },
  { metric: "Instances (total)", calculation: "Given", value: "100,000" },
  { metric: "Registrations / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "50 (deploys, autoscaling)" },
  { metric: "Health checks / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "10K/sec" },
  { metric: "Lookups / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "1M (with client caching, most served locally)" },
  { metric: "Watch subscribers", calculation: "Given", value: "50K (one per client instance)" },
  { metric: "Metadata per instance", calculation: "Given", value: "~500 bytes" },
];



const kafkaEventDesign = `Topic: service-registration-events
  Partitions: 32 (partition by service_name — preserves per-service ordering)
  Events: REGISTER, DEREGISTER, HEARTBEAT_MISSED, INSTANCE_UNHEALTHY, INSTANCE_HEALTHY
  Retention: 7 days (audit + post-mortem replay)
  Producers: Service Registry on Raft commit
  Consumers: mesh control-plane sync (Istio/Linkerd), CMDB audit sink, PagerDuty on mass dereg

Topic: service-catalog-changes
  Low volume; schema/version metadata updates
  Consumers: client SDK config refresh, deployment pipeline validators

Registration path: instance POST /register → Raft write → push watch to subscribers (< 100ms)
  Kafka is audit + cross-system fan-out only — live lookups use watch/long-poll, not Kafka`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "88-service-discovery",
  quickCard: {
    kind: "hld",
    archetype: "A Consul-like registry where client caches absorb most lookups, Raft guards registrations, and clients keep routing on stale data when the registry is down.",
    decisions: [
      { choice: "Client-side discovery over a load balancer or mesh", why: "No extra hop and locality-aware picks, at the cost of a discovery library per language." },
      { choice: "Raft-backed registry on 5 servers", why: "It tolerates 2 failures, and a minority partition goes read-only instead of splitting the brain." },
      { choice: "Local agents run shallow `/healthz` checks and gossip status", why: "Checks stay off the servers. Deep dependency checks at this cadence let one DB blip deregister every healthy instance." },
      { choice: "Layered client cache refresh", why: "Blocking-query watch for fast updates, a poll as backup, refresh on request failure, and a disk copy to survive a registry outage." },
      { choice: "DNS SRV for legacy clients, API with watch for SDKs", why: "DNS is universal but TTL-stale and carries no tags or weights, which canary routing needs." },
    ],
    numbers: [
      { label: "registered instances", value: "100,000" },
      { label: "lookup rate, mostly from cache", value: "1M lookups/sec" },
      { label: "health checks per second", value: "10K/sec" },
      { label: "availability target", value: "99.999%" },
    ],
    failures: [
      { what: "Network partition triggers a Raft leader election", fix: "The 3 of 5 majority elects a new leader, the minority stays read-only, and clients keep routing on cached data until it heals." },
      { what: "Synchronized cache expiry causes a lookup spike", fix: "Add ±10% jitter to the TTL, stagger client refreshes and coalesce identical requests on the server." },
      { what: "Ghost instances stay registered after an unclean node death", fix: "TTL-based auto-deregister removes them, and a connection failure makes the client refresh that service immediately." },
    ],
    followUps: [
      "Watch subscribers grow from 50K to 500K. What breaks first and what do you change?",
      "How do you roll out a canary or blue-green deploy without dropping in-flight requests?",
      "How do you federate discovery across datacenters while preferring local instances?",
    ],
  },
  category: "infrastructure",
  difficulty: "medium",
  companies: ["HashiCorp", "Netflix", "AWS", "Google"],
  relatedConcepts: ["28-gossip-protocol", "14-load-balancing-algorithms", "15-proxy-and-reverse-proxy-patterns", "04-scaling-0-to-1m-users"],
  seniorDepth: {
    "slug": "88-service-discovery",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Client-side discovery with local cache + watch. Health checks by local agents.",
      "arch50": "5K services, 100K instances, 1M lookups/sec (mostly cached). Raft-consistent registry.",
      "arch75": "Gossip anti-entropy, DNS SRV fallback, stale entry eviction, self-registration with TTL."
    },
    "preamble": {
      "prompt": "Design a Consul-like service discovery system for 5,000 services with 100,000 instances, serving 1M lookups/sec (mostly from client cache) with health checking and watch-based updates.",
      "clarifyingQuestions": [
        { "question": "Client-side discovery (app picks instance) or server-side (load balancer proxy)?", "why": "Client-side scales lookups to clients; server-side centralizes routing but is a bottleneck." },
        { "question": "DNS-based, API-based, or both?", "why": "DNS has TTL caching (stale); API with watch gives instant updates but requires SDK." },
        { "question": "Who owns health checks, a central server or a local agent?", "why": "10K health checks/sec; local agent per node avoids central bottleneck." },
        { "question": "For multi-datacenter, do we use a single global registry or one per DC?", "why": "A global registry adds cross-DC latency on writes, while per-DC registries give eventual cross-DC consistency." }
      ],
      "inScope": [
        "Client-side vs server-side discovery",
        "Health check mechanisms",
        "DNS-based vs registry (Consul/etcd)",
        "Self-registration",
        "Stale entry eviction",
        "Capacity estimation with shown math"
      ],
      "outOfScope": [
        "Full service mesh control plane",
        "Application business logic in downstream services",
        "Building a custom service registry from scratch when managed options exist"
      ],
      "assumptions": [
        "Clarify scale (DAU, QPS, data volume) for service discovery in the first 5 minutes",
        "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
        "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
      ]
    },
    "probes": [
      { "question": "How would you design Client-side vs server-side discovery?", "answer": "Invariant: clients always route to a healthy instance. Client-side: SDK caches service catalog locally, picks instance via round-robin/weighted/latency. 1M lookups/sec but 99% served from local cache (50K watch subscribers refresh on change). Server-side (API gateway proxy): central LB picks the instance, which is simpler but becomes a bottleneck at 1M/sec. Client-side scales horizontally with client count.", "level": "senior" },
      { "question": "How would you design health check mechanisms?", "answer": "Invariant: unhealthy instances removed within seconds. Local Consul agent per node: HTTP /health every 10s. After 3 consecutive failures the instance is marked critical, and it is deregistered after 30s. TCP check for non-HTTP services. Passive checks from real traffic supplement active. 10K health checks/sec across 100K instances. Alert on flapping (up/down cycles > 5/min).", "level": "senior" },
      { "question": "How would you design DNS-based vs registry (Consul/etcd)?", "answer": "Invariant: services discoverable by both legacy DNS clients and modern SDKs. DNS SRV records such as _service._tcp.consul resolve to instances. TTL 30s (stale window). API: GET /v1/health/service/payments + long-poll watch for changes. Raft-backed registry (Consul) for strong consistency on registration. etcd alternative for K8s-native deployments. DNS for legacy; API+watch for low-latency updates.", "level": "senior" },
      { "question": "How would you design self-registration?", "answer": "Invariant: new instances appear in catalog within 5s of startup. Service registers on boot: PUT /v1/agent/service/register with TTL check. Agent sends a TTL heartbeat every 10s, and missing 3 deregisters the instance. Graceful shutdown: explicit deregister. 50 registrations/sec (deploys + autoscaling). Anti-entropy via gossip ensures catalog consistency across servers.", "level": "staff" },
      { "question": "How would you design stale entry eviction?", "answer": "Invariant: clients never connect to dead instances. TTL-based: an instance with no heartbeat for 30s is auto-deregistered. Client-side: cache entry TTL 60s with jitter (±10%); on miss, refresh from server. Watch stream pushes removals in < 1s. Gossip anti-entropy between Consul servers reconciles stale state. Alert on catalog size drift between servers.", "level": "staff" },
      { "question": "What is the first thing that breaks as traffic grows 10x?", "answer": "Watch subscriber fan-out. 50K subscribers becomes 500K, so each catalog change triggers 500K push notifications. Fix: coalesce updates (batch changes every 100ms), use gossip for cross-server sync instead of push-all, shard catalog by datacenter. Alert on watch push latency > 1s.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1: Static DNS", "description": "DNS SRV records with 30s TTL. Manual registration. Health checks via external monitor.", "components": ["DNS server", "Manual service registry", "External health monitor"], "trigger": "Deploy frequency exceeds DNS TTL staleness tolerance" },
      { "phase": "Phase 2: Dynamic registry", "description": "Consul with Raft, local agents, self-registration, health checks. Client-side discovery with watch.", "components": ["Consul Raft cluster", "Local agents", "Client SDK with cache", "Watch/long-poll API"], "trigger": "100K instances or 1M lookups/sec exceeds DNS capacity" },
      { "phase": "Phase 3: Multi-DC federation", "description": "Per-DC Consul clusters with WAN gossip. Cross-DC service mesh integration. DNS + API discovery.", "components": ["WAN gossip federation", "Cross-DC health checks", "Service mesh integration", "Catalog sharding by DC"], "trigger": "Multi-region deployment or cross-DC service calls" }
    ],
    "operational": {
      "slos": [
        { "metric": "Registration propagation", "target": "< 5 seconds", "rationale": "50 registrations/sec; new instances must be discoverable quickly after deploy" },
        { "metric": "Health check detection", "target": "< 30 seconds to deregister", "rationale": "3 failed checks x 10s interval; clients must stop routing to dead instances" },
        { "metric": "Client cache hit rate", "target": "> 99%", "rationale": "1M lookups/sec with 99% cache hit = 10K server lookups/sec" },
        { "metric": "Catalog consistency", "target": "< 1s drift between servers", "rationale": "Gossip anti-entropy must converge quickly" }
      ],
      "incidents": [
        { "scenario": "Raft leader election during network partition", "detection": "Raft leader loss; write operations fail; split-brain risk", "mitigation": "Raft requires quorum (3/5 servers); minority partition becomes read-only; auto-re-elect when partition heals" },
        { "scenario": "Thundering herd on cache expiry", "detection": "Lookup RPS spike every 60s (synchronized TTL expiry)", "mitigation": "TTL jitter ±10%; client-side staggered refresh; server-side request coalescing" },
        { "scenario": "Ghost instances after unclean node failure", "detection": "Health checks timeout but registration persists; traffic to dead IP", "mitigation": "TTL-based auto-deregister (30s); client-side connection failure triggers cache refresh" }
      ],
      "costDrivers": ["Consul server cluster (Raft quorum nodes)", "Local agent footprint (100K instances)", "Gossip bandwidth between servers", "Watch subscriber connection management (50K long-polls)"],
      "multiRegion": "Per-datacenter Consul cluster with WAN gossip for cross-DC catalog federation. Clients prefer local DC instances (latency-aware routing). Cross-DC health checks with higher timeout tolerance. DNS scoped per DC."
    }
  },
  title: "Design a Service Discovery System",
  order: 88,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by confirming client-side vs server-side discovery and health-check depth. Ask about namespaces, watch/subscribe semantics, and DNS vs API-based lookup.</p>
          <ul>
            <li>Services register themselves on startup (name, address, port, health endpoint, metadata)</li>
            <li>Services deregister on shutdown (graceful) or get auto-deregistered on failure</li>
            <li>Clients look up healthy instances of a service by name</li>
            <li>Health checking: periodic checks (HTTP, TCP, gRPC) to detect unhealthy instances</li>
            <li>Support for multiple environments/namespaces (prod, staging, per-tenant)</li>
            <li>Service metadata: version, region, weight, canary flags</li>
            <li>Watch/subscribe: clients get notified of changes (new instances, removals)</li>
            <li>DNS-based and API-based discovery</li>
            <li>Load balancing integration: return instances in weighted/round-robin order</li>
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
          <p>Your interviewer will care most about five-nines availability and sub-millisecond lookups. If discovery is down, no service can call another, so client-side caching with server push is the standard answer.</p>
          <ul>
            <li><strong>High Availability</strong>: 99.999%: if discovery is down, no service can call another</li>
            <li><strong>Low Latency</strong>: Lookup in &lt; 1ms (client-side caching with server push)</li>
            <li><strong>Consistency</strong>: Eventually consistent with &lt; 5s propagation of changes</li>
            <li><strong>Scalability</strong>: 100K+ service instances, 1M+ lookups/sec</li>
            <li><strong>Fault Tolerance</strong>: Continue operating during network partitions</li>
            <li><strong>Zero Downtime</strong>: Rolling updates, cluster resizing without disruption</li>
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
          <p>Run this math before you size the registry cluster. Service instances and lookup QPS tell you cache hit ratio needs; health-check frequency drives agent CPU on each node.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <>
          <p>Walk your interviewer through the registry and health-check loop first. The design is a Consul-like service discovery system with a Raft-consistent registry, health checking by local agents, gossip-based anti-entropy, and client-side caching with watch support for instant updates. I draw registration, health probing, and client watch as three separate flows.</p>
          <AsciiDiagram diagram={architectureAscii} />
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: client-side vs server-side discovery is the first fork, because Consul/Eureka vs load-balancer fronting changes latency and failover.</p>
          </div>

          <p>I start with server-side vs client-side discovery because it determines whether clients talk to a load balancer or pick instances directly.</p>
          <section>
            <p>Client-side discovery with Consul or Eureka is the interview default because it adds no extra hop and allows locality-aware routing.</p>
            <h3>Server-Side vs Client-Side Discovery</h3>
            <ContentTable
              headers={["Approach", "How", "Pros", "Cons"]}
              rows={[
                { approach: "Server-Side (ELB/K8s Service)", how: "Client calls the LB, which forwards to the Backend", pros: "Client is simple (just knows LB address)", cons: "Extra hop, LB is bottleneck" },
                { approach: "Client-Side (Consul/Eureka) ⭐", how: "Client queries registry, then picks an instance directly", pros: "No extra hop, locality-aware decisions", cons: "Per-language library needed" },
                { approach: "Service Mesh (Envoy/Istio)", how: "Client calls the local Envoy sidecar, which forwards to the Backend", pros: "Language-agnostic, rich features", cons: "Sidecar resource overhead" },
                { approach: "Kubernetes DNS", how: "svc.namespace.svc.cluster.local resolves to the ClusterIP", pros: "Built-in, zero setup", cons: "Limited health checking, DNS caching" },
              ]}
            />
          </section>

          <section>
            <p>Health check depth is a common trap. Use shallow HTTP checks every 5s for SD, and never use deep dependency checks at high frequency.</p>
            <h3>Health Check Strategies</h3>
            <p><strong>Level 0: TCP Check</strong>: Is port open? Catches process crash. &lt; 1ms.</p>
            <p><strong>Level 1: HTTP Shallow ⭐</strong>: GET /healthz returns 200. Catches HTTP server failure. &lt; 5ms.</p>
            <p><strong>Level 2: HTTP Deep</strong>: Checks DB connection, cache, external APIs. Catches dependency failures but risks cascading. 10-100ms.</p>
            <p><strong>Level 3: Liveness + Readiness (K8s)</strong>: /healthz/live (is process stuck?) vs /healthz/ready (can it handle traffic?). Service starting: live=true, ready=false. DB lost: live=true, ready=false. Deadlocked: live=false, so K8s KILLS the pod.</p>
            <p><strong>Recommendation</strong>: SD health check = Level 1 (shallow, every 5s). Application readiness = Level 2 (deep, every 30s). K8s liveness = Level 0 or 1. NEVER use deep health checks at high frequency with SD.</p>
          </section>

          <section>
            <h3>Anti-Entropy & Convergence</h3>
            <p>Consul uses SERF gossip protocol: nodes share state updates peer-to-peer. Anti-entropy sync every 30s: each agent syncs full state with servers. On conflict: latest write wins (LWW with Lamport timestamps). All nodes converge within seconds (&lt; 5s). Health checks are NOT centralized on servers: each local agent health-checks services on its node and gossips status to servers.</p>
          </section>

          <section>
            <h3>Graceful Deployment with Service Discovery</h3>
            <p><strong>Blue-Green</strong>: Deploy v2, register with tag "v2", gradually shift weight from v1 to v2, deregister v1. <strong>Canary</strong>: Register 1 canary with tag "canary", route 5% to canary via metadata, monitor, promote or deregister. <strong>Connection Draining</strong>: Before deregistration, mark as "draining": SD stops sending new requests, waits 30s for in-flight requests to complete, then fully deregisters.</p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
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
          <section>
            <CodeBlock language="text" code={`# Registration
PUT /v1/agent/service/register
{
  "id": "payment-svc-i-abc123",
  "name": "payment-svc",
  "address": "10.0.1.42",
  "port": 8080,
  "tags": ["v2.3.1", "canary"],
  "meta": {"region": "us-east", "weight": "100"},
  "check": {
    "http": "http://10.0.1.42:8080/healthz",
    "interval": "10s",
    "timeout": "3s",
    "deregister_critical_service_after": "60s"
  }
}

# Deregistration
PUT /v1/agent/service/deregister/{service_id}

# Lookup healthy instances
GET /v1/health/service/{service_name}?passing=true&near=_agent&tag=v2.3.1

# Watch for changes (long-poll / blocking query)
GET /v1/health/service/{service_name}?passing=true&index=42&wait=30s
→ Returns immediately if index > 42 (changes occurred)
→ Blocks up to 30s if no changes

# DNS interface
dig payment-svc.service.consul SRV
→ 1 0 8080 i-abc123.node.dc1.consul.
→ 1 0 8080 i-def456.node.dc1.consul.`} />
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
          <section>
            <h3>Service Registry (In-Memory + Raft-Replicated)</h3>
            <CodeBlock language="json" code={`{
  "services": {
    "payment-svc": {
      "instances": {
        "payment-svc-i-abc123": {
          "id": "payment-svc-i-abc123",
          "address": "10.0.1.42",
          "port": 8080,
          "tags": ["v2.3.1", "canary"],
          "meta": {"region": "us-east", "weight": "100"},
          "health": "passing",
          "last_heartbeat": "2026-03-14T10:05:00Z",
          "registered_at": "2026-03-14T08:00:00Z",
          "check": {
            "type": "http",
            "endpoint": "http://10.0.1.42:8080/healthz",
            "interval_sec": 10,
            "consecutive_failures": 0
          }
        }
      }
    }
  }
}`} />
          </section>
          <section>
            <h3>Consul vs etcd vs ZooKeeper Comparison</h3>
            <ContentTable
              headers={["Feature", "Consul", "etcd", "ZooKeeper"]}
              rows={[
                { feature: "Consensus", c: "Raft", e: "Raft", z: "ZAB" },
                { feature: "Health checks", c: "✅ Built-in", e: "❌ Must build", z: "❌ Must build" },
                { feature: "DNS interface", c: "✅ Built-in", e: "❌ External", z: "❌ External" },
                { feature: "Multi-DC", c: "✅ WAN gossip", e: "❌ Single cluster", z: "❌ Single cluster" },
                { feature: "Watch", c: "Long-poll", e: "gRPC watch", z: "ZooKeeper watches" },
                { feature: "Used by", c: "HashiCorp stack", e: "Kubernetes", z: "Kafka, HBase" },
              ]}
            />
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
          <section>
            <h3>SD Cluster Failure</h3>
            <p>Defense layers: 1) Raft cluster with 5 nodes (tolerates 2 failures). 2) If majority is lost, the cluster becomes read-only. 3) Clients use their local cache and continue routing to last-known instances. 4) Client-side health checking as backup. 5) On recovery: services re-register. <strong>Key principle</strong>: Service-to-service calls must NOT depend on SD availability. Client caches must be robust enough to last through SD outages. Graceful degradation: stale routing &gt; no routing.</p>
          </section>

          <section>
            <h3>Race Conditions in Service Discovery</h3>
            <p><strong>Race 1: Stale Cache During Rolling Deployment</strong>: Service B1 deregisters, but A's cache still has B1 (TTL: 30s). A sends a request to B1 and gets a connection refused. Mitigation: client-side retry with next instance, circuit breaker, watch-based (not poll-based) cache refresh, and connection draining (B1 sends "draining" status before deregistering).</p>
            <p><strong>Race 2: Split-Brain During Network Partition</strong>: Minority partition (2/5) becomes read-only. Majority partition (3/5) elects new leader. Clients in minority serve stale but valid data. When partition heals: minority catches up via Raft log replay. Key: clients MUST work with stale data during partition.</p>
            <p><strong>Race 3: Zombie Instance</strong>: Process hangs but TCP port is open. Health check times out. After 3 consecutive timeouts, the instance is deregistered. Window: 30 seconds. Solution: passive health check (if actual request fails, immediately mark unhealthy) + shallow every 5s + deep every 30s.</p>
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
          <section>
            <h3>Client-Side Caching: How It Actually Works</h3>
            <p>Every service maintains a LOCAL cache of SD data. Update strategy (layered): 1) <strong>WATCH</strong>: blocking query to Consul/etcd (instant notification on change, &lt; 100ms). 2) <strong>POLL</strong>: every 30s, full refresh as backup. 3) <strong>ON-FAILURE</strong>: if request to instance fails, immediately refresh cache for that service. 4) <strong>DISK</strong>: persist the cache to disk on exit and load it on restart (survives SD outage). Recommended: watch for real-time + TTL=120s as safety net.</p>
          </section>
          <section>
            <h3>Self-Registration vs Third-Party Registration</h3>
            <p><strong>Self-Registration</strong> (Eureka, Consul agent): Service registers itself on startup, sends heartbeats. ✅ Service knows its own state best. ❌ Every service needs registration logic. <strong>Third-Party Registration</strong> (Kubernetes, Registrator): External component watches for new instances and registers/deregisters on behalf of services. ✅ Services don't need discovery-aware code. ❌ Registrator is another component to manage.</p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Discovery patterns: server-side vs client-side vs mesh (5 min)</li>
                  <li>Health check tiers: shallow /healthz every 5s (6 min)</li>
                  <li>Client cache: watch + poll + on-failure refresh (5 min)</li>
                  <li>Connection draining before deregistration (5 min)</li>
                  <li>Raft-backed registry tolerates node failures (4 min)</li>
                </ul>
              </li>
              <li>Contrast discovery patterns: server-side (LB/K8s Service), client-side (Consul/Eureka), and service mesh (Envoy sidecar), and pick based on the latency vs simplicity trade-off.</li>
              <li>Health check tiers: shallow HTTP <code>/healthz</code> every 5s for SD, with deep dependency checks only at low frequency and never at SD cadence.</li>
              <li>Client-side cache with layered refresh: watch (blocking query) + poll backup + on-failure immediate refresh + disk persistence for SD outage survival.</li>
              <li>Connection draining before deregistration: mark the instance as draining, stop new requests, wait 30s for in-flight requests, and then fully deregister.</li>
              <li>Raft-backed registry (Consul/etcd) tolerates node failures, and clients must degrade gracefully to stale cache rather than fail entirely.</li>
              <li>DNS SRV records as a fallback interface, which is useful for legacy clients that cannot embed a discovery SDK.</li>
              <li>Common pitfall: deep health checks that verify database connectivity at 5s intervals, where one DB blip deregisters all healthy instances and causes a cascading outage.</li>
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
          <p>Service discovery trades consistency against availability, with a CP registry on one side and AP gossip with stale cache fallback on the other.</p>
          <section>
            <h3>DNS-Based vs API-Based Service Discovery</h3>
            <ContentTable
              headers={["Aspect", "DNS-Based", "API-Based ⭐"]}
              rows={[
                { aspect: "Universality", dns: "✓ Every language supports DNS natively", api: "✗ Requires client library per language" },
                { aspect: "Data richness", dns: "✗ IP + port only (SRV records help)", api: "✓ Full metadata: tags, health, weight" },
                { aspect: "Freshness", dns: "✗ DNS caching (TTL-dependent)", api: "✓ Instant via long-poll/watch" },
                { aspect: "Smart routing", dns: "✗ Round-robin only", api: "✓ Weighted, canary, version-based" },
              ]}
            />
            <p>Recommendation: Use DNS for simple cases (Kubernetes internal). Use API for microservices with advanced routing needs. Many systems use both: DNS for initial discovery, API for watch/health.</p>
          </section>

          <section>
            <h3>Health Check Depth Spectrum</h3>
            <p><strong>Level 0 (TCP)</strong>: &lt; 1ms, catches process crash.</p>
            <p style={{ marginTop: "1rem" }}><strong>Level 1 ⭐ (HTTP Shallow)</strong>: &lt; 5ms, catches HTTP failure. Safe for SD at 5s intervals.</p>
            <p style={{ marginTop: "1rem" }}><strong>Level 2 (HTTP Deep)</strong>: 10-100ms, catches dependency failures but risks cascading (when the DB is slow, all services get marked unhealthy).</p>
            <p style={{ marginTop: "1rem" }}><strong>Level 3 (Liveness + Readiness)</strong>: K8s pattern. SD health check = Level 1. Application readiness = Level 2 (every 30s). K8s liveness = Level 0 or 1. NEVER use deep checks at high frequency.</p>
          </section>
          <section>
            <h3>Kubernetes EndpointSlice</h3>
            <p>
              In Kubernetes, the legacy Endpoints object scaled poorly (one object per Service, full rewrite on every pod change).
              <strong>EndpointSlice</strong> shards endpoints into slices of up to 100 backends each, reducing apiserver churn at 10K+ pod fleets.
              kube-proxy or CNI dataplane watches EndpointSlices directly; CoreDNS resolves <code>svc.namespace.svc.cluster.local</code> to ClusterIP while the dataplane load-balances to slice endpoints.
              For headless services or gRPC long-lived connections, clients may watch EndpointSlices via the discovery API for instant endpoint updates without DNS TTL delay.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
