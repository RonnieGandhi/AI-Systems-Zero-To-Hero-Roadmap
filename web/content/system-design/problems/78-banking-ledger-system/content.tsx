import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Accounts", calculation: "Given", value: "100M" },
  { metric: "Ledger entries / day", calculation: "Given (assumption documented in value)", value: "1B" },
  { metric: "Balance queries / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "100K" },
  { metric: "Posting requests / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "12K" },
  { metric: "Storage / day", calculation: "1B entries × ~500 bytes", value: "500 GB" },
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



const commonApiErrors = buildApiErrorsForProblem("78-banking-ledger-system");
export const content: ProblemContent = {
  slug: "78-banking-ledger-system",
  title: "Design a Distributed Banking Ledger System",
  order: 78,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>ACID Compliance</strong>: Every transaction is atomic, consistent, isolated, durable</li>
          <li><strong>Immutability</strong>: Ledger entries are append-only; no UPDATE or DELETE ever</li>
          <li><strong>Effectively-once posting</strong>: Double-entry invariants + idempotency keys: duplicate requests return the same ledger entry</li>
          <li><strong>Auditability</strong>: Complete history for regulatory compliance (7+ years retention)</li>
          <li><strong>Scale</strong>: 1B+ ledger entries/day, 100M+ accounts</li>
          <li><strong>Low Latency</strong>: Balance check &lt; 10 ms; posting &lt; 100 ms</li>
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
            <h3>Double-Entry Transaction Posting</h3>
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
            <CodeBlock language="text" code={`Approach 1: Calculated (sum all entries) - slow for old accounts
Approach 2: Running balance in separate table - O(1), < 1ms
Approach 3: Periodic checkpoint + delta - nightly batch

We use Approach 2 (running balance) for real-time + Approach 3 for reconciliation.`} />
          </section>
          <section>
            <h3>Immutability: How to "Fix" Errors</h3>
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
              <li>Lead with double-entry bookkeeping: every transaction produces balanced debit and credit entries — the sum of all entries is always zero.</li>
              <li>Explain append-only ledger_entries as immutable source of truth; account_balances is a derived cache updated in the same transaction.</li>
              <li>Walk through idempotent posting: check idempotency_key → insert processed_requests → post entries + update balance atomically.</li>
              <li>Cover cross-shard transfers via saga with suspense accounts — each shard posts a self-balanced transaction, ops reconciles if a shard fails.</li>
              <li>Mention pessimistic locking (<code>SELECT ... FOR UPDATE</code>) plus CHECK (balance &gt;= 0) for concurrent withdrawal race conditions.</li>
              <li>Discuss hot-account aggregation: batch merchant deposits in Redis, flush as a single ledger entry every 5 seconds to reduce row contention.</li>
              <li>Common pitfall: storing only the balance column without an append-only ledger — disputes and audits have no transaction history to reconstruct.</li>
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
            <CodeBlock language="text" code={`Blockchain: decentralized trust, but 7-30 TPS for Bitcoin.
  Banking ledger doesn't need decentralized trust — the bank IS the trusted authority.
  PostgreSQL: 12K TPS easily.

DynamoDB: no multi-row transactions. Can't atomically post debit + credit entries.
  Financial ledger REQUIRES strong consistency and multi-row atomic writes.

PostgreSQL: ACID, serializable isolation, CHECK constraints, partitioning.
  The right tool for this job.`} />
          </section>
          <section>
            <h3>Cross-Shard Transfers</h3>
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
            <CodeBlock language="text" code={`Flow:
  1. Check: SELECT transaction_id FROM processed_requests WHERE idempotency_key = ?
  2. INSERT INTO processed_requests -> UNIQUE constraint prevents duplicates
  3. INSERT ledger entries + UPDATE balances in same transaction
  4. Return result

The UNIQUE constraint on idempotency_key is the final safety net.`} />
          </section>
          <section>
            <h3>Race Condition: Concurrent Withdrawals</h3>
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
