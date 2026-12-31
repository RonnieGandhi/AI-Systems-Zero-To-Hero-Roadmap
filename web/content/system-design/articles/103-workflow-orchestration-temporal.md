Charge the card, reserve the stock, book the courier, wait three days, send a reminder. Any machine can die between any two steps, and a workflow engine makes the code carry on as if nothing happened. Designing one means explaining how.

> **The answer in 30 seconds.** Store every step of a workflow as an append-only event history. Workflow code is deterministic, so a worker rebuilds its state by replaying that history. Side effects run as separate activities that are retried until a result is recorded or the retry policy gives up, so each one needs an idempotency key.

## Functional requirements

1. Start a workflow with a stable id, and signal, query or cancel it.
2. Run activities with timeouts, retries and backoff.
3. Sleep for seconds or months without holding a thread.
4. Resume correctly after any worker or server crash.
5. Show what each workflow is doing and why it failed.

**Out of scope:** running your business code inside the engine, and a visual designer. Workers belong to the application team.

**Ask before designing:** how long do workflows live, how many start per second, and do failed steps need to be undone or only retried?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Durability | No acknowledged step is lost when a host or zone fails | Persist before replying |
| Start latency | p99 under 100 ms | One partition per write |
| Task dispatch | Under 50 ms | Workers already waiting on a long poll |
| Scale | 100,000 open workflows, bursts of 10,000 starts a second | Shard by workflow id |
| Availability | 99.99% | Stateless front ends, shards that move |

## Capacity estimates

Take 100,000 workflows running at once, five minutes each on average, and 50 events of 2 KB per workflow.

| Estimate | Working | So what |
|---|---|---|
| Average starts | 100,000 ÷ 300 s = about 333 a second | The 10,000 figure is a burst |
| History per workflow | 50 × 2 KB = 100 KB | Keep big payloads out of it |
| Daily history | 333 × 100 KB × 86,400 = about 2.9 TB | About 86 TB for 30 days, per copy |
| Burst write rate | 10,000 × 100 KB = 1 GB/s if the burst lasts | A store that scales by partition |

The sentence to say aloud: **history size drives both the storage bill and recovery time**, so store references to large data, not the data.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Execution | Status, next event id, pending work | Namespace + workflow id + run id |
| History event | One thing that happened, in order | Execution + event id, the truth |
| Task | "Run workflow code" or "run this activity" | Task queue name |
| Timer | When to wake an execution | Shard + fire time |
| Visibility record | Searchable status and tags | A search index, derived |

```
One partition per shard, so one conditional batch covers these:
  shard       (shard_id, range_id, owner)
  current     (shard_id, namespace, workflow_id) -> latest run_id, open or closed
  execution   (shard_id, namespace, workflow_id, run_id) ->
                 status, next_event_id, committed write_ids,
                 pending activities and timers
  transfer    (shard_id, task_id)            tasks still to hand to queues
  timers      (shard_id, fire_time, task_id)

Partitioned by run:
  history     (run_id, event_id, write_id) -> type, payload
```

The `current` row is what allows only one open run per workflow id. The `transfer` and `timers` rows sit beside the execution so that a state change and the work it creates are saved together.

## API design

```
StartWorkflow(workflow_id, type, task_queue, input, id_reuse_policy)
SignalWorkflow(workflow_id, name, payload, request_id)
QueryWorkflow(workflow_id, query)      CancelWorkflow(workflow_id)
DescribeWorkflow(workflow_id)          ListWorkflows(filter)

# called by workers
PollWorkflowTask(queue)   CompleteWorkflowTask(token, commands)
PollActivityTask(queue)   Heartbeat(token, progress)
CompleteActivityTask(token, result)
```

Starting twice with the same `workflow_id` while one is running returns a conflict (or the existing run, if you choose that policy). Set the reuse policy to reject a finished id too, and a client can retry a start safely. The task `token` lets the server reject a reply from an attempt it has already given up on.

## High-level design

### A diagram of steps, or ordinary code?

| | State machine or DAG definition | Durable code with replay |
|---|---|---|
| You write | JSON or YAML of steps | Functions with loops and `try` |
| Recovery | Read the current state | Re-run the code against history |
| Changing it | Edit the definition | Must stay compatible with old histories |
| Choose it for | Fixed pipelines, data jobs, non-programmers | Long business processes with many branches |

