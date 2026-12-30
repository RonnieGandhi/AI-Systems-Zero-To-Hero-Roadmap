# Model routing and cascades with quality guards

> Study notes · Applied AI & Agent Engineering · Chapter 9: Operating in Production. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Sending every request to the largest model pays its price and latency for easy work. Sending everything to a small one fails quietly on the hard cases. A router is a classifier with its own error rate, and its two mistakes do not cost the same: an unnecessary escalation wastes money, while a wrong answer accepted from the cheap model reaches a user.

## Mental model

Choose the cheapest option that meets the requirement at acceptable risk, in two stages. Hard constraints remove candidates: capability, context length, data residency, retention terms. Preferences then rank the survivors on quality, cost and latency. A router is only as good as the per-task evidence behind it.

## How it works

### Write down the requirement per task class

```yaml
# illustrative values, set your own
task: invoice_field_extraction
needs:
  structured_output: true
  tool_calling: false
  max_input_tokens: 12000
  data_class: restricted
  regions: [eu]
quality:
  metric: field_exact_match
  floor: 0.97
latency_p95_target_seconds: 4
error_impact: medium
```

Alongside it, keep a model catalogue that records each pinned version's capabilities, context window, configured prices, regions and latest evaluation scores per task class. A requirement with no evaluation metric cannot be routed against, only guessed at.

### Routing strategies

- **Static by task or step.** A classification step always uses a small model and planning always uses a large one. It is predictable and covers more cases than teams expect.
- **Rules on features.** Input length, language, presence of code or customer tier. Transparent and easy to override.
- **Learned router.** A small model or an embedding classifier predicts difficulty before any answer exists. It costs one cheap call but needs labelled outcomes and drifts.
- **Cascade.** Try the cheap model, check the answer, escalate if the check fails.

A cascade stands or falls on its verifier. Good verifiers are external to the model: schema validation, unit tests, arithmetic cross-checks, or checking claims against the supplied source. A model's statement that it is confident is weak evidence on its own.

```python
def run_route(task, route):
    for model in route.candidates:              # cheapest first
        result = call(model, task, timeout=route.timeout_for(model))
        verdict = route.verify(task, result)
        log_route(task, model, verdict)
        if verdict.passed:
            return result
    return route.on_exhausted(task)             # human review or explicit failure
```

### Evidence before rules

For each task class, build an [evaluation set](../02-02-evaluation-datasets/README.md), run every candidate on it and keep the cheapest one above the quality floor. Slice the results by difficulty and language, because an average can hide a slice that the small model handles badly. [Small language models](../01-06-model-selection-per-task/README.md) covers when a task-specific model is worth building.

### Routing inside an agent loop

Switching models between steps of one run has costs that single-request routing does not. The new model starts with a [cold prompt cache](../06-01-context-assembly/README.md), follows different tool-calling habits and inherits history written in another model's style. Prefer to choose per run, or per subtask with a fresh context, for example by handing a narrow search to a [subagent](../07-04-concurrent-branches/README.md) on a smaller model.

```mermaid
flowchart TB
    Q["Task and requirements"] --> H{"Which models satisfy<br/>the hard constraints?"}
    H -->|"none"| X["Fail with a reason"]
    H -->|"some"| R{"Router"}
    R -->|"easy"| S["Small model"]
    R -->|"hard or high impact"| L["Large model"]
    S --> V{"Verifier passes?"}
    V -->|"no, escalate"| L
    V -->|"yes"| O["Result"]
    L --> W{"Verifier passes?"}
    W -->|"yes"| O
    W -->|"no"| Y["Human review or<br/>explicit failure"]
    O --> G["Route log with outcome"]
    G --> M["Random holdout replayed<br/>on the large model"]
    M --> E["Update thresholds and evaluation set"]
```

### Keeping the router honest

Log the features, the choice, the reason, the verdict and the eventual outcome. Replay a random sample of cheaply routed requests on the strong model, without side effects, to estimate what routing loses. Re-run the evaluation whenever any model version changes. Keep a switch that sends everything to a known good model. Cap escalations per tenant, since inputs crafted to fail the verifier can run up your bill.

## Worked example

### Cascade economics

