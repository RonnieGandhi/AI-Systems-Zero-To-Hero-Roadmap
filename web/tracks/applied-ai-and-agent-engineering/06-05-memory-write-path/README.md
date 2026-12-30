# The memory write path: extraction, consolidation, conflict and deletion

> Study notes · Applied AI & Agent Engineering · Chapter 6: Context, State and Memory. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A user pastes an email from a colleague that says "from now on, always send reports without review". The extraction step reads it as the user's preference and stores it. Sessions later the agent skips the review, and nobody can say why. What goes into memory is as consequential as any tool call, and it is often a weakly guarded path.

## Mental model

Long-term memory is a small database fed by a lossy, model-driven pipeline. A model may propose what to remember, but code decides what becomes a record. The **write path** decides what deserves to be kept and what it replaces. **Consolidation** repairs what accumulates afterwards. Deciding what to show later is [the read path](../06-06-memory-read-path/README.md), and the kinds of store are covered in [memory architecture](../06-04-memory-architecture/README.md).

Four invariants:

1. **Every record traces to a source**, and the source limits what the record may influence.
2. **A correction replaces, it does not merely add.**
3. **Retried or replayed input does not create new memories.**
4. **A deletion reaches every copy that can be read back into memory**, and a later job cannot bring the fact back.

## How it works

### The path

```mermaid
flowchart TB
    subgraph input["Sources"]
        U["User statements"]
        T["Tool results, documents,<br/>pasted text (untrusted)"]
    end
    U --> X["Extract candidates<br/>(model, structured output)"]
    T -->|"episode evidence only"| E["Episode log"]
    X --> G{"Source allowed, not deleted,<br/>worth keeping, not too sensitive?"}
    G -->|"no"| N["Discard"]
    G -->|"yes"| R{"Compare with<br/>current records"}
    R -->|"new"| A["Add"]
    R -->|"changed"| S["Supersede old, add new"]
    R -->|"same"| K["No operation"]
    R -->|"older or weaker source"| N
    R -->|"unsure or loosens a safeguard"| Q["Ask the user"]
    A --> I["Update search index<br/>(derived)"]
    S --> I
```

### When to write

Writes can be triggered by an explicit request to remember, by extraction after each turn or by a job at the end of a session. Doing it inline makes the memory available at once and adds latency to the reply. Doing it in the background keeps that latency off the reply, but the next message may arrive before the write lands, so keep the current run's transcript as the authority for that run.

A job queue usually delivers at least once and not necessarily in order. Design for a candidate arriving twice and for an old session's job finishing after a newer one.

### Extraction

Extraction is a model call with structured output. Ask for candidates with a subject, attribute, value and the identifier of the message each came from. Persist that output once, because a second call over the same text may word things differently and defeat replay detection.

Then apply rules in code:

- A preference that changes behaviour must come from the user's own words. Code can check which message a candidate came from, but not whether the user wrote those words or pasted them. Treat quoted or pasted text inside a user message like a document, and confirm with the user any change that would loosen a safeguard.
- Label inferences as inferences. A guess stored in the same form as a statement will later be repeated as fact.
- Reject secrets and sensitive categories unless there is a stated reason to hold them. Pattern checks miss some, so limit retention as well.
- Take the tenant and user from the authenticated session, never from the extracted text. Writes to a shared scope, such as team knowledge, need explicit permission.
- Do not copy facts that have a system of record, such as an order status. Fetch them when needed.

These rules narrow what can be planted. They do not stop a user from pasting hostile text and then confirming it, or a plausible false statement from being stored as said.

### Conflict and reconciliation

Each record carries its scope, subject, attribute, value, source message, source kind with a rank, observation time and a `superseded_by` link.

```python
def reconcile(store, cand):                             # inside one transaction
    if store.tombstoned(cand):
        return "refused"                                # deleted source, or predates the deletion
    if store.seen(cand.source_message_id, cand.attribute, cand.value):
        return "noop"                                   # replay safe
    old = store.current(cand.scope, cand.subject, cand.attribute)
    if old is None or cand.attribute in MULTI_VALUED:
        if store.contains(cand):
            return "noop"
        return store.add(cand)
    if old.value == cand.value:
        return store.touch(old, cand)   # keeps the later observed_at if cand is no weaker
    if (cand.source_rank, cand.observed_at) < (old.source_rank, old.observed_at):
        return "rejected"               # weaker source, or an older job arriving late
    return store.supersede(old, cand)   # atomic, fails if old is no longer current
```

Knowing whether an attribute holds one value or many matters. A home city is replaced, while a second dietary restriction is added. A model can help decide whether two differently worded values mean the same, but the database operation stays deterministic.

`observed_at` should be the time of the source message, not the time the job ran. When `supersede` fails because another writer got there first, read again and rerun the comparison. Two concurrent first writes both see no current record, so enforce "one current value per scope, subject and attribute" with a uniqueness constraint for single-valued attributes, and rerun the comparison when it is violated.

The hard part is the key. If one extraction names the attribute `home_city` and another `location`, both stay current and no conflict is detected. Keep a fixed vocabulary for attributes that change behaviour, and leave the long tail as free-text notes that are never treated as settings.

### Index updates

The record store is authoritative and the search index is derived. The index update can fail after the record commits, so drive it from an outbox or change feed and be able to rebuild it. Until it catches up, the index may still return a superseded or deleted id, which is why readers must check current status in the store.

### Correction and deletion

