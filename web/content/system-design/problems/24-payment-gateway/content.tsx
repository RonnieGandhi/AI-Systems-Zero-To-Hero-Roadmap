import type { ProblemContent } from "@/content/content-types";
import Link from "@/components/link";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, stateMachineAscii } from "./ascii";

const capacityRows = [
  { metric: "Transactions / day", calculation: "Given (500M txn/day)", value: "500M" },
  { metric: "Transactions / sec", calculation: "Given", value: "~6,000 (peak 20K)" },
  { metric: "Avg transaction size", calculation: "Given (1 KB metadata per txn)", value: "1 KB (metadata)" },
  { metric: "Ledger entries / day", calculation: "500M txn x 2 entries (debit + credit)", value: "1B (2 entries per txn: debit + credit)" },
  { metric: "Ledger storage / day", calculation: "1B x 500 bytes", value: "500 GB" },
  { metric: "Ledger storage / year", calculation: "Given", value: "~180 TB" },
  { metric: "Active merchants", calculation: "Given (5M merchants)", value: "5M" },
];

const ftRows = [
  { concern: "Network failure with PSP", solution: "Mark the payment as pending while a background reconciliation job queries the PSP every minute. A network failure is never treated as an automatic decline." },
  { concern: "Service crash after PSP approval", solution: "The PSP sends an asynchronous webhook containing the authorization result. The webhook handler can create the missing payment record, while reconciliation catches any dropped or delayed events." },
  { concern: "Double charge prevention", solution: "Assign a unique idempotency key to every mutation. Duplicate attempts return the cached result of the first completed execution, while the PSP also receives a provider idempotency key." },
  { concern: "Partial failure (auth succeeded, capture failed)", solution: "Keep the payment in an appropriate pending state while the authorization hold remains valid for its provider defined lifetime. Background workers retry safely and alert on stuck captures." },
  { concern: "Database failover", solution: "Synchronous replication to an active standby can provide zero data loss within the configured failure model, with automated failover and recovery procedures." },
  { concern: "Webhook delivery failure", solution: "Retry deliveries using exponential backoff across 1 second, 2 seconds, 4 seconds, and up to 24 hours, while allowing merchants to poll payment status directly through the API." },
];

const kafkaEventDesign = `topics:
  payment-events:
    partitions: 64 # Partitioned by payment_id to maintain state transition ordering per payment
    retention: 90d # Retained for operational replay and downstream recovery
    producers:
      - payment-outbox-relay # Publishes committed payment state transitions after the database transaction
    consumers:
      - webhook-delivery-service
      - merchant-dashboard-indexer
      - payment-analytics-pipeline
    ordering_key: "payment_id"
    deduplication_key: "event_id"

  webhook-delivery:
    partitions: 32 # Partitioned by merchant_id to isolate tenant delivery queues
    producers:
      - webhook-delivery-service # Generates outbound HTTP delivery tasks
    consumers:
      - webhook-worker-pool # Executes HTTP dispatches with exponential backoff up to 24 hours

  settlement-events:
    partitions: 16 # Partitioned by merchant_id for batch settlement grouping
    producers:
      - settlement-service # Publishes daily captured payment aggregates
    consumers:
      - ledger-reconciliation-engine
      - payout-batch-system
      - financial-reporting-service

cluster_configuration:
  replication_factor: 3
  min_insync_replicas: 2
  producer_idempotence: true # Reduces duplicate Kafka records caused by producer retries. Consumers still dedupe by event_id
  dead_letter_queues:
    - payment-events-dlq
    - webhook-delivery-dlq

execution_paths:
  synchronous: "Idempotency check -> fraud evaluation -> PSP invocation -> PostgreSQL transaction for payment, ledger, audit, and outbox -> return final state when known"
  asynchronous: "Outbox relay publishes payment-events, merchant webhook delivery, daily settlement batch computation, and background ledger reconciliation"`;

const idempotencyFlowSql = `-- Atomic idempotency check, row level locking, and completion lifecycle
BEGIN TRANSACTION;

-- 1. Check existing key status and acquire an exclusive row level lock
SELECT status, response_code, response_body, request_hash, expires_at
FROM idempotency_keys
WHERE key = :idempotency_key AND merchant_id = :merchant_id
FOR UPDATE;

-- 2. If the record exists and status is 'completed', return the cached response.
-- 3. If the record exists with an unexpired 'in_flight' status, return HTTP 409 Conflict or hold until completion.
-- 4. If the reservation expired, reconcile the PSP outcome before taking ownership.
-- 5. If no record exists, insert an in flight reservation with a short bounded lease:
INSERT INTO idempotency_keys (merchant_id, key, request_hash, status, created_at, expires_at)
VALUES (:merchant_id, :idempotency_key, :request_hash, 'in_flight', NOW(), NOW() + INTERVAL '10 minutes');
-- A concurrent insert is rejected by the composite primary key. Re-read the row and compare request_hash before reuse.

COMMIT;

-- 6. Execute payment authorization or capture through the selected PSP adapter...

-- 7. Atomically persist the final response and mark the key as completed:
UPDATE idempotency_keys
SET status = 'completed',
    response_code = :response_code,
    response_body = :response_json,
    expires_at = GREATEST(expires_at, NOW() + INTERVAL '24 hours')
WHERE key = :idempotency_key AND merchant_id = :merchant_id;`;


const paymentApiSignatures = `type MoneyMinorUnits = number; // Nonnegative integer in the smallest currency unit
type CurrencyCode = string; // ISO 4217 code such as USD or EUR
type PaymentMethodToken = string; // Opaque PSP token reference
type PaymentId = string;
type IdempotencyKey = string;

type PaymentStatus =
  | "created"
  | "validated"
  | "authorized"
  | "pending"
  | "pending_capture"
  | "partially_captured"
  | "captured"
  | "settled"
  | "partially_refunded"
  | "refunded"
  | "voided"
  | "reversed"
  | "failed";

interface CreatePaymentRequest {
  amount: MoneyMinorUnits;
  currency: CurrencyCode;
  payment_method: PaymentMethodToken;
  capture?: boolean; // Set true for immediate capture or false for authorization only hold
  description?: string;
  metadata?: Record<string, string>;
  return_url?: string;
}

interface PaymentResponse {
  payment_id: PaymentId;
  status: PaymentStatus;
  amount: MoneyMinorUnits;
  currency: CurrencyCode;
  payment_method: PaymentMethodToken;
  created_at: string; // ISO 8601 timestamp
}

interface CapturePaymentRequest {
  amount?: MoneyMinorUnits; // Optional amount for partial capture; defaults to full authorized amount
}

interface RefundPaymentRequest {
  amount: MoneyMinorUnits;
  reason?: "duplicate" | "fraudulent" | "customer_request";
}

interface VoidPaymentRequest {
  reason?: "merchant_request" | "timeout_recovery" | "fraud_review";
}

interface WebhookPayload {
  provider: string;
  provider_event_id: string;
  version: number; // Internal monotonic payment state version for ordering
  event:
    | "payment.authorized"
    | "payment.captured"
    | "payment.failed"
    | "payment.refunded"
    | "payment.voided"
    | "payment.settled"
    | "payment.chargeback";
  payment_id: PaymentId;
  chargeback_id?: string;
  amount: MoneyMinorUnits;
  currency: CurrencyCode;
  timestamp: string; // ISO 8601 timestamp
}`;

