import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList, Formula, FormulaList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii, subscriptionStateMachineAscii, dunningFlowAscii } from "./ascii";

const capacityRows = [
  { metric: "Active subscriptions", calculation: "Given", value: "50M" },
  { metric: "Billing cycles / day", calculation: "50M subs ÷ 30-day avg cycle", value: "~1.7M renewals/day" },
  { metric: "Average renewal rate", calculation: "1.7M renewals ÷ 86,400 sec/day", value: "~20 invoices/sec average" },
  { metric: "Peak billing TPS", calculation: "Given (midnight UTC batch + proration spikes)", value: "5K invoices/sec" },
  { metric: "Peak to average renewal ratio", calculation: "5K ÷ ~20", value: "~250x burst" },
  { metric: "Plans in catalog", calculation: "Given", value: "10K (across all merchants)" },
  { metric: "Invoice line items / invoice", calculation: "Given (avg)", value: "3 (base + proration + tax)" },
  { metric: "Invoice storage / day", calculation: "1.7M x 2 KB", value: "~3.4 GB/day before additional proration, adjustment invoices, indexes, replication, and operational metadata" },
  { metric: "Base invoice webhook events / day", calculation: "1.7M renewals x 3 events each", value: "~5M/day, excluding dunning, plan changes, and other lifecycle events" },
  { metric: "Dunning retries / day", calculation: "~3% failure rate x 3 average retries", value: "~150K retry attempts" },
];

const ftRows = [
  { concern: "Double billing on scheduler retry", solution: "Use a deterministic recurring renewal idempotency key derived from (subscription_id, billing_period_start, invoice_kind), enforce it with a database uniqueness constraint, append the InvoiceGenerated event with expected version compare and swap, and use a payment scoped idempotency key at the Payment Gateway." },
  { concern: "Payment succeeds but invoice not marked paid", solution: "Treat the Payment Gateway payment state as authoritative. Verified gateway webhooks are the primary update path, while provider status lookup or reconciliation covers missed webhooks. A reconciliation job matches provider payment IDs to payment attempts and invoices every 15 minutes, then repairs invoice state through the same concurrency controlled transition." },
  { concern: "Proration race during plan change", solution: "Serialize the subscription update with expected version compare and swap or a row lock. Compute proration from the same committed subscription snapshot, including effective price and quantity. Create the invoice draft and state transition in one database transaction." },
  { concern: "Payment Gateway timeout after charge request", solution: "Keep the payment attempt in an unknown state. Reuse the same gateway idempotency key for the same logical attempt while querying or reconciling the provider. Do not create a new attempt until the earlier attempt is definitively failed or resolved. If the provider idempotency window has expired, resolve the provider payment status before sending a new charge, and only create a new attempt when the provider confirms that no charge was created." },
  { concern: "Two payment attempts both appear successful", solution: "Persist every provider result, but allow only one payment attempt to become the effective successful payment for an invoice. If reconciliation discovers that more than one provider payment actually captured funds, keep the extra attempt as succeeded but non-effective, mark it as an overpayment case, issue a provider refund or void using a stable refund idempotency key, and record the correction in the invoice, refund, and event streams." },
  { concern: "Webhook replay or forged payment event", solution: "Verify the provider signature against the raw request body and a bounded timestamp window. Persist provider_event_id with idempotent processing state before applying the transition, ignore duplicates, and rotate webhook secrets through the secret manager." },
  { concern: "Billing scheduler crash mid batch", solution: "Use a checkpointed shard cursor to resume work. Reprocessing is safe because invoice creation and payment submission are idempotent. The checkpoint reduces rework but is not the correctness guarantee." },
  { concern: "Webhook delivery failure to merchant", solution: "Publish from a transactional outbox or CDC path into a Kafka delivery topic, persist delivery state per merchant endpoint, retry with exponential backoff from 1 second up to 24 hours, and route permanent failures to a dead letter queue. Merchants can poll GET /invoices/{id} as a fallback." },
  { concern: "Timezone edge cases (month end billing)", solution: "Store the billing anchor as a local calendar rule with an IANA billing timezone, derive execution timestamps in UTC, clamp an anchor day such as 31 to the last valid day of a shorter month, and persist the resolved period boundaries on the subscription or invoice." },
];

const kafkaEventDesign = `subscription-events:
  partitions: 64
  partition_key: subscription_id # ordered lifecycle events per subscription
  retention: 90 days operational replay
  events: [subscription.created, plan.changed, trial.ended, paused, resumed, canceled]
  consumers: [webhook projection, analytics, entitlement sync]

invoice-events:
  partitions: 32
  partition_key: merchant_id
  events: [invoice.created, invoice.finalized, invoice.paid, invoice.payment_failed]
  consumers: [dunning manager, merchant dashboard indexer, accounting export]
  ordering_note: merchant_id ordering is useful for merchant-facing aggregation but can create a hot partition for a dominant merchant. Size partitions from measured peak load and change the keying strategy if one merchant becomes a significant share of traffic.

merchant-webhook-events:
  partition_key: merchant_id
  purpose: unified merchant delivery stream. Events carry event_id and resource_version. Delivery workers allocate a monotonic delivery_sequence per endpoint when creating delivery records, and enforce sequence order only when that endpoint's contract requires strict ordering. Delivery attempt state is tracked separately for each endpoint.
  consumers: Webhook Delivery workers

billing-jobs:
  partitions: 64
  kafka_key: subscription_id
  logical_shard: hash(subscription_id) % 64
  producers: Billing Scheduler (daily renewal batch)
  consumers: Invoice Generator workers (horizontally scaled)
  job_fields: [billing_run_id, subscription_id, scheduler_epoch, due_at]

publication_safety: the subscription or invoice database transaction writes the domain event and outbox record atomically. An outbox publisher or CDC pipeline publishes to Kafka with idempotent producer semantics. Publication can still be retried after an ambiguous publisher crash, so consumers deduplicate by event_id.
audit_retention: keep the append only event store for 7 years or the required financial retention period. For this scale, partition long lived event tables by time or tenant shard and archive older partitions to durable low cost storage with immutability controls where required. Kafka is the operational replay layer. Rebuild longer term merchant webhook streams from the durable event store after Kafka retention expires.
idempotency: recurring renewal invoice creation uses (subscription_id, billing_period_start, invoice_kind=renewal). Proration and adjustment invoices use a distinct source event or request key so multiple invoices can legitimately occur within one billing period. Payment attempts use invoice_id + attempt_number for gateway idempotency. A retry of the same logical payment attempt reuses its key, while a later dunning attempt uses a new attempt number and key.
event_store: append only subscription_events and invoice_events tables following Event Sourcing patterns`;

