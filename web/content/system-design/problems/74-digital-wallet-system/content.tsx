import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Total wallets", calculation: "Given", value: "100M" },
  { metric: "Active wallets (monthly)", calculation: "Given", value: "30M" },
  { metric: "Transactions / day", calculation: "Given (assumption documented in value)", value: "50M" },
  { metric: "Transactions / sec (peak)", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "~600 (peak 5K)" },
  { metric: "Ledger entries / day", calculation: "50M txns × 2 (double-entry)", value: "100M (double-entry)" },
  { metric: "Ledger storage / year", calculation: "Given", value: "~18 TB" },
  { metric: "Redis keys (active)", calculation: "Given", value: "~65M" },
];

const faultToleranceRows = [
  { concern: "Double-spend", solution: "SELECT FOR UPDATE row lock; CHECK(balance >= 0) constraint as safety net" },
  { concern: "Duplicate transaction", solution: "Idempotency key with UNIQUE constraint + Redis fast-path check" },
  { concern: "Ledger inconsistency", solution: "Double-entry: SUM(all entries) must = 0; hourly automated reconciliation" },
  { concern: "DB failover", solution: "Synchronous replication to standby; zero data loss on failover" },
  { concern: "Kafka publish failure", solution: "Transactional outbox pattern: event stored in DB atomically with txn" },
  { concern: "Cross-shard P2P transfer", solution: "Saga with compensating transaction (debit → credit; if credit fails → reverse debit)" },
];

const doubleEntryLedger = `Every transaction creates TWO ledger entries:
  Debit from one account, Credit to another. Sum of all entries = 0.

P2P Transfer: Alice sends $50 to Bob
  Entry 1: Alice's wallet DEBIT  -$50
  Entry 2: Bob's wallet   CREDIT +$50
  Sum: 0 ?

Top-up: Alice adds $100 from bank
  Entry 1: Alice's wallet  CREDIT +$100
  Entry 2: External_bank   DEBIT  -$100
  Sum: 0 ?

Merchant Payment: Alice pays $25 to Merchant M
  Entry 1: Alice's wallet      DEBIT  -$25
  Entry 2: Merchant M's wallet CREDIT +$24.25
  Entry 3: Platform fee account CREDIT +$0.75 (3% commission)
  Sum: 0 ?`;

const atomicUpdate = `Critical: Two concurrent requests to spend Alice's last $50

Solution: PostgreSQL serializable transaction + row lock:

BEGIN TRANSACTION ISOLATION LEVEL SERIALIZABLE;
  SELECT balance FROM wallets WHERE user_id = 'alice' FOR UPDATE;
  IF balance >= 50 THEN
    UPDATE wallets SET balance = balance - 50 WHERE user_id = 'alice';
    INSERT INTO ledger_entries (wallet_id, type, amount, ...) VALUES (...);
  ELSE
    RAISE 'Insufficient funds';
  END IF;
COMMIT;`;

const idempotentTxn = `User clicks "Send $50" but network timeout. Client retries.

Every API call includes idempotency_key (generated client-side per action):
  POST /api/v1/wallet/transfer
  Idempotency-Key: "txn-uuid-abc-123"
  { "to_user_id": "bob", "amount": 50.00 }

Server:
  1. Check: SELECT * FROM transactions WHERE idempotency_key = 'txn-uuid-abc-123'
  2. If not exists -> process transfer -> store result with idempotency_key
  3. Redis: SET idempotency:{key} {result} EX 86400`;

