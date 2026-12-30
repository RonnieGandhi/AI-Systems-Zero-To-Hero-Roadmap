# Reactive loops, explicit plans and fixed graphs: choosing the control flow

> Study notes · Applied AI & Agent Engineering · Chapter 5: Durable Agent Execution. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An agent asked to migrate a service to a new logging library can edit the first file it finds, discover three steps later that there are two logging wrappers and leave the repository half changed. An agent that writes a complete plan before reading anything can follow that plan confidently into the same hole. The design question is how far ahead to commit, and what evidence is allowed to change the commitment.

## Mental model

Two questions separate the patterns: who chooses the next step, and when. A reactive agent chooses after every observation. A planning agent chooses many steps at once and then carries them out.

Treat a plan as a hypothesis about the task. It is useful because it can be inspected, bounded and checked. It is dangerous when nothing is able to falsify it.

## How it works

### ReAct

ReAct interleaves reasoning with actions. The model states what it needs, acts, reads the observation and reasons again.

```text
Reason:  The job failed with exit 137. That often means the process was killed
         for memory. I should check the memory limit and the usage before it.
Action:  get_job_limits(job="nightly")
Observe: memory_limit=4Gi
Action:  get_memory_series(job="nightly", window="1h")
Observe: rose steadily to 4Gi while loading partition 9
Reason:  Partition 9 is the problem. Compare its size with the other partitions.
```

The original technique prompts for a text format like this, with lines labelled thought, action and observation, and parses actions from it. With native tool calling, the action arrives as structured data and the reasoning arrives as ordinary text or a separate reasoning channel. The loop is the same.

In the text format, a model can also invent the observation itself. Stop generation at the action boundary, or use native tool calls, so observations only ever come from your runtime.

### Plan then execute

Here a planner call produces the steps first, and an executor runs them, often with a narrower context per step. The plan should be data, not a paragraph.

```json
{
  "goal": "Migrate service-a to the structured logger",
  "steps": [
    {"id": "s1", "do": "List every logging call site and wrapper", "depends_on": [],
     "check": "report names all files that import either wrapper"},
    {"id": "s2", "do": "Add an adapter with the old signature", "depends_on": ["s1"],
     "check": "adapter unit tests pass"},
    {"id": "s3", "do": "Switch call sites to the adapter", "depends_on": ["s2"],
     "check": "build succeeds and no import of the old wrapper remains"}
  ]
}
```

Because it is data, the runtime can reject a plan with duplicate identifiers, unknown dependencies or cycles. It can also show the plan to a person, store it across restarts and count how often each step fails. Executing independent steps together is covered in [Task graphs: decomposition, dependencies, scheduling and aggregation](../07-03-task-decomposition/README.md).

### Verification and replanning

A step is finished when its check passes, not when the model says so. Prefer deterministic checks such as a test run, a query or a file search. Use a model judge for soft qualities and a person for high-risk ones.

```mermaid
stateDiagram-v2
    state "Planning" as plan
    state "Executing a step" as run
    state "Checking the step" as check
    state "Revising the plan" as revise
    state "Asking a person" as ask
    state "Done" as done
    [*] --> plan
    plan --> run
    run --> check
    check --> run : passed and steps remain
    check --> done : passed and none remain
    check --> revise : failed or assumption broken
    revise --> run : revision budget left
    revise --> ask : revision budget spent
    ask --> run : guidance received
    ask --> [*]
    done --> [*]
```

Replanning needs three rules. Keep completed steps and their evidence, so the planner does not redo side effects. Give the planner the failure, not just a request to try again. Cap the number of revisions, because a planner that cannot solve the task will happily produce a new plan forever.

The executor itself is small:

```python
def execute(plan, run_step, check, replan, max_revisions=2):
    done, revisions = {}, 0
    while (step := plan.next_ready(done)) is not None:
        result = run_step(step, inputs={d: done[d] for d in step.depends_on})
        verdict = check(step, result)
        if verdict.passed:
            done[step.id] = result
        elif revisions < max_revisions:
            plan, revisions = replan(plan, done, step, verdict), revisions + 1
        else:
            return Escalate(step, verdict, done)
    return Complete(done)
```

How transitions are declared and guarded in larger systems belongs to [Execution state machines with guarded transitions](../05-03-agent-state-machines/README.md).

### A lighter option

