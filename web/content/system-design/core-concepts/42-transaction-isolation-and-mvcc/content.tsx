import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1, diagram2 } from "./ascii";

export const title = "Transaction Isolation and MVCC";
export const summary = "Isolation decides which concurrency anomalies a transaction can observe, and MVCC lets readers and writers proceed without blocking each other. Pick the narrowest tool that protects the invariant, from an atomic UPDATE to row locks, version checks, or SERIALIZABLE with retries.";

const anomalies = [
  {
    name: "Dirty read",
    allowed: "Allowed only at READ UNCOMMITTED. PostgreSQL never allows it and treats READ UNCOMMITTED as READ COMMITTED.",
    timeline: `T1: BEGIN;
T1: UPDATE accounts SET balance = 0 WHERE id = 7;
T2: SELECT balance FROM accounts WHERE id = 7;     -- returns 0, T1 has not committed
T1: ROLLBACK;                                      -- balance is 500 again
T2: acted on a balance of 0 that never officially existed`,
  },
  {
    name: "Non-repeatable read",
    allowed: "Allowed at READ UNCOMMITTED and READ COMMITTED, because each statement sees the newest committed data.",
    timeline: `T1: BEGIN;
T1: SELECT balance FROM accounts WHERE id = 7;     -- 500
T2: UPDATE accounts SET balance = 300 WHERE id = 7;  COMMIT;
T1: SELECT balance FROM accounts WHERE id = 7;     -- 300, same row, same transaction, new answer`,
  },
  {
    name: "Phantom read",
    allowed: "The standard allows it up to REPEATABLE READ. PostgreSQL REPEATABLE READ prevents it. A row lock cannot protect a row that does not exist yet.",
    timeline: `T1: BEGIN;
T1: SELECT count(*) FROM bookings WHERE room_id = 12 AND night = '2026-12-24';   -- 0, looks free
T2: INSERT INTO bookings (room_id, night, guest_id) VALUES (12, '2026-12-24', 88);  COMMIT;
T1: SELECT count(*) FROM bookings WHERE room_id = 12 AND night = '2026-12-24';   -- 1, a new row matches`,
  },
  {
    name: "Lost update",
    allowed: "Happens whenever code reads a value, computes in the application, and writes it back. Possible at READ COMMITTED. PostgreSQL REPEATABLE READ fails the second writer, InnoDB REPEATABLE READ does not.",
    timeline: `items.stock = 10 for id 42
T1: SELECT stock FROM items WHERE id = 42;         -- 10
T2: SELECT stock FROM items WHERE id = 42;         -- 10
T1: UPDATE items SET stock = 9 WHERE id = 42;  COMMIT;     -- application computed 10 - 1
T2: UPDATE items SET stock = 9 WHERE id = 42;  COMMIT;     -- application computed 10 - 1
Final stock is 9 after two sales, and it should be 8`,
  },
  {
    name: "Write skew",
    allowed: "Allowed at PostgreSQL REPEATABLE READ (snapshot isolation) and at InnoDB REPEATABLE READ (snapshot reads). Only SERIALIZABLE (or an explicit lock or constraint) prevents it.",
    timeline: `Rule: at least one doctor stays on call. Alice and Bob are both on call.
T1: SELECT count(*) FROM doctors WHERE on_call;    -- 2, so Alice may leave
T2: SELECT count(*) FROM doctors WHERE on_call;    -- 2, so Bob may leave
T1: UPDATE doctors SET on_call = false WHERE name = 'Alice';  COMMIT;
T2: UPDATE doctors SET on_call = false WHERE name = 'Bob';    COMMIT;
Zero doctors on call. The writes touched different rows, so no write conflict was ever seen`,
  },
];

const tableLevels = [
  { level: "READ UNCOMMITTED", dirty: "Possible", nonRepeatable: "Possible", phantom: "Possible" },
  { level: "READ COMMITTED", dirty: "Prevented", nonRepeatable: "Possible", phantom: "Possible" },
  { level: "REPEATABLE READ", dirty: "Prevented", nonRepeatable: "Prevented", phantom: "Possible by the standard, engine dependent in practice" },
  { level: "SERIALIZABLE", dirty: "Prevented", nonRepeatable: "Prevented", phantom: "Prevented" },
];

