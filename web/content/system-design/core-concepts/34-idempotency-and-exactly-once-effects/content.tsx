import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList } from "@/content/components";
import Link from "@/components/link";

export const title = "Idempotency & Exactly-Once Effects";
export const summary = "Exactly-once delivery is not the general solution to retries. Make each logical command durable, atomic at its authority, and replayable to the same outcome across clients, workers, workflows, and external providers.";

const guaranteeRows = [
  { layer: "At-most-once delivery", promise: "Do not retry. An attempt may be lost", cost: "Appropriate only where loss is acceptable, such as some telemetry", notCovered: "No assurance that an accepted effect occurred" },
  { layer: "At-least-once delivery", promise: "Retry until acknowledged, so duplicates are possible", cost: "Handlers and downstream effects need deduplication or naturally idempotent writes", notCovered: "The broker cannot deduplicate an external payment or email" },
  { layer: "Transactional stream processing", promise: "Atomically commit selected stream inputs, outputs, and offsets within supported boundaries", cost: "Transactional storage/protocol, fencing, and operational complexity", notCovered: "Arbitrary databases and HTTP calls are outside that atomic commit" },
  { layer: "Effectively-once business effect", promise: "Repeated attempts converge on one accepted logical outcome", cost: "Stable identity, durable outcome, atomic state transition, and recovery for ambiguous attempts", notCovered: "It does not mean the handler ran only once" },
];

const storeRows = [
  { mechanism: "Database unique key + business transaction", strength: "Durable deduplication and result can commit atomically with the authoritative state", limit: "Requires one transaction boundary. Index grows until retention/compaction removes old operations" },
  { mechanism: "Conditional upsert or full-state PUT", strength: "Naturally replayable when the same desired state and resource identity are supplied", limit: "Not equivalent for increment, append, charge, or other non-commutative effects" },
  { mechanism: "Redis atomic claim/result cache", strength: "Fast concurrency control and duplicate-response lookup for short retry windows", limit: "TTL, eviction, restart, and asynchronous failover can lose the only record, not a ledger" },
  { mechanism: "Provider idempotency + reconciliation", strength: "The external system deduplicates its side effect and can answer status queries", limit: "Key scope/retention are provider-specific. Local state still needs a recoverable unknown outcome" },
];