const walletsSchema = `CREATE TABLE wallets (
    wallet_id       UUID PRIMARY KEY,
    user_id         UUID UNIQUE NOT NULL,
    status          ENUM('active','frozen','closed','pending_kyc') NOT NULL DEFAULT 'active',
    kyc_level       ENUM('none','basic','verified','enhanced') DEFAULT 'none',
    daily_limit     DECIMAL(10,2) DEFAULT 5000.00,
    monthly_limit   DECIMAL(12,2) DEFAULT 50000.00,
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    updated_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE wallet_balances (
    wallet_id       UUID NOT NULL REFERENCES wallets,
    currency        CHAR(3) NOT NULL,
    balance         DECIMAL(15,2) NOT NULL DEFAULT 0 CHECK (balance >= 0),
    pending_in      DECIMAL(15,2) DEFAULT 0,
    pending_out     DECIMAL(15,2) DEFAULT 0,
    updated_at      TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (wallet_id, currency)
);

CREATE TABLE ledger_entries (
    entry_id        BIGSERIAL PRIMARY KEY,
    transaction_id  UUID NOT NULL,
    wallet_id       UUID NOT NULL,
    currency        CHAR(3) NOT NULL,
    entry_type      ENUM('debit','credit') NOT NULL,
    amount          DECIMAL(15,2) NOT NULL,
    balance_after   DECIMAL(15,2) NOT NULL,
    description     TEXT,
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    INDEX idx_wallet (wallet_id, created_at DESC),
    INDEX idx_transaction (transaction_id)
) PARTITION BY RANGE (created_at);

CREATE TABLE transactions (
    transaction_id  UUID PRIMARY KEY,
    idempotency_key VARCHAR(64) UNIQUE,
    type            ENUM('topup','transfer','payment','withdrawal','reward','refund') NOT NULL,
    from_wallet_id  UUID,
    to_wallet_id    UUID,
    amount          DECIMAL(15,2) NOT NULL,
    currency        CHAR(3) NOT NULL,
    status          ENUM('pending','completed','failed','reversed') NOT NULL,
    metadata        JSONB,
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    updated_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE outbox (
    outbox_id       BIGSERIAL PRIMARY KEY,
    aggregate_type  VARCHAR(50) NOT NULL,
    aggregate_id    UUID NOT NULL,
    event_type      VARCHAR(50) NOT NULL,
    payload         JSONB NOT NULL,
    published       BOOLEAN DEFAULT FALSE,
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    INDEX idx_unpublished (published, created_at) WHERE published = FALSE
);`;

const redisKeys = `balance:{user_id}:{currency}  → DECIMAL (cached balance), TTL 60s
idempotency:{key}             → JSON (cached response), TTL 86400s
daily_spent:{user_id}         → DECIMAL (INCRBY on each spend), TTL resets at midnight
fraud:velocity:{user_id}      → ZSET (timestamps of recent txns), TTL 300s
fraud:device:{user_id}        → SET of known device fingerprints`;

const topUpApi = `POST /api/v1/wallet/top-up
Idempotency-Key: "topup-uuid"
{ "amount": 100.00, "currency": "USD", "source": "bank_transfer", "source_ref": "bank-txn-id" }
? 200 { "transaction_id": "txn-uuid", "new_balance": 150.00, "status": "pending" }

POST /api/v1/wallet/transfer
Idempotency-Key: "transfer-uuid"
{ "to_user_id": "bob-uuid", "amount": 50.00, "currency": "USD", "note": "Lunch" }
? 200 { "transaction_id": "txn-uuid", "new_balance": 100.00 }

POST /api/v1/wallet/withdraw
Idempotency-Key: "withdraw-uuid"
{ "amount": 200.00, "currency": "USD", "bank_account_id": "ba-uuid" }
? 200 { "transaction_id": "txn-uuid", "new_balance": 75.00, "status": "pending" }

GET /api/v1/wallet/balance
? { "balances": [{"currency": "USD", "available": 75.00, "pending": 0.00}] }`;

