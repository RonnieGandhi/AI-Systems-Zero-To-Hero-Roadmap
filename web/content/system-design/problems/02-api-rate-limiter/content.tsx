import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";

const capacityRows = [
  { metric: "Total API requests/sec", calculation: "Given (1M RPS aggregate)", value: "1M" },
  { metric: "Unique clients", calculation: "Given (10M API keys)", value: "10M" },
  { metric: "Rate limit rules", calculation: "Given", value: "~100 rules" },
  { metric: "Redis entry per client-rule", calculation: "Given", value: "~100 bytes" },
  { metric: "Memory for active clients (1M active)", calculation: "1M × 100 bytes × 5 rules", value: "~500 MB" },
  { metric: "Redis operations/sec", calculation: "1M RPS × 2 ops (read + write)", value: "2M (1 read + 1 write per request)" },
];

const tokenBucketLua = `local key = KEYS[1]
local max_tokens = tonumber(ARGV[1])
local refill_rate = tonumber(ARGV[2])  -- tokens per second
local now = tonumber(ARGV[3])

local data = redis.call('HMGET', key, 'tokens', 'last_refill')
local tokens = tonumber(data[1]) or max_tokens
local last_refill = tonumber(data[2]) or now

-- Refill tokens
local elapsed = now - last_refill
tokens = math.min(max_tokens, tokens + elapsed * refill_rate)

if tokens >= 1 then
    tokens = tokens - 1
    redis.call('HMSET', key, 'tokens', tokens, 'last_refill', now)
    redis.call('EXPIRE', key, max_tokens / refill_rate * 2)
    return {1, tokens}  -- allowed, remaining
else
    redis.call('HMSET', key, 'tokens', tokens, 'last_refill', now)
    local retry_after = (1 - tokens) / refill_rate
    return {0, retry_after}  -- rejected, retry_after seconds
end`;

const slidingWindowLua = `-- Redis: ZSET per client
  ZREMRANGEBYSCORE key 0 (now - window)
  ZADD key now now
  ZCARD key → count`;

const statusExample = `GET /api/v1/rate-limit/status
Authorization: Bearer <token>

Response: 200 OK
{
  "client_id": "api_key_123",
  "limits": [
    {
      "endpoint": "/api/v1/search",
      "limit": 100,
      "window": "1m",
      "remaining": 42,
      "resets_at": "2026-03-13T10:01:00Z"
    }
  ]
}`;

const rejectedExample = `HTTP/1.1 429 Too Many Requests
Retry-After: 30
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 0

{
  "error": "rate_limit_exceeded",
  "message": "Too many requests. Please retry after 30 seconds."
}`;

const configureRuleExample = `POST /api/v1/admin/rate-rules
{
  "rule_id": "search_free_tier",
  "client_tier": "free",
  "endpoint": "/api/v1/search",
  "max_requests": 100,
  "window_seconds": 60,
  "algorithm": "sliding_window_counter"
}`;

const rateLimitRulesSchema = `CREATE TABLE rate_limit_rules (
    rule_id         VARCHAR(64) PRIMARY KEY,
    client_tier     ENUM('free', 'premium', 'enterprise', 'internal'),
    endpoint_pattern VARCHAR(256),     -- regex: /api/v1/search.*
    max_requests    INT NOT NULL,
    window_seconds  INT NOT NULL,
    algorithm       ENUM('token_bucket', 'sliding_window_counter', 'sliding_window_log'),
    action          ENUM('reject', 'log_only', 'throttle'),
    enabled         BOOLEAN DEFAULT TRUE,
    created_at      TIMESTAMP,
    updated_at      TIMESTAMP,
    INDEX idx_tier_endpoint (client_tier, endpoint_pattern)
);`;

const clientTiersSchema = `CREATE TABLE client_tiers (
    client_id   VARCHAR(128) PRIMARY KEY,
    tier        ENUM('free', 'premium', 'enterprise', 'internal'),
    custom_limits JSON,    -- override specific rules
    whitelisted  BOOLEAN DEFAULT FALSE,
    created_at   TIMESTAMP
);`;


