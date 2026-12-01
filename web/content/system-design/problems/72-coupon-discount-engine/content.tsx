import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Active coupons", calculation: "Given", value: "100K" },
  { metric: "Coupon validation / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "5K" },
  { metric: "Redemptions / day", calculation: "Given (assumption documented in value)", value: "10M" },
  { metric: "Bulk code generation", calculation: "Given", value: "Up to 1M codes per campaign" },
];

const couponApis = `POST /api/v1/coupons/validate
{ "coupon_code": "SUMMER25", "cart": { "items": [...], "subtotal": 150.00 }, "user_id": "..." }
--> 200 { "valid": true, "discount": 37.50, "type": "percentage", "message": "25% off (max $50)" }
 OR 200 { "valid": false, "reason": "Coupon expired" }

POST /api/v1/coupons/apply  (at checkout confirmation)
{ "coupon_code": "SUMMER25", "order_id": "order-uuid" }
--> 200 { "applied": true, "discount": 37.50 }

POST /api/v1/admin/coupons  (create coupon)
{ "code": "SUMMER25", "type": "percentage", "value": 25, "conditions": {...} }

POST /api/v1/admin/coupons/bulk-generate
{ "campaign_id": "camp-uuid", "prefix": "SUMMER", "count": 100000, "template": {...} }
--> 202 { "batch_id": "batch-uuid", "status": "generating" }`;

const pgCoupons = `CREATE TABLE coupons (
    coupon_id VARCHAR(50) PRIMARY KEY, campaign_id UUID,
    type ENUM('percentage','fixed','bogo','free_shipping','tiered'),
    value DECIMAL(10,2), discount_cap DECIMAL(10,2),
    conditions JSONB, stackable BOOLEAN DEFAULT FALSE, stack_group VARCHAR(20),
    max_uses_total INT, max_uses_per_user INT DEFAULT 1,
    current_uses INT DEFAULT 0,
    valid_from TIMESTAMPTZ, valid_to TIMESTAMPTZ,
    active BOOLEAN DEFAULT TRUE, created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE coupon_redemptions (
    redemption_id UUID PRIMARY KEY, coupon_id VARCHAR(50),
    user_id UUID, order_id UUID, discount_amount DECIMAL(10,2),
    redeemed_at TIMESTAMPTZ DEFAULT NOW(),
    INDEX idx_coupon (coupon_id), INDEX idx_user_coupon (user_id, coupon_id)
);`;

const redisCoupons = `coupon:{code}                    --> JSON (coupon definition), TTL 3600
coupon_usage:{coupon_id}         --> INT (atomic INCR/DECR)
user_coupon:{user_id}:{coupon_id} --> "1", TTL 86400`;

const ftRows = [
  { concern: "Over-redemption", solution: "Redis atomic INCR; rollback on payment failure" },
  { concern: "Coupon cache stale", solution: "TTL + invalidate on coupon update" },
  { concern: "Bulk generation failure", solution: "Batch insert; resume from last generated; idempotent" },
  { concern: "Abuse (shared codes)", solution: "Per-user limits; device fingerprinting; account age checks" },
  { concern: "Redis/PG divergence", solution: "Periodic reconciliation; PG is source of truth" },
];

const commonApiErrors = buildApiErrors(["payment"], []);

const kafkaEventDesign = `Topic: coupon-events
  Partitions: 32
  Partition key: coupon_id
  Retention: 30 days

Producer: Coupon Service on validate/apply/redemption
  Event: { event_id, coupon_id, user_id, action: "validated"|"applied"|"redeemed", discount_amount, cart_value }

Consumer groups:
  1. analytics: ClickHouse redemption rates, revenue impact, and A/B test metrics
  2. fraud-detection: multi-account detection from identical IPs, velocity checks, and aggregator patterns
  3. bulk-generator: asynchronous 1M code generation jobs dispatched from admin campaigns

Sync path: validate/apply in Redis + PostgreSQL < 10ms; publish event fire-and-forget
DLQ: coupon-events-dlq`;

