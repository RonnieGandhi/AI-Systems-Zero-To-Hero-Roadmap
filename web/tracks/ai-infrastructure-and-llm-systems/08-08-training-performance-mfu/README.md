# Training performance: MFU, GPU utilisation and scaling efficiency

> Study notes · AI Infrastructure & LLM Systems · Chapter 8: LLM Training & Adaptation Infrastructure. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A dashboard can show every GPU fully utilised while the job achieves a small fraction of the arithmetic the hardware could do. Busy and productive are different things, and the gap between them is paid for in cluster days.

## Mental model

Three measurements answer three different questions:

- **GPU utilisation:** was anything running?
- **Model FLOPs utilisation (MFU):** how much of the hardware's peak arithmetic went into the model's own mathematics?
- **Scaling efficiency:** how much of each added GPU turned into added throughput?

MFU is comparable across runs only when the FLOP formula, the peak figure and the precision are all stated.

## How it works

### Why utilisation misleads

The utilisation that `nvidia-smi` reports is the share of the sampling period during which at least one kernel was executing. A tiny kernel counts the same as one that saturates the chip. Collective kernels that wait for a slow or dead peer can also keep a GPU looking busy, so a hung job may show full utilisation. Power draw and the [telemetry counters](../06-01-gpu-telemetry/README.md) for compute and memory activity are better hints, and MFU is better still.

### Computing MFU

For a decoder-only transformer, the PaLM paper approximates training FLOPs per token as:

```text
6N + 12 x L x H x Q x T
N parameters, L layers, H attention heads, Q head dimension, T sequence length

MFU = tokens per second x FLOPs per token
      / (GPU count x peak FLOPs per second per GPU)
```

The first term covers the matrix multiplications in forward and backward. The second covers attention, which grows with sequence length.

```python
def flops_per_token(params, layers, heads, head_dim, seq_len):
    return 6 * params + 12 * layers * heads * head_dim * seq_len


def mfu(tokens_per_s, per_token, gpus, peak_flops_per_gpu):
    return tokens_per_s * per_token / (gpus * peak_flops_per_gpu)
```

Count only real tokens, not padding. MFU counts each piece of model arithmetic once. **Hardware FLOPs utilisation** counts everything executed, including the recomputation caused by activation checkpointing. A change that raises the second without raising the first has not made training faster.

### Why real models cannot reach the peak

Peak figures assume large dense matrix multiplications that keep the arithmetic units fed. Real models also run normalisation, element-wise operations, embedding lookups and reshapes, which move many bytes per operation and are limited by memory bandwidth. Small matrices and tiny micro-batches lower kernel efficiency for the same reason. Compare a large job with your own best single-GPU result on the same model, because that is the ceiling from which scaling losses are subtracted.

### A measurement protocol

The number depends on how it is taken. Discard the first steps, which include compilation, allocator growth and cache warm-up. Use a window long enough to include periodic work, or state that you excluded it. Fix the sequence length and global batch. Synchronise the device before reading a timer, because kernel launches return before the work finishes. Report the median and a high percentile of step time, and save the configuration with the result.

### Where the step goes

Break step time into computation, communication that is not hidden behind computation, waiting for data and everything else, such as Python overhead, evaluation and checkpoint pauses. Do it per rank, because synchronous steps finish with the slowest one. A [kernel-level profile](../06-02-kernel-profiling/README.md) is needed to split computation further.

```mermaid
flowchart TB
    S["MFU below target"] --> D{"Idle gaps between<br/>or within steps?"}
    D -->|"yes"| I["Input pipeline or<br/>host overhead"]
    D -->|"no"| C{"Large share of time<br/>in collectives?"}
    C -->|"yes"| R{"Is one rank late?"}
    R -->|"yes"| SL["Straggler: hardware<br/>or uneven work"]
    R -->|"no"| N["Interconnect: placement,<br/>overlap, message sizes"]
    C -->|"no"| K{"Kernels limited by<br/>memory traffic?"}
    K -->|"yes"| F["Fused kernels, better attention<br/>kernel, larger batch"]
    K -->|"no"| M["Check precision and whether<br/>matrix units are used"]
```

### Scaling efficiency

In **strong scaling**, the global batch stays fixed as you add GPUs, so each GPU gets less work. In **weak scaling**, work per GPU stays fixed. State which you measured.

```text
efficiency = throughput at n GPUs / (throughput at n0 GPUs x n / n0)
```

Measure the baseline on enough GPUs to include the communication pattern you care about. A single-GPU baseline says nothing about cross-node behaviour.