Many agents do well with a to-do list that the model maintains through a tool. The runtime stores it and includes it in each request. It keeps long tasks on course without a separate planner, at the cost of weaker guarantees because the same model writes and grades the list.

### Reasoning text is not an audit record

The stated reasoning helps debugging, but do not treat it as a faithful account. Studies of chain-of-thought on question-answering tasks have found that it can omit the factor that actually drove an answer. They did not examine agent traces, so applying the finding here is an extrapolation, and a cautious one. Audit what was done, with which inputs, from the runtime's own log.

## Worked example

### What a per-step check is worth

[SIMULATED] Assume a 10-step task, each step correct with probability 0.95 independently, a perfect checker and one independent retry after a failed check. These assumptions are optimistic.

```text
no checks:    0.95 ^ 10                = 0.599 chance every step is right
with checks:  step success = 1 - 0.05^2 = 0.9975
              0.9975 ^ 10              = 0.975
```

Real checkers miss errors, and retries of a confused model are correlated, so the gain is smaller. The direction still holds: checks between steps stop an early mistake from becoming the input to everything after it.

## Trade-offs

| Approach | Strength | Weakness | Fits |
|---|---|---|---|
| Fixed workflow | Predictable and testable | Cannot handle unforeseen paths | Well-understood processes |
| ReAct loop | Adapts to each observation | Can drift, hard to predict cost | Exploration and diagnosis |
| Plan then execute | Inspectable and easy to approve | Stale plan when the world differs | Multi-step changes with clear checks |
| Plan with replanning | Inspectable and adaptive | Most moving parts | Long tasks with real uncertainty |

A common combination is to explore reactively with read-only tools, then plan, then execute the plan with writes enabled. The plan is better because it is based on what was found.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Plan names tools that do not exist | Planner not given the tool list | Planner input | Provide capabilities and validate the plan |
| Steps pass but the goal is not met | Checks test activity, not outcome | Each check against the goal | Add a final check of the goal itself |
| Endless replanning | No revision cap or no new information | Differences between plan versions | Cap revisions and require the failure evidence |
| Agent reports data it never fetched | Model wrote its own observation | Observations against the tool log | Native tool calls or stop sequences |
| Plan ignores a surprise | Executor does not test assumptions | Observations that contradict the plan | Let any step raise a replan signal |

## Build it yourself

Implement the executor above for a small repository task, such as renaming a function and updating its callers.

1. Run it as a plain ReAct loop and record steps, tokens and success.
2. Add a planner and deterministic checks.
3. Inject a failure by planting a second caller that dynamic lookup hides from a text search.
4. Observe whether the checks catch it and what the replan contains.

## Check your understanding

1. **What does ReAct add to a plain tool loop?** Explicit reasoning between actions, so each choice is conditioned on a stated interpretation of the last observation.
2. **Why represent a plan as structured data?** It can be validated, stored, shown for approval and executed by code.
3. **What should survive a replan?** Completed steps, their evidence and the record of side effects.
4. **Why is a check of each step not enough?** Every step can pass while the steps together miss the goal, so the goal needs its own check.
5. **When is a fixed workflow the better choice?** When the path does not depend on what is discovered.
6. **Why not use reasoning text for audit?** It may not reflect what actually influenced the output.

## Related topics

- [The agent loop as a runtime: who owns each decision between model, tools, state and policy](../05-01-agent-loop-runtime/README.md)
- [Task graphs: decomposition, dependencies, scheduling and aggregation](../07-03-task-decomposition/README.md)
- [Execution state machines with guarded transitions](../05-03-agent-state-machines/README.md)
- [Instructions as specifications: examples, reasoning effort and ambiguity removal](../01-03-instructions-as-specifications/README.md)
- [Reliability targets: completion, consistency and recovery rate](../09-03-agent-reliability-targets/README.md)

## Further reading

- Yao et al., "ReAct: Synergizing Reasoning and Acting in Language Models", ICLR 2023.
- Wang et al., "Plan-and-Solve Prompting: Improving Zero-Shot Chain-of-Thought Reasoning by Large Language Models", ACL 2023.
- Shinn et al., "Reflexion: Language Agents with Verbal Reinforcement Learning", NeurIPS 2023.
- Turpin et al., "Language Models Don't Always Say What They Think: Unfaithful Explanations in Chain-of-Thought Prompting", NeurIPS 2023.