**My advice:** durable code, as in Temporal or Cadence, when compensation and branching matter. Say honestly that it brings determinism rules. For five fixed steps, a state table and a queue is enough, as in a [job scheduler](/system-design/problems/28-distributed-job-scheduler), and saying so earns points.

> The building blocks are in [Long-Running Tasks](/system-design/playbooks/durable-work-and-scheduling).

### Draw this

```board
group green Engine: front history store
group blue Your workers: wfw actw

client [0,0] white: Client | start, signal, query
front [1,0] white: Front end | auth and routing
history [2,0] green: History shards | owns each execution | appends and sets timers
store [3,0] yellow: Durable store | history and timers | conditional writes
matching [2,1] purple: Task queues | workers long poll
search [3,1] yellow: Visibility index | search by status
wfw [1,1] blue: Workflow worker | replays history | returns commands
actw [1,2] blue: Activity worker | calls outside world
ext [2,2] white: Payment, email APIs | dedupe by key

client -> front
front -> history
history -> store
history -> matching: tasks
history ..> search
wfw -> matching
actw -> matching: poll
actw -> ext
```

Workers send their results back through the front end, which is left off to keep the board readable.

Build it up in this order:

1. **One server, one table:** append events, run steps.
2. **Crashes:** workers pull tasks, and history rebuilds state.
3. **Waiting:** durable timers instead of sleeping threads.
4. **Scale:** split executions into fixed shards, each with one owner.

### One order, end to end

1. The client starts `order-812`. The shard writes `WorkflowStarted` and a task for the workflow code, then replies.
2. A workflow worker polls that task, runs the code until it needs a result, and returns "schedule activity: charge card".
3. The shard records the command and creates an activity task.
4. An activity worker calls the payment API with key `order-812:charge` and reports the result.
5. The shard records `ActivityCompleted` and creates a new workflow task.
6. A worker resumes the code, which now asks to reserve stock. This repeats until the code returns.

## Deep dives

### A worker dies halfway. How does the workflow continue?

**The obvious approach** keeps a `current_step` column and jumps to it after a crash. It works for a straight line. With loops, branches, parallel calls and local variables, "where was I and what did I know" no longer fits in a column, and you rebuild it by hand for every workflow.

**Instead**, save what happened and run the code again. Workflow code never does I/O. It only issues **commands** such as "run activity" or "start timer".

```diagram
history                        replay on a new worker
1 WorkflowStarted              run the code from the top
2 ActivityScheduled charge     code asks to charge   -> already scheduled
3 ActivityCompleted charge     code gets the saved result, no second call
4 ActivityScheduled reserve    code asks to reserve  -> already scheduled
   (worker died here)          no more events: wait for the result
```

Recorded results are handed back instead of being redone. That works only if the code makes **the same decisions every time**: no system clock, random numbers, direct network calls or unordered iteration. Use the engine's versions of time and randomness. If the replayed command differs from the recorded one, the engine stops that workflow task and reports it.

**What fails next** is cost: replaying 50 events is instant, replaying 50,000 on every step is not. A worker therefore keeps recent workflows in memory, and the server sends their next task to the same worker. If it does not answer, the task goes to the shared queue and another worker replays from the start.

### Can an activity run twice?

**The obvious approach** says the engine runs each step once. It cannot. A worker charges the card and dies before reporting. The engine cannot know whether it happened, so after the timeout it runs the activity again.

**Instead**, send the payment provider an **idempotency key built from business facts**, such as `order-812:charge`. Every retry uses the same key, so never include the attempt number. The provider must remember the key for longer than you might keep retrying. If it cannot, ask it for the charge's status before trying again. For long activities, **heartbeats** tell slow from dead. The task is reassigned after a missed heartbeat, although the old worker may still be running, so the key matters here too.

Undoing earlier steps is just more activities:

```
undo = []
try:
    undo.add(refund);      charge = activity(charge_card, order)
    undo.add(release);     activity(reserve_stock, order)
    undo.add(cancel_ride); activity(book_courier, order)
except ActivityError:
    for step in reversed(undo): activity(step, order)
    raise
```

Register each undo **before** its step. A step that timed out may still have happened, so its undo must run, and must do nothing if there is nothing to undo.

**What fails next:** the refund itself keeps failing. Retry it with its own key, without a short attempt limit, and alert a person. The history shows exactly where it stopped.

> See [Dealing with Contention](/system-design/playbooks/safe-commands-and-exclusive-state).

### How do you keep one writer per workflow?

