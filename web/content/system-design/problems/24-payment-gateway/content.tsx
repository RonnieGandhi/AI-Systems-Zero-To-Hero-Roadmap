import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, stateMachineAscii } from "./ascii";

const capacityRows = [
  { metric: "Transactions / day", calculation: "Given (500M txn/day)", value: "500M" },
  { metric: "Transactions / sec", calculation: "Given", value: "~6,000 (peak 20K)" },
  { metric: "Avg transaction size", calculation: "Given (1 KB metadata per txn)", value: "1 KB (metadata)" },
  { metric: "Ledger entries / day", calculation: "500M txn × 2 entries (debit + credit)", value: "1B (2 entries per txn: debit + credit)" },
  { metric: "Storage / day", calculation: "1B × 500 bytes", value: "500 GB" },
  { metric: "Storage / year", calculation: "Given", value: "~180 TB" },
  { metric: "Active merchants", calculation: "Given (5M merchants)", value: "5M" },
];

const ftRows = [
  { concern: "Network failure with PSP", solution: "Mark payment as pending. Background reconciliation job queries PSP every minute. Never assume failure = declined" },
  { concern: "Service crash after PSP approval", solution: "PSP sends webhook with auth result. Webhook handler creates payment record if missing. Reconciliation catches anything missed" },
  { concern: "Double charge prevention", solution: "Idempotency key. Second request returns cached response from first successful attempt" },
  { concern: "Partial failure (auth succeeded, capture failed)", solution: "Auth has expiry (7-30 days). Background job detects stuck payments and alerts" },
  { concern: "Database failover", solution: "Synchronous replication to standby. Zero data loss guaranteed" },
  { concern: "Webhook delivery failure", solution: "Retry with exponential backoff (1s, 2s, 4s, ... up to 24h). Merchants can poll via API" },
];



const kafkaEventDesign = `Topic: payment-events
  Partitions: 64 (partition by payment_id — state transitions ordered per payment)
  Retention: 90 days (compliance + dispute replay)
  Producers: Payment Orchestrator (created, validated, authorized, captured, settled, refunded)
  Consumers: Webhook Delivery Service, merchant dashboard indexer, analytics
  Idempotency: (payment_id, new_status, version) dedup on consumers

Topic: webhook-delivery
  Partitions: 32 (partition by merchant_id)
  Producers: Webhook Delivery Service (outbound HTTP jobs)
  Consumers: webhook worker pool (retry with exponential backoff up to 24h)

Topic: settlement-events
  Partitions: 16 (partition by merchant_id)
  Producers: Settlement Service (daily batch aggregates)
  Consumers: ledger reconciliation, payout batch system, finance reporting

Replication factor: 3, min.insync.replicas: 2
Producer: idempotent (enable.idempotence=true)
DLQ: payment-events-dlq, webhook-delivery-dlq

Sync path: idempotency check → fraud → PSP call → ledger TX → publish payment-events → return 200
Async path: merchant webhooks, settlement batch, reconciliation`;

