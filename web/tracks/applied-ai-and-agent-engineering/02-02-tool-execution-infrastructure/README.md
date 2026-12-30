# Tool execution infrastructure: validation, retries, timeouts and idempotency

> Study notes · Applied AI & Agent Engineering · Chapter 2: Tool Use, Retrieval & RAG. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A payment tool times out after the request has left your process. The loop retries, or the model simply asks again, and the customer is charged twice. The invariant to protect is that each intended side effect happens at most once, or the system knows that it does not know, however often the model, worker or network repeats itself.

## Mental model

A model's tool call is an untrusted **intent**. The executor is the only component that turns intents into effects, and it treats each call as a small state machine with a durable record. The important state is **unknown**: the request may or may not have happened. Systems that only model success and failure turn unknown into a retry and a duplicate.

## How it works

### The pipeline

```text
parse arguments -> validate schema -> validate meaning -> authorise
  -> approval if required -> claim idempotency key -> execute with deadline
  -> classify outcome -> record -> return a compact result
```

Validation covers more than types: ranges, currency matching the order, the resource belonging to this principal. Authorisation uses the identity of the session, never anything the model supplied, as covered in [tool-level security](../06-06-tool-security-policy/README.md). A rejected call returns a structured error so the model can correct itself, with a cap on how often.

### Idempotency

The key must identify the intended effect. Persist the model's call first and derive the key from the run id and the call's sequence number in that run. A replay after a crash then reuses the same key. A hash of the arguments alone would merge two legitimate identical transfers into one.

That key covers replays of one persisted call, whether a worker or the network repeats it. It does not cover the model asking again, because a new call gets a new number. Guard that separately: report an unknown outcome as not retryable, refuse a matching write while an earlier one is unresolved and enforce business rules such as one refund per order line.

The downstream service should store the key with its result and reject the same key with different arguments. If it has no idempotency support, give it a unique client reference you can query later, or do not retry that operation automatically.

```python
def execute(call, ctx):
    tool = registry[call.name]
    args = tool.validate(call.arguments)
    ctx.policy.authorise(ctx.principal, tool, args)
    # an approval gate, for tools that need one, goes here

    key = f"{ctx.run_id}:{call.seq}"
    record = ledger.claim(key, fingerprint(tool.name, args))  # atomic insert or read
    if record.done:
        return record.result                      # replay, no second effect
    if record.leased_elsewhere:
        return error("in_progress", retryable=True)
    if record.unknown:                            # includes an expired lease
        return tool.reconcile(key, args)          # ask downstream what happened

    ambiguous = False
    for attempt in range(tool.max_attempts):
        try:
            result = tool.invoke(args, key, timeout=ctx.remaining(tool.timeout))
            return ledger.finish(key, result)
        except Rejected as exc:                   # this attempt refused for good
            if ambiguous and not tool.read_only:
                break                             # an earlier attempt may have applied
            return ledger.finish(key, error(exc.code, retryable=False))
        except NotApplied:                        # definitely not applied, transient
            backoff_with_jitter(attempt)
        except OutcomeUnknown:                    # sent, no answer
            ambiguous = True
            if not tool.safe_to_repeat:           # downstream cannot deduplicate
                break
            backoff_with_jitter(attempt)
    if ambiguous and not tool.read_only:
        ledger.mark_unknown(key)                  # a new call would get a new key
        return error("outcome_unknown", retryable=False)
    return ledger.release(key, error("unavailable", retryable=True))
```

The helpers are yours to implement. Once any attempt at a write is ambiguous, a later error cannot turn it back into a clean failure, so the record stays unknown until reconciliation.

```mermaid
stateDiagram-v2
    [*] --> Received
    Received --> Rejected : invalid or denied
    Received --> Claimed : key inserted
    Claimed --> Executing : lease held
    Executing --> Succeeded : response
    Executing --> Failed : permanent error
    Executing --> Claimed : transient, not applied
    Executing --> Unknown : timeout after send or lease expired
    Unknown --> Reconciling : query downstream
    Reconciling --> Succeeded : effect found
    Reconciling --> Claimed : effect absent
    Reconciling --> Escalated : cannot determine
    Rejected --> [*]
    Succeeded --> [*]
    Failed --> [*]
    Escalated --> [*]
```

A crashed worker leaves a record in `Executing`. A lease with an expiry lets another worker take over, and it must treat that record as unknown rather than fresh.

A lookup that finds no effect is not proof that none will happen, because the original request may still be in flight. Move from reconciling back to claimed only when the downstream deduplicates on the same key, or after it can no longer apply the first request.

