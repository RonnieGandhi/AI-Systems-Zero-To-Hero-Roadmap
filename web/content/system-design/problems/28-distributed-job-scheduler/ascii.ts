export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────┐
│                    CLIENTS (Services / Admin UI)                     │
│                                                                      │
│  POST /jobs (one-time)      POST /jobs/recurring (cron)              │
│  GET /jobs/{id} (status)    DELETE /jobs/{id} (cancel)               │
└───────────────────────────────┬──────────────────────────────────────┘
                                │
                         ┌──────▼──────┐
                         │ API Gateway │
                         └──────┬──────┘
                                │
┌───────────────────────────────▼───────────────────────────────────────┐
│                      JOB SCHEDULER SERVICE                            │
│                                                                       │
│  ┌─────────────────┐  ┌────────────────────────────────────────────┐  │
│  │ Job Store       │  │  Schedule Manager (Leader-elected)         │  │
│  │ (CRUD API)      │  │                                            │  │
│  │                 │  │  ┌──────────────────────────────────────┐  │  │
│  │ • Validate job  │  │  │  Timer Bucket Scanner (every 1 sec)  │  │  │
│  │ • Write to PG   │  │  │                                      │  │  │
│  │ • Insert into   │  │  │  1. Scan current + previous bucket:  │  │  │
│  │   timer bucket  │  │  │     ZRANGEBYSCORE timer:bucket:      │  │  │
│  │ • Compute next  │  │  │       {minute} 0 {now}               │  │  │
│  │   bucket for    │  │  │  2. For each due job:                │  │  │
│  │   cron jobs     │  │  │     ZREM (atomic claim) →            │  │  │
│  │ • Return job_id │  │  │     if success → dispatch            │  │  │
│  │                 │  │  │  3. Acquire dispatch lock:           │  │  │
│  │                 │  │  │     SET job:dispatch:{id} NX EX 60   │  │  │
│  │                 │  │  │  4. Update PG: status=dispatched     │  │  │
│  │                 │  │  │  5. Publish to priority Kafka topic  │  │  │
│  │                 │  │  └──────────────────────────────────────┘  │  │
│  │                 │  │                                            │  │
│  │                 │  │  ┌──────────────────────────────────────┐  │  │
│  │                 │  │  │  Recurring Job Scheduler             │  │  │
│  │                 │  │  │                                      │  │  │
│  │                 │  │  │  On job completion:                  │  │  │
│  │                 │  │  │  1. Parse cron_expression            │  │  │
│  │                 │  │  │  2. Compute next_execute_at          │  │  │
│  │                 │  │  │  3. Insert new job into PG           │  │  │
│  │                 │  │  │  4. ZADD into future timer bucket    │  │  │
│  │                 │  │  └──────────────────────────────────────┘  │  │
│  │                 │  │                                            │  │
│  │                 │  │  ┌──────────────────────────────────────┐  │  │
│  │                 │  │  │  DAG Dependency Resolver             │  │  │
│  │                 │  │  │                                      │  │  │
│  │                 │  │  │  On job completion:                  │  │  │
│  │                 │  │  │  1. Find dependent jobs              │  │  │
│  │                 │  │  │  2. DECR deps:{child_job_id}         │  │  │
│  │                 │  │  │  3. If counter = 0 → all deps met    │  │  │
│  │                 │  │  │     → dispatch child job             │  │  │
│  │                 │  │  └──────────────────────────────────────┘  │  │
│  └─────────────────┘  └────────────────────────────────────────────┘  │
│                                                                       │
└──────┬──────────────────────┬───────────────────────┬─────────────────┘
       │                      │                       │
┌──────▼──────┐        ┌──────▼──────┐         ┌──────▼──────┐
│ PostgreSQL  │        │   Redis     │         │  ZooKeeper  │
│             │        │   Cluster   │         │  / etcd     │
│ • jobs table│        │             │         │             │
│ • recurring │        │ Timer       │         │ Leader      │
│   _jobs     │        │ Buckets:    │         │ election    │
│ • job_      │        │  ZSET per   │         │ for Schedule│
│   history   │        │  minute     │         │ Manager     │
│ • job_deps  │        │             │         │             │
│   (DAG      │        │ Exec Locks: │         │ Partition   │
│    edges)   │        │  SET NX EX  │         │ assignment  │
│             │        │             │         │ for multi-  │
│ Cold store: │        │ Dep Counters│         │ scheduler   │
│ jobs > 24h  │        │  deps:{id}  │         │             │
│ away        │        │             │         │             │
│             │        │ Rate Limits:│         │             │
│             │        │  rate_limit:│         │             │
│             │        │  {job_type} │         │             │
└─────────────┘        └─────────────┘         └─────────────┘
                              │
                              │ Hot/Cold migration:
                              │ Daily job moves tomorrow's
                              │ jobs from PG → Redis buckets
                              │
