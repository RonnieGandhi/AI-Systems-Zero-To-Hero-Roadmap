# Semantic caching and retrieval-result reuse

> Study notes · Applied AI & Agent Engineering · Chapter 2: Tool Use, Retrieval & RAG. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

"How do I cancel my subscription?" and "How do I cancel my order?" are close in embedding space. A semantic cache that serves one for the other returns a confident wrong answer with no model call to blame, and a cache keyed on text alone can hand one tenant's answer to another. Reuse saves money only when the system can justify that two requests really are equivalent.

## Mental model

A cache hit is a claim that a stored result is still correct for this request. An exact cache makes that claim on identical inputs. A semantic cache **guesses** it from similarity. The guess needs a scope that limits which entries are eligible, a threshold, sometimes a check and a rule for when entries stop being true.

## How it works

### What can be reused

| Cached item | Key | Risk if wrong |
|---|---|---|
| Embedding of a text | Exact text, model version | Very low |
| Tool or API result | Exact arguments, principal | Stale values |
| Retrieved chunk ids | Similar query, scope, index version | Weaker evidence, still read by the model |
| Final answer | Similar query, scope, everything that shaped it | A wrong answer served directly |

Start at the top. Reusing retrieval results still lets the model read the current question, which forgives a near miss that answer reuse would not. This is different from [prefix caching](../../ai-infrastructure-and-llm-systems/03-06-prefix-caching/README.md), where the engine reuses computation on identical leading tokens and still generates a fresh answer.

### Lookup

Embed the standalone form of the query, so that "what about that one?" is never used as a key. Search only entries in the caller's scope, apply a threshold and then verify.

```python
def lookup(request, store, embed, same_question):
    scope = (request.tenant, request.permission_hash, request.locale,
             request.bundle_id, request.corpus_version)
    hit = store.nearest(scope, embed(request.query))   # filter first, then search
    if hit is None or hit.score < THRESHOLD or hit.expired():
        return None
    if entities(hit.query) != entities(request.query):  # ids, names, numbers, dates
        return None
    if not same_question(hit.query, request.query):     # small model or cross-encoder
        return None
    return hit
```

`entities` and `same_question` are helpers you write. The scope is matched exactly, never by similarity. Anything that changes the right answer belongs in it.

```mermaid
flowchart TB
    Q["Standalone query<br/>and session scope"] --> C{"Cacheable?<br/>not personal or live"}
    C -->|"no"| P["Full pipeline"]
    C -->|"yes"| N["Nearest entry<br/>within scope"]
    N --> T{"Above threshold<br/>and verified?"}
    T -->|"yes"| H["Serve cached result<br/>and log the hit"]
    T -->|"no"| P
    P --> V{"Cacheable, passed checks<br/>and safe to store?"}
    V -->|"yes: store"| W[("Entries with source<br/>ids and expiry")]
    E["Source changed or deleted"] -->|"evict by source id"| W
    N -.->|"cache unavailable"| P
```

### Choosing the threshold

Build pairs of queries labelled "same answer" or "different answer", including the hard negatives: negations, swapped entities, different numbers, plans or dates. Plot precision and hit rate against the threshold and choose for precision. A hit rate you like at a precision you cannot explain to a user is not a saving.

### Invalidation

A time to live bounds staleness but does not remove it. Record the source document ids and versions behind each entry and evict when any of them changes, is deleted or has its permissions altered. Bumping a corpus version in the scope is a blunt and reliable alternative. Deletion requests must reach the cache too.

Write carefully. Do not store errors, refusals or answers that failed checks. A response influenced by injected or mistaken content becomes much worse once it is served to everyone who asks something similar, so restrict which traffic is allowed to populate shared entries.

### Reusing retrieval results safely

Cache chunk ids and versions, not chunk text. On a hit, load the current text by id and run the permission check again. A deleted or revoked chunk then drops out, and if too many drop out you treat the hit as a miss. What this cannot detect is a **new** document that should now rank first, so the corpus version or a short expiry still matters.

