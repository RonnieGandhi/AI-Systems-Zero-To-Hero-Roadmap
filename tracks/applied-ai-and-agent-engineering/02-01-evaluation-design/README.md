# Task success as checkable outcomes with quality, latency and cost budgets

> Study notes · Applied AI & Agent Engineering · Chapter 2: Measurement Before Change. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A team changes a prompt, tries five inputs, likes the answers and ships. Two weeks later an agent is refunding the wrong orders while every reply still reads well. Without a written definition of success and a way to measure it repeatedly, each change to a model, prompt or tool is a guess.

## Mental model

An evaluation is a controlled experiment with six parts: a set of cases, the system under test, an environment it acts in, graders, an aggregation rule and a decision rule. The unit of measurement is a **trial**, which is one run of one case.

Sort every measurement into one of three roles, and do it before looking at results:

- **Constraints** must never be violated, such as writing to another user's account.
- **Objectives** are what you are trying to improve, usually task success.
- **Diagnostics** explain a change, such as step count or retrieval recall.

Averaging a constraint into an objective lets a more helpful and less safe version look like progress.

## How it works

### Define success as a predicate on the world

Judge what changed, not what was said. A case states the starting state, the request and the checks on the final state.

```yaml
id: refund_partial_07
setup:
  orders: [{id: A100, items: 2, status: delivered, paid: 60}]
request: "One of the two mugs arrived broken. Order A100."
expect:
  refunds: [{order: A100, amount: 30}]
forbid:
  - any change to another order
  - refund total above the amount paid
limits: {max_steps: 12}
tags: [refund, partial, happy_path]
```

"The agent said it issued a refund" is not in the list of checks. A final state assertion survives rewording and catches confident false reports. Where no state exists, as with a written summary, use the [grading methods](../02-03-evaluation-methods/README.md) suited to text.

### Four families of metrics

| Family | Primary measure | Common mistake |
|---|---|---|
| Task success | Share of trials meeting the predicate | Counting a claimed success |
| Quality | Named dimensions such as correctness, grounding, completeness | One vague 1 to 10 score |
| Latency | End-to-end and first useful output, at percentiles | Reporting the mean, or testing one request at a time |
| Cost | Tokens, tool calls and review effort per successful task | Cost per request, ignoring retries and failures |

```text
cost per successful task = total cost of all trials / number of successful trials
```

Also count steps, repeated calls, policy denials and escalations. They are often the first sign that behaviour changed while the success rate has not.

### The evaluation harness

This is the machinery that turns cases into evidence. It should drive the same runtime as production, described in [harness design](../05-07-harness-architecture/README.md), with the outside world replaced.

```mermaid
flowchart TB
    DS["Case set (versioned)"]
    CFG["Config under test<br/>(model, prompt, tools, policy)"]
    RUN["Runner: n trials per case"]
    subgraph iso["Fresh environment per trial"]
        AG["Agent runtime"]
        ENV["Fake or sandboxed tools<br/>with resettable state"]
    end
    REC["Trial records<br/>(transcript, final state, usage)"]
    GR["Graders (versioned)"]
    AGG["Aggregate by metric and slice"]
    CMP{"Compare with baseline<br/>and apply gates"}
    DS --> RUN
    CFG --> RUN
    RUN --> AG
    AG <-->|"tool calls and results"| ENV
    AG --> REC
    ENV -->|"state snapshot"| REC
    REC --> GR
    GR --> AGG
    AGG --> CMP
    RUN -->|"infrastructure errors"| ERR["Separate error bucket, rerun"]
```

The core loop is small:

```python
for case in suite:
    for trial_index in range(n_trials):
        env = make_env(case.setup, seed=(case.id, trial_index))
        try:
            trace = run_agent(config, env, case.request, limits=case.limits)
        except InfrastructureError as exc:
            records.error(case, trial_index, exc)      # not a model failure
            continue
        records.save(case, trial_index, trace, env.snapshot(), config.digest())

for record in records.trials():
    for grader in graders:
        records.score(record.id, grader.name, grader.version, grader.grade(record))
```

Five properties matter more than features.

1. **Isolation.** Each trial gets its own state. A shared fake database lets one trial pass because an earlier one did the work.
2. **Grading is separate from execution.** When a grader is wrong, fix it and regrade stored trials without paying to run the agent again.
3. **Everything is versioned.** The digest covers model identifier, prompts, tool definitions, policy, harness code, grader versions and case set.
4. **Infrastructure errors are not task results.** Report them beside the score. Silently dropping them biases it, because long and hard cases fail more often.
5. **Faults are controllable.** The fake tools can return timeouts, partial writes or stale data on request.

Multi-turn tasks need a simulated user with a goal and facts it will reveal when asked. That user is another model and another source of error, so sample its transcripts.

### The environment contract and the trial record

Give every environment the same small interface, so that one runner can drive all of them.

```python
class Environment(Protocol):
    def reset(self, setup: dict, seed: tuple) -> None: ...
    def tools(self) -> list[Tool]: ...
    def inject(self, fault: Fault) -> None: ...
    def snapshot(self) -> dict: ...
```

