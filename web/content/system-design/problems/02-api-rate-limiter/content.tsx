import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Aggregate API traffic", calculation: "Given peak design throughput", value: "1,000,000 RPS" },
  { metric: "Active client API keys", calculation: "Given registered client base", value: "10,000,000 keys" },
  { metric: "Rate limit rule configurations", calculation: "Given tier and endpoint policies", value: "~100 rules" },
  { metric: "Token bucket memory per key", calculation: "Redis hash (tokens, timestamp, metadata)", value: "~120 bytes" },
  { metric: "Active working set memory (1M active keys)", calculation: "1M active keys x 120 bytes x 3 rules", value: "~360 MB" },
  { metric: "Sliding window log memory (100 req/min)", calculation: "1M active keys x 100 entries x 64 bytes in ZSET", value: "~6.4 GB (workload dependent)" },
  { metric: "Client-visible Redis check invocations", calculation: "1 check per incoming request (EVALSHA)", value: "1,000,000 checks/sec" },
  { metric: "Internal Redis engine operations", calculation: "1M checks x ~2-3 internal commands per Lua script", value: "~2M-3M internal ops/sec" },
];

const tokenBucketLua = `local key = KEYS[1]
local capacity = tonumber(ARGV[1])
local refill_rate = tonumber(ARGV[2])       -- tokens added per second (must be > 0)
local requested_cost = tonumber(ARGV[3]) or 1

-- For simplicity, current time is supplied by the caller.
-- In multi-gateway deployments where clock skew matters,
-- use Redis TIME or another trusted synchronized clock source.
local now = tonumber(ARGV[4])               -- epoch timestamp in seconds

-- Defensive configuration and parameter validation
if capacity == nil or capacity <= 0 then
    return redis.error_reply("invalid rate limit configuration: capacity must be > 0")
end

if refill_rate == nil or refill_rate <= 0 then
    return redis.error_reply("invalid rate limit configuration: refill_rate must be > 0")
end

if requested_cost == nil or requested_cost <= 0 then
    return redis.error_reply("invalid request cost: requested_cost must be > 0")
end

if now == nil or now <= 0 then
    return redis.error_reply("invalid timestamp")
end

-- Invariant: requested cost cannot exceed maximum bucket capacity
if requested_cost > capacity then
    return {0, 0, -1}  -- [0 = rejected, remaining = 0, retry_after = -1 (permanently impossible under policy)]
end

local data = redis.call('HMGET', key, 'tokens', 'last_refill')
local tokens = tonumber(data[1])
local last_refill = tonumber(data[2])

if tokens == nil or last_refill == nil then
    -- Initialize fresh bucket to full capacity
    tokens = capacity
    last_refill = now
else
    -- Refill tokens based on elapsed wall time
    local elapsed = math.max(0, now - last_refill)
    tokens = math.min(capacity, tokens + elapsed * refill_rate)
    last_refill = now
end

if tokens >= requested_cost then
    tokens = tokens - requested_cost
    redis.call('HMSET', key, 'tokens', tokens, 'last_refill', last_refill)
    -- Idle-state cleanup TTL: time required to refill from empty to full plus a safety margin
    local refill_duration = math.ceil(capacity / refill_rate)
    local ttl = math.max(refill_duration * 2, 60)
    redis.call('EXPIRE', key, ttl)
    return {1, math.floor(tokens), 0}  -- [1 = allowed, remaining_tokens, retry_after = 0]
else
    redis.call('HMSET', key, 'tokens', tokens, 'last_refill', last_refill)
    local tokens_needed = requested_cost - tokens
    local retry_after = math.ceil(tokens_needed / refill_rate)
    return {0, math.floor(tokens), retry_after}  -- [0 = rejected, remaining_tokens, retry_after_seconds]
end`;

const slidingWindowLogLua = `local key = KEYS[1]
-- For simplicity, current time is supplied by the caller in milliseconds.
-- In multi-gateway deployments where clock skew matters, use a synchronized clock source.
local now = tonumber(ARGV[1])          -- current timestamp in milliseconds
local window = tonumber(ARGV[2])       -- window duration in milliseconds
local limit = tonumber(ARGV[3])        -- maximum allowed requests in window (unit-cost requests)
local request_id = ARGV[4]             -- unique request identifier

-- Defensive argument validation
if now == nil or window == nil or limit == nil or window <= 0 or limit <= 0 or request_id == nil then
    return redis.error_reply("invalid sliding window log arguments")
end

-- Active rolling window interval is defined as (now - window, now].
-- Events with timestamp <= cutoff are strictly expired.
local cutoff = now - window

-- 1. Remove all entries older than or equal to the rolling window cutoff
redis.call('ZREMRANGEBYSCORE', key, 0, cutoff)

-- 2. Count currently admitted requests surviving in the active (now - window, now] interval
local count = redis.call('ZCARD', key)

-- 3. Check capacity before admitting (unit-cost enforcement)
if count >= limit then
    -- Find oldest surviving admitted request to calculate precise Retry-After
    local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
    local oldest_ts = tonumber(oldest[2])
    local retry_after_ms = math.max(1, (oldest_ts + window) - now)
    local retry_after_sec = math.ceil(retry_after_ms / 1000)
    return {0, count, retry_after_sec}  -- [0 = rejected, current_count, retry_after_seconds]
else
    -- 4. Admitted: add exactly one unique member with score = now
    local member = now .. ":" .. request_id
    redis.call('ZADD', key, now, member)
    local ttl_sec = math.max(math.ceil((window / 1000) * 2), 60)
    redis.call('EXPIRE', key, ttl_sec)
    return {1, limit - count - 1, 0}    -- [1 = allowed, remaining_quota, retry_after = 0]
end`;

const slidingWindowCounterLua = `local current_key = KEYS[1]
local previous_key = KEYS[2]
local limit = tonumber(ARGV[1])
local window_size = tonumber(ARGV[2])    -- window size in seconds (e.g., 60)
-- For simplicity, current elapsed seconds supplied by caller.
local current_second = tonumber(ARGV[3])  -- seconds elapsed in current window (0 to window_size - 1)
local requested_cost = tonumber(ARGV[4]) or 1

-- Defensive parameter validation
if limit == nil or limit <= 0 or window_size == nil or window_size <= 0 or current_second == nil or requested_cost == nil or requested_cost <= 0 then
    return redis.error_reply("invalid sliding window counter arguments")
end

local prev_count = tonumber(redis.call('GET', previous_key)) or 0
local curr_count = tonumber(redis.call('GET', current_key)) or 0

-- Time-weighted linear approximation of requests admitted in the rolling window
local weight = (window_size - current_second) / window_size
local estimated_before = prev_count * weight + curr_count

-- Check if admitting this request exceeds the configured limit
if estimated_before + requested_cost > limit then
    -- Retry-After is a conservative approximation: seconds until current window rolls over
    -- (Actual capacity continuously decays as the previous window weight decreases)
    local retry_after = math.max(1, window_size - current_second)
    return {0, math.floor(estimated_before), retry_after}  -- [0 = rejected, estimated_count, retry_after]
else
    local new_count = redis.call('INCRBY', current_key, requested_cost)
    if new_count == requested_cost then
        redis.call('EXPIRE', current_key, window_size * 2)
    end
    -- Estimated remaining capacity (conservative integer floor approximation to avoid overstating quota)
    local estimated_remaining = math.max(0, math.floor(limit - (estimated_before + requested_cost)))
    return {1, estimated_remaining, 0}  -- [1 = allowed, estimated_remaining, 0]
end`;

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
RateLimit-Limit: 100
RateLimit-Remaining: 0
RateLimit-Reset: 1710320460
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 1710320460

