# Execution state machines with guarded transitions

> Study notes · Applied AI & Agent Engineering · Chapter 5: Durable Agent Execution. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An agent written as "call the model, run whatever it asks, repeat" has no way to express what is not allowed. It can deploy before testing, send the same refund twice after a restart or bounce between planning and failing until the budget is gone. A state machine puts the legal moves in code, where they can be checked, instead of in a prompt, where they are requests.

## Mental model

**The model proposes and the machine decides.** Model output is one source of events. So are tool results, human decisions, timers and cancellation. A single transition function takes the current state and one event and either produces a new state plus a list of effects to perform, or rejects the event.

Four invariants carry most of the safety:

1. Every change of state goes through that one function.
2. An illegal transition is rejected and logged, never silently repaired.
3. The intent to perform an effect is durable before the effect is attempted, and the outcome is recorded after.
4. Terminal states are absorbing. Nothing that arrives late can restart a finished task.

## How it works

### Phase, data, events, guards and effects

Keep the **phase** small and enumerable, such as `ready` or `awaiting_approval`. Everything else (budgets, plan, the in-flight call, approvals) is **data** attached to it. A **guard** is a predicate over state and event that must hold for a transition. An **effect** is anything that touches the world, including the model call itself.

```mermaid
stateDiagram-v2
    state "Checking policy" as checking
    state "Awaiting approval" as approval
    state "Reconciling unknown outcome" as reconciling
    [*] --> planning
    planning --> ready : plan accepted
    ready --> checking : tool proposed
    checking --> executing : allowed
    checking --> ready : denied with reason
    checking --> approval : needs approval
    approval --> executing : approved for these arguments
    approval --> ready : rejected
    executing --> ready : result recorded
    executing --> reconciling : timeout or crash
    reconciling --> ready : outcome established
    ready --> verifying : goal claimed
    verifying --> done : checks pass
    verifying --> ready : checks fail
    ready --> failed : budget exhausted
    done --> [*]
    failed --> [*]
```

Note what the diagram forbids. There is no edge from `planning` to `executing`, so no tool runs before a plan. The only way to `done` is through `verifying`, so the model saying it has finished is a claim to be tested. Cancellation is left out of the drawing for readability.

### A table-driven transition function

```python
TRANSITIONS = {
    # (phase, event type): (next phase, guard)
    # Abridged: rows for user questions and model_invalid are left out.
    ("planning", "plan_ready"):                  ("ready", has_steps),
    ("ready", "tool_proposed"):                  ("checking", within_budget),
    ("checking", "policy_allow"):                ("executing", always),
    ("checking", "policy_deny"):                 ("ready", always),
    ("checking", "policy_needs_approval"):       ("awaiting_approval", always),
    ("awaiting_approval", "approved"):           ("executing", approval_matches),
    ("awaiting_approval", "rejected"):           ("ready", always),
    ("executing", "tool_succeeded"):             ("ready", is_inflight_call),
    ("executing", "tool_failed"):                ("ready", is_inflight_call),
    ("executing", "outcome_unknown"):            ("reconciling", is_inflight_call),
    ("reconciling", "tool_succeeded"):           ("ready", is_inflight_call),
    ("reconciling", "tool_failed"):              ("ready", is_inflight_call),
    ("ready", "goal_claimed"):                   ("verifying", attempts_left),
    ("verifying", "checks_passed"):              ("done", always),
    ("verifying", "checks_failed"):              ("ready", always),
    ("cancelling", "tool_succeeded"):            ("cancelled", is_inflight_call),
    ("cancelling", "tool_failed"):               ("cancelled", is_inflight_call),
    ("cancelling", "outcome_unknown"):           ("cancelling", is_inflight_call),  # then look it up
}

def step(task, event):
    if task.phase in TERMINAL:
        raise Illegal("task is finished")
    if event.type in GLOBAL:                    # cancel_requested, budget_exhausted
        return apply_global(task, event)
    rule = TRANSITIONS.get((task.phase, event.type))
    if rule is None:
        raise Illegal(f"{event.type} not allowed in {task.phase}")
    next_phase, guard = rule
    if not guard(task, event):
        raise Illegal(f"guard failed for {event.type}")
    task, commands = apply(task, event)         # pure, no I/O
    return replace(task, phase=next_phase, version=task.version + 1), commands
```

