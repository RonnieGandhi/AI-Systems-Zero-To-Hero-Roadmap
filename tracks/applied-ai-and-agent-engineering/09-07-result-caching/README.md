# Response, semantic and retrieval caches: correctness and invalidation

> Study notes · Applied AI & Agent Engineering · Chapter 9: Operating in Production. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

"How do I cancel my subscription?" and "How do I cancel my order?" are close in embedding space. A semantic cache that serves one for the other returns a confident wrong answer with no model call to blame. An exact cache whose key leaves out the tenant, the permissions or the document version returns an answer computed for someone else, or for a world that has since changed.

## Mental model

A cache hit is a claim that a stored result is still correct for this caller and this request. One rule covers most incidents: **a hit must be something this caller is allowed to receive and that a fresh computation could reasonably produce now.** An exact cache makes that claim on identical inputs. A semantic cache guesses it from similarity.

| Cached item | Key | A hit skips | Risk if wrong |
|---|---|---|---|
| Embedding of a text | Exact text, model version | One embedding call | Very low |
| Tool result for a read | Exact arguments, principal | The tool call | Stale values |
| Retrieved chunk ids | Query, scope, index version | Search and reranking | Weaker evidence, still read by the model |
| Exact response | Every input that affects the answer | The model call | Real if the key is incomplete or data moved |
| Semantic response | Similar query within a scope | The model call | Built into the design as a false-hit rate |

Start reading the table from the top. Reusing retrieval results still lets the model read the current question, which forgives a near miss that answer reuse would not. Provider prompt caching is a different thing: it reuses computation on identical leading tokens and still generates a fresh answer. It is covered in [context assembly](../06-01-context-assembly/README.md).

## How it works

### What may be stored

Store a result only if it passed validation, had no side effects and belongs to a task where reusing one earlier sample is acceptable, such as classification, extraction or a policy FAQ. Do not store errors, refusals or answers that failed checks. Avoid shared entries for account-specific, transactional or time-sensitive requests.

Never cache a turn that requests an action and replay it, because it was a decision made in an earlier situation. Cache tool results for idempotent reads only, with a lifetime per tool that reflects how fast its data changes. Invalidate on writes your own agent makes, or it will not see its own updates.

### Exact keys

The key must contain everything that could change the answer or its permissibility.

```python
def cache_key(request, principal):
    material = {
        "tenant": principal.tenant_id,
        "scope": principal.permission_fingerprint,
        "model": request.model_id,          # pinned version, not a moving alias
        "params": request.sampling_params,
        "messages": request.rendered_messages,
        "tools": request.tool_schemas,
        "output_schema": request.output_schema,
        "sources": sorted(request.source_versions),  # list of (source_id, version)
    }
    blob = json.dumps(material, sort_keys=True, separators=(",", ":"))
    return "resp:v3:" + hashlib.sha256(blob.encode()).hexdigest()
```

Users with the same rights share a permission fingerprint, so add the user id whenever the answer depends on who is asking. Including source versions means retrieval runs before the lookup. To skip retrieval as well, key on a corpus version and accept coarser invalidation.

A permission fingerprint is only as current as the access data it was computed from. If revocation takes minutes to sync, a hit can be served in that window. Check authorisation for the current caller at read time. Where that window is too long, check access to the entry's sources against the authoritative system, not the synced copy. See [permission-aware retrieval](../03-08-permission-aware-retrieval/README.md).

### Semantic lookup

Embed the standalone form of the query, so that "what about that one?" is never used as a key. Search only entries in the caller's scope, apply a threshold and then verify.

```python
def lookup(request, store, embed, same_question):
    scope = (request.tenant, request.permission_hash, request.locale, request.intent,
             request.release_id, request.corpus_version)
    hit = store.nearest(scope, embed(request.query))   # filter first, then search
    if hit is None or hit.score < THRESHOLD or hit.expired():
        return None
    if entities(hit.query) != entities(request.query):  # ids, names, numbers, dates
        return None
    if not same_question(hit.query, request.query):     # small model or cross-encoder
        return None
    return hit
```

`entities` and `same_question` are helpers you write. The scope is matched exactly, never by similarity, and anything known to change the right answer belongs in it. Partition before the similarity search, never as a filter afterwards. Negation and plan names need attention, because embeddings often place "enable the setting" close to "disable the setting". The two checks reduce false hits and do not eliminate them: an extractor misses entities and a verifier is itself a model.

### Reusing retrieval results

Cache chunk ids and versions, not chunk text. On a hit, load the current text by id and run the permission check again. A deleted or revoked chunk then drops out, and if too many drop out you treat the hit as a miss. What this cannot detect is a **new** document that should now rank first, so the corpus version or a short expiry still matters.

### Lookup path and invalidation

```mermaid
flowchart TB
    Q["Request plus caller identity"] --> A{"Caller authorised?"}
    A -->|"no"| X["Reject"]
    A -->|"yes"| E{"Exact key hit?"}
    E -->|"yes"| H["Return cached answer<br/>and log the hit"]
    E -->|"no"| S{"Similar entry in the<br/>same scope?"}
    S -->|"yes"| G{"Threshold, entity and<br/>question checks pass?"}
    G -->|"yes"| H
    G -->|"no"| M["Full pipeline"]
    S -->|"no"| M
    M --> V{"Valid, side effect free<br/>and safe to reuse?"}
    V -->|"yes"| K["Store with source ids<br/>and expiry, then return"]
    V -->|"no"| F["Return without storing"]
    U["Source changed or deleted"] -->|"purge by reverse index"| K
```

Use three invalidation mechanisms together:

