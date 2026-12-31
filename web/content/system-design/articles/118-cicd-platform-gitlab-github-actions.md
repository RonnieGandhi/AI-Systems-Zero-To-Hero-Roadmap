A push arrives, and somewhere a few seconds later strangers' code is running on your machines with access to production credentials. Scheduling it is the easy half. Running it once enough, and safely, is the interview.

> **The answer in 30 seconds.** Verify the webhook, turn the YAML into a graph of jobs, and save it in PostgreSQL with an outbox. A fair scheduler hands ready jobs to fresh, single-use runners. Each attempt has a token, so a lost runner cannot overwrite its replacement. Deploys carry their own idempotency key.

## Functional requirements

1. Trigger pipelines from pushes, pull requests, tags, schedules or by hand.
2. Run jobs in dependency order, including matrix builds.
3. Stream logs, store artifacts and report status on the commit.
4. Give jobs short-lived secrets and cloud access.
5. Cancel, retry and time out.

**Out of scope:** [hosting the git repository](/system-design/problems/107-code-hosting-platform-github) and building a general container orchestrator.

**Ask before designing:** do strangers' pull requests run here, how long is a typical job, and do jobs deploy to production or only build and test?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Start time | Webhook to first job queued under 5 s at p99 | Asynchronous compile and dispatch |
| Urgent jobs | Runner assigned within 60 s at p99 | Priorities and warm runners |
| Availability | 99.9% for dispatch | No single scheduler or queue |
| Correctness | A stale runner can never change a job's result | Attempt tokens |
| Isolation | One job cannot see another job or tenant | Single-use sandboxes |
| Fairness | No tenant can starve the rest | Quotas and weighted sharing |

## Capacity estimates

Take 5 million pipelines a day, 5 jobs each and 30 minutes per job.

| Estimate | Working | So what |
|---|---|---|
| Job rate | 25M ÷ 86,400 = about 290 a second, 870 at three times that | Dispatch is not the hard part |
| Running at once | 290 × 1,800 s = about 520,000 | The runner fleet is the cost |
| Heartbeats | 520,000 ÷ every 20 s = 26,000 a second | Keep them off the main tables |
| Logs | 25M × 5 MB = 125 TB a day | Straight to object storage |
| Artifacts | 25M × 20 MB × 7 days = 3.5 PB | Expiry and quotas are mandatory |

A cap of 500,000 concurrent jobs would sit below the 520,000 average, so queues would grow all day. A burst at 870 a second held for half an hour would need about 1.5 million runners, so peaks will queue and you choose who waits. Say it: **running jobs equals arrival rate times duration, so check the inputs agree.** See [back-of-the-envelope estimation](/system-design/core-concepts/01-back-of-the-envelope-estimation).

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Delivery | Provider's webhook id | Unique, to drop repeats |
| Pipeline | Repository, commit, workflow version, status | `(repo_id, sha)` |
| Job | Status, needs count, labels, current attempt | `(pipeline_id, job_key)` |
| Attempt | Runner, lease token, start, outcome | `(job_id, attempt_number)` |
| Artifact | Object path, size, checksum, state | Job id and name |

```
deliveries (source, delivery_id, pipeline_id)      PK (source, delivery_id)
           -- manual trigger: source 'api', delivery_id = Idempotency-Key
pipelines  (id, tenant_id, repo_id, sha, status)   INDEX (repo_id, created_at)
jobs       (id, pipeline_id, job_key, status, needs_left, labels, priority,
            attempt, lease_token, deploy_key)      UNIQUE (pipeline_id, job_key)
edges      (parent_job_id, child_job_id)
attempts   (job_id, number, runner_id, started_at, outcome)  PK (job_id, number)
outbox     (id, pipeline_id, job_id, type, published_at)
```

`job_key` includes the matrix values, such as `test[linux,node20]`. PostgreSQL is the truth. Queues, counters and leases elsewhere must be rebuildable from it.

## API design

```
POST /webhooks/git                  signature verified, delivery id unique
POST /runner/jobs/claim             { labels }  -> { jobId, attempt, leaseToken }
POST /runner/jobs/{id}/heartbeat    { attempt, leaseToken }  -> { cancel }
POST /runner/jobs/{id}/complete     { attempt, leaseToken, result }
POST /v1/pipelines                  Idempotency-Key { repo, ref }
POST /v1/pipelines/{id}/cancel
GET  /v1/jobs/{id}/logs             stream
```

