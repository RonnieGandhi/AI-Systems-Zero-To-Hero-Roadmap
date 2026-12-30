# GPU memory accounting: weights, activations, temporary buffers and KV cache

> Study notes · AI Infrastructure & LLM Systems · Chapter 1: GPU Computing & Model Fundamentals. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A model server can load cleanly, pass its smoke tests and then die with an out-of-memory error on the first burst of long prompts, because only the weights were budgeted. Every byte on the device should belong to a line in a budget. Anything that grows with traffic needs a cap that is enforced before the allocator enforces it for you.

## Mental model

Treat device memory as a budget with four kinds of line: fixed (weights), bounded by configuration (activations and temporary buffers), elastic (the KV cache pool) and reserve (headroom). The pool is what remains after everything else, and it decides how many requests can run.

Three invariants:

1. **Peak use causes failure, not average use.**
2. **Every traffic-dependent allocation needs an explicit limit**, such as maximum tokens per step or maximum running sequences.
3. **Tensor bytes, allocator-reserved bytes and driver-reported bytes are three different numbers.**

## How it works

### The budget

```text
  usable device memory
- runtime context, kernels and libraries       (per process)
- model weights resident on this device
- peak activations and temporaries             (for the largest allowed step)
- communication buffers                        (multi-GPU only)
- headroom
= KV cache pool
```

```mermaid
flowchart TB
    D["Device memory"] --> O["Runtime and libraries"]
    D --> W["Weights<br/>(fixed after load)"]
    D --> A["Peak activations<br/>(set by tokens per step)"]
    D --> H["Headroom"]
    D --> P["KV cache pool<br/>(the remainder)"]
    R["New request"] --> G{"Free blocks for prompt<br/>plus expected growth?"}
    P --> G
    G -->|"yes"| X["Admit and run"]
    G -->|"no"| Q["Queue, preempt or reject"]
    X -->|"finish or cancel frees blocks"| P
```

### Weights

Weights are the easiest line: parameters times bytes, divided across devices if sharded. The [model size notes](../01-04-model-size-and-memory/README.md) give the counting formulas. Normalisation weights are replicated on every shard, and key-value projections are copied to several shards when there are more shards than key-value heads. Per-device weight memory is therefore slightly more than the total divided by the shard count.

### Activations and temporaries

Inference keeps no autograd graph, so only the current layer's intermediates are live. The size depends on `T`, the total number of tokens processed in one step: prompt tokens being prefilled plus one per decoding sequence.

```text
hidden-state sized tensor     T x d x bytes
gated feed-forward interim    2 x T x m x bytes
logits                        sequences x vocabulary x 4 bytes  (FP32)
```

Two traps are common. Fused attention kernels never write the full score matrix, but a naive implementation does, and that grows with the square of the prompt. Logits are needed only at the last position of each sequence, yet code that computes them everywhere allocates `T x vocabulary` values.

### The KV cache pool

```text
pool capacity in tokens = pool bytes / KV bytes per token
```

Engines allocate the pool in fixed-size blocks and hand them to sequences as they grow, instead of reserving each request's maximum length. vLLM, for example, budgets a share of device memory set by `gpu_memory_utilization`, measures what the weights and a worst-case forward pass use, and gives what is left of that share to the block pool. Allocation is covered in [PagedAttention](../03-04-paged-attention/README.md), and eviction and offloading in [KV cache lifecycle](../03-05-kv-cache-lifecycle/README.md).

### Turning the budget into limits

A budget only protects you if the engine enforces it. Three settings do most of the work: the maximum tokens processed per step (which bounds activations), the maximum number of running sequences (which bounds logits and bookkeeping) and the size of the KV pool (which bounds everything per-request). Admission then has to establish that there are enough free blocks for the new prompt and a reasonable allowance for its output. If there are not, queueing or rejecting is safer than letting an allocation fail in the middle of a step, because a failed step affects every sequence in it.

### Multi-GPU engines

Each rank has its own budget. Sharded weights shrink, replicated tensors do not, communication buffers appear, and each rank stores cache only for the heads or layers it holds. The engine must use the smallest rank's free block count, since a sequence needs its blocks on every rank at once. One rank with a smaller budget, for example because a stray process holds memory on that GPU, sets the capacity for the whole group.

### What the tools report

PyTorch's caching allocator distinguishes `memory_allocated` (bytes held by live tensors) from `memory_reserved` (bytes taken from the driver and cached). Driver tools such as `nvidia-smi` see reserved memory, the runtime context and anything allocated outside PyTorch's allocator. Free space inside the cache can still fail a large request if no block is big enough, which is fragmentation.

An engine that pre-allocates its pool shows nearly constant device memory use whether it is idle or saturated. Use the engine's KV cache utilisation as the load signal.

## Worked example

