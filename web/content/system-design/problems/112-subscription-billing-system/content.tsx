import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, subscriptionStateMachineAscii, dunningFlowAscii } from "./ascii";

const capacityRows = [
  { metric: "Active subscriptions", calculation: "Given", value: "50M" },
  { metric: "Billing cycles / day", calculation: "50M subs ÷ 30-day avg cycle", value: "~1.7M renewals/day" },
  { metric: "Peak billing TPS", calculation: "Given (midnight UTC batch + proration spikes)", value: "5K invoices/sec" },
  { metric: "Plans in catalog", calculation: "Given", value: "10K (across all merchants)" },
  { metric: "Invoice line items / invoice", calculation: "Given (avg)", value: "3 (base + proration + tax)" },
  { metric: "Invoice storage / day", calculation: "1.7M × 2 KB", value: "~3.4 GB/day" },
  { metric: "Webhook events / day", calculation: "1.7M renewals × 3 events each", value: "~5M/day" },
  { metric: "Dunning retries / day", calculation: "~3% failure rate × 3 retries", value: "~150K retry attempts" },
];

const ftRows = [
  { concern: "Double billing on scheduler retry", solution: "Idempotency key per (subscription_id, billing_period_start) — concept #34. Invoice CAS via event-sourced append (#19)" },
  { concern: "Payment succeeds but invoice not marked paid", solution: "Webhook from #24 Payment Gateway is source of truth. Reconciliation job matches payment_id ↔ invoice_id every 15 min" },
  { concern: "Proration race during plan change", solution: "Lock subscription row FOR UPDATE. Compute proration from event log snapshot at change timestamp. Single atomic invoice draft" },
  { concern: "Billing scheduler crash mid-batch", solution: "Cursor-based batch with checkpoint table. Resume from last processed subscription_id. Idempotent invoice generation" },
  { concern: "Webhook delivery failure to merchant", solution: "Kafka outbox → retry with exponential backoff (1s → 24h). Merchants poll GET /invoices/{id} as fallback" },
  { concern: "Timezone edge cases (month-end billing)", solution: "Store billing_anchor in UTC. Use calendar-aware library (e.g., anchor day 31 → bill on last day of shorter months)" },
];

const kafkaEventDesign = `Topic: subscription-events
  Partitions: 64 (partition by subscription_id — lifecycle events ordered per sub)
  Retention: 7 years (financial audit)
  Events: subscription.created, plan.changed, trial.ended, canceled
  Consumers: webhook delivery, analytics, entitlement sync

Topic: invoice-events
  Partitions: 32 (partition by merchant_id)
  Events: invoice.created, invoice.finalized, invoice.paid, invoice.payment_failed
  Consumers: dunning manager, merchant dashboard indexer, accounting export

Topic: billing-jobs
  Partitions: 16 (partition by date shard)
  Producers: Billing Scheduler (daily renewal batch)
  Consumers: Invoice Generator workers (horizontally scaled)

Idempotency: (subscription_id, billing_period_start) dedup on invoice creation
Event store: append-only subscription_events table (#19 Event Sourcing pattern)`;

const prorationExample = `Customer on Pro ($30/mo), upgrades to Enterprise ($100/mo) on Day 15 of 30:

Unused Pro credit:  $30 × (15/30) = $15.00 credit
Enterprise prorated: $100 × (15/30) = $50.00 charge
Net invoice line items:
  - Credit:  -$15.00  (unused Pro)
  - Charge:  +$50.00  (Enterprise remainder)
  - Total:   +$35.00  due immediately

Implementation:
  1. Snapshot current plan + period_start/end from subscription state
  2. Compute daily rate = plan_amount / days_in_period
  3. Credit unused days on old plan, charge remaining days on new plan
  4. Generate invoice with line-item breakdown (transparency for disputes)`;

const commonApiErrors = buildApiErrors(["payment"], []);

