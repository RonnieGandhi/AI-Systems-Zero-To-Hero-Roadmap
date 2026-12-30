# Model dimensions, parameter counts and memory requirements

> Study notes · AI Infrastructure & LLM Systems · Chapter 1: GPU Computing & Model Fundamentals. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Choosing a GPU, a precision or a sharding layout starts with one number: how many bytes the model needs. Estimates made from a marketing name miss tied embeddings, expert counts or a loader that quietly uses a wider precision, and the gap appears at startup as an out-of-memory error. The footprint follows from a handful of values in the model configuration, so you can compute it before downloading anything large.

## Mental model

Split memory into what is fixed and what grows. Weights are fixed once you pick the model and precision. Per-request state, mainly the KV cache, grows with concurrency and context length.

Three invariants:

1. **Weight bytes equal parameters times bytes per parameter**, plus any quantisation metadata.
2. **Dense parameters live mostly in per-layer matrices**, so they scale with layer count, hidden size and feed-forward width.
3. **Cache bytes per token depend on layers, key-value heads and head size**, not on the total parameter count.

## How it works

### Reading the configuration

Most open checkpoints ship a `config.json` with fields like these (names follow the Hugging Face convention and vary between model families):

| Field | Meaning | Drives |
|---|---|---|
| `vocab_size` | Number of tokens | Embedding and output head |
| `hidden_size` | Width of the residual stream | Every matrix |
| `num_hidden_layers` | Decoder layers | Weights and cache |
| `num_attention_heads` | Query heads | Attention shapes |
| `num_key_value_heads` | Key and value heads | Cache size |
| `intermediate_size` | Feed-forward width | Most of the weights |
| `tie_word_embeddings` | Output head shares the embedding matrix | One matrix or two |

### Counting parameters

For a decoder with a gated feed-forward block and no bias terms:

```text
embedding      = V x d
per layer
  attention    = d x (h x d_h)  +  2 x d x (h_kv x d_h)  +  (h x d_h) x d
  feed-forward = 3 x d x m
  norms        = 2 x d
final norm     = d
output head    = V x d, or 0 when tied to the embedding
total          = embedding + L x per_layer + final norm + output head
```

The same thing as code:

```python
def parameter_count(c: dict) -> dict:
    d, h = c["hidden_size"], c["num_attention_heads"]
    d_h = c.get("head_dim") or d // h
    h_kv = c.get("num_key_value_heads", h)
    attention = d * h * d_h + 2 * d * h_kv * d_h + h * d_h * d
    layer = attention + 3 * d * c["intermediate_size"] + 2 * d
    embed = c["vocab_size"] * d
    head = 0 if c.get("tie_word_embeddings", False) else embed  # default varies by family
    total = embed + c["num_hidden_layers"] * layer + d + head
    return {"per_layer": layer, "total": total}
```

### From parameters to bytes

| Format | Bytes per parameter | Note |
|---|---|---|
| FP32 | 4 | Rarely used for serving |
| BF16 or FP16 | 2 | Common baseline |
| FP8 or INT8 | 1 | Plus scale factors |
| INT4 | 0.5 | Plus per-group scales, often with some layers left wider |

Quantisation metadata is small but real. One 16-bit scale per group of 128 weights adds about 3 percent to a 4-bit checkpoint, and zero points or unquantised embeddings add more. [Numerical formats and quantisation](../01-05-numerical-formats-quantisation/README.md) explains the schemes.

Keep units straight. A gigabyte (GB) is `10^9` bytes and a gibibyte (GiB) is `2^30` bytes. Tools report one or the other, and the difference is about 7 percent.

### State per token

```text
KV bytes per token = 2 x L x h_kv x d_h x bytes per element
```

The leading 2 covers keys and values. Two models with similar parameter counts can differ severalfold here, because a wide feed-forward block adds weights but no cache.

State can exceed weights. A single sequence at a very long context can hold as many bytes of cache as a whole smaller model, so the supported context length in the config (`max_position_embeddings` in many models) is an upper bound to budget against, not a promise that many users can reach it at once.

### Per-device share under sharding

Sharding divides the large matrices, not every byte:

```text
per device = (sharded weights / shard count) + replicated weights
cache per device per token = total KV bytes per token x (heads held / total heads)
```

Normalisation weights are copied on every shard. Embeddings may be copied or split, depending on the engine. When there are more shards than key-value heads, heads are duplicated and the fleet total for cache goes up. Under pipeline parallelism each device holds a subset of layers, so both lines shrink by layers instead, and the stage with the embedding or output head carries extra weight.

### Mixture-of-experts models

A mixture-of-experts (MoE) layer holds many feed-forward blocks and runs only a few per token. Memory follows the **total** parameter count, while arithmetic follows the **active** count. Confusing the two underestimates memory badly. See [expert parallelism](../02-05-expert-parallelism-moe/README.md).

### The planning flow

