# Shared state, message passing and inter-agent contracts

> Study notes · Applied AI & Agent Engineering · Chapter 4: Multi-Agent Systems & Memory. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Two agents investigate the same incident. One reads the record, spends a minute querying logs and writes its finding back. The other did the same in the meantime, and its write replaces the first finding without a trace. Once agents exchange information you have a distributed system, with the added twist that the writers improvise.

## Mental model

Agents cooperate in two ways. With **shared state** they read and write a common record. With **message passing** they send each other events and each keeps its own state. Both need the same discipline.

Three invariants cover most problems:

1. **Every piece of state has a rule for who may change it**, either one owner or a version check.
2. **Every message has a schema and a version**, validated on arrival.
3. **Delivery may repeat or reorder**, so a message handled twice or out of order must do no harm.

## How it works

### Choosing a style

A shared record, often called a blackboard, suits agents that build up one artefact, such as a diagnosis or a document. Everyone can see the current picture, and contention is the price. Messages suit pipelines and agents owned by different teams, because each side depends only on the contract. Many systems use both: a durable record for facts and messages to say that something changed.

### Protect shared state

Give fields owners where you can. The log agent writes `log_findings`, the deploy agent writes `recent_changes`, and only the orchestrator writes `conclusion`. Where several agents must add to one list, append entries rather than rewriting the list. Where a value must be replaced, use optimistic concurrency.

```python
def update(db, key, expected_version, new_value, author):
    cur = db.execute(
        "UPDATE facts SET value = ?, version = version + 1, author = ? "
        "WHERE key = ? AND version = ?",
        (new_value, author, key, expected_version))
    db.commit()
    if cur.rowcount == 0:
        return "conflict"          # re-read, reconsider, then retry
    return "ok"
```

On conflict the agent should re-read and reconsider, not merely resubmit. The new information may change its conclusion. Holding a lock while a model thinks would block everyone else for the whole call, which is why version checks usually fit agents better than locks.

```mermaid
sequenceDiagram
    participant L as Log agent
    participant S as Shared record
    participant D as Deploy agent
    L->>S: read cause (version 3)
    D->>S: read cause (version 3)
    D->>S: write if version is 3
    S-->>D: ok, now version 4
    L->>S: write if version is 3
    S-->>L: conflict
    L->>S: read cause (version 4)
    L->>L: reconsider with deploy finding
    L->>S: write if version is 4
    S-->>L: ok, now version 5
```

### The message envelope

```json
{
  "message_id": "m-301",
  "type": "finding.reported",
  "schema_version": 2,
  "run_id": "r-41",
  "caused_by": "m-288",
  "sender": "log-agent",
  "trust": "derived_from_untrusted",
  "body": {"claim": "Error rate rose after release 58", "evidence": ["log-query:q-7"],
           "confidence": "observed"}
}
```

`message_id` lets consumers discard duplicates. `run_id` and `caused_by` let you reconstruct who reacted to what. `trust` records whether untrusted text influenced the content, and it should be inherited by anything derived from it.

Queues commonly deliver at least once. Record processed identifiers in the same transaction as the resulting state change, so a redelivery does nothing. That transaction cannot cover an action in an external system, which needs its own idempotency key. Reordering needs a separate guard, such as a version or sequence number that lets the receiver ignore an older update. Send messages that exhaust their retries to a dead-letter store that someone watches.

### Contracts are about meaning

A schema checks shape. The contract also has to say what the fields mean: the unit of a duration, whether severity 1 is high or low, whether an empty list means none found or not checked. Write it down in field names and enumerations, for example `latency_p95_ms` and `checked_sources`.

Evolve contracts as you would an API. Add optional fields, never reuse a field for a new meaning and run contract tests with recorded messages from both sides. Prompts that produce these messages are part of the producer, so a prompt change can be a breaking change.

Open protocols such as the Model Context Protocol for tools and Agent2Agent for agents standardise how parties connect and exchange messages. They do not decide what your fields mean or whom to trust.

