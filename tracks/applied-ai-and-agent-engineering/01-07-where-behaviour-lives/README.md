# Prompt, retrieval, tool or fine-tune: deciding where a behaviour should live

> Study notes · Applied AI & Agent Engineering · Chapter 1: The Model Contract. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A team fine-tunes a model on its support archive so that it "knows the refund policy". The policy changes, the model keeps quoting the old window and nothing shows where the number came from. Another team adds "never refund more than the order total" to a prompt and finds that it holds until the day it does not. Both put a behaviour in a mechanism that cannot carry it.

## Mental model

Ask what the behaviour needs before asking which technique to use. There are four kinds of need, plus a question about strength.

| Need | Example | Natural home |
|---|---|---|
| Knowledge | The refund window for this product | Prompt, retrieval or a tool |
| Behaviour | Ask before assuming which order is meant | Prompt, then fine-tuning |
| Format | Reply as a typed triage record | Schema constraint, helped by the prompt |
| Action | Issue the refund | A tool, executed by your code |

Then ask whether it must hold every time. If it must, no model-side mechanism is enough. A prompt, a retrieved passage and a trained weight all influence a sample. A guarantee has to come from outside the model: code that checks and refuses a result or, for shape alone, a [schema constraint](../01-04-typed-outputs/README.md) on a completed output. If the rule needs judgement that code cannot check, nothing here guarantees it, so limit what a violation can affect or put a person in the path.

## How it works

### What each mechanism can and cannot change

**Prompt.** Changes what the model is told on this call. It can carry instructions, examples and a modest set of stable facts. It cannot enforce anything, fetch current data or act. Its content costs tokens on every call.

**Retrieval.** Puts selected passages into this call (Lewis et al.). It suits facts that are large in total, change often or differ by user, and it can carry provenance for citations. It does not reliably change how the model behaves, and it cannot make the model use a passage correctly. A retrieval miss and a generation error look alike from outside, as [this note](../03-10-retrieval-vs-generation-failures/README.md) explains.

**Tool.** Lets the system read live state or cause an effect. The model proposes a call and your code executes it. A tool is the route for anything exact or current, such as an order status, a calculation or a write. It cannot make the model call it at the right moment or with the right arguments.

**Fine-tuning.** Changes the weights, and so the default disposition. It can make a label boundary, a house style, a domain convention or a tool selection habit more consistent, sometimes on a smaller model. It is a poor store of facts. Recall is unreliable, an update needs another training run and you cannot dependably remove one record from the weights short of training again without it. It has no per-user permissions, so anything trained in should be treated as readable by every caller of that model. It makes a format likely, not guaranteed, and it grants no ability to act.

**Code.** Permission checks, limits, state transitions, arithmetic and validation. It does exactly what was written and nothing that was not, which is why it holds invariants and not judgement.

### A decision method

Take one behaviour at a time, not the whole feature.

```mermaid
flowchart TB
    B["One required behaviour"] --> H{"Must it hold<br/>every time?"}
    H -->|"yes"| K["Enforce in code,<br/>also tell the model"]
    H -->|"no"| E{"Effect, or exact<br/>live state?"}
    E -->|"yes"| T["Tool"]
    E -->|"no"| F{"Is it a fact?"}
    F -->|"small and stable"| P["Prompt"]
    F -->|"large, changing or<br/>permissioned"| R["Retrieval"]
    F -->|"no, a way of behaving"| Q["Prompt with rules<br/>and examples"]
    Q --> M{"Evaluation meets<br/>the bar?"}
    M -->|"yes"| S["Stop here"]
    M -->|"no"| D{"Stable target, labelled data<br/>and an owner for retraining?"}
    D -->|"yes"| FT["Fine-tune and compare<br/>on the same cases"]
    D -->|"no"| X["Split the task, change<br/>model or add a check"]
```

Before moving past the prompt, find out why it falls short. A missing fact calls for retrieval or a tool. An undefined term calls for a [better specification](../01-03-instructions-as-specifications/README.md), and training on inconsistent labels only bakes the ambiguity in. A capability gap may be solved by a [different model](../01-06-model-selection-per-task/README.md).

Fine-tuning is worth testing when the behaviour is stable, hard to describe but easy to show, needed at high volume and measured by an evaluation set that exists before training starts. Without that set you cannot tell whether it worked or what it damaged.

### Combinations are normal

Most real features use several mechanisms, each for the part it can carry.

```mermaid
flowchart LR
    U["Customer message<br/>(untrusted)"] --> PR["Prompt<br/>tone and rules"]
    KB[("Policy index")] -->|"retrieved clauses"| PR
    PR --> M["Model"]
    M -->|"proposed call"| G{"Code checks:<br/>owner, amount limit"}
    G -->|"allow"| TL["Refund tool"]
    G -->|"deny"| H["Human queue"]
    TL -->|"result or unknown outcome"| M
    M --> V["Typed reply"]
```

The retrieved policy explains the rule to the customer and the code enforces it. When the two must agree, derive both from one source, or a policy edit updates the explanation and leaves the limit behind. A refund call that times out has an unknown outcome, which the tool design must handle as described in [idempotency](../04-03-idempotency-unknown-outcomes/README.md).

### Moving a behaviour later

Start with the mechanism that is cheapest to change, usually the prompt, and move when evidence asks for it. Keep the evaluation cases fixed across the move, and out of any training data, so that old and new are comparable. Train on inputs that match what you will serve. If fine-tuning is meant to shorten the prompt, write the training examples with the shorter prompt and check each removed rule on the evaluation set. The adapted model, its remaining prompt and its schemas form one [release unit](../01-05-prompt-release-units/README.md). When the base model is retired, the training and evaluation have to be repeated.

