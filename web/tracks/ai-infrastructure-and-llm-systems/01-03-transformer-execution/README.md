# Transformer execution: attention, feed-forward layers and model flow

> Study notes · AI Infrastructure & LLM Systems · Chapter 1: GPU Computing & Model Fundamentals. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Batching, KV caching, tensor parallelism and quantisation are all changes to specific tensor operations inside the forward pass. Without the shapes you cannot predict what a change will cost. You also cannot diagnose the most frustrating serving bug, a model that produces fluent text that is quietly wrong.

## Mental model

A decoder-only Transformer keeps one tensor of shape `[batch, positions, hidden]` and passes it through a stack of identical layers. Each layer reads the tensor and adds a correction to it, so the tensor is often called the residual stream. Attention moves information between positions. The feed-forward network transforms each position on its own.

Three invariants explain most execution behaviour:

1. **A position sees only itself and earlier positions.** This is the causal mask.
2. **Only attention communicates across positions.** Everything else runs independently per position.
3. **Keys and values of earlier positions never change** while the prefix is unchanged, which is why they can be cached.

## How it works

### The forward pass

```mermaid
flowchart TB
    T["Token ids"] --> E["Embedding lookup"]
    E --> N1
    subgraph layer["Decoder layer, repeated L times"]
        N1["Normalise"] --> A["Masked self-attention<br/>(Q, K, V projections)"]
        KV[("KV cache<br/>(this layer)")] -->|"past keys and values"| A
        A -->|"append new keys and values"| KV
        A --> R1["Add to residual"]
        R1 --> N2["Normalise"]
        N2 --> F["Feed-forward network"]
        F --> R2["Add to residual"]
    end
    R2 --> FN["Final normalise"]
    FN --> H["Output head<br/>(hidden to vocabulary)"]
    H --> S["Sampler"]
    S -->|"next token id"| T
```

The loop from sampler back to token ids is the whole of generation: one new token per sequence per pass.

### Attention

Take a model with hidden size 4,096, 32 query heads of size 128 and 8 key-value heads. For `B` sequences with `S` new positions each:

```text
x                       [B, S, 4096]
Q = x . W_q             [B, S, 32, 128]
K = x . W_k             [B, S,  8, 128]      each KV head serves 4 query heads
V = x . W_v             [B, S,  8, 128]
K_all, V_all            [B, S_total, 8, 128] cached positions plus new ones
scores = Q . K_all^T / sqrt(128)             [B, 32, S, S_total]
weights = softmax(scores with future positions masked)
out = weights . V_all   [B, S, 32, 128], concatenated to [B, S, 4096]
out = out . W_o         [B, S, 4096]
```

Using fewer key-value heads than query heads is **grouped-query attention**. With a single key-value head it becomes multi-query attention. Both shrink the cache without changing the number of query heads.

Order information usually comes from **rotary position embeddings**, which rotate `Q` and `K` by an angle that depends on each position, so their dot product reflects relative distance. The consequence for engineers is that position indices must be correct on every step, including the cached ones.

Optimised kernels such as FlashAttention compute the same result in tiles without ever writing the full score matrix to device memory. That changes memory use, not the number of multiplications.

### Feed-forward layers

Many current models use a gated form called SwiGLU:

```text
FFN(x) = W_down . ( silu(W_gate . x) * (W_up . x) )
```

It expands each position to a wider intermediate size and projects back. It needs no communication between positions, and it holds most of a dense model's parameters. Each block is wrapped in a residual connection, and normalisation (often RMSNorm) is applied to the input of each block.

### Prefill, decode and the KV cache

**Prefill** runs the prompt with `S` equal to the prompt length, filling the cache for every layer. Only the last position's logits are needed. **Decode** then runs with `S = 1`: one query vector per head attends over everything cached. Without a cache, each step would recompute every earlier position, so the work per generated token would grow with the sequence.

The mechanism fits in a few lines. This single-head version handles both phases:

```python
import numpy as np

def softmax(z):
    z = z - z.max(axis=-1, keepdims=True)
    e = np.exp(z)
    return e / e.sum(axis=-1, keepdims=True)

def attend(x_new, cache, w_q, w_k, w_v):
    """x_new is [n_new, d]. cache holds K and V as [n_past, d_head]."""
    n_past = len(cache["K"])
    q = x_new @ w_q
    cache["K"] = np.concatenate([cache["K"], x_new @ w_k])
    cache["V"] = np.concatenate([cache["V"], x_new @ w_v])
    scores = q @ cache["K"].T / np.sqrt(q.shape[-1])
    query_pos = n_past + np.arange(len(x_new))[:, None]
    visible = np.arange(len(cache["K"]))[None, :] <= query_pos
    return softmax(np.where(visible, scores, -np.inf)) @ cache["V"]
```

