# Idempotency and unknown outcomes: retrying an action without repeating its effect

> Study notes · Applied AI & Agent Engineering · Chapter 4: Actions and Side Effects. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An agent calls a refund tool, the request times out after it has left your process and the runtime tries again. If the first request had already committed, the customer is refunded twice. A timeout does not mean the call failed. It means the outcome is unknown, and a loop that treats unknown as failed will eventually duplicate something that cannot be undone.

## Mental model

Every remote call ends in one of three states: **succeeded**, **failed with no effect** or **unknown**. Retrying is safe after a clean failure. After an unknown outcome it is safe only if the system that performs the effect can recognise the repeat. Systems that model only success and failure turn unknown into a retry and a duplicate.

The invariant to protect is that each intended effect happens at most once, or the system knows that it does not know, however often the model, the worker or the network repeats itself. "Exactly once" is not something a network delivers. What you can build is repeated attempts plus deduplication at the place where the effect happens, and it holds only as long as that place remembers.

```mermaid
stateDiagram-v2
    [*] --> Planned
    Planned --> InFlight : intent recorded
    InFlight --> Succeeded : result received
    InFlight --> Failed : rejected before any effect
    InFlight --> Unknown : no answer or worker lost
    Unknown --> InFlight : resend, receiver deduplicates
    Unknown --> Succeeded : lookup finds the effect
    Unknown --> Failed : absent and cannot land late
    Unknown --> Escalated : cannot be determined
    Succeeded --> [*]
    Failed --> [*]
    Escalated --> [*]
```

## How it works

### Classify before you retry

| Class | Examples | Action |
|---|---|---|
| Rate limited | HTTP 429 from a service that rejects before processing | Wait as the response instructs, then retry |
| Transient, not applied | Connection refused, shed before processing | Retry with backoff |
| Outcome unknown | Timeout after send, connection lost mid-response, many server errors | Resend if the receiver deduplicates, otherwise look up what happened |
| Invalid | Schema or business rule violation | Do not resend unchanged, return the error to the model |
| Denied | Policy or permission error | Do not retry, report or escalate |

Which errors prove that nothing happened is a property of each dependency. A generic server error may arrive after the commit. When in doubt, classify as unknown.

### What the key identifies

An idempotency key must identify one **intended effect** and stay the same across attempts, worker restarts and resumes. Persist the model's call first, then derive the key from the run id and the call's sequence number in that run. A fresh random key per attempt gives no protection. A hash of the arguments alone merges two legitimate identical transfers into one.

That key covers replays of one persisted call. It does not cover the model asking again, because a new call gets a new number. Guard that separately: report an unknown outcome as not retryable, refuse a matching write while an earlier one is unresolved and enforce business rules such as one refund per order line.

### What the receiver must do

Deduplication lives in the system that performs the effect, and your ledger cannot replace it. That system should:

- Record the key **atomically with the effect**, for example in the same database transaction. A separate write leaves a gap in which a crash produces an effect without a record.
- Store a fingerprint of the arguments and reject the same key with different ones.
- Handle a duplicate that arrives while the first is still running, by waiting or answering "in progress".
- Return the stored result on a repeat, and publish how long it keeps keys. A resend after that window is a new operation.

Without idempotency support, send a unique client reference that you can query later, or do not retry the operation automatically. Operations that set a value, such as "set the address to X", are naturally repeatable, but a late repeat can still overwrite a newer change unless the write carries a version precondition.

A local change plus a message cannot be made atomic by retrying. The transactional outbox pattern commits both to one database, then a relay publishes the message at least once and the consumer deduplicates.

### The ledger and the executor

The executor records each call before acting. This is the effect-handling part of [the execution pipeline](../04-02-tool-execution-pipeline/README.md).

```python
def execute_effect(call, tool, args, ctx):
    key = f"{ctx.run_id}:{call.seq}"
    record = ledger.claim(key, fingerprint(tool.name, args),
                          block_if_unresolved=not tool.read_only)   # one atomic step
    if record.done:
        return record.result                        # replay, no second effect
    if record.blocked:                              # a matching earlier call is unresolved
        return envelope("unknown_outcome", error="earlier_attempt_unresolved",
                        retryable=False)
    if record.leased_elsewhere:
        return envelope("pending")
    if record.unknown:                              # includes an expired lease
        return tool.reconcile(key, args)            # records what it finds

    ambiguous = False
    for attempt in range(tool.max_attempts):
        if ctx.remaining(tool.timeout) < tool.min_useful_seconds:
            break
        try:
            result = tool.invoke(args, key, timeout=ctx.remaining(tool.timeout))
            return ledger.finish(key, result)
        except Rejected as exc:                     # this attempt refused for good
            if ambiguous and not tool.read_only:
                break                               # an earlier attempt may have applied
            return ledger.finish(key, envelope("invalid_request", error=exc.code,
                                               retryable=False))
        except NotApplied:                          # definitely not applied, transient
            backoff_with_jitter(attempt)
        except OutcomeUnknown:                      # sent, no usable answer
            ambiguous = True
            if not tool.safe_to_repeat:             # receiver cannot deduplicate
                break
            backoff_with_jitter(attempt)
    if ambiguous and not tool.read_only:
        ledger.mark_unknown(key)
        return envelope("unknown_outcome", retryable=False)
    return ledger.release(key, envelope("transient_error", retryable=True))
```

The helpers are yours to implement. Once any attempt at a write is ambiguous, a later error cannot turn it back into a clean failure.

