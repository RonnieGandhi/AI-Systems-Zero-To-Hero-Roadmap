Some work does not fit inside a request: encoding a video, building a report, sending a million emails. You accept it quickly, do it later and make sure it happens even when machines die halfway.

> **The answer in 30 seconds.** Save a job record, return its id and let workers claim jobs with a lease. Assume every job can run twice, so make handlers idempotent and stop stale attempts from finishing. A queue moves work around. The job record says what state it is in.

## The problem

Try doing a two-minute export inside the request. The load balancer times out at 30 or 60 seconds, the user clicks again, and now two exports run. A deploy kills the server and the work vanishes without a trace. A burst of exports uses every request thread, so login stops working too.

Three things need separating: accepting the work, doing it and reporting on it.

```
POST /exports          -> 202 Accepted  {job_id: "j-81"}
GET  /exports/j-81     -> {status: "RUNNING", progress: 0.4}
GET  /exports/j-81     -> {status: "SUCCEEDED", download_url: "..."}
```

"Accepted" is a promise that the work is recorded, not that it is done.

## Solutions, simplest first

### 1. Just do it in the request

If it reliably finishes in a second or two and a failure can simply be shown to the user, stop here. Add a deadline on the downstream call.

### 2. A background thread in the same process

The response returns at once. A restart or crash loses the task silently. This is acceptable only for work nobody will miss, such as refreshing a local cache.

### 3. A job table in your database

This is the underrated step. You already run the database, and the job commits in the same transaction as the business change.

```sql
-- claim one job; many workers can run this at once
UPDATE jobs SET status = 'RUNNING', attempt = attempt + 1,
       lease_until = now() + interval '60 seconds'
WHERE id = (
  SELECT id FROM jobs
  WHERE status = 'QUEUED' AND run_at <= now()
  ORDER BY run_at
  FOR UPDATE SKIP LOCKED
  LIMIT 1)
RETURNING id, attempt, payload;
```

`SKIP LOCKED` lets each worker pass over rows another worker is claiming. Index `(run_at) WHERE status = 'QUEUED'`. This serves hundreds to a few thousand jobs a second on ordinary hardware.

**Move on when** claiming and polling load the database, or several kinds of worker need independent scaling.

### 4. A queue and a worker pool

A broker holds pending work and hands it to workers. Spikes wait in the queue, and you add workers without touching the API.

Keep the job record. The queue message carries only the job id, and publishing goes through an outbox so a crash cannot leave a job that was saved but never queued.

```board
title: Accept, queue, execute
api [0,0] white: API | validates, returns job id
db [1,0] green: Job store | state, attempt, lease
relay [2,0] white: Outbox relay | publishes job ids
q [3,0] purple: Queue | redelivers if not acked
reaper [1,1] red: Reaper | finds expired leases
worker [3,1] white: Workers | heartbeat, checkpoint
out [2,1] yellow: Output storage | one key per attempt

api -> db
db ..> relay
relay -> q
q -> worker: deliver
worker -> db: claim, finish
worker -> out
reaper !> db: requeue
```

| Broker style | Redelivery works by | Watch for |
|---|---|---|
| SQS style queue | Message reappears after a visibility timeout | Extend it for long jobs |
| RabbitMQ | Unacknowledged message returns when the worker's channel closes | A consumer timeout on very long work |
| Kafka | Offset not committed, so the range is read again | A slow record holds up its partition, and long processing triggers rebalancing |

For independent long tasks, a work queue is usually a better fit than a partitioned log. See [message queues](/system-design/core-concepts/17-message-queues-fundamentals) and the [worker queue design](/system-design/problems/31-distributed-worker-queue).

### 5. Scheduled and delayed work

"Send a reminder in three days" or "run every night at 2" needs a timer, not a sleeping process.

Store `run_at` and index it. A scheduler reads due rows every second and queues them. For millions of timers, group them into minute buckets and split the buckets across schedulers, keeping only the next few minutes in memory.

