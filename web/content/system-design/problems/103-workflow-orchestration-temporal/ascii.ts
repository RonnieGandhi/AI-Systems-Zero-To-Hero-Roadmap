export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────────────┐
│                           CLIENT APPLICATIONS                                  │
│                                                                                │
│  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐             │
│  │  Order Service   │  │  Payment Service │  │  Onboarding Svc  │             │
│  │                  │  │                  │  │                  │             │
│  │  Start workflow: │  │  Start workflow: │  │  Start workflow: │             │
│  │  ProcessOrder    │  │  ChargePayment   │  │  UserOnboarding  │             │
│  │  (orderId,       │  │  (paymentId,     │  │  (userId,        │             │
│  │   items, addr)   │  │   amount, card)  │  │   email)         │             │
│  └────────┬─────────┘  └────────┬─────────┘  └────────┬─────────┘             │
│           │                     │                      │                       │
│           └─────────────────────┼──────────────────────┘                       │
│                                 │                                              │
└─────────────────────────────────│──────────────────────────────────────────────┘
                                  │ gRPC / SDK
┌─────────────────────────────────│──────────────────────────────────────────────┐
│                    TEMPORAL SERVER                                              │
│                                 │                                              │
│  ┌──────────────────────────────▼──────────────────────────────────────────┐   │
│  │                    FRONTEND SERVICE                                      │   │
│  │                                                                          │   │
│  │  - gRPC API gateway (all client requests)                               │   │
│  │  - Request validation, auth, rate limiting                              │   │
│  │  - Routes to correct History Service shard by workflow ID               │   │
│  │  - Stateless, horizontally scalable (behind LB)                         │   │
│  └──────────────────────────────┬──────────────────────────────────────────┘   │
│                                 │                                              │
│  ┌──────────────────────────────▼──────────────────────────────────────────┐   │
│  │                    HISTORY SERVICE (Sharded)                             │   │
│  │                                                                          │   │
│  │  Shard 0          Shard 1          Shard 2          Shard N             │   │
│  │  ┌────────────┐   ┌────────────┐   ┌────────────┐   ┌────────────┐      │   │
│  │  │            │   │            │   │            │   │            │      │   │
│  │  │ Workflow   │   │ Workflow   │   │ Workflow   │   │ Workflow   │      │   │
│  │  │ State      │   │ State      │   │ State      │   │ State      │      │   │
│  │  │ Machine    │   │ Machine    │   │ Machine    │   │ Machine    │      │   │
│  │  │            │   │            │   │            │   │            │      │   │
│  │  │ - Event    │   │ - Event    │   │ - Event    │   │ - Event    │      │   │
│  │  │   sourced  │   │   sourced  │   │   sourced  │   │   sourced  │      │   │
│  │  │ - Append   │   │ - Append   │   │ - Append   │   │ - Append   │      │   │
│  │  │   events   │   │   events   │   │   events   │   │   events   │      │   │
│  │  │ - Schedule │   │ - Schedule │   │ - Schedule │   │ - Schedule │      │   │
│  │  │   timers   │   │   timers   │   │   timers   │   │   timers   │      │   │
│  │  │ - Dispatch │   │ - Dispatch │   │ - Dispatch │   │ - Dispatch │      │   │
│  │  │   tasks    │   │   tasks    │   │   tasks    │   │   tasks    │      │   │
│  │  └────────────┘   └────────────┘   └────────────┘   └────────────┘      │   │
│  │                                                                          │   │
│  │  Shard assignment: hash(namespace + workflowId) % numShards             │   │
│  │  Each shard: owns and manages a subset of workflows                     │   │
│  └──────────────────────────────────────────────────────────────────────────┘   │
│                                                                                │
│  ┌──────────────────────────────────────────────────────────────────────────┐   │
│  │                    MATCHING SERVICE                                       │   │
│  │                                                                          │   │
│  │  Task Queues (one per workflow type + activity type):                    │   │
│  │                                                                          │   │
│  │  ┌────────────────┐  ┌────────────────┐  ┌────────────────┐             │   │
│  │  │ workflow-task:  │  │ activity-task: │  │ activity-task: │             │   │
│  │  │ ProcessOrder   │  │ ChargeCard     │  │ SendEmail      │             │   │
│  │  │                │  │                │  │                │             │   │
│  │  │ [wf-exec-1]    │  │ [charge-42]    │  │ [email-99]     │             │   │
│  │  │ [wf-exec-7]    │  │ [charge-43]    │  │ [email-100]    │             │   │
│  │  │ [wf-exec-12]   │  │                │  │ [email-101]    │             │   │
│  │  └────────┬───────┘  └────────┬───────┘  └────────┬───────┘             │   │
│  │           │                   │                    │                     │   │
│  │  Workers poll tasks from matching service via long-poll gRPC            │   │
│  └───────────│───────────────────│────────────────────│─────────────────────┘   │
│              │                   │                    │                         │
│  ┌───────────▼───────────────────▼────────────────────▼─────────────────────┐   │
│  │                    PERSISTENCE (Cassandra / PostgreSQL / MySQL)           │   │
│  │                                                                          │   │
│  │  Tables:                                                                 │   │
│  │  - executions:     (namespace, workflow_id, run_id) → current state     │   │
│  │  - history_events: (namespace, workflow_id, run_id, event_id) → event   │   │
│  │  - visibility:     (namespace, workflow_type, status, start_time, ...)   │   │
│  │  - timers:         (visibility_ts, namespace, workflow_id) → fire time  │   │
│  │  - tasks:          (namespace, task_queue, task_id) → pending task      │   │
│  │                                                                          │   │
│  │  Cassandra recommended for scale (100K+ wf/sec)                         │   │
│  │  PostgreSQL sufficient for < 10K wf/sec                                 │   │
│  └──────────────────────────────────────────────────────────────────────────┘   │
│                                                                                │
│  ┌──────────────────────────────────────────────────────────────────────────┐   │
│  │                    VISIBILITY (Elasticsearch)                            │   │
│  │                                                                          │   │
│  │  Search running/completed workflows by:                                  │   │
│  │  - workflow type, status, start time, close time                        │   │
│  │  - Custom search attributes (order_id, customer_tier, error_code)       │   │
│  │  - Full-text search on workflow memo                                     │   │
│  └──────────────────────────────────────────────────────────────────────────┘   │
│                                                                                │
└────────────────────────────────────────────────────────────────────────────────┘
                    │                   │                    │
