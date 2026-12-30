# A failure taxonomy for agent systems and the runbooks attached to it

> Study notes · Applied AI & Agent Engineering · Chapter 9: Operating in Production. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A ticket says the agent told a customer their refund was issued when it was not. The model may have invented it, retrieval may have returned another customer's record, the payment tool may have reported success without acting, the run may have resumed from a stale checkpoint or a subagent may have claimed work it never did. The report is one sentence and there are at least five different fixes. Without a shared way to classify, teams default to editing the prompt, which is the quickest change and often the wrong one.

## Mental model

Separate the **signature** from the **cause**. The signature is what the on-call person sees: spend spiking, duplicate writes, false success. The cause is what diagnosis finds. Runbooks are indexed by signature. Follow-up work is indexed by cause.

Classify the cause by **the first step where the run stopped being right**. The span that raised the alert is usually far downstream of it. Record one primary class, where the fix belongs, and any contributing ones, such as the guard that should have caught it.

## How it works

### The classes

| Class | Typical failures | Signals | Fix usually lives in |
|---|---|---|---|
| Model | Invented claim, wrong tool or arguments, ignored instruction, premature "done" | Unsupported claims in graded samples, argument validation errors, failed goal checks | Guard, verifier, instructions, model choice |
| Retrieval | Nothing relevant, stale or deleted content, wrong scope | Empty result rate, index lag, citation checks, permission denials, audits of returned ids against the caller's scope | Ingestion, index, query, access filter |
| Tools | Error, timeout, wrong result, success with no effect, changed schema | Error class by tool, latency against deadline, reconciliation mismatches | Tool, its contract or its client |
| Runtime | Lost or repeated step, budget not enforced, context dropped, bad resume | Illegal transitions, replay mismatches, truncation flags, orphaned spans | Harness, state store, context assembly |
| Coordination | Deadlock, ping-pong, lost update, constraint lost in handoff | Waits past deadline, stalled progress, version conflicts, hop counts | Contracts, ownership, limits |

The mechanics of coordination failures, including detection code and recovery, belong to [Deadlock, livelock and failure propagation, with recovery](../07-07-coordination-failures/README.md). Telling a retrieval miss from a generation error is covered in [Separating retrieval failures from generation failures: recall, groundedness and citations](../03-10-retrieval-vs-generation-failures/README.md).

Some properties cut across classes and should be separate fields, not extra classes: the severity of the effect (cost only, wrong answer, wrong action, data exposure), whether it can be reversed, whether an attacker is involved and whether it began with a release. A prompt injection that causes a bad write is a security incident whatever class the failing step falls in. See [Prompt injection: attack paths and the architectures that contain them](../08-02-prompt-injection/README.md).

### Signals for failures that raise no error

Timeouts and exceptions announce themselves. The expensive failures return success. Each class needs at least one signal that does not rely on the agent's own report:

- **Outcome checks**, where the runtime looks up the record or runs the test after a claimed success.
- **Reconciliation**, comparing the tool journal against the target system for missing or duplicate effects.
- **Graded samples** of finished runs, for unsupported claims and unsafe steps.
- **Distribution shifts** by agent version: steps per run, terminal reasons, tool mix, empty result rate.

Sampling finds rates, not every instance, and a grader can be wrong. Where one instance matters, such as a payment, check every one in code. The span data these need is described in [Tracing one run end to end across model calls, tools and agents](../09-01-agent-observability/README.md).

### Diagnosing from traces

```mermaid
flowchart TB
    W["Walk back to the first wrong step"] --> A{"Was the needed fact<br/>in that step's input?"}
    A -->|"yes, and output was wrong"| M["Model"]
    A -->|"no"| B{"Where was it lost?"}
    B -->|"search did not return it"| R["Retrieval"]
    B -->|"tool returned wrong data"| T["Tools"]
    B -->|"truncated, compacted or not resumed"| H["Runtime"]
    B -->|"not passed between agents"| C["Coordination"]
    M --> G["Name the guard that<br/>should have stopped it"]
    R --> G
    T --> G
    H --> G
    C --> G
```

