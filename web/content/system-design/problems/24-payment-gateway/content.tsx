import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";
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



const kafkaEventDesign = `Topic: payment_gateway-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "payment_gateway-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: payment_gateway-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Payment Gateway (Handling ACID Transactions): async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrorsForProblem("24-payment-gateway");
export const content: ProblemContent = {
  slug: "24-payment-gateway",
  category: "fintech-payments",
  difficulty: "hard",
  stars: 4,
  title: "Design a Payment Gateway (Handling ACID Transactions)",
  order: 24,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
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
            <h3>Payment Orchestrator: The Core State Machine</h3>
            <AsciiDiagram diagram={stateMachineAscii} />
            <p>A payment goes through a well-defined state machine. Each state transition is a database transaction with an audit log entry. <strong>Idempotency</strong>: Every API call includes an idempotency_key. Before processing, check if this key was already processed → return cached result.</p>
          </section>
          <section>
            <h3>Idempotency: The Most Critical Design Decision</h3>
            <CodeBlock language="text" code={"Payment Request Flow:\n1. Receive request with idempotency_key\n2. BEGIN TRANSACTION\n3. SELECT * FROM idempotency_keys WHERE key = ? FOR UPDATE\n4. If exists → return cached_response (already processed)\n5. If not exists → INSERT into idempotency_keys\n6. Process payment\n7. UPDATE idempotency_keys SET response = ?, status = 'completed'\n8. COMMIT TRANSACTION"} />
            <p><strong>Why this matters</strong>: If a merchant's server crashes after sending the payment request but before receiving the response, it will retry. Without idempotency, the customer gets double-charged.</p>
          </section>
          <section>
            <h3>Tokenization Service (Card Vault)</h3>
            <ul>
              <li><strong>Purpose</strong>: Store sensitive card data (PAN, CVV) in an isolated, PCI-compliant vault</li>
              <li>Merchant sends raw card data to Tokenization Service. Service encrypts with AES-256, stores in HSM-backed vault. Returns a non-reversible token: tok_4242424242424242</li>
              <li>PCI DSS: Only the vault touches raw card data. All other services only see tokens</li>
              <li><strong>HSM (Hardware Security Module)</strong>: Physical device that stores encryption keys: keys never leave the HSM</li>
            </ul>
          </section>
          <section>
            <h3>Fraud Detection Engine</h3>
            <ul>
              <li><strong>Real-time checks</strong> (&lt; 100 ms): Velocity checks (&gt; 5 txns in 1 minute), geolocation mismatch, amount anomaly, known fraudulent BINs/IPs/devices</li>
              <li><strong>ML model</strong>: Trained on historical fraud data with features: amount, merchant category, time of day, device fingerprint, card age, transaction frequency</li>
              <li><strong>Rules engine</strong>: Configurable rules per merchant (e.g., "block transactions &gt; $10,000 without 3DS")</li>
            </ul>
          </section>
          <section>
            <h3>Payment Processor Connector (PSP Router)</h3>
            <ul>
              <li><strong>Smart routing</strong>: Choose the optimal PSP for each transaction based on card network, geography, cost, success rate</li>
              <li><strong>Failover</strong>: If PSP A is down → automatically route to PSP B</li>
              <li><strong>Retry logic</strong>: Soft decline (insufficient funds) → retry after 24 hours. Hard decline (stolen card) → do not retry</li>
            </ul>
          </section>
          <section>
            <h3>Ledger Service: Double-Entry Bookkeeping</h3>
            <p>Every financial transaction creates TWO ledger entries (debits and credits must balance). Example: Payment of $100 creates DEBIT customer_account $100 and CREDIT merchant_account $100, with platform commission adjustments. Ledger is append-only (immutable). Daily reconciliation job verifies sum of all debits = sum of all credits.</p>
          </section>
          <section>
            <h3>Settlement Service</h3>
            <ul>
              <li>T+1 or T+2 settlement: Aggregate captured payments per merchant → batch payout</li>
              <li>Net settlement: payout = sum(captures) - sum(refunds) - sum(fees)</li>
              <li>Daily Spark job computes settlement amounts → initiates bank transfers via ACH/SWIFT</li>
            </ul>
          </section>
          <section>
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
          <section>
            <h3>PostgreSQL: Payments</h3>
            <CodeBlock language="sql" code={"CREATE TABLE payments (\n    payment_id      UUID PRIMARY KEY,\n    merchant_id     UUID NOT NULL,\n    amount          BIGINT NOT NULL,          -- in cents\n    currency        VARCHAR(3) NOT NULL,\n    status          VARCHAR(20) NOT NULL,     -- created, authorized, captured, refunded, failed\n    payment_method  VARCHAR(64),              -- token reference\n    capture_method  VARCHAR(20),              -- 'automatic' or 'manual'\n    description     TEXT,\n    metadata        JSONB,\n    psp_reference   VARCHAR(128),             -- PSP's transaction ID\n    psp_name        VARCHAR(64),              -- which PSP processed it\n    failure_reason  TEXT,\n    idempotency_key VARCHAR(128) UNIQUE,\n    created_at      TIMESTAMP NOT NULL,\n    updated_at      TIMESTAMP NOT NULL,\n    INDEX idx_merchant (merchant_id, created_at DESC),\n    INDEX idx_status (status)\n);"} />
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
              <li>State the golden rule immediately: payments must never double-charge — idempotency keys on every create/capture request are non-negotiable.</li>
              <li>Model the flow as a Saga pattern: authorize → capture → settle, with explicit compensation (void/refund) on each failure step.</li>
              <li>Insist on ACID transactions in PostgreSQL for the ledger — CAP Theorem trade-offs that favor availability over consistency are unacceptable here.</li>
              <li>Minimize PCI scope: card data never touches your servers; tokenize at the edge and store only vault references.</li>
              <li>Design webhook ingestion as idempotent event processing — PSPs retry notifications and out-of-order delivery is normal.</li>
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