- Every runner call carries the token. A call from a superseded attempt gets 409, and the runner must stop.
- A repeated webhook returns the pipeline it already created. A repeated manual trigger with the same key does the same.
- The webhook is answered as soon as it is stored. Compiling happens afterwards, so a slow repository cannot make the provider time out.

## High-level design

### Who decides which job runs next?

| | One FIFO queue | Per-tenant queues and a scheduler |
|---|---|---|
| Simplicity | Very simple | More moving parts |
| A tenant submits 10,000 jobs | Everyone waits behind them | They wait behind their own quota |
| Priorities | Head of line blocks | Weighted, with ageing |

**My advice:** per-tenant queues with a scheduler that shares by weight, caps each tenant, for example at 500 running jobs, and reserves some capacity for urgent work. A plain queue in front of runners is fine only for a single team.

> The claim and retry pattern is [Long-Running Tasks](/system-design/playbooks/durable-work-and-scheduling).

### Draw this

```board
group green Plan: hook compiler db
group blue Run: scheduler fleet runner

hook [0,0] white: Webhook ingest | verify, dedupe
compiler [1,0] blue: Pipeline compiler | YAML to job graph | at the trigger commit
db [2,0] green: PostgreSQL | jobs, attempts | outbox

scheduler [2,1] purple: Fair scheduler | per-tenant queues | 3 priority levels
fleet [1,1] white: Fleet manager | autoscale | warm pool
runner [0,1] blue: Ephemeral runner | one job, then destroyed

vault [0,2] yellow: Secrets and OIDC | short-lived access
s3 [1,2] yellow: Object storage | logs, artifacts, cache
checks [3,0] white: Commit checks | status on the SHA

hook -> compiler
compiler -> db
db ..> scheduler: outbox
scheduler -> fleet
fleet -> runner
runner -> vault
runner -> s3
db ..> checks
```

On a real whiteboard, build it up in this order:

1. **One job:** webhook, a row, a runner, a result.
2. **Pipelines have order:** compile a job graph and release jobs as parents finish.
3. **Many tenants:** fair scheduler, quotas, autoscaled single-use runners.
4. **Things fail and leak:** leases, attempt tokens, scoped secrets, direct uploads.

### One push, end to end

1. A developer pushes. The git host calls the webhook with a signature and a delivery id.
2. Ingest verifies the signature, then in one transaction stores the delivery, a pipeline row waiting to compile and an outbox row for the compiler. A repeated delivery id stops here.
3. The compiler reads the workflow file at that exact commit, rejects cycles and expands the matrix.
4. One transaction writes the jobs, the edges and outbox rows for the jobs with no parents.
5. The scheduler admits `build` when its tenant is under the cap, and a runner claims it.
6. The runner clones, gets short-lived credentials, uploads logs and an artifact, and reports success.
7. That commit of the result releases `test`. When the last job finishes, the check on the commit turns green.

## Deep dives

### What happens when a runner dies, or comes back?

**The obvious approach** pops a job from a queue and hands it over. If the runner dies, the job is gone. If the queue redelivers after a timeout instead, two runners can report two results.

**Instead**, the database records who owns the job. The claim is a conditional update, and only a winner may run user code:

```
UPDATE jobs
   SET status = 'RUNNING', attempt = attempt + 1, lease_token = :token
 WHERE id = :job AND status = 'QUEUED'
RETURNING attempt;

UPDATE jobs SET status = :result
 WHERE id = :job AND attempt = :attempt
   AND lease_token = :token AND status = 'RUNNING';
```

The runner renews a 60-second lease every 20 seconds, so two missed beats are survivable. Lease expiry can live in Redis, which absorbs 26,000 renewals a second. A reaper finds expired leases and, in PostgreSQL, puts the job back to `QUEUED`, clears the token and adds an outbox row, if the job is still `RUNNING` on the same attempt. After, say, 3 attempts it fails the job.

```board
title: Life of a job
pending [0,0] white: PENDING | parents running
queued [1,0] purple: QUEUED | waiting for runner
running [2,0] blue: RUNNING | attempt and token
done [3,0] green: SUCCEEDED | or FAILED
skipped [0,1] yellow: SKIPPED | a parent failed
cancel [2,1] red: CANCEL_REQUESTED | never retried

pending -> queued
queued -> running: claim
running -> done
running ..> queued
pending !> skipped
running !> cancel
```

