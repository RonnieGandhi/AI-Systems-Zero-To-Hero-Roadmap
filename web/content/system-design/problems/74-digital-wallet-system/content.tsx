import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Total wallets", calculation: "Given", value: "100M" },
  { metric: "Active wallets (monthly)", calculation: "Given", value: "30M" },
  { metric: "Transactions / day", calculation: "Given (assumption documented in value)", value: "50M" },
  { metric: "Transactions / sec (peak)", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "~600 (peak 5K)" },
  { metric: "Ledger entries / day", calculation: "50M txns x 2 (double-entry)", value: "100M (double-entry)" },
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
  Sum: 0 (Balanced)

Top-up: Alice adds $100 from bank
  Entry 1: Alice's wallet  CREDIT +$100
  Entry 2: External_bank   DEBIT  -$100
  Sum: 0 (Balanced)

Merchant Payment: Alice pays $25 to Merchant M
  Entry 1: Alice's wallet      DEBIT  -$25
  Entry 2: Merchant M's wallet CREDIT +$24.25
  Entry 3: Platform fee account CREDIT +$0.75 (3% commission)
  Sum: 0 (Balanced)`;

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
Response: 200 OK
{ "transaction_id": "txn-uuid", "new_balance": 150.00, "status": "pending" }

POST /api/v1/wallet/transfer
Idempotency-Key: "transfer-uuid"
{ "to_user_id": "bob-uuid", "amount": 50.00, "currency": "USD", "note": "Lunch" }
Response: 200 OK
{ "transaction_id": "txn-uuid", "new_balance": 100.00 }

POST /api/v1/wallet/withdraw
Idempotency-Key: "withdraw-uuid"
{ "amount": 200.00, "currency": "USD", "bank_account_id": "ba-uuid" }
Response: 200 OK
{ "transaction_id": "txn-uuid", "new_balance": 75.00, "status": "pending" }

GET /api/v1/wallet/balance
Response: 200 OK
{ "balances": [{"currency": "USD", "available": 75.00, "pending": 0.00}] }`;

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

const pgVsDynamo = `PostgreSQL (Recommended):
  - ACID with serializable isolation for critical paths
  - CHECK(balance >= 0): database rejects any update that would violate this
  - Multi-row atomic: debit Alice + credit Bob + 2 ledger entries + outbox = 1 commit
  - Rich query support for compliance and reconciliation
  - Partitioning: ledger_entries partitioned by month for fast queries

DynamoDB:
  - Has transactions (up to 100 items in TransactWriteItems)
  - No CHECK constraints → application must enforce balance >= 0
  - No JOINs → reconciliation queries become application-level nightmares

Cassandra (Critically Inappropriate):
  - No multi-row transactions → CANNOT atomically debit + credit
  - Eventual consistency → two reads might show different balances
  → Financial regulators would reject this architecture`;

const transactionalOutbox = `Direct Kafka publish (naive approach):
  1. BEGIN; UPDATE balance; INSERT ledger; COMMIT;
  2. kafka.send("txn-events", event)  // Failure point without transaction atomicity
  ✗ No atomicity between DB commit and event publish.

Transactional Outbox (Recommended):
  1. BEGIN;
       UPDATE balance; INSERT ledger; INSERT INTO outbox (event_payload);
     COMMIT;  // all-or-nothing, including the outbox row
  2. Background poller: SELECT * FROM outbox WHERE published = FALSE ORDER BY created_at;
  3. For each: kafka.send(event) → on success: UPDATE outbox SET published = TRUE;
  
  ✓ Atomicity: outbox row committed with the transaction
  ✓ At-least-once delivery: poller retries until published = TRUE`;

const kafkaEventDesign = `Topic: txn-events
  Partitions: 256
  Partition key: wallet_id (preserves per-wallet transaction ordering)
  Retention: 30 days (compliance + replay)
  Replication factor: 3, min.insync.replicas: 2

Producer: Transactional outbox (same DB txn as ledger INSERT; never direct publish)
  Event: { txn_id, wallet_id, type, amount, currency, counterparty_id, balance_after, timestamp }

Consumer groups:
  1. notification: email/SMS/push on every balance change
  2. fraud-detection: velocity, geo-anomaly, mule network scoring
  3. analytics: ClickHouse txn volume trends
  4. kyc-aml: sanctions screening on large transfers
  5. settlement: daily batch net positions to bank gateway

Sync path: double-entry ledger INSERT + outbox row in single ACID txn < 100ms
Async path: outbox poller publishes to Kafka; consumers at-least-once + idempotent
DLQ: txn-events-dlq; alert if outbox unpublished rows > 1000`;

