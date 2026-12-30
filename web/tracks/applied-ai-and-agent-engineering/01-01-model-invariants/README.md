# Invariants that must hold when the model is wrong

> Study notes · Applied AI & Agent Engineering · Chapter 1: The Model Contract. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A component that can return a different answer for the same input, sounds equally confident when it is wrong, and cannot reliably tell your instructions apart from the data it reads breaks assumptions that most application code depends on. Teams that treat it like a normal function ship features that pass a demo and fail on the hundredth real request. The invariant that keeps these systems manageable is that the model proposes and your code decides.

## Mental model

A language model is a stateless function from a sequence of tokens to a probability distribution over the next token. Generation is that function called in a loop, with one token sampled and appended each time. At request time the model knows only what is in its weights and what you put in the context.

Three consequences follow from that sentence:

1. **There is no memory between calls.** Conversation history, user preferences and task progress exist only if something outside the model stores them and puts them back into the context. Usually that is your application. Some APIs will hold the history for you, but it still reaches the model as input.
2. **An output is a sample, not a value.** The thing you can test is a distribution of behaviour over inputs and repeated runs.
3. **There is no privilege separation inside the context.** System instructions, user text and a retrieved web page are all tokens. Role markers influence the model strongly but they are not an access control mechanism.

## How it works

### One call, step by step

The text is split into tokens. A forward pass produces a score (logit) for every token in the vocabulary. Temperature rescales the scores, a sampling filter such as top-k or top-p removes unlikely candidates, one token is drawn, and the loop repeats until a stop token or the output limit.

```text
p(token i) = exp(logit_i / T) / sum over j of exp(logit_j / T)

T close to 0   almost all mass on the highest logit (greedy)
T = 1          the model's own distribution
T above 1      flatter distribution, more surprising tokens
```

Because each token conditions on the ones already sampled, one unlucky early choice can steer the whole answer. This is why two runs can differ in conclusion and not only in wording.

### Where variation comes from

Sampling is the obvious source. Setting temperature to zero removes most of it but does not guarantee identical output on a shared serving system. Floating point sums can round differently when batch composition or hardware changes, and a hosted model behind a moving alias can be updated without any change on your side. Pin a specific model version where the provider allows it, record the identifier on every request and never write tests that compare exact strings from free text.

### Where errors come from

It helps to separate errors by origin, because the fixes differ:

| Origin | Looks like | Fix lives in |
|---|---|---|
| Knowledge gap | Fluent, specific and invented | Retrieval, tools, permission to say "unknown" |
| Missing or wrong context | Correct reasoning from the wrong facts | Context assembly |
| Ambiguous instruction | Reasonable answer to a different question | Prompt and specification |
| Reasoning slip | Arithmetic, counting or multi-step mistakes | Code, tools or decomposition |
| Sampling noise | Fails sometimes on identical input | Validation, retry, lower temperature |

Errors are often correlated. If a prompt leads the model to a wrong reading, asking again tends to produce the same wrong reading. A retry helps with noise and rarely helps with a knowledge gap.

### The application is the control system

Wrap every call in the same stages: build the context, call the model, parse, validate, decide and only then cause an effect. The output of the model is untrusted input, exactly like a form submitted by a browser.

```mermaid
flowchart LR
    subgraph trusted["Your application (trusted)"]
        B["Build context<br/>from stored state"]
        V{"Parses and passes<br/>checks?"}
        P{"Policy allows<br/>this effect?"}
        E["Execute effect<br/>and record it"]
        F["Fallback: template,<br/>abstain or human"]
    end
    subgraph untrusted["Model boundary (untrusted output)"]
        M["Model call"]
    end
    B --> M
    M --> V
    V -->|"no, attempts left: resend with error"| M
    V -->|"no attempts left"| F
    V -->|"yes"| P
    P -->|"deny"| F
    P -->|"allow"| E
    E -->|"new state"| B
```

In code the wrapper is small. The important parts are that the retry is bounded, that the model sees why it failed and that exhaustion has a defined result.

```python
def call_checked(model, context, validate, max_attempts=2):
    errors = []
    for _ in range(max_attempts):
        raw = model.generate(context + errors)
        ok, value_or_reason = validate(raw)
        if ok:
            return value_or_reason
        errors = [f"Previous output was rejected: {value_or_reason}"]
    raise Unresolved(context)  # the caller picks the fallback
```

`model`, `validate` and `Unresolved` are your own abstractions. Keeping them as interfaces also lets you replace the model with a stub in tests.

### Deciding how much to trust an output

