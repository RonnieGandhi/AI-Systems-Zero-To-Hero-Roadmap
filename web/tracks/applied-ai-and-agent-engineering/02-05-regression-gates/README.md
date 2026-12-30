# Regression gates for prompt, model, tool and retrieval changes

> Study notes · Applied AI & Agent Engineering · Chapter 2: Measurement Before Change. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A model upgrade fixes a known complaint and the average score does not move. Inside that unchanged average, a dozen cases that used to pass now fail, including one that now deletes without asking, and a dozen others started passing. Language model systems regress case by case, and averages hide it.

## Mental model

Compare two complete configurations on the same cases, and look at each case's transition: still passing, still failing, fixed, broken or unstable. A release decision is about the broken ones.

The configuration is everything that can change behaviour. A test that pins only the prompt text explains very little when results move.

## How it works

### What can change

| Component | How it drifts | Pin by |
|---|---|---|
| Model | Provider updates behind a floating alias, new weights | Dated or immutable version where offered |
| Prompt and examples | Edits, template changes | Content hash |
| Tool definitions | Renamed field, new tool in the set | Definition hash |
| Retrieval | Index rebuild, new documents | Snapshot id |
| Harness and policy | Code and rule changes | Commit |
| Sampling settings | Temperature, output limits | Recorded values |
| Graders and cases | Rubric edits, new cases | Versions |

Store a digest of all of these with every run, as described for the [evaluation harness](../02-01-evaluation-design/README.md). Prompt release mechanics are covered in [release units](../01-05-prompt-release-units/README.md).

### Layers of tests

```mermaid
flowchart TB
    CH["Change: prompt, model,<br/>tool, policy or code"]
    U["Deterministic tests, no model<br/>(rendering, schemas, policy, transitions)"]
    RP["Replay tests<br/>(recorded model and tool output)"]
    EV["Paired evaluation<br/>(candidate and baseline, live model)"]
    G{"Gates: constraints,<br/>critical cases, margins"}
    REL["Staged release"]
    TRI["Read broken cases"]
    SCH["Scheduled run of the<br/>unchanged config"]
    CH --> U
    U --> RP
    RP --> EV
    EV --> G
    G -->|"pass"| REL
    G -->|"fail"| TRI
    TRI --> CH
    SCH -->|"drift detected"| TRI
```

Run the cheap layers on every commit. Run the live evaluation when behaviour can change, with a small smoke subset first.

| Change | Minimum run |
|---|---|
| Parser, state or policy code | Deterministic and replay tests |
| One tool description or schema | Cases tagged for that tool and its neighbours |
| System prompt or examples | Full paired evaluation |
| Model or sampling settings | Full paired evaluation plus latency and cost checks |
| Retrieval index or corpus | Retrieval metrics, then grounded answer cases |
| Grader or case set | Reference and do-nothing runs, then regrade the baseline |

Selecting by tag saves money but assumes that effects stay local, which is often false for prompts and models. Keep a full run on a schedule.

**Replay tests** feed recorded model responses through the current code. They catch parser, state and policy regressions quickly and deterministically. They cannot judge a new prompt or model, because the recorded output was produced by the old one. For a live model with recorded tool results, a new path may ask for a call that was never recorded. Use a stateful fake that answers any valid call from its own state, fail the case loudly when it cannot and never invent a result.

### Reading a paired comparison

Run baseline and candidate on identical cases and environments, close together in time, with several trials each.

```python
def transitions(base, cand, delta=0.4):
    out = {}
    for case_id, base_runs in base.items():
        p0 = sum(base_runs) / len(base_runs)
        p1 = sum(cand[case_id]) / len(cand[case_id])
        change = round(p1 - p0, 9)      # 3/5 - 1/5 is a hair under 0.4 in floating point
        if change <= -delta:
            out[case_id] = "broken"
        elif change >= delta:
            out[case_id] = "fixed"
        else:
            out[case_id] = "similar"
    return out
```

The threshold is a judgement that depends on the trial count. With five trials, a change of one pass is noise for most cases.

To ask whether the overall difference is real, use a paired method. For one pass or fail result per case, McNemar's test looks only at the discordant pairs. For rates or scores, bootstrap over cases: resample case ids, keep each case's trials together and compute the difference each time. Neither test tells you which failures matter.

### Measure the noise first

Run the baseline against itself. The number of cases that flip in this A/A comparison is a rough noise floor. A candidate that flips no more cases than that has not shown an effect, and more trials are needed to find one.