### Deadlines and retries

Give each tool its own timeout and pass the remaining run deadline downward, so you never wait on a call past the request it serves. Cancelling on your side does not undo work already accepted.

Retry in one layer only. Use exponential backoff with jitter, honour retry hints on rate limits and keep a retry budget so a failing dependency is not buried. A circuit breaker returns a fast "unavailable" while it recovers, and the model can then tell the user instead of looping.

### Approvals and long-running tools

A call that waits for human approval may wait for hours. Persist it and release the worker. Bind the approval to the exact tool and arguments, for example by hashing them, so that a changed amount needs a new approval. When execution finally happens, validate and authorise **again**: the order may have shipped or the user's role may have changed since the request was made. Give pending approvals an expiry.

Work that runs for minutes, such as an export or a build, should not keep a worker or the user's request waiting. Return a job id at once, offer a status tool or resume the run from a completion event, and make submission idempotent like any other write. Polling by the model costs a call per check, so event-driven resumption is usually cheaper.

### Isolation and limits

Cap concurrency per tool so a slow dependency cannot take every worker. Cap result size before it enters the context. Run generated code and shell commands in a [sandbox](../05-07-sandboxed-execution/README.md) with no ambient credentials.

## Worked example

[SIMULATED] A dependency is down. Assume the HTTP client, the tool wrapper and the agent loop each make up to 3 attempts.

```text
stacked retries:   3 x 3 x 3 = 27 requests per intended call
one retry layer:   3 requests per intended call
```

At 27 times the normal load, a dependency trying to recover receives its worst traffic exactly when it can handle the least.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Inline execution | Simple, low latency | Work lost if the process dies |
| Queue and durable workers | Survives restarts, smooths bursts | Asynchronous results and more moving parts |
| Executor retries | Consistent policy, no tokens spent | Must classify errors correctly |
| Model decides to retry | Can change arguments | Slow, costly and may repeat effects |
| Durable ledger | Safe replay and audit | A write on every call |
| Fail closed on unknown | No duplicates from blind retries | Manual reconciliation |

Read-only tools are safe to repeat, within the retry budget. Spend the machinery on writes, and for money or deletion prefer to stop and reconcile.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Duplicate records or charges | Retry without a stable key, or the model asking again | Keys and matching calls in the ledger | Persist the call then derive the key, block repeats while unresolved |
| Legitimate second action ignored | Key built from arguments only | Key construction | Key on run and call sequence |
| Calls stuck in progress | Lease never expires | Age of claimed records | Expiring leases with reconciliation |
| Outage made worse | Retries stacked across layers | Requests per call at the dependency | One retry layer, budget and breaker |
| Agent says success, nothing happened | Error returned as ordinary text | Result shape the model saw | Explicit status field in every result |
| Effects after the user cancelled | No cancellation check before commit | Timeline of cancel and invoke | Check before effects and report partial work |

## Build it yourself

Write a fake payment service that honours idempotency keys and sometimes applies a charge and then drops the response.

1. Build the executor with an in-memory ledger, then move the ledger to a database with a unique key.
2. Inject dropped responses, duplicate calls and a worker killed between invoke and record.
3. Count charges per intended payment. It should never exceed one.
4. Remove the idempotency key and repeat to see the duplicates the design prevents.

## Check your understanding

1. **Why is a timeout different from a failure?** The request may have been applied, so repeating it can duplicate the effect.
2. **What should an idempotency key identify?** One intended effect, stable across retries and replays.
3. **Why persist the call before executing it?** After a crash the same call and key can be recovered instead of regenerated.
4. **Why retry in only one layer?** Attempts multiply across layers.
5. **What if the downstream has no idempotency support?** Use a queryable client reference to reconcile, or do not retry automatically.
6. **Does cancellation roll back a tool call?** No. It stops further work, and completed effects need explicit compensation.

## Related topics

- [Function calling and robust tool-schema design](../02-01-tool-schema-design/README.md)
- [Long-running tasks: checkpoints, resume and durable state](../03-05-checkpoints-durable-state/README.md)
- [Retries, timeouts, cancellation and failure recovery](../07-04-retries-timeouts-recovery/README.md)
- [Tool-level security, permissions and policy enforcement](../06-06-tool-security-policy/README.md)
- [Sandboxed execution and isolated development environments](../05-07-sandboxed-execution/README.md)

## Further reading

- Brooker, "Timeouts, retries, and backoff with jitter", Amazon Builders' Library.
- Nygard, "Release It!", Pragmatic Bookshelf.
