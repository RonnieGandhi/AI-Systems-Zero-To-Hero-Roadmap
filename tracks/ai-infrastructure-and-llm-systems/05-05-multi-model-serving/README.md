# Multi-model serving, GPU sharing and consolidation

> Study notes · AI Infrastructure & LLM Systems · Chapter 5: Model Serving Platforms. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A platform soon hosts many models, most of them idle most of the time, and a dedicated GPU for each one is mostly waste. Putting them on shared hardware raises utilisation and introduces three new problems: memory that no longer fits, latency that depends on a neighbour's traffic and failures that take several models down together. The hard rule is that everything resident, plus its working memory, must fit, and one model's burst must not break another's latency target.

## Mental model

There are two budgets. **Memory** is a hard budget: weights, KV cache, activations and runtime overhead either fit or the process fails. **Compute and memory bandwidth** form a soft budget: oversubscribing them does not crash anything, it makes everyone slower. Sharing techniques differ in what they share. The more they share, the better the utilisation and the weaker the isolation.

## How it works

### One base model, many adapters

If the models are LoRA fine-tunes of one base, the base weights are loaded once. Each adapter is a pair of small matrices per adapted layer, and a request's output is computed as:

```text
y = W x  +  (alpha / r) * B (A x)      x = layer input, W shared, A and B per adapter, r = rank
```

One batch can mix requests for different adapters. Adapters live in a small GPU cache backed by host memory and storage, loaded on first use and evicted when idle. In vLLM this is enabled with `--enable-lora`, and `--max-loras` caps how many distinct adapters one batch may use. Higher ranks and more adapters per batch cost more compute and memory, so the caps are real tuning parameters.

One correctness rule matters more than performance. KV cache entries produced with adapter A are wrong for adapter B, so prefix-cache keys must include the adapter identity. If adapters belong to different tenants, treat a missing key component as a data leak.

```mermaid
flowchart TB
    Q["Request<br/>(model, adapter id)"] --> A{"Adapter<br/>on GPU?"}
    A -->|"yes"| B["Join running batch<br/>on shared base"]
    A -->|"no"| H{"In host<br/>memory?"}
    H -->|"yes"| L["Copy to GPU cache,<br/>evict idle adapter"]
    H -->|"no"| S[("Adapter store")]
    S -->|"fetch and verify"| L
    L --> B
    L -.->|"load fails, fail this request only"| E["Error to caller"]
```

### Swapping whole models

Different architectures cannot share weights, but they can share a GPU in turn. A manager loads a model when a request arrives, queues requests during the load and evicts the least recently used model to make room. Keeping weights in host memory turns a storage read into a PCIe copy. This works when demand is sparse and first-request latency is tolerable. It collapses when the set of models active at the same time exceeds what fits, because every request then triggers an eviction.

### Sharing the GPU in space

Several engine processes can share one GPU if each is given a fixed memory limit, such as the vLLM `--gpu-memory-utilization` share. Their kernels still contend for the same compute and bandwidth. CUDA MPS lets processes run kernels concurrently rather than taking turns, with limited error containment. Time-slicing alternates processes and neither partitions nor limits memory. MIG partitions supported GPUs into instances with their own memory and compute slices, giving stronger isolation at the price of fixed sizes. [GPU partitioning and sharing](../04-03-mig-and-time-slicing/README.md) covers these mechanisms.

### Deciding what to co-locate

Consolidation works when peaks do not coincide. Pack models whose demand is anti-correlated, such as an interactive assistant used by day and a batch summariser run at night. Use peak memory, not average memory, as the packing constraint, and keep headroom for the KV cache growth of each tenant. [Allocation and bin-packing](../04-01-gpu-allocation-bin-packing/README.md) covers the placement side.

## Worked example

[SIMULATED] Two models on one GPU. Assume 48 GB of GPU memory, model A with 16 GB of weights, model B with 8 GB, and 1.5 GB of runtime overhead plus 2 GB of working buffers per process.

```text
model A fixed cost = 16 + 1.5 + 2 = 19.5 GB
model B fixed cost =  8 + 1.5 + 2 = 11.5 GB
left for both KV caches = 48 - 19.5 - 11.5 = 17 GB
```

