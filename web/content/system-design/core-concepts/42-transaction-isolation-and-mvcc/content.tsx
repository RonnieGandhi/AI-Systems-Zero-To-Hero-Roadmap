import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList } from "@/content/components";
import Link from "@/components/link";

export const title = "Transaction Isolation and MVCC";
export const summary = "MVCC gives transactions consistent row-version snapshots without blocking readers and writers, but it does not prevent every concurrent invariant violation. Protect each invariant with the narrowest suitable atomic statement, lock, version check, constraint, or serializable transaction and retry retryable aborts.";

const tableAnomalies = [
  { anomaly: "Dirty read", mechanism: "A transaction observes another transaction's uncommitted value, which later rolls back", example: "T1 sets balance=0; T2 reads 0 and acts; T1 rolls back to 500", status: "READ UNCOMMITTED permits it in the standard; PostgreSQL never permits dirty reads and treats READ UNCOMMITTED as READ COMMITTED." },
  { anomaly: "Non-repeatable read", mechanism: "The same row returns different committed values within one transaction", example: "T1 reads 500; T2 commits 300; T1 reads 300", status: "Allowed at READ COMMITTED because each statement takes a new snapshot; a stable REPEATABLE READ snapshot prevents it." },
  { anomaly: "Phantom", mechanism: "Re-executing a predicate returns newly inserted/deleted matching rows", example: "T1 sees zero bookings for room/night; T2 inserts one and commits; T1 sees one", status: "The standard permits phantoms at REPEATABLE READ; PostgreSQL snapshots and InnoDB next-key locking have stronger engine-specific behavior." },
  { anomaly: "Lost update", mechanism: "Two transactions read the same value, compute independently, and overwrite each other", example: "Both read stock=10 and write 9 after two sales; correct final stock is 8", status: "Possible with application read-modify-write at READ COMMITTED. PostgreSQL REPEATABLE READ aborts a conflicting second writer; do not generalize that to every engine." },
  { anomaly: "Write skew", mechanism: "Transactions read an overlapping predicate, then update different rows and jointly violate a cross-row rule", example: "Both doctors see two on call and independently remove themselves; zero remain", status: "Snapshot isolation, including PostgreSQL REPEATABLE READ, allows it. SERIALIZABLE or explicit conflict materialization/locking is required." },
];

const tableLevels = [
  { level: "READ UNCOMMITTED", dirty: "Possible by the standard", nonRepeatable: "Possible", phantom: "Possible" },
  { level: "READ COMMITTED", dirty: "Prevented", nonRepeatable: "Possible", phantom: "Possible" },
  { level: "REPEATABLE READ", dirty: "Prevented", nonRepeatable: "Prevented", phantom: "Possible by the standard; implementation dependent" },
  { level: "SERIALIZABLE", dirty: "Prevented", nonRepeatable: "Prevented", phantom: "Prevented" },
];

const tableEngines = [
  { engine: "PostgreSQL READ COMMITTED (default)", snapshot: "New snapshot per statement", conflict: "Lost update and write skew are possible in application read/decide/write flows", response: "Use an atomic conditional statement, row lock, or version check for the invariant." },
  { engine: "PostgreSQL REPEATABLE READ", snapshot: "One transaction snapshot; snapshot isolation prevents non-repeatable reads and phantoms", conflict: "Second writer of a row changed since the snapshot gets a serialization failure; write skew remains possible", response: "Retry SQLSTATE 40001; use SERIALIZABLE or explicit locking for cross-row rules." },
  { engine: "PostgreSQL SERIALIZABLE (SSI)", snapshot: "Snapshot execution plus dangerous-dependency tracking", conflict: "A transaction may abort even though it did not simply overwrite the same row; conservative false positives are possible", response: "Retry the entire transaction, reads included; keep contention and transaction duration bounded." },
  { engine: "MySQL InnoDB REPEATABLE READ (default)", snapshot: "Consistent plain reads; locking reads/writes see current records", conflict: "Plain-read lost update and write skew remain possible; next-key locks guard scanned ranges", response: "Use atomic UPDATE/locking reads. Unique equality lookups and nonunique range scans have different gap-lock behavior." },
  { engine: "MySQL InnoDB SERIALIZABLE", snapshot: "Plain transactional reads become locking reads", conflict: "Stronger serialization with more blocking and deadlock potential", response: "Retry deadlock victims and keep lock order consistent." },
];

