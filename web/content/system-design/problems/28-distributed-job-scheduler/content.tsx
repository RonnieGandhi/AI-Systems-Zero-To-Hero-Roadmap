import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, timerBucketAscii, dagDependencyAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const kafkaEventDesignYaml = `# Kafka Topic Architecture and Partition Topology
topics:
  jobs.critical:
    priority: 1
    partitions: 16
    consumers: "dedicated critical worker pool"
    use_cases: ["billing", "fraud alerts", "payment reconciliation"]

  jobs.high:
    priority: 2
    partitions: 32
    consumers: "shared high priority workers"

  jobs.normal:
    priority: 3
    partitions: 64
    partition_key: "job_id"
    consumers: "default worker pool"
    producers: "Schedule Manager after atomic ZREM claim and dispatch record"

  jobs.low:
    priority: 4
    partitions: 32
    consumers: "idle only batch workers"

  jobs.dead_letter:
    partitions: 8
    producers: "Worker Pool after max retries are exhausted"
    consumers: ["DLQ inspector", "on-call alerts", "manual retry console"]

configuration:
  replication_factor: 3
  min_insync_replicas: 2
  producer_acks: "all"
  producer_idempotence: true
  dispatch_path: "Redis ZREM claim -> PG status=dispatched with dispatched_at -> Kafka publish, while stale dispatched jobs are reconciled and republished idempotently"
  execution_path: "worker consume -> exec lease -> run payload -> PG completed/failed"`;

const jobSchedulerApiSignatures = `// Core Domain Types
export type JobId = string;
export type RecurringJobId = string;
export type IsoTimestamp = string;

export type JobPriority = "critical" | "high" | "normal" | "low";

export type JobStatus =
  | "pending"
  | "scheduled"
  | "dispatched"
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

export interface RetryPolicy {
  maxRetries: number;
  backoff: "exponential" | "fixed" | "linear";
  initialDelaySec: number;
  maxDelaySec?: number;
  jitterRatio?: number;
}

export type MisfirePolicy = "fire_all" | "fire_once" | "skip";
export type ConcurrencyPolicy = "allow" | "forbid" | "replace";

export interface SubmitOneTimeJobRequest {
  jobType: string;
  executeAt: IsoTimestamp; // ISO 8601 UTC timestamp
  priority?: JobPriority;
  payload: Record<string, unknown>;
  retryPolicy?: RetryPolicy;
  callbackUrl?: string;
  idempotencyKey?: string;
}

export interface SubmitRecurringJobRequest {
  jobType: string;
  cronExpression: string; // Standard five field cron format
  timezone: string;       // IANA timezone, e.g., "America/New_York"
  priority?: JobPriority;
  payload: Record<string, unknown>;
  retryPolicy?: RetryPolicy;
  callbackUrl?: string;
  idempotencyKey?: string;
  misfirePolicy?: MisfirePolicy;
  concurrencyPolicy?: ConcurrencyPolicy;
}

export interface SubmitOneTimeJobResponse {
  jobId: JobId;
  status: JobStatus;
  executeAt: IsoTimestamp;
}

export interface SubmitRecurringJobResponse {
  recurringId: RecurringJobId;
  nextExecuteAt: IsoTimestamp;
}

export interface JobExecutionRecord {
  jobId: JobId;
  status: JobStatus;
  executeAt: IsoTimestamp;
  startedAt?: IsoTimestamp;
  completedAt?: IsoTimestamp;
  retries: number;
  callbackDeliveryId?: string;
  result?: Record<string, unknown>;
  errorMessage?: string;
}

export interface CancelResponse {
  status: "cancelled";
}

// Client Interface for Distributed Job Scheduling
// Public job APIs use canonical UTC timestamps and idempotency keys for safe retries.
export interface JobSchedulerClient {
  submitOneTimeJob(req: SubmitOneTimeJobRequest): Promise<SubmitOneTimeJobResponse>;
  submitRecurringJob(req: SubmitRecurringJobRequest): Promise<SubmitRecurringJobResponse>;
  getJobStatus(jobId: JobId): Promise<JobExecutionRecord>;
  cancelJob(jobId: JobId): Promise<CancelResponse>;
  cancelRecurringJob(recurringId: RecurringJobId): Promise<CancelResponse>;
}`;

const redisKeySchemasYaml = `# Time bucket ZSET for due jobs in a given minute
timer:bucket:{minute_epoch}:{shard_id}:
  type: ZSET
  member: job_id
  score: exact_timestamp_seconds
  purpose: "Partitions jobs into minute-based buckets, where shard_id is 0 in the baseline deployment and distributes buckets across Redis nodes at scale"

# Distributed lock to guarantee single dispatch by the scheduler
job:dispatch:{job_id}:
  type: String
  value: "1"
  ttl_seconds: 60
  purpose: "Belt-and-suspenders lock preventing duplicate worker queue enqueue"

# Distributed execution lease held by worker during job processing
job:exec:{job_id}:
  type: String
  value: "{worker_id}:{fencing_token}"
  ttl_seconds: "min(job_timeout * 2, 300) with periodic renewal, ensuring the lease remains bounded independently of the full job duration"
  purpose: "Prevents concurrent execution after Kafka rebalances, while fencing tokens reject stale workers"

# DAG dependency counter tracking unmet upstream parent completions
deps:{child_job_id}:
  type: String (integer counter)
  value: remaining_parent_count
  purpose: "Atomic DECR on parent success, dispatching the child job immediately when the counter reaches 0"`;