const commonApiErrors = buildApiErrors(["payment"], []);
export const content: ProblemContent = {
  slug: "24-payment-gateway",
      stars: 4,
  category: "fintech-payments",
  difficulty: "medium",
  companies: ["Stripe","PayPal","Square","Adyen","Apple"],
  apiErrorDomains: ["payment"],
  relatedConcepts: ["11-distributed-transactions-2pc-vs-saga","07-cap-theorem-and-consistency-models","25-circuit-breaker-retries-and-bulkheads","32-api-contract-and-integration-design"],
  seniorDepth: {
  "slug": "24-payment-gateway",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Money path — interviewers probe idempotency keys, authorize→capture flow, double-charge prevention, and reconciliation. Never store raw PAN; know PCI scope boundaries.",
    "arch50": "Add multi-PSP routing, partial failure handling (auth succeeds, capture fails), ledger double-entry, and webhook idempotency.",
    "arch75": "Staff: discuss settlement vs authorization timing, chargeback lifecycle, multi-currency FX hedging, and audit trail for regulators."
  },
  "preamble": {
    "prompt": "Design a payment gateway that processes card payments for merchants. Support authorization, capture, refunds, and voids. Integrate with external payment service providers (PSPs) like Stripe or Adyen. Ensure no double-charging and provide reconciliation with PSP settlement files.",
    "clarifyingQuestions": [
      {
        "question": "Auth-only or auth+capture in one step?",
        "why": "Two-phase (auth→capture) is standard for e-commerce (ship later). Single-step for digital goods. Drives state machine complexity."
      },
      {
        "question": "What's the transaction volume and peak TPS?",
        "why": "10K TPS peak drives async webhook processing, idempotency store sharding, and PSP rate limit handling."
      },
      {
        "question": "Do we hold funds or pass through to merchant accounts?",
        "why": "Platform model (marketplace) requires ledger + split payouts. Pass-through is simpler — PSP handles settlement."
      },
      {
        "question": "Which PCI scope are we targeting?",
        "why": "SAQ A (redirect/tokenization) vs SAQ D (store card data). Determines whether we ever touch PAN."
      }
    ],
    "inScope": [
      "Authorize, capture, void, refund APIs",
      "Idempotency key handling",
      "PSP adapter layer (Stripe/Adyen)",
      "Internal ledger (double-entry)",
      "Reconciliation with PSP settlement files",
      "Webhook ingestion from PSPs"
    ],
    "outOfScope": [
      "Fraud ML model training (mention rules engine + 3DS)",
      "Merchant onboarding/KYC",
      "Chargeback dispute workflow (mention as async process)",
      "Building a PSP from scratch"
    ],
    "assumptions": [
      "500M transactions/day (~6K avg TPS, 20K peak)",
      "Tokenized cards only — never store raw PAN (PCI SAQ A)",
      "99.99% availability for payment API; reconciliation can lag 24h",
      "USD primary; multi-currency via PSP FX"
    ]
  },
  "probes": [
    {
      "question": "How do idempotency keys prevent double-charging on client retry?",
      "answer": "Client sends Idempotency-Key header (UUID) with every POST. Gateway checks idempotency store (Redis + PostgreSQL durable log): if key exists with completed response, return cached response (same HTTP status + body). If key exists with in-flight status, return 409 or block until completion. If new, acquire lock on key, process payment, persist result atomically, release lock. TTL on keys: 24h minimum (Stripe uses 24h). Critical: idempotency applies to the request fingerprint (amount + merchant + operation), not just the key — reject key reuse with different params (400).",
      "level": "senior"
    },
    {
      "question": "Walk through authorize → capture and what happens if capture fails after auth succeeds.",
      "answer": "Auth: hold funds on issuer side, create PaymentIntent in AUTHORIZED state, ledger entry DR auth_hold / CR pending. Capture (within 7-day window): call PSP capture API, transition to CAPTURED, ledger DR pending / CR merchant_balance. Partial capture supported (capture $80 of $100 auth). If capture fails (PSP timeout): retry with exponential backoff; auth hold expires in 7 days if never captured. If auth succeeded but our DB write failed: reconciliation job matches PSP auth list against our ledger — orphan auths get voided or backfilled. Never auto-capture without explicit merchant trigger or fulfillment signal.",
      "level": "senior"
    },
    {
      "question": "How do you integrate multiple PSPs without duplicating business logic?",
      "answer": "Adapter pattern: PaymentProvider interface with authorize(), capture(), refund(), void(). Each PSP adapter translates to Stripe/Adyen API calls and normalizes responses to internal PaymentResult enum. Routing layer picks PSP by: merchant config, card BIN (local acquirer), cost optimization, or failover (primary down → secondary). Circuit breaker per PSP — after 5 consecutive 5xx, route to backup for 60s. All adapters write to same internal ledger schema. Webhook handlers are PSP-specific (signature verification differs) but emit normalized PaymentEvent to internal Kafka topic.",
      "level": "senior"
    },
    {
      "question": "Describe the reconciliation process with PSP settlement files.",
      "answer": "Daily batch: PSP sends settlement CSV/SFTP (txn_id, gross, fees, net, status, settlement_date). Reconciliation engine: (1) match by PSP txn_id to our ledger entries — flag mismatches (amount drift, missing on either side); (2) aggregate net settlement vs our merchant_balance credits; (3) generate exception report for finance. Unmatched PSP rows → investigate (webhook missed?); unmatched ledger rows → PSP didn't settle (chargeback? hold?). Idempotent reconciliation runs — use settlement_date + PSP as partition key. Target: 99.9% auto-match; manual queue for exceptions > $1.",
      "level": "staff"
    },
    {
      "question": "How does the internal ledger work and why double-entry?",
      "answer": "Every money movement is two entries: DR one account, CR another, sum = 0. Accounts: auth_hold, pending, merchant_balance, platform_fee, refund_reserve. Example capture: DR pending $100, CR merchant_balance $97, CR platform_fee $3. Immutable append-only ledger table (no UPDATE/DELETE) — corrections via reversing entries. Balance = SUM(entries) per account. Enables audit trail regulators require. Separate from PSP balance — our ledger is source of truth for merchant payouts; PSP settlement confirms external movement.",
      "level": "staff"
    },
    {
      "question": "What breaks with partial failures — PSP succeeds, we fail, or vice versa?",
      "answer": "Four dangerous quadrants: (1) PSP auth OK, our DB fails → orphan auth; mitigation: outbox pattern, reconciliation void. (2) Our DB OK, PSP fails → return error, no ledger entry (safe). (3) PSP capture OK, our DB fails → money moved but merchant not credited; mitigation: webhook retry + reconciliation backfill. (4) Our DB OK, PSP capture fails → ledger shows captured but funds not moved; mitigation: mark PENDING_CAPTURE, retry job, alert if stuck > 1h. Golden rule: never return success to merchant until both PSP confirms AND ledger committed in same transaction boundary (or saga with compensating void).",
      "level": "staff"
    },
    {
      "question": "PCI scope — what data can we store and where?",
      "answer": "Never store PAN, CVV, or full track data. Use PSP tokenization (Stripe Elements, Adyen Drop-in) — card data goes browser→PSP directly. We store: PSP token, last4, brand, exp_month/year. SAQ A scope if all card data on PSP-hosted fields. Our servers are out of PCI scope for card data. Logs must scrub PAN patterns. HSM for any encryption keys we manage. Annual PCI audit for SAQ A is questionnaire-only; SAQ D is full QSA audit — avoid at all costs.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Single PSP, synchronous flow",
      "description": "Monolith + PostgreSQL ledger. Stripe-only adapter. Synchronous auth/capture. Idempotency keys in Redis. Webhooks processed inline.",
      "components": [
        "Monolith",
        "PostgreSQL ledger",
        "Redis idempotency",
        "Stripe adapter",
        "Webhook endpoint"
      ],
      "trigger": "Webhook backlog during peak; need async processing and second PSP for failover"
    },
    {
      "phase": "Phase 2 — Multi-PSP, async pipeline",
      "description": "Payment service + ledger service split. Kafka for PaymentEvents. Multi-PSP routing with circuit breakers. Nightly reconciliation batch. Outbox for PSP calls.",
      "components": [
        "Payment service",
        "Ledger service",
        "Kafka",
        "PSP router",
        "Reconciliation batch",
        "Outbox pattern"
      ],
      "trigger": "Regulatory audit requires immutable audit log; settlement latency blocks merchant payouts"
    },
    {
      "phase": "Phase 3 — Global marketplace platform",
      "description": "Multi-currency ledger with FX snapshots. Split payouts (marketplace). Real-time reconciliation streaming. Chargeback reserve accounts. Multi-region active-passive with sticky merchant routing.",
      "components": [
        "Multi-currency ledger",
        "Split payout engine",
        "Streaming reconciliation",
        "Chargeback reserve",
        "Multi-region failover"
      ],
      "trigger": "Cross-border volume exceeds 30%; single PSP settlement currency becomes bottleneck"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Payment API availability",
        "target": "99.99%",
        "rationale": "Revenue-blocking — 52 min downtime/month max"
      },
      {
        "metric": "Auth p99 latency",
        "target": "< 500ms",
        "rationale": "Includes PSP round-trip; user waits at checkout"
      },
      {
        "metric": "Idempotency correctness",
        "target": "100%",
        "rationale": "Zero double-charges — non-negotiable"
      },
      {
        "metric": "Reconciliation auto-match rate",
        "target": "> 99.9%",
        "rationale": "Manual exceptions don't scale past 50M txns/month"
      }
    ],
    "incidents": [
      {
        "scenario": "PSP outage during Black Friday peak",
        "detection": "Circuit breaker opens; auth error rate > 5%; PSP status page confirms",
        "mitigation": "Auto-failover to secondary PSP for new auths; queue captures for retry; extend auth hold window via PSP support ticket; display 'payment temporarily unavailable' rather than double-charge"
      },
      {
        "scenario": "Duplicate charges reported by merchants",
        "detection": "Support ticket spike; reconciliation finds same idempotency key with two ledger entries",
        "mitigation": "Halt payouts; identify root cause (idempotency store split-brain?); auto-refund duplicates; post-mortem on Redis failover config"
      },
      {
        "scenario": "Webhook delivery storm after PSP maintenance",
        "detection": "Kafka consumer lag > 1M; stale payment statuses in merchant dashboard",
        "mitigation": "Scale webhook consumers horizontally; dedupe by PSP event_id; prioritize CAPTURED/FAILED over informational events; backfill via reconciliation if lag exceeds 4h"
      }
    ],
    "costDrivers": [
      "PSP interchange + scheme fees (~2-3% of GMV — largest cost, not infra)",
      "PostgreSQL ledger storage: append-only ~500 GB/day at 500M txns/day",
      "Reconciliation compute: batch jobs dwarf real-time API infra cost"
    ],
    "multiRegion": "Active-passive initially: primary region handles writes, secondary for read-only merchant dashboards. Payment state must not split across regions (no dual-write to PSP). Failover: DNS flip + replay unprocessed webhooks from PSP. Merchant payout batches run in primary only."
  }
} as any,
  title: "Design a Payment Gateway (Handling ACID Transactions)",
  order: 24,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer about payment processing, refunds, and idempotency requirements. PCI scope boundaries and multi-currency are typical follow-ups.</p>
          <ul>
          <li><strong>Process payments</strong>: Accept payments via credit/debit cards, bank transfers, digital wallets (PayPal, Apple Pay, Google Pay)</li>
          <li><strong>Authorize &amp; Capture</strong>: Two-phase payment: authorize (hold funds) → capture (charge): or single-step direct charge</li>
          <li><strong>Refunds</strong>: Full and partial refunds</li>
          <li><strong>Recurring payments</strong>: Subscriptions, auto-debit</li>
          <li><strong>Multi-currency</strong>: Accept and settle in multiple currencies</li>
          <li><strong>Tokenization</strong>: Store card details securely as tokens (PCI DSS compliance)</li>
          <li><strong>Webhooks</strong>: Notify merchants of payment status changes asynchronously</li>
          <li><strong>Retry failed payments</strong>: Automatic retry for transient failures</li>
          <li><strong>Ledger</strong>: Double-entry bookkeeping for every transaction</li>
          <li><strong>Merchant dashboard</strong>: View transactions, settlements, chargebacks, analytics</li>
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
          <p>Your interviewer will care most about exactly-once payment processing and ACID guarantees on this problem. Latency matters, but correctness and auditability come first — say that before you draw the state machine.</p>
          <ul>
          <li><strong>ACID + effectively-once charges</strong>: Strong consistency per payment; idempotency keys ensure duplicate API calls never double-charge</li>
          <li><strong>High Availability</strong>: 99.999% (five nines): downtime = lost revenue for all merchants</li>
          <li><strong>Low Latency</strong>: Payment authorization in &lt; 2 seconds</li>
          <li><strong>Security</strong>: PCI DSS Level 1 compliance, encryption at rest and in transit</li>
          <li><strong>Idempotency</strong>: Same payment request submitted multiple times results in only one charge</li>
          <li><strong>Auditability</strong>: Every state change logged immutably for regulatory compliance</li>
          <li><strong>Scalability</strong>: Process 10,000+ transactions per second</li>
          <li><strong>Fault Tolerant</strong>: Survive datacenter failures without data loss</li>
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
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: state idempotency keys and authorize-then-capture before diving into PCI details.</p>
          </div>
          <p>
            Walk your interviewer through the diagram by payment lifecycle. Merchants submit payment requests with idempotency keys; the orchestrator runs a state machine with ACID persistence.
            We tokenize card data so raw PANs never touch merchant servers, route to card networks for authorization, and reconcile settlements asynchronously via webhooks.
            Every state transition is logged in an immutable ledger for audit and dispute resolution.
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
          <p>
            Next we walk through each box on the diagram. Idempotency, the payment state machine, and reconciliation are the three pillars interviewers probe.
          </p>
          <section>
            <p>The orchestrator owns the payment state machine — every transition must be durable and auditable.</p>
            <h3>Payment Orchestrator: The Core State Machine</h3>
            <AsciiDiagram diagram={stateMachineAscii} />
            <p>A payment goes through a well-defined state machine. Each state transition is a database transaction with an audit log entry. <strong>Idempotency</strong>: Every API call includes an idempotency_key. Before processing, check if this key was already processed → return cached result.</p>
          </section>
          <section>
            <p>Idempotency keys are the most critical design decision — duplicate API calls must never double-charge.</p>
            <h3>Idempotency: The Most Critical Design Decision</h3>
            <CodeBlock language="text" code={"Payment Request Flow:\n1. Receive request with idempotency_key\n2. BEGIN TRANSACTION\n3. SELECT * FROM idempotency_keys WHERE key = ? FOR UPDATE\n4. If exists → return cached_response (already processed)\n5. If not exists → INSERT into idempotency_keys\n6. Process payment\n7. UPDATE idempotency_keys SET response = ?, status = 'completed'\n8. COMMIT TRANSACTION"} />
            <p><strong>Why this matters</strong>: If a merchant's server crashes after sending the payment request but before receiving the response, it will retry. Without idempotency, the customer gets double-charged.</p>
          </section>
          <section>
            <p>Raw PANs never touch merchant servers — tokenization keeps you inside PCI scope boundaries.</p>
            <h3>Tokenization Service (Card Vault)</h3>
            <ul>
              <li><strong>Purpose</strong>: Store sensitive card data (PAN, CVV) in an isolated, PCI-compliant vault</li>
              <li>Merchant sends raw card data to Tokenization Service. Service encrypts with AES-256, stores in HSM-backed vault. Returns a non-reversible token: tok_4242424242424242</li>
              <li>PCI DSS: Only the vault touches raw card data. All other services only see tokens</li>
              <li><strong>HSM (Hardware Security Module)</strong>: Physical device that stores encryption keys: keys never leave the HSM</li>
            </ul>
          </section>
          <section>
            <p>Fraud scoring runs inline on authorize — block before funds move, not after.</p>
            <h3>Fraud Detection Engine</h3>
            <ul>
              <li><strong>Real-time checks</strong> (&lt; 100 ms): Velocity checks (&gt; 5 txns in 1 minute), geolocation mismatch, amount anomaly, known fraudulent BINs/IPs/devices</li>
              <li><strong>ML model</strong>: Trained on historical fraud data with features: amount, merchant category, time of day, device fingerprint, card age, transaction frequency</li>
              <li><strong>Rules engine</strong>: Configurable rules per merchant (e.g., "block transactions &gt; $10,000 without 3DS")</li>
            </ul>
          </section>
          <section>
            <p>Idempotency keys prevent duplicate charges on retries.</p>
            <h3>Payment Processor Connector (PSP Router)</h3>
            <ul>
              <li><strong>Smart routing</strong>: Choose the optimal PSP for each transaction based on card network, geography, cost, success rate</li>
              <li><strong>Failover</strong>: If PSP A is down → automatically route to PSP B</li>
              <li><strong>Retry logic</strong>: Soft decline (insufficient funds) → retry after 24 hours. Hard decline (stolen card) → do not retry</li>
            </ul>
          </section>
          <section>
            <p>Every payment state change posts to a double-entry ledger — auditability is non-negotiable.</p>
            <h3>Ledger Service: Double-Entry Bookkeeping</h3>
            <p>Every financial transaction creates TWO ledger entries (debits and credits must balance). Example: Payment of $100 creates DEBIT customer_account $100 and CREDIT merchant_account $100, with platform commission adjustments. Ledger is append-only (immutable). Daily reconciliation job verifies sum of all debits = sum of all credits.</p>
          </section>
          <section>
            <p>Settlement batches captured charges and reconciles with bank networks asynchronously.</p>
            <h3>Settlement Service</h3>
            <ul>
              <li>T+1 or T+2 settlement: Aggregate captured payments per merchant → batch payout</li>
              <li>Net settlement: payout = sum(captures) - sum(refunds) - sum(fees)</li>
              <li>Daily Spark job computes settlement amounts → initiates bank transfers via ACH/SWIFT</li>
            </ul>
          </section>
          <section>
            <p>Merchants learn about status changes via signed webhooks with retry and idempotency.</p>
            <h3>Webhook Delivery Service</h3>
            <ul>
              <li>Consumes <code>payment-events</code> from Kafka; enqueues outbound HTTP POSTs to merchant <code>callback_url</code></li>
              <li>Signs payloads (HMAC-SHA256) so merchants can verify authenticity</li>
              <li>Retries with exponential backoff (1s → 24h); merchants can poll GET /payments/{'{id}'} if webhook fails</li>
              <li>Idempotent on <code>(payment_id, event_type)</code> — PSP retries do not double-notify</li>
            </ul>
          </section>
          <section>
            <p>The event bus decouples producers from consumers and buffers traffic spikes.</p>
            <h3>Event Bus Design (Kafka)</h3>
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
          <p>Charge, refund, and status check with idempotency keys — sketch these with error codes.</p>
          <section>
            <h3>Create Payment</h3>
            <CodeBlock language="http" code={"POST /api/v1/payments\nIdempotency-Key: idem-uuid-12345\nAuthorization: Bearer <merchant_api_key>\n\n{\n  \"amount\": 10000,           // in smallest currency unit (cents)\n  \"currency\": \"USD\",\n  \"payment_method\": \"tok_4242424242424242\",\n  \"capture\": true,           // false for auth-only\n  \"description\": \"Order #12345\",\n  \"metadata\": {\"order_id\": \"ORD-12345\"},\n  \"return_url\": \"https://merchant.com/payment/complete\"\n}\n\nResponse: 200 OK\n{\n  \"payment_id\": \"pay_uuid\",\n  \"status\": \"captured\",      // or \"authorized\"\n  \"amount\": 10000,\n  \"currency\": \"USD\",\n  \"payment_method\": \"tok_4242...\",\n  \"created_at\": \"2026-03-13T10:00:00Z\"\n}"} />
          </section>
          <section>
            <h3>Capture (for auth-only payments)</h3>
            <CodeBlock language="http" code={"POST /api/v1/payments/{payment_id}/capture\n{ \"amount\": 10000 }    // can capture less than authorized (partial capture)"} />
          </section>
          <section>
            <h3>Refund</h3>
            <CodeBlock language="http" code={"POST /api/v1/payments/{payment_id}/refund\nIdempotency-Key: refund-idem-uuid\n{ \"amount\": 5000, \"reason\": \"customer_request\" }"} />
          </section>
          <section>
            <h3>Webhook</h3>
            <CodeBlock language="http" code={"POST https://merchant.com/webhooks/payment\n{\n  \"event\": \"payment.captured\",\n  \"payment_id\": \"pay_uuid\",\n  \"amount\": 10000,\n  \"currency\": \"USD\",\n  \"timestamp\": \"2026-03-13T10:00:01Z\"\n}"} />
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
          <p>Transactions table with state machine, idempotency keys, and reconciliation ledger.</p>
          <section>
            <h3>PostgreSQL: Payments</h3>
            <CodeBlock language="sql" code={"CREATE TABLE payments (\n    payment_id      UUID PRIMARY KEY,\n    merchant_id     UUID NOT NULL,\n    amount          BIGINT NOT NULL,          -- in cents\n    currency        VARCHAR(3) NOT NULL,\n    status          VARCHAR(20) NOT NULL,     -- created, validated, authorized, captured, settled, refunded, failed\n    payment_method  VARCHAR(64),              -- token reference\n    capture_method  VARCHAR(20),              -- 'automatic' or 'manual'\n    description     TEXT,\n    metadata        JSONB,\n    psp_reference   VARCHAR(128),             -- PSP's transaction ID\n    psp_name        VARCHAR(64),              -- which PSP processed it\n    failure_reason  TEXT,\n    idempotency_key VARCHAR(128) UNIQUE,\n    created_at      TIMESTAMP NOT NULL,\n    updated_at      TIMESTAMP NOT NULL,\n    INDEX idx_merchant (merchant_id, created_at DESC),\n    INDEX idx_status (status)\n);"} />
          </section>
          <section>
            <h3>PostgreSQL: Idempotency Keys</h3>
            <CodeBlock language="sql" code={"CREATE TABLE idempotency_keys (\n    key             VARCHAR(128) PRIMARY KEY,\n    merchant_id     UUID NOT NULL,\n    request_hash    VARCHAR(64),      -- hash of request body\n    response_code   INT,\n    response_body   JSONB,\n    created_at      TIMESTAMP,\n    INDEX idx_created (created_at)    -- for cleanup of old keys\n);\n-- TTL: Background job deletes keys older than 24 hours"} />
          </section>
          <section>
            <h3>PostgreSQL: Ledger (Append-Only, Immutable)</h3>
            <CodeBlock language="sql" code={"CREATE TABLE ledger_entries (\n    entry_id        BIGSERIAL PRIMARY KEY,\n    payment_id      UUID NOT NULL,\n    account_id      UUID NOT NULL,\n    entry_type      ENUM('debit', 'credit'),\n    amount          BIGINT NOT NULL,\n    currency        VARCHAR(3),\n    balance_after   BIGINT,           -- running balance\n    description     TEXT,\n    created_at      TIMESTAMP NOT NULL,\n    INDEX idx_account (account_id, created_at),\n    INDEX idx_payment (payment_id)\n);\n-- Constraint: sum of debits = sum of credits per payment_id"} />
          </section>
          <section>
            <h3>PostgreSQL: Audit Log</h3>
            <CodeBlock language="sql" code={"CREATE TABLE payment_audit_log (\n    log_id          BIGSERIAL PRIMARY KEY,\n    payment_id      UUID NOT NULL,\n    old_status      VARCHAR(20),\n    new_status      VARCHAR(20),\n    actor           VARCHAR(64),      -- 'system', 'merchant', 'psp'\n    details         JSONB,\n    created_at      TIMESTAMP NOT NULL\n);"} />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock language="text" code={"Topic: payment-events       (status changes for downstream consumers)\nTopic: webhook-delivery      (outbound webhook messages)\nTopic: settlement-events     (captured payments for settlement processing)"} />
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
          <p>Duplicate charges, partial failures, and network timeouts between gateway and bank.</p>
          <section>
            <h3>ACID Guarantees</h3>
            <ContentTable
              headers={["Property", "How Ensured"]}
              rows={[
                { concern: "Atomicity", solution: "PostgreSQL transactions: all or nothing" },
                { concern: "Consistency", solution: "DB constraints (CHECK, UNIQUE, FK) + application-level invariants" },
                { concern: "Isolation", solution: "Serializable or Read Committed isolation level" },
                { concern: "Durability", solution: "WAL (Write-Ahead Log) + synchronous replication to standby" },
              ]}
            />
          </section>
          <section>
            <h3>Fault Tolerance Scenarios</h3>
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
          <p>PCI compliance, fraud scoring, and chargeback handling are senior follow-ups.</p>
          <section>
            <h3>PCI DSS Compliance</h3>
            <ul>
              <li>Cardholder data (PAN, CVV) only in the tokenization vault</li>
              <li>All data encrypted at rest (AES-256) and in transit (TLS 1.3)</li>
              <li>Network segmentation: vault is in an isolated network</li>
              <li>Quarterly vulnerability scans, annual penetration testing</li>
            </ul>
          </section>
          <section>
            <h3>Chargeback lifecycle</h3>
            <p>
              PSP sends chargeback webhook → verify signature → freeze merchant balance → attach evidence (receipt, delivery proof) →
              submit dispute within 7-day window → on loss, debit merchant ledger and mark payment REVERSED. Idempotent
              chargeback_id prevents double-processing the same dispute.
            </p>
          </section>
          <section>
            <h3>Webhook signature verification</h3>
            <p>
              PSP callbacks include HMAC-SHA256 over raw body with a shared secret. Verify before parsing JSON; reject
              replays by checking timestamp ±5 min and storing processed event_id in Redis SET NX with 24h TTL.
            </p>
          </section>
          <section>
            <h3>Reconciliation</h3>
            <ul>
              <li><strong>Internal reconciliation</strong>: Verify ledger matches payment records (every hour)</li>
              <li><strong>External reconciliation</strong>: Match records with PSP settlement files (daily)</li>
              <li><strong>Bank reconciliation</strong>: Match bank statement with expected settlements (daily)</li>
            </ul>
          </section>
          <section>
            <h3>Multi-Currency</h3>
            <ul>
              <li>Accept payment in customer's currency (presentment currency)</li>
              <li>Settle to merchant in their currency (settlement currency)</li>
              <li>FX conversion at time of capture using real-time exchange rates</li>
              <li>FX markup: 1-3% fee on cross-currency transactions</li>
            </ul>
          </section>
          <section>
            <h3>3D Secure (3DS) Authentication</h3>
            <ul>
              <li>Additional cardholder verification (OTP, biometric) for fraud prevention</li>
              <li><strong>3DS 2.0</strong>: Frictionless flow for low-risk transactions (no redirect)</li>
              <li>Required by regulation in EU (PSD2 Strong Customer Authentication)</li>
            </ul>
          </section>
          <section>
            <h3>Monitoring & Alerting</h3>
            <ul>
              <li>Payment success rate per PSP (alert if drops below 95%)</li>
              <li>Average authorization latency (alert if &gt; 3s)</li>
              <li>Fraud rate (alert if &gt; 0.1% of transactions)</li>
              <li>Reconciliation discrepancy rate</li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>FR/NFR and idempotency golden rule (3 min)</li>
                <li>Authorize-then-capture state machine (8 min)</li>
                <li>Idempotency keys on every mutation (6 min)</li>
                <li>PCI scope and tokenization sketch (5 min)</li>
                <li>Async settlement and webhook reconciliation (3 min)</li>
              </ul>
            </li>
              <li>State the golden rule immediately: payments must never double-charge — idempotency keys on every create/capture request are non-negotiable.</li>
              <li>Model the flow as a Saga pattern: authorize → capture → settle, with explicit compensation (void/refund) on each failure step.</li>
              <li>Insist on ACID transactions in PostgreSQL for the ledger — CAP Theorem trade-offs that favor availability over consistency are unacceptable here.</li>
              <li>Minimize PCI scope: card data never touches your servers; tokenize at the edge and store only vault references.</li>
              <li>Design webhook ingestion as idempotent event processing — PSPs retry notifications and out-of-order delivery is normal.</li>
              <li>For recurring billing (subscriptions, invoices, dunning), defer to <strong>#112 Subscription Billing</strong> — this article covers one-time charge orchestration only.</li>
              <li>Cover reconciliation: hourly internal ledger checks, daily PSP settlement matching, and alerting on discrepancy rates.</li>
              <li>Discuss multi-PSP routing with Circuit Breaker and Retries and Bulkheads — failover when one provider degrades.</li>
              <li>Common pitfall: treating payment status as eventually consistent without a durable state machine and audit trail.</li>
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
          <p>Your interviewer will push on distributed transaction patterns. Walk through saga vs 2PC and state what you&apos;d pick for authorize-then-capture payments.</p>
          <section>
            <h3>Why PostgreSQL (Not Cassandra/DynamoDB) for Payments?</h3>
            <p>Payments demand ACID transactions (atomic debit + credit together), strong consistency (never "eventually"), complex SQL queries for finance/compliance, foreign keys, CHECK constraints, and audit requirements. PostgreSQL provides all of these. Cassandra has no transactions, no constraints, no JOINs, and eventual consistency: financial regulators would reject this architecture. DynamoDB has limited transactions (up to 100 items per transaction) and query flexibility.</p>
          </section>
          <section>
            <h3>Authorize-Then-Capture vs Direct Charge</h3>
            <p>Direct Charge moves money immediately: simple but refunds cost money and card network penalties for high refund rates. Authorize-Then-Capture (⭐) holds funds in Step 1 and only moves money in Step 2 after business confirmation. Zero-cost cancellation before capture, partial capture support, and additional fraud window between auth and capture.</p>
          </section>
          <section>
            <h3>Idempotency: The Most Critical Design Pattern in Payments</h3>
            <p>Three layers of protection: Layer 1 (Idempotency Key in API with SELECT FOR UPDATE), Layer 2 (PSP-Side idempotency using payment_id as their idempotency key), Layer 3 (Database UNIQUE constraint on merchant_id + idempotency_key as last line of defense).</p>
          </section>
          <section>
            <h3>Synchronous vs Asynchronous Payment Processing</h3>
            <p>Synchronous gives immediate yes/no but holds HTTP connections. Asynchronous frees the connection immediately but has more complex UX. Hybrid (⭐ Stripe's approach): Try synchronous with 10-second timeout. If PSP responds within 10s → return result immediately. If timeout → return "pending" → continue async → notify via webhook.</p>
          </section>
          <section>
            <h3>Double-Entry Bookkeeping: Why It's Non-Negotiable</h3>
            <p>Without double-entry, calculating platform revenue requires scanning all payments and calculating commissions: error-prone. With double-entry, every payment creates balanced DEBIT/CREDIT entries. Invariant: sum of all DEBITs = sum of all CREDITs (ALWAYS). If the invariant is ever violated → CRITICAL ALERT. Ledger is append-only: corrections are NEW entries (reversals), not updates.</p>
          </section>
          <section>
            <h3>Smart Routing: Choosing the Right PSP Per Transaction</h3>
            <p>Score each PSP based on success rate, cost, availability, and latency. Route to the highest-scoring PSP. Fallback cascade: PSP A fails → retry on PSP B → retry on PSP C → give up → alert. This optimization can improve overall authorization rates by 2-5%, which at scale means millions in additional revenue.</p>
          </section>
        </div>
      ),
    },
  ],
};
