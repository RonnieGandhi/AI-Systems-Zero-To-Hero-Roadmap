# Concurrent branches: fan-out limits, backpressure and shared budgets

> Study notes · Applied AI & Agent Engineering · Chapter 7: Concurrency and Delegation. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A parent agent starts eight subagents to review eight services. Two stall, the parent answers from the other six without saying so, and one of the stalled pair wakes up later and posts a comment on a change that has already merged. Meanwhile all eight shared one rate limit and each believed it had the whole budget. Running branches concurrently is easy. Bounding them, knowing what each one did and making sure none outlives its purpose takes design.

## Mental model

A branch is a child task with a deadline and a budget. It belongs to the parent the way a function call belongs to its caller. The parent does not finish until every child has returned, failed or been cancelled and has actually stopped. This is structured concurrency.

Three invariants:

1. **No orphaned work.** Nothing a branch started continues unowned.
2. **Every branch has a recorded outcome**, and "unknown" is one of the allowed values.
3. **Limits belong to the whole run tree and to shared dependencies**, not to each branch separately.

## How it works

### Decide what may run together

Branches can run in parallel when neither needs the other's output, their write sets do not overlap and neither changes data the other relies on. Reads are usually safe. Two agents editing the same files are not, even if each change looks local. For code, give each writing branch its own checkout or git worktree and merge afterwards, then run the checks on the merged result, because a clean merge does not show that the changes work together. For data, partition by key so each record has one writer. If you cannot partition, serialise. Shared mutable state is covered in [Shared-state consistency: versions, leases, fencing and merge conflicts](../07-06-shared-state-consistency/README.md).

### Set limits from the scarcest resource

| Limit | Protects | Where to enforce |
|---|---|---|
| Children per node and tree depth | Against a runaway plan | Orchestrator, before spawning |
| Branches in flight per run | Fairness between runs | Run scheduler |
| Model requests and tokens in flight | Provider quota | One limiter shared by all branches |
| Calls per downstream tool or database | The dependency | Tool gateway or client pool |
| Tokens, cost and time for the tree | The person paying | One budget ledger |

The number of subtasks is an input to these limits, never the limit itself.

### Queues and backpressure

A semaphore bounds how many branches run. It does not bound how many are waiting. When work arrives as a stream, such as a planner emitting items or a map step over a large result set, use a bounded queue so the producer slows down when consumers fall behind.

```python
import asyncio

async def run_queue(items, run_one, workers=4, backlog=8):
    # run_one must enforce its own deadline, or one stalled item blocks join() forever
    queue = asyncio.Queue(maxsize=backlog)
    results = {}

    async def worker():
        while True:
            item = await queue.get()
            try:
                results[item.id] = ("ok", await run_one(item))
            except Exception as exc:
                results[item.id] = ("failed", repr(exc))
            finally:
                queue.task_done()

    async with asyncio.TaskGroup() as group:        # Python 3.11 or later
        pool = [group.create_task(worker()) for _ in range(workers)]
        async for item in items:
            await queue.put(item)                   # waits while the backlog is full
        await queue.join()
        for task in pool:
            task.cancel()                           # idle workers only
    return results
```

Blocking the producer is one policy for a full queue. The others are rejecting new work with a clear error and dropping the lowest-priority item with a record that it was dropped. Choose per path. A durable queue between processes needs the same decision, because an unbounded one only moves the overload to later, when the results may no longer matter.

Backpressure also flows from dependencies. When a provider throttles, reduce the concurrency the limiter allows and recover gradually, honouring any retry delay it returns. Retry with jittered backoff, or every branch retries at the same instant. Admission control and provider fallback are covered in [Admission control, rate limits and provider fallback](../09-05-rate-limiting-fallbacks/README.md).

Nested fan-out has a trap. If a parent holds a slot while waiting for children that need slots from the same pool, enough parents can occupy every slot and no child ever starts. Release the slot while waiting, use a separate pool per depth or let only leaf calls take slots.

### Fan out with a gate and a deadline

