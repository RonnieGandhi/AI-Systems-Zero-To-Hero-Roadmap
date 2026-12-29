import Link from "@/components/link";
import { ContentTable } from "@/content/components";
import { registerCurriculumGuide } from "@/content/system-design/guide-registry";

registerCurriculumGuide({
  kind: "technologies",
  slug: "postgresql-for-authoritative-state",
  title: "PostgreSQL: Put the Invariant in the Transaction",
  summary: "Use relational constraints, conditional updates, and explicit lock ordering for authoritative state. Add indexes and projections around the access path before assuming a partitioned store is necessary.",
  order: 2,
  sections: [
    {
      type: "fit",
      title: "Start with the rules the database can enforce",
      icon: "◈",
      content: <div className="stack-md">
        <p>PostgreSQL fits when several records must change together or a constraint must hold under concurrency. A booking can check every night and update its reservation in one transaction. A wallet can conditionally move funds without allowing a negative balance. These are stronger design reasons than <code>SQL is reliable</code>.</p>
        <ContentTable headers={["Invariant", "Database mechanism", "What the application still owns"]} rows={[
          { invariant: "No duplicate normalized pair or request key", mechanism: "Unique constraint and conflict handling", application: "Return the winner or recorded result rather than blindly retrying" },
          { invariant: "Stock or balance never crosses its limit", mechanism: "UPDATE ... WHERE available >= amount, then verify affected rows", application: "Persist the command outcome and handle ambiguous completion" },
          { invariant: "No overlapping room reservation", mechanism: "GiST exclusion constraint on room and time range", application: "Book through the correct resource shard; do not lock a nonexistent row" },
          { invariant: "State and publication intent survive together", mechanism: "Transactional outbox in the same commit", application: "Relay and consumers remain at-least-once and idempotent" },
        ]} />
      </div>,
    },
    {
      type: "access",
      title: "Shape the schema and index around the query",
      icon: "◫",
      content: <div className="stack-md">
        <p>Use the primary key for identity and composite indexes for the actual predicate and ordering. A query filtering by user and reading newest events needs a different index from a global search. Inspect <code>EXPLAIN (ANALYZE, BUFFERS)</code>: rows examined, heap access, memory, and lock behavior matter more than an index appearing in the plan.</p>
        <p>Deep offset pagination rereads and discards work. Keyset pagination follows a deterministic sort key and tie-breaker. MVCC allows readers and writers to coexist, but long transactions retain old versions and cleanup debt. Database CPU, lock queues, WAL fsync, and connection pools are often more useful capacity signals than QPS alone.</p>
      </div>,
    },
    {
      type: "scale",
      title: "Scale reads without inventing write capacity",
      icon: "⇆",
      content: <div className="stack-md">
        <p>Read replicas offload stale-tolerant queries. They do not multiply primary writes, and a read-your-writes caller may need the primary or a replication-position barrier. Partition only when measured write, storage, or recovery limits remain after indexing, query repair, batching, and appropriate vertical capacity.</p>
        <p>Keep a correctness domain on one shard where possible. Cross-shard bookings and money transfers introduce distributed transaction or saga complexity. The <Link prefetch={false} href="/system-design/playbooks/safe-commands-and-exclusive-state" className="content-internal-link">safe-command playbook</Link> covers those choices; the <Link prefetch={false} href="/system-design/problems/96-hotel-booking-system" className="content-internal-link">hotel booking design</Link> shows all-night conditional confirmation.</p>
      </div>,
    },
    {
      type: "recovery",
      title: "Durability and recovery are configured, not implied",
      icon: "⛨",
      content: <div className="stack-md">
        <p>WAL records changes for crash recovery and replication. The acknowledgment policy determines which failure can lose an acknowledged write. Base backups plus WAL replay support point-in-time recovery; replicas alone faithfully copy mistakes and corruption.</p>
        <p>Use connection pools, lock timeouts, bounded retries, and idempotent commands. Retry a serialization failure after re-reading current state, not with an assumption that the original predicate still holds. If a simpler managed relational service meets the workload, operate that instead of a custom distributed store.</p>
      </div>,
    },
  ],
});
