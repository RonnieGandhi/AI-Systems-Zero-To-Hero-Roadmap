# Typed outputs: constrained decoding, validation and bounded repair

> Study notes · Applied AI & Agent Engineering · Chapter 1: The Model Contract. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A service that parses model text with a regular expression works until the model adds a polite sentence before the JSON, runs out of output tokens halfway through, or returns a perfectly shaped object naming an order that does not exist. Constrained decoding can remove the first kind of failure. Nothing in the decoder can remove the last.

## Mental model

Treat correctness as three separate layers, each with its own guard:

1. **Syntax.** The output parses.
2. **Schema.** It has the right fields, types and allowed values.
3. **Meaning.** The values are true, consistent with your data and permitted by policy.

Constrained decoding can guarantee layers one and two for the schema features it supports, provided generation runs to completion. Layer three is always your code.

```mermaid
flowchart TB
    G["Generate with<br/>schema constraint"] --> S{"Stop reason normal?"}
    S -->|"truncated"| L["Retry only with a larger<br/>limit or smaller task"]
    S -->|"refused"| D["Fallback: human queue<br/>with raw output"]
    S -->|"yes"| P{"Parses and matches<br/>the schema?"}
    P -->|"no"| R["Repair call with<br/>the error (bounded)"]
    P -->|"yes"| M{"Semantic checks?"}
    M -->|"no"| R
    M -->|"yes"| A{"Permitted for<br/>this caller?"}
    A -->|"no"| D
    A -->|"yes"| X["Execute or store"]
    L -->|"attempts left"| G
    L -->|"exhausted"| D
    R -->|"attempts left"| G
    R -->|"exhausted"| D
```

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

### Validation layers

Generate the schema from the same types your code uses, so the two cannot drift apart. Then check in order: did generation finish normally, does it parse, does it match, does it make sense, is it allowed.

```python
from typing import Literal, NamedTuple, Optional
from pydantic import BaseModel, ConfigDict, ValidationError

class Triage(BaseModel):
    model_config = ConfigDict(extra="forbid")
    evidence: str
    category: Literal["billing", "bug", "account", "unknown"]
    order_id: Optional[str]

class Problem(NamedTuple):
    kind: str      # truncated, refused, schema, semantic, permission
    detail: str

def check(reply, ticket_text, order_belongs_to_caller):
    if reply.stop != "complete":          # your adapter maps provider stop reasons
        return None, Problem(reply.stop, "no complete output")
    try:
        result = Triage.model_validate_json(reply.text)
    except ValidationError as exc:
        return None, Problem("schema", str(exc))
    missing = result.category != "unknown" and not result.evidence.strip()
    if missing or result.evidence not in ticket_text:   # "" is "in" every string
        return None, Problem("semantic", "evidence is not a quote from the ticket")
    if result.order_id and not order_belongs_to_caller(result.order_id):
        return None, Problem("permission", "order_id is not available")
    return result, None
```

The ownership check is the important one. A schema can confirm that `order_id` is a string, not that this user may see it. The quote check is weaker than it looks: it proves the words are in the ticket, not that they support the category.

### Bounded repair

A repair is another model call that receives the rejected output and a short, specific error. Bound it, and decide per failure kind whether it makes sense.

```python
class Unrepaired(Exception):
    pass

def produce(call, check_reply, max_attempts=2):
    feedback = None
    for _ in range(max_attempts):
        reply = call(feedback)            # repair context is temporary
        result, problem = check_reply(reply)
        if result is not None:
            return result
        if problem.kind not in {"schema", "semantic"}:
            break
        feedback = (reply.text, problem.detail)
    raise Unrepaired(problem)
```

- **Truncation** repeats under the same limit. Raise the limit or shrink the task first.
- **Refusal** is not a formatting error. Some APIs report it separately from the schema-shaped answer, so give it its own branch.
- **Permission failure** should not be repaired. Feeding it back invites the model to try other identifiers until one passes the check.
- **Semantic repair** has the same weakness in milder form. The model can learn from the error how to satisfy the check without being right, so keep messages narrow and audit repaired outputs separately.

