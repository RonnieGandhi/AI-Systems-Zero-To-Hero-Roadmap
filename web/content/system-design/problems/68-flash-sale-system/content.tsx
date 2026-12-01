import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Concurrent users at sale start", calculation: "Peak assumption", value: "1M+" },
  { metric: "Purchase attempts / sec (T=0)", calculation: "Peak assumption", value: "500K" },
  { metric: "Items for sale", calculation: "Given", value: "1,000 - 10,000 units" },
  { metric: "Time to sell out", calculation: "Given", value: "5-30 seconds" },
  { metric: "Page load requests / sec", calculation: "Peak refresh-storm assumption", value: "2M (pre-sale refresh storm)" },
  { metric: "Bot traffic ratio", calculation: "Given", value: "30-50% of requests" },
];

const luaScript = `-- Keys:
-- 1: flash_stock:{sale_id}:{sku_id}
-- 2: user_limit:{sale_id}:{user_id}
-- 3: idempotency:{sale_id}:{idempotency_key}
-- 4: reservation:{reservation_token}
-- 5: device:{sale_id}:{fingerprint}
-- Args: user_id, sku_id, quantity, reservation_token, idempotency_key, device_fingerprint

-- Step 0: Return the original result for a retried request
local previous = redis.call('GET', KEYS[3])
if previous then
  return {2, previous}
end

-- Step 1: Check per-user purchase limit
local user_purchased = redis.call('GET', KEYS[2])
local quantity = tonumber(ARGV[3])
if user_purchased and tonumber(user_purchased) + quantity > 2 then
  return {0, 'LIMIT_EXCEEDED'}
end

-- Step 2: Check per-device purchase ownership
local device_user = redis.call('GET', KEYS[5])
if device_user and device_user ~= ARGV[1] then
  return {0, 'DEVICE_LIMIT_EXCEEDED'}
end

-- Step 3: Atomic stock decrement
local remaining = redis.call('DECRBY', KEYS[1], quantity)
if remaining < 0 then
  redis.call('INCRBY', KEYS[1], quantity)  -- undo
  return {0, 'SOLD_OUT'}
end

-- Step 4: Record purchase limits and reservation
redis.call('INCRBY', KEYS[2], quantity)
redis.call('EXPIRE', KEYS[2], 86400)
redis.call('SET', KEYS[5], ARGV[1], 'EX', 86400)
redis.call('SET', KEYS[4], cjson.encode({
  user_id = ARGV[1],
  sku_id = ARGV[2],
  qty = quantity
}), 'EX', 600)

local result = cjson.encode({
  reservation_token = ARGV[4],
  remaining_stock = remaining
})
redis.call('SET', KEYS[3], result, 'EX', 86400)

return {1, result}`;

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
  - TLS fingerprinting (JA3 hash) flag non-browser clients

Layer 2: Queue Entry Validation
  - CAPTCHA at queue entry (invisible reCAPTCHA)
  - Device fingerprint (canvas hash, WebGL, screen resolution)
  - Account age check: accounts < 24 hours old are blocked

Layer 3: Purchase Validation
  - One purchase per user_id (Redis user_limit)
  - One purchase per device_fingerprint
  - One purchase per payment method

