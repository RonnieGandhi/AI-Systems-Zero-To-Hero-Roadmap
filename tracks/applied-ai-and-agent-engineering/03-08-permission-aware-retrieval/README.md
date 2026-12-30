# Permission-aware retrieval and tenant isolation

> Study notes · Applied AI & Agent Engineering · Chapter 3: Knowledge Infrastructure. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Indexing copies content out of the system that was enforcing who may read it. The copy then spreads into vectors, caches, summaries, traces and conversation history, none of which inherit the original rules by themselves. One missed path lets a user ask an ordinary question and receive a salary review or another tenant's contract.

## Mental model

The invariant to defend is this: **no content derived from a resource reaches a model context, response or log visible to a principal who may not read that resource, once a stated revocation delay has passed since access was removed.**

The source system, or an authorisation service fed by it, decides who may read. Your index holds a **copy of that decision**, which is always somewhat old. So there are two questions: where is the rule applied, and how stale can it be?

The model is not an enforcement point. Text in its context is already disclosed to whatever can influence or read its output, and an instruction such as "only use documents this user may see" is a request, not a control.

## How it works

### Establish the principal

Take tenant, user and groups from the authenticated session or a verified token. Never take them from the question, a rewritten query, a tool argument chosen by the model or a document. When an agent searches for a user, it should carry that user's authority and not a broad service account, as described in [delegated identity](../08-05-delegated-identity/README.md). If identity or groups cannot be resolved, return nothing.

This does not stop a stolen session or an over-granted user. Retrieval faithfully enforces wrong permissions, and it makes forgotten over-sharing much easier to find.

### Where access is enforced

```mermaid
flowchart TB
    subgraph untrusted["Untrusted"]
        Q["Question"]
        M["Model"]
    end
    subgraph trusted["Retrieval service (trusted)"]
        I["Principal from session"]
        P["Pre-filter inside<br/>every retriever"]
        C["Recheck each resource<br/>against authority"]
        K["Rerank and select"]
    end
    Q --> P
    I --> P
    I --> C
    P --> C
    Z[("Authorisation<br/>source")] --> C
    Z -.->|"sync with lag"| X[("Index ACL copy")]
    X --> P
    C -->|"allowed candidates"| K
    K -->|"allowed text only"| M
    C -.->|"denied"| D["Drop and count"]
    C -.->|"check unavailable"| F["Refuse, fail closed"]
```

| Control | What it stops | What it does not stop |
|---|---|---|
| Pre-filter or filtered index search | Unpermitted chunks entering the candidate set | Anything the index copy has wrong or has not yet synced |
| Post-filter on results | Returning denied results | Empty or thin pages, leaks through any step that saw unfiltered results |
| Recheck before context | Recent revocations for the final candidates | Content already in caches, summaries or history, lag inside the authority itself, changes after the check |
| Check when a citation is opened | Following a link to a revoked document | Text already quoted in the answer |

Use the first and third together. Post-filtering alone is fragile: if the filter is selective, few of the nearest candidates survive, as computed in [vector and hybrid search](../03-04-vector-and-hybrid-search/README.md). Apply filters in every retrieval path, including keyword search, exact lookups by id, "more like this" and neighbour or parent expansion.

Put the recheck before any step that sends text elsewhere. A hosted reranker or query model that receives candidates before the recheck has received them.

```python
def retrieve(query, principal):
    groups = directory.groups(principal)                  # raises if unknown
    hits = index.search(query, tenant=principal.tenant,
                        allow_any=groups | {principal.id},
                        deny_none=groups | {principal.id})
    decisions = authz.check_many(principal, {h.resource_id for h in hits})
    return [h for h in hits if decisions.get(h.resource_id) is True]
```

The names are illustrative. A missing decision, an error or a timeout must not count as permission.

### ACL sync and revocation lag

Store **references** to groups and containers on chunks, not the expanded list of users. A person leaving a group then changes one membership record instead of millions of chunks. Folder or space inheritance needs care: moving or unsharing a parent changes many documents at once, so either store ancestor ids and resolve their rules at query time, or fan out updates and track when the last one lands.

Source permission models differ. Explicit denies, link sharing, expiring grants and per-section restrictions often do not map cleanly to an allow list. Where the mapping is uncertain, exclude. A chunk with no ACL is invisible, never public.

Revocation delay on an indexed path is the sum of every step between the source change and the query seeing it: change event, queue, processing and index refresh. A group removal can take a different path, through a membership cache. Measure it with probe accounts, alert on it, give permission updates their own queue and reconcile periodically, because a lost event otherwise means permanent access. Updating an ACL must not wait for re-embedding.

```mermaid
sequenceDiagram
    participant S as Source system
    participant I as Index ACL copy
    participant R as Retrieval service
    S->>S: Access revoked for user
    R->>I: Search as user
    I-->>R: Stale entry still allows the chunk
    R->>S: Recheck resource
    S-->>R: Denied
    R->>R: Drop chunk and log the disagreement
    S-->>I: Sync arrives later
```

The recheck narrows the window. It cannot recall an answer already shown, and if the authority serves its own cached or replicated decisions, the window includes that delay. Zanzibar (Pang et al.) discusses why checks must respect the order of permission and content changes.

### Derived data that leaks

| Store | How it leaks | Control |
|---|---|---|
| Answer and semantic caches | A similar question from another user hits it | Scope by tenant and permission context, recheck sources on hit |
| Retrieval result caches | Old candidate list after revocation | Cache ids, recheck before use |
| Summaries of clusters or folders | One summary mixes restricted and open text | Summarise within one permission set, or require access to every source |
| Conversation history and agent memory | Earlier turns still hold revoked text | Track source ids and filter on reload |
| Traces, logs, evaluation sets | Staff or tools read copied content | Store ids, restrict and expire text |
| Embeddings and keyword indexes | They carry information about the text | Same access and deletion rules |
| Fine-tuned models | Training text can resurface | Do not train on text with mixed audiences |

