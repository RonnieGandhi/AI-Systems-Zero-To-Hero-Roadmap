import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Concurrent workflows", calculation: "Given (peak load assumption)", value: "100K" },
  { metric: "Workflow starts / sec", calculation: "From Workflow starts / day ÷ 86400 (+ peak factor in value)", value: "10K" },
  { metric: "Activity dispatches / sec", calculation: "From Activity dispatches / day ÷ 86400 (+ peak factor in value)", value: "50K" },
  { metric: "Avg activities per workflow", calculation: "Given (typical workload assumption)", value: "10" },
  { metric: "Avg workflow duration", calculation: "Given (typical workload assumption)", value: "5 minutes (some: months)" },
  { metric: "Event history per workflow", calculation: "avg 50 events × 2 KB", value: "100 KB" },
  { metric: "Total history storage", calculation: "Given", value: "~86 TB/day" },
  { metric: "History retention (30 days)", calculation: "Given", value: "~2.5 PB" },
];

const durableExecution = `Traditional approach (stateless service):
  function processOrder(order) {
    payment = chargeCard(order)         // Process crashes here
    shipment = createShipment(order)    // Never reached
  }
  // On crash: partial state remains, requiring manual DB recovery

Temporal approach (durable execution):
  function processOrder(order) {
    payment = workflow.executeActivity(ChargeCard, order)     // Step 1
    shipment = workflow.executeActivity(CreateShipment, order) // Step 2
  }
  // On crash: Temporal replays history, skips ChargeCard (already completed),
  // and resumes execution directly at step 2

HOW THIS WORKS:
  1. Worker replays event history:
     Event 1: WorkflowExecutionStarted
     Event 2: ActivityTaskScheduled (ChargeCard)
     Event 3: ActivityTaskCompleted (result: {payment_id: "pay_123"})
     Workflow execution paused; history recorded up to here
  2. Worker re-executes code: chargeCard returns cached result; createShipment emits NEW command
  3. Worker returns command: ScheduleActivityTask(CreateShipment)

CRITICAL RULE: Workflow code must be DETERMINISTIC
  No random(), no System.currentTimeMillis(), and no direct I/O calls
  All side effects must execute through registered activities`;

const eventHistory = `Every workflow execution is an append-only event log:

  Event 1:  WorkflowExecutionStarted     {input: {orderId: "42"}}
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
  Event 44: WorkflowExecutionCompleted   {result: {status: "success"}}

This log IS the workflow state. No separate database.`;

const sagaPattern = `Problem: Book a trip = Flight + Hotel + Car Rental (3 services)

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

Why better than choreography (event-driven):
  - Compensation logic in ONE place, sequential code not event chains
  - Temporal guarantees compensation runs even if worker crashes`;

const cassandraSchema = `-- Execution state
CREATE TABLE executions (
    namespace_id   UUID, workflow_id TEXT, run_id UUID,
    state          INT, next_event_id BIGINT,
    PRIMARY KEY ((namespace_id, workflow_id), run_id)
);

-- Event history (append-only, event-sourced)
CREATE TABLE history_events (
    namespace_id   UUID, workflow_id TEXT, run_id UUID,
    event_id       BIGINT, event_type INT, data BLOB,
    PRIMARY KEY ((namespace_id, workflow_id, run_id), event_id)
) WITH CLUSTERING ORDER BY (event_id ASC);

-- Pending tasks
CREATE TABLE tasks (
    namespace_id   UUID, task_queue TEXT, task_type INT,
    task_id        BIGINT, scheduled_time TIMESTAMP,
    PRIMARY KEY ((namespace_id, task_queue, task_type), task_id)
);

-- Timers
CREATE TABLE timers (
    namespace_id   UUID, fire_time TIMESTAMP,
    workflow_id TEXT, timer_id TEXT,
    PRIMARY KEY ((namespace_id), fire_time, workflow_id, timer_id)
) WITH CLUSTERING ORDER BY (fire_time ASC);`;

