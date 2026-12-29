import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList } from "@/content/components";
import Link from "@/components/link";

export const title = "Distributed Transactions: 2PC vs Saga";
export const summary = "Choose local atomic commitment where possible. Use 2PC for a bounded atomic commit across prepared participants, or a durable saga for independent commits with explicit intermediate states, retries, and compensations.";

const choiceRows = [
  {
    Boundary: "Rows in one database / one shard",
    "Preferred mechanism": "One ACID transaction. put the idempotency record and outbox row in the same commit",
    "What you must accept": "Single-writer and capacity limits. avoid inventing a distributed protocol",
  },
  {
    Boundary: "Few prepared participants under coordinated transaction control",
    "Preferred mechanism": "2PC, often through XA or a database's native distributed transaction machinery",
    "What you must accept": "Extra durable rounds, locks held while in doubt, coordinator recovery and blocking",
  },
  {
    Boundary: "Independent services, external providers, long timers or human action",
    "Preferred mechanism": "Orchestrated saga with durable state and idempotent activities",
    "What you must accept": "Visible intermediate states and business-level compensation, not global ACID isolation",
  },
  {
    Boundary: "One commit plus notifications, indexing or analytics",
    "Preferred mechanism": "Local transaction + transactional outbox. asynchronous idempotent consumers",
    "What you must accept": "At-least-once transport and derived-state lag, not an atomic consumer side effect",
  },
];

const coordinationRows = [
  {
    Style: "Choreography",
    "State and control": "Each service reacts to events and chooses its next local action",
    Advantage: "Loose temporal coupling for simple, independently owned flows",
    "Operational cost": "End-to-end state and compensation order are distributed. tracing and schema changes get difficult",
  },
  {
    Style: "Orchestration",
    "State and control": "A durable workflow records the current step and invokes forward/compensating activities",
    Advantage: "Explicit recovery, timeouts, status and compensation ordering",
    "Operational cost": "Another highly available stateful control plane. workflow versioning and deterministic recovery matter",
  },
];