{
  "error": "rate_limit_exceeded",
  "message": "Rate limit exceeded. Please retry after 30 seconds."
}`;

const configureRuleExample = `POST /api/v1/admin/rate-rules
Content-Type: application/json

{
  "rule_id": "search_free_tier",
  "client_tier": "free",
  "endpoint": "/api/v1/search",
  "max_requests": 100,
  "window_seconds": 60,
  "algorithm": "sliding_window_counter"
}
`;

const rateLimitRulesSchema = `CREATE TABLE rate_limit_rules (
    rule_id          VARCHAR(64) PRIMARY KEY,
    client_tier      ENUM('free', 'premium', 'enterprise', 'internal'),
    endpoint_pattern VARCHAR(256) NOT NULL, -- regex or path prefix: /api/v1/search.*
    max_requests     INT NOT NULL,
    window_seconds   INT NOT NULL,
    algorithm        ENUM('token_bucket', 'sliding_window_counter', 'sliding_window_log') NOT NULL,
    action           ENUM('reject', 'log_only', 'throttle') DEFAULT 'reject',
    version          INT UNSIGNED DEFAULT 1,
    enabled          BOOLEAN DEFAULT TRUE,
    created_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_tier_endpoint (client_tier, endpoint_pattern)
);`;

const clientTiersSchema = `CREATE TABLE client_tiers (
    client_id     VARCHAR(128) PRIMARY KEY,
    tier          ENUM('free', 'premium', 'enterprise', 'internal') NOT NULL,
    custom_limits JSON,                     -- specific rule overrides for this client
    whitelisted   BOOLEAN DEFAULT FALSE,
    created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);`;

const kafkaEventDesign = `# Kafka Event Bus Topology for Rules Distribution and Violation Auditing

topics:
  rate-rules-updates:
    partitions: 8 # low volume for configuration updates
    partition_key: rule_id
    retention: 7 days
    replication_factor: 3
    min_insync_replicas: 2
    producer: "Rules Configuration Service (triggers on admin CRUD operations)"
    consumer_group: "gateway-rule-sync"
    consumer_behavior:
      - "Each API Gateway or sidecar proxy refreshes its local in-memory rules cache"
      - "Message payload contains monotonically increasing rule versions to ignore stale updates"
      - "Lag alerting triggers if consumer lag exceeds 30 seconds (SLO breach)"

  rate-limit-violations:
    partitions: 64
    partition_key: client_id # preserves per-client ordering for audit trails
    retention: 90 days # compliance and abuse investigations
    replication_factor: 3
    min_insync_replicas: 2
    producer: "Rate Limiter Middleware (asynchronous fire-and-forget on HTTP 429)"
    event_schema:
      event_id: "uuid"
      client_id: "string"
      endpoint: "string"
      tier: "string"
      limit: "integer"
      window_seconds: "integer"
      retry_after_seconds: "integer"
      timestamp: "epoch_seconds"
    consumer_groups:
      abuse-detector: "Flags clients exceeding rate limits repeatedly for automated key suspension or WAF IP blocks"
      analytics-sink: "Streams violation metrics to ClickHouse dashboards for rate limit visibility and capacity planning"
    dead_letter_queue: "rate-limit-violations-dlq (routes events after 3 failed processing attempts)"