**The obvious approach** lets any server update any execution. Two of them handle a completion and a timeout at once, both append event 12, and the history forks.

**Instead**, hash each workflow id to one of a fixed number of shards, say 4,096. One history server owns a shard and holds an ownership number, `range_id`, that rises on every takeover. Every write carries it:

```
1. write new history events under a fresh write_id (they do not count yet)
2. one conditional batch on the shard partition:
     IF shard.range_id = :mine AND execution.next_event_id = :expected
       set next_event_id, pending work, record write_id
       insert transfer tasks and timers
3. push the transfer tasks to the queues, then delete them
```

A server that paused and lost the shard has its write refused. Events written in step 1 by a refused writer are never referenced, and because of the `write_id` they cannot overwrite committed ones. The second condition also rejects a stale reply within the same owner.

Step 2 is what people forget. If tasks went straight to a queue, a crash between the save and the send would leave a step recorded and never run. Here the new owner finds the pending rows and sends them again, so queues can see a task twice and the server checks that it is still pending.

> This is [Leases and Fencing](/system-design/playbooks/control-plane-and-fencing).

### How does a 30-day sleep work?

**The obvious approach** is a sleeping thread. A deploy kills it, and 100,000 sleepers need 100,000 threads.

**Instead**, the code calls `sleep(30 days)`, the shard writes a timer row ordered by fire time, and the worker forgets the workflow. Each shard owner reads only the next few minutes of timers into memory. When one fires, it appends `TimerFired` and queues a workflow task. A sleeping workflow costs a few rows and no thread. Timers are not precise: under load they fire late, never early.

Dispatch uses the same idea. Workers hold a **long poll** open on a task queue. If one is waiting when a task arrives, it is handed over directly. Otherwise it is stored until someone asks, which is also how a slow worker fleet becomes a visible backlog instead of an overloaded one.

**What fails next** is a million timers set for midnight. That is one shard scan and one burst of tasks per shard. Add random jitter in the workflow where the exact second does not matter.

A timer can also fire twice, when a shard moves before the old owner recorded its progress. The new owner checks that the timer is still pending in the execution, and drops it if not.

### You changed the code. What happens to running workflows?

**The obvious approach** deploys the new code. An old execution replays, the code now asks for a fraud check where history says "reserve stock", and the workflow is stuck.

Two ways out. **Branch on a version marker**, which is written into history the first time it is reached:

```
if version("add-fraud-check") >= 2:
    activity(fraud_check, order)
```

Executions that passed this point before the change replay without it, and new ones take it. Or **keep old workers running**, pinned to old executions until they finish. Markers suit long-lived workflows, pinning suits short ones.

**What fails next:** markers pile up, and nobody knows which are safe to delete. Remove an old branch only after the search index shows no open execution that started on it, and remember that finished histories you might still replay or reset need it too.

The cheap protection is a test. Before deploying, download real histories, including long-running ones, and replay them against the new code in CI. A mismatch fails the build instead of freezing customer orders. Note that activity code has no such rule: it is never replayed, so change it freely, as long as its inputs and results still decode.

### What breaks, and what happens next?

| Failure | What happens | Recovery |
|---|---|---|
| Workflow worker dies | Workflow task times out | Another worker replays |
| Activity worker dies | Heartbeat or attempt timeout | Retried with the same key |
| History server dies | Its shards pause for seconds | New owner takes them with a higher number |
| Store is slow | Starts and completions are rejected | Clients and workers retry, nothing acknowledged is lost |
| No workers on a queue | Backlog grows | Alert on time waiting in queue |
| Search index down | Listing is stale | Engine carries on, rebuild the index |
| Code breaks replay | That workflow stops advancing | Redeploy compatible code |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Full event history | Recovery and an audit trail | Storage and replay time |
| Deterministic workflow code | Plain code that survives crashes | Strict rules and versioning |
| Activities retried by default | Failures heal themselves | Every effect must be idempotent |
| Fixed shard count | Simple routing and fencing | Hard to change later |
| Central orchestration | One place to see the process | A system everything depends on |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "The engine runs each step exactly once" | Activities can repeat, and keys make that harmless |
| "We save the current state in a table" | Say how the code knows where to resume |
| "We use Kafka as the workflow log" | You need per-execution reads and conditional appends |
| "A cron job checks for stuck orders" | Durable timers fire per execution |
| "We just redeploy the new code" | Old histories must still replay |

