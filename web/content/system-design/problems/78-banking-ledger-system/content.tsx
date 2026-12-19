import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, Formula, FlowList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Accounts", calculation: "Given", value: "100M" },
  { metric: "Ledger entries / day", calculation: "Given", value: "1B" },
  { metric: "Balance queries / sec", calculation: "Design assumption at peak, about 8x the posting target (100K ÷ 12K ≈ 8.3)", value: "100K" },
  { metric: "Posting requests / sec", calculation: "1B entries ÷ 2 entries per posting ÷ 86,400 = ~5.8K on average, then an assumed 2x peak factor (a planning assumption, not a measured peak)", value: "12K" },
  { metric: "Storage / day", calculation: "1B entries x ~500 bytes", value: "500 GB" },
  { metric: "Storage / year", calculation: "500 GB x 365 = ~182 TB, rounded to ~180 TB", value: "~180 TB" },
  { metric: "Storage / 7-year retention", calculation: "~180 TB x 7", value: "~1.3 PB" },
];

const ftRows = [
  { concern: "Partial posting", solution: "All entries commit in a single database transaction, so a posting is all-or-nothing" },
  { concern: "Duplicate posting", solution: "Idempotency key with a UNIQUE constraint on processed_requests" },
  { concern: "Unbalanced books", solution: "The posting engine rejects an unbalanced request before it opens the transaction, and an hourly check at transaction granularity (per transaction and currency) must return 0 rows where debits differ from credits" },
  { concern: "Balance drift", solution: "Nightly reconciliation recomputes all balances from entries and alerts on any difference from the running balance" },
  { concern: "Data loss", solution: "Synchronous replication to a standby, WAL archiving, and point-in-time recovery" },
  { concern: "Hot-account contention", solution: "Credits to a hot merchant commit durably to one of 16 bucket sub-accounts inside the normal posting transaction, and a sweep posting consolidates them every 5 seconds, so nothing waits in Redis and a Redis crash loses no money" },
  { concern: "Immutability violation", solution: "No UPDATE or DELETE permissions on ledger_entries, because the posting database user has INSERT-only privilege on that table" },
  { concern: "Regulatory audit", solution: "7-year retention in partitioned tables, with older partitions moved to cold storage" },
];

const kafkaEventDesign = `topic: ledger-events
partitions: 128
partition_key: account_id
retention: 30 days # ledger tables and S3 archive are the 7-year record; consumers replay older history from the ledger

producer: Ledger Service via transactional outbox # outbox row commits inside the ACID posting transaction
event: { txn_id, account_id, entries[], balance_after, idempotency_key, timestamp }

consumer_groups:
  notification: txn receipts, low-balance alerts
  analytics: ClickHouse daily volumes, account trends, anomaly detection
  reconciliation: nightly batch recompute balances from entries

sync_path: double-entry posting with sum(entries)=0 in single ACID txn
async_path: notifications and analytics never block posting < 50ms
dlq: ledger-events-dlq`;

