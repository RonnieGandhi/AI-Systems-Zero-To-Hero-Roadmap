# Tool selection, execution feedback and result interpretation

> Study notes · Applied AI & Agent Engineering · Chapter 3: Single-Agent Architecture. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A customer asks where their order is. The agent calls a ticket search instead of an order search, gets an empty list and replies that no such order exists. The call was valid and the tool worked, yet the answer was wrong twice: the wrong tool was chosen, and "nothing found here" was read as "nothing exists".

## Mental model

Each tool call is a small experiment. The agent forms a question, picks an instrument and reads the result. It can fail at three separate points:

1. **Selection.** Which tool, or none.
2. **Arguments.** Whether the call asks the intended question.
3. **Interpretation.** What the result does and does not establish.

Schema validation only protects the second, and only its form. A syntactically perfect call can still ask about the wrong customer.

## How it works

### What the model selects from

The model sees names, descriptions and parameter schemas, and predicts a call. Treat those strings as the interface documentation for a reader who has nothing else.

- Name tools for the job, not the backend: `find_orders_by_customer` rather than `query_v2`.
- Say when to use a tool and when to use a different one. "For delivery status. For complaints or refunds, use `search_tickets`."
- Remove overlap. Two tools that answer the same question guarantee inconsistent choices.
- Offer only what makes sense now. A refund tool can stay hidden until an order has been loaded.

Many APIs also let the caller force a particular tool or require that some tool is used. Force a tool when the workflow already knows the step, which removes selection as a source of error.

Schema design itself is covered in [Function calling and robust tool-schema design](../02-01-tool-schema-design/README.md). With hundreds of tools, you need to retrieve or group them before the model chooses, which is the subject of [Tool discovery, schema exposure and dynamic tool loading](../05-04-dynamic-tool-loading/README.md).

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

The `searched` block is what stops an empty result being over-read. It states the scope of the negative.

| Status | Meaning | Sensible next move |
|---|---|---|
| `ok` | Complete result | Use it |
| `ok_empty` | Query ran and matched nothing in scope | Widen scope or try another source |
| `partial` | Truncated, paginated or some sources failed | Page on, narrow, or disclose the gap |
| `invalid_request` | Arguments rejected | Fix the arguments |
| `denied` | Not permitted | Explain or escalate, never work around |
| `transient_error` | Safe to retry, runtime has given up | Try later or use another route |
| `unknown_outcome` | A write may or may not have happened | Check state before anything else |

`unknown_outcome` deserves care. A timeout on a write is not a failure, because the server may have completed it. Retrying is only safe when the server honours an idempotency key or the operation is idempotent by nature, as described in [Tool execution infrastructure: validation, retries, timeouts and idempotency](../02-02-tool-execution-infrastructure/README.md).

### Classify in the runtime

```mermaid
flowchart TB
    X["Execute tool"] --> C{"What happened?"}
    C -->|"transient, read only"| R["Retry with backoff<br/>(no model call)"]
    R --> X
    C -->|"retries exhausted"| D
    C -->|"timeout on a write"| V["Read back state by<br/>idempotency key"]
    C -->|"success"| S["Shape: status, scope,<br/>truncation marker"]
    C -->|"rejected or denied"| D["Error status and<br/>actionable message"]
    V --> S
    S --> M["Observation to model<br/>(data, not instructions)"]
    D --> M
```

Error messages are prompts. "400 Bad Request" teaches nothing. "start_date must be ISO 8601, got 'last Tuesday'" usually gets a correct second attempt.

### Interpreting results

Common misreadings are predictable, so handle them in the envelope:

- **Missing against absent.** A filtered or paginated query proves less than it appears to.
- **Units and time zones.** Put them in field names, such as `amount_minor_units` and `created_at_utc`.
- **Stale data.** Include when the value was read and from which system.
- **Text that gives orders.** A ticket body or web page is content to reason about. It has no authority, a point developed in [Prompt injection and untrusted-content handling](../06-05-prompt-injection/README.md). The model may still obey it, so labelling it is not enough and actions stay gated in code.

For writes, verify the postcondition. After updating an address, read the record back. A success code from an intermediate service is not the same as the intended state.

## Worked example

### Reading a selection confusion matrix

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

The single accuracy figure hides the problem. Most of the damage is one confusion: 18 of the 30 errors are order questions sent to the ticket tool, which points at those two descriptions. Fix that pair, rerun the same cases and check that the other rows did not get worse.

Score arguments separately, and count unnecessary calls, since a correct tool used three times costs latency and context.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Many narrow tools | Clear purpose and tight validation | Bigger tool list and more selection errors |
| Few broad tools with a mode parameter | Short list | Ambiguity moves into the arguments |
| Forced tool choice | Deterministic step | Loses the option to ask or decline |
| Rich envelopes | Fewer misreadings | More tokens per result |
| Runtime retries | Cheaper and faster recovery | The model does not learn the dependency is unhealthy |

If two tools are confused often and their permissions match, merge them. If one tool is called with contradictory arguments, split it.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Wrong tool for a whole class of question | Overlapping descriptions | Confusion matrix by class | Rewrite both descriptions with exclusions |
| "Not found" for things that exist | Scope or pagination not reported | Envelope on the failing call | State scope and totals |
| Same invalid arguments repeatedly | Error text does not say what is valid | The exact error returned | Name the field, the rule and an example |
| Duplicate records after timeouts | Writes retried blindly | Idempotency support | Key writes and read back |
| Agent obeys text inside a document | Results treated as instructions | Trace from document to action | Mark provenance and gate actions in code |

## Build it yourself

Build an agent with `search_orders`, `search_tickets` and `get_order`, plus 30 labelled questions, some of which need no tool.

1. Record the confusion matrix with deliberately vague descriptions, then with precise ones.
2. Make `search_orders` return only one page, without saying so, and count wrong "does not exist" answers.
3. Add the envelope and repeat.
4. Inject a timeout on a write after it succeeds and confirm the agent reads back before retrying.

## Check your understanding

1. **What are the three places a tool call can go wrong?** Choosing the tool, forming the arguments and interpreting the result.
2. **Why report the searched scope in an empty result?** An empty result is only evidence about what was searched.
3. **Why is a write timeout not a failure?** The server may have applied the change before the response was lost.
4. **When would you force tool choice?** When the workflow already determines the step and free choice only adds risk.
5. **Why keep transient retries out of the model loop?** The model adds no useful decision, and every attempt costs tokens and history.
6. **What does a confusion matrix show that accuracy does not?** Which specific pairs are confused, and therefore which descriptions to change.

## Related topics

- [Function calling and robust tool-schema design](../02-01-tool-schema-design/README.md)
- [Tool execution infrastructure: validation, retries, timeouts and idempotency](../02-02-tool-execution-infrastructure/README.md)
- [Tool discovery, schema exposure and dynamic tool loading](../05-04-dynamic-tool-loading/README.md)
- [Prompt injection and untrusted-content handling](../06-05-prompt-injection/README.md)
- [Tool-level security, permissions and policy enforcement](../06-06-tool-security-policy/README.md)

## Further reading

- Patil et al., "Gorilla: Large Language Model Connected with Massive APIs", arXiv, 2023.
- Schick et al., "Toolformer: Language Models Can Teach Themselves to Use Tools", NeurIPS 2023.
