# Tensor parallelism: sharding weights and coordinating layer execution

> Study notes · AI Infrastructure & LLM Systems · Chapter 2: Distributed LLM Inference. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Splitting every large matrix across GPUs lets a model run when one device cannot hold it, and can shorten each token. The price is that all devices stop inside every layer to combine partial results. Whether that trade pays off depends on the message size, the interconnect and the batch, all of which you can estimate in advance.

## Mental model

In tensor parallelism (TP), each GPU holds a slice of every large matrix and all GPUs work on the same layer at the same time. Some slices produce finished values for part of the output. Others produce partial sums that are useless until added together.

Three invariants:

1. **Column-parallel products need no communication. Row-parallel products need a reduction.**
2. **All ranks run the same operations in the same order.**
3. **Message size follows tokens in the step times hidden size**, not the size of the weights.

## How it works

### Two ways to split a matrix product

```text
Y = X . W

column parallel: every rank has all of X and some columns of W
  rank 0: Y[:, :k] = X . W[:, :k]        each rank owns a slice of Y
  rank 1: Y[:, k:] = X . W[:, k:]

row parallel: every rank has some columns of X and the matching rows of W
  rank 0: P0 = X[:, :k] . W[:k, :]       each rank owns a partial Y
  rank 1: P1 = X[:, k:] . W[k:, :]
  Y = AllReduce_sum(P0, P1)
```

Chaining a column-parallel matrix into a row-parallel one is the key move. The first leaves its output sliced, which is exactly the input the second needs, so a whole block costs one reduction.

### A decoder layer under TP

The Megatron-LM arrangement applies this pattern twice:

- **Attention.** `W_q`, `W_k` and `W_v` are column parallel, split on head boundaries, so each rank computes complete attention for its own heads. `W_o` is row parallel.
- **Feed-forward.** The up and gate matrices are column parallel, the activation and element-wise product are local, and the down matrix is row parallel.

```mermaid
sequenceDiagram
    participant A as GPU 0
    participant B as GPU 1
    Note over A,B: both start with the full hidden state
    A->>A: attention for its heads
    B->>B: attention for its heads
    A->>B: AllReduce of output projection
    B->>A: AllReduce of output projection
    A->>A: add residual, up and gate slice
    B->>B: add residual, up and gate slice
    A->>B: AllReduce of down projection
    B->>A: AllReduce of down projection
    Note over A,B: both hold the full hidden state again
```

Residual additions and normalisation run identically on every rank, so they stay in agreement without any exchange. The output head is often column parallel over the vocabulary, so logit slices are gathered before sampling.

The reduction after attention cannot be skipped or delayed, because the feed-forward block needs the complete hidden state. Engines therefore work on making it cheaper. For the tiny messages of decode, where startup latency matters more than bandwidth, some replace the library call inside a node with their own kernels that access peer GPUs' memory directly.

### Divisibility and replication

Heads and feed-forward width must divide by the TP degree, or be padded. Key-value heads are a tighter limit. With 8 key-value heads and a TP degree of 16, each head has to live on two ranks, so total cache memory doubles even though query work is split sixteen ways.

### A sketch in code

A column-parallel layer is an ordinary linear layer holding a slice of the weight. A row-parallel layer adds one call:

```python
import torch
import torch.distributed as dist

class RowParallelLinear(torch.nn.Module):
    def __init__(self, full_weight: torch.Tensor):   # [out, in]
        super().__init__()
        shard = full_weight.chunk(dist.get_world_size(), dim=1)[dist.get_rank()]
        self.weight = torch.nn.Parameter(shard.clone(), requires_grad=False)

    def forward(self, x_shard):                      # [..., in / N]
        partial = x_shard @ self.weight.T
        dist.all_reduce(partial, op=dist.ReduceOp.SUM)
        return partial
```

A real loader would read only the shard rather than slicing a full tensor. See [distributed model loading](../02-09-distributed-model-loading/README.md).

## Worked example

[SIMULATED] Assume the large reference model (hidden size 8,192, 80 layers, BF16) with TP across 8 GPUs. That is two reductions per layer, or 160 per step. Model a ring AllReduce as a fixed cost per call plus a bandwidth term:

```text
time = startup + 2 x (N - 1) / N x bytes / link_bandwidth
assume startup = 10 µs per call (all ring steps together, held constant as N changes),
       link_bandwidth = 100 GB/s in each direction, N = 8
```

| Case | Bytes per AllReduce | Time per AllReduce | Per step (x160) |
|---|---|---|---|
| Decode, 1 sequence | 16 KB | 10.3 µs | 1.6 ms |
| Decode, 64 sequences | 1.05 MB | 28 µs | 4.5 ms |
| Prefill, 4,096 tokens | 67 MB | 1.18 ms | 189 ms |