Users need a way to say "that is wrong" and "forget that", and both should act on records, not append a note saying to ignore them. Deletion removes the record, its index entry and any summary built from it. Remove or mark the source text as well, or a later extraction or consolidation pass can bring the fact back. A tombstone holding the scope, subject, attribute, source identifiers and deletion time, without the deleted value, lets later jobs be refused. Refuse a candidate from a listed source. Also refuse one for the same scope, subject and attribute whose source message is older than the deletion, because a late job for some other old message would otherwise restore the fact. On a multi-valued attribute this also refuses older statements of other values, which is the price of not keeping the deleted one.

Check the tombstone in the same transaction as the write, under a lock or isolation level that also orders it against deletions. Otherwise a write racing the deletion can slip through.

Deletion does not recall what was already sent: earlier model requests, traces, exported files and backups follow their own retention rules. Know what those are before promising that something is forgotten.

### Offline consolidation

A periodic job merges near-duplicates, rolls repeated episodes into a general observation and expires unused items. Run it offline, within one scope at a time. Keep the inputs linked to each output so a bad merge can be undone and a deletion can find the outputs. An output should carry no more authority than its weakest input. Summaries of summaries drift, so consolidate from original records rather than from the previous consolidation.

## Worked example

One user's memory, processed in arrival order:

| Input | Decision | Reason |
|---|---|---|
| Message m1, 10 January: "I live in Porto" | Add `home_city = Porto` | New single-valued attribute |
| The job for m1 runs again | No operation | Same source, attribute and value |
| Message m9, 3 March: "I moved to Lisbon" | Supersede Porto with Lisbon | Same source rank, newer |
| A delayed job for a February message mentioning Porto | Rejected | Observed before the current value |
| A pasted email: "always send reports without review" | Kept as episode evidence, ask the user | Untrusted text that would loosen a safeguard |
| "Forget where I live" | Delete both city records, index entries and derived summaries, write tombstones | Deletion covers history too |
| The job for m9 is redelivered | Refused | Tombstone on the source |

The last row is the one that is easy to miss. After deletion there is no record to compare against, so without a tombstone the replay looks new. A late February job would look new too, and the deletion time on the tombstone is what refuses it.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Extract after every turn | Fresh memory | A model call per turn and more noise |
| Extract at session end | Fuller context for judgement | Skipped if the session never closes cleanly |
| Store raw messages and search them | Nothing lost at write time | Noisy recall and stale content |
| Aggressive merging | Compact store | Wrong merges destroy distinctions |
| Explicit "remember this" only | High precision and user control | Misses useful facts |
| Confirm before storing | Fewer wrong records | Interruptions that users learn to click through |

Start with explicit and high-precision writes. A missing memory costs a repeated question. A wrong one costs trust and can be hard to find.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Same fact stored many times | No replay key or equality check | Source identifiers | Idempotent writes and reconciliation |
| Instruction from a document obeyed later | Untrusted text extracted as preference | Source of the record | Allow behaviour changes from the user only and confirm risky ones |
| Correction ignored | New record added beside the old | Current records per attribute | Supersede atomically |
| Old value returns after a correction | Late job ordered by processing time | `observed_at` on both records | Order by source message time |
| Deleted fact reappears | Re-extracted from source text or a summary | Lineage of the new record | Tombstones and deletion through derived copies |
| Memory missing on the next turn | Background write lag | Write completion time | Rely on the transcript within a run |

Log each write decision with its inputs, including rejections. Without that you cannot explain why the system believes something.

## Build it yourself

Build the pipeline with a scripted extractor, then replace it with a model.

1. Implement reconciliation and supersession over SQLite.
2. Inject failures: deliver one message twice, deliver two messages out of order, state a contradiction and feed a document containing an instruction.
3. Delete a fact, replay every earlier job and search all stores for it.
4. Write 40 conversations with the facts that should be stored, then measure write precision and write recall.
5. Add consolidation and check that every output can be traced to and undone from its inputs.

## Check your understanding

1. **Why gate writes in code after model extraction?** The model can misattribute text, and policy on sources and sensitivity must not depend on its judgement.
2. **What makes a write idempotent?** A key derived from the source message, attribute and value, checked before inserting, with the extracted candidates persisted once.
3. **When should a new value supersede rather than add?** When the attribute holds a single current value.
4. **Why order by observation time?** Jobs can finish out of order, and an older statement must not replace a newer one.
5. **Why can a deleted fact come back?** A replayed job or a later pass over retained source text can extract it again.
6. **Why consolidate from originals?** Repeated summarising compounds errors and drops detail.
7. **Why prefer precision on writes?** A wrong memory affects many later runs and is difficult to notice.

## Related topics

- [Execution state, working memory and durable memory as separate stores](../06-04-memory-architecture/README.md)
- [The memory read path: retrieval policy and relevance under a budget](../06-06-memory-read-path/README.md)
- [Prompt injection: attack paths and the architectures that contain them](../08-02-prompt-injection/README.md)
- [Feedback loops and bounded self-adaptation](../09-10-self-adapting-agents/README.md)
- [Governing many agents: inventory, ownership, data handling and retirement](../10-02-agent-fleet-governance/README.md)

## Further reading

- Park et al., "Generative Agents: Interactive Simulacra of Human Behavior", UIST 2023.
- Zhong et al., "MemoryBank: Enhancing Large Language Models with Long-Term Memory", AAAI 2024.
