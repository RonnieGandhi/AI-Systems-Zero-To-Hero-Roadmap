import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "Concurrent workflows", value: "100K" },
  { metric: "Workflow starts / sec", value: "10K" },
  { metric: "Activity dispatches / sec", value: "50K" },
  { metric: "Avg activities per workflow", value: "10" },
  { metric: "Avg workflow duration", value: "5 minutes (some: months)" },
  { metric: "Event history per workflow", value: "avg 50 events × 2 KB = 100 KB" },
  { metric: "Total history storage", value: "~86 TB/day" },
  { metric: "History retention (30 days)", value: "~2.5 PB" },
];

const durableExecution = `Traditional approach (stateless service):
  function processOrder(order) {
    payment = chargeCard(order)         // ? crashes here
    shipment = createShipment(order)    // never reached
  }
  // On crash: partial state, manual recovery needed

Temporal approach (durable execution):
  function processOrder(order) {
    payment = workflow.executeActivity(ChargeCard, order)     // Step 1
    shipment = workflow.executeActivity(CreateShipment, order) // Step 2
  }
  // On crash: Temporal replays history, skips ChargeCard (already done),
  // resumes at step 2

HOW THIS WORKS:
  1. Worker replays event history:
     Event 1: WorkflowExecutionStarted
     Event 2: ActivityTaskScheduled (ChargeCard)
     Event 3: ActivityTaskCompleted (result: {payment_id: "pay_123"})
     ? History ends here
  2. Worker re-executes code: chargeCard ? cached result; createShipment ? NEW command
  3. Worker returns command: ScheduleActivityTask(CreateShipment)

CRITICAL RULE: Workflow code must be DETERMINISTIC
  No random(), no System.currentTimeMillis(), no direct I/O
  All side effects must go through activities`;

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
  
  Eventually all v1 workflows complete → remove version check in v3`;

const activityIdempotency = `Problem: Temporal guarantees at-least-once activity execution.
  If worker crashes mid-activity, Temporal retries → side effects run twice.

Idempotency Key Pattern:
  1. Generate key before calling activity:
     key = sha256(workflow_id + activity_id + attempt_number)
  2. Pass key to downstream: POST /charge { idempotency_key: "abc123" }
  3. Downstream stores (key → result) for TTL=24h
  4. Duplicate request → return cached result, no re-charge

Non-retryable errors:
  HTTP 400 → non_retryable (retrying won't help)
  HTTP 503 ? retryable with backoff (transient failure)`;

const temporalVsOthers = `| Dimension | Temporal | Airflow | Step Functions |
|---|---|---|---|---|
| Execution model | Durable functions | DAG scheduler | State machine (JSON) |
| Replay | Full event-sourced replay | Re-run whole task | Re-drive from failed state |
| Long-running | ? Timers up to years | ? Task timeout limits | ? Heartbeat timers |
| Saga/compensation | Built-in via code | Manual compensation | Catch + rollback |
| Developer model | Code (Go/Java/TS) | Python DAGs | JSON/YAML |

Temporal shines when:
  1. Flow has > 3 steps across services
  2. Steps need retry/compensation
  3. Flow spans minutes to months (timers, human approval)
  4. You need visibility into every step
  5. You want workflow logic in CODE, not YAML`;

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

export const content: ProblemContent = {
  slug: "103-workflow-orchestration-temporal",
  title: "Design a Workflow Orchestration Engine (like Temporal/Cadence)",
  order: 103,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Durability</strong>: Zero state loss — survives any infrastructure failure</li>
          <li><strong>Scalability</strong>: 100K+ concurrent workflows, 10K+ starts/sec</li>
          <li><strong>Low Latency</strong>: Activity dispatch &lt; 50ms; workflow decision &lt; 10ms</li>
          <li><strong>Exactly-Once Execution</strong>: Each activity executed exactly once</li>
          <li><strong>High Availability</strong>: 99.99% — unavailability blocks all business processes</li>
          <li><strong>Observability</strong>: Full audit trail of every state transition</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <ContentTable headers={["Metric", "Calculation", "Value"]} rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>How Durable Execution Works — The Core Innovation</h3>
            <CodeBlock language="text" code={durableExecution} />
          </section>

          <section>
            <h3>Event History (Event-Sourced State)</h3>
            <CodeBlock language="text" code={eventHistory} />
          </section>

          <section>
            <h3>Saga Pattern (Distributed Compensation)</h3>
            <CodeBlock language="text" code={sagaPattern} />
          </section>

          <section>
            <h3>Exactly-Once Activity Execution</h3>
            <CodeBlock language="text" code={activityIdempotency} />
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "APIs",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Temporal Client SDK (Go example)</h3>
            <CodeBlock language="go" code={temporalApi} />
          </section>
          <section>
            <h3>Temporal Server gRPC API</h3>
            <CodeBlock language="text" code={`StartWorkflowExecution          → Start new workflow
SignalWorkflowExecution         → Send signal
QueryWorkflow                   → Query state
TerminateWorkflowExecution      → Force-terminate
RequestCancelWorkflowExecution  → Request graceful cancellation
ListWorkflowExecutions          → Search via visibility
GetWorkflowExecutionHistory     → Full event history
PollWorkflowTaskQueue           → Worker long-poll for workflow
PollActivityTaskQueue           → Worker long-poll for activities`} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Models",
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
          { concern: "Workflow worker crash", solution: "Task times out → server re-dispatches → new worker replays and resumes" },
          { concern: "Activity worker crash", solution: "Task times out → server retries per retry policy" },
          { concern: "Server node crash", solution: "History shards rebalanced; all state in Cassandra (durable)" },
          { concern: "DB unavailable", solution: "Server queues writes; client retries; no state lost" },
          { concern: "Long activity timeout", solution: "Heartbeat: worker sends heartbeat every N seconds" },
          { concern: "Poison pill workflow", solution: "Retry with backoff → max retries → fail → dead-letter" },
          { concern: "Versioning during deploy", solution: "getVersion() → old code for in-flight, new code for new" },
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
            <p><strong>Order Processing:</strong> validate ? reserve ? charge ? ship ? notify. Saga on failure. <strong>User Onboarding:</strong> create account ? send email ? wait 3 days ? send tutorial ? wait 7 days ? send offer. <strong>Subscription Billing:</strong> charge monthly ? retry 3x over 7 days ? if still failed ? cancel. <strong>Human-in-the-Loop:</strong> submit expense ? wait for approval (signal) ? reimburse or reject.</p>
          </section>

          <section>
            <h3>Temporal vs Saga with Events (Choreography vs Orchestration)</h3>
            <p>Choreography: logic scattered across services, hard to see full flow, compensation is complex. Orchestration (Temporal): flow visible in ONE place, compensation = try/catch, full history, ordering guaranteed, unit-testable. Recommendation: Use orchestration for critical business flows, choreography for decoupled notifications/analytics.</p>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Deep Dive: Engineering Trade-offs",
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
