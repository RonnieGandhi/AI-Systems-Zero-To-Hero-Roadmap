# Structured generation: JSON Schema, constrained decoding and validation

> Study notes · Applied AI & Agent Engineering · Chapter 1: LLM Foundations & Prompt Engineering. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A service that parses model text with a regular expression works until the model adds a polite sentence before the JSON, runs out of output tokens halfway through, or returns a perfectly shaped object naming an order that does not exist. Constrained decoding can remove the first kind of failure. Nothing in the decoder can remove the last.

## Mental model

Treat correctness as three separate layers, each with its own guard:

1. **Syntax.** The output parses.
2. **Schema.** It has the right fields, types and allowed values.
3. **Meaning.** The values are true, consistent with your data and permitted by policy.

Constrained decoding can guarantee layers one and two for the schema features it supports, provided generation runs to completion. Layer three is always your code.

## How it works

### Three levels of structure

**Prompt and parse** asks for JSON and hopes. **JSON mode**, offered by many APIs, gives syntactically valid JSON when generation completes, but not your shape. **Schema-constrained output**, often exposed as structured outputs or strict tool calling, restricts generation to strings that match a given schema.

### How constrained decoding works

The engine compiles the schema into a grammar or automaton that knows which characters may come next. At each decode step it masks the logits of every token that would break the grammar, so sampling can only choose from legal continuations.

```text
schema field: "status" must be "open" or "closed"

generated so far:  {"status": "
allowed next:      tokens that fit  open"  or  closed"  and what may legally follow
masked:            every other token in the vocabulary
after "clo":       only tokens that fit the remaining  sed"  and what may follow
```

The difficulty is that tokens are not characters. One token may span a quote, a colon and part of a value, so the engine needs a fast way to find which vocabulary tokens are legal in each state. Outlines (Willard and Louf) precomputes an index from automaton states to tokens. Recursive structures, where nesting has no fixed depth, need more than a finite automaton, and XGrammar (Dong et al.) targets that case with a pushdown automaton. Compiling a schema costs time, so engines cache the result per schema.

### Design schemas for a model, not only for a parser

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["evidence", "category", "order_id"],
  "properties": {
    "evidence": {"type": "string", "description": "Quote from the ticket that supports the category"},
    "category": {"type": "string", "enum": ["billing", "bug", "account", "unknown"]},
    "order_id": {"type": ["string", "null"], "description": "Null if the ticket names no order"}
  }
}
```

- **Give the model a way to say it does not know.** A required enum with no `unknown` value, or a required string that cannot be null, invites invention.
- **Order fields so thinking comes first.** Generation is left to right, so an evidence field before the verdict lets the verdict depend on it. Many implementations emit fields in schema order, but check yours.
- **Prefer enums to free text** for anything your code branches on.
- **Keep nesting shallow and names descriptive.** Descriptions are part of the prompt.
- **Check which keywords are enforced.** Support for `pattern`, `format` or numeric bounds varies between implementations. Some strict modes also require every property to be listed as required, with optional values expressed as nullable.

### Validate anyway

Generate the schema from the same types your code uses, so the two cannot drift. Then check in order: did generation finish normally, does it parse, does it match, does it make sense.

```python
from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, ValidationError

class Triage(BaseModel):
    model_config = ConfigDict(extra="forbid")
    evidence: str
    category: Literal["billing", "bug", "account", "unknown"]
    order_id: Optional[str]

def check(text, finished_cleanly, order_belongs_to_caller):
    if not finished_cleanly:  # derived from the provider's stop reason
        return None, "output was cut off"
    try:
        result = Triage.model_validate_json(text)
    except ValidationError as exc:
        return None, str(exc)
    if result.order_id and not order_belongs_to_caller(result.order_id):
        return None, "order_id is not one of the caller's orders"
    return result, None
