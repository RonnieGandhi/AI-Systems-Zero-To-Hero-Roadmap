import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList, FormulaList } from "@/content/components";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Active coupon definitions", calculation: "Given. At ~1 KB of JSON each, the Redis definition cache is ~100 MB, so every definition fits in memory", value: "100K" },
  { metric: "Redemptions / day", calculation: "Given. 10M ÷ 86,400 = ~116/s on average, and an assumed 5x checkout peak gives ~580/s of apply traffic", value: "10M, ~580/s peak" },
  { metric: "Coupon validations / sec", calculation: "Assume ~10 validations per redemption (cart edits, retries, browsing), so ~100M/day = ~1.2K/s on average, and an assumed 4x peak gives ~5K/s", value: "5K peak" },
  { metric: "Redemption rows", calculation: "10M rows/day x ~150 bytes = ~1.5 GB/day, ~550 GB/year, partitioned by month", value: "~1.5 GB/day" },
  { metric: "Redis per-user keys", calculation: "~10M new keys/day x ~100 bytes = ~1 GB/day, kept until the coupon's valid_to plus a margin (~30 days for a typical campaign)", value: "~30 GB" },
  { metric: "Bulk code generation", calculation: "Up to 1M codes per campaign in 10K-row batches = 100 batches, ~50 bytes per row = ~50 MB", value: "1M codes, ~50 MB" },
];

const couponApis = `POST /api/v1/coupons/validate    (read-only, called on every cart change)
{ "coupon_code": "SUMMER25", "cart": { "items": [...], "subtotal": 150.00 }, "user_id": "..." }
--> 200 { "valid": true, "discount": 37.50, "type": "percentage", "message": "25% off (max $50)" }
 OR 200 { "valid": false, "reason": "Coupon expired" }

POST /api/v1/coupons/apply       (at checkout confirmation, reserves the redemption)
{ "coupon_code": "SUMMER25", "order_id": "order-uuid", "user_id": "...", "cart": {...} }
--> 200 { "applied": true, "discount": 37.50, "hold_expires_at": "..." }
 OR 409 { "applied": false, "reason": "usage_limit_reached" }

POST /api/v1/coupons/release     (payment failed or order cancelled)
{ "order_id": "order-uuid" }
--> 200 { "released": true }

POST /api/v1/admin/coupons       (create coupon)
{ "code": "SUMMER25", "type": "percentage", "value": 25, "conditions": {...} }

POST /api/v1/admin/coupons/bulk-generate
{ "campaign_id": "camp-uuid", "prefix": "SUMMER", "count": 1000000, "template": {...} }
--> 202 { "batch_id": "batch-uuid", "status": "generating" }`;

const pgCoupons = `CREATE TABLE coupons (
    coupon_id UUID PRIMARY KEY, campaign_id UUID,
    code VARCHAR(50) UNIQUE,              -- shared code such as SUMMER25, NULL when codes are unique per user
    type VARCHAR(20) NOT NULL,            -- percentage, fixed, bogo, free_shipping, tiered
    value DECIMAL(10,2), discount_cap DECIMAL(10,2),
    conditions JSONB, stackable BOOLEAN DEFAULT FALSE, stack_group VARCHAR(20),
    max_uses_total INT, max_uses_per_user INT DEFAULT 1,
    current_uses INT DEFAULT 0,
    valid_from TIMESTAMPTZ, valid_to TIMESTAMPTZ,
    active BOOLEAN DEFAULT TRUE, created_at TIMESTAMPTZ DEFAULT NOW(),
    CHECK (max_uses_total IS NULL OR current_uses <= max_uses_total)
);

CREATE TABLE coupon_codes (               -- unique single-use codes from bulk generation
    code VARCHAR(32) PRIMARY KEY, coupon_id UUID, assigned_user_id UUID,
    redeemed_by UUID, redeemed_at TIMESTAMPTZ
);

CREATE TABLE coupon_redemptions (
    redemption_id UUID PRIMARY KEY, coupon_id UUID, code VARCHAR(50),
    user_id UUID, order_id UUID, discount_amount DECIMAL(10,2),
    status VARCHAR(10) NOT NULL,          -- reserved, redeemed, reversed
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (order_id, coupon_id)          -- makes apply idempotent per order
);
CREATE INDEX idx_user_coupon ON coupon_redemptions (user_id, coupon_id);`;


const ftRows = [
  { concern: "Over-redemption", solution: "The Redis Lua script reserves atomically, and a conditional PostgreSQL UPDATE (current_uses < max_uses_total) plus a CHECK constraint is the final guard" },
  { concern: "Coupon cache stale", solution: "A 3600 second TTL, deletion of the key on every coupon update, and a 5 second local cache for hot definitions" },
  { concern: "Reservation never released", solution: "The hold key expires after 15 minutes, and a sweeper reverses reserved rows with no payment and decrements the counters" },
  { concern: "Bulk generation failure", solution: "Insert in 10K-row batches with ON CONFLICT DO NOTHING, record the last finished batch, and resume from it" },
  { concern: "Abuse (shared codes)", solution: "Per-user limits, device fingerprinting, account age checks and per-IP rate limits" },
  { concern: "Redis and PostgreSQL divergence", solution: "Hourly reconciliation rebuilds counters from PostgreSQL, which is the source of truth" },
  { concern: "Redis unavailable", solution: "Validate shows no discount rather than blocking checkout, and apply falls back to the PostgreSQL conditional update alone" },
];

