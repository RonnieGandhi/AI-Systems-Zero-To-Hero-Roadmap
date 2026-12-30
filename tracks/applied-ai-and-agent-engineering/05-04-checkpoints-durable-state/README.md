# Checkpoints, replay and resume across process restarts

> Study notes · Applied AI & Agent Engineering · Chapter 5: Durable Agent Execution. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An agent is most of the way through preparing a release when its worker is redeployed. Restarting from the beginning pays for every model call again and may open a second pull request or send a second announcement. A long-running agent has to assume that its process will die at the worst moment and still finish correctly.

## Mental model

The run is a durable record, and the process executing it is disposable. The state of a run is whatever you get by replaying its history, optionally starting from a snapshot. Resume means reading the record, rebuilding state and doing the next thing that has not been done.

Three invariants make that safe:

1. **Nondeterministic results are recorded once and then replayed.** A model call repeated after a crash may choose differently, so the stored reply is the truth.
2. **Every side effect has recorded intent and a stable key** before it is attempted.
3. **Only one worker can advance a run**, and a worker that has lost that right cannot write.

## How it works

### What to persist

| Record | Contents | Written |
|---|---|---|
| Run | Identifier, definition version, status, owner, lease, budgets used | On status, lease and budget changes |
| Event log | Model replies, tool calls, results, approvals, user messages, timers | Appended at each step |
| Effect ledger | Idempotency key, intent, outcome | Before and after each write |
| Snapshot | Task state derived from the log | Occasionally, to speed up resume |
| Artefacts | Files, reports, workspace revision | As produced, referenced by identifier |

Append to a log instead of overwriting one blob of state. The log explains how the run reached its position, and a snapshot can always be rebuilt from it. A workspace of files is the awkward case, because the log cannot recreate it by replay. Record a revision you can restore, such as a commit identifier or a volume snapshot, at the same boundaries.

The natural checkpoint boundary is each model reply and each tool result. A database write is small next to a model call, so saving less often gains little and widens the window that must be redone.

### Two ways to replay

**State replay** folds stored events through a pure reducer: apply each event to the state, performing no I/O, then carry on from the resulting phase. [Execution state machines](../05-03-agent-state-machines/README.md) shows this shape.

**Code replay** reruns the orchestration function from the top, and each completed step returns its recorded result instead of executing.

```python
class Run:
    def __init__(self, run_id, history):
        self.run_id, self.history = run_id, history   # history is durable

    def step(self, step_id, action, *args):
        if step_id in self.history:
            return self.history[step_id]              # replay, nothing executes
        result = action(*args, idempotency_key=f"{self.run_id}:{step_id}")
        self.history[step_id] = result                # persisted before moving on
        return result
```

Code replay carries one hard rule: the orchestration code must be deterministic. Given the same recorded results it has to ask for the same steps in the same order. Clock reads, random numbers, network calls and model calls belong inside steps whose results are recorded. Iterating over an unordered collection or reading a live feature flag between steps breaks it as surely as calling the clock.

### The crash window

```mermaid
sequenceDiagram
    participant W1 as Worker A
    participant S as Durable store
    participant T as External system
    participant W2 as Worker B
    W1->>S: append model reply with tool call
    W1->>S: record intent, key K
    W1->>T: create ticket with key K
    T-->>W1: created
    Note over W1: crashes before saving the outcome
    W2->>S: acquire expired lease, epoch 2
    W2->>S: replay log, find intent K without outcome
    W2->>T: look up or resend with key K
    T-->>W2: existing ticket
    W2->>S: record outcome and continue
```

Replay does not close this gap. A crash after the action and before the history write runs the action again. Unless both systems take part in one distributed transaction, which an external API rarely offers, "do the thing" and "remember that I did it" cannot be made atomic. The options are a downstream system that deduplicates on your key, a read-back that can find the earlier effect, or a person. If none exists, mark the outcome unknown and do not retry automatically.

Derive the key from stable identifiers, such as run, step and call position. A key built from a timestamp or a fresh random value changes on retry and protects nothing. [Idempotency and unknown outcomes](../04-03-idempotency-unknown-outcomes/README.md) covers the downstream side, including why a lookup that finds nothing may not be conclusive.

### Resume

```python
def resume(run_id, store, lease):
    epoch = lease.acquire(run_id)            # fails if someone else holds it
    run = store.load(run_id)
    agent = definitions.get(run.definition_version)
    state = replay(run.snapshot, store.events_after(run.snapshot))
    for call in list(state.calls_without_result()):
        result = reconcile(call, store.ledger(call.key))
        store.append(run_id, result, epoch)  # rejected if the epoch is stale
        state.apply(result)                  # the next model call must see it
    return drive(agent, state, epoch)        # the normal loop
```

`reconcile` returns the recorded result, the result found downstream, a fresh execution for a read or an explicit unknown outcome.

A lease expiry alone is not enough, because a paused worker can wake and keep writing. Each acquisition gets a higher epoch and every write is conditional on it. That protects your store and nothing else, so external systems still need their own keys or version checks. [Background and event-driven runs](../05-08-background-and-event-driven-runs/README.md) covers leases and fencing in full.

### Waiting without a process

An approval or a webhook is a signal that wakes a parked run, so a wait of several days should hold no thread or connection. A timer is a stored row or an engine primitive, not a `sleep` call. Give every wait a timeout and an owner.

The world moves while you wait. Replayed observations describe the past, so before acting after a pause, read the current state again: the branch may have new commits and the price may have changed. Conditional writes, such as "update only if the version is still 7", turn a silent overwrite into a visible conflict.

### Runs outlive deployments