const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "28-distributed-job-scheduler",
  quickCard: {
    kind: "hld",
    archetype: "A time-indexed dispatcher. Redis timer buckets find due jobs fast, and dedup keys, leases and fencing tokens turn at-least-once delivery into effectively once.",
    decisions: [
      { choice: "Redis ZSET timer buckets scored by exact second", why: "The scanner reads one minute bucket, and only jobs due within 24 hours are loaded from PostgreSQL." },
      { choice: "Atomic `ZREM` claim before every dispatch", why: "When split-brain schedulers scan the same bucket, only the one whose `ZREM` succeeds publishes." },
      { choice: "Dedup key `hash(recurring_id, scheduled_fire_time)`", why: "A unique index with `ON CONFLICT DO NOTHING` creates each occurrence once, even on retried submissions." },
      { choice: "Execution lease with a fencing token", why: "A crashed worker's lease expires so another retries, and stale workers are rejected by the monotonic token." },
      { choice: "Priority Kafka topics with reserved worker capacity", why: "About 70% of capacity is held for P0 and P1, so batch jobs cannot starve interactive ones." },
    ],
    numbers: [
      { label: "active scheduled jobs", value: "1M" },
      { label: "peak job executions", value: "10K executions/sec" },
      { label: "scheduler failover target", value: "< 60s" },
      { label: "P0 queue wait SLO", value: "< 30s p99" },
    ],
    failures: [
      { what: "Cron dispatch storm after a long scheduler outage", fix: "Coalesce past-due runs into one trigger, rate-limit worker dispatch and prioritize the critical queues." },
      { what: "Kafka publish fails after the job was claimed", fix: "PostgreSQL keeps `status=dispatched` with `dispatched_at`, and a reconciliation loop republishes stale jobs idempotently with backoff." },
      { what: "Duplicate execution on a payment job", fix: "Halt the queue, audit lock TTLs, enforce monotonic fencing tokens and add unique constraints on side-effect records." },
    ],
    followUps: [
      "Job C depends on A and B. How is C released exactly once, and what if the Redis counter is lost?",
      "How do you handle DST gaps and repeats in cron, and what is the catch-up policy after downtime?",
      "Why Redis sorted sets over timing wheels, and how do you shard timer buckets past one Redis node?",
    ],
  },
  stars: 4,
  category: "infrastructure",
  difficulty: "medium",
  companies: ["Google", "Netflix", "Airbnb", "Uber"],
  apiErrorDomains: ["queue"],
  relatedConcepts: [
    "17-message-queues-fundamentals",
    "05-consistent-hashing",
    "08-replication-failover-and-leader-election",
    "31-system-design-interview-patterns",
  ],
  seniorDepth: {
    slug: "28-distributed-job-scheduler",
    targetLevel: "staff",
    sheetGuidance: {
      arch25: "As an orchestration problem, expect in-depth discussion on effectively once semantics, deduplication strategies, cron parsing edge cases, and distributed locks to prevent double execution.",
      arch50: "Expand to priority queues, job DAG dependencies, lease based execution, and worker pool autoscaling.",
      arch75: "At staff level, compare directly with Temporal and Airflow, examine clock skew in cron, mitigate split brain during scheduler failover, and manage large scale backfills.",
    },
    preamble: {
      prompt: "Design a distributed job scheduler that runs recurring (cron) and one time jobs across a cluster of workers. Support job priorities, dependencies (DAGs), at least once delivery with effectively once side effects for idempotent handlers, and deduplication of duplicate submissions.",
      clarifyingQuestions: [
        {
          question: "Exactly once, at least once, or at most once?",
          why: "End to end exactly once behavior across arbitrary external side effects requires transactional coordination. At least once delivery with idempotent handlers and deduplication is the production default.",
        },
        {
          question: "How many jobs per second and max concurrent executions?",
          why: "Handling 10,000 jobs per second drives sharded scheduler metadata storage and worker pool sizing.",
        },
        {
          question: "Do jobs have dependencies (DAG) or are they independent?",
          why: "DAGs require topological sort, dependency tracking, and failure propagation.",
        },
        {
          question: "What's the max job duration and retry policy?",
          why: "Long running jobs require periodic lease renewal. Short jobs can use faster retries with exponential backoff.",
        },
      ],
      inScope: [
        "Cron scheduling with timezone support",
        "Effectively once side effects through submission deduplication and execution leases",
        "Priority based job queuing",
        "Distributed leases for single active execution",
        "Job DAGs with dependency resolution",
        "Worker assignment and lease management",
      ],
      outOfScope: [
        "Full workflow engine with sagas and compensation, which is compared with Temporal instead",
        "Building a container orchestrator because Kubernetes handles that layer",
        "Real time streaming job processing",
      ],
      assumptions: [
        "1M scheduled jobs, 10K executions/sec peak",
        "Jobs are idempotent or deduplicable through an idempotency key",
        "Max job duration: 4 hours, typical duration: 30 seconds",
        "At least once delivery with effectively once side effects for idempotent or deduplicated handlers",
      ],
    },
    probes: [
      {
        question: "How do you achieve effectively once side effects in a distributed scheduler?",
        answer: "True exactly once is impossible across distributed failures, so the design targets an effectively once execution guarantee through three coordinated layers. First, deduplication at submission uses an idempotency key derived from job name and schedule window stored in PostgreSQL with a unique constraint to reject duplicate submissions. Second, a distributed lock at execution ensures only one worker acquires a lease on the job ID using etcd or Redis SET NX EX. Third, workers implement idempotent handlers by checking the job completion record in the database before applying downstream side effects. If a worker crashes mid-execution, its lease expires and another worker acquires the task, requiring the handler to resume from a durable checkpoint or safely re-run idempotent operations. This mirrors transactional stream processing where producers, consumers, and commit offsets coordinate within a single atomic boundary.",
        level: "staff",
      },
      {
        question: "How does deduplication work for duplicate job submissions?",
        answer: "For recurring jobs, the deduplication key is computed from the recurring schedule identity and its exact scheduled fire time, for example hash(recurring_id, scheduled_fire_time). This ensures that the same recurring occurrence is created only once without causing two different recurring schedules to collide. The key is stored in PostgreSQL with a UNIQUE constraint, and INSERT ... ON CONFLICT DO NOTHING either creates the instance or returns the existing job ID if it was already created. Client-provided idempotency keys handle network retries during submission, while scheduler-generated occurrence keys guard internal recurring intervals. Deduplication metadata is retained long enough to cover the maximum retry window, with older execution records handled by the job history retention policy. High-frequency schedules can use the same occurrence identity at a finer interval rather than relying on a vague same-minute rule.",
        level: "senior",
      },
      {
        question: "Explain cron parsing and the edge cases that break schedulers.",
        answer: "Standard cron defines five fields: minute, hour, day of month, month, and day of week. Several edge cases frequently break production schedulers. First, daylight saving time spring forward can skip scheduled times such as 2:30 AM, so the scheduler needs a policy to skip the occurrence or move it to the next valid minute such as 3:00 AM. Second, daylight saving time fall back can repeat an hour such as 1:30 AM, so the scheduler needs a policy to execute the occurrence once or twice. Third, an L flag for the last day of the month must account for months with different lengths such as February. Fourth, timezones must be stored with their canonical IANA identifier such as America/New_York and converted to UTC instants for execution. Fifth, scheduler downtime requires a catch up policy that can fire every missed run or coalesce missed runs into a single execution to avoid a dispatch storm. Production engines use mature libraries such as Quartz or croniter rather than handwritten parsers. Leap second behavior should follow the platform time service rather than custom scheduler logic.",
        level: "senior",
      },
      {
        question: "How do distributed locks prevent double execution during scheduler failover?",
        answer: "When the scheduler assigns a job to a worker, it acquires a bounded execution lease in etcd or another lease store. The lease is renewed periodically rather than spanning the full job duration, and the worker sends heartbeats about every one third of the lease period. If a scheduler or worker instance dies, the lease eventually expires and another worker can retry the job. Every renewal and downstream side effect carries a monotonically increasing fencing token. Databases or APIs validate the token and reject requests from stale workers. Redis SET NX EX can provide a lightweight lease but does not by itself provide fencing tokens, so etcd revision based leases are preferred for mission critical execution.",
        level: "staff",
      },
      {
        question: "How do you implement priority scheduling?",
        answer: "Priority scheduling isolates traffic into critical, high, normal, and low queues. These map to P0, P1, P2, and P3. The worker pool statically reserves roughly 70% of execution capacity for P0 and P1 while capping lower priority P2 and P3 work at the remaining 30%, which prevents long running batch jobs from starving interactive work. Within each priority tier, jobs execute FIFO or use fair share scheduling per tenant. To avoid starvation, queue aging promotes lower priority jobs after a configured wait such as one hour. Preemption is reserved for urgent critical jobs and applies only to cooperative batch jobs that support checkpoint and yield. The metadata store monitors queue depth by priority tier and triggers worker autoscaling when critical queue depth exceeds operational thresholds. For a separate ready queue, a sorted set can use a score calculated as priority multiplied by 10^12 plus the epoch timestamp to maintain deterministic priority ordering.",
        level: "senior",
      },
      {
        question: "How do job DAGs work when job C depends on A and B?",
        answer: "Directed Acyclic Graphs model execution order through adjacency lists where downstream jobs record their upstream dependencies. The scheduler keeps execution status in the same lifecycle used by normal jobs, while dependency state separately records whether a child is ready to run. When parent jobs A and B both reach completed successfully, the resolver atomically decrements the Redis dependency counter for child C. When the counter reaches zero, C becomes schedulable and is dispatched. Topological sorting at submission validates that the graph contains no cycles. If an upstream job fails, dependency failure propagation marks downstream jobs failed or cancelled according to configured pipeline policies. The completion transition that decrements child counters must itself be idempotent so duplicate completion events cannot decrement a counter twice. If Redis loses a dependency counter, the resolver reconstructs the remaining parent count from PostgreSQL before dispatching the child. Temporal is a better fit for complex long-lived business workflows with compensations and durable state, while Airflow is a better fit for batch and data-pipeline DAGs. Simple scheduler DAGs remain in the custom resolver.",
        level: "staff",
      },
      {
        question: "When a scheduler node dies, how do in flight jobs recover?",
        answer: "Scheduler instances remain stateless because durable job definitions and DAG state live in PostgreSQL, while Redis holds rebuildable timer and lease data. Standby scheduler nodes monitor the active leader through etcd leader election. During failover, the new leader scans PostgreSQL for scheduled or running jobs whose timer or execution state is stale, rebuilds the required Redis timer entries, and requeues expired work with exponential backoff. Surviving workers with stale leases are rejected by fencing tokens on heartbeat or commit. Missed recurring intervals are handled through the configured misfire policy rather than an implicit rule. With synchronous PostgreSQL replication, scheduled job definitions can target an RPO near zero. With asynchronous replication, the achievable RPO is bounded by replica lag. Leader failover and timer reconstruction should target the stated under 60 second recovery window, while worker recovery is separately bounded by the execution lease TTL.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Single Scheduler with Worker Pool",
        description: "PostgreSQL serves as the durable job metadata store while a single scheduler process polls the cron table every minute. Workers consume tasks from a shared Redis queue using at least once delivery with idempotent application handlers.",
        components: [
          "PostgreSQL job store",
          "Cron poller",
          "Redis queue",
          "Worker pool",
          "Basic retry",
        ],
        trigger: "The single scheduler becomes a single point of failure and business demands high availability with deduplication for billing jobs.",
      },
      {
        phase: "Phase 2: High Availability Scheduler with Distributed Leases",
        description: "Leader election via etcd provides automated scheduler failover. Deduplication operates through unique database constraints and distributed locks with fencing tokens, while priority queues and DAG resolution manage dependent ETL workflows.",
        components: [
          "etcd leader election",
          "Dedup store",
          "Priority queues",
          "Lease and fencing",
          "DAG engine",
        ],
        trigger: "Traffic reaching 10,000 jobs per second saturates the single scheduler node, requiring horizontal sharding.",
      },
      {
        phase: "Phase 3: Horizontally Sharded Scheduler at Scale",
        description: "Consistent hashing across job IDs partitions schedule management among independent scheduler shards. Worker pools scale automatically per priority tier, catch up policies prevent dispatch storms, and complex long running sagas integrate with Temporal.",
        components: [
          "Sharded schedulers",
          "Worker autoscaling",
          "Temporal integration",
          "Catch up coalescing",
          "Multi region standby",
        ],
        trigger: "Complex business workflows require compensations and multi step distributed sagas that exceed standard queue orchestration.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Job schedule accuracy",
          target: "± 5 sec of cron fire time",
          rationale: "Critical billing and report generation jobs must fire within their scheduled window",
        },
        {
          metric: "Dedup correctness",
          target: "100%",
          rationale: "Prevents duplicate side effects in financial transactions and billing workflows",
        },
        {
          metric: "Scheduler failover time",
          target: "< 60s",
          rationale: "Lease time to live bounds overall recovery time during failover",
        },
        {
          metric: "P0 job queue wait",
          target: "< 30s p99",
          rationale: "Critical business tasks cannot suffer head of line blocking behind large batch jobs",
        },
      ],
      incidents: [
        {
          scenario: "Cron dispatch storm after a four hour scheduler outage",
          detection: "Job queue depth exceeds 100,000 items as hundreds of recurring schedules fire simultaneously upon recovery",
          mitigation: "Coalesce past-due executions into a single trigger, rate-limit worker dispatch, prioritize critical queues, and expand the catch up reconciliation window to 24 hours",
        },
        {
          scenario: "Duplicate job execution detected during payment processing",
          detection: "Financial reconciliation discovers two ledger entries sharing the same deduplication key",
          mitigation: "Halt affected queue dispatch, audit lock TTL configurations, enforce monotonic fencing tokens on workers, and add database level unique constraints on side-effect records",
        },
        {
          scenario: "DAG execution stalled by unresolved upstream dependency",
          detection: "Child job remains in PENDING status for over 24 hours while upstream parent job holds an expired lease in RUNNING status",
          mitigation: "Expire the stalled lease, mark the parent job as FAILED, cascade skip or retry policies down the graph, alert on DAG stalls exceeding one hour, and provide an operator override API",
        },
      ],
      costDrivers: [
        "Worker compute represents the dominant operational cost, which autoscaling to zero mitigates for low priority batch queues",
        "PostgreSQL metadata footprint remains compact at under 100 GB even with one million active job definitions",
        "The etcd and Redis clusters maintain small storage requirements but sit on the critical path, necessitating high availability clustering",
      ],
      multiRegion: "The architecture deploys a single active scheduler region with a standby region configured for warm failover. Recurring jobs execute exclusively within the active region to eliminate split brain dual firing. For globally submitted jobs, a primary home region is assigned based on tenant locality. Because cross-region worker dispatch introduces network latency, worker pools run in the same cloud region as their respective database and message broker.",
    },
  },
  title: "Design a Distributed Job Scheduler (Quartz / Airflow)",
  order: 28,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Clarify whether the system must support one time execution, recurring cron schedules, retry policies, and priority tiers. In senior interviews, probe early into DAG dependencies and effectively once execution guarantees.</p>
          <ul>
            <li><strong>Job Submission</strong>: Submit one time jobs for a specific future timestamp or recurring jobs on a cron schedule.</li>
            <li><strong>One Time Execution</strong>: Execute a task once at a precise timestamp, such as delivering a reminder email at a specified time.</li>
            <li><strong>Recurring Schedules</strong>: Execute jobs repeatedly on fixed intervals or complex cron expressions with timezone support.</li>
            <li><strong>Priority Tiers</strong>: Support configurable priority tiers across critical, high, normal, and low workloads.</li>
            <li><strong>DAG Dependencies</strong>: Enforce directed acyclic graph dependencies so child jobs execute only after their parent jobs complete.</li>
            <li><strong>Configurable Retries</strong>: Support automatic retry policies with exponential backoff, jitter, and maximum retry limits.</li>
            <li><strong>Lifecycle Tracking</strong>: Track execution status across pending, scheduled, dispatched, running, completed, failed, and cancelled states.</li>
            <li><strong>Job Cancellation</strong>: Allow clients to cancel pending or scheduled one time jobs before dispatch and allow clients to cancel recurring schedule definitions.</li>
            <li><strong>Effectively Once Processing</strong>: Combine at least once dispatch with distributed execution leases and idempotent workers so duplicate deliveries produce the same side effects.</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Interviewers focus primarily on zero job loss and high scheduling precision. Emphasize high availability for the scheduler and worker idempotency early to demonstrate production readiness.</p>
          <ul>
            <li><strong>Zero Job Loss</strong>: Scheduled jobs must persist durably and remain recoverable after worker crashes, scheduler failover, or temporary broker outages.</li>
            <li><strong>High Scalability</strong>: Support millions of registered job definitions with tens of thousands of concurrent executions.</li>
            <li><strong>Low Scheduling Latency</strong>: Dispatch jobs within one second of their scheduled fire time under normal operating load.</li>
            <li><strong>High Availability</strong>: Achieve 99.99% availability because scheduler outages block time sensitive business workflows.</li>
            <li><strong>Partition Fault Tolerance</strong>: Maintain correctness through network partitions, node crashes, and leader elections.</li>
            <li><strong>Idempotent Side Effects</strong>: Guarantee that duplicate task deliveries or retries do not result in duplicate state mutations.</li>
            <li><strong>Deterministic Ordering</strong>: Respect configured priority tiers and DAG dependency constraints while enforcing fairness and starvation protection.</li>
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
              { metric: "Average job executions / minute", value: "100K" },
              { metric: "Average / peak job executions / sec", value: "~1,700 / 10K" },
              { metric: "Avg job duration", value: "30 seconds" },
              { metric: "Concurrent running jobs", value: "~50K" },
              { metric: "Job metadata size", value: "1 KB" },
              { metric: "Storage", value: "1M x 1 KB ≈ 1 GB (hot), with history preserved in PostgreSQL cold store" },
            ]}
          />
          <CodeBlock language="text" code={`Scale Insight: Only jobs due within the next 24 hours reside in Redis timer buckets.
Future jobs remain in the PostgreSQL durable store, while a rolling loader transfers jobs entering the upcoming 24 hour window into active Redis sorted sets.`} />
        </div>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the interview, compare Redis sorted set timer buckets with hierarchical timing wheels before selecting the primary storage engine.</p>
          </div>
          <p>
            The architecture separates durable persistence, time based triggering, and worker execution into distinct tiers. Jobs enter through the API Gateway, are validated by the Job Store, and persist in PostgreSQL. Jobs due within the next 24 hours are indexed in Redis sorted set timer buckets. A leader elected Schedule Manager scans due buckets every second, claims jobs atomically, records the dispatch state durably, and publishes work to priority based Kafka topics. A reconciliation loop republishes any job left in dispatched state without a confirmed Kafka publication. Workers pull tasks, acquire execution leases with fencing tokens, enforce idempotency checks, and record completion.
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
          <p>Each architectural component addresses a specialized responsibility across persistent storage, time indexed scheduling, and distributed worker execution.</p>
          <section>
            <h3>1. Job Store (CRUD API)</h3>
            <p>The Job Store serves as the durable source of truth where every submission lands before scheduling. It validates the job payload, enforces submission idempotency using a client key, persists metadata to PostgreSQL, computes the target execution window, and inserts the job ID into the Redis sorted set timer bucket when the occurrence falls within the upcoming 24 hour window.</p>
          </section>

          <section>
            <h3>2. Time Bucket Strategy (Redis ZSETs) ⭐</h3>
            <p>Partitioning scheduled jobs into granular time buckets prevents schedulers from scanning millions of future records on every tick. Each bucket is implemented as a Redis sorted set with the key <code>timer:bucket:{"{minute_timestamp}"}:{"{shard_id}"}</code>. In the baseline deployment, shard_id is 0. At scale, the shard suffix distributes timer buckets across Redis nodes. Job IDs are scored by their exact epoch execution second, so the scheduler can query only the active bucket instead of performing expensive full table scans.</p>
            <AsciiDiagram diagram={timerBucketAscii} />
          </section>

          <section>
            <h3>3. Schedule Manager (Scanner Loop) ⭐</h3>
            <p>The Schedule Manager executes on a leader node elected through etcd or ZooKeeper. Every second, the scanner loop queries the current and previous minute buckets with <code>ZRANGEBYSCORE</code> to capture due jobs and boundary stragglers. It atomically claims each due job with <code>ZREM</code>, acquires a secondary dispatch lock, records the dispatched state and timestamp in PostgreSQL, and publishes the execution event to Kafka. A reconciliation loop republishes stale dispatched jobs when publication was not confirmed.</p>
          </section>

          <section>
            <h3>4. Job Dispatcher (Priority Based Routing)</h3>
            <p>Priority based dispatch isolates workloads into dedicated Kafka topics for critical, high, normal, and low execution tiers. This prevents heavy batch workloads from causing head of line blocking for interactive jobs and enables independent autoscaling of specialized worker pools.</p>
          </section>

          <section>
            <h3>5. Worker Pool & Executor Lifecycle</h3>
            <p>Workers subscribe to priority topics through dedicated consumer groups. Each worker follows a structured execution lifecycle to maintain safety during consumer rebalancing and process crashes.</p>
            <ol>
              <li>Consume the job payload from the designated priority Kafka topic.</li>
              <li>Acquire a bounded distributed execution lease with a fencing token to prevent concurrent runs if Kafka rebalances partitions.</li>
              <li>Perform a database idempotency check by reading the current status and skipping execution if the record is already marked as completed.</li>
              <li>Update the database status to running and record the execution start timestamp.</li>
              <li>Execute the actual payload by invoking the target HTTP endpoint, script, or containerized task.</li>
              <li>Upon successful completion, conditionally transition the job to completed, release the execution lease, trigger callbacks, and notify dependent DAG nodes. Only the successful state transition may decrement dependency counters.</li>
              <li>Upon execution failure, increment the retry counter and schedule a future retry using exponential backoff with jitter, or push the task to the dead letter queue if retries are exhausted.</li>
            </ol>
          </section>

          <section>
            <h3>6. Recurring Job Scheduler</h3>
            <p>The recurring job engine calculates future executions from the cron schedule rather than from the actual completion time of the previous run. It accounts for daylight saving time transitions in the configured timezone, applies the recurring job's misfire and concurrency policies, writes the next execution instance to PostgreSQL, and places it in a Redis timer bucket only when the execution window falls within the upcoming 24 hours. Cancelling a recurring definition marks it inactive and removes its future timer entries. Any already running instance follows the configured execution policy.</p>
          </section>

          <section>
            <h3>7. DAG Dependency Resolver ⭐</h3>
            <p>The dependency resolver coordinates multi stage workflows where child tasks wait for upstream parent jobs to finish. When a job with dependencies enters the system, edge records persist in the database and an atomic Redis counter initializes to the number of prerequisite parents. Each successful parent completion decrements the child counter. When the counter reaches zero, all prerequisites are satisfied and the child job can be dispatched immediately.</p>
            <AsciiDiagram diagram={dagDependencyAscii} />
          </section>

          <section>
            <h3>8. Dead Letter Queue (DLQ)</h3>
            <p>Jobs that exhaust their configured retry budget are routed to the <code>jobs.dead_letter</code> topic. A dedicated dead letter consumer logs the complete error stack trace, increments failure metrics, and triggers on call alerts for critical workloads. Administrative interfaces allow engineers to inspect failed payloads, modify faulty parameters, and re-enqueue tasks into active processing queues.</p>
          </section>

          <section>
            <h3>9. Callback Service</h3>
            <p>The callback service delivers execution outcomes to upstream caller systems asynchronously via HTTP webhooks. It uses a stable callback delivery ID derived from the completed execution, performs three retries with exponential backoff, and sends that ID with every attempt so receivers can deduplicate repeated webhook deliveries. If callback attempts fail completely, the underlying job remains safely marked as completed because webhook delivery is decoupled as a best effort operational notification.</p>
          </section>

          <section>
            <h3>10. Effectively Once Execution</h3>
            <p>True end to end exactly once behavior across arbitrary external side effects requires transactional coordination. The scheduler instead targets <strong>effectively once side effects</strong> by combining at least once message dispatch with three defense layers: atomic <code>ZREM</code> claims on the Redis timer bucket, distributed dispatch locks using monotonic fencing tokens, and worker execution locks coupled with database idempotency checks that skip processing when records are already marked completed.</p>
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>The event bus decouples the schedule manager from worker execution pools and absorbs sudden dispatch bursts. Topics are partitioned by priority to maintain strict workload isolation.</p>
            <CodeBlock language="yaml" code={kafkaEventDesignYaml} />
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
            <h3>Client API Signatures</h3>
            <p>The scheduler exposes strongly typed interfaces for job submission, recurring schedule registration, lifecycle tracking, and cancellation.</p>
            <CodeBlock language="typescript" code={jobSchedulerApiSignatures} />
          </section>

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
  "priority": "high",
  "idempotency_key": "daily_sales_schedule_v1",
  "misfire_policy": "fire_once",
  "concurrency_policy": "forbid"
}

