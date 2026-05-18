import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Load Balancing Algorithms";
export const summary = "'Just put a load balancer' is incomplete. architectural analysis probes: Which algorithm and WHY? The algorithm choice directly impacts uneven load distribut...";

const tableData_0 = [
  {
    "layer": "**L4 (Transport)**",
    "protocol": "TCP/UDP",
    "what_it_sees": "Source IP, Dest IP, Source Port, Dest Port",
    "what_it_can_route_by": "Connection 5-tuple",
    "overhead": "Minimal (no payload parsing)"
  },
  {
    "layer": "**L7 (Application)**",
    "protocol": "HTTP, gRPC, WebSocket",
    "what_it_sees": "Headers, path, cookies, query params",
    "what_it_can_route_by": "Content-based routing, path, hostname",
    "overhead": "Higher (terminates TLS, parses HTTP)"
  }
];

const tableData_1 = [
  {
    "algorithm": "**Round Robin**",
    "how_it_works": "Cycle sequentially through servers",
    "best_for": "Homogeneous servers, uniform- cost requests",
    "weakness": "Ignores server capacity and current load"
  },
  {
    "algorithm": "**Weighted Round Robin**",
    "how_it_works": "Cycle proportionally to weights",
    "best_for": "Heterogeneous servers (2× CPU → 2× weight)",
    "weakness": "Still blind to real-time load"
  },
  {
    "algorithm": "**Random**",
    "how_it_works": "Random selection (often weighted)",
    "best_for": "Simplest implementation; good distribution at scale",
    "weakness": "Short-term uneven distribution"
  },
  {
    "algorithm": "**IP Hash**",
    "how_it_works": "\\`hash(client_ip) % N\\`",
    "best_for": "Session persistence without cookies",
    "weakness": "Changes on server add/remove; uneven"
  }
];

const tableData_2 = [
  {
    "algorithm": "**Least Connections**",
    "how_it_works": "Forward to server with fewest active connections",
    "best_for": "Long-lived connections (WebSocket, streaming)",
    "weakness": "Assumes all connections have equal cost"
  },
  {
    "algorithm": "**Least Response Time / EWMA**",
    "how_it_works": "Forward to server with lowest recent response time (exponentially weighted moving average)",
    "best_for": "Mixed workloads, variable request cost",
    "weakness": "Requires accurate per-server latency metrics"
  },
  {
    "algorithm": "**Least Load**",
    "how_it_works": "CPU/Memory/connection weighted score",
    "best_for": "Heterogeneous workload cost",
    "weakness": "Needs good health metrics pipeline"
  },
  {
    "algorithm": "**Power of Two Choices**",
    "how_it_works": "Pick 2 random servers; forward to less loaded one",
    "best_for": "Simple, near-optimal load distribution",
    "weakness": "Still needs load metric"
  }
];

const tableData_3 = [
  {
    "algorithm": "**Consistent Hashing**",
    "best_for": "Caching proxies, sticky sessions with minimal disruption",
    "why": "Only ~1/N connections remap on server change"
  },
  {
    "algorithm": "**Resilience4j-style**",
    "best_for": "Rate-limited, circuit-breaker-aware routing",
    "why": "Skip servers in circuit-open state"
  },
  {
    "algorithm": "**Shard-aware**",
    "best_for": "Database-aware routing",
    "why": "Route to server that owns the data shard"
  },
  {
    "algorithm": "**Geo-latency**",
    "best_for": "Multi-region apps",
    "why": "Pick closest-healthy server (lowest network RTT)"
  }
];

const tableData_4 = [
  {
    "method": "**Cookie-based**",
    "how": "LB sets cookie with server ID",
    "pro": "Server-agnostic",
    "con": "L7 only; cookie overhead"
  },
  {
    "method": "**IP-based**",
    "how": "Hash client IP",
    "pro": "Zero client changes",
    "con": "NAT'd clients share IP → uneven"
  },
  {
    "method": "**Consistent hashing**",
    "how": "Hash-based with minimal remap",
    "pro": "Minimal disruption",
    "con": "Uneven distribution"
  }
];

