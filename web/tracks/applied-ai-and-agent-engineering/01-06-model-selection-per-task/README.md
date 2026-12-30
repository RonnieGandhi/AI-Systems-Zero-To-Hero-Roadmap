# Choosing a model per task: small models, reasoning models and capability floors

> Study notes · Applied AI & Agent Engineering · Chapter 1: The Model Contract. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Sending every step of an application to the largest available model pays for capability that a yes or no intent check never uses, and adds its latency to every request. Swapping in a small model on the strength of a few spot checks has the opposite problem: the average looks fine while one language or one rare intent quietly breaks. Model choice needs evidence per task and a plan for the cases the cheaper model cannot handle.

## Mental model

Choose a model per task, not per product. The capability floor is the quality bar on every important slice. The right model is the cheapest option that clears that floor with some margin, within the latency budget and data constraints. Whatever it cannot do reliably is detected and sent elsewhere.

"Small" is relative. It means a model with far fewer parameters than the largest available, cheaper to serve and often able to run on one modest accelerator or on a device.

## How it works

### Where small models tend to fit

They are strongest on narrow, well specified tasks with checkable outputs: classification, extraction into a schema, query rewriting, routing, reranking and short summaries. They are more often weak at long multi-step reasoning, broad factual recall, prompts with many interacting constraints, less common languages and reliable multi-tool use. These are tendencies to test, not rules.

### Consider models that do not generate

For classification, similarity and ranking, a compact encoder with a classification head, an embedding model or a cross-encoder is often a better fit than any generative model. These return scores or vectors instead of text, so there is nothing to parse, and scores can be calibrated on held out data. A classification head needs labelled examples and a training step, and it cannot handle a new class without retraining. Embedding models and cross-encoders can often be used off the shelf, although setting their thresholds still needs labels. A common path is to launch with a generative model, collect and review its decisions, then train the narrow model once the label set has stopped changing.

Latency also depends on more than model size. Output length, queueing, network distance and cold starts can dominate a small model's response time, so measure the whole call.

### A selection procedure

1. Write the task contract: inputs, outputs, quality bar per slice, latency and volume.
2. Build an evaluation set that includes rare and adversarial cases.
3. Run a strong model first. It shows what is achievable and exposes ambiguous labels.
4. Run candidates, adapting the prompt to each. A prompt tuned for one model often transfers poorly.
5. Measure latency and cost at realistic concurrency, not from single requests.
6. Choose, define the fallback and rerun the comparison whenever a model or the input mix changes.

Include reasoning models where a task needs several steps. They spend extra output tokens working through a problem before answering, which adds latency and cost that lookups and simple classification rarely repay. Compare each effort level as a separate candidate, and leave room for reasoning tokens in the [output cap](../01-02-tokens-and-output-budgets/README.md).

### Closing a quality gap

Try the cheap levers first: clearer instructions, a few boundary examples and [constrained output](../01-04-typed-outputs/README.md), which removes format errors from completed outputs for supported schemas. Then consider adaptation. Distillation trains a small model on the outputs of a larger one (Hinton et al.), and [LoRA-style fine-tuning](../../ai-infrastructure-and-llm-systems/08-05-lora-qlora-peft/README.md) adapts a base model with a small number of trainable parameters. Both create an artefact you must evaluate, version and retrain. Check provider terms before training on another model's outputs.

If you deploy a [quantised](../../ai-infrastructure-and-llm-systems/01-05-numerical-formats-quantisation/README.md) model, evaluate that artefact, not the full precision one.

### Cascades and escalation

Run the small model, decide whether to trust the result and escalate if not. The decision signal is the hard part.

```mermaid
flowchart LR
    Q["Request"] --> S["Small model<br/>constrained output"]
    S --> V{"Valid and passes<br/>task checks?"}
    V -->|"no"| L["Large model"]
    V -->|"yes"| C{"Confidence signal<br/>above threshold?"}
    C -->|"no"| L
    C -->|"yes"| A["Accept"]
    L --> V2{"Passes checks?"}
    V2 -->|"yes"| A
    V2 -->|"no"| H["Human or safe default"]
    A -.->|"sample for audit"| E["Offline evaluation"]
```

Possible signals are validator failures, the model choosing an explicit "unsure" label, disagreement between samples, a separate verifier or token log probabilities. None is calibrated by default, so set thresholds from labelled data. Keep auditing a sample of **accepted** outputs, because escalation metrics cannot see confident mistakes.

