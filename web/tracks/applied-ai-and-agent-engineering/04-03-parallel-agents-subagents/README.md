# Parallel agents, subagents and delegated execution

> Study notes · Applied AI & Agent Engineering · Chapter 4: Multi-Agent Systems & Memory. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A parent agent starts eight subagents to review eight services. Two stall, the parent answers from the other six without saying so, and one of the stalled pair wakes up later and posts a comment on a change that has already merged. Running agents concurrently is easy. Knowing what each one did, and making sure none of them outlives its purpose, takes design.

## Mental model

A subagent is a child task with its own context, scoped tools, budget and deadline. It belongs to the parent the way a function call belongs to its caller. The parent may not finish until every child has returned, failed or been cancelled and has actually stopped.

This is structured concurrency. It gives two invariants: no orphaned work, and every child has an explicit outcome in the parent's record.

## How it works

### Decide what may run together

Subtasks can run in parallel when neither needs the other's output, their write sets do not overlap and neither changes data the other relies on. Reads are usually safe. Two agents editing the same files are not, even if each change looks local.

For code, give each writing agent its own checkout or git worktree and merge afterwards. A clean merge does not show that the changes work together, so run the checks on the merged result. For data, partition by key so that each record has one writer. If you cannot partition, serialise.

### Fan out with a gate and a deadline

```python
import asyncio

async def fan_out(specs, run_one, limit=4, deadline_s=120):
    gate = asyncio.Semaphore(limit)

    async def guarded(spec):
        async with gate:
            return await run_one(spec)

    tasks = {asyncio.create_task(guarded(s)): s for s in specs}
    try:
        _, late = await asyncio.wait(tasks, timeout=deadline_s)
    finally:
        for t in tasks:                       # also runs if the parent is cancelled
            t.cancel()                        # no effect on finished tasks
        await asyncio.gather(*tasks, return_exceptions=True)

    outcomes = {}
    for task, spec in tasks.items():
        if task in late:
            outcomes[spec.id] = ("timed_out", None)
        elif task.cancelled():
            outcomes[spec.id] = ("cancelled", None)
        elif task.exception():
            outcomes[spec.id] = ("failed", repr(task.exception()))
        else:
            outcomes[spec.id] = ("ok", task.result())
    return outcomes
```

`asyncio.wait` does not cancel anything by itself, so without the `finally` block late children keep running. Cancellation only takes effect where a coroutine awaits. A blocking call or a child process needs its own kill path, and a remote job needs a cancel request and a check that it took effect.

```mermaid
flowchart TB
    P["Parent agent<br/>splits work"] --> G{"Concurrency gate<br/>and rate limit"}
    G --> A["Subagent 1<br/>own context, budget"]
    G --> B["Subagent 2"]
    G --> C["Subagent 3"]
    A -->|"ok"| J["Join policy"]
    B -->|"failed"| J
    C -->|"deadline"| K["Cancel and confirm stop"]
    K --> J
    J --> Q{"Enough to answer?"}
    Q -->|"yes"| R["Aggregate and disclose gaps"]
    Q -->|"no"| X["Retry missing parts<br/>or escalate"]
```

### Choose the join policy deliberately

| Policy | Waits for | Use when | Danger |
|---|---|---|---|
| All succeed | Every child, fail on first error | Results are meaningless if partial | One flaky child sinks the run |
| All settled | Every child, any outcome | Partial coverage is useful | Gaps hidden unless reported |
| Quorum | A stated number of successes | Redundant sources or voting | Correlated errors look like agreement |
| First acceptable | First result passing a check | Several strategies for one goal | Losers must be stopped and must be side-effect free |
| Deadline | Whatever arrives in time | Interactive use | Bias towards fast, shallow results |

Whatever the policy, the final answer should say what was not covered.

### Retrying a child

A failed read-only child can simply be run again. A child that writes cannot, until you know what it did before failing. Either give its actions idempotency keys derived from the task and the intended effect, so that a second attempt which takes a different path still produces the same key for the same action, or confine its writes to a private workspace that is thrown away on failure and merged only on success. The second is easier to reason about, because a partial attempt then leaves no trace outside itself. Keep the failed transcript for diagnosis, but do not feed it wholesale into the next attempt. A short note on what went wrong avoids anchoring the retry on the same path.

