import type { ProblemVersionContent } from "@/content/content-types";
import { ArchitectureDiagram } from "@/components/architecture-diagram";
import { CapacityTable, CodeBlock, ContentTable, FlowList } from "@/content/components";
import { interviewGraph } from "./interview-graph";

export const interview: ProblemVersionContent = {
  quickCard: {
    kind: "hld",
    archetype: "A synchronous admission decision on every API call, where atomic quota updates and explicit degraded behavior matter more than a Redis box.",
    decisions: [
      { choice: "Gateway middleware before backend work", why: "Rejected calls never consume application capacity." },
      { choice: "One Redis Lua token-bucket decision", why: "Refill, capacity check, and consumption happen atomically under one authoritative clock." },
      { choice: "Versioned rules in a durable config store", why: "Configuration recovers independently and does not reset live buckets on rollout." },
      { choice: "Endpoint-specific bounded fallback", why: "Public reads degrade differently from authentication and payment routes." },
      { choice: "Asynchronous decision audit", why: "Reporting and abuse analysis never add their latency to admission." },
    ],
    numbers: [
      { label: "aggregate admission rate", value: "1M RPS" },
      { label: "registered client keys", value: "10M" },
      { label: "added decision latency target", value: "<1 ms p99" },
      { label: "rule propagation target", value: "<30 s" },
    ],
    failures: [
      { what: "Redis cannot decide in time", fix: "Use a conservative local limit or fail closed by endpoint and record the fallback." },
      { what: "A client moves across gateways", fix: "The authoritative bucket is shared by identity and rule, not by process memory." },
      { what: "A rule version rolls out", fix: "Gateways adopt a validated snapshot while bucket state retains its identity and consumption history." },
    ],
    followUps: [
      "When is a sliding log worth its extra memory?",
      "How do regional quotas preserve a strict global cap?",
      "What happens if Redis loses recent token state during promotion?",
    ],
  },
  sections: [
    {
      type: "functional-requirements", title: "Functional Requirements", icon: "✦",
      content: <div className="stack-md">
        <p>The limiter decides whether an identified request may consume a protected API. It supports independent quotas by client, route, and tier, with a small, predictable decision path.</p>
        <ul>
          <li>Allow or reject by API key, user, IP, endpoint, and subscription tier.</li>
          <li>Support weighted request costs, bounded bursts, rolling limits, allowlists, and log-only rules.</li>
          <li>Return 429 with <code>Retry-After</code> and consistent quota headers.</li>
          <li>Administer validated, versioned rules and expose current quota and audit history.</li>
        </ul>
        <p>The protected services still perform resource authorization. The limiter is admission control, not proof that a caller may access a particular object.</p>
      </div>,
    },
    {
      type: "non-functional-requirements", title: "Non-Functional Requirements", icon: "◈",
      content: <div className="stack-md">
        <ContentTable headers={["Constraint", "Target", "Design consequence"]} rows={[
          { constraint: "Decision latency", target: "Added p99 <1 ms excluding upstream work", consequence: "Local rule snapshots and one in-memory atomic decision, not a configuration read per call" },
          { constraint: "Decision availability", target: "99.999% with explicit degraded behavior", consequence: "Redis replication plus conservative endpoint-specific fallback" },
          { constraint: "Admission correctness", target: "One bucket cannot be consumed twice concurrently", consequence: "Atomic Lua and a shared identity/rule key" },
          { constraint: "Configuration freshness", target: "New versions visible within 30 s", consequence: "Durable rules and versioned fan-out without bucket resets" },
          { constraint: "Audit isolation", target: "No audit dependency on the decision path", consequence: "Asynchronous identified decision events" },
        ]} />
      </div>,
    },
    {
      type: "capacity-estimations", title: "Capacity Estimations", icon: "⊞",
      content: <div className="stack-md">
        <p>Use 1M aggregate requests/s, 10M registered client keys, 1M concurrently active client/rule buckets, and ~120 bytes of logical token-bucket state per bucket as planning assumptions.</p>
        <CapacityTable rows={[
          { metric: "Admission decisions", calculation: "Given, all protected calls", value: "1M decisions/s" },
          { metric: "Atomic Redis execution", calculation: "One EVALSHA per request", value: "1M scripts/s, with implementation-dependent internal work" },
          { metric: "Logical bucket state", calculation: "1M x 3 rules x ~120B", value: "~360 MB before key/object/replica overhead" },
          { metric: "Rule payload", calculation: "10M clients x 3 rules x ~100B", value: "~3 GB if every client has custom rules" },
          { metric: "Audit payload", calculation: "1M/s x ~200B", value: "~200 MB/s before protocol and replication" },
        ]} />
        <p>The memory floor is small relative to the execution and network workload. Shard by quota identity, benchmark Lua and serialization, and reserve failover headroom. An exact sliding log can justify more memory only when its admission semantics are required; token bucket is the preferred general default.</p>
      </div>,
    },
    {
      type: "high-level-design", title: "Architecture Diagram", icon: "⬡",
      content: <div className="stack-md">
        <p>The limiter lives in the request middleware, before the protected service. Durable configuration and decision analytics are deliberately off that critical path. Redis owns only ephemeral admission state and the clock used by its atomic script.</p>
        <ArchitectureDiagram graph={interviewGraph} />
        <FlowList items={[
          { title: "Resolve the quota identity.", children: "Authenticate the client credential, normalize the route, and read the local rule snapshot by version." },
          { title: "Consume atomically.", children: "One Lua call reads Redis time, refills by elapsed time, rejects costs above capacity, and consumes the requested units if allowed." },
          { title: "Return a decision.", children: "Allowed requests continue with quota headers. Rejections stop at the gateway with 429, Retry-After, and the applicable rule." },
          { title: "Propagate configuration.", children: "The rules service commits a validated version and publishes it. Gateways adopt the new snapshot without erasing consumption history." },
          { title: "Audit independently.", children: "Decision and fallback events feed the audit log and analytical store. The API result never waits for them." },
        ]} />
      </div>,
    },
    {
      type: "api-design", title: "API Design", icon: "{ }",
      content: <div className="stack-md">
        <p>The limiter wraps the existing API rather than replacing its contract. A denied response has one stable shape:</p>
        <CodeBlock language="http" code={`HTTP/1.1 429 Too Many Requests
RateLimit-Limit: 100
RateLimit-Remaining: 0
RateLimit-Reset: 1710320460
Retry-After: 17
Content-Type: application/json

{
  "error": "rate_limit_exceeded",
  "rule_id": "search-standard-v4",
  "rule_version": 42,
  "retry_after_seconds": 17
}`} />
        <CodeBlock language="http" code={`GET /admin/v1/rate-limits/status?client_id=client_123&route=/search
Authorization: Bearer <admin-token>

200 OK
{
  "limit": 100,
  "remaining": 42,
  "reset_at": "2026-03-13T10:01:00Z",
  "rule_version": 42,
  "evaluation_mode": "redis"
}

PUT /admin/v1/rate-limits/search-standard
Authorization: Bearer <admin-token>
If-Match: "rule-version-42"

{
  "capacity": 100,
  "refill_per_second": 10,
  "action": "reject",
  "enabled": true
}`} />
        <p>Rule updates use optimistic versioning: a stale <code>If-Match</code> receives 409. Cost larger than bucket capacity is rejected rather than allowed to create a negative balance. A log-only rule returns the request but records the would-be rejection distinctly.</p>
      </div>,
    },
    {
      type: "data-model", title: "Data Model", icon: "◫",
      content: <div className="stack-md">
        <p>The hot key identifies the quota dimension, not a gateway instance. All keys used by one Lua decision must share a Redis Cluster hash slot.</p>
        <CodeBlock language="yaml" code={`bucket key: ratelimit:{client_123:search}:token-bucket
hash fields:
  tokens: 42.5
  last_refill_ms: 1710320430123
  rule_version: 42
TTL: inactivity-based, covering the refill horizon and jitter

durable rule:
  rule_id: search-standard
  version: 42
  client_tier: standard
  route: /search
  capacity: 100
  refill_per_second: 10
  action: reject
  enabled: true`} />
        <p>A relational rules store owns versions, overrides, and administrative history. Redis stores only live admission state. Decision events include <code>event_id</code>, identity, rule version, cost, decision, and evaluation mode so audit consumers deduplicate and measure fallback accurately.</p>
      </div>,
    },
    {
      type: "component-deep-dive", title: "Component Deep Dives", icon: "⇌",
      content: <div className="stack-md">
        <section><h3>Token bucket is the default because the contract is simple</h3><p>Refill is <code>min(capacity, tokens + elapsed_seconds x refill_rate)</code>. A request consumes only when the requested cost is available. The script runs against Redis time, so gateway clocks cannot produce competing refill answers. Idle buckets expire only after enough time to make their old state irrelevant.</p><p>A sliding-window counter uses less memory than an exact log but approximates the previous window. An exact sorted-set log preserves precise rolling admission at the cost of retaining individual request timestamps and members.</p></section>
        <section><h3>Atomicity and durability are different promises</h3><p>Lua serializes a decision on one shard, so concurrent gateways cannot both consume the last token. It does not guarantee the state survives failover. Asynchronous promotion can lose recent consumption and over-admit until reconciliation. That is why sensitive routes use conservative failure behavior and why global correctness claims must name the accepted failover window.</p></section>
        <section><h3>Fallback needs a bounded fleet-wide budget</h3><p>A local counter multiplied by gateways or regions can exceed the intended global cap. Public reads may accept this with a conservative per-node allowance and a measured exposure limit. Authentication, payment, and administrative operations should fail closed or use a stricter reserved budget. Retry never becomes an unbounded Redis hammer.</p></section>
        <section><h3>Global caps need allocated budgets or coordination</h3><p>Preallocated regional quotas sum to the global cap, so isolated regions cannot overspend globally, though unused regional budget can strand capacity. Asynchronously synchronized regional counters reduce that stranding but permit bounded over-admission. A strict central cap accepts cross-region latency and availability coupling.</p></section>
      </div>,
    },
    {
      type: "fault-tolerance", title: "Fault Tolerance", icon: "⛨",
      content: <div className="stack-md">
        <ContentTable headers={["Failure", "Effect", "Response"]} rows={[
          { failure: "Redis timeout or shard loss", effect: "No authoritative live decision", response: "Short deadline, endpoint-specific local cap/fail closed, fallback telemetry, no retry storm" },
          { failure: "Stale rule snapshot", effect: "Old limit remains active briefly", response: "Versioned rollout, age alert, safe default for unknown rules, and no bucket reset" },
          { failure: "Hot client or endpoint", effect: "One admission shard becomes saturated", response: "Dedicated shard capacity, reserved centrally issued token leases if needed, and backpressure before backend overload" },
          { failure: "Audit outage", effect: "Reporting and abuse signals become stale", response: "Continue admission, retain identified events, replay with idempotent consumers, and expose freshness" },
          { failure: "Region isolation", effect: "Global coordination is unavailable", response: "Use preallocated regional budgets for strict bounds or explicitly bounded over-admission" },
        ]} />
      </div>,
    },
    {
      type: "trade-offs", title: "Engineering Trade-offs", icon: "⇆",
      content: <div className="stack-md">
        <ContentTable headers={["Choice", "Benefit", "Cost"]} rows={[
          { choice: "Central Redis decisions", benefit: "Shared hot quota and atomic multi-gateway admission", cost: "Network/CPU dependency and failover semantics" },
          { choice: "Token bucket over exact rolling log", benefit: "Small state and predictable bounded bursts", cost: "Not an exact count of every request in the last N milliseconds" },
          { choice: "Local rule snapshots", benefit: "No configuration-store read per request", cost: "Propagation staleness and safe-default behavior" },
          { choice: "Endpoint-specific fallback", benefit: "Availability where safe, strictness where required", cost: "Bounded local over-admission or rejected calls" },
          { choice: "Regional preallocation", benefit: "Global cap without WAN decision latency", cost: "Unused quota can be stranded in another region" },
        ]} />
        <p>Do not use sticky gateway membership as the correctness mechanism. It can reduce hot-key contention but fails during client movement and membership changes. The identity-keyed shared bucket remains authoritative.</p>
      </div>,
    },
  ],
};
