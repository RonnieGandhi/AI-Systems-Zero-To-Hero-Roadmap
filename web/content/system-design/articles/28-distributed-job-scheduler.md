"Run this at 9:00 every weekday" is one line of cron on one machine. Across many machines you must answer what happens when nobody runs it, and when two of them do.

> **The answer in 30 seconds.** Keep every job and run in a database, which is the only truth. Load runs that are due soon into a time-ordered index, dispatch them into priority queues, and let workers claim each run with a lease. Deliver at least once and make the effects safe to repeat.

## Functional requirements

1. Run a job once at a given time, or repeatedly on a cron schedule.
2. Retry failed runs.
3. Support priorities.
4. Let people cancel and inspect jobs.

**Out of scope:** exactly-once effects. No scheduler can promise that for arbitrary code. Job dependency graphs are a follow-up.

**Ask before designing:** how many runs start in the worst second, how late may a run start, and what should happen to runs missed during an outage?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Durability | No accepted job is ever lost | A database as the record |
| Timeliness | Runs start within 5 s of their due time, usually under 1 s | A time-ordered index |
| Peak | 10,000 runs a second | Queues between dispatch and workers |
| Recovery | A scheduler crash is healed in under a minute | Leases and repair sweeps |
| Availability | 99.99% | No single scheduler that must stay alive |

## Capacity estimates

Take 1 million registered jobs, 100,000 runs a minute on average and 30 seconds per run.

| Estimate | Working | So what |
|---|---|---|
| Running at once | 1,700 starts a second × 30 s ≈ 50,000 | Scale workers on waiting time, not CPU |
| State changes | 3 per run: 5,000 writes a second, 30,000 at peak | Batch them, be ready to shard by tenant |
| Heartbeats | 50,000 leases renewed every 10 s = 5,000 a second | Renew all of a worker's leases in one statement |
| History | 144 million runs a day × 500 bytes ≈ 72 GB a day | Partition by day, drop old ones |

Say this aloud: **the job definitions are tiny, the run history and state changes are the load**. A million jobs at 1 KB each are only about 1 GB.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Job | Schedule, zone name, payload, priority, next fire time | Job id and tenant |
| Run | State, scheduled time, due time, attempt, lease expiry | `(tenant, job, scheduled_time)`, unique |
| Timer entry | Run id scored by due time, in Redis | Time range |
| Idempotency record | Submission key and the job it created | `(tenant, key)` |

Jobs and runs live in PostgreSQL. The timer index can be rebuilt from them at any time.

```
jobs (id, tenant_id, cron, timezone, payload, priority,
      misfire_policy, next_run_at, enabled)
runs (id, tenant_id, job_id, scheduled_time, due_at, state,
      attempt, lease_until, dispatched_at, last_error)

UNIQUE (tenant_id, job_id, scheduled_time) on runs
INDEX (due_at)      WHERE state = 'scheduled'
INDEX (lease_until) WHERE state = 'running'
INDEX (next_run_at) WHERE enabled          on jobs
```

`scheduled_time` is the identity of an occurrence and never changes. `due_at` is when the next attempt may start, and retries move it. The partial indexes stay small because finished runs, which are almost all rows, are not in them.

## API design

```
POST   /v1/jobs     Idempotency-Key
       {run_at | cron + timezone, payload,
        priority, misfire_policy}       -> 201 {job_id}
GET    /v1/jobs/{id}                    status and past runs
DELETE /v1/jobs/{id}                    stops future runs
POST   /v1/runs/{id}/cancel             asks a running job to stop
```

A resubmitted job with the same key returns the first one, and keys are unique per tenant, not globally. Cancelling a scheduled run is a conditional update. Cancelling a running one is only a request: code stops only if it checks for the signal.

## High-level design

### Where does the schedule live?

The design turns on how you find due work among millions of jobs.

| | The database is the queue | Timer index plus message queue |
|---|---|---|
| Finding due work | Query an index on `due_at`, claim rows with `SKIP LOCKED` | Read a Redis sorted set |
| Claiming and recording | One transaction | Separate systems, with repair loops |
| Database load | Every poll and claim | Mostly loads and state changes |
| Choose it for | Up to a few thousand runs a second | High peaks and several priority classes |