```

The ownership check is the important one. A schema can confirm that `order_id` is a string, not that this user may see it.

```mermaid
flowchart TB
    G["Generate with<br/>schema constraint"] --> S{"Stop reason normal?"}
    S -->|"no, truncated"| R
    S -->|"refused"| D
    S -->|"yes"| P{"Parses and matches<br/>the schema?"}
    P -->|"no"| R["Retry with the error<br/>or a higher limit (bounded)"]
    P -->|"yes"| M{"Semantic and<br/>permission checks?"}
    M -->|"no"| R
    M -->|"yes"| X["Execute or store"]
    R -->|"attempts left"| G
    R -->|"exhausted"| D["Fallback: human queue<br/>with raw output"]
```

### Streaming, refusals and truncation

A streamed object is invalid until the last brace. Partial parsing is useful for showing progress in a UI, but never trigger effects from a partial value: `"amount": 1` may be the first digit of 1500. Output limits matter more with schemas because a truncated object is unusable rather than merely short. A model can also refuse, and some APIs report that separately from the schema-shaped answer. Handle it as its own branch.

## Trade-offs

| Approach | You gain | You pay |
|---|---|---|
| Prompt and parse | Works with any model | Parse failures and repair logic |
| JSON mode | Valid JSON cheaply | Shape still unchecked |
| Constrained schema | Guaranteed shape for supported features | Schema limits, compile overhead, engine dependence |
| Tool calling as output | One mechanism for actions and results | Semantics vary between providers |
| Free text then extraction call | Reasoning unconstrained | A second call and a second source of error |

Constrain anything a program consumes. If tight constraints seem to hurt answer quality, let the model reason in a free-text field first, or separate reasoning and extraction into two calls, and compare on your own evaluation set.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Unterminated JSON | Output token limit | Stop reason and output length | Raise the limit or shrink the schema |
| Valid object with invented values | No way to express unknown | Required non-nullable fields | Add null or an unknown enum and test unanswerable inputs |
| Values outside a numeric range | Keyword not enforced by the decoder | Post-generation validation | Validate in code regardless |
| First call with a schema is slow | Grammar compilation | Latency by schema version | Warm caches and avoid per-request schemas |
| Long runs of whitespace or repetition | Grammar permits it and the model loops | Raw token stream | Tighten the schema and cap output length |
| Code and schema disagree after a release | Two hand-written definitions | Schema version logged with output | Generate one from the other |

## Build it yourself

Write a toy constrained decoder over a small vocabulary of multi-character tokens.

1. Define an object with one enum field and one integer field, and build the state machine by hand.
2. Sample from random logits, once without and once with the mask. Count parse failures.
3. Inject truncation by setting a low token limit, and confirm your pipeline rejects the result instead of repairing it silently.
4. Put a real model, or a stub that scores tokens from the input, behind the mask. Remove `unknown` from the enum, feed an input that matches no category and see what the constraint forces out.

## Check your understanding

1. **What can constrained decoding guarantee?** That a completed output is in the language of the grammar, so syntax and supported schema rules hold. It cannot guarantee completion, truth or permission.
2. **Why does the tokeniser complicate constraints?** Tokens cover several characters, so the engine must test whole token strings against the grammar state.
3. **Why put evidence before the verdict?** Fields are generated in sequence, so later fields can condition on earlier ones.
4. **How should truncation be handled?** As a failed generation with its own branch, never by closing brackets and using the result.
5. **Why validate if the decoder already enforces the schema?** Some keywords may be unenforced, providers differ and semantic rules are outside the grammar.
6. **What does a missing unknown option cause?** The model must pick some allowed value, so it fabricates one.

## Related topics

- [Mental models for building software around probabilistic LLMs](../01-01-llm-mental-models/README.md)
- [Function calling and robust tool-schema design](../02-01-tool-schema-design/README.md)
- [Tool execution infrastructure: validation, retries, timeouts and idempotency](../02-02-tool-execution-infrastructure/README.md)
- [Prompt failure modes: ambiguity, injection, omissions and format drift](../01-04-prompt-failure-modes/README.md)

## Further reading

- Willard and Louf, "Efficient Guided Generation for Large Language Models", 2023.
- Dong et al., "XGrammar: Flexible and Efficient Structured Generation Engine for Large Language Models", 2024.
- JSON Schema specification, draft 2020-12.