const versioning = `Problem: 10,000 workflows running processOrder v1.
  Deploy v2 (added new step). How to handle in-flight v1 workflows?

Solution: Temporal's getVersion()
  function processOrder(order) {
    payment = executeActivity(ChargeCard, order)
    
    version = workflow.getVersion("add-fraud-check", 1, 2)
    if (version >= 2) {
      executeActivity(FraudCheck, order)  // NEW step in v2
    }
    
    shipment = executeActivity(CreateShipment, order)
  }

  In-flight v1 workflows: getVersion returns 1 → skip FraudCheck
  New workflows: getVersion returns 2 → run FraudCheck
  
  Eventually all v1 workflows complete, so you can remove the version check in v3`;

const activityIdempotency = `Problem: Temporal guarantees at-least-once activity execution.
  If worker crashes mid-activity, Temporal retries, which means side effects could run twice without safeguards.

Idempotency Key Pattern:
  1. Generate key before calling activity (MUST be stable across retries:
     do NOT include attempt_number, or every retry would re-charge):
     key = sha256(workflow_id + run_id + activity_id)
  2. Pass key to downstream: POST /charge { idempotency_key: "abc123" }
  3. Downstream stores (key -> result) for TTL=24h
  4. Duplicate request returns cached result with no re-charge

Non-retryable errors:
  HTTP 400: non_retryable (retrying will not resolve the client error)
  HTTP 503: retryable with exponential backoff (transient failure)`;

const temporalVsOthers = `| Dimension | Temporal | Airflow | Step Functions |
|---|---|---|---|
| Execution model | Durable functions | DAG scheduler | State machine (JSON) |
| Replay | Full event-sourced replay | Re-run whole task | Re-drive from failed state |
| Long-running | Timers up to years | Task timeout limits | Heartbeat timers |
| Saga/compensation | Built-in via code | Manual compensation | Catch + rollback |
| Developer model | Code (Go/Java/TS) | Python DAGs | JSON/YAML |

Temporal shines when:
  1. The flow has more than three distinct steps across services
  2. Steps require granular retry and compensation logic
  3. The execution spans minutes to months with durable timers or human approval
  4. You require complete audit visibility into every state transition
  5. You want workflow logic written in real code rather than YAML configurations`;

const temporalApi = `// Start a workflow
we, err := client.ExecuteWorkflow(ctx, client.StartWorkflowOptions{
    ID:        "order-42",
    TaskQueue: "order-processing",
}, ProcessOrder, orderInput)

// Query workflow state (synchronous)
var status OrderStatus
err = client.QueryWorkflow(ctx, "order-42", "", "getStatus", &status)

// Signal a running workflow
err = client.SignalWorkflow(ctx, "order-42", "", "cancelOrder", reason)

// Wait for result
var result OrderResult
err = we.Get(ctx, &result)`;