execution_paths:
  synchronous_path: "Client request -> extract client identifier -> run Lua check in Redis -> return 200 or 429 (< 1ms)"
  asynchronous_path: "Rule configuration updates propagate via Kafka, while HTTP 429 audit events never block request traffic"`;

export const content: ProblemContent = {
  slug: "02-api-rate-limiter",
  quickCard: {
    kind: "hld",
    archetype: "A check on every API request at 1M RPS where the unlock is an atomic Redis Lua check-and-update plus a fail-open or fail-closed policy.",
    decisions: [
      { choice: "Token bucket as the default algorithm", why: "It allows bursts up to capacity B and holds the average at refill rate R. Sliding window log is exact but costs O(N)." },
      { choice: "Redis Lua script called with `EVALSHA`", why: "Separate GET and INCR race, so two gateways both read 99 and admit 101. Lua runs atomically on one shard in one round trip." },
      { choice: "Hash tags such as `{client_id}` in key names", why: "Multi-key scripts need every key in one Redis Cluster hash slot, which keeps them shard-local without locks." },
      { choice: "Endpoint-tier degradation when Redis is down", why: "Auth and payment fail closed. General reads fail open under a local ceiling of 100 RPS per gateway node." },
      { choice: "Rules cached in gateway memory, pushed over Kafka", why: "The rules DB stays off the hot path and 429 audit events go async." },
    ],
    numbers: [
      { label: "peak aggregate requests per second", value: "1,000,000 RPS" },
      { label: "p99 rate check latency", value: "< 1ms" },
      { label: "Redis memory per token bucket key", value: "~120 bytes" },
      { label: "limiter decision layer availability", value: "99.999%" },
    ],
    failures: [
      { what: "Redis primary dies during a traffic surge", fix: "Breakers switch to bounded local counters for 15 seconds while a replica is promoted, then gateways reconnect." },
      { what: "One viral API key overloads a single shard", fix: "Gateways lease 20-token batches from the global bucket and spend them locally, stranding unused tokens if one crashes." },
      { what: "Gateway clock skew shifts window boundaries", fix: "Have the Lua script call Redis `TIME` as the one authoritative clock, not caller timestamps." },
    ],
    followUps: [
      "A client limited to 100 per minute hits both US and EU datacenters. How do you stop it getting 200?",
      "How do you charge an expensive endpoint 10 tokens and a health check 0?",
      "An attacker rotates IPs to dodge per-IP limits. What do you enforce instead?",
    ],
  },
  stars: 3,
  category: "infrastructure",
  difficulty: "easy",
  companies: ["Stripe", "Google", "Amazon", "Microsoft", "Uber", "Lyft"],
  relatedConcepts: [
    "01-back-of-the-envelope-estimation",
    "13-redis-patterns-for-interview-systems",
    "05-consistent-hashing",
    "32-api-contract-and-integration-design",
    "37-backpressure-and-load-shedding",
  ],
  seniorDepth: {
    slug: "02-api-rate-limiter",
    targetLevel: "senior",
    sheetGuidance: {
      arch25:
        "Select one algorithm and justify it with mathematical rigor. Demonstrate atomic state management using Redis Lua scripts, define multi-dimension key schemas across API keys, IPs, and endpoints, and analyze the architectural trade-offs of gateway vs application-layer enforcement. HTTP 429 semantics and burst allowances are essential.",
      arch50:
        "Address distributed counter sharding with hash-slot constraints, clock skew mitigation across gateway nodes, dynamic rule hot-reloading without dropping counters, and operational telemetry including near-limit utilization and fallback activation metrics.",
      arch75:
        "For staff level, analyze preallocated regional quota budgets vs asynchronous delta synchronization, adversarial clients employing IP rotation or connection churn, centrally reserved local token lease trade-offs, and coordinating synchronous gateway limits with asynchronous worker job quotas without double-counting.",
    },
    preamble: {
      prompt:
        "Design a distributed API rate limiter. Clients send HTTP requests, and the system enforces per-tenant limits such as 1,000 requests per minute per API key, returning HTTP 429 when limits are exceeded. Support multiple limit dimensions and configurable rules.",
      clarifyingQuestions: [
        {
          question: "Do we enforce hard limits or permit controlled burst traffic?",
          why: "A token bucket allows short traffic bursts up to capacity while bounding the long-term average rate, whereas a fixed window counter is simpler but produces boundary traffic spikes at window rollovers.",
        },
        {
          question: "Accuracy vs memory overhead: do we require exact rolling counts or an approximate counter?",
          why: "A sliding window log provides exact rolling-window counts against the authoritative store with O(N) memory proportional to active requests, whereas a sliding window counter provides an O(1) memory approximation using time-weighted interpolation.",
        },
        {
          question: "Should enforcement live at the API gateway, in service mesh sidecars, or within individual microservices?",
          why: "An API gateway provides a single centralized enforcement point, whereas application-layer enforcement is required for computationally expensive endpoints with variable resource costs.",
        },
        {
          question: "Are rate limits scoped to a single region or enforced globally across multiple datacenters?",
          why: "Global enforcement can use centrally reserved regional budgets (bounding total usage without runtime sync) or asynchronous reconciliation with defined overshoot budgets, whereas routing all traffic to a centralized Redis deployment adds cross-region WAN latency.",
        },
      ],
      inScope: [
        "Per-API-key, per-user, and per-IP rate limits",
        "Configurable rules for requests per second, daily quotas, and burst allowances",
        "Distributed enforcement across horizontally scaled gateway instances",
        "HTTP 429 responses with standardized Retry-After and rate limit headers",
        "Administrative API to create, update, and manage rate limit rules dynamically",
      ],
      outOfScope: [
        "Volumetric Layer 3 and Layer 4 DDoS mitigation (handled at the network edge via WAF and anycast routing)",
        "Billing metering and financial invoicing for usage-based monetization",
        "OAuth token generation and identity provider authentication flows",
      ],
      assumptions: [
        "10 million registered API keys with a peak aggregate throughput of 1 million requests per second",
        "p99 rate check latency overhead under 1 millisecond on the synchronous request path",
        "Rule changes occur at most once per minute with an acceptable propagation delay under 30 seconds",
      ],
    },
    probes: [
      {
        question: "Token bucket vs sliding window counter: which do you choose and why?",
        answer:
          "The token bucket algorithm uses capacity B and refill rate R, allowing bursts up to B while maintaining a smooth average throughput of R. It is ideal for public developer APIs where product contracts allow short bursts, such as 1,000 requests per minute with bursts up to 50. The sliding window counter uses two fixed windows (current and previous) weighted by the elapsed time fraction, providing an O(1) memory approximation of a rolling window without storing individual timestamps. It avoids the 2x boundary spike of pure fixed windows. If the product requirement strictly demands that no more than N requests be admitted in any rolling 60-second interval, choose an exact sliding window log with a Redis sorted set (ZSET) and accept higher O(N) memory overhead. The recommended default is token bucket for burst-friendly developer APIs, and sliding window counter when smooth rolling limits with minimal memory overhead are preferred.",
        level: "senior",
      },
      {
        question: "Why use Redis with Lua scripts instead of separate GET and INCR commands?",
        answer:
          "Separate GET and INCR commands cause read-modify-write race conditions under concurrent requests. For example, if two gateway instances both read a count of 99 simultaneously and both increment, 101 requests will be admitted even when the limit is 100. A Lua script executes atomically on a single Redis shard, reading the state, computing new token counts or window weights, writing the updated state, and returning an allow or deny decision in a single network round trip. In Redis Cluster, multi-key operations require all keys to share the same hash slot via hash tags (such as {client_id}:key), ensuring shard-local atomic execution without distributed locks.",
        level: "senior",
      },
      {
        question: "How do you handle race conditions and hot keys in production?",
        answer:
          "While sharding Redis keys by composite identifiers like client_id + endpoint distributes normal traffic evenly across cluster shards, a single extremely viral API key still concentrates traffic on one shard. To mitigate hot-key CPU bottlenecks, introduce centrally reserved token leasing: each gateway instance atomically reserves a batch of tokens (such as 20 tokens) from the global Redis bucket, consumes them locally in memory, and requests another batch when depleted. Because lease tokens are atomically reserved from the authoritative global bucket before local consumption, serving requests from a valid lease does not itself over-admit the globally reserved quota. The primary trade-off is temporarily stranded unused capacity if a gateway crashes before consuming its lease.",
        level: "staff",
      },
      {
        question: "Do you need rate limiting at both the API gateway and the application layer?",
        answer:
          "Yes, because they address different architectural concerns. Gateway rate limiting (using Envoy or Kong) provides a coarse, centralized defense per IP address or API key before traffic reaches backend microservices, preventing cascading fleet overload. Application-layer rate limiting supports weighted operations, where an expensive operation like POST /reports costs 10 tokens while a lightweight GET /health costs 0 tokens. To avoid double penalization, do not duplicate the same counter across layers. Instead, let the gateway enforce an aggregate traffic ceiling while microservices check fine-grained endpoint weights using separate Redis key prefixes. Propagate request budget metadata via headers so downstream services are aware of remaining quota.",
        level: "staff",
      },
      {
        question: "How do you construct an HTTP 429 response with an actionable Retry-After header?",
        answer:
          "For token bucket rate limiters, calculate Retry-After as ceil((requested_tokens - current_tokens) / refill_rate) seconds. For sliding window logs, calculate the duration until the oldest surviving request timestamp in the sorted set exits the rolling window: ceil((oldest_ts + window - now) / 1000). For sliding window counters, Retry-After is approximate: returning the remaining seconds in the current fixed window is a conservative estimate, though capacity decays continuously over time. Include standardized headers (RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, and Retry-After) alongside common legacy headers (X-RateLimit-*). Additionally, log near-limit events when clients exceed 90% utilization to trigger automated sales upgrade workflows without disrupting legitimate traffic.",
        level: "senior",
      },
      {
        question: "If Redis experiences an outage, should the rate limiter fail open or fail closed?",
        answer:
          "Failing open preserves API availability but risks downstream service collapse under heavy traffic spikes, while failing closed prevents abuse but turns a limiter failure into a total API outage. The recommended production architecture uses endpoint-tier degradation: authentication and payment endpoints fail closed (or enforce strict local circuit breakers) to prevent credential stuffing and financial exploitation, while general read APIs fail open with a bounded local in-memory ceiling (such as 100 RPS per gateway node) to preserve user experience while limiting abuse. For long-term resiliency, deploy a multi-AZ Redis Cluster with automatic replica promotion to recover primary authority in under 15 seconds.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: In-Process Rate Limiting for Single Services",
        description:
          "Enforce limits per instance using in-memory token bucket libraries. This suits low-scale architectures or sticky-session deployments, but aggregate capacity scales with instance count, multiplying total admitted traffic across a cluster.",
        components: [
          "In-process token bucket map",
          "Per-route local configuration files",
        ],
        trigger:
          "Horizontal auto-scaling makes per-node limits ineffective, requiring shared state across instances.",
      },
      {
        phase: "Phase 2: Centralized Redis Cluster with Lua Scripts",
        description:
          "Deploy a dedicated rate-limiter middleware backed by a Redis Cluster partitioned by client hash tags. Execute Lua scripts for atomic token bucket operations and publish HTTP 429 violation events to Kafka for asynchronous audit logging.",
        components: [
          "Redis Cluster with primary and replica pairs",
          "Atomic Lua scripts",
          "API Gateway middleware plugin",
          "Rules administration database",
        ],
        trigger:
          "Multi-dimensional rate limits and weighted endpoints require application-layer integration.",
      },
      {
        phase: "Phase 3: Tiered Multi-Region Architecture for 1M+ RPS",
        description:
          "Implement centrally reserved token leasing combined with regional Redis clusters or preallocated regional quota budgets. Cache near-limit states in Envoy sidecars and operate a dedicated control plane for versioned rule rollouts.",
        components: [
          "Centrally reserved token lease manager",
          "Multi-region Redis clusters",
          "Rule control plane",
          "Prometheus metrics and SLO dashboards",
        ],
        trigger:
          "Cross-region quota circumvention or severe hot-key contention on top enterprise accounts.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Rate check p99 latency",
          target: "< 1ms",
          rationale: "Rate limiting is on the critical synchronous path for every API request.",
        },
        {
          metric: "Limiter decision layer availability",
          target: "99.999%",
          rationale: "In fail-closed configurations, rate limiter availability directly bounds overall API availability.",
        },
        {
          metric: "Rule propagation delay",
          target: "< 30s",
          rationale: "Operations teams must be able to adjust rate limits quickly during active incidents.",
        },
        {
          metric: "Fallback activation rate",
          target: "< 0.01%",
          rationale: "Tracks the percentage of requests processed by degraded local in-memory fallback during Redis failover.",
        },
      ],
      incidents: [
        {
          scenario: "Redis primary node fails during a major traffic surge",
          detection:
            "Rate limiter error rates rise, circuit breakers trip to local fallback counters, and Redis cluster failover alerts fire.",
          mitigation:
            "Gateway switches to bounded local fallback counters for 15 seconds while Redis Cluster promotes a replica to writable primary, after which gateways automatically reconnect and resume atomic Lua execution.",
        },
        {
          scenario: "A misconfigured rule accidentally sets limits to zero for all client keys",
          detection:
            "HTTP 429 response rate spikes to 100% within seconds of deploying a configuration change.",
          mitigation:
            "Canary configuration changes with automatic rollback on 429 ratio anomalies, and use a break-glass gateway switch to bypass the rate limiter.",
        },
        {
          scenario: "An attacker rotates IP addresses to bypass per-IP rate limits",
          detection:
            "A single API key generates requests across thousands of source IP addresses while individual IP volumes appear normal.",
          mitigation:
            "Enforce aggregate API key budgets alongside device fingerprinting, issue temporary key suspensions, and coordinate blocks with WAF layers.",
        },
      ],
      costDrivers: [
        "Redis memory footprint of roughly 120 bytes per active key for token bucket and sliding window counter, or variable O(N) memory for sliding window log",
        "Lua script CPU utilization on hot Redis shards, which represents the primary scaling cost compared to network bandwidth",
        "Audit log storage capacity in Kafka and ClickHouse for HTTP 429 events retained over 90 days",
      ],
      multiRegion:
        "Distinguish between two multi-region architectures. (1) Preallocated Regional Quota Budgets: partition the global quota across datacenters (for example, US=500, EU=300, APAC=200 for a 1,000 global cap) such that sum(regional budgets) <= global quota. This guarantees total admitted traffic never exceeds the global quota without runtime cross-region synchronization, but risks stranding unused quota in one region while another exhausts its allocation. (2) Independent Regional Counters with Asynchronous Synchronization: regions make local admission decisions and synchronize usage deltas asynchronously (via Kafka or background gossip). This model is eventually consistent, and temporary over-admission is bounded by aggregate admitted traffic across regions during the unsynchronized window. For strict global caps without stranded quotas, route all traffic through a centralized authoritative Redis cluster, accepting 50ms-150ms cross-region WAN latency.",
    },
  },
  title: "Design an API Rate Limiter",
  order: 2,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Start by clarifying which rate limits matter most for the scenario. You will typically focus on per-client throttling, configurable rules, and clear HTTP 429 responses, while client tiers and administrative dashboards serve as common follow-up topics.
          </p>
          <ul>
            <li>Limit the number of requests a client can send to an API within a defined time window.</li>
            <li>Support multiple rate limiting dimensions, including per user, per IP address, per API key, and per endpoint.</li>
            <li>Support configurable rules based on request counts across seconds, minutes, hours, or days.</li>
            <li>Return informative error responses with HTTP status 429 and a <code>Retry-After</code> header when limits are exceeded.</li>
            <li>Support distinct rate limiting tiers such as free, premium, and enterprise plans.</li>
            <li>Provide allowlist capabilities for trusted internal microservices and health check probes.</li>
            <li>Support hard limits that reject excess requests as well as soft limits that log warnings without blocking traffic.</li>
            <li>Provide an administrative dashboard to monitor rate limiting metrics and adjust rule thresholds in real time.</li>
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
          <p>
            Rate limiting sits directly on every synchronous request path, so latency overhead and fail-open vs fail-closed behaviors are the primary design priorities.
          </p>
          <ul>
            <li><strong>Ultra-Low Latency</strong>: The rate limit check must add less than 1 millisecond of latency overhead to each incoming request.</li>
            <li><strong>High Availability</strong>: Maintain 99.999% availability at the decision layer, using endpoint-tier degradation (fail-closed for security-critical endpoints, bounded local fallback for general APIs) during Redis failovers.</li>
            <li><strong>Distributed Enforcement</strong>: Enforce limits accurately across multiple application servers and datacenters for global rate limiting.</li>
            <li><strong>High Accuracy</strong>: Maintain strict counting accuracy on authoritative Redis shards, avoiding read-modify-write race conditions.</li>
            <li><strong>Scalability</strong>: Support peak loads of 1 million requests per second across millions of unique clients.</li>
            <li><strong>Fault Tolerance</strong>: Degrade gracefully when the rate limiting storage backend becomes unavailable.</li>
            <li><strong>Atomic Operations</strong>: Ensure check-and-increment operations execute atomically to eliminate race conditions under concurrent traffic.</li>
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
          <p>
            This capacity estimation separates client-side network round trips from internal Redis engine operations, and demonstrates how memory overhead varies by algorithm.
          </p>
          <CapacityTable rows={capacityRows} />
          <p>
            For token bucket and sliding window counters, rate limiting metadata consumes minimal memory (~120 bytes per key, totaling ~360 MB for 1 million active keys across 3 rules). In contrast, exact sliding window logs scale memory with admitted request volume (100 requests per key in a ZSET requires ~6.4 KB per key, totaling ~6.4 GB for 1 million active keys). Centralized Redis Lua executes as 1 client network round trip (EVALSHA) per incoming request, translating to ~2M to 3M internal Redis commands per second distributed across cluster shards.
          </p>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              During an interview, clarify fail-open vs fail-closed expectations before finalizing your Redis design because payment and authentication endpoints typically require fail-closed handling.
            </p>
          </div>
          <p>
            Follow the flow request by request. The gateway middleware intercepts every incoming call, retrieves matching rules from a local in-memory cache, and executes an atomic check in Redis before forwarding allowed traffic to backend services.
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
            <h3>Rate Limiter Middleware</h3>
            <p>
              The middleware layer intercepts incoming traffic to enforce rate limits before requests reach backend services, making placement between the API gateway and sidecar proxies a key design decision.
            </p>
            <ul>
              <li><strong>Placement</strong>: Operates as an API Gateway filter or as an Envoy sidecar proxy.</li>
              <li><strong>Centralized Enforcement</strong>: Every request passes through the middleware before reaching downstream microservices.</li>
              <li><strong>Execution Flow</strong>:
                <ol>
                  <li>Extract the client identifier such as the API key, user ID, or IP address from the request headers.</li>
                  <li>Retrieve applicable rate limit rules from the local in-memory cache, which periodically refreshes from the Rules DB every 30 seconds.</li>
                  <li>Execute the token bucket Lua script in Redis as an atomic read-modify-write operation, avoiding race conditions that occur with separate GET and INCR calls.</li>
                  <li>If the request is under the limit, allow it to proceed and attach the <code>X-RateLimit-Remaining</code> header to the response.</li>
                  <li>If the request exceeds the limit, reject it immediately with an HTTP <code>429 Too Many Requests</code> status code and a <code>Retry-After</code> header.</li>
                </ol>
              </li>
            </ul>
          </section>

          <section>
            <h3>Redis Cluster (Rate State Store)</h3>
            <p>
              We store rate counters in Redis to achieve sub-millisecond atomic read-modify-write operations without incurring multiple network hops per request.
            </p>
            <ul>
              <li><strong>Why Redis</strong>:
                <ul>
                  <li>In-memory storage delivers sub-millisecond check latency.</li>
                  <li>Lua scripts execute atomically on the target shard, running the entire check and decrement logic as a single operation.</li>
                  <li>Built-in key TTLs automatically expire stale counter keys.</li>
                  <li>The single-threaded execution model per shard eliminates concurrency lock contention.</li>
                </ul>
              </li>
              <li><strong>Deployment Topology</strong>: Redis Cluster configured with 6 nodes (3 primaries and 3 replicas) across availability zones for high availability.</li>
              <li><strong>Data Model</strong>: Keys follow the format <code>ratelimit:{'{client_id}'}:{'{endpoint}'}:{'{window}'}</code> with an integer counter value.</li>
            </ul>
          </section>

          <section>
            <h3>Rules Configuration Service</h3>
            <p>
              Rate limiting rules change infrequently but must propagate rapidly across all gateway instances, which we achieve through local caching combined with Kafka event updates.
            </p>
            <ul>
              <li><strong>Service Purpose</strong>: Provides an administrative API and management UI to create, update, and deactivate rate limiting rules.</li>
              <li><strong>Persistence and Caching</strong>: Persists rule definitions in MySQL and caches active rules in memory on each API Gateway node.</li>
              <li><strong>Rule Schema</strong>: Defined using YAML or JSON specifications that map limits per client tier and endpoint pattern. Validates that <code>capacity &gt; 0</code> and <code>refill_rate &gt; 0</code> before persisting.</li>
              <li><strong>Push-Based Updates</strong>: Emits rule change events to a Kafka topic so all gateway nodes immediately refresh their local cache.</li>
            </ul>
          </section>

          <section>
            <h3>Rate Limiting Algorithms: Deep Dive</h3>
            <p>
              Compare these five foundational rate limiting algorithms to justify your selection based on burst tolerance, memory overhead, and computational complexity.
            </p>

            <h4>Algorithm 1: Token Bucket (Recommended for Burst Tolerance)</h4>
            <p><strong>How it works</strong>:</p>
            <ul>
              <li>Each client is assigned a bucket with a maximum capacity of <code>B</code> tokens.</li>
              <li>Tokens replenish at a constant rate of <code>R</code> tokens per second based on elapsed wall time.</li>
              <li>Each incoming request consumes a defined cost (typically 1 token).</li>
              <li>If the bucket contains sufficient tokens, they are decremented and the request is admitted. Otherwise, the request is rejected with HTTP 429.</li>
            </ul>
            <p><strong>Pros</strong>: Accommodates short traffic bursts up to bucket capacity while maintaining a smooth average throughput bounded by the refill rate.</p>
            <p><strong>Cons</strong>: Requires tuning two interrelated parameters, including bucket capacity and refill rate.</p>
            <p><strong>Atomic Lua Script Implementation</strong>:</p>
            <CodeBlock language="lua" code={tokenBucketLua} />

            <h4>Algorithm 2: Sliding Window Log (Exact Rolling Window)</h4>
            <p><strong>How it works</strong>:</p>
            <ul>
              <li>Stores the timestamp of every admitted request in a Redis sorted set (ZSET).</li>
              <li>The active rolling window interval is defined as <code>(now - window, now]</code>, meaning any event timestamp older than or equal to <code>now - window</code> is expired.</li>
              <li>When a new request arrives, removes all timestamps in <code>[0, now - window]</code>.</li>
              <li>Counts surviving entries in the ZSET. If <code>count &ge; limit</code>, the request is rejected and <code>Retry-After</code> is calculated from the oldest surviving entry. The rejected request is not inserted into the set.</li>
              <li>If <code>count &lt; limit</code>, the request is inserted with a unique member identifier (<code>now:request_id</code>) and admitted.</li>
            </ul>
            <p><strong>Pros</strong>: Exact rolling-window enforcement against the authoritative limiter state with zero boundary anomaly issues.</p>
            <p><strong>Cons</strong>: High memory overhead (O(N) entries per active client) because every admitted request timestamp is stored in memory. The exact sliding-window-log implementation shown here assumes unit-cost requests. Supporting weighted request costs would require storing the weight of each event or expanding one logical request into multiple units, which changes the data model and memory characteristics.</p>
            <p><strong>Atomic Lua Script Implementation</strong>:</p>
            <CodeBlock language="lua" code={slidingWindowLogLua} />

            <h4>Algorithm 3: Sliding Window Counter (Memory-Efficient Approximation)</h4>
            <p><strong>How it works</strong>:</p>
            <ul>
              <li>Combines previous and current fixed window counters using a time-weighted sliding overlap.</li>
              <li>Calculates <code>estimated_before = prev_window_count * ((window - elapsed_seconds) / window) + current_window_count</code>.</li>
              <li>Admit the request if <code>estimated_before + request_cost &le; limit</code>, then increment the current bucket. Returns an estimated remaining quota (conservative integer floor). Otherwise, reject with HTTP 429.</li>
            </ul>
            <p><strong>Pros</strong>: Extremely memory efficient using only two integer counters per key while eliminating window boundary spikes.</p>
            <p><strong>Cons</strong>: Uses a linear interpolation approximation that assumes requests in the previous window were distributed uniformly. While the Lua script executes atomically, the algorithm itself remains an approximation of rolling-window usage, so remaining capacity and Retry-After are conservative estimates.</p>
            <p><strong>Atomic Lua Script Implementation</strong>:</p>
            <CodeBlock language="lua" code={slidingWindowCounterLua} />

            <h4>Algorithm 4: Fixed Window Counter</h4>
            <p><strong>How it works</strong>:</p>
            <ul>
              <li>Increments an integer counter mapped to a discrete time block (such as 10:00 to 10:01).</li>
              <li>If the counter exceeds the limit, subsequent requests within that window are rejected.</li>
            </ul>
            <p><strong>Pros</strong>: Simple to implement with minimal memory usage.</p>
            <p><strong>Cons</strong>: Suffers from boundary burst spikes, where traffic surges at 10:00:59 and 10:01:01 can allow up to twice the configured limit within two seconds.</p>

            <h4>Algorithm 5: Leaky Bucket</h4>
            <p><strong>How it works</strong>:</p>
            <ul>
              <li>Incoming requests enter a FIFO buffer queue.</li>
              <li>Requests are processed and released to backend servers at a constant, fixed rate.</li>
              <li>If the queue is full, new requests are dropped immediately.</li>
            </ul>
            <p><strong>Pros</strong>: Produces a strictly smooth, constant output rate regardless of traffic spikes.</p>
            <p><strong>Cons</strong>: Sudden bursts fill the queue, causing queue latency and potential client timeouts.</p>

            <h4>Algorithm Recommendation Matrix</h4>
            <ContentTable
              headers={["Use Case", "Recommended Algorithm", "Key Rationale"]}
              rows={[
                { useCase: "General API rate limiting", recommendedAlgorithm: "Token Bucket", keyRationale: "Permits controlled bursts up to bucket capacity while bounding average long-term throughput" },
                { useCase: "Smooth rolling limits with low memory", recommendedAlgorithm: "Sliding Window Counter", keyRationale: "O(1) memory per key that eliminates fixed-window boundary spikes via time-weighted approximation" },
                { useCase: "Strict rolling-window compliance", recommendedAlgorithm: "Sliding Window Log", keyRationale: "Provides exact rolling-window enforcement against the authoritative state without approximation, at the cost of O(N) memory" },
                { useCase: "Downstream traffic smoothing", recommendedAlgorithm: "Leaky Bucket", keyRationale: "Buffers burst traffic in a queue and drains to backend workers at a constant rate" },
              ]}
            />
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              Kafka distributes configuration updates asynchronously and captures HTTP 429 violation events for security auditing without adding latency to the synchronous request path.
            </p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
          <p>
            The rate limiter interface consists of internal middleware check contracts, administrative rule management endpoints, and standard HTTP response headers for client feedback.
          </p>
          <section>
            <h3>Check Rate Limit (Internal Middleware Signature)</h3>
            <CodeBlock
              language="typescript"
              code={`// Internal middleware contract executed on every API request
