# Cancellation, interruption and steering a run in progress

> Study notes · Applied AI & Agent Engineering · Chapter 5: Durable Agent Execution. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A user presses Stop while their agent has a payment call in flight and two subagents searching. The interface says "stopped", one subagent keeps spending for a minute and the payment lands a moment later. Another user types "not that branch, use the release branch" and the agent commits to the wrong one anyway, because it reads new input only when the task is over. Interrupting a run is a protocol, not a flag.

## Mental model

There are three different requests, and they need different handling.

| Request | Meaning | Run afterwards |
|---|---|---|
| Stop | Do no more work on this goal | Terminal, with a report of effects |
| Pause | Do no new work until told | Resumable, resources released |
| Steer | Keep going, but differently | Running, with revised inputs |

All three are **cooperative**. You can ask running work to stop, and you can refuse to start new work, but you cannot reach into a remote system and undo what it already accepted. Four invariants keep the run coherent:

1. After a stop is accepted, no new effect is started.
2. Every requested call still ends with exactly one recorded result, including "cancelled", "superseded" or "unknown".
3. New guidance takes effect at a defined point, never by rewriting a step that is executing.
4. The run ends in a state that says what happened, not merely that someone pressed a button.

## How it works

### A tree of cancel scopes

Give each run a cancel token and derive child tokens for steps, tool calls and subagents. Cancelling a parent cancels its descendants. Cancelling a child leaves the parent alone, which lets you abandon one slow branch.

```python
class CancelToken:
    def __init__(self, parent=None):
        self.event, self.reason, self.children = asyncio.Event(), None, []
        if parent:
            parent.children.append(self)
            if parent.event.is_set():
                self.cancel(parent.reason)

    def cancel(self, reason):
        if not self.event.is_set():
            self.reason = reason
            self.event.set()
            for child in self.children:
                child.cancel(reason)
```

Across processes the token is a durable field: record `cancel_requested` on the run, and have workers watch for it and check it before every dispatch. An in-memory flag is lost in exactly the restart where it matters.

### What each kind of work needs

| In progress | How to stop it | What may still happen |
|---|---|---|
| Model stream | Close the connection or call the cancel operation | Generation continues until the server notices, and produced tokens may be billed |
| Read-only tool | Abandon the call | The backend finishes anyway |
| Write tool | Ask it to cancel if it can, then wait a grace period | The write commits |
| Sandbox process | Tear down the sandbox or its control group, since a child can leave a process group | Files already changed stay changed |
| Subagent | Cascade the token and collect its partial result | Its own in-flight writes |
| Queued work | Remove it, and check the token again at dequeue | A worker had already taken it |
| Remote job or agent | Send the protocol's cancel message where one exists | Acknowledged but not yet stopped |

Two details are easy to miss. A tool call cut off part way through streaming has incomplete arguments and must never be executed. And releasing concurrency permits, leases and locks belongs on every exit path, or cancellation slowly drains your capacity. Freeing serving capacity after a disconnect is covered in [streaming and cancellation](../../ai-infrastructure-and-llm-systems/05-06-streaming-and-cancellation/README.md).

### Stopping a call that may write

```python
async def run_call(start, token, safe_to_abandon, grace_s=5.0):
    if token.event.is_set():
        return Result("not_started")
    work = asyncio.create_task(start())
    stop = asyncio.create_task(token.event.wait())
    await asyncio.wait({work, stop}, return_when=asyncio.FIRST_COMPLETED)
    if work.done():
        stop.cancel()
        return Result("completed", work.result())
    if safe_to_abandon:
        work.cancel()
        return Result("cancelled")
    # if the tool has a cancel operation, send it here
    await asyncio.wait({work}, timeout=grace_s)        # does not cancel the task
    if work.done():
        return Result("completed", work.result())
    work.add_done_callback(record_late_result)
    return Result("unknown")
```