```python
async def fan_out(specs, run_one, limit=4, deadline_s=120):
    if not specs:
        return {}
    gate = asyncio.Semaphore(limit)

    async def guarded(spec):
        async with gate:
            return await run_one(spec)

    tasks = {asyncio.create_task(guarded(s)): s for s in specs}
    try:
        _, late = await asyncio.wait(tasks, timeout=deadline_s)
    finally:
        for t in tasks:                      # also runs if the parent is cancelled
            t.cancel()                       # no effect on finished tasks
        await asyncio.gather(*tasks, return_exceptions=True)

    outcomes = {}
    for task, spec in tasks.items():
        if task.cancelled():
            outcomes[spec.id] = ("timed_out" if task in late else "cancelled", None)
        elif task.exception():
            outcomes[spec.id] = ("failed", repr(task.exception()))
        else:
            outcomes[spec.id] = ("ok", task.result())   # may have finished just after the deadline
    return outcomes
```

`asyncio.wait` does not cancel anything by itself, so without the `finally` block late children keep running. If the parent itself is cancelled, the exception propagates and this function returns no outcomes, so record them somewhere durable when branches have effects. Cancellation only takes effect where a coroutine awaits. A child that swallows the cancellation and carries on makes the `gather` wait past the deadline. A blocking call on the event loop stalls every branch and the deadline timer with it. Work handed to a thread or a child process can keep running after its await is cancelled, so it needs its own stop mechanism. A remote job needs a cancel request and a check that it took effect. Until that check succeeds, record the branch as unknown, especially if it can write. Propagation is covered in [Cancellation, interruption and steering a run in progress](../05-05-cancellation-and-steering/README.md).

```mermaid
flowchart TB
    P["Parent splits work"] --> Q["Bounded queue"]
    Q --> G{"Slot, rate and<br/>budget available?"}
    G -->|"no"| Q
    G -->|"yes"| B["Branches<br/>own context and deadline"]
    B -->|"ok or failed"| J["Outcome record per branch"]
    B -->|"deadline"| K["Cancel and confirm stop"]
    K -->|"stopped"| J
    K -->|"cannot confirm"| U["Mark unknown,<br/>hand to reconciler"]
    U --> J
    J --> E{"Join policy met?"}
    E -->|"yes"| R["Aggregate and disclose gaps"]
    E -->|"no"| X["Retry missing parts<br/>or escalate"]
```

### One budget for the tree

Per-agent caps do not bound a tree, because the tree can multiply agents while each stays inside its own cap. Keep one ledger per run and reserve the worst case before each call. A check without a reservation is a race: many branches read the same remaining figure and all proceed.

```sql
UPDATE run_budgets
   SET reserved = reserved + :worst_case
 WHERE run_id = :run_id
   AND spent + reserved + :worst_case <= token_limit;
-- one row changed: make the call. Zero rows: do not call.

UPDATE run_budgets
   SET reserved = reserved - :worst_case, spent = spent + :actual
 WHERE run_id = :run_id;
```

Settle each reservation exactly once, which in practice means a reservation row keyed by call identifier, written and settled in the same transaction as the counters. A call that was cancelled or timed out may still be billed. If actual usage is unknown, charge the reserved amount and correct it later. Keep a slice back for the parent's aggregation step. Termination rules are in [Termination: budgets, loop detection and verified completion](../05-06-stopping-and-budgets/README.md).

### Choose the join policy and handle stragglers

| Policy | Waits for | Use when | Danger |
|---|---|---|---|
| All succeed | Every child, stop on first error | Partial results are meaningless | One flaky child sinks the run |
| All settled | Every child, any outcome | Partial coverage is useful | Gaps hidden unless reported |
| Quorum | A stated number of successes | Redundant sources or voting | Correlated errors look like agreement |
| First acceptable | First result passing a check | Several strategies for one goal | Losers must be stopped and free of side effects |
| Deadline | Whatever arrives in time | Interactive use | Bias towards fast, shallow results |

For a straggler you can wait, abandon it, split its work, or hedge by starting a second attempt after a delay and taking the first acceptable answer. Hedge only side-effect-free work, charge it to the same budget and switch it off when the shared limiter is saturated, since extra attempts deepen an overload.

Whatever the policy, the final answer should say what was not covered. A missing branch must not read as "nothing found".

### Retries and results

A failed read-only child can be run again. A child that writes cannot, until you know what it did before failing. Either give its actions idempotency keys derived from the task and intended effect, or confine its writes to a private workspace that is discarded on failure and merged only on success. The second is easier to reason about, but it only covers effects that can live in a workspace. See [Idempotency and unknown outcomes: retrying an action without repeating its effect](../04-03-idempotency-unknown-outcomes/README.md). Pass a short note about the failure to the next attempt rather than the whole transcript, which anchors it to the same path.