export const content: ConceptContent = {
  slug: "34-idempotency-and-exactly-once-effects",
  title,
  summary,
  order: 34,
  sections: [
    {
      type: "section-1",
      title: "1. Duplicate attempts are unavoidable, but duplicate effects are optional",
      icon: "🔁",
      content: (
        <div className="stack-md">
          <p>A client times out after the server committed, a consumer crashes before acknowledging a message, and a workflow retries an activity whose response was lost. Each can execute the handler again. The design goal is not to prove the code ran once. It is to ensure repeated executions produce one logical business outcome.</p>
          <p>Idempotency is operation-specific. Setting <code>status = &quot;PAID&quot;</code> can be naturally replayable, while <code>balance = balance - 10</code> is not. Repeating a delete may return a different HTTP status on the second call while leaving the same resource state. For commands such as charge, reserve, send, or append, define the logical operation identity explicitly.</p>
          <p>Separate transport delivery, state mutation, and external effect. Kafka transactions can atomically cover supported topic writes and consumer offsets. They cannot include a card network call in that transaction. &ldquo;Exactly once&rdquo; without naming this boundary hides the part most likely to duplicate.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. The command record is part of the business transaction",
      icon: "🧾",
      content: (
        <div className="stack-md">
          <p>For an HTTP mutation, the client generates a random key once per logical operation and reuses it after timeout, restart, or retry. Scope it to tenant and operation so two customers cannot collide. Store a canonical request fingerprint: the same key with a different amount or recipient must be rejected, not return an unrelated earlier result.</p>
          <p>The strongest local design inserts the idempotency record and changes authoritative business state in one database transaction. A unique key lets only one operation commit. On replay, read and return the original response. A separate Redis marker followed by a later database write leaves crash and failover windows that a unique constraint in the same transaction does not.</p>
          <CodeBlock language="sql" code={`CREATE TABLE payment_commands (
  tenant_id       TEXT NOT NULL,
  operation       TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_hash    TEXT NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('processing','succeeded','failed','unknown')),
  response_body   JSONB,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, operation, idempotency_key)
);

-- A replay with the same key but another request_hash is a conflict.
-- Persist the business ledger/reservation transition and final command outcome
-- atomically wherever both belong to the same database authority.`} />
          <p>Do not derive a key solely from a payload hash when two identical purchases are legitimate. The client or workflow must distinguish logical operations. A deterministic workflow key can combine workflow ID and activity ID, but should not include the retry attempt number.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Concurrent and crashed attempts need different handling",
      icon: "⏳",
      content: (
        <div className="stack-md">
          <FlowList items={[
            { title: "Claim atomically.", children: "Use a database unique insert or SET NX-style claim. If another attempt is processing the same operation, do not execute a second effect. Wait briefly, return 409, or expose an operation status resource." },
            { title: "Execute with the same downstream identity.", children: "Pass the stable key to the payment/email/provider API. A local marker does not stop an already-sent request from being repeated after a crash." },
            { title: "Record a durable outcome.", children: "Commit success or definite failure with the authoritative state. Return the stored response on all later attempts rather than reconstructing a possibly different response." },
            { title: "Reconcile unknown outcomes.", children: "On timeout, process crash, or lost response, retain the command and query the provider or await its callback. Do not release the key merely because the caller is impatient." },
          ]} />
          <p>A <code>processing</code> marker expiring after five minutes does not prove no worker is still running. A sweeper that simply deletes it can authorize a duplicate charge. Recovery needs an owner lease and fencing where appropriate, plus an external status query or an invariant enforced at the ultimate side-effect boundary.</p>
          <p>Definite failures and indefinite failures differ. A card decline can be stored as a terminal failure and returned on replay. A timeout is <code>unknown</code> until reconciliation. Allowing a client to create a fresh operation is then a product decision with explicit duplicate-risk handling, not routine retry logic.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Match the mechanism to the side-effect boundary",
      icon: "🧱",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Mechanism", "What it gives you", "Boundary and cost"]} rows={storeRows} />
          <p>A Bloom filter is a poor default for payment deduplication: false positives can suppress a new operation, and ordinary filters cannot enumerate or safely expire arbitrary entries. They can reduce expensive duplicate lookups in a pipeline only when a false-positive skip is acceptable or an authoritative check still follows.</p>
          <p>For a seat reservation, a conditional update checks availability while a unique <code>(show_id, seat_id)</code> allocation constraint prevents two owners. A retry reads the existing reservation associated with its command key. A distributed lock around the same logic adds another failure mode without replacing those authoritative predicates.</p>
          <p>For an external email or webhook, one durable outbound record and a provider operation key are usually more realistic than exactly-once sending. The recipient may still need event-ID deduplication because a provider timeout and retry can cross systems. Exactly-once state does not imply exactly-once human-visible delivery.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Delivery guarantees stop at specific boundaries",
      icon: "📦",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Layer", "Promise", "Cost or mechanism", "What it does not cover"]} rows={guaranteeRows} />
          <p>Kafka&apos;s idempotent producer suppresses duplicates caused by producer retries within its broker/protocol guarantees. Transactions with a stable transactional identity, consume-transform-produce, committed offsets, and <code>read_committed</code> consumers can provide exactly-once stream processing within Kafka. Producer epochs fence older zombie producers. None of this makes an arbitrary database update or HTTP side effect part of the Kafka transaction.</p>
          <p>At a database sink, either commit the event ID and derived-state mutation together or make the sink write idempotent by primary/document key. Checkpointing after a non-idempotent external effect leaves the classic crash window. Checkpointing before it can lose the effect. There is no ordering of two independent non-transactional commits that eliminates both possibilities.</p>
          <p><Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Guarantees</Link> and <Link prefetch={false} href="/system-design/technologies/kafka-as-replayable-log" className="content-internal-link">Kafka as a Replayable Log</Link> scope broker semantics. <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues</Link> covers acknowledgement and redelivery.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Publish and compensate through durable records",
      icon: "🧭",
      content: (
        <div className="stack-md">
          <p>A transactional outbox writes business state and an outbound event in the same local transaction. A relay publishes that record at least once and marks progress only according to its delivery contract. Consumers deduplicate by event ID or make their sink update idempotent. This avoids the unsafe dual write &ldquo;commit database, then publish before crash,&rdquo; but it does not remove duplicate deliveries.</p>
          <p>A workflow engine similarly persists step intent and completion, then retries activities at least once. The activity key must be stable across attempts. Multi-step sagas compensate already-completed external effects. A refund or release needs its own idempotency identity and recovery path. Compensation is not a database rollback and can itself fail or arrive late.</p>
          <p>Use <Link prefetch={false} href="/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox" className="content-internal-link">Outbox and Saga Patterns</Link>, <Link prefetch={false} href="/system-design/technologies/temporal-for-durable-workflows" className="content-internal-link">Temporal for Durable Workflows</Link>, and <Link prefetch={false} href="/system-design/playbooks/durable-work-and-scheduling" className="content-internal-link">Durable Work and Scheduling</Link> for those execution boundaries. The <Link prefetch={false} href="/system-design/problems/102-cdc-pipeline" className="content-internal-link">CDC Pipeline</Link> shows why idempotent sinks matter during replay.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Retention and overload are correctness concerns",
      icon: "🧯",
      content: (
        <div className="stack-md">
          <p>Keep deduplication records for at least the maximum request, broker, workflow, and disaster-recovery replay window, plus any required audit period. A 24-hour TTL is a product policy, not a universal payment guarantee. Expiring a record while an old message can still be replayed reopens the duplicate-effect window. Archive or compact without losing the identities that retained events may reference.</p>
          <ul className="list-disc pl-4 space-y-1">
            <li><strong>Hot key or shard:</strong> ordinary random command keys distribute well. One deterministic operation per popular account may not. Partition the durable command table and include index/write amplification in capacity.</li>
            <li><strong>Redis loss:</strong> rebuild only a cache of completed responses from the authority. Do not treat an evicted processing marker as permission to repeat an unknown external effect.</li>
            <li><strong>Provider outage:</strong> persist pending work, apply bounded retries with jitter, and expose delayed/unknown status. Immediate retries at every layer amplify the outage.</li>
            <li><strong>Duplicate event burst:</strong> deduplication reduces side effects but not lookup and deserialization cost. Enforce quotas and backpressure before the dedup store becomes the next bottleneck.</li>
          </ul>
          <p>The <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">Payment Gateway</Link>, <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger</Link>, and <Link prefetch={false} href="/system-design/problems/103-workflow-orchestration-temporal" className="content-internal-link">Workflow Orchestration</Link> designs apply these boundaries differently. The <Link prefetch={false} href="/system-design/playbooks/safe-commands-and-exclusive-state" className="content-internal-link">Safe Commands playbook</Link> connects identity, authority, and exclusive transitions.</p>
        </div>
      ),
    },
  ],
};