The mask is written in absolute positions. A classic mistake is to use a plain lower-triangular matrix on a cached step, which hides most of the past from the new tokens. Dropping the mask on prefill is the opposite error and lets positions see their own future.

## Worked example

[SIMULATED] Same model, with 32 layers, an intermediate size of 14,336 and a 32,000-token vocabulary. A matrix multiply of `m x n` applied to one vector costs about `2 m n` floating-point operations.

```text
per layer, one new token
  Q and O projections   2 x (2 x 4096 x 4096)    =  67 MFLOP
  K and V projections   2 x (2 x 4096 x 1024)    =  17 MFLOP
  feed-forward          3 x (2 x 4096 x 14336)   = 352 MFLOP
  total                                          = 436 MFLOP

all 32 layers                                    = 14.0 GFLOP
output head             2 x 4096 x 32000         =  0.26 GFLOP
attention over 4,096 cached positions
  4 x 4096 x 4096 per layer x 32 layers          =  2.1 GFLOP
```

The feed-forward network is about 80 percent of the per-layer weight arithmetic. Attention over the cache is small in arithmetic but, as the [memory accounting notes](../01-06-gpu-memory-accounting/README.md) show, large in bytes read.

Now the reason for tiled attention kernels. A materialised score matrix for one 4,096-token sequence needs `32 heads x 4,096 x 4,096 x 2 bytes = 1 GiB` in a single layer. The hidden state of the same sequence is 32 MiB.

## Trade-offs

| Design choice in the model | Serving gain | Serving cost |
|---|---|---|
| Fewer key-value heads | Smaller cache and less bandwidth per step | Fixed at training time, with possible quality effects |
| Wider feed-forward layers | More model capacity | Weights and FLOPs grow together |
| More, narrower layers | Capacity without very large matrices | More sequential steps and more collectives when sharded |
| Long context window | Longer inputs accepted | Cache grows linearly and prefill attention quadratically |
| Mixture-of-experts feed-forward | Less arithmetic per token | All experts still occupy memory |

You rarely choose these when serving a given model, but they decide which optimisations will pay off.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Fluent but wrong text once caching is on | Position indices restart at zero on cached steps | Compare cached and uncached logits | Pass absolute positions |
| Batched output differs from single-request output | Padding side or attention mask wrong | Run each prompt alone | Mask padding, or use an engine that does not pad |
| NaN or infinite logits | Overflow, commonly in FP16 | Activation maxima per layer | Use BF16 or wider accumulation |
| Quality drops only on long inputs | Silent truncation or wrong position-scaling config | Token counts and the model config | Match the config used in training |
| Converted checkpoint gives poor answers | Weights transposed, swapped or mis-grouped | Layer-by-layer activations against a reference | Add conversion tests before release |
| Same prompt, different text | Sampling, or floating-point order varying with batch | Temperature, seed, batch composition | Test greedily and compare logits with a tolerance |

## Build it yourself

1. Run a sequence of ten random vectors through `attend` in one call. Then run eight, followed by two single steps. The outputs should match within floating-point tolerance.
2. Add grouped key-value heads and check the cache shrinks by the group factor.
3. Inject a failure: build the mask from positions that start at zero on each call. Measure how far the outputs move and which positions are affected.
4. Count FLOPs and bytes read per step as the cache grows, and plot both.

## Check your understanding

1. **Which part of a layer moves information between positions?** Only attention. Normalisation and feed-forward work on each position separately.
2. **Why can decode compute one query and reuse all earlier keys and values?** Causality means new tokens cannot change anything computed for earlier positions.
3. **What happens without a KV cache?** Every step recomputes all earlier positions, so the cost per token keeps rising.
4. **Where are most parameters in a dense layer?** In the feed-forward matrices.
5. **What does grouped-query attention change?** It reduces the number of key-value heads, so the cache is smaller. Query heads are unchanged.
6. **Why avoid materialising attention scores?** Their size grows with the square of sequence length and soon dwarfs every other activation.

## Related topics

- [Model dimensions, parameter counts and memory requirements](../01-04-model-size-and-memory/README.md)
- [Tensor parallelism: sharding weights and coordinating layer execution](../02-02-tensor-parallelism/README.md)
- [Distributed attention and communication overheads](../02-06-distributed-attention-communication/README.md)
- [Prefill and decode: compute, memory and latency characteristics](../03-02-prefill-and-decode/README.md)
- [KV cache lifecycle, eviction, offloading and capacity planning](../03-05-kv-cache-lifecycle/README.md)

## Further reading

- Vaswani et al., "Attention Is All You Need", NeurIPS 2017.
- Su et al., "RoFormer: Enhanced Transformer with Rotary Position Embedding", 2021.
- Shazeer, "GLU Variants Improve Transformer", 2020.
- Ainslie et al., "GQA: Training Generalized Multi-Query Transformer Models from Multi-Head Checkpoints", EMNLP 2023.
- Dao et al., "FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness", NeurIPS 2022.
