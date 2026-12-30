# KV cache lifecycle, eviction, offloading and capacity planning

> Study notes · AI Infrastructure & LLM Systems · Chapter 3: LLM Serving & Inference Optimisation. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Every request creates KV cache on the scarcest memory in the system, and that cache is only valid for the exact tokens that produced it. When the pool fills, the engine has to choose between stopping admissions, taking memory from a running sequence, or discarding something that might have been reused. Those choices set both the capacity of the server and its worst latency.

## Mental model

Treat the KV pool as a page cache with pinned pages. A block used by a running sequence is pinned and cannot be reclaimed without stopping that sequence. A block whose owner has finished is only a cache entry: keep it while there is room, drop it when something else needs the space. Lower memory tiers hold entries that are too valuable to drop and too cold for the GPU.

Everything in the cache can be recomputed from the request's inputs, which for text are just token ids. So every retention or offload decision is really a comparison: is fetching this cheaper than computing it again?

## How it works

### How big it is

```text
bytes per token = 2 x layers x kv_heads x head_dim x bytes per value
```

Grouped-query and multi-query attention shrink `kv_heads` below the number of query heads. Some architectures, such as the multi-head latent attention introduced in DeepSeek-V2, cache a compressed representation instead. Many engines can also store entries in 8-bit formats, at some cost in accuracy that you must evaluate for your model.

Under tensor parallelism each GPU holds its share of the heads. When there are fewer KV heads than ranks, engines typically replicate heads across ranks, so adding GPUs stops reducing KV memory per GPU.

### Block states

```mermaid
stateDiagram-v2
    state "Free" as free
    state "Pinned by running sequences" as pinned
    state "Cached and evictable" as cached
    state "Offloaded to a slower tier" as away
    [*] --> free
    free --> pinned : allocate
    pinned --> cached : last owner finishes
    pinned --> free : partial or uncacheable block released
    cached --> pinned : prefix hit
    cached --> free : evicted
    cached --> away : demoted
    pinned --> away : swapped out on preemption
    away --> pinned : loaded back
    away --> [*] : expired
```

Only full blocks with a known token history are worth keeping. The partly filled last block of a sequence is normally returned to the free list.

### Admission and headroom

At admission the engine knows the prompt length but not the output length. A scheduler that admits whenever the prompt fits gets high utilisation and regular preemption. One that reserves `max_tokens` never preempts for lack of blocks, but leaves much of the pool idle when outputs are short. The practical middle is to admit on the prompt and keep a watermark of free blocks for the growth of sequences already running.

### Preemption

When a running sequence needs a block and none is free or evictable, someone stops. Under first come, first served the usual victim is the running sequence that arrived or was admitted last, which protects the work already invested in older requests. Priority schedulers pick by class first. The victim's cache is then either dropped or swapped.

[SIMULATED] Assume a victim holding 4,000 tokens at 128 KiB each (524 MB), a host link that sustains 25 GB/s and a prefill rate of 30,000 tokens/s.

```text
recompute  = 4,000 / 30,000            = about 133 ms of GPU time
swap       = 2 x 524 MB / 25 GB/s      = about 42 ms of link time (out and back)
```

Here swapping is cheaper, and the copy can overlap with computation. A much slower link, or prefill that is much faster relative to the size of the cache, reverses the answer. Recompute is simpler and needs no host memory, which is why it is a common default. Watch for a sequence that is preempted repeatedly, and age its priority upwards so it eventually completes.

### Eviction

Eviction applies only to unpinned entries. Least recently used is the common baseline, with one structural rule: a block is reusable only if every block before it is also present, so reclaim from the tail of a chain first. [Prefix caching](../03-06-prefix-caching/README.md) covers the index that makes this possible.

Lazy eviction is usually right. Leave finished blocks in place until an allocation needs them, because holding them costs nothing while nothing else wants the memory.

### Offloading tiers

| Tier | Capacity | Access cost | Typical use |
|---|---|---|---|
| GPU memory | Smallest | None | Running sequences and hot prefixes |
| Host memory | Larger | A transfer over the host link | Preempted sequences, idle chat sessions |
| Local NVMe | Much larger | Higher latency, lower bandwidth | Long-lived shared documents |
| Remote shared store | Effectively unbounded | Network round trip plus transfer | Reuse across replicas |

Load from a tier only when the fetch beats recompute, including queueing on the link. Where there are blocks to receive the data, start the transfer while the request is still queued, so the copy hides behind waiting time. A lower-tier read that fails or times out must fall back to recompute, never fail the request.

Entries in a shared tier need a key that includes everything that affects the values or their meaning: model and revision, adapter, KV data type and block layout, plus the token history and any non-text inputs. A missing field means a replica with a different build can read incompatible data.

### Ending a lifecycle

Release happens on completion, stop sequence, length limit, client cancellation, timeout, engine error and model unload. Funnel all of them through one function.

Cached KV is derived from user content. Decide how long it may live, whether it can cross a tenant boundary and how you purge it on request. An offload tier turns a transient buffer into stored data, with the obligations described in [data governance](../07-05-data-governance/README.md).

