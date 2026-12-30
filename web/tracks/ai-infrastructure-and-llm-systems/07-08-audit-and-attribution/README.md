# Audit logging and usage attribution across tenants

> Study notes · AI Infrastructure & LLM Systems · Chapter 7: AI Platform Security & Multi-Tenancy. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A tenant disputes a usage figure, or an incident asks who called a particular adapter last week. Metrics are aggregated and debug logs are lossy, so neither can answer. The answer has to come from records written deliberately at the time, complete and hard to change quietly.

## Mental model

Keep two streams that look similar and behave differently.

**Audit events** answer who did what to which resource and what was decided. They serve security, so completeness and tamper evidence matter most. **Usage records** answer how much was consumed. They serve accounting, so they must be countable exactly once and reconcilable.

Three invariants apply. Every admitted attempt at a request ends in exactly one terminal record. Tenant and principal come from the verified credential. Records are appended, and corrections are new records rather than edits.

## How it works

### The record

```json
{
  "event_id": "req-7f3a:1:completed",
  "producer_seq": 88213,
  "time": "2026-03-04T10:15:22.481Z",
  "request_id": "req-7f3a",
  "attempt": 1,
  "kind": "terminal",
  "tenant": "tenant-a",
  "principal": "svc-summariser",
  "action": "model.invoke",
  "resource": "chat-small@14+triage-adapter@3",
  "decision": "allow",
  "policy_version": "p-112",
  "usage": {"input_tokens": 1840, "cached_input_tokens": 1536, "output_tokens": 212},
  "outcome": "completed"
}
```

Here `cached_input_tokens` is a subset of the input tokens. Prompt and completion text are absent. If content must be kept, it lives in a separately governed store and the record holds a reference.

Administrative actions need records too: artefact uploads, alias moves, policy changes, quota changes and every read of captured content.

### Getting it there exactly once

```mermaid
flowchart TB
    subgraph data["Data plane"]
        G["Gateway: decision<br/>and start event"]
        E["Engine: token counts"]
    end
    O["Durable outbox<br/>or log broker"]
    D["Consumer: dedupe<br/>by event id"]
    subgraph protected["Restricted audit boundary"]
        A["Append-only audit store<br/>with retention lock"]
    end
    H["External anchor for chain head<br/>(separate control)"]
    L["Usage ledger"]
    X["Reconcile: gateway<br/>against engine against ledger"]
    S["Sweeper closes orphans"]
    G --> O
    E --> O
    O -->|"at least once"| D
    O -.->|"redeliver on failure"| D
    D --> A
    D --> L
    A --> H
    L --> X
    G --> X
    E --> X
    A -->|"start with no end"| S
    S --> O
```

Exactly-once accounting is built from at-least-once delivery plus idempotent consumption keyed on `event_id`. The producer must persist the event before it can be lost, in a local outbox or a replicated log. An in-memory buffer drops records on the crash you most want to explain. A local outbox survives a process crash but not the loss of the node's disk. For administrative changes, write the audit record synchronously and refuse the change if the write fails.

A per-producer sequence number turns loss in the middle of a stream into a visible gap, though not loss at its end. Clocks differ between machines, so do not rely on timestamps alone for ordering.

### Streams that never finish

An engine can die halfway through a generation. Record a start event at admission and let a sweeper close orphans, using the token count the gateway relayed. The engine and gateway measure different things: tokens computed, including recomputation after preemption, and tokens delivered. Choose which one is billable and record both.

Retries and hedged requests make several attempts for one logical request. Key records by request and attempt, then apply a billing rule. Charging tenants once, and absorbing the platform's own retries, is usually the defensible choice.

### Tamper evidence

```python
import hashlib
import json


def chain(previous_hash, record):
    body = json.dumps(record, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256((previous_hash + body).encode()).hexdigest()


def verify(entries, genesis="0" * 64):
    head = genesis
    for record, stored_hash in entries:
        head = chain(head, record)
        if head != stored_hash:
            return False
    return True
```

A hash chain exposes edits and deletions in the middle. It does not expose a change by someone who also recomputes every later hash, and it cannot see truncation at the tail. Publish the head periodically to a system that the log writer cannot modify. Entries after the last published head stay unprotected, and no chain shows that a record was true when written. Operators whose actions are audited should not be able to delete the store, and reading it should itself be audited.

### Reconciliation

Run scheduled checks that state the invariants as queries. The simplest finds requests that started and never finished:

```sql
SELECT s.request_id, s.tenant, s.time
FROM events s
LEFT JOIN events t
  ON t.request_id = s.request_id AND t.attempt = s.attempt AND t.kind = 'terminal'
WHERE s.kind = 'start'
  AND t.request_id IS NULL
  AND s.time < now() - interval '1 hour';
```

Set the age threshold above your longest permitted request. Add checks for duplicate terminal records, gaps in producer sequences, gateway token counts that exceed engine counts and ledger totals that differ from the sum of deduplicated events. Each check needs an owner and a tolerance of zero or an explained number.

A dispute is then answerable: export that tenant's records, the weighting rule version and the reconciliation result for the period. Keep identifiers in audit records pseudonymous where you can, because their long retention can conflict with deletion obligations.

### Attributing shared GPU time

One engine step serves many tenants, so GPU seconds are not naturally per request. Allocate by weighted tokens, and state what happens to idle capacity: charge it to whoever reserved it, spread it across users or report it as platform overhead. The [capacity and cost notes](../06-08-capacity-planning-cost/README.md) develop this model.

## Worked example

### Weights change the bill

[SIMULATED] In one GPU hour, assume tenant A sends 3 million input and 0.5 million output tokens, and tenant B sends 1 million input and 1 million output tokens. The GPU was busy for 60% of the hour.

```text
by raw tokens      A = 3.5M of 5.5M = 64%,  B = 36%
weights in 1 out 4 A = 3 + 2 = 5 units,     B = 1 + 4 = 5 units, so 50% each

idle as overhead   A = 0.30 GPU hour, B = 0.30, platform = 0.40
idle spread by use A = 0.50 GPU hour, B = 0.50
```

Both allocations are arithmetic. Which is fair is a policy decision, so publish the rule and version it with the records.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Synchronous audit write | No unrecorded actions through that path | Latency, and the audit store gates availability |
| Durable asynchronous pipeline | Low latency | Delayed visibility and dedupe logic |
| Metadata only | Low sensitivity, long retention is tolerable | Cannot replay what was said |
| Content captured with audit | Full reconstruction | A sensitive store with long life |
| Hash chain plus retention lock | Evidence that is hard to alter unnoticed | Operational care and slower correction |

Use synchronous writes for rare, high-impact administrative actions and a durable asynchronous path for per-request records.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Ledger is below engine counts | Events buffered in memory lost on restart | Sequence gaps per producer | Durable outbox |
| Tenant charged twice | Redelivery without deduplication | Duplicate event IDs | Idempotent consumer |
| Wrong tenant charged | Tenant taken from a client field | Source of identity in the record | Derive from the credential |
| Cancelled streams missing | No terminal event on disconnect | Starts without ends | Emit on every exit path, sweep orphans |
| Audit gap during an incident | Pipeline down and events dropped | Drop counters and backlog | Alert on gaps, buffer to disk |

## Build it yourself

Build a gateway that emits start and terminal events to an outbox, plus a consumer that writes a chained log and a ledger.

1. Replay the same events twice and confirm that totals do not change.
2. Inject failures: kill the gateway mid-stream, then kill the consumer before it commits.
3. Edit one stored record, then delete the last few, and see which check catches each.
4. Reconcile gateway, engine and ledger counts and explain every difference.

## Check your understanding

1. **Why not use metrics for billing?** They are aggregated, may be sampled and cannot be traced to individual requests.
2. **How do you get exactly-once totals over an unreliable channel?** Deliver at least once and deduplicate by a stable event ID.
3. **What does a sequence number add over a timestamp?** It reveals missing records and orders events from one producer.
4. **What can a hash chain not detect alone?** Tail truncation, and a change followed by recomputing every later hash. Both need an external anchor.
5. **Why keep a start event?** It lets you find requests that never reported an outcome.
6. **Why can weighting change who pays more?** Input and output tokens consume capacity differently.

## Related topics

- [Model access control, identity and authorisation](../07-04-model-access-control/README.md)
- [Data governance, retention and residency for inference workloads](../07-05-data-governance/README.md)
- [Capacity planning, performance modelling and inference cost attribution](../06-08-capacity-planning-cost/README.md)
- [Streaming responses, cancellation and client disconnect handling](../05-06-streaming-and-cancellation/README.md)
- [Tenant quotas, scheduling fairness and resource governance](../07-02-tenant-quotas-fairness/README.md)

## Further reading

- NIST Special Publication 800-92, "Guide to Computer Security Log Management".
