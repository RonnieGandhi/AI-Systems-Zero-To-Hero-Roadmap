# Prompt, response and semantic caching strategies

> Study notes · Applied AI & Agent Engineering · Chapter 7: Production AI Systems. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An agent resends the same instructions and tool schemas on every step, and many users ask the same question in slightly different words. Caching removes that repeated work, but every cache hit is a claim that an old computation is still right for this caller. When the key leaves out the tenant, the permissions or the document version, the cache returns a confident answer that was computed for someone else or for a world that has since changed.

## Mental model

Three kinds of cache sit at different layers. Tell them apart by what a hit skips and what has to match.

| Cache | A hit skips | What must match | Risk of a wrong answer from a hit |
|---|---|---|---|
| Prompt (prefix) | Reprocessing the start of the input | An exact token prefix | None added, because the model still generates from the same input |
| Exact response | The whole model call | Every input that affects the answer | Real if the key is incomplete or the data moved |
| Semantic response | The whole model call | Meaning, as judged by similarity | Built into the design as a false-hit rate |

For the last two, one rule covers most incidents: a hit must be something this caller is allowed to receive and that a fresh computation could reasonably produce now.

## How it works

### Prompt caching is about prefix stability

The serving side keeps internal state for a token prefix and reuses it when a later request begins with the same tokens. [Prefix caching and shared-context reuse](../../ai-infrastructure-and-llm-systems/03-06-prefix-caching/README.md) covers the mechanics. What the application controls is how long the shared prefix is, so order content from most stable to most volatile.

```text
| tool schemas | system instructions | reference material | history (append only) | new input |
|<-------- shared across runs --------------------------->|<- shared within run ->|<-- new -->|
```

Several ordinary choices break the prefix without raising any error:

- A timestamp, request ID or user name near the top of the system prompt.
- Tool lists or JSON built from unordered maps, so the serialised order changes between calls.
- Rewriting, re-summarising or trimming earlier turns. Everything after the first changed token is recomputed.
- Adding or removing a tool mid-run, which is a real tension with [dynamic tool loading](../05-04-dynamic-tool-loading/README.md).

Providers differ. Some cache automatically and some need explicit markers, writes and reads may be priced differently, entries expire (often after a period of inactivity) and short prefixes may not qualify. The provider's request format also decides whether tool schemas or system instructions come first, so treat the order above as a typical one and check the documentation. Read the cached token counts in the usage response and alert when the cached share falls.

### Exact response caching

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

Users with the same rights share a permission fingerprint, so add the user ID whenever the answer depends on who is asking.

Including source versions means retrieval runs before the lookup. To skip retrieval as well, key on a corpus version and accept coarser invalidation.

Store a result only if it passed validation, had no side effects and belongs to a task where reusing one earlier sample is acceptable, such as classification, extraction or a policy FAQ. Never cache a turn that requests an action and replay it, because it was a decision made in an earlier situation. When a popular key expires, coalesce concurrent misses into one model call and add jitter to expiry times.

### Semantic caching

[Semantic caching and retrieval-result reuse](../02-07-semantic-caching/README.md) covers embeddings, thresholds and evaluation. Two production rules matter here. Partition by tenant, permission scope and intent before the similarity search, never as a filter afterwards. Pull entities that change the answer (account numbers, dates, product versions, negation) out of the free text and into the exact part of the key, because embeddings often place "enable the setting" close to "disable the setting".

### Tool and retrieval result caching

Cache idempotent reads only, with a lifetime per tool that reflects how fast its data changes. Invalidate on writes your own agent makes, or it will not see its own updates. Check authorisation on every read of the cache.

### Lookup path and invalidation

```mermaid
flowchart TB
    Q["Request plus caller identity"] --> A{"Caller authorised?"}
    A -->|"no"| X["Reject"]
    A -->|"yes"| E{"Exact key hit?"}
    E -->|"yes"| H["Return cached answer"]
    E -->|"no"| S{"Similar entry in the<br/>same partition?"}
    S -->|"yes"| G{"Entities and freshness<br/>checks pass?"}
    G -->|"yes"| H
    G -->|"no"| M["Model call<br/>(stable prefix reused)"]
    S -->|"no"| M
    M --> V{"Valid and free of<br/>side effects?"}
    V -->|"yes"| K["Cache store, then return<br/>(entry plus source links)"]
    V -->|"no"| F["Return without storing"]
    U["Source changed or deleted"] -->|"purge by reverse index"| K
```

Use three invalidation mechanisms together. A time-to-live is the backstop. A version in the namespace (prompt, model, schema) means a release starts with a clean cache. An event-driven purge uses a reverse index from source ID to cache keys. Deletion requests must reach cached responses and stored query embeddings too, as described in [data governance, retention and residency](../../ai-infrastructure-and-llm-systems/07-05-data-governance/README.md).

