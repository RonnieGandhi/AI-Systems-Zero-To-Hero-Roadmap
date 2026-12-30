# Prompt construction, few-shot examples and reasoning strategies

> Study notes · Applied AI & Agent Engineering · Chapter 1: LLM Foundations & Prompt Engineering. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A ticket classifier scores well on the examples its author wrote and then misroutes real messages, because every "billing" example happened to be long and the model learned that long means billing. A prompt teaches rules you did not intend as readily as the ones you did. Constructing one well means controlling what the model can infer from it.

## Mental model

A prompt is a specification plus evidence, written as one document that the model continues. Instructions describe the behaviour, examples demonstrate it and context supplies the facts. When the description and the demonstration disagree, the demonstration often wins, so examples must be reviewed as carefully as rules.

Everything in the prompt is a signal: wording, order, formatting and the length of example answers. Anything constant across your examples looks like a requirement.

## How it works

### Parts of a prompt

Most production prompts have the same parts, and naming them makes changes reviewable:

```text
1. role and goal        what system this is and what a good result is
2. rules                constraints, edge cases, what to do when unsure
3. reference material   documents, schemas, policies (delimited)
4. examples             input and output pairs (delimited)
5. current input        the thing to act on (delimited)
6. output contract      format, fields, allowed values
```

Delimit anything that is data. Tags such as `<ticket>` or fenced blocks make it clearer where instructions stop and input begins, which improves behaviour but does not enforce anything. Put stable parts first and the variable input near the end. That ordering lets an inference engine reuse work on the shared beginning, which the notes on [prefix caching](../../ai-infrastructure-and-llm-systems/03-06-prefix-caching/README.md) explain.

Write rules as behaviour with a reason: "Answer only from the policy text, because customers act on these answers" generalises better than "NEVER GUESS". Say what to do in the ambiguous case. A model with no permitted way to say "not enough information" will produce an answer anyway.

### Few-shot examples

Examples teach the output format, the label set, the tone and, most usefully, where boundaries lie. Few-shot prompting at scale was popularised by Brown et al. with GPT-3.

- **Cover boundaries, not typical cases.** A refund request phrased as a complaint teaches more than five obvious refunds.
- **Balance labels and vary order.** Models can favour labels that appear often or last.
- **Vary what should not matter.** Mix lengths, tones and languages so none of them becomes a hidden feature.
- **Keep the example pool disjoint from the evaluation set.** Otherwise you measure memorised answers.

Static examples are cheap and predictable. Dynamic selection retrieves examples similar to the current input, which helps when the input space is wide, at the cost of an embedding lookup, a less cacheable prompt and one more component that can fail silently.

```python
from collections import Counter
from numpy import dot

def pick_examples(query_vec, pool, k=4, per_label=1):
    ranked = sorted(pool, key=lambda ex: dot(query_vec, ex.vec), reverse=True)
    chosen, seen = [], Counter()
    for ex in ranked:
        if seen[ex.label] < per_label:
            chosen.append(ex)
            seen[ex.label] += 1
        if len(chosen) == k:
            break
    return list(reversed(chosen))  # most similar ends up nearest the input
```

The per-label cap stops similarity search from returning four examples of one class and biasing the answer before the model has read the input.

### Reasoning strategies

Asking for intermediate reasoning gives the model room to compute before it commits. Chain-of-thought prompting shows worked reasoning in the examples (Wei et al.), and even a bare instruction to work step by step can help on multi-step problems (Kojima et al.). It costs output tokens and latency and adds little to lookups or simple classification.

Models with built-in extended thinking change the advice. With thinking enabled they reason without the prompt asking for it, prescriptive step lists can get in the way, and the main control is often an effort or thinking budget. Check the provider's guidance for the exact model.

Do not treat the reasoning text as an audit log. It can be plausible while omitting what actually drove the answer (Turpin et al.). Verify the answer itself. If code consumes the result, place it in a separate field after the reasoning so parsing does not depend on prose.

```mermaid
flowchart TB
    Q["New task"] --> A{"Single lookup<br/>or classification?"}
    A -->|"yes"| D["Direct answer<br/>with output contract"]
    A -->|"no"| B{"Can steps be checked<br/>separately?"}
    B -->|"yes"| C["Prompt chain<br/>with a check per step"]
    B -->|"no"| R["Reason first,<br/>then answer field"]
    R --> S{"Costly if wrong and<br/>answers comparable?"}
    S -->|"yes"| V["Sample several,<br/>majority vote"]
    S -->|"no"| D2["Single sample"]
    C --> K{"Check failed?"}
    K -->|"yes"| F["Repair, retry once<br/>or abstain"]
    K -->|"no"| O["Use the checked result"]
```