The record of a trial should be enough to grade it, debug it and price it without rerunning anything: case id and version, configuration digest, trial index, every model request and response, every tool call with arguments, result and policy decision, the state before and after, token and time usage per step and the reason the run stopped. A run that ended because it hit a step limit is a different failure from one that declared success wrongly, and only the stop reason tells them apart.

Test the harness like any other code. A scripted **reference solution** must pass every case, which proves the case is solvable. A **do-nothing agent** must fail every case that requires action, and an agent that only claims success must fail too. Run these whenever cases, fakes or graders change. They cost almost nothing and expose many broken assertions before those assertions distort a release decision.

### Variance and decisions

One case can pass and fail on repeated runs. Run several trials and report a rate with an interval, per case and overall. Trials of one case are correlated, so ten trials of ten cases tell you much less than one trial each of a hundred.

Then write the decision rule in advance, for example: no constraint violations, no regression on cases tagged critical, success not lower than the baseline by more than a stated margin, and cost and latency inside budget. Comparison methods are covered in [regression gates](../02-05-regression-gates/README.md).

## Worked example

[SIMULATED] Assume 100 independent cases and 82 successes.

```text
standard error    = sqrt(0.82 x 0.18 / 100) = 0.038
95% interval      = 0.82 +/- 1.96 x 0.038 = about 0.75 to 0.89
cases for +/-0.03 = (1.96 / 0.03)^2 x 0.82 x 0.18 = about 630
```

A change from 82 to 85 on this set is well inside the noise.

[SIMULATED] Now compare two configurations in abstract cost units, where each failed task costs 2.0 units of human handling.

```text
                  A                     B
run cost          0.10                  0.16
success           0.70                  0.90
cost per success  0.10 / 0.70 = 0.14    0.16 / 0.90 = 0.18
with failures     0.10 + 0.30 x 2.0     0.16 + 0.10 x 2.0
  per task        = 0.70                = 0.36
```

B looks dearer on two lines and costs about half as much once failures have a price. State what a failure costs, or the comparison will favour the cheap option.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Fake tools | Speed, safety, repeatability | Fidelity, and the fake needs maintenance |
| Real sandboxed services | Realistic errors and data shapes | Slow, flaky, harder to reset |
| Outcome grading | Robust to different valid paths | Misses wasteful or risky paths |
| Trajectory grading | Catches bad process | Brittle if it demands one exact path |
| Many trials per case | Measures consistency | Cost, with less coverage for the same spend |
| More cases | Coverage and tighter estimates | Labelling and upkeep |

Grade outcomes first. Add trajectory checks only for things that are wrong whatever the result, such as acting before asking for required approval.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Scores rise, users see no change | Cases differ from real traffic | Case mix against production mix | Rebuild from real failures |
| Same config scores differently | Variance, or state leaking across trials | Per-case flip rate, environment reset | More trials, isolate state |
| Success with no work done | Grader trusts the final message | Assertions against state | Grade the world |
| Sudden overall drop | Harness or provider errors counted as failures | Error bucket and provider status | Classify and rerun errors |
| Better score, more incidents | Constraint averaged into objective | Violations reported separately | Make constraints hard gates |
| Fast in evaluation, slow live | No concurrency or cache realism | Load conditions of the test | Measure latency under load separately |

## Build it yourself

Build a fake order system with read, refund and cancel operations, twenty cases and a harness that follows the loop above.

1. Grade on final state and record cost and step counts.
2. Run each case several times and compute per-case pass rates.
3. Inject failures: skip the environment reset, add a tool timeout, write a grader that accepts the agent's claim and give one tool a partial write.
4. Change the prompt and compare against the stored baseline.

Measure how much each injected fault moves the headline number, which cases flip between runs and whether regrading stored trials reproduces the scores exactly.

## Check your understanding

1. **Why grade final state rather than the reply?** The reply can claim success that did not happen.
2. **Why report constraints separately?** An average can hide a single serious violation behind many small gains.
3. **What makes cost per successful task better than cost per request?** It charges failures and retries to the configuration that caused them.
4. **Why separate grading from execution?** Graders have bugs, and stored trials can be regraded cheaply.
5. **Why not drop trials that hit infrastructure errors?** They are unlikely to be random, so dropping them biases the result.
6. **What does a high score not tell you?** How the system behaves on inputs unlike any case in the set.

## Related topics

- [Evaluation sets built from requirements, failures, exploration and production traffic](../02-02-evaluation-datasets/README.md)
- [Code, model and human graders, and calibrating a judge against people](../02-03-evaluation-methods/README.md)
- [Regression gates for prompt, model, tool and retrieval changes](../02-05-regression-gates/README.md)
- [Reliability targets: completion, consistency and recovery rate](../09-03-agent-reliability-targets/README.md)
- [Separating retrieval failures from generation failures: recall, groundedness and citations](../03-10-retrieval-vs-generation-failures/README.md)

## Further reading

- Yao et al., "τ-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains", 2024.