interface RateLimitRequest {
  clientId: string;
  endpoint: string;
  timestamp: number;
  cost?: number;
}

interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  limit: number;
  resetTimestamp: number;
}

function checkRateLimit(request: RateLimitRequest): Promise<RateLimitResult>;`}
            />
          </section>

          <section>
            <h3>Get Rate Limit Status</h3>
            <CodeBlock language="http" code={statusExample} />
          </section>

          <section>
            <h3>Standard Rate Limit Response Headers</h3>
            <CodeBlock
              language="http"
              code={`RateLimit-Limit: 100
RateLimit-Remaining: 42
RateLimit-Reset: 1710320460
RateLimit-Policy: 100;w=60

# Common legacy headers for backwards compatibility:
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 42
X-RateLimit-Reset: 1710320460`}
            />
          </section>

          <section>
            <h3>Rejected Request Response (HTTP 429)</h3>
            <CodeBlock language="http" code={rejectedExample} />
          </section>

          <section>
            <h3>Configure Rate Limit Rule (Admin Endpoint)</h3>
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
          <p>
            The data architecture pairs high-throughput in-memory Redis counters with persistent MySQL storage for rule definitions and tier configurations.
          </p>
          <section>
            <h3>Redis: Token Bucket Hash State</h3>
            <CodeBlock
              language="yaml"
              code={`key_format: ratelimit:{client_id}:{endpoint}:token