const tableData_5 = [
  {
    "level": "**Global (GSLB)**",
    "scope": "Across regions/PoPs",
    "technology": "DNS, Anycast",
    "decision": "Which datacenter?"
  },
  {
    "level": "**Regional (L4/L7)**",
    "scope": "Across instances in region",
    "technology": "HAProxy, Nginx, AWS ALB",
    "decision": "Which server?"
  },
  {
    "level": "**Service Mesh**",
    "scope": "Across service instances",
    "technology": "Envoy, Linkerd",
    "decision": "Which upstream?"
  }
];

const tableData_6 = [
  {
    "trap": "\"Round robin\" without justification",
    "why_it_kills_you": "Shows no critical thinking about workload",
    "how_to_avoid": "Walk through: \"Request cost is uniform (simple API), so round robin is appropriate\""
  },
  {
    "trap": "No health check discussion",
    "why_it_kills_you": "LB routes traffic to dead servers",
    "how_to_avoid": "Mention active + passive health checks"
  },
  {
    "trap": "Sticky sessions without caveats",
    "why_it_kills_you": "Uneven distribution (power users get stuck on one server)",
    "how_to_avoid": "Acknowledge: sticky sessions create skew; consistent hashing minimizes this"
  },
  {
    "trap": "No deployment plan",
    "why_it_kills_you": "Deploy with active connections kills user sessions",
    "how_to_avoid": "Connection draining → remove from pool → deploy → warm up → re-add"
  },
  {
    "trap": "No retry safety",
    "why_it_kills_you": "Retrying non-idempotent POST = duplicate orders",
    "how_to_avoid": "Only retry GET; for POST, use idempotency keys"
  },
  {
    "trap": "No overload control",
    "why_it_kills_you": "During traffic spike, LB adds load to already-struggling servers",
    "how_to_avoid": "Rate limit at LB; circuit break to fail fast"
  }
];

