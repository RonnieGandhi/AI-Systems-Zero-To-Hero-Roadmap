import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, Formula, FlowList } from "@/content/components";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Total wallets", calculation: "Given", value: "100M" },
  { metric: "Active wallets (monthly)", calculation: "Given", value: "30M" },
  { metric: "Transactions / day", calculation: "Given (assumption documented in value)", value: "50M" },
  { metric: "Transactions / sec (average and peak)", calculation: "Average: 50M ÷ 86,400 s ≈ 579, rounded to ~600. Peak of 5K is about 8.6x the average", value: "~600 (peak 5K)" },
  { metric: "Ledger entries / day", calculation: "50M txns x 2 entries each (double-entry). The third entry of a payment with a fee is ignored in this estimate", value: "100M (double-entry)" },
  { metric: "Ledger storage / year", calculation: "Given. 100M entries/day x 365 ≈ 36.5B entries, so ~18 TB implies roughly 490 bytes per entry including indexes", value: "~18 TB" },
  { metric: "Redis keys (active)", calculation: "Sum of the six key families in the table below: 50M + 10M + 30M + 30M + 1.5M + 0.9M = 122.4M, rounded to ~120M", value: "~120M" },
];

const redisKeyRows = [
  { family: "idempotency:{key}", ttl: "24 hours", live: "~50M", derivation: "One entry per transaction, so 50M per day. The TTL equals one day, so every entry of the last 24 hours is still live" },
  { family: "daily_spent:{user_id}", ttl: "Until the next UTC midnight", live: "~10M", derivation: "One per user who sent money today. Assumption: 10M daily senders, a third of the 30M monthly actives" },
  { family: "monthly_spent:{user_id}", ttl: "Until the end of the UTC month", live: "up to 30M", derivation: "One per wallet that sent money this month, bounded by the 30M monthly actives and highest on the last day of the month" },
  { family: "fraud:device:{user_id}", ttl: "35 days, refreshed on use", live: "~30M", derivation: "One SET per monthly active wallet. The TTL drops wallets that have been idle for more than a month, which is why this is 30M and not 100M" },
  { family: "fraud:velocity:{user_id}", ttl: "5 minutes", live: "up to 1.5M", derivation: "At most one per sender in the last 300 s, so 5K per second at peak x 300 s = 1.5M. The average rate gives only about 0.2M" },
  { family: "balance:{user_id}:{currency}", ttl: "60 seconds", live: "~0.9M", derivation: "Assumption: 15K balance reads per second at peak, 3x the peak transaction rate, so 15K x 60 s = 0.9M" },
];

const kycTierRows = [
  { level: "None (pending_kyc)", verification: "Not verified yet", daily: "$0", monthly: "$0", review: "Cannot send money" },
  { level: "Level 1 (basic)", verification: "Email and phone", daily: "$500", monthly: "$2,000", review: "$20" },
  { level: "Level 2 (verified)", verification: "Government ID", daily: "$5,000", monthly: "$20,000", review: "$100" },
  { level: "Level 3 (enhanced)", verification: "Address and income", daily: "$50,000", monthly: "$200,000", review: "$500" },
];

const faultToleranceRows = [
  { concern: "Double-spend", solution: "SELECT FOR UPDATE row lock, with a CHECK(balance >= 0) constraint as the safety net" },
  { concern: "Duplicate transaction", solution: "The idempotency key is inserted first inside the money-moving transaction, behind a UNIQUE constraint, with a Redis fast-path check in front" },
  { concern: "Ledger inconsistency", solution: "Double-entry means the entries of every completed transaction must sum to 0, verified by an hourly automated reconciliation" },
  { concern: "DB failover", solution: "Synchronous replication to a standby, so failover loses no data" },
  { concern: "Kafka publish failure", solution: "Transactional outbox pattern, where the event is stored in the DB atomically with the txn" },
  { concern: "Cross-shard P2P transfer", solution: "Saga with a compensating transaction: debit the sender, then credit the recipient. Replayed legs are no-ops, and the debit is reversed only after the recipient shard definitively rejects the credit" },
];

