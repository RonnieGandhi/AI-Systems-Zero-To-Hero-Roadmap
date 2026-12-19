import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList } from "@/content/components";

const capacityRows = [
  { metric: "Concurrent workflows", calculation: "Given capacity target", value: "100K" },
  { metric: "Peak workflow starts / sec", calculation: "Peak workload capacity", value: "10K" },
  { metric: "Peak activity dispatch capacity", calculation: "10K workflow starts/sec x 10 activities/workflow if all activities dispatch immediately", value: "100K/sec" },
  { metric: "Concurrency sanity check", calculation: "100K concurrent workflows ÷ 300 seconds", value: "~333 average starts/sec at 5-minute average duration" },
  { metric: "Avg activities per workflow", calculation: "Given (typical workload assumption)", value: "10" },
  { metric: "Avg workflow duration", calculation: "Given (typical workload assumption)", value: "5 minutes (some: months)" },
  { metric: "Event history per workflow", calculation: "avg 50 events x 2 KB", value: "100 KB" },
  { metric: "Peak history write throughput", calculation: "10K starts/sec x 100 KB/workflow", value: "~1 GB/sec if the peak start rate is sustained" },
  { metric: "History storage if peak rate is sustained", calculation: "10K starts/sec x 50 events/workflow x 2 KB/event x 86400", value: "~86 TB/day" },
  { metric: "History retention at sustained peak (30 days)", calculation: "~86 TB/day x 30", value: "~2.5 PB" },
];

const replayHistory = `Event 1: WorkflowExecutionStarted
Event 2: ActivityTaskScheduled (ChargeCard)
Event 3: ActivityTaskCompleted (result: {payment_id: "pay_123"})`;

const eventHistory = `Event 1:  WorkflowExecutionStarted     {input: {orderId: "42"}}
Event 2:  WorkflowTaskScheduled
Event 3:  WorkflowTaskCompleted        {commands: [ScheduleActivity(ChargeCard)]}
Event 4:  ActivityTaskScheduled        {activityType: "ChargeCard"}
Event 5:  ActivityTaskStarted          {attempt: 1}
Event 6:  ActivityTaskCompleted        {result: {paymentId: "pay_123"}}
Event 7:  WorkflowTaskScheduled
Event 8:  WorkflowTaskCompleted        {commands: [ScheduleActivity(CreateShipment)]}
Event 9:  TimerStarted                 {duration: 30 days}
...
Event 42: TimerFired
Event 43: WorkflowTaskCompleted        {commands: [CompleteWorkflow]}
Event 44: WorkflowExecutionCompleted   {result: {status: "success"}}`;

const sagaPattern = `// Problem: Book a trip = Flight + Hotel + Car Rental (3 services)

Temporal Saga:
  function bookTrip(trip) {
    flight = workflow.executeActivity(BookFlight, trip)
    try {
      hotel = workflow.executeActivity(BookHotel, trip)
    } catch (e) {
      workflow.executeActivity(CancelFlight, flight)  // compensate
      throw e
    }
    try {
      car = workflow.executeActivity(RentCar, trip)
    } catch (e) {
      workflow.executeActivity(CancelHotel, hotel)    // compensate
      workflow.executeActivity(CancelFlight, flight)  // compensate
      throw e
    }
    return {flight, hotel, car}
  }
`;

const cassandraSchema = `-- Execution state
CREATE TABLE executions (
    namespace_id   UUID, workflow_id TEXT, run_id UUID,
    state          INT, next_event_id BIGINT,
    PRIMARY KEY ((namespace_id, workflow_id), run_id)
);

-- Event history (append-only, event sourced)
CREATE TABLE history_events (
    namespace_id   UUID, workflow_id TEXT, run_id UUID,
    event_id       BIGINT, event_type INT, data BLOB,
    PRIMARY KEY ((namespace_id, workflow_id, run_id), event_id)
) WITH CLUSTERING ORDER BY (event_id ASC);

-- Pending tasks with lease state for worker crash recovery
CREATE TABLE tasks (
    namespace_id   UUID, task_queue TEXT, task_type INT,
    task_id        BIGINT, scheduled_time TIMESTAMP,
    lease_owner    TEXT, lease_expiry TIMESTAMP,
    PRIMARY KEY ((namespace_id, task_queue, task_type), task_id)
);

-- Timers, bucketed by time to avoid an unbounded namespace partition
CREATE TABLE timers (
    namespace_id   UUID, bucket TEXT, fire_time TIMESTAMP,
    workflow_id TEXT, timer_id TEXT,
    PRIMARY KEY ((namespace_id, bucket), fire_time, workflow_id, timer_id)
) WITH CLUSTERING ORDER BY (fire_time ASC);`;