const tableTools = [
  { invariant: "Stock never below zero", tool: "UPDATE items SET stock=stock-1 WHERE id=? AND stock>=1; require one affected row; add CHECK(stock>=0)", why: "Check and decrement execute against the current locked row in one statement; no application stale write-back." },
  { invariant: "A specific seat/room night sells once", tool: "Lock a pre-created inventory row FOR UPDATE or conditionally update its status; back it with UNIQUE", why: "A row lock cannot protect a row that does not exist. On-demand inserts need a parent lock, constraint, predicate/gap protection, or SERIALIZABLE." },
  { invariant: "Debit and credit stay balanced", tool: "One transaction, accounts locked in ascending ID order, CHECK(balance>=0), unique idempotency key", why: "Atomicity keeps entries together; deterministic lock order reduces deadlocks; constraints survive buggy paths." },
  { invariant: "A counter increments exactly per accepted event", tool: "Atomic UPDATE ... SET n=n+1 plus unique event/idempotency key where retries exist", why: "The statement avoids stale application arithmetic; uniqueness prevents replay applying twice." },
  { invariant: "Workers claim distinct available jobs/seats", tool: "SELECT ... FOR UPDATE SKIP LOCKED", why: "Workers bypass rows held by others. It is unsuitable when the query must return a complete set." },
  { invariant: "At least one doctor remains on call", tool: "SERIALIZABLE with retry, or lock every row/parent involved in the decision", why: "Different-row updates do not conflict under plain snapshot isolation; the read/write dependency must be detected or materialized." },
  { invariant: "Rarely conflicting document/profile edits", tool: "UPDATE ... SET version=version+1 WHERE id=? AND version=?; return 409 or reload on zero rows", why: "No database lock is held across user think time; losers explicitly resolve the conflict." },
  { invariant: "A long report uses one consistent view", tool: "Bounded read-only REPEATABLE READ snapshot, often on a replica", why: "The report is coherent, but its old snapshot pins row versions and must not run indefinitely." },
];

