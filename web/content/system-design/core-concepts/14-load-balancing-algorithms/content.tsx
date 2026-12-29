import type { ConceptContent } from "@/content/content-types";
import { ContentTable, FlowList, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "Load Balancing Algorithms";
export const summary = "Choose balancing from the unit of work and the backend invariant. L4 distributes flows, L7 can distribute requests and apply HTTP policy. Health, draining, overload limits, and stable membership matter as much as the selection algorithm.";

const algorithmRows = [
  {
    Policy: "Weighted round robin / random",
    Signal: "Static capacity weights; no live load signal",
    "Best fit": "Similar request costs on stateless pools. Random avoids synchronized sequence effects",
    "Blind spot": "Slow requests and changing backend capacity create imbalance",
  },
  {
    Policy: "Least connections / least outstanding requests",
    Signal: "Current active flows or in-flight requests, optionally weighted",
    "Best fit": "Variable-duration RPCs and long-lived connections",
    "Blind spot": "One socket or request can have very different cost. Local counters are stale",
  },
  {
    Policy: "Peak EWMA / latency-aware",
    Signal: "Recent response latency with outstanding-load adjustment",
    "Best fit": "Services where slow hosts predict a worsening tail",
    "Blind spot": "A fast but failing host can look attractive, so combine it with health and error ejection",
  },
  {
    Policy: "Power of two choices",
    Signal: "Sample two eligible hosts and compare their load metric",
    "Best fit": "Large pools where global minimum selection is costly and herd-prone",
    "Blind spot": "Still only as good as the sampled metric and membership view",
  },
  {
    Policy: "Ring hash / Maglev",
    Signal: "Request key plus a stable backend table or lookup ring",
    "Best fit": "Cache ownership, room/channel affinity, flow stickiness",
    "Blind spot": "Does not balance hot keys. Membership changes and overload need spillover rules",
  },
];

export const content: ConceptContent = {
  slug: "14-load-balancing-algorithms",
  title,
  summary,
  order: 14,
  sections: [
    {
      type: "section-1",
      title: "1. Balancing load and preserving ownership are different goals",
      icon: "↔️",
      content: (
        <div className="stack-md">
          <p>A load balancer chooses an eligible backend for a unit of work. Sometimes the goal is to equalize in-flight cost. At other times it is to send the same key to the same cache or room owner. Least-load and hash-based policies optimize different things. Calling both &ldquo;load balancing&rdquo; does not make them interchangeable.</p>
          <p>First make ordinary application servers stateless: put sessions, durable messages, and shared counters in their proper stores. Then round robin, random, or least-outstanding selection can move work freely during failures and deployments. Add affinity only when local state or cache reuse produces a measurable benefit.</p>
          <p>Affinity is not a correctness guarantee. A backend can die, a corporate NAT can concentrate thousands of source IPs, and a hot key can defeat a perfect ring. If a session cannot survive rerouting, either recover from shared authoritative state or fail explicitly. Silently running against the wrong local state is worse.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. L4 sees flows; L7 sees messages",
      icon: "🌐",
      content: (
        <div className="stack-md">
          <p>An L4 balancer forwards TCP or UDP using addresses, ports, and flow state. It can preserve TLS end to end and usually carries high connection/bandwidth volume without HTTP parsing. A network load balancer does not become application-aware merely because its traffic happens to contain HTTP.</p>
          <p>An L7 proxy terminates or understands the application protocol. It can route <code>/checkout</code> separately from <code>/feed</code>, select on headers, terminate TLS, apply retries and limits, and balance individual HTTP/2 requests over shared client connections. Those features require proxy CPU, connection pools, certificates, and careful timeout behavior.</p>
          <ContentTable headers={["Traffic", "Selection unit", "Reasonable starting point", "Watch for"]} rows={[
            { Traffic: "Stateless REST / gRPC", "Selection unit": "Request or RPC", "Reasonable starting point": "L7 random or least outstanding, weighted for heterogeneous pools", "Watch for": "Retry amplification and varied RPC cost" },
            { Traffic: "WebSocket chat", "Selection unit": "Initial connection, then pinned flow", "Reasonable starting point": "L7/L4 least connections with drain and reconnect support", "Watch for": "Busy rooms are invisible to connection counts" },
            { Traffic: "Cache lookup", "Selection unit": "Cache key", "Reasonable starting point": "Consistent hash or managed slot map", "Watch for": "One viral key and cold-cache recovery" },
            { Traffic: "Large response / media origin", "Selection unit": "Flow or request, often egress-dominated", "Reasonable starting point": "L4, with direct server return only when network topology supports it", "Watch for": "Bandwidth, SNAT ports, and origin shields" },
          ]} />
          <p>A WebSocket receives its balancing decision during upgrade. Later frames do not get redistributed. Similarly, L4 connection balancing does not equalize requests multiplexed inside one long-lived HTTP/2 connection. Name the actual unit before claiming even QPS.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Pick the cheapest signal that predicts saturation",
      icon: "📊",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Policy", "Signal", "Best fit", "Blind spot"]} rows={algorithmRows} />
          <p>Least <strong>outstanding requests</strong> is usually more informative for HTTP than least TCP connections. Even outstanding count misses CPU-heavy versus I/O-bound requests. Latency-based routing adapts better to mixed work but can chase noisy samples. Smooth measurements and retain a minimum sample/health gate.</p>
          <p>Power of two choices avoids asking every backend for a global minimum on every request. It reduces selection coordination and limits synchronized herds, but does not guarantee a near-optimal tail under arbitrary workloads. Envoy&apos;s least-request policy uses this sampled approach. The measured load signal and outlier handling still determine the outcome.</p>
          <p>Weights should reflect measured serving capacity, not instance count or vCPU marketing. An autoscaler can add nodes while a cache is cold, a dependency is throttled, or a deployment halves capacity. Slow-start weights let new backends warm before receiving their full share.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Size for the fleet after failures, not the average day",
      icon: "📐",
      content: (
        <div className="stack-md">
          <FormulaList items={[
            { label: "Minimum healthy instances", formula: String.raw`N\ge\left\lceil\frac{\lambda_{peak}}{\mu_{instance}\,u_{target}}\right\rceil` },
            { label: "After F instances fail", formula: String.raw`N-F\ge\left\lceil\frac{\lambda_{peak}}{\mu_{instance}\,u_{target}}\right\rceil` },
            { label: "Example at 100k requests/s", formula: String.raw`\mu=2{,}000/s,\;u=0.6,\;F=2\Rightarrow N\ge86` },
          ]} />
          <p>This is queueing headroom, not a universal latency model. <code>μ</code> must come from a load test at the real request mix, and <code>u</code> leaves room for bursts and tail work. The example yields about 83.34 healthy instances, rounds to 84, then adds two failure reserves. It says nothing about database or downstream capacity.</p>
          <p>A balancer can make overload worse by sending more work to the few remaining healthy hosts. Enforce connection/request limits, bounded queues, per-tenant fairness, and load shedding. If only 40% of the fleet can serve, preserving 100% admission is not a valid availability target.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Health is a lifecycle: ready, serving, draining, gone",
      icon: "🩺",
      content: (
        <div className="stack-md">
          <FlowList items={[
            { title: "Gate readiness.", children: "A process with an open port may still be loading configuration, cache snapshots, or certificates. Send traffic only when the specific service can answer." },
            { title: "Detect failure at two levels.", children: "Active TCP/HTTP/gRPC probes find unavailable hosts. Passive outlier detection reacts to real 5xx responses, timeouts, and connection errors. Neither should deep-check every dependency and mass-eject the fleet." },
            { title: "Drain before removal.", children: "Stop new work, let eligible requests finish, send HTTP/2 GOAWAY where appropriate, and require WebSocket clients to reconnect after a bounded grace period." },
            { title: "Reintroduce gradually.", children: "Require consecutive successes and ramp weight. A recovered host with cold state should not immediately receive a synchronized burst." },
          ]} />
          <p>Probe timing determines a detection bound. With probes started every five seconds and two-second timeouts, the third failed probe finishes about 12 seconds after the first starts. If the scheduler instead waits five seconds after each result, detection takes about 16 seconds. Faster checks increase control-plane traffic and false ejections during transient stalls.</p>
          <p>Retries belong above this lifecycle with explicit budgets. Retry a safe/idempotent request to a different eligible host when the original outcome is safe to retry. Do not blindly repeat a non-idempotent command after a timeout. Hedge only measured tail-sensitive reads and cancel or absorb the loser.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Stable hashing reduces movement, not hotspots",
      icon: "💍",
      content: (
        <div className="stack-md">
          <p>Plain <code>hash(key) mod N</code> remaps most keys when <code>N</code> changes. A consistent-hash ring with virtual nodes or a Maglev-style lookup table limits disruption and gives fast owner selection. Slot maps owned by a configuration system are often clearer when placement, replication, and migration must be explicit.</p>
          <p>When the selected owner is overloaded, define spillover: try the next healthy replica, serve a stale copy, or shed work. Blind overflow to the next node can cascade around the ring. For one viral key, replicate read-only values across subkeys, use a small L1 cache, or precompute a response. Hashing the same key more cleverly still selects the same owner.</p>
          <p>The <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent Hashing</Link> primitive covers movement and virtual nodes. The <Link prefetch={false} href="/system-design/problems/27-distributed-cache" className="content-internal-link">Distributed Cache</Link> uses key ownership for locality, while the <Link prefetch={false} href="/system-design/problems/11-typeahead-autocomplete" className="content-internal-link">Autocomplete</Link> design needs hot-prefix replication in addition to prefix routing.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Apply the whole policy at the real ingress",
      icon: "🚪",
      content: (
        <div className="stack-md">
          <p>The <Link prefetch={false} href="/system-design/problems/07-real-time-chat" className="content-internal-link">Real-Time Chat</Link> gateways need least-connection or resource-aware placement at connection time, plus room-aware backpressure and graceful reconnect. Least connections alone will not notice that one gateway owns several extremely active rooms. Heartbeats, socket memory, outbound bandwidth, and event rates are better saturation signals.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/30-load-balancer" className="content-internal-link">Load Balancer</Link> problem combines GeoDNS/Anycast regional steering, a redundant regional VIP, L4 flow forwarding, and an L7 proxy fleet. VRRP failover can lose unsynchronized NAT flow state. Anycast follows BGP topology and convergence rather than promising the geographically closest or instantly failed-over site. DNS TTLs influence migration, but resolvers, clients, and existing connections can outlast the intended switchover.</p>
          <p>Direct server return can keep large response traffic off the balancer&apos;s return path, but requires suitable L2 or tunnel configuration and does not remove inbound flow-table work. SNAT-based fleets also need enough source IP/port tuples for upstream connections.</p>
          <p>Pair this routing decision with <Link prefetch={false} href="/system-design/core-concepts/15-proxy-and-reverse-proxy-patterns" className="content-internal-link">Proxy and Reverse Proxy</Link> for the trust boundary, <Link prefetch={false} href="/system-design/core-concepts/37-backpressure-and-load-shedding" className="content-internal-link">Backpressure</Link> for saturation, and <Link prefetch={false} href="/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads" className="content-internal-link">Retries and Bulkheads</Link> for failure containment. A named algorithm without those controls is an incomplete ingress design.</p>
        </div>
      ),
    },
  ],
};