Layer 4: Post-Purchase Fraud Detection
  - Multiple orders to same shipping address from different accounts are cancelled
  - Reseller pattern detection flags suspicious activity`;

const redisKeys = `flash_stock:{sale_id}:{sku_id}      --> INT (atomic DECR)
user_limit:{sale_id}:{user_id}      --> INT (max 2), TTL 86400
reservation:{token}                 --> JSON { user_id, sku_id, qty }, TTL 600
queue_position:{sale_id}            --> INT (INCR for each entrant)
queue:{sale_id}                     --> Sorted Set { user_id: monotonic position }
admission:{sale_id}:{user_id}       --> "admitted", TTL 60
device:{sale_id}:{fingerprint}      --> user_id, TTL 86400
idempotency:{sale_id}:{key}         --> JSON reservation result, TTL 86400`;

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
  { concern: "Redis crash mid-sale", solution: "Redis Cluster with WAIT 1 for replica acknowledgment, safety buffer (load 990/1000), and post-sale reconciliation." },
  { concern: "Overselling", solution: "Lua script executes atomically with remaining stock verification and immediate undo via INCRBY. Failover reconciliation covers replica lag." },
  { concern: "Payment timeout", solution: "Reservation TTL set to 10 minutes. Expired reservations trigger a compensating stock increment." },
  { concern: "Double purchase", solution: "Idempotency key enforcement, user_limit validation, and device validation execute in the atomic Lua path." },
  { concern: "1M page loads", solution: "CDN pre-rendered static landing pages with zero origin load until the user clicks Buy." },
  { concern: "Bot sniping", solution: "Multi-layered defense with CAPTCHA, device fingerprinting, rate limiting, and minimum account age checks." },
  { concern: "Queue fairness", solution: "Redis Sorted Set uses the monotonic queue position as its score to enforce deterministic FIFO ordering." },
];

const queueVsNoQueue = `No Queue:
  500K req/sec all hit API + Redis directly.
  Redis handles it. BUT: API servers, load balancers, network with
  500K concurrent connections --> likely crash.
  Result: errors, unfair (network latency determines winners).

Virtual Queue:
  All users enqueued. Admitted at a controlled rate, up to 10K/sec.
  The effective rate is tuned to stock availability and downstream capacity.
  API servers handle the admitted rate rather than the full 500K req/sec burst.
  Result: stable FIFO admission and controlled downstream load.
  Trade-off: users wait in the queue, and the sale can sell out before
  every queued user is admitted.`;

const enterQueueApi = `POST /api/v1/flash-sale/{sale_id}/enter-queue
Content-Type: application/json

{
  "captcha_token": "recaptcha-response-token",
  "device_fingerprint": "fp-hash-abc"
}

Response: 200 OK
Content-Type: application/json

{
  "queue_position": 12345,
  "estimated_wait_seconds": 120,
  "queue_token": "qt-uuid"
}`;

const purchaseApi = `POST /api/v1/flash-sale/{sale_id}/purchase
Content-Type: application/json
Idempotency-Key: "purchase-user123-sale456"
Authorization: Bearer {admission_jwt}

{
  "sku_id": "SKU-FLASH-1",
  "quantity": 1
}

Response: 200 OK
Content-Type: application/json

{
  "status": "reserved",
  "reservation_token": "res-uuid",
  "payment_deadline": "2026-03-14T11:10:00Z",
  "remaining_stock": 423
}

OR { "status": "sold_out" }
OR { "status": "limit_exceeded" }
OR { "status": "device_limit_exceeded" }`;

const saleStatusApi = `GET /api/v1/flash-sale/{sale_id}/status
Response: 200 OK
Content-Type: application/json

{
  "sale_id": "sale-456",
  "status": "active",
  "items": [
    {"sku_id": "SKU-FLASH-1", "name": "iPhone 16", "flash_price": 499.00,
     "original_price": 999.00, "total_stock": 1000, "remaining": 423}
  ]
}`;

const apiTypes = `type EnterQueueRequest = {
  captcha_token: string;
  device_fingerprint: string;
};

type EnterQueueResponse = {
  queue_position: number;
  estimated_wait_seconds: number;
  queue_token: string;
};

type PurchaseRequest = {
  sku_id: string;
  quantity: number;
};

type PurchaseResponse = {
  status: "reserved" | "sold_out" | "limit_exceeded" | "device_limit_exceeded";
  reservation_token?: string;
  payment_deadline?: string;
  remaining_stock?: number;
};

type SaleStatusItem = {
  sku_id: string;
  name: string;
  flash_price: number;
  original_price: number;
  total_stock: number;
  remaining: number;
};

type SaleStatusResponse = {
  sale_id: string;
  status: "scheduled" | "active" | "ended" | "cancelled";
  items: SaleStatusItem[];
};`;

const commonApiErrors = buildApiErrors(["payment"], []);

const kafkaEventDesign = `Topic: flash-order-events
  Partitions: 64
  Partition key: sale_id (preserves per-sale reservation ordering)
  Retention: 3 days (allows replaying failed order creation workflows)

Producer: Flash Sale Service after Redis Lua reservation success
  Event: { reservation_id, sale_id, user_id, sku_id, qty, admission_jwt_jti, timestamp }

