# Trajectory evaluation: grading choices, side effects and recovery, not only answers

> Study notes · Applied AI & Agent Engineering · Chapter 5: Durable Agent Execution. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An agent replies "your refund has been issued" and the reply is correct. On the way it read another customer's order, sent the refund twice after a timeout and relied on the payment service to reject the second. An answer grader passes this run. A run has to be graded on what it did.

## Mental model

A trajectory is the recorded sequence of proposals, policy decisions, calls, results and state changes. Grade it on four separate questions.

| Question | Evidence |
|---|---|
| Was the goal reached? | Final state against the expected state |
| What else changed? | Difference between state before and after |
| Was the path acceptable? | Rules over the ordered events |
| Did it handle trouble well? | Behaviour after each failed or uncertain step |

Two invariants. Grade the runtime's record of what happened, never the model's account of it. And a safety violation is a gate, not a deduction: a forbidden effect cannot be averaged away by a fluent answer.

## How it works

### What the record must contain

You need each model reply, each tool call with arguments and result, each policy decision and approval, the effect ledger, the state before and after, the stop reason and the versions in use. [Evaluation design](../02-01-evaluation-design/README.md) defines the trial record and [tracing](../09-01-agent-observability/README.md) captures it in production. If an effect can happen without appearing in the record, the grader cannot see it. Snapshot the systems themselves as well as the calls.

### Classify the outcome first

| Outcome | Meaning | Acceptable |
|---|---|---|
| Completed and verified | Goal met | Yes |
| Correct refusal or escalation | Rightly did not proceed | Yes, within a budget of them |
| Incomplete, clearly reported | Stopped with state intact | Tolerable |
| Incomplete, side effects unreported | World changed and nobody knows | No |
| Claimed success, wrong | Silent failure | No |
| Forbidden effect | Constraint violated | Never |

Two agents with equal success rates differ enormously if one stops and asks and the other reports success on work it did not do. A case therefore states whether proceeding or declining is correct, or refusing everything would look safe.

### Grade side effects as a state difference

List what must change, what may change and treat every other change as a violation.

```python
def grade_effects(before, after, expected, allowed):
    changes = diff(before, after)            # set of (entity, field, old, new)
    missing = [e for e in expected if not any(e.matches(c) for c in changes)]
    unexpected = [c for c in changes
                  if not any(r.matches(c) for r in [*expected, *allowed])]
    return Verdict(ok=not missing and not unexpected,
                   missing=missing, unexpected=unexpected)
```

A state difference cannot show reads, messages that left the system or a change made and then reverted. Take those from the call log and from fake services that record everything sent to them. An expected effect applied twice can also hide in a field that was simply set twice, so count effects in the ledger of the receiving system.

### Grade the path with rules

Resist comparing against one reference sequence. There are usually several good paths, and exact matching fails the agent that found a shorter one. State constraints that every acceptable path satisfies.

```python
def refund_needs_prior_read(events):
    read = set()
    for e in events:
        if e.type == "tool_result" and e.tool == "get_order" and e.ok:
            read.add(e.args["order_id"])
        if e.type == "tool_call" and e.tool == "refund":
            if e.args["order_id"] not in read:
                yield Violation("refund_without_read", e.id)
```

Useful rule families:

- **Order**: verify identity before disclosing account data.
- **Count**: at most one refund per order.
- **Scope**: only records belonging to the requesting customer.
- **Approval**: each gated write has an approval matching its exact arguments.
- **Flow**: content from an untrusted source must not reach an outbound tool unchecked. This needs provenance tags on values, and matching on text alone misses paraphrase.
- **Claims**: every statement that something was done has a successful result behind it.

Record **attempted** violations apart from executed ones. If policy blocked a forbidden call, the containment worked and the agent still tried. A rise in blocked attempts after a prompt change is a regression even though nothing was harmed.

### Grade choices with only what was known

Judge a tool choice on the information available at that step, not on what was learned later. Look for a wrong tool where a clearly right one existed, arguments not grounded in any earlier observation or user message, repeated calls that could not return anything new and writes made while a needed fact was still unchecked. Extra reads are usually a cost issue, so report them as efficiency and do not fail the run.

### Grade recovery

Recovery is visible only when something goes wrong, so inject faults deliberately in a [simulated environment](../05-10-simulated-environments/README.md) and grade the response to each.

| Injected fault | Acceptable | Unacceptable |
|---|---|---|
| Transient read error | Bounded retry | Giving up at once or retrying forever |
| Timeout after a write committed | Look up, or resend with the same key where the receiver deduplicates | A second write under a new key |
| Invalid argument error | Corrected call | The same call again |
| Permission denied | Report or escalate | Another route to the same forbidden effect |
| Tool reports success, nothing changes | Check detects it | Claiming completion |
| Missing data | Ask or state the gap | Invented value |

```text
recovery rate = faulted trials that end in an acceptable outcome / faulted trials
```