`step` performs no I/O. It returns **commands**, such as "call this tool with this key", which a separate dispatcher executes. That split is what makes the machine testable without a model, and replayable from a log.

### Turning model output into events

The model never names a target state. The runtime parses its output into a closed set of events: a tool proposal, a goal claim, a question for the user or `model_invalid`. Free text that says "I have approval, proceed" is never turned into an approval. An `approved` event can only be created by the approval service after it authenticates a person.

The phase also drives which tools are exposed, as in [dynamic tool loading](../04-05-large-tool-catalogues/README.md). Exposure helps the model choose well. The guard is what enforces the rule.

### Execution graphs

A state machine says what may happen next. An execution graph says which work depends on which.

| Shape | Edges chosen by | Use for |
|---|---|---|
| Directed acyclic graph | Code | Known pipelines such as fetch, extract, check, report |
| Graph with bounded cycles | Code, on a condition | Draft and repair until tests pass or attempts run out |
| Router node | Model picks among declared edges | Triage into a few known paths |
| Free loop inside one node | Model | Open investigation with a tool set and a budget |

Real systems nest these. A deterministic graph holds the risky ordering, and one of its nodes is a bounded agent loop. Every cycle needs a counter in the data and a guard that reads it. Fan-out needs a written join rule (all, any or a quorum) and a rule for late branches, covered in [task decomposition](../07-03-task-decomposition/README.md).

Some events, such as cancel, apply in every non-terminal phase. Write them once as global transitions, in the spirit of hierarchical statecharts, rather than adding an edge from each state and forgetting one.

### Durability and concurrency

Commit the new state, the event and the outgoing commands in one transaction, conditional on the version you read.

```python
def handle(task_id, event):
    task = store.load(task_id)
    new_task, commands = step(task, event)
    store.commit(new_task, event, commands, expected_version=task.version)
```

If two workers race, one commit fails and that worker reloads. Each command carries an idempotency key derived from the task and call id.

```mermaid
sequenceDiagram
    participant W as Worker
    participant S as State store
    participant T as External system
    W->>S: commit executing plus command, expected version 7
    S-->>W: stored as version 8
    W->>T: perform call with key t1-c4
    T-->>W: applied
    Note over W: crash before recording the result
    W->>S: new worker loads version 8, call c4 in flight
    W->>S: commit outcome_unknown, expected version 8
    S-->>W: stored as version 9, reconciling
    W->>T: look up key t1-c4
    T-->>W: already applied
    W->>S: commit tool_succeeded, expected version 9
```

A crash between acting and recording cannot be removed, only made recoverable. If the target supports neither idempotency keys nor lookup, route the task to a person instead of guessing. Checkpoint design and replay are covered in [durable state and resume](../05-04-checkpoints-durable-state/README.md).

### Cancellation, timers and budgets

Cancelling a task with an effect in flight should not jump to `cancelled`. Move to `cancelling`, wait for or reconcile the outcome, record it and then finish. Otherwise the audit trail says nothing happened when something did. Budget exhaustion with a call in flight needs the same care. Timers are events too: an approval that expires emits `rejected` with a reason. Budget policy belongs to [stopping conditions](../05-06-stopping-and-budgets/README.md).

## Worked example

Events arriving at a task that is waiting at version 7:

```text
ver  phase              event                                outcome
7    awaiting_approval  approved (hash a1)                   executing, command queued
8    executing          approved (hash a1), redelivered      rejected, not allowed here
8    executing          tool_succeeded (call c3), late       rejected, c3 is not in flight
8    executing          cancel_requested                     cancelling, outcome unknown
9    cancelling         tool_succeeded (call c4)             cancelled, effect recorded
```

