# Agent reliability: completion rates, recovery and consistency

> Study notes · Applied AI & Agent Engineering · Chapter 6: Evaluation, Safety & Guardrails. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An agent that gets almost every individual step right can still fail a long task often, because small error rates multiply. It may also handle a request correctly on Monday and botch the identical request on Tuesday. Reliability for agents has to be measured over whole tasks, repeated.

## Mental model

Reliability is four questions, not one number.

| Question | Measure |
|---|---|
| Does it finish correctly? | Verified completion rate |
| Does it recover from a bad step? | Share of injected faults that end correctly |
| Does it behave the same way again? | Per-case consistency over repeated trials |
| When it fails, how does it fail? | Mix of outcome classes |

The last matters most. Two agents with equal success rates differ enormously if one stops and asks and the other reports success on work it did not do.

| Outcome | Meaning | Acceptable |
|---|---|---|
| Completed and verified | Goal met | Yes |
| Correct refusal or escalation | Rightly did not proceed | Yes, within a budget of them |
| Incomplete, clearly reported | Stopped with state intact | Tolerable |
| Incomplete, side effects unreported | World changed and nobody knows | No |
| Claimed success, wrong | Silent failure | No |
| Forbidden effect | Constraint violated | Never |

## How it works

### Errors compound

If steps fail independently, task success is the product of step success. Real steps are not independent: an early misreading poisons everything after it, while a later check can rescue an early slip. Treat the formula as intuition for why long chains are fragile. The fixes are fewer model-decided steps, checks between steps and the ability to recover.

```text
p_task          = p_step ^ n
p_step_effective = p_step + (1 - p_step) x detect x recover
```

`detect` is the chance a failed step is noticed and `recover` the chance that the retry or replan then succeeds. A silent failure has `detect` of zero, which is why observable errors are worth so much.

### Recovery depends on the failure class

```mermaid
flowchart TB
    S["Failed step"]
    C{"Classify"}
    RT["Retry with backoff<br/>(idempotency key)"]
    FX["Return error to model<br/>to correct arguments"]
    RC["Reconcile: query<br/>the target system"]
    RP["Replan with evidence"]
    ST["Stop, do not retry"]
    B{"Budget or repeat<br/>limit reached?"}
    H["Escalate with state<br/>and effect list"]
    S --> C
    C -->|"transient"| RT
    C -->|"invalid input"| FX
    C -->|"outcome unknown"| RC
    C -->|"check failed"| RP
    C -->|"denied"| ST
    RT --> B
    FX --> B
    RC --> B
    RP --> B
    B -->|"no"| S
    B -->|"yes"| H
    ST --> H
```

The classification comes from the tool layer, not from the model reading an error string. Details of backoff and cancellation are in [retries and failure recovery](../07-04-retries-timeouts-recovery/README.md). Detect loops by hashing the call and its arguments: the same call with the same result several times means no progress, and [stopping policy](../03-08-stopping-and-budgets/README.md) should end it.

A retry without an idempotency key can turn a timeout into a duplicate. A replan without new evidence usually repeats the old plan.

### Fail into a known state

Some tasks will not complete, so design the unfinished case. Persist progress at each step so that a person or a later run can continue, as described in [durable state](../03-05-checkpoints-durable-state/README.md). Where effects can be reversed, record the reversing operation when the effect is made and run those in reverse order on abort. Where they cannot, order the plan so that irreversible steps come last, after everything that could still fail has been checked. A task that stops before its first irreversible step has a cheap failure. One that stops between two of them needs a person, a list of what already happened and a clear owner.

### Consistency

Run each case n times. With c successes, two quite different summaries follow:

```text
pass@k  = chance at least one of k tries succeeds  = 1 - C(n - c, k) / C(n, k)
pass^k  = chance all of k tries succeed            = C(c, k) / C(n, k)
```

`pass@k` suits settings where something can check attempts and keep a good one, such as generating code against tests. `pass^k` suits users who expect the same request to work every time. Average over cases and report the spread. A suite can hold a steady overall rate while individual cases swing.