const tableEngines = [
  { engine: "PostgreSQL READ COMMITTED (default)", phantom: "Possible", lost: "Possible", skew: "Possible" },
  { engine: "PostgreSQL REPEATABLE READ (snapshot isolation)", phantom: "Prevented", lost: "Prevented, the second writer gets a serialization failure", skew: "**Possible**" },
  { engine: "PostgreSQL SERIALIZABLE (SSI)", phantom: "Prevented", lost: "Prevented", skew: "Prevented, but a transaction may abort and must be retried" },
  { engine: "MySQL InnoDB REPEATABLE READ (default)", phantom: "Prevented for plain reads by the snapshot, and for locking reads by next-key locks", lost: "Possible with plain reads, so use a locking read or an atomic UPDATE", skew: "**Possible**" },
  { engine: "MySQL InnoDB SERIALIZABLE", phantom: "Prevented, plain reads inside a transaction take shared locks", lost: "Prevented", skew: "Prevented, with more blocking and deadlocks" },
];

const tableTradeoffs = [
  { approach: "Raise the isolation level", benefit: "Fewer anomalies to reason about, and the database enforces the rule for you", cost: "Aborts that callers must retry, tracking overhead, and lower throughput under contention" },
  { approach: "Atomic conditional UPDATE", benefit: "One statement with no lock held across round trips, correct at READ COMMITTED", cost: "Only expresses a rule on one row or a simple predicate, not a multi step decision" },
  { approach: "Pessimistic lock (`SELECT ... FOR UPDATE`)", benefit: "Correct by construction with no retry loop, ideal when conflicts are likely", cost: "Waiters queue on hot rows, hold connections, and can deadlock" },
  { approach: "Optimistic check (version column)", benefit: "No lock held while a user or service thinks, and it scales when conflicts are rare", cost: "Losers must retry or return 409, and heavy conflicts cause retry storms" },
];

const tableDecision = [
  { situation: "Prevent overselling inventory", tool: "`UPDATE ... SET stock = stock - 1 WHERE id = ? AND stock >= 1`, check rows affected, plus `CHECK (stock >= 0)`", why: "The check and the decrement are one statement, so two buyers cannot both take the last unit. Multi item orders lock rows in a fixed order, and a hot SKU moves its counter to Redis." },
  { situation: "Prevent double booking a specific seat or room night", tool: "`FOR UPDATE` on the existing inventory row, or a conditional UPDATE guarded by status, plus a UNIQUE constraint as the last barrier", why: "Pre created rows give the lock something to hold. If rows are inserted on demand, a row lock has nothing to hold, so a UNIQUE constraint, SERIALIZABLE, a lock on a parent row, or in InnoDB a gap lock must stop the phantom insert." },
  { situation: "Keep a ledger balanced", tool: "One transaction writing both entries, accounts locked in id order, `CHECK (balance >= 0)`, a unique idempotency key", why: "Atomicity keeps debit and credit together, ordered locks avoid deadlocks, and the CHECK and unique key still hold if application code has a bug." },
  { situation: "Counter increment (views, likes, quota used)", tool: "`UPDATE t SET n = n + 1`, one atomic statement", why: "The database re-reads the newest committed row once the lock frees, so no explicit lock or higher level is needed. Pair it with an event id if retries can repeat the increment." },
  { situation: "Pick any free seat or job without waiting", tool: "`FOR UPDATE SKIP LOCKED`", why: "Each worker skips rows another transaction holds, so workers spread across distinct rows instead of queueing on one." },
  { situation: "Invariant over many rows (at least one on call, a total under a cap)", tool: "SERIALIZABLE with a retry loop, or lock every row the decision read", why: "Plain snapshots allow write skew, so the conflict must be forced into a write conflict or detected by SSI." },
  { situation: "Low conflict edits with long think time (profile, document, admin form)", tool: "Optimistic version column, return 409 on mismatch", why: "No lock is held while the user thinks, and conflicts are rare enough that a retry is cheap." },
  { situation: "Long read only report", tool: "A read only REPEATABLE READ snapshot, or a replica, with a statement timeout", why: "A stable snapshot gives a consistent report, but an old snapshot pins old row versions, so keep it bounded." },
];

