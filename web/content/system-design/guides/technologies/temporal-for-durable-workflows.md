Temporal lets you write a long process as ordinary code that survives crashes. It records every step, and if a machine dies, another one replays the record and carries on from the same line.

> **The answer in 30 seconds.** Use Temporal for processes with several steps that must finish: order fulfilment, onboarding, provisioning, anything that waits hours for a person or retries a flaky provider. Workflow code makes the decisions and must be deterministic. Activities do the real work, can run more than once, and therefore need idempotency keys. For a single background job, a queue is enough.

## When to reach for it

| You need | Temporal gives you | Think twice when |
|---|---|---|
| Many steps with retries | Retry policies and saved progress | There is one step |
| Wait days for approval or payment | Durable timers and signals | A cron scan over a table covers it |
| Undo earlier steps on failure | A clear place to write compensation | One database transaction covers all steps |
| See where a stuck order is | A per-run event history | Logs are already enough |
| Millions of tiny, fast events | The wrong tool | Use a stream processor |
| Sub-10 ms request handling | The wrong tool | Call the services directly |

The alternative most teams build is a status column, a queue, a retry table and a cron job to find stuck rows. That is fine for three states. It becomes fragile when the branches multiply, because each new branch needs its own timeout, its own retry rule and its own way to be found when it gets stuck.

## How it works

### Workflows and activities

```python
@workflow.defn
class OrderWorkflow:
    def __init__(self) -> None:
        self.approved = False

    @workflow.signal
    def approve(self) -> None:
        self.approved = True

    @workflow.run
    async def run(self, order_id: str) -> str:
        opts = dict(start_to_close_timeout=timedelta(seconds=30))

        await workflow.execute_activity(reserve_stock, order_id, **opts)
        try:
            await workflow.wait_condition(
                lambda: self.approved, timeout=timedelta(days=2))
            await workflow.execute_activity(charge_card, order_id, **opts)
        except Exception:
            await workflow.execute_activity(release_stock, order_id, **opts)
            raise
        await workflow.execute_activity(create_shipment, order_id, **opts)
        return "shipped"
```

The **workflow** is the plan. The **activities** are the calls that touch the outside world: databases, payment providers, email.

That two day wait holds no thread and needs no cron job. The server stores a timer, and the worker can forget the workflow until something happens.

### Who runs what

```board
title: Temporal moving parts
client [0,0] white: Your API | starts and signals
server [1,0] green: Temporal Service | task queues and timers
db [2,0] yellow: Persistence | event history
wf [1,1] blue: Workflow worker | replays history | decides next step
act [2,1] blue: Activity worker | runs side effects | sends idempotency keys
ext [3,1] white: Payment provider | and other services

client -> server
server -> db
wf -> server: poll and reply
act -> server: poll and report
act -> ext
```

The Temporal Service **never runs your code**. Your workers poll named task queues, run the code and report back. The service stores the history, hands out tasks and fires timers. It persists to Cassandra, PostgreSQL or MySQL, or you use the hosted cloud.

### Event history and replay

Every decision and result is appended to the workflow's history:

```
1  WorkflowExecutionStarted   order-42
2  ActivityTaskScheduled      reserve_stock
3  ActivityTaskCompleted      ok
4  TimerStarted               2 days
5  WorkflowExecutionSignaled  approve
6  ActivityTaskScheduled      charge_card
   ... worker dies here ...
```

(Internal task events are left out.) A new worker runs the workflow function **from the top**. When the code asks for `reserve_stock`, the history already has a result, so it is returned without calling anything. The code races through to where it was and continues.

This is why workflow code must be **deterministic**: the same history must produce the same sequence of commands.

| Not allowed in workflow code | Use instead |
|---|---|
| Reading the system clock | `workflow.now()` |
| Random numbers, new UUIDs | `workflow.random()`, `workflow.uuid4()` |
| Network or database calls | An activity |
| Ordinary thread sleeps | The workflow's durable sleep and timers |
| Reading changing config or globals | Pass it as input, or load it in an activity |

