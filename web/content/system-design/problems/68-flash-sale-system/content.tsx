import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Concurrent users at sale start", calculation: "Given", value: "1M+" },
  { metric: "Purchase attempts / sec (T=0)", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "500K" },
  { metric: "Items for sale", calculation: "Given", value: "1,000 - 10,000 units" },
  { metric: "Time to sell out", calculation: "Given", value: "5-30 seconds" },
  { metric: "Page load requests / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "2M (pre-sale refresh storm)" },
  { metric: "Bot traffic ratio", calculation: "Given", value: "30-50% of requests" },
];

const luaScript = `-- Keys: flash_stock:{sale_id}:{sku_id}, user_limit:{sale_id}:{user_id}
-- Args: user_id, quantity

-- Step 1: Check per-user purchase limit
local user_purchased = redis.call('GET', KEYS[2])
if user_purchased and tonumber(user_purchased) >= 2 then
  return {0, 'LIMIT_EXCEEDED'}
end

-- Step 2: Atomic stock decrement
local remaining = redis.call('DECRBY', KEYS[1], ARGV[2])
if remaining < 0 then
  redis.call('INCRBY', KEYS[1], ARGV[2])  -- undo
  return {0, 'SOLD_OUT'}
end

-- Step 3: Record user purchase count
redis.call('INCRBY', KEYS[2], ARGV[2])
redis.call('EXPIRE', KEYS[2], 86400)

return {1, remaining}`;

const virtualQueue = `T-5 min: Users "Enter Queue" early
  Position assigned: INCR queue_position:{sale_id} --> position 347,231
  User shown: "Your position: 347,231. Estimated wait: ~5 minutes"

T=0: Sale starts. Queue processes users FIFO.
  Gate rate: 10,000 users admitted per second (tunable)
  
  Admitted users:
  1. Receive short-lived JWT token (valid 60 seconds)
  2. Token authorizes call to purchase API
  3. Purchase API validates token --> runs Lua script on Redis
  
  Users not yet admitted:
  - See "Please wait..." with live position via WebSocket/SSE
  - Position updates every 5 seconds
  
  Stock gone:
  - Broadcast SOLD_OUT to ALL remaining queue members immediately
  - Don't make users wait if nothing left to buy

Queue implementation:
  Redis sorted set: ZADD queue:{sale_id} {timestamp} {user_id}
  Processing: ZPOPMIN queue:{sale_id} 10000  (pop 10K per second)`;

const antiBotLayers = `Layer 1: CDN/WAF (Cloudflare, AWS WAF)
  - Rate limit per IP: max 10 req/sec
  - Known bot signatures blocked
  - JavaScript challenge (bots can't execute JS)
  - TLS fingerprinting (JA3 hash) -- flag non-browser clients

Layer 2: Queue Entry Validation
  - CAPTCHA at queue entry (invisible reCAPTCHA)
  - Device fingerprint (canvas hash, WebGL, screen resolution)
  - Account age check: accounts < 24 hours old --> blocked

Layer 3: Purchase Validation
  - One purchase per user_id (Redis user_limit)
  - One purchase per device_fingerprint
  - One purchase per payment method

Layer 4: Post-Purchase Fraud Detection
  - Multiple orders to same shipping address from different accounts --> cancel
  - Reseller pattern detection --> flag`;

const redisKeys = `flash_stock:{sale_id}:{sku_id}      --> INT (atomic DECR)
user_limit:{sale_id}:{user_id}      --> INT (max 2), TTL 86400
reservation:{token}                 --> JSON { user_id, sku_id, qty }, TTL 600
queue_position:{sale_id}            --> INT (INCR for each entrant)
queue:{sale_id}                     --> Sorted Set { user_id: timestamp }
admission:{sale_id}:{user_id}       --> "admitted", TTL 60
device:{sale_id}:{fingerprint}      --> user_id, TTL 86400`;