The diagram follows lost information. For wrong actions, ask the same kind of question about authority and control: who allowed the step, and which check ran. At the boundary you find, check three things:

- **The handoff.** Compare what the sender knew with what the receiver got. A dropped constraint or paraphrased identifier shows up as a difference between the two.
- **The evidence.** If a result was reported, find the tool span that produced it. A claim with no span behind it is unsupported and may be invented.
- **The missing guard.** Note which check ran, which should have run and which did not exist. That last list becomes the follow-up work.

A single trace shows what happened, not why a model chose it. Replaying the same input several times tells you whether the fault is frequent or rare, and a run that does not reproduce is not evidence that it was fixed. Prefer a runtime guard to a prompt change when the rule can be written in code.

### The failure record

```json
{
  "incident": "inc-207",
  "signature": "false_success",
  "first_wrong_step": "run-481:step-6",
  "class": "tools",
  "contributing": ["runtime: no post-write check"],
  "effect": "wrong_answer",
  "reversible": true,
  "security": false,
  "release": "support-triage@2026-12-18",
  "evidence": ["trace-7f3a", "journal:run-481:call-2"],
  "regression_case": "refund-reported-not-issued"
}
```

Keep the list of classes short and stable so counts remain comparable. Allow `unclassified`, and review it, instead of forcing a guess. An unclassified or unconfirmed incident is better than a confident wrong cause.

### Runbooks

Write one per signature. Each needs a trigger, first actions that are safe to take before the cause is known, diagnosis steps, exit criteria and follow-up.

```yaml
runbook: runaway-run-tree
trigger: "spend or step count of one run tree above its alert threshold"
first_actions:
  - "List the largest trees by spend with their agent versions"
  - "Freeze them and keep their state"
  - "If most share one version, roll that version back"
diagnose:
  - "Repeated action fingerprints across agents"
  - "First step where the progress measure stopped improving"
  - "Recent changes to prompts, tool schemas, tool behaviour or model"
exit_criteria: "Spend rate at baseline and no new trees over the threshold"
follow_up: "Turn the trace into a regression case"
---
runbook: duplicate-or-conflicting-writes
trigger: "reconciliation finds two effects for one intent, or version conflicts spike"
first_actions:
  - "Put the affected write tool in approval-required mode"
  - "List affected records from the journal"
diagnose:
  - "Were the two writes from one task (retry) or two tasks (ownership)?"
  - "Did a lease expire while the holder was still working?"
exit_criteria: "Affected records corrected and verified"
follow_up: "Add an idempotency key or ownership check that would have blocked it"
---
runbook: false-success
trigger: "a claimed action is missing or different in the target system"
first_actions:
  - "Stop reporting success for that action without a read-back"
  - "Find other runs with the same claim and check each effect"
  - "Treat unconfirmed outcomes as unknown, do not blindly retry"
diagnose:
  - "Is there a tool span behind the claim, and what did it return?"
  - "Did a queued or partial result get reported as complete?"
exit_criteria: "Every affected claim confirmed or corrected"
follow_up: "Make the runtime check the effect before the run can succeed"
---
runbook: quality-drop-after-change
trigger: "graded pass rate or goal check rate falls for a version or time window"
first_actions:
  - "List every change in the window: prompt, model, tools, index, harness"
  - "Roll back the bundle if it contains a change"
diagnose:
  - "Group failures by class and by first wrong step"
  - "If nothing was released, check index freshness, tool behaviour and input mix"
exit_criteria: "Rate back within its usual variation on fresh runs"
follow_up: "Add the failing cases to the regression gate"
```

A provider can change behaviour behind an unchanged model name, and tools and data change without your release, so "nothing was deployed" does not clear any class.

### Contain before you understand

