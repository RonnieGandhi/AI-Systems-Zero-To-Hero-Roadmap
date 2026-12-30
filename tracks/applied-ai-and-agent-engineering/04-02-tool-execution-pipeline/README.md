# The tool execution pipeline: validation, deadlines and result envelopes

> Study notes · Applied AI & Agent Engineering · Chapter 4: Actions and Side Effects. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A model asks for a log search with no time range. The query runs for minutes, holds a worker, returns a result far larger than the context can take and is silently cut in the middle of a record. Nothing in the tool was broken. The code between the model's request and the tool had no schema check, no deadline, no size limit and no way to say that the answer was incomplete.

## Mental model

A model's tool call is an untrusted **intent**. The executor is the only component that turns intents into effects. It works as a pipeline of stages, each of which can refuse, and it always ends by returning exactly one envelope for the call id it was given.

Three properties are worth holding to:

1. **Cheap and safe checks come first.** Nothing touches the outside world until parsing, validation and authorisation have passed.
2. **Every resource has a bound.** Time, concurrency, result size and, for generated code, CPU, memory and network.
3. **Every exit is an envelope.** Rejection, crash, timeout and success all produce a structured result that says how much is known.

## How it works

### The stages

```text
resolve tool -> parse arguments -> validate schema -> validate meaning -> authorise
  -> approval if required -> claim idempotency key -> execute with deadline
  -> classify outcome -> record -> shape and bound the result
```

```mermaid
flowchart TB
    M["Model call<br/>(untrusted)"]
    subgraph ex["Executor (trusted)"]
        V{"Known tool and<br/>valid arguments?"}
        P{"Authorised for this<br/>principal and resource?"}
        Q{"Slot free and<br/>time left?"}
        X["Invoke with deadline"]
        C["Classify outcome"]
        E["Envelope, size bounded"]
    end
    T["Tool or dependency"]
    S["Result store"]
    M --> V
    V -->|"no"| E
    V -->|"yes"| P
    P -->|"no"| E
    P -->|"yes, or approved"| Q
    Q -->|"no"| E
    Q -->|"yes"| X
    X --> T
    T -->|"response, error or silence"| C
    C --> E
    C -->|"full output"| S
    E -->|"result for the same call id"| M
```

### Dispatch and validation

Resolve the name against the set of tools exposed on that model call, and check the arguments against the definition version the model saw. Treat an unknown name as a rejected call with a helpful message, not as an exception. [Large tool catalogues](../04-05-large-tool-catalogues/README.md) covers the case where the set changes during a run.

Validation has layers, and each catches what the one above cannot:

| Layer | Example check | Failure returned |
|---|---|---|
| Parse | Arguments are one well-formed JSON object | `invalid_request` with the parse position |
| Schema | Types, required fields, enums, no extra properties | `invalid_request` naming the field |
| Meaning | Currency matches the order, date range is ordered and bounded | `invalid_request` with the rule |
| Ownership | The order belongs to this principal | `denied` |
| Policy | This agent may refund up to a limit | `denied`, or an approval request |

Do not silently repair arguments. Coercing `"12.50"` into minor units means the executor is guessing about money. Reject, explain and let the model produce a corrected call, with a cap on attempts.

Authorisation uses the identity of the session, never anything the model supplied. The rules themselves belong to [policy enforcement at the tool boundary](../08-06-tool-security-policy/README.md). A call that needs a person is persisted and released, following [approval as a protocol](../04-07-approval-protocol/README.md).

### Deadlines

Give the run one deadline and pass the remaining time down. Each call timeout is the smaller of the tool's own limit and what the run has left. Do not start a write that has too little time to finish, because a call you abandon halfway is the worst case.

A timeout stops your waiting. It does not necessarily stop the work. Where the dependency accepts a deadline or a cancel request, send it. Where it does not, the operation may complete after you gave up. So a timeout on a read is a failure, while a timeout on a write that was sent is an **unknown outcome**. [Idempotency and unknown outcomes](../04-03-idempotency-unknown-outcomes/README.md) owns what happens next, including whether to retry. Service-wide retry budgets and circuit breakers belong to [deadlines and degraded modes](../09-04-deadlines-retries-degraded-modes/README.md).

### Resource limits

- **Concurrency per tool and per tenant.** A slow dependency must not take every worker. When the slots are full, refuse quickly or queue with a bounded length and a wait that counts against the deadline.
- **Query bounds.** Require time windows, page sizes and row limits in the schema, and clamp them in code. Tell the model when you clamped.
- **Response bytes.** Stop reading a response that passes a hard limit, instead of buffering all of it and trimming later. This cap on what you fetch is separate from, and larger than, the cap on what enters the context.
- **Generated code and shell commands.** Run them in a [sandbox](../08-03-sandboxed-execution/README.md) with CPU, memory, process and output limits and no ambient credentials.

None of these limits stops a permitted call from doing the wrong thing within them.

### The result envelope

The executor, not the tool, owns the outer shape, so that every tool reports status the same way. The status values are those in [tool interfaces](../04-01-tool-schema-design/README.md).

```json
{
  "call_id": "c3",
  "status": "partial",
  "retryable": false,
  "data": [{"ts": "2026-03-02T10:14:03Z", "level": "error", "msg": "handshake failed"}],
  "truncation": {"returned": 50, "matched": 1840, "cursor": "p2", "reason": "size_limit"},
  "source": {"system": "logs", "read_at": "2026-03-02T10:20:00Z"},
  "effect_id": null
}
```

