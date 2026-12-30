# Prefix caching and shared-context reuse

> Study notes · AI Infrastructure & LLM Systems · Chapter 3: LLM Serving & Inference Optimisation. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Requests from one application often begin with the same thousands of tokens: a system prompt, tool definitions, examples, a document or the earlier turns of a chat. Recomputing their KV entries on every request burns prefill time and stores identical tensors many times over. Reuse is safe only under a strict condition, and getting that condition wrong either destroys the hit rate or returns values that belong to someone else.

## Mental model

The KV entry at position `i` depends on every token from 0 to `i`, because causal attention in each layer mixes in all earlier positions. The same paragraph at a different offset, or after a different first sentence, produces different values.

So a prefix cache is a **content-addressed store of immutable blocks**, keyed by the whole history that produced each block. A lookup is a longest-prefix match starting at token zero. There is no partial credit for a match in the middle.

## How it works

### Indexing blocks

The index maps token histories to the blocks of a [paged KV pool](../03-04-paged-attention/README.md). Two designs are common.

**Hash chaining.** Each full block gets a hash of its own tokens combined with the hash of the block before it. vLLM's automatic prefix caching works this way, controlled by the `enable_prefix_caching` setting.

```python
def block_hashes(token_ids, block_size, namespace):
    parent = namespace              # model, revision, adapter, tenant salt
    for start in range(0, len(token_ids) - block_size + 1, block_size):
        chunk = tuple(token_ids[start:start + block_size])
        parent = secure_hash((parent, chunk))
        yield parent

def longest_hit(table, token_ids, block_size, namespace):
    blocks = []
    for h in block_hashes(token_ids[:-1], block_size, namespace):
        if h not in table:
            break
        blocks.append(table[h])
    return blocks
```

Here `secure_hash` stands for a collision-resistant hash, because a collision would serve one history's values to another.

**Radix tree.** SGLang's RadixAttention keeps a tree whose edges are token sequences and whose nodes own KV pages. Inserting a sequence that diverges inside an edge splits that edge. The tree shows the sharing structure explicitly, and eviction removes unreferenced leaves in least recently used order.

```mermaid
flowchart TB
    R["Root"] --> S["System prompt and tools<br/>(pinned by 3 requests)"]
    S --> D1["Document A"]
    S --> D2["Document B<br/>(unreferenced, evictable)"]
    D1 --> Q1["Question 1"]
    D1 --> Q2["Question 2"]
    S --> C1["Chat history of user U"]
    C1 --> T1["Newest turn"]
```

Note `token_ids[:-1]` in the code. The engine must run at least the last prompt token to obtain logits, so a fully cached prompt still computes something.

### Request path

```mermaid
sequenceDiagram
    participant R as Router
    participant S as Scheduler
    participant I as Prefix index
    participant G as GPU worker
    R->>S: request with token ids
    S->>I: longest prefix match
    I-->>S: matched blocks
    S->>I: pin matched blocks
    S->>G: prefill the remaining suffix only
    G-->>S: new KV written
    S->>I: publish new full blocks
    Note over S,G: decode proceeds as usual
    S->>I: unpin on finish, abort or preemption
```

Pinning increments each block's reference count before anything else can evict it. Matched blocks skip prefill and also occupy no new memory, so hits raise admission capacity as well as cutting latency. Once unpinned, blocks stay cached until the pool needs space, as described in the [cache lifecycle](../03-05-kv-cache-lifecycle/README.md).

Blocks become reusable only after they are computed. If a burst of requests with a new shared prefix arrives at once, many engines compute it several times. Sending one warming request first avoids that for predictable prefixes such as a newly deployed system prompt.

### What belongs in the key

Anything that changes KV values must be part of the namespace or the hash.

- Model weights and revision, and the adapter for LoRA serving.
- For multimodal input, a hash of the image or audio content. The placeholder token ids can be identical for different images.
- A tenant or trust-domain salt when caches must not be shared.

### Routing decides the hit rate

Each replica has its own cache. With random load balancing, a prefix is recomputed on every replica it lands on and stored on all of them. **Prefix-aware routing** sends requests that share a beginning to the same replica, using a hash of the leading tokens or an approximate tree held in the router. It needs a load bound, or one popular prefix turns a replica into a hot spot. See [request routing](../05-04-request-routing/README.md).

### Prompt layout

The hit ends at the first differing token. Put stable content first and variable content last. A timestamp, request id or user name at the top of a system prompt reduces the hit rate to nothing. Serialising tool schemas with an unstable key order ends the match wherever the order first differs. Application-side patterns are covered in [context assembly](../../applied-ai-and-agent-engineering/06-01-context-assembly/README.md).