const atomicUpdate = `-- Same-shard transfer of $50 from Alice to Bob, written as pseudo-SQL.
-- Two concurrent requests try to spend Alice's last $50. One transaction, one commit.

BEGIN TRANSACTION ISOLATION LEVEL SERIALIZABLE;
  -- 1. Claim the idempotency key first. A duplicate waits for the first transaction,
  --    then fails with a unique violation before any balance is touched.
  --    The row only becomes visible if the whole transaction commits.
  INSERT INTO transactions (transaction_id, idempotency_key, type, from_wallet_id,
                            to_wallet_id, amount, currency, status)
  VALUES (:txn_id, :idem_key, 'transfer', :alice_wallet, :bob_wallet, 50, 'USD', 'completed');

  -- 2. Lock both balance rows in wallet_id order, so opposite transfers cannot deadlock.
  SELECT wallet_id, balance FROM wallet_balances
   WHERE wallet_id IN (:alice_wallet, :bob_wallet) AND currency = 'USD'
   ORDER BY wallet_id FOR UPDATE;

  -- 3. Check the balance, then move the money and write both legs of the ledger.
  IF alice_balance >= 50 THEN
    UPDATE wallet_balances SET balance = balance - 50
     WHERE wallet_id = :alice_wallet AND currency = 'USD';
    UPDATE wallet_balances SET balance = balance + 50
     WHERE wallet_id = :bob_wallet AND currency = 'USD';
    INSERT INTO ledger_entries (transaction_id, wallet_id, currency, entry_type, amount, balance_after)
    VALUES (:txn_id, :alice_wallet, 'USD', 'debit',  50, :alice_balance_after),
           (:txn_id, :bob_wallet,   'USD', 'credit', 50, :bob_balance_after);
    INSERT INTO outbox (aggregate_type, aggregate_id, event_type, payload) VALUES (...);
  ELSE
    RAISE 'Insufficient funds';  -- rolls back everything, including the idempotency key
  END IF;
COMMIT;`;

const walletsSchema = `CREATE TABLE wallets (
    wallet_id       UUID PRIMARY KEY,
    user_id         UUID UNIQUE NOT NULL,
    status          TEXT NOT NULL DEFAULT 'pending_kyc'
                    CHECK (status IN ('active','frozen','closed','pending_kyc')),
    -- none = pending_kyc, basic = Level 1, verified = Level 2, enhanced = Level 3
    kyc_level       TEXT NOT NULL DEFAULT 'none'
                    CHECK (kyc_level IN ('none','basic','verified','enhanced')),
    -- Caps come from the KYC tier table. A new wallet is pending_kyc and may not send money,
    -- so both limits start at 0 and the KYC webhook rewrites them on every level change.
    daily_limit     DECIMAL(10,2) NOT NULL DEFAULT 0,
    monthly_limit   DECIMAL(12,2) NOT NULL DEFAULT 0,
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
    -- debit_done is the intermediate saga state of a cross-shard transfer.
    -- A cross-shard transfer has one row per shard under the same transaction_id, so a replayed leg
    -- hits the primary key. metadata holds a request fingerprint for rejecting a reused key.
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
{ "amount": 25.00, "currency": "USD", "bank_account_id": "ba-uuid" }
Response: 200 OK
{ "transaction_id": "txn-uuid", "new_balance": 75.00, "status": "pending" }

GET /api/v1/wallet/balance
Response: 200 OK
{ "balances": [{"currency": "USD", "available": 75.00, "pending": 0.00}] }`;

const balanceCheckSql = `-- Hourly check, run on a replica of every shard.
-- amount is stored unsigned and entry_type supplies the sign.
-- Each shard returns partial sums, because the two legs of a cross-shard transfer live on different shards.
SELECT transaction_id, currency,
       SUM(CASE WHEN entry_type = 'credit' THEN amount ELSE -amount END) AS partial_sum
FROM ledger_entries
WHERE created_at >= NOW() - INTERVAL '65 minutes'
  AND created_at <  NOW() - INTERVAL '5 minutes'
GROUP BY transaction_id, currency;

-- The job adds partial_sum per (transaction_id, currency) across all shards.
-- Any total that is not 0 is re-read by transaction_id before it raises an alert.`;