Errors from `work.result()` are left out for brevity and need the same classification as any tool error. Cancelling a local task only stops your side from waiting. For a write, "unknown" goes into the effect ledger and is resolved by the lookup described in [idempotency and unknown outcomes](../04-03-idempotency-unknown-outcomes/README.md).

In Python `asyncio`, as in some other runtimes, cancelling a task raises an exception at an await point. Put cleanup in `finally`, and make sure the final ledger write cannot itself be cancelled.

### What cannot be cancelled

A committed database write, a sent email, a merged change and a job submitted to a system with no cancel operation are all past the point of recall. Reversing one is a new action with its own authorisation and failure modes, described in [previews and compensation](../04-04-previews-and-compensation/README.md). Do not compensate automatically on Stop. The user may be stopping precisely to prevent further changes. Report what was applied and offer the reversal.

### Pausing

A pause stops scheduling at the next safe boundary, persists the run and releases workers, permits and sandboxes that can be rebuilt. It does not pause the world. Approvals expire, credentials expire and data changes. On resume, re-read what the next action depends on, as in [checkpoints and resume](../05-04-checkpoints-durable-state/README.md). Give a paused run an expiry, or it becomes an abandoned run that nobody owns. After a person takes over and hands back, the agent should likewise re-read state rather than trust what it remembers.

```mermaid
stateDiagram-v2
    state "Pause requested" as pausing
    state "Cancel requested" as cancelling
    [*] --> running
    running --> running : guidance applied between steps
    running --> pausing : pause
    pausing --> paused : current step recorded
    pausing --> cancelling : stop
    paused --> running : resume after re-reading state
    running --> cancelling : stop
    paused --> cancelling : stop or expiry
    cancelling --> cancelled : every effect resolved
    cancelling --> attention : an effect stays unknown
    cancelled --> [*]
    attention --> [*]
```

### Steering mid-run

Put incoming user messages in a durable inbox and drain it between steps. Appending a message between a tool call and its result breaks the transcript pairing that common APIs require, so add it after all results of the current step.

```python
def apply_guidance(run, inbox):
    for msg in inbox.drain(run.id):              # authenticated user channel only
        if msg.kind == "stop":
            run.token.cancel("user")
        elif msg.kind == "pause":
            run.request_pause()
        else:
            for call in run.pending_calls():     # proposed but not yet executed
                run.record_result(call.id, "superseded by new user guidance")
            run.revoke_approvals()
            run.append_user_message(msg.text)
            run.constraints.extend(msg.constraints)
```

Voiding pending calls and revoking approvals matter. Binding approvals to exact arguments, as in [approval as a protocol](../04-07-approval-protocol/README.md), stops an old approval covering a changed action. Only revocation stops it covering the same action after the user has changed the instruction. A constraint such as "do not touch production" belongs in task state as well as the transcript, so that [compaction](../06-02-context-compaction/README.md) cannot lose it, and in a code check where it must hold. A model that reads the new message may still follow its earlier plan.

Only the authenticated user channel may change the stop flag, constraints or approvals. Text inside a retrieved page or tool result that says "stop what you are doing and do this" is data. The model may still be swayed by it, so see [prompt injection](../08-02-prompt-injection/README.md).

A change that is urgent can cancel the current model call and restart the step with the new message, which discards partial output and costs that call again. Writes already dispatched follow the rules above.

### Leaving a consistent record

```mermaid
sequenceDiagram
    participant U as User
    participant R as Runtime
    participant S as Subagent
    participant T as Payment tool
    participant L as Ledger
    R->>L: record intent k1
    R->>T: pay with key k1
    R->>S: search task
    U->>R: stop
    R->>L: record cancel requested
    R->>S: cancel child scope
    S-->>R: partial findings and usage
    T--xR: no reply within grace period
    R->>L: record k1 as unknown
    R->>T: look up key k1
    T-->>R: applied
    R->>L: record k1 as applied
    R-->>U: stopped, one payment was made
```