export const content: ProblemContent = {
  slug: "112-subscription-billing-system",
  stars: 4,
  category: "fintech-payments",
  difficulty: "hard",
  companies: ["Stripe", "Chargebee", "Recurly", "Paddle", "Zuora"],
  apiErrorDomains: ["payment"],
  relatedConcepts: [
    "34-idempotency-and-exactly-once-effects",
    "19-event-sourcing-and-cqrs",
    "11-distributed-transactions-2pc-vs-saga",
    "07-cap-theorem-and-consistency-models",
    "32-api-contract-and-integration-design",
  ],
  seniorDepth: {
    slug: "112-subscription-billing-system",
    targetLevel: "senior",
    sheetGuidance: {
      arch25:
        "Plans → subscriptions → recurring invoices. Delegate card charges to #24 Payment Gateway. Idempotency on every billing action.",
      arch50:
        "Add proration on plan changes, dunning retry schedule, webhook delivery, and event-sourced subscription state (#19).",
      arch75:
        "Staff: metered billing, multi-currency tax (Stripe Tax), revenue recognition schedules, and exactly-once billing at 5K TPS peak.",
    },
    preamble: {
      prompt:
        "Design a Stripe-style subscription billing platform for 50M active subscriptions, 1.7M daily renewals, 5K peak invoice TPS. Support plans, trials, proration, dunning, and merchant webhooks. Integrate with an external payment gateway for card charges.",
      clarifyingQuestions: [
        {
          question: "One-time payments vs recurring — do we build payment processing?",
          why: "Recurring billing orchestrates charges but delegates card network calls to #24 Payment Gateway. We own subscription state, invoicing, and retry logic.",
        },
        {
          question: "What billing models: flat-rate, tiered, metered, or seat-based?",
          why: "Flat-rate is simplest (fixed price per period). Metered adds usage aggregation pipeline. Seat-based requires mid-cycle quantity changes and proration.",
        },
        {
          question: "How do plan changes mid-cycle work?",
          why: "Proration is the hardest billing logic — credit unused time on old plan, charge remainder on new plan. Interviewers probe the math and race conditions.",
        },
        {
          question: "What happens when a renewal payment fails?",
          why: "Dunning (smart retry + customer communication) determines churn vs recovery. Stripe recovers ~40% of failed payments with optimized retry timing.",
        },
      ],
      inScope: [
        "Plan and price catalog management",
        "Subscription lifecycle (create, upgrade, downgrade, cancel, pause)",
        "Invoice generation with proration and tax line items",
        "Billing scheduler for recurring renewals",
        "Dunning and payment retry logic",
        "Webhook delivery to merchants",
        "Integration with external payment gateway (#24)",
      ],
      outOfScope: [
        "Building a payment processor / PSP integration layer (see #24)",
        "Tax calculation engine internals (integrate Stripe Tax / Avalara)",
        "Revenue recognition / ASC 606 accounting (mention as downstream)",
        "Merchant onboarding and KYC",
      ],
      assumptions: [
        "50M active subscriptions, ~1.7M renewals/day, 5K peak invoice TPS",
        "Payment processing delegated to #24 Payment Gateway (one-time charge API per invoice)",
        "99.99% availability for subscription API; billing batch can tolerate 1h delay",
        "USD primary; multi-currency via payment gateway FX",
      ],
    },
    probes: [
      {
        question: "How does subscription billing differ from one-time payments in #24?",
        answer:
          "One-time (#24): single PaymentIntent, authorize→capture, done. Recurring (#112): long-lived Subscription entity with billing periods. Each period generates an Invoice → calls #24 to charge → updates subscription state. Failures trigger dunning, not immediate hard failure. State spans months/years, not seconds. Idempotency key is per billing period, not per HTTP request alone.",
        level: "senior",
      },
      {
        question: "Walk through proration when a customer upgrades mid-cycle.",
        answer:
          prorationExample,
        level: "senior",
      },
      {
        question: "How do you prevent double-billing when the scheduler retries?",
        answer:
          "Idempotency at two layers: (1) Billing scheduler assigns idempotency_key = hash(subscription_id + period_start). Invoice creation checks idempotency_keys table — if exists, skip (see concept #34). (2) Event-sourced subscription log (#19): append InvoiceGenerated event with expected_version CAS. Concurrent writers get conflict → retry with fresh read. Payment charge uses separate idempotency key per invoice_id when calling #24. Three layers: scheduler dedup, invoice dedup, payment dedup.",
        level: "senior",
      },
      {
        question: "Design the dunning flow for failed renewal payments.",
        answer:
          "On payment_failed webhook from #24: transition subscription to PAST_DUE. Dunning manager schedules retries: Day 0 (immediate, soft declines only), Day 3, Day 7, Day 14 (configurable per merchant). Each retry: create new PaymentIntent via #24 with same invoice_id idempotency key. Send escalating emails (payment failed → update card → final notice). After max retries: cancel subscription or downgrade to free tier. Smart retry: use ML/card network data for optimal retry time (Stripe Smart Retries). Never retry hard declines (stolen card).",
        level: "staff",
      },
      {
        question: "How do webhooks keep merchants in sync?",
        answer:
          "Every state change publishes to subscription-events Kafka topic. Webhook Delivery Service consumes, signs payload (HMAC-SHA256), POSTs to merchant callback_url. Events: subscription.created, invoice.paid, invoice.payment_failed, customer.subscription.deleted. Idempotent on (event_id) — store processed event_ids in Redis SET NX, 72h TTL. Retry: exponential backoff 1s→24h. Merchant verifies signature, updates their entitlement DB. Polling fallback: GET /subscriptions/{id} returns current state.",
        level: "senior",
      },
      {
        question: "How do you handle metered/usage-based billing?",
        answer:
          "Usage events ingested via POST /usage_records (idempotent on usage_record_id). Aggregated per billing period in usage_aggregates table (subscription_id, metric_name, period_start → total_quantity). At period end, billing scheduler reads aggregate, applies tiered pricing from plan definition, generates invoice line items. High-volume usage: Flink window aggregation or hourly rollup jobs. Overage charges as separate line item. Reset counters on invoice finalization.",
        level: "staff",
      },
      {
        question: "Why event sourcing (#19) for subscription state?",
        answer:
          "Subscriptions have complex lifecycles with audit requirements. Event log: SubscriptionCreated → TrialStarted → PlanChanged → InvoicePaid → PaymentFailed → Canceled. Current state = fold(events). Benefits: complete audit trail for billing disputes, temporal queries ('what plan was active on March 1?'), safe concurrent updates via stream version CAS, replay for new projections (e.g., MRR dashboard). Invoice amounts are derived from event snapshot, not mutable row updates.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1 — Flat-rate subscriptions, daily cron",
        description:
          "Monolith + PostgreSQL. Single plan tier. Cron job at midnight charges all due subscriptions synchronously via #24. Basic webhook on payment success/failure.",
        components: ["Monolith", "PostgreSQL", "Cron scheduler", "Payment Gateway adapter"],
        trigger: "Plan changes require proration; cron can't handle 5K TPS peak; need dunning",
      },
      {
        phase: "Phase 2 — Proration, dunning, event-sourced state",
        description:
          "Subscription service split. Event-sourced lifecycle (#19). Kafka for invoice/subscription events. Dunning manager with configurable retry schedule. Async billing batch via billing-jobs topic.",
        components: [
          "Subscription service",
          "Invoice service",
          "Event store",
          "Kafka",
          "Dunning manager",
          "Webhook delivery",
        ],
        trigger: "50M subscriptions; need metered billing, multi-currency, revenue recognition",
      },
      {
        phase: "Phase 3 — Enterprise billing platform",
        description:
          "Metered/usage billing with real-time aggregation. Multi-currency with tax engine integration. Revenue recognition schedules. Self-serve plan builder for merchants. Billing analytics (MRR, churn, LTV).",
        components: [
          "Usage aggregation pipeline",
          "Tax engine integration",
          "Revenue recognition",
          "Billing analytics",
          "Multi-currency support",
        ],
        trigger: "Enterprise merchants need custom billing contracts and SOC 2 audit trail",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Subscription API availability",
          target: "99.99%",
          rationale: "Merchants embed checkout — downtime blocks new signups",
        },
        {
          metric: "Invoice generation correctness",
          target: "100%",
          rationale: "Wrong amounts = chargebacks, regulatory issues, merchant churn",
        },
        {
          metric: "Billing batch completion",
          target: "99% within 2 hours of scheduled time",
          rationale: "Merchants expect renewals processed by business hours",
        },
        {
          metric: "Webhook delivery success rate",
          target: "> 99.5% within 5 min",
          rationale: "Merchants rely on webhooks for entitlement provisioning",
        },
      ],
      incidents: [
        {
          scenario: "Billing scheduler double-charges 10K subscriptions",
          detection: "Support tickets spike; idempotency_keys table shows duplicate entries for same period",
          mitigation:
            "Halt scheduler; identify root cause (missing idempotency check on retry path); auto-refund via #24; post-mortem on event-sourced CAS implementation",
        },
        {
          scenario: "Proration bug after plan catalog update",
          detection: "Invoice amounts don't match expected proration; finance team flags discrepancies",
          mitigation:
            "Rollback plan price change; recompute affected invoices from event log; issue credit notes; add integration test for proration edge cases (month-end, leap year)",
        },
        {
          scenario: "Dunning emails not sent — customers unknowingly canceled",
          detection: "Churn rate spike; email delivery metrics drop",
          mitigation:
            "Fix email provider integration; replay dunning events from Kafka; extend grace period for affected subscriptions; proactive outreach",
        },
      ],
      costDrivers: [
        "Payment processing fees (~2-3% of GMV via #24 — largest cost)",
        "PostgreSQL storage for 7-year event log retention",
        "Kafka retention for billing events and webhook replay",
        "Email/SMS for dunning notifications",
      ],
      multiRegion:
        "Active-passive: subscription writes in primary region. Billing scheduler runs in primary only (avoid double-billing). Read replicas for merchant dashboard. Failover: promote standby, replay unprocessed billing-jobs from checkpoint.",
    },
  } as any,
  title: "Design a Subscription Billing System (Stripe-style Recurring Billing)",
  order: 112,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether you orchestrate recurring billing or also build payment processing. Clarify proration on mid-cycle plan changes, dunning on failed renewals, and exactly-once billing per period — that invariant separates billing from a cron job that charges cards.</p>
          <ul>
          <li>
            <strong>Plan catalog</strong>: Merchants define products with recurring prices (monthly, annual),
            tiers, trial periods, and usage-based meters
          </li>
          <li>
            <strong>Subscription management</strong>: Create, upgrade, downgrade, pause, resume, and cancel
            subscriptions with proration on mid-cycle changes
          </li>
          <li>
            <strong>Invoice generation</strong>: Auto-generate invoices at each billing period with line-item
            breakdown (base charge, proration credit/charge, tax, discounts)
          </li>
          <li>
            <strong>Payment collection</strong>: Charge saved payment methods via #24 Payment Gateway on invoice
            finalization
          </li>
          <li>
            <strong>Dunning</strong>: Smart retry schedule for failed payments with escalating customer
            communication
          </li>
          <li>
            <strong>Webhooks</strong>: Notify merchants of subscription lifecycle events (created, renewed,
            payment_failed, canceled)
          </li>
          <li>
            <strong>Customer portal</strong>: Self-service plan changes, payment method updates, invoice history
          </li>
          <li>
            <strong>Trials</strong>: Free trial periods that convert to paid subscriptions automatically
          </li>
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
          <p>Your interviewer will stress-test exactly-once billing per period and auditability. Walk proration math with concrete mid-cycle upgrade numbers when they ask — penny accuracy and an immutable event log (#19) are what separate Stripe-style billing from a simple scheduler.</p>
          <ul>
          <li>
            <strong>Exactly-once billing</strong>: Each subscription is charged at most once per billing period —
            idempotency is non-negotiable
          </li>
          <li>
            <strong>Auditability</strong>: Complete immutable history of every subscription state change and
            invoice amount calculation (#19 Event Sourcing)
          </li>
          <li>
            <strong>High Availability</strong>: 99.99% for subscription API; billing batch tolerates 1h delay
          </li>
          <li>
            <strong>Scalability</strong>: 50M active subscriptions, 5K peak invoice TPS during billing windows
          </li>
          <li>
            <strong>Correctness over speed</strong>: Proration math must be penny-accurate; rounding rules
            documented and tested
          </li>
          <li>
            <strong>PCI compliance</strong>: Never store raw card data — delegate to #24 Payment Gateway
            tokenization
          </li>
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
          <p>Size the billing scheduler before you size the API tier. Daily renewals and peak invoice TPS tell you how many generator workers and idempotency keys you need; webhook volume drives Kafka partition count.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            Billing scheduler shards subscriptions by <code>subscription_id % 64</code> across worker pools.
            Each worker processes ~780K subs/day. At 5K invoices/sec peak, need ~50 invoice generator workers
            with PostgreSQL connection pooling (PgBouncer).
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
          <p>
            Walk your interviewer through orchestration vs delegation first. Subscription billing <strong>orchestrates</strong> recurring charges but <strong>delegates</strong> card network processing to <strong>#24 Payment Gateway</strong> — one charge per invoice, not a standing authorization.
          </p>
          <p>
            Subscription state is event-sourced (#19) for auditability: every plan change, trial end, and payment failure appends to an immutable log. The billing scheduler drives the daily renewal batch; dunning handles failures asynchronously without blocking the next customer&apos;s charge.
          </p>
          <p>
            I draw three lanes: catalog (plans and prices), lifecycle (subscription state machine), and money movement (invoice → #24 charge → webhook back). Proration and idempotency live in the lifecycle lane — that is where interviewers spend most of their time.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">State upfront: &quot;We do not process cards — #24 does. We own subscription state, invoicing, proration, and dunning.&quot; Then walk a mid-cycle upgrade with real dollar math before they ask.</p>
          </div>
          <section>
            <h3>Subscription Lifecycle State Machine</h3>
            <AsciiDiagram diagram={subscriptionStateMachineAscii} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>Next we walk through each box. Plans and prices are the catalog layer; the state machine and proration engine are where billing disputes actually originate.</p>
          <section>
            <p>Immutable products and versioned prices let existing subscribers stay on old rates until they migrate.</p>
            <h3>1. Plan & Price Catalog</h3>
            <ul>
              <li>
                <strong>Product</strong>: Logical offering (e.g., "Pro Plan"). Immutable once subscriptions exist
                on it.
              </li>
              <li>
                <strong>Price</strong>: Recurring amount + interval (month/year) + currency. Versioned — price
                changes create new Price records; existing subscriptions stay on old price until migrated.
              </li>
              <li>
                <strong>Trial</strong>: Optional free period (7/14/30 days). Subscription starts in TRIALING
                state; first invoice generated at trial end.
              </li>
              <li>
                <strong>Metered prices</strong>: Unit amount × aggregated usage quantity per billing period.
              </li>
            </ul>
          </section>

          <section>
            <p>Every state transition appends an event — current state is a fold, not a mutable row update.</p>
            <h3>2. Subscription Lifecycle Manager</h3>
            <p>
              Every state transition appends an event to the subscription event stream (#19). Current state =
              fold(events). Optimistic concurrency via expected_version prevents lost updates during concurrent
              plan changes.
            </p>
            <CodeBlock
              language="text"
              code={`Stream: subscription-sub_abc123
  v1: {type: "SubscriptionCreated", plan: "pro_monthly", customer: "cus_xyz"}
  v2: {type: "TrialStarted", trial_end: "2026-04-01"}
  v3: {type: "TrialEnded", invoice_id: "inv_001"}
  v4: {type: "InvoicePaid", invoice_id: "inv_001", amount: 3000}
  v5: {type: "PlanChanged", old_plan: "pro_monthly", new_plan: "enterprise_monthly", proration_invoice: "inv_002"}
  v6: {type: "PaymentFailed", invoice_id: "inv_003", attempt: 1}
  v7: {type: "SubscriptionCanceled", reason: "payment_failed_max_retries", effective: "2026-05-01"}`}
            />
          </section>

          <section>
            <p>Proration is the hardest billing logic — credit unused time on the old plan, charge remainder on the new one, with itemized line items for disputes.</p>
            <h3>3. Proration Engine ⭐</h3>
            <CodeBlock language="text" code={prorationExample} />
            <p>
              Edge cases: month-end anchors (Jan 31 → Feb 28), leap years, currency rounding (round half-up to
              nearest cent), simultaneous plan change + quantity change. Always generate itemized line items —
              customers and finance teams need transparency.
            </p>
          </section>

          <section>
            <p>The daily renewal batch is a throughput problem — shard subscriptions and checkpoint cursors so a scheduler crash does not double-charge.</p>
            <h3>4. Billing Scheduler</h3>
            <ul>
              <li>
                Daily cron (or continuous scanner): query subscriptions WHERE{" "}
                <code>current_period_end &lt;= NOW()</code> AND status IN (ACTIVE, TRIALING)
              </li>
              <li>
                Shard by subscription_id across worker pool. Each worker: generate invoice → finalize → call #24
                Payment Gateway to charge
              </li>
              <li>
                Checkpoint table tracks last processed shard cursor for crash recovery
              </li>
              <li>
                Spread load: stagger billing times by customer timezone or hash(subscription_id) to avoid
                midnight UTC thundering herd
              </li>
            </ul>
          </section>

          <section>
            <p>Failed renewals are a recovery problem, not a hard failure — smart retry timing recovers a large fraction of transient card declines.</p>
            <h3>5. Dunning Manager</h3>
            <AsciiDiagram diagram={dunningFlowAscii} />
            <ul>
              <li>
                Configurable retry schedule per merchant (default: 0, 3, 7, 14 days)
              </li>
              <li>
                Smart retry: avoid hard declines; use card network retry windows (Stripe Smart Retries recover
                ~40% of failures)
              </li>
              <li>
                Escalating communication: email → in-app banner → SMS (optional)
              </li>
              <li>
                Grace period: subscription stays ACTIVE during dunning (configurable) or transitions to
                PAST_DUE
              </li>
            </ul>
          </section>

          <section>
            <p>Merchants provision entitlements from webhooks — signed, idempotent delivery with backoff is how their systems stay in sync with yours.</p>
            <h3>6. Webhook Delivery Service</h3>
            <ul>
              <li>
                Consumes subscription-events and invoice-events from Kafka
              </li>
              <li>
                Signs payloads with HMAC-SHA256; includes event_id for idempotent processing
              </li>
              <li>
                Retry with exponential backoff (1s → 24h); DLQ for permanently failed deliveries
              </li>
            </ul>
          </section>

          <section>
            <p>Kafka decouples billing events from webhook delivery and analytics — partition by subscription_id to preserve per-customer ordering.</p>
            <h3>7. Event Bus Design (Kafka)</h3>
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
          <p>Lead with idempotency — every mutating billing call carries an Idempotency-Key. Interviewers will ask what happens when the scheduler retries a renewal; the key is per billing period, not just per HTTP request.</p>
          <section>
            <h3>Create Subscription</h3>
            <CodeBlock
              language="http"
              code={`POST /api/v1/subscriptions
Idempotency-Key: idem-sub-uuid-12345
Authorization: Bearer <merchant_api_key>

{
  "customer_id": "cus_xyz",
  "price_id": "price_pro_monthly",
  "payment_method": "pm_card_visa",
  "trial_period_days": 14,
  "metadata": {"source": "website_signup"}
}

Response: 201 Created
{
  "subscription_id": "sub_abc123",
  "status": "trialing",
  "current_period_start": "2026-03-15T00:00:00Z",
  "current_period_end": "2026-03-29T00:00:00Z",
  "trial_end": "2026-03-29T00:00:00Z"
}`}
            />
          </section>
          <section>
            <h3>Change Plan (with Proration)</h3>
            <CodeBlock
              language="http"
              code={`POST /api/v1/subscriptions/sub_abc123
Idempotency-Key: idem-plan-change-uuid

{
  "price_id": "price_enterprise_monthly",
  "proration_behavior": "create_prorations"
}

Response: 200 OK
{
  "subscription_id": "sub_abc123",
  "status": "active",
  "latest_invoice": {
    "invoice_id": "inv_002",
    "amount_due": 3500,
    "line_items": [
      {"description": "Unused time on Pro", "amount": -1500},
      {"description": "Remaining time on Enterprise", "amount": 5000}
    ]
  }
}`}
            />
          </section>
          <section>
            <h3>Cancel Subscription</h3>
            <CodeBlock
              language="http"
              code={`DELETE /api/v1/subscriptions/sub_abc123
{ "cancel_at_period_end": true }

Response: 200 OK
{
  "subscription_id": "sub_abc123",
  "status": "active",
  "cancel_at_period_end": true,
  "canceled_at": null,
  "current_period_end": "2026-04-15T00:00:00Z"
}`}
            />
          </section>
          <section>
            <h3>Webhook Event</h3>
            <CodeBlock
              language="http"
              code={`POST https://merchant.com/webhooks/billing
Stripe-Signature: t=1710000000,v1=abc123...

{
  "event_id": "evt_uuid",
  "type": "invoice.payment_failed",
  "data": {
    "invoice_id": "inv_003",
    "subscription_id": "sub_abc123",
    "amount_due": 3000,
    "attempt_count": 2,
    "next_payment_attempt": "2026-03-18T00:00:00Z"
  }
}`}
            />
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
            <h3>PostgreSQL: Plans & Prices</h3>
            <CodeBlock
              language="sql"
              code={`CREATE TABLE products (
    product_id    UUID PRIMARY KEY,
    merchant_id   UUID NOT NULL,
    name          VARCHAR(256) NOT NULL,
    active        BOOLEAN DEFAULT true,
    created_at    TIMESTAMP NOT NULL
);

CREATE TABLE prices (
    price_id      UUID PRIMARY KEY,
    product_id    UUID NOT NULL REFERENCES products(product_id),
    unit_amount   BIGINT NOT NULL,          -- cents
    currency      VARCHAR(3) NOT NULL,
    interval      VARCHAR(16) NOT NULL,     -- 'month', 'year'
    interval_count INT DEFAULT 1,
    trial_period_days INT DEFAULT 0,
    billing_scheme VARCHAR(16) DEFAULT 'per_unit',  -- 'per_unit', 'tiered', 'metered'
    active        BOOLEAN DEFAULT true,
    created_at    TIMESTAMP NOT NULL
);`}
            />
          </section>
          <section>
            <h3>PostgreSQL: Subscriptions</h3>
            <CodeBlock
              language="sql"
              code={`CREATE TABLE subscriptions (
    subscription_id       UUID PRIMARY KEY,
    merchant_id             UUID NOT NULL,
    customer_id             UUID NOT NULL,
    price_id                UUID NOT NULL REFERENCES prices(price_id),
    status                  VARCHAR(20) NOT NULL,  -- trialing, active, past_due, canceled, unpaid
    current_period_start    TIMESTAMP NOT NULL,
    current_period_end      TIMESTAMP NOT NULL,
    trial_end               TIMESTAMP,
    cancel_at_period_end    BOOLEAN DEFAULT false,
    canceled_at             TIMESTAMP,
    default_payment_method  VARCHAR(64),
    event_version           INT NOT NULL DEFAULT 0,  -- optimistic concurrency (#19)
    created_at              TIMESTAMP NOT NULL,
    updated_at              TIMESTAMP NOT NULL,
    INDEX idx_billing (status, current_period_end),
    INDEX idx_customer (customer_id)
);`}
            />
          </section>
          <section>
            <h3>PostgreSQL: Invoices</h3>
            <CodeBlock
              language="sql"
              code={`CREATE TABLE invoices (
    invoice_id        UUID PRIMARY KEY,
    subscription_id   UUID NOT NULL,
    merchant_id       UUID NOT NULL,
    customer_id       UUID NOT NULL,
    status            VARCHAR(20) NOT NULL,  -- draft, open, paid, void, uncollectible
    amount_due        BIGINT NOT NULL,
    amount_paid       BIGINT DEFAULT 0,
    currency          VARCHAR(3) NOT NULL,
    period_start      TIMESTAMP NOT NULL,
    period_end        TIMESTAMP NOT NULL,
    payment_id        UUID,                  -- reference to #24 Payment Gateway
    idempotency_key   VARCHAR(128) UNIQUE,   -- hash(subscription_id + period_start)
    due_date          TIMESTAMP,
    paid_at           TIMESTAMP,
    created_at        TIMESTAMP NOT NULL,
    INDEX idx_subscription (subscription_id, period_start)
);

CREATE TABLE invoice_line_items (
    line_item_id   UUID PRIMARY KEY,
    invoice_id     UUID NOT NULL REFERENCES invoices(invoice_id),
    description    TEXT NOT NULL,
    amount         BIGINT NOT NULL,          -- negative for credits
    quantity       INT DEFAULT 1,
    price_id       UUID
);`}
            />
          </section>
          <section>
            <h3>PostgreSQL: Subscription Event Log (#19)</h3>
            <CodeBlock
              language="sql"
              code={`CREATE TABLE subscription_events (
    event_id          UUID PRIMARY KEY,
    subscription_id   UUID NOT NULL,
    event_type        VARCHAR(64) NOT NULL,
    event_data        JSONB NOT NULL,
    version           INT NOT NULL,          -- monotonic per subscription
    created_at        TIMESTAMP NOT NULL,
    UNIQUE (subscription_id, version)
);`}
            />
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
          <section>
            <h3>Fault Tolerance Scenarios</h3>
            <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />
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
            <h3>Relationship to #24 Payment Gateway</h3>
            <p>
              <strong>#24</strong> handles one-time card charges: authorize, capture, refund, idempotency keys
              per payment request. <strong>#112</strong> orchestrates <em>when</em> to charge: billing periods,
              proration, dunning retries. Each invoice finalization calls #24&apos;s charge API with a
              payment-scoped idempotency key. Subscription state lives here; payment state lives in #24.
              Reconciliation matches invoice.payment_id ↔ #24 payment records.
            </p>
          </section>
          <section>
            <h3>Revenue Recognition</h3>
            <p>
              Annual subscriptions paid upfront ($1200/year) require deferred revenue recognition: $100/month over
              12 months. Downstream accounting system consumes invoice-events to create recognition schedules.
              Out of scope for billing platform but mention in staff interviews.
            </p>
          </section>
          <section>
            <h3>Tax Calculation</h3>
            <p>
              Integrate Stripe Tax, Avalara, or TaxJar for jurisdiction-aware tax line items. Tax calculated at
              invoice finalization based on customer address and product tax code. Store tax_amount as separate
              line item for audit.
            </p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>scope: we orchestrate recurring billing; card… (5 min)</li>
                <li>Model subscription as event-sourced state machine… (6 min)</li>
                <li>Idempotency at three layers: scheduler (period key),… (5 min)</li>
                <li>proration math with concrete numbers (5 min)</li>
                <li>Design dunning as a configurable retry schedule with… (4 min)</li>
              </ul>
            </li>
              <li>
                Clarify scope: we orchestrate recurring billing; card processing is #24&apos;s job (one-time
                charge per invoice).
              </li>
              <li>
                Model subscription as event-sourced state machine (#19): append-only log, optimistic concurrency,
                complete audit trail.
              </li>
              <li>
                Idempotency at three layers: scheduler (period key), invoice creation, payment charge (#24).
              </li>
              <li>
                Walk through proration math with concrete numbers — interviewers love mid-cycle upgrade scenarios.
              </li>
              <li>
                Design dunning as a configurable retry schedule with escalating communication, not a single
                retry.
              </li>
              <li>
                Billing scheduler: shard subscriptions, checkpoint cursors, stagger billing times to avoid
                thundering herd.
              </li>
              <li>
                Webhooks: signed, idempotent, retried with backoff — merchants provision entitlements from these
                events.
              </li>
              <li>
                Common pitfall: treating subscription billing like a simple cron + charge loop without proration,
                dunning, or exactly-once guarantees.
              </li>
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
            <h3>Event Sourcing (#19) vs CRUD for Subscription State</h3>
            <p>
              CRUD (UPDATE subscriptions SET status = &apos;past_due&apos;) is simpler but loses history — billing
              disputes require reconstructing &quot;what plan was active on date X?&quot; from audit logs.
              Event sourcing appends immutable events; current state is a projection. Cost: more storage, more
              complex reads (fold events or maintain materialized view). For billing platforms, the audit trail
              is worth it — regulators and finance teams demand it.
            </p>
          </section>
          <section>
            <h3>Batch Billing vs Continuous Billing</h3>
            <p>
              Batch (midnight cron charges all due subscriptions): simpler scheduling, predictable load spikes
              (5K TPS), easier to reason about. Continuous (charge each sub at its exact anniversary): smoother
              load but harder to implement at scale, more scheduler complexity. Stripe uses continuous billing
              with hash-based staggering. For interviews, batch with sharding is the pragmatic starting point.
            </p>
          </section>
          <section>
            <h3>Immediate Cancel vs Cancel at Period End</h3>
            <p>
              Immediate cancel: simpler state machine, but customer loses paid-for time → support tickets and
              refunds. Cancel at period end (⭐): customer retains access until current_period_end. Prorate
              refund if required by regulation. Most SaaS platforms default to period-end cancel.
            </p>
          </section>
          <section>
            <h3>Grace Period During Dunning vs Hard Cutoff</h3>
            <p>
              Hard cutoff (PAST_DUE → revoke access immediately): reduces revenue leakage but increases churn
              from transient card failures. Grace period (⭐): keep access during dunning retries — Stripe
              recovers ~40% of failed payments. Configurable per merchant. Entitlement service listens to
              subscription-events to gate/restore access.
            </p>
          </section>
          <section>
            <h3>Building vs Buying Payment Processing</h3>
            <p>
              Never build a PSP in a billing system design interview. Delegate to #24 Payment Gateway for card
              network integration, PCI compliance, and 3DS. Focus your design on subscription orchestration,
              proration, dunning, and webhook delivery — that&apos;s where billing platform complexity lives.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
