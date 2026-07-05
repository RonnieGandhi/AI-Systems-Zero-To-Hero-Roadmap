import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, timerBucketAscii, dagDependencyAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";



const kafkaEventDesign = `Topic: jobs.critical (priority 1)
  Partitions: 16
  Consumers: dedicated critical worker pool
  Use: billing, fraud alerts, payment reconciliation

Topic: jobs.high (priority 2)
  Partitions: 32
  Consumers: shared high-priority workers

Topic: jobs.normal (priority 3)
  Partitions: 64 (partition by job_id)
  Consumers: default worker pool
  Producers: Schedule Manager (after ZREM claim + dispatch lock)

Topic: jobs.low (priority 4)
  Partitions: 32
  Consumers: idle-only batch workers

Topic: jobs.dead-letter
  Partitions: 8
  Producers: Worker Pool (max retries exhausted)
  Consumers: DLQ inspector, on-call alerts, manual retry console

Replication factor: 3, min.insync.replicas: 2
Dispatch path: Redis ZREM claim → PG status=dispatched → publish to priority topic
Execution path: worker consume → exec lock → run → PG completed/failed`;

const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "28-distributed-job-scheduler",
      stars: 4,
  category: "infrastructure",
  difficulty: "medium",
  companies: ["Google","Netflix","Airbnb","Uber"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["17-message-queues-fundamentals","05-consistent-hashing","08-replication-failover-and-leader-election","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "28-distributed-job-scheduler",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch25": "Orchestration problem — expect exactly-once semantics discussion, dedup strategies, cron parsing edge cases, and how distributed locks prevent double execution.",
    "arch50": "Add priority queues, job DAG dependencies, lease-based execution, and worker pool autoscaling.",
    "arch75": "Staff: compare with Temporal/Airflow, discuss clock skew in cron, split-brain during scheduler failover, and backfill at scale."
  },
  "preamble": {
    "prompt": "Design a distributed job scheduler that runs recurring (cron) and one-time jobs across a cluster of workers. Support job priorities, dependencies (DAGs), at-least-once or exactly-once execution guarantees, and deduplication of duplicate submissions.",
    "clarifyingQuestions": [
      {
        "question": "Exactly-once, at-least-once, or at-most-once?",
        "why": "Exactly-once is hardest — requires idempotent workers + dedup. At-least-once is default with idempotent handlers."
      },
      {
        "question": "How many jobs per second and max concurrent executions?",
        "why": "10K jobs/sec drives sharded scheduler metadata store and worker pool sizing."
      },
      {
        "question": "Do jobs have dependencies (DAG) or are they independent?",
        "why": "DAGs require topological sort, dependency tracking, and failure propagation."
      },
      {
        "question": "What's the max job duration and retry policy?",
        "why": "Long-running jobs (hours) need lease renewal; short jobs need fast retry with backoff."
      }
    ],
    "inScope": [
      "Cron scheduling with timezone support",
      "Exactly-once / dedup via idempotency keys",
      "Priority-based job queuing",
      "Distributed locks for single execution",
      "Job DAGs with dependency resolution",
      "Worker assignment and lease management"
    ],
    "outOfScope": [
      "Full workflow engine (sagas, compensation) — mention Temporal comparison",
      "Building a container orchestrator (K8s handles that layer)",
      "Real-time streaming job processing"
    ],
    "assumptions": [
      "1M scheduled jobs, 10K executions/sec peak",
      "Jobs are idempotent or dedup-able via idempotency key",
      "Max job duration: 4 hours; typical: 30 seconds",
      "At-least-once delivery with exactly-once effect via dedup"
    ]
  },
  "probes": [
    {
      "question": "How do you achieve exactly-once execution in a distributed scheduler?",
      "answer": "True exactly-once is impossible across failures — aim for exactly-once effect. Three layers: (1) Dedup at submission: idempotency key (job_name + schedule_window) stored in durable metadata DB — reject duplicate submissions. (2) Distributed lock at execution: only one worker acquires lease on job_id (etcd/Redis SET NX EX). (3) Idempotent worker: job checks 'already completed' marker before side effects. On worker crash mid-execution: lease expires, another worker picks up — worker must handle partial completion (checkpoint or idempotent retry). Compare: Kafka exactly-once = transactional producer + idempotent consumer + offset commit in same txn.",
      "level": "staff"
    },
    {
      "question": "How does deduplication work for duplicate job submissions?",
      "answer": "Dedup key = hash(job_type, params, schedule_slot). Example: daily_report:2026-05-30 → only one execution per day. Store in PostgreSQL with UNIQUE constraint on dedup_key. On submit: INSERT ... ON CONFLICT DO NOTHING → return existing job_id if duplicate. For cron: scheduler pre-computes next fire time; dedup window = cron interval (don't fire twice in same minute). Sliding window dedup for high-frequency jobs. TTL on dedup records: keep for 2× max retry window. Separate from idempotency keys (client-provided) vs scheduler-generated dedup (internal).",
      "level": "senior"
    },
    {
      "question": "Explain cron parsing and the edge cases that break schedulers.",
      "answer": "Standard cron: minute hour day month weekday. Edge cases: (1) DST spring-forward: 2:30 AM may not exist — skip or fire at 3:00 AM. (2) DST fall-back: 1:30 AM occurs twice — fire once or twice? (policy decision). (3) 'Last day of month' (L flag) vs day 31 in February. (4) Timezone: store cron in UTC, display in user TZ; '0 9 * * * America/New_York' fires at 9 AM ET including DST shifts. (5) Missed fires: scheduler down for 2 hours — catch-up policy: fire all missed (storm) or fire once (coalesce). Use Quartz or croniter library — never parse manually. Leap seconds: ignore (NTP handles).",
      "level": "senior"
    },
    {
      "question": "How do distributed locks prevent double execution during scheduler failover?",
      "answer": "When scheduler assigns job to worker: acquire lock(job_id, ttl=job_timeout+buffer) in etcd/Redis/ZooKeeper. Worker heartbeats extend lease every TTL/3. If scheduler dies: lock TTL expires, standby scheduler re-assigns to new worker. If worker dies: same — lease expires, retry. Lock must be fencing-token based for external side effects: worker passes monotonic token to downstream (DB, API) — stale workers with old token rejected. Avoid Redis SETNX alone for financial jobs — no fencing token guarantee. etcd leases with revision-based fencing is production-grade.",
      "level": "staff"
    },
    {
      "question": "How do you implement priority scheduling?",
      "answer": "Multiple priority queues (P0 critical, P1 normal, P2 batch). Worker pool: 70% capacity reserved for P0+P1, 30% for P2 — prevents batch jobs starving interactive ones. Within priority: FIFO or fair-share per tenant. Starvation prevention: aging — P2 jobs promoted to P1 after 1 hour wait. Preemption: optional — kill long-running P2 job if P0 arrives (rare, needs checkpoint). Metadata store tracks queue depth per priority — autoscale workers when P0 depth > threshold. Don't use single Redis LIST — use sorted set with score = priority × 1e12 + timestamp for ordering.",
      "level": "senior"
    },
    {
      "question": "How do job DAGs work — job C depends on A and B?",
      "answer": "DAG stored as adjacency list: C → [A, B]. Scheduler maintains job state: PENDING, RUNNING, SUCCEEDED, FAILED. When A and B both SUCCEEDED → transition C to READY → enqueue. Topological sort at submission validates no cycles. Failure propagation: if A FAILED → C marked SKIPPED (or FAILED based on policy). Parallel fan-out: A completes → trigger B, C, D concurrently. Persist DAG state durably — on scheduler restart, resume from last known state. For complex workflows (retries, compensation): use Temporal/Airflow instead of building DAG engine.",
      "level": "staff"
    },
    {
      "question": "Scheduler node dies — how do in-flight jobs recover?",
      "answer": "Scheduler is stateless — all state in PostgreSQL (job status, leases, DAG progress). Standby scheduler elected via leader election (etcd). On failover: (1) scan RUNNING jobs with expired lease → mark RETRY; (2) re-enqueue with backoff; (3) workers with stale lease get fencing token rejection on next heartbeat. Catch-up cron: compute missed fire times during downtime — coalesce to single fire if > 1 hour gap. RPO = 0 (no lost job definitions); RTO = lease TTL (typically 30-60s). Never store job state only in scheduler memory.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Single scheduler + worker pool",
      "description": "PostgreSQL for job metadata. Single scheduler process polls cron table every minute. Workers pull from Redis queue. At-least-once with idempotent handlers.",
      "components": [
        "PostgreSQL job store",
        "Cron poller",
        "Redis queue",
        "Worker pool",
        "Basic retry"
      ],
      "trigger": "Scheduler becomes SPOF; need HA and exactly-once for billing jobs"
    },
    {
      "phase": "Phase 2 — HA scheduler with distributed locks",
      "description": "Leader-elected scheduler (etcd). Dedup via UNIQUE constraints. Priority queues. Lease-based execution with fencing tokens. DAG support for ETL pipelines.",
      "components": [
        "etcd leader election",
        "Dedup store",
        "Priority queues",
        "Lease + fencing",
        "DAG engine"
      ],
      "trigger": "10K jobs/sec exceeds single scheduler; need sharded scheduling"
    },
    {
      "phase": "Phase 3 — Sharded scheduler at scale",
      "description": "Consistent hash on job_id for scheduler shards. Each shard owns subset of cron jobs. Global priority coordinator. Autoscaling worker pools per job type. Integration with Temporal for long-running sagas.",
      "components": [
        "Sharded schedulers",
        "Worker autoscaling",
        "Temporal integration",
        "Catch-up coalescing",
        "Multi-region standby"
      ],
      "trigger": "Complex workflows need compensation logic — migrate long DAGs to Temporal"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Job schedule accuracy",
        "target": "± 5 sec of cron fire time",
        "rationale": "Billing/report jobs must fire on time"
      },
      {
        "metric": "Dedup correctness",
        "target": "100%",
        "rationale": "Zero duplicate side effects for financial jobs"
      },
      {
        "metric": "Scheduler failover time",
        "target": "< 60s",
        "rationale": "Lease TTL bounds recovery"
      },
      {
        "metric": "P0 job queue wait",
        "target": "< 30s p99",
        "rationale": "Critical jobs can't wait behind batch"
      }
    ],
    "incidents": [
      {
        "scenario": "Cron storm after 4-hour scheduler outage",
        "detection": "Job queue depth > 100K; 500 cron jobs fire simultaneously on recovery",
        "mitigation": "Coalesce missed fires to single execution; rate-limit worker dispatch; prioritize P0; extend catch-up window to 24h"
      },
      {
        "scenario": "Duplicate job execution detected (double charge)",
        "detection": "Reconciliation finds two ledger entries for same dedup_key",
        "mitigation": "Halt scheduler; audit lock TTL config; verify fencing tokens on workers; add DB-level UNIQUE on side-effect records"
      },
      {
        "scenario": "DAG job stuck — dependency never resolves",
        "detection": "Job C in PENDING for > 24h; upstream job A in RUNNING with expired lease",
        "mitigation": "Lease expiry marks A as FAILED; cascade skip or retry per policy; alert on DAG stall > 1h; manual override API for ops"
      }
    ],
    "costDrivers": [
      "Worker compute: dominant cost — autoscale to zero for batch queues",
      "PostgreSQL metadata: small (< 100 GB) even at 1M jobs",
      "etcd/Redis for locks: low cost but critical path — HA cluster required"
    ],
    "multiRegion": "Single active scheduler region initially. Standby region for failover (cold/warm). Cron jobs run in one region only — avoid dual-fire. Global jobs: designate primary region per job. Cross-region worker dispatch adds latency — keep workers regional."
  }
} as any,
  title: "Design a Distributed Job Scheduler (Quartz / Airflow)",
  order: 28,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer about one-time vs recurring jobs, retry policy, and priority support. DAG dependencies and exactly-once execution are common senior probes.</p>
          <ul>
          <li><strong>Submit jobs</strong>: Submit jobs to be executed at a specific time or on a recurring schedule (cron-like)</li>
          <li><strong>One-time jobs</strong>: Execute once at a specific time (e.g., "send email at 3pm tomorrow")</li>
          <li><strong>Recurring jobs</strong>: Execute on a schedule (e.g., "every 5 minutes", "daily at midnight", cron expressions)</li>
          <li><strong>Job priorities</strong>: Support priority levels (critical, high, normal, low)</li>
          <li><strong>Job dependencies</strong>: Job B runs only after Job A completes (DAG execution)</li>
          <li><strong>Retry on failure</strong>: Configurable retry policy (max retries, backoff strategy)</li>
          <li><strong>Job status</strong>: Track status (pending, scheduled, running, completed, failed, cancelled)</li>
          <li><strong>Job cancellation</strong>: Cancel a pending or scheduled job</li>
          <li><strong>Effectively-once per schedule</strong>: At-least-once dispatch with idempotent workers + dispatch locks: duplicate runs produce the same side effect once</li>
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
          <p>Your interviewer will care most about at-least-once execution with no lost jobs on this problem. Scheduler HA and idempotent workers are how you make retries safe — name that early.</p>
          <ul>
          <li><strong>Reliability</strong>: Jobs must never be lost; scheduled jobs must execute even if nodes fail</li>
          <li><strong>Scalability</strong>: Support millions of scheduled jobs, thousands executing concurrently</li>
          <li><strong>Low Latency</strong>: Jobs execute within 1 second of their scheduled time</li>
          <li><strong>High Availability</strong>: 99.99%: scheduler failure means jobs don't run</li>
          <li><strong>Fault Tolerant</strong>: Survive node failures, network partitions</li>
          <li><strong>Idempotent Execution</strong>: Same job running twice should produce the same result (or be deduplicated)</li>
          <li><strong>Ordered</strong>: Respect job dependencies and priorities</li>
        </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Metric", "Value"]}
            rows={[
              { metric: "Total scheduled jobs", value: "1M (active definitions + instances)" },
              { metric: "Jobs executing / minute", value: "100K" },
              { metric: "Jobs executing / sec", value: "~1,700 (10K peak)" },
              { metric: "Avg job duration", value: "30 seconds" },
              { metric: "Concurrent running jobs", value: "~50K" },
              { metric: "Job metadata size", value: "1 KB" },
              { metric: "Storage", value: "1M × 1 KB ≈ 1 GB (hot); history in PG cold store" },
            ]}
          />
          <CodeBlock language="text" code={`Scale insight: Only jobs due within 24h live in Redis timer buckets.
1M+ future jobs stay in PostgreSQL cold store; daily migration loads tomorrow's jobs into Redis ZSETs.`} />
        </div>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: compare Redis ZSET timer buckets vs a hierarchical time wheel before committing to one.</p>
          </div>
          <p>
            Walk your interviewer through the diagram by job lifecycle. Jobs are submitted via API, persisted in a durable store, and placed in Redis ZSET timer buckets when due within 24 hours.
            A leader-elected scheduler polls due buckets, dispatches to worker pools with at-least-once guarantees, and workers use idempotency keys so retries are safe.
            Failed jobs follow a configurable backoff retry policy; completed jobs archive to cold storage.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            Next we walk through each box on the diagram. Job storage, timer-based scheduling, and worker execution are separate concerns.
          </p>
          <section>
            <p>The job store is the durable source of truth — every submission lands here before scheduling.</p>
            <h3>1. Job Store (CRUD API)</h3>
            <p>Entry point for all job submissions and status queries. On job submission, the service validates payload, checks idempotency using an <code>idempotency_key</code>, writes metadata to PostgreSQL, computes the target timer bucket, and adds the job ID to the Redis ZSET timer bucket if scheduled within the next 24 hours.</p>
          </section>

          <section>
            <p>Pre-computed rankings live here so reads never sort at query time.</p>
            <h3>2. Time-Bucket Strategy (Redis ZSETs) ⭐</h3>
            <p>To avoid scanning one massive 100M-entry set, we partition jobs into 1-minute buckets. Each bucket is a Redis Sorted Set: <code>timer:bucket:{"{minute_timestamp}"}</code> containing job IDs scored by their exact execution second.</p>
            <AsciiDiagram diagram={timerBucketAscii} />
          </section>

          <section>
            <p>The scanner loop polls Redis ZSET timer buckets and dispatches jobs that are due now.</p>
            <h3>3. Schedule Manager (Scanner Loop) ⭐</h3>
            <p>Runs on a leader node elected via etcd/ZooKeeper. Every second, it polls the current and previous minute buckets using <code>ZRANGEBYSCORE</code> to handle boundary stragglers. It atomically claims a job using <code>ZREM</code>, sets a belt-and-suspenders dispatch lock, updates the database status, and publishes the job to Kafka.</p>
          </section>

          <section>
            <p>Matching couriers or drivers to requests is the operational core.</p>
            <h3>4. Job Dispatcher (Priority-Based Routing)</h3>
            <p>Separate Kafka topics are used for each priority level (e.g., <code>jobs.critical</code>, <code>jobs.high</code>, <code>jobs.normal</code>, <code>jobs.low</code>). This isolates workloads, prevents head-of-line blocking, and allows independent scaling of worker pools.</p>
          </section>

          <section>
            <p>Workers pull or receive jobs and report completion.</p>
            <h3>5. Worker Pool & Executor Lifecycle</h3>
            <p>Workers are organized in consumer groups per priority topic. The execution loop includes:</p>
            <ol>
              <li>Consume job from Kafka topic.</li>
              <li>Acquire distributed execution lock: <code>SET job:exec:{"{id}"} {"{worker_id}"} NX EX {"{timeout*2}"}</code> to prevent duplicate execution during rebalances.</li>
              <li>Check DB status (idempotency check): skip if already <code>completed</code>.</li>
              <li>Update DB status to <code>running</code> and record start time.</li>
              <li>Execute the actual job payload (HTTP call, script, etc.).</li>
              <li>On success, mark <code>completed</code>, release lock, trigger callbacks, and trigger dependent jobs.</li>
              <li>On failure, increment retry count and schedule retry using exponential backoff with jitter. If max retries exhausted, push to Dead Letter Queue (DLQ).</li>
            </ol>
          </section>

          <section>
            <p>The scheduler leader assigns work — HA here prevents lost jobs.</p>
            <h3>6. Recurring Job Scheduler</h3>
            <p>Triggered upon a recurring job's completion. The scheduler parses the cron expression, handles timezone shifts/DST transitions, computes the next execution time, and inserts a new job record in the database. Future instances are queued in Redis only when they fall within the 24-hour hot window.</p>
          </section>

          <section>
            <p>DAG dependencies mean job B waits for job A — the resolver tracks completion before dispatch.</p>
            <h3>7. DAG Dependency Resolver ⭐</h3>
            <p>Handles Job C → [Job A, Job B] dependencies using atomic Redis counters. When Job C is submitted with dependencies, an edge database record is created and a Redis counter is set: <code>SET deps:job_C 2</code>. As parent jobs complete, they decrement the counter; once it hits 0, Job C is dispatched immediately.</p>
            <AsciiDiagram diagram={dagDependencyAscii} />
          </section>

          <section>
            <p>Jobs that exhaust retries land in a DLQ for manual inspection — never silently drop.</p>
            <h3>8. Dead Letter Queue (DLQ)</h3>
            <p>Failed jobs that exhaust all retries land in <code>jobs.dead-letter</code>. The DLQ consumer logs the full traceback, increments metrics, and triggers alerts (PagerDuty for critical failures). Admin consoles allow manual inspection, payload modification, and re-enqueueing.</p>
          </section>

          <section>
            <p>Callbacks notify upstream systems when jobs complete — async with retry like webhooks.</p>
            <h3>9. Callback Service</h3>
            <p>Delivers job results to target services asynchronously. It retries 3x with exponential backoff. If callback fails completely, the job's completed state remains intact; callback delivery is decoupled and best-effort.</p>
          </section>

          <section>
            <p>Effectively-once means at-least-once dispatch plus idempotent workers — state the combo explicitly.</p>
            <h3>10. Effectively-Once Execution</h3>
            <p>True exactly-once is impossible across distributed systems without transactional infrastructure. We achieve <strong>effectively-once</strong> via three layers: 1) Atomic <code>ZREM</code> claim on Redis timer bucket, 2) Distributed dispatch lock (<code>SET NX</code> with fencing token), and 3) Worker execution lock + DB idempotency check (skip if status = completed). Duplicate dispatches may occur but produce the same side effect once.</p>
          </section>
          <section>
            <p>The event bus decouples producers from consumers and buffers traffic spikes.</p>
            <h3>Event Bus Design (Kafka)</h3>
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
          <p>Submit job, get status, and cancel endpoints. Show cron expression format.</p>
          <section>
            <h3>Submit One-Time Job</h3>
            <CodeBlock language="http" code={`POST /api/v1/jobs
Content-Type: application/json

{
  "job_type": "send_email",
  "execute_at": "2026-03-14T15:00:00Z",
  "priority": "normal",
  "payload": {
    "to": "user@example.com",
    "template": "welcome_email",
    "vars": {"name": "Alice"}
  },
  "retry_policy": {
    "max_retries": 3,
    "backoff": "exponential",
    "initial_delay_sec": 60
  },
  "callback_url": "https://myservice.com/job-callback"
}

Response: 201 Created
{
  "job_id": "job-uuid-12345",
  "status": "scheduled",
  "execute_at": "2026-03-14T15:00:00Z"
}`} />
          </section>

          <section>
            <h3>Submit Recurring Job</h3>
            <CodeBlock language="http" code={`POST /api/v1/jobs/recurring
Content-Type: application/json

{
  "job_type": "generate_report",
  "cron_expression": "0 0 * * *",
  "timezone": "America/New_York",
  "payload": {"report_type": "daily_sales"},
  "priority": "high"
}

Response: 201 Created
{
  "recurring_id": "rec-uuid-67890",
  "next_execute_at": "2026-03-15T00:00:00-04:00"
}`} />
          </section>

          <section>
            <h3>Get Job Status</h3>
            <CodeBlock language="http" code={`GET /api/v1/jobs/job-uuid-12345

Response: 200 OK
{
  "job_id": "job-uuid-12345",
  "status": "completed",
  "execute_at": "2026-03-14T15:00:00Z",
  "started_at": "2026-03-14T15:00:01Z",
  "completed_at": "2026-03-14T15:00:05Z",
  "retries": 0,
  "result": {"email_sent": true}
}`} />
          </section>

          <section>
            <h3>Cancel Job</h3>
            <CodeBlock language="http" code={`DELETE /api/v1/jobs/job-uuid-12345

Response: 200 OK
{
  "status": "cancelled"
}`} />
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
          <p>Job metadata, execution state machine, and worker heartbeat registry.</p>
          <section>
            <h3>PostgreSQL Schema</h3>
            <CodeBlock language="sql" code={`CREATE TABLE jobs (
    job_id          UUID PRIMARY KEY,
    job_type        VARCHAR(64) NOT NULL,
    status          VARCHAR(20) NOT NULL,    -- scheduled, dispatched, running, completed, failed, cancelled
    priority        SMALLINT DEFAULT 3,      -- 1=critical, 2=high, 3=normal, 4=low
    payload         JSONB,
    execute_at      TIMESTAMP NOT NULL,
    started_at      TIMESTAMP,
    completed_at    TIMESTAMP,
    retry_count     INT DEFAULT 0,
    max_retries     INT DEFAULT 3,
    backoff_strategy VARCHAR(20),
    next_retry_at   TIMESTAMP,
    result          JSONB,
    error_message   TEXT,
    callback_url    TEXT,
    created_by      VARCHAR(128),
    created_at      TIMESTAMP,
    updated_at      TIMESTAMP,
    INDEX idx_execute (status, execute_at),
    INDEX idx_type (job_type, status)
);

CREATE TABLE recurring_jobs (
    recurring_id    UUID PRIMARY KEY,
    job_type        VARCHAR(64),
    cron_expression VARCHAR(64),
    timezone        VARCHAR(64),
    payload         JSONB,
    priority        SMALLINT,
    is_active       BOOLEAN DEFAULT TRUE,
    last_executed   TIMESTAMP,
    next_execute_at TIMESTAMP,
    created_at      TIMESTAMP
);

CREATE TABLE job_deps (
    parent_job_id   UUID NOT NULL,
    child_job_id    UUID NOT NULL,
    PRIMARY KEY (parent_job_id, child_job_id),
    INDEX idx_child (child_job_id)
);`} />
          </section>

          <section>
            <h3>Redis Key Schemas</h3>
            <CodeBlock language="text" code={`# Time bucket ZSET for due jobs in a given minute
Key:    timer:bucket:{minute_epoch}
Type:   ZSET (member: job_id, score: exact_timestamp_seconds)

# Lock to ensure single dispatch of a job from scheduler
Key:    job:dispatch:{job_id}
Type:   String (value: 1, TTL: 60s)

# Lock held by worker during job execution
Key:    job:exec:{job_id}
Type:   String (value: worker_id, TTL: job_timeout * 2)

# DAG dependency counter tracking unmet parent completions
Key:    deps:{child_job_id}
Type:   String (value: remaining_parent_count)`} />
          </section>

          <section>
            <h3>Kafka Topics Catalog</h3>
            <ul>
              <li><code>jobs.critical</code>: High-priority, dedicated worker pool.</li>
              <li><code>jobs.high</code>: Processed with high priority.</li>
              <li><code>jobs.normal</code>: Default task pipeline.</li>
              <li><code>jobs.low</code>: Low priority/batch processing.</li>
              <li><code>jobs.dead-letter</code>: Failed tasks that exhausted all retries.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>Scheduler leader failure, duplicate execution, and stuck jobs need explicit handling.</p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={[
              { concern: "Scheduler leader crash", solution: "Standby scheduler promoted via etcd leader election in < 5s." },
              { concern: "Worker crash mid-execution", solution: "Execution lock expires → scheduler re-dispatches job after visibility timeout." },
              { concern: "Scheduler down during job times", solution: "On boot, scanner sweeps past-due scheduled jobs from PG and loads them into Redis immediately." },
              { concern: "Duplicate executions", solution: "Atomic ZREM, dispatch locks, execution locks, and idempotent handlers." },
              { concern: "Kafka brokers offline", solution: "Buffer dispatches in scheduler local memory/queue, retrying with backoff." },
              { concern: "Clock skew on nodes", solution: "Strict NTP synchronization. 1-minute time buckets are highly tolerant of millisecond skews." },
            ]}
          />
          <section>
            <h3>Retry Backoff Jitter Policy</h3>
            <p>Retries follow an exponential backoff formula: <code>delay = initial_delay * 2^attempt + random_jitter</code>. Adding random jitter prevents a thundering herd of retrying jobs from hitting downstream servers simultaneously.</p>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>Job dependencies, priority queues, and dead-letter queues are senior topics.</p>
          <section>
            <h3>Comparison with Existing Systems</h3>
            <ContentTable
              headers={["System", "Type", "Primary Use Case", "Trade-off"]}
              rows={[
                { system: "Cron", type: "Single Node", primary: "Simple server scripts", trade: "Single point of failure, no scaling." },
                { system: "Celery", type: "Task Queue", primary: "Asynchronous task execution", trade: "No robust cron/recurring scheduler built-in." },
                { system: "Airflow", type: "Workflow Engine", primary: "Heavy ETL data pipelines", trade: "High latency, not meant for sub-second jobs." },
                { system: "Quartz", type: "Distributed Java Lib", primary: "JVM-based application schedules", trade: "Coupled to Java ecosystem." },
                { system: "Temporal", type: "Stateful Workflows", primary: "Complex, reliable state machines", trade: "Heavy operational overhead." },
              ]}
            />
          </section>

          <section>
            <h3>System Metrics to Monitor</h3>
            <ul>
              <li><strong>Lag Time</strong>: Difference between scheduled and actual start execution time (target &lt; 1s).</li>
              <li><strong>Success Rate</strong>: Completed vs failed jobs (target &gt; 99.9%).</li>
              <li><strong>DLQ Depth</strong>: Backlog of permanently failed tasks (alert if growing).</li>
              <li><strong>Resource Utilization</strong>: Redis CPU/RAM, worker CPU utilization.</li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>FR/NFR and at-least-once semantics (3 min)</li>
                <li>Redis ZSET timer buckets vs time wheel (7 min)</li>
                <li>Leader-elected scheduler for cron dispatch (6 min)</li>
                <li>Idempotency keys for safe retries (5 min)</li>
                <li>Worker pool execution and backoff (4 min)</li>
              </ul>
            </li>
              <li>Compare with Temporal (durable sagas, compensation) and Airflow (batch ETL DAGs) — use this scheduler for sub-second cron; migrate complex workflows to Temporal.</li>
              <li>Choose Redis ZSET timer buckets over hierarchical timing wheels when you need persistence and shardability; wheels win for in-memory O(1) expire at fixed granularity.</li>
              <li>Frame as a priority queue with at-least-once execution — distinguish scheduling (when) from execution (who).</li>
              <li>Explain leader-elected scheduler for cron triggers vs worker pool pulling from a Distributed Message Broker.</li>
              <li>Cover job deduplication via idempotency keys and lease-based claiming so crashed workers don&apos;t lose jobs permanently.</li>
              <li>Discuss retry with exponential backoff, dead-letter queue, and max-attempt limits for poison jobs.</li>
              <li>Mention DAG dependencies (job B after job A) using a workflow graph, not flat queue ordering.</li>
              <li>Common pitfall: polling the DB every second for due jobs — use time-bucketed scheduling or delay queues instead.</li>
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
          <p>Your interviewer will push on worker dispatch model and queue backend. Walk through push vs pull and state what you&apos;d pick for million-job cron scheduling.</p>
          <section>
            <h3>1. End-to-End Execution Flow</h3>
            <p>For a job scheduled at 15:00:00:</p>
            <ul>
              <li><strong>T - 60m (Submission)</strong>: Client submits job. PG records it. Added to Redis ZSET timer bucket for 15:00.</li>
              <li><strong>T - 0 (Execution)</strong>: Scheduler leader scans ZSET, claims job via ZREM, updates PG to <code>dispatched</code>, publishes to Kafka.</li>
              <li><strong>T + 100ms (Execution)</strong>: Worker consumes from Kafka, acquires execution lock, runs task.</li>
              <li><strong>T + 5s (Completion)</strong>: Task finishes. Worker updates status to <code>completed</code> in PG and releases lock.</li>
            </ul>
          </section>

          <section>
            <h3>2. Race Conditions in Distributed Scheduling</h3>
            <p><strong>Split-Brain Schedulers</strong>: If leader election splits and two instances scan the same bucket, Redis atomic <code>ZREM</code> ensures only one instance receives <code>1</code> (claimed) while the other receives <code>0</code> (skipped).</p>
            <p><strong>Bucket Boundary Misses</strong>: A job scheduled at 15:00:59.9 might be missed if the scanner runs at 15:00:59.5 and never looks back. By scanning both the <strong>current</strong> and <strong>previous</strong> buckets, stragglers are always processed.</p>
          </section>

          <section>
            <h3>3. Scale Out Timer Buckets</h3>
            <p>If 100M jobs exist in a single Redis instance, memory consumption and single-threaded ZSET operations bottleneck the CPU. We resolve this by sharding buckets across Redis nodes using consistent hashing: <code>timer:bucket:{"{minute}"}:{"{hash(job_id) % 16}"}</code>, distributing the scanning workload among scheduler shards.</p>
          </section>

          <section>
            <h3>4. Timer Approaches Comparison</h3>
            <ul>
              <li><strong>Redis Sorted Set</strong>: Perfect balance of speed, memory, and persistence. Shards easily.</li>
              <li><strong>Hierarchical Timing Wheel</strong>: O(1) performance but difficult to persist and distribute cleanly.</li>
              <li><strong>Database Polling (SKIP LOCKED)</strong>: Extremely durable but constant polling stresses relational indexes. Highly useful as a backup fallback.</li>
            </ul>
          </section>

          <section>
            <h3>5. Delivery Guarantees</h3>
            <p>We choose <strong>At-Least-Once Delivery</strong> combined with <strong>Idempotent Handlers</strong>. If a worker crashes mid-task, the visibility lock expires and the job is re-dispatched. Workers must check for duplicate keys in their application handlers to avoid double-processing side effects.</p>
          </section>
        </div>
      ),
    },
  ],
};