The KV split is a capacity decision, because each share fixes how many tokens that model can hold in flight.

[SIMULATED] Fifty fine-tunes. Assume 32 layers, four 4096 x 4096 projections adapted per layer, rank 16, 2 bytes per parameter and a 16 GB base.

```text
adapter params = 2 x 16 x 4096 x 4 x 32 = 16,777,216
adapter size   = 16,777,216 x 2 bytes  = 32 MiB
50 adapters    = about 1.7 GB on top of one 16 GB base
50 full copies = 800 GB
```

## Trade-offs

| Approach | Utilisation gain | Isolation | Main cost |
|---|---|---|---|
| Dedicated replicas | None | Strong | Idle GPUs |
| Multi-adapter serving | Very high for fine-tunes of one base | Weak, one process | Adapters only, one shared failure domain |
| Model swapping | High for sparse traffic | One model at a time | Cold-start latency and thrash risk |
| Processes with memory caps | Moderate | Memory budget only, by convention | Contention for compute |
| MPS or time-slicing | Moderate to high | Weak | Noisy neighbours and shared faults |
| MIG instances | Moderate | Strong within each instance | Fixed slices, possible stranded capacity |

Prefer adapters when the models share a base. Prefer dedicated or MIG capacity for strict latency targets or separate trust domains. Use swapping only for long-tail models whose callers accept a slow first response.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Out of memory after hours of running | One process grows past its share or fragments memory | Per-process memory over time | Fixed limits with headroom, restart policy |
| Model A slows when B is busy | Compute or bandwidth contention | Correlate A latency with B load | Separate, partition or cap B's batch |
| Frequent long first-token delays | Swap thrash | Load and eviction counts per model | Pin hot models, move some to another GPU |
| Output in another tenant's style | Wrong adapter or unkeyed cache reuse | Adapter id in batch, cache key contents | Include adapter in keys and add an isolation test |
| Several models fail at once | Shared process or shared device fault | Failure domain map | Spread replicas of each model across domains |
| Queue timeouts on rare models | Load time exceeds the client deadline | Load duration against timeout | Keep weights in host memory or return a retriable status |

## Build it yourself

Simulate a GPU with a fixed memory size and a set of models with different weights, load times and arrival rates.

1. Implement least-recently-used swapping with a request queue per model.
2. Replay a skewed trace, then pin the two most popular models and compare.
3. Inject failures: an alternating burst across more models than fit, a load that fails halfway and a model whose size was registered too small.
4. Record load count, time waiting for loads and requests that exceed their deadline.

If you have a GPU and a small base model, serve two adapters and write a test that sends the same prompt to both and asserts that cached prefixes are never shared across them.

## Check your understanding

1. **Why is memory a hard limit and compute a soft one?** Exceeding memory fails allocations. Exceeding compute stretches execution time.
2. **Why is multi-adapter serving so much cheaper than separate replicas?** One copy of the base serves all adapters, and each adapter is a tiny fraction of its size.
3. **What must a prefix-cache key include here?** The adapter identity along with the token sequence.
4. **When does model swapping fail badly?** When the concurrently active models do not fit, so requests keep evicting each other.
5. **Why pack on peak rather than average memory?** An allocation failure happens at the peak, whatever the average was.

## Related topics

- [GPU partitioning and sharing: MIG, time-slicing and trade-offs](../04-03-mig-and-time-slicing/README.md)
- [GPU allocation, placement and bin-packing strategies](../04-01-gpu-allocation-bin-packing/README.md)
- [LoRA, QLoRA and parameter-efficient fine-tuning](../08-05-lora-qlora-peft/README.md)
- [Multi-tenant GPU architecture and noisy-neighbour controls](../07-01-multi-tenant-gpu/README.md)
- [Request routing, model selection and workload-aware dispatch](../05-04-request-routing/README.md)

## Further reading

- Hu et al., "LoRA: Low-Rank Adaptation of Large Language Models", ICLR 2022.
- Sheng et al., "S-LoRA: Serving Thousands of Concurrent LoRA Adapters", MLSys 2024.
- Li et al., "AlpaServe: Statistical Multiplexing with Model Parallelism for Deep Learning Serving", OSDI 2023.
