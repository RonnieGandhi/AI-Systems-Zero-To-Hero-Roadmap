import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Idempotency & Exactly-Once Effects";
export const summary = "Networks retry; brokers redeliver. Idempotency keys, dedup stores, and idempotent handlers turn at-least-once delivery into safe, effectively-once side effects — the foundation of payments, sagas, and reliable event publishing.";

const tableDeliveryGuarantees = [
  {
    guarantee: "At-most-once",
    mechanic: "Fire-and-forget; no retry on failure",
    tradeoff: "Messages or requests may be lost — acceptable for metrics, not money",
  },
  {
    guarantee: "At-least-once",
    mechanic: "Retry until ACK; consumer may see duplicates",
    tradeoff: "No loss, but handlers must be idempotent or deduped",
  },
  {
    guarantee: "Exactly-once (effect)",
    mechanic: "At-least-once transport + idempotent sink or transactional commit",
    tradeoff: "Achievable for side effects; true end-to-end EOS is expensive",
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
    lookup: "Fixed memory; false positives only",
    best: "High-volume stream dedup where rare double-process is tolerable",
  },
];

const tableTradeoffs = [
  {
    benefit: "**Safe retries** — clients, gateways, and brokers can replay without double-charging or double-booking",
    cost: "**Storage overhead** — every mutating endpoint needs a dedup record with TTL or compaction policy",
  },
  {
    benefit: "**Simpler distributed design** — accept at-least-once delivery instead of chasing impossible global 2PC",
    cost: "**Handler discipline** — every side effect (DB write, charge, email) must be designed idempotent from day one",
  },
];