const crossShardSaga = `SAME-SHARD (Alice and Bob on same PostgreSQL shard):
  PostgreSQL transaction wraps BOTH operations:
    BEGIN; UPDATE alice balance; INSERT ledger; UPDATE bob balance; INSERT ledger; COMMIT;
    If any step fails → entire transaction rolls back.

CROSS-SHARD (Alice on shard 1, Bob on shard 2):
  Cannot use single DB transaction across shards. Use saga pattern:
  
  Step 1: Debit Alice (shard 1)
    BEGIN; UPDATE alice balance -= 50; INSERT ledger; INSERT txn status='debit_done'; COMMIT;
  
  Step 2: Credit Bob (shard 2)
    BEGIN; UPDATE bob balance += 50; INSERT ledger; UPDATE txn status='completed'; COMMIT;
  
  If Step 2 fails:
    Compensating transaction on shard 1:
    BEGIN; UPDATE alice balance += 50; INSERT reversal ledger; UPDATE txn status='reversed'; COMMIT;`;

const pgVsDynamo = `PostgreSQL ?:
  - ACID with serializable isolation for critical paths
  - CHECK(balance >= 0): database rejects any update that would violate this
  - Multi-row atomic: debit Alice + credit Bob + 2 ledger entries + outbox = 1 commit
  - Rich query support for compliance and reconciliation
  - Partitioning: ledger_entries partitioned by month for fast queries

DynamoDB:
  - Has transactions (up to 100 items in TransactWriteItems)
  - No CHECK constraints → application must enforce balance >= 0
  - No JOINs → reconciliation queries become application-level nightmares

Cassandra ? (critically inappropriate):
  - No multi-row transactions → CANNOT atomically debit + credit
  - Eventual consistency → two reads might show different balances
  → Financial regulators would reject this architecture`;

const transactionalOutbox = `Direct Kafka publish (naive approach):
  1. BEGIN; UPDATE balance; INSERT ledger; COMMIT;
  2. kafka.send("txn-events", event)  // ? this can fail!
  ✗ No atomicity between DB commit and event publish.

Transactional Outbox ? (recommended):
  1. BEGIN;
       UPDATE balance; INSERT ledger; INSERT INTO outbox (event_payload);
     COMMIT;  // all-or-nothing, including the outbox row
  2. Background poller: SELECT * FROM outbox WHERE published = FALSE ORDER BY created_at;
  3. For each: kafka.send(event) → on success: UPDATE outbox SET published = TRUE;
  
  ✓ Atomicity: outbox row committed with the transaction
  ✓ At-least-once delivery: poller retries until published = TRUE`;