const createPaymentHttp = `POST /api/v1/payments
Idempotency-Key: idem-uuid-12345
Authorization: Bearer <merchant_api_key>

{
  "amount": 10000,
  "currency": "USD",
  "payment_method": "tok_4242424242424242",
  "capture": true,
  "description": "Order #12345",
  "metadata": {"order_id": "ORD-12345"},
  "return_url": "https://merchant.com/payment/complete"
}

Response: 200 OK
{
  "payment_id": "pay_uuid",
  "status": "captured",
  "amount": 10000,
  "currency": "USD",
  "payment_method": "tok_4242...",
  "created_at": "2026-03-13T10:00:00Z"
}`;

const capturePaymentHttp = `POST /api/v1/payments/{payment_id}/capture
Idempotency-Key: capture-idem-uuid
Authorization: Bearer <merchant_api_key>

{
  "amount": 10000
}`;

const refundPaymentHttp = `POST /api/v1/payments/{payment_id}/refund
Idempotency-Key: refund-idem-uuid
Authorization: Bearer <merchant_api_key>

{
  "amount": 5000,
  "reason": "customer_request"
}`;

const voidPaymentHttp = `POST /api/v1/payments/{payment_id}/void
Idempotency-Key: void-idem-uuid
Authorization: Bearer <merchant_api_key>

{
  "reason": "merchant_request"
}`;

const webhookHttp = `POST https://merchant.com/webhooks/payment
X-Signature-SHA256: e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855

{
  "provider": "stripe",
  "provider_event_id": "evt_123",
  "version": 4,
  "event": "payment.captured",
  "payment_id": "pay_uuid",
  "amount": 10000,
  "currency": "USD",
  "timestamp": "2026-03-13T10:00:01Z"
}`;

const paymentsTableSql = `CREATE TABLE payments (
    payment_id      UUID PRIMARY KEY,
    merchant_id     UUID NOT NULL,
    amount          BIGINT NOT NULL,          -- In cents
    currency        VARCHAR(3) NOT NULL,
    status          VARCHAR(24) NOT NULL,     -- created, validated, authorized, pending, pending_capture, partially_captured, captured, settled, partially_refunded, refunded, voided, reversed, failed
    payment_method  VARCHAR(64),              -- Token reference
    capture_method  VARCHAR(20),              -- 'automatic' or 'manual'
    description     TEXT,
    metadata        JSONB,
    psp_reference   VARCHAR(128),             -- External PSP transaction ID used for webhook/reconciliation lookup
    psp_name        VARCHAR(64),              -- Processor handling the transaction
    failure_reason  TEXT,
    idempotency_key VARCHAR(128),
    version         BIGINT NOT NULL DEFAULT 0,
    created_at      TIMESTAMP NOT NULL,
    updated_at      TIMESTAMP NOT NULL,
    UNIQUE (merchant_id, idempotency_key),
    UNIQUE (psp_name, psp_reference)
);
CREATE INDEX idx_merchant ON payments (merchant_id, created_at DESC);
CREATE INDEX idx_status ON payments (status);`;

const idempotencyTableSql = `CREATE TABLE idempotency_keys (
    merchant_id     UUID NOT NULL,
    key             VARCHAR(128) NOT NULL,
    request_hash    VARCHAR(64) NOT NULL,     -- SHA-256 hash of normalized request body
    status          VARCHAR(20) NOT NULL,     -- 'in_flight', 'completed'
    response_code   INT,
    response_body   JSONB,
    created_at      TIMESTAMP NOT NULL,
    expires_at      TIMESTAMP NOT NULL,      -- In flight lease; completed responses are retained for 24 hours
    PRIMARY KEY (merchant_id, key)
);
CREATE INDEX idx_idempotency_created ON idempotency_keys (created_at);
CREATE INDEX idx_idempotency_expiry ON idempotency_keys (expires_at);`;

const ledgerAccountsTableSql = `CREATE TABLE ledger_accounts (
    account_id      UUID PRIMARY KEY,
    merchant_id     UUID,
    account_type    VARCHAR(32) NOT NULL,
    currency        VARCHAR(3) NOT NULL,
    balance         BIGINT NOT NULL DEFAULT 0,
    updated_at      TIMESTAMP NOT NULL,
    UNIQUE (merchant_id, account_type, currency)
);`;

const ledgerTableSql = `CREATE TABLE ledger_entries (
    entry_id        BIGSERIAL PRIMARY KEY,
    payment_id      UUID NOT NULL REFERENCES payments(payment_id),
    account_id      UUID NOT NULL REFERENCES ledger_accounts(account_id),
    entry_type      VARCHAR(10) NOT NULL CHECK (entry_type IN ('debit', 'credit')),
    amount          BIGINT NOT NULL CHECK (amount > 0), -- In cents
    currency        VARCHAR(3) NOT NULL,
    balance_after   BIGINT,                   -- Running balance for the account
    description     TEXT,
    created_at      TIMESTAMP NOT NULL
);
CREATE INDEX idx_account ON ledger_entries (account_id, created_at);
CREATE INDEX idx_payment ON ledger_entries (payment_id);
-- Accounting Invariant: sum of debits = sum of credits per payment_id`;

const auditLogTableSql = `CREATE TABLE payment_audit_log (
    log_id          BIGSERIAL PRIMARY KEY,
    payment_id      UUID NOT NULL REFERENCES payments(payment_id),
    old_status      VARCHAR(20),
    new_status      VARCHAR(20),
    actor           VARCHAR(64),              -- 'system', 'merchant', 'psp'
    details         JSONB,
    created_at      TIMESTAMP NOT NULL
);
-- Application roles have INSERT and SELECT permissions only; UPDATE and DELETE are denied.`;

const paymentOutboxTableSql = `CREATE TABLE payment_outbox (
    outbox_id       BIGSERIAL PRIMARY KEY,
    payment_id      UUID NOT NULL REFERENCES payments(payment_id),
    version         BIGINT NOT NULL,
    event_id        UUID NOT NULL UNIQUE,
    event_type      VARCHAR(64) NOT NULL,
    payload         JSONB NOT NULL,
    created_at      TIMESTAMP NOT NULL,
    published_at    TIMESTAMP NULL,
    UNIQUE (payment_id, version)
);
CREATE INDEX idx_unpublished ON payment_outbox (published_at, created_at);`;

const kafkaTopicsYaml = `topics:
  payment-events:
    purpose: Disseminates payment state transitions to downstream indexing and analytics services
  webhook-delivery:
    purpose: Buffers outbound webhook delivery payloads for merchant notification workers
  settlement-events:
    purpose: Streams captured transactions to the daily settlement aggregation pipeline`;