Ask each child for a short structured result, references to anything large and its run identifier. Returning eight full transcripts to the parent undoes the reason for delegating.

## Worked example

[SIMULATED] Assume eight independent branches lasting 40, 30, 25, 25, 20, 15, 10 and 5 seconds, started in that order, with no overhead.

```text
limit 1                   = 170 s
limit 2                   =  85 s
limit 4                   =  45 s
no limit                  =  40 s  (the longest child)
lower bound at limit 4    = max(40, 170 / 4) = 42.5 s

with a 35 s deadline:
no limit     7 of 8 finish
limit 4      3 of 8 finish (30, 25, 25), 4 are cut off mid-run, 1 never starts
```

Time in the queue counts against the deadline. A limit chosen for quota reasons can turn a slow run into a mostly empty one.

[SIMULATED] Now assume an orchestrator starts 5 specialists, each starts 3 helpers, every agent makes 4 model calls of 10,000 tokens each and each agent is capped at 100,000 tokens.

```text
agents                 = 1 + 5 + 15         = 21
expected tokens        = 21 x 4 x 10,000    = 840,000
worst case within caps = 21 x 100,000       = 2,100,000
```

Every agent can be "within budget" while the run costs 2.5 times the plan.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| More concurrency | Lower wall-clock time | Peak load, throttling and more wasted work on failure |
| Bounded queue that blocks | Stable memory and load | The producer stalls |
| Rejecting when full | Fast, visible failure | Callers must handle it |
| Isolated workspaces | No interference | Merge step and setup cost |
| Hedged attempts | Lower tail latency | Extra tokens and a selection rule |

Start with a low fixed limit and raise it only while wall-clock time falls and throttling stays quiet.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Effects appear after the run ended | Orphaned child | Child end times against the parent's | Cancel and confirm, fence writes, reap leftovers |
| All children fail together | Shared rate limit and synchronised retries | Retry timestamps | One limiter and jittered backoff |
| Run hangs with work queued | Parents holding the slots children need | Slot holders and what they wait on | Separate pools or release while waiting |
| Spend far above the estimate | Per-agent caps only, or check without reserve | Ledger against provider usage | Tree budget with reservations |
| Answer silently incomplete | Failures dropped at the join | Outcome record per child | Report coverage in the result |

## Build it yourself

Use fake branches that sleep for random times, fail at a set rate and append to a shared log.

1. Implement two join policies and record an outcome for every branch.
2. Inject a child that makes a blocking call and ignores cancellation, and watch what the deadline really does.
3. Cancel the parent halfway and verify that nothing writes afterwards.
4. Inject nested fan-out on a single small pool until it hangs.
5. Measure wall-clock time, wasted work, coverage and budget overshoot as you vary the limit.

## Check your understanding

1. **What does structured concurrency guarantee here?** Every child has ended with a recorded outcome before the parent does.
2. **Why is calling `cancel` not enough?** The child must reach a point where it can stop, and external work needs its own cancellation and confirmation.
3. **What is the difference between a concurrency limit and backpressure?** A limit bounds running work. Backpressure also slows or refuses whoever is producing it.
4. **Why reserve budget rather than check it?** Concurrent branches can all pass the same check before any of them spends.
5. **Why can a quorum mislead?** Agents using the same model and sources can agree on the same error.
6. **What limits the speed-up from parallelism?** The longest branch and the concurrency allowed by shared resources.

## Related topics

- [Delegation topologies: orchestrators, specialists, handoffs and subagents](../07-02-delegation-topologies/README.md)
- [Task graphs: decomposition, dependencies, scheduling and aggregation](../07-03-task-decomposition/README.md)
- [Deadlock, livelock and failure propagation, with recovery](../07-07-coordination-failures/README.md)
- [Cancellation, interruption and steering a run in progress](../05-05-cancellation-and-steering/README.md)
- [Admission control, rate limits and provider fallback](../09-05-rate-limiting-fallbacks/README.md)

## Further reading

- Dean and Barroso, "The Tail at Scale", Communications of the ACM, 2013.
- Python documentation for asyncio tasks, including `wait` and task cancellation.
