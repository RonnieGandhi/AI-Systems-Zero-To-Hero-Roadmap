import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "Message Queues Fundamentals";
export const summary = "A queue moves accepted work across a durability and timing boundary. Design acknowledgement, redelivery, idempotency, ordering, retry/DLQ, and backlog recovery together. Enqueueing alone does not prove the command or its effects are durable.";

const guaranteeRows = [
  {
    Contract: "At-most-once delivery",
    Mechanism: "Acknowledge or discard before the side effect is known to be durable",
    Consequence: "A crash can skip work. Suitable only when loss is an accepted product semantic",
  },
  {
    Contract: "At-least-once delivery",
    Mechanism: "Retain/redeliver until acknowledgement after durable processing",
    Consequence: "Crashes and lost ACKs create duplicates. Consumers need stable identities and idempotent effects",
  },
  {
    Contract: "Exactly-once effect",
    Mechanism: "Atomic conditional state/result commit, or a bounded transactional protocol across participants",
    Consequence: "Not supplied by a queue label. External APIs and independent databases remain separate commit domains",
  },
];

const failureRows = [
  {
    Symptom: "Transient dependency failure",
    Response: "Retry the same operation identity with exponential backoff and jitter. Cap total time/attempts",
    Reason: "Immediate retries amplify an outage. Changing identity duplicates external effects",
  },
  {
    Symptom: "Invalid or permanently rejected message",
    Response: "Classify early and retain payload/context and reason in DLQ/failed state. Alert and support replay after repair",
    Reason: "Blind redelivery wastes capacity and can block later ordered work",
  },
  {
    Symptom: "Slow or stuck worker",
    Response: "Heartbeat, bounded visibility/lease, extension while making progress, and fencing where stale completion is unsafe",
    Reason: "Premature redelivery creates concurrent execution. An infinite lease strands the task",
  },
  {
    Symptom: "Growing backlog",
    Response: "Scale only the bottleneck, batch downstream work, shed lower priority, and preserve ordering constraints",
    Reason: "More workers cannot fix a saturated database, provider quota, or single ordered group",
  },
];