```mermaid
sequenceDiagram
    participant R as Agent runtime
    participant L as Ledger
    participant T as Refund service
    R->>L: claim key k1 with a lease
    R->>T: refund with key k1
    T->>T: commit refund and key k1 together
    T--xR: response lost
    R->>R: timeout, outcome unknown
    R->>T: resend with key k1
    T-->>R: stored result for k1
    R->>L: record success for k1
```

### Reconciliation

Reconciliation asks the receiving system what happened, by key or client reference.

A lookup that finds nothing is **not** proof that nothing will happen, because the original request may still be queued or in flight. Call it failed only when the first request can no longer apply, for instance because the receiver enforces a request expiry that has passed. Resend only when the receiver deduplicates on the same key. If neither holds, the outcome stays unknown and goes to a person.

Run reconciliation as a background job too, not only when the run asks. Alert on the age of the oldest unknown record, and tell the user "I do not know yet whether the refund went through" rather than choosing an answer.

### Crashes, leases and cancellation

A crashed worker leaves a claimed record. A lease with an expiry lets another worker take over, and it must treat that record as unknown rather than fresh. A lease does not stop the original worker, which may only be paused, from sending late. Only the receiver's deduplication or version check does that.

Persist model outputs as well. A model call is not deterministic, so recomputing it on resume can produce a different plan, with new keys, and orphan actions already taken. [Checkpoints and durable state](../05-04-checkpoints-durable-state/README.md) covers what to store.

Cancelling a run means no new work starts. Work already sent may still commit, so record its outcome before closing the run, as covered in [cancellation and steering](../05-05-cancellation-and-steering/README.md). Undoing what did commit is [compensation](../04-04-previews-and-compensation/README.md), a new action with its own key.

## Worked example

[SIMULATED] Assume a run makes 12 tool calls, each safe to repeat, and each attempt fails transiently with probability 2%, independently.

```text
chance of at least one failure, no retries : 1 - 0.98^12           = 21.5%
per call still failing after 3 attempts    : 0.02^3                = 0.000008
chance of at least one, with retries       : 1 - (1 - 0.000008)^12 = 0.01%
```

Independence is what makes retries look this good. In an outage every attempt fails, and if the HTTP client, the tool wrapper and the agent loop each make 3 attempts, one intended call becomes 3 x 3 x 3 = 27 requests. Retry in one layer and leave budgets and breakers to [deadlines and degraded modes](../09-04-deadlines-retries-degraded-modes/README.md).

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Executor retries | Consistent policy, no tokens spent | Errors must be classified correctly |
| Model decides to retry | Can change arguments | New key, so it may repeat effects |
| Durable ledger | Safe replay and audit | A write on every call |
| Fail closed on unknown | No duplicates from blind retries | Manual reconciliation and a waiting user |
| Short timeouts | Fast detection | More unknown outcomes |
| Long key retention | Late repeats are still caught | Storage and cleanup |

Reads are safe to repeat within a budget. Spend this machinery on writes, and for money or deletion prefer to stop and reconcile.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Duplicate charges | No stable key, or a new key per attempt | Keys across attempts | Persist the call, then derive the key |
| Duplicate after a reported unknown | Model issued a new call | Matching calls in the ledger | Block repeats while unresolved, add business rules |
| Legitimate second action ignored | Key built from arguments only | Key construction | Key on run and call sequence |
| Duplicate days later | Key expired at the receiver | Its retention against your resume delay | Reconcile before resending old work |
| "Failed" action appears later | Empty lookup treated as proof | Time of lookup against time of commit | Keep unknown until it cannot land |
| Calls stuck in progress | Lease never expires | Age of claimed records | Expiring leases with reconciliation |
| Resumed run repeats actions | Model output recomputed | Plan before and after restart | Persist decisions and results |

## Build it yourself

Write a fake payment service that sometimes commits a charge and then drops the response.

1. Retry naively and count duplicates.
2. Add a ledger and stable keys, then a variant of the service that only supports lookup by reference.
3. Inject failures: kill the worker between send and record, delay a request so that it lands after a lookup and have the scripted model ask for the refund again.

Measure charges per intended payment, outcomes left unknown and time to resolve them.

## Check your understanding

1. **Why is a timeout different from a failure?** The request may have been applied before the response was lost.
2. **What should an idempotency key identify?** One intended effect, stable across retries and resumes.
3. **Why must the receiver record the key atomically with the effect?** Otherwise a crash can leave an effect that a repeat will not recognise.
4. **Why is an empty lookup inconclusive?** The original request may still arrive and commit.
5. **What does your ledger not protect against?** A request sent twice to a receiver that cannot deduplicate, for example by a paused worker that wakes up.
6. **Does cancellation roll back a call?** No. It stops further work, and completed effects need compensation.

## Related topics

- [The tool execution pipeline: validation, deadlines and result envelopes](../04-02-tool-execution-pipeline/README.md)
- [Previews, compensating actions and partial failure across multi-step changes](../04-04-previews-and-compensation/README.md)
- [Checkpoints, replay and resume across process restarts](../05-04-checkpoints-durable-state/README.md)
- [Execution state machines with guarded transitions](../05-03-agent-state-machines/README.md)
- [Deadlines, retry budgets, circuit breakers and degraded modes](../09-04-deadlines-retries-degraded-modes/README.md)

## Further reading

- Brooker, "Timeouts, retries, and backoff with jitter", Amazon Builders' Library.
- Nygard, "Release It!", Pragmatic Bookshelf.