const kafkaEventDesign = `Topic: digital_wallet_system-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "digital_wallet_system-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: digital_wallet_system-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Digital Wallet System: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors(["payment"], []);
export const content: ProblemContent = {
  slug: "74-digital-wallet-system",
  category: "fintech-payments",
  difficulty: "hard",
  companies: ["PayPal","Block","Google","Apple"],
  apiErrorDomains: ["payment"],
  relatedConcepts: ["11-distributed-transactions-2pc-vs-saga","07-cap-theorem-and-consistency-models","23-wal-and-data-durability","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "74-digital-wallet-system",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  "preamble": {
    "prompt": "Design Digital Wallet System.",
    "clarifyingQuestions": [
      {
        "question": "Authorize-only vs capture later? Refunds and chargebacks in scope?",
        "why": "Sets idempotency, ledger, and reconciliation boundaries."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
      }
    ],
    "inScope": [
      "Balance consistency (serializable transactions)",
      "Top-up/withdraw flows",
      "P2P transfer",
      "Fraud checks",
      "KYC integration",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Fraud ML model training (#75) — rules engine is enough unless asked",
      "Merchant onboarding / KYC workflows",
      "Building a PSP or bank from scratch"
    ],
    "assumptions": [
      "Strong consistency required on money/inventory paths — clarify idempotency early",
      "External PSP or bank APIs exist; design integration boundaries only",
      "99.99% availability target for the commit/authorize path"
    ]
  },
  "probes": [
    {
      "question": "How would you design Balance consistency (serializable transactions)?",
      "answer": "Balance consistency (serializable transactions): When designing balance consistency (serializable transactions) in digital wallet system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare balance consistency (serializable transactions) to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design top-up/withdraw flows?",
      "answer": "top-up/withdraw flows: append-only ledger per wallet. Top-up via PSP webhook; P2P as double-entry transfer. Idempotency on all APIs.",
      "level": "senior"
    },
    {
      "question": "How would you design P2P transfer?",
      "answer": "P2P transfer: tracker for peer discovery; rarest-first chunk exchange. NAT via STUN/TURN. SHA-1 per chunk for integrity.",
      "level": "senior"
    },
    {
      "question": "How would you design fraud checks?",
      "answer": "fraud checks: rules for hard blocks (velocity, geo impossibility); ML for score-based review queue. Graph edges link devices/cards/merchants — ring detection via connected components. Optimize for precision on auto-decline (false positive = lost customer). Human review SLA for borderline scores. Never train on PII in logs.",
      "level": "staff"
    },
    {
      "question": "How would you design KYC integration?",
      "answer": "KYC integration: When designing kyc integration in digital wallet system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare kyc integration to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "Database connection pool exhaustion and lock contention on hot inventory rows — p99 latency spikes cause timeout retries that make it worse. Fix: queue writes, partition ledger, shorten transactions, idempotent retries with dedup.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core digital wallet system flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
  }
} as any,
  title: "Design a Digital Wallet System",
  order: 74,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Wallet balance</strong>: Maintain a monetary balance per user</li>
          <li><strong>Top-up</strong>: Add funds via bank transfer, credit card, or external payment</li>
          <li><strong>Send money (P2P)</strong>: Transfer funds between wallet users instantly</li>
          <li><strong>Pay merchants</strong>: Pay at checkout using wallet balance</li>
          <li><strong>Transaction history</strong>: View all credits, debits, and transfers with details</li>
          <li><strong>Withdraw</strong>: Cash out wallet balance to bank account</li>
          <li><strong>Multi-currency</strong>: Hold balances in multiple currencies with conversion</li>
          <li><strong>Rewards/cashback</strong>: Credit rewards directly to wallet</li>
          <li><strong>Spending limits</strong>: Configurable daily/monthly transaction limits</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Strong Consistency (ACID)</strong>: Balance must NEVER go negative; no double-spend</li>
          <li><strong>Effectively-once posting</strong>: At-least-once delivery with idempotency keys: duplicate requests return the same ledger entry</li>
          <li><strong>Low Latency</strong>: P2P transfer completes in &lt; 500 ms</li>
          <li><strong>High Availability</strong>: 99.999%: wallet is the user's money</li>
          <li><strong>Auditability</strong>: Every balance change has an immutable audit trail (double-entry ledger)</li>
          <li><strong>Security</strong>: PCI DSS, encryption at rest/transit, fraud detection</li>
          <li><strong>Scale</strong>: 100M+ wallets, 50M+ transactions/day</li>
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
            <h3>Double-Entry Ledger: The Foundation</h3>
            <CodeBlock language="text" code={doubleEntryLedger} />
            <p><strong>Why double-entry?</strong> Self-validating (SUM=0), complete audit trail, regulatory requirement, reconciliation.</p>
          </section>

          <section>
            <h3>Atomic Balance Update: Preventing Double-Spend</h3>
            <CodeBlock language="text" code={atomicUpdate} />
          </section>

          <section>
            <h3>Idempotent Transactions</h3>
            <CodeBlock language="text" code={idempotentTxn} />
            <p><strong>Three layers of defense:</strong> (1) Redis fast-path &lt; 1ms, (2) PostgreSQL UNIQUE constraint, (3) Application-level FOR UPDATE within transaction.</p>
          </section>

          <section>
            <h3>Multi-Currency Wallet</h3>
            <p>User can hold balances in multiple currencies (USD, EUR, GBP, INR). <code>wallet_balances</code> table has ONE row per (user_id, currency) pair. Cross-currency transfers use FX rate service cached in Redis with 30s TTL.</p>
          </section>

          <section>
            <h3>Settlement and Reconciliation</h3>
            <p>Daily batch process: Net position calculation, bank settlement via ACH/SEPA, reconciliation matching bank confirmations against ledger, merchant settlement weekly/daily.</p>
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
          <CodeBlock language="http" code={topUpApi} />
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
            <h3>PostgreSQL: Source of Truth</h3>
            <CodeBlock language="sql" code={walletsSchema} />
          </section>
          <section>
            <h3>Redis</h3>
            <CodeBlock language="text" code={redisKeys} />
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
          <ContentTable headers={["Concern", "Solution"]} rows={faultToleranceRows} />

          <section>
            <h3>Partial Failure in P2P Transfer</h3>
            <CodeBlock language="text" code={crossShardSaga} />
          </section>

          <section>
            <h3>Transactional Outbox vs Direct Kafka Publish</h3>
            <CodeBlock language="text" code={transactionalOutbox} />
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
              <li>Lead with correctness over speed: a double-charge is worse than 500 ms latency — idempotency is the most critical pattern.</li>
              <li>Walk through P2P transfer as a cross-shard saga: debit sender → credit suspense → debit suspense → credit recipient with compensating rollback.</li>
              <li>Explain three-layer idempotency: Redis fast-path check, PostgreSQL UNIQUE on idempotency_key, application-level FOR UPDATE lock.</li>
              <li>Cover KYC tier limits enforced at transfer time — Level 1 ($500/day) through Level 3 ($50K/day) based on verification depth.</li>
              <li>Mention transactional outbox for Kafka events — never publish balance-change notifications outside the DB transaction.</li>
              <li>Discuss real-time fraud tier (velocity, geo-anomaly) blocking transfers before ledger write, with batch graph analysis nightly.</li>
              <li>Common pitfall: updating balance with read-modify-write without row locking — concurrent withdrawals on a $500 balance both succeed at $400 each.</li>
            </ul>
          </section>
          <section>
            <h3>Regulatory Compliance (KYC / AML / CTR)</h3>
            <ul>
              <li>KYC: Level 1 (email+phone ? $500/day), Level 2 (govt ID ? $5K/day), Level 3 (address+income ? $50K/day)</li>
              <li>AML: Transaction monitoring, SAR filing, sanctions screening (OFAC/EU), PEP screening</li>
              <li>CTR: Required for cash transactions &gt; $10,000/day</li>
              <li>Data retention: 7 years minimum (BSA requirement)</li>
              <li>Money transmitter license required per US state; e-money license for EU (EMD2)</li>
            </ul>
          </section>

          <section>
            <h3>Fraud Detection: Real-Time + Batch</h3>
            <p><strong>Tier 1 (Real-time):</strong> Rule-based checks: velocity, amount anomaly, geo-anomaly, device fingerprint, recipient risk, time anomaly. Redis-backed with sliding window counters.</p>
            <p><strong>Tier 2 (Batch):</strong> ML model + graph analysis: network analysis (mule accounts), circular transfer detection, behavioral profiling. Spark + Kafka + ClickHouse.</p>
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
            <h3>Why PostgreSQL (Not DynamoDB/Cassandra) for Wallets</h3>
            <CodeBlock language="text" code={pgVsDynamo} />
          </section>

          <section>
            <h3>Sharding Strategy</h3>
            <p>Shard key: user_id (hash-based). With 64 shards, ~98.5% of P2P transfers are cross-shard ? saga pattern is the common case. Saga adds ~50ms latency: well within 500ms SLA.</p>
          </section>

          <section>
            <h3>Idempotency: The Most Critical Pattern for Wallets</h3>
            <p>At 50M txns/day × 2% retry rate = 1M retries/day. Without idempotency: 1M potential double-charges per day. Three layers: Redis fast-path, PostgreSQL UNIQUE, application FOR UPDATE.</p>
          </section>
        </div>
      ),
    },
  ],
};
