# Contracts between agents: messages, artefacts and verifiable handoffs

> Study notes · Applied AI & Agent Engineering · Chapter 7: Concurrency and Delegation. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A triage agent hands over an incident with `severity: 1` and an empty list of affected customers. The sender meant "lowest severity, customers not checked yet". The receiver read "most severe, confirmed that nobody is affected". Both messages would pass the same schema, so a handoff needs an agreed meaning and a receiver that checks what it can before acting.

## Mental model

A handoff is a **claim**, usually with **artefacts** behind it, plus **provenance** saying who produced it from what. The receiver treats it as input to verify, not as an instruction or as established fact. Handoff here means any passing of work or results between agents, which is wider than the transfer of conversation control in [delegation topologies](../07-02-delegation-topologies/README.md).

Four invariants:

1. **Every message has a type and a schema version**, validated on arrival.
2. **Delivery may repeat or reorder**, so a message handled twice or out of order must do no harm.
3. **Nothing is accepted on the sender's say-so** when the receiver can check it.
4. **A message never gives its receiver more authority than its sender held**, and never more than the original user holds.

## How it works

### Messages or a shared record

With message passing, agents send events and each keeps its own state. With a shared record, often called a blackboard, they read and write one common artefact. Messages suit pipelines and agents owned by different teams, because each side depends only on the contract. A shared record suits agents building one diagnosis or document. Many systems use both: a durable record for facts and messages to say something changed. Protecting that record from concurrent writers is the subject of [Shared-state consistency: versions, leases, fencing and merge conflicts](../07-06-shared-state-consistency/README.md).

### The envelope

```json
{
  "message_id": "m-301",
  "type": "finding.reported",
  "schema_version": 2,
  "run_id": "r-41",
  "caused_by": "m-288",
  "sender": "log-agent",
  "trust": "derived_from_untrusted",
  "body": {
    "status": "done",
    "claim": "Error rate rose after release 58",
    "basis": "observed",
    "artefacts": [{"uri": "store://runs/r-41/query-7.csv", "sha256": "<hex digest>"}]
  }
}
```

`message_id` lets consumers discard duplicates. `run_id` and `caused_by` let you reconstruct who reacted to what. `trust` records whether untrusted text influenced the content, and everything derived from it should inherit the mark. The runtime should set `sender` and `trust` from what it observed, because a model can write anything into a field it fills.

Give `status` a closed set such as `done`, `partial`, `failed`, `blocked` and `needs_input`. Without it, a receiver has to infer failure from prose.

### Contracts are about meaning

A schema checks shape. The contract also has to say what fields mean: the unit of a duration, whether severity 1 is high or low, whether an empty list means none found or not checked. Put it in names and enumerations, for example `latency_p95_ms`, `checked_sources` and a basis of `observed` or `inferred`. Make the difference between none and unknown representable, or it will be guessed.

Evolve contracts as you would an API. Add optional fields, never reuse a field for a new meaning and run contract tests with recorded messages from both sides. The prompt that produces a message is part of the producer, so a prompt change can be a breaking change while every message still validates.

Open protocols such as the Model Context Protocol for tools and Agent2Agent for agents standardise how parties connect and exchange messages. They do not decide what your fields mean or whom to trust. See [Tool and agent interoperability protocols: capability negotiation, versioning and trust](../04-06-interoperability-protocols/README.md).

### Send references to artefacts

Large logs, files and query results belong in a store, with the message carrying a reference. A reference needs three properties. It names a specific version or content digest, so the receiver reads what the sender saw. It is resolved with the receiver's own permissions, further limited to what the original user may see, so a message cannot widen access by naming something. It lives at least as long as the run and any audit that follows, or a later reader finds a claim whose evidence has gone.

### Delivery: repeats, order and gaps

Queues commonly deliver at least once. Record processed identifiers in the same transaction as the resulting state change, so a redelivery does nothing.

```sql
-- processed has a unique key on (consumer, message_id)
BEGIN;
INSERT INTO processed (consumer, message_id) VALUES ('orchestrator', 'm-301')
    ON CONFLICT DO NOTHING;
-- no row inserted: already handled, so roll back and acknowledge
UPDATE cases SET finding = 'release 58' WHERE run_id = 'r-41';
COMMIT;
```

That transaction cannot cover an action in an external system, which needs its own idempotency key, as in [Idempotency and unknown outcomes: retrying an action without repeating its effect](../04-03-idempotency-unknown-outcomes/README.md). On the sending side, write the state change and the outgoing message in one transaction and publish from that table afterwards. Otherwise a crash between the two loses the handoff or announces work that was never saved.

Deduplication does not solve ordering. Carry a sequence number or subject version so the receiver can ignore an older update. Send messages that exhaust their retries to a dead-letter store that someone watches, and give the waiting side a deadline, since a handoff that never arrives raises no error.

### Verify before acting

| Check | Establishes | Does not establish |
|---|---|---|
| Authenticated channel | Which component sent it | That the component was not steered |
| Schema and version | The message can be parsed | That the values mean what you assume |
| Artefact digest | The bytes are those referenced | That they are correct or relevant |
| Evidence lookup | The cited row or line exists | That it supports the claim |
| Independent re-check, such as running the tests | The property holds where and when you ran it | Anything the check does not cover |

Run cheap structural checks first and spend the expensive ones on claims that drive an action.

