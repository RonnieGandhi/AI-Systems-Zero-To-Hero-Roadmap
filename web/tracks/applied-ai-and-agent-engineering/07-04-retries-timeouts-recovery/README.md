# Retries, timeouts, cancellation and failure recovery

> Study notes · Applied AI & Agent Engineering · Chapter 7: Production AI Systems. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An agent calls a refund tool, the request times out and the runtime retries. If the first call had already committed, the customer is refunded twice. A timeout does not mean the call failed. It means the outcome is unknown, and a loop that treats unknown as failed will eventually duplicate something that cannot be undone.

## Mental model

Every remote call ends in one of three states: succeeded, failed with no effect, or unknown. Retrying is safe after a clean failure. After an unknown outcome it is safe only if the operation is idempotent. Everything else follows from three rules: deadlines flow downwards, cancellation flows downwards, and each side effect is recorded before it is attempted and after it resolves.

```mermaid
stateDiagram-v2
    [*] --> Planned
    Planned --> InFlight : intent journalled
    InFlight --> Succeeded : result received
    InFlight --> Failed : rejected before any effect
    InFlight --> Unknown : timeout or lost connection
    Unknown --> InFlight : retry with the same key
    Unknown --> Succeeded : lookup finds the effect
    Unknown --> Failed : lookup finds nothing and it cannot land late
    Unknown --> Escalated : cannot be determined
    Succeeded --> [*]
    Failed --> [*]
    Escalated --> [*]
```

## How it works

### Classify before you retry

| Class | Examples | Action |
|---|---|---|
| Rate limited | HTTP 429 | Wait as instructed by `Retry-After`, then retry |
| Transient, not applied | Connection refused, overloaded before processing | Retry with backoff |
| Outcome unknown | Timeout after send, connection lost mid-response | Retry if idempotent, otherwise look up what happened |
| Invalid request | Schema violation, unknown field | Do not resend unchanged, return the error to the model |
| Context too long | Length limit error | Trim or compact, then retry |
| Invalid model output | Unparseable or fails validation | Bounded repair that includes the validation error |
| Denied | Policy block, permission error | Do not retry, report or escalate |

There are two retry layers. Transport retries live in the client and the model never sees them. Semantic retries return the error to the model as an observation, so that it can change arguments or choose another tool, as in [tool selection and execution feedback](../03-04-tool-selection-feedback/README.md). Both need hard limits.

### Deadlines and timeouts

Give the run one deadline and pass the remaining time down. Each call timeout is the smaller of its own limit and what the run has left. A streaming model call needs separate limits for connection, first token, idle gap between chunks and total duration. A single total timeout is either too short for a long answer or too slow to notice a stalled stream.

Back off with jitter: sleep a random time between zero and `min(cap, base x 2^attempt)`. Do transport retries in one layer only, because three layers that each make three attempts can turn one request into twenty-seven. A retry budget, which caps retries as a share of first attempts, limits the load that retries can add during an outage.

### Idempotency keys and the journal

Derive the key from the logical operation (run, step and call), so that it stays the same across attempts, worker restarts and resumes. A fresh random key per attempt gives no protection. The receiving service stores the key with the outcome and returns that outcome on a repeat. [Tool execution infrastructure](../02-02-tool-execution-infrastructure/README.md) covers the service side. The runtime side is a journal:

```python
async def call_tool(call, tool, deadline, journal):
    key = f"{call.run_id}:{call.step_id}:{call.call_id}"
    previous = await journal.get(key)
    if previous and previous.status == "succeeded":
        return previous.result                  # replay, do not call again
    if previous and not tool.idempotent:
        return await tool.reconcile(key)        # an earlier attempt may have landed

    await journal.record(key, "intent", call.args)
    sent = previous is not None                 # an earlier worker may have sent it
    for attempt in range(tool.max_attempts):
        remaining = deadline - time.monotonic()
        if remaining < tool.min_useful_seconds:
            break
        sent = True
        try:
            async with asyncio.timeout(min(tool.timeout_seconds, remaining)):
                result = await tool.invoke(call.args, idempotency_key=key)
            await journal.record(key, "succeeded", result)
            return result
        except PermanentError as error:
            await journal.record(key, "failed", str(error))
            raise
        except (TimeoutError, TransientError):
            if not tool.idempotent:
                return await tool.reconcile(key)
            await asyncio.sleep(random.uniform(0, min(8.0, 0.5 * 2**attempt)))
    await journal.record(key, "unknown" if sent else "failed", None)
    raise OutcomeUnknown(key) if sent else DeadlineExceeded(key)
```

The snippet uses `asyncio.timeout`, which needs Python 3.11 or later. `reconcile` queries the target system for the effect and records what it finds. Finding nothing is conclusive only when the original request can no longer arrive or commit, because a slow request may land after the lookup. If you cannot establish that, treat the outcome as still unknown. When a tool offers neither idempotency nor a lookup, an unknown outcome goes to a person.