Three readings. Single-sequence decode is almost entirely fixed latency, so a faster link barely helps and a lower-latency one does. Prefill is almost entirely bandwidth. And these are large costs: streaming this model's 17.6 GB shard once at an assumed 2,000 GB/s takes about 8.8 ms, so 4.5 ms of communication is a major share of a decode step.

If the same reductions crossed a 10 GB/s link, the 64-sequence decode step would spend about 31 ms communicating. That is why TP normally stays inside a node's GPU interconnect.

### Speed-up as the degree grows

[SIMULATED] Continue with 64 decoding sequences, each holding 2,000 cached tokens. A step reads 141 GB of weights and `64 x 2,000 x 320 KiB` = 42 GB of cache, 183 GB in total, split evenly across ranks. Assume 2,000 GB/s of memory bandwidth per GPU and the same link model as above.

| TP degree | Memory time | Communication | Step time | Speed-up over degree 1 |
|---|---|---|---|---|
| 1 (hypothetical, would not fit) | 91.5 ms | none | 91.5 ms | 1.0 |
| 2 (hypothetical, would not fit in 80 GB) | 45.8 ms | 3.3 ms | 49.0 ms | 1.9 |
| 4 | 22.9 ms | 4.1 ms | 27.0 ms | 3.4 |
| 8 | 11.4 ms | 4.5 ms | 16.0 ms | 5.7 |
| 8, over the 10 GB/s link | 11.4 ms | 31 ms | 42.4 ms | 2.2 |

Speed-up falls away from the ideal as the degree grows, because memory time shrinks with `N` while communication does not. The last row shows the same hardware losing most of its benefit to a slow link.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Higher TP degree | Less memory and work per GPU | More participants in every reduction and diminishing speed-up |
| TP across nodes | Fits very large models | Network latency on every layer |
| Padding to divide evenly | Any degree you like | Wasted memory and arithmetic |
| Pipeline parallelism instead | Far fewer messages | No speed-up for a single token |

Use the smallest degree that meets memory and latency targets. Check the latency claim with a measurement, because compute splits evenly and communication does not.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| All ranks hang with GPUs busy | One rank crashed or issued collectives in a different order | Stack dumps per rank, `NCCL_DEBUG=INFO` logs | Collective timeouts and a whole-engine restart |
| Correct on one GPU, garbage with TP | Wrong slicing axis, head grouping or a missing reduction | Layer-by-layer activations against a single-GPU run | Conversion tests in the release pipeline |
| Load fails with a shape error | A dimension does not divide by the degree | Config against TP degree | Pick a compatible degree |
| Latency hardly improves with more GPUs | Latency-bound reductions | Compute against collective time per step | Lower the degree or improve the link |
| Tiny differences from single-GPU logits | Floating-point sums in a different order | Magnitude of differences | Compare with a tolerance, not equality |

## Build it yourself

You can learn the whole mechanism on CPU with two processes and the Gloo backend.

1. Start the group with `dist.init_process_group("gloo", timeout=datetime.timedelta(seconds=30))` and launch with `torchrun --nproc_per_node=2`.
2. Build a two-matrix feed-forward block, column parallel then row parallel, and compare its output with a single-process version.
3. Inject a failure: make rank 1 skip the reduction on one iteration. Observe what each rank reports and how long it takes to surface.
4. Time `all_reduce` across message sizes and fit your own startup cost and bandwidth.

## Check your understanding

1. **Why does a column-parallel product need no communication?** Each rank computes complete values for its own slice of the output.
2. **Why are there two reductions per layer?** Attention and the feed-forward block each end in a row-parallel matrix.
3. **What sets the message size during decode?** The number of sequences times the hidden size times the element width.
4. **Why is small-batch decode latency-bound?** Messages are tiny, so fixed startup cost repeated at every layer dominates.
5. **What happens when the TP degree exceeds the number of key-value heads?** Heads are replicated across ranks, which increases total cache memory.
6. **Why can a skipped collective go unreported?** Calls are matched by order, so later ones may pair up wrongly, and eventually some rank waits for a partner that never arrives.

## Related topics

- [Single-GPU and multi-GPU inference architectures](../02-01-single-vs-multi-gpu-inference/README.md)
- [Distributed attention and communication overheads](../02-06-distributed-attention-communication/README.md)
- [NCCL collectives](../02-07-nccl-collectives/README.md)
- [GPU interconnects: PCIe, NVLink, InfiniBand and RDMA](../02-08-gpu-interconnects/README.md)
- [Transformer execution](../01-03-transformer-execution/README.md)

## Further reading

- Shoeybi et al., "Megatron-LM: Training Multi-Billion Parameter Language Models Using Model Parallelism", 2019.