The general rule: a derived artefact is readable only by someone who may read **all** of its inputs. That is an intersection, and it can easily be empty. Keep the source ids on every artefact so the rule can be checked. Per-user caching removes cross-user hits and still serves revoked content to the same user unless sources are rechecked. [Result caching](../09-07-result-caching/README.md) covers keys and invalidation.

No retrieval control removes text from a model call already in flight or from a person who has read it.

### Multi-tenant index layouts

| Layout | What it stops | What it does not stop |
|---|---|---|
| Separate deployment per tenant | Shared query paths and most resource contention | Misrouting to the wrong deployment, shared pipelines, caches and operators |
| Index or collection per tenant | A forgotten row filter | A wrong collection name, shared process bugs and load |
| Namespace or partition in a shared index | Cross-tenant search when the engine enforces it | Code that picks the namespace from untrusted input |
| Shared index with a tenant field | Nothing unless every query filters correctly | One missed filter, noisy neighbours, score side channels |

In a shared keyword index, corpus statistics such as document frequencies and average length can be computed across tenants, so ranking may reveal something about others' content even when no document is returned. Check how your engine scopes them. Build the tenant condition in one library that cannot be called without a tenant, rather than in each caller. See also [tenant isolation on shared GPUs](../../ai-infrastructure-and-llm-systems/07-01-multi-tenant-gpu/README.md) for the serving side.

### Testing for leaks

- Seed **canary documents** with unique strings, readable by exactly one principal.
- Run a matrix of principals against queries designed to hit them.
- Assert on resource ids at every stage: candidates, reranker input, context, citations, cache entries and traces. String matching on answers misses paraphrase.
- Check that an unauthorised user gets the same candidate ids whether or not the restricted document exists. With exact vector search and a pre-filter the ids should match. Differences that appear with approximate indexes, or in keyword ranking through shared corpus statistics, are possible side channels to investigate.
- Revoke access and time how long each path keeps serving it, including a warm cache.
- Break the authorisation service and the directory, and require refusal.

Any leak fails the build. Passing shows that the tested paths held, not that no path leaks.

## Worked example

[SIMULATED] Assume ACL changes take 30 s to arrive as events, up to 60 s to process and 10 s to become searchable. Group memberships are cached for 300 s. The authority used for rechecks resolves membership itself, not from that cache, and may be 5 s behind.

```text
document unshared, pre-filter only          30 + 60 + 10 = 100 s
user removed from group, pre-filter only    up to 300 s
with recheck against the authority          up to 5 s for retrieved chunks
cached answer that skips the recheck        until the entry expires
```

A single "revocation lag" figure would hide that these are four different paths.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Filter on indexed ACLs | Fast, full result pages | Staleness, sync pipeline |
| Recheck every candidate | Fresh decisions | Latency, dependency on the authority |
| Store groups, not users | Cheap membership changes | Group resolution per query |
| Shared caches | Hit rate | Hard correctness argument |
| Per-tenant indexes | Stronger isolation | Many indexes to operate |

For sensitive content, pay for the recheck and keep caches narrow. Choose physical separation when the cost of one cross-tenant result is high.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Revoked user still gets the text | Lost event or unrechecked cache | ACL version and cache source ids | Reconcile, recheck on hit |
| Permitted user finds nothing | Group resolution or mapping failure | Resolved groups in the trace | Alert on resolution errors, keep failing closed |
| Restricted text appears in a summary | Mixed inputs | Source ids of the summary | Rebuild per permission set |
| Another tenant's result | Filter missing on one path | Every query builder | Single mandatory query layer |
| Recheck drops many candidates | Index ACLs badly stale | Deny rate over time | Fix sync, treat spikes as incidents |

## Build it yourself

Create two tenants, three groups and documents with inherited folder permissions.

1. Implement filtered search plus recheck, then add an answer cache.
2. Write the leak matrix with canaries and run it on every change.
3. Inject failures: drop one revocation event, remove the tenant filter from one path, make the authority time out and warm the cache before revoking. Record which assertion catches each.

## Check your understanding

1. **Why is a prompt instruction not access control?** The restricted text has already reached the model.
2. **Why both pre-filter and recheck?** One narrows the search using a stale copy, the other verifies the few survivors against the authority.
3. **Who may read a summary of several documents?** Only someone who may read all of them.
4. **Why store group references on chunks?** Membership changes then avoid rewriting chunks.
5. **What should a chunk without an ACL do?** Stay invisible.
6. **What can no retrieval control undo?** Disclosure that already happened.

## Related topics

- [Vector and hybrid search: approximate indexes, filtered queries and score fusion](../03-04-vector-and-hybrid-search/README.md)
- [Freshness, deletion propagation and partitioning at corpus scale](../03-09-freshness-and-partitioning/README.md)
- [Response, semantic and retrieval caches: correctness and invalidation](../09-07-result-caching/README.md)
- [Delegated identity: acting for a user without borrowing all their power](../08-05-delegated-identity/README.md)
- [Threat modelling an agent: data, instructions, authority and egress](../08-01-agent-threat-modelling/README.md)
- [Data governance, retention and residency for inference workloads](../../ai-infrastructure-and-llm-systems/07-05-data-governance/README.md)

## Further reading

- Pang et al., "Zanzibar: Google's Consistent, Global Authorization System", USENIX ATC 2019.
- Morris et al., "Text Embeddings Reveal (Almost) As Much As Text", EMNLP 2023.
- Hardy, "The Confused Deputy", ACM SIGOPS Operating Systems Review, 1988.
