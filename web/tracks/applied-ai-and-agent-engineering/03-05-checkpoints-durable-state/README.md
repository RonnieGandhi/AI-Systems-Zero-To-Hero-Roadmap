# Long-running tasks: checkpoints, resume and durable state

> Study notes · Applied AI & Agent Engineering · Chapter 3: Single-Agent Architecture. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An agent is most of the way through preparing a release when its worker is redeployed. Restarting from the beginning pays for every model call again and may open a second pull request or send a second announcement. A long-running agent has to assume that its process will die at the worst moment and still finish correctly.

## Mental model

The run is a durable record, and the process executing it is disposable. Resume means reading the record, rebuilding state and doing the next thing that has not been done.

Three invariants make that safe:

1. **Nondeterministic results are recorded once and then replayed.** A model call repeated after a crash may choose differently, so the stored reply is the truth.
2. **Every side effect has recorded intent and a stable key** before it is attempted.
3. **Only one worker can advance a run**, and a worker that has lost that right cannot write.

## How it works

### What to persist

| Record | Contents | Written |
|---|---|---|
| Run | Identifier, definition version, status, owner, lease, budgets used | On status, lease and budget changes |
| Event log | Model replies, tool calls, results, approvals, user messages | Appended at each step |
| Effect ledger | Idempotency key, intent, outcome | Before and after each write |
| Snapshot | Task state derived from the log | Occasionally, to speed up resume |
| Artefacts | Files, reports, workspace revision | As produced, referenced by identifier |

Append to the log instead of overwriting a blob of state. The log explains how the run reached its current position, and a snapshot can always be rebuilt from it.

The natural checkpoint boundary is each model reply and each tool result. A database write is tiny next to a model call, so saving less often gains little and widens the window that must be redone.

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

Unless both systems take part in one distributed transaction, which an external API rarely offers, you cannot make "do the thing" and "remember that I did it" atomic. The options are a downstream system that deduplicates on your key, a read-back that can find the earlier effect, or a person. If none exists, mark the outcome unknown and do not retry automatically.

Derive the key from stable identifiers, for example run, step and call position. A key built from a timestamp or a fresh random value changes on retry and protects nothing.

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

### Leases and fencing

A lease with an expiry lets another worker take over. Expiry alone is not enough, because a paused worker can wake up and keep writing. Give each acquisition a higher epoch and make every write conditional on it.

```sql
UPDATE runs
   SET status = 'running', last_step = 8
 WHERE run_id = 'r-41' AND epoch = 2 AND last_step = 7;
```

Zero rows updated means this worker is stale and must stop. External systems need the same protection through idempotency keys or their own version checks.

### Runs outlive deployments

A run that waits two days for approval will resume on newer code. Keep the definition version on the run and either continue it on that version or migrate its state explicitly. Changing the meaning of a stored event is a schema change, with the usual compatibility care.

### The world moves while you wait

Replayed observations describe the past. Before acting on them after a pause, read the current state again: the branch may have new commits and the price may have changed. Conditional writes, such as "update only if the version is still 7", turn a silent overwrite into a visible conflict.

### Durable execution engines

Workflow engines such as Temporal persist an event history and replay deterministic workflow code against it, with side effects isolated in activities whose results are recorded. Model and tool calls belong in activities. This removes much of the machinery above, though activities still need idempotency. See [Natural-language workflow engines and durable execution](../08-01-workflow-engines/README.md).

## Worked example

### Why the log is appended, not copied

[SIMULATED] Assume a 50-step run where each step adds 6 KB of messages and results.

```text
full state copied at every step = 6 KB x (1 + 2 + ... + 50)
                                = 6 KB x 1,275 = 7,650 KB per run
append-only events              = 6 KB x 50    =   300 KB per run
snapshot every 10 steps adds    = 6 KB x (10 + 20 + 30 + 40 + 50) = 900 KB
```

Full copies grow with the square of the step count. Periodic snapshots keep replay short. They are full copies too, but only the latest one is needed for resume, so older ones can be deleted.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Checkpoint every step | Little rework after a crash | A durable write per step |
| Checkpoint per phase | Fewer writes and simpler state | Repeated model calls and harder effect tracking |
| Own store and worker loop | Full control, few dependencies | You build leases, timers and replay |
| Durable execution engine | Timers, retries and replay provided | Determinism rules and another system to run |
| Pin runs to old versions | No migration | Old code must stay deployable |

Short runs with only read tools can simply restart. Add durability when a run has side effects, waits for people or costs enough that repeating it matters.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Duplicate email or ticket after a restart | Key not stable or not honoured | Ledger entries for both attempts | Deterministic keys and downstream deduplication |
| Run shows "running" forever | No lease expiry or no sweeper | Last heartbeat per run | Expiring leases and a reaper |
| Two workers interleave events | Writes not fenced | Epoch on each event | Conditional writes on epoch |
| Resume behaves differently | Model called again instead of replayed | Replay path | Persist replies and reuse them |
| Old runs crash after a release | Stored state incompatible | Definition version on failing runs | Versioned schemas and migration tests |

## Build it yourself

Build a runner on SQLite with a fake tool that appends to a file, standing in for an external system.

1. Persist replies, calls, intents and outcomes.
2. Kill the process at random points across many runs, then resume each.
3. Inject the harder failure: suspend one worker past its lease, let another take over, then wake the first.
4. Check the invariants: no duplicate lines in the file, no event written with an old epoch, every run reaches a final status.

## Check your understanding

1. **Why replay a stored model reply instead of calling again?** A new call may choose different actions, which can contradict effects already applied.
2. **What can you do if the downstream system has no idempotency support?** Read back to find the effect, or record the outcome as unknown and involve a person.
3. **Why is a lease expiry insufficient on its own?** A stalled worker does not know it has expired, so its writes must be rejected by epoch.
4. **Where should the idempotency key come from?** Stable identifiers of the run and the call, so a retry produces the same key.
5. **What should happen when resuming after a long wait?** Re-read the state the next action depends on and use conditional writes.
6. **Does a durable execution engine remove the need for idempotency?** No. An activity can still be attempted more than once.

## Related topics

- [Human approval, escalation and intervention patterns](../03-06-human-in-the-loop/README.md)
- [Agent state machines, execution graphs and transition control](../05-05-agent-state-machines/README.md)
- [Retries, timeouts, cancellation and failure recovery](../07-04-retries-timeouts-recovery/README.md)
- [Natural-language workflow engines and durable execution](../08-01-workflow-engines/README.md)

## Further reading

- Garcia-Molina and Salem, "Sagas", ACM SIGMOD 1987.
- Kleppmann, "Designing Data-Intensive Applications", O'Reilly, 2017.
- Temporal documentation on event history and deterministic workflows.