const tableApplications = [
  { design: <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">Payment Gateway</Link>, choice: "Lock the idempotency-key row and version payment-state transitions", reason: "Retries serialize around one charge attempt; no transaction remains open across the PSP call." },
  { design: <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger</Link>, choice: "Ordered account locks and CHECK constraints; bucket hot merchant credits without moving authority outside the database", reason: "Contended withdrawals serialize correctly, while hot counters are partitioned to increase throughput." },
  { design: <Link prefetch={false} href="/system-design/problems/96-hotel-booking-system" className="content-internal-link">Hotel Booking</Link>, choice: "Lock pre-created room-night rows for the whole stay at READ COMMITTED", reason: "Booking updates existing rows, so no phantom insert is needed and every night commits atomically." },
  { design: <Link prefetch={false} href="/system-design/problems/23-ticketing-system" className="content-internal-link">Ticketing</Link>, choice: "Fixed-order seat locks, versions, SKIP LOCKED expiry workers, Redis admission ahead of the database", reason: "Locks preserve correctness; connection pools cannot absorb an entire on-sale crowd." },
  { design: <Link prefetch={false} href="/system-design/problems/66-inventory-management-system" className="content-internal-link">Inventory Management</Link>, choice: "Conditional updates/row locks for normal stock, Redis for extremely hot SKUs", reason: "The protection mechanism changes as single-row serialization becomes the bottleneck." },
  { design: <Link prefetch={false} href="/system-design/problems/68-flash-sale-system" className="content-internal-link">Flash Sale</Link>, choice: "Atomic Redis Lua admission, then asynchronous durable order processing", reason: "One script checks stock/decrements/limits without interleaving; this is a different authority boundary from PostgreSQL." },
  { design: <Link prefetch={false} href="/system-design/problems/22-ecommerce-platform" className="content-internal-link">Ecommerce Platform</Link>, choice: "Conditional decrement by default, deterministic multi-item ordering, specialized hot-sale admission", reason: "The simplest correct statement wins until contention proves otherwise." },
  { design: <Link prefetch={false} href="/system-design/problems/105-relational-database-postgresql" className="content-internal-link">PostgreSQL Internals</Link>, choice: "Tuple xmin/xmax visibility and VACUUM", reason: "MVCC storage reclamation depends on the oldest snapshot that can still need a version." },
];

export const content: ConceptContent = {
  slug: "42-transaction-isolation-and-mvcc",
  title,
  summary,
  order: 42,
  sections: [
    {
      type: "section-1",
      title: "1. State the invariant before the isolation level",
      icon: "🧾",
      content: (
        <div className="stack-md">
          <p>“Use SERIALIZABLE” is not a design until you name what can go wrong. The useful sequence is: state the invariant, construct two interleaved transactions that violate it, then choose the cheapest mechanism that prevents that interleaving.</p>
          <p>For stock, the invariant is <code>stock ≥ 0</code>. The bad interleaving is two buyers both reading stock=1 and both deciding a sale is legal. One conditional UPDATE protects it without raising every query on the database to SERIALIZABLE. For “at least one doctor on call,” updates affect different rows, so that same row-level tool cannot prevent write skew.</p>
          <CodeBlock language="sql" code={`-- Narrow, atomic protection for one-row inventory
UPDATE items
SET stock = stock - 1
WHERE id = 42 AND stock >= 1;
-- 1 affected row: reserved. 0: missing or sold out.

-- Database-enforced last barrier, even if another code path is buggy
ALTER TABLE items ADD CONSTRAINT stock_nonnegative CHECK (stock >= 0);`} />
          <p>Serializability means the committed outcome is equivalent to some one-at-a-time execution, not that transactions physically run one at a time. Weaker levels allow specific anomalies in exchange for concurrency. Engine behavior matters more than memorizing the standard table.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. MVCC shares snapshots, not write ownership",
      icon: "📸",
      content: (
        <div className="stack-md">
          <p>Multi-version concurrency control retains row versions so readers can use a snapshot while writers create newer versions. Readers do not block writers and writers do not block readers for ordinary snapshot reads. <strong>Writers still conflict with writers of the same row.</strong></p>
          <FlowList items={[
            { title: "Take a snapshot.", children: "READ COMMITTED takes one per statement; REPEATABLE READ/SERIALIZABLE retain one for the transaction's consistent reads." },
            { title: "Read visible versions.", children: "Return the newest version committed before the snapshot, including the transaction's own changes under its visibility rules." },
            { title: "Create a new version.", children: "A writer marks the old version ended and creates its successor. Another writer of that row waits or later receives a conflict, depending on engine/level." },
            { title: "Commit.", children: "Later snapshots can see the new version; older snapshots continue seeing the version visible to them." },
            { title: "Reclaim.", children: "VACUUM/purge removes obsolete versions only after no active snapshot or other retention requirement can need them." },
          ]} />
          <p>PostgreSQL stores tuple <code>xmin</code> and <code>xmax</code> and keeps versions in table storage, making VACUUM necessary. InnoDB updates the current row and reconstructs older versions from undo records until purge can discard them. The storage differs; the snapshot principle is shared.</p>
          <p>Locking reads such as <code>SELECT ... FOR UPDATE</code> deliberately leave the nonblocking snapshot path. They read current data and claim the row so application decisions cannot race another lock holder.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Five anomalies describe five different races",
      icon: "⚡",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Anomaly", "Interleaving", "Concrete example", "Where it can occur"]} rows={tableAnomalies} />
          <p>The SQL standard defines its four levels using dirty reads, non-repeatable reads, and phantoms. Lost update and write skew still require separate reasoning.</p>
          <ContentTable headers={["Level", "Dirty read", "Non-repeatable read", "Phantom"]} rows={tableLevels} />
          <p>Write skew is the most important missing row. Two doctors read <code>count(on_call)=2</code>, then Alice and Bob update their own different rows. No same-row write conflict occurs, yet both commits leave zero doctors on call. A snapshot alone did not protect the predicate on which both decisions depended.</p>
          <p>Phantoms also explain why “lock the booking row” is incomplete when availability is represented by the <em>absence</em> of a row. There is nothing to lock. Pre-create inventory, lock a parent row, enforce uniqueness/exclusion constraints, use appropriate range locking, or use SERIALIZABLE.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. PostgreSQL and InnoDB do not make identical promises",
      icon: "🛢️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Engine/level", "Read behavior", "Conflict behavior", "Application response"]} rows={tableEngines} />
          <p>PostgreSQL SSI tracks read/write dependencies and aborts a transaction when the detected pattern could violate serial equivalence. This is not a lock on every row read, and it does not eliminate retries. SQLSTATE <code>40001</code> denotes serialization failure; <code>40P01</code> denotes deadlock detected. MySQL deadlock error 1213 also uses SQLSTATE 40001.</p>
          <p>InnoDB next-key locks combine a record lock with a gap lock for qualifying range scans, preventing inserts into the protected gap. An equality lookup on a unique index can lock only the matching record. An UPDATE operates on current records rather than treating the plain-read snapshot as current truth. Mixing consistent reads and writes without understanding that distinction produces subtle bugs.</p>
          <p>Always name the database and isolation level in a design. Defaults differ—PostgreSQL READ COMMITTED versus InnoDB REPEATABLE READ—and identical application code can have different races.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Four SQL shapes cover most row-level decisions",
      icon: "🔒",
      content: (
        <div className="stack-md">
          <CodeBlock language="sql" code={`-- 1. Atomic conditional update: preferred for one-row stock/quota
UPDATE items SET stock = stock - 1 WHERE id = 42 AND stock >= 1;

-- 2. Pessimistic decision: lock in one global order, then verify and update
BEGIN;
SELECT id, stock FROM items WHERE id IN (7, 42) ORDER BY id FOR UPDATE;
-- verify all rows, then UPDATE; COMMIT

-- 3. Optimistic compare-and-set for rare conflicts and long think time
UPDATE seats
SET status = 'held', held_by = 501, version = version + 1
WHERE id = 88 AND version = 3;
-- 0 rows: reload and retry, or return HTTP 409

-- 4. Claim any available row without waiting behind other workers
SELECT id FROM seats
WHERE show_id = 9 AND status = 'available'
ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED;`} />
          <p>Choose locks when conflicts are likely and waiters can be bounded. Choose optimistic versions when conflicts are rare and the loser can re-read or report a conflict. Choose an atomic statement when it expresses the entire rule; it avoids holding a transaction open across application round trips.</p>
          <p>All three explicit-lock/version patterns still need short transactions, deterministic ordering for multi-row operations, and an idempotent request contract. <code>SKIP LOCKED</code> is for competing consumers, not ordinary reads: its result intentionally omits locked rows.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Retry the whole transaction, not only the failed statement",
      icon: "🔁",
      content: (
        <div className="stack-md">
          <p>A serialization failure or deadlock invalidates the transaction attempt. Re-executing only the final UPDATE can reuse values read from an obsolete snapshot and recreate the original bug. Retry from BEGIN, re-read the inputs, recompute the decision, and cap attempts with jitter.</p>
          <CodeBlock language="typescript" code={`const RETRYABLE = new Set(["40001", "40P01"]);

async function withRetry<T>(work: (tx: Transaction) => Promise<T>, max = 5): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.transaction("SERIALIZABLE", work);
    } catch (err) {
      if (!RETRYABLE.has(sqlState(err)) || attempt === max) throw err;
      await sleep(Math.random() * 20 * 2 ** attempt);
    }
  }
}`} />
          <p>Contention determines whether this is reasonable. If 100 writers read version 7 and retry in lockstep, one succeeds per round: <code>100 + 99 + ... + 1 = 5,050</code> attempts for 100 updates, about 50 attempts/writer. Jitter reduces synchronization but not fundamental conflict. High contention favors atomic conditional updates or locks; extreme contention requires a different data layout.</p>
          <p>A lost response is different from a known abort: the original transaction might have committed. An idempotency key lets the retry discover or safely reproduce the intended effect instead of charging or decrementing twice.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Hot rows and old snapshots set operational limits",
      icon: "🌡️",
      content: (
        <div className="stack-md">
          <p>If a transaction holds a row lock for 5 ms including round trips, that row can serialize at most <code>1 / 0.005 = 200</code> such transactions/s. Processing 500,000 buyers for one SKU would take at least 2,500 seconds, about 42 minutes, regardless of application-server count. Move admission to an atomic in-memory authority, shard counters with a reconciliation contract, or redesign allocation; adding replicas for writes does not remove the single-row serialization point.</p>
          <ContentTable headers={["Failure", "Mechanism", "Mitigation"]} rows={[
            { failure: "Storage bloat", mechanism: "An old snapshot pins every tuple/undo version it might still see; VACUUM/purge cannot reclaim them", mitigation: "Bound statements and idle-in-transaction time, alert on oldest transaction, move long reports to a replica." },
            { failure: "Deadlock", mechanism: "Transactions acquire rows in incompatible orders and form a wait cycle", mitigation: "Use one global lock order, shorten transactions, retry the database-selected victim." },
            { failure: "Connection-pool exhaustion", mechanism: "Hot-row waiters each occupy an application connection and database session", mitigation: "Bound admission before the database, cap lock waits, move extreme hot counters off the single row." },
            { failure: "Long distributed transaction", mechanism: "A database transaction stays open during a payment/provider/network call", mitigation: "Commit local state, use a durable workflow/saga, and reconcile the external attempt by idempotency key." },
          ]} />
          <p>Routine PostgreSQL VACUUM makes dead space reusable but normally does not shrink the table file; VACUUM FULL rewrites with much heavier locking. Treat a stuck hours-old transaction as a production incident, not merely a maintenance inconvenience.</p>
        </div>
      ),
    },
    {
      type: "section-8",
      title: "8. Match the protection to the invariant and contention",
      icon: "🧭",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Invariant/workload", "Protection", "Why it fits"]} rows={tableTools} />
          <ContentTable headers={["Applied design", "Chosen mechanism", "Reason"]} rows={tableApplications} />
          <p>The <Link prefetch={false} href="/system-design/playbooks/safe-commands-and-exclusive-state" className="content-internal-link">safe commands and exclusive state playbook</Link> composes these local guarantees with retry-safe APIs. <Link prefetch={false} href="/system-design/technologies/postgresql-for-authoritative-state" className="content-internal-link">PostgreSQL</Link> can atomically commit row changes, constraints, WAL, and an outbox record; it cannot hold that transaction across an external payment call.</p>
          <p>Once work spans services, <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">distributed transactions and sagas</Link> replace one isolation boundary with local transactions and compensation. <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency</Link> makes retries safe. Finally, isolation is not replica consistency: even SERIALIZABLE cannot make a lagging read replica satisfy read-your-writes.</p>
        </div>
      ),
    },
  ],
};
