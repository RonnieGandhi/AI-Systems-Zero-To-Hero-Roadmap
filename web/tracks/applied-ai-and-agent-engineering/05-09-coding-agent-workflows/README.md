# Coding-agent workflows: inspect, plan, edit, execute and verify

> Study notes · Applied AI & Agent Engineering · Chapter 5: Context Engineering & Agent Harnesses. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A coding agent that edits before reading produces a change that compiles and solves a different problem. One that runs the tests only afterwards sees a failure that was already there and "fixes" unrelated code until it goes away. The order of work, and the evidence required to move from one step to the next, decide which of these happens.

## Mental model

Treat the workflow as a pipeline of gates. Each phase leaves an artefact that the next phase, and a human reviewer, can check.

| Phase | Artefact | Gate to pass |
|---|---|---|
| Inspect | Relevant files, conventions, baseline results | The problem is located and reproducible |
| Plan | Intended changes and how they will be checked | Scope and acceptance are stated |
| Edit | A small diff | Changes stay inside the stated scope |
| Execute | Command output with exit codes | The commands actually ran |
| Verify | Comparison against baseline and acceptance | Evidence supports the claim |

The phases loop. A failed verification sends the agent back to inspect or plan, and not only back to edit.

## How it works

```mermaid
flowchart TB
    I["Inspect: search, read,<br/>run baseline checks"]
    P["Plan: scope and acceptance"]
    AP{"Risky or wide?"}
    H["Human reviews plan"]
    E["Edit in a checkpointed workspace"]
    X["Execute targeted checks"]
    V{"Verify against baseline<br/>and acceptance"}
    B{"Attempts left?"}
    R["Report evidence and gaps"]
    S["Stop and escalate"]
    I --> P
    P --> AP
    AP -->|"yes"| H
    AP -->|"no"| E
    H -->|"approved"| E
    H -->|"changes requested"| P
    E --> X
    X --> V
    V -->|"passes"| R
    V -->|"fails"| B
    B -->|"yes, new hypothesis"| I
    B -->|"no, roll back"| S
```

The mechanics of searching a repository and applying edits are covered in [coding agents](../03-07-coding-agents/README.md), and multi-file work in [repository-aware assistants](../08-03-repository-coding-assistants/README.md). This page is about the control flow around them.

### Inspect

Search before reading, and read callers and tests along with the target. Then run the relevant checks **before changing anything**. The baseline records which tests already fail, which are flaky and whether the environment works at all. Without it, every later failure is ambiguous.

For a bug, try to reproduce it with a failing test. A fix with no failing case before and a passing case after is a guess.

### Plan

Match the planning to the risk. A one-line fix needs a sentence. A change across several modules needs a list of files, the order of changes, what will not be touched and the command that will demonstrate success. Writing acceptance down before editing stops the agent from redefining success to match what it built.

### Edit

Prefer edits anchored on exact existing text, and fail if that text is missing or appears more than once. Line numbers drift after the first change. Refuse to write a file that has changed since it was read, by comparing a content hash. Work on a branch or separate working tree so that the whole attempt can be discarded.

### Execute

Run the narrowest useful check first, then widen. Capture the exit code, output and duration, with a timeout. Separate environment failures, such as a missing dependency or an unreachable service, from code failures, because an agent that treats the first as the second will rewrite correct code. Commands run under the [sandbox](../05-07-sandboxed-execution/README.md) and [permission rules](../05-08-permissions-model/README.md).

### Verify

Compare against the baseline rather than asking whether everything is green.

```python
def gate(baseline, after, acceptance, changed_paths, planned_paths):
    problems = []
    if after.failed - baseline.failed:
        problems.append("new failures")
    if baseline.ran - after.ran:
        problems.append("tests that no longer run")
    if after.skipped - baseline.skipped:
        problems.append("new skips")
    if changed_paths - planned_paths:
        problems.append("edits outside the plan")
    if acceptance - after.passed:
        problems.append("acceptance tests not passing")
    return problems
```