`status` says what is known, `retryable` says whether the same call may help, `truncation` says what is missing and `effect_id` names what was changed, when something was. A free string such as "error: something went wrong" forces the model to guess all four.

Tool output is data from outside. Put it inside the `data` field, escaped by your serialiser, so that it cannot forge envelope fields. That protects the structure only. The model can still read and obey text inside the field, which is why [injection defences](../08-02-prompt-injection/README.md) act on what happens next.

### Truncation

Truncate on structure, never by cutting a string of bytes in half. Drop whole records, keep the fields the next decision needs and say how many were left out. For logs and command output, the end often holds the error, so keep the head and the tail and mark the gap. For large artefacts, store the full output and return a handle that a read tool can page through under the same authorisation.

```python
import json

def bounded(records, matched, limit_chars, store):
    kept, used = [], 0
    for record in records:
        size = len(json.dumps(record))
        if used + size > limit_chars:
            break
        kept.append(record)
        used += size
    envelope = {"status": "ok" if kept else "ok_empty", "data": kept}
    if len(kept) < matched:
        envelope["status"] = "partial"
        envelope["truncation"] = {
            "returned": len(kept),
            "fetched": len(records),
            "matched": matched,
            "full_result": store(records),  # handle, access checked on read
        }
    return envelope
```

Here `matched` is the number the source reported, which can exceed the number of records fetched. The handle only holds what was fetched, which is why the envelope reports `fetched` as well. A single record larger than the limit yields a `partial` result with no data, which is honest and better than a broken fragment.

### Long-running tools

Work that takes minutes, such as an export or a build, should not hold a worker or a user's request. Return `pending` with a job id, then offer a status tool or resume the run from a completion event. Make submission idempotent like any other write, and give the job its own deadline and owner, so that an abandoned run does not leave it running. Polling by the model costs a model call per check, so event-driven resumption is usually cheaper.

## Worked example

[SIMULATED] Assume a tool has 20 concurrency slots, calls arrive at 8 per second and a healthy call holds a slot for 0.5 seconds. The dependency then slows so that every call runs into its timeout.

```text
slots in use, healthy           = 8 x 0.5  = 4
slots demanded, timeout 30 s    = 8 x 30   = 240, all 20 are taken in 2.5 s
slots demanded, timeout 2 s     = 8 x 2    = 16, the limit still holds
```

With the long timeout, one slow dependency takes all of its slots almost at once, and without a per-tool limit it would take everyone's. A short timeout keeps capacity but turns more slow writes into unknown outcomes. Pick it from the tool's real latency and what a wrong guess costs.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Inline execution | Simple and fast | Work is lost if the process dies |
| Queue and durable workers | Survives restarts, smooths bursts | Asynchronous results and more moving parts |
| Strict rejection | No guessed arguments | An extra model turn to correct |
| Lenient coercion | Fewer turns | Silent changes of meaning |
| Short timeouts | Frees capacity early | More false failures and unknown outcomes |
| Small result limit | Cheaper, focused context | More paging and missed evidence |
| Full result behind a handle | Nothing lost | Storage, expiry and access control to run |

Start with strict validation and explicit truncation. Move a tool to durable workers when its duration or its effect makes losing it unacceptable.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Agent says success, nothing happened | Error returned as ordinary text | Result shape the model saw | Explicit status in every result |
| Confident answer from half the data | Silent truncation | Size of raw result against returned | Truncation block with counts |
| Every tool slows at once | One dependency holding all workers | In-flight calls by tool | Per-tool concurrency limits |
| Work outlives the run | Deadline not passed down, jobs unowned | Calls active after the run ended | Propagate deadlines, expire jobs |
| Follow-up request rejected by the model API | A call id without a result | Calls against results in history | Return an envelope on every exit path |
| Valid-looking call hits another customer | Ownership not checked | Resource owner against principal | Check ownership in code |

## Build it yourself

Build an executor with three tools: a fast read, a slow search and a write to a fake service.

1. Implement the stages and return an envelope from every path, including an exception inside the tool.
2. Inject failures: malformed JSON, another user's resource id, a dependency that never answers, a result a hundred times the limit and a tool output that imitates an envelope.
3. Saturate the slow tool and check that the fast one still responds.

Measure which stage rejected each bad call, how long slots stayed occupied and whether any response reached the model without a status.

## Check your understanding

1. **Why validate meaning as well as schema?** A well-typed value can still be wrong, such as a currency that does not match the order.
2. **Why not repair bad arguments in the executor?** Repair guesses the intent, and a wrong guess becomes a real effect.
3. **What does a timeout guarantee?** Only that you stopped waiting, not that the work stopped.
4. **Why truncate on record boundaries?** A cut fragment can be misread, and the model needs to know what is missing.
5. **Why should the executor own the envelope?** Status then means the same thing for every tool.
6. **What does putting output in a `data` field not protect against?** The model following instructions written inside it.

## Related topics

- [Tool interfaces as API design: names, schemas, errors and result shaping](../04-01-tool-schema-design/README.md)
- [Idempotency and unknown outcomes: retrying an action without repeating its effect](../04-03-idempotency-unknown-outcomes/README.md)
- [Sandboxed execution: process, container and microVM isolation](../08-03-sandboxed-execution/README.md)
- [Harness design: the policy and verification layer around the loop](../05-07-harness-architecture/README.md)
- [Deadlines, retry budgets, circuit breakers and degraded modes](../09-04-deadlines-retries-degraded-modes/README.md)

## Further reading

- Brooker, "Timeouts, retries, and backoff with jitter", Amazon Builders' Library.
- Nygard, "Release It!", Pragmatic Bookshelf.
