# Termination: budgets, loop detection and verified completion

> Study notes · Applied AI & Agent Engineering · Chapter 5: Durable Agent Execution. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An agent told to make a failing test pass tries fix A, sees a new error, tries fix B, sees the old error and returns to fix A. Nothing inside the loop objects, and it will continue until something outside stops it. The opposite failure is just as common: the agent announces success after changing nothing. Ending a run well is a design problem of its own.

## Mental model

Termination belongs to the system, not to the model. Every run must reach a terminal state, with a recorded reason, within limits fixed before it started.

Separate two questions. **Is the goal met?** is answered by a check. **Should we keep trying?** is answered by budgets and progress signals. A run can stop without success, and it must say so plainly.

## How it works

### Name the terminal reasons

| Reason | Trigger | What the caller receives |
|---|---|---|
| `succeeded` | Goal check passed | Result and evidence |
| `unverified` | Model finished, no check available | Result, labelled as unverified |
| `budget_exhausted` | Steps, tokens, cost or time spent | Progress and what remains |
| `stuck` | No progress detected | Attempts and the blocking error |
| `needs_human` | Approval, missing permission or ambiguity | A specific question and a saved run that can resume |
| `cancelled` | User or operator | State of any effects |
| `failed` | Unrecoverable fault | The error and safe next steps |

A single "completed" status hides the difference between these, and dashboards built on it will overstate success.

### Budgets

Use several limits, because each catches something the others miss. A step limit bounds loops. A token or cost limit bounds huge observations. A deadline bounds slow tools. A separate cap on writes limits how many changes a confused run can make.

Check before spending, not after. Reserve the worst case for the next call, meaning its input size plus the maximum output you allow, and reconcile with actual usage afterwards. Keep a reserve for one final wrap-up call, so a run that runs out can still report.

```python
def may_continue(run, next_input_tokens):
    if run.cancelled:
        return stop("cancelled")
    if run.steps >= run.limits.steps:
        return stop("budget_exhausted", "steps")
    if clock() >= run.deadline:
        return stop("budget_exhausted", "time")
    worst = next_input_tokens + run.limits.max_output_tokens
    if run.tokens_used + worst > run.limits.tokens - run.limits.wrap_up_reserve:
        return stop("budget_exhausted", "tokens")
    return proceed()
```

Pass the remaining time down as the timeout of each tool and model call. A two-minute deadline means little if one tool may block for ten.

Budgets must be hierarchical. A subagent receives a slice of its parent's remaining budget, and its spending is charged back. If each child gets a full copy, five children can spend five times the limit between them. A depth limit stops delegation from recursing without end.

### Detecting no progress

```python
def stuck(history, repeat=3, max_period=4):
    sigs = [(c.tool, canonical(c.args), digest(c.result))
            for c in history[-repeat * max_period:]]
    for p in range(2, max_period + 1):
        cycle = sigs[-p:]
        if (len(sigs) >= p * repeat and len(set(cycle)) > 1
                and sigs[-p * repeat:] == cycle * repeat):
            return f"looping over the same {p} calls"
    if sigs and sigs[-8:].count(sigs[-1]) >= repeat:
        return "same call, same result"
    return None
```

Include the result in the signature, since polling a job that is advancing is progress. Strip volatile parts such as timestamps and durations first, or identical outcomes will never match. Also watch for signals specific to the task: the number of failing tests has not fallen in several edits, or searches keep returning only documents already read.

Respond in stages. First tell the model what was detected and ask for a different approach. If that fails, stop.

### The gate before each step

```mermaid
flowchart TB
    S["Before next step"] --> C{"Cancelled?"}
    C -->|"yes"| X["Stop: record effects"]
    C -->|"no"| B{"Hard budget<br/>available?"}
    B -->|"no"| W["Wrap-up call from reserve"]
    B -->|"yes"| P{"Progress?"}
    P -->|"no, first time"| N["Nudge with the evidence"]
    P -->|"no, again"| W
    P -->|"yes"| M["Run step"]
    N --> M
    M --> G{"Model says done?"}
    G -->|"yes"| V{"Goal check passes?"}
    G -->|"no"| S
    V -->|"yes"| OK["succeeded"]
    V -->|"no, feed back"| S
    V -->|"no check exists"| U["unverified"]
    W --> R["Partial result with reason"]
```