┌───────────────────│───────────────────│────────────────────│────────────────────┐
│                   │      WORKER FLEET │                    │                    │
│                   │                   │                    │                    │
│  ┌────────────────▼──┐  ┌─────────────▼──┐  ┌─────────────▼──┐                │
│  │ Workflow Worker   │  │ Activity Worker│  │ Activity Worker│                │
│  │ (decision maker)  │  │ (task executor)│  │ (task executor)│                │
│  │                   │  │                │  │                │                │
│  │ - Polls workflow  │  │ - Polls        │  │ - Polls        │                │
│  │   task queue      │  │   activity     │  │   activity     │                │
│  │ - Replays event   │  │   task queue   │  │   task queue   │                │
│  │   history to      │  │ - Executes     │  │ - Executes     │                │
│  │   rebuild state   │  │   activity code│  │   activity code│                │
│  │ - Executes        │  │   (API call,   │  │   (DB write,   │                │
│  │   workflow code   │  │    DB query)   │  │    file upload)│                │
│  │ - Emits commands: │  │ - Returns      │  │ - Returns      │                │
│  │   ScheduleActivity│  │   result to    │  │   result to    │                │
│  │   StartTimer      │  │   server       │  │   server       │                │
│  │   StartChild      │  │ - Heartbeats   │  │ - Heartbeats   │                │
│  │   CompleteWorkflow│  │   for long     │  │   for long     │                │
│  │                   │  │   tasks        │  │   tasks        │                │
│  └───────────────────┘  └────────────────┘  └────────────────┘                │
│                                                                                │
│  Workers are STATELESS — all state is in the Temporal server                  │
│  Workers can be scaled independently per task queue                           │
│  Workflow workers: CPU-bound (replay history)                                 │
│  Activity workers: I/O-bound (external calls)                                 │
│                                                                                │
└────────────────────────────────────────────────────────────────────────────────┘
`;
