import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Services", calculation: "Given", value: "5,000 distinct names" },
  { metric: "Instances (total)", calculation: "Given", value: "100,000 (about 20 per service)" },
  { metric: "Nodes running a local agent", calculation: "Assumption, about 10 instances per node", value: "10,000" },
  { metric: "Registry data size", calculation: "100,000 x ~500 bytes", value: "~50 MB, fits in memory on every server" },
  { metric: "Registrations / sec", calculation: "Assumption for peak rolling deploys and autoscaling, the average is far lower", value: "50" },
  { metric: "Health checks / sec", calculation: "100,000 instances / 10s interval, run by local agents", value: "10K (about 1 per agent per second)" },
  { metric: "Lookups / sec", calculation: "Given, including client cache hits", value: "1M" },
  { metric: "Lookups reaching the servers", calculation: "1M x (1 - 99% cache hit)", value: "10K / sec (about 100 MB/sec at ~10 KB per answer)" },
  { metric: "Watch subscribers", calculation: "Given, one stream per client instance", value: "50K (about 10K per server on 5 servers)" },
  { metric: "Average watchers per service", calculation: "50K clients x ~20 services each / 5,000 services", value: "~200" },
  { metric: "Watch pushes / sec at peak", calculation: "50 changes/sec x ~200 watchers", value: "~10K" },
];