const billingServiceApi = `type SubscriptionId = string;
type CustomerId = string;
type PriceId = string;
type PaymentMethodId = string;
type InvoiceId = string;
type PaymentAttemptId = string;
type InvoiceKind = "renewal" | "proration" | "adjustment" | "manual";
type IdempotencyKey = string;
type CurrencyCode = string;
type ISODateTime = string;
type EventVersion = number;
type Quantity = number;
type MinorUnits = number;

type SubscriptionStatus = "trialing" | "active" | "past_due" | "paused" | "canceled" | "unpaid";
type ProrationBehavior = "create_prorations" | "none";
type PaymentAttemptStatus = "pending" | "unknown" | "succeeded" | "failed";

export interface CreateSubscriptionRequest {
  customerId: CustomerId;
  priceId: PriceId;
  paymentMethodId: PaymentMethodId;
  quantity?: Quantity;
  trialPeriodDays?: number;
  idempotencyKey: IdempotencyKey;
}

export interface ChangePlanRequest {
  subscriptionId: SubscriptionId;
  priceId: PriceId;
  quantity?: Quantity;
  prorationBehavior: ProrationBehavior;
  expectedEventVersion: EventVersion;
  idempotencyKey: IdempotencyKey;
}

export interface CancelSubscriptionRequest {
  subscriptionId: SubscriptionId;
  cancelAtPeriodEnd: boolean;
  expectedEventVersion: EventVersion;
  idempotencyKey: IdempotencyKey;
}

export interface PauseSubscriptionRequest {
  subscriptionId: SubscriptionId;
  effectiveAt?: ISODateTime;
  expectedEventVersion: EventVersion;
  idempotencyKey: IdempotencyKey;
}

export interface ResumeSubscriptionRequest {
  subscriptionId: SubscriptionId;
  expectedEventVersion: EventVersion;
  idempotencyKey: IdempotencyKey;
}

export interface PaymentAttemptSummary {
  paymentAttemptId: PaymentAttemptId;
  status: PaymentAttemptStatus;
  amount: MinorUnits;
  currency: CurrencyCode;
  providerPaymentId?: string;
}

export interface IdempotencyResult {
  key: IdempotencyKey;
  requestHash: string;
  status: "processing" | "completed" | "failed";
  resourceId?: SubscriptionId | InvoiceId | PaymentAttemptId;
  responseBody?: unknown;
}

export interface SubscriptionResponse {
  subscriptionId: SubscriptionId;
  status: SubscriptionStatus;
  currentPeriodStart: ISODateTime;
  currentPeriodEnd: ISODateTime;
  quantity: Quantity;
  currency: CurrencyCode;
  latestInvoiceId?: InvoiceId;
  cancelAtPeriodEnd?: boolean;
  canceledAt?: ISODateTime;
  pausedAt?: ISODateTime;
  resumeAt?: ISODateTime;
  eventVersion: EventVersion;
}

export interface InvoiceSummary {
  invoiceId: InvoiceId;
  subscriptionId: SubscriptionId;
  kind: InvoiceKind;
  status: "draft" | "open" | "paid" | "void" | "uncollectible";
  amountDue: MinorUnits;
  amountPaid: MinorUnits;
  currency: CurrencyCode;
}

export interface BillingService {
  createSubscription(request: CreateSubscriptionRequest): Promise<SubscriptionResponse>;
  getSubscription(subscriptionId: SubscriptionId): Promise<SubscriptionResponse>;
  getInvoice(invoiceId: InvoiceId): Promise<InvoiceSummary>;
  changePlan(request: ChangePlanRequest): Promise<SubscriptionResponse>;
  cancelSubscription(request: CancelSubscriptionRequest): Promise<SubscriptionResponse>;
  pauseSubscription(request: PauseSubscriptionRequest): Promise<SubscriptionResponse>;
  resumeSubscription(request: ResumeSubscriptionRequest): Promise<SubscriptionResponse>;
}`;

const paymentGatewayWebhook = `POST /internal/payment-gateway/webhooks HTTP/1.1
Content-Type: application/json
Payment-Signature: t=1710000000,v1=abc123...

{
  "provider_event_id": "pevt_001",
  "type": "payment.succeeded",
  "payment_attempt_id": "pat_001",
  "invoice_id": "inv_003",
  "amount": 3500,
  "currency": "USD"
}

Processing:
  1. Verify the provider signature against the raw request body and enforce a bounded timestamp window.
  2. Insert provider_event_id into gateway_events idempotently with status=processing, processing_started_at, and lease_expires_at. Only one consumer may win processing for that event.
  3. If the event is already processed, return 200. If it is recorded as processing but its lease has expired, reclaim it with a conditional update on the current lease timestamp so only one worker owns the processing lease. Resume the unfinished processing safely. Mark the event processed in the same transaction as the payment state transition and outbox write.
  4. Validate payment_attempt_id and invoice_id linkage, including the expected amount and currency.
  5. Ignore stale or out of order events that would regress a terminal payment state, such as succeeded back to failed.
  6. For a successful payment, atomically claim the invoice's effective payment slot if it is still empty. If another attempt is already effective, persist this attempt as succeeded but non-effective and create a durable refund or void request. For a failure, append PaymentFailed only when the attempt is not already terminally succeeded. A stale event cannot move a terminal payment attempt backward.
  7. Publish the resulting internal event through the outbox path in the same database transaction as the state transition.`;