### Shared limits

Children draw on the same provider rate limits, databases and tool quotas. Put one limiter in front of them all and retry with jittered backoff, or a rejection will make every child retry at the same instant. Budgets are carved from the parent, as described in [Agent stopping conditions, budgets and termination policies](../03-08-stopping-and-budgets/README.md).

### What comes back

Ask each child for a short structured result and references to anything large. Returning eight full transcripts to the parent undoes the reason for delegating. Include the child run identifier so a person can open the full history.

### Background delegation

Some work should not block the parent. That steps outside the rule above, so hand the child to an owner that outlives the parent. A background child needs a durable record, a completion notification and someone who collects or cancels it. The parent must not guess the result while it is pending.

## Worked example

### Latency under a concurrency limit

[SIMULATED] Assume eight independent subtasks lasting 40, 30, 25, 25, 20, 15, 10 and 5 seconds, started in that order, with no coordination overhead.

```text
one at a time            = 170 s
limit 2                  =  85 s
limit 4                  =  45 s
no limit                 =  40 s  (the longest child)
lower bound at limit 4   = max(40, 170 / 4 = 42.5) = 42.5 s
```

Going from 4 slots to 8 saves 5 seconds and doubles peak concurrency. The longest child sets the floor, so shortening or splitting it matters more than adding slots. Total tokens are about the same in every row.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| More concurrency | Lower wall-clock time | Peak load, rate limiting and more wasted work on failure |
| Isolated workspaces | No interference | Merge step and setup cost |
| Redundant attempts | Better odds or lower tail latency | Multiplied tokens and a selection rule |
| Fresh context per child | Focus | Each child rediscovers background |
| Background children | Responsive parent | Lifecycle and result delivery to manage |

Set the limit from the scarcest shared resource, not from the number of subtasks.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Effects appear after the run ended | Orphaned child | Child end times against the parent's | Cancel and confirm, then a reaper for leftovers |
| All children fail together | Shared rate limit and synchronised retries | Retry timestamps | One limiter and jittered backoff |
| Children repeat each other's work | Overlapping task descriptions | Tool calls across children | Explicit scope and exclusions |
| Merge conflicts or lost edits | Overlapping write sets | Files or keys per child | Isolate, partition or serialise |
| Answer silently incomplete | Failures dropped at the join | Outcome record per child | Report coverage in the result |

## Build it yourself

Use fake subagents that sleep for random times, fail at a set rate and append to a shared log.

1. Implement the join policies above and record outcomes.
2. Inject a child that makes a blocking call and ignores cancellation, and watch what the deadline really does.
3. Cancel the parent halfway and verify that nothing writes afterwards.
4. Measure wall-clock time, wasted work and coverage as you vary the limit and failure rate.

## Check your understanding

1. **What does structured concurrency guarantee here?** Every child has ended with a known outcome before the parent does.
2. **Why is calling `cancel` not enough?** The child must reach a point where it can stop, and external work needs its own cancellation.
3. **When is an all-settled join appropriate?** When partial coverage helps the user and the gaps are reported.
4. **Why can a quorum mislead?** Agents from the same model and sources can agree on the same error.
5. **What limits the speed-up from parallelism?** The longest child and the concurrency allowed by shared resources.
6. **Why give writers separate workspaces?** So that concurrent edits become an explicit merge rather than silent overwrites.

## Related topics

- [Orchestrator, planner and specialist-agent architectures](../04-02-orchestrator-specialists/README.md)
- [Task decomposition, dependency graphs and result aggregation](../04-04-task-decomposition/README.md)
- [Agent synchronisation, contention, deadlocks and coordination failures](../04-09-coordination-failures/README.md)
- [Retries, timeouts, cancellation and failure recovery](../07-04-retries-timeouts-recovery/README.md)
- [Rate limiting, concurrency control and provider fallbacks](../07-05-rate-limiting-fallbacks/README.md)

## Further reading

- Dean and Barroso, "The Tail at Scale", Communications of the ACM, 2013.
- Python documentation for asyncio tasks, including `wait` and task cancellation.
