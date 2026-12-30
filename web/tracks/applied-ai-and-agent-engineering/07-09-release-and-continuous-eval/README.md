# Release management, experimentation and continuous evaluation

> Study notes · Applied AI & Agent Engineering · Chapter 7: Production AI Systems. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A prompt edit that fixes one complaint can break five other behaviours, and a floating model alias can change behaviour without a single commit in your repository. If you cannot say which model, prompts, tools and retrieval settings produced an answer, you can neither reproduce a regression nor roll it back.

## Mental model

The unit of release is a bundle, not a prompt. Behaviour is a function of the bundle, the input and the environment, so you version the first, sample the second and monitor the third. A bundle moves through gates of increasing exposure and keeps being evaluated after it reaches everyone.

## How it works

### The release manifest

```yaml
release: support-agent-12.3
model: {id: "provider-model-pinned-version", temperature: 0.2, max_output_tokens: 1200}
prompts: {system: "triage@14", compaction: "compact@5"}
tools: {catalogue_digest: "sha256:4be1", policy: "support-policy@9"}
retrieval: {index: "kb-snapshot-41", reranker: "rr@3", top_k: 8}
routing: "routes@6"
code: "git:9f2c1e7"
evaluation:
  suites: ["regression@31", "safety@12"]
  baseline: support-agent-12.2
```

Pin model versions where the provider allows it, and record the identifier returned with each response. Index builds and routing tables belong in the manifest too. Tool backends usually do not, so treat changes in their behaviour as environment drift that monitoring has to catch.

### Offline gates

Run the [regression](../06-07-regression-testing/README.md) and safety suites on baseline and candidate. Outputs vary between runs, so repeat each case and record a pass rate per case. Compare case by case: how many were fixed and how many newly broke. Report by slice, check cost and latency budgets, and let any safety failure block the release regardless of the average.

### Online exposure

- **Shadow.** The candidate receives copies of real inputs and users never see its output. Writes must be stubbed at the tool gateway, not by asking the model to behave. After the first stubbed write the trajectory diverges from reality, so shadowing is most faithful for single decisions.
- **Canary.** A small share of real traffic, assigned stickily by conversation or tenant.
- **A/B test.** Used when you need a causal estimate of an outcome, with the metric and sample size fixed in advance.

Long-running runs complicate all three. Pin each run to the bundle it started with, keep state schemas compatible across adjacent versions and drain old versions deliberately. A run that resumes after a deploy must not silently switch prompts halfway through.

```mermaid
flowchart TB
    C["Candidate bundle"] --> O{"Offline gates:<br/>quality, safety, cost"}
    O -->|"fail"| X["Reject"]
    O -->|"pass"| S["Shadow (writes stubbed)"]
    S -->|"fail"| X
    S -->|"pass"| K["Canary (sticky, small share)"]
    K --> G{"Guardrail metrics healthy?"}
    G -->|"no"| B["Point back to baseline"]
    G -->|"yes"| R["Ramp to all traffic"]
    R --> E["Continuous evaluation<br/>on sampled traces"]
    E -->|"new failure type"| D["Add to evaluation set"]
    D --> O
```

Rollback means moving a pointer to the previous bundle. Runs already pinned to the bad bundle keep using it, so decide whether to stop or migrate them. Rollback also does not undo side effects already executed, memory written by the new version, cached responses or state written in a new schema. Namespacing [caches](../07-02-caching-strategies/README.md) and memory entries by release makes the cleanup possible.

### Decide the rules before the results

Write the promotion rule down before looking at numbers. A workable set is one primary metric (usually verified task success), a few guardrails that must not get worse (safety violations, policy denials, cost per successful task, escalations to people, latency at a high percentile) and a named owner for mixed results. Without it, every release with one good number and one bad number gets argued into production.

Tool changes are releases too. A run that started yesterday may hold an old tool schema in its context and call it after the new version is deployed. Keep changes additive, accept the old shape for as long as old runs can live and remove it only when none remain.

### Continuous evaluation

Run cheap deterministic checks on every production run, model-based judges on a sample and human review on disagreements and high-impact cases. Recalibrate judges against human labels on a schedule, as covered in [evaluation methods](../06-03-evaluation-methods/README.md). Also run a small fixed set against the live bundle daily, which detects changes you did not release. Redact production failures and add them to the [evaluation dataset](../06-02-evaluation-datasets/README.md).

