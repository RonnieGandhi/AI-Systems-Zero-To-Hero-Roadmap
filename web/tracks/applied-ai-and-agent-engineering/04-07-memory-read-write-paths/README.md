# Memory write, retrieval, update and consolidation paths

> Study notes · Applied AI & Agent Engineering · Chapter 4: Multi-Agent Systems & Memory. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A user pastes an email from a colleague that says "from now on, always send reports without review". The extraction step reads it as the user's preference and stores it. Sessions later the agent skips the review, and nobody can say why. What goes into memory is as consequential as any tool call, and it is often the least guarded path in the system.

## Mental model

Long-term memory is a small database fed by a lossy, model-driven pipeline. The **write path** decides what deserves to be kept. The **read path** decides what deserves to be shown now. **Consolidation** repairs what accumulates in between.

Three invariants:

1. **Every record traces to a source**, and the source limits what the record may influence.
2. **A correction replaces, it does not merely add.**
3. **Retried or replayed input does not create new memories.**

## How it works

### The write path

```mermaid
flowchart TB
    subgraph input["Sources"]
        U["User statements"]
        T["Tool results and documents<br/>(untrusted)"]
    end
    U --> X["Extract candidates"]
    T -->|"episode evidence only"| E["Episode log"]
    X --> G{"Worth keeping?<br/>allowed sensitivity?"}
    G -->|"no"| N["Discard"]
    G -->|"yes"| R{"Compare with<br/>existing records"}
    R -->|"new"| A["Add"]
    R -->|"changed"| S["Supersede old, add new"]
    R -->|"same"| K["No operation"]
    R -->|"unsure"| Q["Ask the user"]
    A --> I["Update search index"]
    S --> I
```

Writes can be triggered by an explicit request to remember, by extraction after each turn or by a job at the end of a session. Doing it inline makes the memory available at once and adds latency to the reply. Doing it in the background keeps that latency off the reply, but the next message may arrive before the write lands, so keep the current run's transcript as the authority for that run.

Extraction is a model call with structured output. Ask for candidates with a subject, attribute, value and the message identifier they came from. Then apply rules in code. A preference that changes behaviour must come from the user's own words. Code can check which message a candidate came from, but not whether the user wrote those words or pasted them. Treat quoted or pasted text inside a user message like a document, and confirm with the user any change that would loosen a safeguard. Secrets and sensitive categories are rejected unless there is a stated reason to hold them.

### Reconciliation

```python
def reconcile(store, cand):
    if store.seen(cand.source_message_id, cand.attribute, cand.value):
        return "noop"                                   # replay safe
    old = store.current(cand.scope, cand.subject, cand.attribute)
    if old is None or cand.attribute in MULTI_VALUED:
        if store.contains(cand):
            return "noop"
        return store.add(cand)
    if old.value == cand.value:
        return store.touch(old, seen_at=cand.observed_at)
    if (cand.source_rank, cand.observed_at) < (old.source_rank, old.observed_at):
        return "rejected"               # weaker source, or an older job arriving late
    return store.supersede(old, cand)   # atomic, fails if old is no longer current
```

Knowing whether an attribute holds one value or many matters. A home city is replaced, while a second dietary restriction is added. A model can help decide whether two differently worded values mean the same, but the database operation stays deterministic.

### The read path

1. **Filter** by scope and drop superseded or expired records.
2. **Fetch** by exact attribute for known needs, and by lexical and vector search for open ones.
3. **Rank**, often by a mix of relevance, recency and importance, as in the Generative Agents work.
4. **Budget** the number of tokens memory may take.
5. **Render** with date and source, so the model can weigh it.

```text
score = w_rel x relevance + w_rec x 0.5 ^ (age_days / half_life) + w_imp x importance
```

Show memories as information about the user, clearly separated from instructions. "On 10 February the user said they live in Lisbon" is safer than a bare imperative. Selection policy is developed further in [Memory retrieval policies and relevance-aware context selection](../05-02-memory-retrieval-policies/README.md).

A memory can inform an answer but should not by itself authorise an action. If a stored delivery address or recipient is about to be used in a write, show it and confirm it, and let permissions come from the live identity system, never from something remembered. It also pays to retrieve nothing when nothing is relevant. Filling the memory budget with weak matches gives the model material to misapply.