```diagram
attempt 1 starts -> runner freezes -> lease expires -> attempt 2 starts
attempt 1 wakes  -> complete(attempt 1) -> rejected, token is old
```

The renewal is a small script that extends the key only if it still holds this attempt's token. If the key is missing or the cache is down, the heartbeat endpoint checks the token in PostgreSQL before answering, so a cache loss does not make healthy runners give up. The runner also watches the clock: if it cannot renew before the lease runs out, it kills its own job, which narrows the window where two copies run. It does not close it, since a frozen machine cannot kill anything. The database check does.

**The trap:** if the lease cache is lost, every job looks expired and 520,000 jobs restart. Pause the reaper until runners have checked in again.

> This is [Leases and Fencing](/system-design/playbooks/control-plane-and-fencing). See also [distributed job scheduler](/system-design/problems/28-distributed-job-scheduler).

### How do you avoid deploying twice?

**The obvious answer** is that fencing handles it. It does not. The token protects your database, but the frozen runner from attempt 1 can wake and finish its deploy against production, which never heard of your token.

Execution is **at least once**, so the deploy itself must be safe to repeat:

- Build a key from pipeline, job and environment. It stays the same across retries.
- The deploy target records it and returns the earlier outcome for a repeat.
- Add a concurrency group so only one deploy per environment runs, with a sequence the target checks, so an older release cannot land on top of a newer one.
- If the outcome is unclear, ask the target what is running before retrying.

Scripts that call three APIs have no single key to check. Do not retry those automatically. Mark them "needs a person", and let authors opt in to retry. That is a product decision, and saying so is better than promising exactly once.

### How do you release the next job in the graph?

**The obvious approach** is a counter in a cache, decremented for each completion message. A redelivered message counts twice and starts a deploy before the tests finish.

**Instead**, each job stores how many parents remain, and the parent's result and the children's counts change **in the same transaction**:

```
BEGIN;
UPDATE jobs SET status = 'SUCCEEDED'
 WHERE id = :parent AND attempt = :a AND lease_token = :t
   AND status = 'RUNNING';                  -- 0 rows: stop here
UPDATE jobs SET needs_left = needs_left - 1
 WHERE id IN (SELECT child_job_id FROM edges WHERE parent_job_id = :parent)
RETURNING id, needs_left;                   -- 0 left and PENDING: mark QUEUED
COMMIT;                                     -- and add an outbox row
```

A repeated completion changes nothing. Two parents finishing together lock the child row in turn, so exactly one sees zero. The outbox row means a ready job cannot be marked and then forgotten: a relay publishes it, possibly twice, and the claim absorbs the duplicate.

Stages are only shorthand: a job with no `needs` gets edges from every job in the stage before, so one mechanism covers both. Conditions such as `if: branch == main` are evaluated at compile time where possible, and a job that is skipped still releases its children according to the same rules.

A failed parent marks its descendants `SKIPPED`, unless the YAML says to continue. Reject cycles and cap matrix size, say at 256, when compiling, because three axes of ten values is 1,000 jobs from a few lines.

### How do you share the fleet fairly?

**The obvious approach** is first in, first out. One tenant's 10,000 job matrix at 9:00 makes everyone else wait for hours.

**Instead**, keep a queue per tenant and pick at assignment time:

```
for each free runner of a given label:
    tenants = those with a queued job for this label and under their cap
    t = the one with the smallest running / weight
    give t's oldest job of its highest priority; running[t] += 1
```

A tenant with weight 10 gets ten times the share of weight 1 when both have work, and either can use idle capacity up to its cap. Use three priority levels: merge queue, pushes and pull requests, scheduled runs. Reserve about 20% for the top level and lend it out when idle, but lent capacity returns only as jobs finish, so lend it to short or interruptible jobs. Promote a job that has waited two hours, or low priority never runs.

Enforce the cap where the job is assigned, not where it is submitted, or a tenant at its limit cannot even queue work for later. Jobs beyond a queue limit, such as 2,000, stay as rows and are loaded as the queue drains, so one huge matrix does not fill the fast layer. Running counts live beside the queues and are recomputed from job rows now and then. Partitioning a log by tenant does not give this: a partition is read in order, so one long backlog still blocks whoever shares it.

