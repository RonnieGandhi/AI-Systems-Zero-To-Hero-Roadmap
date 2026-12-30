# Function calling and robust tool-schema design

> Study notes · Applied AI & Agent Engineering · Chapter 2: Tool Use, Retrieval & RAG. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A model calls a refund tool with an amount in whole currency units where the API expects cents, picks the generic search when the order search was needed, or fills in a tenant id it made up. All it knows about your system is what its context says, including tool definitions that it reads as documentation and cannot ask their author about. Schema design decides how many of these mistakes are possible at all.

## Mental model

A tool definition is two things at once: a prompt that persuades the model to choose correctly and a contract your code enforces. The model only **proposes** a call. Your runtime validates it, decides whether it is allowed and executes it. Design for a caller that is capable, literal and untrusted.

## How it works

### The call loop

The application sends the conversation and a list of tool definitions. The model replies with text, one or more calls or both. Each call carries a tool name, JSON arguments and a call id. Your code runs them and appends results that reference those ids. The model then continues.

```mermaid
sequenceDiagram
    participant A as Application
    participant M as Model
    participant T as Tool service
    A->>M: messages and tool definitions
    M-->>A: call get_order with order_id (call id c1)
    A->>A: validate and authorise using session identity
    A->>T: GET order for this customer
    T-->>A: order data
    A->>M: result for c1
    M-->>A: call create_refund (call id c2)
    A->>A: amount exceeds policy limit
    A->>M: error for c2, needs approval, not retryable
    M-->>A: reply explaining the next step
```

By default nothing makes the model call a tool, so "I have refunded you" can appear with no call at all. Your application, not the text, is the record of what happened.

### Parallel calls and missing results

One reply can contain several calls. Run independent reads concurrently. Be careful with writes: the model has not seen any of their results yet, so two calls that depend on each other may arrive as if they did not. Execute writes in a defined order, or reject the dependent one with an error that says to call it after the first result.

Answer **every** call id, including the ones you denied, skipped or cancelled. Many APIs reject a follow-up request that leaves a call without a result, and a model that sees no outcome may assume success. Most APIs also let you force a particular tool or forbid tools for a turn, although some restrict forced calls when extended thinking is on. Use that control when the application already knows the next step, instead of asking in prose and hoping.

### A definition that constrains

Field names for the wrapper differ between providers, and the argument description is JSON Schema, or a subset of it, in the common APIs and in the Model Context Protocol.

```json
{
  "name": "create_refund",
  "description": "Request a refund for a delivered order of the current customer. Call get_order first. Do not use for unshipped orders, use cancel_order. Creates a pending refund that may need approval.",
  "input_schema": {
    "type": "object",
    "additionalProperties": false,
    "required": ["order_id", "amount_minor", "currency", "reason"],
    "properties": {
      "order_id": {"type": "string", "description": "Exact id returned by get_order"},
      "amount_minor": {"type": "integer", "minimum": 1, "description": "Minor units, so 1250 means 12.50"},
      "currency": {"type": "string", "enum": ["EUR", "GBP", "USD"]},
      "reason": {"type": "string", "enum": ["damaged", "not_received", "wrong_item", "other"]}
    }
  }
}
```

The rules behind it:

- **Say when not to use the tool** and name the alternative. Many selection errors are between neighbours.
- **Put units and formats in names and descriptions**: `amount_minor`, ISO 8601 timestamps with offset, `timeout_ms`.
- **Use enums** for anything the code branches on.
- **Never accept identity or authority as arguments.** Customer id, tenant and permissions come from the authenticated session. A model-supplied value is a request to impersonate.
- **Prefer references over free text.** Ask for an id returned by an earlier call, then verify it belongs to this session.
- **Avoid invalid combinations.** Two tools are clearer than one tool with a `mode` field that changes which other fields matter.

Schema constraints may not all be enforced during generation, so validate every call in code.

### Granularity, results and errors

A thin wrapper per REST endpoint forces the model to orchestrate joins and pagination, which wastes turns. A tool shaped around the task, such as "find recent orders with status", usually works better. Keep reads and writes separate so that permissions and retries can differ, and split dangerous actions into a preview and a commit.