**My advice:** mention the database-only design first, because it has far fewer failure cases. At a peak of 10,000 runs a second, add the timer index and the queues, and keep the database as the only record. Redis holds nothing you cannot rebuild.

> This is the [durable work and scheduling](/system-design/playbooks/durable-work-and-scheduling) pattern.

### Draw this

```board
group green Scheduling: db timer dispatch
group blue Execution: workers queue

api [0,0] white: Job API | idempotent submit
db [1,0] green: Jobs database | jobs and runs, the truth
timer [2,0] yellow: Timer index (Redis) | loads the next 24 h
dispatch [3,0] blue: Dispatcher | takes due entries | marks, then publishes
repair [1,1] red: Sweeper and cron | requeues lost runs | creates next occurrence
workers [2,1] white: Workers | claim with a lease | and attempt number
queue [3,1] purple: Priority queues | reserved high capacity
effects [2,2] white: Email, payments | run id as idempotency key

api -> db: save
db -> timer
timer -> dispatch: due
dispatch -> db: mark dispatched
dispatch -> queue: publish
queue -> workers: pull
workers -> db: claim, finish
repair !> db: repair
workers -> effects
```

Build it in this order:

1. The job and run tables.
2. The timer index, filled by a loader. A job submitted with a due time inside the loaded window is added at once, or the loader would miss it.
3. The dispatcher, queues and workers.
4. The sweeper that repairs what crashes leave behind.

### One run, end to end

1. A client submits a job. One transaction stores the job, the idempotency record and its first run.
2. If the run is due inside the loaded window, its id goes into the sorted set, scored by `due_at`.
3. The dispatcher asks for entries scored up to now, and takes each with `ZREM`.
4. It moves the run to `dispatched` and publishes the run id to the queue for its priority.
5. A free worker pulls it and claims it: `running`, attempt 1, lease 30 seconds. It then acknowledges the message.
6. The worker does the work, renewing the lease every 10 seconds.
7. It marks the run `succeeded`, only if it still owns attempt 1.
8. For a recurring job, a separate cron step creates the next run from `next_run_at`, whether or not this one succeeded.

## Deep dives

### How do you find due work without scanning?

**The obvious approach** is to select every job whose time has come, once a second. Without an index that reads a million rows a second to find about 1,700. With an index and several schedulers, they all select the same rows and either run them twice or queue behind each other's locks.

**The database-only fix** claims rows in one statement:

```
UPDATE runs SET state = 'running', attempt = attempt + 1,
       lease_until = now() + interval '30 seconds'
WHERE id IN (SELECT id FROM runs
             WHERE state = 'scheduled' AND due_at <= now()
             ORDER BY due_at LIMIT 100
             FOR UPDATE SKIP LOCKED)
RETURNING *
```

`SKIP LOCKED` makes each worker take different rows without waiting. It works well until the claim rate, the heartbeats and the churn in that small index dominate the primary.

**For higher rates**, keep a sorted set per minute, `timer:{minute}:{shard}`, with run ids scored by their exact due second. A loader moves runs due in the next 24 hours from the database into these sets. A dispatcher reads the current and previous minute every second. The previous one catches stragglers added near the boundary.

```
ids = ZRANGEBYSCORE timer:{minute}:{shard} 0 now LIMIT 0 500
for id in ids:
    if ZREM timer:{minute}:{shard} id == 1:  dispatch(id)
```

`ZREM` returns 1 to exactly one caller. That keeps two dispatchers from both taking an entry, and nothing more.

The loader is where jobs get missed. It runs every few minutes and reads ahead with an overlap, not from "where I stopped last time", so a row committed late is still picked up. Loading twice is harmless, because adding the same id to a sorted set only updates its score. A job submitted for 40 seconds from now cannot wait for the next pass, so the API adds it to the set right after the commit. If that add fails, the overdue sweep finds the row in the database. The same applies to a new cron occurrence and to a retry: whoever writes a due time inside the window also adds it to the set.