const kafkaEventDesign = `Topic: rate-rules-updates
  Partitions: 8 (low volume — config changes only)
  Partition key: rule_id
  Retention: 7 days
  Replication factor: 3, min.insync.replicas: 2

Producer: Rules Config Service (on admin CRUD)
Consumer: consumer group "gateway-rule-sync"
  - Each API Gateway / sidecar instance refreshes local rules cache
  - Versioned rules in message payload — stale versions ignored
  - Lag alert: consumer lag > 30s → rules propagation SLO breach

Topic: rate-limit-violations
  Partitions: 64
  Partition key: client_id (preserves per-API-key ordering for audit)
  Retention: 90 days (compliance / abuse investigation)
  Replication factor: 3, min.insync.replicas: 2

Producer: Rate Limiter Middleware (fire-and-forget on 429)
  Event: { event_id, client_id, endpoint, tier, limit, window, retry_after, timestamp }
Consumer groups:
  1. abuse-detector — flag clients exceeding limits repeatedly
  2. analytics-sink — ClickHouse dashboards (top limited endpoints)
  DLQ: rate-limit-violations-dlq after 3 retries

Sync path (every request): extract client_id → Lua check in Redis → allow or 429 (< 1ms)
Async path: rule updates via Kafka; 429 audit events never block the request path`;
export const content: ProblemContent = {
  slug: "02-api-rate-limiter",
      stars: 3,
  category: "infrastructure",
  difficulty: "easy",
  companies: ["Stripe","Google","Amazon","Microsoft","Uber","Lyft"],
  relatedConcepts: ["01-back-of-the-envelope-estimation","13-redis-patterns-for-interview-systems","05-consistent-hashing","32-api-contract-and-integration-design"],
  seniorDepth: {
  "slug": "02-api-rate-limiter",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Pick one algorithm and defend it with math. Show Redis+Lua atomicity, dimension keys (user/IP/API key), and where enforcement lives (edge vs service). 429 semantics and burst allowance are must-haves.",
    "arch50": "Distributed counter sharding, clock skew across regions, config hot-reload without dropping limits, and observability (near-limit metrics, false-positive rate).",
    "arch75": "Staff: global vs regional budgets, adversarial clients (header spoofing, connection churn), and coordinating gateway limits with async job quotas without double-counting."
  },
  "preamble": {
    "prompt": "Design a distributed API rate limiter. Clients send HTTP requests; the system enforces per-tenant limits (e.g., 1000 requests/minute per API key) and returns HTTP 429 when exceeded. Support multiple limit dimensions and configurable rules.",
    "clarifyingQuestions": [
      {
        "question": "Hard limit or allow burst?",
        "why": "Token bucket allows short bursts; fixed window is simpler but has boundary spikes at window rollover."
      },
      {
        "question": "Accuracy vs memory — exact counts or approximate?",
        "why": "Sliding window log is exact but O(n) per key; sliding window counter is ~1% error with O(1)."
      },
      {
        "question": "Enforce at API gateway, service mesh, or in each microservice?",
        "why": "Gateway gives one choke point; app-layer needed for expensive endpoints with different cost weights."
      },
      {
        "question": "Single region or global limit across DCs?",
        "why": "Global needs shared store or sync lag; per-region limits are simpler but can be gamed via geo routing."
      }
    ],
    "inScope": [
      "Per-API-key and per-IP rate limits",
      "Configurable rules (RPS, daily quota, burst)",
      "Distributed enforcement at scale",
      "429 responses with Retry-After",
      "Admin API to create/update rules"
    ],
    "outOfScope": [
      "WAF / DDoS volumetric attack mitigation (assume L3/L4 handled elsewhere)",
      "Billing metering for usage-based pricing",
      "OAuth / identity system design"
    ],
    "assumptions": [
      "10M API keys, peak 1M requests/sec aggregate",
      "p99 limit check latency < 2ms",
      "Rules change at most once per minute; propagation delay < 30s acceptable"
    ]
  },
  "probes": [
    {
      "question": "Token bucket vs sliding window — which do you pick and why?",
      "answer": "Token bucket: refill rate R, capacity B — allows bursts up to B, smooth average at R. Best when product promises '1000/min with bursts of 50'. Sliding window counter: two fixed windows (current + previous) weighted by elapsed fraction — near-exact per-minute limit without storing every timestamp. Avoid pure fixed window (2× spike at boundaries). For strict 'never exceed 1000 in any 60s rolling period', use sliding window log in Redis ZSET (trim by score) or accept ~0.003% error with counter hybrid. Interview default: token bucket for developer-friendly bursts; sliding window counter when compliance needs 'no burst over cap'.",
      "level": "senior"
    },
    {
      "question": "Why Redis + Lua instead of separate GET/INCR?",
      "answer": "Read-modify-write without atomicity races: two gateways both read count=99, both increment → 101 allowed when limit is 100. Lua script runs atomically on single shard: read state, compute new tokens/weight, write, return allow/deny in one round trip. Alternative: Redis CELL (module) or dedicated limiter service with single-threaded partition — same idea. INCR alone only works for naive fixed window without refill logic.",
      "level": "senior"
    },
    {
      "question": "Race conditions and hot keys — what breaks in production?",
      "answer": "Hot key: one viral API key hammers single Redis slot → CPU bound on one shard. Mitigate: local token cache (prefetch 10 tokens, decrement locally, sync async) with slight over-admission risk bounded by prefetch size. Race across regions: two DCs each think quota remains — use single global Redis (latency) or CRDT-style counters (complex) or per-region quota with sum ≤ global (staff: discuss overshoot budget). Config update race: rule changes mid-request — version rules in Lua ARGV, store rule_id in counter key suffix.",
      "level": "staff"
    },
    {
      "question": "Gateway rate limit vs app-layer — do you need both?",
      "answer": "Gateway (Envoy/Kong): cheap coarse limit per IP/API key before traffic hits fleet — protects against abuse and cascading overload. App-layer: weighted limits — POST /upload costs 10 tokens, GET /health costs 0. Don't duplicate same counter (double penalize). Pattern: gateway enforces global ceiling; service checks fine-grained endpoint weights via sidecar or library calling same Redis with different key prefix. Staff: gRPC metadata propagation so internal service-to-service calls inherit remaining budget.",
      "level": "staff"
    },
    {
      "question": "How do you return 429 with useful Retry-After?",
      "answer": "Token bucket: Retry-After = ceil((tokens_needed - current_tokens) / refill_rate). Sliding window: seconds until oldest event in window expires (from ZSET min score) or approximate from window boundary. Include X-RateLimit-Limit, Remaining, Reset headers (GitHub style). Log near-limit (90%+) for sales upsell without blocking.",
      "level": "senior"
    },
    {
      "question": "Redis goes down — fail open or closed?",
      "answer": "Fail open risks outage → unlimited traffic → worse outage. Fail closed blocks all traffic → also outage. Production compromise: fail open with strict per-process local limit (e.g., 100 RPS) as circuit breaker; alert immediately. Long-term: Redis Cluster with replicas, multi-AZ, and limiter as dedicated tier with health-based degradation tiers.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — In-process (single service)",
      "description": "Guava RateLimiter or golang.org/x/time/rate per instance. Sticky sessions or low scale only — limits multiply by instance count.",
      "components": [
        "In-process token bucket",
        "Config file per route"
      ],
      "trigger": "Horizontal scaling makes per-node limits ineffective; need shared state"
    },
    {
      "phase": "Phase 2 — Centralized Redis + Lua",
      "description": "Dedicated rate-limiter sidecar or API gateway plugin. Redis Cluster keyed by hash(api_key). Lua scripts for token bucket. Kafka for audit log of 429s.",
      "components": [
        "Redis Cluster",
        "Lua scripts",
        "API Gateway plugin",
        "Rule admin DB"
      ],
      "trigger": "Multi-dimensional rules and weighted endpoints need app-layer integration"
    },
    {
      "phase": "Phase 3 — Tiered + global (1M+ RPS)",
      "description": "Edge/local token lease + regional Redis + optional global coordinator for enterprise hard caps. Near-limit caching in Envoy. Separate control plane for rule CRUD with versioned rollout.",
      "components": [
        "Local lease cache",
        "Multi-region Redis",
        "Control plane",
        "Prometheus + SLO dashboards"
      ],
      "trigger": "Cross-region quota gaming or Redis hot-key on top 10 customers"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Limit check p99 latency",
        "target": "< 2ms",
        "rationale": "On critical path for every request"
      },
      {
        "metric": "Limiter availability",
        "target": "99.99%",
        "rationale": "Fail-closed mode blocks all API traffic"
      },
      {
        "metric": "Rule propagation delay",
        "target": "< 30s",
        "rationale": "Ops must raise limits during incidents quickly"
      },
      {
        "metric": "Over-admission rate",
        "target": "< 0.1%",
        "rationale": "Local lease prefetch must not blow quotas"
      }
    ],
    "incidents": [
      {
        "scenario": "Redis primary failure during traffic spike",
        "detection": "Limiter error rate ↑, fallback local limits trigger, 429 pattern flattens incorrectly",
        "mitigation": "Fail to read replicas with stale-OK; reduce local lease size; enable emergency global throttle at CDN; restore Redis from replica promote"
      },
      {
        "scenario": "Misconfigured rule sets limit to 0 for all keys",
        "detection": "100% 429 rate within seconds of config deploy",
        "mitigation": "Config canary + automatic rollback on 429 ratio anomaly; break-glass disable limiter flag in gateway"
      },
      {
        "scenario": "Attacker rotates IPs to bypass per-IP limit",
        "detection": "Single API key, thousands of source IPs, normal per-IP traffic",
        "mitigation": "Enforce API key budget only; add device fingerprint dimension; temporary key suspension; WAF coordination"
      }
    ],
    "costDrivers": [
      "Redis memory: ~100 bytes × active keys (API keys + IPs) — 10M keys ≈ 1 GB plus replication",
      "Lua CPU on hot shards — dominant cost at scale vs network",
      "Audit log storage for 429 events if retained 90 days"
    ],
    "multiRegion": "Start per-region limits (each DC has own Redis) — accept global overshoot up to N×regions. For strict global caps, use single primary Redis with cross-region latency penalty or CRDT counter with periodic reconciliation and documented overshoot budget."
  }
} as any,
  title: "Design an API Rate Limiter",
  order: 2,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer which limits matter for this round. you&apos;ll want per-client throttling, configurable rules, and clear 429 responses — tiers and admin dashboards are common follow-ups.</p>
          <ul>
          <li>Limit the number of requests a client can make to an API within a given time window</li>
          <li>Support multiple rate limiting rules (e.g., per user, per IP, per API key, per endpoint)</li>
          <li>Support configurable rules: X requests per Y seconds/minutes/hours</li>
          <li>Return meaningful error responses (HTTP 429) with retry-after header when limit is exceeded</li>
          <li>Support different tiers of rate limits (free, premium, enterprise)</li>
          <li>Provide a way to whitelist certain clients (internal services)</li>
          <li>Support both hard limits (reject) and soft limits (log warning, allow)</li>
          <li>Dashboard to view rate limiting metrics and adjust rules in real-time</li>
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
          <p>Rate limiting sits on every request path, so latency overhead and fail-open vs fail-closed behavior are what your interviewer will probe first.</p>
          <ul>
          <li><strong>Ultra-Low Latency</strong>: Rate check must add &lt; 1 ms overhead to each request</li>
          <li><strong>High Availability</strong>: Default to fail-open on Redis outage (allow traffic, log locally) — configurable fail-closed for abuse-sensitive endpoints (payments, auth)</li>
          <li><strong>Distributed</strong>: Work correctly across multiple servers/data centers (global rate limiting)</li>
          <li><strong>Accuracy</strong>: Minimal over-counting or under-counting in distributed setting</li>
          <li><strong>Scalability</strong>: Handle millions of requests/sec across all clients</li>
          <li><strong>Fault Tolerant</strong>: Gracefully degrade if the rate limiting backend is unavailable</li>
          <li><strong>Atomic Operations</strong>: Increment + check must be atomic to prevent race conditions</li>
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
          <p>This math is light on storage but heavy on throughput — it tells you whether Redis can keep up at the gateway tier.</p>
          <CapacityTable rows={capacityRows} />
          <p>Rate limiting metadata is tiny: the main concern is <strong>throughput</strong> (ops/sec), not storage.</p>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: ask fail-open vs fail-closed before picking Redis — payment endpoints usually fail closed.</p>
          </div>
          <p>
            Walk the diagram request-by-request. We intercept every call at the gateway middleware, look up rules from a local cache, and run an atomic check in Redis before the request reaches your backend.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <p>This is where enforcement happens — placement at the gateway vs sidecar is a common interview question.</p>
            <h3>Rate Limiter Middleware</h3>
            <ul>
              <li><strong>Where it runs</strong>: As a middleware in the API Gateway or as a sidecar proxy (e.g., Envoy filter)</li>
              <li><strong>Why middleware</strong>: Every request passes through it before reaching the API server. Centralized enforcement</li>
              <li><strong>Flow</strong>:
                <ol>
                  <li>Extract client identifier (API key, user ID, IP)</li>
                  <li>Look up applicable rate limit rules (from local cache, refreshed every 30s from Rules DB)</li>
                  <li>Run token-bucket Lua script in Redis (atomic read-modify-write — not separate <code>GET</code>/<code>INCR</code> calls, which race under concurrent gateways)</li>
                  <li>If under limit → allow, pass <code>X-RateLimit-Remaining</code> header</li>
                  <li>If over limit → reject with <code>429 Too Many Requests</code> + <code>Retry-After</code> header</li>
                </ol>
              </li>
            </ul>
          </section>

          <section>
            <p>We store counters in Redis because we need atomic read-modify-write without a network round trip per field.</p>
            <h3>Redis Cluster (Rate State Store)</h3>
            <ul>
              <li><strong>Why Redis</strong>:
                <ul>
                  <li>In-memory → sub-millisecond latency</li>
                  <li>Lua scripts execute atomically on the shard — the entire check-and-decrement runs as one operation</li>
                  <li>Built-in TTL → counters auto-expire</li>
                  <li>Single-threaded model → no locking needed for atomic ops</li>
                </ul>
              </li>
              <li><strong>Deployment</strong>: Redis Cluster with 6 nodes (3 masters + 3 replicas) for HA</li>
              <li><strong>Data Model</strong>: Key = <code>ratelimit:{'\u007b'}client_id{'\u007d'}:{'\u007b'}endpoint{'\u007d'}:{'\u007b'}window{'\u007d'}</code>, Value = counter</li>
            </ul>
          </section>

          <section>
            <p>Rules change rarely but must propagate quickly — we&apos;ll cache them locally and push updates via Kafka.</p>
            <h3>Rules Configuration Service</h3>
            <ul>
              <li><strong>Purpose</strong>: Admin UI/API to create, update, delete rate limiting rules</li>
              <li><strong>Rules stored in</strong>: MySQL (persistent) + cached in-memory on each API Gateway instance</li>
              <li><strong>Rule format</strong>: YAML/JSON defining limits per client tier, per endpoint</li>
              <li><strong>Push-based updates</strong>: When a rule changes, publish to a Kafka topic. All gateway instances subscribe and update their local cache</li>
            </ul>
          </section>

          <section>
            <p>Your interviewer will ask you to compare algorithms. Pick one, justify it, and mention what you'd use for burst tolerance.</p>
            <h3>Rate Limiting Algorithms: Deep Dive</h3>

            <h4>Algorithm 1: Token Bucket ⭐ (Most Common)</h4>
            <p><strong>How it works</strong>:</p>
            <ul>
              <li>Each client has a "bucket" with a max capacity of <code>N</code> tokens</li>
              <li>Tokens are added at a fixed rate of <code>R</code> tokens/sec</li>
              <li>Each request consumes 1 token</li>
              <li>If bucket is empty → reject</li>
            </ul>
            <p><strong>Pros</strong>: Allows bursts (up to bucket capacity), smooth rate limiting</p>
            <p><strong>Cons</strong>: Two parameters to tune (bucket size + refill rate)</p>
            <p><strong>Redis Implementation</strong>:</p>
            <CodeBlock language="text" code={`Key: ratelimit:token:{client_id}
Value: {tokens: 8, last_refill: 1710320000}

Lua Script (atomic):
  local tokens = get current tokens
  local elapsed = now - last_refill
  tokens = min(max_tokens, tokens + elapsed * refill_rate)
  if tokens >= 1 then
    tokens = tokens - 1
    return ALLOWED
  else
    return REJECTED`} />
            <p><strong>Full Lua Script</strong>:</p>
            <CodeBlock language="lua" code={tokenBucketLua} />

            <h4>Algorithm 2: Sliding Window Log</h4>
            <p><strong>How it works</strong>:</p>
            <ul>
              <li>Store timestamp of every request in a sorted set</li>
              <li>On new request, remove all entries older than the window</li>
              <li>Count remaining entries; if &lt; limit → allow</li>
            </ul>
            <p><strong>Pros</strong>: Exact, no boundary issues</p>
            <p><strong>Cons</strong>: Memory-intensive (stores every timestamp)</p>
            <CodeBlock language="redis" code={slidingWindowLua} />

            <h4>Algorithm 3: Sliding Window Counter ⭐ (Best Balance)</h4>
            <p><strong>How it works</strong>:</p>
            <ul>
              <li>Combine fixed window counters with weighted overlap</li>
              <li><code>effective_count = prev_window_count × overlap_percentage + current_window_count</code></li>
              <li>Example: window = 1 min, at 0:30 → effective = prev × 0.5 + current</li>
            </ul>
            <p><strong>Pros</strong>: Memory efficient (two counters), smooth, no boundary spikes</p>
            <p><strong>Cons</strong>: Approximate (but very close to exact)</p>
            <CodeBlock language="text" code={`Redis:
  Key prev: ratelimit:{client}:{endpoint}:202603131000
  Key curr: ratelimit:{client}:{endpoint}:202603131001

  weight = (60 - seconds_into_current_window) / 60
  count = prev_count × weight + curr_count`} />

            <h4>Algorithm 4: Fixed Window Counter</h4>
            <p><strong>How it works</strong>:</p>
            <ul>
              <li>Counter per fixed time window (e.g., 0:00-1:00, 1:00-2:00)</li>
              <li><code>INCR key; if count &gt; limit → reject</code></li>
            </ul>
            <p><strong>Pros</strong>: Simple, memory efficient</p>
            <p><strong>Cons</strong>: Boundary problem: a burst at 0:59 and 1:01 allows 2× the limit in a 2-second span</p>

            <h4>Algorithm 5: Leaky Bucket</h4>
            <p><strong>How it works</strong>:</p>
            <ul>
              <li>Requests enter a FIFO queue (the "bucket")</li>
              <li>Processed at a fixed rate</li>
              <li>If queue is full → reject</li>
            </ul>
            <p><strong>Pros</strong>: Smooth output rate</p>
            <p><strong>Cons</strong>: Burst traffic fills the queue; old requests may time out</p>

            <h4>Recommendation</h4>
            <ContentTable
              headers={["Use Case", "Algorithm"]}
              rows={[
                { useCase: "General API rate limiting", algorithm: "Sliding Window Counter" },
                { useCase: "APIs that need burst tolerance", algorithm: "Token Bucket" },
                { useCase: "Strict rate enforcement", algorithm: "Sliding Window Log" },
              ]}
            />
          </section>
          <section>
            <p>Kafka carries rule updates and audit events without blocking the hot path.</p>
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
          <p>These endpoints are mostly internal middleware contracts plus admin APIs. Sketch the 429 response and rate-limit headers — interviewers notice those.</p>
          <section>
            <h3>Check Rate Limit (Internal)</h3>
            <CodeBlock language="text" code={"// Middleware call — not exposed externally\ncheckRateLimit(client_id, endpoint, timestamp) \u2192 {allowed: bool, remaining: int, retry_after: int}"} />
          </section>
          <section>
            <h3>Get Rate Limit Status</h3>
            <CodeBlock language="http" code={statusExample} />
          </section>
          <section>
            <h3>Rate Limit Response Headers (on every API response)</h3>
            <CodeBlock language="http" code={`X-RateLimit-Limit: 100
X-RateLimit-Remaining: 42
X-RateLimit-Reset: 1710320460`} />
          </section>
          <section>
            <h3>Rejected Response</h3>
            <CodeBlock language="http" code={rejectedExample} />
          </section>
          <section>
            <h3>Configure Rule (Admin)</h3>
            <CodeBlock language="http" code={configureRuleExample} />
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
          <p>The data model is small: counter keys in Redis, rule metadata in MySQL. Match each store to its access pattern.</p>
          <section>
            <h3>Redis: Rate Counters (Sliding Window Counter)</h3>
            <CodeBlock language="text" code={"Key:    ratelimit:{client_id}:{endpoint}:{window_start_epoch}\nValue:  integer (counter)\nTTL:    2 × window_size (keep previous window for weighted calculation)\n\nExample:\n  ratelimit:user123:/api/search:1710320400 → 45\n  ratelimit:user123:/api/search:1710320460 → 12"} />
          </section>
          <section>
            <h3>Redis: Token Bucket State</h3>
            <CodeBlock language="text" code={"Key:    ratelimit:token:{client_id}:{endpoint}\nValue:  Hash { tokens: float, last_refill_ts: epoch }\nTTL:    window_size + buffer"} />
          </section>
          <section>
            <h3>MySQL: Rate Limit Rules</h3>
            <CodeBlock language="sql" code={rateLimitRulesSchema} />
          </section>
          <section>
            <h3>MySQL: Client Tier Mapping</h3>
            <CodeBlock language="sql" code={clientTiersSchema} />
          </section>
          <section>
            <h3>Kafka: Rule Propagation &amp; Audit</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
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
          <p>Close with failure modes. What happens when Redis is down is the question you&apos;ll get every time.</p>
          <h3>General</h3>
          <ContentTable
            headers={["Technique", "Details"]}
            rows={[
              { technique: "Fail-Open", details: "If Redis is unreachable, allow the request (don't block legitimate traffic). Log for monitoring" },
              { technique: "Local Fallback", details: "Each API server maintains a local in-memory counter as fallback. Less accurate but functional" },
              { technique: "Redis Cluster HA", details: "3 masters + 3 replicas; automatic failover in < 15 seconds" },
              { technique: "Circuit Breaker", details: "If Redis latency > 5ms for > 10 consecutive calls, trip the breaker → fall back to local counting" },
            ]}
          />

          <h3>Problem-Specific Fault Tolerance</h3>

          <section>
            <h4>1. Race Conditions in Distributed Setting</h4>
            <ul>
              <li>Multiple API servers increment the same counter concurrently</li>
              <li><strong>Solution</strong>: Redis Lua scripts execute atomically (single-threaded Redis). The entire check-and-increment is one atomic operation</li>
              <li>Alternative: Use Redis <code>MULTI/EXEC</code> transactions</li>
            </ul>
          </section>

          <section>
            <h4>2. Clock Skew Across Servers</h4>
            <ul>
              <li>Different servers have slightly different clocks → window boundaries differ</li>
              <li><strong>Solution</strong>: Use Redis server time (<code>TIME</code> command) as the authoritative clock, not local server time</li>
            </ul>
          </section>

          <section>
            <h4>3. Redis Data Loss (Failover)</h4>
            <ul>
              <li>When a Redis master fails, the replica may not have the latest writes</li>
              <li><strong>Impact</strong>: Some clients get a few extra requests through during failover</li>
              <li><strong>Mitigation</strong>: Acceptable trade-off (over-allow briefly vs. blocking legitimate traffic)</li>
            </ul>
          </section>

          <section>
            <h4>4. Global Rate Limiting Across Data Centers</h4>
            <ul>
              <li>A user with 100 req/min limit hitting both US and EU data centers could get 200 req/min</li>
              <li><strong>Solutions</strong>:
                <ul>
                  <li><strong>Centralized Redis</strong>: All DCs talk to one Redis (adds latency)</li>
                  <li><strong>Sync-based</strong>: Each DC tracks locally, periodically syncs to a global counter via Kafka (slight over-allow during sync gap)</li>
                  <li><strong>Sticky routing</strong>: GeoDNS routes a user always to the same DC (simplest, but less resilient)</li>
                </ul>
              </li>
              <li><strong>Recommendation</strong>: Sticky routing for most cases; sync-based for strict global limits</li>
            </ul>
          </section>

          <section>
            <h4>5. Hot Client (Single Heavy User)</h4>
            <ul>
              <li>One client sending millions of requests → hot key in Redis</li>
              <li><strong>Solution</strong>: Shard by <code>client_id + endpoint</code> {'\u2192'} distributes across Redis cluster. For extreme cases, use local counters with periodic sync</li>
            </ul>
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
            <h3>Rate Limiting at Multiple Levels</h3>
            <CodeBlock language="text" code={`Level 1: Network/IP level     → Nginx connection limits, iptables
Level 2: API Gateway level    → Per API key, per endpoint (this design)
Level 3: Application level    → Per user, per resource (e.g., max 10 posts/day)
Level 4: Infrastructure level → Circuit breaker, bulkheads`} />
          </section>

          <section>
            <h3>Distributed Rate Limiting with Redis Lua Script (Token Bucket)</h3>
            <CodeBlock language="lua" code={tokenBucketLua} />
          </section>

          <section>
            <h3>Monitoring &amp; Alerting</h3>
            <ul>
              <li>Total requests allowed vs. rejected (ratio should be healthy)</li>
              <li>P99 latency added by rate limiter (target &lt; 1ms)</li>
              <li>Redis memory usage and operation throughput</li>
              <li>Alert when a client consistently hits their limit (potential abuse or need for tier upgrade)</li>
              <li>Dashboard showing top rate-limited clients and endpoints</li>
            </ul>
          </section>

          <section>
            <h3>Related problems</h3>
            <p>
              Rate limiting shares Redis atomicity patterns with <strong>#42 Like Count</strong> (sharded INCR) and
              <strong> #68 Flash Sale</strong> (Lua inventory scripts). Placement trade-offs mirror <strong>#110 API Gateway</strong>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>one algorithm and defend it with math (8 min)</li>
                <li>Redis+Lua atomicity, dimension keys (user/IP/API key),… (9 min)</li>
                <li>429 semantics and burst allowance are must-haves (8 min)</li>
              </ul>
            </li>
              <li>Start by scoping the limit dimensions — per API key, per IP, per endpoint, per user tier — before picking an algorithm.</li>
              <li>Compare token bucket (allows bursts) vs sliding window (smoother enforcement) and justify your choice for the stated SLA.</li>
              <li>Use Redis Patterns for Interview Systems: a Lua script gives atomic check-and-decrement across distributed gateway instances.</li>
              <li>Discuss placement using Interview Patterns — gateway (coarse, centralized) vs application middleware (fine-grained, context-aware) vs layered defense.</li>
              <li>Address the distributed counter problem: sticky sessions alone fail; every node must share state in Redis, not local memory.</li>
              <li>Specify the rejection contract: HTTP 429, <code>Retry-After</code> header, and optional rate-limit response headers (<code>X-RateLimit-Remaining</code>).</li>
              <li>Quantify overhead with Back-of-the-Envelope Estimation — target sub-millisecond per check at gateway scale.</li>
              <li>Common pitfall: implementing an in-process counter on a horizontally scaled fleet, which lets each instance grant the full quota independently.</li>
              <li>State the fail-open vs fail-closed policy explicitly: fail-open preserves availability when Redis is down; fail-closed protects revenue/abuse paths — most APIs default open with local burst logging.</li>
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
          <p>Walk through each fork and state what you'd pick for a general API gateway.</p>
          <section>
            <h3>Where Should the Rate Limiter Live?</h3>
            <ContentTable
              headers={["Placement", "Pros", "Cons", "When to Use"]}
              rows={[
                { placement: "API Gateway (centralized) ⭐", pros: "Single enforcement point; consistent; easy to manage rules", cons: "Gateway becomes bottleneck; adds latency to every request", when: "External-facing APIs; coarse-grained limits" },
                { placement: "Application middleware", pros: "Access to user context (auth, session); fine-grained rules", cons: "Must be implemented in every service; inconsistent enforcement", when: "Per-service, business-logic-aware limits" },
                { placement: "Sidecar proxy (Envoy/Istio)", pros: "Decoupled from application; works for any language", cons: "Operational complexity of service mesh; limited rule expressiveness", when: "Microservice architectures; east-west traffic" },
                { placement: "Client-side", pros: "Reduces unnecessary requests", cons: "Easily bypassed; not trustworthy", when: "As advisory companion to server-side enforcement" },
                { placement: "Network layer (iptables, WAF)", pros: "Extremely fast; kernel-level", cons: "Very coarse (IP-only); can't distinguish authenticated users", when: "DDoS mitigation; IP-level blocking" },
              ]}
            />
            <p><strong>Best practice</strong>: Layer them. Network-level DDoS protection → API Gateway coarse limits → Application middleware fine-grained limits.</p>
          </section>

          <section>
            <h3>Why Redis Specifically? Alternatives Compared</h3>
            <ContentTable
              headers={["Solution", "Latency", "Throughput", "Atomicity", "Persistence", "Distributed"]}
              rows={[
                { solution: "Redis ⭐", latency: "< 0.5 ms", throughput: "1M+ ops/sec", atomicity: "Lua scripts = atomic", persistence: "Optional (RDB/AOF)", distributed: "Redis Cluster" },
                { solution: "Memcached", latency: "< 0.5 ms", throughput: "1M+ ops/sec", atomicity: "CAS only (no Lua)", persistence: "None", distributed: "Client-side sharding" },
                { solution: "In-memory (local)", latency: "< 0.01 ms", throughput: "Unlimited", atomicity: "Thread-safe map", persistence: "None", distributed: "Not distributed" },
                { solution: "Database (PostgreSQL)", latency: "~5 ms", throughput: "~10K ops/sec", atomicity: "Transactions", persistence: "Yes", distributed: "Single-writer" },
              ]}
            />
            <p><strong>Why Redis wins</strong>: (1) Lua scripts execute atomically: the entire "check + increment + expire" is one operation with zero race condition risk. Memcached can't do this. (2) Built-in TTL handles window expiry automatically. (3) Redis Cluster gives us distributed operation. (4) If Redis is down, we fail-open (allow requests): cache loss is not catastrophic for rate limiting.</p>
            <p><strong>When local in-memory is better</strong>: If you only need per-server limits (not global), a thread-safe map with periodic cleanup is the fastest option and has zero network dependency. Example: Guava <code>RateLimiter</code> in Java.</p>
          </section>

          <section>
            <h3>Fail-Open vs Fail-Closed: The Critical Design Decision</h3>
            <CodeBlock language="text" code={`Fail-Open (allow requests when rate limiter is unavailable):
  ✓ Legitimate users are never blocked by infrastructure failures
  ✓ Higher availability for the overall system
  ✗ During outage, no rate limiting → abuse is possible
  ✗ Downstream services may be overwhelmed

  When to use: Most APIs — user experience > abuse prevention

Fail-Closed (reject requests when rate limiter is unavailable):
  ✓ Guaranteed rate enforcement even during failures
  ✗ Infrastructure failure blocks ALL users — outage
  ✗ Violates the "rate limiter should not reduce availability" principle

  When to use: Financial APIs, security-critical endpoints where abuse
               would cause more damage than downtime`} />
            <p><strong>Recommendation</strong>: Fail-open for 95% of use cases. Pair with monitoring to detect and respond to abuse during limiter outages.</p>
          </section>

          <section>
            <h3>Algorithm Selection Framework (Decision Tree)</h3>
            <CodeBlock language="text" code={`Q: Do you need to allow short bursts?
  YES → Token Bucket (burst = bucket size)
  NO  → Fixed Window Counter (simplest)

Q: Do you need smooth, predictable rate enforcement?
  YES → Leaky Bucket (constant output rate)
  NO  → Token Bucket is fine

Q: Is the "boundary burst" problem unacceptable?
  (2× allowed rate at window boundary with Fixed Window)
  YES → Sliding Window Counter or Sliding Window Log
  NO  → Fixed Window Counter

Q: Is memory a concern? (millions of unique clients)
  YES → Sliding Window Counter (2 integers per client per window)
  NO  → Sliding Window Log (stores every timestamp — O(rate_limit) per client)`} />
            <p><strong>Industry usage</strong>: Stripe uses Token Bucket. GitHub uses Sliding Window. Cloudflare uses Fixed Window with sub-second windows. Google Cloud uses Token Bucket with configurable burst.</p>
          </section>

          <section>
            <h3>The Distributed Rate Limiting Accuracy Problem</h3>
            <CodeBlock language="text" code={`Scenario: 100 req/min limit, 10 API servers

Ideal: All 10 servers check the same Redis counter → accurate global count

Reality:
  - Network latency to Redis: 0.5-2ms per check
  - Under heavy load: Redis becomes bottleneck
  - Optimization: batch increments locally, sync to Redis periodically

Trade-off spectrum:
  Accurate (every request checks Redis) ◄─────────► Fast (local counters, periodic sync)

  Stripe's approach: "Approximate" — each server tracks locally,
  syncs to Redis every 100ms. May over-allow by up to 10% during sync gaps.
  This is acceptable because rate limits are already approximate by nature.`} />
          </section>

          <section>
            <h3>Rate Limit Headers: The Full Standard (RFC 6585 + Draft)</h3>
            <CodeBlock language="http" code={`HTTP/1.1 200 OK
RateLimit-Limit: 100            # max requests in window
RateLimit-Remaining: 42         # requests left in current window
RateLimit-Reset: 1710320460     # Unix timestamp when window resets
RateLimit-Policy: 100;w=60      # 100 per 60-second window

HTTP/1.1 429 Too Many Requests
Retry-After: 30                 # seconds until client should retry
RateLimit-Limit: 100
RateLimit-Remaining: 0
RateLimit-Reset: 1710320460`} />
            <p>Including these headers on EVERY response (not just 429) is a best practice: it lets well-behaved clients self-throttle before hitting the limit.</p>
          </section>
        </div>
      ),
    },
  ],
};
