import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "Idempotency & Exactly-Once Effects";
export const summary = "Networks retry and brokers redeliver. Idempotency keys, dedup stores, and idempotent handlers turn at-least-once delivery into safe, effectively-once side effects, which is the foundation of payments, sagas, and reliable event publishing.";

const tableDeliveryGuarantees = [
  {
    guarantee: "At-most-once",
    mechanic: "Fire-and-forget, with no retry on failure",
    tradeoff: "Messages or requests may be lost, which is acceptable for metrics but not money",
  },
  {
    guarantee: "At-least-once",
    mechanic: "Retry until ACK, so the consumer may see duplicates",
    tradeoff: "No loss, but handlers must be idempotent or deduped",
  },
  {
    guarantee: "Exactly-once (effect)",
    mechanic: "At-least-once transport plus an idempotent sink or transactional commit",
    tradeoff: "Achievable for side effects, though true end-to-end EOS is expensive",
  },
];

const tableDedupStores = [
  {
    store: "Redis SETNX + TTL",
    lookup: "O(1) in-memory",
    best: "Short-lived API idempotency (24h payment keys)",
  },
  {
    store: "DB unique index on idempotency_key",
    lookup: "Durable, queryable audit trail",
    best: "Ledger-grade dedup with compliance retention",
  },
  {
    store: "Bloom filter (probabilistic)",
    lookup: "Fixed memory, with false positives only",
    best: "High-volume stream dedup where a rare false positive (a new event wrongly skipped as a duplicate) is tolerable",
  },
];

const tableTradeoffs = [
  {
    benefit: "**Safe retries** (clients, gateways, and brokers can replay without double-charging or double-booking)",
    cost: "**Storage overhead** (every mutating endpoint needs a dedup record with a TTL or compaction policy)",
  },
  {
    benefit: "**Simpler distributed design** (accept at-least-once delivery instead of chasing impossible global 2PC)",
    cost: "**Handler discipline** (every side effect such as a DB write, charge, or email must be designed idempotent from day one)",
  },
];

const tableUsage = [
  {
    system: "Stripe / Payment APIs",
    pattern: "Idempotency-Key header on POST",
    rationale: "Mobile clients retry on timeout, and the gateway returns a cached charge response for duplicate keys within a 24h window.",
  },
  {
    system: "Kafka consumer pipelines",
    pattern: "Upsert by primary key with an offset checkpoint",
    rationale: "Consumer redelivery after a crash replays events, and INSERT ON CONFLICT or SET by doc_id makes reprocessing safe.",
  },
  {
    system: "Temporal / workflow engines",
    pattern: "Activity idempotency key = hash(workflow_id, activity_id), stable across retry attempts",
    rationale: "Activities run at-least-once, and downstream APIs receive the same deterministic key on every retry so a replay returns the cached result. Including the attempt number would make each retry look like a new request.",
  },
];