**What breaks:** Redis loses the sets. Nothing is lost, only late. Reload from `runs` where `state = 'scheduled'`, oldest first, including everything already overdue.

### Can a crash lose or double a run?

Each run moves through a small state machine.

```diagram
┌───────────┐ send  ┌────────────┐ claim ┌─────────┐  ok   ┌───────────┐
│ scheduled │──────▶│ dispatched │──────▶│ running │──────▶│ succeeded │
└───────────┘       └────────────┘       └────┬────┘       └───────────┘
      ▲                                       │ error or lease expired
      │         retry with backoff     ┌──────▼─────┐ no retries left  ┌──────┐
      └────────────────────────────────┤ failed     │─────────────────▶│ dead │
                                       └────────────┘                  └──────┘
```

Every arrow is a **conditional update** on the run row: move to the next state only if it is still in the expected one. That single rule handles most races below.

**The obvious hope** is that dispatch is atomic. It is not. The dispatcher touches three systems and no transaction covers them: it removes the timer entry, marks the run `dispatched`, then publishes to the queue.

| It crashes after | What is left | Repair |
|---|---|---|
| Removing the timer entry | Run still `scheduled` and overdue | A sweep puts it back |
| Marking `dispatched` | Nothing in the queue | A reconciler publishes it again |
| Publishing | Possibly a duplicate later | The worker's claim rejects it |

Mark before you publish. The other way round, a fast worker can receive a run that the database still calls `scheduled`, and reject it.

**What fails next:** the reconciler cannot tell a lost message from one waiting in a long queue. Republishing is safe, because only one claim can win, but doing it eagerly during a backlog doubles the backlog. Cap the republish rate and check queue age before acting.

### What if a worker dies, or only looks dead?

**The obvious approach** is to leave the queue message unacknowledged until the job ends. A 20 minute job then holds a queue slot for 20 minutes, outlives broker timeouts and is redelivered while still running.

**Instead**, the worker claims the run in the database with a **lease**, say 30 seconds, and an **attempt number** that goes up on each claim. Then it acknowledges the message at once. From there the database tracks the run.

```
claim:   SET state='running', attempt=attempt+1, lease_until=now()+30s
         WHERE id=:id AND state='dispatched'      RETURNING attempt
renew:   SET lease_until=now()+30s
         WHERE id=:id AND attempt=:mine AND state='running'
finish:  SET state='succeeded'
         WHERE id=:id AND attempt=:mine AND state='running'
```

If renewal changes no row, or cannot reach the database before the lease runs out, the worker stops. A worker holding 20 runs renews them in one statement over its list of `(id, attempt)` pairs, which turns 5,000 statements a second into a few hundred. The rows it does not get back are the runs it has lost.

If the lease expires, a sweep moves the run back to `scheduled` with a backoff in `due_at`, or to `dead` when attempts are used up.

But the first worker may only have been paused, and can wake up and continue.

- Its **result** is rejected, because by now the attempt number is 2. This is [fencing](/system-design/playbooks/control-plane-and-fencing).
- Its **side effects** are not stopped by that. Pass the run id, which is the same on every attempt, as the idempotency key to the payment or email service.

