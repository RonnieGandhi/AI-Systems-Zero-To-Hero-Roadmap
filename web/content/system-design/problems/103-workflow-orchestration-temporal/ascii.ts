export const architectureAscii = `
┌─────────────────────────────────────────────────────────────────────────────────────────────────┐
│                              WORKFLOW STARTERS / CLIENT SERVICES                                │
│                                                                                                 │
│  ┌──────────────────┐      ┌──────────────────┐      ┌──────────────────┐                       │
│  │ Order Service    │      │ Payment Service  │      │ Onboarding Svc   │                       │
│  │                  │      │                  │      │                  │                       │
│  │ Start            │      │ Start            │      │ Start            │                       │
│  │ ProcessOrder     │      │ ChargePayment    │      │ UserOnboarding   │                       │
│  │ stable Workflow  │      │ stable Workflow  │      │ stable Workflow  │                       │
│  │ ID + reuse       │      │ ID + reuse       │      │ ID + reuse       │                       │
│  │ policy           │      │ policy           │      │ policy           │                       │
│  └─────────┬────────┘      └─────────┬────────┘      └─────────┬────────┘                       │
│            │ gRPC / SDK              │ gRPC / SDK              │ gRPC / SDK                     │
└────────────┼─────────────────────────┼─────────────────────────┼────────────────────────────────┘
             └─────────────────────────┼─────────────────────────┘
                                       ▼
┌───────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                      TEMPORAL SERVER                                              │
│                                                                                                   │
│  Scale target: 100K concurrent workflows | 10K peak starts/sec | up to 100K activity dispatch/sec │
│                                                                                                   │
│  ┌─────────────────────────────────────────────────────────────────────────────────────────────┐  │
│  │ FRONTEND SERVICE                                                                            │  │
│  │ • gRPC API entry point for Start, Query, Signal, Cancel, Terminate, and History reads       │  │
│  │ • Authentication, validation, namespace authorization, and rate limits                      │  │
│  │ • Stable Workflow ID + explicit reuse policy for start idempotency                          │  │
│  │ • Routes workflow operations to the responsible History shard                               │  │
│  │ • Stateless and horizontally scalable                                                       │  │
│  └──────────────────────────────────────────────┬──────────────────────────────────────────────┘  │
│                                                 │                                                 │
│            ┌────────────────────────────────────┼──────────────────────────────────────┐          │
│            ▼                                    ▼                                      ▼          │
│  ┌──────────────────────────┐       ┌──────────────────────────┐       ┌──────────────────────┐   │
│  │ HISTORY SERVICE          │       │ MATCHING SERVICE         │       │ VISIBILITY SERVICE   │   │
│  │ (SHARDED)                │       │                          │       │ / INDEX WRITER       │   │
│  │                          │       │ Task queues:             │       │                      │   │
│  │ Shard = hash(namespace   │       │ • workflow-task:{type}   │       │ • Materialized       │   │
│  │ + workflowId) % N        │──────►│ • activity-task:{type}   │       │   workflow metadata  │   │
│  │                          │ tasks │ • Long-poll delivery     │       │ • Custom attributes. │   │
│  │ • Authoritative event    │       │ • Backpressure           │       │ • Running/completed  │   │
│  │   history                │       │ • Schedule-to-start      │       │   search metadata    │   │
│  │ • Reconstructs workflow  │       │   timeout                │       │                      │   │
│  │   state from history     │       └─────────────┬────────────┘       └──────────┬───────────┘   │
│  │ • Records workflow task  │                     │                               │               │
│  │   decisions              │                     │ long-poll gRPC                │               │
│  │ • Schedules activity     │                     ▼                               │               │
│  │   and workflow tasks     │          ┌──────────────────────────┐               │               │
│  │ • Durable timers         │          │      WORKER FLEET        │               │               │
│  │ • Durable Signals        │          │                          │               │               │
│  │ • Namespace isolation    │          │ Workflow Workers         │               │               │
│  │   and execution quotas   │          │ • Replay authoritative   │               │               │
│  └────────────┬─────────────┘          │   history                │               │               │
│               │                        │ • Execute deterministic  │               │               │
│               │ history / metadata     │   workflow code          │               │               │
│               ▼                        │ • Emit activity, timer,  │               │               │
│  ┌──────────────────────────┐          │   child, signal, and     │               │               │
│  │ PERSISTENCE              │          │   completion commands    │               │               │
│  │                          │          │                          │               │               │
│  │ history_events =         │          │ Activity Workers         │               │               │
│  │ authoritative state      │          │ • Poll activity queues   │               │               │
│  │ executions = metadata    │          │ • Execute external side  │               │               │
│  │ tasks = pending + lease  │          │   effects                │               │               │
│  │ timers = time-bucketed   │          │ • Heartbeat long tasks   │               │               │
│  │                          │          │ • Stable idempotency keys│               │               │
│  │ Cassandra = canonical    │          │   across retries         │               │               │
│  │ PostgreSQL = alternative │          └─────────────┬────────────┘               │               │
│  │ for lower scale          │                        │                            │               │
│  └──────────────────────────┘                        │ side effects               │               │
│                                                      ▼                            │               │
│                                       ┌──────────────────────────┐                │               │
│                                       │ Payment / Shipping /     │                │               │
│                                       │ Email / Other Services   │                │               │
│                                       └──────────────────────────┘                │               │
│                                                                                   │               │
└───────────────────────────────────────────────────────────────────────────────────┼───────────────┘
                                                                                    │
                                                                                    │ visibility index updates
                                                                                    ▼
                                                                       ┌──────────────────────────┐
                                                                       │ Elasticsearch Visibility │
                                                                       │ • workflow type/status   │
                                                                       │ • start / close time     │
                                                                       │ • custom attributes      │
                                                                       │ • workflow memo search   │
                                                                       └──────────────────────────┘

                         EXTERNAL VISIBILITY / OPERATIONS FAN-OUT
┌───────────────────────────────────────────────────────────────────────────────────────────────────┐
│  Temporal Server publishes visibility events only after the corresponding durable history append  │
│                                                                                                   │
│  ┌─────────────────────────────┐              ┌──────────────────────────────┐                    │
│  │ workflow-visibility-events  │              │ activity-task-events         │                    │
│  │ • Started / Completed       │              │ • Scheduled / Started        │                    │
│  │ • Failed / TimedOut         │              │ • Completed / Failed         │                    │
│  │ • Cancelled                 │              │ • TimedOut                   │                    │
│  │ 64 partitions               │              │ 128 partitions               │                    │
│  │ workflow_id key             │              │ task_queue key               │                    │
│  │ 30 day retention            │              │ Optional external telemetry  │                    │
│  └──────────────┬──────────────┘              │ NOT task dispatch            │                    │
│                 │                             └──────────────┬───────────────┘                    │
│                 ▼                                            │                                    │
│  ┌───────────────────────────────────────────────────────────▼───────────────────────────────┐    │
│  │ External Ops Consumers                                                                    │    │
│  │ • Observability and SLA alerting                                                          │    │
│  │ • Cost attribution                                                                        │    │
│  │ • Worker autoscaling and retry policy signals                                             │    │
│  └───────────────────────────────────────────────────────────────────────────────────────────┘    │
│                                                                                                   │
│  IMPORTANT: Kafka is visibility fan-out only. Temporal task dispatch uses Matching + task queues  │
└───────────────────────────────────────────────────────────────────────────────────────────────────┘

┌───────────────────────────────────────────────────────────────────────────────────────────────────┐
│                              DURABLE EXECUTION LIFECYCLE                                          │
│                                                                                                   │
│  Active workflow history grows                                                                    │
│          │                                                                                        │
│          ▼                                                                                        │
│  Continue-As-New when active history becomes large                                                │
│          │                                                                                        │
│          ▼                                                                                        │
│  Fresh run keeps the same Workflow ID, gets a new Run ID, and carries required state              │
│          │                                                                                        │
│          ├──────────────────────► Completed history follows retention policy                      │
│          │                                                                                        │
│          └──────────────────────► Completed history older than 7 days archives to S3 / GCS        │
└───────────────────────────────────────────────────────────────────────────────────────────────────┘

Key semantics:
  1. Client retries reuse a stable Workflow ID and explicit reuse policy, preventing duplicate starts.
  2. Workflow workers are external to the Temporal Server and replay authoritative history after task redelivery.
  3. Workflow code is deterministic, while external I/O belongs in Activities, which run at least once.
  4. Stable activity idempotency keys prevent duplicate external side effects across retries.
  5. Signals append durable workflow events, whereas Queries read workflow state without mutating history.
  6. Kafka is external visibility fan-out only. It is not workflow state and is not task dispatch.
  7. Continue-As-New bounds active replay history, while retention and archival control completed-history cost.
`;