const pgSchema = `CREATE TABLE flash_sales (
    sale_id         UUID PRIMARY KEY,
    name            VARCHAR(255),
    start_time      TIMESTAMPTZ NOT NULL,
    end_time        TIMESTAMPTZ NOT NULL,
    status          ENUM('scheduled','active','ended','cancelled'),
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE flash_sale_items (
    sale_id         UUID NOT NULL,
    sku_id          VARCHAR(50) NOT NULL,
    flash_price     DECIMAL(10,2) NOT NULL,
    original_price  DECIMAL(10,2) NOT NULL,
    total_stock     INT NOT NULL,
    sold_count      INT DEFAULT 0,
    PRIMARY KEY (sale_id, sku_id)
);

CREATE TABLE flash_sale_orders (
    order_id        UUID PRIMARY KEY,
    sale_id         UUID NOT NULL,
    user_id         UUID NOT NULL,
    sku_id          VARCHAR(50) NOT NULL,
    quantity        INT NOT NULL,
    price           DECIMAL(10,2),
    status          ENUM('reserved','paid','cancelled','expired'),
    reservation_token VARCHAR(64),
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    INDEX idx_sale_user (sale_id, user_id)
);`;

const ftTableRows = [
  { concern: "Redis crash mid-sale", solution: "Redis Cluster + WAIT 1 for replica sync; safety buffer (load 990/1000); post-sale reconciliation" },
  { concern: "Overselling", solution: "Lua script is atomic; remaining < 0 check with undo via INCRBY" },
  { concern: "Payment timeout", solution: "Reservation TTL 10 min; expired reservations auto-INCR stock back" },
  { concern: "Double purchase", solution: "Idempotency key + user_limit in Lua script" },
  { concern: "1M page loads", solution: "CDN pre-rendered static pages; zero origin load until Buy click" },
  { concern: "Bot sniping", solution: "Multi-layer: CAPTCHA, device fingerprint, rate limit, account age" },
  { concern: "Queue fairness", solution: "Sorted set with timestamp score: strict FIFO ordering" },
];

const queueVsNoQueue = `No Queue:
  500K req/sec all hit API + Redis directly.
  Redis handles it. BUT: API servers, load balancers, network with
  500K concurrent connections --> likely crash.
  Result: errors, unfair (network latency determines winners).

Virtual Queue (recommended):
  All users enqueued. Admitted at controlled rate (10K/sec).
  API servers handle 10K/sec comfortably.
  Result: fair (FIFO), stable (no crashes), users wait 30-60s in queue.
  Trade-off: slight wait for fairness and stability.`;

const enterQueueApi = `POST /api/v1/flash-sale/{sale_id}/enter-queue
{
  "captcha_token": "recaptcha-response-token",
  "device_fingerprint": "fp-hash-abc"
}
Response: 200 OK
{
  "queue_position": 12345,
  "estimated_wait_seconds": 120,
  "queue_token": "qt-uuid"
}`;

const purchaseApi = `POST /api/v1/flash-sale/{sale_id}/purchase
Idempotency-Key: "purchase-user123-sale456"
Authorization: Bearer {admission_jwt}
{
  "sku_id": "SKU-FLASH-1",
  "quantity": 1
}
Response: 200 OK
{
  "status": "reserved",
  "reservation_token": "res-uuid",
  "payment_deadline": "2026-03-14T11:10:00Z",
  "remaining_stock": 423
}
OR { "status": "sold_out" }
OR { "status": "limit_exceeded" }`;

const saleStatusApi = `GET /api/v1/flash-sale/{sale_id}/status
Response: 200 OK
{
  "sale_id": "sale-456",
  "status": "active",
  "items": [
    {"sku_id": "SKU-FLASH-1", "name": "iPhone 16", "flash_price": 499.00,
     "original_price": 999.00, "total_stock": 1000, "remaining": 423}
  ]
}`;