## Worked example

### Sizing the pool

[SIMULATED] Assume an 80 GB GPU. Leave 8 GB unallocated, with 16 GB of weights and 6 GB of peak activations and runtime overhead. Assume 128 KiB of KV per token.

```text
KV pool          = 80 - 8 - 16 - 6            = 50 GB
tokens that fit  = 50 GB / 131,072 bytes      = about 381,000

load: 8 requests/s, mean prompt 3,000, mean output 300
residence time   = 0.2 s prefill + 300 x 30 ms = 9.2 s
concurrency      = 8 x 9.2                     = about 74 sequences   (Little's law)
tokens per seq   = 3,000 + 300 / 2             = 3,150 (lifetime average)
live tokens      = 74 x 3,150                  = about 233,000        (61% of pool)

burst at 1.5x arrivals
live tokens      = 111 x 3,150                 = about 350,000        (92% of pool)
```

The mean load fits with room for a prefix cache. The burst leaves almost none, and a few very long prompts would push it into preemption. Size from the upper percentiles of prompt length and arrival rate, then check residence time again, because larger batches slow each step and raise concurrency further.

### Why idle sessions do not stay on the GPU

[SIMULATED] 1,000 idle chat sessions with 10,000 tokens of history each need `1,000 x 10,000 x 128 KiB`, about 1.3 TB. That is far beyond the pool, so sessions compete through LRU, move to a lower tier or pay prefill again on the next turn.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Recompute on preemption | No host memory, simple | GPU time and a latency spike for the victim |
| Swap on preemption | No repeated prefill | Host memory and transfer bandwidth |
| Quantised KV entries | Roughly halved memory for 8-bit against 16-bit | Possible quality loss, extra conversion work |
| Host or remote tier | More reuse across turns and replicas | More moving parts, governance and key management |
| High free watermark | Fewer preemptions | Lower concurrency |

Start with recompute, on-GPU LRU and a measured watermark. Add a tier only after traces show that reusable prefixes are being evicted before their next use and that fetching them would be faster than computing them.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Throughput collapses under load | Preemption thrash: work is repeatedly discarded | Preemptions per request and re-prefilled tokens | Lower the running limit, reject or queue earlier |
| One request never finishes | It is always chosen as the victim | Preemption count per request | Priority ageing, cap on preemptions |
| Offload makes latency worse | Fetch slower than recompute, or a congested link | Load time against prefill time for the same length | Minimum length for offload, deadline with fallback |
| Wrong output after an upgrade | Shared tier entries reused across incompatible builds | Fields in the cache key | Version the key namespace, flush on rollout |
| Host runs out of memory | Unbounded swap space or too much pinned memory | Offload tier occupancy | Hard limit with eviction |
| Deleted data is still held by the server | Cached blocks outlive the source record | Retention of each tier | TTLs and a purge path per tenant |

## Build it yourself

Extend a scheduler simulator with a block pool, an LRU set of unpinned blocks and one slower tier with a configurable bandwidth.

1. Replay a trace of multi-turn chats and record hit rate, preemptions and re-prefilled tokens.
2. Compare recompute with swap while varying the link speed.
3. Inject failures: a burst of long prompts, then a lower tier that becomes ten times slower, then one that returns errors.
4. Confirm that every request still completes and that pinned plus cached plus free always equals the pool.

## Check your understanding

1. **Why is offloading optional for correctness?** The cache can always be rebuilt from the inputs that produced it, so losing it only costs time.
2. **Which blocks cannot be evicted?** Those referenced by a running sequence.
3. **When does swapping beat recomputing?** When moving the bytes out and back is faster than prefilling the same tokens.
4. **Why evict from the tail of a cached chain?** Later blocks are useless without their predecessors, but earlier blocks remain useful alone.
5. **Why can adding tensor-parallel GPUs stop helping KV capacity?** Once ranks outnumber KV heads, engines typically replicate heads, so per-GPU KV memory no longer falls.
6. **What does Little's law give you here?** Concurrency from arrival rate and time in system, which you multiply by tokens held to size the pool.

## Related topics

- [PagedAttention and block-based KV cache allocation](../03-04-paged-attention/README.md)
- [Prefix caching and shared-context reuse](../03-06-prefix-caching/README.md)
- [Disaggregated prefill and decode architectures](../03-08-disaggregated-prefill-decode/README.md)
- [Admission control, queueing and backpressure](../03-10-admission-control-backpressure/README.md)
- [GPU memory accounting: weights, activations, temporary buffers and KV cache](../01-06-gpu-memory-accounting/README.md)
- [Capacity planning, performance modelling and inference cost attribution](../06-08-capacity-planning-cost/README.md)

## Further reading

- Kwon et al., "Efficient Memory Management for Large Language Model Serving with PagedAttention", SOSP 2023.
- DeepSeek-AI, "DeepSeek-V2: A Strong, Economical, and Efficient Mixture-of-Experts Language Model", 2024.
- Little, "A Proof for the Queuing Formula: L = λW", Operations Research, 1961.