[SIMULATED] Assume a device with 80 GB, the small reference model (14.5 GB of BF16 weights, 128 KiB of cache per token, hidden size 4,096, feed-forward width 14,336) and at most 8,192 tokens in one step.

```text
activations for T = 8,192 in BF16
  one hidden-sized tensor   8,192 x 4,096 x 2       = 67 MB
  feed-forward interim      2 x 8,192 x 14,336 x 2  = 470 MB
  assume four more hidden-sized tensors for attention = 268 MB
  logits for 256 sequences  256 x 32,000 x 4        = 33 MB
  total about 0.84 GB, budgeted as 2 GB

budget
  usable                                  80.0 GB
  runtime and libraries (assumed)         -1.5
  weights                                -14.5
  activations and temporaries             -2.0
  headroom (5 percent)                    -4.0
  KV pool                                 58.0 GB = about 442,000 tokens
```

| Cached tokens per sequence | Sequences that fit |
|---|---|
| 4,096 | 108 |
| 32,768 | 13 |

[SIMULATED] Two mistakes are expensive. Loading the same weights in FP32 takes another 14.5 GB, which removes about 111,000 tokens of cache. Computing logits at every position of an 8,192-token prompt needs `8,192 x 32,000 x 4` = 1.05 GB, more than every other activation in the step combined.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Reserve each request's maximum length | No preemption, simple accounting | Few concurrent sequences |
| Allocate blocks as sequences grow | Much higher concurrency | Preemption when demand spikes |
| Give the engine a larger memory share | A bigger cache pool | Less margin for unbudgeted allocations |
| Cap tokens per step lower | A smaller activation peak | Long prompts take more steps |
| Share a GPU between processes | Better use of idle devices | Interference and duplicated runtime overhead |

Start with generous headroom, watch the peak under a worst-case load test, then give the surplus to the pool.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Out of memory during load | Wrong precision, or another process on the device | Loaded dtypes and device process list | Set precision, isolate the device |
| Out of memory on the first long prompt | Activation peak not budgeted | Tokens per step and attention implementation | Cap or chunk prefill, use a fused kernel |
| Out of memory after hours | Tensors kept alive, or fragmentation | Trend of allocated against reserved | Use inference mode, fix references, try `expandable_segments:True` |
| Device shows full but server is idle | Engine pre-allocated its pool | Engine cache metrics | Alert on pool use, not device memory |
| Preemptions climb under steady traffic | Pool too small for the context mix | Free blocks and preemption count | Lower the running limit or add capacity |

The PyTorch allocator option above is set through the `PYTORCH_CUDA_ALLOC_CONF` environment variable.

## Build it yourself

Measure real peaks and compare them with your formulas.

```python
import torch

def peak_bytes(fn) -> int:
    torch.cuda.synchronize()
    torch.cuda.reset_peak_memory_stats()
    before = torch.cuda.memory_allocated()
    with torch.inference_mode():
        fn()
    torch.cuda.synchronize()
    return torch.cuda.max_memory_allocated() - before
```

1. Run a forward pass for several batch sizes and prompt lengths, and fit the peak against `T`.
2. Switch between a naive and a fused attention implementation and compare the growth.
3. Inject a leak: remove inference mode and keep every output in a list. Watch allocated memory climb and record when the failure arrives.
4. Add admission control that rejects work when the predicted total would exceed the budget, then replay the same trace.

## Check your understanding

1. **Why can device-level memory use stay flat while load changes?** The engine reserved its pool at start-up, so requests move blocks inside memory already taken.
2. **What bounds the activation peak during inference?** The largest number of tokens allowed in one step.
3. **Why compute logits only for the last position?** Other positions are never sampled, and vocabulary-sized rows are large.
4. **How do allocated and reserved memory differ?** Allocated is held by live tensors. Reserved includes free blocks the allocator has cached.
5. **What does a heavier weight format cost besides load time?** The extra bytes come directly out of the cache pool, so fewer sequences run.
6. **Why keep headroom at all?** Fragmentation and unbudgeted temporaries appear only under some shapes and traffic mixes.

## Related topics

- [Model dimensions, parameter counts and memory requirements](../01-04-model-size-and-memory/README.md)
- [Single-GPU and multi-GPU inference architectures](../02-01-single-vs-multi-gpu-inference/README.md)
- [PagedAttention and block-based KV cache allocation](../03-04-paged-attention/README.md)
- [KV cache lifecycle, eviction, offloading and capacity planning](../03-05-kv-cache-lifecycle/README.md)
- [GPU telemetry: utilisation, memory, power, temperature and health](../06-01-gpu-telemetry/README.md)

## Further reading

- Kwon et al., "Efficient Memory Management for Large Language Model Serving with PagedAttention", SOSP 2023.
- PyTorch documentation, "CUDA semantics" (memory management).
