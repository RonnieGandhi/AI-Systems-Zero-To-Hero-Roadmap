import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";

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



const commonApiErrors = buildApiErrorsForProblem("72-coupon-discount-engine");
export const content: ProblemContent = {
  slug: "72-coupon-discount-engine",
  title: "Design a Coupon and Discount Engine",
  order: 72,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Coupon validation in &lt; 50 ms (in checkout critical path)</li>
          <li><strong>Strong Consistency</strong>: Usage count must be accurate: no over-redemption</li>
          <li><strong>Scale</strong>: 100K+ active coupons, 10M+ redemptions/day</li>
          <li><strong>Availability</strong>: 99.99%: coupon failure blocks checkout</li>
          <li><strong>Fraud Resistant</strong>: Prevent coupon abuse (sharing, scripted redemption)</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: <CapacityTable rows={capacityRows} />,
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: <AsciiDiagram diagram={architectureAscii} />,
    },
    {
      type: "component-deep-dive",
      title: "Coupon Rule Engine",
      icon: "⇌",
      content: (
        <>
          <p>Coupons have complex eligibility rules. Validation must be fast (in checkout path): lookup coupon, check validity period, check usage limits via Redis atomic INCR, evaluate conditions against cart.</p>
          <CodeBlock code={`Coupon definition:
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
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Stacking Rules",
      icon: "⇌",
      content: (
        <CodeBlock code={`User applies two coupons: "SUMMER25" (25% off) + "FREESHIP" (free shipping)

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
      ),
    },
    {
      type: "component-deep-dive",
      title: "Race Condition: Coupon Usage Limit",
      icon: "⇌",
      content: (
        <CodeBlock code={`Coupon "FLASH50" has max_uses = 1000. 1,500 users try to use it simultaneously.

Without atomicity: 1,500 users all read count=999, all increment, all succeed -> oversold

Solution: Redis INCR with Lua script (same pattern as flash sale):

  local current = redis.call('INCR', 'coupon_usage:FLASH50')
  if current > 1000 then
    redis.call('DECR', 'coupon_usage:FLASH50')
    return 0  -- exceeded
  end
  return 1  -- success

If payment later fails -> DECR to release usage slot.
Per-user: SETNX user_coupon:{user_id}:{coupon_id} with TTL.`} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Auto-Apply Promotions",
      icon: "⇌",
      content: (
        <CodeBlock code={`Site-wide: "10% off everything this weekend"
Category: "Free shipping on electronics"
Cart-value: "$15 off orders over $100"

These are applied automatically — user doesn't enter a code.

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
  Standard: option (c) — show user the better deal.`} />
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: <CodeBlock code={couponApis} />,
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <>
          <h4>PostgreSQL</h4>
          <CodeBlock code={pgCoupons} />
          <h4>Redis</h4>
          <CodeBlock code={redisCoupons} />
        </>
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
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
              <li>Separate validate (read-only, fast) from redeem (write, atomic) — users expect instant feedback before committing checkout.</li>
              <li>Walk through the rule engine: eligibility checks (min cart, category, user segment, expiry, usage limits) evaluated in deterministic order.</li>
              <li>Explain atomic redemption in Redis via Lua script or PostgreSQL transaction — increment used_count only if under max_uses.</li>
              <li>Cover stacking rules: which coupons combine, which are mutually exclusive, and how to apply best-discount-first automatically.</li>
              <li>Mention per-user unique codes for targeted campaigns — prevents viral sharing on coupon aggregator sites.</li>
              <li>Discuss abuse detection: velocity limits on invalid attempts, device fingerprint for multi-account farming, auto-disable on Reddit leaks.</li>
              <li>Common pitfall: validating coupon at cart-add but not re-checking at payment capture — expired or exhausted codes slip through after a delay.</li>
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
        <>
          <h4>Personalized Coupons vs Universal Codes</h4>
          <CodeBlock code={`Universal: "SAVE20" — anyone can use. Easy to share virally but hard to control.
Unique per-user: "USR-A3F7K2" — generated per user. Prevents sharing.
  Generate: prefix + random chars. Store: coupon_id -> user_id mapping.
  Validate: check coupon belongs to requesting user.

For campaigns: generate 100K unique codes -> distribute via email/SMS.
Each code is single-use + tied to recipient. Prevents coupon aggregator sites.`} />
          <h4>Coupon Abuse Detection</h4>
          <CodeBlock code={`Common abuse patterns:

1. Code sharing on Reddit/coupon sites:
   Detection: > 1000 unique users redeem same code within 1 hour
   Action: auto-disable coupon; alert marketing team

2. Multi-account abuse:
   Same person creates 5 accounts to use "first-purchase" coupon 5x
   Detection: same device fingerprint / IP / payment method across accounts
   Action: flag accounts; revoke coupon benefit

3. Automated redemption bots:
   Script tries thousands of coupon code variations
   Detection: > 10 invalid coupon attempts per minute from same IP/session
   Action: CAPTCHA + rate limit (max 5 coupon attempts per checkout session)

4. Returning after coupon:
   Buy with 50% off coupon -> return item -> rebuy at full price with credit
   Detection: track return rate per coupon; if > 30% return rate, flag coupon`} />
          <h4>Coupon Analytics</h4>
          <CodeBlock code={`Key metrics per coupon (ClickHouse queries):

1. Redemption rate = redemptions / unique_views_of_coupon_field
2. Revenue impact = total_order_value_with_coupon - total_discount_given
3. Incremental revenue = orders_with_coupon - estimated_orders_without_coupon
4. Average order value with coupon vs without
5. Customer acquisition cost (for first-purchase coupons):
   CAC = total_discount / new_customers_acquired`} />
        </>
      ),
    },
  ],
};