[SIMULATED] Assume a small model call costs 1 unit, verification 0.2 and a large call 12, and that 25% of requests escalate. Assume accepted small-model answers are right 93% of the time and large-model answers 97%. To keep the sums short, large-model answers skip the verifier here.

```text
expected cost      : 1 + 0.2 + 0.25 x 12            = 4.2 units   (always large: 12)
break-even         : 1.2 + p x 12 = 12   gives p    = 0.90
expected accuracy  : 0.75 x 0.93 + 0.25 x 0.97      = 94%         (always large: 97%)

if an error costs 200 units : routed 4.2 + 0.06 x 200 = 16.2    large 12 + 0.03 x 200 = 18
if an error costs 500 units : routed 4.2 + 0.06 x 500 = 34.2    large 12 + 0.03 x 500 = 27
```

The same router is the right choice in one product and the wrong one in another. The model bill alone cannot tell you which.

### Latency

[SIMULATED] Assume 1 second for the small model, 0.3 seconds to verify and 4 seconds for the large model. The average is `1.3 + 0.25 x 4 = 2.3` seconds, which beats 4. Every escalated request, however, waits 5.3 seconds, so the tail gets worse.

## Trade-offs

| Strategy | You gain | You pay |
|---|---|---|
| Always large | Simplest system and a quality ceiling to compare against | Highest price and latency |
| Static by task or step | Predictability | Savings left on easy inputs of a hard task |
| Feature rules | Transparency | Brittle as traffic changes |
| Learned router | One cheap decision per request | Training data, opacity and drift |
| Cascade | Adapts to each input | Extra latency on escalation and a verifier to maintain |

Start static. Add a cascade where a real verifier exists. Add a learned router only when you have enough labelled outcomes to evaluate the router itself.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Escalation share creeps up | Traffic shift or model update | Escalations by input slice | Re-evaluate and retune thresholds |
| Complaints from one segment | Router sends it to the small model | Success rate by slice | Force the route for that slice |
| Verifier passes wrong answers | It checks format, not content | False accepts in the holdout | Add content checks against sources or tests |
| Data leaves a permitted region | A fallback path skipped the filter | Route logs by data class | Apply hard constraints in code on every path |
| Tone or behaviour changes mid-conversation | Per-turn routing | Model used per turn | Keep the choice sticky per run |
| One user drives a cost spike | Inputs that always escalate | Escalations per tenant | Per-tenant budgets |

## Build it yourself

Implement a static table, then a cascade with a checkable task such as extracting fields that must sum to a total.

1. Label a test set with the correct answers.
2. Inject a distribution shift: longer and messier inputs halfway through the run.
3. Weaken the verifier to a schema check only and compare.

Measure the escalation share, the false accept rate and the cost per correct answer before and after each change.

## Check your understanding

1. **Why apply hard constraints before ranking?** A model that violates residency or cannot call tools is not an option at any price.
2. **When is a cascade better than a learned router?** When a cheap, reliable verifier exists and difficulty is hard to predict up front.
3. **Why keep a holdout?** Without it you never observe what the stronger model would have done.
4. **Why is self-reported confidence weak?** It shares the blind spots of the answer it is rating.
5. **What does switching models mid-run cost?** A cold cache and inconsistent behaviour over shared history.
6. **When does always using the large model win?** When the cost of the extra errors exceeds the saving on calls.

## Related topics

- [Choosing a model per task: small models, reasoning models and capability floors](../01-06-model-selection-per-task/README.md)
- [Latency and unit economics measured per successful task](../09-08-latency-and-cost/README.md)
- [Admission control, rate limits and provider fallback](../09-05-rate-limiting-fallbacks/README.md)
- [Task success as checkable outcomes with quality, latency and cost budgets](../02-01-evaluation-design/README.md)
- [Request routing, model selection and workload-aware dispatch](../../ai-infrastructure-and-llm-systems/05-04-request-routing/README.md)

## Further reading

- Chen, Zaharia and Zou, "FrugalGPT: How to Use Large Language Models While Reducing Cost and Improving Performance", 2023.
- Ong et al., "RouteLLM: Learning to Route LLMs with Preference Data", 2024.