const tableUsage = [
  {
    system: "Stripe / Payment APIs",
    pattern: "Idempotency-Key header on POST",
    rationale: "Mobile clients retry on timeout; gateway returns cached charge response for duplicate keys within 24h window.",
  },
  {
    system: "Kafka consumer pipelines",
    pattern: "Upsert by primary key + offset checkpoint",
    rationale: "Consumer redelivery after crash replays events; INSERT ON CONFLICT or SET by doc_id makes reprocessing safe.",
  },
  {
    system: "Temporal / workflow engines",
    pattern: "Activity idempotency key = hash(workflow_id, activity_id, attempt)",
    rationale: "Activities run at-least-once; downstream APIs receive deterministic keys so replays return cached results.",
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
          <p className="text-sm mb-3">Networks retry — so your API will see duplicate requests. We design for at-least-once delivery and make handlers idempotent so duplicates produce the same effect as one call.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">A design property where executing the same operation multiple times produces the same outcome as executing it once — enforced via client-supplied idempotency keys, server-side dedup stores, and naturally idempotent operations.</p>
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
          <p className="text-sm text-muted mb-2">Separate <strong>delivery guarantee</strong> (how many times a message arrives) from <strong>effect guarantee</strong> (how many times the world changes). Interview answer: &quot;We use at-least-once delivery with idempotent handlers — that gives us effectively-once side effects.&quot;</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔑 Idempotency key</p>
              <p className="text-xs mt-1">Client generates a unique key per logical operation (UUID). Server stores key → result mapping before executing side effects.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📦 Dedup store</p>
              <p className="text-xs mt-1">Redis, DB unique index, or in-process cache that answers &quot;have we already processed this key?&quot; in O(1).</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">♻️ Natural idempotency</p>
              <p className="text-xs mt-1">PUT with full resource state, DELETE, SET key=value, UPSERT ON CONFLICT — safe to repeat without extra keys.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Exactly-once end-to-end is marketing — say at-least-once delivery plus idempotent consumers. Idempotency keys on POST, dedup tables, or natural keys (payment_id) are the concrete tools. Connect to outbox and saga compensations.</p>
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
          <p className="text-sm mb-2">Distributed systems duplicate messages — idempotency keys and dedup make retries safe. Three lenses:</p>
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
          <p className="text-sm">Walk payment retry as interview steps. <strong>Step 1 — Client sends:</strong> POST with Idempotency-Key UUID. <strong>Step 2 — Server check:</strong> lookup key in idempotency store. <strong>Step 3 — First seen:</strong> process payment, store result keyed by idempotency key. <strong>Step 4 — Duplicate:</strong> return cached result without re-charging. <strong>Step 5 — TTL:</strong> expire keys after 24h; state at-least-once + idempotent consumer model.</p>
          <AsciiDiagram diagram={diagram1} />
          <h3>Idempotent handler skeleton</h3>
          <CodeBlock language="python" code={`def charge_payment(idempotency_key: str, amount: int):
    cached = dedup_store.get(idempotency_key)
    if cached:
        return cached  # duplicate request — return same response

    if not dedup_store.setnx(idempotency_key, "processing", ttl=86400):
        return wait_for_inflight(idempotency_key)  # concurrent duplicate

    try:
        result = payment_processor.charge(amount)
        dedup_store.set(idempotency_key, result, ttl=86400)
        return result
    except Exception:
        dedup_store.delete(idempotency_key)  # allow retry on failure
        raise`} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Say "at-least-once delivery with idempotent consumers" — exactly-once end-to-end is marketing; interviewers want honest semantics plus dedup design.</p>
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
          <p className="text-sm mb-2">At-most-once, at-least-once, exactly-once effects — delivery semantics we compare:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Delivery vs effect guarantees</strong> — what the transport promises vs what your system must enforce:</li>
          </ul>
          <ContentTable headers={["Guarantee", "Mechanic", "Tradeoff"]} rows={tableDeliveryGuarantees} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>Dedup store options</strong> — pick by durability and retention requirements:</li>
          </ul>
          <ContentTable headers={["Store", "Lookup", "Best For"]} rows={tableDedupStores} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>Idempotency key rules</strong>: client-generated UUID v4 or deterministic hash of (user_id + operation + payload fingerprint); scope keys per tenant; TTL ≥ max client retry window (typically 24h for payments).</li>
            <li><strong>Concurrent duplicates</strong>: two requests with the same key in flight — use SETNX &quot;processing&quot; state or DB unique constraint to serialize; second waiter polls or blocks briefly.</li>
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
          <p className="text-sm mb-2">Safe retries trade storage for dedup records and design discipline — we state both:</p>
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
          <p className="text-sm mb-2">Duplicate charges, lost updates, and idempotency store races — we volunteer mitigations:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">💸 The Orphan Charge (Timeout After Success)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Server charges the card, crashes before caching the idempotency result. Client retries with the same key — without dedup, user is charged twice.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Write idempotency record to durable store <em>before</em> calling the payment processor, or use processor-native idempotency keys (Stripe, Adyen) that dedupe on their side.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🔒 Stuck &quot;Processing&quot; State</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Handler dies after SETNX &quot;processing&quot; but before completion. Retries block forever waiting for a result that will never arrive.</p>
            <p className="text-xs"><strong>Mitigation:</strong> TTL on processing markers (5–30 min), background sweeper job to reconcile in-flight keys against processor state, or lease-based locks with heartbeat.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">📈 Dedup Store Hot Keys</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Flash sale concentrates millions of distinct idempotency keys on one Redis shard during checkout burst.</p>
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
              <li><strong>POST creates side effects</strong> — charges, bookings, inventory holds — not just cache writes.</li>
              <li><strong>Retries are expected</strong> — mobile networks, gateway timeouts, circuit-breaker half-open probes.</li>
              <li><strong>Message consumers ACK after processing</strong> — crash between process and ACK redelivers the message.</li>
              <li><strong>Saga compensations run multiple times</strong> — compensating actions must be safe to repeat (concept <strong>#11</strong>).</li>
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
          <p className="text-sm mb-2">Idempotency connects to message queues, saga compensations, and API contract design:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>#11 Distributed Transactions: 2PC vs Saga</strong> — saga compensations must be idempotent; choreography retries duplicate forward steps.</li>
            <li><strong>#30 Microservices Patterns</strong> — transactional outbox publishes events at-least-once; consumers dedupe by event_id.</li>
            <li><strong>#32 API Contract &amp; Integration Design</strong> — idempotency key header contract, 409 vs 200 on replay, TTL policy.</li>
            <li><strong>#17 Message Queues Fundamentals</strong> — at-least-once vs exactly-once delivery semantics at the broker layer.</li>
            <li><strong>#24 Payment Gateway</strong> (problem) — idempotency keys on charge endpoints and webhook settlement dedup.</li>
            <li><strong>#103 Workflow Orchestration (Temporal)</strong> (problem) — activity idempotency keys for effectively-once side effects.</li>
            <li><strong>#78 Banking Ledger System</strong> (problem) — ledger entries keyed by idempotency token to prevent double-posting.</li>
            <li><strong>#102 CDC Pipeline</strong> (problem) — idempotent sinks (upsert by PK) for at-least-once stream delivery.</li>
          </ul>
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
          <p className="text-sm">The <strong>transactional outbox</strong> pattern (see concept <strong>#30</strong>) writes business state and an outbox event row in one local DB transaction. A CDC relay (Debezium) or polling publisher delivers events to Kafka <em>at least once</em>. Downstream consumers achieve effectively-once processing by:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>Storing processed <code>event_id</code> in a dedup table (or Redis SET with TTL).</li>
            <li>Skipping handler logic if <code>event_id</code> already exists.</li>
            <li>Using idempotent sink writes: <code>INSERT ON CONFLICT DO UPDATE</code>, Elasticsearch upsert by doc_id, Redis SET.</li>
          </ol>
          <p className="text-sm">This stacks cleanly with concept <strong>#11</strong>: saga orchestrators emit compensating events through the same outbox, and compensations carry their own idempotency keys so rollback retries do not double-refund.</p>

          <h3>Idempotency Key Storage Schema</h3>
          <CodeBlock language="sql" code={`CREATE TABLE idempotency_keys (
  key           VARCHAR(64) PRIMARY KEY,
  request_hash  VARCHAR(64) NOT NULL,  -- reject key reuse with different body
  status        ENUM('processing','completed','failed'),
  response_body JSONB,
  created_at    TIMESTAMPTZ DEFAULT now(),
  expires_at    TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_idempotency_expires ON idempotency_keys(expires_at);`} />
          <p className="text-sm">Reject requests where the same key arrives with a different payload hash (HTTP 422). Background job deletes expired rows. For high QPS, front Redis with <code>SETEX idempotency:{'{key}'}</code> and async flush to Postgres for audit.</p>

          <h3>Non-Idempotent Operations Made Safe</h3>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>Counter increment</strong> → store &quot;applied event_ids&quot; set; only increment if event_id not seen.</li>
            <li><strong>Send email</strong> → dedup by (template_id, recipient, idempotency_key); email provider may also dedupe.</li>
            <li><strong>Reserve seat</strong> → conditional UPDATE <code>WHERE seats_available &gt; 0</code> + unique (show_id, seat_id) constraint; retry returns existing reservation for same key.</li>
            <li><strong>Append to event log</strong> → event sourcing (problem <strong>#34 Event Sourcing System</strong>) uses deterministic event IDs so replays are no-ops.</li>
          </ul>

          <h3>Kafka Exactly-Once Processing (When to Mention)</h3>
          <p className="text-sm">Kafka&apos;s transactional producer (<code>enable.idempotence=true</code>) + transactional consume-process-produce gives EOS <em>within the Kafka cluster</em>. External side effects (DB, HTTP) still need idempotent handlers. Interview framing: &quot;EOS in Kafka prevents duplicate writes to output topics; we still idempotency-key external API calls.&quot;</p>
        </div>
      ),
    },
  ],
};