export const content: ProblemContent = {
  slug: "112-subscription-billing-system",
  quickCard: {
    kind: "hld",
    archetype: "A long lived subscription state machine that turns daily renewals into invoices and charges. Layered idempotency keys make a retry safe at every step.",
    decisions: [
      { choice: "Event sourced subscription state with version compare and swap", why: "Gives an audit trail for disputes and stops lost updates when a plan change races another write." },
      { choice: "Renewal key of subscription, period start and invoice kind", why: "A database uniqueness constraint stops a scheduler retry from creating a second renewal invoice. Prorations use their own keys." },
      { choice: "Separate payment attempts, each with its own gateway key", why: "A retry of the same attempt reuses the key, a later dunning attempt gets a new one, and an unknown attempt blocks new retries." },
      { choice: "Prorate as separate credit and charge line items", why: "Pro at $30 moving to Enterprise at $100 on day 15 of 30 nets $35 due, and itemizing keeps it auditable." },
    ],
    numbers: [
      { label: "peak invoice generation rate", value: "5K invoices/sec" },
      { label: "renewals per day", value: "~1.7M renewals/day" },
      { label: "peak to average renewal ratio", value: "~250x burst" },
      { label: "active subscriptions", value: "50M" },
    ],
    failures: [
      { what: "Gateway times out after the charge request", fix: "Mark the attempt unknown, reuse its key, and reconcile with the provider before any new attempt is created." },
      { what: "Two payment attempts both capture funds", fix: "A partial unique index allows one effective success per invoice. Keep the extra as non-effective, then refund with a stable key." },
      { what: "Stale scheduler keeps issuing jobs after failover", fix: "A fenced lease hands out a rising scheduler epoch on every job. Workers reject old epochs and replay from the last checkpoint." },
    ],
    followUps: [
      "A customer upgrades twice in one period. How do the invoices avoid colliding with the renewal?",
      "How do you bill a subscription anchored on the 31st when February arrives?",
      "How would you add metered billing when usage events arrive after the period closes?",
    ],
  },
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
        "Start with the plan catalog, subscription lifecycle, recurring invoices, and idempotent payment collection through the Payment Gateway.",
      arch50:
        "Add proration on plan changes, dunning retry schedule, webhook delivery, and event sourced subscription state following Event Sourcing and CQRS.",
      arch75:
        "Staff: metered billing, multi currency tax (Stripe Tax), revenue recognition schedules, and one effective successful renewal charge per recurring billing period at 5K TPS peak, with separate idempotent handling for proration and adjustment invoices.",
    },
    preamble: {
      prompt:
        "Design a Stripe style subscription billing platform for 50M active subscriptions, 1.7M daily renewals, 5K peak invoice TPS. Support plans, trials, proration, dunning, and merchant webhooks. Integrate with an external payment gateway for card charges.",
      clarifyingQuestions: [
        {
          question: "One time payments vs recurring: do we build payment processing?",
          why: "Recurring billing orchestrates charges but delegates card network calls to the Payment Gateway. We own subscription state, invoicing, and retry logic.",
        },
        {
          question: "What billing models: flat rate, tiered, metered, or seat based?",
          why: "Flat rate is simplest with fixed price per period. Metered adds usage aggregation pipelines. Seat based requires mid cycle quantity changes and proration.",
        },
        {
          question: "How do plan changes mid cycle work?",
          why: "Proration is critical billing logic: credit unused time on the old plan and charge the remainder on the new plan. Interviewers probe the math and race conditions.",
        },
        {
          question: "What happens when a renewal payment fails?",
          why: "Dunning smart retries and customer communication determine churn vs recovery. The workload assumption uses approximately 40% recovery for optimized retry timing.",
        },
      ],
      inScope: [
        "Plan and price catalog management",
        "Subscription lifecycle (create, upgrade, downgrade, pause, resume, and cancel)",
        "Invoice generation with proration and tax line items",
        "Billing scheduler for recurring renewals",
        "Dunning and payment retry logic",
        "Webhook delivery to merchants",
        "Integration with external payment gateway",
      ],
      outOfScope: [
        "Building a payment processor or PSP integration layer (delegated to Payment Gateway)",
        "Tax calculation engine internals (integrate Stripe Tax or Avalara)",
        "Revenue recognition / ASC 606 accounting (mention as downstream)",
        "Merchant onboarding and KYC",
      ],
      assumptions: [
        "50M active subscriptions, ~1.7M renewals/day, 5K peak invoice TPS",
        "Payment processing delegated to Payment Gateway. Each invoice may have multiple payment attempts during dunning, and each retry of the same logical attempt reuses its gateway idempotency key.",
        "99.99% availability for subscription API. Billing normally targets completion within 1h, with an SLO of 99% completion within 2h of the scheduled time.",
        "USD is primary. Multi-currency is handled through supported price currencies and payment gateway FX where applicable.",
      ],
    },
    probes: [
      {
        question: "How does subscription billing differ from one time payments handled by a payment gateway?",
        answer:
          "One time payments in a payment gateway can use a PaymentIntent or equivalent payment object whose authorization and capture lifecycle is managed by the gateway. Recurring subscription billing requires a long lived Subscription entity with billing periods. Each period generates an Invoice, calls the Payment Gateway to charge, and updates subscription state. Failures trigger dunning rather than immediate hard failure. State spans months or years rather than seconds, and idempotency keys are scoped per billing period rather than per HTTP request alone.",
        level: "senior",
      },
      {
        question: "Walk through proration when a customer upgrades mid cycle.",
        answer:
          "When a customer upgrades mid-cycle, such as moving from a 30-dollar monthly Pro plan to a 100-dollar Enterprise plan on day 15 of a 30-day billing cycle, the system calculates proration by computing exact daily rates across the period. First, it snapshots the current subscription plan, billing period start and end timestamps, and previous payment status. It computes the unused portion of the existing plan by dividing the plan amount by total period days and multiplying by remaining days, yielding a 15-dollar credit. Next, it calculates the prorated charge for the new tier across the remaining 15 days, resulting in a 50-dollar charge. An immediate adjustment invoice is generated containing two explicit line items: a negative credit of 15 dollars and a positive charge of 50 dollars, creating a net 35-dollar balance due immediately. Emitting discrete line items rather than a mutated single total ensures complete accounting auditability, simplifies tax compliance across different jurisdictions, and minimizes customer billing disputes.",
        level: "senior",
      },
      {
        question: "How do you prevent duplicate invoices and charges when the scheduler, plan change flow, or dunning worker retries?",
        answer:
          "Idempotency operates at three layers. First, the billing scheduler assigns a renewal invoice key derived from the subscription ID, billing period start, and invoice kind, so a retry cannot create a second recurring invoice. Proration and adjustment invoices use a distinct logical key, such as the subscription ID plus the source change event ID, so multiple legitimate invoices can exist in the same billing period. Second, the event sourced subscription log appends an InvoiceGenerated event with expected version compare-and-swap. Concurrent writers encounter a conflict and retry with a fresh read. Third, each payment attempt carries a gateway idempotency key, and an exact retry of that same attempt reuses the key. A later dunning attempt uses a new attempt number and therefore a new key. This prevents duplicate logical invoices and duplicate successful payment attempts without claiming that an external payment side effect is literally exactly once in the presence of an unavailable gateway.",
        level: "senior",
      },
      {
        question: "Design the dunning flow for failed renewal payments.",
        answer:
          "Upon receiving a payment_failed webhook from the Payment Gateway, transition the subscription to PAST_DUE. The dunning manager schedules retries at Day 0 for immediate soft declines, Day 3, Day 7, and Day 14, configurable per merchant. Each retry creates a new payment attempt with its own payment_attempt_id and gateway idempotency key derived from the invoice ID plus attempt number. Retrying the same request uses the same key, while a new retry attempt uses a new key. Send escalating customer communications ranging from payment failure notice to updating payment card details and final cancellation notice. After maximum retries are exhausted, cancel the subscription or downgrade to a free tier. Apply smart retry algorithms that use card network data for optimal retry timing, and never retry hard declines such as stolen cards.",
        level: "staff",
      },
      {
        question: "How do webhooks keep merchants in sync?",
        answer:
          "Every billable state change is committed to the domain event log and outbox before publication to Kafka. Webhook Delivery Service consumes a merchant-facing event stream, signs the payload with HMAC-SHA256 and a timestamp, and POSTs it to merchant callback_url. Events include subscription.created, invoice.paid, invoice.payment_failed, and customer.subscription.deleted. Delivery state is durably deduplicated by event_id, with Redis allowed only as an acceleration layer. Retries use exponential backoff from 1s to 24h. Merchants verify the signature, reject stale timestamps, deduplicate event_id, and update their entitlement DB. Polling fallback: GET /subscriptions/{id} returns current state. Payment Gateway webhooks enter a separate verified ingress path and are deduplicated by provider_event_id before invoice state changes are applied.",
        level: "senior",
      },
      {
        question: "How do you handle metered or usage based billing?",
        answer:
          "Usage events are ingested via POST /usage_records and are idempotent on usage_record_id. They are aggregated per billing period in the usage_aggregates table using (subscription_id, metric_name, period_start) as the logical key. At period end, the billing scheduler reads the closed usage aggregate, applies tiered pricing from the plan definition, and generates invoice line items. High volume usage can use Flink window aggregation or hourly rollup jobs. Overage charges become separate line items. Finalization closes the usage period at a defined cutoff watermark. Late events are either rejected after the cutoff or converted into explicit adjustments on the next invoice according to the merchant policy. Once usage is finalized for a billing period, do not mutate the finalized aggregate in place.",
        level: "staff",
      },
      {
        question: "How should pause and resume affect billing periods?",
        answer:
          "Pause semantics must be an explicit product policy rather than an implicit status flag. The subscription event records the pause effective time and whether the paid period is frozen or allowed to expire. A common policy freezes future service consumption while preserving the contractual billing boundary, while another policy extends the next billing date by the paused duration. Resume emits a new event and recomputes future billing from the recorded rule. The scheduler excludes paused subscriptions, and the event log preserves the exact rule used so invoices can be audited later.",
        level: "staff",
      },
      {
        question: "Why use event sourcing for subscription state?",
        answer:
          "Subscriptions have complex lifecycles with strict audit requirements. The event log records SubscriptionCreated, TrialStarted, PlanChanged, InvoicePaid, PaymentFailed, and Canceled, while invoice lifecycle events can be tracked in the invoice event stream. Current state is maintained as a projection of these durable event streams. This delivers a complete audit trail for billing disputes, enables temporal queries such as determining the active plan on a historical date, prevents lost updates through stream version compare-and-swap, and allows replay for new projections such as monthly recurring revenue dashboards. Invoice amounts are derived from the committed event snapshot rather than mutable row updates.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Flat rate subscriptions, daily cron",
        description:
          "Monolith with PostgreSQL. Single plan tier. A cron job at midnight charges all due subscriptions synchronously via the Payment Gateway. Basic webhook triggers on payment success or failure.",
        components: ["Monolith", "PostgreSQL", "Cron scheduler", "Payment Gateway adapter"],
        trigger: "Plan changes require proration. The cron path cannot handle the 5K TPS peak, and dunning is required.",
      },
      {
        phase: "Phase 2: Proration, dunning, event sourced state",
        description:
          "Subscription service split. Event-sourced lifecycle following Event Sourcing and CQRS patterns. Kafka handles invoice and subscription events. Dunning manager operates with configurable retry schedules, and asynchronous billing batches run via the billing-jobs topic.",
        components: [
          "Subscription service",
          "Invoice service",
          "Event store",
          "Kafka",
          "Dunning manager",
          "Webhook delivery",
        ],
        trigger: "50M subscriptions create demand for metered billing, multi currency, and revenue recognition.",
      },
      {
        phase: "Phase 3: Enterprise billing platform",
        description:
          "Metered/usage billing with real time aggregation. Multi-currency with tax engine integration. Revenue recognition schedules. Self-serve plan builder for merchants. Billing analytics (MRR, churn, LTV).",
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
          rationale: "Merchants embed checkout, so downtime blocks new signups",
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
          detection: "Support tickets spike, and the idempotency ledger shows duplicate attempts for the same billing period",
          mitigation:
            "Halt scheduler, identify root cause such as a missing idempotency check on retry path, issue automated refunds via the Payment Gateway, and conduct postmortem on event sourced compare-and-swap implementation",
        },
        {
          scenario: "Proration bug after plan catalog update",
          detection: "Invoice amounts do not match expected proration, and the finance team flags discrepancies",
          mitigation:
            "Rollback the plan price change, recompute affected invoices from the event log, issue credit notes, and add integration tests for proration edge cases such as month end and leap years",
        },
        {
          scenario: "Dunning emails not sent, resulting in customers unknowingly canceled",
          detection: "Churn rate spikes while email delivery metrics drop",
          mitigation:
            "Fix the email provider integration, replay dunning events from Kafka, extend the grace period for affected subscriptions, and perform proactive outreach",
        },
      ],
      costDrivers: [
        "Payment processing fees (illustrative ~2-3% of GMV via Payment Gateway, with actual pricing provider and geography dependent)",
        "PostgreSQL storage for 7 year event log retention",
        "Kafka storage for operational billing replay and webhook delivery",
        "Email/SMS for dunning notifications",
      ],
      multiRegion:
        "Active-passive: subscription writes in the primary region. A fenced scheduler leader is elected so only one region can issue billing work at a time. Read replicas serve merchant dashboards. During failover, promote the standby, acquire a new scheduler lease and fencing epoch before issuing billing jobs, and reject work from a stale scheduler epoch. Billing workers validate that epoch on each job. Then replay unprocessed billing-jobs from the last durable checkpoint. Invoice idempotency plus payment-attempt idempotency prevents duplicate effective charges during replay.",
    },
  },
  title: "Design a Subscription Billing System (Stripe-style Recurring Billing)",
  order: 112,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether you orchestrate recurring billing or also build payment processing. Clarify proration on mid cycle plan changes, dunning on failed renewals, and exactly once billing per period, because that invariant separates billing from a simple cron job that charges cards.</p>
          <ul>
            <li>
              <strong>Plan catalog</strong>: Merchants define products with recurring prices (monthly, annual),
              tiers, trial periods, and usage based meters
            </li>
            <li>
              <strong>Subscription management</strong>: Create, upgrade, downgrade, pause, resume, and cancel
              subscriptions with proration on mid cycle changes
            </li>
            <li>
              <strong>Invoice generation</strong>: Auto-generate invoices at each billing period with line item
              breakdown (base charge, proration credit/charge, tax, discounts)
            </li>
            <li>
              <strong>Payment collection</strong>: Create an initial payment attempt for each finalized invoice through{" "}
              <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">
                Payment Gateway
              </Link>{" "}
              on invoice finalization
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
          <p>
            Your interviewer will stress-test the requirement for at most one effective successful renewal charge per recurring billing period and complete auditability. Walk proration math with concrete mid cycle upgrade numbers when asked, because penny accuracy and an immutable event log backed by{" "}
            <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">
              Event Sourcing and CQRS
            </Link>{" "}
            are what separate Stripe style billing from a simple scheduler.
          </p>
          <ul>
            <li>
              <strong>Exactly once billing effect</strong>: Each recurring renewal should produce at most one effective successful charge for its billing period. Provider duplicate captures remain durably recorded as non-effective successes and are corrected through an idempotent refund or void. Proration and adjustment invoices are separate logical charges and each is independently idempotent. Scheduler, invoice, and payment gateway idempotency plus reconciliation enforce the intended business effect.
            </li>
            <li>
              <strong>Auditability</strong>: Complete immutable history of every subscription state change and invoice amount calculation backed by{" "}
              <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">
                Event Sourcing and CQRS
              </Link>.
            </li>
            <li>
              <strong>High Availability</strong>: 99.99% for subscription API. Billing batch tolerates 1h delay.
            </li>
            <li>
              <strong>Scalability</strong>: 50M active subscriptions, 5K peak invoice TPS during billing windows
            </li>
            <li>
              <strong>Correctness over speed</strong>: Proration math must be penny accurate. Rounding rules are
              documented and tested, and external payment effects are protected with idempotency and reconciliation rather than an unsupported promise of literal exactly once execution
            </li>
            <li>
              <strong>PCI compliance</strong>: Never store raw card data, delegating tokenization and sensitive cardholder data storage to the{" "}
              <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">
                Payment Gateway
              </Link>.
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
          <p>Size the billing scheduler before you size the API tier. Daily renewals and peak invoice TPS determine generator worker capacity and idempotency volume. Webhook volume drives Kafka partition count. The invoice storage estimate is a logical payload estimate that excludes indexes, replication, and operational metadata.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            Billing scheduler assigns each subscription a stable <code>billing_shard = hash(subscription_id) % 64</code> and workers process one shard at a time.
            Each of the 64 logical shards contains roughly 780K active subscriptions, or about 26K renewals/day on average.
            At 5K invoices/sec peak, need ~50 invoice generator workers assuming each worker sustains roughly 100 invoice
            generations/sec after accounting for Payment Gateway I/O, retries, and database work. PostgreSQL connection
            pooling (PgBouncer) prevents each worker from holding a dedicated database connection. Checkpoint cursors reduce
            rework after a crash, while invoice and payment idempotency remain the correctness mechanism when work is retried.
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
            Walk your interviewer through orchestration vs delegation first. Subscription billing <strong>orchestrates</strong> recurring charges but <strong>delegates</strong> card network processing to the{" "}
            <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">
              Payment Gateway
            </Link>, executing one initial payment attempt per finalized invoice rather than keeping a standing authorization. Later dunning retries create distinct payment attempts with their own idempotency keys.
          </p>
          <p>
            Subscription state is event sourced using{" "}
            <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">
              Event Sourcing and CQRS
            </Link>{" "}
            for auditability, where every plan change, trial end, and payment failure appends to an immutable log. The domain transaction also writes an outbox record so the event can be published to Kafka without a database-to-broker gap. The billing scheduler drives the daily renewal batch, while dunning handles failures asynchronously without blocking the next customer&apos;s charge.
          </p>
          <p>
            Structure the architecture into three lanes: catalog (plans and prices), lifecycle (subscription state machine), and money movement (invoice generation, payment gateway charge, and webhook confirmation). Proration and{" "}
            <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">
              Idempotency
            </Link>{" "}
            live in the lifecycle lane, which is where interviewers spend most of their time.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">State upfront: &quot;We do not process cards directly because our payment gateway partner handles card processing. We own subscription state, invoicing, proration, and dunning.&quot; Then walk a mid cycle upgrade with real dollar math before they ask.</p>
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
          <section>
            <h3>1. Plan and Price Catalog</h3>
            <p>Plans and prices represent the catalog layer, while the state machine and proration engine are where billing edge cases originate.</p>
            <p>Immutable products and versioned prices allow existing subscribers to stay on grandfathered rates until an explicit migration. Invoice line items snapshot the effective price, quantity, currency, and tax inputs so later catalog changes cannot rewrite historical charges.</p>
            <ul>
              <li>
                <strong>Product</strong>: Logical offering (e.g., &quot;Pro Plan&quot;). Immutable once subscriptions exist on it.
              </li>
              <li>
                <strong>Price</strong>: Recurring amount, billing interval (monthly or annual), and currency. Price changes create new versioned Price records while existing subscriptions remain locked to their original price.
              </li>
              <li>
                <strong>Trial</strong>: Optional free period such as 7, 14, or 30 days. Subscriptions start in the TRIALING state, and the first invoice is generated only at trial expiration.
              </li>
              <li>
                <strong>Metered prices</strong>: Base unit amount multiplied by aggregated usage quantities measured across the billing period.
              </li>
            </ul>
          </section>

          <section>
            <h3>2. Subscription Lifecycle Manager</h3>
            <p>
              Every state transition updates the current subscription projection, appends an event to the subscription event stream backed by{" "}
              <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">
                Event Sourcing and CQRS
              </Link>.
              The current active state is maintained as a projection of these events. Optimistic concurrency control using an expected version prevents lost updates during concurrent plan adjustments, while the state projection, event, and outbox records are committed atomically before Kafka publication.
            </p>
            <CodeBlock
              language="jsonl"
              code={`{"stream":"subscription-sub_abc123","version":1,"type":"SubscriptionCreated","plan":"pro_monthly","customer":"cus_xyz"}
{"stream":"subscription-sub_abc123","version":2,"type":"TrialStarted","trial_end":"2026-04-01"}
{"stream":"subscription-sub_abc123","version":3,"type":"TrialEnded","invoice_id":"inv_001"}
{"stream":"subscription-sub_abc123","version":4,"type":"InvoicePaid","invoice_id":"inv_001","amount":3000}
{"stream":"subscription-sub_abc123","version":5,"type":"PlanChanged","old_plan":"pro_monthly","new_plan":"enterprise_monthly","proration_invoice":"inv_002"}
{"stream":"subscription-sub_abc123","version":6,"type":"PaymentFailed","invoice_id":"inv_003","attempt":1}
{"stream":"subscription-sub_abc123","version":7,"type":"SubscriptionCanceled","reason":"payment_failed_max_retries","effective":"2026-05-01"}`}
            />
          </section>

          <section>
            <h3>3. Proration Engine ⭐</h3>
            <p>
              Proration represents critical billing logic by crediting unused time on the old plan and charging remainder time on the new one, accompanied by itemized line items for customer transparency.
            </p>
            <p>A customer on Pro at $30/mo upgrades to Enterprise at $100/mo on Day 15 of 30:</p>
            <FormulaList items={[
              { label: "Unused Pro credit", formula: String.raw`\$30 \times \frac{15}{30} = \$15.00\mathrm{\ credit}` },
              { label: "Enterprise prorated charge", formula: String.raw`\$100 \times \frac{15}{30} = \$50.00\mathrm{\ charge}` },
              { label: "Net total due immediately", formula: String.raw`-\$15.00 + \$50.00 = +\$35.00` },
            ]} />
            <ContentTable
              headers={["Invoice Line Item", "Amount"]}
              rows={[
                { invoiceLineItem: "Credit for unused Pro", amount: "-$15.00" },
                { invoiceLineItem: "Charge for Enterprise remainder", amount: "+$50.00" },
                { invoiceLineItem: "Total due immediately", amount: "+$35.00" },
              ]}
            />
            <FlowList items={[
              { title: "Snapshot", children: <>Snapshot the current plan and <code>period_start</code>/<code>period_end</code> from subscription state.</> },
              { title: "Compute the daily rate", children: <><Formula inline>{String.raw`\mathrm{daily\ rate} = \frac{\mathrm{plan\_amount}}{\mathrm{days\_in\_period}}`}</Formula>.</> },
              { title: "Prorate both plans", children: "Credit unused days on the old plan and charge remaining days on the new plan." },
              { title: "Generate the invoice", children: "Include a line item breakdown for transparency during disputes." },
            ]} />
            <p>
              Key edge cases include month end anchors (such as January 31 transitioning to February 28), leap years, currency specific minor unit rounding using decimal arithmetic, and simultaneous plan changes combined with quantity changes. The example uses USD cents and half up arithmetic. Perform calculations in integer minor units with decimal arithmetic rather than binary floating point. For multi currency prices, apply the configured minor unit scale and rounding rule for that currency. Always generate clear itemized line items so customers and finance audit teams have complete transparency.
            </p>
          </section>

          <section>
            <h3>4. Billing Scheduler</h3>
            <p>
              The daily renewal batch represents a throughput challenge where subscriptions are sharded and cursors are checkpointed. A scheduler crash can cause work to be retried, but idempotent invoice and payment operations prevent double billing.
            </p>
            <ul>
              <li>
                Daily batch or continuous scanner: query subscriptions WHERE{" "}
                <code>current_period_end &lt;= NOW()</code> AND status IN (ACTIVE, TRIALING)
                AND <code>cancel_at_period_end = false</code>.
              </li>
              <li>
                Shard by subscription ID across the worker pool. Each worker generates the invoice, finalizes it, and invokes the{" "}
                <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">
                  Payment Gateway
                </Link>{" "}
                to collect charges.
              </li>
              <li>
                A checkpoint table records the last processed shard cursor so recovery resumes near the failure point. Advance the checkpoint only after the invoice and payment attempt records are durably committed. Reprocessing can still occur, and idempotency on invoice and payment operations makes that replay safe.
              </li>
              <li>
                Load distribution: stagger billing execution by customer timezone or subscription ID hashing to avoid midnight UTC traffic spikes. A fenced scheduler lease assigns a monotonically increasing scheduler epoch, and each billing job carries that epoch so a stale scheduler cannot continue issuing work after failover.
              </li>
            </ul>
          </section>

          <section>
            <h3>5. Invoice and Payment Attempt State</h3>
            <p>Invoices are durable financial records, while payment attempts represent interactions with the external Payment Gateway. Keep their lifecycles separate so an uncertain gateway response does not corrupt invoice state. Finalize the invoice and persist its initial payment attempt in one database transaction, then call the external gateway outside that transaction. This leaves a durable payment attempt even if the process crashes before the provider call or before the provider response is recorded. A finalized invoice can have multiple payment attempts over dunning, but only one attempt can produce the effective successful payment for that invoice. Each attempt has its own idempotency key and remains in an unknown state until the provider outcome is resolved.</p>
            <ul>
              <li>Draft invoices become immutable financial records at finalization, with a price, quantity, currency, and tax snapshot preserved for audit.</li>
              <li>Invoice idempotency is scoped to the logical invoice operation. A recurring renewal is keyed by subscription and billing period, while proration and adjustment invoices use their source event or request key so multiple invoices may exist in one period.</li>
              <li>Payment attempts move through pending, unknown, succeeded, or failed. An unknown attempt blocks a new retry until reconciliation resolves it.</li>
              <li>Gateway webhooks and polling update payment and invoice state through optimistic concurrency. Duplicate provider events are ignored by provider_event_id, and a terminal state cannot be regressed by a stale event.</li>
            </ul>
          </section>

          <section>
            <h3>6. Dunning Manager</h3>
            <p>
              Failed renewals represent a recovery opportunity rather than immediate hard failures. Intelligent retry timing can recover a significant fraction of transient card declines. The workload estimate assumes three average retry attempts, while the default policy exposes four possible retry dates and can skip a date when payment state or decline type makes the attempt inappropriate.
            </p>
            <AsciiDiagram diagram={dunningFlowAscii} />
            <ul>
              <li>
                Configurable retry schedule per merchant, defaulting to retries on day 0, 3, 7, and 14.
              </li>
              <li>
                Smart retry heuristics: filter out hard declines and schedule retries within optimal card network processing windows to maximize recovery rates. Before creating a new retry attempt, reconcile any previous payment attempt that remains pending or unknown.
              </li>
              <li>
                Escalating communication cadence: initial email notification leading to in-app banners and optional SMS alerts.
              </li>
              <li>
                Grace period policy: keep subscriptions active or transition them to past-due status during active dunning attempts. Do not schedule a new attempt while a prior gateway attempt remains unresolved.
              </li>
            </ul>
          </section>

          <section>
            <h3>7. Webhook Delivery Service</h3>
            <p>
              Merchants provision application entitlements from webhooks, so delivery must be signed, idempotent, retryable, and safe under duplicates and reordering.
            </p>
            <ul>
              <li>
                Consumes subscription and invoice events from Kafka through a unified merchant delivery projection so webhook consumers do not depend on cross topic ordering. When strict ordering is part of the merchant contract, the delivery worker sends sequence N+1 only after sequence N has reached a terminal delivered or dead lettered state.
              </li>
              <li>
                Signs outgoing payloads with HMAC-SHA256 over the timestamp and exact serialized body, includes stable event IDs, and tracks delivery state per merchant endpoint so a retry cannot create a second logical delivery record.
              </li>
              <li>
                Retries failed deliveries using exponential backoff from 1 second up to 24 hours, routing permanently undeliverable messages to a dead letter queue.
              </li>
              <li>
                Accepts payment gateway webhooks through a separate verified ingress path that validates the provider signature, durably records the provider event ID, and applies invoice state changes idempotently.
              </li>
            </ul>
          </section>

          <section>
            <h3>8. Event Bus Design (Kafka)</h3>
            <p>
              Kafka decouples billing events from webhook delivery and downstream analytics. Subscription lifecycle events remain ordered per subscription by partitioning on subscription_id. Invoice events are partitioned by merchant_id for merchant-facing aggregation. A dedicated webhook projection can merge these sources into a merchant-facing stream, but consumers should still use event IDs and resource versions for deduplication and should not assume cross resource ordering unless the projection explicitly assigns a per-merchant sequence.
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
          <section>
            <h3>Service Interfaces and Domain Types</h3>
            <p>Use explicit domain types for subscription, pricing, payment, idempotency, and optimistic concurrency values so API contracts remain clear across services.</p>
            <CodeBlock language="typescript" code={billingServiceApi} />
          </section>
          <section>
            <h3>Create Subscription</h3>
            <p>Lead with idempotency because every mutating billing call carries an Idempotency-Key. When interviewers ask what happens if the scheduler retries a renewal, explain that the recurring invoice key is scoped to the subscription, billing period, and invoice kind. Proration and adjustment flows use their own logical keys so a legitimate mid cycle invoice cannot collide with the recurring renewal. Payment retries use a separate key per attempt, and a retry of the same logical attempt reuses that key. The API idempotency record protects request replay within its retention window, while the durable invoice and payment keys enforce the longer lived billing invariant.</p>
            <CodeBlock
              language="http"
              code={`POST /api/v1/subscriptions
Idempotency-Key: idem-sub-uuid-12345
Authorization: Bearer <merchant_api_key>

{
  "customer_id": "cus_xyz",
  "price_id": "price_pro_monthly",
  "payment_method_id": "pm_card_visa",
  "quantity": 1,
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
            <h3>Get Subscription</h3>
            <CodeBlock
              language="http"
              code={`GET /api/v1/subscriptions/sub_abc123
Authorization: Bearer <merchant_api_key>

Response: 200 OK
{
  "subscription_id": "sub_abc123",
  "status": "active",
  "current_period_start": "2026-03-29T00:00:00Z",
  "current_period_end": "2026-04-29T00:00:00Z",
  "quantity": 1,
  "currency": "USD",
  "event_version": 8
}`}
            />
          </section>
          <section>
            <h3>Get Invoice</h3>
            <CodeBlock
              language="http"
              code={`GET /api/v1/invoices/inv_002
Authorization: Bearer <merchant_api_key>

Response: 200 OK
{
  "invoice_id": "inv_002",
  "subscription_id": "sub_abc123",
  "status": "paid",
  "amount_due": 3500,
  "amount_paid": 3500,
  "currency": "USD"
}`}
            />
          </section>
          <section>
            <h3>Change Plan (with Proration)</h3>
            <CodeBlock
              language="http"
              code={`POST /api/v1/subscriptions/sub_abc123/plan-change
Idempotency-Key: idem-plan-change-uuid
If-Match: "7"

{
  "price_id": "price_enterprise_monthly",
  "proration_behavior": "create_prorations"
}

Response: 200 OK
{
  "subscription_id": "sub_abc123",
  "status": "active",
  "event_version": 8,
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
              code={`POST /api/v1/subscriptions/sub_abc123/cancel
Idempotency-Key: idem-cancel-uuid
If-Match: "8"

{
  "cancel_at_period_end": true
}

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
            <h3>Pause and Resume Subscription</h3>
            <CodeBlock
              language="http"
              code={`POST /api/v1/subscriptions/sub_abc123/pause
Idempotency-Key: idem-pause-uuid
If-Match: "8"

{
  "effective_at": "2026-04-01T00:00:00Z"
}

Response: 200 OK
{
  "subscription_id": "sub_abc123",
  "status": "paused",
  "event_version": 9
}

POST /api/v1/subscriptions/sub_abc123/resume
Idempotency-Key: idem-resume-uuid
If-Match: "9"

Response: 200 OK
{
  "subscription_id": "sub_abc123",
  "status": "active",
  "event_version": 10
}`}
            />
          </section>
          <section>
            <h3>Webhook Event</h3>
            <CodeBlock
              language="http"
              code={`POST https://merchant.com/webhooks/billing
Billing-Signature: t=1710000000,v1=abc123...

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
    tax_code      VARCHAR(64),
    active        BOOLEAN DEFAULT true,
    created_at    TIMESTAMPTZ NOT NULL
);

CREATE TABLE prices (
    price_id       UUID PRIMARY KEY,
    product_id     UUID NOT NULL REFERENCES products(product_id),
    unit_amount    BIGINT NOT NULL,          -- cents
    currency       VARCHAR(3) NOT NULL,
    billing_interval VARCHAR(16) NOT NULL,   -- 'month', 'year'
    interval_count INT DEFAULT 1,
    trial_period_days INT DEFAULT 0,
    billing_scheme VARCHAR(16) DEFAULT 'per_unit',  -- 'per_unit', 'tiered', 'metered'
    active         BOOLEAN DEFAULT true,
    created_at     TIMESTAMPTZ NOT NULL
);`}
            />
          </section>
          <section>
            <h3>PostgreSQL: Subscriptions</h3>
            <CodeBlock
              language="sql"
              code={`CREATE TABLE subscriptions (
    subscription_id       UUID PRIMARY KEY,
    merchant_id           UUID NOT NULL,
    customer_id           UUID NOT NULL,
    price_id              UUID NOT NULL REFERENCES prices(price_id),
    status                VARCHAR(20) NOT NULL,  -- trialing, active, past_due, paused, canceled, unpaid
    current_period_start  TIMESTAMPTZ NOT NULL,
    current_period_end    TIMESTAMPTZ NOT NULL,
    trial_end             TIMESTAMPTZ,
    cancel_at_period_end  BOOLEAN DEFAULT false,
    canceled_at           TIMESTAMPTZ,
    billing_anchor_day    SMALLINT,
    billing_anchor_time    TIME NOT NULL DEFAULT '00:00:00',
    billing_timezone       VARCHAR(64) NOT NULL DEFAULT 'UTC',
    billing_shard          SMALLINT NOT NULL, -- hash(subscription_id) % 64
    paused_at               TIMESTAMPTZ,
    resume_at               TIMESTAMPTZ,
    default_payment_method VARCHAR(64),
    event_version         INT NOT NULL DEFAULT 0,  -- optimistic concurrency (event sourcing)
    created_at             TIMESTAMPTZ NOT NULL,
    updated_at             TIMESTAMPTZ NOT NULL
);

CREATE INDEX idx_subscriptions_billing
    ON subscriptions(billing_shard, status, current_period_end, subscription_id);
CREATE INDEX idx_subscriptions_customer ON subscriptions(customer_id);`}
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
    amount_paid       BIGINT NOT NULL DEFAULT 0,
    currency          VARCHAR(3) NOT NULL,
    period_start      TIMESTAMPTZ NOT NULL,
    period_end        TIMESTAMPTZ NOT NULL,
    price_snapshot_json JSONB NOT NULL,      -- immutable effective price, quantity, currency, and tax inputs
    effective_payment_attempt_id UUID,       -- populated only for the effective successful payment
    invoice_kind      VARCHAR(32) NOT NULL,  -- renewal, proration, adjustment, manual
    source_event_id   UUID,                  -- source event when applicable, such as a plan change
    idempotency_key   VARCHAR(128) NOT NULL UNIQUE,   -- stable key for the logical invoice operation
    due_date          TIMESTAMPTZ,
    finalized_at      TIMESTAMPTZ,
    paid_at           TIMESTAMPTZ,
    created_at        TIMESTAMPTZ NOT NULL
);

-- A subscription may have multiple legitimate invoices within one billing period,
-- such as a recurring renewal plus one or more proration or adjustment invoices.
-- The logical operation key above provides idempotency without blocking those cases.
CREATE INDEX idx_invoices_subscription ON invoices(subscription_id, period_start);

CREATE TABLE invoice_line_items (
    line_item_id   UUID PRIMARY KEY,
    invoice_id     UUID NOT NULL REFERENCES invoices(invoice_id),
    description    TEXT NOT NULL,
    amount         BIGINT NOT NULL,          -- negative for credits, stored in minor units
    unit_amount    BIGINT NOT NULL,
    quantity       INT NOT NULL DEFAULT 1,
    currency       VARCHAR(3) NOT NULL,
    price_id       UUID,
    tax_code       VARCHAR(64),
    discount_amount BIGINT NOT NULL DEFAULT 0,
    tax_amount     BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE payment_attempts (
    payment_attempt_id      UUID PRIMARY KEY,
    invoice_id              UUID NOT NULL REFERENCES invoices(invoice_id),
    attempt_number          INT NOT NULL,
    gateway_idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    provider_payment_id     TEXT,
    provider_status         VARCHAR(64),
    status                   VARCHAR(20) NOT NULL, -- pending, unknown, succeeded, failed
    is_effective            BOOLEAN NOT NULL DEFAULT false,
    failure_code             VARCHAR(64),
    created_at               TIMESTAMPTZ NOT NULL,
    completed_at             TIMESTAMPTZ,
    UNIQUE (invoice_id, attempt_number)
);

-- Provider duplicate captures can both be recorded as succeeded, but only one
-- attempt may be marked effective for a given invoice.
CREATE UNIQUE INDEX idx_one_effective_success_per_invoice
    ON payment_attempts(invoice_id)
    WHERE status = 'succeeded' AND is_effective = true;

-- Keep the invoice's effective payment linked to a payment attempt for the same invoice.
CREATE UNIQUE INDEX idx_payment_attempt_invoice_pair
    ON payment_attempts(payment_attempt_id, invoice_id);

ALTER TABLE invoices
    ADD CONSTRAINT fk_invoice_effective_payment_attempt
    FOREIGN KEY (invoice_id, effective_payment_attempt_id)
    REFERENCES payment_attempts(invoice_id, payment_attempt_id);

CREATE TABLE gateway_events (
    provider_event_id TEXT PRIMARY KEY,
    event_type        VARCHAR(64) NOT NULL,
    payment_attempt_id UUID REFERENCES payment_attempts(payment_attempt_id),
    invoice_id        UUID REFERENCES invoices(invoice_id),
    payload_json           JSONB NOT NULL,
    received_at            TIMESTAMPTZ NOT NULL,
    processing_started_at  TIMESTAMPTZ,
    lease_expires_at       TIMESTAMPTZ,
    processed_at            TIMESTAMPTZ,
    status             VARCHAR(20) NOT NULL -- received, processing, processed, ignored
);

CREATE INDEX idx_gateway_events_processing ON gateway_events(status, received_at, processing_started_at);

CREATE TABLE payment_refunds (
    refund_id                UUID PRIMARY KEY,
    invoice_id               UUID NOT NULL REFERENCES invoices(invoice_id),
    payment_attempt_id       UUID NOT NULL REFERENCES payment_attempts(payment_attempt_id),
    gateway_refund_id        TEXT,
    refund_idempotency_key   VARCHAR(128) NOT NULL UNIQUE,
    amount                   BIGINT NOT NULL,
    currency                 VARCHAR(3) NOT NULL,
    reason                   VARCHAR(64) NOT NULL, -- duplicate_capture, customer_request, billing_correction
    status                   VARCHAR(20) NOT NULL, -- pending, succeeded, failed
    created_at               TIMESTAMPTZ NOT NULL,
    completed_at             TIMESTAMPTZ
);

CREATE INDEX idx_payment_refunds_invoice ON payment_refunds(invoice_id, created_at);

CREATE TABLE dunning_attempts (
    dunning_attempt_id UUID PRIMARY KEY,
    invoice_id         UUID NOT NULL REFERENCES invoices(invoice_id),
    attempt_number     INT NOT NULL,
    payment_attempt_id  UUID REFERENCES payment_attempts(payment_attempt_id),
    scheduled_at       TIMESTAMPTZ NOT NULL,
    started_at         TIMESTAMPTZ,
    status             VARCHAR(20) NOT NULL, -- scheduled, running, succeeded, failed, skipped
    failure_code       VARCHAR(64),
    created_at         TIMESTAMPTZ NOT NULL,
    UNIQUE (invoice_id, attempt_number)
);`}
            />
          </section>
          <section>
            <h3>PostgreSQL: Usage Records</h3>
            <CodeBlock
              language="sql"
              code={`CREATE TABLE usage_records (
    usage_record_id  UUID PRIMARY KEY,
    subscription_id  UUID NOT NULL REFERENCES subscriptions(subscription_id),
    metric_name      VARCHAR(128) NOT NULL,
    quantity         NUMERIC(20,6) NOT NULL,
    occurred_at      TIMESTAMPTZ NOT NULL,
    ingested_at      TIMESTAMPTZ NOT NULL,
    idempotency_key  VARCHAR(128) NOT NULL UNIQUE
);

CREATE INDEX idx_usage_records_period
    ON usage_records(subscription_id, metric_name, occurred_at);

CREATE TABLE usage_aggregates (
    subscription_id UUID NOT NULL REFERENCES subscriptions(subscription_id),
    metric_name     VARCHAR(128) NOT NULL,
    period_start    TIMESTAMPTZ NOT NULL,
    period_end      TIMESTAMPTZ NOT NULL,
    quantity        NUMERIC(20,6) NOT NULL,
    cutoff_at       TIMESTAMPTZ,
    finalized_at    TIMESTAMPTZ,
    PRIMARY KEY (subscription_id, metric_name, period_start)
);`}
            />
          </section>
          <section>
            <h3>PostgreSQL: API Idempotency</h3>
            <CodeBlock
              language="sql"
              code={`CREATE TABLE api_idempotency_keys (
    idempotency_key    VARCHAR(128) NOT NULL,
    merchant_id        UUID NOT NULL,
    request_hash       TEXT NOT NULL,
    status             VARCHAR(20) NOT NULL, -- processing, completed, failed
    resource_type      VARCHAR(32),          -- subscription, invoice, payment_attempt
    resource_id        UUID,
    response_json      JSONB,
    processing_started_at TIMESTAMPTZ,
    lease_expires_at   TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL,
    expires_at         TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (merchant_id, idempotency_key)
);

-- A processing record is reclaimed only after lease_expires_at. The request hash must
-- match a retry, otherwise return an idempotency conflict. A completed record stores the
-- original response so retries reproduce the same result. Internal billing operations also
-- retain their durable business idempotency keys beyond this request replay window.`}
            />
          </section>
          <section>
            <h3>PostgreSQL: Subscription Event Log</h3>
            <CodeBlock
              language="sql"
              code={`CREATE TABLE invoice_events (
    event_id          UUID PRIMARY KEY,
    invoice_id        UUID NOT NULL,
    event_type        VARCHAR(64) NOT NULL,
    event_data        JSONB NOT NULL,
    version           INT NOT NULL,          -- monotonic per invoice
    created_at        TIMESTAMPTZ NOT NULL,
    UNIQUE (invoice_id, version)
);

CREATE TABLE subscription_events (
    event_id          UUID PRIMARY KEY,
    subscription_id   UUID NOT NULL,
    event_type        VARCHAR(64) NOT NULL,
    event_data        JSONB NOT NULL,
    version           INT NOT NULL,          -- monotonic per subscription
    created_at        TIMESTAMPTZ NOT NULL,
    UNIQUE (subscription_id, version)
);

CREATE TABLE billing_scheduler_leases (
    lease_name             VARCHAR(64) PRIMARY KEY,
    scheduler_epoch        BIGINT NOT NULL,
    owner_region           VARCHAR(64) NOT NULL,
    owner_id               VARCHAR(128) NOT NULL,
    lease_expires_at       TIMESTAMPTZ NOT NULL,
    updated_at             TIMESTAMPTZ NOT NULL
);

CREATE TABLE billing_scheduler_checkpoints (
    billing_run_id         UUID NOT NULL,
    shard_id               INT NOT NULL,
    scheduler_epoch        BIGINT NOT NULL, -- fencing epoch for the active scheduler leader
    cursor_subscription_id UUID,
    updated_at             TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (billing_run_id, shard_id)
);

CREATE TABLE billing_outbox (
    outbox_id         UUID PRIMARY KEY,
    aggregate_type    VARCHAR(32) NOT NULL, -- subscription or invoice
    aggregate_id      UUID NOT NULL,
    event_id          UUID NOT NULL UNIQUE,
    topic             VARCHAR(128) NOT NULL,
    payload_json      JSONB NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL,
    published_at      TIMESTAMPTZ,
    attempt_count     INT NOT NULL DEFAULT 0,
    next_attempt_at   TIMESTAMPTZ
);

CREATE INDEX idx_billing_outbox_pending ON billing_outbox(published_at, next_attempt_at);

CREATE TABLE merchant_webhook_endpoints (
    endpoint_id       UUID PRIMARY KEY,
    merchant_id       UUID NOT NULL,
    callback_url      TEXT NOT NULL,
    secret_ref        VARCHAR(128) NOT NULL,
    active            BOOLEAN NOT NULL DEFAULT true,
    created_at        TIMESTAMPTZ NOT NULL
);

CREATE INDEX idx_webhook_endpoints_merchant ON merchant_webhook_endpoints(merchant_id, active);

CREATE TABLE webhook_endpoint_sequences (
    endpoint_id       UUID PRIMARY KEY REFERENCES merchant_webhook_endpoints(endpoint_id),
    next_sequence     BIGINT NOT NULL
);

CREATE TABLE webhook_deliveries (
    event_id          UUID NOT NULL,              -- globally unique source event ID
    merchant_id       UUID NOT NULL,
    endpoint_id       UUID NOT NULL REFERENCES merchant_webhook_endpoints(endpoint_id),
    delivery_sequence BIGINT NOT NULL,            -- allocated transactionally per endpoint
    status             VARCHAR(20) NOT NULL,      -- pending, delivered, dead_lettered
    attempt_count     INT NOT NULL DEFAULT 0,
    next_attempt_at   TIMESTAMPTZ,
    last_error        TEXT,
    delivered_at      TIMESTAMPTZ,
    PRIMARY KEY (event_id, endpoint_id),
    UNIQUE (endpoint_id, delivery_sequence)
);

CREATE INDEX idx_webhook_deliveries_due ON webhook_deliveries(endpoint_id, status, next_attempt_at);`}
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
            <h3>Relationship to Payment Gateway</h3>
            <p>
              The{" "}
              <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">
                Payment Gateway
              </Link>{" "}
              handles one time card charges such as authorize, capture, refund, and idempotency keys per payment request. The subscription billing platform orchestrates <em>when</em> to charge across billing periods, proration, and dunning retries. Each chargeable invoice finalization creates a payment attempt with a payment scoped idempotency key before calling the Payment Gateway. Billing workers respect provider rate limits with bounded concurrency and backpressure. A provider 429 response reschedules the existing attempt rather than creating a new attempt, and circuit breaking prevents an outage from generating a retry storm. If the gateway response times out, the platform treats the attempt as unresolved and reuses the same key for provider status lookup or retry while it remains valid until the provider outcome is known. Subscription state lives in the billing platform, while payment execution state lives in the Payment Gateway. Periodic reconciliation jobs match provider payment IDs with invoice and payment attempt records.
            </p>
          </section>
          <section>
            <h3>Payment Gateway Webhook Ingress</h3>
            <p>
              Payment completion is confirmed asynchronously by the external gateway. The inbound webhook path verifies authenticity, persists the provider event ID before applying the state transition, and treats duplicate deliveries as safe retries. Invoice state changes then flow back through the same event and outbox path used by other durable billing events.
            </p>
            <CodeBlock language="http" code={paymentGatewayWebhook} />
          </section>
          <section>
            <h3>Webhook Security</h3>
            <p>
              Webhook endpoints accept merchant controlled URLs, so delivery workers must validate destination configuration and use controlled egress. Store signing secrets in a secret manager, sign the exact serialized payload with a timestamp, enforce replay windows, and prevent DNS rebinding or access to private network addresses when resolving callback URLs. These controls protect both merchant data and the billing platform from forged events and unintended internal network access.
            </p>
          </section>
          <section>
            <h3>Credit Notes and Refunds</h3>
            <p>Billing corrections should create explicit credit notes or refund requests rather than mutating a finalized invoice amount in place. The billing platform records the adjustment, links it to the original invoice and payment, and calls the Payment Gateway with a stable refund idempotency key when money must be returned to the customer.</p>
          </section>
          <section>
            <h3>Revenue Recognition</h3>
            <p>
              Annual subscriptions paid upfront ($1200/year) require deferred revenue recognition of $100/month over
              12 months. The downstream accounting system consumes invoice-events to create recognition schedules.
              This remains out of scope for the billing platform but should be mentioned in staff interviews.
            </p>
          </section>
          <section>
            <h3>Tax Calculation</h3>
            <p>
              Integrate Stripe Tax, Avalara, or TaxJar for jurisdiction-aware tax line items. Tax is calculated at
              invoice finalization from the customer address, product tax code, and applicable tax rules. Store
              tax_amount as a separate line item for audit. If the tax service is unavailable or returns an ambiguous result,
              keep the invoice in draft and do not submit a payment attempt until tax inputs are resolved.
            </p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip the deeper staff-level trade-offs unless the interview reaches that level.</p>
                <ul className="minute-cut-list">
                  <li>Clarify scope: orchestrate billing while delegating card charges (5 min)</li>
                  <li>Model subscription as an event sourced state machine (6 min)</li>
                  <li>Enforce idempotency across scheduler, invoices, and payments (5 min)</li>
                  <li>Walk through proration math with concrete numbers (5 min)</li>
                  <li>Design dunning as a configurable retry schedule (4 min)</li>
                </ul>
              </li>
              <li>
                Clarify scope: we orchestrate recurring billing, while card processing is delegated to the{" "}
                <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">
                  Payment Gateway
                </Link>{" "}
                via one time charges per invoice.
              </li>
              <li>
                Model subscription as an event sourced state machine backed by{" "}
                <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">
                  Event Sourcing and CQRS
                </Link>{" "}
                with an append only log, optimistic concurrency, and a complete audit trail.
              </li>
              <li>
                Enforce idempotency at three layers: the scheduler period key, invoice creation, and payment gateway charge submission.
              </li>
              <li>
                Walk through proration math with concrete numbers because interviewers look for mid cycle upgrade scenarios.
              </li>
              <li>
                Design dunning as a configurable retry schedule with escalating communication rather than a single retry.
              </li>
              <li>
                Billing scheduler: shard subscriptions, checkpoint cursors, and stagger billing times to avoid thundering herd spikes.
              </li>
              <li>
                Webhooks: signed, idempotent, and retried with backoff so merchants can reliably provision entitlements from these events.
              </li>
              <li>
                Common pitfall: treating subscription billing like a simple cron and charge loop without proration, dunning, or exactly once guarantees.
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
            <h3>Event Sourcing vs CRUD for Subscription State</h3>
            <p>
              CRUD operations like <code>UPDATE subscriptions SET status = &apos;past_due&apos;</code> are simpler to implement but lose historical context. Billing disputes require reconstructing what plan was active on a specific historical date from audit logs. Event sourcing appends immutable events where current state is computed as a projection. The trade-off involves additional storage and slightly more complex read patterns, such as folding events or maintaining materialized views. For billing platforms, this complete audit trail is essential because financial regulators and accounting teams demand exact historical provenance.
            </p>
          </section>
          <section>
            <h3>Batch Billing vs Continuous Billing</h3>
            <p>
              Batch billing charges all due subscriptions in scheduled windows, which is simpler to reason about and gives predictable load spikes around the 5K TPS peak. Continuous billing charges each subscription near its exact anniversary, which smooths load but increases scheduler complexity. Hash based staggering can smooth the load further. For interviews, batch processing with sharding is the pragmatic starting point.
            </p>
          </section>
          <section>
            <h3>Immediate Cancel vs Cancel at Period End</h3>
            <p>
              Immediate cancellation simplifies the state machine, but the customer can lose paid for time and require
              refunds. Cancel at period end (⭐) lets the customer retain access until current_period_end. Apply a prorated
              refund when the product policy or applicable regulation requires it. The choice is a product and contract decision,
              so the platform should make the policy explicit rather than hard-coding one default.
            </p>
          </section>
          <section>
            <h3>Grace Period During Dunning vs Hard Cutoff</h3>
            <p>
              A hard cutoff transitions the subscription to PAST_DUE and revokes access immediately. This reduces revenue leakage
              but can increase churn from transient card failures. A grace period keeps access active during dunning retries and can
              improve recovery. The original workload assumption uses roughly 40% recovery for optimized retries. The behavior is
              configurable per merchant, and the entitlement service listens to subscription events to gate or restore access.
            </p>
          </section>
          <section>
            <h3>Building vs Buying Payment Processing</h3>
            <p>
              Avoid building a custom payment service provider during a billing system design interview. Delegate card network integration, PCI compliance, and 3D Secure verification to the{" "}
              <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">
                Payment Gateway
              </Link>. Focus your design on subscription orchestration, proration, dunning, and webhook delivery, which is where core billing platform complexity resides.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
