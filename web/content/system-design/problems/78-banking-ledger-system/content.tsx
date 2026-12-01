import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Accounts", calculation: "Given", value: "100M" },
  { metric: "Ledger entries / day", calculation: "Given (assumption documented in value)", value: "1B" },
  { metric: "Balance queries / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "100K" },
  { metric: "Posting requests / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "12K" },
  { metric: "Storage / day", calculation: "1B entries x ~500 bytes", value: "500 GB" },
  { metric: "Storage / year", calculation: "Given", value: "~180 TB" },
];

const ftRows = [
  { concern: "Partial posting", solution: "All entries in single DB transaction; all-or-nothing" },
  { concern: "Duplicate posting", solution: "Idempotency key with UNIQUE constraint" },
  { concern: "Balance drift", solution: "Nightly reconciliation: recompute all balances from entries" },
  { concern: "Data loss", solution: "Synchronous replication; WAL archiving; point-in-time recovery" },
  { concern: "Immutability violation", solution: "No UPDATE/DELETE permissions; DB user has INSERT-only privilege" },
  { concern: "Regulatory audit", solution: "7-year retention; partitioned tables with cold storage" },
];

const commonApiErrors = buildApiErrors(["payment"], []);

const kafkaEventDesign = `Topic: ledger-events
  Partitions: 128
  Partition key: account_id
  Retention: 7 years (banking compliance)

Producer: Ledger Service via transactional outbox after ACID posting
  Event: { txn_id, account_id, entries[], balance_after, idempotency_key, timestamp }

Consumer groups:
  1. notification: txn receipts, low-balance alerts
  2. analytics: ClickHouse daily volumes, account trends, anomaly detection
  3. reconciliation: nightly batch recompute balances from entries

Sync path: double-entry posting with sum(entries)=0 in single ACID txn
Async path: notifications and analytics never block posting < 50ms
DLQ: ledger-events-dlq`;

export const content: ProblemContent = {
  slug: "78-banking-ledger-system",
  quickCard: {
    kind: "hld",
    archetype: "An institutional books of record where every posting balances to zero in one ACID transaction, and balances are a derived cache rebuilt from immutable entries.",
    decisions: [
      { choice: "PostgreSQL over DynamoDB or blockchain", why: "It gives multi-row ACID writes, CHECK constraints and partitioning at 12K TPS. DynamoDB has no multi-row transactions." },
      { choice: "Append-only entries with reversals for corrections", why: "INSERT-only DB privileges block UPDATE and DELETE. A wrong fee is undone by reversing entries, so auditors can replay full history." },
      { choice: "Running `account_balances` updated in the posting transaction", why: "Summing every entry is O(n) and unusable at 100K reads per second. A nightly full recompute reconciles the cache against the entries." },
      { choice: "Idempotency key backed by a UNIQUE constraint", why: "A retried POST returns the original result, and the constraint on `processed_requests` is the final guard against double charges." },
    ],
    numbers: [
      { label: "ledger entries per day", value: "1B" },
      { label: "posting requests per second", value: "12K" },
      { label: "balance queries per second", value: "100K" },
      { label: "storage per year", value: "~180 TB" },
    ],
    failures: [
      { what: "Two ATM withdrawals race on one account", fix: "`SELECT ... FOR UPDATE` makes the second see the reduced balance and roll back, with `CHECK (balance >= 0)` as a backstop." },
      { what: "A $50 fee is posted instead of $5", fix: "Never UPDATE. Post reversing entries that negate both lines, then post the correct $5 pair, and the history stays intact." },
      { what: "The destination shard is down mid transfer", fix: "The source shard already holds the amount in a suspense account. Retry with exponential backoff and alert ops after 24h." },
    ],
    followUps: [
      "A merchant receives 1000 payments a second. How do you avoid row lock contention on its balance?",
      "How do you prove to an auditor that the books balance and no entry was ever edited?",
      "What breaks first at 10x postings, and how do you shard without losing atomic transfers?",
    ],
  },
  category: "fintech-payments",
  difficulty: "hard",
  companies: ["Stripe", "Block", "PayPal", "Revolut", "JPMorgan Chase"],
  apiErrorDomains: ["payment"],
  relatedConcepts: ["11-distributed-transactions-2pc-vs-saga", "07-cap-theorem-and-consistency-models", "23-wal-and-data-durability", "06-sql-vs-nosql"],
  seniorDepth: {
    "slug": "78-banking-ledger-system",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Append-only double-entry ledger. SUM(entries)=0 per currency. INSERT-only DB permissions.",
      "arch50": "1B entries/day, 12K postings/sec. Balance snapshots for 100K reads/sec.",
      "arch75": "7-year immutable retention, nightly reconciliation, cross-ledger settlement, 180 TB/year."
    },
    "preamble": {
      "prompt": "Design a distributed banking ledger with double-entry bookkeeping, immutable audit trail, and 1 billion ledger entries per day.",
      "clarifyingQuestions": [
        { "question": "Balance as materialized column or computed from entries?", "why": "Computed is source of truth; snapshots trade storage for 100K balance queries/sec." },
        { "question": "Can entries ever be updated or deleted?", "why": "Regulators require append-only; corrections are reversing entries." },
        { "question": "Single currency or multi-currency?", "why": "Per-currency balancing: SUM(EUR debits)=SUM(EUR credits) independently." },
        { "question": "Cross-ledger settlement between internal books?", "why": "Inter-company transfers need settlement account and T+1 reconciliation." }
      ],
      "inScope": ["Double-entry bookkeeping", "Immutable ledger", "ACID postings", "Balance snapshots", "Regulatory audit", "Cross-ledger settlement"],
      "outOfScope": [
        "Fraud ML",
        "Customer mobile app",
        "Building core banking from scratch",
        "Consumer wallet UX flows: top-up, P2P, KYC limits, and merchant checkout"
      ],
      "assumptions": [
        "100M accounts, 1B entries/day, 12K postings/sec",
        "7-year retention (~180 TB/year); append-only ledger with reversing entries only",
        "99.99% on posting path; balance reads via snapshots at 100K/sec"
      ]
    },
    "probes": [
      { "question": "How would you design double-entry bookkeeping?", "answer": "Every posting creates entries where SUM(amount)=0 per currency. Transfer $50: debit A, credit B. Platform fee adds third entry to revenue. Hourly check: global SUM(all entries)=0. 1B entries/day x 500 bytes ≈ 500 GB/day.", "level": "senior" },
      { "question": "How would you design the immutable append-only ledger?", "answer": "INSERT-only DB privileges; no UPDATE/DELETE. Corrections via reversing entries. Partition by month. WAL + sync replica. Entries are truth; balance is derived.", "level": "senior" },
      { "question": "How would you design ACID at scale?", "answer": "All entries in one transaction, making partial posting impossible. Idempotency_key UNIQUE on retry. Shard by account_id; cross-shard uses 2PC or compensating entries. 12K postings/sec with monthly partitions.", "level": "senior" },
      { "question": "How would you design balance snapshot optimization?", "answer": "Nightly snapshot per account. Intraday balance = snapshot + SUM(entries since). 100K queries/sec without full scan. Not operational transformation, but rather materialized balance snapshots derived from ledger entries.", "level": "staff" },
      { "question": "How would you design regulatory audit?", "answer": "7-year retention; cold archive after 90 days. Export API by account + date range. Daily trial balance proving SUM=0. INSERT-only enforced at DB role.", "level": "staff" },
      { "question": "What is the first thing that breaks as traffic grows 10x?", "answer": "Single PostgreSQL primary at 120K postings/sec. Shard by account_id, partition by day, archive cold data to S3.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1: Single PostgreSQL ledger", "description": "Double-entry, nightly recompute, idempotent API.", "components": ["PostgreSQL", "Posting API", "Reconciliation"], "trigger": "100K balance reads/sec" },
      { "phase": "Phase 2: Snapshots and partitions", "description": "Monthly partitions, balance snapshots, read replicas.", "components": ["Partitions", "Snapshots", "Read replicas", "Cold archive"], "trigger": "Cross-ledger settlement needed" },
      { "phase": "Phase 3: Sharded ledger", "description": "Shard by account_id. 7-year compliance archive.", "components": ["Sharding", "Settlement", "Audit export", "Glacier"], "trigger": "180 TB/year storage cost" }
    ],
    "operational": {
      "slos": [
        { "metric": "Posting p99", "target": "< 50ms", "rationale": "12K postings/sec" },
        { "metric": "Balance query p99", "target": "< 20ms", "rationale": "100K reads/sec via snapshot" },
        { "metric": "Ledger integrity", "target": "SUM(entries)=0", "rationale": "Hourly reconciliation" },
        { "metric": "Durability", "target": "Zero committed loss", "rationale": "Sync replication + WAL" }
      ],
      "incidents": [
        { "scenario": "Partial posting", "detection": "SUM≠0 alert", "mitigation": "All-or-nothing transaction; reversing entry" },
        { "scenario": "Balance drift", "detection": "Snapshot vs recompute mismatch", "mitigation": "Rebuild from entries" },
        { "scenario": "Duplicate posting", "detection": "Duplicate idempotency_key", "mitigation": "UNIQUE returns cached result" }
      ],
      "costDrivers": ["180 TB/year retention", "Write IOPS on append-only", "Audit export compute", "Read replica fleet"],
      "multiRegion": "Primary for postings. Read replicas per region. Async replication for analytics only."
    }
  },
  title: "Design a Distributed Banking Ledger System",
  order: 78,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <div className="p-4 rounded-xl border border-line bg-panel mb-4">
            <p className="text-sm">
              <strong>Ledger + compliance focus</strong>: double-entry bookkeeping, audit trails, and regulatory reporting. For consumer wallet product flows, see <Link prefetch={false} href="/system-design/problems/74-digital-wallet-system" className="content-internal-link">Digital Wallet System</Link> (consult that guide first for P2P and top-up UX).
            </p>
          </div>
          <p>Start by confirming whether you are designing institutional bookkeeping or a consumer wallet, as this problem is ledger and compliance focused. Ask about chart of accounts, trial balance, and regulatory retention requirements.</p>
          <ul>
            <li><strong>Double-entry bookkeeping</strong>: Every transaction creates debit and credit entries that sum to zero</li>
            <li><strong>Account management</strong>: Create accounts (checking, savings, loan, revenue, expense)</li>
            <li><strong>Post transactions</strong>: Record financial transactions atomically</li>
            <li><strong>Balance inquiry</strong>: Real-time balance for any account</li>
            <li><strong>Statement generation</strong>: Account statement for any date range</li>
            <li><strong>Reconciliation</strong>: Verify all entries balance (total debits = total credits)</li>
            <li><strong>Multi-currency</strong>: Support transactions in multiple currencies with exchange rates</li>
            <li><strong>Immutable audit trail</strong>: Entries cannot be modified or deleted, only corrected via reversals</li>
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
          <p>Your interviewer will care most about ACID posting and append-only immutability. State the double-entry invariant early: every transaction must balance to zero, and entries are never updated, only reversed.</p>
          <ul>
            <li><strong>ACID Compliance</strong>: Every transaction is atomic, consistent, isolated, durable</li>
            <li><strong>Immutability</strong>: Ledger entries are append-only; no UPDATE or DELETE ever</li>
            <li><strong>Effectively-once posting</strong>: Double-entry invariants + idempotency keys: duplicate requests return the same ledger entry</li>
            <li><strong>Auditability</strong>: Complete history for regulatory compliance (7+ years retention)</li>
            <li><strong>Scale</strong>: 1B+ ledger entries/day, 100M+ accounts</li>
            <li><strong>Low Latency</strong>: Balance check &lt; 10 ms; posting &lt; 100 ms</li>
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
          <p>Run this math before you partition the ledger. Entries per day and account count tell you write throughput; seven-year retention drives archival and cold-storage strategy.</p>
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
            <p className="text-sm text-muted">In the room: state the double-entry invariant first: every posting must balance, and trial-balance reconciliation serves as the audit backbone.</p>
          </div>

          <p>
            Walk your interviewer through the posting API as the choke point first. A banking ledger is the institution&apos;s books of record, contrasting with the consumer-facing wallet flows in <Link prefetch={false} href="/system-design/problems/74-digital-wallet-system" className="content-internal-link">Digital Wallet System</Link> and cross-border settlement in <Link prefetch={false} href="/system-design/problems/79-multi-currency-payment" className="content-internal-link">Multi-Currency Payment</Link>. Every financial event posts as balanced double-entry lines across a chart of accounts; balances are derived from an append-only ledger with nightly trial-balance reconciliation and 7-year regulatory retention. I draw writes as a single ACID lane and reads via materialized balance snapshots. For distributed transaction orchestration across shards, review <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link>.
          </p>
          <p>
            The posting API is the choke point: each request must produce a self-balanced set of entries, update materialized balances atomically, and emit an audit event, all in a single ACID transaction under 50ms at 12K postings per second.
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
            <h3>Double-Entry Transaction Posting</h3>
            <p>Starting with the posting service, every financial event must produce balanced entries in one ACID transaction.</p>
            <p>
              The posting service is the choke point: each request must produce a self-balanced set of entries, update materialized balances atomically, and emit an audit event, all within a single transaction. Reads scale via nightly snapshots; writes scale via sharding and monthly partitions.
            </p>
            <p>
              Unlike a consumer wallet in <Link prefetch={false} href="/system-design/problems/74-digital-wallet-system" className="content-internal-link">Digital Wallet System</Link> where the interview centers on P2P sagas and idempotency keys, banking interviews probe whether you understand institutional bookkeeping: every posting must balance per currency, map to the correct GL account, and leave an immutable audit trail regulators can replay.
            </p>
            <CodeBlock language="text" code={`Every financial event creates balanced entries:

Transfer $500 from Account A to Account B:
  Entry 1: { account: A, type: DEBIT,  amount: 500.00, tx_id: "txn-123" }
  Entry 2: { account: B, type: CREDIT, amount: 500.00, tx_id: "txn-123" }
  SUM = -500 + 500 = 0 ✓

Atomic posting (PostgreSQL transaction):
  BEGIN;
    INSERT INTO ledger_entries ... VALUES (debit), (credit);
    UPDATE account_balances SET balance = balance - 500 WHERE account_id = 'A';
    UPDATE account_balances SET balance = balance + 500 WHERE account_id = 'B';
    SELECT balance FROM account_balances WHERE account_id = 'A';
    -- If balance < 0 AND account requires non-negative: ROLLBACK
  COMMIT;`} />
          </section>
          <section>
            <h3>Balance Computation: Running Balance vs Calculated</h3>
            <p>
              The ledger entries table is the source of truth; <code>account_balances</code> is a performance cache updated in the same transaction as each posting. Summing all entries for a 10-year-old account on every balance query is O(n) and unusable at 100K reads per second; production systems maintain a running balance per account and reconcile nightly against a full recompute.
            </p>
            <CodeBlock language="text" code={`Approach 1: Calculated (sum all entries) - slow for old accounts
Approach 2: Running balance in separate table - O(1), < 1ms
Approach 3: Periodic checkpoint + delta - nightly batch

We use Approach 2 (running balance) for real-time + Approach 3 for reconciliation.`} />
          </section>
          <section>
            <h3>Immutability: How to &quot;Fix&quot; Errors</h3>
            <p>
              Regulators require an append-only audit trail with no UPDATE or DELETE operations on ledger rows, ever. When an entry is wrong, the correction is itself a new posting: a reversal entry that negates the original, followed by the correct entry. The full history remains intact for auditors to replay.
            </p>
            <CodeBlock language="text" code={`Entry is wrong. Cannot UPDATE or DELETE. How to correct?
Reversal: post a new entry that reverses the original.

Original (wrong): Charged $50 fee instead of $5
  Entry 1: { acct: customer, DEBIT, $50 }
  Entry 2: { acct: fee_rev,  CREDIT, $50 }

Reversal:
  Entry 3: { acct: customer, CREDIT, $50, reverses: entry_1 }
  Entry 4: { acct: fee_rev,  DEBIT, $50, reverses: entry_2 }

Correct posting:
  Entry 5: { acct: customer, DEBIT, $5 }
  Entry 6: { acct: fee_rev,  CREDIT, $5 }`} />
          </section>
          <section>
            <h3>Chart of Accounts and Trial Balance</h3>
            <p>
              Banks organize accounts into a chart of accounts (COA): assets, liabilities, equity, revenue, expense. Each account has a type that determines normal balance (assets/expenses debit-normal; liabilities/revenue credit-normal). A trial balance proves the books close: for each currency, SUM(debits) = SUM(credits) across all accounts. Run hourly in production; daily export for finance close.
            </p>
            <CodeBlock language="text" code={`Chart of accounts (simplified):
  1000: Customer deposits (liability)
  2000: Suspense: cross-shard transfers (asset)
  4000: Fee revenue (revenue)
  5000: Operating expenses (expense)

Trial balance check (hourly cron):
  SELECT currency,
         SUM(CASE WHEN entry_type='debit'  THEN amount ELSE 0 END) AS total_debits,
         SUM(CASE WHEN entry_type='credit' THEN amount ELSE 0 END) AS total_credits
  FROM ledger_entries
  WHERE posted_at >= NOW() - INTERVAL '1 hour'
  GROUP BY currency
  HAVING total_debits != total_credits;  -- must return 0 rows`} />
          </section>
          <section>
            <h3>Cross-Ledger Settlement and Regulatory Close</h3>
            <p>
              Large banks run multiple internal ledgers (retail, corporate, card network). Inter-company transfers post to suspense accounts on each ledger; a nightly settlement batch nets positions and posts clearing entries. Month-end close freezes postings to prior periods; corrections use reversing entries dated in the current period. Audit export API returns immutable entry streams by account and date range for 7+ years.
            </p>
            <CodeBlock language="text" code={`Cross-ledger transfer (retail → card network):
  Retail ledger:  DEBIT customer:alice $100, CREDIT suspense:outgoing $100
  Card ledger:    DEBIT suspense:incoming $100, CREDIT network:settlement $100

Nightly settlement nets suspense balances to zero across ledgers.
Regulatory export: SELECT * FROM ledger_entries WHERE account_id IN (...)
  AND posted_at BETWEEN '2019-01-01' AND '2026-03-14' ORDER BY posted_at;`} />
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
            <h3>Core Ledger Posting and Balance APIs</h3>
            <p>
              Three endpoints cover the core ledger API: atomic posting with an idempotency key, real-time balance reads from the materialized cache, and statement export for any date range. All writes require <code>Idempotency-Key</code> headers to survive client retries safely.
            </p>
            <CodeBlock language="http" code={`POST /api/v1/ledger/post
Idempotency-Key: "txn-uuid-123"
{
  "transaction_id": "txn-123",
  "description": "Transfer A to B",
  "entries": [
    { "account_id": "acct-A", "type": "debit", "amount": 500.00, "currency": "USD" },
    { "account_id": "acct-B", "type": "credit", "amount": 500.00, "currency": "USD" }
  ]
}
-> 200 { "transaction_id": "txn-123", "posted_at": "...", "status": "posted" }

GET /api/v1/accounts/{account_id}/balance
-> { "account_id": "acct-A", "balance": 2450.00, "currency": "USD", "as_of": "..." }

GET /api/v1/accounts/{account_id}/statement?from=2026-03-01&to=2026-03-14
-> { "entries": [...], "opening_balance": 2950.00, "closing_balance": 2450.00 }`} />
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
            <h3>PostgreSQL: Ledger (Partitioned by Month)</h3>
            <CodeBlock language="sql" code={`CREATE TABLE ledger_entries (
    entry_id UUID PRIMARY KEY, transaction_id UUID NOT NULL,
    account_id UUID NOT NULL, entry_type ENUM('debit','credit') NOT NULL,
    amount DECIMAL(18,2) NOT NULL CHECK (amount > 0),
    currency CHAR(3) NOT NULL DEFAULT 'USD',
    balance_after DECIMAL(18,2) NOT NULL,
    description TEXT, reverses_entry UUID,
    idempotency_key VARCHAR(64), posted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
) PARTITION BY RANGE (posted_at);

CREATE TABLE ledger_entries_2026_03 PARTITION OF ledger_entries
  FOR VALUES FROM ('2026-03-01') TO ('2026-04-01');

CREATE TABLE account_balances (
    account_id UUID PRIMARY KEY,
    balance DECIMAL(18,2) NOT NULL DEFAULT 0,
    currency CHAR(3) DEFAULT 'USD', updated_at TIMESTAMPTZ DEFAULT NOW()
);`} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              Posting commits synchronously through a transactional outbox; Kafka consumers handle everything that does not need to block the 50ms posting SLO: customer notifications, analytics sinks, and nightly reconciliation batches.
            </p>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />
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
                  <li>Append-only double-entry ledger (8 min)</li>
                  <li>SUM(entries)=0 per currency invariant (9 min)</li>
                  <li>INSERT-only DB permissions on ledger table (8 min)</li>
                </ul>
              </li>
              <li>Lead with double-entry bookkeeping: every transaction produces balanced debit and credit entries, ensuring the sum of all entries is always zero.</li>
              <li>Differentiate from <Link prefetch={false} href="/system-design/problems/74-digital-wallet-system" className="content-internal-link">Digital Wallet System</Link>: that article focuses on consumer product flows, whereas this design centers on institutional books of record: chart of accounts, trial balance, regulatory close, and cross-ledger settlement.</li>
              <li>Explain append-only ledger_entries as immutable source of truth; account_balances is a derived cache updated in the same transaction.</li>
              <li>Walk through idempotent posting: check idempotency_key → insert processed_requests → post entries + update balance atomically.</li>
              <li>Cover cross-shard transfers via saga with suspense accounts, where each shard posts a self-balanced transaction and operations reconciles if a shard fails.</li>
              <li>Mention pessimistic locking (<code>SELECT ... FOR UPDATE</code>) plus CHECK (balance &gt;= 0) for concurrent withdrawal race conditions.</li>
              <li>Discuss hot-account aggregation: batch merchant deposits in Redis, flush as a single ledger entry every 5 seconds to reduce row contention.</li>
              <li>Common pitfall: storing only the balance column without an append-only ledger, because disputes and audits have no transaction history to reconstruct.</li>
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
            <h3>Why PostgreSQL (Not Blockchain/DynamoDB)</h3>
            <p>Ledgers trade posting latency against audit completeness, comparing synchronous double-entry validation against asynchronous event sourcing.</p>
            <p>
              Blockchain solves decentralized trust between untrusted parties, but a bank <em>is</em> the trusted authority and needs 12K+ TPS with multi-row atomic writes. DynamoDB cannot atomically post a debit and credit in one transaction. PostgreSQL gives ACID, serializable isolation, CHECK constraints, and native partitioning, providing the right foundation for a financial ledger.
            </p>
            <CodeBlock language="text" code={`Blockchain: decentralized trust, but 7-30 TPS for Bitcoin.
  Banking ledger doesn't need decentralized trust; the bank IS the trusted authority.
  PostgreSQL: 12K TPS easily.

DynamoDB: no multi-row transactions. Can't atomically post debit + credit entries.
  Financial ledger REQUIRES strong consistency and multi-row atomic writes.

PostgreSQL: ACID, serializable isolation, CHECK constraints, partitioning.
  The right tool for this job.`} />
          </section>
          <section>
            <h3>Cross-Shard Transfers</h3>
            <p>
              A single PostgreSQL transaction cannot span two shards. Cross-shard transfers use a saga with suspense accounts: each shard posts a self-balanced transaction locally, and operations reconciles suspense balances if a downstream shard fails. Stripe, Square, and PayPal all use this pattern.
            </p>
            <CodeBlock language="text" code={`Problem: Account A (Shard 3) to Account B (Shard 11).
  Single PostgreSQL transaction can't span two shards.

Solution: Saga Pattern with suspense accounts

  Shard 3: DEBIT customer:A $100, CREDIT suspense:outgoing $100
  Shard 11: DEBIT suspense:incoming $100, CREDIT customer:B $100

  Each shard has a self-consistent, balanced transaction.
  "Suspense" accounts act as intermediate holding.
  If Shard 11 fails -> retry with exponential backoff -> alert ops after 24h

  Every major payment company (Stripe, Square, PayPal) uses this pattern.`} />
          </section>
          <section>
            <h3>Idempotent Posting: Preventing Double Charges</h3>
            <p>
              Network retries are inevitable on a payment API. An idempotency key checked before insert, backed by a UNIQUE constraint on <code>processed_requests</code>, ensures duplicate POSTs return the original result instead of posting twice.
            </p>
            <CodeBlock language="text" code={`Flow:
  1. Check: SELECT transaction_id FROM processed_requests WHERE idempotency_key = ?
  2. INSERT INTO processed_requests -> UNIQUE constraint prevents duplicates
  3. INSERT ledger entries + UPDATE balances in same transaction
  4. Return result

The UNIQUE constraint on idempotency_key is the final safety net.`} />
          </section>
          <section>
            <h3>Race Condition: Concurrent Withdrawals</h3>
            <p>
              Two simultaneous ATM withdrawals against the same account require pessimistic row locking (<code>SELECT ... FOR UPDATE</code>), plus a <code>CHECK (balance &gt;= 0)</code> constraint as a belt-and-suspenders guard. Hot merchant accounts that receive thousands of deposits per second batch in Redis and flush as a single ledger entry every few seconds to reduce row contention.
            </p>
            <CodeBlock language="text" code={`Account A balance: $500. Two ATM withdrawals simultaneously: $400 each.

Solution: SELECT ... FOR UPDATE (pessimistic row lock)
  Thread 1: SELECT ... FOR UPDATE -> sees 500 -> UPDATE balance = 100 -> COMMIT
  Thread 2: BLOCKS -> sees 100 -> 100 < 400 -> ROLLBACK

Additional safety: CHECK (balance >= 0) constraint

For hot accounts (merchant receiving 1000 payments/sec):
  Aggregate payments in Redis, flush as single batch entry every 5 seconds.`} />
          </section>
        </div>
      ),
    },
  ],
};
