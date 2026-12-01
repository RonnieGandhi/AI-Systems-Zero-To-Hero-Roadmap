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
  { metric: "Transactions / sec (average and peak)", calculation: "Average: 50M ÷ 86,400 s ≈ 579, rounded to ~600. Peak of 5K is about 8.6x the average", value: "~600 (peak 5K)" },
  { metric: "Ledger entries / day", calculation: "50M txns x 2 (double-entry)", value: "100M (double-entry)" },
  { metric: "Ledger storage / year", calculation: "Given. 100M entries/day x 365 ≈ 36.5B entries, so ~18 TB implies roughly 490 bytes per entry including indexes", value: "~18 TB" },
  { metric: "Redis keys (active)", calculation: "Given", value: "~65M" },
];

const faultToleranceRows = [
  { concern: "Double-spend", solution: "SELECT FOR UPDATE row lock, with a CHECK(balance >= 0) constraint as the safety net" },
  { concern: "Duplicate transaction", solution: "Idempotency key with UNIQUE constraint plus a Redis fast-path check" },
  { concern: "Ledger inconsistency", solution: "Double-entry means SUM(all entries) must equal 0, verified by an hourly automated reconciliation" },
  { concern: "DB failover", solution: "Synchronous replication to a standby, so failover loses no data" },
  { concern: "Kafka publish failure", solution: "Transactional outbox pattern, where the event is stored in the DB atomically with the txn" },
  { concern: "Cross-shard P2P transfer", solution: "Saga with a compensating transaction: debit the sender, then credit the recipient, and if the credit fails then reverse the debit" },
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

const atomicUpdate = `-- Critical: two concurrent requests try to spend Alice's last $50.
-- Solution: a PostgreSQL serializable transaction plus a row lock.

BEGIN TRANSACTION ISOLATION LEVEL SERIALIZABLE;
  SELECT balance FROM wallet_balances
   WHERE wallet_id = :alice_wallet AND currency = 'USD' FOR UPDATE;
  IF balance >= 50 THEN
    UPDATE wallet_balances SET balance = balance - 50
     WHERE wallet_id = :alice_wallet AND currency = 'USD';
    INSERT INTO ledger_entries (wallet_id, entry_type, amount, ...) VALUES (...);
  ELSE
    RAISE 'Insufficient funds';
  END IF;
COMMIT;`;

const idempotentTxn = `User clicks "Send $50" but the network times out. The client retries.

Every API call includes an idempotency_key (generated client-side per action):
  POST /api/v1/wallet/transfer
  Idempotency-Key: "txn-uuid-abc-123"
  { "to_user_id": "bob", "amount": 50.00 }

Server:
  1. Redis fast path: GET idempotency:{key}. On a hit, return the cached response.
  2. Check: SELECT * FROM transactions WHERE idempotency_key = 'txn-uuid-abc-123'
  3. If not exists -> process transfer -> store result with idempotency_key
     (the UNIQUE constraint rejects a racing duplicate insert)
  4. Redis: SET idempotency:{key} {result} EX 86400`;

const walletsSchema = `CREATE TABLE wallets (
    wallet_id       UUID PRIMARY KEY,
    user_id         UUID UNIQUE NOT NULL,
    status          TEXT NOT NULL DEFAULT 'pending_kyc'
                    CHECK (status IN ('active','frozen','closed','pending_kyc')),
    -- none = pending_kyc, basic = Level 1, verified = Level 2, enhanced = Level 3
    kyc_level       TEXT NOT NULL DEFAULT 'none'
                    CHECK (kyc_level IN ('none','basic','verified','enhanced')),
    -- Level 1 cap of $500/day. The KYC webhook rewrites both limits on every level change.
    daily_limit     DECIMAL(10,2) DEFAULT 500.00,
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

-- Partitioned by month. PostgreSQL requires the partition key in the primary key.
CREATE TABLE ledger_entries (
    entry_id        BIGSERIAL,
    transaction_id  UUID NOT NULL,
    wallet_id       UUID NOT NULL,
    currency        CHAR(3) NOT NULL,
    entry_type      TEXT NOT NULL CHECK (entry_type IN ('debit','credit')),
    amount          DECIMAL(15,2) NOT NULL,
    balance_after   DECIMAL(15,2) NOT NULL,
    description     TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (entry_id, created_at)
) PARTITION BY RANGE (created_at);
CREATE INDEX idx_wallet ON ledger_entries (wallet_id, created_at DESC);
CREATE INDEX idx_transaction ON ledger_entries (transaction_id);

CREATE TABLE transactions (
    transaction_id  UUID PRIMARY KEY,
    idempotency_key VARCHAR(64) UNIQUE,
    type            TEXT NOT NULL
                    CHECK (type IN ('topup','transfer','payment','withdrawal','reward','refund')),
    from_wallet_id  UUID,
    to_wallet_id    UUID,
    amount          DECIMAL(15,2) NOT NULL,
    currency        CHAR(3) NOT NULL,
    -- debit_done is the intermediate saga state of a cross-shard transfer
    status          TEXT NOT NULL
                    CHECK (status IN ('pending','debit_done','completed','failed','reversed')),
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
    created_at      TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX idx_unpublished ON outbox (published, created_at) WHERE published = FALSE;`;

const redisKeys = `balance:{user_id}:{currency}  → DECIMAL (cached balance), TTL 60s
idempotency:{key}             → JSON (cached response), TTL 86400s
daily_spent:{user_id}         → DECIMAL (INCRBY on each spend), TTL resets at midnight
fraud:velocity:{user_id}      → ZSET (timestamps of recent txns), TTL 300s
fraud:device:{user_id}        → SET of known device fingerprints`;

const topUpApi = `POST /api/v1/wallet/top-up
Idempotency-Key: "topup-uuid"
{ "amount": 100.00, "currency": "USD", "source": "bank_transfer", "source_ref": "bank-txn-id" }
Response: 200 OK
# The balance is credited only when the PSP webhook confirms, so 100.00 stays pending until then
{ "transaction_id": "txn-uuid", "new_balance": 50.00, "pending_in": 100.00, "status": "pending" }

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
    BEGIN; UPDATE alice balance; INSERT ledger; UPDATE bob balance; INSERT ledger; INSERT outbox; COMMIT;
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
       UPDATE balance; INSERT ledger; INSERT INTO outbox (payload);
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
  (inside the 200 ms p99 commit SLO, with the ~50 ms cross-shard saga hop on top)
Async path: outbox poller publishes to Kafka, consumers are at-least-once and idempotent
DLQ: txn-events-dlq, alert if outbox unpublished rows > 1000`;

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
      { choice: "Saga for cross-shard P2P transfers", why: "With 64 shards about 98.4% of transfers cross shards, so debit, credit and a compensating reversal is the common path." },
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
  relatedConcepts: ["11-distributed-transactions-2pc-vs-saga", "07-cap-theorem-and-consistency-models", "23-wal-and-data-durability", "34-idempotency-and-exactly-once-effects", "30-microservices-patterns-strangler-saga-outbox", "31-system-design-interview-patterns"],
  seniorDepth: {
    slug: "74-digital-wallet-system",
    targetLevel: "senior",
    sheetGuidance: {
      arch25:
        "Show the double-entry ledger with the balance >= 0 invariant and an idempotency key on every transfer, enforced by a PostgreSQL SERIALIZABLE transaction with SELECT FOR UPDATE on the wallet row. State the latency budgets early: under 200 ms for the transfer commit and under 500 ms for P2P completion end to end.",
      arch50:
        "Add the transactional outbox for Kafka events and the cross-shard P2P saga with a compensating reversal. Explain why 64 shards make the saga the common path, with about 98.4% of transfers crossing shards.",
      arch75:
        "Shard by user_id, run the hourly SUM(entries) = 0 reconciliation, and enforce the KYC ladder ($500, $5K and $50K per day) at commit time. For staff level, discuss fraud fail-open and fail-closed rules, hot-wallet contention at 10x, and data residency in multi-region.",
    },
    preamble: {
      prompt:
        "Design a digital wallet where users top up from a bank, send P2P transfers, pay merchants and withdraw to a bank account. Balances must always be correct and never negative, and every money movement must stay exactly-once under client retries.",
      clarifyingQuestions: [
        {
          question: "Must a balance read be strongly consistent, or can the displayed balance lag?",
          why: "Money writes always run in serializable PostgreSQL transactions. If the display may lag, a Redis balance cache with a 60 second TTL can serve reads, but every spend check must still read the primary under FOR UPDATE.",
        },
        {
          question: "Are most P2P transfers between wallets on the same shard or on different shards?",
          why: "With 64 shards about 98.4% of transfers cross shards, so the design needs a saga with a compensating reversal. A same-shard transfer is a single local ACID commit.",
        },
        {
          question: "What happens when the client times out and retries a transfer?",
          why: "At 50M transactions per day and a 2% retry rate, about 1M retries arrive daily. That decides the Idempotency-Key header, the UNIQUE constraint on idempotency_key and the Redis fast path.",
        },
        {
          question: "Which KYC levels gate which limits and operations?",
          why: "Level 1 is capped at $500/day, Level 2 at $5K/day and Level 3 at $50K/day, and withdrawals need a verified wallet. So limits must be checked at commit time against columns that the KYC webhook rewrites, not only at the API edge.",
        },
      ],
      inScope: [
        "Double-entry ledger and balance consistency under concurrent spends",
        "Top-up, P2P transfer, merchant payment and withdrawal flows",
        "Idempotency, retries and the cross-shard saga",
        "KYC level limits and real-time fraud velocity checks",
        "Hourly ledger reconciliation and the Kafka event bus with a transactional outbox",
      ],
      outOfScope: [
        "Fraud ML model training",
        "Building a payment service provider or the bank gateway internals",
        "Merchant onboarding portal",
        "Institutional ledger concerns such as chart of accounts, trial balance and 7-year audit requirements (see Banking Ledger System)",
      ],
      assumptions: [
        "100M wallets with 30M monthly active, and 50M transactions per day (about 600 per second on average, 5K at peak)",
        "100M ledger entries per day from double-entry, roughly 18 TB per year",
        "P2P transfer completes in under 500 ms end to end, with the transfer commit p99 under 200 ms",
        "99.99% availability on the commit path, with zero tolerance for a negative balance",
        "64 PostgreSQL shards keyed by user_id and a 2% client retry rate",
      ],
    },
    probes: [
      {
        question: "Two requests try to spend Alice's last $50 at the same moment. How do you guarantee only one succeeds?",
        answer:
          "The transfer runs in a SERIALIZABLE PostgreSQL transaction that first takes a row lock with SELECT FOR UPDATE on Alice's wallet_balances row. The second request waits for that lock, then sees the reduced balance and fails the balance check. The CHECK(balance >= 0) constraint is the safety net, because the database rejects any update that would still go negative. The trade-off is lock contention on hot rows, and SERIALIZABLE can abort a transaction, so the caller retries under the same idempotency key.",
        level: "senior",
      },
      {
        question: "A client times out on a $50 transfer and retries. How do you avoid charging twice?",
        answer:
          "Every request carries an Idempotency-Key, and the server defends in three layers. A Redis lookup of idempotency:{key} answers in under 1 ms, the UNIQUE constraint on transactions.idempotency_key rejects a racing duplicate insert, and the FOR UPDATE lock serializes the remaining race. At 50M transactions per day and a 2% retry rate that is about 1M retries a day, so without the key each one could be a double charge. The Redis entry lives 86400 seconds, and the UNIQUE constraint is the durable guard after it expires.",
        level: "senior",
      },
      {
        question: "With 64 shards, how do you move money between wallets on different shards?",
        answer:
          "I use a saga because a single database transaction cannot span shards. Step 1 debits Alice on shard 1 and marks the transaction debit_done in one local commit, and step 2 credits Bob on shard 2 and marks it completed. If step 2 fails, a compensating transaction on shard 1 re-credits Alice, writes a reversal ledger entry and marks the transaction reversed. About 98.4% of transfers cross shards at 64 shards (1 minus 1/64), so this is the common path, and its roughly 50 ms extra hop still fits the 200 ms commit p99.",
        level: "senior",
      },
      {
        question: "The saga debited Alice and then the orchestrator crashed before crediting Bob. How do you recover without losing or duplicating money?",
        answer:
          "The transactions row stays in debit_done, which is durable and acts as the saga's recovery state. The saga orchestrator scans for sagas stuck in that state and retries the credit on Bob's shard using the same transaction_id, so a repeated credit is idempotent. If the credit definitively fails, it runs the compensating reversal on the source shard. Anything unresolved after 5 minutes goes to a manual ops queue, and the hourly SUM(entries) = 0 reconciliation catches any leftover imbalance.",
        level: "staff",
      },
      {
        question: "How do you publish events to Kafka without losing one or announcing a transfer that rolled back?",
        answer:
          "I write an outbox row in the same ACID transaction as the ledger entries, so the event exists if and only if the money moved. A poller reads rows with published = FALSE ordered by created_at, sends them to the txn-events topic (256 partitions keyed by wallet_id to keep per-wallet ordering) and then marks them published. Delivery is at-least-once, so every consumer must be idempotent. I would alert when unpublished outbox rows exceed 1000, because notifications, fraud scoring and settlement all hang off that backlog.",
        level: "staff",
      },
      {
        question: "The fraud service is down in the middle of a transfer. Which payments do you allow?",
        answer:
          "The Redis velocity rules in the request path still run, for example blocking more than 10 transactions in 5 minutes or an impossible geography such as New York then Tokyo within 10 minutes. If the fraud service itself is unreachable, I fail open for transfers under $20 and fail closed above $500, because the loss from a small fraudulent transfer is bounded while a large one is not. The band in between is a product decision I would raise with the interviewer. Every transfer allowed this way is flagged for async review once the service returns.",
        level: "staff",
      },
      {
        question: "How do you enforce daily and monthly KYC limits without slowing every transfer?",
        answer:
          "Each wallet row carries kyc_level, daily_limit and monthly_limit, and the vendor webhook rewrites them when verification changes. The hot path does an INCRBY on the Redis counter daily_spent:{user_id} and compares it with daily_limit, which is a sub-millisecond memory operation. Because the webhook is asynchronous, transfers in flight are checked against the limit again at commit time. The ladder is $500/day at Level 1, $5K/day at Level 2 and $50K/day at Level 3, and withdrawal needs a verified wallet.",
        level: "staff",
      },
      {
        question: "What breaks first when traffic grows 10x?",
        answer:
          "Row lock contention on hot wallets such as merchant settlement accounts and popular P2P recipients, because every spend serializes on one row. Lock waits push p99 past the 200 ms commit SLO, clients time out and retry, and the retries amplify the load. The fix is to queue writes per wallet_id, shorten the transaction scope to the balance check and the ledger insert, and dedupe retries with the idempotency key. Peak also moves from 5K to 50K transactions per second, so I would add shards as well.",
        level: "senior",
      },
      {
        question: "How do you prove every hour that the ledger is correct?",
        answer:
          "Every transaction writes entries that sum to zero, so an hourly job checks that SUM of all entries equals 0 and pages on-call on any mismatch. This is the check that catches double-spends, lost compensations and stuck sagas that the row lock alone cannot see. The ledger is append-only, so every balance change keeps an immutable audit trail for the reviewer. The daily settlement then matches bank confirmations against the same ledger.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Single-region PostgreSQL monolith",
        description:
          "One PostgreSQL primary with a synchronous standby holds wallets, balances, ledger entries and transactions. Transfers run as SERIALIZABLE transactions with FOR UPDATE, and Redis holds the idempotency cache. This phase proves double-entry correctness and the hourly SUM(entries) = 0 check.",
        components: [
          "PostgreSQL (serializable)",
          "Idempotency keys",
          "PSP webhook handler",
          "Hourly reconciliation job",
        ],
        trigger: "50M transactions per day (5K per second at peak) exceeds single-node write capacity",
      },
      {
        phase: "Phase 2: Sharding and outbox",
        description:
          "Shard wallets by user_id across 64 PostgreSQL shards, so about 98.4% of P2P transfers cross shards and run as sagas. Add the transactional outbox with a poller feeding Kafka for notifications, fraud scoring and analytics, and partition ledger_entries by month.",
        components: [
          "Wallet sharding",
          "Transactional outbox poller",
          "Saga orchestrator",
          "Ledger partition by month",
        ],
        trigger: "Product launches multi-currency balances and KYC vendor onboarding while the ledger grows by about 18 TB per year on hot storage",
      },
      {
        phase: "Phase 3: Multi-currency and compliance",
        description:
          "Per-currency balance rows, KYC vendor webhooks that rewrite the limit columns, and read replicas for display balance queries. Old ledger partitions move to cold storage, and wallet writes stay in the user's home region.",
        components: [
          "Multi-currency ledger",
          "KYC webhook service",
          "Read replica routing",
          "Ledger cold archive (S3)",
        ],
        trigger: "A regulatory audit requires a 7-year immutable ledger export",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Transfer commit p99",
          target: "< 200 ms",
          rationale:
            "The user waits on the P2P confirmation screen. The budget covers the ledger transaction (under 100 ms) plus the roughly 50 ms cross-shard saga hop, inside the end-to-end P2P completion target of under 500 ms",
        },
        {
          metric: "Balance correctness",
          target: "Zero negative balances",
          rationale: "The CHECK constraint backs the row lock, and the hourly SUM(entries) = 0 reconciliation catches anything the lock missed",
        },
        {
          metric: "Availability (commit path)",
          target: "99.99%",
          rationale: "Synchronous replication to a standby means failover loses no data, and failover completes in under 30 s",
        },
        {
          metric: "Duplicate postings per idempotency key",
          target: "Zero",
          rationale: "At 50M transactions per day and a 2% retry rate, about 1M retries a day reach the dedup path, and a miss is a double spend",
        },
        {
          metric: "Outbox backlog",
          target: "< 1000 unpublished rows",
          rationale: "Notifications, fraud scoring and settlement all depend on the poller, so a growing backlog delays them even though balances stay correct",
        },
      ],
      incidents: [
        {
          scenario: "Double-spend from a missing idempotency check",
          detection: "Duplicate ledger entries for one logical transfer found by reconciliation, or support tickets quoting the same transaction",
          mitigation: "Add UNIQUE on idempotency_key, refund the duplicate, and fix the client SDK retry logic in the post-mortem",
        },
        {
          scenario: "Cross-shard saga partial failure (debited but not credited)",
          detection: "Saga timeout alert, a user complaint, or an hourly reconciliation mismatch",
          mitigation: "Run the compensating reversal on the source shard, and send sagas stuck over 5 minutes to a manual ops queue",
        },
        {
          scenario: "Kafka publish lost after the DB commit",
          detection: "Outbox poller lag, or a notification that never arrives although the balance changed",
          mitigation: "The transactional outbox commits the event with the transaction, and the poller retries until published = TRUE",
        },
        {
          scenario: "Row lock contention on a hot merchant wallet",
          detection: "Commit p99 above 200 ms with lock waits concentrated on one wallet_id and a rising client retry rate",
          mitigation: "Queue writes per wallet_id, shorten the transaction scope and dedupe retries with the idempotency key",
        },
      ],
      costDrivers: [
        "PostgreSQL IOPS on ledger appends (100M entries per day)",
        "Ledger storage of about 18 TB per year, controlled by monthly partitions and cold archival",
        "Redis memory for about 65M active keys",
        "Kafka retention of 30 days on txn-events (256 partitions, replication factor 3)",
        "PSP fees on top-up and withdrawal rails",
      ],
      multiRegion:
        "Wallet writes stay in the home region for data residency, and a cross-region P2P transfer routes to the primary shard owner. Read replicas in the user's region serve display balance queries, which can lag slightly, while every spend check reads the primary under FOR UPDATE. The ledger is append-only, so asynchronous replication is acceptable for analytics but never for the spend path.",
    },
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
            <li><strong>Spending limits</strong>: Configurable daily and monthly transaction limits, set by the wallet's KYC level</li>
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
            <li><strong>Strong Consistency (ACID)</strong>: Balance must NEVER go negative, and a double-spend must be impossible</li>
            <li><strong>Effectively-once posting</strong>: At-least-once delivery with idempotency keys, so duplicate requests return the same ledger entry</li>
            <li><strong>Low Latency</strong>: A P2P transfer completes in under 500 ms end to end, and the transfer commit has a p99 under 200 ms</li>
            <li><strong>High Availability</strong>: 99.99% on the commit path, because the wallet is the user's money</li>
            <li><strong>Auditability</strong>: Every balance change has an immutable audit trail (double-entry ledger)</li>
            <li><strong>Security</strong>: PCI DSS, encryption at rest and in transit, fraud detection</li>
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
          <p>Run this math before you shard the ledger. Transactions per day and double-entry volume tell you the PostgreSQL write pressure, and peak QPS drives SERIALIZABLE contention planning.</p>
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
            <p className="text-sm text-muted">In the room, lead with correctness over speed. A double charge is worse than 500 ms of latency, which makes idempotency the headline pattern.</p>
          </div>

          <p>
            Walk your interviewer through the money-movement flows first. A digital wallet is a consumer-facing balance product where users top up, send P2P transfers, pay merchants, and withdraw. The ledger mechanics overlap with the double-entry accounting principles in <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger System</Link> and the multi-currency mechanics in <Link prefetch={false} href="/system-design/problems/79-multi-currency-payment" className="content-internal-link">Multi-Currency Payment</Link>. Here the interview focus is product flows such as idempotency, KYC limits, cross-shard P2P sagas, and fraud velocity, rather than institutional bookkeeping like trial balance or regulatory close. For distributed transaction guarantees, review <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link>.
          </p>
          <p>
            State the budgets before you draw. A P2P transfer should complete in under 500 ms end to end, covering the gateway, the pre-commit checks and the ledger commit. The transfer commit itself has a p99 SLO under 200 ms, because the synchronous ledger and outbox transaction takes under 100 ms and a cross-shard saga adds about 50 ms. The commit path targets 99.99% availability.
          </p>
          <p>
            In the diagram, the Transaction Orchestrator runs the pre-commit checks against Redis (the idempotency key, the daily spend counter and the fraud velocity rules) and then commits the double-entry ledger rows and an outbox row to the user's PostgreSQL shard in one transaction. A poller publishes the outbox rows to the Kafka txn-events topic, and the notification, fraud, analytics, KYC and AML, and settlement consumers read from there.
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
            <p>I start with double-entry ledger invariants because every flow (top-up, P2P, and withdrawal) must balance debits and credits. Double-entry is non-negotiable for money systems, so explain why SUM(entries) = 0 is your self-check before your interviewer asks about reconciliation.</p>
            <p>
              Every money movement creates balanced debit and credit entries. This is the same invariant explored in <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger System</Link>, but scoped to user wallets rather than a full chart of accounts. The wallet service owns user-facing balances, while platform fee and external-bank accounts are internal ledger accounts.
            </p>
            <CodeBlock language="text" code={doubleEntryLedger} />
            <p><strong>Why double-entry?</strong> It is self-validating because the entries must sum to zero, it leaves a complete audit trail, it is a regulatory requirement, and it turns reconciliation into a simple sum.</p>
          </section>

          <section>
            <h3>Atomic Balance Update: Preventing Double-Spend</h3>
            <p>P2P transfers combine SERIALIZABLE isolation with SELECT FOR UPDATE, because interviewers will ask how you prevent double-spend under concurrent requests.</p>
            <CodeBlock language="sql" code={atomicUpdate} />
            <p>The row lock makes the second request wait until the first one commits, so it reads the already reduced balance and fails the check. If SERIALIZABLE aborts a transaction, the caller retries it under the same idempotency key. The CHECK(balance &gt;= 0) constraint remains the last line of defense.</p>
          </section>

          <section>
            <h3>Idempotent Transactions</h3>
            <p>Idempotency keys are non-negotiable at 50M transactions/day, so walk through the Redis fast path, the UNIQUE constraint, and FOR UPDATE as three defense layers. For the general pattern, see <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link>.</p>
            <CodeBlock language="text" code={idempotentTxn} />
            <p><strong>Three layers of defense:</strong> a Redis fast path that answers in under 1 ms, the PostgreSQL UNIQUE constraint on idempotency_key, and the application-level FOR UPDATE lock inside the transaction.</p>
          </section>

          <section>
            <h3>Multi-Currency Wallet</h3>
            <p>A user can hold balances in multiple currencies (USD, EUR, GBP, INR). The <code>wallet_balances</code> table has ONE row per (wallet_id, currency) pair, and each user has exactly one wallet. Cross-currency transfers use an FX rate service cached in Redis with a 30s TTL. For the full FX mechanics, see <Link prefetch={false} href="/system-design/problems/79-multi-currency-payment" className="content-internal-link">Multi-Currency Payment</Link>.</p>
          </section>

          <section>
            <h3>Settlement and Reconciliation</h3>
            <p>A daily batch calculates each user's net position, settles with the bank through ACH, SWIFT or SEPA, and then reconciles the bank confirmations against the ledger. Merchant settlement runs weekly or daily. For the PSP and bank rails behind this step, see <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">Payment Gateway</Link>.</p>
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Every committed money movement becomes one event on a single topic, and five consumer groups read it independently. For the delivery guarantees behind this, see <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link>.</p>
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
            <p>The <code>wallets</code> table carries the KYC level and limits, <code>wallet_balances</code> holds one balance row per currency, <code>ledger_entries</code> is the append-only ledger partitioned by month, <code>transactions</code> stores the idempotency key and saga state, and <code>outbox</code> holds events that have not yet reached Kafka.</p>
            <CodeBlock language="sql" code={walletsSchema} />
          </section>
          <section>
            <h3>Redis</h3>
            <p>Redis holds only derived or short-lived state. The balance cache serves display reads, while every spend goes to PostgreSQL.</p>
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
            <p>A same-shard transfer commits as one local transaction. A cross-shard transfer cannot, so it runs as a saga with a compensating reversal, as covered in <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link>. A saga stuck for more than 5 minutes goes to a manual ops queue.</p>
            <CodeBlock language="text" code={crossShardSaga} />
          </section>

          <section>
            <h3>Transactional Outbox vs Direct Kafka Publish</h3>
            <p>A direct publish after the commit can lose the event, so the event is written to an outbox table inside the same transaction instead. The pattern is described in <Link prefetch={false} href="/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox" className="content-internal-link">Microservices Patterns: Strangler, Saga, Outbox</Link>.</p>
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
              <li>Lead with correctness over speed: a double charge is worse than 500 ms of end-to-end latency, the transfer commit p99 stays under 200 ms, and idempotency is the most critical pattern.</li>
              <li>Clarify scope boundaries: this article covers consumer wallet flows (top-up, P2P, merchant pay), whereas <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger System</Link> covers institutional ledger needs such as chart of accounts, trial balance, and 7-year audit logs.</li>
              <li>Walk through P2P transfer as a cross-shard saga: debit the sender on shard 1, credit the recipient on shard 2, and run a compensating reversal on the sender's shard if the credit fails.</li>
              <li>Explain three-layer idempotency: Redis fast-path check, PostgreSQL UNIQUE on idempotency_key, application-level FOR UPDATE lock.</li>
              <li>Cover KYC tier limits enforced at transfer time: Level 1 ($500/day) through Level 3 ($50K/day) based on verification depth.</li>
              <li>Mention transactional outbox for Kafka events: never publish balance-change notifications outside the DB transaction.</li>
              <li>Discuss the real-time fraud tier (velocity, geo-anomaly) blocking transfers before the ledger write, with batch graph analysis nightly.</li>
              <li>Common pitfall: updating balance with read-modify-write without row locking. Concurrent withdrawals on a $500 balance could both succeed at $400 each.</li>
            </ul>
          </section>
          <section>
            <h3>Regulatory Compliance (KYC / AML / CTR)</h3>
            <p>The KYC ladder decides how much a wallet can move. Its three levels map to the <code>kyc_level</code> values basic, verified and enhanced, while a wallet at none stays in <code>pending_kyc</code> status until the vendor webhook reports back. The webhook rewrites <code>daily_limit</code> and <code>monthly_limit</code> on every level change, and transfers already in flight are checked against the limit again at commit time. Top-up from a bank needs at least basic KYC, and withdrawal needs verified.</p>
            <ul>
              <li>KYC: Level 1 (email and phone: $500/day), Level 2 (government ID: $5K/day), Level 3 (address and income: $50K/day)</li>
              <li>AML: Transaction monitoring, SAR filing, sanctions screening (OFAC/EU), PEP screening</li>
              <li>CTR: Required for cash transactions &gt; $10,000/day</li>
              <li>Data retention: 7 years minimum (BSA requirement)</li>
              <li>Money transmitter license required per US state, and an e-money license for the EU (EMD2)</li>
            </ul>
          </section>

          <section>
            <h3>Fraud Detection: Real-Time + Batch</h3>
            <p><strong>Tier 1 (real-time)</strong> runs rule-based checks on velocity, amount anomaly, geo-anomaly, device fingerprint, recipient risk, and time anomaly, backed by Redis sliding window counters. It can block a transfer before the ledger write. If the fraud service is unreachable, transfers under $20 fail open and transfers above $500 fail closed, and the band in between is a product decision.</p>
            <p><strong>Tier 2 (batch)</strong> uses an ML model and graph analysis for network analysis of mule accounts, circular transfer detection, and behavioral profiling, running on Spark, Kafka and ClickHouse. For the full pipeline, see <Link prefetch={false} href="/system-design/problems/75-fraud-detection-system" className="content-internal-link">Fraud Detection System</Link>.</p>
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
            <p>Wallet ledgers trade ACID guarantees against horizontal scale, balancing PostgreSQL sharding against eventual balance snapshots. The consistency vocabulary is covered in <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP Theorem and Consistency Models</Link>.</p>
            <CodeBlock language="text" code={pgVsDynamo} />
          </section>

          <section>
            <h3>Sharding Strategy</h3>
            <p>The shard key is user_id (hash-based), as described in <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding and Partitioning</Link>. With 64 shards, about 98.4% of P2P transfers are cross-shard (1 minus 1/64), so the saga pattern is the common case. The saga adds about 50 ms, which keeps the commit inside the 200 ms p99 and the whole transfer well within the 500 ms end-to-end target.</p>
          </section>

          <section>
            <h3>Idempotency: The Most Critical Pattern for Wallets</h3>
            <p>At 50M txns/day x 2% retry rate, the system sees 1M retries/day, and without idempotency that is 1M potential double-charges per day. The three layers are the Redis fast path, the PostgreSQL UNIQUE constraint, and the application FOR UPDATE lock.</p>
          </section>
        </div>
      ),
    },
  ],
};
