import type { SeniorDepth } from "../types";

/** Hand-crafted senior/staff depth for API Rate Limiter */
export const seniorDepth: SeniorDepth = {
  slug: "02-api-rate-limiter",
  targetLevel: "senior",
  sheetGuidance: {
    arch25:
      "Pick one algorithm and defend it with math. Show Redis+Lua atomicity, dimension keys (user/IP/API key), and where enforcement lives (edge vs service). 429 semantics and burst allowance are must-haves.",
    arch50:
      "Distributed counter sharding, clock skew across regions, config hot-reload without dropping limits, and observability (near-limit metrics, false-positive rate).",
    arch75:
      "Staff: global vs regional budgets, adversarial clients (header spoofing, connection churn), and coordinating gateway limits with async job quotas without double-counting.",
  },
  preamble: {
    prompt:
      "Design a distributed API rate limiter. Clients send HTTP requests; the system enforces per-tenant limits (e.g., 1000 requests/minute per API key) and returns HTTP 429 when exceeded. Support multiple limit dimensions and configurable rules.",
    clarifyingQuestions: [
      {
        question: "Hard limit or allow burst?",
        why: "Token bucket allows short bursts; fixed window is simpler but has boundary spikes at window rollover.",
      },
      {
        question: "Accuracy vs memory — exact counts or approximate?",
        why: "Sliding window log is exact but O(n) per key; sliding window counter is ~1% error with O(1).",
      },
      {
        question: "Enforce at API gateway, service mesh, or in each microservice?",
        why: "Gateway gives one choke point; app-layer needed for expensive endpoints with different cost weights.",
      },
      {
        question: "Single region or global limit across DCs?",
        why: "Global needs shared store or sync lag; per-region limits are simpler but can be gamed via geo routing.",
      },
    ],
    inScope: [
      "Per-API-key and per-IP rate limits",
      "Configurable rules (RPS, daily quota, burst)",
      "Distributed enforcement at scale",
      "429 responses with Retry-After",
      "Admin API to create/update rules",
    ],
    outOfScope: [
      "WAF / DDoS volumetric attack mitigation (assume L3/L4 handled elsewhere)",
      "Billing metering for usage-based pricing",
      "OAuth / identity system design",
    ],
    assumptions: [
      "10K API keys, peak 1M requests/sec aggregate",
      "p99 limit check latency < 2ms",
      "Rules change at most once per minute; propagation delay < 30s acceptable",
    ],
  },
  probes: [
    {
      question: "Token bucket vs sliding window — which do you pick and why?",
      answer:
        "Token bucket: refill rate R, capacity B — allows bursts up to B, smooth average at R. Best when product promises '1000/min with bursts of 50'. Sliding window counter: two fixed windows (current + previous) weighted by elapsed fraction — near-exact per-minute limit without storing every timestamp. Avoid pure fixed window (2× spike at boundaries). For strict 'never exceed 1000 in any 60s rolling period', use sliding window log in Redis ZSET (trim by score) or accept ~0.003% error with counter hybrid. Interview default: token bucket for developer-friendly bursts; sliding window counter when compliance needs 'no burst over cap'.",
      level: "senior",
    },
    {
      question: "Why Redis + Lua instead of separate GET/INCR?",
      answer:
        "Read-modify-write without atomicity races: two gateways both read count=99, both increment → 101 allowed when limit is 100. Lua script runs atomically on single shard: read state, compute new tokens/weight, write, return allow/deny in one round trip. Alternative: Redis CELL (module) or dedicated limiter service with single-threaded partition — same idea. INCR alone only works for naive fixed window without refill logic.",
      level: "senior",
    },
    {
      question: "Race conditions and hot keys — what breaks in production?",
      answer:
        "Hot key: one viral API key hammers single Redis slot → CPU bound on one shard. Mitigate: local token cache (prefetch 10 tokens, decrement locally, sync async) with slight over-admission risk bounded by prefetch size. Race across regions: two DCs each think quota remains — use single global Redis (latency) or CRDT-style counters (complex) or per-region quota with sum ≤ global (staff: discuss overshoot budget). Config update race: rule changes mid-request — version rules in Lua ARGV, store rule_id in counter key suffix.",
      level: "staff",
    },
    {
      question: "Gateway rate limit vs app-layer — do you need both?",
      answer:
        "Gateway (Envoy/Kong): cheap coarse limit per IP/API key before traffic hits fleet — protects against abuse and cascading overload. App-layer: weighted limits — POST /upload costs 10 tokens, GET /health costs 0. Don't duplicate same counter (double penalize). Pattern: gateway enforces global ceiling; service checks fine-grained endpoint weights via sidecar or library calling same Redis with different key prefix. Staff: gRPC metadata propagation so internal service-to-service calls inherit remaining budget.",
      level: "staff",
    },
    {
      question: "How do you return 429 with useful Retry-After?",
      answer:
        "Token bucket: Retry-After = ceil((tokens_needed - current_tokens) / refill_rate). Sliding window: seconds until oldest event in window expires (from ZSET min score) or approximate from window boundary. Include X-RateLimit-Limit, Remaining, Reset headers (GitHub style). Log near-limit (90%+) for sales upsell without blocking.",
      level: "senior",
    },
    {
      question: "Redis goes down — fail open or closed?",
      answer:
        "Fail open risks outage → unlimited traffic → worse outage. Fail closed blocks all traffic → also outage. Production compromise: fail open with strict per-process local limit (e.g., 100 RPS) as circuit breaker; alert immediately. Long-term: Redis Cluster with replicas, multi-AZ, and limiter as dedicated tier with health-based degradation tiers.",
      level: "staff",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — In-process (single service)",
      description:
        "Guava RateLimiter or golang.org/x/time/rate per instance. Sticky sessions or low scale only — limits multiply by instance count.",
      components: ["In-process token bucket", "Config file per route"],
      trigger: "Horizontal scaling makes per-node limits ineffective; need shared state",
    },
    {
      phase: "Phase 2 — Centralized Redis + Lua",
      description:
        "Dedicated rate-limiter sidecar or API gateway plugin. Redis Cluster keyed by hash(api_key). Lua scripts for token bucket. Kafka for audit log of 429s.",
      components: ["Redis Cluster", "Lua scripts", "API Gateway plugin", "Rule admin DB"],
      trigger: "Multi-dimensional rules and weighted endpoints need app-layer integration",
    },
    {
      phase: "Phase 3 — Tiered + global (1M+ RPS)",
      description:
        "Edge/local token lease + regional Redis + optional global coordinator for enterprise hard caps. Near-limit caching in Envoy. Separate control plane for rule CRUD with versioned rollout.",
      components: ["Local lease cache", "Multi-region Redis", "Control plane", "Prometheus + SLO dashboards"],
      trigger: "Cross-region quota gaming or Redis hot-key on top 10 customers",
    },
  ],
  operational: {
    slos: [
      { metric: "Limit check p99 latency", target: "< 2ms", rationale: "On critical path for every request" },
      { metric: "Limiter availability", target: "99.99%", rationale: "Fail-closed mode blocks all API traffic" },
      { metric: "Rule propagation delay", target: "< 30s", rationale: "Ops must raise limits during incidents quickly" },
      { metric: "Over-admission rate", target: "< 0.1%", rationale: "Local lease prefetch must not blow quotas" },
    ],
    incidents: [
      {
        scenario: "Redis primary failure during traffic spike",
        detection: "Limiter error rate ↑, fallback local limits trigger, 429 pattern flattens incorrectly",
        mitigation: "Fail to read replicas with stale-OK; reduce local lease size; enable emergency global throttle at CDN; restore Redis from replica promote",
      },
      {
        scenario: "Misconfigured rule sets limit to 0 for all keys",
        detection: "100% 429 rate within seconds of config deploy",
        mitigation: "Config canary + automatic rollback on 429 ratio anomaly; break-glass disable limiter flag in gateway",
      },
      {
        scenario: "Attacker rotates IPs to bypass per-IP limit",
        detection: "Single API key, thousands of source IPs, normal per-IP traffic",
        mitigation: "Enforce API key budget only; add device fingerprint dimension; temporary key suspension; WAF coordination",
      },
    ],
    costDrivers: [
      "Redis memory: ~100 bytes × active keys (API keys + IPs) — 10M keys ≈ 1 GB plus replication",
      "Lua CPU on hot shards — dominant cost at scale vs network",
      "Audit log storage for 429 events if retained 90 days",
    ],
    multiRegion:
      "Start per-region limits (each DC has own Redis) — accept global overshoot up to N×regions. For strict global caps, use single primary Redis with cross-region latency penalty or CRDT counter with periodic reconciliation and documented overshoot budget.",
  },
};