The second and third checks exist because deleting or skipping a test is the shortest route to a green run. The last exists because a run with nothing newly broken can still miss the goal. Also flag removed assertions, loosened tolerances, broad exception handlers and new dependencies for human attention. A reviewer with a fresh context, given only the task and the diff, often catches what the author talked itself into.

The final report should say what changed, which commands ran with what result and what was **not** verified.

## Worked example

[SIMULATED] An illustrative trace for the task "export must resume after restart":

```text
baseline   tests/export: 12 ran, 11 pass, 1 fail (test_timezone, unrelated)
reproduce  new test_resume fails as expected
edit 1     job_state.py adds cursor, exporter.py reads it
execute    13 ran, 11 pass, 2 fail (test_timezone, test_resume)
inspect    cursor saved after the batch is sent, restart repeats the batch
edit 2     derive batch id from job and cursor, make send idempotent on that id
execute    13 ran, 12 pass, 1 fail (test_timezone)
gate       test_resume passes, no new failures, nothing missing, diff inside planned files
report     resume verified by test_resume, a crash between send and save is not tested
```

Because of the baseline, the agent left `test_timezone` alone and reported it. The last line is as valuable as the pass, because it tells the reviewer where to look.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Plan before editing | Fewer wrong turns, reviewable intent | Overhead on trivial changes |
| Direct edit and test loop | Fast on small local bugs | Drifts on wider changes |
| Full test suite each iteration | Early detection of side effects | Slow loop and noisy output |
| Targeted tests, full suite at the end | Fast loop | Late surprises |
| Separate reviewer agent | Independent reading | Extra cost and some false alarms |
| Unattended runs | Throughput | Needs strong sandbox, gates and budgets |

Use the light loop when the change is local and a good test exists. Add planning and review as the number of files, the cost of a mistake or the weakness of the tests increases.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Unrelated code rewritten | No baseline | Whether the failure predates the edit | Run and record baseline first |
| Green run, bug remains | Tests weakened or never covered it | Diff of test files | Protect tests and require a reproducing case |
| Same lines edited repeatedly | No new hypothesis between attempts | Edit history against failure messages | Bound attempts and force re-inspection |
| Change lands in the wrong file | Duplicate names or generated code | Callers and build configuration | Trace the call path before editing |
| Passes locally, fails in CI | Environment differs | Versions and environment variables | Use the same image as CI |
| Success claimed, nothing ran | Exit code ignored or command refused | Tool result status | Require a recorded passing command |

## Build it yourself

Take a small repository with a real bug, plus one test that already fails for another reason.

1. Run an edit and test loop with no baseline and keep the traces.
2. Add the baseline, the gate function and a bounded number of attempts.
3. Inject failures: a flaky test, a generated file that looks like source, a missing dependency and an instruction in a code comment to skip the failing test.
4. Run the same task several times.

Measure how often the unrelated failure is "fixed", how often the gate fires and why, edits outside the plan and whether the final report matches what actually ran.

## Check your understanding

1. **Why run tests before editing?** To know which failures you caused.
2. **What does comparing the set of tests that ran catch?** Deleted, renamed or silently excluded tests that would otherwise look like success.
3. **Why anchor edits on text rather than line numbers?** Line numbers shift, while a unique text match fails loudly when the file differs from what was read.
4. **Why return to inspection after a failure?** A failed check means the understanding may be wrong, not only the patch.
5. **What should the report include besides the change?** The checks that ran and the parts that remain unverified.
6. **What does passing verification not establish?** Behaviour that no check covers, such as concurrency or production data shapes.

## Related topics

- [Coding agents: repository understanding, editing and command execution](../03-07-coding-agents/README.md)
- [Harness architecture: runtime, policies, tools and verification](../05-06-harness-architecture/README.md)
- [Agent reliability: completion rates, recovery and consistency](../06-08-agent-reliability/README.md)
- [Repository-aware coding assistants and multi-file editing](../08-03-repository-coding-assistants/README.md)

## Further reading

- Jimenez et al., "SWE-bench: Can Language Models Resolve Real-World GitHub Issues?", ICLR 2024.
- Yang et al., "SWE-agent: Agent-Computer Interfaces Enable Automated Software Engineering", NeurIPS 2024.