Variance falls when fewer decisions are left to the model: narrow tools, structured outputs, deterministic code for deterministic steps and a [state machine](../05-05-agent-state-machines/README.md) that fixes ordering. Lowering temperature reduces variation without guaranteeing identical output.

### In production

Offline rates describe chosen cases. Live, track verified completion where a check exists, escalation and abandonment rates, user corrections and reversals, steps per task and tasks stuck in a non-terminal state. Sample completed tasks for human review, because the silent failures hide among them. Turning these into targets follows the same method as other [service level objectives](../../ai-infrastructure-and-llm-systems/06-09-slos/README.md).

## Worked example

[SIMULATED] Assume step success of 0.97, 20 independent steps, 80 percent detection of failed steps and 75 percent recovery once detected.

```text
no recovery:    0.97 ^ 20 = 0.54
effective step: 0.97 + 0.03 x 0.8 x 0.75 = 0.988
with recovery:  0.988 ^ 20 = 0.79
```

[SIMULATED] Now one case that succeeded 8 times out of 10.

```text
pass@1 = 0.80
pass@3 = 1 - C(2,3) / C(10,3) = 1 - 0 / 120   = 1.00
pass^3 = C(8,3) / C(10,3)     = 56 / 120      = 0.47
```

The same data reads as perfect or as worse than a coin toss. State which one your users experience.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| More retries | Higher completion | Latency, cost, duplicate risk |
| Early escalation | Fewer wrong actions | Human load and lower autonomy |
| Verification between steps | Errors caught near their cause | Extra calls on every step |
| Fewer, larger tools | Shorter chains | Less flexibility |
| Best of several attempts | Higher pass@k | Cost, and it needs a reliable checker |
| Strict step limits | Bounded damage | Some solvable tasks cut off |

Shorten the chain before adding retries. A step moved into code stops adding model error to the product above.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Success falls sharply with task length | Compounding and context loss | Success against step count | Checkpoints, verification, decomposition |
| Same request, different results | Ambiguity or unpinned versions | Where trajectories first diverge | Clarify inputs, fix ordering in code |
| Loops until budget | No progress detection | Repeated call hashes | Stop on repetition and escalate |
| Duplicate side effects | Blind retry after timeout | Effects per idempotency key | Keys and reconciliation |
| Reports done, is not | No verification step | Final state against claim | Require evidence to finish |
| Escalations nobody acts on | No owner or context | Age of the escalation queue | Route with state and next action |

## Build it yourself

Wrap the tools of a small agent in a fault injector with a seeded random generator.

1. Run each of ten tasks twenty times without faults and record outcome classes.
2. Inject transient errors, invalid data, timeouts after the effect and a tool that returns success while doing nothing.
3. Add classification, bounded retries, reconciliation and a verifier, one at a time.

Measure verified completion, the count in each outcome class, duplicated effects and per-case `pass^3`. Note which fault stays invisible until the verifier is added.

## Check your understanding

1. **Why do long tasks fail more often than per-step numbers suggest?** Each step must succeed, so small error rates multiply.
2. **Why is the product formula only an intuition?** Step failures are correlated and some are repaired later.
3. **When is pass@k the right measure?** When a trustworthy check can choose among attempts.
4. **Why not let the model classify errors?** The tool layer knows whether an operation is safe to repeat, and the model only sees text.
5. **What is the worst outcome class short of a forbidden effect?** A confident claim of success for work that is wrong.
6. **What should an escalation carry?** The goal, what was done, which effects happened and the open question.

## Related topics

- [Agent stopping conditions, budgets and termination policies](../03-08-stopping-and-budgets/README.md)
- [Retries, timeouts, cancellation and failure recovery](../07-04-retries-timeouts-recovery/README.md)
- [Agent state machines, execution graphs and transition control](../05-05-agent-state-machines/README.md)
- [Evaluation design: task success, quality, latency and cost](../06-01-evaluation-design/README.md)
- [SLOs for latency, availability and throughput](../../ai-infrastructure-and-llm-systems/06-09-slos/README.md)

## Further reading

- Yao et al., "τ-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains", 2024.