const commonApiErrors = buildApiErrors(["payment"], []);

export const content: ProblemContent = {
  slug: "74-digital-wallet-system",
  quickCard: {
    kind: "hld",
    archetype: "A money ledger where correctness beats speed. Double-entry rows, a row lock and an idempotency key keep every transfer exactly-once and never negative.",
    decisions: [
      { choice: "PostgreSQL over DynamoDB or Cassandra", why: "Debit, credit, ledger rows and outbox row commit as one unit, and `CHECK(balance >= 0)` rejects any violating update." },
      { choice: "SERIALIZABLE transaction plus `SELECT FOR UPDATE` on the wallet row", why: "Two concurrent spends of Alice's last $50 cannot both pass the balance check." },
      { choice: "Double-entry ledger where every transaction sums to zero", why: "It is self-validating, leaves a full audit trail and lets an hourly job check `SUM(entries) = 0`." },
      { choice: "Three idempotency layers on every transfer", why: "Redis fast path, `UNIQUE` on `idempotency_key` and `FOR UPDATE`, because a 2% retry rate means 1M retries a day." },
      { choice: "Saga for cross-shard P2P transfers", why: "With 64 shards about 98.5% of transfers cross shards, so debit, credit and a compensating reversal is the common path." },
      { choice: "Transactional outbox for Kafka events", why: "The event row commits with the ledger write, and a poller retries until `published = TRUE`." },
    ],
    numbers: [
      { label: "transactions per day", value: "50M" },
      { label: "average and peak transactions per second", value: "~600 (peak 5K)" },
      { label: "ledger entries per day", value: "100M" },
      { label: "ledger storage per year", value: "~18 TB" },
    ],
    failures: [
      { what: "Double-spend from a missing idempotency check", fix: "Add `UNIQUE` on `idempotency_key`, refund the duplicate and fix the client SDK retry logic." },
      { what: "Saga debits Alice but the credit to Bob fails", fix: "Run a compensating reversal on the source shard, and send sagas stuck over 5 minutes to a manual ops queue." },
      { what: "Row lock contention on hot merchant wallets", fix: "Queue writes per `wallet_id`, shorten transaction scope and dedupe retries, because timeout retries amplify load." },
    ],
    followUps: [
      "How do you enforce daily and monthly KYC limits without slowing every transfer?",
      "How do you prove the ledger is correct every hour?",
      "The fraud service is down mid-transfer. Which payments do you allow and which do you decline?",
    ],
  },
  category: "fintech-payments",
  difficulty: "hard",
  companies: ["PayPal", "Block", "Google", "Apple"],
  apiErrorDomains: ["payment"],
  relatedConcepts: ["11-distributed-transactions-2pc-vs-saga", "07-cap-theorem-and-consistency-models", "23-wal-and-data-durability", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "74-digital-wallet-system",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Double-entry ledger, balance >= 0 invariant, idempotency key on every transfer. PostgreSQL serializable + FOR UPDATE.",
      "arch50": "Transactional outbox for Kafka events. Cross-shard P2P via saga with compensating debit.",
      "arch75": "Shard by wallet_id, hourly ledger reconciliation (SUM entries = 0), KYC gates on limits."
    },
    "preamble": {
      "prompt": "Design a digital wallet where users top up, send P2P transfers, pay merchants, and withdraw to bank, maintaining balances that are always correct and never negative.",
      "clarifyingQuestions": [
        {
          "question": "Strong consistency on balance or eventual with reconciliation?",
          "why": "Money paths require serializable transactions; eventual balance is unacceptable for regulators."
        },
        {
          "question": "Same-shard vs cross-shard P2P transfers?",
          "why": "Cross-shard needs saga; same-shard is single PostgreSQL transaction."
        },
        {
          "question": "What happens on duplicate transfer request (network retry)?",
          "why": "Idempotency-Key header + UNIQUE constraint prevents double debit at 50M txns/day."
        },
        {
          "question": "KYC level gates on transaction limits?",
          "why": "Unverified wallets capped at $500/day; enhanced KYC unlocks $50K/month."
        }
      ],
      "inScope": [
        "Double-entry ledger",
        "Balance consistency (serializable)",
        "Top-up, P2P, merchant payment, withdrawal",
        "Idempotency and fraud velocity checks",
        "KYC integration boundaries"
      ],
      "outOfScope": [
        "Fraud ML model training",
        "Building a payment service provider",
        "Merchant onboarding portal",
        "Institutional banking ledger: chart of accounts, trial balance, and 7-year audit requirements"
      ],
      "assumptions": [
        "100M wallets, 50M transactions/day (~600/sec avg, 5K peak)",
        "100M ledger entries/day (double-entry)",
        "99.99% availability on commit path; zero tolerance for negative balance"
      ]
    },
    "probes": [
      {
        "question": "How would you design balance consistency?",
        "answer": "Invariant: wallet balance never negative. PostgreSQL SERIALIZABLE + SELECT FOR UPDATE on wallet row before debit. CHECK(balance >= 0) as safety net. Double-entry: every txn creates debit + credit entries; SUM(all entries) = 0 globally. Cache balance in Redis (TTL 60s) for reads only, while writes always hit PostgreSQL. At 5K peak txns/sec, shard wallets by user_id hash across PostgreSQL shards.",
        "level": "senior"
      },
      {
        "question": "How would you design top-up and withdrawal flows?",
        "answer": "Top-up: PSP webhook confirms bank transfer → credit wallet + debit external_bank account in one transaction. Status pending until webhook. Withdrawal: debit wallet immediately, async bank payout via PSP; reverse on payout failure. Both use idempotency_key. Daily/monthly limits enforced via Redis INCR daily_spent:{user_id} with midnight TTL reset.",
        "level": "senior"
      },
      {
        "question": "How would you design P2P transfer?",
        "answer": "Same-shard: single transaction debits Alice, credits Bob, inserts 2 ledger entries + outbox row. Cross-shard saga: Step 1 debit Alice (shard 1), Step 2 credit Bob (shard 2); compensating reversal on Step 2 failure. Idempotency-Key prevents retry double-spend. Wrong answer (BitTorrent piece selection): P2P here means person-to-person money transfer.",
        "level": "senior"
      },
      {
        "question": "How would you design fraud checks?",
        "answer": "Pre-commit velocity rules in Redis: ZSET of recent txn timestamps per user, block if > 10 txns in 5 min or geo-impossible (NYC then Tokyo in 10 min). Device fingerprint SET per user flags new device + large transfer → step-up auth. Hard block auto-decline; borderline → async review. Fail-open for transfers < $20, fail-close above $500 if fraud service down.",
        "level": "staff"
      },
      {
        "question": "How would you design KYC integration?",
        "answer": "Wallet status pending_kyc until vendor webhook returns verified. kyc_level gates daily_limit and monthly_limit columns. Top-up from bank requires basic KYC; withdrawal requires verified. Store only vendor reference ID, not document images. Async webhook updates wallet status; in-flight txns checked against limit at commit time.",
        "level": "staff"
      },
      {
        "question": "What is the first thing that breaks as traffic grows 10x?",
        "answer": "Row lock contention on hot wallets (merchant settlement accounts, popular P2P recipients). p99 spikes → timeout retries amplify load. Fix: queue writes per wallet_id, partition ledger by month, shorten transaction scope, idempotent retries with dedup table.",
        "level": "senior"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Single-region monolith",
        "description": "PostgreSQL wallets + ledger, synchronous transfer API, Redis idempotency cache. Proves double-entry correctness.",
        "components": [
          "PostgreSQL (serializable)",
          "Idempotency keys",
          "PSP webhook handler",
          "Hourly reconciliation job"
        ],
        "trigger": "50M txns/day exceeds single-node write capacity"
      },
      {
        "phase": "Phase 2: Sharding and outbox",
        "description": "Shard wallets by user_id. Transactional outbox for Kafka events (notifications, analytics). Cross-shard saga for P2P.",
        "components": [
          "Wallet sharding",
          "Transactional outbox poller",
          "Saga orchestrator",
          "Ledger partition by month"
        ],
        "trigger": "Cross-shard transfer volume > 20% of P2P"
      },
      {
        "phase": "Phase 3: Multi-currency and compliance",
        "description": "Per-currency balance rows. KYC vendor integration. Read replicas for balance queries. 18 TB/year ledger archival to cold storage.",
        "components": [
          "Multi-currency ledger",
          "KYC webhook service",
          "Read replica routing",
          "Ledger cold archive (S3)"
        ],
        "trigger": "Regulatory audit requires 7-year immutable ledger export"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Transfer commit p99",
          "target": "< 200ms",
          "rationale": "5K peak txns/sec; user waits on P2P confirmation screen"
        },
        {
          "metric": "Balance correctness",
          "target": "Zero negative balances",
          "rationale": "CHECK constraint + hourly SUM(entries)=0 reconciliation"
        },
        {
          "metric": "Availability (commit path)",
          "target": "99.99%",
          "rationale": "Sync replication to standby; failover < 30s"
        },
        {
          "metric": "Idempotency dedup hit rate",
          "target": "Track retries",
          "rationale": "Network retries at 50M txns/day; duplicate without key = double spend"
        }
      ],
      "incidents": [
        {
          "scenario": "Double-spend from missing idempotency check",
          "detection": "Duplicate transaction_id in support tickets; reconciliation finds duplicate ledger entries",
          "mitigation": "UNIQUE on idempotency_key; refund duplicate; post-mortem on client SDK retry logic"
        },
        {
          "scenario": "Cross-shard saga partial failure (debited, not credited)",
          "detection": "Saga timeout alert; user complaint; hourly reconciliation mismatch",
          "mitigation": "Compensating reversal on source shard; manual ops queue for stuck sagas > 5 min"
        },
        {
          "scenario": "Kafka publish lost after DB commit",
          "detection": "Outbox poller lag; notification not sent but balance updated",
          "mitigation": "Transactional outbox: event committed with txn; poller retries until published=true"
        }
      ],
      "costDrivers": [
        "PostgreSQL IOPS on ledger append (100M entries/day)",
        "Ledger storage ~18 TB/year (partition + archive)",
        "Redis keys for 65M active balance caches",
        "PSP fees on top-up/withdrawal rails"
      ],
      "multiRegion": "Wallet writes in home region (data residency). Read replicas for balance queries in user region. Cross-region P2P routes to primary shard owner. Ledger is append-only; async replication is acceptable for analytics, not for balance reads."
    }
  },
  title: "Design a Digital Wallet System",
  order: 74,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <div className="p-4 rounded-xl border border-line bg-panel mb-4">
            <p className="text-sm">
              <strong>Consumer wallet UX</strong>: top-up, P2P transfer, and balance display. For institutional double-entry ledger and compliance depth, see <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger System</Link>.
            </p>
          </div>
          <p>Start by confirming which wallet flows are in scope: top-up, P2P, merchant pay, withdrawal. Ask about KYC limits and whether cross-shard transfers need a saga for this round.</p>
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
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will care most about ACID balance consistency and idempotent money movement. State the invariant early: a wallet balance must never go negative, and duplicate requests must return the same ledger entry.</p>
          <ul>
            <li><strong>Strong Consistency (ACID)</strong>: Balance must NEVER go negative; no double-spend</li>
            <li><strong>Effectively-once posting</strong>: At-least-once delivery with idempotency keys: duplicate requests return the same ledger entry</li>
            <li><strong>Low Latency</strong>: P2P transfer completes in &lt; 500 ms</li>
            <li><strong>High Availability</strong>: 99.999%: wallet is the user's money</li>
            <li><strong>Auditability</strong>: Every balance change has an immutable audit trail (double-entry ledger)</li>
            <li><strong>Security</strong>: PCI DSS, encryption at rest/transit, fraud detection</li>
            <li><strong>Scale</strong>: 100M+ wallets, 50M+ transactions/day</li>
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
          <p>Run this math before you shard the ledger. Transactions per day and double-entry volume tell you PostgreSQL write pressure; peak QPS drives SERIALIZABLE contention planning.</p>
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
            <p className="text-sm text-muted">In the room: lead with correctness over speed: a double-charge is worse than 500 ms latency, making idempotency the headline pattern.</p>
          </div>

          <p>
            Walk your interviewer through the money-movement flows first. A digital wallet is a consumer-facing balance product: users top up, send P2P transfers, pay merchants, and withdraw. The ledger mechanics overlap with the double-entry accounting principles in <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger System</Link> and multi-currency mechanics in <Link prefetch={false} href="/system-design/problems/79-multi-currency-payment" className="content-internal-link">Multi-Currency Payment</Link>, but here the interview focus is product flows: idempotency, KYC limits, cross-shard P2P sagas, and fraud velocity, rather than institutional bookkeeping like trial balance or regulatory close. For distributed transaction guarantees, review <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link>.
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
            <h3>Double-Entry Ledger: The Foundation</h3>
            <p>I start with double-entry ledger invariants because every flow (top-up, P2P, and withdrawal) must balance debits and credits.</p>
            <p>Double-entry is non-negotiable for money systems; explain why SUM(entries) = 0 is your self-check before your interviewer asks about reconciliation.</p>
            <p>
              Every money movement creates balanced debit and credit entries. This is the same invariant explored in <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger System</Link>, but scoped to user wallets rather than a full chart of accounts. The wallet service owns user-facing balances; platform fee and external-bank accounts are internal ledger accounts.
            </p>
            <CodeBlock language="text" code={doubleEntryLedger} />
            <p><strong>Why double-entry?</strong> Self-validating (SUM=0), complete audit trail, regulatory requirement, reconciliation.</p>
          </section>

          <section>
            <h3>Atomic Balance Update: Preventing Double-Spend</h3>
            <p>P2P transfers need SERIALIZABLE isolation or SELECT FOR UPDATE, because interviewers will ask how you prevent double-spend under concurrent requests.</p>
            <CodeBlock language="text" code={atomicUpdate} />
          </section>

          <section>
            <h3>Idempotent Transactions</h3>
            <p>Idempotency keys are non-negotiable at 50M transactions/day: walk through Redis fast-path, UNIQUE constraint, and FOR UPDATE as three defense layers.</p>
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
          <section>
            <h3>Digital Wallet REST APIs</h3>
            <p>Endpoints for top-up, P2P money transfer, withdrawal, and multi-currency balance queries with mandatory idempotency key headers.</p>
            <CodeBlock language="http" code={topUpApi} />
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
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Correctness over speed: idempotency is headline (5 min)</li>
                  <li>Consumer wallet flows vs institutional banking ledger scope (6 min)</li>
                  <li>P2P transfer as cross-shard saga with compensations (5 min)</li>
                  <li>Three-layer idempotency: Redis, UNIQUE key, FOR UPDATE (5 min)</li>
                  <li>KYC tier limits enforced at transfer time (4 min)</li>
                </ul>
              </li>
              <li>Lead with correctness over speed: a double-charge is worse than 500 ms latency, and idempotency is the most critical pattern.</li>
              <li>Clarify scope boundaries: this article covers consumer wallet flows (top-up, P2P, merchant pay), whereas <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger System</Link> covers institutional ledger needs such as chart of accounts, trial balance, and 7-year audit logs.</li>
              <li>Walk through P2P transfer as a cross-shard saga: debit sender → credit suspense → debit suspense → credit recipient with compensating rollback.</li>
              <li>Explain three-layer idempotency: Redis fast-path check, PostgreSQL UNIQUE on idempotency_key, application-level FOR UPDATE lock.</li>
              <li>Cover KYC tier limits enforced at transfer time: Level 1 ($500/day) through Level 3 ($50K/day) based on verification depth.</li>
              <li>Mention transactional outbox for Kafka events: never publish balance-change notifications outside the DB transaction.</li>
              <li>Discuss real-time fraud tier (velocity, geo-anomaly) blocking transfers before ledger write, with batch graph analysis nightly.</li>
              <li>Common pitfall: updating balance with read-modify-write without row locking, concurrent withdrawals on a $500 balance could both succeed at $400 each.</li>
            </ul>
          </section>
          <section>
            <h3>Regulatory Compliance (KYC / AML / CTR)</h3>
            <ul>
              <li>KYC: Level 1 (email and phone: $500/day), Level 2 (government ID: $5K/day), Level 3 (address and income: $50K/day)</li>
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
            <p>Wallet ledgers trade ACID guarantees against horizontal scale, balancing PostgreSQL sharding against eventual balance snapshots.</p>
            <CodeBlock language="text" code={pgVsDynamo} />
          </section>

          <section>
            <h3>Sharding Strategy</h3>
            <p>Shard key: user_id (hash-based). With 64 shards, ~98.5% of P2P transfers are cross-shard, so the saga pattern is the common case. Saga adds ~50ms latency: well within 500ms SLA.</p>
          </section>

          <section>
            <h3>Idempotency: The Most Critical Pattern for Wallets</h3>
            <p>At 50M txns/day x 2% retry rate = 1M retries/day. Without idempotency: 1M potential double-charges per day. Three layers: Redis fast-path, PostgreSQL UNIQUE, application FOR UPDATE.</p>
          </section>
        </div>
      ),
    },
  ],
};