## Worked example

### Prompt caching across one run

[SIMULATED] Assume a 6,000-token stable prefix, history that grows 800 tokens per step, 10 calls and 300 output tokens per call. Assume prices in units per 1,000 tokens: input 1.0, cache write 1.25, cache read 0.1, output 5.0. Each call reads what the previous call cached and writes the new part.

```text
input tokens      = 10 x 6,000 + 800 x (0 + 1 + ... + 9)  = 96,000
output cost       = 10 x 300 / 1,000 x 5.0                = 15.0

no caching        : 96.0 input + 15.0 output              = 111.0

incremental caching
  written         = 6,000 + 9 x 800 = 13,200 tokens x 1.25 = 16.5
  read            = 96,000 - 13,200 = 82,800 tokens x 0.1  =  8.3
  total           = 16.5 + 8.3 + 15.0                      = 39.8

per-call timestamp in the first line, cache markers left on
  everything is written, nothing is read: 96.0 x 1.25 = 120.0, total 135.0
```

The same feature cuts the bill by almost two thirds or raises it above the uncached figure, depending on one line at the top of the prompt.

### What a false-hit rate means

[SIMULATED] Assume a semantic cache with a 30% hit rate, of which 2% are false hits, over 100,000 requests. Wrong answers served from cache are `100,000 x 0.30 x 0.02 = 600`. Whether that is acceptable is a product decision, not a tuning detail.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Long, frozen prefix | Higher cached share | Less freedom to reorder or trim per step |
| Frequent history compaction | Smaller input | The cached prefix is invalidated each time |
| Exact response cache | Predictable correctness | Low hit rate on free text |
| Semantic response cache | More hits | False hits, partitioning work, an embedding and search on every lookup |
| Long time-to-live | More hits | Staler answers |
| Per-user partitions | Strong isolation | Much less reuse |

Start with prompt caching, because it leaves the question put to the model unchanged. Add exact caching for side-effect-free tasks with repeated inputs. Add semantic caching only where a wrong reuse is harmless or easy to detect, and after checking the false-hit rate on your own traffic.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| A user sees another tenant's data | Key or partition lacks tenant or permission scope | Key material of the leaked entry | Add the scope, purge the namespace, treat as a security incident |
| Answers stay stale after a document edit | No link from source to entry | Source versions recorded on the entry | Reverse index and event-driven purge |
| Cached token share collapses after a release | Volatile or reordered content early in the prompt | Diff two consecutive requests from the first byte | Stable serialisation, move volatile parts to the end |
| Caching raises cost | Write premium with little reuse | Ratio of cached reads to writes | Mark only segments that are reused |
| An action repeats or hits the wrong record | A tool-call turn was cached and replayed | Whether stored outputs contain tool calls | Never cache action turns |
| Load spikes when an entry expires | Concurrent misses on a popular key | Identical in-flight calls | Single-flight and jittered expiry |
| One bad answer served many times | Unvalidated output was stored | Checks on the write path | Validate before writing, support purge by key and namespace |

## Build it yourself

Put an exact response cache in front of a fake model, with a list of source versions on each request.

1. Implement the key builder and the reverse index from source ID to keys.
2. Inject two faults: drop the tenant from the key, then update a source without sending the purge event.
3. Replay a trace with two tenants and count cross-tenant hits and stale hits.
4. Fix both and record how the hit rate changes.

## Check your understanding

1. **Why does a per-call timestamp at the top of the prompt defeat prompt caching?** Matching is on an exact prefix, so everything after the first difference is recomputed.
2. **Why is temperature zero not what makes response caching safe?** It does not guarantee identical outputs, and safety depends on whether reusing an earlier sample is acceptable for this caller and this data.
3. **Where must authorisation be checked for a cache hit?** At read time for the current caller, not only when the entry was written.
4. **Why should a cached tool-call turn never be replayed?** It is an instruction to act that was chosen for a different state of the world.
5. **How do you invalidate when one source document changes?** Look up affected entries in a reverse index from source ID, with a time-to-live as the backstop.
6. **When is semantic caching the wrong choice?** When small differences in wording change the correct answer, as with account-specific or negated queries.

## Related topics

- [Semantic caching and retrieval-result reuse](../02-07-semantic-caching/README.md)
- [Latency, token usage and cost optimisation](../07-03-latency-and-cost/README.md)
- [Context assembly: selecting and ordering information for each step](../05-01-context-assembly/README.md)
- [Prefix caching and shared-context reuse](../../ai-infrastructure-and-llm-systems/03-06-prefix-caching/README.md)
- [KV cache lifecycle, eviction, offloading and capacity planning](../../ai-infrastructure-and-llm-systems/03-05-kv-cache-lifecycle/README.md)

## Further reading

- Anthropic documentation, "Prompt caching".
- OpenAI documentation, "Prompt caching".
