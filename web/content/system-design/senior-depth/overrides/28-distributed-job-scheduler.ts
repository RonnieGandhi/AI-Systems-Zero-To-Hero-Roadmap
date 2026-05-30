import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "28-distributed-job-scheduler",
  targetLevel: "staff",
  sheetGuidance: {
    arch25:
      "Orchestration problem — expect exactly-once semantics discussion, dedup strategies, cron parsing edge cases, and how distributed locks prevent double execution.",
    arch50: "Add priority queues, job DAG dependencies, lease-based execution, and worker pool autoscaling.",
    arch75: "Staff: compare with Temporal/Airflow, discuss clock skew in cron, split-brain during scheduler failover, and backfill at scale.",
  },
  preamble: {
    prompt:
      "Design a distributed job scheduler that runs recurring (cron) and one-time jobs across a cluster of workers. Support job priorities, dependencies (DAGs), at-least-once or exactly-once execution guarantees, and deduplication of duplicate submissions.",
    clarifyingQuestions: [
      {
        question: "Exactly-once, at-least-once, or at-most-once?",
        why: "Exactly-once is hardest — requires idempotent workers + dedup. At-least-once is default with idempotent handlers.",
      },
      {
        question: "How many jobs per second and max concurrent executions?",
        why: "10K jobs/sec drives sharded scheduler metadata store and worker pool sizing.",
      },
      {
        question: "Do jobs have dependencies (DAG) or are they independent?",
        why: "DAGs require topological sort, dependency tracking, and failure propagation.",
      },
      {
        question: "What's the max job duration and retry policy?",
        why: "Long-running jobs (hours) need lease renewal; short jobs need fast retry with backoff.",
      },
    ],
    inScope: [
      "Cron scheduling with timezone support",
      "Exactly-once / dedup via idempotency keys",
      "Priority-based job queuing",
      "Distributed locks for single execution",
      "Job DAGs with dependency resolution",
      "Worker assignment and lease management",
    ],
    outOfScope: [
      "Full workflow engine (sagas, compensation) — mention Temporal comparison",
      "Building a container orchestrator (K8s handles that layer)",
      "Real-time streaming job processing",
    ],
    assumptions: [
      "1M scheduled jobs, 10K executions/sec peak",
      "Jobs are idempotent or dedup-able via idempotency key",
      "Max job duration: 4 hours; typical: 30 seconds",
      "At-least-once delivery with exactly-once effect via dedup",
    ],
  },
  probes: [
    {
      question: "How do you achieve exactly-once execution in a distributed scheduler?",
      answer:
        "True exactly-once is impossible across failures — aim for exactly-once effect. Three layers: (1) Dedup at submission: idempotency key (job_name + schedule_window) stored in durable metadata DB — reject duplicate submissions. (2) Distributed lock at execution: only one worker acquires lease on job_id (etcd/Redis SET NX EX). (3) Idempotent worker: job checks 'already completed' marker before side effects. On worker crash mid-execution: lease expires, another worker picks up — worker must handle partial completion (checkpoint or idempotent retry). Compare: Kafka exactly-once = transactional producer + idempotent consumer + offset commit in same txn.",
      level: "staff",
    },
    {
      question: "How does deduplication work for duplicate job submissions?",
      answer:
        "Dedup key = hash(job_type, params, schedule_slot). Example: daily_report:2026-05-30 → only one execution per day. Store in PostgreSQL with UNIQUE constraint on dedup_key. On submit: INSERT ... ON CONFLICT DO NOTHING → return existing job_id if duplicate. For cron: scheduler pre-computes next fire time; dedup window = cron interval (don't fire twice in same minute). Sliding window dedup for high-frequency jobs. TTL on dedup records: keep for 2× max retry window. Separate from idempotency keys (client-provided) vs scheduler-generated dedup (internal).",
      level: "senior",
    },
    {
      question: "Explain cron parsing and the edge cases that break schedulers.",
      answer:
        "Standard cron: minute hour day month weekday. Edge cases: (1) DST spring-forward: 2:30 AM may not exist — skip or fire at 3:00 AM. (2) DST fall-back: 1:30 AM occurs twice — fire once or twice? (policy decision). (3) 'Last day of month' (L flag) vs day 31 in February. (4) Timezone: store cron in UTC, display in user TZ; '0 9 * * * America/New_York' fires at 9 AM ET including DST shifts. (5) Missed fires: scheduler down for 2 hours — catch-up policy: fire all missed (storm) or fire once (coalesce). Use Quartz or croniter library — never parse manually. Leap seconds: ignore (NTP handles).",
      level: "senior",
    },
    {
      question: "How do distributed locks prevent double execution during scheduler failover?",
      answer:
        "When scheduler assigns job to worker: acquire lock(job_id, ttl=job_timeout+buffer) in etcd/Redis/ZooKeeper. Worker heartbeats extend lease every TTL/3. If scheduler dies: lock TTL expires, standby scheduler re-assigns to new worker. If worker dies: same — lease expires, retry. Lock must be fencing-token based for external side effects: worker passes monotonic token to downstream (DB, API) — stale workers with old token rejected. Avoid Redis SETNX alone for financial jobs — no fencing token guarantee. etcd leases with revision-based fencing is production-grade.",
      level: "staff",
    },
    {
      question: "How do you implement priority scheduling?",
      answer:
        "Multiple priority queues (P0 critical, P1 normal, P2 batch). Worker pool: 70% capacity reserved for P0+P1, 30% for P2 — prevents batch jobs starving interactive ones. Within priority: FIFO or fair-share per tenant. Starvation prevention: aging — P2 jobs promoted to P1 after 1 hour wait. Preemption: optional — kill long-running P2 job if P0 arrives (rare, needs checkpoint). Metadata store tracks queue depth per priority — autoscale workers when P0 depth > threshold. Don't use single Redis LIST — use sorted set with score = priority × 1e12 + timestamp for ordering.",
      level: "senior",
    },
    {
      question: "How do job DAGs work — job C depends on A and B?",
      answer:
        "DAG stored as adjacency list: C → [A, B]. Scheduler maintains job state: PENDING, RUNNING, SUCCEEDED, FAILED. When A and B both SUCCEEDED → transition C to READY → enqueue. Topological sort at submission validates no cycles. Failure propagation: if A FAILED → C marked SKIPPED (or FAILED based on policy). Parallel fan-out: A completes → trigger B, C, D concurrently. Persist DAG state durably — on scheduler restart, resume from last known state. For complex workflows (retries, compensation): use Temporal/Airflow instead of building DAG engine.",
      level: "staff",
    },
    {
      question: "Scheduler node dies — how do in-flight jobs recover?",
      answer:
        "Scheduler is stateless — all state in PostgreSQL (job status, leases, DAG progress). Standby scheduler elected via leader election (etcd). On failover: (1) scan RUNNING jobs with expired lease → mark RETRY; (2) re-enqueue with backoff; (3) workers with stale lease get fencing token rejection on next heartbeat. Catch-up cron: compute missed fire times during downtime — coalesce to single fire if > 1 hour gap. RPO = 0 (no lost job definitions); RTO = lease TTL (typically 30-60s). Never store job state only in scheduler memory.",
      level: "senior",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — Single scheduler + worker pool",
      description:
        "PostgreSQL for job metadata. Single scheduler process polls cron table every minute. Workers pull from Redis queue. At-least-once with idempotent handlers.",
      components: ["PostgreSQL job store", "Cron poller", "Redis queue", "Worker pool", "Basic retry"],
      trigger: "Scheduler becomes SPOF; need HA and exactly-once for billing jobs",
    },
    {
      phase: "Phase 2 — HA scheduler with distributed locks",
      description:
        "Leader-elected scheduler (etcd). Dedup via UNIQUE constraints. Priority queues. Lease-based execution with fencing tokens. DAG support for ETL pipelines.",
      components: ["etcd leader election", "Dedup store", "Priority queues", "Lease + fencing", "DAG engine"],
      trigger: "10K jobs/sec exceeds single scheduler; need sharded scheduling",
    },
    {
      phase: "Phase 3 — Sharded scheduler at scale",
      description:
        "Consistent hash on job_id for scheduler shards. Each shard owns subset of cron jobs. Global priority coordinator. Autoscaling worker pools per job type. Integration with Temporal for long-running sagas.",
      components: ["Sharded schedulers", "Worker autoscaling", "Temporal integration", "Catch-up coalescing", "Multi-region standby"],
      trigger: "Complex workflows need compensation logic — migrate long DAGs to Temporal",
    },
  ],
  operational: {
    slos: [
      { metric: "Job schedule accuracy", target: "± 5 sec of cron fire time", rationale: "Billing/report jobs must fire on time" },
      { metric: "Dedup correctness", target: "100%", rationale: "Zero duplicate side effects for financial jobs" },
      { metric: "Scheduler failover time", target: "< 60s", rationale: "Lease TTL bounds recovery" },
      { metric: "P0 job queue wait", target: "< 30s p99", rationale: "Critical jobs can't wait behind batch" },
    ],
    incidents: [
      {
        scenario: "Cron storm after 4-hour scheduler outage",
        detection: "Job queue depth > 100K; 500 cron jobs fire simultaneously on recovery",
        mitigation: "Coalesce missed fires to single execution; rate-limit worker dispatch; prioritize P0; extend catch-up window to 24h",
      },
      {
        scenario: "Duplicate job execution detected (double charge)",
        detection: "Reconciliation finds two ledger entries for same dedup_key",
        mitigation: "Halt scheduler; audit lock TTL config; verify fencing tokens on workers; add DB-level UNIQUE on side-effect records",
      },
      {
        scenario: "DAG job stuck — dependency never resolves",
        detection: "Job C in PENDING for > 24h; upstream job A in RUNNING with expired lease",
        mitigation: "Lease expiry marks A as FAILED; cascade skip or retry per policy; alert on DAG stall > 1h; manual override API for ops",
      },
    ],
    costDrivers: [
      "Worker compute: dominant cost — autoscale to zero for batch queues",
      "PostgreSQL metadata: small (< 100 GB) even at 1M jobs",
      "etcd/Redis for locks: low cost but critical path — HA cluster required",
    ],
    multiRegion:
      "Single active scheduler region initially. Standby region for failover (cold/warm). Cron jobs run in one region only — avoid dual-fire. Global jobs: designate primary region per job. Cross-region worker dispatch adds latency — keep workers regional.",
  },
};