For recurring jobs, make each firing a row with a unique key on `(schedule_id, fire_time)`. Two schedulers can then both try, and only one insert succeeds. Decide what happens after an outage: run every missed firing, only the latest or none. The [job scheduler](/system-design/problems/28-distributed-job-scheduler) design goes deeper.

### 6. A workflow engine for many steps

"Charge, reserve stock, create the shipment, wait two days, email" is a chain where any link can fail. You could write a state column and a pile of retry code. A workflow engine such as [Temporal](/system-design/technologies/temporal-for-durable-workflows) records each step's result and resumes from there after a crash, with timers and retries built in.

It earns its place when there are several steps, long waits, human approval or compensation on failure. [Video transcoding](/system-design/problems/60-video-transcoding-pipeline), where many segment tasks join before packaging, is a good example. The engine records orchestration history, but the external calls inside each step still have to be idempotent.

## Hard parts

### The job lifecycle

Write the states down before drawing workers.

| State | Meaning | What can happen next |
|---|---|---|
| `QUEUED` | Recorded and waiting | A worker claims it, or it is cancelled |
| `RUNNING` | One attempt holds a lease | Heartbeat, succeed, fail or expire |
| `RETRY_WAIT` | Attempt failed, will try again | Back to queued after a delay |
| `SUCCEEDED` | Output is saved and recorded | Nothing, duplicates get this result |
| `FAILED` | Attempts exhausted or permanent error | A person inspects and may replay |
| `CANCELLED` | Stopped on request | Nothing, the reaper must not revive it |

### The worker that was only slow

A lease of 60 seconds with a heartbeat every 20 tells you a worker is alive. When heartbeats stop, the job goes to someone else. But the first worker may only be paused, and it can come back and write.

So every claim increments `attempt`, and every later write checks it:

```sql
UPDATE jobs SET status = 'SUCCEEDED', result_key = 'out/j-81/2'
WHERE id = 'j-81' AND attempt = 2 AND status = 'RUNNING';
-- 0 rows: a newer attempt owns this job, discard your result
```

Write outputs to a path that includes the attempt, and let the successful update pick the winner. [Leases and Fencing](/system-design/playbooks/control-plane-and-fencing) explains the general form.

### Running twice is normal

A worker can finish the work and die before acknowledging. The job runs again. Protect each effect:

- **Files:** build the key from the job and attempt, never a random name, and publish only the winning attempt.
- **Database:** apply results with a unique key on the job id.
- **External calls:** send `job_id:step` as the idempotency key. If the call timed out, ask what happened before trying again.

### Retries, backoff and dead letters

Retry temporary errors with exponential backoff and jitter, such as 1 s, 4 s, 16 s, each with some randomness so failures do not return in step. Do not retry a bad input. Cap the attempts, then move the job to a dead letter state with its error. Alert on it, and provide a way to replay after the fix. A job that crashes its worker every time is a poison job, so count attempts at claim time, not only on reported failure.

### Backlog and capacity

Little's law sizes the pool: jobs in progress equals arrival rate times duration.

```
50 jobs a second x 30 seconds each = 1,500 running at once
10,000 arrive, 8,000 complete per second
  -> 2,000 extra per second = 7.2 million per hour
```

A longer queue does not fix an arrival rate above your service rate. Add workers, slow producers or drop low-value work. Alert on the age of the oldest job, which says more than queue depth. Check that the downstream database can take the load before adding workers.

### Fairness

One tenant submits a million jobs and everyone else waits behind them. Use per-tenant concurrency limits, separate queues for short and long work, and reserve some workers for urgent jobs. Let old low-priority jobs rise so they are not starved for ever. [CI/CD](/system-design/problems/118-cicd-platform-gitlab-github-actions) systems live on this.

### Progress and cancellation