```mermaid
sequenceDiagram
    participant R as Agent runtime
    participant J as Journal
    participant T as Refund service
    R->>J: record intent with key k1
    R->>T: refund with key k1
    T->>T: commit refund
    T--xR: response lost
    R->>R: timeout, outcome unknown
    R->>T: retry with key k1
    T-->>R: stored result for k1
    R->>J: record success for k1
```

### Cancellation

When a user stops a run, propagate the signal everywhere: close the model stream so the server can free capacity (see [streaming responses, cancellation and client disconnect handling](../../ai-infrastructure-and-llm-systems/05-06-streaming-and-cancellation/README.md)), cancel tool calls that support it, cascade to subagents, remove queued work and release concurrency permits. Cancellation is a request, not a guarantee. It means no new work starts, while work already sent may still commit. Record that and tell the user what was done. In some runtimes, Python `asyncio` among them, cancellation arrives as an exception at an await point, so cleanup belongs in `finally` and the final journal write must be shielded from cancellation.

### Recovery after a crash

A new worker loads the journal, skips completed steps and reconciles intents that have no result. Persist model outputs too. A model call is not deterministic, so recomputing it on resume can produce a different plan and orphan actions already taken. [Checkpoints and durable state](../03-05-checkpoints-durable-state/README.md) covers what to store. Where a multi-step change cannot be completed, run a compensating action for each applied step.

## Worked example

### When retries help and when they hurt

[SIMULATED] Assume a run makes 12 tool calls and each fails transiently with probability 2%, independently.

```text
chance of at least one failure, no retries : 1 - 0.98^12          = 21.5%
per call still failing after 3 attempts    : 0.02^3               = 0.000008
chance of at least one, with retries       : 1 - (1 - 0.000008)^12 = 0.01%
```

The independence assumption is what makes retries look this good. In an outage every attempt fails, and load multiplies instead:

```text
attempts per original request = 3 (tool client) x 3 (step) x 3 (run) = 27
```

Also check the time budget. With a 10 second tool timeout, three attempts and backoff, one step can consume more than 30 seconds of a 60 second run deadline.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Transport retries | Recovery the model never notices | Hidden flakiness, multiplied load if layered |
| Returning errors to the model | It can take another route | Tokens, and a risk of looping |
| Short timeouts | Fast detection | More unknown outcomes and repeat attempts |
| Long timeouts | Fewer false timeouts | Stuck runs holding permits |
| Cancel immediately | Less wasted spend | Partial effects to reconcile |
| Stop at the next step boundary | Clean state | The user waits and cost continues |

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Duplicate side effects | No key, or a new key per attempt | Keys across attempts in the journal | Stable keys, reconcile before retry |
| Retry storm during an outage | Layered retries with no budget | Attempts per original request | One retry layer, retry budget, circuit breaker |
| Runs hang without errors | No idle timeout on the stream | Time since the last chunk | Add first-token and idle limits |
| Work continues after cancel | Signal not passed to subagents or queues | Spans that start after the cancel event | One cancellation token per run, checked before each step |
| Resumed run repeats actions | Model output recomputed or results not journalled | Plan before and after restart | Persist decisions and results |
| Same failing call repeated | Error text gives the model no guidance | Identical calls in one run | Structured errors that say whether to retry, plus a loop limit |

## Build it yourself

Write a fake tool that commits and then drops the response on one call in ten.

1. Retry naively and count duplicate effects.
2. Add stable idempotency keys, then a variant where the tool only supports lookup.
3. Kill the process between recording the intent and recording the result, then resume.
4. Cancel a run while a call is in flight and check what the journal says.

Measure duplicates, outcomes left unknown and time to finish.

## Check your understanding

1. **Why is a timeout different from a failure?** The request may have been applied before the response was lost.
2. **Why derive the idempotency key from the logical step?** Retries and resumed workers must be recognised as the same operation.
3. **Which timeouts does a streaming model call need?** Connection, first token, idle gap and total.
4. **Why retry in only one layer?** Attempts multiply across layers.
5. **What does cancellation guarantee?** That no new work starts, not that started work is undone.
6. **Why persist model outputs for resume?** Re-running the call may give a different decision from the one already acted on.

## Related topics

- [Tool execution infrastructure: validation, retries, timeouts and idempotency](../02-02-tool-execution-infrastructure/README.md)
- [Long-running tasks: checkpoints, resume and durable state](../03-05-checkpoints-durable-state/README.md)
- [Rate limiting, concurrency control and provider fallbacks](../07-05-rate-limiting-fallbacks/README.md)
- [Natural-language workflow engines and durable execution](../08-01-workflow-engines/README.md)
- [Agent state machines, execution graphs and transition control](../05-05-agent-state-machines/README.md)
- [Streaming responses, cancellation and client disconnect handling](../../ai-infrastructure-and-llm-systems/05-06-streaming-and-cancellation/README.md)

## Further reading

- Amazon Builders' Library, "Timeouts, retries, and backoff with jitter".
- Michael Nygard, "Release It!", Pragmatic Bookshelf.