const versioning = `function processOrder(order) {
  payment = executeActivity(ChargeCard, order)

  version = workflow.getVersion("add-fraud-check", 1, 2)
  if (version >= 2) {
    executeActivity(FraudCheck, order)  // NEW step in v2
  }

  shipment = executeActivity(CreateShipment, order)
}`;

const activityKey = `key = sha256(workflow_id + run_id + activity_id)
POST /charge { idempotency_key: "abc123" }`;

const temporalApi = `interface OrderInput {
  orderId: string;
  customerId: string;
}

interface OrderStatus {
  state: "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
}

interface OrderResult {
  status: "success" | "failed";
}

type WorkflowId = string;

interface StartWorkflowOptions {
  workflowId: WorkflowId;
  taskQueue: string;
  workflowIdReusePolicy?: "ALLOW_DUPLICATE" | "REJECT_DUPLICATE";
}

interface WorkflowHandle<TResult> {
  query<T>(name: string): Promise<T>;
  signal(name: string, payload: unknown): Promise<void>;
  result(): Promise<TResult>;
}

interface WorkflowClient {
  start<TInput, TResult>(
    workflow: string,
    options: StartWorkflowOptions,
    input: TInput,
  ): Promise<WorkflowHandle<TResult>>;
}

const handle = await client.start<OrderInput, OrderResult>("ProcessOrder", {
  workflowId: "order-42",
  taskQueue: "order-processing",
  workflowIdReusePolicy: "REJECT_DUPLICATE",
}, {
  orderId: "order-42",
  customerId: "cust-123",
});

const status = await handle.query<OrderStatus>("getStatus");
await handle.signal("cancelOrder", { reason: "customer_requested" });
const result = await handle.result();`;



const kafkaEventDesign = `workflow-visibility-events:
  partitions: 64
  partition_key: workflow_id
  events: [WorkflowExecutionStarted, Completed, Failed, TimedOut, Cancelled]
  retention: 30 days (ops dashboards + billing meter)
  producers: Temporal server components after the corresponding history append
  consumers: [observability stack, SLA alerting, cost attribution]

activity-task-events:
  purpose: External operational telemetry only, because worker task dispatch still uses Temporal task queues
  partitions: 128
  partition_key: task_queue
  events: [ActivityTaskScheduled, Started, Completed, Failed, TimedOut]
  consumers: [worker autoscaling, retry alerting, retry policy tuning]`;