Handle unstable cases openly. Retrying until green converts a failure rate into a pass. Either require a number of passes out of a fixed number of trials, or move the case to a watched list with an owner and a date. Treat an unstable critical case as a product problem until shown otherwise.

### Gates

Set them before the run. For example: zero constraint violations, no broken case tagged critical, overall success not worse than baseline by more than the margin and cost and latency within budget. A human reads every broken case even when gates pass. Production exposure then continues through [staged release](../09-09-release-and-continuous-eval/README.md).

## Worked example

[SIMULATED] Assume 200 cases with one trial each.

```text
                     candidate pass   candidate fail
baseline pass             148              12      = 160
baseline fail              16              24      =  40
                        = 164            =  36

headline change      = 82% - 80% = +2 points
discordant pairs     b = 12, c = 16
McNemar statistic    = (b - c)^2 / (b + c) = 16 / 28 = 0.57
```

The 0.05 threshold for this statistic is 3.84, so the headline gain is not distinguishable from noise. Twelve cases still broke, and they need reading.

[SIMULATED] Now assume nothing changed at all and every case passes independently with probability 0.9.

```text
P(a case flips between two single trials) = 2 x 0.9 x 0.1 = 0.18
expected flips in 200 cases               = 36
```

Thirty-six transitions can appear with identical configurations. Real suites mix stable and unstable cases, which is why the A/A run is worth its cost.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Replay tests | Fast, free of model variance | Blind to model and prompt behaviour |
| Live evaluation | Real behaviour | Cost, time and noise |
| More trials | Stable per-case verdicts | Fewer cases for the same budget |
| Strict gates | Fewer escapes | Blocked releases on noise |
| Floating model alias | Automatic updates | Unannounced behaviour change |
| Pinned version | Reproducibility | Forced migration when retired |

Pin versions, and treat a model migration as a release with its own evaluation instead of a configuration edit.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Behaviour changed with no deploy | Floating alias or index update | Scheduled unchanged runs, recorded versions | Pin, alert on drift |
| Cannot explain a regression | Several components changed together | Digest diff between runs | Change one at a time, bisect |
| Gate fails randomly | Single trials near the threshold | A/A flip rate | More trials on critical cases |
| All green, users complain | Suite stale or too easy | Recent incidents against cases | Add failures as cases |
| Scores jump after grader edit | Grader changed with candidate | Grader version per run | Regrade the baseline with the same grader |
| Replay passes, live fails | Recordings hide new behaviour | Age and source of recordings | Refresh and add live smoke tests |

## Build it yourself

Take the harness from the [task success note](../02-01-evaluation-design/README.md) and add a comparison command that prints the transition table.

1. Run an A/A comparison and record the flip count.
2. Change one thing at a time: a prompt sentence, a tool description, the model.
3. Inject failures: swap the model behind an alias in your own adapter, make one case unstable, edit a grader between runs and remove a recorded tool result that replay needs.
4. Write gates and run them in CI.

Measure whether each injected fault is detected, which layer detects it and how often an unchanged configuration is blocked.

## Check your understanding

1. **Why compare case by case?** Fixes and breakages cancel in an average.
2. **What can replay tests not tell you?** How a new model or prompt behaves.
3. **What does an A/A run establish?** How much change appears with no change at all.
4. **Why is retry until pass harmful?** It hides a real failure rate from the people deciding to release.
5. **Why regrade the baseline when a grader changes?** Otherwise the difference mixes system behaviour with measurement.
6. **What does a statistically insignificant result not excuse?** Leaving a broken critical case unread.

## Related topics

- [Task success as checkable outcomes with quality, latency and cost budgets](../02-01-evaluation-design/README.md)
- [Evaluation sets built from requirements, failures, exploration and production traffic](../02-02-evaluation-datasets/README.md)
- [Prompts, parameters and schemas as one versioned release unit](../01-05-prompt-release-units/README.md)
- [Shipping changes: shadow runs, canaries, online evaluation and model migrations](../09-09-release-and-continuous-eval/README.md)
- [Model rollout, rollback and compatibility management](../../ai-infrastructure-and-llm-systems/05-08-rollout-and-rollback/README.md)

## Further reading

- Dietterich, "Approximate Statistical Tests for Comparing Supervised Classification Learning Algorithms", Neural Computation, 1998.
- Efron and Tibshirani, "An Introduction to the Bootstrap", 1993.
