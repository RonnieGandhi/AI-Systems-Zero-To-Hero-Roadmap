# Reliable prompt design, iteration and version management

> Study notes · Applied AI & Agent Engineering · Chapter 1: LLM Foundations & Prompt Engineering. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Someone edits one sentence of a system prompt on a Friday to fix a tone complaint. On Monday refund answers have changed, and nobody can say which wording, model or tool description was live when a given customer was told something wrong. A prompt change is a behaviour change to production software whose effects are statistical, so it needs identity, evidence and a way back.

## Mental model

What you release is never just the prompt text. Behaviour is a function of the template, the model version, sampling settings, tool schemas, output schema, example pool and retrieval configuration. Call that set a **bundle**. If any part can change without the bundle changing identity, you cannot reproduce or roll back behaviour.

The second idea is that improvement is only visible against a fixed set of cases, run more than once, compared pair by pair.

## How it works

### Design from the task, not from the prompt

Write down the inputs, the possible outputs, the decisions the model must make, what it must never do and what a wrong answer costs. Then write evaluation cases, especially the awkward ones: empty input, mixed intents, a question you cannot answer and a hostile message. The prompt is your first attempt at passing them.

### The iteration loop

1. Read failing outputs in full, together with the exact requests.
2. Name one hypothesis, for example "the two tone rules conflict".
3. Change one thing.
4. Run the whole suite, not only the case you were fixing.
5. Record what changed, why and what the results showed.

Changing five things at once may produce a better score and leaves you unable to say which change helped or which one caused the new failure. Keep a part of the evaluation set that you do not inspect while iterating, or the prompt slowly fits your cases.

### Version identity

Give each bundle an immutable identifier derived from its content, so that two environments can state exactly whether they run the same thing.

```python
import hashlib
import json

def bundle_id(bundle: dict) -> str:
    canonical = json.dumps(bundle, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode()).hexdigest()[:12]

release = bundle_id({
    "template": TEMPLATE_TEXT,
    "model": "provider-model-2026-01-15",   # pinned, not a moving alias
    "params": {"temperature": 0.2, "max_tokens": 800},
    "tools": TOOL_SCHEMAS,
    "output_schema": OUTPUT_SCHEMA,
    "examples": EXAMPLE_IDS,     # each id must name content that never changes
    "retrieval": {"index": "policies-v7", "top_k": 6},
})
```

The model name above is a placeholder. Human-friendly names such as `production` should be pointers to these identifiers. Log the identifier on every request.

### Gates that survive randomness

A single run per case makes a gate flaky: a change passes or fails on luck and people learn to rerun until it is green. Run each case several times and set the rule per slice. For safety and money cases require every run to pass. For quality cases require a pass rate, and report cases that flip between runs as their own list, because a case that is right half the time is a finding about the prompt.

Where a model judge scores outputs, keep the judge and its prompt fixed while comparing bundles. Otherwise a difference may come from the grader.

### Model changes are releases

A new model version is a new bundle, even with identical text. Defaults for length, format and caution move, and instructions added to work around the old model's habits can now cause over-correction. Rerun the suite, then remove workarounds one at a time. Track provider retirement dates for every pinned model so that migration is planned work with an evaluation window, not an emergency.

### Release, pin and roll back

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> Evaluated : suite run on bundle id
    Evaluated --> Draft : gate failed
    Evaluated --> Canary : gate passed and reviewed
    Canary --> Active : live metrics within limits
    Canary --> RolledBack : guardrail breached
    Active --> RolledBack : incident
    RolledBack --> Draft : add failing case and fix
    Active --> Retired : replaced
    Retired --> [*]
```

A gate should have two parts: hard requirements that every case in a critical slice passes, and soft thresholds on overall quality, cost and latency. Rolling back means moving the pointer, which must not require a code deploy. Pin long-running conversations and agent runs to the bundle they started with, unless the old one is the hazard, because switching instructions midway can leave state the new prompt misreads.

## Worked example

Two bundles run on the same 300 cases, so compare them case by case. Only the cases where they disagree carry information, which is what McNemar's test uses.

[SIMULATED]

```text
b = passed with old, failed with new =  8
c = failed with old, passed with new = 22

net change     = (22 - 8) / 300 = +4.7 points
chi-square     = (b - c)^2 / (b + c) = 196 / 30 = 6.53   (above 3.84, the 5% line)

same suite, smaller change: b = 4, c = 10
chi-square     = 36 / 14 = 2.57                          (not distinguishable)
```

A passing statistic is not permission to ship. Read the 8 regressions. If three of them are in the refund slice, the average improvement is irrelevant. Use the exact binomial form of the test when b + c is small, and remember that repeated runs of one case are not independent cases.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Prompts in the application repository | Review, history and deploys together | Every wording change needs a release |
| Prompts in a registry service | Fast changes and rollback without deploy | Another dependency and a second change process |
| Pinned model version | Reproducibility | Planned migration work when it is retired |
| Moving model alias | Automatic improvements | Unannounced behaviour changes |
| Large evaluation suite | Catches more regressions | Time and tokens per change |
| Automatic promotion on metrics | Speed | Gaps in the metrics become gaps in safety |

Small teams do well with prompts in the repository and a CI gate. Move to a registry when non-engineers edit prompts or when changes must ship independently of code, and keep the same gate.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Fixed one case, broke three others | Only the target case was rerun | Full suite results per case | Gate on paired comparison |
| Cannot reproduce a reported answer | Version parts not recorded | Trace fields for bundle and model | Log the bundle id and rendered request |
| Behaviour changed with the same version | A component sits outside the bundle | Tool schemas, index, model alias | Include it in the hash |
| Rollback did not restore behaviour | Index or tool changed separately | Deploy timeline of each part | Version dependencies or keep them compatible |
| Offline score up, users unhappy | Suite unrepresentative or overfitted | Production samples against suite slices | Add real failure cases, keep a held-out set |
| Prompt is a pile of special cases | Every incident added a sentence | Rules that no case exercises | Delete and verify with the suite |

## Build it yourself

Put two bundles in a small repository and write a runner that records bundle id, case id, run number and pass or fail.

1. Run each case several times and report per-case pass rates.
2. Compare two bundles pairwise and list every regression.
3. Inject a failure: change a tool description that you deliberately left out of the hash. Observe that results move while the version id does not, then fix the hash.
4. Practise a rollback by moving the pointer and confirm that new requests log the old id.

## Check your understanding

1. **Why hash the whole bundle?** Behaviour depends on all parts, so identity must change when any of them does.
2. **Why change one thing at a time?** So that a result can be attributed to a cause.
3. **What does McNemar's test look at?** Only the cases where the two versions disagree.
4. **Why is an average score insufficient for a release?** It can hide a regression in a small but critical slice.
5. **When should an in-flight run switch versions?** Only when continuing on the old one is unsafe, and then with explicit handling of its state.
6. **What goes into a changelog entry?** The hypothesis, the change and the evidence, not only the diff.

## Related topics

- [Prompt infrastructure: templates, registries, configuration and experimentation](../01-07-prompt-infrastructure/README.md)
- [Prompt failure modes: ambiguity, injection, omissions and format drift](../01-04-prompt-failure-modes/README.md)
- [Building representative evaluation datasets and test suites](../06-02-evaluation-datasets/README.md)
- [Regression testing across prompts, models and application versions](../06-07-regression-testing/README.md)
- [Release management, experimentation and continuous evaluation](../07-09-release-and-continuous-eval/README.md)

## Further reading

- McNemar, "Note on the sampling error of the difference between correlated proportions or percentages", Psychometrika, 1947.