Count attempts across the whole request, including transport retries, so that nested loops cannot multiply them.

### Format drift

Drift is output moving away from the contract over time. It appears across turns, because earlier replies in the history act as examples and one malformed reply invites more. It appears after a model upgrade, because defaults for length, Markdown and preamble differ. It appears deep into long tasks, when the format instruction is far behind.

Use schema constraints where a program consumes the output. Restate the contract near the point of use, and do not write rejected outputs or repair exchanges back into history. A constraint fixes shape and leaves drift in content, such as summaries that grow longer inside a string field, so track field lengths and enum distributions over time.

### Streaming

A streamed object is invalid until the last brace. Partial parsing is useful for showing progress in a UI, but never trigger effects from a partial value: `"amount": 1` may be the first digit of 1500. Output limits matter more with schemas, because a truncated object is unusable rather than merely short.

## Worked example

[SIMULATED] Assume the first attempt fails validation 5% of the time and one repair is allowed.

```text
expected calls per request        = 1 + 0.05 = 1.05

repairs independent of the cause:
  still failing = 0.05 x 0.05     = 0.0025

40% of first failures are persistent (an input the schema cannot express),
and the rest fail again at 5%:
  still failing = 0.05 x (0.4 + 0.6 x 0.05) = 0.0215
```

The persistent share dominates what reaches the fallback. More attempts would not move it. A better schema or an `unknown` value would.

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
| Parser fails only in long sessions | Drift from history | History contents before the failure | Validate each turn and keep history clean |
| Format changed after model switch | Different model defaults | Outputs on a fixed set before and after | Regression gate on format checks |
| Code and schema disagree after a release | Two hand-written definitions | Schema version logged with output | Generate one from the other |

## Build it yourself

Write a toy constrained decoder over a small vocabulary of multi-character tokens.

1. Define an object with one enum field and one integer field, and build the state machine by hand.
2. Sample from random logits, once without and once with the mask. Count parse failures.
3. Inject truncation with a low token limit, and confirm your pipeline rejects the result instead of repairing it silently.
4. Put a real model, or a stub that scores tokens from the input, behind the mask. Remove `unknown` from the enum, feed an input that matches no category and see what the constraint forces out.

## Check your understanding

1. **What can constrained decoding guarantee?** That a completed output is in the language of the grammar, so syntax and supported schema rules hold. It cannot guarantee completion, truth or permission.
2. **Why does the tokeniser complicate constraints?** Tokens cover several characters, so the engine must test whole token strings against the grammar state.
3. **Why put evidence before the verdict?** Fields are generated in sequence, so later fields can condition on earlier ones.
4. **How should truncation be handled?** As a failed generation with its own branch, never by closing brackets and using the result.
5. **Why not repair a permission failure?** The loop would turn into a search for a value that passes.
6. **What does a missing unknown option cause?** The model must pick some allowed value, so it fabricates one.
7. **Why can history cause format drift?** Earlier replies act as demonstrations, including bad ones.

## Related topics

- [Tokenisation, context limits and output budgets as interface constraints](../01-02-tokens-and-output-budgets/README.md)
- [Instructions as specifications: examples, reasoning effort and ambiguity removal](../01-03-instructions-as-specifications/README.md)
- [Tool interfaces as API design: names, schemas, errors and result shaping](../04-01-tool-schema-design/README.md)
- [The tool execution pipeline: validation, deadlines and result envelopes](../04-02-tool-execution-pipeline/README.md)
- [Regression gates for prompt, model, tool and retrieval changes](../02-05-regression-gates/README.md)

## Further reading

- Willard and Louf, "Efficient Guided Generation for Large Language Models", 2023.
- Dong et al., "XGrammar: Flexible and Efficient Structured Generation Engine for Large Language Models", 2024.
- JSON Schema specification, draft 2020-12.