```python
import hashlib

STATUSES = {"done", "partial", "failed", "blocked", "needs_input"}
SUPPORTED = {("finding.reported", 2)}

def verify(msg, channel_sender, read_artefact):
    """Run after schema validation. An empty list means the message may be processed.
    read_artefact uses the receiver's permissions, limited to what the original user
    may see. It returns None if the object is missing or denied, and raises on a
    temporary fault so the message is redelivered."""
    if msg["sender"] != channel_sender:          # identity comes from the channel
        return ["sender does not match the channel"]
    if (msg["type"], msg["schema_version"]) not in SUPPORTED:
        return ["unsupported type or version"]
    body, problems = msg["body"], []
    if body["status"] not in STATUSES:
        problems.append("unknown status")
    if body["status"] == "done" and not body["artefacts"]:
        problems.append("done without any artefact")
    for ref in body["artefacts"]:
        data = read_artefact(ref["uri"])
        if data is None:
            problems.append(f"cannot read {ref['uri']}")
        elif hashlib.sha256(data).hexdigest() != ref["sha256"]:
            problems.append(f"digest mismatch for {ref['uri']}")
    return problems
```

A temporary fault in the artefact store is not a rejection. Treating it as one discards good work, and marking the message processed before verification finishes loses it.

```mermaid
flowchart LR
    S["Sender agent"] -->|"envelope and refs"| Q["Queue<br/>(at least once)"]
    S -->|"immutable bytes"| A["Artefact store"]
    Q --> V{"Sender, schema,<br/>version, digests"}
    A --> V
    V -->|"temporary fault"| Q
    V -->|"invalid"| X["Quarantine and<br/>notify owner"]
    V -->|"valid"| C{"Claim drives<br/>an action?"}
    C -->|"yes"| E["Independent check"]
    C -->|"no"| R["Record as unverified"]
    E -->|"holds"| T["Act under policy"]
    E -->|"fails"| X
```

### Trust between agents

A message from another agent is input. If one agent read a hostile page, its output may carry that text. Validate types, bound free text and authorise any action against the original user's permissions rather than the sender's request. Typed fields and a bounded note reduce what injected text can express, but they do not remove it: a string field can still carry an instruction, and a valid enum value can still be the wrong one. See [Prompt injection: attack paths and the architectures that contain them](../08-02-prompt-injection/README.md).

## Worked example

A coding agent reports to an orchestrator that a fix is ready.

```text
claim      status=done, "failing test now passes", artefacts: patch and test log
check 1    sender matches channel, schema v2                          pass
check 2    digests of patch and log match                             pass
check 3    log shows the named test passing                           pass
check 4    orchestrator applies the patch to a clean checkout         test fails
cause      the sender's workspace held an uncommitted helper file
outcome    reply sent with status=blocked and the clean run log
```

The first three checks were all satisfied by an honest but wrong report. Only the check the receiver ran itself found the gap.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Free-text messages | Flexible and quick to start | Unvalidated, ambiguous and injectable |
| Strict typed messages | Checkable and testable | Schema upkeep and less nuance |
| Inline payloads | Receiver needs nothing else | Token cost and no single authoritative copy |
| References | Small messages and exact versions | Store, permissions and retention to manage |
| Independent verification | Catches false and mistaken claims that the check covers | Time and compute per handoff |

Use typed fields for anything that drives a decision, and keep a bounded free-text field for nuance that a model will read. Verify in proportion to what acting on a wrong claim would cost.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Receiver misreads a value | Undocumented meaning or schema drift | Producer and consumer versions | Explicit names, enums and contract tests |
| Action performed twice | Redelivered message | Processed identifiers | Deduplicate in the same transaction and key external actions |
| Older finding overwrites newer | Reordering | Sequence numbers at the receiver | Ignore stale versions |
| "Done" but nothing changed | Self-report accepted | Evidence for the claim | Check owned by the receiver or runtime |
| Evidence no longer resolves | Mutable path or short retention | Digest and lifetime of the object | Immutable objects kept with the run |
| Every agent's context balloons | Everything broadcast to everyone | Subscriptions and message sizes | Route by type and send references |

## Build it yourself

Create two scripted agents that talk through an in-process queue and a directory of artefacts.

1. Define the envelope and reject what does not validate.
2. Deliver one message twice, deliver two out of order and send one with an old schema version.
3. Inject a sender that overwrites an artefact after referencing it.
4. Inject a valid message that claims success for work not done.
5. Measure which faults each check catches, and how many get through all of them.

## Check your understanding

1. **What does a schema not capture?** Meaning, such as units, the direction of a severity scale and the difference between none and unknown.
2. **How does a prompt change break a contract?** It alters what the producer puts in fields while the shape stays valid.
3. **Why include a digest in a reference?** So the receiver can tell that it is reading the same bytes the sender referred to.
4. **Does deduplication handle reordering?** No. That needs a sequence or version check.
5. **What should happen when the artefact store is briefly down?** The message is retried, not rejected and not marked processed.
6. **Why track trust on messages?** So content influenced by untrusted input is not later treated as authoritative.

## Related topics

- [Delegation topologies: orchestrators, specialists, handoffs and subagents](../07-02-delegation-topologies/README.md)
- [Shared-state consistency: versions, leases, fencing and merge conflicts](../07-06-shared-state-consistency/README.md)
- [Deadlock, livelock and failure propagation, with recovery](../07-07-coordination-failures/README.md)
- [Typed outputs: constrained decoding, validation and bounded repair](../01-04-typed-outputs/README.md)
- [Prompt injection: attack paths and the architectures that contain them](../08-02-prompt-injection/README.md)

## Further reading

- Kleppmann, "Designing Data-Intensive Applications", O'Reilly, 2017.