export const content: ConceptContent = {
  slug: "14-load-balancing-algorithms",
  title,
  summary,
  order: 14,
  sections: [
    {
      type: "section-1",
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>"Just put a load balancer" is incomplete. architectural analysis probes: Which algorithm and WHY? The algorithm choice directly impacts uneven load distribution, session affinity, deployment safety, and tail latency. A candidate who picks round-robin for weighted instances or consistent hashing for WebSocket connections but doesn't say WHY has a gap.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Layer","Protocol","What it sees","What it can route by","Overhead"]} rows={tableData_0} />
          <h3>When to Use L4</h3>
          <ul>
  <li>Simple round-robin for TCP services</li>
  <li>Non-HTTP protocols (database, SMTP, raw TCP)</li>
  <li>When performance overhead of L7 parsing matters</li>
  <li>When you don't need content-based routing</li>
</ul>
          <h3>When to Use L7</h3>
          <ul>
  <li>Path-based routing: \<code>/api/orders\</code> {"\u2192"} order service, \<code>/api/users\</code> {"\u2192"} user service</li>
  <li>Cookie-based sticky sessions</li>
  <li>Header-based routing (API version: \<code>Accept-Version: v2\</code>)</li>
  <li>SSL termination at LB</li>
  <li>Rate limiting, auth, compression at edge</li>
</ul>
          <h3>Algorithm Comparison</h3>
          <h3>Static Algorithms (No Server Load Awareness)</h3>
          <ContentTable headers={["Algorithm","How It Works","Best For","Weakness"]} rows={tableData_1} />
          <h3>Dynamic Algorithms (Server Load Aware)</h3>
          <ContentTable headers={["Algorithm","How It Works","Best For","Weakness"]} rows={tableData_2} />
          <h3>Specialized Algorithms</h3>
          <ContentTable headers={["Algorithm","Best For","Why"]} rows={tableData_3} />
          <h3>How to Pick the Right Algorithm in production environments</h3>
          <h3>Decision Tree</h3>
          <AsciiDiagram diagram={diagram1} />
          <h3>Production Hardening — What's Missing from Basic LB Descriptions</h3>
          <h3>1. Health Checks</h3>
          <CodeBlock language="text" code={"Active: LB periodically pings /health endpoint\nPassive: LB observes actual failures (5xx, TCP RST, timeout)"} />
          <p>Always combine both. Active health checks catch dead servers. Passive catches servers that are "healthy but broken" (returning errors, slow, corrupted state).</p>
          <h3>2. Outlier Ejection</h3>
          <p>If a server's error rate or latency exceeds a threshold, temporarily remove it from the pool. Re-add after a probation period.</p>
          <h3>3. Connection Draining (Graceful Shutdown)</h3>
          <CodeBlock language="text" code={"1. Mark server as \"draining\" (no new connections)\n2. Wait for existing connections to complete (timeout after N seconds)\n3. Close remaining connections\n4. Remove from pool"} />
          <p>Essential for zero-downtime deployments.</p>
          <h3>4. Slow Start / Warm-Up</h3>
          <p>Newly added servers start with reduced weight, gradually increasing to full weight. Prevents overwhelming a cold JVM/cache.</p>
          <h3>5. Retry Strategy</h3>
          <ul>
  <li><strong>Retry on next server</strong>: For idempotent requests (GET). Don't retry POST/PUT without idempotency.</li>
  <li><strong>Retry budget</strong>: Max retries per request (usually 1–3).</li>
  <li><strong>Circuit breaker</strong>: If all servers fail, fail fast rather than retry-storming.</li>
</ul>
          <h3>6. Session Persistence (Sticky Sessions)</h3>
          <ContentTable headers={["Method","How","Pro","Con"]} rows={tableData_4} />
          <h3>Global vs Local Load Balancing</h3>
          <ContentTable headers={["Level","Scope","Technology","Decision"]} rows={tableData_5} />
        </div>
      ),
    },
    {
      type: "section-3",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_6} />
        </div>
      ),
    },
    {
      type: "section-4",
      title: "3. Practical Real-World Implementations",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <ul>
  <li><strong>Load Balancer</strong> (Problem 31): This IS the algorithm design for L4/L7 LB</li>
  <li><strong>Chat</strong> (Problem 7): WebSocket LB with Least Connections + sticky sessions via consistent hashing</li>
  <li><strong>CDN</strong> (Problem 18): Global LB (DNS-based geo-routing) + regional LB (L7 path routing)</li>
  <li><strong>Rate Limiter</strong> (Problem 2): LB as rate limit enforcement point</li>
  <li><strong>Video Streaming</strong> (Problem 17): Video chunk requests — round robin with CDN edge affinity</li>
  <li><strong>Microservices</strong> (Problem 30): Service mesh {"\u2192"} sidecar LB, circuit breaking, retry</li>
  <li><strong>Uber</strong> (Problem 14): Proximity-based LB for nearest driver-finding service</li>
</ul>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Takeaways & Core Concepts Summary",
      icon: "⏱️",
      content: (
        <div className="stack-md">
          <ul>
  <li>L4 (TCP, fast, connection-based) vs L7 (HTTP, content-based, higher overhead)</li>
  <li>Static: RR, WRR, Random, IP Hash {"\u2192"} uniform workload, simple</li>
  <li>Dynamic: Least Connections (long-lived), EWMA (variable cost), Power of 2 Choices (near-optimal)</li>
  <li>Specialized: Consistent Hashing (sticky, minimal disruption), Geo-latency (multi-region)</li>
  <li>Production: health checks (active + passive), connection draining, slow start, retry budget, outlier ejection</li>
  <li>The question is never "which LB?" — it's "which algorithm + WHY for this workload"</li>
</ul>
        </div>
      ),
    },
  ],
};