value:
  type: Hash
  fields:
    tokens: float
    last_refill: epoch_seconds
ttl: max(ceil((capacity / refill_rate) * 2), 60)`}
            />
          </section>

          <section>
            <h3>Redis: Sliding Window Counter Keys</h3>
            <CodeBlock
              language="yaml"
              code={`key_format: ratelimit:{client_id}:{endpoint}:{window_start_epoch}
value: Integer counter (incremented via INCRBY)
ttl: 2 * window_seconds # retains previous window for weighted calculation
example_keys:
  ratelimit:user_123:/api/v1/search:1710320400: 45
  ratelimit:user_123:/api/v1/search:1710320460: 12`}
            />
          </section>

          <section>
            <h3>Redis: Sliding Window Log (ZSET)</h3>
            <CodeBlock
              language="yaml"
              code={`key_format: ratelimit:{client_id}:{endpoint}:log
value: Sorted Set (Score = timestamp_ms, Member = timestamp_ms:request_id)
ttl: 2 * window_seconds`}
            />
          </section>

          <section>
            <h3>MySQL: Rate Limit Rules Table</h3>
            <CodeBlock language="sql" code={rateLimitRulesSchema} />
          </section>

          <section>
            <h3>MySQL: Client Tier Configurations Table</h3>
            <CodeBlock language="sql" code={clientTiersSchema} />
          </section>

          <section>
            <h3>Kafka: Event Bus Topic Schemas</h3>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
          <p>
            Designing resilient failure handling is critical because rate limiting operates on every synchronous API request path.
          </p>
          <section>
            <h3>General Resilience Strategies</h3>
            <ContentTable
              headers={["Strategy", "Operational Details"]}
              rows={[
                { strategy: "Endpoint-Tier Degradation", operationalDetails: "Authentication and payment endpoints fail closed (or enforce conservative local circuit-breaker caps) to prevent abuse, while general read APIs fail open with local in-memory limits to preserve availability." },
                { strategy: "Bounded Local Fallback", operationalDetails: "If Redis is unreachable, each API Gateway instance falls back to a local in-memory token bucket (e.g., 100 RPS ceiling) to prevent total downstream overload while preserving availability." },
                { strategy: "Redis Cluster High Availability", operationalDetails: "Deploy Redis Cluster with 3 primaries and 3 read replicas across availability zones, ensuring automatic replica promotion to primary in under 15 seconds upon node failure." },
                { strategy: "Circuit Breaker Protection", operationalDetails: "If Redis p99 latency exceeds 5 milliseconds across 10 consecutive probes, trip the circuit breaker and switch to local in-memory counting until Redis latency stabilizes." },
              ]}
            />
          </section>

          <h3>Problem-Specific Failure Scenarios</h3>

          <section>
            <h4>1. Race Conditions in Distributed Deployments</h4>
            <ul>
              <li>Multiple gateway nodes attempt to increment the same counter concurrently under high traffic.</li>
              <li><strong>Solution</strong>: Execute check-and-decrement logic within atomic Redis Lua scripts on a single-threaded Redis shard, eliminating read-modify-write races in a single round trip. In Redis Cluster, multi-key operations require hash tags like <code>{'{client_id}'}:key</code> to ensure shard co-location.</li>
            </ul>
          </section>

          <section>
            <h4>2. Clock Skew Across Distributed Nodes</h4>
            <ul>
              <li>Node clock drift across gateway instances can cause inconsistent window boundary calculations and refill errors.</li>
              <li><strong>Solution</strong>: For strict temporal consistency, have the Lua script call <code>redis.call(&apos;TIME&apos;)</code> as the authoritative centralized clock rather than relying entirely on local gateway system timestamps.</li>
            </ul>
          </section>

          <section>
            <h4>3. Redis Failover and Replica Lag</h4>
            <ul>
              <li>When a primary Redis node fails, an asynchronous replica promoted to primary may lack the most recent writes.</li>
              <li><strong>Impact and Mitigation</strong>: Temporary over-admission during the brief 15-second failover window is accepted as a standard trade-off to prevent blocking legitimate API traffic. Stale replicas are never used for read-only rate enforcement because rate limiting requires atomic write authority.</li>
            </ul>
          </section>

          <section>
            <h4>4. Global Rate Limiting Across Multiple Datacenters</h4>
            <ul>
              <li>A client with a 100 requests per minute quota making requests across US and EU datacenters could consume up to 200 requests per minute if counters are isolated.</li>
              <li><strong>Architectural Solutions</strong>:
                <ul>
                  <li><strong>Centralized Global Redis</strong>: All regions route rate checks to a single global Redis cluster, providing globally consistent enforcement against that single authority, but adding 50ms to 150ms cross-region WAN latency.</li>
                  <li><strong>Preallocated Regional Quota Budgets</strong>: Partition the global quota across datacenters (for example, US=500, EU=300, APAC=200 for a 1,000 global limit) such that the sum of regional budgets does not exceed the global limit. This guarantees total admitted traffic stays within the global quota without runtime synchronization, but risks stranding unused capacity in low-traffic regions.</li>
                  <li><strong>Asynchronous Synchronization with Delta Counters</strong>: Each region enforces a local quota partition and periodically synchronizes delta counts via Kafka or background gossip. This model is eventually consistent, and temporary over-admission is bounded by aggregate admitted traffic across regions during the unsynchronized window.</li>
                  <li><strong>Geo-DNS Sticky Routing</strong>: Route each client deterministically to a specific datacenter, keeping per-client state local while simplifying cluster topology.</li>
                </ul>
              </li>
              <li><strong>Recommendation</strong>: Use sticky routing for typical web services, preallocated budgets when global caps must be strictly bounded without cross-region WAN hops, and asynchronous budget synchronization for globally distributed API platforms.</li>
            </ul>
          </section>

          <section>
            <h4>5. Hot Keys Caused by Viral or Malicious Clients</h4>
            <ul>
              <li>A single high-volume API key sending millions of requests per second can overload a single Redis hash slot.</li>
              <li><strong>Solution</strong>: Composite key sharding distributes normal traffic across shards. For extreme hot keys, introduce centrally reserved token leasing: gateway instances atomically reserve a lease batch (such as 20 tokens) from the global Redis bucket, consume them locally in memory, and request a new batch when depleted. Because lease tokens are atomically reserved from the authoritative global bucket before local consumption, serving requests from a valid lease does not itself over-admit the globally reserved quota. The primary trade-off is temporarily stranded unused capacity if a gateway crashes before consuming its lease.</li>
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
            <h3>Multi-Tiered Rate Limiting Architecture</h3>
            <p>
              A defense-in-depth approach enforces rate limiting across four distinct infrastructure layers to protect backend resources at different granularities.
            </p>
            <ContentTable
              headers={["Level", "Layer", "Enforcement"]}
              rows={[
                { level: "1", layer: "Network and IP Layer", enforcement: "Nginx connection limits, iptables, and WAF rules" },
                { level: "2", layer: "API Gateway Layer", enforcement: "Per-API-key and per-endpoint throttling in this design" },
                { level: "3", layer: "Application Layer", enforcement: "Per-user business quotas, such as max 10 posts per day" },
                { level: "4", layer: "Infrastructure Layer", enforcement: "Circuit breakers, thread pool bulkheads, and backpressure" },
              ]}
            />
          </section>

          <section>
            <h3>Distributed Rate Limiting with Redis Lua Script</h3>
            <p>
              This atomic Lua script checks and decrements the token bucket state within a single Redis round trip.
            </p>
            <CodeBlock language="lua" code={tokenBucketLua} />
          </section>

          <section>
            <h3>Monitoring, Metrics, and Alerting</h3>
            <p>
              Track these operational metrics to detect service degradation and identify abusive client patterns.
            </p>
            <ul>
              <li><strong>Request Admission Ratio</strong>: Track the ratio of allowed requests to HTTP 429 rejections to detect abnormal traffic spikes.</li>
              <li><strong>Gateway Check Latency</strong>: Monitor p50, p95, and p99 latency overhead added by the rate limiter against the 1-millisecond SLO.</li>
              <li><strong>Redis Resource Utilization</strong>: Track memory consumption, CPU utilization per shard, and commands-per-second throughput.</li>
              <li><strong>Client Limit Saturation</strong>: Alert when specific clients repeatedly exceed 90% of their allocated rate limits for sales upgrade opportunities or abuse mitigation.</li>
              <li><strong>Fallback Activation Metrics</strong>: Track the frequency and duration of local in-memory fallback activations during Redis failover events.</li>
            </ul>
          </section>

          <section>
            <h3>Related Problems and Concepts</h3>
            <p>
              Rate limiting shares atomic state update patterns with <Link prefetch={false} href="/system-design/problems/42-like-count-high-profile" className="content-internal-link">Like Count (High-Profile)</Link> for distributed counters and <Link prefetch={false} href="/system-design/problems/68-flash-sale-system" className="content-internal-link">Flash Sale System</Link> for Redis Lua inventory decrement logic. Architectural placement and middleware trade-offs closely mirror <Link prefetch={false} href="/system-design/problems/110-api-gateway-kong" className="content-internal-link">API Gateway (Kong)</Link>. You can also explore foundational primitives in <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">Redis Patterns for Interview Systems</Link>, <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent Hashing</Link>, and <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">Back-of-the-Envelope Estimation</Link>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-Minute Interview Strategy</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on algorithm selection and Redis Lua atomicity before diving into multi-region synchronization unless staff depth is requested.</p>
                <ul className="minute-cut-list">
                  <li>Functional and Non-Functional Requirements (3 min)</li>
                  <li>Capacity Calculations and Throughput Math (4 min)</li>
                  <li>Algorithm Selection and Trade-Off Analysis (6 min)</li>
                  <li>Redis Cluster Architecture and Lua Atomicity (7 min)</li>
                  <li>Fault Tolerance and Failover Strategy (5 min)</li>
                </ul>
              </li>
              <li>Begin by clarifying limit dimensions, including per-API-key, per-IP, per-endpoint, and client tier rules, before selecting a specific algorithm.</li>
              <li>Compare token bucket against sliding window counters, justifying your choice based on whether the API requires burst tolerance or strict rolling-window enforcement.</li>
              <li>Reference <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">Redis Patterns for Interview Systems</Link> to explain how Redis Lua scripts guarantee atomic check-and-decrement operations across distributed gateway nodes.</li>
              <li>Discuss architectural placement by comparing centralized API gateway enforcement against application-layer middleware and sidecar proxies.</li>
              <li>Address the distributed counter synchronization challenge, explaining why sticky sessions are insufficient and how shared Redis state prevents quota multiplication.</li>
              <li>Define the client response contract explicitly, specifying HTTP 429 status codes, <code>Retry-After</code> intervals, and standard rate limit response headers.</li>
              <li>Quantify operational overhead using <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">Back-of-the-Envelope Estimation</Link> to prove that p99 latency overhead remains under 1 millisecond at 1 million requests per second.</li>
              <li>Highlight the common pitfall of relying on in-process counters across horizontally scaled fleets, which inadvertently multiplies total granted quota by the instance count.</li>
              <li>State the fail-open vs fail-closed policy clearly, noting that general APIs default to fail-open with local logging to preserve availability while financial endpoints fail closed.</li>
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
          <p>
            Evaluate these foundational architectural trade-offs to justify your rate limiter deployment and data store selection during an interview.
          </p>
          <section>
            <h3>Where Should the Rate Limiter Live?</h3>
            <ContentTable
              headers={["Placement", "Pros", "Cons", "When to Use"]}
              rows={[
                { placement: "API Gateway (Centralized) ⭐", pros: "Provides a single centralized enforcement point with uniform policy management and easy rule administration", cons: "Can become a performance bottleneck and add latency to every incoming request", when: "Public external-facing APIs requiring coarse-grained rate limits" },
                { placement: "Application Middleware", pros: "Provides access to rich user authentication and business context while supporting fine-grained weighted limits", cons: "Must be integrated into every microservice codebase with a risk of inconsistent enforcement across teams", when: "Service-specific business limits based on dynamic payload cost" },
                { placement: "Sidecar Proxy (Envoy / Istio)", pros: "Language agnostic, decoupled from application logic, and natively integrated with service mesh infrastructure", cons: "Introduces operational service mesh complexity with limited dynamic rule expressiveness", when: "Internal microservice east-west traffic and Kubernetes environments" },
                { placement: "Client-Side Throttling", pros: "Eliminates unnecessary network traffic and provides proactive client-side pacing", cons: "Easily bypassed by malicious clients and cannot be relied upon for security enforcement", when: "Advisory companion SDKs working alongside server-side rate limiters" },
                { placement: "Network Layer (iptables, WAF)", pros: "Delivers extremely fast kernel-level packet inspection to absorb volumetric attacks", cons: "Enforces coarse IP-only filtering and cannot inspect authenticated user tokens", when: "DDoS attack mitigation and volumetric IP blocking" },
              ]}
            />
            <p><strong>Best Practice</strong>: Implement defense in depth by combining network-layer DDoS filtering at the edge, coarse-grained API Gateway limits, and fine-grained application middleware for expensive operations.</p>
          </section>

          <section>
            <h3>Why Redis Specifically? Storage Alternatives Compared</h3>
            <ContentTable
              headers={["Solution", "Latency", "Throughput", "Atomicity", "Persistence", "Distributed"]}
              rows={[
                { solution: "Redis ⭐", latency: "< 0.5 ms", throughput: "1M+ ops/sec", atomicity: "Lua scripts execute atomically", persistence: "Optional (RDB / AOF)", distributed: "Redis Cluster" },
                { solution: "Memcached", latency: "< 0.5 ms", throughput: "1M+ ops/sec", atomicity: "Check-And-Set (CAS) only", persistence: "None (pure in-memory)", distributed: "Client-side sharding" },
                { solution: "In-Memory Local Map", latency: "< 0.01 ms", throughput: "Hardware bound", atomicity: "Thread-safe concurrent map", persistence: "None", distributed: "Single node only" },
                { solution: "Relational DB (PostgreSQL)", latency: "~5 ms", throughput: "~10K ops/sec", atomicity: "ACID transactions", persistence: "Durable persistence", distributed: "Primary with read replicas" },
              ]}
            />
            <p><strong>Why Redis is the optimal choice</strong>: First, Redis Lua scripts execute atomically on each shard, allowing check, increment, and expiration logic to complete in a single round trip without concurrency race conditions. Second, built-in key TTLs automatically expire stale rate limit windows without background cleanup threads. Third, Redis Cluster provides horizontal sharding and replication for high availability. Fourth, transient cache loss is acceptable because rate limiting state is ephemeral and fails open.</p>
            <p><strong>When local in-memory storage is preferred</strong>: If rate limits only need to be enforced per instance rather than globally, an in-memory concurrent map with sliding cleanup provides sub-millisecond execution with zero network dependencies, as seen in libraries like Google Guava RateLimiter.</p>
          </section>

          <section>
            <h3>Fail-Open vs Fail-Closed: The Critical Availability Decision</h3>
            <ContentTable
              headers={["Policy", "Advantages", "Risks", "When to Use"]}
              rows={[
                {
                  policy: "Fail-Open: allow requests when the rate limiter is unavailable",
                  advantages: "Legitimate users are never blocked by rate limiter infrastructure failures, preserving high availability for the overall platform",
                  risks: "During an outage, lack of rate enforcement leaves downstream services exposed, and downstream microservices may become overwhelmed by sudden spikes",
                  whenToUse: "General API gateways where user experience takes priority over strict throttling",
                },
                {
                  policy: "Fail-Closed: reject requests when the rate limiter is unavailable",
                  advantages: "Guarantees absolute rate enforcement even during backend failures",
                  risks: "Infrastructure failure blocks all legitimate users, causing a complete API outage and violating the principle that rate limiters should not degrade service availability",
                  whenToUse: "Financial transaction APIs and security-critical authentication endpoints",
                },
              ]}
            />
            <p><strong>Recommendation</strong>: Adopt endpoint-tier degradation. Default to fail-open with bounded local in-memory limits for general API routes, and configure fail-closed enforcement for authentication and billing endpoints.</p>
          </section>

          <section>
            <h3>Algorithm Selection Framework</h3>
            <ContentTable
              headers={["Decision", "If Yes", "If No"]}
              rows={[
                {
                  decision: "Do you require exact rolling-window enforcement against the authoritative store?",
                  ifYes: "Sliding Window Log: stores every timestamp in a Redis ZSET with O(N) memory",
                  ifNo: "Proceed to the next question",
                },
                {
                  decision: "Do you need to allow short traffic bursts up to a defined burst capacity?",
                  ifYes: "Token Bucket: burst capacity = bucket size B, with smooth average refill rate R",
                  ifNo: "Proceed to the next question",
                },
                {
                  decision: "Do you need a smooth rolling window with low O(1) memory per key?",
                  ifYes: "Sliding Window Counter: time-weighted linear interpolation of 2 fixed windows",
                  ifNo: "Proceed to the next question",
                },
                {
                  decision: "Do you need to strictly smooth egress traffic draining to backend services?",
                  ifYes: "Leaky Bucket: FIFO queue draining at constant rate",
                  ifNo: "Fixed Window Counter: simplest counter that accepts 2x bursts at boundaries",
                },
              ]}
            />
            <p><strong>Algorithm Trade-Off Summary</strong>: Token bucket is the most common industry standard for developer APIs due to burst tolerance. Sliding window counter offers the best balance of memory efficiency and boundary smoothing. Sliding window log is reserved for strict compliance requirements where approximation cannot be tolerated.</p>
          </section>

          <section>
            <h3>Distributed Rate Limiting: Exactness vs Latency Spectrum</h3>
            <p>
              Consider a 100 requests per minute limit across 10 API servers. In the ideal model, all 10 servers check a centralized Redis counter on every request, ensuring single-authority accuracy.
            </p>
            <ul>
              <li><strong>Network latency</strong>: 0.5ms to 1ms per synchronous check.</li>
              <li><strong>High aggregate load</strong>: Redis Cluster experiences hot-shard CPU pressure under viral keys.</li>
              <li><strong>Mitigation</strong>: Centrally reserved token leases prefetch batches of 20 tokens to reduce Redis throughput by 20x.</li>
            </ul>
            <p>
              The trade-off spectrum runs from accurate admission, where every request checks Redis, to fast admission through centrally reserved token leases.
            </p>
            <p>
              Each gateway instance atomically reserves a batch of 20 tokens from the global Redis bucket and consumes them locally in memory. Because tokens are reserved centrally before local consumption, serving requests from a valid lease does not itself over-admit the globally reserved quota. The primary trade-off is that if a gateway node crashes, its unconsumed reserved tokens remain temporarily stranded until lease expiry.
            </p>
          </section>

          <section>
            <h3>Rate Limit Response Headers: Standard Specifications</h3>
            <CodeBlock
              language="http"
              code={`HTTP/1.1 200 OK
RateLimit-Limit: 100            # Maximum allowed requests within window
RateLimit-Remaining: 42         # Remaining allowed requests in current window
RateLimit-Reset: 1710320460     # Unix timestamp when the current window resets
RateLimit-Policy: 100;w=60      # Policy: 100 requests per 60-second window

HTTP/1.1 429 Too Many Requests
Retry-After: 30                 # Seconds until the client may retry
RateLimit-Limit: 100
RateLimit-Remaining: 0
RateLimit-Reset: 1710320460`}
            />
            <p>Including standardized rate limit headers on every HTTP response allows well-behaved API clients to throttle their own request cadence proactively before encountering HTTP 429 rejections.</p>
          </section>
        </div>
      ),
    },
  ],
};