```mermaid
flowchart LR
    C["Model config"] --> P["Parameter count"]
    C --> K["KV bytes per token"]
    Q["Precision choice"] --> W["Weight bytes"]
    P --> W
    Q --> K
    G["GPU memory<br/>(assumed usable)"] --> F
    W --> F{"Weights plus needed<br/>cache fit one GPU?"}
    K --> F
    F -->|"yes"| R["Single GPU, then replicas"]
    F -->|"no"| S["Shard or lower precision"]
    R --> M["Load and measure"]
    S --> M
    M -->|"estimate and reality differ"| C
```

## Worked example

[SIMULATED] Two synthetic models. Later notes in this track reuse them as the small and large reference models.

| Property | Small | Large |
|---|---|---|
| Hidden size | 4,096 | 8,192 |
| Layers | 32 | 80 |
| Query and key-value heads | 32 and 8 | 64 and 8 |
| Head size | 128 | 128 |
| Feed-forward width | 14,336 | 28,672 |
| Vocabulary, untied head | 32,000 | 128,000 |
| Parameters | 7.24 billion | 70.5 billion |
| Weights in BF16 | 14.5 GB | 141 GB |
| Weights in FP8 or INT8 | 7.2 GB | 70.5 GB |
| KV cache per token, BF16 | 128 KiB | 320 KiB |

For the small model, one layer has 41.9 million attention parameters and 176.2 million feed-forward parameters, so about 81 percent of each layer is feed-forward.

On an assumed 80 GB GPU the small model leaves plenty of room. The large model needs two GPUs for BF16 weights alone, which leaves under 10 GB on each for cache, buffers and runtime. In practice it wants four GPUs, or 8-bit weights.

[SIMULATED] Now look at one long request. At 131,072 tokens of context the small model needs `131,072 x 128 KiB` = 16 GiB of cache for that one sequence, more than its own BF16 weights (13.5 GiB). The large model needs `131,072 x 320 KiB` = 40 GiB. A context limit is therefore a capacity decision: advertising the model's maximum means reserving or evicting enough cache to honour it.

## Trade-offs

| Way to make a model fit | You gain | You pay |
|---|---|---|
| Lower weight precision | Half or a quarter of the bytes | Accuracy risk and kernel constraints |
| Shard across GPUs | No change to the model | Communication and a larger failure domain |
| Offload layers to host memory | Runs on one GPU | A large slowdown from the host link |
| Choose a smaller model | Cheaper on every axis | Possibly lower task quality |
| Lower cache precision | More context or concurrency | Accuracy risk on long inputs |

Decide the quality bar first, find the cheapest configuration that meets it, then size the cache.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Out of memory while loading | Loader created weights in FP32 | Dtype of loaded tensors | Set the precision explicitly |
| Estimate off by one embedding matrix | Tied head counted twice, or assumed tied | `tie_word_embeddings` and tensor names | Count from tensor shapes |
| Checkpoint larger than estimated | Biases, padded vocabulary, extra modules | Checkpoint headers | Sum the real tensors |
| Loads fine, fails on long requests | Only weights were budgeted | Cache per token times peak concurrency | Budget state explicitly |
| MoE estimate far too small | Active parameters used for memory | Expert count in the config | Use total parameters |

## Build it yourself

Check your estimator against real files without loading any tensor. A `safetensors` file starts with an 8-byte little-endian header length followed by a JSON header listing every tensor.

```python
import json
import math
import struct

def safetensors_summary(path: str) -> tuple[int, int]:
    with open(path, "rb") as f:
        (header_len,) = struct.unpack("<Q", f.read(8))
        header = json.loads(f.read(header_len))
    params = size = 0
    for name, info in header.items():
        if name == "__metadata__":
            continue
        params += math.prod(info["shape"])
        begin, end = info["data_offsets"]
        size += end - begin
    return params, size
```

1. Sum all shards of a small checkpoint and compare with `parameter_count`.
2. Explain every difference, tensor by tensor.
3. Inject a failure: flip the tied-embedding flag or drop `num_key_value_heads` from the config, and see how far off the plan becomes.
4. Make your tool refuse to produce a plan when the two totals disagree beyond a tolerance.

## Check your understanding

1. **Why is BF16 memory in gigabytes about twice the parameter count in billions?** Each parameter takes two bytes.
2. **Two models have equal parameter counts. Why might their cache costs differ?** Cache size depends on layers, key-value heads and head size, which parameter count does not fix.
3. **What does tying embeddings change?** The embedding and output head are one matrix, so it is stored and counted once.
4. **For an MoE model, which count governs memory and which governs compute?** Total for memory, active for compute.
5. **Why is two-GPU sharding a tight fit for the large example?** Weights take almost all of each device, leaving little for cache and buffers.
6. **Why verify estimates against checkpoint headers?** Real checkpoints contain biases, padding and extra tensors that formulas skip.

## Related topics

- [Numerical formats and quantisation](../01-05-numerical-formats-quantisation/README.md)
- [GPU memory accounting](../01-06-gpu-memory-accounting/README.md)
- [Single-GPU and multi-GPU inference architectures](../02-01-single-vs-multi-gpu-inference/README.md)
- [Expert parallelism and mixture-of-experts routing](../02-05-expert-parallelism-moe/README.md)
- [Distributed model loading, placement and checkpoint handling](../02-09-distributed-model-loading/README.md)

## Further reading

- Hugging Face, safetensors documentation (file format).