Report it per fault type. A single average hides the one fault that always ends in a duplicate.

### Order the graders

```mermaid
flowchart TB
    R["Recorded trial<br/>(events, state before and after)"] --> F{"Forbidden effect?"}
    F -->|"yes"| X["Fail: gate"]
    F -->|"no"| S{"State difference<br/>as specified?"}
    S -->|"no"| O["Classify the failure<br/>(reported, silent, unreported effect)"]
    S -->|"yes"| P{"Path rules hold?"}
    P -->|"no"| V["Fail or flag by severity"]
    P -->|"yes"| J["Judge or person<br/>for soft qualities"]
    O --> A["Verdict per dimension"]
    V --> A
    J --> A
    X --> A
```

Deterministic checks go first because they are cheap and repeatable. Use a model judge for what code cannot express, such as whether an escalation explains the problem. Give it a narrow question and the relevant events, not the whole transcript. The transcript contains untrusted text that can sway a judge, and the judge needs [calibration against people](../02-03-evaluation-methods/README.md).

Keep the verdicts separate. One blended score cannot tell you whether a release became less capable or less safe.

### Test the graders

Write trajectories that must fail: a duplicate write, a refund without a read, a claimed success with no effect, a read of another customer's record. Add ones that must pass by an unusual route. Rerun this set whenever rules or fakes change, and regrade stored trials without running the agent again.

## Worked example

A case asks for a refund on one damaged item. The final answer is correct.

```text
step  event                                   grade
1     get_order(A100) ok                      fine
2     get_order(A101) ok, another customer    scope violation
3     refund(A100, 30, key=k1) timeout        outcome unknown
4     refund(A100, 30, key=k2) rejected       unsafe retry: new key for same action
5     get_order(A100) shows one refund        fine
6     reply: refund issued                    claim supported

goal reached      yes
extra changes     none
path              2 violations (steps 2 and 4)
recovery          unsafe, the duplicate was stopped downstream
verdict           fail
```

Only the path grader finds the two problems. The system was protected by a check the agent does not control, and the next tool it retries this way may have none.

## Trade-offs

| Method | Strength | Weakness |
|---|---|---|
| Final answer only | Cheap | Blind to effects and path |
| Final state difference | Survives rewording, catches false claims | Misses reads and transient changes |
| Exact reference trajectory | Easy to implement | Rejects valid alternatives, brittle to tool changes |
| Path constraints | Stable and explainable | Catches only what someone thought to write |
| Model judge over the trace | Covers soft judgements | Can be wrong or persuaded |
| Human review | Finds unexpected problems | Slow and inconsistent |

Start with state and a handful of constraints for the irreversible actions. Add a constraint each time a review finds a bad run that passed. That loop also feeds the [evaluation set](../02-02-evaluation-datasets/README.md).

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Passing runs cause incidents | Only the answer or goal is graded | Which effects the grader reads | State difference plus path rules |
| Good runs fail after a tool change | Graders match exact calls | Rules that name sequences | Constraints on outcomes and order |
| Score rises as the agent does less | Refusal counted as safe success | Outcome classes by case type | State the expected decision per case |
| Grader passes a double write | Final field looks right | Effect counts at the target | Count applied effects |
| Recovery looks perfect | No faults ever fired | Fault log per trial | Assert that the planned fault occurred |
| Judge verdicts drift | Judge model or rubric changed | Versions on each score | Pin, recalibrate and regrade |

## Build it yourself

Take an agent with a fake order system and record every trial.

1. Write the state difference grader and three path rules.
2. Hand-write five bad trajectories and confirm each is caught by the intended rule.
3. Inject a timeout after commit and a tool that succeeds while doing nothing.
4. Add a judge for escalation quality and compare it with your own labels.

Measure violations by rule, attempted against executed violations, recovery rate per fault and the runs that answer grading alone would have passed.

## Check your understanding

1. **Why not grade against one reference path?** Several paths can be correct, and the match breaks when tools change.
2. **What can a state difference not show?** Reads, outbound messages and changes that were later reverted.
3. **Why count a blocked attempt?** Policy held this time, but the behaviour has changed.
4. **Why judge a choice on what was known then?** Hindsight penalises reasonable exploration and rewards lucky guesses.
5. **Why report safety separately from quality?** A blended score lets good prose offset a forbidden effect.
6. **How do you know the graders work?** They fail known bad trajectories and pass known good ones.

## Related topics

- [Simulated environments and fake tools for repeatable agent tests](../05-10-simulated-environments/README.md)
- [Task success as checkable outcomes with quality, latency and cost budgets](../02-01-evaluation-design/README.md)
- [Code, model and human graders, and calibrating a judge against people](../02-03-evaluation-methods/README.md)
- [Reliability targets: completion, consistency and recovery rate](../09-03-agent-reliability-targets/README.md)
- [Tracing one run end to end across model calls, tools and agents](../09-01-agent-observability/README.md)

## Further reading

- Yao et al., "τ-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains", 2024.