export const content: ProblemContent = {
  slug: "78-banking-ledger-system",
  quickCard: {
    kind: "hld",
    archetype: "An institutional books of record where every posting balances to zero in one ACID transaction, and balances are a derived cache rebuilt from immutable entries.",
    decisions: [
      { choice: "PostgreSQL over DynamoDB or blockchain", why: "It gives multi-row ACID writes, CHECK constraints and partitioning at 12K TPS. DynamoDB would push the balance checks into application code." },
      { choice: "Append-only entries with reversals for corrections", why: "INSERT-only DB privileges block UPDATE and DELETE. A wrong fee is undone by reversing entries, so auditors can replay full history." },
      { choice: "Running `account_balances` updated in the posting transaction", why: "Summing every entry is O(n) and unusable at 100K reads per second. A nightly recompute from the entries reconciles the cache." },
      { choice: "Idempotency key backed by a UNIQUE constraint", why: "A retried POST returns the original result, and the constraint on `processed_requests` is the final guard against double charges." },
    ],
    numbers: [
      { label: "ledger entries per day", value: "1B" },
      { label: "peak posting requests per second", value: "12K" },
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
  relatedConcepts: ["11-distributed-transactions-2pc-vs-saga", "07-cap-theorem-and-consistency-models", "23-wal-and-data-durability", "06-sql-vs-nosql", "38-multi-region-and-disaster-recovery", "42-transaction-isolation-and-mvcc"],
  seniorDepth: {
    slug: "78-banking-ledger-system",
    targetLevel: "staff",
    sheetGuidance: {
      arch25:
        "Nail the double-entry invariant. Every posting writes entries that sum to zero per currency inside one ACID transaction, carries an idempotency key, and reaches the ledger table through an INSERT-only database role.",
      arch50:
        "Add the scale story: 1B entries per day, a running account_balances row that serves 100K balance reads per second, monthly partitions, an hourly trial balance with a nightly recompute, and the row lock plus CHECK answer to concurrent withdrawals.",
      arch75:
        "Go to staff depth with cross-shard sagas through suspense accounts, hot merchant bucket sub-accounts, cross-ledger settlement and regulatory close, 7-year retention at about 180 TB per year, and a precise answer to what breaks first at 10x.",
    },
    preamble: {
      prompt:
        "Design the ledger behind a bank. Every transaction posts as balanced double-entry lines across 100M accounts, about 1 billion ledger entries are written per day, history is immutable for 7 years, and balances must be readable in real time at 100K reads per second.",
      clarifyingQuestions: [
        {
          question: "Is this the institution's book of record or a consumer wallet?",
          why: "A book of record needs a chart of accounts, a trial balance, regulatory close, and cross-ledger settlement. A wallet centers on P2P transfers and top-ups, which is the Digital Wallet System problem, so the answer decides whether we design for auditors or for app users.",
        },
        {
          question: "Can an entry ever be updated or deleted, and how are mistakes corrected?",
          why: "If regulators require append-only history, the posting role gets INSERT-only privilege on ledger_entries and every correction becomes a reversing entry plus a new posting, so an auditor can replay the full history.",
        },
        {
          question: "Must a balance reflect every posting immediately, and at what read rate?",
          why: "Real-time balances at 100K reads per second rule out summing entries on every read. That forces a running account_balances row updated inside the posting transaction and reconciled against the entries every night.",
        },
        {
          question: "Is one currency or many in play, and will accounts live on one database or many shards?",
          why: "Balancing is checked per currency, and once accounts span shards a single PostgreSQL transaction can no longer cover a transfer. That forces suspense accounts and a saga for cross-shard postings.",
        },
      ],
      inScope: [
        "Double-entry postings that balance to zero per currency",
        "Immutable append-only ledger with reversing entries for corrections",
        "Idempotent ACID postings with pessimistic row locks on balances",
        "Running account_balances with an hourly trial balance and a nightly recompute",
        "Cross-shard transfers through suspense accounts and cross-ledger settlement",
        "7-year retention with an audit export by account and date range",
      ],
      outOfScope: [
        "Fraud detection models",
        "Consumer wallet flows such as top-up, P2P transfers, KYC limits, and merchant checkout",
        "Customer-facing mobile and web apps",
        "Building a full core banking platform from scratch",
      ],
      assumptions: [
        "100M accounts and 1B ledger entries per day, with at least 2 entries per posting",
        "12K postings per second as the design target (an assumed 2x peak factor on the ~5.8K average) and 100K balance reads per second at peak",
        "About 500 bytes per entry, so 500 GB per day, about 180 TB per year, and about 1.3 PB over 7 years of retention",
        "99.99% availability on the posting path, with posting p99 under 50 ms and balance read p99 under 10 ms",
      ],
    },
    probes: [
      {
        question: "A client times out on a transfer and retries the same request. How do you make sure the money moves exactly once?",
        answer:
          "Every write carries an Idempotency-Key header. The service checks processed_requests for that key, inserts the key under a UNIQUE constraint, and posts the entries and balance updates in the same transaction, so either all of it commits or none of it does. A concurrent duplicate waits on the unique index, then hits the constraint and returns the original result instead of posting again. The UNIQUE constraint is the final safety net, which is why the lookup before the insert is only an optimization.",
        level: "senior",
      },
      {
        question: "Two ATM withdrawals of $400 hit an account holding $500 at the same moment. What happens?",
        answer:
          "The posting transaction takes a pessimistic row lock with SELECT ... FOR UPDATE on the balance row. The first transaction sees 500, writes 100, and commits, while the second blocks, then sees 100, finds that 100 is less than 400, and rolls back. A CHECK (balance >= 0) constraint is the backstop if a code path ever skips the lock. Taking row locks in a stable account_id order keeps opposite transfers from deadlocking, and a retried deadlock victim is safe because of the idempotency key.",
        level: "senior",
      },
      {
        question: "Why keep a running account_balances row instead of summing entries on read or taking nightly snapshots?",
        answer:
          "Summing the entries of a 10-year-old account is O(n) and cannot serve 100K reads per second, and a nightly snapshot plus the entries since would still need a SUM on every read. So the posting transaction updates account_balances in place, which makes a read one primary key lookup that takes under 1 ms, and a Redis copy can sit in front of it for hot accounts. The price is a row lock on two balance rows per posting, which is why hot merchants need bucket sub-accounts. The nightly job recomputes each balance from its last checkpoint plus the day's entries and alerts on any difference, so a snapshot only ever acts as a reconciliation checkpoint and never serves a read.",
        level: "staff",
      },
      {
        question: "A bug posted a $50 fee instead of $5 last week. How do you correct it when entries can never be edited?",
        answer:
          "You never UPDATE or DELETE, because the posting role only has INSERT on ledger_entries. Post reversing entries that negate both original lines and point back through reverses_entry, then post the correct $5 pair. The history stays intact for auditors to replay. If the month has already closed, the correction is dated in the current period because month-end close freezes prior ones.",
        level: "senior",
      },
      {
        question: "A merchant receives 1000 payments per second. Why is that a problem, and how do you fix it?",
        answer:
          "Every payment updates the same account_balances row, so postings queue on one row lock. At 1000 per second each transaction could hold that lock for only about 1 ms, which is tighter than a synchronous commit usually allows. The fix keeps the durable write first. I promote the merchant to 16 bucket sub-accounts, and each payment credits one bucket inside its normal posting transaction, which drops the load to about 63 postings per second per row, or about 16 ms of lock budget each. Every 5 seconds a sweep posting moves the bucket balances into the merchant's main row, which turns about 5,000 payments into one update of that row. The trade-off is that the merchant's available balance lags by up to 5 seconds while the total stays exact. I would not buffer the payments in Redis, because acknowledged money would then sit outside PostgreSQL and a Redis crash could lose it.",
        level: "staff",
      },
      {
        question: "How do you move money between accounts on two different shards without a distributed transaction?",
        answer:
          "Use a saga with suspense accounts so that each shard posts its own self-balanced transaction. Shard 3 debits customer A and credits suspense:outgoing for $100, then shard 11 debits suspense:incoming and credits customer B. If shard 11 is down, the amount stays in the suspense account, the transfer is retried with exponential backoff, and operations is alerted after 24 hours. This avoids holding locks across shards the way two-phase commit would, at the cost that the money is briefly in transit and someone must reconcile the suspense balances.",
        level: "staff",
      },
      {
        question: "What breaks first when traffic grows 10x?",
        answer:
          "The single PostgreSQL primary breaks first. At 120K postings per second it must absorb at least 240K entry inserts and 240K balance row updates per second, replicate all of that WAL synchronously, and store about 5 TB of new entries per day. Sharding by account_id fixes it, and because one primary handles about 12K TPS in this design, roughly 10 shards are needed. If counterparties are effectively random, about nine in ten transfers then cross shards, so the suspense saga becomes the normal path rather than the exception. Balance reads at 1M per second move to Redis and replicas, and cold monthly partitions leave the primary for S3 Glacier.",
        level: "senior",
      },
      {
        question: "How do you prove to an auditor that the books balance and that no entry was ever edited?",
        answer:
          "Immutability comes from the database role, which holds INSERT-only privilege on ledger_entries with no UPDATE or DELETE grant, so every correction is visible as a reversing entry. Balance comes from the hourly check, which sums debits and credits per transaction and currency and must return 0 rows, with a per-currency trial balance exported daily for finance close. The nightly recompute shows that every running balance equals what the entries imply, and balance_after on each entry lets an auditor replay one account entry by entry. The audit export API streams entries by account and date range for 7+ years, even after old partitions move to cold storage.",
        level: "staff",
      },
      {
        question: "How do you keep Kafka consistent with committed postings without slowing the 50 ms posting path?",
        answer:
          "The posting transaction writes an outbox row alongside the entries, so an event exists if and only if the posting committed. A relay publishes it to ledger-events, keyed by account_id across 128 partitions so each account's events stay in order. The notification, analytics, and reconciliation consumers run in separate groups, never sit on the posting path, and park poison messages in ledger-events-dlq. Consumers must dedupe on txn_id because delivery is at least once.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Single PostgreSQL primary with a synchronous standby",
        description:
          "One primary holds ledger_entries, the running account_balances, and processed_requests. Each posting is one ACID transaction with row locks, an hourly trial balance checks that debits equal credits per currency, and a nightly job recomputes balances from the entries.",
        components: ["PostgreSQL primary", "Sync standby", "Posting API", "processed_requests", "Hourly trial balance", "Nightly recompute"],
        trigger: "Balance reads approach 100K per second, or ledger_entries grows by 500 GB per day and whole table maintenance and archival become impractical.",
      },
      {
        phase: "Phase 2: Partitions, caching, and an event bus",
        description:
          "Partition ledger_entries by month and move old partitions to S3 Glacier. Put a Redis balance cache and read replicas in front of account_balances, publish events through the transactional outbox to Kafka for notifications and ClickHouse analytics, and spread hot merchant accounts over bucket sub-accounts that a sweep posting consolidates every 5 seconds.",
        components: ["Monthly partitions", "Redis balance cache", "Read replicas", "Transactional outbox", "Kafka", "ClickHouse", "S3 Glacier", "Hot-account buckets"],
        trigger: "Postings grow beyond what one primary sustains, which this design puts at about 12K TPS, or synchronous replication pushes posting p99 past 50 ms.",
      },
      {
        phase: "Phase 3: Sharded ledger with settlement",
        description:
          "Shard by account_id and run cross-shard transfers as sagas through suspense accounts, with each shard posting a self-balanced transaction. Add the nightly cross-ledger settlement batch that nets suspense balances, month-end close, and the audit export API for 7+ years of entries.",
        components: ["Shards by account_id", "Suspense accounts", "Saga retries", "Nightly settlement", "Audit export API"],
        trigger: "Suspense entries stay unsettled past the 24 hour alert, or cross-shard transfers become the common case and saga retries dominate the load.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Posting latency p99",
          target: "< 50 ms",
          rationale:
            "A posting inserts at least 2 entries, updates 2 balance rows, and writes the outbox row in one transaction, so the budget is mostly the commit to the synchronous standby at 12K postings per second.",
        },
        {
          metric: "Balance read latency p99",
          target: "< 10 ms",
          rationale:
            "A read is one primary key lookup on account_balances (under 1 ms) or a Redis hit, which leaves headroom for network hops at 100K reads per second.",
        },
        {
          metric: "Posting path availability",
          target: "99.99%",
          rationale:
            "That allows about 4.3 minutes of downtime per month, and clients can retry safely because the idempotency key returns the original result.",
        },
        {
          metric: "Ledger integrity",
          target: "0 unbalanced transactions per hourly balance check",
          rationale:
            "Every posting sums to zero per currency, so any row returned by the hourly query means a bug or tampering and pages immediately.",
        },
        {
          metric: "Balance drift",
          target: "0 mismatches in the nightly recompute",
          rationale:
            "The running balance is only a derived cache, so any difference from the entries must be found within a day and rebuilt.",
        },
        {
          metric: "Durability",
          target: "0 committed postings lost",
          rationale:
            "Synchronous replication, WAL archiving, and point-in-time recovery protect every acknowledged posting.",
        },
      ],
      incidents: [
        {
          scenario: "Unbalanced entries appear in the ledger",
          detection: "The hourly balance check returns a row for a transaction and currency, and the SUM(entries) alert fires.",
          mitigation:
            "A single transaction makes this a bug or a bypass of the posting engine, so freeze the offending path, find the transaction, and post reversing entries followed by the correct posting. Never edit the rows.",
        },
        {
          scenario: "account_balances drifts from the entries",
          detection: "The nightly recompute from entries disagrees with the running balance for an account.",
          mitigation:
            "Treat the entries as the truth and rebuild the balance row from them, evict the Redis copy, and trace the code path that changed the balance outside the posting transaction.",
        },
        {
          scenario: "Retry storm after a gateway timeout",
          detection: "UNIQUE violations on processed_requests spike while posting latency climbs.",
          mitigation:
            "The constraint returns the stored result, so nobody is charged twice. Throttle the retries with gateway rate limits until the latency recovers.",
        },
        {
          scenario: "Destination shard is down during a cross-shard transfer",
          detection: "Suspense balances stop netting to zero and entries sit unmatched on the source shard.",
          mitigation:
            "The source shard already holds the amount in a suspense account, so retry with exponential backoff and alert operations after 24 hours. Each shard stays balanced the whole time.",
        },
        {
          scenario: "Hot merchant account saturates its row lock",
          detection: "Lock wait time and posting p99 climb for one account_id while the rest of the fleet stays healthy.",
          mitigation:
            "Promote the account to 16 bucket sub-accounts so its credits spread over rows that each commit durably, sweep them into the main row every 5 seconds, and alert on sweep lag (a bucket balance older than three sweep intervals).",
        },
      ],
      costDrivers: [
        "Storage at 500 GB per day, about 180 TB per year, and about 1.3 PB over 7 years, which makes monthly partitions and S3 Glacier archival the main lever.",
        "Write IOPS and WAL volume on the primary and its synchronous standby, because every posting inserts at least 2 entries and updates 2 balance rows.",
        "Kafka retention of 30 days on ledger-events across 128 partitions, about 15 TB if an event is about as large as its entries (500 GB per day x 30), plus ClickHouse analytics storage. The ledger tables and S3 archive carry the 7 year record.",
        "Read capacity for 100K balance reads per second, split between the Redis balance cache and read replicas.",
        "Audit export and nightly recompute compute, which read a day of entries for every account.",
      ],
      multiRegion:
        "Run the posting path in one primary region with a synchronous standby, so every acknowledged posting survives a failover and the standby can be promoted with zero committed loss. Serve statements, audit exports, and analytics from asynchronous replicas in other regions and accept some lag there. Any balance check that gates a withdrawal reads the locked row on the primary, because a stale replica read could approve an overdraft. Postings stay single region because one account needs one writer to keep its row lock and running balance consistent.",
    },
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
              <strong>Ledger and compliance focus</strong>: double-entry bookkeeping, audit trails, and regulatory reporting. For consumer wallet product flows, see <Link prefetch={false} href="/system-design/problems/74-digital-wallet-system" className="content-internal-link">Digital Wallet System</Link> (consult that guide first for P2P and top-up UX).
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
            <li><strong>Immutability</strong>: Ledger entries are append-only, with no UPDATE or DELETE ever</li>
            <li><strong>Effectively-once posting</strong>: Double-entry invariants plus idempotency keys mean duplicate requests return the same ledger entry</li>
            <li><strong>Auditability</strong>: Complete history for regulatory compliance (7+ years retention)</li>
            <li><strong>Scale</strong>: 1B+ ledger entries/day, 100M+ accounts</li>
            <li><strong>Low Latency</strong>: Balance check p99 &lt; 10 ms and posting p99 &lt; 50 ms</li>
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
          <p>Run this math before you partition the ledger. Entries per day and account count tell you write throughput, while seven-year retention drives archival and cold-storage strategy.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            Read the posting row carefully. Dividing 1B entries by 86,400 seconds gives about 11.6K entry inserts per second on average. Because every posting writes at least two entries, that is about 5.8K postings per second, so the 12K design target is roughly twice the average rate. The 2x peak factor is an assumption and not a measurement. Real peaks such as payroll runs and month end can be higher, so revisit the 12K target once real traffic data exists. At 12K postings per second the primary must sustain at least 24K entry inserts per second.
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
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: state the double-entry invariant first. Every posting must balance, and the hourly trial balance serves as the audit backbone.</p>
          </div>

          <p>
            Walk your interviewer through the posting API as the choke point first. A banking ledger is the institution&apos;s books of record, which contrasts with the consumer-facing wallet flows in <Link prefetch={false} href="/system-design/problems/74-digital-wallet-system" className="content-internal-link">Digital Wallet System</Link> and the cross-border settlement in <Link prefetch={false} href="/system-design/problems/79-multi-currency-payment" className="content-internal-link">Multi-Currency Payment</Link>. Every financial event posts as balanced double-entry lines across a chart of accounts. Balances are derived from an append-only ledger. An hourly trial balance and a nightly recompute check it, and 7-year regulatory retention preserves it. I draw writes as a single ACID lane and reads through the running <code>account_balances</code> row, with a Redis balance cache in front for hot accounts. For distributed transaction orchestration across shards, review <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link>.
          </p>
          <p>
            The posting API is the choke point. Each request must produce a self-balanced set of entries, update the running balances atomically, and emit an audit event, all in a single ACID transaction under 50 ms at 12K postings per second.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <p>
            Reading the diagram from the top, the stateless Ledger Service fans each request out to the Transaction Posting Engine, the Balance Service, and the Statement Service. All three share the PostgreSQL primary, which holds <code>ledger_entries</code> partitioned monthly, the running <code>account_balances</code>, the <code>processed_requests</code> table with its UNIQUE idempotency key, and <code>accounts</code>. Hot merchants also have bucket rows in <code>account_balances</code>, and a small sweeper process posts the 5 second consolidation into the main row. A synchronous replica serves reads and acts as the standby, while Redis holds only disposable state such as the balance cache, the hot-account bucket map, and rate limits. Committed postings reach the <code>ledger-events</code> topic in Kafka through the transactional outbox and fan out to the notification service, ClickHouse analytics, and the reconciliation consumer group. The nightly batch tier then runs interest accrual for savings accounts, the reconciliation recompute, and the archival service that moves old partitions to S3 Glacier.
          </p>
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
              Inside that transaction, the service builds a self-balanced set of entries, updates the running balances atomically, and emits an audit event. Reads scale through the running balance row and the Redis cache in front of it, while writes scale through monthly partitions and, later, sharding by account.
            </p>
            <p>
              Unlike a consumer wallet in <Link prefetch={false} href="/system-design/problems/74-digital-wallet-system" className="content-internal-link">Digital Wallet System</Link>, where the interview centers on P2P sagas and idempotency keys, banking interviews probe whether you understand institutional bookkeeping. Every posting must balance per currency, map to the correct GL account, and leave an immutable audit trail that regulators can replay.
            </p>
            <p>Every financial event creates balanced entries. For a $500 transfer from Account A to Account B:</p>
            <ContentTable headers={["Entry", "Account", "Type", "Amount", "Transaction"]} rows={[
              { Entry: "Entry 1", Account: "A", Type: "DEBIT", Amount: "500.00", Transaction: "txn-123" },
              { Entry: "Entry 2", Account: "B", Type: "CREDIT", Amount: "500.00", Transaction: "txn-123" },
            ]} />
            <Formula>{String.raw`\mathrm{SUM} = -500 + 500 = 0\ \checkmark`}</Formula>
            <CodeBlock language="sql" code={`-- Atomic posting (PostgreSQL transaction), transfer of 500 from account A to account B
BEGIN;
  -- 1. Claim the idempotency key. A duplicate fails here, before any money moves.
  INSERT INTO processed_requests (idempotency_key, transaction_id) VALUES ('txn-uuid-123', 'txn-123');

  -- 2. Pessimistic lock on both balance rows, always in account_id order, so opposite transfers cannot deadlock.
  SELECT account_id, balance FROM account_balances
   WHERE account_id IN ('A', 'B') ORDER BY account_id FOR UPDATE;

  -- 3. Update both balances. CHECK (balance >= 0 OR allows_negative) rejects an overdraft of A
  --    and rolls the whole transaction back. RETURNING supplies balance_after for each entry.
  UPDATE account_balances SET balance = balance - 500 WHERE account_id = 'A' RETURNING balance;
  UPDATE account_balances SET balance = balance + 500 WHERE account_id = 'B' RETURNING balance;

  -- 4. Insert the balanced pair (debit 500, credit 500) and the outbox event row.
  INSERT INTO ledger_entries ... VALUES (debit), (credit);
  INSERT INTO outbox ...;
COMMIT;`} />
          </section>
          <section>
            <h3>Balance Computation: Running Balance vs Calculated</h3>
            <p>
              The ledger entries table is the source of truth, and <code>account_balances</code> is a performance cache updated in the same transaction as each posting. Summing all entries for a 10-year-old account on every balance query is O(n) and unusable at 100K reads per second, so production systems maintain a running balance per account and reconcile it nightly against a recompute from the entries. A Redis balance cache can sit in front of that row for the hottest accounts, but it is only a disposable read copy. Posting never reads it, because the balance check inside the transaction reads the locked <code>account_balances</code> row.
            </p>
            <ContentTable headers={["Approach", "Behavior"]} rows={[
              { Approach: "Approach 1: Calculated", Behavior: "Sum all entries; slow for old accounts" },
              { Approach: "Approach 2: Running balance in separate table", Behavior: "O(1), < 1ms" },
              { Approach: "Approach 3: Periodic checkpoint + delta", Behavior: "Run as the nightly batch" },
            ]} />
            <p>We use Approach 2 (running balance) for real-time reads and Approach 3 only for reconciliation.</p>
            <p>
              Approach 3 never serves a read. The nightly job recomputes every account&apos;s balance from the entries, starting from the previous night&apos;s checkpoint and adding the entries posted since, then compares the result with the running balance and alerts on any difference. That is why nightly snapshots exist in this design only as reconciliation checkpoints, while every real-time balance comes from the running row.
            </p>
          </section>
          <section>
            <h3>Immutability: How to &quot;Fix&quot; Errors</h3>
            <p>
              Regulators require an append-only audit trail with no UPDATE or DELETE operations on ledger rows, ever, so the posting database user holds INSERT-only privilege on <code>ledger_entries</code>. When an entry is wrong, the correction is itself a new posting, which is a reversal entry that negates the original followed by the correct entry. The full history remains intact for auditors to replay.
            </p>
            <p>If an entry is wrong, it cannot be updated or deleted. Post a new entry that reverses the original. For an original, wrong charge of a $50 fee instead of $5:</p>
            <ContentTable headers={["Posting", "Entry", "Account", "Direction", "Amount", "Reverses"]} rows={[
              { Posting: "Original (wrong)", Entry: "Entry 1", Account: "customer", Direction: "DEBIT", Amount: "$50", Reverses: "—" },
              { Posting: "Original (wrong)", Entry: "Entry 2", Account: "fee_rev", Direction: "CREDIT", Amount: "$50", Reverses: "—" },
              { Posting: "Reversal", Entry: "Entry 3", Account: "customer", Direction: "CREDIT", Amount: "$50", Reverses: "entry_1" },
              { Posting: "Reversal", Entry: "Entry 4", Account: "fee_rev", Direction: "DEBIT", Amount: "$50", Reverses: "entry_2" },
              { Posting: "Correct posting", Entry: "Entry 5", Account: "customer", Direction: "DEBIT", Amount: "$5", Reverses: "—" },
              { Posting: "Correct posting", Entry: "Entry 6", Account: "fee_rev", Direction: "CREDIT", Amount: "$5", Reverses: "—" },
            ]} />
          </section>
          <section>
            <h3>Chart of Accounts and Trial Balance</h3>
            <p>
              Banks organize accounts into a chart of accounts (COA): assets, liabilities, equity, revenue, expense. Each account has a type that determines its normal balance, with assets and expenses debit-normal and liabilities, equity, and revenue credit-normal. A trial balance proves the books close: for each currency, SUM(debits) = SUM(credits) across all accounts. The hourly job runs the stricter form of that check, one transaction at a time, and the per-currency trial balance is exported daily for finance close.
            </p>
            <ContentTable headers={["Account code", "Account", "Type"]} rows={[
              { "Account code": "2000", Account: "Customer deposits", Type: "liability" },
              { "Account code": "2100", Account: "Suspense: cross-shard transfers in transit", Type: "liability" },
              { "Account code": "4000", Account: "Fee revenue", Type: "revenue" },
              { "Account code": "5000", Account: "Operating expenses", Type: "expense" },
            ]} />
            <p>
              The suspense account is a liability because the bank owes the money while it is in transit. A customer debit on the source shard is balanced by a credit to the outgoing suspense account, and the destination shard later debits its incoming suspense account to credit the other customer. The <code>amount</code> column is stored unsigned and <code>entry_type</code> carries the direction, so &quot;sum of entries is zero&quot; is stored as debits equal to credits. The posting engine checks that before it opens the transaction, and the hourly job re-checks it for every transaction at once, because a per-currency total alone could hide two offsetting errors.
            </p>
            <CodeBlock language="sql" code={`-- Hourly balance check, run on a replica. Must return 0 rows.
-- It works per transaction and currency, so one posting cannot offset another.
-- All entries of a posting share one posted_at because NOW() is fixed inside a transaction,
-- so a posting is never split across the window edge.
SELECT transaction_id, currency,
       SUM(CASE WHEN entry_type = 'debit'  THEN amount ELSE 0 END) AS total_debits,
       SUM(CASE WHEN entry_type = 'credit' THEN amount ELSE 0 END) AS total_credits
FROM ledger_entries
WHERE posted_at >= NOW() - INTERVAL '1 hour'
GROUP BY transaction_id, currency
HAVING SUM(CASE WHEN entry_type = 'debit'  THEN amount ELSE -amount END) <> 0;

-- The classic trial balance is the same query without transaction_id in the GROUP BY,
-- run over all history for the daily finance export.`} />
          </section>
          <section>
            <h3>Cross-Ledger Settlement and Regulatory Close</h3>
            <p>
              Large banks run multiple internal ledgers (retail, corporate, card network). Inter-company transfers post to suspense accounts on each ledger, and a nightly settlement batch nets positions and posts clearing entries. Month-end close freezes postings to prior periods, so corrections use reversing entries dated in the current period. The audit export API returns immutable entry streams by account and date range for 7+ years.
            </p>
            <p>For a cross-ledger transfer from retail to the card network:</p>
            <ContentTable headers={["Ledger", "Debit", "Credit", "Amount"]} rows={[
              { Ledger: "Retail ledger", Debit: "customer:alice", Credit: "suspense:outgoing", Amount: "$100" },
              { Ledger: "Card ledger", Debit: "suspense:incoming", Credit: "network:settlement", Amount: "$100" },
            ]} />
            <p>Nightly settlement nets suspense balances to zero across ledgers.</p>
            <CodeBlock language="sql" code={`-- Regulatory export
SELECT * FROM ledger_entries
WHERE account_id IN (...)
  AND posted_at BETWEEN '2019-01-01' AND '2026-03-14'
ORDER BY posted_at;`} />
          </section>
          <section>
            <h3>Nightly Batch Jobs</h3>
            <p>
              Three services run nightly beside the real-time path. The reconciliation service recomputes every balance from the entries and alerts on any difference from the running balance. The interest accrual engine computes daily interest for savings accounts and posts the interest entries to the ledger as ordinary balanced postings. The archival service moves old monthly partitions to S3 Glacier, which keeps the 7-year retention affordable while the audit export API can still read the entries.
            </p>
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
              Three endpoints cover the core ledger API: atomic posting with an idempotency key, real-time balance reads served from the running <code>account_balances</code> row, and statement export for any date range. All writes require <code>Idempotency-Key</code> headers to survive client retries safely. The statement endpoint returns entries inline, and the Statement Service can also render large ranges as PDF or CSV files asynchronously through S3.
            </p>
            <CodeBlock language="http" code={`POST /api/v1/ledger/post HTTP/1.1
Idempotency-Key: txn-uuid-123
Content-Type: application/json

{
  "transaction_id": "txn-123",
  "description": "Transfer A to B",
  "entries": [
    { "account_id": "acct-A", "type": "debit", "amount": 500.00, "currency": "USD" },
    { "account_id": "acct-B", "type": "credit", "amount": 500.00, "currency": "USD" }
  ]
}

HTTP/1.1 200 OK
{ "transaction_id": "txn-123", "posted_at": "...", "status": "posted" }

GET /api/v1/accounts/{account_id}/balance HTTP/1.1

HTTP/1.1 200 OK
{ "account_id": "acct-A", "balance": 2450.00, "currency": "USD", "as_of": "..." }

GET /api/v1/accounts/{account_id}/statement?from=2026-03-01&to=2026-03-14 HTTP/1.1

HTTP/1.1 200 OK
{ "entries": [...], "opening_balance": 2950.00, "closing_balance": 2450.00 }`} />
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
            <p>
              Four tables carry the posting path. <code>ledger_entries</code> is the append-only source of truth, <code>account_balances</code> is the running balance updated in the same transaction, <code>processed_requests</code> holds the idempotency keys, and <code>outbox</code> holds the events for Kafka. The UNIQUE constraint lives on <code>processed_requests</code> rather than on the partitioned ledger table, because a unique index on a partitioned table must include the partition key. The <code>accounts</code> table (type and chart-of-accounts code) is not shown because it is not on the hot path. The two <code>account_balances</code> columns bucket_count and parent_account_id exist only for hot accounts, as explained under the trade-offs.
            </p>
            <CodeBlock language="sql" code={`CREATE TYPE entry_type AS ENUM ('debit', 'credit');

CREATE TABLE ledger_entries (
    entry_id UUID NOT NULL,
    transaction_id UUID NOT NULL,
    account_id UUID NOT NULL,
    entry_type entry_type NOT NULL,
    amount DECIMAL(18,2) NOT NULL CHECK (amount > 0),
    currency CHAR(3) NOT NULL DEFAULT 'USD',
    balance_after DECIMAL(18,2) NOT NULL,
    description TEXT,
    reverses_entry UUID,
    idempotency_key VARCHAR(64),  -- copied for audit lookups, uniqueness is enforced on processed_requests
    posted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (entry_id, posted_at)
) PARTITION BY RANGE (posted_at);

CREATE TABLE ledger_entries_2026_03 PARTITION OF ledger_entries
  FOR VALUES FROM ('2026-03-01') TO ('2026-04-01');

CREATE TABLE account_balances (
    account_id UUID PRIMARY KEY,
    balance DECIMAL(18,2) NOT NULL DEFAULT 0,
    currency CHAR(3) DEFAULT 'USD',
    allows_negative BOOLEAN NOT NULL DEFAULT FALSE,
    -- Hot accounts only. bucket_count is 0 for an ordinary account and 16 for a hot merchant.
    -- Each bucket row points back at its merchant through parent_account_id.
    bucket_count SMALLINT NOT NULL DEFAULT 0,
    parent_account_id UUID REFERENCES account_balances (account_id),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    -- Backstop for concurrent withdrawals on accounts that must stay non-negative
    CHECK (balance >= 0 OR allows_negative)
);

CREATE TABLE processed_requests (
    idempotency_key VARCHAR(64) PRIMARY KEY,  -- UNIQUE guard against double posting
    transaction_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Inserted in the posting transaction, so an event exists only if the posting committed.
CREATE TABLE outbox (
    outbox_id BIGSERIAL PRIMARY KEY,
    transaction_id UUID NOT NULL,
    event_type VARCHAR(50) NOT NULL,
    payload JSONB NOT NULL,
    published BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              Posting commits synchronously through a transactional outbox, and Kafka consumers handle everything that does not need to block the 50 ms posting SLO: customer notifications, analytics sinks, and nightly reconciliation batches. For the outbox mechanics, see <Link prefetch={false} href="/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox" className="content-internal-link">Microservices Patterns: Strangler, Saga, and Outbox</Link>, and for partition keys and consumer groups, see <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link>.
            </p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <>
          <p>
            Every row below follows from three decisions: one ACID transaction per posting, append-only entries, and derived balances that can always be rebuilt from those entries. Durability leans on synchronous replication and <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">Write-Ahead Logging (WAL)</Link>, which trades a little commit latency for zero loss of acknowledged postings, in line with the consistency choices in <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP Theorem and Consistency Models</Link>.
          </p>
          <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />
        </>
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
              <li>Differentiate from <Link prefetch={false} href="/system-design/problems/74-digital-wallet-system" className="content-internal-link">Digital Wallet System</Link>, which focuses on consumer product flows, whereas this design centers on institutional books of record: chart of accounts, trial balance, regulatory close, and cross-ledger settlement.</li>
              <li>Explain append-only ledger_entries as the immutable source of truth, with account_balances as a derived cache updated in the same transaction.</li>
              <li>Walk through idempotent posting: check the idempotency_key, insert into processed_requests, and then post the entries and update the balance atomically.</li>
              <li>Cover cross-shard transfers via saga with suspense accounts, where each shard posts a self-balanced transaction and operations reconciles if a shard fails.</li>
              <li>Mention pessimistic locking (<code>SELECT ... FOR UPDATE</code>) plus CHECK (balance &gt;= 0) for concurrent withdrawal race conditions.</li>
              <li>Discuss hot-account bucketing: spread a merchant&apos;s credits over 16 sub-accounts that commit durably with each posting, then sweep them into the main account every 5 seconds to reduce row contention without holding money outside PostgreSQL.</li>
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
            <p>Ledgers trade posting latency against audit completeness. The synchronous double-entry transaction must be atomic and complete, while notifications and analytics run asynchronously through events so they never slow a posting.</p>
            <p>
              Blockchain solves decentralized trust between untrusted parties, but a bank <em>is</em> the trusted authority and needs about 12K TPS in this design with multi-row atomic writes. DynamoDB offers only limited item transactions and has no CHECK constraints or SQL aggregation, so the balance rules would have to be repeated as condition expressions in every write path and the trial balance would move into application code. PostgreSQL gives ACID, serializable isolation, CHECK constraints, and native partitioning, providing the right foundation for a financial ledger. For the general decision framework, see <Link prefetch={false} href="/system-design/core-concepts/06-sql-vs-nosql" className="content-internal-link">SQL vs NoSQL Databases</Link>.
            </p>
            <ContentTable headers={["Technology", "Fit for this ledger"]} rows={[
              { Technology: "Blockchain", "Fit for this ledger": "Provides decentralized trust, but throughput is low on the base layer of the big public chains: roughly 7 TPS for Bitcoin and 15 to 30 TPS for Ethereum. The banking ledger doesn't need decentralized trust because the bank IS the trusted authority. PostgreSQL is the design assumption: one primary sustains about 12K postings per second." },
              { Technology: "DynamoDB", "Fit for this ledger": "Offers limited item transactions, no CHECK constraints and no SQL aggregation. Balance rules must be repeated as condition expressions on every write path, and proving the trial balance would move into application code. A financial ledger REQUIRES strong consistency and multi-row atomic writes." },
              { Technology: "PostgreSQL", "Fit for this ledger": "Provides ACID, serializable isolation, CHECK constraints and partitioning. The right tool for this job." },
            ]} />
          </section>
          <section>
            <h3>Cross-Shard Transfers</h3>
            <p>
              A single PostgreSQL transaction cannot span two shards. Cross-shard transfers use a saga with suspense accounts, where each shard posts a self-balanced transaction locally and operations reconciles suspense balances if a downstream shard fails. Suspense or clearing accounts are a standard double-entry technique for money in transit, which is what keeps each shard balanced on its own.
            </p>
            <p><strong>Problem:</strong> Account A is on Shard 3 and Account B is on Shard 11. A single PostgreSQL transaction can&apos;t span two shards. The solution is the Saga Pattern with suspense accounts.</p>
            <ContentTable headers={["Shard", "Debit", "Credit", "Amount"]} rows={[
              { Shard: "Shard 3", Debit: "customer:A", Credit: "suspense:outgoing", Amount: "$100" },
              { Shard: "Shard 11", Debit: "suspense:incoming", Credit: "customer:B", Amount: "$100" },
            ]} />
            <p>Each shard has a self-consistent, balanced transaction. &quot;Suspense&quot; accounts act as intermediate holding. If Shard 11 fails, retry with exponential backoff and alert ops after 24h.</p>
          </section>
          <section>
            <h3>Idempotent Posting: Preventing Double Charges</h3>
            <p>
              Network retries are inevitable on a payment API. An idempotency key checked before insert, backed by a UNIQUE constraint on <code>processed_requests</code>, ensures duplicate POSTs return the original result instead of posting twice. Steps 2 and 3 share one transaction, so a crash can never leave a recorded key without its entries. For the general pattern, see <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link>.
            </p>
            <FlowList items={[
              { title: "Check the idempotency key.", children: <>Run <code>SELECT transaction_id FROM processed_requests WHERE idempotency_key = ?</code>. If found, rebuild the response from that <code>transaction_id</code> and return it. Nothing is posted again.</> },
              { title: "Claim the request.", children: <>Run <code>INSERT INTO processed_requests</code>; the UNIQUE constraint prevents duplicates.</> },
              { title: "Post atomically.", children: "INSERT ledger entries and UPDATE balances in the same transaction as step 2." },
              { title: "Return the result.", children: "The stored or newly created posting result is returned to the caller." },
            ]} />
            <p>The UNIQUE constraint on <code>idempotency_key</code> is the final safety net.</p>
          </section>
          <section>
            <h3>Race Condition: Concurrent Withdrawals</h3>
            <p>
              Two simultaneous ATM withdrawals against the same account require pessimistic row locking (<code>SELECT ... FOR UPDATE</code>), plus a <code>CHECK (balance &gt;= 0)</code> constraint as a belt-and-suspenders guard. Rows that are hot by design, such as a merchant receiving on the order of 1000 payments per second, need a different fix, which the next section covers.
            </p>
            <p>Account A has a balance of $500, and two ATM withdrawals arrive simultaneously for $400 each. The solution is <code>SELECT ... FOR UPDATE</code>, a pessimistic row lock.</p>
            <FlowList items={[
              { title: "Thread 1 locks and commits.", children: "Run SELECT ... FOR UPDATE, see 500, UPDATE balance = 100, then COMMIT." },
              { title: "Thread 2 waits and rejects.", children: "It BLOCKS until thread 1 commits, then sees 100. Since 100 < 400, it issues ROLLBACK." },
            ]} />
            <p><strong>Additional safety:</strong> a <code>CHECK (balance &gt;= 0)</code> constraint. For hot accounts, such as a merchant receiving 1000 payments/sec, see the next section.</p>
          </section>
          <section>
            <h3>Hot Accounts: Bucket Sub-Accounts and a 5 Second Sweep</h3>
            <p>
              A merchant that receives 1000 payments per second turns one balance row into a queue, because every posting holds the row lock until its commit returns. At 1000 per second each transaction would get about 1 ms, which is tighter than a commit to a synchronous standby allows. The fix keeps the durable write first. The merchant is promoted to 16 bucket sub-accounts, and each payment credits one bucket inside its normal posting transaction, so the payer debit and the merchant credit commit together in PostgreSQL before the client is acknowledged. A sweep every 5 seconds then consolidates the buckets into the merchant&apos;s main account.
            </p>
            <p>Hot merchant M, receiving 1000 payments per second, is promoted to 16 bucket sub-accounts.</p>
            <h4>Payment: one ordinary ACID posting, acknowledged only after COMMIT</h4>
            <Formula>{String.raw`\mathrm{bucket} = \mathrm{hash}(\mathrm{transaction\_id}) \bmod 16`}</Formula>
            <p>Each payment DEBITs payer P $20 and CREDITs M#bucket $20. The credit takes one of 16 row locks, about 1000 / 16 = 63 postings per second each. Each bucket row is locked for about 1 ms per posting, so a bucket is busy about 6% of the time.</p>
            <h4>Sweep: every 5 seconds</h4>
            <p>The sweep is one ordinary posting with idempotency key <code>sweep:M:&lt;window&gt;</code>. It locks M and its 16 buckets in account_id order, DEBITs each bucket for its full balance (16 entries), and CREDITs M for the total (1 entry; the debits equal the credit). About 5,000 payments per sweep become one update of M&apos;s main row.</p>
            <h4>Reads</h4>
            <ContentTable headers={["Balance", "Calculation", "Freshness"]} rows={[
              { Balance: "available balance", Calculation: "M.balance", Freshness: "Up to 5 seconds behind" },
              { Balance: "total balance", Calculation: "M.balance + SUM(bucket balances)", Freshness: "Always current" },
            ]} />
            <p>The merchant can spend only the available balance, so a lagging sweep can never cause an overdraft.</p>
            <p>
              Each bucket is an ordinary account with its own locked row, <code>balance_after</code> and CHECK constraint, so every rule from the posting section still applies and each payment stays visible as its own entry on the merchant&apos;s statement. The sweep is a single transaction guarded by an idempotency key, so a crash leaves either the old state or the new one and a repeated sweep finds the buckets empty. The cost is that the merchant&apos;s available balance lags by up to 5 seconds and a read of the total balance touches 17 rows.
            </p>
            <p>
              <strong>Why not buffer the payments in Redis?</strong> A Redis batch flushed every 5 seconds would keep acknowledged money outside PostgreSQL. Redis with AOF <code>appendfsync everysec</code> can lose about one second of writes on a crash, and replication to a replica is asynchronous, so a failover can lose more. The payer debit would already be committed while the merchant credit existed only in Redis, which leaves debits without credits until a reconciliation notices. A durable log such as Kafka with replication factor 3, acks=all and min.insync.replicas=2 avoids that loss when a single broker fails, but it adds a second system to the posting path and the payer debit still needs a balancing credit inside the same transaction.
            </p>
            <p>
              <strong>What a Redis crash does here.</strong> Redis holds no ledger state in this design. A crash loses only cached balances, the bucket map and rate-limit counters, which rebuild from PostgreSQL, so there is no in-flight batch to recover. The recovery point for a hot-account payment is therefore the same as for every other posting: zero acknowledged postings are lost while commits wait for the synchronous standby. An operator who lets the primary keep committing without a standby has chosen a nonzero recovery point and should treat that as an incident. The bucket and main rows are ordinary accounts, so the hourly balance check and the nightly recompute cover them without special cases. One extra alert fires when a bucket holds a balance older than three sweep intervals (15 seconds), which means the sweeper has stalled. That is a liveness problem and the merchant&apos;s available balance falls behind, but no money is lost.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