The edge from a failed goal check back into the loop matters. It turns "I am done" into a claim that is tested.

### Tell the model, but do not rely on it

Putting the remaining budget in the context can change behaviour for the better. A model that knows it has two steps left is more likely to stop exploring and write up what it has. Treat this as a hint that improves the quality of a stop, never as the mechanism that causes one.

A soft limit is a useful place for that hint. At, say, three quarters of a budget, the runtime appends a short notice asking for a plan to finish or hand over. It also raises an event, so operators can see which task types regularly run close to their limits. The hard limit stays in code and is not negotiable from inside the conversation, whatever the model or a retrieved document argues.

If a person may extend a budget, make that an explicit request with the progress so far attached. The run pauses in a resumable state, and the extension is recorded with who granted it and how much.

### Terminate cleanly

Cancel outstanding child work. Do not interrupt a write without recording that its outcome is unknown. Release locks and leases. Then report what was done, what was not, and what a person or a later run needs to continue, as set out in [Checkpoints, replay and resume across process restarts](../05-04-checkpoints-durable-state/README.md).

## Worked example

### How many steps fit a token budget

[SIMULATED] Assume a budget of 300,000 input tokens, 4,000 fixed tokens per call and 1,500 tokens of history added per step. Output is ignored for clarity.

```text
cumulative input after n steps = 4,000 n + 1,500 n (n - 1) / 2
n = 16:  244,000      n = 17:  272,000      n = 18:  301,500

wrap-up call after n steps costs 4,000 + 1,500 n
n = 16:  244,000 + 28,000 = 272,000   fits
n = 17:  272,000 + 29,500 = 301,500   does not fit
```

Without a reserve the run fits 17 working steps and then has nothing left to explain itself. With a reserve it does 16 and returns a usable report.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Tight step limit | Predictable cost | Hard tasks are cut off |
| Generous limit with progress checks | Room for hard tasks | Detector design and tuning |
| Deterministic goal check | Trustworthy success | Only possible for some tasks |
| Model judge as goal check | Covers soft goals | Can be wrong or persuaded |
| Ask the user when budget ends | Human decides on extension | Run must be resumable |

Set limits from the distribution of successful runs for each task type, not one global number, and revisit them when the model or tools change.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| "Done" but the goal is not met | Stop rule is the absence of tool calls | Whether any check ran | Verify before accepting |
| Spend above the limit | Budget checked after the call | Reservation logic | Reserve worst case first |
| Cost multiplies with subagents | Children given full budgets | Sum of child limits | Allocate from the parent and cap depth |
| Healthy polling killed as a loop | Signature ignores results | Detector input | Include result and add a proper wait tool |
| Long tail of very expensive runs | Only a step limit | Tokens per step | Add token and time limits |
| User sees nothing on stop | No wrap-up path | Terminal handling code | Reserve budget or build the report in code |

## Build it yourself

Use a scripted fake model so behaviour is repeatable.

1. Script an oscillation, a genuine slow poll and a false claim of success.
2. Implement budgets, both detectors and a goal check.
3. Inject a tool that hangs longer than the deadline.
4. Measure which scripts are stopped, how soon and whether the slow poll survives.

Then run real tasks and examine how terminal reasons are distributed before choosing limits.

## Check your understanding

1. **Why is a step limit alone insufficient?** A few steps with enormous observations or slow tools can still cost or take far too much.
2. **Why reserve budget before a call?** Once the call is made the money is spent, so a later check cannot prevent overshoot.
3. **What should a failed goal check do?** Return the failure to the model as an observation while budget remains.
4. **Why include results in loop detection?** Repeating a call is fine when the world has changed between calls.
5. **How should subagent budgets work?** They are allocated from the parent's remainder and charged back to it.
6. **Why distinguish `unverified` from `succeeded`?** It tells consumers that nobody has confirmed the outcome.

## Related topics

- [The agent loop as a runtime: who owns each decision between model, tools, state and policy](../05-01-agent-loop-runtime/README.md)
- [Approval as a protocol: exact requests, expiry, escalation and reviewer load](../04-07-approval-protocol/README.md)
- [Execution state machines with guarded transitions](../05-03-agent-state-machines/README.md)
- [Reliability targets: completion, consistency and recovery rate](../09-03-agent-reliability-targets/README.md)
- [Latency and unit economics measured per successful task](../09-08-latency-and-cost/README.md)