export const content: ConceptContent = {
  slug: "17-message-queues-fundamentals",
  title,
  summary,
  order: 17,
  sections: [
    {
      type: "section-1",
      title: "1. Return 202 only after the work is recoverable",
      icon: "📬",
      content: (
        <div className="stack-md">
          <p>Use a queue when work can finish after the request: transcoding, notification delivery, invoice generation, search indexing, or a downstream service with a smaller safe throughput. The response becomes <code>202 Accepted</code> plus a job/status identifier, not a claim that the work completed. Progress and terminal failure need a query or event path.</p>
          <p>The critical boundary is <strong>durable acceptance</strong>. Publishing to a broker and crashing can be recoverable if the producer waits for the required broker acknowledgement. But a database update followed by a separate publish can commit without ever enqueueing. Publish-first can instead expose work for a transaction that rolls back.</p>
          <p>Close that gap with a transactional outbox/CDC, or make the queue itself the authoritative command store and derive other state from it. Do not put a Redis <code>SET NX</code> marker before enqueue and call the operation idempotent: if enqueue fails, the marker can suppress the retry while no work exists.</p>
          <CodeBlock language="sql" code={`BEGIN;
WITH existing AS (
  SELECT job_id FROM jobs WHERE request_key = :request
), inserted AS (
  INSERT INTO jobs (job_id, request_key, status, payload)
  VALUES (:job, :request, 'PENDING', :payload)
  ON CONFLICT (request_key) DO NOTHING
  RETURNING job_id
), selected AS (
  SELECT job_id FROM inserted
  UNION ALL SELECT job_id FROM existing LIMIT 1
)
INSERT INTO outbox (event_id, job_id, topic, payload)
SELECT ('transcode-requested:' || job_id), job_id,
       'transcode-requested', :payload FROM selected
ON CONFLICT (job_id, topic) DO NOTHING;
COMMIT;
-- jobs.request_key and outbox(job_id, topic) are UNIQUE.
-- event_id = 'transcode-requested:' || job_id, stable across retries.
-- Relay publishes event_id after commit. A lost publish ACK is retried.
-- Consumers deduplicate event_id/job_id and atomically record their result.`} />
          <p>The outbox supplies reliable at-least-once publication only while its relay, retention, and recovery are operating. Consumers still own their side-effect semantics. See <Link prefetch={false} href="/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox" className="content-internal-link">Saga and Outbox</Link>.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. The acknowledgement ends one delivery attempt, not the business process",
      icon: "✅",
      content: (
        <div className="stack-md">
          <FlowList items={[
            { title: "Receive and identify.", children: "The worker gets a message plus delivery/lease metadata. The stable job/event identity must stay unchanged across retries. Delivery attempt number is not an idempotency key." },
            { title: "Perform the effect.", children: "Validate the schema, execute the command, and persist the state transition or provider result. For a database effect, commit the business update and deduplication record together." },
            { title: "Acknowledge after durability.", children: "Only then delete/ACK the queue entry or advance the recovery position. If the ACK is lost, redelivery finds the recorded result and skips the effect." },
            { title: "Release or recover the lease.", children: "A healthy worker deletes an SQS message or ACKs a RabbitMQ delivery. A crashed worker's visibility timeout/channel failure causes another delivery." },
          ]} />
          <ContentTable headers={["Contract", "Mechanism", "Consequence"]} rows={guaranteeRows} />
          <p>Exactly-once delivery is not the useful end-to-end question. Ask whether a charge, stock mutation, email, or ledger posting can occur twice after &ldquo;effect committed, ACK lost.&rdquo; An external provider needs its own stable idempotency key or a status/reconciliation query. A timeout is an unknown result, not permission to retry under a new identity.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Visibility timeouts trade stranded work against concurrent attempts",
      icon: "👁️",
      content: (
        <div className="stack-md">
          <p>SQS hides a delivered message for its visibility timeout; if the worker does not delete it, the message becomes visible again. RabbitMQ tracks unacknowledged deliveries and can requeue them when the consumer channel closes. These mechanisms differ from Kafka&apos;s retained offsets, but all require a deliberate crash window.</p>
          <p>Set visibility above normal processing time, extend it with a heartbeat for legitimate long jobs, and bound extensions. If a stalled worker resumes after redelivery, both attempts may run. Use a conditional state transition, fencing token, or unique effect identity at the resource so the stale attempt cannot overwrite the newer one.</p>
          <p>Worker acknowledgements should not depend on a best-effort cache marker. A durable dedup table keyed by <code>(consumer, event_id)</code> can store the result with the business commit. For high-volume replay, retention of that record must cover the maximum redelivery/replay horizon or be replaced by monotonic/versioned state that rejects old events.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/31-distributed-worker-queue" className="content-internal-link">Distributed Worker Queue</Link> problem develops leasing and worker recovery. <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link> covers the consumer commit.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Work distribution and event fan-out are different subscriptions",
      icon: "🔀",
      content: (
        <div className="stack-md">
          <p>A point-to-point task queue competes workers for each job so one successful worker can finish and delete it. Pub/sub gives each independent subscriber group its own stream: inventory, analytics, and notifications can all react to one order event without sharing one group&apos;s progress.</p>
          <ContentTable headers={["Requirement", "Topology", "Ordering and scale consequence"]} rows={[
            { Requirement: "One video rendition per worker", Topology: "Task queue with a worker pool", "Ordering and scale consequence": "Workers scale freely until downstream saturation. Deterministic output keys make retries safe" },
            { Requirement: "Inventory, email, and analytics observe orders", Topology: "Topic plus three independent subscriptions/groups", "Ordering and scale consequence": "Each group retries and lags independently. Every group needs its own dedup position" },
            { Requirement: "Strict transitions per order", Topology: "Order-keyed partition or message group", "Ordering and scale consequence": "One in-flight sequence per key serializes that order. Parallelism comes from many keys" },
            { Requirement: "Urgent fraud alerts plus bulk exports", Topology: "Separate queues/topics and worker capacity", "Ordering and scale consequence": "Isolation prevents bulk head-of-line blocking. Reserve some capacity to avoid low-priority starvation" },
          ]} />
          <p>Global FIFO sacrifices parallel consumption. Prefer per-entity ordering and make unrelated entities independent. In SQS FIFO, a message group keeps later messages from overtaking an in-flight message in that group. Hot groups remain serial. Kafka instead retains records and assigns each partition to one consumer per group.</p>
          <p>Use <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture</Link> when replay, long retention, multiple full-stream consumers, or high-volume event history drives the design. A task queue is simpler when delete-after-success is the desired lifecycle.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Backlog age is the user-visible saturation metric",
      icon: "📈",
      content: (
        <div className="stack-md">
          <FormulaList items={[
            { label: "Backlog change", formula: String.raw`\frac{dB}{dt}=\lambda(t)-C(t)` },
            { label: "Drain time after a burst", formula: String.raw`T_{drain}=\frac{B_0}{C-\lambda}\quad(C>\lambda)` },
            { label: "Illustrative recovery", formula: String.raw`B_0=600{,}000,\;C=2{,}000/s,\;\lambda=1{,}000/s\Rightarrow T=600s` },
          ]} />
          <p>Little&apos;s Law gives the corresponding average backlog for steady arrival rate and waiting time, <code>B = λW</code>, but retries and priority classes need separate treatment. Capacity <code>C</code> is completed durable effects per second, not polls or worker starts. If every retry produces duplicate downstream work, nominal worker capacity overstates useful drain capacity.</p>
          <ContentTable headers={["Symptom", "Response", "Reason"]} rows={failureRows} />
          <p>Autoscaling from queue depth alone reacts late and can crush the downstream. Track oldest-message age, arrival/completion rates, retry and DLQ rates, processing latency, in-flight leases, and consumer errors. Queue depth can be large but draining safely. A small queue with an old stuck head may be worse.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Keep failures inside the intended workload boundary",
      icon: "🧱",
      content: (
        <div className="stack-md">
          <p>The <Link prefetch={false} href="/system-design/problems/60-video-transcoding-pipeline" className="content-internal-link">Video Transcoding Pipeline</Link> separates CPU/GPU and workflow responsibilities so one failed segment retries without restarting the video. Deterministic output keys and a publish gate prevent duplicate attempts from exposing partial ladders. Provider or worker pools need concurrency limits tied to real capacity.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/05-notification-system" className="content-internal-link">Notification System</Link> separates channels and priorities. A quiet-hours campaign cannot sit ahead of fraud alerts, and an SMS provider outage must not block push workers. A sent provider notification cannot be &ldquo;deduplicated later&rdquo;. The idempotency/reconciliation decision must happen before that external effect.</p>
          <p>A DLQ is not a trash can. Preserve the original event, attempt history, failure class, schema/configuration version, and a safe replay path. Redrive after fixing the cause, with the same event identity and a rate limit. Alerts should distinguish poison volume from a broad outage that is sending every message there.</p>
          <p>Use <Link prefetch={false} href="/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads" className="content-internal-link">Retries and Bulkheads</Link> for downstream isolation, and <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions</Link> when queued steps must compensate rather than merely retry. A queue decouples timing. It does not hide the system&apos;s correctness boundaries.</p>
        </div>
      ),
    },
  ],
};