const kafkaEventDesign = `coupon-events:
  partitions: 32
  partition_key: coupon_id  # a viral coupon makes one partition hotter, acceptable at ~580 events/s peak
  retention: 30 days
  producer: Coupon Service after the PostgreSQL commit of apply, redeem and reverse, plus rejected codes
  event:
    event_id: UUID
    coupon_id: UUID
    user_id: UUID
    action: applied | redeemed | reversed | rejected
    discount_amount: decimal
    cart_value: decimal
  successful_validations: counted in Redis and not published because ~5K/s of cart edits would add little to analytics
  consumer_groups:
    analytics: ClickHouse redemption rates, revenue impact, and A/B test metrics
    fraud-detection: multi-account detection from identical IPs, velocity checks, and aggregator patterns
  bulk_code_generation: separate job queue, not this topic
  dlq: coupon-events-dlq
`;

export const content: ProblemContent = {
  slug: "72-coupon-discount-engine",
  quickCard: {
    kind: "hld",
    archetype: "A read-heavy validate path split from an atomic apply path, with Redis counters guarding usage limits and PostgreSQL as the source of truth.",
    decisions: [
      { choice: "Separate validate from apply", why: "Validate is read-only and runs on every cart update. Apply is the atomic write at checkout, keyed idempotently by `order_id`." },
      { choice: "Redis Lua script for the usage counters", why: "Global and per-user `INCR`, the compare and the `DECR` on overflow run atomically, so 1,500 racers cannot all read 999." },
      { choice: "A per-user counter with no 24 hour TTL", why: "It lives until `valid_to`, and PostgreSQL backs it with a conditional update." },
      { choice: "One coupon per `stack_group`", why: "`SUMMER25` (percentage) plus `FREESHIP` (shipping) combine, but two percentage coupons are rejected." },
      { choice: "Coupon JSON cached in Redis for 3600 seconds", why: "Cached rules let 5K validations per second skip PostgreSQL. Coupon updates delete the key." },
      { choice: "Bulk codes generated by an async worker", why: "The API returns 202 with a `batch_id`. The worker inserts in 10K batches and resumes from the last finished batch." },
    ],
    numbers: [
      { label: "active coupons", value: "100K" },
      { label: "validations per second", value: "5K" },
      { label: "redemptions per day", value: "10M" },
      { label: "codes per bulk campaign", value: "1M codes" },
    ],
    failures: [
      { what: "Redis counter drifts from PostgreSQL", fix: "Hourly reconciliation compares counters to `current_uses`. PostgreSQL wins, backed by a CHECK constraint." },
      { what: "Payment fails after a redemption slot was reserved", fix: "A compensating `DECR` in Redis returns the slot, and the redemption row is marked reversed." },
      { what: "Viral code turns one Redis key into a hot spot", fix: "Cache the definition in each pod for a few seconds, move the hot key to its own Redis shard, and rate limit per IP." },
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
    slug: "72-coupon-discount-engine",
    targetLevel: "senior",
    sheetGuidance: {
      arch25:
        "Split a read-only validate (every cart change, p99 under 50 ms) from an atomic apply (checkout, idempotent per order_id). A Redis Lua script guards the usage counters and PostgreSQL stays the source of truth.",
      arch50:
        "Add the rule engine that evaluates cart JSON (subtotal, category, segment), stack groups with a defined order of application, 15 minute reservation holds that payment failure releases, and 1M-code bulk generation in 10K-row batches.",
      arch75:
        "Go to staff depth with Redis failover and the PostgreSQL conditional update as the hard stop, hot viral code handling with a local cache, reconciliation of counters, and abuse detection for leaked codes and multi-account farming.",
    },
    preamble: {
      prompt:
        "Design a coupon and discount engine that validates promo codes at checkout, enforces stacking rules and usage limits, and supports bulk campaign code generation for about 100K active coupons and 10M redemptions per day.",
      clarifyingQuestions: [
        {
          question: "Does validate only preview the discount, or does it also reserve a redemption?",
          why: "A preview runs on every cart edit (~5K per second at peak) and can read slightly stale data. Only apply at checkout needs atomic reservation, which keeps the write path near 580 per second and lets validate stay cacheable.",
        },
        {
          question: "Can several coupons combine on one order, and in what order are they applied?",
          why: "Stack groups decide which combinations are legal, and the order changes the total ($100 with 25% off then $10 off is $65, but $10 off then 25% off is $67.50), so the policy must be explicit.",
        },
        {
          question: "Are limits global, per user, or both, and what happens when two users take the last slot at once?",
          why: "Both need an atomic check. A plain read followed by a write lets every concurrent user pass, so we use a Redis Lua script as the fast gate and a PostgreSQL conditional update as the final guard.",
        },
        {
          question: "Is a campaign one shared code or up to 1M unique single-use codes?",
          why: "Shared codes hit one hot counter. Unique codes spread the load across a coupon_codes table, where each code needs only a single-row atomic update, but the codes must be hard to guess.",
        },
      ],
      inScope: [
        "Eligibility rule engine over cart JSON (subtotal, category, user segment, first purchase, SKU exclusions)",
        "Stacking policy with stack groups and a fixed order of application",
        "Atomic global and per-user redemption limits with reserve and release",
        "Bulk generation of up to 1M unique codes per campaign",
        "Auto-apply promotions that need no code",
        "Validate, apply and release APIs, plus abuse controls",
      ],
      outOfScope: [
        "Payment capture and settlement, which belong to the Payment Gateway",
        "Full product catalog management",
        "Machine-learning fraud models beyond velocity and fingerprint rules",
        "Personalized offer recommendation",
      ],
      assumptions: [
        "100K active coupon definitions, about 10M redemptions per day (~116/s average, ~580/s at an assumed 5x peak)",
        "About 10 validations per redemption, so ~5K validations per second at an assumed 4x peak",
        "Validate p99 under 50 ms (usually under 10 ms on a cache hit) and availability 99.95%",
        "PostgreSQL is the source of truth, Redis holds definitions and counters, and apply is idempotent per order_id",
      ],
    },
    probes: [
      {
        question: "Why split validate from apply, and what happens to checkout if the coupon service is down?",
        answer:
          "Validate is read-only and runs on every cart change, about 5K per second at peak, so it reads a cached definition, evaluates the cart and returns a discount with no side effects. Apply runs once at checkout (~580 per second at peak) and reserves the redemption atomically. Splitting them keeps the hot path cheap and cacheable. If validate fails, the cart shows no discount but checkout continues, because blocking an order is worse than a missing coupon. If apply fails, the order proceeds without the coupon after a clear message, so a coupon outage costs margin for a few minutes and does not block revenue. That is why the target is 99.95% and not 99.99%.",
        level: "senior",
      },
      {
        question: "How does the rule engine evaluate eligibility, and in what order?",
        answer:
          "Rules are JSONB conditions on the coupon (min cart value, eligible categories, user segments, first purchase only, excluded SKUs), cached in Redis for 3600 seconds and deleted on every edit. The engine checks the cheap and stateless rules first: active flag, valid_from and valid_to, then cart conditions, then the Redis counters read-only. Only then does it compute the discount, for example min(subtotal x 25%, cap), so a $150 cart with SUMMER25 and a $50 cap gives $37.50. Segment and first-purchase data come from a user segment service, with a short timeout that fails to no discount. Ordering by cost keeps the 50 ms budget, and an unknown rule type rejects the coupon instead of ignoring it.",
        level: "senior",
      },
      {
        question: "How do stacking rules work, and in which order do you apply two coupons?",
        answer:
          "Every coupon has stackable and a stack_group such as percentage, fixed or shipping, and the rule is at most one coupon per group. SUMMER25 (percentage) with FREESHIP (shipping) is allowed and SUMMER25 with FALL20 is rejected. Exclusive coupons reject any other discount. For different groups apply percentage first, then fixed, because on $100 a 25% coupon followed by $10 off gives $65 while the reverse gives $67.50, and the first is better for the customer. Each coupon's cap applies to its own calculation, and the invariant is that the total discount never exceeds the subtotal. Marketing needs this per-group model because a simple best-single-coupon rule cannot combine a site-wide promotion with a free shipping code.",
        level: "senior",
      },
      {
        question: "1,500 shoppers try to redeem a coupon that has 1,000 uses left. How do you stop over-redemption?",
        answer:
          "A read then write lets every racer see 999 and win, so the check must be atomic. A Lua script in Redis does it in one step: it returns early if a hold already exists for this order_id, increments coupon_usage and rolls back with DECR if the count exceeds the limit, then increments the per-user key against max_uses_per_user, and finally sets a hold key with a 900 second TTL. Redis runs scripts single-threaded, so there is no interleaving, and the keys share a hash tag so they sit in one cluster slot. The winners then run a PostgreSQL transaction that inserts the reservation row (a duplicate order is a no-op) and runs UPDATE coupons SET current_uses = current_uses + 1 WHERE current_uses < max_uses_total. The gate in Redis shields PostgreSQL from the 500 losers, and the UPDATE with a CHECK constraint is the hard stop.",
        level: "senior",
      },
      {
        question: "Payment fails, or the shopper abandons checkout, after a redemption slot was reserved. What releases it?",
        answer:
          "Apply creates a reservation with status reserved, a hold key with a 15 minute TTL, and a count in both Redis and PostgreSQL. A payment failure calls release, which marks the row reversed, runs DECR on the counters and deletes the hold, and a retry of release is a no-op because the row is already reversed. If the process dies before release is called, a sweeper finds reserved rows older than 15 minutes with no paid order and reverses them. Payment success flips the row to redeemed. The trade-off is that a limited coupon can look exhausted for up to 15 minutes while holds are open, and for a flash sale that is worth it to avoid honoring more than the limit.",
        level: "senior",
      },
      {
        question: "Redis fails over and loses recent counter increments. How do you avoid over-redemption anyway?",
        answer:
          "Redis replication is asynchronous, so a failover can lose the last few increments and the counter then reads low. The PostgreSQL conditional update is the hard stop, because it rejects the apply when current_uses has reached max_uses_total, so a stale low Redis counter can at worst send a few extra requests to PostgreSQL, which rejects them. An hourly job recomputes each limited coupon's counter from PostgreSQL and overwrites Redis, and pages when a counter is off by more than 0.1% of its limit. If Redis is entirely down, apply uses only the PostgreSQL update, which for one very hot coupon serializes on one row, and we accept lower throughput over wrong counts. Coupons with no max_uses_total skip counters entirely.",
        level: "staff",
      },
      {
        question: "How do you generate and validate 1M unique codes for a campaign?",
        answer:
          "The admin call returns 202 with a batch_id. A worker generates codes as prefix plus 8 random characters from a 32-letter alphabet without look-alike characters (32^8 is about 1.1 trillion), and inserts them in 10K-row batches into coupon_codes with ON CONFLICT DO NOTHING, then tops up any collisions. It records the last finished batch so a crash resumes at the next one. 1M rows is about 50 MB. Because only 1 in about 1.1 million random guesses is valid, guessing is slow, and per-session attempt limits make it impractical. Each code redeems with UPDATE coupon_codes SET redeemed_by = ? WHERE code = ? AND redeemed_by IS NULL, a single-row atomic update with no hot counter. Throttle the worker so inserts do not slow checkout.",
        level: "staff",
      },
      {
        question: "A viral code gets 50K validations per second. What breaks and how do you contain it?",
        answer:
          "Validate is read-only, so the load is on one Redis key holding the definition, which is a large share of what one Redis node can serve and leaves little headroom for the other keys on it. The first fix is a 5 second in-process cache of hot definitions in each coupon service pod, so most reads never leave the pod, and a stale definition lasts at most 5 seconds after an edit. Second, move the hot key to a dedicated shard and rate limit validate per IP. The counter is a smaller problem because only apply touches it, at a few hundred per second, and shared codes with unlimited uses skip it entirely. If one coupon's apply rate is still too high, split its counter into N sub-counters that each hold a share of the limit. The trade-off is that the last few uses may be stranded in a different sub-counter.",
        level: "staff",
      },
      {
        question: "What breaks first at 10x traffic?",
        answer:
          "The PostgreSQL write path breaks first. At 100M redemptions per day (~1.2K per second on average and ~5.8K at the assumed 5x peak) each apply does a conditional UPDATE on coupons plus a redemption insert, and a single hot coupon row cannot absorb that serially. Redemption rows reach about 15 GB per day. Fixes are monthly partitioning of coupon_redemptions, sub-counters for hot limited coupons, batching analytics, and sharding by coupon_id or campaign_id so one primary does not own all writes. Validate scales horizontally because it is cacheable. Redis memory for per-user keys also grows toward 300 GB, so per-user limits move to a PostgreSQL index for low-traffic coupons.",
        level: "senior",
      },
      {
        question: "How do you detect and contain coupon abuse?",
        answer:
          "Per-user limits and an account age check (for example over 24 hours) stop the simplest farming. Device fingerprint, IP subnet and payment token correlation catch multi-account first-purchase abuse. A code posted on an aggregator site shows up as an unusual redemption rate, so for a non-public code, more than 1,000 unique users within an hour disables it and alerts marketing, while honoring orders already committed. Guessing bots are slowed by CAPTCHA after 5 invalid attempts per session per minute and a block of 15 minutes above 10 invalid attempts per minute from one IP. High return rates, above 30% for a campaign, flag post-coupon return abuse. Unique per-user codes are the strongest control, at the cost of a delivery campaign. Each rule risks false positives, so actions are reversible.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Simple percentage and fixed coupons",
        description:
          "A PostgreSQL coupons table, a synchronous validate endpoint, and apply inside the order transaction with a conditional usage update.",
        components: ["PostgreSQL coupons and redemptions", "Validate API", "Checkout integration"],
        trigger: "Marketing needs stacking, segments and bulk codes",
      },
      {
        phase: "Phase 2: Rules engine and Redis usage limits",
        description:
          "JSONB eligibility rules, the Redis Lua reservation with holds, a definition cache, auto-apply promotions and the bulk generation worker.",
        components: ["Rule engine", "Redis Lua counters and holds", "Bulk generation worker", "Cache invalidation on coupon update", "Hold sweeper"],
        trigger: "An over-redemption incident, or validate p99 above 50 ms at 5K per second",
      },
      {
        phase: "Phase 3: Campaign analytics and abuse prevention",
        description:
          "Kafka events feed ClickHouse analytics and fraud rules. Validate reads from regional replicas, and apply routes to the primary region for each campaign.",
        components: ["Redemption event stream", "Abuse velocity checks", "Read replicas for validate", "Hourly reconciliation job"],
        trigger: "Counter drift between Redis and PostgreSQL, or a promo abuse ring",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Validate p99 latency",
          target: "< 50ms",
          rationale: "Validate runs on every cart change at about 5K per second, so a slow call slows the cart page.",
        },
        {
          metric: "Apply correctness",
          target: "Zero over-redemption",
          rationale: "At 10M redemptions per day, an exceeded limit is direct financial loss, so PostgreSQL enforces the limit as a hard stop.",
        },
        {
          metric: "Availability",
          target: "99.95%",
          rationale: "Checkout continues without a discount if the coupon service is unavailable, so it can be below the 99.99% of the order path.",
        },
        {
          metric: "Definition cache hit ratio",
          target: "> 95%",
          rationale: "100K definitions fit in about 100 MB, and most traffic hits a small set of campaigns.",
        },
        {
          metric: "Counter drift",
          target: "Under 0.1% of a coupon's limit",
          rationale: "The hourly reconciliation rewrites Redis from PostgreSQL, so larger drift means a bug.",
        },
      ],
      incidents: [
        {
          scenario: "Coupon over-redemption (limit exceeded)",
          detection: "current_uses exceeds max_uses_total in the reconciliation job, or customer complaints",
          mitigation: "Disable the coupon, honor committed orders, review the Redis and PostgreSQL race, and confirm the CHECK constraint and conditional UPDATE are in place.",
        },
        {
          scenario: "Redis counter drift from PostgreSQL",
          detection: "Hourly reconciliation shows a difference above 0.1% of a coupon's limit",
          mitigation: "Rebuild the counters from PostgreSQL, audit holds that were never released, and check recent Redis failovers.",
        },
        {
          scenario: "Viral coupon melts checkout",
          detection: "One coupon is more than 50% of validate traffic, or p99 exceeds 200 ms",
          mitigation: "Warm the local cache, move the key to a dedicated Redis shard, and rate limit validate per IP.",
        },
      ],
      costDrivers: [
        "Redis memory for about 100 MB of definitions plus ~30 GB of per-user keys",
        "PostgreSQL redemption growth of about 1.5 GB per day",
        "Bulk generation batches for 1M-code campaigns",
      ],
      multiRegion:
        "Coupon definitions replicate read-only to every region, and validate reads a local Redis replica. Apply routes to one primary region per campaign (shard by campaign_id) so limits stay atomic. Cross-region apply adds latency, which is acceptable because it runs once per order.",
    },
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
          <p>Start by clarifying which coupon types and stacking policies are in scope. Confirm the total and per-customer usage limits, because financial loss from over-redemption is the failure mode interviewers probe most.</p>
          <ul>
            <li><strong>Create coupons</strong>: Percentage off, fixed amount, BOGO, free shipping, tiered discounts</li>
            <li><strong>Apply coupons</strong>: Validate and apply coupon code at checkout</li>
            <li><strong>Auto-apply promotions</strong>: Automatic discounts (site-wide sales, category discounts) without code</li>
            <li><strong>Stacking rules</strong>: Define which coupons can combine (stackable vs exclusive)</li>
            <li><strong>Eligibility rules</strong>: Target by user segment, purchase history, cart value, product category, first-time buyer</li>
            <li><strong>Usage limits</strong>: Per-coupon limit (for example 10,000 total), per-user limit (1 per customer), time-bound</li>
            <li><strong>Coupon generation</strong>: Bulk generate unique single-use codes for campaigns, up to 1M per campaign</li>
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
          <p>Interviewers focus on checkout-path latency and atomic usage counters. Because validation sits on the cart and checkout path, mention atomic Redis operations with Lua scripting before the interviewer raises race conditions.</p>
          <ul>
            <li><strong>Low Latency</strong>: Validate p99 under 50 ms (usually under 10 ms on a cache hit), because it sits on the cart and checkout path</li>
            <li><strong>Strong Consistency</strong>: Usage counts must be accurate, so there is no over-redemption</li>
            <li><strong>Scale</strong>: 100K active coupons, 10M redemptions per day, about 5K validations per second at peak</li>
            <li><strong>Availability</strong>: 99.95%. If the coupon service is down, checkout continues without a discount instead of blocking the order</li>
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
          <p>Run this math before you size the cache. Active coupons set the size of the definition cache, redemptions per day set the apply rate and the per-user key count, and validations per redemption set the read traffic.</p>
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
            <p className="text-sm text-muted">In the interview: decouple validation (read-only and low-latency) from redemption (an atomic write), so shoppers get instant feedback before they confirm the purchase.</p>
          </div>

          <p>
            Validation runs on the cart and checkout path. It looks up the definition, evaluates cart eligibility and reads the usage counters within a p99 of 50 milliseconds. Apply reserves the redemption atomically in Redis and commits it in PostgreSQL, while analytics, fraud rules and bulk code generation run asynchronously. For related transactional checkout patterns, see the <Link prefetch={false} href="/system-design/problems/67-shopping-cart-system" className="content-internal-link">Shopping Cart System</Link> and the <Link prefetch={false} href="/system-design/problems/68-flash-sale-system" className="content-internal-link">Flash Sale System</Link>. For distributed atomicity guarantees, see <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link>.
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
              Coupons need flexible eligibility rules evaluated against the live cart. Because validation runs on every cart update, the engine reads cached rule JSON, checks the validity window, reads the usage counters without changing them, and then evaluates line-item constraints.
            </p>
            <p>Example coupon definition:</p>
            <CodeBlock language="json" code={`{
  "coupon_id": "SUMMER25",
  "type": "percentage",
  "value": 25,
  "conditions": {
    "min_cart_value": 100.00,
    "eligible_categories": ["electronics", "clothing"],
    "eligible_user_segments": ["premium_members"],
    "first_purchase_only": false,
    "excluded_skus": ["SKU-GIFT-CARD"]
  },
  "discount_cap": 50.00,
  "max_uses_total": 10000,
  "max_uses_per_user": 1,
  "valid_from": "2026-03-01",
  "valid_to": "2026-03-31",
  "stackable": false
}`} />
            <p>Validation is read-only, so nothing is reserved.</p>
            <FlowList items={[
              { title: "Look up the coupon.", children: "Read the local cache, then Redis, then PostgreSQL." },
              { title: "Check the validity period.", children: <>Require <code>valid_from &lt;= NOW &lt;= valid_to</code>.</> },
              { title: "Read total usage.", children: <>Run Redis <code>GET coupon_usage:{"{coupon_id}"}</code> and reject if already at <code>max_uses_total</code>.</> },
              { title: "Read per-user usage.", children: <>Run Redis <code>GET user_coupon:{"{coupon_id}"}:{"{user_id}"}</code>.</> },
              { title: "Evaluate conditions against the cart.", children: "Apply the definition's cart and user conditions." },
              { title: "Calculate and return the discount if all checks pass.", children: "The reservation happens only in apply, with the Lua script below." },
            ]} />
            <FormulaList items={[
              { label: "Percentage", formula: String.raw`\mathrm{discount} = \min(\mathrm{cart\_subtotal} \times \mathrm{value}/100,\ \mathrm{discount\_cap})` },
              { label: "Fixed", formula: String.raw`\mathrm{discount} = \min(\mathrm{value},\ \mathrm{cart\_subtotal})` },
              { label: "BOGO", formula: String.raw`\mathrm{discount} = \mathrm{price\ of\ cheapest\ qualifying\ item}` },
              { label: "Tiered", formula: String.raw`\$100 \rightarrow \$10\ \mathrm{off};\quad \$200 \rightarrow \$30\ \mathrm{off}`, note: "The highest tier reached applies" },
              { label: "Free shipping", formula: String.raw`\mathrm{discount} = \mathrm{shipping\_cost}` },
            ]} />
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
              Stacking policies balance promotional appeal against margin protection. The engine uses stack groups and an exclusivity flag to decide whether several discounts may combine on one order.
            </p>
            <p>Consider a user applying two coupons: <code>&quot;SUMMER25&quot;</code> (25% off) + <code>&quot;FREESHIP&quot;</code> (free shipping).</p>
            <FlowList ordered={false} items={[
              { title: "No stacking.", children: "Only one coupon per order (simplest to reason about)." },
              { title: "Category stacking.", children: "One coupon per category (percentage + shipping OK)." },
              { title: "Full stacking.", children: "Any coupons can combine (rare, complex)." },
            ]} />
            <p>Each coupon has <code>stackable = true/false</code> and <code>stack_group = &quot;percentage&quot; | &quot;shipping&quot; | &quot;fixed&quot;</code>. The rule is at most one coupon per <code>stack_group</code>. Thus <code>&quot;SUMMER25&quot;</code> (percentage) + <code>&quot;FREESHIP&quot;</code> (shipping) is OK, while <code>&quot;SUMMER25&quot;</code> + <code>&quot;FALL20&quot;</code> (both percentage) is REJECTED.</p>
            <p>Application order matters:</p>
            <FormulaList items={[
              { label: "Option A: percentage THEN fixed", formula: String.raw`\$100 - 25\% = \$75;\quad \$75 - \$10 = \$65` },
              { label: "Option B: fixed THEN percentage", formula: String.raw`\$100 - \$10 = \$90;\quad \$90 - 25\% = \$67.50` },
            ]} />
            <p>The standard is percentage first, then fixed, which is also the better order for the customer. Each coupon&apos;s <code>discount_cap</code> applies to its own step, and total discount never exceeds the subtotal.</p>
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
              During a flash promotion hundreds of shoppers try to take the last few redemption slots at the same moment. A Redis Lua script runs as one atomic step, so the counter checks, the increments and the rollback cannot interleave. PostgreSQL then confirms each winner with a conditional update.
            </p>
            <CodeBlock language="lua" code={`-- Coupon FLASH50 has max_uses_total = 1000 and max_uses_per_user = 1. 1,500 users try at once.
-- Without atomicity, 1,500 users all read count=999, all increment, and all succeed.
-- KEYS[1] = coupon_usage:{FLASH50}   KEYS[2] = user_coupon:{FLASH50}:u123   KEYS[3] = hold:{FLASH50}:order-1
-- ARGV[1] = max_uses_total, ARGV[2] = max_uses_per_user, ARGV[3] = hold TTL in seconds (900)

if redis.call('EXISTS', KEYS[3]) == 1 then return 1 end   -- retry of the same order, already counted

if redis.call('INCR', KEYS[1]) > tonumber(ARGV[1]) then
  redis.call('DECR', KEYS[1])
  return 0                                                -- coupon exhausted
end
if redis.call('INCR', KEYS[2]) > tonumber(ARGV[2]) then
  redis.call('DECR', KEYS[1])
  redis.call('DECR', KEYS[2])
  return 2                                                -- this user already used it
end
redis.call('SET', KEYS[3], 1, 'EX', ARGV[3])
return 1                                                  -- reserved

-- After a reservation, apply runs a PostgreSQL transaction (insert first, so a retry after the hold expired cannot count twice):
--   INSERT INTO coupon_redemptions (..., status) VALUES (..., 'reserved') ON CONFLICT (order_id, coupon_id) DO NOTHING
--   if 0 rows were inserted, the order was already counted, so stop and return the existing redemption
--   UPDATE coupons SET current_uses = current_uses + 1 WHERE coupon_id = ? AND current_uses < max_uses_total
--   if 0 rows were updated, the limit is reached, so roll back the transaction and release the Redis reservation
-- If payment fails, release marks the row reversed, runs DECR on both counters and deletes the hold.
-- If the process dies, the hold expires after 15 minutes and a sweeper reverses the stale row.`} />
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
              Auto-apply promotions run when the cart page loads, so shoppers do not need to enter a code. The engine picks the best combination of site-wide, category and order-tier offers without slowing the page.
            </p>
            <p>Examples include a site-wide <strong>&quot;10% off everything this weekend&quot;</strong>, category-level <strong>&quot;Free shipping on electronics&quot;</strong>, and cart-value <strong>&quot;$15 off orders over $100&quot;</strong>. These promotions apply automatically without user code entry.</p>
            <FlowList items={[
              { title: "Load active promotions on cart page load / checkout initiation.", children: <>Fetch the list of auto-apply coupon definitions from Redis at <code>auto_promos:{"{current_date}"}</code>, with TTL 300 (refreshed from PostgreSQL).</> },
              { title: "Evaluate each promotion against the current cart.", children: <>For each promo in <code>auto_promos</code>, if <code>evaluate_conditions(promo.conditions, cart, user)</code> succeeds, append it to <code>applicable_promos</code>.</> },
              { title: "Apply the BEST applicable promotion, or stack if policy allows.", children: <>Sort by <code>discount_amount DESC</code> and pick the highest, or apply all stackable auto-promos.</> },
              { title: "Show the result on the cart page.", children: <>&quot;Promotion applied: $15 off orders over $100&quot;</> },
            ]} />
            <p>For an auto-promo plus a manual coupon, the policy options are: (a) the manual coupon replaces the auto-promo, (b) both stack (more customer-friendly), or (c) apply whichever gives the bigger discount (best of both). The standard is option (c), which picks the larger discount for the shopper. Auto-promos with usage limits go through the same reserve and release path as coupon codes.</p>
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
              The platform exposes REST endpoints to validate a coupon against the cart, apply it at checkout (which reserves the redemption), release it if payment fails, and start bulk code generation.
            </p>
            <CodeBlock language="http" code={couponApis} />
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
              PostgreSQL stores coupon definitions (one row per rule set, about 100K active), the unique codes generated for campaigns, and one redemption row per order and coupon. The UNIQUE constraint on order and coupon makes apply idempotent.
            </p>
            <CodeBlock language="sql" code={pgCoupons} />
          </section>
          <section>
            <h3>Redis: High-Velocity Caching and Atomic Counters</h3>
            <p>
              Redis caches coupon definitions so validate skips the database, and it holds the atomic usage counters, per-user counters and per-order holds.
            </p>
            <ContentTable
              headers={["Key", "Value and retention"]}
              rows={[
                { key: "coupon:{code}", value: "JSON (coupon definition), TTL 3600, deleted on any coupon update" },
                { key: "coupon_usage:{coupon_id}", value: "INT reserved plus redeemed count (atomic, only for coupons with max_uses_total)" },
                { key: "user_coupon:{coupon_id}:{user_id}", value: "INT uses by this user, kept until valid_to plus a margin (no 24 hour TTL)" },
                { key: "hold:{coupon_id}:{order_id}", value: '"1", TTL 900 (15 minutes), marks one reservation so a retry does not count twice' },
              ]}
            />
            <p>The braces are a Redis Cluster hash tag. Keys that share the same <code>{"{coupon_id}"}</code> land in one slot, which lets one Lua script touch the counter, the per-user key and the hold atomically.</p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
            <p>The synchronous validate and apply path uses Redis and PostgreSQL, with p99 under 50 ms and usually under 10 ms on a cache hit. Publishing is fire-and-forget after commit. Analytics can be rebuilt from <code>coupon_redemptions</code> if events are lost.</p>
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
                  <li>Atomic reservation via a Redis Lua script, backed by a PostgreSQL conditional update (5 min)</li>
                  <li>Stacking rules: which coupons combine vs exclusive (5 min)</li>
                  <li>Per-user unique codes for targeted campaigns (4 min)</li>
                </ul>
              </li>
              <li>Separate validation (read-only and fast) from redemption (atomic write), because shoppers need instant feedback before they commit to checkout.</li>
              <li>Walk through the rule engine: eligibility checks (min cart, category, user segment, expiry, usage limits) evaluated in deterministic order.</li>
              <li>Explain atomic redemption: a Redis Lua script reserves a slot only while the count is below the max, and a PostgreSQL conditional update confirms it.</li>
              <li>Cover stacking rules: which coupons combine, which are mutually exclusive, and why percentage discounts apply before fixed ones.</li>
              <li>Mention per-user unique codes for targeted campaigns, which prevent a viral leak across coupon aggregator sites.</li>
              <li>Discuss abuse detection: velocity limits on invalid attempts, device fingerprints for multi-account farming, and auto-disable when a code leaks.</li>
              <li>Highlight the common pitfall of validating a coupon only when it is added to the cart. Apply must check expiry and limits again at checkout, and a reservation made before expiry stays valid for its 15 minute hold.</li>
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
              A shared code spreads quickly but leaks easily, while a unique code is safe but needs a delivery channel and 1M rows per campaign.
            </p>
            <p><strong>Universal</strong>: <code>&quot;SAVE20&quot;</code> is usable by any shopper, which spreads fast but is hard to control.</p>
            <p><strong>Unique per-user</strong>: <code>&quot;USR-A3F7K2&quot;</code> is generated for one recipient, so a leak exposes only that one code.</p>
            <ul>
              <li><strong>Generation</strong>: prefix + cryptographically random characters from an alphabet without look-alike characters.</li>
              <li><strong>Storage</strong>: <code>coupon_codes</code> row with <code>assigned_user_id</code>. <strong>Validation</strong>: the request must come from the assigned user.</li>
            </ul>
            <p><strong>Campaign deployment</strong>: generate unique single-use codes (for example 100K for an email list, up to 1M per campaign) and send them by email or SMS, which defeats aggregator sites and browser extensions.</p>
          </section>
          <section>
            <h3>Coupon Abuse Detection</h3>
            <p>
              Watching for multi-account creation, unusual redemption velocity and heavy returns protects the promotional budget from automated abuse.
            </p>
            <ContentTable
              headers={["Abuse pattern", "Detection", "Action"]}
              rows={[
                { pattern: "Code sharing on social media and coupon aggregation sites", detection: "For a non-public code, more than 1000 unique users redeem it within 1 hour", action: "Automatically disable the coupon, honor committed orders, and alert the marketing operations team" },
                { pattern: "Multi-account abuse: the same person registers multiple accounts to redeem a first-purchase coupon repeatedly", detection: "Correlate device fingerprints, IP subnets, and payment tokens across accounts", action: "Flag coordinated accounts and revoke applied discount benefits" },
                { pattern: "Automated redemption bots: scripts guess variations of promotional codes", detection: "More than 5 invalid attempts per minute in one session, or more than 10 per minute from one IP", action: "CAPTCHA after 5 invalid attempts per session, and block the IP for 15 minutes above 10 per minute" },
                { pattern: "Post-coupon returns: purchasing items with large discounts followed by returning items for full-value store credit", detection: "Track return rates per coupon and flag campaigns with return rates exceeding 30%", action: "—" },
              ]}
            />
          </section>
          <section>
            <h3>Coupon Analytics</h3>
            <p>
              Redemption events in ClickHouse measure incremental revenue, customer acquisition cost and the lift in average order value.
            </p>
            <p>Key metrics per coupon (ClickHouse queries):</p>
            <FormulaList items={[
              { label: "Redemption rate", formula: String.raw`\mathrm{redemption\ rate} = \mathrm{redemptions} / \mathrm{unique\_views\_of\_coupon\_field}` },
              { label: "Revenue impact", formula: String.raw`\mathrm{revenue\ impact} = \mathrm{total\_order\_value\_with\_coupon} - \mathrm{total\_discount\_given}` },
              { label: "Incremental revenue", formula: String.raw`\mathrm{incremental\ revenue} = \mathrm{orders\_with\_coupon} - \mathrm{estimated\_orders\_without\_coupon}` },
              { label: "Average order value", formula: String.raw`\mathrm{AOV\ with\ coupon}\ \mathrm{versus}\ \mathrm{AOV\ without\ coupon}` },
              { label: "Customer acquisition cost (for first-purchase coupons)", formula: String.raw`\mathrm{CAC} = \mathrm{total\_discount} / \mathrm{new\_customers\_acquired}` },
            ]} />
          </section>
        </div>
      ),
    },
  ],
};