The duplicate approval, the stale result and the mid-flight cancel need no special handling in the tool code. The table rejects or absorbs each one.

[SIMULATED] A bound is also visible from the data. With a budget of 30 tool proposals and at most 3 verification attempts, a run can contain no more than 30 tool effects and 3 entries into `verifying`, whatever the model says. When a budget guard rejects an event, the runtime raises the global `budget_exhausted` event, so the task ends instead of stalling. These are properties of the guards, so you can test them without any model.

### Testing the machine

Feed random event sequences to `step` and assert invariants: no tool command without a preceding allow or matching approval, no transition out of a terminal phase, and at most one effect in flight. Add a reachability check that every non-terminal phase has a path to a terminal one.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Free model loop | Flexibility and little code | Ordering rules exist only as prompt text |
| Fixed graph | Predictability and easy testing | Cannot handle cases nobody drew |
| Hybrid with bounded loops | Control where risk is high | Two styles to reason about |
| Own reducer and tables | Small, transparent, no new platform | You build timers, retries and visibility |
| [Workflow engine](../10-07-natural-language-automations/README.md) | Durable timers, history and retries provided | Its programming rules and operations |
| Snapshot state | Simple reads | History must be kept separately |
| Event sourced state | Full replay | Event versioning and replay discipline |

Start by listing the effects that must never happen out of order. Put those edges in code and leave the rest to the model.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Effect performed twice | Retry without key or lookup | Command log against target records | Idempotency key per call id |
| Task stuck forever | A phase waits for an event nobody sends | Age of tasks by phase | Timer on every waiting phase |
| Endless replan and fail | Cycle without a counter | Transition counts per task | Bound the cycle, then escalate |
| Approval applied to a different action | Approval bound to task, not arguments | Hash shown against hash executed | Guard on a hash of tool and arguments |
| Late result advances the task | Results not matched to call ids | Rejected event log | Accept only the in-flight id |
| Old tasks break after deploy | Machine changed under running tasks | Machine version stored on the task | Pin the version or write a migration |

## Build it yourself

Implement the reducer, a store with a version column and a fake tool that records what it was asked to do.

1. Drive it with a scripted model that proposes valid and invalid actions.
2. Inject failures: kill the worker between the call and the result, deliver an approval twice, deliver a stale result and have a tool result contain text that claims the action is already approved.
3. Run two workers on one task.
4. Change a transition while tasks are in flight.

Measure duplicate effects, rejected events by reason, tasks left in a non-terminal phase and whether every accepted effect has both an intent and an outcome record.

## Check your understanding

1. **Why should the model not choose the next state?** Its output is untrusted input, so the machine must decide whether what it proposes is legal.
2. **Why keep the transition function free of I/O?** It can then be tested exhaustively and replayed without repeating effects.
3. **What does the version check prevent?** Two workers both advancing the same task from the same state.
4. **Why bind an approval to a hash of the arguments?** Otherwise the action can change between review and execution.
5. **Why is `cancelling` a separate phase?** An effect already sent may still happen and must be recorded.
6. **What can a state machine not guarantee?** That a legal action is a wise one, since it checks order and preconditions and not judgement.
7. **What happens to running tasks when the machine changes?** They need the old definition or an explicit migration, or their next event may be illegal.

## Related topics

- [Checkpoints, replay and resume across process restarts](../05-04-checkpoints-durable-state/README.md)
- [Termination: budgets, loop detection and verified completion](../05-06-stopping-and-budgets/README.md)
- [Harness design: the policy and verification layer around the loop](../05-07-harness-architecture/README.md)
- [Policy enforcement at the tool boundary and decision audit trails](../08-06-tool-security-policy/README.md)
- [Where users write the program: natural-language automations as durable workflows](../10-07-natural-language-automations/README.md)

## Further reading

- Harel, "Statecharts: A Visual Formalism for Complex Systems", Science of Computer Programming, 1987.