1. **A time to live** is the backstop. It bounds staleness and does not remove it.
2. **A version in the namespace** (prompt release, model, schema) means a release starts with a clean cache.
3. **An event-driven purge** uses a reverse index from source id to cache keys, on change, deletion and permission change.

Events get lost and arrive late, which is why the time to live stays. There is also a race: a request reads version 4, the source changes and is purged, and the slow request then stores its version 4 answer. Comparing source versions again at write time narrows this window, but a change can still land between the check and the store. If staleness is costly, compare them on each read. Deletion requests must reach cached responses and stored query embeddings too, as described in [data governance, retention and residency](../../ai-infrastructure-and-llm-systems/07-05-data-governance/README.md).

A response influenced by injected or mistaken content becomes much worse once it is served to everyone who asks something similar, so restrict which traffic may populate shared entries. Validation catches malformed output, not a well formed wrong claim.

### Measuring wrong hits

Hit rate is easy to read from logs. Wrong hits are invisible unless you look.

- **Before launch,** build pairs of queries labelled "same answer" or "different answer", including hard negatives: negations, swapped entities, different numbers, plans or dates. Plot precision and hit rate against the threshold and choose for precision.
- **In shadow mode,** perform the lookup, run the full pipeline anyway and compare what the cache would have served. Two correct answers can be worded differently, so compare with a grader calibrated as in [evaluation methods](../02-03-evaluation-methods/README.md), not by string equality.
- **After launch,** review a random sample of served hits, and track user corrections and repeat questions following a hit.

Shadow comparison measures the cache on real traffic with no user exposure. A short shadow run misses staleness that appears only after entries have aged, so run it for longer than the lifetime you intend to use.

### Operating it

If the cache is unavailable, fall through to the full pipeline and make sure capacity can take it. When a popular key expires, coalesce concurrent misses into one model call and add jitter to expiry times. Log whether each answer came from the cache, which entry and why it matched. Keep a switch that disables the cache and a way to purge by key, scope and namespace.

## Worked example

[SIMULATED] Assume a full request costs 100 units, a cache lookup costs 1 unit, verification cost is ignored and `h` is the hit rate.

```text
expected cost per request = 1 + (1 - h) x 100

h = 0.20   ->  81 units     19% saved
h = 0.02   ->  99 units      1% saved
h = 0.01   -> 100 units     break even

h = 0.30, 2% of hits wrong, 100,000 requests
  wrong answers served = 100,000 x 0.30 x 0.02 = 600
```

A low hit rate barely pays for the extra component, and a high one multiplies the effect of false hits. The last figure is the one to take to the product owner, because whether it is acceptable is a product decision.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Exact response cache | No false matches from similarity | Low hit rate on free text |
| Semantic response cache | Catches paraphrases | False hits, threshold upkeep, an embedding and search on every lookup |
| Cache retrieval results only | Skips search and reranking | Model cost remains |
| Long time to live | More hits | Staler answers |
| Event-driven purge | Fresh quickly | Source tracking and plumbing |
| Narrow scope | Safety | Fewer hits |

Add exact caching first, for side effect free tasks with repeated inputs. Add semantic caching only where a wrong reuse is harmless or easy to detect, and after checking the false-hit rate on your own traffic.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| A user sees another tenant's data | Key or scope lacks tenant or permissions | Key material of the leaked entry | Purge the namespace, fix the key, treat as a security incident |
| Right answer to a different question | Threshold too loose | The matched query in the trace | Raise the threshold, add entity checks |
| Old policy still quoted | No link from source to entry | Source versions on the entry | Reverse index and event-driven purge |
| An action repeats or hits the wrong record | A tool-call turn was cached and replayed | Whether stored outputs contain tool calls | Never cache action turns |
| One bad answer served many times | Unvalidated or poisoned entry | Who created it and from what | Delete, restrict writers, verify before storing |
| Load spikes when an entry expires | Concurrent misses on a popular key | Identical in-flight calls | Single-flight and jittered expiry |
| Behaviour unchanged after a prompt release | Release missing from namespace | Release id on the served entry | Include it |

## Build it yourself

Put an exact cache and then a semantic cache in front of a small question answering pipeline with a fake model.

1. Implement the key builder and the reverse index from source id to keys.
2. Label a few hundred query pairs and sweep the threshold, recording precision and hit rate.
3. Inject faults: drop the tenant from the key, update a source without sending the purge event and update a source while a slow request is in flight.
4. Replay a trace with two tenants and count cross-tenant and stale hits.
5. Poison one entry and see how many later requests receive it before you detect it.

## Check your understanding

1. **Why is temperature zero not what makes response caching safe?** It does not guarantee identical outputs, and safety depends on whether reusing an earlier sample is acceptable for this caller and this data.
2. **Where must authorisation be checked for a hit?** At read time for the current caller, not only when the entry was written.
3. **Why is caching retrieval results safer than caching answers?** The model still reads the actual question and can discount irrelevant evidence.
4. **Why tune for precision before hit rate?** A false hit is delivered directly to a user with no further check.
5. **How do you invalidate when one document changes?** Look up affected entries in a reverse index from source id, with a time to live as the backstop.
6. **Why can a purge still leave a stale entry?** A request that read the old version can store its result after the purge ran.

## Related topics

- [Context assembly: priority, ordering, provenance and cache-friendly layout](../06-01-context-assembly/README.md)
- [Permission-aware retrieval and tenant isolation](../03-08-permission-aware-retrieval/README.md)
- [Freshness, deletion propagation and partitioning at corpus scale](../03-09-freshness-and-partitioning/README.md)
- [Embedding models, similarity geometry and re-embedding migrations](../03-03-embeddings-and-similarity/README.md)
- [Latency and unit economics measured per successful task](../09-08-latency-and-cost/README.md)