## Worked example

[SIMULATED] Assume a small call costs 1 cost unit, a large call 20 units and 15% of requests escalate.

```text
expected cost per request = 1 + 0.15 x 20 = 4 units   (against 20 for large only)

overall accuracy = 0.85 x accuracy of accepted small answers
                 + 0.15 x accuracy of the large model on escalations

good signal:  0.85 x 0.96 + 0.15 x 0.95 = 0.96
poor signal:  0.85 x 0.88 + 0.15 x 0.95 = 0.89
```

Same models, same cost, very different product. Escalated requests also pay both latencies.

[SIMULATED] Self-hosting instead of paying per token. Assume an accelerator at 100 cost units per hour, sustained output of 1,000 tokens per second at acceptable latency and a hosted price of 40 units per million output tokens. Input tokens are ignored on both sides to keep the sum short.

```text
capacity per hour  = 1,000 x 3,600 = 3.6 million tokens
break-even volume  = 100 / 40      = 2.5 million tokens per hour
break-even load    = 2.5 / 3.6     = about 70% of capacity, every hour
```

Idle hours count against you, and redundancy for failures raises the break-even further.

## Trade-offs

| Option | You gain | You pay |
|---|---|---|
| Large hosted model | Highest headroom, no operations | Cost and latency on easy tasks |
| Small hosted model | Lower cost and latency | Narrower reliability, needs evaluation |
| Self-hosted small model | Data control, stable version | Capacity, upgrades, on-call |
| Fine-tuned small model | Task quality at small size | Data pipeline, retraining, drift |
| Cascade | Cost close to small for easy traffic | Two models, a threshold to maintain |

Start with a hosted model and an evaluation set. Move down in size per task when the evidence supports it, and self-host when volume, data rules or control justify the operational work.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Complaints from one user group | Average hid a weak slice | Accuracy by language and intent | Gate per slice and route that slice elsewhere |
| Escalation rate climbs | Input mix drifted | Rate by intent over time | Refresh examples or retrain |
| Low escalation but wrong answers | Uncalibrated confidence | Audit of accepted outputs | Recalibrate threshold, add verification |
| New model worse with same prompt | Prompt tuned for another model | Failure types by model | Adapt prompt per model in the bundle |
| Offline pass, production fail after quantising | Different artefact evaluated | Exact weights and settings used | Evaluate what you ship |
| Self-hosting costs more than the API | Low utilisation | Tokens served per paid hour | Consolidate, scale down or return to hosted |

## Build it yourself

Build a two-tier cascade for a synthetic intent classification task, using real models or stubs with controllable accuracy.

1. Record accuracy per intent, escalation rate and cost units per request.
2. Sweep the confidence threshold and plot accuracy against cost.
3. Inject drift: introduce a new intent the small model has never been told about. See whether it escalates or confidently mislabels.
4. Add an audit sample of accepted answers and check how quickly it reveals the problem.

## Check your understanding

1. **Why choose per task instead of per application?** Tasks differ in difficulty, risk and latency budget, so one model is either wasteful or inadequate somewhere.
2. **Why run a strong model first?** It establishes what is achievable and separates hard tasks from badly specified ones.
3. **What limits a cascade?** The quality of the signal that decides when to escalate.
4. **Why audit accepted outputs?** Confident errors never reach the escalation path, so only sampling finds them.
5. **When does self-hosting pay off?** When steady volume keeps utilisation above break-even, or data control requires it.
6. **Why evaluate the deployed artefact?** Fine-tuning, quantisation and engine settings can each change behaviour.

## Related topics

- [Model routing and cascades with quality guards](../09-06-model-routing/README.md)
- [Latency and unit economics measured per successful task](../09-08-latency-and-cost/README.md)
- [Numerical formats and quantisation](../../ai-infrastructure-and-llm-systems/01-05-numerical-formats-quantisation/README.md)
- [LoRA, QLoRA and parameter-efficient fine-tuning](../../ai-infrastructure-and-llm-systems/08-05-lora-qlora-peft/README.md)
- [Evaluation sets built from requirements, failures, exploration and production traffic](../02-02-evaluation-datasets/README.md)

## Further reading

- Hinton, Vinyals and Dean, "Distilling the Knowledge in a Neural Network", 2015.
- Chen, Zaharia and Zou, "FrugalGPT: How to Use Large Language Models While Reducing Cost and Improving Performance", 2023.
