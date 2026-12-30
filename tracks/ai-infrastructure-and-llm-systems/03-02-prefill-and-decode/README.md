# Prefill and decode: compute, memory and latency characteristics

> Study notes · AI Infrastructure & LLM Systems · Chapter 3: LLM Serving & Inference Optimisation. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

The same model on the same GPU runs two very different workloads. Processing a prompt is mostly arithmetic, while generating tokens one at a time is mostly moving bytes out of GPU memory. A change that speeds up one can do nothing for the other, and running both in the same step lets one stall the other.

## Mental model

Think in **arithmetic intensity**: floating point operations performed per byte read from memory. A GPU has a peak compute rate and a peak memory bandwidth, and their ratio is the intensity a workload needs before compute becomes the limit. This is the roofline model.

Prefill applies each weight matrix to thousands of token vectors, so one read of the weights pays for a lot of arithmetic. Decode applies each weight matrix to one vector per sequence, so it reads the whole model to do very little work. Prefill sits on the compute roof and decode sits on the bandwidth slope.

## How it works

### The two phases

```mermaid
flowchart TB
    P["Prompt of n tokens"] --> PF["Prefill:<br/>all n positions in one pass<br/>(or in chunks)"]
    W[("Weights in GPU memory")] --> PF
    PF -->|"write n entries per layer"| KV[("KV cache")]
    PF --> L["Logits for the last position"]
    L --> S["Sample a token"]
    S --> D["Decode step:<br/>one new position"]
    W -->|"read every step"| D
    KV -->|"read all earlier entries"| D
    D -->|"append one entry per layer"| KV
    D --> S
    S -->|"stop"| F["Finished:<br/>release the cache"]
```

**Prefill** computes keys and values for every prompt position, runs attention between all pairs allowed by the causal mask, and writes the KV cache. Only the last position needs logits, because that is where the next token comes from.

**Decode** computes a query, key and value for one new position, attends over everything already cached, appends one entry per layer and samples. It repeats until a stop condition.

### Counting the work

For a model with `P` parameters, the linear layers cost about two operations per parameter per token.

```text
prefill, linear layers   ~ 2 x P x n                      grows linearly with prompt length
prefill, attention       ~ 2 x layers x d_model x n^2     grows with the square (causal mask applied)
decode, per sequence     ~ 2 x P                          plus attention over the cached length
decode, bytes per step   ~ weight bytes + sum over sequences of (cached tokens x KV bytes per token)
```

The quadratic term is small for short prompts. It overtakes the linear term when `n` is roughly `P / (layers x d_model)`, which for billions of parameters is tens of thousands of tokens or more. Long context prefill therefore behaves differently from a typical chat prompt.

The decode byte formula explains two things that surprise people. Weight reads are shared by the whole batch, so a bigger batch is cheap. KV reads are private to each sequence, so long contexts eventually dominate the step and cannot be amortised.

### Intensity and the batch size it implies

With 16-bit weights, decode does two operations for every two bytes of weights read, per sequence. That is an intensity of about one operation per byte multiplied by the batch size. A GPU whose compute to bandwidth ratio is in the hundreds would need a batch in the hundreds before decode became compute bound, and KV reads grow with the batch long before that. In practice decode is bandwidth bound almost everywhere you will operate it.

Two consequences follow. A GPU with more compute but the same bandwidth speeds up prefill and leaves decode roughly unchanged. Smaller weights and smaller KV entries speed up decode directly, because there are fewer bytes to move. See [numerical formats and quantisation](../01-05-numerical-formats-quantisation/README.md).

### Latency is made of different parts

Time to first token is queueing plus prefill plus one sampling step. Inter-token latency is the duration of the engine step a sequence sits in. If that step also contains a long prefill, every decode in it inherits the delay. The usual remedies each attack a different part.

| Remedy | What it changes | Covered in |
|---|---|---|
| Chunked prefill | Bounds how much prefill one step can carry | [Continuous batching](../03-03-continuous-batching/README.md) |
| Prefix caching | Skips prefill for already computed context | [Prefix caching](../03-06-prefix-caching/README.md) |
| Separate prefill and decode pools | Stops the phases sharing a GPU at all | [Disaggregation](../03-08-disaggregated-prefill-decode/README.md) |

Chunking is not free. Every chunk reloads the weights and reads the KV entries of the chunks before it, so very small chunks add repeated memory traffic to what was efficient work.

## Worked example

[SIMULATED] Assume a model with 8 billion parameters in 16 bits (16 GB of weights), 32 layers, `d_model` 4,096 and 128 KiB of KV cache per token. Assume a GPU that sustains 500 TFLOP/s and 2 TB/s. These are round assumptions, not a product.