┌─────────────────────────────▼───────────────────────────────────────┐
│                    KAFKA (Priority-Based Dispatch)                  │
│                                                                     │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌─────────────┐ │
│  │jobs.critical │ │jobs.high     │ │jobs.normal   │ │jobs.low     │ │
│  │(priority 1)  │ │(priority 2)  │ │(priority 3)  │ │(priority 4) │ │
│  └──────┬───────┘ └──────┬───────┘ └──────┬───────┘ └──────┬──────┘ │
│         │                │                │                │        │
│  Dedicated          Shared pool      Shared pool      Idle-only     │
│  workers            workers          workers          workers       │
└─────────┼────────────────┼────────────────┼────────────────┼────────┘
          │                │                │                │
┌─────────▼────────────────▼────────────────▼────────────────▼─────────┐
│                      WORKER POOL (Executors)                         │
│                                                                      │
│  ┌───────────────────────────────────────────────────────────────┐   │
│  │  Worker Execution Lifecycle (per job):                        │   │
│  │                                                               │   │
│  │  1. Consume job from Kafka                                    │   │
│  │  2. Acquire execution lock:                                   │   │
│  │     SET job:exec:{id} {worker_id} NX EX {timeout×2}           │   │
│  │     → if fail → skip (another worker has it)                  │   │
│  │  3. Idempotency check: SELECT status FROM jobs WHERE id = ?   │   │
│  │     → if 'completed' → skip (already done)                    │   │
│  │  4. UPDATE jobs SET status='running', started_at=NOW()        │   │
│  │  5. EXECUTE: call target service with job payload             │   │
│  │  6. On SUCCESS:                                               │   │
│  │     → UPDATE status='completed', result={...}                 │   │
│  │     → Release lock: DEL job:exec:{id}                         │   │
│  │     → If callback_url: POST result to callback                │   │
│  │     → Trigger: recurring scheduler + dependency resolver      │   │
│  │  7. On FAILURE:                                               │   │
│  │     → retries < max_retries?                                  │   │
│  │       YES → compute next_retry (exponential backoff + jitter) │   │
│  │            → ZADD retry into future timer bucket              │   │
│  │            → UPDATE status='retry_pending'                    │   │
│  │       NO  → UPDATE status='failed'                            │   │
│  │            → Publish to jobs.dead-letter (DLQ)                │   │
│  │            → Alert if critical job                            │   │
│  └───────────────────────────────────────────────────────────────┘   │
│                                                                      │
│  ┌─────────────────┐   ┌─────────────────────────────────────────┐   │
│  │ Worker Pool 1   │   │  Dead Letter Queue Consumer             │   │
│  │ (critical jobs) │   │  • Log failed jobs for investigation    │   │
│  ├─────────────────┤   │  • Alert on-call if critical            │   │
│  │ Worker Pool 2   │   │  • Admin can manually retry from DLQ    │   │
│  │ (normal + high) │   │  • Metrics: DLQ depth, failure reasons  │   │
│  ├─────────────────┤   └─────────────────────────────────────────┘   │
│  │ Worker Pool 3   │                                                 │
│  │ (low priority,  │   ┌─────────────────────────────────────────┐   │
│  │  idle-only)     │   │  Callback Service (async)               │   │
│  └─────────────────┘   │  • POST job result to callback_url      │   │
│                        │  • Retry 3x with exponential backoff    │   │
│                        │  • If callback fails → log, don't retry │   │
│                        │    the job itself                       │   │
│                        └─────────────────────────────────────────┘   │
└──────────────────────────────────────────────────────────────────────┘
`;

export const timerBucketAscii = `
Time-Bucket Scheduling Strategy:

Minute Buckets (Redis ZSETs):
┌───────────────────────────┐    ┌───────────────────────────┐
│ timer:bucket:10:00        │    │ timer:bucket:10:01        │
├───────────────────────────┤    ├───────────────────────────┤
│ score: 10:00:05 -> job_1  │    │ score: 10:01:12 -> job_4  │
│ score: 10:00:15 -> job_2  │    │ score: 10:01:30 -> job_5  │
│ score: 10:00:45 -> job_3  │    │                           │
└─────────────┬─────────────┘    └─────────────┬─────────────┘
              │                                │
              │   Leader Scanner Loop (1s)     │
              └────────────────────────────────┘
                 "Scan current + previous"
`;

export const dagDependencyAscii = `
DAG Dependency Resolution:

Job A ──┬──► Job C ──► Job E
        │
Job B ──┘

Implementation (Redis Counters):
1. On Submit Job C: SET deps:job_C 2
2. On Job A Success: DECR deps:job_C (returns 1)
3. On Job B Success: DECR deps:job_C (returns 0)
4. Counter = 0 → Dispatch Job C immediately
`;