Response: 201 Created
{
  "recurring_id": "rec-uuid-67890",
  "next_execute_at": "2026-03-15T00:00:00-04:00"
}`} />
          </section>

          <section>
            <h3>Cancel Recurring Job</h3>
            <CodeBlock language="http" code={`DELETE /api/v1/jobs/recurring/rec-uuid-67890

Response: 200 OK
{
  "status": "cancelled"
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
  "callback_delivery_id": "cb-uuid-54321",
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
          <section>
            <h3>PostgreSQL Schema</h3>
            <p>Relational tables in PostgreSQL provide durable ACID guarantees for job definitions and DAG dependencies, while Redis key value schemas power low latency timers and distributed leases.</p>
            <CodeBlock language="sql" code={`CREATE TABLE jobs (
    job_id          UUID PRIMARY KEY,
    job_type        VARCHAR(64) NOT NULL,
    status          VARCHAR(20) NOT NULL, -- pending, scheduled, dispatched, running, completed, failed, cancelled
    priority        SMALLINT DEFAULT 3, -- 1=critical, 2=high, 3=normal, 4=low
    payload         JSONB,
    execute_at      TIMESTAMPTZ NOT NULL,
    started_at      TIMESTAMPTZ,
    dispatched_at   TIMESTAMPTZ,
    completed_at    TIMESTAMPTZ,
    retry_count     INT DEFAULT 0,
    max_retries     INT DEFAULT 3,
    backoff_strategy VARCHAR(20),
    next_retry_at   TIMESTAMPTZ,
    idempotency_key VARCHAR(128),
    dedup_key       VARCHAR(128),
    result          JSONB,
    error_message   TEXT,
    callback_url    TEXT,
    callback_delivery_id UUID,
    created_by      VARCHAR(128),
    created_at      TIMESTAMPTZ,
    updated_at      TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_jobs_idempotency
  ON jobs (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX uq_jobs_dedup_key
  ON jobs (dedup_key)
  WHERE dedup_key IS NOT NULL;

CREATE INDEX idx_execute
  ON jobs (status, execute_at);

CREATE INDEX idx_type
  ON jobs (job_type, status);

CREATE TABLE recurring_jobs (
    recurring_id    UUID PRIMARY KEY,
    job_type        VARCHAR(64) NOT NULL,
    cron_expression VARCHAR(64) NOT NULL,
    timezone        VARCHAR(64) NOT NULL,
    payload         JSONB,
    priority        SMALLINT NOT NULL DEFAULT 3,
    idempotency_key VARCHAR(128),
    misfire_policy  VARCHAR(20) NOT NULL DEFAULT 'fire_once',
    concurrency_policy VARCHAR(20) NOT NULL DEFAULT 'allow',
    is_active       BOOLEAN DEFAULT TRUE,
    last_executed   TIMESTAMPTZ,
    next_execute_at TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL
);

CREATE UNIQUE INDEX uq_recurring_idempotency
  ON recurring_jobs (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX idx_recurring_due
  ON recurring_jobs (is_active, next_execute_at);

CREATE TABLE job_deps (
    parent_job_id   UUID NOT NULL,
    child_job_id    UUID NOT NULL,
    PRIMARY KEY (parent_job_id, child_job_id)
);

CREATE INDEX idx_child
  ON job_deps (child_job_id);`} />
          </section>

          <section>
            <h3>Redis Key Schemas</h3>
            <CodeBlock language="yaml" code={redisKeySchemasYaml} />
          </section>

          <section>
            <h3>Kafka Topics Catalog</h3>
            <ul>
              <li><code>jobs.critical</code>: Critical priority queue reserved for billing, payments, and fraud alerts.</li>
              <li><code>jobs.high</code>: High priority queue for user facing interactive asynchronous tasks.</li>
              <li><code>jobs.normal</code>: Default task pipeline for standard background processing.</li>
              <li><code>jobs.low</code>: Low priority queue reserved for bulk analytics and batch processing.</li>
              <li><code>jobs.dead_letter</code>: Quarantined tasks that exhausted all configured retry attempts.</li>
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
          <p>Scheduler leader failure, duplicate execution, and stuck jobs each need explicit handling.</p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={[
              { concern: "Scheduler leader crash", solution: "Standby scheduler promoted via etcd leader election in under 5 seconds." },
              { concern: "Worker crash mid execution", solution: "The execution lease expires, allowing the scheduler to re-dispatch the job. Fencing tokens and idempotent handlers protect downstream side effects." },
              { concern: "Scheduler down during job times", solution: "Upon recovery, the scanner sweeps past due scheduled jobs from PostgreSQL, rebuilds Redis timer entries, and dispatches them according to the configured misfire policy." },
              { concern: "Duplicate executions", solution: "Atomic ZREM claims, dispatch locks, execution locks, and idempotent application handlers." },
              { concern: "Kafka brokers offline", solution: "Keep the durable dispatched record in PostgreSQL and let the reconciliation loop retry publication with exponential backoff. Scheduler local memory is not the source of truth." },
              { concern: "Clock skew on nodes", solution: "Synchronize nodes with strict NTP. One-minute time buckets tolerate minor millisecond clock variations." },
            ]}
          />
          <section>
            <h3>Retry Backoff Jitter Policy</h3>
            <p>Retries follow an exponential backoff formula: <code>delay = initial_delay * 2^attempt + random_jitter</code>. Adding random jitter decorrelates retry attempts and prevents thundering herds from overwhelming downstream services.</p>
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
          <section>
            <h3>Comparison with Existing Systems</h3>
            <p>Job dependencies, priority queues, execution leases, and dead letter handling are senior topics.</p>
            <ContentTable
              headers={["System", "Type", "Primary Use Case", "Trade-off"]}
              rows={[
                { system: "Cron", type: "Single Node", primary: "Simple server scripts", trade: "Single point of failure, no scaling." },
                { system: "Celery", type: "Task Queue", primary: "Asynchronous task execution", trade: "No robust cron or recurring scheduler built in." },
                { system: "Airflow", type: "Workflow Engine", primary: "Batch ETL and data workflows", trade: "Higher latency and heavier operational model than a lightweight scheduler." },
                { system: "Quartz", type: "Distributed Java Lib", primary: "JVM-based application schedules", trade: "Coupled to the Java ecosystem." },
                { system: "Temporal", type: "Stateful Workflows", primary: "Complex long lived workflows and sagas", trade: "Heavier operational model than a focused scheduler." },
              ]}
            />
          </section>

          <section>
            <h3>System Metrics to Monitor</h3>
            <ul>
              <li><strong>Lag Time</strong>: Difference between scheduled and actual start execution time. Target &lt; 1s.</li>
              <li><strong>Success Rate</strong>: Completed vs failed jobs. Target &gt; 99.9%.</li>
              <li><strong>DLQ Depth</strong>: Backlog of permanently failed tasks (alert if growing).</li>
              <li><strong>Resource Utilization</strong>: Redis CPU/RAM, worker CPU utilization.</li>
            </ul>
          </section>

          <section>
            <h3>Related Problems and Concepts</h3>
            <p>Explore related architectures and distributed systems foundations that connect directly to this design:</p>
            <ul>
              <li>
                <Link prefetch={false} href="/system-design/problems/32-distributed-message-broker" className="content-internal-link">
                  Distributed Message Broker
                </Link>: High throughput partitioned commit logs that decouple schedule dispatch from worker pools.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/16-distributed-stream-processing" className="content-internal-link">
                  Distributed Stream Processing
                </Link>: Real time event streaming and stateful stream joins for continuous data pipelines.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">
                  Message Queues Fundamentals
                </Link>: Queue patterns, backpressure, dead letter routing, and consumer group mechanics.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">
                  Consistent Hashing
                </Link>: Partitioning Redis time buckets and worker clusters across horizontal nodes.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">
                  Replication, Failover, and Leader Election
                </Link>: Consensus protocols and etcd leader leases ensuring high availability for the schedule manager.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">
                  System Design Interview Patterns
                </Link>: Standard architectural blueprints and communication frameworks for staff level interviews.
              </li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute pacing guide</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on the core scheduling loop first, then expand to priority queues and fault tolerance if interviewing at staff level.</p>
                <ul className="minute-cut-list">
                  <li>Requirements and effectively once side effect guarantees (3 min)</li>
                  <li>Redis sorted set timer buckets vs hierarchical timing wheels (7 min)</li>
                  <li>Leader elected Schedule Manager for cron dispatch (6 min)</li>
                  <li>Idempotency keys and distributed execution locks (5 min)</li>
                  <li>Worker pool execution, backoff retries, and dead letter queues (4 min)</li>
                </ul>
              </li>
              <li>
                Compare this design with Temporal for durable long lived workflows and Airflow for batch ETL pipelines. Use this lightweight scheduler for high throughput, low latency cron tasks, while moving durable business sagas to Temporal and large data workflows to Airflow.
              </li>
              <li>
                Recommend Redis sorted set timer buckets over hierarchical timing wheels when durable persistence and horizontal sharding are required. Timing wheels excel for transient in memory timers with constant time expiration, whereas Redis sorted sets provide crash recovery and cluster partitionability.
              </li>
              <li>
                Frame the core problem around decoupling schedule timing from worker execution. The schedule manager decides when a job becomes due, whereas decoupled worker pools determine who executes the task.
              </li>
              <li>
                Explain how a leader elected schedule manager dispatches due jobs into a{" "}
                <Link prefetch={false} href="/system-design/problems/32-distributed-message-broker" className="content-internal-link">
                  Distributed Message Broker
                </Link>{" "}
                to balance load across worker consumer groups.
              </li>
              <li>
                Highlight job deduplication using client idempotency keys and lease based claiming so that worker crashes never result in dropped tasks or unhandled duplicate mutations.
              </li>
              <li>
                Detail retry policies featuring exponential backoff with randomized jitter, dead letter queues, and maximum attempt thresholds to isolate poison pill jobs.
              </li>
              <li>
                Address DAG dependencies by explaining how atomic Redis counters and directed workflow graphs orchestrate child job triggering without flattening graph structures into simple queues.
              </li>
              <li>
                Address the common pitfall of database polling. Avoid having workers poll relational database tables every second for due jobs because index contention degrades throughput. Use time bucketed Redis sets or native delay queues for the hot scheduling path, while PostgreSQL remains the durable recovery source.
              </li>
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
            <h3>1. End-to-End Execution Flow</h3>
            <p>Your interviewer will push on the worker dispatch model and queue backend. Walk through push vs pull, then explain which choice you would use for scheduling a million jobs.</p>
            <p>Consider a recurring job scheduled for execution at 15:00:00 UTC:</p>
            <ul>
              <li><strong>T minus 60 minutes (Submission)</strong>: The client submits the job specification. PostgreSQL stores the canonical record. Because the execution time falls within the 24 hour active window, the job ID is added to the Redis sorted set timer bucket for 15:00:00.</li>
              <li><strong>T minus 0 seconds (Dispatch)</strong>: The leader scheduler scans the active bucket, atomically claims the job using <code>ZREM</code>, updates PostgreSQL status to <code>dispatched</code>, and publishes an execution event to the designated Kafka topic.</li>
              <li><strong>T plus 100 milliseconds (Worker Execution)</strong>: An available worker in the consumer group pulls the message from Kafka, obtains a distributed execution lease with a fencing token, and begins processing the job payload.</li>
              <li><strong>T plus 5 seconds (Completion)</strong>: The worker completes the task, updates the status to <code>completed</code> in PostgreSQL, releases the execution lease, triggers downstream callbacks, and evaluates dependent DAG nodes.</li>
            </ul>
          </section>

          <section>
            <h3>2. Race Conditions in Distributed Scheduling</h3>
            <p>When multiple scheduler instances experience a split brain network partition and scan the same timer bucket, atomic Redis <code>ZREM</code> operations ensure that only one instance can claim the job ID. The other instance receives zero and skips the claim. Fencing and idempotent execution still protect downstream side effects if a stale worker survives beyond its lease.</p>
            <p>Boundary race conditions can occur when a job scheduled at 15:00:59.9 is evaluated by a scanner running at 15:00:59.5. If the scanner never revisits the previous bucket, that record could remain stranded. Inspecting both the current minute and the previous minute buckets reduces that boundary window, while the durable PostgreSQL recovery sweep provides the final safety net.</p>
          </section>

          <section>
            <h3>3. Scale Out Timer Buckets</h3>
            <p>
              When managing tens of millions of jobs, a single Redis instance becomes bottlenecked by memory consumption and single-threaded CPU execution. We resolve this by sharding timer buckets across Redis nodes using{" "}
              <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">
                Consistent Hashing
              </Link>
              . Keys follow the partitioned schema <code>timer:bucket:{"{minute}"}:{"{hash(job_id) % 16}"}</code>, enabling multiple scheduler shards to concurrently scan distinct bucket partitions without contention.
            </p>
          </section>

          <section>
            <h3>4. Timer Approaches Comparison</h3>
            <p>Distributed schedulers typically evaluate three primary mechanisms for tracking upcoming execution timers:</p>
            <ul>
              <li><strong>Redis Sorted Sets</strong>: Provide an optimal balance of low latency reads, memory efficiency, and snapshot persistence, while naturally supporting horizontal sharding across cluster nodes.</li>
              <li><strong>Hierarchical Timing Wheels</strong>: Deliver constant time insertion and expiration operations, but introduce substantial complexity when persisting state across process restarts and distributing timers across a cluster.</li>
              <li><strong>Relational Database Polling (FOR UPDATE SKIP LOCKED)</strong>: Offers total ACID durability, but frequent high frequency polling can place heavy read contention on database indexes. It functions best as an initial baseline or emergency fallback.</li>
            </ul>
          </section>

          <section>
            <h3>5. Delivery Guarantees</h3>
            <p>
              The system implements <strong>at least once delivery</strong> coupled with <strong>idempotent application handlers</strong>. If an executor crashes mid-task, its visibility lease expires and the scheduler re-dispatches the work. Application handlers must verify deduplication keys or rely on atomic database upserts to guarantee that duplicate deliveries produce identical side effects.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