const commonApiErrors = buildApiErrors(["payment"], []);
export const content: ProblemContent = {
  slug: "68-flash-sale-system",
  category: "commerce-marketplace",
  difficulty: "hard",
  companies: ["Alibaba","Amazon","Flipkart","Shopify"],
  apiErrorDomains: ["payment"],
  relatedConcepts: ["13-redis-patterns-for-interview-systems","07-cap-theorem-and-consistency-models","31-system-design-interview-patterns","09-sharding-and-partitioning"],
  seniorDepth: {
  "slug": "68-flash-sale-system",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch50": "Show domain depth beyond the baseline: async pipelines, consistency semantics, and operational SLOs.",
    "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  "preamble": {
    "prompt": "Design Flash Sale System.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Inventory pre-warming, Request queuing, Atomic decrement?",
        "why": "Forces scope negotiation — senior candidates trim before drawing boxes."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
      }
    ],
    "inScope": [
      "Inventory pre-warming",
      "Request queuing",
      "Atomic decrement",
      "Fairness under extreme write contention",
      "Graceful degradation",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Recommendation engine (#48)",
      "Review/rating system (#70)",
      "Warehouse management (WMS) internals"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for flash sale system in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design Inventory pre-warming?",
      "answer": "Inventory pre-warming: When designing inventory pre-warming in flash sale system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare inventory pre-warming to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design request queuing?",
      "answer": "request queuing: When designing request queuing in flash sale system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare request queuing to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design atomic decrement?",
      "answer": "atomic decrement: When designing atomic decrement in flash sale system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare atomic decrement to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design fairness under extreme write contention?",
      "answer": "fairness under extreme write contention: When designing fairness under extreme write contention in flash sale system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare fairness under extreme write contention to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "How would you design graceful degradation?",
      "answer": "graceful degradation: When designing graceful degradation in flash sale system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare graceful degradation to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core flash sale system flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
  }
} as any,
  title: "Design a Flash Sale System",
  order: 68,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Scheduled sales</strong>: Admin schedules flash sale with start/end time, SKUs, quantities, discounted prices</li>
          <li><strong>Countdown timer</strong>: Show countdown to sale start; reveal items at exact start time</li>
          <li><strong>Atomic purchase</strong>: Click Buy, atomically decrement stock, reserve for payment</li>
          <li><strong>Virtual queue</strong>: Enqueue users with position if traffic exceeds capacity</li>
          <li><strong>Purchase limits</strong>: Max 1-2 units per user per SKU (prevent scalpers)</li>
          <li><strong>Real-time stock display</strong>: Show remaining stock count</li>
          <li><strong>Fairness</strong>: First-come-first-served; no advantage from refreshing</li>
          <li><strong>Anti-bot</strong>: Prevent automated bots from sniping all stock</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Extreme Throughput</strong>: Handle 1M+ concurrent users at T=0</li>
          <li><strong>Low Latency</strong>: Purchase decision in &lt; 100 ms</li>
          <li><strong>Strong Consistency</strong>: No overselling: if 1,000 units, exactly 1,000 orders max</li>
          <li><strong>Availability</strong>: Graceful degradation under extreme load</li>
          <li><strong>Fairness</strong>: FIFO ordering guaranteed</li>
          <li><strong>Idempotent</strong>: Double-click must not create two orders</li>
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
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>The Critical Purchase Path: Redis Lua Script</h3>
            <p>The entire purchase decision must be atomic and &lt; 1 ms:</p>
            <CodeBlock language="lua" code={luaScript} />
            <p><strong>Why Lua script and not separate commands?</strong> Entire script executes atomically in Redis. Separate DECR + check has a race window. 500K attempts/sec handled by single Redis node (single-threaded serialization).</p>
          </section>

          <section>
            <h3>Virtual Queue: Handling 1M Concurrent Users</h3>
            <p>Problem: 1M users hit Buy at T=0. Even if Redis can handle it, API servers and load balancers collapse under 500K concurrent TCP connections.</p>
            <p>Solution: Virtual Queue (controlled admission)</p>
            <CodeBlock language="text" code={virtualQueue} />
          </section>

          <section>
            <h3>Anti-Bot Measures</h3>
            <CodeBlock language="text" code={antiBotLayers} />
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
            <h3>Enter Queue</h3>
            <CodeBlock language="http" code={enterQueueApi} />
          </section>
          <section>
            <h3>Purchase (After Admitted)</h3>
            <CodeBlock language="http" code={purchaseApi} />
          </section>
          <section>
            <h3>Get Sale Status</h3>
            <CodeBlock language="http" code={saleStatusApi} />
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
            <h3>Redis: Flash Sale State</h3>
            <CodeBlock language="text" code={redisKeys} />
          </section>
          <section>
            <h3>PostgreSQL: Durable Records</h3>
            <CodeBlock language="sql" code={pgSchema} />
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
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftTableRows}
          />
          <section>
            <h3>Specific: Redis Data Loss Mid-Sale</h3>
            <p>If primary crashes, replica may miss last 1-2 sec of DECRs: up to 10-20 items oversold.</p>
            <p>Mitigations:</p>
            <ol>
              <li><strong>WAIT command</strong>: <code>WAIT 1 0</code> after Lua script ensures at least 1 replica ACKs before responding (+1ms latency)</li>
              <li><strong>Safety buffer</strong>: For 1000-unit sale, load only 990 into Redis. Hold 10 as buffer for replication lag.</li>
              <li><strong>Post-sale reconciliation</strong>: Count confirmed orders in PostgreSQL. If orders &gt; total_stock, cancel excess (last-in-first-cancelled). Notify affected users within minutes.</li>
            </ol>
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
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Frame the entire problem as a Contention pattern on finite inventory — the goal is protecting downstream services from a 1000× traffic spike at T=0.</li>
              <li>Lead with CDN and Edge Delivery: serve a static pre-rendered sale page so 1M page loads never touch origin.</li>
              <li>Gate purchase requests through a virtual queue that admission-controls at a calculated drain rate using Back-of-the-Envelope Estimation.</li>
              <li>Decrement inventory atomically in Redis via a Lua script — never hit PostgreSQL for stock checks during the sale window.</li>
              <li>Apply Circuit Breaker and Retries and Bulkheads on the checkout path so a slow payment provider does not cascade into total failure.</li>
              <li>Plan for oversell: replication lag can lose 1–2 seconds of decrements — use a safety buffer and post-sale reconciliation to cancel excess orders.</li>
              <li>Reject early clicks with server-side <code>start_time</code> validation regardless of client clock skew.</li>
              <li>Common pitfall: letting all 1M users hit the inventory API simultaneously without queue gating or edge caching.</li>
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
            <h3>Pre-Rendered Static Pages: Surviving the Traffic Spike</h3>
            <p>CDN serves static sale page to 1M users with zero origin load. JS countdown is client-side. At T=0 JS reveals Buy button. Only purchase API calls hit origin (gated by virtual queue to ~10K/sec). Without this: 1M simultaneous requests = origin crash.</p>
          </section>

          <section>
            <h3>Countdown Precision</h3>
            <p>Fetch server time on page load once, compute client clock drift, adjust countdown. Server-side gate rejects any Buy request before <code>sale.start_time</code> regardless of client clock. Ultimate safeguard against clock skew.</p>
          </section>

          <section>
            <h3>Queue vs No Queue</h3>
            <CodeBlock language="text" code={queueVsNoQueue} />
          </section>

          <section>
            <h3>Why Not Just Auto-Scale?</h3>
            <p>Auto-scaling takes 2-5 minutes to spin up new instances. Flash sale goes from 0 to 500K req/sec in &lt; 1 second. By the time scaling kicks in, sale is OVER (sold out in 5-30 sec). Solution: Pre-provision servers 24h before + CDN for page loads + Queue for API gating + Redis for stock (single node, no scaling needed).</p>
          </section>
        </div>
      ),
    },
  ],
};