Match labels before counting capacity. A queue of GPU jobs is not helped by a thousand idle ordinary runners.

### How do you run code from a stranger's pull request?

**The obvious approach** runs every job the same way, in a container, with the repository's secrets as environment variables. Anyone who opens a pull request can print them.

Assume the code tries to steal everything:

- Fork builds get **no secrets** and a read-only token.
- They cannot write a cache that trusted builds read, or they can poison a later release.
- A fresh VM or MicroVM per job, with the cloud metadata address blocked.
- Never let a trigger that holds the base repository's secrets check out and run the fork's code.
- Limit outbound traffic, CPU time and job length, or your fleet becomes someone's crypto miner.

Third-party pipeline steps are strangers' code too. A step referenced by a tag can change under you, so pin it to a commit hash for anything that touches a secret.

For trusted jobs, use OIDC. The platform signs a short token naming the repository, branch and environment. The cloud verifies the signature, checks those claims against its trust rule and returns credentials that last minutes. No cloud key is stored anywhere. A rule that checks only the organisation lets any branch deploy.

Log masking helps with accidents. It cannot stop code that is allowed to read a secret from encoding and sending it.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Runner dies | The job restarts as attempt 2 | Lease expires, partial logs survive |
| Scheduler dies | Short dispatch pause | A standby rebuilds queues from the database |
| Queue or cache lost | A pause, no lost jobs | Rebuild from job rows, freeze the reaper |
| Database primary dies | Triggers and results wait | Promote a synchronous replica, runners retry `complete` |
| Cloud runs out of capacity | Long queues | Shed scheduled runs, show the wait |
| Webhook never arrives | No pipeline | Compare branch heads with recent pipelines |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Single-use runners | No leftovers between jobs | Cold starts |
| Warm pool of about 10% | Fast starts | Idle cost |
| Spot machines for low priority | Much cheaper | Interrupted jobs must rerun |
| Database as job truth | Simple correctness | Needs sharding, for example by repository |
| Direct upload to object storage | No bandwidth through your servers | A finalize step and cleanup |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "The queue delivers each job exactly once" | Claim conditionally, and make effects idempotent |
| "A heartbeat timeout means the job failed" | It means unknown. Fence the old attempt |
| "Containers isolate the jobs" | Untrusted code needs a stronger boundary |
| "Store cloud keys as secrets" | Use short-lived credentials through OIDC |
| "Upload artifacts through the API" | Pre-signed direct upload, then verify size and checksum |
| "Decrement a counter when a message arrives" | Change the parent and child counts in one transaction |

**How deep to go:** with one to two years of experience, the job graph, queue, runners and retries are a strong answer. Senior candidates are expected to cover fencing, deploy safety, fairness and untrusted code.

## 60-second recall

- **Flow:** webhook, compile, store, schedule, run, report.
- **Claim:** conditional update, attempt number, lease token.
- **Graph:** decrement parents remaining in the same transaction.
- **Fairness:** per-tenant queues, caps, priorities with ageing.
- **Security:** single-use runners, no secrets for forks, OIDC.
- **Numbers:** 290 jobs a second, 520,000 running.
- **Line to remember:** jobs run at least once, so deploys must be idempotent.

:::depth Senior | How big should the warm pool be? | Size it by start rate and boot time, not by fleet size.
A pool only needs to cover the jobs that arrive while a replacement boots. At 870 starts a second and a 90 second boot, that is about 78,000 runners. At the 290 average it is about 26,000. A pool of 10% of the fleet, 50,000, covers the average comfortably and part of a burst.

Keep a separate pool per label and region, sized from its own arrival rate. Rare shapes such as GPUs may not justify any idle machines, so tell those users to expect a cold start.

Autoscale on the age of the oldest queued job per label, which is what users feel, not only on queue length. Ten thousand queued jobs that clear in 20 seconds are fine. Ten that have waited 15 minutes are not. Scale up fast and down slowly, and let a runner finish its job before draining.

Cold starts are mostly image pulls, so bake common toolchains into the base image and restore dependency caches from the same region.

Idle runners cost money, so shrink the pool at night for tenants in one time zone.
:::