const kafkaEventDesign = `Topic: service-registration-events
  Partitions: 32 (keyed by service_name, which preserves per-service ordering)
  Events: REGISTER, DEREGISTER, INSTANCE_UNHEALTHY, INSTANCE_HEALTHY
  Retention: 7 days (audit and post-mortem replay)
  Producers: the registry, after a change commits in Raft
  Consumers: audit sink, alerting on mass deregistration, mesh sync adapters

Topic: service-catalog-changes
  Low volume, schema and version metadata updates
  Consumers: client SDK config refresh, deployment pipeline validators

Registration path: instance PUT /v1/agent/service/register, then a Raft write, then a push to watchers (about 100ms)
  Kafka is for audit and cross-system fan-out only. Live lookups use watch streams and never touch Kafka`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "88-service-discovery",
  quickCard: {
    kind: "hld",
    archetype: "A Consul-like registry where client caches absorb most lookups, Raft guards registrations, and clients keep routing on stale data when the registry is down.",
    decisions: [
      { choice: "Client-side discovery over a load balancer or mesh", why: "No extra hop and locality-aware picks, at the cost of a discovery library per language." },
      { choice: "Raft-backed registry on 5 servers", why: "It tolerates 2 failures, and a minority partition cannot commit writes, so it cannot split the brain." },
      { choice: "Local agents run shallow `/healthz` checks every 10s", why: "Servers only see status changes. Deep dependency checks at this cadence let one DB blip mark every instance critical." },
      { choice: "Layered client cache refresh", why: "Blocking-query watch for fast updates, a poll as backup, refresh on request failure, and a disk copy to survive a registry outage." },
      { choice: "DNS SRV for legacy clients, API with watch for SDKs", why: "DNS is universal but TTL-stale and carries no tags or weights, which canary routing needs." },
    ],
    numbers: [
      { label: "registered instances", value: "100,000" },
      { label: "lookup rate, mostly from cache", value: "1M lookups/sec" },
      { label: "health checks per second", value: "10K/sec" },
      { label: "availability target for lookups", value: "99.999%" },
    ],
    failures: [
      { what: "Network partition triggers a Raft leader election", fix: "The 3 of 5 majority elects a new leader, the minority cannot commit writes, and clients keep routing on cached data until it heals." },
      { what: "Synchronized cache expiry causes a lookup spike", fix: "Add ±10% jitter to the poll interval, stagger client refreshes and coalesce identical requests on the server." },
      { what: "Ghost instances stay registered after an unclean node death", fix: "Gossip failure detection and the check-critical timeout remove them, and a connection failure makes the client refresh that service immediately." },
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
      "arch25": "Client-side discovery with a local cache and a watch, a Raft-backed registry on 5 servers, and health checks run by a local agent on each node.",
      "arch50": "Do the math: 100,000 instances, 10K health checks per second spread over agents, 1M lookups per second with a 99% cache hit so only 10K reach the servers, 50K watch streams, and a ~50 MB catalog.",
      "arch75": "Add the staff points: survive a registry outage on stale data, protect against mass false unhealthy marks, handle zombie and ghost instances, fan-out of watch pushes for hot services, and federation across datacenters."
    },
    "preamble": {
      "prompt": "Design a Consul-like service discovery system for 5,000 services and 100,000 instances. It serves 1M lookups per second (mostly from client caches), runs health checks and pushes changes to about 50K watching clients.",
      "clarifyingQuestions": [
        { "question": "Is discovery client-side (the caller picks an instance) or server-side (a load balancer or mesh picks)?", "why": "Client-side discovery adds no hop and allows locality-aware picks, but needs a library per language. Server-side or mesh routing is language agnostic but adds a hop and shifts the bottleneck to the proxy." },
        { "question": "Do callers use DNS, an API, or both?", "why": "DNS works for every language but is stale for the length of its TTL and carries no tags or weights. An API with watch gives updates in about 100ms and supports canary routing, but needs an SDK." },
        { "question": "Who runs health checks, a central service or a local agent?", "why": "100,000 instances checked every 10 seconds is 10K checks per second. Spread over about 10,000 node agents that is 1 check per agent per second, while a central checker would be a bottleneck and a single point of failure." },
        { "question": "One global registry or one per datacenter?", "why": "A global Raft group makes every write pay cross-datacenter latency. Per-datacenter clusters keep writes local and federate lookups, at the price of eventual cross-datacenter consistency." }
      ],
      "inScope": [
        "Client-side, server-side and mesh discovery trade-offs",
        "Registration, deregistration and connection draining",
        "Health checks by local agents and passive failure detection",
        "A Raft-backed catalog with watch (blocking query) and DNS interfaces",
        "Client cache layers and behavior during a registry outage",
        "Federation across datacenters"
      ],
      "outOfScope": [
        "The full service mesh control plane",
        "Business logic inside the services being discovered",
        "Authentication and authorization policy between services",
        "Writing a consensus protocol from scratch"
      ],
      "assumptions": [
        "5,000 services and 100,000 instances, about 20 instances per service and about 500 bytes of metadata each, so a catalog of about 50 MB",
        "About 10 instances per node, so 10,000 local agents",
        "50 registrations per second at the peak of a rolling deploy",
        "1M lookups per second with a 99% client cache hit, so 10K per second reach the servers",
        "50K watch streams and about 20 watched services per client, so about 200 watchers per service on average",
        "99.999% availability for lookups (served from local caches), with registry writes allowed to be less available"
      ]
    },
    "probes": [
      { "question": "Client-side, server-side or mesh discovery, and why?", "answer": "Client-side. The SDK caches the catalog and picks an instance by weighted round robin or latency, so there is no extra hop. 1M lookups per second is mostly local, and only about 10K per second reach the servers. A load balancer in the path would have to carry all the traffic and becomes the bottleneck and a single point of failure. The cost is a discovery library per language and slow client upgrades. Teams with many languages use the mesh sidecar for the same job, trading an extra proxy hop for uniform behavior. Kubernetes DNS is enough when you only need round robin to ready pods.", "level": "senior" },
      { "question": "How do health checks work, and how fast is a dead instance removed?", "answer": "The local agent on each node runs a shallow HTTP /healthz check every 10 seconds with a 3s timeout. Three consecutive failures mark the instance critical in about 30 seconds, and queries for passing instances stop returning it. The registry fully deregisters it 60 seconds later. 100,000 instances at a 10 second interval is 10K checks per second, but they are spread over about 10,000 agents, and servers only see status changes. A TCP check covers non-HTTP services. We also use passive signals, so a failed real request makes the client skip that instance at once. The trade-off is detection speed against false positives and check load.", "level": "senior" },
      { "question": "DNS or API-based lookup? What are the numbers on staleness?", "answer": "Offer both. DNS SRV (for example payment-svc.service.consul) gives every legacy client a way in and returns only healthy instances with ports, but a client may cache an answer for the TTL, which we set to 5 seconds. DNS carries no tags or weights, so canary and version routing cannot use it. The API plus watch is for SDKs. GET /v1/health/service/payment-svc?passing=true&index=42&wait=30s blocks until the index changes, so a change reaches a client in about 100ms. Use DNS where a few seconds of staleness is fine and the API where you need weights, tags and fast removal.", "level": "senior" },
      { "question": "Walk me through registering and deregistering an instance during a rolling deploy.", "answer": "On boot the instance waits for its own readiness, then registers with name, address, port, tags and a check definition. The change commits in Raft and is pushed to watchers in about 100ms, well inside the 5 second target. On SIGTERM the instance first marks itself draining, so clients stop sending new requests, waits 30 seconds for in-flight calls and for clients that poll every 30s, then deregisters and exits. If it crashes instead, the critical check removes it after about 90 seconds in total and clients retry another instance meanwhile. At 50 registrations per second the Raft cost is trivial.", "level": "senior" },
      { "question": "How does the client cache work, and what happens when the registry is down?", "answer": "The cache has four layers. A blocking-query watch updates it within about 100ms. A poll every 30 seconds with ±10% jitter is the backup. A failed request to an instance triggers an immediate refresh of that service. The cache is written to disk on exit so a restarted client can start without the registry. During a registry outage clients keep routing on the last known data, because a stale route beats no route. Stale entries are not expired by TTL while the registry is unreachable. The risk is routing to a dead instance, which the per-instance circuit breaker and retry on another instance contain.", "level": "senior" },
      { "question": "How does the registry stay consistent, and what happens in a network partition?", "answer": "Five servers form a Raft group, so a write needs 3 acknowledgements and the group tolerates 2 failures. The leader serializes registrations, which is easily enough for 50 writes per second. In a 3/2 partition the majority elects a leader and the 2 server minority cannot commit writes, so there is no split brain. Clients can still read from minority servers if they allow stale reads, and they keep their caches. That is a CP choice for the catalog with an AP experience for callers, because lookups never wait on consensus. After the partition heals, the minority replays the Raft log and catches up in seconds.", "level": "staff" },
      { "question": "A database blip makes the health checks fail. How do you avoid deregistering every instance?", "answer": "First, the check stays shallow, so a database blip does not fail /healthz and instances keep serving. Deep dependency checks run at 30 second intervals as readiness only, not as discovery checks. Second, we add a guard on the read path similar to Envoy's panic threshold, which defaults to 50%. If fewer than half of a service's instances are passing, clients receive all of them, because sending traffic to a degraded instance is better than sending none. Third, we alert when more than 20% of one service goes critical inside a minute, since that pattern means a shared cause, not many independent failures.", "level": "staff" },
      { "question": "How do you handle zombie and ghost instances?", "answer": "A ghost is registered but dead, for example after a node loses power. Gossip failure detection between agents notices a lost node within seconds and marks all of its services unavailable, well before the 30 second check timeout. A zombie keeps its port open but hangs, so a TCP check passes. Only an HTTP check with a 3s timeout finds it, after 3 failures or about 30 seconds. Passive detection is faster, because the first failed request makes the client mark that instance bad locally and skip it, and outlier detection ejects it after 5 consecutive 5xx. Each layer covers a window the others miss.", "level": "staff" },
      { "question": "How do you run this across multiple datacenters?", "answer": "Run one Raft cluster per datacenter and federate them over a WAN link, so local writes never wait on cross-datacenter latency. A lookup returns local healthy instances first. It falls back to a remote datacenter only when too few local instances are passing, which keeps latency low and avoids a surprise cross-region bill. Cross-datacenter checks use longer timeouts. The cost is that a remote catalog is eventually consistent, and a datacenter outage drops its instances from remote answers only after the remote checks catch up. DNS is scoped per datacenter, for example payment-svc.service.dc1.consul.", "level": "staff" },
      { "question": "What breaks first as the fleet grows 10x?", "answer": "Watch fan-out on hot services. Today 50K watchers average 200 per service, so 50 changes per second cause about 10K pushes per second. A core service such as auth is watched by nearly all 50K clients, so one change pushes 50K notifications at once, and each client then re-queries, so 50K lookups hit 5 servers together. At 10x that is 500K. We coalesce changes into 100ms batches, serve watch and lookup traffic from followers with stale reads, put a local agent cache between SDKs and servers, and add jitter to refreshes. Alert when push latency passes 1 second.", "level": "staff" }
    ],
    "evolution": [
      { "phase": "Phase 1: Static DNS", "description": "SRV or A records with a 30 second TTL, manual registration and an external health monitor. Fine for dozens of services.", "components": ["DNS server", "Manual service list", "External health monitor"], "trigger": "Deploys happen more often than the DNS TTL can tolerate" },
      { "phase": "Phase 2: Dynamic registry", "description": "A 5 server Raft registry, local agents that self-register and check health every 10s, and client-side discovery with watch and a disk-backed cache.", "components": ["Raft registry on 5 servers", "Local agents", "Client SDK with layered cache", "Blocking query watch API"], "trigger": "100,000 instances or 1M lookups per second outgrows DNS" },
      { "phase": "Phase 3: Multi-datacenter federation", "description": "A registry per datacenter, WAN federation, local-first lookups with remote fallback and mesh integration. Watch fan-out is coalesced and served from followers.", "components": ["WAN federation", "Cross-datacenter checks", "Mesh integration", "Follower reads and batching"], "trigger": "Multiple regions or calls across datacenters" }
    ],
    "operational": {
      "slos": [
        { "metric": "Registration propagation to watchers", "target": "< 5 seconds, typically about 100ms", "rationale": "New instances must be discoverable soon after a deploy at up to 50 registrations per second" },
        { "metric": "Dead instance stops receiving traffic", "target": "About 30 seconds, full deregistration after about 90 seconds", "rationale": "3 failed checks at a 10s interval, then a 60s critical timeout before deregistration" },
        { "metric": "Client cache hit rate", "target": "> 99%", "rationale": "At 1M lookups per second, a 99% hit rate leaves 10K per second on the servers" },
        { "metric": "Follower lag behind the Raft leader", "target": "< 1 second", "rationale": "Stale reads from followers are safe only while they stay close to the leader" }
      ],
      "incidents": [
        { "scenario": "Raft leader loss during a network partition", "detection": "No leader, write errors rising and an election in progress", "mitigation": "The 3 of 5 majority elects a leader, the minority stays read-only, and clients keep routing on cached data until the partition heals" },
        { "scenario": "Thundering herd on cache refresh", "detection": "Lookup rate spikes every 30 seconds from synchronized polls", "mitigation": "Jitter the poll interval by ±10%, stagger client refreshes and coalesce identical requests on the server" },
        { "scenario": "Ghost instances after an unclean node failure", "detection": "Checks time out but the registration remains and traffic reaches a dead IP", "mitigation": "Gossip failure detection plus the critical-check deregistration remove it, and a client connection failure triggers an immediate refresh of that service" }
      ],
      "costDrivers": ["5 registry servers sized for a 50 MB catalog and 10K lookups per second", "Agent footprint on 10,000 nodes", "Gossip and WAN federation bandwidth", "Memory for 50K watch streams"],
      "multiRegion": "Each datacenter runs its own registry cluster, federated over a WAN link. Clients prefer local instances and fall back to a remote datacenter only when too few local ones are passing, cross-datacenter checks use longer timeouts, and DNS is scoped per datacenter."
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
          <p>We are building the phone book of a microservice fleet. Instances register themselves, the system checks their health, and callers ask where a healthy copy of a service lives. Confirm client-side versus server-side discovery first, then ask about namespaces, watch semantics and DNS versus API lookup. A related problem is <Link prefetch={false} href="/system-design/problems/106-distributed-coordination-zookeeper" className="content-internal-link">Design a Distributed Coordination Service (ZooKeeper)</Link>, which solves a neighboring need.</p>
          <ul>
            <li>Services register on startup (name, address, port, health check, metadata)</li>
            <li>Services deregister on graceful shutdown and are auto-deregistered on failure</li>
            <li>Clients look up healthy instances of a service by name</li>
            <li>Health checks (HTTP, TCP, gRPC) detect unhealthy instances</li>
            <li>Namespaces for prod, staging and per-tenant separation</li>
            <li>Metadata such as version, region, weight and canary flags</li>
            <li>Watch: clients are notified of new and removed instances</li>
            <li>DNS-based and API-based discovery</li>
            <li>Return instances in weighted or locality-aware order</li>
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
          <p>Your interviewer will care most about availability, because if discovery is down no service can call another. The answer is that lookups come from a local cache, so they stay up even when the registry is not.</p>
          <ul>
            <li><strong>High availability</strong>: 99.999% for lookups, which are served from local caches</li>
            <li><strong>Low latency</strong>: lookup in under 1ms from the client cache, with server push for changes</li>
            <li><strong>Eventual consistency</strong>: changes reach clients within 5 seconds, typically about 100ms</li>
            <li><strong>Scalability</strong>: 100,000 instances and 1M lookups per second</li>
            <li><strong>Fault tolerance</strong>: keep routing during network partitions and registry outages</li>
            <li><strong>Zero downtime</strong>: rolling upgrades and cluster resizing without disruption</li>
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
          <p>The catalog is small, so the math is about traffic and fan-out. Lookup rate and cache hit ratio decide how much reaches the servers, and the health check rate decides how many agents share the work.</p>
          <CapacityTable rows={capacityRows} />
          <p>The takeaway is that a 50 MB catalog and 10K server lookups per second are easy for 5 servers. The hard parts are keeping caches fresh and the burst of pushes when a popular service changes.</p>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <>
          <p>Draw three flows separately. Registration goes from an instance through its local agent to the Raft-backed servers. Health checking is done by the local agent, which reports only status changes. Lookups come from the client cache, which a watch keeps fresh. The design is Consul-like, with 5 Raft servers, gossip between agents for membership and failure detection, and client-side caching.</p>
          <AsciiDiagram diagram={architectureAscii} />
          <p>For related building blocks see <Link prefetch={false} href="/system-design/core-concepts/28-gossip-protocol" className="content-internal-link">Gossip Protocol</Link> and <Link prefetch={false} href="/system-design/problems/84-distributed-consensus-raft-paxos" className="content-internal-link">Design a Distributed Consensus System (Raft / Paxos)</Link>.</p>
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
            <p className="text-sm text-muted">In the room: client-side versus server-side discovery is the first fork, because Consul or Eureka versus a load balancer in front changes latency and failover.</p>
          </div>

          <section>
            <h3>Server-Side vs Client-Side Discovery</h3>
            <p>Client-side discovery with Consul or Eureka is the interview default because it adds no extra hop and allows locality-aware routing. This decides whether callers talk to a load balancer or pick instances directly. For balancing choices after discovery see <Link prefetch={false} href="/system-design/core-concepts/14-load-balancing-algorithms" className="content-internal-link">Load Balancing Algorithms</Link>.</p>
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
            <h3>Health Check Strategies</h3>
            <p>Health check depth is a common trap. Discovery checks should be shallow, and deep dependency checks should never run at discovery frequency.</p>
            <p><strong>Level 0: TCP check</strong>. Is the port open? It catches a process crash and takes under 1ms.</p>
            <p><strong>Level 1: HTTP shallow ⭐</strong>. GET /healthz returns 200. It catches an HTTP server failure and takes under 5ms.</p>
            <p><strong>Level 2: HTTP deep</strong>. It checks the database, cache and external APIs. It catches dependency failures but risks cascading, and takes 10 to 100ms.</p>
            <p><strong>Level 3: liveness and readiness (Kubernetes)</strong>. /healthz/live asks whether the process is stuck, and /healthz/ready asks whether it can handle traffic. A starting service has live true and ready false. A service that lost its database has live true and ready false. A deadlocked service has live false, so Kubernetes kills the pod.</p>
            <p><strong>Recommendation</strong>: the discovery check is Level 1, every 10 seconds with a 3 second timeout, and three failures mark it critical. Application readiness is Level 2 every 30 seconds. Kubernetes liveness is Level 0 or 1. The local agent runs these checks and sends the registry only status changes, so the servers do not carry the 10K checks per second.</p>
          </section>

          <section>
            <h3>Anti-Entropy and Convergence</h3>
            <p>The catalog is replicated by Raft, so server copies stay in step within about 100ms. Gossip is used for something different, and mixing the two up is a common mistake.</p>
            <p>Consul agents use a Serf-based gossip protocol for membership and failure detection. When a node stops answering, its peers notice within seconds and the servers mark all of its services unavailable. Separately, each agent owns the state of the services on its node and periodically syncs it to the servers (anti-entropy), which repairs any update that was lost. Health checks are not centralized, because each local agent checks the services on its own node.</p>
          </section>

          <section>
            <h3>Graceful Deployment with Service Discovery</h3>
            <p><strong>Blue-green</strong>: deploy v2, register it with the tag v2, gradually shift weight from v1 to v2, then deregister v1. <strong>Canary</strong>: register one canary with the tag canary, route 5% to it through metadata, watch the metrics, then promote or deregister. <strong>Connection draining</strong>: before deregistering, mark the instance as draining so discovery stops sending new requests, wait 30 seconds for in-flight requests and slow caches, and then fully deregister.</p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Kafka carries audit and cross-system events. It is never on the lookup path.</p>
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
            <h3>Registration, Lookup and Watch</h3>
            <p>These calls follow Consul's HTTP API. Lookups and watches use the same endpoint, and the watch is a blocking query with an index.</p>
            <CodeBlock language="http" code={`# Registration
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

# Watch for changes (blocking query)
GET /v1/health/service/{service_name}?passing=true&index=42&wait=30s
  returns immediately if the index moved past 42
  blocks up to 30s if nothing changed

# DNS interface
dig payment-svc.service.consul SRV
  1 0 8080 i-abc123.node.dc1.consul.
  1 0 8080 i-def456.node.dc1.consul.`} />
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
            <p>The catalog lives in memory on every server and is replicated through the Raft log. At about 500 bytes per instance, 100,000 instances take about 50 MB.</p>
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
            <p>Pick the product by what you would otherwise have to build. Consul ships discovery features, while etcd and ZooKeeper give you a consistent store to build them on.</p>
            <ContentTable
              headers={["Feature", "Consul", "etcd", "ZooKeeper"]}
              rows={[
                { feature: "Consensus", c: "Raft", e: "Raft", z: "ZAB" },
                { feature: "Health checks", c: "✅ Built-in", e: "❌ Must build (leases help)", z: "❌ Must build (ephemeral nodes help)" },
                { feature: "DNS interface", c: "✅ Built-in", e: "❌ External", z: "❌ External" },
                { feature: "Multi-DC", c: "✅ WAN federation", e: "❌ Single cluster", z: "❌ Single cluster" },
                { feature: "Watch", c: "Blocking query", e: "gRPC watch", z: "ZooKeeper watches" },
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
            <h3>Registry Cluster Failure</h3>
            <p>Defense comes in layers. First, the Raft cluster has 5 nodes and tolerates 2 failures. Second, if the majority is lost, the cluster cannot commit writes, although servers can still answer stale reads. Third, clients use their local cache and keep routing to the last known instances. Fourth, client-side health signals and a circuit breaker (see <Link prefetch={false} href="/system-design/problems/85-circuit-breaker" className="content-internal-link">Design a Circuit Breaker</Link>) protect against dead entries. Fifth, on recovery the agents re-sync their services. The key principle is that service-to-service calls must not depend on registry availability, so stale routing is better than no routing.</p>
          </section>

          <section>
            <h3>Race Conditions in Service Discovery</h3>
            <p><strong>Race 1, stale cache during a rolling deploy.</strong> Instance B1 deregisters, but A's cache still lists it. A sends a request and gets connection refused. Mitigation is a client retry on the next instance, a circuit breaker, watch-based refresh instead of polling, and connection draining so B1 stops taking new traffic 30 seconds before it exits.</p>
            <p><strong>Race 2, split brain during a partition.</strong> The minority side (2 of 5) cannot commit writes, and the majority side (3 of 5) elects a new leader. Clients on the minority side serve stale but valid data. When the partition heals, the minority catches up by replaying the Raft log. Clients must work with stale data during the partition.</p>
            <p><strong>Race 3, zombie instance.</strong> The process hangs but its TCP port is open. The HTTP check times out, and after 3 consecutive failures (about 30 seconds) the instance is marked critical. To shrink that window, a failed real request makes the client skip the instance at once (passive check), and the shallow HTTP check runs every 10 seconds, with a deep readiness check every 30 seconds.</p>
            <p><strong>Race 4, mass false unhealthy.</strong> A shared dependency blip fails every deep check at the same moment and the whole service looks dead. Shallow checks prevent most of it. As a second guard, when fewer than half of a service's instances are passing, clients receive all instances (similar to Envoy's default panic threshold of 50%), because routing to degraded instances beats routing to none.</p>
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
            <p>Every service keeps a local cache of discovery data, updated in four layers. The <strong>watch</strong> is a blocking query that delivers a change in about 100ms. The <strong>poll</strong> is a full refresh every 30 seconds with ±10% jitter, as a backup. The <strong>on-failure refresh</strong> re-fetches a service as soon as a request to one of its instances fails. The <strong>disk copy</strong> is written on exit and loaded on restart, so a client can start while the registry is down. We do not expire entries by TTL while the registry is unreachable, because stale routing is better than none.</p>
          </section>
          <section>
            <h3>Self-Registration vs Third-Party Registration</h3>
            <p><strong>Self-registration</strong> (Eureka, Consul agent) means the service registers itself on startup and sends heartbeats. The service knows its own state best, but every service needs registration logic. <strong>Third-party registration</strong> (Kubernetes, Registrator) means an external component watches for new instances and registers or deregisters them on their behalf. Services need no discovery-aware code, but the registrar is another component to run.</p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Discovery patterns: server-side vs client-side vs mesh (5 min)</li>
                  <li>Health check tiers: shallow /healthz every 10s (6 min)</li>
                  <li>Client cache: watch + poll + on-failure refresh (5 min)</li>
                  <li>Connection draining before deregistration (5 min)</li>
                  <li>Raft-backed registry tolerates node failures (4 min)</li>
                </ul>
              </li>
              <li>Contrast the discovery patterns: server-side (LB or Kubernetes Service), client-side (Consul or Eureka) and service mesh (Envoy sidecar), and pick based on the latency versus simplicity trade-off.</li>
              <li>Health check tiers: a shallow HTTP <code>/healthz</code> every 10s for discovery, with deep dependency checks only at low frequency and never at discovery cadence.</li>
              <li>Client cache with layered refresh: watch (blocking query), a poll backup, an immediate refresh on failure and a disk copy to survive a registry outage.</li>
              <li>Connection draining before deregistration: mark the instance as draining, stop new requests, wait 30 seconds for in-flight requests and then deregister.</li>
              <li>A Raft-backed registry (Consul or etcd) tolerates node failures, and clients degrade to the stale cache rather than fail.</li>
              <li>DNS SRV records are the fallback interface for legacy clients that cannot embed a discovery SDK.</li>
              <li>Common pitfall: a deep health check that verifies database connectivity every 10 seconds, where one DB blip marks every healthy instance critical and causes a cascading outage.</li>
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
            <p>Service discovery trades consistency against availability. The registry is CP, and the cached client behavior is AP-like. For the background see <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP Theorem &amp; Consistency Models</Link>.</p>
            <ContentTable
              headers={["Aspect", "DNS-Based", "API-Based ⭐"]}
              rows={[
                { aspect: "Universality", dns: "✓ Every language supports DNS natively", api: "✗ Requires client library per language" },
                { aspect: "Data richness", dns: "✗ IP + port only (SRV records help)", api: "✓ Full metadata: tags, health, weight" },
                { aspect: "Freshness", dns: "✗ DNS caching (TTL-dependent, 5s here)", api: "✓ About 100ms via blocking query" },
                { aspect: "Smart routing", dns: "✗ Round-robin only", api: "✓ Weighted, canary, version-based" },
              ]}
            />
            <p>Use DNS for simple cases such as Kubernetes internal traffic, and the API for microservices with advanced routing needs. Many systems use both, with DNS for first contact and the API for watch and health.</p>
          </section>

          <section>
            <h3>Health Check Depth Spectrum</h3>
            <p>Deeper checks find more problems but raise the risk of marking everything unhealthy together, so depth is a trade-off between coverage and blast radius.</p>
            <p><strong>Level 0 (TCP)</strong> takes under 1ms and catches a process crash.</p>
            <p style={{ marginTop: "1rem" }}><strong>Level 1 ⭐ (HTTP shallow)</strong> takes under 5ms and catches HTTP failure. It is safe for discovery at a 10 second interval.</p>
            <p style={{ marginTop: "1rem" }}><strong>Level 2 (HTTP deep)</strong> takes 10 to 100ms and catches dependency failures, but risks cascading, because when the database is slow every service is marked unhealthy.</p>
            <p style={{ marginTop: "1rem" }}><strong>Level 3 (liveness and readiness)</strong> is the Kubernetes pattern. Discovery uses Level 1, application readiness uses Level 2 every 30 seconds, and Kubernetes liveness uses Level 0 or 1. Never use deep checks at high frequency.</p>
          </section>
          <section>
            <h3>Kubernetes EndpointSlice</h3>
            <p>
              In Kubernetes, the legacy Endpoints object scaled poorly, because there was one object per Service and a full rewrite on every pod change.
              <strong> EndpointSlice</strong> splits endpoints into slices of up to 100 backends each by default, which reduces apiserver churn at fleets of 10K or more pods.
              kube-proxy or the CNI dataplane watches EndpointSlices directly, and CoreDNS resolves <code>svc.namespace.svc.cluster.local</code> to the ClusterIP while the dataplane balances across the slice endpoints.
              For headless services or long-lived gRPC connections, clients can watch EndpointSlices through the API for instant updates without waiting for a DNS TTL. See <Link prefetch={false} href="/system-design/problems/119-kubernetes-control-plane" className="content-internal-link">Design the Kubernetes Control Plane</Link> for the surrounding system.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