```mermaid
flowchart TB
    A["Alert or user report"] --> T{"Effects on the outside world?"}
    T -->|"yes, ongoing"| W["Disable the write path first"]
    T -->|"no"| F["Freeze affected run trees"]
    W --> F
    F --> Q["Diagnose from traces and journal"]
    Q --> C{"Caused by a release?"}
    C -->|"yes"| B["Roll back the bundle"]
    C -->|"no"| P["Patch guard, limit or contract"]
    B --> V["Reconcile, resume and verify"]
    P --> V
    V --> E["Add regression case, update runbook"]
```

Containment controls should be runtime flags, from narrow to broad: one run tree, one tool for one agent, propose-only mode, one agent version, all intake. Disabling a path stops new calls. It does not recall requests already sent, so reconcile those. Rolling back does not repair data already written.

Rehearse the important signatures. Inject a stalled subagent, a tool that returns success without acting and a stale index, then time detection and containment.

## Worked example

```text
report       customer told a refund was issued, none exists
signature    false_success
step 7       final answer says "refund issued"          repeats step 6
step 6       refund tool returned {"status": "queued"}  runtime recorded success
step 5       model called the refund tool with correct arguments
first wrong  step 6
class        tools (ambiguous result), runtime contributed (treated queued as done)
containment  report "requested, not yet confirmed" for this tool
follow-up    result envelope with explicit pending state, read-back before success
```

Editing the prompt at step 7 would have changed nothing: the model faithfully repeated what the runtime told it.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Few broad classes | Consistent labels and comparable counts | Less detail for follow-up |
| Many fine classes | Precise routing to owners | Disagreement and sparse counts |
| Automated classification | Covers high volume | Needs audit, and can be confidently wrong |
| Automatic containment | Fast response at any hour | False positives freeze healthy work |
| Outcome check on every action | Catches silent failure | Latency and load on targets |

Start with the five classes and the signatures you have actually seen. Split a class only when two parts of it need different owners or first actions.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Most incidents labelled "model" | Classified at the last step | Whether first wrong step was recorded | Require a span reference |
| Same incident returns | Prompt patch for a runtime gap | Follow-up type in past records | Guard in code and regression case |
| Runbook does not match the alert | Written per root cause | Trigger wording against alerts | Index by signature |
| Containment flag has no effect | Never tested, or read too late | Where it is enforced | Drill it and enforce at the gateway |
| Silent failures found by customers | No independent signal for the class | Which classes have detectors | Outcome checks and reconciliation |

## Build it yourself

Take a small agent with a search tool, a write tool and traces.

1. Inject five faults, one per class, plus a tool that returns success without acting.
2. Give the traces, without labels, to a colleague and have them classify each.
3. Write runbooks for two signatures and add a containment flag for the write tool.
4. Re-run the faults and measure time to detection, agreement on class and how many faults raised no signal.

## Check your understanding

1. **Why index runbooks by signature?** The on-call person sees a signature before anyone knows the cause.
2. **Why classify by the first wrong step?** Later steps often behave correctly on bad input, so fixing them changes nothing.
3. **How do you detect false success?** Check the claim against evidence the runtime gathers itself.
4. **Why is security a field and not a class?** It can arise at any step and changes severity and response.
5. **Does rolling back a version finish an incident?** No. Effects already made still need reconciliation.
6. **Why keep an `unclassified` label?** A forced guess corrupts the counts and can send the fix to the wrong owner.

## Related topics

- [Deadlock, livelock and failure propagation, with recovery](../07-07-coordination-failures/README.md)
- [Tracing one run end to end across model calls, tools and agents](../09-01-agent-observability/README.md)
- [Reliability targets: completion, consistency and recovery rate](../09-03-agent-reliability-targets/README.md)
- [Shipping changes: shadow runs, canaries, online evaluation and model migrations](../09-09-release-and-continuous-eval/README.md)
- [Separating retrieval failures from generation failures: recall, groundedness and citations](../03-10-retrieval-vs-generation-failures/README.md)

## Further reading

- Cemri et al., "Why Do Multi-Agent LLM Systems Fail?", arXiv, 2025.
- Beyer, Jones, Petoff and Murphy (eds.), "Site Reliability Engineering", O'Reilly, 2016.