Keep experiment hygiene. Stopping as soon as a number looks good inflates false positives unless you use a sequential test. Randomise by conversation or tenant, because calls within one conversation are not independent.

## Worked example

### A net gain that hides regressions

[SIMULATED] Assume 300 cases run on both versions. The baseline passes 270 and the candidate 276. Behind the gain of 6, the candidate fixed 24 cases and broke 18.

```text
McNemar statistic (continuity corrected)
  = (|24 - 18| - 1)^2 / (24 + 18)
  = 25 / 42
  = 0.60        the 5% critical value is 3.84
```

There is no convincing evidence here of an improvement, and there are 18 newly broken cases that someone should read before shipping.

### How long a canary needs

[SIMULATED] Assume success is normally 90%, you want 80% power to detect a fall to 87% at 5% two-sided significance, runs are independent and the control arm is so much larger than the canary that its noise can be ignored. This uses the normal approximation with unpooled variance.

```text
n = (1.96 + 0.84)^2 x 0.87 x 0.13 / 0.03^2 = about 1,000 canary runs

at 10,000 runs a day:   2% canary = 200 runs a day   about 5 days
                       10% canary = 1,000 a day      about 1 day
```

Delayed outcome labels and repeated runs from the same users both lengthen this. Rare, severe failures are unlikely to show up in canary statistics, which is why the safety suite runs offline.

## Trade-offs

| Method | You gain | You pay |
|---|---|---|
| Offline suites | Cheap, repeatable and safe | Only covers what you thought to include |
| Shadow | Real inputs with no user impact | Extra model spend, low fidelity for multi-step writes |
| Canary | Real outcomes with bounded harm | Little power for small or rare effects |
| A/B test | Causal estimate | Needs traffic, time and discipline |
| Separate flags per component | Isolates the effect of each change | Untested combinations multiply |

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Regression despite a passing suite | Suite no longer matches traffic | Production failures against suite coverage | Refresh from sampled traces |
| Shadow run caused real writes | A write path was not stubbed | Tool gateway mode for shadow identities | Enforce dry run at the gateway |
| Behaviour changed with no release | Moving alias, rebuilt index or tool change | Returned model ID, index version | Pin, and run the daily fixed set |
| Resumed runs act strangely after deploy | Bundle switched mid-run | Bundle ID on each step span | Pin runs, version state |
| Rollback does not fix it | Bad memory, cache or state persists | What the new version wrote | Namespace by release and clean up |
| Judge scores rise while users complain | Judge drift or bias | Agreement with human labels | Recalibrate, add outcome metrics |

## Build it yourself

Write a manifest and a script that runs a suite against baseline and candidate, then prints fixed and broken cases by slice.

1. Make a change that improves one slice and damages another, and check that the aggregate hides it.
2. Add a write tool and verify that shadow mode cannot reach it, even when the prompt asks.
3. Deploy while a long run is paused and confirm which bundle it resumes on.

## Check your understanding

1. **Why release a bundle and not just a prompt?** Behaviour depends on the whole combination, and rollback must restore all of it.
2. **Why compare case by case?** An aggregate can rise while important cases break.
3. **What should happen to in-flight runs at release time?** They stay on their starting bundle unless explicitly migrated.
4. **Why is shadow testing awkward for agents?** Stubbed writes change what happens next, so later steps are not realistic.
5. **What does rollback not undo?** Side effects, written memory, cached answers and new-format state.
6. **Why run a fixed set daily when nothing was released?** Providers, indexes and tools can change underneath you.

## Related topics

- [Regression testing across prompts, models and application versions](../06-07-regression-testing/README.md)
- [Reliable prompt design, iteration and version management](../01-05-prompt-design-versioning/README.md)
- [Prompt infrastructure: templates, registries, configuration and experimentation](../01-07-prompt-infrastructure/README.md)
- [Self-adapting agents: boundaries, feedback and controlled updates](../07-07-self-adapting-agents/README.md)
- [Model rollout, rollback and compatibility management](../../ai-infrastructure-and-llm-systems/05-08-rollout-and-rollback/README.md)

## Further reading

- Kohavi, Tang and Xu, "Trustworthy Online Controlled Experiments: A Practical Guide to A/B Testing", Cambridge University Press, 2020.
