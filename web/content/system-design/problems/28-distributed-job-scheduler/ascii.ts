export const architectureAscii = `
┌─────────────────────────────────────────────────────────────────────────┐
│                     CLIENTS / CALLERS                                   │
│                                                                         │
│  POST /jobs (one-time)        POST /jobs/recurring (cron)               │
│  GET /jobs/{id} (status)      DELETE /jobs/{id} (cancel)                │
└────────────────────────────────┬────────────────────────────────────────┘
                                 │
                          ┌──────▼──────┐
                          │ API Gateway │
                          │ Auth / Rate │
                          │ Limit /     │
                          │ Routing     │
                          └──────┬──────┘
                                 │
┌────────────────────────────────▼───────────────────────────────────────┐
│                         JOB SCHEDULER SERVICE                          │
│                                                                        │
│  ┌─────────────────┐  ┌─────────────────────────────────────────────┐  │
│  │ Job Store       │  │ Schedule Manager (Leader-elected / Sharded) │  │
│  │ (CRUD API)      │  │                                             │  │
│  │                 │  │  ┌───────────────────────────────────────┐  │  │
│  │ • Validate job  │  │  │ Timer Bucket Scanner (every 1 sec)    │  │  │
│  │ • Write to PG   │  │  │                                       │  │  │
│  │ • Insert into   │  │  │ 1. Scan current + previous buckets    │  │  │
│  │   timer bucket  │  │  │    for owned shard(s):                │  │  │
│  │   if due <24h   │  │  │    ZRANGEBYSCORE timer:bucket:        │  │  │
│  │ • Compute next  │  │  │      {minute}:{shard_id} 0 {now}      │  │  │
│  │   cron instance │  │  │ 2. ZREM each due job (atomic claim)   │  │  │
│  │ • Return job_id │  │  │ 3. Acquire dispatch lock + fencing    │  │  │
│  │                 │  │  │ 4. PG status=dispatched + timestamp   │  │  │
│  └─────────────────┘  │  │ 5. Publish to priority Kafka topic    │  │  │
│                       │  │ 6. Unconfirmed dispatches are         │  │  │
│                       │  │    recovered by reconciliation        │  │  │
│                       │  └───────────────────────────────────────┘  │  │
│                       │                                             │  │
│                       │  ┌───────────────────────────────────────┐  │  │
│                       │  │ Dispatch Reconciliation Loop          │  │  │
│                       │  │ • Scan durable dispatched records     │  │  │
│                       │  │ • Republish when Kafka publication    │  │  │
│                       │  │   was not confirmed                   │  │  │
│                       │  │ • Rebuild timer entries after         │  │  │
│                       │  │   scheduler or Redis recovery         │  │  │
│                       │  └───────────────────────────────────────┘  │  │
│                       │                                             │  │
│                       │  ┌───────────────────────────────────────┐  │  │
│                       │  │ Recurring Job Scheduler               │  │  │
│                       │  │                                       │  │  │
│                       │  │ 1. Parse cron expression              │  │  │
│                       │  │ 2. Apply timezone / DST policy        │  │  │
│                       │  │ 3. Compute next scheduled fire time   │  │  │
│                       │  │ 4. Create occurrence in PG            │  │  │
│                       │  │ 5. ZADD only if due within 24h        │  │  │
│                       │  │ 6. Apply misfire / concurrency policy │  │  │
│                       │  └───────────────────────────────────────┘  │  │
│                       │                                             │  │
│                       │  ┌───────────────────────────────────────┐  │  │
│                       │  │ DAG Dependency Resolver               │  │  │
│                       │  │                                       │  │  │
│                       │  │ • Durable dependency edges in PG      │  │  │
│                       │  │ • Atomic Redis counter per child      │  │  │
│                       │  │ • DECR only on successful parent      │  │  │
│                       │  │ • Counter = 0 → child is schedulable  │  │  │
│                       │  │ • Rebuild counter from PG if lost     │  │  │
│                       │  └───────────────────────────────────────┘  │  │
│                       └─────────────────────────────────────────────┘  │
│                                                                        │
└───────────────┬───────────────────────┬───────────────────────┬────────┘
                │                       │                       │
┌───────────────▼──────────┐  ┌─────────▼──────────┐  ┌─────────▼─────────┐
│      PostgreSQL          │  │   Redis Cluster    │  │   ZooKeeper / etcd│
│                          │  │                    │  │                   │
│ • jobs                   │  │ Timer Buckets:     │  │ Leader election   │
│ • recurring_jobs         │  │  ZSET per minute   │  │ + scheduler shard │
│ • job_history            │  │  and shard         │  │ ownership         │
│ • job_deps               │  │                    │  │                   │
│   (durable DAG edges)    │  │ Dispatch Locks:    │  │ Scheduler shard   │
│ • idempotency keys       │  │  SET NX EX +       │  │ assignment at     │
│ • dispatch state         │  │  fencing token     │  │ larger scale      │
│                          │  │                    │  │                   │
│ Durable source of truth  │  │ Execution Leases:  │  └───────────────────┘
│ and recovery state       │  │  SET NX EX +       │
│                          │  │  fencing token     │
│ Future jobs > 24h remain │  │  periodic renewal  │
│ in PostgreSQL            │  │                    │
│                          │  │ Dep Counters:      │
│                          │  │  deps:{child_id}   │
│                          │  │  rebuildable       │
└──────────────────────────┘  └────────────────────┘
                                      │
                                      │ Rolling hot-window loader:
                                      │ PG → Redis as jobs enter
                                      │ the upcoming 24h window
                                      ▼
┌────────────────────────────────────────────────────────────────────────┐
│                    KAFKA (Priority-Based Dispatch)                     │
│                                                                        │
│ Replication Factor: 3       min.insync.replicas: 2                     │
│ Producer acks: all          Idempotence: enabled                       │
│                                                                        │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌───────────────┐  │
│  │ jobs.critical│ │ jobs.high    │ │ jobs.normal  │ │ jobs.low      │  │
│  │ Priority 1   │ │ Priority 2   │ │ Priority 3   │ │ Priority 4    │  │
│  └──────┬───────┘ └──────┬───────┘ └──────┬───────┘ └──────┬────────┘  │
│         │                │                │                │           │
│   Dedicated        Shared pool      Shared pool        Idle-only       │
│   critical         high-priority      normal          batch workers    │
│   workers          workers          workers                            │
│                                                                        │
│  DLQ: jobs.dead_letter → inspector / on-call / manual retry            │
└─────────┼────────────────┼────────────────┼──────────────────┼─────────┘
          │                │                │                  │
┌─────────▼────────────────▼────────────────▼──────────────────▼─────────┐
│                         WORKER POOL                                    │
│                                                                        │
│  ┌─────────────────────────────────────────────────────────────────┐   │
│  │ Worker Execution Lifecycle                                      │   │
│  │                                                                 │   │
│  │ 1. Consume job from Kafka                                       │   │
│  │ 2. Acquire bounded execution lease + fencing token              │   │
│  │    TTL = min(job_timeout x 2, 300s), renewed while running      │   │
│  │ 3. Check durable job status / idempotency                       │   │
│  │ 4. Mark job RUNNING                                             │   │
│  │ 5. Execute target HTTP endpoint / script / container            │   │
│  │ 6. SUCCESS: conditional completed transition                    │   │
│  │    → release lease                                              │   │
│  │    → callback asynchronously                                    │   │
│  │    → release dependent DAG jobs                                 │   │
│  │    → retry with exponential backoff + jitter                    │   │
│  │    → ZADD retry into future timer bucket                        │   │
│  │    → after max retries publish to jobs.dead_letter              │   │
│  └─────────────────────────────────────────────────────────────────┘   │
│                                                                        │
│  ┌──────────────────┐   ┌──────────────────────────────────────────┐   │
│  │ Worker Pool 1    │   │ Dead Letter Queue Consumer               │   │
│  │ Critical         │   │                                          │   │
│  ├──────────────────┤   │ • Inspect failed jobs                    │   │
│  │ Worker Pool 2    │   │ • Alert on-call for critical failures    │   │
│  │ High + Normal    │   │ • Manual retry / replay                  │   │
│  ├──────────────────┤   │ • Track DLQ depth / failure reasons      │   │
│  │ Worker Pool 3    │   └──────────────────────────────────────────┘   │
│  │ Low / Idle-only  │                                                  │
│  └──────────────────┘   ┌──────────────────────────────────────────┐   │
│                         │ Callback Service (Async)                 │   │
│                         │ • POST result to callback_url            │   │
│                         │ • Stable callback delivery ID            │   │
│                         │ • Retry 3x with exponential backoff      │   │
│                         │ • Callback failure does not retry job    │   │
│                         └──────────────────────────────────────────┘   │
└────────────────────────────────────────────────────────────────────────┘
`;

