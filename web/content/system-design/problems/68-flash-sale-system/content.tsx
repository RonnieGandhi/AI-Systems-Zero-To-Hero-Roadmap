import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Concurrent users at sale start", calculation: "Peak assumption", value: "1M+" },
  { metric: "Purchase attempts / sec (T=0)", calculation: "Peak assumption", value: "500K" },
  { metric: "Items for sale", calculation: "Given", value: "1,000 to 10,000 units" },
  { metric: "Time to sell out", calculation: "Given", value: "5-30 seconds" },
  { metric: "Page load requests / sec", calculation: "Peak refresh-storm assumption", value: "2M (pre-sale refresh storm)" },
  { metric: "Bot traffic ratio", calculation: "Given", value: "30-50% of requests" },
  { metric: "Queue admission rate", calculation: "Gate setting, tuned to stock and downstream capacity", value: "10,000 users / sec" },
  { metric: "Time to drain a 1M user queue", calculation: "1M users / 10,000 per sec", value: "100 seconds" },
  { metric: "Users admitted before sell-out", calculation: "10,000 per sec x 5 to 30 sec", value: "50K to 300K of the 1M queued users" },
  { metric: "Reservations / sec while selling out", calculation: "1,000 units / 30 sec to 1,000 units / 5 sec", value: "~33 to ~200 per sec (1,000 units)" },
  { metric: "Kafka reservation events / sec", calculation: "One event per reservation, so the same rate (10,000 units in 5 sec is 2,000 per sec)", value: "~33 to ~200 per sec (1,000 units)" },
  { metric: "Payment authorizations in flight to keep pace", calculation: "~200 per sec x 0.3 sec per authorization call (assumed)", value: "About 60 at once" },
  { metric: "Redis Lua load with the queue", calculation: "10,000 per sec / 100K+ per sec node ceiling", value: "About 10% of one node" },
  { metric: "Redis Lua load without a queue", calculation: "500K per sec / 100K+ per sec node ceiling", value: "About 5x one node" },
  { metric: "Position update pushes / sec", calculation: "1M queued users / 5 sec update interval", value: "200K messages / sec" },
  { metric: "Reservations at risk in a 1 to 2 sec replica lag", calculation: "~33 to ~200 per sec x 1 to 2 sec", value: "~33 to ~400 (1,000 units, before WAIT)" },
];

const luaScript = `-- Keys (all five carry the {sale_id} hash tag, so they map to one Redis Cluster slot):
-- 1: flash_stock:{sale_id}:{sku_id}
-- 2: user_limit:{sale_id}:{user_id}
-- 3: idempotency:{sale_id}:{idempotency_key}
-- 4: reservation:{sale_id}:{reservation_token}
-- 5: device:{sale_id}:{fingerprint}
-- Args: user_id, sku_id, quantity, reservation_token, idempotency_key, device_fingerprint
-- WAIT does not block inside a script, so the caller issues WAIT 1 20 (timeout in ms) after EVAL returns.
-- A WAIT reply of 0 means no replica acknowledged in time, so the buyer is not confirmed and the
-- reservation is returned with the release script in the Fault Tolerance section.

-- Step 0: Return the original result for a retried request
local previous = redis.call('GET', KEYS[3])
if previous then
  return {2, previous}
end

-- Step 1: Check per-user purchase limit (a quantity below 1 would turn DECRBY into a stock increase)
local user_purchased = tonumber(redis.call('GET', KEYS[2]) or '0')
local quantity = tonumber(ARGV[3])
if not quantity or quantity < 1 or user_purchased + quantity > 2 then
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

const releaseScript = `-- Keys (all four carry the {sale_id} hash tag, so they map to one Redis Cluster slot):
-- 1: flash_stock:{sale_id}:{sku_id}
-- 2: user_limit:{sale_id}:{user_id}
-- 3: reservation:{sale_id}:{reservation_token}
-- 4: released:{sale_id}:{reservation_token}
-- Args: quantity, give_back_quota
-- The worker reads user_id and quantity from the PostgreSQL order row, because the
-- reservation key has usually expired already when a hold times out.
-- give_back_quota is 1 for payment failure and expiry, and 0 for fraud cancellation.

-- Step 0: A retried release does nothing (SET NX replies false when the marker exists)
if not redis.call('SET', KEYS[4], '1', 'NX', 'EX', 86400) then
  return 0
end

local quantity = tonumber(ARGV[1])

-- Step 1: Return the units to the sale
redis.call('INCRBY', KEYS[1], quantity)

-- Step 2: Give the buyer's quota back, and never leave a counter at or below zero
if ARGV[2] == '1' then
  local left = redis.call('DECRBY', KEYS[2], quantity)
  if left <= 0 then
    redis.call('DEL', KEYS[2])
  end
end

-- Step 3: Drop the reservation if it is still there
redis.call('DEL', KEYS[3])

return 1`;

const virtualQueue = `T-5 min: Users "Enter Queue" early
  Position assigned: INCR queue_position:{sale_id} --> position 347,231
  User shown: "Your position: 347,231. Estimated wait: ~5 minutes"
  (the ~5 minutes is the countdown to T=0, plus about 35 seconds of drain
   at 10,000 per second for position 347,231)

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
  Position: INCR queue_position:{sale_id} gives each entrant a unique, monotonic position
  Redis sorted set: ZADD queue:{sale_id} {position} {user_id}  (score = position)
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
  - Maximum of 2 units per user_id (Redis user_limit, inside the Lua script)
  - One buying account per device_fingerprint (Redis device key, inside the Lua script)
  - One purchase per payment method (checked at payment authorization, after the reservation)

Layer 4: Post-Purchase Fraud Detection
  - Multiple orders to same shipping address from different accounts are cancelled
  - Reseller pattern detection flags suspicious activity`;

const redisKeys = `# Every key starts with a purpose prefix and carries {sale_id} as the first brace pair,
# which Redis Cluster uses as the hash tag. All keys of one sale share a hash slot.
# The braces stay in the real key: reservation:{sale-456}:{res-uuid} hashes the text "sale-456".