export const content: ProblemContent = {
  slug: "103-workflow-orchestration-temporal",
  quickCard: {
    kind: "hld",
    archetype: "Durable execution by event sourcing. A new worker replays append-only history through deterministic workflow code, while side effects live in at least once activities.",
    decisions: [
      { choice: "Append-only event history in Cassandra as workflow state", why: "A replacement worker replays from event 1 and skips finished activities. Kafka only fans out visibility events." },
      { choice: "Deterministic workflow code with all I/O in activities", why: "Random values, wall clock reads or direct calls would diverge from recorded history during replay." },
      { choice: "Idempotency key from workflow_id, run_id and activity_id", why: "Leaving out the attempt number keeps every retry on one key, so the downstream returns the prior result." },
      { choice: "Saga compensation as try/catch in workflow code", why: "Rollback stays in one auditable definition, and Temporal retries compensations even if a worker dies." },
      { choice: "`getVersion` for deploys with workflows in flight", why: "Running v1 executions skip the new FraudCheck step while new starts run it." },
    ],
    numbers: [
      { label: "concurrent workflows", value: "100K" },
      { label: "peak workflow starts per second", value: "10K" },
      { label: "workflow start latency", value: "< 100ms p99" },
      { label: "history growth if peak is sustained", value: "~86 TB/day" },
    ],
    failures: [
      { what: "Worker dies after the charge but before the result is recorded", fix: "Temporal retries the activity, and the stable idempotency key makes the payment service return the earlier result." },
      { what: "Cassandra write latency spikes and event appends time out", fix: "Backpressure or reject new durable writes, let clients retry with stable identity, then scale the cluster and clear compaction backlog." },
      { what: "A poison pill workflow retries forever", fix: "Fail or terminate after the retry policy, route a diagnostic event to an operator queue, then fix the activity and deploy." },
    ],
    followUps: [
      "History reaches 50,000 events and replay slows down. What do you do?",
      "When would you choose Step Functions or Kafka choreography instead?",
      "How do you stop a client retry from starting two workflows for one order?",
    ],
  },
  category: "infrastructure",
  difficulty: "hard",
  companies: ["Temporal", "Uber", "Netflix", "Stripe"],
  relatedConcepts: ["11-distributed-transactions-2pc-vs-saga", "30-microservices-patterns-strangler-saga-outbox", "31-system-design-interview-patterns", "17-message-queues-fundamentals"],
  seniorDepth: {
    "slug": "103-workflow-orchestration-temporal",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch75": "In this platform infrastructure question, staff interviewers expect durable execution via event replay, saga compensation, workflow versioning, and build vs buy tradeoffs between Temporal and Step Functions.",
      "arch50": "Understand orchestration vs choreography and when sagas beat event chains."
    },
    "preamble": {
      "prompt": "Design a workflow orchestration engine that coordinates multi step, long running business processes across distributed services. Workflows must survive crashes, restarts, and deployments.",
      "clarifyingQuestions": [
        {
          "question": "How long do workflows run: minutes, days, or months?",
          "why": "Timers and human approval signals require durable state, not just a job queue."
        },
        {
          "question": "Do we need compensation (saga rollback) or is retry enough?",
          "why": "Use sagas for transactions that span multiple services. Use simple retries for idempotent single-step failures."
        },
        {
          "question": "Build from scratch or use Temporal/Cadence?",
          "why": "Staff candidates should discuss both approaches and explain why most product teams buy unless workflow orchestration itself is a core platform capability."
        },
        {
          "question": "What are the activity failure semantics: at least once or exactly-once side effects?",
          "why": "Activities run at least once, so side effects need stable idempotency keys. Workflow decisions are deterministically reconstructed from history during replay."
        }
      ],
      "inScope": [
        "Durable execution via event sourced replay",
        "Activity dispatch with retry policies",
        "Saga compensation pattern",
        "Workflow versioning for safe deploys"
      ],
      "outOfScope": [
        "Full Temporal server implementation details (discuss architecture)",
        "UI/workflow designer (assume code based workflows)",
        "High-throughput periodic job scheduling"
      ],
      "assumptions": [
        "100K concurrent workflows, 10K peak starts/sec",
        "Workflows span seconds to months (timers, human approval)",
        "Activities call external services (payments, shipping, email)"
      ]
    },
    "probes": [
      {
        "question": "Explain durable execution: what happens when the worker crashes mid-workflow?",
        "answer": "Workflow code is deterministic. Every decision is recorded as an event in append-only history. On crash, a new worker replays history from event 1, re-executes the workflow code, matches commands against recorded history, skips completed activities, and resumes at the first incomplete step because the history is the authoritative workflow state.",
        "level": "staff"
      },
      {
        "question": "Activities execute with at least once semantics: how do you prevent double-charging?",
        "answer": "Use a stable idempotency key = hash(workflow_id + run_id + activity_id). Do not include attempt_number, so every retry reuses the same downstream key. Downstream stores the key and result for 24h or longer when the retry and recovery window requires it. A duplicate request returns the prior result without repeating the side effect. Non-retryable errors such as HTTP 400 fail immediately, while retryable errors such as HTTP 503 use exponential backoff.",
        "level": "senior"
      },
      {
        "question": "With 10,000 in flight workflows running v1 code, you deploy v2 with a new step. What happens?",
        "answer": "getVersion('add-fraud-check', 1, 2): in flight v1 workflows get version=1 and skip the new step. New workflows get version=2 and run FraudCheck. After all v1 executions complete, remove the version check in v3. Never change event history semantics for existing workflows.",
        "level": "staff"
      },
      {
        "question": "Temporal vs Step Functions vs Kafka choreography?",
        "answer": "Temporal uses code first durable replay, long timers, and saga rollbacks inside standard try/catch blocks, making it ideal for complex multi step flows. AWS Step Functions is managed and AWS native, with Standard Workflows supporting executions of up to 1 year and a hard limit of 25,000 history events per execution. Kafka choreography provides loose coupling, but compensation logic is scattered across consumers and hard to debug. Use orchestration for critical business flows, and choreography for decoupled notifications and analytics.",
        "level": "staff"
      },
      {
        "question": "When workflow history grows to 50,000 events, what breaks?",
        "answer": "Replay latency increases because the worker must replay all events on every decision. Use Continue-As-New to close the current run and start a fresh run with the same workflow_id while carrying forward the required state. Continue-As-New keeps active history bounded, while archival and retention policies handle completed histories. Temporal logs a warning at 10,240 events or 10 MB and terminates the run at the hard limit of 51,200 events or 50 MB, so alert when event count exceeds 10,000.",
        "level": "staff"
      },
      {
        "question": "When would you NOT use a workflow engine?",
        "answer": "Simple request-response flows should use an API. Fire-and-forget asynchronous work should use a queue. Short periodic jobs should use a scheduler. Workflow engine overhead is usually not justified for fewer than 3 steps or sub-second flows unless durable retries, timers, or compensation are themselves requirements.",
        "level": "senior"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Database and cron with manual recovery",
        "description": "Store workflow state in DB rows and use a cron worker to poll for the next step. A crash can require manual recovery or can create duplicate runs.",
        "components": [
          "PostgreSQL state table",
          "Cron worker",
          "Manual runbooks"
        ],
        "trigger": "Partial failures require engineering intervention, and the design cannot scale cleanly past 1K concurrent workflows"
      },
      {
        "phase": "Phase 2: Queue-based saga choreography",
        "description": "Each step publishes an event to the next consumer, with compensation implemented through compensating events. End-to-end debugging becomes difficult.",
        "components": [
          "Kafka",
          "Compensating events",
          "Distributed tracing"
        ],
        "trigger": "Compensation logic is scattered, creating a need for centralized workflow visibility"
      },
      {
        "phase": "Phase 3: Dedicated workflow engine (Temporal and Cadence)",
        "description": "Code-defined workflows with durable replay. Centralized saga logic. Full history for debugging.",
        "components": [
          "Temporal server",
          "History shards",
          "Matching service",
          "Worker fleet",
          "Visibility (Elasticsearch)"
        ],
        "trigger": "Business requires an audit trail, human approval, and safe deploys with in flight workflows"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Workflow start latency",
          "target": "< 100ms p99",
          "rationale": "User-facing flows start synchronously"
        },
        {
          "metric": "Activity dispatch latency",
          "target": "< 50ms p99",
          "rationale": "Worker polling and task scheduling overhead"
        },
        {
          "metric": "Workflow decision latency",
          "target": "< 10ms p99",
          "rationale": "Deterministic workflow tasks should remain fast so replay does not become the bottleneck."
        },
        {
          "metric": "Acknowledged workflow state loss",
          "target": "0%",
          "rationale": "A workflow start is acknowledged only after its history satisfies the configured durable replication policy"
        },
        {
          "metric": "Visibility query latency",
          "target": "< 2s p99",
          "rationale": "Operational search and debugging use the visibility index"
        }
      ],
      "incidents": [
        {
          "scenario": "History shard overloaded (hot workflow type)",
          "detection": "Workflow task schedule latency p99 > 500ms, and shard CPU is pegged",
          "mitigation": "Scale history service nodes, rate-limit workflow starts per namespace, and use a planned shard-count migration only when required by the deployment architecture"
        },
        {
          "scenario": "Poison pill workflow infinite retry",
          "detection": "A single workflow_id accumulates events while worker CPU rises during replay",
          "mitigation": "Fail or terminate the workflow after the configured retry policy, emit a diagnostic event to the configured operator queue for manual review, fix the activity code, and deploy safely with getVersion when workflow semantics change"
        },
        {
          "scenario": "Cassandra write latency spike",
          "detection": "Workflow start errors increase and event append operations time out",
          "mitigation": "Backpressure or reject new durable writes until the history store recovers, while clients retry with stable request identity. Do not rely on unbounded in-memory queues for durability. Scale the Cassandra cluster and check compaction backlog"
        }
      ],
      "costDrivers": [
        "Event history storage: ~86 TB/day if the 10K peak starts/sec rate is sustained under the planning model. Use Continue-As-New to bound active history, then apply retention and archival policies.",
        "Worker fleet: workflow workers are CPU-bound during replay, while activity workers are I/O-bound",
        "Elasticsearch visibility index size"
      ],
      "multiRegion": "Namespace-per-region initially. Global workflows can accept higher latency for cross-region history writes, or use region-local workflows with cross-region signals. The canonical durability model uses Cassandra multi DC replication with replay workers in a standby region. PostgreSQL remains a valid alternative history store for deployments that prefer relational persistence."
    }
  },
  title: "Design a Workflow Orchestration Engine (like Temporal/Cadence)",
  order: 103,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer how long workflows run (whether seconds, days, or months with human approval signals) and whether saga compensation is required or simple retry suffices. Contrast with a job queue early so they know you understand durable execution is a fundamentally different problem.</p>
          <ul>
            <li><strong>Long-running, multi step workflows</strong> spanning seconds to months</li>
            <li><strong>Durable execution</strong>: workflow state survives crashes, restarts, deployments</li>
            <li><strong>Activity tasks</strong>: individual units of work executed by workers</li>
            <li><strong>Timers and sleep</strong>: workflow.sleep(Duration.ofDays(30))</li>
            <li><strong>Retry policies</strong>: automatic retry with configurable backoff</li>
            <li><strong>Saga pattern</strong>: compensating transactions for distributed rollback</li>
            <li><strong>Child workflows</strong>: compose workflows hierarchically</li>
            <li><strong>Signals and queries</strong>: send events TO or read state FROM running workflows</li>
            <li><strong>Versioning</strong>: update workflow code without breaking in flight executions</li>
            <li><strong>Visibility</strong>: search, filter, monitor workflows by custom attributes</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will stress-test the distinction between deterministic workflow replay and at least once activity side effects. They will also probe what happens when you deploy new workflow code while 10,000 in flight executions are still running, which is precisely what getVersion() resolves.</p>
          <ul>
            <li><strong>Durability</strong>: 100% of acknowledged workflow state must survive infrastructure failures through the configured durable history store.</li>
            <li><strong>Scalability</strong>: 100K+ concurrent workflows and 10K peak starts/sec.</li>
            <li><strong>Low Latency</strong>: Activity dispatch targets &lt; 50ms p99, and workflow decisions target &lt; 10ms p99.</li>
            <li><strong>Effectively Once Side Effects</strong>: Workflow decisions are deterministically reconstructed from history during replay, while activities run at least once and require idempotent handlers.</li>
            <li><strong>High Availability</strong>: Target 99.99% availability because prolonged workflow service unavailability can block critical business processes.</li>
            <li><strong>Observability</strong>: Full audit trail of every state transition</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>Event history storage grows with every workflow step. If the 10,000 workflow starts per second peak rate were sustained, approximately 86 TB/day of history would be generated and would become the dominant cost driver. The 100,000 concurrent workflow figure is a separate capacity target, while the 5-minute duration assumption implies about 333 average starts per second under steady state. Size Cassandra or PostgreSQL for append-only writes and plan retention policies early.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>In the interview, draw three distinct roles: Temporal Server components for Frontend, History, Matching, and Visibility, workflow workers for deterministic replay, and activity workers for side effects. The server never executes your business logic. It schedules tasks, persists history, and exposes workflow state to the visibility layer.</p>
          <p>Every workflow decision is recorded as an append-only event in the durable history store. The canonical design uses Cassandra, while PostgreSQL is a valid alternative. On worker crash, a new worker replays history from event 1, skips completed activities using the recorded results, and resumes at the first incomplete step. Separate execution metadata may still exist for task management and indexing, but it is not the authoritative workflow state.</p>
          <p>Activities call external services such as payments, shipping, and email, and run at least once. Side effects must be idempotent through stable keys. Workflow decisions are deterministically reconstructed from history during replay, while Kafka only fans out visibility events to external systems and is not the source of truth. Use a stable workflow ID and explicit reuse policy so client retries do not create duplicate workflows.</p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Explain that workflow code must be deterministic. It should not use random numbers, direct wall-clock reads, or direct I/O. Temporal APIs provide deterministic time and signal handling, while Activities own external side effects and run at least once. This split is the first thing staff interviewers probe.</p>
          </div>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>How Durable Execution Works: The Core Innovation</h3>
            <p>Durable execution via event replay is Temporal&apos;s core innovation. Walk through replay first, then explain saga compensation, human approval through Signals, and workflow versioning. Draw the server components after the replay model is clear.</p>
            <CodeBlock language="javascript" code={`// Traditional approach (stateless service):

  function processOrder(order) {
    payment = chargeCard(order)         // Process crashes here
    shipment = createShipment(order)    // Never reached
  }
  // On crash: partial state remains, requiring manual DB recovery

// Temporal approach (durable execution):

  function processOrder(order) {
    payment = workflow.executeActivity(ChargeCard, order)     // Step 1
    shipment = workflow.executeActivity(CreateShipment, order) // Step 2
  }
  // On crash: Temporal replays history, returns the recorded ChargeCard result,
  // and resumes execution at step 2 without re-running the completed activity}`} />
            <FlowList items={[
              { title: "Replay the recorded history", children: <>The worker replays the event history shown below. Workflow execution paused after the recorded <code>ChargeCard</code> result.</> },
              { title: "Re-execute deterministic code", children: <>The recorded <code>ChargeCard</code> result is consumed from history, while <code>createShipment</code> emits the new command.</> },
              { title: "Schedule the next activity", children: <>The worker returns <code>ScheduleActivityTask(CreateShipment)</code>.</> },
            ]} />
            <CodeBlock language="jsonl" code={replayHistory} />
            <p><strong>Critical rule:</strong> Workflow code must be deterministic. Do not use <code>random()</code>, direct wall-clock reads, or direct I/O calls. Use Temporal workflow APIs for time and signals. All external side effects execute through registered activities.</p>
          </section>

          <section>
            <h3>Event History (Event-Sourced State)</h3>
            <p>The event history is the authoritative workflow state. Separate execution metadata can still support indexing, task management, and leases. Show a concrete event sequence so your interviewer sees replay mechanics rather than an abstract concept.</p>
            <p>Every workflow execution is an append-only event log:</p>
            <CodeBlock language="jsonl" code={eventHistory} />
            <p>This history is the authoritative logical workflow state. Execution metadata may still live in separate tables for indexing, leases, and task management.</p>
          </section>

          <section>
            <h3>2.5 PB History Retention and Archival</h3>
            <p>If the 10,000 workflow starts per second peak rate were sustained, history storage would become the dominant cost. Continue-As-New, archival, and retention controls are mandatory operational requirements.</p>
            <p>
              If the 10,000 workflow starts/sec peak rate were sustained, event history grows ~86 TB/day, reaching ~2.5 PB over a 30-day retention window.
              Continue-As-New starts a fresh run with the same Workflow ID when active history becomes too large, carrying forward the required state and keeping replay bounded.
              Archival moves completed histories older than 7 days to S3 or GCS object storage, while the visibility index retains search metadata.
              Cassandra tuning requires increasing compaction throughput with ConcurrentCompactors, separating history and visibility keyspaces, and monitoring SSTable count per shard.
              Without proactive history bounding, archival, and retention management, history storage cost dominates the entire platform budget.
            </p>
          </section>

          <section>
            <h3>Saga Pattern (Distributed Compensation)</h3>
            <p>Saga compensation belongs directly in workflow code as standard try/catch blocks rather than being scattered across message queues, because orchestration wins when rollback paths must remain auditable. See <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link> and <Link prefetch={false} href="/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox" className="content-internal-link">Microservices Patterns: Saga and Outbox</Link>.</p>
            <CodeBlock language="javascript" code={sagaPattern} />
            <p>Why better than choreography (event driven):</p>
            <ul>
              <li>Compensation logic stays in one workflow definition instead of being scattered across event consumers</li>
              <li>Temporal can retry compensation activities even when a worker crashes</li>
              <li>Compensation failures remain visible and can be retried or escalated without losing workflow history</li>
            </ul>
          </section>

          <section>
            <h3>Activity Idempotency (At-Least-Once Delivery)</h3>
            <p>Activities execute at least once by design. Idempotency keys must remain stable across retries rather than incorporating attempt numbers, which would otherwise cause duplicate operations.</p>
            <h4>Workflow Start Idempotency</h4>
            <FlowList items={[
              { title: "Choose stable identity", children: <>Choose a stable <code>workflow_id</code> for the business operation, for example <code>order-42</code>.</> },
              { title: "Set reuse behavior", children: "Start the workflow with an explicit workflow-ID reuse/conflict policy." },
              { title: "Retry safely", children: <>If the client retries the same start request, reuse the same <code>workflow_id</code> so the server does not create duplicate business workflows.</> },
            ]} />
            <p>Temporal guarantees at least once activity execution. If a worker crashes after the downstream side effect commits but before activity completion is recorded, Temporal may retry the activity.</p>
            <FlowList items={[
              { title: "Generate a stable key", children: <>Generate the key before calling the activity. Never include <code>attempt_number</code> because every retry must reuse the same key.</> },
              { title: "Pass the key downstream", children: "Send the idempotency key with the charge request." },
              { title: "Store the result", children: <>Downstream stores the key and result for TTL=24h or for the maximum retry/recovery window, whichever is longer.</> },
              { title: "Deduplicate retries", children: "A duplicate request returns the prior result with no duplicate side effect." },
            ]} />
            <CodeBlock language="http" code={activityKey} />
            <ContentTable
              headers={["Response", "Retry Behavior"]}
              rows={[
                { response: "HTTP 400", retryBehavior: "non_retryable because retrying will not resolve the client error" },
                { response: "HTTP 503", retryBehavior: "Retryable with exponential backoff because it is a transient failure" },
              ]}
            />
          </section>
          <section>
            <h3>Visibility Events (Kafka Fan-out)</h3>
            <p>Kafka is used for visibility fan-out rather than workflow durability. The append-only workflow history is the authoritative source of truth, so be careful not to conflate messaging queues with orchestration state. Learn more about queuing mechanics in <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queue Fundamentals</Link>.</p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
            <p>Temporal&apos;s source of truth is append-only event history in Cassandra or PostgreSQL, not Kafka. Kafka fans out visibility signals to external systems only.</p>
            <p>Starting a workflow goes from Client to Frontend to history write, then returns <code>run_id</code> with a &lt; 100ms target. Workers poll task queues. Activity side effects run outside workflow code and are isolated from deterministic workflow replay.</p>
          </section>

        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Temporal Client SDK (TypeScript example)</h3>
            <p>Temporal uses an SDK-first workflow programming model rather than a REST workflow interface. Demonstrate workflow start, query, signal, and result retrieval with stable workflow IDs and explicit reuse behavior for client retries. Workflow code must remain deterministic.</p>
            <CodeBlock language="typescript" code={temporalApi} />
          </section>
          <section>
            <h3>Temporal Server gRPC API</h3>
            <p>The server exposes workflow lifecycle and task polling operations over gRPC. Signals become durable workflow events, while Queries are read-only state reads that do not change workflow history. Application developers normally use the language SDK rather than calling these APIs directly.</p>
            <ContentTable
              headers={["gRPC Method", "Purpose"]}
              rows={[
                { grpcMethod: "StartWorkflowExecution", purpose: "Start a new workflow" },
                { grpcMethod: "SignalWorkflowExecution", purpose: "Send a signal" },
                { grpcMethod: "QueryWorkflow", purpose: "Query state" },
                { grpcMethod: "TerminateWorkflowExecution", purpose: "Force-terminate" },
                { grpcMethod: "RequestCancelWorkflowExecution", purpose: "Request graceful cancellation" },
                { grpcMethod: "ListWorkflowExecutions", purpose: "Search via visibility" },
                { grpcMethod: "GetWorkflowExecutionHistory", purpose: "Retrieve the full event history" },
                { grpcMethod: "PollWorkflowTaskQueue", purpose: "Worker long-poll for workflow tasks" },
                { grpcMethod: "PollActivityTaskQueue", purpose: "Worker long-poll for activities" },
              ]}
            />
          </section>

        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>Cassandra (History Store)</h3>
            <CodeBlock language="sql" code={cassandraSchema} />
          </section>
          <section>
            <h3>Elasticsearch (Visibility)</h3>
            <CodeBlock language="json" code={`{
  "namespace": "production",
  "workflow_id": "order-42",
  "workflow_type": "ProcessOrder",
  "status": "Running",
  "start_time": "2026-03-14T10:00:00Z",
  "custom_attributes": {
    "customer_id": "cust-789",
    "order_total": 299.99
  }
}`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <ContentTable headers={["Concern", "Solution"]} rows={[
          { concern: "Workflow worker crash", solution: "Task times out on the server, gets re-dispatched, and a new worker replays history to resume" },
          { concern: "Activity worker crash", solution: "Task times out and the server automatically schedules retries per the activity retry policy" },
          { concern: "Server node crash", solution: "History shards rebalance across surviving nodes while all state remains durable in Cassandra" },
          { concern: "DB unavailable", solution: "The server backpressures or rejects new durable writes until persistence recovers, while clients retry with stable request identity. It does not rely on unbounded in-memory queues for durability." },
          { concern: "Long activity timeout", solution: "Workers send periodic heartbeats every N seconds so the server can detect liveness and avoid treating healthy long running work as abandoned" },
          { concern: "Poison pill workflow", solution: "Retries back off until the configured policy is exhausted. The workflow then fails or is terminated, and a diagnostic event can be routed to an operator queue for inspection." },
          { concern: "Versioning during deploy", solution: "Use getVersion() to route in flight workflows through legacy paths while new workflows use updated code" },
        ]} />
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Payload Size, Tenant Isolation, and Fairness</h3>
            <p>Keep workflow inputs, activity results, and signals small because large payloads inflate history size and replay cost. Store large documents in object storage and keep only durable references in workflow state. Enforce namespace quotas for workflow starts, concurrent executions, and task queue backlog so one tenant cannot starve others. Apply authentication, namespace scoped authorization, encryption in transit and at rest, and audit logging because workflow inputs and history can contain sensitive business data.</p>
          </section>

          <section>
            <h3>Production Patterns</h3>
            <p>In order processing pipelines, the workflow sequentially validates the order, reserves inventory, charges payment, schedules shipment, and dispatches customer notifications, executing a compensating saga if any intermediate step fails.</p>
            <p>For user onboarding journeys, the workflow creates the account, sends a welcome email, sleeps for 3 days, sends an interactive tutorial, sleeps for 7 days, and delivers a promotional offer.</p>
            <p>In subscription billing loops, the engine executes monthly recurring charges, retrying up to 3 times over 7 days upon failure, and automatically cancels the subscription if payments remain uncollectible.</p>
            <p>For human approval, an expense report workflow submits the request, pauses indefinitely until an external approval signal arrives via webhook, and then either reimburses or rejects the transaction.</p>
          </section>

          <section>
            <h3>Temporal vs Saga with Events (Choreography vs Orchestration)</h3>
            <p>Choreography scatters workflow logic and error compensations across disparate microservices, making end-to-end status invisible and distributed rollbacks notoriously complex to trace. In contrast, orchestration via Temporal centralizes control flow into readable sequential code, wraps compensation logic inside standard try/catch blocks, preserves immutable audit history, guarantees transition ordering, and remains fully unit-testable. In practice, production platforms use orchestration for critical business transactions, while reserving decoupled event choreography for asynchronous notifications and analytical fan-out.</p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Use the deeper storage, versioning, and scaling material when the interviewer probes staff-level concerns.</p>
                <ul className="minute-cut-list">
                  <li>Define durable execution and why ordinary queues do not provide it (5 min)</li>
                  <li>Contrast Temporal orchestration with Kafka choreography (6 min)</li>
                  <li>Model each business step as an idempotent Activity with a retry policy (5 min)</li>
                  <li>Show compensation explicitly with a concrete saga rollback path (5 min)</li>
                  <li>Explain human approval through Signals without holding worker threads (4 min)</li>
                </ul>
              </li>
              <li>Define the problem as durable execution: workflows that survive process crashes, network failures, and rollouts without losing state.</li>
              <li>Contrast orchestration (centralized flow via Temporal) with choreography (decentralized Kafka events) using <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link> framing.</li>
              <li>Model each step as an idempotent Activity with configurable retry policies. Because Temporal replays history, side effects must be safe to repeat.</li>
              <li>Show compensation explicitly: <code>try {'{'} charge {'}'} catch {'{'} refund {'}'}</code>, because interviewers want to see concrete rollback paths rather than just the happy path.</li>
              <li>Cover human approval via Signals, where a workflow waits days for an approval event without holding worker threads or polling a database.</li>
              <li>Address workflow versioning for zero downtime deploys by pinning running instances to old code paths while new executions use updated logic.</li>
              <li>Quantify timeout budgets: activity start-to-close timeout, schedule-to-start timeout, and heartbeat timeout for long running tasks.</li>
              <li>Common pitfall: hand-rolling saga logic with Kafka consumers and cron reconciliation, because it quickly becomes unmaintainable without durable state and replay guarantees. Contrast with a dedicated <Link prefetch={false} href="/system-design/problems/28-distributed-job-scheduler" className="content-internal-link">Distributed Job Scheduler</Link> when only periodic execution is required.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Temporal vs Airflow vs AWS Step Functions</h3>
            <ContentTable
              headers={["Dimension", "Temporal", "Airflow", "Step Functions"]}
              rows={[
                { dimension: "Execution model", temporal: "Durable functions", airflow: "DAG scheduler", stepFunctions: "State machine (JSON)" },
                { dimension: "Replay", temporal: "Full event sourced replay", airflow: "Re-run whole task", stepFunctions: "Re-drive from failed state" },
                { dimension: "Long-running", temporal: "Timers up to years", airflow: "Task timeout limits", stepFunctions: "Standard: up to 1 year" },
                { dimension: "Saga/compensation", temporal: "Built-in via code", airflow: "Manual compensation", stepFunctions: "Catch + rollback" },
                { dimension: "Developer model", temporal: "Code (Go/Java/TS)", airflow: "Python DAGs", stepFunctions: "Amazon States Language (JSON)" },
              ]}
            />
            <p>Temporal shines when:</p>
            <ul>
              <li>The flow has more than three distinct steps across services.</li>
              <li>Steps require granular retry and compensation logic.</li>
              <li>The execution spans minutes to months with durable timers or human approval.</li>
              <li>You require complete audit visibility into every state transition.</li>
              <li>You want workflow logic written in real code rather than YAML configurations.</li>
            </ul>
          </section>

          <section>
            <h3>Workflow Versioning for Zero Downtime Deploys</h3>
            <p>Suppose 10,000 workflows are running <code>processOrder</code> v1 and v2 adds a new step. Temporal&apos;s <code>getVersion()</code> handles the in flight v1 workflows:</p>
            <CodeBlock language="javascript" code={versioning} />
            <p>In flight v1 workflows get version 1 and skip <code>FraudCheck</code>. New workflows get version 2 and run <code>FraudCheck</code>. Eventually all v1 workflows complete, so you can remove the version check in v3.</p>
          </section>

          <section>
            <h3>When to Use Temporal vs Other Approaches</h3>
            <ContentTable headers={["Approach", "Use When", "Don't Use When"]} rows={[
              { approach: "Temporal", use: "Multi-step, long running, retry/compensation", dont: "Simple request-response" },
              { approach: "Kafka + Consumers", use: "Event-driven, fan-out, decoupled", dont: "Request-response or saga" },
              { approach: "Step Functions", use: "AWS native, managed state machines, simple DAGs", dont: "Very high workflow scale or complex code first logic" },
              { approach: "Choreography (events)", use: "Loose coupling, simple flows", dont: "Complex compensation, visibility" },
            ]} />
          </section>
        </div>
      ),
    },
  ],
};