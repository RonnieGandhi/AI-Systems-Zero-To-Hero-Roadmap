# Execution state, working memory and durable memory as separate stores

> Study notes · Applied AI & Agent Engineering · Chapter 6: Context, State and Memory. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A user tells an assistant they have moved to another city. Weeks later it still suggests events in the old one, because the old fact and the new one are both stored and the old one happens to match the query better. A memory system is not a place to pile up text. It has to know what kind of thing it holds, whose it is and whether it is still true.

## Mental model

The model remembers nothing between calls. **Memory is whatever your system persists and later chooses to put back into the context.** Each kind of memory answers a different question:

| Memory | Question | Example |
|---|---|---|
| Short-term (working) | What am I doing now? | Current conversation and task state |
| Episodic | What happened before? | "On the last deploy, step 4 failed on permissions" |
| Semantic (long-term facts) | What is true? | "The user lives in Lisbon" |
| Procedural | How is this done? | Release checklist, tool usage guide |

The terms come from cognitive science and are used loosely. What matters is that each kind has a different lifetime, writer and correction rule.

## How it works

### Short-term memory

This is the transcript and the structured task state for the current run. The model sees only the part placed in the request, and that part is bounded by the context window. Managing that bound is the topic of [Compaction and summarisation without losing decisions or constraints](../06-02-context-compaction/README.md).

### Episodic memory

An episode records a past interaction or run: the goal, the key actions, the outcome and any correction. Treat episodes as immutable history. They answer "have we seen this before" and supply examples of what worked. They are evidence, not rules, since a past success may have depended on conditions that no longer hold.

### Semantic memory

Facts need more structure than a sentence in a vector index, because they change and conflict.

```json
{
  "id": "mem-88",
  "scope": {"tenant": "t-3", "user": "u-19"},
  "subject": "user", "attribute": "home_city", "value": "Lisbon",
  "source": {"run": "r-204", "kind": "user_statement"},
  "valid_from": "2026-02-10",
  "superseded_by": null,
  "sensitivity": "personal",
  "expires_at": null
}
```

`attribute` lets a new value replace the old one deliberately. `source` separates what the user said from what the model inferred. `superseded_by` keeps history without letting it compete in retrieval.

Do not copy facts that have a system of record. An order status or account balance should be fetched by a tool each time. A remembered copy is wrong as soon as the source changes.

### Procedural memory

Instructions, skills and worked examples steer behaviour in every run that loads them. Change them through review and release, like code. An agent that edits its own instructions from one conversation can carry one mistake, or one injected sentence, into all later ones. The controlled version of that idea is covered in [Feedback loops and bounded self-adaptation](../09-10-self-adapting-agents/README.md).

### Where each lives

```mermaid
flowchart LR
    R["Running agent<br/>(working memory)"]
    subgraph stores["Durable memory, scoped by tenant and user"]
        E["Episode log"]
        F["Fact store with history"]
        I["Search index<br/>(derived, rebuildable)"]
    end
    P["Procedures and skills<br/>(versioned files)"]
    W["Write pipeline:<br/>extract, check, merge"]
    R -->|"run record"| E
    R -->|"candidate facts (untrusted)"| W
    W --> F
    E --> I
    F --> I
    I -->|"ids"| A["Retrieval: scope filter,<br/>rank, budget"]
    F -->|"current values"| A
    E -->|"past episodes"| A
    A --> R
    P --> R
```

Keep the authoritative record in a database or log and treat the vector index as derived. That way you can re-embed with a new model, correct a fact in one place and know which derived copies to purge when a user's data is deleted. The paths through this picture are detailed in [The memory write path: extraction, consolidation, conflict and deletion](../06-05-memory-write-path/README.md).

### Scope is a security boundary

Every record carries who it belongs to, and every query filters on that before ranking. Do not ask the model to ignore other users' memories. It must never receive them. Shared scopes, such as team knowledge, need explicit write permission, because one member's input becomes everyone's context.

### Forgetting is a feature

Set retention by kind and sensitivity. Let users see, correct and delete what is stored about them. Deletion has to reach the index, caches and any summaries derived from the record, so keep those links.

## Worked example

### Index size

[SIMULATED] Assume 100,000 users, 500 memory items each and 768-dimension float32 embeddings.

```text
items       = 100,000 x 500          = 50,000,000
per vector  = 768 x 4 bytes          = 3,072 bytes
raw vectors = 50,000,000 x 3,072     = 153.6 GB before index overhead and replicas
```

Storing every message as a memory creates this cost and also worsens recall quality, since near-duplicates crowd out the useful item. Selective writing is cheaper on both counts. Filtering by user first also means each search covers only about 500 items, which may not need an approximate index at all.

## Trade-offs

| Store | Strength | Weakness |
|---|---|---|
| Recent transcript | Exact and simple | Limited and repeatedly re-read |
| Summaries | Compact | Lossy, and errors persist |
| Relational or key-value facts | Exact lookup, updates, deletion | Needs a schema and extraction |
| Vector index | Finds related wording | No notion of truth or time |
| Files the agent reads and writes | Transparent and editable | Needs conventions and concurrency control |

Begin with the transcript and a small table of explicit facts. Add similarity search when you can show questions that exact lookup cannot answer.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Outdated fact used | New value added beside the old one | All records for the attribute | Supersede and filter to current |
| Another user's detail appears | Missing scope filter or shared cache | The query and its predicates | Enforce scope in the data layer |
| Agent repeats its own guess as fact | Inferences stored like statements | Source kind of the record | Label inference and require confirmation |
| Odd behaviour persists across sessions | Poisoned or mistaken memory | Memories retrieved on the bad turn | Provenance, review and removal tools |
| Deleted data resurfaces | Derived copies not removed | Index, summaries and caches | Track lineage and delete through it |

## Build it yourself

Build memory for a small assistant using SQLite for facts and episodes, with any similarity function for search.

1. Store scoped records with source and supersession.
2. Inject a contradiction by stating a new home city, and check which value is retrieved.
3. Inject a cross-tenant probe: ask one user about another's preference.
4. Delete a user and search every derived store for leftovers.

## Check your understanding

1. **Does the model have long-term memory of your conversations?** Not by itself. Your system stores information and adds it to later requests.
2. **How does episodic memory differ from semantic memory?** Episodes record what happened. Semantic records state what is currently believed to be true.
3. **Why keep the vector index derived?** It can then be rebuilt, corrected and purged from an authoritative record.
4. **Why not memorise an account balance?** It has a system of record and changes without the agent knowing.
5. **Why should procedural memory be released like code?** It changes behaviour for every later run.
6. **Where is user isolation enforced?** In the query and storage layer, before anything reaches the model.

## Related topics

- [The memory write path: extraction, consolidation, conflict and deletion](../06-05-memory-write-path/README.md)
- [Compaction and summarisation without losing decisions or constraints](../06-02-context-compaction/README.md)
- [The memory read path: retrieval policy and relevance under a budget](../06-06-memory-read-path/README.md)
- [Long-horizon continuity: progress records, handoffs and fresh-context restarts](../06-03-long-horizon-continuity/README.md)
- [Embedding models, similarity geometry and re-embedding migrations](../03-03-embeddings-and-similarity/README.md)

## Further reading

- Sumers et al., "Cognitive Architectures for Language Agents", Transactions on Machine Learning Research, 2024.
- Park et al., "Generative Agents: Interactive Simulacra of Human Behavior", UIST 2023.
- Packer et al., "MemGPT: Towards LLMs as Operating Systems", arXiv, 2023.