A run that waits two days for approval will resume on newer code. Keep the definition version on the run, and either continue it on that version or migrate it at an explicit point where old and new histories agree. Changing the meaning of a stored event is a schema change. Under code replay, reordering steps beneath a live run causes a non-determinism error at best and wrong behaviour at worst.

### What a durable execution engine guarantees

Workflow engines such as Temporal persist an event history and replay deterministic workflow code against it, with side effects isolated in activities whose results are recorded. Model and tool calls belong in activities.

| The engine typically provides | It does not provide |
|---|---|
| Progress that survives worker death | Exactly-once effects in external systems |
| Recorded step results, reused on replay | Determinism of your orchestration code |
| Retry policies and timeouts per step | Knowledge of which steps are safe to retry |
| Durable timers and signals | A fresh view of the world after a wait |
| A history you can inspect | Migration of runs across incompatible changes |

Activities can be attempted more than once, so they still need idempotency. Exact behaviour differs between engines and versions, so check the guarantees of the one you run. Where a multi-step change cannot be completed, the engine can run your compensating steps, but you have to design them, as in [previews and compensation](../04-04-previews-and-compensation/README.md). Workflows that users describe in their own words are a separate problem, covered in [natural-language automations](../10-07-natural-language-automations/README.md).

## Worked example

### Why the log is appended, not copied

[SIMULATED] Assume a 50-step run where each step adds 6 KB of messages and results.

```text
full state copied at every step = 6 KB x (1 + 2 + ... + 50)
                                = 6 KB x 1,275 = 7,650 KB per run
append-only events              = 6 KB x 50    =   300 KB per run
snapshot every 10 steps adds    = 6 KB x (10 + 20 + 30 + 40 + 50) = 900 KB
```

Full copies grow with the square of the step count. Periodic snapshots keep replay short. They are full copies too, but only the latest is needed for resume, so older ones can be deleted.

### What large payloads do to history

[SIMULATED] Assume 5 steps per run, 3 events per step and 4 KB of inline payload per event, with 10,000 runs parked awaiting approval.

```text
history per run     = 5 x 3 x 4 KB     = 60 KB
10,000 waiting runs = 10,000 x 60 KB   = 600 MB, and no worker capacity

if a 200 KB document is copied inline into 2 events per run:
history per run     = 60 KB + 400 KB   = 460 KB
10,000 waiting runs = 4.6 GB
```

Store documents by reference with a content hash, and keep the history for decisions.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Checkpoint every step | Little rework after a crash | A durable write per step |
| Checkpoint per phase | Fewer writes and simpler state | Repeated model calls and harder effect tracking |
| Own store and worker loop | Full control, few dependencies | You build leases, timers and replay |
| Durable execution engine | Timers, retries and replay provided | Determinism rules and another system to run |
| State replay through a reducer | No determinism rule on the driving code | Every transition must be modelled |
| Pin runs to old versions | No migration | Old code must stay deployable |

Short runs with only read tools can simply restart. Add durability when a run has side effects, waits for people or costs enough that repeating it matters.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Duplicate email or ticket after restart | Key not stable or not honoured | Ledger entries for both attempts | Deterministic keys and downstream deduplication |
| Run shows "running" forever | No lease expiry or no sweeper | Last heartbeat per run | Expiring leases and a reaper |
| Two workers interleave events | Writes not fenced | Epoch on each event | Conditional writes on epoch |
| Resume behaves differently | Model called again instead of replayed | Replay path | Persist replies and reuse them |
| Non-determinism error on resume | Clock, randomness or changed code in orchestration | Diff since the run started | Move into steps, version the definition |
| Old runs crash after a release | Stored state incompatible | Definition version on failing runs | Versioned schemas and migration tests |
| Runs parked forever | Wait without timeout or owner | Age of the oldest waiting run | Timeout and escalation on every wait |
| Replay gets slow | Large payloads or very long history | History size per run | References, snapshots or a fresh run |

## Build it yourself

Build a runner on SQLite with a fake tool that appends to a file, standing in for an external system.

1. Persist replies, calls, intents and outcomes, plus one approval signal.
2. Kill the process at random points across many runs, including between an effect and its record, then resume each.
3. Suspend one worker past its lease, let another take over, then wake the first.
4. Add a branch on the current time to the orchestration code and watch replay diverge.

Check the invariants: no duplicate lines in the file, no event written with an old epoch, every run reaching a final status. Measure history size per run.

## Check your understanding

1. **Why replay a stored model reply instead of calling again?** A new call may choose different actions, which can contradict effects already applied.
2. **What must not appear in replayed orchestration code?** Clock reads, randomness, network calls and model calls outside recorded steps.
3. **Why is replay not enough for exactly-once effects?** A crash between the effect and the history write repeats the effect.
4. **What can you do if the downstream system has no idempotency support?** Read back to find the effect, or record the outcome as unknown and involve a person.
5. **What should happen when resuming after a long wait?** Re-read the state the next action depends on and use conditional writes.
6. **Does a durable execution engine remove the need for idempotency?** No. A step can still be attempted more than once.

## Related topics

- [Execution state machines with guarded transitions](../05-03-agent-state-machines/README.md)
- [Cancellation, interruption and steering a run in progress](../05-05-cancellation-and-steering/README.md)
- [Background and event-driven runs: triggers, leases and wake-ups](../05-08-background-and-event-driven-runs/README.md)
- [Idempotency and unknown outcomes: retrying an action without repeating its effect](../04-03-idempotency-unknown-outcomes/README.md)
- [Long-horizon continuity: progress records, handoffs and fresh-context restarts](../06-03-long-horizon-continuity/README.md)

## Further reading

- Garcia-Molina and Salem, "Sagas", ACM SIGMOD 1987.
- Kleppmann, "Designing Data-Intensive Applications", O'Reilly, 2017.
- Temporal documentation on workflows, activities and event history.