export const content: ConceptContent = {
  slug: "11-distributed-transactions-2pc-vs-saga",
  title,
  summary,
  order: 11,
  sections: [
    {
      type: "section-1",
      title: "1. The real problem is a commit boundary interrupted by failure",
      icon: "🧨",
      content: (
        <div className="stack-md">
          <p>A transfer commits a debit on shard A, then the process crashes before requesting the credit on shard B. A payment provider captures a card, but its response is lost. An inventory row is reserved, yet the caller times out. These are not edge cases to clean up later. they define the transaction design.</p>
          <p>Two-phase commit coordinates an atomic <strong>commit decision</strong> across participants. A saga instead commits each local step and records enough durable workflow state to finish or compensate. Neither makes an external API magically transactional, and neither replaces idempotent handling of an unknown result.</p>
          <ContentTable headers={["Boundary", "Preferred mechanism", "What you must accept"]} rows={choiceRows} />
          <p>First try to move the invariant into one local commit. The <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger</Link> posts double-entry lines, balance changes, idempotency state, and an outbox row together on one shard. Distributed coordination begins only when account placement makes that impossible.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. 2PC turns YES votes into one durable decision",
      icon: "🗳️",
      content: (
        <div className="stack-md">
          <FlowList items={[
            { title: "Prepare.", children: "The coordinator asks every participant to prepare. Each checks the operation, persists a prepared record and the information needed to commit or abort, holds required locks, and votes YES or NO." },
            { title: "Decide.", children: "Unanimous YES permits commit. any NO or failed prepare leads to abort. The coordinator durably records the decision before relying on it." },
            { title: "Commit or abort.", children: "Participants apply the decision and acknowledge. The coordinator retries lost decision messages. a participant cannot unilaterally change a prepared YES just because the response was delayed." },
            { title: "Release.", children: "After learning the final outcome, participants release locks and cleanup transaction state. Read isolation outside the participants still needs its own design. 2PC is not a global MVCC snapshot." },
          ]} />
          <p>At least two coordination rounds sit on the critical path, alongside durable logging/fsync at participants and coordinator. Latency follows the slowest required participant. Row locks can remain held from prepare until the decision arrives, reducing concurrency.</p>
          <p>The hard failure is a coordinator crash after participants vote YES but before they learn the outcome. Prepared participants are <strong>in doubt</strong>: committing or aborting alone could contradict the global decision. They wait for coordinator recovery or a carefully managed intervention. This is why &ldquo;2PC is atomic&rdquo. does not imply &ldquo;2PC stays available.&rdquo;</p>
          <p>Use it for a small, bounded set of transaction-aware resources where blocking is acceptable. Do not stretch 2PC across ordinary HTTP microservices, payment-provider calls, or human approval. Three-phase commit does not remove partition safety problems and is not the default escape hatch.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. A saga is a recoverable business state machine",
      icon: "🧾",
      content: (
        <div className="stack-md">
          <p>Consider an order: create <code>PENDING</code>, reserve stock, authorize payment, then confirm fulfillment. Each step commits locally. If payment is definitively declined, release the reservation and close the order as <code>PAYMENT_FAILED</code>. If shipment later becomes impossible, void or refund the authorization according to its actual state.</p>
          <CodeBlock language="text" code={`order_id=O91  state=PAYMENT_PENDING
  reserve_stock(O91, operation=O91:reserve)     -> RESERVED
  authorize_payment(O91, operation=O91:auth)    -> timeout (unknown)

Do NOT release stock or issue a new charge yet.
Retry authorize_payment with the SAME operation key.
  existing AUTHORIZED result -> advance to CONFIRMED
  definitive DECLINED       -> release(O91:release), mark PAYMENT_FAILED`} />
          <p>A timeout is not a rejection. The authorization may have succeeded, so compensating immediately can release stock while money is captured, and a fresh idempotency key can charge twice. Persist the state before attempting the side effect, resume with the same operation ID, and reconcile with the provider if retries cannot establish the outcome.</p>
          <p>Compensation is a new business action, not a database time machine. A refund reverses a ledger effect. an email cannot be unsent and shipped goods may need a return process. Put reversible reservations before irreversible actions where possible, and expose pending/reserved/refunding states to other operations.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/69-order-management-system" className="content-internal-link">Order Management</Link> and <Link prefetch={false} href="/system-design/problems/74-digital-wallet-system" className="content-internal-link">Digital Wallet</Link> designs make these transitions durable. A stuck saga retries under its original transaction ID. a reversal is guarded so it applies once.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Durability makes the orchestrator recoverable, not infallible",
      icon: "🎛️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Style", "State and control", "Advantage", "Operational cost"]} rows={coordinationRows} />
          <p>For a critical multi-step checkout, orchestration is usually easier to reason about: one workflow history answers which step ran, what result was recorded, and which compensation is next. The orchestrator must persist transitions and have failover. An in-memory loop on one API pod is not a saga implementation.</p>
          <p>Durable workflow engines reconstruct workflow progress from history and schedule activities again after worker failure. Activities are generally at-least-once, so external effects still need stable idempotency keys. Do not include the attempt number in that key. it would turn a retry into a new charge. See the <Link prefetch={false} href="/system-design/problems/103-workflow-orchestration-temporal" className="content-internal-link">Workflow Orchestration</Link> design.</p>
          <p>Choreography is a good fit for simple reaction chains and independent projections. Once compensation ordering, long timers, or status queries become central, event chains scatter the very state you need to operate. A central workflow does not remove distributed failure. it makes that failure inspectable.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. The outbox closes only the database-to-bus gap",
      icon: "📬",
      content: (
        <div className="stack-md">
          <CodeBlock language="sql" code={`BEGIN;
INSERT INTO orders (order_id, idempotency_key, status)
VALUES (:order, :key, 'PENDING');
INSERT INTO outbox (event_id, aggregate_id, type, payload)
VALUES (:event, :order, 'OrderCreated', :payload);
COMMIT;

-- A relay tails or polls committed outbox rows and publishes event_id.
-- Crash after publish but before marking sent => publish again.
-- Consumers therefore deduplicate event_id and make their own updates atomic.`} />
          <p>Writing the business row and event in one transaction prevents two lost-event windows: commit followed by a crash before publish, and publish for a transaction that later rolls back. A CDC relay can publish committed changes without another application write. a polling relay needs a pending index and retry-safe marking.</p>
          <p>Publish and &ldquo;mark sent&rdquo. are not atomic with the broker, so duplicates remain possible. Outbox gives reliable at-least-once propagation when retention and retry are managed. it does not provide exactly-once consumer effects or advance the downstream saga automatically. Consumers commit their deduplication record with their own state change.</p>
          <p>Keep notification, search, and analytics consumers off the synchronous commit path. Alert on the oldest unpublished outbox row and consumer lag, not merely queue depth. More detail is in <Link prefetch={false} href="/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox" className="content-internal-link">Saga and Outbox</Link> and <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link>.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Sagas trade global isolation for independent progress",
      icon: "👁️",
      content: (
        <div className="stack-md">
          <p>After a debit commits and before the credit completes, another request can observe less money. If the saga later reverses, that intermediate state was real and visible. A compensation can also conflict with another operation that used the changed balance. Sagas therefore do not preserve ACID atomicity or isolation across the whole workflow.</p>
          <ul className="list-disc pl-4 space-y-1">
            <li><strong>Model pending value:</strong> distinguish available from reserved balance, or available from on-hand-plus-reserved stock. Prevent other steps from treating in-flight value as final.</li>
            <li><strong>Guard transitions:</strong> compare-and-set from the expected state, and tie every leg to the workflow/operation ID. A delayed response from an abandoned attempt must not reopen a completed saga.</li>
            <li><strong>Use semantic locks where necessary:</strong> restrict cancellation or shipment while payment is pending, instead of holding a distributed database lock for the full workflow.</li>
            <li><strong>Reconcile externally:</strong> compare provider authorizations, ledger legs, reservations, and workflow history. Compensation retries alone can remain stuck forever.</li>
          </ul>
          <p>TCC (&ldquo;try, confirm, cancel&rdquo;) is a related reservation-oriented approach for services that can implement all three operations. It still needs durable coordination and idempotency. naming it does not eliminate uncertainty.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Design the recovery operator before the happy path",
      icon: "🛠️",
      content: (
        <div className="stack-md">
          <p>Every forward and compensating activity needs a timeout, bounded retry policy, stable key, terminal error classification, and a query that establishes its real outcome. Retry transient failures with backoff and jitter. route poison or contradictory cases to an operator queue with the complete workflow history.</p>
          <p>Reservation TTLs require the same care. Expiry can reclaim an abandoned hold, but an expiring worker may race a late payment completion. A guarded state transition must decide whether the workflow is still allowed to confirm, expire, or compensate. Never let both a timeout release and a final commit apply independently.</p>
          <p>Measure oldest in-flight saga, attempts per activity, compensation failure, outbox age, and reconciliation differences. Test crashes after every local commit and lost responses after every external effect. That matrix, not the number of boxes in the diagram, determines whether the design converges without duplicate effects.</p>
          <p>For the underlying partition trade-off, use <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP and Consistency Models</Link>. For transport retries and poison events, use <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues</Link>. Neither substitutes for a business invariant that should have stayed in one ACID transaction.</p>
        </div>
      ),
    },
  ],
};
