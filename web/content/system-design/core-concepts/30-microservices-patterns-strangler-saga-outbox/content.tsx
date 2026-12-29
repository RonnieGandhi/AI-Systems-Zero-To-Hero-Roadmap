import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList } from "@/content/components";
import Link from "@/components/link";

export const title = "Microservices Patterns: Strangler, Saga, & Outbox";
export const summary = "Move a live system across service boundaries with reversible routing, recoverable business workflows, and events committed atomically with authoritative state.";

const sagaStyles = [
  {
    Style: "Orchestration",
    "Where progress lives": "A durable orchestrator records the current step and invokes each participant.",
    "Best fit / cost": "Long or branching workflows need visible state and timeouts; the orchestrator becomes another highly available component to operate.",
  },
  {
    Style: "Choreography",
    "Where progress lives": "Each participant reacts to domain events and emits the next fact.",
    "Best fit / cost": "A short, stable chain avoids a central controller; end-to-end state, cycle prevention, and recovery become harder to see as the flow grows.",
  },
  {
    Style: "Single local transaction",
    "Where progress lives": "One database commits all invariants atomically.",
    "Best fit / cost": "Prefer it whenever one service owns the whole correctness boundary; do not introduce a saga to imitate transactions across an artificial service split.",
  },
];

export const content: ConceptContent = {
  slug: "30-microservices-patterns-strangler-saga-outbox",
  title,
  summary,
  order: 30,
  sections: [
    {
      type: "section-1",
      title: "1. Service boundaries create three different problems",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>A monolith split is not complete when code moves into repositories. Traffic must move without a high-risk cutover, business operations must survive partial completion, and other services must learn committed facts without a database/broker dual write. Strangler routing, sagas, and transactional outboxes address those problems independently.</p>
          <p>Do not use all three by default. A route migration does not imply a saga; an internal one-database command does not need an outbox unless it publishes an event; and many cross-service reads need no distributed transaction at all. Split where ownership and independent scaling or deployment justify the operational cost, not where a class diagram happens to have a boundary.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Strangle by capability and data ownership",
      icon: "↗",
      content: (
        <div className="stack-md">
          <p>Put a routing layer in front of the legacy application and move one coherent capability, such as order history, rather than arbitrary methods. Initially the gateway forwards everything to the monolith. After the replacement has its own contract and authoritative data, route a small cohort to it and compare correctness, latency, and business outcomes. Keep an immediate route rollback.</p>
          <FlowList
            items={[
              { title: "Freeze the boundary contract.", children: "Translate legacy representations through an anti-corruption adapter so the new service does not inherit old table coupling." },
              { title: "Backfill and verify.", children: "Copy historical records with checkpoints, then reconcile counts and representative values. Keep track of the source position from which ongoing changes must apply." },
              { title: "Establish one write authority.", children: "CDC or events can keep a shadow read model current, but independent dual writes to old and new databases can diverge. Move write ownership deliberately." },
              { title: "Shift reads and commands by cohort.", children: "Route internal traffic or a small tenant group first. Compare against legacy output where useful and make fallback obey the same authority rules." },
              { title: "Retire the old path.", children: "Stop compatibility writes, archive obsolete code and data, and remove the route only after rollback requirements expire." },
            ]}
          />
          <p>The hard part is state, not proxy configuration. If the new service writes while the old one remains authoritative, a simple traffic rollback can lose or reapply mutations. Rollback may require reverse synchronization or returning to the old path only for reads. Declare which behavior is actually reversible.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. A saga is a recoverable state machine",
      icon: "↻",
      content: (
        <div className="stack-md">
          <p>Each saga step commits locally and publishes or records enough state to continue. If payment authorization succeeds but inventory reservation fails, the workflow releases other reservations and voids or refunds authorization as appropriate. Compensation is a new business action; it cannot erase time or make the intermediate state unobservable.</p>
          <ContentTable headers={["Style", "Where progress lives", "Best fit / cost"]} rows={sagaStyles} />
          <p>Every participant needs idempotent commands, durable transition state, and explicit handling for timeout versus rejection. “Payment timed out” is pending until queried or reconciled, not permission to refund immediately. Steps that cannot be undone, such as sending a physical shipment, belong behind a pivot after which the workflow moves forward rather than pretending to roll back.</p>
          <p>Sagas lack ACID isolation across services. Another request can observe stock reserved while payment is pending. Encode states such as <code>RESERVED</code> and <code>PAYMENT_PENDING</code> in APIs and queries, prevent illegal transitions, and use expiry or reconciliation workers for stalled workflows. A durable workflow engine can store timers and retry history, but participants still own their business invariants.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. The outbox removes one atomicity gap",
      icon: "▣",
      content: (
        <div className="stack-md">
          <CodeBlock language="sql" code={`BEGIN;
UPDATE orders SET status = 'PAID' WHERE id = $1 AND status = 'PAYMENT_PENDING';
INSERT INTO outbox_events (event_id, aggregate_id, event_type, payload)
VALUES ($2, $1, 'OrderPaid', $3);
COMMIT;`} />
          <p>The business mutation and event row commit in one local transaction. A CDC relay can then read committed outbox rows from the WAL and publish them to Kafka, avoiding both “database committed but event lost” and “event published for a rolled-back order.” A polling publisher is also possible when its locking, batching, and database load are acceptable.</p>
          <p>Publication is asynchronous and normally at least once. A relay may publish, crash, and publish the same row again. Give every event a stable ID and schema version, key it by aggregate when per-entity ordering matters, and make consumers deduplicate or apply a monotonic transition. Broker idempotence within one producer session does not replace end-to-end consumer deduplication.</p>
          <p>The outbox does not atomically commit the database and broker, and it does not guarantee any particular delivery latency. Alert on the oldest unpublished row and CDC position lag. Delete rows only after durable capture plus a safety window, with retention sufficient for replay and recovery needs.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Compose the patterns around committed facts",
      icon: "⛓",
      content: (
        <div className="stack-md">
          <p>A checkout can persist an order and <code>OrderCreated</code> outbox event in one transaction. An orchestrator consumes that committed fact, reserves inventory, authorizes payment with a stable command key, and records each result. Its own state change and the next command event use the same outbox discipline. A strangler migration can then move the order read API independently without changing the workflow&rsquo;s authority.</p>
          <p>Use <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link> to compare this with coordinated atomic commitment. Use the <Link prefetch={false} href="/system-design/playbooks/ordered-facts-and-derived-views" className="content-internal-link">ordered-facts and derived-views playbook</Link> for consumer checkpoints, replay, and projection consistency. The event is a durable fact about a transition; downstream search, analytics, and notification state remains derived.</p>
          <p><Link prefetch={false} href="/system-design/technologies/postgresql-for-authoritative-state" className="content-internal-link">PostgreSQL for authoritative state</Link> supplies the local transaction and WAL boundary, <Link prefetch={false} href="/system-design/technologies/kafka-as-replayable-log" className="content-internal-link">Kafka as a replayable log</Link> distributes the committed event, and <Link prefetch={false} href="/system-design/technologies/temporal-for-durable-workflows" className="content-internal-link">Temporal for durable workflows</Link> is one way to persist saga execution and timers. The tools do not remove the need for business idempotency.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. The failure cases define the design",
      icon: "⚠",
      content: (
        <div className="stack-md">
          <ul className="list-disc pl-4 space-y-2">
            <li><strong>Migration skew:</strong> old and new code interpret a shared schema differently. Expand contracts compatibly, migrate writers and readers in phases, then contract only after old versions disappear.</li>
            <li><strong>Compensation failure:</strong> retry a safe compensation with the same command identity, retain the saga in a compensating state, and expose manual reconciliation after the retry policy is exhausted.</li>
            <li><strong>Duplicate event:</strong> a consumer processes the effect and crashes before saving its checkpoint. Deduplicate event IDs in the same local transaction as the consumer&rsquo;s state change where possible.</li>
            <li><strong>Outbox backlog:</strong> relay downtime grows table storage and delays every projection. Capacity-plan the backlog, partition cleanup, and replay so recovery traffic does not starve new writes.</li>
            <li><strong>Distributed monolith:</strong> services sharing tables and requiring synchronized deployment inherit distributed failures without independent ownership. Rejoin boundaries or establish real contracts rather than adding more infrastructure.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Follow the repository's transaction boundaries",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>The <Link prefetch={false} href="/system-design/problems/22-ecommerce-platform" className="content-internal-link">E-Commerce Platform</Link> uses durable order states, payment compensation, and outbox events; cancellation after inventory commit requires restocking rather than releasing an expired reservation. The <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">Payment Gateway</Link> keeps ambiguous provider outcomes pending for reconciliation instead of treating every timeout as a retryable failure.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/102-cdc-pipeline" className="content-internal-link">CDC Pipeline</Link> shows WAL capture, safe outbox cleanup, replay-safe sinks, and ordering limits across tables. <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing and CQRS</Link> distinguishes event-derived read models from the outbox itself, and <Link prefetch={false} href="/system-design/core-concepts/29-observability-and-distributed-tracing" className="content-internal-link">Observability and Distributed Tracing</Link> supplies the cross-service context needed to debug all three patterns.</p>
        </div>
      ),
    },
  ],
};