export const content: ProblemContent = {
  slug: "72-coupon-discount-engine",
  quickCard: {
    kind: "hld",
    archetype: "A read-heavy validate path split from an atomic apply path, with Redis counters guarding usage limits and PostgreSQL as the source of truth.",
    decisions: [
      { choice: "Separate validate from apply", why: "Validate is read-only and runs on every cart update. Apply is the atomic write at checkout, keyed idempotently by `order_id`." },
      { choice: "Redis Lua script for the global usage counter", why: "`INCR`, compare to the max and `DECR` on overflow run atomically, so 1,500 racers cannot all read 999 and succeed." },
      { choice: "`SETNX user_coupon:{user_id}:{coupon_id}` for per-user limits", why: "Redis rejects repeat use, and a PostgreSQL UNIQUE on user and coupon backs single-use coupons." },
      { choice: "One coupon per `stack_group`", why: "`SUMMER25` (percentage) plus `FREESHIP` (shipping) combine, but two percentage coupons are rejected." },
      { choice: "Coupon JSON cached in Redis for 3600 seconds", why: "Cached rules let 5K validations per second skip PostgreSQL. Coupon updates invalidate the key." },
      { choice: "Bulk codes generated by an async worker", why: "The API returns 202 with a `batch_id`. The worker inserts in 10K batches and resumes from the last offset." },
    ],
    numbers: [
      { label: "active coupons", value: "100K" },
      { label: "validations per second", value: "5K" },
      { label: "redemptions per day", value: "10M" },
      { label: "codes per bulk campaign", value: "1M codes" },
    ],
    failures: [
      { what: "Redis counter drifts from PostgreSQL", fix: "Hourly reconciliation compares counters to `current_uses`. PostgreSQL wins, and a DB CHECK constraint is the safety net." },
      { what: "Payment fails after a redemption slot was reserved", fix: "A compensating `DECR` in Redis returns the slot, and the redemption row is marked reversed." },
      { what: "Viral code turns one Redis key into a hot spot", fix: "Warm the cache, move the hot key to a dedicated Redis shard, and rate limit validate per IP." },
    ],
    followUps: [
      "A coupon expires between cart validation and payment. How do you avoid honoring it?",
      "A code leaks to a coupon aggregator site. How do you detect it and contain the loss?",
      "A percentage and a fixed coupon stack. In which order do you apply them?",
    ],
  },
  category: "commerce-marketplace",
  difficulty: "medium",
  companies: ["Amazon", "Walmart", "PayPal", "Groupon"],
  apiErrorDomains: ["payment"],
  relatedConcepts: ["07-cap-theorem-and-consistency-models", "13-redis-patterns-for-interview-systems", "11-distributed-transactions-2pc-vs-saga", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "72-coupon-discount-engine",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Validate at cart time (read-heavy), apply atomically at checkout (write-critical). Redis counters for limits, PostgreSQL as source of truth.",
      "arch50": "Rule engine evaluates cart context: subtotal, category, user segment, stack policy. Idempotent apply keyed by order_id.",
      "arch75": "Bulk code generation (1M/campaign), over-redemption prevention, Redis/PG reconciliation."
    },
    "preamble": {
      "prompt": "Design a coupon and discount engine that validates promo codes at checkout, enforces stacking rules and usage limits, and supports bulk campaign code generation.",
      "clarifyingQuestions": [
        {
          "question": "Validate-only at cart preview, or reserve redemption at apply time?",
          "why": "Preview can be eventually consistent; apply must be atomic to prevent over-redemption at 10M redemptions/day."
        },
        {
          "question": "Can multiple coupons stack on one order?",
          "why": "Stack groups and exclusive flags alter evaluation ordering, where an incorrect policy erodes profit margins."
        },
        {
          "question": "For global limits vs per-user limits, what happens during concurrent checkouts?",
          "why": "Two users finishing checkout simultaneously for the last redemption slot needs Redis INCR + DB constraint."
        },
        {
          "question": "Bulk unique codes or single shared code per campaign?",
          "why": "1M unique codes per campaign changes storage and lookup (prefix index vs single hot key)."
        }
      ],
      "inScope": [
        "Rule engine for eligibility",
        "Stacking policies",
        "Atomic redemption limits",
        "Bulk coupon generation",
        "Validate and apply APIs"
      ],
      "outOfScope": [
        "Payment capture and settlement",
        "Full catalog management",
        "Fraud ML beyond basic abuse rules"
      ],
      "assumptions": [
        "100K active coupons, 5K validations/sec, 10M redemptions/day",
        "PostgreSQL is source of truth; Redis for hot counters",
        "Checkout apply must be idempotent per order_id"
      ]
    },
    "probes": [
      {
        "question": "How would you design the rule engine?",
        "answer": "Evaluate rules against cart context JSON: subtotal, line items (category, SKU), user segment, first-time flag, geo. Rules stored as JSONB conditions in PostgreSQL, cached in Redis by coupon_id (TTL 3600s). Engine returns discount amount or rejection reason. Order: check expiry → eligibility → compute discount → apply cap (max $50 off). At 5K validations/sec, cache hit on coupon definition avoids PG read on every cart update.",
        "level": "senior"
      },
      {
        "question": "How would you design stacking policies?",
        "answer": "Each coupon has stackable flag and stack_group. Exclusive coupons reject any other active discount. Stackable coupons in same group: apply best single discount (not cumulative unless policy allows). Stackable across groups: apply in priority order (percentage before fixed). Document invariant: final discount never exceeds subtotal. Simpler alternative (always best single coupon) breaks when marketing runs stackable site-wide + category promos.",
        "level": "senior"
      },
      {
        "question": "How would you design redemption limits (atomic counter)?",
        "answer": "Global limit: Redis INCR coupon_usage:{coupon_id} before apply; if count > max_uses_total, rollback INCR and reject. Per-user: Redis key user_coupon:{user_id}:{coupon_id} with SETNX. On checkout confirm: PostgreSQL transaction updates current_uses and inserts redemption row. If payment fails: compensating DECR in Redis + mark redemption reversed. PG UNIQUE on (user_id, coupon_id) for per-user=1 coupons. Alert when Redis/PG usage diverges > 1%.",
        "level": "senior"
      },
      {
        "question": "How would you design bulk coupon code generation?",
        "answer": "POST returns 202 with batch_id. Worker generates codes with prefix + random suffix, bulk INSERT in 10K batches to PostgreSQL. Resume from last offset on failure (idempotent batch_id). 1M codes ≈ 50MB storage. Index on coupon_id (PK). Rate-limit generation to avoid locking coupons table during peak checkout. Alternative (generate on-demand) breaks at 100K codes when user expects instant download.",
        "level": "staff"
      },
      {
        "question": "What is the first thing that breaks as traffic grows 10x?",
        "answer": "Hot coupon keys in Redis: a viral code like SUMMER25 triggers 50K concurrent validations, creating lock contention on a single key counter. Mitigations include sharding counters across the Redis cluster, pre-allocating redemption batches to worker instances, and omitting global counters entirely for unlimited-use percentage discounts while enforcing per-user keys.",
        "level": "senior"
      },
      {
        "question": "How do you prevent coupon abuse?",
        "answer": "Per-user limits, account age check (>24h), device fingerprint dedup for new accounts, velocity limit (5 validate attempts/min per IP). Shared codes on social media: cap max_uses_total. Monitor redemption rate anomaly per coupon. PG reconciliation job hourly compares Redis counters to current_uses column.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Simple Percentage and Fixed Coupons",
        "description": "PostgreSQL coupon table, synchronous validate endpoint, apply at checkout in same order transaction.",
        "components": [
          "PostgreSQL coupons + redemptions",
          "Validate API",
          "Checkout integration"
        ],
        "trigger": "Marketing needs stacking, segments, and bulk codes"
      },
      {
        "phase": "Phase 2: Rules Engine and Redis Usage Limits",
        "description": "JSONB eligibility rules, Redis atomic counters, coupon cache. Auto-apply promotions without codes.",
        "components": [
          "Rule engine service",
          "Redis usage counters",
          "Bulk generation worker",
          "Cache invalidation on coupon update"
        ],
        "trigger": "Over-redemption incident or 5K validate/sec latency"
      },
      {
        "phase": "Phase 3: Campaign Analytics and Abuse Prevention",
        "description": "Kafka events for redemption analytics. Abuse detection rules. Multi-region read replicas for validate path.",
        "components": [
          "Redemption event stream",
          "Abuse velocity checks",
          "Read replica for validate",
          "Reconciliation cron"
        ],
        "trigger": "False redemption from Redis/PG drift or promo abuse ring"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Validate p99 latency",
          "target": "< 50ms",
          "rationale": "5K validations/sec on cart update path; must not slow checkout"
        },
        {
          "metric": "Apply correctness",
          "target": "Zero over-redemption",
          "rationale": "10M redemptions/day; financial liability on exceeded limits"
        },
        {
          "metric": "Availability",
          "target": "99.95%",
          "rationale": "Checkout blocked if validate fails; degrade to no-discount rather than block order"
        },
        {
          "metric": "Cache hit ratio (coupon definitions)",
          "target": "> 95%",
          "rationale": "100K active coupons; most traffic hits top 1% campaigns"
        }
      ],
      "incidents": [
        {
          "scenario": "Coupon over-redemption (limit exceeded)",
          "detection": "current_uses > max_uses_total in reconciliation job; customer complaints",
          "mitigation": "Disable coupon immediately; honor committed orders; post-mortem on Redis/PG race; add DB CHECK constraint as safety net"
        },
        {
          "scenario": "Redis counter drift from PostgreSQL",
          "detection": "Hourly reconciliation diff > 0.1%",
          "mitigation": "PostgreSQL serves as the source of truth; reconcile Redis from database state, extend cache TTLs, and audit uncommitted reservations"
        },
        {
          "scenario": "Viral coupon melts checkout",
          "detection": "Single coupon_id > 50% of validate QPS; p99 > 200ms",
          "mitigation": "Aggressive cache warming; dedicated Redis shard for hot key; rate limit validate per IP"
        }
      ],
      "costDrivers": [
        "Redis memory for 100K coupon definitions + usage counters",
        "PostgreSQL redemptions table growth (10M rows/day)",
        "Bulk generation batch compute for 1M-code campaigns"
      ],
      "multiRegion": "Coupon definitions replicated read-only to all regions. Redemption writes go to primary region (or shard by campaign_id) to preserve limit atomicity. Validate path reads local Redis replica; apply path routes to primary."
    }
  },
  title: "Design a Coupon and Discount Engine",
  order: 72,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by clarifying which coupon categories and stacking policies are in scope. Confirm total usage limits per coupon and per customer, because financial liability from over-redemption is the primary failure mode interviewers probe.</p>
          <ul>
            <li><strong>Create coupons</strong>: Percentage off, fixed amount, BOGO, free shipping, tiered discounts</li>
            <li><strong>Apply coupons</strong>: Validate and apply coupon code at checkout</li>
            <li><strong>Auto-apply promotions</strong>: Automatic discounts (site-wide sales, category discounts) without code</li>
            <li><strong>Stacking rules</strong>: Define which coupons can combine (stackable vs exclusive)</li>
            <li><strong>Eligibility rules</strong>: Target by user segment, purchase history, cart value, product category, first-time buyer</li>
            <li><strong>Usage limits</strong>: Per-coupon limit (10,000 total), per-user limit (1 per customer), time-bound</li>
            <li><strong>Coupon generation</strong>: Bulk generate unique codes for campaigns (100K codes)</li>
            <li><strong>Analytics</strong>: Track redemption rates, revenue impact, popular coupons</li>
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
          <p>Interviewers focus primarily on checkout-path latency and atomic usage counters. Because coupon validation sits on the critical checkout path, highlight atomic Redis operations with Lua scripting before race conditions are raised.</p>
          <ul>
            <li><strong>Low Latency</strong>: Coupon validation in &lt; 50 ms (in checkout critical path)</li>
            <li><strong>Strong Consistency</strong>: Usage count must be accurate: no over-redemption</li>
            <li><strong>Scale</strong>: 100K+ active coupons, 10M+ redemptions/day</li>
            <li><strong>Availability</strong>: 99.99%: coupon failure blocks checkout</li>
            <li><strong>Fraud Resistant</strong>: Prevent coupon abuse (sharing, scripted redemption)</li>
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
          <p>Run this math before you size the rule cache. Active coupons and redemptions per day tell you Redis key count; checkout QPS drives validation latency budget.</p>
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
            <p className="text-sm text-muted">In the interview: decouple validation (read-only and low-latency) from redemption (atomic transactional write), ensuring shoppers receive instant feedback before confirming their purchase.</p>
          </div>

          <p>
            Coupon validation runs directly on the checkout critical path, executing rule lookup, cart eligibility evaluation, and atomic usage checks in under 20 milliseconds. The architecture decouples synchronous validation from asynchronous redemption analytics and campaign code generation. For related transactional checkout patterns, see the <Link prefetch={false} href="/system-design/problems/67-shopping-cart-system" className="content-internal-link">Shopping Cart System</Link> and the <Link prefetch={false} href="/system-design/problems/68-flash-sale-system" className="content-internal-link">Flash Sale System</Link>. For distributed atomicity guarantees, see <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link>.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Coupon Rule Engine",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Coupon Rule Engine and Eligibility Flow</h3>
            <p>
              Coupons require flexible, multi-attribute eligibility rules evaluated against real-time cart contents. Because validation executes on every cart update, the engine reads pre-cached rule JSON from Redis, verifies active validity windows, checks usage thresholds, and evaluates line-item constraints.
            </p>
            <CodeBlock language="text" code={`Coupon definition:
{
  "coupon_id": "SUMMER25",
  "type": "percentage",
  "value": 25,
  "conditions": {
    "min_cart_value": 100.00,
    "eligible_categories": ["electronics", "clothing"],
    "eligible_user_segments": ["premium_members"],
    "first_purchase_only": false,
    "max_uses_total": 10000,
    "max_uses_per_user": 1,
    "valid_from": "2026-03-01",
    "valid_to": "2026-03-31",
    "stackable": false,
    "excluded_skus": ["SKU-GIFT-CARD"]
  },
  "discount_cap": 50.00
}

Validation flow:
  1. Lookup coupon: Redis cache or PostgreSQL
  2. Check validity period: valid_from <= NOW <= valid_to
  3. Check total usage: Redis INCR coupon_usage:{coupon_id}
  4. Check per-user usage: Redis GET user_coupon:{user_id}:{coupon_id}
  5. Evaluate conditions against cart
  6. If all pass -> calculate discount and return

Discount calculation:
  percentage: discount = min(cart_subtotal * value/100, discount_cap)
  fixed: discount = min(value, cart_subtotal)
  bogo: discount = price of cheapest qualifying item
  tiered: spend $100 get $10 off, spend $200 get $30 off
  free_shipping: discount = shipping_cost`} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Stacking Rules",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Coupon Stacking and Exclusivity Policies</h3>
            <p>
              Stacking policies balance promotional appeal against margin protection. The engine enforces stack groups and exclusivity flags to determine whether multiple discounts can combine on a single order.
            </p>
            <CodeBlock language="text" code={`User applies two coupons: "SUMMER25" (25% off) + "FREESHIP" (free shipping)

Stacking policies:
  1. No stacking: only one coupon per order (simplest, Amazon's approach)
  2. Category stacking: one coupon per category (percentage + shipping OK)
  3. Full stacking: any coupons can combine (rare, complex)

Implementation:
  Each coupon has: stackable = true/false, stack_group = "percentage" | "shipping" | "fixed"
  
  Rule: max one coupon per stack_group.
  "SUMMER25" (stack_group: "percentage") + "FREESHIP" (stack_group: "shipping") -> OK
  "SUMMER25" (percentage) + "FALL20" (percentage) -> REJECTED (same group)
  
  Application order matters:
    Option A: Apply percentage THEN fixed: $100 - 25% = $75 - $10 = $65
    Option B: Apply fixed THEN percentage: $100 - $10 = $90 - 25% = $67.50
    Standard: apply most beneficial order for the customer`} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Race Condition: Coupon Usage Limit",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Atomic Usage Counters and Race Conditions</h3>
            <p>
              High-concurrency promotions face severe race conditions where hundreds of shoppers attempt to redeem the final remaining coupon slots simultaneously. Redis Lua scripts ensure atomic increment and rollback operations.
            </p>
            <CodeBlock language="lua" code={`-- Coupon "FLASH50" has max_uses = 1000. 1,500 users try to use it simultaneously.
-- Without atomicity: 1,500 users all read count=999, all increment, all succeed, causing over-redemption.

local current = redis.call('INCR', 'coupon_usage:FLASH50')
if current > 1000 then
  redis.call('DECR', 'coupon_usage:FLASH50')
  return 0  -- exceeded limit
end
return 1  -- success reservation

-- If payment subsequently fails, DECR releases the reserved usage slot.
-- Per-user enforcement utilizes SETNX user_coupon:{user_id}:{coupon_id} with TTL.`} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Auto-Apply Promotions",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Auto-Apply Promotion Evaluation</h3>
            <p>
              Auto-apply discounts evaluate on cart page rendering rather than manual coupon entry, selecting the optimal combination of site-wide, category, or order-tier offers without slowing down page load times.
            </p>
            <CodeBlock language="text" code={`Site-wide: "10% off everything this weekend"
Category: "Free shipping on electronics"
Cart-value: "$15 off orders over $100"

These promotions apply automatically without user code entry.

Implementation:
  1. On cart page load / checkout initiation:
     Fetch all active auto-apply promotions from Redis cache:
       auto_promos:{current_date} --> List of auto-apply coupon definitions
       TTL: 300 (refreshed from PostgreSQL)
  
  2. Evaluate each promotion against current cart:
     For each promo in auto_promos:
       if evaluate_conditions(promo.conditions, cart, user):
         applicable_promos.append(promo)
  
  3. Apply the BEST applicable promotion (or stack if policy allows):
     Sort by discount_amount DESC -> pick highest
     Or: apply all stackable auto-promos

  4. Show on cart page: "Promotion applied: $15 off orders over $100 ✓"

Edge case: auto-promo + manual coupon
  Policy options:
  a. Manual coupon replaces auto-promo
  b. Both stack (more customer-friendly)
  c. Apply whichever gives bigger discount (best of both)
  Standard: option (c) selecting the superior discount for the shopper.`} />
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
            <h3>Coupon Validation and Administration APIs</h3>
            <p>
              The platform exposes RESTful endpoints to validate discounts against cart line items, apply confirmed promotions at checkout, and initiate bulk code generation batches.
            </p>
            <CodeBlock language="http" code={couponApis} />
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
            <h3>PostgreSQL Schema: Coupons and Redemptions</h3>
            <p>
              PostgreSQL stores canonical coupon definitions, validity periods, stacking metadata, and individual customer redemption ledger records.
            </p>
            <CodeBlock language="sql" code={pgCoupons} />
          </section>
          <section>
            <h3>Redis: High-Velocity Caching and Atomic Counters</h3>
            <p>
              Redis caches hot coupon definitions to prevent database bottlenecks and enforces atomic usage counters and user redemption keys.
            </p>
            <CodeBlock language="text" code={redisCoupons} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />,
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
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Separate validate (read-only) from redeem (atomic write) (5 min)</li>
                  <li>Rule engine: min cart, category, expiry, usage limits (6 min)</li>
                  <li>Atomic redemption via Redis Lua or PostgreSQL txn (5 min)</li>
                  <li>Stacking rules: which coupons combine vs exclusive (5 min)</li>
                  <li>Per-user unique codes for targeted campaigns (4 min)</li>
                </ul>
              </li>
              <li>Separate validation (read-only and fast) from redemption (atomic write), because users require instant validation feedback before committing checkout.</li>
              <li>Walk through the rule engine: eligibility checks (min cart, category, user segment, expiry, usage limits) evaluated in deterministic order.</li>
              <li>Explain atomic redemption in Redis via Lua scripts or PostgreSQL transactions, incrementing used_count strictly when below max_uses.</li>
              <li>Cover stacking rules: which coupons combine, which are mutually exclusive, and how to apply best-discount-first automatically.</li>
              <li>Mention per-user unique codes for targeted marketing campaigns, preventing viral leaks across coupon aggregator sites.</li>
              <li>Discuss abuse detection: velocity limits on invalid attempts, device fingerprint for multi-account farming, auto-disable on Reddit leaks.</li>
              <li>Highlight the common pitfall of validating coupons solely during cart addition without re-verifying during final payment capture, which allows expired or exhausted promotions to slip through after checkout delays.</li>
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
            <h3>Personalized Coupons vs Universal Codes</h3>
            <p>
              Promotional systems balance viral distribution velocity against margin loss from unauthorized code leaks, weighing universal shared codes against per-user unique keys.
            </p>
            <CodeBlock language="text" code={`Universal: "SAVE20" is usable by any shopper, facilitating viral sharing but proving difficult to control.
Unique per-user: "USR-A3F7K2" is uniquely generated for individual recipients, preventing unauthorized redemption leaks.
  Generation: prefix + cryptographically random characters. Storage: coupon_id to user_id mapping.
  Validation: verify that the redemption request originates from the assigned user ID.

Campaign deployment: generate 100K unique single-use codes distributed via email or SMS, eliminating scraping by coupon aggregator extensions.`} />
          </section>
          <section>
            <h3>Coupon Abuse Detection</h3>
            <p>
              Monitoring multi-account creation, abnormal redemption velocity, and excessive return patterns protects promotional budgets against automated exploitation.
            </p>
            <CodeBlock language="text" code={`Common abuse patterns:

1. Code sharing on social media and coupon aggregation sites:
   Detection: more than 1000 unique users redeem the same code within 1 hour
   Action: automatically disable the coupon and alert the marketing operations team

2. Multi-account abuse:
   Same person registers multiple accounts to redeem a first-purchase coupon repeatedly
   Detection: correlate device fingerprints, IP subnets, and payment tokens across accounts
   Action: flag coordinated accounts and revoke applied discount benefits

3. Automated redemption bots:
   Scripts guess variations of promotional codes
   Detection: more than 10 invalid attempts per minute from a single IP or session
   Action: trigger CAPTCHA challenges and rate limit to 5 coupon attempts per session

4. Post-coupon returns:
   Purchasing items with large discounts followed by returning items for full-value store credit
   Detection: track return rates per coupon; flag campaigns with return rates exceeding 30%`} />
          </section>
          <section>
            <h3>Coupon Analytics</h3>
            <p>
              Aggregating redemption time-series in ClickHouse measures incremental revenue, customer acquisition cost, and average order value lift.
            </p>
            <CodeBlock language="text" code={`Key metrics per coupon (ClickHouse queries):

1. Redemption rate = redemptions / unique_views_of_coupon_field
2. Revenue impact = total_order_value_with_coupon - total_discount_given
3. Incremental revenue = orders_with_coupon - estimated_orders_without_coupon
4. Average order value with coupon vs without
5. Customer acquisition cost (for first-purchase coupons):
   CAC = total_discount / new_customers_acquired`} />
          </section>
        </div>
      ),
    },
  ],
};