A handler with several effects needs a key for each, such as the run id plus the step name, and should record finished steps so a retry resumes. A timeout from the email service means unknown, not failed. Read [Idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### How do recurring jobs go wrong?

**The obvious approach** is to set the next run to "finish time plus interval". A job that takes 90 seconds on an hourly schedule drifts by 36 minutes a day.

Compute from the **scheduled** time, and create the next occurrence in one transaction:

```
next = cron.after(job.next_run_at, job.timezone)
INSERT INTO runs (..., scheduled_time = job.next_run_at)
  ON CONFLICT DO NOTHING
UPDATE jobs SET next_run_at = next
  WHERE id = :id AND next_run_at = :old
```

The unique key means two schedulers create one row. If the transaction rolls back, neither change happens.

Four traps are worth naming:

- **Daylight saving:** store a zone name such as `Europe/Berlin`, never an offset. In spring 02:30 does not exist, and in autumn it happens twice. Pick a policy and use a tested cron library.
- **Downtime:** a job that runs every minute misses 240 runs in a 4 hour outage. Let the owner choose: run all, run once, or skip.
- **Overlap:** a 90 second job on a one minute schedule piles up. Offer "skip if the previous run is still going".
- **The top of the hour:** many people write `0 * * * *`. Add a little random delay for jobs that allow it, or provision for that second.

### Do urgent jobs get through?

**The obvious approach** is one queue, ordered by priority. It does not help once the workers are busy. A flood of 30 minute batch jobs occupies all 50,000 slots, and the urgent job waits behind jobs that already started.

**Instead**, use one queue per priority and **reserve worker capacity** for the high ones. For example, keep about 70% of slots for the two high classes, and let low work use the rest. A worker pulls only when it has a free slot, so the backlog stays in the queue where you can see and reorder it.

Reservation can idle workers, and strict priority can starve low work forever. Let waiting low priority runs age upwards, and cap each tenant's share of running slots, so one customer cannot fill a priority class. Scale each pool on the age of its oldest waiting run.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Dispatcher dies | Runs start a few seconds late | Another takes its shards, sweeps repair half done work |
| Worker dies | One run restarts after the lease | Retried with attempt plus one, effects deduplicated |
| Redis lost | Runs are late | Rebuild the sets from the database |
| Queue down | Runs stay `dispatched` | Reconciler republishes when it returns |
| Database primary dies | Submits and claims pause | Promote the synchronous replica, fence the old one |
| A job always crashes its worker | Workers restart in a loop | Attempts count at claim time, so it reaches `dead` |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Timer index in front of the database | High dispatch rates | Repair loops between two stores |
| At-least-once delivery | No silently lost run | Handlers must tolerate repeats |
| Short leases | Fast recovery from a dead worker | More heartbeats and false expiries |
| Reserved capacity for urgent work | Urgent jobs start on time | Some workers sit idle |
| 24 hour loading window | A small index in memory | Late submissions need a second path |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "A lock makes it run exactly once" | It runs at least once, and the effect is deduplicated |
| "Scan the jobs table every second" | Index the due time and claim in batches |
| "One leader runs cron" | Say who takes over, and why two leaders cannot double fire |
| "If the worker is silent, the job failed" | It may still be running, so fence its writes |
| "Next run is now plus the interval" | Count from the scheduled time |
| "`ZREM` and publish are atomic" | Three systems, so name the repair for each gap |

**How deep to go:** with one to two years of experience, a durable job table, safe claiming, retries and idempotent handlers are a strong answer. Senior candidates are expected to walk through the crash points and recurring edge cases.

## 60-second recall

- **Truth:** jobs and runs in the database. The timer index is rebuildable.
- **Dispatch:** due entry, mark dispatched, publish, with a repair for each gap.
- **Run:** claim with a lease and attempt number, renew, finish conditionally.
- **Effects:** at least once, with the run id as idempotency key.
- **Cron:** unique occurrence, zone name, misfire policy.
- **Numbers:** 50,000 running, 30,000 state writes a second at peak, 72 GB of history a day.

:::depth Senior | Job dependencies without double release | Decrement the child's counter in the same transaction that finishes the parent.
For a graph where C waits for A and B, store the edges and give C a `remaining` count of 2. When a parent finishes, one transaction does all of this:

```
UPDATE runs SET state='succeeded' WHERE id=:parent AND state='running'
  -- only if that changed one row:
UPDATE runs SET remaining = remaining - 1 WHERE id IN (children)
UPDATE runs SET state='scheduled', due_at=now()
  WHERE id IN (children) AND remaining = 0 AND state='blocked'
```

A repeated completion changes no row, so nothing is decremented twice. A counter in Redis cannot share that transaction and needs rebuilding from the edges.

A node with thousands of parents becomes a hot row, since every finish locks it. For such fan-in, record each finished edge as its own row and let a periodic step count them.

Reject cycles when the graph is submitted, with a topological sort. Store the policy on the edge, so one graph can mix them. Decide what a failed parent does to its children: skip them, fail them or hold them for an operator. Without a choice, the graph waits forever, so alert on runs that stay blocked too long.
:::

:::depth Senior | Retries that do not make things worse | A failing dependency should see less traffic, not more.
Retry with exponential backoff and random jitter, so thousands of runs that failed together do not return together. A simple form is `delay = random(0, min(cap, base × 2^attempt))`. With a base of 5 seconds and a cap of an hour, attempt 6 waits up to 320 seconds.

Separate errors that can succeed later (timeouts, `503`, `429`) from those that cannot (bad input, a missing record). Retrying the second kind only delays the alert.

A run that exhausts its attempts goes to a `dead` state with its last error. Someone must be able to fix the cause and replay it. A replay keeps the same run id, so effects that already happened are still deduplicated.

A job that crashes its worker every time should count towards the limit too, so count attempts when a run is **claimed**, not when it reports failure. When one downstream service is down, pause that job type instead of burning every run's attempts against it. A circuit breaker per destination does this: after many failures it holds new runs in `scheduled`, probes with a few, and releases the rest slowly once they succeed.
:::

:::depth Senior | Running several dispatchers | Split the timer index, then let the database settle overlaps.
One dispatcher limits throughput. Keep one sorted set per minute and shard, and assign shards to dispatchers through leases in etcd or ZooKeeper. A run's shard is a hash of its id.

A leader assigns shards, or each dispatcher holds as many leases as its share. When one dies, its leases expire and others pick the shards up within seconds. The new owner reads the previous minute first.

During a handover two dispatchers may briefly own one shard. That costs some duplicate work, not a duplicate run, because only one of them can move the row from `scheduled` to `dispatched`. See [leader election](/system-design/core-concepts/08-replication-failover-and-leader-election).

A timing wheel in memory is faster than a sorted set: inserting and expiring are constant time. But it is lost on restart, so you must rebuild and hand it over yourself. Choose it when the dispatcher is the measured bottleneck, not before.
:::

:::depth Staff | Recovering from a long outage | Catching up is a traffic spike you create yourself.
After hours of downtime the backlog can exceed normal peak many times. At 1,700 runs a second, a 4 hour outage is about 24 million runs. Release it at a controlled rate, urgent queues first, and apply each job's misfire policy before creating runs, not after.

Count runs, not jobs, when you estimate the damage. A thousand jobs that fire every second produce more backlog than a million daily ones, and run-once policies remove most of it.

Work out the drain time and say it. With spare capacity of 5,000 starts a second, 24 million runs need 80 minutes, on top of the normal load. New urgent work must not queue behind that, so put catch up traffic in its own queue with a limit.

Some runs are worthless when late, such as a "meeting starts now" reminder. Give jobs a deadline and expire them. Downstream services also need protection: the backlog of emails may exceed what the provider accepts in an hour, so rate limit per destination.
:::

:::depth Staff | When to use Airflow or Temporal instead | A scheduler starts work, a workflow engine remembers where it got to.
Build a scheduler for many independent, short runs. Choose Airflow for data pipelines with large graphs, backfills and dependencies between datasets. Its unit is a scheduled data interval, and it is not built to start thousands of tiny tasks a second.

Choose a [durable workflow engine](/system-design/technologies/temporal-for-durable-workflows) for long business processes with waits, retries per step and compensation. An order that waits three days for a signature, then charges and ships, is a workflow, not a cron job.

If your design starts growing per step checkpoints, human approvals and compensation, you are rebuilding a workflow engine. Saying so in the interview, and keeping the scheduler small, is a better answer than adding those features.

These tools also combine well. The scheduler fires on time, and its job is simply to start a workflow with the run id as the workflow id. Set the id reuse policy to reject duplicates, and a repeated dispatch starts nothing new for as long as the history is retained.

The reverse also holds. A million simple reminders do not need workflow history for each one. A row, a due time and a worker are enough.
:::