const tableUsage = [
  {
    system: <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">Payment Gateway</Link>,
    pattern: "`SELECT ... FOR UPDATE` on the idempotency key row, plus a version column on the payment state machine",
    rationale: "A retry and the original request serialize on the key row, so only one runs the charge. The version column guards status transitions, balance mutations use SERIALIZABLE, and dashboards stay at READ COMMITTED.",
  },
  {
    system: <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger System</Link>,
    pattern: "`FOR UPDATE` on the account row plus `CHECK (balance >= 0)`",
    rationale: "Two concurrent withdrawals queue on the account row, and the second sees the reduced balance. Hot merchant accounts spread credits over bucket sub-accounts that each commit durably and are swept into the main row every few seconds, which cuts row contention without holding money outside the database.",
  },
  {
    system: <Link prefetch={false} href="/system-design/problems/96-hotel-booking-system" className="content-internal-link">Hotel Booking System</Link>,
    pattern: "`FOR UPDATE` on the pre created room night rows for the whole stay, at READ COMMITTED",
    rationale: "Booking only updates existing rows, so phantom inserts cannot occur and SERIALIZABLE is not needed. Every night commits together or rolls back together.",
  },
  {
    system: <Link prefetch={false} href="/system-design/problems/23-ticketing-system" className="content-internal-link">Ticketing System</Link>,
    pattern: "`ORDER BY seat_id FOR UPDATE`, a version column, `SKIP LOCKED` in the hold expiry worker, Redis holds in front",
    rationale: "A fixed order avoids deadlocks on multi seat holds and `SKIP LOCKED` lets cleanup workers take different expired holds. Pure row locks exhaust connection pools in an on-sale burst, so Redis absorbs the first wave.",
  },
  {
    system: <Link prefetch={false} href="/system-design/problems/105-relational-database-postgresql" className="content-internal-link">Relational Database (PostgreSQL)</Link>,
    pattern: "MVCC tuple versions with `xmin` and `xmax`, snapshot visibility, VACUUM",
    rationale: "Readers use a snapshot and take no row locks that conflict with writers. VACUUM reclaims dead versions only after no active transaction can see them, so long transactions hold back cleanup.",
  },
  {
    system: <Link prefetch={false} href="/system-design/problems/66-inventory-management-system" className="content-internal-link">Inventory Management System</Link>,
    pattern: "`FOR UPDATE` plus `CHECK` constraints for normal stock, a Redis counter for hot SKUs",
    rationale: "Row locks are safe, but a flash sale of 1,000 units with 500K buyers piles waiters on one row. The hot path decrements in Redis and PostgreSQL is reconciled afterwards.",
  },
  {
    system: <Link prefetch={false} href="/system-design/problems/68-flash-sale-system" className="content-internal-link">Flash Sale System</Link>,
    pattern: "One atomic Redis Lua script instead of database locks",
    rationale: "A script runs without interleaving, so the stock check, decrement and per user limit are one step. It marks where database isolation stops being the answer, and orders reach PostgreSQL asynchronously.",
  },
  {
    system: <Link prefetch={false} href="/system-design/problems/22-ecommerce-platform" className="content-internal-link">Ecommerce Platform</Link>,
    pattern: "`FOR UPDATE`, an atomic conditional decrement, or Redis, chosen by contention",
    rationale: "The conditional decrement is the recommended default for standard stock. Multi item orders update rows in a deterministic product order to reduce deadlock risk, and flash sales move to Redis admission control.",
  },
];

