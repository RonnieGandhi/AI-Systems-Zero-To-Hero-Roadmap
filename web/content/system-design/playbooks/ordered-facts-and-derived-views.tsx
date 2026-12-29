import Link from "@/components/link";
import { ContentTable, FlowList } from "@/content/components";
import { registerCurriculumGuide } from "@/content/system-design/guide-registry";

registerCurriculumGuide({
  kind: "playbooks",
  slug: "ordered-facts-and-derived-views",
  title: "Preserve the Facts, Rebuild the Views",
  summary: "Use a durable event or outbox to connect an authoritative change to projections. Define replay, deduplication, and the point at which a view is considered caught up.",
  order: 3,
  sections: [
    {
      type: "handoff",
      title: "Make the handoff durable before making it asynchronous",
      icon: "◈",
      content: <div className="stack-md">
        <p>A database commit followed by a best-effort queue publish has a gap: the service can die between them. A transactional outbox closes that gap by storing the change and publication intent together. Change data capture can provide the same boundary when the database log already records the authoritative commit.</p>
        <p>The broker accepting an event is another milestone, not proof that every projection applied it. Keep separate positions for the authoritative write, broker acceptance, projection update, and user-visible completion. This makes a delay observable instead of turning it into an unexplained lost update.</p>
      </div>,
    },
    {
      type: "projection",
      title: "Treat a projection as a recoverable program",
      icon: "🔀",
      content: <div className="stack-md">
        <FlowList items={[
          { title: "Consume an identified fact.", children: "Carry the aggregate, event ID, schema version, occurrence time, and any sequence or fencing metadata the projection needs." },
          { title: "Apply the derived change.", children: "Write the read model with an idempotent key or compare the incoming version with the last applied version." },
          { title: "Record the progress barrier.", children: "Commit the derived update and offset/checkpoint atomically where possible, or make replay safe when they are separate." },
          { title: "Expose freshness.", children: "Report the applied event time or source position. A fast API reading an old projection is still stale." },
          { title: "Rebuild deliberately.", children: "Deploy a compatible projection, replay retained facts, validate the result, and switch readers without mixing incompatible versions." },
        ]} />
        <p>A log can replay facts, but it cannot repair a nondeterministic or wrong projection by itself. Version event schemas and derived logic. A view that merges two sources needs ordering rules for late and out-of-order updates, not just a consumer group.</p>
      </div>,
    },
    {
      type: "ordering",
      title: "Order only where order changes the answer",
      icon: "⇌",
      content: <div className="stack-md">
        <ContentTable headers={["State transition", "Required boundary", "Scaling lever"]} rows={[
          { transition: "Reserve then confirm one seat", boundary: "Per-item ordered state transition and durable owner", scale: "Partition by item; do not reorder that item's commands" },
          { transition: "Apply a ledger debit and credit", boundary: "One atomic ledger transaction or ordered saga with explicit pending state", scale: "Keep affected entries colocated; reconcile external effects separately" },
          { transition: "Increment a counter", boundary: "Duplicates must not change the result", scale: "Salt hot keys, sum partials later, and deduplicate by event identity" },
          { transition: "Update a search document", boundary: "An older source version must not overwrite a newer one", scale: "Partition by entity and compare source versions at the sink" },
          { transition: "Aggregate an event-time window", boundary: "Late events, watermarks, and correction policy", scale: "Keyed state and checkpoints; emit corrections or recompute as required" },
        ]} />
      </div>,
    },
    {
      type: "applications",
      title: "Keep external effects outside the imaginary atomic event",
      icon: "⛨",
      content: <div className="stack-md">
        <p>Projecting a row into Elasticsearch is not the same problem as charging a card. The search projection can replay and replace a document by entity version. The provider call needs a stable command ID, recorded attempt, and reconciliation when its outcome is unknown. Exactly-once state inside a stream processor does not make either external effect exactly once.</p>
        <p>The <Link prefetch={false} href="/system-design/problems/102-cdc-pipeline" className="content-internal-link">CDC pipeline</Link> makes publication and replay the main problem. The <Link prefetch={false} href="/system-design/problems/34-event-sourcing-system" className="content-internal-link">event-sourcing design</Link> makes the event log authoritative. The <Link prefetch={false} href="/system-design/problems/38-user-analytics-pipeline" className="content-internal-link">analytics pipeline</Link> adds event-time correctness and late arrivals. Choose the playbook branch that matches those invariants rather than adding Kafka as a generic connector.</p>
      </div>,
    },
  ],
});