```text
prefill of 2,000 tokens
  linear work      = 2 x 8e9 x 2000        = 32 TFLOP
  attention work   = 2 x 32 x 4096 x 2000^2 = 1 TFLOP
  compute time     = 33 / 500 s            = about 66 ms

one decode step, 1 sequence with 2,000 cached tokens
  bytes            = 16 GB + 2000 x 128 KiB = 16.3 GB
  bandwidth time   = 16.3 / 2000 s          = about 8.1 ms
  compute time     = 16 GFLOP / 500 TFLOP/s = 0.03 ms
  throughput       = about 123 tokens/s

one decode step, 64 sequences with 2,000 cached tokens each
  bytes            = 16 GB + 64 x 0.262 GB  = 32.8 GB
  bandwidth time   = about 16.4 ms
  throughput       = 64 / 0.0164            = about 3,900 tokens/s
```

Going from 1 to 64 sequences doubles the step time and raises total throughput about 32 times. At 64 sequences the KV reads already match the weight reads, so halving KV size would now matter as much as halving weight size.

The model ignores kernel launch overhead, sampling, communication and imperfect bandwidth use. Treat it as a way to see which term dominates, not as a latency prediction.

## Trade-offs

| Policy | You gain | You pay |
|---|---|---|
| Prefill as soon as a request arrives | Lowest time to first token when idle | Stalls in running streams |
| Decode priority with prefill filling a budget | Steady streaming | Slower starts for long prompts |
| Large decode batch | Much higher throughput per GPU | Longer steps, so higher inter-token latency |
| Separate pools per phase | Each tuned and scaled alone | KV transfer and two fleets to balance |

Start from the latency targets. If users wait on long documents, prefill capacity is the constraint. If they read long streamed answers, decode step time is.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Inter-token latency spikes under light load | A long prompt prefilled in a single step | Step duration against prefill tokens in that step | Chunk prefill with a per-step token budget |
| GPU reports fully utilised but throughput is low | Decode waiting on memory with compute units idle | Bandwidth and compute counters, not the busy-time metric | Larger batch, smaller weight and KV formats |
| Throughput falls as conversations age | KV reads grow with cached length | Mean cached tokens per running sequence | Cap context, compact history, use a smaller KV format |
| Faster GPU gives little gain | Decode is bandwidth bound and the new part adds mainly compute | Phase breakdown of step time | Choose hardware on bandwidth for decode-heavy traffic |
| Time to first token is high with short queues | Prefill itself is slow for large prompts | Prompt length distribution and cache hit rate | Prefix caching, more prefill capacity or tensor parallelism |

The utilisation figure reported by `nvidia-smi` only says what share of the sample window had some kernel running. It does not show how busy the arithmetic units were. See [kernel profiling](../06-02-kernel-profiling/README.md).

## Build it yourself

1. Implement the cost formulas above as a function of prompt length, batch size and cached length.
2. Time a small open model on whatever hardware you have, separately for prefill and single decode steps, across several batch sizes.
3. Compare the shape of your curves with the model, and explain where they disagree.
4. Inject a failure by submitting one very long prompt while several sequences are decoding. Record the gap between their tokens with and without chunking.

## Check your understanding

1. **Why is decode bandwidth bound?** Each step reads all weights and each sequence's KV cache to produce one token per sequence, which is little arithmetic per byte.
2. **Why does batching help decode so much more than prefill?** Decode shares the weight read across sequences. Prefill already has many tokens sharing it.
3. **What stops throughput growing forever with batch size?** KV reads and KV memory grow with every sequence, and step time grows with them.
4. **Why does prefill cost grow faster than linearly for very long prompts?** Attention compares every position with all earlier ones, which is quadratic in length.
5. **Which phase benefits from a GPU with more compute and equal bandwidth?** Prefill.
6. **Why can very small prefill chunks reduce capacity?** Each chunk pays again for reading weights and earlier KV entries.

## Related topics

- [Transformer execution: attention, feed-forward layers and model flow](../01-03-transformer-execution/README.md)
- [Dynamic and continuous batching](../03-03-continuous-batching/README.md)
- [KV cache lifecycle, eviction, offloading and capacity planning](../03-05-kv-cache-lifecycle/README.md)
- [Disaggregated prefill and decode architectures](../03-08-disaggregated-prefill-decode/README.md)
- [Throughput and latency: TTFT, inter-token latency and tokens/sec](../03-09-ttft-itl-throughput/README.md)

## Further reading

- Williams, Waterman and Patterson, "Roofline: An Insightful Visual Performance Model for Multicore Architectures", Communications of the ACM, 2009.
- Agrawal et al., "Taming Throughput-Latency Tradeoff in LLM Inference with Sarathi-Serve", OSDI 2024.
- Patel et al., "Splitwise: Efficient Generative LLM Inference Using Phase Splitting", ISCA 2024.
