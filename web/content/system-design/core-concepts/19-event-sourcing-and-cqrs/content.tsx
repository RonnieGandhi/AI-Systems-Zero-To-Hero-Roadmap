import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "Event Sourcing & CQRS";
export const summary = "An event-sourced log is the authoritative sequence of state transitions; CQRS gives commands and queries different models. Correct designs serialize appends, make projections replay-safe, and expose their freshness instead of implying synchronous consistency.";

export const content: ConceptContent = {
  slug: "19-event-sourcing-and-cqrs",
  title,
  summary,
  order: 19,
  sections: [
    {
      type: "section-1",
      title: "1. Keep the decision record separate from the query model",
      icon: "🧾",
      content: (
        <div className="stack-md">
          <p>A CRUD row answers “what is the order now?” An event-sourced stream answers “which accepted transitions produced this order?” <code>OrderCreated</code>, <code>PaymentAuthorized</code>, and <code>OrderCancelled</code> are facts. <code>CancelOrder</code> is a command that may be rejected; it is not a fact merely because a client requested it.</p>
          <p>Event sourcing makes those facts authoritative. Current state is a fold over one stream, not another database updated independently. CQRS is a separate choice: command code can enforce invariants with an aggregate while query code serves a document, relational row, search index, or cache. You can use CQRS over ordinary PostgreSQL rows, or event-source a system with one modest read model.</p>
          <ContentTable headers={["Design", "Authoritative state", "Derived views", "When it earns its complexity"]} rows={[
            { Design: "Current rows + synchronous reads", state: "Mutable transactional rows", views: "Same schema or SQL views", when: "One query shape; simple CRUD" },
            { Design: "Current rows + outbox/CDC + CQRS", state: "Mutable transactional rows", views: "Asynchronous projections", when: "Different read shapes; history can remain ordinary audit data" },
            { Design: "Event sourcing", state: "Ordered facts per aggregate stream", views: "Folds, snapshots, and optional projections", when: "Replay, transition history, and temporal reconstruction are product requirements" },
            { Design: "Event sourcing + CQRS", state: "Ordered facts", views: "Independently scaled, query-specific models", when: "Both previous requirements are real" },
          ]} />
          <p>Do not justify full event sourcing with “reads outnumber writes.” A read replica, cache, or CQRS projection usually solves that without making every business state transition replayable forever.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. The append is a serialized compare-and-swap",
      icon: "🔐",
      content: (
        <div className="stack-md">
          <p>Two handlers can both reconstruct order 17 at version 4 and both decide cancellation is valid. Without a concurrency check, they append incompatible versions of history. Assign a monotonically increasing <code>stream_version</code> and require the next append to specify the version the handler read. Relational event stores enforce this with a unique key; dedicated event stores expose an expected-revision check.</p>
          <CodeBlock language="sql" code={`-- One transaction: expected version, fact, and publication intent.
INSERT INTO events (stream_id, stream_version, event_id, type, schema_version, payload)
VALUES ('order-17', 5, 'evt-91', 'OrderCancelled', 2, '{"reason":"customer"}');
-- UNIQUE(stream_id, stream_version) rejects a stale writer.

INSERT INTO outbox (event_id, destination) VALUES ('evt-91', 'order-facts');
COMMIT;
-- On a version conflict, reload the stream and revalidate the command; do not blindly retry.`} />
          <FlowList items={[
            { title: "Rebuild one aggregate.", children: "Load its latest validated snapshot, then fold later events in stream-version order. Other aggregates need no global order." },
            { title: "Validate the command.", children: "Check business invariants and idempotency against that state. A rejected cancellation creates no cancellation fact." },
            { title: "Append atomically.", children: "Commit the event at the expected next version, with the outbox record when asynchronous consumers need it." },
            { title: "Return a useful position.", children: "Acknowledge the committed version/event ID. A client retry must reuse its command identity rather than create a second business operation." },
          ]} />
          <p>Kafka can retain and distribute the resulting facts, but a normal keyed topic does not provide per-aggregate expected-version validation. Keep that invariant in an event store or transactional database. Include event identity, aggregate identity, stream version, schema version, occurrence time, and enough payload to interpret the fact without consulting mutable current state.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. A projection is a replayable consumer, not a second write",
      icon: "🔀",
      content: (
        <div className="stack-md">
          <p>Publishing to a broker after the event-store commit leaves a crash gap. Publishing before it exposes a fact that might roll back. The transactional outbox closes that gap; a relay publishes later, and consumers tolerate duplicates. CDC can instead tail the database&apos;s <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">WAL</Link> to capture committed outbox rows or changes.</p>
          <ContentTable headers={["Projection", "Apply rule", "Query it serves"]} rows={[
            { Projection: "PostgreSQL order detail", rule: "Upsert full state or apply a delta only when incoming stream_version = applied + 1; commit progress with the row", query: "Point lookup and relational filters" },
            { Projection: "Elasticsearch order search", rule: "Index with event identity and source version; never let an older retry overwrite newer state", query: "Full-text and faceted retrieval" },
            { Projection: "Redis current order", rule: "Store state plus version and compare versions; eviction must be recoverable by replay", query: "Hot, low-latency reads" },
            { Projection: "Analytical fact table", rule: "Deduplicate by event_id and retain occurrence time", query: "Historical aggregation without folding current state" },
          ]} />
          <p>Commit a relational projection update and its consumer position in one local transaction when possible. Otherwise replay is inevitable after a crash between the two writes. Stable event IDs, conditional versions, or deterministic full-state replacement make that replay safe. A Kafka offset commit alone cannot make an external search write or email exactly once.</p>
          <p>Expose <code>applied_stream_version</code> or source position with the view. A command response can carry the required version so a read-your-write endpoint waits briefly, serves the command result, or reads the authoritative fold. Routing every query to the write model would remove much of CQRS&apos;s benefit; pretending all projections are current hides the actual contract.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Bound replay and version history deliberately",
      icon: "📸",
      content: (
        <div className="stack-md">
          <p>An aggregate snapshot is a checkpoint at stream version <code>k</code>. Recovery folds only the tail. A brand-new read model may need every stream, so its snapshot strategy does not eliminate the initial historical scan. Build a new projection generation, track its source position, validate counts and samples, then switch an alias or metadata pointer; do not mutate a serving schema halfway through replay.</p>
          <FormulaList items={[
            { label: "Aggregate recovery work", formula: String.raw`W\approx C_{snapshot}+(v_{current}-v_{snapshot})\,C_{event}` },
            { label: "Projection freshness at source version v", formula: String.raw`L_{versions}=v_{source}-v_{applied}` },
          ]} />
          <p>Snapshot cadence follows recovery time and event cost, not an arbitrary “every 100 events” rule. Make snapshot writes race-safe: a snapshot built at version <code>k</code> must not overwrite a newer one. It is an optimization; the events through <code>k</code> remain necessary until an explicit, verified archive/retention policy says otherwise.</p>
          <p>Historical payloads cannot be edited to fix a schema. Use versioned readers or <strong>upcasting</strong> to translate an old payload while replaying, and test old production fixtures. Avoid nondeterministic folds based on the current clock or a changing external API. Encryption-key erasure, redaction derivatives, and retention boundaries need explicit design: append-only does not exempt personal data from deletion obligations.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Where this fits in the catalog",
      icon: "🧭",
      content: (
        <div className="stack-md">
          <p>The <Link prefetch={false} href="/system-design/problems/34-event-sourcing-system" className="content-internal-link">Event Sourcing System</Link> design uses the unique <code>(stream_id, stream_version)</code> constraint as its write boundary. That constraint, not the append-only wording, prevents lost concurrent transitions. Its snapshots shorten aggregate reloads, while independent projections can rebuild at different speeds.</p>
          <p>A <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger</Link> also needs immutable entries, but its preferred hot path can post entries and update balance rows in one ACID PostgreSQL transaction. Reconciliation recomputes derived balances. That is not automatically full event sourcing: a transfer involves atomic invariants across accounts, and “reload two event streams then append somewhere” does not provide the same transaction boundary.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/102-cdc-pipeline" className="content-internal-link">CDC Pipeline</Link> demonstrates CQRS without adopting event sourcing: authoritative rows remain authoritative, while committed changes feed derived views. Choose this branch when replaying current-state changes is enough and business transition history is not the primary storage model.</p>
          <p>Follow the durable handoff, deduplication, and projection barrier in <Link prefetch={false} href="/system-design/playbooks/ordered-facts-and-derived-views" className="content-internal-link">Preserve the Facts, Rebuild the Views</Link>. The relevant technology responsibilities are <Link prefetch={false} href="/system-design/technologies/postgresql-for-authoritative-state" className="content-internal-link">PostgreSQL for authoritative appends</Link>, <Link prefetch={false} href="/system-design/technologies/kafka-as-replayable-log" className="content-internal-link">Kafka for retained distribution</Link>, and <Link prefetch={false} href="/system-design/technologies/elasticsearch-for-retrieval" className="content-internal-link">Elasticsearch as a replaceable retrieval projection</Link>. Retention is part of correctness: compacting every event away under an aggregate key destroys the history event sourcing promised.</p>
        </div>
      ),
    },
  ],
};
