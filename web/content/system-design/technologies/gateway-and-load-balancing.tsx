import Link from "@/components/link";
import { ContentTable } from "@/content/components";
import { registerCurriculumGuide } from "@/content/system-design/guide-registry";

registerCurriculumGuide({
  kind: "technologies",
  slug: "gateway-and-load-balancing",
  title: "Gateways and Load Balancers: Policy on the Real Request Path",
  summary: "Terminate and route traffic deliberately, select backends using useful load signals, and make health, retry, draining, and configuration propagation part of the design.",
  order: 9,
  sections: [
    {
      type: "placement",
      title: "Decide which boundary sees the request",
      icon: "◈",
      content: <div className="stack-md">
        <p>L4 balancing forwards a flow using transport state. L7 proxying understands HTTP or another application protocol, so it can route paths, authenticate tokens, enforce quotas, and balance individual RPCs. TLS passthrough preserves end-to-end encryption but prevents HTTP policy at the proxy.</p>
        <ContentTable headers={["Workload", "Selection and policy", "Blind spot to cover"]} rows={[
          { workload: "Stateless REST/gRPC", selection: "L7 random or least outstanding requests, with measured weights", blind: "Different RPC costs, retry amplification, and connection-pool limits" },
          { workload: "Long-lived socket", selection: "Least connections plus draining and jittered reconnect", blind: "A quiet socket and a busy room have different cost; frames stay on the chosen connection" },
          { workload: "Cache or owner affinity", selection: "Stable hash/slot mapping with overload spillover", blind: "Hot keys and topology changes; affinity is not a correctness guarantee" },
          { workload: "Large byte flow", selection: "L4/edge routing, connection reuse, and origin shields", blind: "Egress, SNAT ports, and slow-client buffering" },
        ]} />
      </div>,
    },
    {
      type: "health",
      title: "Health is a lifecycle, not a green check",
      icon: "⛨",
      content: <div className="stack-md">
        <p>A healthy process can still fail authentication, exceed memory, or be unready after a deployment. Separate liveness from readiness and dependency-aware capacity. Use consecutive probe results, realistic timeouts, and error/latency ejection before admitting a backend. Detection includes every probe interval and timeout, not just the heartbeat number.</p>
        <p>Drain a backend before removal and slow-start a new one while caches and pools warm. Preserve request identity and do not silently move a stateful room to a backend without shared recovery.</p>
      </div>,
    },
    {
      type: "retry",
      title: "Retry only inside a request budget",
      icon: "⇆",
      content: <div className="stack-md">
        <p>Retry idempotent operations with capped attempts, exponential backoff, jitter, and a deadline that includes every hop. A gateway retry and an application retry multiply. Non-idempotent commands need a stable request key or explicit reconciliation, not automatic replay.</p>
        <p>Rate-limit behavior depends on the protected resource: public reads may use a bounded local fallback, while payment or administrative writes fail closed. Central quota state adds coordination and availability concerns; regional allocations need an explicit over-admission bound.</p>
      </div>,
    },
    {
      type: "configuration",
      title: "Version the routing configuration itself",
      icon: "◫",
      content: <div className="stack-md">
        <p>Validate route/plugin snapshots, distribute them with a version, and activate consistently across the fleet. A bad auth or quota change can be more damaging than a backend outage. Keep rollback, propagation freshness, and existing-connection behavior explicit.</p>
        <p>The <Link prefetch={false} href="/system-design/problems/110-api-gateway-kong" className="content-internal-link">API gateway design</Link> applies these policies directly. The <Link prefetch={false} href="/system-design/problems/30-load-balancer" className="content-internal-link">load balancer design</Link> explores backend selection and health mechanics.</p>
      </div>,
    },
  ],
});
