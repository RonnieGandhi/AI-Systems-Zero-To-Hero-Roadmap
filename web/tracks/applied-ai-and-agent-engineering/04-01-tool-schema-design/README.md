# Tool interfaces as API design: names, schemas, errors and result shaping

> Study notes · Applied AI & Agent Engineering · Chapter 4: Actions and Side Effects. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A customer asks where their order is. The agent calls a ticket search instead of the order search, gets an empty list and replies that no such order exists. The call was valid and the tool worked, yet the answer was wrong twice: the wrong tool was chosen, and "nothing found here" was read as "nothing exists". Both mistakes were decided by the interface, because all the model knows about your system is what its context says.

## Mental model

A tool definition is two things at once: documentation that persuades the model to choose correctly and a contract your code enforces. The model only **proposes** a call. Your runtime validates it, decides whether it is allowed and executes it. Design for a caller that is capable, literal, untrusted and unable to ask the author a question.

A call can go wrong at three separate points, and each has a different fix:

1. **Selection.** Which tool, or none. Names and descriptions decide this.
2. **Arguments.** Whether the call asks the intended question. Schemas shape this, but only its form. A syntactically perfect call can still ask about the wrong customer.
3. **Interpretation.** What the result does and does not establish. The shape of the result decides this.

## How it works

### The call loop

The application sends the conversation and a list of tool definitions. The model replies with text, one or more calls or both. Each call carries a tool name, JSON arguments and a call id. Your code runs them and appends results that reference those ids.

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
    A->>M: result for c2, denied, needs approval
    M-->>A: reply explaining the next step
```

By default nothing makes the model call a tool, so "I have refunded you" can appear with no call at all. Your execution records, not the text, say what happened.

One reply can contain several calls. Run independent reads concurrently. Be careful with writes: the model has not seen any of their results yet, so two calls that depend on each other may arrive as if they did not. Execute writes in a defined order, or reject the dependent one with an error that says to call it after the first result.

Answer **every** call id, including the ones you denied, skipped or cancelled. Many APIs reject a follow-up request that leaves a call without a result, and a model that sees no outcome may assume success.

### Names and descriptions drive selection

- Name tools for the job, not the backend: `find_orders_by_customer` rather than `query_v2`.
- Say when to use a tool and when to use a different one: "For delivery status. For complaints or refunds, use `search_tickets`." Many selection errors are between neighbours.
- Remove overlap. Two tools that answer the same question invite inconsistent choices.
- Offer only what makes sense now. A refund tool can stay hidden until an order has been loaded. Hiding is not access control, as [large tool catalogues](../04-05-large-tool-catalogues/README.md) explains.

Many APIs let the caller force a particular tool or forbid tools for a turn, with restrictions that vary by provider and mode. Use that control when the application already knows the next step, instead of asking in prose and hoping.

### A schema that constrains

Wrapper field names differ between providers. The argument description is JSON Schema, or a subset of it, in the common APIs and in the Model Context Protocol.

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

- **Put units and formats in names and descriptions**: `amount_minor`, `timeout_ms`, ISO 8601 timestamps with an offset.
- **Use enums** for anything the code branches on.
- **Never accept identity or authority as arguments.** Customer id, tenant and permissions come from the authenticated session. A model-supplied value is a request to impersonate.
- **Prefer references over free text.** Ask for an id returned by an earlier call, then verify that it belongs to this session.
- **Avoid invalid combinations.** Two tools are clearer than one tool with a `mode` field that changes which other fields matter.

Schema constraints may not all be enforced during generation, so [the execution pipeline](../04-02-tool-execution-pipeline/README.md) validates every call again.

### Granularity

A thin wrapper per REST endpoint forces the model to orchestrate joins and pagination, which wastes turns. A tool shaped around the task, such as "find recent orders with status", usually works better. Keep reads and writes separate so that permissions and retries can differ, and split dangerous actions into a [preview and a commit](../04-04-previews-and-compensation/README.md).

### Return outcomes, not just payloads

A raw payload forces the model to guess what happened. Wrap every result in a small envelope with an explicit status.

```json
{
  "status": "ok_empty",
  "searched": {"source": "orders", "customer_id": "c-104", "window_days": 30},
  "items": [],
  "note": "No orders in the last 30 days. Older orders are not included."
}
```

The `searched` block states the scope of the negative, which is what stops an empty result being over-read.

| Status | Meaning | Sensible next move |
|---|---|---|
| `ok` | Complete result | Use it |
| `ok_empty` | Query ran and matched nothing in scope | Widen the scope or try another source |
| `partial` | Truncated, paginated or some sources failed | Page on, narrow, or disclose the gap |
| `pending` | Accepted and not finished | Report it as in progress, not done |
| `invalid_request` | Arguments or a business rule rejected it | Change the call |
| `denied` | Not permitted | Explain or escalate, never work around |
| `transient_error` | Did not apply, and the runtime has given up retrying | Try later or use another route |
| `unknown_outcome` | A write may or may not have happened | Check state before anything else |

`unknown_outcome` must not look like a failure, because a model told that a refund failed will reasonably ask for it again. The mechanics behind it are in [idempotency and unknown outcomes](../04-03-idempotency-unknown-outcomes/README.md), and the runtime must enforce them whatever the model does with the message.

Errors are read as instructions on what to do next, so give a stable code, whether repeating can help and what to change:

```json
{"status": "invalid_request", "error": "amount_exceeds_order_total", "retryable": false,
 "message": "Amount 12500 is above the order total 1250. Check the units."}