export const content: ConceptContent = {
  slug: "34-idempotency-and-exactly-once-effects",
  title,
  summary,
  order: 34,
  sections: [
    {
      type: "section-1",
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-3">Networks retry, so your API will see duplicate requests. We design for at-least-once delivery and make handlers idempotent so duplicates produce the same effect as one call.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">A design property where executing the same operation multiple times produces the same outcome as executing it once, enforced via client-supplied idempotency keys, server-side dedup stores, and naturally idempotent operations.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Make retries, duplicate deliveries, and crash recovery safe without requiring perfect exactly-once network delivery (which does not exist at scale).</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Payment charges, inventory reservations, webhook processing, saga compensations, CDC sink writes, and any mutating API behind an unreliable client or message broker.</p>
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
          <p className="text-sm text-muted mb-2">Separate the <strong>delivery guarantee</strong> (how many times a message arrives) from the <strong>effect guarantee</strong> (how many times the world changes). The interview answer is &quot;we use at-least-once delivery with idempotent handlers, which gives us effectively-once side effects.&quot;</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔑 Idempotency key</p>
              <p className="text-xs mt-1">The client generates a unique key per logical operation (UUID), and the server stores the key-to-result mapping before executing side effects.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📦 Dedup store</p>
              <p className="text-xs mt-1">Redis, DB unique index, or in-process cache that answers &quot;have we already processed this key?&quot; in O(1).</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">♻️ Natural idempotency</p>
              <p className="text-xs mt-1">PUT with full resource state, DELETE, SET key=value, and UPSERT ON CONFLICT are all safe to repeat without extra keys.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Exactly-once end-to-end is marketing, so say at-least-once delivery plus idempotent consumers. Idempotency keys on POST, dedup tables, or natural keys (payment_id) are the concrete tools. Connect to outbox and saga compensations.</p>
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
          <p className="text-sm mb-2">Distributed systems duplicate messages, so idempotency keys and dedup make retries safe. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Money moves, inventory decrements, tickets are issued, or any workflow spans multiple services with retries and async handoffs.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Double charges, duplicate bookings, inflated counters, repeated webhook side effects, and saga compensation storms.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Resilient client UX (safe retries), broker simplicity (at-least-once is enough), and operational recovery without manual reconciliation.</p>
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
          <p className="text-sm">Walk payment retry as interview steps. <strong>Step 1 (client sends):</strong> POST with an Idempotency-Key UUID. <strong>Step 2 (server check):</strong> look up the key in the idempotency store. <strong>Step 3 (first seen):</strong> process the payment and store the result keyed by the idempotency key. <strong>Step 4 (duplicate):</strong> return the cached result without re-charging. <strong>Step 5 (TTL):</strong> expire keys after 24h, and state the at-least-once plus idempotent consumer model.</p>
          <AsciiDiagram diagram={diagram1} />
          <h3>Idempotent handler skeleton</h3>
          <CodeBlock language="typescript" code={`async function chargePayment(idempotencyKey: string, amount: number) {
  // Atomically claim the key. Only one concurrent request wins (SET NX EX).
  const claimed = await dedupStore.setNx(idempotencyKey, { status: "processing" }, { ttlSec: 86400 });

  if (!claimed) {
    const existing = await dedupStore.get(idempotencyKey);
    if (existing.status === "completed") return existing.response; // duplicate, same response
    return waitForInflight(idempotencyKey); // concurrent duplicate, poll or return 409
  }

  try {
    // Pass the same key to the processor so it can dedupe on its side too.
    const result = await paymentProcessor.charge(amount, { idempotencyKey });
    await dedupStore.set(idempotencyKey, { status: "completed", response: result }, { ttlSec: 86400 });
    return result;
  } catch (err) {
    // Only release the key on a definite failure (for example a declined card).
    // On a timeout the charge may have succeeded, so keep the marker and reconcile.
    if (isDefiniteFailure(err)) await dedupStore.delete(idempotencyKey);
    throw err;
  }
}`} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Say "at-least-once delivery with idempotent consumers" because exactly-once end-to-end is marketing. Interviewers want honest semantics plus dedup design.</p>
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
          <p className="text-sm mb-2">We compare at-most-once, at-least-once, and exactly-once effects as delivery semantics:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Delivery vs effect guarantees</strong> separate what the transport promises from what your system must enforce:</li>
          </ul>
          <ContentTable headers={["Guarantee", "Mechanic", "Tradeoff"]} rows={tableDeliveryGuarantees} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>Dedup store options</strong> are picked by durability and retention requirements:</li>
          </ul>
          <ContentTable headers={["Store", "Lookup", "Best For"]} rows={tableDedupStores} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>Idempotency key rules</strong>: use a client-generated UUID v4 or a deterministic hash of (user_id + operation + payload fingerprint) when the client cannot persist a key (note that this treats two intentionally identical requests as one), scope keys per tenant, and set the TTL to at least the maximum client retry window (typically 24h for payments).</li>
            <li><strong>Concurrent duplicates</strong>: when two requests with the same key are in flight, use a SETNX &quot;processing&quot; state or a DB unique constraint to serialize them, and the second waiter polls or blocks briefly.</li>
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
          <p className="text-sm mb-2">Safe retries trade storage for dedup records and design discipline, so we state both:</p>
          <ContentTable headers={["Benefit", "Cost"]} rows={tableTradeoffs} />
          <p className="text-sm mt-3">Chasing true end-to-end exactly-once (Kafka transactional EOS + DB 2PC) adds latency and operational complexity. In most interviews, <strong>at-least-once + idempotent sink</strong> is the pragmatic answer unless the prompt explicitly demands ledger-grade EOS.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Duplicate charges, lost updates, and idempotency store races all need mitigations we volunteer up front:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">💸 The Orphan Charge (Timeout After Success)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Server charges the card, then crashes before caching the idempotency result. The client retries with the same key, and without dedup the user is charged twice.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Write idempotency record to durable store <em>before</em> calling the payment processor, or use processor-native idempotency keys (Stripe, Adyen) that dedupe on their side.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🔒 Stuck &quot;Processing&quot; State</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Handler dies after SETNX &quot;processing&quot; but before completion. Retries block forever waiting for a result that will never arrive.</p>
            <p className="text-xs"><strong>Mitigation:</strong> TTL on processing markers (5 to 30 min), a background sweeper job to reconcile in-flight keys against processor state, or lease-based locks with heartbeat.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">📈 Dedup Store Hot Keys</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Flash sale concentrates a very high rate of idempotency key writes on a single Redis instance during a checkout burst.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Shard dedup store by key hash, cap key cardinality per user, or use local in-process dedup for ultra-short windows plus DB unique index for durability.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-8",
      title: "8. Common HLD Usage",
      icon: "💼",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Payments, webhooks, and queue consumers require idempotency in HLD discussions:</p>
          <ContentTable headers={["Production System", "Pattern", "Rationale"]} rows={tableUsage} />
        </div>
      ),
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Add idempotency keys when POST operations must survive client retries or message redelivery:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Design for idempotency when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li><strong>POST creates side effects</strong> such as charges, bookings, and inventory holds, not just cache writes.</li>
              <li><strong>Retries are expected</strong> from mobile networks, gateway timeouts, and circuit-breaker half-open probes.</li>
              <li><strong>Message consumers ACK after processing</strong>, so a crash between process and ACK redelivers the message.</li>
              <li><strong>Saga compensations run multiple times</strong>, so compensating actions must be safe to repeat (see <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link>).</li>
            </ul>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel mt-3">
            <span className="text-sm font-bold text-accent block mb-2">⏭️ Skip explicit dedup when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>Operation is naturally idempotent (PUT full state, DELETE, SET).</li>
              <li>Duplicate processing is harmless (append-only analytics event with downstream dedup by event_id).</li>
              <li>At-most-once is acceptable (fire-and-forget metrics).</li>
            </ul>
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
          <p className="text-sm mb-2">Idempotency connects to message queues, saga compensations, and API contract design. In <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link>, saga compensations must be idempotent because choreography retries duplicate the forward steps, and <Link prefetch={false} href="/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox" className="content-internal-link">Microservices Patterns</Link> rely on a transactional outbox that publishes events at-least-once so consumers dedupe by event_id. The idempotency key header contract, the choice between 409 and 200 on replay, and the TTL policy all live in <Link prefetch={false} href="/system-design/core-concepts/32-api-contract-and-integration-design" className="content-internal-link">API Contract &amp; Integration Design</Link>, while the at-least-once versus exactly-once delivery semantics that create duplicates in the first place come from <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues Fundamentals</Link>.</p>
          <p className="text-sm mb-2">On the problem side, the <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">Payment Gateway</Link> puts idempotency keys on charge endpoints and dedupes webhook settlements, <Link prefetch={false} href="/system-design/problems/103-workflow-orchestration-temporal" className="content-internal-link">Workflow Orchestration (Temporal)</Link> uses activity idempotency keys for effectively-once side effects, the <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger System</Link> keys ledger entries by an idempotency token to prevent double-posting, and the <Link prefetch={false} href="/system-design/problems/102-cdc-pipeline" className="content-internal-link">CDC Pipeline</Link> uses idempotent sinks that upsert by primary key for at-least-once stream delivery.</p>
        </div>
      ),
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>Transactional Outbox + Idempotent Consumers</h3>
          <p className="text-sm">The <strong>transactional outbox</strong> pattern (see <Link prefetch={false} href="/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox" className="content-internal-link">Microservices Patterns</Link>) writes business state and an outbox event row in one local DB transaction. A CDC relay (Debezium) or polling publisher delivers events to Kafka <em>at least once</em>. Downstream consumers achieve effectively-once processing by:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>Storing processed <code>event_id</code> in a dedup table (or Redis SET with TTL).</li>
            <li>Skipping handler logic if <code>event_id</code> already exists.</li>
            <li>Using idempotent sink writes: <code>INSERT ON CONFLICT DO UPDATE</code>, Elasticsearch upsert by doc_id, Redis SET.</li>
          </ol>
          <p className="text-sm">This stacks cleanly with <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link>: saga orchestrators emit compensating events through the same outbox, and compensations carry their own idempotency keys so rollback retries do not double-refund.</p>

          <h3>Idempotency Key Storage Schema</h3>
          <CodeBlock language="sql" code={`CREATE TABLE idempotency_keys (
  key           VARCHAR(64) PRIMARY KEY,
  request_hash  VARCHAR(64) NOT NULL,  -- reject key reuse with different body
  status        TEXT NOT NULL CHECK (status IN ('processing','completed','failed')),
  response_body JSONB,
  created_at    TIMESTAMPTZ DEFAULT now(),
  expires_at    TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_idempotency_expires ON idempotency_keys(expires_at);`} />
          <p className="text-sm">Reject requests where the same key arrives with a different payload hash (HTTP 422). Background job deletes expired rows. For high QPS, front Redis with <code>SET idempotency:{'{key}'} ... NX EX 86400</code> (so only the first request claims the key) and async flush to Postgres for audit.</p>

          <h3>Non-Idempotent Operations Made Safe</h3>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>Counter increment</strong>: store an &quot;applied event_ids&quot; set and only increment when the event_id has not been seen.</li>
            <li><strong>Send email</strong>: dedup by (template_id, recipient, idempotency_key), and the email provider may also dedupe.</li>
            <li><strong>Reserve seat</strong>: use a conditional UPDATE <code>WHERE seats_available &gt; 0</code> with a unique (show_id, seat_id) constraint, so a retry returns the existing reservation for the same key.</li>
            <li><strong>Append to event log</strong>: event sourcing in the <Link prefetch={false} href="/system-design/problems/34-event-sourcing-system" className="content-internal-link">Event Sourcing System</Link> uses deterministic event IDs so replays are no-ops.</li>
          </ul>

          <h3>Kafka Exactly-Once Processing (When to Mention)</h3>
          <p className="text-sm">Kafka&apos;s idempotent producer (<code>enable.idempotence=true</code>) removes duplicates caused by producer retries within one partition, and the transactional API (a <code>transactional.id</code> plus a consume-process-produce loop with <code>read_committed</code> consumers) gives EOS <em>within the Kafka cluster</em>. External side effects (DB, HTTP) still need idempotent handlers. Interview framing: &quot;EOS in Kafka prevents duplicate writes to output topics; we still idempotency-key external API calls.&quot;</p>
        </div>
      ),
    },
  ],
};