## Worked example

A synthetic support assistant, one behaviour at a time.

| Requirement | Home | Reason |
|---|---|---|
| Friendly, brief tone | Prompt | Easy to state, low harm if imperfect |
| Current returns policy | Retrieval | Changes, and answers should cite it |
| Status of this order | Tool | Live and specific to the caller |
| Only the caller's own orders | Code in the tool | Must always hold |
| Refund above a limit needs approval | Code and [approval](../04-07-approval-protocol/README.md) | Must always hold |
| Route into 30 internal categories | Prompt first, fine-tune if it stays short of the bar | Stable, high volume, shown more easily than described |

### Does fine-tuning away a long prompt pay off

[SIMULATED] Assume a 2,000 token block of rules and examples, 500,000 calls a month, an input price of 2 cost units per million tokens, 6,000 units of one-off fine-tuning work and 1,000 units a month for upkeep. Assume also that the tuned model needs none of the block, costs the same per token and matches quality.

```text
block cost per month = 500,000 x 2,000 / 1,000,000 x 2 = 2,000 units
monthly saving       = 2,000 - 1,000                   = 1,000 units
payback              = 6,000 / 1,000                   = 6 months

if every call reads the block from a prompt cache at a quarter of the price:
block cost per month = 500 units
monthly saving       = 500 - 1,000                     = -500 units, never pays back
```

The assumptions favour fine-tuning, and prompt caching alone reverses the answer. A higher price for serving the tuned model would push further the same way. Cost can still be outweighed by a measured quality or latency gain, which this sum does not include.

## Trade-offs

| Mechanism | Time to change | Ongoing cost | Evaluation burden | Removing information |
|---|---|---|---|---|
| Prompt | A release of the bundle | Tokens per call | Regression suite | Delete the text |
| Retrieval | As fast as the index updates | Ingestion, index, query latency, tokens | Retrieval recall plus grounded answers | Delete from index and derived copies |
| Tool | Data is live, interface changes are releases | A service to own, extra model turns | Choices, side effects and recovery | Change the source system |
| Fine-tune | A new training run | Data pipeline, training, hosting or fees | Full suite, general regressions, repeat per base model | Retrain from the base without the data and retire the old model |
| Code | A deploy | Engineering | Deterministic tests | Deploy |

Prefer the row that changes fastest and can be checked most directly, among those that can actually carry the behaviour.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Outdated facts after a policy change | Facts in weights or hard-coded in a prompt | Where the fact is sourced | Retrieve from the owned source |
| A rule holds almost always | Enforcement left to the model | Whether code would reject a violation | Move the invariant into code |
| Right document retrieved, wrong behaviour | Retrieval used to teach behaviour | Whether an instruction would do it | Put the rule in the prompt |
| Model answers from memory instead of calling the tool | Unclear tool description or instructions | Traces with no call on live questions | Specify when to call, require sources |
| Tuned model worse outside the target task | Training narrowed behaviour | Full suite, not only the tuned slice | Broaden data or keep the base model for other work |
| One user sees another's information | Private data trained in or put in a shared prompt | Training set and prompt assembly | Filter at retrieval or in tools per caller |
| Prompt grows with every incident | Prompt used as the only lever | Rules that no case exercises | Reclassify each rule with the method above |

## Build it yourself

Build a synthetic returns assistant and implement one policy fact and one limit in more than one place.

1. Put the returns window in the prompt, then in a small retrieval store. Change it and count how many places need an edit and how many answers stay stale.
2. State a refund limit in the prompt only, then enforce it in the tool as well. Script a user who argues for more.
3. Inject failures: delete the policy document, make the order tool time out after applying a refund and give two users records that look alike.
4. Optionally fine-tune a small classifier for the routing step and compare on the same held-out cases.

Measure violations that reach the refund effect, stale answers and what each design did when its dependency was missing.

## Check your understanding

1. **Why ask about one behaviour at a time?** A feature mixes needs that different mechanisms carry, so no single choice fits all of it.
2. **Which mechanisms can guarantee a rule?** Code outside the model, and a decoder constraint for output shape on completed generations.
3. **Why is fine-tuning a weak place for facts?** Recall is unreliable, updates need retraining, removal is not dependable and there is no per-user access control.
4. **When is a tool better than retrieval?** When the answer must be exact and current, or something has to change.
5. **What should exist before a fine-tuning experiment?** A fixed evaluation set, consistent labels and a baseline from the best prompt.
6. **Why tell the model about a rule that code enforces?** So it can explain it and stop proposing calls that will be denied.

## Related topics

- [Choosing a model per task: small models, reasoning models and capability floors](../01-06-model-selection-per-task/README.md)
- [Prompts, parameters and schemas as one versioned release unit](../01-05-prompt-release-units/README.md)
- [Separating retrieval failures from generation failures: recall, groundedness and citations](../03-10-retrieval-vs-generation-failures/README.md)
- [Tool interfaces as API design: names, schemas, errors and result shaping](../04-01-tool-schema-design/README.md)
- [Policy enforcement at the tool boundary and decision audit trails](../08-06-tool-security-policy/README.md)
- [LoRA, QLoRA and parameter-efficient fine-tuning](../../ai-infrastructure-and-llm-systems/08-05-lora-qlora-peft/README.md)

## Further reading

- Lewis et al., "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks", NeurIPS 2020.
- Hu et al., "LoRA: Low-Rank Adaptation of Large Language Models", ICLR 2022.