Results go back into the context, so return the fields the next decision needs, stable ids, a cursor when there is more and a clear note when you truncated. Treat result text as untrusted, since it may contain instructions from whoever wrote the data.

Write errors for a reader who must decide what to do next:

```json
{"error": "amount_exceeds_order_total", "retryable": false,
 "message": "Amount 12500 is above the order total 1250. Check the units."}
```

Here `retryable: false` means that sending the same arguments again will not help. A corrected call may succeed.

### Changing tools safely

Tool definitions are part of the prompt. A reworded description can change behaviour, so version them with the [prompt bundle](../01-05-prompt-design-versioning/README.md) and test selection. Adding an optional argument is usually safe. Changing the meaning of an existing one is not, so publish a new name.

## Worked example

Definitions occupy context on every call. [SIMULATED] Assume an average definition of 250 tokens.

```text
  8 tools:   2,000 tokens on every model call
 80 tools:  20,000 tokens on every model call

a 12-step agent run with 80 tools sends 240,000 tokens of definitions
```

Beyond cost, many similar tools make selection harder. Group them and load on demand, as covered in [dynamic tool loading](../05-04-dynamic-tool-loading/README.md).

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Fine-grained tools | Flexibility and precise permissions | More calls and more chances to err |
| Task-shaped tools | Fewer steps, less orchestration | Less reuse, more tools to maintain |
| Strict enums | Predictable handling | New cases need a schema release |
| Free-text arguments | Flexibility | Parsing and injection risk |
| Full API response as result | Nothing is lost | Context bloat and leaked fields |
| Curated result | Focus and smaller context | A missing field needs a change |

Design from the tasks users perform. Start with a small set of clearly different tools and split one only when evaluation shows a real need.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Wrong tool chosen | Overlapping descriptions | Confusion between tool pairs | State exclusions, merge or rename |
| Invented ids | Free-text id with no source | Whether the id appeared in any result | Require ids from earlier calls and verify ownership |
| Off by a factor of 100 | Ambiguous units | Argument values against domain ranges | Units in the name and range checks |
| Same call repeated | Result or error not informative | The result the model saw | Return status and next step, cap repeats |
| Claims an action with no call | Text treated as evidence | Call log against reply | Confirm actions from execution records |
| Behaves differently after an edit | Description changed untested | Bundle version | Evaluate selection before release |

## Build it yourself

Define three tools, including two that are easy to confuse.

1. Label a set of requests with the expected tool and arguments, including some that need no tool.
2. Measure selection accuracy and argument validity separately.
3. Inject a failure: make two descriptions nearly identical and see which requests flip. Then add exclusions and measure again.
4. Return an unhelpful error such as "failed" and compare the retry behaviour with a structured one.

## Check your understanding

1. **Who executes a tool call?** Your application. The model only emits a structured proposal.
2. **Why should tenant id never be an argument?** It is authority, and the model can be wrong or manipulated, so it must come from the session.
3. **Why describe when not to use a tool?** Similar tools are easy to confuse, and an explicit exclusion separates them.
4. **What makes a good error result?** A stable code, whether retrying can help and what to do next.
5. **Why validate if the provider enforces schemas?** Enforcement varies and business rules are not expressible in the schema.
6. **What is the cost of many tools?** Tokens on every call and harder selection.

## Related topics

- [Structured generation: JSON Schema, constrained decoding and validation](../01-03-structured-generation/README.md)
- [Tool execution infrastructure: validation, retries, timeouts and idempotency](../02-02-tool-execution-infrastructure/README.md)
- [Tool selection, execution feedback and result interpretation](../03-04-tool-selection-feedback/README.md)
- [Tool discovery, schema exposure and dynamic tool loading](../05-04-dynamic-tool-loading/README.md)
- [Tool-level security, permissions and policy enforcement](../06-06-tool-security-policy/README.md)

## Further reading

- Schick et al., "Toolformer: Language Models Can Teach Themselves to Use Tools", NeurIPS 2023.
- Model Context Protocol specification, tools section.