**How deep to go:** with one to two years of experience, history, task queues, retries and idempotency make a strong answer. Senior candidates are expected to explain replay rules, shard fencing and versioning.

## 60-second recall

- **Truth:** an append-only history per execution.
- **Recovery:** replay deterministic code, reuse recorded results.
- **Effects:** in activities, repeatable, keyed by business id.
- **Engine:** front end, history shards, task queues, search index.
- **Writes:** state and pending tasks in one conditional batch.
- **Change:** version the code or keep old workers.
- **Line to remember:** the workflow replays, the activity retries.

:::depth Senior | Keeping histories small | A loop that never ends will break replay.
A workflow that polls every minute or handles a stream of signals grows without limit. A poll that records about 5 events a minute passes 7,000 events in a day. Each recovery replays all of it, and real engines warn and then terminate past a size limit.

**Continue-As-New** finishes the current run and starts a fresh one with the same workflow id, passing only the state it still needs. History resets to zero. Drain pending signals first, or decide what happens to them.

Also keep payloads out of history. Put a large file in object storage and record its address and checksum. A 5 MB result passed through ten steps is 50 MB of history that every replay must load.

Finished histories can move to object storage after a few days, leaving the search record behind.

Set an alert at a few thousand events, well before the hard limit.

Child workflows are another way to split a large job.
:::

:::depth Senior | Which timeout does what | One wrong timeout causes duplicate work.
- **Schedule-to-start:** how long a task may wait in the queue. Rising values mean too few workers.
- **Start-to-close:** how long one attempt may run. Too short and you start a second copy while the first is still working.
- **Heartbeat:** how long a long activity may stay silent. Progress sent with it lets the next attempt resume, for example from file 700 of 1,000.
- **Schedule-to-close:** the budget for all attempts together.

A retry policy needs an initial interval, a backoff factor, a cap and a list of errors not worth retrying, such as a declined card. With 1 second doubling to a 60 second cap, the waits are 1, 2, 4, 8, 16, 32, then 60.

A poison task that always crashes the worker should back off and alert, not spin.

Set start-to-close on every activity. Without it, a lost worker is noticed only when the whole budget expires.

Heartbeat timeouts should cover a few missed beats, or one pause in garbage collection starts a second copy.
:::

:::depth Senior | Signals, queries and cancel | Three ways in, with different rules.
A **signal** is durable: it is appended to history, so it survives crashes and the code handles it in order. Send a request id so a retried signal is not applied twice. This is how a human approval works: the workflow waits, holding no thread, until the signal arrives or a timer fires.

A signal can land while the code is deciding to finish. The server then refuses the completion and runs the code again with the signal, so it is not silently lost.

A **query** reads state by running code against history on a worker. It must not change anything and writes no event, so it fails if no worker is available.

**Cancel** is a request, not a kill. The workflow sees it, can run compensation and then stops. A running activity learns of it at its next heartbeat. Terminate is the forceful version and skips cleanup.

A **child workflow** is the fourth tool. It has its own history, so it keeps the parent small, and the parent chooses whether cancelling it cancels the child.
:::

:::depth Staff | Choosing the store and surviving overload | Refuse new work before losing old work.
The store needs ordered appends per execution and an atomic conditional write within a shard. Cassandra gives that within one partition and scales writes out, which is why the shard is the partition. PostgreSQL does it with an ordinary transaction, and is simpler and perfectly good until write volume outgrows one primary.

The shard count caps how far the history tier spreads, and changing it means moving every execution. Choose thousands on day one, even for a small cluster.

When the store slows, reject starts with a clear retry error. Never accept into an in-memory queue and call it durable. Give each namespace quotas on starts, open executions and backlog so one team cannot starve the rest.

Watch task backlog age and shard lock wait. They rise well before errors do.
:::

:::depth Staff | Losing a whole region | The durability promise stops at its edge.
Give each namespace a home region and replicate history asynchronously to a standby. Waiting for a remote region on every append would add tens of milliseconds to every step of every workflow.

So failover can lose the newest events, including newly accepted starts. A client that was told "started" may need to start again, which its stable workflow id makes safe. Activities whose completion had not replicated run again, and your idempotency keys are what make that survivable.

Fence the old region before the new one takes writes, using a failover version number on each namespace. If both run, the same workflow grows two histories, and someone has to choose which one is real.

State the recovery point you promise instead of implying that nothing is ever lost.

Test the failover on a low-value namespace every quarter.

Include the workers and the external APIs in that drill, not only the engine.
:::
