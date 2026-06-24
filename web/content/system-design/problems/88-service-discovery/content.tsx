import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";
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



const kafkaEventDesign = `Topic: service_discovery-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "service_discovery-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: service_discovery-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Service Discovery System: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrorsForProblem("88-service-discovery");
export const content: ProblemContent = {
  slug: "88-service-discovery",
  title: "Design a Service Discovery System",
  order: 88,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>High Availability</strong>: 99.999%: if discovery is down, no service can call another</li>
          <li><strong>Low Latency</strong>: Lookup in &lt; 1ms (client-side caching with server push)</li>
          <li><strong>Consistency</strong>: Eventually consistent with &lt; 5s propagation of changes</li>
          <li><strong>Scalability</strong>: 100K+ service instances, 1M+ lookups/sec</li>
          <li><strong>Fault Tolerance</strong>: Continue operating during network partitions</li>
          <li><strong>Zero Downtime</strong>: Rolling updates, cluster resizing without disruption</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <CapacityTable rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <>
          <p><em>A Consul-like service discovery system with a Raft-consistent registry, health checking by local agents, gossip-based anti-entropy, and client-side caching with watch support for instant updates.</em></p>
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
          <section>
            <h3>Server-Side vs Client-Side Discovery</h3>
            <ContentTable
              headers={["Approach", "How", "Pros", "Cons"]}
              rows={[
                { approach: "Server-Side (ELB/K8s Service)", how: "Client → LB → Backend", pros: "Client is simple (just knows LB address)", cons: "Extra hop, LB is bottleneck" },
                { approach: "Client-Side (Consul/Eureka) ⭐", how: "Client queries registry → picks instance directly", pros: "No extra hop, locality-aware decisions", cons: "Per-language library needed" },
                { approach: "Service Mesh (Envoy/Istio)", how: "Client → local Envoy sidecar → Backend", pros: "Language-agnostic, rich features", cons: "Sidecar resource overhead" },
                { approach: "Kubernetes DNS", how: "svc.namespace.svc.cluster.local → ClusterIP", pros: "Built-in, zero setup", cons: "Limited health checking, DNS caching" },
              ]}
            />
          </section>

          <section>
            <h3>Health Check Strategies</h3>
            <p><strong>Level 0: TCP Check</strong>: Is port open? Catches process crash. &lt; 1ms.</p>
            <p><strong>Level 1: HTTP Shallow ⭐</strong>: GET /healthz → 200. Catches HTTP server failure. &lt; 5ms.</p>
            <p><strong>Level 2: HTTP Deep</strong>: Checks DB connection, cache, external APIs. Catches dependency failures but risks cascading. 10-100ms.</p>
            <p><strong>Level 3: Liveness + Readiness (K8s)</strong>: /healthz/live (is process stuck?) vs /healthz/ready (can it handle traffic?). Service starting: live=true, ready=false. DB lost: live=true, ready=false. Deadlocked: live=false → K8s KILLS pod.</p>
            <p><strong>Recommendation</strong>: SD health check = Level 1 (shallow, every 5s). Application readiness = Level 2 (deep, every 30s). K8s liveness = Level 0 or 1. NEVER use deep health checks at high frequency with SD.</p>
          </section>

          <section>
            <h3>Anti-Entropy & Convergence</h3>
            <p>Consul uses SERF gossip protocol: nodes share state updates peer-to-peer. Anti-entropy sync every 30s: each agent syncs full state with servers. On conflict: latest write wins (LWW with Lamport timestamps). All nodes converge within seconds (&lt; 5s). Health checks are NOT centralized on servers: each local agent health-checks services on its node and gossips status to servers.</p>
          </section>

          <section>
            <h3>Graceful Deployment with Service Discovery</h3>
            <p><strong>Blue-Green</strong>: Deploy v2, register with tag "v2", gradually shift weight v1→v2, deregister v1. <strong>Canary</strong>: Register 1 canary with tag "canary", route 5% to canary via metadata, monitor, promote or deregister. <strong>Connection Draining</strong>: Before deregistration, mark as "draining": SD stops sending new requests, waits 30s for in-flight requests to complete, then fully deregisters.</p>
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
            <p>Defense layers: 1) Raft cluster with 5 nodes (tolerates 2 failures). 2) If majority lost → cluster read-only. 3) Clients use local cache → continue routing to last-known instances. 4) Client-side health checking as backup. 5) On recovery: services re-register. <strong>Key principle</strong>: Service-to-service calls must NOT depend on SD availability. Client caches must be robust enough to last through SD outages. Graceful degradation: stale routing &gt; no routing.</p>
          </section>

          <section>
            <h3>Race Conditions in Service Discovery</h3>
            <p><strong>Race 1: Stale Cache During Rolling Deployment</strong>: Service B1 deregisters, but A's cache still has B1 (TTL: 30s). A sends request to B1 → connection refused. Mitigation: client-side retry with next instance, circuit breaker, watch-based (not poll-based) cache refresh, and connection draining (B1 sends "draining" status before deregistering).</p>
            <p><strong>Race 2: Split-Brain During Network Partition</strong>: Minority partition (2/5) becomes read-only. Majority partition (3/5) elects new leader. Clients in minority serve stale but valid data. When partition heals: minority catches up via Raft log replay. Key: clients MUST work with stale data during partition.</p>
            <p><strong>Race 3: Zombie Instance</strong>: Process hangs but TCP port is open. Health check times out. After 3 consecutive timeouts → deregistered. Window: 30 seconds. Solution: passive health check (if actual request fails, immediately mark unhealthy) + shallow every 5s + deep every 30s.</p>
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
            <p>Every service maintains a LOCAL cache of SD data. Update strategy (layered): 1) <strong>WATCH</strong>: blocking query to Consul/etcd (instant notification on change, &lt; 100ms). 2) <strong>POLL</strong>: every 30s, full refresh as backup. 3) <strong>ON-FAILURE</strong>: if request to instance fails, immediately refresh cache for that service. 4) <strong>DISK</strong>: persist cache to disk on exit → load on restart (survives SD outage). Recommended: watch for real-time + TTL=120s as safety net.</p>
          </section>
          <section>
            <h3>Self-Registration vs Third-Party Registration</h3>
            <p><strong>Self-Registration</strong> (Eureka, Consul agent): Service registers itself on startup, sends heartbeats. ✅ Service knows its own state best. ❌ Every service needs registration logic. <strong>Third-Party Registration</strong> (Kubernetes, Registrator): External component watches for new instances and registers/deregisters on behalf of services. ✅ Services don't need discovery-aware code. ❌ Registrator is another component to manage.</p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Contrast discovery patterns: server-side (LB/K8s Service), client-side (Consul/Eureka), and service mesh (Envoy sidecar) — pick based on latency vs simplicity trade-off.</li>
              <li>Health check tiers: shallow HTTP <code>/healthz</code> every 5s for SD; deep dependency checks only at low frequency — never deep-check at SD cadence.</li>
              <li>Client-side cache with layered refresh: watch (blocking query) + poll backup + on-failure immediate refresh + disk persistence for SD outage survival.</li>
              <li>Connection draining before deregistration: mark instance as draining → stop new requests → wait 30s for in-flight → fully deregister.</li>
              <li>Raft-backed registry (Consul/etcd) tolerates node failures; clients must degrade gracefully to stale cache rather than fail entirely.</li>
              <li>DNS SRV records as a fallback interface — useful for legacy clients that cannot embed a discovery SDK.</li>
              <li>Common pitfall: deep health checks that verify database connectivity at 5s intervals — one DB blip deregisters all healthy instances and causes a cascading outage.</li>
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
            <p style={{ marginTop: "1rem" }}><strong>Level 2 (HTTP Deep)</strong>: 10-100ms, catches dependency failures but risks cascading (DB slow → all services marked unhealthy).</p>
            <p style={{ marginTop: "1rem" }}><strong>Level 3 (Liveness + Readiness)</strong>: K8s pattern. SD health check = Level 1. Application readiness = Level 2 (every 30s). K8s liveness = Level 0 or 1. NEVER use deep checks at high frequency.</p>
          </section>
        </div>
      ),
    },
  ],
};