Consumer groups:
  1. order-creator: idempotent INSERT into PostgreSQL flash_sale_orders
  2. payment: processes authorization charges within the 10-minute reservation window
  3. notification: dispatches confirmation email and push alerts on payment success

On payment failure or timeout: INCR stock back in Redis as a compensating action.
Sync path: Redis Lua reservation completes in under 50 ms, while order creation proceeds asynchronously via Kafka.
DLQ: flash-order-events-dlq, triggering alerts when consumer lag exceeds 30 seconds during active sales.`;

export const content: ProblemContent = {
  slug: "68-flash-sale-system",
  quickCard: {
    kind: "hld",
    archetype: "A 1000x contention spike on finite stock, tamed by layering CDN, virtual queue and one atomic Redis Lua reservation so the backend never sees the burst.",
    decisions: [
      { choice: "Pre-rendered static sale page on the CDN", why: "Pre-sale refresh storms hit edge nodes with zero origin load. Client JS reveals Buy at T=0 and the server rejects early calls." },
      { choice: "Virtual queue draining 10K users per second", why: "Redis can take the decrements, but load balancers cannot. A sorted set gives FIFO and admitted users get a 60-second JWT." },
      { choice: "One Redis Lua script for the whole reservation", why: "Idempotency, user and device limits and `DECRBY` with undo run atomically, leaving no gap between separate commands." },
      { choice: "Reserve first with a 10-minute payment window", why: "Failed or expired payments trigger a compensating `INCR`. Orders reach PostgreSQL asynchronously through Kafka." },
      { choice: "Layered bot defense from edge to post-purchase", why: "WAF rate limits, CAPTCHA, device fingerprints, a 24-hour account age gate, and fraud checks for shared addresses." },
    ],
    numbers: [
      { label: "purchase attempts per second at T=0", value: "500K" },
      { label: "pre-sale page loads per second", value: "2M" },
      { label: "queue admission rate per second", value: "10,000" },
      { label: "bot traffic ratio", value: "30-50% of requests" },
    ],
    failures: [
      { what: "Primary Redis dies and the replica lags 1 to 2 seconds", fix: "`WAIT 1 0` after the script, load 990 of 1,000 units as a buffer, then reconcile with PostgreSQL and refund any overflow." },
      { what: "Stock sells out while thousands still wait in the queue", fix: "Broadcast `SOLD_OUT` over WebSocket or SSE to every queued user so nobody waits for nothing." },
      { what: "A bot syndicate slips past the queue", fix: "Flag shared payment methods or addresses, cancel those orders and release the units to waitlisted buyers." },
    ],
    followUps: [
      "Why not rely on auto-scaling instead of a queue and a CDN?",
      "How do you keep the countdown fair when client clocks drift?",
      "Where does inventory live when traffic arrives from several regions?",
    ],
  },
  category: "commerce-marketplace",
  difficulty: "hard",
  companies: ["Alibaba", "Amazon", "Flipkart", "Shopify"],
  apiErrorDomains: ["payment"],
  relatedConcepts: ["13-redis-patterns-for-interview-systems", "07-cap-theorem-and-consistency-models", "31-system-design-interview-patterns", "09-sharding-and-partitioning"],
  seniorDepth: {
    slug: "68-flash-sale-system",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Redis Lua atomic decrement, per-sale user purchase limits, and a virtual queue admitting 10K requests per second.",
      arch50: "Edge CDN static sale pages, multi-layer bot mitigation, and a 10-minute reservation TTL preceding payment.",
      arch75: "Staff: sustaining 500K purchase attempts per second at T=0, mitigating 30% to 50% bot traffic, and evaluating queue vs direct admission trade-offs."
    },
    preamble: {
      prompt: "Design a flash sale system where 1M users compete for 1,000 items in seconds, ensuring strict FIFO ordering, zero inventory oversell, bot protection, and post-reservation payment authorization.",
      clarifyingQuestions: [
        { question: "Allow all 500K RPS to hit Redis directly?", why: "Redis can handle the raw rate, but application servers and load balancers cannot, making a virtual queue essential." },
        { question: "Reserve stock before or after payment?", why: "Reserve stock first with a 10-minute payment window. Release stock with an increment when payment expires or fails." },
        { question: "Per-user purchase limit policy?", why: "Lua scripts enforce a maximum of 2 units per user ID and unique device fingerprint." },
        { question: "Expected bot traffic ratio?", why: "Anticipate 30% to 50% automated bot traffic at T=0, mitigated by CAPTCHA, TLS fingerprinting, and account age validation." }
      ],
      inScope: ["Virtual waiting room", "Redis atomic stock decrement", "Admission JWT tokens", "Anti-bot security layers", "Payment reservation lifecycle", "Real-time sold-out broadcasts"],
      outOfScope: ["Full payment gateway processing", "Product catalog management", "Warehouse inventory management"],
      assumptions: ["1M concurrent users at T=0, 500K purchase attempts per second, 1K to 10K units available, and complete inventory sellout within 5 to 30 seconds."]
    },
    probes: [
      { question: "Why implement a virtual queue instead of allowing direct checkout calls?", answer: "A sudden burst of 500K requests per second overwhelms load balancers and connection pools even if Redis can execute atomic decrements. A virtual queue enqueues users with a monotonic position score and drains via ZPOPMIN at a controlled rate of up to 10K per second. Admitted buyers receive a 60-second admission JWT to invoke the purchase API, ensuring deterministic FIFO admission and cluster stability.", level: "senior" },
      { question: "Walk through the atomic Redis Lua reservation script.", answer: "The script first checks the idempotency key so a retry returns the original reservation result. It then checks the user limit and device ownership before calling DECRBY on flash_stock. If remaining stock drops below zero, it immediately invokes INCRBY to undo the decrement and returns SOLD_OUT. Otherwise, it records the user and device limits, creates the 10-minute reservation, and stores the idempotent result. Running within Redis single-threaded execution guarantees total serialization with zero race conditions.", level: "senior" },
      { question: "How does the system resolve payment timeouts and abandoned reservations?", answer: "Each reservation key reservation:{token} is assigned a 10-minute TTL. A background cleanup worker and Redis keyspace expiration listener trigger compensating actions: incrementing stock back into flash_stock and marking the order record expired. This prevents stock from locking indefinitely.", level: "senior" },
      { question: "How are bots and scalpers prevented from purchasing all stock?", answer: "Defenses operate in concentric tiers: CDN WAF rate limits and JavaScript challenges at the edge, invisible CAPTCHA and device canvas fingerprinting at queue entry, account age restrictions blocking accounts younger than 24 hours, and post-purchase anomaly detection flagging shared shipping addresses.", level: "staff" },
      { question: "How does the CDN absorb the 2M page loads per second refresh storm?", answer: "The promotional landing page is pre-rendered to static HTML and distributed across global CDN edge nodes, creating zero origin load until users click Buy. Client-side JavaScript manages the countdown timer and reveals the purchase button at T=0.", level: "senior" },
      { question: "How does the system recover if Redis crashes mid-sale?", answer: "The cluster runs Redis Sentinel or Cluster topology with WAIT 1 configured so at least one replica acknowledges the write before confirmation. To absorb replication lag edge cases, operators configure a 1% safety buffer (loading 990 units for 1,000 available). Post-sale reconciliation reconciles PostgreSQL confirmed orders against Redis counts and refunds any overflow.", level: "staff" }
    ],
    evolution: [
      { phase: "Phase 1: Direct Redis DECR", description: "Direct checkout requests without admission control.", components: ["Redis Lua", "API Gateway"], trigger: "Load balancer exhaustion at 100K requests per second" },
      { phase: "Phase 2: Virtual queue with admission JWT", description: "Controlled FIFO admission at 10K users per second with CAPTCHA verification.", components: ["Redis Sorted Set Queue", "Admission JWT Tokens"], trigger: "1M user spikes and public complaints regarding unfair checkout latencies" },
      { phase: "Phase 3: Multi-layer bot defense and edge distribution", description: "WAF rate limiting, device fingerprinting, post-sale fraud analysis, and static CDN edge delivery.", components: ["CDN Edge WAF", "Fraud Detection Service", "Pre-warming Service"], trigger: "50% automated bot traffic and scalper resale operations" }
    ],
    operational: {
      slos: [
        { metric: "Queue admission fairness", target: "Strict FIFO by monotonic queue position", rationale: "Prevents unfair queue jumping during high-demand events" },
        { metric: "Inventory oversell", target: "0 units in the normal primary path", rationale: "Atomic Redis Lua execution prevents races. Replica lag during failover is handled with WAIT, a safety buffer, and post-sale reconciliation." },
        { metric: "Sale page availability", target: "99.99% via CDN", rationale: "Pre-rendered static assets served from the edge" }
      ],
      incidents: [
        { scenario: "Stock exhausted while queue remains active", detection: "Redis remaining stock hits zero", mitigation: "Broadcast SOLD_OUT event over WebSockets to all waiting queue participants" },
        { scenario: "Bot syndicate bypasses queue", detection: "Anomalous order density sharing common payment methods or delivery addresses", mitigation: "Cancel flagged orders programmatically and release units back to waitlisted buyers" },
        { scenario: "Redis failover loses recent decrements", detection: "Discrepancy detected during post-sale reconciliation", mitigation: "Cap confirmed orders to PostgreSQL durable count and issue immediate refunds for any delta" }
      ],
      costDrivers: ["CDN edge bandwidth during pre-sale storms", "Peak Redis Cluster RAM and network IOPS", "WAF bot verification challenge volume"],
      multiRegion: "Flash sale inventory pins to a single authoritative region to avoid distributed locking overhead. Global hype traffic terminates at worldwide CDN edge nodes, routing only admitted buyers to the primary region."
    }
  },
  title: "Design a Flash Sale System",
  order: 68,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Confirm the traffic spike profile with your interviewer before proposing components. Inquire about concurrent users at T=0, purchase limits per buyer, and whether a virtual waiting room or anti-bot defense falls within scope.</p>
          <ul>
            <li><strong>Scheduled sale lifecycle</strong>: Administrators schedule flash promotions with precise start and end times, assigned SKU inventory, and steep promotional discounts.</li>
            <li><strong>Synchronized countdown timer</strong>: Display a synchronized countdown on client interfaces, revealing product items and purchase buttons at the exact start timestamp.</li>
            <li><strong>Atomic stock reservation</strong>: Decrement inventory atomically and reserve units for a dedicated payment window, as contrasted with standard cart flows in the <Link prefetch={false} href="/system-design/problems/67-shopping-cart-system" className="content-internal-link">Shopping Cart System</Link>.</li>
            <li><strong>Virtual waiting room</strong>: Enqueue surplus traffic into a structured queue when concurrent volume exceeds cluster processing capacity.</li>
            <li><strong>Purchase limits per customer</strong>: Enforce a strict cap of 1 to 2 units per user and verified device fingerprint to block scalpers.</li>
            <li><strong>Real-time stock indicators</strong>: Stream remaining available inventory counts to active users and broadcast immediate sell-out notifications.</li>
            <li><strong>Strict admission fairness</strong>: Provide first-come, first-served admission where refreshing browsers provides zero competitive advantage.</li>
            <li><strong>Anti-bot defenses</strong>: Filter out automated scrapers and headless checkout bots from sniping available inventory before real users can purchase.</li>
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
          <p>Interviewers prioritize zero inventory overselling and resilient stability under sudden million-user traffic bursts. Establish the critical invariant upfront: if 1,000 units are allocated, exactly 1,000 successful orders can be confirmed.</p>
          <ul>
            <li><strong>Extreme Throughput</strong>: Sustain 1M+ concurrent active connections and 500K purchase attempts per second at sale kickoff.</li>
            <li><strong>Low Latency</strong>: Return atomic purchase decisions in under 100 ms p99.</li>
            <li><strong>Strong Consistency</strong>: Maintain strict inventory accuracy with zero overselling, respecting the principles in <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP Theorem and Consistency Models</Link>.</li>
            <li><strong>Graceful Degradation</strong>: Protect downstream payment and order management services from cascade failures via admission gating.</li>
            <li><strong>Guaranteed Fairness</strong>: Enforce verifiable first-in, first-out (FIFO) queue ordering using synchronized timestamp rankings.</li>
            <li><strong>Idempotency</strong>: Ensure rapid double-clicks or client network retries never generate duplicate inventory reservations.</li>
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
          <p>Calculate capacity constraints before defending Redis as the primary reservation hot path. Peak purchase requests and concurrent user volume determine whether a virtual queue is mandatory above the atomic decrement layer.</p>
          <CapacityTable rows={capacityRows} />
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
            <p className="text-sm text-muted">In the room: draw the virtual queue before the Redis Lua purchase path, because admission control separates browse traffic from the atomic buy lane.</p>
          </div>

          <p>
            Trace the admission funnel from edge distribution to order completion. Pre-rendered static landing pages live on global CDN caches, ensuring millions of pre-sale refreshes bypass origin servers entirely. Waiting customers enter a virtual queue, receive short-lived admission tokens upon dequeue, and only then access the Redis Lua purchase path, keeping browse traffic strictly decoupled from the atomic buy lane.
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
            <h3>The Critical Purchase Path: Redis Lua Script</h3>
            <p>This is the core implementation detail interviewers probe most aggressively. The entire reservation decision must execute atomically in Redis in under 1 ms, eliminating the race conditions inherent in separate read, decrement, and write commands. The script also makes retries idempotent and checks the per user and per device limits in the same atomic path. For broader patterns, explore <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">Redis Patterns</Link>.</p>
            <CodeBlock language="lua" code={luaScript} />
            <p><strong>Why execute a Lua script rather than individual commands?</strong> Redis runs Lua scripts atomically without interleaving other commands. Separate read, decrement, and check calls expose a window where concurrent requests can oversell. A single Redis node can comfortably serialize 100K+ Lua executions per second, and sharding via <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding and Partitioning</Link> scales this further across independent sales.</p>
          </section>

          <section>
            <h3>Virtual Queue: Handling 1M Concurrent Users</h3>
            <p>Even if Redis sustains high decrement throughput, the upstream API gateway and load balancer tier can collapse under a 500K request per second burst. A virtual waiting room regulates inbound pressure by admitting customers at a stable, controlled drain rate that can be tuned to inventory and downstream capacity.</p>
            <CodeBlock language="text" code={virtualQueue} />
          </section>

          <section>
            <h3>Anti-Bot Measures</h3>
            <p>Scalpers and automated purchase bots represent a primary operational hazard. Defend against unauthorized syndicates by deploying layered inspection filters from the network edge to the checkout service.</p>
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
          <p>API payloads use explicit domain types so request and response contracts remain stable as the implementation evolves.</p>
          <CodeBlock language="typescript" code={apiTypes} />
          <section>
            <h3>Enter Queue</h3>
            <p>Clients invoke this endpoint to receive a queue placement and initial wait estimate. The request maps to <code>EnterQueueRequest</code> and the response maps to <code>EnterQueueResponse</code>.</p>
            <CodeBlock language="http" code={enterQueueApi} />
          </section>
          <section>
            <h3>Purchase (After Admitted)</h3>
            <p>Admitted clients supply their cryptographic admission token along with an idempotency key to claim inventory. The request and response map to <code>PurchaseRequest</code> and <code>PurchaseResponse</code>.</p>
            <CodeBlock language="http" code={purchaseApi} />
          </section>
          <section>
            <h3>Get Sale Status</h3>
            <p>Clients can poll this endpoint or receive equivalent updates over WebSockets to display live stock remaining and event status. The response maps to <code>SaleStatusResponse</code>.</p>
            <CodeBlock language="http" code={saleStatusApi} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <p>Structured error representations for rejected admissions, rate limits, and sold-out states.</p>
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
            <p>In memory keys maintain stock counters, user purchase limits, reservation holds, admission state, device ownership, and idempotency records for high speed evaluation.</p>
            <CodeBlock language="redis" code={redisKeys} />
          </section>
          <section>
            <h3>PostgreSQL: Durable Records</h3>
            <p>Relational tables provide durable audit trails and order histories populated asynchronously after successful Redis reservation holds.</p>
            <CodeBlock language="sql" code={pgSchema} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Asynchronous event topics decouple the low latency purchase reservation lane from payment processing and the downstream <Link prefetch={false} href="/system-design/problems/69-order-management-system" className="content-internal-link">Order Management System</Link>.</p>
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
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftTableRows}
          />
          <section>
            <h3>Specific: Redis Data Loss Mid-Sale</h3>
            <p>If a primary Redis node crashes, an asynchronous replica may miss the last 1 to 2 seconds of decrements, potentially allowing up to 10 to 20 units to be oversold.</p>
            <p>Mitigation strategies include:</p>
            <ol>
              <li><strong>WAIT command</strong>: Calling <code>WAIT 1 0</code> immediately following the Lua script waits for at least 1 replica to acknowledge the write before the client is confirmed. The design assumes approximately 1 ms of additional latency for this acknowledgment path.</li>
              <li><strong>Safety buffer</strong>: For a 1,000-unit promotional allocation, load only 990 units into Redis. Reserve the remaining 10 units as an internal buffer to absorb replication discrepancies.</li>
              <li><strong>Post sale reconciliation</strong>: Tally confirmed orders in PostgreSQL against physical warehouse stock in the <Link prefetch={false} href="/system-design/problems/66-inventory-management-system" className="content-internal-link">Inventory Management System</Link>. If confirmed orders exceed available stock, cancel the latest timestamped orders and issue immediate customer compensation.</li>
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
              <li>
                <strong>25-minute pacing strategy</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Prioritize core admission control and Lua atomicity before deep-diving into multi-region edge caches.</p>
                <ul className="minute-cut-list">
                  <li>Contention on finite inventory: protect downstream services from a 1000x spike (5 min)</li>
                  <li>CDN static pre-rendered sale page before queue (6 min)</li>
                  <li>Virtual queue gates purchase requests with admission token (5 min)</li>
                  <li>Redis Lua atomic inventory decrement on buy (5 min)</li>
                  <li>Circuit breaker on payment and order services (4 min)</li>
                </ul>
              </li>
              <li>Frame the entire problem as a contention pattern on finite inventory where the primary goal is protecting downstream services from a 1000x traffic spike at T=0.</li>
              <li>Lead with CDN and Edge Delivery: serve a static pre-rendered sale page so 1M page loads never touch origin servers.</li>
              <li>Gate purchase requests through a virtual queue that admission-controls at a calculated drain rate using Back-of-the-Envelope Estimation.</li>
              <li>Decrement inventory atomically in Redis via a Lua script, avoiding PostgreSQL queries for stock checks during the sale window.</li>
              <li>Apply Circuit Breaker and Retries and Bulkheads on the checkout path so a slow payment provider does not cascade into total failure.</li>
              <li>Plan for oversell risk: asynchronous replication lag can lose 1 to 2 seconds of decrements, so employ a safety buffer and post-sale reconciliation to resolve any excess reservations.</li>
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
            <h3>Throughput vs Fairness in Flash Sales</h3>
            <p>Flash sales balance fairness against throughput. A virtual waiting room absorbs traffic spikes while preventing origin saturation and reducing inventory contention.</p>
          </section>

          <section>
            <h3>Pre-Rendered Static Pages: Surviving the Traffic Spike</h3>
            <p>Serving static landing pages from CDN edge nodes absorbs millions of requests with zero origin load. Client-side JavaScript manages the countdown and reveals the Buy button at T=0. Only admitted purchase API calls reach backend clusters, preventing catastrophic server outages.</p>
          </section>

          <section>
            <h3>Countdown Precision and Clock Drift</h3>
            <p>The client fetches server time once on initial load, computes local clock drift, and adjusts the local countdown accordingly. The backend API validates against authoritative server clocks, rejecting any attempt submitted before <code>sale.start_time</code>.</p>
          </section>

          <section>
            <h3>Virtual Queue vs Direct Connection</h3>
            <CodeBlock language="text" code={queueVsNoQueue} />
          </section>

          <section>
            <h3>Why Not Rely Solely on Auto-Scaling?</h3>
            <p>Cloud auto-scaling typically requires 2 to 5 minutes to launch and initialize compute instances. Flash sales surge from 0 to 500K requests per second in less than 1 second, and available stock often depletes within 30 seconds. Pre-provisioning infrastructure 24 hours prior, combined with edge caching and queue admission, is essential.</p>
          </section>
        </div>
      ),
    },
  ],
};