flash_stock:{sale_id}:{sku_id}                  --> INT (atomic DECRBY, undone with INCRBY on sold out)
user_limit:{sale_id}:{user_id}                  --> INT (max 2), TTL 86400, given back on a payment failure or expiry
reservation:{sale_id}:{token}                   --> JSON { user_id, sku_id, qty }, TTL 600
released:{sale_id}:{token}                      --> "1", TTL 86400 (marker that makes the release script idempotent)
queue_position:{sale_id}                        --> INT (INCR for each entrant)
queue:{sale_id}                                 --> Sorted Set { user_id: monotonic position }
admission:{sale_id}:{user_id}                   --> "admitted", TTL 60
device:{sale_id}:{fingerprint}                  --> user_id, TTL 86400
idempotency:{sale_id}:{key}                     --> JSON reservation result, TTL 86400`;

const pgSchema = `CREATE TABLE flash_sales (
    sale_id         UUID PRIMARY KEY,
    name            VARCHAR(255),
    start_time      TIMESTAMPTZ NOT NULL,
    end_time        TIMESTAMPTZ NOT NULL,
    status          VARCHAR(16) CHECK (status IN ('scheduled','active','ended','cancelled')),
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE flash_sale_items (
    sale_id         UUID NOT NULL,
    sku_id          VARCHAR(50) NOT NULL,
    flash_price     DECIMAL(10,2) NOT NULL,
    original_price  DECIMAL(10,2) NOT NULL,
    total_stock     INT NOT NULL,
    sold_count      INT DEFAULT 0,
    reconciled_at   TIMESTAMPTZ,  -- NULL until post-sale reconciliation has settled the buffer
    PRIMARY KEY (sale_id, sku_id)
);

CREATE TABLE flash_sale_orders (
    order_id        UUID PRIMARY KEY,
    sale_id         UUID NOT NULL,
    user_id         UUID NOT NULL,
    sku_id          VARCHAR(50) NOT NULL,
    quantity        INT NOT NULL,
    price           DECIMAL(10,2),
    status          VARCHAR(16) CHECK (status IN ('reserved','paid','cancelled','expired')),
    reservation_token VARCHAR(64) NOT NULL UNIQUE,  -- makes the consumer's INSERT idempotent
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_sale_user ON flash_sale_orders (sale_id, user_id);

-- Order creation replays are harmless: INSERT ... ON CONFLICT (reservation_token) DO NOTHING
-- Releasing stock is guarded by the status: UPDATE ... SET status = 'expired' WHERE status = 'reserved'
-- Only the caller whose UPDATE changed a row wins the race against a payment success.
-- It then runs the Redis release script, which returns the units and the buyer's quota in one atomic step.
-- Settling the buffer after the sale is guarded the same way:
--   UPDATE flash_sale_items SET reconciled_at = NOW()
--   WHERE sale_id = $1 AND sku_id = $2 AND reconciled_at IS NULL;
-- Only the caller whose UPDATE changed a row moves the leftover units back to regular inventory.`;

const ftTableRows = [
  { concern: "Redis crash mid-sale", solution: "Redis Cluster with WAIT 1 20 for replica acknowledgment, a safety buffer (load 990 of 1,000 units), and post-sale reconciliation that returns any unused buffer to regular stock." },
  { concern: "Overselling", solution: "The Lua script executes atomically with remaining stock verification and immediate undo via INCRBY. Failover reconciliation covers replica lag." },
  { concern: "Payment timeout", solution: "The reservation TTL is 10 minutes. An expired or failed reservation triggers one guarded release that returns the units and the buyer's purchase quota in a single Lua script." },
  { concern: "Double purchase", solution: "Idempotency key enforcement, user_limit validation, and device validation execute in the atomic Lua path." },
  { concern: "2M page loads per second", solution: "CDN pre-rendered static landing pages add zero origin load from page views. Only queue entry and admitted purchase calls reach the backend." },
  { concern: "Bot sniping", solution: "Multi-layered defense with CAPTCHA, device fingerprinting, rate limiting, and minimum account age checks." },
  { concern: "Queue fairness", solution: "Redis Sorted Set uses the monotonic queue position as its score to enforce deterministic FIFO ordering." },
  { concern: "One hot sale on one Kafka partition", solution: "The partition key is the sale id plus a shard suffix, so one sale spreads over up to 16 of the 64 partitions while each reservation keeps its events in order." },
];

const queueVsNoQueue = `No Queue:
  500K req/sec all hit API + Redis directly.
  One sale lives in one hash slot, so Redis would serialize 500K Lua calls/sec
  on a single node, about 5x its 100K+ per sec ceiling.
  API servers, load balancers, network with 500K concurrent connections
  --> likely crash first.
  Result: errors, unfair (network latency determines winners).

Virtual Queue:
  All users enqueued. Admitted at a controlled rate, up to 10K/sec.
  The effective rate is tuned to stock availability and downstream capacity.
  API servers handle the admitted rate rather than the full 500K req/sec burst,
  and Redis sees about 10% of one node's Lua ceiling.
  Result: stable FIFO admission and controlled downstream load.
  Trade-off: users wait in the queue, and the sale can sell out before
  every queued user is admitted (10K/sec x 5 to 30 sec admits 50K to 300K
  of 1M queued users).`;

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
Idempotency-Key: "purchase-user123-sale456-attempt1"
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
  captcha_token: string;        // invisible reCAPTCHA response
  device_fingerprint: string;   // canvas, WebGL and screen hash
};

type EnterQueueResponse = {
  queue_position: number;           // from INCR queue_position:{sale_id}
  estimated_wait_seconds: number;   // countdown to T=0 plus drain time at the gate rate
  queue_token: string;
};

type PurchaseRequest = {
  sku_id: string;
  quantity: number;             // capped at 2 units per user by the Lua script
};

type PurchaseResponse = {
  status: "reserved" | "sold_out" | "limit_exceeded" | "device_limit_exceeded";
  reservation_token?: string;   // key of the 10-minute reservation
  payment_deadline?: string;    // ISO 8601, reservation time plus 10 minutes
  remaining_stock?: number;     // remaining count in Redis after this decrement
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

const kafkaEventDesign = `topic: flash-order-events
partitions: 64
partition_key: "{sale_id}#{shard}"   # shard = hash(reservation_token) mod 16
# One reservation always lands in one shard, so its events keep their order.
# A hot sale spreads over up to 16 of the 64 partitions with one consumer each.
# No consumer needs a global order per sale, because the Redis Lua script already decided who won.
retention: 3 days                # allows replaying failed order creation workflows
delivery: at-least-once          # consumers must be idempotent

producer:
  service: Flash Sale Service, after the Redis Lua reservation succeeds and WAIT 1 20 returns
  event: { reservation_token, sale_id, user_id, sku_id, qty, admission_jwt_jti, timestamp }
  type: reservation.created

consumer_groups:
  order-creator: idempotent INSERT into PostgreSQL flash_sale_orders (unique reservation_token)
  payment: processes authorization charges within the 10-minute reservation window, emits payment.success
  notification: dispatches confirmation email and push alerts on payment.success

on_payment_failure_or_timeout: |
  The release worker flips the order from reserved to expired or cancelled.
  Only the caller that changed the row runs the Redis release script, which
  returns the units to the stock key and the quota to the user_limit key.

latency: |
  Sync path (JWT check, Lua under 1 ms, WAIT 1 20 around 1 ms) completes in under 50 ms,
  inside the 100 ms p99 purchase target. Order creation proceeds asynchronously via Kafka.

dlq:
  topic: flash-order-events-dlq
  after: 3 retries
  alert: consumer lag exceeds 30 seconds during active sales`;

export const content: ProblemContent = {
  slug: "68-flash-sale-system",
  quickCard: {
    kind: "hld",
    archetype: "A 1000x contention spike on finite stock, tamed by layering CDN, virtual queue and one atomic Redis Lua reservation so the backend never sees the burst.",
    decisions: [
      { choice: "Pre-rendered static sale page on the CDN", why: "Pre-sale refresh storms hit edge nodes with zero origin load. Client JS reveals Buy at T=0 and the server rejects early calls." },
      { choice: "Virtual queue draining 10K users per second", why: "500K per second is 5x one Redis node and sinks the load balancers. A sorted set gives FIFO and admitted users get a 60-second JWT." },
      { choice: "One Redis Lua script for the whole reservation", why: "Idempotency, user and device limits and `DECRBY` with undo run atomically, all five keys sharing one `{sale_id}` hash slot." },
      { choice: "Reserve first with a 10-minute payment window", why: "A guarded Lua release returns units and user quota when holds fail or expire. Orders reach PostgreSQL through Kafka." },
      { choice: "Layered bot defense from edge to post-purchase", why: "WAF rate limits, CAPTCHA, device fingerprints, a 24-hour account age gate, and fraud checks for shared addresses." },
    ],
    numbers: [
      { label: "purchase attempts per second at T=0", value: "500K" },
      { label: "pre-sale page loads per second", value: "2M" },
      { label: "queue admission rate per second", value: "10,000" },
      { label: "bot traffic ratio", value: "30-50% of requests" },
    ],
    failures: [
      { what: "Primary Redis dies and the replica lags 1 to 2 seconds", fix: "`WAIT 1 20` before confirming, load 990 of 1,000 units, reconcile, refund overflow and return unused buffer units." },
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
  relatedConcepts: ["13-redis-patterns-for-interview-systems", "07-cap-theorem-and-consistency-models", "31-system-design-interview-patterns", "09-sharding-and-partitioning", "37-backpressure-and-load-shedding", "42-transaction-isolation-and-mvcc"],
  seniorDepth: {
    slug: "68-flash-sale-system",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Draw the funnel in order: a pre-rendered CDN page, a virtual queue admitting 10K users per second, and one atomic Redis Lua reservation with a 10-minute payment hold. Show why 500K attempts per second cannot reach Redis or the load balancers directly.",
      arch50: "Walk the Lua script step by step (idempotency key, per-user and per-device limits, DECRBY with undo), then the release path for failed payments (stock and user quota back in one Lua script), the 990-of-1,000 safety buffer, WAIT 1 20 and post-sale reconciliation that returns unused buffer units.",
      arch75: "Staff: reason from the numbers. One hash slot per sale caps Lua at 100K+ per second, a 1 to 2 second replica lag can hide 33 to 400 reservations, at-least-once Kafka delivery makes double release a real hazard, a sale_id only partition key would put a hot sale on one consumer, and 1M queued users cost 200K position pushes per second."
    },
    preamble: {
      prompt: "Design a flash sale system where 1M users compete for 1,000 items in seconds, ensuring strict FIFO ordering, zero inventory oversell, bot protection, and post-reservation payment authorization.",
      clarifyingQuestions: [
        { question: "Can all 500K purchase attempts per second reach Redis directly?", why: "No. One sale lives in one hash slot, so 500K Lua calls per second is about 5x a node's 100K+ ceiling, and the load balancers fail even earlier. That forces a virtual queue admitting 10K users per second." },
        { question: "Do we reserve stock before or after payment?", why: "Reserving first with a 10-minute hold avoids thousands of payments racing for 1,000 units, but it forces a reservation TTL, a compensating release of the stock and the buyer's quota, and a guard so stock is released exactly once." },
        { question: "Is the purchase limit per account, per device or per payment method?", why: "A cap of 2 units per user and one buying account per device can sit inside the atomic Lua path. The payment method check can only run at authorization, after the reservation." },
        { question: "How much of the traffic is bots, and may legitimate users wait?", why: "At 30% to 50% bot traffic the edge needs WAF limits, CAPTCHA and an account age gate. Accepting a wait is what lets a FIFO queue replace a first-to-click race." }
      ],
      inScope: ["Pre-rendered CDN sale page with a server-validated countdown", "Virtual waiting room with FIFO positions and 60-second admission JWTs", "Atomic Redis Lua reservation with per-user and per-device limits", "10-minute payment hold, idempotent retries and exactly-once stock release", "Layered bot defense from the edge to post-purchase fraud checks", "Position updates and a SOLD_OUT broadcast to queued users"],
      outOfScope: ["Full payment gateway processing", "Product catalog management", "Warehouse inventory management"],
      assumptions: [
        "1M concurrent users at T=0, 500K purchase attempts per second and 2M page loads per second during the refresh storm",
        "1,000 to 10,000 units sell out in 5 to 30 seconds, which is 33 to 200 reservations per second for 1,000 units",
        "A queue gate of 10,000 users per second, a 60-second admission JWT and a 10-minute reservation hold",
        "30% to 50% of requests come from bots, and each buyer is capped at 2 units",
        "One Redis node serializes 100K+ Lua executions per second, and each sale is pinned to one authoritative region"
      ]
    },
    probes: [
      {
        question: "Redis can run 100K+ Lua scripts per second, so why not let buyers call the purchase API directly?",
        answer: "At 500K attempts per second a single sale would put about 5x a node's 100K+ ceiling on one hash slot, and the load balancers and connection pools holding 500K concurrent connections would fail even before that. The virtual queue turns the burst into a steady gate of 10,000 admitted users per second, which is about 10% of one node's Lua capacity, and it makes the winners deterministic because an INCR position decides the order instead of network latency. The trade-off is that users wait and the sale can sell out before everyone is admitted, since 10K per second over 5 to 30 seconds admits only 50K to 300K of the 1M queued users.",
        level: "senior",
      },
      {
        question: "Walk through the Lua reservation script and explain why the checks are in that order.",
        answer: "Step 0 returns the stored result for a repeated idempotency key, so a double click or client retry never reserves twice. The per-user limit of 2 units and the device ownership check run before any stock is touched, so a rejected buyer never causes a decrement. DECRBY then runs, and if the result drops below zero the script undoes it with INCRBY and returns SOLD_OUT, which no other client can observe because the whole script is atomic. Only on success does it record the user limit, the device owner, the 600 second reservation and the 86400 second idempotent result.",
        level: "senior",
      },
      {
        question: "The script reads five keys. How does that work on Redis Cluster, and what does it cost you?",
        answer: "A multi-key script only runs when all of its keys hash to one slot, otherwise the cluster rejects it with CROSSSLOT. Redis Cluster hashes only the text between the first { and the first } after it, so every key carries the sale id as its first brace pair, for example flash_stock:{sale_id}:{sku_id}, and the reservation key is reservation:{sale_id}:{token} rather than reservation:{token}. The five keys of the purchase script and the four keys of the release script all start with that pair, and because it comes first, a client supplied idempotency key or device fingerprint later in the key cannot move it to another slot. The cost is that one sale lives on one primary and is capped at 100K+ Lua executions per second, so sharding helps across concurrent sales but not inside one. That is acceptable because the queue holds admission at 10K per second, about a tenth of that ceiling.",
        level: "staff",
      },
      {
        question: "The Redis primary dies right after confirming a reservation. What does the buyer see, and what happens to stock?",
        answer: "The service issues WAIT 1 20 after the script and before confirming the buyer, which costs about 1 ms and means only reservations a replica has acknowledged are ever confirmed. Without it, a 1 to 2 second replica lag at 33 to 200 reservations per second could hide roughly 33 to 400 confirmed buyers, far more than the 10-unit buffer from loading 990 of 1,000 units could absorb alone. The buffer covers whatever residue remains. Post-sale reconciliation runs once every hold has resolved and the Kafka lag is zero, then compares paid PostgreSQL orders with the 1,000 units of warehouse stock. Up to 990 orders it returns the whole buffer and every unsold unit to regular inventory, from 991 to 1,000 the buffer absorbs the overflow and the remainder returns, and above 1,000 it cancels and refunds the latest orders beyond the limit and returns nothing.",
        level: "staff",
      },
      {
        question: "Payment failure, the 10-minute expiry and fraud cancellation can all release the same reservation. How do you avoid returning stock twice?",
        answer: "Kafka delivery is at-least-once and three paths release stock, so a naive INCR would inflate the counter and cause an oversell. The release worker first runs a conditional UPDATE that moves the order from reserved to expired or cancelled, and only the caller whose UPDATE changed a row runs the release Lua script. That script returns the units with INCRBY, decrements the buyer's user_limit counter for a payment failure or expiry (but not for fraud, so a flagged account cannot rebuy) and deletes the reservation, all in one atomic step across four keys that share the sale id hash tag. A released:{sale_id}:{token} marker written with SET NX makes a retry of the script a no-op. Expiry itself is found by sweeping reserved orders older than 10 minutes in PostgreSQL, because an expired Redis key has already lost its value and keyspace notifications can be missed.",
        level: "staff",
      },
      {
        question: "The Kafka topic is partitioned by sale_id. Is that a bottleneck for one hot sale, and what is the fix?",
        answer: "Yes, on the consumer side more than the broker. One key means one partition, and a consumer group reads a partition with at most one consumer. The volume is small, since 10,000 units selling out in 5 seconds is about 2,000 events per second, well under 1 MB per second. The payment consumer is the slow part. If an authorization call takes about 300 ms, one stream clears about 3.3 per second, so 1,000 reservations need about 300 seconds, 10x the 30 second lag alert and half of the 10-minute hold. The fix is a shard suffix, sale_id#shard with shard = hash(reservation_token) mod 16, so one reservation keeps its events in order while a hot sale spreads over up to 16 of the 64 partitions and drains in about 19 seconds. Stock is not sliced, because Redis sits at about 10% of a node, and slices would strand units and split the per-device check across slots.",
        level: "staff",
      },
      {
        question: "How do you keep the countdown fair when client clocks drift?",
        answer: "The client reads server time once from the edge on load, computes its drift and runs a local countdown adjusted by that offset. That countdown only decides when the Buy button appears. The authoritative check is server side, where the Flash Sale Service rejects any call before sale.start_time, so a skewed or tampered clock cannot jump the line. Queue position, not click timing, decides the order, which is why refreshing earlier in the browser gives no advantage.",
        level: "senior",
      },
      {
        question: "Stock hits zero while hundreds of thousands of users are still queued. What happens?",
        answer: "When the remaining stock reaches zero the service publishes SOLD_OUT and the queue gateways broadcast it to every queue member over WebSocket or SSE, so nobody waits for nothing and the gate stops admitting. With 10K per second over 5 to 30 seconds admitting only 50K to 300K users, roughly 700K to 950K of the 1M queued users receive this message. Each connection gateway node fans the event out to its own connections, so the broadcast cost grows with gateway count rather than with one central sender.",
        level: "staff",
      },
      {
        question: "What breaks first at 10x traffic?",
        answer: "Page loads become 20M per second and concurrent users 10M, which only costs more CDN edge capacity because the page is static. The purchase path barely changes since the gate stays stock driven at about 10K per second, roughly 10% of a node. The first component to fail is the queue status channel, because position updates every 5 seconds mean 200K pushes per second today and 2M per second at 10M queued users, plus 10M held WebSocket or SSE connections. Shard the connection gateways, push only when a position band changes, and spread queue entry across the T-5 minute window so INCR and ZADD on one slot do not spike.",
        level: "senior",
      },
      {
        question: "Why not rely on autoscaling instead of a queue and a CDN?",
        answer: "Cloud autoscaling typically needs 2 to 5 minutes to launch and initialize instances, while traffic jumps from 0 to 500K requests per second in under 1 second and stock is often gone within 30 seconds, so scaling would react after the sale is over. The pre-warm service therefore pre-scales API servers 24 hours ahead, pushes the static page to the CDN and loads stock into Redis, while the queue caps the load that reaches the backend.",
        level: "senior",
      },
      {
        question: "How do the bot defenses stack, and what still gets through?",
        answer: "The edge applies a WAF limit of 10 requests per second per IP, a JavaScript challenge, known bot signatures and JA3 fingerprinting, then queue entry adds an invisible CAPTCHA, a device fingerprint and a 24-hour account age gate. Inside the Lua script a user is capped at 2 units and a device at one buying account, and the payment method check runs at authorization. Human assisted farms with aged accounts still slip through, so post-purchase fraud detection flags shared payment methods and addresses, cancels those orders and releases the units to waitlisted buyers.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Direct Redis DECR behind the API",
        description: "Buyers call the purchase API directly. A Lua script decrements one stock key, the CDN serves the sale page, and API servers autoscale. This works while one node's 100K+ Lua executions per second and the load balancers keep up.",
        components: ["Redis Lua reservation", "API Gateway", "CDN static page"],
        trigger: "Load balancer exhaustion at 100K requests per second, with winners decided by network latency rather than arrival order",
      },
      {
        phase: "Phase 2: Virtual queue with admission JWT and a payment hold",
        description: "Users enter a queue from T-5 min and the gate admits 10,000 per second in FIFO order with a 60-second JWT. The Lua script adds idempotency plus user and device limits, a 10-minute reservation holds stock, and Kafka, keyed by sale id plus a shard suffix, creates orders asynchronously.",
        components: ["Redis sorted set queue", "Admission JWT", "Kafka flash-order-events", "Reservation release worker"],
        trigger: "1M user spikes, complaints about unfair checkout latency, and double releases of stock under at-least-once delivery",
      },
      {
        phase: "Phase 3: Bot defense, pre-warming and failover safety",
        description: "Add WAF limits, CAPTCHA, device fingerprints and an account age gate, plus post-purchase fraud detection. A pre-warm service pre-renders the page, loads 990 of 1,000 units and pre-scales servers 24 hours ahead, while WAIT 1 20 and reconciliation protect against replica lag.",
        components: ["CDN edge WAF", "Fraud detection service", "Pre-warm service", "Post-sale reconciliation"],
        trigger: "50% automated bot traffic, scalper resale and a Redis failover that left confirmed orders above stock",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Purchase decision latency",
          target: "<100 ms p99",
          rationale: "The sync path is JWT validation, a Lua script under 1 ms and a WAIT 1 20 of about 1 ms, so 100 ms leaves room for the network and still feels instant to a buyer",
        },
        {
          metric: "Confirmed orders above total stock",
          target: "0 units after reconciliation",
          rationale: "The Lua script prevents races, and failover lag is covered by WAIT 1 20, the 990-of-1,000 buffer and refunds for any overflow",
        },
        {
          metric: "Queue admission fairness",
          target: "Strict FIFO by monotonic queue position",
          rationale: "A unique INCR position as the sorted set score avoids timestamp ties and clock skew, so nobody jumps the line",
        },
        {
          metric: "Order event consumer lag",
          target: "<30 s during an active sale",
          rationale: "Orders and payments run through flash-order-events, and the 10-minute hold leaves enough slack only if consumers keep up",
        },
        {
          metric: "Sale page availability",
          target: "99.99% via CDN",
          rationale: "Pre-rendered static assets are served from the edge, so a 2M per second refresh storm never touches the origin",
        },
      ],
      incidents: [
        {
          scenario: "Stock exhausted while hundreds of thousands of users are still queued",
          detection: "The Redis stock key reaches zero and the queue still holds users",
          mitigation: "Broadcast SOLD_OUT over WebSocket or SSE to every queue member and stop admitting, then keep serving the final status page from the CDN",
        },
        {
          scenario: "Bot syndicate slips through the queue",
          detection: "Anomalous order density sharing payment methods or delivery addresses, and a spike in accounts near the 24-hour age gate",
          mitigation: "Cancel flagged orders through the release worker, release the units to waitlisted buyers, and tighten the WAF and CAPTCHA thresholds",
        },
        {
          scenario: "Redis failover loses recent decrements",
          detection: "Post-sale reconciliation finds more confirmed PostgreSQL orders than the stock total",
          mitigation: "Cancel the latest orders beyond the limit, refund them immediately, return whatever the overflow left of the buffer to regular inventory, and review whether WAIT 1 20 was applied and the buffer was loaded",
        },
        {
          scenario: "Payment provider slows down and reservations pile up",
          detection: "Payment consumer lag passes 30 seconds, DLQ depth grows and reserved orders approach the 10-minute expiry",
          mitigation: "The circuit breaker stops new charge attempts, expired reservations are released once through the status guarded update with the buyers' quota, and units return to the pool. If the lag sits on a few partitions, raise the Kafka shard count for the sale",
        },
      ],
      costDrivers: [
        "CDN edge bandwidth during pre-sale storms of 2M page loads per second",
        "Peak Redis Cluster RAM and network IOPS for the stock, queue and idempotency keys",
        "WAF bot verification and CAPTCHA challenge volume at 30% to 50% bot traffic",
        "Pre-scaled API servers and WebSocket or SSE connection gateways held for the sale window",
      ],
      multiRegion:
        "Flash sale inventory pins to a single authoritative region to avoid distributed locking overhead, so the Lua script never needs cross-region coordination. Global hype traffic terminates at worldwide CDN edge nodes, and only admitted buyers are routed to the primary region.",
    },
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
            <li><strong>Purchase limits per customer</strong>: Enforce a strict cap of 1 to 2 units per user and one buying account per device fingerprint to block scalpers.</li>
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
          <p>Interviewers prioritize zero inventory overselling and resilient stability under sudden million-user traffic bursts. Establish the critical invariant upfront: if 1,000 units are allocated, no more than 1,000 successful orders can ever be confirmed. The design loads only 990 of them into Redis as a safety buffer.</p>
          <ul>
            <li><strong>Extreme Throughput</strong>: Sustain 1M+ concurrent active connections and 500K purchase attempts per second at sale kickoff.</li>
            <li><strong>Low Latency</strong>: Return atomic purchase decisions in under 100 ms p99.</li>
            <li><strong>Strong Consistency</strong>: Maintain strict inventory accuracy with zero overselling, respecting the principles in <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP Theorem and Consistency Models</Link>.</li>
            <li><strong>Graceful Degradation</strong>: Protect downstream payment and order management services from cascade failures via admission gating.</li>
            <li><strong>Guaranteed Fairness</strong>: Enforce verifiable first-in, first-out (FIFO) queue ordering using a unique, monotonic queue position issued by a Redis <code>INCR</code>, so clock skew between servers never decides who goes first.</li>
            <li><strong>Idempotency</strong>: Ensure rapid double-clicks or client network retries never generate duplicate inventory reservations, following the <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link> pattern.</li>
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
          <p>Calculate capacity constraints before defending Redis as the primary reservation hot path. Peak purchase requests and concurrent user volume determine whether a virtual queue is mandatory above the atomic decrement layer. The first six rows are the given assumptions. The remaining rows are derived from them and from the single node ceiling of 100K+ Lua executions per second, as described in the <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">Back-of-the-Envelope Estimation</Link> concept. The 100K+ ceiling is itself an assumption for a script of about ten commands, so benchmark the real script before quoting it. Even at half that ceiling the gated 10K per second would be about 20% of a node, and 500K per second would stay far above it.</p>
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
            Trace the admission funnel from edge distribution to order completion. Pre-rendered static landing pages live on global <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">CDN and edge</Link> caches, so millions of pre-sale refreshes add no origin load. From T-5 min customers enter a virtual queue and receive a unique, monotonic position. After T=0 the gate admits users in position order and hands each a 60-second admission token, and only then can they reach the Redis Lua purchase path. The Flash Sale Service confirms a reservation only after a replica acknowledges it, and Kafka then carries the reservation to order creation, payment and notification consumers. A failed payment, an expired hold or a fraud cancellation all flow into one release worker that returns the stock to Redis, which keeps browse traffic strictly decoupled from the atomic buy lane.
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
            <p><strong>How does a five-key script run on Redis Cluster?</strong> A multi-key script only executes when all of its keys hash to the same slot, otherwise the cluster rejects it with a <code>CROSSSLOT</code> error. Redis Cluster hashes only the text between the first <code>{"{"}</code> and the first <code>{"}"}</code> that follows it, provided at least one character sits between them. Every key therefore carries the sale id as its first brace pair, such as <code>flash_stock:{"{sale_id}"}:{"{sku_id}"}</code>, and the reservation key is <code>reservation:{"{sale_id}"}:{"{token}"}</code>. The braces stay in the real key and only the id inside them changes, so a key looks like <code>reservation:{"{sale-456}"}:{"{res-uuid}"}</code> and hashes the text <code>sale-456</code>. All five keys read by the purchase script and all four keys of the release script start with that pair, so each script touches exactly one slot. Because the sale id comes first, a client supplied segment later in the key (the idempotency key or the device fingerprint) can never change the slot, even if it contains braces. This pins one sale to one primary, so sharding helps across concurrent sales but not inside one. That is acceptable because the queue holds admission at 10K per second, about 10% of the 100K+ node ceiling, whereas 500K direct attempts per second would be about 5x it.</p>
            <p><strong>What does the synchronous path cost?</strong> The script runs in under 1 ms, and <code>WAIT 1 20</code> adds about 1 ms for the replica acknowledgment. <code>WAIT</code> does not block inside a script, so the Flash Sale Service issues it right after the script returns and confirms the buyer only afterwards. The second argument is a timeout in milliseconds, and a timeout of 0 would block forever when no replica is reachable, so the service passes 20 and treats a reply of 0 replicas as not confirmed. With JWT validation and the network hop, the whole path completes in under 50 ms even when the 20 ms timeout is hit, inside the 100 ms p99 purchase target.</p>
          </section>

          <section>
            <h3>Virtual Queue: Handling 1M Concurrent Users</h3>
            <p>Even if Redis sustains high decrement throughput, the upstream API gateway and load balancer tier can collapse under a 500K request per second burst. A virtual waiting room regulates inbound pressure by admitting customers at a stable, controlled drain rate that can be tuned to inventory and downstream capacity.</p>
            <CodeBlock language="text" code={virtualQueue} />
            <p>The gate rate follows the stock rather than the crowd. At 10,000 users per second a queue of 1M users takes 100 seconds to drain, but a sale that sells out in 5 to 30 seconds admits only 50K to 300K of them. Everyone behind that point receives the <code>SOLD_OUT</code> broadcast. Position updates every 5 seconds to 1M queued users cost 200K pushes per second, so the status channel is sized separately from the purchase path.</p>
          </section>

          <section>
            <h3>Anti-Bot Measures</h3>
            <p>Scalpers and automated purchase bots represent a primary operational hazard. Defend against unauthorized syndicates by deploying layered inspection filters from the network edge to the checkout service. The per-IP limit in Layer 1 follows the same idea as the <Link prefetch={false} href="/system-design/problems/02-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link> design.</p>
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
            <p>Admitted clients supply their cryptographic admission token along with an idempotency key to claim inventory. The key identifies one attempt, so a network retry of that attempt returns the original answer, while a deliberate second attempt after a released reservation sends a new key. The request and response map to <code>PurchaseRequest</code> and <code>PurchaseResponse</code>.</p>
            <CodeBlock language="http" code={purchaseApi} />
          </section>
          <section>
            <h3>Get Sale Status</h3>
            <p>Clients can poll this endpoint or receive equivalent updates over WebSockets to display live stock remaining and event status. The response maps to <code>SaleStatusResponse</code>.</p>
            <CodeBlock language="http" code={saleStatusApi} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <p>Structured error representations for rejected admissions, rate limits, and sold-out states. For the authorization step itself, see the <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">Payment Gateway</Link> design.</p>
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
            <p>In memory keys maintain stock counters, user purchase limits, reservation holds, admission state, device ownership, and idempotency records for high speed evaluation. Because the Lua script touches several of them at once, they all share the sale id as their hash tag.</p>
            <CodeBlock language="text" code={redisKeys} />
          </section>
          <section>
            <h3>PostgreSQL: Durable Records</h3>
            <p>Relational tables provide durable audit trails and order histories populated asynchronously after successful Redis reservation holds.</p>
            <CodeBlock language="sql" code={pgSchema} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Asynchronous event topics decouple the low latency purchase reservation lane from payment processing and the downstream <Link prefetch={false} href="/system-design/problems/69-order-management-system" className="content-internal-link">Order Management System</Link>. See <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link> for the delivery semantics assumed here.</p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
            <p><strong>Is keying by sale_id alone a bottleneck for one hot sale?</strong> It is, but on the consumer side rather than in the broker. A single key maps every event of the sale to one partition, and a consumer group reads a partition with at most one consumer. The write volume is small, because even 10,000 units selling out in 5 seconds is 2,000 events per second, which is about 0.6 MB per second at roughly 300 bytes each. The slow part is the payment consumer. If one authorization call takes about 300 ms (an assumption), a single stream clears about 3.3 per second. Then 1,000 reservations created in 5 seconds need about 300 seconds to clear, which is 10x the 30 second lag alert and half of the 10-minute hold, and 10,000 units would not clear inside the hold at all.</p>
            <p>The fix is a shard suffix on the key, <code>sale_id#shard</code> with <code>shard = hash(reservation_token) mod 16</code>. One reservation always maps to the same shard, so <code>reservation.created</code> and <code>payment.success</code> for it stay in order, while a hot sale spreads over up to 16 of the 64 partitions with one consumer each. Sixteen streams clear about 53 authorizations per second, so on an even split a 1,000 unit sale that sells out in 5 seconds drains in about 19 seconds with a peak lag of about 14 seconds. A sale that takes 30 seconds to sell out (about 33 reservations per second) never builds a backlog. Nothing needs a global order per sale, because the Redis Lua script already decided who won each unit before any event was produced. Capping a sale at 16 partitions also stops one hot sale from taking every consumer slot away from other sales running at the same time. To keep pace with the peak of about 200 reservations per second, the payment group needs about 60 authorizations in flight at once, for example 16 streams with 4 each. For a 10,000 unit sale, raise the shard count toward 64 and let each consumer keep a few authorizations in flight.</p>
            <p><strong>Why not slice the Redis stock into shards too?</strong> Per-shard stock slices would only help if one Redis slot were the limit, and it is not, because the queue gate holds the Lua load at about 10% of a node. Slices would also strand units in a slice that sells out early, need a rebalance step, weaken strict FIFO fairness across slices and split the one-account-per-device check across slots. So the stock stays one counter and only the Kafka key is sharded.</p>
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
            <p>If a primary Redis node crashes, an asynchronous replica may miss the last 1 to 2 seconds of decrements. At the sell-out rate of 33 to 200 reservations per second for a 1,000-unit sale, that window can hide roughly 33 to 400 confirmed reservations. The 10-unit buffer cannot absorb that on its own, so <code>WAIT 1 20</code> is the primary control and the buffer and reconciliation cover the residue.</p>
            <p>Mitigation strategies include:</p>
            <ol>
              <li><strong>WAIT command</strong>: Calling <code>WAIT 1 20</code> immediately following the Lua script waits for at least 1 replica to acknowledge the write before the client is confirmed, so only acknowledged reservations are ever confirmed. The design assumes approximately 1 ms of additional latency for this acknowledgment path. The Redis documentation is clear that <code>WAIT</code> narrows the loss window but does not make Redis strongly consistent, which is why the next two controls stay.</li>
              <li><strong>Safety buffer</strong>: For a 1,000-unit promotional allocation, load only 990 units into Redis. The remaining 10 units stay in the sale&apos;s warehouse allocation and are never sold at the flash price while the sale runs. They absorb replication discrepancies, and the next subsection says what happens to them afterward.</li>
              <li><strong>Post sale reconciliation</strong>: Tally confirmed orders in PostgreSQL against physical warehouse stock in the <Link prefetch={false} href="/system-design/problems/66-inventory-management-system" className="content-internal-link">Inventory Management System</Link>. If confirmed orders exceed the full allocation of 1,000, cancel the latest timestamped orders and issue immediate customer compensation.</li>
            </ol>
          </section>
          <section>
            <h3>Specific: What Happens to the Buffer After Reconciliation</h3>
            <p>The buffer is settled exactly once, after the sale has fully resolved. Reconciliation starts only when the sale has ended or sold out, every reservation has become paid, cancelled or expired (the last 10-minute hold plus a margin, including any waitlist offers made from fraud cancellations), and the consumer lag on <code>flash-order-events</code> is zero with an empty dead letter queue. Otherwise a confirmed buyer whose order insert is still queued would be missed. Let P be the number of paid orders at that point. For a 1,000-unit allocation there are three cases:</p>
            <ul>
              <li><strong>P is at most 990</strong>: Nothing was oversold. The 10 buffer units plus the 990 minus P units that never sold are all leftover, which is 1,000 minus P in total, and every one of them returns to regular inventory.</li>
              <li><strong>P is 991 to 1,000</strong>: Replica lag let the Redis counter hand out more units than it held, and the buffer absorbs exactly P minus 990 of them. Every order stands, and 1,000 minus P units return, which is none when P is 1,000.</li>
              <li><strong>P is above 1,000</strong>: Even the buffer is exhausted. Cancel the latest P minus 1,000 orders by reservation time, refund and compensate those buyers, and return nothing.</li>
            </ul>
            <p>Returned units go back to the Inventory Management System as regular stock at <code>original_price</code>. They are never added back to the flash price counter, because the sale is over and the queue has already been told <code>SOLD_OUT</code>. The transfer is guarded like the release path. The job runs <code>UPDATE flash_sale_items SET reconciled_at = NOW() ... WHERE reconciled_at IS NULL</code>, and only the caller whose update changed a row posts the transfer, so a replayed job cannot return the leftover twice. Afterward the job deletes the sale&apos;s <code>flash_stock</code> key, and the Flash Sale Service rejects purchases for a sale that is not active.</p>
          </section>
          <section>
            <h3>Specific: Releasing Stock Exactly Once</h3>
            <p>Payment failure, the 10-minute reservation expiry and a post-purchase fraud cancellation can all try to return the same units, and Kafka delivers at least once. A plain <code>INCRBY</code> on each trigger would therefore inflate the stock counter and cause an oversell. The release worker first runs a conditional <code>UPDATE</code> that moves the order from <code>reserved</code> to <code>expired</code> or <code>cancelled</code> (or from <code>paid</code> to <code>cancelled</code> for a fraud cancellation after payment), and only the caller whose update changed a row goes on to release the units. Expiry is detected by sweeping <code>reserved</code> orders older than 10 minutes in PostgreSQL, because an expired Redis key has already lost its value and keyspace notifications can be missed. The <Link prefetch={false} href="/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads" className="content-internal-link">Circuit Breakers, Retries, and Bulkheads</Link> pattern around the payment provider keeps a slow provider from turning every hold into an expiry at once.</p>
            <p><strong>Does a release also give the buyer&apos;s purchase quota back?</strong> Yes for a payment failure and an expiry. The purchase script counted the units against <code>user_limit</code> at reservation time, so without a decrement a buyer whose card failed would stay locked out of the sale with nothing bought. A fraud cancellation does not give the quota back, so a flagged account cannot simply buy again. The device key is never cleared on release, which keeps the one buying account per device rule intact for the retry.</p>
            <p><strong>How is the release atomic?</strong> The stock increment, the quota decrement and the reservation delete must succeed or fail together, and a retry must not apply them twice. One Lua script does all of it. Its four keys carry the same <code>{"{sale_id}"}</code> hash tag, so they live in one slot and the script is legal on Redis Cluster. The script is idempotent on its own through a <code>released:{"{sale_id}"}:{"{token}"}</code> marker written with <code>SET NX</code>, so a second call returns 0 and changes nothing. The worker passes <code>user_id</code> and the quantity from the PostgreSQL order row, because the reservation key has usually expired already when a hold times out.</p>
            <CodeBlock language="lua" code={releaseScript} />
            <p>The PostgreSQL <code>UPDATE</code> decides which trigger wins against a late payment success, and the marker makes the Redis step safe to retry. If the worker crashes between the two, the stock stays low until a sweeper re-runs the script for orders that became <code>expired</code> or <code>cancelled</code> in the last 24 hours, which is the lifetime of the marker. That failure is an undersell and never an oversell. The Flash Sale Service calls the same script when <code>WAIT 1 20</code> replies 0 and the buyer was not confirmed. The idempotency record from the purchase stays in place, so a replay of the same request still gets its original answer, and a buyer who wants another try sends a new Idempotency-Key.</p>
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
              <li>Lead with <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">CDN and Edge Delivery</Link>: serve a static pre-rendered sale page so 2M page loads per second from 1M users never touch origin servers.</li>
              <li>Gate purchase requests through a virtual queue that admission-controls at a calculated drain rate, using <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">Back-of-the-Envelope Estimation</Link> to show that 10,000 per second is about a tenth of one Redis node.</li>
              <li>Decrement inventory atomically in Redis via a Lua script, avoiding PostgreSQL queries for stock checks during the sale window.</li>
              <li>Apply <Link prefetch={false} href="/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads" className="content-internal-link">Circuit Breakers, Retries, and Bulkheads</Link> on the checkout path so a slow payment provider does not cascade into total failure.</li>
              <li>Plan for oversell risk: asynchronous replication lag can lose 1 to 2 seconds of decrements, so confirm only after <code>WAIT 1 20</code> and employ a safety buffer and post-sale reconciliation to resolve any excess reservations. Whatever part of the 10-unit buffer the overflow did not use returns to regular inventory at the regular price.</li>
              <li>Reject early clicks with server-side <code>start_time</code> validation regardless of client clock skew.</li>
              <li>Close with the release path: payment failure, expiry and fraud cancellation all go through one guarded worker and one idempotent Lua script, so stock is returned exactly once and the buyer&apos;s <code>user_limit</code> quota is given back everywhere except on a fraud cancellation.</li>
              <li>If asked about the Kafka topic, say that keying by <code>sale_id</code> alone puts a hot sale on one partition and one consumer, so key by <code>sale_id</code> plus a shard suffix derived from the reservation token.</li>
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
            <p>Flash sales balance fairness against throughput. A virtual waiting room absorbs traffic spikes while preventing origin saturation and reducing inventory contention. Raising the gate above 10,000 users per second shortens waits but multiplies contention and downstream payment load, while lowering it lengthens waits for the 1M queued users without adding any stock.</p>
          </section>

          <section>
            <h3>Pre-Rendered Static Pages: Surviving the Traffic Spike</h3>
            <p>Serving static landing pages from CDN edge nodes absorbs millions of requests with zero origin load. Client-side JavaScript manages the countdown and reveals the Buy button at T=0. Only queue entries and admitted purchase API calls reach backend clusters, preventing catastrophic server outages.</p>
          </section>

          <section>
            <h3>Countdown Precision and Clock Drift</h3>
            <p>The client fetches server time once on initial load from the CDN edge, so the sync adds no origin load. It computes local clock drift and adjusts the local countdown accordingly. The backend API validates against authoritative server clocks, rejecting any attempt submitted before <code>sale.start_time</code>.</p>
          </section>

          <section>
            <h3>Virtual Queue vs Direct Connection</h3>
            <p>The comparison below shows why the queue wins even though Redis itself is fast. Direct traffic overloads one hash slot and the connection tier, while the queue keeps both within capacity at the cost of waiting.</p>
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
