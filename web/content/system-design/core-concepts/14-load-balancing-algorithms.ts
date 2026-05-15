export const title = "Load Balancing Algorithms";
export const summary = "| | |";
export const content = `# Load Balancing Algorithms

| | |
|---|---|
| **Study time** | 20 min |
| **Interview weight** | High — algorithm choice is a standard follow-up in every design involving multiple service instances |
| **Prerequisites** | Network Protocols (03), Consistent Hashing (05) |
| **Taught in** | Load Balancer, API Rate Limiter, Chat (WebSocket), CDN, Video Streaming, Proxy Patterns, Microservices |

## Why Interviewers Ask This

"Just put a load balancer" is incomplete. Interviewers probe: Which algorithm and WHY? The algorithm choice directly impacts uneven load distribution, session affinity, deployment safety, and tail latency. A candidate who picks round-robin for weighted instances or consistent hashing for WebSocket connections but doesn't say WHY has a gap.

## Load Balancing — L4 vs L7

| Layer | Protocol | What it sees | What it can route by | Overhead |
|---|---|---|---|---|
| **L4 (Transport)** | TCP/UDP | Source IP, Dest IP, Source Port, Dest Port | Connection 5-tuple | Minimal (no payload parsing) |
| **L7 (Application)** | HTTP, gRPC, WebSocket | Headers, path, cookies, query params | Content-based routing, path, hostname | Higher (terminates TLS, parses HTTP) |

### When to Use L4
- Simple round-robin for TCP services
- Non-HTTP protocols (database, SMTP, raw TCP)
- When performance overhead of L7 parsing matters
- When you don't need content-based routing

### When to Use L7
- Path-based routing: \`/api/orders\` → order service, \`/api/users\` → user service
- Cookie-based sticky sessions
- Header-based routing (API version: \`Accept-Version: v2\`)
- SSL termination at LB
- Rate limiting, auth, compression at edge

## Algorithm Comparison

### Static Algorithms (No Server Load Awareness)

| Algorithm | How It Works | Best For | Weakness |
|---|---|---|---|
| **Round Robin** | Cycle sequentially through servers | Homogeneous servers, uniform- cost requests | Ignores server capacity and current load |
| **Weighted Round Robin** | Cycle proportionally to weights | Heterogeneous servers (2× CPU → 2× weight) | Still blind to real-time load |
| **Random** | Random selection (often weighted) | Simplest implementation; good distribution at scale | Short-term uneven distribution |
| **IP Hash** | \`hash(client_ip) % N\` | Session persistence without cookies | Changes on server add/remove; uneven |

### Dynamic Algorithms (Server Load Aware)

| Algorithm | How It Works | Best For | Weakness |
|---|---|---|---|
| **Least Connections** | Forward to server with fewest active connections | Long-lived connections (WebSocket, streaming) | Assumes all connections have equal cost |
| **Least Response Time / EWMA** | Forward to server with lowest recent response time (exponentially weighted moving average) | Mixed workloads, variable request cost | Requires accurate per-server latency metrics |
| **Least Load** | CPU/Memory/connection weighted score | Heterogeneous workload cost | Needs good health metrics pipeline |
| **Power of Two Choices** | Pick 2 random servers; forward to less loaded one | Simple, near-optimal load distribution | Still needs load metric |

### Specialized Algorithms

| Algorithm | Best For | Why |
|---|---|---|
| **Consistent Hashing** | Caching proxies, sticky sessions with minimal disruption | Only ~1/N connections remap on server change |
| **Resilience4j-style** | Rate-limited, circuit-breaker-aware routing | Skip servers in circuit-open state |
| **Shard-aware** | Database-aware routing | Route to server that owns the data shard |
| **Geo-latency** | Multi-region apps | Pick closest-healthy server (lowest network RTT) |

## How to Pick the Right Algorithm in an Interview

### Decision Tree

\`\`\`
Request cost uniform?
  ├─ Yes → Round Robin or Weighted Round Robin (simple, predictable)
  └─ No  → Least Response Time / EWMA

Long-lived connections (WebSocket/streaming)?
  └─ Yes → Least Connections + session draining on deploy

Need session persistence?
  ├─ Yes, but with minimal disruption → Consistent Hashing
  └─ Yes, and simple → Cookie-based sticky session (L7)

Heterogeneous hardware?
  └─ Yes → Weighted Round Robin or Weighted Least Connections

Latency-critical?
  └─ Yes → Least Response Time + outlier ejection
\`\`\`

## Production Hardening — What's Missing from Basic LB Descriptions

### 1. Health Checks
\`\`\`
Active: LB periodically pings /health endpoint
Passive: LB observes actual failures (5xx, TCP RST, timeout)
\`\`\`

Always combine both. Active health checks catch dead servers. Passive catches servers that are "healthy but broken" (returning errors, slow, corrupted state).

### 2. Outlier Ejection
If a server's error rate or latency exceeds a threshold, temporarily remove it from the pool. Re-add after a probation period.

### 3. Connection Draining (Graceful Shutdown)
\`\`\`
1. Mark server as "draining" (no new connections)
2. Wait for existing connections to complete (timeout after N seconds)
3. Close remaining connections
4. Remove from pool
\`\`\`

Essential for zero-downtime deployments.

### 4. Slow Start / Warm-Up
Newly added servers start with reduced weight, gradually increasing to full weight. Prevents overwhelming a cold JVM/cache.

### 5. Retry Strategy
- **Retry on next server**: For idempotent requests (GET). Don't retry POST/PUT without idempotency.
- **Retry budget**: Max retries per request (usually 1–3).
- **Circuit breaker**: If all servers fail, fail fast rather than retry-storming.

### 6. Session Persistence (Sticky Sessions)

| Method | How | Pro | Con |
|---|---|---|---|
| **Cookie-based** | LB sets cookie with server ID | Server-agnostic | L7 only; cookie overhead |
| **IP-based** | Hash client IP | Zero client changes | NAT'd clients share IP → uneven |
| **Consistent hashing** | Hash-based with minimal remap | Minimal disruption | Uneven distribution |

## Global vs Local Load Balancing

| Level | Scope | Technology | Decision |
|---|---|---|---|
| **Global (GSLB)** | Across regions/PoPs | DNS, Anycast | Which datacenter? |
| **Regional (L4/L7)** | Across instances in region | HAProxy, Nginx, AWS ALB | Which server? |
| **Service Mesh** | Across service instances | Envoy, Linkerd | Which upstream? |

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| "Round robin" without justification | Shows no critical thinking about workload | Walk through: "Request cost is uniform (simple API), so round robin is appropriate" |
| No health check discussion | LB routes traffic to dead servers | Mention active + passive health checks |
| Sticky sessions without caveats | Uneven distribution (power users get stuck on one server) | Acknowledge: sticky sessions create skew; consistent hashing minimizes this |
| No deployment plan | Deploy with active connections kills user sessions | Connection draining → remove from pool → deploy → warm up → re-add |
| No retry safety | Retrying non-idempotent POST = duplicate orders | Only retry GET; for POST, use idempotency keys |
| No overload control | During traffic spike, LB adds load to already-struggling servers | Rate limit at LB; circuit break to fail fast |

## Where This Appears Across the 103 Problems

- **Load Balancer** (Problem 31): This IS the algorithm design for L4/L7 LB
- **Chat** (Problem 7): WebSocket LB with Least Connections + sticky sessions via consistent hashing
- **CDN** (Problem 18): Global LB (DNS-based geo-routing) + regional LB (L7 path routing)
- **Rate Limiter** (Problem 2): LB as rate limit enforcement point
- **Video Streaming** (Problem 17): Video chunk requests — round robin with CDN edge affinity
- **Microservices** (Problem 30): Service mesh → sidecar LB, circuit breaking, retry
- **Uber** (Problem 14): Proximity-based LB for nearest driver-finding service

## 5-Minute Revision Card

- L4 (TCP, fast, connection-based) vs L7 (HTTP, content-based, higher overhead)
- Static: RR, WRR, Random, IP Hash → uniform workload, simple
- Dynamic: Least Connections (long-lived), EWMA (variable cost), Power of 2 Choices (near-optimal)
- Specialized: Consistent Hashing (sticky, minimal disruption), Geo-latency (multi-region)
- Production: health checks (active + passive), connection draining, slow start, retry budget, outlier ejection
- The question is never "which LB?" — it's "which algorithm + WHY for this workload"`;