Before the run is closed: every call has a result, every intent has an outcome or an owner, children have finished or been recorded as orphaned, leases are released and usage is charged. The guard that keeps a task in `cancelling` until then is in [execution state machines](../05-03-agent-state-machines/README.md).

## Worked example

### How long does Stop take?

[SIMULATED] Assume a step is one model call of 8 seconds followed by one read tool of 20 seconds, and that the user presses Stop at a random moment in the step.

```text
check only between steps : worst wait = 8 + 20 = 28 s, mean = 28 / 2 = 14 s
signal passed into calls : wait = time to close the stream or abandon the read
a write is in flight     : wait = up to the grace period, then "unknown"
```

Show "stopping" until the run reaches a terminal state. Saying "stopped" at the moment of the click is the claim the opening example got wrong.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Cancel immediately | Less wasted spend | Partial work and unknown outcomes to reconcile |
| Stop at the next step boundary | Clean state | The user waits and cost continues |
| Long grace period for writes | Fewer unknown outcomes | A slower Stop |
| Apply guidance between steps | Transcript stays valid | Delay during long calls |
| Interrupt the model call to steer | Faster correction | Paid output thrown away |
| Release the sandbox on pause | Lower cost | Rebuild time and lost process state |

Default to immediate cancellation for model calls and reads, a short grace period for writes and boundary delivery for guidance.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Work continues after Stop | Signal not passed to subagents or queues | Spans that start after the cancel event | One token tree per run, checked before every dispatch |
| "Stopped" but an effect appears | Write treated as cancelled when it was only abandoned | Ledger outcome for the call | Record unknown and reconcile |
| API rejects the next request | Pending call left without a result, or message inserted between | Pairing in the stored transcript | Synthesise results, inject after them |
| Guidance ignored | Inbox read only at run end, or old plan still in context | When the message entered a request | Drain between steps and replan |
| Capacity leaks after cancellations | Permits released only on success | Held permits without a live run | Release in `finally` |
| Stopped run restarts | A timer, retry or redelivered event woke it | Wake source against run status | Check status on every wake |

## Build it yourself

Build a runner with a scripted model, a slow read tool, a write tool that commits after a delay and one subagent.

1. Send Stop during each of the model call, the read, the write and the subagent.
2. Make the write commit after the grace period has passed.
3. Send a correction while a tool call is proposed but not executed.
4. Kill the worker after `cancel_requested` is stored, then restart it.

Measure time to a terminal state, effects started after the stop, unresolved ledger entries and held permits.

## Check your understanding

1. **What does cancellation guarantee?** That no new work starts, not that started work is undone.
2. **Why does a cancelled write become "unknown"?** Your side stopped waiting, which says nothing about whether the server applied it.
3. **Why inject guidance between steps?** The transcript needs each call matched with a result, and pending actions can be voided cleanly.
4. **Why revoke approvals when the user redirects?** They were given for an action chosen under the old instruction.
5. **How does pause differ from stop?** The run stays resumable, so it needs an expiry and a fresh read of state on return.
6. **Should Stop undo earlier changes?** Not automatically. Reversal is a separate action that the user should choose.

## Related topics

- [Idempotency and unknown outcomes: retrying an action without repeating its effect](../04-03-idempotency-unknown-outcomes/README.md)
- [Execution state machines with guarded transitions](../05-03-agent-state-machines/README.md)
- [Checkpoints, replay and resume across process restarts](../05-04-checkpoints-durable-state/README.md)
- [Concurrent branches: fan-out limits, backpressure and shared budgets](../07-04-concurrent-branches/README.md)
- [Deadlines, retry budgets, circuit breakers and degraded modes](../09-04-deadlines-retries-degraded-modes/README.md)
- [Streaming responses, cancellation and client disconnect handling](../../ai-infrastructure-and-llm-systems/05-06-streaming-and-cancellation/README.md)