Decomposition deserves special mention. Splitting "read this contract and draft a reply" into extract, check and draft gives each prompt one job, its own tests and a place to stop when something is wrong.

## Worked example

Self-consistency (Wang et al.) samples several reasoning paths and takes the most common final answer.

[SIMULATED] Assume a single sample is right with probability 0.7 and count the vote as wrong unless a majority is right.

```text
independent errors on every input
  3 samples: 3 x 0.7^2 x 0.3 + 0.7^3                 = 0.784
  5 samples: 10 x 0.7^3 x 0.3^2 + 5 x 0.7^4 x 0.3
             + 0.7^5                                 = 0.837

same 0.7 average, but 20% of inputs are always answered wrong
and the other 80% are right with p = 0.875
  5 samples: 0.8 x P(majority right | 0.875) + 0.2 x 0 = 0.787
```

Five samples cost roughly five times the output tokens. The gain depends on how independent the errors are. Voting fixes noise and does nothing for inputs the model consistently misreads.

## Trade-offs

| Technique | Helps with | Costs and risks |
|---|---|---|
| Instructions only | Simple tasks, easy maintenance | Edge cases stay undefined |
| Static few-shot | Format and boundary decisions | Tokens on every call, accidental patterns |
| Dynamic few-shot | Wide input variety | Retrieval dependency, harder to reproduce |
| Reasoning before answer | Multi-step problems | Latency, tokens, truncation before the answer |
| Prompt chain | Verifiable stages | Several calls, state between them |
| Majority voting | Noisy but usually right tasks | Multiplied cost, weak on systematic errors |

Start with clear instructions and a few boundary examples. Add a technique only when an evaluation shows the failure it is meant to fix.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Names or values from examples appear in outputs | Examples read as content | Overlap between outputs and example text | Use obviously synthetic values and delimit examples |
| One label is over-predicted | Imbalanced or ordered examples | Confusion matrix against label counts | Balance, reorder, add boundary cases |
| Answers copy example length | Length was constant in examples | Output length distribution | Vary example length and state the target |
| Reasoning is right, final answer differs | Answer parsed from free prose | Where the parser reads from | Separate answer field with a fixed format |
| Output stops mid-reasoning | Output limit reached | Stop reason on the response | Raise the limit or shorten reasoning, never parse partial output |
| Behaviour worsens after adding a rule | Conflict with an existing rule | Read the whole prompt as a newcomer would | Merge rules and state which takes priority |

## Build it yourself

Create a synthetic support-ticket set with a few labels and hand-written boundary cases.

1. Compare instructions only, static examples and dynamic examples on the same held-out set.
2. Record per-label precision and recall plus tokens per call.
3. Inject a failure: make every example of one label much longer than the rest and watch the confusion matrix shift.
4. Add five-sample voting and check which errors it fixes and which it repeats.

Repeat each run several times so you can tell a real change from sampling noise.

## Check your understanding

1. **Why do examples need review as much as instructions?** The model generalises from any pattern they share, including unintended ones.
2. **What should few-shot examples mainly cover?** Decision boundaries and hard cases, with irrelevant features varied.
3. **When does majority voting not help?** When errors are systematic for an input, so all samples tend to agree on the wrong answer.
4. **Why not trust the visible reasoning as an explanation?** It may not reflect what produced the answer, so only verification of the result is reliable.
5. **What is the main benefit of chaining prompts?** Each step can be tested, checked and retried on its own.
6. **Why put variable input near the end?** The stable prefix can be reused by the serving layer and the question sits close to where generation starts.

## Related topics

- [Mental models for building software around probabilistic LLMs](../01-01-llm-mental-models/README.md)
- [Structured generation: JSON Schema, constrained decoding and validation](../01-03-structured-generation/README.md)
- [Reliable prompt design, iteration and version management](../01-05-prompt-design-versioning/README.md)
- [Context windows, tokenisation and context-budget allocation](../01-06-context-windows-tokenisation/README.md)
- [Prefix caching and shared-context reuse](../../ai-infrastructure-and-llm-systems/03-06-prefix-caching/README.md)

## Further reading

- Brown et al., "Language Models are Few-Shot Learners", NeurIPS 2020.
- Wei et al., "Chain-of-Thought Prompting Elicits Reasoning in Large Language Models", NeurIPS 2022.
- Kojima et al., "Large Language Models are Zero-Shot Reasoners", NeurIPS 2022.
- Wang et al., "Self-Consistency Improves Chain of Thought Reasoning in Language Models", ICLR 2023.
- Turpin et al., "Language Models Don't Always Say What They Think: Unfaithful Explanations in Chain-of-Thought Prompting", NeurIPS 2023.