const kafkaEventDesign = `Topic: workflow-visibility-events
  Partitions: 64 (partition by workflow_id)
  Events: WorkflowExecutionStarted, Completed, Failed, TimedOut, Cancelled
  Retention: 30 days (ops dashboards + billing meter)
  Producers: Temporal Frontend after history append
  Consumers: observability stack, SLA alerting, cost attribution

Topic: activity-task-events
  Partitions: 128 (partition by task_queue)
  Events: ActivityTaskScheduled, Started, Completed, Failed, TimedOut
  Consumers: worker autoscaling, dead-letter alerting, retry policy tuning

Note: Temporal's source of truth is append-only event history in Cassandra or PostgreSQL,
  not Kafka. Kafka fans out visibility signals to external systems only.

Start workflow: Client -> Frontend -> history write -> return run_id (< 50ms)
  Workers poll task queues; activity side effects run outside workflow code (non-deterministic)`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "103-workflow-orchestration-temporal",
  category: "infrastructure",
  difficulty: "hard",
  companies: ["Temporal","Uber","Netflix","Stripe"],
  relatedConcepts: ["11-distributed-transactions-2pc-vs-saga","30-microservices-patterns-strangler-saga-outbox","31-system-design-interview-patterns","17-message-queues-fundamentals"],
  seniorDepth: {
  "slug": "103-workflow-orchestration-temporal",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch75": "In this platform infrastructure question, staff interviewers expect durable execution via event replay, saga compensation, workflow versioning, and build-vs-buy tradeoffs between Temporal and Step Functions.",
    "arch50": "Understand orchestration vs choreography and when sagas beat event chains."
  },
  "preamble": {
    "prompt": "Design a workflow orchestration engine that coordinates multi-step, long-running business processes across distributed services. Workflows must survive crashes, restarts, and deployments.",
    "clarifyingQuestions": [
      {
        "question": "How long do workflows run: minutes, days, or months?",
        "why": "Timers and human-in-the-loop signals require durable state, not just a job queue."
      },
      {
        "question": "Do we need compensation (saga rollback) or is retry enough?",
        "why": "Sagas for multi-service transactions; simple retry for idempotent single-step failures."
      },
      {
        "question": "Build from scratch or use Temporal/Cadence?",
        "why": "Staff candidates discuss both; most production teams buy unless you're a platform company."
      },
      {
        "question": "What are the activity failure semantics: at-least-once or exactly-once side effects?",
        "why": "Activities are at-least-once; side effects need idempotency keys. Workflow state is exactly-once via replay."
      }
    ],
    "inScope": [
      "Durable execution via event-sourced replay",
      "Activity dispatch with retry policies",
      "Saga compensation pattern",
      "Workflow versioning for safe deploys"
    ],
    "outOfScope": [
      "Full Temporal server implementation details (discuss architecture)",
      "UI/workflow designer (assume code-defined workflows)",
      "Cron scheduling (see the Distributed Job Scheduler problem for high-throughput cron execution)"
    ],
    "assumptions": [
      "100K concurrent workflows, 10K starts/sec",
      "Workflows span seconds to months (timers, human approval)",
      "Activities call external services (payments, shipping, email)"
    ]
  },
  "probes": [
    {
      "question": "Explain durable execution: what happens when the worker crashes mid-workflow?",
      "answer": "Workflow code is deterministic. Every decision is recorded as an event in append-only history. On crash, a new worker replays history from event 1, re-executing code but skipping completed activities by using cached results from history, and resumes at the first incomplete step, because the event log is the state itself.",
      "level": "staff"
    },
    {
      "question": "Activities execute with at-least-once semantics: how do you prevent double-charging?",
      "answer": "Idempotency key = hash(workflow_id + activity_id + attempt). Pass to downstream: POST /charge { idempotency_key }. Downstream stores key -> result for 24h TTL. Duplicate attempt returns cached result. Non-retryable errors (400) fail immediately; retryable (503) use exponential backoff.",
      "level": "senior"
    },
    {
      "question": "With 10,000 in-flight workflows running v1 code, you deploy v2 with a new step. What happens?",
      "answer": "getVersion('add-fraud-check', 1, 2): in-flight v1 workflows get version=1 and skip the new step. New workflows get version=2 and run FraudCheck. After all v1 executions complete, remove the version check in v3. Never change event history semantics for existing workflows.",
      "level": "staff"
    },
    {
      "question": "Temporal vs Step Functions vs Kafka choreography?",
      "answer": "Temporal uses code-first durable replay, long timers, and saga rollbacks inside standard try/catch blocks, making it ideal for complex multi-step flows. Step Functions is AWS-native with a JSON state machine and a 25K/sec limit, best for simple DAGs. Kafka choreography provides loose coupling, but compensation logic is scattered across consumers and hard to debug. Use orchestration for critical business flows, and choreography for decoupled notifications and analytics.",
      "level": "staff"
    },
    {
      "question": "When workflow history grows to 50,000 events, what breaks?",
      "answer": "Replay latency increases because the worker must replay all events on every decision. Solution: use continue-as-new to start a fresh workflow with the same workflow_id, carrying forward state as input. Run compaction for completed workflows after their retention period, and alert when event count exceeds 10,000.",
      "level": "staff"
    },
    {
      "question": "When would you NOT use a workflow engine?",
      "answer": "Simple request-response (use API). Fire-and-forget async (use queue). Short cron jobs (use scheduler). Workflow engine overhead (history storage, replay CPU) isn't justified for < 3 steps or sub-second flows.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: Database and cron with manual recovery",
      "description": "State in DB rows. Cron polls for next step. On crash, manual intervention or duplicate runs.",
      "components": [
        "PostgreSQL state table",
        "Cron worker",
        "Manual runbooks"
      ],
      "trigger": "Partial failures require engineering intervention; can't scale past 1K concurrent workflows"
    },
    {
      "phase": "Phase 2: Queue-based saga choreography",
      "description": "Each step publishes event to next consumer. Compensation via compensating events. Hard to debug.",
      "components": [
        "Kafka",
        "Compensating events",
        "Distributed tracing"
      ],
      "trigger": "Compensation logic scattered; need visibility into workflow state"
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
      "trigger": "Business requires audit trail, human-in-the-loop, and safe deploys with in-flight workflows"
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
        "rationale": "Worker poll + schedule overhead"
      },
      {
        "metric": "Zero workflow state loss",
        "target": "100%",
        "rationale": "Event log durability via Cassandra quorum writes"
      },
      {
        "metric": "Visibility query latency",
        "target": "< 2s",
        "rationale": "Ops/debugging via Elasticsearch index"
      }
    ],
    "incidents": [
      {
        "scenario": "History shard overloaded (hot workflow type)",
        "detection": "Workflow task schedule latency p99 > 500ms; shard CPU pegged",
        "mitigation": "Increase shard count (requires migration); rate-limit workflow starts per namespace; scale history service nodes"
      },
      {
        "scenario": "Poison pill workflow infinite retry",
        "detection": "Single workflow_id accumulating events; worker CPU on replay",
        "mitigation": "Terminate workflow after max retries; dead-letter queue for manual review; fix activity code and redeploy with getVersion"
      },
      {
        "scenario": "Cassandra write latency spike",
        "detection": "Workflow start errors increase; event append timeout",
        "mitigation": "Temporal server queues writes; client retries; no state lost. Scale Cassandra cluster; check compaction backlog"
      }
    ],
    "costDrivers": [
      "Event history storage: ~86 TB/day at 10K starts/sec (plan compaction + retention)",
      "Worker fleet: workflow workers CPU-bound (replay); activity workers I/O-bound",
      "Elasticsearch visibility index size"
    ],
    "multiRegion": "Namespace-per-region initially. Global workflows: accept higher latency for cross-region history writes or use region-local workflows with cross-region signals. DR: Cassandra multi-DC replication; replay workers in standby region."
  }
} as any,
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
          <li><strong>Long-running, multi-step workflows</strong> spanning seconds to months</li>
          <li><strong>Durable execution</strong>: workflow state survives crashes, restarts, deployments</li>
          <li><strong>Activity tasks</strong>: individual units of work executed by workers</li>
          <li><strong>Timers and sleep</strong>: workflow.sleep(Duration.ofDays(30))</li>
          <li><strong>Retry policies</strong>: automatic retry with configurable backoff</li>
          <li><strong>Saga pattern</strong>: compensating transactions for distributed rollback</li>
          <li><strong>Child workflows</strong>: compose workflows hierarchically</li>
          <li><strong>Signals and queries</strong>: send events TO or read state FROM running workflows</li>
          <li><strong>Versioning</strong>: update workflow code without breaking in-flight executions</li>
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
          <p>Your interviewer will stress-test the distinction between deterministic workflow replay and at-least-once activity side effects. They will also probe what happens when you deploy new workflow code while 10,000 in-flight executions are still running, which is precisely what getVersion() resolves.</p>
          <ul>
          <li><strong>Durability</strong>: Zero state loss: survives any infrastructure failure</li>
          <li><strong>Scalability</strong>: 100K+ concurrent workflows, 10K+ starts/sec</li>
          <li><strong>Low Latency</strong>: Activity dispatch &lt; 50ms; workflow decision &lt; 10ms</li>
          <li><strong>Effectively-once side effects</strong>: Workflow state transitions are exactly-once via replay; activities run at-least-once with idempotent handlers</li>
          <li><strong>High Availability</strong>: 99.99%: unavailability blocks all business processes</li>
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
          <p>Event history storage grows with every workflow step. At 100,000 concurrent workflows, approximately 86 TB/day of history is your dominant cost driver. Size Cassandra or PostgreSQL for append-only writes and plan retention policies early.</p>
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
          <p>In the interview, draw three distinct roles: Temporal Server (history plus task queues), workflow workers (deterministic replay), and activity workers (side effects). The server never executes your business logic; instead, it schedules tasks and persists events.</p>
          <p>Every workflow decision is recorded as an append-only event in Cassandra or PostgreSQL. On worker crash, a new worker replays history from event 1, skipping completed activities and resuming execution at the first incomplete step without requiring a separate workflow state database.</p>
          <p>Activities call external services (payments, shipping, email) and run at-least-once. Side effects must be idempotent via stable keys; workflow state transitions are exactly-once via replay. Kafka fans out visibility events to ops dashboards but is not the source of truth.</p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Explain that workflow code must be deterministic, meaning no random numbers, no wall-clock reads without Temporal APIs, and no direct I/O. Activities own all side effects and run at-least-once; that split is the first thing staff interviewers probe.</p>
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
          <p>Durable execution via event sourcing is the core innovation. Walk through replay first, followed by saga compensation, and finally signals for human-in-the-loop approval. Versioning strategies are a common staff follow-up.</p>
          <section>
            <h3>How Durable Execution Works: The Core Innovation</h3>
            <p>Durable execution via event replay is Temporal&apos;s core innovation. Walk through what happens when a worker crashes mid-workflow before drawing the server components.</p>
            <CodeBlock language="text" code={durableExecution} />
          </section>

          <section>
            <h3>Event History (Event-Sourced State)</h3>
            <p>The event log is the workflow state itself, with no separate state table needed. Show a concrete event sequence so your interviewer sees replay mechanics rather than an abstract concept.</p>
            <CodeBlock language="text" code={eventHistory} />
          </section>

          <section>
            <h3>2.5 PB History Compaction & Archival</h3>
            <p>At 10,000 workflow starts per second, history storage becomes your dominant cost. Compaction and archival are not optional optimizations, but mandatory operational requirements.</p>
            <p>
              At 10,000 workflow starts/sec, event history grows ~86 TB/day, reaching ~2.5 PB over a 30-day retention window.
              Temporal compacts completed workflows: once a run finishes, the full event log is summarized into a single <code>WorkflowExecutionCompleted</code> checkpoint and intermediate events are eligible for deletion.
              Archival moves completed histories older than 7 days to S3 or GCS object storage, while the visibility index retains search metadata.
              Cassandra tuning requires increasing compaction throughput with ConcurrentCompactors, separating history and visibility keyspaces, and monitoring SSTable count per shard.
              Without proactive compaction and archival, history storage cost dominates the entire platform budget.
            </p>
          </section>

          <section>
            <h3>Saga Pattern (Distributed Compensation)</h3>
            <p>Saga compensation belongs directly in workflow code as standard try/catch blocks rather than being scattered across message queues, because orchestration wins when rollback paths must remain auditable. See <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link> and <Link prefetch={false} href="/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox" className="content-internal-link">Microservices Patterns: Saga and Outbox</Link>.</p>
            <CodeBlock language="text" code={sagaPattern} />
          </section>

          <section>
            <h3>Activity Idempotency (At-Least-Once Delivery)</h3>
            <p>Activities execute at-least-once by design. Idempotency keys must remain stable across retries rather than incorporating attempt numbers, which would otherwise cause duplicate operations.</p>
            <CodeBlock language="text" code={activityIdempotency} />
          </section>
          <section>
            <h3>Visibility Events (Kafka Fan-out)</h3>
            <p>Kafka is used for visibility fan-out rather than workflow durability. The append-only history in Cassandra is the authoritative source of truth, so be careful not to conflate messaging queues with orchestration state. Learn more about queuing mechanics in <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queue Fundamentals</Link>.</p>
            <CodeBlock language="text" code={kafkaEventDesign} />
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
          <p>Temporal&apos;s API is SDK-first (supporting Go, Java, and TypeScript) rather than REST. Demonstrate <code>ExecuteWorkflow</code>, <code>SignalWorkflow</code>, and activity stubs. Interviewers care that workflow code is deterministic with no random seeds or unmanaged system clocks.</p>
          <section>
            <h3>Temporal Client SDK (Go example)</h3>
            <CodeBlock language="go" code={temporalApi} />
          </section>
          <section>
            <h3>Temporal Server gRPC API</h3>
            <CodeBlock language="text" code={`StartWorkflowExecution          Start new workflow
SignalWorkflowExecution         Send signal
QueryWorkflow                   Query state
TerminateWorkflowExecution      Force-terminate
RequestCancelWorkflowExecution  Request graceful cancellation
ListWorkflowExecutions          Search via visibility
GetWorkflowExecutionHistory     Full event history
PollWorkflowTaskQueue           Worker long-poll for workflow
PollActivityTaskQueue           Worker long-poll for activities`} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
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
          { concern: "DB unavailable", solution: "The server queues incoming writes in memory while clients retry with backoff so no state is lost" },
          { concern: "Long activity timeout", solution: "Worker sends periodic heartbeats every N seconds to confirm liveness during long-running tasks" },
          { concern: "Poison pill workflow", solution: "Retries back off until reaching maximum attempts, then fail into a dead-letter queue for operator inspection" },
          { concern: "Versioning during deploy", solution: "Use getVersion() to route in-flight workflows through legacy paths while new workflows use updated code" },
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
            <h3>Production Patterns</h3>
            <p>In order processing pipelines, the workflow sequentially validates the order, reserves inventory, charges payment, schedules shipment, and dispatches customer notifications, executing a compensating saga if any intermediate step fails.</p>
            <p>For user onboarding journeys, the workflow creates the account, sends a welcome email, sleeps for 3 days, sends an interactive tutorial, sleeps for 7 days, and delivers a promotional offer.</p>
            <p>In subscription billing loops, the engine executes monthly recurring charges, retrying up to 3 times over 7 days upon failure, and automatically cancels the subscription if payments remain uncollectible.</p>
            <p>For human-in-the-loop approvals, an expense report workflow submits the request, pauses indefinitely until an external approval signal arrives via webhook, and then either reimburses or rejects the transaction.</p>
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
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>the problem as durable execution (5 min)</li>
                <li>orchestration (Temporal, centralized flow) vs… (6 min)</li>
                <li>Model each step as an idempotent Activity with… (5 min)</li>
                <li>compensation explicitly: try {'{'} charge {'}'} catch… (5 min)</li>
                <li>human-in-the-loop via Signals (4 min)</li>
              </ul>
            </li>
              <li>Define the problem as durable execution: workflows that survive process crashes, network failures, and rollouts without losing state.</li>
              <li>Contrast orchestration (centralized flow via Temporal) with choreography (decentralized Kafka events) using <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link> framing.</li>
              <li>Model each step as an idempotent Activity with configurable retry policies. Because Temporal replays history, side effects must be safe to repeat.</li>
              <li>Show compensation explicitly: <code>try {'{'} charge {'}'} catch {'{'} refund {'}'}</code>, because interviewers want to see concrete rollback paths rather than just the happy path.</li>
              <li>Cover human-in-the-loop via Signals, where a workflow waits days for an approval event without holding worker threads or polling a database.</li>
              <li>Address workflow versioning for zero-downtime deploys by pinning running instances to old code paths while new executions use updated logic.</li>
              <li>Quantify timeout budgets: activity start-to-close timeout, schedule-to-start timeout, and heartbeat timeout for long-running tasks.</li>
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
            <CodeBlock language="text" code={temporalVsOthers} />
          </section>

          <section>
            <h3>Workflow Versioning for Zero-Downtime Deploys</h3>
            <CodeBlock language="text" code={versioning} />
          </section>

          <section>
            <h3>When to Use Temporal vs Other Approaches</h3>
            <ContentTable headers={["Approach", "Use When", "Don't Use When"]} rows={[
              { approach: "Temporal", use: "Multi-step, long-running, retry/compensation", dont: "Simple request-response" },
              { approach: "Kafka + Consumers", use: "Event-driven, fan-out, decoupled", dont: "Request-response or saga" },
              { approach: "Step Functions", use: "AWS-native, < 25K/sec, simple DAGs", dont: "High throughput, complex logic" },
              { approach: "Choreography (events)", use: "Loose coupling, simple flows", dont: "Complex compensation, visibility" },
            ]} />
          </section>
        </div>
      ),
    },
  ],
};