Two things set the level of control: how cheaply the output can be verified and how bad it is if a wrong one gets through. Generated SQL that runs on a read-only replica with a time limit is safe to retry, because it cannot change data. That does not make it correct: a query can run cleanly and return the wrong rows, and read access still needs the caller's permissions. A generated refund is hard to verify from the text alone and hard to reverse, so it needs deterministic limits and often a person. Design the verification before the prompt, because a task with no practical check is one where you accept the model's error rate as your own.

## Worked example

[SIMULATED] A task needs several model steps in sequence. Assume each step succeeds independently with probability p, and the whole task fails if any step fails.

```text
task success = p ^ n

p = 0.98, n = 10  ->  0.817
p = 0.98, n = 30  ->  0.545

now add a verifier that catches a fraction d = 0.8 of bad steps and never
rejects a good one, with one retry that succeeds with the same probability p:

p' = p + (1 - p) x d x p = 0.98 + 0.02 x 0.8 x 0.98 = 0.9957
p' ^ 10 = 0.958
p' ^ 30 = 0.878
```

The independence assumption is optimistic, since retries of a correlated error succeed less often. The direction still holds: long chains of unverified steps decay quickly, and a check after each step buys more than a slightly better prompt.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Low temperature | Repeatable behaviour, simpler tests | Less diversity, so sampling several answers adds little |
| Higher temperature | Useful variety for drafting or voting | More variance to validate |
| Strict validation and retry | Fewer bad outputs reach users | Extra latency and tokens, and possible retry loops |
| One large prompt | Fewer calls | Failures are hard to locate and test |
| Chain of small calls | Each step testable and checkable | More latency, and errors compound if unchecked |
| Human approval | Protection for irreversible effects | Throughput limits and reviewer fatigue |

Start with the smallest design that can be verified. Move from one call to a chain when you need to check an intermediate result, and add autonomy only after you can measure how often each step is right.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Passes in testing, fails for some users | One sample per test case | Pass rate over repeated runs per case | Treat evals as distributions with thresholds |
| Behaviour changed without a deploy | Moving model alias or provider update | Model identifier logged per request | Pin versions and rerun evals before switching |
| Confident invented facts | Asked for knowledge not in the context | Whether the source text was present | Supply sources and allow an explicit "not found" |
| Retry returns the same wrong answer | Correlated error | Diff between attempts | Change the input, the context or the method |
| Assistant forgets earlier decisions | History truncated or never sent | The exact request payload | Persist decisions as structured state |
| Model obeys text found in a document | No privilege separation in context | Which content was untrusted | Limit tools and verify effects outside the model |

The first debugging step is nearly always to read the exact bytes sent to the model. A surprising share of "model problems" are truncated history, an empty template variable or the wrong document.

## Build it yourself

Build the wrapper above against a fake model so you control the failure rate.

1. Write a stub that returns valid JSON with probability p and otherwise returns malformed or out-of-range values.
2. Run many task chains and record per-step pass rate, attempts, fallbacks and task success.
3. Inject a correlated failure: make a chosen set of inputs fail on every attempt. Observe what retries cost and how little they recover.
4. Remove the validator and count how many bad values reach the effect stage.

Fix the seed so runs are comparable. The stub tells you about your control logic, not about any real model.

## Check your understanding

1. **Why is "temperature zero" not the same as deterministic?** It removes sampling randomness, but numerical differences across batches or hardware and provider updates can still change the chosen token.
2. **Where does conversation memory live?** Outside the model, in your application or in a stateful API acting for it. The model sees only the context of the current call.
3. **When is a retry useless?** When the error is correlated, such as a missing fact or a misread instruction, so the same input leads to the same mistake.
4. **Why is model output treated as untrusted?** It can be malformed, wrong or influenced by untrusted text in the context, so effects need independent checks.
5. **What should decide the amount of human review?** The cost of verifying an output and the harm and reversibility of a wrong effect.

## Related topics

- [Typed outputs: constrained decoding, validation and bounded repair](../01-04-typed-outputs/README.md)
- [Instructions as specifications: examples, reasoning effort and ambiguity removal](../01-03-instructions-as-specifications/README.md)
- [Tokenisation, context limits and output budgets as interface constraints](../01-02-tokens-and-output-budgets/README.md)
- [The agent loop as a runtime: who owns each decision between model, tools, state and policy](../05-01-agent-loop-runtime/README.md)
- [Task success as checkable outcomes with quality, latency and cost budgets](../02-01-evaluation-design/README.md)

## Further reading

- Vaswani et al., "Attention Is All You Need", NeurIPS 2017.
- Holtzman et al., "The Curious Case of Neural Text Degeneration", ICLR 2020.