const retryRows = [
  { failure: "Crash or error before COMMIT", retry: "Everything rolled back, including the key row, so the retry runs as a first attempt", effect: "Nothing moved, nothing lost, nothing created" },
  { failure: "Crash after COMMIT, or the response is lost", retry: "The retry finds the Redis entry or the stored transactions row and returns the original result", effect: "Money moved exactly once" },
  { failure: "Two copies of the request arrive together", retry: "The second INSERT of the key waits for the first transaction, then fails with a unique violation and rolls back before it touches a balance", effect: "One debit and one credit" },
  { failure: "Redis is down, cold or evicted", retry: "The lookup falls through to the UNIQUE constraint on transactions", effect: "Only latency is lost, because Redis is never the source of truth" },
  { failure: "Same key with a different body", retry: "The server compares a request fingerprint stored in metadata and rejects a mismatch instead of returning the first result", effect: "The user never sees a success for an amount that did not move" },
  { failure: "A saga leg is replayed", retry: "The credit hits the primary key on the recipient shard, and the reversal and the closing update are guarded by status = 'debit_done'", effect: "No double credit and no double refund" },
  { failure: "A top-up or withdrawal webhook is delivered twice", retry: "The handler moves the pending row with UPDATE ... WHERE status = 'pending' and writes the ledger entries in the same transaction only if one row changed", effect: "Credited or refunded once" },
  { failure: "An outbox event is published twice", retry: "Consumers dedupe on txn_id, and settlement in particular must", effect: "No duplicate bank payout" },
];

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
        "Shard by user_id, run the hourly SUM(entries) = 0 reconciliation, and enforce the KYC ladder ($500, $5K and $50K per day, with monthly caps at 4x) at commit time. For staff level, discuss fraud fail-open and fail-closed rules, hot-wallet contention at 10x, and data residency in multi-region.",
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
          why: "Level 1 is capped at $500/day and $2,000/month, Level 2 at $5K/day and $20K/month and Level 3 at $50K/day and $200K/month, and withdrawals need a verified wallet. So limits must be checked at commit time against columns that the KYC webhook rewrites, not only at the API edge.",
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
          "Every request carries an Idempotency-Key, and the server defends in three layers. A Redis lookup of idempotency:{key} answers in under 1 ms, the UNIQUE constraint on transactions.idempotency_key rejects a racing duplicate insert, and the FOR UPDATE lock serializes the remaining race. The key is the first insert inside the money-moving transaction, so a duplicate rolls back before it touches a balance, and Redis is written only after the commit. At 50M transactions per day and a 2% retry rate that is about 1M retries a day, so without the key each one could be a double charge. The Redis entry lives 86400 seconds, and the UNIQUE constraint is the durable guard after it expires.",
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
          "The transactions row stays in debit_done, which is durable and acts as the saga's recovery state. The saga orchestrator scans for sagas stuck in that state and retries the credit on Bob's shard using the same transaction_id, which is the primary key of Bob's leg, so a repeated credit hits the key and changes nothing. It runs the compensating reversal on the source shard only after Bob's shard has answered with a rejection and committed its leg as failed, and never after a mere timeout, because the credit may have landed. The reversal is guarded by status = 'debit_done', so it applies at most once. Anything unresolved after 5 minutes goes to a manual ops queue, and the hourly reconciliation catches any leftover imbalance.",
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
          "The Redis velocity rules in the request path still run, for example blocking more than 10 transactions in 5 minutes or an impossible geography such as New York then Tokyo within 10 minutes. If the fraud service itself is unreachable, I fail open for transfers up to the sender's review threshold, which is $20 at Level 1, $100 at Level 2 and $500 at Level 3, and I fail closed above $500 for everyone, because the loss from a small fraudulent transfer is bounded while a large one is not. Between a tier's threshold and $500 the transfer is allowed but queued for async review, so the $20 to $500 band is the range where trust in the KYC level decides how much scrutiny a transfer gets. The exact thresholds are tunable product values. Every transfer allowed this way is re-scored once the service returns, and the ones in the band also wait in the async review queue.",
        level: "staff",
      },
      {
        question: "How do you enforce daily and monthly KYC limits without slowing every transfer?",
        answer:
          "Each wallet row carries kyc_level, daily_limit and monthly_limit, and the vendor webhook rewrites them when verification changes. The hot path does an INCRBY on the Redis counters daily_spent:{user_id} and monthly_spent:{user_id} and compares them with daily_limit and monthly_limit, which is a sub-millisecond memory operation. Because the webhook is asynchronous, transfers in flight are checked against the limits again at commit time, and a counter missing from Redis is rebuilt from the transactions table. The ladder is $500/day and $2,000/month at Level 1, $5K/day and $20K/month at Level 2 and $50K/day and $200K/month at Level 3, and withdrawal needs a verified wallet.",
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
          "Every transaction writes entries that sum to zero, so an hourly job groups the entries by transaction_id and currency, merges the partial sums from all shards, and pages on-call when any transaction does not sum to 0. Checking per transaction matters because one global sum could hide two offsetting errors. This is the check that catches double-spends, lost compensations and stuck sagas that the row lock alone cannot see. The ledger is append-only, so every balance change keeps an immutable audit trail for the reviewer. The daily settlement then matches bank confirmations against the same ledger.",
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
          rationale: "Synchronous replication to a standby means failover loses no data, and the design targets failover in under 30 s. 99.99% allows about 4.3 minutes of downtime per month, so a few failovers a month still fit",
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
        "Redis memory for about 120M active keys, of which the 24 hour idempotency entries are about 50M",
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
            <li><strong>Spending limits</strong>: Configurable daily and monthly transaction limits, set by the wallet&apos;s KYC level</li>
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
            <li><strong>High Availability</strong>: 99.99% on the commit path, because the wallet is the user&apos;s money</li>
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
          <p>
            The Redis key count is the one figure here that is derived rather than given. Each key family has its own TTL, so the live count of a family is its creation rate multiplied by its TTL, capped by the number of users who can hold one. The 24 hour idempotency entries are the largest family at about 40% of the total, which makes the idempotency TTL the main memory lever.
          </p>
          <ContentTable headers={["Key family", "TTL", "Live keys", "How it is derived"]} rows={redisKeyRows} />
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
            In the diagram, the Transaction Orchestrator runs the pre-commit checks against Redis (the idempotency key, the daily and monthly spend counters and the fraud velocity rules) and then commits the double-entry ledger rows and an outbox row to the user&apos;s PostgreSQL shard in one transaction. A poller publishes the outbox rows to the Kafka txn-events topic, and the notification, fraud, analytics, KYC and AML, and settlement consumers read from there.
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
            <p>Every transaction creates at least TWO ledger entries (a payment with a fee leg creates three). Debits and credits balance: the sum of all entries of a transaction is 0.</p>
            <ContentTable
              headers={["Flow", "Entry", "Account", "Direction", "Amount", "Sum"]}
              rows={[
                { flow: "P2P Transfer: Alice sends $50 to Bob", entry: "Entry 1", account: "Alice's wallet", direction: "DEBIT", amount: "-$50", sum: "0 (Balanced)" },
                { flow: "", entry: "Entry 2", account: "Bob's wallet", direction: "CREDIT", amount: "+$50", sum: "" },
                { flow: "Top-up: Alice adds $100 from bank", entry: "Entry 1", account: "Alice's wallet", direction: "CREDIT", amount: "+$100", sum: "0 (Balanced)" },
                { flow: "", entry: "Entry 2", account: "External_bank", direction: "DEBIT", amount: "-$100", sum: "" },
                { flow: "Merchant Payment: Alice pays $25 to Merchant M", entry: "Entry 1", account: "Alice's wallet", direction: "DEBIT", amount: "-$25", sum: "0 (Balanced)" },
                { flow: "", entry: "Entry 2", account: "Merchant M's wallet", direction: "CREDIT", amount: "+$24.25", sum: "" },
                { flow: "", entry: "Entry 3", account: "Platform fee account", direction: "CREDIT", amount: "+$0.75 (3% commission)", sum: "" },
              ]}
            />
            <Formula>{String.raw`\sum \mathrm{entries\ per\ transaction} = 0`}</Formula>
            <p><strong>Why double-entry?</strong> It is self-validating because the entries must sum to zero, it leaves a complete audit trail, it is a regulatory requirement, and it turns reconciliation into a simple sum.</p>
            <p>The sign in the examples is a reading aid. The <code>ledger_entries</code> table stores <code>amount</code> unsigned and lets <code>entry_type</code> carry the direction, so the stored form of the invariant is that credits equal debits per transaction and currency. The hourly job checks it at transaction granularity, which is stronger than one global sum because a global sum can hide two offsetting errors.</p>
            <CodeBlock language="sql" code={balanceCheckSql} />
            <p>A cross-shard transfer writes its two entries on two different shards, so the job adds the partial sums from every shard by <code>transaction_id</code>. A saga that is still in <code>debit_done</code> is money in flight and not an imbalance, so the window ends 5 minutes ago, and a saga that is still unbalanced after that raises the stuck-saga alert described under fault tolerance. Before any alert the job re-reads all legs of the transaction by <code>transaction_id</code>, which removes false alarms from legs that straddle the edge of the window.</p>
          </section>

          <section>
            <h3>Atomic Balance Update: Preventing Double-Spend</h3>
            <p>P2P transfers combine SERIALIZABLE isolation with SELECT FOR UPDATE, because interviewers will ask how you prevent double-spend under concurrent requests.</p>
            <CodeBlock language="sql" code={atomicUpdate} />
            <p>The row lock makes the second request wait until the first one commits, so it reads the already reduced balance and fails the check. Both balance rows are locked in wallet_id order, so two opposite transfers between the same pair of wallets cannot deadlock. If SERIALIZABLE aborts a transaction, the caller retries it under the same idempotency key. The CHECK(balance &gt;= 0) constraint remains the last line of defense.</p>
          </section>

          <section>
            <h3>Idempotent Transactions</h3>
            <p>Idempotency keys are non-negotiable at 50M transactions/day, so walk through the Redis fast path, the UNIQUE constraint, and FOR UPDATE as three defense layers. For the general pattern, see <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link>.</p>
            <p>User clicks &quot;Send $50&quot; but the network times out, so the client retries. Every API call includes an <code>idempotency_key</code> generated client-side per action:</p>
            <CodeBlock language="http" code={`POST /api/v1/wallet/transfer
Idempotency-Key: "txn-uuid-abc-123"
{ "to_user_id": "bob", "amount": 50.00 }`} />
            <FlowList items={[
              { title: "Check the fast path.", children: <>Redis <code>GET idempotency:{"{key}"}</code>. On a hit, return the cached response, no money moves. On a miss, <code>SELECT * FROM transactions WHERE idempotency_key = &apos;txn-uuid-abc-123&apos;</code> to catch a retry that arrives after the Redis entry expired. A saga still in <code>debit_done</code> answers with a pending status, not with a new attempt.</> },
              { title: "Claim the key.", children: <>If nothing is found, BEGIN, and make the first statement an INSERT into transactions with the <code>idempotency_key</code>, inside the SAME transaction that moves the money. If inserted, check the balance, update both balances, and write the ledger entries and the outbox row. On a unique violation (a racing duplicate), ROLLBACK, SELECT the stored row, and return its result; this attempt debited nothing.</> },
              { title: "Commit together.", children: "COMMIT. The key row, the balance changes, the ledger entries and the outbox row become durable together, or none of them do." },
              { title: "Cache after commit.", children: <>Only after COMMIT: Redis <code>SET idempotency:{"{key}"} {"{result}"} EX 86400</code>. A crash before this step costs the fast path only, because the transactions row still answers the retry.</> },
            ]} />
            <p><strong>Three layers of defense:</strong> a Redis fast path that answers in under 1 ms, the PostgreSQL UNIQUE constraint on idempotency_key, and the application-level FOR UPDATE lock inside the transaction.</p>
            <p>The order of the steps is what keeps retries safe. A check followed by a separate insert would let two concurrent copies both pass the check and both move money, so the key is inserted first, in the same transaction as the debit, credit and ledger rows. The rule is that money moves only in the transaction that wins the key, and the table below walks through each place where a retry can occur.</p>
            <ContentTable headers={["Failure point", "What the retry does", "Money effect"]} rows={retryRows} />
          </section>

          <section>
            <h3>Multi-Currency Wallet</h3>
            <p>A user can hold balances in multiple currencies (USD, EUR, GBP, INR). The <code>wallet_balances</code> table has ONE row per (wallet_id, currency) pair, and each user has exactly one wallet. Cross-currency transfers use an FX rate service cached in Redis with a 30s TTL. For the full FX mechanics, see <Link prefetch={false} href="/system-design/problems/79-multi-currency-payment" className="content-internal-link">Multi-Currency Payment</Link>.</p>
          </section>

          <section>
            <h3>Settlement and Reconciliation</h3>
            <p>A daily batch calculates each user&apos;s net position, settles with the bank through ACH, SWIFT or SEPA, and then reconciles the bank confirmations against the ledger. Merchant settlement runs weekly or daily. For the PSP and bank rails behind this step, see <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">Payment Gateway</Link>.</p>
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Every committed money movement becomes one event on a single topic, and five consumer groups read it independently. For the delivery guarantees behind this, see <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link>.</p>
            <p><strong>Topic: txn-events.</strong> 256 partitions. Partition key: <code>wallet_id</code> (preserves per-wallet transaction ordering). Retention: 30 days (compliance + replay). Replication factor: 3, <code>min.insync.replicas: 2</code>.</p>
            <p><strong>Producer:</strong> Transactional outbox in the same DB transaction as the ledger INSERT, never a direct publish. Event: <code>{'{ txn_id, wallet_id, type, amount, currency, counterparty_id, balance_after, timestamp }'}</code>.</p>
            <FlowList items={[
              { title: "notification.", children: "email/SMS/push on every balance change." },
              { title: "fraud-detection.", children: "velocity, geo-anomaly, mule network scoring." },
              { title: "analytics.", children: "ClickHouse txn volume trends." },
              { title: "kyc-aml.", children: "sanctions screening on large transfers." },
              { title: "settlement.", children: "daily batch net positions to bank gateway." },
            ]} />
            <p>Sync path: double-entry ledger INSERT + outbox row in single ACID txn &lt; 100ms (inside the 200 ms p99 commit SLO, with the ~50 ms cross-shard saga hop on top).</p>
            <p>Async path: outbox poller publishes to Kafka, consumers are at-least-once and idempotent (settlement dedupes on <code>txn_id</code>, because a replayed event would otherwise double a net position).</p>
            <p>DLQ: <code>txn-events-dlq</code>, alert if outbox unpublished rows &gt; 1000.</p>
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
            <p>Redis holds only derived or short-lived state. The balance cache serves display reads, while every spend goes to PostgreSQL. A spend counter that is missing, for example after a Redis restart, is rebuilt from the <code>transactions</code> table, so losing Redis cannot reset how much a user has already sent.</p>
            <ContentTable
              headers={["Key", "Value and purpose", "TTL"]}
              rows={[
                { key: "balance:{user_id}:{currency}", "Value and purpose": "DECIMAL (cached balance)", ttl: "60s" },
                { key: "idempotency:{key}", "Value and purpose": "JSON (cached response, written only after COMMIT)", ttl: "86400s" },
                { key: "daily_spent:{user_id}", "Value and purpose": "DECIMAL (INCRBY on each spend)", ttl: "Until the next UTC midnight" },
                { key: "monthly_spent:{user_id}", "Value and purpose": "DECIMAL (INCRBY on each spend)", ttl: "Until the end of the UTC month" },
                { key: "fraud:velocity:{user_id}", "Value and purpose": "ZSET (timestamps of recent txns)", ttl: "300s" },
                { key: "fraud:device:{user_id}", "Value and purpose": "SET of known device fingerprints", ttl: "35 days, refreshed on use" },
              ]}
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
          <ContentTable headers={["Concern", "Solution"]} rows={faultToleranceRows} />

          <section>
            <h3>Partial Failure in P2P Transfer</h3>
            <p>A same-shard transfer commits as one local transaction. A cross-shard transfer cannot, so it runs as a saga with a compensating reversal, as covered in <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link>. A saga stuck for more than 5 minutes goes to a manual ops queue.</p>
            <p><strong>Same shard (Alice and Bob on the same PostgreSQL shard):</strong> a PostgreSQL transaction wraps BOTH operations: <code>BEGIN; INSERT txn (idempotency key); UPDATE alice balance; INSERT ledger; UPDATE bob balance; INSERT ledger; INSERT outbox; COMMIT;</code>. If any step fails, the entire transaction rolls back.</p>
            <p><strong>Cross shard (Alice on shard 1, Bob on shard 2):</strong> a single DB transaction cannot span shards, so use the saga pattern. Each leg is its own commit and carries the same <code>transaction_id</code>, so replaying a leg changes nothing.</p>
            <FlowList items={[
              { title: "Debit Alice (shard 1).", children: <><code>BEGIN; INSERT txn status=&apos;debit_done&apos; (with the idempotency key); UPDATE alice balance -= 50; INSERT ledger; INSERT outbox; COMMIT;</code></> },
              { title: "Credit Bob (shard 2).", children: <><code>BEGIN; INSERT txn leg status=&apos;completed&apos; (PRIMARY KEY transaction_id); UPDATE bob balance += 50; INSERT ledger; INSERT outbox; COMMIT;</code> A replayed credit fails on the <code>transaction_id</code> key, so Bob is never credited twice.</> },
              { title: "Close the saga (shard 1).", children: <><code>UPDATE txn SET status=&apos;completed&apos; WHERE transaction_id = ? AND status = &apos;debit_done&apos;;</code> Safe to repeat, because the status guard matches at most once.</> },
            ]} />
            <p>If shard 2 answers with a rejection (for example the wallet is frozen), shard 2 commits its leg as <code>status=&apos;failed&apos;</code> under the same <code>transaction_id</code>, so no later retry can credit Bob. Only then run the compensating transaction on shard 1: <code>BEGIN; UPDATE txn SET status=&apos;reversed&apos; WHERE transaction_id = ? AND status = &apos;debit_done&apos;; if one row changed: UPDATE alice balance += 50; INSERT reversal ledger; INSERT outbox; COMMIT;</code></p>
            <p>If shard 2 times out, the answer is ambiguous. Never reverse on a timeout. Retry the credit instead, because the retry is idempotent.</p>
          </section>

          <section>
            <h3>Transactional Outbox vs Direct Kafka Publish</h3>
            <p>A direct publish after the commit can lose the event, so the event is written to an outbox table inside the same transaction instead. The pattern is described in <Link prefetch={false} href="/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox" className="content-internal-link">Microservices Patterns: Strangler, Saga, Outbox</Link>.</p>
            <p><strong>Direct Kafka publish (naive approach):</strong></p>
            <FlowList items={[
              { title: "Commit the money movement.", children: "BEGIN; UPDATE balance; INSERT ledger; COMMIT;" },
              { title: "Publish separately.", children: "kafka.send(\"txn-events\", event) // Failure point without transaction atomicity" },
            ]} />
            <p>✗ No atomicity between DB commit and event publish.</p>
            <p><strong>Transactional Outbox (Recommended):</strong></p>
            <FlowList items={[
              { title: "Commit the transaction and event.", children: "BEGIN. UPDATE balance. INSERT ledger. INSERT INTO outbox (payload). COMMIT. All steps are atomic, including the outbox row." },
              { title: "Poll unpublished rows.", children: "Background poller: SELECT * FROM outbox WHERE published = FALSE ORDER BY created_at" },
              { title: "Publish and mark.", children: "For each: kafka.send(event) → on success: UPDATE outbox SET published = TRUE;" },
            ]} />
            <p>✓ Atomicity: outbox row committed with the transaction. ✓ At-least-once delivery: poller retries until <code>published = TRUE</code>.</p>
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
              <li>Walk through P2P transfer as a cross-shard saga: debit the sender on shard 1, credit the recipient on shard 2, and run a compensating reversal on the sender&apos;s shard if the credit fails.</li>
              <li>Explain three-layer idempotency: Redis fast-path check, PostgreSQL UNIQUE on idempotency_key, application-level FOR UPDATE lock.</li>
              <li>Cover KYC tier limits enforced at transfer time: Level 1 ($500/day, $2,000/month) through Level 3 ($50K/day, $200K/month) based on verification depth.</li>
              <li>Mention transactional outbox for Kafka events: never publish balance-change notifications outside the DB transaction.</li>
              <li>Discuss the real-time fraud tier (velocity, geo-anomaly) blocking transfers before the ledger write, with batch graph analysis nightly.</li>
              <li>Common pitfall: updating balance with read-modify-write without row locking. Concurrent withdrawals on a $500 balance could both succeed at $400 each.</li>
            </ul>
          </section>
          <section>
            <h3>Regulatory Compliance (KYC / AML / CTR)</h3>
            <p>The KYC ladder decides how much a wallet can move. Its three levels map to the <code>kyc_level</code> values basic, verified and enhanced, while a wallet at none stays in <code>pending_kyc</code> status until the vendor webhook reports back. Top-up from a bank needs at least basic KYC, and withdrawal needs verified.</p>
            <ContentTable headers={["KYC level", "Verification", "Daily cap", "Monthly cap", "Review threshold"]} rows={kycTierRows} />
            <p>These caps and thresholds are illustrative values chosen for this design and are not any provider&apos;s real limits. The monthly cap is 4x the daily cap, so a wallet cannot sit at its daily cap every day of the month. The review threshold is the largest transfer a tier may send without review while the fraud service is unreachable, as described under fraud detection below.</p>
            <p>Enforcement happens in three places. The KYC webhook copies the tier&apos;s caps into <code>daily_limit</code> and <code>monthly_limit</code> on every level change, the orchestrator rejects a transfer when the Redis spend counter plus the amount would exceed either column, and the commit re-reads both limits inside the transaction, so a downgrade also stops transfers that were already in flight.</p>
            <ul>
              <li>AML: Transaction monitoring, SAR filing, sanctions screening (OFAC/EU), PEP screening</li>
              <li>CTR: Required for cash transactions &gt; $10,000/day</li>
              <li>Data retention: the Bank Secrecy Act requires keeping records for at least 5 years, and this design keeps 7 years as a conservative policy choice</li>
              <li>Money transmitter license required per US state, and an e-money license for the EU (EMD2)</li>
            </ul>
          </section>

          <section>
            <h3>Fraud Detection: Real-Time + Batch</h3>
            <p><strong>Tier 1 (real-time)</strong> runs rule-based checks on velocity, amount anomaly, geo-anomaly, device fingerprint, recipient risk, and time anomaly, backed by Redis sliding window counters. It can block a transfer before the ledger write. If the fraud service is unreachable, the sender&apos;s review threshold from the KYC table decides what happens. A transfer up to the threshold fails open, a transfer above $500 fails closed for every tier, and a transfer in between is allowed but queued for async review. That makes $20 to $500 the review band: Level 1 enters it at $20, Level 2 at $100, and Level 3 never does because its threshold equals the $500 ceiling. This is the same hybrid fail-open and fail-close shape as in the fraud pipeline linked below, with the KYC level standing in as the trust signal. Every transfer allowed while the service is down is re-scored when it returns.</p>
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
            <ContentTable
              headers={["Database", "Fit for wallet ledgers"]}
              rows={[
                { database: "PostgreSQL (Recommended)", "Fit for wallet ledgers": "ACID with serializable isolation for critical paths. CHECK(balance >= 0): database rejects any update that would violate this. Multi-row atomic: debit Alice + credit Bob + 2 ledger entries + outbox = 1 commit. Rich query support for compliance and reconciliation. Partitioning: ledger_entries partitioned by month for fast queries" },
                { database: "DynamoDB", "Fit for wallet ledgers": "Has transactions (up to 100 items in TransactWriteItems). No CHECK constraints → every write path must carry a condition expression for balance >= 0. No JOINs → reconciliation queries become application-level nightmares" },
                { database: "Cassandra (Poor fit)", "Fit for wallet ledgers": "Established releases have no general multi-partition transactions → hard to debit + credit atomically (Cassandra 6.0 adds them with Accord, which is still new). Consistency is tunable → below QUORUM, two reads might show different balances. Hard to defend in a financial audit" },
              ]}
            />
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