### Send references, not payloads

Large logs, files and query results belong in a store, with the message carrying a reference. A reference needs three properties. It names a specific version or content digest, so the receiver reads what the sender saw. It is resolved with the receiver's own permissions, further limited to what the original user may see, so a message cannot widen access by naming something. It lives at least as long as the run and any audit that follows, or a later reader finds a claim whose evidence has gone.

### Trust between agents

A message from another agent is input, not an instruction from the system. If one agent read a hostile page, its output may carry that text. Validate types, limit free text, and authorise actions against the original user's permissions rather than against the sender's say-so. See [Prompt injection and untrusted-content handling](../06-05-prompt-injection/README.md).

## Worked example

A trace of the same record with and without versions:

```text
without versions
  t0  L reads cause = ""          D reads cause = ""
  t1  D writes "release 58 changed the pool size"
  t2  L writes "database slow"    D's finding is gone, nothing reports it

with versions
  t2  L's write is rejected (expected 3, found 4)
  t3  L reads D's finding, checks connection waits, writes a combined cause
```

The second version costs one extra model call. The first costs a wrong incident report.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Shared record | Common picture and simple queries | Contention and coupled schemas |
| Message passing | Loose coupling and replayable history | Each agent may hold a stale view |
| Single owner per field | No conflicts | Work must be split along field lines |
| Optimistic concurrency | No locks held during model calls | Rework on conflict |
| Free-text messages | Flexible | Unvalidated, ambiguous and injectable |
| Strict typed messages | Checkable | Schema upkeep and less nuance |

Use typed fields for anything that drives a decision, and keep a bounded free-text field for nuance that a model will read.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| A finding disappears | Last write wins | Write history for the key | Version checks or append-only entries |
| Action performed twice | Redelivered message | Processed identifiers | Deduplicate in the same transaction and key external actions |
| Receiver misreads a value | Undocumented meaning or schema drift | Producer and consumer versions | Explicit names, enums and contract tests |
| Agents act on old facts | Cached copy in context | Version at read and at use | Re-read before acting |
| Every agent's context balloons | Everything broadcast to everyone | Subscriptions and message sizes | Route by type and send references |

## Build it yourself

Create two agents, real or scripted, that update a SQLite record and talk through an in-process queue.

1. Start with unconditional writes and reproduce a lost update with deliberate delays.
2. Add versions and envelopes with schema validation.
3. Inject failures: deliver a message twice, deliver two out of order and send one with an old schema version.
4. Count lost writes, duplicate effects and rejected messages before and after.

## Check your understanding

1. **Why are locks a poor fit for agent state?** A model call is slow, so a lock held across it stalls other agents.
2. **What should an agent do after a version conflict?** Re-read, reconsider with the new information and then write.
3. **Why include `caused_by`?** To rebuild the chain of reactions when debugging.
4. **What does a schema not capture?** Meaning, such as units, ordering of severity and the difference between none and unknown.
5. **How does a prompt change break a contract?** It can alter what the producer puts in fields while the shape stays valid.
6. **Why track trust on messages?** So that content influenced by untrusted input is not later treated as authoritative.

## Related topics

- [Orchestrator, planner and specialist-agent architectures](../04-02-orchestrator-specialists/README.md)
- [Memory architecture: short-term, long-term and episodic memory](../04-06-memory-architecture/README.md)
- [Agent synchronisation, contention, deadlocks and coordination failures](../04-09-coordination-failures/README.md)
- [Long-running tasks: checkpoints, resume and durable state](../03-05-checkpoints-durable-state/README.md)
- [Prompt injection and untrusted-content handling](../06-05-prompt-injection/README.md)

## Further reading

- Nii, "The Blackboard Model of Problem Solving and the Evolution of Blackboard Architectures", AI Magazine, 1986.
- Kleppmann, "Designing Data-Intensive Applications", O'Reilly, 2017.
