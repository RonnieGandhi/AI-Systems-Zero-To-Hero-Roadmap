# Numerical formats and quantisation: FP32, BF16, FP16, FP8, INT8 and INT4

> Study notes · AI Infrastructure & LLM Systems · Chapter 1: GPU Computing & Model Fundamentals. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Moving from 16-bit to 4-bit weights can cut weight memory by almost four times. The same change can also produce NaNs, degrade one language or task while the average looks fine, or give no speed-up at all because the kernel converts everything back before multiplying. To predict which you will get, you need to know what each format can represent and where in the computation it is used.

## Mental model

A number format divides its bits between **range** (exponent) and **precision** (mantissa). Quantisation maps a wide spread of values onto a few levels using a scale factor, and the number of values sharing one scale decides how much damage a single outlier does to the rest.

Three invariants:

1. **Error comes from rounding and clipping.** Fewer bits means coarser rounding, a smaller range or both.
2. **Storage format and compute format can differ.** Weights can be stored in 4 bits and multiplied in 16.
3. **Quality belongs to the evaluated system.** No format is safe or unsafe on its own.

## How it works

### Floating-point and integer formats

| Format | Sign, exponent, mantissa bits | Largest finite value | Typical role |
|---|---|---|---|
| FP32 | 1, 8, 23 | about 3.4e38 | Reference weights and accumulation |
| BF16 | 1, 8, 7 | about 3.4e38 | Common training and inference default |
| FP16 | 1, 5, 10 | 65,504 | Inference, with care about overflow |
| FP8 E4M3 | 1, 4, 3 | 448 | Weights and activations with scaling |
| FP8 E5M2 | 1, 5, 2 | 57,344 | Where range matters more than precision |
| INT8 | integer | -128 to 127 | Scaled weights and activations |
| INT4 | integer | -8 to 7 | Scaled weights, usually weight-only |

BF16 keeps the range of FP32 and gives up precision. FP16 is finer but overflows at a value that large activations can reach. Matrix kernels usually accumulate in FP32, because long sums of low-precision products lose accuracy otherwise.

### Quantisation mechanics

```text
affine:     q = clamp(round(x / s) + z, q_min, q_max)     x_hat = s x (q - z)
symmetric:  z = 0,   s = max(|x|) / q_max
```

The scale `s` can cover a whole tensor, one channel or a group of a few dozen to a few hundred weights. Finer granularity limits outlier damage and costs more metadata. For activations, scales are either **static**, fixed in advance from calibration data, or **dynamic**, computed at run time. FP8 also needs scaling, because its range is narrow.

### What gets quantised

- **Weights only** (INT8 or INT4 weights, activations in 16 bits). Fewer bytes are read per step, which helps memory-bound decode. The multiplication still runs at 16 bits after dequantising, so compute-bound prefill may not get faster.
- **Weights and activations** (INT8 or FP8). The matrix multiply itself runs in low precision, which can raise compute throughput where the hardware and kernels support it.
- **KV cache.** Halving or quartering cache bytes admits more sequences or longer context, with its own accuracy risk.

### Where precision changes along the path

A quantised model is rarely quantised everywhere. Softmax and normalisation are usually computed at higher precision, matrix products accumulate in a wider type, and the output head and embeddings are often left in 16 bits. Each boundary is a conversion, and each conversion costs some arithmetic and memory traffic. When a kernel for a given shape and format does not exist, a runtime may silently fall back to dequantising into BF16, which keeps the answers but loses the speed-up. Read the kernel names in a profile to confirm which path actually ran.

### Choosing methods

Well-known methods attack specific error sources. LLM.int8() keeps outlier feature channels in higher precision. SmoothQuant shifts activation outliers into the weights. GPTQ quantises weights layer by layer while compensating for the error introduced. AWQ protects the weights that activation statistics mark as most important. QLoRA applies 4-bit base weights to fine-tuning and belongs with [LoRA, QLoRA and parameter-efficient fine-tuning](../08-05-lora-qlora-peft/README.md).

### The release path

```mermaid
flowchart TB
    B["Reference checkpoint<br/>(BF16)"] --> S["Choose scheme<br/>(bits, granularity, skipped layers)"]
    D[("Calibration set<br/>(representative prompts)")] --> C
    S --> C["Calibrate and quantise"]
    C --> Q["Quantised artefact<br/>(with scheme metadata)"]
    Q --> L["Load in target runtime"]
    L --> E{"Passes quality gates<br/>per task slice?"}
    E -->|"no"| S
    E -->|"yes"| P["Canary rollout"]
    P -->|"regression in production"| B
    P --> G["General availability"]
```

Quality gates should compare against the reference model slice by slice. Designing those evaluations is covered in [evaluation design](../../applied-ai-and-agent-engineering/02-01-evaluation-design/README.md).

## Worked example

[SIMULATED] One outlier against two granularities. Take 131,072 weights drawn from a normal distribution with standard deviation 0.02, and set one of them to 1.0. Quantise symmetrically to 4 bits, so `q_max = 7`.