For long jobs, save checkpoints, such as "segments 1 to 40 done", so a retry resumes instead of restarting. Cancellation is cooperative: set a flag, and the worker checks it between steps. Deliver status by polling, a webhook or [a live channel](/system-design/playbooks/live-state-delivery).

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Inline | Simplicity and an immediate answer | Anything slow or retryable |
| Job table | One store, atomic with business data | Throughput ceiling and polling |
| Queue plus job store | Scale and spike absorption | Two systems to keep in step |
| Workflow engine | Durable steps, timers, retries | New infrastructure and a programming model |

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Put it on a queue" | Show the job record, its states and how the user checks progress |
| "The queue guarantees it runs once" | It runs at least once, and the handler is idempotent |
| "If a worker dies, another takes over" | Explain the lease and what stops the old worker writing |
| "Retry on failure" | Which errors, what backoff, how many times and then what |
| "Autoscale on CPU" | Scale on oldest job age, within downstream limits |

## 60-second recall

- **Split:** accept, execute, report. Return `202` and an id.
- **Ladder:** inline, job table, queue, scheduler, workflow engine.
- **Claim:** lease, heartbeat, attempt number checked on every write.
- **Repeats:** deterministic outputs and idempotency keys.
- **Failures:** backoff with jitter, attempt cap, dead letters.
- **Capacity:** rate times duration, watch the oldest job.
- **Line to remember:** a queue moves work, the record defines it.

:::depth Senior | Choosing the lease length | Short leases recover fast and fire false alarms.
A lease is a guess about how long silence means death. Set it to 10 seconds and a long garbage collection pause or a network blip causes a second attempt. Set it to 30 minutes and a crashed job sits untouched for half an hour.

Separate the two needs. Keep the lease short, such as a minute, and renew it with heartbeats every third of that. Job length then no longer affects detection time.

Heartbeats only prove the process is alive, not that it is making progress. A worker stuck in a loop can heartbeat for ever. Add a hard deadline per job type, and include progress in the heartbeat so you can flag one that has not moved.

Run heartbeats where a busy task cannot block them, but remember that a healthy heartbeat thread can then hide a stuck main thread. When a renewal fails or is rejected, the worker should stop at the next safe point rather than finish and hope. The attempt check protects your database, not an email that already left.
:::

:::depth Senior | Millions of timers | Do not scan the whole table every second.
An index on `run_at` handles a surprising amount, because the scheduler reads only the due head of it. The problem appears when millions fire at the same minute, such as midnight reports, or when one scheduler cannot queue them fast enough.

Partition timers by time bucket and a hash of the job id, for example 100 shards per minute. Each scheduler owns some shards through a lease, loads the next few minutes into an in-memory heap or timing wheel and publishes as they come due. New timers inside the loaded window must also be pushed to the owner, or they fire late.

Spread synchronised schedules. If users pick "daily", choose a random minute for each. If the product demands exactly midnight, enqueue shortly before and have workers hold until due.

When ownership moves, the new owner may republish timers the old one already sent. That is fine, because the job claim is conditional and only one succeeds. State your accuracy honestly, such as within a few seconds of the due time.
:::

:::depth Staff | Sagas and compensation | Undoing is a new action, not a rollback.
A multi-step process across services cannot be one transaction. Each step commits locally, and if a later step fails you run compensating actions for the earlier ones: release the stock, refund the charge, cancel the shipment.

Compensations can fail too, so they need the same retries and idempotency as forward steps, and a human queue for the ones that never succeed. Some actions cannot be undone, such as a sent email, so order the steps to put irreversible ones last.

Choose between orchestration, where one coordinator tells each service what to do, and choreography, where services react to each other's events. Choreography is light for two or three steps. Beyond that, nobody can answer "where is order 9 stuck?", which is the question operations will ask. Prefer orchestration there.

Intermediate states are visible to others. A reserved but unpaid order should look reserved, not sold. Name these states in the data model and decide what readers may do with them.
:::