```

Here `retryable: false` means that sending the same arguments again will not help. A corrected call may succeed. "400 Bad Request" teaches nothing, while "start_date must be ISO 8601, got 'last Tuesday'" usually gets a correct second attempt.

### What a result does not establish

- **Missing is not absent.** A filtered or paginated query proves less than it appears to. Report scope, totals and a cursor.
- **Values have an age.** Say when the value was read and from which system.
- **Accepted is not applied.** For writes, verify the postcondition by reading the record back where you can. A success code from an intermediate service is not the same as the intended state.
- **Result text has no authority.** A ticket body or web page may contain instructions from whoever wrote it. The model may still obey them, so a label is not enough and actions stay gated in code, as covered in [prompt injection](../08-02-prompt-injection/README.md).

### Changing tools safely

Tool definitions are part of the prompt. A reworded description can change behaviour, so version them in the [release unit](../01-05-prompt-release-units/README.md) and test selection before release. Adding an optional argument is usually safe. Changing the meaning of an existing one is not, so publish a new name.

## Worked example

[SIMULATED] Assume 200 labelled cases, each with one expected choice among two tools or no tool.

```text
                      chosen: orders   tickets   none   total
expected orders                   70        18      2      90
expected tickets                   3        65      2      70
expected none                      1         4     35      40

overall accuracy       = (70 + 65 + 35) / 200 = 85%
recall of orders       = 70 / 90             = 78%
precision of tickets   = 65 / (18 + 65 + 4)  = 75%
```

The single accuracy figure hides the problem. 18 of the 30 errors are order questions sent to the ticket tool, which points at those two descriptions. Fix that pair, rerun the same cases and check that the other rows did not get worse. Score arguments separately, and count unnecessary calls.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Many narrow tools | Precise permissions and tight validation | More calls, a longer list and more selection errors |
| Few broad tools with a mode | A short list | Ambiguity moves into the arguments |
| Task-shaped tools | Fewer steps | Less reuse, more tools to maintain |
| Strict enums | Predictable handling | New cases need a schema release |
| Free-text arguments | Flexibility | Parsing and injection risk |
| Full API response | Nothing is lost | Context bloat and leaked fields |
| Curated envelope | Focus and fewer misreadings | A missing field needs a change |

Design from the tasks users perform and start with a small set of clearly different tools. If two tools are confused often and their permissions match, merge them. If one tool is called with contradictory arguments, split it.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Wrong tool for a whole class of question | Overlapping descriptions | Confusion matrix by class | Rewrite both with exclusions, or merge |
| Invented ids | Free-text id with no source | Whether the id appeared in any result | Require ids from earlier calls and verify ownership |
| Off by a factor of 100 | Ambiguous units | Argument values against domain ranges | Units in the name and range checks |
| "Not found" for things that exist | Scope or pagination not reported | Envelope on the failing call | State scope and totals |
| Same invalid call repeated | Error does not say what is valid | The exact error returned | Name the field, the rule and an example, and cap repeats |
| Claims an action with no call | Text treated as evidence | Call log against reply | Confirm actions from execution records |
| Behaves differently after an edit | Description changed untested | Definition version | Evaluate selection before release |

## Build it yourself

Define `search_orders`, `search_tickets` and `get_order`, plus 30 labelled questions, some of which need no tool.

1. Record the confusion matrix with deliberately vague descriptions, then with precise ones.
2. Inject a failure: make `search_orders` return one page without saying so, and count wrong "does not exist" answers.
3. Add the envelope and repeat.
4. Return a bare "failed" for a rejected call and compare retry behaviour with a structured error.

## Check your understanding

1. **What are the three places a tool call can go wrong?** Choosing the tool, forming the arguments and interpreting the result.
2. **Why should tenant id never be an argument?** It is authority, and the model can be wrong or manipulated, so it must come from the session.
3. **Why report the searched scope in an empty result?** An empty result is only evidence about what was searched.
4. **Why validate if the provider enforces schemas?** Enforcement varies and business rules are not expressible in the schema.
5. **Why is `unknown_outcome` not `transient_error`?** The write may already have applied, so repeating it can duplicate the effect.
6. **What does a confusion matrix show that accuracy does not?** Which pairs are confused, and therefore which descriptions to change.

## Related topics

- [The tool execution pipeline: validation, deadlines and result envelopes](../04-02-tool-execution-pipeline/README.md)
- [Idempotency and unknown outcomes: retrying an action without repeating its effect](../04-03-idempotency-unknown-outcomes/README.md)
- [Large tool catalogues: discovery, on-demand loading and code as the calling interface](../04-05-large-tool-catalogues/README.md)
- [Typed outputs: constrained decoding, validation and bounded repair](../01-04-typed-outputs/README.md)
- [Policy enforcement at the tool boundary and decision audit trails](../08-06-tool-security-policy/README.md)

## Further reading

- Patil et al., "Gorilla: Large Language Model Connected with Massive APIs", arXiv, 2023.
- Schick et al., "Toolformer: Language Models Can Teach Themselves to Use Tools", NeurIPS 2023.
- Model Context Protocol specification, tools section.