export const timerBucketAscii = `
Time-Bucket Scheduling Strategy:

Redis ZSETs use minute buckets plus a shard suffix at scale:

┌────────────────────────────────┐    ┌────────────────────────────────┐
│ timer:bucket:10:00:0           │    │ timer:bucket:10:01:0           │
├────────────────────────────────┤    ├────────────────────────────────┤
│ score: 10:00:05 → job_1        │    │ score: 10:01:12 → job_4        │
│ score: 10:00:15 → job_2        │    │ score: 10:01:30 → job_5        │
│ score: 10:00:45 → job_3        │    │                                │
└───────────────┬────────────────┘    └───────────────┬────────────────┘
                │                                     │
                │       Leader Scanner Loop (1s)      │
                │       scans current + previous      │
                └──────────────────┬──────────────────┘
                                   │
                         Scan owned shard buckets
`;

export const dagDependencyAscii = `
DAG Dependency Resolution:

             ┌──────────────► Job C ──────────────► Job E
             │
Job A ───────┤
             │
Job B ───────┘

Implementation:

1. Submit Job C:
   SET deps:job_C = 2
   Durable edges remain in PostgreSQL

2. Job A succeeds:
   DECR deps:job_C → 1

3. Job B succeeds:
   DECR deps:job_C → 0

4. Counter reaches 0:
   Job C becomes schedulable
   → dispatch through the normal scheduler / Kafka path

5. If Redis counter state is lost:
   Rebuild the counter from PostgreSQL dependency edges
`;