:::depth Senior | Logs that survive the runner | The log is most needed when the machine dies.
The runner uploads numbered chunks every few seconds. Live viewers follow a stream of new chunks, and finished jobs are served from object storage.

Sequence numbers make retries harmless and expose gaps. Include the attempt number in the path so attempt 2 never overwrites attempt 1. Do not create one object per few seconds per job: 520,000 jobs uploading every 5 seconds is about 100,000 writes a second, so buffer through a log service that writes larger segments.

For artifacts, hand out a pre-signed multipart upload scoped to that job's prefix, then mark the artifact final only after size and checksum match. Downstream jobs may read only final artifacts, so a half upload never gets deployed. A lifecycle rule removes abandoned parts.

Set a per-job log limit. One job printing in a loop can write gigabytes. Run secret masking before a chunk is uploaded, and remember that a secret split across two chunks slips past a naive filter.
:::

:::depth Senior | Cancel that actually cancels | Record it before you try to stop anything.
Write `CANCEL_REQUESTED` first, so the reaper never retries the job. The runner learns of it in the heartbeat reply, sends a signal to the whole process group, waits a grace period and then destroys the VM. Queued and pending jobs in the pipeline are cancelled directly.

A runner that is unreachable keeps running until it next calls in, when its token is refused. For deploys this matters: cancelled does not mean nothing happened. Report the difference between "stopped" and "could not confirm", and check the environment before the next deploy.

A new push to a branch often cancels the previous pipeline to save money. Never apply that to a running deploy, which is safer finished than half done.

Timeouts follow the same path: the server marks the job, then stops it. Do not rely on the runner's own timer alone, since a stuck machine never fires it. Cancelling twice must be harmless.
:::

:::depth Senior | Webhooks that repeat, lie or vanish | The trigger is an unreliable input.
Verify the signature over the raw body before parsing. Where the provider signs a timestamp, reject old ones. Otherwise the stored delivery id is what stops a captured request being replayed. Store the delivery id under a unique constraint in the same transaction as the pipeline: checking first and inserting second lets two retries both pass.

Read the workflow file at the commit in the event, not at the branch head, which may have moved. Deliveries can also arrive out of order, so "cancel the older run" must compare commit history or push time from the host, not arrival order.

Some providers give up after a few retries, and GitHub does not redeliver failed webhooks on its own. A sweeper that compares recent branch heads with your pipelines finds pushes you never heard about.

Cron triggers need the same care. Key each run by `(schedule_id, scheduled_time)`, so two schedulers firing together create one pipeline. Decide what happens to runs missed during an outage: running all of them at once is rarely what anyone wants.
:::

:::depth Staff | Losing the fast layer | Derived state must be rebuildable without rerunning work.
If the queue or cache is lost, rebuild from PostgreSQL: queued jobs go back into tenant queues, running counts come from running jobs, and finished jobs are never touched.

Freeze lease expiry while rebuilding, then allow one full lease period for runners to report. A runner that presents the token the database holds gets its lease back.

Duplicate queue entries are harmless because the claim is conditional. Missing entries are the real risk, so run a periodic sweep for jobs that have been queued longer than expected with no dispatch, and for pending jobs whose parents have all succeeded.

Running counts drift too. Recompute them on a timer, or a tenant slowly loses capacity to jobs that ended long ago.

Rehearse the loss. A rebuild that has never run usually fails on a status somebody added later. Time it too, because queued developers are waiting for that number.
:::

:::depth Staff | Scaling out by region and repository | One database will not hold this write rate forever.
At 25 million jobs a day with a few kilobytes each, metadata grows by tens of gigabytes a day, and each job makes several writes. Shard by repository or tenant, so a pipeline and its jobs stay in one transaction, partition by month and archive old rows. Fairness then spans shards, so give each shard's scheduler a slice of each tenant's cap and rebalance slices periodically.

Runners can live in many regions while each pipeline keeps one home region that owns its state. If a runner loses contact with home it cannot complete the job, and the lease moves it elsewhere. That is safe for builds and needs the deploy key for deploys.

At ten times the load the runner fleet and cloud quota break long before the API. Plan capacity there first. Artifact upload bandwidth is next, and hot repositories that hammer one database shard follow. A single busy monorepo may deserve a shard of its own.
:::
