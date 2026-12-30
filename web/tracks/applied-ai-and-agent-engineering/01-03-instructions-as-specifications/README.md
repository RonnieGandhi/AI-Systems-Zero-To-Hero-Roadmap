# Instructions as specifications: examples, reasoning effort and ambiguity removal

> Study notes · Applied AI & Agent Engineering · Chapter 1: The Model Contract. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A ticket classifier scores well on the examples its author wrote and then misroutes real messages, because every "billing" example happened to be long and the model learned that long means billing. In the same system, a reply omits the one disclaimer that legal required. A prompt teaches rules you did not intend as readily as the ones you did, and it can lose the ones you wrote down.

## Mental model

A prompt is a specification plus evidence, written as one document that the model continues. Instructions describe the behaviour, examples demonstrate it and context supplies the facts. When the description and the demonstration disagree, the demonstration often wins.

Each call is a chain: what you meant, what you wrote, what the model received and what it produced. A failure is a break in one of those links. Ambiguity is a gap between meaning and text. Omission is received content that did not shape the output. Find the broken link before changing words.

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

Delimit anything that is data. Tags such as `<ticket>` or fenced blocks make it clearer where instructions stop and input begins. This improves behaviour and enforces nothing, so hostile input is still a problem for [prompt injection defences](../08-02-prompt-injection/README.md). The output contract has its own note on [typed outputs](../01-04-typed-outputs/README.md).

### Removing ambiguity

The model resolves ambiguity silently and plausibly. "Keep it short" has no defined length. "Escalate urgent tickets" leaves urgency to the model. Two rules such as "be concise" and "always explain your reasoning" conflict, and the winner can change between samples.

```text
vague      Escalate urgent tickets. Keep replies short.

specified  Set escalate=true when the customer reports money taken in error,
           lost data or being locked out. A deadline alone is not enough.
           If the message does not say which happened, ask one question.
           Reply in at most three sentences. If a required disclaimer does
           not fit, keep the disclaimer and cut elsewhere.
```

The second version defines terms by things you can observe, names a near miss, says what to do when information is absent and states which rule wins. Give reasons too. "Answer only from the policy text, because customers act on these answers" generalises better than "NEVER GUESS". A model with no permitted way to say "not enough information" will produce an answer anyway.

To find ambiguity, run the same input many times. If the answers differ in decision and not only in phrasing, look for an undefined term or a rule clash. Some variation is plain sampling noise. A second test is to hand the prompt to a colleague with no background and ask them to do the task. Their questions are your missing sentences.

### Few-shot examples

Examples teach the output format, the label set, the tone and, most usefully, where boundaries lie. Few-shot prompting at scale was popularised by Brown et al. with GPT-3.

- **Cover boundaries, not typical cases.** A refund request phrased as a complaint teaches more than five obvious refunds.
- **Balance labels and vary order.** Models can favour labels that appear often or last.
- **Vary what should not matter.** Mix lengths, tones and languages so none of them becomes a hidden feature.
- **Keep the example pool disjoint from the evaluation set.** Otherwise you measure memorised answers.

Static examples are cheap and predictable. Dynamic selection retrieves examples similar to the current input, which helps when the input space is wide. It costs an embedding lookup and a less cacheable prompt, and it adds a component that can fail silently.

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

### Reasoning effort

Asking for intermediate reasoning gives the model room to compute before it commits. Chain-of-thought prompting shows worked reasoning in the examples (Wei et al.), and even a bare instruction to work step by step can help on multi-step problems (Kojima et al.). It costs output tokens and latency and adds little to lookups or simple classification.

Models with built-in extended thinking change the advice. With thinking enabled they reason without being asked, prescriptive step lists can get in the way and the main control is often an effort level or thinking budget. The behaviour varies, so check the provider's guidance for the exact model and compare effort levels on your own cases. More effort does not repair a missing fact or an undefined term.

Do not treat the reasoning text as an audit log. It can be plausible while omitting what actually drove the answer (Turpin et al.). Verify the answer itself. If code consumes the result, put it in a separate field after the reasoning so parsing does not depend on prose.

```mermaid
flowchart TB
    Q["New task"] --> A{"Single lookup or<br/>classification?"}
    A -->|"yes"| D["Direct answer with<br/>output contract"]
    A -->|"no"| B{"Can steps be checked<br/>separately?"}
    B -->|"yes"| C["Prompt chain with<br/>a check per step"]
    B -->|"no"| R["Reason first,<br/>then answer field"]
    R --> S{"Costly if wrong and<br/>answers comparable?"}
    S -->|"yes"| V["Sample several,<br/>majority vote"]
    S -->|"no"| D2["Single sample"]
```

Splitting "read this contract and draft a reply" into extract, check and draft gives each prompt one job, its own tests and a place to stop when something is wrong.

### Omissions

A long list of requirements competes for attention, and some are dropped. Related causes include:

- **Truncation.** The text never arrived, or the answer was cut off. See [token limits](../01-02-tokens-and-output-budgets/README.md).
- **Position.** Information in the middle of a long context can be used less reliably than material at either end (Liu et al.).
- **Skipped items.** "Summarise each of these 40 comments" returns 37 summaries.
- **Missing information.** The model fills the hole instead of saying it is missing.

