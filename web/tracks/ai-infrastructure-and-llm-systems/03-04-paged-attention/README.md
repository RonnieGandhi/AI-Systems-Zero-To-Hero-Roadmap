# PagedAttention and block-based KV cache allocation

> Study notes · AI Infrastructure & LLM Systems · Chapter 3: LLM Serving & Inference Optimisation. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A server cannot know how long a sequence will become when it admits it, yet the KV cache for that sequence grows with every token. Reserving contiguous memory for the longest possible output leaves most of the pool empty, and growing a contiguous buffer means copying it. Since free KV memory is what limits how many sequences share a batch, wasted memory is lost throughput.

## Mental model

PagedAttention applies the idea behind virtual memory to the KV cache. The cache is a pool of equal-sized **blocks** (pages). Each sequence has a **block table** (page table) that maps its token positions to blocks, which may sit anywhere in the pool. There is no memory management unit doing the translation, so the attention kernel does it.

Two properties matter. Because all blocks are the same size, any free block can serve any request, so holes can never be the wrong shape. Because sequences reach memory only through a table, two sequences can point at the same block.

## How it works

### What contiguous allocation wastes

| Waste | Cause |
|---|---|
| Over-reservation | Space held now for tokens that will only be written later |
| Internal fragmentation | Reserved slots that are never used because the sequence stopped early |
| External fragmentation | Free gaps between buffers that are too small for the next request |

Block allocation removes external fragmentation and reservation waste. What remains is the unfilled tail of each sequence's last block, at most `block_size - 1` positions.

### The pool and the table

At startup the engine allocates one large region of GPU memory and never asks the device allocator for KV memory again. One block holds keys and values for a fixed number of positions, for example 16, across every layer. The physical layout varies by engine.

```text
pool:   block 0 | block 1 | block 2 | block 3 | block 4 | block 5 | ...
        each block = [K, V] x layers x block_size x kv_heads x head_dim

request A: 37 tokens, block_size 16
  logical positions    0..15      16..31     32..36
  block table          [ 7,         2,         9 ]      block 9 holds 5 of 16 positions

lookup of position p:  block = table[p // block_size]
                       slot  = p % block_size
```

A free list makes allocation and release constant-time. The scheduler runs on the CPU and only handles block ids. Before each step it sends the workers the block tables of the running sequences.

Under [tensor parallelism](../02-02-tensor-parallelism/README.md) each rank stores the KV entries for its own heads in its own pool. Block id 7 refers to the same token positions on every rank, so one table and one allocator serve the whole group.

### Attention over scattered blocks

For each query, the kernel walks the sequence's table, loads keys and values block by block, and accumulates the softmax across blocks as it goes. Blocks are processed in logical order for position bookkeeping, while their physical addresses can be random. The flash-attn library exposes this pattern through `flash_attn_with_kvcache` with a `block_table` argument, and several engines ship their own kernels.

The indirection costs a little. Reads are contiguous only within a block, so very small blocks give the memory system short runs. The gain from fitting more sequences in a batch is normally far larger than that cost.

### Writing during a step

```mermaid
flowchart TB
    N["Sequence needs to write position p"] --> H{"Table already has<br/>a block for p?"}
    H -->|"no"| A{"Free list<br/>empty?"}
    H -->|"yes"| R{"Reference count<br/>above 1?"}
    A -->|"no"| T["Take a block and<br/>append it to the table"]
    A -->|"yes"| E["Evict an unused cached block<br/>or preempt a sequence"]
    E --> A
    R -->|"no"| W["Write in place"]
    R -->|"yes"| C["Copy on write:<br/>allocate a block, copy,<br/>repoint table, decrement old count"]
    T --> W
    C --> W
```

Allocation happens before the forward pass, for every position that step will write. If it cannot be satisfied, the step is not launched with that sequence in it. What the engine does next is a matter of [cache lifecycle policy](../03-05-kv-cache-lifecycle/README.md).

### Sharing and copy on write

Each physical block carries a **reference count**: the number of tables that point at it. Forking a sequence, for parallel sampling of several completions or for beam search, copies the table and increments the counts. No tensor data moves.

The forks diverge as soon as they sample different tokens. A full shared block needs no copy, because none of its slots will be written again while others hold it. A partly filled shared block is different, so the first writer copies it and writes into the copy. Release is the reverse of allocation: decrement every block in the table and return blocks that reach zero to the free list.

This invariant underpins [prefix caching](../03-06-prefix-caching/README.md). A full block is immutable, so it can be indexed by the token history that produced it and handed to later requests.

### A minimal allocator

```python
class BlockPool:
    def __init__(self, num_blocks: int):
        self.free = list(range(num_blocks))
        self.refs = [0] * num_blocks

    def alloc(self) -> int:
        block = self.free.pop()        # raises IndexError when the pool is exhausted
        self.refs[block] = 1
        return block

    def fork(self, table: list[int]) -> list[int]:
        for block in table:
            self.refs[block] += 1
        return list(table)

    def writable(self, table: list[int], index: int, copy_block) -> int:
        block = table[index]
        if self.refs[block] > 1:
            fresh = self.alloc()
            copy_block(src=block, dst=fresh)
            self.refs[block] -= 1
            table[index] = fresh
        return table[index]

    def release(self, table: list[int]) -> None:
        for block in table:
            self.refs[block] -= 1
            if self.refs[block] == 0:
                self.free.append(block)
        table.clear()
```