Break the rule and replay produces a different command than history records. The workflow task fails and the run stops making progress until you fix the code.

### Activities run at least once

A worker charges the card and dies before reporting success. Temporal cannot know whether the charge happened. It times out and runs the activity again.

So send a key that stays the same across retries:

```python
@activity.defn
async def charge_card(order_id: str) -> str:
    info = activity.info()
    key = f"{info.workflow_id}:{info.activity_id}"
    return await payments.charge(order_id, idempotency_key=key)
```

The provider returns the earlier result for a repeated key. Providers forget keys after a while, so for long retry windows query by your own reference before charging again. See [idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### Timeouts and retries

| Timeout | Covers | Use it to |
|---|---|---|
| Start-to-close | One attempt | Detect a crashed or hung worker. Always set it |
| Schedule-to-close | All attempts together | Give up overall |
| Schedule-to-start | Waiting in the queue | Detect that no worker is picking up |
| Heartbeat | Gap between progress reports | Detect death of a long activity early |

By default an activity retries **without limit**, with exponential backoff starting at one second. That is good for a brief outage and bad for an invalid card. Mark business errors as non-retryable, or cap the attempts.

A workflow that fails is **not** retried by default.

### Talking to a running workflow

- **Signal:** send data in, asynchronously. "The customer approved."
- **Query:** read current state without changing it.
- **Update:** send a change and wait for the result or a rejection.

Use the business ID as the workflow ID, such as `order-42`. Only one run with that ID can be open at a time, so a retried "place order" request does not start a second one while the first is running. A closed ID can be reused by default, so set the workflow ID reuse policy to reject duplicates if a late retry must not start again. That check lasts only as long as the history is retained.

## Scaling and failure

### Workers and the service

Workers are stateless enough to add and remove freely. Scale them on task queue backlog and schedule-to-start delay. Use separate task queues for work with different needs, such as GPU transcoding and sending email, so one cannot starve the other. Limit concurrent activities per worker or per queue to protect a fragile provider.

The service splits workflows across a number of **history shards** that is fixed when a cluster is created. Database write throughput is usually the ceiling, because each step writes several events. Count state transitions per second, not workflows per second.

```
1,000 orders/s x about 6 activities each = 6,000 activities/s
each activity adds several history events and database writes
```

That is a serious cluster. Say so, and do not create a workflow for every click.

### History limits

A history is capped at about 50,000 events or 50 MB, with warnings around 10,000 events. A single payload is limited to about 2 MB.

Two consequences. Pass references, such as an object storage key, not the video. And a workflow that loops forever must use **continue-as-new**, which starts a fresh run with the current state and an empty history. Child workflows also split large fan-outs.

### Changing code under running workflows

A workflow started last week replays with today's code. Adding or reordering an activity breaks replay. Guard the change:

```python
if workflow.patched("add-fraud-check"):
    await workflow.execute_activity(fraud_check, order_id, **opts)
```

Old runs skip the step and new runs take it. Or pin running workflows to the old worker version until they finish. Replay saved histories in CI to catch mistakes before deploying.

### What fails

| Failure | Result |
|---|---|
| Workflow worker dies | Another replays and continues |
| Activity worker dies | Retried after the timeout, possibly repeating the effect |
| No workers running | Tasks wait in the queue, timers still fire |
| Temporal Service or its database down | No progress and no new starts, nothing already recorded is lost |
| Non-deterministic change | Affected runs stall until the code is fixed |

The last two rows matter in design: Temporal is now on the critical path. Accept the order into your own database first if it must be taken during an outage.

## When not to use it

- One asynchronous task. Use a queue, as in [message queues](/system-design/core-concepts/17-message-queues-fundamentals).
- High-volume stream transformation. Use [Flink](/system-design/technologies/flink-for-event-time-state).
- A few states owned by one service. A status column with conditional updates in [PostgreSQL](/system-design/technologies/postgresql-for-authoritative-state) is easier to reason about.
- The user is waiting and every millisecond counts.
- You would treat the history as your business database. Closed runs are deleted after a retention period.

It fits [video transcoding](/system-design/problems/60-video-transcoding-pipeline), [order management](/system-design/problems/69-order-management-system) and [workflow orchestration](/system-design/problems/103-workflow-orchestration-temporal). The wider pattern is [durable work and scheduling](/system-design/playbooks/durable-work-and-scheduling).

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Temporal makes it exactly once" | Activities run at least once, so each effect has an idempotency key |
| "On timeout we refund" | A timeout means unknown, so check the provider first |
| "Call the API from the workflow" | All I/O goes in activities |
| "Retries handle errors" | Retryable and business errors are handled differently |
| "Just redeploy" | Running workflows need versioned changes |
| "Use it for everything async" | Only where saved multi-step progress earns its cost |

## 60-second recall

- **Idea:** progress is an event history, recovery is replay.
- **Workflow:** deterministic decisions, no I/O.
- **Activity:** side effects, at least once, idempotent.
- **Workers:** your processes, polling task queues.
- **Waiting:** durable timers and signals cost almost nothing.
- **Limits:** history size, payload size, database writes.
- **Change:** patch or version, never edit blindly.

:::depth Senior | Compensation done properly | Undo is another forward step that can also fail.
A saga keeps a list of compensations as it goes. Register each one **before** calling the step, because a step that timed out may have succeeded.

```python
undo = []
try:
    undo.append(release_stock)
    await run(reserve_stock)
    undo.append(refund_payment)
    await run(charge_card)
    await run(create_shipment)
except Exception:
    for step in reversed(undo):
        await run(step)
    raise
```

Here `run` stands for `execute_activity` with timeouts. Each compensation must be safe when the original never happened: "refund the charge with key K if one exists", and "release reservation R" as a no-op when there is none.

Let compensations retry generously, since giving up leaves money or stock in the wrong place. If one cannot succeed, move the workflow to a visible "needs a human" state and wait for a signal instead of failing silently.

Some actions cannot be undone, such as a sent email or a shipped parcel. Put those last, after the step most likely to fail.

Also handle cancellation. In Python it can arrive as `asyncio.CancelledError`, which `except Exception` does not catch. Run the cleanup in a shielded scope, or it is cancelled along with everything else.
:::

:::depth Senior | Long activities and heartbeats | Tell the server you are alive and how far you got.
A transcode takes 40 minutes. With only a 45 minute start-to-close timeout, a worker that dies in minute one is noticed 44 minutes later.

Add a heartbeat timeout of, say, 30 seconds and report progress from inside the activity. Silence for longer than that marks the attempt as failed and schedules another. The last heartbeat details are available to the next attempt, so it can resume from segment 180 instead of zero.

Heartbeats are also how an activity learns that it has been cancelled. An activity that never heartbeats carries on working after the workflow no longer wants the result.

A heartbeat does not stop a partitioned worker from continuing to run. Two attempts can overlap for a while. Write outputs under a name that includes the attempt, or use a conditional write when publishing the final result, so the older attempt cannot overwrite the newer one. This is the same fencing idea as in [control planes and fencing](/system-design/playbooks/control-plane-and-fencing).
:::

:::depth Staff | When to build it yourself | A state machine in your database is a fair competitor.
For an order with five states, this works well:

```sql
UPDATE orders SET state = 'charging', version = version + 1,
       next_attempt_at = now() + interval '1 minute'
WHERE  id = $1 AND state = 'reserved' AND version = $2;
```

A worker picks due rows with `FOR UPDATE SKIP LOCKED`, performs the step with an idempotency key, then advances the state. The truth sits beside your business data, you can query it with SQL, and there is no new cluster.

It stops being pleasant when you have nested retries, parallel branches that must all finish, many different timers, or a dozen workflow types each with its own half-built retry table. At that point you are writing an orchestrator, badly.

My advice: choose Temporal when several teams have multi-step processes or the branching is complex. Choose the database state machine for one or two simple flows. Managed options such as AWS Step Functions sit between them, with less to operate and logic expressed as a state definition. Say which operating burden your team accepts, because that is the real decision.
:::