Make omissions detectable. Give items identifiers and check that the output covers every one. Verify mandatory text with code, or better, append it in code and never ask the model to remember it. Split very long requirement lists across calls.

### Triage

```mermaid
flowchart TB
    O["Bad output reported"] --> A["Capture exact request,<br/>model id and settings"]
    A --> B{"Was the needed text<br/>in the request?"}
    B -->|"no"| C["Context or template bug"]
    B -->|"yes"| D["Replay many times"]
    D --> F{"Decision varies<br/>between samples?"}
    F -->|"yes"| G["Likely ambiguity:<br/>tighten the spec"]
    F -->|"no"| H["Consistent miss: ablate,<br/>split task or change method"]
    C --> T["Add failing case<br/>to evaluation set"]
    G --> T
    H --> T
```

To ablate, remove one section at a time and replay. It often shows that the offending behaviour comes from an example or a leftover rule. A few clean replays after a fix prove very little about an intermittent failure, so size the replay as described in [deciding under non-determinism](../02-04-deciding-under-non-determinism/README.md).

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

Five samples cost roughly five times the output tokens. The gain depends on how independent the errors are. Voting reduces noise and does nothing for inputs the model consistently misreads.

## Trade-offs

| Technique | Helps with | Costs and risks |
|---|---|---|
| Clearer instructions | Ambiguity | Prompt grows and rules may collide |
| Static few-shot | Format and boundary decisions | Tokens on every call, accidental patterns |
| Dynamic few-shot | Wide input variety | Retrieval dependency, harder to reproduce |
| Reasoning before answer | Multi-step problems | Latency, tokens, truncation before the answer |
| Prompt chain | Verifiable stages, too many constraints at once | Several calls, state between them |
| Majority voting | Noisy but usually right tasks | Multiplied cost, weak on systematic errors |
| Check or append in code | Omissions and mandatory content | Engineering effort, needs a defined reaction |

Start with clear instructions and a few boundary examples. Add a technique only when an evaluation shows the failure it is meant to fix. Prefer a check in code whenever a requirement can be stated mechanically, and keep wording for judgement calls.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Different decisions for identical input | Rules without observable criteria | Undefined terms and rule clashes | Define terms and priorities |
| Names or values from examples appear in outputs | Examples read as content | Overlap between outputs and example text | Use obviously synthetic values and delimit examples |
| One label is over-predicted | Imbalanced or ordered examples | Confusion matrix against label counts | Balance, reorder, add boundary cases |
| Answers copy example length | Length was constant in examples | Output length distribution | Vary example length and state the target |
| Mandatory sentence sometimes missing | Omission | Whether it must be generated at all | Append it in code |
| Fewer results than inputs | Skipped items | Count of ids in and out | Batch items and verify coverage |
| Behaviour worsens after adding a rule | Conflict with an existing rule | The whole prompt, read as a newcomer | Merge rules and state which takes priority |

## Build it yourself

Create a synthetic support-ticket set with a few labels and hand-written boundary cases.

1. Compare instructions only, static examples and dynamic examples on the same held-out set. Record per-label precision, recall and tokens per call.
2. Write one deliberately vague rule and measure decision variance across replays before and after specifying it.
3. Inject a failure: make every example of one label much longer than the rest and watch the confusion matrix shift.
4. Add an id coverage check to a list task and count misses as the list grows.

## Check your understanding

1. **What distinguishes ambiguity from noise?** Ambiguity shows as different reasonable decisions that trace to an undefined term or conflicting rules.
2. **Why do examples need review as much as instructions?** The model generalises from any pattern they share, including unintended ones.
3. **What should few-shot examples mainly cover?** Decision boundaries and hard cases, with irrelevant features varied.
4. **When does majority voting not help?** When errors are systematic for an input, so samples agree on the wrong answer.
5. **Why not trust visible reasoning as an explanation?** It may not reflect what produced the answer, so only verification of the result is reliable.
6. **How can omissions be made detectable?** Give each required item an identifier or rule that code can check in the output.

## Related topics

- [Typed outputs: constrained decoding, validation and bounded repair](../01-04-typed-outputs/README.md)
- [Prompts, parameters and schemas as one versioned release unit](../01-05-prompt-release-units/README.md)
- [Prompt, retrieval, tool or fine-tune: deciding where a behaviour should live](../01-07-where-behaviour-lives/README.md)
- [Deciding under non-determinism: repeats, confidence intervals and sample size](../02-04-deciding-under-non-determinism/README.md)
- [Prompt injection: attack paths and the architectures that contain them](../08-02-prompt-injection/README.md)

## Further reading

- Brown et al., "Language Models are Few-Shot Learners", NeurIPS 2020.
- Wei et al., "Chain-of-Thought Prompting Elicits Reasoning in Large Language Models", NeurIPS 2022.
- Kojima et al., "Large Language Models are Zero-Shot Reasoners", NeurIPS 2022.
- Wang et al., "Self-Consistency Improves Chain of Thought Reasoning in Language Models", ICLR 2023.
- Turpin et al., "Language Models Don't Always Say What They Think: Unfaithful Explanations in Chain-of-Thought Prompting", NeurIPS 2023.
- Liu et al., "Lost in the Middle: How Language Models Use Long Contexts", TACL 2024.