const commonApiErrors = buildApiErrors(["payment"], []);
export const content: ProblemContent = {
  slug: "24-payment-gateway",
  quickCard: {
    kind: "hld",
    archetype: "A correctness-first money path where nothing may double charge. Idempotency keys at every layer and an ACID PostgreSQL ledger as the source of truth.",
    decisions: [
      { choice: "Idempotency keys enforced at API, PSP and database layers", why: "`SELECT FOR UPDATE` serializes retries, a stable provider key guards the PSP call, and a unique constraint is the last barrier." },
      { choice: "Authorize then capture instead of a direct charge", why: "A cancelled order needs only a void, not a refund. It also allows partial capture and fraud checks first." },
      { choice: "Pending state on PSP timeouts, never an automatic decline", why: "An ambiguous outcome waits for reconciliation to query the PSP, so no uncertain charge is blindly replayed on another provider." },
      { choice: "Append-only double entry ledger in PostgreSQL", why: "Debits equal credits per payment and corrections are offsetting reversals. Cassandra lacks the relational constraints and transactions." },
      { choice: "PSP adapters behind a router with circuit breakers", why: "One `PaymentProvider` interface hides Stripe and Adyen. A breaker diverts to a backup for 60 seconds after 5 consecutive 5xx errors." },
    ],
    numbers: [
      { label: "transactions per day", value: "500M" },
      { label: "peak transactions per second", value: "20K" },
      { label: "authorization p99 latency target", value: "< 500ms" },
      { label: "ledger storage per year", value: "~180 TB" },
    ],
    failures: [
      { what: "The service crashes after the PSP approves", fix: "The PSP webhook creates the missing record, and reconciliation matches PSP authorizations to the ledger to void or backfill orphans." },
      { what: "Capture fails after authorization succeeded", fix: "Hold the payment in `pending_capture` while the authorization is valid, retry with the provider idempotency key, and alert on stuck captures." },
      { what: "Redis failover lets duplicate charges through", fix: "Halt payouts, refund the duplicates, and treat the durable PostgreSQL idempotency table as the source of truth over Redis." },
    ],
    followUps: [
      "How do you keep raw card numbers out of gateway servers and limit PCI scope?",
      "How does daily reconciliation against PSP settlement files work?",
      "How do you stop a duplicate chargeback webhook debiting the merchant twice?",
    ],
  },
  stars: 4,
  category: "fintech-payments",
  difficulty: "medium",
  companies: ["Stripe", "PayPal", "Square", "Adyen", "Apple"],
  apiErrorDomains: ["payment"],
  relatedConcepts: ["11-distributed-transactions-2pc-vs-saga", "07-cap-theorem-and-consistency-models", "25-circuit-breaker-retries-and-bulkheads", "32-api-contract-and-integration-design", "38-multi-region-and-disaster-recovery", "42-transaction-isolation-and-mvcc"],
  seniorDepth: {
    slug: "24-payment-gateway",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Focus on the money path where interviewers evaluate idempotency keys, authorize and capture workflows, double charge prevention, and reconciliation. Never store raw PAN in gateway application services and clarify PCI scope boundaries.",
      arch50: "Add multi PSP routing, partial failure handling when authorization succeeds but capture fails, double entry ledger bookkeeping, and webhook idempotency.",
      arch75: "Staff level topics include settlement vs authorization timing, chargeback lifecycle management, multi currency FX hedging, and audit trails for financial regulators.",
    },
    preamble: {
      prompt: "Design a payment gateway that processes card payments for merchants. Support authorization, capture, refunds, and voids. Integrate with external payment service providers (PSPs) like Stripe or Adyen. Ensure no double charging and provide reconciliation with PSP settlement files.",
      clarifyingQuestions: [
        {
          question: "Authorization only or authorize and capture in one step?",
          why: "Two phase authorize and capture is standard for e commerce with delayed fulfillment, whereas single step capture suits instant digital goods. This distinction dictates state machine complexity.",
        },
        {
          question: "What's the transaction volume and peak TPS?",
          why: "20K TPS peak drives async webhook processing, idempotency store sharding, and PSP rate limit handling.",
        },
        {
          question: "Do we hold funds or pass through to merchant accounts?",
          why: "A marketplace platform model requires a double entry ledger and split payouts, whereas pass through routing lets the PSP handle downstream settlement directly.",
        },
        {
          question: "Which PCI scope are we targeting?",
          why: "Choosing between SAQ A tokenization redirects and SAQ D card data storage determines whether our infrastructure ever handles primary account numbers directly.",
        },
      ],
      inScope: [
        "Authorize, capture, void, refund APIs",
        "Idempotency key handling",
        "PSP adapter layer (Stripe/Adyen)",
        "Internal ledger (double entry)",
        "Reconciliation with PSP settlement files",
        "Webhook ingestion from PSPs",
        "Transactional outbox for payment event publication",
      ],
      outOfScope: [
        "Fraud ML model training (mention rules engine + 3DS)",
        "Merchant onboarding/KYC",
        "Chargeback dispute workflow (mention as async process)",
        "Building a PSP from scratch",
      ],
      assumptions: [
        "500M transactions/day (~6K avg TPS, 20K peak)",
        "Use PSP hosted tokenization where possible so raw PAN bypasses gateway application services. An internal vault remains separately PCI scoped",
        "99.99% availability for payment API while background reconciliation can lag up to 24 hours",
        "USD primary currency with multi currency handling delegated via PSP foreign exchange",
      ],
    },
    probes: [
      {
        question: "How do idempotency keys prevent double charging on client retry?",
        answer: "The client sends a unique Idempotency-Key header with every payment mutation. The gateway evaluates the idempotency store using Redis as the fast path and a durable PostgreSQL table as the source of truth. If Redis is unavailable, the gateway falls back to PostgreSQL. If the key exists with a completed response, the gateway returns the cached response including the original HTTP status code and body. If the key exists with an in flight status, it returns HTTP 409 Conflict or holds the connection until completion. If the key is new, the gateway reserves it transactionally, executes the payment workflow, persists the final result atomically, and releases the reservation. Completed idempotency results are retained for at least 24 hours, while in flight reservations use a much shorter lease so crashed workers do not block retries indefinitely. After that lease expires, a retry first reconciles the PSP outcome before taking ownership. Idempotency also validates the full request fingerprint including amount, merchant identifier, and operation rather than relying only on the key string. Reusing a key with altered parameters returns HTTP 400 Bad Request.",
        level: "senior",
      },
      {
        question: "Walk through authorize and capture workflows and explain what happens if capture fails after authorization succeeds.",
        answer: "During authorization, the gateway holds funds on the card issuer side, creates a PaymentIntent in the AUTHORIZED state, and records a ledger entry debiting auth_hold and crediting pending. During capture within the provider defined authorization window, the gateway calls the PSP capture API with a stable provider idempotency key, transitions the payment state to CAPTURED, and records a ledger entry debiting pending and crediting merchant_balance. Partial capture is supported, such as capturing $80 against a $100 authorization. If capture times out, the gateway first queries the PSP using the same payment reference before retrying. Safe retries use the provider idempotency key, while an ambiguous outcome remains pending until reconciliation resolves it. If authorization succeeded with the PSP but our database write failed, a reconciliation job matches the PSP authorization list against the internal ledger so that orphaned authorizations are voided or backfilled. The gateway never automatically captures without an explicit merchant trigger or fulfillment event.",
        level: "senior",
      },
      {
        question: "How do you integrate multiple PSPs without duplicating business logic?",
        answer: "Use the Adapter pattern with a unified PaymentProvider interface declaring authorize(), capture(), refund(), and void() methods. Each PSP adapter translates calls into Stripe or Adyen API requests and normalizes responses into an internal PaymentResult enum. A routing layer selects the provider based on merchant configuration, card bank identification number (BIN) for local acquiring, cost optimization, or automated failover when a primary provider suffers outages. Failover never replays an uncertain charge without first resolving the original provider outcome. A dedicated circuit breaker monitors each PSP, diverting traffic to a backup provider for 60 seconds after 5 consecutive 5xx errors. Adapters return normalized results to the orchestrator, which writes the authoritative payment state and ledger records. Webhook handlers remain PSP specific for HMAC signature verification, then translate valid callbacks into internal state changes. The resulting payment transition and its outbox event are persisted in the same PostgreSQL transaction.",
        level: "senior",
      },
      {
        question: "Describe the reconciliation process with PSP settlement files.",
        answer: "The reconciliation engine runs as a daily batch pipeline when the PSP delivers settlement CSV or SFTP files containing transaction ID, gross amount, processing fees, net settlement, status, and settlement date. It first matches records by PSP transaction ID against internal ledger entries and flags fee drift or records missing on either side. It then aggregates net settlement totals against merchant balance credits and finally generates an exception report for the finance team. Unmatched PSP rows are investigated for dropped webhooks, while unmatched ledger rows are evaluated for chargebacks or settlement holds. Reconciliation runs are idempotent, partitioned by settlement date and PSP identifier, targeting a 99.9% automated match rate with a manual review queue for discrepancies exceeding $1.",
        level: "staff",
      },
      {
        question: "How does the internal ledger work and why double entry?",
        answer: "Every fund transfer generates balanced debit and credit entries whose totals match in the applicable currency. Core accounts include auth_hold, pending, merchant_balance, platform_fee, and refund_reserve. For example, capturing a $100 payment debits pending for $100, credits merchant_balance for $97, and credits platform_fee for $3. The ledger table is strictly immutable and append only with no UPDATE or DELETE permissions, handling corrections entirely through offsetting reversal entries. Materialized account balances are stored separately and updated in the same transaction, so balance reads do not require scanning the ledger history. This structure provides the complete audit trail for financial reporting and regulatory review. The internal ledger operates independently from PSP balances, serving as the definitive source of truth for merchant payouts while PSP settlement files confirm external fund movements.",
        level: "staff",
      },
      {
        question: "What breaks with partial failures when the PSP succeeds but our service fails, or vice versa?",
        answer: "Partial failures are handled by making the internal database transaction authoritative and treating external PSP outcomes as a coordinated saga. If authorization succeeds but the internal write fails, reconciliation identifies the orphan authorization and either backfills the internal state or voids the authorization when appropriate. If the database commits but the PSP call fails before an external outcome is known, the payment remains pending and no ledger movement is finalized. If capture succeeds but the internal update fails, the provider webhook and reconciliation path backfill the missing state. If the database records a capture intent but the PSP call fails, the payment moves to PENDING_CAPTURE for safe retry workers. The gateway returns a final success only after both the PSP outcome and corresponding internal durable state are known, while ambiguous outcomes remain pending until reconciliation resolves them.",
        level: "staff",
      },
      {
        question: "What data can be stored under PCI scope and where is it isolated?",
        answer: "The gateway must never store primary account numbers (PAN), CVV security codes, or full magnetic track data. In the preferred PSP hosted tokenization flow, client side SDKs such as Stripe Elements or Adyen Drop in send sensitive cardholder data directly to the PSP vault, while our application stores only the non sensitive PSP token, last 4 digits, card brand, and expiration month and year. If an internal tokenization vault is used instead, that vault remains a separately PCI scoped environment and raw card data never reaches ordinary gateway services. Application logs automatically mask PAN patterns, and dedicated Hardware Security Modules (HSM) manage internal encryption keys. The exact SAQ eligibility and compliance obligations depend on the integration, validation, and merchant environment, so hosted tokenization can reduce scope but does not by itself guarantee a particular SAQ classification.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Single PSP with Synchronous Flow",
        description: "Monolithic service paired with a PostgreSQL ledger, using a Stripe only adapter, synchronous authorization and capture calls, idempotency keys stored in Redis, and webhooks processed inline.",
        components: [
          "Monolith",
          "PostgreSQL ledger",
          "Redis idempotency",
          "Stripe adapter",
          "Webhook endpoint",
        ],
        trigger: "Webhook processing backlogs during traffic peaks, requiring asynchronous execution and a secondary PSP for automated failover.",
      },
      {
        phase: "Phase 2: Multi PSP Routing with Asynchronous Pipeline",
        description: "Separation of payment and ledger microservices connected via Kafka for PaymentEvents, multi PSP routing equipped with circuit breakers, nightly batch reconciliation, and an outbox pattern for payment event publication.",
        components: [
          "Payment service",
          "Ledger service",
          "Kafka",
          "PSP router",
          "Reconciliation batch",
          "Outbox pattern",
        ],
        trigger: "Regulatory compliance audits demanding immutable audit logs and settlement delays blocking merchant payouts.",
      },
      {
        phase: "Phase 3: Global Marketplace Platform",
        description: "Multi currency double entry ledger with foreign exchange snapshots, split payout support for marketplaces, streaming real time reconciliation, chargeback reserve accounts, and multi region active passive deployments with sticky merchant routing.",
        components: [
          "Multi currency ledger",
          "Split payout engine",
          "Streaming reconciliation",
          "Chargeback reserve",
          "Multi region failover",
        ],
        trigger: "Cross border transaction volume exceeding 30% alongside single currency settlement bottlenecks.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Payment API availability",
          target: "99.99%",
          rationale: "Revenue blocking path allowing about 4.3 minutes of downtime in a 30 day month",
        },
        {
          metric: "Auth p99 latency",
          target: "< 500ms",
          rationale: "Includes PSP network round trip while the user waits at checkout",
        },
        {
          metric: "Idempotency correctness",
          target: "100%",
          rationale: "Zero tolerance for double charges across all transaction retries",
        },
        {
          metric: "Reconciliation auto-match rate",
          target: "> 99.9%",
          rationale: "Manual exception queues become unsustainable above 50 million monthly transactions",
        },
      ],
      incidents: [
        {
          scenario: "PSP outage during peak retail traffic",
          detection: "Circuit breaker transitions to open state when PSP authorization error rate exceeds 5%, confirmed by external PSP health status",
          mitigation: "Automatically fail over new authorizations to secondary PSP, enqueue capture operations for background retry, request authorization hold extensions through PSP emergency support, and return payment temporarily unavailable rather than risking duplicate charges",
        },
        {
          scenario: "Duplicate charges reported by merchants",
          detection: "Spike in merchant support tickets and reconciliation detecting identical idempotency keys associated with duplicate ledger entries",
          mitigation: "Halt scheduled payouts, identify root causes such as Redis failover split brain, issue automated refunds for duplicate charges, and review Redis cluster failover parameters",
        },
        {
          scenario: "Webhook delivery storm following PSP maintenance",
          detection: "Kafka consumer lag exceeding 1 million messages with stale payment statuses displayed on merchant dashboards",
          mitigation: "Scale webhook consumer worker pools horizontally, deduplicate payloads by PSP event ID, prioritize critical capture and failure events over informational updates, and backfill missing state via reconciliation if lag exceeds 4 hours",
        },
      ],
      costDrivers: [
        "PSP interchange and scheme fees representing 2% to 3% of total gross merchandise value as the dominant operational cost",
        "PostgreSQL append only ledger storage growing at approximately 500 GB per day under 500 million daily transactions",
        "Reconciliation compute resources where daily batch processing jobs exceed real time API infrastructure costs",
      ],
      multiRegion: "An active passive topology where the primary region handles all write transactions while the secondary region serves read only merchant dashboard queries. Payment state must never split across regions to prevent dual-writes to external PSPs. Failover relies on DNS routing updates and replaying unacknowledged PSP webhooks, with merchant payout batch jobs running strictly in the primary region.",
    },
  },
  title: "Design a Payment Gateway (Handling ACID Transactions)",
  order: 24,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer about payment processing, refunds, and idempotency requirements. PCI scope boundaries and multi currency are typical follow ups.</p>
          <ul>
            <li><strong>Process payments</strong>: Accept payments through credit cards, debit cards, bank transfers, and digital wallets such as Apple Pay and Google Pay.</li>
            <li><strong>Authorize and capture</strong>: Support both two phase payment flows that authorize a hold before capturing funds and single step direct charges.</li>
            <li><strong>Refunds</strong>: Process full and partial refunds with balance adjustments against original transactions.</li>
            <li><strong>Recurring payments</strong>: Support integration hooks for subscription billing and scheduled automatic debits. Detailed subscription lifecycle management is covered separately.</li>
            <li><strong>Multi currency</strong>: Accept presentment currency from customers and settle in merchant local currency with exchange rate conversion.</li>
            <li><strong>Tokenization</strong>: Replace card details with non reversible vault tokens inside the appropriate PCI scoped tokenization boundary.</li>
            <li><strong>Webhooks</strong>: Deliver real time notifications of payment status changes to merchant endpoints.</li>
            <li><strong>Retry failed payments</strong>: Automatically retry transient network errors with exponential backoff.</li>
            <li><strong>Double entry ledger</strong>: Maintain immutable debit and credit bookkeeping records for every fund movement.</li>
            <li><strong>Merchant dashboard</strong>: Provide transaction histories, settlement reports, chargeback management, and payment analytics.</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will care most about effectively once payment processing and ACID guarantees on this problem. Latency matters, but correctness and auditability come first, so emphasize that distinction before drawing the state machine.</p>
          <ul>
            <li><strong>ACID and effectively once charges</strong>: Guarantee strong consistency for each payment while idempotency keys prevent duplicate requests from creating a second charge.</li>
            <li><strong>High availability</strong>: Achieve 99.99% availability because gateway downtime directly blocks merchant revenue.</li>
            <li><strong>Low latency</strong>: Target a final synchronous authorization response within 2 seconds under normal provider conditions, while unresolved provider calls can enter a pending state after a bounded timeout.</li>
            <li><strong>Security</strong>: Use TLS 1.3 in transit and AES-256 at rest for protected application data, while keeping raw cardholder data inside the designated tokenization boundary.</li>
            <li><strong>Idempotency</strong>: Ensure identical payment requests submitted multiple times produce one effective financial operation and return the same durable result.</li>
            <li><strong>Auditability</strong>: Record every state change in an immutable append only log for financial compliance and regulatory audits.</li>
            <li><strong>Scalability</strong>: Support sustained throughput of 6,000 transactions per second with peaks reaching 20,000 transactions per second.</li>
            <li><strong>Fault tolerance</strong>: Tolerate sudden datacenter and PSP provider outages without losing acknowledged transactional state or creating inconsistent account balances.</li>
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
          <p>Run this math before you size the ledger database. TPS and transaction log growth tell you storage requirements and how long you must retain audit records.</p>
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
            <p className="text-sm text-muted">In the room: state idempotency keys and authorize then capture before diving into PCI details.</p>
          </div>
          <p>
            Walk your interviewer through the diagram by payment lifecycle. Merchants submit payment requests with idempotency keys, and the payment orchestrator executes a durable state machine backed by ACID persistence.
            Card data is tokenized so raw PANs never reach gateway application servers. Authorization and capture run through PSP adapters, while settlements and provider callbacks are reconciled asynchronously through durable event processing.
            Every durable state transition is recorded in the audit log, and every financial movement is recorded in the ledger. The same PostgreSQL transaction that records the durable payment result, financial ledger entries, and audit event also writes the payment outbox record that later publishes the event to Kafka.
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
            <h3>Payment Orchestrator: Core State Machine</h3>
            <p>Idempotency, the payment state machine, and reconciliation are the three pillars interviewers probe.</p>
            <p>The orchestrator coordinates the entire payment lifecycle, ensuring that every state transition remains durable, auditable, and strictly transactional.</p>
            <AsciiDiagram diagram={stateMachineAscii} />
            <p>
              A payment advances through a deterministic state machine where every durable transition executes within a PostgreSQL transaction alongside the immutable audit log and payment outbox record. Every client mutation includes an <code>Idempotency-Key</code> header. Before initiating any payment action, the orchestrator verifies whether the key has already been evaluated. If the key already has a completed result, the gateway returns that cached response immediately.
            </p>
          </section>
          <section>
            <h3>Idempotency: Critical Design Decision</h3>
            <p>Idempotency keys ensure that network retries and duplicate API invocations never produce multiple financial charges.</p>
            <CodeBlock language="sql" code={idempotencyFlowSql} />
            <p><strong>Why this matters</strong>: If a merchant server experiences a network timeout or crashes after submitting a charge but before receiving the gateway response, the client will retry the request. Idempotency guarantees that retries return the cached result rather than creating a duplicate financial charge.</p>
          </section>
          <section>
            <h3>Tokenization Service (Card Vault)</h3>
            <p>Raw primary account numbers never touch gateway application servers. When the payment page uses a qualifying PSP hosted tokenization flow, the gateway may be eligible for SAQ A treatment, subject to the exact integration and validation requirements.</p>
            <ul>
              <li><strong>Vault isolation</strong>: Securely store sensitive cardholder data including PAN and CVV in a physically segregated, PCI compliant card vault.</li>
              <li><strong>Token exchange</strong>: Client side SDKs submit card data directly to the tokenization vault, which encrypts values using AES-256 in an HSM backed key store and returns an opaque reference token such as <code>tok_4242424242424242</code>.</li>
              <li><strong>Compliance boundary</strong>: Only the isolated tokenization vault handles raw card data. Downstream services receive opaque tokens, while the exact PCI scope depends on the integration and validation model.</li>
              <li><strong>Hardware security modules</strong>: Keep encryption keys inside dedicated HSM devices under a policy that prevents key export and limits direct key exposure.</li>
            </ul>
          </section>
          <section>
            <h3>Fraud Detection Engine</h3>
            <p>Fraud scoring evaluates transactions inline during the authorization phase so that suspicious payments are blocked before funds are reserved or moved.</p>
            <ul>
              <li><strong>Real time evaluation</strong>: Complete inline risk scoring under 100 milliseconds using velocity caps such as more than 5 transactions in one minute, geographic anomalies, and reputation lookups against known fraudulent IP addresses and device fingerprints.</li>
              <li><strong>Machine learning scoring</strong>: Score payments against models trained on historical chargeback data, evaluating features including transaction amount, merchant category, device age, and behavioral patterns.</li>
              <li><strong>Configurable rules engine</strong>: Allow merchants to define custom risk thresholds, such as requiring 3D Secure verification for transactions exceeding $10,000.</li>
            </ul>
          </section>
          <section>
            <h3>Payment Processor Connector (PSP Router)</h3>
            <p>The processor connector manages integrations across multiple PSPs such as Stripe and Adyen, optimizing routing choices while preventing duplicate external charges during failover.</p>
            <ul>
              <li><strong>Smart routing</strong>: Dynamically select the optimal payment processor for each transaction based on card network, geographic acquiring costs, historical authorization success rates, and interchange fees.</li>
              <li><strong>Automated failover</strong>: If the primary provider fails before the request outcome is accepted, route the request to a secondary provider. If a timeout leaves the outcome ambiguous, query the primary provider or reconciliation state first. Never blindly replay an uncertain charge against another PSP.</li>
              <li><strong>Intelligent retry handling</strong>: Distinguish soft declines such as temporary insufficient funds for scheduled retries after 24 hours from hard declines such as lost or stolen cards that must never be retried. PSP idempotency keys protect safe retries within the same provider, while ambiguous outcomes require a provider status check before another external charge is attempted.</li>
            </ul>
          </section>
          <section>
            <h3>Ledger Service: Double Entry Bookkeeping</h3>
            <p>Every financial movement posts balanced entries to an immutable double entry ledger, while non monetary state transitions are captured in the audit log. This separation preserves strict financial auditability without creating ledger entries for purely operational state changes.</p>
            <p>Every financial movement creates balanced debit and credit entries whose totals match in the applicable currency. For example, a $100 capture can debit pending for $100, credit merchant balance for $97, and credit platform fee revenue for $3. The ledger is append only and strictly immutable, so adjustments require explicit reversal records rather than modifications. A background reconciliation job continuously verifies that debits equal credits across the platform.</p>
          </section>
          <section>
            <h3>Settlement Service</h3>
            <p>The settlement service aggregates captured payments and reconciles net balances with banking networks asynchronously on scheduled payout cycles.</p>
            <ul>
              <li><strong>Settlement schedules</strong>: Aggregate captured payments per merchant on standard T+1 or T+2 schedules for batch payout processing.</li>
              <li><strong>Net settlement calculation</strong>: Calculate merchant payouts using the formula <code>payout = sum(captures) - sum(refunds) - sum(fees)</code>.</li>
              <li><strong>Automated payouts</strong>: Execute daily batch jobs to aggregate net balances and dispatch bank transfers over Automated Clearing House (ACH) or SWIFT rails.</li>
            </ul>
          </section>
          <section>
            <h3>Webhook Delivery Service</h3>
            <p>Merchants receive payment status notifications asynchronously through signed webhooks backed by persistent retry queues and idempotency guards. Delivery is at least once and can arrive out of order, so merchants use the payment version or provider event ID to process state changes safely.</p>
            <ul>
              <li><strong>Event consumption</strong>: Consumes state changes from the Kafka <code>payment-events</code> topic and enqueues outbound HTTP POST requests to configured merchant callback URLs.</li>
              <li><strong>Cryptographic signing</strong>: Signs each payload with an HMAC-SHA256 signature using a shared merchant secret so recipients can verify request authenticity and prevent spoofing.</li>
              <li><strong>Exponential backoff</strong>: Retries failed deliveries with exponential backoff ranging from 1 second up to 24 hours, while allowing merchants to poll payment status endpoints directly if delivery fails.</li>
              <li><strong>Delivery idempotency</strong>: Dedupes delivery tasks by the provider and provider event ID pair so repeated provider retries do not trigger duplicate webhook deliveries, while distinct partial captures remain deliverable.</li>
            </ul>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>The event bus decouples real time payment processing from downstream notification and reconciliation systems while buffering large traffic bursts.</p>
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
            <h3>Payment Gateway API Domain Signatures</h3>
            <p>The gateway API provides idempotent payment creation, two phase capture, refund, and void endpoints alongside asynchronous webhook notifications and standardized error handling.</p>
            <p>TypeScript interfaces defining domain contracts, state enumerations, and mutation payloads across the gateway lifecycle:</p>
            <CodeBlock language="typescript" code={paymentApiSignatures} />
          </section>
          <section>
            <h3>Create Payment</h3>
            <p>Submits a payment request for immediate authorization or full capture with mandatory idempotency key tracking. A definitive PSP result returns normally, while an unresolved provider timeout can return a pending state for asynchronous reconciliation. The response status may therefore be 200 for a known result or 202 when the final provider outcome remains unresolved.</p>
            <CodeBlock language="http" code={createPaymentHttp} />
          </section>
          <section>
            <h3>Capture for Authorization Only Payments</h3>
            <p>Captures previously authorized funds, supporting either the full amount or a partial capture amount.</p>
            <CodeBlock language="http" code={capturePaymentHttp} />
          </section>
          <section>
            <h3>Refund</h3>
            <p>Issues a full or partial refund against a captured, partially captured, or settled payment using a dedicated refund idempotency key.</p>
            <CodeBlock language="http" code={refundPaymentHttp} />
          </section>
          <section>
            <h3>Void</h3>
            <p>Voids an authorized payment before capture, using a dedicated idempotency key so retries cannot create conflicting provider operations.</p>
            <CodeBlock language="http" code={voidPaymentHttp} />
          </section>
          <section>
            <h3>Webhook</h3>
            <p>Delivers signed event notifications to merchant webhooks for payment authorization, capture, failure, refund, settlement, and void events.</p>
            <CodeBlock language="http" code={webhookHttp} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <p>Standardized error responses returned across payment creation, authorization, and network failure modes.</p>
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
            <h3>PostgreSQL: Payments</h3>
            <p>The data model separates transactional payment state, idempotency records, double entry ledger bookkeeping, and reliable event publication into relational tables with strict integrity constraints.</p>
            <p>Maintains the core payment entity and state machine lifecycle with a version column for optimistic locking and status indexing.</p>
            <CodeBlock language="sql" code={paymentsTableSql} />
          </section>
          <section>
            <h3>PostgreSQL: Idempotency Keys</h3>
            <p>Stores request hashes and cached responses to prevent duplicate transaction execution across network retries.</p>
            <CodeBlock language="sql" code={idempotencyTableSql} />
          </section>
          <section>
            <h3>PostgreSQL: Ledger (Append Only, Immutable)</h3>
            <p>Records double entry debit and credit lines for every fund movement. Materialized account balances are updated in the same transaction so balance reads do not require scanning the full ledger history.</p>
            <CodeBlock language="sql" code={ledgerAccountsTableSql} />
            <CodeBlock language="sql" code={ledgerTableSql} />
          </section>
          <section>
            <h3>PostgreSQL: Payment Outbox</h3>
            <p>Stores payment events in the same database transaction as the payment, ledger, and audit updates. A separate relay publishes committed events to Kafka and safely retries unpublished rows.</p>
            <CodeBlock language="sql" code={paymentOutboxTableSql} />
          </section>
          <section>
            <h3>PostgreSQL: Audit Log</h3>
            <p>Captures immutable historical records of all payment status transitions and triggering actors.</p>
            <CodeBlock language="sql" code={auditLogTableSql} />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <p>Buffers event streams that decouple core transaction processing from webhook delivery and batch settlement.</p>
            <CodeBlock language="yaml" code={kafkaTopicsYaml} />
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
            <h3>ACID Guarantees</h3>
            <p>Financial systems require defensive fault tolerance against network timeouts, third party provider downtime, and partial failure scenarios.</p>
            <p>The relational database enforces transaction atomicity, consistency invariants, isolation boundaries, and durable replication.</p>
            <ContentTable
              headers={["Property", "How Ensured"]}
              rows={[
                { concern: "Atomicity", solution: "PostgreSQL transactions ensure all or nothing execution across payments, ledger records, and audit events." },
                { concern: "Consistency", solution: "Database constraints including CHECK, UNIQUE, and FOREIGN KEY enforce relational validity alongside application level balance invariants." },
                { concern: "Isolation", solution: "Serializable isolation protects balance mutations, while Read Committed prevents dirty reads for dashboard queries without claiming repeatable read semantics." },
                { concern: "Durability", solution: "PostgreSQL write-ahead logging (WAL) combined with synchronous replication to an active standby can provide zero data loss within the configured failure model, with automated failover and recovery procedures." },
              ]}
            />
          </section>
          <section>
            <h3>Fault Tolerance Scenarios</h3>
            <p>Defensive strategies for handling provider disconnects, crashes after approval, and network partition edge cases.</p>
            <ContentTable
              headers={["Concern", "Solution"]}
              rows={ftRows}
            />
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
            <h3>PCI DSS Compliance</h3>
            <p>Operationalizing a payment gateway requires strict adherence to regulatory standards, active dispute management, and resilient cross border settlement.</p>
            <p>Keeping raw PAN and CVV data out of gateway application servers can reduce the gateway's PCI validation scope when the integration meets the relevant SAQ A eligibility requirements.</p>
            <ul>
              <li>When an internal tokenization vault is used, cardholder data such as primary account numbers and CVV codes remains strictly isolated within that dedicated PCI scoped boundary and is reachable only through a controlled tokenization endpoint. In the preferred PSP hosted model, the PSP vault handles the raw card data instead.</li>
              <li>All sensitive financial information is encrypted at rest using AES-256 and in transit using TLS 1.3.</li>
              <li>Network segmentation ensures the card vault runs in an isolated virtual private cloud with zero public ingress.</li>
              <li>Regular security verification includes quarterly automated vulnerability scans and annual third party penetration testing.</li>
            </ul>
          </section>
          <section>
            <h3>Chargeback Lifecycle</h3>
            <p>
              When a cardholder disputes a transaction, the payment service provider delivers a chargeback webhook to our ingestion endpoint. The gateway first verifies the cryptographic signature on the payload and freezes the disputed funds in the merchant balance. The merchant is notified to provide supporting evidence, such as signed delivery receipts or purchase records, which the gateway compiles and submits to the card network within the provider or network dispute deadline. A seven day window is an illustrative example, not a universal rule. If the dispute is won, the hold on merchant funds is released. If the dispute is lost, the gateway debits the merchant ledger, records the dispute fee, and marks the payment status as reversed. Every chargeback operation uses an idempotent <code>chargeback_id</code> to ensure duplicate provider webhooks never double debit merchant balances, and the normalized payment event carries that identifier for downstream deduplication.
            </p>
          </section>
          <section>
            <h3>Webhook Signature Verification</h3>
            <p>
              Incoming provider callbacks include an HMAC-SHA256 signature generated over the raw request payload using a shared secret. The gateway verifies this signature before parsing the JSON body to prevent deserialization attacks. Replay attacks are prevented by validating that the request timestamp falls within a five minute tolerance window, followed by recording the processed <code>provider</code> and <code>provider_event_id</code> pair in Redis using <code>SET key value NX</code> with a 24 hour expiration window.
            </p>
          </section>
          <section>
            <h3>Reconciliation</h3>
            <p>Multi tier reconciliation verifies mathematical integrity across internal ledgers, payment processors, and settlement bank accounts.</p>
            <ul>
              <li><strong>Internal reconciliation</strong>: An hourly verification job confirms that internal payment records match the double entry ledger entries and that debit and credit sums balance to zero.</li>
              <li><strong>External reconciliation</strong>: A daily batch process compares internal ledger captures against provider settlement files to identify fee variances, chargebacks, and dropped events.</li>
              <li><strong>Bank reconciliation</strong>: A daily banking pipeline reconciles bank account statement deposits against expected net settlement amounts from payment processors.</li>
            </ul>
          </section>
          <section>
            <h3>Multi Currency Processing</h3>
            <p>Cross border commerce requires separating customer presentment currencies from merchant settlement accounts.</p>
            <ul>
              <li><strong>Presentment currency</strong>: Accept payments in the customer local currency to maximize checkout conversion rates.</li>
              <li><strong>Settlement currency</strong>: Deposit funds into merchant accounts in their domestic currency to eliminate foreign currency handling for merchants.</li>
              <li><strong>Real time FX conversion</strong>: Lock exchange rates at the moment of payment capture using real time rate feeds to eliminate currency fluctuation risks.</li>
              <li><strong>FX markup</strong>: Apply a standard 1% to 3% conversion fee on cross currency transactions to cover volatility buffers and provider spreads.</li>
            </ul>
          </section>
          <section>
            <h3>3D Secure (3DS) Authentication</h3>
            <p>Step up cardholder verification mitigates unauthorized transactions while fulfilling regional compliance rules.</p>
            <ul>
              <li><strong>Cardholder verification</strong>: Provide step up authentication using one time passcodes or biometric prompts to prevent fraudulent online card use.</li>
              <li><strong>3DS 2.0 frictionless flow</strong>: Share risk data with card issuers so low risk transactions authenticate seamlessly without redirecting the customer.</li>
              <li><strong>Regulatory compliance</strong>: Meet mandatory Strong Customer Authentication (SCA) requirements enforced across European Union transactions under PSD2.</li>
            </ul>
          </section>
          <section>
            <h3>Monitoring & Alerting</h3>
            <p>Operational metrics monitor financial health, provider availability, and processing latencies in real time.</p>
            <ul>
              <li><strong>Provider success rates</strong>: Monitor authorization success rates per PSP and trigger alerts if any provider drops below 95%.</li>
              <li><strong>Authorization latency</strong>: Track end to end response times and trigger alerts when average authorization latency exceeds 3 seconds.</li>
              <li><strong>Fraud ratios</strong>: Monitor chargeback and fraud ratios closely, alerting operators if fraudulent transactions exceed 0.1% of total volume.</li>
              <li><strong>Reconciliation discrepancies</strong>: Track automated matching rates across daily settlement runs and alert on material unmatched values, with $1 used as the example escalation threshold.</li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <p>Structure your response to highlight the money path, idempotency guarantees, and distributed failure modes within the interview timeline.</p>
            <ul>
              <li>
                <strong>25 minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on core money flow and state invariants before exploring edge cases.</p>
                <ul className="minute-cut-list">
                  <li>Requirements, scale numbers, and the idempotency golden rule (3 min)</li>
                  <li>Authorize then capture state machine and database schema (8 min)</li>
                  <li>Idempotency keys and concurrency locking on mutations (6 min)</li>
                  <li>PCI scope boundaries and tokenization architecture (5 min)</li>
                  <li>Asynchronous settlement and webhook reconciliation (3 min)</li>
                </ul>
              </li>
              <li>State the golden rule immediately: payments must never double charge because every payment mutation, including creation, capture, refund, and void, uses an idempotency key.</li>
              <li>Model the distributed payment workflow using the <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Saga pattern</Link> through authorize, capture, and settlement phases, with explicit compensating actions such as voids and refunds at each failure point.</li>
              <li>Insist on ACID transactions in PostgreSQL for the ledger because <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP Theorem</Link> trade offs that favor eventual consistency over strong consistency are unacceptable for financial accounting.</li>
              <li>Minimize PCI scope by ensuring sensitive cardholder data never touches application servers, tokenizing payment details directly at the edge and storing only opaque vault references.</li>
              <li>Design webhook ingestion with idempotent event processing because external payment providers frequently retry webhook notifications and out of order delivery is expected.</li>
              <li>For recurring billing scenarios including subscriptions, invoices, and dunning workflows, defer to the <Link prefetch={false} href="/system-design/problems/112-subscription-billing-system" className="content-internal-link">Subscription Billing System</Link>, because this design focuses specifically on one time charge orchestration.</li>
              <li>Cover the three levels of reconciliation, including hourly internal ledger verifications, daily external settlement file matching, and proactive alerting on discrepancy rates.</li>
              <li>Discuss multi provider routing combined with <Link prefetch={false} href="/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads" className="content-internal-link">Circuit Breaker, Retries, and Bulkheads</Link> patterns to provide seamless automated failover when a payment processor degrades.</li>
              <li>Highlight the common pitfall of treating the authoritative payment state as eventually consistent. PostgreSQL owns the durable payment state machine, while dashboards and webhook consumers may observe updates asynchronously.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade Offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Why PostgreSQL Instead of Cassandra or DynamoDB for Payments?</h3>
            <p>Evaluate critical engineering trade offs between transactional consistency, latency, and operational complexity across the payment pipeline.</p>
            <p>
              Payment processing demands strict ACID transactions to execute debit and credit pairs atomically, strong consistency for authoritative financial state, and relational querying for finance and compliance reporting. A relational database like PostgreSQL natively supports check constraints, foreign keys, and point in time auditing. In contrast, NoSQL datastores such as Apache Cassandra are less suitable for the authoritative ledger because the design requires relational constraints, transactional debit and credit updates, and financial reporting queries. Eventual consistency can still be useful for non authoritative views. Similarly, Amazon DynamoDB has transaction size and query model constraints that make PostgreSQL a more natural fit for the core financial ledger.
            </p>
          </section>
          <section>
            <h3>Authorize Then Capture vs Direct Charge</h3>
            <p>
              Direct charges request authorization and capture in one operation, which simplifies checkout but requires a refund when an order is cancelled after capture. In contrast, the recommended authorize then capture pattern splits the lifecycle into two phases. The first phase places an authorization hold on customer funds, and the second phase captures the money once merchant inventory or order fulfillment is confirmed. This two phase model can avoid a refund when an order is cancelled before capture, enables partial captures when items in an order ship separately, and creates a useful time window for additional fraud evaluation before funds move.
            </p>
          </section>
          <section>
            <h3>Idempotency: Three Layers of Defense</h3>
            <p>
              A robust payment gateway establishes three layers of duplicate charge protection. At the API layer, the gateway validates the idempotency key and uses a row level lock with <code>SELECT FOR UPDATE</code> to coordinate concurrent identical requests. At the provider integration layer, it forwards a stable provider idempotency key so safe network retries do not initiate duplicate external charges. At the database layer, the composite constraint across <code>merchant_id</code> and <code>idempotency_key</code> provides the final race condition barrier, while the full request hash rejects altered reuse of the same key.
            </p>
          </section>
          <section>
            <h3>Synchronous vs Asynchronous Payment Processing</h3>
            <p>
              Synchronous processing delivers immediate checkout decisions to users but holds open HTTP connections and makes the gateway vulnerable to provider latency spikes. Purely asynchronous processing releases client connections immediately but introduces polling or webhook complexity into consumer checkouts. The optimal design adopts a hybrid model. The gateway enforces a 2 second client response budget while the PSP adapter may keep an outstanding provider attempt alive under its own 10 second transport timeout. Under normal conditions the gateway returns the final authorization result within 2 seconds. If the client response budget is reached without a definitive provider outcome, the gateway durably records the payment as pending and hands the unresolved provider attempt to an asynchronous worker before returning an accepted pending state. If the provider attempt later times out or remains ambiguous, reconciliation resolves the outcome before any retry or compensating action. The definitive state is delivered to the merchant through webhooks.
            </p>
          </section>
          <section>
            <h3>Double Entry Bookkeeping: Why It Matters</h3>
            <p>
              In single entry systems, calculating platform balances requires scanning entire transaction histories and recomputing commissions, which easily introduces rounding drift and accounting errors. Double entry bookkeeping prevents these issues by recording every financial action as a balanced pair of debit and credit entries. The fundamental accounting invariant guarantees that the sum of debits equals the sum of credits for each payment within its accounting currency. If this invariant is ever violated, automated monitoring triggers an immediate critical alert. Because the ledger is strictly append only, operational corrections are never applied by updating existing rows, but rather by inserting new offsetting reversal entries that preserve a complete, tamper-evident audit history.
            </p>
          </section>
          <section>
            <h3>Smart Routing: Choosing the Right PSP Per Transaction</h3>
            <p>
              Smart routing continuously calculates a composite health score for each payment provider based on real time authorization success rates, transaction processing fees, availability metrics, and API latency. The router dispatches each transaction to the highest scoring provider eligible for that card network and region. If the selected provider fails before the request outcome is accepted, traffic can move to a secondary provider. If a timeout leaves the outcome ambiguous, the router first queries the original provider and reconciliation state rather than blindly replaying the charge elsewhere. In high volume platforms, this routing optimization can improve authorization rates by 2% to 5% when routing decisions are measurably better.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