Real allocators add a second state for blocks with no owner whose contents are still worth keeping, which is how cached prefixes survive between requests.

### Models that do not fit the simple picture

Some attention variants only need part of the history. With sliding window attention, blocks that fall outside the window can be released while the sequence is still running. Models that mix full and windowed layers need the allocator to track the layer types separately. Support differs by engine, so check it for the architecture you serve.

## Worked example

[SIMULATED] Assume a 20 GiB KV pool and 128 KiB of KV cache per token, which holds 163,840 tokens. Requests average 500 prompt tokens and 300 output tokens, with `max_tokens` set to 2,000.

```text
contiguous, reserve prompt + max_tokens
  per request = 2,500 tokens         concurrent = 163,840 / 2,500 = 65
  used at the end of an average request = 800 / 2,500 = 32% of its reservation

paged, block_size 16, allocate on demand
  per request at its longest  = about 800 + 8 wasted  = 808 tokens
  concurrent, if all were at their longest            = 163,840 / 808 = 202
  concurrent, using the lifetime average of 500 + 150 = about 250 (needs preemption)
```

The last line is optimistic. It assumes requests are spread evenly across their lifetimes and that none run long together. The gap between 202 and 250 is the headroom you trade against preemption risk.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Small blocks | Less tail waste, finer prefix sharing | Bigger tables, more bookkeeping, shorter contiguous reads |
| Large blocks | Efficient reads and small metadata | More tail waste per sequence, coarser sharing |
| Allocate on demand | Many more concurrent sequences | Out of blocks can happen mid-generation |
| Reserve the maximum up front | No preemption | Far lower concurrency |
| One static pool | No allocator stalls or device fragmentation | Memory is unavailable to anything else |

Keep the engine's default block size unless measurement says otherwise, since kernels are often tuned for particular sizes. Change it when your requests are very short, where tail waste is a large share, or when a hardware backend requires a different granularity.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Frequent preemption under normal load | Pool too small for the admitted set | Block usage and preemption counters | Lower the running limit or raise the memory fraction |
| Fewer sequences than the arithmetic predicts | Smaller pool than assumed, or many short requests each wasting a tail | Pool size logged at startup, blocks per request | Recompute from the logged pool, reduce block size |
| One request's output contains another's content | A write to a shared block without copying, or a block freed while in use | Reference count assertions, replay with sharing disabled | Treat as a data isolation incident and fix the ownership bug |
| Free blocks shrink over days | Reference never released on an abort path | Sum of held blocks against live requests at idle | Single release function, periodic invariant check |
| Out of memory despite free blocks | Activations or other buffers outgrew the non-pool memory | Failing batch shape, pool fraction | Leave more headroom outside the pool |

Silent cross-contamination is the worst of these because nothing crashes. A test that runs identical prompts alone and in a crowded batch, then compares greedy outputs, catches gross errors. Expect tiny numerical differences from batch shape, so investigate where the text diverges and do not rely only on exact equality.

## Build it yourself

1. Extend the allocator above with a scheduler simulator that grows sequences one token per step.
2. Add property tests: free plus referenced blocks equals the pool size, each reference count equals the number of tables holding the block, and no two sequences write one block.
3. Inject failures: abort requests in the middle of allocation, fork and abort only the parent, and remove the copy in `writable`.
4. Store a token id in each slot as fake KV data and verify every read returns the owning sequence's history. Measure tail waste and peak concurrency for several block sizes.

## Check your understanding

1. **Why can a block pool not suffer external fragmentation?** Every free block is the same size and any block can hold any position range, so no free space is unusable.
2. **What waste remains?** The unfilled tail of each sequence's last block, plus any blocks a policy holds but does not use.
3. **Why does copy on write apply only to partly filled blocks?** A full block has no free slots, so no later write can target it.
4. **Why does tensor parallelism not need one allocator per rank?** Ranks shard by head, so a logical block id names the same positions on all of them.
5. **What does PagedAttention not change?** The bytes needed per token. It reduces waste, not the size of the cache.
6. **Why is a reference counting bug a security bug?** A reused block can expose one request's cached content to another.

## Related topics

- [Dynamic and continuous batching](../03-03-continuous-batching/README.md)
- [KV cache lifecycle, eviction, offloading and capacity planning](../03-05-kv-cache-lifecycle/README.md)
- [Prefix caching and shared-context reuse](../03-06-prefix-caching/README.md)
- [GPU memory accounting: weights, activations, temporary buffers and KV cache](../01-06-gpu-memory-accounting/README.md)
- [Speculative decoding and draft-model execution](../03-07-speculative-decoding/README.md)

## Further reading

- Kwon et al., "Efficient Memory Management for Large Language Model Serving with PagedAttention", SOSP 2023.
- Dao et al., "FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness", NeurIPS 2022.
- vLLM project documentation, design notes on PagedAttention.