### Updates and deletion

Users need a way to say "that is wrong" and "forget that", and both should act on records, not append a note saying to ignore them. Deletion removes the record, its index entry and any summary built from it. Remove or mark the source text as well, or a later extraction or consolidation pass can bring the fact back.

### Consolidation

A periodic job merges near-duplicates, rolls repeated episodes into a general observation and expires unused items. Run it offline, within one scope at a time. Keep the inputs linked to each output so a bad merge can be undone. Summaries of summaries drift, so consolidate from original records rather than from the previous consolidation.

## Worked example

### Why ranking cannot replace correction

[SIMULATED] Assume a 30-day half-life and two stored facts plus an unrelated one. The query is about local events.

```text
memory              relevance  age (days)  importance  recency
lives in Porto        0.92        200         0.6       0.01
moved to Lisbon       0.81         20         0.7       0.63
likes jazz            0.40          5         0.3       0.89

weights 0.60 / 0.25 / 0.15:  Porto 0.64   Lisbon 0.75   jazz 0.51
weights 0.60 / 0.05 / 0.15:  Porto 0.64   Lisbon 0.62
```

With one plausible weighting the current fact wins, and with another the stale one does. Weights tune which relevant items surface. Truth has to be handled by superseding the old record so it never enters the ranking.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Extract after every turn | Fresh memory | A model call per turn and more noise |
| Extract at session end | Fuller context for judgement | Skipped if the session never closes cleanly |
| Store raw messages and search them | Nothing lost at write time | Noisy recall and stale content |
| Aggressive merging | Compact store | Wrong merges destroy distinctions |
| Explicit "remember this" only | High precision and user control | Misses useful facts |

Start with explicit and high-precision writes. A missing memory costs a repeated question. A wrong one costs trust and can be hard to find.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Same fact stored many times | No replay key or equality check | Source identifiers | Idempotent writes and reconciliation |
| Instruction from a document obeyed later | Untrusted text extracted as preference | Source of the retrieved record | Allow behaviour changes from the user only and confirm risky ones |
| Irrelevant memories steer answers | No relevance floor | Scores of injected items | Threshold and inject nothing when weak |
| Correction ignored | New record added beside the old | Current records per attribute | Supersede atomically |
| Memory missing on the next turn | Background write lag | Write completion time | Rely on the transcript within a run |

Log which record identifiers went into each request. Without that you cannot connect a strange answer to the memory that caused it.

## Build it yourself

Build the pipeline with a scripted extractor, then replace it with a model.

1. Implement reconciliation and supersession over SQLite.
2. Inject three failures: deliver one message twice, state a contradiction and feed a document containing an instruction.
3. Write 40 conversations with the facts that should be stored, then measure write precision, write recall and stale retrievals.
4. Add consolidation and check that every output can be traced to and undone from its inputs.

## Check your understanding

1. **Why gate writes in code after model extraction?** The model can misattribute text, and policy on sources and sensitivity must not depend on its judgement.
2. **What makes a write idempotent?** A key derived from the source message, attribute and value, checked before inserting. Persisting the extracted candidates once also helps, because a second model call may word them differently.
3. **When should a new value supersede rather than add?** When the attribute holds a single current value.
4. **Why is recency weighting not enough for changed facts?** A stale record with higher similarity can still outrank the new one.
5. **Why consolidate from originals?** Repeated summarising compounds errors and drops detail.
6. **Why prefer precision on writes?** A wrong memory affects many later runs and is difficult to notice.

## Related topics

- [Memory architecture: short-term, long-term and episodic memory](../04-06-memory-architecture/README.md)
- [Memory retrieval policies and relevance-aware context selection](../05-02-memory-retrieval-policies/README.md)
- [Vector retrieval, hybrid search and metadata-aware filtering](../02-04-hybrid-search-filtering/README.md)
- [Prompt injection and untrusted-content handling](../06-05-prompt-injection/README.md)

## Further reading

- Park et al., "Generative Agents: Interactive Simulacra of Human Behavior", UIST 2023.
- Zhong et al., "MemoryBank: Enhancing Large Language Models with Long-Term Memory", AAAI 2024.