export const content: ConceptContent = {
  slug: "42-transaction-isolation-and-mvcc",
  title,
  summary,
  order: 42,
  sections: [
    {
      type: "section-1",
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-3">Isolation is the I in ACID. It promises that each transaction behaves as if it ran alone even though thousands run at once. Real databases sell weaker, cheaper versions of that promise, so the level you choose decides which concurrency bugs your code must handle itself.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">The rules for what one transaction may observe of other transactions that run at the same time. The strongest form, serializability, means the outcome equals some one-at-a-time ordering of the transactions. MVCC (multi-version concurrency control) is the common implementation, keeping several versions of each row so readers and writers do not block each other.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Protect invariants such as stock never going negative, a seat selling once, and debits equalling credits, while many transactions run in parallel and without forcing all work into a single queue.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Inventory decrements, seat and room booking, balance transfers, counters, and any read-modify-write on rows that several requests can touch.</p>
            </div>
          </div>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Mental Model",
      icon: "🧠",
      content: (
        <div className="stack-md">
          <p className="text-sm text-muted mb-2">Think of isolation levels as a <strong>menu of anomalies you agree to tolerate</strong>. Every protection against the rest is one of three mechanisms, and good answers name the invariant first and then pick the cheapest mechanism that defends it.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📸 Snapshot (MVCC)</p>
              <p className="text-xs mt-1">Each read sees a consistent set of committed row versions, so readers never wait for writers. This gives you a stable view but does not stop two writers from acting on stale data.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔒 Lock first (pessimistic)</p>
              <p className="text-xs mt-1">Claim the row with <code>SELECT ... FOR UPDATE</code> before deciding. Competing writers queue behind you, so the decision is made on data nobody else can change.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">✅ Check at write time (optimistic)</p>
              <p className="text-xs mt-1">Work without blocking, then write only if nothing changed, using a version column or a conditional UPDATE. The loser retries or reports a conflict.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Do not say &quot;I will use SERIALIZABLE&quot; and stop. Name the invariant (stock never below zero), name the anomaly that breaks it (two transactions read stock 1 and both sell it), then pick the narrowest fix, which is usually one atomic conditional UPDATE or a row lock. State which database you assume, because defaults differ.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Why It Matters in HLD",
      icon: "🎯",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Many correctness bugs in booking, payment, and inventory designs are concurrency bugs on a few shared rows, so isolation is where those designs are won or lost. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Two requests can touch the same row, code reads a value before writing a new one, or a rule spans several rows such as a balance, a capacity, or a minimum staffing level.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Overselling, double booking, lost updates, unbalanced ledgers, and reports that mix data from before and after a transfer.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Correctness per unit of contention, reads that never block on writes, and the lowest isolation level and shortest lock time that still protects the invariant.</p>
            </div>
          </div>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Architecture & Data Flow",
      icon: "🗺️",
      content: (
        <div className="stack-md">
          <p className="text-sm">Walk a read and a write through MVCC as interview steps. <strong>Step 1 (begin):</strong> the transaction takes a snapshot that records which other transactions had committed. READ COMMITTED takes a fresh snapshot per statement, while REPEATABLE READ and SERIALIZABLE take one at the first query and keep it. <strong>Step 2 (read):</strong> return the newest row version visible to that snapshot, taking no lock that blocks writers. <strong>Step 3 (write):</strong> never overwrite what an older snapshot can still see. Create a new version and mark the old one as ended by this transaction (PostgreSQL keeps both in the table, while InnoDB updates the row and keeps the old image in undo), and a second writer on the same row waits until the first commits or aborts. <strong>Step 4 (commit):</strong> the new version becomes visible to snapshots taken afterwards, while older snapshots keep seeing the old one. <strong>Step 5 (cleanup):</strong> once no live snapshot can see an old version, vacuum or purge reclaims it.</p>
          <AsciiDiagram diagram={diagram1} />
          <p className="text-sm">A version is visible to a snapshot when the transaction that created it committed before the snapshot (or is the reader itself) and no transaction that committed before the snapshot has ended it. PostgreSQL stores this as <code>xmin</code> and <code>xmax</code> on each tuple and keeps old versions in the table, which is why <code>VACUUM</code> exists. InnoDB keeps only the newest version in the table and rebuilds older ones from undo records, and a purge process discards them when no read view needs them.</p>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Say that readers do not block writers and writers do not block readers, but writers still block writers on the same row. That last clause is what separates a prepared answer from a slogan, and the interviewer will often ask what happens to the second writer next.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Five anomalies cover almost every interview question. Each timeline uses two concurrent transactions, T1 and T2, against the same database.</p>
          {anomalies.map((a) => (
            <div key={a.name} className="p-4 rounded-xl border border-line bg-panel">
              <span className="text-sm font-bold text-accent">{a.name}</span>
              <p className="text-xs text-muted mt-1 mb-2">{a.allowed}</p>
              <CodeBlock language="text" code={a.timeline} />
            </div>
          ))}
          <h3>Isolation levels and the standard anomalies</h3>
          <p className="text-sm">The SQL standard defines the four levels by the first three anomalies only:</p>
          <ContentTable headers={["Isolation level", "Dirty read", "Non-repeatable read", "Phantom read"]} rows={tableLevels} />
          <h3>What real engines do</h3>
          <p className="text-sm">Lost update and write skew are not in the standard table, so reason about them per engine:</p>
          <ContentTable headers={["Engine and level", "Phantom read", "Lost update (read, compute, write back)", "Write skew"]} rows={tableEngines} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>PostgreSQL REPEATABLE READ is snapshot isolation.</strong> It prevents phantoms, which is stricter than the standard requires, but it still allows write skew. It also fails the second writer of a row that changed since its snapshot, so it needs a retry loop too.</li>
            <li><strong>PostgreSQL SERIALIZABLE uses serializable snapshot isolation (SSI).</strong> Transactions run on snapshots without blocking, the database tracks read and write dependencies, and it aborts one transaction with SQLSTATE 40001 (serialization failure) when it sees a pattern that no serial order could produce. The caller must retry the whole transaction, and some aborts are false alarms because detection is conservative.</li>
            <li><strong>MySQL InnoDB REPEATABLE READ uses next-key locks.</strong> Plain SELECTs read from a snapshot, while locking reads and writes that scan a range take a record lock plus a gap lock that blocks inserts into the scanned range (an equality lookup on a unique index locks only the record). An UPDATE sees the newest committed rows rather than the snapshot, so mixing plain reads and writes can still surprise you.</li>
            <li><strong>Defaults differ.</strong> PostgreSQL defaults to READ COMMITTED and MySQL InnoDB to REPEATABLE READ, so the same code can behave differently on each. Name the engine you assume.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Every option trades protection against throughput in a different way, so we state both sides before choosing:</p>
          <ContentTable headers={["Approach", "Benefit", "Cost"]} rows={tableTradeoffs} />
          <p className="text-sm mt-3"><strong>Contention decides between locks and version checks.</strong> Assume a transaction holds a hot row&apos;s lock for 5 ms including network round trips. That row completes at most 1 / 0.005 s = 200 transactions per second, however many app servers you add. A flash sale with 500,000 buyers on one SKU then needs 500,000 / 200 = 2,500 s, about 42 minutes, to drain, so the hot counter has to leave the row.</p>
          <p className="text-sm"><strong>Optimistic checks avoid the queue but not the conflict.</strong> If 100 writers read version 7 together and retry in lockstep, one wins per round, so the attempts total 100 + 99 + ... + 1 = 100 x 101 / 2 = 5,050 against 100 with a lock, about 50 attempts per writer. Jittered backoff spreads them out, but high conflict is still where version checks collapse. The rule is simple: rare conflicts favor version checks, frequent conflicts on a few rows favor an atomic conditional UPDATE or a lock, and beyond what one row can serialize you move the counter to Redis or shard it.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Lost updates, unretried aborts, bloat, and deadlocks are the failures interviewers probe, so we volunteer the mitigations:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🕳️ Lost Update from Read, Compute, Write Back</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> The application selects stock, subtracts in code, and writes the result back. Two requests both read 10 and both write 9, so a sale vanishes. It passes single-user tests and fails under concurrency, and READ COMMITTED does not stop it.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Push the arithmetic into the statement (<code>{`SET stock = stock - 1 WHERE stock >= 1`}</code>), lock the row with <code>FOR UPDATE</code> before reading, or write with a version check. Add <code>{`CHECK (stock >= 0)`}</code> so a bug fails loudly instead of overselling.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🔁 Serialization Failures Nobody Retries</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> PostgreSQL REPEATABLE READ and SERIALIZABLE abort correct transactions that conflict (SQLSTATE 40001), and deadlock victims get 40P01. A handler with no retry loop turns this into random 500 errors under load.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Retry the whole transaction, including its reads, with jittered backoff and a small attempt cap. Keep transactions short to shrink the conflict window, and make the operation idempotent so a retried request cannot apply twice.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🧹 Long Transactions Bloat Storage</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> An open snapshot must keep every old row version it could still see, including each version replaced or deleted since it began, so vacuum or purge cannot reclaim them. A report running for hours, or a connection left idle in transaction, makes tables and indexes bloat, scans slower, and lets the InnoDB undo history grow.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Set statement and idle-in-transaction timeouts, never hold a transaction open across a call to a payment provider or any slow service, run long reports on a replica, and alert on the age of the oldest open transaction.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">💀 Deadlocks</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> T1 holds a lock and wants the one T2 holds, while T2 wants T1&apos;s. Neither can proceed, so the database detects the cycle and aborts one victim. Transfers between two accounts and multi seat holds are the usual cause.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Lock rows in one global order such as ascending id, keep transactions short, and treat the deadlock error as retryable.</p>
          </div>
          <AsciiDiagram diagram={diagram2} />
        </div>
      ),
    },
    {
      type: "section-8",
      title: "8. Common HLD Usage",
      icon: "💼",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">The same few moves appear across booking, payment, and inventory designs. Read the rows as a scale of contention, from a conditional UPDATE through row locks to Redis admission control:</p>
          <ContentTable headers={["Problem", "Pattern", "Rationale"]} rows={tableUsage} />
        </div>
      ),
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Choose the tool from the invariant and the contention level, not from the name of an isolation level. The four classic interview cases are the first four rows:</p>
          <ContentTable headers={["Situation", "Right tool", "Why"]} rows={tableDecision} />
          <div className="p-4 rounded-xl border border-line bg-panel mt-3">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Raise the isolation level when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li><strong>The rule spans rows or a predicate</strong> such as a minimum on-call count or a capacity total, so write skew is possible and there is no single row to lock.</li>
              <li><strong>You can afford a retry loop</strong> and contention is moderate, so aborts stay rare.</li>
              <li><strong>A read only report needs one consistent snapshot</strong> across many queries.</li>
            </ul>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel mt-3">
            <span className="text-sm font-bold text-accent block mb-2">⏭️ Do not rely on isolation when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>A single atomic statement already enforces the rule (conditional UPDATE, UNIQUE, CHECK), so a higher level only adds aborts.</li>
              <li>The work spans services or databases, because isolation covers one database transaction and a saga gives it up.</li>
              <li>One row cannot serialize the traffic, which means the counter belongs in Redis or in sharded rows.</li>
              <li>Reads come from a lagging replica, since no isolation level fixes stale replica data.</li>
            </ul>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Expect these follow-ups: what happens to the second writer, whether REPEATABLE READ stops write skew (not in PostgreSQL and not in InnoDB), what the caller does on a serialization failure (retry the whole transaction), and what changes when one SKU takes 100 times the traffic (move the counter off the row). The classic mistakes are read-modify-write in application code, assuming a higher level removes the need for retries, and holding a transaction open across a network call.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-10",
      title: "10. Related Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Isolation covers concurrent transactions inside one database, so its neighbors are the topics that start where it ends. Once an order, a payment, and an inventory update span services, no transaction can stay open across them, and <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link> explains how sagas give up cross-service locks for availability and use compensating actions instead, with each local step still using the tools on this page. Retries after a serialization failure, a deadlock victim, or a lost response re-run the operation, so <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency &amp; Exactly-Once Effects</Link> supplies the keys and dedup records that make a retry safe. Locks and uniqueness depend on indexes, because InnoDB locks the index records it scans and a UNIQUE constraint is the last barrier against double booking. <Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">Indexing and Query Optimization</Link> covers how indexes and unique constraints work.</p>
          <p className="text-sm mb-2"><Link prefetch={false} href="/system-design/core-concepts/06-sql-vs-nosql" className="content-internal-link">SQL vs NoSQL Databases</Link> frames the storage choice, since many NoSQL stores promise atomicity per item plus conditional writes, so an invariant across rows pushes you toward a relational store or a redesign around single item conditions. <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP Theorem &amp; Consistency Models</Link> separates two ideas that interviews blur. Isolation levels describe concurrent transactions on one logical copy of the data, while linearizability and read-your-writes describe replicas and real time ordering, so a lagging replica breaks read-your-writes at any isolation level.</p>
          <p className="text-sm mb-2">On the problem side, the <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">Payment Gateway</Link> and <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger System</Link> show row locks and constraints guarding money, the <Link prefetch={false} href="/system-design/problems/96-hotel-booking-system" className="content-internal-link">Hotel Booking System</Link> and <Link prefetch={false} href="/system-design/problems/23-ticketing-system" className="content-internal-link">Ticketing System</Link> show double booking prevention with locked inventory rows, and the <Link prefetch={false} href="/system-design/problems/66-inventory-management-system" className="content-internal-link">Inventory Management System</Link>, <Link prefetch={false} href="/system-design/problems/68-flash-sale-system" className="content-internal-link">Flash Sale System</Link>, and <Link prefetch={false} href="/system-design/problems/22-ecommerce-platform" className="content-internal-link">Ecommerce Platform</Link> show where row locks stop scaling. The <Link prefetch={false} href="/system-design/problems/105-relational-database-postgresql" className="content-internal-link">Relational Database (PostgreSQL)</Link> problem goes inside the engine for tuple versions, snapshots, and VACUUM.</p>
        </div>
      ),
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>Four Ways to Protect One Row</h3>
          <p className="text-sm">These four statements cover most booking and inventory answers. <code>SKIP LOCKED</code> suits work queues and &quot;any free seat&quot; picks, but not reads that need a complete answer, because it silently skips locked rows.</p>
          <CodeBlock language="sql" code={`-- 1. Atomic conditional UPDATE: no explicit lock, safe at READ COMMITTED
UPDATE items SET stock = stock - 1 WHERE id = 42 AND stock >= 1;
-- rows affected = 1 means reserved, 0 means sold out

-- 2. Pessimistic: lock rows in a fixed order, then decide
BEGIN;
SELECT id, stock FROM items WHERE id IN (7, 42) ORDER BY id FOR UPDATE;
-- verify every stock >= 1 in application code, then:
UPDATE items SET stock = stock - 1 WHERE id IN (7, 42);
COMMIT;

-- 3. Optimistic: compare-and-set on a version column
UPDATE seats SET status = 'held', held_by = 501, version = version + 1
WHERE id = 88 AND version = 3;
-- rows affected = 0 means the row changed since it was read, so reload and retry or return 409

-- 4. Take any free row without waiting on rows other transactions hold
SELECT id FROM seats WHERE show_id = 9 AND status = 'available'
ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED;`} />

          <h3>Retry Loop for Serialization Failures and Deadlocks</h3>
          <p className="text-sm">Wrap the entire transaction, reads included, because a retry must recompute from fresh data. The sleep ceilings below are 40, 80, 160, and 320 ms for attempts 1 to 4. The two codes are PostgreSQL SQLSTATEs, and MySQL reports a deadlock as error 1213 with SQLSTATE 40001, so the same set works there.</p>
          <CodeBlock language="typescript" code={`const RETRYABLE = new Set(["40001", "40P01"]); // serialization failure, deadlock detected

async function withRetry<T>(work: (tx: Transaction) => Promise<T>, maxAttempts = 5): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.transaction("SERIALIZABLE", work); // BEGIN ... COMMIT as one retryable unit
    } catch (err) {
      if (!RETRYABLE.has(sqlState(err)) || attempt === maxAttempts) throw err;
      await sleep(Math.random() * 20 * 2 ** attempt);    // full jitter in milliseconds
    }
  }
}`} />

          <h3>Fixing Write Skew</h3>
          <p className="text-sm">Write skew has four standard fixes. First, run the transaction at SERIALIZABLE and retry aborts. Second, lock every row the decision read with <code>FOR UPDATE</code>, such as both doctor rows or a parent row like the hotel, which turns the hidden conflict into a visible write conflict. Third, materialize the conflict by creating rows ahead of time, which is why booking designs pre-create room night and seat rows, since there is then something to lock. Fourth, add a constraint the database enforces, such as a UNIQUE key on room and night, or in PostgreSQL an exclusion constraint for overlapping ranges. The constraint is the strongest option because it does not depend on every code path remembering to lock.</p>

          <h3>Garbage Collection in Practice</h3>
          <p className="text-sm">Routine VACUUM in PostgreSQL makes dead tuple space reusable inside the table but normally does not shrink the file, while VACUUM FULL rewrites the table and returns space at the cost of heavy locking. Autovacuum runs in the background, and it can only remove versions that no open snapshot could still see. Watch the age of the oldest open transaction and the dead tuple ratio, and treat a stuck old transaction as a production incident. See <Link prefetch={false} href="/system-design/problems/105-relational-database-postgresql" className="content-internal-link">Relational Database (PostgreSQL)</Link> for tuple headers, visibility flags, and transaction ID wraparound.</p>
        </div>
      ),
    },
  ],
};