### Isolation

A shared cache is observable through timing. A tenant who sends a guessed prefix and receives an unusually fast first token learns that someone recently sent it. Hashing does not prevent this, because the guess produces the same hash. Separate namespaces per tenant close the channel at the cost of sharing across tenants. Sharing a public system prompt globally while salting everything after it is a reasonable middle, if your engine supports that split.

## Worked example

[SIMULATED] Assume 3,000 tokens of system prompt and tools, 200 new tokens per request, a block size of 16, a prefill rate of 20,000 tokens/s and 128 KiB of KV per token.

```text
reusable tokens     = floor(3,000 / 16) x 16        = 2,992
prefill, cold       = 3,200 / 20,000                = 160 ms
prefill, warm       = (3,200 - 2,992) / 20,000      = about 10 ms

100 concurrent requests, KV for the shared part
  no sharing        = 100 x 2,992 x 128 KiB         = about 39 GB
  shared            = 1 x 2,992 x 128 KiB           = about 0.39 GB
```

The latency saving needs only one request. The memory saving grows with concurrency and lasts through decode, because the blocks stay shared. The speed saving does not carry into decode, which still attends over the full prefix for every sequence on every step. Specialised attention kernels can read a shared prefix once for a whole group of sequences, but do not assume your engine does this.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Small blocks or pages | Longer matches | Larger index and more hashing or tree nodes |
| Hash chain | Simple constant-time block lookups | Sharing structure is implicit, matches are block aligned |
| Radix tree | Explicit structure and leaf-first eviction | More complex updates and locking |
| Global sharing | Highest hit rate | Timing side channel between tenants |
| Affinity routing | Far more hits | Less even load and hot replicas |
| Keeping unpinned blocks | Hits across turns | Eviction work and longer retention of user data |

Enable it when requests really share beginnings. For unique prompts it adds hashing and bookkeeping for no benefit, so check the achieved hit rate in tokens, not in requests.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Hit rate near zero | Variable text early in the prompt | Diff the token ids of two requests and find the first difference | Move variable content to the end, make serialisation stable |
| Good hits on one replica, poor overall | Requests spread randomly | Hit rate against replica count | Prefix-aware routing with a load cap |
| Hits fade between chat turns | Blocks evicted before the next turn | Eviction rate and gap between turns | More pool, or a host memory tier |
| Answer reflects the wrong image or adapter | Key omits something that changes values | Contents of the hash namespace | Add the field, flush the cache |
| Time to first token leaks usage | Shared cache across trust boundaries | Latency difference for repeated probes | Per-tenant salt |
| Burst of slow first tokens after a deploy | All replicas cold and the herd recomputes | Hit rate by replica age | Warm known prefixes before taking traffic |

## Build it yourself

1. Implement the hash chain above and a radix tree over the same trace, using a real tokeniser.
2. Add reference counts, a fixed block budget and leaf-first LRU.
3. Inject failures: put a timestamp at the top of the system prompt, omit the adapter id from the namespace while serving two adapters, and start several identical cold requests together.
4. Measure token hit rate, memory held, incorrect reuse detected by comparing stored histories and duplicate computation.

## Check your understanding

1. **Why can a shared paragraph in the middle of two prompts not be reused?** Its KV values depend on everything before it, which differs.
2. **Why does each block hash include its parent?** Identical token blocks after different histories have different values.
3. **Why compute at least one token on a full hit?** Sampling needs the logits of the last position.
4. **Do hits reduce decode cost?** Mostly not. Decode attends over the full sequence whether the blocks are shared or private.
5. **Why does routing matter as much as the cache?** A replica can only reuse what it has computed itself, unless a shared tier exists.
6. **Why does hashing not stop timing attacks?** The attacker supplies the same tokens, so they produce the same key.

## Related topics

- [PagedAttention and block-based KV cache allocation](../03-04-paged-attention/README.md)
- [KV cache lifecycle, eviction, offloading and capacity planning](../03-05-kv-cache-lifecycle/README.md)
- [Request routing, model selection and workload-aware dispatch](../05-04-request-routing/README.md)
- [Multi-tenant GPU architecture and noisy-neighbour controls](../07-01-multi-tenant-gpu/README.md)
- [Context assembly: priority, ordering, provenance and cache-friendly layout](../../applied-ai-and-agent-engineering/06-01-context-assembly/README.md)

## Further reading

- Zheng et al., "SGLang: Efficient Execution of Structured Language Model Programs", NeurIPS 2024.
- Kwon et al., "Efficient Memory Management for Large Language Model Serving with PagedAttention", SOSP 2023.
- vLLM project documentation, automatic prefix caching.
