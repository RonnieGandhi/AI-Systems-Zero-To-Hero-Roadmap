import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "103-workflow-orchestration-temporal",
  targetLevel: "staff",
  sheetGuidance: {
    arch75:
      "Platform/infra question — staff interviewers expect durable execution via event replay, saga compensation, workflow versioning, and build-vs-buy (Temporal vs Step Functions).",
    arch50: "Understand orchestration vs choreography and when sagas beat event chains.",
  },
  preamble: {
    prompt:
      "Design a workflow orchestration engine that coordinates multi-step, long-running business processes across distributed services. Workflows must survive crashes, restarts, and deployments.",
    clarifyingQuestions: [
      {
        question: "How long do workflows run — minutes, days, or months?",
        why: "Timers and human-in-the-loop signals require durable state, not just a job queue.",
      },
      {
        question: "Do we need compensation (saga rollback) or is retry enough?",
        why: "Sagas for multi-service transactions; simple retry for idempotent single-step failures.",
      },
      {
        question: "Build from scratch or use Temporal/Cadence?",
        why: "Staff candidates discuss both; most production teams buy unless you're a platform company.",
      },
      {
        question: "What's the activity failure semantics — at-least-once or exactly-once effects?",
        why: "Activities are at-least-once; side effects need idempotency keys. Workflow state is exactly-once via replay.",
      },
    ],
    inScope: [
      "Durable execution via event-sourced replay",
      "Activity dispatch with retry policies",
      "Saga compensation pattern",
      "Workflow versioning for safe deploys",
    ],
    outOfScope: [
      "Full Temporal server implementation details (discuss architecture)",
      "UI/workflow designer (assume code-defined workflows)",
      "Cron scheduling (use job scheduler #28 for that)",
    ],
    assumptions: [
      "100K concurrent workflows, 10K starts/sec",
      "Workflows span seconds to months (timers, human approval)",
      "Activities call external services (payments, shipping, email)",
    ],
  },
  probes: [
    {
      question: "Explain durable execution — what happens when the worker crashes mid-workflow?",
      answer:
        "Workflow code is deterministic. Every decision is recorded as an event in append-only history. On crash, new worker replays history from event 1, re-executing code but skipping completed activities (cached results from history). Resumes at the first incomplete step. No separate workflow state DB — the event log IS the state.",
      level: "staff",
    },
    {
      question: "Activities are at-least-once — how do you prevent double-charging?",
      answer:
        "Idempotency key = hash(workflow_id + activity_id + attempt). Pass to downstream: POST /charge { idempotency_key }. Downstream stores key → result for 24h TTL. Duplicate attempt returns cached result. Non-retryable errors (400) fail immediately; retryable (503) use exponential backoff.",
      level: "senior",
    },
    {
      question: "10K in-flight workflows on v1 code — you deploy v2 with a new step. What happens?",
      answer:
        "getVersion('add-fraud-check', 1, 2): in-flight v1 workflows get version=1 → skip new step. New workflows get version=2 → run FraudCheck. After all v1 complete, remove version check in v3. Never change event history semantics for existing workflows.",
      level: "staff",
    },
    {
      question: "Temporal vs Step Functions vs Kafka choreography?",
      answer:
        "Temporal: code-first, durable replay, long timers, saga in try/catch — best for complex multi-step flows. Step Functions: AWS-native, JSON state machine, 25K/sec limit, good for simple DAGs. Kafka choreography: decoupled but compensation scattered across consumers, hard to debug. Use orchestration for critical business flows; choreography for notifications/analytics.",
      level: "staff",
    },
    {
      question: "Workflow history grows to 50K events — what breaks?",
      answer:
        "Replay latency increases (worker must replay all events on every decision). Solution: continue-as-new — start fresh workflow with same workflow_id, carry forward state as input. Compaction for completed workflows after retention period. Alert when event count > 10K.",
      level: "staff",
    },
    {
      question: "When would you NOT use a workflow engine?",
      answer:
        "Simple request-response (use API). Fire-and-forget async (use queue). Short cron jobs (use scheduler). Workflow engine overhead (history storage, replay CPU) isn't justified for < 3 steps or sub-second flows.",
      level: "senior",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — Database + cron (manual recovery)",
      description: "State in DB rows. Cron polls for next step. On crash, manual intervention or duplicate runs.",
      components: ["PostgreSQL state table", "Cron worker", "Manual runbooks"],
      trigger: "Partial failures require engineering intervention; can't scale past 1K concurrent workflows",
    },
    {
      phase: "Phase 2 — Queue-based saga (choreography)",
      description: "Each step publishes event to next consumer. Compensation via compensating events. Hard to debug.",
      components: ["Kafka", "Compensating events", "Distributed tracing"],
      trigger: "Compensation logic scattered; need visibility into workflow state",
    },
    {
      phase: "Phase 3 — Workflow engine (Temporal/Cadence)",
      description: "Code-defined workflows with durable replay. Centralized saga logic. Full history for debugging.",
      components: ["Temporal server", "History shards", "Matching service", "Worker fleet", "Visibility (Elasticsearch)"],
      trigger: "Business requires audit trail, human-in-the-loop, and safe deploys with in-flight workflows",
    },
  ],
  operational: {
    slos: [
      { metric: "Workflow start latency", target: "< 100ms p99", rationale: "User-facing flows start synchronously" },
      { metric: "Activity dispatch latency", target: "< 50ms p99", rationale: "Worker poll + schedule overhead" },
      { metric: "Zero workflow state loss", target: "100%", rationale: "Event log durability via Cassandra quorum writes" },
      { metric: "Visibility query latency", target: "< 2s", rationale: "Ops/debugging via Elasticsearch index" },
    ],
    incidents: [
      {
        scenario: "History shard overloaded (hot workflow type)",
        detection: "Workflow task schedule latency p99 > 500ms; shard CPU pegged",
        mitigation: "Increase shard count (requires migration); rate-limit workflow starts per namespace; scale history service nodes",
      },
      {
        scenario: "Poison pill workflow infinite retry",
        detection: "Single workflow_id accumulating events; worker CPU on replay",
        mitigation: "Terminate workflow after max retries; dead-letter queue for manual review; fix activity code and redeploy with getVersion",
      },
      {
        scenario: "Cassandra write latency spike",
        detection: "Workflow start errors increase; event append timeout",
        mitigation: "Temporal server queues writes; client retries; no state lost. Scale Cassandra cluster; check compaction backlog",
      },
    ],
    costDrivers: [
      "Event history storage: ~86 TB/day at 10K starts/sec (plan compaction + retention)",
      "Worker fleet: workflow workers CPU-bound (replay); activity workers I/O-bound",
      "Elasticsearch visibility index size",
    ],
    multiRegion:
      "Namespace-per-region initially. Global workflows: accept higher latency for cross-region history writes or use region-local workflows with cross-region signals. DR: Cassandra multi-DC replication; replay workers in standby region.",
  },
};