### Operating it

Start in shadow mode: perform the lookup, run the full pipeline anyway and compare what the cache would have served. This measures precision on real traffic with no user exposure. After launch, keep sampling hits for review and provide a way to disable the cache and purge by scope. When many identical requests miss at once, let one compute the value and the others wait, so that an expiry does not produce a burst against the model. Log whether each answer came from the cache, which entry and why it matched.

## Worked example

[SIMULATED] Assume a full request costs 100 units, a cache lookup costs 1 unit and verification cost is ignored.

```text
expected cost = 1 + (1 - h) x 100        h = hit rate

h = 0.20   ->  81 units     19% saved
h = 0.02   ->  99 units      1% saved
h = 0.01   -> 100 units     break even

with h = 0.20 and 2% of hits wrong:  4 wrong answers per 1,000 requests
```

The last line is the one to take to the product owner. A low hit rate barely pays for the extra component, and a high one multiplies the effect of false hits.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Exact cache | No false matches | Low hit rate on free text |
| Semantic cache | Catches paraphrases | False hits, threshold upkeep |
| Cache answers | Largest saving | Highest correctness risk |
| Cache retrieval results | Skips search and rerank | Model cost remains |
| Time to live | Simple | Stale window |
| Event-driven eviction | Fresh quickly | Source tracking and plumbing |
| Narrow scope | Safety | Fewer hits |

Semantic caching suits high-volume, repetitive, public and slowly changing questions. Avoid it for account-specific, transactional or time-sensitive requests. [Caching strategies](../07-02-caching-strategies/README.md) compares it with other layers.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Right answer to a different question | Threshold too loose | The matched cached query in the trace | Raise threshold, add entity checks |
| Old policy still quoted | No source-based eviction | Entry age against document update time | Evict by source id |
| User sees another tenant's detail | Scope missing tenant or permissions | Scope fields on the entry | Purge, then make scope mandatory |
| Bad answer keeps returning | Poisoned entry | Who created it and from what | Delete, restrict writers, verify before store |
| Hit rate near zero | Raw chat turns or narrow scope | Query form used as key | Cache standalone queries |
| Behaviour frozen after a prompt release | Bundle missing from scope | Bundle id on served entry | Include it |

## Build it yourself

Put a cache in front of a small question answering pipeline.

1. Label a few hundred query pairs and sweep the threshold, recording precision and hit rate.
2. Add entity and verification checks and compare.
3. Inject failures: update a source document, and send near-identical queries from two tenants. Confirm eviction and isolation.
4. Poison one entry and see how many later requests receive it before you detect it.

## Check your understanding

1. **What does a semantic cache assume?** That similar queries deserve the same answer, which is often false for swapped entities or negation.
2. **Why is caching retrieval results safer than caching answers?** The model still reads the actual question and can discount irrelevant evidence.
3. **What belongs in the scope?** Everything that changes the correct answer, such as tenant, permissions, locale, bundle and corpus version.
4. **Why tune for precision before hit rate?** A false hit is delivered directly to a user with no further check.
5. **How do you evict after a document changes?** Store source ids with each entry and delete by them.
6. **How does this differ from prefix caching?** Prefix caching saves computation on identical tokens and never reuses an answer.

## Related topics

- [Embeddings, vector representations and similarity measures](../02-03-embeddings-and-similarity/README.md)
- [Prompt, response and semantic caching strategies](../07-02-caching-strategies/README.md)
- [Query rewriting, expansion, decomposition and routing](../02-05-query-rewriting-routing/README.md)
- [Retrieval over large corpora: indexing, freshness and partitioning](../02-09-indexing-freshness-partitioning/README.md)
- [Prefix caching and shared-context reuse](../../ai-infrastructure-and-llm-systems/03-06-prefix-caching/README.md)