```text
one scale for the tensor:  s = 1.0 / 7 = 0.143
                           anything below s/2 = 0.071 rounds to zero
                           0.071 is 3.6 standard deviations
                           so almost every weight becomes zero

one scale per 128 weights: a typical group maximum is near 0.05
                           s = 0.05 / 7 = 0.0071
                           typical error about s / sqrt(12) = 0.002
                           only the outlier's group is badly degraded
```

The code shows the same effect:

```python
import numpy as np

def fake_quantise(x, bits, group):
    """Symmetric quantise then dequantise, one scale per group of values."""
    q_max = 2 ** (bits - 1) - 1
    g = x.reshape(-1, group)
    scale = np.abs(g).max(axis=1, keepdims=True) / q_max
    scale[scale == 0] = 1.0
    q = np.clip(np.round(g / scale), -q_max - 1, q_max)
    return (q * scale).reshape(x.shape)

rng = np.random.default_rng(0)
w = rng.normal(0, 0.02, 128 * 1024)
w[5] = 1.0
for group in (w.size, 128):
    error = np.sqrt(np.mean((fake_quantise(w, 4, group) - w) ** 2))
    print(group, error)
```

[SIMULATED] For memory, take a 70.5 billion parameter model. BF16 needs 141 GB and INT8 needs 70.5 GB. INT4 needs 35.3 GB for values plus about 1.1 GB for one 16-bit scale per 128 weights.

## Trade-offs

| Scheme | Weight memory against BF16 | Effect on speed | Main risk |
|---|---|---|---|
| BF16 | Baseline | Baseline | None beyond the model's own |
| FP8 weights and activations | About half | Can speed compute-bound work | Scaling errors and outlier clipping |
| INT8 weights and activations | About half | Depends on kernel support | Activation outliers |
| INT4 weight-only | A little over a quarter | Helps decode, adds dequantise work | Larger quality loss on hard tasks |
| Quantised KV cache | No change | Fewer bytes per decode step | Degradation on long contexts |

Choose the widest format that meets your memory and latency targets. Each step narrower needs its own evaluation evidence.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| NaN or infinite outputs | FP16 overflow or a zero or huge scale | Activation maxima and scale values | Use BF16, accumulate in FP32 |
| Average quality fine, one slice broken | Calibration data missed that slice | Per-slice comparison to reference | Recalibrate or skip sensitive layers |
| No speed-up after quantising | Kernel dequantises, or work is not bytes-bound | Kernel names in a profile | Pick a scheme the runtime accelerates |
| Garbage output or load error | Quantiser and runtime disagree on layout | Scheme metadata and library versions | Pin versions and test conversion |
| Answers degrade late in long chats | Cache precision too low | Compare with a full-precision cache | Raise cache precision |

## Build it yourself

1. Extend the snippet to sweep bits and group size and plot the error.
2. Apply it to a small linear layer and compare output error with weight error.
3. Inject a failure: compute a static activation scale from one input distribution, then feed a shifted one. Count the fraction of values that clip.
4. Add a gate that rejects the artefact when output error or clipping exceeds a threshold.

## Check your understanding

1. **What does BF16 trade against FP16?** It has far more range and less precision.
2. **Why does group-wise scaling help?** An outlier inflates the scale only for its own group.
3. **Why can INT4 weight-only speed decode but not prefill?** Decode is limited by bytes read, while prefill is limited by the 16-bit multiplication that still happens.
4. **What does a zero point add?** It lets an asymmetric value range use all the integer levels.
5. **Why must calibration data resemble production?** Static scales are set from it, so unfamiliar inputs clip or round badly.
6. **Why is low weight error not enough evidence?** Errors compound across layers, so only task-level evaluation shows the effect.

## Related topics

- [GPU architecture: compute units, Tensor Cores and memory hierarchy](../01-01-gpu-architecture/README.md)
- [Model dimensions, parameter counts and memory requirements](../01-04-model-size-and-memory/README.md)
- [GPU memory accounting](../01-06-gpu-memory-accounting/README.md)
- [LoRA, QLoRA and parameter-efficient fine-tuning](../08-05-lora-qlora-peft/README.md)
- [Task success as checkable outcomes with quality, latency and cost budgets](../../applied-ai-and-agent-engineering/02-01-evaluation-design/README.md)

## Further reading

- Micikevicius et al., "FP8 Formats for Deep Learning", 2022.
- Dettmers et al., "LLM.int8(): 8-bit Matrix Multiplication for Transformers at Scale", NeurIPS 2022.
- Xiao et al., "SmoothQuant: Accurate and Efficient Post-Training Quantization for Large Language Models", ICML 2023.
- Frantar et al., "GPTQ: Accurate Post-Training Quantization for Generative Pre-trained Transformers", ICLR 2023.
- Lin et al., "AWQ: Activation-aware Weight Quantization for LLM Compression and Acceleration", MLSys 2024.