Stragglers grow with scale, because a synchronous step is as slow as its slowest participant. A slowdown that is rare on one GPU becomes routine across a thousand, so track the spread of per-rank times and the identity of the slowest rank, not only the average.

MFU also describes only the steps that ran. Over a week, restarts, rollbacks and pauses matter as much. Report useful steps per wall-clock hour next to MFU, so that a fast but fragile configuration does not look better than a slightly slower one that keeps running.

## Worked example

### MFU, hardware utilisation and scaling

[SIMULATED] Assume a 7 billion parameter model with 32 layers, 32 heads of size 128 and 4,096-token sequences, on 16 GPUs with an assumed peak of 300 TFLOP/s each at BF16, processing 40,000 tokens per second.

```text
6N                 = 4.20e10
12 x L x H x Q x T = 12 x 32 x 32 x 128 x 4,096 = 0.64e10
per token          = 4.84e10 FLOPs

achieved = 40,000 x 4.84e10        = 1.94e15 FLOPs per second
peak     = 16 x 3.0e14             = 4.80e15
MFU      = 1.94 / 4.80             = 40%

full activation checkpointing repeats the forward pass, about 1/3 more work
hardware utilisation = 40% x 4/3   = 53%

if 20% of all processed tokens were padding and were counted as real,
the same run would report 40% / 0.8 = 50%

weak scaling: 64 GPUs reach 140,000 tokens per second
efficiency = 140,000 / (40,000 x 4) = 87.5%

chance one GPU is slow in a given step   = 0.1%, assumed independent
chance a 1,024 GPU step is held back     = 1 - 0.999^1024 = 64%
```

## Trade-offs

| Lever | Improves | Costs or caveats |
|---|---|---|
| Larger micro-batch | Kernel efficiency, fewer synchronisations | Memory, and possibly optimiser retuning |
| Compiled or fused kernels | Computation share of the step | Compile time and harder debugging |
| Overlapping communication | Exposed communication time | Memory for buffers and more complexity |
| Activation checkpointing | Allows larger batches | Adds work that MFU does not count |
| Lower precision such as FP8 | Time per step | Numerical care, and MFU against a new peak |

Optimise time to reach the target quality, not MFU alone. A much larger batch can raise MFU while needing more tokens to reach the same loss.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Full utilisation but no step progress | Ranks waiting inside a collective | Step counter and per-rank stacks | Timeouts and hang detection on progress |
| MFU implausibly high | Padding counted or wrong peak precision | Token accounting and denominator | Fix the formula and state assumptions |
| Throughput sags over hours | Thermal throttling or growing host overhead | Clock speeds and step breakdown | Replace hot nodes, fix leaks |
| Regular dips | Checkpoints, evaluation or garbage collection | Align dips with the job log | Asynchronous saves, schedule evaluation |
| Sharp fall at two nodes | Latency-sensitive traffic crossing nodes | Which collectives span nodes | Change placement or parallel layout |

## Build it yourself

Instrument a small training run so that every step logs computation, data wait and communication time per rank.

1. Compute MFU from the formula and compare it with reported utilisation.
2. Inject a failure: delay one rank's data loader and see what every other rank reports.
3. Pad half the batch and show how careless token counting distorts the result.
4. Turn on activation checkpointing and report both kinds of FLOPs utilisation.

## Check your understanding

1. **Why can utilisation be full while MFU is low?** It records that a kernel was running, not how much of the chip it used.
2. **What does the attention term depend on that `6N` does not?** Sequence length.
3. **Why exclude recomputation from MFU?** It does not advance the model's training.
4. **What does weak scaling hold constant?** Work per GPU.
5. **Why measure per rank?** Averages hide the straggler that sets the step time.
6. **Why can two MFU figures be incomparable?** They may use different formulas, peak values or precisions.

## Related topics

- [Training cost modelling and cluster utilisation](../08-09-training-cost-modelling/README.md)
- [Data, tensor and pipeline parallelism for training](../08-02-training-parallelism/README.md)
- [Training data pipelines and input throughput](../08-06-training-data-pipelines/README.md)
- [Kernel profiling and compute or memory bottleneck analysis](../06-02-kernel-profiling/README.md)
- [GPU telemetry: utilisation, memory, power, temperature and health](../06-01-gpu-telemetry/README.md)

## Further reading

- Chowdhery et al., "PaLM: Scaling Language Modeling with Pathways", 2022.
- Kaplan et al., "Scaling Laws for Neural Language Models", 2020.
